// Koodilla piirretyt väliaikaiset kuvat. Vain art.ts käyttää näitä.
import type { Season, SnowMarkKind } from '../sim/types';
import { newCanvas, Pen, rand, type Ctx, type Pt } from './pen';
import { activeColor, shiftShade, type TeamSide } from './tint';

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
const SPRING_LEAVES: Leaf[] = [
  { base: '#6ca340', dark: '#47782e', light: '#99c958' },
  { base: '#5d984a', dark: '#3b6d38', light: '#88bf60' },
  { base: '#84ab42', dark: '#5e822e', light: '#b2d15e' },
];
const AUTUMN_LEAVES: Leaf[] = [
  { base: '#cf6a28', dark: '#923d18', light: '#ea9b3e' },
  { base: '#d99e2e', dark: '#9e6a1a', light: '#f2ca58' },
  { base: '#b5432c', dark: '#7c2519', light: '#d86944' },
];
const WINTER_LEAVES: Leaf[] = [
  { base: '#b7cade', dark: '#6d8296', light: '#eef5fc' },
  { base: '#adc2d6', dark: '#62788d', light: '#e8f2fa' },
  { base: '#c2d3e3', dark: '#758a9e', light: '#f2f7fc' },
];
const PINE: Leaf = { base: '#3d6e4c', dark: '#264b38', light: '#5f9160' };
const AUTUMN_PINE: Leaf = { base: '#335e43', dark: '#1e3e2f', light: '#4f7c54' };
const WINTER_PINE: Leaf = { base: '#2c5446', dark: '#1b3931', light: '#477262' };

function roundTree(p: Pen, x: number, y: number, s: number, look: Look, leaf: Leaf, season: Season = 'summer'): void {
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
    if (season === 'winter') {
      // Paksu lumihuntu latvan yläosassa ja pehmeä varjoreuna
      p.oval(x - 1 * s, cy - 12 * s, r * 1.02, r * 0.72, '#d5e5f2');
      p.oval(x - 4 * s, cy - 16 * s, r * 0.94, r * 0.62, '#f3f8fd');
      p.oval(x - 10 * s, cy - 20 * s, r * 0.52, r * 0.32, '#ffffff');
    } else if (season === 'spring') {
      // Kevään kevyet kukinnot
      const cols = ['#fff6ee', '#f7d6df', '#fff3c4'];
      for (let i = 0; i < 6; i++) {
        const bx = x + (p.r() - 0.5) * r * 1.35, by = cy + (p.r() - 0.6) * r * 1.1;
        p.oval(bx, by, 3.1 * s, 2.7 * s, cols[i % cols.length]);
      }
    }
  });
  const arc = (ax: number, ay: number, w: number): void =>
    p.line([[x + (ax - 6) * s, cy + ay * s], [x + ax * s, cy + (ay + 4.5) * s], [x + (ax + 6) * s, cy + (ay - 1) * s]], w);
  if (ink) {
    p.hatch([x + 6 * s, cy + 19 * s], [x + 23 * s, cy - 2 * s], [-6 * s, -8 * s], 6, 1.7);
    arc(-9, -8, 1.9); arc(3, -14, 1.7); arc(-10, 8, 1.7);
  } else { arc(-9, -6, 1.8); arc(6, 3, 1.8); arc(-4, 12, 1.6); }
}

function pineTree(p: Pen, x: number, y: number, s: number, look: Look, leaf: Leaf, season: Season = 'summer'): void {
  const ink = look === 'ink';
  p.shape([[x - 3.5 * s, y], [x - 3 * s, y - 16 * s], [x + 3 * s, y - 16 * s], [x + 4 * s, y]],
    ink ? PAPER : '#6f4e31', 2.4, INK, 0.2);
  const tiers = 4, left: Pt[] = [], right: Pt[] = [];
  const tierInfo: { wy: number; w: number }[] = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, wy = y - (12 + 62 * t) * s, w = (25 - 19 * t) * s * (0.94 + p.r() * 0.12);
    tierInfo.push({ wy, w });
    left.push([x - w, wy + 3 * s], [x - w * 0.5, wy - 9 * s]);
    right.push([x + w, wy + 3 * s], [x + w * 0.5, wy - 9 * s]);
  }
  const pts: Pt[] = [...left, [x, y - 92 * s], ...right.reverse()];
  p.within(pts, ink ? PAPER : leaf.base, 3.2, () => {
    if (ink) return;
    p.shape([[x + 3 * s, y - 94 * s], [x + 30 * s, y - 4 * s], [x + 1 * s, y - 4 * s]], leaf.dark, 0, INK, 0.2);
    p.line([[x - 5 * s, y - 72 * s], [x - 14 * s, y - 36 * s], [x - 17 * s, y - 16 * s]], 5 * s, leaf.light);
    if (season === 'winter') {
      // Lumityynyt kuusen jokaisella oksakerroksella
      for (let i = 0; i < tiers; i++) {
        const { wy, w } = tierInfo[i];
        p.shape([
          [x - w * 0.98, wy + 0.5 * s],
          [x - w * 0.45, wy - 7.5 * s],
          [x, wy - 10.5 * s],
          [x + w * 0.48, wy - 7.2 * s],
          [x + w * 0.95, wy + 0.5 * s],
          [x + w * 0.5, wy - 1.5 * s],
          [x, wy + 1.5 * s],
          [x - w * 0.5, wy - 1.5 * s],
        ], '#d4e4f2', 0, INK, 0.25);
        p.shape([
          [x - w * 0.9, wy - 1 * s],
          [x - w * 0.42, wy - 8 * s],
          [x, wy - 11.2 * s],
          [x + w * 0.45, wy - 7.8 * s],
          [x + w * 0.85, wy - 1.2 * s],
          [x + w * 0.35, wy - 3.2 * s],
          [x - w * 0.1, wy - 1.2 * s],
          [x - w * 0.5, wy - 3 * s],
        ], '#f4f8fd', 0, INK, 0.2);
      }
      // Lumihuippu latvaan
      p.shape([[x, y - 92 * s], [x + 6.5 * s, y - 77 * s], [x, y - 75 * s], [x - 6.5 * s, y - 77 * s]], '#f6faff', 0, INK, 0.15);
    }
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

export function drawTree(c: Ctx, look: Look, v: number, season: Season = 'summer'): void {
  const p = new Pen(c, 40 + v, INK);
  const pal = season === 'autumn' ? AUTUMN_LEAVES : season === 'winter' ? WINTER_LEAVES : season === 'spring' ? SPRING_LEAVES : GREENS;
  const pine = season === 'autumn' ? AUTUMN_PINE : season === 'winter' ? WINTER_PINE : PINE;
  const g = pal[v % 3];
  if (look === 'colour') shade(c, 66, 115, 40, 9, season === 'winter' ? 0.16 : 0.22);
  switch (v) {
    case 0: roundTree(p, 64, 116, 1.12, look, g, season); break;
    case 1: roundTree(p, 43, 107, 0.82, look, pal[2], season); roundTree(p, 80, 116, 0.98, look, g, season); break;
    case 2: pineTree(p, 64, 116, 1.12, look, pine, season); break;
    case 3: pineTree(p, 43, 109, 0.86, look, pine, season); pineTree(p, 82, 116, 1.02, look, pine, season); break;
    case 4: pineTree(p, 88, 107, 0.92, look, pine, season); roundTree(p, 48, 116, 0.95, look, g, season); break;
    default: roundTree(p, 64, 103, 0.8, look, pal[1], season); roundTree(p, 37, 115, 0.74, look, g, season);
      roundTree(p, 91, 116, 0.78, look, pal[0], season);
  }
}

export function shade(c: Ctx, x: number, y: number, rx: number, ry: number, a = 0.22): void {
  c.save(); c.translate(x, y); c.scale(1, ry / rx);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(40,34,20,${a})`); g.addColorStop(0.6, `rgba(40,34,20,${a * 0.7})`); g.addColorStop(1, 'rgba(40,34,20,0)');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, rx, 0, 7); c.fill(); c.restore();
}

// ---- Vuoret ---- (laatikko 192 x 160, juuri kohdassa 96, 146)

export function drawMountain(c: Ctx, look: Look, v: number, winter = false): void {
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
    p.within(outline, ink ? PAPER : winter ? '#979ca6' : '#a79a84', 0, () => {
      if (!ink) {
        p.shape([...ridge, [x + w * 0.3, y + 8], [x + w * 0.7, y + 8], ...[...R].reverse()], winter ? '#6e7989' : '#7d705f', 0, INK, 0.3);
        p.line([L[1], [x - w * 0.22, y - h * 0.34], [top[0] - 9, y - h * 0.62]], 7, winter ? '#cfd9e3' : '#bfb299');
        // Lumihuippu (talvella selvästi laajempi lumipeite)
        const s = h * (winter ? 0.56 : 0.34);
        p.shape([[top[0], top[1] - 6], [top[0] + s * 0.78, top[1] + s], [top[0] + s * 0.36, top[1] + s * 0.72],
          [top[0] + s * 0.1, top[1] + s * 1.12], [top[0] - s * 0.22, top[1] + s * 0.7], [top[0] - s * 0.82, top[1] + s * 1.05]],
        winter ? '#f4f8fc' : '#f3efe2', 1.8, INK, 0.2);
        p.shape([[top[0] + 2, top[1]], [top[0] + s * 0.78, top[1] + s], [top[0] + s * 0.36, top[1] + s * 0.72], [top[0] + s * 0.14, top[1] + s]],
          winter ? '#c8d9e8' : '#c9ccd0', 0, INK, 0.2);
        // Juuri: kesällä ruohoa, talvella lumihankea
        p.shape([[x - w, y + 10], [x - w * 0.45, y - 5], [x - w * 0.1, y - 9], [x + w * 0.3, y - 4], [x + w, y + 10]],
          winter ? 'rgba(232,241,249,.82)' : 'rgba(122,148,78,.55)');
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

export function drawHouse(c: Ctx, look: Look, v: number, winter = false): void {
  const ink = look === 'ink';
  const p = new Pen(c, 130 + v, INK, 0.8);
  const roofs = ['#b9572f', '#c7973f', '#a8552f', '#8d4b39'];
  const roof = ink ? PAPER : roofs[v], wall = ink ? PAPER : '#efe0bd', side = ink ? PAPER : '#d3bd92';
  if (!ink) shade(c, 68, 110, 52, 11);
  if (v === 3) { // Kirkko
    p.shape([[52, 110], [52, 74], [104, 70], [106, 108]], side, 3, INK, 0.05);
    p.shape([[47, 78], [58, 52], [103, 48], [112, 73]], roof, 3.2, INK, 0.05);
    if (winter && !ink) {
      p.shape([[49, 70], [58, 50], [103, 46], [110, 66], [90, 68], [72, 65], [56, 70]], '#f4f8fd', 2.2, INK, 0.12);
      p.line([[55, 67], [82, 65], [108, 64]], 3.2, '#cce0ee');
    }
    p.shape([[28, 112], [28, 48], [54, 48], [54, 112]], wall, 3, INK, 0.05);
    p.shape([[23, 51], [41, 10], [59, 50]], ink ? PAPER : '#6d6d78', 3.2, INK, 0.05);
    if (winter && !ink) {
      p.shape([[28, 39], [41, 10], [54, 38], [45, 35], [37, 40]], '#f4f8fd', 1.8, INK, 0.1);
    }
    p.line([[41, 11], [41, -0]], 2.6); p.line([[36, 5], [46, 5]], 2.4);
    p.shape([[35, 112], [35, 96], [41, 89], [47, 96], [47, 112]], ink ? INK : '#6b4527', 2, INK, 0.2);
    p.oval(41, 66, 4, 5, ink ? INK : '#4a5d73', 1.6);
    if (ink) p.hatch([64, 54], [106, 52], [5, 18], 8, 1.6); else if (!winter) p.hatch([66, 56], [104, 53], [4, 15], 6, 1.5, 'rgba(59,40,24,.45)');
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
    } else if (winter) {
      // Paksu lumikerros katon päällä, räystään reuna pilkistää alta
      p.shape([[37, 36], [92, 32], [112, 65], [96, 68], [80, 64], [61, 71]], '#d2e3f0', 0, INK, 0.12);
      p.shape([[38, 36], [92, 32], [110, 61], [94, 63], [77, 59], [58, 66]], '#f5f9fd', 0, INK, 0.12);
      p.line([[43, 40], [90, 36]], 4, '#ffffff');
    } else {
      for (let j = 0; j < 3; j++) p.line([[38 + j * 6, 48 + j * 10], [112, 43 + j * 10]], 1.6, 'rgba(59,40,24,.5)');
      p.line([[43, 41], [90, 37]], 4, 'rgba(255,235,190,.45)');
    }
  }, 0.05);
  p.line([[39, 38], [18, 77]], 4.2);
  if (winter && !ink) p.line([[39, 36], [22, 67]], 4.2, '#f4f8fd');
  p.shape([[34, 110], [34, 90], [46, 90], [46, 111]], ink ? INK : '#6b4527', 2, INK, 0.15);
  p.shape([[70, 97], [70, 85], [81, 84], [81, 96]], ink ? PAPER : '#57708a', 2, INK, 0.1);
  if (v !== 1) p.shape([[89, 96], [89, 84], [99, 83], [99, 94]], ink ? PAPER : '#57708a', 2, INK, 0.1);
  if (ink) p.hatch([64, 108], [102, 103], [0, -6], 8, 1.3);
  // Savupiippu ja savu
  p.shape([[80, 42], [80, 20], [91, 19], [91, 41]], ink ? PAPER : '#9a8a78', 2.6, INK, 0.05);
  if (winter && !ink) p.oval(85.5, 20, 6.5, 2.8, '#f4f8fd', 1.5);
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

export function drawTuft(c: Ctx, look: Look, v: number, season: Season = 'summer'): void {
  const ink = look === 'ink';
  const p = new Pen(c, 230 + v, INK, 0.6);
  const col = ink ? 'rgba(59,40,24,.75)' : season === 'autumn' ? '#9c7838' : season === 'spring' ? '#4d8734' : '#56793a';
  const blades: Pt[][] = [[[26, 40], [22, 30], [15, 24]], [[31, 40], [31, 26], [29, 16]], [[36, 40], [40, 30], [48, 23]]];
  for (const b of blades) p.line(b, 3, col);
  if (v === 1) p.line([[48, 41], [51, 34], [57, 31]], 2.4, col);
  if (!ink && season === 'spring') {
    const fl = v === 0 ? ['#fff2a6', '#ffffff'] : v === 1 ? ['#f6c1d6', '#fff2a6'] : ['#d9c7f8', '#f2e6b8'];
    p.oval(29, 14, 4.4, 4.4, fl[0], 1.1);
    p.oval(49, 22, 4.2, 4.2, fl[1], 1.1);
    if (v !== 0) p.oval(14, 23, 3.8, 3.8, '#ffe070', 1.1);
  } else {
    if (v === 2 && !ink && season !== 'autumn') { p.oval(29, 14, 4.5, 4.5, '#f2e6b8', 1.2); p.oval(50, 22, 4.5, 4.5, '#e6c04c', 1.2); p.oval(14, 23, 4, 4, '#f2e6b8', 1.2); }
    if (v === 2 && ink) { p.oval(29, 14, 3.4, 3.4, null, 1.8); p.oval(50, 22, 3.4, 3.4, null, 1.8); }
  }
}

/** Talven lumijäljet ja taistelumerkit (laatikko 64 x 64, keskipiste 32, 32, kulkusuunta oikealle). */
export function drawSnowMark(c: Ctx, kind: SnowMarkKind): void {
  const p = new Pen(c, 550 + kind.charCodeAt(0) * 7, '#586d82', 0.45);
  if (kind === 'foot') {
    // Kaksi pientä kengänjälkeä lumessa
    for (const [x, y] of [[24, 25], [40, 38]] as Pt[]) {
      p.oval(x + 1, y + 1.5, 6.8, 3.7, 'rgba(244,249,254,.65)');
      p.oval(x, y, 6.2, 3.2, 'rgba(116,142,168,.78)');
      p.oval(x - 1, y - 0.6, 3.6, 1.8, 'rgba(84,110,136,.62)');
    }
  } else if (kind === 'hoof') {
    // Kavionjälkipari
    for (const [x, y] of [[22, 24], [42, 39]] as Pt[]) {
      p.oval(x + 1, y + 1, 7.2, 6.2, 'rgba(244,249,254,.6)');
      p.oval(x, y, 6.4, 5.4, 'rgba(104,130,156,.82)');
      p.oval(x - 1.6, y, 3.4, 3.2, 'rgba(218,232,244,.85)');
    }
  } else if (kind === 'wheel') {
    // Katapultin / vaunun rinnakkaiset pyöränurat
    for (const y of [20, 44]) {
      p.line([[6, y + 1.5], [58, y + 1.5]], 7.2, 'rgba(244,249,254,.55)');
      p.line([[6, y], [58, y]], 5.8, 'rgba(114,139,165,.74)');
      p.line([[8, y - 0.5], [56, y - 0.5]], 2.2, 'rgba(82,106,132,.52)');
    }
  } else if (kind === 'heavy') {
    // Raskaan jätin syvät jäljet
    for (const [x, y] of [[21, 24], [43, 40]] as Pt[]) {
      p.oval(x + 1.5, y + 2, 11.5, 7.6, 'rgba(244,249,254,.62)');
      p.oval(x, y, 10.2, 6.5, 'rgba(98,122,148,.82)');
      p.oval(x - 1, y - 0.8, 6.5, 4.2, 'rgba(68,90,114,.62)');
    }
  } else if (kind === 'scuff') {
    // Tallattu taistelulumi ja paljastunut jäämaa
    p.oval(32, 32, 22, 16, 'rgba(126,144,162,.48)');
    p.oval(29, 30, 14, 10, 'rgba(104,96,88,.44)');
    p.oval(38, 36, 11, 7.5, 'rgba(92,110,128,.52)');
    p.line([[16, 26], [30, 35], [47, 29]], 2.4, 'rgba(72,88,104,.55)');
    p.line([[20, 40], [38, 32]], 2, 'rgba(245,250,255,.55)');
  } else if (kind === 'blood') {
    // Taistelun verijäljet lumessa (hillitty ruosteenpunainen satukirjasävy)
    p.oval(31, 32, 12, 8.5, 'rgba(148,34,26,.62)');
    p.oval(41, 27, 6.5, 4.8, 'rgba(132,26,20,.58)');
    p.oval(21, 38, 5, 3.6, 'rgba(156,42,32,.52)');
    p.oval(36, 40, 4, 3, 'rgba(122,22,18,.55)');
    p.oval(28, 31, 6, 4, 'rgba(108,18,16,.55)');
  } else if (kind === 'arrow') {
    // Lumeen jäänyt nuoli
    p.line([[10, 34], [52, 30]], 4.2, 'rgba(94,116,138,.45)');
    p.line([[11, 32], [51, 28]], 2.6, '#5c3c1e');
    p.shape([[48, 24], [57, 27.5], [49, 32]], '#aeb8c0', 1.4, '#362618', 0);
    p.shape([[8, 28], [16, 31], [9, 36]], '#f2ead4', 1.2, '#4a3522', 0);
  } else {
    // Scorch: sulanut nokijälki lumessa
    const g = c.createRadialGradient(32, 32, 3, 32, 32, 27);
    g.addColorStop(0, 'rgba(34,28,24,.72)');
    g.addColorStop(0.5, 'rgba(62,54,48,.52)');
    g.addColorStop(0.78, 'rgba(116,136,154,.36)');
    g.addColorStop(1, 'rgba(116,136,154,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  }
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
/** Joukkueen värin osat: elävällä joukolla tunika ja sen varjo, kartan leimalla kaikki punertavat sävyt. */
const TEAM_PARTS: Record<TeamSide, readonly (keyof Pal)[]> = {
  own: ['main', 'dark'], enemy: ['main', 'dark'],
  mark: ['main', 'dark', 'wood', 'gold', 'horse', 'mane', 'ink', 'plume'],
};
/** Paletti pelaajan värissä: oletusväri (oma sininen, vihollinen punainen) on PALS sellaisenaan. */
export function teamPal(look: UnitLook, color: number | null): Pal {
  const k = PALS[look];
  if (color === null || look === 'ghost') return k;
  const out = { ...k };
  for (const q of TEAM_PARTS[look]) out[q] = shiftShade(k[q], look, color);
  return out;
}
/** Maalattavan kuvan paletti: kuvan nimen väri (tint.ts) vaihtaa joukkueen sävyt. */
export const pal = (look: UnitLook): Pal => (look === 'ghost' ? PALS.ghost : teamPal(look, activeColor(look)));

export function body(p: Pen, k: Pal, x: number, y: number, s: number): void {
  // Saappaat ja tunika
  p.oval(x - 8 * s, y - 2 * s, 8 * s, 5 * s, k.mane, 2.6); p.oval(x + 9 * s, y - 2 * s, 8 * s, 5 * s, k.mane, 2.6);
  p.within([[x - 12 * s, y - 45 * s], [x - 20 * s, y - 8 * s], [x, y - 4 * s], [x + 20 * s, y - 8 * s], [x + 12 * s, y - 45 * s]], k.main, 3.4, () => {
    p.shape([[x + 6 * s, y - 50 * s], [x + 5 * s, y], [x + 30 * s, y], [x + 24 * s, y - 50 * s]], k.dark, 0, k.ink, 0.1);
    p.line([[x - 22 * s, y - 20 * s], [x, y - 17 * s], [x + 22 * s, y - 20 * s]], 5.5 * s, k.wood);
  }, 0.35, k.ink);
}

export function head(p: Pen, k: Pal, x: number, y: number, s: number): void {
  p.oval(x, y, 17 * s, 16 * s, k.skin, 3.2);
  p.oval(x + 5 * s, y + 1 * s, 1.9 * s, 2.8 * s, k.ink); p.oval(x + 12.5 * s, y + 1 * s, 1.7 * s, 2.6 * s, k.ink);
  p.line([[x + 5 * s, y + 8 * s], [x + 9 * s, y + 9.5 * s], [x + 12 * s, y + 7.5 * s]], 1.8);
}

/** Hevonen laukassa. */
export function horse(p: Pen, k: Pal): void {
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
}

/** Hakku, kirves tai vasara pystyssä: ote kohdassa x, y ja terä ylhäällä, isku oikealle. */
export function tool(p: Pen, k: Pal, kind: Tool, x: number, y: number): void {
  const top = y - (kind === 'hammer' ? 40 : 52);
  p.line([[x, y + 9], [x, top]], 8, k.ink); p.line([[x, y + 8], [x, top]], 3.8, k.wood);
  if (kind === 'pick') p.shape([[x - 27, top + 13], [x - 16, top + 1], [x, top - 5], [x + 16, top + 1], [x + 27, top + 13], [x + 14, top + 9], [x, top + 6], [x - 14, top + 9]], k.steel, 3, k.ink, 0.5);
  else if (kind === 'axe') p.shape([[x - 6, top], [x + 5, top - 1], [x + 20, top - 9], [x + 25, top + 6], [x + 19, top + 22], [x + 5, top + 13], [x - 6, top + 12]], k.steel, 3, k.ink, 0.35);
  else p.shape([[x - 14, top - 8], [x + 15, top - 8], [x + 15, top + 9], [x - 14, top + 9]], k.steel, 3, k.ink, 0.1);
}

export type Tool = 'pick' | 'axe' | 'hammer';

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
export function haloed(c: Ctx, look: UnitLook, draw: (f: Ctx) => void, shrink = 1): void {
  const size = c.canvas.width, tall = c.canvas.height, t = c.getTransform();
  const [fig, f] = newCanvas(size, tall);
  f.scale(t.a * shrink, t.d * shrink);
  draw(f);
  const [halo, h] = newCanvas(size, tall);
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

/** Lauttamatka esikatselun viivalla: purjelaiva pyöreässä merkissä. */
export function drawPreviewFerry(c: Ctx): void { // 64 x 64
  const p = new Pen(c, 468, '#33200f', 0.4);
  p.oval(32, 32, 28, 28, '#33200f', 0); p.oval(32, 32, 24.5, 24.5, '#c4efff', 0);
  p.shape([[14, 38], [50, 38], [44, 48], [20, 48]], '#a8733f', 2.6, '#33200f', 0.1);
  p.line([[32, 38], [32, 14]], 3, '#33200f');
  p.shape([[34, 16], [47, 33], [34, 33]], '#fffbe6', 2.2, '#33200f', 0);
  p.shape([[30, 20], [30, 33], [20, 33]], '#fffbe6', 2.2, '#33200f', 0);
}

// ---- Käskyjonon numeroidut pysähdykset ----

/** board = nousu kuljetuksen kyytiin, unload = purku kyydistä, mine = merimiinojen lasku. */
export type StopIcon = 'move' | 'attack' | 'gather' | 'build' | 'cast' | 'follow' | 'board' | 'unload' | 'mine';
export const STOP_ICONS: readonly StopIcon[] = ['move', 'attack', 'gather', 'build', 'cast', 'follow', 'board', 'unload', 'mine'];
const STOP_INK: Record<StopIcon, string> = { move: '#33200f', attack: '#a3200f', gather: '#9a6a12', build: '#7b4a22', cast: '#6a35ad', follow: '#1e667e', board: '#2f7a46', unload: '#a8542a', mine: '#34495a' };
const STOP_PALE: Record<StopIcon, string> = { move: '#fffbe6', attack: '#ffb7a3', gather: '#ffe08a', build: '#efc894', cast: '#dcbcff', follow: '#b8e8f5', board: '#bfeccb', unload: '#ffc9a6', mine: '#c3d3de' };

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
  else if (kind === 'cast') { const s: Pt[] = []; for (let i = 0; i < 8; i++) { const a = i * 0.785, d = i % 2 ? 5 : 17; s.push([86 + Math.sin(a) * d, 28 - Math.cos(a) * d]); } p.shape(s, '#9a5fe6', 2.4, '#35175c', 0); }
  else if (kind === 'follow') {
    p.shape([[75, 16], [97, 16], [97, 29], [86, 42], [75, 29]], '#2e88a6', 2.4, '#153a47', 0);
    p.line([[86, 20], [86, 36]], 2.2, '#fbf1d2');
    p.line([[80, 27], [92, 27]], 2.2, '#fbf1d2');
  }
  else if (kind === 'board' || kind === 'unload') { // kori ja nuoli sisään tai ulos
    p.shape([[73, 18], [99, 18], [96, 27], [76, 27]], '#a8733f', 2.2, '#33200f', 0.1);
    p.line([[72, 18], [100, 18]], 3.2, '#33200f');
    const up = kind === 'board', [y0, y1] = up ? [45, 27] : [25, 45], d = up ? 1 : -1, col = STOP_INK[kind];
    p.line([[86, y0], [86, y1 + d * 6]], 8.5, '#33200f'); p.line([[86, y0], [86, y1 + d * 6]], 4.4, col);
    p.shape([[75, y1 + d * 10], [86, y1 - d * 1], [97, y1 + d * 10]], col, 2.2, '#33200f', 0);
  }
  else if (kind === 'mine') {
    for (const a of [0, 0.785, 1.571, 2.356]) { const x = Math.cos(a) * 15, y = Math.sin(a) * 15; p.line([[86 - x, 28 - y], [86 + x, 28 + y]], 4, '#1d2329'); }
    p.oval(86, 28, 10, 10, '#4a5864', 2.4, '#1d2329');
  }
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
