// Futuristic tech (radiokeskus): Noblella kiiltävä teräskupoli ja lautasantenni, Brutella niitattu romurautabunkkeri ja sarvikela. Vain art.ts käyttää tätä.
import { boulderPile, boulders, bruteScaffold, bruteSite, bruteStone, IRON, IRON_LIGHT, ironBand, LOG, LOG_DARK, logPile, raggedBanner, spikedMerlons } from './brute-structures';
import { INK, PAPER, shade } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, earth, plankPile, scaffold, site, skull, stake, stonePile, teamTone, TIMBER, tone, tusk, type Stage, type Style } from './structures';

const SIGNAL = '#38e8ff', CORE = '#c8fbff';

/** Brute Futuristic tech: niitattu rautabunkkeri, piikikäs romulautanen ja sarvinen teslamasto. */
function bruteFuturisticTech(c: Ctx, st: Style, stage: Stage): void {
  const p = new Pen(c, 816, INK, 1), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (stage === 'site') { bruteSite(p, look, 46, 86, 274, 294); return; }
  earth(p, look, 160, 224, 132, 74);
  if (!ink) shade(c, 164, 258, 122, 28, 0.34);

  const { stone, dark: rockDark } = bruteStone(st);
  const iron = tone(look, IRON), steel = tone(look, IRON_LIGHT), rust = tone(look, '#8c5a3c');
  const X = 160;

  if (stage === 'frame') {
    p.shape([[68, 238], [94, 198], [226, 198], [252, 238], [224, 270], [96, 270]], stone, 3.6, INK, 0.25);
    for (const x of [108, 160, 212]) bar(p, look, [x, 226], [x, 146], 6.4, LOG_DARK);
    ironBand(p, look, [104, 178], [216, 178], 5);
    bruteScaffold(p, look, 84, 236, 110, 246, 2, false);
    logPile(p, look, 42, 280, 2); boulderPile(p, look, 232, 280);
    return;
  }

  // Karkea kivinen ja niitattu rautajalusta kulmapiikeillä
  p.within([[62, 234], [92, 194], [228, 194], [258, 234], [230, 272], [90, 272]], stone, 3.8, () => {
    if (!ink) p.shape([[160, 192], [262, 192], [262, 276], [160, 276]], rockDark, 0, INK, 0);
    boulders(p, ink, 74, 202, 242, 264, 10);
    p.shape([[78, 228], [102, 200], [218, 200], [242, 228], [220, 254], [100, 254]], iron, 2.8, INK, 0.1);
  }, 0.2);

  // Panssaroitu, kulmikas niitattu romurautabunkkeri
  const hull: Pt[] = [[86, 222], [94, 170], [122, 148], [160, 142], [198, 148], [226, 170], [234, 222], [204, 242], [116, 242]];
  p.within(hull, iron, 3.8, () => {
    // Ruosteiset paikkapellit ja tumma varjopuoli
    p.shape([[96, 168], [134, 152], [138, 196], [92, 200]], rust, 2.2, INK, 0.04);
    if (ink) p.hatch([188, 154], [222, 234], [-14, 6], 10, 1.8);
    else p.shape([[168, 140], [238, 140], [238, 248], [168, 248]], 'rgba(20,24,30,.32)', 0, INK, 0);
    // Rautarivat ja niitit
    for (const [a, b] of [[[118, 152], [122, 238]], [[202, 152], [198, 238]]] as [Pt, Pt][]) ironBand(p, look, a, b, 4);
    // Hohtava riimu-/radioscreeni
    p.shape([[132, 204], [188, 204], [190, 222], [130, 222]], done && !ink ? SIGNAL : '#3a424a', 2.8, INK, 0.04);
    if (done && !ink) p.line([[138, 213], [148, 207], [158, 219], [168, 207], [178, 217], [184, 212]], 2.6, CORE);
  }, 0.08);
  // Sahalaitainen joukkueen panssarivyö
  p.shape([[92, 222], [116, 238], [204, 238], [228, 222], [232, 236], [204, 252], [116, 252], [88, 236]], t.roof, 3, INK, 0.06);

  if (!done) {
    bar(p, look, [160, 148], [160, 74], 6, IRON_LIGHT);
    bar(p, look, [130, 114], [190, 114], 4.6, LOG);
    bruteScaffold(p, look, 206, 248, 134, 248, 2, false);
    logPile(p, look, 44, 282, 2);
    return;
  }

  // Kallo bunkkerin rinnassa ja piikkipaalut sivuilla
  skull(p, look, 160, 174, 1.05);
  for (const [x, dx] of [[60, -8], [260, 8]]) stake(p, look, x, 266, x + dx, 226);

  // Raskas teräspalkki- ja sarvikela-teslamasto (huippu kohdassa 160, 44)
  bar(p, look, [140, 152], [156, 52], 5.6, IRON);
  bar(p, look, [180, 152], [164, 52], 5.6, IRON);
  for (const [y, w] of [[134, 18], [108, 14], [82, 10]]) {
    ironBand(p, look, [X - w - 4, y], [X + w + 4, y], 4.2);
  }
  // Kaksi valtavaa torahammasta kehystämässä huippukelaa
  tusk(p, look, 146, 68, -1, 1.1); tusk(p, look, 174, 68, 1, 1.1);

  // Piikikäs niitattu romulautanen oikealla
  const dx = 216, dy = 134;
  bar(p, look, [196, 170], [dx, dy + 14], 5.6, IRON);
  p.shape([[dx - 28, dy - 6], ...spikedMerlons(dx - 24, dx + 24, dy - 16, 4, 8), [dx + 28, dy + 6], [dx + 18, dy + 18], [dx - 18, dy + 18]], steel, 3.2, INK, 0.14);
  p.oval(dx - 2, dy + 2, 15, 10, iron, 2.2);
  p.line([[dx, dy], [dx + 18, dy - 18]], 3.2, INK);
  p.oval(dx + 19, dy - 19, 5, 5, ink ? PAPER : SIGNAL, 2.2);

  // Hohtava teslapallo ja radioaallot maston huipussa (sama kohta 160, 44)
  if (!ink) {
    const g = c.createRadialGradient(X, 44, 4, X, 44, 44);
    g.addColorStop(0, 'rgba(130,248,255,0.95)'); g.addColorStop(1, 'rgba(56,232,255,0)');
    c.fillStyle = g; c.fillRect(X - 44, 0, 88, 88);
  }
  p.oval(X, 44, 10, 10, ink ? PAPER : SIGNAL, 3.2);
  if (!ink) p.oval(X - 2, 42, 4, 4, CORE, 0);
  for (const r of [20, 32]) {
    for (const dir of [-1, 1]) {
      // Sähköisemmät, kulmikkaat signaalikaaret Brutelle
      const arc: Pt[] = [];
      for (let k = -3; k <= 3; k++) {
        const a = (k / 3) * 0.72 + (dir < 0 ? Math.PI : 0);
        const zig = k % 2 ? 3 : -2;
        arc.push([X + Math.cos(a) * (r + zig), 44 + Math.sin(a) * r * 0.85]);
      }
      p.line(arc, ink ? 2.4 : 3.2, ink ? INK : SIGNAL, 0.2);
    }
  }

  raggedBanner(p, st, 74, 198, 56, 0.76);
}

// Laatikko 320 x 320, keskikohta 160, 200
export function drawFuturisticTech(c: Ctx, st: Style, stage: Stage): void {
  if (st.faction === 'brute') { bruteFuturisticTech(c, st, stage); return; }
  const p = new Pen(c, 811, INK, 0.9), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (stage === 'site') { site(p, look, 46, 86, 274, 294); return; }
  earth(p, look, 160, 224, 128, 72);
  if (!ink) shade(c, 164, 256, 118, 28, 0.32);

  const steel = tone(look, '#b4c4ce'), dark = tone(look, '#6b7e8c'), plate = tone(look, '#dce7ee'), brass = tone(look, '#d9a93c');
  const X = 160, Y = 220;

  if (stage === 'frame') {
    p.shape([[72, 236], [100, 198], [220, 198], [248, 236], [222, 268], [98, 268]], dark, 3.4, INK, 0.2);
    for (const x of [112, 160, 208]) bar(p, look, [x, 224], [x, 146], 6, TIMBER);
    bar(p, look, [108, 178], [212, 178], 5, TIMBER);
    scaffold(p, look, 86, 236, 110, 244, 2, false);
    plankPile(p, look, 44, 278, 3);
    stonePile(p, look, 234, 278);
    return;
  }

  // Kahdeksankulmainen metallijalusta
  const base: Pt[] = [[66, 232], [96, 196], [224, 196], [254, 232], [228, 270], [92, 270]];
  p.within(base, dark, 3.6, () => {
    p.shape([[76, 226], [102, 200], [218, 200], [244, 226], [222, 254], [98, 254]], steel, 2.6, INK, 0.12);
    if (!ink) p.shape([[160, 196], [260, 196], [260, 276], [160, 276]], 'rgba(20,38,54,0.22)', 0, INK, 0);
  }, 0.15);

  // Kupolihalli jalustan päällä
  const dome: Pt[] = [[92, 220], [98, 176], [122, 152], [160, 144], [198, 152], [222, 176], [228, 220], [202, 240], [118, 240]];
  p.within(dome, plate, 3.6, () => {
    if (ink) p.hatch([188, 154], [218, 232], [-14, 6], 10, 1.8);
    else p.shape([[168, 140], [234, 140], [234, 246], [168, 246]], steel, 0, INK, 0.1);
    p.line([[116, 160], [124, 236]], 2.2, INK);
    p.line([[204, 160], [196, 236]], 2.2, INK);
    // Ikkunarivi / näyttöpaneeli
    p.shape([[134, 206], [186, 206], [188, 222], [132, 222]], done && !ink ? SIGNAL : dark, 2.6, INK, 0.06);
    if (done && !ink) p.line([[140, 214], [152, 210], [162, 218], [174, 211], [182, 214]], 2.4, CORE);
  }, 0.18);

  // Joukkueen värivyö kupolin ympärillä
  p.shape([[96, 222], [118, 238], [202, 238], [224, 222], [226, 234], [202, 250], [118, 250], [94, 234]], t.roof, 2.8, INK, 0.08);

  if (!done) {
    bar(p, look, [160, 148], [160, 74], 5, steel);
    bar(p, look, [132, 114], [188, 114], 4, TIMBER);
    scaffold(p, look, 206, 246, 134, 248, 2, false);
    plankPile(p, look, 46, 282, 3);
    return;
  }

  // Korkea radiomasto ja ristikkorakenne
  p.line([[144, 152], [158, 48]], 4.4, INK);
  p.line([[176, 152], [162, 48]], 4.4, INK);
  p.line([[144, 152], [158, 48]], 2.2, steel);
  p.line([[176, 152], [162, 48]], 2.2, steel);
  for (const [y1, y2, w1, w2] of [[140, 118, 15, 11], [118, 96, 11, 8], [96, 74, 8, 5]]) {
    p.line([[X - w1, y1], [X + w2, y2]], 2.4, INK);
    p.line([[X + w1, y1], [X - w2, y2]], 2.4, INK);
    p.line([[X - w2, y2], [X + w2, y2]], 2.4, INK);
  }

  // Parabolilautanen oikealla sivulla
  const dx = 212, dy = 132;
  bar(p, look, [196, 170], [dx, dy + 14], 5, dark);
  p.oval(dx, dy, 28, 19, plate, 3.2);
  p.oval(dx - 3, dy - 2, 16, 10, ink ? PAPER : steel, 2);
  p.line([[dx, dy], [dx + 16, dy - 18]], 2.8, INK);
  p.oval(dx + 17, dy - 19, 4.5, 4.5, ink ? PAPER : brass, 2.2);

  // Hohtava lähetinpallo ja radioaallot maston huipussa
  if (!ink) {
    const g = c.createRadialGradient(X, 44, 4, X, 44, 44);
    g.addColorStop(0, 'rgba(130,248,255,0.95)');
    g.addColorStop(1, 'rgba(56,232,255,0)');
    c.fillStyle = g;
    c.fillRect(X - 44, 0, 88, 88);
  }
  p.oval(X, 44, 9, 9, ink ? PAPER : SIGNAL, 3);
  if (!ink) p.oval(X - 2, 42, 3.5, 3.5, CORE, 0);
  for (const r of [19, 31]) {
    for (const dir of [-1, 1]) {
      const arc: Pt[] = [];
      for (let k = -3; k <= 3; k++) {
        const a = (k / 3) * 0.72 + (dir < 0 ? Math.PI : 0);
        arc.push([X + Math.cos(a) * r, 44 + Math.sin(a) * r * 0.85]);
      }
      p.line(arc, ink ? 2.4 : 3.2, ink ? INK : SIGNAL);
    }
  }

  // Lippu vasemmalla
  banner(p, st, 78, 196, 56, 0.72);
  void Y;
}
