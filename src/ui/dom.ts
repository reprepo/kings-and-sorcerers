import { tr } from '../i18n';
import { withKey } from './hotkeys';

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

/** BAR-tyylinen kahden palkin tilailmaisin napin alalaitaan keskelle. Väri tulee CSS:stä napin aria-pressed-arvon mukaan:
 *  false = vasen palaa, true = oikea palaa, mixed = molemmat puoliksi (meripihka). */
export function addBarIndicator(btn: HTMLElement): HTMLElement {
  const existing = btn.querySelector(':scope > .bar-ind');
  if (existing) return existing as HTMLElement;
  const ind = h('span', { class: 'bar-ind', 'aria-hidden': 'true' }, h('i'), h('i'));
  btn.classList.add('bar');
  if (!btn.hasAttribute('aria-pressed')) btn.setAttribute('aria-pressed', 'false');
  btn.append(ind);
  return ind;
}

/** Nappi. Pikanäppäin näytetään muodossa "Nimi (x)" ja vihjetekstissä. toggle = BAR-tyylinen tilailmaisin. */
export function button(label: string, onclick: (e: MouseEvent) => void, o: { key?: string; cls?: string; help?: string; toggle?: boolean } = {}): HTMLButtonElement {
  const display = label && o.key ? withKey(label, o.key) : label;
  const b = h('button', { type: 'button', class: o.cls ?? '', onclick }, h('span', { class: 'nimi' }, display));
  if (o.toggle) addBarIndicator(b);
  if (o.key) b.setAttribute('aria-keyshortcuts', o.key.toLowerCase());
  const keyHint = o.key ? (o.key.length === 1 ? o.key.toUpperCase() : o.key) : '';
  const title = [o.help, keyHint && `${tr('Shortcut', 'Pikanäppäin')} ${keyHint}.`].filter(Boolean).join(' ');
  if (title) b.title = title;
  return b;
}

/** Päivittää napin .nimi-tekstin säilyttäen mahdollisen pikanäppäinmerkinnän "Nimi (x)". */
export function setButtonLabel(btn: HTMLButtonElement, label: string, key?: string | null): void {
  const el = btn.querySelector('.nimi') ?? btn.firstElementChild;
  if (el) setText(el, label ? withKey(label, key) : '');
}

// Kirjoitetaan vain muuttuneet arvot, jotta selain ei laske asettelua turhaan.
export function setText(el: Element, s: string): void { if (el.textContent !== s) el.textContent = s; }
export function setAttr(el: Element, name: string, v: string): void { if (el.getAttribute(name) !== v) el.setAttribute(name, v); }
export function show(el: HTMLElement, on: boolean): void { if (el.hidden === on) el.hidden = !on; }

/** Selitysteksti, joka vaihtuu osoitettaessa mutta ei muuta korkeuttaan: kaikki vaihtoehdot ovat näkymättöminä samassa
 *  ruudukon solussa, joten tila on aina pisimmän mukainen. Muuten alareunaan ankkuroitu paneeli siirtyisi osoittimen alta. */
export class SteadyText {
  private now: HTMLElement;
  private spare: HTMLElement[] = [];
  constructor(readonly el: HTMLElement, ...content: (Node | string)[]) {
    this.now = h('span', {}, ...content);
    el.classList.add('vakaa');
    el.append(this.now);
  }
  set(text: string): void { setText(this.now, text); }
  /** [lihavoitu alku, teksti]: lihavointi vie enemmän tilaa, joten sekin varataan oikein. */
  reserve(texts: readonly (readonly [string, string])[]): void {
    while (this.spare.length > texts.length) this.spare.pop()!.remove();
    while (this.spare.length < texts.length) {
      const s = h('span', { class: 'varaus', 'aria-hidden': 'true' }, h('b'), ' ', h('span'));
      this.spare.push(s);
      this.el.append(s);
    }
    texts.forEach(([name, text], i) => { const s = this.spare[i]!; setText(s.firstElementChild!, name); setText(s.lastElementChild!, text); });
  }
}

/** Kopioi tekstin. Lähiverkon http-osoitteessa selain ei anna leikepöytää, joten varalla on vanha tapa. */
async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) { try { await navigator.clipboard.writeText(text); return true; } catch { /* kokeillaan vanhaa tapaa */ } }
  const box = h('textarea', { readonly: true, style: 'position: fixed; opacity: 0; user-select: text; -webkit-user-select: text' });
  box.value = text;
  document.body.append(box);
  box.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { box.remove(); }
}
export function copyButton(text: () => string, label = tr('Copy', 'Kopioi')): HTMLButtonElement {
  let timer = 0;
  const b = button(label, () => void copyText(text()).then((ok) => {
    setText(b.firstElementChild!, ok ? tr('Copied', 'Kopioitu') : tr('Copy failed', 'Kopiointi ei onnistunut'));
    clearTimeout(timer);
    timer = setTimeout(() => setText(b.firstElementChild!, label), 2000) as unknown as number;
  }));
  return b;
}

/**
 * Lista seuraa uusinta riviä, kunnes pelaaja itse vierittää ylöspäin. Laatikon kutistuminen tai piilottaminen ei lopeta seuraamista:
 * silloin palataan loppuun, kun koko muuttuu. Palauttaa funktion, jota kutsutaan rivien lisäämisen jälkeen.
 */
export function followEnd(list: HTMLElement, toEnd = (): void => { list.scrollTop = list.scrollHeight; }): () => void {
  let follow = true, height = 0;
  const settle = (): void => { if (follow) toEnd(); };
  list.addEventListener('scroll', () => {
    if (list.clientHeight > 0 && list.clientHeight === height) follow = list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { height = list.clientHeight; if (height > 0) settle(); }).observe(list);
  return settle;
}
