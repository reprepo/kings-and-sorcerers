import { MAP_SIZE, T, inMap, passable, type Vec } from './types';

const N = MAP_SIZE;
const N2 = N * N;
const UNKNOWN_COST = 1.25;
const BODY = 0.3; // puolikas joukon leveydestä

/** Voiko joukko uskoa pääsevänsä ruutuun: kuljettava tai tuntematon. */
export function walkable(nav: Uint8Array, x: number, y: number): boolean {
  return inMap(x, y) && open(nav[y * N + x]);
}
const open = (t: number): boolean => passable(t) || t === T.UNKNOWN;

const clampTile = (v: number): number => Math.max(0, Math.min(N - 1, Math.floor(v)));

// ---- A* ----
// Työtaulukot ovat yhteisiä kaikille hauille. mark kertoo, onko ruudun tieto tältä hakukerralta.
const g = new Float64Array(N2);
const f = new Float64Array(N2);
const parent = new Int32Array(N2);
const mark = new Uint32Array(N2);
const heapPos = new Int32Array(N2); // paikka keossa, -1 = käsitelty
const heap = new Int32Array(N2);
let heapSize = 0;
let round = 0;

function siftUp(k: number, node: number): void {
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (f[heap[p]] <= f[node]) break;
    heap[k] = heap[p];
    heapPos[heap[k]] = k;
    k = p;
  }
  heap[k] = node;
  heapPos[node] = k;
}

function popMin(): number {
  const top = heap[0];
  heapPos[top] = -1;
  const node = heap[--heapSize];
  if (heapSize > 0) {
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= heapSize) break;
      if (c + 1 < heapSize && f[heap[c + 1]] < f[heap[c]]) c++;
      if (f[heap[c]] >= f[node]) break;
      heap[k] = heap[c];
      heapPos[heap[k]] = k;
      k = c;
    }
    heap[k] = node;
    heapPos[node] = k;
  }
  return top;
}

/** Lähin kuljettava ruutu. Tasatilanteessa lähtöpistettä (sx, sy) lähempi. -1, jos ei ole yhtään. */
function nearestWalkable(nav: Uint8Array, x: number, y: number, sx: number, sy: number): number {
  let best = -1, bestD = Infinity, bestS = Infinity;
  for (let r = 0; r < N && r * r <= bestD; r++) {
    for (let ty = Math.max(0, y - r); ty <= Math.min(N - 1, y + r); ty++) {
      const step = Math.abs(ty - y) === r || r === 0 ? 1 : 2 * r; // vain neliön kehä
      for (let tx = x - r; tx <= x + r; tx += step) {
        if (!walkable(nav, tx, ty)) continue;
        const d = (tx - x) * (tx - x) + (ty - y) * (ty - y);
        const s = (tx - sx) * (tx - sx) + (ty - sy) * (ty - sy);
        if (d < bestD || (d === bestD && s < bestS)) { best = ty * N + tx; bestD = d; bestS = s; }
      }
    }
  }
  return best;
}

/**
 * Reitti sen kartan mukaan, jonka joukko uskoo todeksi. Palauttaa ruudut ilman lähtöruutua.
 * Jos maaliin ei pääse, reitti vie saavutettavaan ruutuun, joka on lähinnä maalia.
 */
export function findPath(nav: Uint8Array, from: Vec, to: Vec): number[] {
  const sx = clampTile(from.x), sy = clampTile(from.y);
  const wantX = clampTile(to.x), wantY = clampTile(to.y);
  const start = sy * N + sx;
  if (start === wantY * N + wantX) return [];

  // Haku tähtää suoraan lähimpään kuljettavaan ruutuun, jotta koko karttaa ei tarvitse käydä läpi.
  let goal = nearestWalkable(nav, wantX, wantY, sx, sy);
  const away = (x: number, y: number): number => (x - wantX) * (x - wantX) + (y - wantY) * (y - wantY);
  if (goal < 0 || away(sx, sy) <= away(goal % N, Math.floor(goal / N))) goal = start;
  if (goal === start) return [];
  const gx = goal % N, gy = Math.floor(goal / N);

  if (++round > 0xfffffffe) { mark.fill(0); round = 1; }
  heapSize = 0;
  mark[start] = round;
  g[start] = 0;
  f[start] = 0;
  parent[start] = -1;
  heap[heapSize++] = start;
  heapPos[start] = 0;

  let best = start, bestAway = away(sx, sy);
  while (heapSize > 0) {
    const cur = popMin();
    if (cur === goal) { best = goal; break; }
    const cx = cur % N, cy = (cur - cx) / N;
    const a = away(cx, cy);
    if (a < bestAway || (a === bestAway && g[cur] < g[best])) { best = cur; bestAway = a; }

    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const next = y * N + x;
      const kind = nav[next];
      if (!open(kind)) continue;
      const diagonal = dx !== 0 && dy !== 0;
      if (diagonal && (!open(nav[cy * N + x]) || !open(nav[y * N + cx]))) continue;
      const cost = g[cur] + (diagonal ? Math.SQRT2 : 1) * (kind === T.UNKNOWN ? UNKNOWN_COST : 1);
      const known = mark[next] === round;
      if (known && (heapPos[next] < 0 || cost >= g[next])) continue;
      const hx = Math.abs(x - gx), hy = Math.abs(y - gy);
      g[next] = cost;
      f[next] = cost + (hx > hy ? hx + (Math.SQRT2 - 1) * hy : hy + (Math.SQRT2 - 1) * hx);
      parent[next] = cur;
      mark[next] = round;
      siftUp(known ? heapPos[next] : heapSize++, next);
    }
  }

  const path: number[] = [];
  for (let i = best; i !== start; i = parent[i]) path.push(i);
  return path.reverse();
}

/** Pysyykö suora kävely a:sta b:hen kuljettavilla ruuduilla, kun joukolla on leveyttä. */
export function lineClear(nav: Uint8Array, a: Vec, b: Vec): boolean {
  const r = BODY - 1e-9; // reunan hipaisu ei ole osuma
  const dx = b.x - a.x, dy = b.y - a.y;
  const y0 = Math.floor(Math.min(a.y, b.y) - r), y1 = Math.floor(Math.max(a.y, b.y) + r);
  for (let ty = y0; ty <= y1; ty++) {
    // Se osa matkasta, jolla joukko koskee tähän riviin.
    let t0 = 0, t1 = 1;
    if (dy !== 0) {
      const u = (ty - r - a.y) / dy, v = (ty + 1 + r - a.y) / dy;
      t0 = Math.max(0, Math.min(u, v));
      t1 = Math.min(1, Math.max(u, v));
      if (t0 > t1) continue;
    }
    const xa = a.x + dx * t0, xb = a.x + dx * t1;
    const x1 = Math.floor(Math.max(xa, xb) + r);
    for (let tx = Math.floor(Math.min(xa, xb) - r); tx <= x1; tx++) {
      if (!walkable(nav, tx, ty)) return false;
    }
  }
  return true;
}

/**
 * Paikat ryhmälle: ruutujen keskipisteitä lähimmästä alkaen, kaikki kulkuyhteydessä keskikohtaan.
 * Jos yhtenäinen alue loppuu kesken, samat paikat toistuvat.
 */
export function slotsAround(nav: Uint8Array, center: Vec, count: number): Vec[] {
  const cx = clampTile(center.x), cy = clampTile(center.y);
  const first = nearestWalkable(nav, cx, cy, cx, cy);
  const slots: Vec[] = [];
  if (count <= 0) return slots;
  if (first < 0) return Array.from({ length: count }, () => ({ x: cx + 0.5, y: cy + 0.5 }));

  const ox = first % N, oy = Math.floor(first / N);
  const seen = new Set<number>([first]);
  const frontier = [first];
  while (slots.length < count && frontier.length > 0) {
    let k = 0, bestD = Infinity;
    for (let i = 0; i < frontier.length; i++) {
      const x = frontier[i] % N - ox, y = Math.floor(frontier[i] / N) - oy;
      const d = x * x + y * y;
      if (d < bestD) { bestD = d; k = i; }
    }
    const x = frontier[k] % N, y = Math.floor(frontier[k] / N);
    frontier.splice(k, 1);
    slots.push({ x: x + 0.5, y: y + 0.5 });
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const i = ny * N + nx;
      if (!walkable(nav, nx, ny) || seen.has(i)) continue;
      seen.add(i);
      frontier.push(i);
    }
  }
  for (let i = 0; slots.length < count; i++) slots.push({ ...slots[i] });
  return slots;
}
