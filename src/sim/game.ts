// Pelin julkinen rajapinta. Käyttöliittymä tuo säännöistä vain tämän, types.ts:n ja data.ts:n.
import { canPlace, commandUnits, planRoute, syncHoldings } from './belief';
import { cancelTrain, train } from './buildings';
import { liesOf } from './envoy';
import { createScenario } from './scenario';
import { stepScenario } from './sim';
import type { BuildingKind, CommandSpec, Game, GameView, PlaceResult, RevealView, TrainResult, UnitKind, Vec } from './types';
import { buildView } from './view';

export function createGame(seed: string): Game {
  const s = createScenario(seed);
  const w = s.world, b = s.belief;
  let result: GameView['result'] = null;
  let cached: GameView | null = null;

  return {
    seed,
    step(): void {
      if (result) return;
      result = stepScenario(s);
      cached = null;
    },
    command(spec: CommandSpec): void {
      if (result) return;
      commandUnits(w, b, spec);
      cached = null;
    },
    view(): GameView {
      return (cached ??= buildView(b, w.tick, result, w.bases[0], w.commanders[0]));
    },
    planRoute(unitIds: number[], points: Vec[]): Vec[] {
      return result ? [] : planRoute(b, unitIds, points);
    },
    canPlace(kind: BuildingKind, at: Vec): PlaceResult {
      return canPlace(b, kind, at);
    },
    train(buildingId: number, kind: UnitKind): TrainResult {
      if (result) return 'notPossible';
      const answer = train(w, buildingId, kind, b.resources.foodUsed);
      syncHoldings(w, b);
      cached = null;
      return answer;
    },
    cancelTrain(buildingId: number, index: number): void {
      if (result) return;
      cancelTrain(w, buildingId, index);
      syncHoldings(w, b);
      cached = null;
    },
    reveal(): RevealView {
      if (!result) throw new Error('Totuuden saa nähdä vasta ottelun päätyttyä.');
      const { fakeBridgeTiles, fakeMarks } = s.envoy!.deception;
      syncHoldings(w, b);
      return {
        terrain: w.terrain.slice(),
        units: w.units.map((u) => ({ team: u.team, kind: u.kind, x: u.x, y: u.y })),
        buildings: b.buildings.map((o) => ({ ...o })),
        fakeBridgeTiles: fakeBridgeTiles.slice(), fakeMarks: fakeMarks.map((p) => ({ ...p })), lies: liesOf(s.envoy!),
      };
    },
  };
}
