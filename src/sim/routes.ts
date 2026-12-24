// Pelaajalle piirrettävät reitit. Kaukaisen joukon reitti lasketaan vain siitä, mitä pelaaja tietää;
// yhteydessä olevan joukon reitti on sen oikea jäljellä oleva reitti.
import { unitOf, type Belief, type Ghost } from './belief';
import { iceCostOf } from './climate';
import { ICE_PATH_COST } from './data';
import { NO_FERRY } from './ferry';
import { believedMap, roughFor } from './movement';
import { canDo, orderTargets, withoutBuild } from './orders';
import { findPath, lineClear, type Way } from './path';
import { T, mapSizeOf, type BuildingKind, type RouteView, type Unqueue, type Vec } from './types';
import { wayOf } from './units';
import { dist, tileOf, vec, type Crossing, type Order, type Player, type Step, type Unit, type World } from './world';

/** Kävelijä kahlaa, kun sen oma paikka on rantavedessä: orderTargets antaa sellaisen vain niille, jotka saavat kahlata. */
const wayTo = (way: Way, map: Uint8Array, slot: Vec): Way => (way === 'walk' && map[tileOf(slot, mapSizeOf(map))] === T.WATER ? 'wade' : way);

const CLUSTER_RADIUS = 10;  // tätä lähempänä toisiaan olevat saavat yhteisen viivan
const REGROUP_EVERY = 20;
const PLANNED_MAX = 200;
const PULL_MISSES = 6;      // näin monta peräkkäistä ohilaukausta lopettaa oikaisun etsimisen

type Stop = RouteView['stops'][number];

/** Kaukaisen joukon viimeksi tiedetty vaihe. */
export interface Trip {
  id: string; kind: 'move' | 'attack'; way: Way;
  map: Uint8Array; from: Vec;
  points: Vec[]; dest: Vec; // points on tyhjä, kun työ on jo alkanut paikalla
  mined: Uint8Array | null; // laivan kiertämät miinaruudut
  stop: Stop;
  build?: { kind: BuildingKind; tiles: Vec[] }; // kaukaisen rakentajan vielä aloittamattomat paikat tästä vaiheesta
  over?: Crossing; // nousu lauttaan: matka jatkuu veden yli
  lift?: true; // autolautan purku (ferry.ts): käsin annetun purun lasti ei tottele laivan uutta käskyä
}

/** Yksi vaihe reitillä sen joukon kannalta, jota viiva edustaa. */
interface Part { id: string; kind: 'move' | 'attack'; way: Way; map: Uint8Array; points: Vec[]; dest: Vec; stop: Stop; mined: Uint8Array | null; over?: Crossing }

interface Turn { p: Vec; i: number } // i = solmun järjestysnumero polulla
interface LivePlan { path: number[] | null; length: number; key: string; leg: number; turns: Turn[]; tail: Vec[]; at: number; foe: boolean }
interface Cluster { key: string; kind: 'move' | 'attack'; confirmed: boolean; rep: number; ids: number[]; stops: Stop[]; sea: NonNullable<RouteView['sea']> }

export interface RouteCache {
  keys: string[]; ids: number[]; live0: boolean[]; // ketkä olivat matkalla viime askeleella ja millä käskyillä
  names: Map<number, { way: Way; first: string; queue: Step[]; length: number; key: string }>;
  far: Map<number, { trip: Trip | null; steps: Step[]; length: number; confirmed: boolean; way: Way; key: string }>; // sama kaukaisille joukoille
  regroupAt: number; clusters: Cluster[];
  live: Map<number, LivePlan>;
  planned: Map<string, Vec[]>; // reitit, jotka eivät muutu, ennen kuin pelaaja saa uutta tietoa
  mudVersion: number;
  iceCost: number;            // sulamisvaroituksen alkaessa ja loppuessa reitit lasketaan uudestaan
}
export const createRouteCache = (): RouteCache => ({ keys: [], ids: [], live0: [], names: new Map(), far: new Map(), regroupAt: 0, clusters: [], live: new Map(), planned: new Map(), mudVersion: -1, iceCost: 1 });

const centre = (t: number, N: number): Vec => ({ x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 });
const sameTile = (a: Vec, b: Vec, N: number): boolean => tileOf(a, N) === tileOf(b, N);

// ---- Reitin laskeminen ----

/** Suoristaa ruutupolun muutamaksi taitekohdaksi. */
function pull(map: Uint8Array, way: Way, from: Vec, tiles: number[], start: number, end: Vec, mud: Uint8Array | null = null): Turn[] {
  const N = mapSizeOf(map);
  const turns: Turn[] = [];
  const last = tiles.length - 1;
  let anchor = from;
  for (let k = start; k <= last;) {
    let best = k;
    const anchorInMud = mud !== null && mud[tileOf(anchor, N)] !== 0;
    for (let j = k + 1, misses = 0; j <= last && misses < PULL_MISSES; j++) {
      const target = j === last ? end : centre(tiles[j], N);
      const avoidMud = !anchorInMud && mud && mud[tileOf(target, N)] === 0 ? mud : null;
      if (lineClear(map, anchor, target, way, false, avoidMud)) { best = j; misses = 0; } else misses++;
    }
    anchor = best === last ? end : centre(tiles[best], N);
    turns.push({ p: anchor, i: best });
    k = best + 1;
  }
  return turns;
}

/** Minne polku oikeasti päättyy: maaliin tai sitä lähimpään saavutettavaan ruutuun. */
const pathEnd = (tiles: number[], from: Vec, goal: Vec, N: number): Vec => {
  const last = tiles.length > 0 ? tiles[tiles.length - 1] : tileOf(from, N);
  return last === tileOf(goal, N) ? goal : tiles.length > 0 ? centre(last, N) : from;
};

/** Reitti pisteiden kautta. Ryhmän viiva viedään lopuksi ryhmän määränpäähän eikä edustajan omaan paikkaan. */
function legs(map: Uint8Array, way: Way, from: Vec, points: Vec[], dest: Vec, mudMask: Uint8Array | null = null, iceCost = 1, mined: Uint8Array | null = null): Vec[] {
  const N = mapSizeOf(map);
  const out: Vec[] = [];
  if (points.length === 0) return out;
  const mud = way === 'sail' ? mined : mudMask && way !== 'fly' && way !== 'dig' ? mudMask : null;
  let at = from;
  for (const goal of points) {
    const tiles = findPath(map, at, goal, way, mud, iceCost);
    const end = pathEnd(tiles, at, goal, N);
    for (const t of pull(map, way, at, tiles, 0, end, mud)) out.push(t.p);
    at = end;
  }
  finish(map, way, from, out, points[points.length - 1], dest);
  return out;
}

/** Näin monelle jonon paikalle haetaan reitti kartalta. Loput piirretään suorina: koko jono lasketaan uudestaan aina, kun yksi vaihe
 *  valmistuu, ja satojen vaiheiden jono pysäyttäisi palvelimen joka kerta. */
const CHAIN_SEARCHES = 60;

/** Lauttamatka nousun p jälkeen. Purjehdusreitti muistetaan, sillä se pysyy samana, vaikka joukon oma polku vaihtuu. */
function sailed(c: RouteCache, p: Part): Vec[] {
  const o = p.over;
  if (!o) return [];
  const key = `lautta/${p.id}`;
  let path = c.planned.get(key);
  if (!path) c.planned.set(key, (path = [vec(o.pickup), ...(o.air ? [vec(o.drop)] : legs(p.map, 'sail', o.pickup, [o.drop], o.drop)), vec(o.land)]));
  return path;
}

/** Vaiheet peräkkäin yhtenä viivana ilman lähtöpistettä. */
function chain(c: RouteCache, from: Vec, parts: Part[], mudMask: Uint8Array | null = null, iceCost = 1): Vec[] {
  const out: Vec[] = [];
  let at = from, searched = 0;
  for (const p of parts) {
    if (searched >= CHAIN_SEARCHES) { out.push(...p.points.map(vec), ...(p.over ? [vec(p.over.pickup), vec(p.over.land)] : [])); at = out.at(-1) ?? at; continue; }
    searched += p.points.length;
    for (const q of legs(p.map, p.way, at, p.points, p.dest, mudMask, iceCost, p.mined)) out.push(q);
    out.push(...sailed(c, p));
    at = out.at(-1) ?? at;
  }
  return out;
}

function finish(map: Uint8Array, way: Way, from: Vec, out: Vec[], slot: Vec, dest: Vec): void {
  const N = mapSizeOf(map);
  const end = out[out.length - 1];
  if (!end || !sameTile(end, slot, N) || sameTile(end, dest, N)) return; // ei päästy perille, tai edustaja on jo keskellä
  const before = out[out.length - 2] ?? from;
  if (lineClear(map, before, dest, way)) out[out.length - 1] = dest; else if (lineClear(map, end, dest, way)) out.push(dest);
}

const withStart = (from: Vec, rest: Vec[]): Vec[] => (rest.length > 0 ? [vec(from), ...rest] : []);

/** Esikatselu: sama reitti, jonka joukko saisi oikeasta käskystä. Ei muuta mitään. thaw = jää on sulamassa, joten sitä kierretään. */
export function previewRoute(b: Belief, map: Uint8Array, unitIds: number[], points: Vec[], mudMask: Uint8Array | null = null, thaw = false, mined: Uint8Array | null = null, from?: Vec): Vec[] {
  const group: Ghost[] = [];
  for (const id of new Set(unitIds)) {
    const g = b.ghosts.get(id);
    if (g && ((g.kind !== 'messenger' && g.kind !== 'pigeon') || g.thrall)) group.push(from ? { ...g, ...from } : g);
  }
  if (group.length === 0 || points.length === 0) return [];
  const t = orderTargets(points, group, map, thaw);
  const rep = cluster(group, [])[0].rep;
  const slot = t.slots.get(rep.id)!, way = wayTo(wayOf(rep), map, slot);
  return withStart(rep, legs(map, way, rep, [...t.points.slice(0, -1), slot], t.dest, mudMask, thaw ? ICE_PATH_COST : 1, rep.kind === 'minelayer' ? null : mined));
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
      for (const o of rest) { const dx = u.x - o.x, dy = u.y - o.y; if (dx * dx + dy * dy <= CLUSTER_RADIUS * CLUSTER_RADIUS) n++; }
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

export const stopOf = (s: Step): Stop => ({
  at: vec(s.area ? s.area.center : s.ground ? s.points[s.points.length - 1] : s.dest), kind: s.kind,
  ...(s.kind === 'move' && s.fight ? { fight: true } : {}),
  ...(s.patrol ? { patrol: true } : {}),
  ...(s.kind === 'attack' && s.ground ? { ground: true } : {}),
  ...(s.area ? { areaRadius: s.area.radius, ...(s.area.resource ? { resource: s.area.resource } : {}) } : {}),
});
const lineKind = (s: Step): 'move' | 'attack' => (s.kind === 'attack' ? 'attack' : 'move');

/** Lauttamatka, joka seuraa vaihetta. Lauttaa turhaan odottaneet jatkavat ilman sitä. */
const overOf = (s: Step | null | undefined): { over?: Crossing } => (s?.over && s.ferry !== NO_FERRY ? { over: s.over } : {});
/** Vaiheen nimi reitin avaimessa: viiva lasketaan uudestaan, kun lautta jää tulematta. */
const nameOf = (s: Step): string => (s.over && s.ferry === NO_FERRY ? `${s.id}!` : s.id);

const partOf = (s: Step, g: Ghost): Part => {
  const slot = s.slots.get(g.id) ?? s.points[s.points.length - 1], way = wayOf(g);
  return {
    id: s.id, kind: lineKind(s), way: s.kind === 'move' || s.kind === 'attack' ? wayTo(way, s.chart, slot) : way, map: s.chart, points: [...s.points.slice(0, -1), slot],
    dest: s.dest, stop: stopOf(s), mined: g.kind === 'minelayer' ? null : s.mined ?? null, ...overOf(s),
  };
};

function buildOf(u: Unit): Trip['build'] {
  const b = u.build;
  if (!b || b.repair) return undefined;
  if (b.tiles) {
    const tiles = b.id === 0
      ? [{ x: b.x, y: b.y }, ...b.tiles.filter((t) => t.x !== b.x || t.y !== b.y).map(vec)]
      : b.tiles.filter((t) => t.x !== b.x || t.y !== b.y).map(vec);
    return tiles.length > 0 ? { kind: b.kind, tiles } : undefined;
  }
  return b.id === 0 ? { kind: b.kind, tiles: [{ x: b.x, y: b.y }] } : undefined;
}

/** Onko vaihe autolautan purku: matkustajien kutsuma tai heidän uusi kohteensa. */
export const lifts = (s: Step | null | undefined): boolean => !!s && !!(s.riders || s.ferried);

/** Tallentaa meneillään olevan vaiheen sellaisena kuin se on nyt, kun yhteys katkeaa tai lähetti tapaa joukon. */
export function tripOf(w: World, u: Unit, from: Vec): Trip | null {
  const a = u.active, s = u.current;
  const build = buildOf(u), extra = { ...(build ? { build } : {}), ...(lifts(s) ? { lift: true as const } : {}), ...overOf(s) };
  if (a) {
    return {
      id: s?.id ?? `h${a.seq}`, kind: a.kind, way: wayOf(u), map: believedMap(w, u).slice(), from: vec(from), points: a.points.slice(a.leg).map(vec), dest: vec(a.dest),
      stop: s ? stopOf(s) : { at: vec(a.dest), kind: 'move' }, mined: u.kind === 'minelayer' ? null : u.mined,
      ...extra,
    };
  }
  return s ? { id: s.id, kind: 'move', way: wayOf(u), map: s.chart, from: vec(from), points: [], dest: vec(from), stop: stopOf(s), mined: null, ...extra } : null;
}

/** Onko käsky muutakin kuin asetuksia tai tilannekysely. */
export const moves = (o: Order): boolean => o.kind === 'stop' || o.steps.length > 0;
/** Korvaako käsky joukon aiemmat vaiheet. */
export const replaces = (o: Order): boolean => moves(o) && !o.append && !o.first;

/** Viimeksi tiedetty vaihe takaisin jonon vaiheeksi, kun uusi käsky menee sen edelle. Kotimatkaan ei palata, ja keruu jatkuu itsestään. */
export function resumedTrip(g: Ghost): Step[] {
  const t = g.trip;
  if (!t || t.id.startsWith('h') || (t.stop.kind === 'gather' && !t.stop.areaRadius)) return [];
  const { stop, build } = t, points = t.points.length > 0 ? t.points : [vec(t.dest)], first = build?.tiles[0];
  return [{
    id: t.id, seq: Number(t.id.split('.')[0]), kind: stop.kind, points, dest: vec(t.dest), slots: new Map(), targetId: 0, chart: t.map, from: vec(t.from),
    ...(stop.fight ? { fight: true } : {}), ...(stop.patrol ? { patrol: true } : {}), ...(stop.ground ? { ground: true } : {}),
    ...(stop.areaRadius ? { area: { center: vec(stop.at), radius: stop.areaRadius, ...(stop.resource ? { resource: stop.resource } : {}) } } : {}),
    ...(build && first ? { site: { id: 0, kind: build.kind, x: first.x, y: first.y }, tiles: build.tiles } : {}),
  }];
}
/** Viimeksi tiedetty vaihe ilman jonosta poistettua rakennusta. null = vaiheessa ei ollut muuta. */
export function tripWithout(t: Trip | null, q: Unqueue): Trip | null {
  if (t?.build?.kind !== q.building) return t;
  const tiles = t.build.tiles.filter((s) => s.x !== q.x || s.y !== q.y);
  return tiles.length === t.build.tiles.length ? t : tiles.length > 0 ? { ...t, build: { ...t.build, tiles } } : null;
}

/**
 * Mitä pelaaja uskoo kaukaisen joukon tekevän: viimeksi tiedetyt vaiheet ja niiden päälle käskyt, jotka ovat vielä matkalla.
 * first = ensimmäinen vaihe on jo käynnissä (tai alkaa heti, kun käsky saapuu).
 */
function believed(b: Belief, g: Ghost): { trip: Trip | null; steps: Step[]; confirmed: boolean } {
  let trip = g.trip, steps = g.queue, confirmed = true;
  for (const p of b.pending) {
    if (!p.unitIds.includes(g.id)) continue;
    if (p.order.unqueue) {
      const t = tripWithout(trip, p.order.unqueue), left = withoutBuild(steps, p.order.unqueue);
      if (t === trip && left.length === steps.length && left.every((s, i) => s === steps[i])) continue;
      trip = t; steps = left; confirmed = false;
    }
    if (!moves(p.order)) continue;
    let mine = p.order.steps.filter((s) => canDo(g.kind, s));
    for (const q of g.unqueued ?? []) if (q.seq > p.order.seq) mine = withoutBuild(mine, q);
    if (p.order.first) {
      if (mine.length === 0) continue;
      steps = [...mine, ...(trip === g.trip ? resumedTrip(g) : []), ...steps];
      trip = null;
    } else if (p.order.append) {
      if (mine.length === 0) continue;
      steps = [...steps, ...mine];
      if (trip?.id.startsWith('h') || (!trip?.stop.areaRadius && trip?.stop.kind === 'gather') || trip?.stop.kind === 'follow') trip = null; // kotimatka, keruu ja seuranta väistyvät heti
    } else {
      if (mine.length === 0) continue; // seis näkyy vasta, kun siitä kuullaan
      trip = null;
      steps = mine;
    }
    confirmed = false;
  }
  return { trip, steps, confirmed };
}

/** Kaukaisen joukon uskotut aktiiviset ja jonossa olevat vaiheet (ml. matkalla olevat käskyt). */
export function believedSteps(b: Belief, g: Ghost): { trip: Trip | null; steps: Step[] } {
  const { trip, steps } = believed(b, g);
  return { trip, steps };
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
    const u = unitOf(w, b, g.id);
    if (!u || (!u.active && !(u.current && u.queue.length > 0))) return null;
    const a = u.active, s = u.current;
    const shore = !a && s?.kind === 'board' && s.ferry !== undefined ? s.slots.get(u.id) ?? s.dest : null; // autolautan odotuspaikka rannassa
    const now: Part = {
      id: s?.id ?? `h${a!.seq}`, kind: a?.kind ?? 'move', way: wayOf(u), map: u.active?.home ? u.nav : u.claimed, points: a ? a.points.slice(a.leg) : shore ? [vec(shore)] : [], dest: a?.dest ?? shore ?? u,
      stop: s ? stopOf(s) : { at: vec(a!.dest), kind: 'move' }, mined: u.kind === 'minelayer' ? null : u.mined, ...overOf(s),
    };
    return { parts: [now, ...u.queue.map((q) => partOf(q, g))], from: g, confirmed: true };
  }
  const { trip, steps, confirmed } = believed(b, g);
  if (!trip && confirmed) return null; // jouten, keruussa tai esteellä
  if (trip && trip.points.length === 0 && steps.length === 0) return null;
  const parts = steps.map((s) => partOf(s, g));
  if (trip) parts.unshift({ ...trip });
  return parts.length > 0 ? { parts, from: trip ? trip.from : g, confirmed } : null;
}

const firstKind = (w: World, b: Belief, g: Ghost): 'move' | 'attack' => (g.live ? unitOf(w, b, g.id)!.active?.kind ?? 'move' : lineOf(w, b, g)!.parts[0].kind);

/** Samoja vaiheita tekevät saavat saman avaimen. null = ei reittiä. Vastaa aina lineOf-funktion tulosta, mutta on halvempi. */
function keyOf(w: World, b: Belief, g: Ghost): string | null {
  const way = wayOf(g);
  if (!g.live) {
    const { trip, steps, confirmed } = believed(b, g);
    if (trip ? trip.points.length === 0 && steps.length === 0 : confirmed || steps.length === 0) return null;
    const known = b.routeCache.far.get(g.id);
    if (known && known.trip === trip && known.steps === steps && known.length === steps.length && known.confirmed === confirmed && known.way === way) return known.key;
    let key = (confirmed ? '' : '?') + way;
    if (trip) key += ' ' + trip.id;
    for (const s of steps) key += ' ' + nameOf(s);
    b.routeCache.far.set(g.id, { trip, steps, length: steps.length, confirmed, way, key });
    return key;
  }
  const u = unitOf(w, b, g.id);
  if (!u || (!u.active && !(u.current && u.queue.length > 0))) return null;
  const first = u.current ? nameOf(u.current) : `h${u.active!.seq}`, names = b.routeCache.names;
  const old = names.get(g.id);
  if (old && old.way === way && old.first === first && old.queue === u.queue && old.length === u.queue.length) return old.key;
  const key = [way, first, ...u.queue.map(nameOf)].join(' ');
  names.set(g.id, { way, first, queue: u.queue, length: u.queue.length, key }); // jonoon vain lisätään tai siitä otetaan, joten pituus riittää
  return key;
}

export function updateRoutes(w: World, b: Belief): void {
  if (!routesSeen(w, w.players[b.me])) return;
  const c = b.routeCache;
  if (c.mudVersion !== w.climate.mudVersion || c.iceCost !== iceCostOf(w)) {
    c.mudVersion = w.climate.mudVersion;
    c.iceCost = iceCostOf(w);
    c.live.clear();
    c.planned.clear();
  }
  const keys: string[] = [], ids: number[] = [], live0: boolean[] = [];
  for (const g of b.ghosts.values()) {
    const key = keyOf(w, b, g);
    if (key !== null) { keys.push(key); ids.push(g.id); live0.push(g.live); }
  }
  const same = keys.length === c.keys.length && keys.every((k, i) => k === c.keys[i] && ids[i] === c.ids[i] && live0[i] === c.live0[i]);

  if (!same || w.tick >= c.regroupAt) {
    const before = c.clusters;
    c.clusters = [];
    const groups = new Map<string, Ghost[]>();
    keys.forEach((key, i) => {
      const units = groups.get(key), g = b.ghosts.get(ids[i])!;
      if (units) units.push(g); else groups.set(key, [g]);
    });
    for (const [key, units] of groups) {
      for (const { rep, members } of cluster(units, before.filter((x) => x.key === key).map((x) => x.rep))) {
        const ids = members.map((m) => m.id);
        const same = before.find((x) => x.key === key && x.ids.length === ids.length && x.ids.every((id, i) => id === ids[i]));
        const line = lineOf(w, b, rep)!;
        // Aseeton hyökkäyskäskyn saaja liikkuu samaa viivaa kuin muut.
        const kind = members.some((m) => firstKind(w, b, m) === 'attack') ? 'attack' : 'move';
        c.clusters.push({ key, kind, confirmed: line.confirmed, rep: rep.id, ids: same ? same.ids : ids, stops: same ? same.stops : line.parts.map((p) => p.stop), sea: line.parts.flatMap((p) => (p.over ? [{ from: p.over.pickup, to: p.over.land }] : [])) });
      }
    }
    c.keys = keys; c.ids = ids; c.live0 = live0;
    if (c.names.size > 2 * b.ghosts.size + 50) c.names.clear();
    if (c.far.size > 2 * b.ghosts.size + 50) c.far.clear();
    c.regroupAt = w.tick + REGROUP_EVERY;
    const used = new Set(c.clusters.map((x) => x.rep));
    for (const id of c.live.keys()) if (!used.has(id)) c.live.delete(id);
    if (c.planned.size > PLANNED_MAX) c.planned.clear();
  }

  const routes: RouteView[] = [];
  for (const x of c.clusters) {
    const g = b.ghosts.get(x.rep)!, line = lineOf(w, b, g)!;
    const u = g.live ? unitOf(w, b, x.rep)! : null;
    const path = u?.active ? livePath(w, c, u, x.key, line) : stillPath(w, c, x, line);
    if (path.length < 2) continue;
    // Muuttumaton reitti säilyy samana oliona, jotta piirto voi ohittaa sen.
    const old = b.routes.find((r) => r.path === path && r.unitIds === x.ids);
    routes.push(old ?? { kind: x.kind, path, unitIds: x.ids, stops: x.stops, confirmed: x.confirmed, ...(x.sea.length > 0 ? { sea: x.sea } : {}) });
  }
  b.routes = routes;
}

/**
 * Näkeekö joku pelaajan reitit. Reitit ovat vain näkymää varten: simulaatio ja tekoäly eivät lue niitä. Tekoälyn (MatchSetup:n bot)
 * reitit näkee vain ihminen, jonka perijä se on, tai FFA:sta pudonnut ihminen, joka voi seurata sitä. Ehto riippuu vain ottelun
 * tilasta, joten oikea ottelu ja sen uudelleentoisto laskevat reitit samoilla askelilla.
 */
export function routesSeen(w: World, p: Player): boolean {
  if (!p.bot) return true;
  for (const o of w.players) if (!o.bot && o.control === 'seat' && (o.heir === p.id || (w.ffa && (o.eliminated || o.left)))) return true;
  return false;
}

/** Reitti, joka ei muutu, ennen kuin pelaaja saa uutta tietoa. */
function stillPath(w: World, c: RouteCache, x: Cluster, line: Line): Vec[] {
  const key = `${x.key}/${x.rep}/${line.from.x}/${line.from.y}`;
  let path = c.planned.get(key);
  const mudMask = w.climate.mudActive ? w.climate.mudMask : null;
  if (!path) c.planned.set(key, (path = withStart(line.from, chain(c, line.from, line.parts, mudMask, c.iceCost))));
  return path;
}

/** Yhteydessä olevan joukon jäljellä oleva reitti. Taitekohdat lasketaan uudestaan vain, kun polku tai jono vaihtuu. */
function livePath(w: World, c: RouteCache, u: Unit, key: string, line: Line): Vec[] {
  const a = u.active!;
  const foe = strikesAt(w, u);
  // Taistelun aikana polku vie muualle kuin käskyn pisteeseen. Klikatun kohteen luo kävelevän polku on silti sen oikea reitti.
  const onWay = u.goal !== null && (u.goal === a.points[a.leg] || foe !== null);
  let plan = c.live.get(u.id);
  const fresh = plan !== undefined && plan.key === key && plan.leg === a.leg && plan.foe === (foe !== null) &&
    (!onWay || (plan.path === u.path && plan.length === u.path.length));
  if (!plan || !fresh) {
    const map = believedMap(w, u), points = line.parts[0].points, dest = a.dest;
    const way = wayOf(u), mud = roughFor(w, u, way), mined = line.parts[0].mined;
    const mudMask = w.climate.mudActive ? w.climate.mudMask : null;
    const to = foe && u.goal ? u.goal : points[0];
    // Perillä taisteleva ei kulje enää minnekään: haku kiertäisi sillan kautta tai tuntemattomien ruutujen yli kohteeseen, jota jo lyödään.
    const tiles = onWay ? u.path : foe ? [] : findPath(map, u, to, way, mud, c.iceCost);
    const end = pathEnd(tiles, u, to, w.mapSize);
    const turns = pull(map, way, u, tiles, onWay ? Math.min(u.pathI, tiles.length) : 0, end, mud);
    // Kun määränpää näkyy suoraan, pathI on jo polun lopussa: jäljellä on yksi suora.
    if (turns.length === 0 && tiles.length > 0) turns.push({ p: end, i: tiles.length - 1 });
    let tail: Vec[] = [];
    if (!u.cut || !onWay) {
      // Kohdetta lyövän seuraava vaihe alkaa siitä, missä joukko seisoo: laivan tai joen takaisen kohteen luota ei pääsisi kävellen.
      if (!foe && points.length > 1) tail = legs(map, way, end, points.slice(1), dest, mudMask, c.iceCost, mined);
      else if (!foe && turns.length > 0) {
        const out = turns.map((t) => t.p);
        finish(map, way, u, out, points[0], dest);
        turns[turns.length - 1].p = out[turns.length - 1];
        if (out.length > turns.length) tail = [out[turns.length]];
      }
      const rest = line.parts.slice(1).map((p) => (p.map === u.claimed ? { ...p, map } : p));
      if (!foe) tail = tail.concat(sailed(c, line.parts[0]));
      tail = tail.concat(chain(c, tail.at(-1) ?? turns.at(-1)?.p ?? u, rest, mudMask, c.iceCost));
    }
    plan = { path: onWay ? u.path : null, length: tiles.length, leg: a.leg, key, turns, tail, at: 0, foe: foe !== null };
    c.live.set(u.id, plan);
  }
  if (onWay) plan.at = u.pathI; // taistelun aikana muistetaan, mihin asti oli kuljettu
  const out = [vec(u)];
  if (!foe || u.goal) plan.turns.forEach((t, k) => { if (t.i >= plan.at || k === plan.turns.length - 1) out.push(t.p); });
  if (foe) out.push(vec(foe));
  return out.concat(plan.tail);
}

/** Kohta, johon perille ehtineen hyökkääjän viiva vedetään: klikattu kohde, jonka kimpussa se on, tai kahlaajalla hyökkäysalue. null = tavallinen reitti. */
function strikesAt(w: World, u: Unit): Vec | null {
  const a = u.active!;
  if (a.kind !== 'attack' || !a.onsite || u.target === 0) return null;
  if (a.targetId !== 0) return u.target === a.targetId ? w.byId.get(u.target) ?? null : null;
  return u.wading ? a.points[a.leg] ?? null : null;
}
