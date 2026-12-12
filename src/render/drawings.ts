// Koodilla piirretyt väliaikaiset kuvat. Vain art.ts käyttää näitä.
import { Pen, rand, type Ctx, type Pt } from './pen';

export type Look = 'ink' | 'colour';
export type UnitLook = 'own' | 'enemy' | 'ghost' | 'mark';

export const INK = '#3b2818';
export const PAPER = '#ecdcb4';

// ---- Puut ---- (laatikko 128 x 128, tyvi kohdassa 64, 116)

interface Leaf { base: string; dark: string; light: string }
const GREENS: Leaf[] = [
  { base: '#5f8f3e', dark: '#3f6b2f', light: '#8bb552' },
  { base: '#4f8446', dark: '#335f37', light: '#78a957' },
  { base: '#7a9a3c', dark: '#55752c', light: '#a5bd55' },
];
const PINE: Leaf = { base: '#3d6e4c', dark: '#264b38', light: '#5f9160' };

function roundTree(p: Pen, x: number, y: number, s: number, look: Look, leaf: Leaf): void {
  const ink = look === 'ink';
  const r = 27 * s, cy = y - 46 * s;
  p.shape([[x - 4 * s, y], [x - 3 * s, y - 26 * s], [x + 4 * s, y - 26 * s], [x + 5 * s, y]],
    ink ? PAPER : '#7d5a36', 2.6, INK, 0.3);
  // Latvan reuna koostuu pyöreistä lehtipilvistä.
  const lobes = 7, pts: Pt[] = [], turn = p.r() * 6;
  for (let i = 0; i < lobes * 4; i++) {
    const a = turn + (i / (lobes * 4)) * Math.PI * 2;
    const k = 0.84 + 0.22 * Math.pow(Math.abs(Math.sin((a - turn) * lobes / 2)), 0.6) + (p.r() - 0.5) * 0.05;
    pts.push([x + Math.cos(a) * r * k * 1.04, cy + Math.sin(a) * r * k * 0.97]);
  }
  p.within(pts, ink ? PAPER : leaf.base, 3.4, () => {
    if (ink) return;
    p.oval(x + 11 * s, cy + 13 * s, r * 1.05, r * 0.72, leaf.dark);
    p.oval(x - 3 * s, cy - 1 * s, r * 0.84, r * 0.72, leaf.base);
    p.oval(x - 9 * s, cy - 11 * s, r * 0.5, r * 0.34, leaf.light);
  });
  const arc = (ax: number, ay: number, w: number): void =>
    p.line([[x + (ax - 6) * s, cy + ay * s], [x + ax * s, cy + (ay + 4.5) * s], [x + (ax + 6) * s, cy + (ay - 1) * s]], w);
  if (ink) {
    p.hatch([x + 6 * s, cy + 19 * s], [x + 23 * s, cy - 2 * s], [-6 * s, -8 * s], 6, 1.7);
    arc(-9, -8, 1.9); arc(3, -14, 1.7); arc(-10, 8, 1.7);
  } else { arc(-9, -6, 1.8); arc(6, 3, 1.8); arc(-4, 12, 1.6); }
}

function pineTree(p: Pen, x: number, y: number, s: number, look: Look, leaf: Leaf): void {
  const ink = look === 'ink';
  p.shape([[x - 3.5 * s, y], [x - 3 * s, y - 16 * s], [x + 3 * s, y - 16 * s], [x + 4 * s, y]],
    ink ? PAPER : '#6f4e31', 2.4, INK, 0.2);
  const tiers = 4, left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, wy = y - (12 + 62 * t) * s, w = (25 - 19 * t) * s * (0.94 + p.r() * 0.12);
    left.push([x - w, wy + 3 * s], [x - w * 0.5, wy - 9 * s]);
    right.push([x + w, wy + 3 * s], [x + w * 0.5, wy - 9 * s]);
  }
  const pts: Pt[] = [...left, [x, y - 92 * s], ...right.reverse()];
  p.within(pts, ink ? PAPER : leaf.base, 3.2, () => {
    if (ink) return;
    p.shape([[x + 3 * s, y - 94 * s], [x + 30 * s, y - 4 * s], [x + 1 * s, y - 4 * s]], leaf.dark, 0, INK, 0.2);
    p.line([[x - 5 * s, y - 72 * s], [x - 14 * s, y - 36 * s], [x - 17 * s, y - 16 * s]], 5 * s, leaf.light);
  }, 0.25);
  if (ink) {
    for (let i = 0; i < 4; i++) {
      const yy = y - (18 + i * 16) * s, w = (19 - i * 4.2) * s;
      p.hatch([x + 2 * s, yy], [x + w, yy + 2 * s], [2 * s, -8 * s], 4 - (i >> 1), 1.6);
    }
  } else {
    for (let i = 1; i < 4; i++) {
      const yy = y - (6 + i * 16) * s, w = (17 - i * 3) * s;
      p.line([[x - w, yy + 2 * s], [x, yy + 5 * s], [x + w, yy]], 1.6);
    }
  }
}

export function drawTree(c: Ctx, look: Look, v: number): void {
  const p = new Pen(c, 40 + v, INK);
  const g = GREENS[v % 3];
  if (look === 'colour') shade(c, 66, 115, 40, 9);
  switch (v) {
    case 0: roundTree(p, 64, 116, 1.12, look, g); break;
    case 1: roundTree(p, 43, 107, 0.82, look, GREENS[2]); roundTree(p, 80, 116, 0.98, look, g); break;
    case 2: pineTree(p, 64, 116, 1.12, look, PINE); break;
    case 3: pineTree(p, 43, 109, 0.86, look, PINE); pineTree(p, 82, 116, 1.02, look, PINE); break;
    case 4: pineTree(p, 88, 107, 0.92, look, PINE); roundTree(p, 48, 116, 0.95, look, g); break;
    default: roundTree(p, 64, 103, 0.8, look, GREENS[1]); roundTree(p, 37, 115, 0.74, look, g);
      roundTree(p, 91, 116, 0.78, look, GREENS[0]);
  }
}

export function shade(c: Ctx, x: number, y: number, rx: number, ry: number, a = 0.22): void {
  c.save(); c.translate(x, y); c.scale(1, ry / rx);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(40,34,20,${a})`); g.addColorStop(0.6, `rgba(40,34,20,${a * 0.7})`); g.addColorStop(1, 'rgba(40,34,20,0)');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, rx, 0, 7); c.fill(); c.restore();
}

// ---- Vuoret ---- (laatikko 192 x 160, juuri kohdassa 96, 146)

export function drawMountain(c: Ctx, look: Look, v: number): void {
  const ink = look === 'ink';
  const p = new Pen(c, 90 + v, INK, 1.3);
  const r = rand(500 + v);
  const peak = (x: number, y: number, w: number, h: number): void => {
    const top: Pt = [x + (r() - 0.5) * w * 0.16, y - h];
    const L: Pt[] = [], R: Pt[] = [];
    const n = 4;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      L.push([x - w / 2 + (top[0] - x + w / 2) * t + (i % 2 ? 4 : -3) * (1 - t) + (i && i < n ? (r() - 0.5) * 7 : 0),
        y - h * Math.pow(t, 1.12)]);
      R.push([top[0] + (x + w / 2 - top[0]) * t + (i % 2 ? 4 : -2) * t + (i && i < n ? (r() - 0.5) * 7 : 0),
        y - h * Math.pow(1 - t, 1.12)]);
    }
    const ridge: Pt[] = [top, [top[0] + 5, y - h * 0.76], [top[0] - 3, y - h * 0.55], [top[0] + 8, y - h * 0.32], [top[0] + 3, y - h * 0.1]];
    const outline = [...L, ...R.slice(1)];
    p.within(outline, ink ? PAPER : '#a79a84', 0, () => {
      if (!ink) {
        p.shape([...ridge, [x + w * 0.3, y + 8], [x + w * 0.7, y + 8], ...[...R].reverse()], '#7d705f', 0, INK, 0.3);
        p.line([L[1], [x - w * 0.22, y - h * 0.34], [top[0] - 9, y - h * 0.62]], 7, '#bfb299');
        // Lumihuippu
        const s = h * 0.34;
        p.shape([[top[0], top[1] - 6], [top[0] + s * 0.75, top[1] + s], [top[0] + s * 0.36, top[1] + s * 0.72],
          [top[0] + s * 0.1, top[1] + s * 1.12], [top[0] - s * 0.22, top[1] + s * 0.7], [top[0] - s * 0.8, top[1] + s * 1.05]],
        '#f3efe2', 1.8, INK, 0.2);
        p.shape([[top[0] + 2, top[1]], [top[0] + s * 0.75, top[1] + s], [top[0] + s * 0.36, top[1] + s * 0.72], [top[0] + s * 0.14, top[1] + s]],
          '#c9ccd0', 0, INK, 0.2);
        // Ruohoinen juuri
        p.shape([[x - w, y + 10], [x - w * 0.45, y - 5], [x - w * 0.1, y - 9], [x + w * 0.3, y - 4], [x + w, y + 10]], 'rgba(122,148,78,.55)');
      } else {
        // Varjopuolen vinoviivat seuraavat rinnettä.
        const m = 8;
        for (let i = 0; i < m; i++) {
          const t = 0.1 + (i / m) * 0.8;
          const rx = top[0] + (x + w / 2 - top[0]) * t, ry = y - h * Math.pow(1 - t, 1.12);
          const len = w * 0.17 * (0.6 + t * 0.7) * (0.8 + r() * 0.4);
          p.line([[rx - 1, ry + 1], [rx - len * 0.5, ry + len * 0.42], [rx - len, ry + len * 0.95]], 2);
        }
      }
    }, 0.45);
    p.line(L, 4, INK, 0.45); p.line([...R], 4.6, INK, 0.45);
    p.line(ridge, ink ? 2.6 : 2.2, INK, 0.5);
    if (ink) p.hatch([x - w * 0.3, y - h * 0.22], [x - w * 0.16, y - h * 0.46], [5, 11], 3, 1.6);
  };
  if (!ink) shade(c, 100, 145, 92, 14);
  switch (v) {
    case 0: peak(96, 146, 128, 122); break;
    case 1: peak(134, 136, 84, 78); peak(74, 146, 112, 112); break;
    case 2: peak(52, 137, 76, 72); peak(112, 146, 124, 118); break;
    case 3: peak(96, 146, 140, 92); break;
    default: peak(62, 138, 84, 92); peak(134, 139, 82, 80); peak(94, 147, 88, 64);
  }
}

// ---- Talot ---- (laatikko 128 x 128, juuri 64, 112)

export function drawHouse(c: Ctx, look: Look, v: number): void {
  const ink = look === 'ink';
  const p = new Pen(c, 130 + v, INK, 0.8);
  const roofs = ['#b9572f', '#c7973f', '#a8552f', '#8d4b39'];
  const roof = ink ? PAPER : roofs[v], wall = ink ? PAPER : '#efe0bd', side = ink ? PAPER : '#d3bd92';
  if (!ink) shade(c, 68, 110, 52, 11);
  if (v === 3) { // Kirkko
    p.shape([[52, 110], [52, 74], [104, 70], [106, 108]], side, 3, INK, 0.05);
    p.shape([[47, 78], [58, 52], [103, 48], [112, 73]], roof, 3.2, INK, 0.05);
    p.shape([[28, 112], [28, 48], [54, 48], [54, 112]], wall, 3, INK, 0.05);
    p.shape([[23, 51], [41, 10], [59, 50]], ink ? PAPER : '#6d6d78', 3.2, INK, 0.05);
    p.line([[41, 11], [41, -0]], 2.6); p.line([[36, 5], [46, 5]], 2.4);
    p.shape([[35, 112], [35, 96], [41, 89], [47, 96], [47, 112]], ink ? INK : '#6b4527', 2, INK, 0.2);
    p.oval(41, 66, 4, 5, ink ? INK : '#4a5d73', 1.6);
    if (ink) p.hatch([64, 54], [106, 52], [5, 18], 8, 1.6); else p.hatch([66, 56], [104, 53], [4, 15], 6, 1.5, 'rgba(59,40,24,.45)');
    for (const x of [67, 83]) p.shape([[x, 100], [x, 88], [x + 8, 87], [x + 8, 99]], ink ? INK : '#4a5d73', 1.5, INK, 0.1);
    return;
  }
  const flip = v === 1;
  c.save();
  if (flip) { c.translate(128, 0); c.scale(-1, 1); }
  // Päätyseinä vasemmalla, pitkä sivu oikealla.
  p.shape([[22, 108], [22, 74], [40, 44], [58, 72], [58, 112]], wall, 3, INK, 0.05);
  p.shape([[58, 112], [58, 72], [106, 68], [106, 104]], side, 3, INK, 0.05);
  p.within([[39, 38], [91, 34], [113, 71], [60, 78]], roof, 3.4, () => {
    if (ink) {
      for (let i = 0; i < 9; i++) p.line([[47 + i * 6, 42 - i * 0.4], [56 + i * 6, 60], [64 + i * 6, 78]], 1.5);
    } else {
      for (let j = 0; j < 3; j++) p.line([[38 + j * 6, 48 + j * 10], [112, 43 + j * 10]], 1.6, 'rgba(59,40,24,.5)');
      p.line([[43, 41], [90, 37]], 4, 'rgba(255,235,190,.45)');
    }
  }, 0.05);
  p.line([[39, 38], [18, 77]], 4.2);
  p.shape([[34, 110], [34, 90], [46, 90], [46, 111]], ink ? INK : '#6b4527', 2, INK, 0.15);
  p.shape([[70, 97], [70, 85], [81, 84], [81, 96]], ink ? PAPER : '#57708a', 2, INK, 0.1);
  if (v !== 1) p.shape([[89, 96], [89, 84], [99, 83], [99, 94]], ink ? PAPER : '#57708a', 2, INK, 0.1);
  if (ink) p.hatch([64, 108], [102, 103], [0, -6], 8, 1.3);
  // Savupiippu ja savu
  p.shape([[80, 42], [80, 20], [91, 19], [91, 41]], ink ? PAPER : '#9a8a78', 2.6, INK, 0.05);
  if (v === 0) p.line([[86, 16], [92, 10], [86, 5], [93, 0]], 2, ink ? INK : 'rgba(90,80,70,.6)');
  c.restore();
}

// ---- Silta ---- (laatikko 384 x 192, kulkusuunta vaakaan, kansi täyttää laatikon korkeudesta 24..168)

export function drawBridge(c: Ctx, look: Look): void {
  const ink = look === 'ink';
  const p = new Pen(c, 210, INK, 1);
  const woods = ['#b98a54', '#a97a47', '#c79a62', '#b08050'];
  if (!ink) { c.fillStyle = 'rgba(20,30,40,.25)'; c.fillRect(22, 40, 340, 138); }
  for (let i = 0; i < 18; i++) {
    const x = 8 + i * 20.5, d = (p.r() - 0.5) * 8;
    p.shape([[x, 32 + d], [x + 19, 31 + d], [x + 19.5, 161 + d], [x + 0.5, 162 + d]], ink ? PAPER : woods[(i * 7 + (i >> 1)) % 4], 2.6, INK, 0.02);
    if (p.r() < 0.6) p.line([[x + 8, 50 + p.r() * 30], [x + 9, 90 + p.r() * 40]], 1.4, ink ? INK : 'rgba(70,40,20,.5)');
  }
  for (const y of [34, 158]) {
    p.shape([[2, y - 7], [382, y - 7], [382, y + 6], [2, y + 6]], ink ? PAPER : '#8a5f35', 3.2, INK, 0.01);
    for (let i = 0; i < 5; i++) p.oval(14 + i * 89, y, 10, 10, ink ? PAPER : '#9c7044', 3);
  }
}

// ---- Pikkukoristeet ---- (laatikko 64 x 48, juuri 32, 40)

export function drawTuft(c: Ctx, look: Look, v: number): void {
  const ink = look === 'ink';
  const p = new Pen(c, 230 + v, INK, 0.6);
  const col = ink ? 'rgba(59,40,24,.75)' : '#56793a';
  const blades: Pt[][] = [[[26, 40], [22, 30], [15, 24]], [[31, 40], [31, 26], [29, 16]], [[36, 40], [40, 30], [48, 23]]];
  for (const b of blades) p.line(b, 3, col);
  if (v === 1) p.line([[48, 41], [51, 34], [57, 31]], 2.4, col);
  if (v === 2 && !ink) { p.oval(29, 14, 4.5, 4.5, '#f2e6b8', 1.2); p.oval(50, 22, 4.5, 4.5, '#e6c04c', 1.2); p.oval(14, 23, 4, 4, '#f2e6b8', 1.2); }
  if (v === 2 && ink) { p.oval(29, 14, 3.4, 3.4, null, 1.8); p.oval(50, 22, 3.4, 3.4, null, 1.8); }
}

export function drawWave(c: Ctx, look: Look, v: number): void {
  const p = new Pen(c, 240 + v, INK, 0.5);
  const col = look === 'ink' ? 'rgba(59,40,24,.62)' : 'rgba(235,245,240,.75)';
  const wave = (x: number, y: number, w: number): void =>
    p.line([[x, y], [x + w * 0.25, y - 7], [x + w * 0.5, y], [x + w * 0.75, y - 7], [x + w, y]], 2.8, col);
  wave(8, 24, 44);
  if (v) wave(20, 38, 34);
}

// ---- Yksiköt ---- (laatikko 128 x 128, jalat kohdassa 64, 118, katse oikealle)

export interface Pal { main: string; dark: string; skin: string; steel: string; wood: string; gold: string; horse: string; mane: string; ink: string; paper: string; plume: string }
export const PALS: Record<UnitLook, Pal> = {
  own: { main: '#3f74bd', dark: '#28508c', skin: '#f0c79c', steel: '#cdd4d8', wood: '#9a6b3d', gold: '#eebf3f', horse: '#a9744a', mane: '#5a3a24', ink: '#2c1d12', paper: '#f6ecd0', plume: '#f4ead0' },
  enemy: { main: '#c4402f', dark: '#8c2519', skin: '#e9bd92', steel: '#a9a6a4', wood: '#6f4b2e', gold: '#d9a336', horse: '#5d4a40', mane: '#2a1f1a', ink: '#2c1410', paper: '#e9d8bb', plume: '#33241f' },
  ghost: { main: '#94a3ad', dark: '#6f8090', skin: '#eadab2', steel: '#e8dab4', wood: '#cbb48a', gold: '#dcc58c', horse: '#d9c493', mane: '#94794f', ink: '#38240f', paper: '#eddfb8', plume: '#eddfb8' },
  mark: { main: '#c2503f', dark: '#a03325', skin: '#f0d9b4', steel: '#f0d9b4', wood: '#d99a7f', gold: '#e4a58a', horse: '#ebc6a3', mane: '#b5503f', ink: '#962a1e', paper: '#f2dfba', plume: '#b5503f' },
};

function body(p: Pen, k: Pal, x: number, y: number, s: number): void {
  // Saappaat ja tunika
  p.oval(x - 8 * s, y - 2 * s, 8 * s, 5 * s, k.mane, 2.6); p.oval(x + 9 * s, y - 2 * s, 8 * s, 5 * s, k.mane, 2.6);
  p.within([[x - 12 * s, y - 45 * s], [x - 20 * s, y - 8 * s], [x, y - 4 * s], [x + 20 * s, y - 8 * s], [x + 12 * s, y - 45 * s]], k.main, 3.4, () => {
    p.shape([[x + 6 * s, y - 50 * s], [x + 5 * s, y], [x + 30 * s, y], [x + 24 * s, y - 50 * s]], k.dark, 0, k.ink, 0.1);
    p.line([[x - 22 * s, y - 20 * s], [x, y - 17 * s], [x + 22 * s, y - 20 * s]], 5.5 * s, k.wood);
  }, 0.35, k.ink);
}

function head(p: Pen, k: Pal, x: number, y: number, s: number): void {
  p.oval(x, y, 17 * s, 16 * s, k.skin, 3.2);
  p.oval(x + 5 * s, y + 1 * s, 1.9 * s, 2.8 * s, k.ink); p.oval(x + 12.5 * s, y + 1 * s, 1.7 * s, 2.6 * s, k.ink);
  p.line([[x + 5 * s, y + 8 * s], [x + 9 * s, y + 9.5 * s], [x + 12 * s, y + 7.5 * s]], 1.8);
}

function swordsman(p: Pen, k: Pal): void {
  const x = 60, y = 116;
  // Miekka pystyssä takana
  p.shape([[91, 70], [94, 22], [99, 12], [104, 22], [101, 70]], k.steel, 3, k.ink, 0.1);
  p.line([[84, 71], [108, 71]], 5.5, k.ink); p.line([[96, 72], [96, 84]], 5.5, k.wood);
  body(p, k, x, y, 1);
  p.line([[72, 78], [84, 84], [95, 80]], 9, k.ink); p.line([[73, 78], [84, 83], [94, 79]], 5, k.main);
  p.oval(96, 80, 5.5, 5.5, k.skin, 2.6);
  head(p, k, x + 2, 56, 1.1);
  // Kypärä nenäsuojuksella
  p.shape([[41, 53], [42, 38], [50, 28], [62, 24], [74, 29], [81, 39], [82, 52], [62, 49]], k.steel, 3.2, k.ink, 0.7);
  p.line([[73, 49], [74, 60]], 4.6, k.ink); p.line([[73, 48], [74, 58]], 2, k.steel);
  p.line([[48, 46], [62, 42], [80, 46]], 2);
  p.oval(62, 22, 4.5, 4.5, k.gold, 2.4);
  // Kilpi edessä
  p.within([[26, 70], [40, 66], [56, 70], [55, 90], [41, 107], [27, 91]], k.paper, 3.6, () => {
    p.shape([[41, 60], [60, 60], [60, 87], [41, 87]], k.main, 0, k.ink, 0);
    p.shape([[20, 87], [41, 87], [41, 110], [20, 110]], k.main, 0, k.ink, 0);
  }, 0.5);
}

function archer(p: Pen, k: Pal): void {
  const x = 56, y = 116;
  // Viini selässä
  p.shape([[30, 92], [22, 52], [34, 49], [42, 88]], k.wood, 3, k.ink, 0.1);
  for (const q of [22, 28, 33]) { p.line([[q + 2, 54], [q - 1, 38]], 2.4); p.oval(q - 1, 39, 3, 5, k.plume, 1.8); }
  body(p, k, x, y, 0.95);
  head(p, k, x + 3, 58, 1.08);
  // Huppu ja sulka
  p.shape([[36, 74], [34, 50], [44, 34], [58, 28], [72, 32], [79, 44], [66, 42], [55, 48], [52, 62], [47, 76]], k.main, 3.2, k.ink, 0.7);
  p.shape([[44, 36], [32, 24], [24, 26], [34, 42]], k.main, 2.8, k.ink, 0.5);
  p.shape([[60, 30], [66, 14], [80, 6], [76, 20], [66, 31]], k.gold, 2.6, k.ink, 0.6);
  // Jousi ja nuoli
  p.line([[86, 42], [104, 56], [109, 78], [103, 100], [84, 112]], 8.5, k.ink);
  p.line([[87, 43], [103, 57], [108, 78], [102, 99], [86, 111]], 4.2, k.wood);
  p.line([[86, 42], [80, 78], [84, 112]], 1.8);
  p.line([[74, 78], [118, 77]], 3.2);
  p.shape([[116, 71], [126, 77], [116, 83]], k.steel, 2.2, k.ink, 0);
  p.line([[66, 80], [78, 82], [104, 78]], 8.5, k.ink); p.line([[66, 80], [78, 82], [102, 78]], 4.6, k.main);
  p.oval(105, 78, 5, 5, k.skin, 2.4);
}

function scout(p: Pen, k: Pal): void {
  // Hevonen laukassa
  const leg = (a: Pt, b: Pt, d: Pt): void => { p.line([a, b, d], 10, k.ink); p.line([a, b, d], 5.5, k.horse); p.line([b, d], 4, k.mane); };
  p.shape([[26, 80], [12, 78], [4, 92], [10, 104], [16, 94], [26, 90]], k.mane, 2.8, k.ink, 0.8);
  leg([36, 92], [26, 104], [20, 116]); leg([44, 94], [46, 106], [38, 117]);
  leg([80, 92], [92, 102], [88, 115]); leg([86, 88], [102, 96], [108, 108]);
  p.within([[24, 82], [34, 72], [60, 74], [82, 68], [92, 44], [104, 34], [112, 40], [124, 56], [120, 64], [106, 60], [100, 80], [88, 96], [60, 98], [34, 98]],
    k.horse, 3.4, () => { p.line([[26, 97], [60, 100], [96, 92]], 8, k.mane); }, 0.75);
  p.shape([[90, 66], [84, 54], [90, 38], [101, 28], [103, 37], [96, 50]], k.mane, 2.6, k.ink, 0.6);
  p.shape([[101, 36], [103, 26], [109, 36]], k.horse, 2.4, k.ink, 0.1);
  p.oval(110, 48, 2, 2.6, k.ink); p.line([[114, 61], [121, 58]], 1.8);
  p.line([[107, 56], [94, 62], [76, 66]], 2.4);
  // Satula ja ratsastaja
  p.shape([[46, 74], [72, 74], [74, 88], [48, 88]], k.gold, 2.8, k.ink, 0.3);
  p.shape([[48, 46], [42, 76], [60, 80], [74, 74], [70, 46]], k.main, 3.2, k.ink, 0.4);
  p.line([[60, 76], [68, 88], [66, 100]], 10, k.ink); p.line([[60, 76], [68, 88], [66, 98]], 5.5, k.dark);
  head(p, k, 60, 34, 0.92);
  p.shape([[42, 32], [44, 18], [56, 11], [70, 14], [78, 26], [88, 30], [74, 32], [58, 28]], k.main, 3, k.ink, 0.6);
  p.shape([[50, 18], [38, 6], [26, 6], [36, 18], [44, 25]], k.gold, 2.6, k.ink, 0.6);
  // Kaukoputki
  p.shape([[76, 36], [98, 27], [101, 34], [79, 43]], k.gold, 2.6, k.ink, 0);
  p.line([[64, 56], [74, 52], [84, 42]], 8, k.ink); p.line([[64, 56], [74, 52], [83, 43]], 4.4, k.main);
}

function messenger(p: Pen, k: Pal): void {
  const x = 52;
  // Juoksevat jalat
  p.line([[48, 88], [36, 100], [20, 102]], 11, k.ink); p.line([[48, 88], [36, 100], [23, 102]], 6, k.dark);
  p.line([[56, 88], [70, 98], [70, 114]], 11, k.ink); p.line([[56, 88], [70, 98], [70, 112]], 6, k.dark);
  p.oval(17, 104, 5, 8, k.mane, 2.6); p.oval(75, 115, 9, 5, k.mane, 2.6);
  // Viitta hulmuaa
  p.shape([[44, 62], [22, 66], [6, 80], [16, 84], [10, 94], [30, 92], [48, 88]], k.dark, 3, k.ink, 0.6);
  p.shape([[42, 60], [38, 92], [54, 96], [70, 90], [64, 60]], k.main, 3.4, k.ink, 0.35);
  head(p, k, x + 4, 46, 1.02);
  // Leveä hattu ja sulka
  p.shape([[40, 34], [44, 20], [58, 16], [70, 22], [72, 33]], k.main, 3, k.ink, 0.6);
  p.shape([[30, 37], [46, 32], [64, 31], [86, 35], [66, 39], [46, 40]], k.main, 3, k.ink, 0.8);
  p.shape([[46, 26], [34, 8], [22, 8], [30, 22], [42, 32]], k.plume, 2.6, k.ink, 0.7);
  // Suuri kirjekäärö
  p.line([[62, 70], [76, 74], [90, 64]], 9, k.ink); p.line([[62, 70], [76, 74], [88, 65]], 5, k.main);
  p.within([[80, 40], [112, 34], [118, 66], [86, 73]], '#fbf3d9', 3.4, () => {
    for (let i = 0; i < 3; i++) p.line([[88, 50 + i * 6.5], [110, 46 + i * 6.5]], 1.8);
  }, 0.1);
  p.oval(96, 37, 18.5, 5, '#f2e2b5', 3, k.ink, -0.18); p.oval(102, 70, 18.5, 5, '#f2e2b5', 3, k.ink, -0.2);
  p.oval(112, 60, 5, 5, k === PALS.own ? '#c33b2c' : k.main, 2.2);
  p.oval(88, 60, 5, 5, k.skin, 2.4);
}

function commander(p: Pen, k: Pal): void {
  const x = 62, y = 117;
  // Viitta
  p.shape([[42, 58], [24, 84], [14, 114], [40, 119], [84, 119], [106, 113], [98, 84], [82, 58]], k.dark, 3.6, k.ink, 0.5);
  p.line([[18, 113], [40, 117], [84, 117], [102, 112]], 6, k.plume); p.line([[14, 115], [40, 120], [84, 120], [106, 114]], 2.2);
  body(p, k, x, y, 1.12);
  p.line([[62, 66], [62, 110]], 5, k.gold);
  // Kultakaulus
  p.shape([[40, 68], [50, 60], [76, 60], [86, 68], [62, 80]], k.gold, 3, k.ink, 0.4);
  // Valtikkamiekka maahan nojaten
  p.shape([[96, 62], [94, 108], [99, 118], [104, 108], [102, 62]], k.steel, 3, k.ink, 0.05);
  p.line([[86, 63], [112, 63]], 6, k.ink); p.line([[88, 63], [110, 63]], 2.6, k.gold);
  p.oval(99, 50, 5, 5, k.gold, 2.6); p.line([[99, 54], [99, 62]], 5, k.ink);
  p.oval(98, 58, 6, 5.5, k.skin, 2.6);
  head(p, k, 64, 44, 1.18);
  // Parta ja kruunu
  p.shape([[47, 48], [56, 53], [68, 51], [82, 49], [80, 62], [68, 72], [54, 66]], k.mane, 2.8, k.ink, 0.7);
  p.oval(70, 45, 2.2, 3, k.ink); p.oval(79, 45, 2, 2.8, k.ink);
  p.shape([[42, 34], [38, 10], [52, 20], [63, 3], [75, 19], [88, 9], [85, 34], [63, 37]], k.gold, 3.4, k.ink, 0.05);
  for (const [gx, gy] of [[38, 9], [63, 3], [88, 8]] as Pt[]) p.oval(gx, gy + 1, 4, 4, k === PALS.own ? '#d24a38' : k.main, 2.2);
  p.line([[45, 29], [63, 32], [83, 29]], 2.2);
}

/** Hakku, kirves tai vasara pystyssä: ote kohdassa x, y ja terä ylhäällä, isku oikealle. */
function tool(p: Pen, k: Pal, kind: Tool, x: number, y: number): void {
  const top = y - (kind === 'hammer' ? 40 : 52);
  p.line([[x, y + 9], [x, top]], 8, k.ink); p.line([[x, y + 8], [x, top]], 3.8, k.wood);
  if (kind === 'pick') p.shape([[x - 27, top + 13], [x - 16, top + 1], [x, top - 5], [x + 16, top + 1], [x + 27, top + 13], [x + 14, top + 9], [x, top + 6], [x - 14, top + 9]], k.steel, 3, k.ink, 0.5);
  else if (kind === 'axe') p.shape([[x - 6, top], [x + 5, top - 1], [x + 20, top - 9], [x + 25, top + 6], [x + 19, top + 22], [x + 5, top + 13], [x - 6, top + 12]], k.steel, 3, k.ink, 0.35);
  else p.shape([[x - 14, top - 8], [x + 15, top - 8], [x + 15, top + 9], [x - 14, top + 9]], k.steel, 3, k.ink, 0.1);
}

function workerBody(p: Pen, k: Pal): void {
  const x = 58, y = 116;
  body(p, k, x, y, 1);
  // Nahkaesiliina
  p.shape([[55, 74], [54, 100], [62, 106], [76, 101], [71, 74]], k.wood, 2.6, k.ink, 0.3);
  p.line([[56, 88], [66, 90], [74, 87]], 1.8);
  head(p, k, x + 3, 58, 1.1);
}
function strawHat(p: Pen, k: Pal): void {
  p.shape([[43, 43], [46, 28], [60, 22], [75, 27], [80, 42], [62, 46]], k.gold, 3.2, k.ink, 0.6);
  p.line([[45, 39], [61, 43], [79, 38]], 4.6, k.main);
  p.shape([[26, 49], [42, 40], [62, 43], [82, 39], [98, 44], [82, 50], [60, 52], [40, 52]], k.gold, 3.2, k.ink, 0.8);
  p.line([[36, 47], [46, 45]], 1.6); p.line([[80, 45], [90, 45]], 1.6);
}
function worker(p: Pen, k: Pal, what: Tool = 'pick'): void {
  // Työkalu olalla, jotta työläisen ja hänen työnsä tunnistaa kaukaakin
  p.c.save(); p.c.translate(90, 82); p.c.rotate(what === 'axe' ? 0.16 : 0.42);
  tool(p, k, what, 0, 0);
  p.c.restore();
  workerBody(p, k); strawHat(p, k);
  p.line([[70, 78], [80, 87], [90, 83]], 9, k.ink); p.line([[71, 78], [80, 86], [89, 83]], 5, k.main);
  p.oval(91, 82, 5.5, 5.5, k.skin, 2.6);
}
/** Työasento ilman työkalua: kädet edessä. Työkalu on oma kuvansa, joka heilahtaa. */
function workerBusy(p: Pen, k: Pal): void {
  workerBody(p, k); strawHat(p, k);
  p.line([[48, 78], [64, 88], [82, 80]], 9, k.ink); p.line([[49, 78], [64, 87], [81, 80]], 5, k.main);
  p.line([[70, 76], [80, 82], [88, 78]], 9, k.ink); p.line([[71, 76], [80, 81], [87, 78]], 5, k.main);
}

const workerWood = (p: Pen, k: Pal): void => worker(p, k, 'axe'), workerBuild = (p: Pen, k: Pal): void => worker(p, k, 'hammer');

const FIGURES = { swordsman, archer, scout, messenger, commander, worker: (p: Pen, k: Pal) => worker(p, k), workerWood, workerBuild, workerBusy };
export type Tool = 'pick' | 'axe' | 'hammer';

export function drawUnit(c: Ctx, kind: keyof typeof FIGURES, look: UnitLook): void {
  haloed(c, look, (f) => { f.translate(4, 5); FIGURES[kind](new Pen(f, 300, PALS[look].ink, 0.7), PALS[look]); }, 0.94);
}

export function drawTool(c: Ctx, kind: Tool): void { // 80 x 96, ote kohdassa 40, 78
  haloed(c, 'own', (f) => { const p = new Pen(f, 310, PALS.own.ink, 0.5); tool(p, PALS.own, kind, 40, 72); p.oval(40, 78, 5.5, 5.5, PALS.own.skin, 2.6); });
}

export function drawCarry(c: Ctx, what: 'gold' | 'wood', look: UnitLook): void { // 72 x 64, olkapää kohdassa 44, 40
  const k = PALS[look], plain = look === 'ghost';
  haloed(c, look, (f) => {
    const p = new Pen(f, 320, k.ink, 0.6);
    if (what === 'gold') { // säkki, jonka suulla on kultaa
      p.shape([[14, 30], [6, 44], [12, 57], [30, 60], [46, 56], [51, 42], [43, 28], [30, 25]], plain ? k.wood : '#c79a63', 3.4, k.ink, 0.8);
      p.hatch([38, 54], [47, 38], [-7, 2], 4, 1.7, k.ink);
      for (const [x, y, r] of [[19, 23, 7.5], [36, 21, 7.5], [27, 16, 8.5]]) p.oval(x, y, r, r * 0.86, plain ? k.gold : '#ffcf3a', 2.6);
      if (!plain) p.oval(25, 13.5, 2.4, 1.8, '#fff6cf');
      p.line([[12, 31], [27, 35], [44, 29]], 3, k.ink);
    } else { // halkokimppu
      for (const [x, y] of [[12, 42], [15, 28], [13, 16]] as Pt[]) {
        p.shape([[x, y - 7], [x + 46, y - 9], [x + 46, y + 5], [x, y + 7]], plain ? k.wood : '#a8733f', 3, k.ink, 0.06);
        p.line([[x + 12, y], [x + 34, y - 2]], 1.5);
        p.oval(x + 1, y, 6, 7, plain ? k.gold : '#ecc88c', 2.8); p.oval(x + 1, y, 2.2, 2.8, null, 1.3);
      }
      p.line([[42, 4], [45, 26], [42, 49]], 4, plain ? k.ink : '#e9dcb4');
    }
  });
}

/** Piirtää hahmon ja sille vaalean reunan, joka erottaa sen taustasta ja naapureista. */
function haloed(c: Ctx, look: UnitLook, draw: (f: Ctx) => void, shrink = 1): void {
  const size = c.canvas.width, tall = c.canvas.height, t = c.getTransform();
  const fig = document.createElement('canvas'); fig.width = size; fig.height = tall;
  const f = fig.getContext('2d')!;
  f.scale(t.a * shrink, t.d * shrink);
  draw(f);
  const halo = document.createElement('canvas'); halo.width = size; halo.height = tall;
  const h = halo.getContext('2d')!;
  const w = t.a * 128 * (look === 'own' || look === 'enemy' ? 0.02 : 0.026);
  for (let i = 0; i < 20; i++) h.drawImage(fig, Math.cos(i * 0.3142) * w, Math.sin(i * 0.3142) * w);
  h.globalCompositeOperation = 'source-in';
  h.fillStyle = look === 'own' ? '#fbf5e0' : look === 'enemy' ? '#f7e3c0' : look === 'ghost' ? '#f8eecb' : '#f1e0b6';
  h.fillRect(0, 0, size, tall);
  if (look === 'mark') { // Leimasimen epätasainen väri
    const r = rand(77);
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.globalCompositeOperation = 'source-atop'; f.fillStyle = 'rgba(242,223,186,.5)';
    for (let i = 0; i < 90; i++) { f.beginPath(); f.arc(r() * size, r() * size, r() * r() * size * 0.016, 0, 7); f.fill(); }
  }
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(halo, 0, 0); c.drawImage(fig, 0, 0);
  c.restore(); c.setTransform(t);
}

// ---- Merkit ja tehosteet ----

export function drawRing(c: Ctx): void { // 128 x 80
  const p = new Pen(c, 400, '#ffffff', 1.2);
  p.oval(64, 40, 56, 31, 'rgba(255,255,255,.16)', 8, 'rgba(40,26,14,.55)');
  p.oval(64, 40, 56, 31, null, 4.6, '#ffffff');
}

function badgeBase(p: Pen, fill: string): void { p.oval(32, 32, 26, 26, fill, 4.4); }
export function drawBadge(c: Ctx, kind: 'question' | 'scroll' | 'stop'): void { // 64 x 64
  const p = new Pen(c, 420, '#33200f', 0.7);
  if (kind === 'question') {
    badgeBase(p, '#f7ecc9');
    p.line([[22, 25], [25, 16], [34, 14], [42, 20], [39, 29], [32, 34], [32, 41]], 7.4, '#8d2b1e');
    p.oval(32, 49, 3.6, 3.6, '#8d2b1e');
  } else if (kind === 'scroll') {
    p.shape([[5, 16], [59, 14], [60, 49], [6, 51]], '#fbf3d9', 4.4, '#33200f', 0.08);
    p.line([[7, 17], [32, 36], [58, 15]], 3.4); p.line([[7, 50], [25, 32]], 2.4); p.line([[59, 48], [40, 31]], 2.4);
    p.oval(32, 37, 7.5, 7.5, '#c2402e', 3);
  } else {
    const o: Pt[] = [];
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; o.push([32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28]); }
    p.shape(o, '#c93a28', 4.4, '#33200f', 0.02);
    p.line([[17, 32], [47, 32]], 10, '#fbf3d9');
  }
}

export function drawArrow(c: Ctx): void { // 96 x 24, kärki oikealla
  const p = new Pen(c, 440, '#2c1d12', 0.3);
  p.line([[10, 12], [80, 12]], 5); p.line([[10, 12], [78, 12]], 2, '#c99a5c');
  p.shape([[76, 4], [93, 12], [76, 20]], '#d9dee0', 2.6, '#2c1d12', 0);
  p.shape([[4, 3], [20, 10], [26, 12], [20, 14], [4, 21], [10, 12]], '#f6ecd0', 2, '#2c1d12', 0);
}

export function drawImpact(c: Ctx): void { // 96 x 96
  const p = new Pen(c, 450, '#5b2a12', 0.6), pts: Pt[] = [], r = rand(3);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, d = i % 2 ? 17 : 32 + r() * 12;
    pts.push([48 + Math.cos(a) * d, 48 + Math.sin(a) * d]);
  }
  p.shape(pts, '#fff2c2', 3.6, '#5b2a12', 0); p.oval(48, 48, 10, 10, '#f3b843');
}

export function drawCross(c: Ctx, color: string): void { // 64 x 64, kartan rasti
  const p = new Pen(c, 460, color, 0.9);
  for (const [w, col] of [[14, 'rgba(250,240,210,.8)'], [8, color]] as const) {
    p.line([[12, 13], [31, 31], [52, 53]], w, col); p.line([[52, 11], [33, 33], [11, 52]], w, col);
  }
}

/** Esikatselun määränpää: vaalea rasti tummin reunoin ja rengas ympärillä. */
export function drawPreviewGoal(c: Ctx, color: string): void { // 64 x 64
  const p = new Pen(c, 465, '#33200f', 0.6);
  p.oval(32, 32, 25, 25, null, 8, 'rgba(51,32,15,.75)'); p.oval(32, 32, 25, 25, null, 4, color);
  for (const [w, col] of [[12, 'rgba(51,32,15,.8)'], [6.5, color]] as const) {
    p.line([[21, 21], [32, 32], [43, 43]], w, col); p.line([[43, 21], [32, 32], [21, 43]], w, col);
  }
}

// ---- Käskyjonon numeroidut pysähdykset ----

export type StopIcon = 'move' | 'attack' | 'gather' | 'build';
const STOP_INK: Record<StopIcon, string> = { move: '#33200f', attack: '#a3200f', gather: '#9a6a12', build: '#7b4a22' };
const STOP_PALE: Record<StopIcon, string> = { move: '#fffbe6', attack: '#ffb7a3', gather: '#ffe08a', build: '#efc894' };

/** Pyöreä merkki numerolle, kohta 46, 56. Lajin kuva kulmassa. preview = vielä lähettämätön. */
export function drawStop(c: Ctx, kind: StopIcon, preview: boolean): void { // 112 x 100
  const p = new Pen(c, 466, '#33200f', 0.6);
  p.oval(46, 56, 34, 34, preview ? '#33200f' : '#fbf1d2', 0);
  p.oval(46, 56, 30, 30, preview ? STOP_PALE[kind] : STOP_INK[kind], preview ? 0 : 2.4, '#1f1208');
  p.oval(46, 56, 25, 25, null, 1.8, preview ? 'rgba(51,32,15,.55)' : 'rgba(251,241,210,.55)');
  if (kind === 'move') return;
  const small = (k: Tool, rot: number): void => { c.save(); c.translate(86, 30); c.rotate(rot); c.scale(0.58, 0.58); c.translate(0, 22); tool(new Pen(c, 467, '#2c1d12', 0.5), PALS.own, k, 0, 0); c.restore(); };
  p.oval(86, 28, 23, 23, '#33200f', 0); p.oval(86, 28, 20, 20, '#fbf1d2', 0);
  if (kind === 'attack') { c.save(); c.translate(61, 3); c.scale(0.52, 0.52); drawSwords(c); c.restore(); }
  else small(kind === 'gather' ? 'pick' : 'hammer', 0.5);
}

const DIGITS: Pt[][][] = [
  [[[20, 7], [10, 13], [8, 25], [12, 37], [20, 41], [29, 36], [32, 24], [29, 12], [20, 7]]],
  [[[11, 15], [22, 7], [22, 24], [22, 41]]],
  [[[10, 15], [16, 7], [27, 9], [30, 18], [22, 28], [9, 40]], [[9, 40], [32, 40]]],
  [[[10, 10], [20, 6], [29, 13], [26, 21], [17, 23]], [[17, 23], [29, 26], [31, 35], [21, 42], [9, 38]]],
  [[[24, 7], [8, 30]], [[8, 30], [34, 29]], [[25, 18], [25, 42]]],
  [[[30, 8], [13, 8]], [[13, 8], [11, 22]], [[11, 22], [23, 19], [31, 28], [27, 39], [17, 42], [9, 38]]],
  [[[27, 7], [14, 17], [9, 30], [15, 41], [26, 40], [31, 30], [24, 22], [11, 27]]],
  [[[9, 8], [32, 8]], [[32, 8], [22, 24], [16, 42]]],
  [[[20, 23], [11, 17], [14, 8], [25, 7], [29, 15], [20, 23], [9, 31], [13, 41], [26, 41], [31, 32], [20, 23]]],
  [[[29, 20], [17, 26], [9, 18], [14, 8], [25, 7], [31, 16], [28, 31], [17, 42]]],
];
/** Valkoinen numero, väri annetaan piirrettäessä. */
export function drawDigit(c: Ctx, n: number): void { // 40 x 48
  const p = new Pen(c, 470 + n, '#ffffff', 0.25);
  // Kaksi vetoa päällekkäin: kynän ohenevat päät eivät jää hennoiksi.
  for (const l of DIGITS[n]) { p.line(l, 7); p.line([...l].reverse(), 7); }
}

/** Yksi kynänveto reittiviivaan, valkoinen. */
export function drawDash(c: Ctx, v: number): void { // 64 x 12
  const r = rand(520 + v), up: Pt[] = [], down: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, half = (2.6 + r() * 1.3) * Math.min(1, Math.sin(Math.PI * (0.12 + t * 0.76)) * 1.7);
    const mid = 6 + (r() - 0.5) * 0.9;
    up.push([2 + t * 60, mid - half]); down.unshift([2 + t * 60, mid + half]);
  }
  new Pen(c, 521 + v, '#fff', 0.2).shape([...up, ...down], '#fff');
}
export function drawDashHalo(c: Ctx): void { // 64 x 16
  c.filter = 'blur(1px)'; c.fillStyle = '#fff';
  c.beginPath(); c.roundRect(3, 3, 58, 10, 5); c.fill();
}

export function drawSwords(c: Ctx): void { // 96 x 96, hyökkäyksen pääte
  const p = new Pen(c, 470, '#4a150d', 0.5);
  for (const f of [1, -1]) {
    c.save(); c.translate(48, 48); c.rotate(f * 0.78); c.translate(-48, -48);
    p.shape([[43, 66], [43, 16], [48, 4], [53, 16], [53, 66]], '#f5ead0', 3.6, '#4a150d', 0);
    p.line([[32, 67], [64, 67]], 7, '#4a150d'); p.line([[48, 68], [48, 86]], 7, '#b23a2c');
    c.restore();
  }
}

export function drawStamp(c: Ctx, text: string): void { // 320 x 112
  const p = new Pen(c, 480, '#a3180e', 1.4);
  c.save(); c.translate(160, 56); c.rotate(-0.07); c.translate(-160, -56);
  p.shape([[14, 18], [306, 18], [306, 94], [14, 94]], 'rgba(250,236,200,.93)', 7, '#a3180e', 0.02);
  p.shape([[23, 27], [297, 27], [297, 85], [23, 85]], null, 2.6, '#a3180e', 0.02);
  c.fillStyle = '#a3180e'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '54px "IM Fell English", Georgia, serif';
  c.fillText(text, 160, 59, 262);
  c.restore();
}

// ---- Toistuvat pintakuviot ---- (reunat jatkuvat saumattomasti)

function wrapped(size: number, x: number, y: number, r: number, f: (x: number, y: number) => void): void {
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
    const X = x + dx, Y = y + dy;
    if (X > -r && Y > -r && X < size + r && Y < size + r) f(X, Y);
  }
}

export function drawParchment(c: Ctx, size: number): void {
  const r = rand(11);
  c.fillStyle = '#ead8ad'; c.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const R = 30 + r() * 120, dark = r() < 0.5, a = 0.015 + r() * 0.03;
    wrapped(size, r() * size, r() * size, R, (x, y) => {
      const g = c.createRadialGradient(x, y, 0, x, y, R);
      const col = dark ? '176,132,74' : '255,246,216';
      g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g; c.fillRect(x - R, y - R, 2 * R, 2 * R);
    });
  }
  for (let i = 0; i < 2600; i++) { // kuidut
    const a = r() * 6.28, l = 4 + r() * 16, bend = (r() - 0.5) * 6;
    c.strokeStyle = r() < 0.55 ? `rgba(130,92,48,${0.04 + r() * 0.1})` : `rgba(255,250,228,${0.08 + r() * 0.16})`;
    c.lineWidth = 0.5 + r() * 0.8;
    wrapped(size, r() * size, r() * size, 24, (x, y) => {
      c.beginPath(); c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + bend, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    });
  }
  for (let i = 0; i < 420; i++) {
    const R = 0.5 + r() * r() * 2;
    c.fillStyle = `rgba(110,72,34,${0.08 + r() * 0.16})`;
    wrapped(size, r() * size, r() * size, R, (x, y) => { c.beginPath(); c.arc(x, y, R, 0, 7); c.fill(); });
  }
}

export function drawGrass(c: Ctx, size: number): void {
  const r = rand(21);
  c.fillStyle = '#a5bd68'; c.fillRect(0, 0, size, size);
  const cols = ['150,180,88', '186,202,122', '140,170,84', '196,200,120'];
  for (let i = 0; i < 1500; i++) { // leveät siveltimenvedot
    const a = -0.35 + (r() - 0.5) * 0.7, l = 18 + r() * 46, w = 5 + r() * 12;
    c.strokeStyle = `rgba(${cols[Math.floor(r() * 4)]},${0.1 + r() * 0.17})`; c.lineWidth = w; c.lineCap = 'round';
    wrapped(size, r() * size, r() * size, 80, (x, y) => {
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 - 5, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    });
  }
  for (let i = 0; i < 620; i++) { // lyhyet korret
    const h = 4 + r() * 5, s = (r() - 0.5) * 5;
    c.strokeStyle = `rgba(88,120,56,${0.2 + r() * 0.28})`; c.lineWidth = 1.5;
    wrapped(size, r() * size, r() * size, 12, (x, y) => { c.beginPath(); c.moveTo(x, y); c.lineTo(x + s, y - h); c.stroke(); });
  }
}

export function drawWater(c: Ctx, size: number): void {
  const r = rand(31);
  c.fillStyle = '#6ba3b5'; c.fillRect(0, 0, size, size);
  const cols = ['92,150,172', '132,184,192', '84,138,164', '120,172,184'];
  for (let i = 0; i < 700; i++) {
    const l = 24 + r() * 70, w = 3 + r() * 9;
    c.strokeStyle = `rgba(${cols[Math.floor(r() * 4)]},${0.12 + r() * 0.2})`; c.lineWidth = w; c.lineCap = 'round';
    wrapped(size, r() * size, r() * size, 110, (x, y) => {
      c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + l * 0.3, y - 7, x + l * 0.6, y + 7, x + l, y); c.stroke();
    });
  }
}
