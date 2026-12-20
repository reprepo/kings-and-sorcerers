// Loitsujen kipinät, hallinnan ja näkymättömyyden merkit sekä paneelin loitsukuvakkeet. Vain art.ts käyttää näitä.
import type { SpellKind } from '../sim/types';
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

export type MagicIcon = SpellKind | 'mana' | 'quill' | 'hammer' | 'clock';
export const MAGIC_ICONS: readonly MagicIcon[] = ['mana', 'mindControl', 'cloak', 'heal', 'fireball', 'iceBridge', 'fog', 'mud', 'headwind', 'lightning', 'raiseDead', 'corpseBlast', 'deadMemory', 'quill', 'hammer', 'clock'];
const hood: Pt[] = [[64, 20], [84, 32], [90, 54], [84, 68], [104, 84], [112, 110], [64, 116], [16, 110], [24, 84], [44, 68], [38, 54], [44, 32]];
const seal = (p: Pen, fill: string, edge: string): void => { p.oval(64, 64, 56, 56, fill, 7, INK); p.oval(64, 64, 48, 48, null, 3, edge); };

/** Säävelhon ja manaajan loitsut: säällä siniset, vihreät ja ruskeat sinetit, kuolleilla mustat. */
function stormIcon(c: Ctx, p: Pen, what: Exclude<SpellKind, 'mindControl' | 'cloak' | 'heal' | 'fireball'>): void {
  const inside = (draw: () => void): void => { c.save(); c.beginPath(); c.arc(64, 64, 46, 0, 7); c.clip(); draw(); c.restore(); };
  const flow = (pts: Pt[], w: number, color: string): void => { p.line(pts, w + 6, INK); p.line(pts, w, color); };
  const skull = (x: number, y: number, s: number, eye: string): void => {
    const at = (pts: Pt[]): Pt[] => pts.map(([a, b]) => [x + a * s, y + b * s]);
    p.shape(at([[-13, 10], [13, 10], [12, 28], [-12, 28]]), '#f4ecd6', 5, INK, 0.25);
    p.shape(at([[-25, 2], [-21, -17], [0, -26], [21, -17], [25, 2], [17, 15], [-17, 15]]), '#f4ecd6', 5, INK, 0.7);
    for (const d of [-10, 10]) { p.oval(x + d * s, y + 1 * s, 7.6 * s, 8.4 * s, INK); p.oval(x + d * s, y + 2 * s, 3.8 * s, 4.2 * s, eye); }
    for (const d of [-5, 5]) p.line([[x + d * s, y + 18 * s], [x + d * s, y + 27 * s]], 3.4, INK);
  };
  if (what === 'iceBridge') { // kaareva jääsilta tumman veden yllä
    seal(p, '#1f5f8f', '#c8f1ff');
    inside(() => {
      glow(c, 64, 44, 44, '190,240,255', 0.7);
      p.shape([[10, 84], [118, 84], [118, 120], [10, 120]], '#123f66', 0, INK, 0);
      for (const y of [94, 104]) p.line([[22, y], [36, y - 5], [50, y], [64, y - 5], [78, y], [92, y - 5], [106, y]], 3.6, '#7fc4e8');
      p.shape([[10, 82], [24, 60], [44, 47], [64, 43], [84, 47], [104, 60], [118, 82], [98, 86], [88, 73], [64, 64], [40, 73], [30, 86]], '#dff7ff', 5.5, INK, 0.5);
      for (const [x, y, u, v] of [[44, 50, 48, 66], [64, 45, 64, 62], [84, 50, 80, 66], [25, 62, 34, 78], [103, 62, 94, 78]]) p.line([[x, y], [u, v]], 3.4, '#6fb9dd');
      for (const [x, h] of [[50, 13], [64, 17], [78, 13]]) p.shape([[x - 4, 67], [x + 4, 67], [x, 67 + h]], '#dff7ff', 2.6, INK, 0);
    });
    p.shape(star(64, 28, 6, 14, 4.5), '#ffffff', 3, INK, 0);
  } else if (what === 'fog') { // pilvi ja sen alla vaeltavat sumuraidat
    seal(p, '#5c6f80', '#dfe8ee');
    inside(() => {
      p.shape([[24, 60], [22, 46], [34, 38], [42, 26], [60, 22], [74, 30], [90, 30], [102, 42], [104, 56], [94, 64], [34, 66]], '#f7fafc', 5.5, INK, 0.95);
      p.line([[42, 46], [52, 38], [62, 42]], 3.6, '#8fa2b1');
      for (const [x0, x1, y] of [[20, 86, 77], [40, 110, 90], [30, 84, 103]]) flow([[x0, y], [(x0 * 2 + x1) / 3, y - 2], [(x0 + x1 * 2) / 3, y + 2], [x1, y]], 5.4, '#dfe8ee');
    });
  } else if (what === 'mud') { // saapas vajoaa mutaan
    seal(p, '#3f5a3a', '#cfe0a4');
    inside(() => {
      p.shape([[48, 18], [78, 18], [76, 54], [98, 64], [102, 80], [46, 80]], '#c98a4a', 5.5, INK, 0.3); p.line([[46, 28], [79, 28]], 6, '#f0d29a');
      p.shape([[6, 82], [26, 76], [44, 82], [60, 74], [82, 80], [102, 73], [122, 82], [122, 124], [6, 124]], '#7a4d28', 5.5, INK, 0.7);
      for (const [x, y, r] of [[40, 95, 6], [70, 98, 8], [92, 92, 5]]) p.oval(x, y, r, r * 0.7, '#a8713f', 3);
      for (const [x, y, r] of [[30, 62, 5.5], [108, 56, 5], [22, 48, 4]]) p.oval(x, y, r, r * 1.15, '#7a4d28', 3.4);
    });
  } else if (what === 'headwind') { // kolme puhurin kiemuraa vasemmalle
    seal(p, '#2a7f86', '#c9f6ef');
    inside(() => {
      flow([[106, 52], [70, 53], [38, 50], [26, 40], [32, 28], [44, 29], [44, 39]], 7.5, '#ffffff');
      flow([[114, 68], [80, 69], [42, 67], [18, 69]], 7.5, '#c9f6ef');
      flow([[104, 84], [80, 84], [54, 84], [44, 93], [50, 104], [62, 102], [61, 93]], 7.5, '#ffffff');
    });
  } else if (what === 'lightning') {
    seal(p, '#2b3566', '#ffe48a');
    inside(() => {
      glow(c, 64, 64, 46, '255,226,110', 0.75);
      p.shape([[60, 22], [86, 22], [74, 50], [93, 50], [51, 108], [60, 71], [39, 71]], '#ffe04a', 6, INK, 0.03);
      p.line([[69, 30], [55, 63]], 4.5, '#fffbe0');
    });
  } else if (what === 'raiseDead') { // luinen käsi nousee haudasta
    seal(p, '#23352c', '#8ff08e');
    inside(() => {
      glow(c, 64, 70, 50, '90,230,100', 0.85);
      const bones: Pt[][] = [[[64, 106], [63, 70]], [[54, 68], [40, 54], [36, 40]], [[60, 64], [54, 40], [53, 24]], [[67, 64], [70, 38], [70, 22]], [[73, 66], [84, 46], [86, 32]], [[74, 74], [90, 70], [98, 60]]];
      for (const b of bones) p.line(b, 14, INK); p.oval(64, 70, 16, 13, INK);
      for (const b of bones) p.line(b, 7.4, '#f4ecd6'); p.oval(64, 70, 11, 8.5, '#f4ecd6');
      p.shape([[6, 96], [28, 90], [46, 97], [64, 90], [84, 97], [102, 90], [122, 98], [122, 124], [6, 124]], '#5d4128', 5.5, INK, 0.5);
    });
  } else if (what === 'corpseBlast') { // kallo räjähdyksen keskellä
    seal(p, '#3a1f2e', '#ff9d6a');
    inside(() => { p.shape(star(64, 63, 10, 48, 29, 0.1), '#f4772a', 5, INK, 0); p.shape(star(64, 63, 10, 36, 25, 0.35), '#ffd35a', 0, INK, 0); skull(64, 60, 0.92, '#ff6a2a'); });
  } else { // deadMemory: kallo ja sen lukema kirjekäärö
    seal(p, '#2c2f4d', '#b7c4ff');
    inside(() => {
      glow(c, 64, 46, 40, '150,180,255', 0.7);
      skull(64, 46, 0.92, '#8fb0ff');
      p.shape([[26, 78], [102, 76], [104, 104], [24, 106]], '#fbf3d9', 5, INK, 0.08);
      for (const [y, x] of [[86, 88], [95, 76]]) p.line([[38, y], [x, y - 1]], 4, '#7d5a3a');
      for (const x of [25, 103]) p.oval(x, 91, 7, 16, '#e3cf9d', 4.4);
    });
  }
}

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
  } else if (what !== 'hammer') {
    stormIcon(c, p, what);
  } else {
    haloed(c, 'own', (f) => {
      const q = new Pen(f, 871, INK, 0.5), k = PALS.own;
      f.translate(64, 64); f.rotate(0.62);
      q.line([[0, 56], [0, -20]], 19, INK); q.line([[0, 54], [0, -20]], 10.5, k.wood);
      q.shape([[-34, -48], [30, -48], [38, -38], [38, -22], [30, -14], [-34, -14]], k.steel, 6.5, INK, 0.1); q.line([[-27, -40], [26, -40]], 5, '#ffffff');
    });
  }
}
