// Tornit, muurit ja portit. Muurin kuva riippuu siitä, missä suunnissa sillä on naapuri. Vain art.ts käyttää näitä.
import { drawBruteArcherTower, drawBruteCannonTower, drawBruteGate, drawBruteScoutTower, drawBruteWall } from './brute-towers';
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, courses, earth, merlons, pennon, plankPile, scaffold, site, STONE, stonePile, teamTone, TIMBER, tone, type Stage, type Style } from './structures';

const DARK = '#a3977d';

function bricks(p: Pen, look: Look, x0: number, y0: number, x1: number, y1: number, n: number): void {
  for (let i = 0; i < n; i++) { const x = x0 + p.r() * (x1 - x0 - 14), y = y0 + p.r() * (y1 - y0); p.line([[x, y], [x + 9 + p.r() * 6, y]], 1.7, look === 'ink' ? INK : 'rgba(70,52,34,.55)'); }
}
/** Pyöreä kivitorni, joka levenee alas. */
export function shaft(p: Pen, st: Style, x: number, y: number, half: number, base: number, h: number, rough: boolean): void {
  const { look } = st, ink = look === 'ink', stone = tone(look, st.enemy ? '#b3a495' : STONE), dark = st.enemy ? '#8a7a6d' : DARK;
  const top: Pt[] = rough ? courses(p, x - half, x + half, y - h + 8, 5) : [[x - half, y - h], [x + half, y - h]];
  p.within([[x - base, y - 4], [x - half, y - h * 0.45], ...top, [x + half, y - h * 0.45], [x + base, y - 4], [x + base * 0.6, y + 9], [x, y + 13], [x - base * 0.6, y + 9]], stone, 3.8, () => {
    if (ink) p.hatch([x + half * 0.9, y - h + 12], [x + half * 0.9, y - 6], [-half * 0.5, 5], Math.round(h / 8), 1.7);
    else p.shape([[x + half * 0.25, y + 20], [x + half * 0.25, y - h - 10], [x + base + 9, y - h - 10], [x + base + 9, y + 20]], dark, 0, INK, 0);
  }, 0.12);
  bricks(p, look, x - half + 5, y - h + 14, x + half * 0.3, y, Math.round(h / 9));
}

// ---- Vartiotorni (scout) ---- (laatikko 128 x 288, ruudun keskikohta 64, 222)
export function drawScoutTower(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { drawBruteScoutTower(c, st, stage); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 740, INK, 0.8), done = stage === 'done';
  c.translate(0, 72); // tästä eteenpäin keskikohta on 64, 150
  if (look === 'colour') shade(c, 66, 178, 46, 13, 0.3);
  if (stage === 'site') { plot(p, look, 22, 108, 106, 192); return; }
  earth(p, look, 64, 172, 46, 22);
  p.shape([[24, 184], [26, 168], [102, 166], [104, 182], [64, 190]], tone(look, STONE), 3, INK, 0.1); // kivijalka
  const top = stage === 'frame' ? 90 : 18;
  for (const [a, b] of [[40, 48], [88, 80]]) bar(p, look, [a + 4, 160], [b, top - 6], 5, '#97703f'); // takajalat
  for (let y = 168; y > top + 24; y -= 50) { const q = (Y: number): number => (172 - Y) * 0.06; bar(p, look, [32 + q(y), y], [96 - q(y - 46), y - 46], 3.2, TIMBER); bar(p, look, [96 - q(y), y], [32 + q(y - 46), y - 46], 3.2, TIMBER); }
  for (const [a, d] of [[30, 1], [98, -1]]) bar(p, look, [a, 178], [a + d * (178 - top) * 0.06, top], 6.4, TIMBER);
  if (stage === 'frame') { scaffold(p, look, 18, 58, 100, 186, 2); plankPile(p, look, 66, 196, 2); return; }
  for (const d of [0, 14]) bar(p, look, [56 + d, 182], [57 + d, 26], 2.4, '#e3c188'); // tikkaat
  for (let y = 174; y > 34; y -= 12) p.line([[57, y], [71, y]], 3.2);
  // Tasanne kaiteineen
  if (done) { for (const [x, w] of [[42, 4], [86, 4]]) bar(p, look, [x, 10], [x, -34], w, TIMBER); }
  p.within([[20, 24], [20, -2], [108, -5], [108, 21]], tone(look, '#c08f55'), 3.6, () => { for (let x = 30; x < 108; x += 12) p.line([[x, -8], [x, 28]], 1.8, ink ? INK : 'rgba(70,40,18,.7)'); }, 0.02);
  p.line([[15, 26], [113, 22]], 8.5, INK, 0); p.line([[16, 26], [112, 22]], 4.4, tone(look, '#8a5f35'), 0);
  if (!done) { plankPile(p, look, 70, 194, 2); return; }
  // Tähystäjän kaukoputki ja lyhty
  p.shape([[70, -12], [100, -24], [104, -15], [74, -3]], tone(look, '#eebf3f'), 2.8, INK, 0); bar(p, look, [80, -8], [78, 2], 2.6);
  p.line([[54, -34], [54, -26]], 2.4); p.shape([[48, -25], [60, -25], [62, -11], [46, -11]], ink ? PAPER : '#ffd870', 2.6, INK, 0.2);
  // Katto
  p.within([[18, -28], [64, -62], [112, -31], [64, -25]], teamTone(st).roof, 3.8, () => {
    for (const x of [36, 50, 78, 94]) p.line([[64, -64], [x, -22]], 1.8, teamTone(st).lines);
    if (!ink) p.shape([[66, -70], [120, -24], [70, -20]], 'rgba(20,15,30,.22)', 0, INK, 0);
  }, 0.12);
  p.line([[64, -60], [64, -70]], 3.4); p.oval(64, -68, 3, 3, tone(look, '#eebf3f'), 2);
  pennon(p, st, 64, 4, 0.72);
}

/** Yhden ruudun tontti. */
function plot(p: Pen, look: Look, x0: number, y0: number, x1: number, y1: number): void {
  const w = x1 - x0, h = y1 - y0;
  earth(p, look, (x0 + x1) / 2, (y0 + y1) / 2 + 3, w * 0.52, h * 0.46);
  for (const [x, y] of [[0.36, 0.42], [0.6, 0.4], [0.48, 0.6]]) { const X = x0 + w * x, Y = y0 + h * y; p.shape([[X - 10, Y + 6], [X - 10, Y - 6], [X + 10, Y - 7], [X + 10, Y + 6]], tone(look, STONE), 2.6, INK, 0.15); }
  const pegs: Pt[] = [[x0 + 7, y0 + 16], [x1 - 7, y0 + 16], [x1 - 7, y1 - 10], [x0 + 7, y1 - 10]];
  for (let i = 0; i < 4; i++) { const a = pegs[i], b = pegs[(i + 1) % 4]; p.line([[a[0], a[1] - 12], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 8], [b[0], b[1] - 12]], 3); }
  for (const [x, y] of pegs) bar(p, look, [x, y], [x, y - 18], 3.6, TIMBER);
}

// ---- Jousitorni ---- (laatikko 256 x 336, keskikohta 128, 230)
export function drawArcherTower(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { drawBruteArcherTower(c, st, stage); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 750, INK, 0.95), done = stage === 'done', t = teamTone(st);
  c.translate(0, 80); // keskikohta 128, 150
  if (stage === 'site') { site(p, look, 36, 62, 220, 238); return; }
  earth(p, look, 128, 204, 94, 38);
  if (!ink) shade(c, 132, 216, 88, 20, 0.32);
  const low = stage === 'frame';
  if (low) scaffold(p, look, 50, 206, 78, 222, 3);
  shaft(p, st, 128, 214, 54, 76, low ? 78 : 172, low);
  if (low) { plankPile(p, look, 168, 244, 3); stonePile(p, look, 36, 242); return; }
  p.within([[104, 222], [104, 184], [114, 170], [128, 165], [142, 170], [152, 184], [152, 223]], ink ? '#5a4029' : '#5f3d22', 3.2, () => { for (const x of [116, 128, 140]) p.line([[x, 160], [x, 226]], 1.9, ink ? PAPER : '#8f683e'); }, 0.3);
  p.shape([[123, 140], [123, 112], [133, 112], [133, 140]], INK, 1.4, INK, 0.2);
  // Puinen ampumahuone ulokkeena
  if (!done) { for (const x of [66, 108, 150, 190]) bar(p, look, [x, 44], [x, -8], 5, TIMBER); bar(p, look, [58, 44], [198, 40], 6.4); bar(p, look, [62, -6], [194, -10], 5); scaffold(p, look, 176, 226, 30, 222, 4); stonePile(p, look, 40, 242); return; }
  for (const [x, d] of [[78, -12], [112, -4], [146, 4], [180, 12]]) bar(p, look, [x, 72], [x + d, 48], 5.4, '#8a5f35');
  p.within([[54, 50], [56, -14], [202, -18], [204, 46]], tone(look, '#c08f55'), 3.8, () => {
    for (let x = 64; x < 204; x += 13) p.line([[x, -20], [x, 54]], 1.8, ink ? INK : 'rgba(70,40,18,.65)');
    if (!ink) p.shape([[150, -24], [150, 60], [210, 60], [210, -24]], 'rgba(60,36,16,.28)', 0, INK, 0);
  }, 0.02);
  p.line([[48, 51], [210, 46]], 9.5, INK, 0); p.line([[50, 51], [208, 46]], 5, tone(look, '#8a5f35'), 0);
  for (const x of [82, 164]) p.shape([[x - 11, 30], [x - 11, 2], [x + 11, 1], [x + 11, 29]], INK, 1.6, INK, 0.1); // ampuma-aukot
  p.shape([[108, 34], [108, -2], [148, -3], [148, 33]], ink ? '#5a4029' : '#2f2117', 2.4, INK, 0.05);
  // Jousi aukossa
  p.line([[132, -2], [146, 6], [150, 16], [146, 26], [131, 34]], 8); p.line([[133, 0], [145, 7], [148, 16], [145, 25], [133, 32]], 4, tone(look, '#c79a62')); p.line([[132, -1], [126, 16], [131, 33]], 1.8, PAPER); p.line([[118, 16], [160, 15]], 4.4); p.line([[119, 16], [158, 15]], 2, PAPER); p.shape([[157, 9], [169, 15], [157, 21]], tone(look, '#dfe5e8'), 2.2, INK, 0);
  // Pyramidikatto
  p.within([[40, -14], [128, -72], [216, -19], [128, -8]], t.roof, 4, () => {
    for (const u of [0.2, 0.36, 0.5, 0.64, 0.8]) p.line([[128, -74], [40 + 176 * u, -8]], 1.8, t.lines);
    p.line([[84, -44], [128, -36], [172, -47]], 1.8, t.lines); p.line([[62, -29], [128, -21], [194, -33]], 1.8, t.lines);
    if (!ink) p.shape([[130, -80], [230, -14], [134, 0]], 'rgba(20,15,30,.22)', 0, INK, 0);
  }, 0.08);
  p.oval(128, -72, 5.5, 5.5, tone(look, '#eebf3f'), 2.6);
  pennon(p, st, 92, 82, 0.95); pennon(p, st, 164, 80, 0.95);
}

/** Tykkitornin piipun suu: siitä piirto laukaisee (laatikko 256 x 336, keskikohta 128, 230). */
export function drawCannonTower(c: Ctx, st: Style): void {
  if (st.faction === 'brute') { drawBruteCannonTower(c, st); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 760, INK, 1), t = teamTone(st);
  c.translate(0, 80);
  earth(p, look, 128, 204, 98, 40);
  if (!ink) shade(c, 132, 216, 92, 21, 0.34);
  const stone = tone(look, st.enemy ? '#b3a495' : STONE);
  shaft(p, st, 128, 214, 66, 84, 134, false);
  for (const y of [178, 122]) { p.line([[62 - (y - 122) * 0.1, y], [128, y + 9], [194 + (y - 122) * 0.1, y]], 11, INK, 0.6); p.line([[62 - (y - 122) * 0.1, y], [128, y + 9], [194 + (y - 122) * 0.1, y]], 6, tone(look, '#6c7176'), 0.6); for (const x of [78, 104, 152, 178]) p.oval(x, y + 6 - Math.abs(x - 128) * 0.06, 2.2, 2.2, look === 'ink' ? INK : '#c9d0d4', 0); }
  p.within([[108, 224], [108, 196], [128, 184], [148, 196], [148, 225]], ink ? '#5a4029' : '#4b2f1c', 3.2, () => { p.line([[104, 206], [152, 206]], 3, ink ? PAPER : '#8d9396'); }, 0.3);
  pennon(p, st, 128, 134, 1.15);
  // Leveä tasanne, takareunan sakarat, tykki ja etureunan sakarat
  p.shape([[50, 60], [60, 32], [128, 24], [196, 32], [206, 60], [128, 72]], tone(look, '#9c8f77'), 3.4, INK, 0.5);
  for (const x of [66, 98, 130, 162]) p.shape([[x, 40], [x, 18], [x + 22, 17], [x + 22, 39]], stone, 3, INK, 0);
  // Tykki: pyörälavetti ja rautapiippu yläoikealle
  bar(p, look, [104, 52], [146, 38], 9, TIMBER);
  p.save(1, 0, 0, () => {
    c.translate(124, 30); c.rotate(-0.24);
    p.within([[-40, -17], [36, -14], [66, -13], [66, 13], [36, 14], [-40, 17], [-50, 0]], ink ? '#8c7a62' : '#4a4d55', 4, () => { p.line([[-38, -9], [60, -7]], 5, ink ? PAPER : '#8a9099'); }, 0.2);
    for (const x of [-22, 18]) { p.line([[x, -17], [x, 17]], 9); p.line([[x, -16], [x, 16]], 4.4, tone(look, '#d9a93c')); }
    p.shape([[60, -18], [77, -17], [77, 17], [60, 18]], ink ? '#8c7a62' : '#5d616a', 3.6, INK, 0.2); p.oval(77, 0, 5.4, 12, INK, 2);
    p.oval(-54, 0, 6.5, 6.5, tone(look, '#d9a93c'), 3);
  });
  p.oval(118, 50, 15, 15, tone(look, '#a3713f'), 4); p.oval(118, 50, 4.4, 4.4, tone(look, '#8d9396'), 2.4); for (const a of [0.3, 1.35, 2.4]) p.line([[118 - Math.cos(a) * 12, 50 - Math.sin(a) * 12], [118 + Math.cos(a) * 12, 50 + Math.sin(a) * 12]], 2.4);
  p.within([[44, 86], ...merlons(44, 212, 62, 5, 18), [212, 86], [128, 98]], stone, 3.8, () => { if (!ink) p.shape([[160, 30], [160, 110], [220, 110], [220, 30]], st.enemy ? '#8a7a6d' : DARK, 0, INK, 0); p.line([[40, 70], [216, 70]], 6, t.team, 0); }, 0);
  // Ammuspino ja ruutitynnyri juurella
  for (const [x, y] of [[40, 232], [56, 234], [48, 220]]) { p.oval(x, y, 9, 9, ink ? '#8c7a62' : '#4a4d55', 3); p.oval(x - 3, y - 3, 2.2, 1.8, '#dfe3e6'); }
  p.within([[196, 236], [193, 208], [220, 207], [218, 235]], tone(look, '#9a6b3d'), 3, () => { for (const y of [215, 228]) p.line([[190, y], [224, y]], 3, ink ? INK : '#5f666b'); }, 0.15); p.oval(206.5, 208, 13, 4.6, tone(look, '#6b4527'), 2.6);
  banner(p, st, 66, 32, 56, 0.9);
}

// ---- Muuri ---- (laatikko 104 x 144, ruutu 64 x 64 kohdassa 20, 72)

/** Naapurien bitit. */
export const N = 1, E = 2, S = 4, W = 8;
const TILE = 64, X0 = 18, X1 = 46, Y0 = 20, Y1 = 46; // muurin jalanjälki ruudun sisällä
const STRIDE = TILE / 3;

/** Yksi muuriruutu. low = keskeneräinen. Reunat jatkuvat saumatta naapuriruutuun. */
export function drawWall(c: Ctx, st: Style, mask: number, low: boolean): void {
  if (st.faction === 'brute') { drawBruteWall(c, st, mask, low); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 770 + mask, INK, 0.45), t = teamTone(st);
  const stone = tone(look, st.enemy ? '#b9aa9b' : '#d3c8b0'), front = tone(look, st.enemy ? '#93836f' : '#ab9f86'), top = tone(look, st.enemy ? '#c9bcae' : '#e3dac4');
  const H = low ? 17 : 42, w = 2.9;
  c.translate(20, 72);
  if (!ink) { // varjo maassa
    c.fillStyle = 'rgba(40,30,14,.22)';
    c.beginPath(); c.roundRect(mask & W ? 0 : X0 - 3, Y1 - 8, (mask & E ? TILE : X1 + 8) - (mask & W ? 0 : X0 - 3), 14, mask & W || mask & E ? 0 : 5); c.fill();
    if (mask & (N | S)) c.fillRect(X1 - 2, mask & N ? 0 : Y0, 9, (mask & S ? TILE : Y1) - (mask & N ? 0 : Y0));
  }
  const quad = (x0: number, y0: number, x1: number, y1: number, fill: string): void => { c.fillStyle = fill; c.fillRect(x0, y0, x1 - x0, y1 - y0); };
  const edge = (a: Pt, b: Pt, width = w): void => p.line([a, b], width, INK, 0);
  const joints = (x0: number, x1: number, y0: number, y1: number): void => { // kivisaumat etuseinässä
    const rows = low ? 2 : 4, h = (y1 - y0) / rows;
    for (let j = 1; j < rows; j++) c.fillStyle = 'rgba(70,52,34,.4)', ink ? edge([x0, y0 + j * h], [x1, y0 + j * h], 0.9) : c.fillRect(x0, y0 + j * h - 0.8, x1 - x0, 1.6);
    for (let j = 0; j < rows; j++) for (let x = (j % 2 ? 8 : 0); x < TILE; x += 16) if (x > x0 + 2 && x < x1 - 2) { if (ink) edge([x, y0 + j * h], [x, y0 + (j + 1) * h], 0.9); else c.fillRect(x - 0.8, y0 + j * h, 1.6, h); }
  };
  const block = (x: number, y: number, bw: number, bh: number, d: number): void => { // sakara: etupinta ja yläpinta
    p.shape([[x, y], [x, y - bh], [x + bw, y - bh], [x + bw, y]], stone, 2, INK, 0); p.shape([[x, y - bh], [x, y - bh - d], [x + bw, y - bh - d], [x + bw, y - bh]], top, 2, INK, 0);
  };
  const hx0 = mask & W ? 0 : X0, hx1 = mask & E ? TILE : X1, vy0 = mask & N ? 0 : Y0, vy1 = mask & S ? TILE : Y1;
  const over = (v: number, lo: boolean, hi: boolean): number => v + (hi ? 0.7 : 0) - (lo ? 0.7 : 0);

  // Takareunan sakarat vaakasuoralle osalle
  const mer = (x: number): boolean => x >= hx0 - 0.1 && x + 11 <= hx1 + 0.1;
  if (!low) for (let i = 0; i < 3; i++) { const x = i * STRIDE + 5; if (mer(x) && !(mask & N && x > X0 - 9 && x < X1)) p.shape([[x, Y0 - H + 1], [x, Y0 - H - 8], [x + 11, Y0 - H - 8], [x + 11, Y0 - H + 1]], front, 2, INK, 0); }
  // Yläpinnat
  quad(over(X0, false, false), over(vy0 - H, !!(mask & N), false), X1, over(vy1 - H, false, !!(mask & S)), top);
  quad(over(hx0, !!(mask & W), false), Y0 - H, over(hx1, false, !!(mask & E)), Y1 - H, top);
  // Etupinnat
  if (mask & S) { quad(X0, Y1 - H, X1, TILE - H, top); quad(X0, TILE - H, X1, TILE, front); joints(X0, X1, TILE - H, TILE); edge([X0, TILE - H], [X0, TILE]); edge([X1, TILE - H], [X1, TILE]); }
  const faces: [number, number][] = mask & S ? [[hx0, X0], [X1, hx1]] : [[hx0, hx1]];
  for (const [a, b] of faces) {
    if (b - a < 1) continue;
    quad(over(a, a === 0, false), Y1 - H, over(b, false, b === TILE), Y1, front);
    joints(a, b, Y1 - H, Y1);
    if (!ink) { c.fillStyle = 'rgba(60,40,20,.22)'; c.fillRect(a, Y1 - 7, b - a, 7); }
    edge([a, Y1], [b, Y1]); edge([a, Y1 - H], [b, Y1 - H], 2.2);
  }
  // Ääriviivat
  if (!(mask & N)) edge([hx0, Y0 - H], [hx1, Y0 - H]); else { edge([hx0, Y0 - H], [X0, Y0 - H]); edge([X1, Y0 - H], [hx1, Y0 - H]); edge([X0, -H], [X0, Y0 - H]); edge([X1, -H], [X1, Y0 - H]); }
  if (!(mask & W)) { edge([X0, Y0 - H], [X0, Y1 - H]); edge([X0, Y1 - H], [X0, mask & S ? TILE - H : Y1]); } else if (mask & S) edge([X0, Y1 - H], [X0, TILE - H]);
  if (!(mask & E)) { edge([X1, Y0 - H], [X1, Y1 - H]); edge([X1, Y1 - H], [X1, mask & S ? TILE - H : Y1]); } else if (mask & S) edge([X1, Y1 - H], [X1, TILE - H]);
  if (low) { // irtokiviä ja puolivalmis reuna
    for (const [x, y] of [[mask & W ? 6 : 20, Y0 - H + 6], [30, Y0 - H + 12], [mask & E ? 50 : 34, Y0 - H + 3]]) p.shape([[x, y + 7], [x, y - 5], [x + 13, y - 6], [x + 13, y + 7]], stone, 2.2, INK, 0.1);
    return;
  }
  // Pystysuoran osan sakarat reunoilla
  const column = (y0: number, y1: number): void => { for (let i = 0; i < 3; i++) { const y = i * STRIDE + 12; if (y >= y0 && y <= y1) for (const x of [X0 - 2, X1 - 6]) block(x, y - H + 2, 8, 7, 5); } };
  if (mask & N) column(0, Y0);
  if (mask & S) column(Y1 - 6, TILE);
  const straight = mask === (N | S) || mask === (E | W);
  // Etureunan sakarat
  for (let i = 0; i < 3; i++) { const x = i * STRIDE + 5; if (mer(x) && (straight || x + 11 <= X0 || x >= X1) && mask !== (N | S)) block(x, Y1 - H + 1, 11, 8, 4); }
  if (mask === (E | W)) { // viiri etuseinässä
    p.shape([[25, Y1 - H + 5], [39, Y1 - H + 5], [39, Y1 - 9], [32, Y1 - 15], [25, Y1 - 9]], t.team, 2.2, INK, 0.03);
  } else if (mask === (N | S)) { // vaate kulkutasanteen yli
    column(Y0, Y1 - 6);
    p.shape([[X0 + 5, 18 - H], [X1 - 5, 18 - H], [X1 - 5, 33 - H], [X0 + 5, 33 - H]], t.team, 2, INK, 0.03);
  } else { // kulma, pää, risteys: pieni torni, jossa on joukkueen värinen katto
    const a = 12, b = 52, y = 50, h = H + 9;
    quad(a, y - h, b, y, stone); quad(b - 12, y - h, b, y, front); joints(a, b, y - h, y);
    p.shape([[a, y], [a, y - h], [b, y - h], [b, y]], null, 3, INK, 0);
    p.shape([[a - 4, y - h + 4], [a - 4, y - h - 6], [b + 4, y - h - 6], [b + 4, y - h + 4]], top, 2.8, INK, 0);
    p.within([[a - 5, y - h - 5], [32, y - h - 34], [b + 5, y - h - 5], [32, y - h + 1]], t.roof, 2.9, () => { if (!ink) p.shape([[32, y - h - 40], [b + 12, y - h], [33, y - h + 4]], 'rgba(20,15,30,.24)', 0, INK, 0); else p.hatch([36, y - h - 26], [b, y - h - 6], [-2, 8], 4, 1.3); }, 0.05);
    p.oval(32, y - h - 35, 3, 3, tone(look, '#eebf3f'), 1.8);
    p.shape([[29, y - h * 0.42], [29, y - h * 0.42 - 13], [35, y - h * 0.42 - 13], [35, y - h * 0.42]], INK, 1, INK, 0.2);
  }
}

/** Portti. upright = muuri kulkee pohjoisesta etelään, joten kuljetaan lännestä itään. Sama laatikko kuin muurilla. */
export function drawGate(c: Ctx, st: Style, upright: boolean, low: boolean): void {
  if (st.faction === 'brute') { drawBruteGate(c, st, upright, low); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 790, INK, 0.45), t = teamTone(st);
  const stone = tone(look, st.enemy ? '#b9aa9b' : '#d3c8b0'), front = tone(look, st.enemy ? '#93836f' : '#ab9f86'), top = tone(look, st.enemy ? '#c9bcae' : '#e3dac4');
  const door = ink ? '#d9c08c' : '#a3713f', iron = ink ? INK : '#5f666b', road = ink ? 'rgba(206,182,128,.75)' : '#c2a06a';
  c.translate(20, 72);
  const pillar = (x: number, y: number, w: number, d: number, h: number): void => { // (x, y) = etureunan vasen kulma maassa
    if (!ink) { c.fillStyle = 'rgba(40,30,14,.25)'; c.fillRect(x + 3, y - 5, w + 4, 9); }
    p.shape([[x, y], [x, y - h], [x + w, y - h], [x + w, y]], front, 2.9, INK, 0);
    for (let j = 1; j < h / 11; j++) p.line([[x + 1, y - j * 11], [x + w - 1, y - j * 11]], 1.1, ink ? INK : 'rgba(70,52,34,.45)');
    p.shape([[x - 2, y - h], [x - 2, y - h - d], [x + w + 2, y - h - d], [x + w + 2, y - h]], top, 2.9, INK, 0);
    for (const q of [x - 2, x + w - 6]) p.shape([[q, y - h + 2], [q, y - h - 7], [q + 8, y - h - 7], [q + 8, y - h + 2]], stone, 2.2, INK, 0);
  };
  if (!upright) {
    c.fillStyle = road; c.beginPath(); c.roundRect(12, -2, 40, 68, 6); c.fill(); // tie portin läpi
    const h = low ? 30 : 56;
    if (!low) {
      p.shape([[8, 50], [8, -8], [56, -8], [56, 50]], stone, 2.9, INK, 0);
      p.within([[14, 50], [14, 18], [20, 7], [32, 2], [44, 7], [50, 18], [50, 50]], door, 2.9, () => {
        for (const x of [20, 26, 38, 44]) p.line([[x, 0], [x, 52]], 1.4, ink ? INK : 'rgba(60,34,14,.75)', 0); p.line([[32, 0], [32, 52]], 3, INK, 0);
        for (const y of [20, 38]) p.line([[12, y], [52, y]], 3.6, iron, 0);
      }, 0.3);
      for (const x of [29, 35]) p.oval(x, 30, 2.2, 2.2, tone(look, '#eebf3f'), 1.4);
      p.shape([[4, -6], [4, -16], ...merlons(6, 58, -17, 4, 7), [60, -16], [60, -6]], top, 2.6, INK, 0);
    } else bar(p, look, [10, 24], [54, 23], 4.4, TIMBER);
    pillar(-4, 50, 17, 10, h); pillar(51, 50, 17, 10, h);
    if (!low) { p.shape([[22, -12], [42, -12], [42, 3], [32, 9], [22, 3]], t.team, 2.4, INK, 0.1); p.oval(32, -3, 3, 3, tone(look, '#eebf3f'), 1.3); for (const x of [4.5, 59.5]) flag(p, t.team, x, -14); }
    return;
  }
  c.fillStyle = road; c.beginPath(); c.roundRect(-14, 14, 92, 34, 7); c.fill();
  const h = low ? 26 : 50;
  pillar(12, 18, 40, 16, h); // pohjoinen pylväs
  if (!low) { // auki olevat ovilehdet kulkutien suuntaan ja holvin varjo
    p.shape([[14, 46], [14, 6], [50, 6], [50, 46]], ink ? '#8c7a62' : '#4a3524', 2.6, INK, 0);
    for (const [a, b] of [[14, -9], [50, 73]]) p.within([[a, 14], [b, 8], [b, 42], [a, 47]], door, 2.9, () => { for (const y of [17, 35]) p.line([[a, y + 1], [b, y - 3]], 3.4, iron, 0); p.line([[(a + b) / 2, 0], [(a + b) / 2, 50]], 1.4, ink ? INK : 'rgba(60,34,14,.75)', 0); }, 0.02);
  }
  pillar(12, 64, 40, 12, h);
  if (!low) {
    quad(c, 15, -36, 34, 36, top); p.line([[15, -34], [15, 4]], 2.6, INK, 0); p.line([[49, -34], [49, 4]], 2.6, INK, 0); // tasanne yli
    p.shape([[20, -22], [44, -22], [44, -6], [20, -6]], t.team, 2.2, INK, 0.03);
    p.shape([[23, 24], [41, 24], [41, 44], [32, 51], [23, 44]], t.team, 2.4, INK, 0.1); p.oval(32, 34, 3.4, 3.4, tone(look, '#eebf3f'), 1.3);
    flag(p, t.team, 32, -40);
  } else bar(p, look, [32, 14], [32, 40], 4.4, TIMBER);
}
const quad = (c: Ctx, x: number, y: number, w: number, h: number, fill: string): void => { c.fillStyle = fill; c.fillRect(x, y, w, h); };
function flag(p: Pen, color: string, x: number, y: number): void {
  p.line([[x, y], [x, y - 22]], 2.6); p.shape([[x + 1, y - 22], [x + 15, y - 18], [x + 1, y - 12]], color, 2, INK, 0.1);
}
