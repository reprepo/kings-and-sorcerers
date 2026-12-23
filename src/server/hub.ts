// Huoneet ja pelaajat. Ei tunne verkkokirjastoa: yhteys annetaan Conn-oliona.
import {
  CLOSE, LAYOUTS, LIMITS, MAX_SEATS, MAX_SIDE_SEATS, PROTOCOL_VERSION, parseClientMessage,
  type AiLevel, type ClientMessage, type ErrorCode, type LobbyMessage, type Mode, type RoomView, type SeatView, type ServerMessage,
} from '../net/protocol';
import { DEFAULT_SPECTATOR, LARGE_SPAWN_MIN, MAP_SIZES, mapKindFits, type ClimatePace, type CommandSpec, type Faction, type Game, type MapKind, type MapSizeKey, type MatchSetup, type Season, type SpectatorSettings, type Team, type TeamSpawnMode } from '../sim/types';
import { botTitle, pickBotNames } from '../sim/bot-names';
import type { Journal, JournalState, MatchRecord, RoomRecord, SavedImage, SavedMatch, SavedOccupant } from './journal';
import { Runner, TIMING, type MatchLike, type AiMemory, type RunnerRestore, type Timing } from './runner';

const randomBytes = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n));
const randomHex = (n: number): string => Array.from(randomBytes(n), (b) => b.toString(16).padStart(2, '0')).join('');
const randomToken = (n: number): string => {
  const bytes = randomBytes(n);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const randomInt = (max: number): number => {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  let v: number;
  do { globalThis.crypto.getRandomValues(buf); v = buf[0]; } while (v >= limit);
  return v % max;
};

export interface Conn {
  send(data: string | Uint8Array): void;
  close(code: number, reason: string): void;
  readonly buffered: number;
}
export interface HubOptions {
  createMatch: (setup: MatchSetup) => MatchLike;
  /** Tekoäly paikalle. Ilman tätä tyhjää paikkaa ei voi antaa tekoälylle. */
  createAi?: (game: Game, level: AiLevel, seed: string, shift: number) => { think(): void } & Partial<AiMemory>;
  modes?: Mode[];
  timing?: Partial<Timing>;
  maxRooms?: number;
  /** Kirjaimet, joilla huoneen koodi voi alkaa. Oletus: kaikki. */
  codeFirst?: string;
  emptyRoomMs?: number;   // tyhjä huone poistuu
  seatHoldMs?: number;    // odotushuoneen paikka säilyy katkoksen yli
  /** Ottelun kirjanpito, jotta luoja voi palata sivun sulkeuduttua (journal.ts). Vain selaimen yhden huoneen palvelimelle. */
  journal?: Journal;
}

const LETTERS = 'ABCDEFHJKLMNPRTUVWXY'; // ilman sekoittuvia: ei G (C), I, O, Q, S eikä Z
const CODE_LENGTH = 5;

const ERRORS: Record<ErrorCode, string> = {
  badMessage: 'Palvelin ei ymmärtänyt viestiä.',
  noRoom: 'Tällä koodilla ei löydy huonetta. Tarkista koodi.',
  full: 'Huone on täynnä.',
  started: 'Huoneessa on jo ottelu käynnissä.',
  gone: 'Huonetta ei enää ole.',
  tooMany: 'Palvelimella on jo liian monta huonetta. Yritä myöhemmin uudestaan.',
  slow: 'Lähetät käskyjä liian nopeasti, joten osa jäi tekemättä.',
  notAllowed: 'Tätä ei voi tehdä nyt.',
  failed: 'Ottelua ei voitu aloittaa.',
};

interface Human { kind: 'human'; token: string; name: string; faction: Faction; ready: boolean; conn: Conn | null; room: Room; hold: ReturnType<typeof setTimeout> | null; last: (string | Uint8Array)[] }
interface Ai { kind: 'ai'; level: AiLevel; faction: Faction }
/** Luojan sulkema paikka: siihen ei voi liittyä eikä siirtyä, ja se jää ottelusta pois. */
interface Closed { kind: 'closed' }
type Occupant = Human | Ai | Closed | null;
const CLOSED: Closed = { kind: 'closed' };
const isPlayer = (s: Occupant): s is Human | Ai => s !== null && s.kind !== 'closed';
/** Joukkueottelun alkuasetelma n pelaajalle: 2 vs. 2, ja ylimääräiset vuorotellen puolille. */
const teamLayout = (n: number): Team[] => Array.from({ length: Math.max(4, n) }, (_, i) => (i < 4 ? LAYOUTS.teams[i]! : ((i % 2) as Team)));

const AI_NAMES: Record<AiLevel, string> = { easy: 'Helppo tekoäly', normal: 'Tavallinen tekoäly', hard: 'Vaikea tekoäly' };
const tell = (conn: Conn | null, m: ServerMessage): void => conn?.send(JSON.stringify(m));
const fail = (conn: Conn | null, code: ErrorCode): void => tell(conn, { t: 'error', code, text: ERRORS[code] });

class Room {
  seats: Occupant[];
  /** Paikan puoli. Joukkueottelussa luoja voi lisätä paikkoja, joten puolet eivät aina ole LAYOUTS-asetelman mukaiset. */
  private teams: Team[] = [...LAYOUTS.duel];
  private mode: Mode = 'duel';
  private phase: RoomView['phase'] = 'lobby';
  private speed = 1;
  private mapKind: MapKind = 'classic';
  private mapSize: MapSizeKey;
  private teamSpawn: TeamSpawnMode = 'sides';
  private seasons = true;
  private dayNight = true;
  private startSeason: Season = 'summer';
  private startNight = false;
  private climatePace: ClimatePace = 'normal';
  private spectator: SpectatorSettings = { ...DEFAULT_SPECTATOR };
  private seed = '';
  private seedBy: Human | null = null;
  private host: Human | null = null;
  private runner: Runner | null = null;
  private playing: (Human | null)[] = []; // ottelun ihmiset paikan mukaan
  private matches = 0;
  private cleanup: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly code: string, private hub: Hub, mapSize: MapSizeKey = 'medium', seasons = true, dayNight = true,
    startSeason: Season = 'summer', startNight = false, climatePace: ClimatePace = 'normal', mapKind: MapKind = 'classic',
  ) {
    this.mapKind = mapKind;
    this.mapSize = mapSize;
    this.seasons = seasons;
    this.dayNight = dayNight;
    this.startSeason = startSeason;
    this.startNight = startNight;
    this.climatePace = climatePace;
    this.seats = this.teams.map(() => null);
    this.enforceMapSize();
  }

  get humans(): Human[] { return this.seats.filter((s): s is Human => s?.kind === 'human'); }
  get occupiedCount(): number { return this.seats.filter(isPlayer).length; }
  /** Paikat, joita ei ole suljettu. */
  get activeCount(): number { return this.seats.filter((s) => s?.kind !== 'closed').length; }
  /** 5–6 pelaajaa vaatii suuren kartan: FFA:ssa varatut paikat, joukkueissa kaikki avoimet (ne täytetään ennen alkua). */
  get largeMapRequired(): boolean {
    return this.mode === 'ffa' ? this.occupiedCount >= 5 : this.mode === 'teams' && this.activeCount >= 5;
  }
  /** Saako paikan sulkea: kaksintaistelussa ei, joukkueissa puolelle jää muu paikka, FFA:ssa vähintään kaksi muuta. */
  private canClose(seat: number): boolean {
    const others = this.seats.map((s, i) => (i !== seat && s?.kind !== 'closed' ? i : -1)).filter((i) => i >= 0);
    if (this.mode === 'ffa') return others.length >= 2;
    return this.mode === 'teams' && others.some((i) => this.teams[i] === this.teams[seat]);
  }
  /** Joukkueottelussa uusi vapaa paikka puolelle: suljettu paikka avataan, tai lisätään uusi (paikkoja enintään 6). */
  private addSeat(team: Team): boolean {
    if (this.mode !== 'teams' || this.activeCount >= MAX_SEATS) return false;
    const closed = this.seats.findIndex((s, i) => s?.kind === 'closed' && this.teams[i] === team);
    if (closed >= 0) { this.seats[closed] = null; return true; }
    if (this.teams.filter((t) => t === team).length >= MAX_SIDE_SEATS) return false;
    if (this.seats.length >= MAX_SEATS) {
      // Tila loppui: toisen puolen suljettu paikka väistyy.
      const spare = this.seats.findIndex((s) => s?.kind === 'closed');
      if (spare < 0) return false;
      this.seats.splice(spare, 1);
      this.teams.splice(spare, 1);
    }
    this.seats.push(null);
    this.teams.push(team);
    return true;
  }
  get joinProblem(): ErrorCode | null { return this.phase === 'match' ? 'started' : this.seats.includes(null) ? null : 'full'; }
  /** Pienin koko, jonka asetelma sallii: 5–6 pelaajaa ja Saaristo vaativat suuren kartan. */
  private sizeFits(size: MapSizeKey): boolean {
    return !(this.largeMapRequired && MAP_SIZES[size] < LARGE_SPAWN_MIN) && mapKindFits(this.mapKind, MAP_SIZES[size]);
  }
  private enforceMapSize(): void {
    if (!this.sizeFits(this.mapSize)) this.mapSize = 'large';
  }

  /** Uuden huoneen paikat valitulle pelaajamäärälle: kaksi on kaksintaistelu, useampi kahden puolen ottelu. */
  prepare(players: number): void {
    if (players <= 2 || !this.hub.modes.includes('teams')) return;
    this.mode = 'teams';
    this.teams = teamLayout(players);
    this.seats = this.teams.map((_, i) => (i < players ? null : CLOSED));
    this.enforceMapSize();
  }
  add(p: Human): void {
    this.seats[this.seats.indexOf(null)] = p;
    this.host ??= p;
    this.enforceMapSize();
    this.touch();
    tell(p.conn, { t: 'joined', token: p.token });
    this.publish();
  }
  attach(p: Human, conn: Conn): void {
    const old = p.conn;
    p.conn = conn;
    old?.close(CLOSE.replaced, 'Peli avattiin toisessa ikkunassa.');
    if (p.hold) clearTimeout(p.hold);
    p.hold = null;
    this.touch();
    tell(conn, { t: 'joined', token: p.token });
    this.publish();
    const seat = this.playing.indexOf(p);
    if (this.phase === 'match') { if (seat >= 0) this.runner!.reconnect(seat); }
    else if (this.phase === 'over') for (const m of p.last) conn.send(m);
  }
  detach(p: Human): void {
    p.conn = null;
    p.ready = false;
    if (this.phase === 'match') this.runner!.disconnect(this.playing.indexOf(p));
    else this.holdSeat(p);
    this.touch();
    this.publish();
  }
  private holdSeat(p: Human): void { p.hold ??= setTimeout(() => this.remove(p), this.hub.seatHoldMs); }

  remove(p: Human): void {
    const i = this.seats.indexOf(p);
    if (i < 0) return;
    this.seats[i] = null;
    if (p.hold) clearTimeout(p.hold);
    this.hub.forget(p);
    // Luojan selain ajaa huonetta: tarkoituksella poistuva luoja lopettaa sen, joten ottelua ei säilytetä paluuta varten.
    if (this.host === p && this.phase === 'match') this.hub.options.journal?.end();
    if (this.host === p) this.host = this.humans.find((h) => h.conn) ?? this.humans[0] ?? null;
    tell(p.conn, { t: 'left' });
    p.conn = null;
    if (this.phase === 'match') {
      const playingIdx = this.playing.indexOf(p);
      if (playingIdx >= 0) {
        this.playing[playingIdx] = null;
        this.runner!.giveUp(playingIdx, 'resign');
      }
    }
    this.touch();
    this.publish();
    this.tryRematch();
  }

  /** Huone poistuu, kun siellä ei ole ollut ketään vähään aikaan. */
  private touch(): void {
    if (this.cleanup) clearTimeout(this.cleanup);
    this.cleanup = this.humans.some((h) => h.conn) ? null : setTimeout(() => this.hub.close(this), this.hub.emptyRoomMs);
  }
  /** keep = palvelin sammuu luojan yhteyden katkettua: kesken oleva ottelu jää talteen, jotta luoja voi palata. */
  dispose(keep = false): void {
    if (this.cleanup) clearTimeout(this.cleanup);
    if (this.runner) { this.runner.stop(); if (keep) this.hub.options.journal?.keep(); else this.hub.options.journal?.end(); }
    for (const p of this.humans) { if (p.hold) clearTimeout(p.hold); this.hub.forget(p); }
  }
  /** Ottelu on käynnissä (myös palautumassa kirjauksesta). */
  get inMatch(): boolean { return this.phase === 'match'; }

  // ---- Odotushuone ----
  receive(p: Human, m: Exclude<ClientMessage, { t: 'create' | 'join' | 'rejoin' | 'pong' }>): void {
    const seat = this.playing.indexOf(p), live = this.phase === 'match';
    switch (m.t) {
      case 'leave': this.remove(p); return;
      case 'begin': if (p === this.host && this.canStart(p)) this.start(); else fail(p.conn, 'notAllowed'); return;
      case 'chat':
        if (m.text) for (const h of this.humans) tell(h.conn, { t: 'chat', seat: this.seats.indexOf(p), name: p.name, text: m.text });
        return;
      case 'teamPing': case 'teamDraw': if (live && seat >= 0) this.runner!.mark(seat, m); return;
      case 'pause': if (live && seat >= 0) this.runner!.pause(seat); return;
      case 'resume': if (live && seat >= 0) this.runner!.resume(seat); return;
      case 'resign': if (live && seat >= 0) this.runner!.giveUp(seat, 'resign'); return;
      case 'spectate': if (live && seat >= 0) this.runner!.setSpectate(seat, m.mode, m.target); return;
      case 'cmd': case 'train': case 'cancelTrain': case 'cancelTrainKind': case 'prodMode': case 'quota': case 'cancelBuild': case 'rally': case 'repeat': case 'towerAim': case 'release': case 'donate': case 'openSketch': case 'forgeSketch': case 'openLetter': case 'forgeLetter':
        if (live && seat >= 0) this.runner!.receive(seat, m);
        return;
    }
    if (live || !this.change(p, m)) { fail(p.conn, 'notAllowed'); return; }
    this.publish();
    this.tryRematch();
  }
  /** Uusintaottelu alkaa, kun kaikki haluavat sen: myös silloin, kun viimeinen epäröijä lähtee. */
  private tryRematch(): void { if (this.phase === 'over' && this.canStart(null)) this.start(); }

  /** Palauttaa false, jos muutosta ei saa tehdä. */
  private change(p: Human, m: Exclude<LobbyMessage, { t: 'create' | 'join' | 'rejoin' | 'leave' | 'begin' }>): boolean {
    switch (m.t) {
      case 'name': p.name = m.name; return true;
      case 'faction': p.faction = m.faction; p.ready = false; return true;
      case 'ready': p.ready = m.ready; return true;
      case 'seat':
        if (this.seats[m.seat] !== null) return false; // myös paikka, jota ei ole
        this.seats[this.seats.indexOf(p)] = null;
        this.seats[m.seat] = p;
        break;
      default: {
        if (p !== this.host) return false;
        if (m.t === 'setSeat') {
          const old = this.seats[m.seat];
          if (old === undefined || old?.kind === 'human' || (m.use === 'ai' && !this.hub.options.createAi)) return false;
          if (m.use === 'closed' && (old?.kind === 'closed' || !this.canClose(m.seat))) return false;
          this.seats[m.seat] = m.use === 'ai' ? { kind: 'ai', level: m.level, faction: m.faction } : m.use === 'closed' ? CLOSED : null;
          this.enforceMapSize();
        } else if (m.t === 'addSeat') {
          if (!this.addSeat(m.team)) return false;
          this.enforceMapSize();
        } else if (m.t === 'mode') {
          // Suljetut paikat avautuvat. Joukkueissa paikkoja on vähintään neljä, ja kaikki nykyiset pelaajat mahtuvat.
          const seats = this.seats.map((s) => (s?.kind === 'closed' ? null : s)), taken = seats.filter(isPlayer);
          const layout = m.mode === 'teams' ? teamLayout(taken.length) : LAYOUTS[m.mode];
          if (!this.hub.modes.includes(m.mode) || taken.length > layout.length) return false;
          this.seats = seats.length > layout.length ? taken : seats;
          while (this.seats.length < layout.length) this.seats.push(null);
          this.teams = [...layout];
          this.mode = m.mode;
          this.enforceMapSize();
        } else if (m.t === 'speed') this.speed = m.speed;
        else if (m.t === 'mapKind') {
          this.mapKind = m.mapKind;
          this.enforceMapSize(); // Saaristo vaihtaa pienen ja keskikokoisen kartan suureksi
        } else if (m.t === 'mapSize') {
          if (!this.sizeFits(m.mapSize)) return false;
          this.mapSize = m.mapSize;
        } else if (m.t === 'teamSpawn') this.teamSpawn = m.teamSpawn;
        else if (m.t === 'seasons') this.seasons = m.seasons;
        else if (m.t === 'dayNight') this.dayNight = m.dayNight;
        else if (m.t === 'startSeason') this.startSeason = m.startSeason;
        else if (m.t === 'startNight') this.startNight = m.startNight;
        else if (m.t === 'climatePace') this.climatePace = m.climatePace;
        else if (m.t === 'spectator') this.spectator = { ...m.spectator };
        else { this.seed = m.seed; this.seedBy = m.seed ? p : null; }
      }
    }
    for (const h of this.humans) h.ready = false; // asetelma muuttui: jokainen hyväksyy sen uudestaan
    return true;
  }

  publish(): void {
    const seats = this.seats.map((s, i): SeatView => {
      const team = this.teams[i]!;
      // Odotushuoneessa luoja on aina valmis: hän aloittaa ottelun itse.
      if (s?.kind === 'human') return { team, kind: 'human', name: s.name, faction: s.faction, level: null, ready: s.ready || (s === this.host && this.phase === 'lobby'), connected: s.conn !== null, host: s === this.host };
      if (s?.kind === 'closed') return { team, kind: 'closed', name: '', faction: 'brute', level: null, ready: false, connected: false, host: false };
      if (s) return { team, kind: 'ai', name: AI_NAMES[s.level], faction: s.faction, level: s.level, ready: true, connected: true, host: false };
      return { team, kind: 'open', name: '', faction: 'brute', level: null, ready: false, connected: false, host: false };
    });
    for (const p of this.humans) {
      tell(p.conn, {
        t: 'room', room: {
          code: this.code, phase: this.phase, mode: this.mode, modes: this.hub.modes, ai: this.hub.options.createAi !== undefined, speed: this.speed,
          mapKind: this.mapKind, mapSize: this.mapSize, teamSpawn: this.teamSpawn, seasons: this.seasons, dayNight: this.dayNight,
          startSeason: this.startSeason, startNight: this.startNight, climatePace: this.climatePace,
          spectator: { ...this.spectator },
          seats, you: this.seats.indexOf(p), customSeed: this.seed !== '', seed: this.seedBy === p && p === this.host ? this.seed : null,
        },
      });
    }
  }

  // ---- Ottelu ----
  /** Voiko ottelun aloittaa: paikat on täytetty ja muut ihmiset ovat valmiina. by = aloittaja, jonka valmiutta ei kysytä. */
  private canStart(by: Human | null): boolean {
    if (this.phase === 'match') return false;
    const waits = (h: Human): boolean => !h.conn || (h !== by && !h.ready);
    if (this.mode === 'ffa') return this.occupiedCount >= 2 && this.humans.length > 0 && !this.humans.some(waits);
    // Kaksi puolta: vapaat paikat täytetään (suljetut jäävät pois), ja kummallakin puolella on joku.
    const sides = ([0, 1] as const).every((t) => this.seats.some((s, i) => this.teams[i] === t && isPlayer(s)));
    return sides && !this.seats.some((s) => s === null || (s.kind === 'human' && waits(s)));
  }
  private start(): void {
    const ffa = this.mode === 'ffa';
    this.enforceMapSize();
    const active: { lobbySeat: number; occ: Human | Ai; team: Team }[] = [];
    this.seats.forEach((s, i) => {
      if (!isPlayer(s)) return;
      active.push({ lobbySeat: i, occ: s, team: ffa ? (active.length as Team) : this.teams[i]! });
    });
    const seed = this.seed || randomHex(6);
    for (const p of this.humans) { p.ready = false; p.last = []; }
    // Botit saavat joka ottelussa uudet hauskat nimet. Huoneessa ne ovat Botti 1, Botti 2 jne., joten taso kerrotaan nimessä.
    const botNames = pickBotNames(seed, active.filter((a) => a.occ.kind === 'ai').length, active.flatMap((a) => (a.occ.kind === 'human' ? [a.occ.name] : [])));
    const names = active.map((a) => (a.occ.kind === 'human' ? a.occ.name : botTitle(botNames.shift()!, a.occ.level)));
    let thinkers = 0; // jokainen tekoäly ajattelee eri askelilla, jottei yksittäinen askel veny
    const record: MatchRecord = {
      room: this.roomRecord(), number: this.matches + 1, seed, ffa, spectator: { ...this.spectator },
      setup: {
        seed, mapSize: MAP_SIZES[this.mapSize],
        ...(this.mapKind === 'classic' ? {} : { mapKind: this.mapKind }),
        ...(this.mode === 'teams' ? { teamSpawn: this.teamSpawn } : {}),
        ...(ffa ? { ffa: true } : {}),
        forgedStart: false,
        seasons: this.seasons,
        dayNight: this.dayNight,
        startSeason: this.startSeason,
        startNight: this.startNight,
        climatePace: this.climatePace,
        players: active.map((a, i) => ({
          faction: a.occ.faction, team: a.team, control: 'seat', name: names[i]!, // nimi näkyy myös liittolaisille
          ...(ffa ? { color: a.lobbySeat } : {}),
          ...(a.occ.kind === 'ai' ? { bot: true } : {}), // tekoälyn reittejä ei lasketa turhaan
        })),
      },
      players: active.map((a, i) => ({ team: a.team, human: a.occ.kind === 'human', name: names[i]!, faction: a.occ.faction, color: a.lobbySeat })),
      playing: active.map((a) => (a.occ.kind === 'human' ? a.lobbySeat : -1)),
      ais: active.map((a) => (a.occ.kind === 'ai' ? { level: a.occ.level, seed: randomHex(6), shift: thinkers++ } : null)), // oma siemen, ei kartan
    };
    try {
      this.run(record, null);
    } catch (e) {
      console.error('Ottelun aloitus epäonnistui:', e);
      this.runner = null;
      this.phase = 'lobby';
      for (const p of this.humans) fail(p.conn, 'failed');
      this.publish();
    }
  }

  /** Huoneen asetelma tallennettavaksi. */
  private roomRecord(): RoomRecord {
    const host = this.host ? this.seats.indexOf(this.host) : -1;
    return {
      code: this.code, mode: this.mode, teams: [...this.teams], host, speed: this.speed,
      seats: this.seats.map((s): SavedOccupant => (s?.kind === 'human' ? { kind: 'human', token: s.token, name: s.name, faction: s.faction } : s ? { ...s } : null)),
      mapKind: this.mapKind, mapSize: this.mapSize, teamSpawn: this.teamSpawn, seasons: this.seasons, dayNight: this.dayNight,
      startSeason: this.startSeason, startNight: this.startNight, climatePace: this.climatePace, spectator: { ...this.spectator }, customSeed: this.seed !== '',
    };
  }

  /** Kesken jäänyt ottelu rakennetaan uudestaan: huone, pelaajien tunnukset ja ottelu, joka toistetaan kirjauksesta. */
  restore(saved: SavedMatch, ready: (ok: boolean) => void): void {
    const r = saved.record.room;
    this.mode = r.mode; this.teams = [...r.teams]; this.speed = r.speed;
    this.mapKind = r.mapKind; this.mapSize = r.mapSize; this.teamSpawn = r.teamSpawn; this.seasons = r.seasons; this.dayNight = r.dayNight;
    this.startSeason = r.startSeason; this.startNight = r.startNight; this.climatePace = r.climatePace; this.spectator = { ...r.spectator };
    this.seats = r.seats.map((s): Occupant => {
      if (s?.kind === 'human') {
        const p: Human = { kind: 'human', token: s.token, name: s.name, faction: s.faction, ready: false, conn: null, room: this, hold: null, last: [] };
        this.hub.remember(p);
        return p;
      }
      return s?.kind === 'closed' ? CLOSED : s ? { ...s } : null;
    });
    const host = this.seats[r.host];
    this.host = host?.kind === 'human' ? host : this.humans[0] ?? null;
    if (r.customSeed) { this.seed = saved.record.seed; this.seedBy = this.host; }
    const from = (image: SavedImage | undefined): RunnerRestore => ({
      entries: saved.entries, tick: saved.tick, check: saved.check, ...(saved.clock ? { clock: saved.clock } : {}),
      ...(image ? { image, retry: (later) => {
        console.warn('Ottelun kuva ei kelvannut, joten ottelu toistetaan alusta.');
        this.run(saved.record, from(undefined));
        this.playing.forEach((p, i) => { if (p?.conn) this.runner?.reconnect(i); });
        for (const l of later) this.runner?.giveUp(l.seat, l.reason);
      } } : {}),
      done: (ok) => {
        if (ok && saved.check && this.runner && this.runner.fingerprint() !== saved.check) console.warn('Palautettu ottelu ei ole täsmälleen sama kuin tallennettu.');
        if (ok) this.hub.options.journal?.resume(() => this.journalState());
        ready(ok);
      },
    });
    this.run(saved.record, from(saved.image));
    this.touch();
  }
  private journalState(): JournalState {
    return { tick: this.runner?.tick ?? 0, check: this.runner?.fingerprint() ?? '', ...(this.runner ? { clock: this.runner.clock() } : {}) };
  }

  /** Ottelu alkaa (restore = null) tai rakennetaan uudestaan kirjauksesta. */
  private run(record: MatchRecord, restore: RunnerRestore | null): void {
    const match = this.hub.options.createMatch(record.setup);
    this.matches = record.number;
    this.playing = record.playing.map((i) => { const s = i >= 0 ? this.seats[i] : null; return s?.kind === 'human' ? s : null; });
    const players = record.players.map((p, i) => {
      const a = record.ais[i], ai = a ? this.hub.options.createAi!(match.seat(i as 0), a.level, a.seed, a.shift) : null;
      return { ...p, ...(ai ? { think: () => ai.think(), ...(ai.memory && ai.forget ? { mind: { memory: ai.memory, forget: () => ai.forget!() } } : {}) } : {}) };
    });
    const journal = this.hub.options.journal;
    this.phase = 'match';
    this.publish();
    const playing = this.playing;
    this.runner = new Runner(match, players, record.room.speed, record.seed, record.number, {
      send: (i, data) => playing[i]?.conn?.send(data),
      buffered: (i) => playing[i]?.conn?.buffered ?? 0,
      ended: (results) => {
        journal?.end();
        playing.forEach((p, i) => { if (p) { p.last = results[i]; if (!p.conn && this.seats.includes(p)) this.holdSeat(p); } });
        this.phase = 'over';
        this.seed = ''; this.seedBy = null; // siemen on nyt kaikkien tiedossa
        this.publish();
      },
    }, { ...TIMING, ...this.hub.options.timing }, {
      ffa: record.ffa, spectator: { ...record.spectator },
      // Kirjaus tallentuu joka askeleen jälkeen, joten luojan sivun kaatuessa menetetään enintään viimeinen askel.
      ...(journal ? { log: (e) => journal.add(e), clockChanged: () => journal.flush(), stepped: () => journal.flush(), ...(journal.image ? { image: (im) => journal.image!(im) } : {}) } : {}),
      ...(restore ? { restore } : {}),
    });
    if (!restore) journal?.begin(record, () => this.journalState());
  }
}

/** Viestiraja: hetkellinen ryöppy sallitaan, mutta keskiarvo ei ylitä rajaa. */
class Bucket {
  private left: number;
  private at = performance.now();
  dropped = 0;
  constructor(private readonly rate: number, private readonly size = rate) { this.left = size; }
  take(cost = 1): boolean {
    const now = performance.now();
    this.left = Math.min(this.size, this.left + ((now - this.at) / 1000) * this.rate);
    this.at = now;
    if (this.left < Math.min(cost, this.size)) { this.dropped++; return false; }
    if (this.left > this.size / 2) this.dropped = 0;
    this.left -= cost;
    return true;
  }
}
/** Käskyn hinta palvelimelle: yksi jokaisesta vaiheesta ja muiden kuin rakennusvaiheiden ylimääräisestä paikasta, ja pitkistä linjoista lisää. */
export const orderWork = (s: CommandSpec): number =>
  [s, ...(s.then ?? [])].reduce((n, q) => n + 1 + (q.kind === 'build' || q.kind === 'mine' ? 0 : Math.max(0, q.points.length - 1)) + Math.floor((q.line?.length ?? 0) / 50), 0);
const FLOOD = 600; // näin monta hylättyä viestiä peräkkäin katkaisee yhteyden

export class Hub {
  readonly modes: Mode[];
  readonly emptyRoomMs: number;
  readonly seatHoldMs: number;
  private rooms = new Map<string, Room>();
  private players = new Map<string, Human>();

  constructor(readonly options: HubOptions) {
    this.modes = options.modes ?? ['duel'];
    this.emptyRoomMs = options.emptyRoomMs ?? 5 * 60_000;
    this.seatHoldMs = options.seatHoldMs ?? 60_000;
  }
  get roomCount(): number { return this.rooms.size; }

  /** Uusi yhteys. Palautetut funktiot kutsutaan, kun viesti tulee tai yhteys katkeaa. */
  connect(conn: Conn): { message(raw: string): void; closed(): void } {
    let me: Human | null = null;
    const bucket = new Bucket(LIMITS.perSecond), work = new Bucket(LIMITS.workPerSecond, LIMITS.work);
    const mine = (): Human | null => (me && me.conn === conn ? me : (me = null)); // paikka voi siirtyä toiselle yhteydelle
    tell(conn, { t: 'hello', version: PROTOCOL_VERSION });
    const enter = (m: ClientMessage): void => {
      const p = mine();
      if (m.t === 'pong') return;
      if (m.t === 'rejoin') {
        const old = this.players.get(m.token);
        if (!old) fail(conn, 'gone');
        else if (old !== p) { p?.room.remove(p); me = old; old.room.attach(old, conn); }
      } else if (m.t === 'create' || m.t === 'join') {
        if (p) { fail(conn, 'notAllowed'); return; }
        const room = m.t === 'create'
          ? this.open(m.mapSize, m.seasons, m.dayNight, m.startSeason, m.startNight, m.climatePace, m.mapKind)
          : this.rooms.get(m.code), problem = room ? room.joinProblem : m.t === 'create' ? 'tooMany' : 'noRoom';
        if (!room || problem) { fail(conn, problem ?? 'noRoom'); return; }
        me = { kind: 'human', token: randomToken(18), name: m.name, faction: m.faction, ready: false, conn, room, hold: null, last: [] };
        this.players.set(me.token, me);
        if (m.t === 'create' && m.players !== undefined) room.prepare(m.players);
        room.add(me);
      } else if (p) p.room.receive(p, m);
      else fail(conn, m.t === 'leave' ? 'gone' : 'notAllowed');
    };
    return {
      message: (raw) => {
        if (!bucket.take()) {
          if (bucket.dropped === 1) fail(conn, 'slow');
          if (bucket.dropped === FLOOD) conn.close(CLOSE.flood, 'Liikaa viestejä.');
          return;
        }
        const m = parseClientMessage(raw);
        if (!m) { fail(conn, 'badMessage'); return; }
        if (m.t === 'cmd' && !work.take(orderWork(m.spec))) { if (work.dropped === 1) fail(conn, 'slow'); return; }
        try { enter(m); } catch (e) { console.error('Viestin käsittely epäonnistui:', e); }
      },
      closed: () => { const p = mine(); if (p) p.room.detach(p); },
    };
  }

  private open(
    mapSize: MapSizeKey = 'medium', seasons = true, dayNight = true,
    startSeason: Season = 'summer', startNight = false, climatePace: ClimatePace = 'normal', mapKind: MapKind = 'classic',
  ): Room | null {
    if (this.rooms.size >= (this.options.maxRooms ?? 50)) return null;
    let code: string;
    const first = this.options.codeFirst ?? LETTERS;
    do code = first[randomInt(first.length)] + Array.from({ length: CODE_LENGTH - 1 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const room = new Room(code, this, mapSize, seasons, dayNight, startSeason, startNight, climatePace, mapKind);
    this.rooms.set(code, room);
    return room;
  }
  forget(p: Human): void { this.players.delete(p.token); }
  remember(p: Human): void { this.players.set(p.token, p); }
  /**
   * Rakentaa kesken jääneen ottelun uudestaan samalla koodilla ja pelaajien tunnuksilla. Pelaajat voivat palata heti, ja he
   * näkevät edistymisen, kunnes ottelu on toistettu kirjatussa askeleessa. Palauttaa false, jos se epäonnistui.
   */
  restore(saved: SavedMatch): Promise<boolean> {
    const code = saved.record.room.code;
    if (this.rooms.has(code)) return Promise.resolve(false);
    const room = new Room(code, this);
    this.rooms.set(code, room);
    return new Promise((ok) => {
      try { room.restore(saved, ok); } catch (e) {
        console.error('Ottelun palautus epäonnistui:', e);
        this.close(room);
        ok(false);
      }
    });
  }
  /** Sivun sulkeutuessa huonetta ei suljeta, jos ottelu on kesken ja tallessa: luoja voi palata siihen. */
  get resumable(): boolean { return this.options.journal?.live === true && [...this.rooms.values()].some((r) => r.inMatch); }
  close(room: Room, keep = false): void { room.dispose(keep); this.rooms.delete(room.code); }
  /** keep = kesken oleva ottelu jää talteen (journal.keep), muuten tallennus poistetaan. */
  dispose(keep = false): void { for (const r of this.rooms.values()) this.close(r, keep); }
}
