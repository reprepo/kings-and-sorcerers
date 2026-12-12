// Alkuvalikko, taukovalikko ja loppuruutu.
import { button, h, setAttr, setText } from './dom';
import { SpeedPicker } from './hud';
import { formatTime } from './logic';
import type { Settings } from './settings';

const STEPS: readonly [what: string, how: string][] = [
  ['Valitse joukkoja', 'Klikkaa joukkoa tai vedä laatikko joukkojen ympärille. Vasemman alakulman napit valitsevat pääkomentajan, kaikki sotilaat tai vapaan scoutin.'],
  ['Anna käsky', 'Paina käskyä vasemman alakulman paneelista ja klikkaa sitten karttaa. Peli piirtää reitin itse.'],
  ['Oikea klikkaus', 'Nopein tapa liikkua. Jos kohdalla on vihollinen, joukko hyökkää. Kun käsky on valittuna, oikea klikkaus peruu sen.'],
  ['Liiku kartalla', 'Rulla suurentaa. Vedä karttaa rulla pohjassa tai vie hiiri ikkunan reunaan.'],
];
const KEYS: readonly [keys: string, what: string][] = [
  ['M, A, F', 'liiku, hyökkää alueelle, fight'],
  ['S, Q', 'seis, kysy tilanne'],
  ['V, B, N, G', 'Fire at will, Attack when attacked, Don\'t attack, fight-tila'],
  ['Z, X, C', 'Normaali, Voimakas, Ehdoton'],
  ['W, E', 'pääkomentaja, vapaa scout'],
  ['Ctrl + 1–9, 1–9', 'tallenna ryhmä, valitse ryhmä'],
  ['Shift + klikkaus', 'lisää valintaan tai poista siitä'],
  ['Shift + oikea', 'omat reittipisteet, lähetä nostamalla Shift'],
  ['Nuolet, välilyönti', 'siirrä karttaa, näytä linna'],
  ['P, Esc, + ja −', 'tauko, valikko, nopeus'],
];
const list = (cls: string, rows: readonly [string, string][]): HTMLElement =>
  h('dl', { class: cls }, ...rows.flatMap(([k, w]) => [h('dt', {}, k), h('dd', {}, w)]));

function helpSection(): HTMLElement {
  return h('section', {}, h('h2', {}, 'Näin pelaat'), list('vaiheet', STEPS));
}
function shortcuts(): HTMLElement {
  return h('details', {}, h('summary', {}, 'Pikanäppäimet (vapaaehtoisia)'), list('ohjeet', KEYS));
}

export class StartMenu {
  readonly el: HTMLElement;
  private seed: HTMLInputElement;
  private picker: SpeedPicker;
  private start: HTMLButtonElement;
  private error = h('p', { class: 'virhe', role: 'alert' });

  constructor(private settings: Settings, onchange: (s: Settings) => void, onstart: (seed: string) => void) {
    this.seed = h('input', {
      id: 'seed', type: 'text', maxlength: '40', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'tyhjä = arvotaan', value: settings.seed,
    });
    this.seed.addEventListener('input', () => { this.settings = { ...this.settings, seed: this.seed.value }; onchange(this.settings); });
    this.picker = new SpeedPicker((speed) => { this.settings = { ...this.settings, speed }; this.picker.set(speed); onchange(this.settings); });
    this.picker.set(settings.speed);
    this.start = h('button', { type: 'submit', class: 'paanappi' }, 'Aloita ottelu');
    const form = h('form', {},
      h('h2', {}, 'Uusi ottelu'),
      h('label', { for: 'seed' }, 'Seed'), this.seed,
      h('p', { class: 'selitys' }, 'Samalla seedillä syntyy aina sama kartta.'),
      h('span', { class: 'otsake' }, 'Nopeus'), this.picker.el,
      this.start, this.error, shortcuts(),
    );
    form.addEventListener('submit', (e) => { e.preventDefault(); onstart(this.seed.value.trim()); });
    this.el = h('main', { class: 'ruutu alku' },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, 'Kings and Sorcerers'),
        h('p', { class: 'johdanto' }, 'Surmaa vihollisen pääkomentaja ja suojele omaasi. Oman komentajasi lähellä joukot tottelevat heti. Kauas käskyn vie lähetti.'),
        h('div', { class: 'palstat' }, form, helpSection()),
      ));
  }
  sync(s: Settings): void { this.settings = s; this.picker.set(s.speed); }
  busy(on: boolean): void { this.start.disabled = on; setText(this.start, on ? 'Piirretään karttaa…' : 'Aloita ottelu'); }
  fail(text: string): void { this.busy(false); setText(this.error, text); }
  focus(): void { this.start.focus(); }
}

export class PauseMenu {
  readonly el: HTMLElement;
  private first: HTMLButtonElement;
  private picker: SpeedPicker;
  constructor(act: { resume(): void; speed(v: number): void; restart(): void; quit(): void }) {
    this.first = button('Jatka', act.resume, { key: 'Esc', cls: 'paanappi' });
    this.picker = new SpeedPicker((v) => act.speed(v));
    this.el = h('div', { class: 'ruutu himmennys', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tauko', hidden: true },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, 'Tauko'),
        h('div', { class: 'palstat' },
          h('div', { class: 'pino' }, this.first,
            h('span', { class: 'otsake' }, 'Nopeus'), this.picker.el,
            button('Aloita sama kartta alusta', act.restart),
            button('Lopeta ottelu', act.quit), shortcuts()),
          helpSection()),
      ));
  }
  setSpeed(v: number): void { this.picker.set(v); }
  open(on: boolean): void { this.el.hidden = !on; if (on) this.first.focus(); }
}

export class EndScreen {
  readonly el: HTMLElement;
  private truth: HTMLButtonElement;
  private lies = h('div', { class: 'valheet', hidden: true });
  constructor(o: { won: boolean; reason: string; tick: number; seed: string; reveal(): string[]; fresh(): void; again(): void; quit(): void }) {
    this.truth = button('Näytä totuus', () => {
      const lies = o.reveal();
      this.lies.replaceChildren(
        h('h2', {}, 'Mikä kartassasi oli väärennetty'),
        lies.length ? h('ul', {}, ...lies.map((t) => h('li', {}, t))) : h('p', {}, 'Ei mitään.'),
        h('p', { class: 'selitys' }, 'Näet nyt oikean kartan. Voit suurentaa ja siirtää sitä.'),
      );
      this.lies.hidden = false;
      this.truth.hidden = true;
      this.el.classList.add('sivussa');
    }, { cls: 'paanappi' });
    this.el = h('section', { class: `loppu ${o.won ? 'voitto' : 'tappio'}`, 'aria-label': 'Ottelu päättyi' },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, o.won ? 'Voitto' : 'Tappio'),
        h('p', { class: 'johdanto' }, o.reason),
        h('p', {}, 'Kesto ', h('strong', {}, formatTime(o.tick)), ', seed ', h('code', {}, o.seed)),
        this.lies,
        h('div', { class: 'pino' }, this.truth,
          button('Uusi ottelu', o.fresh), button('Sama kartta uudestaan', o.again), button('Alkuvalikkoon', o.quit)),
      ));
    setAttr(this.el, 'tabindex', '-1');
  }
  focus(): void { this.truth.focus(); }
}
