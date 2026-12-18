// Testikenttä: tyhjä maa, jonka testi itse muokkaa. Käyttää samaa askelta kuin oikea ottelu.
import { addGhost, commandUnits, createBelief, linkAllies, observeOwn, planRoute, seeWorld, type Belief } from '../src/sim/belief';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { createWaves } from '../src/sim/enemy';
import { Rng } from '../src/sim/rng';
import { updateRoutes } from '../src/sim/routes';
import type { Scenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZE, T, idx, type BuildingKind, type CommandSpec, type Faction, type GameView, type MapKind, type MineSpec, type PlayerId, type Team, type UnitKind, type Vec } from '../src/sim/types';
import { buildView } from '../src/sim/view';
import { EVEN, sketches } from '../src/sim/units';
import { addUnit, createWorld, refreshPower, resultFor, type Building, type Player, type PlayerSetup, type Unit, type World } from '../src/sim/world';

export interface Arena {
  s: Scenario; w: World;
  b: Belief;   // pelaajan 0 tieto
  me: Player;  // pelaaja 0
  foe: Player; // pelaaja 1
  put(owner: PlayerId, kind: UnitKind, x: number, y: number): Unit;
  /** Valmis rakennus ilman hintaa. (x, y) on vasen yläruutu. */
  raise(kind: BuildingKind, x: number, y: number, owner?: PlayerId): Building;
  command(spec: Partial<CommandSpec> & { unitIds: number[] }, by?: PlayerId): void;
  preview(us: { id: number }[], ...points: Vec[]): Vec[];
  run(steps: number, each?: () => void): void;
  until(cond: () => boolean, limit?: number): number;
  view(of?: PlayerId): GameView;
  own(u: Unit): GameView['own'][number] | undefined; // omistajan näkemänä
  texts(of?: PlayerId): string[];
  result: GameView['result'];
}

const full = (): Uint8Array => new Uint8Array(MAP_SIZE * MAP_SIZE);

/** x-sarakkeet 40..43 vettä, oikea silta riveillä 40..41. */
export function river(t: Uint8Array): void {
  for (let y = 0; y < MAP_SIZE; y++) for (let x = 40; x < 44; x++) t[idx(x, y)] = y === 40 || y === 41 ? T.BRIDGE : T.WATER;
}
export const FAKE: number[] = [15, 16].flatMap((y) => [40, 41, 42, 43].map((x) => idx(x, y)));

/** Pelaajat, jotka eivät ole oletuksia: paikka ja puoli jokaiselle. Kuningas tulee päärakennuksen viereen. */
export type Seats = { team: Team; base: Vec }[];
/** Kaksi paikkaa peilattuna kentän keskipisteen suhteen. */
export const DUEL: Seats = [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }];
export const FOUR: Seats = [...DUEL, { team: 0, base: { x: 15.5, y: 50.5 } }, { team: 1, base: { x: 80.5, y: 45.5 } }];

/**
 * chart: 'true' = kartta tunnetaan, 'blank' = vain tukikohdan ympäristö.
 * Pelaajan valmis päärakennus on ruuduissa 14..16, keskikohta (15.5, 15.5), ja kuningas sen vieressä. Vihollisella on vain kuningas
 * kohdassa (78.5, 80.5). Hyökkäyksiä ei tule. Ilman faction-valintaa joukoilla on taulukon arvot sellaisinaan.
 * seats = kaikki ovat tavallisia pelaajia, ja jokaisella on oma päärakennus.
 * mapKind = karttatyyppi ('archipelago': saaret ja meret lasketaan maastosta, telakka sallitaan, lähetti ja scout soutavat).
 */
export function arena(
  chartKind: 'true' | 'blank' = 'true', shape?: (t: Uint8Array) => void, lie?: (chart: Uint8Array) => void,
  opts: { main?: boolean; mines?: MineSpec[]; faction?: Faction; seats?: Seats; seasons?: boolean; dayNight?: boolean; mapKind?: MapKind } = {},
): Arena {
  const terrain = full();
  shape?.(terrain);
  const mines = opts.mines ?? [];
  for (const m of mines) {
    const s = m.size ?? (m.big ? 3 : 2);
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) terrain[idx(m.x + dx, m.y + dy)] = T.MINE;
  }
  const first = opts.faction ?? 'brute', second = first === 'brute' ? 'noble' : 'brute';
  const setups = (opts.seats ?? DUEL).map((p, i): PlayerSetup => ({ ...p, faction: p.team === 0 ? first : second, control: opts.seats || i === 0 ? 'seat' : 'script' }));
  const w = createWorld(terrain, setups, mines, new Rng('kenttä'), [], false, opts.seasons ?? true, opts.dayNight ?? true, { mapKind: opts.mapKind });
  if (!opts.faction) for (const p of w.players) { p.multipliers = EVEN; refreshPower(p); }
  const charts = w.players.map((p) => {
    const chart = emptyChart();
    drawDisc(chart, terrain, p.base.x, p.base.y, chartKind === 'true' ? 200 : 13, 0);
    lie?.(chart.terrain);
    p.king = addUnit(w, p.id, 'commander', { x: p.base.x + (p.team === 0 ? 2 : -2), y: p.base.y }, chart.terrain.slice());
    if (p.control === 'seat') p.belief = createBelief(p.id, chart, w.mapKind); else p.king.rooted = true;
    return chart;
  });
  const look = (): void => {
    for (const p of w.players) if (p.belief && p.heir === null && !p.eliminated) observeOwn(w, p.belief);
    linkAllies(w);
    for (const p of w.players) if (p.belief && p.heir === null && !p.eliminated) seeWorld(w, p.belief);
  };
  const [me, foe] = w.players, beliefOf = (id: PlayerId = 0): Belief => w.players[id].belief!, b = beliefOf();
  const s: Scenario = { world: w, scripts: w.players.filter((p) => p.control === 'script').map((p) => ({ owner: p.id, patrols: [], waves: { ...createWaves(), nextAt: Infinity } })), envoys: [] };
  const a: Arena = {
    s, w, b, me, foe, result: null,
    put(owner, kind, x, y) {
      const u = addUnit(w, owner, kind, { x, y }, charts[owner].terrain.slice()), { belief } = w.players[owner];
      if (belief && sketches(kind)) u.sketch = emptyChart();
      if (belief) addGhost(belief, u, false, w.tick);
      look();
      for (const p of w.players) if (p.belief) updateRoutes(w, p.belief);
      return u;
    },
    raise(kind, x, y, owner = 0) {
      const o = addBuilding(w, owner, kind, x, y);
      finishBuilding(w, o);
      look();
      w.news = []; w.changed = [];
      return o;
    },
    command(spec, by) {
      commandUnits(w, beliefOf(by), { kind: 'move', points: [], strength: 1, ...spec });
    },
    preview: (us, ...points) => planRoute(b, us.map((u) => u.id), points),
    run(steps, each) { for (let i = 0; i < steps; i++) { if (!a.result) { stepScenario(s); a.result = resultFor(w, 0); } each?.(); } },
    until(cond, limit = 4000) {
      for (let i = 0; i < limit; i++) { if (cond()) return i; a.run(1); }
      throw new Error('Ehto ei täyttynyt ajoissa');
    },
    view: (of) => buildView(w, beliefOf(of)),
    own: (u) => a.view(u.owner).own.find((o) => o.id === u.id),
    texts: (of) => beliefOf(of).log.map((l) => l.text),
  };
  if (opts.main ?? true) for (const p of w.players) if (p.belief) a.raise('main', Math.floor(p.base.x) - 1, Math.floor(p.base.y) - 1, p.id);
  look();
  for (const p of w.players) if (p.belief) p.belief.log = [];
  return a;
}
export const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
