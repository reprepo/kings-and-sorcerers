// Saariston näyttämö tekoälytesteille (tests/ai-naval.test.ts, tests/ai-fleet.test.ts): kolmen saaren kartta, linnoitettu
// kotisaari ja paikka, joka vain kirjaa tekoälyn käskyt ja koulutukset.
import { BUILDINGS, researchesOf } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import { T, TPS, type BuildingKind, type BuildingView, type CommandSpec, type EnemyView, type Game, type GameView, type OwnView, type PlayerId, type ProductKind, type UnitKind } from '../src/sim/types';

export const MIN = 60 * TPS, N = 96;

/**
 * Kolme saarta 96 × 96 -kartalla: kotisaari A (x >= 56, tukikohta oikeassa alakulmassa), tavallinen saari B (x < 40, y >= 52,
 * kaivos 2 × 2) ja rikas saari C (x < 40, y < 44, iso kaivos 3 × 3, ei metsää). Välissä vettä.
 */
export function islands(t: Uint8Array): void {
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const land = x >= 56 || (x < 40 && (y >= 52 || y < 44));
    t[y * N + x] = land ? T.GRASS : T.WATER;
  }
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) t[(74 + dy) * N + 20 + dx] = T.MINE;
  for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) t[(18 + dy) * N + 18 + dx] = T.MINE;
  for (let y = 60; y < 70; y++) for (let x = 85; x < 92; x++) t[y * N + x] = T.FOREST;
}

/** Oikean ottelun alkunäkymä Saaristoksi muutettuna. Paikka vain kirjaa käskyt ja koulutukset; kaikki paikat kelpaavat.
 *  seat 0 pelaa Brutea ja 1 Noblea. */
export function stage(change: (v: GameView) => void, mapKind: 'archipelago' | 'classic' = 'archipelago', who: 0 | 1 = 0) {
  const seat = createMatch({ seed: 'saarinäyttämö', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] }).seat(who as PlayerId);
  const view = structuredClone(seat.view()), orders: CommandSpec[] = [], trained: { id: number; kind: ProductKind }[] = [];
  if (mapKind === 'archipelago') { view.mapKind = 'archipelago'; islands(view.chart.terrain); } else view.chart.terrain.fill(T.GRASS);
  view.chart.seenAt.fill(1); view.chartVersion++; view.mines = [];
  view.research = researchesOf(view.faction, mapKind); // oppiaineiden torni on näissä tilanteissa jo käytetty (tests/research.test.ts)
  change(view);
  const game: Game = {
    ...seat, seed: 'saarinäyttämö', view: () => view, command: (o) => { orders.push(o); }, train: (id, kind) => { trained.push({ id, kind }); return 'ok'; },
    canTrain: () => 'ok', missingFor: () => null, canPlace: () => 'ok',
  };
  return { game, view, orders, trained };
}
export type Stage = ReturnType<typeof stage>;
export const unit = (v: GameView, id: number, kind: UnitKind, more: Partial<OwnView> = {}): OwnView =>
  ({ ...v.own[0], id, kind, x: v.base.x - 4, y: v.base.y, live: true, state: 'idle', hp: 100, maxHp: 100, job: null, followId: null, queue: [], aboard: 0, ...more });
export const building = (id: number, kind: BuildingKind, x: number, y: number, more: Partial<BuildingView> = {}): BuildingView => {
  const info = BUILDINGS[kind];
  return { id, kind, x, y, size: info.size, hp: info.hp, maxHp: info.hp, progress: 1, builders: 0, queue: [], ...more };
};
export const enemy = (id: number, kind: UnitKind, x: number, y: number): EnemyView => ({ id, kind, x, y, px: x, py: y, hp: 100, maxHp: 100, state: 'moving' });

/** Linnoitettu kotisaari: fortress, parakki, telakka rannalla, kuljetuslaiva laiturissa, työläisiä ja sotilaita. */
export function harbour(v: GameView, minutes: number, more: { ship?: boolean; yard?: boolean; workers?: number; soldiers?: number } = {}): void {
  const { ship = true, yard = true, workers = 10, soldiers = 4 } = more;
  v.tick = minutes * MIN;
  v.resources = { gold: 3000, wood: 3000, foodUsed: 30, foodCap: 150 };
  const bx = Math.floor(v.base.x) - 1, by = Math.floor(v.base.y) - 1;
  v.buildings = [building(50, 'fortress', bx, by), building(51, 'barracks', bx + 5, by)];
  if (yard) v.buildings.push(building(52, 'shipyard', 56, 77, { dock: 'w' as BuildingView['dock'] }));
  v.own = [unit(v, 1, 'commander', { x: v.base.x, y: v.base.y, hp: 500, maxHp: 500 })];
  for (let i = 0; i < workers; i++) v.own.push(unit(v, 100 + i, 'worker', { x: 70 + (i % 5), y: 75 + Math.floor(i / 5), job: 'wood' }));
  for (let i = 0; i < soldiers; i++) v.own.push(unit(v, 200 + i, i % 2 ? 'archer' : 'swordsman', { x: 66 + i, y: 80 }));
  if (ship) v.own.push(unit(v, 300, 'transportShip', { x: 54.5, y: 78.5, hp: 400, maxHp: 400, cargo: [] }));
}
