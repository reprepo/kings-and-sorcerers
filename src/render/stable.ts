// Talli: ratsuväki ja kentaurit. Vain art.ts käyttää tätä. (laatikko 320 x 320, keskikohta 160, 200)
import { boulderPile, bruteScaffold, bruteStone, HIDE, HIDE_DARK, IRON_LIGHT, ironBand, LOG, LOG_DARK, LOG_END, logPile, logWall, raggedBanner } from './brute-structures';
import { INK, type Look } from './drawings';
import type { Ctx, Pen, Pt } from './pen';
import { banner, bar, PLANK, plankPile, scaffold, skull, stake, stonePile, teamTone, TIMBER, tone, tusk, type Stage, type Style } from './structures';
import { shed, shingles, start } from './workshops';

/** Hevosen pää ja kaula, katse vasemmalle. (x, y) on kaulan tyvi. */
function horse(p: Pen, look: Look, x: number, y: number, s: number, coat: string, mane: string): void {
  const at = (pts: readonly Pt[]): Pt[] => pts.map(([a, b]) => [x + a * s, y + b * s]);
  p.shape(at([[-9, 2], [-8, -16], [-13, -20], [-24, -13], [-29, -16], [-28, -23], [-16, -34], [-9, -39], [-6, -46], [-2, -38], [7, -28], [12, -12], [13, 2]]), tone(look, coat), 2.8, INK, 0.45);
  p.shape(at([[-3, -41], [5, -35], [13, -22], [17, 0], [10, 0], [7, -18], [0, -31]]), look === 'ink' ? INK : mane, 1.6, INK, 0.4);
  p.oval(x - 12 * s, y - 30 * s, 1.7 * s, 2 * s, INK);
  p.line(at([[-21, -31], [-17, -19]]), 1.8, look === 'ink' ? INK : '#7a2f22'); // suitset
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
    horse(p, look, 192, 228, 1.12, '#6f4a2e', '#2c1c12'); horse(p, look, 250, 222, 1.12, '#8f8577', '#37302a');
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
    open: () => { if (done) { horse(p, look, 192, 226, 1.1, '#a8693a', '#4a2a17'); horse(p, look, 250, 220, 1.1, '#e9e0d0', '#a99c86'); } },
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
