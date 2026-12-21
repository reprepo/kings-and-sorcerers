// Taistelujoukkojen piirrokset. Brute ja Noble käyttävät samoja osia eri varusteilla. Vain art.ts käyttää näitä.
import type { Faction } from '../sim/types';
import { body, haloed, head, horse, pal, type Pal, type UnitLook } from './drawings';
import { activeColor, shiftShade, teamColor } from './tint';
import { Pen, type Ctx, type Pt } from './pen';

/** Joukon värit ja varusteet. steel on factionin oma metalli. */
export interface Kit extends Pal { brute: boolean; look: 'live' | 'map'; unitLook: UnitLook; fur: string; furDark: string; horn: string; trim: string; leather: string; shine: string }

const FUR: Record<UnitLook, Pick<Kit, 'fur' | 'furDark' | 'horn' | 'leather'>> = {
  own: { fur: '#94714c', furDark: '#664a30', horn: '#f3e8cb', leather: '#7a5233' },
  enemy: { fur: '#6d5646', furDark: '#463528', horn: '#eadcbc', leather: '#5f4029' },
  ghost: { fur: '#d2bc8d', furDark: '#b39c6b', horn: '#f1e5c4', leather: '#c8b285' },
  mark: { fur: '#e3b699', furDark: '#cf8f7a', horn: '#f5e6c8', leather: '#dba489' },
};
export function kit(look: UnitLook, faction: Faction): Kit {
  const k = pal(look), brute = faction === 'brute', live = look === 'own' || look === 'enemy';
  // Kartan leima on kokonaan omistajan värinen, myös turkki ja nahka.
  const markColor = look === 'mark' ? activeColor('mark') : null, fur = FUR[look];
  const furs = markColor === null ? fur : { ...fur, fur: shiftShade(fur.fur, 'mark', markColor), furDark: shiftShade(fur.furDark, 'mark', markColor), leather: shiftShade(fur.leather, 'mark', markColor) };
  return {
    ...k, ...furs, brute, look: live ? 'live' : 'map', unitLook: look, trim: brute ? furs.leather : k.gold, shine: live ? '#ffffff' : k.paper,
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
export function plume(p: Pen, k: Kit, x: number, y: number, s: number, color: string): void {
  p.shape([[x, y], [x + 4 * s, y - 16 * s], [x - 8 * s, y - 25 * s], [x - 24 * s, y - 20 * s], [x - 33 * s, y - 4 * s], [x - 23 * s, y - 9 * s], [x - 14 * s, y - 6 * s]], color, 2.8, k.ink, 0.7);
  p.line([[x - 2 * s, y - 8 * s], [x - 11 * s, y - 16 * s], [x - 23 * s, y - 13 * s]], 1.8, k.ink);
}
/** Parta letteinä. */
export function beard(p: Pen, k: Kit, x: number, y: number, s: number): void {
  p.shape([[x - 13 * s, y - 2 * s], [x, y + 3 * s], [x + 14 * s, y - 2 * s], [x + 12 * s, y + 11 * s], [x + 4 * s, y + 21 * s], [x - 8 * s, y + 13 * s]], k.mane, 2.6, k.ink, 0.5);
  p.line([[x + 1 * s, y + 6 * s], [x + 3 * s, y + 17 * s]], 1.8, k.ink);
}
/** Kiillotettu rintahaarniska tunikan päällä. */
export function plate(p: Pen, k: Kit, x: number, y: number, s: number): void {
  p.within([[x - 13 * s, y - 45 * s], [x - 15 * s, y - 27 * s], [x, y - 20 * s], [x + 15 * s, y - 27 * s], [x + 13 * s, y - 45 * s]], k.steel, 2.8, () => {
    p.line([[x - 8 * s, y - 43 * s], [x - 9 * s, y - 28 * s]], 4 * s, k.shine);
  }, 0.35, k.ink);
  p.line([[x - 14 * s, y - 27 * s], [x, y - 20.5 * s], [x + 14 * s, y - 27 * s]], 3, k.gold);
}
/** Brutella leveä turkishartiainen vartalo, Noblella hoikka haarniska. */
export function torso(p: Pen, k: Kit, x: number, y: number, s = 1): void {
  if (k.brute) {
    body(p, k, x, y, s * 1.08);
    p.line([[x - 12 * s, y - 42 * s], [x + 12 * s, y - 18 * s]], 6 * s, k.ink); p.line([[x - 12 * s, y - 42 * s], [x + 12 * s, y - 18 * s]], 3 * s, k.leather);
    fur(p, k, x, y - 42 * s, 22 * s, 13 * s);
  } else { body(p, k, x, y, s); plate(p, k, x, y, s); }
}
/** Factionin kypärä. (x, y) = pään keskikohta. */
export function helmet(p: Pen, k: Kit, x: number, y: number, s: number, crest = false): void {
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

const NOBLE_STEED: Record<UnitLook, { coat: string; shade: string; mane: string; wing: string; gem: string }> = {
  own: { coat: '#f5f0e2', shade: '#d4cab4', mane: '#e6c873', wing: '#faf6eb', gem: '#d24a38' },
  enemy: { coat: '#e6dfd5', shade: '#b8aea2', mane: '#5c524b', wing: '#f2ece1', gem: '#c4402f' },
  ghost: { coat: '#f3ebd0', shade: '#d4c59c', mane: '#b8a57a', wing: '#f5eed8', gem: '#94a3ad' },
  mark: { coat: '#f5e6cb', shade: '#e0bc9d', mane: '#c97c66', wing: '#f7ead1', gem: '#c2503f' },
};
/** Kartan leimassa ratsunkin punertavat sävyt ovat omistajan värisiä. */
export function markTone<T extends Record<string, string>>(t: T, k: Kit): T {
  const color = k.unitLook === 'mark' ? activeColor('mark') : null;
  if (color === null) return t;
  const out = { ...t };
  for (const q of Object.keys(out) as (keyof T)[]) out[q] = shiftShade(out[q], 'mark', color) as T[keyof T];
  return out;
}
const BRUTE_BEAR: Record<UnitLook, { coat: string; shade: string; muzzle: string; gem: string }> = {
  own: { coat: '#ece6d8', shade: '#beb4a0', muzzle: '#d9ceb9', gem: '#d24a38' },
  enemy: { coat: '#ddd5c9', shade: '#a1978a', muzzle: '#c7bdb0', gem: '#c4402f' },
  ghost: { coat: '#efe5c7', shade: '#cab88e', muzzle: '#e3d5ae', gem: '#94a3ad' },
  mark: { coat: '#f3e1c3', shade: '#dda88b', muzzle: '#ebc9aa', gem: '#c2503f' },
};

// ---- Minikomentaja ---- (laatikko 176 x 208, jalat 86, 188, dy 48)
// Noble: pystyyn nouseva valkoinen sotahevonen kultapanssarissa, leveä viitta ja siipikruunukypärä.
// Brute: suuri vaalea sotakarhu kullatussa haarniskassa, karvaviitta, pääkallokruunu ja kaksoiskirves.
function minicommander(p: Pen, k: Kit): void {
  if (k.brute) {
    const b = markTone(BRUTE_BEAR[k.unitLook], k);
    const paw = (x: number, y: number, r = 10): void => {
      p.oval(x, y, r, r * 0.62, b.shade, 2.8);
      for (const ox of [-4.5, 0.5, 5.5]) p.line([[x + ox, y + 3], [x + ox + 3, y + 6.5]], 2.4, k.ink);
    };

    // Taemmat jalat (massiiviset karhunkäpälät)
    p.line([[52, 108], [48, 128], [52, 144]], 21, k.ink);
    p.line([[52, 108], [48, 128], [52, 142]], 14.5, b.shade);
    paw(56, 145, 10);
    p.line([[116, 98], [124, 123], [128, 143]], 21, k.ink);
    p.line([[116, 98], [124, 123], [128, 141]], 14.5, b.shade);
    paw(133, 144, 10.5);

    // Lyhyt töpöhäntä
    p.oval(18, 95, 8.5, 7.5, b.coat, 3.2);

    // Sotakarhun massiivinen ruumis, korkea hartiakyttyrä ja leveä karhunpää
    p.within([
      [18, 104], [22, 78], [40, 64], [70, 62], [94, 46], [118, 42], [138, 50],
      [154, 60], [169, 71], [170, 88], [156, 96], [136, 98], [126, 120],
      [98, 128], [56, 128], [26, 121],
    ], b.coat, 3.8, () => {
      p.oval(74, 130, 68, 19, b.shade);
      p.oval(118, 112, 28, 18, b.shade);
      // Tuuheaa karvoitusta ja rintaturkkia
      for (const [fx, fy] of [[32, 86], [44, 98], [60, 106], [84, 98], [100, 72], [112, 86], [124, 68], [134, 88]] as Pt[]) {
        p.line([[fx, fy], [fx - 5, fy + 10]], 2.5, b.shade);
      }
      // Leveä tylppä karhunkuono
      p.oval(158, 80, 14.5, 12, b.muzzle);
    }, 0.72, k.ink);

    // Pyöreät karhunkorvat, tuima silmä, suuri musta kirsu ja irvistävä kita
    p.oval(121, 47, 7.5, 7.5, b.coat, 3); p.oval(121, 47, 3.4, 3.4, b.shade);
    p.oval(138, 51, 7, 7, b.coat, 3); p.oval(138, 51, 3, 3, b.shade);
    p.oval(147, 67, 2.9, 3.2, k.ink);
    p.line([[139, 60], [151, 63]], 3.2, k.ink); // tuima kulma
    p.oval(169, 76, 5.2, 4.6, k.ink); // karhun kirsu
    p.line([[150, 89], [164, 87]], 2.8, k.ink);
    p.shape([[154, 88], [157, 96], [160, 88]], k.horn, 1.4, k.ink, 0); // torahammas

    // Etummaiset jalat: tukeva takajalka ja karjuvasti kohotettu etukäpälä!
    p.line([[35, 104], [33, 126], [30, 144]], 22, k.ink);
    p.line([[35, 104], [33, 126], [30, 142]], 15.5, b.coat);
    paw(35, 145, 10.5);

    p.line([[104, 96], [124, 107], [142, 113]], 22, k.ink);
    p.line([[104, 96], [124, 107], [140, 112]], 15.5, b.coat);
    p.oval(147, 115, 11, 8, b.coat, 3, k.ink, 0.22);
    for (const [cx, cy] of [[153, 110], [155, 115], [151, 120]] as Pt[]) p.line([[cx, cy], [cx + 6.5, cy + 4]], 2.8, k.ink);

    // Kullattu sotakarhun hartia- ja otsapanssari
    p.within([[98, 52], [125, 48], [137, 65], [125, 96], [98, 92], [91, 72]], k.steel, 3, () => {
      p.line([[103, 54], [123, 52], [133, 67], [123, 92]], 4.2, k.gold);
      p.line([[101, 64], [99, 86]], 3.6, k.shine);
    }, 0.28, k.ink);
    for (const [rx, ry] of [[106, 61], [120, 59], [106, 84], [118, 84]] as Pt[]) p.oval(rx, ry, 2.4, 2.4, k.gold, 1.4);
    p.shape([[106, 48], [112, 35], [118, 48]], k.gold, 2.2, k.ink, 0.1); // kultainen olkapiikki
    // Karhun kullattu otsasuoja
    p.shape([[131, 53], [148, 57], [158, 69], [146, 68], [133, 61]], k.gold, 2.6, k.ink, 0.2);

    // Komentajan satulaloimi joukkueen värissä ja paksulla kultareunalla (näkyy selvästi viitan alta!)
    p.within([[40, 66], [96, 60], [102, 106], [90, 114], [78, 105], [64, 116], [52, 106], [40, 113]], k.main, 3.2, () => {
      p.line([[40, 101], [68, 98], [101, 95]], 6.2, k.gold);
      p.line([[42, 74], [95, 68]], 3, k.dark);
    }, 0.16, k.ink);

    // Leveä liehuva repaleinen karvaviitta (kaartuu korkeammalle taakse jättäen satulaloimen näkyviin)
    p.shape([
      [62, 42], [32, 48], [8, 64], [5, 90], [18, 95], [30, 87],
      [44, 94], [58, 85], [74, 82], [84, 46],
    ], k.dark, 3.4, k.ink, 0.35);
    p.line([[9, 87], [22, 91], [38, 88], [56, 82]], 5.5, k.fur);

    // Ratsastaja (Brute-sotapäällikkö)
    // Kohotettu kullattu kaksoiskirves (reilu väli sarven ja terän välissä)
    rod(p, k, [109, 76], [131, -24], 4.4);
    p.oval(132, -27, 4.6, 4.6, k.gold, 2.2);
    // Kaksoisterä
    p.shape([
      [127, -8], [110, -18], [104, -3], [109, 14], [125, 6],
      [141, 16], [151, 0], [146, -17], [129, -8],
    ], k.steel, 3, k.ink, 0.25);
    p.line([[109, -12], [107, -2], [111, 9]], 2.2, k.shine);
    p.line([[145, -11], [147, 0], [141, 11]], 2.2, k.shine);
    p.oval(127, -1, 5.2, 5.2, k.gold, 2); // kultainen keskinapa

    // Jalka ja saapas
    p.line([[72, 72], [86, 86], [84, 104]], 13.5, k.ink);
    p.line([[72, 72], [86, 86], [84, 102]], 8, k.dark);
    p.oval(88, 105, 9, 5, k.mane, 2.6);

    // Vartalo, kullattu ristivyö ja leveä turkiskaulus
    p.shape([[58, 40], [52, 76], [74, 82], [92, 74], [88, 40]], k.main, 3.4, k.ink, 0.35);
    p.line([[60, 44], [86, 73]], 7, k.ink); p.line([[60, 44], [86, 73]], 4, k.gold);
    p.oval(75, 63, 5.5, 5, k.gold, 2.2);
    fur(p, k, 74, 45, 25, 12);
    // Kultareunainen olkasuoja
    p.shape([[82, 40], [98, 46], [93, 58], [79, 51]], k.gold, 2.6, k.ink, 0.3);

    // Pää, tuima katse, parta ja pääkallokruunukypärä kultasarvilla
    head(p, k, 77, 23, 1.06);
    p.line([[74, 19], [82, 21], [91, 18]], 2.8, k.ink);
    beard(p, k, 84, 32, 1.08);
    // Leveät kaarevat sarvet kultarenkain
    horn(p, k, 58, 9, -1, 1.15); horn(p, k, 96, 8, 1, 1.15);
    p.line([[51, 3], [56, 10]], 3.6, k.gold); p.line([[102, 2], [97, 9]], 3.6, k.gold);
    // Luunvalkea petokallokypärä (korkea, selkeät silmäkuopat kultapannan yläpuolella)
    p.shape([
      [57, 18], [56, 0], [65, -12], [77, -15], [89, -12], [98, 0], [97, 18],
      [88, 14], [77, 18], [66, 14],
    ], k.horn, 3.2, k.ink, 0.45);
    p.oval(71, 0, 3.5, 3, k.ink); p.oval(84, 0, 3.5, 3, k.ink); // kallon silmäkuopat
    p.line([[77, 4], [77, 8]], 2.4, k.ink); // kallon nenäaukko
    // Taottu kultainen kruunupanta kallon alareunassa
    p.shape([[56, 18], [56, 10], [67, 13], [77, 6], [87, 13], [98, 10], [98, 18], [77, 21]], k.gold, 2.8, k.ink, 0.08);
    p.oval(77, 13, 3.4, 3.4, b.gem, 1.8);

    // Käsi kohottamassa kaksoiskirvestä
    arm(p, k, [[85, 51], [102, 54], [116, 40]], 11, k.skin);
    hand(p, k, 117, 39, 6);
    return;
  }

  // Noble: pystyyn nouseva valkoinen sotahevonen, kultapanssari, leveä kuninkaallinen viitta ja siipikruunukypärä
  const s = markTone(NOBLE_STEED[k.unitLook], k);
  const leg = (pts: Pt[], hoof: Pt, color: string): void => {
    p.line(pts, 12.5, k.ink); p.line(pts, 7, color);
    p.oval(hoof[0], hoof[1], 5.5, 4.2, k.ink);
    p.line([[hoof[0] - 3, hoof[1] - 2], [hoof[0] + 3, hoof[1] - 2]], 2.2, k.gold);
  };

  // Pitkä liehuva kultakerman värinen häntä (näkyy uljaasti viitan alta)
  p.shape([[38, 96], [22, 98], [8, 114], [14, 134], [25, 124], [34, 116], [42, 104]], s.mane, 3, k.ink, 0.78);
  p.line([[32, 102], [19, 112], [16, 126]], 1.8, k.ink);

  // Taemmat jalat (takajalka tukevasti maassa, taaempi etujalka kohotettuna)
  leg([[54, 108], [44, 126], [48, 145]], [50, 146], s.shade);
  leg([[118, 88], [138, 96], [146, 112]], [148, 114], s.shade);

  // Pystyyn nouseva, uljas valkoinen sotahevonen (korkea rinta ja kaareva kaula)
  p.within([
    [34, 96], [44, 82], [72, 82], [98, 72], [110, 46], [122, 28], [138, 24],
    [148, 32], [164, 50], [160, 61], [142, 56], [136, 74], [128, 98],
    [102, 114], [68, 116], [42, 114],
  ], s.coat, 3.6, () => {
    p.oval(78, 116, 52, 14, s.shade);
    p.oval(122, 94, 22, 16, s.shade);
    p.line([[118, 48], [122, 70]], 4, k.shine);
  }, 0.72, k.ink);

  // Uljas kultakerman harja ja pystyt korvat
  p.shape([[110, 66], [100, 50], [106, 32], [120, 18], [126, 28], [118, 44], [120, 58]], s.mane, 2.8, k.ink, 0.65);
  p.shape([[128, 26], [131, 13], [139, 25]], s.coat, 2.5, k.ink, 0.15);

  // Etummaiset jalat: vahva tukijalka keskellä ja sankariasentoon kohotettu etujalka!
  leg([[66, 108], [62, 127], [70, 146]], [73, 146], s.coat);
  leg([[110, 92], [136, 82], [150, 98]], [153, 100], s.coat);

  // Hevosen kultainen rintapanssari (peytral) ja kultainen otsapanssari
  p.within([[102, 72], [128, 62], [138, 78], [130, 102], [106, 104], [98, 88]], k.gold, 3, () => {
    p.line([[108, 72], [122, 68], [130, 82]], 4, k.shine);
    p.line([[102, 92], [118, 96], [132, 88]], 3.2, k.main);
  }, 0.35, k.ink);
  p.shape([[130, 32], [142, 22], [152, 30], [162, 49], [152, 50], [141, 38], [135, 46]], k.gold, 2.6, k.ink, 0.25);
  p.shape([[141, 23], [148, 9], [151, 25]], k.gold, 2.2, k.ink, 0.1); // otsapanssarin kultakärki
  p.oval(148, 41, 2.2, 2.6, k.ink); p.line([[152, 57], [160, 54]], 2, k.ink); // silmä ja suu
  p.line([[148, 52], [128, 58], [108, 62]], 2.4, k.gold); // kultaiset ohjakset

  // Kuninkaallinen pitkä loimi: joukkueen väri, kulta- ja valkoreuna sekä tähtimerkki
  p.within([
    [32, 90], [46, 78], [72, 80], [100, 72], [108, 88], [104, 114],
    [92, 122], [80, 114], [68, 124], [54, 115], [42, 122], [32, 110],
  ], k.main, 3.2, () => {
    for (const x of [52, 74, 94]) p.line([[x, 80], [x - 4, 118]], 2.2, k.dark);
    p.line([[30, 106], [42, 114], [54, 108], [68, 116], [80, 108], [92, 115], [106, 106]], 4.4, k.gold);
    p.line([[30, 112], [42, 119], [54, 113], [68, 121], [80, 113], [92, 120], [106, 111]], 2.8, s.wing);
    p.shape([[58, 88], [60, 94], [66, 95], [61, 98], [62, 104], [58, 100], [54, 104], [55, 98], [50, 95], [56, 94]], k.gold, 1.3, k.ink, 0);
  }, 0.25, k.ink);

  // Leveä liehuva kuninkaallinen viitta (jättää häntää ja loimen reunaa näkyviin!)
  p.shape([
    [66, 46], [36, 56], [10, 78], [14, 102], [40, 106], [66, 98], [86, 92], [88, 46],
  ], k.dark, 3.4, k.ink, 0.48);
  p.line([[14, 98], [40, 102], [66, 95], [82, 90]], 5, s.wing);
  p.line([[16, 93], [42, 97], [67, 90]], 2.6, k.gold);

  // Ratsastaja (Noble-komentaja kultahaarniskassa)
  p.line([[76, 82], [88, 95], [84, 112]], 12, k.ink);
  p.line([[76, 82], [88, 95], [84, 110]], 6.8, k.gold);
  p.oval(88, 113, 8, 4.5, k.gold, 2.4);

  // Tunika ja kiillotettu KULTAINEN rintahaarniska
  p.shape([[64, 44], [58, 82], [78, 88], [96, 81], [92, 44]], k.main, 3.2, k.ink, 0.35);
  p.within([[65, 46], [63, 68], [79, 76], [94, 68], [92, 46]], k.gold, 3, () => {
    p.line([[71, 48], [70, 66]], 4.5, k.shine);
    p.line([[79, 48], [79, 74]], 3, k.main);
  }, 0.3, k.ink);
  p.shape([[62, 46], [72, 40], [88, 40], [96, 46], [79, 56]], k.gold, 2.6, k.ink, 0.35);

  // Pää ja siipikruunukypärä
  head(p, k, 82, 28, 1.02);
  p.shape([[69, 34], [78, 38], [90, 37], [96, 34], [93, 43], [82, 47], [72, 42]], k.mane, 2.2, k.ink, 0.6);
  // Kypärän suuri valkoinen/kullattu siipi taaksepäin
  p.shape([
    [72, 20], [54, 4], [36, -6], [46, 8], [34, 10], [48, 17], [40, 22], [58, 24], [72, 26],
  ], s.wing, 2.8, k.ink, 0.45);
  p.line([[66, 20], [48, 8]], 1.8, k.gold);
  p.line([[64, 22], [48, 16]], 1.8, k.gold);
  // Kultainen kypärä + kolmikärkinen kruunu huipulla
  p.within([[62, 30], [61, 16], [69, 4], [82, 0], [95, 5], [101, 17], [99, 23], [83, 20], [74, 27]], k.gold, 3, () => {
    p.line([[70, 9], [67, 21]], 4.2, k.shine);
  }, 0.5, k.ink);
  p.shape([[67, 9], [65, -6], [75, 2], [82, -12], [89, 2], [99, -5], [97, 9], [82, 12]], k.gold, 2.6, k.ink, 0.08);
  p.oval(82, -10, 3.2, 3.2, s.gem, 1.8);

  // Kohotettu komentajan miekka etuviistoon ylös
  p.shape([[110, 34], [126, -16], [134, -25], [135, -12], [117, 37]], k.steel, 2.8, k.ink, 0.05);
  p.line([[116, 26], [129, -14]], 2.2, k.shine);
  p.line([[102, 34], [126, 41]], 6, k.ink); p.line([[103, 34], [125, 41]], 3.2, k.gold);
  p.oval(110, 44, 4.2, 4.2, k.gold, 2.2);

  // Kultapanssaroitu olkapää ja käsi
  p.shape([[86, 45], [102, 50], [97, 61], [83, 55]], k.gold, 2.6, k.ink, 0.3);
  arm(p, k, [[88, 56], [100, 56], [111, 40]], 10, k.gold);
  hand(p, k, 112, 39, 5.2);
}

// ---- Katapultti (Noble) ---- (laatikko 192 x 168, maa kohdassa 96, 152)
function catapult(p: Pen, k: Kit): void {
  if (k.brute) { trebuchet(p, k, 'loaded'); return; }
  const wood = k.wood;
  const wheel = (x: number, y: number, r: number): void => {
    p.oval(x, y, r, r, k.paper, 8, k.ink); p.oval(x, y, r, r, null, 3.6, wood);
    for (let i = 0; i < 4; i++) { const a = i * 0.785 + 0.2; rod(p, k, [x - Math.cos(a) * r * 0.85, y - Math.sin(a) * r * 0.85], [x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85], 2.2, wood); }
    p.oval(x, y, 6, 6, k.gold, 2.8);
  };
  wheel(52, 128, 18); wheel(150, 128, 18);       // takapyörät
  rod(p, k, [22, 122], [176, 118], 9, wood);       // takapuomi
  // Heittovarsi: kuppi vasemmalla takana, kivi valmiina
  rod(p, k, [112, 112], [38, 44], 7.5, wood);
  for (const t of [0.25, 0.5]) { const X = 112 - 74 * t, Y = 112 - 68 * t; p.line([[X - 6, Y + 6], [X + 6, Y - 6]], 6.5, k.ink); p.line([[X - 5, Y + 5], [X + 5, Y - 5]], 3, k.gold); }
  p.oval(33, 30, 15, 14, k.look === 'live' ? STONE : k.steel, 3.4); p.line([[26, 26], [34, 22]], 3, k.shine);
  p.shape([[14, 34], [20, 48], [36, 54], [50, 46], [52, 34], [40, 42], [26, 42]], k.leather, 3.4, k.ink, 0.5);
  // Pystypukki ja poikkipuu pehmusteineen
  rod(p, k, [104, 136], [122, 50], 8, wood); rod(p, k, [150, 132], [124, 52], 7, wood);
  p.shape([[110, 46], [136, 42], [138, 58], [112, 62]], k.main, 3.2, k.ink, 0.3);
  // Etupuoli: runko ja pyörät
  rod(p, k, [14, 138], [178, 134], 11, wood); p.line([[24, 137], [168, 133]], 1.8, k.ink);
  for (const x of [16, 177]) p.shape([[x - 7, 129], [x + 7, 128], [x + 7, 143], [x - 7, 144]], k.gold, 2.6, k.ink, 0.1);
  p.within([[68, 118], [84, 113], [100, 118], [98, 136], [84, 149], [70, 137]], k.paper, 3.2, () => { p.shape([[84, 108], [104, 108], [104, 131], [84, 131]], k.main, 0, k.ink, 0); p.shape([[62, 131], [84, 131], [84, 154], [62, 154]], k.main, 0, k.ink, 0); }, 0.4, k.ink);
  wheel(44, 138, 20); wheel(142, 138, 20);
  // Viiri pukin päässä
  p.line([[123, 46], [123, 8]], 3.4, k.ink);
  p.shape([[124, 8], [158, 17], [124, 28]], k.main, 3, k.ink, 0.2);
}

// ---- Vastapainolinko (Bruten katapultti) ---- (laatikko 208 x 212, maa kohdassa 106, 198)
const STONE = '#a89a84';
/** Varren kulma asteina vaakatasosta lepoasennosta (pitkä pää alhaalla takana) heiton loppuun (pitkä pää ylhäällä edessä). */
const SWING = [-37, -18, 4, 26, 48, 70, 90, 108] as const;
/** Montako asentoa varrella on laukaisun jälkeen. 0 = alhaalla, viimeinen = ylhäällä. */
export const SWINGS = SWING.length;

/** pose = varren asento, kun linko on tyhjä. 'loaded' = varsi alhaalla ja kivi lingossa. */
function trebuchet(p0: Pen, k: Kit, pose: number | 'loaded'): void {
  // Joka osalla on oma kynä, jotta runko pysyy täsmälleen samana varren liikkuessa.
  const pen = (seed: number): Pen => new Pen(p0.c, seed, k.ink, 0.7);
  const wood = k.wood, live = k.look === 'live', X = 112, Y = 50; // akseli
  const wheel = (p: Pen, x: number, y: number, r: number): void => {
    p.oval(x, y, r, r, wood, 4.2);
    for (const d of [-0.36, 0.34]) { const h = r * Math.sqrt(1 - d * d) * 0.9; p.line([[x - h, y + r * d], [x + h, y + r * d - 1]], 2.2, k.ink); }
    p.oval(x, y, 6.4, 6.4, k.steel, 2.8);
  };
  /** Köysisidos puun ympärillä. */
  const lash = (p: Pen, x: number, y: number, r: number, turn = 0): void => {
    for (const d of [-4.5, 0.5, 5.5]) {
      const ox = Math.cos(turn) * d, oy = Math.sin(turn) * d, ux = -Math.sin(turn) * r, uy = Math.cos(turn) * r;
      p.line([[x + ox - ux, y + oy - uy], [x + ox + ux, y + oy + uy]], 5.4, k.ink); p.line([[x + ox - ux * 0.9, y + oy - uy * 0.9], [x + ox + ux * 0.9, y + oy + uy * 0.9]], 2.6, k.horn);
    }
  };

  // Takapuoli: pyörät, puomi ja takimmainen A-pukki
  const back = pen(341);
  wheel(back, 56, 174, 18); wheel(back, 164, 174, 18);
  rod(back, k, [24, 166], [194, 163], 9, wood);
  rod(back, k, [84, 164], [124, 34], 8, live ? k.furDark : wood); rod(back, k, [172, 162], [118, 34], 8, live ? k.furDark : wood);

  // Heittovarsi: pitkässä päässä linko, lyhyessä roikkuu lohkare
  const arm = pen(342), a = ((pose === 'loaded' ? SWING[0] : SWING[pose]) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  const tip: Pt = [X - co * 108, Y - si * 108], butt: Pt = [X + co * 40, Y + si * 40], on = (d: number): Pt => [X - co * d, Y - si * d];
  const up = pose !== 'loaded' && pose >= SWINGS - 2; // heiton lopussa tyhjä linko lentää varren jatkeeksi
  const bag: Pt = pose === 'loaded' ? [tip[0] + 10, tip[1] + 26] : up ? [tip[0] + 22, tip[1] - 8 + (pose === SWINGS - 1 ? 14 : 0)] : [tip[0] + 3, tip[1] + 24];
  for (const d of [-7, 7]) { const side: Pt = up ? [bag[0], bag[1] + d * 0.6] : [bag[0] + d, bag[1]]; arm.line([tip, side], 3, k.ink, 0); }
  if (pose === 'loaded') {
    arm.oval(bag[0], bag[1] + 2, 15, 14, live ? STONE : k.steel, 3.4); arm.line([[bag[0] - 7, bag[1] - 3], [bag[0] + 1, bag[1] - 7]], 3, k.shine);
    arm.shape([[bag[0] - 18, bag[1] + 1], [bag[0] - 13, bag[1] + 15], [bag[0] + 1, bag[1] + 20], [bag[0] + 14, bag[1] + 15], [bag[0] + 18, bag[1] + 1], [bag[0] + 8, bag[1] + 9], [bag[0] - 8, bag[1] + 9]], k.leather, 3, k.ink, 0.5);
  } else arm.shape(up ? [[bag[0] - 5, bag[1] - 7], [bag[0] + 6, bag[1] - 4], [bag[0] + 7, bag[1] + 6], [bag[0] - 4, bag[1] + 7]] : [[bag[0] - 9, bag[1] - 3], [bag[0] + 9, bag[1] - 3], [bag[0] + 6, bag[1] + 8], [bag[0] - 6, bag[1] + 8]], k.leather, 3, k.ink, 0.5);
  rod(arm, k, butt, on(46), 12, wood); rod(arm, k, on(40), tip, 8, wood); // runkotukki ja ohuempi kärki
  lash(arm, ...on(43), 9, a); lash(arm, ...on(76), 7, a);
  // Vastapaino: köysiin sidottu lohkare riippuu aina suoraan alaspäin
  const [wx, wy] = [butt[0], butt[1] + 33];
  for (const d of [-11, 11]) arm.line([butt, [wx + d, wy - 12]], 5, k.ink, 0);
  arm.within([[wx - 25, wy + 6], [wx - 21, wy - 12], [wx - 8, wy - 20], [wx + 12, wy - 22], [wx + 20, wy - 9], [wx + 27, wy + 2], [wx + 18, wy + 19], [wx - 2, wy + 24], [wx - 17, wy + 19]], live ? '#8f8677' : k.steel, 4, () => {
    if (live) { arm.oval(wx + 12, wy + 14, 20, 12, 'rgba(48,34,22,.28)'); arm.line([[wx - 14, wy - 8], [wx - 4, wy - 14]], 4, 'rgba(255,255,255,.45)'); }
    for (const d of [-1, 1]) for (const [w, color] of [[6.4, k.ink], [3, k.horn]] as const) arm.line([[wx - d * 12, wy - 26], [wx + d * 3, wy], [wx + d * 22, wy + 24]], w, color);
    arm.line([[wx + 14, wy - 12], [wx + 18, wy - 4], [wx + 15, wy + 3]], 2, k.ink); arm.line([[wx - 19, wy - 2], [wx - 14, wy + 4]], 2, k.ink); // halkeamia
  }, 0.08, k.ink);
  arm.oval(butt[0], butt[1], 5, 5, k.steel, 2.8);

  // Etupuoli: A-pukki karkeista hirsistä, poikkipuu ja akseli
  const front = pen(343);
  // Hirret menevät huipulla ristiin, ja niiden päät on veistetty teräviksi
  for (const d of [1, -1]) {
    rod(front, k, [112 - d * 48, 178], [112 + d * 4, 40], 10, wood);
    front.shape([[112 + d * 10, 42], [112 + d * 14, 18], [112 - d * 2, 36]], k.horn, 3, k.ink, 0.1);
  }
  rod(front, k, [74, 130], [152, 128], 7.5, wood);
  lash(front, 84, 130, 8, 0.1); lash(front, 141, 128, 8, -0.1);
  front.oval(X, Y, 9, 9, k.steel, 3.4); front.oval(X, Y, 3, 3, k.ink);
  // Runko, piikkikeula, joukkueen värinen talja ja sarvikallo
  rod(front, k, [14, 180], [188, 176], 12, wood); front.line([[26, 179], [178, 175]], 1.8, k.ink);
  for (const [y, d] of [[168, 11], [177, 17]] as const) front.shape([[187, y - 3], [187 + d, y + 1], [187, y + 8]], k.steel, 2.8, k.ink, 0);
  front.shape([[84, 132], [140, 130], [142, 160], [134, 152], [127, 168], [118, 156], [110, 172], [103, 157], [94, 165], [90, 152], [82, 158]], k.main, 3.2, k.ink, 0.2);
  front.save(0.92, 9, 10, () => {
    horn(front, k, 102, 140, -1, 0.86); horn(front, k, 122, 140, 1, 0.86);
    front.shape([[99, 140], [104, 132], [120, 132], [125, 140], [122, 150], [117, 153], [117, 160], [107, 160], [107, 153], [102, 150]], k.horn, 3, k.ink, 0.4);
    front.oval(107, 144, 3, 3.6, k.ink); front.oval(117, 144, 3, 3.6, k.ink);
  });
  wheel(front, 46, 178, 21); wheel(front, 156, 178, 21);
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
  c.fillStyle = live ? teamColor('rgba(63,116,189,.34)') : 'rgba(111,128,144,.2)'; c.fill(path);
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
    f.translate(4, 5 + dy); TROOPS[kind](new Pen(f, 330, k.ink, 0.7), k);
  }, 0.94);
}
/** Bruten lingon varsi heiton eri vaiheissa, 0 = alhaalla ja tyhjänä. */
export function drawSwing(c: Ctx, pose: number, look: UnitLook, dy: number): void {
  const k = kit(look, 'brute');
  haloed(c, look, (f) => { f.translate(4, 5 + dy); trebuchet(new Pen(f, 330, k.ink, 0.7), k, pose); }, 0.94);
}
