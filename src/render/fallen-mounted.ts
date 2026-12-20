// Ratsukoiden, kentaurin, lähetin ja griippiratsastajan kaatuneet (fallen.ts): ratsu kyljellään ja ratsastaja pudonneena sen edessä.
import type { Faction, UnitKind } from '../sim/types';
import { dull, type Fallen } from './fallen';
import { ground, laid, legs, limpArm, trunk } from './fallen-parts';
import type { Pen, Pt } from './pen';
import { beard, fur, helmet, horn, plate, rod, type Kit } from './troops';

// ---- Yhteiset osat ----
/** Osa omassa koordinaatistossaan. sy < 0 peilaa pystysuunnassa: ratsun selkä katsojaan ja jalat poispäin. */
function put(p: Pen, x: number, y: number, rot: number, draw: () => void, sx = 1, sy = sx): void {
  p.c.save(); p.c.translate(x, y); p.c.rotate(rot); p.c.scale(sx, sy); draw(); p.c.restore();
}
/** Eläimen värit. cuff = vuohiskarvat. */
interface Hide { coat: string; shade: string; mane: string; hoof: string; cuff?: string }
/** Eläimen veltto jalka ja kavio tai käpälä. */
function shank(p: Pen, k: Kit, pts: Pt[], color: string, foot: string, w = 8, rx = 5.5, ry = 5): void {
  p.line(pts, w + 5.5, k.ink); p.line(pts, w, color);
  const [x, y] = pts[pts.length - 1]!; p.oval(x, y + 2, rx, ry, foot, 2.6, k.ink);
}
const HIND: [Pt[], Pt[]] = [[[-20, 12], [-26, 32], [-40, 44]], [[-34, 6], [-46, 24], [-62, 32]]];
const FORE: [Pt[], Pt[]] = [[[42, 6], [62, 20], [76, 30]], [[30, 12], [44, 32], [58, 44]]];
/** Samat jalat polvista koukussa. */
const BENT: [[Pt[], Pt[]], [Pt[], Pt[]]] = [[[[-20, 12], [-32, 32], [-16, 42]], [[-36, 6], [-54, 22], [-42, 40]]], [[[42, 4], [66, 16], [60, 34]], [[30, 12], [48, 30], [36, 46]]]];
/** Hevonen kyljellään: ruumiin keskikohta (0, 0), jalat suorina kohti +y:tä ja kaula maata pitkin oikealle. Silmä jää otsaharjan alle. neck = false: kentaurin ruumis. */
function downedHorse(p: Pen, k: Kit, h: Hide, gear: () => void, neck = true, face = (): void => {}, [hind, fore] = [HIND, FORE]): void {
  p.shape([[-40, -12], [-56, -14], [-70, -4], [-78, 14], [-68, 10], [-62, 18], [-54, 4], [-42, 2]], h.mane, 2.8, k.ink, 0.7); p.line([[-46, -6], [-58, -4], [-67, 5]], 1.8, k.ink);
  [hind, fore].forEach((pair) => pair.forEach((pts, i) => {
    shank(p, k, pts, i ? h.coat : h.shade, h.hoof);
    const [x, y] = pts[2]!;
    if (h.cuff) p.shape([[x - 8, y - 9], [x + 7, y - 9], [x + 9, y + 2], [x + 3, y - 1], [x - 2, y + 3], [x - 5, y - 1], [x - 10, y + 2]], h.cuff, 2.4, k.ink, 0.1);
  }));
  const back: Pt[] = [[-46, 4], [-45, -12], [-26, -22], [6, -19], [32, -22]], belly: Pt[] = [[30, 20], [4, 18], [-24, 21], [-40, 16]];
  p.within([...back, ...(neck ? [[52, -23], [72, -27], [88, -22], [100, -11], [110, -1], [111, 9], [103, 15], [94, 12], [86, 14], [76, 10], [69, 2], [60, -2], [48, 10]] as Pt[] : [[50, -20], [60, -6], [58, 8], [46, 16]] as Pt[]), ...belly], h.coat, 3.6, () => {
    p.oval(-6, 24, 50, 10, h.shade); p.line([[-30, -4], [-20, 8], [-24, 20]], 2, h.shade);
  }, 0.7, k.ink);
  gear();
  if (!neck) return;
  p.shape([[30, -17], [36, -29], [50, -35], [64, -35], [76, -31], [88, -22], [90, -8], [83, -5], [76, -16], [66, -14], [60, -20], [52, -13], [46, -19], [38, -12]], h.mane, 2.6, k.ink, 0.5);
  p.line([[42, -23], [56, -27], [70, -25]], 1.7, k.ink); p.line([[107, 9], [96, 8]], 1.8, k.ink); p.line([[102, 0], [104, 3]], 1.8, k.ink); p.line([[91, -19], [95, -4], [90, 9]], 4.6, k.ink); p.line([[91, -19], [95, -4], [90, 9]], 2, k.leather); // suu, sierain ja suitset
  face();
  p.shape([[70, -26], [64, -43], [82, -27]], h.coat, 2.6, k.ink, 0.2); // korva
}
/** Satulaloimi ruumiin yli: kultareuna tai luuraita. */
function rug(p: Pen, k: Kit, pts: Pt[], trim: Pt[], color: string, w = 4): void { p.within(pts, k.main, 3, () => p.line(trim, w, color), 0.25, k.ink); }

interface Rider { leg: string; boot?: string; sleeve: string; legs: [Pt[], Pt[]]; toes?: [1 | -1, 1 | -1]; arms: [Pt[], Pt[]]; body?: () => void; head: () => void; tilt?: number }
/** Pudonnut ratsastaja selällään: helma (0, 0), hartiat (44, 0), pää (62, 2). arms[0] jää vartalon alle, arms[1] tulee päälle. */
function rider(p: Pen, k: Kit, x: number, y: number, rot: number, r: Rider, s = 1): void {
  put(p, x, y, rot, () => {
    r.legs.forEach((pts, i) => legs(p, k, pts, r.leg, r.toes?.[i] ?? (i ? 1 : -1), r.boot));
    limpArm(p, k, r.arms[0], r.sleeve);
    if (r.body) r.body(); else trunk(p, k, 0, 0);
    laid(p, 62, 2, r.tilt ?? 0.16, () => { p.oval(0, 0, 17, 16, k.skin, 3.2); r.head(); });
    limpArm(p, k, r.arms[1], r.sleeve);
  }, s);
}

// ---- Ratsuväki ----
function boar(p: Pen, k: Kit): void {
  p.line([[-54, -4], [-68, -10], [-64, -20], [-74, -24]], 7, k.ink); p.line([[-54, -4], [-67, -10], [-64, -19]], 3, k.fur);
  shank(p, k, [[-24, 18], [-22, 34], [-28, 46]], k.furDark, k.ink, 9, 6, 4.6); shank(p, k, [[-40, 12], [-46, 30], [-54, 40]], k.furDark, k.ink, 9, 6, 4.6);
  shank(p, k, [[42, 12], [52, 28], [52, 40]], k.furDark, k.ink, 9, 6, 4.6); shank(p, k, [[26, 18], [32, 36], [28, 48]], k.furDark, k.ink, 9, 6, 4.6);
  p.shape([[0, -26], [4, -42], [12, -35], [18, -48], [25, -38], [34, -48], [38, -36], [48, -38], [48, -22], [30, -18]], k.furDark, 2.8, k.ink, 0.1); // harjakset
  p.within([[-56, 2], [-52, -18], [-30, -28], [0, -29], [28, -32], [50, -25], [66, -12], [82, -5], [84, 8], [66, 13], [48, 17], [26, 26], [-14, 28], [-44, 22]], k.fur, 3.8, () => {
    p.oval(-10, 30, 52, 11, k.furDark);
    for (let i = 0; i < 12; i++) { const x = -46 + i * 9; p.line([[x, -14 + (i % 3) * 8], [x + 4, -5 + (i % 3) * 8]], 2.2, k.furDark); }
  }, 0.7, k.ink);
  p.oval(84, 2, 6, 8.5, k.leather, 3, k.ink, -0.15); p.oval(84.5, -1, 1.5, 2, k.ink); p.oval(84.5, 5, 1.5, 2, k.ink);
  p.shape([[62, 14], [66, 3], [78, -8], [75, 5], [71, 15]], k.horn, 2.6, k.ink, 0.5);
  p.shape([[36, -24], [52, -28], [64, -8], [60, 0], [46, -8]], k.furDark, 2.6, k.ink, 0.4); // korva silmän päällä
  rug(p, k, [[-30, -29], [10, -31], [16, 6], [7, 12], [-2, 5], [-11, 14], [-20, 6], [-28, 12]], [[-30, 1], [-8, -3], [16, -5]], k.paper, 5);
}
function cavalry(p: Pen, k: Kit): void {
  if (k.brute) {
    ground(p, 98, 72, 92, 34); ground(p, 108, 124, 70, 20);
    put(p, 92, 66, -0.04, () => boar(p, k), 1.14, -1.06);
    put(p, 130, 146, -0.06, () => { // sotakirves
      rod(p, k, [-26, 0], [50, 0], 4.6);
      p.shape([[30, 3], [26, -8], [23, -20], [38, -30], [56, -26], [52, -12], [50, 3]], k.steel, 3.2, k.ink, 0.3); p.line([[29, -19], [39, -25], [50, -22]], 2, k.ink);
    });
    rider(p, k, 62, 112, 0.06, {
      leg: k.dark, sleeve: k.skin, legs: [[[4, -8], [-14, -4], [-20, -20]], [[4, 9], [-12, 12], [-28, 10]]],
      arms: [[[38, -14], [30, -26], [14, -30]], [[36, 14], [38, 28], [54, 32]]],
      head: () => { beard(p, k, 4, 8, 1.1); helmet(p, k, 1, 11, 1.04); },
    });
  } else {
    ground(p, 100, 70, 92, 32); ground(p, 100, 122, 74, 20);
    put(p, 94, 66, -0.03, () => downedHorse(p, k, { coat: k.horse, shade: k.mane, mane: k.mane, hoof: k.mane }, () => {
      rug(p, k, [[-40, -20], [-10, -23], [22, -22], [34, -14], [34, 8], [24, 4], [14, 13], [3, 5], [-8, 14], [-19, 6], [-30, 13], [-40, 4]], [[-42, -2], [-30, 6], [-19, -1], [-8, 7], [3, -2], [14, 6], [24, -3], [36, 2]], k.gold);
    }, true, () => p.shape([[74, -25], [87, -21], [101, -5], [97, 4], [88, 0], [84, 5], [75, -3]], k.steel, 2.6, k.ink, 0.3)), 1.16, -1.1);
    put(p, 50, 154, -0.07, () => { // peitsi ja viiri
      p.shape([[92, 2], [118, 1], [112, 9], [119, 18], [94, 16]], k.main, 2.6, k.ink, 0.15);
      rod(p, k, [-30, 0], [132, 0], 3.6); p.shape([[128, -7], [142, -5.5], [156, 0], [142, 5.5], [128, 7]], k.steel, 2.6, k.ink, 0.1);
    });
    rider(p, k, 76, 110, 0.14, {
      leg: k.steel, boot: k.steel, sleeve: k.steel, legs: [[[4, -8], [-12, -18], [-26, -12]], [[4, 9], [-14, 10], [-30, 14]]],
      arms: [[[38, -13], [48, -26], [66, -28]], [[36, 13], [22, 24], [10, 34]]], head: () => helmet(p, k, 3, 6, 1.02, true), tilt: 0.3,
    });
  }
}

// ---- Kentauri ---- Ihmisen vartalo jatkuu hevosen rinnasta: yksi olento kyljellään.
function centaur(p: Pen, k: Kit): void {
  const own = k.unitLook === 'own', B = k.brute;
  const h: Hide = B ? { coat: dull(own ? '#6b4a33' : '#4e3a30'), shade: dull(own ? '#47301f' : '#33251e'), mane: k.mane, hoof: k.ink, cuff: k.fur }
    : { coat: dull(own ? '#e9dfcb' : '#c9b9a4'), shade: dull(own ? '#bfae92' : '#94826f'), mane: dull(own ? '#c99a4a' : '#4a3a31'), hoof: k.gold };
  const quiver = (): void => {
    for (const q of [-5, 1, 7]) { p.line([[q, -24], [q * 1.5, -42]], B ? 3 : 2.2, k.ink); p.oval(q * 1.5, -41, B ? 4 : 3.2, 6.5, B ? k.horn : k.plume, 1.8); }
    p.shape([[-7, 10], [-9, -27], [10, -27], [8, 10]], k.leather, 3, k.ink, 0.1);
  };
  if (B) {
    ground(p, 92, 72, 88, 34); ground(p, 160, 84, 56, 24);
    put(p, 90, 66, 0, () => downedHorse(p, k, h, () => {
      p.shape([[-34, -19], [8, -21], [14, 6], [5, 2], [-2, 14], [-11, 4], [-20, 15], [-26, 4], [-37, 9]], k.main, 3, k.ink, 0.15); p.line([[-34, -11], [10, -14]], 4, k.horn);
    }, false), 1.1, -1.02);
    put(p, 116, 112, 0.1, () => { // sarvijousi ja pudonnut nuoli
      const bow: Pt[] = [[-34, 2], [-26, 14], [-12, 16], [0, 9], [12, 16], [26, 14], [34, 2]];
      p.line([[-34, 2], [34, 2]], 1.8, k.ink); p.line(bow, 11, k.ink); p.line(bow, 6, k.horn);
    });
    put(p, 132, 76, 0.12, () => {
      limpArm(p, k, [[36, -14], [34, -32], [50, -42]], k.skin, 7);
      laid(p, 34, -18, -0.9, quiver);
      p.shape([[-2, -20], [-6, 0], [-2, 20], [20, 17], [46, 19], [46, -19], [20, -17]], k.skin, 3.4, k.ink, 0.4);
      p.line([[6, -17], [40, 16]], 8, k.ink); p.line([[6, -17], [40, 16]], 4.4, k.main);
      p.line([[3, -19], [-1, 0], [3, 19]], 9.5, k.ink); p.line([[3, -18], [-1, 0], [3, 18]], 5.4, k.leather); p.oval(-1, 2, 5, 4.8, k.steel, 2.2);
      laid(p, 0, 0, 0, () => fur(p, k, 0, -41, 23, 11));
      laid(p, 64, 3, 0.3, () => {
        p.oval(0, 0, 18, 17, k.skin, 3.2); beard(p, k, 3, 9, 1.12);
        horn(p, k, -14, -13, -1, 0.9); horn(p, k, 15, -13, 1, 0.9);
        p.shape([[-19, 8], [-29, 10], [-25, -2], [-33, -10], [-20, -16], [-17, -27], [-6, -23], [3, -31], [9, -22], [19, -20], [21, -4], [18, 5], [10, 0], [3, 5], [-5, 0], [-11, 6]], k.mane, 3, k.ink, 0.25);
        p.line([[-21, -7], [0, -14], [21, -8]], 6.4, k.ink); p.line([[-20, -7], [0, -14], [20, -8]], 3.2, k.main);
      });
      limpArm(p, k, [[38, 15], [26, 30], [8, 32]], k.skin, 7);
    });
  } else {
    ground(p, 94, 72, 86, 32); ground(p, 166, 84, 60, 26);
    put(p, 112, 112, -0.1, () => { // pitkäjousi pään alla
      const bow: Pt[] = [[-40, 0], [-28, 13], [-14, 19], [0, 21], [14, 19], [28, 13], [40, 0]];
      p.line([[-40, 0], [40, 0]], 1.8, k.ink); p.line(bow, 8, k.ink); p.line(bow, 3.8, k.wood); for (const q of [bow[0]!, bow[6]!]) p.oval(q[0], q[1], 3, 3, k.gold, 2);
    }, 0.95);
    put(p, 88, 64, 0, () => downedHorse(p, k, h, () => {
      rug(p, k, [[-40, -19], [-10, -22], [16, -20], [20, 6], [11, 14], [2, 5], [-8, 15], [-18, 6], [-29, 13], [-40, 2]], [[-42, -3], [-29, 7], [-18, 0], [-8, 9], [2, -1], [11, 8], [22, -1]], k.gold);
    }, false, undefined, BENT), 1.1, -1.04);
    put(p, 128, 64, 0.2, () => {
      limpArm(p, k, [[38, -13], [44, -28], [60, -34]], k.main);
      laid(p, 30, -20, -1.1, quiver);
      p.shape([[-4, -20], [-8, 0], [-4, 20], [20, 17], [46, 18], [46, -18], [20, -16]], k.main, 3.4, k.ink, 0.35);
      trunkPlate(p, k);
      p.line([[1, -19], [-3, 0], [1, 19]], 7.6, k.ink); p.line([[1, -18], [-3, 0], [1, 18]], 3.8, k.gold);
      laid(p, 63, 3, 0.22, () => { p.oval(0, 0, 17, 16, k.skin, 3.2); helmet(p, k, 3, 5, 1.02, true); });
      limpArm(p, k, [[36, 14], [20, 28], [26, 42]], k.main);
    });
  }
}
function trunkPlate(p: Pen, k: Kit): void { laid(p, 0, 0, 0, () => plate(p, k, 0, 0, 1)); }

// ---- Tiedustelija ----
function wolf(p: Pen, k: Kit): void {
  const own = k.unitLook === 'own', coat = dull(own ? '#7a756e' : '#5e5854'), shade = dull(own ? '#524e4a' : '#3d3936');
  p.shape([[-42, -8], [-58, -16], [-74, -10], [-82, 4], [-68, 6], [-56, 8], [-42, 4]], shade, 2.8, k.ink, 0.7);
  for (const [pts, c] of [[[[-20, 10], [-28, 26], [-44, 34]], shade], [[[-34, 6], [-46, 18], [-60, 20]], coat], [[[42, 4], [60, 16], [78, 22]], shade], [[[30, 10], [44, 28], [60, 36]], coat]] as [Pt[], string][]) shank(p, k, pts, c, shade, 6.5, 6, 4);
  p.within([[-46, 2], [-42, -13], [-18, -18], [10, -16], [30, -22], [52, -24], [66, -20], [76, -10], [94, -2], [99, 5], [92, 10], [76, 10], [64, 8], [50, 6], [38, 14], [14, 12], [-14, 15], [-38, 13]], coat, 3.4, () => {
    p.line([[-44, 14], [-12, 16], [38, 14]], 8, shade);
    for (const [x, y] of [[-34, -4], [-20, 0], [-4, -4], [26, -8], [40, -10]] as Pt[]) p.line([[x, y], [x - 6, y + 6]], 2, shade);
  }, 0.65, k.ink);
  p.shape([[6, -13], [14, -27], [24, -21], [32, -33], [42, -25], [52, -32], [58, -22], [52, -10], [42, -14], [32, -6], [24, -13]], shade, 2.6, k.ink, 0.25); // niskaharja
  p.shape([[60, -20], [64, -34], [74, -18]], shade, 2.4, k.ink, 0.15);
  p.shape([[62, -18], [76, -20], [84, 0], [74, 2], [64, -6]], coat, 2.6, k.ink, 0.35); // korva silmän päällä
  p.oval(97, 1, 4, 3.4, k.ink); p.line([[94, 8], [80, 5]], 2, k.ink); p.shape([[86, 5], [85, 12], [81, 5]], k.horn, 1.5, k.ink, 0);
}
function scout(p: Pen, k: Kit): void {
  if (k.brute) {
    ground(p, 100, 56, 88, 28); ground(p, 108, 104, 70, 20);
    put(p, 94, 52, 0.03, () => {
      wolf(p, k);
      p.shape([[-26, -18], [6, -17], [10, 7], [1, 3], [-7, 11], [-15, 3], [-25, 8]], k.main, 2.8, k.ink, 0.2); p.line([[-25, -12], [7, -11]], 3.6, k.leather);
    }, 1.06, -1.06);
    put(p, 156, 124, -0.3, () => { p.shape([[-14, -5], [14, -7], [14, 7], [-14, 5]], k.horn, 2.8, k.ink, 0); p.line([[-5, -5], [-5, 5]], 3, k.steel); p.line([[9, -7], [9, 7]], 3, k.steel); });
    rider(p, k, 66, 94, 0.1, {
      leg: k.furDark, sleeve: k.skin, legs: [[[4, -8], [-10, -18], [-24, -8]], [[4, 9], [-6, 22], [-22, 24]]], toes: [1, 1],
      arms: [[[38, -14], [52, -28], [66, -26]], [[36, 14], [48, 28], [64, 28]]],
      head: () => {
        for (const d of [0, 1]) p.shape([[-8 + d * 4, -18], [-24 + d * 9, -27 - d * 6], [-35 + d * 11, -24 - d * 12], [-22 + d * 9, -14 - d * 5]], k.main, 2.4, k.ink, 0.5);
        p.shape([[-21, 14], [-22, -6], [-12, -22], [4, -24], [18, -17], [22, -2], [20, 9], [8, 5], [-6, 8], [-10, 16]], k.fur, 3.2, k.ink, 0.5); // huppu kasvoilla
        for (const [x, y] of [[-14, -4], [-4, -14], [8, -13], [2, -2], [14, -4]] as Pt[]) p.line([[x, y], [x - 2, y + 7]], 2, k.furDark);
      },
    });
  } else {
    ground(p, 98, 66, 92, 30); ground(p, 112, 114, 70, 20);
    put(p, 88, 62, 0.03, () => downedHorse(p, k, { coat: k.horse, shade: k.mane, mane: k.mane, hoof: k.mane }, () => p.shape([[-22, -21], [10, -20], [14, 2], [-18, 4]], k.gold, 2.8, k.ink, 0.3), true, undefined, BENT), 1.06, -1.02);
    put(p, 46, 134, -0.12, () => { p.shape([[-16, -4.5], [4, -5.5], [4, 5.5], [-16, 4.5]], k.gold, 2.8, k.ink, 0); p.shape([[4, -7], [18, -8], [18, 8], [4, 7]], k.gold, 2.8, k.ink, 0); }); // kaukoputki
    rider(p, k, 78, 104, 0.12, {
      leg: k.dark, sleeve: k.main, legs: [[[4, -8], [-16, -8], [-30, -16]], [[4, 9], [-8, 20], [-2, 32]]],
      arms: [[[38, -14], [30, -28], [44, -38]], [[36, 13], [20, 20], [8, 34]]], body: () => trunk(p, k, 0, 0, false), tilt: 0.5,
      head: () => {
        p.shape([[-13, -14], [-26, -27], [-39, -27], [-29, -14], [-19, -6]], k.gold, 2.6, k.ink, 0.6);
        p.shape([[-22, 6], [-18, -12], [-5, -21], [10, -18], [18, -6], [28, 2], [14, 7], [-4, 5]], k.main, 3.2, k.ink, 0.6); // hattu valahtanut silmille
      },
    });
  }
}

// ---- Lähetti ---- Jalan liikkuva: kaatunut kesken juoksun vatsalleen, viitta selässä ja kirje kädestä pudonneena.
function messenger(p: Pen, k: Kit): void {
  const B = k.brute, x = 48, y = 52, sleeve = B ? k.skin : k.main, paper = dull(B ? '#dfc18e' : '#fbf3d9');
  ground(p, 84, 58, 74, 26);
  legs(p, k, [[x + 4, y - 8], [x - 14, y - 18], [x - 8, y - 34]], B ? k.furDark : k.dark, -1, B ? k.fur : k.mane); legs(p, k, [[x + 4, y + 9], [x - 14, y + 10], [x - 32, y + 4]], B ? k.furDark : k.dark, 1, B ? k.fur : k.mane);
  limpArm(p, k, [[x + 38, y - 13], [x + 54, y - 28], [x + 76, y - 28]], sleeve, B ? 7 : 6.5);
  trunk(p, k, x, y, false);
  // Viitta levinneenä selän yli
  p.shape(B ? [[x + 46, y - 17], [x + 18, y - 25], [x - 8, y - 24], [x - 2, y - 14], [x - 16, y - 7], [x - 5, y + 1], [x - 12, y + 11], [x + 10, y + 13], [x + 46, y + 17]]
    : [[x + 46, y - 16], [x + 20, y - 24], [x - 6, y - 27], [x - 14, y - 14], [x - 6, y - 6], [x - 13, y + 6], [x + 10, y + 12], [x + 46, y + 16]], k.dark, 3.2, k.ink, B ? 0.3 : 0.55);
  p.line([[x + 34, y - 8], [x + 14, y - 11], [x - 2, y - 13]], 1.9, k.ink); p.line([[x + 34, y + 5], [x + 16, y + 4], [x + 2, y + 4]], 1.9, k.ink);
  if (B) {
    laid(p, x, y, 0, () => fur(p, k, 0, -42, 20, 10));
    put(p, x + 14, y + 26, 0.4, () => { p.shape([[12, -8], [-2, -4], [-18, 5], [-14, 10], [0, 7], [13, 2]], k.horn, 2.6, k.ink, 0.6); p.line([[-10, 1], [-7, 8]], 3, k.steel); }); // sotatorvi
  }
  laid(p, x + 62, y + 3, B ? 0.2 : 0.35, () => {
    p.oval(0, 0, 17, 16, k.skin, 3.2);
    if (B) { // tukka ja otsapanta takaraivolta
      p.shape([[-14, -15], [-30, -27], [-40, -22], [-28, -10], [-16, -6]], k.main, 2.6, k.ink, 0.6);
      p.shape([[-18, 9], [-19, -8], [-21, -26], [-10, -21], [-4, -33], [4, -22], [12, -27], [17, -9], [18, 6], [9, 11], [2, 6], [-8, 12]], k.mane, 3, k.ink, 0.3);
      p.line([[-19, -6], [0, -9], [19, -6]], 7.6, k.ink); p.line([[-18, -6], [0, -9], [18, -6]], 4, k.main);
    } else {
      p.shape([[-16, 8], [-17, -6], [0, -10], [17, -6], [16, 7], [6, 13], [-6, 13]], k.mane, 2.8, k.ink, 0.5);
      p.shape([[-10, -13], [-24, -28], [-37, -27], [-28, -13], [-16, -6]], k.plume, 2.6, k.ink, 0.7);
      p.shape([[-17, -4], [-13, -19], [1, -24], [14, -18], [17, -5]], k.main, 3, k.ink, 0.6); p.shape([[-27, -2], [-10, -7], [8, -8], [28, -3], [10, 3], [-10, 3]], k.main, 3, k.ink, 0.8);
    }
  });
  limpArm(p, k, [[x + 38, y + 14], [x + 50, y + 28], [x + 72, y + 32]], sleeve, B ? 7 : 6.5);
  // Avautunut kirje
  put(p, x + 102, y + 34, B ? 0.25 : -0.2, () => {
    p.within([[-17, -13], [17, -13], [17, 13], [-17, 13]], paper, 3.2, () => {
      for (let i = 0; i < 3; i++) p.line([[-10, -6 + i * 6], [8 - i * 3, -6 + i * 6]], 1.8, k.ink);
      if (B) p.line([[4, -14], [5, 14]], 4, k.main);
    }, 0.1, k.ink);
    if (B) for (const d of [-17, 17]) rod(p, k, [d, -18], [d, 18], 4, k.horn); else for (const d of [-17, 17]) p.oval(d, 0, 4.6, 16, dull('#f2e2b5'), 2.8, k.ink);
    p.oval(9, 8, 4.4, 4.4, dull(B ? '#b23222' : k.unitLook === 'own' ? '#c33b2c' : '#c4402f'), 2);
  }, 0.95);
}

// ---- Minikomentaja ----
function bear(p: Pen, k: Kit): void {
  const own = k.unitLook === 'own', coat = dull(own ? '#ece6d8' : '#ddd5c9'), shade = dull(own ? '#beb4a0' : '#a1978a'), muzzle = dull(own ? '#d9ceb9' : '#c7bdb0');
  const paw = (pts: Pt[], color: string, dir: 1 | -1): void => {
    const [x, y] = pts[pts.length - 1]!;
    p.line(pts, 21, k.ink); p.line(pts, 14.5, color); p.oval(x, y, 11, 8, color, 3, k.ink, 0.3 * dir);
    for (const d of [-5, 0, 5]) p.line([[x + 5 * dir, y + d], [x + 12 * dir, y + d + 1.5]], 2.6, k.ink);
  };
  p.oval(-72, -8, 8.5, 7.5, coat, 3.2);
  paw([[-34, 12], [-46, 30], [-60, 40]], shade, -1); paw([[-52, 6], [-68, 20], [-82, 24]], coat, -1);
  paw([[54, 8], [78, 24], [94, 30]], shade, 1); paw([[38, 12], [58, 34], [74, 44]], coat, 1);
  p.within([[-72, 4], [-70, -20], [-48, -34], [-14, -36], [14, -42], [40, -40], [60, -34], [78, -30], [92, -18], [108, -6], [112, 6], [102, 14], [82, 14], [64, 12], [50, 22], [14, 28], [-30, 28], [-60, 22]], coat, 3.8, () => {
    p.oval(-12, 32, 66, 14, shade); p.oval(102, 4, 15, 12, muzzle);
    for (const [x, y] of [[-56, -10], [-46, 4], [-60, 10], [30, 6], [62, -10], [70, 2]] as Pt[]) p.line([[x, y], [x - 5, y + 9]], 2.5, shade);
  }, 0.72, k.ink);
  p.within([[12, -38], [42, -36], [54, -18], [44, 12], [18, 10], [8, -12]], k.steel, 3, () => { p.line([[18, -38], [40, -34], [50, -17], [41, 10]], 4.2, k.gold); }, 0.28, k.ink);
  for (const [x, y] of [[20, -26], [36, -26], [20, 0], [36, 0]] as Pt[]) p.oval(x, y, 2.4, 2.4, k.gold, 1.4);
  p.oval(74, -30, 8, 7.5, coat, 3); p.oval(74, -30, 3.6, 3.4, shade);
  p.shape([[76, -24], [90, -22], [102, -6], [96, 2], [84, -2], [78, -10]], k.gold, 2.6, k.ink, 0.25); // otsasuoja silmien päällä
  p.oval(111, 0, 5.2, 4.8, k.ink); p.line([[108, 10], [92, 8]], 2.6, k.ink); p.shape([[101, 9], [98, 16], [95, 9]], k.horn, 1.5, k.ink, 0);
}
function minicommander(p: Pen, k: Kit): void {
  if (k.brute) {
    ground(p, 108, 64, 104, 36); ground(p, 116, 126, 78, 22);
    put(p, 102, 60, 0.02, () => {
      bear(p, k);
      rug(p, k, [[-46, -36], [2, -38], [6, 4], [-5, 14], [-16, 5], [-28, 16], [-38, 6], [-48, 12]], [[-48, 1], [-20, -2], [8, -6]], k.gold, 6);
    }, 1.02);
    put(p, 150, 152, -0.08, () => { // kaksoiskirves
      rod(p, k, [-50, 0], [46, 0], 4.4); p.oval(49, 0, 4.6, 4.6, k.gold, 2.2);
      p.shape([[22, -4], [12, -20], [26, -27], [44, -21], [36, -3], [44, 18], [28, 26], [12, 20], [22, 4]], k.steel, 3, k.ink, 0.25); p.oval(29, 0, 5.2, 5.2, k.gold, 2);
    });
    put(p, 76, 116, 0.06, () => { p.shape([[50, -22], [20, -32], [-10, -28], [-30, -32], [-26, -12], [-38, 0], [-26, 12], [-34, 26], [-8, 24], [18, 30], [50, 22]], k.dark, 3.4, k.ink, 0.35); p.line([[-28, -26], [-22, -11], [-32, 0], [-22, 12], [-28, 22]], 5, k.fur); }); // karvaviitta alla
    rider(p, k, 76, 116, 0.06, {
      leg: k.dark, sleeve: k.skin, legs: [[[4, -8], [-12, -10], [-24, -18]], [[4, 9], [-14, 14], [-26, 8]]],
      arms: [[[38, -15], [26, -28], [8, -26]], [[36, 14], [24, 24], [36, 34]]],
      body: () => {
        trunk(p, k, 0, 0, false); p.line([[8, -14], [38, 12]], 7.5, k.ink); p.line([[8, -14], [38, 12]], 4.2, k.gold); p.oval(22, -1, 5.5, 5, k.gold, 2.2);
        laid(p, 0, 0, 0, () => fur(p, k, 0, -42, 23, 12)); p.shape([[46, 8], [40, 24], [28, 20], [34, 6]], k.gold, 2.6, k.ink, 0.3);
      },
      head: () => {
        beard(p, k, 4, 9, 1.16); horn(p, k, -18, -8, -1, 1.1); horn(p, k, 18, -8, 1, 1.1);
        p.shape([[-21, 4], [-22, -14], [-13, -27], [0, -31], [13, -27], [22, -14], [21, 4], [0, 8]], k.horn, 3.2, k.ink, 0.45); // pääkallokypärä
        p.oval(-7, -13, 3.6, 3.2, k.ink); p.oval(7, -13, 3.6, 3.2, k.ink); p.line([[0, -8], [0, -4]], 2.4, k.ink);
        p.shape([[-22, 7], [-22, -2], [-10, 1], [0, -6], [10, 1], [22, -2], [22, 7], [0, 11]], k.gold, 2.8, k.ink, 0.08); p.oval(0, 2, 3.4, 3.4, dull(k.unitLook === 'own' ? '#d24a38' : '#c4402f'), 1.8);
      },
    }, 1.04);
    return;
  }
  const own = k.unitLook === 'own', coat = dull(own ? '#f5f0e2' : '#e6dfd5'), wing = dull(own ? '#faf6eb' : '#f2ece1');
  ground(p, 102, 76, 96, 34); ground(p, 112, 134, 76, 22);
  put(p, 96, 72, -0.02, () => downedHorse(p, k, { coat, shade: dull(own ? '#d4cab4' : '#b8aea2'), mane: dull(own ? '#e6c873' : '#5c524b'), hoof: k.gold }, () => {
    p.within([[26, -22], [46, -24], [56, -10], [50, 10], [34, 18], [24, 4]], k.gold, 3, () => p.line([[26, 4], [38, 8], [54, 0]], 3.2, k.main), 0.35, k.ink); // rintapanssari
    rug(p, k, [[-42, -20], [-10, -23], [24, -22], [30, -6], [28, 10], [17, 18], [6, 8], [-6, 19], [-18, 9], [-30, 17], [-42, 5]], [[-44, 0], [-30, 9], [-18, 2], [-6, 12], [6, 1], [17, 11], [32, 2]], k.gold, 4.4);
    p.shape([[-8, -14], [-5, -8], [2, -7], [-3, -2], [-2, 4], [-8, 0], [-14, 4], [-13, -2], [-18, -7], [-11, -8]], k.gold, 1.4, k.ink, 0);
  }, true, () => {
    p.shape([[74, -25], [87, -22], [102, -5], [97, 4], [88, 0], [84, 6], [75, -3]], k.gold, 2.6, k.ink, 0.3); p.shape([[84, -22], [98, -33], [93, -14]], k.gold, 2.4, k.ink, 0.1);
  }), 1.18, -1.1);
  put(p, 150, 164, -0.05, () => { // komentajan miekka
    p.shape([[-34, -5], [40, -4], [58, 0], [40, 4], [-34, 5]], k.steel, 2.8, k.ink, 0.05); p.line([[-28, 0], [42, 0]], 1.6, k.ink);
    p.line([[-36, -12], [-36, 12]], 7, k.ink); p.line([[-36, -11], [-36, 11]], 3.2, k.gold); rod(p, k, [-40, 0], [-52, 0], 3); p.oval(-54, 0, 4.2, 4.2, k.gold, 2.2);
  });
  put(p, 74, 122, 0.12, () => { // kuninkaallinen viitta levinneenä alle
    p.shape([[50, -20], [16, -32], [-18, -34], [-38, -22], [-34, 0], [-40, 18], [-16, 28], [18, 28], [50, 20]], k.dark, 3.4, k.ink, 0.48);
    p.line([[-34, -22], [-29, 0], [-34, 16]], 5, wing); p.line([[-28, -24], [-23, 0], [-27, 18]], 2.6, k.gold);
  });
  rider(p, k, 74, 122, 0.12, {
    leg: k.gold, boot: k.gold, sleeve: k.gold, legs: [[[4, -8], [-12, -4], [-24, -12]], [[4, 9], [-12, 14], [-26, 18]]],
    arms: [[[38, -14], [46, -28], [62, -32]], [[36, 14], [28, 28], [40, 36]]], tilt: 0.24,
    body: () => {
      trunk(p, k, 0, 0, false);
      p.within([[20, -15], [15, 0], [20, 15], [46, 14], [46, -14]], k.gold, 3, () => p.line([[14, 0], [46, 0]], 3, k.main), 0.3, k.ink);
      p.shape([[44, 8], [42, 22], [30, 20], [33, 8]], k.gold, 2.6, k.ink, 0.3);
    },
    head: () => {
      p.shape([[-13, 6], [0, 9], [14, 6], [12, 14], [0, 19], [-10, 14]], k.mane, 2.4, k.ink, 0.6); // parta
      p.shape([[-12, -8], [-30, -24], [-46, -33], [-37, -19], [-48, -17], [-34, -10], [-41, -5], [-24, -2], [-12, 0]], wing, 2.8, k.ink, 0.45);
      p.shape([[-20, 5], [-21, -9], [-13, -21], [0, -25], [13, -21], [21, -9], [19, 2], [0, 5]], k.gold, 3.2, k.ink, 0.5);
      p.shape([[-16, -14], [-20, -32], [-8, -23], [0, -38], [8, -23], [20, -32], [16, -14], [0, -11]], k.gold, 2.6, k.ink, 0.08); p.oval(0, -38, 3.2, 3.2, dull(own ? '#d24a38' : '#c4402f'), 1.8);
    },
  }, 1.04);
}

// ---- Griippiratsastaja (Noble) ----
function griffin(p: Pen, k: Kit): void {
  const own = k.unitLook === 'own', c = (a: string, b: string): string => dull(own ? a : b);
  const coat = c('#dca552', '#b98347'), shade = c('#b27a35', '#8b5c30'), plume = c('#fbf4e2', '#efe3cf'), wing = c('#f2e2bd', '#e0cba6'), beak = c('#f2b02e', '#dc9a2a'), mane = c('#8a5a2b', '#4a3020');
  const paw = (pts: Pt[], color: string): void => { const [x, y] = pts[2]!; p.line(pts, 15, k.ink); p.line(pts, 9, color); p.oval(x - 3, y + 2, 9, 6, color, 3); for (const d of [-7, -3]) p.line([[x + d, y], [x + d - 2, y + 5]], 1.7, k.ink); };
  const talon = (pts: Pt[]): void => { const [x, y] = pts[2]!; p.line(pts, 11, k.ink); p.line(pts, 5.8, beak); for (const [dx, dy] of [[13, -1], [11, 7], [1, 11]] as Pt[]) { p.line([[x, y], [x + dx, y + dy]], 7.5, k.ink); p.line([[x, y], [x + dx * 0.85, y + dy * 0.85]], 3.4, beak); } };
  // Siipi levällään maassa ruumiin takana
  p.within([[34, -6], [40, -34], [22, -56], [-12, -66], [-48, -62], [-84, -50], [-64, -44], [-86, -30], [-60, -28], [-74, -12], [-46, -14], [-52, 0], [-20, 2]], wing, 3.6, () => {
    for (const [a, b] of [[[6, -40], [-64, -44]], [[10, -28], [-60, -28]], [[14, -16], [-46, -14]]] as [Pt, Pt][]) p.line([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 3], b], 2.2, k.ink);
  }, 0.4, k.ink);
  p.line([[35, -8], [40, -34], [22, -56], [-12, -66], [-46, -62]], 8.5, k.ink); p.line([[35, -8], [40, -34], [22, -56], [-12, -66], [-44, -62]], 4, k.gold);
  p.line([[-58, 6], [-78, 12], [-90, 4], [-98, 14]], 9.5, k.ink); p.line([[-58, 6], [-78, 12], [-90, 4], [-97, 13]], 4.6, coat); p.shape([[-94, 8], [-92, 22], [-102, 32], [-110, 22], [-104, 10]], mane, 3, k.ink, 0.6);
  paw([[-34, 16], [-44, 36], [-60, 44]], shade); paw([[-50, 12], [-64, 26], [-82, 30]], coat);
  talon([[52, 12], [76, 26], [94, 28]]); talon([[40, 16], [58, 38], [74, 44]]);
  p.within([[-62, 6], [-58, -14], [-34, -22], [0, -20], [30, -24], [56, -24], [76, -18], [78, 4], [64, 14], [46, 22], [10, 24], [-26, 25], [-52, 20]], coat, 4, () => {
    p.oval(-10, 28, 60, 11, shade);
    p.shape([[18, -30], [24, -14], [15, -8], [26, 4], [17, 12], [30, 30], [100, 30], [100, -30]], plume, 2.4, k.ink, 0);
    for (const [x, y] of [[36, -10], [50, -12], [42, 4], [56, 2]] as Pt[]) p.line([[x, y - 5], [x - 3, y + 3], [x + 5, y]], 1.7, k.ink);
  }, 0.7, k.ink);
  // Pää maassa, kulmasulat silmän päällä
  p.shape([[70, -18], [54, -34], [80, -28]], plume, 2.8, k.ink, 0.2);
  p.oval(80, -6, 20, 18, plume, 3.4);
  p.shape([[94, -12], [110, -6], [116, 8], [110, 20], [105, 10], [91, 7]], beak, 3.2, k.ink, 0.45); p.line([[94, 1], [106, 5]], 1.8, k.ink);
  p.shape([[66, -20], [84, -22], [96, -10], [90, -1], [82, -6], [76, 0], [72, -9], [64, -7]], plume, 2.6, k.ink, 0.35);
}
function griffinRider(p: Pen, k: Kit): void {
  ground(p, 122, 92, 110, 34); ground(p, 122, 146, 76, 20);
  put(p, 116, 84, 0.03, () => {
    griffin(p, k);
    rug(p, k, [[-30, -22], [6, -20], [10, 4], [1, 12], [-8, 3], [-18, 14], [-26, 4], [-35, 9]], [[-36, 0], [-26, -3], [-18, 5], [-8, -5], [1, 4], [12, -4]], k.gold);
  });
  put(p, 92, 168, -0.06, () => { // keihäs ja viiri
    p.shape([[70, 2], [98, 1], [92, 10], [99, 19], [72, 17]], k.main, 2.6, k.ink, 0.15);
    rod(p, k, [-52, 0], [104, 0], 3.4); p.shape([[100, -8], [112, -7], [128, 0], [112, 7], [100, 8]], k.steel, 2.8, k.ink, 0.1);
  });
  rider(p, k, 86, 132, 0.04, {
    leg: k.steel, boot: k.steel, sleeve: k.steel, legs: [[[4, -8], [-8, -22], [-24, -20]], [[4, 9], [-14, 8], [-30, 12]]],
    arms: [[[38, -13], [34, -28], [20, -36]], [[36, 13], [46, 26], [62, 30]]], head: () => helmet(p, k, 3, 6, 1.02, true), tilt: 0.1,
  });
}

const both = (f: Fallen): Record<Faction, Fallen> => ({ brute: f, noble: f });
export const FALLEN_MOUNTED: Partial<Record<UnitKind, Partial<Record<Faction, Fallen>>>> = {
  cavalry: both({ w: 226, h: 180, ax: 102, ay: 98, draw: cavalry }),
  centaur: both({ w: 248, h: 150, ax: 118, ay: 72, draw: centaur }),
  scout: both({ w: 212, h: 152, ax: 98, ay: 78, draw: scout }),
  messenger: both({ w: 178, h: 112, ax: 84, ay: 58, draw: messenger }),
  minicommander: both({ w: 236, h: 190, ax: 110, ay: 104, draw: minicommander }),
  griffinRider: { noble: { w: 244, h: 190, ax: 118, ay: 106, draw: griffinRider } },
};
