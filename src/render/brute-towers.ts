// Bruten tornit, paalumuurit ja portit. Vain towers.ts käyttää näitä.
import { BONE, boulderPile, boulders, bruteScaffold, bruteSite, bruteStone, HIDE, HIDE_DARK, IRON, IRON_LIGHT, ironBand, LOG, LOG_DARK, LOG_END, logPile, raggedBanner, spikedMerlons } from './brute-structures';
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { bar, courses, earth, skull, stake, teamTone, tone, tusk, type Stage, type Style } from './structures';
import { E, N, S, W } from './towers';

/** Karkea lohkarekivitornin runko, joka levenee alas. */
export function bruteShaft(p: Pen, st: Style, x: number, y: number, half: number, base: number, h: number, rough: boolean): void {
  const { look } = st, ink = look === 'ink', { stone, dark } = bruteStone(st);
  const top: Pt[] = rough ? courses(p, x - half, x + half, y - h + 8, 5) : [[x - half, y - h], [x + half, y - h]];
  p.within([[x - base, y - 4], [x - half, y - h * 0.45], ...top, [x + half, y - h * 0.45], [x + base, y - 4], [x + base * 0.6, y + 9], [x, y + 13], [x - base * 0.6, y + 9]], stone, 3.8, () => {
    if (ink) p.hatch([x + half * 0.9, y - h + 12], [x + half * 0.9, y - 6], [-half * 0.5, 5], Math.round(h / 8), 1.8);
    else p.shape([[x + half * 0.22, y + 20], [x + half * 0.22, y - h - 10], [x + base + 9, y - h - 10], [x + base + 9, y + 20]], dark, 0, INK, 0);
    boulders(p, ink, x - half + 5, y - h + 14, x + half * 0.3, y, Math.round(h / 9));
  }, 0.22);
}

/** Yhden ruudun Brute-tontti. */
function brutePlot(p: Pen, look: Look, x0: number, y0: number, x1: number, y1: number): void {
  const w = x1 - x0, h = y1 - y0;
  earth(p, look, (x0 + x1) / 2, (y0 + y1) / 2 + 3, w * 0.52, h * 0.46);
  for (const [x, y] of [[0.36, 0.44], [0.62, 0.4], [0.48, 0.62]]) {
    const X = x0 + w * x, Y = y0 + h * y;
    p.shape([[X - 10, Y + 5], [X - 8, Y - 7], [X + 4, Y - 8], [X + 10, Y + 5]], tone(look, '#9e9282'), 2.6, INK, 0.35);
  }
  const pegs: Pt[] = [[x0 + 7, y0 + 16], [x1 - 7, y0 + 16], [x1 - 7, y1 - 10], [x0 + 7, y1 - 10]];
  for (let i = 0; i < 4; i++) { const a = pegs[i], b = pegs[(i + 1) % 4]; p.line([[a[0], a[1] - 12], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 8], [b[0], b[1] - 12]], 3); }
  for (const [x, y] of pegs) stake(p, look, x, y, x, y - 22);
}

// ---- Brute Vartiotorni (scoutTower) ---- (laatikko 128 x 288, keskikohta 64, 222)
export function drawBruteScoutTower(c: Ctx, st: Style, stage: Stage): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 745, INK, 0.85), done = stage === 'done';
  const { stone } = bruteStone(st), t = teamTone(st);
  c.translate(0, 72);
  if (look === 'colour') shade(c, 66, 178, 48, 13, 0.32);
  if (stage === 'site') { brutePlot(p, look, 22, 108, 106, 192); return; }
  earth(p, look, 64, 172, 48, 22);
  // Karkea lohkareperusta ja vinot paalut
  p.shape([[20, 184], [26, 166], [102, 164], [108, 182], [64, 192]], stone, 3.2, INK, 0.25);
  const top = stage === 'frame' ? 90 : 18;
  for (const [a, b] of [[40, 48], [88, 80]]) bar(p, look, [a + 4, 160], [b, top - 6], 5.6, LOG_DARK);
  for (let y = 166; y > top + 24; y -= 50) {
    const q = (Y: number): number => (172 - Y) * 0.06;
    bar(p, look, [32 + q(y), y], [96 - q(y - 46), y - 46], 3.6, LOG);
    bar(p, look, [96 - q(y), y], [32 + q(y - 46), y - 46], 3.6, LOG);
  }
  for (const [a, d] of [[28, 1], [100, -1]]) bar(p, look, [a, 180], [a + d * (178 - top) * 0.06, top], 7, LOG_DARK);
  if (stage === 'frame') { bruteScaffold(p, look, 18, 60, 100, 186, 2); logPile(p, look, 62, 196, 2); return; }

  // Köysitikkaat
  for (const d of [0, 14]) bar(p, look, [56 + d, 182], [57 + d, 26], 2.6, HIDE);
  for (let y = 174; y > 34; y -= 12) p.line([[57, y], [71, y]], 3.4);

  // Paalut ja nahkaverhoiltu tähystyslava
  if (done) { for (const [x, dx] of [[40, -2], [88, 2]]) bar(p, look, [x, 10], [x + dx, -36], 4.6, LOG_DARK); }
  for (let x = 22; x <= 106; x += 12) stake(p, look, x, 24, x, -10 - (x % 24 ? 0 : 4));
  p.within([[18, 26], [20, 0], [108, -3], [110, 23]], tone(look, HIDE), 3.6, () => {
    for (let x = 30; x < 108; x += 14) p.line([[x, -4], [x, 26]], 1.8, ink ? INK : HIDE_DARK);
  }, 0.08);
  ironBand(p, look, [16, 24], [112, 20], 4.8);
  if (!done) { logPile(p, look, 64, 194, 2); return; }

  // Teräspiikit juurella
  for (const [x, dx] of [[20, -10], [108, 10]]) stake(p, look, x, 188, x + dx, 152);
  // Luukaukoputki ja savuava rautahiilikori
  p.shape([[70, -12], [100, -24], [104, -15], [74, -3]], tone(look, BONE), 2.8, INK, 0.05); bar(p, look, [80, -8], [78, 2], 2.8, LOG_DARK);
  p.shape([[42, -8], [40, -20], [58, -20], [56, -8]], tone(look, IRON), 2.6, INK, 0.06);
  if (!ink) p.shape([[43, -20], [49, -32], [55, -20]], '#ff9b2e', 0, INK, 0.4);
  // Sarvinen nahkatelttakatto (erottuu heti Noblen siististä pyramidikatosta)
  p.within([[14, -26], [38, -46], [64, -64], [90, -46], [114, -30], [92, -24], [64, -30], [36, -22]], t.roof, 3.8, () => {
    p.shape([[44, -44], [64, -66], [84, -44], [78, -24], [50, -24]], tone(look, HIDE), 2.4, INK, 0.08);
    if (!ink) p.shape([[66, -70], [120, -24], [70, -20]], 'rgba(20,12,10,.26)', 0, INK, 0);
  }, 0.14);
  tusk(p, look, 58, -60, -1, 0.72); tusk(p, look, 70, -60, 1, 0.72);
  // Repaleinen joukkueen vaate + pikkukallo
  p.shape([[52, 4], [76, 4], [75, 32], [68, 24], [62, 34], [54, 26]], t.team, 2.4, INK, 0.1);
  skull(p, look, 64, 12, 0.65);
}

// ---- Brute Jousitorni (archerTower) ---- (laatikko 256 x 336, keskikohta 128, 230)
export function drawBruteArcherTower(c: Ctx, st: Style, stage: Stage): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 755, INK, 1), done = stage === 'done', t = teamTone(st);
  c.translate(0, 80);
  if (stage === 'site') { bruteSite(p, look, 36, 62, 220, 238); return; }
  earth(p, look, 128, 204, 96, 38);
  if (!ink) shade(c, 132, 216, 90, 20, 0.34);
  const low = stage === 'frame';
  if (low) bruteScaffold(p, look, 50, 206, 78, 222, 3);
  bruteShaft(p, st, 128, 214, 56, 80, low ? 78 : 172, low);
  if (low) { logPile(p, look, 166, 244, 2); boulderPile(p, look, 34, 242); return; }

  ironBand(p, look, [64, 162], [192, 162], 5.5);
  ironBand(p, look, [70, 108], [186, 108], 5.5);
  p.within([[104, 222], [106, 184], [128, 166], [150, 184], [152, 223]], ink ? '#5a4029' : '#4a2c16', 3.4, () => {
    for (const x of [116, 128, 140]) p.line([[x, 166], [x, 226]], 2, ink ? PAPER : '#7c512c');
    ironBand(p, look, [105, 198], [151, 198], 3.8);
  }, 0.25);

  if (!done) {
    for (const x of [66, 108, 150, 190]) bar(p, look, [x, 44], [x, -10], 5.6, LOG);
    bar(p, look, [56, 44], [200, 40], 7, LOG_DARK); bar(p, look, [60, -8], [196, -12], 5.6, LOG_DARK);
    bruteScaffold(p, look, 176, 228, 30, 222, 4); boulderPile(p, look, 38, 242);
    return;
  }

  // Jykevät hirsituet ja paalu-ampumakori ulokkeena
  for (const [x, d] of [[78, -14], [112, -5], [146, 5], [180, 14]]) bar(p, look, [x, 74], [x + d, 48], 6, LOG_DARK);
  for (const x of [52, 66, 190, 204]) stake(p, look, x, 48, x + (x < 128 ? -6 : 6), -26);
  p.within([[52, 52], [54, -14], [202, -18], [206, 48]], tone(look, LOG), 3.8, () => {
    for (let y = -4; y < 44; y += 14) p.line([[50, y], [208, y - 3]], 2.2, ink ? INK : LOG_DARK);
    if (!ink) p.shape([[152, -24], [152, 60], [212, 60], [212, -24]], 'rgba(40,22,10,.32)', 0, INK, 0);
  }, 0.06);
  ironBand(p, look, [48, 50], [210, 46], 6);

  // Ampuma-aukot ja paksu sarvijousi keskellä (vastaa MUZZLE.archerTower)
  for (const x of [82, 166]) p.shape([[x - 11, 30], [x - 11, 2], [x + 11, 1], [x + 11, 29]], INK, 1.8, INK, 0.08);
  p.shape([[108, 34], [108, -2], [148, -3], [148, 33]], ink ? '#5a4029' : '#281a12', 2.4, INK, 0.05);
  // Paksu sarvijousi (Brute!)
  p.line([[130, -2], [147, 5], [152, 16], [147, 27], [130, 34]], 10); p.line([[131, 0], [145, 6], [150, 16], [145, 26], [131, 32]], 5.5, tone(look, BONE));
  p.line([[130, -1], [124, 16], [130, 33]], 2, PAPER);
  p.line([[116, 16], [160, 15]], 5); p.shape([[156, 8], [171, 15], [156, 22]], tone(look, IRON_LIGHT), 2.4, INK, 0);

  // Kaareva, piikikäs nahka- ja puukatto joukkueen raidoilla + sarvet
  p.within([[34, -12], [68, -46], [128, -74], [188, -46], [222, -16], [180, -10], [128, -18], [76, -8]], t.roof, 4, () => {
    p.shape([[96, -56], [128, -76], [160, -56], [174, -8], [82, -8]], tone(look, HIDE), 2.8, INK, 0.08);
    for (let j = 1; j < 4; j++) p.line([[50 + j * 10, -14 - j * 13], [206 - j * 10, -18 - j * 13]], 2, t.lines);
    if (!ink) p.shape([[130, -80], [230, -12], [134, 0]], 'rgba(20,12,10,.26)', 0, INK, 0);
  }, 0.14);
  tusk(p, look, 118, -68, -1, 1.05); tusk(p, look, 138, -68, 1, 1.05);
  skull(p, look, 128, 92, 1.2);
  for (const [x, dx] of [[50, -12], [68, -8], [188, 8], [206, 12]]) stake(p, look, x, 232, x + dx, 194);
  raggedBanner(p, st, 64, -14, 48, 0.8);
}

// ---- Brute Tykkitorni (cannonTower): Rautamörssäribastioni ---- (laatikko 256 x 336, keskikohta 128, 230)
export function drawBruteCannonTower(c: Ctx, st: Style): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 765, INK, 1.05), t = teamTone(st);
  const { stone, dark } = bruteStone(st);
  c.translate(0, 80);
  earth(p, look, 128, 204, 100, 40);
  if (!ink) shade(c, 132, 216, 94, 21, 0.36);

  bruteShaft(p, st, 128, 214, 68, 88, 134, false);
  // Piikkiset rautapannat rungon ympärillä
  for (const y of [178, 122]) {
    const dx = (y - 122) * 0.12;
    p.line([[58 - dx, y], [128, y + 10], [198 + dx, y]], 12, INK, 0.5);
    p.line([[58 - dx, y], [128, y + 10], [198 + dx, y]], 7, tone(look, IRON), 0.5);
    for (const [sx, sd] of [[56 - dx, -1], [200 + dx, 1]] as const) p.shape([[sx, y - 5], [sx + sd * 14, y], [sx, y + 6]], tone(look, IRON_LIGHT), 2.4, INK, 0);
  }
  p.within([[106, 224], [108, 194], [128, 180], [148, 194], [150, 225]], ink ? '#5a4029' : '#3a2214', 3.4, () => {
    ironBand(p, look, [107, 206], [149, 206], 4);
  }, 0.25);
  // Repaleinen sotalippu ja kallo tornin seinässä
  p.shape([[114, 128], [142, 128], [140, 174], [132, 162], [124, 176], [116, 164]], t.team, 2.8, INK, 0.1);
  skull(p, look, 128, 146, 0.95);

  // Tasanne ja takareunan piikkisakarat
  p.shape([[48, 60], [58, 32], [128, 24], [198, 32], [208, 60], [128, 74]], tone(look, '#7e7365'), 3.6, INK, 0.4);
  p.shape([[60, 40], ...spikedMerlons(60, 196, 24, 4, 14), [196, 40]], tone(look, IRON), 3, INK, 0.06);

  // Valtava lyhyt ja paksu hirviömörssäri (sama suun suunta oikealle yläviistoon kuin Noblella)
  bar(p, look, [98, 54], [148, 40], 11, LOG_DARK);
  p.save(1, 0, 0, () => {
    c.translate(124, 30); c.rotate(-0.24);
    // Paksu rautapiippu piikeillä ja teräsvanteilla
    p.within([[-42, -21], [34, -18], [66, -18], [66, 18], [34, 18], [-42, 21], [-52, 0]], ink ? '#8c7a62' : '#3e4249', 4.2, () => {
      p.line([[-38, -11], [60, -9]], 5.5, ink ? PAPER : IRON_LIGHT);
    }, 0.18);
    for (const x of [-24, 14]) { p.line([[x, -21], [x, 21]], 10); p.line([[x, -20], [x, 20]], 5, tone(look, IRON_LIGHT)); }
    // Hampaikas/levenevä mörssärin suu
    p.shape([[58, -23], [78, -22], [78, 22], [58, 23]], tone(look, IRON), 3.8, INK, 0.12);
    p.oval(78, 0, 6.5, 15, INK, 2.2);
    p.oval(-56, 0, 8, 8, tone(look, IRON_LIGHT), 3.2);
  });
  // Umpinainen niitattu puupyörä lavetissa
  p.oval(116, 52, 16, 16, tone(look, LOG), 4.2); p.oval(116, 52, 5.5, 5.5, tone(look, IRON_LIGHT), 2.6);
  p.line([[102, 50], [130, 54]], 2.2, INK);

  // Etureunan terävät rauta- ja kivisakarat + torahampaat
  p.within([[42, 88], ...spikedMerlons(42, 214, 62, 5, 22), [214, 88], [128, 100]], stone, 3.8, () => {
    if (!ink) p.shape([[160, 30], [160, 110], [220, 110], [220, 30]], dark, 0, INK, 0);
    p.line([[40, 72], [216, 72]], 7, t.team, 0);
  }, 0.08);
  tusk(p, look, 48, 80, -1, 1.1); tusk(p, look, 208, 80, 1, 1.1);

  // Piikkipommipino ja kalloruutitynnyri juurella
  for (const [x, y] of [[38, 232], [56, 234], [47, 218]]) {
    p.oval(x, y, 9.5, 9.5, ink ? '#8c7a62' : '#3d4047', 3);
    p.shape([[x - 3, y - 8], [x, y - 14], [x + 3, y - 8]], tone(look, IRON_LIGHT), 1.6, INK, 0);
  }
  p.within([[194, 236], [192, 208], [222, 207], [220, 235]], tone(look, LOG_DARK), 3.2, () => {
    for (const y of [215, 228]) ironBand(p, look, [191, y], [223, y], 3.4);
  }, 0.12);
  p.oval(207, 208, 14, 4.8, tone(look, '#4a2c16'), 2.6);
  raggedBanner(p, st, 64, 34, 58, 0.92);
}

// ---- Brute Muuri: Paalumuuri ja piikkibastioni ---- (laatikko 104 x 144, ruutu 64 x 64 kohdassa 20, 72)

const TILE = 64, X0 = 18, X1 = 46, Y0 = 20, Y1 = 46;

/** Yksi Bruten paalumuuriruutu. Reunat liittyvät saumatta viereisiin ruutuihin ja torneihin. */
export function drawBruteWall(c: Ctx, st: Style, mask: number, low: boolean): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 870 + mask, INK, 0.5), t = teamTone(st);
  const { stone, dark } = bruteStone(st);
  const log = tone(look, st.enemy ? '#744b2a' : LOG), logDark = tone(look, st.enemy ? '#54341c' : LOG_DARK);
  const iron = tone(look, IRON), topLog = tone(look, LOG_END);
  const H = low ? 18 : 42, w = 2.9;
  c.translate(20, 72);

  if (!ink) {
    c.fillStyle = 'rgba(40,26,12,.26)';
    c.beginPath(); c.roundRect(mask & W ? 0 : X0 - 3, Y1 - 8, (mask & E ? TILE : X1 + 8) - (mask & W ? 0 : X0 - 3), 14, mask & W || mask & E ? 0 : 5); c.fill();
    if (mask & (N | S)) c.fillRect(X1 - 2, mask & N ? 0 : Y0, 9, (mask & S ? TILE : Y1) - (mask & N ? 0 : Y0));
  }

  const quad = (x0: number, y0: number, x1: number, y1: number, fill: string): void => { c.fillStyle = fill; c.fillRect(x0, y0, x1 - x0, y1 - y0); };
  const edge = (a: Pt, b: Pt, width = w): void => p.line([a, b], width, INK, 0);
  const hx0 = mask & W ? 0 : X0, hx1 = mask & E ? TILE : X1, vy0 = mask & N ? 0 : Y0, vy1 = mask & S ? TILE : Y1;
  const over = (v: number, lo: boolean, hi: boolean): number => v + (hi ? 0.7 : 0) - (lo ? 0.7 : 0);

  /** Pystysuorat teroitetut paalut etupinnassa. */
  const palisade = (a: number, b: number, yBase: number, h: number): void => {
    const step = 8, start = Math.floor(a / step) * step;
    // Tumma kiviperusta alaosassa
    const baseH = low ? 7 : 13;
    quad(over(a, a === 0, false), yBase - h, over(b, false, b === TILE), yBase, log);
    quad(over(a, a === 0, false), yBase - baseH, over(b, false, b === TILE), yBase, dark);
    for (let x = start; x < b - 1; x += step) {
      const x0 = Math.max(a, x), x1 = Math.min(b, x + step);
      if (x1 - x0 < 2) continue;
      if ((Math.round(x / step) & 1) === 1) quad(x0, yBase - h, x1, yBase - baseH, logDark);
      if (x > a + 1) { c.fillStyle = INK; c.fillRect(x - 0.8, yBase - h, 1.6, h - baseH); }
      // Teroitettu paalun kärki yläreunassa
      if (!low && x1 - x0 >= 5) {
        const xm = (x0 + x1) / 2, tip = yBase - h - 7 - ((Math.round(x / step) * 3) % 5);
        p.shape([[x0, yBase - h + 1], [xm, tip], [x1, yBase - h + 1]], (Math.round(x / step) & 1) ? logDark : log, 1.8, INK, 0);
      }
    }
    // Niitattu poikkirauta paalujen yli
    if (!low) {
      quad(over(a, a === 0, false), yBase - h * 0.56, over(b, false, b === TILE), yBase - h * 0.56 + 5, iron);
      edge([a, yBase - h * 0.56], [b, yBase - h * 0.56], 1.5);
      edge([a, yBase - h * 0.56 + 5], [b, yBase - h * 0.56 + 5], 1.5);
    }
    edge([a, yBase], [b, yBase]); edge([a, yBase - baseH], [b, yBase - baseH], 1.8);
  };

  // Takareunan paalunpäät vaakasuoralla osalla
  if (!low) {
    for (let x = Math.floor(hx0 / 8) * 8; x < hx1 - 2; x += 8) {
      const x0 = Math.max(hx0, x), x1 = Math.min(hx1, x + 8);
      if (x1 - x0 < 5 || (mask & N && x0 > X0 - 6 && x1 < X1 + 6)) continue;
      const tip = Y0 - H - 7 - ((Math.round(x / 8) * 5) % 4);
      p.shape([[x0, Y0 - H + 1], [(x0 + x1) / 2, tip], [x1, Y0 - H + 1]], logDark, 1.8, INK, 0);
    }
  }

  // Kulkutasanteet (karkeat lankut yläpinnassa)
  quad(over(X0, false, false), over(vy0 - H, !!(mask & N), false), X1, over(vy1 - H, false, !!(mask & S)), topLog);
  quad(over(hx0, !!(mask & W), false), Y0 - H, over(hx1, false, !!(mask & E)), Y1 - H, topLog);
  // Lankkusaumat
  c.fillStyle = ink ? INK : 'rgba(59,40,24,.35)';
  for (let x = Math.ceil(hx0 / 10) * 10; x < hx1; x += 10) c.fillRect(x, Y0 - H, 1.4, Y1 - Y0);
  for (let y = Math.ceil(vy0 / 10) * 10; y < vy1; y += 10) c.fillRect(X0, y - H, X1 - X0, 1.4);

  // Etupinnat
  if (mask & S) {
    quad(X0, Y1 - H, X1, TILE - H, topLog);
    palisade(X0, X1, TILE, H);
    edge([X0, TILE - H], [X0, TILE]); edge([X1, TILE - H], [X1, TILE]);
  }
  const faces: [number, number][] = mask & S ? [[hx0, X0], [X1, hx1]] : [[hx0, hx1]];
  for (const [a, b] of faces) if (b - a >= 1) palisade(a, b, Y1, H);

  // Ääriviivat
  if (!(mask & N)) edge([hx0, Y0 - H], [hx1, Y0 - H]); else { edge([hx0, Y0 - H], [X0, Y0 - H]); edge([X1, Y0 - H], [hx1, Y0 - H]); edge([X0, -H], [X0, Y0 - H]); edge([X1, -H], [X1, Y0 - H]); }
  if (!(mask & W)) { edge([X0, Y0 - H], [X0, Y1 - H]); edge([X0, Y1 - H], [X0, mask & S ? TILE - H : Y1]); } else if (mask & S) edge([X0, Y1 - H], [X0, TILE - H]);
  if (!(mask & E)) { edge([X1, Y0 - H], [X1, Y1 - H]); edge([X1, Y1 - H], [X1, mask & S ? TILE - H : Y1]); } else if (mask & S) edge([X1, Y1 - H], [X1, TILE - H]);

  if (low) {
    // Puolivalmiit lohkareet ja lyhyet teroitetut paalut
    for (const [x, y] of [[mask & W ? 8 : 22, Y0 - H + 6], [34, Y0 - H + 10], [mask & E ? 52 : 38, Y0 - H + 4]]) {
      p.shape([[x - 4, y + 6], [x, y - 9], [x + 4, y + 6]], log, 2, INK, 0);
    }
    return;
  }

  // Pystysuoran osan sivupaalut
  const sideStakes = (y0: number, y1: number): void => {
    for (let y = Math.ceil(y0 / 12) * 12; y <= y1; y += 12) {
      for (const x of [X0 - 1, X1 - 6]) p.shape([[x, y - H + 2], [x + 3.5, y - H - 10], [x + 7, y - H + 2]], logDark, 1.8, INK, 0);
    }
  };
  if (mask & N) sideStakes(4, Y0 - 2);
  if (mask & S) sideStakes(Y1 - 4, TILE - 4);

  if (mask === (E | W)) {
    // Repaleinen joukkueen sotalippu etuseinällä
    p.shape([[23, Y1 - H + 5], [41, Y1 - H + 5], [40, Y1 - 8], [35, Y1 - 14], [30, Y1 - 7], [24, Y1 - 12]], t.team, 2.2, INK, 0.08);
  } else if (mask === (N | S)) {
    sideStakes(Y0, Y1 - 4);
    p.shape([[X0 + 5, 16 - H], [X1 - 5, 16 - H], [X1 - 5, 34 - H], [X0 + 5, 34 - H]], t.team, 2, INK, 0.08);
  } else {
    // Kulma, pää, risteys: Bruten rautapantainen paalubastioni ja piikkikruunu (ei Noblen kartiokattoa!)
    const a = 11, b = 53, y = 50, h = H + 10;
    quad(a, y - h, b, y, stone); quad(b - 13, y - h, b, y, dark);
    quad(a, y - h, b, y - 16, log); quad(b - 13, y - h, b, y - 16, logDark);
    for (let x = a + 8; x < b; x += 8) { c.fillStyle = INK; c.fillRect(x - 0.7, y - h, 1.4, h - 16); }
    p.shape([[a, y], [a, y - h], [b, y - h], [b, y]], null, 3, INK, 0.04);
    ironBand(p, look, [a - 1, y - h + 14], [b + 1, y - h + 14], 4.4);
    ironBand(p, look, [a - 1, y - 18], [b + 1, y - 18], 4);
    // Teräväkärkinen paalukruunu ja joukkueen nahkakatos
    p.shape([[a - 5, y - h + 3], ...spikedMerlons(a - 5, b + 5, y - h - 10, 4, 14), [b + 5, y - h + 3]], iron, 2.6, INK, 0.04);
    p.shape([[20, y - h + 4], [44, y - h + 4], [43, y - h + 26], [36, y - h + 19], [28, y - h + 27], [21, y - h + 20]], t.team, 2.4, INK, 0.1);
    tusk(p, look, 20, y - h - 8, -1, 0.65); tusk(p, look, 44, y - h - 8, 1, 0.65);
  }
}

// ---- Brute Portti: Piikkipylväsportti ---- (sama laatikko kuin muurilla)

export function drawBruteGate(c: Ctx, st: Style, upright: boolean, low: boolean): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 890, INK, 0.5), t = teamTone(st);
  const { stone, dark } = bruteStone(st);
  const log = tone(look, LOG), logDark = tone(look, LOG_DARK), iron = tone(look, IRON);
  const road = ink ? 'rgba(206,182,128,.75)' : '#b48f5a';
  c.translate(20, 72);

  const pillar = (x: number, y: number, pw: number, d: number, h: number): void => {
    if (!ink) { c.fillStyle = 'rgba(40,26,12,.26)'; c.fillRect(x + 3, y - 5, pw + 4, 9); }
    p.shape([[x, y], [x, y - h], [x + pw, y - h], [x + pw, y]], logDark, 2.9, INK, 0.04);
    p.shape([[x, y], [x, y - 14], [x + pw, y - 14], [x + pw, y]], dark, 2.4, INK, 0.04);
    ironBand(p, look, [x - 1, y - h * 0.55], [x + pw + 1, y - h * 0.55], 3.8);
    p.shape([[x - 2, y - h], [x - 2, y - h - d], [x + pw + 2, y - h - d], [x + pw + 2, y - h]], stone, 2.8, INK, 0.1);
    if (!low) for (const q of [x, x + pw - 7]) p.shape([[q, y - h - d + 2], [q + 3.5, y - h - d - 12], [q + 7, y - h - d + 2]], iron, 2, INK, 0);
  };

  const warFlag = (x: number, y: number): void => {
    p.line([[x, y], [x, y - 24]], 2.8);
    p.shape([[x + 1, y - 24], [x + 17, y - 21], [x + 12, y - 16], [x + 16, y - 11], [x + 1, y - 13]], t.team, 2, INK, 0.1);
  };

  if (!upright) {
    c.fillStyle = road; c.beginPath(); c.roundRect(12, -2, 40, 68, 6); c.fill();
    const h = low ? 28 : 54;
    if (!low) {
      p.shape([[8, 50], [8, -8], [56, -8], [56, 50]], stone, 2.9, INK, 0.08);
      // Raskaat rautavahvisteiset hirsiovet
      p.within([[13, 50], [14, 16], [32, 2], [50, 16], [51, 50]], log, 3, () => {
        for (const x of [21, 32, 43]) p.line([[x, 2], [x, 52]], x === 32 ? 3 : 1.6, INK, 0);
        ironBand(p, look, [13, 22], [51, 22], 3.8); ironBand(p, look, [13, 39], [51, 39], 3.8);
      }, 0.15);
      p.shape([[4, -6], [4, -14], ...spikedMerlons(4, 60, -14, 4, 11), [60, -14], [60, -6]], iron, 2.6, INK, 0.04);
    } else bar(p, look, [10, 24], [54, 23], 5, LOG);
    pillar(-4, 50, 17, 9, h); pillar(51, 50, 17, 9, h);
    if (!low) {
      p.shape([[20, -10], [44, -10], [43, 6], [32, 12], [21, 6]], t.team, 2.4, INK, 0.1);
      skull(p, look, 32, -1, 0.6);
      for (const x of [4.5, 59.5]) warFlag(x, -16);
    }
    return;
  }

  c.fillStyle = road; c.beginPath(); c.roundRect(-14, 14, 92, 34, 7); c.fill();
  const h = low ? 26 : 48;
  pillar(12, 18, 40, 14, h);
  if (!low) {
    p.shape([[14, 46], [14, 6], [50, 6], [50, 46]], ink ? '#8c7a62' : '#352216', 2.6, INK, 0);
    for (const [a, b] of [[14, -10], [50, 74]]) p.within([[a, 14], [b, 8], [b, 42], [a, 47]], log, 3, () => {
      for (const y of [18, 35]) ironBand(p, look, [a, y + 1], [b, y - 3], 3.4);
    }, 0.04);
  }
  pillar(12, 64, 40, 11, h);
  if (!low) {
    c.fillStyle = tone(look, LOG_END); c.fillRect(15, -36, 34, 36);
    p.line([[15, -34], [15, 4]], 2.6, INK, 0); p.line([[49, -34], [49, 4]], 2.6, INK, 0);
    p.shape([[19, -22], [45, -22], [44, -6], [20, -6]], t.team, 2.2, INK, 0.08);
    p.shape([[21, 22], [43, 22], [42, 44], [32, 52], [22, 44]], t.team, 2.4, INK, 0.1);
    skull(p, look, 32, 34, 0.62);
    warFlag(32, -40);
  } else bar(p, look, [32, 14], [32, 40], 5, LOG);
}
