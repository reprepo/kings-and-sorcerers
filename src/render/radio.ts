// Futuristic tech (radiokeskus): teräskupoli, lautasantenni ja korkea lähetysmasto. Vain art.ts käyttää tätä.
import { INK, PAPER, shade } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, earth, plankPile, scaffold, site, stonePile, teamTone, TIMBER, tone, type Stage, type Style } from './structures';

const SIGNAL = '#38e8ff', CORE = '#c8fbff';

// Laatikko 320 x 320, keskikohta 160, 200
export function drawFuturisticTech(c: Ctx, st: Style, stage: Stage): void {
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
