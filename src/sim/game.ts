// Pelin julkinen rajapinta. Käyttöliittymä tuo säännöistä vain tämän, types.ts:n ja data.ts:n.
import { buildingView, canPlace, commandUnits, planRoute, syncHoldings } from './belief';
import { canTrain, cancelTrain, missingFor, train } from './buildings';
import { liesOf } from './envoy';
import { createScenario } from './scenario';
import { stepScenario } from './sim';
import type { BuildingKind, CommandSpec, Faction, Game, GameView, PlaceResult, ProductKind, RevealView, TrainResult, Vec } from './types';
import { buildView } from './view';

export function createGame(seed: string, faction: Faction = 'brute'): Game {
  const s = createScenario(seed, faction);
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
      return (cached ??= buildView(w, b, result));
    },
    planRoute(unitIds: number[], points: Vec[]): Vec[] {
      return result ? [] : planRoute(b, unitIds, points);
    },
    canPlace(kind: BuildingKind, at: Vec): PlaceResult {
      return canPlace(b, kind, at);
    },
    missingFor(kind: BuildingKind): BuildingKind | null {
      return missingFor(w, kind);
    },
    canTrain(buildingId: number, kind: ProductKind): TrainResult {
      return result ? 'notPossible' : canTrain(w, buildingId, kind, b.resources.foodUsed);
    },
    train(buildingId: number, kind: ProductKind): TrainResult {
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
      return {
        terrain: w.terrain.slice(),
        units: w.units.map((u) => ({ team: u.team, kind: u.kind, x: u.x, y: u.y })),
        buildings: w.buildings.map((o) => ({ ...buildingView(o), team: o.team })),
        fakeBridgeTiles: fakeBridgeTiles.slice(), fakeMarks: fakeMarks.map((p) => ({ ...p })), lies: liesOf(s.envoy!),
      };
    },
  };
}
