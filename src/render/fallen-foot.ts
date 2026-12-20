// Jalkaväen, loitsijoiden ja muiden kävelijöiden kaatuneet (fallen.ts).
import type { Faction, UnitKind } from '../sim/types';
import { tool } from './drawings';
import { ground, laid, legs, limpArm, trunk } from './fallen-parts';
import type { Fallen } from './fallen';
import type { Pen, Pt } from './pen';
import { beard, fur, helmet, horn, plume, rod, type Kit } from './troops';

/** Esine maassa: piirroksen (0, 0) tulee kohtaan (x, y) käännettynä kulman a verran. */
function lie(p: Pen, x: number, y: number, a: number, draw: () => void, s = 1): void {
  p.c.save(); p.c.translate(x, y); p.c.rotate(a); p.c.scale(s, s); draw(); p.c.restore();
}

// ---- Miekkamies ----
function swordsman(p: Pen, k: Kit): void {
  ground(p, 84, 66, 72, 26);
  const x = 46, y = 58;
  if (k.brute) {
    legs(p, k, [[x + 4, y - 8], [x - 12, y - 14], [x - 24, y - 10]], k.leather); legs(p, k, [[x + 4, y + 9], [x - 10, y + 12], [x - 25, y + 17]], k.leather, 1);
    limpArm(p, k, [[x + 38, y - 14], [x + 34, y - 28], [x + 46, y - 36]], k.skin, 7);
    trunk(p, k, x, y);
    laid(p, x + 62, y + 2, 0.16, () => { p.oval(0, 0, 17, 16, k.skin, 3.2); beard(p, k, 4, 8, 1.1); helmet(p, k, 1, 11, 1.04); });
    limpArm(p, k, [[x + 36, y + 14], [x + 26, y + 28], [x + 40, y + 34]], k.skin, 7);
    // Pudonnut teurasmiekka ja kilpi jalkojen päällä
    p.c.save(); p.c.translate(x + 58, y + 36); p.c.rotate(0.12);
    p.shape([[8, -6], [40, -8], [60, -11], [70, 1], [61, 12], [50, 9], [47, 5], [40, 8], [8, 6]], k.steel, 3.2, k.ink, 0.15); p.line([[14, -3], [58, -5]], 1.8, k.ink);
    p.line([[7, -11], [7, 11]], 6, k.ink); rod(p, k, [5, 0], [-9, 0], 4, k.leather); p.c.restore();
    p.within([[8, 66], [13, 54], [27, 49], [41, 54], [46, 66], [41, 78], [27, 83], [12, 77]], k.wood, 3.6, () => {
      p.shape([[27, 44], [52, 44], [52, 66], [27, 66]], k.main, 0, k.ink, 0); p.shape([[2, 66], [27, 66], [27, 90], [2, 90]], k.main, 0, k.ink, 0);
      p.line([[27, 46], [28, 86]], 2.2, k.ink); p.line([[4, 66], [50, 66]], 2.2, k.ink);
    }, 0.9, k.ink);
    p.oval(27.5, 66, 6, 5.6, k.steel, 2.6);
  } else {
    legs(p, k, [[x + 4, y - 8], [x - 12, y - 14], [x - 24, y - 10]], k.steel); legs(p, k, [[x + 4, y + 9], [x - 10, y + 12], [x - 25, y + 17]], k.steel, 1);
    limpArm(p, k, [[x + 38, y - 13], [x + 34, y - 27], [x + 46, y - 35]], k.main);
    trunk(p, k, x, y);
    laid(p, x + 62, y + 2, 0.16, () => { p.oval(0, 0, 17, 16, k.skin, 3.2); helmet(p, k, 3, 6, 1.02); });
    limpArm(p, k, [[x + 36, y + 13], [x + 26, y + 27], [x + 40, y + 34]], k.main);
    p.c.save(); p.c.translate(x + 56, y + 37); p.c.rotate(0.1);
    p.shape([[8, -6], [52, -4.5], [68, 0], [52, 4.5], [8, 6]], k.steel, 2.8, k.ink, 0.05); p.line([[12, 0], [54, 0]], 1.6, k.ink);
    p.line([[9, -13], [6, -7], [6, 7], [9, 13]], 6.6, k.ink); p.line([[9, -12], [6, -7], [6, 7], [9, 12]], 2.8, k.gold);
    rod(p, k, [4, 0], [-7, 0], 3); p.oval(-10, 0, 3.6, 3.6, k.gold, 2.2); p.c.restore();
    p.c.save(); p.c.translate(26, 70); p.c.rotate(0.5); p.c.scale(0.92, 0.8); p.c.translate(-40, -88);
    p.within([[24, 70], [40, 65], [57, 70], [55, 90], [41, 110], [27, 91]], k.paper, 3.6, () => {
      p.shape([[41, 60], [60, 60], [60, 87], [41, 87]], k.main, 0, k.ink, 0); p.shape([[20, 87], [41, 87], [41, 114], [20, 114]], k.main, 0, k.ink, 0);
    }, 0.4, k.ink);
    p.shape([[28, 73], [41, 69], [53, 73], [51, 89], [41, 104], [31, 90]], null, 1.8, k.gold, 0.4); p.c.restore();
  }
}

// ---- Jousimies ---- (Brute mahallaan, viini selässä; Noble kyljellään)
/** Viinistä valunut nuoli, kärki oikealla. */
function arrow(p: Pen, k: Kit, x: number, y: number, a: number): void {
  lie(p, x, y, a, () => {
    p.line([[-18, 0], [14, 0]], k.brute ? 3.4 : 2.8, k.ink, 0); p.shape([[12, -5], [22, 0], [12, 5]], k.steel, 2, k.ink, 0);
    p.oval(-17, 0, 6, k.brute ? 3.8 : 3, k.brute ? k.horn : k.plume, 1.8);
  });
}
function quiver(p: Pen, k: Kit): void { // suu ylöspäin
  for (const q of [-4, 1, 5]) { p.line([[q, -16], [q * 1.4, -30]], 2.6, k.ink); p.oval(q * 1.4, -31, k.brute ? 3.8 : 3, 6, k.brute ? k.horn : k.plume, 1.8); }
  p.shape([[-7, 20], [-8, -19], [9, -20], [6, 21]], k.leather, 3, k.ink, 0.12); p.line([[-7, -11], [8, -12]], 2.4, k.furDark);
}
function archer(p: Pen, k: Kit): void {
  const x = 46, y = 56;
  ground(p, 84, 64, 72, 27);
  if (k.brute) {
    legs(p, k, [[x + 4, y - 8], [x - 14, y - 12], [x - 26, y - 5]], k.leather); legs(p, k, [[x + 4, y + 9], [x - 8, y + 18], [x - 24, y + 20]], k.leather, 1);
    limpArm(p, k, [[x + 38, y - 15], [x + 52, y - 29], [x + 70, y - 31]], k.skin, 7);
    // Lyhyt sarvijousi ja nuoli käden vieressä
    lie(p, x + 64, y + 34, 1.72, () => {
      const bow: Pt[] = [[0, -32], [17, -28], [22, -14], [16, 0], [22, 14], [16, 28], [-1, 31]];
      p.line([bow[0]!, bow[6]!], 1.8, k.ink, 0); p.line(bow, 11, k.ink); p.line(bow, 6, k.horn);
    });
    arrow(p, k, x + 102, y - 28, 0.22);
    trunk(p, k, x, y, false);
    laid(p, x, y, 0, () => fur(p, k, 0, -41, 21, 12));
    // Karhuntalja niskan puolelta: korvat, joukkueen huivi ja sulat
    laid(p, x + 60, y + 2, 0.14, () => {
      for (const [a, b] of [[-5, -3], [7, 1]] as const) p.shape([[a - 3, -20], [a - 8, -38 + b], [a - 4, -51 + b], [a + 5, -42 + b], [a + 5, -20]], k.main, 2.6, k.ink, 0.5);
      for (const d of [-1, 1]) { p.oval(d * 16, -17, 7.5, 7.5, k.fur, 3.2); p.oval(d * 16, -17, 3, 3, k.furDark); }
      p.shape([[-17, 18], [-20, 2], [-17, -13], [-8, -22], [8, -22], [17, -13], [20, 2], [17, 18]], k.fur, 3.2, k.ink, 0.7);
      for (const [a, b] of [[-11, -8], [0, -13], [11, -7], [-5, 1], [7, 4]] as const) p.line([[a, b], [a - 1, b + 8]], 2.2, k.furDark);
      p.shape([[-20, 13], [0, 17], [20, 12], [19, 22], [0, 26], [-19, 23]], k.main, 2.8, k.ink, 0.5);
    });
    laid(p, x + 19, y - 5, 0.38, () => quiver(p, k));
    limpArm(p, k, [[x + 36, y + 16], [x + 22, y + 30], [x + 4, y + 34]], k.skin, 7);
  } else {
    // Pitkäjousi jäi osittain alle
    lie(p, x + 46, y - 22, -1.42, () => {
      const bow: Pt[] = [[0, -44], [17, -30], [26, -14], [29, 2], [25, 19], [16, 33], [-2, 44]];
      p.line([bow[0]!, bow[6]!], 1.8, k.ink, 0); p.line(bow, 7.5, k.ink); p.line(bow, 3.4, k.wood);
      for (const q of [bow[0]!, bow[6]!]) p.oval(q[0], q[1], 3, 3, k.gold, 2);
    });
    legs(p, k, [[x + 4, y - 7], [x - 16, y - 12], [x - 22, y + 4]], k.leather); legs(p, k, [[x + 4, y + 8], [x - 12, y + 16], [x - 26, y + 24]], k.leather, 1);
    trunk(p, k, x, y, false, k.main, 0.98);
    laid(p, x, y, 0, () => { p.line([[-10, -42], [14, -20]], 4.4, k.ink); p.line([[-10, -42], [14, -20]], 2, k.gold); });
    // Huppu kasvoilla, pitkä sulka
    laid(p, x + 61, y + 3, 0.2, () => {
      p.shape([[-3, -24], [-9, -42], [-23, -54], [-29, -51], [-21, -36], [-11, -23]], k.plume, 2.6, k.ink, 0.6); p.line([[-8, -28], [-17, -42], [-24, -49]], 1.6, k.ink);
      p.oval(0, 0, 17, 16, k.skin, 3.2);
      p.shape([[-15, -20], [-27, -31], [-37, -28], [-24, -11]], k.main, 2.8, k.ink, 0.5);
      p.shape([[-14, 20], [-23, 10], [-25, -7], [-15, -23], [0, -28], [14, -24], [21, -11], [20, 1], [9, 4], [1, 12], [-3, 19]], k.main, 3.2, k.ink, 0.6);
      p.line([[19, -1], [8, 1], [-1, 10], [-5, 17]], 3, k.gold);
    });
    limpArm(p, k, [[x + 36, y + 12], [x + 40, y + 28], [x + 57, y + 35]], k.main);
    laid(p, x + 12, y + 38, 0.14, () => quiver(p, k), 0.9); arrow(p, k, x + 92, y + 33, -0.35); arrow(p, k, x + 84, y + 45, 0.12);
  }
}

// ---- Keihäsmies ---- (laatikko 200 x 124)
function spearman(p: Pen, k: Kit): void {
  const x = 50, y = k.brute ? 60 : 68;
  ground(p, 90, y + 8, 78, 27);
  if (k.brute) {
    legs(p, k, [[x + 4, y - 8], [x - 10, y - 24], [x - 24, y - 12]], k.leather); legs(p, k, [[x + 4, y + 9], [x - 12, y + 9], [x - 28, y + 12]], k.leather, 1);
    limpArm(p, k, [[x + 38, y - 14], [x + 22, y - 26], [x + 12, y - 36]], k.skin, 7);
    trunk(p, k, x, y);
    // Sudenpäinen lakki valahti silmille
    laid(p, x + 62, y + 1, -0.2, () => {
      p.oval(0, 0, 17, 16, k.skin, 3.2); beard(p, k, 2, 9, 1);
      p.shape([[-21, 8], [-22, -10], [-25, -35], [-12, -21], [0, -24], [12, -21], [25, -36], [21, -11], [21, 3], [0, -2]], k.fur, 3.2, k.ink, 0.35);
      for (const d of [-1, 1]) p.line([[d * 20, -18], [d * 21.5, -27]], 4, k.furDark);
      p.line([[-20, 1], [0, -5], [20, -2]], 4.6, k.furDark); for (const d of [-13, -2, 9]) p.shape([[d, -2], [d + 3, 7], [d + 6, -2]], k.horn, 1.8, k.ink, 0);
    });
    limpArm(p, k, [[x + 36, y + 13], [x + 48, y + 27], [x + 66, y + 28]], k.skin, 7);
    // Väkäkeihäs ja pyöreä kilpi
    lie(p, x - 36, y + 48, -0.06, () => {
      rod(p, k, [0, 0], [130, 0], 4.6);
      p.shape([[128, -8], [140, -13], [142, -6], [161, 0], [142, 8], [141, 14], [129, 9]], k.steel, 3.2, k.ink, 0.1);
      p.shape([[126, 1], [121, 17], [110, 24], [111, 14], [100, 17], [106, 2]], k.main, 2.8, k.ink, 0.4);
    });
    lie(p, x + 27, y + 24, 0.2, () => { p.oval(0, 0, 18, 15, k.fur, 3.4); p.oval(0, 0, 11, 9, k.main, 2.2); p.oval(0, 0, 3.8, 3.4, k.horn, 2); });
  } else {
    // Keihäs jäi osittain alle
    lie(p, x - 34, y - 20, -0.1, () => {
      rod(p, k, [0, 0], [138, 0], 3);
      p.shape([[127, -1], [122, -26], [115, -16], [107, -26], [106, -1]], k.main, 2.8, k.ink, 0.15); p.line([[116, -3], [115, -15]], 2.2, k.paper);
      p.shape([[136, -7], [147, -12], [148, -5], [167, 0], [148, 5], [147, 12], [136, 7]], k.steel, 2.8, k.ink, 0.15); p.line([[135, -6], [135, 6]], 5, k.ink); p.line([[135, -6], [135, 6]], 2.2, k.gold);
    });
    legs(p, k, [[x + 4, y - 8], [x - 14, y - 6], [x - 27, y - 13]], k.steel); legs(p, k, [[x + 4, y + 8], [x - 8, y + 24], [x - 24, y + 22]], k.steel, 1);
    trunk(p, k, x, y);
    // Rautahattu kasvojen päällä
    laid(p, x + 62, y + 3, 0.28, () => {
      p.oval(0, 0, 17, 16, k.skin, 3.2);
      plume(p, k, -1, -19, 0.8, k.main);
      p.within([[-20, -3], [-17, -17], [0, -24], [16, -18], [20, -4], [0, -8]], k.steel, 3, () => p.line([[-12, -15], [-14, -5]], 4, k.shine), 0.6, k.ink);
      p.shape([[-30, 3], [-17, -6], [0, -9], [18, -6], [31, 2], [17, 7], [0, 5], [-17, 8]], k.steel, 3, k.ink, 0.7); p.line([[-15, -6], [0, -10], [16, -7]], 2.6, k.gold);
    });
    lie(p, x + 26, y + 41, 1.45, () => {
      p.within([[0, -26], [14, -14], [16, 4], [0, 25], [-16, 4], [-14, -14]], k.main, 3.6, () => { p.line([[0, -28], [0, 28]], 7, k.paper, 0); p.line([[-19, 0], [19, 0]], 7, k.paper, 0); }, 0.6, k.ink);
      p.oval(0, 0, 5.6, 5.6, k.gold, 2.4);
    });
    limpArm(p, k, [[x + 36, y + 13], [x + 46, y + 27], [x + 62, y + 34]], k.main);
  }
}

// ---- Kilpimies ---- (Brute jäi lankkukilpensä alle, Noble kaatui omansa päälle)
function shieldBearer(p: Pen, k: Kit): void {
  const x = 48, y = 64;
  ground(p, 86, 72, 74, 30);
  if (k.brute) {
    legs(p, k, [[x + 4, y - 8], [x - 14, y - 10], [x - 27, y - 16]], k.leather); legs(p, k, [[x + 4, y + 9], [x - 14, y + 13], [x - 28, y + 10]], k.leather, 1);
    limpArm(p, k, [[x + 40, y - 14], [x + 37, y - 33], [x + 50, y - 44]], k.skin, 7);
    trunk(p, k, x, y);
    laid(p, x + 63, y, -0.12, () => { p.oval(0, 0, 17, 16, k.skin, 3.2); beard(p, k, 2, 8, 1.1); helmet(p, k, -1, 10, 1.04); });
    lie(p, x + 17, y + 6, 0.24, () => {
      p.within([[-30, -33], [-20, -38], [-8, -32], [4, -38], [15, -33], [26, -37], [30, 29], [17, 35], [5, 30], [-7, 36], [-19, 31], [-30, 34]], k.wood, 4, () => {
        for (const q of [-20, -8, 4, 16]) p.line([[q, -42], [q + 1, 40]], 2.8, k.ink);
        p.shape([[-40, -13], [36, -13], [36, 14], [-40, 14]], k.main, 2.6, k.ink, 0);
      }, 0.12, k.ink);
      for (const q of [-24, 23]) { p.line([[-33, q], [32, q - 1]], 8, k.ink); p.line([[-32, q], [31, q - 1]], 4, k.steel); for (const r of [-25, -2, 23]) p.oval(r, q, 1.6, 1.6, k.ink); }
      p.shape([[-13, -13], [11, -13], [14, 0], [8, 5], [7, 14], [-9, 14], [-10, 5], [-16, 0]], k.horn, 2.8, k.ink, 0.4); // kallo
      p.oval(-6, -2, 3.8, 4.4, k.ink); p.oval(5, -2, 3.8, 4.4, k.ink); for (const q of [-5, -1, 3]) p.line([[q, 8], [q, 13]], 1.7, k.ink);
    }, 0.92);
    limpArm(p, k, [[x + 43, y + 15], [x + 46, y + 32], [x + 60, y + 38]], k.skin, 7);
    lie(p, x + 72, y + 41, 0.02, () => { // piikkinuija
      rod(p, k, [0, 0], [38, 0], 5);
      for (const a of [0, 1.05, 2.1, 3.15, 4.2, 5.25]) p.shape([[48 + Math.cos(a - 0.35) * 10, Math.sin(a - 0.35) * 10], [48 + Math.cos(a) * 18, Math.sin(a) * 18], [48 + Math.cos(a + 0.35) * 10, Math.sin(a + 0.35) * 10]], k.steel, 2.4, k.ink, 0);
      p.oval(48, 0, 11.5, 11.5, k.wood, 3.2);
    });
    return;
  }
  lie(p, x + 22, y - 18, -0.5, () => { // kullattu kilpi
    p.within([[-29, -25], [-15, -27], [0, -34], [14, -27], [29, -25], [28, 2], [20, 22], [0, 41], [-21, 22], [-29, 2]], k.gold, 4, () => {
      p.within([[-23, -19], [-1, -27], [23, -19], [22, 2], [15, 18], [0, 32], [-16, 18], [-23, 2]], k.main, 2.2, () => p.shape([[0, -41], [43, -41], [43, 50], [0, 50]], k.dark, 0, k.ink, 0), 0.3, k.ink);
    }, 0.3, k.ink);
    p.shape([[-5, -19], [5, -19], [4, -6], [17, -7], [17, 4], [4, 3], [2, 22], [-2, 22], [-4, 3], [-17, 4], [-17, -7], [-4, -6]], k.paper, 2.2, k.ink, 0.1); p.oval(0, -1.5, 5, 5, k.gold, 2.2);
  });
  legs(p, k, [[x + 4, y - 2], [x - 12, y - 8], [x - 26, y - 1]], k.steel); legs(p, k, [[x + 4, y + 16], [x - 10, y + 24], [x - 26, y + 26]], k.steel, 1);
  limpArm(p, k, [[x + 40, y - 6], [x + 54, y - 22], [x + 68, y - 30]], k.main);
  lie(p, x, y + 8, -0.06, () => {
    trunk(p, k, 0, 0);
    laid(p, 62, 1, 0.1, () => { p.oval(0, 0, 17, 16, k.skin, 3.2); helmet(p, k, 2, 5, 1); });
  });
  limpArm(p, k, [[x + 34, y + 20], [x + 22, y + 32], [x + 34, y + 42]], k.main);
  lie(p, x + 50, y + 47, -0.08, () => { // sotavasara
    rod(p, k, [-10, 0], [44, 0], 3.4);
    p.shape([[40, -22], [46, -2], [44, 10], [56, 10], [58, 0], [56, -21]], k.steel, 3, k.ink, 0.15); p.line([[45, -1], [57, -1]], 3, k.gold);
  });
}

// ---- Työläinen ---- (Brute selällään kädet levällään, Noble käpertyneenä olkihattu kasvoilla)
function worker(p: Pen, k: Kit): void {
  const x = 48, y = 62;
  ground(p, 84, 68, 70, 27);
  if (k.brute) {
    legs(p, k, [[x + 4, y - 9], [x - 12, y - 20], [x - 26, y - 22]], k.leather); legs(p, k, [[x + 4, y + 9], [x - 10, y + 18], [x - 26, y + 16]], k.leather, 1);
    limpArm(p, k, [[x + 38, y - 15], [x + 42, y - 30], [x + 56, y - 40]], k.skin, 7); limpArm(p, k, [[x + 38, y + 15], [x + 42, y + 30], [x + 34, y + 42]], k.skin, 7);
    trunk(p, k, x, y, false);
    laid(p, x, y, 0, () => { // esiliina
      p.shape([[-11, -42], [-14, -12], [-2, -6], [13, -12], [11, -42]], k.leather, 2.8, k.ink, 0.25);
      p.line([[-13, -25], [0, -22], [12, -25]], 4.2, k.ink); p.line([[-12, -25], [0, -22], [11, -25]], 2, k.steel);
      fur(p, k, 0, -42, 21, 10);
    });
    laid(p, x + 62, y, 0.1, () => {
      p.oval(0, 0, 17.5, 16.5, k.skin, 3.2); beard(p, k, 2, 8, 0.95);
      horn(p, k, -17, -7, -1, 0.62); horn(p, k, 18, -7, 1, 0.62);
      p.shape([[-21, 2], [-20, -14], [-8, -22], [8, -22], [20, -14], [21, 1], [0, -2]], k.leather, 3.2, k.ink, 0.55);
      p.line([[-19, -1], [0, -5], [19, -2]], 6.5, k.ink); p.line([[-18, -1], [0, -5], [18, -2]], 3.2, k.main);
      for (const g of [-11, 0, 11]) p.oval(g, -3, 1.7, 1.7, k.steel);
    });
    lie(p, x + 62, y + 38, 1.45, () => { // hakku
      p.line([[0, 12], [0, -44]], 9, k.ink); p.line([[0, 11], [0, -44]], 4.4, k.leather);
      p.shape([[-28, -30], [-15, -44], [0, -51], [15, -44], [28, -30], [13, -34], [0, -36], [-13, -34]], k.steel, 3.2, k.ink, 0.3); p.line([[-6, -40], [6, -40]], 3.2, k.horn);
    });
  } else {
    lie(p, x - 4, y - 24, 1.5, () => tool(p, k, 'pick', 0, 0));
    legs(p, k, [[x + 6, y - 6], [x - 14, y + 2], [x - 12, y + 20]], k.leather, 1); legs(p, k, [[x + 6, y + 10], [x - 6, y + 24], [x - 4, y + 38]], k.leather, 1);
    lie(p, x, y, 0.1, () => {
      trunk(p, k, 0, 0, false);
      laid(p, 0, 0, 0, () => { p.shape([[-2, -43], [-5, -16], [4, -9], [18, -14], [12, -43]], k.wood, 2.6, k.ink, 0.3); p.line([[-2, -27], [8, -25], [15, -28]], 1.8); });
    });
    limpArm(p, k, [[x + 37, y + 17], [x + 28, y + 32], [x + 44, y + 40]], k.main);
    // Hattu kasvoilla ylhäältä nähtynä
    laid(p, x + 62, y + 6, 0, () => {
      p.oval(0, 0, 17.5, 16.5, k.skin, 3.2);
      p.oval(2, -6, 29, 21, k.gold, 3.2, k.ink, 0.25);
      for (const [a, b, c, d] of [[-20, -10, -14, -9], [-14, 4, -9, 1], [22, 4, 17, 0], [20, -14, 15, -11]] as const) p.line([[a, b], [c, d]], 1.6);
      p.oval(2, -8, 16, 13.5, k.main, 2.8, k.ink, 0.2); p.oval(3, -10, 14, 11, k.gold, 2.2, k.ink, 0.2); p.line([[-4, -12], [3, -15], [9, -12]], 1.6);
    });
  }
}

// ---- Jätti (Brute) ---- (laatikko 284 x 264; troops.ts:n jätti selällään, mittakaava 78 / 72)
function giant(p: Pen, k: Kit): void {
  ground(p, 136, 128, 122, 62);
  const flesh = (pts: Pt[], w: number): void => { p.line(pts, w + 4, k.ink); p.line(pts, w - 6, k.skin); };
  const palm = (a: number, b: number, rot: number): void => { // veltto koura, sormet auki
    lie(p, a, b, rot, () => { for (const q of [-9, -3, 4, 10]) p.oval(q, -13 + Math.abs(q) * 0.3, 4.4, 7, k.skin, 3); p.oval(0, 0, 14, 12, k.skin, 3.8); });
  };
  laid(p, 112, 112, 0.04, () => {
    p.c.translate(-104, -140);
    // Nuija kädestä pudonneena
    p.c.save(); p.c.translate(22, 6);
    p.shape([[150, 138], [142, 130], [158, 70], [160, 28], [176, 12], [198, 18], [206, 40], [196, 76], [166, 136]], k.wood, 4.4, k.ink, 0.4);
    p.line([[172, 30], [168, 78], [158, 120]], 2.4, k.ink); p.line([[188, 32], [182, 70]], 2.2, k.ink);
    for (const [a, b, d] of [[162, 46, -1], [160, 78, -1], [203, 46, 1], [197, 72, 1], [180, 12, 0]] as const) p.shape(d ? [[a, b - 6], [a + d * 15, b - 4], [a, b + 7]] : [[a - 7, b + 3], [a, b - 13], [a + 7, b + 3]], k.steel, 2.8, k.ink, 0);
    p.c.restore();
    // Jalat harallaan, jalkapohjat näkyvissä
    flesh([[80, 170], [64, 194], [58, 218]], 34); flesh([[126, 170], [140, 198], [146, 216]], 34);
    for (const [a, b, d] of [[54, 224, -1], [150, 222, 1]] as const) {
      p.oval(a + d * 2, b, 20, 12, k.skin, 4, k.ink, d * 0.3);
      for (const q of [0, 1, 2]) p.oval(a + d * 20, b - 4 + q * 6, 4.6, 4, k.skin, 2.6);
    }
    p.line([[49, 199], [74, 207]], 9, k.ink); p.line([[49, 199], [74, 207]], 5, k.furDark); p.line([[130, 207], [156, 200]], 9, k.ink); p.line([[130, 207], [156, 200]], 5, k.furDark);
    // Kädet levällään
    flesh([[62, 106], [34, 104], [24, 74]], 28); palm(23, 64, -0.1);
    flesh([[146, 106], [172, 118], [174, 146]], 28); palm(175, 154, 2.9);
    p.within([[56, 94], [78, 80], [128, 80], [150, 96], [158, 138], [146, 176], [104, 188], [62, 176], [48, 138]], k.skin, 4.4, () => {
      p.oval(142, 140, 20, 60, 'rgba(90,60,40,.16)');
      p.line([[74, 110], [98, 114]], 2.2, k.ink); p.line([[112, 114], [134, 108]], 2.2, k.ink); p.oval(104, 154, 3, 3.6, k.ink);
      for (const d of [0, 11, 22]) p.line([[118 + d * 0.6, 124 + d], [140, 120 + d]], 6, k.main);
    }, 0.7, k.ink);
    p.line([[62, 92], [104, 136], [144, 168]], 19, k.ink); p.line([[62, 92], [104, 136], [144, 168]], 13, k.main); p.line([[64, 90], [106, 133], [146, 165]], 2, k.paper);
    p.shape([[54, 164], [104, 174], [154, 164], [156, 190], [142, 186], [130, 204], [116, 192], [100, 206], [90, 192], [72, 204], [66, 186], [52, 192]], k.main, 4, k.ink, 0.15);
    p.line([[54, 168], [104, 178], [154, 168]], 13, k.ink); p.line([[54, 168], [104, 178], [154, 168]], 8, k.leather); p.oval(104, 177, 11, 10, k.steel, 3.4); p.oval(104, 177, 4, 4, k.ink);
    fur(p, k, 102, 92, 56, 24);
    // Kypärä valahti silmille
    p.c.translate(104, 70); p.c.rotate(0.14); p.c.scale(1.62, 1.62);
    p.oval(0, 0, 20, 19, k.skin, 3);
    p.shape([[-14, 10], [0, 8], [14, 10], [13, 20], [2, 26], [-11, 20]], k.mane, 2.4, k.ink, 0.5);
    p.shape([[-8, 15], [-6, 6], [-2, 15]], k.horn, 1.8, k.ink, 0.1); p.shape([[5, 15], [8, 6], [11, 14]], k.horn, 1.8, k.ink, 0.1);
    p.oval(2, 6, 5.4, 4.6, k.skin, 2.2);
    helmet(p, k, 0, 6, 1.12);
  }, 78 / 72);
}

const box = (draw: Fallen['draw'], over: Partial<Fallen> = {}): Fallen => ({ w: 184, h: 116, ax: 88, ay: 66, draw, ...over });
const both = (f: Fallen): Record<Faction, Fallen> => ({ brute: f, noble: f });
export const FALLEN_FOOT: Partial<Record<UnitKind, Partial<Record<Faction, Fallen>>>> = {
  swordsman: both(box(swordsman)),
  archer: both(box(archer, { h: 122 })),
  spearman: both(box(spearman, { w: 204, h: 132, ax: 92, ay: 72 })),
  shieldBearer: both(box(shieldBearer, { w: 192, h: 134, ax: 90, ay: 72 })),
  worker: both(box(worker, { h: 128, ay: 70 })),
  giant: { brute: box(giant, { w: 284, h: 264, ax: 136, ay: 122 }) },
};
