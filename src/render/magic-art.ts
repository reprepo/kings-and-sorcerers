// Loitsujen kipinät, hallinnan ja näkymättömyyden merkit sekä paneelin loitsukuvakkeet. Vain art.ts käyttää näitä.
import { haloed, INK, PALS } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';

export const VIOLET = '#8446cf', LILAC = '#d9b8ff';
const NIGHT = '#35175c';

const star = (x: number, y: number, n: number, outer: number, inner: number, turn = 0): Pt[] =>
  Array.from({ length: n * 2 }, (_, i): Pt => { const a = turn + (i / (n * 2)) * Math.PI * 2, d = i % 2 ? inner : outer; return [x + Math.sin(a) * d, y - Math.cos(a) * d]; });
const glow = (c: Ctx, x: number, y: number, r: number, color: string, a = 0.9): void => {
  const g = c.createRadialGradient(x, y, 1, x, y, r);
  g.addColorStop(0, `rgba(${color},${a})`); g.addColorStop(0.45, `rgba(${color},${a * 0.45})`); g.addColorStop(1, `rgba(${color},0)`);
  c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
};

/** Pehmeä valkoinen hohto, väri annetaan piirrettäessä. */
export const drawGlow = (c: Ctx): void => glow(c, 32, 32, 31, '255,255,255', 0.95); // 64 x 64
/** Pieni nelisakarainen tuike, valkoinen. */
export function drawSpark(c: Ctx): void { // 64 x 64
  glow(c, 32, 32, 28, '255,255,255', 0.5);
  new Pen(c, 860, '#fff', 0.2).shape(star(32, 32, 4, 27, 6), '#fff', 0, '#fff', 0);
}
/** Lentävä kipinä oikealle, kärki kohdassa 92, 24. */
export function drawBolt(c: Ctx): void { // 112 x 48
  glow(c, 88, 24, 23, '176,112,248', 0.9);
  const p = new Pen(c, 861, NIGHT, 0.5);
  p.shape([[4, 25], [38, 19], [70, 15], [92, 12], [103, 24], [92, 36], [70, 32], [44, 29]], 'rgba(150,88,232,.75)', 0, NIGHT, 0.6);
  p.shape([[30, 24], [66, 20], [90, 17], [97, 24], [90, 31], [66, 28]], '#f3e4ff', 0, NIGHT, 0.6);
}
/** Velhon pieni sininen energiaisku oikealle, kärki kohdassa 72, 20. */
export function drawEnergyBolt(c: Ctx): void { // 88 x 40
  glow(c, 66, 20, 19, '70,160,255', 0.95);
  const p = new Pen(c, 867, '#123a78', 0.4);
  p.shape([[6, 20], [34, 15], [58, 12], [72, 20], [58, 28], [34, 25]], 'rgba(58,142,240,.8)', 0, '#123a78', 0.5);
  p.shape([[34, 20], [56, 16], [67, 20], [56, 24]], '#e6f6ff', 0, '#123a78', 0.4);
}
/** Lentävä parannusloitsun hohtopallo oikealle, kärki kohdassa 92, 24. */
export function drawHealBolt(c: Ctx): void { // 112 x 48
  glow(c, 88, 24, 24, '78,230,138', 0.92);
  glow(c, 92, 24, 15, '255,244,176', 0.85);
  const p = new Pen(c, 866, '#145230', 0.5);
  p.shape([[10, 24], [44, 18], [74, 14], [93, 13], [103, 24], [93, 35], [74, 34], [44, 30]], 'rgba(78,230,138,.78)', 0, '#145230', 0.5);
  p.shape([[38, 24], [70, 19], [90, 17], [98, 24], [90, 31], [70, 29]], '#fffbe0', 0, '#145230', 0.5);
}
/** Pieni parannusristi, valkoinen (väri annetaan piirrettäessä). */
export function drawHealCross(c: Ctx): void { // 64 x 64
  glow(c, 32, 32, 28, '255,255,255', 0.55);
  new Pen(c, 867, '#fff', 0.2).shape(
    [[26, 10], [38, 10], [38, 26], [54, 26], [54, 38], [38, 38], [38, 54], [26, 54], [26, 38], [10, 38], [10, 26], [26, 26]],
    '#fff', 0, '#fff', 0,
  );
}
/** Välähdys kohteessa. */
export function drawFlash(c: Ctx): void { // 128 x 128
  glow(c, 64, 64, 62, '168,104,244', 0.7);
  const p = new Pen(c, 862, NIGHT, 0.4);
  p.shape(star(64, 64, 6, 50, 17, 0.2), '#a566ee', 2.6, NIGHT, 0); p.shape(star(64, 64, 6, 30, 11, 0.2), '#f1e2ff', 0, NIGHT, 0);
}
/** Hallitun yksikön kehä maassa. */
export function drawThrallRing(c: Ctx): void { // 128 x 80
  c.save(); c.scale(1, 0.58); glow(c, 64, 69, 62, '164,92,246', 0.75); c.restore();
  const p = new Pen(c, 863, NIGHT, 1.1);
  p.oval(64, 40, 52, 28, null, 8.5, 'rgba(53,23,92,.6)'); p.oval(64, 40, 52, 28, null, 4.6, '#c08bff');
}

/** Kierre: hallinnan tunnus. */
function spiral(p: Pen, x: number, y: number, r: number, w: number, color: string): void {
  const pts: Pt[] = [];
  for (let i = 0; i <= 22; i++) { const a = i * 0.52, d = r * (0.08 + 0.92 * (i / 22)); pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d]); }
  p.line(pts, w, color); p.line([...pts].reverse(), w, color);
}
export function drawMindBadge(c: Ctx): void { // 64 x 64
  const p = new Pen(c, 864, NIGHT, 0.5);
  p.oval(32, 32, 22, 22, VIOLET, 3.6); spiral(p, 31, 32, 15, 4, '#f6eaff');
}
/** Puhekupla, jonka sisään piirretään joukko, jolta valejoukko näyttää. */
export function drawLooksBadge(c: Ctx): void { // 96 x 96, kuplan keskikohta 48, 42
  const p = new Pen(c, 865, '#33200f', 0.8);
  p.shape([[48, 5], [74, 9], [91, 25], [92, 50], [80, 70], [66, 77], [73, 92], [50, 80], [26, 76], [8, 60], [4, 36], [16, 14]], '#fbf3d9', 4.4, '#33200f', 0.75);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; p.line([[48 + Math.cos(a) * 37, 42 + Math.sin(a) * 30], [48 + Math.cos(a + 0.28) * 37, 42 + Math.sin(a + 0.28) * 30]], 2.4, 'rgba(150,90,40,.75)'); }
}

// ---- Paneelin kuvakkeet ---- (laatikko 128 x 128)

export type MagicIcon = 'mana' | 'mindControl' | 'cloak' | 'heal' | 'fireball' | 'quill' | 'hammer' | 'clock';
export const MAGIC_ICONS: readonly MagicIcon[] = ['mana', 'mindControl', 'cloak', 'heal', 'fireball', 'quill', 'hammer', 'clock'];
const hood: Pt[] = [[64, 20], [84, 32], [90, 54], [84, 68], [104, 84], [112, 110], [64, 116], [16, 110], [24, 84], [44, 68], [38, 54], [44, 32]];
const seal = (p: Pen, fill: string, edge: string): void => { p.oval(64, 64, 56, 56, fill, 7, INK); p.oval(64, 64, 48, 48, null, 3, edge); };

export function drawIcon(c: Ctx, what: MagicIcon): void {
  const p = new Pen(c, 870, INK, 0.7);
  if (what === 'mana') {
    p.within([[64, 6], [80, 34], [100, 62], [102, 88], [86, 112], [64, 120], [42, 112], [26, 88], [28, 62], [48, 34]], '#3f95e4', 6.5, () => {
      p.oval(58, 78, 34, 36, '#63bdf8'); p.oval(48, 70, 11, 20, '#c9f0ff', 0, INK, 0.35);
    }, 0.75);
    p.shape(star(78, 92, 4, 17, 5), '#ffffff', 0, INK, 0);
  } else if (what === 'mindControl') { // silmä, jonka iiris on kierre
    seal(p, VIOLET, LILAC);
    p.within([[18, 66], [38, 44], [64, 36], [90, 44], [110, 66], [90, 86], [64, 94], [38, 86]], '#fff8ff', 5, () => { p.oval(64, 65, 25, 25, '#b27bf5', 3.4); spiral(p, 64, 65, 19, 5, NIGHT); }, 0.8);
    for (const [x, y, u, v] of [[34, 38, 26, 27], [64, 28, 64, 14], [94, 38, 102, 27]]) p.line([[x, y], [u, v]], 5.5, LILAC);
  } else if (what === 'cloak') {
    seal(p, '#27456f', '#9fd8ff');
    c.save(); c.beginPath(); c.arc(64, 64, 46, 0, 7); c.clip();
    glow(c, 64, 68, 58, '140,216,255', 0.75);
    p.shape(hood, 'rgba(20,44,84,.55)', 0, INK, 0.5);
    c.setLineDash([11, 8]); c.lineWidth = 5.5; c.strokeStyle = '#e9fbff'; c.lineJoin = 'round'; c.beginPath();
    hood.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.stroke(); c.setLineDash([]);
    c.restore();
    for (const [x, y, r] of [[34, 42, 11], [96, 52, 9], [84, 96, 8]]) p.shape(star(x, y, 4, r, r * 0.26), '#ffffff', 0, INK, 0);
  } else if (what === 'heal') { // säteilevä parannusristi sinetissä
    seal(p, '#1b5e3c', '#b7f5be');
    c.save(); c.beginPath(); c.arc(64, 64, 46, 0, 7); c.clip();
    glow(c, 64, 64, 46, '78,230,138', 0.85);
    glow(c, 64, 62, 28, '255,244,176', 0.7);
    const cross: Pt[] = [
      [53, 30], [75, 30], [75, 53], [98, 53], [98, 75], [75, 75],
      [75, 98], [53, 98], [53, 75], [30, 75], [30, 53], [53, 53],
    ];
    p.within(cross, '#52e892', 5.2, () => {
      glow(c, 64, 60, 32, '255,246,184', 0.9);
      p.shape(
        [[58, 36], [70, 36], [70, 58], [92, 58], [92, 70], [70, 70], [70, 92], [58, 92], [58, 70], [36, 70], [36, 58], [58, 58]],
        '#fff8d6', 0, INK, 0,
      );
    }, 0.65);
    c.restore();
    for (const [x, y, r, col] of [[36, 38, 10, '#fff9d6'], [92, 36, 8, '#c8ffdc'], [38, 92, 7, '#c8ffdc'], [90, 90, 9, '#fff9d6']] as const) {
      p.shape(star(x, y, 4, r, r * 0.28), col, 0, INK, 0);
    }
  } else if (what === 'fireball') { // hehkuva tulipallo sinetissä
    seal(p, '#5e140a', '#ffd27a');
    c.save(); c.beginPath(); c.arc(64, 64, 46, 0, 7); c.clip();
    glow(c, 64, 68, 46, '248,108,22', 0.95);
    glow(c, 58, 52, 32, '232,68,12', 0.75);
    glow(c, 74, 56, 28, '255,134,24', 0.7);
    const f1 = c.createRadialGradient(64, 72, 6, 64, 62, 42);
    f1.addColorStop(0, '#fffce0'); f1.addColorStop(0.32, '#ffd354'); f1.addColorStop(0.68, '#f06214'); f1.addColorStop(1, 'rgba(140,20,4,0)');
    c.fillStyle = f1; c.beginPath();
    [[64, 16], [76, 36], [90, 28], [88, 52], [98, 68], [88, 92], [64, 102], [40, 92], [30, 68], [40, 50], [38, 28], [52, 36]].forEach(([x, y], i, a) => {
      const [nx, ny] = a[(i + 1) % a.length];
      if (i === 0) c.moveTo((x + nx) / 2, (y + ny) / 2); else c.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    });
    c.closePath(); c.fill();
    glow(c, 64, 72, 22, '255,252,220', 0.95);
    for (const [x, y, r] of [[38, 36, 6], [90, 38, 5], [46, 26, 4]]) glow(c, x, y, r, '255,232,160', 0.9);
    c.restore();
  } else if (what === 'clock') { // taskukello: messinkikehä ja vesivärillä sivelty taulu, luettava myös 15 pikselin koossa
    p.oval(64, 12, 11, 9, '#d8a53c', 7);
    p.oval(64, 70, 54, 54, '#d8a53c', 8);
    p.within(Array.from({ length: 12 }, (_, i): Pt => { const a = (i / 12) * 6.283; return [64 + Math.cos(a) * 39, 70 + Math.sin(a) * 39]; }), '#f6e7c1', 4, () => {
      glow(c, 48, 52, 34, '255,252,236', 0.9); // vesiväri: vaalea läikkä ja alareunaan kertynyt pigmentti
      glow(c, 84, 98, 34, '176,112,44', 0.6);
      glow(c, 46, 102, 22, '190,132,62', 0.4);
    });
    for (const [x, y, u, v] of [[64, 35, 64, 41], [99, 70, 93, 70], [64, 105, 64, 99], [29, 70, 35, 70]]) p.line([[x, y], [u, v]], 5);
    p.line([[64, 71], [63, 58], [64, 46]], 8.5); p.line([[63, 70], [72, 75], [81, 80]], 8.5); p.oval(64, 70, 5.5, 5.5, INK);
  } else if (what === 'quill') {
    p.within([[34, 92], [36, 62], [52, 36], [78, 16], [112, 6], [110, 36], [94, 66], [68, 86], [46, 96]], '#fbf5e2', 6, () => p.shape([[88, 0], [128, 0], [128, 50], [104, 44]], '#3f74bd', 0, INK, 0.3), 0.65);
    p.line([[12, 120], [34, 96], [62, 64], [98, 22]], 6.5); for (const [x, y, u, v] of [[48, 80, 70, 78], [62, 64, 86, 58], [76, 47, 98, 38]]) p.line([[x, y], [u, v]], 3.4);
    p.oval(17, 115, 5, 5, INK); p.line([[24, 119], [52, 114], [74, 120], [104, 113]], 5);
  } else {
    haloed(c, 'own', (f) => {
      const q = new Pen(f, 871, INK, 0.5), k = PALS.own;
      f.translate(64, 64); f.rotate(0.62);
      q.line([[0, 56], [0, -20]], 19, INK); q.line([[0, 54], [0, -20]], 10.5, k.wood);
      q.shape([[-34, -48], [30, -48], [38, -38], [38, -22], [30, -14], [-34, -14]], k.steel, 6.5, INK, 0.1); q.line([[-27, -40], [26, -40]], 5, '#ffffff');
    });
  }
}
