import { MUD_PATH_COST, ROW_SPEED, SHIP_ICE_SPEED, WADING } from './data';
import type { Regions } from './regions';
import { MAP_SIZE, T, inMap, mapSizeOf, passable, type Vec } from './types';

export const UNKNOWN_COST = 1.04;
const BREACH_COST = 25;   // rakennuksen läpi murtautuva kiertää mieluummin näin monta ruutua
const BODY = 0.3; // puolikas joukon leveydestä

/** Kulkutapa. breach = kävelijä, joka voi murtaa rakennukset tieltään. sail = laiva (vesi ja jää).
 *  row = Saariston lähetti ja scout: kävelee maalla ja soutaa vedessä.
 *  wade = kävelijä, joka saa astua myös rantaveteen (shallow): taulukko sallii veden, ja ruutu tarkistetaan erikseen. */
export type Way = 'walk' | 'dig' | 'fly' | 'breach' | 'sail' | 'row' | 'wade';
/** Mihin maastoihin kulkutapa uskaltaa. Tuntematon kelpaa aina. Portti on kartalla GATE vain omistajalleen, muille BUILDING. */
const table = (ok: (t: number) => boolean): Uint8Array => Uint8Array.from({ length: 256 }, (_, t) => (t === T.UNKNOWN || ok(t) ? 1 : 0));
const walkOk = (t: number): boolean => passable(t) || t === T.GATE;
export const OPEN: Record<Way, Uint8Array> = {
  walk: table(walkOk),
  dig: table((t) => t !== T.WATER && t !== T.MOUNTAIN && t !== T.ICE), // sillan kohdalla kaivaudutaan siltaa pitkin, jään alla ei voi kaivautua
  fly: table(() => true),
  breach: table((t) => walkOk(t) || t === T.BUILDING),
  sail: table((t) => t === T.WATER || t === T.ICE),
  row: table((t) => walkOk(t) || t === T.WATER),
  wade: table((t) => walkOk(t) || t === T.WATER),
};
/**
 * Rantavesi: vesiruutu, jonka jokin sivu koskettaa avointa maata. Vain siihen voi kahlata. Muuri, metsä, vuori, silta ja jää eivät
 * ole avointa maata, joten rantaan asti ulottuvaa muuria ei voi kiertää vedestä. Ruutujen pitää olla kartan sisällä.
 */
export const shallow = (nav: Uint8Array, t: number, N: number): boolean => nav[t] === T.WATER && touches(nav, t, N, T.GRASS);
/** Koskettaako jokin ruudun sivu maastoa kind. */
function touches(nav: Uint8Array, t: number, N: number, kind: number): boolean {
  const x = t % N;
  return (x > 0 && nav[t - 1] === kind) || (x < N - 1 && nav[t + 1] === kind) || (t >= N && nav[t - N] === kind) || (t < nav.length - N && nav[t + N] === kind);
}
/** Pääseekö kahlaaja ruutuun: maa kuten kävelijälle, vesi vain rannassa. */
export const wadeOpen = (nav: Uint8Array, t: number, N: number): boolean => OPEN.wade[nav[t]] === 1 && (nav[t] !== T.WATER || shallow(nav, t, N));
/** Kahlaajan eteen on rakennettu, eikä sen oma vesiruutu ole enää rantavettä. Silloin se saa kulkea rakennuksen viertä pois. */
export const cutOff = (nav: Uint8Array, t: number, N: number): boolean => nav[t] === T.WATER && !shallow(nav, t, N);
/** Voiko kahlaaja astua ruutuun. out = sen eteen on rakennettu (cutOff), joten myös rakennuksen viereinen vesi kelpaa. */
export const wadeStep = (nav: Uint8Array, t: number, N: number, out: boolean): boolean =>
  wadeOpen(nav, t, N) || (out && nav[t] === T.WATER && touches(nav, t, N, T.BUILDING));
const WET_SPOT = 2, SPOT_INSET = 0.2;
const apart = (a: Vec, b: Vec): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
/** Lähin paikka maalla tai rantavedessä, josta laivaan yltää. Maa on parempi kuin vesi. null = laiva on liian kaukana rannasta. */
export function strikeSpot(nav: Uint8Array, from: Vec, t: Vec, range: number): Vec | null {
  const N = mapSizeOf(nav), r = Math.ceil(range), cx = Math.floor(t.x), cy = Math.floor(t.y);
  let best: Vec | null = null, bestCost = Infinity;
  for (let y = Math.max(0, cy - r); y <= Math.min(N - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(N - 1, cx + r); x++) {
    const k = y * N + x, p = { x: Math.max(x + SPOT_INSET, Math.min(x + 1 - SPOT_INSET, t.x)), y: Math.max(y + SPOT_INSET, Math.min(y + 1 - SPOT_INSET, t.y)) };
    if (apart(p, t) > range || nav[k] === T.UNKNOWN || !wadeOpen(nav, k, N)) continue;
    const cost = apart(from, p) + (nav[k] === T.WATER ? WET_SPOT : 0);
    if (cost < bestCost) { best = p; bestCost = cost; }
  }
  return best;
}
const WADE_COST = 2 / WADING.speed; // kahlaaja nousee maalle, kun pääsee: vedessä on hidas ja haavoittuva
/** Näin monta ruutua laiva kiertää mieluummin kuin ajaa yhden miinaruudun läpi. */
const MINE_COST = 100;
/** Reittihaun kustannuskerroin laivan jäälle (puolet hitaampi) ja soutajan vedelle (soutaminen on kävelyä hitaampaa). */
export const SAIL_ICE_COST = 1 / SHIP_ICE_SPEED;
export const ROW_WATER_COST = 4 / ROW_SPEED; // lähetti ja scout kävelevät noin 4 ruutua sekunnissa
export const openTo = (way: Way, t: number): boolean => OPEN[way][t] === 1;
const SHORE_SWAP_COST = 3; // alun kotimatkan scout kiertää mieluummin näin monta ruutua kuin vaihtaa venettä ja ratsua (findPath, strictShore)
/**
 * Alun kotimatkan scoutin (envoy.ts) oikaisu: merellä vain tunnettua vettä, maalla vain tunnettua maata. Jää on sille maata
 * (talven jääreunus), ja tuntematon voi paljastua kummaksi tahansa: molemmissa vene ja ratsu vaihtuisivat kesken oikaisun.
 */
export const SHORE_ONLY = {
  wet: Uint8Array.from({ length: 256 }, (_, t) => (t === T.WATER ? 1 : 0)),
  dry: Uint8Array.from({ length: 256 }, (_, t) => (t !== T.UNKNOWN && t !== T.WATER && walkOk(t) ? 1 : 0)),
};

/** Kelpaako ruudun maasto kävelijälle. Nopea muoto laajoille hauille, joissa kartan reunat on jo katsottu. */
export const footing = (tile: number): boolean => OPEN.walk[tile] === 1;
/** Voiko joukko uskoa pääsevänsä ruutuun: kuljettava tai tuntematon. */
export function walkable(nav: Uint8Array, x: number, y: number, way: Way = 'walk'): boolean {
  const N = mapSizeOf(nav);
  return inMap(x, y, N) && OPEN[way][nav[y * N + x]] === 1 && (way !== 'wade' || wadeOpen(nav, y * N + x, N));
}

const clampTile = (v: number, N: number): number => Math.max(0, Math.min(N - 1, Math.floor(v)));

// ---- A* ----
// Työtaulukot ovat yhteisiä kaikille hauille. mark kertoo, onko ruudun tieto tältä hakukerralta.
let g = new Float64Array(MAP_SIZE * MAP_SIZE);
let f = new Float64Array(MAP_SIZE * MAP_SIZE);
let parent = new Int32Array(MAP_SIZE * MAP_SIZE);
let mark = new Uint32Array(MAP_SIZE * MAP_SIZE);
let heapPos = new Int32Array(MAP_SIZE * MAP_SIZE); // paikka keossa, -1 = käsitelty
let heap = new Int32Array(MAP_SIZE * MAP_SIZE);
let heapSize = 0;
let round = 0;
let searched = 0;

function ensureBuffers(n2: number): void {
  if (n2 <= g.length) return;
  g = new Float64Array(n2);
  f = new Float64Array(n2);
  parent = new Int32Array(n2);
  mark = new Uint32Array(n2);
  heapPos = new Int32Array(n2);
  heap = new Int32Array(n2);
  round = 0;
}
/** Montako ruutua viimeisin haku kävi läpi. Hakujen työmäärää voi näin rajata ilman kelloa. */
export const searchCost = (): number => searched;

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
function nearestWalkable(nav: Uint8Array, x: number, y: number, sx: number, sy: number, way: Way, N: number): number {
  const open = OPEN[way];
  let best = -1, bestD = Infinity, bestS = Infinity;
  for (let r = 0; r < N && r * r <= bestD; r++) {
    for (let ty = Math.max(0, y - r); ty <= Math.min(N - 1, y + r); ty++) {
      const step = Math.abs(ty - y) === r || r === 0 ? 1 : 2 * r; // vain neliön kehä
      for (let tx = x - r; tx <= x + r; tx += step) {
        if (!inMap(tx, ty, N) || open[nav[ty * N + tx]] !== 1 || (way === 'wade' && !wadeOpen(nav, ty * N + tx, N))) continue;
        const d = (tx - x) * (tx - x) + (ty - y) * (ty - y);
        const s = (tx - sx) * (tx - sx) + (ty - sy) * (ty - sy);
        if (d < bestD || (d === bestD && s < bestS)) { best = ty * N + tx; bestD = d; bestS = s; }
      }
    }
  }
  return best;
}

/** Oikean maaston alue, jolla ruutu on kulkutavan kannalta: kävelijälle saari (myös sen jääreunus), laivalle merialue. 0 = ei tiedetä. */
function regionOf(r: Regions, way: Way, t: number): number {
  return way === 'sail' ? r.sea[t] : way === 'walk' || way === 'wade' || way === 'dig' || way === 'breach' ? r.shore[t] : 0;
}

/**
 * Mahdoton matka hylätään ilman hakua: jos maali on oikeasti toisella saarella (kävelijä) tai toisella merialueella (laiva),
 * haku tähtää sen sijaan omalla alueella olevaan kuljettavaan ruutuun, joka on lähinnä maalia suoralla linjalla lähdöstä maaliin.
 * Vain silloin, kun pelaajan kartta ja totuus ovat samaa mieltä maasta ja vedestä: väärennetty saari tai salmi johtaa yhä harhaan.
 */
function sameRegionGoal(nav: Uint8Array, r: Regions, way: Way, start: number, goal: number, N: number): number {
  const own = regionOf(r, way, start), there = regionOf(r, way, goal);
  if (own === 0 || there === 0 || own === there) return goal;
  const open = OPEN[way];
  const sx = start % N + 0.5, sy = Math.floor(start / N) + 0.5, gx = goal % N + 0.5, gy = Math.floor(goal / N) + 0.5;
  const steps = Math.ceil(Math.max(Math.abs(gx - sx), Math.abs(gy - sy)) * 2);
  let best = start;
  for (let k = 1; k <= steps; k++) {
    const q = k / steps, x = Math.floor(sx + (gx - sx) * q), y = Math.floor(sy + (gy - sy) * q), t = y * N + x;
    if (regionOf(r, way, t) === own && open[nav[t]] === 1) best = t;
  }
  return best;
}

/**
 * Reitti sen kartan mukaan, jonka joukko uskoo todeksi. Palauttaa ruudut ilman lähtöruutua.
 * Jos maaliin ei pääse, reitti vie saavutettavaan ruutuun, joka on lähinnä maalia.
 * mud = hitaat ruudut: kävelijälle muta, laivalle kartan miinat, jotka kierretään aina, kun muu reitti on olemassa.
 * iceCost = jään kustannuskerroin (talvella 1, sulamisvaroituksen aikana suurempi, jotta sulava jää kierretään).
 * strictShore = alun kotimatkan scout (envoy.ts): vino askel ei vaihda hetkeksi venettä ja ratsua.
 * regions = Saariston saaret ja merialueet: mahdoton matka toiselle saarelle tai merelle hylätään heti (sameRegionGoal).
 */
export function findPath(nav: Uint8Array, from: Vec, to: Vec, way: Way = 'walk', mud?: Uint8Array | null, iceCost = 1, regions: Regions | null = null, strictShore = false): number[] {
  const N = mapSizeOf(nav), N2 = N * N;
  const open = OPEN[way];
  const hasMud = mud != null && mud.length === N2 && way !== 'fly' && way !== 'dig';
  const mudCost = way === 'sail' ? MINE_COST : MUD_PATH_COST, dry = way === 'sail' ? -1 : T.UNKNOWN; // tuntematon ruutu ei ole mutaa, mutta miina voi olla siinä
  const UNKNOWN = T.UNKNOWN, BUILDING = T.BUILDING, ICE = T.ICE, WATER = T.WATER, wade = way === 'wade';
  searched = 0;
  const sx = clampTile(from.x, N), sy = clampTile(from.y, N);
  const wantX = clampTile(to.x, N), wantY = clampTile(to.y, N);
  const start = sy * N + sx;
  if (start === wantY * N + wantX) return [];
  if (way === 'fly') return [wantY * N + wantX]; // suoraan kaiken yli

  // Haku tähtää suoraan lähimpään kuljettavaan ruutuun, jotta koko karttaa ei tarvitse käydä läpi.
  let goal = nearestWalkable(nav, wantX, wantY, sx, sy, way, N);
  if (goal >= 0 && regions && regions.size === N) goal = sameRegionGoal(nav, regions, way, start, goal, N);
  const away = (x: number, y: number): number => (x - wantX) * (x - wantX) + (y - wantY) * (y - wantY);
  if (goal < 0 || away(sx, sy) <= away(goal % N, Math.floor(goal / N))) goal = start;
  if (goal === start) return [];
  const gx = goal % N, gy = Math.floor(goal / N);

  ensureBuffers(N2);
  if (++round > 0xfffffffe) { mark.fill(0); round = 1; }
  heapSize = 0;
  const out = wade && cutOff(nav, start, N);
  mark[start] = round;
  g[start] = 0;
  f[start] = 0;
  parent[start] = -1;
  heap[heapSize++] = start;
  heapPos[start] = 0;

  let best = start, bestAway = away(sx, sy);
  while (heapSize > 0) {
    const cur = popMin();
    searched++;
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
      if (open[kind] === 0 || (wade && kind === WATER && !wadeStep(nav, next, N, out))) continue; // taulukko ensin: tämä käydään läpi joka naapurista
      const diagonal = dx !== 0 && dy !== 0;
      if (diagonal && (open[nav[cy * N + x]] === 0 || open[nav[y * N + cx]] === 0)) continue;
      if (diagonal && wade && !(wadeOpen(nav, cy * N + x, N) && wadeOpen(nav, y * N + cx, N))) continue;
      // strictShore: soutaja ei hipaise vinottain veden kulmaa maalla eikä maan kulmaa merellä: se vaihtaisi hetkeksi venettä ja ratsua.
      if (strictShore && diagonal && way === 'row') {
        const a = nav[cy * N + x], b = nav[y * N + cx], wet = kind === WATER;
        // Tuntematon voi paljastua vedeksi tai maaksi, eikä reittiä haeta sen jälkeen uudestaan: sen vieressä ei oikaista kulmaa.
        if (kind === UNKNOWN || nav[cur] === UNKNOWN || a === UNKNOWN || b === UNKNOWN) continue;
        // Kun molemmat viereiset ovat toista maastoa, ruudut koskettavat vain kulmastaan: vino askel on ainoa tie vaihtamatta
        // (kielto pakottaisi reitin toisen maaston ruudun kautta, ja vaihto olisi varma).
        if ((nav[cur] === WATER) === wet && ((a === WATER) !== wet) !== ((b === WATER) !== wet)) continue;
      }
      const baseMult = kind === UNKNOWN ? UNKNOWN_COST : kind === BUILDING && way === 'breach' ? BREACH_COST
        : kind === ICE ? (way === 'sail' ? SAIL_ICE_COST : iceCost) : kind === WATER && way === 'row' ? ROW_WATER_COST : kind === WATER && wade ? WADE_COST : 1;
      const mult = hasMud && kind !== dry && mud[next] !== 0 ? baseMult * mudCost : baseMult;
      // strictShore: veneen ja ratsun vaihto maksaa, jotta reitti ei oikaise yhden vesiruudun (tai maaruudun) läpi, kun sen voi kiertää.
      const swap = strictShore && way === 'row' && (nav[cur] === WATER) !== (kind === WATER) ? SHORE_SWAP_COST : 0;
      const cost = g[cur] + (diagonal ? Math.SQRT2 : 1) * mult + swap;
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

/** Ruudut, joihin kävellen pääsee (1 = pääsee), samoilla säännöillä kuin findPath: vinottain vain, kun molemmat kulmat ovat auki. */
export function walkArea(nav: Uint8Array, from: Vec): Uint8Array {
  const N = mapSizeOf(nav), open = OPEN.walk, area = new Uint8Array(N * N), stack = new Int32Array(N * N);
  let n = 0;
  const start = clampTile(from.y, N) * N + clampTile(from.x, N);
  area[start] = 1; stack[n++] = start;
  while (n > 0) {
    const cur = stack[--n], cx = cur % N, cy = (cur - cx) / N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const next = y * N + x;
      if (area[next] === 1 || open[nav[next]] !== 1) continue;
      if (dx !== 0 && dy !== 0 && (open[nav[cy * N + x]] !== 1 || open[nav[y * N + cx]] !== 1)) continue;
      area[next] = 1; stack[n++] = next;
    }
  }
  return area;
}

/** Kahlaajan suora linja: kuivalla kuten kävelijä, muuten jokaisen linjan koskettaman ruudun pitää olla maata tai rantavettä. */
function wadeClear(nav: Uint8Array, a: Vec, b: Vec, avoidIce: boolean, avoidMud?: Uint8Array | null): boolean {
  if (lineClear(nav, a, b, 'walk', avoidIce, avoidMud)) return true;
  const N = mapSizeOf(nav), steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4));
  for (let k = 0; k <= steps; k++) {
    const x = a.x + ((b.x - a.x) * k) / steps, y = a.y + ((b.y - a.y) * k) / steps;
    for (let c = 0; c < 4; c++) {
      const tx = Math.floor(x + (c & 1 ? BODY : -BODY)), ty = Math.floor(y + (c & 2 ? BODY : -BODY)), t = ty * N + tx;
      if (!inMap(tx, ty, N) || (avoidIce && nav[t] === T.ICE)) return false;
      if (!wadeOpen(nav, t, N) && !(k === 0 && nav[t] === T.WATER)) return false; // lähtöruudun vieressä saa olla syvää
    }
  }
  return true;
}

/** Pysyykö suora kävely a:sta b:hen kuljettavilla ruuduilla, kun joukolla on leveyttä. avoidIce/avoidMud = ei oikaise jään tai mudan (laiva: miinojen) yli. */
export function lineClear(nav: Uint8Array, a: Vec, b: Vec, way: Way = 'walk', avoidIce = false, avoidMud?: Uint8Array | null, only?: Uint8Array): boolean {
  if (way === 'fly') return true;
  if (way === 'wade') return wadeClear(nav, a, b, avoidIce, avoidMud);
  const N = mapSizeOf(nav), open = only ?? OPEN[way]; // only = kelpaavat maastot kulkutavan omien sijaan (SHORE_ONLY)
  const checkMud = avoidMud != null && avoidMud.length === N * N && way !== 'dig', dry = way === 'sail' ? -1 : T.UNKNOWN;
  const r = BODY - 1e-9; // reunan hipaisu ei ole osuma
  const ax = a.x, ay = a.y, bx = b.x, by = b.y;
  const dx = bx - ax, dy = by - ay;

  const y0 = Math.floor((ay < by ? ay : by) - r);
  const y1 = Math.floor((ay > by ? ay : by) + r);
  if (y0 < 0 || y1 >= N) return false;
  const minX = Math.floor((ax < bx ? ax : bx) - r);
  const maxX = Math.floor((ax > bx ? ax : bx) + r);
  if (minX < 0 || maxX >= N) return false;

  // Nopea hylkäys: keskipiste ja neljännekset ovat aina pyyhkäistyssä kaistassa.
  const d2 = dx * dx + dy * dy;
  if (d2 > 4) {
    const mi = Math.floor(ay + dy * 0.5) * N + Math.floor(ax + dx * 0.5), mc = nav[mi];
    if (open[mc] !== 1 || (avoidIce && mc === T.ICE) || (checkMud && mc !== dry && avoidMud[mi] !== 0)) return false;
    const q1i = Math.floor(ay + dy * 0.25) * N + Math.floor(ax + dx * 0.25), q1c = nav[q1i];
    if (open[q1c] !== 1 || (avoidIce && q1c === T.ICE) || (checkMud && q1c !== dry && avoidMud[q1i] !== 0)) return false;
    const q3i = Math.floor(ay + dy * 0.75) * N + Math.floor(ax + dx * 0.75), q3c = nav[q3i];
    if (open[q3c] !== 1 || (avoidIce && q3c === T.ICE) || (checkMud && q3c !== dry && avoidMud[q3i] !== 0)) return false;
    if (d2 > 36) {
      const e1i = Math.floor(ay + dy * 0.125) * N + Math.floor(ax + dx * 0.125), e1c = nav[e1i];
      if (open[e1c] !== 1 || (avoidIce && e1c === T.ICE) || (checkMud && e1c !== dry && avoidMud[e1i] !== 0)) return false;
      const e7i = Math.floor(ay + dy * 0.875) * N + Math.floor(ax + dx * 0.875), e7c = nav[e7i];
      if (open[e7c] !== 1 || (avoidIce && e7c === T.ICE) || (checkMud && e7c !== dry && avoidMud[e7i] !== 0)) return false;
    }
  }

  const invDy = dy !== 0 ? 1 / dy : 0;
  if (!avoidIce && !checkMud) {
    for (let ty = y0; ty <= y1; ty++) {
      let t0 = 0, t1 = 1;
      if (dy !== 0) {
        const u = (ty - r - ay) * invDy, v = (ty + 1 + r - ay) * invDy;
        if (u < v) {
          if (u > 0) t0 = u;
          if (v < 1) t1 = v;
        } else {
          if (v > 0) t0 = v;
          if (u < 1) t1 = u;
        }
        if (t0 > t1) continue;
      }
      const xa = ax + dx * t0, xb = ax + dx * t1;
      const x0 = Math.floor((xa < xb ? xa : xb) - r);
      const x1 = Math.floor((xa > xb ? xa : xb) + r);
      const row = ty * N;
      for (let tx = x0; tx <= x1; tx++) {
        if (open[nav[row + tx]] !== 1) return false;
      }
    }
    return true;
  }
  for (let ty = y0; ty <= y1; ty++) {
    // Se osa matkasta, jolla joukko koskee tähän riviin.
    let t0 = 0, t1 = 1;
    if (dy !== 0) {
      const u = (ty - r - ay) * invDy, v = (ty + 1 + r - ay) * invDy;
      if (u < v) {
        if (u > 0) t0 = u;
        if (v < 1) t1 = v;
      } else {
        if (v > 0) t0 = v;
        if (u < 1) t1 = u;
      }
      if (t0 > t1) continue;
    }
    const xa = ax + dx * t0, xb = ax + dx * t1;
    const x0 = Math.floor((xa < xb ? xa : xb) - r);
    const x1 = Math.floor((xa > xb ? xa : xb) + r);
    const row = ty * N;
    for (let tx = x0; tx <= x1; tx++) {
      const ti = row + tx;
      const cell = nav[ti];
      if (open[cell] !== 1 || (avoidIce && cell === T.ICE) || (checkMud && cell !== dry && avoidMud[ti] !== 0)) return false;
    }
  }
  return true;
}

/**
 * Paikat ryhmälle: ruutujen keskipisteitä lähimmästä alkaen, kaikki kulkuyhteydessä keskikohtaan.
 * Jos yhtenäinen alue loppuu kesken, samat paikat toistuvat. avoidIce = sulava jää jää vapaaksi, ellei sitä pyydetä.
 * way = 'sail' antaa paikat vedestä ja jäästä laivoille, 'row' maalta tai vedestä soutajille, muuten maalta.
 */
export function slotsAround(nav: Uint8Array, center: Vec, count: number, from?: Vec, avoidIce = false, way: 'walk' | 'sail' | 'row' | 'wade' = 'walk'): Vec[] {
  const N = mapSizeOf(nav);
  const open = OPEN[way];
  if (way === 'sail') avoidIce = false; // laiva ei huku sulavassa jäässä
  const cx = clampTile(center.x, N), cy = clampTile(center.y, N);
  const sx = from ? clampTile(from.x, N) : cx, sy = from ? clampTile(from.y, N) : cy;
  const first = nearestWalkable(nav, cx, cy, sx, sy, way, N);
  const slots: Vec[] = [];
  if (count <= 0) return slots;
  if (first < 0) return Array.from({ length: count }, () => ({ x: cx + 0.5, y: cy + 0.5 }));

  const ox = first % N, oy = Math.floor(first / N);
  const iceOk = !avoidIce || nav[first] === T.ICE;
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
    const cell = nav[y * N + x];
    if ((cell !== T.GATE && (iceOk || cell !== T.ICE)) || slots.length === 0) slots.push({ x: x + 0.5, y: y + 0.5 }); // portti ja sulava jää jäävät vapaiksi, ellei niitä pyydetä
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const i = ny * N + nx;
      if (!inMap(nx, ny, N) || open[nav[i]] !== 1 || seen.has(i) || (way === 'wade' && !wadeOpen(nav, i, N))) continue;
      if (!iceOk && nav[i] === T.ICE) continue;
      seen.add(i);
      frontier.push(i);
    }
  }
  for (let i = 0; slots.length < count; i++) slots.push({ ...slots[i] });
  return slots;
}
