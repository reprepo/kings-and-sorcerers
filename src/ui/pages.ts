// Sivut: pitkä ikkuna jaetaan välilehtiin, jottei mitään näkymää tarvitse vierittää.
import { tr } from '../i18n';
import { button, h, setAttr } from './dom';

const ARROW_STEP: Partial<Record<string, -1 | 1>> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
const usable = (b: HTMLButtonElement): boolean => !b.disabled && b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden';

/** Nuolinäppäimet siirtävät fokusta napista toiseen ja kiertävät ympäri: päävalikossa, valitsinryhmässä
 *  (role=group) tai muuten saman ikkunan napeissa. Tekstikentät ja liukusäätimet pitävät nuolensa. */
export function moveFocusByArrow(e: KeyboardEvent): void {
  const step = ARROW_STEP[e.key];
  if (!step || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const from = e.target;
  if (!(from instanceof HTMLButtonElement)) return;
  const scope = from.closest('nav, [role="group"], [role="dialog"]');
  if (!scope) return;
  const buttons = [...scope.querySelectorAll('button')].filter(usable);
  const at = buttons.indexOf(from);
  if (at < 0 || buttons.length < 2) return;
  e.preventDefault();
  buttons[(at + step + buttons.length) % buttons.length].focus();
}

/**
 * Välilehdet ja niiden sivut. Sivut ovat päällekkäin samassa ruudukon solussa, joten ikkuna on aina korkeimman sivun
 * kokoinen eikä hypi sivua vaihdettaessa. Piilossa olevaan sivuun ei pääse näppäimistöllä (visibility: hidden).
 * beside = suurella näytöllä kaikki sivut mahtuvat vierekkäin, ja välilehdet jäävät pois (style.css: .rinnakkain).
 */
export class Pages {
  readonly tabs: HTMLElement;
  readonly body: HTMLElement;
  private buttons: HTMLButtonElement[] = [];
  private pages: HTMLElement[] = [];
  private now = 0;

  constructor(label: string, cls: string, o: { beside?: boolean } = {}) {
    this.tabs = h('div', { class: `ryhma sivuvalinta ${cls}${o.beside ? ' rinnakkain' : ''}`, role: 'group', 'aria-label': label });
    this.tabs.addEventListener('keydown', moveFocusByArrow);
    this.body = h('div', { class: `sivut${o.beside ? ' rinnakkain' : ''}` });
  }
  get current(): number { return this.now; }

  /** Vaihtaa sivut. Avoinna pysyy sama sivu, jos sellainen on vielä. */
  fill(list: readonly { name: string; el: HTMLElement }[]): void {
    // Samat napit jäävät paikoilleen, jotta kohdistus säilyy.
    if (list.length !== this.buttons.length) {
      this.buttons = list.map((_, i) => button('', () => this.show(i), { cls: 'valinta' }));
      this.tabs.replaceChildren(...this.buttons);
    }
    list.forEach((p, i) => { this.buttons[i]!.firstElementChild!.textContent = p.name; });
    this.pages = list.map((p) => { p.el.classList.add('sivu'); return p.el; });
    this.body.replaceChildren(...this.pages);
    this.show(Math.min(this.now, list.length - 1));
  }
  show(i: number): void {
    this.now = i;
    this.buttons.forEach((b, k) => setAttr(b, 'aria-pressed', String(k === i)));
    this.pages.forEach((p, k) => p.classList.toggle('poissa', k !== i));
  }
}

/**
 * Numeroitu luettelo, joka kasvaa rajatta: sivulla on niin monta kohtaa kuin luettelon enimmäiskorkeuteen (style.css) mahtuu.
 * Kutsu fit(), kun luettelo on näkyvissä, ja uudestaan, kun ikkunan koko vaihtuu.
 */
export class PagedList {
  readonly el: HTMLElement;
  private list: HTMLOListElement;
  private at = h('span', { 'aria-live': 'polite' });
  private back: HTMLButtonElement;
  private next: HTMLButtonElement;
  private nav: HTMLElement;
  private starts: number[] = [0];
  private now = 0;
  private open: number | null = null;

  constructor(label: string, private items: readonly HTMLLIElement[]) {
    this.list = h('ol', { 'aria-label': label }, ...items);
    this.back = button(tr('Previous', 'Edelliset'), () => this.show(this.now - 1));
    this.next = button(tr('Next', 'Seuraavat'), () => this.show(this.now + 1));
    this.nav = h('div', { class: 'selaus', role: 'group', 'aria-label': tr('Pages', 'Sivut'), hidden: true }, this.back, this.at, this.next);
    this.el = h('div', { class: 'sivutettu' }, this.list, this.nav);
  }
  /** Antaa luettelolle kaiken tilan, joka kortilta jää yli, kun kortin korkeus saa olla enintään max pikseliä. */
  fill(card: HTMLElement, max: number): void {
    this.list.style.maxHeight = '0px';
    this.nav.hidden = false;
    this.list.style.maxHeight = `${Math.max(90, Math.floor(max - card.offsetHeight))}px`;
    this.fit();
  }
  fit(): void {
    const first = this.starts[this.now] ?? 0;
    for (const li of this.items) li.hidden = false;
    const room = parseFloat(getComputedStyle(this.list).maxHeight) || Infinity;
    const starts = [0];
    let top = this.items[0]?.offsetTop ?? 0;
    this.items.forEach((li, i) => {
      if (i && li.offsetTop + li.offsetHeight - top > room) { starts.push(i); top = li.offsetTop; }
    });
    this.starts = starts;
    this.nav.hidden = starts.length < 2;
    this.show(starts.filter((s) => s <= first).length - 1);
  }
  /** Avattu kohta (style.css näyttää sen kokonaan) saa tilan muilta saman sivun kohdilta: kauimmaiset väistyvät, kunnes avattu suljetaan. */
  expand(i: number | null): void { this.open = i; this.show(this.now); }
  private show(page: number): void {
    this.now = Math.max(0, Math.min(this.starts.length - 1, page));
    let from = this.starts[this.now]!, to = this.starts[this.now + 1] ?? this.items.length;
    this.items.forEach((li, i) => { li.hidden = i < from || i >= to; });
    const i = this.open;
    if (i !== null && i >= from && i < to) {
      while (to - from > 1 && this.list.scrollHeight > this.list.clientHeight + 1) this.items[to - 1 - i >= i - from ? --to : from++]!.hidden = true;
    }
    this.list.start = from + 1;
    this.at.textContent = `${this.now + 1} / ${this.starts.length}`;
    setAttr(this.back, 'aria-disabled', String(this.now === 0));
    setAttr(this.next, 'aria-disabled', String(this.now === this.starts.length - 1));
  }
}
