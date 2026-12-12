// Testikenttä: tyhjä maa, jonka testi itse muokkaa. Käyttää samaa askelta kuin oikea ottelu.
import { addGhost, commandUnits, createBelief, observe, planRoute, type Belief } from '../src/sim/belief';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { Rng } from '../src/sim/rng';
import { updateRoutes } from '../src/sim/routes';
import type { Scenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZE, T, idx, type CommandSpec, type GameView, type Team, type UnitKind, type Vec } from '../src/sim/types';
import { buildView } from '../src/sim/view';
import { addUnit, type Unit, type World } from '../src/sim/world';

export interface Arena {
  s: Scenario; w: World; b: Belief;
  put(team: Team, kind: UnitKind, x: number, y: number): Unit;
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

/** chart: 'true' = kartta tunnetaan, 'blank' = vain linnan ympäristö. */
export function arena(chartKind: 'true' | 'blank' = 'true', shape?: (t: Uint8Array) => void, lie?: (chart: Uint8Array) => void): Arena {
  const terrain = full();
  shape?.(terrain);
  const bases: [Vec, Vec] = [{ x: 15.5, y: 15.5 }, { x: 80.5, y: 80.5 }];
  for (const b of bases) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) terrain[idx(b.x - 0.5 + dx, b.y - 0.5 + dy)] = T.KEEP;
  const w: World = {
    tick: 0, rng: new Rng('kenttä'), terrain, bases, commanders: [null!, null!], units: [], byId: new Map(),
    nextId: 1, nextSeq: 1, hits: [], fallen: [], scoutHomes: [{ x: 13.5, y: 14.5 }, { x: 13.5, y: 15.5 }, { x: 13.5, y: 16.5 }],
  };
  const chart = emptyChart();
  drawDisc(chart, terrain, bases[0].x, bases[0].y, chartKind === 'true' ? 200 : 13, 0);
  lie?.(chart.terrain);
  w.commanders = [addUnit(w, 0, 'commander', { x: 17.5, y: 15.5 }, chart.terrain.slice()), addUnit(w, 1, 'commander', { x: 78.5, y: 80.5 }, terrain)];
  w.commanders[0].stance = 'whenAttacked';
  w.commanders[1].rooted = true;
  const b = createBelief(chart);
  const s: Scenario = { world: w, belief: b, patrols: [], deception: { fakeBridgeTiles: [], fakeMarks: [], removedMarks: 0 } };
  const a: Arena = {
    s, w, b, result: null,
    put(team, kind, x, y) {
      const u = addUnit(w, team, kind, { x, y }, team === 0 ? chart.terrain.slice() : terrain);
      if (kind === 'scout') u.sketch = emptyChart();
      if (team === 0) addGhost(b, u, false, w.tick);
      observe(w, b);
      updateRoutes(w, b);
      return u;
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
    view: () => buildView(b, w.tick, a.result, bases[0], w.commanders[0]),
    own: (u) => a.view().own.find((o) => o.id === u.id),
    texts: () => b.log.map((l) => l.text),
  };
  a.put(0, 'swordsman', 15.5, 19.5); // ettei ottelu lopu joukkojen loppumiseen
  return a;
}
export const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
