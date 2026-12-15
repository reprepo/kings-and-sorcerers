// Taistelujoukkojen piirrokset. Brute ja Noble käyttävät samoja osia eri varusteilla. Vain art.ts käyttää näitä.
import type { Faction } from '../sim/types';
import { body, haloed, head, horse, PALS, type Pal, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';

/** Joukon värit ja varusteet. steel on factionin oma metalli. */
export interface Kit extends Pal { brute: boolean; look: 'live' | 'map'; fur: string; furDark: string; horn: string; trim: string; leather: string; shine: string }

const FUR: Record<UnitLook, Pick<Kit, 'fur' | 'furDark' | 'horn' | 'leather'>> = {
  own: { fur: '#94714c', furDark: '#664a30', horn: '#f3e8cb', leather: '#7a5233' },
  enemy: { fur: '#6d5646', furDark: '#463528', horn: '#eadcbc', leather: '#5f4029' },
  ghost: { fur: '#d2bc8d', furDark: '#b39c6b', horn: '#f1e5c4', leather: '#c8b285' },
  mark: { fur: '#e3b699', furDark: '#cf8f7a', horn: '#f5e6c8', leather: '#dba489' },
};
export function kit(look: UnitLook, faction: Faction): Kit {
  const k = PALS[look], brute = faction === 'brute', live = look === 'own' || look === 'enemy';
  return {
    ...k, ...FUR[look], brute, look: live ? 'live' : 'map', trim: brute ? FUR[look].leather : k.gold, shine: live ? '#ffffff' : k.paper,
    steel: !live ? k.steel : brute ? '#8d9396' : look === 'own' ? '#e2e9ed' : '#cfcbc8',
  };
}

// ---- Yhteiset osat ----

export const arm = (p: Pen, k: Kit, pts: Pt[], w = 9, color = k.main): void => { p.line(pts, w, k.ink); p.line(pts, w - 4, color); };
export const hand = (p: Pen, k: Kit, x: number, y: number, r = 5.4): void => p.oval(x, y, r, r, k.skin, 2.5);
export const rod = (p: Pen, k: Kit, a: Pt, b: Pt, w = 3.4, color = k.wood): void => { p.line([a, b], w + 4.2, k.ink, 0); p.line([a, b], w, color, 0); };

/** Turkisreuna: sahalaitainen kaistale hartioilla. */
export function fur(p: Pen, k: Kit, x: number, y: number, w: number, h: number): void {
  const pts: Pt[] = [[x - w, y]], n = 7;
  pts.push([x - w * 0.55, y - h * 0.6], [x, y - h * 0.75], [x + w * 0.55, y - h * 0.6], [x + w, y]);
  for (let i = 0; i <= n * 2; i++) pts.push([x + w - (i / (n * 2)) * 2 * w, y + (i % 2 ? h * 0.95 : h * 0.4)]);
  p.shape(pts, k.fur, 3, k.ink, 0.15);
  for (let i = 0; i < 6; i++) { const X = x - w * 0.75 + i * w * 0.3; p.line([[X, y - h * 0.25], [X + 2, y + h * 0.3]], 2, k.furDark); }
}
/** Sarvi kohdasta (x, y), dir = suunta. */
export function horn(p: Pen, k: Kit, x: number, y: number, dir: 1 | -1, s = 1): void {
  p.shape([[x, y + 5 * s], [x + dir * 10 * s, y + 2 * s], [x + dir * 18 * s, y - 8 * s], [x + dir * 17 * s, y - 21 * s], [x + dir * 10 * s, y - 11 * s], [x, y - 6 * s]], k.horn, 2.8, k.ink, 0.6);
}
/** Kaareva höyhentöyhtö, joka hulmuaa taakse (vasemmalle). */
function plume(p: Pen, k: Kit, x: number, y: number, s: number, color: string): void {
  p.shape([[x, y], [x + 4 * s, y - 16 * s], [x - 8 * s, y - 25 * s], [x - 24 * s, y - 20 * s], [x - 33 * s, y - 4 * s], [x - 23 * s, y - 9 * s], [x - 14 * s, y - 6 * s]], color, 2.8, k.ink, 0.7);
  p.line([[x - 2 * s, y - 8 * s], [x - 11 * s, y - 16 * s], [x - 23 * s, y - 13 * s]], 1.8, k.ink);
}
/** Parta letteinä. */
export function beard(p: Pen, k: Kit, x: number, y: number, s: number): void {
  p.shape([[x - 13 * s, y - 2 * s], [x, y + 3 * s], [x + 14 * s, y - 2 * s], [x + 12 * s, y + 11 * s], [x + 4 * s, y + 21 * s], [x - 8 * s, y + 13 * s]], k.mane, 2.6, k.ink, 0.5);
  p.line([[x + 1 * s, y + 6 * s], [x + 3 * s, y + 17 * s]], 1.8, k.ink);
}
/** Kiillotettu rintahaarniska tunikan päällä. */
function plate(p: Pen, k: Kit, x: number, y: number, s: number): void {
  p.within([[x - 13 * s, y - 45 * s], [x - 15 * s, y - 27 * s], [x, y - 20 * s], [x + 15 * s, y - 27 * s], [x + 13 * s, y - 45 * s]], k.steel, 2.8, () => {
    p.line([[x - 8 * s, y - 43 * s], [x - 9 * s, y - 28 * s]], 4 * s, k.shine);
  }, 0.35, k.ink);
  p.line([[x - 14 * s, y - 27 * s], [x, y - 20.5 * s], [x + 14 * s, y - 27 * s]], 3, k.gold);
}
/** Brutella leveä turkishartiainen vartalo, Noblella hoikka haarniska. */
function torso(p: Pen, k: Kit, x: number, y: number, s = 1): void {
  if (k.brute) {
    body(p, k, x, y, s * 1.08);
    p.line([[x - 12 * s, y - 42 * s], [x + 12 * s, y - 18 * s]], 6 * s, k.ink); p.line([[x - 12 * s, y - 42 * s], [x + 12 * s, y - 18 * s]], 3 * s, k.leather);
    fur(p, k, x, y - 42 * s, 22 * s, 13 * s);
  } else { body(p, k, x, y, s); plate(p, k, x, y, s); }
}
/** Factionin kypärä. (x, y) = pään keskikohta. */
function helmet(p: Pen, k: Kit, x: number, y: number, s: number, crest = false): void {
  const at = (pts: Pt[]): Pt[] => pts.map(([a, b]) => [x + a * s, y + b * s]);
  if (k.brute) {
    horn(p, k, x - 16 * s, y - 12 * s, -1, s); horn(p, k, x + 17 * s, y - 13 * s, 1, s);
    p.shape(at([[-20, -3], [-19, -16], [-11, -25], [1, -28], [13, -24], [20, -14], [20, -4], [0, -8]]), k.steel, 3.2, k.ink, 0.6);
    p.line(at([[-19, -6], [0, -11], [20, -6]]), 5.5 * s, k.ink); p.line(at([[-18, -6], [0, -11], [19, -6]]), 2.6 * s, k.leather);
    for (const d of [-11, 1, 13]) p.oval(x + d * s, y - 18 * s, 1.8 * s, 1.8 * s, k.ink);
    return;
  }
  plume(p, k, x + 1 * s, y - 25 * s, s * (crest ? 1.25 : 1), k.main);
  p.within(at([[-20, 8], [-21, -8], [-13, -23], [1, -28], [14, -23], [21, -9], [20, -3], [2, -6], [-6, 2], [-8, 12]]), k.steel, 3.2, () => {
    p.line(at([[-12, -17], [-15, -4]]), 4.5 * s, k.shine);
  }, 0.55, k.ink);
  p.line(at([[-19, -8], [2, -13], [20, -8]]), 3.4 * s, k.gold);
  p.oval(x + 1 * s, y - 27 * s, 3.6 * s, 3.6 * s, k.gold, 2.2);
}

// ---- Miekkamies ----
function swordsman(p: Pen, k: Kit): void {
  const x = 60, y = 116;
  if (k.brute) { // leveä lovettu teurasmiekka ja pyöreä puukilpi
    p.shape([[90, 72], [87, 40], [84, 18], [97, 8], [113, 16], [110, 28], [106, 31], [109, 38], [104, 72]], k.steel, 3.4, k.ink, 0.15);
    p.line([[93, 22], [95, 66]], 2, k.ink);
    p.line([[84, 73], [111, 73]], 6.5, k.ink); rod(p, k, [97, 75], [97, 90], 4, k.leather);
    torso(p, k, x, y);
    arm(p, k, [[73, 76], [86, 84], [96, 81]], 11, k.skin); hand(p, k, 97, 82, 6.2);
    head(p, k, x + 2, 55, 1.1); beard(p, k, x + 8, 64, 1); helmet(p, k, x + 2, 55, 1.02);
    p.within([[22, 88], [26, 73], [40, 66], [54, 72], [59, 88], [54, 103], [40, 109], [26, 102]], k.wood, 3.8, () => {
      p.shape([[40, 60], [66, 60], [66, 88], [40, 88]], k.main, 0, k.ink, 0); p.shape([[14, 88], [40, 88], [40, 114], [14, 114]], k.main, 0, k.ink, 0);
      p.line([[40, 64], [41, 112]], 2.4, k.ink); p.line([[20, 88], [61, 88]], 2.4, k.ink);
    }, 0.9, k.ink);
    p.oval(40.5, 88, 7, 7, k.steel, 2.8);
  } else { // kapea miekka kultaväistimin, terävä kilpi
    p.shape([[92, 70], [95, 24], [99, 8], [103, 24], [105, 70]], k.steel, 3, k.ink, 0.05); p.line([[98.5, 20], [98.5, 66]], 1.6, k.ink);
    p.line([[85, 69], [91, 72], [106, 72], [112, 69]], 7, k.ink); p.line([[86, 69], [91, 72], [106, 72], [111, 69]], 3, k.gold);
    rod(p, k, [98, 74], [98, 85], 3); p.oval(98, 88, 3.6, 3.6, k.gold, 2.2);
    torso(p, k, x, y);
    arm(p, k, [[72, 78], [86, 84], [97, 80]]); hand(p, k, 98, 80);
    head(p, k, x + 2, 56, 1.08); helmet(p, k, x + 2, 56, 1);
    p.within([[24, 70], [40, 65], [57, 70], [55, 90], [41, 110], [27, 91]], k.paper, 3.6, () => {
      p.shape([[41, 60], [60, 60], [60, 87], [41, 87]], k.main, 0, k.ink, 0); p.shape([[20, 87], [41, 87], [41, 114], [20, 114]], k.main, 0, k.ink, 0);
    }, 0.4, k.ink);
    p.shape([[28, 73], [41, 69], [53, 73], [51, 89], [41, 104], [31, 90]], null, 1.8, k.gold, 0.4);
  }
}

// ---- Keihäsmies ---- (korkea laatikko: y alkaa kohdasta -30)
function spearman(p: Pen, k: Kit): void {
  const x = 56, y = 116;
  if (k.brute) {
    rod(p, k, [97, 120], [92, -2], 4.6);
    p.shape([[84, 4], [79, -8], [86, -10], [91, -29], [99, -10], [105, -9], [101, 3]], k.steel, 3.2, k.ink, 0.1); // väkäset
    p.shape([[91, 6], [107, 9], [116, 18], [106, 19], [111, 28], [97, 25], [93, 18]], k.main, 2.8, k.ink, 0.4);
    torso(p, k, x, y);
    head(p, k, x + 3, 57, 1.08);
    // Sudenpäinen nahkalakki ja hammas
    p.shape([[35, 58], [35, 42], [33, 27], [44, 33], [57, 28], [70, 32], [80, 25], [79, 42], [80, 51], [58, 46]], k.fur, 3.2, k.ink, 0.35);
    p.line([[38, 50], [58, 45], [78, 49]], 4.6, k.furDark); for (const d of [47, 58, 69]) p.shape([[d, 47], [d + 3, 55], [d + 6, 47]], k.horn, 1.8, k.ink, 0);
    beard(p, k, x + 9, 66, 0.8);
    arm(p, k, [[68, 78], [82, 86], [94, 80]], 10.5, k.skin); hand(p, k, 95, 80, 6);
    p.oval(34, 92, 15, 18, k.fur, 3.4); p.oval(34, 92, 9, 11, k.main, 2.2); p.oval(34, 92, 3.4, 3.8, k.horn, 2);
  } else {
    rod(p, k, [96, 120], [96, -2], 3);
    p.shape([[89, 0], [84, -11], [91, -12], [96, -31], [101, -12], [108, -11], [103, 0]], k.steel, 2.8, k.ink, 0.15); p.line([[90, 2], [102, 2]], 5, k.ink); p.line([[90, 2], [102, 2]], 2.2, k.gold);
    p.shape([[97, 5], [125, 11], [114, 17], [124, 25], [97, 28]], k.main, 2.8, k.ink, 0.15); p.line([[99, 16], [113, 17]], 2.2, k.paper);
    torso(p, k, x, y);
    arm(p, k, [[68, 78], [82, 84], [94, 78]]); hand(p, k, 96, 78);
    head(p, k, x + 2, 58, 1.06);
    // Leveälierinen rautahattu
    plume(p, k, x + 1, 33, 0.8, k.main);
    p.within([[39, 47], [42, 34], [58, 28], [74, 34], [77, 46], [58, 43]], k.steel, 3, () => p.line([[46, 36], [44, 46]], 4, k.shine), 0.6, k.ink);
    p.shape([[29, 51], [42, 44], [58, 42], [76, 44], [89, 50], [74, 52], [58, 49], [42, 53]], k.steel, 3, k.ink, 0.7); p.line([[44, 43], [58, 40], [74, 43]], 2.6, k.gold);
    // Korkea soikea kilpi
    p.within([[35, 62], [49, 74], [51, 92], [35, 113], [19, 92], [21, 74]], k.main, 3.6, () => { p.line([[35, 60], [35, 116]], 7, k.paper, 0); p.line([[16, 88], [54, 88]], 7, k.paper, 0); }, 0.6, k.ink);
    p.oval(35, 88, 5.6, 5.6, k.gold, 2.4);
  }
}

// ---- Jousimies ----
function archer(p: Pen, k: Kit): void {
  const x = 56, y = 116, B = k.brute;
  p.shape([[30, 92], [22, 52], [34, 49], [42, 88]], k.leather, 3, k.ink, 0.1);
  for (const q of [22, 28, 33]) { p.line([[q + 2, 54], [q - 1, 36]], B ? 3 : 2.2, k.ink); p.oval(q - 1, 37, B ? 4 : 3, 6, B ? k.horn : k.plume, 1.8); }
  if (B) { body(p, k, x, y, 1.02); fur(p, k, x, 75, 21, 11); } else { body(p, k, x, y, 0.95); p.line([[46, 76], [66, 96]], 4.4, k.ink); p.line([[46, 76], [66, 96]], 2, k.gold); }
  head(p, k, x + 3, 58, 1.08);
  if (B) { // karhuntalja päässä: korvat ja kuono otsalla
    p.shape([[36, 80], [32, 58], [33, 42], [29, 28], [39, 29], [50, 27], [64, 28], [73, 22], [76, 34], [84, 41], [81, 49], [66, 46], [55, 51], [52, 64], [48, 80]], k.fur, 3.2, k.ink, 0.5);
    p.oval(72, 37, 2.2, 2.6, k.ink); p.oval(83, 42, 3, 2.4, k.ink); p.line([[33, 31], [37, 36]], 2.6, k.furDark);
    for (const [a, b] of [[41, 40], [46, 52], [40, 62], [56, 38]]) p.line([[a, b], [a - 3, b + 8]], 2.2, k.furDark);
    p.shape([[70, 46], [73, 53], [76, 47]], k.horn, 1.6, k.ink, 0); p.shape([[62, 47], [64, 54], [68, 47]], k.horn, 1.6, k.ink, 0);
    beard(p, k, x + 10, 67, 0.7);
    // Joukkueen väriset sulat ja huivi
    for (const [a, b] of [[-13, 3], [1, -6]]) p.shape([[45 + a * 0.2, 32], [38 + a, 14 + b], [40 + a, 2 + b], [49 + a, 8 + b], [53 + a * 0.3, 30]], k.main, 2.6, k.ink, 0.5);
    p.shape([[34, 74], [48, 80], [70, 76], [74, 84], [56, 91], [36, 86]], k.main, 2.8, k.ink, 0.5);
  } else { // huppu, kultaotsanauha ja pitkä sulka
    p.shape([[36, 74], [34, 50], [44, 34], [58, 28], [72, 32], [79, 44], [66, 42], [55, 48], [52, 62], [47, 76]], k.main, 3.2, k.ink, 0.7);
    p.shape([[44, 36], [32, 24], [22, 26], [34, 43]], k.main, 2.8, k.ink, 0.5); p.line([[53, 46], [65, 39], [78, 41]], 3, k.gold);
    p.shape([[56, 31], [50, 12], [36, 0], [30, 3], [38, 18], [48, 32]], k.plume, 2.6, k.ink, 0.6); p.line([[51, 27], [42, 12], [35, 5]], 1.6, k.ink);
  }
  // Brute: lyhyt paksu sarvijousi. Noble: hoikka pitkäjousi.
  const bow: Pt[] = B ? [[82, 46], [99, 50], [104, 64], [98, 78], [104, 92], [98, 106], [81, 109]] : [[82, 32], [99, 46], [108, 62], [111, 78], [107, 95], [98, 109], [80, 120]];
  p.line(bow, B ? 11 : 7.5, k.ink); p.line(bow, B ? 6 : 3.4, B ? k.horn : k.wood);
  if (!B) for (const q of [bow[0], bow[6]]) p.oval(q[0], q[1], 3, 3, k.gold, 2);
  p.line([bow[0], [80, 78], bow[6]], 1.8, k.ink);
  p.line([[72, 78], [118, 77]], B ? 4 : 3, k.ink); p.shape([[114, B ? 69 : 71], [126, 77], [114, B ? 85 : 83]], k.steel, 2.2, k.ink, 0);
  arm(p, k, [[66, 80], [78, 82], [102, 78]], B ? 10.5 : 8.5, B ? k.skin : k.main); hand(p, k, B ? 100 : 107, 78);
}

// ---- Ratsuväki ---- (laatikko 176 x 160, jalat kohdassa 86, 148)
function cavalry(p: Pen, k: Kit): void {
  if (k.brute) { // villisian selässä sotakirves koholla
    const leg = (x: number, d: number, lift = 0): void => { p.line([[x, 112], [x + d, 130 - lift], [x + d * 1.6, 145 - lift]], 15, k.ink); p.line([[x, 112], [x + d, 130 - lift], [x + d * 1.6, 142 - lift]], 9, k.furDark); p.oval(x + d * 1.6 + 1, 145 - lift, 6.5, 4.5, k.ink); };
    p.line([[20, 92], [8, 84], [12, 72], [4, 66]], 7, k.ink); p.line([[20, 92], [9, 84], [12, 73]], 3, k.fur);
    leg(38, -9); leg(56, -6, 3); leg(108, 8, 5); leg(94, 5);
    p.within([[16, 96], [22, 76], [44, 66], [74, 64], [102, 54], [126, 58], [144, 74], [160, 88], [170, 96], [168, 110], [150, 114], [134, 118], [112, 126], [70, 128], [34, 124], [18, 112]], k.fur, 3.8, () => {
      p.oval(70, 128, 62, 16, k.furDark);
      for (let i = 0; i < 14; i++) { const X = 26 + i * 8; p.line([[X, 92 + (i % 3) * 8], [X + 4, 102 + (i % 3) * 8]], 2.2, k.furDark); }
    }, 0.7, k.ink);
    // Harjakset, korva, silmä, kärsä ja syöksyhampaat
    p.shape([[84, 64], [88, 48], [95, 56], [101, 42], [107, 52], [115, 40], [119, 53], [129, 47], [128, 64], [112, 68]], k.furDark, 2.8, k.ink, 0.1);
    p.shape([[120, 66], [122, 50], [133, 62]], k.fur, 2.8, k.ink, 0.3);
    p.oval(143, 82, 3, 3.4, k.ink); p.line([[135, 74], [146, 77]], 3, k.ink);
    p.oval(168, 101, 6.5, 9, k.leather, 3, k.ink, -0.2); p.oval(168, 98, 1.6, 2.2, k.ink); p.oval(168, 104, 1.6, 2.2, k.ink);
    p.shape([[148, 108], [154, 94], [166, 84], [162, 98], [158, 109]], k.horn, 2.8, k.ink, 0.5); p.shape([[138, 111], [142, 99], [151, 90], [149, 103], [146, 113]], k.horn, 2.8, k.ink, 0.5);
    // Satulaloimi joukkueen väriä
    p.within([[48, 70], [92, 62], [98, 100], [88, 108], [78, 100], [68, 110], [58, 102], [48, 108]], k.main, 3.2, () => p.line([[48, 98], [72, 94], [98, 92]], 5, k.paper), 0.15, k.ink);
    // Ratsastaja
    p.save(0.9, 18, -26, () => {
      rod(p, k, [84, 96], [100, 28], 4.6);
      p.shape([[96, 46], [92, 24], [106, 18], [124, 22], [130, 40], [120, 56], [112, 46], [104, 48]], k.steel, 3.2, k.ink, 0.3); p.line([[121, 27], [125, 40], [118, 50]], 2, k.ink);
      p.line([[60, 96], [74, 110], [72, 126]], 13, k.ink); p.line([[60, 96], [74, 110], [72, 124]], 7.5, k.dark); p.oval(76, 127, 9, 5, k.mane, 2.6);
      p.shape([[46, 64], [40, 100], [60, 106], [78, 98], [74, 64]], k.main, 3.4, k.ink, 0.35); fur(p, k, 60, 70, 23, 13);
      head(p, k, 62, 46, 1.1); beard(p, k, 69, 55, 1.05); helmet(p, k, 62, 46, 1.08);
      arm(p, k, [[70, 74], [82, 80], [89, 72]], 11, k.skin); hand(p, k, 90, 72, 6);
    });
  } else { // haarniskoitu ratsu ja peitsi
    p.save(1.28, 0, -4, () => {
      horse(p, k);
      // Loimi: joukkueen väri, kultareuna ja poimut
      p.within([[24, 78], [36, 70], [60, 73], [82, 67], [92, 74], [98, 92], [92, 102], [84, 97], [75, 106], [65, 99], [54, 107], [44, 99], [34, 105], [26, 96]], k.main, 3, () => {
        for (const x of [40, 60, 80]) p.line([[x, 72], [x - 3, 104]], 2, k.dark);
        p.line([[22, 92], [34, 100], [44, 94], [54, 102], [65, 94], [75, 101], [84, 92], [94, 97], [100, 88]], 3.4, k.gold);
      }, 0.25, k.ink);
      p.shape([[92, 46], [101, 33], [110, 39], [121, 55], [114, 56], [103, 47], [98, 56]], k.steel, 2.4, k.ink, 0.3); p.oval(110, 47, 1.8, 2.2, k.ink); // otsapanssari
      p.shape([[101, 31], [97, 17], [85, 9], [92, 26]], k.main, 2.2, k.ink, 0.6);
      // Ratsastaja
      p.line([[60, 76], [69, 88], [66, 101]], 10.5, k.ink); p.line([[60, 76], [69, 88], [66, 99]], 6, k.steel); p.oval(69, 102, 7, 4, k.steel, 2.2);
      p.shape([[48, 44], [43, 76], [60, 81], [74, 75], [70, 44]], k.main, 3, k.ink, 0.4); plate(p, k, 59, 89, 0.95);
      head(p, k, 60, 32, 0.9); helmet(p, k, 60, 32, 0.86, true);
      rod(p, k, [55, 92], [109, -8], 3.2); p.shape([[103, -3], [106, -19], [115, -29], [114, -14], [113, 0]], k.steel, 2.4, k.ink, 0.1);
      p.shape([[105, 1], [126, 8], [118, 12], [125, 20], [98, 14]], k.main, 2.4, k.ink, 0.15);
      p.shape([[70, 44], [86, 52], [80, 62], [65, 54]], k.gold, 2.4, k.ink, 0.3);
      arm(p, k, [[64, 56], [68, 68], [75, 58]], 8.5, k.steel); hand(p, k, 76, 56, 4.6);
    });
  }
}

// ---- Minikomentaja (ratsastava komentaja lippuineen) ---- (laatikko 176 x 224, jalat 86, 196, dy 58)
function minicommander(p: Pen, k: Kit): void {
  if (k.brute) { // panssaroitu sotakarju, pääkallolippu ja kohotettu miekka
    // Lippu satulan takana: kaukaa näkyvin komentajan merkki
    rod(p, k, [44, 92], [32, -44], 4.2);
    p.shape([[33, -40], [10, -44], [5, -22], [9, 0], [17, -6], [22, 6], [28, -2], [36, 7]], k.main, 3, k.ink, 0.25);
    p.oval(20, -24, 6.5, 6, k.horn, 2.2); p.oval(18, -25, 1.5, 2, k.ink); p.oval(23, -25, 1.5, 2, k.ink); p.line([[17, -17], [23, -17]], 2.4, k.ink); // kallo
    horn(p, k, 29, -45, -1, 0.72); horn(p, k, 35, -45, 1, 0.72);

    const leg = (x: number, d: number, lift = 0): void => {
      p.line([[x, 112], [x + d, 130 - lift], [x + d * 1.6, 145 - lift]], 15.5, k.ink);
      p.line([[x, 112], [x + d, 130 - lift], [x + d * 1.6, 142 - lift]], 9.5, k.furDark);
      p.oval(x + d * 1.6 + 1, 145 - lift, 6.8, 4.5, k.ink);
    };
    p.line([[20, 92], [8, 84], [12, 72], [4, 66]], 7, k.ink); p.line([[20, 92], [9, 84], [12, 73]], 3, k.fur);
    leg(38, -9); leg(56, -6, 3); leg(108, 8, 5); leg(94, 5);
    // Raskas sotakarjun ruumis
    p.within([[16, 96], [22, 76], [44, 65], [74, 63], [102, 52], [127, 56], [145, 73], [161, 88], [170, 96], [168, 110], [150, 115], [134, 119], [112, 127], [70, 129], [34, 124], [18, 112]], k.fur, 3.8, () => {
      p.oval(70, 129, 62, 16, k.furDark);
      for (let i = 0; i < 14; i++) { const X = 26 + i * 8; p.line([[X, 92 + (i % 3) * 8], [X + 4, 102 + (i % 3) * 8]], 2.2, k.furDark); }
    }, 0.7, k.ink);
    // Harjakset, korva, otsapanssari, silmä, kärsä ja kultarenkaiset syöksyhampaat
    p.shape([[84, 62], [88, 46], [95, 54], [101, 40], [107, 50], [115, 38], [119, 51], [129, 45], [128, 62], [112, 66]], k.furDark, 2.8, k.ink, 0.1);
    p.shape([[120, 64], [122, 48], [133, 60]], k.fur, 2.8, k.ink, 0.3);
    p.shape([[104, 66], [126, 62], [140, 78], [126, 108], [102, 104], [98, 84]], k.steel, 3, k.ink, 0.3); // rautalapapanssari
    for (const [rx, ry] of [[112, 74], [124, 72], [114, 94], [124, 92]] as [number, number][]) p.oval(rx, ry, 2.2, 2.2, k.gold, 1.4);
    p.shape([[128, 66], [144, 72], [154, 86], [142, 86], [130, 76]], k.steel, 2.6, k.ink, 0.25); // otsasuoja
    p.oval(143, 82, 3, 3.4, k.ink); p.line([[135, 74], [146, 77]], 3, k.ink);
    p.oval(168, 101, 6.5, 9, k.leather, 3, k.ink, -0.2); p.oval(168, 98, 1.6, 2.2, k.ink); p.oval(168, 104, 1.6, 2.2, k.ink);
    p.shape([[148, 109], [155, 92], [169, 80], [165, 97], [159, 110]], k.horn, 2.8, k.ink, 0.5);
    p.shape([[138, 112], [143, 98], [153, 87], [150, 102], [147, 113]], k.horn, 2.8, k.ink, 0.5);
    p.line([[153, 98], [161, 102]], 3.6, k.gold); // kultarengas syöksyhampaassa
    // Komentajan satulaloimi kultareunalla
    p.within([[44, 68], [94, 60], [100, 102], [90, 111], [78, 103], [68, 113], [56, 104], [46, 111]], k.main, 3.2, () => {
      p.line([[45, 98], [72, 94], [100, 92]], 5.2, k.gold);
    }, 0.15, k.ink);

    // Ratsastaja (komentaja)
    p.save(0.92, 16, -28, () => {
      // Lyhyt viitta
      p.shape([[44, 60], [28, 86], [24, 108], [46, 110], [74, 104], [74, 62]], k.dark, 3.2, k.ink, 0.4);
      p.line([[27, 105], [46, 108], [72, 102]], 4.2, k.fur);
      // Kohotettu komentajan miekka
      p.shape([[94, 64], [99, 14], [104, 6], [108, 16], [102, 65]], k.steel, 2.8, k.ink, 0.05);
      p.line([[86, 65], [108, 67]], 6, k.ink); p.line([[87, 65], [107, 67]], 2.8, k.gold); p.oval(96, 75, 4, 4, k.gold, 2.2);
      p.line([[60, 96], [74, 110], [72, 126]], 13, k.ink); p.line([[60, 96], [74, 110], [72, 124]], 7.5, k.dark); p.oval(76, 127, 9, 5, k.mane, 2.6);
      p.shape([[46, 64], [40, 100], [60, 106], [78, 98], [74, 64]], k.main, 3.4, k.ink, 0.35);
      p.line([[48, 69], [73, 97]], 6.8, k.ink); p.line([[48, 69], [73, 97]], 3.8, k.gold); // komentajan nauha
      fur(p, k, 60, 70, 23, 13);
      head(p, k, 62, 46, 1.1); beard(p, k, 69, 55, 1.08);
      p.shape([[58, 22], [53, 6], [60, -10], [71, -13], [68, -2], [76, 2], [70, 11], [73, 22]], k.main, 2.8, k.ink, 0.5); // töyhtö sarvien välissä
      helmet(p, k, 62, 46, 1.1);
      arm(p, k, [[70, 74], [83, 80], [95, 70]], 11, k.skin); hand(p, k, 96, 70, 6);
    });
  } else { // Noble: sotahevonen, komentajan tähtilippu ja kohotettu miekka
    p.save(1.28, 0, -4, () => {
      // Lippu satulan takana: kaukaa näkyvin komentajan merkki
      rod(p, k, [38, 72], [29, -30], 3.2);
      p.shape([[30, -27], [11, -25], [7, -8], [12, 12], [20, 4], [31, 11]], k.main, 2.6, k.ink, 0.15);
      p.line([[11, -22], [30, -23]], 2.2, k.gold);
      p.shape([[19, -17], [21, -11], [27, -11], [22.5, -7.5], [24, -1.5], [19, -5], [14, -1.5], [15.5, -7.5], [11, -11], [17, -11]], k.gold, 1.4, k.ink, 0);
      p.oval(29, -32.5, 3.6, 3.6, k.gold, 2.1);

      horse(p, k);
      // Komentajan loimi: joukkueen väri, kaksinkertainen kultareuna ja tähtimerkki
      p.within([[24, 78], [36, 70], [60, 73], [82, 67], [92, 74], [98, 92], [92, 102], [84, 97], [75, 106], [65, 99], [54, 107], [44, 99], [34, 105], [26, 96]], k.main, 3, () => {
        for (const x of [40, 60, 80]) p.line([[x, 72], [x - 3, 104]], 2, k.dark);
        p.line([[22, 92], [34, 100], [44, 94], [54, 102], [65, 94], [75, 101], [84, 92], [94, 97], [100, 88]], 3.6, k.gold);
        p.oval(46, 86, 4.5, 4.5, k.gold, 1.6);
      }, 0.25, k.ink);
      p.shape([[92, 46], [101, 33], [110, 39], [121, 55], [114, 56], [103, 47], [98, 56]], k.steel, 2.4, k.ink, 0.3);
      p.line([[101, 35], [114, 51]], 2.2, k.gold); p.oval(110, 47, 1.8, 2.2, k.ink); // kullattu otsapanssari
      p.shape([[101, 31], [96, 15], [83, 8], [91, 26]], k.main, 2.2, k.ink, 0.6);

      // Ratsastaja (komentaja)
      p.shape([[48, 45], [34, 65], [30, 84], [48, 86], [70, 80], [68, 45]], k.dark, 2.8, k.ink, 0.45);
      p.line([[32, 82], [48, 84], [68, 78]], 3.4, k.gold); // viitan kultareuna
      p.line([[60, 76], [69, 88], [66, 101]], 10.5, k.ink); p.line([[60, 76], [69, 88], [66, 99]], 6, k.steel); p.oval(69, 102, 7, 4, k.steel, 2.2);
      p.shape([[48, 44], [43, 76], [60, 81], [74, 75], [70, 44]], k.main, 3, k.ink, 0.4); plate(p, k, 59, 89, 0.95);
      p.line([[49, 49], [70, 73]], 5.5, k.ink); p.line([[49, 49], [70, 73]], 3.2, k.gold); // komentajan nauha
      head(p, k, 60, 32, 0.92);
      plume(p, k, 63, 12, 1.15, k.main); helmet(p, k, 60, 32, 0.9, true);
      // Kohotettu komentajan miekka
      p.shape([[81, 51], [89, 12], [94, 5], [96, 15], [87, 53]], k.steel, 2.4, k.ink, 0.05);
      p.line([[74, 51], [93, 55]], 5, k.ink); p.line([[75, 51], [92, 55]], 2.4, k.gold); p.oval(82, 60, 3.4, 3.4, k.gold, 2);
      p.shape([[68, 44], [80, 50], [75, 59], [64, 53]], k.gold, 2.2, k.ink, 0.3);
      arm(p, k, [[64, 55], [71, 64], [81, 56]], 8.5, k.steel); hand(p, k, 82, 55, 4.6);
    });
  }
}

// ---- Katapultti ---- (laatikko 192 x 168, maa kohdassa 96, 152)
function catapult(p: Pen, k: Kit): void {
  const B = k.brute, wood = k.wood;
  const wheel = (x: number, y: number, r: number): void => {
    if (B) { p.oval(x, y, r, r, wood, 4); p.line([[x - r * 0.8, y - 4], [x + r * 0.8, y - 5]], 2.2, k.ink); p.line([[x - r * 0.8, y + 5], [x + r * 0.8, y + 6]], 2.2, k.ink); p.oval(x, y, 5, 5, k.steel, 2.6); return; }
    p.oval(x, y, r, r, k.paper, 8, k.ink); p.oval(x, y, r, r, null, 3.6, wood);
    for (let i = 0; i < 4; i++) { const a = i * 0.785 + 0.2; rod(p, k, [x - Math.cos(a) * r * 0.85, y - Math.sin(a) * r * 0.85], [x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85], 2.2, wood); }
    p.oval(x, y, 6, 6, k.gold, 2.8);
  };
  wheel(52, 128, 18); wheel(150, 128, 18);       // takapyörät
  rod(p, k, [22, 122], [176, 118], 9, wood);       // takapuomi
  // Heittovarsi: kuppi vasemmalla takana, kivi valmiina
  rod(p, k, [112, 112], [38, 44], B ? 10 : 7.5, wood);
  for (const t of [0.25, 0.5]) { const X = 112 - 74 * t, Y = 112 - 68 * t; p.line([[X - 6, Y + 6], [X + 6, Y - 6]], 6.5, k.ink); p.line([[X - 5, Y + 5], [X + 5, Y - 5]], 3, B ? k.furDark : k.gold); }
  p.oval(33, 30, 15, 14, k.look === 'live' ? '#a89a84' : k.steel, 3.4); p.line([[26, 26], [34, 22]], 3, k.shine);
  p.shape([[14, 34], [20, 48], [36, 54], [50, 46], [52, 34], [40, 42], [26, 42]], k.leather, 3.4, k.ink, 0.5);
  // Pystypukki ja poikkipuu pehmusteineen
  rod(p, k, [104, 136], [122, 50], B ? 10 : 8, wood); rod(p, k, [150, 132], [124, 52], B ? 9 : 7, wood);
  p.shape([[110, 46], [136, 42], [138, 58], [112, 62]], B ? k.fur : k.main, 3.2, k.ink, 0.3);
  // Etupuoli: runko ja pyörät
  rod(p, k, [14, 138], [178, 134], 11, wood); p.line([[24, 137], [168, 133]], 1.8, k.ink);
  if (B) { // piikit ja kallo keulassa, taljoja
    for (const x of [176, 181]) p.shape([[x, 128], [x + 13, 126 + (x - 176)], [x, 138]], k.steel, 2.6, k.ink, 0);
    p.shape([[62, 130], [94, 127], [96, 148], [88, 142], [80, 152], [72, 143], [64, 150]], k.main, 3, k.ink, 0.2);
    p.oval(146, 106, 10, 9, k.horn, 3); p.oval(142, 105, 2.4, 3, k.ink); p.oval(150, 105, 2.4, 3, k.ink); p.line([[141, 115], [151, 115]], 4, k.horn); horn(p, k, 137, 103, -1, 0.8); horn(p, k, 155, 103, 1, 0.8);
  } else {
    for (const x of [16, 177]) p.shape([[x - 7, 129], [x + 7, 128], [x + 7, 143], [x - 7, 144]], k.gold, 2.6, k.ink, 0.1);
    p.within([[68, 118], [84, 113], [100, 118], [98, 136], [84, 149], [70, 137]], k.paper, 3.2, () => { p.shape([[84, 108], [104, 108], [104, 131], [84, 131]], k.main, 0, k.ink, 0); p.shape([[62, 131], [84, 131], [84, 154], [62, 154]], k.main, 0, k.ink, 0); }, 0.4, k.ink);
  }
  wheel(44, 138, 20); wheel(142, 138, 20);
  // Viiri pukin päässä
  p.line([[123, 46], [123, 8]], 3.4, k.ink);
  p.shape(B ? [[124, 8], [152, 10], [145, 18], [153, 25], [143, 28], [124, 30]] : [[124, 8], [158, 17], [124, 28]], k.main, 3, k.ink, 0.2);
}

// ---- Jätti (Brute) ---- (laatikko 216 x 240, jalat kohdassa 104, 226)
function giant(p: Pen, k: Kit): void {
  const limb = (pts: Pt[], w: number, color = k.skin): void => { p.line(pts, w, k.ink); p.line(pts, w - 6, color); };
  // Nuija olan yli: puunrunko piikkeineen
  p.shape([[150, 138], [142, 130], [158, 70], [160, 28], [176, 12], [198, 18], [206, 40], [196, 76], [166, 136]], k.wood, 4.4, k.ink, 0.4);
  p.line([[172, 30], [168, 78], [158, 120]], 2.4, k.ink); p.line([[188, 32], [182, 70]], 2.2, k.ink);
  for (const [a, b, d] of [[162, 46, -1], [160, 78, -1], [203, 46, 1], [197, 72, 1], [180, 12, 0]]) p.shape(d ? [[a, b - 6], [a + d * 15, b - 4], [a, b + 7]] : [[a - 7, b + 3], [a, b - 13], [a + 7, b + 3]], k.steel, 2.8, k.ink, 0);
  // Jalat
  limb([[80, 170], [72, 196], [70, 218]], 34); limb([[126, 170], [134, 196], [136, 218]], 34);
  for (const x of [66, 140]) { p.oval(x, 222, 20, 10, k.skin, 4); for (const d of [8, 14]) p.line([[x + d, 224], [x + d + 3, 227]], 2, k.ink); }
  p.line([[58, 203], [84, 205]], 9, k.ink); p.line([[58, 203], [84, 205]], 5, k.furDark); p.line([[122, 205], [148, 203]], 9, k.ink); p.line([[122, 205], [148, 203]], 5, k.furDark);
  limb([[60, 106], [38, 134], [44, 164]], 28); p.oval(45, 168, 14, 13, k.skin, 3.8); // vasen käsi
  // Vartalo ja iso maha
  p.within([[56, 94], [78, 80], [128, 80], [150, 96], [156, 138], [146, 176], [104, 188], [62, 176], [50, 138]], k.skin, 4.4, () => {
    p.oval(140, 140, 20, 60, k.look === 'live' ? 'rgba(120,60,30,.18)' : k.skin);
    p.line([[74, 110], [98, 114]], 2.2, k.ink); p.line([[112, 114], [134, 108]], 2.2, k.ink); p.oval(104, 154, 3, 3.6, k.ink);
    // Sotamaalaus joukkueen väriä
    for (const d of [0, 11, 22]) p.line([[118 + d * 0.6, 124 + d], [140, 120 + d]], 6, k.main);
  }, 0.7, k.ink);
  p.line([[62, 92], [104, 136], [144, 168]], 19, k.ink); p.line([[62, 92], [104, 136], [144, 168]], 13, k.main); p.line([[64, 90], [106, 133], [146, 165]], 2, k.paper); // olkavyö
  // Lannevaate
  p.shape([[54, 164], [104, 174], [154, 164], [152, 192], [140, 186], [132, 202], [116, 192], [104, 208], [92, 192], [76, 202], [68, 186], [56, 190]], k.main, 4, k.ink, 0.15);
  p.line([[54, 168], [104, 178], [154, 168]], 13, k.ink); p.line([[54, 168], [104, 178], [154, 168]], 8, k.leather); p.oval(104, 177, 11, 10, k.steel, 3.4); p.oval(104, 177, 4, 4, k.ink);
  fur(p, k, 102, 92, 56, 24);
  // Pää pienenä hartioiden välissä
  p.save(1.62, 4, -36, () => {
    head(p, k, 62, 66, 1.18);
    p.line([[60, 60], [69, 61], [80, 58]], 3.4, k.ink);           // kulmat
    p.oval(79, 67, 5, 4.4, k.skin, 2.2);                          // nenä
    p.shape([[56, 74], [68, 72], [80, 74], [78, 84], [68, 88], [58, 83]], k.mane, 2.4, k.ink, 0.5);
    p.shape([[62, 78], [64, 69], [68, 78]], k.horn, 1.8, k.ink, 0.1); p.shape([[73, 78], [76, 69], [79, 77]], k.horn, 1.8, k.ink, 0.1);
    helmet(p, k, 62, 60, 1.12);
  });
  // Nuijakäsi edessä
  limb([[146, 106], [166, 126], [156, 148]], 28); p.oval(155, 138, 14, 13, k.skin, 3.8); for (const d of [-5, 1, 7]) p.line([[150, 136 + d], [160, 134 + d]], 2, k.ink);
}

// ---- Lentävä vankkuri (Brute) ---- (laatikko 232 x 256, vaunun pohja kohdassa 116, 236)
function flyingWagon(p: Pen, k: Kit): void {
  // Ruorina lapa perässä
  for (const a of [0.5, 2.1, 3.7, 5.3]) p.oval(20 + Math.cos(a) * 13, 192 + Math.sin(a) * 15, 7, 13, k.wood, 3, k.ink, a + 1.57);
  rod(p, k, [20, 192], [50, 194], 5); p.oval(20, 192, 5.5, 5.5, k.steel, 2.8);
  // Paikattu nahkapallo, joukkueen väriset kaistaleet
  for (const [a, b] of [[62, 60], [94, 104], [140, 128], [176, 170]]) p.line([[a, 112], [b, 176]], 3.4, k.ink);
  p.within([[18, 68], [30, 34], [66, 12], [114, 4], [162, 10], [204, 32], [220, 66], [206, 100], [164, 122], [114, 128], [66, 122], [30, 100]], k.main, 4.8, () => {
    p.shape([[70, -4], [54, 40], [56, 90], [74, 134], [112, 134], [94, 90], [92, 40], [106, -4]], k.paper, 2.6, k.ink, 0.6);
    p.shape([[140, -4], [152, 40], [150, 92], [134, 134], [170, 134], [190, 92], [192, 42], [172, -4]], k.paper, 2.6, k.ink, 0.6);
    p.oval(116, 136, 112, 34, k.look === 'live' ? 'rgba(40,20,20,.24)' : 'rgba(0,0,0,0)');
    if (k.look === 'live') p.shape([[40, 38], [78, 16], [128, 11], [126, 19], [82, 25], [50, 42]], 'rgba(255,255,255,.38)');
  }, 0.9, k.ink);
  // Paikkoja ja tikkejä
  for (const [x, y, r] of [[122, 62, 15], [46, 78, 11], [194, 52, 12]]) { p.shape([[x - r, y - r * 0.8], [x + r * 0.9, y - r], [x + r, y + r * 0.9], [x - r * 0.8, y + r]], k.fur, 2.8, k.ink, 0.1); for (const d of [-0.5, 0.1, 0.7]) { p.line([[x + d * r, y - r - 4], [x + d * r + 1, y - r + 5]], 2, k.ink); p.line([[x + d * r, y + r - 5], [x + d * r + 1, y + r + 4]], 2, k.ink); } }
  p.line([[26, 100], [66, 122], [114, 129], [164, 122], [206, 100]], 8.5, k.ink); p.line([[28, 100], [66, 121], [114, 128], [164, 121], [204, 100]], 4.2, k.leather);
  for (const [x, d] of [[14, -1], [219, 1]] as const) p.shape([[x, 58], [x + d * 13, 66], [x, 76]], k.steel, 3, k.ink, 0);
  // Ajaja kurkkii laidan yli
  p.save(0.86, 92, 132, () => { p.shape([[40, 74], [44, 54], [76, 54], [82, 74]], k.main, 3, k.ink, 0.4); head(p, k, 62, 46, 1.05); beard(p, k, 69, 54, 0.9); helmet(p, k, 62, 45, 1.02); p.oval(68, 46, 5.4, 5.4, k.paper, 2.8); p.oval(78, 46, 4.6, 5, k.paper, 2.8); p.oval(69, 46, 1.8, 2.2, k.ink); p.oval(78, 46, 1.8, 2.2, k.ink); });
  // Pommeja laidalla
  const bomb = (x: number, y: number, r: number): void => { p.oval(x, y, r, r, k.look === 'live' ? '#3d3a3c' : k.mane, 3); p.line([[x + 2, y - r], [x + 6, y - r - 7]], 3.4, k.ink); p.oval(x - r * 0.3, y - r * 0.35, r * 0.25, r * 0.2, k.shine); };
  bomb(76, 178, 11); bomb(98, 175, 12);
  // Vaunu
  p.within([[44, 180], [190, 176], [182, 226], [56, 230]], k.wood, 4.6, () => {
    p.line([[40, 196], [196, 192]], 2.8, k.ink); p.line([[40, 212], [196, 208]], 2.8, k.ink);
    for (const x of [70, 118, 164]) { p.line([[x, 172], [x + 1, 234]], 8, k.ink); p.line([[x, 172], [x + 1, 234]], 4, k.steel); }
  }, 0.06, k.ink);
  p.shape([[82, 184], [106, 183], [106, 206], [94, 218], [83, 206]], k.main, 3, k.ink, 0.1); p.shape([[132, 182], [154, 181], [153, 204], [142, 216], [132, 204]], k.main, 3, k.ink, 0.1);
  // Pässinkallo keulassa
  p.shape([[186, 176], [208, 178], [214, 192], [206, 214], [196, 214], [186, 196]], k.horn, 3.4, k.ink, 0.5); p.oval(202, 190, 3, 3.8, k.ink);
  p.line([[188, 180], [178, 170], [184, 156], [200, 156], [206, 168], [198, 174]], 10, k.ink); p.line([[188, 180], [179, 170], [185, 158], [199, 158], [204, 168], [198, 173]], 5, k.horn);
  for (const x of [72, 160]) { p.oval(x, 234, 17, 17, k.leather, 4.2); p.line([[x - 14, 230], [x + 14, 237]], 2.4, k.ink); p.oval(x, 234, 5, 5, k.steel, 2.6); }
  p.line([[116, 230], [116, 238]], 3.4, k.ink); bomb(116, 246, 9);
}

// ---- Vakooja (Noble) ----
function spy(p: Pen, k: Kit): void {
  const dark = k.look === 'live' ? '#3b4152' : k.dark;
  p.oval(50, 116, 9, 5, k.ink, 2); p.oval(74, 116, 9, 5, k.ink, 2);
  // Pitkä kaapu, jonka lieve liehuu taakse; joukkueen väri vuorissa ja reunassa
  p.within([[46, 62], [32, 84], [14, 106], [26, 110], [34, 106], [42, 115], [62, 118], [84, 114], [86, 84], [78, 62]], dark, 3.6, () => {
    p.shape([[64, 60], [61, 122], [96, 122], [92, 60]], k.main, 0, k.ink, 0.1);
    p.line([[62, 70], [60, 118]], 3, k.ink); p.line([[40, 84], [34, 106]], 2.2, k.ink);
  }, 0.5, k.ink);
  // Huppu, varjoon jäävät kasvot ja valkoiset silmät
  p.shape([[40, 72], [34, 48], [46, 26], [62, 14], [60, 24], [78, 32], [86, 50], [82, 68], [64, 78]], dark, 3.6, k.ink, 0.6);
  p.shape([[52, 64], [49, 48], [58, 36], [72, 36], [81, 50], [78, 64], [66, 70]], k.skin, 2.8, k.ink, 0.6);
  p.shape([[48, 46], [60, 43], [70, 46], [84, 43], [83, 54], [75, 56], [69, 51], [60, 56], [50, 54]], k.ink, 1.6, k.ink, 0.4);
  p.oval(61, 50, 3.6, 3, '#fffdf0'); p.oval(76.5, 50, 3.2, 2.8, '#fffdf0'); p.oval(62.5, 50, 1.4, 1.8, k.ink); p.oval(77.5, 50, 1.4, 1.8, k.ink);
  p.line([[46, 72], [64, 80], [82, 71]], 8, k.ink); p.line([[47, 72], [64, 79], [81, 71]], 4.2, k.main); p.oval(64, 80, 4.2, 4.2, k.gold, 2.2);
  // Sormi huulilla
  arm(p, k, [[80, 88], [94, 84], [84, 68]], 9.5, dark); hand(p, k, 82, 66, 5); p.line([[80, 64], [77, 57]], 5.6, k.ink); p.line([[80, 64], [77, 58]], 2.8, k.skin);
  // Tikari selän takana
  p.shape([[24, 84], [8, 72], [4, 64], [14, 68], [29, 79]], k.steel, 2.6, k.ink, 0.1); p.line([[20, 89], [30, 76]], 5, k.ink); p.line([[21, 88], [29, 77]], 2, k.gold);
}

// ---- M.O.L.E (Noble) ---- (laatikko 216 x 168, maa kohdassa 100, 152)
function mole(p: Pen, k: Kit): void {
  // Pora: kartio ja kierteet
  p.within([[138, 72], [160, 78], [208, 110], [162, 140], [138, 144]], k.steel, 4.2, () => {
    for (let i = 0; i < 5; i++) { const x = 138 + i * 15, h = 36 - i * 7; p.line([[x + 8, 108 - h], [x + 2, 110], [x + 12, 110 + h]], 6, k.ink); p.line([[x + 12, 108 - h], [x + 6, 110], [x + 16, 110 + h]], 2.4, k.shine); }
  }, 0.06, k.ink);
  // Piippu
  p.shape([[30, 66], [28, 30], [44, 29], [46, 60]], k.steel, 3.4, k.ink, 0.05); p.shape([[23, 32], [24, 22], [49, 21], [49, 30]], k.gold, 3.2, k.ink, 0.05);
  // Runko: kattila
  p.within([[16, 128], [12, 94], [24, 66], [52, 50], [104, 48], [136, 60], [144, 84], [144, 130]], k.main, 4.4, () => {
    p.shape([[8, 112], [150, 112], [150, 140], [8, 140]], k.dark, 0, k.ink, 0);
    if (k.look === 'live') p.shape([[26, 72], [56, 56], [104, 53], [103, 60], [60, 65], [32, 78]], 'rgba(255,255,255,.38)');
  }, 0.4, k.ink);
  for (const x of [50, 118]) { p.line([[x, 50], [x - 3, 90], [x, 130]], 12, k.ink); p.line([[x, 51], [x - 3, 90], [x, 130]], 7, k.steel); for (const y of [62, 78, 94, 110]) p.oval(x - 2, y, 1.9, 1.9, k.ink); }
  p.line([[137, 62], [147, 100], [140, 134]], 14, k.ink); p.line([[137, 63], [147, 100], [140, 133]], 8, k.gold);
  // Ohjaaja kuplan alla: lasit päässä
  p.shape([[60, 54], [62, 30], [76, 16], [94, 16], [106, 32], [107, 52]], k.look === 'live' ? '#cfe6ea' : k.paper, 3.4, k.ink, 0.6);
  p.oval(85, 40, 13, 12, k.skin, 2.8); p.shape([[71, 36], [74, 26], [86, 23], [97, 27], [99, 36]], k.leather, 2.6, k.ink, 0.5);
  p.oval(84, 39, 5, 5, k.paper, 2.6); p.oval(94, 39, 4.4, 5, k.paper, 2.6); p.oval(85, 39, 1.8, 2, k.ink); p.oval(95, 39, 1.7, 2, k.ink); p.line([[84, 47], [92, 47]], 1.8, k.ink);
  p.line([[58, 54], [84, 49], [110, 53]], 8, k.ink); p.line([[59, 54], [84, 49], [109, 53]], 4, k.gold);
  p.line([[68, 28], [72, 22]], 2.8, k.shine);
  // Ikkuna ja tela-alusta
  p.oval(84, 88, 13, 13, k.gold, 3.2); p.oval(84, 88, 8.4, 8.4, k.look === 'live' ? '#ffe48c' : k.paper, 2.4);
  p.shape([[12, 136], [20, 120], [134, 120], [144, 136], [132, 154], [22, 154]], k.look === 'live' ? '#6b6864' : k.mane, 4.2, k.ink, 0.5);
  for (const x of [32, 56, 80, 104, 126]) { p.oval(x, 137, 9.5, 9.5, k.steel, 3); p.oval(x, 137, 2.6, 2.6, k.ink); }
  for (let i = 0; i < 9; i++) p.line([[18 + i * 14.5, 153], [18 + i * 14.5, 159]], 4.6, k.ink);
}

/** Kummun sisällä olevan koneen haalea ääriviiva. */
function outline(c: Ctx, k: Kit): void {
  const live = k.look === 'live', path = new Path2D('M22 62 Q20 12 62 10 L96 12 L104 24 L150 48 L112 66 Z');
  c.save(); c.lineJoin = 'round';
  c.fillStyle = live ? 'rgba(63,116,189,.34)' : 'rgba(111,128,144,.2)'; c.fill(path);
  c.setLineDash([9, 6]);
  for (const [w, color] of [[6.5, 'rgba(251,245,224,.75)'], [3.4, live ? k.dark : k.ink]] as const) { c.lineWidth = w; c.strokeStyle = color; c.stroke(path); }
  c.restore();
}
/** Kaivautunut M.O.L.E: maakumpu. */ // laatikko 160 x 104, keskikohta 80, 66
function burrowed(p: Pen, k: Kit): void {
  const live = k.look === 'live';
  const earthy = live ? '#9c7444' : k.wood, dark = live ? '#74532e' : k.furDark, pale = live ? '#c69c66' : k.paper;
  p.within([[8, 80], [18, 64], [34, 60], [44, 46], [60, 44], [72, 34], [90, 36], [104, 46], [120, 50], [132, 64], [152, 80], [124, 90], [80, 94], [34, 90]], earthy, 3.6, () => {
    p.oval(84, 96, 70, 18, dark); p.line([[40, 60], [66, 48], [92, 44]], 6, pale);
    for (let i = 0; i < 9; i++) p.line([[24 + i * 13, 76 - (i % 3) * 9], [34 + i * 13, 74 - (i % 3) * 9]], 2.6, i % 2 ? dark : pale);
    p.line([[92, 36], [84, 54], [96, 68], [88, 84]], 3.4, k.ink); p.line([[84, 54], [66, 62], [58, 76]], 2.6, k.ink); // halkeamia
  }, 0.5, k.ink);
  for (const [x, y, r] of [[18, 88, 5], [142, 88, 6], [120, 40, 4.5], [52, 38, 4], [104, 32, 3.6]]) p.shape([[x - r, y + r * 0.6], [x - r * 0.4, y - r], [x + r, y - r * 0.4], [x + r * 0.7, y + r]], earthy, 2.4, k.ink, 0.2);
}

const TROOPS = { swordsman, spearman, archer, cavalry, minicommander, catapult, giant, flyingWagon, spy, mole, burrowed };
export type Troop = keyof typeof TROOPS;
/** dy siirtää piirrosta alas korkeissa laatikoissa, joissa osa kuvasta menee y = 0:n yläpuolelle. */
export function drawTroop(c: Ctx, kind: Troop, faction: Faction, look: UnitLook, dy = 0): void {
  const k = kit(look, faction);
  if (kind === 'burrowed') { c.save(); c.translate(4, 5); c.scale(0.94, 0.94); outline(c, k); c.restore(); }
  haloed(c, look, (f) => {
    f.translate(kind === 'minicommander' ? 13 : 4, 5 + dy); TROOPS[kind](new Pen(f, 330, k.ink, 0.7), k);
  }, 0.94);
}
