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
/** Pehmeä hehkuva ympyrä. */
function rad(c: Ctx, x: number, y: number, r: number, stops: readonly [number, string][]): void {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  for (const [k, col] of stops) g.addColorStop(k, col);
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
}
/** Lentävä realistinen tulipallo oikealle, pää kohdassa 116, 48. Kolme elävää liekkikehystä. */
export function drawFireball(c: Ctx, v: number): void { // 160 x 96
  const r = rand(825 + v * 17);
  // Lämpöhohde pään ympärillä ja pitkä pyrstöhehku
  rad(c, 114, 48, 44, [[0, 'rgba(255,155,40,.65)'], [0.42, 'rgba(235,68,12,.34)'], [0.75, 'rgba(170,24,4,.12)'], [1, 'rgba(140,12,0,0)']]);
  c.save(); c.translate(78, 48); c.scale(2.1, 0.72);
  rad(c, 0, 0, 34, [[0, 'rgba(245,88,16,.48)'], [0.55, 'rgba(190,34,6,.22)'], [1, 'rgba(120,10,0,0)']]);
  c.restore();

  // Pehmeät, taaksepäin repeytyvät liekkikielet (tummanpunainen -> kirkas oranssi)
  for (let i = 0; i < 9; i++) {
    const k = i / 8, x = 22 + k * 90 + (r() - 0.5) * 8;
    const spread = (1 - k * 0.65) * 15, y = 48 + (r() - 0.5) * 2 * spread;
    const rx = 14 + (1 - k * 0.4) * 18 + r() * 8, ry = 6 + k * 9 + r() * 5;
    c.save(); c.translate(x, y); c.rotate((48 - y) * 0.015 + (r() - 0.5) * 0.25); c.scale(rx / 20, ry / 20);
    rad(c, 0, 0, 20, k > 0.55
      ? [[0, 'rgba(255,175,46,.82)'], [0.45, 'rgba(238,76,12,.68)'], [0.8, 'rgba(155,22,4,.32)'], [1, 'rgba(90,8,0,0)']]
      : [[0, 'rgba(235,88,14,.62)'], [0.5, 'rgba(175,28,6,.42)'], [0.85, 'rgba(95,12,4,.16)'], [1, 'rgba(60,8,4,0)']]);
    c.restore();
  }

  // Terävämpi, pyörteinen liekkirunko
  const flame = (len: number, w: number, shift: number): Pt[] => {
    const pts: Pt[] = [[138 - shift, 48]];
    for (let i = 1; i <= 7; i++) {
      const k = i / 7, x = 136 - shift - k * len;
      const env = Math.sin(Math.pow(k, 0.55) * Math.PI) * w * (1 - 0.25 * k);
      pts.push([x, 48 - env - (r() - 0.35) * w * 0.45]);
    }
    pts.push([136 - shift - len - 8, 48 + (r() - 0.5) * 10]);
    for (let i = 7; i >= 1; i--) {
      const k = i / 7, x = 136 - shift - k * len;
      const env = Math.sin(Math.pow(k, 0.55) * Math.PI) * w * (1 - 0.25 * k);
      pts.push([x, 48 + env + (r() - 0.35) * w * 0.45]);
    }
    return pts;
  };
  const fillFlame = (pts: Pt[], stops: readonly [number, string][]): void => {
    const g = c.createLinearGradient(16, 48, 138, 48);
    for (const [k, col] of stops) g.addColorStop(k, col);
    c.fillStyle = g; c.beginPath();
    pts.forEach(([x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length], mx = (x + nx) / 2, my = (y + ny) / 2;
      if (i === 0) c.moveTo(mx, my); else c.quadraticCurveTo(x, y, mx, my);
    });
    c.closePath(); c.fill();
  };
  fillFlame(flame(114, 21, 0), [[0, 'rgba(130,18,4,0)'], [0.22, 'rgba(195,36,6,.72)'], [0.62, 'rgba(245,96,16,.92)'], [0.9, 'rgba(255,168,38,.95)'], [1, 'rgba(255,216,105,.9)']]);
  fillFlame(flame(76, 13, 3), [[0, 'rgba(240,86,12,0)'], [0.3, 'rgba(255,148,26,.85)'], [0.72, 'rgba(255,214,82,.96)'], [1, 'rgba(255,248,205,.98)']]);

  // Valkohehkuinen ydin ja etureunan kirkas paineaalto
  c.save(); c.translate(117, 48); c.scale(1.25, 0.92);
  rad(c, 0, 0, 17, [[0, 'rgba(255,255,250,1)'], [0.38, 'rgba(255,246,196,.95)'], [0.7, 'rgba(255,186,54,.65)'], [1, 'rgba(255,110,16,0)']]);
  c.restore();

  // Irtoavia hehkuvia kipinöitä vanassa
  for (let i = 0; i < 11; i++) {
    const x = 14 + r() * 94, y = 48 + (r() - 0.5) * 44, sz = 1.4 + r() * 2.4;
    rad(c, x, y, sz * 2.1, [[0, '#fff7d4'], [0.45, 'rgba(255,156,36,.85)'], [1, 'rgba(255,80,10,0)']]);
  }
}
/** Tulipallon realistinen, pyörteinen räjähdyspilvi (ilman sarjakuvamaista ääriviivaa). */
export function drawFireBlast(c: Ctx, v: number): void { // 256 x 256
  const r = rand(860 + v * 31);
  // Laaja ulkohohde
  rad(c, 128, 128, 124, [[0, 'rgba(255,142,36,.85)'], [0.42, 'rgba(224,58,10,.55)'], [0.75, 'rgba(130,18,4,.22)'], [1, 'rgba(70,10,4,0)']]);
  // Tummanpunaiset ja savuiset ulkoliekit
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (r() - 0.5) * 0.3, d = 38 + r() * 44, rad0 = 28 + r() * 26;
    const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    rad(c, x, y, rad0, [[0, 'rgba(248,112,20,.82)'], [0.48, 'rgba(196,38,8,.68)'], [0.8, 'rgba(92,18,8,.38)'], [1, 'rgba(42,14,10,0)']]);
  }
  // Kuumat oranssinkultaiset pyörteet
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + r() * 0.5, d = 14 + r() * 34, rad0 = 22 + r() * 20;
    const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    rad(c, x, y, rad0, [[0, 'rgba(255,244,175,.95)'], [0.4, 'rgba(255,172,38,.88)'], [0.78, 'rgba(225,68,12,.45)'], [1, 'rgba(160,24,4,0)']]);
  }
  // Hehkuva ydin ja ulospäin syöksyviä liekkisäteitä
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + r() * 0.4, len = 58 + r() * 46;
    c.save(); c.translate(128, 128); c.rotate(a); c.scale(len / 24, 0.35 + r() * 0.25);
    rad(c, 12, 0, 24, [[0, 'rgba(255,230,130,.75)'], [0.5, 'rgba(255,112,22,.42)'], [1, 'rgba(200,30,4,0)']]);
    c.restore();
  }
  rad(c, 128, 128, 52, [[0, 'rgba(255,255,252,1)'], [0.35, 'rgba(255,245,190,.96)'], [0.72, 'rgba(255,172,42,.62)'], [1, 'rgba(240,80,10,0)']]);
  // Sinkoilevia kipinöitä
  for (let i = 0; i < 18; i++) {
    const a = r() * Math.PI * 2, d = 48 + r() * 68, sz = 1.8 + r() * 2.8;
    rad(c, 128 + Math.cos(a) * d, 128 + Math.sin(a) * d, sz * 2, [[0, '#fffbe0'], [0.45, 'rgba(255,160,34,.85)'], [1, 'rgba(255,70,10,0)']]);
  }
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

/** Hävittäjän luotivana: valkoinen kärki ja kellertävä, häipyvä pyrstö. Kärki kohdassa 88, 8. */
export function drawTracer(c: Ctx): void { // 96 x 16
  const g = c.createLinearGradient(4, 0, 92, 0);
  g.addColorStop(0, 'rgba(230,90,20,0)'); g.addColorStop(0.55, 'rgba(240,120,30,.75)'); g.addColorStop(1, 'rgba(255,190,70,1)');
  c.fillStyle = g; c.beginPath(); c.moveTo(4, 8); c.lineTo(84, 3.5); c.quadraticCurveTo(95, 8, 84, 12.5); c.closePath(); c.fill();
  c.fillStyle = '#fff6c8'; c.beginPath(); c.moveTo(40, 8); c.lineTo(84, 6); c.quadraticCurveTo(90, 8, 84, 10); c.closePath(); c.fill();
}
/** Ilotulitusraketti lennossa oikealle: raidallinen putki, kärkikartio ja keppi. Keskikohta 32, 16. */
export function drawRocket(c: Ctx): void { // 64 x 32
  const p = new Pen(c, 850, INK, 0.3);
  p.line([[4, 17], [26, 16]], 3.4, '#8a5f35');
  p.within([[22, 10], [46, 10], [46, 22], [22, 22]], '#f4ead0', 2.4, () => { for (const x of [26, 36]) p.shape([[x, 8], [x + 5, 8], [x + 2, 24], [x - 3, 24]], '#d8432f', 0, INK, 0); }, 0);
  p.shape([[46, 9], [60, 16], [46, 23]], '#f1c232', 2.2, INK, 0);
}
