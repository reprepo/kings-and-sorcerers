// Musteella piirretyt koristeet: pergamentin repaleinen reuna ja käsin vedetyt laatikot nappien ympärille.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Pieni toistettava satunnaislukugeneraattori, jotta sama nappi saa joka kerta saman viivan. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n: number): string => n.toFixed(1);

/**
 * Käsin vedetyn suorakaiteen polku pikseleinä: neljä erillistä, hieman kaarevaa vetoa,
 * jotka jatkuvat kulmissa vähän yli kuin kynällä vedettäessä.
 */
export function inkBoxPath(w: number, h: number, seed: number): string {
  const r = rng(seed);
  const span = (lo: number, hi: number): number => lo + (hi - lo) * r();
  const m = 1.2; // viiva pysyy napin sisällä
  const x0 = m, y0 = m, x1 = w - m, y1 = h - m;
  const over = (): number => span(0.5, 3.4);
  const jit = (): number => span(-0.9, 0.9);
  const bow = (len: number): number => span(-1, 1) * Math.min(1.6, len / 40);
  const side = (ax: number, ay: number, bx: number, by: number, horizontal: boolean): string => {
    const len = horizontal ? bx - ax : by - ay;
    const sx = horizontal ? ax - over() : ax + jit();
    const sy = horizontal ? ay + jit() : ay - over();
    const ex = horizontal ? bx + over() : bx + jit();
    const ey = horizontal ? by + jit() : by + over();
    const t = span(0.35, 0.65);
    const cx = sx + (ex - sx) * t + (horizontal ? 0 : bow(len));
    const cy = sy + (ey - sy) * t + (horizontal ? bow(len) : 0);
    return `M${r1(sx)} ${r1(sy)}Q${r1(cx)} ${r1(cy)} ${r1(ex)} ${r1(ey)}`;
  };
  return [
    side(x0, y0, x1, y0, true),
    side(x1, y0, x1, y1, false),
    side(x0, y1, x1, y1, true),
    side(x0, y0, x0, y1, false),
  ].join('');
}

/** Lisää elementtiin musteella piirretyn laatikon, joka piirtyy uudelleen koon muuttuessa. */
export function inkBox<T extends HTMLElement>(el: T, seed: number): T {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'mustelaatikko');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  svg.append(path);
  el.append(svg);
  let drawn = '';
  const draw = (): void => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (w === 0 || h === 0 || drawn === `${w}x${h}`) return;
    drawn = `${w}x${h}`;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    path.setAttribute('d', inkBoxPath(w, h, seed));
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(draw).observe(el);
  return el;
}

/** Ikkunoiden toissijaiset napit, jotka saavat musteella piirretyn laatikon. Pää-, valinta- ja ryhmänapit pysyvät täytettyinä. */
export const PLAIN_BUTTON = 'button:not(.paanappi, .valinta, .puoli, .mustenappi, [aria-pressed])';
const BUTTON_GROUP = '.ryhma, .puolet, .aanisaatimet';

let inkSeed = 101;

function inkPlain(root: HTMLElement): void {
  const found = root.matches(PLAIN_BUTTON) ? [root] : [...root.querySelectorAll<HTMLElement>(PLAIN_BUTTON)];
  for (const b of found) {
    if (b.closest(BUTTON_GROUP)) continue;
    b.classList.add('mustenappi');
    inkBox(b, inkSeed++);
  }
}

/** Piirtää ikkunan toissijaisille napeille mustelaatikot, myös myöhemmin lisätyille (esim. huoneen pelaajarivit). */
export function inkPlainButtons(root: HTMLElement): void {
  ensureInkFilters();
  inkPlain(root);
  if (typeof MutationObserver === 'undefined') return;
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement) inkPlain(n);
  }).observe(root, { childList: true, subtree: true });
}

let filtersAdded = false;

/** Valikkonappien pergamentinpalojen määrä: jokaisella palalla on oma repeytymänsä. */
export const PARCHMENT_PIECES = 5;

/** Peliruudun ja ikkunoiden revittyjen pergamenttien määrä: hillitympi repeytymä kuin päävalikossa. */
export const TORN_PIECES = 3;

interface ParchmentFilter { id: string; seed: number; freq: string; tear: number; dy: number; blur: number; shadow: number }

/** Pergamentti, jonka reuna on revitty ja pinnassa on kuitua; varjo nostaa sen taustasta. */
function parchmentFilter(f: ParchmentFilter): string {
  return `<filter id="${f.id}" x="-6%" y="-30%" width="112%" height="170%" color-interpolation-filters="sRGB">` +
    // Repaleinen reuna
    `<feTurbulence type="fractalNoise" baseFrequency="${f.freq}" numOctaves="3" seed="${f.seed}" result="kohina"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="kohina" scale="${f.tear}" xChannelSelector="R" yChannelSelector="G" result="revitty"/>` +
    // Hieno kuitu pinnalle
    `<feTurbulence type="fractalNoise" baseFrequency="0.55 0.9" numOctaves="2" seed="${f.seed + 3}" result="kuitu"/>` +
    '<feColorMatrix in="kuitu" type="matrix" values="0 0 0 0 .55  0 0 0 0 .38  0 0 0 0 .18  0 0 0 -1.1 .62" result="rae"/>' +
    '<feComposite in="rae" in2="revitty" operator="in" result="raeReunoilla"/>' +
    '<feBlend in="raeReunoilla" in2="revitty" mode="multiply" result="pinta"/>' +
    `<feDropShadow in="pinta" dx="0" dy="${f.dy}" stdDeviation="${f.blur}" flood-color="#140c05" flood-opacity="${f.shadow}"/>` +
    '</filter>';
}

/** Pergamentin reunan ja mustevedon SVG-suotimet; lisätään dokumenttiin kerran. */
export function ensureInkFilters(): void {
  if (filtersAdded || typeof document === 'undefined') return;
  filtersAdded = true;
  // Palojen siemenet ja taajuudet on valittu niin, että repeytymät näyttävät keskenään erilaisilta.
  const pieces = [
    { seed: 21, freq: '0.05 0.16' },
    { seed: 34, freq: '0.065 0.13' },
    { seed: 47, freq: '0.04 0.18' },
    { seed: 58, freq: '0.07 0.15' },
    { seed: 72, freq: '0.055 0.2' },
  ].slice(0, PARCHMENT_PIECES);
  const torn = [
    { seed: 83, freq: '0.045 0.055' },
    { seed: 91, freq: '0.055 0.06' },
    { seed: 97, freq: '0.04 0.05' },
  ].slice(0, TORN_PIECES);
  const holder = document.createElement('div');
  holder.innerHTML =
    `<svg xmlns="${SVG_NS}" width="0" height="0" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden">` +
    parchmentFilter({ id: 'pergamentti-reuna', seed: 11, freq: '0.045 0.11', tear: 7, dy: 4, blur: 5, shadow: 0.5 }) +
    pieces.map((p, i) => parchmentFilter({ id: `pergamentti-pala-${i + 1}`, ...p, tear: 6, dy: 2, blur: 2.2, shadow: 0.45 })).join('') +
    torn.map((p, i) => parchmentFilter({ id: `pergamentti-revitty-${i + 1}`, ...p, tear: 4, dy: 3, blur: 3.5, shadow: 0.42 })).join('') +
    '<filter id="muste-veto" x="-10%" y="-30%" width="120%" height="160%">' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="1" seed="5" result="k"/>' +
    '<feDisplacementMap in="SourceGraphic" in2="k" scale="1.4" xChannelSelector="R" yChannelSelector="G"/>' +
    '</filter>' +
    '</svg>';
  const svg = holder.firstElementChild;
  if (svg) document.body.append(svg);
}
