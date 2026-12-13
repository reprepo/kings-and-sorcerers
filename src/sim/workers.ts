// Työ: kullan ja puun haku sekä rakentaminen. Työläinen jatkaa kierrostaan itse, myös näkymättömissä.
import { addBuilding, canPlaceOn, canRepair, isDamaged, missingFor } from './buildings';
import { BUILDINGS, isMain } from './data';
import { changeTerrain, follow, halt, plan } from './movement';
import { REACH, centreOf, centreOfTile, inRect, nearestBuilding, nearestDrop, nearestMain, rectDist, ringOf, ringSpot, tileRect, tilesOf, type Rect } from './places';
import { findPath, walkable } from './path';
import { MAP_SIZE, T, TPS, idx, type Vec } from './types';
import { STATS, TOWERS, layerOf } from './units';
import { looksArmed, noticeable } from './weapons';
import { dist, hostile, tileOf, vec, type BuildJob, type Building, type Gather, type News, type Site, type Unit, type World } from './world';

export const LOAD = 10;                  // kuorman koko
export const TREE_WOOD = 200;
const WORK_TICKS = { gold: 4 * TPS, wood: 4 * TPS };
const REST_TICKS = 2 * TPS;              // tauko, kun mihinkään ei pääse
const MAX_MISSES = 6;
const TREE_CROWD = 3;                    // toisen työläisen puu tuntuu näin monta ruutua kauemmalta
const TREE_SEARCH = 1400;                // näin monta ruutua katsotaan enintään puuta etsittäessä
const SITE_WAIT = 3 * TPS;               // näin kauan odotetaan, että muut väistyvät paikalta
const HELPER_WAIT = 20 * TPS;            // näin kauan kuningas odottaa, että työläinen aloittaa
const DANGER = 4;                        // näin lähellä oleva aseistettu vihollinen pelottaa työläistä
const CALM_TICKS = 5 * TPS;              // töihin palataan, kun vihollisia ei ole näkynyt näin pitkään aikaan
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
  for (const o of w.units) if (o.id !== u.id && o.team === u.team && o.gather?.kind === 'wood') taken.set(o.gather.tile, (taken.get(o.gather.tile) ?? 0) + 1);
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
  const drop = nearestDrop(w, u.owner, u, u.gather!.kind);
  return ringSpot(w, u, resourceRect(u.gather!), drop ? (p) => dist(p, centreOf(drop)) : undefined);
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
  const drop = nearestDrop(w, u.owner, u, u.carrying!);
  if (!drop) { halt(u); u.spot = null; return; } // odottaa, kunnes päärakennus valmistuu
  if (!walkTo(w, u, drop, false)) return;
  w.players[u.owner][u.carrying!] += LOAD;
  u.carrying = null;
  u.worked = 0; u.spot = null;
}

function collect(w: World, u: Unit): void {
  const g = u.gather!;
  if (g.kind === 'wood' && u.nav[g.tile] !== T.FOREST) {
    const next = nearestTree(w, u, rectDist(u, resourceRect(g)) < 3 ? u : freeSide(u, g.tile) ?? u);
    if (next === null) {
      w.news.push({ kind: 'noTrees', owner: u.owner, what: null, at: vec(u), unitId: u.id });
      u.gather = null;
      halt(u);
      u.post = vec(u);
      return;
    }
    u.gather = { kind: 'wood', tile: next };
    u.worked = 0; u.spot = null;
  }
  const r = resourceRect(u.gather!);
  const drop = nearestDrop(w, u.owner, u, g.kind);
  if (!walkTo(w, u, r, true, drop ? (p) => dist(p, centreOf(drop)) : undefined)) {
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
  changeTerrain(w, [tile], T.GRASS, null);
}

// ---- Pako ----

/** Onko lähellä aseistettu vihollinen, jonka oma puoli näkee. */
const threat = (w: World, u: Unit, at: Vec, r: number): boolean => w.units.some((o) =>
  hostile(u.team, o) && Math.abs(o.x - at.x) <= r && dist(o, at) <= r && !o.burrowed && looksArmed(o) && noticeable(w, o) && (at === u || inSight(w, u, o)));
const inSight = (w: World, u: Unit, o: Unit): boolean =>
  w.buildings.some((b) => b.owner === u.owner && b.done && dist(o, centreOf(b)) <= BUILDINGS[b.kind].light) || w.units.some((f) => f.team === u.team && dist(f, o) <= STATS[f.kind].sight);
const workplace = (u: Unit): Vec => (u.build ? centreOf(siteRect(u.build)) : u.gather ? centreOf(resourceRect(u.gather)) : u.post);

/** Pakenee töistä tai joutilaana päärakennuksen tai tornin viereen. Pelaajan liikekäskyä ei keskeytetä. Palauttaa true, kun paossa. */
export function fleeStep(w: World, u: Unit): boolean {
  const before = w.tick < u.fleeUntil, hit = u.attackedAt >= w.tick - 1;
  if (before || hit || (w.tick + u.id) % 5 === 0) {
    const ordered = u.active !== null && (u.active.home || u.current?.kind === 'move' || u.current?.kind === 'attack');
    if (!before && (ordered || (u.build && !hit))) return false;
    if (hit || threat(w, u, u, before ? STATS.worker.sight : DANGER) || (before && threat(w, u, workplace(u), STATS.worker.sight))) u.fleeUntil = w.tick + CALM_TICKS;
  }
  if (w.tick >= u.fleeUntil) {
    if (before) endFlight(u);
    return false;
  }
  const to = nearestBuilding(w, u, (b) => b.owner === u.owner && b.done && (isMain(b.kind) || TOWERS[b.kind] !== undefined));
  if (!to) { endFlight(u); return false; }
  if (!before) { endFlight(u); u.fleeUntil = w.tick + CALM_TICKS; }
  u.spot ??= ringSpot(w, u, to);
  if (!u.spot || dist(u, u.spot) < 0.3) { if (u.goal) halt(u); return true; }
  if (u.goal !== u.spot) plan(w, u, u.spot);
  if (follow(w, u)) { halt(u); if (rectDist(u, to) > REACH && u.misses < 4) { u.misses++; u.spot = null; } else u.spot = vec(u); } // muutaman yrityksen jälkeen jäädään siihen
  return true;
}
function endFlight(u: Unit): void {
  u.fleeUntil = 0; u.spot = null; u.misses = 0; u.worked = 0;
  halt(u);
}

// ---- Rakentaminen ----

export const canStart = (u: { kind: Unit['kind'] }, kind: Building['kind']): boolean => u.kind === 'worker' || (u.kind === 'commander' && kind === 'main');

/** Muurin seuraava ruutu: ensimmäinen tekemätön, jota kukaan muu ei vielä rakenna, tai sitten autetaan muita. */
function nextTile(w: World, u: Unit, kind: Building['kind'], tiles: Vec[]): Site | null {
  const taken = new Set<number>();
  for (const o of w.units) if (o.id !== u.id && o.owner === u.owner && o.build?.kind === kind) taken.add(idx(o.build.x, o.build.y));
  let shared: Site | null = null;
  for (const { x, y } of tiles) {
    const t = idx(x, y), site = w.buildings.find((b) => b.id === w.occupied[t] && b.owner === u.owner);
    if (site ? site.done || site.kind !== kind : u.nav[t] !== T.GRASS) continue; // valmis tai varattu ruutu ohitetaan
    const next = { id: site?.id ?? 0, kind, x, y };
    if (!taken.has(t)) return next;
    shared ??= next;
  }
  return shared;
}

/** Aloittaa rakennustyön. null = mitään ei ole tehtävänä. */
export function beginBuild(w: World, u: Unit, site: Site, tiles: Vec[] | undefined): BuildJob | null {
  const first = tiles ? nextTile(w, u, site.kind, tiles) : site;
  return first && { ...first, since: 0, tiles: tiles ?? null, dodged: false };
}

/** Rakentajan paikka työmaan vieressä. Tulevan muurin kohdalle ei jäädä seisomaan. */
export function buildSpot(w: World, u: Unit): Vec | null {
  return ringSpot(w, u, siteRect(u.build!), offPlan(u.build!));
}
function offPlan(s: BuildJob): ((p: Vec) => number) | undefined {
  if (!s.tiles) return undefined;
  const planned = new Set(s.tiles.map((t) => idx(t.x, t.y)));
  return (p) => (planned.has(tileOf(p)) ? 3 : 0);
}
const siteRect = (s: Site): Rect => ({ x: s.x, y: s.y, size: BUILDINGS[s.kind].size });

function buildStep(w: World, u: Unit, crews: Crews): void {
  const s = u.build!;
  const site = w.buildings.find((b) => (s.id ? b.id === s.id : b.owner === u.owner && b.kind === s.kind && b.x === s.x && b.y === s.y));
  if (site ? (s.repair ? !isDamaged(site) : site.done) : s.id !== 0) { moveOn(w, u); return; }
  const r = siteRect(s);
  if (w.tick < u.restUntil) return;
  if (!walkTo(w, u, r, true, u.spot ? undefined : offPlan(s))) {
    if (u.restUntil > w.tick) { u.restUntil = 0; fail(w, u, 'unreachable', r); }
    return;
  }
  if (site) {
    if (s.repair && !canRepair(w.players[u.owner], site.kind)) { fail(w, u, 'repair', r); return; }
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

/** Muurin seuraava ruutu tai työn loppu. */
function moveOn(w: World, u: Unit): void {
  const s = u.build!;
  const rest = s.tiles?.filter((t) => t.x !== s.x || t.y !== s.y);
  const next = rest && beginBuild(w, u, s, rest);
  if (!next) { endBuild(u); return; }
  halt(u);
  u.build = next;
  u.spot = null; u.misses = 0;
}

function begin(w: World, u: Unit, r: Rect): void {
  const s = u.build!, cost = BUILDINGS[s.kind].cost, p = w.players[u.owner];
  if (canPlaceOn(w.ground[u.team], s.kind, r) !== 'ok') { fail(w, u, 'occupied', r); return; }
  if (missingFor(w, u.owner, s.kind)) { fail(w, u, 'requires', r); return; }
  if (p.gold < cost.gold) { fail(w, u, 'gold', r); return; }
  if (p.wood < cost.wood) { fail(w, u, 'wood', r); return; }
  // Huomaamaton vihollinen (vakooja) ei saa paljastua siitä, että paikka on varattu. Se vain siirtyy työmaan alta.
  const inWay = w.units.filter((o) => layerOf(o) === 'ground' && inRect(o, r) && (o.team === u.team || noticeable(w, o)));
  if (inWay.length > 0 && w.tick - s.since < SITE_WAIT) {
    for (const o of inWay) if (o.team === u.team && !o.active && !o.gather && !o.build) stepAside(o, r);
    return;
  }
  if (inWay.some((o) => hostile(u.team, o))) { fail(w, u, 'occupied', r); return; }
  if (s.kind === 'wall' && !s.dodged) {
    s.dodged = true;
    const side = openSide(w, u, idx(s.x, s.y));
    if (side) { u.spot = side; plan(w, u, side); return; }
  }
  p.gold -= cost.gold;
  p.wood -= cost.wood;
  s.id = addBuilding(w, u.owner, s.kind, s.x, s.y).id;
}

// Kahdeksan naapuria kiertojärjestyksessä: parilliset ovat sivuja, parittomat kulmia.
const ROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Jakaako ruudun sulkeminen sen ympäristön kahtia. */
function splits(nav: Uint8Array, x: number, y: number): boolean {
  let parts = 0;
  for (let i = 0; i < 8; i += 2) {
    const at = (k: number): boolean => walkable(nav, x + ROUND[k % 8][0], y + ROUND[k % 8][1]);
    if (at(i) && !(at(i + 1) && at(i + 2))) parts++;
  }
  return parts > 1;
}

/** Jos muuriruutu sulkisi rakentajan pois päärakennuksen luota, paikka ruudun toiselta puolelta. null = tässä on hyvä. */
function openSide(w: World, u: Unit, tile: number): Vec | null {
  const x = tile % MAP_SIZE, y = Math.floor(tile / MAP_SIZE), main = nearestMain(w, u.owner, u);
  if (!main || !splits(u.nav, x, y)) return null;
  const closed = u.nav.slice();
  closed[tile] = T.BUILDING;
  const home = (from: Vec): boolean => {
    if (rectDist(from, main) <= REACH) return true;
    const end = findPath(closed, from, centreOf(main)).at(-1);
    return end !== undefined && rectDist(centreOfTile(end), main) <= REACH;
  };
  if (home(u)) return null;
  for (const t of ringOf({ x, y, size: 1 })) {
    const p = centreOfTile(t);
    if (walkable(closed, t % MAP_SIZE, Math.floor(t / MAP_SIZE)) && home(p)) return p;
  }
  return null;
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
  const s = u.build!;
  // Muurista ohitetaan ruudut, joihin ei voi rakentaa. Rahan loppuminen lopettaa koko työn.
  if (s.tiles && (kind === 'occupied' || kind === 'unreachable')) { moveOn(w, u); return; }
  w.news.push({ kind, owner: u.owner, what: s.kind, at: centreOf(r), unitId: u.id });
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
