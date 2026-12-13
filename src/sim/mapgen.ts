import { Rng } from './rng';
import {
  LARGE_SPAWN_MIN, MAP_SIZE, T, idx, inMap, passable, spawnAnchors,
  type TeamSpawnMode, type Vec, type Whirlpool,
} from './types';

// Huom: vain determinististä aritmetiikkaa ja Math.sqrt (ei trigonometriaa tai potensseja),
// jotta sama seed tuottaa täsmälleen saman kartan kaikissa selaimissa.

export type RiverKind = 'through' | 'whirlpool' | 'branch' | 'twin';

/** Sillan paikka. near = kuiva maa tiimin 0 puolella, far = vastapuolella. */
export interface BridgeSite {
  t: number;       // paikka joen suunnassa
  tiles: number[]; // sillan ruudut. Jos real on false, ne ovat maastossa vettä.
  near: Vec;
  far: Vec;
  real: boolean;
}

export interface GameMap {
  terrain: Uint8Array;
  playerBase: Vec; // aukea paikka, josta kuningas aloittaa
  enemyBase: Vec;  // 1 vs. 1: 3x3-linnan keskikohta; 2 vs. 2: vastapuolen ensimmäinen tukikohta
  teamBases?: [Vec, Vec, Vec, Vec]; // 2 vs. 2: [puoli 0, puoli 0, puoli 1, puoli 1]
  sites: BridgeSite[];
  mines: Vec[];    // 2x2-kaivosten vasemmat yläruudut: ensin aloituspaikkojen viereiset, loput hajallaan
  whirlpools: Whirlpool[];
  riverKind: RiverKind;
}

const BASE_CLEAR = 11;
const SITE_CLEAR = 5;
const MAX_ATTEMPTS = 100;
const MOUNTAIN_SHARE = 0.18; // osuudet maasta ennen aukeita ja polkuja
const FOREST_SHARE = 0.42;
const HOME_MINE = [5, 7] as const; // kaivoksen keskikohdan etäisyys aloituspaikasta
const WOOD_REACH = 15;             // näin läheltä aloituspaikkaa löytyy aina metsää
const MINE_GAP = 13;               // kaivosten väli
const MINE_CLEAR = 3.4;            // aukea kaivoksen ympärillä
const RASTER_BAND = 20;            // etäisyyskentän tarkka leveys vesistöstä ruutuina

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
const centre = (i: number, N: number): Vec => ({ x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 });
const tileOf = (v: Vec, N: number): number => idx(Math.floor(v.x), Math.floor(v.y), N);

function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
  }
  return out;
}

export function generateMap(
  seed: string,
  teams = false,
  size: number = MAP_SIZE,
  teamSpawn: TeamSpawnMode = 'sides',
): GameMap {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = new Rng(attempt === 0 ? seed : `${seed}#${attempt}`);
    const map = build(rng, size, teams, teamSpawn);
    if (map && isValid(map, size, teams)) return map;
  }
  throw new Error(`Kartan luonti epäonnistui: ${seed}`);
}

// ---- Kohina ----

type Noise = (x: number, y: number) => number;

/** Gradienttikohina, noin -0.7..0.7. cell = kuvion koko ruutuina. */
function gradientNoise(rng: Rng, cell: number): Noise {
  const size = 64;
  const gx = new Float64Array(size * size);
  const gy = new Float64Array(size * size);
  for (let i = 0; i < gx.length; i++) {
    let x: number, y: number, l: number;
    do { x = rng.range(-1, 1); y = rng.range(-1, 1); l = x * x + y * y; } while (l > 1 || l < 0.01);
    l = Math.sqrt(l);
    gx[i] = x / l; gy[i] = y / l;
  }
  const dot = (cx: number, cy: number, fx: number, fy: number): number => {
    const i = (cy & (size - 1)) * size + (cx & (size - 1));
    return gx[i] * fx + gy[i] * fy;
  };
  const fade = (v: number): number => v * v * v * (v * (v * 6 - 15) + 10);
  return (px, py) => {
    const x = px / cell, y = py / cell;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const u = fade(fx), v = fade(fy);
    const a = dot(x0, y0, fx, fy), b = dot(x0 + 1, y0, fx - 1, fy);
    const c = dot(x0, y0 + 1, fx, fy - 1), d = dot(x0 + 1, y0 + 1, fx - 1, fy - 1);
    return a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v;
  };
}

function layered(rng: Rng, cell: number, octaves: number): Noise {
  const layers = Array.from({ length: octaves }, (_, i) => gradientNoise(rng, cell / (1 << i)));
  return (x, y) => layers.reduce((sum, f, i) => sum + f(x, y) / (1 << i), 0);
}

/** Raja-arvo, jonka ylittää annettu osuus luvuista. */
function quantile(values: number[], share: number): number {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.max(0, Math.floor(sorted.length * (1 - share)) - 1)] ?? Infinity;
}

// ---- Portit ja vesistörunko ----

interface Gate {
  pos: Vec;
  inward: Vec;
}

interface RiverArm {
  pts: Vec[];
  s: number[];        // kumulatiivinen kaarenpituus
  hw: number[];       // joen puolileveys kussakin pisteessä
  bridgeMinS: number; // kelvollinen väli siltojen sijoittamiselle
  bridgeMaxS: number;
  siteTargets: { s: number; real: boolean }[];
}

interface RiverNetwork {
  riverKind: RiverKind;
  arms: RiverArm[];
  whirlpools: Whirlpool[];
  splitAxis?: { origin: Vec; dir: Vec }; // yksikomponenttisen vesistön (pyörre) puolijako
}

/** Turvalliset reuna-aukot spawnausankkureiden välissä. */
function makeGates(rng: Rng, N: number): Gate[] {
  if (N < LARGE_SPAWN_MIN) {
    const j = (): number => rng.range(-0.055 * N, 0.055 * N);
    return [
      { pos: { x: 0.5 * N + j(), y: 0 }, inward: { x: 0, y: 1 } },
      { pos: { x: N, y: 0.5 * N + j() }, inward: { x: -1, y: 0 } },
      { pos: { x: 0.5 * N + j(), y: N }, inward: { x: 0, y: -1 } },
      { pos: { x: 0, y: 0.5 * N + j() }, inward: { x: 1, y: 0 } },
    ];
  }
  const j = (): number => rng.range(-0.02 * N, 0.02 * N);
  return [
    { pos: { x: 0.34 * N + j(), y: 0 }, inward: { x: 0, y: 1 } },
    { pos: { x: 0.66 * N + j(), y: 0 }, inward: { x: 0, y: 1 } },
    { pos: { x: N, y: 0.34 * N + j() }, inward: { x: -1, y: 0 } },
    { pos: { x: N, y: 0.66 * N + j() }, inward: { x: -1, y: 0 } },
    { pos: { x: 0.66 * N + j(), y: N }, inward: { x: 0, y: -1 } },
    { pos: { x: 0.34 * N + j(), y: N }, inward: { x: 0, y: -1 } },
    { pos: { x: 0, y: 0.66 * N + j() }, inward: { x: 1, y: 0 } },
    { pos: { x: 0, y: 0.34 * N + j() }, inward: { x: 1, y: 0 } },
  ];
}

function cubicBezier(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): Vec {
  const u = 1 - t;
  const u2 = u * u, t2 = t * t;
  const a = u2 * u, b = 3 * u2 * t, c = 3 * u * t2, d = t2 * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Luo tasavälisen, luonnollisesti mutkittelevan jokihaaran, joka väistää kaikki spawnausankkurit. */
function makeArm(
  rng: Rng,
  p0: Vec, p1: Vec, p2: Vec, p3: Vec,
  anchors: readonly Vec[],
  meanderAmp: number,
  safeAnchorDist: number,
  startMargin: number,
  endMargin: number,
  baseHalfWidth = 2.0,
): RiverArm {
  const rawSteps = 96;
  const bendWide = gradientNoise(rng, 28);
  const bendFine = gradientNoise(rng, 12);
  const offsetSeed = rng.range(10, 400);
  const pts: Vec[] = [];

  for (let k = 0; k <= rawSteps; k++) {
    const u = k / rawSteps;
    const p = cubicBezier(p0, p1, p2, p3, u);
    const pPrev = cubicBezier(p0, p1, p2, p3, Math.max(0, u - 0.01));
    const pNext = cubicBezier(p0, p1, p2, p3, Math.min(1, u + 0.01));
    let tx = pNext.x - pPrev.x, ty = pNext.y - pPrev.y;
    const tl = Math.sqrt(tx * tx + ty * ty) || 1;
    tx /= tl; ty /= tl;
    const nx = -ty, ny = tx;
    // Mutkittelu vaimenee molemmissa päissä (porteilla ja risteyksissä / pyörteissä).
    const env = clamp(Math.min(u, 1 - u) / 0.18, 0, 1);
    const smoothEnv = env * env * (3 - 2 * env);
    const wave = (bendWide(u * 100 + offsetSeed, 7.3) + bendFine(u * 100 + offsetSeed, 13.1) * 0.35)
      * meanderAmp * smoothEnv;
    pts.push({ x: p.x + nx * wave, y: p.y + ny * wave });
  }

  // Työnnetään joen keskilinja riittävän kauas kaikista spawnausankkureista.
  for (let pass = 0; pass < 3; pass++) {
    for (let k = 2; k < pts.length - 2; k++) {
      const p = pts[k];
      for (const a of anchors) {
        const dx = p.x - a.x, dy = p.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 0.01 && d < safeAnchorDist) {
          const push = safeAnchorDist - d;
          p.x += (dx / d) * push;
          p.y += (dy / d) * push;
        }
      }
    }
    for (let k = 2; k < pts.length - 2; k++) {
      pts[k] = {
        x: 0.25 * pts[k - 1].x + 0.5 * pts[k].x + 0.25 * pts[k + 1].x,
        y: 0.25 * pts[k - 1].y + 0.5 * pts[k].y + 0.25 * pts[k + 1].y,
      };
    }
  }

  // Näytteistetään uudelleen noin 1.25 ruudun välein tasaista etäisyyslaskentaa varten.
  const sampled: Vec[] = [pts[0]];
  const arc: number[] = [0];
  let acc = 0, total = 0;
  const STEP = 1.25;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    const seg = dist(a.x, a.y, b.x, b.y);
    if (seg < 1e-6) continue;
    let rem = seg;
    let cx = a.x, cy = a.y;
    const ux = (b.x - a.x) / seg, uy = (b.y - a.y) / seg;
    while (acc + rem >= STEP) {
      const take = STEP - acc;
      cx += ux * take; cy += uy * take;
      total += STEP;
      sampled.push({ x: cx, y: cy });
      arc.push(total);
      rem -= take;
      acc = 0;
    }
    acc += rem;
  }
  const last = pts[pts.length - 1];
  const tail = dist(sampled[sampled.length - 1].x, sampled[sampled.length - 1].y, last.x, last.y);
  if (tail > 0.2) {
    total += tail;
    sampled.push(last);
    arc.push(total);
  }

  return {
    pts: sampled,
    s: arc,
    hw: sampled.map(() => baseHalfWidth),
    bridgeMinS: startMargin,
    bridgeMaxS: Math.max(startMargin + 1, total - endMargin),
    siteTargets: [],
  };
}

function chooseRiverKind(rng: Rng, N: number, teams: boolean, teamSpawn: TeamSpawnMode): RiverKind {
  const r = rng.next();
  if (teams && teamSpawn === 'sides' && N < LARGE_SPAWN_MIN) {
    if (r < 0.55) return 'through';
    if (r < 0.80) return 'whirlpool';
    return 'twin';
  }
  if (r < 0.45) return 'through';
  if (r < 0.65) return 'whirlpool';
  if (r < 0.83) return 'branch';
  return 'twin';
}

function buildRiverNetwork(
  rng: Rng, N: number, anchors: readonly Vec[], teams: boolean, teamSpawn: TeamSpawnMode,
): RiverNetwork | null {
  const MID = N / 2, scale = N / 96;
  const wpScale = clamp(scale, 0.85, 1.25);
  const gates = makeGates(rng, N);
  const M = gates.length;
  const kind = chooseRiverKind(rng, N, teams, teamSpawn);
  const entry = (M === 4 ? 0.20 : 0.19) * N;
  const outPad = 4.5;
  const safeAnchor = N <= 72 ? 15.6 : 16.8;

  const gateOut = (g: Gate): Vec => ({
    x: g.pos.x - g.inward.x * outPad,
    y: g.pos.y - g.inward.y * outPad,
  });
  const gateIn = (g: Gate, depth = entry): Vec => ({
    x: g.pos.x + g.inward.x * depth,
    y: g.pos.y + g.inward.y * depth,
  });

  if (kind === 'through') {
    let ga: Gate, gb: Gate;
    if (M === 4) {
      const pair = rng.next() < 0.5 ? [0, 2] : [1, 3];
      if (rng.next() < 0.5) pair.reverse();
      ga = gates[pair[0]]; gb = gates[pair[1]];
    } else {
      const a = rng.int(0, M - 1);
      const step = rng.pick([3, 4, 5] as const);
      ga = gates[a]; gb = gates[(a + step) % M];
    }
    const dx = gb.pos.x - ga.pos.x, dy = gb.pos.y - ga.pos.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const px = -dy / len, py = dx / len;
    const shift = rng.range(-0.14 * N, 0.14 * N);
    const p1 = { x: gateIn(ga, entry * 1.4).x + px * shift, y: gateIn(ga, entry * 1.4).y + py * shift };
    const p2 = { x: gateIn(gb, entry * 1.4).x - px * shift * 0.5, y: gateIn(gb, entry * 1.4).y - py * shift * 0.5 };
    const arm = makeArm(
      rng, gateOut(ga), p1, p2, gateOut(gb),
      anchors, 14 * scale, safeAnchor, outPad + 6, outPad + 6,
    );
    planArmSites(rng, arm, 3, rng.int(0, 2));
    return { riverKind: 'through', arms: [arm], whirlpools: [] };
  }

  if (kind === 'whirlpool') {
    const doubleWp = rng.next() < 0.35;
    if (!doubleWp) {
      const ga = gates[rng.int(0, M - 1)];
      const gb = gates[(gates.indexOf(ga) + M / 2) % M];
      let dx = gb.pos.x - ga.pos.x, dy = gb.pos.y - ga.pos.y;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      dx /= len; dy /= len;
      const px = -dy, py = dx;
      const r = rng.range(4.6, 6.2) * wpScale;
      const past = rng.range(0.05, 0.10) * N;
      const lat = rng.range(-0.06, 0.06) * N;
      const wp: Whirlpool = {
        x: MID + dx * past + px * lat,
        y: MID + dy * past + py * lat,
        r,
        spin: rng.next() < 0.5 ? 1 : -1,
      };
      if (!whirlpoolSafe(wp, anchors, N)) return null;
      const p1 = gateIn(ga, entry * 1.25);
      const p2 = { x: wp.x - dx * (0.14 * N) + px * rng.range(-0.08, 0.08) * N, y: wp.y - dy * (0.14 * N) + py * rng.range(-0.08, 0.08) * N };
      const arm = makeArm(
        rng, gateOut(ga), p1, p2, { x: wp.x, y: wp.y },
        anchors, 10 * scale, safeAnchor, outPad + 4.5, wp.r * 1.28 + 3.0,
      );
      planArmSites(rng, arm, 3, rng.int(0, 2));
      return {
        riverKind: 'whirlpool',
        arms: [arm],
        whirlpools: [wp],
        splitAxis: { origin: ga.pos, dir: { x: dx, y: dy } },
      };
    }

    // Kaksoispyörre: kaksi lyhyempää jokea vastakkaisilta porteilta ja maareitti niiden välistä.
    const aIdx = M === 4 ? (rng.next() < 0.5 ? 0 : 1) : rng.int(0, 3);
    const ga = gates[aIdx], gb = gates[aIdx + M / 2];
    const dAxisX = gb.pos.x - ga.pos.x, dAxisY = gb.pos.y - ga.pos.y;
    const axisLen = Math.sqrt(dAxisX * dAxisX + dAxisY * dAxisY) || 1;
    const adx = dAxisX / axisLen, ady = dAxisY / axisLen;
    const depth = (M === 4 ? (N <= 72 ? 0.365 : 0.345) : 0.355) * N;
    const nudge = M === 4 ? rng.range(-0.025, 0.025) * N : 0.04 * N;
    const toMidA = { x: MID - ga.pos.x, y: MID - ga.pos.y };
    const toMidB = { x: MID - gb.pos.x, y: MID - gb.pos.y };
    const latA = toMidA.x * (1 - Math.abs(ga.inward.x)) + toMidA.y * (1 - Math.abs(ga.inward.y));
    const latB = toMidB.x * (1 - Math.abs(gb.inward.x)) + toMidB.y * (1 - Math.abs(gb.inward.y));
    const latSignA = latA === 0 ? 1 : (latA > 0 ? 1 : -1);
    const latSignB = latB === 0 ? -1 : (latB > 0 ? 1 : -1);
    const rMin = N <= 72 ? 3.5 : 4.1, rMax = N <= 72 ? 4.3 : 5.1;
    const r1 = rng.range(rMin, rMax) * wpScale;
    const r2 = rng.range(rMin, rMax) * wpScale;
    const wp1: Whirlpool = {
      x: ga.pos.x + ga.inward.x * depth + (1 - Math.abs(ga.inward.x)) * latSignA * nudge,
      y: ga.pos.y + ga.inward.y * depth + (1 - Math.abs(ga.inward.y)) * latSignA * nudge,
      r: r1,
      spin: rng.next() < 0.5 ? 1 : -1,
    };
    const wp2: Whirlpool = {
      x: gb.pos.x + gb.inward.x * depth + (1 - Math.abs(gb.inward.x)) * latSignB * nudge,
      y: gb.pos.y + gb.inward.y * depth + (1 - Math.abs(gb.inward.y)) * latSignB * nudge,
      r: r2,
      spin: rng.next() < 0.5 ? 1 : -1,
    };
    if (!whirlpoolSafe(wp1, anchors, N) || !whirlpoolSafe(wp2, anchors, N)) return null;
    if (dist(wp1.x, wp1.y, wp2.x, wp2.y) < (wp1.r + wp2.r) * 1.35 + 7.5) return null;

    const arm1 = makeArm(
      rng, gateOut(ga), gateIn(ga, depth * 0.45),
      { x: (ga.pos.x + wp1.x) * 0.5, y: (ga.pos.y + wp1.y) * 0.5 }, { x: wp1.x, y: wp1.y },
      anchors, 4.5 * scale, safeAnchor, outPad + 4.0, wp1.r * 1.28 + 2.4,
    );
    const arm2 = makeArm(
      rng, gateOut(gb), gateIn(gb, depth * 0.45),
      { x: (gb.pos.x + wp2.x) * 0.5, y: (gb.pos.y + wp2.y) * 0.5 }, { x: wp2.x, y: wp2.y },
      anchors, 4.5 * scale, safeAnchor, outPad + 4.0, wp2.r * 1.28 + 2.4,
    );
    const fakeArm = rng.int(0, 1);
    planArmSites(rng, arm1, 2, fakeArm === 0 ? rng.int(0, 1) : -1);
    planArmSites(rng, arm2, 2, fakeArm === 1 ? rng.int(0, 1) : -1);
    return {
      riverKind: 'whirlpool',
      arms: [arm1, arm2],
      whirlpools: [wp1, wp2],
      splitAxis: { origin: ga.pos, dir: { x: adx, y: ady } },
    };
  }

  if (kind === 'branch') {
    let chosen: Gate[];
    if (M === 4) {
      const drop = rng.int(0, 3);
      chosen = gates.filter((_, i) => i !== drop);
    } else {
      const a = rng.int(0, M - 1);
      chosen = [gates[a], gates[(a + 3) % M], gates[(a + 6) % M]];
    }
    const jx = MID + rng.range(-0.07 * N, 0.07 * N);
    const jy = MID + rng.range(-0.07 * N, 0.07 * N);
    const junction = { x: jx, y: jy };
    const hasWp = rng.next() < 0.4;
    const whirlpools: Whirlpool[] = [];
    let endClear = Math.max(7.5, 9.5 * scale);
    if (hasWp) {
      const wp: Whirlpool = {
        x: jx, y: jy,
        r: rng.range(3.8, 4.9) * wpScale,
        spin: rng.next() < 0.5 ? 1 : -1,
      };
      if (whirlpoolSafe(wp, anchors, N)) {
        whirlpools.push(wp);
        endClear = wp.r * 1.35 + 3.8 * scale;
      }
    }
    const arms = chosen.map((g) => {
      const p1 = gateIn(g, entry);
      const p2 = {
        x: jx + (p1.x - jx) * 0.45 + rng.range(-4, 4) * scale,
        y: jy + (p1.y - jy) * 0.45 + rng.range(-4, 4) * scale,
      };
      return makeArm(rng, gateOut(g), p1, p2, junction, anchors, 8 * scale, safeAnchor, outPad + 5, endClear);
    });
    const fakeArmIdx = rng.int(0, 2);
    const extraRealArm = N >= LARGE_SPAWN_MIN ? (fakeArmIdx + rng.int(1, 2)) % 3 : -1;
    arms.forEach((arm, idxArm) => {
      if (idxArm === fakeArmIdx) planArmSites(rng, arm, 2, rng.int(0, 1));
      else if (idxArm === extraRealArm) planArmSites(rng, arm, 2, -1);
      else planArmSites(rng, arm, 1, -1);
    });
    return { riverKind: 'branch', arms, whirlpools };
  }

  // kind === 'twin'
  const allowCross = !(teams && teamSpawn === 'sides' && N < LARGE_SPAWN_MIN);
  const cross = allowCross && rng.next() < 0.55;
  if (cross) {
    const chosen = M === 4
      ? gates
      : (rng.next() < 0.5 ? [gates[0], gates[2], gates[4], gates[6]] : [gates[1], gates[3], gates[5], gates[7]]);
    const wp: Whirlpool = {
      x: MID + rng.range(-0.05 * N, 0.05 * N),
      y: MID + rng.range(-0.05 * N, 0.05 * N),
      r: rng.range(4.6, 5.8) * wpScale,
      spin: rng.next() < 0.5 ? 1 : -1,
    };
    if (!whirlpoolSafe(wp, anchors, N)) return null;
    const arms = chosen.map((g) => {
      const p1 = gateIn(g, entry);
      const p2 = {
        x: wp.x + (p1.x - wp.x) * 0.42 + rng.range(-3, 3) * scale,
        y: wp.y + (p1.y - wp.y) * 0.42 + rng.range(-3, 3) * scale,
      };
      return makeArm(
        rng, gateOut(g), p1, p2, { x: wp.x, y: wp.y },
        anchors, 6.5 * scale, safeAnchor, outPad + 4.8, wp.r * 1.35 + 3.2,
      );
    });
    const fakeArmIdx = rng.int(0, 3);
    arms.forEach((arm, idxArm) => {
      if (idxArm === fakeArmIdx) planArmSites(rng, arm, 2, rng.int(0, 1));
      else planArmSites(rng, arm, 1, -1);
    });
    return { riverKind: 'twin', arms, whirlpools: [wp] };
  }

  // Kaksi erillistä / rinnakkaista jokea
  if (M === 8) {
    const vertical = rng.next() < 0.5;
    const [a0, b0, a1, b1] = vertical
      ? [gates[0], gates[5], gates[1], gates[4]]
      : [gates[7], gates[2], gates[6], gates[3]];
    const arm0 = makeArm(
      rng, gateOut(a0), gateIn(a0, entry * 1.3), gateIn(b0, entry * 1.3), gateOut(b0),
      anchors, 6 * scale, safeAnchor, outPad + 6, outPad + 6,
    );
    const arm1 = makeArm(
      rng, gateOut(a1), gateIn(a1, entry * 1.3), gateIn(b1, entry * 1.3), gateOut(b1),
      anchors, 6 * scale, safeAnchor, outPad + 6, outPad + 6,
    );
    const fakeArm = rng.int(0, 1);
    planArmSites(rng, arm0, 2, fakeArm === 0 ? rng.int(0, 1) : -1);
    planArmSites(rng, arm1, 2, fakeArm === 1 ? rng.int(0, 1) : -1);
    return { riverKind: 'twin', arms: [arm0, arm1], whirlpools: [] };
  }

  // 4-ankkurikartta: joko kaksi rinnakkaista suoraa jokea (2v2 sides vaatii tämän) tai kulmakaaret
  const useCornerCurves = allowCross && rng.next() < 0.5;
  if (useCornerCurves) {
    const flip = rng.next() < 0.5;
    const pairs: [Gate, Gate, Vec][] = flip
      ? [[gates[0], gates[3], { x: 0.39 * N, y: 0.39 * N }], [gates[1], gates[2], { x: 0.61 * N, y: 0.61 * N }]]
      : [[gates[0], gates[1], { x: 0.61 * N, y: 0.39 * N }], [gates[3], gates[2], { x: 0.39 * N, y: 0.61 * N }]];
    const arms = pairs.map(([ga, gb, ctrl]) =>
      makeArm(rng, gateOut(ga), ctrl, ctrl, gateOut(gb), anchors, 4.5 * scale, safeAnchor, outPad + 5.5, outPad + 5.5, 1.9),
    );
    const fakeArm = rng.int(0, 1);
    planArmSites(rng, arms[0], 2, fakeArm === 0 ? rng.int(0, 1) : -1);
    planArmSites(rng, arms[1], 2, fakeArm === 1 ? rng.int(0, 1) : -1);
    return { riverKind: 'twin', arms, whirlpools: [] };
  }

  // Kaksi rinnakkaista jokea 4-kulmakartalla (keskikaistale välissä, 2 kulmaa kummallakin reunalla)
  const vertical = rng.next() < 0.5;
  const c0 = 0.385 * N, c1 = 0.615 * N;
  const makeStraightGate = (pos: Vec, inward: Vec): Gate => ({ pos, inward });
  const [a0, b0, a1, b1] = vertical
    ? [
      makeStraightGate({ x: c0, y: 0 }, { x: 0, y: 1 }),
      makeStraightGate({ x: c0, y: N }, { x: 0, y: -1 }),
      makeStraightGate({ x: c1, y: 0 }, { x: 0, y: 1 }),
      makeStraightGate({ x: c1, y: N }, { x: 0, y: -1 }),
    ]
    : [
      makeStraightGate({ x: 0, y: c0 }, { x: 1, y: 0 }),
      makeStraightGate({ x: N, y: c0 }, { x: -1, y: 0 }),
      makeStraightGate({ x: 0, y: c1 }, { x: 1, y: 0 }),
      makeStraightGate({ x: N, y: c1 }, { x: -1, y: 0 }),
    ];
  const smallSafe = N <= 72 ? 14.8 : 16.0;
  const arm0 = makeArm(
    rng, gateOut(a0), gateIn(a0, 0.25 * N), gateIn(b0, 0.25 * N), gateOut(b0),
    anchors, 2.2 * scale, smallSafe, outPad + 6, outPad + 6, 1.85,
  );
  const arm1 = makeArm(
    rng, gateOut(a1), gateIn(a1, 0.25 * N), gateIn(b1, 0.25 * N), gateOut(b1),
    anchors, 2.2 * scale, smallSafe, outPad + 6, outPad + 6, 1.85,
  );
  const fakeArm = rng.int(0, 1);
  planArmSites(rng, arm0, 2, fakeArm === 0 ? rng.int(0, 1) : -1);
  planArmSites(rng, arm1, 2, fakeArm === 1 ? rng.int(0, 1) : -1);
  return { riverKind: 'twin', arms: [arm0, arm1], whirlpools: [] };
}

function whirlpoolSafe(wp: Whirlpool, anchors: readonly Vec[], N: number): boolean {
  const edge = wp.r + 6;
  if (wp.x < edge || wp.y < edge || wp.x > N - edge || wp.y > N - edge) return false;
  return anchors.every((a) => dist(a.x, a.y, wp.x, wp.y) > wp.r + BASE_CLEAR + 4.5);
}

/** Valitsee siltapaikkojen kaarenpituudet joen suorimmilta osuuksilta. */
function planArmSites(rng: Rng, arm: RiverArm, count: number, fakeIndex: number): void {
  const span = arm.bridgeMaxS - arm.bridgeMinS;
  if (span <= 2) return;
  const fracs = count === 1 ? [0.5]
    : count === 2 ? (span < 20 ? [0.12, 0.88] : [0.24, 0.76])
    : (span < 32 ? [0.12, 0.5, 0.88] : [0.18, 0.5, 0.82]);
  const slotGap = count > 1 ? (fracs[1] - fracs[0]) * span : span;
  const jitter = Math.max(0.5, Math.min(5.0, Math.max(0, slotGap - 8.2) * 0.45));

  const tangentAt = (sVal: number): Vec => {
    const k = sampleIndexAt(arm.s, sVal);
    const a = arm.pts[Math.max(0, k - 2)], b = arm.pts[Math.min(arm.pts.length - 1, k + 2)];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.sqrt(dx * dx + dy * dy) || 1;
    return { x: dx / l, y: dy / l };
  };

  for (let i = 0; i < count; i++) {
    const mid = arm.bridgeMinS + span * fracs[i];
    let best = mid, bestScore = Infinity;
    for (let tries = 0; tries < 8; tries++) {
      const cand = clamp(mid + rng.range(-jitter, jitter), arm.bridgeMinS, arm.bridgeMaxS);
      if (arm.siteTargets.some((o) => Math.abs(o.s - cand) < 7.8)) continue;
      const t0 = tangentAt(cand);
      const tPrev = tangentAt(Math.max(0, cand - 4));
      const tNext = tangentAt(Math.min(arm.s[arm.s.length - 1], cand + 4));
      const turn = Math.abs(tNext.x - tPrev.x) + Math.abs(tNext.y - tPrev.y);
      const axis = Math.min(Math.abs(t0.x), Math.abs(t0.y));
      const score = turn + axis * 0.25;
      if (score < bestScore) { bestScore = score; best = cand; }
    }
    arm.siteTargets.push({ s: best, real: i !== fakeIndex });
  }
}

function sampleIndexAt(arc: readonly number[], sVal: number): number {
  let lo = 0, hi = arc.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arc[mid] < sVal) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Laskee jokien ja pyörteiden etäisyyskentän (negatiivinen = vesi). */
function rasterizeWater(
  rng: Rng, network: RiverNetwork, N: number,
): { riverDist: Float32Array; terrain: Uint8Array } {
  const N2 = N * N;
  const riverDist = new Float32Array(N2).fill(99);
  const terrain = new Uint8Array(N2); // GRASS
  const widthNoise = gradientNoise(rng, 11);
  const basinNoise = gradientNoise(rng, 5.5);

  for (let ai = 0; ai < network.arms.length; ai++) {
    const arm = network.arms[ai];
    const baseHw = arm.hw[0];
    for (let k = 0; k < arm.pts.length; k++) {
      const sk = arm.s[k];
      let calm = 1;
      for (const st of arm.siteTargets) {
        calm = Math.min(calm, Math.max(0, (Math.abs(sk - st.s) - 3) / 5));
      }
      const wAmp = baseHw < 1.95 ? 0.55 : 1.2;
      arm.hw[k] = baseHw + widthNoise(sk + 200.5 + ai * 37.3, 5.1) * wAmp * calm;
    }

    for (let k = 0; k < arm.pts.length - 1; k++) {
      const a = arm.pts[k], b = arm.pts[k + 1];
      const hwA = arm.hw[k], hwB = arm.hw[k + 1];
      const abx = b.x - a.x, aby = b.y - a.y;
      const ab2 = abx * abx + aby * aby || 1;
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - RASTER_BAND));
      const x1 = Math.min(N - 1, Math.ceil(Math.max(a.x, b.x) + RASTER_BAND));
      const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - RASTER_BAND));
      const y1 = Math.min(N - 1, Math.ceil(Math.max(a.y, b.y) + RASTER_BAND));
      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5;
        const row = y * N;
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5;
          const u = clamp(((px - a.x) * abx + (py - a.y) * aby) / ab2, 0, 1);
          const cx = a.x + abx * u, cy = a.y + aby * u;
          const d = dist(px, py, cx, cy) - (hwA + (hwB - hwA) * u);
          const i = row + x;
          if (d < riverDist[i]) riverDist[i] = d;
        }
      }
    }
  }

  for (const wp of network.whirlpools) {
    const pad = Math.ceil(wp.r * 1.35 + RASTER_BAND);
    const x0 = Math.max(0, Math.floor(wp.x - pad));
    const x1 = Math.min(N - 1, Math.ceil(wp.x + pad));
    const y0 = Math.max(0, Math.floor(wp.y - pad));
    const y1 = Math.min(N - 1, Math.ceil(wp.y + pad));
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      const row = y * N;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const d = dist(px, py, wp.x, wp.y) - wp.r * (1 + basinNoise(px, py) * 0.28);
        const i = row + x;
        if (d < riverDist[i]) riverDist[i] = d;
      }
    }
  }

  for (let i = 0; i < N2; i++) if (riverDist[i] < 0) terrain[i] = T.WATER;
  return { riverDist, terrain };
}

// ---- Pelaajien sijoittelu (Vesistö ensin, pelaajat sitten) ----

function assignBases(
  rng: Rng,
  terrain: Uint8Array,
  riverDist: Float32Array,
  network: RiverNetwork,
  anchors: readonly Vec[],
  N: number,
  teams: boolean,
  teamSpawn: TeamSpawnMode,
): { bases: Vec[]; compId: Int32Array } | null {
  const N2 = N * N, scale = N / 96;
  const compId = new Int32Array(N2).fill(-1);
  let compCount = 0;
  for (let i = 0; i < N2; i++) {
    if (compId[i] !== -1 || terrain[i] === T.WATER) continue;
    const cid = compCount++;
    const q = [i];
    compId[i] = cid;
    for (let k = 0; k < q.length; k++) {
      eachNeighbour(q[k], (j) => {
        if (compId[j] === -1 && terrain[j] !== T.WATER) { compId[j] = cid; q.push(j); }
      }, N);
    }
  }

  const minEdge = teams && N < 96 ? Math.min(10, Math.round(10 * scale)) : 10;
  const jitterAmp = N <= 72 ? 1.5 : 2;
  const dryAnchors: { base: Vec; comp: number }[] = [];

  for (const a of anchors) {
    let picked: Vec | null = null;
    for (let tries = 0; tries < 10; tries++) {
      const jx = tries === 9 ? 0 : rng.range(-jitterAmp, jitterAmp);
      const jy = tries === 9 ? 0 : rng.range(-jitterAmp, jitterAmp);
      const b: Vec = { x: Math.floor(a.x + jx) + 0.5, y: Math.floor(a.y + jy) + 0.5 };
      if (b.x < minEdge || b.y < minEdge || b.x > N - minEdge || b.y > N - minEdge) continue;
      if (riverDist[tileOf(b, N)] < BASE_CLEAR + 1) continue;
      if (network.whirlpools.some((wp) => dist(b.x, b.y, wp.x, wp.y) <= wp.r + BASE_CLEAR + 3)) continue;
      picked = b;
      break;
    }
    if (picked) {
      const c = compId[tileOf(picked, N)];
      if (c >= 0) dryAnchors.push({ base: picked, comp: c });
    }
  }

  if (!teams) {
    if (dryAnchors.length < 2) return null;
    const shuffled = shuffle(rng, dryAnchors);
    return { bases: [shuffled[0].base, shuffled[1].base], compId };
  }

  if (dryAnchors.length < 4) return null;

  if (teamSpawn === 'random') {
    const shuffled = shuffle(rng, dryAnchors);
    return { bases: shuffled.slice(0, 4).map((x) => x.base), compId };
  }

  // 2 vs. 2 'sides': kaksi liittolaista samaan maakomponenttiin, viholliset toiseen.
  const byComp = new Map<number, Vec[]>();
  for (const d of dryAnchors) {
    const list = byComp.get(d.comp);
    if (list) list.push(d.base); else byComp.set(d.comp, [d.base]);
  }
  const eligible = [...byComp.values()].filter((list) => list.length >= 2);
  if (eligible.length >= 2) {
    const chosen = shuffle(rng, eligible);
    const side0 = shuffle(rng, chosen[0]).slice(0, 2);
    const side1 = shuffle(rng, chosen[1]).slice(0, 2);
    return { bases: [side0[0], side0[1], side1[0], side1[1]], compId };
  }

  // Yhtenäinen maa (esim. pyörrekartta): jaetaan ankkurit pääjoen puolitasoihin.
  if (eligible.length === 1 && network.splitAxis) {
    const { origin, dir } = network.splitAxis;
    const nx = -dir.y, ny = dir.x;
    const left: Vec[] = [], right: Vec[] = [];
    for (const d of dryAnchors) {
      const side = (d.base.x - origin.x) * nx + (d.base.y - origin.y) * ny;
      if (side < -3) left.push(d.base);
      else if (side > 3) right.push(d.base);
    }
    if (left.length >= 2 && right.length >= 2) {
      const l = shuffle(rng, left).slice(0, 2);
      const r = shuffle(rng, right).slice(0, 2);
      const bases = rng.next() < 0.5 ? [l[0], l[1], r[0], r[1]] : [r[0], r[1], l[0], l[1]];
      return { bases, compId };
    }
  }

  return null;
}

// ---- Siltojen luonti ----

function extractBridges(
  terrain: Uint8Array,
  network: RiverNetwork,
  bases: readonly Vec[],
  compId: Int32Array,
  N: number,
  teams: boolean,
): BridgeSite[] | null {
  const sites: BridgeSite[] = [];
  const usedTiles = new Set<number>();
  const siteCenters: Vec[] = [];
  const team0Center: Vec = teams
    ? { x: (bases[0].x + bases[1].x) * 0.5, y: (bases[0].y + bases[1].y) * 0.5 }
    : bases[0];
  const team1Center: Vec = teams
    ? { x: (bases[2].x + bases[3].x) * 0.5, y: (bases[2].y + bases[3].y) * 0.5 }
    : bases[1];
  const comp0 = compId[tileOf(bases[0], N)];
  const comp1 = compId[tileOf(teams ? bases[2] : bases[1], N)];

  for (const arm of network.arms) {
    const totalLen = arm.s[arm.s.length - 1];
    for (const target of arm.siteTargets) {
      const k = sampleIndexAt(arm.s, target.s);
      const c = arm.pts[k];
      const a = arm.pts[Math.max(0, k - 2)], b = arm.pts[Math.min(arm.pts.length - 1, k + 2)];
      let tx = b.x - a.x, ty = b.y - a.y;
      const tl = Math.sqrt(tx * tx + ty * ty) || 1;
      tx /= tl; ty /= tl;
      const nx = -ty, ny = tx;
      const hw = arm.hw[k];
      const reach = hw + 1.8;

      const findEnd = (sign: number): Vec | null => {
        for (let extra = 0; extra <= 2.0; extra += 0.5) {
          const r = reach + extra;
          const e: Vec = { x: Math.floor(c.x + sign * r * nx) + 0.5, y: Math.floor(c.y + sign * r * ny) + 0.5 };
          if (e.x < 4 || e.y < 4 || e.x > N - 4 || e.y > N - 4) return null;
          if (terrain[tileOf(e, N)] !== T.WATER) return e;
        }
        return null;
      };
      let near = findEnd(-1), far = findEnd(1);
      if (!near || !far) return null;

      // Varmistetaan etäisyys tukikohtiin, pyörteisiin ja toisiin siltoihin.
      if (siteCenters.some((o) => dist(o.x, o.y, c.x, c.y) < 7.5)) return null;
      for (const e of [near, far]) {
        if (bases.some((bs) => dist(bs.x, bs.y, e.x, e.y) < BASE_CLEAR + 1)) return null;
        if (network.whirlpools.some((wp) => dist(wp.x, wp.y, e.x, e.y) <= wp.r * 1.3 + 2)) return null;
      }

      const spanReach = Math.max(dist(c.x, c.y, near.x, near.y), dist(c.x, c.y, far.x, far.y)) + 0.5;
      const box = Math.ceil(spanReach + 2);
      const x0 = Math.max(0, Math.floor(c.x - box)), x1 = Math.min(N - 1, Math.ceil(c.x + box));
      const y0 = Math.max(0, Math.floor(c.y - box)), y1 = Math.min(N - 1, Math.ceil(c.y + box));
      const rawTiles: number[] = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = idx(x, y, N);
          if (terrain[i] !== T.WATER) continue;
          const px = x + 0.5, py = y + 0.5;
          const along = (px - c.x) * nx + (py - c.y) * ny;
          const side = (px - c.x) * tx + (py - c.y) * ty;
          if (Math.abs(along) <= spanReach && side >= -1.5 && side < 1.5) rawTiles.push(i);
        }
      }
      // Pidetään vain keskipisteeseen kytkeytyvä yhtenäinen siltakaistale.
      const tiles = connectedBridgeTiles(rawTiles, c, N);
      if (tiles.length < 6 || tiles.length > 32) return null;
      if (tiles.some((i) => usedTiles.has(i))) return null;

      // Suunnataan near kohti tiimiä 0 ja far kohti tiimiä 1.
      const cn = compId[tileOf(near, N)], cf = compId[tileOf(far, N)];
      let swap = false;
      if (comp0 !== comp1 && cf === comp0 && cn !== comp0) swap = true;
      else if (!(comp0 !== comp1 && cn === comp0 && cf !== comp0)) {
        const scoreNear = dist(near.x, near.y, team0Center.x, team0Center.y) - dist(near.x, near.y, team1Center.x, team1Center.y);
        const scoreFar = dist(far.x, far.y, team0Center.x, team0Center.y) - dist(far.x, far.y, team1Center.x, team1Center.y);
        if (scoreNear > scoreFar) swap = true;
      }
      if (swap) { const tmp = near; near = far; far = tmp; }

      if (!localBridgeWorks(terrain, near, far, tiles, N)) return null;

      for (const i of tiles) usedTiles.add(i);
      siteCenters.push(c);
      sites.push({ t: target.s - totalLen * 0.5, tiles, near, far, real: target.real });
    }
  }

  const realCount = sites.filter((s) => s.real).length;
  const fakeCount = sites.length - realCount;
  if (realCount < 2 || fakeCount < 1) return null;
  return sites;
}

/** Valitsee siltakaistaleesta yhtenäisen 4-kytketyn komponentin lähinnä keskipistettä. */
function connectedBridgeTiles(raw: number[], center: Vec, N: number): number[] {
  if (raw.length === 0) return raw;
  const set = new Set(raw);
  let seed = raw[0], bestD = Infinity;
  for (const i of raw) {
    const p = centre(i, N), d = dist(p.x, p.y, center.x, center.y);
    if (d < bestD) { bestD = d; seed = i; }
  }
  const seen = new Set<number>([seed]);
  const q = [seed];
  for (let k = 0; k < q.length; k++) {
    eachNeighbour(q[k], (j) => {
      if (set.has(j) && !seen.has(j)) { seen.add(j); q.push(j); }
    }, N);
  }
  return q;
}

/** Tarkistaa paikallisesti, että vesi erottaa near/far-päät ja siltaruudut yhdistävät ne. */
function localBridgeWorks(
  terrain: Uint8Array, near: Vec, far: Vec, tiles: readonly number[], N: number,
): boolean {
  const nTile = tileOf(near, N), fTile = tileOf(far, N);
  if (terrain[nTile] === T.WATER || terrain[fTile] === T.WATER) return false;
  const mx = (near.x + far.x) * 0.5, my = (near.y + far.y) * 0.5;
  const rad = Math.max(5.5, dist(near.x, near.y, far.x, far.y) * 0.5 + 2.2);
  const rad2 = rad * rad;
  const bridgeSet = new Set(tiles);

  const localReach = (openBridge: boolean): boolean => {
    const seen = new Set<number>([nTile]);
    const q = [nTile];
    for (let k = 0; k < q.length; k++) {
      const cur = q[k];
      if (cur === fTile) return true;
      eachNeighbour(cur, (j) => {
        if (seen.has(j)) return;
        const px = (j % N) + 0.5 - mx, py = Math.floor(j / N) + 0.5 - my;
        if (px * px + py * py > rad2) return;
        const ok = openBridge
          ? (terrain[j] === T.GRASS || bridgeSet.has(j))
          : (terrain[j] === T.GRASS && !bridgeSet.has(j));
        if (ok) { seen.add(j); q.push(j); }
      }, N);
    }
    return false;
  };

  return !localReach(false) && localReach(true);
}

// ---- Kartan kokoaminen ----

function build(rng: Rng, N: number, teams: boolean, teamSpawn: TeamSpawnMode): GameMap | null {
  const N2 = N * N, MID = N / 2;
  const anchors = spawnAnchors(N);

  const network = buildRiverNetwork(rng, N, anchors, teams, teamSpawn);
  if (!network) return null;

  const { riverDist, terrain } = rasterizeWater(rng, network, N);

  const assigned = assignBases(rng, terrain, riverDist, network, anchors, N, teams, teamSpawn);
  if (!assigned) return null;
  const { bases, compId } = assigned;

  const sites = extractBridges(terrain, network, bases, compId, N, teams);
  if (!sites) return null;

  // Tarkistetaan heti ennen raskasta maastogenerointia, että oikeat sillat yhdistävät kaikki tukikohdat ja siltapaikat.
  {
    const preview = terrain.slice();
    for (const s of sites) if (s.real) for (const i of s.tiles) preview[i] = T.BRIDGE;
    const reach = flood(preview, tileOf(bases[0], N), passable, N);
    if (bases.some((b) => !reach[tileOf(b, N)])) return null;
    if (sites.some((s) => !reach[tileOf(s.near, N)] || !reach[tileOf(s.far, N)])) return null;
  }

  // Tukikohtien ja siltojen ympäristö pidetään aukeana.
  const ragged = gradientNoise(rng, 5);
  const open = new Uint8Array(N2);
  const ends = sites.flatMap((s) => [s.near, s.far]);
  for (const b of bases) markOpenDisc(open, ragged, b, BASE_CLEAR, 1, N);
  for (const e of ends) markOpenDisc(open, ragged, e, SITE_CLEAR, 0.7, N);

  addLakes(rng, terrain, riverDist, open, N);
  addWilds(rng, terrain, riverDist, open, N);
  for (const b of bases) {
    let dx = MID - b.x, dy = MID - b.y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= l; dy /= l;
    addHomeWoods(rng, terrain, b, dx, dy, bases, ends, N);
  }

  // Polut jokaisesta tukikohdasta oman komponentin silloille ja liittolaisille,
  // sekä tyhjien maakomponenttien siltojen välille.
  const winding = gradientNoise(rng, 7);
  const trail = new Uint8Array(N2);
  const cost = (i: number): number => {
    const k = terrain[i];
    if (k === T.WATER) return Infinity;
    const base = k === T.MOUNTAIN ? 6 : k === T.FOREST ? 2.5 : 1;
    const bank = Math.max(0, 2.5 - riverDist[i]);
    return base * (1 + Math.max(0, 0.5 + winding(i % N, Math.floor(i / N)) * 1.6) * 1.5) + bank;
  };

  const baseFields: Float64Array[] = [];
  const coveredComps = new Set<number>();
  for (const b of bases) {
    const bt = tileOf(b, N);
    const field = costField(bt, cost, N);
    baseFields.push(field);
    coveredComps.add(compId[bt]);
    for (const e of ends) {
      const et = tileOf(e, N);
      if (field[et] !== Infinity) carve(terrain, trail, field, et, winding, N);
    }
    for (const other of bases) {
      if (other === b) continue;
      const ot = tileOf(other, N);
      if (field[ot] !== Infinity) carve(terrain, trail, field, ot, winding, N);
    }
  }

  const allFields: Float64Array[] = [...baseFields];
  for (const e of ends) {
    const et = tileOf(e, N);
    const cid = compId[et];
    if (cid < 0 || coveredComps.has(cid)) continue;
    coveredComps.add(cid);
    const field = costField(et, cost, N);
    allFields.push(field);
    for (const other of ends) {
      const ot = tileOf(other, N);
      if (ot !== et && field[ot] !== Infinity) carve(terrain, trail, field, ot, winding, N);
    }
  }

  // Lisätään satunnaisia sivupolkuja samalla rannalla olevien siltojen välille.
  for (const s of sites) {
    if (rng.next() < 0.5) {
      const et = tileOf(s.near, N);
      const same = ends.filter((o) => compId[tileOf(o, N)] === compId[et] && dist(o.x, o.y, s.near.x, s.near.y) > 10);
      if (same.length > 0) {
        const f = costField(et, cost, N);
        carve(terrain, trail, f, tileOf(rng.pick(same), N), winding, N);
      }
    }
  }

  // 1 vs. 1: 3x3-linna vihollisen tukikohtaan ennen kaivoksia, kyliä ja umpiperiä.
  if (!teams) {
    const ex = Math.floor(bases[1].x), ey = Math.floor(bases[1].y);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      terrain[idx(ex + dx, ey + dy, N)] = T.KEEP;
    }
  }

  const mines: Vec[] = [];
  for (const b of bases) {
    let dx = MID - b.x, dy = MID - b.y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= l; dy /= l;
    const m = homeMineSafe(rng, terrain, b, dx, dy, ends, mines, N);
    if (!m) return null;
    mines.push(m);
    putMine(terrain, m, N);
  }

  // Kylät parille edustavalle alueelle (tiimien puolilta); varakierros kaikilla komponenteilla, jos tyhjä.
  const villageFields = teams ? [baseFields[0], baseFields[2]] : [baseFields[0], baseFields[1]];
  addVillages(rng, terrain, riverDist, trail, open, villageFields, allFields, N);

  fixPockets(terrain, trail, open, allFields, winding, bases, ends, N);

  if (!addMines(rng, terrain, riverDist, bases, sites, mines, N)) return null;
  if (N > 96) {
    const seenComp = new Set<number>(), sideBases: Vec[] = [];
    for (const b of bases) {
      const c = compId[tileOf(b, N)];
      if (!seenComp.has(c)) { seenComp.add(c); sideBases.push(b); }
    }
    addHiddenPaths(rng, terrain, riverDist, open, sideBases, bases, N);
  }

  for (const s of sites) if (s.real) for (const i of s.tiles) terrain[i] = T.BRIDGE;

  if (teams) {
    const teamBases: [Vec, Vec, Vec, Vec] = [bases[0], bases[1], bases[2], bases[3]];
    return {
      terrain,
      playerBase: bases[0],
      enemyBase: bases[2],
      teamBases,
      sites,
      mines,
      whirlpools: network.whirlpools,
      riverKind: network.riverKind,
    };
  }
  return {
    terrain,
    playerBase: bases[0],
    enemyBase: bases[1],
    sites,
    mines,
    whirlpools: network.whirlpools,
    riverKind: network.riverKind,
  };
}

// ---- Kaivokset ja aloituspaikan metsä ----

const putMine = (terrain: Uint8Array, m: Vec, N: number): void => {
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) terrain[idx(m.x + dx, m.y + dy, N)] = T.MINE;
};

/** Kotikaivos, joka pysyy varmasti kartan sisällä, kuivalla maalla ja erossa siltojen päistä. */
function homeMineSafe(
  rng: Rng, terrain: Uint8Array, base: Vec, ux: number, uy: number,
  ends: readonly Vec[], existing: readonly Vec[], N: number,
): Vec | null {
  const bx = Math.floor(base.x), by = Math.floor(base.y);
  const preferred: Vec[] = [];
  const fallback: Vec[] = [];
  for (let y = Math.max(2, by - 8); y <= Math.min(N - 4, by + 7); y++) {
    for (let x = Math.max(2, bx - 8); x <= Math.min(N - 4, bx + 7); x++) {
      const cx = x + 1, cy = y + 1;
      const dx = cx - base.x, dy = cy - base.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < HOME_MINE[0] || d > HOME_MINE[1]) continue;
      if (ends.some((e) => dist(e.x, e.y, cx, cy) <= SITE_CLEAR + 2.2)) continue;
      if (existing.some((o) => dist(o.x, o.y, x, y) < MINE_GAP)) continue;
      let dry = true;
      for (let oy = -1; oy <= 2 && dry; oy++) for (let ox = -1; ox <= 2 && dry; ox++) {
        if (!inMap(x + ox, y + oy, N) || terrain[idx(x + ox, y + oy, N)] !== T.GRASS) dry = false;
      }
      if (!dry) continue;
      if ((dx * ux + dy * uy) / d < 0.25) preferred.push({ x, y });
      else fallback.push({ x, y });
    }
  }
  if (preferred.length > 0) return rng.pick(preferred);
  if (fallback.length > 0) return rng.pick(fallback);
  return null;
}

/** Istuttaa metsää aukean reunaan, jos sitä ei muuten ole lähellä aloituspaikkaa. */
function addHomeWoods(
  rng: Rng, terrain: Uint8Array, base: Vec, ux: number, uy: number,
  allBases: readonly Vec[], ends: readonly Vec[], N: number,
): void {
  const N2 = N * N;
  const near: number[] = [];
  for (let i = 0; i < N2; i++) {
    const p = centre(i, N), d = dist(p.x, p.y, base.x, base.y);
    if (d <= BASE_CLEAR + 0.3 || d > WOOD_REACH) continue;
    if (allBases.some((b) => b !== base && dist(p.x, p.y, b.x, b.y) <= BASE_CLEAR + 0.5)) continue;
    if (ends.some((e) => dist(p.x, p.y, e.x, e.y) <= SITE_CLEAR + 1)) continue;
    near.push(i);
  }
  let candidates = near.filter((i) => {
    const p = centre(i, N);
    return terrain[i] !== T.WATER && (p.x - base.x) * ux + (p.y - base.y) * uy < 2;
  });
  if (candidates.length < 15) candidates = near.filter((i) => terrain[i] !== T.WATER);
  if (candidates.length === 0) return;
  for (let tries = 0; tries < 14 && near.filter((i) => terrain[i] === T.FOREST).length < 45; tries++) {
    const c = centre(rng.pick(candidates), N);
    for (const i of near) {
      const p = centre(i, N);
      if (terrain[i] !== T.WATER && dist(p.x, p.y, c.x, c.y) <= 2.7) terrain[i] = T.FOREST;
    }
  }
}

/** Hajallaan olevat kaivokset. Jokaisen ympärille raivataan aukea, joka yltää valmiiksi saavutettavaan maahan. */
function addMines(
  rng: Rng, terrain: Uint8Array, riverDist: Float32Array,
  bases: readonly Vec[], sites: readonly BridgeSite[], mines: Vec[], N: number,
): boolean {
  const scale = N / 96, areaScale = (N * N) / (96 * 96);
  const g0 = groundBy(terrain, bases[0], N);
  if (g0 < 0) return false;
  const own = flood(terrain, g0, (k) => k === T.GRASS, N);
  const allSeeds = [
    ...bases.map((b) => groundBy(terrain, b, N)).filter((t) => t >= 0),
    ...sites.flatMap((s) => [tileOf(s.near, N), tileOf(s.far, N)]),
  ];
  const anyReach = floodMany(terrain, allSeeds, (k) => k === T.GRASS, N);

  const want = N >= 240
    ? Math.max(1, rng.int(25, 40) - mines.length)
    : rng.int(Math.max(2, Math.round(3 * areaScale)), Math.max(3, Math.round(5 * areaScale)));
  const maxTries = Math.max(1000, Math.round(1000 * areaScale));
  const baseAvoid = bases.length === 2 ? Math.min(18, Math.round(18 * scale)) : Math.min(14, Math.round(14 * scale));
  const ends = sites.flatMap((s) => [s.near, s.far]);

  for (let tries = 0, done = 0; tries < maxTries; tries++) {
    if (done === want) return true;
    const m = { x: rng.int(5, N - 7), y: rng.int(5, N - 7) };
    const cx = m.x + 1, cy = m.y + 1;
    if (riverDist[idx(m.x, m.y, N)] < 6 || ends.some((e) => dist(e.x, e.y, cx, cy) < 9)) continue;
    if (bases.some((b) => dist(b.x, b.y, cx, cy) < baseAvoid) || mines.some((o) => dist(o.x, o.y, m.x, m.y) < MINE_GAP)) continue;
    const area: number[] = [];
    let ownHit = 0, anyHit = 0, bad = false;
    for (let y = m.y - 4; y <= m.y + 5 && !bad; y++) for (let x = m.x - 4; x <= m.x + 5 && !bad; x++) {
      if (!inMap(x, y, N)) { bad = true; break; }
      const i = idx(x, y, N), d = dist(x + 0.5, y + 0.5, cx, cy);
      if (d > MINE_CLEAR + 1) continue;
      if (terrain[i] === T.WATER || terrain[i] === T.VILLAGE || terrain[i] === T.KEEP || terrain[i] === T.MINE) { bad = true; break; }
      if (d > MINE_CLEAR) continue;
      area.push(i);
      if (own[i]) ownHit++;
      if (anyReach[i]) anyHit++;
    }
    if (bad || anyHit === 0) continue;
    if (done === 0 && ownHit === 0) continue; // ainakin yhdelle pääsee ilman siltaa
    for (const i of area) {
      terrain[i] = T.GRASS;
      anyReach[i] = 1;
      if (ownHit > 0) own[i] = 1;
    }
    putMine(terrain, m, N);
    mines.push(m);
    done++;
  }
  return false;
}

/** Muutama pieni järvi kauas joesta, pyörteistä ja aukeista. */
function addLakes(rng: Rng, terrain: Uint8Array, riverDist: Float32Array, open: Uint8Array, N: number): void {
  const N2 = N * N, areaScale = N2 / (96 * 96);
  const shape = gradientNoise(rng, 4);
  const lakes: Vec[] = [];
  const want = rng.int(Math.max(1, Math.round(1 * areaScale)), Math.max(2, Math.round(3 * areaScale)));
  const maxTries = Math.max(60, Math.round(60 * areaScale));
  for (let tries = 0; tries < maxTries && lakes.length < want; tries++) {
    const c = { x: rng.range(6, N - 6), y: rng.range(6, N - 6) };
    const r = rng.range(2, 3.6);
    if (riverDist[tileOf(c, N)] < r + 6 || lakes.some((l) => dist(l.x, l.y, c.x, c.y) < 20)) continue;
    const tiles: number[] = [];
    const pad = Math.ceil(r * 2.1 + 1);
    const x0 = Math.max(0, Math.floor(c.x - pad)), x1 = Math.min(N - 1, Math.ceil(c.x + pad));
    const y0 = Math.max(0, Math.floor(c.y - pad)), y1 = Math.min(N - 1, Math.ceil(c.y + pad));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = idx(x, y, N), px = x + 0.5, py = y + 0.5;
      if (dist(px, py, c.x, c.y) < r * (1 + shape(px, py) * 1.3)) tiles.push(i);
    }
    if (tiles.length < 9 || tiles.some((i) => open[i] || riverDist[i] < 4)) continue;
    for (const i of tiles) terrain[i] = T.WATER;
    lakes.push(c);
  }
}

/** Vuorijonot ja metsät. Raja-arvot lasketaan osuuksista, joten jokaisella kartalla on niitä sopivasti. */
function addWilds(rng: Rng, terrain: Uint8Array, riverDist: Float32Array, open: Uint8Array, N: number): void {
  const N2 = N * N;
  const warpX = gradientNoise(rng, 18), warpY = gradientNoise(rng, 18);
  const ridge = gradientNoise(rng, 30), region = gradientNoise(rng, 34), rough = layered(rng, 8, 2);
  const woods = layered(rng, 19, 3);
  const height = new Float64Array(N2), wood = new Float64Array(N2);
  const land: number[] = [];
  for (let i = 0; i < N2; i++) {
    const { x, y } = centre(i, N);
    const wx = x + warpX(x, y) * 9, wy = y + warpY(x, y) * 9;
    height[i] = -Math.abs(ridge(wx, wy)) * 1.5 + region(x, y) * 0.7 + rough(x, y) * 0.13
      - Math.max(0, 5 - riverDist[i]) * 0.12;
    wood[i] = woods(wx, wy);
    if (terrain[i] !== T.WATER) land.push(i);
  }
  const peak = quantile(land.map((i) => height[i]), MOUNTAIN_SHARE);
  for (const i of land) wood[i] += Math.max(0, 0.25 - Math.max(0, peak - height[i])) * 1.1;
  const rest = land.filter((i) => height[i] <= peak);
  const tree = quantile(rest.map((i) => wood[i]), FOREST_SHARE);
  for (const i of land) {
    if (!open[i]) terrain[i] = height[i] > peak ? T.MOUNTAIN : wood[i] > tree ? T.FOREST : T.GRASS;
  }
  replaceSmall(terrain, T.MOUNTAIN, 6, T.FOREST, N);
  replaceSmall(terrain, T.FOREST, 4, T.GRASS, N);
}

/** Muuttaa pienet saman maaston alueet toiseksi. */
function replaceSmall(terrain: Uint8Array, kind: number, min: number, to: number, N: number): void {
  for (const part of components(terrain, (k) => k === kind, N)) {
    if (part.length < min) for (const i of part) terrain[i] = to;
  }
}

function addVillages(
  rng: Rng, terrain: Uint8Array, riverDist: Float32Array, trail: Uint8Array, open: Uint8Array,
  fields: Float64Array[], fallbackFields: Float64Array[], N: number,
): void {
  const areaScale = (N * N) / (96 * 96);
  const wantMin = Math.max(1, Math.round(2 * areaScale));
  const wantMax = Math.max(2, Math.round(3 * areaScale));
  const maxTries = Math.max(400, Math.round(400 * areaScale));
  const placed: Vec[] = [];

  const tryPlace = (field: Float64Array, want: number, triesLimit: number, minRiver: number, requireTrail: boolean): void => {
    for (let tries = 0, done = 0; tries < triesLimit && done < want; tries++) {
      const cx = rng.int(5, N - 6), cy = rng.int(5, N - 6);
      const c = { x: cx + 0.5, y: cy + 0.5 };
      const i = idx(cx, cy, N);
      if (terrain[i] !== T.GRASS || open[i] || trail[i] || field[i] === Infinity || riverDist[i] < minRiver) continue;
      if (placed.some((p) => dist(p.x, p.y, c.x, c.y) < 15)) continue;
      const area: number[] = [];
      let byTrail = false, bad = false;
      for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
        const d = dist(x, y, cx, cy), j = idx(x, y, N);
        if (d > 4.3) continue;
        if (trail[j]) byTrail = true;
        if (d > 3.3) continue;
        if (terrain[j] === T.MOUNTAIN || terrain[j] === T.WATER || terrain[j] === T.MINE || terrain[j] === T.KEEP || open[j]) bad = true;
        area.push(j);
      }
      if (bad || (requireTrail && !byTrail)) continue;
      const houses: number[] = [];
      const count = rng.int(3, 5);
      for (let k = 0; k < 60 && houses.length < count; k++) {
        const j = rng.pick(area);
        const x = j % N, y = Math.floor(j / N);
        if (trail[j] || dist(x, y, cx, cy) > 2.9) continue;
        if (houses.every((h) => Math.max(Math.abs((h % N) - x), Math.abs(Math.floor(h / N) - y)) >= 2)) houses.push(j);
      }
      if (houses.length < 3) continue;
      for (const j of area) terrain[j] = T.GRASS;
      for (const j of houses) terrain[j] = T.VILLAGE;
      placed.push(c);
      done++;
    }
  };

  for (const field of fields) tryPlace(field, rng.int(wantMin, wantMax), maxTries, 4, true);
  if (placed.length === 0) {
    for (const field of fallbackFields) if (placed.length === 0) tryPlace(field, 1, 600, 2.5, true);
  }
  if (placed.length === 0) {
    for (const field of fallbackFields) if (placed.length === 0) tryPlace(field, 1, 600, 2.5, false);
  }
}

/** Umpinaiset aukeat: pienet täytetään, suurille raivataan polku kaikilla maakomponenteilla. */
function fixPockets(
  terrain: Uint8Array, trail: Uint8Array, open: Uint8Array, fields: Float64Array[], winding: Noise,
  bases: readonly Vec[], ends: readonly Vec[], N: number,
): void {
  const seeds = [
    ...bases.map((b) => groundBy(terrain, b, N)).filter((t) => t >= 0),
    ...ends.map((e) => tileOf(e, N)),
  ];
  const reached = floodMany(terrain, seeds, (k) => k === T.GRASS, N);
  const parts = components(terrain, (k) => k === T.GRASS, N).sort((a, b) => a.length - b.length);
  for (const part of parts) {
    if (reached[part[0]]) continue;
    const inOpen = part.some((i) => open[i] === 1);
    const field = fields.find((f) => f[part[0]] !== Infinity);
    if ((part.length > 30 || inOpen) && field) {
      carve(terrain, trail, field, part[0], winding, N);
      continue;
    }
    if (inOpen) {
      for (const i of part) terrain[i] = T.WATER;
      continue;
    }
    let forest = 0, mountain = 0;
    for (const i of part) eachNeighbour(i, (j) => {
      if (terrain[j] === T.FOREST) forest++;
      else if (terrain[j] === T.MOUNTAIN) mountain++;
    }, N);
    for (const i of part) terrain[i] = mountain > forest ? T.MOUNTAIN : T.FOREST;
  }
}

function markOpenDisc(open: Uint8Array, ragged: Noise, center: Vec, radius: number, extraScale: number, N: number): void {
  const maxR = radius + 4 * extraScale + 1;
  const y0 = Math.max(0, Math.floor(center.y - maxR)), y1 = Math.min(N - 1, Math.ceil(center.y + maxR));
  const x0 = Math.max(0, Math.floor(center.x - maxR)), x1 = Math.min(N - 1, Math.ceil(center.x + maxR));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5, py = y + 0.5;
    const extra = Math.max(0, 1 + ragged(px, py) * 3.8);
    if (dist(px, py, center.x, center.y) <= radius + extra * extraScale) open[idx(x, y, N)] = 1;
  }
}

/**
 * Kapeat, yhden ruudun levyiset polut suurten metsien ja vuorijonojen läpi.
 * Yhdistävät saman puolen saavutettavia alueita, jotta ne tarjoavat oikoteitä eivätkä tee umpiperiä.
 */
function addHiddenPaths(
  rng: Rng, terrain: Uint8Array, riverDist: Float32Array, open: Uint8Array,
  sideBases: readonly Vec[], allBases: readonly Vec[], N: number,
): void {
  const scale = N / 96, featScale = Math.max(1, scale);
  const sides = sideBases
    .map((b) => groundBy(terrain, b, N))
    .filter((g) => g >= 0)
    .map((g) => flood(terrain, g, (k) => k === T.GRASS, N));
  const noise = gradientNoise(rng, 5);
  const minWild = 6;
  const maxRay = Math.round(18 + 14 * featScale);
  const gapMin = Math.round(13 * Math.sqrt(featScale));
  const baseSafe = WOOD_REACH + 1.5;
  const wantMin = Math.max(1, Math.round(1.4 * scale));
  const wantMax = Math.max(2, Math.round(2.6 * scale));
  const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  const mids: Vec[] = [];

  const canCarve = (x: number, y: number): boolean => {
    if (x < 3 || y < 3 || x > N - 4 || y > N - 4) return false;
    const i = idx(x, y, N), k = terrain[i];
    if ((k !== T.FOREST && k !== T.MOUNTAIN) || open[i] || riverDist[i] < 2.2) return false;
    for (const b of allBases) if (dist(x + 0.5, y + 0.5, b.x, b.y) <= baseSafe) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nk = terrain[idx(x + dx, y + dy, N)];
      if (nk === T.WATER || nk === T.MINE || nk === T.VILLAGE || nk === T.KEEP) return false;
    }
    return true;
  };

  /** Lyhyen matkan BFS pelkällä nurmella: onko b jo valmiiksi lähellä a:ta kiertämättä? */
  const bfsMark = new Uint32Array(N * N);
  const bfsDist = new Int16Array(N * N);
  const bfsQueue = new Int32Array(N * N);
  let bfsRound = 0;
  const tooCloseOnGrass = (start: number, goal: number, limit: number): boolean => {
    const r = ++bfsRound;
    bfsMark[start] = r;
    bfsDist[start] = 0;
    let head = 0, tail = 0;
    bfsQueue[tail++] = start;
    while (head < tail) {
      const cur = bfsQueue[head++], d = bfsDist[cur];
      if (d >= limit) continue;
      const cx = cur % N, cy = (cur / N) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + dirs[k][0], ny = cy + dirs[k][1];
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const j = ny * N + nx;
        if (j === goal) return true;
        if (terrain[j] === T.GRASS && bfsMark[j] !== r) { bfsMark[j] = r; bfsDist[j] = d + 1; bfsQueue[tail++] = j; }
      }
    }
    return false;
  };

  /** Kapea 4-kytketty mutkitteleva polku vain metsä-/vuoriruutujen läpi pisteestä a pisteeseen b. */
  const traceHidden = (start: number, goal: number): number[] | null => {
    const ax = start % N, ay = (start / N) | 0, bx = goal % N, by = (goal / N) | 0;
    const pad = 7;
    const x0 = Math.max(2, Math.min(ax, bx) - pad), x1 = Math.min(N - 3, Math.max(ax, bx) + pad);
    const y0 = Math.max(2, Math.min(ay, by) - pad), y1 = Math.min(N - 3, Math.max(ay, by) + pad);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, len = w * h;
    const best = new Float64Array(len).fill(Infinity);
    const prev = new Int32Array(len).fill(-1);
    const heapI = new Int32Array(len * 4);
    const heapD = new Float64Array(len * 4);
    let hs = 0;
    const push = (li: number, d: number): void => {
      let k = hs++;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapD[p] <= d) break;
        heapI[k] = heapI[p]; heapD[k] = heapD[p]; k = p;
      }
      heapI[k] = li; heapD[k] = d;
    };
    const pop = (): [number, number] => {
      const ti = heapI[0], td = heapD[0];
      hs--;
      if (hs > 0) {
        const li = heapI[hs], ld = heapD[hs];
        let k = 0;
        for (;;) {
          let c = 2 * k + 1;
          if (c >= hs) break;
          if (c + 1 < hs && heapD[c + 1] < heapD[c]) c++;
          if (heapD[c] >= ld) break;
          heapI[k] = heapI[c]; heapD[k] = heapD[c]; k = c;
        }
        heapI[k] = li; heapD[k] = ld;
      }
      return [ti, td];
    };
    const sLocal = (ay - y0) * w + (ax - x0), gLocal = (by - y0) * w + (bx - x0);
    best[sLocal] = 0;
    push(sLocal, 0);
    while (hs > 0) {
      const [cur, d] = pop();
      if (d > best[cur]) continue;
      if (cur === gLocal) break;
      const lx = cur % w, ly = (cur / w) | 0, gx = lx + x0, gy = ly + y0;
      for (let k = 0; k < 4; k++) {
        const nx = gx + dirs[k][0], ny = gy + dirs[k][1];
        if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
        const nLocal = (ny - y0) * w + (nx - x0);
        const isGoal = nLocal === gLocal;
        if (!isGoal && !canCarve(nx, ny)) continue;
        let stepCost = 1;
        if (!isGoal) {
          const t = terrain[idx(nx, ny, N)];
          let grassTouch = 0;
          for (let j = 0; j < 4; j++) {
            const tx = nx + dirs[j][0], ty = ny + dirs[j][1];
            const ti = idx(tx, ty, N);
            if (ti !== start && ti !== goal && terrain[ti] === T.GRASS) grassTouch++;
          }
          stepCost = (t === T.MOUNTAIN ? 1.25 : 1) * (1 + Math.max(0, 0.5 + noise(nx + 0.5, ny + 0.5) * 1.8) * 1.3) + grassTouch * 3.5;
        }
        const nd = d + stepCost;
        if (nd < best[nLocal]) { best[nLocal] = nd; prev[nLocal] = cur; push(nLocal, nd); }
      }
    }
    if (prev[gLocal] < 0) return null;
    const carved: number[] = [];
    for (let cur = prev[gLocal]; cur !== sLocal && cur >= 0; cur = prev[cur]) {
      const lx = cur % w, ly = (cur / w) | 0;
      carved.push(idx(lx + x0, ly + y0, N));
    }
    return carved.length >= minWild && carved.length <= maxRay * 2.4 ? carved : null;
  };

  for (const side of sides) {
    const edges: number[] = [];
    for (let y = 4; y < N - 4; y++) for (let x = 4; x < N - 4; x++) {
      const i = idx(x, y, N);
      if (!side[i] || open[i] || riverDist[i] < 2.5) continue;
      let touchesWild = false;
      for (let k = 0; k < 4; k++) {
        const nk = terrain[idx(x + dirs[k][0], y + dirs[k][1], N)];
        if (nk === T.FOREST || nk === T.MOUNTAIN) { touchesWild = true; break; }
      }
      if (touchesWild) edges.push(i);
    }
    if (edges.length === 0) continue;
    const want = rng.int(wantMin, wantMax);
    const maxTries = want * 90;
    for (let tries = 0, done = 0; tries < maxTries && done < want; tries++) {
      const start = rng.pick(edges);
      const ax = start % N, ay = (start / N) | 0;
      const dIdx = rng.int(0, dirs.length - 1);
      const [dx, dy] = dirs[dIdx];
      const stepLen = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
      const ux = dx / stepLen, uy = dy / stepLen;
      let wildCount = 0, goal = -1;
      for (let s = 1; s <= maxRay; s++) {
        const x = Math.round(ax + ux * s), y = Math.round(ay + uy * s);
        if (x < 3 || y < 3 || x > N - 4 || y > N - 4) break;
        const i = idx(x, y, N), k = terrain[i];
        if (k === T.FOREST || k === T.MOUNTAIN) {
          if (!canCarve(x, y)) break;
          wildCount++;
          continue;
        }
        if (k === T.GRASS && side[i] && wildCount >= minWild && !open[i] && riverDist[i] >= 2.5) goal = i;
        break;
      }
      if (goal < 0) continue;
      const gx = goal % N, gy = (goal / N) | 0;
      const mid = { x: (ax + gx) / 2 + 0.5, y: (ay + gy) / 2 + 0.5 };
      if (mids.some((m) => dist(m.x, m.y, mid.x, mid.y) < gapMin)) continue;
      const direct = dist(ax, ay, gx, gy);
      if (tooCloseOnGrass(start, goal, Math.ceil(direct * 1.65))) continue;
      const carved = traceHidden(start, goal);
      if (!carved) continue;
      for (const i of carved) terrain[i] = T.GRASS;
      mids.push(mid);
      done++;
    }
  }
}

// ---- Polut ----

/** Halvimman reitin hinta kohteesta jokaiseen ruutuun (Dijkstra). */
function costField(from: number, cost: (i: number) => number, N: number): Float64Array {
  const N2 = N * N;
  const price = new Float64Array(N2);
  for (let i = 0; i < N2; i++) price[i] = cost(i);
  const field = new Float64Array(N2).fill(Infinity);
  let heapI = new Int32Array(N2 * 2);
  let heapD = new Float64Array(N2 * 2);
  let hs = 0;
  const push = (i: number, d: number): void => {
    if (hs >= heapI.length) {
      const ni = new Int32Array(heapI.length * 2), nd = new Float64Array(heapD.length * 2);
      ni.set(heapI); nd.set(heapD); heapI = ni; heapD = nd;
    }
    let k = hs++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapD[p] <= d) break;
      heapI[k] = heapI[p]; heapD[k] = heapD[p]; k = p;
    }
    heapI[k] = i; heapD[k] = d;
  };
  field[from] = 0;
  push(from, 0);
  while (hs > 0) {
    const i = heapI[0], d = heapD[0];
    hs--;
    if (hs > 0) {
      const li = heapI[hs], ld = heapD[hs];
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= hs) break;
        if (c + 1 < hs && heapD[c + 1] < heapD[c]) c++;
        if (heapD[c] >= ld) break;
        heapI[k] = heapI[c]; heapD[k] = heapD[c]; k = c;
      }
      heapI[k] = li; heapD[k] = ld;
    }
    if (d > field[i]) continue;
    const x = i % N, y = (i / N) | 0;
    const x0 = x > 0 ? -1 : 0, x1 = x < N - 1 ? 1 : 0;
    const y0 = y > 0 ? -1 : 0, y1 = y < N - 1 ? 1 : 0;
    for (let dy = y0; dy <= y1; dy++) {
      const row = (y + dy) * N;
      for (let dx = x0; dx <= x1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const j = row + x + dx;
        const pj = price[j];
        if (pj === Infinity) continue;
        let len = 1;
        if (dx !== 0 && dy !== 0) {
          if (price[y * N + x + dx] === Infinity || price[row + x] === Infinity) continue;
          len = Math.SQRT2;
        }
        const nd = d + pj * len;
        if (nd < field[j]) { field[j] = nd; push(j, nd); }
      }
    }
  }
  return field;
}

/** Kahdeksan suuntaa. Vinottain vain, jos kumpikaan kulma ei ole vettä. */
function eachStep(i: number, price: Float64Array, visit: (j: number, len: number) => void, N: number): void {
  const x = i % N, y = Math.floor(i / N);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if ((dx === 0 && dy === 0) || !inMap(x + dx, y + dy, N)) continue;
    const j = idx(x + dx, y + dy, N);
    if (price[j] === Infinity) continue;
    if (dx !== 0 && dy !== 0) {
      if (price[idx(x + dx, y, N)] === Infinity || price[idx(x, y + dy, N)] === Infinity) continue;
      visit(j, Math.SQRT2);
    } else visit(j, 1);
  }
}

/** Raivaa 2-4 ruutua leveän polun ruudusta kentän lähtöpisteeseen. */
function carve(terrain: Uint8Array, trail: Uint8Array, field: Float64Array, from: number, winding: Noise, N: number): void {
  if (field[from] === Infinity) return;
  for (let i = from; ;) {
    const x = i % N, y = Math.floor(i / N);
    trail[i] = 1;
    const r = 1.3 + Math.max(0, winding(x + 40, y + 40)) * 1.6;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy > r * r || !inMap(x + dx, y + dy, N)) continue;
      const j = idx(x + dx, y + dy, N);
      if (terrain[j] === T.FOREST || terrain[j] === T.MOUNTAIN) terrain[j] = T.GRASS;
    }
    if (field[i] === 0) return;
    let next = i;
    eachStep(i, field, (j) => { if (field[j] < field[next]) next = j; }, N);
    if (next === i) return;
    i = next;
  }
}

// ---- Yhtenäisyys ja tarkistus ----

function eachNeighbour(i: number, visit: (j: number) => void, N: number): void {
  const N2 = N * N, x = i % N;
  if (x > 0) visit(i - 1);
  if (x < N - 1) visit(i + 1);
  if (i >= N) visit(i - N);
  if (i < N2 - N) visit(i + N);
}

function flood(terrain: Uint8Array, from: number, ok: (kind: number) => boolean, N: number): Uint8Array {
  return floodMany(terrain, [from], ok, N);
}

function floodMany(terrain: Uint8Array, seeds: readonly number[], ok: (kind: number) => boolean, N: number): Uint8Array {
  const seen = new Uint8Array(N * N);
  const queue: number[] = [];
  for (const s of seeds) {
    if (s >= 0 && !seen[s] && ok(terrain[s])) { seen[s] = 1; queue.push(s); }
  }
  for (let k = 0; k < queue.length; k++) {
    eachNeighbour(queue[k], (j) => { if (!seen[j] && ok(terrain[j])) { seen[j] = 1; queue.push(j); } }, N);
  }
  return seen;
}

function components(terrain: Uint8Array, ok: (kind: number) => boolean, N: number): number[][] {
  const N2 = N * N;
  const seen = new Uint8Array(N2);
  const parts: number[][] = [];
  for (let i = 0; i < N2; i++) {
    if (seen[i] || !ok(terrain[i])) continue;
    const part = [i];
    seen[i] = 1;
    for (let k = 0; k < part.length; k++) {
      eachNeighbour(part[k], (j) => { if (!seen[j] && ok(terrain[j])) { seen[j] = 1; part.push(j); } }, N);
    }
    parts.push(part);
  }
  return parts;
}

/** Maaruutu linnan tai aloituspaikan vieressä. Linnan läpi ei voi kulkea. */
function groundBy(terrain: Uint8Array, base: Vec, N: number): number {
  const bx = Math.floor(base.x), by = Math.floor(base.y);
  const pref = idx(bx, by + 2, N);
  if (inMap(bx, by + 2, N) && terrain[pref] === T.GRASS) return pref;
  for (const [dx, dy] of [[2, 0], [-2, 0], [0, -2], [0, 0]] as const) {
    if (inMap(bx + dx, by + dy, N) && terrain[idx(bx + dx, by + dy, N)] === T.GRASS) return idx(bx + dx, by + dy, N);
  }
  return -1;
}

function isValid(map: GameMap, N: number, teams: boolean): boolean {
  const { terrain, sites, mines, whirlpools } = map;
  const bases = map.teamBases ? [...map.teamBases] : [map.playerBase, map.enemyBase];
  if (teams && !map.teamBases) return false;

  const realCount = sites.filter((s) => s.real).length;
  if (realCount < 2 || sites.length - realCount < 1) return false;

  const baseGrounds = bases.map((b) => groundBy(terrain, b, N));
  if (baseGrounds.some((g) => g < 0)) return false;

  const all = flood(terrain, baseGrounds[0], passable, N);
  for (const g of baseGrounds) if (!all[g]) return false;
  for (const s of sites) {
    const nt = tileOf(s.near, N), ft = tileOf(s.far, N);
    if (terrain[nt] !== T.GRASS || terrain[ft] !== T.GRASS || !all[nt] || !all[ft]) return false;
  }
  let villages = 0;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] === T.GRASS && !all[i]) return false; // umpiperä
    if (terrain[i] === T.VILLAGE) villages++;
  }
  if (villages < 3) return false;
  for (const m of mines) {
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) {
      const x = m.x + dx, y = m.y + dy;
      if (!inMap(x, y, N)) return false;
      const t = idx(x, y, N);
      if (dx >= 0 && dy >= 0 && dx <= 1 && dy <= 1) {
        if (terrain[t] !== T.MINE) return false;
      } else if (!all[t] || terrain[t] !== T.GRASS) {
        return false;
      }
    }
  }

  // Jokaisella aloituspaikalla on vähintään 10 saavutettavaa metsäruutua lähellä.
  for (let bi = 0; bi < bases.length; bi++) {
    const b = bases[bi];
    const side = flood(terrain, baseGrounds[bi], (k) => k === T.GRASS, N);
    let trees = 0;
    const x0 = Math.max(0, Math.floor(b.x - WOOD_REACH - 1));
    const x1 = Math.min(N - 1, Math.ceil(b.x + WOOD_REACH + 1));
    const y0 = Math.max(0, Math.floor(b.y - WOOD_REACH - 1));
    const y1 = Math.min(N - 1, Math.ceil(b.y + WOOD_REACH + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = idx(x, y, N);
      if (terrain[i] !== T.FOREST || dist(x + 0.5, y + 0.5, b.x, b.y) > WOOD_REACH) continue;
      let edge = false;
      eachNeighbour(i, (j) => { if (side[j]) edge = true; }, N);
      if (edge) trees++;
    }
    if (trees < 10) return false;
  }

  // Jokainen silta on kelvollisen kokoinen ja ylittää aidosti vettä near- ja far-päiden välillä.
  const withoutBridges = terrain.slice();
  for (const s of sites) for (const i of s.tiles) withoutBridges[i] = T.WATER;
  for (const s of sites) {
    if (s.tiles.length < 6 || s.tiles.length > 32) return false;
    const expectKind = s.real ? T.BRIDGE : T.WATER;
    for (const i of s.tiles) if (terrain[i] !== expectKind) return false;
    if (!localBridgeWorks(withoutBridges, s.near, s.far, s.tiles, N)) return false;
  }

  // Pyörteet ovat turvallisesti kartalla ja etäällä tukikohdista.
  for (const wp of whirlpools) {
    if (wp.x < wp.r + 6 || wp.y < wp.r + 6 || wp.x > N - wp.r - 6 || wp.y > N - wp.r - 6) return false;
    for (const b of bases) if (dist(b.x, b.y, wp.x, wp.y) <= wp.r + BASE_CLEAR + 3) return false;
  }

  // Tukikohtien (BASE_CLEAR) ja siltojen päiden (SITE_CLEAR) aukeat.
  for (let bi = 0; bi < bases.length; bi++) {
    const b = bases[bi];
    const allowKeep = !teams && bi === 1;
    const x0 = Math.max(0, Math.floor(b.x - BASE_CLEAR - 1));
    const x1 = Math.min(N - 1, Math.ceil(b.x + BASE_CLEAR + 1));
    const y0 = Math.max(0, Math.floor(b.y - BASE_CLEAR - 1));
    const y1 = Math.min(N - 1, Math.ceil(b.y + BASE_CLEAR + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - b.x, dy = y + 0.5 - b.y;
      if (dx * dx + dy * dy > BASE_CLEAR * BASE_CLEAR) continue;
      const t = terrain[idx(x, y, N)];
      if (t !== T.GRASS && t !== T.MINE && !(allowKeep && t === T.KEEP)) return false;
    }
  }
  for (const s of sites) {
    for (const e of [s.near, s.far]) {
      const x0 = Math.max(0, Math.floor(e.x - SITE_CLEAR - 1));
      const x1 = Math.min(N - 1, Math.ceil(e.x + SITE_CLEAR + 1));
      const y0 = Math.max(0, Math.floor(e.y - SITE_CLEAR - 1));
      const y1 = Math.min(N - 1, Math.ceil(e.y + SITE_CLEAR + 1));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - e.x, dy = y + 0.5 - e.y;
        if (dx * dx + dy * dy > SITE_CLEAR * SITE_CLEAR) continue;
        const t = terrain[idx(x, y, N)];
        if (t !== T.GRASS && t !== T.WATER && t !== T.BRIDGE) return false;
      }
    }
  }

  return true;
}
