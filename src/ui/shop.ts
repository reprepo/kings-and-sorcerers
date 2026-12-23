// Ostonapit: kuva, nimi, hinta ja syy, miksi nappi ei ole käytössä. Rakennusvalikossa osoitetun napin selitys on nappien alla aina kahden
// rivin tilassa. Tuotantorakennuksessa napissa näkyy aina valmistusaika, ja selitys näkyy vain osoittamisen ajan.
import { tr } from '../i18n';
import type { Cost } from '../sim/data';
import { h, setAttr, setText, show, SteadyText } from './dom';
import type { QuotaBadge, Shortage } from './economy';
import { withKey } from './hotkeys';
import { duration, price, setProblem } from './icons';

/** Pitkät suomen yhdyssanat (Ilmatorjuntalaiva) saavat tavutuskohdan, jotta nimi rivittyy kapeassa napissa eikä valu yli. */
const JOINTS = /(?<=\p{L}{3})(?=torjunta|laiva|kone|keskus|kuljetus|torni|rakennus|komentaja|viejä|ratsastaja|tekniikka)/gu;
export const breakable = (name: string): string => name.replace(JOINTS, '\u00ad');

export interface Ware { name: string; picture: Node | null; help?: string; key?: string }
/** counter = laskurit kuvakkeen kulmissa: queue = jonossa olevat (oikea), quota = kiintiö "nyt/tavoite" (vasen). */
export interface Offer {
  cost: Cost; food?: number; problem: Shortage | null; name?: string; key?: string; pressed?: boolean;
  seconds?: number; timeLabel?: string; // tuotannossa: valmistusaika napissa ja sen nimi ruudunlukijalle
  counter?: { queue: string; quota: QuotaBadge | null };
}
/** Klikkauksen tiedot: right = oikea nappi, shift = Shift pohjassa. */
export interface PickInfo { right: boolean; shift: boolean }

export class Shop<K extends string> {
  readonly el = h('div', { class: 'ostot' });
  readonly detail = h('p', { class: 'selitys valittu' });
  private items = new Map<K, { el: HTMLButtonElement; name: HTMLElement; price: HTMLElement; note: HTMLElement; counter: HTMLElement; quota: HTMLElement }>();
  private shown = new Map<K, Offer>();
  private pointed: K | null = null;
  private detailName = h('b');
  private detailText = h('span');
  private detailPrice = h('span');
  private steady = new SteadyText(this.detail, this.detailName, ' ', this.detailText, ' ', this.detailPrice);

  /** pick saa klikkauksen tiedot. making = tuotantorakennus: myös oikea klikkaus välitetään, aika on napissa ja selitys näkyy vain, kun nappia osoitetaan. */
  constructor(private wares: ReadonlyMap<K, Ware>, pick: (kind: K, how: PickInfo) => void, private making = false) {
    for (const [kind, w] of wares) {
      const name = h('span', { class: 'nimi' }, withKey(breakable(w.name), w.key)), cost = h('span', { class: 'ostohinta' }), note = h('small');
      const counter = h('b', { class: 'tuotantolaskuri', 'aria-hidden': 'true' });
      const quota = h('b', { class: 'tuotantolaskuri kiintio', 'aria-hidden': 'true' });
      const point = (): void => { this.pointed = kind; this.explain(); };
      const leave = (): void => { if (this.pointed === kind) { this.pointed = null; this.explain(); } };
      const el = h('button', { type: 'button', class: 'osto', onclick: (e: MouseEvent) => pick(kind, { right: false, shift: e.shiftKey }), onmouseenter: point, onfocus: point, ...(making ? { onmouseleave: leave, onblur: leave } : {}) },
        ...(w.picture ? [w.picture] : []), name, cost, note, counter, quota);
      if (making) {
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          pick(kind, { right: true, shift: e.shiftKey });
        });
      }
      this.setKey(el, w.key);
      this.items.set(kind, { el, name, price: cost, note, counter, quota });
      this.el.append(el);
    }
  }

  update(offers: ReadonlyMap<K, Offer>): void {
    this.shown = new Map(offers);
    this.el.classList.toggle('yksin', offers.size === 1);
    for (const [kind, i] of this.items) {
      const o = offers.get(kind);
      show(i.el, !!o);
      if (!o) continue;
      const w = this.wares.get(kind)!;
      const shortcut = o.key ?? w.key;
      setText(i.name, withKey(breakable(o.name ?? w.name), shortcut));
      this.setKey(i.el, shortcut, o.problem?.text);
      const seconds = this.making ? Math.round(o.seconds ?? 0) : 0;
      const lacks = (!this.making && o.problem?.lacks) || [];
      const key = `${o.cost.gold},${o.cost.wood},${o.food ?? 0},${seconds},${lacks.join()}`;
      if (i.price.dataset.key !== key) {
        i.price.dataset.key = key;
        i.price.replaceChildren(price({ ...o.cost, food: o.food ?? 0 }, lacks), ...(seconds ? [duration(seconds, o.timeLabel ?? tr('Time', 'Kesto'))] : []));
      }
      setProblem(i.el, i.note, o.problem);
      i.note.classList.toggle('varat', !!lacks.length); // vajaat varat näkyvät hinnassa punaisena, jottei nappi kasva kesken pelin
      setAttr(i.el, 'aria-pressed', String(!!o.pressed));
      setText(i.counter, o.counter?.queue ?? '');
      const q = o.counter?.quota;
      setText(i.quota, q?.text ?? '');
      i.quota.classList.toggle('lepaa', !!q && !q.active);
      i.quota.classList.toggle('taynna', !!q?.active && q.full);
      if (o.pressed) this.pointed = kind;
    }
    if (this.pointed !== null && !offers.has(this.pointed)) this.pointed = null; // piiloon jäänyt nappi ei kerro hiiren poistumisesta
    if (this.making) this.steady.reserve([...offers].flatMap(([kind]) => { const w = this.wares.get(kind); return w?.help ? [[`${w.name}.`, w.help] as const] : []; }));
    this.explain();
  }

  /** Pikanäppäin ruudunlukijalle ja rakennusvalikossa myös vihjeeseen, jossa on lisäksi koko ongelma: matalassa ikkunassa pitkä vaatimus lyhenee napissa. */
  private setKey(el: HTMLElement, key: string | undefined, problem?: string): void {
    if (key) setAttr(el, 'aria-keyshortcuts', key.toLowerCase()); else el.removeAttribute('aria-keyshortcuts');
    if (key && !this.making) setAttr(el, 'title', `${problem ? `${problem}. ` : ''}${tr('Shortcut', 'Pikanäppäin')} ${key.length === 1 ? key.toUpperCase() : key}.`); else el.removeAttribute('title');
  }

  private explain(): void {
    if (this.making) { // rivin tila on varattu aina, jotta jono ei hypi osoittaessa
      const help = this.pointed !== null ? this.wares.get(this.pointed)?.help : undefined;
      show(this.detail, [...this.shown.keys()].some((k) => !!this.wares.get(k)?.help));
      setText(this.detailName, help ? `${this.wares.get(this.pointed!)!.name}.` : '');
      setText(this.detailText, help ?? '');
      return;
    }
    const kind = this.pointed !== null && this.shown.has(this.pointed) ? this.pointed : this.shown.keys().next().value;
    const w = kind !== undefined && this.wares.get(kind);
    show(this.detail, !!w);
    if (!w) return;
    const { cost, problem } = this.shown.get(kind!)!, locked = problem && !problem.lacks.length;
    setText(this.detailName, `${w.name}.`);
    setText(this.detailText, w.help ?? '');
    const key = locked ? `${cost.gold},${cost.wood}` : ''; // vaatimus on napissa hinnan paikalla, joten hinta näkyy täällä
    if (this.detailPrice.dataset.key === key) return;
    this.detailPrice.dataset.key = key;
    this.detailPrice.replaceChildren(...(locked ? [tr('Cost ', 'Hinta '), price({ ...cost })] : []));
  }
}
