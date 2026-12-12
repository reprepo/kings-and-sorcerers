// Pelaajalle piirrettävät reitit. Kaukaisen joukon reitti lasketaan vain siitä, mitä pelaaja tietää;
// yhteydessä olevan joukon reitti on sen oikea jäljellä oleva reitti.
import type { Belief, Ghost } from './belief';
import { believedMap } from './movement';
import { orderTargets } from './orders';
import { findPath, lineClear } from './path';
import { MAP_SIZE, type RouteView, type Vec } from './types';
import { dist, tileOf, vec, type ActiveOrder, type Unit, type World } from './world';

const CLUSTER_RADIUS = 10;  // tätä lähempänä toisiaan olevat saavat yhteisen viivan
const REGROUP_EVERY = 20;
const PULL_MISSES = 6;      // näin monta peräkkäistä ohilaukausta lopettaa oikaisun etsimisen

/** Kaukaisen joukon viimeksi tiedetty matka. */
export interface Trip {
  seq: number; kind: 'move' | 'attack';
  map: Uint8Array; from: Vec;
  points: Vec[]; dest: Vec;
  path: Vec[] | null; // lasketaan vasta, kun se piirretään
}

interface Turn { p: Vec; i: number } // i = solmun järjestysnumero polulla
interface LivePlan { path: number[] | null; length: number; leg: number; seq: number; turns: Turn[]; tail: Vec[]; at: number }
interface Cluster { key: string; seq: number; kind: 'move' | 'attack'; confirmed: boolean; rep: number; ids: number[] }

export interface RouteCache {
  signature: string; regroupAt: number; clusters: Cluster[];
  live: Map<number, LivePlan>;
  planned: Map<string, Vec[]>; // vahvistamattomien käskyjen reitit
}
export const createRouteCache = (): RouteCache => ({ signature: '', regroupAt: 0, clusters: [], live: new Map(), planned: new Map() });

const centre = (t: number): Vec => ({ x: (t % MAP_SIZE) + 0.5, y: Math.floor(t / MAP_SIZE) + 0.5 });
const sameTile = (a: Vec, b: Vec): boolean => tileOf(a) === tileOf(b);

// ---- Reitin laskeminen ----

/** Suoristaa ruutupolun muutamaksi taitekohdaksi. */
function pull(map: Uint8Array, from: Vec, tiles: number[], start: number, end: Vec): Turn[] {
  const turns: Turn[] = [];
  const last = tiles.length - 1;
  let anchor = from;
  for (let k = start; k <= last;) {
    let best = k;
    for (let j = k + 1, misses = 0; j <= last && misses < PULL_MISSES; j++) {
      if (lineClear(map, anchor, j === last ? end : centre(tiles[j]))) { best = j; misses = 0; } else misses++;
    }
    anchor = best === last ? end : centre(tiles[best]);
    turns.push({ p: anchor, i: best });
    k = best + 1;
  }
  return turns;
}

/** Minne polku oikeasti päättyy: maaliin tai sitä lähimpään saavutettavaan ruutuun. */
const pathEnd = (tiles: number[], from: Vec, goal: Vec): Vec => {
  const last = tiles.length > 0 ? tiles[tiles.length - 1] : tileOf(from);
  return last === tileOf(goal) ? goal : tiles.length > 0 ? centre(last) : from;
};

/** Reitti pisteiden kautta. Ryhmän viiva viedään lopuksi ryhmän määränpäähän eikä edustajan omaan paikkaan. */
function legs(map: Uint8Array, from: Vec, points: Vec[], dest: Vec): Vec[] {
  const out: Vec[] = [];
  let at = from;
  for (const goal of points) {
    const tiles = findPath(map, at, goal);
    const end = pathEnd(tiles, at, goal);
    for (const t of pull(map, at, tiles, 0, end)) out.push(t.p);
    at = end;
  }
  finish(map, from, out, points[points.length - 1], dest);
  return out;
}

function finish(map: Uint8Array, from: Vec, out: Vec[], slot: Vec, dest: Vec): void {
  const end = out[out.length - 1];
  if (!end || !sameTile(end, slot) || sameTile(end, dest)) return; // ei päästy perille, tai edustaja on jo keskellä
  const before = out[out.length - 2] ?? from;
  if (lineClear(map, before, dest)) out[out.length - 1] = dest; else if (lineClear(map, end, dest)) out.push(dest);
}

const withStart = (from: Vec, rest: Vec[]): Vec[] => (rest.length > 0 ? [vec(from), ...rest] : []);

/** Esikatselu: sama reitti, jonka joukko saisi oikeasta käskystä. Ei muuta mitään. */
export function previewRoute(b: Belief, map: Uint8Array, unitIds: number[], points: Vec[]): Vec[] {
  const group: Ghost[] = [];
  for (const id of new Set(unitIds)) {
    const g = b.ghosts.get(id);
    if (g && g.kind !== 'messenger') group.push(g);
  }
  if (group.length === 0 || points.length === 0) return [];
  const t = orderTargets(points, group, map);
  const rep = cluster(group, [])[0].rep;
  return withStart(rep, legs(map, rep, [...t.points.slice(0, -1), t.slots.get(rep.id)!], t.dest));
}

// ---- Ryhmät ----

/** Jakaa joukot lähekkäisiin ryhmiin, suurin ensin. Entinen edustaja säilyy, jotta viiva ei hypi. */
function cluster(units: Ghost[], previous: number[]): { rep: Ghost; members: Ghost[] }[] {
  const rest = units.slice().sort((a, b) => a.id - b.id);
  const out: { rep: Ghost; members: Ghost[] }[] = [];
  while (rest.length > 0) {
    let rep = rest[0], best = -1;
    for (const u of rest) {
      let n = 0;
      for (const o of rest) if (dist(u, o) <= CLUSTER_RADIUS) n++;
      const score = (u.live ? 1000 : 0) + (previous.includes(u.id) ? 500 : 0) + n;
      if (score > best) { best = score; rep = u; }
    }
    const members = rest.filter((u) => dist(u, rep) <= CLUSTER_RADIUS);
    for (const m of members) rest.splice(rest.indexOf(m), 1);
    out.push({ rep, members });
  }
  return out.sort((a, b) => b.members.length - a.members.length);
}

/** Pisteet, jotka viivalle kuuluvat: scoutin paluumatka vasta, kun se on kääntynyt kotiin. */
function shownPoints(a: ActiveOrder): Vec[] {
  const last = a.points.length - 1;
  return a.home && a.leg < last ? a.points.slice(a.leg, last) : a.points.slice(a.leg);
}
const homeward = (a: ActiveOrder): boolean => a.home && a.leg === a.points.length - 1;
const destOf = (a: ActiveOrder): Vec => (homeward(a) ? a.points[a.leg] : a.dest);

/** Tallentaa matkan sellaisena kuin se on nyt, kun yhteys katkeaa tai lähetti tapaa joukon. */
export function tripOf(w: World, u: Unit, from: Vec): Trip | null {
  const a = u.active;
  if (!a) return null;
  return { seq: a.seq, kind: a.kind, map: believedMap(w, u).slice(), from: vec(from), points: shownPoints(a).map(vec), dest: vec(destOf(a)), path: null };
}

// ---- Joka askel ----

export function updateRoutes(w: World, b: Belief): void {
  const c = b.routeCache;
  // Uusin vahvistamaton liikekäsky peittää vanhemman tiedon.
  const waiting = new Map<number, Belief['pending'][number]>();
  for (const p of b.pending) if (p.order.points.length > 0) for (const id of p.unitIds) waiting.set(id, p);

  const groups = new Map<string, { seq: number; kind: 'move' | 'attack'; confirmed: boolean; units: Ghost[] }>();
  let signature = '';
  for (const g of b.ghosts.values()) {
    const p = waiting.get(g.id);
    let key: string, seq: number, kind: 'move' | 'attack';
    if (p) { seq = p.order.seq; kind = p.order.kind === 'attack' ? 'attack' : 'move'; key = `?${seq}`; }
    else if (g.live) {
      const a = w.byId.get(g.id)?.active;
      if (!a) continue;
      seq = a.seq; kind = a.kind; key = homeward(a) ? `h${seq}` : `${seq}`;
    } else if (g.trip) { seq = g.trip.seq; kind = g.trip.kind; key = `${seq}`; }
    else continue;
    // Aseeton hyökkäyskäskyn saaja liikkuu samaa viivaa kuin muut.
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { seq, kind, confirmed: !p, units: [] }));
    if (kind === 'attack') group.kind = 'attack';
    group.units.push(g);
    signature += `${key}:${g.id}${g.live ? 'l' : ''},`;
  }

  if (signature !== c.signature || w.tick >= c.regroupAt) {
    const before = c.clusters;
    c.clusters = [];
    for (const [key, group] of groups) {
      for (const { rep, members } of cluster(group.units, before.filter((x) => x.key === key).map((x) => x.rep))) {
        const ids = members.map((m) => m.id);
        const same = before.find((x) => x.key === key && x.ids.length === ids.length && x.ids.every((id, i) => id === ids[i]));
        c.clusters.push({ key, seq: group.seq, kind: group.kind, confirmed: group.confirmed, rep: rep.id, ids: same ? same.ids : ids });
      }
    }
    c.signature = signature;
    c.regroupAt = w.tick + REGROUP_EVERY;
    const used = new Set(c.clusters.map((x) => x.rep));
    for (const id of c.live.keys()) if (!used.has(id)) c.live.delete(id);
    if (waiting.size === 0) c.planned.clear();
  }

  const routes: RouteView[] = [];
  for (const x of c.clusters) {
    const g = b.ghosts.get(x.rep)!;
    const path = !x.confirmed ? waitingPath(c, waiting.get(x.rep)!, g) : g.live ? livePath(w, c, w.byId.get(x.rep)!) : tripPath(g.trip!);
    if (path.length < 2) continue;
    // Muuttumaton reitti säilyy samana oliona, jotta piirto voi ohittaa sen.
    const old = b.routes.find((r) => r.path === path && r.unitIds === x.ids);
    routes.push(old ?? { kind: x.kind, path, unitIds: x.ids, confirmed: x.confirmed });
  }
  b.routes = routes;
}

function waitingPath(c: RouteCache, p: Belief['pending'][number], g: Ghost): Vec[] {
  const key = `${p.order.seq}/${g.id}/${g.x}/${g.y}`;
  let path = c.planned.get(key);
  if (!path) {
    const o = p.order;
    path = withStart(g, legs(o.chart, g, [...o.points.slice(0, -1), o.slots.get(g.id)!], o.dest));
    c.planned.set(key, path);
  }
  return path;
}

const tripPath = (t: Trip): Vec[] => (t.path ??= withStart(t.from, legs(t.map, t.from, t.points, t.dest)));

/** Yhteydessä olevan joukon jäljellä oleva reitti. Taitekohdat lasketaan uudestaan vain, kun polku vaihtuu. */
function livePath(w: World, c: RouteCache, u: Unit): Vec[] {
  const a = u.active!;
  const onWay = u.goal === a.points[a.leg]; // taistelun aikana polku vie muualle
  let plan = c.live.get(u.id);
  const fresh = plan !== undefined && plan.seq === a.seq && plan.leg === a.leg &&
    (!onWay || (plan.path === u.path && plan.length === u.path.length));
  if (!plan || !fresh) {
    const map = believedMap(w, u), points = shownPoints(a), dest = destOf(a);
    const tiles = onWay ? u.path : findPath(map, u, points[0]);
    const end = pathEnd(tiles, u, points[0]);
    const turns = pull(map, u, tiles, onWay ? Math.min(u.pathI, tiles.length) : 0, end);
    // Kun määränpää näkyy suoraan, pathI on jo polun lopussa: jäljellä on yksi suora.
    if (turns.length === 0 && tiles.length > 0) turns.push({ p: end, i: tiles.length - 1 });
    let tail: Vec[] = [];
    if (u.cut && onWay) tail = [];
    else if (points.length > 1) tail = legs(map, end, points.slice(1), dest);
    else if (turns.length > 0) {
      const out = turns.map((t) => t.p);
      finish(map, u, out, points[0], dest);
      turns[turns.length - 1].p = out[turns.length - 1];
      if (out.length > turns.length) tail = [out[turns.length]];
    }
    plan = { path: onWay ? u.path : null, length: tiles.length, leg: a.leg, seq: a.seq, turns, tail, at: 0 };
    c.live.set(u.id, plan);
  }
  if (onWay) plan.at = u.pathI; // taistelun aikana muistetaan, mihin asti oli kuljettu
  const out = [vec(u)];
  plan.turns.forEach((t, k) => { if (t.i >= plan.at || (k === plan.turns.length - 1 && plan.tail.length === 0)) out.push(t.p); });
  return out.concat(plan.tail);
}
