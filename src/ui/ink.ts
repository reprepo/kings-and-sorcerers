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

/** Yksi laatikon sivu: alku, ohjauspiste ja loppu. */
interface BoxSide { sx: number; sy: number; cx: number; cy: number; ex: number; ey: number }

function boxSides(w: number, h: number, seed: number): [top: BoxSide, right: BoxSide, bottom: BoxSide, left: BoxSide] {
  const r = rng(seed);
  const span = (lo: number, hi: number): number => lo + (hi - lo) * r();
  const m = 1.2; // viiva pysyy napin sisällä
  const x0 = m, y0 = m, x1 = w - m, y1 = h - m;
  const over = (): number => span(0.5, 3.4);
  const jit = (): number => span(-0.9, 0.9);
  const bow = (len: number): number => span(-1, 1) * Math.min(1.6, len / 40);
  const side = (ax: number, ay: number, bx: number, by: number, horizontal: boolean): BoxSide => {
    const len = horizontal ? bx - ax : by - ay;
    const sx = horizontal ? ax - over() : ax + jit();
    const sy = horizontal ? ay + jit() : ay - over();
    const ex = horizontal ? bx + over() : bx + jit();
    const ey = horizontal ? by + jit() : by + over();
    const t = span(0.35, 0.65);
    const cx = sx + (ex - sx) * t + (horizontal ? 0 : bow(len));
    const cy = sy + (ey - sy) * t + (horizontal ? bow(len) : 0);
    return { sx, sy, cx, cy, ex, ey };
  };
  return [
    side(x0, y0, x1, y0, true),
    side(x1, y0, x1, y1, false),
    side(x0, y1, x1, y1, true),
    side(x0, y0, x0, y1, false),
  ];
}

/**
 * Käsin vedetyn suorakaiteen polku pikseleinä: neljä erillistä, hieman kaarevaa vetoa,
 * jotka jatkuvat kulmissa vähän yli kuin kynällä vedettäessä.
 */
export function inkBoxPath(w: number, h: number, seed: number): string {
  return boxSides(w, h, seed)
    .map((s) => `M${r1(s.sx)} ${r1(s.sy)}Q${r1(s.cx)} ${r1(s.cy)} ${r1(s.ex)} ${r1(s.ey)}`).join('');
}

/** Saman laatikon sisus: täyttö seuraa vedettyjä viivoja, joten sen kulmat eivät pistä laatikosta ulos. */
export function inkBoxFillPath(w: number, h: number, seed: number): string {
  const [top, right, bottom, left] = boxSides(w, h, seed);
  return `M${r1(left.sx)} ${r1(top.sy)}Q${r1(top.cx)} ${r1(top.cy)} ${r1(right.sx)} ${r1(top.ey)}` +
    `Q${r1(right.cx)} ${r1(right.cy)} ${r1(right.ex)} ${r1(bottom.ey)}` +
    `Q${r1(bottom.cx)} ${r1(bottom.cy)} ${r1(left.ex)} ${r1(bottom.sy)}` +
    `Q${r1(left.cx)} ${r1(left.cy)} ${r1(left.sx)} ${r1(top.sy)}Z`;
}

/**
 * Lisää elementtiin musteella piirretyn laatikon, joka piirtyy uudelleen koon muuttuessa.
 * Laatikon sisus (luokka tayte) on läpinäkyvä, ellei tyyli anna sille väriä (päänapit, vuodenaika).
 */
export function inkBox<T extends HTMLElement>(el: T, seed: number): T {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'mustelaatikko');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'none'); // mitat ovat reunan kanssa, SVG on reunan sisällä: venytetään, ettei laatikko kutistu
  const fill = document.createElementNS(SVG_NS, 'path');
  fill.setAttribute('class', 'tayte');
  const path = document.createElementNS(SVG_NS, 'path');
  svg.append(fill, path);
  el.append(svg);
  let drawn = '';
  const draw = (): void => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (w === 0 || h === 0 || drawn === `${w}x${h}`) return;
    drawn = `${w}x${h}`;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    fill.setAttribute('d', inkBoxFillPath(w, h, seed));
    path.setAttribute('d', inkBoxPath(w, h, seed));
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(draw).observe(el);
  return el;
}

/**
 * Käsin ympyröity soikio: kynä aloittaa jostain kohtaa, kiertää kerran ympäri ja jatkaa vähän yli,
 * ja säde elää hieman kierroksen aikana. Koko veto pysyy annetulla alueella. square > 2 tekee siitä
 * kulmikkaamman (superellipsi), jotta leveän kortin kulmatkin jäävät lenkin sisään. text = keskellä olevan
 * tekstin leveys ja korkeus: soikio kulmikkuu sen verran, ettei viiva mene tekstin päälle.
 */
export function inkOvalPath(w: number, h: number, seed: number, square = 2, text: Pt = [0, 0]): string {
  const r = rng(seed);
  const cx = w / 2, cy = h / 2;
  const rx = w / 2 - 1.5, ry = h / 2 - 1.5;
  // Huojunta pikseleinä, enintään 0.14-kertaisena: suhteessa leveyteen se veisi pitkän napin viivan tekstin päälle.
  const sway = (radius: number): number => Math.min(radius, 16 + radius * 0.05);
  const sx = sway(rx), sy = sway(ry);
  const tight = [rx - 0.28 * sx, ry - 0.28 * sy] as const; // sisin kohta, jossa viiva voi käydä
  const inside = (e: number): boolean => ((text[0] / 2 + 2) / tight[0]) ** e + ((text[1] / 2) / tight[1]) ** e <= 1;
  while (text[0] > 0 && square < 12 && !inside(square)) square += 0.2;
  const start = -Math.PI * (0.55 + r() * 0.5); // vasemmalta ylhäältä, kuten kynällä
  const sweep = Math.PI * 2 + 0.35 + r() * 0.35;
  const wob = 0.025 + r() * 0.025, phase = r() * Math.PI * 2;
  const drift = 0.05 + r() * 0.04; // loppu kiertää vähän sisemmäs tai ulommas
  const sign = r() < 0.5 ? -1 : 1;
  const n = 28;
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = start + sweep * t;
    const k = wob * Math.sin(2 * a + phase) + sign * drift * t * t - 0.14;
    const c = Math.cos(a), sn = Math.sin(a), e = 2 / square;
    pts.push([cx + Math.sign(c) * Math.abs(c) ** e * (rx + sx * k), cy + Math.sign(sn) * Math.abs(sn) ** e * (ry + sy * k)]);
  }
  // Pehmeä käyrä: pisteet ovat ohjauspisteitä, käyrä kulkee niiden puolivälien kautta.
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += `Q${r1(pts[i][0])} ${r1(pts[i][1])} ${r1(mx)} ${r1(my)}`;
  }
  const last = pts[pts.length - 1];
  return `${d}L${r1(last[0])} ${r1(last[1])}`;
}

/** Valinnan ympärille piirretty soikio, joka näkyy vain valitulla (aria-pressed=true) napilla. */
export function inkOval<T extends HTMLElement>(el: T, seed: number, square = 2): T {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'musteympyra');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  svg.append(path);
  el.append(svg);
  let drawn = '';
  const draw = (): void => {
    const w = svg.clientWidth, h = svg.clientHeight; // CSS-koko ilman avautumisanimaation skaalausta
    if (w === 0 || h === 0) return;
    const name = el.querySelector<HTMLElement>(':scope > .nimi'), tw = name?.offsetWidth ?? 0, th = name?.offsetHeight ?? 0;
    const key = `${w}x${h}|${tw}x${th}`;
    if (drawn === key) return;
    drawn = key;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    path.setAttribute('d', inkOvalPath(w, h, seed, square, [tw, th]));
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(draw).observe(el);
  // Valittu teksti on lihavoitu, ja kielen vaihto muuttaa sen: tasalevyisen napin koko ei silloin muutu.
  if (typeof MutationObserver !== 'undefined') new MutationObserver(draw).observe(el, { attributeFilter: ['aria-pressed'], childList: true, characterData: true, subtree: true });
  return el;
}

export type Pt = readonly [number, number];

/**
 * Siveltimellä tai sulkakynällä vedetty viiva täytettynä muotona: kulkee pisteiden a → c → b kautta
 * (neliöllinen käyrä) ja on paksuimmillaan keskellä, ohentuen päistään.
 */
export function taperedStroke(a: Pt, c: Pt, b: Pt, width: number, steps = 14): string {
  const at = (t: number): Pt => {
    const u = 1 - t;
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
  };
  const left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = at(t);
    const q = at(Math.min(1, t + 0.01)), o = at(Math.max(0, t - 0.01));
    let dx = q[0] - o[0], dy = q[1] - o[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    // Vedon alku painuu hieman voimakkaammin kuin loppu.
    const hw = (width / 2) * Math.max(0.12, Math.sin(Math.PI * t) ** 0.7) * (1.08 - 0.16 * t);
    left.push([p[0] - dy * hw, p[1] + dx * hw]);
    right.push([p[0] + dy * hw, p[1] - dx * hw]);
  }
  const all = [...left, ...right.reverse()];
  return `M${all.map((p) => `${r1(p[0])} ${r1(p[1])}`).join('L')}Z`;
}

const r2 = (n: number): string => n.toFixed(2);

/** Catmull-Rom-käyrä pisteiden läpi, tasavälein ja pienellä huojunnalla. */
function wobblyTrace(pts: readonly Pt[], closed: boolean, wob: number, r: () => number): Pt[] {
  const n = pts.length, out: Pt[] = [];
  const at = (i: number): Pt => closed ? pts[(i + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!;
  let ox = 0, oy = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const steps = Math.max(3, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 1.6));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const f = (k: 0 | 1): number => (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * (p2[k] - p0[k]) * 0.5 +
        (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * (p3[k] - p1[k]) * 0.5;
      ox = ox * 0.82 + (r() - 0.5) * wob; oy = oy * 0.82 + (r() - 0.5) * wob;
      out.push([f(0) + ox, f(1) + oy]);
    }
  }
  if (!closed) out.push(at(n - 1));
  return out;
}

/**
 * Kynän veto pisteiden läpi täytettynä muotona kuten pelin piirroksissa (render/pen.ts): viiva huojuu,
 * sen paksuus vaihtelee ja päät ohenevat. Suljettu muoto vedetään alkuaan vähän yli (toista alkupisteet lopussa).
 */
export function inkStroke(pts: readonly Pt[], width: number, seed: number, wob = 0.35): string {
  const r = rng(seed);
  const p = wobblyTrace(pts, false, wob, r);
  const left: Pt[] = [], right: Pt[] = [];
  let v = 0.5;
  p.forEach((q, i) => {
    const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    v = v * 0.75 + r() * 0.25;
    const t = i / (p.length - 1);
    const end = Math.min(1, 0.3 + 5 * t) * Math.min(1, 0.18 + 3.2 * (1 - t));
    const hw = (width / 2) * (0.6 + v * 0.8) * end;
    left.push([q[0] - (dy / len) * hw, q[1] + (dx / len) * hw]);
    right.push([q[0] + (dy / len) * hw, q[1] - (dx / len) * hw]);
  });
  return `M${[...left, ...right.reverse()].map((q) => `${r2(q[0])} ${r2(q[1])}`).join('L')}Z`;
}

/** Vesivärin alue: suljettu, reunastaan epätasainen muoto pisteiden läpi. */
export function washPath(pts: readonly Pt[], seed: number, wob = 0.5): string {
  return `M${wobblyTrace(pts, true, wob, rng(seed)).map((q) => `${r2(q[0])} ${r2(q[1])}`).join('L')}Z`;
}

/** Epätasainen mustetäplä (kruunun helmet, pisteet). */
function inkBlot(x: number, y: number, rad: number, seed: number): string {
  const r = rng(seed);
  const n = 7;
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = rad * (0.82 + r() * 0.36);
    pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k]);
  }
  let d = `M${r1((pts[0][0] + pts[1][0]) / 2)} ${r1((pts[0][1] + pts[1][1]) / 2)}`;
  for (let i = 1; i <= n; i++) {
    const p = pts[i % n], q = pts[(i + 1) % n];
    d += `Q${r1(p[0])} ${r1(p[1])} ${r1((p[0] + q[0]) / 2)} ${r1((p[1] + q[1]) / 2)}`;
  }
  return `${d}Z`;
}

/** Vinoneliö neljänä erillisenä, hieman yli jatkuvana vetona. */
function inkDiamond(x: number, y: number, rw: number, rh: number, width: number): string {
  const top: Pt = [x, y - rh], right: Pt = [x + rw, y], bottom: Pt = [x, y + rh], left: Pt = [x - rw, y];
  const side = (p: Pt, q: Pt, over: number, bow: number): string => {
    const dx = q[0] - p[0], dy = q[1] - p[1];
    const a: Pt = [p[0] - dx * over, p[1] - dy * over], b: Pt = [q[0] + dx * over, q[1] + dy * over];
    const c: Pt = [(a[0] + b[0]) / 2 - dy * bow, (a[1] + b[1]) / 2 + dx * bow];
    return taperedStroke(a, c, b, width, 8);
  };
  return side(left, top, 0.12, 0.05) + side(top, right, 0.06, -0.04) + side(right, bottom, 0.14, 0.06) + side(bottom, left, 0.08, -0.03);
}

/** Alkuruudun kruunu ja sen sivuille vedetyt viivat musteella (viewBox 220 × 32). */
export function inkCrestSvg(): string {
  const s = (a: Pt, c: Pt, b: Pt, w: number): string => taperedStroke(a, c, b, w);
  const lines =
    s([6, 19.6], [40, 18.1], [74, 19.2], 1.7) +
    s([146, 19.1], [181, 20.2], [214, 18.7], 1.7);
  const diamonds = inkDiamond(80.5, 19.2, 4, 3.6, 1.5) + inkDiamond(139.5, 19, 4, 3.6, 1.5);
  // Kruunu: kaksi vannetta ja viisi sakarain vetoa, jotka eivät aivan osu yhteen.
  const crown =
    s([93.4, 28.2], [110, 27.4], [127, 28.4], 2.1) +
    s([94.6, 24.4], [110.5, 24.9], [125.6, 24], 1.5) +
    s([96.2, 24.6], [94.4, 18], [93.2, 11.4], 1.9) +
    s([93.6, 11.2], [97.8, 14.4], [102.4, 18.2], 1.7) +
    s([102.2, 18.4], [106, 12], [110.2, 6.4], 1.9) +
    s([109.8, 6.2], [113.8, 12.4], [117.8, 18.4], 1.7) +
    s([117.6, 18.6], [122, 14.6], [126.6, 11], 1.9) +
    s([126.8, 11.4], [125.4, 18], [124.4, 24.4], 1.8);
  const blots =
    inkBlot(93, 8.6, 1.7, 3) + inkBlot(110.2, 3.6, 2.1, 5) + inkBlot(127, 8.4, 1.7, 7) +
    inkBlot(102.5, 26.4, 0.75, 9) + inkBlot(110.3, 26.3, 0.9, 11) + inkBlot(118.2, 26.5, 0.75, 13);
  return '<svg viewBox="0 0 220 32" width="220" height="32" class="muste-piirros">' +
    `<path d="${lines}" fill="currentColor" opacity=".72"/>` +
    `<path d="${diamonds}" fill="currentColor" opacity=".8"/>` +
    `<path d="${crown}${blots}" fill="currentColor"/>` +
    '</svg>';
}

/** Alkuruudun erotin: kaksi ohenevaa vetoa ja niiden välissä piirretty vinoneliö (viewBox 220 × 14). */
export function inkRuleSvg(): string {
  const lines =
    taperedStroke([5, 7.6], [52, 6.2], [99, 7.1], 1.5) +
    taperedStroke([121, 7], [170, 7.9], [215, 6.6], 1.5);
  return '<svg viewBox="0 0 220 14" width="220" height="14" class="muste-piirros">' +
    `<path d="${lines}" fill="currentColor" opacity=".62"/>` +
    `<path d="${inkDiamond(110, 7, 4.4, 4.4, 1.6)}${inkBlot(110, 7, 1.1, 17)}" fill="currentColor" opacity=".85"/>` +
    '</svg>';
}

/** Valinnat (valitsinryhmät ja puolikortit): valittu ympyröidään musteella, ja ryhmän vaihtoehdot saavat yhteisen laatikon. */
const CHOICE_BUTTON = '.ryhma > button, button.valinta, button.puoli';
/** Napit, joilla on jo oma pergamentti- tai mustepiirroksensa. */
const OWN_LOOK = '.mustenappi, .valintamuste, .valikko-nappi, .tausta-nappi';

let inkSeed = 101;

function inkMenu(root: HTMLElement): void {
  const found = root instanceof HTMLButtonElement ? [root] : [...root.querySelectorAll<HTMLButtonElement>('button')];
  for (const b of found) {
    if (b.matches(OWN_LOOK)) continue;
    if (b.matches(CHOICE_BUTTON)) {
      const group = b.parentElement, boxed = !!group?.classList.contains('ryhma');
      if (group && boxed && !group.classList.contains('valintalaatikko')) {
        group.classList.add('valintalaatikko');
        inkBox(group, inkSeed++);
      }
      b.classList.add('valintamuste');
      inkOval(b, inkSeed++, b.classList.contains('puoli') ? 5 : 2.6);
    } else {
      b.classList.add('mustenappi');
      inkBox(b, inkSeed++);
    }
  }
}

/**
 * Ottelun ulkopuolinen valikko (alkuvalikon ikkunat, tauko, verkkoaula, loppuruutu) pergamenttityyliin:
 * tavalliset ja päänapit saavat musteella piirretyn laatikon, valinnat ympyröidään. Myös myöhemmin lisätyt
 * napit (esim. huoneen pelaajarivit, uudelleen rakennettu sisältö) piirretään.
 */
export function inkPlainButtons(root: HTMLElement): void {
  ensureInkFilters();
  root.classList.add('mustevalikko');
  inkMenu(root);
  if (typeof MutationObserver === 'undefined') return;
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement) inkMenu(n);
  }).observe(root, { childList: true, subtree: true });
}

/** Ottelussa jätetään piirtämättä napit, joilla on oma ulkonäkönsä: loki, lajien nimet, piilota-UI ja kyltit. */
const MATCH_SKIP = '.valintamuste, .valikko-nappi, .tausta-nappi, .piilota-ui-nappi, .laji, .loki button, .kyltit button';
const matchSeeds = new WeakMap<HTMLElement, number>();

/** Yksi ottelun nappi: mustelaatikko. Painettua nappia ei ympyröidä, vaan sen laatikko ja teksti ovat punaista mustetta. */
function inkMatchButton(b: HTMLButtonElement): void {
  if (b.matches(MATCH_SKIP) || (b.classList.contains('mustenappi') && !b.classList.contains('pelimuste'))) return;
  let seed = matchSeeds.get(b);
  if (seed === undefined) {
    seed = inkSeed;
    inkSeed++;
    matchSeeds.set(b, seed);
    b.classList.add('mustenappi', 'pelimuste');
  }
  // Jos napin sisältö on rakennettu uudelleen, puuttuvat piirrokset lisätään takaisin.
  if (!b.querySelector(':scope > .mustelaatikko')) inkBox(b, seed);
}

function inkMatch(root: HTMLElement): void {
  if (root instanceof HTMLButtonElement) inkMatchButton(root);
  else for (const b of root.querySelectorAll<HTMLButtonElement>('button')) inkMatchButton(b);
}

/**
 * Ottelun käyttöliittymä (joukko- ja rakennuspaneeli, yläpalkki, ryhmäpalkki) samaan pergamenttityyliin kuin valikot:
 * napit saavat musteella piirretyn laatikon, ja painetun napin laatikko on punaista mustetta. Myöhemmin lisätyt napit
 * (uudelleen rakennettu paneeli, ryhmät, jono, loitsut) piirretään myös.
 */
export function inkMatchButtons(root: HTMLElement): void {
  ensureInkFilters();
  root.classList.add('mustepeli');
  inkMatch(root);
  if (typeof MutationObserver === 'undefined') return;
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) if (n instanceof HTMLElement) inkMatch(n);
      if (r.target instanceof HTMLButtonElement && r.removedNodes.length) inkMatchButton(r.target);
    }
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
    // Vesivärin repaleinen reuna palkkien täytöille
    '<filter id="vesivari" x="-10%" y="-40%" width="120%" height="180%">' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.45" numOctaves="2" seed="13" result="k"/>' +
    '<feDisplacementMap in="SourceGraphic" in2="k" scale="1.8" xChannelSelector="R" yChannelSelector="G"/>' +
    '</filter>' +
    '<filter id="muste-veto" x="-10%" y="-30%" width="120%" height="160%">' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="1" seed="5" result="k"/>' +
    '<feDisplacementMap in="SourceGraphic" in2="k" scale="1.4" xChannelSelector="R" yChannelSelector="G"/>' +
    '</filter>' +
    '</svg>';
  const svg = holder.firstElementChild;
  if (svg) document.body.append(svg);
}
