// Rakennukset: työmaan aloitus, valmistuminen, tuhoutuminen ja joukkojen kouluttaminen.
import { BUILDINGS, CANNON_UPGRADE, DECOY_MAX, FOOD_MAX, MAIN_UPGRADES, QUEUE_MAX, REPAIR, TRAINING, UPGRADES, canRally, fullBuildingValue, isBuildingUpgrade, isMachine, isMain, isMainUpgrade, machineRepairValue, satisfiesBuilding, trainInfo, type Cost } from './data';
import { changeTerrain } from './movement';
import { openTo, slotsAround } from './path';
import { centreOf, inRect, tilesOf } from './places';
import { T, TPS, inMap, mapSizeOf, type BuildingKind, type Faction, type PlaceResult, type PlayerId, type ProductKind, type RallyPoint, type TrainResult, type TrainableKind, type UnitKind, type UpgradeKind, type Vec } from './types';
import { isTrainable, layerOf } from './units';
import { maxHpOf, refreshPower, tileOf, vec, type Building, type Product, type Unit, type World } from './world';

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
  b.owed.gold = 0;
  b.owed.wood = 0;
  if (b.kind === 'gate') changeTerrain(w, tilesOf(b, w.mapSize), T.GATE, b.owner, T.BUILDING); // valmis portti on auki vain omistajan puolelle
  w.news.push({ kind: 'done', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0 });
}

/** Onko varaa jatkaa rakentamista. Rakentaminen maksetaan asteittain edistymisen mukana. */
export function canBuildStep(p: Cost, kind: BuildingKind): boolean {
  const { cost } = BUILDINGS[kind];
  return (p.gold >= 1 || cost.gold === 0) && (p.wood >= 1 || cost.wood === 0);
}

/** Vie työmaita eteenpäin sen mukaan, ketkä tällä askeleella rakensivat. Maksu kuluu asteittain edistymisen mukana. */
export function stepConstruction(w: World, crews: Map<number, { workers: number; kings: number }>): void {
  for (const b of w.buildings) {
    b.builders = 0;
    const crew = crews.get(b.id);
    if (!crew) continue;
    b.builders = crew.workers + crew.kings;
    const rate = (crew.workers > 0 ? 1 + (crew.workers - 1) * HELPER_RATE : 0) + crew.kings * KING_RATE;
    if (b.done) { repair(w, b, rate); continue; }
    const p = w.players[b.owner], { cost, seconds } = BUILDINGS[b.kind];
    if (!canBuildStep(p, b.kind)) continue;
    let part = Math.min(1 - b.progress, rate / (seconds * TPS));
    for (const k of ['gold', 'wood'] as const) {
      if (cost[k] <= 0) continue;
      const cap = (p[k] - b.owed[k] + 1e-9) / cost[k];
      if (cap < part) part = Math.max(0, cap);
    }
    if (part <= 1e-12) continue;
    b.progress += part;
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (1 - START_HP) * part);
    for (const k of ['gold', 'wood'] as const) {
      if (cost[k] <= 0) continue;
      b.owed[k] += cost[k] * part;
      const pay = Math.min(p[k], Math.floor(b.owed[k] + 1e-9));
      b.owed[k] -= pay;
      if (b.owed[k] < 1e-9) b.owed[k] = 0;
      p[k] -= pay;
    }
    if (b.progress >= 1 - 1e-9) finishBuilding(w, b);
  }
}

/** Peruu keskeneräisen työmaan, vapauttaa sen ruudut ja vapauttaa sitä rakentamassa olevat työläiset.
 *  Rakentaminen maksetaan asteittain, joten käyttämättömiä resursseja ei ole koskaan veloitettu. */
export function cancelBuild(w: World, owner: PlayerId, buildingId: number): boolean {
  const at = w.buildings.findIndex((b) => b.id === buildingId && b.owner === owner && !b.done && b.hp > 0);
  if (at < 0) return false;
  const [b] = w.buildings.splice(at, 1);
  for (const q of b.queue) refund(w, b.owner, q);
  const tiles = tilesOf(b, w.mapSize);
  for (const t of tiles) w.occupied[t] = 0;
  changeTerrain(w, tiles, T.GRASS, b.owner);
  for (const u of w.units) {
    if (u.dead || u.owner !== owner) continue;
    const match = u.build && u.build.unitId === undefined && (u.build.id === b.id || (u.build.id === 0 && u.build.kind === b.kind && u.build.x === b.x && u.build.y === b.y));
    if (match) {
      u.build!.id = b.id;
      if (u.active) u.active = null;
    }
  }
  return true;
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

export type UnitCrews = Map<number, Map<PlayerId, { workers: number; kings: number }>>;

export const isMachineDamaged = (w: World, u: Unit): boolean =>
  !u.dead && isMachine(u.kind) && !u.thrall && !u.burrowed && u.hp > 0 && u.hp < maxHpOf(w, u);

/** Onko korjaajalla varaa jatkaa koneen korjausta. */
export function canRepairMachine(p: Cost, kind: UnitKind, faction: Faction): boolean {
  const { cost } = machineRepairValue(kind, faction);
  return (p.gold >= 1 || cost.gold === 0) && (p.wood >= 1 || cost.wood === 0);
}

/** Vie koneiden korjauksia eteenpäin sen mukaan, ketkä tällä askeleella korjasivat. */
export function stepMachineRepair(w: World, crews: UnitCrews): void {
  for (const [targetId, byPayer] of crews) {
    const target = w.byId.get(targetId);
    if (!target || !isMachineDamaged(w, target)) continue;
    const maxHp = maxHpOf(w, target);
    const ownerFaction = w.players[target.owner].faction;
    const { cost, seconds } = machineRepairValue(target.kind, ownerFaction);
    let totalWorkers = 0, totalKings = 0, sumWeights = 0;
    const active: { payerId: PlayerId; weight: number }[] = [];
    for (const [payerId, c] of byPayer) {
      if (c.workers <= 0 && c.kings <= 0) continue;
      if (!canRepairMachine(w.players[payerId], target.kind, ownerFaction)) continue;
      totalWorkers += c.workers;
      totalKings += c.kings;
      const wPayer = c.workers + c.kings * KING_RATE;
      sumWeights += wPayer;
      active.push({ payerId, weight: wPayer });
    }
    if (sumWeights <= 0) continue;
    const totalRate = (totalWorkers > 0 ? 1 + (totalWorkers - 1) * HELPER_RATE : 0) + totalKings * KING_RATE;
    for (const { payerId, weight } of active) {
      const part = Math.min(1 - target.hp / maxHp, (totalRate * (weight / sumWeights)) / (seconds * TPS));
      if (part <= 0) continue;
      target.hp = Math.min(maxHp, target.hp + maxHp * part);
      if (maxHp - target.hp < 1e-6) target.hp = maxHp;
      const p = w.players[payerId];
      let owed = target.repairOwed.get(payerId);
      if (!owed) {
        owed = { gold: 0, wood: 0 };
        target.repairOwed.set(payerId, owed);
      }
      for (const k of ['gold', 'wood'] as const) {
        owed[k] += cost[k] * part;
        const pay = Math.min(p[k], Math.floor(owed[k] + 1e-9));
        owed[k] -= pay; p[k] -= pay;
      }
      if (target.hp >= maxHp) break;
    }
    if (target.hp >= maxHp) target.repairOwed.clear();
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
/** Jonoon varattu ruoka. Maksamattomat kohdat eivät varaa ruokaa ennen kuin ne alkavat ja maksetaan. */
export const queuedFood = (w: World, owner: PlayerId): number => queueOf(w, owner).reduce((sum, q) => sum + (isTrainable(q.kind) && !q.unpaid ? TRAINING[q.kind].food : 0), 0);
const queued = (w: World, owner: PlayerId, kind: ProductKind, exclude?: Product): number => queueOf(w, owner).filter((q) => q !== exclude && q.kind === kind).length;

interface Offer { cost: Cost; food: number; seconds: number; requires?: readonly BuildingKind[] }

function offerOf(w: World, b: Building, kind: ProductKind, exclude?: Product): Offer | 'notPossible' | 'limit' {
  if (!BUILDINGS[b.kind].makes.includes(kind)) return 'notPossible';
  const others = exclude ? b.queue.filter((q) => q !== exclude) : b.queue;
  if (others.some((q) => isBuildingUpgrade(q.kind))) return 'limit';
  if (kind === 'cannonTower') return others.length > 0 ? 'limit' : { ...CANNON_UPGRADE, food: 0 };
  if (isMainUpgrade(kind)) return others.length > 0 ? 'limit' : { ...MAIN_UPGRADES[kind], food: 0 };
  const p = w.players[b.owner];
  if (isUpgrade(kind)) {
    const level = p.upgrades[kind];
    return level >= MAX_LEVEL || queued(w, p.id, kind, exclude) > 0 ? 'limit' : { ...UPGRADES[kind][level], food: 0 }; // yksi taso kerrallaan
  }
  const info = trainInfo(kind, p.faction);
  return info.faction && info.faction !== p.faction ? 'notPossible' : info;
}

/** Pelaajan joukot, jotka hän itse tuntee: kaukaisen kuolema ei saa näkyä siitä, että raja väljenee.
 *  paidOnly = laske jonosta vain jo aloitetut (maksetut) kohdat. */
const countOf = (w: World, owner: PlayerId, kind: UnitKind, paidOnly = false): number => {
  const b = w.players[owner].belief;
  const alive = (b ? [...b.ghosts.values()].filter((g) => !g.lost && !g.thrall && g.kind === kind) : w.units.filter((u) => u.owner === owner && u.kind === kind)).length;
  const inQueue = queueOf(w, owner).filter((q) => q.kind === kind && (!paidOnly || !q.unpaid)).length;
  return alive + inQueue;
};

/** Rakenteellinen tarkistus jonoon lisäämiselle (ei tarkista varoja eikä ruokaa). */
export function canQueue(w: World, owner: PlayerId, buildingId: number, kind: ProductKind): Exclude<TrainResult, 'gold' | 'wood' | 'food'> {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner);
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
  return 'ok';
}

/** used = ruoka, jonka pelaaja tietää olevan käytössä, maksettu jono mukaan lukien.
 *  Palauttaa 'ok', kun kohta voidaan myös aloittaa heti; 'gold'/'wood'/'food', kun varat tai ruoka puuttuvat nyt (jonoon saa silti lisätä). */
export function canTrain(w: World, owner: PlayerId, buildingId: number, kind: ProductKind, used: number): TrainResult {
  const structural = canQueue(w, owner, buildingId, kind);
  if (structural !== 'ok') return structural;
  const p = w.players[owner], b = w.buildings.find((o) => o.id === buildingId && o.owner === owner)!, offer = offerOf(w, b, kind) as Offer;
  if (p.gold < offer.cost.gold) return 'gold';
  if (p.wood < offer.cost.wood) return 'wood';
  if (offer.food > 0 && used + offer.food > foodCap(w, owner)) return 'food';
  return 'ok';
}

/** Lisää jonoon maksamattomana. Maksetaan ja aloitetaan heti, jos rakennus on valmis, paikka on jonon kärjessä ja varat sekä ruoka riittävät. */
export function train(w: World, owner: PlayerId, buildingId: number, kind: ProductKind, used: number): TrainResult {
  const answer = canQueue(w, owner, buildingId, kind);
  if (answer !== 'ok') return answer;
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner)!, offer = offerOf(w, b, kind) as Offer;
  const q: Product = { kind, left: offer.seconds * TPS, total: offer.seconds * TPS, cost: { gold: 0, wood: 0 }, unpaid: true };
  b.queue.push(q);
  if (b.done && b.queue.length === 1) payQueued(w, b, q, used);
  return 'ok';
}

export function cancelTrain(w: World, owner: PlayerId, buildingId: number, index: number): void {
  const p = w.players[owner], b = w.buildings.find((o) => o.id === buildingId && o.owner === owner);
  if (!b || !Number.isInteger(index) || index < 0 || index >= b.queue.length) return;
  const [q] = b.queue.splice(index, 1);
  refund(w, p.id, q);
}

/** Palauttaa maksetun kohdan jäljellä olevan osuuden. Maksamattomasta ei palauteta mitään. */
function refund(w: World, owner: PlayerId, q: Product): void {
  if (q.unpaid) return;
  const p = w.players[owner];
  const share = q.total > 0 ? Math.max(0, Math.min(1, q.left / q.total)) : 1;
  p.gold += Math.round(q.cost.gold * share);
  p.wood += Math.round(q.cost.wood * share);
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

/** Maksamaton jonon kohta maksetaan, kun se on jonon kärjessä. 'wait' = varat tai ruoka eivät vielä riitä,
 *  'drop' = kohdetta ei voi enää tehdä (raja täynnä, edellytys puuttuu), joten se jää pois jonosta. */
function payQueued(w: World, b: Building, q: Product, used: number): 'paid' | 'wait' | 'drop' {
  const p = w.players[b.owner];
  const offer = offerOf(w, b, q.kind, q);
  if (typeof offer === 'string' || firstMissing(w, b.owner, offer.requires)) return 'drop';
  if (q.kind === 'decoy' && countOf(w, b.owner, q.kind, true) >= DECOY_MAX) return 'drop';
  if (q.kind === 'minicommander' && countOf(w, b.owner, q.kind, true) >= w.buildings.filter((o) => o.owner === b.owner && o.done && isMain(o.kind)).length) return 'drop';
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
