// Kyselyt, joihin vastataan heti selaimessa pelaajan omasta näkymästä. Säännöt ovat samat funktiot kuin palvelimella:
// niille annetaan tynkä käsityksestä ja maailmasta, jossa on vain näiden funktioiden lukemat kentät.
import { planningMap, planFormation as formation, planRoute as plan, canPlace as place, type Belief } from '../sim/belief';
import { canTrain as trainable, missingFor as missing } from '../sim/buildings';
import type { BuildingKind, GameView, PlaceResult, ProductKind, TrainResult, ForgeResult, Vec } from '../sim/types';
import { rowsOn, type World } from '../sim/world';

export interface Local {
  planRoute(unitIds: number[], points: Vec[], from?: Vec): Vec[];
  planFormation(unitIds: number[], line: Vec[], from?: Vec): Vec[];
  canPlace(kind: BuildingKind, at: Vec): PlaceResult;
  missingFor(kind: BuildingKind): BuildingKind | null;
  canTrain(buildingId: number, kind: ProductKind): TrainResult;
}

export function localRules(v: GameView): Local {
  let belief: Belief | null = null, world: World | null = null;
  // Haamut ovat näkymän omia yksiköitä, ja kartta lasketaan vain kerran näkymää kohti.
  const b = (): Belief => {
    if (belief) return belief;
    // Karttatyyppi ratkaisee telakan paikat ja sen, soutavatko lähetti ja scout (kulkutapa 'row').
    const mapKind = v.mapKind ?? 'classic';
    const ghosts = new Map(v.own.map((u) => [u.id, { ...u, oars: rowsOn(mapKind, u.kind), rowing: u.rowing === true }]));
    const stub = { me: 0, planning: null, chart: v.chart, lights: v.lights, liveTerrain: v.liveTerrain, ghosts, mapKind };
    belief = stub as unknown as Belief;
    planningMap(belief);
    return belief;
  };
  const w = (): World => (world ??= {
    tick: v.tick, mapKind: v.mapKind ?? 'classic',
    players: [{ id: 0, team: 0, faction: v.faction, gold: v.resources.gold, wood: v.resources.wood, upgrades: v.upgrades, research: v.research ?? [] }],
    units: v.own.map((u) => ({ ...u, owner: 0, team: 0 })),
    buildings: v.buildings.map((o) => ({ ...o, owner: 0, team: 0, done: o.progress >= 1 })),
  } as unknown as World);
  return {
    planRoute: (ids, points, from) => (v.result ? [] : plan(b(), ids, points, v.mudMask ?? null, false, from)),
    planFormation: (ids, line, from) => (v.result ? [] : formation(b(), ids, line, from)),
    canPlace: (kind, at) => place(b(), kind, at),
    missingFor: (kind) => missing(w(), 0, kind),
    canTrain: (id, kind) => (v.result ? 'notPossible' : trainable(w(), 0, id, kind, v.resources.foodUsed)),
  };
}

/** Voiko yksikön piirrosta tai käskyä muuttaa sen mukaan, mitä näkymä kertoo. Palvelin tarkistaa saman uudestaan. */
export function forgeable(v: GameView, unitId: number, what: 'sketch' | 'order'): ForgeResult {
  const thrall = v.own.find((u) => u.id === unitId)?.thrall;
  if (!thrall) return 'notPossible';
  return thrall.edit?.what === what ? 'ok' : 'far';
}
