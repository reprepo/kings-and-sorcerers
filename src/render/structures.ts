// Koodilla piirretyt rakennukset, niiden työmaat ja kultakaivos. Vain art.ts käyttää näitä.
// Pajat ovat tiedostossa workshops.ts, tornit ja muurit tiedostossa towers.ts.
import type { Faction } from '../sim/types';
import { drawBruteBarracks, drawBruteCastle, drawBruteFarm, drawBruteFortress, drawBruteRallyFlag, drawBruteTownHall } from './brute-structures';
import { INK, PAPER, shade, type Look } from './drawings';
import { Pen, rand, type Ctx, type Pt } from './pen';
import { teamColor } from './tint';

/** Rakentamisen vaiheet: paaluin merkitty tontti, runko ja telineet, katto vielä kesken, valmis. */
export const STAGES = ['site', 'frame', 'almost', 'done'] as const;
export type Stage = (typeof STAGES)[number];

export const TIMBER = '#b98a54', PLANK = '#d0a468', STONE = '#cfc4ab', WALL = '#efe0bd', SIDE = '#d3bd92';
const EARTH = '#b7935f', TEAM = '#3465a8';

/** Kenen rakennus ja millä tyylillä. */
export interface Style {
  look: Look; enemy: boolean; faction: Faction;
  pose?: number;            // liikkuvien osien asento 0..1 (building-life.ts piirtää asennoista paikat rakennuksen päälle)
}
/** Liikkuvan osan oma kynä: osan asento ei saa muuttaa muun rakennuksen viivojen huojuntaa, tai paikka erottuisi ympäristöstään. */
export const partPen = (c: Ctx, seed: number): Pen => new Pen(c, seed, INK, 0.7);
/** Joukkueen väri, katon väri ja katon varjostusviivat. Kartalla vihollinen on punertavaa mustetta. */
export function teamTone({ look, enemy }: Style): { team: string; roof: string; lines: string } {
  const t = look === 'ink' ? (enemy ? { team: '#b0473a', roof: '#dfae93', lines: INK } : { team: '#5a7396', roof: '#c5c5b4', lines: INK })
    : enemy ? { team: '#b23a2c', roof: '#b23a2c', lines: 'rgba(64,14,10,.55)' } : { team: TEAM, roof: TEAM, lines: 'rgba(18,30,60,.55)' };
  // Muu kuin oletusväri (oma sininen, vihollinen punainen) tulee kuvan nimestä (tint.ts).
  return { team: teamColor(t.team), roof: teamColor(t.roof), lines: t.lines === INK ? INK : teamColor(t.lines) };
}

/** Musteella paperin väri, muuten annettu väri. */
export const tone = (look: Look, color: string): string => (look === 'ink' ? PAPER : color);

export function merlons(x0: number, x1: number, y: number, n: number, h: number): Pt[] {
  const pts: Pt[] = [], w = (x1 - x0) / (n * 2 - 1);
  for (let i = 0; i < n * 2 - 1; i++) {
    const yy = i % 2 ? y : y - h;
    pts.push([x0 + i * w, yy], [x0 + (i + 1) * w, yy]);
  }
  return pts;
}

/** Keskeneräisen muurin portaittainen yläreuna. */
export function courses(p: Pen, x0: number, x1: number, y: number, n: number): Pt[] {
  const pts: Pt[] = [], w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const yy = y - Math.floor(p.r() * 3) * 6;
    pts.push([x0 + i * w, yy], [x0 + (i + 1) * w, yy]);
  }
  return pts;
}

export function bar(p: Pen, look: Look, a: Pt, b: Pt, w: number, color = PLANK): void {
  p.line([a, b], w + 4.4, INK, 0); p.line([a, b], w, tone(look, color), 0);
}

/** Rakennusteline: pystypuut, kulkutasot, ristituet ja tikkaat. */
export function scaffold(p: Pen, look: Look, x0: number, x1: number, y0: number, y1: number, levels: number, ladder = true): void {
  const n = Math.max(1, Math.round((x1 - x0) / 46));
  bar(p, look, [x0, y1 - 4], [x0 + (x1 - x0) / n, y0 + (y1 - y0) / levels], 2.4, TIMBER);
  for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n; bar(p, look, [x, y1], [x, y0 - 10], 4.2, TIMBER); }
  for (let i = 0; i < levels; i++) { const y = y0 + ((y1 - y0) * i) / levels; bar(p, look, [x0 - 7, y + 1], [x1 + 7, y - 1], 5.6); }
  if (!ladder) return;
  const lx = x1 - 22, top = y0 + ((y1 - y0) * (levels - 1)) / levels - 8;
  for (const d of [0, 13]) bar(p, look, [lx + d + 4, y1], [lx + d, top], 2.2, '#e3c188');
  for (let y = y1 - 8; y > top + 4; y -= 10) p.line([[lx + 3, y], [lx + 15, y]], 3);
}

export function plankPile(p: Pen, look: Look, x: number, y: number, n = 3): void {
  for (let i = 0; i < n; i++) {
    const yy = y - i * 8, d = (i % 2) * 5;
    p.shape([[x + d, yy], [x + d + 2, yy - 8], [x + 50 + d, yy - 10], [x + 50 + d, yy - 2]], tone(look, i % 2 ? PLANK : '#c08f55'), 2.6, INK, 0.05);
  }
}
export function stonePile(p: Pen, look: Look, x: number, y: number): void {
  for (const [dx, dy] of [[0, 0], [17, 1], [33, 0], [8, -12], [25, -12]]) {
    p.shape([[x + dx - 8, y + dy], [x + dx - 8, y + dy - 12], [x + dx + 8, y + dy - 13], [x + dx + 9, y + dy]], tone(look, STONE), 2.6, INK, 0.2);
  }
}
export function earth(p: Pen, look: Look, x: number, y: number, rx: number, ry: number): void {
  const pts: Pt[] = [];
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, k = 0.92 + p.r() * 0.12; pts.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]); }
  p.shape(pts, look === 'ink' ? 'rgba(224,202,152,.8)' : EARTH, 0);
  if (look === 'colour') for (let i = 0; i < 22; i++) {
    const a = p.r() * 6.28, d = Math.sqrt(p.r()) * 0.8, X = x + Math.cos(a) * rx * d, Y = y + Math.sin(a) * ry * d;
    p.line([[X, Y], [X + 9 + p.r() * 12, Y + p.r() * 3 - 1.5]], 2.4 + p.r() * 3, p.r() < 0.5 ? 'rgba(128,94,54,.4)' : 'rgba(226,200,148,.5)');
  }
}

/** Tontti: paalut ja naru, perustuskivet ja tarvikkeet. x0..x1, y0..y1 = rakennuksen ruudut. */
export function site(p: Pen, look: Look, x0: number, y0: number, x1: number, y1: number): void {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0, big = w > 200;
  earth(p, look, cx, cy + 4, w * 0.56, h * 0.53);
  // Perustusten kaivanto ja ensimmäiset kivet
  const t = 0.2, trench: Pt[] = [[x0 + w * t, y0 + h * t], [x1 - w * t, y0 + h * t], [x1 - w * t, y1 - h * t], [x0 + w * t, y1 - h * t]];
  p.shape(trench, null, 15, look === 'ink' ? '#cbb384' : '#8d683d', 0);
  const block = (x: number, y: number): void => p.shape([[x - 11, y + 7], [x - 11, y - 7], [x + 11, y - 8], [x + 12, y + 7]], tone(look, STONE), 2.8, INK, 0.15);
  for (let i = 0; i < (big ? 4 : 3); i++) block(x0 + w * t + 4 + i * 25, y0 + h * t);
  for (let i = 1; i < (big ? 4 : 2); i++) block(x0 + w * t, y0 + h * t + i * 17);
  for (let i = 0; i < (big ? 2 : 1); i++) block(x1 - w * t - 6 - i * 25, y1 - h * t);
  plankPile(p, look, cx - (big ? 6 : 12), cy + h * 0.1, big ? 4 : 3);
  if (big) stonePile(p, look, x0 + w * 0.28, y1 - h * 0.28);
  // Lapio maassa
  p.line([[cx + w * 0.16, cy - h * 0.02], [cx + w * 0.2, cy - h * 0.24]], 6, INK); p.line([[cx + w * 0.16, cy - h * 0.02], [cx + w * 0.2, cy - h * 0.24]], 2.4, tone(look, TIMBER));
  // Paalut ja naru
  const pegs: Pt[] = [[x0 + 8, y0 + 12], [x1 - 8, y0 + 12], [x1 - 8, y1 - 6], [x0 + 8, y1 - 6]];
  for (let i = 0; i < 4; i++) {
    const a = pegs[i], b = pegs[(i + 1) % 4], m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 14 + (i % 2 ? 0 : 5)];
    p.line([[a[0], a[1] - 18], m, [b[0], b[1] - 18]], 3.6, INK); p.line([[a[0], a[1] - 18], m, [b[0], b[1] - 18]], 1.5, tone(look, '#f2e4bd'));
  }
  for (const [x, y] of pegs) {
    bar(p, look, [x, y], [x, y - 26], 4.4, TIMBER);
    p.shape([[x + 2, y - 27], [x + 19, y - 23], [x + 2, y - 16]], look === 'ink' ? '#c5c5b4' : teamColor(TEAM), 2.2, INK, 0.1);
  }
}

// ---- Päärakennus: 1. Town hall, 2. Fortress, 3. Castle ---- (laatikko 320 x 320, keskikohta 160, 200)

function stoneBricks(p: Pen, ink: boolean, x0: number, y0: number, x1: number, y1: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const x = x0 + p.r() * (x1 - x0 - 12), y = y0 + p.r() * (y1 - y0);
    p.line([[x, y], [x + 8 + p.r() * 5, y]], 1.6, ink ? INK : 'rgba(70,52,34,.55)');
  }
}

/** 1. taso: Town hall — kivijalka, ristikkoseinäinen raatihuone, jyrkkä harjakatto ja pieni kellotorni. */
export function drawTownHall(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { drawBruteTownHall(c, st, stage); return; }
  const { look, enemy } = st, ink = look === 'ink', low = stage === 'frame', done = stage === 'done';
  const p = new Pen(c, enemy ? 161 : 160, INK, 1.05);
  const stone = ink ? PAPER : enemy ? '#b8a898' : STONE, dark = ink ? PAPER : enemy ? '#8c7c6e' : '#a89a82';
  const { team, roof, lines } = teamTone(st);
  if (stage === 'site') { site(p, look, 48, 88, 272, 296); return; }
  earth(p, look, 160, 240, 140, 62);
  if (!ink) shade(c, 164, 264, 136, 26, 0.28);

  if (low) {
    // Kivijalka ja hirsirunko
    p.shape([[54, 264], [54, 232], [266, 232], [266, 264]], stone, 3.4, INK, 0);
    stoneBricks(p, ink, 62, 238, 258, 258, 8);
    for (const x of [60, 108, 160, 212, 260]) bar(p, look, [x, 236], [x, 164], 5.5, TIMBER);
    bar(p, look, [54, 164], [266, 164], 5.5); bar(p, look, [54, 200], [266, 200], 4.4);
    for (const x of [68, 114, 160, 206, 252]) { bar(p, look, [x, 164], [x, 108], 3.8, TIMBER); }
    bar(p, look, [82, 108], [238, 108], 5);
    scaffold(p, look, 118, 204, 120, 264, 2);
    plankPile(p, look, 206, 290, 3); stonePile(p, look, 66, 292);
    return;
  }

  // Sivusiivet ja päärunko: kivijalka + vaalea ristikkoseinä
  const body: Pt[] = [[56, 264], [56, 164], [264, 164], [264, 264]];
  p.within(body, tone(look, WALL), 3.6, () => {
    p.shape([[50, 228], [270, 228], [270, 270], [50, 270]], stone, 2.6, INK, 0);
    stoneBricks(p, ink, 62, 234, 256, 260, 10);
    if (!ink) p.shape([[206, 160], [268, 160], [268, 268], [206, 268]], 'rgba(90,65,40,.14)', 0, INK, 0);
    for (const x of [92, 126, 194, 228]) p.line([[x, 228], [x, 164]], 5, ink ? INK : '#7d5630', 0);
    p.line([[56, 198], [264, 198]], 4.4, ink ? INK : '#7d5630', 0);
    // Vinotuet
    p.line([[58, 226], [90, 198]], 3.6, ink ? INK : '#7d5630', 0);
    p.line([[262, 226], [230, 198]], 3.6, ink ? INK : '#7d5630', 0);
  }, 0.02);

  // Ikkunat
  for (const x of [74, 108, 212, 246]) {
    p.shape([[x - 7, 192], [x - 7, 174], [x + 7, 174], [x + 7, 192]], ink ? INK : '#364454', 2.2, INK, 0.05);
    if (!ink) p.line([[x, 174], [x, 192]], 1.4, '#e6c57a');
  }

  // Pääkatto
  const roofPts: Pt[] = [[40, 170], [92, 106], [228, 106], [280, 170]];
  if (done) {
    p.within(roofPts, roof, 3.8, () => {
      for (let j = 1; j < 5; j++) {
        const y = 106 + j * 13;
        p.line([[46, y], [274, y]], 1.8, lines);
        for (let i = 0; i < 12; i++) { const x = 58 + i * 18 + (j % 2) * 8; p.line([[x, y], [x + 3, y + 10]], 1.4, lines); }
      }
      if (!ink) p.shape([[204, 104], [284, 172], [242, 172], [186, 104]], 'rgba(20,15,30,.22)', 0, INK, 0);
    }, 0.02);
  } else {
    for (let i = 0; i < 6; i++) { const t = i / 5; bar(p, look, [92 + 136 * t, 106], [48 + 224 * t, 168], 4, TIMBER); }
    bar(p, look, [90, 106], [230, 106], 5);
    p.within([[40, 170], [92, 106], [156, 106], [150, 170]], roof, 3.4, () => {
      for (let j = 1; j < 5; j++) p.line([[44, 106 + j * 13], [156, 106 + j * 13]], 1.8, lines);
    }, 0.02);
  }

  // Keskipääty ja sisäänkäynti
  const gable: Pt[] = [[124, 266], [124, 166], [160, 122], [196, 166], [196, 266]];
  p.within(gable, tone(look, WALL), 3.6, () => {
    p.shape([[120, 228], [200, 228], [200, 270], [120, 270]], stone, 2.6, INK, 0);
    p.line([[124, 166], [196, 166]], 5, ink ? INK : '#7d5630', 0);
    p.line([[160, 124], [160, 166]], 4.4, ink ? INK : '#7d5630', 0);
  }, 0.02);
  bar(p, look, [160, 118], [116, 172], 5.5, '#7d5630');
  bar(p, look, [160, 118], [204, 172], 5.5, '#7d5630');

  // Keskitorni / kellotorni katolla
  p.within([[140, 122], [140, 74], [180, 74], [180, 122]], stone, 3.2, () => {
    if (!ink) p.shape([[166, 72], [182, 72], [182, 124], [166, 124]], dark, 0, INK, 0);
  }, 0.02);
  p.shape([[154, 104], [154, 86], [166, 86], [166, 104]], ink ? INK : '#3a2b1c', 2, INK, 0.1);
  if (done) {
    p.within([[134, 76], [160, 42], [186, 76]], roof, 3.4, () => {
      if (!ink) p.shape([[160, 42], [186, 76], [166, 76]], 'rgba(20,20,40,.26)', 0, INK, 0);
    }, 0.04);
    p.line([[160, 42], [160, 14]], 3);
    p.shape([[161, 15], [176, 18], [190, 14], [183, 24], [190, 32], [175, 31], [161, 29]], team, 2.5, INK, 0.35);
  } else {
    for (const d of [-18, 0, 18]) bar(p, look, [160 + d, 76], [160, 44], 2.8, TIMBER);
  }

  // Ovi ja kiviportaat
  p.within([[142, 266], [142, 232], [150, 219], [160, 215], [170, 219], [178, 232], [178, 266]], ink ? '#5a4029' : '#5b391e', 3, () => {
    if (done) {
      for (const x of [151, 160, 169]) p.line([[x, 216], [x, 266]], 1.8, ink ? PAPER : '#8c633a');
      p.line([[142, 242], [178, 242]], 2.4, ink ? PAPER : '#a5adb2');
    }
  }, 0.3);
  p.shape([[134, 272], [138, 264], [182, 264], [186, 272]], stone, 2.6, INK, 0);

  if (!done) { scaffold(p, look, 224, 286, 174, 268, 2); stonePile(p, look, 72, 290); return; }

  // Savupiippu oikealla
  p.shape([[206, 114], [206, 80], [222, 80], [222, 114]], stone, 2.8, INK, 0.04);
  p.shape([[202, 84], [202, 77], [226, 77], [226, 84]], dark, 2.4, INK, 0.04);

  pennon(p, st, 92, 198, 0.8); pennon(p, st, 228, 198, 0.8);
  p.oval(160, 148, 7.5, 7.5, gold(look), 2.4); p.oval(160, 148, 3.8, 3.8, team, 1.4);
}

/** 2. taso: Fortress — paksu kivimuuri, kaksi tukevaa kulmatornia ja vahva keskuskivitorni. */
export function drawFortress(c: Ctx, st: Style, _stage: Stage): void {
  if (st.faction === 'brute') { drawBruteFortress(c, st); return; }
  const { look, enemy } = st, ink = look === 'ink';
  const p = new Pen(c, enemy ? 166 : 165, INK, 1.1);
  const stone = ink ? PAPER : enemy ? '#b3a495' : STONE, dark = ink ? PAPER : enemy ? '#8a7a6d' : '#a3977d';
  const { team, roof } = teamTone(st);
  if (!ink) shade(c, 164, 268, 146, 30, 0.3);

  const flatTower = (x: number, y: number, w: number, h: number): void => {
    p.within([[x - w / 2, y], [x - w / 2, y - h], [x + w / 2, y - h], [x + w / 2, y]], stone, 3.6, () => {
      if (ink) p.hatch([x + w * 0.45, y - h + 8], [x + w * 0.45, y - 4], [-w * 0.25, 3], Math.round(h / 8), 1.7);
      else p.shape([[x + w * 0.14, y + 4], [x + w * 0.14, y - h - 10], [x + w, y - h - 10], [x + w, y + 4]], dark, 0, INK, 0);
    }, 0.02);
    stoneBricks(p, ink, x - w / 2 + 4, y - h + 16, x + w * 0.2, y - 8, Math.round(h / 15));
    p.shape([[x - w / 2 - 6, y - h + 4], ...merlons(x - w / 2 - 6, x + w / 2 + 6, y - h - 9, 4, 10), [x + w / 2 + 6, y - h + 4]], stone, 3.4, INK, 0);
    p.shape([[x - 3.5, y - h * 0.48], [x - 3.5, y - h * 0.48 - 16], [x + 3.5, y - h * 0.48 - 16], [x + 3.5, y - h * 0.48]], INK, 1, INK, 0.3);
  };

  // Takamuuri
  p.within([[76, 184], ...merlons(76, 244, 140, 7, 9), [244, 184]], stone, 3.6, () => {
    if (!ink) p.shape([[76, 186], [76, 166], [244, 166], [244, 186]], dark, 0, INK, 0);
  }, 0);
  stoneBricks(p, ink, 82, 148, 236, 178, 10);

  // Keskuskivilinna (leveä, matalampi kuin Castlen torni, harjakatto ja lippu)
  p.within([[114, 214], [114, 104], [206, 104], [206, 214]], stone, 3.8, () => {
    if (ink) p.hatch([202, 112], [202, 208], [-22, 3], 11, 1.7);
    else p.shape([[174, 100], [210, 100], [210, 218], [174, 218]], dark, 0, INK, 0);
  }, 0.02);
  stoneBricks(p, ink, 120, 114, 176, 202, 12);
  p.shape([[108, 108], ...merlons(108, 212, 96, 5, 10), [212, 108]], stone, 3.4, INK, 0);
  // Matala harjakatto keskitornin sisällä
  p.within([[118, 92], [160, 56], [202, 92]], roof, 3.4, () => {
    if (!ink) p.shape([[160, 56], [204, 94], [168, 94]], 'rgba(20,20,40,.26)', 0, INK, 0);
  }, 0.03);
  p.line([[160, 56], [160, 18]], 3.2);
  p.shape([[161, 19], [178, 22], [194, 18], [186, 29], [194, 39], [177, 38], [161, 35]], team, 2.8, INK, 0.4);
  for (const x of [138, 182]) p.shape([[x - 4, 152], [x - 4, 134], [x + 4, 134], [x + 4, 152]], INK, 1, INK, 0.3);

  // Etumuuri ja kaksi tukevaa etukulmatornia
  p.within([[60, 266], ...merlons(60, 260, 212, 8, 9), [260, 266]], stone, 3.6, () => {
    if (!ink) p.shape([[60, 268], [60, 248], [260, 248], [260, 268]], dark, 0, INK, 0);
  }, 0);
  stoneBricks(p, ink, 68, 222, 250, 260, 12);
  flatTower(56, 272, 54, 92);
  flatTower(264, 272, 54, 92);

  // Vahva porttitalo
  p.shape([[130, 270], [130, 198], ...merlons(128, 192, 198, 4, 9), [190, 198], [190, 270]], stone, 3.6, INK, 0);
  p.within([[142, 269], [142, 234], [150, 222], [160, 217], [170, 222], [178, 234], [178, 269]], ink ? '#5a4029' : '#4b2f1c', 3, () => {
    for (let i = 0; i < 4; i++) p.line([[147 + i * 8.5, 216], [147 + i * 8.5, 270]], 2, ink ? PAPER : '#85603a');
    p.line([[140, 242], [180, 242]], 2, ink ? PAPER : '#85603a');
  }, 0.3);

  for (const x of [96, 224]) pennon(p, st, x, 224, 0.9);
  p.oval(160, 126, 8, 8, gold(look), 2.6); p.oval(160, 126, 4.4, 4.4, team, 1.6);
}

/** 3. taso: Castle — suuri kuninkaallinen linna, neljä huipputornia, korkea päätorni ja ampuma-aukot. */
export function drawCastle(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { drawBruteCastle(c, st); return; }
  const { look, enemy } = st, ink = look === 'ink', low = stage === 'frame', done = stage === 'done';
  const p = new Pen(c, enemy ? 171 : 170, INK, 1.1);
  const stone = ink ? PAPER : enemy ? '#b3a495' : STONE, dark = ink ? PAPER : enemy ? '#8a7a6d' : '#a3977d';
  const { team, roof } = teamTone(st);
  if (stage === 'site') { site(p, look, 48, 88, 272, 296); return; }
  if (!done) earth(p, look, 160, 206, 142, 100);
  if (!ink) shade(c, 164, 268, 150, 34, 0.3);

  const bricks = (x0: number, y0: number, x1: number, y1: number, n: number): void => stoneBricks(p, ink, x0, y0, x1, y1, n);
  const tower = (x: number, y: number, w: number, full: number, cone: boolean): void => {
    const h = low ? full * 0.36 : full;
    const top: Pt[] = low ? courses(p, x - w / 2, x + w / 2, y - h + 8, 4) : [[x - w / 2, y - h], [x + w / 2, y - h]];
    p.within([[x - w / 2, y], ...top, [x + w / 2, y]], stone, 3.6, () => {
      if (ink) p.hatch([x + w * 0.46, y - h + 8], [x + w * 0.46, y - 4], [-w * 0.26, 3], Math.round(h / 8), 1.7);
      else p.shape([[x + w * 0.14, y + 4], [x + w * 0.14, y - h - 12], [x + w, y - h - 12], [x + w, y + 4]], dark, 0, INK, 0);
    }, 0.02);
    bricks(x - w / 2 + 4, y - h + (low ? 10 : 20), x + w * 0.2, y - 8, Math.round(h / 16));
    if (low) return;
    p.shape([[x - w / 2 - 5, y - h + 4], ...merlons(x - w / 2 - 5, x + w / 2 + 5, y - h - 8, 4, 9), [x + w / 2 + 5, y - h + 4]],
      stone, 3.4, INK, 0);
    p.shape([[x - 3.5, y - h * 0.46], [x - 3.5, y - h * 0.46 - 15], [x + 3.5, y - h * 0.46 - 15], [x + 3.5, y - h * 0.46]], INK, 1, INK, 0.3);
    if (!cone) return;
    const t = y - h - 16;
    if (!done) { // paljas kattotuoli
      for (const d of [-w / 2, 0, w / 2]) bar(p, look, [x + d, t + 6], [x, t - w * 0.92], 3, TIMBER);
      return;
    }
    p.within([[x - w / 2 - 3, t + 4], [x, t - w * 1.12], [x + w / 2 + 3, t + 4]], roof, 3.6, () => {
      if (ink) p.hatch([x + 3, t - w * 0.8], [x + w * 0.46, t], [-3, 13], 5, 1.7);
      else p.shape([[x + 2, t - w * 1.2], [x + w, t + 8], [x + 6, t + 8]], 'rgba(20,20,40,.28)', 0, INK, 0);
    }, 0.05);
  };
  const wall = (x0: number, x1: number, y: number, full: number): void => {
    const h = low ? full * 0.5 : full;
    p.within([[x0, y], ...(low ? courses(p, x0, x1, y - h + 6, 11) : merlons(x0, x1, y - h, 8, 9)), [x1, y]], stone, 3.6, () => {
      if (!ink) p.shape([[x0, y + 3], [x0, y - h * 0.3], [x1, y - h * 0.3], [x1, y + 3]], dark, 0, INK, 0);
    }, 0);
    bricks(x0 + 6, y - h + 8, x1, y - 6, low ? 7 : 12);
  };
  const flag = (x: number, y: number, s: number): void => {
    p.line([[x, y], [x, y - 46 * s]], 3.2);
    p.shape([[x + 1, y - 46 * s], [x + 17 * s, y - 43 * s], [x + 33 * s, y - 47 * s], [x + 25 * s, y - 35 * s],
      [x + 33 * s, y - 25 * s], [x + 16 * s, y - 24 * s], [x + 1, y - 27 * s]], team, 2.8, INK, 0.4);
  };
  wall(70, 250, 178, 44);                         // takamuuri
  tower(68, 190, 42, 82, true); tower(252, 190, 42, 82, true);
  if (low) scaffold(p, look, 114, 206, 92, 208, 3);
  tower(160, 214, 82, 136, false);                // päätorni
  if (done) {
    flag(160, 62, 1.05);
    flag(68, 44, 0.55); flag(252, 44, 0.55);
  }
  if (!low) p.shape([[120, 62], ...merlons(118, 202, 62, 5, 10), [200, 66]], stone, 3.4, INK, 0);
  if (stage === 'almost') scaffold(p, look, 112, 160, 92, 214, 3, false);
  wall(58, 262, 266, 54);                         // etumuuri
  tower(52, 274, 52, 90, true); tower(268, 274, 52, 90, true);
  // Portti
  if (low) {
    bar(p, look, [140, 268], [140, 226], 6, TIMBER); bar(p, look, [180, 268], [180, 226], 6, TIMBER); bar(p, look, [132, 226], [188, 225], 6.5);
    scaffold(p, look, 24, 74, 204, 280, 2, false);
    plankPile(p, look, 196, 294, 3); stonePile(p, look, 92, 296);
    return;
  }
  p.shape([[132, 270], [132, 198], ...merlons(130, 190, 198, 4, 9), [188, 198], [188, 270]], stone, 3.6, INK, 0);
  p.within([[143, 269], [143, 236], [150, 224], [160, 219], [170, 224], [177, 236], [177, 269]], ink ? '#5a4029' : '#4b2f1c', 3, () => {
    if (!done) return;
    for (let i = 0; i < 4; i++) p.line([[148 + i * 8, 216], [148 + i * 8, 272]], 2, ink ? PAPER : '#85603a');
    p.line([[140, 244], [180, 244]], 2, ink ? PAPER : '#85603a');
  }, 0.3);
  if (!done) { scaffold(p, look, 240, 296, 196, 284, 2); stonePile(p, look, 88, 296); return; }
  for (const [x, y] of [[68, 44], [252, 44], [52, 108], [268, 108]]) p.oval(x, y, 5, 5, gold(look), 2.6);
  for (const x of [84, 236]) pennon(p, st, x, 226);
  p.oval(160, 106, 10, 10, gold(look), 2.8); p.oval(160, 106, 5.6, 5.6, ink ? INK : '#4a5d73', 1.8);
}

// ---- Factionin koristeet ----

const gold = (look: Look): string => tone(look, '#eebf3f');
export function skull(p: Pen, look: Look, x: number, y: number, s: number): void {
  tusk(p, look, x - 9 * s, y - 3 * s, -1, s * 1.1); tusk(p, look, x + 9 * s, y - 3 * s, 1, s * 1.1);
  p.shape([[x - 11 * s, y - 4 * s], [x - 7 * s, y - 12 * s], [x + 7 * s, y - 12 * s], [x + 11 * s, y - 4 * s], [x + 6 * s, y + 5 * s], [x + 4 * s, y + 12 * s], [x - 4 * s, y + 12 * s], [x - 6 * s, y + 5 * s]], tone(look, '#f3e8cb'), 2.8, INK, 0.5);
  for (const d of [-4.5, 4.5]) p.oval(x + d * s, y - 2 * s, 2.6 * s, 3.2 * s, INK);
}
export function tusk(p: Pen, look: Look, x: number, y: number, dir: 1 | -1, s = 1): void {
  p.shape([[x, y + 5 * s], [x + dir * 13 * s, y], [x + dir * 18 * s, y - 14 * s], [x + dir * 9 * s, y - 8 * s], [x, y - 5 * s]], tone(look, '#f3e8cb'), 2.6, INK, 0.6);
}
/** Teroitettu paalu. */
export function stake(p: Pen, look: Look, x: number, y: number, tx: number, ty: number): void {
  p.shape([[x - 5, y], [tx - 4.5, ty + 10], [tx, ty], [tx + 4.5, ty + 10], [x + 5, y]], tone(look, '#a3713f'), 2.8, INK, 0.05);
}
/** Seinästä riippuva kaksikärkinen viiri. */
export function pennon(p: Pen, st: Style, x: number, y: number, s = 1): void {
  p.shape([[x - 9 * s, y], [x + 9 * s, y], [x + 9 * s, y + 34 * s], [x, y + 26 * s], [x - 9 * s, y + 34 * s]], teamTone(st).team, 2.6, INK, 0.05);
  p.line([[x - 10 * s, y], [x + 10 * s, y]], 4.6, INK); p.line([[x - 9 * s, y], [x + 9 * s, y]], 2, gold(st.look)); p.oval(x, y + 13 * s, 3.4 * s, 3.4 * s, gold(st.look), 1.4);
}
export function banner(p: Pen, st: Style, x: number, y: number, h: number, s = 1): void {
  p.line([[x, y], [x, y - h]], 3.6);
  p.shape([[x + 1, y - h], [x + 20 * s, y - h + 4 * s], [x + 40 * s, y - h - 1], [x + 31 * s, y - h + 12 * s], [x + 40 * s, y - h + 25 * s], [x + 19 * s, y - h + 24 * s], [x + 1, y - h + 21 * s]], teamTone(st).team, 3, INK, 0.4);
}

// ---- Parakit ---- (laatikko 320 x 320, keskikohta 160, 200)

function spear(p: Pen, look: Look, a: Pt, b: Pt): void {
  bar(p, look, a, b, 2.2, TIMBER);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
  p.shape([[b[0] - uy * 5, b[1] + ux * 5], [b[0] + ux * 17, b[1] + uy * 17], [b[0] + uy * 5, b[1] - ux * 5]], tone(look, '#cdd4d8'), 2.4, INK, 0.1);
}

export function drawBarracks(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { drawBruteBarracks(c, st, stage); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 190, INK, 1), frame = stage === 'frame', done = stage === 'done';
  if (stage === 'site') { site(p, look, 48, 88, 272, 296); return; }
  const { roof, team, lines } = teamTone(st);
  earth(p, look, 160, 250, 146, 56);
  if (!ink) shade(c, 170, 254, 138, 26, 0.3);

  // Pitkä sivu oikealla, pääty vasemmalla. Kivijalka, jonka päällä ristikkoseinä.
  const G: Pt[] = [[40, 246], [40, 160], [86, 96], [132, 158], [132, 254]]; // pääty
  const L: Pt[] = [[132, 254], [132, 158], [276, 150], [276, 240]];         // pitkä sivu
  const ridge: [Pt, Pt] = [[82, 84], [246, 76]], eaves: [Pt, Pt] = [[134, 166], [292, 156]];
  if (frame) {
    p.shape([[40, 248], [40, 226], [132, 232], [276, 220], [276, 242], [132, 256]], tone(look, STONE), 3.4, INK, 0);
    for (const x of [276, 228, 180]) { bar(p, look, [x, 226], [x, 152 + (276 - x) * 0.04], 5.4, TIMBER); bar(p, look, [x, 152], [x - 34, 82], 4, TIMBER); bar(p, look, [x - 34, 82], [x - 76, 148], 3, TIMBER); }
    bar(p, look, [132, 158], [278, 150], 5.4); bar(p, look, [86, 96], [246, 82], 5.4);
    for (const x of [40, 132]) { bar(p, look, [x, 230], [x, 158], 6, TIMBER); bar(p, look, [x, 160], [86, 94], 5, TIMBER); }
    bar(p, look, [40, 160], [132, 158], 5.4); bar(p, look, [86, 228], [86, 96], 4.4, TIMBER);
    scaffold(p, look, 146, 206, 132, 258, 2);
    plankPile(p, look, 222, 284, 4); stonePile(p, look, 60, 286);
    return;
  }
  p.within(G, tone(look, WALL), 3.6, () => {
    p.shape([[30, 226], [140, 234], [140, 262], [30, 254]], tone(look, STONE), 2.6, INK, 0);
    for (const a of [[[40, 166], [132, 164]], [[58, 226], [58, 140]], [[114, 230], [114, 138]], [[86, 98], [86, 164]]] as Pt[][]) p.line(a, 6, ink ? INK : '#8a5f35', 0);
  }, 0.02);
  p.within(L, tone(look, SIDE), 3.6, () => {
    p.shape([[128, 232], [284, 218], [284, 246], [128, 262]], tone(look, STONE), 2.6, INK, 0);
    for (const x of [168, 204, 240]) p.line([[x, 236], [x, 150]], 5, ink ? INK : '#8a5f35', 0);
    p.line([[132, 206], [276, 196]], 4.4, ink ? INK : '#8a5f35', 0);
    if (ink) p.hatch([138, 168], [272, 160], [5, 13], 14, 1.6);
    else p.shape([[132, 152], [280, 144], [280, 166], [132, 178]], 'rgba(60,40,24,.28)', 0, INK, 0);
  }, 0.02);
  for (const x of [178, 214, 250]) p.shape([[x, 200 - (x - 178) * 0.05], [x, 182 - (x - 178) * 0.05], [x + 15, 181 - (x - 178) * 0.05], [x + 15, 199 - (x - 178) * 0.05]], ink ? INK : '#33414f', 2.2, INK, 0.05);
  // Savupiippu ja katto
  p.shape([[196, 96], [196, 58], [214, 57], [214, 96]], ink ? PAPER : '#9a8a78', 3, INK, 0.05);
  p.shape([[192, 61], [192, 53], [218, 52], [218, 60]], ink ? PAPER : '#b3a391', 2.8, INK, 0.05);
  if (done) {
    p.within([ridge[0], ridge[1], eaves[1], eaves[0]], roof, 4, () => {
      for (let j = 1; j < 5; j++) {
        const t = j / 5, a: Pt = [ridge[0][0] + (eaves[0][0] - ridge[0][0]) * t, ridge[0][1] + (eaves[0][1] - ridge[0][1]) * t];
        const b: Pt = [ridge[1][0] + (eaves[1][0] - ridge[1][0]) * t, ridge[1][1] + (eaves[1][1] - ridge[1][1]) * t];
        p.line([a, b], 1.9, lines);
        for (let i = 0; i < 12; i++) { const u = (i + (j % 2) * 0.5) / 12, x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u; p.line([[x, y], [x + 5, y + 10]], 1.5, lines); }
      }
      if (!ink) { p.line([[86, 89], [246, 81]], 6, teamColor(st.enemy ? 'rgba(255,200,180,.45)' : 'rgba(190,215,250,.5)')); p.shape([[210, 70], [300, 70], [300, 170], [262, 166]], 'rgba(20,15,30,.2)', 0, INK, 0); }
    }, 0.02);
  } else {
    for (let i = 0; i < 6; i++) { const t = i / 5; bar(p, look, [ridge[0][0] + (ridge[1][0] - ridge[0][0]) * t, ridge[0][1] - 8 * t], [eaves[0][0] + (eaves[1][0] - eaves[0][0]) * t, eaves[0][1] - 10 * t], 4, TIMBER); }
    bar(p, look, [108, 122], [268, 114], 4); bar(p, look, ridge[0], ridge[1], 5);
    p.within([[82, 84], [156, 80], [176, 118], [190, 120], [202, 162], [134, 166]], roof, 3.6, () => {
      for (let j = 1; j < 5; j++) p.line([[84 + j * 10, 84 + j * 16], [210 + j * 10, 78 + j * 16]], 1.9, lines);
    }, 0.02);
  }
  bar(p, look, [84, 82], [28, 168], 5.5, '#8a5f35'); bar(p, look, [84, 82], [134, 168], 5.5, '#8a5f35');
  // Ovi ja vaakuna
  p.within([[66, 250], [66, 206], [74, 194], [87, 189], [100, 194], [108, 206], [108, 253]], ink ? '#5a4029' : '#5f3d22', 3.2, () => {
    if (done) { for (const x of [76, 87, 98]) p.line([[x, 186], [x, 256]], 1.9, ink ? PAPER : '#8f683e'); p.line([[64, 216], [110, 218]], 3, ink ? PAPER : '#b9bec2'); }
  }, 0.3);
  if (!done) {
    scaffold(p, look, 214, 290, 148, 258, 2); plankPile(p, look, 146, 288, 4);
    return;
  }
  for (const f of [1, -1]) bar(p, look, [87 - f * 22, 180], [87 + f * 21, 138], 3, '#d9dee0');
  p.within([[71, 146], [87, 142], [103, 146], [102, 164], [87, 178], [72, 164]], tone(look, '#f6ecd0'), 3.2, () => {
    p.shape([[87, 130], [110, 130], [110, 160], [87, 160]], team, 0, INK, 0); p.shape([[60, 160], [87, 160], [87, 190], [60, 190]], team, 0, INK, 0);
  }, 0.4);
  // Lippu harjalla
  p.line([[246, 78], [246, 24]], 3.6);
  p.shape([[247, 25], [266, 29], [286, 24], [277, 37], [286, 50], [265, 49], [247, 46]], team, 3, INK, 0.4);
  // Harjoituspiha: keihäät, olkinukke ja maalitaulu
  for (const [x, d] of [[16, 6], [26, 8], [36, 9]]) spear(p, look, [x - 2, 274], [x + d, 196]);
  bar(p, look, [8, 240], [50, 242], 3.6, TIMBER);
  bar(p, look, [166, 292], [166, 238], 4.4, TIMBER); bar(p, look, [146, 254], [187, 252], 4, TIMBER);
  p.within([[155, 248], [152, 272], [158, 280], [174, 280], [180, 272], [177, 248]], tone(look, '#e2bd62'), 3, () => { p.line([[150, 264], [182, 264]], 3, ink ? INK : '#8a5f35'); }, 0.5);
  p.oval(166, 238, 9.5, 10, tone(look, '#e8c977'), 3);
  bar(p, look, [222, 298], [232, 262], 3.6, TIMBER); bar(p, look, [256, 297], [246, 262], 3.6, TIMBER);
  p.oval(239, 262, 23, 24, tone(look, '#f4ead0'), 3.4); p.oval(239, 262, 15, 16, ink ? null : '#c4402f', 2.2); p.oval(239, 262, 7, 7.5, tone(look, '#f4d34e'), 2);
  p.line([[258, 238], [242, 259]], 4); p.line([[262, 240], [257, 233]], 3.4, ink ? INK : '#f6ecd0');
  pennon(p, st, 168, 168, 0.85); pennon(p, st, 240, 163, 0.85);
  p.oval(84, 78, 6, 6, gold(look), 2.8); p.oval(246, 22, 4.6, 4.6, gold(look), 2.4);
}

// ---- Maatila ---- (laatikko 256 x 256, keskikohta 128, 150)

export function drawFarm(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { drawBruteFarm(c, st, stage); return; }
  const { look } = st, ink = look === 'ink', p = new Pen(c, 200, INK, 0.9), frame = stage === 'frame', done = stage === 'done';
  if (stage === 'site') { site(p, look, 36, 62, 220, 238); return; }
  earth(p, look, 128, 168, 108, 76);
  // Viljapelto edessä oikealla
  const field = (full: boolean): void => {
    const sway = (x: number, j: number): number => (st.pose === undefined ? 0 : 3.4 * Math.sin((st.pose - x / 70) * Math.PI * 2 + j * 0.5));
    p.within([[108, 190], [226, 174], [246, 222], [116, 244]], ink ? PAPER : full ? '#c79a3e' : '#9c7444', 3, () => {
      for (let j = 0; j < 4; j++) {
        const y = 197 + j * 12;
        if (!full) { p.line([[108, y + 6], [238, y - 8]], 4, ink ? INK : '#7a5632'); continue; }
        for (let i = 0; i < 19; i++) {
          const x = 110 + i * 7.6 + (j % 2) * 4, yy = y - i * 0.9 + p.r() * 3;
          const dx = sway(x, j), q = partPen(c, 2000 + j * 40 + i);
          q.line([[x, yy + 9], [x + 1 + dx, yy - 3]], 2.4, ink ? INK : '#a8742a'); if (!ink || i % 2) q.oval(x + 1.5 + dx * 1.3, yy - 4, 2.7, 5, tone(look, i % 3 ? '#f3cd57' : '#ffe08a'), 1.1, ink ? INK : '#8a5c1e');
        }
      }
    }, 0.05);
  };
  if (!ink) shade(c, 112, 186, 88, 18, 0.3);
  if (frame) {
    field(false);
    p.shape([[30, 184], [30, 170], [88, 174], [174, 164], [174, 180], [88, 192]], tone(look, STONE), 3, INK, 0);
    for (const x of [174, 131]) { bar(p, look, [x, 170], [x, 116], 4.6, TIMBER); bar(p, look, [x, 116], [x - 28, 66], 3.6, TIMBER); }
    bar(p, look, [88, 122], [176, 114], 4.6); bar(p, look, [58, 72], [148, 64], 4.6);
    for (const x of [30, 88]) { bar(p, look, [x, 176], [x, 120], 5, TIMBER); bar(p, look, [x, 122], [58, 70], 4.2, TIMBER); }
    bar(p, look, [30, 122], [88, 122], 4.4);
    scaffold(p, look, 112, 152, 112, 196, 2, false); plankPile(p, look, 34, 222, 3);
    return;
  }
  field(done);
  // Tupa: pääty vasemmalla, olkikatto
  p.within([[30, 184], [30, 122], [59, 72], [90, 122], [90, 192]], tone(look, WALL), 3.2, () => {
    p.line([[26, 126], [94, 126]], 5, ink ? INK : '#8a5f35', 0); p.line([[59, 76], [59, 124]], 4.4, ink ? INK : '#8a5f35', 0);
    p.shape([[20, 174], [94, 180], [94, 200], [20, 190]], tone(look, STONE), 2.2, INK, 0);
  }, 0.02);
  p.within([[90, 192], [90, 122], [176, 114], [176, 178]], tone(look, SIDE), 3.2, () => {
    p.shape([[84, 180], [180, 166], [180, 184], [84, 198]], tone(look, STONE), 2.2, INK, 0);
    if (!ink) p.shape([[86, 112], [180, 108], [180, 128], [86, 140]], 'rgba(60,40,24,.25)', 0, INK, 0);
    else p.hatch([96, 132], [170, 126], [4, 10], 9, 1.5);
  }, 0.02);
  p.shape([[106, 166], [106, 146], [122, 145], [122, 164]], ink ? INK : '#33414f', 2.2, INK, 0.05);
  p.shape([[140, 162], [140, 143], [156, 142], [156, 160]], ink ? INK : '#33414f', 2.2, INK, 0.05);
  const thatch: Pt[] = done ? [[54, 60], [100, 57], [148, 52], [172, 82], [192, 118], [180, 126], [164, 121], [146, 130], [126, 124], [108, 134], [90, 130], [72, 96]]
    : [[54, 60], [98, 57], [112, 84], [126, 92], [128, 126], [108, 134], [90, 130], [72, 96]];
  if (!done) {
    for (const t of [0.5, 0.75, 1]) bar(p, look, [56 + 92 * t, 62 - 8 * t], [92 + 92 * t, 128 - 8 * t], 3.6, TIMBER);
    bar(p, look, [72, 90], [168, 82], 3.4); bar(p, look, [56, 62], [148, 54], 4.4);
  }
  p.shape([[138, 66], [138, 32], [155, 31], [155, 72]], ink ? PAPER : '#9a8a78', 3, INK, 0.05); // savupiippu
  p.shape([[134, 34], [134, 27], [159, 26], [159, 33]], ink ? PAPER : '#b3a391', 2.6, INK, 0.05);
  p.within(thatch, tone(look, '#dcae4c'), 3.8, () => {
    if (!ink) { p.shape([[60, 98], [200, 88], [200, 140], [80, 140]], 'rgba(150,96,30,.35)', 0, INK, 0.2); p.line([[58, 64], [150, 56]], 8, '#f2d486'); }
    const r = rand(9);
    for (let i = 0; i < 46; i++) { const u = r(), v = r(), x = 56 + u * 94 + v * 36, y = 60 - u * 8 + v * 62; p.line([[x, y], [x + 5, y + 10]], 1.5, ink ? INK : 'rgba(120,76,22,.6)'); }
  }, 0.5);
  p.line([[58, 60], [28, 128]], 9.5); p.line([[58, 61], [29, 126]], 5, tone(look, '#c79638'));
  p.within([[48, 188], [48, 154], [54, 147], [62, 147], [69, 154], [69, 190]], teamTone(st).team, 2.8, () => { if (done) p.line([[58, 144], [58, 192]], 1.8, ink ? PAPER : INK); }, 0.2);
  if (!done) { scaffold(p, look, 148, 188, 104, 196, 2, false); plankPile(p, look, 40, 222, 3); return; }
  if (st.enemy) banner(p, st, 146, 56, 40, 0.62);
  // Heinäkasa ja aita
  p.within([[14, 226], [20, 202], [36, 190], [54, 194], [68, 210], [74, 228], [44, 233]], tone(look, '#e9c35a'), 3.2, () => {
    for (let i = 0; i < 12; i++) { const x = 20 + p.r() * 46, y = 198 + p.r() * 28; p.line([[x, y], [x + (x - 44) * 0.25, y + 10]], 1.5, ink ? INK : 'rgba(140,92,26,.65)'); }
  }, 0.8);
  bar(p, look, [58, 222], [78, 182], 3, TIMBER); for (const d of [-5, 0, 5]) p.line([[77 + d, 184], [81 + d, 172]], 3);
  for (const [x, y] of [[98, 246], [142, 243], [186, 237], [232, 230]] as Pt[]) bar(p, look, [x, y], [x, y - 22], 4, TIMBER);
  bar(p, look, [94, 238], [236, 220], 2.6);
}

// ---- Kultakaivos ---- (laatikko 256 x 256, keskikohta 128, 152)

export function drawMine(c: Ctx, look: Look, empty = false): void {
  const ink = look === 'ink', p = new Pen(c, 220, INK, 1.1);
  if (!ink) { shade(c, 130, 214, 120, 26, 0.35); }
  earth(p, look, 130, 214, 92, 24);
  // Kalliokumpu
  const hill: Pt[] = [[18, 214], [22, 176], [36, 148], [50, 128], [62, 92], [84, 78], [98, 48], [126, 34], [148, 50], [170, 62], [184, 94], [206, 112], [216, 146], [234, 176], [238, 212], [180, 218], [76, 218]];
  p.within(hill, tone(look, empty ? '#8d8374' : '#a89a84'), 4.2, () => {
    if (!ink) {
      p.shape([[132, 28], [150, 70], [142, 104], [176, 128], [186, 230], [250, 230], [250, 40]], empty ? '#665e53' : '#7f7262', 0, INK, 0.3);
      p.shape([[40, 150], [66, 96], [90, 82], [104, 52], [122, 40], [112, 78], [92, 104], [70, 124], [50, 168]], empty ? '#a59b8a' : '#c6b9a1', 0, INK, 0.5);
      // Sammalta ja ruohoa
      for (const [x, y, w] of [[104, 48, 22], [76, 88, 18], [196, 112, 18], [42, 150, 14]]) p.oval(x, y, w, 7, empty ? 'rgba(110,126,76,.65)' : 'rgba(120,150,74,.85)');
    } else {
      p.hatch([176, 84], [226, 176], [-20, 14], 13, 2); p.hatch([150, 60], [172, 72], [-10, 14], 4, 1.8);
    }
    for (const s of [[[98, 50], [104, 72], [92, 92]], [[148, 52], [142, 74], [154, 96]], [[62, 94], [70, 116], [60, 138]], [[184, 96], [176, 118], [190, 140]], [[38, 150], [50, 170], [44, 190]], [[214, 148], [204, 168], [212, 190]]] as Pt[][]) p.line(s, 2.4);
  }, 0.35);
  if (empty) {
    // Sortunut suuaukko: lohkareet ja katkenneet hirret
    p.within([[86, 218], [88, 146], [102, 132], [128, 128], [154, 134], [168, 148], [170, 218]], ink ? '#5c4a38' : '#352a22', 3, () => {
      for (const [x, y, r] of [[106, 206, 24], [144, 208, 26], [126, 186, 24], [102, 178, 16], [152, 180, 17], [128, 164, 15]]) {
        p.shape([[x - r, y + r * 0.4], [x - r * 0.6, y - r * 0.8], [x + r * 0.5, y - r * 0.9], [x + r, y + r * 0.3]], tone(look, '#8c8273'), 2.6, INK, 0.35);
      }
    }, 0.4);
    bar(p, look, [84, 222], [94, 144], 10, '#85603c');
    bar(p, look, [170, 222], [162, 148], 10, '#725030');
    bar(p, look, [78, 138], [174, 158], 11, '#936a42'); // sortunut poikkihirsi
    bar(p, look, [96, 196], [158, 154], 8, '#7d5936');
    // Tyhjä vaunu ilman kultaa
    p.within([[174, 192], [232, 188], [224, 215], [183, 217]], tone(look, '#7a593a'), 3.2, () => {
      p.line([[172, 202], [234, 198]], 2);
      p.line([[203, 189], [204, 218]], 3, ink ? INK : '#8f8c8a');
    }, 0.05);
    for (const x of [191, 216]) { p.oval(x, 218, 7.5, 7.5, tone(look, '#8f8c8a'), 3); p.oval(x, 218, 2, 2, INK); }
    // Irtokiviä
    for (const [x, y, r] of [[34, 220, 9], [52, 224, 7], [70, 221, 8], [126, 223, 8]]) {
      p.shape([[x - r, y], [x - r * 0.5, y - r], [x + r * 0.6, y - r * 0.9], [x + r, y]], tone(look, '#9b9180'), 2.5, INK, 0.4);
    }
    return;
  }
  // Kultasuonet
  for (const [x, y, r] of [[70, 108, 6], [60, 122, 4.5], [80, 118, 4], [176, 84, 6.5], [188, 98, 4.5], [124, 54, 5], [134, 62, 3.6], [206, 150, 5.5], [46, 178, 5]]) {
    p.shape([[x - r, y + r * 0.3], [x - r * 0.3, y - r], [x + r, y - r * 0.4], [x + r * 0.7, y + r * 0.8]], ink ? '#d8b45c' : '#ffd23d', 2.2, INK, 0.2);
    if (!ink) p.oval(x - r * 0.15, y - r * 0.25, r * 0.28, r * 0.22, '#fffbe0');
  }
  // Suuaukko ja hirret
  p.within([[84, 218], [86, 140], [98, 124], [128, 118], [158, 124], [170, 140], [172, 218]], ink ? '#4a3522' : '#2b1d14', 3, () => {
    if (!ink) { // lyhdyn kajo
      const g = c.createRadialGradient(128, 168, 4, 128, 168, 48);
      g.addColorStop(0, 'rgba(255,190,80,.6)'); g.addColorStop(1, 'rgba(255,170,60,0)');
      c.fillStyle = g; c.fillRect(70, 110, 120, 110);
    }
    for (const [a, b] of [[112, 100], [144, 156]]) p.line([[a, 168], [b, 224]], 3.2, ink ? PAPER : '#a9a6a4');
    for (const y of [180, 194, 208]) p.line([[102 - (y - 180) * 0.1, y], [154 + (y - 180) * 0.1, y]], 4, ink ? PAPER : '#8a5f35');
  }, 0.4);
  bar(p, look, [86, 222], [91, 128], 11, '#a9743f'); bar(p, look, [172, 222], [167, 128], 11, '#8f5f33');
  bar(p, look, [74, 124], [184, 121], 13, '#c08a4e');
  for (const x of [84, 174]) p.oval(x, 123, 3, 3, INK);
  p.line([[98, 126], [156, 123]], 1.6); p.line([[94, 142], [106, 130]], 7); p.line([[94, 142], [106, 130]], 3, tone(look, TIMBER)); p.line([[164, 142], [152, 130]], 7); p.line([[164, 142], [152, 130]], 3, tone(look, TIMBER));
  // Ristiin isketyt hakut kyltissä
  p.shape([[106, 114], [105, 90], [152, 88], [153, 112]], tone(look, '#e2c084'), 3.2, INK, 0.08);
  for (const f of [1, -1]) { p.line([[129 - f * 12, 110], [129 + f * 10, 94]], 3); p.line([[129 + f * 3, 91], [129 + f * 12, 93], [129 + f * 15, 101]], 3.4); }
  // Lyhty
  p.line([[128, 127], [128, 136]], 2.4); p.shape([[122, 137], [134, 137], [136, 152], [120, 152]], ink ? PAPER : '#ffd870', 2.8, INK, 0.15);
  // Vaunu täynnä kultaa
  for (const [x, y, r] of [[186, 184, 9], [202, 180, 10], [218, 184, 9], [194, 174, 8], [210, 173, 8]]) p.oval(x, y, r, r * 0.85, ink ? '#e3c26a' : '#ffcf3a', 2.8);
  if (!ink) for (const [x, y] of [[199, 177], [183, 181], [209, 170]]) p.oval(x, y, 2.4, 1.8, '#fffbe0');
  p.within([[172, 188], [232, 184], [224, 214], [182, 216]], tone(look, '#8d6238'), 3.4, () => { p.line([[170, 200], [234, 196]], 2.2); p.line([[202, 184], [203, 218]], 3.4, ink ? INK : '#a9a6a4'); }, 0.05);
  for (const x of [190, 216]) { p.oval(x, 218, 8, 8, tone(look, '#a9a6a4'), 3.2); p.oval(x, 218, 2, 2, INK); }
  // Irtokiviä
  for (const [x, y, r] of [[34, 220, 9], [52, 224, 6], [70, 221, 7]]) p.shape([[x - r, y], [x - r * 0.5, y - r], [x + r * 0.6, y - r * 0.9], [x + r, y]], tone(look, '#b8ab95'), 2.6, INK, 0.4);
  p.shape([[56, 221], [61, 214], [67, 219]], ink ? '#d8b45c' : '#ffd23d', 2, INK, 0.2);
}

// ---- Savu, liekit, pöly, lastut ja kanto ----

export function drawPuff(c: Ctx, dark: boolean): void { // 64 x 64, pehmeäreunainen tuprahdus
  const r = rand(dark ? 61 : 62), blobs = Array.from({ length: 7 }, (_, i) => ({ a: (i / 7) * 6.28, d: 12 + r() * 3, s: 11 + r() * 2 }));
  // Peittävät värit: läpikuultavuus annetaan vasta piirrettäessä, joten pallot eivät näy toistensa läpi.
  for (const [layer, col] of [[0, dark ? '#3d342f' : '#a98a5e'], [1, dark ? '#5f5650' : '#dcc799'], [2, dark ? '#7d736b' : '#efdfb8']] as const) {
    c.fillStyle = col;
    for (const q of blobs) { c.beginPath(); c.arc(32 + Math.cos(q.a) * q.d * (1 - layer * 0.22) - layer * 2, 32 + Math.sin(q.a) * q.d * (1 - layer * 0.22) - layer * 2.4, q.s * (1 - layer * 0.26), 0, 7); c.fill(); }
    if (!layer) { c.beginPath(); c.arc(32, 32, 15, 0, 7); c.fill(); }
  }
}

export function drawFlame(c: Ctx, v: number): void { // 64 x 80, juuri 32, 74
  const p = new Pen(c, 630 + v, '#6b1f10', 0.6), s = [0, 5, -5][v];
  const f = (k: number): Pt[] => [[32 - 18 * k, 72 - 12 * k], [32 - 15 * k, 74 - 34 * k], [32 - 6 * k + s * 0.4, 74 - 42 * k], [32 + s * k, 74 - 70 * k], [32 + 8 * k, 74 - 44 * k], [32 + 16 * k - s * 0.3, 74 - 38 * k], [32 + 19 * k, 72 - 12 * k], [32, 74]];
  p.shape(f(1), '#e2511f', 3, '#6b1f10', 0.6); p.shape(f(0.68), '#f9a02c', 0, INK, 0.6); p.shape(f(0.36), '#ffe78c', 0, INK, 0.6);
}

export function drawChips(c: Ctx, what: 'gold' | 'wood' | 'stone'): void { // 64 x 64, lastut sinkoavat keskeltä
  const p = new Pen(c, 640, INK, 0.3), r = rand(what.length + 40), col = { gold: '#ffd23d', wood: '#f0cf95', stone: '#fff0c4' }[what];
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * (0.02 + 0.96 * (i / 8)), d = 13 + r() * 14, x = 32 + Math.cos(a) * d, y = 40 + Math.sin(a) * d, s = 4 + r() * 3;
    p.shape([[x - s, y], [x, y - s], [x + s, y + s * 0.2], [x, y + s]], col, 1.8, INK, 0);
  }
}

export function drawStump(c: Ctx, look: Look): void { // 64 x 48, juuri 32, 38
  const p = new Pen(c, 650, INK, 0.5);
  if (look === 'colour') shade(c, 33, 38, 22, 6);
  p.shape([[17, 40], [21, 34], [22, 22], [43, 22], [44, 34], [49, 41], [38, 38], [30, 42], [25, 38]], tone(look, '#8a6239'), 2.8, INK, 0.3);
  p.oval(32.5, 21, 11, 5.6, tone(look, '#ecc88c'), 2.6); p.oval(32.5, 21, 5, 2.4, null, 1.3);
}

/** Rakennuksen valintakehä maassa. */
export function drawWideRing(c: Ctx): void { // 384 x 288, valkoinen
  const p = new Pen(c, 405, '#ffffff', 1.3);
  p.oval(192, 144, 180, 130, 'rgba(255,255,255,.13)', 8, 'rgba(40,26,14,.5)');
  p.oval(192, 144, 180, 130, null, 4.6, '#ffffff');
}

// ---- Kokoontumislippu ---- (laatikko 112 x 128, tangon juuri 34, 116)

const RALLY_INK = '#2a1d12';

/** Faction-kohtainen kokoontumislippu. .cloth piirretään neutraalin vaaleana, jotta PixiJS:n tint värjää sen pelaajan värillä. */
export function drawRallyFlag(c: Ctx, faction: Faction, part: 'pole' | 'cloth'): void {
  if (faction === 'brute') { drawBruteRallyFlag(c, part); return; }
  if (part === 'cloth') {
    const p = new Pen(c, 712, RALLY_INK, 0.42);
    const cloth: Pt[] = [
      [34, 32],
      [56, 28.5],
      [81, 34.5],
      [103, 30],
      [87, 48.5],
      [104, 65.5],
      [80, 69],
      [56, 63],
      [34, 66.5],
    ];
    p.within(cloth, '#f5f2ea', 3.0, () => {
      // Hienovaraiset aaltolaskokset
      p.shape([[58, 24], [76, 24], [74, 74], [56, 74]], '#d6d1c6', 0, RALLY_INK, 0.2);
      p.shape([[34, 59], [57, 56], [81, 62], [105, 59], [106, 72], [34, 72]], 'rgba(42,29,18,.12)', 0, RALLY_INK, 0.3);
      p.shape([[41, 26], [55, 25], [53, 68], [39, 68]], 'rgba(255,255,255,.45)', 0, RALLY_INK, 0.2);
      p.shape([[78, 28], [91, 27], [89, 68], [76, 68]], 'rgba(255,255,255,.32)', 0, RALLY_INK, 0.2);
      // Heraldiset reunusraidat ja timanttitunnus
      p.line([[36, 36.5], [56, 33.5], [81, 39], [97, 35.5]], 2.1, '#ffffff', 0.4);
      p.line([[36, 62], [56, 58.5], [80, 64], [97, 61.5]], 2.1, '#ffffff', 0.4);
      p.shape([[53, 40.5], [59.5, 48], [53, 55.5], [46.5, 48]], '#ffffff', 1.4, 'rgba(42,29,18,.38)', 0.08);
      p.oval(53, 48, 2.1, 2.1, '#d8d2c6');
    }, 0.38, RALLY_INK);
    return;
  }

  const p = new Pen(c, 711, RALLY_INK, 0.42);
  shade(c, 37, 117, 25, 7.5, 0.34);
  // Teräksinen maakanta ja kultarengas
  p.oval(34, 116, 6.2, 3.0, '#6a7480', 2.2, RALLY_INK);
  p.oval(34, 112.5, 4.6, 2.2, '#e8b93a', 1.8, RALLY_INK);
  // Suora kiillotettu puu-/terässalko
  p.line([[34, 113], [34, 24]], 8.4, RALLY_INK, 0);
  p.line([[34, 113], [34, 24]], 4.4, '#8f6538', 0);
  p.line([[32.8, 111], [32.8, 26]], 1.4, '#e0be86', 0);
  // Kultaiset kiinnityspannat ja renkaat lippukankaalle
  for (const y of [33, 66]) {
    p.line([[30.5, y], [37.5, y]], 5.2, RALLY_INK, 0);
    p.line([[31, y], [37, y]], 2.6, '#f2c84b', 0);
    p.oval(38.5, y + (y === 33 ? 2 : -2), 2.3, 2.3, '#f2c84b', 1.4, RALLY_INK);
  }
  // Koristeellinen kultainen poikkitanko ja pallopäät
  p.line([[22, 26], [46, 26]], 6.4, RALLY_INK, 0);
  p.line([[22, 26], [46, 26]], 3.0, '#f0c446', 0);
  p.line([[23, 25.2], [45, 25.2]], 1.1, '#fff1a8', 0);
  p.oval(21, 26, 3.2, 3.2, '#f0c446', 2.0, RALLY_INK);
  p.oval(47, 26, 3.2, 3.2, '#f0c446', 2.0, RALLY_INK);
  // Kultainen keihäänkärkihuippu
  p.oval(34, 25.5, 4.4, 3.6, '#e5b234', 2.0, RALLY_INK);
  p.shape([[26, 22], [30, 17], [34, 21], [38, 17], [42, 22], [34, 24]], '#e8b93a', 2.0, RALLY_INK, 0.35);
  p.shape([[34, 5], [40.5, 16], [34, 23], [27.5, 16]], '#f4cb4e', 2.6, RALLY_INK, 0.12);
  p.shape([[34, 6.5], [34, 21.5], [29, 16]], '#fff2b0', 0, RALLY_INK, 0.05);
  p.line([[34, 8], [34, 21]], 1.2, '#b8851d', 0);
}
