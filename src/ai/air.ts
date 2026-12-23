// Ilmasota (SAARISTO_JA_ILMASOTA.md, luvut 7 ja 8): rocket towerit, Air complex, hävittäjät, pommittajien iskut,
// maihinlasku ilmakuljetuksella (vaikea) ja kuninkaan pako ilmateitse.
//
// Kaikki päätökset perustuvat siihen, mitä tekoäly on itse nähnyt tai saanut piirroksista (m.foes, m.foeBuildings,
// m.foeFliers), joten väärennetty kartta tai valejoukko voi pelotella sitä tai houkutella sen torniin.
//
// Rajapinta muille osille (myös tulevalle merisodalle, naval.ts):
// - foeAir(m): mitä vihollisen ilmavoimista tiedetään.
// - airComplexWanted(m, army), towerToRocket(m), airProduct(m): talous ja koulutus kysyvät näiltä.
// - aaRisk(m, p), flightPath(m, from, to): ilmatorjunnan vaara paikassa ja reitti sen ohi.
// - hold(m, ids) / release(m, ids): erikoistehtävän joukot pois sodan ja puolustuksen käskyistä (m.held) ja takaisin.
// - boardOrder(m, ids, carrier, then) ja unloadOrder(m, carrier, path, after): kuljetuskäskyt, jotka sopivat myös kuljetuslaivalle.
// - runAir(m, a, war) joka taisteluajatuksella ja fleeByAir(m, a, threat) ennen puolustusta. kingAway(a): kuningas on paossa.
import { BUILDINGS, cargoSize, isMachine, isMain, missingResearch, TRANSPORT_SLOTS } from '../sim/data';
import { T, type BuildingKind, type BuildingView, type OwnView, type QueueStep, type TrainableKind, type Vec } from '../sim/types';
import type { Threat } from './defence';
import { MINUTE, SECOND, centreOf, clampPoint, distanceTo, gap, least, middle, openNear, pointOf, sum, tileAt, toward } from './geo';
import { fieldFrom, foeKing, foeSite, foePower, foesNear, isGone, minute, order, ownCount, powerOf, ready, towersNear, unitCount, type Foe, type Mind } from './mind';
import { AA_TOWER, airValueOf, flies, foodOf, isRaider, towerValue, valueOf } from './stats';
import { forceOf, homeTroops, rally, type War } from './war';

interface Raid { ids: number[]; escorts: number[]; at: number; target: Vec }
interface Landing { phase: 'board' | 'fly'; carrier: number; troops: number[]; escorts: number[]; target: Vec; drop: Vec; at: number; due: number }
interface Flight { phase: 'board' | 'fly' | 'landed'; carrier: number; escorts: number[]; dest: Vec; at: number }
export interface Air {
  raid: Raid | null; landing: Landing | null; flight: Flight | null;
  raidRest: number; landingRest: number; fightersAt: number; repairAt: number;
  escortedLaunch: number;  // hyökkäys, jonka mukaan hävittäjät on jo lähetetty saattajiksi
  raids: number; landings: number; flights: number; // tilastoja testeille ja mittauksille
}
export const createAir = (): Air => ({
  raid: null, landing: null, flight: null, raidRest: 0, landingRest: 0, fightersAt: -1e9, repairAt: -1e9, escortedLaunch: 0, raids: 0, landings: 0, flights: 0,
});

// ---- Mitä vihollisen ilmavoimista tiedetään ----

/** strikers = maahan ampuvat lentävät (pommittaja, lentävä vaunu), carriers = ilmakuljetukset, complex = Air complex on nähty. */
export interface FoeAir { strikers: number; fighters: number; carriers: number; complex: boolean; lastAt: number }
export function foeAir(m: Mind): FoeAir {
  let strikers = 0, fighters = 0, carriers = 0, lastAt = -1;
  for (const f of m.foeFliers.values()) {
    if (f.kind === 'fighter') fighters++; else if (f.kind === 'airTransport') carriers++; else strikers++;
    lastAt = Math.max(lastAt, f.tick);
  }
  return { strikers, fighters, carriers, complex: m.foeAirComplexAt >= 0, lastAt };
}
const anyAir = (a: FoeAir): boolean => a.strikers + a.fighters + a.carriers > 0;
/** Vihollisen hävittäjät, jotka on nähty paikan lähellä äskettäin. */
const foeFighters = (m: Mind, at: Vec, r: number, age: number): Foe[] => [...m.foes.values()].filter((f) => f.kind === 'fighter' && m.tick - f.tick <= age && gap(f, at) <= r);

// ---- Ilmatorjunta ----

/** Montako rocket toweria tarvitaan nähtyjen lentävien perusteella. Vaikea tekee yhden varmuuden vuoksi loppupelissä. */
export function rocketGoal(m: Mind): number {
  const a = foeAir(m);
  let goal = a.strikers > 0 || a.complex ? 1 + (a.strikers >= 3 ? 1 : 0) + (a.strikers >= 6 ? 1 : 0) : anyAir(a) ? 1 : 0;
  if (minute(m) >= m.skill.rocketWatch) goal = Math.max(goal, 1);
  return Math.min(goal, m.skill.rockets);
}

/** Archer tower, joka päivitetään rocket toweriksi nyt, tai null. Lähimpänä kotia oleva suojaa päärakennusta pommittajilta;
 *  talous rakentaa tilalle uuden archer towerin maajoukkoja vastaan. */
export function towerToRocket(m: Mind): BuildingView | null {
  if (ready(m, 'fortress').length === 0) return null;
  const rockets = ownCount(m, 'rocketTower') + m.v.buildings.filter((b) => b.queue.some((q) => q.kind === 'rocketTower')).length;
  if (rockets >= rocketGoal(m)) return null;
  return least(ready(m, 'archerTower').filter((b) => b.queue.length === 0), (b) => gap(centreOf(b), m.home)) ?? null;
}

interface Battery { at: Vec; range: number; risk: number }
/** Tunnetut ilmaan ampuvat tornit. Lasketaan kerran ajatusta kohti: lista on lyhyt, ja reitit käyvät sen läpi monesti. */
const batteries = new WeakMap<Mind, { tick: number; list: Battery[] }>();
export const forgetAir = (m: Mind): void => { batteries.delete(m); };
function aaTowers(m: Mind): Battery[] {
  const old = batteries.get(m);
  if (old && old.tick === m.tick) return old.list;
  const list: Battery[] = [];
  for (const b of m.foeBuildings.values()) { const t = AA_TOWER[b.kind]; if (t && b.ready) list.push({ at: centreOf(b), range: t.range, risk: t.risk }); }
  batteries.set(m, { tick: m.tick, list });
  return list;
}

/** Ilmatorjunnan vaara paikassa: tornit kantamallaan ja äskettäin nähdyt ilmaan ampuvat joukot. 0 = turvallinen. */
export function aaRisk(m: Mind, p: Vec): number {
  let r = 0;
  for (const t of aaTowers(m)) if (gap(t.at, p) < t.range + 2) r += t.risk;
  for (const f of m.foes.values()) {
    if (m.tick - f.tick > 2 * MINUTE) continue;
    const d = gap(f, p);
    if (f.kind === 'fighter' && d < 16) r += 1;
    else if (f.kind === 'archer' && d < 8) r += 0.25;
    else if (f.kind === 'centaur' && d < 8) r += 0.25;
    else if ((f.kind === 'sorcerer' || f.kind === 'weatherMage' || f.kind === 'necromancer' || f.kind === 'skeletonArcher') && d < 7) r += 0.1;
  }
  return r;
}

/** Tornien vaara suoralla lentomatkalla (ilman määränpään ympäristöä). */
function pathRisk(m: Mind, from: Vec, to: Vec): number {
  const towers = aaTowers(m);
  if (towers.length === 0) return 0;
  const n = Math.floor(gap(from, to) / 3);
  let r = 0;
  for (let i = 1; i < n - 2; i++) {
    const p = toward(from, to, i * 3);
    for (const t of towers) if (gap(t.at, p) < t.range + 1) r += t.risk * 0.3;
  }
  return r;
}

/** Lentoreitti: suoraan, tai tornien ohi yhden sivupisteen kautta. Viimeinen piste on määränpää. */
export function flightPath(m: Mind, from: Vec, to: Vec): Vec[] {
  const direct = pathRisk(m, from, to);
  if (direct < 0.5) return [to];
  const mid = middle([from, to]), d = gap(from, to) || 1, nx = -(to.y - from.y) / d, ny = (to.x - from.x) / d;
  let best: Vec[] = [to], risk = direct;
  for (const off of [14, 24, -14, -24]) {
    const wp = clampPoint({ x: mid.x + nx * off, y: mid.y + ny * off }, m.mapSize, 3);
    const r = pathRisk(m, from, wp) + pathRisk(m, wp, to) + 0.1;
    if (r < risk) { best = [wp, to]; risk = r; }
  }
  return best;
}

// ---- Rakentaminen ja koulutus ----

/** Rakennetaanko Air complex: tavallinen ja vaikea, kun talous kestää tai kun vihollisen lentäviä on nähty. */
export function airComplexWanted(m: Mind, army: number): boolean {
  const { skill } = m, t = minute(m);
  if (!skill.airForce || ready(m, 'fortress').length === 0 || ready(m, 'blacksmith').length === 0 || ready(m, 'lumberMill').length === 0) return false;
  if (anyAir(foeAir(m)) && t > 8 && army >= 10) return true; // hävittäjiä nähtyjä lentäviä vastaan
  // Muuten vasta, kun talous kestää: kultaa tulee ja varoja on, ettei maa-armeija jää ilman.
  const { gold, wood } = m.v.resources, diggers = m.workers.filter((u) => u.job === 'gold').length;
  return t >= skill.airFrom && army >= 16 && diggers >= 5 && gold >= 350 && wood >= 250;
}

/** Mitä Air complex kouluttaa seuraavaksi (lentävät vaunut hoitaa machineFor). urgent = säästetään, jos varat eivät riitä. */
export function airProduct(m: Mind): { kind: TrainableKind; urgent: boolean } | null {
  const { skill } = m, t = minute(m), a = foeAir(m);
  if (!skill.airForce) return null;
  const fighters = unitCount(m, 'fighter'), bombers = unitCount(m, 'bomber'), carriers = unitCount(m, 'airTransport');
  // Hävittäjiä vain, kun vihollisen lentäviä on nähty viime aikoina: maajoukkoihin ne eivät osu.
  const recent = a.lastAt >= 0 && m.tick - a.lastAt < 5 * MINUTE;
  const fighterGoal = recent ? Math.min(skill.fighters, Math.max(1, Math.ceil((a.strikers + a.fighters * 0.7 + a.carriers * 0.5) * 0.8))) : 0;
  if (fighters < fighterGoal) return { kind: 'fighter', urgent: a.strikers > 0 };
  // Vaikea tarvitsee kuljetuksen maihinlaskuihin, tavallinen vain kuninkaan pakoon loppupelissä.
  // Kuljetus vasta ensimmäisen pommittajan jälkeen ja kun kultaa riittää: maihinlasku ei saa näännyttää taloutta.
  const carrierGoal = skill.landings ? (t >= 14 ? 1 : 0) + (t >= 24 ? 1 : 0) : skill.kingFlight !== 'never' && t >= 18 ? 1 : 0;
  if (carriers < carrierGoal && bombers >= (skill.landings ? 1 : 2) && m.v.resources.gold >= 250) return { kind: 'airTransport', urgent: false };
  if (bomberDue(m) && missingResearch(m.v.research, 'bomber') === null) return { kind: 'bomber', urgent: false };
  return null;
}
/** Tarvitaanko pommittajia lisää: yksi heti, loput loppupelissä. */
export function bomberDue(m: Mind): boolean {
  const late = Math.max(0, Math.min(1, (minute(m) - 14) / 14));
  return m.skill.airForce && unitCount(m, 'bomber') < Math.round(1 + late * (m.skill.bombers - 1));
}

// ---- Erikoistehtävät ----

export function hold(m: Mind, ids: readonly number[]): void { for (const id of ids) m.held.add(id); }
export function release(m: Mind, ids: readonly number[]): void { for (const id of ids) m.held.delete(id); }

/** Joukot nousevat kuljetukseen. then = mitä ne tekevät, kun ne on laskettu maahan. */
export function boardOrder(m: Mind, ids: readonly number[], carrier: number, then: QueueStep[] = []): void {
  if (ids.length === 0) return;
  m.game.command({ unitIds: [...ids], kind: 'board', targetId: carrier, points: [], then, returnHome: true });
}
/** Kuljetus lentää reittiä pitkin, laskee kyydissä olevat maahan reitin päässä ja jatkaa sitten after-pisteeseen. */
export function unloadOrder(m: Mind, carrier: number, path: Vec[], after: Vec | null): void {
  const drop = path[path.length - 1], via = path.slice(0, -1);
  const steps: QueueStep[] = [{ kind: 'unload', points: [drop] }];
  if (after) steps.push({ kind: 'move', points: [after] });
  if (via.length > 0) m.game.command({ unitIds: [carrier], kind: 'move', points: via, then: steps });
  else m.game.command({ unitIds: [carrier], kind: 'unload', points: [drop], then: steps.slice(1) });
}
const follow = (m: Mind, ids: readonly number[], leader: number): void => {
  if (ids.length > 0) m.game.command({ unitIds: [...ids], kind: 'follow', targetId: leader, points: [] });
};

const ownById = (m: Mind, id: number): OwnView | undefined => m.v.own.find((u) => u.id === id && !u.thrall && !isGone(m, u));
const busyIds = (a: Air): Set<number> => new Set([
  ...(a.raid ? [...a.raid.ids, ...a.raid.escorts] : []),
  ...(a.landing ? [a.landing.carrier, ...a.landing.troops, ...a.landing.escorts] : []),
  ...(a.flight ? [a.flight.carrier, ...a.flight.escorts] : []),
]);
/** Kuningas on paennut ilmateitse eikä palaa kotiin ennen kuin siellä on rauhallista. */
export const kingAway = (a: Air): boolean => a.flight !== null && a.flight.phase === 'landed';

// ---- Joka taisteluajatuksella ----

export function runAir(m: Mind, a: Air, war: War): void {
  for (const id of m.held) if (!ownById(m, id)) m.held.delete(id);
  if (!m.skill.airForce) return;
  runLanding(m, a, war);
  runRaid(m, a, war);
  runFighters(m, a, war);
  repairFliers(m, a);
}

/** Hävittäjät ajavat lentävät pois kodin ja armeijan yltä, saattavat armeijaa, kun vihollisella on lentäviä, ja vartioivat muuten kotia. */
function runFighters(m: Mind, a: Air, war: War): void {
  if (m.tick - a.fightersAt < 2 * SECOND) return;
  const busy = busyIds(a), fighters = m.v.own.filter((u) => u.kind === 'fighter' && u.live && !u.thrall && !busy.has(u.id) && !u.aboard);
  if (fighters.length === 0) return;
  a.fightersAt = m.tick;
  const army = forceOf(m, war).filter((u) => u.live), armyAt = army.length > 0 ? middle(army) : null;
  const worth = (f: Foe): number => (f.kind === 'airTransport' ? 12 : f.kind === 'bomber' || f.kind === 'flyingWagon' || f.kind === 'griffinRider' ? 8 : 0);
  const targets = [...m.foes.values()].filter((f) => isRaider(f.kind) && m.tick - f.tick <= 3 * SECOND
    && (gap(f, m.home) < 26 || (armyAt !== null && gap(f, armyAt) < 16) || fighters.some((u) => gap(u, f) < 10)));
  const fit = fighters.filter((u) => u.hp > u.maxHp * 0.3);
  const target = least(targets, (f) => gap(f, middle(fit.length > 0 ? fit : fighters)) - worth(f));
  if (target && fit.length > 0) {
    order(m, fit.filter((u) => u.state !== 'fighting'), 'attack', [{ x: target.x, y: target.y }], { targetId: target.id, returnHome: true });
    return;
  }
  const spot = { x: m.home.x + m.front.x * 3, y: m.home.y + m.front.y * 3 };
  order(m, fighters.filter((u) => u.hp <= u.maxHp * 0.3 && gap(u, m.home) > 6), 'move', [m.home]);
  // Saattajiksi hyökkäyksen mukana, kun vihollisen lentäviä on nähty: minikomentajan kehässä ne myös tottelevat.
  const mini = m.minis.find((u) => u.live && armyAt !== null && gap(u, armyAt) < 14);
  const a2 = foeAir(m);
  if ((war.phase === 'march' || war.phase === 'siege') && mini && war.launches !== a.escortedLaunch && a2.lastAt >= 0 && m.tick - a2.lastAt < 4 * MINUTE) {
    a.escortedLaunch = war.launches;
    follow(m, fit.filter((u) => gap(u, m.home) < 30).slice(0, Math.max(1, Math.ceil(fit.length / 2))).map((u) => u.id), mini.id);
    return;
  }
  order(m, fit.filter((u) => u.state === 'idle' && u.followId === null && gap(u, spot) > 8), 'move', [spot]);
}

// ---- Pommittajien iskut ----

const RAID_WORTH: Partial<Record<BuildingKind, number>> = {
  farm: 5, lumberMill: 6, blacksmith: 4, stable: 4, knowledgeTower: 5, airComplex: 7, manaFountain: 5, workshop: 4, barracks: 4, main: 3, fortress: 2, futuristicTech: 6, scoutTower: 1,
  shipyard: 6, // Saaristo: telakka meren takana (Mantereella telakoita ei ole)
};

/** Paras iskun kohde: arvokas ja heikosti suojattu rakennus, mieluiten työläisten keskellä. */
export function raidTarget(m: Mind, bombers: number): { at: Vec; id: number } | null {
  const tolerance = bombers * m.skill.raidRisk;
  let best: { at: Vec; id: number } | null = null, score = -Infinity;
  for (const b of m.foeBuildings.values()) {
    const worth = RAID_WORTH[b.kind];
    if (!worth) continue;
    const c = centreOf(b), risk = aaRisk(m, c) + pathRisk(m, m.home, c);
    if (risk > tolerance) continue;
    let workers = 0;
    for (const f of m.foes.values()) if (f.kind === 'worker' && m.tick - f.tick < 2 * MINUTE && gap(f, c) < 7) workers++;
    const s = worth + Math.min(6, workers) * 1.2 - risk * 2 - gap(m.home, c) * 0.03 - b.hp / 500;
    if (s > score) { best = { at: c, id: b.id }; score = s; }
  }
  return best;
}

function runRaid(m: Mind, a: Air, war: War): void {
  const scale = Math.max(1, m.mapSize / 96);
  if (a.raid) {
    const r = a.raid, units = r.ids.map((id) => ownById(m, id)).filter((u): u is OwnView => u !== undefined);
    const home = units.every((u) => u.live && gap(u, m.home) < 20);
    if ((home && m.tick - r.at > 20 * SECOND) || units.length === 0 || m.tick - r.at > 200 * SECOND * scale) {
      release(m, [...r.ids, ...r.escorts]);
      a.raid = null;
      a.raidRest = m.tick + (m.skill.landings ? 60 : 100) * SECOND;
    }
    return;
  }
  if (m.tick < a.raidRest || war.phase !== 'home' || m.tick - m.alarm < 15 * SECOND || m.beaten) return;
  const bombers = m.soldiers.filter((u) => u.kind === 'bomber' && u.live && u.hp > u.maxHp * 0.7 && gap(u, m.home) < 25);
  if (bombers.length < 2) return;
  const target = raidTarget(m, bombers.length);
  if (!target) { a.raidRest = m.tick + 3 * SECOND; return; } // kohdetta etsitään uudestaan hetken päästä
  const escorts = foeAir(m).fighters > 0
    ? m.v.own.filter((u) => u.kind === 'fighter' && u.live && u.hp > u.maxHp * 0.6 && gap(u, m.home) < 25 && !busyIds(a).has(u.id)).slice(0, m.skill.landings ? 3 : 1)
    : [];
  const path = flightPath(m, middle(bombers), target.at);
  order(m, bombers, 'attack', path, { targetId: target.id, returnHome: true });
  follow(m, escorts.map((u) => u.id), bombers[0].id);
  a.raid = { ids: bombers.map((u) => u.id), escorts: escorts.map((u) => u.id), at: m.tick, target: target.at };
  hold(m, [...a.raid.ids, ...a.raid.escorts]);
  a.raids++;
}

// ---- Maihinlasku (vaikea) ----

const BOARDERS: readonly string[] = ['cavalry', 'swordsman', 'giant', 'centaur', 'archer', 'shieldBearer', 'spearman', 'mole'];

/** Maihinlaskun paikka: kohde (kuningas, päärakennus työläisineen tai muu rakennus) ja sen takana oleva laskeutumispaikka. */
export function landingSpot(m: Mind, power: number, from: Vec): { target: Vec; drop: Vec; score: number } | null {
  const reach = fieldFrom(m, 'home', m.home), base = foeSite(m);
  const options: { target: Vec; worth: number }[] = [];
  const king = foeKing(m);
  if (king && m.tick - king.tick < 90 * SECOND) options.push({ target: { x: king.x, y: king.y }, worth: 30 });
  for (const b of m.foeBuildings.values()) {
    if (!b.ready || b.kind === 'wall' || b.kind === 'gate' || !BUILDINGS[b.kind]) continue;
    const c = centreOf(b);
    let workers = 0;
    for (const f of m.foes.values()) if (f.kind === 'worker' && m.tick - f.tick < 2 * MINUTE && gap(f, c) < 9) workers++;
    const worth = (isMain(b.kind) ? 12 : b.kind === 'farm' || b.kind === 'lumberMill' ? 6 : 3) + Math.min(8, workers) * 2;
    if (worth >= 6) options.push({ target: c, worth });
  }
  let best: { target: Vec; drop: Vec; score: number } | null = null;
  for (const o of options) {
    const drop = landingPoint(m, o.target, base);
    if (!drop) continue;
    const castle = [...m.foeBuildings.values()].some((b) => b.kind === 'castle' && gap(centreOf(b), drop) < 10);
    const defence = foePower(m, foesNear(m, drop, 12, 2 * MINUTE)) + sum(towersNear(m, drop, 9), (b) => towerValue(b.kind)) + (castle ? 100 : 0);
    if (power < defence * 1.4) continue;
    const path = flightPath(m, from, drop);
    let risk = aaRisk(m, drop), at = from;
    for (const p of path) { risk += pathRisk(m, at, p); at = p; }
    if (risk > 2.5) continue;
    // Joen, vuorten tai muurien takana oleva kohde on maitse kaukana: ilmateitse se on lähellä.
    const ground = distanceTo(reach, o.target), detour = ground === Infinity || ground > gap(m.home, o.target) * 1.5 ? 6 : 0;
    const score = o.worth + detour - defence / 30 - risk * 3;
    if (!best || score > best.score) best = { target: o.target, drop, score };
  }
  return best;
}

/** Kuljettava paikka kohteen takana (vihollisen tukikohdan puolelta katsottuna), muttei aivan tornien alla. */
function landingPoint(m: Mind, target: Vec, base: Vec | null): Vec | null {
  const away = base && gap(target, base) > 3 ? toward(target, base, -5) : toward(target, m.home, -5);
  const tries = [away, toward(target, m.home, 5), { x: target.x + 5, y: target.y }, { x: target.x - 5, y: target.y }, { x: target.x, y: target.y + 5 }, { x: target.x, y: target.y - 5 }];
  for (const p of tries) {
    const q = clampPoint(p, m.mapSize, 3), t = m.land[tileAt(q, m.mapSize)];
    if (t === T.GRASS) return q;
  }
  return null;
}

function runLanding(m: Mind, a: Air, war: War): void {
  if (!m.skill.landings) return;
  if (a.landing) { stepLanding(m, a); return; }
  if (m.tick < a.landingRest || minute(m) < 12 || m.tick - m.alarm < 20 * SECOND || war.phase === 'back' || m.beaten || a.flight) return;
  const busy = busyIds(a);
  const carrier = m.v.own.find((u) => u.kind === 'airTransport' && u.live && !u.thrall && !busy.has(u.id) && !(u.cargo?.length) && u.hp > u.maxHp * 0.8 && gap(u, m.home) < 15);
  if (!carrier) return;
  const home = homeTroops(m, war).filter((u) => u.hp > u.maxHp * 0.7 && gap(u, m.home) < 22 && BOARDERS.includes(u.kind));
  const troops: OwnView[] = [];
  let slots = 0;
  for (const k of BOARDERS) for (const u of home) {
    if (u.kind !== k || slots + cargoSize(u.kind) > (TRANSPORT_SLOTS.airTransport ?? 10)) continue;
    troops.push(u); slots += cargoSize(u.kind);
  }
  if (slots < 7) return;
  // Kotiin jää puolustus.
  const left = sum(homeTroops(m, war).filter((u) => !troops.includes(u)), (u) => foodOf(u.kind));
  if (left < 10) return;
  const spot = landingSpot(m, powerOf(m, troops), carrier);
  if (!spot || spot.score < 6) { a.landingRest = m.tick + 4 * SECOND; return; }
  boardOrder(m, troops.map((u) => u.id), carrier.id, [{ kind: 'attack', points: [spot.target] }]);
  a.landing = { phase: 'board', carrier: carrier.id, troops: troops.map((u) => u.id), escorts: [], target: spot.target, drop: spot.drop, at: m.tick, due: 0 };
  hold(m, [carrier.id, ...a.landing.troops]);
}

function stepLanding(m: Mind, a: Air): void {
  const l = a.landing!, c = ownById(m, l.carrier);
  const end = (rest: number): void => { release(m, [l.carrier, ...l.troops, ...l.escorts]); a.landing = null; a.landingRest = m.tick + rest * SECOND; };
  if (!c) { end(240); return; } // kuljetus menetettiin, ja kyydissä olleet sen mukana
  if (l.phase === 'board') {
    const aboard = l.troops.filter((id) => ownById(m, id)?.aboard === l.carrier), waited = m.tick - l.at;
    const ready = aboard.length === l.troops.length || (waited > 25 * SECOND && aboard.length >= l.troops.length * 0.6);
    if (!ready) {
      if (waited > 45 * SECOND) {
        order(m, l.troops.map((id) => ({ id })), 'move', [rally(m)]);
        if (aboard.length > 0) unloadOrder(m, l.carrier, [rally(m)], null); // ei kuljetuksen omaan paikkaan: se voi olla umpinainen tasku
        end(90);
      }
      return;
    }
    const left = l.troops.filter((id) => !aboard.includes(id));
    order(m, left.map((id) => ({ id })), 'move', [rally(m)]); // ne eivät ehtineet: nousu perutaan
    release(m, left);
    l.troops = aboard;
    const path = flightPath(m, c, l.drop);
    unloadOrder(m, l.carrier, path, { x: m.home.x - m.front.x * 3, y: m.home.y - m.front.y * 3 });
    const busy = busyIds(a);
    l.escorts = m.v.own.filter((u) => u.kind === 'fighter' && u.live && u.hp > u.maxHp * 0.6 && gap(u, m.home) < 25 && !busy.has(u.id)).slice(0, 2).map((u) => u.id);
    follow(m, l.escorts, l.carrier);
    hold(m, l.escorts);
    let length = 0, at: Vec = c;
    for (const p of path) { length += gap(at, p); at = p; }
    l.phase = 'fly'; l.at = m.tick; l.due = m.tick + Math.round((length / 2.6 + 15) * SECOND);
    a.landings++;
    return;
  }
  // Lennossa: kun kuljetus on palannut tyhjänä tai aika on kulunut, maihin lasketut jatkavat omin päin (ja palaavat kotiin).
  const back = c.live && !(c.cargo?.length) && gap(c, m.home) < 15 && m.tick - l.at > 20 * SECOND;
  if (back || m.tick > l.due + 60 * SECOND) end(150);
}

// ---- Kuninkaan pako ilmateitse ----

/** Kuningas on häviämässä kotonaan: se nousee lähellä olevaan tyhjään kuljetukseen ja lentää turvaan.
 *  Tavallinen pakenee ilman saattajia, vaikea vain hävittäjien saattamana (paitsi hätätilassa). Helppo ei koskaan.
 *  Palauttaa true, kun kuningasta ohjataan täältä (puolustus ei silloin käske sitä). */
export function fleeByAir(m: Mind, a: Air, threat: Threat | null): boolean {
  if (a.flight) return steerFlight(m, a);
  const k = m.king;
  if (!threat || !k || k.aboard || m.skill.kingFlight === 'never' || threat.air) return false;
  const close = foesNear(m, k, 9, 2 * SECOND);
  if (close.length === 0) return false;
  const health = k.hp / k.maxHp, theirs = foePower(m, close);
  const friends = powerOf(m, m.soldiers.filter((u) => u.live && gap(u, k) < 9)) + valueOf('commander', m.v.faction) * health;
  const doomed = theirs > friends * 1.6 && threat.power > threat.ours * 1.3 && (health < 0.6 || close.some((f) => gap(f, k) < 3));
  if (!doomed) return false;
  const busy = busyIds(a);
  const carrier = least(m.v.own.filter((u) => u.kind === 'airTransport' && u.live && !u.thrall && !busy.has(u.id) && !(u.cargo?.length) && u.hp > u.maxHp * 0.5 && gap(u, k) < 14), (u) => gap(u, k));
  if (!carrier) return false;
  const escorts = m.v.own.filter((u) => u.kind === 'fighter' && u.live && u.hp > u.maxHp * 0.4 && gap(u, k) < 20 && !busy.has(u.id));
  if (m.skill.kingFlight === 'escorted' && escorts.length === 0 && health > 0.35) return false; // ilman saattajia vain hätätilassa
  if (foeFighters(m, k, 20, 30 * SECOND).length > escorts.length * 1.5) return false; // hävittäjät ampuisivat kuljetuksen alas
  const dest = refugeByAir(m, k, threat);
  if (!dest) return false;
  m.game.command({ unitIds: [k.id], kind: 'board', targetId: carrier.id, points: [] });
  order(m, [carrier], 'move', [{ x: k.x, y: k.y }]);
  a.flight = { phase: 'board', carrier: carrier.id, escorts: m.skill.kingFlight === 'escorted' ? escorts.map((u) => u.id) : [], dest, at: m.tick };
  follow(m, a.flight.escorts, carrier.id);
  hold(m, [carrier.id, ...a.flight.escorts]);
  a.flights++;
  return true;
}

function steerFlight(m: Mind, a: Air): boolean {
  const f = a.flight!, k = m.king, c = ownById(m, f.carrier);
  const end = (): boolean => { release(m, [f.carrier, ...f.escorts]); a.flight = null; return false; };
  if (!k || (!c && k.aboard)) return end();
  if (f.phase === 'board') {
    if (c && k.aboard === f.carrier) {
      unloadOrder(m, f.carrier, flightPath(m, c, f.dest), null);
      f.phase = 'fly'; f.at = m.tick;
      return true;
    }
    if (!c || m.tick - f.at > 10 * SECOND) return end(); // kuljetus ei ehtinyt: kuningas pakenee jalan
    return true;
  }
  if (f.phase === 'fly') {
    if (!k.aboard) { f.phase = 'landed'; f.at = m.tick; return false; }
    // Purku ei onnistu (esimerkiksi veden yllä): lähin tunnettu maa.
    if (c && m.tick - f.at > 45 * SECOND && c.live && !c.awaiting) {
      f.at = m.tick;
      unloadOrder(m, f.carrier, [pointOf(openNear(m.land, c), m.mapSize)], null);
    }
    return true;
  }
  // Maassa: kotiin palataan, kun siellä on ollut rauhallista jonkin aikaa.
  if (m.tick - m.alarm > 45 * SECOND) end();
  return false;
}

// Trigonometrian tulos saa vaihdella alustoittain, joten suunnat ovat taulukossa.
const DIRS: readonly [number, number][] = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];

/** Turvapaikka ilmateitse: oma päärakennus kaukana uhasta, muuten tunnettua maata kaukana vihollisista. */
function refugeByAir(m: Mind, k: Vec, threat: Threat): Vec | null {
  const safe = (p: Vec): boolean => foesNear(m, p, 14, MINUTE).length === 0 && aaRisk(m, p) === 0;
  const mains = m.v.buildings.filter((b) => isMain(b.kind) && b.progress === 1).map(centreOf).filter((c) => gap(c, threat.at) > 22 && safe(c));
  const main = least(mains, (c) => gap(c, k));
  if (main) return { x: main.x - m.front.x * 3, y: main.y - m.front.y * 3 };
  const base = foeSite(m);
  let best: Vec | null = null, score = -Infinity;
  for (const r of [24, 32]) for (const [dx, dy] of DIRS) {
    const p = clampPoint({ x: k.x + dx * r, y: k.y + dy * r }, m.mapSize, 4), t = m.land[tileAt(p, m.mapSize)];
    if (t !== T.GRASS || !safe(p)) continue;
    const s = Math.min(gap(p, threat.at), 30) + (base ? Math.min(gap(p, base), 40) * 0.5 : 0);
    if (s > score) { best = p; score = s; }
  }
  return best;
}

// ---- Korjaus ----

/** Vaurioituneet lentävät korjataan kotona: ne ovat koneita eivätkä parane itsestään. */
function repairFliers(m: Mind, a: Air): void {
  if (m.tick - a.repairAt < 6 * SECOND || m.tick - m.alarm < 10 * SECOND || m.v.resources.gold < 80 || m.workers.some((u) => u.job === 'repair')) return;
  a.repairAt = m.tick;
  const broken = least(m.v.own.filter((u) => flies(u.kind) && isMachine(u.kind) && u.live && !u.thrall && !u.aboard && u.hp < u.maxHp * 0.6 && gap(u, m.home) < 14 && u.state === 'idle'), (u) => u.hp / u.maxHp);
  if (!broken) return;
  const worker = least(m.workers.filter((u) => u.live && (u.job === 'gold' || u.job === 'wood') && !u.carrying), (u) => gap(u, broken));
  if (worker && gap(worker, broken) < 20) m.game.command({ unitIds: [worker.id], kind: 'repair', targetId: broken.id, points: [] });
}

/** Ilmavoima, jota omat hävittäjät ja ilmaan ampuvat joukot tuovat paikkaan (testeille ja puolustukselle). */
export const ownAirPower = (m: Mind, at: Vec, r: number): number =>
  sum(m.v.own.filter((u) => u.live && !u.aboard && gap(u, at) < r), (u) => airValueOf(u.kind) * (u.hp / u.maxHp));
