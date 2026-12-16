// Ostonapit: kuva, nimi, hinta ja syy, miksi nappi ei ole käytössä. Alla yksi selitysrivi osoitetusta napista.
import { tr } from '../i18n';
import type { Cost } from '../sim/data';
import { h, setAttr, setText, show } from './dom';
import type { Shortage } from './economy';
import { withKey } from './hotkeys';
import { price, setProblem } from './icons';

export interface Ware { name: string; picture: Node | null; help: string; key?: string }
export interface Offer { cost: Cost; food?: number; problem: Shortage | null; name?: string; key?: string; seconds?: number; timeLabel?: string; pressed?: boolean }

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
      const name = h('span', { class: 'nimi' }, withKey(w.name, w.key)), cost = h('span', { class: 'ostohinta' }), note = h('small');
      const point = (): void => { this.pointed = kind; this.explain(); };
      const el = h('button', { type: 'button', class: 'osto', onclick: () => pick(kind), onmouseenter: point, onfocus: point },
        ...(w.picture ? [w.picture] : []), name, cost, note);
      if (w.key) {
        setAttr(el, 'aria-keyshortcuts', w.key.toLowerCase());
        setAttr(el, 'title', `${tr('Shortcut', 'Pikanäppäin')} ${w.key.length === 1 ? w.key.toUpperCase() : w.key}.`);
      }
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
      const w = this.wares.get(kind)!;
      const shortcut = o.key ?? w.key;
      setText(i.name, withKey(o.name ?? w.name, shortcut));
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
    setText(this.detailText, w.help + (o.seconds ? ` ${o.timeLabel ?? tr('Time', 'Kesto')} ${Math.round(o.seconds)} s.` : ''));
  }
}
