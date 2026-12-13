// Alkuvalikko, taukovalikko ja loppuruutu.
import type { AudioSettings } from '../audio/engine';
import type { Faction, UnitKind } from '../sim/types';
import { AudioControls } from './audio-controls';
import { button, copyButton, h, setAttr, setText } from './dom';
import { SpeedPicker } from './hud';
import { unitPicture } from './icons';
import { formatTime } from './logic';
import { FACTION_NAMES } from './names';
import { OPPONENTS, type Opponent, type Settings } from './settings';

const STEPS: readonly [what: string, how: string][] = [
  ['Valitse joukkoja', 'Klikkaa joukkoa tai vedä laatikko joukkojen ympärille.'],
  ['Rakenna ja kouluta', 'Valitse kuningas tai työläinen ja paina rakennusta paneelista. Klikkaa valmista rakennusta, niin voit kouluttaa joukkoja.'],
  ['Suojaa tukikohta', 'Tornit ampuvat itse. Muurin vedät hiirellä, ja portista pääsevät vain omat.'],
  ['Anna käsky', 'Paina käskyä vasemman alakulman paneelista ja klikkaa sitten karttaa. Shift pohjassa käsky menee jonoon.'],
  ['Oikea klikkaus', 'Nopein tapa käskeä. Joukko liikkuu, hyökkää, hakee tai korjaa sitä, mikä on hiiren kohdalla.'],
  ['Huijaa', 'Sorcerer ottaa vihollisen scoutin tai lähetin hallintaan ja väärentää sen kartan tai käskyn manalla.'],
  ['Liiku kartalla', 'Rulla suurentaa. Vedä karttaa rulla pohjassa tai vie hiiri ikkunan reunaan.'],
];
const KEYS: readonly [keys: string, what: string][] = [
  ['M, A, F', 'liiku, hyökkää alueelle, fight'],
  ['S, Q', 'seis, kysy tilanne'],
  ['V, B, N, G', 'Fire at will, Attack when attacked, Don\'t attack, fight-tila'],
  ['Z, X, C', 'Normaali, Voimakas, Ehdoton'],
  ['W, E, R', 'kuningas, vapaa scout, vapaa työläinen'],
  ['T, Y, U, I', 'Mind control, näkymättömyydet ja tulipallo'],
  ['H, K', 'palaa kotiin, kun valmis; korjaa rakennus'],
  ['Ctrl + 1–9, 1–9', 'tallenna ryhmä, valitse ryhmä'],
  ['Shift + klikkaus', 'lisää valintaan tai poista siitä'],
  ['Shift + käsky', 'lisää jonoon, jono lähtee, kun nostat Shiftin'],
  ['Nuolet, välilyönti', 'siirrä karttaa, näytä päärakennus'],
  ['P, Esc, + ja −', 'tauko, valikko, nopeus'],
  ['Enter', 'kirjoita viesti verkkopelissä'],
  ['Ctrl + Z', 'kumoa viimeisin muutos karttaa väärentäessä'],
];
const list = (cls: string, rows: readonly [string, string][]): HTMLElement =>
  h('dl', { class: cls }, ...rows.flatMap(([k, w]) => [h('dt', {}, k), h('dd', {}, w)]));

export function helpSection(): HTMLElement {
  return h('section', {}, h('h2', {}, 'Näin pelaat'), list('vaiheet', STEPS));
}
export function shortcuts(): HTMLElement {
  return h('details', {}, h('summary', {}, 'Pikanäppäimet (vapaaehtoisia)'), list('ohjeet', KEYS));
}

const CARDS: Record<Faction, { army: string; own: string; kinds: readonly UnitKind[] }> = {
  brute: { army: 'Voimakkaat ja kalliit joukot', own: 'Lisäksi jätti ja flying wagon', kinds: ['swordsman', 'giant', 'flyingWagon'] },
  noble: { army: 'Halvat ja heikommat joukot', own: 'Lisäksi vakooja ja M.O.L.E', kinds: ['swordsman', 'spy', 'mole'] },
};
/** Kaksi korttia, joista toinen on aina valittuna. Vihollinen saa toisen. */
export class FactionPicker {
  readonly el: HTMLElement;
  private cards = new Map<Faction, HTMLButtonElement>();
  constructor(onpick: (f: Faction) => void) {
    this.el = h('div', { class: 'puolet', role: 'group', 'aria-label': 'Valitse puolesi' });
    for (const f of ['brute', 'noble'] as const) {
      const c = CARDS[f], pictures = c.kinds.map((k) => unitPicture(k, f)).filter((e) => e !== null);
      const b = h('button', { type: 'button', class: 'puoli', onclick: () => onpick(f) },
        h('span', { class: 'teksti' }, h('strong', {}, FACTION_NAMES[f]), h('span', {}, c.army), h('span', {}, c.own)),
        ...(pictures.length ? [h('span', { class: 'kuvat' }, ...pictures)] : []));
      this.cards.set(f, b);
      this.el.append(b);
    }
  }
  set(f: Faction): void { for (const [k, b] of this.cards) setAttr(b, 'aria-pressed', String(k === f)); }
}

/** Vastustajan valinta yksinpeliin. */
class OpponentPicker {
  readonly el: HTMLElement;
  private buttons = new Map<Opponent, HTMLButtonElement>();
  constructor(onpick: (o: Opponent) => void) {
    this.el = h('div', { class: 'ryhma', role: 'group', 'aria-label': 'Vastustaja' });
    for (const o of OPPONENTS) {
      const b = button(o.label, () => onpick(o.value), { cls: 'valinta' });
      this.buttons.set(o.value, b);
      this.el.append(b);
    }
  }
  set(v: Opponent): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
}

export class StartMenu {
  readonly el: HTMLElement;
  private seed: HTMLInputElement;
  private picker: SpeedPicker;
  private opponent: OpponentPicker;
  private faction: FactionPicker;
  private audioControls: AudioControls;
  private start: HTMLButtonElement;
  private error = h('p', { class: 'virhe', role: 'alert' });

  constructor(private settings: Settings, onchange: (s: Settings) => void, onstart: (seed: string) => void, ononline: () => void) {
    this.seed = h('input', {
      id: 'seed', type: 'text', maxlength: '40', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'tyhjä = arvotaan', value: settings.seed,
    });
    this.seed.addEventListener('input', () => { this.settings = { ...this.settings, seed: this.seed.value }; onchange(this.settings); });
    this.picker = new SpeedPicker((speed) => { this.settings = { ...this.settings, speed }; this.picker.set(speed); onchange(this.settings); });
    this.picker.set(settings.speed);
    this.opponent = new OpponentPicker((opponent) => { this.settings = { ...this.settings, opponent }; this.opponent.set(opponent); onchange(this.settings); });
    this.opponent.set(settings.opponent);
    this.faction = new FactionPicker((faction) => { this.settings = { ...this.settings, faction }; this.faction.set(faction); onchange(this.settings); });
    this.faction.set(settings.faction);
    this.audioControls = new AudioControls(settings, (patch) => {
      this.settings = { ...this.settings, ...patch };
      this.audioControls.sync(this.settings);
      onchange(this.settings);
    });
    this.start = h('button', { type: 'submit', class: 'paanappi' }, 'Aloita ottelu');
    const form = h('form', {},
      h('h2', {}, 'Ottelu'),
      h('label', { for: 'seed' }, 'Seed'), this.seed,
      h('p', { class: 'selitys' }, 'Samalla seedillä syntyy aina sama kartta.'),
      h('span', { class: 'otsake' }, 'Vastustaja'), this.opponent.el,
      h('p', { class: 'selitys' }, 'Tekoäly pelaa samoilla säännöillä kuin ihminen ja osaa myös huijata.'),
      h('span', { class: 'otsake' }, 'Nopeus'), this.picker.el,
      h('span', { class: 'otsake' }, 'Äänet'), this.audioControls.el,
      this.start, this.error,
      button('Verkkopeli', ononline, { cls: 'verkkonappi' }), h('p', { class: 'selitys' }, 'Pelaa kaveria vastaan samassa verkossa.'), shortcuts(),
    );
    form.addEventListener('submit', (e) => { e.preventDefault(); onstart(this.seed.value.trim()); });
    this.el = h('main', { class: 'ruutu alku' },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, 'Kings and Sorcerers'),
        h('p', { class: 'johdanto' }, 'Rakenna tukikohta, kouluta joukkoja ja surmaa vihollisen kuningas. Jos oma kuninkaasi kuolee, häviät. Kuninkaan ja omien rakennusten lähellä joukot tottelevat heti. Kauas käskyn vie lähetti.'),
        h('h2', {}, 'Valitse puolesi'), this.faction.el,
        h('div', { class: 'palstat' }, form, helpSection()),
      ));
  }
  sync(s: Settings): void { this.settings = s; this.picker.set(s.speed); this.opponent.set(s.opponent); this.faction.set(s.faction); this.audioControls.sync(s); }
  busy(on: boolean): void { this.start.disabled = on; setText(this.start, on ? 'Piirretään karttaa…' : 'Aloita ottelu'); }
  fail(text: string): void { this.busy(false); setText(this.error, text); }
  focus(): void { this.start.focus(); }
}

export class PauseMenu {
  readonly el: HTMLElement;
  private first: HTMLButtonElement;
  private picker: SpeedPicker;
  private audioControls: AudioControls;
  constructor(seed: string, faction: Faction, enemy: Faction, audio: AudioSettings, act: { resume(): void; speed(v: number): void; setAudio(p: Partial<AudioSettings>): void; restart(): void; quit(): void }) {
    this.first = button('Jatka', act.resume, { key: 'Esc', cls: 'paanappi' });
    this.picker = new SpeedPicker((v) => act.speed(v));
    this.audioControls = new AudioControls(audio, (p) => act.setAudio(p));
    this.el = h('div', { class: 'ruutu himmennys', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tauko', hidden: true },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, 'Tauko'),
        h('div', { class: 'palstat' },
          h('div', { class: 'pino' }, this.first,
            h('span', { class: 'otsake' }, 'Nopeus'), this.picker.el,
            h('span', { class: 'otsake' }, 'Äänet'), this.audioControls.el,
            h('p', {}, 'Puolesi on ', h('strong', {}, FACTION_NAMES[faction]), ', vihollisen ', h('strong', {}, FACTION_NAMES[enemy])),
            h('p', { class: 'seed' }, 'Seed ', h('code', {}, seed), copyButton(() => seed)),
            button('Aloita sama kartta alusta', act.restart),
            button('Lopeta ottelu', act.quit), shortcuts()),
          helpSection()),
      ));
  }
  setSpeed(v: number): void { this.picker.set(v); }
  setAudio(s: AudioSettings): void { this.audioControls.sync(s); }
  open(on: boolean): void { this.el.hidden = !on; if (on) this.first.focus(); }
}

export class EndScreen {
  readonly el: HTMLElement;
  private truth: HTMLButtonElement;
  private lies = h('div', { class: 'valheet', hidden: true });
  constructor(o: { title: string; tone: 'voitto' | 'tappio' | 'kesken'; reason: string; tick: number; seed: string; faction: Faction; reveal: (() => string[]) | null; actions: readonly HTMLElement[] }) {
    this.truth = button('Näytä oikea kartta', () => {
      const lies = o.reveal!();
      this.lies.replaceChildren(
        h('h2', {}, lies.length ? `Ottelun väärennökset (${lies.length})` : 'Ottelun väärennökset'),
        lies.length ? h('ol', { tabindex: '0', 'aria-label': 'Väärennökset' }, ...lies.map((t) => h('li', {}, t))) : h('p', {}, 'Kukaan ei väärentänyt mitään.'),
        h('p', { class: 'selitys' }, 'Näet nyt oikean kartan. Voit suurentaa ja siirtää sitä.'),
      );
      this.lies.hidden = false;
      this.truth.hidden = true;
      this.el.classList.add('sivussa');
    }, { cls: 'paanappi' });
    this.el = h('section', { class: `loppu ${o.tone}`, 'aria-label': 'Ottelu päättyi' },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, o.title),
        h('p', { class: 'johdanto' }, o.reason),
        h('p', {}, 'Kesto ', h('strong', {}, formatTime(o.tick)), ', puoli ', h('strong', {}, FACTION_NAMES[o.faction]), ', seed ', h('code', {}, o.seed)),
        this.lies,
        h('div', { class: 'pino' }, this.truth, ...o.actions),
      ));
    this.truth.hidden = !o.reveal;
    setAttr(this.el, 'tabindex', '-1');
  }
  focus(): void { this.truth.focus(); }
}
