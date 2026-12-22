// Bruten omat rakennusmallit ja yhteiset arkkitehtuurin osat (hirret, karkeat kivet, paalut, nahka, rauta, luut).
// Vain structures.ts, workshops.ts, towers.ts, fountain.ts ja radio.ts käyttävät näitä.
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, rand, type Ctx, type Pt } from './pen';
import { teamColor } from './tint';
import { bar, earth, partPen, skull, stake, teamTone, tone, tusk, type Stage, type Style } from './structures';

export const LOG = '#8b5c34', LOG_DARK = '#664022', LOG_END = '#d8b278';
export const B_STONE = '#9e9282', B_DARK = '#766b5e', B_STONE_ENEMY = '#8c7e70', B_DARK_ENEMY = '#64584d';
export const HIDE = '#a0764a', HIDE_DARK = '#725132', IRON = '#5d636a', IRON_LIGHT = '#8e959c', BONE = '#f3e8cb';

export const bruteStone = (st: Style): { stone: string; dark: string } => ({
  stone: st.look === 'ink' ? PAPER : st.enemy ? B_STONE_ENEMY : B_STONE,
  dark: st.look === 'ink' ? PAPER : st.enemy ? B_DARK_ENEMY : B_DARK,
});

/** Karkea lohkaretekstuurin viivoitus (Noblen tiilisaumojen vastine). */
export function boulders(p: Pen, ink: boolean, x0: number, y0: number, x1: number, y1: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const x = x0 + p.r() * (x1 - x0 - 16), y = y0 + p.r() * (y1 - y0 - 6);
    p.line([[x, y], [x + 7 + p.r() * 5, y - 2 + p.r() * 4], [x + 13 + p.r() * 6, y + 3]], 1.8, ink ? INK : 'rgba(48,34,22,.6)');
  }
}

/** Niitattu rautapanta. */
export function ironBand(p: Pen, look: Look, a: Pt, b: Pt, w = 5): void {
  p.line([a, b], w + 4, INK, 0);
  p.line([a, b], w, tone(look, IRON), 0);
  const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 22));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    p.oval(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 1.9, 1.9, look === 'ink' ? INK : IRON_LIGHT);
  }
}

/** Sahalaitaiset / piikkiset rintavarustukset. */
export function spikedMerlons(x0: number, x1: number, y: number, n: number, h: number): Pt[] {
  const pts: Pt[] = [], w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w, b = a + w;
    pts.push([a, y], [a + w * 0.18, y - h * 0.7], [a + w * 0.5, y - h * 1.15], [a + w * 0.82, y - h * 0.7], [b, y]);
  }
  return pts;
}

/** Pyöreä hirrenpää. */
export function logEnd(p: Pen, look: Look, x: number, y: number, r: number): void {
  p.oval(x, y, r * 0.85, r, tone(look, LOG_END), 2.4);
  p.oval(x, y, r * 0.35, r * 0.42, null, 1.3);
}

/** Vaakahirsiseinä, jonka päissä näkyvät pyöreät hirret. */
export function logWall(p: Pen, look: Look, x0: number, y0: number, x1: number, y1: number, rows: number, ends: 'both' | 'left' | 'right' | 'none' = 'both'): void {
  const h = (y1 - y0) / rows, r = h * 0.48;
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * h, col = i % 2 ? LOG : '#7c512c';
    p.shape([[x0, y], [x1, y], [x1, y + h], [x0, y + h]], tone(look, col), 2.5, INK, 0.04);
    if (look === 'colour') p.line([[x0 + 6, y + h * 0.76], [x1 - 6, y + h * 0.76]], 1.8, 'rgba(48,26,12,.38)');
  }
  if (ends === 'left' || ends === 'both') for (let i = 0; i < rows; i++) logEnd(p, look, x0, y0 + (i + 0.5) * h, r);
  if (ends === 'right' || ends === 'both') for (let i = 0; i < rows; i++) logEnd(p, look, x1, y0 + (i + 0.5) * h, r);
}

/** Tukkipino työmaalla (Bruten vastine lautapinosta). */
export function logPile(p: Pen, look: Look, x: number, y: number, n = 3): void {
  const r = 6.5;
  for (let j = 0; j < n; j++) for (let i = 0; i < n - j; i++) {
    const X = x + i * r * 1.9 + j * r, Y = y - j * r * 1.45;
    p.shape([[X, Y - r], [X + 38, Y - r - 4], [X + 38, Y + r - 4], [X, Y + r]], tone(look, i % 2 ? LOG : LOG_DARK), 2.4, INK, 0.04);
    logEnd(p, look, X, Y, r);
  }
}

/** Karkeiden lohkareiden kasa työmaalla. */
export function boulderPile(p: Pen, look: Look, x: number, y: number): void {
  for (const [dx, dy, r] of [[0, 0, 10], [18, 2, 11], [35, 0, 9.5], [9, -12, 9.5], [26, -11, 9]]) {
    p.shape([[x + dx - r, y + dy + 2], [x + dx - r * 0.8, y + dy - r * 0.8], [x + dx + r * 0.2, y + dy - r], [x + dx + r, y + dy - r * 0.4], [x + dx + r * 0.9, y + dy + 3]], tone(look, B_STONE), 2.6, INK, 0.35);
  }
}

/** Köysillä sidottu karkea hirsiteline. */
export function bruteScaffold(p: Pen, look: Look, x0: number, x1: number, y0: number, y1: number, levels: number, ladder = true): void {
  const n = Math.max(1, Math.round((x1 - x0) / 46));
  bar(p, look, [x0, y1 - 4], [x1, y0 + (y1 - y0) / levels], 2.8, LOG_DARK);
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    stake(p, look, x, y1, x + (i % 2 ? 2 : -2), y0 - 16);
  }
  for (let i = 0; i < levels; i++) {
    const y = y0 + ((y1 - y0) * i) / levels;
    bar(p, look, [x0 - 8, y + 2], [x1 + 8, y - 2], 5.6, LOG);
    for (let j = 0; j <= n; j++) { const x = x0 + ((x1 - x0) * j) / n; p.oval(x, y, 4.2, 3.6, tone(look, HIDE), 1.8); }
  }
  if (!ladder) return;
  const lx = x1 - 22, top = y0 + ((y1 - y0) * (levels - 1)) / levels - 8;
  for (const d of [0, 14]) bar(p, look, [lx + d + 5, y1], [lx + d, top], 2.6, LOG_END);
  for (let y = y1 - 8; y > top + 4; y -= 10) p.line([[lx + 2, y], [lx + 16, y]], 3.2);
}

/** Repaleinen sotalippu sarvikepissä. */
export function raggedBanner(p: Pen, st: Style, x: number, y: number, h: number, s = 1): void {
  p.line([[x, y], [x, y - h]], 4.2);
  p.line([[x - 10 * s, y - h + 4], [x + 10 * s, y - h + 4]], 3.4);
  tusk(p, st.look, x - 3 * s, y - h + 2, -1, 0.5 * s); tusk(p, st.look, x + 3 * s, y - h + 2, 1, 0.5 * s);
  p.shape([[x + 1, y - h + 6], [x + 22 * s, y - h + 9 * s], [x + 42 * s, y - h + 4 * s], [x + 34 * s, y - h + 14 * s], [x + 41 * s, y - h + 24 * s], [x + 28 * s, y - h + 22 * s], [x + 20 * s, y - h + 30 * s], [x + 11 * s, y - h + 23 * s], [x + 1, y - h + 26 * s]], teamTone(st).team, 2.8, INK, 0.25);
}

/** Bruten tontti: lohkareet, tukkipino, teroitetut paalut ja kallototeemi. */
export function bruteSite(p: Pen, look: Look, x0: number, y0: number, x1: number, y1: number): void {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0, big = w > 200;
  earth(p, look, cx, cy + 4, w * 0.56, h * 0.53);
  const t = 0.2, pit: Pt[] = [[x0 + w * t, y0 + h * t], [x1 - w * t, y0 + h * t], [x1 - w * t, y1 - h * t], [x0 + w * t, y1 - h * t]];
  p.shape(pit, null, 15, look === 'ink' ? '#cbb384' : '#7a5934', 0.25);
  const rock = (x: number, y: number): void => p.shape([[x - 12, y + 6], [x - 9, y - 8], [x + 3, y - 10], [x + 12, y - 3], [x + 10, y + 8]], tone(look, B_STONE), 2.8, INK, 0.35);
  for (let i = 0; i < (big ? 4 : 3); i++) rock(x0 + w * t + 4 + i * 26, y0 + h * t);
  for (let i = 1; i < (big ? 4 : 2); i++) rock(x0 + w * t, y0 + h * t + i * 18);
  for (let i = 0; i < (big ? 2 : 1); i++) rock(x1 - w * t - 8 - i * 26, y1 - h * t);
  logPile(p, look, cx - (big ? 10 : 14), cy + h * 0.14, big ? 3 : 2);
  if (big) boulderPile(p, look, x0 + w * 0.24, y1 - h * 0.26);
  // Paalut ja nahkanaru kulmissa
  const pegs: Pt[] = [[x0 + 8, y0 + 12], [x1 - 8, y0 + 12], [x1 - 8, y1 - 6], [x0 + 8, y1 - 6]];
  for (let i = 0; i < 4; i++) {
    const a = pegs[i], b = pegs[(i + 1) % 4], m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 14 + (i % 2 ? 0 : 6)];
    p.line([[a[0], a[1] - 18], m, [b[0], b[1] - 18]], 4, INK); p.line([[a[0], a[1] - 18], m, [b[0], b[1] - 18]], 1.8, tone(look, HIDE));
  }
  for (const [i, [x, y]] of pegs.entries()) {
    stake(p, look, x, y, x + (i % 2 ? 3 : -3), y - 32);
    p.shape([[x + 2, y - 24], [x + 19, y - 22], [x + 14, y - 16], [x + 19, y - 11], [x + 2, y - 14]], look === 'ink' ? '#c5c5b4' : teamColor('#3465a8'), 2.2, INK, 0.1);
  }
  skull(p, look, cx + w * 0.18, cy - h * 0.14, big ? 0.85 : 0.65);
}

// ---- Brute 1. taso: Suuri hirsipirtti / pitkäpirtti ---- (320 x 320, keskikohta 160, 200)

export function drawBruteTownHall(c: Ctx, st: Style, stage: Stage): void {
  const { look, enemy } = st, ink = look === 'ink', low = stage === 'frame', done = stage === 'done';
  const p = new Pen(c, enemy ? 261 : 260, INK, 1.1);
  const { stone, dark } = bruteStone(st), { team, roof, lines } = teamTone(st);
  if (stage === 'site') { bruteSite(p, look, 48, 88, 272, 296); return; }
  earth(p, look, 160, 240, 144, 64);
  if (!ink) shade(c, 164, 266, 142, 28, 0.3);

  if (low) {
    // Karkea kivijalka ja raskas hirsikehikko kaarineen
    p.shape([[46, 266], [52, 234], [268, 234], [274, 266]], stone, 3.6, INK, 0.2);
    boulders(p, ink, 58, 240, 262, 260, 9);
    logWall(p, look, 58, 208, 262, 236, 3);
    for (const x of [66, 114, 160, 206, 254]) bar(p, look, [x, 212], [x, 144], 6, LOG);
    for (const [x0, x1] of [[56, 160], [264, 160]]) bar(p, look, [x0, 148], [x1, 86], 6, LOG_DARK);
    bar(p, look, [64, 148], [256, 148], 6, LOG);
    bruteScaffold(p, look, 114, 206, 118, 266, 2);
    logPile(p, look, 206, 290, 3); boulderPile(p, look, 60, 292);
    return;
  }

  // Massiivinen kivijalka ja hirsiseinät
  p.within([[48, 266], [54, 226], [266, 226], [272, 266]], stone, 3.6, () => {
    if (!ink) p.shape([[200, 224], [276, 224], [276, 270], [200, 270]], dark, 0, INK, 0);
    boulders(p, ink, 56, 232, 260, 260, 11);
  }, 0.15);
  logWall(p, look, 54, 166, 266, 232, 5);
  if (!ink) p.shape([[206, 166], [268, 166], [268, 232], [206, 232]], 'rgba(40,22,10,.22)', 0, INK, 0);
  // Pyöreät kilvet seinällä
  for (const x of [84, 236]) {
    p.oval(x, 198, 16, 16, tone(look, LOG_END), 3); p.oval(x, 198, 11, 11, team, 2); p.oval(x, 198, 4.5, 4.5, tone(look, IRON_LIGHT), 2);
  }

  // Kaareva, raskas pitkäpirtin katto (nahkaa, paanuja ja rautapantoja)
  const roofPts: Pt[] = [[30, 180], [58, 128], [102, 92], [160, 82], [218, 92], [262, 128], [290, 180], [264, 174], [56, 174]];
  if (done) {
    p.within(roofPts, roof, 4, () => {
      // Keskellä leveä talja-/nahkapaneeli, sivuilla joukkueen väriset raidat
      p.shape([[106, 76], [214, 76], [234, 184], [86, 184]], tone(look, HIDE), 3, INK, 0.08);
      for (const x of [118, 146, 174, 202]) p.line([[x, 82], [x + (x - 160) * 0.25, 178]], 2.2, ink ? INK : HIDE_DARK);
      for (let j = 1; j < 5; j++) p.line([[38, 92 + j * 18], [282, 92 + j * 18]], 2, lines);
      if (!ink) p.shape([[196, 80], [294, 182], [248, 182], [176, 80]], 'rgba(20,12,10,.24)', 0, INK, 0);
    }, 0.14);
    // Risteävät sarvihirret harjalla (viikinki-/heimotyyli)
    for (const [cx, s] of [[98, 94], [222, 94]]) {
      bar(p, look, [cx - 18, s + 24], [cx + 12, s - 22], 5.5, LOG_DARK);
      bar(p, look, [cx + 18, s + 24], [cx - 12, s - 22], 5.5, LOG_DARK);
      tusk(p, look, cx - 10, s - 16, -1, 0.85); tusk(p, look, cx + 10, s - 16, 1, 0.85);
    }
    // Savuaukko / kivihormi oikealla (vastaa BUSY.main.smoke)
    p.shape([[200, 114], [204, 78], [224, 78], [228, 114]], stone, 3, INK, 0.2);
    ironBand(p, look, [202, 86], [226, 86], 4);
  } else {
    for (let i = 0; i < 6; i++) { const t = i / 5; bar(p, look, [94 + 132 * t, 90], [42 + 236 * t, 174], 4.6, LOG); }
    bar(p, look, [88, 90], [232, 90], 6, LOG_DARK);
    p.within([[34, 178], [62, 126], [104, 90], [160, 84], [154, 176]], roof, 3.6, () => {
      for (let j = 1; j < 4; j++) p.line([[42, 96 + j * 19], [158, 96 + j * 19]], 2, lines);
    }, 0.12);
  }

  // Keskipääty ja suuri torahammasportti
  p.within([[118, 268], [122, 160], [160, 108], [198, 160], [202, 268]], tone(look, LOG), 3.8, () => {
    logWall(p, look, 116, 160, 204, 268, 7, 'none');
    p.shape([[114, 232], [206, 232], [206, 270], [114, 270]], stone, 2.8, INK, 0.15);
  }, 0.04);
  // Päätyhirret ristiin ja huipputoteemi
  bar(p, look, [112, 172], [176, 86], 6.5, LOG_DARK);
  bar(p, look, [208, 172], [144, 86], 6.5, LOG_DARK);
  // Tukeva ovi rautapannoilla
  p.within([[138, 268], [140, 224], [160, 212], [180, 224], [182, 268]], ink ? '#5a4029' : '#4a2c16', 3.4, () => {
    if (done) {
      for (const x of [150, 160, 170]) p.line([[x, 214], [x, 268]], 2, ink ? PAPER : '#7c512c');
      ironBand(p, look, [139, 234], [181, 234], 4); ironBand(p, look, [139, 254], [181, 254], 4);
    }
  }, 0.2);

  if (!done) { bruteScaffold(p, look, 220, 286, 166, 268, 2); boulderPile(p, look, 66, 290); return; }

  // Suuret torahampaat oven ympärillä, kallo, paalut ja sotalippu
  tusk(p, look, 134, 266, -1, 1.35); tusk(p, look, 186, 266, 1, 1.35);
  skull(p, look, 160, 152, 1.35);
  raggedBanner(p, st, 160, 96, 68, 0.95);
  for (const x of [48, 66, 86, 234, 254, 272]) stake(p, look, x, 280, x + (x < 160 ? -10 : 10), 238);
}

// ---- Brute 2. taso: Paalu- ja rautalinnake ---- (320 x 320, keskikohta 160, 200)

export function drawBruteFortress(c: Ctx, st: Style): void {
  const { look, enemy } = st, ink = look === 'ink';
  const p = new Pen(c, enemy ? 266 : 265, INK, 1.15);
  const { stone, dark } = bruteStone(st), { roof, lines } = teamTone(st);
  if (!ink) shade(c, 164, 270, 150, 30, 0.32);

  // Rautapantainen kulmabastioni teräväkärkisine paaluineen
  const bastion = (x: number, y: number, w: number, h: number): void => {
    // Paalukruunu ylhäällä
    for (let i = -2; i <= 2; i++) stake(p, look, x + i * (w * 0.2), y - h + 8, x + i * (w * 0.24), y - h - 24 - (i % 2 ? 0 : 8));
    p.within([[x - w / 2 - 4, y], [x - w / 2, y - h], [x + w / 2, y - h], [x + w / 2 + 4, y]], stone, 3.8, () => {
      if (ink) p.hatch([x + w * 0.45, y - h + 8], [x + w * 0.45, y - 4], [-w * 0.28, 3], Math.round(h / 8), 1.8);
      else p.shape([[x + w * 0.12, y + 4], [x + w * 0.12, y - h - 6], [x + w, y - h - 6], [x + w, y + 4]], dark, 0, INK, 0);
      boulders(p, ink, x - w / 2 + 4, y - h + 14, x + w * 0.2, y - 10, 6);
    }, 0.15);
    ironBand(p, look, [x - w / 2 - 1, y - h + 14], [x + w / 2 + 1, y - h + 14], 5.5);
    ironBand(p, look, [x - w / 2 - 3, y - h * 0.44], [x + w / 2 + 3, y - h * 0.44], 5.5);
    p.shape([[x - 4, y - h * 0.68], [x - 4, y - h * 0.68 - 14], [x + 4, y - h * 0.68 - 14], [x + 4, y - h * 0.68]], INK, 1, INK, 0.2);
  };

  // Takapaaluaita
  for (let x = 78; x <= 242; x += 14) stake(p, look, x, 178, x, 126 - ((x * 7) % 10));
  p.shape([[72, 186], [76, 154], [244, 154], [248, 186]], stone, 3.6, INK, 0.15);

  // Keskussotahalli: massiivinen kivijalusta + panssaroitu nahka- ja hirsiyläosa
  p.within([[106, 214], [112, 114], [208, 114], [214, 214]], stone, 3.8, () => {
    if (ink) p.hatch([202, 120], [204, 208], [-24, 4], 10, 1.8);
    else p.shape([[174, 110], [218, 110], [218, 218], [174, 218]], dark, 0, INK, 0);
    boulders(p, ink, 118, 124, 176, 200, 10);
  }, 0.12);
  ironBand(p, look, [110, 154], [210, 154], 6);
  // Leveä piikikäs harjakatto
  p.within([[96, 118], [122, 66], [160, 56], [198, 66], [224, 118]], roof, 3.8, () => {
    p.shape([[130, 56], [190, 56], [202, 122], [118, 122]], tone(look, HIDE), 2.8, INK, 0.08);
    for (let j = 1; j < 4; j++) p.line([[102, 68 + j * 14], [218, 68 + j * 14]], 1.9, lines);
    if (!ink) p.shape([[162, 54], [228, 120], [186, 120]], 'rgba(20,12,10,.26)', 0, INK, 0);
  }, 0.1);
  for (const d of [-1, 1] as const) tusk(p, look, 160 + d * 42, 72, d, 1.15);
  raggedBanner(p, st, 160, 62, 46, 0.95);

  // Etumuuri: kivijalka + teroitetut tukit + niitattu poikkirauta
  for (let x = 66; x <= 254; x += 13) stake(p, look, x, 240, x, 198 - ((x * 5) % 9));
  p.within([[58, 268], [62, 224], [258, 224], [262, 268]], stone, 3.8, () => {
    if (!ink) p.shape([[58, 270], [58, 250], [262, 250], [262, 270]], dark, 0, INK, 0);
    boulders(p, ink, 68, 228, 250, 262, 10);
  }, 0.14);
  ironBand(p, look, [60, 226], [260, 226], 5.5);

  // Kaksi tukevaa kulmabastionia
  bastion(54, 274, 58, 92);
  bastion(266, 274, 58, 92);
  for (const [x, d] of [[24, -1], [296, 1]] as const) tusk(p, look, x, 214, d, 1.1);

  // Piikikäs porttitalo kallolla ja rautakaltereilla
  p.shape([[124, 272], [126, 200], ...spikedMerlons(124, 196, 200, 4, 14), [194, 200], [196, 272]], stone, 3.8, INK, 0.1);
  p.within([[138, 271], [140, 232], [160, 216], [180, 232], [182, 271]], ink ? '#5a4029' : '#351f12', 3.2, () => {
    for (let i = 0; i < 4; i++) p.line([[145 + i * 10, 216], [145 + i * 10, 272]], 2.6, ink ? PAPER : IRON_LIGHT);
    p.line([[138, 244], [182, 244]], 3.2, ink ? PAPER : IRON_LIGHT);
  }, 0.25);
  skull(p, look, 160, 206, 1.3);
  for (const x of [76, 94, 112, 208, 226, 244]) stake(p, look, x, 284, x + (x < 160 ? -9 : 9), 244);
}

// ---- Brute 3. taso: Rautalinnoitus (Ironhold Citadel) ---- (320 x 320, keskikohta 160, 200)

export function drawBruteCastle(c: Ctx, st: Style): void {
  const { look, enemy } = st, ink = look === 'ink';
  const p = new Pen(c, enemy ? 271 : 270, INK, 1.15);
  const { stone, dark } = bruteStone(st), { team } = teamTone(st);
  if (!ink) shade(c, 164, 270, 154, 34, 0.34);

  const ironTower = (x: number, y: number, w: number, h: number, brazier: boolean): void => {
    p.within([[x - w / 2 - 5, y], [x - w / 2, y - h], [x + w / 2, y - h], [x + w / 2 + 5, y]], stone, 3.8, () => {
      if (ink) p.hatch([x + w * 0.45, y - h + 8], [x + w * 0.45, y - 4], [-w * 0.28, 4], Math.round(h / 8), 1.8);
      else p.shape([[x + w * 0.1, y + 4], [x + w * 0.1, y - h - 8], [x + w, y - h - 8], [x + w, y + 4]], dark, 0, INK, 0);
      boulders(p, ink, x - w / 2 + 4, y - h + 16, x + w * 0.2, y - 10, Math.round(h / 14));
    }, 0.12);
    // Rautapanssarointi ja terävät sakarat (ei kartiokattoa kuten Noblella!)
    ironBand(p, look, [x - w / 2 - 2, y - h * 0.35], [x + w / 2 + 2, y - h * 0.35], 5.5);
    ironBand(p, look, [x - w / 2, y - h * 0.72], [x + w / 2, y - h * 0.72], 5.5);
    p.shape([[x - w / 2 - 7, y - h + 6], ...spikedMerlons(x - w / 2 - 7, x + w / 2 + 7, y - h - 8, 3, 18), [x + w / 2 + 7, y - h + 6]], tone(look, IRON), 3.4, INK, 0.06);
    p.shape([[x - 4, y - h * 0.52], [x - 4, y - h * 0.52 - 16], [x + 4, y - h * 0.52 - 16], [x + 4, y - h * 0.52]], INK, 1, INK, 0.2);
    // Joukkueen sotalippu seinällä
    p.shape([[x - 9, y - h + 8], [x + 9, y - h + 8], [x + 8, y - h + 34], [x + 2, y - h + 27], [x - 3, y - h + 35], [x - 8, y - h + 28]], team, 2.4, INK, 0.1);
    if (brazier) { // roihuava rautakori tornin huipulla
      const ty = y - h - 18;
      p.shape([[x - 12, ty], [x - 16, ty - 14], [x + 16, ty - 14], [x + 12, ty]], tone(look, IRON), 2.8, INK, 0.08);
      if (!ink) {
        p.shape([[x - 11, ty - 14], [x - 7, ty - 29], [x, ty - 22], [x + 3, ty - 34], [x + 11, ty - 14]], '#ee6a24', 2, '#6b1f10', 0.4);
        p.shape([[x - 6, ty - 14], [x, ty - 26], [x + 6, ty - 14]], '#ffe27a', 0, INK, 0.4);
      } else {
        p.line([[x - 8, ty - 14], [x - 4, ty - 27], [x + 1, ty - 21], [x + 5, ty - 30], [x + 8, ty - 14]], 2.2);
      }
    }
  };

  // Takamuuri piikein
  p.within([[64, 182], ...spikedMerlons(64, 256, 138, 7, 14), [256, 182]], stone, 3.6, () => {
    if (!ink) p.shape([[64, 184], [64, 164], [256, 164], [256, 184]], dark, 0, INK, 0);
  }, 0.08);
  ironTower(66, 194, 44, 86, true);
  ironTower(254, 194, 44, 86, true);

  // Keskusmonoliitti: korkea rautapanssaroitu torni + valtavat syöksyhampaat
  p.within([[112, 216], [118, 74], [202, 74], [208, 216]], stone, 4, () => {
    if (ink) p.hatch([196, 82], [200, 210], [-24, 4], 13, 1.8);
    else p.shape([[172, 70], [212, 70], [212, 220], [172, 220]], dark, 0, INK, 0);
    boulders(p, ink, 122, 86, 174, 206, 14);
  }, 0.08);
  for (const y of [108, 148, 186]) ironBand(p, look, [115, y], [205, y], 6.5);
  // Jättimäinen rautakruunu + sarvet päätornin huipulla
  p.shape([[106, 80], ...spikedMerlons(106, 214, 62, 5, 22), [214, 80]], tone(look, IRON), 3.6, INK, 0.06);
  for (const d of [-1, 1] as const) tusk(p, look, 160 + d * 44, 72, d, 1.45);
  skull(p, look, 160, 114, 1.4);
  raggedBanner(p, st, 160, 62, 42, 0.92);

  // Etumuuri ja rautapanssaroidut etubastionit
  p.within([[54, 268], ...spikedMerlons(54, 266, 214, 8, 14), [266, 268]], stone, 3.8, () => {
    if (!ink) p.shape([[54, 270], [54, 248], [266, 248], [266, 270]], dark, 0, INK, 0);
    boulders(p, ink, 64, 222, 254, 262, 12);
  }, 0.08);
  ironBand(p, look, [56, 238], [264, 238], 5.5);
  ironTower(50, 276, 54, 96, false);
  ironTower(270, 276, 54, 96, false);
  for (const [x, d] of [[24, -1], [296, 1]] as const) {
    tusk(p, look, x, 198, d, 1.15);
    tusk(p, look, x - d * 2, 232, d, 1.0);
  }

  // Suuri rautahammastettu portti
  p.shape([[124, 272], [126, 196], ...spikedMerlons(124, 196, 196, 4, 16), [194, 196], [196, 272]], tone(look, IRON), 3.6, INK, 0.06);
  p.within([[138, 271], [140, 232], [160, 216], [180, 232], [182, 271]], ink ? '#5a4029' : '#2e1a10', 3.4, () => {
    for (let i = 0; i < 4; i++) p.line([[145 + i * 10, 216], [145 + i * 10, 272]], 2.8, ink ? PAPER : IRON_LIGHT);
    p.line([[138, 244], [182, 244]], 3.2, ink ? PAPER : IRON_LIGHT);
    // Portin hampaat yläreunassa
    for (let x = 146; x <= 174; x += 9) p.shape([[x - 3, 222], [x, 233], [x + 3, 222]], tone(look, IRON_LIGHT), 1.6, INK, 0);
  }, 0.2);
  skull(p, look, 160, 204, 1.25);
  for (const x of [66, 84, 102, 218, 236, 254]) stake(p, look, x, 286, x + (x < 160 ? -10 : 10), 242);
}

// ---- Brute Parakit: Sotaleiri / hirsikasarmi ---- (320 x 320, keskikohta 160, 200)

function warAxe(p: Pen, look: Look, a: Pt, b: Pt): void {
  bar(p, look, a, b, 3, LOG_DARK);
  p.shape([[b[0] - 2, b[1] + 2], [b[0] + 15, b[1] - 8], [b[0] + 17, b[1] + 10], [b[0] + 1, b[1] + 15]], tone(look, IRON_LIGHT), 2.4, INK, 0.2);
}

export function drawBruteBarracks(c: Ctx, st: Style, stage: Stage): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 290, INK, 1.05), frame = stage === 'frame', done = stage === 'done';
  if (stage === 'site') { bruteSite(p, look, 48, 88, 272, 296); return; }
  const { stone } = bruteStone(st), { roof, team, lines } = teamTone(st);
  earth(p, look, 160, 250, 148, 58);
  if (!ink) shade(c, 170, 254, 140, 26, 0.32);

  const G: Pt[] = [[36, 248], [40, 158], [86, 94], [134, 156], [134, 254]];
  const L: Pt[] = [[134, 254], [134, 156], [278, 148], [278, 240]];
  const ridge: [Pt, Pt] = [[80, 82], [248, 74]], eaves: [Pt, Pt] = [[136, 166], [294, 156]];

  if (frame) {
    p.shape([[36, 250], [40, 224], [134, 232], [278, 218], [278, 242], [134, 256]], stone, 3.6, INK, 0.15);
    for (const x of [276, 226, 178]) { bar(p, look, [x, 224], [x, 150], 6, LOG); bar(p, look, [x, 150], [x - 32, 80], 4.8, LOG_DARK); }
    bar(p, look, [134, 156], [278, 148], 6, LOG); bar(p, look, [84, 92], [248, 78], 6, LOG_DARK);
    for (const x of [38, 134]) { bar(p, look, [x, 232], [x, 158], 6.4, LOG); bar(p, look, [x, 160], [86, 92], 5.6, LOG_DARK); }
    bruteScaffold(p, look, 148, 210, 130, 258, 2);
    logPile(p, look, 220, 286, 3); boulderPile(p, look, 58, 288);
    return;
  }

  // Hirsipääty ja pitkä hirsiseinä rautapannoilla
  p.within(G, tone(look, LOG), 3.6, () => {
    logWall(p, look, 32, 100, 138, 256, 9, 'none');
    p.shape([[30, 226], [140, 234], [140, 260], [30, 252]], stone, 2.8, INK, 0.15);
  }, 0.04);
  p.within(L, tone(look, LOG_DARK), 3.6, () => {
    logWall(p, look, 132, 148, 282, 244, 6, 'none');
    p.shape([[128, 230], [284, 216], [284, 246], [128, 260]], stone, 2.8, INK, 0.15);
    if (!ink) p.shape([[132, 152], [280, 144], [280, 170], [132, 180]], 'rgba(40,22,12,.32)', 0, INK, 0);
  }, 0.04);
  for (const x of [174, 224]) ironBand(p, look, [x, 156], [x, 226], 4.2);
  // Pienet rautaristikkoaukot
  for (const x of [190, 244]) {
    p.shape([[x, 198], [x, 180], [x + 18, 179], [x + 18, 197]], ink ? INK : '#2d221c', 2.4, INK, 0.08);
    p.line([[x + 9, 179], [x + 9, 198]], 2, tone(look, IRON_LIGHT));
  }

  // Kivihormi (vastaa BUSY.barracks.smoke)
  p.shape([[194, 96], [198, 56], [218, 55], [220, 96]], stone, 3.2, INK, 0.18);
  ironBand(p, look, [196, 64], [219, 63], 4);

  // Paikattu nahka- ja joukkuevärikatto + karhuntalja
  if (done) {
    p.within([ridge[0], ridge[1], eaves[1], eaves[0]], tone(look, HIDE), 4, () => {
      // Joukkueen väriset sotaraidat katossa
      for (const [u0, u1] of [[0.04, 0.28], [0.68, 0.96]]) {
        const a: Pt = [ridge[0][0] + (ridge[1][0] - ridge[0][0]) * u0, ridge[0][1] + (ridge[1][1] - ridge[0][1]) * u0];
        const b: Pt = [ridge[0][0] + (ridge[1][0] - ridge[0][0]) * u1, ridge[0][1] + (ridge[1][1] - ridge[0][1]) * u1];
        const d: Pt = [eaves[0][0] + (eaves[1][0] - eaves[0][0]) * u0, eaves[0][1] + (eaves[1][1] - eaves[0][1]) * u0];
        const e: Pt = [eaves[0][0] + (eaves[1][0] - eaves[0][0]) * u1, eaves[0][1] + (eaves[1][1] - eaves[0][1]) * u1];
        p.shape([a, b, e, d], roof, 2.4, INK, 0.04);
      }
      // Nahan saumat ja tikit
      for (let j = 1; j < 4; j++) p.line([[94 + j * 12, 84 + j * 20], [260 + j * 10, 76 + j * 20]], 2, lines);
      if (!ink) p.shape([[214, 70], [300, 70], [300, 170], [262, 166]], 'rgba(20,12,10,.24)', 0, INK, 0);
    }, 0.06);
    // Karhuntalja katon keskellä
    p.shape([[148, 90], [170, 84], [194, 90], [218, 86], [228, 102], [220, 120], [230, 134], [204, 134], [188, 142], [170, 134], [152, 138], [158, 116]], tone(look, HIDE_DARK), 3, INK, 0.55);
  } else {
    for (let i = 0; i < 6; i++) { const t = i / 5; bar(p, look, [ridge[0][0] + (ridge[1][0] - ridge[0][0]) * t, ridge[0][1] - 8 * t], [eaves[0][0] + (eaves[1][0] - eaves[0][0]) * t, eaves[0][1] - 10 * t], 4.4, LOG); }
    bar(p, look, ridge[0], ridge[1], 5.6, LOG_DARK);
    p.within([[80, 82], [156, 78], [180, 122], [198, 162], [136, 166]], roof, 3.6, () => {
      for (let j = 1; j < 4; j++) p.line([[86 + j * 11, 84 + j * 18], [196 + j * 8, 78 + j * 18]], 2, lines);
    }, 0.06);
  }
  // Risteävät päätyhirret
  bar(p, look, [94, 68], [26, 170], 6.4, LOG_DARK); bar(p, look, [76, 68], [138, 168], 6.4, LOG_DARK);

  // Ovi päädyssä (vastaa BUSY.barracks.door)
  p.within([[64, 250], [66, 202], [86, 186], [108, 202], [110, 254]], ink ? '#5a4029' : '#4a2c16', 3.4, () => {
    if (done) {
      for (const x of [76, 87, 98]) p.line([[x, 186], [x, 256]], 2, ink ? PAPER : '#7c512c');
      ironBand(p, look, [65, 214], [109, 216], 3.8);
    }
  }, 0.25);

  if (!done) { bruteScaffold(p, look, 214, 290, 146, 258, 2); logPile(p, look, 148, 288, 3); return; }

  // Suuri sarvikallo päädyssä ja sotalippu harjalla
  skull(p, look, 86, 134, 1.55);
  raggedBanner(p, st, 248, 78, 52, 0.95);

  // Bruten harjoituspiha: sotakirveet telineessä, sarvipäinen harjoituspaalu, lovettu kilpimaalitaulu
  for (const [x, d] of [[18, 6], [30, 8]]) warAxe(p, look, [x, 274], [x + d, 200]);
  bar(p, look, [8, 240], [48, 242], 4, LOG_DARK);
  // Sarvipäinen puu- ja kallonukke
  bar(p, look, [166, 294], [166, 236], 6, LOG); bar(p, look, [144, 256], [188, 254], 4.6, LOG_DARK);
  p.within([[152, 248], [150, 276], [166, 282], [182, 276], [180, 248]], tone(look, HIDE), 3, () => { p.line([[148, 264], [184, 264]], 4, team); }, 0.35);
  skull(p, look, 166, 236, 0.85);
  // Pyöreä puukilpi maalitauluna + kirves pystyssä siinä
  bar(p, look, [224, 298], [234, 262], 4, LOG_DARK); bar(p, look, [258, 297], [248, 262], 4, LOG_DARK);
  p.oval(240, 262, 23, 24, tone(look, LOG_END), 3.6); p.oval(240, 262, 16, 17, team, 2.4); p.oval(240, 262, 6, 6.5, tone(look, IRON_LIGHT), 2.2);
  bar(p, look, [264, 236], [244, 260], 3.4, LOG_DARK);
  p.shape([[242, 252], [254, 248], [250, 266], [238, 262]], tone(look, IRON_LIGHT), 2.4, INK, 0.15);
  for (const x of [268, 286]) stake(p, look, x, 266, x + 6, 224);
}

// ---- Brute Maatila: Villisika-aitaus ja savupirtti ---- (256 x 256, keskikohta 128, 150)

export function drawBruteFarm(c: Ctx, st: Style, stage: Stage): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 300, INK, 0.95), frame = stage === 'frame', done = stage === 'done';
  if (stage === 'site') { bruteSite(p, look, 36, 62, 220, 238); return; }
  const { stone } = bruteStone(st), t = teamTone(st);
  earth(p, look, 128, 172, 110, 76);

  // Villisika-aitaus edessä oikealla (Noblen viljapellon tilalla)
  const pen = (full: boolean): void => {
    p.within([[106, 188], [224, 174], [244, 224], [116, 244]], ink ? PAPER : full ? '#b5915b' : '#8e6d44', 3, () => {
      if (!ink) {
        p.oval(156, 214, 30, 14, '#8a6439'); // mutalammikko
        p.oval(204, 198, 18, 9, '#967144');
      }
      if (!full) {
        for (let j = 0; j < 3; j++) p.line([[114, 198 + j * 13], [228, 186 + j * 13]], 2.2, ink ? INK : '#5e4226');
        return;
      }
      // Ruokakaukalo
      p.shape([[186, 206], [222, 201], [225, 214], [189, 219]], tone(look, LOG_DARK), 2.6, INK, 0.08);
      p.line([[190, 206], [220, 202]], 4.2, ink ? PAPER : '#f0be4a');
      // Pieni villisika aitauksessa!
      const boar = (x: number, y: number, s: number, lag: number): void => {
        const p = partPen(c, 301 + lag * 10), t = ((st.pose ?? 0) + lag) * Math.PI * 2, bx = x + (st.pose === undefined ? 0 : 5 * Math.sin(t)), by = y - (st.pose === undefined ? 0 : 1.3 * Math.abs(Math.sin(t * 2)));
        p.oval(bx, by, 15 * s, 10.5 * s, tone(look, '#5c4028'), 2.8);
        p.oval(bx + 13 * s, by + 2 * s, 5.2 * s, 5.8 * s, tone(look, '#c6936c'), 2.2); // kärsä
        p.oval(bx + 7 * s, by - 3 * s, 1.6 * s, 1.9 * s, INK);
        p.shape([[bx + 9 * s, by + 5 * s], [bx + 16 * s, by], [bx + 14 * s, by + 6 * s]], tone(look, BONE), 1.6, INK, 0);
        p.line([[bx - 8 * s, by - 8 * s], [bx + 4 * s, by - 10 * s]], 3.2, INK);
      };
      boar(152, 213, 1.1, 0);
      boar(182, 194, 0.82, 0.4);
    }, 0.12);
  };

  if (!ink) shade(c, 110, 186, 90, 19, 0.3);
  if (frame) {
    pen(false);
    p.shape([[28, 186], [30, 168], [88, 174], [174, 162], [176, 180], [88, 192]], stone, 3.2, INK, 0.18);
    for (const x of [172, 130]) { bar(p, look, [x, 168], [x, 114], 5.2, LOG); bar(p, look, [x, 116], [x - 26, 68], 4.2, LOG_DARK); }
    bar(p, look, [88, 120], [176, 112], 5.2, LOG); bar(p, look, [58, 72], [148, 64], 5.2, LOG_DARK);
    for (const x of [30, 88]) { bar(p, look, [x, 176], [x, 120], 5.4, LOG); bar(p, look, [x, 122], [58, 70], 4.6, LOG_DARK); }
    bruteScaffold(p, look, 112, 156, 110, 196, 2, false); logPile(p, look, 32, 224, 2);
    return;
  }

  pen(done);

  // Hirsitupa karkealla kivijalalla
  p.within([[28, 186], [28, 122], [58, 72], [90, 122], [90, 192]], tone(look, LOG), 3.4, () => {
    logWall(p, look, 24, 80, 94, 192, 7, 'none');
    p.shape([[20, 172], [94, 178], [94, 200], [20, 190]], stone, 2.6, INK, 0.15);
  }, 0.04);
  p.within([[90, 192], [90, 122], [176, 114], [176, 178]], tone(look, LOG_DARK), 3.4, () => {
    logWall(p, look, 88, 114, 180, 192, 5, 'none');
    p.shape([[84, 178], [180, 164], [180, 184], [84, 198]], stone, 2.6, INK, 0.15);
    if (!ink) p.shape([[86, 112], [180, 108], [180, 130], [86, 140]], 'rgba(40,22,12,.3)', 0, INK, 0);
  }, 0.04);

  // Kivihormi (sama kohta kuin Noblen farmissa, vastaa CHIMNEY.farm)
  p.shape([[136, 66], [138, 32], [157, 31], [159, 72]], stone, 3.2, INK, 0.18);
  ironBand(p, look, [137, 38], [158, 37], 3.8);

  // Pörröinen talja- ja turvekatto + sarvipääty
  const roofPts: Pt[] = done
    ? [[52, 60], [100, 56], [150, 52], [174, 84], [192, 120], [176, 128], [160, 120], [142, 130], [122, 122], [104, 134], [88, 126], [70, 96]]
    : [[52, 60], [100, 56], [116, 86], [128, 126], [106, 134], [88, 126], [70, 96]];
  if (!done) {
    for (const u of [0.5, 0.75, 1]) bar(p, look, [56 + 92 * u, 62 - 8 * u], [92 + 92 * u, 128 - 8 * u], 4, LOG);
    bar(p, look, [56, 62], [148, 54], 5, LOG_DARK);
  }
  p.within(roofPts, tone(look, HIDE), 3.8, () => {
    if (!ink) {
      p.shape([[60, 96], [200, 86], [200, 140], [80, 140]], 'rgba(84,54,28,.35)', 0, INK, 0.2);
      // Joukkueen värinen kaistale taljakatolla
      p.shape([[94, 52], [124, 50], [148, 132], [114, 136]], t.roof, 2.2, INK, 0.05);
    }
    const r = rand(19);
    for (let i = 0; i < 32; i++) { const u = r(), v = r(), x = 56 + u * 94 + v * 34, y = 62 - u * 8 + v * 58; p.line([[x, y], [x + 4, y + 9]], 1.7, ink ? INK : HIDE_DARK); }
  }, 0.35);
  // Risteävät päätyhirret
  bar(p, look, [65, 52], [24, 130], 5.6, LOG_DARK); bar(p, look, [52, 52], [92, 128], 5.6, LOG_DARK);

  // Nahkaverhoinen ovi joukkueen värillä
  p.within([[46, 188], [46, 152], [58, 144], [70, 152], [70, 190]], t.team, 2.8, () => {
    if (done) p.line([[58, 144], [58, 192]], 2, ink ? PAPER : INK);
  }, 0.2);

  if (!done) { bruteScaffold(p, look, 148, 190, 104, 196, 2, false); logPile(p, look, 36, 224, 2); return; }

  // Pieni kallo päädyssä + savustus-/lihakoukuteline vasemmalla
  skull(p, look, 58, 104, 0.72);
  bar(p, look, [20, 230], [26, 186], 4, LOG_DARK); bar(p, look, [66, 228], [60, 186], 4, LOG_DARK);
  bar(p, look, [18, 192], [68, 190], 4, LOG);
  for (const [mx, my] of [[34, 206], [50, 208]]) {
    p.line([[mx, 192], [mx, my - 8]], 2, INK);
    p.oval(mx, my, 7.5, 10, tone(look, '#b8543c'), 2.6);
    p.oval(mx, my + 8, 2.4, 3, tone(look, BONE), 1.6);
  }

  // Teroitetut paalut aitauksen ympärillä
  for (const [x, y] of [[98, 246], [142, 243], [186, 237], [232, 230]] as Pt[]) stake(p, look, x, y, x, y - 30);
  bar(p, look, [94, 236], [236, 218], 3.4, LOG_DARK);
  if (st.enemy) raggedBanner(p, st, 152, 56, 38, 0.65);
}

// ---- Bruten kokoontumislippu ---- (laatikko 112 x 128, tangon juuri 34, 116)

const RALLY_INK = '#2a1d12';

/** Bruten kokoontumislippu: karkea hirsisalko, rautapannat, sarvipää ja kallo (.pole) sekä repaleinen sotalippu (.cloth). */
export function drawBruteRallyFlag(c: Ctx, part: 'pole' | 'cloth'): void {
  if (part === 'cloth') {
    const p = new Pen(c, 722, RALLY_INK, 0.62);
    const cloth: Pt[] = [
      [34, 32],
      [54, 35],
      [71, 30],
      [81, 35.5],
      [103, 31],
      [92, 41],
      [105, 48],
      [88, 54],
      [99, 64],
      [82, 62],
      [74, 74],
      [63, 64],
      [53, 73],
      [44, 65],
      [34, 69],
    ];
    p.within(cloth, '#f0ece4', 3.2, () => {
      // Laskosvarjot ja vaalea harja
      p.shape([[56, 27], [73, 25], [70, 76], [53, 76]], '#c6bfb4', 0, RALLY_INK, 0.2);
      p.shape([[34, 60], [56, 58], [84, 57], [105, 62], [105, 76], [34, 76]], 'rgba(42,29,18,.16)', 0, RALLY_INK, 0.2);
      p.shape([[40, 27], [53, 27], [51, 70], [38, 70]], 'rgba(255,255,255,.42)', 0, RALLY_INK, 0.2);
      p.shape([[75, 28], [89, 27], [86, 66], [73, 66]], 'rgba(255,255,255,.28)', 0, RALLY_INK, 0.2);
      // Sotamaalauksen kynsijäljet (vaaleat, värjäytyvät joukkueen värin mukaan kirkkaiksi)
      p.line([[45, 42], [58, 57]], 3.2, '#ffffff', 0.15);
      p.line([[53, 39], [66, 55]], 3.2, '#ffffff', 0.15);
      p.line([[61, 41], [72, 54]], 2.8, '#ffffff', 0.15);
      // Repeämien varjoviivat
      p.line([[85, 40], [93, 41]], 1.6, 'rgba(42,29,18,.42)', 0.1);
      p.line([[80, 54], [89, 54]], 1.6, 'rgba(42,29,18,.42)', 0.1);
    }, 0.22, RALLY_INK);
    return;
  }

  const p = new Pen(c, 721, RALLY_INK, 0.62);
  shade(c, 37, 117, 27, 8, 0.36);
  // Kivikiila ja maakumpu tangon tyvessä
  p.shape([[25, 118], [28, 112], [40, 112], [43, 118]], '#6e6459', 2.2, RALLY_INK, 0.25);
  // Muhkurainen tumma puusalko
  const pole: Pt[] = [[34, 116], [32.5, 86], [35.5, 56], [34, 24]];
  p.line(pole, 9.6, RALLY_INK, 0.35);
  p.line(pole, 5.4, LOG_DARK, 0.35);
  p.line([[32.8, 113], [31.5, 86], [34.2, 56], [33, 27]], 1.8, LOG, 0.35);
  // Oksantynkä
  p.shape([[31, 85], [24, 78], [31, 79]], LOG_DARK, 2.0, RALLY_INK, 0.15);
  // Niitatut rautapannat tangossa
  for (const [bx, by] of [[33.4, 104], [34.2, 70], [34.6, 33]] as Pt[]) {
    p.line([[bx - 5.2, by], [bx + 5.2, by]], 6.6, RALLY_INK, 0);
    p.line([[bx - 4.6, by], [bx + 4.6, by]], 3.6, IRON, 0);
    p.oval(bx - 2, by, 1.3, 1.3, IRON_LIGHT);
    p.oval(bx + 2, by, 1.3, 1.3, IRON_LIGHT);
  }
  // Poikkipuu ja sarvet
  p.line([[18, 28], [34, 26], [50, 28]], 7.2, RALLY_INK, 0.2);
  p.line([[18, 28], [34, 26], [50, 28]], 3.6, LOG, 0.2);
  // Nahkasidonta ristissä
  p.line([[28, 32], [40, 23]], 3.2, HIDE, 0.1);
  p.line([[40, 32], [28, 23]], 3.2, HIDE, 0.1);
  // Rautakiinnikkeet ja ylös kaartuvat sarvet
  p.line([[21, 24], [21, 31]], 3.4, IRON, 0);
  p.line([[47, 24], [47, 31]], 3.4, IRON, 0);
  p.shape([[20, 30], [11, 25], [8, 13], [14, 20], [21, 25]], BONE, 2.2, RALLY_INK, 0.5);
  p.shape([[48, 30], [57, 25], [60, 13], [54, 20], [47, 25]], BONE, 2.2, RALLY_INK, 0.5);
  // Rautapiikki ja kallo huipulla
  p.shape([[32, 9], [34, 3], [36, 9]], IRON_LIGHT, 1.8, RALLY_INK, 0.1);
  p.shape([[26, 14], [28, 8], [40, 8], [42, 14], [39, 20], [38, 25], [30, 25], [29, 20]], BONE, 2.4, RALLY_INK, 0.45);
  p.shape([[35, 9], [41, 14], [38, 23], [35, 23]], '#d8caa6', 0, RALLY_INK, 0.2);
  p.oval(31, 15, 2.2, 2.6, RALLY_INK);
  p.oval(37, 15, 2.2, 2.6, RALLY_INK);
  p.shape([[33.2, 19.5], [34, 17.5], [34.8, 19.5]], RALLY_INK, 0);
  for (const tx of [32, 34, 36]) p.line([[tx, 22], [tx, 25]], 1.4, RALLY_INK, 0);
  p.line([[29, 25.5], [39, 25.5]], 3.2, IRON, 0);
}
