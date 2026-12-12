// Rakennukset: työmaan aloitus, valmistuminen, tuhoutuminen ja joukkojen kouluttaminen.
import { BUILDINGS, FOOD_MAX, QUEUE_MAX, TRAINING, type TrainableKind } from './data';
import { changeTerrain } from './movement';
import { slotsAround } from './path';
import { centreOf, inRect, tilesOf, type Rect } from './places';
import { T, TPS, idx, inMap, type BuildingKind, type PlaceResult, type TrainResult, type UnitKind, type Vec } from './types';
import { vec, type Building, type World } from './world';

const START_HP = 0.1;       // työmaan kestopisteet alussa, osuus täysistä
const HELPER_RATE = 0.6;
const KING_RATE = 3;

export const isTrainable = (k: UnitKind): k is TrainableKind => k in TRAINING;

/** Sopiiko rakennus paikkaan annetun kartan mukaan. Tunnettu este voittaa tuntemattoman. */
export function canPlaceOn(map: Uint8Array, kind: BuildingKind, at: Vec): PlaceResult {
  const size = BUILDINGS[kind].size;
  if (!Number.isInteger(at.x) || !Number.isInteger(at.y) || !inMap(at.x, at.y) || !inMap(at.x + size - 1, at.y + size - 1)) return 'blocked';
  let unknown = false;
  for (const t of tilesOf({ x: at.x, y: at.y, size })) {
    if (map[t] === T.UNKNOWN) unknown = true;
    else if (map[t] !== T.GRASS) return 'blocked';
  }
  return unknown ? 'unknown' : 'ok';
}

/** Aloittaa työmaan. Paikan pitää olla tyhjä; hinnan maksaa kutsuja. */
export function addBuilding(w: World, kind: BuildingKind, x: number, y: number): Building {
  const info = BUILDINGS[kind];
  const b: Building = {
    id: w.nextId++, kind, x, y, size: info.size, hp: info.hp * START_HP, maxHp: info.hp, progress: 0, done: false, builders: 0, queue: [],
  };
  w.buildings.push(b);
  changeTerrain(w, tilesOf(b), T.BUILDING, true);
  for (const u of w.units) if (inRect(u, b)) shove(w, u);
  return b;
}

/** Siirtää rakennuksen alle jääneen viereen. */
function shove(w: World, u: World['units'][number]): void {
  let best = u as Vec, bestD = Infinity;
  for (const s of slotsAround(w.terrain, u, 12)) {
    const d = (s.x - u.x) * (s.x - u.x) + (s.y - u.y) * (s.y - u.y);
    if (d < bestD && w.terrain[idx(Math.floor(s.x), Math.floor(s.y))] !== T.BUILDING) { best = s; bestD = d; }
  }
  u.x = best.x; u.y = best.y;
  if (!u.active) u.post = vec(u);
}

export function finishBuilding(w: World, b: Building): void {
  // Osasummien pyöristysvirhe ei saa nostaa pisteitä yli täyden.
  b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (1 - START_HP) * (1 - b.progress));
  b.progress = 1;
  b.done = true;
  w.news.push({ kind: 'done', what: b.kind, at: centreOf(b), unitId: 0 });
}

/** Vie työmaita eteenpäin sen mukaan, ketkä tällä askeleella rakensivat. */
export function stepConstruction(w: World, crews: Map<number, { workers: number; kings: number }>): void {
  for (const b of w.buildings) {
    b.builders = 0;
    const crew = crews.get(b.id);
    if (!crew || b.done) continue;
    b.builders = crew.workers + crew.kings;
    const rate = (crew.workers > 0 ? 1 + (crew.workers - 1) * HELPER_RATE : 0) + crew.kings * KING_RATE;
    const part = Math.min(1 - b.progress, rate / (BUILDINGS[b.kind].seconds * TPS));
    b.progress += part;
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (1 - START_HP) * part);
    if (b.progress >= 1 - 1e-9) finishBuilding(w, b);
  }
}

/** Poistaa tuhotut rakennukset ja vapauttaa niiden ruudut. Koulutuksessa olleet menetetään. */
export function removeDestroyed(w: World): void {
  const gone = w.buildings.filter((b) => b.hp <= 0);
  if (gone.length === 0) return;
  w.buildings = w.buildings.filter((b) => b.hp > 0);
  for (const b of gone) {
    changeTerrain(w, tilesOf(b), T.GRASS, true);
    w.news.push({ kind: 'destroyed', what: b.kind, at: centreOf(b), unitId: 0 });
  }
}

// ---- Kouluttaminen ----

export const foodCap = (w: World): number =>
  Math.min(FOOD_MAX, w.buildings.reduce((sum, b) => sum + (b.done ? BUILDINGS[b.kind].food : 0), 0));
export const queuedFood = (w: World): number =>
  w.buildings.reduce((sum, b) => sum + b.queue.reduce((s, q) => s + TRAINING[q.kind].food, 0), 0);

/** used = ruoka, jonka pelaaja tietää olevan käytössä, jono mukaan lukien. */
export function train(w: World, buildingId: number, kind: UnitKind, used: number): TrainResult {
  const b = w.buildings.find((o) => o.id === buildingId);
  if (!b || !b.done || !isTrainable(kind) || !BUILDINGS[b.kind].trains.includes(kind)) return 'notPossible';
  const info = TRAINING[kind];
  if (b.queue.length >= QUEUE_MAX) return 'queueFull';
  if (w.gold < info.cost.gold) return 'gold';
  if (w.wood < info.cost.wood) return 'wood';
  if (used + info.food > foodCap(w)) return 'food';
  w.gold -= info.cost.gold;
  w.wood -= info.cost.wood;
  b.queue.push({ kind, left: info.seconds * TPS });
  return 'ok';
}

export function cancelTrain(w: World, buildingId: number, index: number): void {
  const b = w.buildings.find((o) => o.id === buildingId);
  if (!b || !Number.isInteger(index) || index < 0 || index >= b.queue.length) return;
  const [q] = b.queue.splice(index, 1);
  w.gold += TRAINING[q.kind].cost.gold;
  w.wood += TRAINING[q.kind].cost.wood;
}

/** Palauttaa tällä askeleella valmistuneet joukot ja rakennukset, joista ne tulevat. */
export function stepTraining(w: World): { kind: TrainableKind; from: Rect }[] {
  const out: { kind: TrainableKind; from: Rect }[] = [];
  for (const b of w.buildings) {
    const q = b.queue[0];
    if (!q || --q.left > 0) continue;
    b.queue.shift();
    out.push({ kind: q.kind, from: b });
  }
  return out;
}
