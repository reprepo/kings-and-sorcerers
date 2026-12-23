// Talli: ratsuväki ja kentaurit. Pilttuissa ovat joukkojen ratsut: Noblella hevoset, Brutella sotasiat. Vain art.ts käyttää tätä. (laatikko 320 x 320, keskikohta 160, 200)
import { boulderPile, bruteScaffold, bruteStone, HIDE, HIDE_DARK, IRON_LIGHT, ironBand, LOG, LOG_DARK, LOG_END, logPile, logWall, raggedBanner } from './brute-structures';
import { INK, type Look } from './drawings';
import type { Ctx, Pen, Pt } from './pen';
import { banner, bar, partPen, PLANK, plankPile, scaffold, skull, stake, stonePile, teamTone, TIMBER, tone, tusk, type Stage, type Style } from './structures';
import { shed, shingles, start } from './workshops';

/** Ratsun pään liike: at siirtää piirroksen pisteet paikoilleen, flick on korvan heilahdus. nod = nyökkäys radiaaneina vaiheesta t,
 *  loose = miten vapaasti kohta kääntyy (0 = kaulan tyvi pysyy paikallaan, 1 = pää). */
function headMotion(st: Style, x: number, y: number, s: number, lag: number, nod: (t: number) => number, loose: (a: number, b: number) => number): { at: (pts: readonly Pt[]) => Pt[]; flick: number } {
  const still = st.pose === undefined, t = still ? 0 : (st.pose! + lag) * Math.PI * 2, co = Math.cos(still ? 0 : nod(t)), si = Math.sin(still ? 0 : nod(t));
  return {
    at: (pts) => pts.map(([a, b]) => { const k = Math.min(1, Math.max(0, loose(a, b))), X = a * co + b * si, Y = b * co - a * si; return [x + (a + (X - a) * k) * s, y + (b + (Y - b) * k) * s]; }),
    flick: still ? 0 : Math.max(0, Math.sin(t + 2)) ** 6 * 5,
  };
}
/** Hevosen pää ja kaula, katse vasemmalle, samaa näköä kuin ratsuväen hevoset: harja, korvat, silmä, turpa ja suitset.
 *  (x, y) on kaulan tyvi. pose nyökyttää päätä ja heilauttaa korvaa, lag siirtää sen vaihetta. */
function horse(c: Ctx, st: Style, x: number, y: number, s: number, coat: string, mane: string, blaze: boolean, lag: number): void {
  const { look } = st, ink = look === 'ink', p = partPen(c, 736 + lag * 10);
  const { at, flick } = headMotion(st, x, y, s, lag, (t) => 0.09 * Math.sin(t) + 0.04 * Math.sin(2 * t), (_, b) => (4 - b) / 26); // ylempänä oleva kohta kääntyy enemmän
  const hair = ink ? INK : mane, hide = tone(look, coat);
  p.shape(at([[-1, -43], [3 + flick, -55], [6, -41]]), hide, 2.4, INK, 0.1); // takimmainen korva
  p.shape(at([[-11, 6], [-9, -11], [-12, -19], [-19, -14], [-27, -8], [-32, -11], [-33, -19], [-25, -29], [-15, -41], [-7, -45], [3, -41], [11, -27], [16, -9], [18, 6]]), hide, 2.8, INK, 0.5);
  if (blaze && !ink) p.shape(at([[-14, -39], [-11, -37], [-25, -20], [-30, -20]]), '#f6ecdc', 0, INK, 0.3);
  if (!ink) p.shape(at([[-32, -19], [-26, -21], [-23, -11], [-27, -8.5], [-32, -11]]), 'rgba(40,24,18,.32)', 0, INK, 0.5); // tumma turpa
  p.shape(at([[-6, -46], [4, -44], [14, -30], [21, -8], [23, 6], [15, 6], [12, -6], [13, -13], [7, -19], [8, -26], [1, -31], [1, -37]]), hair, 1.8, INK, 0.45);
  p.shape(at([[-6, -46], [-14, -41], [-18, -33], [-12, -36], [-4, -41]]), hair, 1.4, INK, 0.4); // otsaharja
  p.shape(at([[-10, -42], [-9 - flick, -54], [-3, -44]]), hide, 2.4, INK, 0.1);
  const [eye, glint, nose] = at([[-15, -31], [-15.8, -32], [-29.5, -16.5]]) as [Pt, Pt, Pt];
  p.oval(...eye, 2.3 * s, 2.7 * s, INK); if (!ink) p.oval(...glint, 0.9, 0.9, '#fff');
  p.oval(...nose, 1.5 * s, 1.1 * s, INK); p.line(at([[-32, -12], [-26, -13]]), 1.5);
  const strap = ink ? INK : '#8c2f22'; // suitset
  p.line(at([[-26.5, -28], [-23, -20], [-20.5, -13]]), 2.2, strap); p.line(at([[-23, -20], [-13, -25], [-8, -34], [-5, -43]]), 2, strap);
}
/** Sotasian pää ja niska, katse vasemmalle: sama ratsu kuin Bruten ratsuväellä (harjakset, syöksyhampaat, kärsä). Liikkuu kuten horse. */
function warBoar(c: Ctx, st: Style, x: number, y: number, s: number, coat: string, dark: string, lag: number): void {
  const { look } = st, ink = look === 'ink', p = partPen(c, 746 + lag * 10);
  const { at, flick } = headMotion(st, x, y, s, lag, (t) => 0.1 * Math.sin(t) + 0.05 * Math.sin(3 * t), (a) => (8 - a) / 26); // edempänä oleva kohta kääntyy enemmän
  const hide = tone(look, coat), shadow = ink ? INK : dark, ivory = ink ? '#e3cf9f' : '#f3e6c8';
  p.shape(at([[-15, -36], [-12, -46], [-6, -41], [-2, -52], [4, -45], [10, -54], [14, -44], [21, -47], [23, -30], [6, -30]]), shadow, 2, INK, 0.1); // harjakset
  p.within(at([[-10, 6], [-17, -3], [-28, -5], [-36, -8], [-37, -19], [-28, -25], [-18, -35], [-4, -41], [12, -41], [23, -33], [24, 6]]), hide, 2.8, () => {
    if (!ink) for (const [a, b] of [[4, -30], [12, -24], [6, -16], [15, -10], [4, -4]] as const) p.line(at([[a, b], [a + 4, b + 7]]), 1.8, dark);
  }, 0.5);
  p.oval(...at([[-36, -14]])[0]!, 4 * s, 6.2 * s, tone(look, '#c6936c'), 2.4); // kärsä
  for (const b of [-16.5, -11.5]) p.oval(...at([[-36.8, b]])[0]!, 1 * s, 1.2 * s, INK);
  p.shape(at([[-19, -4], [-24, -11], [-31, -25], [-24, -20], [-15, -9]]), ivory, 2, INK, 0.4); // syöksyhammas
  p.shape(at([[-10, -36], [-5 - flick, -50], [3, -36], [-1, -25], [-8, -27]]), shadow, 2.2, INK, 0.35); // korva
  const [eye, glint] = at([[-18, -25], [-18.8, -26]]) as [Pt, Pt];
  p.oval(...eye, 2.2 * s, 2.4 * s, INK); if (!ink) p.oval(...glint, 0.9, 0.9, '#fff');
}
function hay(p: Pen, look: Look, x: number, y: number, s = 1): void {
  p.shape([[x - 20 * s, y], [x - 16 * s, y - 15 * s], [x - 3 * s, y - 24 * s], [x + 13 * s, y - 17 * s], [x + 21 * s, y]], tone(look, '#e8c65c'), 2.8, INK, 0.5);
  for (const [a, b, c, d] of [[-11, -4, -7, -14], [-2, -6, 0, -18], [7, -4, 6, -13], [13, -3, 15, -9]]) p.line([[x + a * s, y + b * s], [x + c * s, y + d * s]], 1.6, look === 'ink' ? INK : '#a77f25');
}
function trough(p: Pen, look: Look, x: number, y: number, color: string): void {
  p.shape([[x, y], [x - 4, y - 17], [x + 48, y - 21], [x + 45, y - 4]], tone(look, color), 3, INK, 0.05);
  p.shape([[x + 1, y - 15], [x + 5, y - 20], [x + 43, y - 23], [x + 43, y - 18]], tone(look, '#6ba3b5'), 2, INK, 0.1);
}
function horseshoe(p: Pen, look: Look, x: number, y: number, r: number, color: string): void {
  const arc: Pt[] = [];
  for (let i = 0; i <= 8; i++) { const a = Math.PI * (0.72 + (i / 8) * 1.56); arc.push([x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r]); }
  p.line(arc, 9); p.line(arc, 4.6, tone(look, color));
}

/** Brute Talli: hirsikatos nahkakaton alla, kallo harjalla ja teroitettu aitaus. */
function bruteStable(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 735, true), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  const { stone } = bruteStone(st);
  if (stage === 'frame') {
    p.shape([[36, 254], [40, 232], [146, 238], [272, 226], [274, 246], [146, 260]], stone, 3.4, INK, 0.18);
    for (const x of [38, 146, 208, 270]) bar(p, look, [x, 240], [x, 162], 6.4, LOG);
    bar(p, look, [36, 164], [148, 164], 6, LOG); bar(p, look, [146, 164], [272, 156], 6, LOG);
    for (const x of [38, 146]) bar(p, look, [x, 164], [92, 110], 5.6, LOG_DARK);
    bar(p, look, [90, 110], [238, 102], 6, LOG_DARK);
    bruteScaffold(p, look, 170, 240, 136, 262, 2); logPile(p, look, 58, 290, 3); boulderPile(p, look, 222, 290);
    return;
  }
  // Hirsipääty ja avoin pilttuurivi
  p.within([[36, 250], [38, 164], [92, 110], [146, 164], [146, 256]], tone(look, LOG), 3.6, () => logWall(p, look, 32, 108, 150, 258, 8, 'none'), 0.04);
  p.within([[146, 256], [146, 164], [272, 156], [272, 242]], ink ? '#cdb88a' : '#3a281a', 3.6, () => {
    if (!done) return;
    warBoar(c, st, 194, 227, 1.03, '#8a6242', '#4a3122', 0); warBoar(c, st, 253, 221, 1.03, '#84786a', '#40372f', 0.45);
  }, 0.04);
  p.within([[146, 256], [146, 224], [272, 212], [272, 242]], tone(look, LOG_DARK), 3.2, () => logWall(p, look, 144, 208, 276, 258, 3, 'none'), 0.04);
  for (const x of [148, 210, 270]) bar(p, look, [x, 250 - (x - 148) * 0.09], [x, 162 - (x - 148) * 0.05], 6.4, LOG);

  if (done) {
    p.within([[88, 98], [240, 90], [288, 164], [148, 174]], tone(look, HIDE), 4, () => {
      p.shape([[128, 92], [184, 90], [232, 172], [184, 176]], t.roof, 2.4, INK, 0.04);
      for (let j = 1; j < 4; j++) p.line([[98 + j * 13, 100 + j * 19], [250 + j * 10, 92 + j * 19]], 2.2, ink ? INK : HIDE_DARK);
      for (const x of [112, 252]) p.line([[x, 94], [x + 46, 172]], 2, ink ? INK : HIDE_DARK);
    }, 0.08);
    bar(p, look, [98, 88], [26, 176], 6.5, LOG_DARK); bar(p, look, [82, 88], [152, 176], 6.5, LOG_DARK);
  } else {
    for (let i = 0; i < 5; i++) { const u = i / 4; bar(p, look, [88 + 152 * u, 98 - 8 * u], [148 + 138 * u, 172 - 10 * u], 4.4, LOG); }
    p.within([[88, 98], [156, 94], [186, 170], [148, 174]], t.roof, 3.4, () => {}, 0.06);
  }
  // Portti päädyssä (vastaa BUSY.stable.door)
  p.within([[56, 250], [58, 194], [92, 178], [126, 194], [128, 256]], ink ? '#5a4029' : '#321f13', 3.6, () => { if (done) hay(p, look, 106, 256, 1); }, 0.14);
  if (!done) { bruteScaffold(p, look, 206, 286, 124, 264, 2); logPile(p, look, 148, 290, 3); boulderPile(p, look, 56, 290); return; }
  for (const [a, b] of [[56, 30], [128, 152]]) p.within([[a, 196], [b, 202], [b, 264], [a, 252]], tone(look, LOG_DARK), 3.2, () => {
    for (const y of [214, 242]) ironBand(p, look, [Math.min(a, b), y], [Math.max(a, b), y], 3.8);
  }, 0.05);
  skull(p, look, 92, 98, 1.3); horseshoe(p, look, 92, 150, 15, IRON_LIGHT);
  tusk(p, look, 52, 180, -1, 0.8); tusk(p, look, 132, 180, 1, 0.8);
  // Piha: paaluaitaus, kaukalo ja heinää
  bar(p, look, [196, 282], [292, 262], 4.6, LOG);
  for (const x of [200, 224, 248, 272, 290]) stake(p, look, x, 292 - (x - 200) * 0.2, x + 3, 250 - (x - 200) * 0.2);
  trough(p, look, 128, 294, LOG_END); hay(p, look, 46, 292, 1.05);
  raggedBanner(p, st, 236, 94, 46, 0.95);
}

export function drawStable(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { bruteStable(c, st, stage); return; }
  const p = start(c, st, stage, 730, true), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  shed(p, look, stage, {
    x0: 38, xm: 146, x1: 270, y: 250, wall: 84, peak: 54, wallColor: '#d9b27a', sideColor: '#c39a62',
    open: () => { if (done) { horse(c, st, 192, 229, 1.03, '#a8693a', '#4a2a17', true, 0); horse(c, st, 250, 223, 1.03, '#e9e0d0', '#a99c86', false, 0.45); } },
    roof: (r) => {
      shingles(p, r, ink ? null : '#a9743f', ink ? INK : 'rgba(70,40,18,.6)', 4, 10);
      for (const u of [0.08, 0.72]) p.shape([r.at(u, -0.1), r.at(u + 0.2, -0.1), r.at(u + 0.2, 1.1), r.at(u, 1.1)], t.roof, 2.4, INK, 0); // joukkueen raidat
    },
  });
  if (stage === 'frame') { scaffold(p, look, 170, 236, 136, 262, 2); plankPile(p, look, 62, 290, 4); stonePile(p, look, 222, 290); return; }
  // Pilttuiden puoliovet ja tolpat pitkällä sivulla
  for (const [a, b] of [[150, 208], [212, 268]]) {
    const y = (x: number): number => 250 - (x - 146) * 0.1;
    p.within([[a, y(a)], [a, y(a) - 30], [b, y(b) - 30], [b, y(b)]], tone(look, PLANK), 3, () => {
      p.line([[a, y(a) - 2], [b, y(b) - 28]], 3.4, ink ? INK : '#8a5f35'); p.line([[a, y(a) - 28], [b, y(b) - 2]], 3.4, ink ? INK : '#8a5f35');
    }, 0.02);
  }
  for (const x of [210, 270]) bar(p, look, [x, 246 - (x - 146) * 0.1], [x, 168 - (x - 146) * 0.05], 5, TIMBER);
  // Portti päädyssä (vastaa BUSY.stable.door)
  p.within([[58, 250], [58, 196], [72, 182], [112, 182], [126, 196], [126, 256]], ink ? '#5a4029' : '#3a281a', 3.4, () => { if (done) hay(p, look, 104, 256, 1); }, 0.15);
  if (!done) { scaffold(p, look, 206, 284, 124, 264, 2); plankPile(p, look, 150, 290, 4); stonePile(p, look, 60, 290); return; }
  for (const [a, b] of [[58, 32], [126, 150]]) p.within([[a, 196], [b, 202], [b, 264], [a, 252]], tone(look, '#a3713f'), 3, () => {
    p.line([[a, 198], [b, 262]], 3.4, ink ? INK : '#6b4527'); p.line([[b, 204], [a, 250]], 3.4, ink ? INK : '#6b4527');
  }, 0.05);
  horseshoe(p, look, 92, 150, 16, '#c9d0d4');
  // Piha: aitaus, kaukalo ja heinää
  for (const dy of [0, 13]) bar(p, look, [198, 276 + dy], [292, 258 + dy], 3.6, PLANK);
  for (const x of [200, 230, 260, 290]) bar(p, look, [x, 296 - (x - 200) * 0.19], [x, 266 - (x - 200) * 0.19], 4.6, TIMBER);
  trough(p, look, 128, 294, '#9a6b3d'); hay(p, look, 50, 292, 1.05);
  banner(p, st, 236, 92, 46, 0.95);
}
