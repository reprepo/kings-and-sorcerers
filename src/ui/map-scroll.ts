// Alkuvalikon napit karttarullina: kummassakin päässä kääritty rulla ja välissä pala karttaa
// (korkeuskäyrät, rannikko ja meri, reitti, ruudukko ja kulunut pergamentti). Jokainen nappi saa oman palansa siemenestä.

const W = 320, H = 50; // arkin viewBox; venyy napin kokoon, rullat eivät veny
let uid = 0;

/** Pieni toistettava satunnaislukujono, jotta sama nappi näyttää aina samalta. */
function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const f = (n: number): string => n.toFixed(1);

/** Pehmeä polku pisteiden kautta (Catmull–Rom Bézier-käyriksi). closed = suljettu silmukka. */
function smooth(pts: readonly (readonly [number, number])[], closed: boolean): string {
  const n = pts.length;
  const at = (i: number): readonly [number, number] => (closed ? pts[(i + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!);
  let d = `M${f(pts[0]![0])},${f(pts[0]![1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f(c1[0]!)},${f(c1[1]!)} ${f(c2[0]!)},${f(c2[1]!)} ${f(p2[0])},${f(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** Arkin ääriviiva: ylä- ja alareuna aaltoilevat hieman kuin tuulessa. */
function sheetPath(r: () => number): string {
  const wave = (y: number, amp: number): [number, number][] =>
    Array.from({ length: 6 }, (_, i) => [i * (W / 5), y + (r() - 0.5) * amp] as [number, number]);
  const top = wave(3.5, 4), bottom = wave(H - 3.5, 4).reverse();
  return `${smooth(top, false)}L${f(bottom[0]![0])},${f(bottom[0]![1])}${smooth(bottom, false).replace(/^M[^C]*/, '')}Z`;
}

function mapTexture(r: () => number, id: string): string {
  const parts: string[] = [];
  // Ruudukko
  const grid: string[] = [];
  for (let x = 32; x < W; x += 32) grid.push(`M${x},0V${H}`);
  for (let y = 12.5; y < H; y += 12.5) grid.push(`M0,${y}H${W}`);
  parts.push(`<path d="${grid.join('')}" stroke="#6b4a26" stroke-width=".5" opacity=".16" vector-effect="non-scaling-stroke"/>`);

  // Rannikko ja meri toisella laidalla
  const seaRight = r() < 0.5;
  const coastX = seaRight ? W * (0.76 + r() * 0.08) : W * (0.16 + r() * 0.08);
  const coast: [number, number][] = Array.from({ length: 6 }, (_, i) => [coastX + (r() - 0.5) * 26, -4 + i * ((H + 8) / 5)]);
  const edge = seaRight ? W + 4 : -4;
  const coastD = smooth(coast, false);
  parts.push(`<path d="${coastD}L${edge},${H + 4}L${edge},-4Z" fill="#7fa3a5" opacity=".3"/>`);
  const shift = seaRight ? 1 : -1;
  for (const k of [6, 12]) {
    const off = coast.map(([x, y]) => [x + shift * k, y] as [number, number]);
    parts.push(`<path d="${smooth(off, false)}" fill="none" stroke="#3f6a70" stroke-width=".8" stroke-dasharray="3 3" opacity="${k === 6 ? 0.4 : 0.25}" vector-effect="non-scaling-stroke"/>`);
  }
  parts.push(`<path d="${coastD}" fill="none" stroke="#5a4127" stroke-width="1.1" opacity=".55" vector-effect="non-scaling-stroke"/>`);

  // Korkeuskäyrät maalla: sisäkkäiset, saman muotoiset silmukat
  const hillX = seaRight ? coastX * (0.12 + r() * 0.2) : W - (W - coastX) * (0.12 + r() * 0.2);
  const hillY = H * (0.35 + r() * 0.3);
  const bumps = Array.from({ length: 9 }, () => 0.75 + r() * 0.5);
  for (let ring = 1; ring <= 4; ring++) {
    const rx = 11 * ring, ry = 6.5 * ring;
    const pts = bumps.map((b, i) => {
      const a = (i / bumps.length) * Math.PI * 2;
      return [hillX + Math.cos(a) * rx * b, hillY + Math.sin(a) * ry * b] as [number, number];
    });
    parts.push(`<path d="${smooth(pts, true)}" fill="none" stroke="#8a6234" stroke-width="${ring === 1 ? 1 : 0.7}" opacity="${0.42 - ring * 0.05}" vector-effect="non-scaling-stroke"/>`);
  }

  // Katkoviivareitti ja määränpään rasti
  const route: [number, number][] = [];
  const startX = seaRight ? 10 : W - 10, endX = seaRight ? coastX - 24 : coastX + 24; // rasti rannalle, pois tekstin alta
  for (let i = 0; i <= 4; i++) route.push([startX + (endX - startX) * (i / 4), H * (0.25 + r() * 0.5)]);
  parts.push(`<path d="${smooth(route, false)}" fill="none" stroke="#8c2f22" stroke-width="1.1" stroke-dasharray="4 3" opacity=".45" vector-effect="non-scaling-stroke"/>`);
  const [ex, ey] = route[route.length - 1]!;
  parts.push(`<path d="M${f(ex - 3)},${f(ey - 3)}l6,6M${f(ex + 3)},${f(ey - 3)}l-6,6" stroke="#8c2f22" stroke-width="1.4" opacity=".55" vector-effect="non-scaling-stroke"/>`);

  // Kuluneen pergamentin tahrat
  for (let i = 0; i < 3; i++) {
    parts.push(`<ellipse cx="${f(r() * W)}" cy="${f(r() * H)}" rx="${f(14 + r() * 26)}" ry="${f(6 + r() * 10)}" fill="url(#${id}-tahra)"/>`);
  }
  return parts.join('');
}

function svg(cls: string, viewBox: string, inner: string): HTMLElement {
  const el = document.createElement('span');
  el.className = cls;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="${viewBox}" preserveAspectRatio="none" width="100%" height="100%">${inner}</svg>`;
  return el;
}

/** Rulla: pystysuora lieriö, jonka yläpäässä näkyy kääritty paperi. main = Pelaa-napin punainen rulla. */
function roll(id: string, main: boolean, side: 'vasen' | 'oikea'): HTMLElement {
  const [dark, mid, light] = main ? ['#5e1a11', '#9b3426', '#d77a5c'] : ['#6e5232', '#c9ae7c', '#f7ecd2'];
  const g = `${id}-${side}`;
  return svg(`kartta-rulla ${side}`, '0 0 20 60',
    `<defs><linearGradient id="${g}" x1="0" x2="1"><stop offset="0" stop-color="${dark}"/><stop offset=".35" stop-color="${light}"/><stop offset=".7" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>` +
    `<path d="M3,5v50a7,3 0 0 0 14,0V5z" fill="url(#${g})" stroke="#2b1d11" stroke-width="1.2" vector-effect="non-scaling-stroke"/>` +
    `<ellipse cx="10" cy="5" rx="7" ry="3" fill="${light}" stroke="#2b1d11" stroke-width="1.2" vector-effect="non-scaling-stroke"/>` +
    `<ellipse cx="10" cy="5" rx="4.2" ry="1.7" fill="none" stroke="${dark}" stroke-width=".8" vector-effect="non-scaling-stroke"/>` +
    `<ellipse cx="10" cy="5" rx="1.6" ry=".7" fill="${dark}"/>` +
    (main ? `<path d="M3,30h14" stroke="#e2ad2b" stroke-width="3"/><path d="M3,30h14" stroke="#7a5510" stroke-width=".6" vector-effect="non-scaling-stroke"/>` : ''));
}

/** Napin taustaosat: arkki ja kaksi rullaa. Teksti (.nimi) jää niiden päälle. */
export function mapScrollArt(seed: number, main = false): HTMLElement[] {
  const r = rng(seed + 1), id = `kartta-${++uid}`;
  const outline = sheetPath(r);
  const [top, bottom] = main ? ['#fbefcf', '#e7cf98'] : ['#f6ebcf', '#e2cfa2'];
  const sheet = svg('kartta-arkki', `0 0 ${W} ${H}`,
    `<defs>` +
    `<linearGradient id="${id}-pohja" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>` +
    `<radialGradient id="${id}-tahra"><stop offset="0" stop-color="#9a6a32" stop-opacity=".2"/><stop offset="1" stop-color="#9a6a32" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="${id}-rajaus"><path d="${outline}"/></clipPath>` +
    `</defs>` +
    `<path d="${outline}" fill="url(#${id}-pohja)"/>` +
    `<g clip-path="url(#${id}-rajaus)">${mapTexture(r, id)}` +
    `<path d="${outline}" fill="none" stroke="#7a5530" stroke-width="7" opacity=".22" vector-effect="non-scaling-stroke"/></g>` +
    `<path d="${outline}" fill="none" stroke="#2b1d11" stroke-width="1.4" vector-effect="non-scaling-stroke"/>`);
  return [sheet, roll(id, main, 'vasen'), roll(id, main, 'oikea')];
}
