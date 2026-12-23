// Air complex ja rocket tower kummallekin factionille. Vain art.ts käyttää näitä.
// Noblella kaareva hangaari, kiinnitetty pallo ja tuulisukka; Brutella nahkateltta ja hirsinen laukaisuluiska.
import { BONE, boulderPile, bruteScaffold, bruteStone, HIDE, HIDE_DARK, IRON, IRON_LIGHT, ironBand, LOG, LOG_DARK, LOG_END, logPile, raggedBanner, spikedMerlons } from './brute-structures';
import { bruteShaft } from './brute-towers';
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, earth, merlons, pennon, plankPile, scaffold, SIDE, skull, stake, STONE, stonePile, teamTone, TIMBER, tone, tusk, WALL, type Stage, type Style } from './structures';
import { shaft } from './towers';
import { start } from './workshops';

const GOLD = '#eebf3f';
/** Ilotulitteiden värit. */
const FIREWORK = ['#d8432f', '#3f74bd', '#f1c232', '#3e9a4a', '#9b4fc9'];

/** Kaari kohdasta (x0, y0) kohtaan (x1, y1), korkeus h. */
function arch(x0: number, y0: number, x1: number, y1: number, h: number, n = 14): Pt[] {
  return Array.from({ length: n + 1 }, (_, i): Pt => { const t = i / n, e = (1 - Math.cos(Math.PI * t)) / 2; return [x0 + (x1 - x0) * e, y0 + (y1 - y0) * e - h * Math.sin(Math.PI * t)]; });
}
const shift = (pts: Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y]): Pt => [x + dx, y + dy]);
/** Paksu musteella reunustettu käyrä (kaari, köysi tai puomi). */
function rib(p: Pen, look: Look, pts: Pt[], w: number, color: string): void { p.line(pts, w + 4.4, INK); p.line(pts, w, tone(look, color)); }
/** Viirinauha kahden pisteen välillä: joukkueen ja kullan värisiä kolmioita. */
function bunting(p: Pen, st: Style, a: Pt, b: Pt, n: number): void {
  const sag = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + Math.sin(Math.PI * t) * 16];
  p.line(Array.from({ length: 9 }, (_, i) => sag(i / 8)), 1.8);
  for (let i = 1; i < n; i++) {
    const u = sag(i / n), v = sag((i + 0.55) / n);
    p.shape([u, v, [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2 + 11]], i % 2 ? teamTone(st).team : tone(st.look, GOLD), 1.6, INK, 0);
  }
}

// ---- Air complex ---- (laatikko 320 x 320, keskikohta 160, 200)
function nobleAirComplex(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 780, true), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  const front = arch(30, 196, 150, 202, 78), back = shift(front, 104, -14), n = front.length - 1;
  if (stage === 'frame') {
    p.shape([[26, 270], [26, 254], [150, 262], [258, 248], [258, 262], [150, 278]], tone(look, STONE), 3, INK, 0);
    rib(p, look, back, 5, TIMBER);
    for (const i of [0, 4, 7, 10, 14]) bar(p, look, front[i], back[i], 4, TIMBER);
    rib(p, look, front, 6, TIMBER);
    for (const [x, y] of [[30, 196], [150, 202]] as Pt[]) bar(p, look, [x, y + 66], [x, y], 5.4, TIMBER);
    bar(p, look, [254, 254], [254, 188], 5, TIMBER);
    bar(p, look, [290, 276], [290, 176], 6, TIMBER); scaffold(p, look, 262, 312, 190, 276, 2, false);
    plankPile(p, look, 70, 292, 4); stonePile(p, look, 216, 294);
    return;
  }
  // Pitkä sivuseinä ikkunoineen
  p.within([[150, 270], [150, 202], [254, 188], [254, 256]], tone(look, SIDE), 3.4, () => {
    if (ink) p.hatch([170, 206], [246, 196], [4, 12], 9, 1.5);
    else p.shape([[146, 196], [260, 182], [260, 206], [146, 222]], 'rgba(60,40,24,.25)', 0, INK, 0);
    for (const x of [178, 222]) p.shape([[x, 244], [x, 216], [x + 9, 208 - (x - 178) * 0.12], [x + 18, 214 - (x - 178) * 0.12], [x + 18, 241 - (x - 178) * 0.12]], ink ? INK : '#33414f', 2.6, INK, 0.3);
  }, 0.02);
  // Kaareva katto: joukkueen ja kerman väriset raidat
  const shown = done ? n : Math.ceil(n * 0.45);
  p.within([...front, ...[...back].reverse()], ink ? PAPER : '#d9c8a0', 3.8, () => {
    for (let i = 0; i < shown; i++) p.shape([front[i], front[i + 1], back[i + 1], back[i]], i % 2 ? tone(look, '#f0e2be') : t.roof, 1.6, INK, 0);
    if (!ink) p.shape([back[7], back[n], front[n], [150, 140]], 'rgba(30,20,40,.2)', 0, INK, 0);
  }, 0.4);
  if (!done) for (const i of [shown, shown + 3, shown + 6, n]) if (i <= n) bar(p, look, front[i], back[i], 3.8, TIMBER);
  rib(p, look, back, 3, '#b08a4a');
  // Päätyseinä ja kaariportti
  p.within([[30, 264], ...front, [150, 270]], tone(look, WALL), 3.6, () => {
    p.line([[26, 206], [154, 210]], 5, ink ? INK : '#8a5f35', 0);
    if (!ink) p.shape([[110, 120], [160, 120], [160, 280], [124, 280]], 'rgba(60,40,24,.12)', 0, INK, 0);
  }, 0.3);
  rib(p, look, front, 4, done ? GOLD : TIMBER);
  p.oval(90, 160, 13, 13, ink ? INK : '#33414f', 3.4, tone(look, GOLD)); p.line([[78, 160], [102, 160]], 2.2, tone(look, GOLD)); p.line([[90, 148], [90, 172]], 2.2, tone(look, GOLD));
  const door = arch(48, 218, 132, 222, 42, 10);
  p.within([[48, 266], ...door, [132, 270]], ink ? '#5a4029' : '#2f2117', 3.4, () => {
    if (!done) return;
    if (!ink) { const g = c.createRadialGradient(90, 240, 4, 90, 240, 52); g.addColorStop(0, 'rgba(255,200,110,.5)'); g.addColorStop(1, 'rgba(255,170,60,0)'); c.fillStyle = g; c.fillRect(44, 170, 92, 104); }
    // Siipikoneen keula ja kultasiipi sisällä
    p.shape([[56, 256], [88, 250], [120, 254], [128, 262], [116, 268], [62, 268]], t.team, 2.6, INK, 0.5);
    p.shape([[80, 252], [62, 214], [46, 206], [70, 236], [74, 252]], tone(look, '#f4ead0'), 2.4, INK, 0.3);
    p.oval(124, 260, 4, 4, tone(look, GOLD), 1.8);
  }, 0.2);
  for (const x of [48, 132]) bar(p, look, [x, x === 48 ? 266 : 270], [x, 220], 4.2, done ? GOLD : TIMBER);
  if (!done) { bar(p, look, [290, 276], [290, 70], 6.5, TIMBER); scaffold(p, look, 188, 250, 196, 262, 2); plankPile(p, look, 230, 296, 3); stonePile(p, look, 36, 292); return; }

  // Kiinnitysmasto ja pieni pallo
  for (const [x, y] of [[262, 282], [314, 266]] as Pt[]) p.line([[290, 80], [x, y]], 1.6);
  bar(p, look, [290, 280], [290, 70], 7, TIMBER);
  for (let y = 264; y > 92; y -= 14) p.line([[284, y], [296, y - 1]], 2.6);
  bar(p, look, [276, 96], [306, 94], 4, TIMBER); p.oval(290, 68, 6, 6, tone(look, GOLD), 2.6);
  p.line([[290, 70], [276, 92], [262, 82]], 2);
  p.shape([[250, 82], [274, 82], [270, 96], [254, 96]], tone(look, '#9a6b3d'), 2.6, INK, 0.1);
  for (const x of [252, 272]) p.line([[x, 82], [x - 4 + (x - 252) * 0.4, 64]], 1.8);
  p.within([[262, 70], [236, 58], [228, 36], [240, 16], [262, 10], [284, 16], [296, 36], [288, 58]], t.team, 3.8, () => {
    for (const x of [248, 276]) p.line([[x, 4], [x + (262 - x) * 0.25, 40], [x + (262 - x) * 0.4, 76]], 5, tone(look, GOLD));
    p.line([[224, 38], [300, 38]], 3, tone(look, '#f4ead0'));
    if (!ink) p.shape([[238, 26], [252, 14], [262, 14], [248, 30]], 'rgba(255,255,255,.4)', 0, INK, 0.4);
  }, 0.9);
  // Viirinauha katolta mastoon ja tuulisukka
  bunting(p, st, front[7], [286, 100], 7);
  banner(p, st, 90, 122, 30, 0.6);
  bar(p, look, [14, 292], [14, 172], 3.6, TIMBER);
  if (ink) for (let i = 0; i < 3; i++) { // väreissä tuulisukka liehuu rakennuksen päällä (building-life.ts)
    const x = 16 + i * 14, h0 = 10 - i * 2.2, h1 = 10 - (i + 1) * 2.2;
    p.shape([[x, 178 - h0 + i * 3], [x + 14, 178 - h1 + (i + 1) * 3], [x + 14, 178 + h1 + (i + 1) * 3], [x, 178 + h0 + i * 3]], i % 2 ? tone(look, '#f4ead0') : tone(look, '#e2682e'), 2.2, INK, 0.1);
  }
  pennon(p, st, 196, 214, 0.8);
  plankPile(p, look, 200, 296, 2);
}

function bruteAirComplex(c: Ctx, st: Style, stage: Stage): void {
  const p = start(c, st, stage, 785, true), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (!p) return;
  const { stone } = bruteStone(st);
  const apex: Pt = [84, 126], ridge: Pt = [178, 112], eave: Pt = [240, 258];
  const deck = (u: number): Pt => [172 + (288 - 172) * u, 292 + (142 - 292) * u];
  // Luiskan jalat
  for (const u of [0.42, 0.78]) { const [x, y] = deck(u); bar(p, look, [x - 6, y + 4], [x - 8, 290 - u * 10], 6.4, LOG_DARK); bar(p, look, [x + 10, y - 10], [x + 14, 286 - u * 10], 5.4, LOG_DARK); }
  { const a = deck(0.42), b = deck(0.78); bar(p, look, [a[0] - 6, 280], [b[0] + 12, b[1] + 6], 3.6, LOG); bar(p, look, [b[0] - 8, 274], [a[0] + 8, a[1] - 2], 3.6, LOG); }
  if (stage === 'frame') {
    p.shape([[22, 274], [26, 260], [150, 266], [238, 254], [240, 268], [150, 284]], stone, 3.2, INK, 0.2);
    for (const [a, b] of [[[20, 270], [92, 112]], [[150, 276], [76, 112]], [[238, 262], [170, 100]]] as [Pt, Pt][]) bar(p, look, a, b, 6, LOG);
    bar(p, look, [72, 128], [194, 110], 6.4, LOG_DARK);
    bruteScaffold(p, look, 120, 200, 180, 280, 2, false); logPile(p, look, 60, 296, 3); boulderPile(p, look, 270, 296);
    return;
  }
  // Nahkakatto rinteenä maahan asti
  const roofPts: Pt[] = [apex, ridge, eave, [214, 262], [200, 256], [176, 266], [146, 272]];
  p.within(roofPts, tone(look, HIDE), 4, () => {
    const at = (u: number, v: number): Pt => [apex[0] + (ridge[0] - apex[0]) * u + (146 - apex[0]) * v, apex[1] + (ridge[1] - apex[1]) * u + (272 - apex[1]) * v];
    const span = done ? 1 : 0.5;
    if (!done) p.shape([at(span, -0.1), at(1.2, -0.1), at(1.2, 1.2), at(span, 1.2)], ink ? '#cdb88a' : '#3a2616', 0, INK, 0);
    for (const [u0, u1] of [[0.18, 0.34], [0.6, 0.76]]) if (u1 <= span) p.shape([at(u0, -0.1), at(u1, -0.1), at(u1, 1.2), at(u0, 1.2)], t.roof, 1.8, INK, 0.05);
    for (let j = 1; j < 5; j++) p.line([at(0, j / 5), at(span, j / 5)], 2, ink ? INK : HIDE_DARK);
    for (const [u, v] of [[0.45, 0.3], [0.82, 0.62], [0.3, 0.72]]) if (u < span) { const a = at(u, v); p.shape([a, [a[0] + 22, a[1] - 3], [a[0] + 26, a[1] + 18], [a[0] + 3, a[1] + 20]], tone(look, HIDE_DARK), 2.2, INK, 0.1); }
    if (!ink) p.shape([at(0.55, 0), at(1.2, 0), at(1.2, 1.2), at(0.6, 1.2)], 'rgba(30,16,8,.22)', 0, INK, 0);
  }, 0.12);
  if (!done) for (const u of [0.5, 0.75, 1]) bar(p, look, [apex[0] + (ridge[0] - apex[0]) * u, apex[1] + (ridge[1] - apex[1]) * u], [146 + (eave[0] - 146) * u, 272 + (eave[1] - 272) * u], 5, LOG);
  // Ristikkäiset harjahirret ja päätykolmio
  bar(p, look, [60, 128], [192, 108], 6.4, LOG_DARK);
  p.within([[22, 268], apex, [146, 274]], tone(look, LOG), 3.8, () => {
    for (let x = 30; x < 146; x += 13) p.line([[x, 120], [x + 1, 280]], 2.2, ink ? INK : LOG_DARK);
    if (!ink) p.shape([[110, 120], [160, 120], [160, 290], [120, 290]], 'rgba(30,16,8,.2)', 0, INK, 0);
  }, 0);
  for (const [a, b] of [[[16, 274], [96, 104]], [[152, 280], [72, 104]]] as [Pt, Pt][]) bar(p, look, a, b, 6.4, LOG_DARK);
  // Suuaukko, jossa nahkasiipinen kone
  p.within([[46, 272], [84, 180], [122, 276]], ink ? '#5a4029' : '#2a1a10', 3.4, () => {
    if (!done) return;
    if (!ink) { const g = c.createRadialGradient(84, 248, 4, 84, 248, 46); g.addColorStop(0, 'rgba(255,160,70,.5)'); g.addColorStop(1, 'rgba(255,140,40,0)'); c.fillStyle = g; c.fillRect(40, 180, 90, 100); }
    p.shape([[84, 252], [58, 214], [72, 240], [52, 236], [76, 258]], tone(look, HIDE), 2.2, INK, 0.2);
    p.shape([[64, 262], [100, 254], [116, 262], [100, 272], [66, 272]], tone(look, LOG), 2.4, INK, 0.4);
    p.oval(112, 262, 5, 5, tone(look, BONE), 1.8);
  }, 0.1);
  skull(p, look, 84, 162, 1);
  if (!done) { logPile(p, look, 56, 296, 3); bruteScaffold(p, look, 196, 250, 196, 272, 2); }
  // Laukaisuluiska: lankkukansi, vinssi ja luinen kärki
  const a = deck(0), b = deck(done ? 1 : 0.8), n = 9;
  p.within([[a[0] - 8, a[1] - 6], [b[0] - 8, b[1] - 8], [b[0] + 8, b[1] + 4], [a[0] + 8, a[1] + 8]], tone(look, LOG), 3.6, () => {
    for (let i = 1; i < n; i++) { const q = deck((i / n) * (done ? 1 : 0.8)); p.line([[q[0] - 12, q[1] - 8], [q[0] + 12, q[1] + 8]], 2.2, ink ? INK : LOG_DARK); }
  }, 0);
  for (const d of [-8, 8]) p.line([[a[0] + d, a[1] + d * 0.8 - 2], [b[0] + d, b[1] + d * 0.8 - 2]], 3, ink ? INK : IRON);
  if (!done) return;
  p.oval(170, 290, 13, 13, tone(look, LOG_DARK), 3.4); p.oval(170, 290, 4.5, 4.5, tone(look, IRON_LIGHT), 2.2); p.line([[176, 286], [244, 196]], 1.8, tone(look, HIDE_DARK));
  // Liukukelkka, jossa pieni nahkasiipi odottaa lähtöä
  const s = deck(0.68);
  p.shape([[s[0] - 18, s[1] + 4], [s[0] + 10, s[1] - 30], [s[0] + 22, s[1] - 22], [s[0] - 6, s[1] + 12]], tone(look, LOG_DARK), 2.6, INK, 0.1);
  p.shape([[s[0], s[1] - 14], [s[0] - 30, s[1] - 50], [s[0] - 18, s[1] - 30], [s[0] - 38, s[1] - 30], [s[0] - 10, s[1] - 6]], tone(look, HIDE), 2.4, INK, 0.2);
  tusk(p, look, b[0] + 2, b[1] - 2, 1, 0.9); tusk(p, look, b[0] - 6, b[1] + 4, -1, 0.7);
  raggedBanner(p, st, deck(0.86)[0] - 22, deck(0.86)[1] + 12, 50, 0.8);
  for (const [x, dx] of [[200, 8], [32, -10], [134, 6]]) stake(p, look, x, 292, x + dx, 262);
  boulderPile(p, look, 254, 298);
}

export function drawAirComplex(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') bruteAirComplex(c, st, stage); else nobleAirComplex(c, st, stage);
}

// ---- Rocket tower ---- (laatikko 256 x 336, keskikohta 128, 230). Raketit osoittavat oikealle yläviistoon kuten tykki.
/** Raketti telineessä paikallisissa koordinaateissa: putki x0..x1, kärki oikealla. */
function rocket(p: Pen, look: Look, x0: number, x1: number, y: number, r: number, color: string, rough: boolean): void {
  const body = tone(look, rough ? '#c9a46e' : '#f4ead0');
  p.within([[x0, y - r], [x1, y - r], [x1, y + r], [x0, y + r]], body, 2.6, () => {
    for (let x = x0 + 6; x < x1; x += 14) p.shape([[x, y - r - 2], [x + 6, y - r - 2], [x + 2, y + r + 2], [x - 4, y + r + 2]], tone(look, color), 0, INK, 0);
  }, 0);
  p.shape([[x1, y - r - 1.5], [x1 + r * 2.4, y], [x1, y + r + 1.5]], tone(look, rough ? IRON_LIGHT : color), 2.4, INK, 0);
  p.line([[x0, y], [x0 - 22, y + (rough ? 2 : 0)]], 3.4, tone(look, rough ? LOG : TIMBER));
}
/** Pyörivä tähtipyörä (catherine wheel). */
function pinwheel(p: Pen, look: Look, x: number, y: number, r: number, rough: boolean): void {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, b = a + 0.9;
    p.shape([[x, y], [x + Math.cos(a) * r, y + Math.sin(a) * r], [x + Math.cos(b) * r * 0.72, y + Math.sin(b) * r * 0.72]], tone(look, rough ? (i % 2 ? HIDE : '#d8432f') : FIREWORK[i]), 2.2, INK, 0.3);
  }
  p.oval(x, y, r * 0.24, r * 0.24, tone(look, rough ? IRON_LIGHT : GOLD), 2.2);
}

function nobleRocketTower(c: Ctx, st: Style): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 790, INK, 1), t = teamTone(st);
  c.translate(0, 80);
  earth(p, look, 128, 204, 98, 40);
  if (!ink) shade(c, 132, 216, 92, 21, 0.34);
  const stone = tone(look, st.enemy ? '#b3a495' : STONE);
  shaft(p, st, 128, 214, 66, 84, 134, false);
  for (const y of [178, 122]) { p.line([[62 - (y - 122) * 0.1, y], [128, y + 9], [194 + (y - 122) * 0.1, y]], 11, INK, 0.6); p.line([[62 - (y - 122) * 0.1, y], [128, y + 9], [194 + (y - 122) * 0.1, y]], 6, tone(look, '#d9a93c'), 0.6); }
  p.within([[108, 224], [108, 196], [128, 184], [148, 196], [148, 225]], ink ? '#5a4029' : '#4b2f1c', 3.2, () => { p.line([[104, 206], [152, 206]], 3, ink ? PAPER : '#d9a93c'); }, 0.3);
  pennon(p, st, 128, 134, 1.15);
  // Tasanne ja takareunan sakarat
  p.shape([[50, 60], [60, 32], [128, 24], [196, 32], [206, 60], [128, 72]], tone(look, '#9c8f77'), 3.4, INK, 0.5);
  for (const x of [66, 98, 130, 162]) p.shape([[x, 40], [x, 18], [x + 22, 17], [x + 22, 39]], stone, 3, INK, 0);
  // Kalteva laukaisuteline ja viisi rakettia (kärjet vastaavat MUZZLE.rocketTower)
  bar(p, look, [96, 56], [150, 48], 7, TIMBER); bar(p, look, [104, 54], [120, 20], 4, TIMBER);
  p.save(1, 0, 0, () => {
    c.translate(124, 38); c.rotate(-0.95);
    p.shape([[-18, -31], [26, -31], [26, 31], [-18, 31]], tone(look, '#8a5f35'), 3.4, INK, 0);
    FIREWORK.forEach((col, i) => rocket(p, look, 4, 56 - (i % 2) * 10, -23 + i * 11.5, 5, col, false));
    for (const x of [-6, 22]) { p.line([[x, -33], [x, 33]], 7); p.line([[x, -32], [x, 32]], 3, tone(look, GOLD)); }
  });
  // Etureunan sakarat, joukkueen kaista ja tähtipyörät
  p.within([[44, 86], ...merlons(44, 212, 62, 5, 18), [212, 86], [128, 98]], stone, 3.8, () => { if (!ink) p.shape([[160, 30], [160, 110], [220, 110], [220, 30]], st.enemy ? '#8a7a6d' : '#a3977d', 0, INK, 0); p.line([[40, 70], [216, 70]], 6, t.team, 0); }, 0);
  pinwheel(p, look, 52, 108, 17, false); pinwheel(p, look, 204, 108, 17, false);
  // Rakettilaatikko juurella
  p.within([[188, 238], [186, 212], [226, 210], [226, 236]], tone(look, '#9a6b3d'), 3, () => { p.line([[184, 224], [228, 222]], 2.6, ink ? INK : '#6b4527'); }, 0.1);
  FIREWORK.slice(0, 3).forEach((col, i) => { const x = 196 + i * 11; p.line([[x, 212], [x - 2, 186]], 5, INK); p.line([[x, 212], [x - 2, 187]], 2.6, tone(look, col)); p.shape([[x - 6, 188], [x - 2, 176], [x + 2, 188]], tone(look, col), 1.8, INK, 0); });
  banner(p, st, 66, 32, 56, 0.9);
}

function bruteRocketTower(c: Ctx, st: Style): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 795, INK, 1.05), t = teamTone(st);
  const { stone, dark } = bruteStone(st);
  c.translate(0, 80);
  earth(p, look, 128, 204, 100, 40);
  if (!ink) shade(c, 132, 216, 94, 21, 0.36);
  bruteShaft(p, st, 128, 214, 68, 88, 134, false);
  for (const y of [178, 122]) {
    const dx = (y - 122) * 0.12;
    p.line([[58 - dx, y], [128, y + 10], [198 + dx, y]], 12, INK, 0.5); p.line([[58 - dx, y], [128, y + 10], [198 + dx, y]], 7, tone(look, IRON), 0.5);
  }
  p.within([[106, 224], [108, 194], [128, 180], [148, 194], [150, 225]], ink ? '#5a4029' : '#3a2214', 3.4, () => { ironBand(p, look, [107, 206], [149, 206], 4); }, 0.25);
  p.shape([[114, 128], [142, 128], [140, 174], [132, 162], [124, 176], [116, 164]], t.team, 2.8, INK, 0.1);
  skull(p, look, 128, 146, 0.95);
  // Tasanne ja piikkisakarat
  p.shape([[48, 60], [58, 32], [128, 24], [198, 32], [208, 60], [128, 74]], tone(look, '#7e7365'), 3.6, INK, 0.4);
  p.shape([[60, 40], ...spikedMerlons(60, 196, 24, 4, 14), [196, 40]], tone(look, IRON), 3, INK, 0.06);
  // Nahkahihnoin sidottu hirsiteline ja paksut raketit
  bar(p, look, [94, 58], [152, 46], 9, LOG_DARK); bar(p, look, [104, 56], [118, 22], 5, LOG);
  p.save(1, 0, 0, () => {
    c.translate(124, 38); c.rotate(-0.95);
    for (const [y, col] of [[-18, '#d8432f'], [0, '#f1c232'], [18, '#d8432f']] as const) {
      p.shape([[-16, y - 9], [16, y - 9], [16, y + 9], [-16, y + 9]], tone(look, LOG), 3, INK, 0.05); p.oval(16, y, 4, 9, tone(look, LOG_END), 2.4);
      rocket(p, look, 14, 54, y, 6, col, true);
    }
    for (const x of [-8, 8]) { p.line([[x, -30], [x + 2, 30]], 8); p.line([[x, -29], [x + 2, 29]], 3.6, tone(look, HIDE)); }
  });
  p.within([[42, 88], ...spikedMerlons(42, 214, 62, 5, 22), [214, 88], [128, 100]], stone, 3.8, () => {
    if (!ink) p.shape([[160, 30], [160, 110], [220, 110], [220, 30]], dark, 0, INK, 0);
    p.line([[40, 72], [216, 72]], 7, t.team, 0);
  }, 0.08);
  tusk(p, look, 48, 80, -1, 1.1); tusk(p, look, 208, 80, 1, 1.1);
  // Karkea puinen tähtipyörä, johon on sidottu raketteja
  for (const [x, y] of [[50, 112], [206, 112]]) {
    p.oval(x, y, 16, 16, tone(look, LOG), 3.2); for (let i = 0; i < 3; i++) { const a = i * 1.05; p.line([[x - Math.cos(a) * 14, y - Math.sin(a) * 14], [x + Math.cos(a) * 14, y + Math.sin(a) * 14]], 3); }
    for (let i = 0; i < 6; i++) { const a = i * 1.047, cx = x + Math.cos(a) * 16, cy = y + Math.sin(a) * 16, tx = -Math.sin(a) * 7, ty = Math.cos(a) * 7; p.line([[cx - tx, cy - ty], [cx + tx, cy + ty]], 7); p.line([[cx - tx, cy - ty], [cx + tx, cy + ty]], 3.6, tone(look, i % 2 ? '#f1c232' : '#d8432f')); }
    pinwheel(p, look, x, y, 7, true);
  }
  // Rakettikasa ja ruutitynnyri juurella
  p.within([[194, 236], [192, 208], [222, 207], [220, 235]], tone(look, LOG_DARK), 3.2, () => { for (const y of [215, 228]) ironBand(p, look, [191, y], [223, y], 3.4); }, 0.12);
  p.oval(207, 208, 14, 4.8, tone(look, '#4a2c16'), 2.6);
  for (const [x, y] of [[36, 234], [52, 228], [44, 216]]) { p.line([[x - 14, y + 4], [x + 12, y - 4]], 9); p.line([[x - 14, y + 4], [x + 12, y - 4]], 5, tone(look, '#d8432f')); p.shape([[x + 10, y - 9], [x + 20, y - 7], [x + 13, y + 1]], tone(look, IRON_LIGHT), 1.8, INK, 0); }
  raggedBanner(p, st, 64, 34, 58, 0.92);
}

export function drawRocketTower(c: Ctx, st: Style, _stage?: Stage): void {
  if (st.faction === 'brute') bruteRocketTower(c, st); else nobleRocketTower(c, st);
}
