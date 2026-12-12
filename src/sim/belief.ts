// Pelaajan tieto: mitä hän luulee. Päivittyy vain siitä, mitä yhteydessä olevat joukot näkevät,
// mitä scoutit tuovat tukikohtaan ja mitä palaavat lähetit kertovat.
import { canPlaceOn, foodCap, isTrainable, queuedFood } from './buildings';
import { emptyChart, mergeChart } from './chart';
import { BUILDINGS, TRAINING } from './data';
import { sendCourier } from './messengers';
import { findPath } from './path';
import { aheadOf, atMain, centreOf, centreOfTile, homePoint, inBuildingLight, stepLeg, workRound } from './places';
import { canDo, makeOrder, receiveOrder, stepSpecs, workTarget } from './orders';
import {
  COMMAND_RADIUS, MAP_SIZE, T, TPS, idx,
  type BuildingKind, type BuildingView, type Chart, type CommandSpec, type EnemyView, type HitView, type Job, type LogEntry, type PlaceResult,
  type QueueStep, type Resources, type RouteView, type Stance, type UnitKind, type UnitState, type Vec,
} from './types';
import { createRouteCache, moves, previewRoute, tripOf, updateRoutes, type RouteCache, type Trip } from './routes';
import { STATS } from './units';
import { canStart } from './workers';
import { dist, jobOf, stateOf, vec, type Order, type RouteLeg, type Step, type Unit, type World } from './world';

const LOG_LIMIT = 50;
const EDGE = 0.75;            // valaisee myös ruudut, joihin valon reuna vain osuu
const MERGE_EVERY = 10;
const WORTHWHILE_TILES = 12;  // näin monesta uudesta ruudusta kannattaa kertoa
const ALARM_GAP = 30 * TPS;
const REPEAT_GAP = 2 * TPS;   // sama rakentamisen ongelma kerrotaan vain kerran, vaikka rakentajia olisi monta
const NEAR_BASE = 14;
const LATE_FACTOR = 1.5;      // lähetin matka-arvion vara
const LATE_EXTRA = 20 * TPS;

/** Oma yksikkö sellaisena kuin pelaaja sen tuntee. */
export interface Ghost {
  id: number; kind: UnitKind;
  x: number; y: number; px: number; py: number;
  hp: number; state: UnitState; stance: Stance; fight: boolean; returnHome: boolean;
  job: Job | null; carrying: 'gold' | 'wood' | null;
  live: boolean; seenAt: number; missing: boolean;
  primary: boolean;   // yhteydessä kuninkaan tai rakennuksen kautta: valaisee itse ympäristönsä
  lost: boolean;      // lähetti ei löytänyt joukkoa tai jäi itse sille tielle: ruokaa ei enää varata. Pelkkä missing ei riitä
  route: RouteLeg[];  // minne joukon pitäisi olla matkalla viimeisen tiedon jälkeen
  trip: Trip | null;  // viimeksi tiedetty vaihe piirtämistä varten, kun yhteyttä ei ole
  queue: Step[];      // viimeksi tiedetyt vaiheet sen jälkeen
  litX: number; litY: number; // paikka, josta liveTerrain on viimeksi päivitetty
}

/** Valaistu ympyrä: yhteydessä oleva joukko tai oma valmis rakennus. */
export interface Light { x: number; y: number; px: number; py: number; r: number }

/** Matkalla oleva lähetti ja askel, jolloin sen pitäisi viimeistään olla takaisin. */
export interface Expected { courierId: number; sentAt: number; dueAt: number; unitIds: number[]; at: Vec }

export interface Pending { order: Order; from: Vec; unitIds: number[] }

export interface Belief {
  chart: Chart; chartVersion: number;
  /** Kartta, jolla käskyt ja reitit suunnitellaan tällä askeleella. null = laskematta. Valmista taulukkoa ei muuteta. */
  planning: Uint8Array | null;
  ghosts: Map<number, Ghost>;
  pending: Pending[];
  expected: Expected[];
  lights: Light[];
  routes: RouteView[]; routeCache: RouteCache;
  liveTerrain: Uint8Array; liveTerrainVersion: number;
  litBuildings: Set<number>; // rakennukset, joiden ympäristö on jo viety liveTerrainiin
  buildings: BuildingView[];
  resources: Resources;
  enemies: EnemyView[];
  hits: HitView[];
  log: LogEntry[];
  nextLogId: number;
  away: Set<number>;      // scoutit, jotka ovat käyneet poissa viime luovutuksen jälkeen
  toldBlocked: Set<string>; // vaiheet, joiden katkeamisesta on jo kerrottu
  alarmAt: number; fieldAlarmAt: number; chiefAlarmAt: number; siegeAlarmAt: number;
}

export function createBelief(chart: Chart): Belief {
  return {
    chart, chartVersion: 1, planning: null, ghosts: new Map(), pending: [], expected: [], lights: [], routes: [], routeCache: createRouteCache(),
    liveTerrain: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(T.UNKNOWN), liveTerrainVersion: 1,
    litBuildings: new Set(), buildings: [], resources: { gold: 0, wood: 0, foodUsed: 0, foodCap: 0 },
    enemies: [], hits: [], log: [], nextLogId: 1, away: new Set(), toldBlocked: new Set(),
    alarmAt: -1e9, fieldAlarmAt: -1e9, chiefAlarmAt: -1e9, siegeAlarmAt: -1e9,
  };
}

export function say(w: World, b: Belief, text: string, tone: LogEntry['tone'], at?: Vec): void {
  b.log.push(at ? { id: b.nextLogId++, tick: w.tick, text, tone, at: vec(at) } : { id: b.nextLogId++, tick: w.tick, text, tone });
  if (b.log.length > LOG_LIMIT) b.log.shift();
}

export function addGhost(b: Belief, u: Unit, live: boolean, tick: number): Ghost {
  const g: Ghost = {
    id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.x, py: u.y, hp: u.hp, state: stateOf(u), stance: u.stance, fight: u.fight,
    returnHome: u.returnHome, job: jobOf(u), carrying: u.carrying,
    live, seenAt: tick, missing: false, primary: false, lost: false, route: [], trip: null, queue: [], litX: -99, litY: -99,
  };
  b.ghosts.set(u.id, g);
  return g;
}

// ---- Yhteys ----

const EDGE_SLACK = 0.5; // yhteydessä ollut joukko putoaa vasta vähän reunan ulkopuolella, jotta se ei välky

/** Kuninkaan lähellä tai oman valmiin rakennuksen valossa. */
const primaryTouch = (w: World, u: Vec, slack: number): boolean =>
  dist(u, w.commanders[0]) <= COMMAND_RADIUS + slack || inBuildingLight(w, u, slack);

/**
 * Ketkä näkyvät reaaliajassa ja tottelevat heti. Kuningas, rakennukset ja niiden kautta yhteydessä olevat valaisevat
 * ympäristönsä. Muut valossa seisovat ovat myös yhteydessä, mutta eivät itse valaise, joten ketjua ei synny.
 * Palauttaa yhteydessä olevat, myös tällä askeleella kaatuneet. true = valaisee.
 */
function findContact(w: World, b: Belief): Map<number, boolean> {
  const contact = new Map<number, boolean>();
  b.lights = [];
  for (const o of w.buildings) {
    if (!o.done) continue;
    const c = centreOf(o);
    b.lights.push({ x: c.x, y: c.y, px: c.x, py: c.y, r: BUILDINGS[o.kind].light });
  }
  const rest: Unit[] = [];
  for (const list of [w.units, w.fallen]) for (const u of list) {
    if (u.team !== 0) continue;
    const g = b.ghosts.get(u.id);
    if (!primaryTouch(w, u, g?.live && g.primary ? EDGE_SLACK : 0)) { rest.push(u); continue; }
    contact.set(u.id, true);
    if (!u.dead) b.lights.push({ x: u.x, y: u.y, px: u.px, py: u.py, r: STATS[u.kind].sight });
  }
  for (const u of rest) if (isLit(b, u, b.ghosts.get(u.id)?.live ? EDGE_SLACK : 0)) contact.set(u.id, false);
  return contact;
}

function isLit(b: Belief, p: Vec, slack = 0): boolean {
  for (const l of b.lights) {
    const dx = l.x - p.x, dy = l.y - p.y, r = l.r + slack;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}

// ---- Käskyt ----

const isQuery = (o: Order): boolean => !moves(o) && o.stance === undefined && o.fight === undefined && o.returnHome === undefined;

/** Kumoaako uusi käsky vanhan vielä vahvistamattoman. Jonoon lisätty käsky ei kumoa aiempia vaiheita. */
function supersedes(next: Order, old: Order): boolean {
  if (isQuery(old)) return true;
  if (moves(old)) return moves(next) && !next.append;
  return (old.stance === undefined || next.stance !== undefined) && (old.fight === undefined || next.fight !== undefined)
    && (old.returnHome === undefined || next.returnHome !== undefined);
}

function dropPending(b: Belief, unitId: number, match: (o: Order) => boolean): void {
  for (const p of b.pending) if (match(p.order)) p.unitIds = p.unitIds.filter((i) => i !== unitId);
  b.pending = b.pending.filter((p) => p.unitIds.length > 0);
}

/** Pelaajan käsky: lähellä olevat tottelevat heti, muille lähtee lähetti. Koko jono kulkee saman käskyn mukana. */
export function commandUnits(w: World, b: Belief, given: CommandSpec): void {
  let group: Ghost[] = [];
  for (const id of new Set(given.unitIds)) {
    const g = b.ghosts.get(id);
    if (g && g.kind !== 'messenger') group.push(g);
  }
  if (group.length === 0) return;

  const wanted = stepSpecs(given);
  const steps = wanted.map((one) => usableStep(w, b, one as QueueStep, group)).filter((one) => one !== null);
  if (wanted.length > 0) {
    if (steps.length === 0) return;
    // Ne, jotka eivät osaa yhtäkään vaihetta, jäävät pois.
    group = group.filter((g) => steps.some((one) => canDo(g.kind, one)));
    if (group.length === 0) return;
  }
  const rest = given.kind === 'none' || given.kind === 'stop';
  const spec: CommandSpec = rest ? { ...given, points: [], then: steps } : {
    ...given, ...steps[0], fight: steps[0].fight, building: steps[0].building, buildingId: steps[0].buildingId, targetId: steps[0].targetId, then: steps.slice(1),
  };
  const order = makeOrder(w, spec, group, planningMap(b));
  const far: Ghost[] = [];
  for (const g of group) {
    dropPending(b, g.id, (old) => supersedes(order, old));
    if (g.live) receiveOrder(w, w.byId.get(g.id)!, order);
    else far.push(g);
  }
  if (far.length > 0) {
    const chief = w.commanders[0];
    b.pending.push({ order, from: vec(chief), unitIds: far.map((g) => g.id) });
    const courier = sendCourier(w, chief, order, far.map((g) => ({ id: g.id, at: g, route: g.route.slice() })));
    b.expected.push({ courierId: courier.id, sentAt: w.tick, dueAt: w.tick + tripLimit(b, chief, far), unitIds: far.map((g) => g.id), at: vec(far[0]) });
    if (order.steps.length > 0) {
      const last = order.steps[order.steps.length - 1];
      for (const g of far) {
        const legs = order.steps.filter((one) => canDo(g.kind, one)).map(stepLeg);
        if (legs.length === 0) continue;
        const end = legs[legs.length - 1];
        if (last.gather) end.points.push(...workRound(w, last.gather, last.dest));
        else if (order.returnHome ?? g.returnHome) end.points.push(homePoint(w, last.dest, order.from));
        g.route.push(...legs);
      }
    }
    say(w, b, isQuery(order) ? 'Lähetti lähti kysymään tilannetta.' : 'Lähetti lähti viemään käskyä.', 'info');
  }
  syncGhosts(w, b, findContact(w, b));
  updateRoutes(w, b);
}

/** Vaihe siistittynä, tai null, jos siinä ei ole järkeä sen mukaan, mitä pelaaja tietää. */
function usableStep(w: World, b: Belief, one: QueueStep, group: Ghost[]): QueueStep | null {
  if (one.kind === 'move' || one.kind === 'attack') {
    const points = validPoints(one.points);
    return points.length > 0 ? { ...one, points } : null;
  }
  const able = group.filter((g) => canDo(g.kind, one));
  if (able.length === 0 || !workTarget(w, one, planningMap(b))) return null;
  if (one.kind === 'build') {
    if (!able.some((g) => canStart(g, one.building!))) { say(w, b, 'Kuningas voi aloittaa vain päärakennuksen.', 'info'); return null; }
    if (canPlace(b, one.building!, one.points[0]) !== 'ok') { say(w, b, 'Siihen ei voi rakentaa.', 'bad'); return null; }
  }
  return one;
}

/** Voiko rakennuksen sijoittaa tähän sen mukaan, mitä pelaaja tietää. */
export const canPlace = (b: Belief, kind: BuildingKind, at: Vec): PlaceResult => canPlaceOn(planningMap(b), kind, at);

const clampToMap = (p: Vec): Vec => ({ x: Math.max(0.5, Math.min(MAP_SIZE - 0.5, p.x)), y: Math.max(0.5, Math.min(MAP_SIZE - 0.5, p.y)) });

const validPoints = (points: Vec[]): Vec[] => points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map(clampToMap);

/**
 * Pelaajan kartta, jonka päällä on oikea maasto niissä ruuduissa, jotka ovat juuri nyt valossa: ne pelaaja näkee itse.
 * Vain suunnittelua varten. Pelaajan karttaan tämä ei jää, eikä aiemmin nähty pimeä ruutu kelpaa.
 */
export function planningMap(b: Belief): Uint8Array {
  if (b.planning) return b.planning;
  const map = b.chart.terrain.slice();
  for (const l of b.lights) {
    for (let y = Math.max(0, Math.floor(l.y - l.r)); y <= Math.min(MAP_SIZE - 1, Math.floor(l.y + l.r)); y++) {
      for (let x = Math.max(0, Math.floor(l.x - l.r)); x <= Math.min(MAP_SIZE - 1, Math.floor(l.x + l.r)); x++) {
        const dx = x + 0.5 - l.x, dy = y + 0.5 - l.y, i = idx(x, y);
        if (dx * dx + dy * dy <= l.r * l.r && b.liveTerrain[i] !== T.UNKNOWN) map[i] = b.liveTerrain[i];
      }
    }
  }
  return (b.planning = map);
}

/** Reitin esikatselu ennen käskyä. */
export const planRoute = (b: Belief, unitIds: number[], points: Vec[]): Vec[] => previewRoute(b, planningMap(b), unitIds, validPoints(points));

// ---- Joka askel ----

export function observe(w: World, b: Belief): void {
  b.planning = null;
  drawOwnBuildings(w, b);
  const contact = findContact(w, b);
  buryFallen(w, b, contact);
  syncGhosts(w, b, contact);
  collectSketches(w, b);
  lightTerrain(w, b);
  seeEnemies(w, b);
  hearNews(w, b);
  noticeLate(w, b);
  syncHoldings(w, b);
}

/** Omat rakennukset ja niiden jättämät tyhjät paikat ovat aina pelaajan kartalla oikein. */
function drawOwnBuildings(w: World, b: Belief): void {
  let news = false;
  for (const { tile, known } of w.changed) {
    if (!known) continue;
    b.chart.terrain[tile] = b.liveTerrain[tile] = w.terrain[tile];
    b.chart.seenAt[tile] = w.tick;
    news = true;
  }
  if (news) { b.chartVersion++; b.liveTerrainVersion++; }
}

/** Rakennukset ja varat. Ruoka lasketaan pelaajan tuntemista joukoista, jotta se ei paljasta kaukaista kuolemaa. */
export function syncHoldings(w: World, b: Belief): void {
  b.buildings = w.buildings.map((o) => ({
    id: o.id, kind: o.kind, x: o.x, y: o.y, size: o.size, hp: Math.max(1, Math.ceil(o.hp - 1e-6)), maxHp: o.maxHp,
    progress: o.done ? 1 : Math.min(0.999, o.progress), builders: o.builders,
    queue: o.queue.map((q, i) => ({ kind: q.kind, progress: i === 0 ? 1 - q.left / (TRAINING[q.kind].seconds * TPS) : 0 })),
  }));
  let used = queuedFood(w);
  for (const g of b.ghosts.values()) if (isTrainable(g.kind) && !g.lost) used += TRAINING[g.kind].food;
  b.resources = { gold: w.gold, wood: w.wood, foodUsed: used, foodCap: foodCap(w) };
}

/** Kuolemasta kuullaan vain, jos se tapahtui yhteyden sisällä. */
function buryFallen(w: World, b: Belief, contact: Map<number, boolean>): void {
  for (const u of w.fallen) {
    if (!contact.has(u.id)) continue;
    b.ghosts.delete(u.id);
    dropPending(b, u.id, () => true);
    if (u.kind !== 'messenger' && u.kind !== 'commander') say(w, b, `${NAMES[u.kind]} kaatui.`, 'bad', u);
  }
}
const NAMES: Record<UnitKind, string> = {
  worker: 'Työläinen', swordsman: 'Miekkamies', archer: 'Jousimies', scout: 'Scout', messenger: 'Lähetti', commander: 'Kuningas',
};

/** Päivittää yhteydessä olevat joukot. Muut jäävät siihen, missä ne viimeksi tiedettiin. */
function syncGhosts(w: World, b: Belief, contact: Map<number, boolean>): void {
  for (const u of w.units) {
    const primary = contact.get(u.id);
    if (primary === undefined) continue;
    let g = b.ghosts.get(u.id);
    if (!g) g = addGhost(b, u, true, w.tick);
    else if (!g.live) {
      // Joukko tuli kuuluville: matkalla olevat käskyt voi antaa sille suoraan.
      for (const p of b.pending) if (p.unitIds.includes(u.id) && !u.received.has(p.order.seq)) receiveOrder(w, u, p.order);
      dropPending(b, u.id, () => true);
    }
    g.x = u.x; g.y = u.y; g.px = u.px; g.py = u.py;
    g.hp = u.hp; g.state = stateOf(u); g.stance = u.stance; g.fight = u.fight; g.returnHome = u.returnHome;
    g.job = jobOf(u); g.carrying = u.carrying;
    g.live = true; g.seenAt = w.tick; g.missing = false; g.lost = false; g.primary = primary;
    g.queue = u.queue;
    if (g.state === 'blocked' && !b.toldBlocked.has(u.blockedAt)) {
      b.toldBlocked.add(u.blockedAt);
      say(w, b, u.kind === 'commander' ? 'Kuningas pysähtyi: reitti on poikki.' : 'Joukko pysähtyi: reitti on poikki.', 'bad', u);
    }
  }
  for (const g of b.ghosts.values()) {
    if (!g.live || g.seenAt === w.tick) continue;
    const u = w.byId.get(g.id) ?? w.fallen.find((f) => f.id === g.id); // kaatuminen yhteyden reunalla ei saa näkyä
    if (g.kind === 'messenger') { b.ghosts.delete(g.id); continue; }
    // Yhteys katkesi juuri: muistetaan, minne joukko oli menossa.
    g.live = false; g.px = g.x; g.py = g.y;
    g.route = u ? aheadOf(w, u) : [];
    g.queue = g.queue.slice();
    g.trip = u ? tripOf(w, u, g) : null;
  }
  // Haamun paikka on valossa, mutta joukko ei ole siinä: pelaaja näkee, että paikka on tyhjä.
  for (const g of b.ghosts.values()) if (!g.live && !g.missing && isLit(b, g)) g.missing = true;
}

/** Scout luovuttaa piirroksensa minkä tahansa valmiin päärakennuksen luona. */
function collectSketches(w: World, b: Belief): void {
  for (const u of w.units) {
    if (u.team !== 0 || !u.sketch) continue;
    if (!atMain(w, u)) { b.away.add(u.id); continue; }
    const back = b.away.has(u.id);
    if (!back && (w.tick + u.id) % MERGE_EVERY !== 0) continue;
    const got = mergeChart(b.chart, u.sketch);
    u.sketch = emptyChart();
    u.safe = false;
    b.away.delete(u.id);
    if (got.changed) b.chartVersion++;
    if (!back || (got.newTiles < WORTHWHILE_TILES && got.newMarks === 0)) continue;
    const seen = got.newMarks === 0 ? '' : got.newMarks === 1 ? ' Siinä on yksi uusi vihollinen.' : ` Siinä on ${got.newMarks} uutta vihollista.`;
    say(w, b, `Scout palasi ja toi piirroksen.${seen}`, 'good', u);
  }
}

function lightTerrain(w: World, b: Belief): void {
  let news = false;
  for (const o of w.buildings) {
    if (!o.done || b.litBuildings.has(o.id)) continue;
    b.litBuildings.add(o.id);
    if (reveal(w, b, centreOf(o), BUILDINGS[o.kind].light)) news = true;
  }
  for (const g of b.ghosts.values()) {
    if (!g.live || !g.primary) continue;
    if (Math.abs(g.x - g.litX) + Math.abs(g.y - g.litY) < 0.25) continue;
    g.litX = g.x; g.litY = g.y;
    if (reveal(w, b, g, STATS[g.kind].sight)) news = true;
  }
  // Valossa kaatunut puu näkyy heti, pimeässä kaatunut vasta, kun paikka taas valaistaan.
  for (const { tile } of w.changed) {
    if (b.liveTerrain[tile] === w.terrain[tile]) continue;
    if (isLit(b, centreOfTile(tile), EDGE)) { b.liveTerrain[tile] = w.terrain[tile]; news = true; }
  }
  if (news) b.liveTerrainVersion++;
}

function reveal(w: World, b: Belief, at: Vec, sight: number): boolean {
  const r = sight + EDGE;
  let news = false;
  for (let y = Math.max(0, Math.floor(at.y - r)); y <= Math.min(MAP_SIZE - 1, Math.floor(at.y + r)); y++) {
    for (let x = Math.max(0, Math.floor(at.x - r)); x <= Math.min(MAP_SIZE - 1, Math.floor(at.x + r)); x++) {
      const dx = x + 0.5 - at.x, dy = y + 0.5 - at.y, i = idx(x, y);
      if (b.liveTerrain[i] === w.terrain[i] || dx * dx + dy * dy > r * r) continue;
      b.liveTerrain[i] = w.terrain[i];
      news = true;
    }
  }
  return news;
}

function seeEnemies(w: World, b: Belief): void {
  const lit = (p: Vec): boolean => isLit(b, p);
  b.enemies = [];
  for (const u of w.units) {
    if (u.team !== 1 || !lit(u)) continue;
    b.enemies.push({
      id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.px, py: u.py,
      hp: Math.ceil(u.hp), maxHp: STATS[u.kind].hp, state: stateOf(u),
    });
  }
  // Lyönti näytetään vain, kun sen molemmat päät ovat valossa: muuten nuoli paljastaisi ampujan.
  b.hits = w.hits.filter((h) => lit(h.from) && lit(h.to)).map((h) => ({ kind: h.kind, from: vec(h.from), to: vec(h.to) }));

  const chief = w.commanders[0];
  if (chief.attackedAt === w.tick && w.tick - b.chiefAlarmAt > ALARM_GAP) {
    b.chiefAlarmAt = w.tick;
    say(w, b, 'Kuninkaan kimppuun on hyökätty!', 'bad', chief);
  }
  const byBase = (e: Vec): boolean => w.buildings.some((o) => dist(e, centreOf(o)) <= NEAR_BASE);
  const atBase = b.enemies.find(byBase);
  if (atBase) {
    if (w.tick - b.alarmAt > ALARM_GAP) say(w, b, 'Tukikohdan lähellä näkyy vihollisia.', 'bad', atBase);
    b.alarmAt = w.tick;
  }
  const inField = b.enemies.find((e) => !byBase(e));
  if (inField) {
    if (w.tick - b.fieldAlarmAt > ALARM_GAP) say(w, b, 'Kuninkaan lähellä näkyy vihollisia.', 'bad', inField);
    b.fieldAlarmAt = w.tick;
  }
}

// ---- Rakentaminen ----

const BUILDING_NAMES: Record<BuildingKind, string> = { main: 'Päärakennus', barracks: 'Parakit', farm: 'Maatila' };

/** Rakennuksista tiedetään aina, rakentajan ongelmista vain, jos hän on näkyvissä. */
function hearNews(w: World, b: Belief): void {
  for (const n of w.news) {
    if (n.unitId !== 0 && !b.ghosts.get(n.unitId)?.live) continue;
    const name = n.what ? BUILDING_NAMES[n.what] : '';
    const cost = n.what ? BUILDINGS[n.what].cost : { gold: 0, wood: 0 };
    const plural = n.what === 'barracks';
    if (n.kind === 'done') say(w, b, `${name} ${plural ? 'valmistuivat' : 'valmistui'}.`, 'good', n.at);
    else if (n.kind === 'destroyed') say(w, b, `${name} ${plural ? 'tuhoutuivat' : 'tuhoutui'}.`, 'bad', n.at);
    else if (n.kind === 'attacked') {
      if (w.tick - b.siegeAlarmAt > ALARM_GAP) say(w, b, `Vihollinen hyökkää rakennuksen kimppuun: ${name.toLowerCase()}.`, 'bad', n.at);
      b.siegeAlarmAt = w.tick;
    } else {
      const text = n.kind === 'gold' ? `Kulta ei riitä. ${name} ${plural ? 'maksavat' : 'maksaa'} ${cost.gold} kultaa ja ${cost.wood} puuta.`
        : n.kind === 'wood' ? `Puu ei riitä. ${name} ${plural ? 'maksavat' : 'maksaa'} ${cost.gold} kultaa ja ${cost.wood} puuta.`
        : n.kind === 'occupied' ? 'Rakennuspaikka ei ole vapaa.'
        : n.kind === 'unreachable' ? 'Rakentaja ei pääse rakennuspaikalle.'
        : 'Työläinen ei löydä lisää puita.';
      if (!b.log.some((l) => l.text === text && w.tick - l.tick < REPEAT_GAP)) say(w, b, text, 'bad', n.at);
    }
  }
}

// ---- Myöhässä oleva lähetti ----

/** Matkan pituus pelaajan kartalla. */
function knownDistance(chart: Uint8Array, a: Vec, b: Vec): number {
  const direct = dist(a, b);
  if (direct < 4) return direct;
  let sum = 0, prev = -1;
  for (const t of findPath(chart, a, b)) {
    sum += prev >= 0 && t % MAP_SIZE !== prev % MAP_SIZE && Math.floor(t / MAP_SIZE) !== Math.floor(prev / MAP_SIZE) ? Math.SQRT2 : 1;
    prev = t;
  }
  return Math.max(sum, direct);
}

/** Kuinka monessa askeleessa lähetin pitäisi ehtiä takaisin. Perustuu vain siihen, mitä pelaaja tietää. */
function tripLimit(b: Belief, chief: Vec, targets: Ghost[]): number {
  const chart = planningMap(b);
  // Samalla käskyllä lähteneet kulkevat yhdessä, joten heistä riittää yksi.
  const legOf = (g: Ghost): number => g.route.at(-1)?.seq ?? 0;
  const rest = targets.filter((g, i) => legOf(g) === 0 || targets.findIndex((o) => legOf(o) === legOf(g)) === i);
  let at: Vec = chief, length = 0;
  while (rest.length > 0) {
    const next = rest.reduce((p, q) => (dist(at, q) < dist(at, p) ? q : p));
    rest.splice(rest.indexOf(next), 1);
    length += knownDistance(chart, at, next);
    at = next;
    for (const leg of next.route) for (const p of leg.points) { length += knownDistance(leg.chart, at, p); at = p; }
  }
  const back = knownDistance(chart, at, chief);
  return Math.ceil(((length + back) / STATS.messenger.speed) * LATE_FACTOR) + LATE_EXTRA;
}

/** Kertoo kerran jokaisesta lähetistä, joka ei ole palannut ajoissa. Ei erota kuollutta myöhästyneestä. */
function noticeLate(w: World, b: Belief): void {
  const late = b.expected.filter((e) => w.tick >= e.dueAt);
  if (late.length === 0) return;
  b.expected = b.expected.filter((e) => w.tick < e.dueAt);
  for (const e of late) {
    // Muuten kaukana kaatuneen armeijan ruoka jäisi varatuksi, jos lähetitkin kaatuvat samaan paikkaan.
    for (const id of e.unitIds) { const g = b.ghosts.get(id); if (g && !g.live && g.seenAt <= e.sentAt) g.lost = true; }
    const known = e.unitIds.map((id) => b.ghosts.get(id)).find((g) => g !== undefined);
    say(w, b, 'Lähettiä ei ole kuulunut takaisin.', 'bad', known ?? e.at);
  }
}

// ---- Lähetin kertomus ----

const STATE_TEXT: Record<UnitState, [string, string]> = {
  blocked: ['joukko oli pysähtynyt, reitti oli poikki', 'joukkoa oli pysähtynyt, reitti oli poikki'],
  fighting: ['joukko oli taistelussa', 'joukkoa oli taistelussa'],
  moving: ['joukko oli matkalla', 'joukkoa oli matkalla'],
  idle: ['joukko oli paikallaan', 'joukkoa oli paikallaan'],
};

/** Lähetti on palannut: vasta nyt pelaaja saa tietää, mitä se näki. */
export function hearCourier(w: World, b: Belief, courier: Unit): void {
  const c = courier.courier!;
  const seq = c.order.seq;
  const query = isQuery(c.order);
  b.ghosts.delete(courier.id);
  b.expected = b.expected.filter((e) => e.courierId !== courier.id);

  for (const r of c.reports) {
    const g = b.ghosts.get(r.unitId);
    dropPending(b, r.unitId, (o) => o.seq === seq);
    if (!g || g.live || r.tick < g.seenAt) continue;
    g.x = g.px = r.x; g.y = g.py = r.y;
    g.hp = r.hp; g.state = r.state; g.stance = r.stance; g.fight = r.fight; g.returnHome = r.returnHome; g.job = r.job; g.carrying = r.carrying;
    g.seenAt = r.tick; g.missing = false; g.lost = false;
    g.trip = r.trip; g.queue = r.queue;
    const later = g.route.filter((leg) => leg.seq > seq);
    g.route = [...r.ahead, ...later];
  }

  let lost = 0;
  let lostAt: Vec | undefined;
  for (const id of c.lost) {
    const g = b.ghosts.get(id);
    dropPending(b, id, (o) => o.seq === seq);
    if (!g || g.live || g.seenAt > c.sentAt) continue;
    g.missing = true; g.lost = true;
    g.trip = null; g.queue = []; // koko reitti on katsottu, eikä joukkoa ollut siellä
    lost++;
    lostAt ??= g;
  }

  const n = c.reports.length;
  const where = n > 0 ? c.reports[0] : undefined;
  if (n > 0 && !query) say(w, b, n === 1 ? 'Lähetti palasi: käsky meni perille.' : `Lähetti palasi: käsky meni perille ${n} joukolle.`, 'good', where);
  for (const state of ['blocked', 'fighting', 'moving', 'idle'] as const) {
    const those = c.reports.filter((r) => r.before === state);
    if (those.length === 0 || (!query && (state === 'moving' || state === 'idle'))) continue;
    let text = those.length === 1 ? STATE_TEXT[state][0] : `${those.length} ${STATE_TEXT[state][1]}`;
    const left = query && state === 'moving' ? Math.round(Math.max(...those.map((r) => (r.trip ? distanceLeft(r) : 0)))) : 0;
    if (left > 0) text += `, perille oli noin ${left} ruutua`;
    say(w, b, `Lähetti kertoo: ${text}.`, state === 'blocked' || state === 'fighting' ? 'bad' : 'info', those[0]);
  }
  if (lost > 0) say(w, b, lost === 1 ? 'Lähetti palasi, mutta ei löytänyt joukkoa.' : `Lähetti palasi, mutta ei löytänyt ${lost} joukkoa.`, 'bad', lostAt);
}


/** Matkaa jäljellä siinä vaiheessa, jota joukko oli tekemässä. */
function distanceLeft(r: { x: number; y: number; ahead: RouteLeg[] }): number {
  let sum = 0;
  let from: Vec = r;
  for (const p of r.ahead[0]?.points ?? []) { sum += dist(from, p); from = p; }
  return sum;
}
