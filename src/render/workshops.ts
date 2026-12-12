// Saha, seppä ja konepaja. Kaikki perustuvat samaan harjakattoiseen taloon. Vain art.ts käyttää näitä.
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, earth, pennon, PLANK, plankPile, scaffold, SIDE, site, skull, STONE, stonePile, teamTone, TIMBER, tone, WALL, type Stage, type Style } from './structures';

interface Shed {
  x0: number; xm: number; x1: number; // päädyn vasen reuna, kulma ja pitkän sivun loppu
  y: number; wall: number; peak: number;
  wallColor: string; sideColor: string;
  open?: () => void;                  // avoimen pitkän sivun sisältö
  roof: (w: Roof) => void;            // katon pinta, leikattu kattoon
}
interface Roof { at: (u: number, v: number) => Pt } // u = harjan suunta, v = harjalta räystäälle

/** Talo päädystä ja pitkältä sivulta. Vaiheet: runko, katto kesken, valmis. */
function shed(p: Pen, look: Look, stage: Stage, o: Shed): void {
  const { x0, xm, x1, y, wall, peak } = o, w = xm - x0, ax = (x0 + xm) / 2, top = y - wall, ink = look === 'ink';
  const ridge: [Pt, Pt] = [[ax - 4, top - peak - 9], [x1 - w * 0.34, top - peak - 16]], eaves: [Pt, Pt] = [[xm + 2, top + 8], [x1 + 13, top - 1]];
  const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const at = (u: number, v: number): Pt => mix(mix(ridge[0], ridge[1], u), mix(eaves[0], eaves[1], u), v);
  if (stage === 'frame') {
    p.shape([[x0, y + 2], [x0, y - 14], [xm, y - 9], [x1, y - 20], [x1, y - 4], [xm, y + 9]], tone(look, STONE), 3, INK, 0);
    for (const x of [x1, (x1 + xm) / 2]) { bar(p, look, [x, y - 16], [x, top], 5, TIMBER); bar(p, look, [x, top], [x - w * 0.4, top - peak - 6], 3.8, TIMBER); }
    bar(p, look, [xm, top + 2], [x1 + 2, top - 5], 5); bar(p, look, [ax, top - peak], [x1 - w * 0.38, top - peak - 8], 5);
    for (const x of [x0, xm]) { bar(p, look, [x, y - 8], [x, top], 5.4, TIMBER); bar(p, look, [x, top + 2], [ax, top - peak], 4.6, TIMBER); }
    bar(p, look, [x0, top], [xm, top], 5);
    return;
  }
  const timber = ink ? INK : '#8a5f35';
  p.within([[x0, y - 2], [x0, top], [ax, top - peak], [xm, top], [xm, y + 6]], tone(look, o.wallColor), 3.4, () => {
    p.line([[x0 - 4, top + 4], [xm + 4, top + 4]], 5, timber, 0); p.line([[ax, top - peak], [ax, top + 4]], 4.4, timber, 0);
  }, 0.02);
  p.within([[xm, y + 6], [xm, top], [x1, top - 7], [x1, y - 8]], o.open ? (ink ? '#cdb88a' : '#4a3524') : tone(look, o.sideColor), 3.4, () => {
    if (!o.open) { if (ink) p.hatch([xm + 8, top + 8], [x1 - 6, top + 2], [5, 12], 10, 1.6); else p.shape([[xm, top - 8], [x1 + 4, top - 12], [x1 + 4, top + 8], [xm, top + 18]], 'rgba(60,40,24,.25)', 0, INK, 0); }
  }, 0.02);
  if (o.open) { o.open(); for (const t of [0.01, 0.99]) { const x = xm + (x1 - xm) * t; bar(p, look, [x, y + 4 - 12 * t], [x, top], 5.6, TIMBER); } }
  if (stage === 'done') p.within([ridge[0], ridge[1], eaves[1], eaves[0]], ink ? PAPER : '#b98a54', 3.8, () => o.roof({ at }), 0.02);
  else {
    for (let i = 0; i < 5; i++) bar(p, look, at(i / 4, 0), at(i / 4, 1), 3.8, TIMBER);
    bar(p, look, at(0, 0.5), at(1, 0.5), 3.6); bar(p, look, at(0, 0), at(1, 0), 4.6);
    p.within([at(0, 0), at(0.42, 0), at(0.5, 1), at(0, 1)], ink ? PAPER : '#b98a54', 3.4, () => o.roof({ at }), 0.02);
  }
  bar(p, look, [ridge[0][0] + 2, ridge[0][1] + 1], [x0 - 10, top + 9], 5, '#8a5f35'); bar(p, look, [ridge[0][0] + 2, ridge[0][1] + 1], [xm + 2, top + 10], 5, '#8a5f35');
}
/** Paanukatto: vaakarivit ja limittyvät saumat. */
function shingles(p: Pen, r: Roof, color: string | null, lines: string, rows = 4, cols = 9): void {
  if (color) p.shape([r.at(-0.1, -0.1), r.at(1.1, -0.1), r.at(1.1, 1.1), r.at(-0.1, 1.1)], color, 0, INK, 0);
  for (let j = 1; j < rows; j++) p.line([r.at(0, j / rows), r.at(1, j / rows)], 1.9, lines);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const u = (i + (j % 2) * 0.5 + 0.2) / cols; p.line([r.at(u, j / rows), r.at(u, (j + 0.9) / rows)], 1.5, lines); }
}
const start = (c: Ctx, st: Style, stage: Stage, seed: number, big: boolean): Pen | null => {
  const p = new Pen(c, seed, INK, 0.9);
  if (stage === 'site') { if (big) site(p, st.look, 48, 88, 272, 296); else site(p, st.look, 36, 62, 220, 238); return null; }
  if (big) earth(p, st.look, 160, 246, 144, 62); else earth(p, st.look, 128, 188, 104, 56);
  if (st.look === 'colour') shade(c, big ? 170 : 128, big ? 254 : 200, big ? 134 : 92, big ? 26 : 19, 0.3);
  return p;
};

// ---- Saha ---- (laatikko 256 x 256, keskikohta 128, 150)
function logs(p: Pen, look: Look, x: number, y: number, rows: number, len = 46, r = 9): void {
  for (let j = 0; j < rows; j++) for (let i = 0; i < rows - j; i++) {
    const X = x + i * r * 2 + j * r, Y = y - j * r * 1.6;
    p.shape([[X, Y - r], [X + len, Y - r - 7], [X + len, Y + r - 7], [X, Y + r]], tone(look, i % 2 ? '#9a683a' : '#a97845'), 2.8, INK, 0.05);
    p.line([[X + 12, Y - 2], [X + len - 8, Y - 8]], 1.5);
    p.oval(X, Y, r * 0.92, r, tone(look, '#ecc88c'), 2.8); p.oval(X, Y, r * 0.42, r * 0.48, null, 1.4);
  }
}
export function drawLumberMill(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 700, false), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  shed(p, look, stage, {
    x0: 34, xm: 84, x1: 206, y: 196, wall: 76, peak: 42, wallColor: '#c99b62', sideColor: '#b58852',
    open: () => {
      // Suuri sahanterä ja tukki pöydällä
      const teeth: Pt[] = [];
      for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, r = i % 2 ? 29 : 37; teeth.push([148 + Math.cos(a) * r, 158 + Math.sin(a) * r]); }
      p.shape(teeth, tone(look, '#dfe5e8'), 3, INK, 0); p.oval(148, 158, 20, 20, null, 1.6); p.oval(148, 158, 6, 6, tone(look, '#8d9396'), 2.6);
      p.shape([[92, 172], [204, 162], [204, 174], [92, 185]], tone(look, PLANK), 3, INK, 0.02);
      for (const x of [104, 190]) bar(p, look, [x, 180 - (x - 92) * 0.08], [x - 3, 202 - (x - 92) * 0.08], 4, TIMBER);
      p.shape([[90, 150], [134, 146], [134, 168], [90, 173]], tone(look, '#9a683a'), 3, INK, 0.1); p.oval(91, 161, 9, 12, tone(look, '#ecc88c'), 3); p.oval(91, 161, 4, 5.5, null, 1.4);
    },
    roof: (r) => {
      shingles(p, r, ink ? null : '#b07f49', ink ? INK : 'rgba(70,40,18,.6)', 3, 8);
      p.shape([r.at(0.36, -0.1), r.at(0.64, -0.1), r.at(0.64, 1.1), r.at(0.36, 1.1)], t.roof, 2.4, INK, 0); // joukkueen raita
    },
  });
  if (stage === 'frame') { scaffold(p, look, 120, 168, 116, 204, 2, false); plankPile(p, look, 40, 232, 3); return; }
  if (!done) { scaffold(p, look, 170, 216, 104, 204, 2, false); plankPile(p, look, 40, 230, 4); return; }
  // Kirves oven yllä, ovi, tukkipino ja laudat
  p.within([[46, 194], [46, 150], [72, 150], [72, 198]], ink ? '#5a4029' : '#6b4527', 2.8, () => { p.line([[59, 146], [59, 200]], 1.8, ink ? PAPER : '#9a6b3d'); }, 0.05);
  p.shape([[44, 132], [74, 132], [74, 146], [44, 146]], t.roof, 2.6, INK, 0.05);
  logs(p, look, 24, 228, 3, 48, 8.5);
  plankPile(p, look, 138, 226, 4); plankPile(p, look, 186, 219, 3);
  banner(p, st, 186, 64, 42, 0.7);
}

// ---- Seppä ---- (laatikko 256 x 256)
export function drawBlacksmith(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 710, false), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  const chimney = (h: number): void => {
    p.within([[164, 110], [168, 110 - h], [200, 108 - h], [206, 120]], tone(look, '#8f877c'), 3.6, () => {
      for (let j = 0; j < h / 14; j++) for (let i = 0; i < 4; i++) p.line([[162 + i * 13 + (j % 2) * 6, 104 - j * 14], [171 + i * 13 + (j % 2) * 6, 104 - j * 14]], 1.8, ink ? INK : 'rgba(50,40,34,.6)');
      if (!ink) p.shape([[190, 130], [190, 0], [220, 0], [220, 130]], 'rgba(40,30,30,.25)', 0, INK, 0);
    }, 0.03);
    if (h > 70) p.shape([[162, 114 - h], [163, 101 - h], [205, 99 - h], [206, 112 - h]], tone(look, '#aaa196'), 3.2, INK, 0.05);
  };
  if (stage !== 'frame') chimney(done ? 94 : 50);
  shed(p, look, stage, {
    x0: 36, xm: 94, x1: 214, y: 194, wall: 66, peak: 44, wallColor: '#b5aa98', sideColor: '#a1968a',
    open: () => {
      // Ahjo hehkuu
      p.within([[150, 192], [150, 158], [166, 146], [190, 146], [204, 156], [204, 186]], tone(look, '#7d746a'), 3, () => {
        p.shape([[160, 194], [160, 166], [177, 156], [194, 166], [194, 190]], ink ? PAPER : '#ffb938', 2.4, INK, 0.3);
        if (!ink) { p.shape([[166, 192], [170, 172], [178, 162], [185, 174], [188, 190]], '#fff0a8', 0, INK, 0.5); } else p.line([[168, 188], [174, 172], [180, 184], [186, 170], [189, 186]], 2.4);
      }, 0.2);
      if (!ink) { const g = c.createRadialGradient(177, 176, 5, 177, 176, 72); g.addColorStop(0, 'rgba(255,180,70,.6)'); g.addColorStop(1, 'rgba(255,150,40,0)'); c.fillStyle = g; c.fillRect(98, 124, 118, 78); }
      // Työkaluja seinällä
      for (const x of [108, 120, 132]) { p.line([[x, 142], [x, 162]], 3.4, ink ? INK : '#d9c7a4'); p.line([[x - 4, 143], [x + 4, 143]], 4, ink ? INK : '#c9d0d4'); }
    },
    roof: (r) => shingles(p, r, ink ? null : '#6f7280', ink ? INK : 'rgba(30,30,44,.65)', 4, 9),
  });
  if (stage === 'frame') { scaffold(p, look, 134, 184, 112, 204, 2, false); stonePile(p, look, 50, 230); plankPile(p, look, 150, 232, 2); return; }
  if (!done) { scaffold(p, look, 166, 216, 84, 204, 2, false); stonePile(p, look, 50, 230); return; }
  p.within([[50, 194], [50, 160], [58, 150], [70, 150], [79, 160], [79, 198]], ink ? '#5a4029' : '#5f3d22', 2.8, () => { p.line([[64, 148], [64, 200]], 1.8, ink ? PAPER : '#9a6b3d'); }, 0.2);
  // Markiisi joukkueen värissä pajan edessä
  p.within([[94, 132], [222, 122], [230, 138], [92, 149]], tone(look, '#f4ead0'), 3.2, () => { for (let i = 0; i < 4; i++) p.shape([[96 + i * 36, 110], [114 + i * 36, 110], [114 + i * 36, 160], [94 + i * 36, 160]], t.roof, 0, INK, 0); }, 0.02);
  // Kyltti: vasara
  p.line([[34, 128], [12, 128]], 4.4); p.shape([[6, 134], [33, 134], [33, 158], [6, 158]], tone(look, '#e2c084'), 2.8, INK, 0.08); p.line([[19, 155], [19, 142]], 3.4); p.line([[12, 141], [27, 141]], 6);
  // Alasin pölkyllä, hehkuva miekka, ja sammutustynnyri
  p.shape([[106, 232], [108, 212], [136, 212], [138, 232]], tone(look, '#a3713f'), 3, INK, 0.1);
  p.shape([[94, 196], [112, 193], [148, 193], [148, 201], [134, 205], [132, 212], [112, 212], [110, 204]], tone(look, '#6c7176'), 3.2, INK, 0.2);
  p.line([[104, 190], [160, 184]], 7); p.line([[104, 190], [136, 187]], 3.4, tone(look, '#d9dee0')); p.line([[134, 187], [158, 184]], 3.6, ink ? PAPER : '#ff9a2e');
  p.within([[176, 226], [173, 202], [202, 202], [200, 226]], tone(look, '#9a6b3d'), 3, () => { for (const y of [209, 219]) p.line([[170, y], [206, y]], 2.6, ink ? INK : '#5f666b'); }, 0.15); p.oval(188, 202, 14, 5, tone(look, '#6ba3b5'), 2.6);
}

// ---- Konepaja ---- (laatikko 320 x 320, keskikohta 160, 200)
function gear(p: Pen, look: Look, x: number, y: number, r: number, color: string): void {
  const pts: Pt[] = [], n = 9;
  for (let i = 0; i < n * 4; i++) { const a = (i / (n * 4)) * Math.PI * 2, k = i % 4 < 2 ? r : r * 0.78; pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k]); }
  p.shape(pts, tone(look, color), 3.2, INK, 0); p.oval(x, y, r * 0.36, r * 0.36, look === 'ink' ? INK : '#5a4632', 2.6);
}
export function drawWorkshop(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 720, true), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  shed(p, look, stage, {
    x0: 38, xm: 146, x1: 270, y: 250, wall: 96, peak: 60, wallColor: WALL, sideColor: SIDE,
    roof: (r) => { // raidallinen katto, jossa valoaukko
      for (let i = 0; i < 6; i++) p.shape([r.at(i / 6, -0.1), r.at((i + 1) / 6, -0.1), r.at((i + 1) / 6, 1.1), r.at(i / 6, 1.1)], i % 2 ? tone(look, '#f0e2be') : t.roof, 1.8, INK, 0);
      for (let j = 1; j < 4; j++) p.line([r.at(0, j / 4), r.at(1, j / 4)], 1.8, ink ? INK : 'rgba(50,30,20,.45)');
      p.shape([r.at(0.52, 0.28), r.at(0.78, 0.28), r.at(0.8, 0.68), r.at(0.54, 0.68)], ink ? PAPER : '#57708a', 3, INK, 0); p.line([r.at(0.65, 0.28), r.at(0.67, 0.68)], 2.4);
    },
  });
  if (stage === 'frame') { scaffold(p, look, 170, 236, 130, 262, 2); plankPile(p, look, 62, 290, 4); stonePile(p, look, 222, 290); return; }
  // Suuri portti päädyssä
  p.within([[54, 250], [54, 186], [70, 170], [112, 170], [130, 186], [130, 256]], ink ? '#5a4029' : '#3a281a', 3.4, () => {
    if (!done) return;
    if (!ink) { const g = c.createRadialGradient(92, 220, 4, 92, 220, 56); g.addColorStop(0, 'rgba(255,190,90,.55)'); g.addColorStop(1, 'rgba(255,170,60,0)'); c.fillStyle = g; c.fillRect(50, 160, 90, 100); }
    // Katapultin runko sisällä
    p.line([[62, 240], [122, 240]], 8, ink ? PAPER : PLANK); p.line([[86, 240], [104, 192]], 7, ink ? PAPER : TIMBER); p.line([[108, 240], [70, 196]], 6, ink ? PAPER : TIMBER);
    p.oval(72, 246, 11, 11, ink ? PAPER : TIMBER, 3); p.oval(112, 246, 11, 11, ink ? PAPER : TIMBER, 3);
  }, 0.15);
  if (!done) { scaffold(p, look, 206, 284, 118, 264, 2); plankPile(p, look, 150, 290, 4); stonePile(p, look, 60, 290); return; }
  // Ovilehdet auki sivuille ja ikkuna pitkällä sivulla
  for (const [a, b] of [[54, 30], [130, 152]]) p.within([[a, 186], [b, 192], [b, 262], [a, 252]], tone(look, '#a3713f'), 3, () => { p.line([[Math.min(a, b), 204], [Math.max(a, b), 204]], 3.4, ink ? INK : '#5f666b'); p.line([[Math.min(a, b), 240], [Math.max(a, b), 242]], 3.4, ink ? INK : '#5f666b'); }, 0.03);
  p.shape([[176, 216], [176, 188], [204, 186], [204, 214]], ink ? INK : '#33414f', 3, INK, 0.05); p.shape([[222, 213], [222, 185], [250, 183], [250, 211]], ink ? INK : '#33414f', 3, INK, 0.05);
  // Rattaat päädyn yläosassa
  gear(p, look, 92, 132, 24, '#e0a93c'); gear(p, look, 122, 152, 12, '#b9bec2');
  // Nosturi oikealla, siinä koukku ja tynnyri
  bar(p, look, [284, 280], [284, 132], 6.5, TIMBER); bar(p, look, [284, 140], [232, 108], 5.4, TIMBER); bar(p, look, [284, 168], [256, 124], 3.8, TIMBER);
  // Osia pihalla: pyörä, hammasratas, laudat
  p.line([[236, 112], [236, 222]], 2.6); p.shape([[226, 222], [246, 222], [244, 244], [228, 244]], tone(look, '#9a6b3d'), 3, INK, 0.2); p.line([[226, 233], [246, 233]], 2.6);
  p.oval(202, 272, 20, 20, ink ? null : '#c79a62', 4.4); p.oval(202, 272, 13, 13, ink ? PAPER : '#b7935f', 2.4); for (let i = 0; i < 3; i++) { const a = i * 1.05; p.line([[202 - Math.cos(a) * 17, 272 - Math.sin(a) * 17], [202 + Math.cos(a) * 17, 272 + Math.sin(a) * 17]], 5); } p.oval(202, 272, 4.6, 4.6, tone(look, '#b9bec2'), 2.4);
  gear(p, look, 252, 284, 16, '#b9bec2'); plankPile(p, look, 60, 290, 3);
  banner(p, st, 236, 82, 46, 0.95);
  if (st.faction === 'brute') skull(p, look, 90, 84, 1.3); else { p.oval(90, 82, 6, 6, tone(look, '#eebf3f'), 2.8); pennon(p, st, 162, 170, 0.8); }
}
