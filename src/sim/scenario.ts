// Ottelun alku: kuningas aukealla, vihollinen linnassaan ja scout matkalla väärennetyn piirroksen kanssa.
import { drawDisc, emptyChart } from './chart';
import { createBelief, observe, say, type Belief } from './belief';
import { BUILDINGS, START } from './data';
import { createWaves, type Patrol, type Waves } from './enemy';
import { createEnvoy, type Envoy } from './envoy';
import { generateMap, type BridgeSite } from './mapgen';
import { slotsAround } from './path';
import { Rng } from './rng';
import { updateRoutes } from './routes';
import { addBuilding, canPlaceOn, finishBuilding } from './buildings';
import { ringOf } from './places';
import { T, TPS, type BuildingKind, type Faction, type UnitKind, type Vec } from './types';
import { addUnit, createWorld, dist, type Unit, type World } from './world';

const START_CHART_RADIUS = 13;
const SAFE_FROM_BASE = 24;   // partiot eivät tule tätä lähemmäs pelaajan aloituspaikkaa
// Voimat on säädetty pelikaavalla, joka rakentaa tukikohdan ja armeijan: ks. tests/balance.test.ts.
const BASE_GUARDS: UnitKind[] = [...Array<UnitKind>(6).fill('swordsman'), ...Array<UnitKind>(4).fill('spearman'), 'cavalry', 'cavalry', ...Array<UnitKind>(7).fill('archer')];
const BRIDGE_GUARDS: UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'archer', 'archer', 'archer', 'archer'];
/** Vahvemman factionin joukkoja on vähemmän, jotta vastus on yhtä kova. */
const STRENGTH: Record<Faction, number> = { brute: 0.5, noble: 0.8 };
const PATROL: UnitKind[] = ['swordsman', 'swordsman', 'archer'];

export interface Scenario { world: World; belief: Belief; patrols: Patrol[]; waves: Waves; envoy: Envoy | null }

export function createScenario(seed: string, faction: Faction = 'brute'): Scenario {
  const map = generateMap(seed);
  const rng = new Rng(`${seed}/ottelu`);
  for (let i = 0; i < map.terrain.length; i++) if (map.terrain[i] === T.KEEP) map.terrain[i] = T.GRASS; // linnan paikalle nousee päärakennus
  const w = createWorld(map.terrain, [map.playerBase, map.enemyBase], map.mines, rng, faction);
  w.gold = START.gold;
  w.wood = START.wood;
  const chart = emptyChart();
  drawDisc(chart, w.terrain, map.playerBase.x, map.playerBase.y, START_CHART_RADIUS, 0);

  // Pelaajalla on vain kuningas.
  const king = addUnit(w, 0, 'commander', map.playerBase, chart.terrain.slice());
  w.commanders[0] = king;

  // Vihollinen
  const fake = map.sites.find((s) => !s.real)!;
  const real = map.sites.filter((s) => s.real).sort((a, b) => dist(a.near, fake.near) - dist(b.near, fake.near));
  const guarded = real[rng.int(0, real.length - 1)];
  placeEnemyBase(w);
  w.commanders[1] = placeEnemyKing(w);
  placeSquad(w, inFront(w, 3), scaled(w, BASE_GUARDS));
  placeSquad(w, guarded.far, scaled(w, BRIDGE_GUARDS));
  const envoy = createEnvoy(w, fake, real[0]);
  const patrols = placePatrols(w, fake, guarded, real.find((s) => s !== guarded)!);

  const belief = createBelief(chart);
  say(w, belief, 'Yksi scout on palaamassa piirroksen kanssa. Se tulee perille, kun päärakennus on valmis.', 'info');
  observe(w, belief);
  updateRoutes(w, belief);
  return { world: w, belief, patrols, waves: createWaves(), envoy };
}

/** Suunta vihollisen linnasta pelaajan aloituspaikkaan. */
function forward(w: World): Vec {
  const a = w.bases[1], b = w.bases[0], d = dist(a, b);
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}

function inFront(w: World, steps: number): Vec {
  const c = w.commanders[1], f = forward(w);
  return { x: c.x + f.x * steps, y: c.y + f.y * steps };
}

/** Ryhmä factionin mukaisessa koossa. Lajien suhde säilyy. */
function scaled(w: World, kinds: UnitKind[]): UnitKind[] {
  const n = Math.max(1, Math.round(kinds.length * STRENGTH[w.factions[1]]));
  return Array.from({ length: n }, (_, i) => kinds[Math.floor((i * kinds.length) / n)]);
}

/**
 * Vihollisen tukikohta linnan ympärillä. Paikat ovat suhteessa linnan keskiruutuun: +x ja +y osoittavat pelaajaa kohti.
 * Muuri suojaa vain pelaajan puoleista kulmaa, joten sen voi myös kiertää.
 */
const ENEMY_BASE: [BuildingKind, number, number][] = [
  ['barracks', -5, 2], ['farm', -4, -5], ['farm', -1, -6], ['farm', 2, -5],
  ['cannonTower', 4, 4], ['archerTower', 7, -1], ['archerTower', -1, 7],
  ['gate', 8, 4], ['gate', 4, 8],
  ...[2, 3, 5, 6, 7, 8].flatMap((k): [BuildingKind, number, number][] => (k === 8 ? [['wall', 8, 8]] : [['wall', 8, k], ['wall', k, 8]])),
];

function placeEnemyBase(w: World): void {
  const bx = Math.floor(w.bases[1].x), by = Math.floor(w.bases[1].y);
  const sx = w.bases[0].x > bx ? 1 : -1, sy = w.bases[0].y > by ? 1 : -1;
  const raise = (kind: BuildingKind, x: number, y: number): void => finishBuilding(w, addBuilding(w, kind, x, y, 1));
  raise('main', bx - 1, by - 1);
  for (const [kind, dx, dy] of ENEMY_BASE) {
    const size = BUILDINGS[kind].size;
    // (dx, dy) on rakennuksen linnaa lähin kulma peilattuna oikeaan suuntaan.
    const corner = (b: number, s: number, d: number): number => (s > 0 ? b + d : b - d - size + 1);
    const at = freeSpot(w, kind, { x: corner(bx, sx, dx), y: corner(by, sy, dy) });
    if (at) raise(kind, at.x, at.y);
  }
  w.news = [];
}

/** Toivottu paikka tai, jos kaivos tai metsä on tiellä, lähin vapaa. Muuri jätetään silloin pois. */
function freeSpot(w: World, kind: BuildingKind, at: Vec): Vec | null {
  if (canPlaceOn(w.terrain, kind, at) === 'ok') return at;
  if (kind === 'wall' || kind === 'gate') return null;
  let best: Vec | null = null, bestD = 5;
  for (let y = at.y - 4; y <= at.y + 4; y++) for (let x = at.x - 4; x <= at.x + 4; x++) {
    const d = dist({ x, y }, at), size = BUILDINGS[kind].size;
    // Rakennusten väliin jää kulkutie.
    const roomy = canPlaceOn(w.terrain, kind, { x, y }) === 'ok' && ringOf({ x, y, size }).every((t) => w.owner[t] === 0 && w.terrain[t] !== T.MINE);
    if (d < bestD && roomy) { best = { x, y }; bestD = d; }
  }
  return best;
}

/** Vihollisen kuningas seisoo linnan edessä pelaajan puolella eikä lähde siitä. */
function placeEnemyKing(w: World): Unit {
  const base = w.bases[1], f = forward(w);
  const spots = slotsAround(w.terrain, base, 24).filter((s) => dist(s, base) < 3);
  const along = (s: Vec): number => (s.x - base.x) * f.x + (s.y - base.y) * f.y;
  const u = addUnit(w, 1, 'commander', spots.reduce((a, b) => (along(b) > along(a) + 1e-9 ? b : a)), w.terrain);
  u.rooted = true;
  return u;
}

/** slotsAround toistaa paikkoja, jos alue on ahdas. Alkuasetelmaan kelpaa jokainen vain kerran. */
const distinctSlots = (terrain: Uint8Array, at: Vec, count: number): Vec[] =>
  slotsAround(terrain, at, count).filter((s, i, all) => all.findIndex((o) => o.x === s.x && o.y === s.y) === i);

/** Sijoittaa vihollisryhmän pisteen ympärille, miekkamiehet eteen. */
function placeSquad(w: World, at: Vec, kinds: UnitKind[]): Unit[] {
  const f = forward(w);
  const spots = distinctSlots(w.terrain, at, kinds.length * 2 + 4)
    .filter((s) => !w.units.some((u) => dist(u, s) < 0.9))
    .slice(0, kinds.length)
    .sort((a, b) => (b.x - a.x) * f.x + (b.y - a.y) * f.y || a.x - b.x);
  return kinds.map((kind, i) => addUnit(w, 1, kind, spots[i] ?? at, w.terrain));
}

/** Partiot eivät pysähdy vartioidulle sillalle, jotta voimat eivät kasaannu sinne. */
function placePatrols(w: World, fake: BridgeSite, guarded: BridgeSite, free: BridgeSite): Patrol[] {
  const sec = TPS;
  // Kohta, joka on pelaajan puolella mutta kaukana aloituspaikasta.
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
    [{ at: inFront(w, 12), rest: 45 * sec }, { at: free.far, rest: 15 * sec }, { at: outpost(free), rest: 12 * sec }, { at: free.far, rest: 20 * sec }],
  ];
  return routes.map((stops) => ({ ids: placeSquad(w, stops[0].at, PATROL).map((u) => u.id), stops, i: 0, waitUntil: 0 }));
}
