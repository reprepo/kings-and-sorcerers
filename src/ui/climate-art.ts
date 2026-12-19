// Yläpalkin vuodenajat, sää ja aurinko–kuu-pallo käsin piirrettynä: seepiamusteen vedot ja haalea vesiväri.
import type { Season } from '../sim/types';
import { inkStroke, washPath, type Pt } from './ink';

const SEPIA = '#3a2717';

/** Vetojen paksuus ja siemen; kaikki vedot samalla musteella yhtenä polkuna. */
const ink = (strokes: readonly string[], color = SEPIA, opacity = 1): string =>
  `<path d="${strokes.join('')}" fill="${color}"${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`;

/** Sivelty väri: pigmentti kerääntyy reunalle tummemmaksi. */
const wash = (pts: readonly Pt[], color: string, seed: number, wob = 0.7, opacity = 0.85): string =>
  `<path d="${washPath(pts, seed, wob)}" fill="${color}" fill-opacity="${opacity}" stroke="${color}" stroke-width="1.1" stroke-opacity=".55"/>`;

const ring = (cx: number, cy: number, r: number, n = 10, from = -2.2): Pt[] =>
  Array.from({ length: n }, (_, i): Pt => {
    const a = from + (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });

/** Ympyrä yhdellä vedolla, joka jatkuu alkunsa yli ja hieman sivuun. */
export function inkRing(cx: number, cy: number, r: number, width: number, seed: number, wob = 0.35): string {
  const p = ring(cx, cy, r, 12, -2.4 + (seed % 5) * 0.3);
  const over = ring(cx, cy, r * 0.965, 12, -2.4 + (seed % 5) * 0.3).slice(0, 2);
  return inkStroke([...p, ...over], width, seed, wob);
}

/** Auringon säteet: pitkiä ja lyhyitä vetoja vuorotellen, ei aivan tasavälein. */
function rays(cx: number, cy: number, r0: number, long: number, short: number, width: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - 1.5 + (i % 3 - 1) * 0.06, len = i % 2 ? short : long, b = a + (i % 2 ? 0.05 : -0.04);
    const r = r0 + (i % 3) * 0.04 * r0;
    return inkStroke([
      [cx + Math.cos(a) * r, cy + Math.sin(a) * r],
      [cx + Math.cos(b) * (r + len * 0.55), cy + Math.sin(b) * (r + len * 0.55)],
      [cx + Math.cos(a) * (r + len), cy + Math.sin(a) * (r + len)],
    ], width, 40 + i, 0.2);
  });
}

// Vuodenajat ruudukossa 40 × 40
const MAPLE: readonly Pt[] = [
  [20, 3], [23, 9.5], [28, 7.5], [27.5, 13.5], [36, 12.5], [33, 18], [36.5, 21.5], [29, 24.5], [29.5, 28.5], [21.5, 27.5],
  [18.5, 27.5], [10.5, 28.5], [11, 24.5], [3.5, 21.5], [7, 18], [4, 12.5], [12.5, 13.5], [12, 7.5], [17, 9.5],
];

/** Teräväkulmainen ääriviiva: jokainen sivu on oma vetonsa, jotta kärjet pysyvät terävinä. */
const edges = (pts: readonly Pt[], width: number, seed: number): string[] =>
  pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    const dx = (q[0] - p[0]) * 0.06, dy = (q[1] - p[1]) * 0.06;
    return inkStroke([[p[0] - dx, p[1] - dy], [(p[0] + q[0]) / 2 + dy * 1.2, (p[1] + q[1]) / 2 - dx * 1.2], [q[0] + dx, q[1] + dy]], width, seed + i, 0.15);
  });
const flat = (pts: readonly Pt[], color: string, opacity = 0.85, dx = 0, dy = 0): string =>
  `<path d="M${pts.map((p) => `${p[0] + dx} ${p[1] + dy}`).join('L')}Z" fill="${color}" fill-opacity="${opacity}" stroke="${color}" stroke-width="1" stroke-opacity=".5" stroke-linejoin="round"/>`;

/** Lumihiutale: kolme akselia ja väkäset haarojen päissä. */
function flake(cx: number, cy: number, r: number, width: number, seed: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2 + 0.05;
    const at = (d: number, b = a): Pt => [cx + Math.cos(b) * d, cy + Math.sin(b) * d];
    out.push(inkStroke([at(-r * 0.12), at(r * 0.5), at(r * (i % 2 ? 0.95 : 1.02))], width, seed + i, 0.2));
    const m = at(r * 0.52);
    for (const s of [-1, 1]) {
      const b = a + s * 0.95;
      out.push(inkStroke([m, [m[0] + Math.cos(b) * r * 0.2, m[1] + Math.sin(b) * r * 0.2], [m[0] + Math.cos(b) * r * 0.38, m[1] + Math.sin(b) * r * 0.38]], width * 0.8, seed + 10 + i * 2 + s, 0.15));
    }
  }
  return out;
}

const LEAF_L: readonly Pt[] = [[20, 29], [13, 28.5], [6.5, 23], [4.5, 15.5], [12, 17], [17.5, 22]];
const LEAF_R: readonly Pt[] = [[20, 24], [26, 22.5], [32.5, 17], [35.5, 8.5], [27.5, 10.5], [22, 16]];

const SEASON_ART: Record<Season, () => string> = {
  // Kesä: aurinko, okraa levitetty hieman viivan ohi
  summer: () =>
    wash(ring(20.8, 20.7, 8.3), '#dca136', 3) +
    wash([[17, 25], [22, 27], [27, 23], [26, 27], [21, 29]], '#b9722a', 4, 0.5, 0.35) +
    ink([inkRing(20, 20, 8, 2.3, 7), ...rays(20, 20, 11.2, 7, 4.5, 2.2, 11), inkStroke([[23.5, 24.5], [25.2, 22.5], [25.8, 20]], 1.2, 8)]),
  // Syksy: vaahteranlehti ruskan väreissä
  autumn: () =>
    flat(MAPLE, '#c9672f', 0.88, 0.5, 0.5) +
    wash([[21, 12], [27, 15], [32, 17], [28, 22], [22, 25]], '#e0a13c', 6, 0.8, 0.5) +
    ink([
      ...edges(MAPLE, 1.7, 21),
      inkStroke([[20.2, 9], [19.8, 20], [20.3, 29], [22.5, 37.5]], 2.1, 11),
      inkStroke([[20, 23], [25, 18.5], [30, 16.5]], 1.3, 12), inkStroke([[20, 23], [15, 18.5], [10, 16.5]], 1.3, 13),
    ]),
  // Talvi: lumihiutale sinertävän laveerauksen päällä
  winter: () =>
    wash([[10, 8], [22, 4], [33, 10], [35, 22], [28, 34], [15, 35], [5, 25]], '#8fb3cc', 9, 1.4, 0.6) +
    ink(flake(20, 20, 17, 2.2, 31)),
  // Kevät: verso, kaksi lehteä ja nuppu
  spring: () =>
    wash(LEAF_L, '#7f9c48', 14) + wash(LEAF_R, '#93ad52', 15) +
    wash(ring(19, 7.5, 4.6, 7), '#d58d92', 16, 0.8) +
    ink([
      inkStroke([[21, 38], [19.6, 30], [20.4, 22], [19, 12]], 2.3, 17),
      inkStroke([...LEAF_L, LEAF_L[0]!], 1.7, 18), inkStroke([...LEAF_R, LEAF_R[0]!], 1.7, 19),
      inkStroke([[18.5, 27.5], [13, 23], [8, 18.5]], 1.1, 20), inkStroke([[21.5, 22.5], [27, 17.5], [32, 12.5]], 1.1, 22),
      inkStroke([[19, 12], [14.5, 9], [15.5, 4.5], [19, 2.8], [23, 5], [23, 9.5], [19, 12]], 1.7, 23),
      inkStroke([[19, 11], [18.2, 7.5], [19.5, 4.8]], 1.1, 24),
    ]),
};

export function seasonArt(season: Season, size = 22): string {
  return `<svg viewBox="0 0 40 40" width="${size}" height="${size}">${SEASON_ART[season]()}</svg>`;
}

const badge = (body: string): string => `<svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true">${body}</svg>`;

const CLOUD: readonly Pt[] = [[6, 18], [3.5, 14], [6, 9.5], [10.5, 9], [14, 4.5], [20, 4], [23.5, 8.5], [28, 10], [29, 15], [25.5, 18.5], [16, 18.5]];
/** Sade ja sumu: pilvi ja kolme vinoa pisaraa */
export const RAIN_ART = badge(
  wash(CLOUD.map(([x, y]): Pt => [x + 0.6, y + 0.5]), '#7f9bb0', 51) +
  ink([
    inkStroke([...CLOUD, CLOUD[0]!, CLOUD[1]!], 2, 52),
    inkStroke([[11, 10], [13, 12], [16, 12]], 1.2, 53),
    inkStroke([[9.5, 22], [8, 25], [7, 28]], 2.2, 54), inkStroke([[16.5, 22], [15, 26], [13.5, 30]], 2.2, 55), inkStroke([[23.5, 22], [22, 25], [21, 28]], 2.2, 56),
  ]));
export const SNOW_ART = badge(
  wash([[8, 6], [20, 4], [28, 12], [26, 25], [14, 28], [4, 19]], '#8fb3cc', 57, 1.2, 0.6) + ink(flake(16, 16, 13.5, 2.2, 58)));
/** Jään sulaminen: käsin vedetty varoituskolmio */
const SIGN: readonly Pt[] = [[16, 3], [30, 27.5], [2, 28]];
export const THAW_ART = badge(
  flat(SIGN, '#e0ac45', 1) +
  ink([...edges(SIGN, 2.4, 61), inkStroke([[16, 10.5], [16.4, 15], [15.9, 20.5]], 3.6, 64, 0.1), washPath(ring(16, 24.3, 1.7, 6), 65, 0.2)]));

// Aurinko–kuu-pallo ruudukossa 64 × 64
export const ORB_R = 23;
export const TRACK_R = 27.2;

const STAR_AT: readonly (readonly [x: number, y: number, r: number, delay: number])[] = [
  [18, 22, 1.7, 0], [24.5, 15, 2.2, 0.6], [35, 13, 1.6, 1.2], [43.5, 18.5, 2.1, 0.3], [48, 28, 1.6, 1.7], [15.5, 31.5, 1.5, 1], [31, 23.5, 1.7, 2.1],
];
/** Tähdet: pieniä ristikkäisiä siveltimenvetoja vaalealla värillä */
export const STARS_ART = STAR_AT.map(([x, y, r, d], i) =>
  `<path class="tahti" style="animation-delay:${d}s" fill="#f6ecd0" d="${
    inkStroke([[x, y - r], [x + 0.1, y], [x, y + r]], 1.1, 70 + i, 0.05)}${inkStroke([[x - r, y], [x, y - 0.1], [x + r, y]], 1.1, 80 + i, 0.05)}"/>`).join('');

export const SUN_ART =
  wash(ring(0.4, 0.4, 5.2, 9), '#e3aa3c', 91, 0.5, 0.95) +
  ink([inkRing(0, 0, 5, 1.5, 92, 0.25), ...rays(0, 0, 6.8, 3.8, 2.6, 1.4, 10)]);

const MOON: readonly Pt[] = [[2.2, -6], [-3, -5], [-5.8, -0.5], [-4.2, 4.4], [0.5, 6.2], [5, 3.6], [0.6, 2.8], [-1.2, -1.2]];
export const MOON_ART =
  wash(MOON, '#f1e6c6', 93, 0.2, 1) +
  ink([inkStroke([...MOON, MOON[0]!, MOON[1]!], 1.2, 94, 0.15), inkStroke([[-3.6, 1.5], [-2.8, 3], [-1.2, 4]], 0.8, 95, 0.1)]);

const FAR: readonly Pt[] = [[7, 44], [14, 40], [21, 38.5], [28, 41], [35, 42], [43, 39], [50, 38.5], [58, 43]];
const NEAR: readonly Pt[] = [[7, 48], [15, 45.5], [24, 45], [32, 47.5], [40, 48.5], [49, 46], [58, 46.5]];
const area = (top: readonly Pt[], seed: number): string => washPath([...top, [58, 60], [7, 60]], seed, 0.3);
export const HILL_FAR_PATH = area(FAR, 96);
export const HILL_NEAR_PATH = area(NEAR, 97);
/** Kumpareiden ääriviivat, ruohonvedot ja kaksi kuusta */
export const HILLS_INK = ink([
  inkStroke(FAR, 1.1, 98), inkStroke(NEAR, 1.5, 99),
  ...([[15, 49.5], [22, 49], [27, 51.5], [38, 52], [45, 50]] as const).map(([x, y], i) => inkStroke([[x, y], [x + 1.5, y + 0.8], [x + 3.4, y + 0.6]], 0.9, 100 + i, 0.1)),
  inkStroke([[42.5, 45.8], [42.4, 42], [42.6, 36.5]], 1, 106, 0.1),
  ...[38.6, 41, 43.4].flatMap((y, i) => [
    inkStroke([[42.5, y - 1.5], [41.5 - i * 0.3, y], [40.5 - i * 0.5, y + 0.6]], 1.1, 107 + i, 0.1),
    inkStroke([[42.5, y - 1.5], [43.5 + i * 0.3, y], [44.5 + i * 0.5, y + 0.6]], 1.1, 111 + i, 0.1),
  ]),
]);
/** Siveltimen jäljet taivaalla: vaaleampia ja tummempia vetoja */
export const SKY_STROKES =
  ink([inkStroke([[10, 20], [24, 16.5], [40, 18.5]], 3, 121), inkStroke([[26, 29], [40, 26.5], [55, 28.5]], 3.4, 122), inkStroke([[9, 34], [20, 32.5], [31, 34.5]], 2.6, 123)], '#fff4d8', 0.2) +
  ink([inkStroke([[20, 11.5], [34, 9.5], [46, 13]], 3.4, 124), inkStroke([[12, 26], [22, 24.5], [34, 25.5]], 2, 125)], '#2b2438', 0.1);
export const SKY_EDGE = `<path d="${washPath(ring(32, 32, ORB_R, 12), 126, 0.3)}" fill="none" stroke="#3a2717" stroke-width="3" opacity=".16"/>`;
export const SKY_SHAPE = washPath(ring(32, 32, ORB_R, 12), 126, 0.3);

/** Pallon kehä: yksi painokas veto taivaan ympäri ja ohut ulkoviiva etenemisradalle. */
export const ORB_RINGS = ink([inkRing(32, 32, ORB_R + 0.3, 2.1, 131, 0.3)]) + ink([inkRing(32, 32, 30.8, 1.1, 133, 0.35)], SEPIA, 0.75);

/** Etenemisrata: huojuva kehä, jota pitkin väri sivellään. */
export const TRACK_PATH = ((): string => {
  const p = ring(32, 32, TRACK_R, 48, -Math.PI / 2);
  return `M${[...p, p[0]!].map(([x, y], i) => `${(x + Math.sin(i * 1.9) * 0.25).toFixed(2)} ${(y + Math.cos(i * 2.3) * 0.25).toFixed(2)}`).join('L')}`;
})();

/** Kahdeksan jakoviivaa radan poikki. */
export function tickPath(i: number, count: number): string {
  const a = -Math.PI / 2 + (i / count) * Math.PI * 2 + (i % 2 ? 0.02 : -0.015);
  const at = (r: number): Pt => [32 + Math.cos(a) * r, 32 + Math.sin(a) * r];
  return inkStroke([at(ORB_R + 1), at(TRACK_R), at(i % 2 ? 30.5 : 31.6)], i % 2 ? 1.3 : 1.9, 140 + i, 0.1);
}
