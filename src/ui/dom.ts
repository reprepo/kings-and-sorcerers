// Pienet DOM-apurit.
type Props = Record<string, string | boolean | ((e: MouseEvent) => void)>;

/** Luo elementin. `on`-alkuiset funktiot ovat kuuntelijoita, muut attribuutteja. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false) el.setAttribute(k, v);
  }
  el.append(...children);
  return el;
}

/** Nappi. Pikanäppäin näkyy vain vihjetekstissä, koska kaikki toimii hiirellä. */
export function button(label: string, onclick: (e: MouseEvent) => void, o: { key?: string; cls?: string; help?: string } = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: o.cls ?? '', onclick }, h('span', { class: 'nimi' }, label));
  if (o.key) b.setAttribute('aria-keyshortcuts', o.key);
  const title = [o.help, o.key && `Pikanäppäin ${o.key}.`].filter(Boolean).join(' ');
  if (title) b.title = title;
  return b;
}

// Kirjoitetaan vain muuttuneet arvot, jotta selain ei laske asettelua turhaan.
export function setText(el: Element, s: string): void { if (el.textContent !== s) el.textContent = s; }
export function setAttr(el: Element, name: string, v: string): void { if (el.getAttribute(name) !== v) el.setAttribute(name, v); }
export function show(el: HTMLElement, on: boolean): void { if (el.hidden === on) el.hidden = !on; }
