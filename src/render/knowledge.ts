// Oppiaineiden torni: Noblella kivinen tähtitorni, jonka kuvusta työntyy kaukoputki, Brutella lohkaretorni, jonka huipulla on
// hirsinen kammio, nahkakatto ja hampaista tehty tähtikehä. Vain art.ts käyttää tätä. (laatikko 256 x 336, keskikohta 128, 230)
import { boulderPile, boulders, bruteScaffold, bruteSite, bruteStone, HIDE, HIDE_DARK, IRON, LOG, LOG_DARK, logPile, logWall, raggedBanner } from './brute-structures';
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, earth, plankPile, scaffold, site, skull, STONE, stonePile, teamTone, TIMBER, tone, tusk, type Stage, type Style } from './structures';
import { shaft } from './towers';

const GOLD = '#eebf3f', GLASS = '#8fdcff', GLOW = '#ffd870';

/** Pino kirjoja maassa, ylimpänä avattu kirja. */
function books(p: Pen, look: Look, x: number, y: number): void {
  for (const [i, color] of ['#a8402f', '#3f6f8f', '#6b8a3a'].entries()) {
    const dx = i % 2 ? 3 : -2, top = y - i * 9;
    p.shape([[x - 19 + dx, top], [x - 19 + dx, top - 8], [x + 17 + dx, top - 9], [x + 17 + dx, top - 1]], tone(look, color), 2.6, INK, 0.04);
    p.line([[x - 15 + dx, top - 2.5], [x + 15 + dx, top - 3.5]], 1.6, look === 'ink' ? INK : PAPER);
  }
  const o = y - 29;
  p.shape([[x, o], [x - 9, o - 5], [x - 22, o - 3], [x - 24, o - 12], [x - 10, o - 14], [x, o - 9], [x + 10, o - 15], [x + 23, o - 13], [x + 22, o - 4], [x + 9, o - 6]], look === 'ink' ? PAPER : '#f6ecd0', 2.6, INK, 0.2);
  p.line([[x, o], [x, o - 9]], 1.8); for (const d of [-1, 1]) p.line([[x + d * 6, o - 8], [x + d * 18, o - 8]], 1.4);
}
/** Pyöreäkaarinen ikkuna, jossa palaa valo. */
function lamp(p: Pen, look: Look, x: number, y: number, s = 1): void {
  p.shape([[x - 8 * s, y + 13 * s], [x - 8 * s, y - 4 * s], [x, y - 13 * s], [x + 8 * s, y - 4 * s], [x + 8 * s, y + 13 * s]], look === 'ink' ? INK : GLOW, 2.8, INK, 0.3);
  if (look !== 'ink') { p.line([[x, y - 11 * s], [x, y + 12 * s]], 1.6); p.line([[x - 7 * s, y + 2 * s], [x + 7 * s, y + 2 * s]], 1.6); }
}
/** Kaukoputki tyvestä a kärkeen b, kärki leveämpi. */
function telescope(p: Pen, look: Look, a: Pt, b: Pt, w: number, color: string): void {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
  const at = (u: number, side: number): Pt => [a[0] + (b[0] - a[0]) * u + nx * side, a[1] + (b[1] - a[1]) * u + ny * side];
  p.shape([at(0, w * 0.7), at(0.55, w * 0.8), at(0.55, -w * 0.8), at(0, -w * 0.7)], tone(look, color), 3, INK, 0);
  p.shape([at(0.5, w), at(1, w * 1.15), at(1, -w * 1.15), at(0.5, -w)], tone(look, color), 3, INK, 0);
  p.line([at(0.6, w), at(0.6, -w)], 3); p.line([at(1, w * 1.25), at(1, -w * 1.25)], 6); p.line([at(1, w), at(1, -w)], 2.6, look === 'ink' ? PAPER : GLASS);
}

function bruteKnowledge(c: Ctx, st: Style, stage: Stage): void {
  const { look } = st, ink = look === 'ink', p = new Pen(c, 763, INK, 1), done = stage === 'done', t = teamTone(st), { stone, dark } = bruteStone(st);
  c.translate(0, 80);
  if (stage === 'site') { bruteSite(p, look, 36, 62, 220, 238); return; }
  earth(p, look, 128, 204, 96, 38);
  if (!ink) shade(c, 132, 216, 90, 20, 0.32);
  c.translate(128, 226); c.scale(0.88, 0.88); c.translate(-128, -226); // huipun tähtikehä mahtuu laatikkoon
  const low = stage === 'frame', top = low ? 128 : 58;
  if (low) bruteScaffold(p, look, 48, 208, 84, 220, 3);
  // Lohkaretorni, joka kapenee ylös
  p.within([[56, 212], [66, 150], ...(low ? [[70, 134], [92, 122], [118, 136], [148, 120], [186, 132]] as Pt[] : [[78, top], [178, top - 4]] as Pt[]), [190, 150], [202, 208], [168, 226], [94, 227]], stone, 4, () => {
    if (ink) p.hatch([176, top + 8], [192, 214], [-26, 6], 14, 1.8); else p.shape([[150, top - 20], [154, 240], [220, 240], [214, top - 20]], dark, 0, INK, 0);
    boulders(p, ink, 62, top + 10, 196, 222, low ? 12 : 22);
  }, 0.12);
  if (low) { logPile(p, look, 172, 244, 3); boulderPile(p, look, 52, 244); return; }
  // Ovi ja riimukivi sen yllä
  p.within([[102, 226], [104, 182], [128, 166], [152, 182], [154, 226]], ink ? '#5a4029' : '#321f13', 3.6, () => {
    for (const x of [116, 128, 140]) p.line([[x, 164], [x, 228]], 2, ink ? PAPER : LOG_DARK);
  }, 0.16);
  // Hirsikammio ulokkeena
  if (!done) {
    for (const x of [66, 108, 150, 190]) bar(p, look, [x, 60], [x, 4], 6, LOG);
    bar(p, look, [56, 58], [202, 52], 7, LOG_DARK); bar(p, look, [60, 6], [198, 0], 6, LOG);
    bruteScaffold(p, look, 178, 228, 34, 222, 4); boulderPile(p, look, 46, 244); return;
  }
  for (const [x, d] of [[84, -14], [116, -4], [146, 4], [174, 14]]) bar(p, look, [x, 82], [x + d, 56], 6, LOG_DARK);
  p.within([[52, 60], [56, 2], [202, -3], [206, 55]], tone(look, LOG), 4, () => {
    logWall(p, look, 48, -6, 210, 64, 5, 'none');
    if (!ink) p.shape([[154, -10], [154, 70], [214, 70], [214, -10]], 'rgba(50,28,12,.26)', 0, INK, 0);
  }, 0.03);
  lamp(p, look, 88, 30, 1.15); lamp(p, look, 168, 27, 1.15);
  // Nahkakatto, jossa on joukkueen väriset kaistaleet
  p.within([[36, 12], [82, -36], [122, -66], [138, -66], [178, -38], [222, 6], [176, -2], [128, 12], [84, 2]], tone(look, HIDE), 4, () => {
    p.shape([[104, -80], [152, -80], [170, 20], [88, 20]], t.roof, 2.6, INK, 0.05);
    for (const [x, b] of [[92, 58], [166, 196]]) p.line([[126, -66], [x, -26], [b, 12]], 2.4, ink ? INK : HIDE_DARK);
    if (!ink) p.shape([[142, -80], [232, -20], [232, 20], [172, 20]], 'rgba(40,20,10,.24)', 0, INK, 0);
  }, 0.1);
  // Katon läpi työntyvä rautaputki ja hampaista tehty tähtikehä huipulla
  telescope(p, look, [168, -20], [226, -66], 9, IRON);
  bar(p, look, [130, -62], [130, -82], 5, LOG_DARK);
  const ring = (rx: number, ry: number, tilt: number): Pt[] => Array.from({ length: 19 }, (_, i): Pt => {
    const a = (i / 18) * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    return [130 + x * Math.cos(tilt) - y * Math.sin(tilt), -96 + x * Math.sin(tilt) + y * Math.cos(tilt)];
  });
  for (const r of [ring(22, 8, 0.5), ring(22, 8, -0.6)]) { p.line(r, 5.4); p.line(r, 2.4, ink ? PAPER : '#f3e8cb'); }
  p.oval(130, -96, 7.5, 7.5, ink ? PAPER : GLOW, 2.8);
  skull(p, look, 128, 150, 1.25);
  tusk(p, look, 98, 186, -1, 0.9); tusk(p, look, 158, 186, 1, 0.9);
  // Piha: kirjat ja kuuma pata
  books(p, look, 42, 236);
  p.shape([[186, 240], [182, 220], [190, 212], [226, 210], [234, 218], [230, 238], [208, 246]], tone(look, IRON), 3.2, INK, 0.5);
  p.oval(208, 213, 20, 6, ink ? PAPER : '#79c46a', 2.8); for (const [x, y, r] of [[200, 205, 4], [212, 199, 5], [206, 190, 3]]) p.oval(x, y, r, r, ink ? PAPER : '#a6e08f', 2);
  raggedBanner(p, st, 46, 150, 56, 0.8);
}

export function drawKnowledgeTower(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { bruteKnowledge(c, st, stage); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 762, INK, 0.95), done = stage === 'done', t = teamTone(st), gold = tone(look, GOLD);
  c.translate(0, 80); // keskikohta 128, 150
  if (stage === 'site') { site(p, look, 36, 62, 220, 238); return; }
  earth(p, look, 128, 204, 94, 38);
  if (!ink) shade(c, 132, 216, 88, 20, 0.32);
  const low = stage === 'frame';
  if (low) scaffold(p, look, 50, 206, 78, 222, 3);
  shaft(p, st, 128, 214, 50, 72, low ? 82 : 190, low);
  if (low) { plankPile(p, look, 168, 244, 3); stonePile(p, look, 36, 242); return; }
  // Ovi portaineen ja valaistut ikkunat kierteessä
  p.shape([[96, 232], [100, 222], [156, 222], [160, 232], [128, 240]], tone(look, STONE), 3, INK, 0.05);
  p.within([[108, 224], [108, 188], [116, 174], [128, 168], [140, 174], [148, 188], [148, 224]], ink ? '#5a4029' : '#5f3d22', 3.2, () => {
    for (const x of [118, 128, 138]) p.line([[x, 160], [x, 226]], 1.9, ink ? PAPER : '#8f683e');
  }, 0.3);
  p.line([[104, 190], [114, 172], [128, 164], [142, 172], [152, 190]], 4.4, gold);
  lamp(p, look, 106, 136); lamp(p, look, 130, 104); lamp(p, look, 152, 72);
  if (!done) {
    for (const x of [74, 110, 146, 182]) bar(p, look, [x, 30], [x, -10], 4.6, TIMBER);
    bar(p, look, [66, 30], [190, 26], 6); bar(p, look, [68, -10], [188, -13], 4.6, TIMBER);
    scaffold(p, look, 176, 226, 20, 222, 4); stonePile(p, look, 40, 242); return;
  }
  // Parveke ja kaide
  for (const [x, d] of [[84, -10], [114, -3], [142, 3], [172, 10]]) bar(p, look, [x, 54], [x + d, 34], 5, tone(look, '#b9ad97'));
  p.shape([[60, 38], [62, 24], [194, 21], [196, 35], [128, 44]], tone(look, STONE), 3.4, INK, 0.06);
  // Kuvun rumpu ja kupu: joukkueen väriset lohkot, kultainen tyvi
  p.within([[76, 26], [76, -2], [180, -4], [180, 24], [128, 30]], tone(look, '#efe6d2'), 3.6, () => {
    for (const x of [92, 116, 140, 164]) p.shape([[x - 7, 24], [x - 7, 8], [x, 2], [x + 7, 8], [x + 7, 24]], ink ? INK : '#4d7fa3', 2.2, INK, 0.2);
    if (!ink) p.shape([[152, -10], [152, 34], [186, 34], [186, -10]], 'rgba(60,40,24,.2)', 0, INK, 0);
  }, 0.04);
  const arc = (r: number, h: number): Pt[] => Array.from({ length: 13 }, (_, i): Pt => { const a = Math.PI - (i / 12) * Math.PI; return [128 + Math.cos(a) * r, -3 - Math.sin(a) * h]; });
  p.within([...arc(58, 62), [128, 4]], t.roof, 3.8, () => {
    for (const k of [-0.62, -0.2, 0.66]) p.line([[128, -66], [128 + k * 46, -40], [128 + k * 60, 4]], 2, t.lines);
    if (!ink) p.shape([[146, -70], [166, -30], [164, 10], [194, 10], [194, -70]], 'rgba(20,15,30,.22)', 0, INK, 0);
    // Avoin rako kaukoputkelle
    p.shape([[132, -70], [142, -70], [172, -20], [162, 4], [146, 4], [146, -24]], ink ? '#5a4029' : '#2c2a3a', 2.6, INK, 0.1);
  }, 0.02);
  p.line([[68, 0], [128, 6], [188, -2]], 8.4, INK); p.line([[69, 0], [128, 6], [187, -2]], 4, gold);
  telescope(p, look, [148, -24], [218, -74], 10, GOLD);
  p.line([[122, -64], [122, -82]], 3.4); p.oval(122, -86, 6, 6, gold, 2.6); // huipun pallo
  // Avoin kirja kilpenä oven yllä, kirjapino ja viiri
  books(p, look, 206, 238);
  banner(p, st, 44, 168, 66, 0.8);
}
