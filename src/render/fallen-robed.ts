// Loitsijoiden, oppilaan ja vakoojan kaatuneet (fallen.ts). Kaapu valahtaa maahan veltoksi, taikavalot ovat sammuneet.
import type { Faction, UnitKind } from '../sim/types';
import { dull, type Fallen } from './fallen';
import { ground, laid, legs, limpArm } from './fallen-parts';
import type { Pen, Pt } from './pen';
import { beard, fur, hand, rod, type Kit } from './troops';

const own = (k: Kit): boolean => k.unitLook === 'own';
const star = (p: Pen, x: number, y: number, r: number, color: string, w = 0): void => {
  const pts: Pt[] = [];
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.3, d = i % 2 ? r * 0.42 : r; pts.push([x + Math.sin(a) * d, y - Math.cos(a) * d]); }
  p.shape(pts, color, w, p.ink, 0);
};
/** Levälleen valahtanut kaapu: helma vasemmalla, alareuna varjossa. */
function drape(p: Pen, k: Kit, pts: Pt[], color: string, dark: string, inside: () => void, round = 0.45): void {
  p.within(pts, color, 3.6, () => { p.shape([[0, 72], [40, 70], [70, 66], [110, 68], [110, 140], [0, 140]], dark, 0, k.ink, 0.4); inside(); }, round, k.ink);
}
/** Laskokset. */
const folds = (p: Pen, k: Kit, ...ls: Pt[][]): void => { for (const l of ls) p.line(l, 2, k.ink); };
/** Leveä hiha: keskiviiva a -> b, suu kohdassa b ja käsi sen ulkopuolella. */
function sleeve(p: Pen, k: Kit, a: Pt, b: Pt, color: string, trim: string, w = 12, reach = 4): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
  const q = (t: number, s: number): Pt => [a[0] + ux * t - uy * s, a[1] + uy * t + ux * s];
  const h = q(l + reach, 0); hand(p, k, h[0], h[1], 5.6);
  p.shape([q(-3, -6), q(l * 0.5, -w * 0.7), q(l, -w), q(l + 2, 0), q(l - 2, w), q(l * 0.45, w * 0.8), q(-3, 7)], color, 3, k.ink, 0.4);
  p.line([q(l - 2, -w + 3), q(l - 1, 0), q(l - 4, w - 3)], 3.4, trim);
}
/** Sammunut sauvan pallo. */
const orb = (p: Pen, k: Kit, x: number, y: number, r: number): void => { p.oval(x, y, r, r, dull('#6d5a86'), 3, k.ink); p.line([[x - r * 0.55, y - r * 0.1], [x - r * 0.1, y - r * 0.55]], 2.2, dull('#a08fb5')); };

// ---- Loitsija ----
function sorcerer(p: Pen, k: Kit): void {
  if (k.brute) { // šamaani selällään, kallo valahtanut silmille ja oksasauva vierellä
    ground(p, 88, 66, 78, 34);
    legs(p, k, [[40, 54], [26, 50], [16, 52]], k.skin); legs(p, k, [[40, 70], [26, 74], [17, 78]], k.skin, 1);
    limpArm(p, k, [[86, 46], [74, 32], [84, 18]], k.skin, 7);
    drape(p, k, [[96, 47], [70, 37], [34, 24], [38, 34], [25, 38], [34, 47], [20, 55], [33, 63], [22, 73], [35, 78], [28, 90], [44, 89], [70, 82], [96, 74]], k.main, k.dark, () => {
      p.line([[38, 22], [41, 42], [39, 62], [42, 94]], 4.6, k.horn);
      for (const y of [34, 47, 60, 73, 84]) p.shape([[41, y - 4], [49, y], [41, y + 4]], k.horn, 0);
      folds(p, k, [[86, 56], [72, 53], [58, 54]], [[84, 70], [70, 72], [56, 76]]);
    }, 0.12);
    laid(p, 94, 60, 0, () => { fur(p, k, 0, 0, 25, 15); for (const [x, y] of [[-12, 13], [-4, 17], [4, 17], [12, 13]] as Pt[]) p.shape([[x - 2.6, y - 3], [x + 2.6, y - 3], [x, y + 7]], k.horn, 1.6, k.ink, 0); });
    laid(p, 112, 58, 0.14, () => {
      for (const d of [-1, 1] as const) {
        const ls: Pt[][] = [[[d * 12, -22], [d * 21, -34], [d * 23, -50], [d * 18, -63]], [[d * 21, -36], [d * 31, -43], [d * 34, -55]], [[d * 22, -48], [d * 11, -56]]];
        for (const l of ls) p.line(l, 8, k.ink); for (const l of ls) p.line(l, 3.8, k.horn);
      }
      p.shape([[-25, 18], [-25, -4], [-18, -22], [0, -30], [18, -22], [25, -4], [23, 14], [12, 18], [-14, 18]], k.fur, 3.4, k.ink, 0.5);
      p.oval(0, 2, 16, 16, k.skin, 3); beard(p, k, 0, 9, 1.2);
      p.shape([[-18, 2], [-16, -16], [-6, -26], [8, -26], [17, -16], [19, 1], [10, 9], [0, 11], [-9, 9]], k.horn, 3, k.ink, 0.5);
      p.oval(-7, -8, 3.8, 4.6, k.ink); p.oval(8, -8, 3.8, 4.6, k.ink); p.line([[-2, 4], [-1, 1]], 1.8, k.ink); p.line([[3, 4], [2, 1]], 1.8, k.ink);
    });
    const st: Pt[] = [[18, 110], [52, 106], [88, 113], [118, 110]];
    p.line(st, 9.5, k.ink);
    const fork: Pt[][] = [[[116, 110], [126, 98], [142, 97], [153, 103]], [[116, 110], [128, 123], [144, 123], [154, 116]]];
    for (const l of fork) p.line(l, 8.5, k.ink); p.line(st, 5, k.wood); for (const l of fork) p.line(l, 4.2, k.wood);
    orb(p, k, 136, 110, 10);
    p.line([[104, 112], [96, 119], [88, 119]], 2, k.ink); p.shape([[90, 115], [78, 114], [72, 120], [80, 125]], k.main, 2.2, k.ink, 0.5);
    limpArm(p, k, [[86, 74], [80, 90], [90, 101]], k.skin, 7);
    return;
  }
  // Noble: sauva jäi alle, hattu valahti kasvoille ja parta levisi rinnalle
  ground(p, 88, 68, 76, 34);
  rod(p, k, [22, 108], [136, 36], 3.6);
  p.c.save(); p.c.translate(136, 36); p.c.rotate(1.01);
  p.shape([[0, 2], [-15, -6], [-19, -23], [-10, -37], [-11, -21], [0, -11], [11, -21], [11, -37], [20, -23], [15, -6]], k.gold, 2.8, k.ink, 0.5); p.c.restore();
  legs(p, k, [[36, 58], [24, 54], [16, 54]], k.dark); legs(p, k, [[36, 76], [24, 80], [17, 84]], k.dark, 1);
  sleeve(p, k, [84, 50], [72, 26], k.main, k.gold);
  drape(p, k, [[96, 49], [74, 41], [46, 30], [26, 26], [22, 42], [26, 54], [21, 68], [26, 82], [22, 98], [44, 96], [72, 86], [96, 78]], k.main, k.dark, () => {
    p.shape([[100, 55], [18, 48], [16, 78], [100, 71]], k.paper, 2.4, k.ink, 0.1);
    p.line([[29, 22], [26, 42], [30, 56], [25, 70], [30, 84], [26, 102]], 5.5, k.gold);
    star(p, 44, 39, 6, k.gold); star(p, 46, 88, 5.5, k.gold); folds(p, k, [[84, 80], [70, 80], [58, 84]]);
  });
  sleeve(p, k, [86, 76], [92, 100], k.main, k.gold);
  laid(p, 112, 63, -0.1, () => {
    p.oval(0, 0, 17, 16, k.skin, 3.2);
    p.shape([[-18, 2], [-8, 9], [4, 8], [18, 4], [19, 18], [8, 30], [5, 46], [-5, 34], [-16, 20]], k.paper, 2.8, k.ink, 0.55);
    p.line([[-4, 14], [0, 30]], 1.7, k.ink); p.line([[7, 13], [5, 28]], 1.7, k.ink);
    p.c.scale(-0.9, 0.9); p.c.translate(-62, -42);
    p.shape([[42, 42], [48, 18], [47, -2], [36, -14], [22, -12], [32, -27], [52, -25], [66, -6], [76, 18], [84, 41], [62, 46]], k.main, 3.4, k.ink, 0.6);
    star(p, 62, 14, 7, k.gold, 1.6); star(p, 52, -12, 4.6, k.gold, 1.2);
    p.line([[43, 37], [62, 41], [82, 36]], 7.5, k.ink); p.line([[43, 37], [62, 41], [82, 36]], 4, k.gold);
    p.shape([[25, 47], [42, 38], [62, 42], [84, 37], [101, 43], [84, 50], [62, 53], [42, 51]], k.main, 3.2, k.ink, 0.8);
  });
  orb(p, k, 150, 100, 9.5); // vieri irti sauvasta
}

// ---- Velhon oppilas ---- Pienempi kuin muut, huppu kokonaan kasvojen päällä.
function apprentice(p: Pen, k: Kit): void {
  const hood = k.brute ? k.furDark : k.main;
  if (k.brute) { // vatsallaan, kädet eteen heittyneinä
    ground(p, 74, 60, 60, 27);
    legs(p, k, [[40, 52], [28, 46], [20, 40]], k.leather, -1, k.mane, 6); legs(p, k, [[40, 68], [28, 70], [18, 68]], k.leather, 1, k.mane, 6);
    sleeve(p, k, [76, 46], [96, 24], k.main, k.leather, 11, 2);
    drape(p, k, [[86, 46], [66, 38], [44, 33], [31, 30], [34, 46], [29, 58], [34, 72], [29, 86], [48, 83], [68, 78], [86, 72]], k.main, k.dark, () => {
      p.line([[37, 26], [39, 46], [35, 58], [39, 72], [35, 90]], 5, k.fur);
      p.shape([[50, 42], [61, 43], [60, 54], [49, 53]], k.fur, 2.2, k.ink, 0); for (const d of [46, 50]) p.line([[58, d], [64, d]], 1.6, k.ink);
      folds(p, k, [[78, 62], [64, 61], [50, 64]]);
    });
    laid(p, 98, 58, 0.2, () => {
      p.shape([[-8, -25], [-18, -38], [-12, -52], [4, -60], [18, -56], [10, -50], [4, -42], [8, -27]], hood, 3.2, k.ink, 0.65); p.oval(20, -55, 5, 5, k.horn, 2.4);
      p.shape([[-21, 19], [-25, 0], [-20, -18], [-7, -29], [9, -29], [21, -18], [25, 0], [21, 19], [9, 23], [-9, 23]], hood, 3.4, k.ink, 0.6);
      p.line([[-20, 17], [-9, 21], [9, 21], [20, 17]], 4, k.main);
      for (const [a, b] of [[-12, -10], [-1, -18], [10, -8], [0, 2], [-13, 6], [13, 7]] as Pt[]) p.line([[a, b], [a - 2, b + 7]], 2, k.fur);
    });
    sleeve(p, k, [78, 72], [98, 92], k.main, k.leather, 11, 2);
    p.line([[60, 104], [90, 100], [118, 102]], 8, k.ink); for (const y of [93, 111]) p.line([[116, 102], [130, y]], 7, k.ink);
    p.line([[61, 104], [90, 100], [118, 102]], 3.8, k.wood); for (const y of [93, 111]) p.line([[116, 102], [129, y]], 3, k.wood);
    return;
  }
  // Noble: selällään, käsi rinnalla ja sauva yläpuolella
  ground(p, 74, 60, 60, 27);
  rod(p, k, [54, 20], [106, 13], 3); p.oval(108, 13, 4.6, 5.4, k.gold, 2.4);
  legs(p, k, [[40, 54], [28, 52], [19, 54]], k.dark, -1, k.mane, 6); legs(p, k, [[40, 68], [30, 78], [20, 80]], k.dark, 1, k.mane, 6);
  sleeve(p, k, [74, 48], [64, 29], k.main, k.gold, 11, 3);
  drape(p, k, [[86, 46], [66, 40], [46, 34], [30, 35], [33, 48], [28, 60], [34, 72], [32, 88], [50, 84], [68, 79], [86, 73]], k.main, k.dark, () => {
    p.line([[36, 30], [38, 48], [33, 60], [39, 72], [37, 92]], 4.4, k.gold); star(p, 52, 50, 7, k.gold); folds(p, k, [[60, 76], [52, 72], [46, 73]]);
  });
  laid(p, 98, 60, -0.12, () => {
    p.shape([[8, -24], [18, -38], [30, -42], [42, -34], [46, -20], [36, -26], [28, -26], [20, -16]], hood, 3.2, k.ink, 0.65); p.oval(47, -17, 4.8, 4.8, k.gold, 2.2);
    p.oval(0, 4, 17, 16, k.skin, 3.2);
    p.shape([[-21, 20], [-25, 0], [-20, -18], [-7, -29], [9, -29], [21, -18], [25, 0], [21, 20], [14, 11], [0, 8], [-14, 11]], hood, 3.4, k.ink, 0.5);
    p.line([[-20, 18], [-14, 10], [0, 7], [14, 10], [20, 18]], 6.5, k.ink); p.line([[-20, 18], [-14, 10], [0, 7], [14, 10], [20, 18]], 3.2, k.gold);
    star(p, 0, -12, 8, k.gold);
  });
  sleeve(p, k, [80, 74], [61, 64], k.main, k.gold, 10, 3);
}

// ---- Vakooja (Noble) ---- Kyljellään polvet koukussa, viitta levällään selän takana ja tikari irronneena.
function spy(p: Pen, k: Kit): void {
  const dark = dull('#3b4152');
  ground(p, 84, 62, 70, 30);
  // Viitan lieve yläpuolella, joukkueen väri vuorissa
  p.within([[92, 46], [74, 30], [50, 14], [44, 24], [26, 22], [32, 36], [20, 46], [44, 60], [80, 62]], k.main, 3.4, () => folds(p, k, [[82, 46], [62, 34], [48, 26]], [[70, 52], [50, 44], [36, 40]]), 0.5, k.ink);
  legs(p, k, [[48, 62], [30, 60], [28, 78], [18, 84]], dark, 1, k.ink); legs(p, k, [[50, 72], [38, 84], [26, 98]], dark, 1, k.ink);
  limpArm(p, k, [[90, 72], [112, 88], [132, 86]], dark);
  p.within([[98, 48], [78, 44], [54, 50], [40, 60], [42, 78], [60, 82], [80, 80], [98, 76]], dark, 3.6, () => { p.shape([[104, 66], [80, 68], [36, 70], [36, 90], [104, 90]], k.main, 2.6, k.ink, 0.2); folds(p, k, [[84, 56], [68, 56], [56, 60]]); }, 0.5, k.ink);
  laid(p, 112, 60, 0.2, () => {
    p.shape([[-23, 22], [-28, -2], [-17, -24], [-2, -38], [-3, -27], [15, -19], [23, -1], [19, 17], [0, 26]], dark, 3.6, k.ink, 0.6);
    p.within([[-9, 14], [-12, 1], [-4, -9], [9, -9], [18, 2], [15, 14], [4, 20]], k.skin, 2.8, () => p.shape([[-16, -4], [4, -3], [22, -4], [22, 6], [12, 8], [5, 4], [-3, 8], [-16, 7]], k.ink, 0, k.ink, 0.5), 0.6, k.ink); // naamio ilman silmiä
    p.line([[-19, 22], [0, 30], [19, 21]], 8, k.ink); p.line([[-18, 22], [0, 29], [18, 21]], 4.2, k.main); p.oval(0, 30, 4.2, 4.2, k.gold, 2.2);
  });
  p.c.save(); p.c.translate(146, 98); p.c.rotate(0.35);
  p.shape([[5, -5], [24, -4], [33, 0], [24, 4], [5, 5]], k.steel, 2.6, k.ink, 0.1); p.line([[4, -9], [4, 9]], 5, k.ink); p.line([[4, -7.5], [4, 7.5]], 2, k.gold); rod(p, k, [1, 0], [-6, 0], 2.4, k.leather); p.c.restore();
}

// ---- Säävelho (Noble) ---- Hopeaviitta allaan, huppu silmillä ja parta sivulle lennähtäneenä.
function weatherMage(p: Pen, k: Kit): void {
  const silver = dull(own(k) ? '#dfe8ee' : '#d4d0cc');
  ground(p, 86, 66, 76, 34);
  p.within([[98, 50], [80, 26], [56, 12], [48, 22], [30, 16], [30, 34], [14, 42], [24, 60], [12, 78], [30, 92], [60, 92], [98, 76]], silver, 3.4, () => folds(p, k, [[84, 40], [66, 30], [52, 26]], [[50, 40], [36, 32]], [[30, 78], [22, 78]]), 0.5, k.ink);
  legs(p, k, [[42, 60], [28, 56], [18, 58]], k.dark); legs(p, k, [[42, 78], [28, 84], [20, 90]], k.dark, 1);
  drape(p, k, [[98, 51], [76, 47], [50, 42], [34, 40], [36, 54], [30, 66], [36, 78], [33, 95], [54, 92], [76, 86], [98, 79]], k.main, k.dark, () => {
    p.line([[39, 36], [41, 54], [35, 66], [41, 78], [38, 100]], 6, silver);
    p.line([[50, 58], [56, 50], [64, 54], [60, 60], [56, 58]], 2.8, silver); p.line([[50, 84], [56, 74], [64, 77], [60, 83]], 2.8, silver);
    p.line([[78, 44], [75, 64], [80, 90]], 7, k.ink); p.line([[78, 46], [75, 64], [80, 88]], 3.6, silver);
  });
  sleeve(p, k, [88, 54], [78, 28], k.main, silver);
  laid(p, 114, 63, 0.08, () => {
    p.shape([[-23, 19], [-28, 1], [-22, -19], [-32, -32], [-18, -30], [0, -33], [16, -24], [23, -7], [19, 13], [6, 22], [-10, 24]], k.main, 3.4, k.ink, 0.6);
    p.oval(0, 2, 16, 15, k.skin, 3);
    p.shape([[-15, 5], [-5, 11], [6, 10], [18, 6], [26, 16], [34, 34], [22, 32], [8, 30], [-8, 24]], dull('#c3ced8'), 2.8, k.ink, 0.6); p.line([[2, 17], [14, 23], [24, 27]], 1.8, k.ink);
    p.shape([[-20, 4], [-15, -11], [0, -17], [14, -11], [20, 3], [0, 0]], k.dark, 2.8, k.ink, 0.5);
    p.line([[-20, 5], [0, 1], [20, 5]], 6.5, k.ink); p.line([[-19, 5], [0, 1], [19, 5]], 3.4, silver);
    p.shape([[0, -8], [6, -1], [1, 7], [-5, 0]], dull('#8fdcff'), 2.4, k.ink, 0.1);
  });
  rod(p, k, [44, 112], [164, 98], 3.6, silver); // pilvi on haihtunut
  sleeve(p, k, [88, 78], [106, 98], k.main, silver, 11);
}

// ---- Manaaja (Brute) ---- Kädet levällään, kallonaamio pimeänä ja sirppisauva vierellä.
function necromancer(p: Pen, k: Kit): void {
  const black = dull(own(k) ? '#2f3a35' : '#33302c'), bone = k.horn;
  ground(p, 88, 64, 80, 34);
  legs(p, k, [[40, 52], [26, 46], [16, 44]], k.leather); legs(p, k, [[40, 72], [26, 72], [16, 74]], k.leather, 1);
  sleeve(p, k, [88, 46], [100, 22], black, k.main, 13);
  drape(p, k, [[98, 46], [76, 38], [38, 20], [40, 30], [26, 32], [34, 42], [20, 50], [34, 58], [22, 68], [34, 75], [24, 88], [38, 88], [40, 98], [72, 82], [98, 74]], black, black, () => {
    p.shape([[104, 53], [16, 44], [16, 76], [104, 67]], k.main, 2.6, k.ink, 0.1);
    p.line([[42, 60], [52, 54], [42, 49], [36, 55]], 2.4, k.paper);
    folds(p, k, [[68, 46], [54, 40], [44, 36]], [[68, 76], [54, 80], [46, 84]]);
  }, 0.12);
  p.line([[74, 36], [70, 60], [75, 84]], 7.5, k.ink); p.line([[74, 38], [70, 60], [75, 82]], 4, k.leather);
  laid(p, 114, 60, -0.16, () => {
    p.shape([[-21, 25], [-28, 1], [-22, -23], [-9, -40], [-16, -56], [2, -44], [17, -31], [26, -10], [24, 11], [15, 25], [0, 30]], black, 3.6, k.ink, 0.5);
    p.line([[-14, 20], [-19, 1], [-14, -17], [-4, -28], [8, -28], [19, -15], [21, 4]], 4.6, k.main);
    p.shape([[-14, -4], [-12, -18], [0, -25], [14, -21], [21, -8], [19, 4], [13, 8], [12, 20], [-4, 20], [-5, 8], [-12, 5]], bone, 3, k.ink, 0.45);
    p.oval(-1, -5, 5.4, 6.4, k.ink); p.oval(13, -5, 4.8, 5.8, k.ink);
    p.shape([[5, 2], [8, 8], [4, 8]], k.ink, 0); for (const d of [-1, 3, 7, 11]) p.line([[d, 12], [d, 20]], 1.8, k.ink); p.line([[-4, 13], [13, 13]], 1.8, k.ink);
    for (const d of [-10, -2, 6]) p.shape([[d - 3, 28], [d + 3, 28], [d, 36]], bone, 1.8, k.ink, 0);
  });
  const st: Pt[] = [[32, 110], [66, 105], [104, 111], [142, 106]]; // sauva
  p.shape([[138, 109], [146, 122], [160, 132], [178, 132], [164, 123], [156, 113], [154, 105]], k.steel, 3, k.ink, 0.6);
  p.line(st, 9.5, k.ink); p.line(st, 5, dull('#5d4a3a'));
  p.shape([[156, 93], [172, 93], [183, 100], [183, 112], [173, 120], [159, 118], [155, 113], [146, 113], [146, 99], [154, 98]], bone, 3.2, k.ink, 0.45);
  for (const y of [100, 111]) p.oval(165, y, 5, 4.6, k.ink); for (const y of [102, 106, 110]) p.line([[147, y], [152, y]], 1.7, k.ink);
  sleeve(p, k, [88, 74], [80, 96], black, k.main, 13);
}

/** tilt kiertää koko ruumista, ettei kenttä näytä leimatulta. */
const box = (draw: Fallen['draw'], w = 196, h = 126, ax = 90, ay = 64, tilt = 0): Fallen => ({ w, h, ax, ay, draw: (p, k) => { p.c.save(); p.c.translate(ax, ay); p.c.rotate(tilt); p.c.translate(-ax, -ay); draw(p, k); p.c.restore(); } });
export const FALLEN_ROBED: Partial<Record<UnitKind, Partial<Record<Faction, Fallen>>>> = {
  sorcerer: { brute: box(sorcerer, 196, 138, 90, 64, -0.05), noble: box(sorcerer, 204, 130, 90, 66, 0.05) },
  apprentice: { brute: box(apprentice, 168, 128, 76, 64, -0.16), noble: box(apprentice, 168, 128, 76, 60, 0.12) },
  spy: { noble: box(spy, 192, 118, 88, 62) },
  necromancer: { brute: box(necromancer, 196, 142, 90, 70, -0.1) },
  weatherMage: { noble: box(weatherMage, 180, 132, 88, 66, 0.07) },
};
