// Mana fountain: kivinen allas, jossa on hohtavaa sinistä vettä. Noblella sileä marmorilähde, Brutella riimukivikehä. Vain art.ts käyttää tätä.
import { boulderPile, bruteScaffold, bruteSite, bruteStone, logPile, raggedBanner } from './brute-structures';
import { INK, PAPER, shade } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { banner, bar, earth, pennon, plankPile, scaffold, site, skull, stonePile, teamTone, TIMBER, tone, type Stage, type Style } from './structures';

const DEEP = '#2f7fd0', WATER = '#54b4f2', PALE = '#c4f1ff';

// Laatikko 256 x 256, keskikohta 128, 150
export function drawManaFountain(c: Ctx, st: Style, stage: Stage): void {
  const brute = st.faction === 'brute', p = new Pen(c, brute ? 735 : 730, INK, 0.9), { look } = st, ink = look === 'ink', t = teamTone(st), done = stage === 'done';
  if (stage === 'site') { (brute ? bruteSite : site)(p, look, 36, 62, 220, 238); return; }
  earth(p, look, 128, 180, 106, 60);
  if (!ink) shade(c, 130, 212, 100, 24, 0.3);
  const bs = bruteStone(st);
  const stone = brute ? bs.stone : tone(look, '#ddd5c4'), dark = brute ? bs.dark : tone(look, '#b9ad97'), gold = tone(look, '#eebf3f');
  const X = 128, Y = 178, R = 92, K = 0.46; // altaan keskikohta, säde ja litistys
  const ring = (r: number, y: number, n = 24, a0 = 0, a1 = Math.PI * 2): Pt[] => Array.from({ length: n + 1 }, (_, i): Pt => { const a = a0 + ((a1 - a0) * i) / n; return [X + Math.cos(a) * r, y + Math.sin(a) * r * K]; });
  const disc = (r: number, y: number): Pt[] => ring(r, y).slice(0, -1);
  /** Altaan reunakivet takaa tai edestä. Brutella karkeat lohkareet, Noblella tasaiset kivet. */
  const rim = (a0: number, a1: number, n: number): void => {
    const top = ring(R, Y, n, a0, a1), low = ring(R, Y + 26, n, a0, a1);
    for (let i = 0; i < n; i++) {
      if (brute) {
        const j = (i % 2 ? -5 : 4);
        p.shape([[top[i][0], top[i][1] + j], [top[i + 1][0], top[i + 1][1] - j * 0.6], [low[i + 1][0], low[i + 1][1] + 2], [low[i][0], low[i][1] - 2]], i % 2 ? stone : dark, 2.8, INK, 0.35);
      } else p.shape([top[i], top[i + 1], low[i + 1], low[i]], i % 2 ? stone : dark, 2.6, INK, 0.05);
    }
  };

  if (stage === 'frame') { // kaivettu allas, ensimmäiset reunakivet ja telineet
    p.shape(disc(80, Y + 6), ink ? '#d3bf90' : '#7d5c38', 3, INK, 0.8); p.shape(disc(62, Y + 12), ink ? '#c4ad7c' : '#5f4429', 0, INK, 0.8);
    rim(0.15, 1.9, brute ? 6 : 7);
    for (const [x, y] of [[50, 170], [62, 152], [196, 154]]) p.shape([[x - 11, y + 8], [x - 11, y - 8], [x + 11, y - 9], [x + 12, y + 8]], stone, 2.8, INK, brute ? 0.4 : 0.12);
    p.within([[110, 186], [112, 146], [144, 146], [146, 186]], stone, 3.2, () => { p.line([[106, 166], [150, 166]], 2, INK); p.line([[126, 144], [126, 166]], 2, INK); }, brute ? 0.3 : 0.05);
    if (brute) { bruteScaffold(p, look, 88, 168, 108, 206, 2, false); logPile(p, look, 30, 234, 2); boulderPile(p, look, 184, 234); }
    else { scaffold(p, look, 88, 168, 108, 206, 2, false); plankPile(p, look, 34, 234, 3); stonePile(p, look, 186, 234); }
    return;
  }

  // Altaan takareuna ja vesi
  if (done && !ink) { const g = c.createRadialGradient(X, Y - 10, 20, X, Y - 10, 112); g.addColorStop(0, 'rgba(110,205,255,.55)'); g.addColorStop(1, 'rgba(110,205,255,0)'); c.fillStyle = g; c.fillRect(0, 40, 256, 200); }
  p.shape(disc(R, Y), stone, 3.8, INK, 0.9);
  p.within(disc(R - 15, Y + 1), done ? (ink ? '#dfe3cf' : DEEP) : ink ? '#cdb88a' : '#6f6355', 3.2, () => {
    if (!done) { if (ink) p.hatch([70, 172], [180, 172], [-6, 12], 12, 1.6); else p.oval(X, Y + 14, 66, 22, '#8b7d6b'); return; }
    if (!ink) { p.oval(X, Y + 8, 66, 25, WATER); p.oval(X, Y + 10, 42, 15, '#8fdcff'); }
    for (const [x, y, w] of [[66, 176, 18], [84, 192, 20], [150, 198, 22], [172, 180, 18], [118, 204, 16]]) p.line([[x, y], [x + w * 0.3, y - 4], [x + w * 0.65, y + 1], [x + w, y - 3]], ink ? 2 : 3, ink ? INK : PALE);
  }, 0.9);

  // Pylväs ja yläallas
  const bowl = 108;
  if (brute) p.within([[108, 192], [112, 160], [106, 134], [114, 112], [144, 112], [151, 136], [144, 162], [150, 192]], stone, 3.6, () => {
    if (ink) p.hatch([140, 118], [142, 186], [-12, 5], 8, 1.7); else p.shape([[134, 100], [130, 200], [160, 200], [160, 100]], dark, 0, INK, 0.2);
    p.line([[116, 128], [128, 140], [120, 152], [132, 164]], 2.4, done && !ink ? PALE : INK); // riimuhalkeama
  }, 0.3);
  else p.within([[106, 194], [112, 182], [118, 168], [118, 116], [140, 116], [140, 168], [146, 182], [152, 194]], stone, 3.6, () => {
    if (ink) p.hatch([138, 122], [140, 186], [-10, 4], 8, 1.7); else p.shape([[132, 100], [132, 200], [160, 200], [160, 100]], dark, 0, INK, 0);
    p.line([[108, 170], [150, 170]], 5, gold);
  }, 0.2);
  if (!done) {
    rim(0.0, Math.PI, brute ? 9 : 11);
    bar(p, look, [128, 112], [128, 70], 4, TIMBER); bar(p, look, [92, 86], [164, 80], 4, TIMBER); p.line([[100, 86], [104, 112]], 2.4, INK); p.line([[156, 82], [152, 112]], 2.4, INK); // nostopuu
    p.shape([[98, 110], [92, 98], [164, 97], [158, 110], [146, 120], [112, 120]], stone, 3.2, INK, brute ? 0.35 : 0.2);
    if (brute) { bruteScaffold(p, look, 168, 214, 104, 214, 2, false); logPile(p, look, 28, 236, 2); }
    else { scaffold(p, look, 168, 214, 104, 214, 2, false); plankPile(p, look, 30, 236, 3); }
    return;
  }
  // Valuva vesi: sivuilta yläaltaasta alas
  const fall = (x0: number, x1: number, y0: number, y1: number, w: number): void => {
    const m: Pt[] = [[x0, y0], [x0 + (x1 - x0) * 0.7, y0 + 6], [x1, y0 + 28], [x1 + (x1 - x0) * 0.08, y1]];
    p.line(m, w + 5, ink ? INK : '#1f5f9e'); p.line(m, w, ink ? PAPER : WATER); p.line(m, w * 0.36, ink ? PAPER : PALE);
    p.oval(x1, y1 + 2, w * 1.1, w * 0.5, ink ? PAPER : '#eafaff', 1.6);
  };
  fall(94, 80, bowl - 4, 184, 11); fall(162, 176, bowl - 4, 184, 11);
  p.shape([[82, bowl - 10], [92, bowl + 8], [110, bowl + 17], [146, bowl + 17], [164, bowl + 8], [174, bowl - 10]], stone, 3.6, INK, 0.5);
  if (!brute) p.line([[90, bowl + 3], [112, bowl + 12], [144, bowl + 12], [166, bowl + 3]], 4, gold);
  else for (const x of [100, 118, 137, 155]) p.line([[x, bowl - 1], [x + 3, bowl + 11]], 2.2, INK);
  p.shape(disc(46, bowl - 10), stone, 3.4, INK, 0.9); p.oval(X, bowl - 9, 37, 13, ink ? '#dfe3cf' : WATER, 2.8); if (!ink) p.oval(X - 4, bowl - 10, 20, 6, PALE);

  // Hehkuva kristalli yläaltaan päällä
  if (!ink) { const g = c.createRadialGradient(X, 62, 6, X, 62, 50); g.addColorStop(0, 'rgba(190,240,255,.95)'); g.addColorStop(1, 'rgba(110,200,255,0)'); c.fillStyle = g; c.fillRect(X - 50, 12, 100, 100); }
  if (brute) { // kaksi syöksyhammasta pitelee kristallia
    for (const d of [-1, 1]) p.shape([[X + d * 30, bowl - 8], [X + d * 42, bowl - 34], [X + d * 33, bowl - 62], [X + d * 22, bowl - 72], [X + d * 27, bowl - 44], [X + d * 19, bowl - 10]], tone(look, '#f3e8cb'), 3, INK, 0.6);
  } else for (const d of [-1, 1]) { p.line([[X + d * 10, bowl - 10], [X + d * 25, bowl - 26], [X + d * 24, bowl - 50], [X + d * 12, bowl - 64]], 8, INK); p.line([[X + d * 10, bowl - 10], [X + d * 25, bowl - 26], [X + d * 24, bowl - 50], [X + d * 12, bowl - 63]], 3.8, gold); }
  const cy = 62;
  p.within([[X, cy - 34], [X + 15, cy - 10], [X + 13, cy + 12], [X, cy + 31], [X - 13, cy + 12], [X - 15, cy - 10]], ink ? PAPER : '#6cc9ff', 3.4, () => {
    if (!ink) { p.shape([[X, cy - 36], [X + 3, cy], [X, cy + 34], [X + 22, cy + 12], [X + 22, cy - 12]], DEEP, 0, INK, 0); p.shape([[X - 2, cy - 28], [X - 10, cy - 8], [X - 5, cy + 2]], '#f2fdff', 0, INK, 0.2); }
    p.line([[X - 16, cy - 9], [X + 3, cy - 3], [X + 16, cy - 9]], 1.8, INK); p.line([[X + 3, cy - 3], [X, cy + 32]], 1.8, INK);
  }, 0.04);

  // Altaan etureuna, joukkueen värit ja factionin koristeet
  rim(0.02, Math.PI - 0.02, 12);
  p.line(ring(R, Y, 24, 0.02, Math.PI - 0.02), 3.4, INK);
  if (brute) {
    skull(p, look, X, 236, 1.25);
    for (const [x, y, h] of [[34, 200, 62], [222, 200, 56]]) { // pystykivet
      p.within([[x - 15, y + 16], [x - 14, y - h + 14], [x - 3, y - h], [x + 11, y - h + 10], [x + 15, y + 16]], stone, 3.4, () => { if (!ink) p.shape([[x + 3, y - h - 4], [x + 5, y + 20], [x + 24, y + 20], [x + 24, y - h]], dark, 0, INK, 0); }, 0.35);
      p.shape([[x - 12, y - h + 24], [x + 12, y - h + 22], [x + 10, y - 8], [x + 1, y + 2], [x - 10, y - 8]], t.roof, 2.8, INK, 0.1); p.line([[x - 4, y - h + 30], [x + 4, y - h + 38], [x - 4, y - h + 46]], 2.6, ink ? INK : PALE);
    }
  } else {
    for (const a of [0.52, 1.18, 1.96, 2.62]) { const x = X + Math.cos(a) * R, y = Y + Math.sin(a) * R * K; p.shape([[x - 8, y + 1], [x + 8, y + 1], [x + 8, y + 15], [x, y + 23], [x - 8, y + 15]], t.roof, 2.6, INK, 0.05); p.oval(x, y + 9, 3, 3, gold, 1.6); }
    pennon(p, st, 40, 190, 1); pennon(p, st, 216, 190, 1);
  }
  if (brute) raggedBanner(p, st, 222, 146, 44, 0.72); else banner(p, st, 36, 176, 64, 0.7);
}
