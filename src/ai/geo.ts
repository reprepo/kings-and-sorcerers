// Etäisyydet ja tekoälyn oma reittihaku siitä kartasta, jonka se uskoo todeksi.
import { ICE_PATH_COST } from '../sim/data';
import { MAP_SIZE, T, TPS, mapSizeOf, passable, type Vec } from '../sim/types';

export const SECOND = TPS, MINUTE = 60 * TPS;

export const gap = (a: Vec, b: Vec): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
export const tileAt = (p: Vec, size = MAP_SIZE): number => clamp(Math.floor(p.y), 0, size - 1) * size + clamp(Math.floor(p.x), 0, size - 1);
export const pointOf = (tile: number, size = MAP_SIZE): Vec => ({ x: (tile % size) + 0.5, y: Math.floor(tile / size) + 0.5 });
export const clampPoint = (p: Vec, size = MAP_SIZE, margin = 1.5): Vec => ({ x: Math.max(margin, Math.min(size - margin, p.x)), y: Math.max(margin, Math.min(size - margin, p.y)) });
export const centreOf = (b: { x: number; y: number; size: number }): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Piste matkalla a:sta b:hen, away ruudun päässä a:sta. */
export function toward(a: Vec, b: Vec, away: number): Vec {
  const d = gap(a, b) || 1;
  return { x: a.x + ((b.x - a.x) / d) * away, y: a.y + ((b.y - a.y) / d) * away };
}
export function middle(ps: readonly Vec[]): Vec {
  let x = 0, y = 0;
  for (const p of ps) { x += p.x; y += p.y; }
  return { x: x / Math.max(1, ps.length), y: y / Math.max(1, ps.length) };
}
/** Pienin arvo, tai undefined tyhjästä listasta. */
export function least<X>(xs: Iterable<X>, cost: (x: X) => number): X | undefined {
  let best: X | undefined, bestCost = Infinity;
  for (const x of xs) { const c = cost(x); if (c < bestCost) { best = x; bestCost = c; } }
  return best;
}
export const sum = <X>(xs: readonly X[], of: (x: X) => number): number => xs.reduce((s, x) => s + of(x), 0);

export const walkable = (t: number): boolean => passable(t) || t === T.GATE || t === T.UNKNOWN;

// ---- Etäisyyskenttä ----
// Kokonaislukuhinnat ja litteä keko ilman pikkuolioita: koko kartta käydään läpi nopeasti ja tasaisesti.
export interface Field { cost: Int32Array; from: Int32Array; start: number; size: number }
const STRAIGHT = 10, SLANT = 14, DARK = 4; // tuntematon ruutu on hieman kalliimpi
const FAR = 0x3fffffff;
export const fieldLimit = FAR;

// Keko varataan kerran ja käytetään uudestaan: roskienkeruu ei aiheuta piikkejä.
let heapT = new Int32Array(MAP_SIZE * MAP_SIZE * 2), heapC = new Int32Array(MAP_SIZE * MAP_SIZE * 2);

/** extra = ruutujen lisähinnat (vaara ja epäluotettavat alueet), tai null. */
export function explore(land: Uint8Array, at: Vec, extra: Uint8Array | null): Field {
  const N = mapSizeOf(land), N2 = N * N;
  const cost = new Int32Array(N2).fill(FAR), from = new Int32Array(N2).fill(-1), start = openNear(land, at);
  cost[start] = 0;
  let size = 1;
  heapT[0] = start; heapC[0] = 0;
  const push = (t: number, c: number): void => {
    if (size >= heapT.length) {
      const nt = new Int32Array(heapT.length * 2), nc = new Int32Array(heapC.length * 2);
      nt.set(heapT); nc.set(heapC); heapT = nt; heapC = nc;
    }
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapC[p] < c || (heapC[p] === c && heapT[p] <= t)) break;
      heapT[i] = heapT[p]; heapC[i] = heapC[p];
      i = p;
    }
    heapT[i] = t; heapC[i] = c;
  };
  while (size > 0) {
    const t = heapT[0], c = heapC[0];
    size--;
    if (size > 0) {
      const lt = heapT[size], lc = heapC[size];
      let i = 0;
      for (;;) {
        let l = (i << 1) + 1;
        if (l >= size) break;
        const r = l + 1;
        if (r < size && (heapC[r] < heapC[l] || (heapC[r] === heapC[l] && heapT[r] < heapT[l]))) l = r;
        if (lc < heapC[l] || (lc === heapC[l] && lt <= heapT[l])) break;
        heapT[i] = heapT[l]; heapC[i] = heapC[l];
        i = l;
      }
      heapT[i] = lt; heapC[i] = lc;
    }
    if (cost[t] !== c) continue;
    const x = t % N, y = (t - x) / N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = ny * N + nx;
      if (!walkable(land[n]) || (dx !== 0 && dy !== 0 && (!walkable(land[y * N + nx]) || !walkable(land[ny * N + x])))) continue;
      const step = dx !== 0 && dy !== 0 ? SLANT : STRAIGHT;
      const move = land[n] === T.ICE ? step * ICE_PATH_COST : step;
      const next = c + move + (land[n] === T.UNKNOWN ? DARK : 0) + (extra ? extra[n] : 0);
      if (next >= cost[n]) continue;
      cost[n] = next; from[n] = t;
      push(n, next);
    }
  }
  return { cost, from, start, size: N };
}

/** Lähin ruutu, jossa voi seistä. */
export function openNear(land: Uint8Array, at: Vec): number {
  const N = mapSizeOf(land);
  const t = tileAt(at, N), x = t % N, y = (t - x) / N;
  for (let r = 0; r < 20; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : Math.max(1, 2 * r)) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < N && ny < N && walkable(land[ny * N + nx])) return ny * N + nx;
  }
  return t;
}
export const reaches = (f: Field, at: Vec): boolean => f.cost[tileAt(at, f.size)] < FAR;
/** Matka ruutuina, tai Infinity. */
export const distanceTo = (f: Field, at: Vec): number => { const c = f.cost[tileAt(at, f.size)]; return c < FAR ? c / STRAIGHT : Infinity; };

/** Reitin ruudut lähdöstä maaliin. Tyhjä, jos perille ei pääse. */
export function trace(f: Field, to: number): number[] {
  if (f.cost[to] >= FAR) return [];
  const path: number[] = [];
  for (let t = to; t !== -1; t = f.from[t]) path.push(t);
  return path.reverse();
}
