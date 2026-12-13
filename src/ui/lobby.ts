// Verkkopelin valikot: huoneen luominen, liittyminen ja odotushuone.
import type { LobbyClient, LobbyState } from '../net/client';
import { LIMITS, MAP_SIZE_KEYS, SPECTATOR_MODES, TEAM_SPAWN_MODES, type AiLevel, type RoomView } from '../net/protocol';
import type { Faction, MapSizeKey } from '../sim/types';
import { ChatBox } from './chat';
import { button, copyButton, h, setAttr, setText, show } from './dom';
import { SpeedPicker } from './hud';
import { FactionPicker } from './menus';
import { FACTION_NAMES } from './names';
import { codeProblem, endText, explainError, inviteLink, isLargeMapRequired, isMapSizeAllowed, LEVEL_NAMES, MAP_SIZE_NAMES, mapSizeName, MODE_NAMES, SEAT_STATE, seatGroups, SPECTATOR_MODE_NAMES, spectatorOf, spectatorSummary, speedName, TEAM_SPAWN_NAMES, tidyCode, waitingFor, type SeatRow } from './online';
import { NAME_MAX, type Settings } from './settings';

const FACTIONS: readonly Faction[] = ['brute', 'noble'];
const LEVELS: readonly AiLevel[] = ['easy', 'normal', 'hard'];

/** Nappirivi, jossa yksi on valittuna. */
function group<K extends string>(label: string, all: readonly K[], names: Record<K, string>, now: K, pick: (k: K) => void, cls?: string): HTMLElement {
  return h('div', { class: cls ? `ryhma ${cls}` : 'ryhma', role: 'group', 'aria-label': label }, ...all.map((k) => {
    const b = button(names[k], () => { if (k !== now) pick(k); }, { cls: 'valinta' });
    setAttr(b, 'aria-pressed', String(k === now));
    return b;
  }));
}

export class OnlineMenu {
  readonly el: HTMLElement;
  private entry: EntryCard;
  private room: RoomCard;
  private wait: HTMLElement;
  private waitText = h('p', { class: 'johdanto' });
  private waitHelp = h('p', { class: 'selitys' });

  constructor(private lobby: LobbyClient, settings: Settings, onchange: (s: Settings) => void, back: () => void) {
    this.entry = new EntryCard(lobby, settings, onchange, back);
    this.room = new RoomCard(lobby, (faction) => { this.entry.setFaction(faction); }, (mapSize) => { this.entry.setMapSize(mapSize); });
    this.wait = h('div', { class: 'pergamentti kortti odotus', role: 'status' }, h('h1', {}, 'Verkkopeli'), this.waitText, this.waitHelp, button('Peru', () => lobby.leave()));
    this.el = h('main', { class: 'ruutu verkko-ruutu', hidden: true }, this.entry.el, this.wait, this.room.el);
  }
  open(settings: Settings, code: string): void { this.el.hidden = false; this.entry.open(settings, code); this.update(this.lobby.state); }
  update(s: LobbyState): void {
    const busy = !s.room && s.connection !== 'off';
    show(this.entry.el, !s.room && !busy);
    show(this.wait, busy);
    show(this.room.el, s.room !== null);
    if (busy) {
      const again = s.connection === 'retrying';
      setText(this.waitText, again ? 'Palvelin ei vastaa. Yritetään uudestaan…' : this.lobby.canResume ? 'Palataan peliin…' : 'Yhdistetään palvelimeen…');
      setText(this.waitHelp, again ? 'Paikkasi huoneessa säilyy hetken.' : '');
    }
    this.entry.fail(explainError(s.error));
    if (s.room) this.room.update(s, s.room);
  }
}

class EntryCard {
  readonly el: HTMLElement;
  private name = h('input', { id: 'nimi', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', spellcheck: 'false', placeholder: 'Pelaaja' });
  private code = h('input', { id: 'koodi', class: 'koodi', type: 'text', maxlength: '12', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ABCDE' });
  private faction: FactionPicker;
  private create: HTMLButtonElement;
  private error = h('p', { class: 'virhe', role: 'alert' });

  constructor(lobby: LobbyClient, private settings: Settings, private onchange: (s: Settings) => void, back: () => void) {
    this.faction = new FactionPicker((f) => this.setFaction(f));
    this.name.addEventListener('input', () => this.change({ name: this.name.value }));
    this.code.addEventListener('input', () => { const c = tidyCode(this.code.value); if (c !== this.code.value) this.code.value = c; this.fail(''); });
    this.create = button('Luo huone', () => lobby.create(this.settings.name.trim() || 'Pelaaja', this.settings.faction, this.settings.mapSize), { cls: 'paanappi' });
    const join = h('form', { class: 'pino' },
      h('h2', {}, 'Liity huoneeseen'), h('p', {}, 'Kirjoita koodi, jonka sait kaverilta.'),
      h('label', { for: 'koodi' }, 'Huoneen koodi'), this.code, h('button', { type: 'submit', class: 'paanappi' }, 'Liity'));
    join.addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = codeProblem(this.code.value);
      if (bad) { this.fail(bad); this.code.focus(); return; }
      lobby.join(tidyCode(this.code.value), this.settings.name.trim() || 'Pelaaja', this.settings.faction);
    });
    this.el = h('div', { class: 'pergamentti kortti verkko' },
      h('h1', {}, 'Verkkopeli'),
      h('p', { class: 'johdanto' }, 'Pelaa kaveria vastaan verkossa. Toinen luo huoneen, ja toinen liittyy siihen koodilla.'),
      h('div', { class: 'nimirivi' }, h('label', { for: 'nimi' }, 'Nimesi'), this.name),
      h('h2', {}, 'Valitse puolesi'), this.faction.el,
      h('div', { class: 'palstat puolikkaat' },
        h('div', { class: 'pino' }, h('h2', {}, 'Luo huone'), h('p', {}, 'Saat koodin, jonka voit antaa kaverille. Sinä valitset nopeuden ja kartan.'), this.create), join),
      this.error, button('Takaisin', back, { cls: 'takaisin' }));
  }
  private change(o: Partial<Settings>): void { this.settings = { ...this.settings, ...o }; this.onchange(this.settings); }
  setFaction(faction: Faction): void { this.faction.set(faction); this.change({ faction }); }
  setMapSize(mapSize: MapSizeKey): void { this.change({ mapSize }); }
  open(s: Settings, code: string): void {
    this.settings = s;
    this.name.value = s.name;
    this.faction.set(s.faction);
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
  private speedText = h('p');
  private mapSize = h('div');
  private mapSizeNote = h('p', { class: 'selitys' });
  private teamSpawn = h('div', { class: 'pino' });
  private spectator = h('div', { class: 'pino' });
  private seed = h('input', { id: 'huoneseed', type: 'text', maxlength: String(LIMITS.seed), autocomplete: 'off', spellcheck: 'false', placeholder: 'tyhjä = arvotaan' });
  private seedText = h('p');
  private last = h('p', { class: 'viime' });
  private wait = h('p', { class: 'tilanne', role: 'status' });
  private error = h('p', { class: 'virhe', role: 'alert' });
  private ready: HTMLButtonElement;
  private chat: ChatBox;
  private keys = new Map<HTMLElement, string>(); // mitä kussakin osassa nyt lukee

  constructor(private lobby: LobbyClient, private onfaction: (f: Faction) => void, private onmapsize: (k: MapSizeKey) => void) {
    this.speed = new SpeedPicker((v) => { if (v !== lobby.state.room?.speed) lobby.setSpeed(v); });
    this.seed.addEventListener('change', () => { if (this.seed.value.trim() !== (lobby.state.room?.seed ?? '')) lobby.setSeed(this.seed.value); });
    this.ready = button('Valmis', () => { lobby.clearError(); lobby.setReady(!this.mine?.ready); }, { cls: 'paanappi' });
    this.chat = new ChatBox((t) => lobby.say(t), false);
    this.el = h('div', { class: 'pergamentti kortti verkko huone' },
      h('div', { class: 'huonepaa' },
        h('div', {}, h('span', { class: 'otsake' }, 'Huoneen koodi'), h('div', { class: 'koodirivi' }, this.code, copyButton(() => lobby.state.room?.code ?? '', 'Kopioi koodi'))),
        this.address),
      this.last,
      h('div', { class: 'palstat puolikkaat' },
        h('div', { class: 'pino' }, h('h2', {}, 'Pelaajat'), this.modes, this.seats,
          h('span', { class: 'otsake' }, 'Nopeus'), this.speed.el, this.speedText,
          h('span', { class: 'otsake' }, 'Kartan koko'), this.mapSize, this.mapSizeNote,
          this.teamSpawn,
          this.spectator,
          h('label', { for: 'huoneseed' }, 'Kartan seed'), this.seed, this.seedText),
        h('div', { class: 'pino' }, h('h2', {}, 'Viestit'), this.chat.el)),
      this.error,
      h('div', { class: 'alarivi' }, button('Poistu huoneesta', () => lobby.leave()), this.wait, this.ready));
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
    const host = !!r.seats[r.you]?.host, live = r.phase !== 'match';
    setText(this.code, r.code);
    this.fill(this.address, r.code, () => this.invite(r.code));
    show(this.modes, r.modes.length > 1);
    this.fill(this.modes, [r.mode, r.modes, host], () => [host ? group('Pelimuoto', r.modes, MODE_NAMES, r.mode, (m) => this.lobby.setMode(m)) : h('p', {}, MODE_NAMES[r.mode])]);
    const groups = seatGroups(r);
    this.fill(this.seats, groups, () => groups.flatMap((g) => [...(g.title ? [h('h3', {}, g.title)] : []), ...g.rows.map((row) => this.row(row))]));
    show(this.speed.el, host); show(this.speedText, !host);
    this.speed.set(r.speed);
    setText(this.speedText, speedName(r.speed));
    const largeOnly = isLargeMapRequired(r);
    this.fill(this.mapSize, [r.mapSize, host, largeOnly], () => {
      if (!host) return [h('p', {}, mapSizeName(r.mapSize))];
      return [h('div', { class: 'ryhma karttakoko', role: 'group', 'aria-label': 'Kartan koko' }, ...MAP_SIZE_KEYS.map((k) => {
        const ok = isMapSizeAllowed(r, k);
        const b = button(MAP_SIZE_NAMES[k], () => { if (ok && k !== r.mapSize) { this.lobby.setMapSize(k); this.onmapsize(k); } }, { cls: 'valinta', help: ok ? undefined : '5–6 pelaajaa vaatii vähintään suuren kartan.' });
        setAttr(b, 'aria-pressed', String(k === r.mapSize));
        b.disabled = !ok;
        return b;
      }))];
    });
    show(this.mapSizeNote, largeOnly);
    setText(this.mapSizeNote, largeOnly ? '5–6 pelaajaa käyttää vähintään suurta karttaa.' : '');
    show(this.teamSpawn, r.mode === 'teams');
    this.fill(this.teamSpawn, [r.teamSpawn, host], () => [
      h('span', { class: 'otsake' }, 'Aloituspaikat'),
      host ? group('Aloituspaikat', TEAM_SPAWN_MODES, TEAM_SPAWN_NAMES, r.teamSpawn, (ts) => this.lobby.setTeamSpawn(ts)) : h('p', {}, TEAM_SPAWN_NAMES[r.teamSpawn]),
    ]);
    const spec = spectatorOf(r);
    show(this.spectator, r.mode === 'ffa');
    this.fill(this.spectator, [spec, host], () => [
      h('span', { class: 'otsake' }, 'Katsojatila (putoamisen jälkeen)'),
      host
        ? h('div', { class: 'ryhma katsojavalinta', role: 'group', 'aria-label': 'Katsojatilan sallitut tilat' }, ...SPECTATOR_MODES.map((m) => {
          const b = button(SPECTATOR_MODE_NAMES[m], () => this.lobby.setSpectator({ ...spec, [m]: !spec[m] }), { cls: 'valinta' });
          setAttr(b, 'aria-pressed', String(spec[m]));
          return b;
        }))
        : h('p', {}, spectatorSummary(spec)),
    ]);
    show(this.seed, host); show(this.seedText, !host);
    if (document.activeElement !== this.seed) this.seed.value = r.seed ?? '';
    setText(this.seedText, r.customSeed ? 'Huoneen luoja on valinnut kartan.' : 'Kartta arvotaan.');
    const endNames = s.matchPlayers?.length ? s.matchPlayers.map((x) => x.name) : r.seats.map((x) => x.name);
    const end = s.end && endText(s.end, s.game?.seat ?? r.you, endNames);
    show(this.last, !!end && live);
    if (end) setText(this.last, `Viime ottelu: ${end.title.toLowerCase()}. ${end.reason}`);
    setText(this.wait, s.connection === 'online' ? waitingFor(r) : 'Yhteys katkesi. Yritetään uudestaan…');
    setText(this.error, explainError(s.error));
    const ready = !!r.seats[r.you]?.ready;
    setText(this.ready.firstElementChild!, ready ? 'En ole vielä valmis' : 'Valmis');
    this.ready.classList.toggle('paanappi', !ready);
    this.ready.disabled = !live || s.connection !== 'online';
    this.chat.update(s.chat, r.you);
  }
  private invite(code: string): (Node | string)[] {
    const link = inviteLink(location, code);
    return link
      ? [h('span', { class: 'otsake' }, 'Osoite kaverille'), h('div', { class: 'koodirivi' }, h('code', {}, link), copyButton(() => link, 'Kopioi osoite'))]
      : [h('span', { class: 'otsake' }, 'Osoite kaverille'), h('p', {}, 'Anna kaverille osoite, jonka palvelin tulosti käynnistyessään. Tämä osoite (', h('code', {}, location.host), ') toimii vain tällä koneella.')];
  }
  private row(p: SeatRow): HTMLElement {
    const { lobby } = this, level: AiLevel = p.ai ?? 'normal';
    const side = p.own ? group('Puolesi', FACTIONS, FACTION_NAMES, p.faction, (f) => { lobby.setFaction(f); this.onfaction(f); })
      : p.ai ? group('Tekoälyn puoli', FACTIONS, FACTION_NAMES, p.faction, (f) => lobby.setAi(p.seat, level, f))
        : p.state !== 'open' ? h('span', { class: 'puolinimi' }, FACTION_NAMES[p.faction]) : null;
    const swatch = p.color ? h('span', { class: 'varipiste', style: `background:${p.color}`, 'aria-hidden': 'true' }) : null;
    return h('div', { class: `paikka ${p.state}${p.own ? ' oma' : ''}` },
      ...(swatch ? [swatch] : []),
      h('div', { class: 'kuka' }, h('strong', {}, p.title), h('small', {}, p.note)),
      ...(side ? [side] : []),
      ...(p.canTake ? [button('Siirry tähän', () => lobby.takeSeat(p.seat))] : []),
      ...(p.canAddAi ? [button('Lisää tekoäly', () => lobby.setAi(p.seat, 'normal', 'noble'))] : []),
      ...(p.ai ? [group('Tekoälyn taso', LEVELS, LEVEL_NAMES, p.ai, (l) => lobby.setAi(p.seat, l, p.faction)), button('Poista', () => lobby.clearSeat(p.seat))] : []),
      ...(p.state === 'open' ? [] : [h('span', { class: 'valmius' }, SEAT_STATE[p.state])]));
  }
}
