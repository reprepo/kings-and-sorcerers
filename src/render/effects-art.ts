// Ammukset, räjähdykset ja maakohoumat. Vain art.ts käyttää näitä.
import { INK } from './drawings';
import { Pen, rand, type Ctx, type Pt } from './pen';

function star(r: () => number, n: number, x: number, y: number, inner: number, outer: number, vary: number): Pt[] {
  return Array.from({ length: n * 2 }, (_, i): Pt => { const a = (i / (n * 2)) * Math.PI * 2, d = i % 2 ? inner * (0.9 + r() * 0.2) : outer * (1 - r() * vary); return [x + Math.cos(a) * d, y + Math.sin(a) * d]; });
}
/** Räjähdyksen leimahdus. */
export function drawBlast(c: Ctx, v: number): void { // 192 x 192
  const r = rand(800 + v), p = new Pen(c, 800 + v, '#5b1f0e', 0.8);
  p.shape(star(r, 11, 96, 96, 50, 92, 0.3), '#e4541f', 5, '#5b1f0e', 0);
  p.shape(star(r, 10, 96, 96, 37, 68, 0.25), '#fba62f', 0, INK, 0); p.shape(star(r, 9, 96, 96, 22, 44, 0.2), '#fff3bd', 0, INK, 0);
}
/** Maasta sinkoavat kokkareet. */
export function drawClods(c: Ctx): void { // 192 x 144, maa kohdassa 96, 120
  const r = rand(811), p = new Pen(c, 811, INK, 0.4);
  for (let i = 0; i < 17; i++) {
    const a = -Math.PI * (0.06 + 0.88 * (i / 16)), d = 46 + r() * 44, x = 96 + Math.cos(a) * d, y = 118 + Math.sin(a) * d, s = 4.5 + r() * 6;
    p.shape([[x - s, y + s * 0.4], [x - s * 0.3, y - s], [x + s, y - s * 0.4], [x + s * 0.7, y + s * 0.9]], ['#8a6238', '#6f4c2a', '#b08a58'][i % 3], 2.4, INK, 0.15);
  }
}
export function drawScorch(c: Ctx): void { // 192 x 128
  const r = rand(812), g = c.createRadialGradient(96, 96, 6, 96, 96, 90);
  c.save(); c.scale(1, 0.667);
  g.addColorStop(0, 'rgba(42,28,16,.78)'); g.addColorStop(0.5, 'rgba(58,40,22,.5)'); g.addColorStop(1, 'rgba(70,50,28,0)');
  c.fillStyle = g; c.beginPath();
  star(r, 13, 96, 96, 52, 92, 0.4).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.fill(); c.restore();
}
export function drawBall(c: Ctx, what: 'cannon' | 'stone' | 'bomb'): void { // 64 x 64, keskellä 32, 36
  const p = new Pen(c, 820, '#23180f', 0.5);
  if (what === 'stone') {
    p.shape([[10, 40], [14, 22], [27, 13], [44, 16], [55, 30], [52, 47], [38, 57], [20, 54]], '#b1a48e', 4, '#23180f', 0.45);
    p.shape([[38, 18], [54, 30], [51, 46], [38, 55], [42, 38]], '#8b7e6b', 0, INK, 0.4); p.line([[20, 28], [29, 21]], 4, '#d8cdb8'); p.line([[24, 40], [32, 46], [38, 42]], 2.4);
    return;
  }
  const R = what === 'bomb' ? 22 : 17;
  if (what === 'bomb') { // evät ja palava sytytyslanka
    p.shape([[18, 20], [12, 4], [24, 9], [32, 3], [40, 9], [52, 4], [46, 20]], '#c08a4e', 3.4, '#23180f', 0.1);
  }
  p.oval(32, 36, R, R, '#3c3b42', 4); p.oval(32 + R * 0.28, 36 + R * 0.3, R * 0.55, R * 0.5, '#2c2a30'); p.oval(32 - R * 0.36, 36 - R * 0.36, R * 0.26, R * 0.2, '#e8edf0');
  if (what === 'bomb') p.line([[16, 38], [32, 43], [48, 38]], 4, '#c8432e');
}
/** Lentävä tulipallo oikealle, pää kohdassa 66, 32. */
export function drawFireball(c: Ctx): void { // 96 x 64
  const g = c.createRadialGradient(66, 32, 4, 66, 32, 30);
  g.addColorStop(0, 'rgba(255,214,96,.9)'); g.addColorStop(0.5, 'rgba(244,104,28,.55)'); g.addColorStop(1, 'rgba(220,60,16,0)');
  c.fillStyle = g; c.fillRect(32, 0, 64, 64);
  const p = new Pen(c, 825, '#5b1f0e', 0.6);
  p.shape([[4, 34], [24, 21], [16, 15], [46, 13], [68, 12], [86, 22], [90, 32], [86, 42], [68, 52], [46, 51], [18, 49], [28, 41]], '#e4541f', 3.6, '#5b1f0e', 0);
  p.shape([[24, 32], [46, 20], [68, 18], [82, 26], [83, 32], [82, 38], [68, 46], [46, 44]], '#fba62f', 0, INK, 0);
  p.oval(67, 32, 12, 10, '#fff4c4');
}
/** Tykin suuliekki oikealle, suu kohdassa 8, 40. */
export function drawMuzzle(c: Ctx): void { // 112 x 80
  const p = new Pen(c, 830, '#5b1f0e', 0.6);
  p.shape([[6, 34], [34, 26], [52, 8], [58, 26], [92, 20], [78, 36], [108, 42], [78, 48], [90, 64], [58, 54], [50, 72], [34, 54], [6, 46]], '#f0701f', 4, '#5b1f0e', 0);
  p.shape([[8, 37], [40, 32], [54, 24], [58, 34], [82, 40], [58, 47], [52, 56], [38, 48], [8, 44]], '#ffe78c', 0, INK, 0);
}

/** Pala M.O.L.E:n kohoumaa, kulkusuunta vaakaan. Päissä ei ole ääriviivaa, joten palat sulautuvat yhteen. */
export function drawTrail(c: Ctx, v: number): void { // 112 x 72, keskikohta 56, 38
  const r = rand(840 + v), p = new Pen(c, 840 + v, '#4a3018', 0.7), dark = '#6b4a27';
  c.fillStyle = 'rgba(50,34,14,.2)'; c.beginPath(); c.ellipse(57, 50, 52, 14, 0, 0, 7); c.fill();
  const up: Pt[] = [], down: Pt[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8, k = Math.sin(Math.PI * (0.14 + t * 0.72)); up.push([5 + t * 102, 40 - k * (21 + r() * 8)]); down.push([5 + t * 102, 40 + k * (11 + r() * 5)]); }
  p.within([...up, ...[...down].reverse()], '#a37b4a', 0, () => {
    p.shape([[0, 46], [30, 42], [60, 45], [112, 42], [112, 72], [0, 72]], '#7f5d35', 0, INK, 0.6);
    p.shape([[12, 30], [34, 21], [66, 21], [98, 29], [70, 28], [36, 29]], '#c9a26c', 0, INK, 0.6);
  }, 0.6);
  p.line(up.slice(1, 8), 3.4, '#5d4122'); p.line(down.slice(1, 8), 2.6, '#5d4122');
  // Halkeama harjalla ja irtokokkareita
  const y = 32 + r() * 6; p.line([[30 + r() * 10, y], [46, y + 5], [58, y - 2], [74 + r() * 8, y + 4]], 2.6, dark); if (v) p.line([[50, y + 3], [46, y + 12]], 2, dark);
  for (let i = 0; i < 6; i++) { const x = 12 + r() * 88, Y = i % 2 ? 52 + r() * 9 : 13 + r() * 8, s = 3.4 + r() * 3; p.shape([[x - s, Y + s * 0.5], [x - s * 0.3, Y - s], [x + s, Y - s * 0.2], [x + s * 0.5, Y + s * 0.6]], i % 3 ? '#96703f' : '#b88f5c', 2, '#5d4122', 0.2); }
}
/** Naamio: merkki vakoojan omistajalle. */
export function drawMask(c: Ctx): void { // 64 x 64
  const p = new Pen(c, 850, '#33200f', 0.5);
  p.oval(32, 32, 26, 26, '#f7ecc9', 4.2);
  p.shape([[10, 26], [20, 22], [32, 27], [44, 22], [54, 26], [52, 37], [43, 42], [34, 36], [30, 36], [21, 42], [12, 37]], '#2d3350', 2.6, '#1d1620', 0.5);
  p.oval(22, 31, 5, 3.8, '#fffdf0'); p.oval(42, 31, 5, 3.8, '#fffdf0');
}
