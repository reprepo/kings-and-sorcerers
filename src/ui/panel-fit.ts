// Paneelin leveys: sisältö, joka ei mahdu matalaan ikkunaan yhtenä palstana, levitetään kahteen tai kolmeen palstaan
// vierittämisen sijaan. Rakennusnapit näkyvät siis aina heti, kun kuningas tai työläinen valitaan.

/** 1 = yksi palsta, 2 ja 3 = palstojen määrä, 4 = kolme palstaa ilman yksittäisten lajien omia osia. */
export const PANEL_LEVELS = 4;
const CHECK_MS = 250; // saman valinnan sisältö tarkistetaan enintään näin usein, jotta iso taistelu ei hidastu

export class PanelFit {
  private key = '';
  private content = '';
  private level = 1;
  private checked = 0;
  private later = 0;
  private last: { box: HTMLElement; selection: string } | null = null;
  /** corner = paneelin nurkkaus, jonka leveys vaihtuu (style.css: .leveys-2, .leveys-3, .karsittu). */
  constructor(private corner: HTMLElement) {}

  /** Mitataan vain, kun valinta, ikkuna tai sisältö muuttuu. Saman valinnan aikana paneeli vain levenee, jottei se
   *  vaihda leveyttään kesken pelin. selection = mitä paneeli näyttää, box = näkyvä paneeli. */
  update(box: HTMLElement | null, selection: string): void {
    if (!box || !box.isConnected) return;
    if (!this.last) { // ikkunan koko voi vaihtua myös tauolla, jolloin paneelia ei muuten päivitetä
      const watch = new ResizeObserver(() => {
        if (!this.corner.isConnected) { watch.disconnect(); this.last = null; } else if (this.last) this.update(this.last.box, this.last.selection);
      });
      watch.observe(document.documentElement);
    }
    this.last = { box, selection };
    const key = `${selection}|${innerWidth}x${innerHeight}`, now = performance.now();
    if (key === this.key && now - this.checked < CHECK_MS) {
      this.later ||= window.setTimeout(() => { this.later = 0; if (this.last) this.update(this.last.box, this.last.selection); }, CHECK_MS);
      return;
    }
    this.checked = now;
    const content = `${box.querySelectorAll('[hidden]').length}|${box.querySelectorAll('*').length}|${box.textContent?.length ?? 0}`;
    if (key === this.key && content === this.content) return;
    let level = key === this.key ? this.level : 1;
    this.key = key; this.content = content;
    this.set(level);
    while (level < PANEL_LEVELS && this.overflows(box)) this.set(++level);
    this.level = level;
    this.corner.parentElement?.style.setProperty('--kulma-korkeus', `${this.corner.offsetHeight}px`); // ilmoitukset ja ryhmäpalkki leveimmän paneelin yläpuolella
  }
  private set(level: number): void {
    this.corner.classList.toggle('leveys-2', level === 2);
    this.corner.classList.toggle('leveys-3', level >= 3);
    this.corner.classList.toggle('karsittu', level === 4);
  }
  private overflows(box: HTMLElement): boolean {
    return [box, ...box.querySelectorAll<HTMLElement>(':scope > .vieritys')].some((e) => e.scrollHeight > e.clientHeight + 1);
  }
}
