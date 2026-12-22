// Verkkopelin valikot: huoneen luominen, liittyminen ja odotushuone.
import { CLIMATE_LABELS, CLIMATE_PACE_NAMES, DAY_PHASE_LABELS, MAP_KIND_NAMES, MAP_KIND_TEXTS, SEASON_NAMES, getLang, onOffLabel, shownName, tr } from '../i18n';
import type { LobbyClient, LobbyState } from '../net/client';
import { isRelayCode } from '../net/relay-codes';
import type { OnlineServer } from '../net/servers';
import { CLIMATE_PACES, LIMITS, MAP_SIZE_KEYS, SEASON_KEYS, SPECTATOR_MODES, TEAM_SPAWN_MODES, type AiLevel, type RoomView } from '../net/protocol';
import { MAP_KINDS, type ClimatePace, type Faction, type MapKind, type MapSizeKey, type Season } from '../sim/types';
import { ChatBox } from './chat';
import { button, copyButton, h, setAttr, setText, show } from './dom';
import { SpeedPicker } from './hud';
import { icon } from './icons';
import { inkPlainButtons } from './ink';
import { KING_NAMES_KEY } from './hotkeys';
import { FactionPicker, kingNamesLabel, sureButton, TogglePicker } from './menus';
import { FACTION_NAMES } from './names';
import { Pages } from './pages';
import { restoringPercent, canBegin, climateOf, codeProblem, endText, explainError, inviteLink, isLargeMapRequired, isMapSizeAllowed, LEVEL_NAMES, MAP_SIZE_NAMES, mapKindOf, mapSizeNote, mapSizeProblem, MODE_NAMES, SEAT_STATE, seatGroups, SPECTATOR_MODE_NAMES, spectatorOf, TEAM_SPAWN_NAMES, tidyCode, waitingFor, type SeatRow } from './online';
import { NAME_MAX, ONLINE_PLAYERS, cloudflareRecommended, withMapKind, withOnlinePlayers, type Settings } from './settings';

const supabaseCrowded = (): string => tr('With more than 4 players, Supabase may lag or disconnect players.', 'Yli neljän pelaajan ottelussa Supabase voi pätkiä tai katkaista yhteyksiä.');
const FACTIONS: readonly Faction[] = ['brute', 'noble'];
const LEVELS: readonly AiLevel[] = ['easy', 'normal', 'hard'];

/** Nappirivi, jossa yksi on valittuna. Lukittuna (muut kuin huoneen luoja) sama rivi näkyy haaleana eikä sitä voi muuttaa. */
function group<K extends string>(label: string, all: readonly K[], names: Record<K, string>, now: K, pick: (k: K) => void, cls?: string, locked = false): HTMLElement {
  return lockable(h('div', { class: cls ? `ryhma ${cls}` : 'ryhma', role: 'group', 'aria-label': label }, ...all.map((k) => {
    const b = button(names[k], () => { if (k !== now) pick(k); }, { cls: 'valinta' });
    setAttr(b, 'aria-pressed', String(k === now));
    return b;
  })), locked);
}

/** Lukitsee valitsinryhmän: napit pois käytöstä ja ryhmä haaleaksi. */
function lockable<T extends HTMLElement>(el: T, locked: boolean): T {
  el.classList.toggle('lukittu', locked);
  if (locked) for (const b of el.querySelectorAll('button')) b.disabled = true;
  return el;
}

export class OnlineMenu {
  readonly el: HTMLElement = h('main', { class: 'ruutu verkko-ruutu', hidden: true });
  private entry!: EntryCard;
  private room!: RoomCard;
  private wait!: HTMLElement;
  private waitText!: HTMLElement;
  private waitHelp!: HTMLElement;
  private waitCancel!: HTMLElement;
  private waitQuit!: HTMLElement;      // luojan lähtö lopettaa ottelun kaikilta, joten se vaatii toisen klikkauksen
  private waitBar!: HTMLProgressElement; // luojan palatessa ottelun palautuksen edistyminen
  private settings: Settings;

  constructor(private lobby: LobbyClient, private servers: readonly OnlineServer[], settings: Settings, private onchange: (s: Settings) => void, private back: () => void) {
    this.settings = settings;
    inkPlainButtons(this.el);
    this.build();
  }

  private build(): void {
    const codeVal = this.entry?.codeValue ?? '';
    this.entry = new EntryCard(this.lobby, this.servers, this.settings, (s) => { this.settings = s; this.onchange(s); }, this.back, codeVal);
    this.room = new RoomCard(
      this.lobby,
      () => (this.servers.includes('cloudflare') ? this.settings.onlineServer : null),
      (faction) => { this.entry.setFaction(faction); },
      (mapKind) => { this.entry.setMapKind(mapKind); },
      (mapSize) => { this.entry.setMapSize(mapSize); },
      (seasons) => { this.entry.setSeasons(seasons); },
      (dayNight) => { this.entry.setDayNight(dayNight); },
      (startSeason) => { this.entry.setStartSeason(startSeason); },
      (startNight) => { this.entry.setStartNight(startNight); },
      (climatePace) => { this.entry.setClimatePace(climatePace); },
    );
    this.waitText = h('p', { class: 'johdanto' });
    this.waitHelp = h('p', { class: 'selitys' });
    this.waitBar = h('progress', { max: '1', value: '0', hidden: true });
    this.waitCancel = button(tr('Cancel', 'Peru'), () => this.lobby.leave());
    this.waitQuit = sureButton(tr('End match', 'Lopeta ottelu'), tr('End it for everyone? Click again.', 'Lopetetaanko kaikilta? Klikkaa uudestaan.'), () => this.lobby.leave());
    this.wait = h('div', { class: 'pergamentti revittu kortti odotus', role: 'status' }, h('h1', {}, tr('Online', 'Verkkopeli')), this.waitText, this.waitBar, this.waitHelp, this.waitCancel, this.waitQuit);
    this.el.replaceChildren(this.entry.el, this.wait, this.room.el);
  }

  retranslate(settings: Settings): void {
    this.settings = settings;
    this.build();
    this.update(this.lobby.state);
  }

  open(settings: Settings, code: string): void { this.settings = settings; this.el.hidden = false; this.entry.open(settings, code); this.update(this.lobby.state); }
  update(s: LobbyState): void {
    // Ottelua palautetaan kirjauksesta (luoja palasi): latausruutu edistymisineen, kunnes ottelu näkyy.
    const restoring = s.room?.phase === 'match' && !s.game && s.status?.restoring !== undefined ? s.status.restoring : null;
    const busy = (!s.room && s.connection !== 'off') || restoring !== null;
    show(this.entry.el, !s.room && !busy);
    show(this.wait, busy);
    show(this.room.el, s.room !== null && !busy);
    show(this.waitBar, restoring !== null);
    const ends = restoring !== null && s.room!.seats[s.room!.you]?.host === true;
    show(this.waitCancel, !ends);
    show(this.waitQuit, ends);
    if (restoring !== null) {
      const host = s.room!.seats[s.room!.you]?.host === true;
      this.waitBar.value = restoring;
      setText(this.waitText, host
        ? tr(`Restoring the match… ${restoringPercent(restoring)}%`, `Palautetaan ottelua… ${restoringPercent(restoring)} %`)
        : tr(`Waiting for the host… ${restoringPercent(restoring)}%`, `Odotetaan huoneen luojaa… ${restoringPercent(restoring)} %`));
      setText(this.waitHelp, host
        ? tr('The match is replayed to where it stopped. The other players are waiting for you.', 'Ottelu kelataan kohtaan, johon se jäi. Muut pelaajat odottavat sinua.')
        : tr('The host is back and restoring the match. It will continue where it left off.', 'Huoneen luoja palasi ja palauttaa ottelua. Peli jatkuu siitä, mihin se jäi.'));
    } else if (busy && s.hostAway) {
      setText(this.waitText, tr('Waiting for the host…', 'Odotetaan huoneen luojaa…'));
      setText(this.waitHelp, tr('The host disconnected. The match waits for them for a few minutes.', 'Huoneen luoja katosi. Peli odottaa hänen paluutaan muutaman minuutin.'));
    } else if (busy) {
      const again = s.connection === 'retrying';
      setText(this.waitText, again
        ? tr('Server not responding. Retrying…', 'Palvelin ei vastaa. Yritetään uudestaan…')
        : this.lobby.canResume ? tr('Rejoining match…', 'Palataan peliin…') : tr('Connecting to server…', 'Yhdistetään palvelimeen…'));
      setText(this.waitHelp, again ? tr('Your seat in the room will be held briefly.', 'Paikkasi huoneessa säilyy hetken.') : '');
    }
    this.entry.fail(explainError(s.error));
    if (s.room) this.room.update(s, s.room);
  }
}

class EntryCard {
  readonly el: HTMLElement;
  private name: HTMLInputElement;
  private code: HTMLInputElement;
  private faction: FactionPicker;
  private kingNames: TogglePicker;
  private create: HTMLButtonElement;
  private options = h('div', { class: 'pino' });
  private error = h('p', { class: 'virhe', role: 'alert' });

  constructor(lobby: LobbyClient, private servers: readonly OnlineServer[], private settings: Settings, private onchange: (s: Settings) => void, back: () => void, initialCode = '') {
    this.name = h('input', { id: 'nimi', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', spellcheck: 'false', placeholder: tr('Player', 'Pelaaja'), value: settings.name });
    this.code = h('input', { id: 'koodi', class: 'koodi', type: 'text', maxlength: '12', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ABCDE', value: initialCode });
    this.faction = new FactionPicker((f) => this.setFaction(f));
    this.faction.set(settings.faction);
    this.kingNames = new TogglePicker(kingNamesLabel(), (kingNames) => { this.kingNames.set(kingNames); this.change({ kingNames }); });
    this.kingNames.set(settings.kingNames);
    this.name.addEventListener('input', () => this.change({ name: this.name.value }));
    this.code.addEventListener('input', () => { const c = tidyCode(this.code.value); if (c !== this.code.value) this.code.value = c; this.fail(''); });
    this.create = button(tr('Create room', 'Luo huone'), () => lobby.create(
      this.settings.name.trim() || tr('Player', 'Pelaaja'),
      this.settings.faction,
      this.settings.mapSize,
      this.settings.seasons,
      this.settings.dayNight,
      this.settings.startSeason,
      this.settings.startNight,
      this.settings.climatePace,
      this.settings.mapKind,
      this.settings.onlinePlayers,
    ), { cls: 'paanappi' });
    const join = h('form', { class: 'pino' },
      h('h2', {}, tr('Join room', 'Liity huoneeseen')),
      h('p', {}, tr('Enter the code you received from a friend.', 'Kirjoita koodi, jonka sait kaverilta.')),
      h('label', { for: 'koodi' }, tr('Room code', 'Huoneen koodi')),
      this.code,
      h('button', { type: 'submit', class: 'paanappi' }, tr('Join', 'Liity')));
    join.addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = codeProblem(this.code.value);
      if (bad) { this.fail(bad); this.code.focus(); return; }
      lobby.join(tidyCode(this.code.value), this.settings.name.trim() || tr('Player', 'Pelaaja'), this.settings.faction);
    });
    this.el = h('div', { class: 'pergamentti revittu kortti verkko' },
      h('h1', {}, tr('Online', 'Verkkopeli')),
      h('p', { class: 'johdanto' }, tr('Play with friends online. One creates a room and the others join with the code.', 'Pelaa kavereiden kanssa verkossa. Yksi luo huoneen, ja muut liittyvät siihen koodilla.')),
      h('div', { class: 'nimirivi' },
        h('label', { for: 'nimi' }, tr('Your name', 'Nimesi')), this.name,
        h('span', { class: 'otsake' }, `${kingNamesLabel()} (${KING_NAMES_KEY.label})`), this.kingNames.el),
      h('h2', {}, tr('Choose your faction', 'Valitse puolesi')), this.faction.el,
      h('div', { class: 'palstat' },
        h('div', { class: 'pino' },
          h('h2', {}, tr('Create room', 'Luo huone')),
          h('p', {}, tr('You get a code to share with friends. You choose the speed and map.', 'Saat koodin, jonka voit antaa kaverille. Sinä valitset nopeuden ja kartan.')),
          this.options,
          this.create),
        join),
      h('div', { class: 'verkko-ala' }, button(tr('Back', 'Takaisin'), back), this.error)); // virhe samalla rivillä: se ei kasvata korttia
    this.drawOptions();
  }
  /** Pelaajamäärä ja palvelin. Palvelimen valinta näkyy vain, kun valittavaa on. */
  private drawOptions(): void {
    const { onlinePlayers, onlineServer } = this.settings, big = cloudflareRecommended(onlinePlayers);
    const players = tr('Players', 'Pelaajia'), server = tr('Server', 'Palvelin');
    const names: Record<OnlineServer, string> = { cloudflare: big ? tr('Cloudflare (recommended)', 'Cloudflare (suositeltu)') : 'Cloudflare', supabase: 'Supabase' };
    this.options.replaceChildren(
      h('span', { class: 'otsake' }, players),
      group(players, ONLINE_PLAYERS.map(String), Object.fromEntries(ONLINE_PLAYERS.map((n) => [n, String(n)])), String(onlinePlayers), (n) => {
        this.settings = withOnlinePlayers(this.settings, Number(n));
        this.onchange(this.settings);
        this.drawOptions();
      }, 'pelaajamaara'),
      ...(this.servers.length > 1 ? [
        h('span', { class: 'otsake' }, server),
        group(server, this.servers, names, onlineServer, (s) => { this.change({ onlineServer: s }); this.drawOptions(); }, 'palvelin'),
        ...(big && onlineServer === 'supabase' ? [h('p', { class: 'selitys' }, supabaseCrowded())] : []),
      ] : []));
  }
  get codeValue(): string { return this.code.value; }
  private change(o: Partial<Settings>): void { this.settings = { ...this.settings, ...o }; this.onchange(this.settings); }
  /** Huoneen luoja vaihtoi karttatyypin: palvelin vaihtaa liian pienen koon suureksi, ja sama tehdään asetuksiin. */
  setMapKind(mapKind: MapKind): void { this.change(withMapKind(this.settings, mapKind).settings); }
  setFaction(faction: Faction): void { this.faction.set(faction); this.change({ faction }); }
  setMapSize(mapSize: MapSizeKey): void { this.change({ mapSize }); }
  setSeasons(seasons: boolean): void { this.change({ seasons }); }
  setDayNight(dayNight: boolean): void { this.change({ dayNight }); }
  setStartSeason(startSeason: Season): void { this.change({ startSeason }); }
  setStartNight(startNight: boolean): void { this.change({ startNight }); }
  setClimatePace(climatePace: ClimatePace): void { this.change({ climatePace }); }
  open(s: Settings, code: string): void {
    this.settings = s;
    this.drawOptions();
    this.name.value = s.name;
    this.faction.set(s.faction);
    this.kingNames.set(s.kingNames);
    if (code) this.code.value = code;
    (s.name ? code ? this.code : this.create : this.name).focus();
  }
  fail(text: string): void { setText(this.error, text); }
}

class RoomCard {
  readonly el: HTMLElement;
  private code = h('strong', { class: 'huonekoodi' });
  private address = h('div', { class: 'osoite' });
  private modes = h('div');
  private seats = h('div', { class: 'paikat' });
  private speed: SpeedPicker;
  private mapKind = h('div', { class: 'pino' });
  private mapSize = h('div');
  private serverNote = h('p', { class: 'selitys' });
  private mapSizeNote = h('p', { class: 'selitys' });
  private teamSpawn = h('div', { class: 'pino' });
  private spectator = h('div', { class: 'pino' });
  private climate = h('div', { class: 'huone-ilmasto' });
  private seed = h('input', { id: 'huoneseed', type: 'text', maxlength: String(LIMITS.seed), autocomplete: 'off', spellcheck: 'false', placeholder: tr('empty = random', 'tyhjä = arvotaan') });
  private seedText = h('p');
  private last = h('p', { class: 'viime' });
  private wait = h('p', { class: 'tilanne', role: 'status' });
  private error = h('p', { class: 'virhe', role: 'alert' });
  private ready: HTMLButtonElement;
  private chat: ChatBox;
  private keys = new Map<HTMLElement, string>(); // mitä kussakin osassa nyt lukee

  constructor(
    private lobby: LobbyClient,
    private wanted: () => OnlineServer | null, // luojan valitsema palvelin, null = Cloudflarea ei ole asetettu
    private onfaction: (f: Faction) => void,
    private onmapkind: (k: MapKind) => void,
    private onmapsize: (k: MapSizeKey) => void,
    private onseasons: (on: boolean) => void,
    private ondaynight: (on: boolean) => void,
    private onstartseason: (s: Season) => void,
    private onstartnight: (n: boolean) => void,
    private onclimatepace: (p: ClimatePace) => void,
  ) {
    this.speed = new SpeedPicker((v) => { if (v !== lobby.state.room?.speed) lobby.setSpeed(v); });
    this.seed.addEventListener('change', () => { if (this.seed.value.trim() !== (lobby.state.room?.seed ?? '')) lobby.setSeed(this.seed.value); });
    // Muilla Valmis-nappi, huoneen luojalla Aloita peli.
    this.ready = button(tr('Ready', 'Valmis'), () => {
      lobby.clearError();
      if (this.mine?.host) lobby.begin(); else lobby.setReady(!this.mine?.ready);
    }, { cls: 'paanappi' });
    this.chat = new ChatBox((t) => lobby.say(t), false);
    const pages = new Pages(tr('Room', 'Huone'), 'huonesivut', { beside: true });
    pages.fill([
      { name: tr('Players', 'Pelaajat'), el: h('div', { class: 'pino' }, this.modes, this.seats, this.serverNote) },
      { name: tr('Match settings', 'Ottelun asetukset'), el: h('div', { class: 'huone-asetukset' },
        h('div', { class: 'pino' }, this.mapKind,
          h('span', { class: 'otsake' }, tr('Map size', 'Kartan koko')), this.mapSize, this.mapSizeNote,
          this.teamSpawn,
          this.spectator),
        h('div', { class: 'pino' },
          this.climate,
          h('span', { class: 'otsake' }, tr('Speed', 'Nopeus')), this.speed.el,
          h('div', { class: 'koodikentta' }, h('label', { for: 'huoneseed' }, tr('Map seed', 'Karttakoodi')), this.seed, this.seedText))) },
    ]);
    this.el = h('div', { class: 'pergamentti revittu kortti verkko huone' },
      h('div', { class: 'huonepaa' },
        h('div', {}, h('span', { class: 'otsake' }, tr('Room code', 'Huoneen koodi')), h('div', { class: 'koodirivi' }, this.code, copyButton(() => lobby.state.room?.code ?? '', tr('Copy code', 'Kopioi koodi')))),
        this.address),
      this.last,
      pages.tabs,
      pages.body,
      this.chat.el,
      this.error,
      h('div', { class: 'alarivi' }, button(tr('Leave room', 'Poistu huoneesta'), () => lobby.leave()), this.wait, this.ready));
  }
  private get mine(): RoomView['seats'][number] | undefined { const r = this.lobby.state.room; return r?.seats[r.you]; }
  /** Rakentaa osan uudestaan vain, kun sen sisältö muuttuu, jottei klikkaus osu vaihtuvaan nappiin. */
  private fill(box: HTMLElement, what: unknown, make: () => (Node | string)[]): void {
    const key = JSON.stringify(what);
    if (this.keys.get(box) === key) return;
    this.keys.set(box, key);
    box.replaceChildren(...make());
  }

  update(s: LobbyState, r: RoomView): void {
    const fi = getLang() === 'fi';
    const host = !!r.seats[r.you]?.host, live = r.phase !== 'match';
    setText(this.code, r.code);
    this.fill(this.address, [getLang(), r.code], () => this.invite(r.code));
    show(this.modes, r.modes.length > 1);
    this.fill(this.modes, [getLang(), r.mode, r.modes, host], () => [group(tr('Game mode', 'Pelimuoto'), r.modes, MODE_NAMES, r.mode, (m) => this.lobby.setMode(m), 'pelimuoto', !host)]);
    const groups = seatGroups(r);
    this.fill(this.seats, [getLang(), groups], () => groups.flatMap((g) => {
      const add = g.canAdd && g.team !== null ? [button(tr('+ Add seat', '+ Lisää paikka'), () => this.lobby.addSeat(g.team!), { cls: 'lisaa-paikka' })] : [];
      return [
        ...(g.title ? [h('div', { class: 'puolen-otsikko' }, h('h3', {}, g.title), ...add)] : add),
        ...g.rows.map((row) => this.row(row)),
      ];
    }));
    // Huone ei voi vaihtaa palvelinta kesken, koska koodi kertoo sen. Luoja saa tiedon, jos Cloudflare ei vastannut tai paikkoja tuli yli neljä.
    const wanted = host && !isRelayCode(r.code) ? this.wanted() : null;
    const crowded = wanted !== null && r.mode !== 'ffa' && cloudflareRecommended(r.seats.filter((x) => x.kind !== 'closed').length);
    const serverNote = wanted === 'cloudflare'
      ? [tr('Cloudflare did not respond, so the room was created on Supabase. Friends join with the code as usual.', 'Cloudflare ei vastannut, joten huone luotiin Supabaseen. Kaverit liittyvät koodilla kuten muutenkin.'), ...(crowded ? [supabaseCrowded()] : [])].join(' ')
      : crowded ? tr('This room is on Supabase. With more than 4 players, Cloudflare is recommended: create a new room to switch.', 'Tämä huone on Supabasessa. Yli neljälle pelaajalle suositellaan Cloudflarea: vaihda luomalla uusi huone.') : '';
    show(this.serverNote, serverNote !== '');
    setText(this.serverNote, serverNote);
    this.speed.set(r.speed);
    this.speed.lock(!host);
    // Karttatyyppi: luoja valitsee, muut näkevät saman valinnan lukittuna.
    const kind = mapKindOf(r);
    this.fill(this.mapKind, [getLang(), kind, host], () => [
      h('span', { class: 'otsake' }, MAP_KIND_TEXTS.map),
      group(MAP_KIND_TEXTS.map, MAP_KINDS, MAP_KIND_NAMES, kind, (k) => { this.lobby.setMapKind(k); this.onmapkind(k); }, 'karttatyyppi', !host),
      h('p', { class: 'selitys' }, kind === 'archipelago' ? MAP_KIND_TEXTS.archipelagoHelp : MAP_KIND_TEXTS.classicHelp),
    ]);
    const largeOnly = isLargeMapRequired(r);
    this.fill(this.mapSize, [getLang(), r.mapSize, host, largeOnly, kind], () => [
      lockable(h('div', { class: 'ryhma karttakoko', role: 'group', 'aria-label': tr('Map size', 'Kartan koko') }, ...MAP_SIZE_KEYS.map((k) => {
        const ok = isMapSizeAllowed(r, k);
        const b = button(MAP_SIZE_NAMES[k], () => { if (ok && k !== r.mapSize) { this.lobby.setMapSize(k); this.onmapsize(k); } }, { cls: 'valinta', help: host ? mapSizeProblem(r, k) ?? undefined : undefined });
        setAttr(b, 'aria-pressed', String(k === r.mapSize));
        b.disabled = !ok;
        return b;
      })), !host),
    ]);
    const note = mapSizeNote(r);
    show(this.mapSizeNote, note !== '');
    setText(this.mapSizeNote, note);
    show(this.teamSpawn, r.mode === 'teams');
    this.fill(this.teamSpawn, [getLang(), r.teamSpawn, host], () => [
      h('span', { class: 'otsake' }, tr('Starting positions', 'Aloituspaikat')),
      group(tr('Starting positions', 'Aloituspaikat'), TEAM_SPAWN_MODES, TEAM_SPAWN_NAMES, r.teamSpawn, (ts) => this.lobby.setTeamSpawn(ts), 'sijoittelu', !host),
    ]);
    const spec = spectatorOf(r);
    show(this.spectator, r.mode === 'ffa');
    this.fill(this.spectator, [getLang(), spec, host], () => [
      h('span', { class: 'otsake' }, tr('Spectator mode (after elimination)', 'Katsojatila (putoamisen jälkeen)')),
      lockable(h('div', { class: 'ryhma katsojavalinta', role: 'group', 'aria-label': tr('Allowed spectator modes', 'Katsojatilan sallitut tilat') }, ...SPECTATOR_MODES.map((m) => {
        const b = button(SPECTATOR_MODE_NAMES[m], () => this.lobby.setSpectator({ ...spec, [m]: !spec[m] }), { cls: 'valinta' });
        setAttr(b, 'aria-pressed', String(spec[m]));
        return b;
      })), !host),
    ]);
    const { seasons, dayNight, startSeason, startNight, climatePace } = climateOf(r);
    this.fill(this.climate, [getLang(), seasons, dayNight, startSeason, startNight, climatePace, host], () => {
      const seasonLbl = seasons ? CLIMATE_LABELS.startSeason : CLIMATE_LABELS.seasonFixed;
      const timeLbl = dayNight ? CLIMATE_LABELS.startTime : CLIMATE_LABELS.timeFixed;
      const toggle = (label: string, val: boolean, pick: (v: boolean) => void, onTxt = onOffLabel(true), offTxt = onOffLabel(false)): HTMLElement =>
        lockable(h('div', { class: 'ryhma kytkin', role: 'group', 'aria-label': label },
          ...[true, false].map((v) => {
            const b = button(v ? onTxt : offTxt, () => { if (v !== val) pick(v); }, { cls: 'valinta' });
            setAttr(b, 'aria-pressed', String(v === val));
            return b;
          })), !host);
      return [
        h('div', { class: 'ilmasto-kohta' },
          h('span', { class: 'otsake' }, CLIMATE_LABELS.seasons),
          toggle(CLIMATE_LABELS.seasons, seasons, (v) => { this.lobby.setSeasons(v); this.onseasons(v); }),
        ),
        h('div', { class: 'ilmasto-kohta' },
          h('span', { class: 'otsake' }, CLIMATE_LABELS.dayNight),
          toggle(CLIMATE_LABELS.dayNight, dayNight, (v) => { this.lobby.setDayNight(v); this.ondaynight(v); }),
        ),
        h('div', { class: 'ilmasto-kohta ilmasto-koko' },
          h('span', { class: 'otsake' }, seasonLbl),
          group(seasonLbl, SEASON_KEYS, SEASON_NAMES, startSeason, (sv) => { this.lobby.setStartSeason(sv); this.onstartseason(sv); }, 'kausivalinta', !host),
        ),
        h('div', { class: 'ilmasto-kohta' },
          h('span', { class: 'otsake' }, timeLbl),
          toggle(timeLbl, !startNight, (isDay) => { const n = !isDay; this.lobby.setStartNight(n); this.onstartnight(n); }, DAY_PHASE_LABELS.day, DAY_PHASE_LABELS.night),
        ),
        ...(seasons || dayNight ? [
          h('div', { class: 'ilmasto-kohta' },
            h('span', { class: 'otsake' }, CLIMATE_LABELS.cycleLength),
            group(CLIMATE_LABELS.cycleLength, CLIMATE_PACES, CLIMATE_PACE_NAMES, climatePace, (pv) => { this.lobby.setClimatePace(pv); this.onclimatepace(pv); }, 'syklikesto', !host),
          ),
        ] : []),
      ];
    });
    show(this.seed, host); show(this.seedText, !host);
    if (document.activeElement !== this.seed) this.seed.value = r.seed ?? '';
    setText(this.seedText, r.customSeed ? tr('The host chose a custom map.', 'Huoneen luoja on valinnut kartan.') : tr('Random map.', 'Kartta arvotaan.'));
    const endNames = s.matchPlayers?.length ? s.matchPlayers.map((x) => shownName(x.name)) : r.seats.map((x) => x.name);
    const end = s.end && endText(s.end, s.game?.seat ?? r.you, endNames);
    show(this.last, !!end && live);
    if (end) setText(this.last, fi ? `Viime ottelu: ${end.title.toLowerCase()}. ${end.reason}` : `Last match: ${end.title.toLowerCase()}. ${end.reason}`);
    setText(this.wait, s.connection === 'online' ? waitingFor(r) : tr('Connection lost. Retrying…', 'Yhteys katkesi. Yritetään uudestaan…'));
    setText(this.error, explainError(s.error));
    const ready = !!r.seats[r.you]?.ready, usable = live && s.connection === 'online';
    if (host) {
      setText(this.ready.firstElementChild!, tr('Start game', 'Aloita peli'));
      this.ready.classList.add('paanappi');
      this.ready.disabled = !usable || !canBegin(r);
    } else {
      setText(this.ready.firstElementChild!, ready ? tr('Not ready', 'En ole vielä valmis') : tr('Ready', 'Valmis'));
      this.ready.classList.toggle('paanappi', !ready);
      this.ready.disabled = !usable;
    }
    this.chat.update(s.chat, r.you);
  }
  private invite(code: string): (Node | string)[] {
    const link = inviteLink(location, code);
    const fi = getLang() === 'fi';
    return link
      ? [h('span', { class: 'otsake' }, tr('Invite link', 'Osoite kaverille')), h('div', { class: 'koodirivi' }, h('code', {}, link), copyButton(() => link, tr('Copy link', 'Kopioi osoite')))]
      : [
        h('span', { class: 'otsake' }, tr('Invite link', 'Osoite kaverille')),
        fi
          ? h('p', {}, 'Anna kaverille osoite, jonka palvelin tulosti käynnistyessään. Tämä osoite (', h('code', {}, location.host), ') toimii vain tällä koneella.')
          : h('p', {}, 'Share the address printed by the server on startup. This address (', h('code', {}, location.host), ') only works on this computer.'),
      ];
  }
  private row(p: SeatRow): HTMLElement {
    const { lobby } = this, level: AiLevel = p.ai ?? 'normal';
    const side = p.own ? group(tr('Your faction', 'Puolesi'), FACTIONS, FACTION_NAMES, p.faction, (f) => { lobby.setFaction(f); this.onfaction(f); })
      : p.ai ? group(tr('AI faction', 'Tekoälyn puoli'), FACTIONS, FACTION_NAMES, p.faction, (f) => lobby.setAi(p.seat, level, f))
        : p.state !== 'open' && p.state !== 'closed' ? h('span', { class: 'puolinimi' }, FACTION_NAMES[p.faction]) : null;
    const swatch = p.color ? h('span', { class: 'varipiste', style: `background:${p.color}`, 'aria-hidden': 'true' }) : null;
    return h('div', { class: `paikka ${p.state}${p.own ? ' oma' : ''}` },
      ...(swatch ? [swatch] : []),
      h('div', { class: 'kuka' },
        p.host
          ? h('strong', { class: 'luoja' }, h('span', {}, p.title), h('span', { class: 'kruunu', title: tr('Host', 'Huoneen luoja') }, icon('crown')))
          : h('strong', {}, p.title),
        h('small', {}, p.note)),
      ...(side ? [side] : []),
      ...(p.canClose ? [button(tr('Close seat', 'Sulje paikka'), () => lobby.closeSeat(p.seat), { help: tr('Nobody can join this seat, and it is left out of the match.', 'Paikkaan ei voi liittyä, ja se jää ottelusta pois.') })] : []),
      ...(p.canOpen ? [button(tr('Reopen seat', 'Avaa paikka'), () => lobby.clearSeat(p.seat))] : []),
      ...(p.canTake ? [button(tr('Take seat', 'Siirry tähän'), () => lobby.takeSeat(p.seat))] : []),
      ...(p.canAddAi ? [button(tr('Add AI', 'Lisää tekoäly'), () => lobby.setAi(p.seat, 'normal', 'noble'))] : []),
      ...(p.ai ? [group(tr('AI difficulty', 'Tekoälyn taso'), LEVELS, LEVEL_NAMES, p.ai, (l) => lobby.setAi(p.seat, l, p.faction)), button(tr('Remove', 'Poista'), () => lobby.clearSeat(p.seat))] : []),
      // Luoja aloittaa pelin itse eikä paina Valmis-nappia, joten hänen omalla rivillään tila vain hämäisi (tyhjä pitää sarakkeen).
      ...(p.state === 'open' || p.state === 'closed' ? [] : [h('span', { class: 'valmius' }, p.own && p.host ? '' : SEAT_STATE[p.state])]));
  }
}
