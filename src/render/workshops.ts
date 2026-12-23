// Saha, seppä ja konepaja. Kaikki perustuvat samaan harjakattoiseen taloon. Vain art.ts käyttää näitä.
import { BONE, boulderPile, boulders, bruteScaffold, bruteSite, bruteStone, HIDE, HIDE_DARK, IRON, IRON_LIGHT, ironBand, LOG, LOG_DARK, LOG_END, logEnd, logPile, logWall, raggedBanner, spikedMerlons } from './brute-structures';
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { partPen, banner, bar, earth, pennon, PLANK, plankPile, scaffold, SIDE, site, skull, stake, STONE, stonePile, teamTone, TIMBER, tone, tusk, WALL, type Stage, type Style } from './structures';

export interface Shed {
  x0: number; xm: number; x1: number; // päädyn vasen reuna, kulma ja pitkän sivun loppu
  y: number; wall: number; peak: number;
  wallColor: string; sideColor: string;
  open?: () => void;                  // avoimen pitkän sivun sisältö
  roof: (w: Roof) => void;            // katon pinta, leikattu kattoon
}
export interface Roof { at: (u: number, v: number) => Pt } // u = harjan suunta, v = harjalta räystäälle

/** Talo päädystä ja pitkältä sivulta. Vaiheet: runko, katto kesken, valmis. */
export function shed(p: Pen, look: Look, stage: Stage, o: Shed): void {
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
export function shingles(p: Pen, r: Roof, color: string | null, lines: string, rows = 4, cols = 9): void {
  if (color) p.shape([r.at(-0.1, -0.1), r.at(1.1, -0.1), r.at(1.1, 1.1), r.at(-0.1, 1.1)], color, 0, INK, 0);
  for (let j = 1; j < rows; j++) p.line([r.at(0, j / rows), r.at(1, j / rows)], 1.9, lines);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const u = (i + (j % 2) * 0.5 + 0.2) / cols; p.line([r.at(u, j / rows), r.at(u, (j + 0.9) / rows)], 1.5, lines); }
}
export const start = (c: Ctx, st: Style, stage: Stage, seed: number, big: boolean): Pen | null => {
  const p = new Pen(c, seed, INK, 0.9);
  if (stage === 'site') {
    const plot = st.faction === 'brute' ? bruteSite : site;
    if (big) plot(p, st.look, 48, 88, 272, 296); else plot(p, st.look, 36, 62, 220, 238);
    return null;
  }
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

/** Brute Saha: raskas hirsikatos, jättimäinen hakkuupölkky ja sotakirves, tukkikasat ja teroitetut paalut. */
function bruteLumberMill(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 705, false), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  const { stone } = bruteStone(st);
  if (stage === 'frame') {
    p.shape([[30, 198], [34, 182], [208, 174], [212, 192], [86, 204]], stone, 3.2, INK, 0.18);
    for (const [x, h] of [[38, 86], [84, 92], [148, 86], [206, 80]]) bar(p, look, [x, 192], [x, 192 - h], 6.4, LOG);
    bar(p, look, [34, 108], [210, 100], 6, LOG_DARK);
    bruteScaffold(p, look, 118, 172, 114, 204, 2, false); logPile(p, look, 38, 232, 3);
    return;
  }
  // Hirsipääty vasemmalla ja avoin katos oikealla
  p.within([[32, 198], [32, 118], [58, 76], [86, 118], [86, 202]], tone(look, LOG), 3.4, () => {
    logWall(p, look, 28, 84, 90, 202, 7, 'none');
  }, 0.04);
  p.within([[86, 202], [86, 118], [208, 110], [208, 188]], ink ? '#cdb88a' : '#3d2a1b', 3.4, () => {}, 0.04);
  // Sisällä: valtava hakkuupölkky, kaareva kaarisaha ja kirves pystyssä tukissa
  p.shape([[102, 194], [106, 166], [148, 162], [152, 190]], tone(look, LOG_DARK), 3, INK, 0.08);
  p.oval(127, 164, 22, 7, tone(look, LOG_END), 2.6);
  // Raskas teräskirves pölkyssä
  bar(p, look, [130, 158], [164, 126], 4.6, LOG_END);
  p.shape([[114, 164], [128, 144], [146, 152], [134, 168]], tone(look, IRON_LIGHT), 3, INK, 0.15);
  // Karkea rautainen pyörösaha oikealla: isot epätasaiset koukkuhampaat, puinen akseli ja takana tukki, jota terä viiltää
  {
    const q = partPen(c, 706), turn = ((st.pose ?? 0) * Math.PI * 2) / 3, X = 180, Y = 150.5, teeth: Pt[] = []; // kuvio toistuu kolmanneskierroksen välein
    const on = (r: number, a: number): Pt => [X + Math.cos(a + turn) * r, Y + Math.sin(a + turn) * r];
    bar(q, look, [X, Y], [X, 116], 5, LOG_DARK);
    q.shape([[160, 158], [200, 154], [200, 176], [160, 181]], tone(look, LOG), 2.8, INK, 0.06); q.oval(161, 170, 7, 11, tone(look, LOG_END), 2.6); q.oval(161, 170, 3, 5, null, 1.3);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; teeth.push(on(17.5, a), on([26, 22.5, 24.5][i % 3]!, a + 0.5), on(17, a + 0.6)); }
    q.shape(teeth, tone(look, '#b4babd'), 2.8, INK, 0);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; q.line([on(8.5, a + 0.3), on(13.5, a + 0.75)], 2.2, ink ? INK : '#5d6468'); q.oval(...on(12.5, a + 1.4), 1.6, 1.6, INK); } // lovet ja niitit
    q.oval(X, Y, 5.5, 5.5, tone(look, LOG_END), 2.6);
  }
  // Tukipylväät
  for (const x of [88, 206]) bar(p, look, [x, 196], [x, 112], 6.5, LOG);
  // Kalteva kaarna- ja nahkakatto joukkueen sotaraidalla
  if (done) {
    p.within([[52, 66], [186, 58], [220, 118], [88, 128]], tone(look, HIDE), 3.8, () => {
      for (let j = 1; j < 4; j++) p.line([[60 + j * 8, 66 + j * 15], [192 + j * 8, 58 + j * 15]], 2.2, ink ? INK : HIDE_DARK);
      p.shape([[106, 56], [146, 54], [174, 126], [132, 128]], t.roof, 2.4, INK, 0.04);
      if (!ink) p.shape([[162, 54], [224, 122], [190, 124]], 'rgba(20,12,10,.25)', 0, INK, 0);
    }, 0.08);
    bar(p, look, [64, 58], [24, 126], 6, LOG_DARK); bar(p, look, [50, 58], [92, 128], 6, LOG_DARK);
  } else {
    for (let i = 0; i < 5; i++) { const u = i / 4; bar(p, look, [56 + 130 * u, 68 - 8 * u], [88 + 130 * u, 124 - 8 * u], 4.2, LOG); }
    p.within([[52, 66], [116, 62], [142, 124], [88, 128]], t.roof, 3.4, () => {}, 0.06);
    bruteScaffold(p, look, 168, 218, 102, 204, 2, false); logPile(p, look, 38, 232, 3);
    return;
  }
  // Tukeva ovi, sarvet, pihalla suuret tukkikasat ja teroitetut paalut
  p.within([[44, 198], [46, 152], [72, 152], [74, 200]], ink ? '#5a4029' : '#4a2c16', 3, () => { ironBand(p, look, [46, 174], [73, 174], 3.4); }, 0.1);
  tusk(p, look, 48, 138, -1, 0.72); tusk(p, look, 70, 138, 1, 0.72);
  logs(p, look, 22, 228, 3, 46, 8.5);
  logPile(p, look, 142, 228, 3);
  for (const x of [214, 228]) stake(p, look, x, 214, x + 5, 174);
  raggedBanner(p, st, 186, 62, 42, 0.72);
}

export function drawLumberMill(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { bruteLumberMill(c, st, stage); return; }
  const p = start(c, st, stage, 700, false), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  shed(p, look, stage, {
    x0: 34, xm: 84, x1: 206, y: 196, wall: 76, peak: 42, wallColor: '#c99b62', sideColor: '#b58852',
    open: () => {
      // Suuri sahanterä ja tukki pöydällä
      const teeth: Pt[] = [], turn = ((st.pose ?? 0) * Math.PI) / 2, q = partPen(c, 701);
      for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2 + turn, r = i % 2 ? 29 : 37; teeth.push([148 + Math.cos(a) * r, 158 + Math.sin(a) * r]); }
      q.shape(teeth, tone(look, '#dfe5e8'), 3, INK, 0); q.oval(148, 158, 20, 20, null, 1.6);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + turn; q.line([[148 + Math.cos(a) * 10, 158 + Math.sin(a) * 10], [148 + Math.cos(a + 0.5) * 25, 158 + Math.sin(a + 0.5) * 25]], 3, ink ? INK : '#7f8a90'); }
      q.oval(148, 158, 6, 6, tone(look, '#8d9396'), 2.6);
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
/** Ahjon aukko x0..x1, jossa liekit lepattavat asennon mukaan. colors: tausta ja liekin sävyt ulkoa sisälle. */
function hearth(c: Ctx, st: Style, x0: number, x1: number, y: number, top: number, colors: readonly string[]): void {
  const q = partPen(c, 716), ink = st.look === 'ink', w = x1 - x0, cx = (x0 + x1) / 2, t = (st.pose ?? 0.1) * Math.PI * 2;
  q.within([[x0, y], [x0, top + 10], [cx, top], [x1, top + 10], [x1, y - 4]], ink ? PAPER : colors[0]!, 2.4, () => {
    if (ink) return;
    for (let k = 1; k < 4; k++) {
      const s = 1 - (k - 1) * 0.27, h = (y - top) * s, tongue = (u: number, up: number, f: number): Pt => [cx + u * w * 0.5 * s + 2.2 * Math.sin(t + f), y - h * (up + 0.13 * Math.sin(t * (f > 3 ? 2 : 1) + f * 1.9))];
      q.shape([[cx - w * 0.5 * s, y + 4], tongue(-0.78, 0.5, 1), tongue(-0.52, 0.34, 2), tongue(-0.2, 0.86, 3), tongue(0.12, 0.48, 4), tongue(0.42, 0.76, 5), tongue(0.66, 0.36, 6), tongue(0.86, 0.5, 7), [cx + w * 0.5 * s, y + 4]], colors[k]!, 0, INK, 0.55);
    }
  }, 0.3);
}
/** Brute Seppä: tumma lohkaresulattamo, rautapantainen savupiippu, kallouuni, sarvialasin ja hehkuva sotakirves. */
function bruteBlacksmith(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 715, false), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  const { stone, dark } = bruteStone(st);
  const stack = (h: number): void => {
    p.within([[162, 114], [168, 112 - h], [202, 110 - h], [210, 122]], stone, 3.6, () => {
      if (!ink) p.shape([[190, 130], [190, 0], [220, 0], [220, 130]], dark, 0, INK, 0);
      boulders(p, ink, 168, 116 - h, 198, 112, 6);
    }, 0.12);
    ironBand(p, look, [166, 114 - h * 0.55], [206, 114 - h * 0.55], 5);
    if (h > 70) {
      p.shape([[162, 118 - h], ...spikedMerlons(162, 206, 108 - h, 3, 10), [206, 118 - h]], tone(look, IRON), 3, INK, 0.05);
    }
  };
  if (stage !== 'frame') stack(done ? 94 : 52);

  if (stage === 'frame') {
    p.shape([[32, 198], [38, 174], [212, 168], [218, 192], [94, 204]], stone, 3.4, INK, 0.2);
    for (const x of [38, 94, 154, 212]) bar(p, look, [x, 190], [x, 122], 6, LOG);
    bar(p, look, [34, 124], [214, 116], 5.6, LOG_DARK);
    bruteScaffold(p, look, 130, 186, 108, 204, 2, false); boulderPile(p, look, 46, 232); logPile(p, look, 152, 232, 2);
    return;
  }

  // Kivi- ja rautapääty vasemmalla, avoin tuliahjo oikealla
  p.within([[34, 196], [36, 126], [66, 86], [96, 126], [96, 200]], stone, 3.6, () => {
    boulders(p, ink, 40, 126, 90, 190, 6);
    ironBand(p, look, [35, 132], [96, 132], 4.8);
  }, 0.14);
  p.within([[96, 200], [96, 126], [216, 118], [216, 188]], ink ? '#cdb88a' : '#352218', 3.4, () => {
    // Roihuava sulattamouuni
    p.within([[146, 194], [148, 156], [164, 142], [192, 142], [208, 156], [208, 188]], tone(look, IRON), 3.2, () => {
      hearth(c, st, 156, 198, 194, 152, ['#7a1f10', '#ff6a1c', '#ffb02e', '#ffef96']);
      if (ink) p.line([[166, 188], [174, 168], [182, 184], [188, 168], [192, 188]], 2.4);
    }, 0.2);
    if (!ink) { const g = c.createRadialGradient(178, 176, 6, 178, 176, 76); g.addColorStop(0, 'rgba(255,150,40,.65)'); g.addColorStop(1, 'rgba(255,120,20,0)'); c.fillStyle = g; c.fillRect(98, 120, 120, 82); }
    // Kirveet ja pihdit seinällä
    for (const x of [110, 126]) { bar(p, look, [x, 166], [x, 140], 2.6, LOG_END); p.shape([[x - 2, 142], [x + 8, 138], [x + 8, 150], [x - 2, 148]], tone(look, IRON_LIGHT), 2, INK, 0.1); }
  }, 0.06);
  for (const x of [96, 214]) bar(p, look, [x, 196], [x, 120], 6, LOG_DARK);

  // Rautapanssaroitu ja nahkapeitteinen katto
  if (done) {
    p.within([[58, 76], [192, 68], [226, 124], [96, 132]], tone(look, IRON), 3.8, () => {
      for (let i = 1; i < 5; i++) p.line([[60 + i * 32, 74], [96 + i * 32, 130]], 3, ink ? INK : '#3c4046');
      for (let j = 1; j < 3; j++) p.line([[64 + j * 14, 76 + j * 20], [200 + j * 10, 68 + j * 20]], 2, ink ? INK : IRON_LIGHT);
      if (!ink) p.shape([[166, 64], [230, 126], [196, 128]], 'rgba(20,16,22,.3)', 0, INK, 0);
    }, 0.06);
    bar(p, look, [70, 68], [28, 134], 6, LOG_DARK); bar(p, look, [56, 68], [100, 134], 6, LOG_DARK);
    // Repaleinen joukkueen nahkakatos ahjon edessä + torahampaat
    p.shape([[94, 132], [224, 122], [228, 140], [208, 136], [190, 146], [170, 138], [150, 148], [130, 140], [110, 149], [92, 144]], t.roof, 3, INK, 0.12);
    tusk(p, look, 94, 134, -1, 0.8); tusk(p, look, 224, 124, 1, 0.8);
  } else {
    for (let i = 0; i < 5; i++) { const u = i / 4; bar(p, look, [62 + 128 * u, 76 - 8 * u], [96 + 128 * u, 130 - 8 * u], 4.2, LOG); }
    p.within([[58, 76], [122, 72], [148, 128], [96, 132]], tone(look, IRON), 3.4, () => {}, 0.06);
    bruteScaffold(p, look, 166, 218, 86, 204, 2, false); boulderPile(p, look, 48, 232);
    return;
  }

  // Ovi, kallo päädyssä, raskas sarvialasin pölkyllä + hehkuva kirves + sammutusallas
  p.within([[48, 196], [50, 158], [64, 148], [78, 158], [80, 198]], ink ? '#5a4029' : '#4a2c16', 3, () => { ironBand(p, look, [50, 174], [79, 174], 3.4); }, 0.2);
  skull(p, look, 65, 114, 0.92);
  p.shape([[104, 234], [108, 212], [138, 212], [142, 234]], tone(look, LOG_DARK), 3.2, INK, 0.12);
  p.shape([[90, 196], [112, 191], [152, 192], [150, 202], [136, 206], [134, 213], [110, 213], [108, 204]], tone(look, IRON), 3.4, INK, 0.15);
  // Hehkuva leveä sotakirves alasimella
  bar(p, look, [100, 190], [150, 184], 4, LOG);
  p.shape([[134, 176], [156, 170], [160, 188], [138, 192]], ink ? PAPER : '#ff8c24', 2.8, INK, 0.2);
  // Rautapantainen kiviallas vedelle
  p.within([[176, 228], [172, 204], [204, 204], [200, 228]], stone, 3, () => { ironBand(p, look, [173, 216], [203, 216], 3.6); }, 0.18);
  p.oval(188, 204, 15, 5, tone(look, '#5c93a8'), 2.6);
}

export function drawBlacksmith(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { bruteBlacksmith(c, st, stage); return; }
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
        hearth(c, st, 160, 194, 194, 156, ['#8a2c14', '#ff8a24', '#ffc23c', '#fff0a8']);
        if (ink) p.line([[168, 188], [174, 172], [180, 184], [186, 170], [189, 186]], 2.4);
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
export function gear(p: Pen, look: Look, x: number, y: number, r: number, color: string, turn = 0): void {
  const pts: Pt[] = [], n = 9;
  for (let i = 0; i < n * 4; i++) { const a = (i / (n * 4)) * Math.PI * 2 + turn, k = i % 4 < 2 ? r : r * 0.78; pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k]); }
  p.shape(pts, tone(look, color), 3.2, INK, 0); p.oval(x, y, r * 0.36, r * 0.36, look === 'ink' ? INK : '#5a4632', 2.6);
}
/** Päädyn kaksi ratasta pyörivät vastakkaisiin suuntiin. Yksi kierros asentoja vie rattaan hampaan verran eteenpäin. */
function gearPair(c: Ctx, st: Style, a: [number, number, number, string], b: [number, number, number, string]): void {
  const q = partPen(c, 721), step = ((st.pose ?? 0) * Math.PI * 2) / 9;
  gear(q, st.look, ...a, step); gear(q, st.look, ...b, 0.2 - step);
}

/** Brute Konepaja: järeä hirsi- ja rautapaja, piikkirataskoneisto, kallo-nosturi ja jykevät puupyörät. */
function bruteWorkshop(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 725, true), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  const { stone } = bruteStone(st);

  if (stage === 'frame') {
    p.shape([[36, 254], [40, 232], [146, 238], [272, 226], [274, 246], [146, 260]], stone, 3.4, INK, 0.18);
    for (const x of [38, 146, 208, 270]) bar(p, look, [x, 240], [x, 152], 6.4, LOG);
    bar(p, look, [36, 154], [148, 154], 6, LOG); bar(p, look, [146, 154], [272, 146], 6, LOG);
    for (const x of [38, 146]) bar(p, look, [x, 154], [92, 92], 5.6, LOG_DARK);
    bar(p, look, [90, 92], [238, 84], 6, LOG_DARK);
    bruteScaffold(p, look, 170, 240, 128, 262, 2); logPile(p, look, 58, 290, 3); boulderPile(p, look, 222, 290);
    return;
  }

  // Hirsipääty ja pitkä hirsi-/rautaseinä
  p.within([[36, 250], [38, 154], [92, 92], [146, 154], [146, 256]], tone(look, LOG), 3.6, () => {
    logWall(p, look, 32, 96, 150, 258, 9, 'none');
    p.shape([[30, 232], [150, 238], [150, 262], [30, 254]], stone, 2.8, INK, 0.15);
  }, 0.04);
  p.within([[146, 256], [146, 154], [272, 146], [272, 242]], tone(look, LOG_DARK), 3.6, () => {
    logWall(p, look, 144, 146, 276, 256, 6, 'none');
    p.shape([[142, 236], [276, 222], [276, 248], [142, 262]], stone, 2.8, INK, 0.15);
    if (!ink) p.shape([[144, 150], [276, 142], [276, 168], [144, 176]], 'rgba(40,22,12,.32)', 0, INK, 0);
  }, 0.04);
  for (const x of [174, 246]) ironBand(p, look, [x, 154], [x, 236], 4.6);

  // Raskas paikattu nahka- ja rautakatto (joukkueen sotaraidat + niitit)
  const ridge: [Pt, Pt] = [[88, 82], [240, 74]], eaves: [Pt, Pt] = [[148, 162], [286, 152]];
  if (done) {
    p.within([ridge[0], ridge[1], eaves[1], eaves[0]], tone(look, HIDE), 4, () => {
      for (const [u0, u1] of [[0, 0.22], [0.42, 0.62], [0.8, 1]]) {
        const a: Pt = [ridge[0][0] + (ridge[1][0] - ridge[0][0]) * u0, ridge[0][1] + (ridge[1][1] - ridge[0][1]) * u0];
        const b: Pt = [ridge[0][0] + (ridge[1][0] - ridge[0][0]) * u1, ridge[0][1] + (ridge[1][1] - ridge[0][1]) * u1];
        const d: Pt = [eaves[0][0] + (eaves[1][0] - eaves[0][0]) * u0, eaves[0][1] + (eaves[1][1] - eaves[0][1]) * u0];
        const e: Pt = [eaves[0][0] + (eaves[1][0] - eaves[0][0]) * u1, eaves[0][1] + (eaves[1][1] - eaves[0][1]) * u1];
        p.shape([a, b, e, d], t.roof, 2.2, INK, 0.04);
      }
      for (let j = 1; j < 4; j++) p.line([[98 + j * 14, 84 + j * 20], [250 + j * 10, 76 + j * 20]], 2, ink ? INK : HIDE_DARK);
      // Rautaluukku katolla
      p.shape([[186, 102], [224, 100], [234, 134], [196, 136]], tone(look, IRON), 3, INK, 0.06);
    }, 0.06);
    bar(p, look, [98, 70], [26, 164], 6.5, LOG_DARK); bar(p, look, [82, 70], [152, 164], 6.5, LOG_DARK);
  } else {
    for (let i = 0; i < 5; i++) { const u = i / 4; bar(p, look, [88 + 152 * u, 82 - 8 * u], [148 + 138 * u, 160 - 10 * u], 4.4, LOG); }
    p.within([[88, 82], [156, 78], [186, 158], [148, 162]], t.roof, 3.4, () => {}, 0.06);
  }

  // Suuri porttiaukko päädyssä (vastaa BUSY.workshop.door)
  p.within([[52, 250], [54, 184], [92, 166], [130, 184], [132, 256]], ink ? '#5a4029' : '#321f13', 3.6, () => {
    if (!done) return;
    if (!ink) { const g = c.createRadialGradient(92, 220, 4, 92, 220, 56); g.addColorStop(0, 'rgba(255,165,65,.55)'); g.addColorStop(1, 'rgba(255,140,40,0)'); c.fillStyle = g; c.fillRect(50, 160, 90, 100); }
    // Raskas piikkikatapultin runko sisällä
    p.line([[60, 240], [124, 240]], 9, ink ? PAPER : LOG); p.line([[86, 240], [108, 190]], 8, ink ? PAPER : LOG_DARK);
    p.oval(72, 246, 12, 12, ink ? PAPER : LOG_DARK, 3); p.oval(112, 246, 12, 12, ink ? PAPER : LOG_DARK, 3);
  }, 0.16);

  if (!done) { bruteScaffold(p, look, 206, 286, 118, 264, 2); logPile(p, look, 148, 290, 3); boulderPile(p, look, 56, 290); return; }

  // Piikkiset ovilehdet auki sivuille ja kalteri-ikkunat
  for (const [a, b] of [[52, 26], [132, 154]]) p.within([[a, 186], [b, 192], [b, 262], [a, 252]], tone(look, LOG_DARK), 3.2, () => {
    ironBand(p, look, [Math.min(a, b), 206], [Math.max(a, b), 206], 3.8);
    ironBand(p, look, [Math.min(a, b), 240], [Math.max(a, b), 240], 3.8);
  }, 0.05);
  for (const x of [184, 224]) {
    p.shape([[x, 214], [x, 186], [x + 24, 185], [x + 24, 213]], ink ? INK : '#2d221c', 3, INK, 0.05);
    p.line([[x + 12, 185], [x + 12, 214]], 2.4, tone(look, IRON_LIGHT));
  }

  // Tummat rautahammasrattaat päädyssä + suuri kallo harjalla
  gearPair(c, st, [92, 134, 24, IRON], [124, 154, 13, IRON_LIGHT]);
  skull(p, look, 92, 86, 1.4);

  // Karkea hirsipuominosturi oikealla, ketjussa roikkuu piikkipallo / pommi
  bar(p, look, [286, 282], [286, 128], 7, LOG_DARK); bar(p, look, [286, 138], [230, 106], 6, LOG); bar(p, look, [286, 168], [254, 122], 4.4, LOG_DARK);
  tusk(p, look, 286, 132, 1, 0.85);
  p.line([[234, 110], [234, 220]], 3.2, tone(look, IRON));
  p.oval(234, 232, 14, 14, ink ? '#8c7a62' : '#42454b', 3.4);
  for (const a of [0, 1.25, 2.5, 3.75, 5.0]) p.shape([[234 + Math.cos(a) * 12, 232 + Math.sin(a) * 12], [234 + Math.cos(a) * 20, 232 + Math.sin(a) * 20], [234 + Math.cos(a + 0.35) * 12, 232 + Math.sin(a + 0.35) * 12]], tone(look, IRON_LIGHT), 1.8, INK, 0);

  // Pihalla umpinainen niitattu puupyörä, rautaratas, tukkipino ja paaluja
  p.oval(200, 274, 20, 20, tone(look, LOG), 4.2);
  p.line([[184, 268], [216, 270]], 2.2, INK); p.line([[184, 280], [216, 278]], 2.2, INK);
  p.oval(200, 274, 6, 6, tone(look, IRON_LIGHT), 2.6);
  gear(p, look, 254, 284, 16, IRON); logPile(p, look, 56, 290, 2);
  raggedBanner(p, st, 238, 78, 48, 0.95);
  void logEnd; void BONE;
}

export function drawWorkshop(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { bruteWorkshop(c, st, stage); return; }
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
  gearPair(c, st, [92, 132, 24, '#e0a93c'], [122, 152, 12, '#b9bec2']);
  // Nosturi oikealla, siinä koukku ja tynnyri
  bar(p, look, [284, 280], [284, 132], 6.5, TIMBER); bar(p, look, [284, 140], [232, 108], 5.4, TIMBER); bar(p, look, [284, 168], [256, 124], 3.8, TIMBER);
  // Osia pihalla: pyörä, hammasratas, laudat
  p.line([[236, 112], [236, 222]], 2.6); p.shape([[226, 222], [246, 222], [244, 244], [228, 244]], tone(look, '#9a6b3d'), 3, INK, 0.2); p.line([[226, 233], [246, 233]], 2.6);
  p.oval(202, 272, 20, 20, ink ? null : '#c79a62', 4.4); p.oval(202, 272, 13, 13, ink ? PAPER : '#b7935f', 2.4); for (let i = 0; i < 3; i++) { const a = i * 1.05; p.line([[202 - Math.cos(a) * 17, 272 - Math.sin(a) * 17], [202 + Math.cos(a) * 17, 272 + Math.sin(a) * 17]], 5); } p.oval(202, 272, 4.6, 4.6, tone(look, '#b9bec2'), 2.4);
  gear(p, look, 252, 284, 16, '#b9bec2'); plankPile(p, look, 60, 290, 3);
  banner(p, st, 236, 82, 46, 0.95);
  p.oval(90, 82, 6, 6, tone(look, '#eebf3f'), 2.8); pennon(p, st, 162, 170, 0.8);
}
