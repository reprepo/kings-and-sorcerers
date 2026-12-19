// Ostonapit: kuva, nimi, hinta ja syy, miksi nappi ei ole käytössä. Alla yksi selitysrivi osoitetusta napista.
import { tr } from '../i18n';
import type { Cost } from '../sim/data';
import { h, setAttr, setText, show, SteadyText } from './dom';
import type { QuotaBadge, Shortage } from './economy';
import { withKey } from './hotkeys';
import { price, setProblem } from './icons';

/** Pitkät suomen yhdyssanat (Ilmatorjuntalaiva) saavat tavutuskohdan, jotta nimi rivittyy kapeassa napissa eikä valu yli. */
const JOINTS = /(?<=\p{L}{3})(?=torjunta|laiva|kuljetus|torni|rakennus|komentaja|viejä)/gu;
export const breakable = (name: string): string => name.replace(JOINTS, '\u00ad');

export interface Ware { name: string; picture: Node | null; help?: string; key?: string }
/** counter = laskurit kuvakkeen kulmissa: queue = jonossa olevat (oikea), quota = kiintiö "nyt/tavoite" (vasen). */
export interface Offer {
  cost: Cost; food?: number; problem: Shortage | null; name?: string; key?: string; seconds?: number; timeLabel?: string; pressed?: boolean;
  counter?: { queue: string; quota: QuotaBadge | null };
  hint?: string; // lisärivi selitykseen, esim. hiiren napit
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
  private steady = new SteadyText(this.detail, this.detailName, ' ', this.detailText);

  /** pick saa klikkauksen tiedot; oikea klikkaus välitetään vain, jos rightClick on päällä. */
  constructor(private wares: ReadonlyMap<K, Ware>, pick: (kind: K, how: PickInfo) => void, rightClick = false) {
    for (const [kind, w] of wares) {
      const name = h('span', { class: 'nimi' }, withKey(breakable(w.name), w.key)), cost = h('span', { class: 'ostohinta' }), note = h('small');
      const counter = h('b', { class: 'tuotantolaskuri', 'aria-hidden': 'true' });
      const quota = h('b', { class: 'tuotantolaskuri kiintio', 'aria-hidden': 'true' });
      const point = (): void => { this.pointed = kind; this.explain(); };
      const el = h('button', { type: 'button', class: 'osto', onclick: (e: MouseEvent) => pick(kind, { right: false, shift: e.shiftKey }), onmouseenter: point, onfocus: point },
        ...(w.picture ? [w.picture] : []), name, cost, note, counter, quota);
      if (rightClick) {
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          pick(kind, { right: true, shift: e.shiftKey });
        });
      }
      if (w.key) {
        setAttr(el, 'aria-keyshortcuts', w.key.toLowerCase());
        setAttr(el, 'title', `${tr('Shortcut', 'Pikanäppäin')} ${w.key.length === 1 ? w.key.toUpperCase() : w.key}.`);
      }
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
      if (shortcut) {
        setAttr(i.el, 'aria-keyshortcuts', shortcut.toLowerCase());
        setAttr(i.el, 'title', `${tr('Shortcut', 'Pikanäppäin')} ${shortcut.length === 1 ? shortcut.toUpperCase() : shortcut}.`);
      } else {
        i.el.removeAttribute('aria-keyshortcuts');
        i.el.removeAttribute('title');
      }
      const key = `${o.cost.gold},${o.cost.wood},${o.food ?? 0}`;
      if (i.price.dataset.key !== key) { i.price.dataset.key = key; i.price.replaceChildren(price({ ...o.cost, food: o.food ?? 0 })); }
      setProblem(i.el, i.note, o.problem);
      setAttr(i.el, 'aria-pressed', String(!!o.pressed));
      setText(i.counter, o.counter?.queue ?? '');
      const q = o.counter?.quota;
      setText(i.quota, q?.text ?? '');
      i.quota.classList.toggle('lepaa', !!q && !q.active);
      i.quota.classList.toggle('taynna', !!q?.active && q.full);
      if (o.pressed) this.pointed = kind;
    }
    this.steady.reserve([...offers].flatMap(([kind, o]) => { const w = this.wares.get(kind); return w ? [[`${w.name}.`, this.text(w, o)] as const] : []; }));
    this.explain();
  }

  private explain(): void {
    const kind = this.pointed !== null && this.shown.has(this.pointed) ? this.pointed : this.shown.keys().next().value;
    const w = kind !== undefined && this.wares.get(kind), o = kind !== undefined && this.shown.get(kind);
    show(this.detail, !!w && !!o);
    if (!w || !o) return;
    setText(this.detailName, `${w.name}.`);
    setText(this.detailText, this.text(w, o));
  }
  private text(w: Ware, o: Offer): string {
    const time = o.seconds ? `${o.timeLabel ?? tr('Time', 'Kesto')} ${Math.round(o.seconds)} s.` : '';
    return [w.help, time, o.hint].filter(Boolean).join(' ');
  }
}
