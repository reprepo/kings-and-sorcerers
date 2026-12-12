// Vaiheen 1 asetelma: joukot paikoilleen ja neljännen scoutin valmiiksi väärennetty piirros.
import { drawDisc, emptyChart } from './chart';
import { addGhost, createBelief, observe, say, type Belief } from './belief';
import type { Patrol } from './enemy';
import { forge, type Edit } from './forge';
import { generateMap, type BridgeSite } from './mapgen';
import { makeOrder, receiveOrder } from './orders';
import { findPath, slotsAround } from './path';
import { Rng } from './rng';
import { tripOf, updateRoutes } from './routes';
import { BASE_RADIUS, MAP_SIZE, T, TPS, type Chart, type Team, type UnitKind, type Vec } from './types';
import { STATS, isSoldier } from './units';
import { addUnit, dist, tileOf, vec, type Unit, type World } from './world';

const START_CHART_RADIUS = 13;
const SAFE_FROM_BASE = 24;   // partiot eivät tule tätä lähemmäs pelaajan linnaa
const FAKE_ARMY: UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'archer', 'archer', 'archer', 'archer'];
// Voimat on säädetty niin, että sillan valinnalla on väliä: ks. tests/game.test.ts, tasapaino.
const BASE_GUARDS: UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'archer', 'archer', 'archer', 'archer', 'archer'];
const BRIDGE_GUARDS: UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'archer', 'archer', 'archer', 'archer'];
const PATROL: UnitKind[] = ['swordsman', 'swordsman', 'archer'];

/** Mitä piirroksessa valehdeltiin. Kerrotaan vasta lopuksi. */
export interface Deception { fakeBridgeTiles: number[]; fakeMarks: Vec[]; removedMarks: number }

export interface Scenario { world: World; belief: Belief; patrols: Patrol[]; deception: Deception }

export function createScenario(seed: string): Scenario {
  const map = generateMap(seed);
  const rng = new Rng(`${seed}/ottelu`);
  const w: World = {
    tick: 0, rng, terrain: map.terrain, bases: [map.playerBase, map.enemyBase],
    commanders: [null!, null!], units: [], byId: new Map(), nextId: 1, nextSeq: 1, hits: [], fallen: [], scoutHomes: [],
  };
  const chart = emptyChart();
  drawDisc(chart, w.terrain, map.playerBase.x, map.playerBase.y, START_CHART_RADIUS, 0);

  // Pelaaja
  const chief = placeCommander(w, 0, chart.terrain.slice());
  chief.stance = 'whenAttacked';
  w.scoutHomes = scoutHomes(w, chief);
  placeSquad(w, 0, inFront(w, 0, 4), [...Array<UnitKind>(10).fill('swordsman'), ...Array<UnitKind>(6).fill('archer')], chart);
  for (let i = 0; i < 3; i++) {
    const s = addUnit(w, 0, 'scout', w.scoutHomes[i], chart.terrain.slice());
    s.sketch = emptyChart();
  }

  // Vihollinen
  const fake = map.sites.find((s) => !s.real)!;
  const real = map.sites.filter((s) => s.real).sort((a, b) => dist(a.near, fake.near) - dist(b.near, fake.near));
  const surveyed = real[0];
  const guarded = real[rng.int(0, real.length - 1)];
  placeCommander(w, 1, w.terrain).rooted = true;
  placeSquad(w, 1, inFront(w, 1, 3), BASE_GUARDS, null);
  placeSquad(w, 1, guarded.far, BRIDGE_GUARDS, null);
  const fakeIds = FAKE_ARMY.map(() => w.nextId++);
  const patrols = placePatrols(w, fake, guarded, real.find((s) => s !== guarded)!);

  // Neljäs scout ja sen piirros
  const { scout, deception } = returningScout(w, fake, surveyed, fakeIds);

  const belief = createBelief(chart);
  const ghost = addGhost(belief, scout, false, 0);
  ghost.route = [{ seq: scout.orderSeq, chart: scout.claimed, points: [vec(w.bases[0])] }];
  ghost.trip = tripOf(w, scout, scout);
  say(w, belief, 'Yksi scout on palaamassa tukikohtaan piirroksen kanssa.', 'info');
  observe(w, belief);
  updateRoutes(w, belief);
  return { world: w, belief, patrols, deception };
}

/** Suunta omasta linnasta vihollisen linnaan. */
function forward(w: World, team: Team): Vec {
  const a = w.bases[team], b = w.bases[team === 0 ? 1 : 0], d = dist(a, b);
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}

function inFront(w: World, team: Team, steps: number): Vec {
  const c = w.commanders[team], f = forward(w, team);
  return { x: c.x + f.x * steps, y: c.y + f.y * steps };
}

/** Pääkomentaja seisoo linnan edessä vihollisen puolella. */
function placeCommander(w: World, team: Team, nav: Uint8Array): Unit {
  const base = w.bases[team], f = forward(w, team);
  const spots = slotsAround(w.terrain, base, 24).filter((s) => dist(s, base) < 3);
  const along = (s: Vec): number => (s.x - base.x) * f.x + (s.y - base.y) * f.y;
  const at = spots.reduce((a, b) => (along(b) > along(a) + 1e-9 ? b : a));
  const u = addUnit(w, team, 'commander', at, nav);
  w.commanders[team] = u;
  return u;
}

/** Scoutien paikat linnan takana, aina luovutusetäisyydellä. */
function scoutHomes(w: World, chief: Unit): Vec[] {
  const base = w.bases[0], f = forward(w, 0);
  const along = (s: Vec): number => (s.x - base.x) * f.x + (s.y - base.y) * f.y;
  return slotsAround(w.terrain, base, 60)
    .filter((s) => dist(s, base) < BASE_RADIUS - 1 && dist(s, chief) > 2)
    .sort((a, b) => along(a) - along(b) || a.x - b.x)
    .slice(0, 6);
}

/** slotsAround toistaa paikkoja, jos alue on ahdas. Alkuasetelmaan kelpaa jokainen vain kerran. */
const distinctSlots = (terrain: Uint8Array, at: Vec, count: number): Vec[] =>
  slotsAround(terrain, at, count).filter((s, i, all) => all.findIndex((o) => o.x === s.x && o.y === s.y) === i);

/** Sijoittaa ryhmän pisteen ympärille, miekkamiehet eteen. */
function placeSquad(w: World, team: Team, at: Vec, kinds: UnitKind[], chart: Chart | null): Unit[] {
  const f = forward(w, team);
  const spots = distinctSlots(w.terrain, at, kinds.length * 2 + 4)
    .filter((s) => !w.units.some((u) => dist(u, s) < 0.9))
    .slice(0, kinds.length)
    .sort((a, b) => (b.x - a.x) * f.x + (b.y - a.y) * f.y || a.x - b.x);
  return kinds.map((kind, i) => addUnit(w, team, kind, spots[i] ?? at, chart ? chart.terrain.slice() : w.terrain));
}

/** Partiot eivät pysähdy vartioidulle sillalle, jotta voimat eivät kasaannu sinne. */
function placePatrols(w: World, fake: BridgeSite, guarded: BridgeSite, free: BridgeSite): Patrol[] {
  const sec = TPS;
  // Kohta, joka on pelaajan puolella mutta kaukana linnasta.
  const outpost = (s: BridgeSite): Vec => {
    const base = w.bases[0], d = dist(s.near, base), step = Math.max(0, Math.min(7, d - SAFE_FROM_BASE)) / d;
    return { x: s.near.x + (base.x - s.near.x) * step, y: s.near.y + (base.y - s.near.y) * step };
  };
  const keep = w.bases[1];
  const inland: Vec = { x: (guarded.far.x + keep.x) / 2, y: (guarded.far.y + keep.y) / 2 };
  const routes: { at: Vec; rest: number }[][] = [
    // Pysyy omalla puolella: väärän sillan ranta ja sisämaa.
    [{ at: fake.far, rest: 12 * sec }, { at: inland, rest: 10 * sec }],
    // Käy välillä vartioimattoman sillan yli.
    [{ at: inFront(w, 1, 12), rest: 45 * sec }, { at: free.far, rest: 15 * sec }, { at: outpost(free), rest: 12 * sec }, { at: free.far, rest: 20 * sec }],
  ];
  return routes.map((stops) => ({ ids: placeSquad(w, 1, stops[0].at, PATROL, null).map((u) => u.id), stops, i: 0, waitUntil: 0 }));
}

function returningScout(w: World, fake: BridgeSite, real: BridgeSite, fakeIds: number[]): { scout: Unit; deception: Deception } {
  const sight = STATS.scout.sight;
  const base = w.bases[0];
  const home = w.scoutHomes[0];
  const centre = (t: number): Vec => ({ x: (t % MAP_SIZE) + 0.5, y: Math.floor(t / MAP_SIZE) + 0.5 });

  // Todellinen kierros: linnalta väärälle paikalle ja siitä oikealle sillalle.
  const sketch = emptyChart();
  const walk = [...findPath(w.terrain, home, fake.near), ...findPath(w.terrain, fake.near, real.near)].map(centre);
  const looks = walk.filter((_, i) => i % 2 === 0).concat([fake.near, real.near, centre(real.tiles[Math.floor(real.tiles.length / 2)])]);
  for (const p of looks) drawDisc(sketch, w.terrain, p.x, p.y, sight, 0);
  drawDisc(sketch, w.terrain, fake.far.x, fake.far.y, 4, 0);
  for (const e of w.units) {
    if (e.team === 1 && looks.some((p) => dist(p, e) <= sight)) sketch.marks.set(e.id, { id: e.id, kind: e.kind, x: e.x, y: e.y, tick: 0 });
  }

  // Scout on jo melkein kotona.
  const way = [tileOf(home), ...findPath(w.terrain, home, real.near)].map(centre);
  const start = way.find((p, i) => i >= 13 && dist(p, w.commanders[0]) >= 13) ?? way[way.length - 1];
  const scout = addUnit(w, 0, 'scout', start, sketch.terrain.slice());
  receiveOrder(w, scout, makeOrder(w, { unitIds: [scout.id], kind: 'move', points: [vec(base)], strength: 1 }, [scout], sketch.terrain.slice()));

  // Väärennös
  const edits: Edit[] = fake.tiles.map((tile) => ({ type: 'terrain', tile, value: T.BRIDGE }));
  const middle = centre(fake.tiles[Math.floor(fake.tiles.length / 2)]);
  let removedMarks = 0;
  for (const m of sketch.marks.values()) {
    if (isSoldier(m.kind) && dist(m, middle) < 12 && dist(m, middle) < dist(m, real.far)) { edits.push({ type: 'removeMark', id: m.id }); removedMarks++; }
  }
  const taken = [...sketch.marks.values()];
  const spots = distinctSlots(w.terrain, real.far, 40)
    .filter((s) => sketch.seenAt[tileOf(s)] >= 0 && dist(s, real.far) > 1 && !taken.some((m) => dist(m, s) < 0.9))
    .filter((_, i) => i % 2 === 0)
    .slice(0, FAKE_ARMY.length);
  const fakeMarks: Vec[] = spots.map((s) => ({ x: s.x + w.rng.range(-0.3, 0.3), y: s.y + w.rng.range(-0.3, 0.3) }));
  fakeMarks.forEach((p, i) => edits.push({ type: 'addMark', mark: { id: fakeIds[i], kind: FAKE_ARMY[i], x: p.x, y: p.y, tick: 0 } }));
  forge(sketch, edits);
  scout.sketch = sketch;
  return { scout, deception: { fakeBridgeTiles: fake.tiles.slice(), fakeMarks, removedMarks } };
}
