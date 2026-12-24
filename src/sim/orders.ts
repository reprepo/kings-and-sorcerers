// Käskyn muodostaminen, vastaanottaminen ja vaiheiden eteneminen. Sama koodi palvelee kaikkia pelaajia.
import { beginAreaStep, clampAreaRadius } from './area';
import { canRepair, isDamaged, isMachineDamaged } from './buildings';
import { iceRisky } from './climate';
import { beingDismantled, canDismantle } from './dismantle';
import { BUILDINGS, SHIP_GAP, SHIP_LENGTH, canAutocast, canBoard, canCast, isCarrier, isCaster } from './data';
import { breakFollowCycle, unaware } from './follow';
import { landingOrder } from './griffins';
import { formationRowOf, formationTargets } from './formation';
import { minedFor, sailToSpot } from './mines';
import { fakeTreeUnit } from './powder';
import { cancelAllDispatches, commandPost } from './messengers';
import { goHome, halt, lookAround, remainingDist, stampBuildings } from './movement';
import { shallow, slotsAround } from './path';
import { centreOf, centreOfTile, nearestDrop, rectDist, sanctumOf, takesLoad, tileRect } from './places';
import { ATTACK_AREA_RADIUS, MAP_SIZE, T, TPS, idx, inMap, mapSizeOf, type CommandSpec, type PlayerId, type UnitKind, type Unqueue, type Vec } from './types';
import { canAttack, canAttackGround, canWade, fellsTrees, flies, isShip, layerOf, strikesFromShore } from './units';
import { ashoreSpot, canCarry, stepAshore } from './transport';
import { devRule, dist, knowsGround, tileOf, vec, type Gather, type Order, type Site, type Step, type Unit, type World } from './world';
import { beginBuild, buildSpot, canAssignMine, canHaul, chooseTree, gatherSpot, mineAt, mineByTile, reachableDrop, siteGone, skipSite } from './workers';

/** Hallittu joukko ei tottele omistajaansa, mutta tämä luulee sen saaneen käskyn. Siksi käsky menee varjolle.
 *  Muuten käsky vaikuttaa vain yksikköön itseensä, joten sen voi antaa myös jäljennökselle. */
const redirected = (u: Unit, order: Order): Unit => (u.thrall && order.by !== u.master ? u.thrall.shadow : u);

/** Käskyn saaja sellaisena kuin käskijä sen tuntee. */
export interface Addressee { id: number; kind: UnitKind; x: number; y: number }

type StepSpec = Pick<CommandSpec, 'points' | 'fight' | 'patrol' | 'ground' | 'own' | 'building' | 'buildingId' | 'targetId' | 'spell' | 'line' | 'areaRadius' | 'resource'> & { kind: CommandSpec['kind'] };

/** Työkäskyn kohde. null = käsky ei tarkoita mitään. Loitsun paikan täyttää belief: se on kohteen paikka pelaajan tiedon mukaan. */
export function workTarget(w: World, owner: PlayerId, spec: StepSpec, chart: Uint8Array): { gather?: Gather; site?: Site; tiles?: Vec[]; at: Vec } | null {
  const p = spec.points[0], N = w.mapSize;
  if (spec.areaRadius !== undefined && spec.areaRadius > 0 && p) {
    if (spec.kind === 'repair' || spec.kind === 'assist') return { at: clampToMap(p, N) };
    if (spec.kind === 'gather' && (spec.resource === 'wood' || spec.resource === 'gold')) return { at: clampToMap(p, N) };
  }
  if (spec.kind === 'gather' && p) {
    const x = Math.floor(p.x), y = Math.floor(p.y);
    if (!inMap(x, y, N)) return null;
    const tile = idx(x, y, N);
    if (chart[tile] === T.FOREST) return { gather: { kind: 'wood', tile }, at: centreOfTile(tile, N) };
    const mine = chart[tile] === T.MINE ? mineAt(w, tile) : null;
    return mine === null ? null : { gather: { kind: 'gold', tile: mine }, at: centreOf(tileRect(mine, mineByTile(w, mine)?.size ?? 2, N)) };
  }
  if (spec.kind === 'build' && p && spec.building) {
    const site: Site = { id: 0, kind: spec.building, x: p.x, y: p.y };
    const at = centreOf({ x: p.x, y: p.y, size: BUILDINGS[spec.building].size });
    return spec.points.length > 1 ? { site, at, tiles: spec.points.map(vec) } : { site, at };
  }
  if (spec.kind === 'assist') {
    const b = w.buildings.find((o) => o.id === spec.buildingId && o.owner === owner && !o.done);
    if (b) return { site: { id: b.id, kind: b.kind, x: b.x, y: b.y }, at: centreOf(b) };
  }
  if (spec.kind === 'repair') {
    if (spec.buildingId) {
      const b = w.buildings.find((o) => o.id === spec.buildingId && o.owner === owner && isDamaged(o));
      if (b) return { site: { id: b.id, kind: b.kind, x: b.x, y: b.y }, at: centreOf(b) };
    }
    if (spec.targetId) {
      const t = w.byId.get(spec.targetId);
      if (t && t.team === w.players[owner].team && isMachineDamaged(w, t)) return { at: vec(t) };
    }
  }
  if (spec.kind === 'dismantle' && spec.buildingId) {
    const b = w.buildings.find((o) => o.id === spec.buildingId && canDismantle(w, owner, o));
    if (b) return { site: { id: b.id, kind: b.kind, x: b.x, y: b.y }, at: centreOf(b) };
  }
  if (spec.kind === 'deliver') {
    const b = spec.buildingId ? w.buildings.find((o) => o.id === spec.buildingId && o.owner === owner && takesLoad(o, spec.resource ?? 'wood')) : p && nearestDrop(w, owner, p, spec.resource ?? 'gold');
    return b ? { at: centreOf(b) } : null;
  }
  if (spec.kind === 'cast' && p && spec.spell) return { at: p };
  if (spec.kind === 'promote') { const b = sanctumOf(w, owner, spec.buildingId); return b ? { at: centreOf(b) } : null; }
  if (spec.kind === 'mine' && p) return { at: p, tiles: spec.points.map(vec) };
  if ((spec.kind === 'follow' || spec.kind === 'board') && p && spec.targetId) return { at: p };
  return null;
}

/** Kaikki käskyn vaiheet järjestyksessä: käsky itse ja sen then-lista. */
export const stepSpecs = (spec: CommandSpec): StepSpec[] =>
  [...(spec.kind === 'none' || spec.kind === 'stop' ? [] : [spec]), ...(spec.then ?? [])];

/** seq annetaan vain, kun käsky korvaa toisen: väärennetyllä on alkuperäisen numero. */
export function makeOrder(w: World, owner: PlayerId, spec: CommandSpec, group: Addressee[], chart: Uint8Array, seq = w.nextSeq++): Order {
  const from = commandPost(w, owner);
  const mined = group.some((g) => isShip(g.kind)) ? minedFor(w, owner) : null;
  const order: Order = { seq, by: owner, kind: spec.kind, append: spec.append === true && !spec.first, steps: [], chart, from };
  if (spec.first) order.first = true;
  if (spec.unqueue) order.unqueue = { ...spec.unqueue };
  let at = group; // missä joukko on, kun vaihe alkaa
  let patrolFrom: Addressee[] | null = null; // missä joukko on, kun partio alkaa: sinne palataan kierroksen lopuksi
  for (const raw of stepSpecs(spec)) {
    const one: StepSpec = raw.patrol && raw.kind === 'move' ? { ...raw, fight: undefined, line: undefined, areaRadius: undefined } : raw;
    if (one.patrol) patrolFrom ??= at;
    const walk = one.kind === 'move' || one.kind === 'attack' || one.kind === 'unload';
    const work = walk ? null : workTarget(w, owner, one, chart);
    if (!walk && !work) continue;
    const isArea = one.areaRadius !== undefined && one.areaRadius > 0 && one.points.length > 0
      && (one.kind === 'repair' || one.kind === 'assist' || (one.kind === 'gather' && (one.resource === 'wood' || one.resource === 'gold')) || one.kind === 'attack' || (one.kind === 'move' && one.fight === true));
    const isLine = !isArea && walk && one.line !== undefined && one.line.length >= 2;
    const t: Targets = work
      ? { points: [work.at], slots: new Map(group.map((g) => [g.id, work.at])), dest: work.at }
      : isLine
        ? formationTargets(one.line!, at, chart)
        : orderTargets(one.points, at, chart, iceRisky(w), one.kind === 'attack');
    const step: Step = {
      id: `${order.seq}.${order.steps.length}`, seq: order.seq, kind: one.kind as Step['kind'], points: t.points, slots: t.slots, dest: t.dest,
      targetId: one.kind === 'attack' || one.kind === 'cast' || one.kind === 'follow' || one.kind === 'repair' || one.kind === 'board' ? one.targetId ?? 0 : one.kind === 'promote' || one.kind === 'deliver' ? one.buildingId ?? 0 : 0, chart, from,
      ...(mined ? { mined } : {}),
      ...(t.wet ? { wet: true } : {}),
      ...(isLine ? { line: true } : {}),
      ...(isArea ? { area: { center: clampToMap(one.points[0]!, w.mapSize), radius: clampAreaRadius(one.areaRadius!, w.mapSize), ...(one.kind === 'gather' && one.resource ? { resource: one.resource } : {}) } } : {}),
    };
    if (one.kind === 'cast') step.spell = one.spell;
    if (one.fight && one.kind === 'move') step.fight = true;
    if (one.patrol && one.kind === 'move') step.patrol = true;
    if (one.kind === 'attack' && one.ground) step.ground = true;
    if (one.kind === 'attack' && one.own) step.own = true;
    if (work?.gather) step.gather = work.gather;
    if (work?.site) step.site = work.site;
    if (work?.tiles) step.tiles = work.tiles;
    if (spec.burrow === false) step.surface = true;
    if (spec.first && !step.patrol) step.once = true;
    order.steps.push(step);
    at = group.map((g) => ({ ...g, ...t.slots.get(g.id)! }));
  }
  if (patrolFrom) order.steps.push(patrolHome(order, patrolFrom, chart, from));
  if (spec.stance !== undefined) order.stance = spec.stance;
  if (spec.hold !== undefined) order.hold = spec.hold;
  if (spec.returnHome !== undefined) order.returnHome = spec.returnHome;
  if (spec.repeat !== undefined) order.repeat = spec.repeat;
  if (spec.burrow !== undefined) order.burrow = spec.burrow;
  if (spec.autocast) order.autocast = { spell: spec.autocast.spell, on: spec.autocast.on };
  if (spec.shieldWall !== undefined) order.shieldWall = spec.shieldWall;
  if (spec.land !== undefined) order.land = spec.land;
  if (spec.trap !== undefined) order.trap = spec.trap;
  if (spec.trapAll !== undefined) order.trapAll = spec.trapAll;
  return order;
}

interface Targets { points: Vec[]; slots: Map<number, Vec>; dest: Vec; wet?: true }

/** Partion viimeinen vaihe: jokainen palaa omaan lähtöpaikkaansa, ja kierros alkaa alusta (BAR Patrol). */
function patrolHome(order: Order, start: Addressee[], chart: Uint8Array, from: Vec): Step {
  const slots = new Map(start.map((g) => [g.id, { x: g.x, y: g.y }]));
  let x = 0, y = 0;
  for (const g of start) { x += g.x / start.length; y += g.y / start.length; }
  const dest = start.length > 0 ? { x, y } : vec(from);
  return {
    id: `${order.seq}.${order.steps.length}`, seq: order.seq, kind: 'move', points: [dest], slots, dest,
    targetId: 0, chart, from, patrol: true, ...(order.steps[0]?.mined ? { mined: order.steps[0].mined } : {}),
  };
}

/** Käskyn pisteet ja jokaisen oma paikka. Ei muuta mitään, joten myös reitin esikatselu käyttää tätä. avoidIce = sulavalle jäälle ei aseteta paikkoja,
 *  attack = hyökkäyskäsky: rantaveteen menevät vain lyövät, ja ampujat jäävät maalle. */
export function orderTargets(given: Vec[], group: Addressee[], chart: Uint8Array, avoidIce = false, attack = false): Targets {
  const N = mapSizeOf(chart);
  // Välipiste voi osua kartalla metsään tai veteen: siirretään se lähimpään kuljettavaan ruutuun ryhmän puolelle.
  let from: Vec | undefined;
  if (group.length > 0) {
    let x = 0, y = 0;
    for (const u of group) { x += u.x / group.length; y += u.y / group.length; }
    from = { x, y };
  }
  const points: Vec[] = [];
  let prev = from;
  // Pelkkä laivasto kiertää välipisteet vedessä, muut maalla.
  const fleet = group.length > 0 && group.every((g) => isShip(g.kind));
  for (let i = 0; i < given.length; i++) {
    const p = given[i]!;
    if (i < given.length - 1) {
      const snapped = slotsAround(chart, p, 1, prev, false, fleet ? 'sail' : 'walk')[0] ?? p;
      points.push(snapped);
      prev = snapped;
    } else {
      points.push(vec(p));
    }
  }
  const end = points[points.length - 1]!;
  const fliers = group.filter((g) => flies(g.kind)), ships = group.filter((g) => isShip(g.kind));
  const walkers = fliers.length > 0 || ships.length > 0 ? group.filter((g) => !flies(g.kind) && !isShip(g.kind)) : group;
  // Rantaveteen käsketyt kahlaavat sinne. Muuten paikat ovat aina maalla, ja pyörillä kulkevat jäävät rannalle.
  const waders = inMap(Math.floor(end.x), Math.floor(end.y), N) && shallow(chart, tileOf(end, N), N) ? walkers.filter((g) => (attack ? strikesFromShore : canWade)(g.kind)) : [];
  const wet = waders.length > 0 ? slotsAround(chart, end, waders.length, prev, avoidIce, 'wade') : [];
  const dry = waders.length > 0 ? walkers.filter((g) => !waders.includes(g)) : walkers;
  const land = dry.length > 0 || (walkers.length === 0 && ships.length === 0) ? slotsAround(chart, end, Math.max(1, walkers.length), prev, avoidIce).filter((p) => wet.every((o) => dist(o, p) > 0.4)).slice(0, Math.max(1, dry.length)) : [];
  const slots = assignSlots(points, land, dry);
  for (const [id, at] of assignSlots(points, wet, waders)) slots.set(id, at);
  // Lentävät menevät tarkalleen pyydettyyn kohtaan, vaikka se olisi veden yllä.
  fliers.forEach((g, i) => slots.set(g.id, clampToMap({ x: end.x + AIR_SLOTS[i % AIR_SLOTS.length][0], y: end.y + AIR_SLOTS[i % AIR_SLOTS.length][1] }, N)));
  // Laivat asettuvat veteen väljemmin, koska ne ovat isompia. Lippulaiva valitsee ensin ja jää laivaston keskelle, ja muista
  // lähin laiva saa lähimmän paikan.
  const turn = (g: Addressee): number => (g.kind === 'flagship' ? 0 : 1);
  const fleetOrder = ships.slice().sort((a, b) => turn(a) - turn(b) || dist(a, end) - dist(b, end) || a.id - b.id);
  const harbour = ships.length > 0 ? shipSlots(chart, end, fleetOrder.map((g) => g.kind), prev) : [];
  fleetOrder.forEach((g, i) => slots.set(g.id, harbour[i] ?? vec(end)));
  return { points, slots, dest: walkers.length > 0 ? (wet[0] ?? land[0])! : ships.length > 0 && harbour.length > 0 ? harbour[0] : vec(end), ...(wet.length > 0 ? { wet: true as const } : {}) };
}

export { SHIP_LENGTH };
/** Mahtuvatko kaksi laivaa näin lähekkäin: sivusuunnassa 3/4 keskileveydestä, pystysuunnassa puolet (mastot saavat mennä edellisen eteen), aina vähintään SHIP_GAP. */
export function shipsApart(a: Vec, ak: UnitKind, b: Vec, bk: UnitKind): boolean {
  const len = ((SHIP_LENGTH[ak] ?? 2.4) + (SHIP_LENGTH[bk] ?? 2.4)) / 2;
  return Math.abs(a.x - b.x) >= Math.max(SHIP_GAP, len * 0.75) || Math.abs(a.y - b.y) >= Math.max(SHIP_GAP, len * 0.5);
}
export interface Berth { at: Vec; kind: UnitKind }
/** Lähin vapaa paikka laivalle valmiista ehdokkaista. Jos väljää paikkaa ei ole, se, jossa on eniten tilaa. */
function freeBerth(pool: readonly Vec[], kind: UnitKind, taken: readonly Berth[]): Vec | undefined {
  let best: Vec | undefined, room = -1;
  for (const p of pool) {
    let worst = Infinity;
    for (const t of taken) {
      if (shipsApart(p, kind, t.at, t.kind)) continue;
      worst = Math.min(worst, Math.max(Math.abs(p.x - t.at.x), Math.abs(p.y - t.at.y)));
    }
    if (worst === Infinity) return p;
    if (worst > room) { room = worst; best = p; }
  }
  return best;
}
/** Paikat laivoille vedessä tai jäässä lähimmästä alkaen niin, etteivät ne peitä toisiaan (shipsApart). kinds-järjestyksessä. Kartalla tuntematon vesi kelpaa. */
export function shipSlots(chart: Uint8Array, center: Vec, kinds: readonly UnitKind[], from?: Vec, taken: readonly Berth[] = []): Vec[] {
  const pool = slotsAround(chart, center, Math.max(8, (kinds.length + taken.length) * 10), from, false, 'sail');
  const busy = taken.slice(), out: Vec[] = [];
  for (const kind of kinds) {
    const at = freeBerth(pool, kind, busy) ?? pool[0] ?? vec(center);
    out.push(at);
    busy.push({ at, kind });
  }
  return out;
}

const AIR_SLOTS = [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [1.2, 1.2], [-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2]];
export const clampToMap = (p: Vec, size = MAP_SIZE): Vec => ({ x: Math.max(0.5, Math.min(size - 0.5, p.x)), y: Math.max(0.5, Math.min(size - 0.5, p.y)) });

/** Jakaa ryhmälle omat paikat niin, että lähitaistelijat tulevat eteen ja reitit risteävät vähän. */
function assignSlots(points: Vec[], spots: Vec[], group: Addressee[]): Map<number, Vec> {
  const slots = new Map<number, Vec>();
  const center = points[points.length - 1];
  let from: Vec;
  if (points.length > 1) from = points[points.length - 2];
  else {
    let x = 0, y = 0;
    for (const u of group) { x += u.x / group.length; y += u.y / group.length; }
    from = { x, y };
  }
  const len = dist(from, center);
  const dx = len > 0.5 ? (center.x - from.x) / len : 1, dy = len > 0.5 ? (center.y - from.y) / len : 0;
  const along = (v: Vec): number => v.x * dx + v.y * dy;
  const across = (v: Vec): number => v.y * dx - v.x * dy;
  const rest = spots.slice().sort((a, b) => along(b) - along(a) || across(a) - across(b));
  for (let row = 0; row <= 4; row++) {
    const units = group.filter((u) => formationRowOf(u.kind) === row).sort((a, b) => across(a) - across(b) || a.id - b.id);
    const mine = rest.splice(0, units.length).sort((a, b) => across(a) - across(b) || along(b) - along(a));
    units.forEach((u, i) => slots.set(u.id, mine[i] ?? center));
  }
  return slots;
}

/** Työ: hallittu ei tee sitä isännälleen. Kyytiin nousu ja purku ovat työtä. */
const isWork = (s: Pick<Step, 'kind'>): boolean => s.kind !== 'move' && s.kind !== 'attack' && s.kind !== 'cast' && s.kind !== 'follow';
/** Tekeekö yksikkö vaiheen. held = vihollisen yksikkö, joka on hallinnassa. */
export const willDo = (kind: UnitKind, held: boolean, step: Pick<Step, 'kind' | 'spell'>): boolean => canDo(kind, step) && !(held && isWork(step));
/** Osaako yksikkö tehdä vaiheen. Muut ohittavat sen. */
export const canDo = (kind: UnitKind, step: Pick<Step, 'kind' | 'spell'>): boolean =>
  step.kind === 'move' || step.kind === 'attack' || step.kind === 'follow' || (
    step.kind === 'board' ? canBoard(kind)
      : step.kind === 'promote' ? kind === 'apprentice'
      : step.kind === 'dismantle' || step.kind === 'deliver' ? kind === 'worker'
      : step.kind === 'unload' ? isCarrier(kind)
      : step.kind === 'mine' ? kind === 'minelayer'
        : step.kind === 'cast' ? (step.spell ? canCast(kind, step.spell) : isCaster(kind))
          : kind === 'worker' || (kind === 'commander' && step.kind !== 'gather'));

/**
 * Yksikkö saa käskyn. Asetukset seurataan liikekäskyistä erikseen. Vaiheiden säännöt, kun lähetit tulevat eri järjestyksessä:
 * - Korvaava käsky (tai seis) poistaa vain itseään vanhemmat vaiheet. Sitä vanhemmat käskyt eivät enää vaikuta.
 * - Lisätty käsky menee jonossa vanhempien perään ja uudempien eteen. Jo alkanutta vaihetta se ei keskeytä.
 * - Jos uudempi vaihe on jo alkanut, korvaavan käskyn omat vaiheet jäävät tekemättä.
 * - Edelle otettu käsky (first) alkaa heti, ja keskeytynyt vaihe ja muu jono jatkuvat sen jälkeen.
 */
export function receiveOrder(w: World, given: Unit, order: Order): void {
  if (given.raised) return; // luuranko tottelee vain manaajaansa
  const u = redirected(given, order);
  if (u.received.has(order.seq)) return;
  u.received.add(order.seq);
  if (order.stance !== undefined && order.seq > u.stanceSeq) { u.stance = order.stance; u.stanceSeq = order.seq; resetFight(u); }
  if (order.hold !== undefined && order.seq > u.holdSeq) { u.hold = order.hold; u.holdSeq = order.seq; resetFight(u); }
  const homeNews = order.returnHome !== undefined && order.seq > u.homeSeq;
  if (homeNews) { u.returnHome = order.returnHome!; u.homeSeq = order.seq; }
  if (order.repeat !== undefined && order.seq > u.repeatSeq) { u.repeat = order.repeat; u.repeatSeq = order.seq; }
  if (order.burrow !== undefined && u.kind === 'mole' && order.seq > u.burrowSeq) { u.wantBurrow = order.burrow; u.autoDig = false; u.burrowSeq = order.seq; }
  if (order.autocast && canAutocast(u.kind, order.autocast.spell) && !u.thrall && order.seq > u.autocastSeq[order.autocast.spell]) {
    const { spell, on } = order.autocast;
    u.autocast = { ...u.autocast, [spell]: on };
    u.autocastSeq = { ...u.autocastSeq, [spell]: order.seq };
  }
  if (order.shieldWall !== undefined && u.kind === 'shieldBearer' && order.seq > u.shieldSeq) { u.shieldWall = order.shieldWall; u.shieldSeq = order.seq; }
  if (u.kind === 'griffinRider') landingOrder(u, order);
  if (order.trap !== undefined && u.kind === 'powderCart' && order.seq > u.trapSeq) { u.trap = order.trap; u.trapSeq = order.seq; }
  if (order.trapAll !== undefined && u.kind === 'powderCart' && order.seq > u.trapAllSeq) { u.trapAll = order.trapAll; u.trapAllSeq = order.seq; }
  if (u.rooted) return;
  if (order.unqueue) unqueueBuild(w, u, order.seq, order.unqueue);
  let steps = order.steps.filter((s) => willDo(u.kind, u.thrall !== null, s));
  if (u.unqueued) { // myöhemmin annettu poisto ehti perille ennen tätä käskyä
    if (order.steps.length > 0 && !order.append && !order.first) u.unqueued = u.unqueued.filter((q) => q.seq > order.seq);
    for (const q of u.unqueued) if (q.seq > order.seq) steps = withoutBuild(steps, q);
    if (u.unqueued.length === 0) u.unqueued = undefined;
  }
  // Jo partioiva saa jonon perään vain uudet partiopisteet: paluu lähtöpaikkaan on jo kierroksessa.
  if (order.append && steps.some((s) => s.patrol) && isPatrolling(u)) steps = steps.filter((s) => s !== order.steps.at(-1) || !s.patrol);

  if (order.kind !== 'stop' && order.steps.length === 0) {
    // Seuraava tai partioiva kärry ei pysähtyisi koskaan, eikä ansa naamioituisi: ansan kytkeminen lopettaa liikkeen.
    if (order.trap && u.trap && order.seq > u.orderSeq && (u.followId !== 0 || isPatrolling(u))) { u.queue = []; drop(u); halt(u); u.post = vec(u); }
    // Käskynsä jo täyttänyt joukko noudattaa muuttunutta asetusta heti.
    if (homeNews && u.returnHome && !u.shuttle) goHome(w, u); // sukkula ei palaa kotiin kesken sukkuloinnin
    else if (homeNews && u.active?.home) { u.active = null; u.post = vec(u); halt(u); }
    return;
  }
  if (order.seq < u.orderSeq) return;
  if (u.dispatches.length > 0 && u === given) cancelAllDispatches(w, u);
  // Pelaaja ottaa autolautan ohjat: sukkulointi päättyy (ruumaan jääneet kuormat puretaan myöhemmin varastosaaren rantaan),
  // ja uusi käsky päättää myös noutorannassa odottamisen. Kyydissä olevat jäävät kyytiin. Kesken jäänyt purku alkaa alusta, kun
  // kuljetus seuraavan kerran pysähtyy varastosaaren rantaan.
  u.shuttle = null;
  if (u.loads) delete u.loads.unload;

  if (order.first) {
    if (steps.length === 0) return;
    if (u.current?.once && !u.stepDone && u.current.seq > order.seq) { // uudempi edelle otettu käsky tuli perille ensin: tämä menee sen perään
      const i = u.queue.findIndex((s) => !s.once || s.seq < order.seq);
      u.queue.splice(i < 0 ? u.queue.length : i, 0, ...steps);
      return;
    }
    let rest = [resumed(u), ...u.queue].filter((s) => s !== null);
    // Lautta, joka ei ole vielä lähtenyt noutorannasta, luopuu noudosta. Kyydissä jo olevat puretaan edelle otetun käskyn jälkeen.
    const lift = u.ferry?.left ? undefined : rest.find((s) => s.riders)?.seq;
    if (lift !== undefined) { rest = rest.filter((s) => s.seq !== lift); u.ferry = null; }
    u.queue = [...steps, ...rest];
    drop(u);
  } else if (!order.append) {
    u.ferry = null;
    u.orderSeq = order.seq;
    u.queue = u.queue.filter((s) => s.seq > order.seq);
    let ahead = 0; // uudempi edelle otettu käsky pysyy tämän edellä, vaikka se tuli perille ensin
    while (u.queue[ahead]?.once) ahead++;
    if (u.current && u.current.seq > order.seq) {
      if (u.current.once) { u.queue.splice(ahead, 0, ...steps); return; }
      // Tämän perään jonoon lisätty käsky ehti perille ensin (kyyhky ohitti viestinviejän): tämä tehdään nyt ja kesken jäänyt sen jälkeen.
      if (steps.length === 0) return;
      const later = resumed(u); // null myös keruulle, joka jatkuu jonon jälkeen itse (u.gather)
      if (later) u.queue.splice(ahead, 0, later);
    }
    const gathers = u.current !== null && u.current.seq > order.seq && u.current.kind === 'gather';
    // Rakentaja ja kuorman viejä palaavat aiempaan työhönsä, mutta pelkkä liikekäsky ja seis lopettavat sen.
    if (!gathers && !steps.some((s) => s.site || s.kind === 'deliver' || s.kind === 'repair' || (s.area && s.kind === 'assist'))) u.gather = null;
    u.queue.splice(ahead, 0, ...steps);
    drop(u);
  } else {
    // Joutilas joukko on voinut jo aloittaa myöhemmin annetun käskyn, jonka viejä tuli perille ensin. Se jatkuu vasta tämän jälkeen.
    // Matkaa, jolle laiva on jo ottanut matkustajia, ei keskeytetä.
    const { rode } = u, late = steps.length > 0 && u.aboard !== 0 && rode !== undefined && rode.seq > order.seq;
    const shore = late ? ashoreSpot(w, u, steps[0]!.dest) : null;
    if (late && !shore) { u.missedOrders = [...(u.missedOrders ?? []), order.seq]; return; } // laiva on jo lähtenyt: käsky jää väliin, ja jono jatkuu
    if (late) u.queue.unshift(rode!);
    else if (steps.length > 0 && u.current && !u.current.once && u.current.seq > order.seq && u.aboard === 0 && !(u.current.riders && u.cargo.length > 0)) {
      const later = resumed(u);
      if (later) u.queue.unshift(later);
      if (later?.riders) u.ferry = null; // noutorantaan palattuaan lautta odottaa matkustajiaan alusta
      drop(u);
    }
    const i = u.queue.findIndex((s) => s.seq > order.seq && !s.once);
    u.queue.splice(i < 0 ? u.queue.length : i, 0, ...steps);
    if (shore) { if (w.byId.get(u.id) === u) stepAshore(w, u, shore); return; } // varjo (magic.ts) ei liiku: siitä luetaan vain, mitä aito käsky olisi tehnyt
    // Itse alkanut kuorman vienti väistyy myös (haulAfter): kuorma pysyy mukana. Keruu (ilman aluetta) ja seuranta eivät lopu itse, joten jonoon lisätty työ alkaa heti, samoin joutilaan ja esteelle pysähtyneen jono.
    if (steps.length === 0 || (u.current && (u.area !== null || (u.current.kind !== 'gather' && u.current.kind !== 'follow' && !u.current.auto)))) return;
    drop(u);
  }
  if (u.aboard !== 0) { // kyydissä käsky odottaa jonossa purkuun asti
    // Nousu siihen kuljetukseen, jonka kyydissä joukko jo on, on tehty. Muuten joukko nousisi takaisin heti purun jälkeen.
    while (u.queue.length > 0 && u.queue[0].kind === 'board' && u.queue[0].targetId === u.aboard) u.queue.shift();
    return;
  }
  if (!startQueued(w, u) && !knowsGround(w, u)) adoptChart(w, u, order.chart);
}

/** Vaihe, josta keskeytynyt työ jatkuu jonon edelle otetun käskyn jälkeen, tai null. Keruu jatkuu jonon jälkeen muutenkin (u.gather). */
function resumed(u: Unit): Step | null {
  const s = u.current;
  if (!s || u.stepDone || (s.gather && !s.area)) return null;
  if (s.kind === 'mine') { const tiles = s.tiles!.slice(u.misses); return tiles.length > 0 ? { ...s, tiles } : null; }
  const leg = !s.site && !s.area && u.active ? u.active.leg : 0; // kuljettuihin välipisteisiin ei palata
  return leg > 0 && leg < s.points.length ? { ...s, points: s.points.slice(leg) } : s;
}

/** Vaiheet ilman jonosta poistettua rakennusta. Monen paikan vaiheesta lähtee vain se paikka. */
export const withoutBuild = (steps: Step[], q: Unqueue): Step[] => steps.flatMap((s) => {
  const { site } = s;
  if (s.kind !== 'build' || site?.kind !== q.building) return [s];
  const tiles = s.tiles ?? [site], left = tiles.filter((t) => t.x !== q.x || t.y !== q.y), next = left[0];
  if (left.length === tiles.length) return [s];
  if (!next) return [];
  const at = centreOf({ x: next.x, y: next.y, size: BUILDINGS[site.kind].size });
  return [{ ...s, id: `${s.id}-${q.x},${q.y}`, site: { ...site, x: next.x, y: next.y }, tiles: left, points: [at], dest: at, slots: new Map([...s.slots.keys()].map((id) => [id, at])) }];
});

const hasBuild = (steps: readonly Step[], q: Unqueue): boolean =>
  steps.some((s) => s.kind === 'build' && s.site?.kind === q.building && (s.tiles ?? [s.site]).some((t) => t.x === q.x && t.y === q.y));

/** Poistaa jonosta rakennuksen, jota ei ole vielä aloitettu. Jos yksikkö on jo menossa sinne, se siirtyy seuraavaan työhön. */
function unqueueBuild(w: World, u: Unit, seq: number, q: Unqueue): void {
  const older = (s: Step): Step[] => (s.seq < seq ? withoutBuild([s], q) : [s]);
  // Rakennuskäsky voi olla vielä toisen viejän matkassa: silloin poisto muistetaan, kunnes se saapuu.
  if (w.players[u.owner].belief?.pending.some((p) => p.order.seq < seq && p.unitIds.includes(u.id) && hasBuild(p.order.steps, q))) u.unqueued = [...(u.unqueued ?? []), { ...q, seq }];
  u.queue = u.queue.flatMap(older);
  const s = u.current, b = u.build;
  if (!s || !b || s.kind !== 'build' || s.seq > seq || w.buildings.some((o) => o.owner === u.owner && o.kind === q.building && o.x === q.x && o.y === q.y)) return;
  const [left] = older(s);
  if (left === s) return;
  if (left) u.current = left;
  skipSite(w, u, q);
  if (u.stepDone) nextStep(w, u);
}

/** Lopettaa sen, mitä yksikkö on tekemässä. Jono ja jatkuva keruu jäävät. */
export function drop(u: Unit): void {
  resetFight(u);
  u.blocked = false; u.blockedAhead = null;
  u.pauseUntil = 0;
  u.rejected.clear();
  u.active = null; u.current = null; u.finished = null; u.stepDone = false;
  if (u.followWork) u.gather = null;
  u.followId = 0; u.followWork = false; u.followLast = null;
  u.area = null;
  u.build = null; u.castWait = 0; u.fleeUntil = 0; u.worked = 0; u.spot = null; u.misses = 0; u.restUntil = 0;
  u.post = vec(u);
}

/** Partioiko yksikkö: nykyinen vaihe tai jokin jonossa oleva on partiovaihe. */
export const isPatrolling = (u: Unit): boolean => !!u.current?.patrol || u.queue.some((s) => s.patrol);

/** Nykyinen vaihe on valmis tai ohitettu: seuraava, aiempi työ tai koti.
 *  Toistossa valmis vaihe palaa jonon perään, jolloin koko jono kiertää eikä kotiin palata välissä. Partiovaihe palaa aina. */
export function nextStep(w: World, u: Unit): void {
  const last = u.current;
  u.current = null;
  u.stepDone = false;
  if (last && (u.repeat || last.patrol) && canRepeat(w, last)) u.queue.push(cloneStep(last));
  if (startQueued(w, u, true)) return;
  if (last && haulAfter(w, u, last)) return;
  if (last) u.finished = { seq: last.seq, from: last.from };
  goHome(w, u);
}

/** Rakentamisen, korjaamisen ja purkamisen jälkeen kuorma viedään itse varastoon, jos aiempaa keruuta ei ole (se veisi kuorman muutenkin).
 *  Liikekäskyn jälkeen työläinen jää perille kuorma olalla, ja pelaaja palauttaa sen deliver-käskyllä. */
function haulAfter(w: World, u: Unit, last: Step): boolean {
  if (last.kind !== 'build' && last.kind !== 'assist' && last.kind !== 'repair' && last.kind !== 'dismantle') return false;
  if (!u.carrying || u.gather || u.followId !== 0 || u.thrall) return false;
  const b = reachableDrop(w, u) ?? (w.mapKind === 'archipelago' ? nearestDrop(w, u.owner, u, u.carrying) : null); // Saaristossa sukkula voi viedä sen
  if (!b) return false;
  const at = centreOf(b);
  return beginStep(w, u, { id: `${last.id}k`, seq: last.seq, kind: 'deliver', points: [at], dest: at, slots: new Map([[u.id, at]]), targetId: 0, chart: last.chart, from: last.from, auto: true });
}

/** Toistetaanko vaihe: rakentamista, purkamista ja oman kohteen tuhoamista ei toisteta, eikä kuolleeseen kohteeseen osoittavaa vaihetta. */
function canRepeat(w: World, s: Step): boolean {
  if (s.kind === 'build' || s.kind === 'dismantle' || s.kind === 'deliver' || s.kind === 'mine' || s.own || s.once || s.ferry !== undefined || s.riders || s.ferried) return false;
  if (s.targetId) {
    const t = w.byId.get(s.targetId);
    if (!t || t.dead) return false;
  }
  return true;
}

/** Vaiheen syvä kopio. Vaiheet voivat olla yhteisiä monelle yksikölle, joten alkuperäiseen ei kosketa. */
export function cloneStep(s: Step): Step {
  return {
    ...s,
    points: s.points.map(vec), dest: vec(s.dest), slots: new Map([...s.slots].map(([id, p]) => [id, vec(p)])),
    ...(s.gather ? { gather: { ...s.gather } } : {}),
    ...(s.site ? { site: { ...s.site } } : {}),
    ...(s.tiles ? { tiles: s.tiles.map(vec) } : {}),
    ...(s.area ? { area: { ...s.area, center: vec(s.area.center) } } : {}),
    from: vec(s.from),
  };
}

const PATROL_REPAIR_REACH = 6;          // näin lähellä reittiä oleva vaurioitunut oma rakennus korjataan
const PATROL_REPAIR_AGAIN = 20 * TPS;   // samaan rakennukseen palataan aikaisintaan näin pian
const PATROL_REPAIR_EVERY = 10;

/** Partioiva rakentaja korjaa reitin varrella vaurioituneet omat rakennukset (BAR). Korjaus tulee jonon kärkeen,
 *  ja partio jatkuu siitä vaiheesta, joka jäi kesken. true = korjaus alkoi. */
export function patrolRepair(w: World, u: Unit): boolean {
  const cur = u.current;
  if (!cur?.patrol || u.thrall || !canDo(u.kind, { kind: 'repair' }) || (w.tick + u.id) % PATROL_REPAIR_EVERY !== 0) return false;
  const p = w.players[u.owner];
  let best: (typeof w.buildings)[number] | undefined, bestD = PATROL_REPAIR_REACH;
  for (const b of w.buildings) {
    if (b.owner !== u.owner || !isDamaged(b) || !canRepair(p, b.kind, devRule(w, 'free', u.owner)) || (u.rejected.get(-b.id) ?? 0) > w.tick || beingDismantled(w, b)) continue;
    const d = rectDist(u, b);
    if (d <= bestD) { best = b; bestD = d; }
  }
  if (!best) return false;
  u.rejected.set(-best.id, w.tick + PATROL_REPAIR_AGAIN); // negatiivinen avain: rakennus, ei yksikkö
  const at = centreOf(best);
  const fix: Step = {
    id: `${cur.id}r`, seq: cur.seq, kind: 'repair', points: [at], dest: at, slots: new Map([[u.id, at]]), targetId: 0,
    site: { id: best.id, kind: best.kind, x: best.x, y: best.y }, chart: cur.chart, from: cur.from,
  };
  u.queue.unshift(fix, cur);
  u.current = null; u.active = null; u.build = null; u.spot = null;
  halt(u);
  return startQueued(w, u);
}

/** Aloittaa jonon ensimmäisen vaiheen, jonka voi aloittaa. waited = vaihe odotti jonossa: jos toinen työläinen ehti rakentaa sen paikalle, se raukeaa hiljaa. */
function startQueued(w: World, u: Unit, waited = false): boolean {
  while (u.queue.length > 0) {
    const step = u.queue.shift()!;
    const gone = waited && step.kind === 'build' && !step.tiles && siteGone(w, u.owner, step.site!);
    if (!gone && beginStep(w, u, step)) return true;
    u.finished = { seq: step.seq, from: step.from };
  }
  return false;
}

/** Käskyn kartta korvaa sen, mitä yksikkö luuli, ja ympärille katsotaan heti. */
function adoptChart(w: World, u: Unit, chart: Uint8Array): void {
  if (!knowsGround(w, u)) { u.nav.set(chart); stampBuildings(w, u); }
  u.claimed = chart;
  u.navTile = -1;
  lookAround(w, u);
}

/** false = vaihetta ei voi tehdä tai se ei vaadi mitään, joten jatketaan heti seuraavaan. */
function beginStep(w: World, u: Unit, step: Step): boolean {
  u.mined = step.mined ?? null;
  if (step.area) {
    if (u.claimed !== step.chart) adoptChart(w, u, step.chart);
    return beginAreaStep(w, u, step);
  }
  if (step.own && (step.targetId === u.id || !canAttack(u.kind))) return false; // kohde ei hyökkää itseensä, eivätkä aseettomat kulje mukana
  if (step.gather && u.queue.length > 0) { u.gather = { ...step.gather }; return false; } // työ, johon palataan jonon jälkeen
  if (step.kind === 'assist' && !w.buildings.some((b) => b.id === step.site!.id && !b.done)) return false;
  if (step.kind === 'dismantle' && !w.buildings.some((b) => b.id === step.site!.id && canDismantle(w, u.owner, b))) return false;
  if (step.kind === 'repair') {
    if (step.site) {
      if (!w.buildings.some((b) => b.id === step.site!.id && isDamaged(b))) return false;
    } else if (step.targetId) {
      const t = w.byId.get(step.targetId);
      if (!t || t.team !== u.team || !isMachineDamaged(w, t)) return false;
      if (u.claimed !== step.chart) adoptChart(w, u, step.chart);
      halt(u);
      u.current = step;
      u.build = { id: 0, kind: 'main', x: 0, y: 0, since: 0, tiles: null, dodged: false, repair: true, unitId: t.id };
      u.active = null;
      u.spot = null;
      u.misses = 0;
      u.worked = 0;
      return true;
    } else {
      return false;
    }
  }
  if (step.kind === 'follow') {
    if (!step.targetId || step.targetId === u.id) return false;
    const target = w.byId.get(step.targetId);
    // Kaatunutta, josta omistaja ei ole kuullut, lähdetään yhä etsimään: jääminen kertoisi sen kohtalon (follow.ts).
    if (!target || target.dead || target.team !== u.team ? !step.points[0] || !unaware(w, u, step.targetId, step.points[0]) : !breakFollowCycle(w, u, target)) return false;
    if (u.claimed !== step.chart) adoptChart(w, u, step.chart);
    u.current = step;
    u.followId = step.targetId;
    u.followWork = false;
    u.followLast = step.points[0] ? vec(step.points[0]) : vec(target!);
    u.gather = null;
    u.active = null;
    return true;
  }
  if (step.kind === 'board') {
    const carrier = w.byId.get(step.targetId);
    if (!carrier || !canCarry(carrier, u)) return false;
    if (u.claimed !== step.chart) adoptChart(w, u, step.chart);
    halt(u);
    u.current = step;
    u.gather = null;
    u.active = null;
    return true;
  }
  if (step.kind === 'deliver') {
    if (!canHaul(w, u)) return false;
    if (u.claimed !== step.chart) adoptChart(w, u, step.chart);
    halt(u);
    u.current = step;
    u.active = null;
    u.spot = null; u.misses = 0; u.restUntil = 0;
    return true;
  }
  if (step.kind === 'promote') {
    if (u.kind !== 'apprentice' || u.promotion || !sanctumOf(w, u.owner, step.targetId)) return false; // toinen käsky ei veloita jo ylennettyä
    if (u.claimed !== step.chart) adoptChart(w, u, step.chart);
    halt(u);
    u.current = step;
    u.active = null;
    return true;
  }
  if (u.claimed !== step.chart) adoptChart(w, u, step.chart);
  u.current = step;
  if (step.kind === 'mine') {
    u.misses = 0;
    if (sailToSpot(w, u, step)) return true;
    u.current = null;
    return false;
  }

  const center = step.points[step.points.length - 1];
  const points = step.points.slice(0, -1).map(vec);
  const work = step.gather || step.site;
  const slot = step.slots.get(u.id) ?? center;
  if (work) {
    if (step.tiles && !(u.build = beginBuild(w, u, step.site!, step.tiles))) { u.current = null; return false; } // koko muuri on jo valmis
    const spot = startWork(w, u, step);
    if (spot === 'skip') { u.current = null; return false; }
    if (!spot) {
      if (step.gather) u.current = null;
      return true;
    }
    points.push(vec(spot));
  } else points.push(vec(slot));
  const areaCenter = step.line ? slot : center;
  const ground = step.kind === 'attack' && step.ground === true && canAttackGround(u.kind);
  const tile = tileOf(areaCenter, w.mapSize);
  const groundTree = ground && fellsTrees(u.kind) && (step.chart[tile] === T.FOREST || w.ground[u.team][tile] === T.FOREST);
  const targetId = fakeTreeUnit(w, step.targetId);
  const march = !work && (step.kind === 'move' || step.kind === 'attack') && step.slots.size >= 2;
  // Laivasto kulkee lippulaivan vauhtia sen ympärillä. Samalla käskyllä lähteneet maajoukot ja lentävät eivät odota laivoja.
  const fleet = march && isShip(u.kind) && ledByFlagship(w, step);
  u.active = {
    seq: step.seq, kind: step.kind === 'attack' && canAttack(u.kind) ? 'attack' : 'move',
    points, leg: 0, center: vec(areaCenter), dest: vec(work ? points[points.length - 1] : step.dest),
    home: false, from: step.from, onsite: false, arrivedAt: 0, targetId, ...(targetId !== step.targetId ? { fakeTree: true as const } : {}),
    ...(step.own ? { own: true } : {}),
    ...(ground ? { ground: true } : {}), ...(groundTree ? { groundTree: true } : {}),
    ...(fleet ? { march: `${step.id}/laivasto`, fleet: true as const } : march ? { march: step.id, startRem: remainingDist(u, points, 0) } : {}),
    ...(step.patrol && step.kind === 'move' ? { patrol: true } : {}),
  };
  // M.O.L.E lähtee hyökkäykseen maan alle, ellei käsketty muuta tai kohde ole jo vieressä.
  // Laivaa se lyö vain pinnalta.
  const prey = targetId ? w.byId.get(targetId) : undefined;
  if (u.kind === 'mole' && step.kind === 'attack' && !step.surface && !u.burrowed && !(prey && layerOf(prey) === 'sea') && (points.length > 1 || dist(u, areaCenter) > ATTACK_AREA_RADIUS)) {
    u.wantBurrow = true; u.autoDig = true;
  }
  return true;
}

/** Onko käskyn saaneissa lippulaiva, joka on yhä elossa. */
function ledByFlagship(w: World, step: Step): boolean {
  for (const id of step.slots.keys()) { const o = w.byId.get(id); if (o && o.kind === 'flagship' && !o.dead) return true; }
  return false;
}

/** Merkitsee työn ja palauttaa paikan, johon ensin kävellään. null = työ alkaa suoraan. 'skip' = kaivos täynnä tai tyhjä. */
function startWork(w: World, u: Unit, step: Step): Vec | null | 'skip' {
  if (step.site) {
    u.build ??= beginBuild(w, u, step.site, undefined);
    if (step.kind === 'repair') u.build!.repair = true;
    if (step.kind === 'dismantle') u.build!.dismantle = true;
    return (u.spot = buildSpot(w, u));
  }
  const g = step.gather!;
  if (g.kind === 'gold') {
    const check = canAssignMine(w, u, g.tile);
    if (check !== 'ok') {
      w.news.push({ kind: check === 'full' ? 'mineFull' : 'mineDepleted', owner: u.owner, what: null, at: centreOf(tileRect(g.tile, mineByTile(w, g.tile)?.size ?? 2, w.mapSize)), unitId: u.id });
      return 'skip';
    }
  }
  u.gather = { ...g };
  if (u.gather.kind === 'wood') u.gather.tile = chooseTree(w, u, u.gather.tile) ?? u.gather.tile;
  if (u.carrying && nearestDrop(w, u.owner, u, u.carrying)) return null; // ensin kuorma perille
  return (u.spot = gatherSpot(w, u));
}

function resetFight(u: Unit): void {
  u.target = 0; u.siege = 0; u.shoreTarget = 0; u.engageFrom = null;
  u.goal = null; u.path = []; u.aim = null;
}
