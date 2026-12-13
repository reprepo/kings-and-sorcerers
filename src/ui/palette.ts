// Ruudukko kuvanappeja, joista yksi on valittuna. Osoitetun tai valitun nimi lukee alla.
import { h, setAttr, setText } from './dom';

export interface Choice<K> { key: K; name: string; picture: Node | null }

export class Palette<K extends string | number> {
  readonly el: HTMLElement;
  private buttons = new Map<K, HTMLButtonElement>();
  private names: ReadonlyMap<K, string>;
  private name = h('p', { class: 'selitys' });
  private value: K | null = null;
  private empty = '';

  /** labels = nimet näkyvät napeissa, jolloin erillistä nimiriviä ei tarvita. */
  constructor(label: string, choices: readonly Choice<K>[], pick: (k: K) => void, o: { labels?: boolean } = {}) {
    this.names = new Map(choices.map((c) => [c.key, c.name]));
    const grid = h('div', { class: `paletti${o.labels ? ' nimet' : ''}`, role: 'group', 'aria-label': label });
    for (const c of choices) {
      const tell = (): void => setText(this.name, c.name);
      const b = h('button', { type: 'button', title: c.name, 'aria-label': c.name, onclick: () => pick(c.key), onmouseenter: tell, onmouseleave: () => this.rest(), onfocus: tell, onblur: () => this.rest() },
        ...(c.picture ? [c.picture] : []), ...(o.labels || !c.picture ? [c.name] : []));
      this.buttons.set(c.key, b);
      grid.append(b);
    }
    this.el = h('div', { class: 'palettirivi' }, grid, ...(o.labels ? [] : [this.name]));
  }
  private rest(): void { setText(this.name, (this.value !== null && this.names.get(this.value)) || this.empty); }
  /** empty = teksti, kun mitään yhtä ei ole valittuna. */
  set(value: K | null, empty = ''): void {
    if (value === this.value && empty === this.empty) return;
    this.value = value; this.empty = empty;
    for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === value));
    this.rest();
  }
}
