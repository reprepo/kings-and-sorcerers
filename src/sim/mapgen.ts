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

function build(rng: Rng, N: number): GameMap | null {
  const N2 = N * N, MID = N / 2, scale = N / 96;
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
  const bendWide = gradientNoise(rng, 30);
  const bendFine = gradientNoise(rng, 12);
  const widthNoise = gradientNoise(rng, 11);
  const bendAmp = 25 * scale;
  const bend = (t: number): number => bendWide(t + 200.5, 7.3) * bendAmp + bendFine(t + 200.5, 3.7) * 5;
  // Siltapaikka suoralle osuudelle, mieluiten niin että silta on ruudukon suuntainen.
  const slopeAt = (t: number): number => (bend(t + 2) - bend(t - 2)) / 4;
  const siteJitter = 7 * scale;
  const siteT = [-30 * scale, 0, 30 * scale].map((middle) => {
    let best = middle, bestScore = Infinity;
    for (let k = 0; k < 10; k++) {
      const t = middle + rng.range(-siteJitter, siteJitter);
      const m = slopeAt(t);
      const turn = Math.abs(slopeAt(t + 3) - m) + Math.abs(slopeAt(t - 3) - m);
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
  const STEP = 0.5, REACH = 24;
  const halfCurve = Math.max(200, Math.ceil((MID * Math.SQRT2) / STEP) + REACH + 4);
  const curveLen = halfCurve * 2;
  const curve = Float64Array.from({ length: curveLen }, (_, i) => bend((i - halfCurve) * STEP));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x + 0.5 - MID, dy = y + 0.5 - MID;
    const t = dx * vx + dy * vy, s = dx * ux + dy * uy;
    const k0 = Math.round(t / STEP) + halfCurve;
    let best = Infinity, bestK = k0;
    for (let k = Math.max(0, k0 - REACH); k <= Math.min(curveLen - 1, k0 + REACH); k++) {
      const dt = (k - halfCurve) * STEP - t, ds = curve[k] - s;
      const d = dt * dt + ds * ds;
      if (d < best) { best = d; bestK = k; }
    }
    const i = idx(x, y, N);
    riverDist[i] = Math.sqrt(best) - halfWidth((bestK - halfCurve) * STEP);
    if (riverDist[i] < 0) terrain[i] = T.WATER;
  }

  // Siltojen paikat. Kaikki kolme tehdään samalla tavalla, jotta valepaikkaa ei erota.
  const fake = rng.int(0, 2);
  const sites: BridgeSite[] = [];
  for (let k = 0; k < 3; k++) {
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
    for (let i = 0; i < N2; i++) {
      if (terrain[i] !== T.WATER) continue;
      const p = centre(i, N);
      const along = (p.x - cx) * nx + (p.y - cy) * ny, side = (p.x - cx) * qx + (p.y - cy) * qy;
      if (Math.abs(along) <= reach + 0.5 && side >= -1.5 && side < 1.5) tiles.push(i);
    }
    for (const e of [near, far]) {
      if (e.x < 4 || e.y < 4 || e.x > N - 4 || e.y > N - 4 || terrain[tileOf(e, N)] === T.WATER) return null;
    }
    sites.push({ t, tiles, near, far, real: k !== fake });
  }

  // Linnojen ja siltojen ympäristö pidetään aukeana. Reuna aaltoilee, mutta vain ulospäin.
  const ragged = gradientNoise(rng, 5);
  const open = new Uint8Array(N2);
  for (let i = 0; i < N2; i++) {
    const p = centre(i, N);
    const extra = Math.max(0, 1 + ragged(p.x, p.y) * 4);
    const ends = sites.flatMap((s) => [s.near, s.far]);
    if ([playerBase, enemyBase].some((b) => dist(p.x, p.y, b.x, b.y) <= BASE_CLEAR + extra)
      || ends.some((e) => dist(p.x, p.y, e.x, e.y) <= SITE_CLEAR + extra * 0.7)) open[i] = 1;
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
  const fields: Float64Array[] = [];
  for (const [base, key] of [[playerBase, 'near'], [enemyBase, 'far']] as const) {
    const field = costField(tileOf(base, N), cost, N);
    const middle = costField(tileOf(sites[1][key], N), cost, N);
    fields.push(field);
    for (const s of sites) carve(terrain, trail, field, tileOf(s[key], N), winding, N);
    for (const s of [sites[0], sites[2]]) {
      if (rng.next() < 0.7) carve(terrain, trail, middle, tileOf(s[key], N), winding, N);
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

  for (const s of sites) if (s.real) for (const i of s.tiles) terrain[i] = T.BRIDGE;
  return { terrain, playerBase, enemyBase, sites, mines };
}

/** Neljän pelaajan kartta (2 vs. 2): kaksi liittolaista kummallakin puolella jokea ~30 ruudun päässä toisistaan. */
function buildTeams(rng: Rng, N: number): GameMap | null {
  const N2 = N * N, MID = N / 2, scale = N / 96;
  const terrain = new Uint8Array(N2);
  const ux = rng.next() < 0.5 ? R2 : -R2;
  const uy = rng.next() < 0.5 ? R2 : -R2;
  const vx = -uy, vy = ux;
  const bendWide = gradientNoise(rng, 30);
  const bendFine = gradientNoise(rng, 12);
  const widthNoise = gradientNoise(rng, 11);
  const bendAmp = 18 * scale;
  const bend = (t: number): number => bendWide(t + 200.5, 7.3) * bendAmp + bendFine(t + 200.5, 3.7) * 4;
  const slopeAt = (t: number): number => (bend(t + 2) - bend(t - 2)) / 4;
  const siteJitter = 7 * scale;
  const siteT = [-30 * scale, 0, 30 * scale].map((middle) => {
    let best = middle, bestScore = Infinity;
    for (let k = 0; k < 10; k++) {
      const t = middle + rng.range(-siteJitter, siteJitter);
      const m = slopeAt(t);
      const turn = Math.abs(slopeAt(t + 3) - m) + Math.abs(slopeAt(t - 3) - m);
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
  const STEP = 0.5, REACH = 24;
  const halfCurve = Math.max(200, Math.ceil((MID * Math.SQRT2) / STEP) + REACH + 4);
  const curveLen = halfCurve * 2;
  const curve = Float64Array.from({ length: curveLen }, (_, i) => bend((i - halfCurve) * STEP));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x + 0.5 - MID, dy = y + 0.5 - MID;
    const t = dx * vx + dy * vy, s = dx * ux + dy * uy;
    const k0 = Math.round(t / STEP) + halfCurve;
    let best = Infinity, bestK = k0;
    for (let k = Math.max(0, k0 - REACH); k <= Math.min(curveLen - 1, k0 + REACH); k++) {
      const dt = (k - halfCurve) * STEP - t, ds = curve[k] - s;
      const d = dt * dt + ds * ds;
      if (d < best) { best = d; bestK = k; }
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

  const fake = rng.int(0, 2);
  const sites: BridgeSite[] = [];
  for (let k = 0; k < 3; k++) {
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
    for (let i = 0; i < N2; i++) {
      if (terrain[i] !== T.WATER) continue;
      const p = centre(i, N);
      const along = (p.x - cx) * nx + (p.y - cy) * ny, side = (p.x - cx) * qx + (p.y - cy) * qy;
      if (Math.abs(along) <= reach + 0.5 && side >= -1.5 && side < 1.5) tiles.push(i);
    }
    for (const e of [near, far]) {
      if (e.x < 4 || e.y < 4 || e.x > N - 4 || e.y > N - 4 || terrain[tileOf(e, N)] === T.WATER) return null;
    }
    sites.push({ t, tiles, near, far, real: k !== fake });
  }

  const ragged = gradientNoise(rng, 5);
  const open = new Uint8Array(N2);
  const ends = sites.flatMap((s) => [s.near, s.far]);
  for (let i = 0; i < N2; i++) {
    const p = centre(i, N);
    const extra = Math.max(0, 1 + ragged(p.x, p.y) * 3.5);
    if (teamBases.some((b) => dist(p.x, p.y, b.x, b.y) <= (BASE_CLEAR - 1) + extra)
      || ends.some((e) => dist(p.x, p.y, e.x, e.y) <= SITE_CLEAR + extra * 0.7)) open[i] = 1;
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
  const N2 = N * N;
  const near: number[] = [];
  for (let i = 0; i < N2; i++) {
    const p = centre(i, N), d = dist(p.x, p.y, base.x, base.y);
    if (d > BASE_CLEAR + 0.3 && d <= WOOD_REACH) near.push(i);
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
  const want = rng.int(Math.max(2, Math.round(3 * areaScale)), Math.max(3, Math.round(5 * areaScale)));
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
    for (let i = 0; i < N2; i++) {
      const p = centre(i, N);
      if (dist(p.x, p.y, c.x, c.y) < r * (1 + shape(p.x, p.y) * 1.3)) tiles.push(i);
    }
    if (tiles.length < 9 || tiles.some((i) => open[i])) continue;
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

// ---- Polut ----

/** Halvimman reitin hinta kohteesta jokaiseen ruutuun (Dijkstra). */
function costField(from: number, cost: (i: number) => number, N: number): Float64Array {
  const N2 = N * N;
  const price = Float64Array.from({ length: N2 }, (_, i) => cost(i));
  const field = new Float64Array(N2).fill(Infinity);
  const heap: { i: number; d: number }[] = [];
  const push = (i: number, d: number): void => {
    let k = heap.length;
    heap.push({ i, d });
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p].d <= d) break;
      heap[k] = heap[p]; k = p;
    }
    heap[k] = { i, d };
  };
  const pop = (): { i: number; d: number } => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length > 0) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1].d < heap[c].d) c++;
        if (heap[c].d >= last.d) break;
        heap[k] = heap[c]; k = c;
      }
      heap[k] = last;
    }
    return top;
  };
  field[from] = 0;
  push(from, 0);
  while (heap.length > 0) {
    const { i, d } = pop();
    if (d > field[i]) continue;
    eachStep(i, price, (j, len) => {
      const nd = d + price[j] * len;
      if (nd < field[j]) { field[j] = nd; push(j, nd); }
    }, N);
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
  const seen = new Uint8Array(N * N);
  if (!ok(terrain[from])) return seen;
  const queue = [from];
  seen[from] = 1;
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
const groundBy = (base: Vec, N: number): number => idx(Math.floor(base.x), Math.floor(base.y) + 2, N);

function isValid(map: GameMap, N: number): boolean {
  const { terrain, sites } = map;
  const a = groundBy(map.playerBase, N), b = groundBy(map.enemyBase, N);
  const ground = (k: number): boolean => k === T.GRASS;
  const mine = flood(terrain, a, ground, N), theirs = flood(terrain, b, ground, N);
  if (!mine[a] || !theirs[b] || mine[b]) return false;
  if (terrain.some((k, i) => ground(k) && !mine[i] && !theirs[i])) return false; // umpiperä
  // Puuta pitää saada läheltä: metsäruutuja, joiden viereen pääsee.
  let trees = 0;
  terrain.forEach((k, i) => {
    const p = centre(i, N);
    if (k !== T.FOREST || dist(p.x, p.y, map.playerBase.x, map.playerBase.y) > WOOD_REACH) return;
    let edge = false;
    eachNeighbour(i, (j) => { if (mine[j]) edge = true; }, N);
    if (edge) trees++;
  });
  if (trees < 10) return false;
  for (const s of sites) {
    if (!mine[tileOf(s.near, N)] || !theirs[tileOf(s.far, N)]) return false;
    if (s.tiles.length < 9 || s.tiles.length > 30) return false;
    // Jokaisen oikean sillan pitää yksinkin riittää, ja valesillan pitäisi riittää, jos se olisi totta.
    const only = terrain.slice();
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
    const base = teamBases[p], side = p < 2 ? mine : theirs;
    let trees = 0;
    terrain.forEach((k, i) => {
      const c = centre(i, N);
      if (k !== T.FOREST || dist(c.x, c.y, base.x, base.y) > WOOD_REACH) return;
      let edge = false;
      eachNeighbour(i, (j) => { if (side[j]) edge = true; }, N);
      if (edge) trees++;
    });
    if (trees < 10) return false;
  }
  for (const s of sites) {
    if (!mine[tileOf(s.near, N)] || !theirs[tileOf(s.far, N)]) return false;
    if (s.tiles.length < 9 || s.tiles.length > 30) return false;
    const only = terrain.slice();
    for (const o of sites) for (const i of o.tiles) only[i] = o === s ? T.BRIDGE : T.WATER;
    if (!flood(only, g0, passable, N)[g2]) return false;
  }
  return true;
}
