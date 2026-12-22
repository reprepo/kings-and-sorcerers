// Etäisyydet ja tekoälyn oma reittihaku siitä kartasta, jonka se uskoo todeksi.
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

// Hinnat ovat pieniä kokonaislukuja, joten jonona on rengas ämpäreitä: yksi ämpäri hintaa kohti. Ämpärin ruudut käydään
// numerojärjestyksessä, joten yhtä hyvistä reiteistä valitaan aina sama. Muisti varataan kerran ja käytetään uudestaan.
const RING = 512, MAX_STEP = SLANT + DARK + 255; // kalleinkin askel mahtuu renkaaseen
if (MAX_STEP >= RING) throw new Error('Etäisyyskentän rengas on liian pieni.');
const heads = new Int32Array(RING);
let entryTile = new Int32Array(MAP_SIZE * MAP_SIZE * 2), entryNext = new Int32Array(MAP_SIZE * MAP_SIZE * 2), batch = new Int32Array(1024);
let open = new Uint8Array(0);

let used = 0, waiting = 0; // jonon käytetyt paikat ja jonossa olevat haun aikana

/** extra = ruutujen lisähinnat (vaara ja epäluotettavat alueet), tai null. */
export function explore(land: Uint8Array, at: Vec, extra: Uint8Array | null): Field {
  const N = mapSizeOf(land), N2 = N * N;
  const cost = new Int32Array(N2).fill(FAR), from = new Int32Array(N2).fill(-1), start = openNear(land, at);
  if (open.length < N2) open = new Uint8Array(N2);
  const free = open;
  for (let i = 0; i < N2; i++) free[i] = walkable(land[i]!) ? 1 : 0;
  heads.fill(-1);
  cost[start] = 0;
  entryTile[0] = start; entryNext[0] = -1; heads[0] = 0;
  used = 1; waiting = 1;
  // Silmukoiden rungot ovat omissa funktioissaan: explore kutsutaan harvoin, joten V8 optimoi sen vain kesken silmukan (OSR),
  // ja sisäsilmukasta poistuminen purki optimoinnin joka kerta. Pienet funktiot optimoituvat kokonaan, ja haku on moninkertaisesti nopeampi.
  for (let c = 0; waiting > 0; c++) {
    const count = takeBucket(c, cost);
    for (let k = 0; k < count; k++) relax(land, extra, free, cost, from, N, batch[k]!, c);
  }
  return { cost, from, start, size: N };
}

/** Hinnan c ämpärin ajantasaiset ruudut batchiin numerojärjestyksessä. Palauttaa määrän. */
function takeBucket(c: number, cost: Int32Array): number {
  const slot = c & (RING - 1);
  let e = heads[slot]!;
  if (e < 0) return 0;
  heads[slot] = -1;
  let count = 0;
  for (; e >= 0; e = entryNext[e]!) {
    waiting--;
    const t = entryTile[e]!;
    if (cost[t] !== c) continue; // ruutuun löytyi jo halvempi reitti
    if (count >= batch.length) { const more = new Int32Array(batch.length * 2); more.set(batch); batch = more; }
    let i = count++;
    if (count <= 24) { for (; i > 0 && batch[i - 1]! > t; i--) batch[i] = batch[i - 1]!; }
    batch[i] = t;
  }
  if (count > 24) batch.subarray(0, count).sort();
  return count;
}

/** Ruudun t naapurit halvemmalla jonoon. */
function relax(land: Uint8Array, extra: Uint8Array | null, free: Uint8Array, cost: Int32Array, from: Int32Array, N: number, t: number, c: number): void {
  const x = t % N, y = (t - x) / N;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= N) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, n = ny * N + nx;
      if (nx < 0 || nx >= N || free[n] === 0 || n === t) continue;
      const slant = dx !== 0 && dy !== 0;
      if (slant && (free[y * N + nx] === 0 || free[ny * N + x] === 0)) continue;
      const next = c + (slant ? SLANT : STRAIGHT) + (land[n] === T.UNKNOWN ? DARK : 0) + (extra ? extra[n]! : 0);
      if (next >= cost[n]!) continue;
      cost[n] = next; from[n] = t;
      if (used >= entryTile.length) {
        const nt = new Int32Array(used * 2), nn = new Int32Array(used * 2);
        nt.set(entryTile); nn.set(entryNext); entryTile = nt; entryNext = nn;
      }
      const s = next & (RING - 1);
      entryTile[used] = n; entryNext[used] = heads[s]!; heads[s] = used++;
      waiting++;
    }
  }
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
/** Lähin ruutu enintään r ruudun päässä, johon kentän lähdöstä pääsee, tai -1. Kohteen viereinen avoin ruutu voi olla suljettu tasku
 *  (esimerkiksi metsän ja rakennuksen välissä), vaikka kohteen toiselle puolelle pääsee. */
export function reachNear(f: Field, at: Vec, r: number): number {
  const N = f.size, cx = Math.floor(at.x), cy = Math.floor(at.y);
  let best = -1, bestD = r * r + 1e-9;
  for (let y = Math.max(0, cy - r); y <= Math.min(N - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(N - 1, cx + r); x++) {
    const d = (x + 0.5 - at.x) * (x + 0.5 - at.x) + (y + 0.5 - at.y) * (y + 0.5 - at.y);
    if (d < bestD && f.cost[y * N + x]! < FAR) { best = y * N + x; bestD = d; }
  }
  return best;
}
/** Matka ruutuina, tai Infinity. */
export const distanceTo = (f: Field, at: Vec): number => { const c = f.cost[tileAt(at, f.size)]; return c < FAR ? c / STRAIGHT : Infinity; };

/** Reitin ruudut lähdöstä maaliin. Tyhjä, jos perille ei pääse. */
export function trace(f: Field, to: number): number[] {
  if (f.cost[to] >= FAR) return [];
  const path: number[] = [];
  for (let t = to; t !== -1; t = f.from[t]) path.push(t);
  return path.reverse();
}
