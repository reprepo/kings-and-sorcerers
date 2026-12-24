// Paneelin leveys: sisältö, joka ei mahdu matalaan ikkunaan yhtenä palstana, levitetään kahteen tai kolmeen palstaan
// vierittämisen sijaan. Rakentajan paneeli ei levene: rakennusvalikko on aina käskyjen yläpuolella, ja matalassa ikkunassa napit tiivistyvät.

/** Kokeillaan järjestyksessä: yksi palsta, kaksi kapeaa (näytön keskikohta jää näkyviin), kaksi, kolme, ja kolme ilman yksittäisten lajien omia osia. */
const LEVELS = [[], ['leveys-2', 'kapeat'], ['leveys-2'], ['leveys-3'], ['leveys-3', 'karsittu']];
/** Rakennusvalikon kanssa yksi palsta, jonka jokaisella tasolla on oma vakiokorkeutensa (style.css): napit kahdessa, kolmessa tai neljässä sarakkeessa. */
const BUILDER_LEVELS = [['rakentaja'], ['rakentaja', 'tiivein-1'], ['rakentaja', 'tiivein-1', 'tiivein-2']];
const CHECK_MS = 250; // saman valinnan sisältö tarkistetaan enintään näin usein, jotta iso taistelu ei hidastu

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
const KEEP = 40;      // näytön keskikohdan ympärillä pitää näkyä vähintään tämän verran karttaa
const MIN_GAP = 160;  // kapeampaan väliin paneelin ja oikean laidan ikkunoiden välissä paikkaa ei keskitetä
const SIDE_KEEP = 160; // oikealla enemmän, jotta leveä tutoriaalikortti ei peitä lavavalon kohtaa
/** Näytön kohta, johon kartan paikka keskitetään: vapaan alueen keskikohta, jos jokin peittää näytön keskikohdan. null = näytön keskelle.
 *  map = pikkukartta, bar = yläpalkki, side = oikean laidan ikkunat. */
export function freeCenter(w: number, h: number, panel: Box | null, map: Box | null, bar: Box | null, side: Box | null): { x: number; y: number } | null {
  const beside = panel && panel.right > panel.left && panel.top <= h / 2 + KEEP ? panel : null;
  const end = side && side.right > side.left ? side.left : w;
  if ((!beside || beside.right < w / 2 - KEEP) && end > w / 2 + SIDE_KEEP) return null;
  const from = beside?.right ?? 0;
  if (!beside || end - from >= MIN_GAP) return { x: (from + end) / 2, y: h / 2 };
  return { x: ((map?.right ?? 0) + end) / 2, y: ((bar?.bottom ?? 0) + beside.top) / 2 };
}

export class PanelFit {
  private key = '';
  private content = '';
  private level = 0;
  private levels = LEVELS;
  private checked = 0;
  private later = 0;
  private boxes = new WeakSet<HTMLElement>();
  private watch: ResizeObserver | null = null;
  private last: { box: HTMLElement; selection: string } | null = null;
  /** corner = paneelin nurkkaus, jonka leveys vaihtuu (style.css: .leveys-2, .kapeat, .leveys-3, .karsittu, .rakentaja, .tiivein-1, .tiivein-2). */
  constructor(private corner: HTMLElement) {}

  /** Mitataan vain, kun valinta, ikkuna tai sisältö muuttuu. Saman valinnan aikana paneeli vain levenee, jottei se
   *  vaihda leveyttään kesken pelin. selection = mitä paneeli näyttää, box = näkyvä paneeli. */
  update(box: HTMLElement | null, selection: string): void {
    if (!box || !box.isConnected) return;
    if (!this.watch) { // ikkunan, fontin tai pikavalintarivin koko voi vaihtua myös tauolla, jolloin paneelia ei muuten päivitetä
      this.watch = new ResizeObserver(() => this.again());
      this.watch.observe(document.documentElement);
      void document.fonts.ready.then(() => { this.key = ''; this.again(); });
    }
    // Paneelin oma koko muuttuu myös mittauksesta, mutta saman valinnan aikana paneeli vain levenee, joten ketju päättyy.
    if (!this.boxes.has(box)) { this.boxes.add(box); this.watch.observe(box); }
    this.last = { box, selection };
    const builder = !!box.querySelector('.rakenna:not([hidden])'), key = `${selection}|${innerWidth}x${innerHeight}|${builder}`, now = performance.now();
    if (key === this.key && now - this.checked < CHECK_MS) {
      this.later ||= window.setTimeout(() => { this.later = 0; if (this.last) this.update(this.last.box, this.last.selection); }, CHECK_MS);
      return;
    }
    this.checked = now;
    const content = `${box.querySelectorAll('[hidden]').length}|${box.querySelectorAll('*').length}|${box.textContent?.length ?? 0}`;
    if (key === this.key && content === this.content) return;
    // Valinnan poisto piilottaa paneelin, ja koon tarkkailija kutsuu tätä vielä. Piilossa kaikki on nollan korkuista: mittaus
    // vaihtaisi asettelun, ja seuraava samanlainen valinta perisi sen. Kun paneeli tulee näkyviin, tarkkailija mittaa sen.
    if (!box.offsetHeight) return;
    let level = key === this.key ? this.level : 0;
    this.key = key; this.content = content;
    this.levels = builder ? BUILDER_LEVELS : LEVELS;
    this.set(level);
    while (level < this.levels.length - 1 && this.overflows(box)) this.set(++level);
    this.level = level;
    this.corner.parentElement?.style.setProperty('--kulma-korkeus', `${this.corner.offsetHeight}px`); // ilmoitukset ja ryhmäpalkki leveimmän paneelin yläpuolella
  }
  private again(): void {
    if (!this.corner.isConnected) { this.watch?.disconnect(); this.watch = null; this.boxes = new WeakSet(); return; }
    this.content = '';
    if (this.last) this.update(this.last.box, this.last.selection);
  }
  private set(level: number): void {
    this.corner.classList.remove(...LEVELS.flat(), ...BUILDER_LEVELS.flat());
    this.corner.classList.add(...this.levels[level]!);
  }
  private overflows(box: HTMLElement): boolean {
    // Rakentajan paneelin vakiokorkeus ei mahdu ikkunaan: taso vaihtuu, vaikka tämä valinta mahtuisi, jotta koko on kaikilla sama.
    if (this.levels === BUILDER_LEVELS && this.corner.scrollHeight > this.corner.clientHeight + 1) return true;
    // Kapeissa palstoissa myös leveys voi loppua kesken.
    if (this.corner.classList.contains('kapeat') && [...box.querySelectorAll<HTMLElement>('.vieritys, .tiedot, .toimet, .taistelu, .kaskyt, .osto, .laji > *, button')].some((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)) return true;
    // Rakentamisen ja loitsujen alue voi valua samassa palstassa käytöstilan nappien päälle ilman, että paneeli vierittyy.
    const top = box.querySelector<HTMLElement>('.toimet')?.getBoundingClientRect(), below = box.querySelector<HTMLElement>('.taistelu')?.getBoundingClientRect();
    if (top?.height && below?.height && below.top >= top.top && top.left < below.right && top.right > below.left && top.bottom > below.top + 1) return true;
    return [box, ...box.querySelectorAll<HTMLElement>(':scope > .vieritys')].some((e) => e.scrollHeight > e.clientHeight + 1);
  }
}
