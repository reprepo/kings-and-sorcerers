// Sivut: pitkä ikkuna jaetaan välilehtiin, jottei mitään näkymää tarvitse vierittää.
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
