// Testikenttä: tyhjä maa, jonka testi itse muokkaa. Käyttää samaa askelta kuin oikea ottelu.
import { addGhost, commandUnits, createBelief, observe, planRoute, type Belief } from '../src/sim/belief';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { createWaves } from '../src/sim/enemy';
import { Rng } from '../src/sim/rng';
import { updateRoutes } from '../src/sim/routes';
import type { Scenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZE, T, idx, type BuildingKind, type CommandSpec, type Faction, type GameView, type Team, type UnitKind, type Vec } from '../src/sim/types';
import { buildView } from '../src/sim/view';
import { EVEN, sketches } from '../src/sim/units';
import { addUnit, createWorld, refreshPower, type Building, type Unit, type World } from '../src/sim/world';

export interface Arena {
  s: Scenario; w: World; b: Belief;
  put(team: Team, kind: UnitKind, x: number, y: number): Unit;
  /** Valmis rakennus ilman hintaa. (x, y) on vasen yläruutu. */
  raise(kind: BuildingKind, x: number, y: number, team?: Team): Building;
  command(spec: Partial<CommandSpec> & { unitIds: number[] }): void;
  preview(us: { id: number }[], ...points: Vec[]): Vec[];
  run(steps: number, each?: () => void): void;
  until(cond: () => boolean, limit?: number): number;
  view(): GameView;
  own(u: Unit): GameView['own'][number] | undefined;
  texts(): string[];
  result: GameView['result'];
}

const full = (): Uint8Array => new Uint8Array(MAP_SIZE * MAP_SIZE);

/** x-sarakkeet 40..43 vettä, oikea silta riveillä 40..41. */
export function river(t: Uint8Array): void {
  for (let y = 0; y < MAP_SIZE; y++) for (let x = 40; x < 44; x++) t[idx(x, y)] = y === 40 || y === 41 ? T.BRIDGE : T.WATER;
}
export const FAKE: number[] = [15, 16].flatMap((y) => [40, 41, 42, 43].map((x) => idx(x, y)));

/**
 * chart: 'true' = kartta tunnetaan, 'blank' = vain tukikohdan ympäristö.
 * Pelaajan valmis päärakennus on ruuduissa 14..16, keskikohta (15.5, 15.5), ja kuningas sen vieressä. Vihollisella on vain kuningas
 * kohdassa (78.5, 80.5). Hyökkäyksiä ei tule. Ilman faction-valintaa joukoilla on taulukon arvot sellaisinaan.
 */
export function arena(chartKind: 'true' | 'blank' = 'true', shape?: (t: Uint8Array) => void, lie?: (chart: Uint8Array) => void, opts: { main?: boolean; mines?: Vec[]; faction?: Faction } = {}): Arena {
  const terrain = full();
  shape?.(terrain);
  const bases: [Vec, Vec] = [{ x: 15.5, y: 15.5 }, { x: 80.5, y: 80.5 }];
  const mines = opts.mines ?? [];
  for (const m of mines) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) terrain[idx(m.x + dx, m.y + dy)] = T.MINE;
  const w = createWorld(terrain, bases, mines, new Rng('kenttä'), opts.faction);
  if (!opts.faction) { w.multipliers = [EVEN, EVEN]; refreshPower(w); }
  const chart = emptyChart();
  drawDisc(chart, terrain, bases[0].x, bases[0].y, chartKind === 'true' ? 200 : 13, 0);
  lie?.(chart.terrain);
  w.commanders = [addUnit(w, 0, 'commander', { x: 17.5, y: 15.5 }, chart.terrain.slice()), addUnit(w, 1, 'commander', { x: 78.5, y: 80.5 })];
  w.commanders[1].rooted = true;
  const b = createBelief(chart);
  const s: Scenario = { world: w, belief: b, patrols: [], waves: { ...createWaves(), nextAt: Infinity }, envoy: null };
  const a: Arena = {
    s, w, b, result: null,
    put(team, kind, x, y) {
      const u = addUnit(w, team, kind, { x, y }, chart.terrain.slice());
      if (team === 0 && sketches(kind)) u.sketch = emptyChart();
      if (team === 0) addGhost(b, u, false, w.tick);
      observe(w, b);
      updateRoutes(w, b);
      return u;
    },
    raise(kind, x, y, team = 0) {
      const o = addBuilding(w, kind, x, y, team);
      finishBuilding(w, o);
      observe(w, b);
      w.news = []; w.changed = [];
      return o;
    },
    command(spec) {
      commandUnits(w, b, { kind: 'move', points: [], strength: 1, ...spec });
    },
    preview: (us, ...points) => planRoute(b, us.map((u) => u.id), points),
    run(steps, each) { for (let i = 0; i < steps; i++) { a.result ??= stepScenario(s); each?.(); } },
    until(cond, limit = 4000) {
      for (let i = 0; i < limit; i++) { if (cond()) return i; a.run(1); }
      throw new Error('Ehto ei täyttynyt ajoissa');
    },
    view: () => buildView(w, b, a.result),
    own: (u) => a.view().own.find((o) => o.id === u.id),
    texts: () => b.log.map((l) => l.text),
  };
  if (opts.main ?? true) a.raise('main', 14, 14);
  observe(w, b);
  b.log = [];
  return a;
}
export const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
