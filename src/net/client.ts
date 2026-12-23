// Yhteys palvelimeen: huone, uudelleenliittyminen ja ottelun viestit. Valikko rakennetaan tämän luokan päälle.
import { netErrorText, translateNetError } from '../i18n';
import { ViewDecoder, unpack } from './codec';
import {
  CLOSE, FRAME, HOST_RETURN_MS, LIMITS, PROTOCOL_VERSION, WS_PATH, parseServerMessage,
  type AiLevel, type ClientMessage, type EliminatedNotice, type MarkMessage, type MatchEnd, type MatchStatus, type Mode, type RoomView, type StartPlayer,
} from './protocol';
import { RemoteGame } from './remote-game';
import type { Chart, ClimatePace, Faction, MapKind, MapSizeKey, RevealView, Season, SpectatorMode, SpectatorSettings, Team, TeamSpawnMode } from '../sim/types';

export { RemoteGame } from './remote-game';

const TOKEN_KEY = 'peli.verkkopaikka';
const RETRY_MS = [300, 700, 1500, 3000];
const GIVE_UP_MS = 75_000;   // palvelin odottaa 60 s
const HOST_WAIT_MS = HOST_RETURN_MS; // poissa olevaa huoneen luojaa odotetaan näin kauan
const SILENCE_MS = 16_000;   // palvelin lähettää jotain vähintään 5 s välein
const QUIET_MS = 3_000;      // ottelun aikana luoja lähettää näkymän joka askeleella: näin pitkä hiljaisuus on jo merkki
const LATE_MS = 1_000;       // näin paljon myöhässä lauennut ajastin kertoo nukkuneesta laitteesta
const CHAT_KEPT = 100;

export interface ChatLine { id: number; seat: number; name: string; text: string }
export interface LobbyState {
  /** off = ei yhteyttä eikä huonetta, retrying = yhteys katkesi ja sitä yritetään palauttaa */
  connection: 'off' | 'connecting' | 'online' | 'retrying';
  room: RoomView | null;       // null = ei huoneessa
  game: RemoteGame | null;     // käynnissä oleva tai viimeksi päättynyt ottelu. Uusi ottelu = uusi olio
  status: MatchStatus | null;  // tauko ja puuttuvat pelaajat
  eliminated: EliminatedNotice | null; // putoaminen kesken FFA-ottelun
  end: MatchEnd | null;        // ottelun tulos
  matchPlayers: readonly StartPlayer[] | null;
  spectatorAllowed: SpectatorSettings | null;
  chat: readonly ChatLine[];
  error: string | null;        // viimeisin virhe suomeksi pelaajalle näytettäväksi
  /** Yhteys katkesi, koska huoneen luoja on poissa. Häntä odotetaan HOST_RETURN_MS. */
  hostAway: boolean;
  /**
   * Vieraalle: ottelu on käynnissä, mutta luojasta ei ole kuulunut QUIET_MS:iin, vaikka hänen pitäisi lähettää näkymä joka
   * askeleella. Hän on luultavasti poissa (sivu sulkeutui, verkko katkesi), mutta yhteys on vielä auki.
   */
  hostQuiet: boolean;
}
export interface TokenStore { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export interface SocketLike {
  readonly readyState: number;
  binaryType: string;
  onmessage: ((e: { data: string | ArrayBuffer }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  send(data: string): void;
  close(): void;
}
export type SocketFactory = (first: ClientMessage) => SocketLike;
export interface LobbyOptions { url?: string; store?: TokenStore | null; connect?: SocketFactory }

const EMPTY: LobbyState = { connection: 'off', room: null, game: null, status: null, eliminated: null, end: null, matchPlayers: null, spectatorAllowed: null, chat: [], error: null, hostAway: false, hostQuiet: false };
const defaultUrl = (): string => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
const defaultStore = (): TokenStore | null => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };

export class LobbyClient {
  private now: LobbyState = EMPTY;
  private listeners = new Set<(s: LobbyState) => void>();
  private ws: SocketLike | null = null;
  private connect: SocketFactory;
  private restoring: SocketFactory | null = null; // palaavan luojan oma yhteys: uusintayrityskin avaa sen eikä liity vieraana
  private store: TokenStore | null;
  private token: string | null;
  private first: ClientMessage | null = null;   // lähtee, kun yhteys aukeaa
  private tries = 0;
  private lostAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private decoder = new ViewDecoder();
  private beginning = false; // aloituspyyntö lähti, eikä siihen ole vielä vastattu
  private starting: { match: number; seat: number; speed: number; players?: StartPlayer[]; spectator?: SpectatorSettings } | null = null;
  private match = 0;
  private nextChat = 1;

  constructor(o: LobbyOptions = {}) {
    const url = o.connect ? '' : (o.url ?? defaultUrl());
    this.connect = o.connect ?? (() => new WebSocket(url) as unknown as SocketLike);
    this.store = o.store === undefined ? defaultStore() : o.store;
    this.token = this.store?.getItem(TOKEN_KEY) ?? null;
  }

  // ---- Tila ----
  get state(): LobbyState { return this.now; }
  /** Kuuntelija saa tilan heti ja aina, kun se muuttuu. Palauttaa peruutuksen. Pelin näkymät eivät tule tätä kautta. */
  subscribe(fn: (s: LobbyState) => void): () => void {
    this.listeners.add(fn);
    fn(this.now);
    return () => void this.listeners.delete(fn);
  }
  private set(patch: Partial<LobbyState>): void {
    this.now = { ...this.now, ...patch };
    for (const fn of [...this.listeners]) fn(this.now);
  }
  clearError(): void { if (this.now.error) this.set({ error: null }); }

  // ---- Huone ----
  create(
    name: string, faction: Faction, mapSize?: MapSizeKey, seasons?: boolean, dayNight?: boolean,
    startSeason?: Season, startNight?: boolean, climatePace?: ClimatePace, mapKind?: MapKind, players?: number,
  ): void {
    this.enter({
      t: 'create', name, faction,
      ...(players !== undefined ? { players } : {}),
      ...(mapKind ? { mapKind } : {}),
      ...(mapSize ? { mapSize } : {}),
      ...(seasons !== undefined ? { seasons } : {}),
      ...(dayNight !== undefined ? { dayNight } : {}),
      ...(startSeason ? { startSeason } : {}),
      ...(startNight !== undefined ? { startNight } : {}),
      ...(climatePace ? { climatePace } : {}),
    });
  }
  join(code: string, name: string, faction: Faction): void { this.enter({ t: 'join', code: code.slice(0, 20), name, faction }); }
  /** Onko tällä välilehdellä kesken jäänyt huone, johon voi palata. */
  get canResume(): boolean { return this.token !== null; }
  /** Tämän välilehden paikka huoneessa, jos sellainen on. */
  get seatToken(): string | null { return this.token; }
  /**
   * Huoneen luoja palaa tallennettuun otteluun (host-save.ts): connect avaa luojan oman palvelimen, joka rakentaa ottelun
   * uudestaan, ja token on luojan paikka siinä. connect kutsutaan uudestaan, jos yhteys katkeaa: jokainen kutsu avaa uuden yhteyden.
   */
  restoreHost(token: string, connect: () => SocketLike): void {
    this.drop(null);
    this.remember(token);
    this.restoring = connect;
    this.lostAt = performance.now();
    this.tries = 0;
    this.open({ t: 'rejoin', token }, 'connecting', connect);
  }
  /** Palaa huoneeseen sivun lataamisen jälkeen. false = ei ole mihin palata. */
  resume(): boolean {
    if (!this.token || this.ws) return false;
    this.lostAt = performance.now();
    this.tries = 0;
    this.open({ t: 'rejoin', token: this.token }, 'connecting');
    return true;
  }
  /** Poistuu huoneesta. Kesken oleva ottelu luovutetaan. */
  leave(): void { this.send({ t: 'leave' }); this.drop(null); }
  setName(name: string): void { this.send({ t: 'name', name }); }
  setFaction(faction: Faction): void { this.send({ t: 'faction', faction }); }
  setReady(ready: boolean): void { this.send({ t: 'ready', ready }); }
  takeSeat(seat: number): void { this.send({ t: 'seat', seat }); }
  // Vain huoneen luoja:
  /** Aloittaa ottelun. Palvelin hyväksyy sen, kun muut ovat valmiita. */
  begin(): void { this.beginning = true; this.send({ t: 'begin' }); }
  setSpeed(speed: number): void { this.send({ t: 'speed', speed }); }
  setMapKind(mapKind: MapKind): void { this.send({ t: 'mapKind', mapKind }); }
  setMapSize(mapSize: MapSizeKey): void { this.send({ t: 'mapSize', mapSize }); }
  setTeamSpawn(teamSpawn: TeamSpawnMode): void { this.send({ t: 'teamSpawn', teamSpawn }); }
  setSeasons(seasons: boolean): void { this.send({ t: 'seasons', seasons }); }
  setDayNight(dayNight: boolean): void { this.send({ t: 'dayNight', dayNight }); }
  setStartSeason(startSeason: Season): void { this.send({ t: 'startSeason', startSeason }); }
  setStartNight(startNight: boolean): void { this.send({ t: 'startNight', startNight }); }
  setClimatePace(climatePace: ClimatePace): void { this.send({ t: 'climatePace', climatePace }); }
  setSpectator(spectator: SpectatorSettings): void { this.send({ t: 'spectator', spectator }); }
  setSeed(seed: string): void { this.send({ t: 'seed', seed: seed.slice(0, LIMITS.seed) }); }
  setMode(mode: Mode): void { this.send({ t: 'mode', mode }); }
  setAi(seat: number, level: AiLevel, faction: Faction): void { this.send({ t: 'setSeat', seat, use: 'ai', level, faction }); }
  /** Vapauttaa paikan: poistaa tekoälyn tai avaa suljetun paikan. */
  clearSeat(seat: number): void { this.send({ t: 'setSeat', seat, use: 'open', level: 'normal', faction: 'brute' }); }
  /** Sulkee vapaan paikan: siihen ei voi liittyä, ja se jää ottelusta pois. */
  closeSeat(seat: number): void { this.send({ t: 'setSeat', seat, use: 'closed', level: 'normal', faction: 'brute' }); }
  /** Joukkueottelussa uusi vapaa paikka puolelle. */
  addSeat(team: Team): void { this.send({ t: 'addSeat', team }); }

  // ---- Ottelu ----
  say(text: string): void { if (text.trim()) this.send({ t: 'chat', text: text.slice(0, LIMITS.chat) }); }
  /** Pingi tai piirros oman puolen pelaajille. Oma merkki ei tule takaisin, joten lähettäjä näyttää sen itse. */
  mark(m: MarkMessage): void { this.send(m); }
  pause(): void { this.send({ t: 'pause' }); }
  unpause(): void { this.send({ t: 'resume' }); }
  resign(): void { this.send({ t: 'resign' }); }
  setSpectate(mode: SpectatorMode, target?: number): void { this.send({ t: 'spectate', mode, ...(target !== undefined ? { target } : {}) }); }

  /** Sulkee yhteyden, mutta paikka säilyy hetken: resume() palaa siihen. */
  close(): void {
    const token = this.token;
    this.drop(null);
    this.remember(token);
  }

  // ---- Yhteys ----
  private enter(m: ClientMessage): void {
    this.drop(null);
    this.open(m, 'connecting');
  }
  private remember(token: string | null): void {
    this.token = token;
    try { if (token) this.store?.setItem(TOKEN_KEY, token); else this.store?.removeItem(TOKEN_KEY); } catch { /* yksityinen ikkuna */ }
  }
  private send(m: ClientMessage): void { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }

  private open(first: ClientMessage, connection: LobbyState['connection'], make: SocketFactory = this.connect): void {
    this.first = first;
    this.set({ connection, error: connection === 'connecting' ? null : this.now.error });
    const ws = make(first);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.guard(ws);
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.guard(ws);
      try {
        if (typeof e.data === 'string') this.text(e.data); else this.bytes(new Uint8Array(e.data));
      } catch (err) {
        console.error(err);
        this.lost(ws); // epätahtiin joutunut näkymä korjautuu yhdistämällä uudestaan
      }
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      if (e.code === CLOSE.replaced) this.drop(netErrorText('replaced'));
      else if (e.code === CLOSE.flood) this.drop(netErrorText('flood'));
      else this.lost(ws, e.code);
    };
  }
  /**
   * Hiljaiseksi jäänyt yhteys on poikki, vaikka selain ei sitä huomaisi. Kutsutaan jokaisella viestillä. Ottelun aikana
   * vieras näkee jo QUIET_MS:n jälkeen, että luojaa odotetaan (hostQuiet), mutta yhteys suljetaan vasta SILENCE_MS:n jälkeen.
   */
  private guard(ws: SocketLike): void {
    if (this.now.hostQuiet) this.set({ hostQuiet: false });
    this.arm(ws, QUIET_MS, () => {
      if (this.expectsViews()) this.set({ hostQuiet: true });
      this.arm(ws, SILENCE_MS - QUIET_MS, () => this.lost(ws));
    });
  }
  private arm(ws: SocketLike, ms: number, fire: () => void): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    const due = performance.now() + ms;
    this.watchdog = setTimeout(() => {
      if (this.ws !== ws) return;
      // Ajastin itse myöhästyi: laite tai välilehti nukkui. Yhteys voi olla kunnossa, ja luojalla sulkeminen lopettaisi huoneen kaikilta.
      if (performance.now() - due > LATE_MS) this.guard(ws); else fire();
    }, ms);
  }
  /** Tuleeko vieraalle nyt näkymä joka askeleella: ottelu käynnissä, eikä se ole tauolla, odota ketään tai palaudu. */
  private expectsViews(): boolean {
    const { room, game, end, eliminated, status } = this.now;
    if (!room || room.phase !== 'match' || !game || end || eliminated || room.seats[room.you]?.host) return false;
    return !status || (!status.paused && status.waiting.length === 0 && status.restoring === undefined);
  }
  /** code = sulkemiskoodi. CLOSE.hostAway kertoo, että huoneen luoja on poissa: häntä odotetaan kauemmin. */
  private lost(ws: SocketLike, code?: number): void {
    this.detach();
    ws.close();
    const token = this.token;
    if (!token) { this.drop(netErrorText('noConnect')); return; }
    if (this.now.connection !== 'retrying' && this.now.connection !== 'connecting') { this.lostAt = performance.now(); this.tries = 0; }
    const hostAway = this.now.hostAway || code === CLOSE.hostAway;
    if (performance.now() - this.lostAt > (hostAway ? HOST_WAIT_MS : GIVE_UP_MS)) { this.drop(netErrorText(hostAway ? 'hostLost' : 'lost')); return; }
    this.set({ connection: 'retrying', hostAway, hostQuiet: false });
    // Luojan huonetta ei ole muualla kuin hänen omassa selaimessaan: vieraana siihen ei voi palata.
    const make = this.restoring ?? this.connect;
    this.timer = setTimeout(() => this.open({ t: 'rejoin', token }, 'retrying', make), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
  }
  private detach(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.watchdog) clearTimeout(this.watchdog);
    this.timer = this.watchdog = null;
    this.ws = null;
  }
  /** Huone jää taakse. */
  private drop(error: string | null): void {
    const ws = this.ws;
    this.detach();
    ws?.close();
    this.remember(null);
    this.restoring = null;
    this.starting = null;
    this.match = 0;
    if (ws || this.now !== EMPTY || error) this.set({ ...EMPTY, error });
  }

  private text(raw: string): void {
    const m = parseServerMessage(raw), game = this.now.game;
    switch (m?.t) {
      case 'hello':
        if (m.version !== PROTOCOL_VERSION) this.drop(netErrorText('outdated'));
        else if (this.first) { this.send(this.first); this.first = null; }
        break;
      case 'ping': this.send({ t: 'pong' }); break;
      case 'joined': this.remember(m.token); this.set({ connection: 'online', error: null, hostAway: false }); break;
      case 'room': this.set({ room: m.room }); break;
      case 'left': this.drop(null); break;
      case 'error': {
        // Aloitus hylättiin, koska joku ei ole valmis: huoneen uusi tila tuli jo ennen virhettä.
        const unready = m.code === 'notAllowed' && this.beginning && this.now.room?.seats.some((s) => s.kind === 'human' && !s.host && !s.ready);
        this.beginning = false;
        const text = m.code === 'gone' && this.now.hostAway ? netErrorText('hostLost') : unready ? netErrorText('notReady') : translateNetError(m.text);
        if (!this.now.room || m.code === 'gone') this.drop(text); else this.set({ error: text });
        break;
      }
      case 'start': this.starting = m; this.beginning = false; break;
      case 'status': this.set({ status: m.status }); break;
      case 'chat': this.set({ chat: [...this.now.chat, { id: this.nextChat++, seat: m.seat, name: m.name, text: m.text }].slice(-CHAT_KEPT) }); break;
      case 'teamPing': case 'teamDraw': game?.onMark?.(m); break;
      case 'letter': game?.setLetter(m.unitId, m.letter); break;
      case 'forged': game?.onForged?.(m.unitId, m.what, m.result); break;
      case 'eliminated': this.set({ eliminated: { reason: m.reason, by: m.by, allowed: m.allowed }, spectatorAllowed: m.allowed }); break;
      case 'over': game?.finish(m.end); this.set({ end: m.end, eliminated: null, status: null }); break;
    }
  }
  private bytes(data: Uint8Array): void {
    const body = data.subarray(1), game = this.now.game;
    switch (data[0]) {
      case FRAME.full: {
        this.decoder = new ViewDecoder();
        const view = this.decoder.decode(body), s = this.starting!;
        if (game && this.match === s.match) game.replace(view); // sama ottelu jatkuu katkoksen tai katsojatilan vaihdon jälkeen
        else {
          this.match = s.match;
          this.set({
            game: new RemoteGame(view, s.seat, s.speed, (m) => this.send(m)),
            end: null, eliminated: null, matchPlayers: s.players ?? null, spectatorAllowed: s.spectator ?? null,
          });
        }
        // Näkymä tulee vasta, kun palautus on valmis: vanha edistymistieto ei saa jäädä ruudulle seuraavaan tilaviestiin asti.
        const status = this.now.status;
        if (status?.restoring !== undefined) { const { restoring: _done, ...rest } = status; this.set({ status: rest }); }
        break;
      }
      case FRAME.delta: { const view = this.decoder.decode(body); game?.push(view); break; }
      case FRAME.sketch: { const s = unpack(body) as { unitId: number; chart: Chart | null }; game?.setSketch(s.unitId, s.chart); break; }
      case FRAME.reveal: game?.setReveal(unpack(body) as RevealView); break;
    }
  }
}
