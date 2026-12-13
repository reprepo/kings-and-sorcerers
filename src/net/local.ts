// Kyselyt, joihin vastataan heti selaimessa pelaajan omasta näkymästä. Säännöt ovat samat funktiot kuin palvelimella:
// niille annetaan tynkä käsityksestä ja maailmasta, jossa on vain näiden funktioiden lukemat kentät.
import { planningMap, planRoute as plan, canPlace as place, type Belief } from '../sim/belief';
import { canTrain as trainable, missingFor as missing } from '../sim/buildings';
import type { BuildingKind, GameView, MapEdit, PlaceResult, ProductKind, TrainResult, ForgeResult, Vec } from '../sim/types';
import type { World } from '../sim/world';

export interface Local {
  planRoute(unitIds: number[], points: Vec[]): Vec[];
  canPlace(kind: BuildingKind, at: Vec): PlaceResult;
  missingFor(kind: BuildingKind): BuildingKind | null;
  canTrain(buildingId: number, kind: ProductKind): TrainResult;
}

export function localRules(v: GameView): Local {
  let belief: Belief | null = null, world: World | null = null;
  // Haamut ovat näkymän omia yksiköitä, ja kartta lasketaan vain kerran näkymää kohti.
  const b = (): Belief => {
    if (belief) return belief;
    const stub = { me: 0, planning: null, chart: v.chart, lights: v.lights, liveTerrain: v.liveTerrain, ghosts: new Map(v.own.map((u) => [u.id, u])) };
    belief = stub as unknown as Belief;
    planningMap(belief);
    return belief;
  };
  const w = (): World => (world ??= {
    tick: v.tick,
    players: [{ id: 0, team: 0, faction: v.faction, gold: v.resources.gold, wood: v.resources.wood, upgrades: v.upgrades }],
    units: v.own.map((u) => ({ ...u, owner: 0, team: 0 })),
    buildings: v.buildings.map((o) => ({ ...o, owner: 0, team: 0, done: o.progress >= 1 })),
  } as unknown as World);
  return {
    planRoute: (ids, points) => (v.result ? [] : plan(b(), ids, points)),
    canPlace: (kind, at) => place(b(), kind, at),
    missingFor: (kind) => missing(w(), 0, kind),
    canTrain: (id, kind) => (v.result ? 'notPossible' : trainable(w(), 0, id, kind, v.resources.foodUsed)),
  };
}

/** Voiko yksikön piirrosta tai käskyä muuttaa sen mukaan, mitä näkymä kertoo. Palvelin tarkistaa saman uudestaan. */
export function forgeable(v: GameView, unitId: number, what: 'sketch' | 'order', edits: readonly MapEdit[] = []): ForgeResult {
  const thrall = v.own.find((u) => u.id === unitId)?.thrall;
  if (!thrall) return 'notPossible';
  if (thrall.edit?.what !== what) return 'far';
  if (thrall.edit.by === 'sorcerer' && edits.some((e) => e.type !== 'addMark' && e.type !== 'removeMark')) return 'notPossible';
  return thrall.edit.left !== null && edits.length > thrall.edit.left ? 'limit' : 'ok';
}
