// Rakennukset: työmaan aloitus, valmistuminen, tuhoutuminen ja joukkojen kouluttaminen.
import { BUILDINGS, CANNON_UPGRADE, FOOD_MAX, QUEUE_MAX, TRAINING, UPGRADES, trainInfo, type Cost } from './data';
import { changeTerrain } from './movement';
import { openTo, slotsAround } from './path';
import { centreOf, inRect, tilesOf, type Rect } from './places';
import { T, TPS, inMap, type BuildingKind, type PlaceResult, type ProductKind, type Team, type TrainResult, type TrainableKind, type UpgradeKind, type Vec } from './types';
import { isTrainable, layerOf } from './units';
import { refreshPower, terrainFor, tileOf, vec, type Building, type Unit, type World } from './world';

const START_HP = 0.1;       // työmaan kestopisteet alussa, osuus täysistä
const HELPER_RATE = 0.6;
const KING_RATE = 3;

/** Valmis portti on auki vain omistajalleen: muille se on tavallinen rakennus. */
const openGate = (b: Building): [number, boolean, number] => (b.team === 0 ? [T.GATE, true, T.BUILDING] : [T.BUILDING, false, T.GATE]);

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
export function addBuilding(w: World, kind: BuildingKind, x: number, y: number, team: Team = 0): Building {
  const info = BUILDINGS[kind];
  const b: Building = {
    id: w.nextId++, team, kind, x, y, size: info.size, hp: info.hp * START_HP, maxHp: info.hp, progress: 0, done: false, builders: 0, queue: [],
    cool: 0, target: 0, attacker: 0, attackedAt: -1e9,
  };
  w.buildings.push(b);
  for (const t of tilesOf(b)) w.owner[t] = b.id;
  changeTerrain(w, tilesOf(b), T.BUILDING, team === 0);
  for (const u of w.units) if (layerOf(u) === 'ground' && inRect(u, b)) shove(w, u);
  return b;
}

/** Siirtää rakennuksen alle jääneen viereen. */
function shove(w: World, u: Unit): void {
  let best = u as Vec, bestD = Infinity;
  const map = terrainFor(w, u.team);
  for (const s of slotsAround(map, u, 12)) {
    const d = (s.x - u.x) * (s.x - u.x) + (s.y - u.y) * (s.y - u.y);
    if (d < bestD && openTo('walk', map[tileOf(s)])) { best = s; bestD = d; }
  }
  u.x = best.x; u.y = best.y;
  if (!u.active) u.post = vec(u);
}

export function finishBuilding(w: World, b: Building): void {
  // Osasummien pyöristysvirhe ei saa nostaa pisteitä yli täyden.
  b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (1 - START_HP) * (1 - b.progress));
  b.progress = 1;
  b.done = true;
  if (b.kind === 'gate') changeTerrain(w, tilesOf(b), ...openGate(b));
  w.news.push({ kind: 'done', team: b.team, what: b.kind, at: centreOf(b), unitId: 0 });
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
    for (const t of tilesOf(b)) w.owner[t] = 0;
    changeTerrain(w, tilesOf(b), T.GRASS, b.team === 0);
    w.news.push({ kind: 'destroyed', team: b.team, what: b.kind, at: centreOf(b), unitId: 0 });
  }
}

// ---- Kouluttaminen, kehitys ja päivitykset ----

const MAX_LEVEL = 3;
const isUpgrade = (k: ProductKind): k is UpgradeKind => k in UPGRADES;

/** Pelaajan valmis rakennus. */
export const hasBuilding = (w: World, kind: BuildingKind): boolean => w.buildings.some((b) => b.team === 0 && b.done && b.kind === kind);

/** Puuttuva edellytys. Rakennuksista tiedetään aina, joten tämä ei paljasta mitään. */
export function missingFor(w: World, kind: BuildingKind): BuildingKind | null {
  const need = kind === 'cannonTower' ? CANNON_UPGRADE.requires : BUILDINGS[kind].requires;
  return need && !hasBuilding(w, need) ? need : null;
}

export const foodCap = (w: World): number =>
  Math.min(FOOD_MAX, w.buildings.reduce((sum, b) => sum + (b.team === 0 && b.done ? BUILDINGS[b.kind].food : 0), 0));
export const queuedFood = (w: World): number =>
  w.buildings.reduce((sum, b) => sum + b.queue.reduce((s, q) => s + (isTrainable(q.kind) ? TRAINING[q.kind].food : 0), 0), 0);

const queued = (w: World, kind: ProductKind): number => w.buildings.reduce((n, b) => n + b.queue.filter((q) => q.kind === kind).length, 0);

interface Offer { cost: Cost; food: number; seconds: number; requires?: BuildingKind }

function offerOf(w: World, b: Building, kind: ProductKind): Offer | 'notPossible' | 'limit' {
  if (!BUILDINGS[b.kind].makes.includes(kind)) return 'notPossible';
  if (kind === 'cannonTower') return b.queue.length > 0 ? 'limit' : { ...CANNON_UPGRADE, food: 0 };
  if (isUpgrade(kind)) {
    const level = w.upgrades[kind];
    return level >= MAX_LEVEL || queued(w, kind) > 0 ? 'limit' : { ...UPGRADES[kind][level], food: 0 }; // yksi taso kerrallaan
  }
  const info = trainInfo(kind, w.factions[0]);
  return info.faction && info.faction !== w.factions[0] ? 'notPossible' : info;
}

/** used = ruoka, jonka pelaaja tietää olevan käytössä, jono mukaan lukien. */
export function canTrain(w: World, buildingId: number, kind: ProductKind, used: number): TrainResult {
  const b = w.buildings.find((o) => o.id === buildingId && o.team === 0);
  if (!b || !b.done) return 'notPossible';
  const offer = offerOf(w, b, kind);
  if (offer === 'notPossible') return offer;
  if (offer !== 'limit' && offer.requires && !hasBuilding(w, offer.requires)) return 'requires';
  if (offer === 'limit') return offer;
  if (kind === 'minicommander') {
    const now = w.units.filter((u) => u.team === 0 && u.kind === kind).length + queued(w, kind);
    if (now >= w.buildings.filter((o) => o.team === 0 && o.done && o.kind === 'main').length) return 'limit';
  }
  if (b.queue.length >= QUEUE_MAX) return 'queueFull';
  if (w.gold < offer.cost.gold) return 'gold';
  if (w.wood < offer.cost.wood) return 'wood';
  if (offer.food > 0 && used + offer.food > foodCap(w)) return 'food';
  return 'ok';
}

export function train(w: World, buildingId: number, kind: ProductKind, used: number): TrainResult {
  const answer = canTrain(w, buildingId, kind, used);
  if (answer !== 'ok') return answer;
  const b = w.buildings.find((o) => o.id === buildingId)!, offer = offerOf(w, b, kind) as Offer;
  w.gold -= offer.cost.gold;
  w.wood -= offer.cost.wood;
  b.queue.push({ kind, left: offer.seconds * TPS, total: offer.seconds * TPS, cost: offer.cost });
  return 'ok';
}

export function cancelTrain(w: World, buildingId: number, index: number): void {
  const b = w.buildings.find((o) => o.id === buildingId && o.team === 0);
  if (!b || !Number.isInteger(index) || index < 0 || index >= b.queue.length) return;
  const [q] = b.queue.splice(index, 1);
  w.gold += q.cost.gold;
  w.wood += q.cost.wood;
}

/** Vie jonoja eteenpäin. Palauttaa tällä askeleella valmistuneet joukot ja rakennukset, joista ne tulevat. */
export function stepTraining(w: World): { kind: TrainableKind; from: Rect }[] {
  const out: { kind: TrainableKind; from: Rect }[] = [];
  for (const b of w.buildings) {
    const q = b.queue[0];
    if (!q || b.hp <= 0 || --q.left > 0) continue;
    b.queue.shift();
    if (q.kind === 'cannonTower') becomeCannon(w, b);
    else if (isUpgrade(q.kind)) {
      w.upgrades[q.kind]++;
      refreshPower(w);
      w.news.push({ kind: 'researched', team: 0, what: b.kind, research: q.kind, at: centreOf(b), unitId: 0 });
    } else out.push({ kind: q.kind, from: b });
  }
  return out;
}

/** Archer tower vaihtuu cannon toweriksi. Vauriot säilyvät. */
function becomeCannon(w: World, b: Building): void {
  const max = BUILDINGS.cannonTower.hp;
  b.hp += max - b.maxHp;
  b.maxHp = max;
  b.kind = 'cannonTower';
  b.cool = 0; b.target = 0;
  w.news.push({ kind: 'done', team: b.team, what: b.kind, at: centreOf(b), unitId: 0 });
}
