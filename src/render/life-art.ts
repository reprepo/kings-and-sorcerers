// Rakennusten elämä: liehuvat liput, soihdut, potkurit ja tähtipyörät sekä kehityksistä kertovat lisät pihalla.
// Vain art.ts käyttää näitä. building-life.ts sijoittaa ne rakennusten päälle.
import { INK, shade } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';

export const WAVES_OF_CLOTH = 6;
const STEEL = '#cdd4d8', GOLD = '#eebf3f', WOOD = '#a3713f', DARK = '#6b4527', IRON = '#5f666b';
const wave = (i: number, u: number, lag = 0): number => Math.sin((i / WAVES_OF_CLOTH - u * 0.85 + lag) * Math.PI * 2);

/** Liehuva lippukangas, tangon yläpää kohdassa 6, 12. Vaalea, jotta se värjätään joukkueen värillä. Peittää rungon kuvaan piirretyn lipun. */
export function drawCloth(c: Ctx, ragged: boolean, i: number): void { // 64 x 52
  const p = new Pen(c, ragged ? 902 : 901, '#2a1d12', 0.3), top: Pt[] = [], low: Pt[] = [], n = 7;
  for (let k = 0; k <= n; k++) {
    const u = k / n, x = 6 + u * 44, y = 8 + 3.2 * u * wave(i, u);
    top.push([x, y]); low.unshift([x, y + (ragged ? 29 - (k % 2) * 5 + u : 32)]);
  }
  const tip = 2 * wave(i, 1, 0.2), end = top[n]!, foot = low[0]!;
  const tail: Pt[] = ragged ? [[end[0] + 5 + tip, end[1] + 5], [end[0] - 3, end[1] + 12], [end[0] + 7 - tip, end[1] + 19]] : [[end[0] + 6 + tip, end[1] + 1], [end[0] - 2, (end[1] + foot[1]) / 2], [end[0] + 6 - tip, foot[1] - 1]];
  p.within([...top, ...tail, ...low], '#f7f4ee', 2.8, () => {
    for (let k = 0; k < 3; k++) { // laskokset kulkevat kankaan mukana
      const u = (i / WAVES_OF_CLOTH + k / 3) % 1, x = 6 + u * 46;
      p.shape([[x, 0], [x + 7, 0], [x + 4, 52], [x - 3, 52]], 'rgba(40,28,20,.17)', 0, INK, 0.3);
      p.shape([[x - 8, 0], [x - 3, 0], [x - 6, 52], [x - 11, 52]], 'rgba(255,255,255,.5)', 0, INK, 0.3);
    }
  }, 0.35);
}
/** Lisätty lipputanko, tyvi kohdassa 8, 44. */
export function drawPole(c: Ctx): void { const p = new Pen(c, 903, INK, 0.3); p.line([[8, 44], [8, 7]], 4.6, INK, 0); p.line([[8, 43], [8, 8]], 1.8, WOOD, 0); p.oval(8, 6, 3.2, 3.2, GOLD, 1.6); } // 16 x 48

/** Tuulisukka, varren pää kohdassa 6, 30. */
export function drawSock(c: Ctx, i: number): void { // 64 x 64
  const p = new Pen(c, 904, INK, 0.3), at = (u: number): Pt => [6 + u * 46, 30 + 9 * u * u + 6 * u * wave(i, u)], r = (u: number): number => 11 - 7 * u;
  for (let k = 0; k < 4; k++) {
    const a = at(k / 4), b = at((k + 1) / 4), ra = r(k / 4), rb = r((k + 1) / 4);
    p.shape([[a[0], a[1] - ra], [b[0], b[1] - rb], [b[0], b[1] + rb], [a[0], a[1] + ra]], k % 2 ? '#f4ead0' : '#e2682e', 2.2, INK, 0.1);
  }
  p.oval(6, 30, 3, 11, '#7a3416', 2);
}
/** Seinäsoihdun rautapidike, liekin juuri kohdassa 16, 12. */
export function drawBracket(c: Ctx): void { // 32 x 40
  const p = new Pen(c, 905, INK, 0.3);
  p.line([[16, 14], [16, 36]], 6, INK, 0); p.line([[16, 14], [16, 35]], 2.8, DARK, 0);
  p.shape([[8, 10], [24, 10], [21, 20], [11, 20]], IRON, 2.4, INK, 0);
}
/** Nuotio: kivikehä ja halot, liekin juuri kohdassa 32, 26. */
export function drawCamp(c: Ctx): void { // 64 x 48
  const p = new Pen(c, 906, INK, 0.5);
  shade(c, 32, 34, 28, 9, 0.35);
  for (const [a, b] of [[[14, 34], [46, 20]], [[18, 20], [50, 34]]] as [Pt, Pt][]) { p.line([a, b], 9, INK, 0); p.line([a, b], 5, DARK, 0); }
  for (let i = 0; i < 9; i++) { const a = 0.15 + (i / 8) * (Math.PI - 0.3), x = 32 + Math.cos(a) * 25, y = 27 + Math.sin(a) * 12; p.oval(x, y, 5.5, 4.4, i % 2 ? '#a89a82' : '#8f8577', 2.2); }
}
/** Potkuri tai puupyörä edestä. */
export function drawProp(c: Ctx): void { // 48 x 48
  const p = new Pen(c, 907, INK, 0.2);
  for (const a of [0, Math.PI]) p.save(1, 0, 0, () => { c.translate(24, 24); c.rotate(a); p.shape([[0, -3], [10, -6], [20, -4], [21, 1], [10, 3], [0, 3]], '#c79a62', 2.2, INK, 0.5); });
  p.oval(24, 24, 4.4, 4.4, GOLD, 2);
}
/** Polku- tai vinssipyörä, joka peittää rungon kuvaan piirretyn pyörän. */
export function drawSpinWheel(c: Ctx, rough: boolean): void { // 80 x 80
  const p = new Pen(c, rough ? 909 : 908, INK, 0.3), R = 33;
  p.oval(40, 40, R, R, rough ? '#6b4a2c' : '#8a6238', 5);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; p.line([[40 + Math.cos(a) * 7, 40 + Math.sin(a) * 7], [40 + Math.cos(a) * (R - 3), 40 + Math.sin(a) * (R - 3)]], 5, INK, 0); p.line([[40 + Math.cos(a) * 7, 40 + Math.sin(a) * 7], [40 + Math.cos(a) * (R - 3), 40 + Math.sin(a) * (R - 3)]], 2.2, rough ? '#a87c4e' : '#d0a468', 0); }
  p.oval(40, 40, R - 1, R - 1, null, 3.4, rough ? '#a87c4e' : '#d0a468'); p.oval(40, 40, 7, 7, rough ? '#9aa1a6' : GOLD, 2.6);
}
/** Ilotulitteiden tähtipyörä, viisi väristä siipeä levyn päällä. */
export function drawStarWheel(c: Ctx, rough: boolean): void { // 64 x 64
  const p = new Pen(c, rough ? 911 : 910, INK, 0.2), colors = rough ? ['#d8432f', '#f1c232', '#d8432f', '#c9a46e', '#f1c232'] : ['#d8432f', '#3f74bd', '#f1c232', '#3e9a4a', '#9b4fc9'], R = 26;
  p.oval(32, 32, R, R, rough ? '#5a3b22' : '#4a3524', 3);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, b = a + 0.95; p.shape([[32, 32], [32 + Math.cos(a) * (R - 1), 32 + Math.sin(a) * (R - 1)], [32 + Math.cos(b) * R * 0.74, 32 + Math.sin(b) * R * 0.74]], colors[i]!, 2, INK, 0.3); }
  p.oval(32, 32, 6, 6, rough ? '#9aa1a6' : GOLD, 2.2);
}
/** Laajeneva radioaalto, valkoinen ja värjättävä. */
export function drawSignal(c: Ctx): void { // 96 x 96
  c.lineCap = 'round';
  for (const [w, a] of [[9, 0.25], [4, 0.9]] as const) for (const s of [0, Math.PI]) { c.strokeStyle = `rgba(255,255,255,${a})`; c.lineWidth = w; c.beginPath(); c.arc(48, 48, 40, s - 0.75, s + 0.75); c.stroke(); }
}
export function drawStarlet(c: Ctx): void { // 32 x 32
  const p = new Pen(c, 912, '#8a5c1e', 0.1), pts: Pt[] = [];
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 5 : 12; pts.push([16 + Math.cos(a) * r, 16 + Math.sin(a) * r]); }
  p.shape(pts, '#ffe27a', 2, '#8a5c1e', 0);
}

// ---- Kehityksistä kertovat lisät ---- Juuri kohdassa 32, 58. Taso 1–3: joka tasolla enemmän ja kalliimpaa tavaraa.
export const GEAR_ART = ['weapons', 'armor', 'siege', 'bows', 'arrows'] as const;
export type GearArt = (typeof GEAR_ART)[number];
export const LORE_ART = ['explosives', 'beasts', 'forbiddenMagic', 'heavyShips', 'diving'] as const;
export type LoreArt = (typeof LORE_ART)[number];

function sword(p: Pen, x: number, y: number, metal: string, hilt: string): void { // kärki alhaalla telineessä
  p.shape([[x - 2.6, y - 28], [x + 2.6, y - 28], [x + 2.6, y - 5], [x, y], [x - 2.6, y - 5]], metal, 1.8, INK, 0);
  p.line([[x - 7, y - 29], [x + 7, y - 29]], 5, INK, 0); p.line([[x - 6, y - 29], [x + 6, y - 29]], 2.4, hilt, 0);
  p.line([[x, y - 30], [x, y - 38]], 5, INK, 0); p.line([[x, y - 30], [x, y - 37]], 2.2, DARK, 0); p.oval(x, y - 39, 2.6, 2.6, hilt, 1.4);
}
export function drawGear(c: Ctx, what: GearArt, tier: number): void { // 64 x 64
  const p = new Pen(c, 920 + tier, INK, 0.35), metal = ['#b9a48a', STEEL, '#fff0b0'][tier - 1]!, hilt = tier === 3 ? '#d8432f' : tier === 2 ? GOLD : WOOD;
  shade(c, 32, 58, 24, 6, 0.32);
  if (what === 'weapons') {
    for (let i = 0; i < tier; i++) sword(p, 32 + (i - (tier - 1) / 2) * 14, 54, metal, hilt);
    for (const x of [9, 55]) { p.line([[x, 59], [x, 30]], 6.4, INK, 0); p.line([[x, 58], [x, 31]], 3, WOOD, 0); }
    for (const y of [38, 52]) { p.line([[6, y], [58, y]], 6, INK, 0); p.line([[7, y], [57, y]], 2.8, WOOD, 0); }
  } else if (what === 'armor') {
    const plate = ['#a8713f', '#b9c2c8', '#f0c648'][tier - 1]!;
    p.line([[32, 60], [32, 20]], 6, INK, 0); p.line([[32, 59], [32, 20]], 2.8, WOOD, 0); p.line([[22, 60], [42, 60]], 5, INK, 0);
    p.shape([[16, 25], [26, 21], [38, 21], [48, 25], [44, 38], [42, 50], [32, 54], [22, 50], [20, 38]], plate, 2.8, INK, 0.3);
    p.line([[32, 24], [32, 51]], 1.8); p.line([[22, 40], [42, 40]], 1.8);
    if (tier > 1) for (const d of [-1, 1]) p.oval(32 + d * 16, 27, 7, 6, plate, 2.4);
    p.shape([[23, 18], [24, 8], [32, 3], [40, 8], [41, 18], [32, 20]], plate, 2.6, INK, 0.4); p.line([[26, 13], [38, 13]], 3);
    if (tier === 3) p.shape([[32, 4], [28, -1], [40, 0], [46, 9], [38, 6]], '#d8432f', 1.8, INK, 0.5);
  } else if (what === 'siege') {
    const ball = ['#a89a82', '#5d636b', '#4a4d55'][tier - 1]!, rows = tier === 1 ? 2 : 3;
    for (let j = 0; j < rows; j++) for (let i = 0; i < rows - j; i++) {
      const x = 32 + (i - (rows - j - 1) / 2) * 15, y = 51 - j * 12;
      if (tier === 3) for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.3; p.shape([[x + Math.cos(a - 0.3) * 7, y + Math.sin(a - 0.3) * 7], [x + Math.cos(a) * 12, y + Math.sin(a) * 12], [x + Math.cos(a + 0.3) * 7, y + Math.sin(a + 0.3) * 7]], GOLD, 1.4, INK, 0); }
      p.oval(x, y, 7.6, 7.6, ball, 2.6); p.oval(x - 2.4, y - 2.6, 1.8, 1.5, 'rgba(255,255,255,.75)');
    }
  } else if (what === 'bows') {
    for (const x of [8, 56]) { p.line([[x, 59], [x, 18]], 6.4, INK, 0); p.line([[x, 58], [x, 19]], 3, DARK, 0); }
    p.line([[5, 20], [59, 20]], 6, INK, 0); p.line([[6, 20], [58, 20]], 2.8, DARK, 0);
    for (let i = 0; i < tier; i++) {
      const x = 28 + (i - (tier - 1) / 2) * 14, col = ['#c08f55', '#8a4a24', '#f0c648'][tier - 1]!, arc: Pt[] = [[x, 17], [x + 8, 24], [x + 11, 36], [x + 8, 48], [x, 55]];
      p.line([[x, 18], [x, 54]], 1.6, '#f6ecd0', 0); p.line(arc, 6.4); p.line(arc, 3.2, col);
    }
  } else {
    const n = 2 + tier * 2, tip = ['#a89a82', STEEL, '#ffb02e'][tier - 1]!; // nuolet tynnyrissä kärjet ylöspäin
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) - 0.5 : 0, x = 32 + u * 22, X = 32 + u * 40, y = 12 + Math.abs(u) * 10 + (i % 2) * 5;
      p.line([[x, 40], [X, y]], 4, INK, 0); p.line([[x, 40], [X, y + 1]], 1.8, '#e3c188', 0); p.shape([[X - 4, y + 2], [X + u * 4, y - 8], [X + 4, y + 2]], tip, 1.6, INK, 0);
    }
    p.within([[18, 58], [15, 36], [49, 36], [46, 58]], WOOD, 2.8, () => { for (const y of [42, 52]) p.line([[12, y], [52, y]], 3.4, tier === 3 ? GOLD : IRON, 0); }, 0.12);
  }
}

/** Viisaiden tornin kehityksen merkki pihalla (forbiddenMagic leijuu tornin vieressä). */
export function drawLore(c: Ctx, what: LoreArt): void { // 64 x 64, juuri 32, 58
  const p = new Pen(c, 930 + LORE_ART.indexOf(what), INK, 0.35);
  if (what !== 'forbiddenMagic') shade(c, 32, 58, 25, 6, 0.32);
  if (what === 'explosives') { // ruutitynnyrit ja sytytyslanka, jonka pää on kohdassa 48, 14
    for (const [x, y] of [[18, 58], [43, 58], [31, 38]] as Pt[]) {
      p.within([[x - 10, y], [x - 12, y - 10], [x - 10, y - 21], [x + 10, y - 21], [x + 12, y - 10], [x + 10, y]], '#9a5a32', 2.6, () => { for (const d of [5, 16]) p.line([[x - 14, y - d], [x + 14, y - d]], 3, IRON, 0); }, 0.3);
      p.oval(x, y - 21, 9.5, 3.4, DARK, 2);
    }
    p.line([[32, 17], [38, 9], [44, 18], [48, 14]], 2.6, '#e9dcb4');
  } else if (what === 'beasts') { // häkki, jonka pimeydessä kiiluvat silmät (building-life.ts)
    p.shape([[8, 57], [8, 18], [56, 18], [56, 57]], '#241a14', 2.8, INK, 0);
    p.shape([[14, 57], [18, 38], [28, 30], [42, 32], [50, 44], [52, 57]], '#4c3a2a', 0, INK, 0.6);
    for (let x = 13; x < 56; x += 7.6) { p.line([[x, 18], [x, 57]], 4.4, INK, 0); p.line([[x, 18], [x, 57]], 2, '#9aa1a6', 0); }
    for (const y of [17, 57]) { p.line([[5, y], [59, y]], 8, INK, 0); p.line([[6, y], [58, y]], 4.2, WOOD, 0); }
  } else if (what === 'forbiddenMagic') { // violetti kristallipallo
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 30); g.addColorStop(0, 'rgba(206,120,255,.75)'); g.addColorStop(1, 'rgba(150,60,220,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    p.oval(32, 32, 13, 13, '#7a2fb0', 2.8, '#2c1040'); p.oval(33, 34, 8, 8, '#b45cf0'); p.oval(27, 27, 3.4, 2.6, '#f6e4ff');
    p.line([[24, 36], [31, 31], [36, 37], [42, 30]], 1.8, '#f0c8ff');
  } else if (what === 'heavyShips') { // laivan pienoismalli telineellä
    for (const x of [20, 44]) { p.line([[x, 59], [x, 46]], 5.4, INK, 0); p.line([[x, 58], [x, 46]], 2.4, WOOD, 0); }
    p.within([[6, 34], [58, 32], [52, 48], [14, 49]], '#8a5a30', 2.8, () => { p.line([[4, 40], [60, 38]], 2.6, GOLD, 0); }, 0.2);
    for (const x of [22, 41]) { p.line([[x, 35], [x, 5]], 4, INK, 0); p.shape([[x - 9, 9], [x + 10, 8], [x + 13, 27], [x - 8, 28]], '#f6ecd0', 2.2, INK, 0.3); }
  } else { // sukelluskypärä
    p.shape([[12, 58], [15, 46], [49, 46], [52, 58]], '#b07a34', 2.6, INK, 0.3);
    p.oval(32, 32, 18, 18, '#d9a24a', 3); p.oval(32, 33, 10, 10, '#6c4a1c', 2.6); p.oval(32, 33, 7.4, 7.4, '#8fdcff', 1.6); p.line([[27, 33], [33, 27]], 2.2, '#f2fdff');
    for (const x of [17, 47]) p.oval(x, 47, 2.4, 2.4, GOLD, 1.4); p.line([[32, 14], [32, 8], [42, 5], [54, 14]], 4.4, INK); p.line([[32, 14], [32, 8], [42, 5], [54, 14]], 2, '#a8402f');
  }
}
