import { Rng } from './rng';
import { MAP_SIZE, T, idx, inMap, passable, type Vec } from './types';

// Huom: ei Math.sin/pow/hypot, koska niiden tulos saa vaihdella selaimittain. Sama seed antaa siis saman kartan kaikkialla.

/** Sillan paikka. near = kuiva maa pelaajan puolella, far = vihollisen puolella. */
export interface BridgeSite {
  t: number;       // paikka joen suunnassa, 0 = linnojen välisellä akselilla
  tiles: number[]; // sillan ruudut. Jos real on false, ne ovat maastossa vettä.
  near: Vec;
  far: Vec;
  real: boolean;
}
export interface GameMap {
  terrain: Uint8Array;
  playerBase: Vec; // aukea paikka, josta kuningas aloittaa
  enemyBase: Vec;  // 3x3-linnan keskikohta
  teamBases?: [Vec, Vec, Vec, Vec]; // 2 vs. 2: [puoli 0, puoli 0, puoli 1, puoli 1]
  sites: BridgeSite[];
  mines: Vec[];    // 2x2-kaivosten vasemmat yläruudut: ensin aloituspaikkojen viereiset, loput hajallaan
}

const R2 = Math.SQRT1_2;
const BASE_CLEAR = 11;
const SITE_CLEAR = 5;
const MAX_ATTEMPTS = 100;
const MOUNTAIN_SHARE = 0.18; // osuudet maasta ennen aukeita ja polkuja
const FOREST_SHARE = 0.42;
const HOME_MINE = [5, 7] as const; // kaivoksen keskikohdan etäisyys aloituspaikasta
const WOOD_REACH = 15;             // näin läheltä aloituspaikkaa löytyy aina metsää
const MINE_GAP = 13;               // kaivosten väli
const MINE_CLEAR = 3.4;            // aukea kaivoksen ympärillä

const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
const centre = (i: number, N: number): Vec => ({ x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 });
const tileOf = (v: Vec, N: number): number => idx(Math.floor(v.x), Math.floor(v.y), N);

export function generateMap(seed: string, teams = false, size: number = MAP_SIZE): GameMap {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = new Rng(attempt === 0 ? seed : `${seed}#${attempt}`);
    const map = teams ? buildTeams(rng, size) : build(rng, size);
    if (map && (teams ? isValidTeams(map, size) : isValid(map, size))) return map;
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

// ---- Rakentaminen ----

function bridgeLayout(N: number): { middles: number[]; fakeCount: number; jitter: number } {
  const scale = N / 96;
  if (N < 140) return { middles: [-30 * scale, 0, 30 * scale], fakeCount: 1, jitter: 7 * scale };
  if (N < 240) return { middles: [-34.5 * scale, -11.5 * scale, 11.5 * scale, 34.5 * scale], fakeCount: 1, jitter: 5.5 * scale };
  return { middles: [-36 * scale, -18 * scale, 0, 18 * scale, 36 * scale], fakeCount: 2, jitter: 4.5 * scale };
}

function pickFakes(rng: Rng, total: number, count: number): Set<number> {
  const fakes = new Set<number>();
  while (fakes.size < count) fakes.add(rng.int(0, total - 1));
  return fakes;
}

function markOpenDisc(open: Uint8Array, ragged: Noise, center: Vec, radius: number, extraScale: number, N: number): void {
  const maxR = radius + 4 * extraScale + 1;
  const y0 = Math.max(0, Math.floor(center.y - maxR)), y1 = Math.min(N - 1, Math.ceil(center.y + maxR));
  const x0 = Math.max(0, Math.floor(center.x - maxR)), x1 = Math.min(N - 1, Math.ceil(center.x + maxR));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5, py = y + 0.5;
    const extra = Math.max(0, 1 + ragged(px, py) * 4);
    if (dist(px, py, center.x, center.y) <= radius + extra * extraScale) open[idx(x, y, N)] = 1;
  }
}

function build(rng: Rng, N: number): GameMap | null {
  const N2 = N * N, MID = N / 2, scale = N / 96, wScale = Math.max(1, scale);
  const terrain = new Uint8Array(N2); // GRASS

  // Linnat vastakkaisiin kulmiin. (ux, uy) osoittaa pelaajalta viholliselle.
  const ux = rng.next() < 0.5 ? R2 : -R2;
  const uy = rng.next() < 0.5 ? R2 : -R2;
  const baseOff = 31 * scale;
  const corner = (sign: number): Vec => ({
    x: Math.floor(MID + sign * (ux > 0 ? 1 : -1) * baseOff + rng.range(-2, 2)) + 0.5,
    y: Math.floor(MID + sign * (uy > 0 ? 1 : -1) * baseOff + rng.range(-2, 2)) + 0.5,
  });
  const playerBase = corner(-1);
  const enemyBase = corner(1);

  // Jokikoordinaatit: t = joen suunta, s = akselin suunta. Joen keskilinja on s = bend(t).
  const vx = -uy, vy = ux;
  const bendWide = gradientNoise(rng, 30 * wScale);
  const bendFine = gradientNoise(rng, 12 * wScale);
  const widthNoise = gradientNoise(rng, 11);
  const bendAmp = 25 * scale;
  const bend = (t: number): number => bendWide(t + 200.5, 7.3) * bendAmp + bendFine(t + 200.5, 3.7) * 5 * wScale;
  // Siltapaikka suoralle osuudelle, mieluiten niin että silta on ruudukon suuntainen.
  const slopeAt = (t: number): number => (bend(t + 2 * wScale) - bend(t - 2 * wScale)) / (4 * wScale);
  const { middles, fakeCount, jitter: siteJitter } = bridgeLayout(N);
  const siteT = middles.map((middle) => {
    let best = middle, bestScore = Infinity;
    for (let k = 0; k < 10; k++) {
      const t = middle + rng.range(-siteJitter, siteJitter);
      const m = slopeAt(t);
      const turn = Math.abs(slopeAt(t + 3 * wScale) - m) + Math.abs(slopeAt(t - 3 * wScale) - m);
      const score = turn + Math.abs(Math.abs(m) - 1) * 0.4;
      if (score < bestScore) { bestScore = score; best = t; }
    }
    return best;
  });
  const halfWidth = (t: number): number => {
    let calm = 1; // siltojen kohdalla joki on aina yhtä leveä
    for (const st of siteT) calm = Math.min(calm, Math.max(0, (Math.abs(t - st) - 3) / 5));
    return 2 + widthNoise(t + 200.5, 5.1) * 1.5 * calm;
  };
  const riverDist = new Float32Array(N2); // etäisyys rantaan, joessa negatiivinen
  const STEP = 0.5, REACH = Math.ceil(24 * wScale);
  const halfCurve = Math.max(200, Math.ceil((MID * Math.SQRT2) / STEP) + REACH + 4);
  const curveLen = halfCurve * 2;
  const curve = Float64Array.from({ length: curveLen }, (_, i) => bend((i - halfCurve) * STEP));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x + 0.5 - MID, dy = y + 0.5 - MID;
    const t = dx * vx + dy * vy, s = dx * ux + dy * uy;
    const k0 = Math.max(0, Math.min(curveLen - 1, Math.round(t / STEP) + halfCurve));
    const dt0 = (k0 - halfCurve) * STEP - t, ds0 = curve[k0] - s;
    let best = dt0 * dt0 + ds0 * ds0, bestK = k0;
    for (let off = 1; off <= REACH; off++) {
      const minDt = (off - 0.5) * STEP;
      if (minDt * minDt >= best) break;
      const kl = k0 - off;
      if (kl >= 0) {
        const dt = (kl - halfCurve) * STEP - t, ds = curve[kl] - s, d = dt * dt + ds * ds;
        if (d < best) { best = d; bestK = kl; }
      }
      const kr = k0 + off;
      if (kr < curveLen) {
        const dt = (kr - halfCurve) * STEP - t, ds = curve[kr] - s, d = dt * dt + ds * ds;
        if (d < best) { best = d; bestK = kr; }
      }
    }
    const i = idx(x, y, N);
    riverDist[i] = Math.sqrt(best) - halfWidth((bestK - halfCurve) * STEP);
    if (riverDist[i] < 0) terrain[i] = T.WATER;
  }

  // Siltojen paikat. Kaikki tehdään samalla tavalla, jotta valepaikkaa ei erota.
  const fakes = pickFakes(rng, siteT.length, fakeCount);
  const sites: BridgeSite[] = [];
  for (let k = 0; k < siteT.length; k++) {
    const t = siteT[k];
    const slope = slopeAt(t);
    const len = Math.sqrt(1 + slope * slope);
    // n = joen poikki vihollisen puolelle, q = joen suuntaan
    const nx = (ux - slope * vx) / len, ny = (uy - slope * vy) / len;
    const qx = -ny, qy = nx;
    const cx = MID + t * vx + bend(t) * ux, cy = MID + t * vy + bend(t) * uy;
    const reach = halfWidth(t) + 1.8;
    const end = (sign: number): Vec => ({
      x: Math.floor(cx + sign * reach * nx) + 0.5, y: Math.floor(cy + sign * reach * ny) + 0.5,
    });
    const near = end(-1), far = end(1);
    const tiles: number[] = [];
    const boxR = Math.ceil(reach + 3);
    const y0 = Math.max(0, Math.floor(cy - boxR)), y1 = Math.min(N - 1, Math.ceil(cy + boxR));
    const x0 = Math.max(0, Math.floor(cx - boxR)), x1 = Math.min(N - 1, Math.ceil(cx + boxR));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = idx(x, y, N);
      if (terrain[i] !== T.WATER) continue;
      const along = (x + 0.5 - cx) * nx + (y + 0.5 - cy) * ny, side = (x + 0.5 - cx) * qx + (y + 0.5 - cy) * qy;
      if (Math.abs(along) <= reach + 0.5 && side >= -1.5 && side < 1.5) tiles.push(i);
    }
    for (const e of [near, far]) {
      if (e.x < 4 || e.y < 4 || e.x > N - 4 || e.y > N - 4 || terrain[tileOf(e, N)] === T.WATER) return null;
    }
    sites.push({ t, tiles, near, far, real: !fakes.has(k) });
  }

  // Linnojen ja siltojen ympäristö pidetään aukeana. Reuna aaltoilee, mutta vain ulospäin.
  const ragged = gradientNoise(rng, 5);
  const open = new Uint8Array(N2);
  for (const b of [playerBase, enemyBase]) markOpenDisc(open, ragged, b, BASE_CLEAR, 1, N);
  for (const s of sites) {
    markOpenDisc(open, ragged, s.near, SITE_CLEAR, 0.7, N);
    markOpenDisc(open, ragged, s.far, SITE_CLEAR, 0.7, N);
  }

  addLakes(rng, terrain, riverDist, open, N);
  addWilds(rng, terrain, riverDist, open, N);
  addHomeWoods(rng, terrain, playerBase, ux, uy, N);

  // Polut linnoista siltojen paikoille ja paikalta toiselle.
  const winding = gradientNoise(rng, 7);
  const trail = new Uint8Array(N2);
  const cost = (i: number): number => {
    const k = terrain[i];
    if (k === T.WATER) return Infinity;
    const base = k === T.MOUNTAIN ? 6 : k === T.FOREST ? 2.5 : 1;
    const bank = Math.max(0, 2.5 - riverDist[i]); // ei aivan rantaa pitkin
    return base * (1 + Math.max(0, 0.5 + winding(i % N, Math.floor(i / N)) * 1.6) * 1.5) + bank;
  };
  const midIdx = Math.floor(sites.length / 2);
  const fields: Float64Array[] = [];
  for (const [base, key] of [[playerBase, 'near'], [enemyBase, 'far']] as const) {
    const field = costField(tileOf(base, N), cost, N);
    const middle = costField(tileOf(sites[midIdx][key], N), cost, N);
    fields.push(field);
    for (const s of sites) carve(terrain, trail, field, tileOf(s[key], N), winding, N);
    for (let k = 0; k < sites.length; k++) {
      if (k !== midIdx && rng.next() < 0.7) carve(terrain, trail, middle, tileOf(sites[k][key], N), winding, N);
    }
  }

  // Linna ja lähikaivokset ennen kyliä ja umpiperiä, jotta niiden alle ei lasketa maata.
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    terrain[idx(Math.floor(enemyBase.x) + dx, Math.floor(enemyBase.y) + dy, N)] = T.KEEP;
  }
  const mines = [homeMine(rng, playerBase, ux, uy, N), homeMine(rng, enemyBase, -ux, -uy, N)];
  for (const m of mines) putMine(terrain, m, N);
  addVillages(rng, terrain, riverDist, trail, open, fields, N);
  fixPockets(terrain, trail, fields, winding, [playerBase, enemyBase], N);

  if (!addMines(rng, terrain, riverDist, [playerBase, enemyBase], sites, mines, N)) return null;
  if (N > 96) addHiddenPaths(rng, terrain, riverDist, open, [playerBase, enemyBase], [playerBase, enemyBase], N);

  for (const s of sites) if (s.real) for (const i of s.tiles) terrain[i] = T.BRIDGE;
  return { terrain, playerBase, enemyBase, sites, mines };
}

/** Neljän pelaajan kartta (2 vs. 2): kaksi liittolaista kummallakin puolella jokea ~30 ruudun päässä toisistaan. */
function buildTeams(rng: Rng, N: number): GameMap | null {
  const N2 = N * N, MID = N / 2, scale = N / 96, wScale = Math.max(1, scale);
  const terrain = new Uint8Array(N2);
  const ux = rng.next() < 0.5 ? R2 : -R2;
  const uy = rng.next() < 0.5 ? R2 : -R2;
  const vx = -uy, vy = ux;
  const bendWide = gradientNoise(rng, 30 * wScale);
  const bendFine = gradientNoise(rng, 12 * wScale);
  const widthNoise = gradientNoise(rng, 11);
  const bendAmp = 18 * scale;
  const bend = (t: number): number => bendWide(t + 200.5, 7.3) * bendAmp + bendFine(t + 200.5, 3.7) * 4 * wScale;
  const slopeAt = (t: number): number => (bend(t + 2 * wScale) - bend(t - 2 * wScale)) / (4 * wScale);
  const { middles, fakeCount, jitter: siteJitter } = bridgeLayout(N);
  const siteT = middles.map((middle) => {
    let best = middle, bestScore = Infinity;
    for (let k = 0; k < 10; k++) {
      const t = middle + rng.range(-siteJitter, siteJitter);
      const m = slopeAt(t);
      const turn = Math.abs(slopeAt(t + 3 * wScale) - m) + Math.abs(slopeAt(t - 3 * wScale) - m);
      const score = turn + Math.abs(Math.abs(m) - 1) * 0.4;
      if (score < bestScore) { bestScore = score; best = t; }
    }
    return best;
  });
  const halfWidth = (t: number): number => {
    let calm = 1;
    for (const st of siteT) calm = Math.min(calm, Math.max(0, (Math.abs(t - st) - 3) / 5));
    return 2 + widthNoise(t + 200.5, 5.1) * 1.5 * calm;
  };
  const riverDist = new Float32Array(N2);
  const STEP = 0.5, REACH = Math.ceil(24 * wScale);
  const halfCurve = Math.max(200, Math.ceil((MID * Math.SQRT2) / STEP) + REACH + 4);
  const curveLen = halfCurve * 2;
  const curve = Float64Array.from({ length: curveLen }, (_, i) => bend((i - halfCurve) * STEP));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x + 0.5 - MID, dy = y + 0.5 - MID;
    const t = dx * vx + dy * vy, s = dx * ux + dy * uy;
    const k0 = Math.max(0, Math.min(curveLen - 1, Math.round(t / STEP) + halfCurve));
    const dt0 = (k0 - halfCurve) * STEP - t, ds0 = curve[k0] - s;
    let best = dt0 * dt0 + ds0 * ds0, bestK = k0;
    for (let off = 1; off <= REACH; off++) {
      const minDt = (off - 0.5) * STEP;
      if (minDt * minDt >= best) break;
      const kl = k0 - off;
      if (kl >= 0) {
        const dt = (kl - halfCurve) * STEP - t, ds = curve[kl] - s, d = dt * dt + ds * ds;
        if (d < best) { best = d; bestK = kl; }
      }
      const kr = k0 + off;
      if (kr < curveLen) {
        const dt = (kr - halfCurve) * STEP - t, ds = curve[kr] - s, d = dt * dt + ds * ds;
        if (d < best) { best = d; bestK = kr; }
      }
    }
    const i = idx(x, y, N);
    riverDist[i] = Math.sqrt(best) - halfWidth((bestK - halfCurve) * STEP);
    if (riverDist[i] < 0) terrain[i] = T.WATER;
  }

  // Neljä aloituspaikkaa: kaksi kummallakin puolella jokea.
  const margin = Math.min(10, Math.round(10 * scale));
  const minRiver = Math.min(11, 11 * scale);
  const minSide = Math.min(12, 12 * scale);
  const tRange = 5 * scale;
  const sMin = 26 * scale, sMax = 36 * scale;
  const placeBase = (side: -1 | 1, tMid: number): Vec | null => {
    for (let tries = 0; tries < 25; tries++) {
      const t = tMid + rng.range(-tRange, tRange);
      const s = side * rng.range(sMin, sMax);
      const x = Math.floor(MID + t * vx + s * ux) + 0.5;
      const y = Math.floor(MID + t * vy + s * uy) + 0.5;
      if (x < margin || y < margin || x > N - (margin + 1) || y > N - (margin + 1)) continue;
      if (riverDist[tileOf({ x, y }, N)] < minRiver) continue;
      if ((s - bend(t)) * side < minSide) continue;
      return { x, y };
    }
    return null;
  };
  const tOff = 16 * scale;
  const b0 = placeBase(-1, -tOff), b1 = placeBase(-1, tOff), b2 = placeBase(1, -tOff), b3 = placeBase(1, tOff);
  if (!b0 || !b1 || !b2 || !b3) return null;
  const g0 = dist(b0.x, b0.y, b1.x, b1.y), g1 = dist(b2.x, b2.y, b3.x, b3.y);
  const minGap = 22 * scale, maxGap = 44 * scale;
  if (g0 < minGap || g0 > maxGap || g1 < minGap || g1 > maxGap) return null;
  const teamBases: [Vec, Vec, Vec, Vec] = [b0, b1, b2, b3];

  const fakes = pickFakes(rng, siteT.length, fakeCount);
  const sites: BridgeSite[] = [];
  for (let k = 0; k < siteT.length; k++) {
    const t = siteT[k], slope = slopeAt(t), len = Math.sqrt(1 + slope * slope);
    const nx = (ux - slope * vx) / len, ny = (uy - slope * vy) / len;
    const qx = -ny, qy = nx;
    const cx = MID + t * vx + bend(t) * ux, cy = MID + t * vy + bend(t) * uy;
    const reach = halfWidth(t) + 1.8;
    const end = (sign: number): Vec => ({
      x: Math.floor(cx + sign * reach * nx) + 0.5, y: Math.floor(cy + sign * reach * ny) + 0.5,
    });
    const near = end(-1), far = end(1);
    const tiles: number[] = [];
    const boxR = Math.ceil(reach + 3);
    const y0 = Math.max(0, Math.floor(cy - boxR)), y1 = Math.min(N - 1, Math.ceil(cy + boxR));
    const x0 = Math.max(0, Math.floor(cx - boxR)), x1 = Math.min(N - 1, Math.ceil(cx + boxR));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = idx(x, y, N);
      if (terrain[i] !== T.WATER) continue;
      const along = (x + 0.5 - cx) * nx + (y + 0.5 - cy) * ny, side = (x + 0.5 - cx) * qx + (y + 0.5 - cy) * qy;
      if (Math.abs(along) <= reach + 0.5 && side >= -1.5 && side < 1.5) tiles.push(i);
    }
    for (const e of [near, far]) {
      if (e.x < 4 || e.y < 4 || e.x > N - 4 || e.y > N - 4 || terrain[tileOf(e, N)] === T.WATER) return null;
    }
    sites.push({ t, tiles, near, far, real: !fakes.has(k) });
  }

  const ragged = gradientNoise(rng, 5);
  const open = new Uint8Array(N2);
  for (const b of teamBases) markOpenDisc(open, ragged, b, BASE_CLEAR - 1, 0.875, N);
  for (const s of sites) {
    markOpenDisc(open, ragged, s.near, SITE_CLEAR, 0.7, N);
    markOpenDisc(open, ragged, s.far, SITE_CLEAR, 0.7, N);
  }

  addLakes(rng, terrain, riverDist, open, N);
  addWilds(rng, terrain, riverDist, open, N);
  for (let i = 0; i < 4; i++) {
    const sign = i < 2 ? 1 : -1;
    addHomeWoods(rng, terrain, teamBases[i], ux * sign, uy * sign, N);
  }

  const winding = gradientNoise(rng, 7);
  const trail = new Uint8Array(N2);
  const cost = (i: number): number => {
    const k = terrain[i];
    if (k === T.WATER) return Infinity;
    const base = k === T.MOUNTAIN ? 6 : k === T.FOREST ? 2.5 : 1;
    const bank = Math.max(0, 2.5 - riverDist[i]);
    return base * (1 + Math.max(0, 0.5 + winding(i % N, Math.floor(i / N)) * 1.6) * 1.5) + bank;
  };
  const fields: Float64Array[] = [];
  for (let i = 0; i < 4; i++) {
    const key = i < 2 ? 'near' : 'far';
    const field = costField(tileOf(teamBases[i], N), cost, N);
    fields.push(field);
    for (const s of sites) carve(terrain, trail, field, tileOf(s[key], N), winding, N);
  }
  // Polku liittolaisten välille kummallakin puolella.
  carve(terrain, trail, fields[0], tileOf(teamBases[1], N), winding, N);
  carve(terrain, trail, fields[2], tileOf(teamBases[3], N), winding, N);

  const mines: Vec[] = [];
  for (let i = 0; i < 4; i++) {
    const sign = i < 2 ? 1 : -1;
    const m = homeMineSafe(rng, terrain, teamBases[i], ux * sign, uy * sign, N);
    if (!m) return null;
    mines.push(m);
    putMine(terrain, m, N);
  }
  addVillages(rng, terrain, riverDist, trail, open, [fields[0], fields[2]], N);
  fixPockets(terrain, trail, fields, winding, teamBases, N);
  if (!addMines(rng, terrain, riverDist, [teamBases[0], teamBases[2]], sites, mines, N, teamBases)) return null;
  if (N > 96) addHiddenPaths(rng, terrain, riverDist, open, [teamBases[0], teamBases[2]], teamBases, N);

  for (const s of sites) if (s.real) for (const i of s.tiles) terrain[i] = T.BRIDGE;
  return { terrain, playerBase: b0, enemyBase: b2, teamBases, sites, mines };
}

/** Kotikaivos, joka pysyy varmasti kartan sisällä ja kuivalla maalla. */
function homeMineSafe(rng: Rng, terrain: Uint8Array, base: Vec, ux: number, uy: number, N: number): Vec | null {
  const spots: Vec[] = [];
  const bx = Math.floor(base.x), by = Math.floor(base.y);
  for (let y = Math.max(2, by - 8); y <= Math.min(N - 4, by + 7); y++) {
    for (let x = Math.max(2, bx - 8); x <= Math.min(N - 4, bx + 7); x++) {
      const dx = x + 1 - base.x, dy = y + 1 - base.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < HOME_MINE[0] || d > HOME_MINE[1] || (dx * ux + dy * uy) / d >= 0.25) continue;
      let dry = true;
      for (let oy = -1; oy <= 2 && dry; oy++) for (let ox = -1; ox <= 2 && dry; ox++) {
        if (!inMap(x + ox, y + oy, N) || terrain[idx(x + ox, y + oy, N)] !== T.GRASS) dry = false;
      }
      if (dry) spots.push({ x, y });
    }
  }
  return spots.length > 0 ? rng.pick(spots) : null;
}

// ---- Kaivokset ja aloituspaikan metsä ----

const putMine = (terrain: Uint8Array, m: Vec, N: number): void => {
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) terrain[idx(m.x + dx, m.y + dy, N)] = T.MINE;
};

/** Kaivos aukean sisällä sivulla tai takana, ei matkalla silloille. (ux, uy) osoittaa vihollisen suuntaan. */
function homeMine(rng: Rng, base: Vec, ux: number, uy: number, N: number): Vec {
  const spots: Vec[] = [];
  const bx = Math.floor(base.x), by = Math.floor(base.y);
  for (let y = by - 8; y <= by + 7; y++) for (let x = bx - 8; x <= bx + 7; x++) {
    if (!inMap(x, y, N) || !inMap(x + 1, y + 1, N)) continue;
    const dx = x + 1 - base.x, dy = y + 1 - base.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d >= HOME_MINE[0] && d <= HOME_MINE[1] && (dx * ux + dy * uy) / d < 0.2) spots.push({ x, y });
  }
  return rng.pick(spots);
}

/** Istuttaa metsää aukean reunaan, jos sitä ei muuten ole lähellä aloituspaikkaa. */
function addHomeWoods(rng: Rng, terrain: Uint8Array, base: Vec, ux: number, uy: number, N: number): void {
  const near: number[] = [];
  const r = Math.ceil(WOOD_REACH + 1);
  const y0 = Math.max(0, Math.floor(base.y - r)), y1 = Math.min(N - 1, Math.ceil(base.y + r));
  const x0 = Math.max(0, Math.floor(base.x - r)), x1 = Math.min(N - 1, Math.ceil(base.x + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = dist(x + 0.5, y + 0.5, base.x, base.y);
    if (d > BASE_CLEAR + 0.3 && d <= WOOD_REACH) near.push(idx(x, y, N));
  }
  const behind = near.filter((i) => {
    const p = centre(i, N);
    return terrain[i] !== T.WATER && (p.x - base.x) * ux + (p.y - base.y) * uy < 2;
  });
  if (behind.length === 0) return;
  for (let tries = 0; tries < 12 && near.filter((i) => terrain[i] === T.FOREST).length < 45; tries++) {
    const c = centre(rng.pick(behind), N);
    for (const i of near) {
      const p = centre(i, N);
      if (terrain[i] !== T.WATER && dist(p.x, p.y, c.x, c.y) <= 2.7) terrain[i] = T.FOREST;
    }
  }
}

/** Hajallaan olevat kaivokset. Jokaisen ympärille raivataan aukea, joka yltää valmiiksi saavutettavaan maahan. */
function addMines(rng: Rng, terrain: Uint8Array, riverDist: Float32Array, bases: Vec[], sites: BridgeSite[], mines: Vec[], N: number, avoid: Vec[] = bases): boolean {
  const scale = N / 96, areaScale = (N * N) / (96 * 96);
  const [own, theirs] = bases.map((b) => flood(terrain, groundBy(b, N), (k) => k === T.GRASS, N));
  const want = N >= 240
    ? Math.max(1, rng.int(25, 40) - mines.length)
    : rng.int(Math.max(2, Math.round(3 * areaScale)), Math.max(3, Math.round(5 * areaScale)));
  const maxTries = Math.max(900, Math.round(900 * areaScale));
  const baseAvoid = avoid === bases ? Math.min(18, Math.round(18 * scale)) : Math.min(14, Math.round(14 * scale));
  const ends = sites.flatMap((s) => [s.near, s.far]);
  for (let tries = 0, done = 0; tries < maxTries; tries++) {
    if (done === want) return true;
    const m = { x: rng.int(5, N - 7), y: rng.int(5, N - 7) };
    const cx = m.x + 1, cy = m.y + 1;
    if (riverDist[idx(m.x, m.y, N)] < 6 || ends.some((e) => dist(e.x, e.y, cx, cy) < 9)) continue;
    if (avoid.some((b) => dist(b.x, b.y, cx, cy) < baseAvoid) || mines.some((o) => dist(o.x, o.y, m.x, m.y) < MINE_GAP)) continue;
    const area: number[] = [];
    let mine = 0, foe = 0, bad = false;
    for (let y = m.y - 4; y <= m.y + 5; y++) for (let x = m.x - 4; x <= m.x + 5; x++) {
      const i = idx(x, y, N), d = dist(x + 0.5, y + 0.5, cx, cy);
      if (d > MINE_CLEAR + 1) continue;
      if (terrain[i] === T.WATER || terrain[i] === T.VILLAGE) bad = true;
      if (d > MINE_CLEAR) continue;
      area.push(i);
      if (own[i]) mine++; else if (theirs[i]) foe++;
    }
    if (bad || mine + foe === 0) continue;
    if (done === 0 && mine === 0) continue; // ainakin yhdelle pääsee ilman siltaa
    for (const i of area) { terrain[i] = T.GRASS; (mine > 0 ? own : theirs)[i] = 1; }
    putMine(terrain, m, N);
    mines.push(m);
    done++;
  }
  return false;
}

/** Yksi tai kaksi pientä järveä kauas joesta ja aukeista. */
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
    const maxR = Math.ceil(r * 2.2) + 1;
    const y0 = Math.max(0, Math.floor(c.y - maxR)), y1 = Math.min(N - 1, Math.ceil(c.y + maxR));
    const x0 = Math.max(0, Math.floor(c.x - maxR)), x1 = Math.min(N - 1, Math.ceil(c.x + maxR));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      if (dist(px, py, c.x, c.y) < r * (1 + shape(px, py) * 1.3)) tiles.push(idx(x, y, N));
    }
    if (tiles.length < 9 || tiles.some((i) => open[i])) continue;
    for (const i of tiles) terrain[i] = T.WATER;
    lakes.push(c);
  }
}

/** Vuorijonot ja metsät. Raja-arvot lasketaan osuuksista, joten jokaisella kartalla on niitä sopivasti. */
function addWilds(rng: Rng, terrain: Uint8Array, riverDist: Float32Array, open: Uint8Array, N: number): void {
  const N2 = N * N, featScale = Math.max(1, N / 96), detailScale = Math.sqrt(featScale);
  const warpX = gradientNoise(rng, 18 * featScale), warpY = gradientNoise(rng, 18 * featScale);
  const ridge = gradientNoise(rng, 30 * featScale), region = gradientNoise(rng, 34 * featScale);
  const rough = layered(rng, 8 * detailScale, 2);
  const woods = layered(rng, 19 * featScale, featScale > 1.4 ? 4 : 3);
  const warpAmp = 9 * featScale;
  const height = new Float64Array(N2), wood = new Float64Array(N2);
  const land: number[] = [];
  for (let i = 0; i < N2; i++) {
    const { x, y } = centre(i, N);
    const wx = x + warpX(x, y) * warpAmp, wy = y + warpY(x, y) * warpAmp;
    // Harjanne on siellä, missä kohina ylittää nollan. region katkoo sen erillisiksi jonoiksi.
    height[i] = -Math.abs(ridge(wx, wy)) * 1.5 + region(x, y) * 0.7 + rough(x, y) * 0.13
      - Math.max(0, 5 - riverDist[i]) * 0.12;
    wood[i] = woods(wx, wy);
    if (terrain[i] !== T.WATER) land.push(i);
  }
  const peak = quantile(land.map((i) => height[i]), MOUNTAIN_SHARE);
  // Metsä viihtyy vuorten juurella.
  for (const i of land) wood[i] += Math.max(0, 0.25 - Math.max(0, peak - height[i])) * 1.1;
  const rest = land.filter((i) => height[i] <= peak);
  const tree = quantile(rest.map((i) => wood[i]), FOREST_SHARE);
  for (const i of land) {
    if (!open[i]) terrain[i] = height[i] > peak ? T.MOUNTAIN : wood[i] > tree ? T.FOREST : T.GRASS;
  }
  // Yksittäiset roskaruudut pois.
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
  rng: Rng, terrain: Uint8Array, riverDist: Float32Array, trail: Uint8Array, open: Uint8Array, fields: Float64Array[], N: number,
): void {
  const areaScale = (N * N) / (96 * 96);
  const wantMin = Math.max(1, Math.round(2 * areaScale));
  const wantMax = Math.max(2, Math.round(3 * areaScale));
  const maxTries = Math.max(400, Math.round(400 * areaScale));
  const placed: Vec[] = [];
  for (const field of fields) {
    const want = rng.int(wantMin, wantMax);
    for (let tries = 0, done = 0; tries < maxTries && done < want; tries++) {
      const cx = rng.int(5, N - 6), cy = rng.int(5, N - 6);
      const c = { x: cx + 0.5, y: cy + 0.5 };
      const i = idx(cx, cy, N);
      if (terrain[i] !== T.GRASS || open[i] || trail[i] || field[i] === Infinity || riverDist[i] < 4) continue;
      if (placed.some((p) => dist(p.x, p.y, c.x, c.y) < 15)) continue;
      // Kylä polun varteen, mutta ei vuoren, veden eikä aukean päälle.
      const area: number[] = [];
      let byTrail = false, bad = false;
      for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
        const d = dist(x, y, cx, cy), j = idx(x, y, N);
        if (d > 4.3) continue;
        if (trail[j]) byTrail = true;
        if (d > 3.3) continue;
        if (terrain[j] === T.MOUNTAIN || terrain[j] === T.WATER || open[j]) bad = true;
        area.push(j);
      }
      if (bad || !byTrail) continue;
      const houses: number[] = [];
      const count = rng.int(3, 5);
      for (let k = 0; k < 60 && houses.length < count; k++) {
        const j = rng.pick(area);
        const x = j % N, y = Math.floor(j / N);
        if (trail[j] || dist(x, y, cx, cy) > 2.9) continue;
        // Talojen väliin jää aina vähintään yksi ruutu.
        if (houses.every((h) => Math.max(Math.abs((h % N) - x), Math.abs(Math.floor(h / N) - y)) >= 2)) houses.push(j);
      }
      if (houses.length < 3) continue;
      for (const j of area) terrain[j] = T.GRASS;
      for (const j of houses) terrain[j] = T.VILLAGE;
      placed.push(c);
      done++;
    }
  }
}

/** Umpinaiset aukeat: pienet täytetään, suurille raivataan polku. */
function fixPockets(
  terrain: Uint8Array, trail: Uint8Array, fields: Float64Array[], winding: Noise, bases: Vec[], N: number,
): void {
  const reached = bases.map((b) => flood(terrain, groundBy(b, N), (k) => k === T.GRASS, N));
  // Pienet ensin, jotta täyttö ei tuki raivattua polkua.
  const parts = components(terrain, (k) => k === T.GRASS, N).sort((a, b) => a.length - b.length);
  for (const part of parts) {
    if (reached.some((r) => r[part[0]])) continue;
    const field = fields.find((f) => f[part[0]] !== Infinity);
    if (part.length > 30 && field) {
      carve(terrain, trail, field, part[0], winding, N);
      continue;
    }
    // Täytteeksi naapureista yleisin, jotta kohta sulautuu ympäristöönsä.
    let forest = 0, mountain = 0;
    for (const i of part) eachNeighbour(i, (j) => {
      if (terrain[j] === T.FOREST) forest++;
      else if (terrain[j] === T.MOUNTAIN) mountain++;
    }, N);
    for (const i of part) terrain[i] = mountain > forest ? T.MOUNTAIN : T.FOREST;
  }
}

/**
 * Kapeat, yhden ruudun levyiset polut suurten metsien ja vuorijonojen läpi.
 * Yhdistävät saman puolen saavutettavia alueita, jotta ne tarjoavat oikoteitä eivätkä tee umpiperiä.
 */
function addHiddenPaths(
  rng: Rng, terrain: Uint8Array, riverDist: Float32Array, open: Uint8Array,
  sideBases: Vec[], allBases: Vec[], N: number,
): void {
  const scale = N / 96, featScale = Math.max(1, scale);
  const sides = sideBases.map((b) => flood(terrain, groundBy(b, N), (k) => k === T.GRASS, N));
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
          // Suositaan sisällä kulkevaa, hieman mutkittelevaa reittiä, joka ei lipu reunan vieressä.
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

// ---- Yhtenäisyys ----
// Vinottain ei saa oikaista kulmasta, joten neljän suunnan täyttö löytää täsmälleen samat ruudut kuin kulkija.

function eachNeighbour(i: number, visit: (j: number) => void, N: number): void {
  const N2 = N * N, x = i % N;
  if (x > 0) visit(i - 1);
  if (x < N - 1) visit(i + 1);
  if (i >= N) visit(i - N);
  if (i < N2 - N) visit(i + N);
}

function flood(terrain: Uint8Array, from: number, ok: (kind: number) => boolean, N: number): Uint8Array {
  const N2 = N * N, seen = new Uint8Array(N2);
  if (!ok(terrain[from])) return seen;
  const queue = new Int32Array(N2);
  let head = 0, tail = 0;
  queue[tail++] = from;
  seen[from] = 1;
  while (head < tail) {
    eachNeighbour(queue[head++], (j) => { if (!seen[j] && ok(terrain[j])) { seen[j] = 1; queue[tail++] = j; } }, N);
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
const groundBy = (base: Vec, N: number): number => idx(Math.floor(base.x), Math.floor(base.y) + 2, N);

function countReachableWoods(terrain: Uint8Array, reached: Uint8Array, base: Vec, N: number): number {
  let trees = 0;
  const r = Math.ceil(WOOD_REACH + 1);
  const y0 = Math.max(0, Math.floor(base.y - r)), y1 = Math.min(N - 1, Math.ceil(base.y + r));
  const x0 = Math.max(0, Math.floor(base.x - r)), x1 = Math.min(N - 1, Math.ceil(base.x + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = idx(x, y, N);
    if (terrain[i] !== T.FOREST || dist(x + 0.5, y + 0.5, base.x, base.y) > WOOD_REACH) continue;
    let edge = false;
    eachNeighbour(i, (j) => { if (reached[j]) edge = true; }, N);
    if (edge) trees++;
  }
  return trees;
}

function isValid(map: GameMap, N: number): boolean {
  const { terrain, sites } = map;
  const a = groundBy(map.playerBase, N), b = groundBy(map.enemyBase, N);
  const ground = (k: number): boolean => k === T.GRASS;
  const mine = flood(terrain, a, ground, N), theirs = flood(terrain, b, ground, N);
  if (!mine[a] || !theirs[b] || mine[b]) return false;
  if (terrain.some((k, i) => ground(k) && !mine[i] && !theirs[i])) return false; // umpiperä
  // Puuta pitää saada läheltä: metsäruutuja, joiden viereen pääsee.
  if (countReachableWoods(terrain, mine, map.playerBase, N) < 10) return false;
  const only = terrain.slice();
  for (const s of sites) {
    if (!mine[tileOf(s.near, N)] || !theirs[tileOf(s.far, N)]) return false;
    if (s.tiles.length < 9 || s.tiles.length > 30) return false;
    // Jokaisen oikean sillan pitää yksinkin riittää, ja valesillan pitäisi riittää, jos se olisi totta.
    for (const o of sites) for (const i of o.tiles) only[i] = o === s ? T.BRIDGE : T.WATER;
    if (!flood(only, a, passable, N)[b]) return false;
  }
  return true;
}

function isValidTeams(map: GameMap, N: number): boolean {
  const { terrain, sites, teamBases } = map;
  if (!teamBases) return false;
  const [b0, b1, b2, b3] = teamBases;
  const g0 = tileOf(b0, N), g1 = tileOf(b1, N), g2 = tileOf(b2, N), g3 = tileOf(b3, N);
  const ground = (k: number): boolean => k === T.GRASS;
  const mine = flood(terrain, g0, ground, N), theirs = flood(terrain, g2, ground, N);
  if (!mine[g0] || !mine[g1] || !theirs[g2] || !theirs[g3] || mine[g2]) return false;
  if (terrain.some((k, i) => ground(k) && !mine[i] && !theirs[i])) return false;
  for (let p = 0; p < 4; p++) {
    if (countReachableWoods(terrain, p < 2 ? mine : theirs, teamBases[p], N) < 10) return false;
  }
  const only = terrain.slice();
  for (const s of sites) {
    if (!mine[tileOf(s.near, N)] || !theirs[tileOf(s.far, N)]) return false;
    if (s.tiles.length < 9 || s.tiles.length > 30) return false;
    for (const o of sites) for (const i of o.tiles) only[i] = o === s ? T.BRIDGE : T.WATER;
    if (!flood(only, g0, passable, N)[g2]) return false;
  }
  return true;
}
