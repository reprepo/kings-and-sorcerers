// Rakennukset: työmaan aloitus, valmistuminen, tuhoutuminen ja joukkojen kouluttaminen.
import { BUILDINGS, CANNON_UPGRADE, DECOY_MAX, FOOD_MAX, MAIN_UPGRADES, QUEUE_MAX, REPAIR, TRAINING, UPGRADES, canRally, fullBuildingValue, isBuildingUpgrade, isMain, isMainUpgrade, satisfiesBuilding, trainInfo, type Cost } from './data';
import { changeTerrain } from './movement';
import { openTo, slotsAround } from './path';
import { centreOf, inRect, tilesOf } from './places';
import { T, TPS, inMap, mapSizeOf, type BuildingKind, type PlaceResult, type PlayerId, type ProductKind, type RallyPoint, type TrainResult, type TrainableKind, type UnitKind, type UpgradeKind, type Vec } from './types';
import { isTrainable, layerOf } from './units';
import { refreshPower, tileOf, vec, type Building, type Product, type Unit, type World } from './world';

const START_HP = 0.1;       // työmaan kestopisteet alussa, osuus täysistä
const HELPER_RATE = 0.6;
const KING_RATE = 3;


/** Sopiiko rakennus paikkaan annetun kartan mukaan. Tunnettu este voittaa tuntemattoman. */
export function canPlaceOn(map: Uint8Array, kind: BuildingKind, at: Vec): PlaceResult {
  const size = BUILDINGS[kind].size, N = mapSizeOf(map);
  if (!Number.isInteger(at.x) || !Number.isInteger(at.y) || !inMap(at.x, at.y, N) || !inMap(at.x + size - 1, at.y + size - 1, N)) return 'blocked';
  let unknown = false;
  for (const t of tilesOf({ x: at.x, y: at.y, size }, N)) {
    if (map[t] === T.UNKNOWN) unknown = true;
    else if (map[t] !== T.GRASS) return 'blocked';
  }
  return unknown ? 'unknown' : 'ok';
}

/** Aloittaa työmaan. Paikan pitää olla tyhjä; hinnan maksaa kutsuja. */
export function addBuilding(w: World, owner: PlayerId, kind: BuildingKind, x: number, y: number): Building {
  const info = BUILDINGS[kind], p = w.players[owner];
  const b: Building = {
    id: p.ids.next++, owner, team: p.team, kind, x, y, size: info.size, hp: info.hp * START_HP, maxHp: info.hp, progress: 0, done: false, builders: 0, owed: { gold: 0, wood: 0 }, queue: [],
    cool: 0, target: 0, attacker: 0, attackedAt: -1e9,
  };
  w.buildings.push(b);
  const tiles = tilesOf(b, w.mapSize);
  for (const t of tiles) w.occupied[t] = b.id;
  changeTerrain(w, tiles, T.BUILDING, owner);
  for (const u of w.units) if (layerOf(u) === 'ground' && inRect(u, b)) shove(w, u);
  return b;
}

/** Siirtää rakennuksen alle jääneen viereen. */
function shove(w: World, u: Unit): void {
  let best = u as Vec, bestD = Infinity;
  const map = w.ground[u.team];
  for (const s of slotsAround(map, u, 12)) {
    const d = (s.x - u.x) * (s.x - u.x) + (s.y - u.y) * (s.y - u.y);
    if (d < bestD && openTo('walk', map[tileOf(s, w.mapSize)])) { best = s; bestD = d; }
  }
  u.x = best.x; u.y = best.y;
  if (!u.active) u.post = vec(u);
}

export function finishBuilding(w: World, b: Building): void {
  // Osasummien pyöristysvirhe ei saa nostaa pisteitä yli täyden.
  b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (1 - START_HP) * (1 - b.progress));
  b.progress = 1;
  b.done = true;
  if (b.kind === 'gate') changeTerrain(w, tilesOf(b, w.mapSize), T.GATE, b.owner, T.BUILDING); // valmis portti on auki vain omistajan puolelle
  w.news.push({ kind: 'done', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0 });
}

/** Vie työmaita eteenpäin sen mukaan, ketkä tällä askeleella rakensivat. */
export function stepConstruction(w: World, crews: Map<number, { workers: number; kings: number }>): void {
  for (const b of w.buildings) {
    b.builders = 0;
    const crew = crews.get(b.id);
    if (!crew) continue;
    b.builders = crew.workers + crew.kings;
    const rate = (crew.workers > 0 ? 1 + (crew.workers - 1) * HELPER_RATE : 0) + crew.kings * KING_RATE;
    if (b.done) { repair(w, b, rate); continue; }
    const part = Math.min(1 - b.progress, rate / (BUILDINGS[b.kind].seconds * TPS));
    b.progress += part;
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (1 - START_HP) * part);
    if (b.progress >= 1 - 1e-9) finishBuilding(w, b);
  }
}

// ---- Korjaaminen ----

export const isDamaged = (b: Building): boolean => b.done && b.hp > 0 && b.hp < b.maxHp;
/** Täyden korjauksen hinta ja kesto sekunteina. Päivitetyissä rakennuksissa huomioidaan myös päivitykset. */
function repairInfo(kind: BuildingKind): { cost: Cost; seconds: number } {
  const { cost, seconds } = fullBuildingValue(kind);
  return { cost: { gold: cost.gold * REPAIR.cost, wood: cost.wood * REPAIR.cost }, seconds: seconds * REPAIR.time };
}
/** Onko varaa jatkaa. Korjaus maksetaan sitä mukaa kuin se etenee. */
export function canRepair(p: Cost, kind: BuildingKind): boolean {
  const { cost } = repairInfo(kind);
  return (p.gold >= 1 || cost.gold === 0) && (p.wood >= 1 || cost.wood === 0);
}

function repair(w: World, b: Building, rate: number): void {
  const p = w.players[b.owner], { cost, seconds } = repairInfo(b.kind), part = Math.min(1 - b.hp / b.maxHp, rate / (seconds * TPS));
  if (b.hp <= 0 || !canRepair(p, b.kind)) return;
  b.hp = Math.min(b.maxHp, b.hp + b.maxHp * part);
  if (b.maxHp - b.hp < 1e-6) b.hp = b.maxHp;
  for (const k of ['gold', 'wood'] as const) {
    b.owed[k] += cost[k] * part;
    const pay = Math.min(p[k], Math.floor(b.owed[k] + 1e-9));
    b.owed[k] -= pay; p[k] -= pay;
  }
}

/** Poistaa tuhotut rakennukset ja vapauttaa niiden ruudut. Valmiin rakennuksen koulutuksessa olleet menetetään,
 *  mutta keskeneräisen työmaan jonoon maksetut palautetaan: niiden koulutus ei ollut vielä alkanut. */
export function removeDestroyed(w: World): void {
  const gone = w.buildings.filter((b) => b.hp <= 0);
  if (gone.length === 0) return;
  w.buildings = w.buildings.filter((b) => b.hp > 0);
  for (const b of gone) {
    if (!b.done) for (const q of b.queue) refund(w, b.owner, q);
    const tiles = tilesOf(b, w.mapSize);
    for (const t of tiles) w.occupied[t] = 0;
    changeTerrain(w, tiles, T.GRASS, b.owner);
    w.news.push({ kind: 'destroyed', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0 });
  }
}

// ---- Kouluttaminen, kehitys ja päivitykset ----

const MAX_LEVEL = 3;
const isUpgrade = (k: ProductKind): k is UpgradeKind => k in UPGRADES;

/** Onko pelaajalla valmis rakennus, joka täyttää vaatimuksen. */
const hasBuilding = (w: World, owner: PlayerId, kind: BuildingKind): boolean =>
  w.buildings.some((b) => b.owner === owner && b.done && satisfiesBuilding(b.kind, kind));
const firstMissing = (w: World, owner: PlayerId, reqs?: readonly BuildingKind[]): BuildingKind | null =>
  reqs?.find((need) => !hasBuilding(w, owner, need)) ?? null;

/** Puuttuva edellytys. Omista rakennuksista tiedetään aina, joten tämä ei paljasta mitään. */
export function missingFor(w: World, owner: PlayerId, kind: BuildingKind): BuildingKind | null {
  const need = kind === 'cannonTower' ? CANNON_UPGRADE.requires : BUILDINGS[kind].requires;
  return firstMissing(w, owner, need);
}

export const foodCap = (w: World, owner: PlayerId): number =>
  Math.min(FOOD_MAX, w.buildings.reduce((sum, b) => sum + (b.owner === owner && b.done ? BUILDINGS[b.kind].food : 0), 0));
const queueOf = (w: World, owner: PlayerId): Product[] => w.buildings.flatMap((b) => (b.owner === owner ? b.queue : []));
/** Jonoon varattu ruoka. Toiston maksamattomat kohdat eivät varaa ruokaa ennen kuin ne maksetaan. */
export const queuedFood = (w: World, owner: PlayerId): number => queueOf(w, owner).reduce((sum, q) => sum + (isTrainable(q.kind) && !q.unpaid ? TRAINING[q.kind].food : 0), 0);
const queued = (w: World, owner: PlayerId, kind: ProductKind): number => queueOf(w, owner).filter((q) => q.kind === kind).length;

interface Offer { cost: Cost; food: number; seconds: number; requires?: readonly BuildingKind[] }

function offerOf(w: World, b: Building, kind: ProductKind): Offer | 'notPossible' | 'limit' {
  if (!BUILDINGS[b.kind].makes.includes(kind)) return 'notPossible';
  if (b.queue.some((q) => isBuildingUpgrade(q.kind))) return 'limit';
  if (kind === 'cannonTower') return b.queue.length > 0 ? 'limit' : { ...CANNON_UPGRADE, food: 0 };
  if (isMainUpgrade(kind)) return b.queue.length > 0 ? 'limit' : { ...MAIN_UPGRADES[kind], food: 0 };
  const p = w.players[b.owner];
  if (isUpgrade(kind)) {
    const level = p.upgrades[kind];
    return level >= MAX_LEVEL || queued(w, p.id, kind) > 0 ? 'limit' : { ...UPGRADES[kind][level], food: 0 }; // yksi taso kerrallaan
  }
  const info = trainInfo(kind, p.faction);
  return info.faction && info.faction !== p.faction ? 'notPossible' : info;
}

/** Pelaajan joukot, jotka hän itse tuntee: kaukaisen kuolema ei saa näkyä siitä, että raja väljenee. */
const countOf = (w: World, owner: PlayerId, kind: UnitKind): number => {
  const b = w.players[owner].belief;
  return (b ? [...b.ghosts.values()].filter((g) => !g.lost && !g.thrall && g.kind === kind) : w.units.filter((u) => u.owner === owner && u.kind === kind)).length + queued(w, owner, kind as ProductKind);
};

/** used = ruoka, jonka pelaaja tietää olevan käytössä, jono mukaan lukien.
 *  Työmaan jonoon saa lisätä joukkoja (ei kehityksiä eikä päivityksiä); niiden koulutus alkaa, kun rakennus valmistuu. */
export function canTrain(w: World, owner: PlayerId, buildingId: number, kind: ProductKind, used: number): TrainResult {
  const p = w.players[owner], b = w.buildings.find((o) => o.id === buildingId && o.owner === owner);
  if (!b || (!b.done && !isTrainable(kind))) return 'notPossible';
  const offer = offerOf(w, b, kind);
  if (offer === 'notPossible') return offer;
  if (offer !== 'limit' && firstMissing(w, owner, offer.requires)) return 'requires';
  if (offer === 'limit') return offer;
  if (kind === 'decoy' && countOf(w, owner, kind) >= DECOY_MAX) return 'limit';
  if (kind === 'minicommander') {
    if (countOf(w, owner, kind) >= w.buildings.filter((o) => o.owner === owner && o.done && isMain(o.kind)).length) return 'limit';
  }
  if (b.queue.length >= QUEUE_MAX) return 'queueFull';
  if (p.gold < offer.cost.gold) return 'gold';
  if (p.wood < offer.cost.wood) return 'wood';
  if (offer.food > 0 && used + offer.food > foodCap(w, owner)) return 'food';
  return 'ok';
}

export function train(w: World, owner: PlayerId, buildingId: number, kind: ProductKind, used: number): TrainResult {
  const answer = canTrain(w, owner, buildingId, kind, used);
  if (answer !== 'ok') return answer;
  const p = w.players[owner], b = w.buildings.find((o) => o.id === buildingId)!, offer = offerOf(w, b, kind) as Offer;
  p.gold -= offer.cost.gold;
  p.wood -= offer.cost.wood;
  b.queue.push({ kind, left: offer.seconds * TPS, total: offer.seconds * TPS, cost: offer.cost });
  return 'ok';
}

export function cancelTrain(w: World, owner: PlayerId, buildingId: number, index: number): void {
  const p = w.players[owner], b = w.buildings.find((o) => o.id === buildingId && o.owner === owner);
  if (!b || !Number.isInteger(index) || index < 0 || index >= b.queue.length) return;
  const [q] = b.queue.splice(index, 1);
  refund(w, p.id, q);
}

/** Palauttaa maksetun kohdan hinnan. Toiston maksamattomasta ei palauteta mitään. */
function refund(w: World, owner: PlayerId, q: Product): void {
  if (q.unpaid) return;
  const p = w.players[owner];
  p.gold += q.cost.gold;
  p.wood += q.cost.wood;
}

/** Kytkee jonon toiston päälle tai pois joukkoja kouluttavassa rakennuksessa. Palauttaa true, jos muutos onnistui. */
export function setRepeat(w: World, owner: PlayerId, buildingId: number, on: boolean): boolean {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner && o.hp > 0);
  if (!b || !canRally(b.kind) || typeof on !== 'boolean') return false;
  if (on) b.repeat = true;
  else delete b.repeat;
  return true;
}

/** Asettaa tai poistaa rakennuksen kokoontumispisteen. Palauttaa true, jos muutos onnistui. */
export function setRally(w: World, owner: PlayerId, buildingId: number, rally: RallyPoint | null): boolean {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner && o.hp > 0);
  if (!b || !canRally(b.kind)) return false;
  if (rally === null) {
    b.rally = null;
    return true;
  }
  if (!Number.isFinite(rally.at.x) || !Number.isFinite(rally.at.y)) return false;
  const max = w.mapSize - 0.5;
  b.rally = {
    kind: rally.kind,
    at: { x: Math.max(0.5, Math.min(max, rally.at.x)), y: Math.max(0.5, Math.min(max, rally.at.y)) },
    ...(rally.resource !== undefined ? { resource: rally.resource } : {}),
    ...(rally.buildingId !== undefined ? { buildingId: rally.buildingId } : {}),
    ...(rally.targetId !== undefined ? { targetId: rally.targetId } : {}),
  };
  return true;
}

/** Ruoka, joka pelaajalla on käytössä. Ilman käsitystä (testit) lasketaan suoraan maailmasta. */
const worldFoodUsed = (w: World, owner: PlayerId): number =>
  w.units.reduce((sum, u) => sum + (u.owner === owner && isTrainable(u.kind) ? TRAINING[u.kind].food : 0), 0) + queuedFood(w, owner);

/** Toiston lisäämä kohta maksetaan, kun se on jonon kärjessä. 'wait' = varat tai ruoka eivät vielä riitä,
 *  'drop' = joukkoa ei voi enää tehdä (raja täynnä, edellytys puuttuu), joten se jää pois kierrosta. */
function payQueued(w: World, b: Building, q: Product, used: number): 'paid' | 'wait' | 'drop' {
  const p = w.players[b.owner];
  const offer = offerOf(w, b, q.kind);
  if (typeof offer === 'string' || firstMissing(w, b.owner, offer.requires)) return 'drop';
  if (q.kind === 'decoy' && countOf(w, b.owner, q.kind) - 1 >= DECOY_MAX) return 'drop'; // countOf laskee tämänkin kohdan
  if (q.kind === 'minicommander' && countOf(w, b.owner, q.kind) - 1 >= w.buildings.filter((o) => o.owner === b.owner && o.done && isMain(o.kind)).length) return 'drop';
  if (p.gold < offer.cost.gold || p.wood < offer.cost.wood) return 'wait';
  if (offer.food > 0 && used + offer.food > foodCap(w, b.owner)) return 'wait';
  p.gold -= offer.cost.gold;
  p.wood -= offer.cost.wood;
  q.cost = offer.cost;
  q.left = q.total = offer.seconds * TPS;
  delete q.unpaid;
  return 'paid';
}

/** Toisto: valmistunut joukko palaa jonon perään maksamattomana. */
function requeue(w: World, b: Building, kind: TrainableKind): void {
  const offer = offerOf(w, b, kind);
  if (typeof offer === 'string' || b.queue.length >= QUEUE_MAX) return;
  b.queue.push({ kind, left: offer.seconds * TPS, total: offer.seconds * TPS, cost: { gold: 0, wood: 0 }, unpaid: true });
}

/** Vie jonoja eteenpäin. Palauttaa tällä askeleella valmistuneet joukot ja rakennukset, joista ne tulevat.
 *  Työmaan jono odottaa, kunnes rakennus valmistuu. foodUsed = pelaajan tietämä käytössä oleva ruoka. */
export function stepTraining(w: World, foodUsed?: (owner: PlayerId) => number | undefined): { kind: TrainableKind; from: Building }[] {
  const out: { kind: TrainableKind; from: Building }[] = [];
  for (const b of w.buildings) {
    const q = b.queue[0];
    if (!q || !b.done || b.hp <= 0) continue;
    if (q.unpaid) {
      const paid = payQueued(w, b, q, foodUsed?.(b.owner) ?? worldFoodUsed(w, b.owner));
      if (paid === 'drop') b.queue.shift();
      if (paid !== 'paid') continue;
    }
    if (--q.left > 0) continue;
    b.queue.shift();
    if (isBuildingUpgrade(q.kind)) becomeUpgrade(w, b, q.kind);
    else if (isUpgrade(q.kind)) {
      const p = w.players[b.owner];
      p.upgrades[q.kind]++;
      refreshPower(p);
      w.news.push({ kind: 'researched', owner: b.owner, what: b.kind, research: q.kind, at: centreOf(b), unitId: 0 });
    } else {
      out.push({ kind: q.kind, from: b });
      if (b.repeat) requeue(w, b, q.kind);
    }
  }
  return out;
}

/** Rakennus vaihtuu päivitettyyn lajiin (cannon tower, fortress tai castle). Vauriot säilyvät. */
function becomeUpgrade(w: World, b: Building, kind: 'cannonTower' | 'fortress' | 'castle'): void {
  const max = BUILDINGS[kind].hp;
  b.hp += max - b.maxHp;
  b.maxHp = max;
  b.kind = kind;
  b.cool = 0; b.target = 0;
  w.news.push({ kind: 'done', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0 });
}
