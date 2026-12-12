// Pelaajalle piirrettävät reitit. Kaukaisen joukon reitti lasketaan vain siitä, mitä pelaaja tietää;
// yhteydessä olevan joukon reitti on sen oikea jäljellä oleva reitti.
import type { Belief, Ghost } from './belief';
import { believedMap } from './movement';
import { canDo, orderTargets } from './orders';
import { findPath, lineClear } from './path';
import { MAP_SIZE, type RouteView, type Vec } from './types';
import { dist, tileOf, vec, type Order, type Step, type Unit, type World } from './world';

const CLUSTER_RADIUS = 10;  // tätä lähempänä toisiaan olevat saavat yhteisen viivan
const REGROUP_EVERY = 20;
const PLANNED_MAX = 200;
const PULL_MISSES = 6;      // näin monta peräkkäistä ohilaukausta lopettaa oikaisun etsimisen

type Stop = RouteView['stops'][number];

/** Kaukaisen joukon viimeksi tiedetty vaihe. */
export interface Trip {
  id: string; kind: 'move' | 'attack';
  map: Uint8Array; from: Vec;
  points: Vec[]; dest: Vec; // points on tyhjä, kun työ on jo alkanut paikalla
  stop: Stop;
}

/** Yksi vaihe reitillä sen joukon kannalta, jota viiva edustaa. */
interface Part { id: string; kind: 'move' | 'attack'; map: Uint8Array; points: Vec[]; dest: Vec; stop: Stop }

interface Turn { p: Vec; i: number } // i = solmun järjestysnumero polulla
interface LivePlan { path: number[] | null; length: number; key: string; leg: number; turns: Turn[]; tail: Vec[]; at: number }
interface Cluster { key: string; kind: 'move' | 'attack'; confirmed: boolean; rep: number; ids: number[]; stops: Stop[] }

export interface RouteCache {
  signature: string; regroupAt: number; clusters: Cluster[];
  live: Map<number, LivePlan>;
  planned: Map<string, Vec[]>; // reitit, jotka eivät muutu, ennen kuin pelaaja saa uutta tietoa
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
  if (points.length === 0) return out;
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

/** Vaiheet peräkkäin yhtenä viivana ilman lähtöpistettä. */
function chain(from: Vec, parts: Part[]): Vec[] {
  const out: Vec[] = [];
  let at = from;
  for (const p of parts) {
    for (const q of legs(p.map, at, p.points, p.dest)) out.push(q);
    at = out.at(-1) ?? at;
  }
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

// ---- Vaiheet ----

export const stopOf = (s: Step): Stop => ({ at: vec(s.dest), kind: s.kind, ...(s.kind === 'move' && s.fight ? { fight: true } : {}) });
const lineKind = (s: Step): 'move' | 'attack' => (s.kind === 'attack' ? 'attack' : 'move');

const partOf = (s: Step, unitId: number): Part => ({
  id: s.id, kind: lineKind(s), map: s.chart, points: [...s.points.slice(0, -1), s.slots.get(unitId) ?? s.points[s.points.length - 1]], dest: s.dest, stop: stopOf(s),
});

/** Tallentaa meneillään olevan vaiheen sellaisena kuin se on nyt, kun yhteys katkeaa tai lähetti tapaa joukon. */
export function tripOf(w: World, u: Unit, from: Vec): Trip | null {
  const a = u.active, s = u.current;
  if (a) {
    return {
      id: s?.id ?? `h${a.seq}`, kind: a.kind, map: believedMap(w, u).slice(), from: vec(from), points: a.points.slice(a.leg).map(vec), dest: vec(a.dest),
      stop: s ? stopOf(s) : { at: vec(a.dest), kind: 'move' },
    };
  }
  return s ? { id: s.id, kind: 'move', map: s.chart, from: vec(from), points: [], dest: vec(from), stop: stopOf(s) } : null;
}

/** Onko käsky muutakin kuin asetuksia tai tilannekysely. */
export const moves = (o: Order): boolean => o.kind === 'stop' || o.steps.length > 0;

/**
 * Mitä pelaaja uskoo kaukaisen joukon tekevän: viimeksi tiedetyt vaiheet ja niiden päälle käskyt, jotka ovat vielä matkalla.
 * first = ensimmäinen vaihe on jo käynnissä (tai alkaa heti, kun käsky saapuu).
 */
function believed(b: Belief, g: Ghost): { trip: Trip | null; steps: Step[]; confirmed: boolean } {
  let trip = g.trip, steps = g.queue, confirmed = true;
  for (const p of b.pending) {
    if (!p.unitIds.includes(g.id) || !moves(p.order)) continue;
    const mine = p.order.steps.filter((s) => canDo(g.kind, s));
    if (p.order.append) {
      if (mine.length === 0) continue;
      steps = [...steps, ...mine];
      if (trip?.id.startsWith('h') || trip?.stop.kind === 'gather') trip = null; // kotimatka ja keruu väistyvät heti
    } else {
      if (mine.length === 0) continue; // seis näkyy vasta, kun siitä kuullaan
      trip = null;
      steps = mine;
    }
    confirmed = false;
  }
  return { trip, steps, confirmed };
}

/** Vaiheet nykyisen jälkeen sen mukaan, mitä pelaaja tietää. */
export function queueOf(b: Belief, g: Ghost): Step[] {
  if (g.live) return g.queue;
  const { trip, steps, confirmed } = believed(b, g);
  return trip || confirmed ? steps : steps.slice(1); // jouten oleva joukko aloittaa ensimmäisen heti
}

// ---- Joka askel ----

interface Line { parts: Part[]; from: Vec; confirmed: boolean }

/** Reitti, joka joukolle kuuluu juuri nyt, tai null. */
function lineOf(w: World, b: Belief, g: Ghost): Line | null {
  if (g.live) {
    const u = w.byId.get(g.id);
    if (!u || (!u.active && !(u.current && u.queue.length > 0))) return null;
    const a = u.active, s = u.current;
    const now: Part = {
      id: s?.id ?? `h${a!.seq}`, kind: a?.kind ?? 'move', map: u.claimed, points: a ? a.points.slice(a.leg) : [], dest: a?.dest ?? u,
      stop: s ? stopOf(s) : { at: vec(a!.dest), kind: 'move' },
    };
    return { parts: [now, ...u.queue.map((q) => partOf(q, u.id))], from: g, confirmed: true };
  }
  const { trip, steps, confirmed } = believed(b, g);
  if (!trip && confirmed) return null; // jouten, keruussa tai esteellä
  if (trip && trip.points.length === 0 && steps.length === 0) return null;
  const parts = steps.map((s) => partOf(s, g.id));
  if (trip) parts.unshift({ ...trip });
  return parts.length > 0 ? { parts, from: trip ? trip.from : g, confirmed } : null;
}

export function updateRoutes(w: World, b: Belief): void {
  const c = b.routeCache;
  const groups = new Map<string, { lines: Map<number, Line>; units: Ghost[] }>();
  let signature = '';
  for (const g of b.ghosts.values()) {
    const line = lineOf(w, b, g);
    if (!line) continue;
    const key = (line.confirmed ? '' : '?') + line.parts.map((p) => p.id).join(' ');
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { lines: new Map(), units: [] }));
    group.units.push(g);
    group.lines.set(g.id, line);
    signature += `${key}:${g.id}${g.live ? 'l' : ''},`;
  }

  if (signature !== c.signature || w.tick >= c.regroupAt) {
    const before = c.clusters;
    c.clusters = [];
    for (const [key, group] of groups) {
      for (const { rep, members } of cluster(group.units, before.filter((x) => x.key === key).map((x) => x.rep))) {
        const ids = members.map((m) => m.id);
        const same = before.find((x) => x.key === key && x.ids.length === ids.length && x.ids.every((id, i) => id === ids[i]));
        const line = group.lines.get(rep.id)!;
        // Aseeton hyökkäyskäskyn saaja liikkuu samaa viivaa kuin muut.
        const kind = members.some((m) => group.lines.get(m.id)!.parts[0].kind === 'attack') ? 'attack' : 'move';
        c.clusters.push({ key, kind, confirmed: line.confirmed, rep: rep.id, ids: same ? same.ids : ids, stops: same ? same.stops : line.parts.map((p) => p.stop) });
      }
    }
    c.signature = signature;
    c.regroupAt = w.tick + REGROUP_EVERY;
    const used = new Set(c.clusters.map((x) => x.rep));
    for (const id of c.live.keys()) if (!used.has(id)) c.live.delete(id);
    if (c.planned.size > PLANNED_MAX) c.planned.clear();
  }

  const routes: RouteView[] = [];
  for (const x of c.clusters) {
    const g = b.ghosts.get(x.rep)!, line = groups.get(x.key)!.lines.get(x.rep)!;
    const u = g.live ? w.byId.get(x.rep)! : null;
    const path = u?.active ? livePath(w, c, u, x.key, line) : stillPath(c, x, line);
    if (path.length < 2) continue;
    // Muuttumaton reitti säilyy samana oliona, jotta piirto voi ohittaa sen.
    const old = b.routes.find((r) => r.path === path && r.unitIds === x.ids);
    routes.push(old ?? { kind: x.kind, path, unitIds: x.ids, stops: x.stops, confirmed: x.confirmed });
  }
  b.routes = routes;
}

/** Reitti, joka ei muutu, ennen kuin pelaaja saa uutta tietoa. */
function stillPath(c: RouteCache, x: Cluster, line: Line): Vec[] {
  const key = `${x.key}/${x.rep}/${line.from.x}/${line.from.y}`;
  let path = c.planned.get(key);
  if (!path) c.planned.set(key, (path = withStart(line.from, chain(line.from, line.parts))));
  return path;
}

/** Yhteydessä olevan joukon jäljellä oleva reitti. Taitekohdat lasketaan uudestaan vain, kun polku tai jono vaihtuu. */
function livePath(w: World, c: RouteCache, u: Unit, key: string, line: Line): Vec[] {
  const a = u.active!;
  const onWay = u.goal === a.points[a.leg]; // taistelun aikana polku vie muualle
  let plan = c.live.get(u.id);
  const fresh = plan !== undefined && plan.key === key && plan.leg === a.leg &&
    (!onWay || (plan.path === u.path && plan.length === u.path.length));
  if (!plan || !fresh) {
    const map = believedMap(w, u), points = line.parts[0].points, dest = a.dest;
    const tiles = onWay ? u.path : findPath(map, u, points[0]);
    const end = pathEnd(tiles, u, points[0]);
    const turns = pull(map, u, tiles, onWay ? Math.min(u.pathI, tiles.length) : 0, end);
    // Kun määränpää näkyy suoraan, pathI on jo polun lopussa: jäljellä on yksi suora.
    if (turns.length === 0 && tiles.length > 0) turns.push({ p: end, i: tiles.length - 1 });
    let tail: Vec[] = [];
    if (u.cut && onWay) tail = [];
    else {
      if (points.length > 1) tail = legs(map, end, points.slice(1), dest);
      else if (turns.length > 0) {
        const out = turns.map((t) => t.p);
        finish(map, u, out, points[0], dest);
        turns[turns.length - 1].p = out[turns.length - 1];
        if (out.length > turns.length) tail = [out[turns.length]];
      }
      const rest = line.parts.slice(1).map((p) => (p.map === u.claimed ? { ...p, map } : p));
      tail = tail.concat(chain(tail.at(-1) ?? turns.at(-1)?.p ?? u, rest));
    }
    plan = { path: onWay ? u.path : null, length: tiles.length, leg: a.leg, key, turns, tail, at: 0 };
    c.live.set(u.id, plan);
  }
  if (onWay) plan.at = u.pathI; // taistelun aikana muistetaan, mihin asti oli kuljettu
  const out = [vec(u)];
  plan.turns.forEach((t, k) => { if (t.i >= plan.at || k === plan.turns.length - 1) out.push(t.p); });
  return out.concat(plan.tail);
}
