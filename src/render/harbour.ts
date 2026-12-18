// Telakka kummallekin factionille ja kolmeen suuntaan. Vain art.ts käyttää näitä.
// Laivat lähtevät merta vasten olevalta sivulta (Building.dock): siinä on luiska tai laituri ja rakenteilla oleva runko.
// Itä ja länsi ovat samaa kuvaa, länsi peilattuna (buildings.ts kääntää kuvan).
// Noblella ristikkovaja, polkupyöränosturi ja lankkuluiska; Brutella nahkakattoinen hirsivaja, kallonosturi ja tukkiluiska.
import { BONE, bruteScaffold, HIDE, HIDE_DARK, IRON, LOG, LOG_DARK, LOG_END, logEnd, logPile, logWall, raggedBanner } from './brute-structures';
import { INK, shade } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, earth, pennon, PLANK, plankPile, scaffold, SIDE, skull, stake, teamTone, TIMBER, tone, WALL, type Stage, type Style } from './structures';
import { shed, shingles } from './workshops';

/** Piirretyt suunnat: itä (länsi peilattuna), etelä ja pohjoinen. */
export type DockArt = 'e' | 's' | 'n';
/** Kuvan laatikko: 3×3 ruudun telakka ja meren puolelle ulottuva laituri. Keskikohta (200, 230) on ruutujen keskellä. */
export const HARBOUR_BOX = { w: 400, h: 400, ay: 230, tiles: 400 / 78, px: 1 };

const TAR = '#4a3322';
const brute = (st: Style): boolean => st.faction === 'brute';

/** Paalu, jonka alapää on vedessä: vaahtorengas väreissä, musteella kaksi aaltoa. */
function pile(p: Pen, st: Style, x: number, top: number, foot: number): void {
  const ink = st.look === 'ink';
  if (brute(st)) { bar(p, st.look, [x, foot], [x, top], 6, LOG_DARK); logEnd(p, st.look, x, top, 4.5); }
  else bar(p, st.look, [x, foot], [x, top], 5.4, TIMBER);
  if (ink) p.line([[x - 10, foot + 2], [x - 4, foot - 1], [x + 4, foot + 2], [x + 10, foot - 1]], 1.6);
  else { p.oval(x, foot + 1, 11, 3.6, null, 2.6, 'rgba(255,255,255,.85)'); p.oval(x, foot + 3, 7, 2, 'rgba(20,60,80,.25)', 0); }
}

/** Lankku- tai tukkikansi nelikulmion sisään. across = saumat poikittain (true) vai pitkittäin. */
function deck(p: Pen, st: Style, pts: Pt[], across: boolean, n: number): void {
  const ink = st.look === 'ink', b = brute(st), [a, c, d, e] = pts;
  p.within(pts, tone(st.look, b ? LOG : PLANK), 3.2, () => {
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const u: Pt = across ? [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t] : [a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t];
      const v: Pt = across ? [e[0] + (d[0] - e[0]) * t, e[1] + (d[1] - e[1]) * t] : [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t];
      p.line([u, v], b ? 2.4 : 1.6, ink ? INK : b ? 'rgba(40,20,8,.55)' : 'rgba(80,50,24,.5)');
    }
    if (!ink) p.shape([[0, Math.max(d[1], e[1]) - 6], [400, Math.max(d[1], e[1]) - 6], [400, 400], [0, 400]], 'rgba(40,24,12,.2)', 0, INK, 0);
  }, 0.04);
}

/** Rakenteilla oleva runko luiskalla, keula oikealle. stage: köli → kaaret → lähes valmis kylki. */
function hull(p: Pen, st: Style, x0: number, x1: number, y: number, stage: Stage): void {
  const look = st.look, ink = look === 'ink', b = brute(st), len = x1 - x0, h = len * 0.26;
  const at = (u: number, v: number): Pt => { // u = perästä keulaan 0..1, v = kölistä laitaan 0..1
    const e = 2 * u - 1, keel = y - h * 0.5 * e ** 4, rail = y - h - h * 0.38 * e * e - (u > 0.5 ? h * 0.25 * e ** 3 : 0);
    const flare = v * (u > 0.5 ? 26 * e ** 3 : -14 * (-e) ** 3);
    return [x0 + len * u + flare, keel + (rail - keel) * v];
  };
  const line = (v: number, a = 0, z = 1, n = 16): Pt[] => Array.from({ length: n + 1 }, (_, i) => at(a + ((z - a) * i) / n, v));
  // Pukit kölin alla
  for (const u of [0.2, 0.5, 0.8]) { const [x, yy] = at(u, 0); bar(p, look, [x - 12, y + 14], [x, yy], 4, b ? LOG_DARK : TIMBER); bar(p, look, [x + 12, y + 14], [x, yy], 4, b ? LOG_DARK : TIMBER); }
  if (stage !== 'frame') {
    const ribs = b ? 8 : 11, top = stage === 'done' ? 0.72 : 0;
    for (let i = 0; i <= ribs; i++) { // kaaret: takimmainen kylki ensin, näkyvät rungon yli
      const u = 0.05 + (i / ribs) * 0.9, pts = [at(u, 0), at(u, 0.55), at(u, 1.06)];
      p.line(pts, 6.4, INK); p.line(pts, 3.2, tone(look, b ? BONE : '#c99b62'));
    }
    if (top) { // kylki lankutettu kolmen neljänneksen korkeudelle, joukkueen raita yläreunassa
      p.within([...line(0), ...line(top).reverse()], tone(look, b ? LOG : '#a8733f'), 3.2, () => {
        for (const v of [0.18, 0.36, 0.54]) p.line(line(v), 1.6, ink ? INK : 'rgba(40,20,8,.55)');
        p.line(line(top - 0.06), 6, teamTone(st).team);
        if (!ink) p.line(line(0.05), 9, 'rgba(30,16,8,.25)');
      }, 0.5);
    }
    const rail = line(1, 0.02, 0.98);
    p.line(rail, 5.4, INK); p.line(rail, 2.6, tone(look, b ? LOG_END : PLANK));
  }
  const keel = line(0, 0, 1);
  p.line(keel, 8, INK); p.line(keel, 4.4, tone(look, b ? LOG_DARK : TAR));
  // Keula- ja perävannas
  const stem = [at(1, 0), at(1, 0.6), at(1, 1.12)];
  p.line(stem, 8, INK); p.line(stem, 4.4, tone(look, b ? LOG_DARK : TAR));
  if (b && stage !== 'frame') { const t = stem[2]; p.shape([[t[0] - 6, t[1] + 4], [t[0] + 4, t[1] - 10], [t[0] + 12, t[1] - 2], [t[0] + 4, t[1] + 8]], tone(look, BONE), 2.2, INK, 0.3); }
  const post = [at(0, 0), at(0, 0.6), at(0, 1.1)];
  p.line(post, 7, INK); p.line(post, 3.6, tone(look, b ? LOG_DARK : TAR));
  if (!ink && stage === 'done') shade(p.c, (x0 + x1) / 2, y + 8, len * 0.45, 8, 0.25);
}

/** Nosturi: Noblella polkupyörä ja puomi, Brutella hirsipukki ja kallo. Puomi kohti (tx, ty), köyden päässä taakka. */
function crane(p: Pen, st: Style, x: number, y: number, tx: number, ty: number, load: boolean): void {
  const look = st.look, ink = look === 'ink';
  if (brute(st)) {
    for (const d of [-22, 22]) stake(p, look, x + d, y, x + d * 0.1, y - 150);
    bar(p, look, [x, y - 140], [tx, ty], 5.6, LOG);
    p.line([[x - 16, y - 60], [x + 16, y - 60]], 4.4); p.line([[x - 16, y - 60], [x + 16, y - 60]], 2, tone(look, HIDE));
    skull(p, look, x, y - 150, 0.7);
  } else {
    bar(p, look, [x, y], [x, y - 160], 6.4, TIMBER);
    bar(p, look, [x - 18, y], [x, y - 70], 4, TIMBER);
    bar(p, look, [x, y - 150], [tx, ty], 5, TIMBER);
    bar(p, look, [x, y - 104], [x + (tx - x) * 0.45, ty + (y - 150 - ty) * 0.55], 3.2, TIMBER);
    // Polkupyörä
    p.oval(x - 26, y - 34, 30, 30, null, 6, INK); p.oval(x - 26, y - 34, 30, 30, null, 2.8, tone(look, PLANK));
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI; p.line([[x - 26 + Math.cos(a) * 29, y - 34 + Math.sin(a) * 29], [x - 26 - Math.cos(a) * 29, y - 34 - Math.sin(a) * 29]], 2, ink ? INK : '#8a5f35'); }
  }
  // Köysi ja taakka: lankkunippu tai tukki
  const hang = ty + 64;
  p.line([[tx, ty], [tx, hang]], 1.8);
  if (!load) { p.line([[tx - 5, hang], [tx, hang + 6], [tx + 4, hang - 2]], 2.4); return; }
  if (brute(st)) { p.shape([[tx - 24, hang + 2], [tx + 22, hang - 2], [tx + 22, hang + 10], [tx - 24, hang + 14]], tone(look, LOG), 2.4, INK, 0.05); logEnd(p, look, tx - 24, hang + 8, 6); }
  else for (let i = 0; i < 3; i++) p.shape([[tx - 26, hang + 2 + i * 6], [tx + 24, hang - 2 + i * 6], [tx + 24, hang + 4 + i * 6], [tx - 26, hang + 8 + i * 6]], tone(look, i % 2 ? PLANK : '#c08f55'), 2, INK, 0.05);
  p.line([[tx - 18, hang], [tx, ty + 50], [tx + 16, hang - 2]], 1.4);
}

/** Vaja: Noblella ristikkotalo, jonka avoimessa kyljessä näkyy lankkuja; Brutella hirsipääty ja nahkakatto. */
function hall(p: Pen, st: Style, stage: Stage, x0: number, xm: number, x1: number, y: number, wall: number, peak: number): void {
  const look = st.look, ink = look === 'ink', t = teamTone(st);
  if (!brute(st)) {
    shed(p, look, stage, {
      x0, xm, x1, y, wall, peak, wallColor: WALL, sideColor: SIDE,
      open: () => { for (let i = 0; i < 3; i++) p.shape([[xm + 10, y - 14 - i * 9], [x1 - 12, y - 22 - i * 9], [x1 - 12, y - 16 - i * 9], [xm + 10, y - 8 - i * 9]], tone(look, i % 2 ? PLANK : '#c08f55'), 2, INK, 0.05); },
      roof: (r) => {
        shingles(p, r, ink ? null : '#b07f49', ink ? INK : 'rgba(70,40,18,.6)', 3, 8);
        p.shape([r.at(0.4, -0.1), r.at(0.66, -0.1), r.at(0.66, 1.1), r.at(0.4, 1.1)], t.roof, 2.4, INK, 0);
      },
    });
    if (stage === 'done') pennon(p, st, (x0 + xm) / 2, y - wall + 12, 0.8);
    return;
  }
  const ax = (x0 + xm) / 2, top = y - wall;
  if (stage === 'frame') {
    for (const x of [x0, xm, x1]) bar(p, look, [x, y], [x, top], 6, LOG);
    bar(p, look, [x0 - 6, top + 2], [x1 + 6, top - 6], 5.6, LOG_DARK);
    bar(p, look, [x0, top], [ax, top - peak], 4.6, LOG); bar(p, look, [xm, top], [ax, top - peak], 4.6, LOG);
    return;
  }
  p.within([[x0, y], [x0, top], [ax, top - peak], [xm, top], [xm, y + 4]], tone(look, LOG), 3.4, () => logWall(p, look, x0 - 4, top - peak, xm + 4, y + 4, 6, 'none'), 0.04);
  p.within([[xm, y + 4], [xm, top], [x1, top - 8], [x1, y - 6]], ink ? '#cdb88a' : '#3d2a1b', 3.4, () => {
    for (let i = 0; i < 2; i++) p.shape([[xm + 12, y - 10 - i * 11], [x1 - 14, y - 18 - i * 11], [x1 - 14, y - 10 - i * 11], [xm + 12, y - 2 - i * 11]], tone(look, LOG), 2.2, INK, 0.05);
  }, 0.04);
  for (const x of [xm, x1]) bar(p, look, [x, y + 2], [x, top - 4], 6, LOG_DARK);
  const roof: Pt[] = [[ax - 6, top - peak - 8], [x1 - (xm - x0) * 0.3, top - peak - 16], [x1 + 14, top - 2], [xm + 2, top + 8]];
  const shown = stage === 'done' ? roof : [roof[0], [ax + (roof[1][0] - ax) * 0.5, roof[0][1] - 4] as Pt, [xm + (x1 - xm) * 0.5, top + 3] as Pt, roof[3]];
  p.within(shown, tone(look, HIDE), 3.6, () => {
    for (let j = 1; j < 4; j++) p.line([[ax - 20, top - peak + j * 13], [x1 + 20, top - peak - 8 + j * 13]], 2, ink ? INK : HIDE_DARK);
    p.shape([[ax + 30, top - peak - 30], [ax + 60, top - peak - 30], [xm + 60, top + 30], [xm + 30, top + 30]], t.roof, 2.2, INK, 0.04);
  }, 0.08);
  bar(p, look, [ax - 2, top - peak - 6], [x0 - 10, top + 6], 5.4, LOG_DARK); bar(p, look, [ax - 2, top - peak - 6], [xm + 4, top + 8], 5.4, LOG_DARK);
  if (stage === 'done') raggedBanner(p, st, xm - 8, top - 2, 34, 0.6);
}

/** Itä: maa vasemmalla, luiska oikealle veteen, runko luiskalla. */
function east(p: Pen, st: Style, stage: Stage): void {
  const look = st.look, ink = look === 'ink', b = brute(st), done = stage === 'done';
  earth(p, look, 168, 296, 132, 56);
  // Luiska: kaksi kiskoa, poikkipuut ja paalut vedessä
  const rails: [Pt, Pt][] = [[[186, 270], [394, 290]], [[180, 300], [392, 322]]];
  for (let i = 0; i < 12; i++) {
    const t = i / 11, a: Pt = [186 + 208 * t, 270 + 20 * t], c: Pt = [180 + 212 * t, 300 + 22 * t];
    bar(p, look, [a[0] - 2, a[1] - 3], [c[0] + 2, c[1] + 3], b ? 6 : 4.4, b ? LOG_DARK : TIMBER);
  }
  for (const x of [334, 362, 390]) pile(p, st, x, 300 + (x - 330) * 0.1, 338);
  for (const [a, c] of rails) bar(p, look, a, c, b ? 7 : 5, b ? LOG : PLANK);
  if (b) for (const [a] of rails) logEnd(p, look, a[0], a[1], 5);
  hall(p, st, stage, 30, 92, 190, 300, 74, 44);
  hull(p, st, 210, 372, 282, stage);
  if (stage === 'frame') { (b ? bruteScaffold : scaffold)(p, look, 270, 316, 196, 296, 2); (b ? logPile : plankPile)(p, look, 48, 352, 3); return; }
  crane(p, st, 300, 300, 372, 120, done);
  (b ? logPile : plankPile)(p, look, 40, 354, done ? 3 : 4);
  if (done) {
    if (b) { stake(p, look, 140, 350, 144, 316); stake(p, look, 156, 352, 158, 320); }
    else banner(p, st, 150, 344, 40, 0.7);
  }
  if (!ink && done) p.oval(374, 248, 20, 4, 'rgba(255,255,255,.7)', 0);
}

/** Etelä: vaja takana, laituri edessä ja sen keskeltä jatkuva aallonmurtaja veteen. Runko lasketaan kyljittäin. */
function south(p: Pen, st: Style, stage: Stage): void {
  const look = st.look, b = brute(st), done = stage === 'done';
  earth(p, look, 200, 262, 150, 54);
  hall(p, st, stage, 40, 104, 214, 262, 70, 42);
  if (stage === 'frame') (b ? bruteScaffold : scaffold)(p, look, 270, 330, 170, 268, 2);
  else crane(p, st, 312, 274, 254, 126, done);
  // Laituri: paalut, kansi ja aallonmurtaja
  for (const x of [72, 128, 184, 240, 296, 340]) pile(p, st, x, 330, 360);
  for (const x of [164, 236]) pile(p, st, x, 366, 386);
  deck(p, st, [[166, 330], [234, 330], [240, 378], [160, 378]], true, 5);
  deck(p, st, stage === 'frame' ? [[60, 300], [200, 298], [200, 334], [56, 336]] : [[60, 300], [346, 296], [350, 330], [56, 336]], false, b ? 4 : 5);
  hull(p, st, 104, 300, 312, stage);
  if (done) { if (b) { stake(p, look, 344, 318, 346, 286); } else banner(p, st, 340, 316, 40, 0.7); }
  (b ? logPile : plankPile)(p, look, 248, 252, 2);
}

/** Pohjoinen: laituri ja runko takana veden äärellä, vaja ja nosturi edessä. */
function north(p: Pen, st: Style, stage: Stage): void {
  const look = st.look, b = brute(st), done = stage === 'done';
  // Laituri takareunassa: paalut nousevat vedestä sen takana
  for (const x of [66, 108, 150, 192, 234, 276, 318, 352]) pile(p, st, x, 104, 122);
  deck(p, st, stage === 'frame' ? [[60, 128], [230, 126], [232, 158], [56, 160]] : [[60, 128], [344, 124], [348, 156], [56, 160]], false, b ? 4 : 5);
  hull(p, st, 104, 300, 150, stage);
  earth(p, look, 180, 306, 140, 52);
  if (stage === 'frame') (b ? bruteScaffold : scaffold)(p, look, 262, 318, 220, 318, 2);
  else crane(p, st, 306, 324, 252, 164, done);
  hall(p, st, stage, 30, 88, 178, 330, 64, 40);
  (b ? logPile : plankPile)(p, look, 214, 364, stage === 'done' ? 2 : 3);
  if (done) { if (b) stake(p, look, 360, 352, 362, 318); else banner(p, st, 360, 350, 40, 0.7); }
}

/** Telakka: suunta = merenpuoleinen sivu (länsi = itä peilattuna). */
export function drawShipyard(c: Ctx, st: Style, stage: Stage, dock: DockArt): void {
  const p = new Pen(c, dock === 'e' ? 810 : dock === 's' ? 811 : 812, INK, 0.9);
  if (st.look === 'colour') shade(c, 200, dock === 'n' ? 320 : 306, 150, 24, 0.24);
  if (dock === 'e') east(p, st, stage); else if (dock === 's') south(p, st, stage); else north(p, st, stage);
  if (st.look === 'ink') return;
  // Brutella rautapantainen vesitynnyri, Noblella tervapata: pieni yksityiskohta maalla
  const [x, y] = dock === 'e' ? [116, 360] : dock === 's' ? [330, 230] : [120, 362];
  if (brute(st)) { p.shape([[x - 12, y], [x - 14, y - 26], [x + 14, y - 26], [x + 12, y]], tone(st.look, LOG), 2.6, INK, 0.1); p.line([[x - 14, y - 16], [x + 14, y - 16]], 3, IRON); }
  else { p.shape([[x - 14, y], [x - 12, y - 18], [x + 12, y - 18], [x + 14, y]], '#3a3a3a', 2.6, INK, 0.2); p.oval(x, y - 18, 12, 4, '#1e1a16', 2); p.line([[x - 8, y - 24], [x - 4, y - 34], [x + 2, y - 28]], 2, 'rgba(90,90,90,.6)'); }
}
