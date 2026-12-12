// Työ: kullan ja puun haku sekä rakentaminen. Työläinen jatkaa kierrostaan itse, myös näkymättömissä.
import { addBuilding, canPlaceOn } from './buildings';
import { BUILDINGS } from './data';
import { changeTerrain, follow, halt, plan } from './movement';
import { REACH, centreOf, centreOfTile, inRect, nearestMain, rectDist, ringSpot, tileRect, tilesOf, type Rect } from './places';
import { walkable } from './path';
import { MAP_SIZE, T, TPS, idx, type Vec } from './types';
import { dist, tileOf, vec, type Building, type Gather, type News, type Unit, type World } from './world';

export const LOAD = 10;                  // kuorman koko
export const TREE_WOOD = 100;
const WORK_TICKS = { gold: 4 * TPS, wood: 8 * TPS };
const REST_TICKS = 2 * TPS;              // tauko, kun mihinkään ei pääse
const MAX_MISSES = 6;
const TREE_CROWD = 3;                    // toisen työläisen puu tuntuu näin monta ruutua kauemmalta
const TREE_SEARCH = 1400;                // näin monta ruutua katsotaan enintään puuta etsittäessä
const SITE_WAIT = 3 * TPS;               // näin kauan odotetaan, että muut väistyvät paikalta
const HELPER_WAIT = 20 * TPS;            // näin kauan kuningas odottaa, että työläinen aloittaa
const MINE_NEAR = 30;                    // uusi työläinen ei lähde tätä kauemmas kaivokselle

const resourceRect = (g: Gather): Rect => tileRect(g.tile, g.kind === 'gold' ? 2 : 1);

// ---- Kohteen valinta ----

export function mineAt(w: World, tile: number): number | null {
  const p = centreOfTile(tile);
  const m = w.mines.find((o) => inRect(p, { x: o.x, y: o.y, size: 2 }));
  return m ? idx(m.x, m.y) : null;
}

/** Lähin kaivos, josta yksikkö tietää. */
export function nearestMine(w: World, u: Unit): number | null {
  let best: Vec | null = null, bestD = MINE_NEAR;
  for (const m of w.mines) {
    const d = dist(u, { x: m.x + 1, y: m.y + 1 });
    if (u.nav[idx(m.x, m.y)] === T.MINE && d < bestD) { best = m; bestD = d; }
  }
  return best ? idx(best.x, best.y) : null;
}

/** Lähin puu, jonka viereen pääsee paikasta from kävellen. Muiden hakkaamia puita vältetään. */
export function nearestTree(w: World, u: Unit, from: Vec): number | null {
  const taken = new Map<number, number>();
  for (const o of w.units) if (o !== u && o.gather?.kind === 'wood') taken.set(o.gather.tile, (taken.get(o.gather.tile) ?? 0) + 1);
  const start = tileOf(from);
  const steps = new Map<number, number>([[start, 0]]);
  let best: number | null = null, bestCost = Infinity;
  // Leveyshaku: steps kasvaa järjestyksessä, joten haku loppuu, kun lähempää ei enää voi löytyä.
  for (const [t, d] of steps) {
    if (d >= bestCost || steps.size > TREE_SEARCH) break;
    const x = t % MAP_SIZE, y = Math.floor(t / MAP_SIZE);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const n = idx(nx, ny);
      if (u.nav[n] === T.FOREST) {
        const cost = d + TREE_CROWD * (taken.get(n) ?? 0);
        if (cost < bestCost) { best = n; bestCost = cost; }
      } else if (walkable(u.nav, nx, ny) && !steps.has(n)) steps.set(n, d + 1);
    }
  }
  return best;
}

/** Käsketyn puun lähistöltä oma puu, jotta joukko ei kasaannu samaan ruutuun. */
export function chooseTree(w: World, u: Unit, tile: number): number | null {
  const x = tile % MAP_SIZE, y = Math.floor(tile / MAP_SIZE);
  let best: Vec | null = null, bestD = Infinity;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (!walkable(u.nav, x + dx, y + dy)) continue;
    const p = { x: x + dx + 0.5, y: y + dy + 0.5 }, d = dx * dx + dy * dy + dist(p, u) * 0.01;
    if (d < bestD) { best = p; bestD = d; }
  }
  return (best && nearestTree(w, u, best)) ?? nearestTree(w, u, u);
}

/** Paikka, johon keruukäskyn saanut ensin kävelee. */
export function gatherSpot(w: World, u: Unit): Vec | null {
  const main = nearestMain(w, u);
  return ringSpot(w, u, resourceRect(u.gather!), main ? (p) => dist(p, centreOf(main)) : undefined);
}

// ---- Joka askel ----

export interface Crews extends Map<number, { workers: number; kings: number }> {}

/** Työn askel. Palauttaa true, jos yksiköllä on työtä. */
export function workStep(w: World, u: Unit, crews: Crews): boolean {
  if (u.build) { buildStep(w, u, crews); return true; }
  if (!u.gather) return false;
  if (w.tick < u.restUntil) return true;
  if (u.carrying) deliver(w, u); else collect(w, u);
  return true;
}

/**
 * Kävelee neliön viereen. true = perillä. Huonoksi osoittautunut paikka vaihdetaan.
 * own = työskentelypaikka, jonka pitää olla oma: siihen kävellään, vaikka työhön yltäisi jo. Kuorman voi jättää mistä vain.
 */
function walkTo(w: World, u: Unit, r: Rect, own: boolean, extra?: (p: Vec) => number): boolean {
  if (!u.goal && rectDist(u, r) <= REACH && (!own || u.spot)) { u.misses = 0; return true; }
  if (!u.spot || rectDist(u.spot, r) > REACH) u.spot = ringSpot(w, u, r, extra);
  if (!u.spot) { rest(w, u); return false; }
  if (u.goal !== u.spot) plan(w, u, u.spot);
  if (!follow(w, u)) return false;
  halt(u);
  if (rectDist(u, r) <= REACH) { u.misses = 0; return true; }
  u.spot = null;
  if (++u.misses > MAX_MISSES) rest(w, u);
  return false;
}

function rest(w: World, u: Unit): void {
  halt(u);
  u.misses = 0; u.spot = null;
  u.restUntil = w.tick + REST_TICKS;
}

function deliver(w: World, u: Unit): void {
  const main = nearestMain(w, u);
  if (!main) { halt(u); u.spot = null; return; } // odottaa, kunnes päärakennus valmistuu
  if (!walkTo(w, u, main, false)) return;
  w[u.carrying!] += LOAD;
  u.carrying = null;
  u.worked = 0; u.spot = null;
}

function collect(w: World, u: Unit): void {
  const g = u.gather!;
  if (g.kind === 'wood' && u.nav[g.tile] !== T.FOREST) {
    const next = nearestTree(w, u, rectDist(u, resourceRect(g)) < 3 ? u : freeSide(u, g.tile) ?? u);
    if (next === null) {
      w.news.push({ kind: 'noTrees', what: null, at: vec(u), unitId: u.id });
      u.gather = null;
      halt(u);
      u.post = vec(u);
      return;
    }
    u.gather = { kind: 'wood', tile: next };
    u.worked = 0; u.spot = null;
  }
  const r = resourceRect(u.gather!);
  const main = nearestMain(w, u);
  if (!walkTo(w, u, r, true, main ? (p) => dist(p, centreOf(main)) : undefined)) {
    u.worked = 0;
    // Puulle ei pääse: kokeillaan sellaista, jonka luo pääsee varmasti.
    if (u.restUntil > w.tick && g.kind === 'wood') u.gather = { kind: 'wood', tile: nearestTree(w, u, u) ?? g.tile };
    return;
  }
  if (++u.worked < WORK_TICKS[g.kind]) return;
  u.worked = 0; u.spot = null;
  u.carrying = g.kind;
  if (g.kind === 'wood') chop(w, u.gather!.tile);
}

/** Kaadetun puun oma ruutu on nyt kuljettava: siitä jatketaan etsintää. */
const freeSide = (u: Unit, tile: number): Vec | null =>
  (walkable(u.nav, tile % MAP_SIZE, Math.floor(tile / MAP_SIZE)) ? centreOfTile(tile) : null);

function chop(w: World, tile: number): void {
  const taken = (w.chopped.get(tile) ?? 0) + LOAD;
  if (taken < TREE_WOOD) { w.chopped.set(tile, taken); return; }
  w.chopped.delete(tile);
  changeTerrain(w, [tile], T.GRASS, false);
}

// ---- Rakentaminen ----

export const canStart = (u: { kind: Unit['kind'] }, kind: Building['kind']): boolean => u.kind === 'worker' || (u.kind === 'commander' && kind === 'main');

function buildStep(w: World, u: Unit, crews: Crews): void {
  const s = u.build!;
  const site = w.buildings.find((b) => (s.id ? b.id === s.id : b.kind === s.kind && b.x === s.x && b.y === s.y));
  if (site ? site.done : s.id !== 0) { endBuild(u); return; }
  const r: Rect = { x: s.x, y: s.y, size: BUILDINGS[s.kind].size };
  if (w.tick < u.restUntil) return;
  if (!walkTo(w, u, r, true)) {
    if (u.restUntil > w.tick) fail(w, u, 'unreachable', r);
    return;
  }
  if (site) {
    s.id = site.id;
    let crew = crews.get(site.id);
    if (!crew) crews.set(site.id, (crew = { workers: 0, kings: 0 }));
    if (u.kind === 'commander') crew.kings++; else crew.workers++;
    return;
  }
  if (s.since === 0) s.since = w.tick;
  if (!canStart(u, s.kind)) { if (w.tick - s.since > HELPER_WAIT) endBuild(u); return; }
  begin(w, u, r);
}

function begin(w: World, u: Unit, r: Rect): void {
  const s = u.build!, cost = BUILDINGS[s.kind].cost;
  if (canPlaceOn(w.terrain, s.kind, r) !== 'ok') { fail(w, u, 'occupied', r); return; }
  if (w.gold < cost.gold) { fail(w, u, 'gold', r); return; }
  if (w.wood < cost.wood) { fail(w, u, 'wood', r); return; }
  const inWay = w.units.filter((o) => inRect(o, r));
  if (inWay.length > 0 && w.tick - s.since < SITE_WAIT) {
    for (const o of inWay) if (o.team === u.team && !o.active && !o.gather && !o.build) stepAside(o, r);
    return;
  }
  if (inWay.some((o) => o.team !== u.team)) { fail(w, u, 'occupied', r); return; }
  w.gold -= cost.gold;
  w.wood -= cost.wood;
  s.id = addBuilding(w, s.kind, s.x, s.y).id;
}

/** Joutilas joukko väistyy itse rakennuspaikalta. */
function stepAside(o: Unit, r: Rect): void {
  if (!inRect(o.post, r)) return;
  const taken = new Set(tilesOf(r));
  let best: Vec | null = null, bestD = Infinity;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = Math.floor(o.x) + dx, y = Math.floor(o.y) + dy;
    if (!walkable(o.nav, x, y) || taken.has(idx(x, y))) continue;
    const p = { x: x + 0.5, y: y + 0.5 }, d = dist(p, o) + (rectDist(p, r) < 1 ? 1.2 : 0); // vierusruudut jäävät rakentajille
    if (d < bestD) { best = p; bestD = d; }
  }
  if (best) o.post = best;
}

function fail(w: World, u: Unit, kind: News['kind'], r: Rect): void {
  w.news.push({ kind, what: u.build!.kind, at: centreOf(r), unitId: u.id });
  endBuild(u);
}

/** Rakentaminen päättyi tai ei onnistunut: seuraava vaihe, aiempi työ tai koti. */
function endBuild(u: Unit): void {
  u.build = null;
  u.spot = null; u.worked = 0; u.misses = 0; u.restUntil = 0;
  halt(u);
  u.post = vec(u);
  u.stepDone = true;
}
