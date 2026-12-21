// Kuningas, työläinen, tiedustelija ja lähetti: omat Brute- ja Noble-mallit. Vain art.ts käyttää näitä.
import type { Faction } from '../sim/types';
import { body, haloed, head, horse, tool, type Tool, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { arm, beard, fur, hand, horn, kit, rod, type Kit } from './troops';

// ---- Kuningas (commander) ---- (laatikko 128 x 128, jalat 62, 114)

function commander(p: Pen, k: Kit): void {
  const x = 62, y = 117;
  if (k.brute) {
    // Suuri karvaviitta repaleisin helmoin
    p.shape([[40, 58], [22, 84], [12, 113], [26, 118], [36, 112], [50, 120], [64, 114], [78, 120], [92, 113], [108, 116], [100, 84], [84, 58]], k.dark, 3.6, k.ink, 0.3);
    p.line([[16, 110], [38, 114], [64, 112], [90, 113], [104, 111]], 6.5, k.fur);
    body(p, k, x, y, 1.16);
    // Ristikkäinen nahkavyö ja rautavyönsolki
    p.line([[45, 70], [79, 100]], 7.5, k.ink); p.line([[45, 70], [79, 100]], 4, k.leather);
    p.line([[41, 95], [62, 98], [83, 95]], 8, k.ink); p.line([[42, 95], [62, 98], [82, 95]], 4.5, k.leather);
    p.oval(62, 97, 6.5, 6, k.gold, 2.4); p.oval(62, 97, 2.4, 2.4, k.ink);
    fur(p, k, x, 68, 28, 15);
    // Suuri kaksiteräinen sotakirves maahan nojaten (käsi kohdassa 98, 58 kuten Noblella)
    rod(p, k, [99, 118], [99, 48], 4.8);
    p.shape([[98, 72], [85, 68], [80, 86], [86, 106], [98, 100], [111, 108], [118, 86], [111, 66]], k.steel, 3.2, k.ink, 0.25);
    p.line([[84, 74], [82, 86], [86, 98]], 2.2, k.shine);
    p.line([[113, 74], [115, 86], [111, 98]], 2.2, k.shine);
    p.oval(99, 47, 5, 5, k.gold, 2.4);
    arm(p, k, [[76, 72], [88, 74], [97, 60]], 11, k.skin);
    hand(p, k, 98, 58, 6);
    head(p, k, 64, 44, 1.18);
    p.line([[61, 39], [70, 41], [81, 38]], 3.2, k.ink); // tuimat kulmat
    beard(p, k, 70, 54, 1.25);
    // Sarvikruunu: taottu rauta- ja kultapanta, kaarevat sarvet ja joukkueen värinen harja
    horn(p, k, 46, 26, -1, 1.02); horn(p, k, 82, 26, 1, 1.02);
    p.shape([[56, 22], [53, 8], [63, 4], [73, 9], [70, 22]], k.main, 3, k.ink, 0.45);
    p.shape([[43, 35], [42, 21], [54, 25], [63, 14], [72, 25], [84, 21], [84, 35], [63, 38]], k.gold, 3.2, k.ink, 0.08);
    p.line([[44, 31], [63, 34], [83, 31]], 4.4, k.steel);
    for (const gx of [49, 63, 77]) p.oval(gx, 32, 2.2, 2.2, k.ink);
    p.oval(63, 21, 3.6, 3.6, k.look === 'live' ? '#d24a38' : k.main, 2);
    return;
  }
  // Noble: viitta, kultakaulus, valtikkamiekka ja jalokivikruunu
  p.shape([[42, 58], [24, 84], [14, 114], [40, 119], [84, 119], [106, 113], [98, 84], [82, 58]], k.dark, 3.6, k.ink, 0.5);
  p.line([[18, 113], [40, 117], [84, 117], [102, 112]], 6, k.plume); p.line([[14, 115], [40, 120], [84, 120], [106, 114]], 2.2);
  body(p, k, x, y, 1.12);
  p.line([[62, 66], [62, 110]], 5, k.gold);
  p.shape([[40, 68], [50, 60], [76, 60], [86, 68], [62, 80]], k.gold, 3, k.ink, 0.4);
  p.shape([[96, 62], [94, 108], [99, 118], [104, 108], [102, 62]], k.steel, 3, k.ink, 0.05);
  p.line([[86, 63], [112, 63]], 6, k.ink); p.line([[88, 63], [110, 63]], 2.6, k.gold);
  p.oval(99, 50, 5, 5, k.gold, 2.6); p.line([[99, 54], [99, 62]], 5, k.ink);
  p.oval(98, 58, 6, 5.5, k.skin, 2.6);
  head(p, k, 64, 44, 1.18);
  p.shape([[47, 48], [56, 53], [68, 51], [82, 49], [80, 62], [68, 72], [54, 66]], k.mane, 2.8, k.ink, 0.7);
  p.oval(70, 45, 2.2, 3, k.ink); p.oval(79, 45, 2, 2.8, k.ink);
  p.shape([[42, 34], [38, 10], [52, 20], [63, 3], [75, 19], [88, 9], [85, 34], [63, 37]], k.gold, 3.4, k.ink, 0.05);
  for (const [gx, gy] of [[38, 9], [63, 3], [88, 8]] as Pt[]) p.oval(gx, gy + 1, 4, 4, k.look === 'live' && k.unitLook === 'own' ? '#d24a38' : k.main, 2.2);
  p.line([[45, 29], [63, 32], [83, 29]], 2.2);
}

// ---- Tiedustelija (scout) ---- (laatikko 128 x 128, jalat 62, 114)

/** Hirviösusi juoksussa (Brute-scoutin ratsu). Harmahtava turkki erottaa sen heti Noblen hevosesta. */
function wolf(p: Pen, k: Kit): void {
  const wf = k.look === 'live' ? (k.unitLook === 'own' ? '#7a756e' : '#5e5854') : k.fur;
  const wd = k.look === 'live' ? (k.unitLook === 'own' ? '#524e4a' : '#3d3936') : k.furDark;
  const leg = (a: Pt, b: Pt, d: Pt): void => {
    p.line([a, b, d], 11, k.ink); p.line([a, b, d], 6, wf);
    p.oval(d[0] + 2, d[1] + 1, 5, 3.5, wd, 2.2);
  };
  // Tuuhea häntä
  p.shape([[26, 80], [10, 74], [3, 84], [9, 96], [22, 92]], wd, 2.8, k.ink, 0.7);
  leg([36, 92], [24, 103], [17, 115]); leg([46, 94], [46, 106], [38, 116]);
  leg([82, 90], [95, 100], [92, 115]); leg([88, 86], [104, 94], [112, 106]);
  // Vartalo, niskakarvat ja pää
  p.within([[22, 82], [32, 70], [58, 72], [80, 62], [92, 46], [104, 42], [122, 50], [121, 60], [104, 62], [96, 82], [84, 96], [56, 98], [32, 96]],
    wf, 3.4, () => {
      p.line([[24, 96], [58, 98], [92, 88]], 7.5, wd);
      for (const [x, y] of [[38, 80], [52, 82], [66, 78], [80, 70], [90, 56]]) p.line([[x, y], [x - 4, y + 8]], 2, wd);
    }, 0.65, k.ink);
  // Pystyt korvat, silmä ja torahammas
  p.shape([[92, 47], [90, 32], [101, 41]], wd, 2.4, k.ink, 0.15);
  p.shape([[100, 44], [104, 30], [110, 43]], wf, 2.4, k.ink, 0.15);
  p.oval(107, 50, 2.2, 2.6, k.ink); p.line([[102, 46], [111, 47]], 2.4, k.ink);
  p.oval(121, 52, 3, 2.4, k.ink);
  p.shape([[111, 59], [113, 66], [116, 59]], k.horn, 1.4, k.ink, 0);
  p.line([[104, 58], [119, 58]], 2, k.ink);
  // Niskaharja
  p.shape([[76, 65], [82, 50], [92, 46], [89, 60], [84, 72]], wd, 2.4, k.ink, 0.3);
}

function scout(p: Pen, k: Kit): void {
  if (k.brute) {
    wolf(p, k);
    // Repaleinen joukkueen satulaloimi ja nahkavyö
    p.shape([[44, 72], [74, 70], [77, 92], [68, 86], [59, 94], [50, 86], [42, 90]], k.main, 2.8, k.ink, 0.2);
    p.line([[45, 75], [74, 73]], 3.6, k.leather);
    // Ratsastaja kyyryssä eteenpäin
    p.shape([[46, 46], [40, 76], [58, 81], [74, 74], [69, 46]], k.main, 3.2, k.ink, 0.35);
    p.line([[58, 76], [67, 88], [65, 100]], 10, k.ink); p.line([[58, 76], [67, 88], [65, 98]], 5.5, k.furDark);
    fur(p, k, 58, 52, 18, 9);
    head(p, k, 60, 34, 0.94);
    // Turkishuppu ja sulat
    p.shape([[40, 38], [39, 20], [54, 12], [70, 14], [79, 26], [66, 26], [53, 30], [49, 41]], k.fur, 3, k.ink, 0.55);
    for (const [dx, dy] of [[-12, -2], [-2, -8]]) p.shape([[47, 17], [38 + dx, 6 + dy], [28 + dx, 8 + dy], [39 + dx * 0.5, 20]], k.main, 2.2, k.ink, 0.5);
    // Luu- ja rautakaukoputki
    p.shape([[75, 36], [99, 26], [102, 34], [78, 43]], k.horn, 2.6, k.ink, 0);
    p.line([[85, 32], [88, 39]], 3, k.steel); p.line([[95, 28], [98, 35]], 3, k.steel);
    arm(p, k, [[64, 56], [74, 52], [84, 42]], 8.5, k.skin); hand(p, k, 84, 41, 4.4);
    return;
  }
  horse(p, k);
  p.shape([[46, 74], [72, 74], [74, 88], [48, 88]], k.gold, 2.8, k.ink, 0.3);
  p.shape([[48, 46], [42, 76], [60, 80], [74, 74], [70, 46]], k.main, 3.2, k.ink, 0.4);
  p.line([[60, 76], [68, 88], [66, 100]], 10, k.ink); p.line([[60, 76], [68, 88], [66, 98]], 5.5, k.dark);
  head(p, k, 60, 34, 0.92);
  p.shape([[42, 32], [44, 18], [56, 11], [70, 14], [78, 26], [88, 30], [74, 32], [58, 28]], k.main, 3, k.ink, 0.6);
  p.shape([[50, 18], [38, 6], [26, 6], [36, 18], [44, 25]], k.gold, 2.6, k.ink, 0.6);
  p.shape([[76, 36], [98, 27], [101, 34], [79, 43]], k.gold, 2.6, k.ink, 0);
  p.line([[64, 56], [74, 52], [84, 42]], 8, k.ink); p.line([[64, 56], [74, 52], [83, 43]], 4.4, k.main);
}

// ---- Lähetti (messenger) ---- (laatikko 128 x 128, jalat 62, 114)

function messenger(p: Pen, k: Kit): void {
  const x = 52;
  if (k.brute) {
    // Juoksevat jalat nahkasiteissä
    p.line([[48, 88], [35, 100], [18, 102]], 12, k.ink); p.line([[48, 88], [35, 100], [21, 102]], 6.5, k.furDark);
    p.line([[56, 88], [71, 98], [71, 114]], 12, k.ink); p.line([[56, 88], [71, 98], [71, 112]], 6.5, k.furDark);
    p.oval(16, 104, 5.5, 8.5, k.fur, 2.6); p.oval(76, 115, 9.5, 5.5, k.fur, 2.6);
    // Repaleinen turkisviitta
    p.shape([[42, 62], [20, 65], [5, 79], [16, 83], [8, 95], [28, 90], [48, 88]], k.dark, 3, k.ink, 0.35);
    // Sotatorvi lanteella
    p.shape([[38, 86], [26, 94], [21, 106], [31, 108], [38, 96], [46, 90]], k.horn, 2.6, k.ink, 0.6);
    p.line([[25, 101], [33, 104]], 3, k.steel);
    // Vartalo ja turkishartiat
    p.shape([[40, 60], [36, 92], [54, 96], [71, 90], [66, 60]], k.main, 3.4, k.ink, 0.3);
    p.line([[42, 66], [66, 90]], 5.5, k.ink); p.line([[42, 66], [66, 90]], 2.8, k.leather);
    fur(p, k, 53, 64, 19, 9);
    head(p, k, x + 4, 46, 1.04);
    beard(p, k, x + 10, 54, 0.65);
    // Hius- ja sulkaharja sekä joukkueen otsapanta (ei leveää hattua)
    p.shape([[38, 35], [34, 16], [44, 21], [50, 8], [58, 19], [66, 14], [70, 32], [54, 34]], k.mane, 3, k.ink, 0.35);
    p.shape([[46, 22], [32, 6], [20, 8], [32, 22], [44, 28]], k.main, 2.6, k.ink, 0.6);
    p.line([[39, 36], [56, 33], [73, 36]], 7.5, k.ink); p.line([[40, 36], [56, 33], [72, 36]], 4, k.main);
    // Nahkakäärö luupuikoissa
    arm(p, k, [[62, 70], [76, 74], [90, 64]], 9.5, k.skin);
    p.within([[80, 41], [112, 35], [118, 67], [86, 73]], k.look === 'live' ? '#dfc18e' : k.paper, 3.4, () => {
      for (let i = 0; i < 3; i++) p.line([[88, 50 + i * 6.5], [108, 46 + i * 6.5]], 2);
      p.line([[95, 38], [102, 71]], 4.2, k.main); // sidontanauha
    }, 0.12, k.ink);
    rod(p, k, [76, 40], [116, 33], 4.2, k.horn); rod(p, k, [82, 73], [122, 66], 4.2, k.horn);
    p.oval(111, 59, 5, 5, k.look === 'live' ? '#b23222' : k.main, 2.2);
    hand(p, k, 88, 61, 5.2);
    return;
  }
  p.line([[48, 88], [36, 100], [20, 102]], 11, k.ink); p.line([[48, 88], [36, 100], [23, 102]], 6, k.dark);
  p.line([[56, 88], [70, 98], [70, 114]], 11, k.ink); p.line([[56, 88], [70, 98], [70, 112]], 6, k.dark);
  p.oval(17, 104, 5, 8, k.mane, 2.6); p.oval(75, 115, 9, 5, k.mane, 2.6);
  p.shape([[44, 62], [22, 66], [6, 80], [16, 84], [10, 94], [30, 92], [48, 88]], k.dark, 3, k.ink, 0.6);
  p.shape([[42, 60], [38, 92], [54, 96], [70, 90], [64, 60]], k.main, 3.4, k.ink, 0.35);
  head(p, k, x + 4, 46, 1.02);
  p.shape([[40, 34], [44, 20], [58, 16], [70, 22], [72, 33]], k.main, 3, k.ink, 0.6);
  p.shape([[30, 37], [46, 32], [64, 31], [86, 35], [66, 39], [46, 40]], k.main, 3, k.ink, 0.8);
  p.shape([[46, 26], [34, 8], [22, 8], [30, 22], [42, 32]], k.plume, 2.6, k.ink, 0.7);
  p.line([[62, 70], [76, 74], [90, 64]], 9, k.ink); p.line([[62, 70], [76, 74], [88, 65]], 5, k.main);
  p.within([[80, 40], [112, 34], [118, 66], [86, 73]], '#fbf3d9', 3.4, () => {
    for (let i = 0; i < 3; i++) p.line([[88, 50 + i * 6.5], [110, 46 + i * 6.5]], 1.8);
  }, 0.1);
  p.oval(96, 37, 18.5, 5, '#f2e2b5', 3, k.ink, -0.18); p.oval(102, 70, 18.5, 5, '#f2e2b5', 3, k.ink, -0.2);
  p.oval(112, 60, 5, 5, k.look === 'live' && k.unitLook === 'own' ? '#c33b2c' : k.main, 2.2);
  p.oval(88, 60, 5, 5, k.skin, 2.4);
}

// ---- Työläinen (worker) ---- (laatikko 128 x 128, jalat 62, 114)

function workerBody(p: Pen, k: Kit): void {
  const x = 58, y = 116;
  if (k.brute) {
    body(p, k, x, y, 1.06);
    // Karkea nahka- ja turkisesiliina
    p.shape([[50, 74], [48, 102], [58, 108], [76, 102], [73, 74]], k.leather, 2.8, k.ink, 0.25);
    p.line([[49, 89], [64, 92], [76, 88]], 4.2, k.ink); p.line([[50, 89], [64, 92], [75, 88]], 2, k.steel);
    fur(p, k, x, 74, 21, 10);
    head(p, k, x + 3, 58, 1.12);
    beard(p, k, x + 9, 66, 0.72);
    // Rautapantainen nahkalakki pikkusarvilla (erottuu heti Noblen olkihatusta)
    horn(p, k, 43, 42, -1, 0.62); horn(p, k, 78, 42, 1, 0.62);
    p.shape([[40, 48], [41, 32], [53, 25], [68, 26], [80, 34], [81, 47], [61, 44]], k.leather, 3.2, k.ink, 0.55);
    p.line([[41, 45], [61, 41], [80, 45]], 6.5, k.ink); p.line([[42, 45], [61, 41], [79, 45]], 3.2, k.main);
    for (const gx of [49, 61, 73]) p.oval(gx, 43, 1.7, 1.7, k.steel);
    return;
  }
  body(p, k, x, y, 1);
  p.shape([[55, 74], [54, 100], [62, 106], [76, 101], [71, 74]], k.wood, 2.6, k.ink, 0.3);
  p.line([[56, 88], [66, 90], [74, 87]], 1.8);
  head(p, k, x + 3, 58, 1.1);
  // Olkihattu
  p.shape([[43, 43], [46, 28], [60, 22], [75, 27], [80, 42], [62, 46]], k.gold, 3.2, k.ink, 0.6);
  p.line([[45, 39], [61, 43], [79, 38]], 4.6, k.main);
  p.shape([[26, 49], [42, 40], [62, 43], [82, 39], [98, 44], [82, 50], [60, 52], [40, 52]], k.gold, 3.2, k.ink, 0.8);
  p.line([[36, 47], [46, 45]], 1.6); p.line([[80, 45], [90, 45]], 1.6);
}

/** Bruten työkalu on hieman karkeampi ja raskaampi kuin Noblen. */
function bruteTool(p: Pen, k: Kit, kind: Tool, x: number, y: number): void {
  const top = y - (kind === 'hammer' ? 40 : 52);
  p.line([[x, y + 9], [x, top]], 9, k.ink); p.line([[x, y + 8], [x, top]], 4.4, k.leather);
  if (kind === 'pick') p.shape([[x - 28, top + 14], [x - 15, top], [x, top - 7], [x + 15, top], [x + 28, top + 14], [x + 13, top + 10], [x, top + 8], [x - 13, top + 10]], k.steel, 3.2, k.ink, 0.3);
  else if (kind === 'axe') p.shape([[x - 8, top], [x + 5, top - 3], [x + 23, top - 11], [x + 27, top + 7], [x + 21, top + 24], [x + 5, top + 15], [x - 8, top + 13]], k.steel, 3.2, k.ink, 0.25);
  else p.shape([[x - 16, top - 10], [x + 17, top - 10], [x + 18, top + 10], [x - 17, top + 10]], k.steel, 3.2, k.ink, 0.08);
  p.line([[x - 6, top + 4], [x + 6, top + 4]], 3.2, k.horn);
}

function worker(p: Pen, k: Kit, what: Tool = 'pick'): void {
  p.c.save(); p.c.translate(90, 82); p.c.rotate(what === 'axe' ? 0.16 : 0.42);
  if (k.brute) bruteTool(p, k, what, 0, 0); else tool(p, k, what, 0, 0);
  p.c.restore();
  workerBody(p, k);
  arm(p, k, [[70, 78], [80, 87], [90, 83]], k.brute ? 10 : 9, k.brute ? k.skin : k.main);
  hand(p, k, 91, 82, 5.5);
}

function workerBusy(p: Pen, k: Kit): void {
  workerBody(p, k);
  const col = k.brute ? k.skin : k.main, w = k.brute ? 10 : 9;
  arm(p, k, [[48, 78], [64, 88], [82, 80]], w, col);
  arm(p, k, [[70, 76], [80, 82], [88, 78]], w, col);
}

const CIVIC = {
  commander, scout, messenger,
  worker: (p: Pen, k: Kit) => worker(p, k, 'pick'),
  workerWood: (p: Pen, k: Kit) => worker(p, k, 'axe'),
  workerBuild: (p: Pen, k: Kit) => worker(p, k, 'hammer'),
  workerBusy,
};
export type Civic = keyof typeof CIVIC;

export function drawCivic(c: Ctx, kind: Civic, faction: Faction, look: UnitLook): void {
  const k = kit(look, faction);
  haloed(c, look, (f) => { f.translate(4, 5); CIVIC[kind](new Pen(f, 300, k.ink, 0.7), k); }, 0.94);
}
