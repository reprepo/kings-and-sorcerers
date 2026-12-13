// Ostonapit: kuva, nimi, hinta ja syy, miksi nappi ei ole käytössä. Alla yksi selitysrivi osoitetusta napista.
import { tr } from '../i18n';
import type { Cost } from '../sim/data';
import { h, setAttr, setText, show } from './dom';
import type { Shortage } from './economy';
import { price, setProblem } from './icons';

export interface Ware { name: string; picture: Node | null; help: string }
export interface Offer { cost: Cost; food?: number; problem: Shortage | null; name?: string; seconds?: number; pressed?: boolean }

export class Shop<K extends string> {
  readonly el = h('div', { class: 'ostot' });
  readonly detail = h('p', { class: 'selitys valittu' });
  private items = new Map<K, { el: HTMLButtonElement; name: HTMLElement; price: HTMLElement; note: HTMLElement }>();
  private shown = new Map<K, Offer>();
  private pointed: K | null = null;
  private detailName = h('b');
  private detailText = h('span');

  constructor(private wares: ReadonlyMap<K, Ware>, pick: (kind: K) => void) {
    for (const [kind, w] of wares) {
      const name = h('span', { class: 'nimi' }, w.name), cost = h('span', { class: 'ostohinta' }), note = h('small');
      const point = (): void => { this.pointed = kind; this.explain(); };
      const el = h('button', { type: 'button', class: 'osto', onclick: () => pick(kind), onmouseenter: point, onfocus: point },
        ...(w.picture ? [w.picture] : []), name, cost, note);
      this.items.set(kind, { el, name, price: cost, note });
      this.el.append(el);
    }
    this.detail.append(this.detailName, ' ', this.detailText);
  }

  update(offers: ReadonlyMap<K, Offer>): void {
    this.shown = new Map(offers);
    this.el.classList.toggle('yksin', offers.size === 1);
    for (const [kind, i] of this.items) {
      const o = offers.get(kind);
      show(i.el, !!o);
      if (!o) continue;
      setText(i.name, o.name ?? this.wares.get(kind)!.name);
      const key = `${o.cost.gold},${o.cost.wood},${o.food ?? 0}`;
      if (i.price.dataset.key !== key) { i.price.dataset.key = key; i.price.replaceChildren(price({ ...o.cost, food: o.food ?? 0 })); }
      setProblem(i.el, i.note, o.problem);
      setAttr(i.el, 'aria-pressed', String(!!o.pressed));
      if (o.pressed) this.pointed = kind;
    }
    this.explain();
  }

  private explain(): void {
    const kind = this.pointed !== null && this.shown.has(this.pointed) ? this.pointed : this.shown.keys().next().value;
    const w = kind !== undefined && this.wares.get(kind), o = kind !== undefined && this.shown.get(kind);
    show(this.detail, !!w && !!o);
    if (!w || !o) return;
    setText(this.detailName, `${w.name}.`);
    setText(this.detailText, w.help + (o.seconds ? ` ${tr('Time', 'Kesto')} ${Math.round(o.seconds)} s.` : ''));
  }
}
