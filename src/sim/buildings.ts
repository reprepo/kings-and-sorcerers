// Rakennukset: työmaan aloitus, valmistuminen, tuhoutuminen ja joukkojen kouluttaminen.
import { BUILDINGS, buildingAllowed, UNIT_LIMITS, TOWER_UPGRADES, isTowerUpgrade, FOOD_MAX, MAIN_UPGRADES, QUEUE_MAX, REPAIR, TRAINING, UPGRADES, canRally, fullBuildingValue, isBuildingUpgrade, isMachine, isMain, isMainUpgrade, isResearch, isUpgrade, machineRepairValue, missingResearch, RESEARCH, researchAllowed, satisfiesBuilding, trainInfo, type Cost } from './data';
import { changeTerrain } from './movement';
import { openTo, slotsAround } from './path';
import { centreOf, inRect, tilesOf } from './places';
import { T, TPS, inMap, mapSizeOf, type BuildingKind, type MapKind, type Faction, type PlaceResult, type PlayerId, type ProdMode, type ProductKind, type RallyPoint, type TrainResult, type TrainableKind, type UnitKind, type Vec } from './types';
import { isTrainable, layerOf } from './units';
import { checkYard } from './yard';
import { devRule, maxHpOf, refreshPower, tileOf, vec, type Building, type Product, type Unit, type World } from './world';

const START_HP = 0.1;       // työmaan kestopisteet alussa, osuus täysistä
export const HELPER_RATE = 0.6; // jokainen lisätyöläinen nopeuttaa rakentamista, korjaamista ja purkamista tämän verran
const KING_RATE = 3;
const QUOTA_MAX = 99;      // kiintiötavoitteen yläraja yksikkölajia kohden


/** Sopiiko rakennus paikkaan annetun kartan mukaan. Tunnettu este voittaa tuntemattoman. */
/** mapKind annettuna myös karttatyyppi tarkistetaan (telakka vain Saaristossa). Telakan sääntö on tiedostossa yard.ts. */
export function canPlaceOn(map: Uint8Array, kind: BuildingKind, at: Vec, mapKind?: MapKind): PlaceResult {
  const size = BUILDINGS[kind].size, N = mapSizeOf(map);
  if (mapKind !== undefined && !buildingAllowed(kind, mapKind)) return 'blocked';
  if (!Number.isInteger(at.x) || !Number.isInteger(at.y) || !inMap(at.x, at.y, N) || !inMap(at.x + size - 1, at.y + size - 1, N)) return 'blocked';
  if (kind === 'shipyard') return checkYard((i) => map[i], N, at.x, at.y, size).result;
  let unknown = false;
  for (const t of tilesOf({ x: at.x, y: at.y, size }, N)) {
    if (map[t] === T.UNKNOWN) unknown = true;
    else if (map[t] !== T.GRASS) return 'blocked';
  }
  return unknown ? 'unknown' : 'ok';
}

/** Maasto rakennuksen alla, kun rakennus poistuu: telakan vesiruudut palaavat vedeksi, muut ruohoksi.
 *  Maan ja veden raja ottelun alusta on tallessa (w.regions), joten erillistä muistia ei tarvita. */
export function clearSite(w: World, b: Building): void {
  const tiles = tilesOf(b, w.mapSize), wet = tiles.filter((t) => w.regions.sea[t] !== 0);
  for (const t of tiles) w.occupied[t] = 0;
  if (wet.length === 0) { changeTerrain(w, tiles, T.GRASS, b.owner); return; }
  changeTerrain(w, tiles.filter((t) => w.regions.sea[t] === 0), T.GRASS, b.owner);
  changeTerrain(w, wet, T.WATER, b.owner);
}

/** Aloittaa työmaan. Paikan pitää olla tyhjä; hinnan maksaa kutsuja. */
export function addBuilding(w: World, owner: PlayerId, kind: BuildingKind, x: number, y: number): Building {
  const info = BUILDINGS[kind], p = w.players[owner];
  const yard = kind === 'shipyard' ? checkYard((i) => w.ground[0][i], w.mapSize, x, y, info.size) : null;
  const dock = yard?.dock ?? null, wet = yard?.wet ?? 0;
  const b: Building = {
    id: p.ids.next++, owner, team: p.team, kind, x, y, size: info.size, hp: info.hp * START_HP, maxHp: info.hp, progress: 0, done: false, builders: 0, owed: { gold: 0, wood: 0 }, queue: [],
    cool: 0, target: 0, attacker: 0, attackedAt: -1e9, ...(dock ? { dock } : {}), ...(wet ? { wet } : {}),
  };
  w.buildings.push(b);
  const tiles = tilesOf(b, w.mapSize);
  for (const t of tiles) w.occupied[t] = b.id;
  changeTerrain(w, tiles, T.BUILDING, owner);
  for (const u of w.units) if (layerOf(u) === 'ground' && inRect(u, b)) shove(w, u);
  // Veteen ulottuvan telakan alta laivat, soutajat ja sukellusveneet siirtyvät viereiseen veteen.
  if (wet) for (const u of w.units) if ((layerOf(u) === 'sea' || layerOf(u) === 'deep') && inRect(u, b)) shove(w, u, 'sail');
  return b;
}

/** Siirtää rakennuksen alle jääneen viereen (laivan viereiseen veteen). */
function shove(w: World, u: Unit, way: 'walk' | 'sail' = 'walk'): void {
  let best = u as Vec, bestD = Infinity;
  const map = w.ground[u.team];
  for (const s of slotsAround(map, u, 12, undefined, false, way)) {
    const d = (s.x - u.x) * (s.x - u.x) + (s.y - u.y) * (s.y - u.y);
    if (d < bestD && openTo(way, map[tileOf(s, w.mapSize)])) { best = s; bestD = d; }
  }
  u.x = best.x; u.y = best.y;
  if (way === 'sail') { u.px = u.x; u.py = u.y; }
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

/** Vie työmaita eteenpäin sen mukaan, ketkä tällä askeleella rakensivat. Hinta on maksettu jo työmaata aloitettaessa. */
export function stepConstruction(w: World, crews: Map<number, { workers: number; kings: number; dismantlers?: number }>): void {
  for (const b of w.buildings) {
    b.builders = 0;
    if (!b.done && b.hp > 0 && devRule(w, 'fastBuild', b.owner)) { finishBuilding(w, b); continue; }
    const crew = crews.get(b.id);
    if (!crew) continue;
    b.builders = crew.workers + crew.kings;
    const rate = (crew.workers > 0 ? 1 + (crew.workers - 1) * HELPER_RATE : 0) + crew.kings * KING_RATE;
    if (b.done) { if (rate > 0) repair(w, b, rate); continue; } // pelkät purkajat: dismantle.ts
    const part = Math.min(1 - b.progress, rate / (BUILDINGS[b.kind].seconds * TPS));
    b.progress += part;
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * (1 - START_HP) * part);
    if (b.progress >= 1 - 1e-9) finishBuilding(w, b);
  }
}

/** Peruu keskeneräisen työmaan, vapauttaa sen ruudut ja vapauttaa sitä rakentamassa olevat työläiset.
 *  Palauttaa rakentamattoman osuuden hinnasta sekä jonoon jo maksetut kohdat. */
export function cancelBuild(w: World, owner: PlayerId, buildingId: number): boolean {
  const at = w.buildings.findIndex((b) => b.id === buildingId && b.owner === owner && !b.done && b.hp > 0);
  if (at < 0) return false;
  const [b] = w.buildings.splice(at, 1);
  const p = w.players[owner], cost = BUILDINGS[b.kind].cost, left = devRule(w, 'free', owner) ? 0 : Math.max(0, Math.min(1, 1 - b.progress));
  p.gold += Math.round(cost.gold * left);
  p.wood += Math.round(cost.wood * left);
  for (const q of b.queue) refund(w, b.owner, q);
  clearSite(w, b);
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
export function canRepair(p: Cost, kind: BuildingKind, free = false): boolean {
  const { cost } = repairInfo(kind);
  return free || (p.gold >= 1 || cost.gold === 0) && (p.wood >= 1 || cost.wood === 0);
}

function repair(w: World, b: Building, rate: number): void {
  const p = w.players[b.owner], { cost, seconds } = repairInfo(b.kind), part = Math.min(1 - b.hp / b.maxHp, rate / (seconds * TPS));
  const free = devRule(w, 'free', b.owner);
  if (b.hp <= 0 || !canRepair(p, b.kind, free)) return;
  b.hp = Math.min(b.maxHp, b.hp + b.maxHp * part);
  if (b.maxHp - b.hp < 1e-6) b.hp = b.maxHp;
  if (free) return;
  for (const k of ['gold', 'wood'] as const) {
    b.owed[k] += cost[k] * part;
    const pay = Math.min(p[k], Math.floor(b.owed[k] + 1e-9));
    b.owed[k] -= pay; p[k] -= pay;
  }
}

export type UnitCrews = Map<number, Map<PlayerId, { workers: number; kings: number }>>;

export const isMachineDamaged = (w: World, u: Unit): boolean =>
  !u.dead && isMachine(u.kind) && !u.thrall && !u.burrowed && u.aboard === 0 && u.hp > 0 && u.hp < maxHpOf(w, u);

/** Onko korjaajalla varaa jatkaa koneen korjausta. */
export function canRepairMachine(p: Cost, kind: UnitKind, faction: Faction, free = false): boolean {
  const { cost } = machineRepairValue(kind, faction);
  return free || (p.gold >= 1 || cost.gold === 0) && (p.wood >= 1 || cost.wood === 0);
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
      if (!canRepairMachine(w.players[payerId], target.kind, ownerFaction, devRule(w, 'free', payerId))) continue;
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
      if (devRule(w, 'free', payerId)) continue;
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
    clearSite(w, b);
    w.news.push({ kind: 'destroyed', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0 });
  }
}

// ---- Kouluttaminen, kehitys ja päivitykset ----

const MAX_LEVEL = 3;

/** Onko pelaajalla valmis rakennus, joka täyttää vaatimuksen. */
const hasBuilding = (w: World, owner: PlayerId, kind: BuildingKind): boolean =>
  w.buildings.some((b) => b.owner === owner && b.done && satisfiesBuilding(b.kind, kind));
const firstMissing = (w: World, owner: PlayerId, reqs?: readonly BuildingKind[]): BuildingKind | null =>
  reqs?.find((need) => !hasBuilding(w, owner, need)) ?? null;

/** Puuttuva edellytys. Omista rakennuksista tiedetään aina, joten tämä ei paljasta mitään. */
export function missingFor(w: World, owner: PlayerId, kind: BuildingKind): BuildingKind | null {
  const need = isTowerUpgrade(kind) ? TOWER_UPGRADES[kind].requires : BUILDINGS[kind].requires;
  return firstMissing(w, owner, need);
}

export const foodCap = (w: World, owner: PlayerId): number =>
  Math.min(FOOD_MAX, w.buildings.reduce((sum, b) => sum + (b.owner === owner && b.done ? BUILDINGS[b.kind].food : 0), 0));
const queueOf = (w: World, owner: PlayerId): Product[] => w.buildings.flatMap((b) => (b.owner === owner ? b.queue : []));
/** Jonoon varattu ruoka. Maksamattomat kohdat eivät varaa ruokaa ennen kuin ne alkavat ja maksetaan. */
export const queuedFood = (w: World, owner: PlayerId): number => queueOf(w, owner).reduce((sum, q) => sum + (isTrainable(q.kind) && !q.unpaid ? TRAINING[q.kind].food : 0), 0);
const queued = (w: World, owner: PlayerId, kind: ProductKind, exclude?: Product): number => queueOf(w, owner).filter((q) => q !== exclude && q.kind === kind).length;

interface Offer { cost: Cost; food: number; seconds: number; requires?: readonly BuildingKind[] }

const NOTHING: Cost = { gold: 0, wood: 0 };
function offerOf(w: World, b: Building, kind: ProductKind, exclude?: Product): Offer | 'notPossible' | 'limit' {
  const offer = listedOffer(w, b, kind, exclude);
  return typeof offer !== 'string' && devRule(w, 'free', b.owner) ? { ...offer, cost: NOTHING, food: 0 } : offer;
}
function listedOffer(w: World, b: Building, kind: ProductKind, exclude?: Product): Offer | 'notPossible' | 'limit' {
  if (!BUILDINGS[b.kind].makes.includes(kind)) return 'notPossible';
  const others = exclude ? b.queue.filter((q) => q !== exclude) : b.queue;
  if (others.some((q) => isBuildingUpgrade(q.kind))) return 'limit';
  if (isTowerUpgrade(kind)) return others.length > 0 ? 'limit' : { ...TOWER_UPGRADES[kind], food: 0 };
  if (isMainUpgrade(kind)) return others.length > 0 ? 'limit' : { ...MAIN_UPGRADES[kind], food: 0 };
  const p = w.players[b.owner];
  if (isUpgrade(kind)) {
    const level = p.upgrades[kind];
    return level >= MAX_LEVEL || queued(w, p.id, kind, exclude) > 0 ? 'limit' : { ...UPGRADES[kind][level], food: 0 }; // yksi taso kerrallaan
  }
  if (isResearch(kind)) {
    if (!researchAllowed(kind, p.faction, w.mapKind)) return 'notPossible';
    return p.research.includes(kind) || queued(w, p.id, kind, exclude) > 0 ? 'limit' : { ...RESEARCH[kind], food: 0 };
  }
  const info = trainInfo(kind, p.faction);
  return info.faction && info.faction !== p.faction ? 'notPossible' : info;
}

/** Pelaajan joukot, jotka hän itse tuntee: kaukaisen kuolema ei saa näkyä siitä, että raja väljenee.
 *  paidOnly = laske jonosta vain jo aloitetut (maksetut) kohdat. */
const countOf = (w: World, owner: PlayerId, kind: UnitKind, paidOnly = false): number => {
  const b = w.players[owner].belief;
  const alive = (b ? [...b.ghosts.values()].filter((g) => !g.lost && !g.thrall && g.kind === kind) : w.units.filter((u) => u.owner === owner && u.kind === kind)).length;
  // Yhteyden ulkopuolella lentävä viestikyyhky lasketaan, kunnes sitä ei enää odoteta: kadonneen kuolema ei saa näkyä rajasta.
  const flying = b && kind === 'pigeon' ? b.expected.filter((e) => e.pigeon && !b.ghosts.has(e.courierId)).length : 0;
  const inQueue = queueOf(w, owner).filter((q) => q.kind === kind && (!paidOnly || !q.unpaid)).length;
  return alive + flying + inQueue;
};

/** Rakenteellinen tarkistus jonoon lisäämiselle (ei tarkista varoja eikä ruokaa). */
export function canQueue(w: World, owner: PlayerId, buildingId: number, kind: ProductKind): Exclude<TrainResult, 'gold' | 'wood' | 'food'> {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner);
  if (!b || (!b.done && !isTrainable(kind))) return 'notPossible';
  const offer = offerOf(w, b, kind);
  if (offer === 'notPossible') return offer;
  if (offer !== 'limit' && (firstMissing(w, owner, offer.requires) || missingResearch(w.players[owner].research, kind))) return 'requires';
  if (offer === 'limit') return offer;
  const most = UNIT_LIMITS[kind as UnitKind];
  if (most !== undefined && countOf(w, owner, kind as UnitKind) >= most) return 'limit';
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

/** Lisää jonoon count kpl (oletus 1) maksamattomana. Maksetaan ja aloitetaan heti, jos rakennus on valmis, paikka on jonon kärjessä
 *  ja varat sekä ruoka riittävät. Palauttaa ensimmäisen lisäyksen tuloksen: 'ok', jos ainakin yksi meni jonoon. */
export function train(w: World, owner: PlayerId, buildingId: number, kind: ProductKind, used: number, count = 1): TrainResult {
  const n = Number.isFinite(count) ? Math.max(1, Math.min(QUEUE_MAX, Math.floor(count))) : 1;
  let first: TrainResult | null = null;
  for (let i = 0; i < n; i++) {
    const answer = trainOne(w, owner, buildingId, kind, used);
    first ??= answer;
    if (answer !== 'ok') break;
  }
  return first!;
}

function trainOne(w: World, owner: PlayerId, buildingId: number, kind: ProductKind, used: number): TrainResult {
  const answer = canQueue(w, owner, buildingId, kind);
  if (answer !== 'ok') return answer;
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner)!, offer = offerOf(w, b, kind) as Offer;
  const q: Product = { kind, left: offer.seconds * TPS, total: offer.seconds * TPS, cost: { gold: 0, wood: 0 }, unpaid: true };
  b.queue.push(q);
  if (b.done && b.queue.length === 1) payQueued(w, b, q, used);
  return 'ok';
}

/** Kiintiön puuttuva joukko jonon kärkeen (BAR): kaikkien aloittamattomien edelle, mutta kesken oleva kohta saa valmistua. */
function quotaOne(w: World, b: Building, kind: TrainableKind, used: number): boolean {
  if (canQueue(w, b.owner, b.id, kind) !== 'ok') return false;
  const offer = offerOf(w, b, kind) as Offer;
  const q: Product = { kind, left: offer.seconds * TPS, total: offer.seconds * TPS, cost: { gold: 0, wood: 0 }, unpaid: true, fromQuota: true };
  const at = b.queue.length > 0 && !b.queue[0].unpaid ? 1 : 0;
  b.queue.splice(at, 0, q);
  if (at === 0 && b.done) payQueued(w, b, q, used);
  return true;
}

/** Peruu jonon lopusta alkaen enintään count kpl lajin kohtia: ensin maksamattomat, sitten maksetut (palautuksella).
 *  Kiintiön lisäämiin kohtiin ei kosketa: niitä ohjataan kiintiön tavoitteella. */
export function cancelTrainKind(w: World, owner: PlayerId, buildingId: number, kind: ProductKind, count = 1): boolean {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner);
  if (!b || !Number.isFinite(count)) return false;
  let left = Math.max(1, Math.min(QUEUE_MAX, Math.floor(count))), removed = false;
  for (const paid of [false, true]) {
    for (let i = b.queue.length - 1; i >= 0 && left > 0; i--) {
      const q = b.queue[i];
      if (q.kind !== kind || !q.unpaid === !paid || q.fromQuota) continue;
      b.queue.splice(i, 1);
      refund(w, owner, q);
      left--; removed = true;
    }
  }
  return removed;
}

export function cancelTrain(w: World, owner: PlayerId, buildingId: number, index: number): void {
  const p = w.players[owner], b = w.buildings.find((o) => o.id === buildingId && o.owner === owner);
  if (!b || !Number.isInteger(index) || index < 0 || index >= b.queue.length) return;
  const [q] = b.queue.splice(index, 1);
  refund(w, p.id, q);
}

/** Palauttaa maksetun kohdan jäljellä olevan osuuden. Maksamattomasta ei palauteta mitään. */
export function refund(w: World, owner: PlayerId, q: Pick<Product, 'left' | 'total' | 'cost' | 'unpaid'>): void {
  if (q.unpaid) return;
  const p = w.players[owner];
  const share = q.total > 0 ? Math.max(0, Math.min(1, q.left / q.total)) : 1;
  p.gold += Math.round(q.cost.gold * share);
  p.wood += Math.round(q.cost.wood * share);
}

/** Lähtevän pelaajan rakennukset siirtyvät perijälle: maksettu kehitys tai tutkimus, joka perijällä jo on tai on itsellään
 *  tekeillä tai jota sen rotu ei voi tehdä, perutaan ja jäljellä oleva osuus palautetaan perijälle. Muuten lähtijän halpa
 *  taso nostaisi perijän seuraavan, kalliimman tason (jopa yli ylärajan). Kutsutaan ennen kuin omistaja vaihtuu.
 *  Maksamattomat kohdat tarkistetaan, kun ne maksetaan (payQueued). */
export function dropInherited(w: World, from: PlayerId, heir: PlayerId): void {
  const old = w.players[from], p = w.players[heir];
  const inWork = new Set(queueOf(w, heir).filter((q) => !q.unpaid).map((q) => q.kind));
  const useless = (kind: ProductKind): boolean =>
    (isUpgrade(kind) ? p.upgrades[kind] > old.upgrades[kind] || inWork.has(kind)
      : isResearch(kind) && (p.research.includes(kind) || inWork.has(kind) || !researchAllowed(kind, p.faction, w.mapKind)));
  for (const b of w.buildings) {
    if (b.owner !== from) continue;
    b.queue = b.queue.filter((q) => {
      if (q.unpaid || !useless(q.kind)) return true;
      refund(w, heir, q);
      return false;
    });
  }
}

/** Kytkee jonon toiston päälle tai pois joukkoja kouluttavassa rakennuksessa. Palauttaa true, jos muutos onnistui. */
export function setRepeat(w: World, owner: PlayerId, buildingId: number, on: boolean): boolean {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner && o.hp > 0);
  if (!b || !canRally(b.kind) || typeof on !== 'boolean') return false;
  if (on) b.repeat = true;
  else delete b.repeat;
  return true;
}

/** Vaihtaa tuotantotilan eli sen, mitä joukkonapin klikkaus tekee: jonotilassa lisää jonoon, kiintiötilassa muuttaa tavoitetta.
 *  Asetettu kiintiö on voimassa kummassakin tilassa. */
export function setProdMode(w: World, owner: PlayerId, buildingId: number, mode: ProdMode): boolean {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner && o.hp > 0);
  if (!b || !canRally(b.kind) || (mode !== 'queue' && mode !== 'quota')) return false;
  if (mode === 'quota') b.prodMode = 'quota';
  else delete b.prodMode;
  return true;
}

/** Asettaa yksikkölajin kiintiötavoitteen (0..99). Pienennettäessä tarpeettomat kiintiön maksamattomat kohdat poistetaan. */
export function setQuota(w: World, owner: PlayerId, buildingId: number, kind: UnitKind, target: number): boolean {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner && o.hp > 0);
  if (!b || !canRally(b.kind) || !isTrainable(kind) || !BUILDINGS[b.kind].makes.includes(kind) || !Number.isFinite(target)) return false;
  const n = Math.max(0, Math.min(QUOTA_MAX, Math.round(target)));
  const quota = (b.quota ??= {});
  if (n > 0) quota[kind] = n;
  else delete quota[kind];
  if (Object.keys(quota).length === 0) delete b.quota;
  trimQuota(w, b, kind);
  return true;
}

/** Poistaa jonon lopusta kiintiön lisäämiä maksamattomia kohtia, joita tavoite ei enää tarvitse. */
function trimQuota(w: World, b: Building, kind: UnitKind): void {
  let extra = countOf(w, b.owner, kind) - (b.quota?.[kind] ?? 0);
  for (let i = b.queue.length - 1; i >= 0 && extra > 0; i--) {
    const q = b.queue[i];
    if (q.kind !== kind || !q.fromQuota || !q.unpaid) continue;
    b.queue.splice(i, 1);
    extra--;
  }
}

type Fresh = readonly { kind: TrainableKind; from: Building }[];

/** Kiintiön seuraava laji: se, jonka tavoitteesta puuttuu suhteessa eniten. Laskenta on koko armeijan laajuinen.
 *  Laji, jonka voi maksaa heti, menee edelle, ettei rakennus jää odottamaan kalliimpaa, kun halvempaakin tarvitaan.
 *  payable = palauta vain heti maksettava laji (tai null). */
function quotaPick(w: World, b: Building, used: number, fresh: Fresh, payable: boolean): TrainableKind | null {
  if (!b.quota) return null;
  let best: TrainableKind | null = null, bestRatio = Infinity, paid: TrainableKind | null = null, paidRatio = Infinity;
  for (const [kind, target] of Object.entries(b.quota) as [UnitKind, number][]) {
    if (!(target > 0) || !isTrainable(kind)) continue;
    // Tällä askeleella valmistuneet eivät ole enää jonossa eivätkä vielä joukoissa: ne lasketaan erikseen.
    const born = fresh.filter((f) => f.kind === kind && f.from.owner === b.owner).length;
    const ratio = (countOf(w, b.owner, kind) + born) / target;
    if (ratio >= 1 || canQueue(w, b.owner, b.id, kind) !== 'ok') continue;
    if (ratio < bestRatio) { best = kind; bestRatio = ratio; }
    if (ratio < paidRatio && canTrain(w, b.owner, b.id, kind, used) === 'ok') { paid = kind; paidRatio = ratio; }
  }
  return paid ?? (payable ? null : best);
}

/** Kiintiö (voimassa kummassakin tilassa): kun tavoitteesta puuttuu joukkoja eikä jonossa ole vielä kiintiön kohtaa,
 *  seuraava laji nostetaan jonon kärkeen muiden edelle. Jos mihinkään ei ole varaa, valitaan suhteessa vajain. */
function fillQuota(w: World, b: Building, used: number, fresh: Fresh): void {
  if (!b.quota || !b.done || b.hp <= 0 || b.queue.some((q) => q.fromQuota)) return;
  const kind = quotaPick(w, b, used, fresh, false);
  if (kind) quotaOne(w, b, kind, used);
}

/** Kärjessä odottava kiintiön kohta ei pysäytä rakennusta: se vaihtuu kiintiön lajiin, jonka voi maksaa heti,
 *  tai sen ohi pääsee jonossa seuraava kohta, jos se voidaan maksaa. Kiintiön kohta yrittää uudelleen tämän jälkeen. */
function unblockQuota(w: World, b: Building, q: Product, used: number, fresh: Fresh): void {
  b.queue.shift();
  const kind = quotaPick(w, b, used, fresh, true);
  if (kind && quotaOne(w, b, kind, used)) return;
  b.queue.unshift(q);
  const next = b.queue[1];
  if (!next || !next.unpaid || next.fromQuota) return;
  b.queue.splice(1, 1);
  b.queue.unshift(next);
  const paid = payQueued(w, b, next, used);
  if (paid === 'paid') return;
  b.queue.shift();
  if (paid === 'wait') b.queue.splice(1, 0, next);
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
  if (typeof offer === 'string' || firstMissing(w, b.owner, offer.requires) || missingResearch(p.research, q.kind)) return 'drop';
  const most = UNIT_LIMITS[q.kind as UnitKind];
  if (most !== undefined && countOf(w, b.owner, q.kind as UnitKind, true) >= most) return 'drop';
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
  // Tällä askeleella valmistuneet eivät ole enää jonossa eivätkä vielä joukkoina, joten niiden ruoka lasketaan erikseen.
  const usedNow = (owner: PlayerId): number =>
    (foodUsed?.(owner) ?? worldFoodUsed(w, owner)) + out.reduce((n, f) => n + (f.from.owner === owner ? TRAINING[f.kind].food : 0), 0);
  for (const b of w.buildings) {
    if (b.quota) fillQuota(w, b, usedNow(b.owner), out);
    const q = b.queue[0];
    if (!q || !b.done || b.hp <= 0) continue;
    if (q.unpaid) {
      const used = usedNow(b.owner);
      const paid = payQueued(w, b, q, used);
      if (paid === 'drop') b.queue.shift();
      // Kiintiön odottava kohta ei pidä rakennusta seisomassa varojen takia.
      if (paid === 'wait' && q.fromQuota) unblockQuota(w, b, q, used, out);
      if (paid !== 'paid') continue;
    }
    if (--q.left > 0 && !devRule(w, 'fastTrain', b.owner)) continue;
    b.queue.shift();
    if (isBuildingUpgrade(q.kind)) becomeUpgrade(w, b, q.kind);
    else if (isUpgrade(q.kind)) {
      const p = w.players[b.owner];
      p.upgrades[q.kind]++;
      refreshPower(p);
      w.news.push({ kind: 'researched', owner: b.owner, what: b.kind, research: q.kind, at: centreOf(b), unitId: 0 });
    } else if (isResearch(q.kind)) {
      w.players[b.owner].research.push(q.kind);
      w.news.push({ kind: 'researched', owner: b.owner, what: b.kind, research: q.kind, at: centreOf(b), unitId: 0 });
    } else {
      out.push({ kind: q.kind, from: b });
      if (b.repeat && b.prodMode !== 'quota' && !q.fromQuota) requeue(w, b, q.kind);
    }
  }
  return out;
}

/** Rakennus vaihtuu päivitettyyn lajiin (cannon tower, rocket tower, fortress tai castle). Vauriot säilyvät. */
function becomeUpgrade(w: World, b: Building, kind: 'cannonTower' | 'rocketTower' | 'fortress' | 'castle'): void {
  const max = BUILDINGS[kind].hp;
  b.hp += max - b.maxHp;
  b.maxHp = max;
  b.kind = kind;
  b.cool = 0; b.target = 0;
  w.news.push({ kind: 'done', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0 });
}
