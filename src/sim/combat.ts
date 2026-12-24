// Taistelu: milloin yksikkö tarttuu viholliseen, kenen kimppuun se käy ja miten lyönti osuu.
import { continueAreaCombat } from './area';
import { buildingLight, iceRisky, lightTo, sightTo, unitSight } from './climate';
import { BUILDINGS, RAISED, canAimTower, isBuildingUpgrade, isShip } from './data';
import { followLeader } from './follow';
import { diveOf, snatches } from './griffins';
import { findPath, footing, lineClear, strikeSpot, walkable, type Way } from './path';
import { ATTACK_AREA_RADIUS, T, TPS, idx, inMap, mapSizeOf, type PlayerId, type Team, type Vec } from './types';
import { STATS, TOWERS, SPOT_SLACK, canKite, flies, groundGun, hitsBuildings, layerOf, shootsRunning, strikeRange, strikesOnOrder, wayOf, type Weapon } from './units';
import { auraOf, explode } from './naval';
import { follow, halt, mayWade, plan, roughFor, steer } from './movement';
import { isSea } from './regions';
import { centreOf, rectDist, ringSpot, seaSpot, type Rect } from './places';
import { detonate } from './powder';
import { razeTarget } from './raze';
import { digAttack, exposeSpy } from './special';
import { canAim, canHit, fire, fireAt, hurtSeq, isBuilding, looksArmed, noticeable } from './weapons';
import { soaked, throughFog } from './weather';
import { cloaked, damageOf, dist, hostile, rangeOf, spared, tileOf, vec, weaponOf, type ActiveOrder, type Building, type Unit, type World } from './world';

const ACQUIRE_RADIUS = 6;             // fire at will huomaa tätä lähempänä olevat, pitkän kantaman ase kantamansa päästä
const ASSIST_RADIUS = 5;              // näin lähellä olevaa omaa autetaan
const ASSIST_REACH = 11;              // auttaja ei lähde tätä kauempana olevan perään
const ASSIST_TICKS = 2 * TPS;
const RETALIATE_TICKS = 4 * TPS;      // lyöjä muistetaan näin kauan
const DEFEND_TICKS = 5 * TPS;         // puolustaja jatkaa vihollisen perässä, jos tämä on lyönyt näin äskettäin (katapultti lataa 4,5 s)
const LEASH = 9;
const GUARD_LEASH = 12;               // vartija ei aja vihollista tätä kauemmaksi suojeltavastaan
const leashOf = (u: Unit): number => (u.raised ? RAISED.leash : GUARD_LEASH); // luuranko pysyy manaajan lähellä
const PAUSE_TICKS = 2 * TPS;          // tauko katkenneen takaa-ajon jälkeen
const PAUSE_REACH = 2;                // tauon aikana vastataan vain viereisille
const REJECT_TICKS = 3 * TPS;         // saavuttamatonta kohdetta ei yritetä heti uudestaan
const MAX_CHASE_PATH = 16;
const THINK_EVERY = 5;
const RIDE_ALARM = 0.5;               // kentauri väistää päälle käyvää lähitaistelijaa, kun tämä on näin paljon kantaman sisäpuolella
const RIDE_GAP = 1.5;                 // ja ketä tahansa, joka on näin lähellä iskuetäisyyttään
const SHORE_TRIES = 4;                // näin monta ampumapaikkaa vedestä kokeillaan käskettyä maakohdetta vastaan
const WALL_AIMED = 1.5;               // muuriin koskee vain käsky, joka osoittaa sitä

type Mode = 'any' | 'retaliate' | 'none';

/** Onko yksiköllä kesken Taistele-käsky (F). Se ohittaa tulitilan ja paikan pitämisen, mutta vain käskyn ajan (BAR Fight). */
const sweeping = (u: Unit): boolean => u.current?.kind === 'move' && u.current.fight === true;

/** Käsky ja tulitila yhdessä: saako taistella nyt. Partiomatkalla taistellaan tulitilan mukaan. */
export function engageMode(u: Unit): Mode {
  const travelling = u.active !== null && !u.active.onsite;
  if (sweeping(u)) return 'any';
  if (travelling && u.active!.kind === 'move' && !u.active!.home && !u.active!.patrol) return 'none';
  return stanceMode(u);
}
const stanceMode = (u: Unit): Mode => (u.stance === 'fireAtWill' ? 'any' : u.stance === 'whenAttacked' ? 'retaliate' : 'none');

/** Pitääkö yksikkö paikkansa (BAR Hold position): taistelee vain kantamalla olevia vastaan eikä lähde perään.
 *  Käy minkä tahansa tulitilan kanssa. Taistele-käsky ohittaa sen. */
export const holding = (u: Unit): boolean => u.hold && !sweeping(u);

/** Puolustaako yksikkö Puolustaudu-tilassa muitakin kuin itseään. Kuningas vastaa vain omaan lyöjäänsä, eikä hallittu joukko
 *  paljasta itseään auttamalla uutta puoltaan, ennen kuin se on jo lyönyt omistajansa puolta. */
const defendsOthers = (u: Unit): boolean => u.kind !== 'commander' && (u.thrall === null || u.thrall.struck);

const areaRadiusOf = (u: Unit): number => u.active?.areaRadius ?? ATTACK_AREA_RADIUS;
const inArea = (u: Unit, t: Unit, slack: number): boolean =>
  u.active !== null && u.active.onsite && dist(t, u.active.center) <= areaRadiusOf(u) + slack;

/** Näkeekö yksikkö tai lähellä oleva oma joukko/rakennus kohteen. */
export function canSee(w: World, u: Unit, t: Vec): boolean {
  if (dist(u, t) <= sightTo(w, u, t)) return true;
  for (const f of w.units) if (f.team === u.team && f !== u && dist(f, t) <= sightTo(w, f, t) && dist(f, u) <= 10) return true;
  for (const b of w.buildings) {
    if (b.team !== u.team || !b.done || BUILDINGS[b.kind].light === 0) continue;
    const c = centreOf(b), r = lightTo(w, b.kind, c, t);
    if (dist(c, t) <= r && dist(c, u) <= Math.max(10, r)) return true;
  }
  return false;
}

/** Hoitaa taistelun tälle askeleelle. Palauttaa true, jos yksikkö taistelee tai odottaa jään reunalla eikä siksi jatka matkaa. */
export function fightStep(w: World, u: Unit): boolean {
  if (battleStep(w, u)) return true;
  if (!waitsAtIce(w, u)) return false;
  halt(u);
  return true;
}
function battleStep(w: World, u: Unit): boolean {
  if (u.cool > 0) u.cool--;
  const weapon = weaponOf(w, u), { shore } = STATS[u.kind];
  if (!weapon && !shore) return false;
  if (strikesOnOrder(u.kind) && u.active?.kind !== 'attack') { // työläinen ja vakooja lyövät vain hyökkäyskäskystä
    if (u.target) disengage(u);
    u.siege = 0;
    return false;
  }
  if (u.current?.kind === 'cast') { // loitsu menee energiaiskun edelle
    if (u.target) disengage(u);
    return false;
  }
  if (u.burrowed) return digAttack(w, u);
  if (weapon && leavesIce(w, u, weapon)) return true;
  const a = u.active;
  if (a?.ground) { u.shoreTarget = 0; return groundAttackStep(w, u); }
  if (a && (a.kind === 'attack' || a.areaRadius !== undefined) && !a.onsite && a.leg === a.points.length - 1) {
    const r = a.areaRadius ?? ATTACK_AREA_RADIUS;
    const dx = u.x - a.center.x, dy = u.y - a.center.y;
    if (dx * dx + dy * dy <= r * r) a.onsite = true;
  }

  if (a?.own) {
    const busy = razeStep(w, u, weapon, shore);
    if (busy !== null) return busy;
  }

  // Laivan maatykki ampuu ensin nimenomaan käskettyä maakohdetta.
  if (shore && namedShoreStep(w, u, shore)) return true;
  if (!weapon) return shoreStep(w, u, shore!); // kuljetuslaivalla on vain maatykki

  // Klikattu vihollinen menee kaiken muun edelle.
  const named = namedStep(w, u, weapon, shore);
  if (named !== null) return named;

  // Aluehyökkäyksessä katapultti ja jätti käyvät ensin sen valitseman rakennuksen kimppuun.
  const prime = weapon.building > 1 ? orderedBuilding(w, u) : undefined;
  if (prime) {
    if (u.target) disengage(u);
    return siegeStep(w, u, prime);
  }
  const leader = u.followId !== 0 ? followLeader(w, u) : undefined;
  let target = u.target !== 0 ? w.byId.get(u.target) : undefined;
  if (target) {
    const bad = !hostile(u.team, target) || spared(u.team, target) || !(noticeable(w, target) || namedTree(u, target)) || !aimsAt(u, weapon, target) || dist(u, target) < weapon.minRange || shipTooFar(u, weapon, target);
    if (bad) {
      target = undefined;
    } else if (!(canSee(w, u, target) || (leader !== undefined && dist(u, leader) <= leashOf(u) && canSee(w, leader, target)))) {
      let alerted = target.id === u.attacker && w.tick - u.attackedAt <= RETALIATE_TICKS;
      if (!alerted && target.target !== 0) {
        const v = w.byId.get(target.target);
        if (v && v.team === u.team && w.tick - v.attackedAt <= ASSIST_TICKS && dist(v, u) <= ASSIST_RADIUS) alerted = true;
      }
      if (!alerted && target.siege !== 0) {
        const b = w.buildings.find((o) => o.id === target!.siege);
        if (b && b.team === u.team && w.tick - b.attackedAt <= ASSIST_TICKS && rectDist(u, b) <= ASSIST_RADIUS) alerted = true;
      }
      if (!alerted) target = undefined;
    }
  }
  // Paikkansa pitävä ei lähde kantamalta poistuneen perään, paitsi hyökkäysalueella.
  if (target && holding(u) && dist(u, target) > strikeRange(weapon, target) && !inArea(u, target, 1.5)) target = undefined;
  if (u.target !== 0 && !target) u.target = 0;

  // Takaa-ajon raja. Vartija pysyy suojeltavansa lähellä; hyökkäysalueella taistellaan niin kauan kuin kohde on alueella.
  if (target && leader) {
    if (dist(u, leader) > leashOf(u) && dist(target, leader) > leashOf(u)) {
      u.pauseUntil = w.tick + PAUSE_TICKS;
      disengage(u);
      target = undefined;
    } else {
      u.engageFrom = vec(leader);
    }
  } else if (target && u.engageFrom && dist(u, u.engageFrom) > LEASH && !inArea(u, target, 1.5) && !pursued(w, u)) {
    u.pauseUntil = w.tick + PAUSE_TICKS;
    disengage(u);
    target = undefined;
  }
  if ((w.tick + u.id) % THINK_EVERY === 0 || (u.target === 0 && u.engageFrom)) {
    const best = chooseTarget(w, u, target);
    if (best !== target) {
      target = best;
      if (best) {
        if (!u.engageFrom) u.engageFrom = leader ? vec(leader) : !u.active && dist(u, u.post) < 5 ? vec(u.post) : vec(u);
        u.target = best.id;
        halt(u);
      }
    }
  }
  if (!target) {
    if (u.engageFrom) disengage(u);
    if (!u.siege && aimsAtArea(w, u, weapon)) return true;
    if (shore) return (u.kind !== 'fireShip' || sentAshore(w, u)) && shoreStep(w, u, shore);
    if (shootsRunning(u.kind) && u.active && engageMode(u) === 'none') passingShot(w, u); // liikekäsky jatkuu samaa vauhtia
    const guardMode = engageMode(u);
    const guardSiege = leader && leader.siege && guardMode !== 'none' && dist(u, leader) <= leashOf(u)
      ? w.buildings.find((o) => o.id === leader.siege && o.team !== u.team && o.hp > 0 && (!holding(u) || rectDist(u, o) <= weapon.range))
      : undefined;
    return siegeStep(w, u, guardSiege);
  }
  if (u.siege) { u.siege = 0; u.spot = null; }
  u.shoreTarget = 0; // laivataistelu menee maatulituksen edelle
  approachAndStrike(w, u, target);
  return u.target !== 0;
}

const SHIP_GRAB = 3; // näin läheltä lyövä joukko käy itsestään laivan kimppuun, eikä se seuraa laivaa tätä kauemmas paikastaan

/** Onko kohde merellä ja ase lyömäase: silloin kohteeseen yltää vain rannasta tai rantavedestä. */
const fromShore = (u: Unit, weapon: Weapon, t: Unit): boolean => weapon.look === 'melee' && layerOf(t) === 'sea' && !snatches(u, t);

/** Käskikö pelaaja tämän laivan kimppuun: klikattu kohde tai laiva hyökkäysalueella. */
const sentAt = (u: Unit, t: Unit): boolean => u.active !== null && (u.active.targetId === t.id || inArea(u, t, 1.5));

/** Onko laiva lyövälle joukolle liian kaukana: itsestään ei lähdetä sen perään rantaa pitkin. Käskystä lähdetään. */
const shipTooFar = (u: Unit, weapon: Weapon, t: Unit): boolean =>
  fromShore(u, weapon, t) && !sentAt(u, t) && (dist(u, t) > SHIP_GRAB || (u.engageFrom !== null && dist(u.engageFrom, t) > SHIP_GRAB + 1));

/** Voiko yksikkö tähdätä kohteeseen. Tulilaiva tähtää vain laivoihin, ei soutuveneisiin. Lentävä griippi yltää myös soutajaan ja viestikyyhkyyn. */
const aimsAt = (u: Unit, weapon: Weapon, t: Unit): boolean => (canAim(weapon, t) && (u.kind !== 'fireShip' || isShip(t.kind))) || (u.kind === 'griffinRider' && snatches(u, t));

/** Valepuu, jota pelaaja nimenomaan käski ampua. Kukaan ei valitse sitä kohteeksi itse. */
const namedTree = (u: Unit, t: Unit): boolean => t.fakeTree !== 0 && u.active?.fakeTree === true && u.active.targetId === t.id;

function disengage(u: Unit): void {
  u.target = 0; u.engageFrom = null;
  halt(u);
}

// Askelkohtaiset välimuistit joukkojen ja äskettäin lyötyjen ryhmittelyyn puolittain (sama iterointijärjestys kuin w.units / w.buildings).
let teamCacheWorld: World | null = null;
let teamCacheTick = -1;
let teamCacheLen = -1;
let teamVersion = 0;
let teamCacheVer = -1;
const hostilesByTeam = new Map<Team, Unit[]>();
let bldCacheWorld: World | null = null;
let bldCacheTick = -1;
let bldCacheLen = -1;
const hostileBldsByTeam = new Map<Team, Building[]>();

let assistCacheWorld: World | null = null;
let assistCacheTick = -1;
let assistCacheHurt = -1;
let assistCacheTeamVer = -1;
const assistUnitsByTeam = new Map<Team, Unit[]>();
const assistBldsByTeam = new Map<Team, Building[]>();

export function invalidateCombatTeams(): void { teamVersion++; }
/** Unohtaa askelkohtaiset välimuistit, kun maailmaa on muutettu askelten välissä (dev.ts). */
export function forgetCombatCaches(): void { shotFields.length = 0; teamCacheWorld = bldCacheWorld = assistCacheWorld = null; }

export function hostilesOf(w: World, team: Team): Unit[] {
  if (teamCacheWorld !== w || teamCacheTick !== w.tick || teamCacheLen !== w.units.length || teamCacheVer !== teamVersion) {
    teamCacheWorld = w;
    teamCacheTick = w.tick;
    teamCacheLen = w.units.length;
    teamCacheVer = teamVersion;
    hostilesByTeam.clear();
  }
  let list = hostilesByTeam.get(team);
  if (!list) {
    list = [];
    const all = w.units;
    for (let i = 0; i < all.length; i++) {
      const t = all[i];
      if (t.team !== team && !t.dead && !t.safe) list.push(t);
    }
    hostilesByTeam.set(team, list);
  }
  return list;
}

function hostileBuildingsOf(w: World, team: Team): Building[] {
  if (bldCacheWorld !== w || bldCacheTick !== w.tick || bldCacheLen !== w.buildings.length) {
    bldCacheWorld = w;
    bldCacheTick = w.tick;
    bldCacheLen = w.buildings.length;
    hostileBldsByTeam.clear();
  }
  let list = hostileBldsByTeam.get(team);
  if (!list) {
    list = [];
    const all = w.buildings;
    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      if (b.team !== team && b.hp > 0) list.push(b);
    }
    hostileBldsByTeam.set(team, list);
  }
  return list;
}

function ensureAssistCache(w: World): void {
  if (assistCacheWorld === w && assistCacheTick === w.tick && assistCacheHurt === hurtSeq && assistCacheTeamVer === teamVersion) return;
  assistCacheWorld = w;
  assistCacheTick = w.tick;
  assistCacheHurt = hurtSeq;
  assistCacheTeamVer = teamVersion;
  assistUnitsByTeam.clear();
  assistBldsByTeam.clear();
  const tick = w.tick;
  const units = w.units;
  for (let i = 0; i < units.length; i++) {
    const f = units[i];
    if (tick - f.attackedAt <= ASSIST_TICKS) {
      let arr = assistUnitsByTeam.get(f.team);
      if (!arr) { arr = []; assistUnitsByTeam.set(f.team, arr); }
      arr.push(f);
    }
  }
  const blds = w.buildings;
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (tick - b.attackedAt <= ASSIST_TICKS) {
      let arr = assistBldsByTeam.get(b.team);
      if (!arr) { arr = []; assistBldsByTeam.set(b.team, arr); }
      arr.push(b);
    }
  }
}

/** Viholliset, jotka ovat juuri lyöneet lähellä olevaa oman puolen joukkoa tai rakennusta. Lyöjä voi olla myös torni. */
function attackersNear(w: World, u: Unit): Set<number> | null {
  let found: Set<number> | null = null;
  ensureAssistCache(w);
  const units = assistUnitsByTeam.get(u.team);
  if (units) {
    for (let i = 0; i < units.length; i++) {
      const f = units[i];
      const dx = f.x - u.x, dy = f.y - u.y;
      if (dx * dx + dy * dy <= ASSIST_RADIUS * ASSIST_RADIUS) (found ??= new Set()).add(f.attacker);
    }
  }
  const blds = assistBldsByTeam.get(u.team);
  if (blds) {
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (rectDist(u, b) <= ASSIST_RADIUS) (found ??= new Set()).add(b.attacker);
    }
  }
  return found;
}

/** Paras kohde säännöillä, jotka ovat nyt voimassa. Nykyinen pidetään, ellei selvästi parempaa ole. reach = kauempaa ei valita. */
function chooseTarget(w: World, u: Unit, current: Unit | undefined, mode = engageMode(u), reach = Infinity): Unit | undefined {
  const onsite = u.active !== null && u.active.onsite;
  if (mode === 'none' && !onsite) return undefined;
  const foes = hostilesOf(w, u.team);
  if (foes.length === 0) return undefined;
  const paused = w.tick < u.pauseUntil && !pursued(w, u);
  const weapon = weaponOf(w, u)!, range = weapon.range;
  const acquire = Math.max(ACQUIRE_RADIUS, range);
  const leader = u.followId !== 0 ? followLeader(w, u) : undefined;
  const leaderNear = leader !== undefined && dist(u, leader) <= leashOf(u);
  const leaderThreat = leaderNear && w.tick - leader.attackedAt <= RETALIATE_TICKS ? leader.attacker : 0;
  const leaderTarget = leaderNear ? leader.target : 0;
  // Muualla kuin hyökkäysalueella kaukaisempi ei kelpaa millään säännöllä.
  const maxReach = Math.min(reach, u.rooted || u.landed || (holding(u) && !onsite) ? range : paused ? PAUSE_REACH : onsite ? Infinity : Math.max(acquire, ASSIST_REACH, leaderNear ? leashOf(u) : 0));

  const defends = mode === 'retaliate' && defendsOthers(u);
  const assist = mode === 'any' || defends ? attackersNear(w, u) : null;
  const fullSight = unitSight(w, u.kind, u);
  let spreadTargets: Map<number, number> | null = null;
  if (u.active?.areaRadius !== undefined) {
    spreadTargets = new Map();
    for (let i = 0; i < w.units.length; i++) {
      const o = w.units[i];
      if (o !== u && !o.dead && o.team === u.team && o.target !== 0) {
        spreadTargets.set(o.target, (spreadTargets.get(o.target) ?? 0) + 1);
      }
    }
  }
  const candidates: { t: Unit; score: number }[] = [];
  const ux = u.x, uy = u.y;
  const maxReach2 = maxReach * maxReach;
  for (let i = 0; i < foes.length; i++) {
    const t = foes[i];
    const dx = ux - t.x, dy = uy - t.y; // etäisyys ensin: se karsii halvimmalla useimmat
    if (dx > maxReach || dx < -maxReach || dy > maxReach || dy < -maxReach) continue;
    const d2 = dx * dx + dy * dy;
    if (d2 > maxReach2 || t.dead || t.safe || !hostile(u.team, t) || spared(u.team, t)) continue;
    const d = Math.sqrt(d2);
    if (d < weapon.minRange || !(noticeable(w, t) || namedTree(u, t)) || !aimsAt(u, weapon, t)) continue;
    if (u.raised && leader && dist(leader, t) > RAISED.leash + range) continue; // liian kaukana manaajasta
    const sight = throughFog(w, fullSight, t);
    const provoked = t.id === u.attacker && w.tick - u.attackedAt <= RETALIATE_TICKS && d <= ASSIST_REACH;
    const guardCall = leaderNear && (t.id === leaderThreat || t.id === leaderTarget) && (d <= ASSIST_REACH || dist(leader, t) <= ASSIST_REACH)
      && (canSee(w, u, t) || canSee(w, leader, t));
    const guardNear = leaderNear && mode === 'any' && dist(leader, t) <= acquire && (canSee(w, u, t) || canSee(w, leader, t));
    const hunted = u.kind === 'griffinRider' && t.kind === 'pigeon'; // griippi jahtaa viestikyyhkyjä koko näkökentältään
    const inAcquire = d <= (hunted ? Math.max(acquire, sight) : acquire) && (d <= sight || canSee(w, u, t));
    const helped = d <= ASSIST_REACH && assist !== null && assist.has(t.id);
    const allowed =
      (onsite && inArea(u, t, t === current ? 1.5 : 0) && (d <= sight || canSee(w, u, t))) ||
      (onsite && t.id === u.active!.targetId && inArea(u, t, 3) && (d <= sight || canSee(w, u, t))) ||
      (mode === 'any' && (inAcquire || provoked || guardCall || guardNear || helped)) ||
      (mode === 'retaliate' && (provoked || guardCall || helped || (t === current && (d <= range || (defends && d <= ASSIST_REACH && w.tick - t.foughtAt <= DEFEND_TICKS)))));
    if (!allowed) continue;
    const ship = fromShore(u, weapon, t);
    if (ship && (shipTooFar(u, weapon, t) || (!flies(u.kind) && !strikeSpot(u.nav, u, t, strikeRange(weapon, t) - SPOT_SLACK)))) continue;
    const until = u.rejected.get(t.id);
    if (until !== undefined && d > range) { if (until > w.tick) continue; u.rejected.delete(t.id); }
    let score = d;
    if (ship) score += 200; // maalla olevat viholliset ensin
    if (!looksArmed(t) && !hunted) {
      // Rakennus, jota jo lyödään, kiinnostaa enemmän kuin kauempana juokseva aseeton.
      if (u.siege && d > range + 1) continue;
      score += 100;
    }
    if (t === current) score -= d <= range ? 3 : 1.5;
    if (leaderNear && t.id === leaderThreat) score -= 50;
    else if (leaderNear && t.id === leaderTarget) score -= 40;
    if (onsite && t.id === u.active!.targetId) score -= 1000;
    if (spreadTargets !== null && t !== current) score += (spreadTargets.get(t.id) ?? 0) * 2.5;
    candidates.push({ t, score });
  }
  candidates.sort((x, y) => x.score - y.score || x.t.id - y.t.id);
  for (let i = 0; i < candidates.length && i < 3; i++) {
    const t = candidates[i].t;
    if (t === current || reachable(w, u, t) || inReachFromBank(w, u, t, range)) return t;
    u.rejected.set(t.id, w.tick + REJECT_TICKS);
  }
  return undefined;
}

/** Pääseekö kohteen luo järkevää reittiä (ei esimerkiksi joen yli kaukaa kiertäen). */
function reachable(w: World, u: Unit, t: Unit): boolean {
  const range = strikeRange(weaponOf(w, u)!, t);
  if (dist(u, t) <= range) return true;
  if (u.rooted) return false;
  const way = chaseWay(u, t), N = mapSizeOf(u.nav);
  const avoidIce = u.nav[tileOf(u, N)] !== T.ICE && u.nav[tileOf(t, N)] !== T.ICE;
  if (lineClear(u.nav, u, t, way, avoidIce)) return true;
  const path = findPath(u.nav, u, t, way);
  if (path.length === 0) return false;
  for (let i = 0; i < path.length && i < MAX_CHASE_PATH; i++) {
    if (dist(tileCentre(path[i], N), t) <= range) return true;
  }
  return false;
}
/** Kulkutapa kohteen luo: laivan luo saa kahlata. */
const chaseWay = (u: Unit, t: Unit): Way => (layerOf(t) === 'sea' && wayOf(u) === 'walk' && mayWade(u) ? 'wade' : wayOf(u));
/** Kartan sisällä olevat viereiset ruudut: oikea, vasen, alempi ja ylempi. */
const besides = (t: number, N: number): number[] => [t + 1, t - 1, t + N, t - N].filter((n) => n >= 0 && n < N * N && Math.abs((n % N) - (t % N)) <= 1);
const tileCentre = (t: number, N: number): Vec => ({ x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 });

function approachAndStrike(w: World, u: Unit, t: Unit): void {
  const gun = weaponOf(w, u)!, range = strikeRange(gun, t);
  if (dist(u, t) <= range) {
    if (u.goal) halt(u);
    if (u.spot) { u.spot = null; u.misses = 0; }
    strike(w, u, t);
    if (shootsRunning(u.kind)) ride(w, u, t);
    else if (kites(w, u, t)) backOff(w, u, t);
    return;
  }
  if (u.rooted || u.landed) return;
  if (shootsRunning(u.kind)) passingShot(w, u); // matkalla kohteen luo ammutaan muita kantamalla olevia
  const N = w.mapSize, avoidIce = u.nav[tileOf(u, N)] !== T.ICE && u.nav[tileOf(t, N)] !== T.ICE;
  const way = chaseWay(u, t), dry = iceRisky(w) && gun.look !== 'melee' && !onIce(w, u, u);
  if (lineClear(u.nav, u, t, way, avoidIce || dry, isShip(u.kind) ? roughFor(w, u) : null)) {
    if (u.goal) halt(u);
    if (way === 'wade') u.wade = true;
    steer(w, u, t);
    return;
  }
  if (way === 'wade' || (u.wading && fromShore(u, gun, t))) { // laivan luona on tietty paikka, josta siihen yltää
    u.spot = null;
    const at = strikeSpot(u.nav, u, t, range - SPOT_SLACK);
    if (at && (!u.goal || dist(u.goal, t) > range)) plan(w, u, at);
    else if (!u.goal) plan(w, u, vec(t));
  } else {
    const aiming = headsToSpot(u) && dist(u.spot, t) <= range; // kävelee jo ampumapaikalle
    if (!aiming && (!u.goal || dist(u.goal, t) > 1.5)) {
      u.spot = null;
      plan(w, u, vec(t));
      const far = roundabout(u, dist(u, t));
      if (far && (u.spot = crosses(u) ? null : shotSpot(w, u, (p) => dist(p, t), range))) plan(w, u, u.spot);
      if (u.active) banked(u.active, u.spot, far);
      if (overIce(w, u)) { awaitThaw(w, u); u.rejected.set(t.id, w.tick + REJECT_TICKS); u.target = 0; u.spot = null; halt(u); return; }
    }
  }
  const toSpot: boolean = headsToSpot(u);
  if (follow(w, u)) { // polku loppui, mutta kohde ei ole kantamalla
    if (toSpot) {
      if (inch(w, u)) return;
      u.spot = null; // ampumapaikka ehti täyttyä: haetaan seuraava
      halt(u);
      if (++u.misses < SPOT_TRIES) return;
      u.misses = 0;
    }
    u.rejected.set(t.id, w.tick + REJECT_TICKS);
    u.target = 0;
    halt(u);
  }
}

const ROUNDABOUT = 8;   // näin monta ruutua suoraa matkaa pidempi reitti on kierto
const SHOT_SEARCH = 9;  // näin monen askeleen päästä ampumapaikkaa etsitään
const SPOT_TRIES = 40;  // näin monen turhan yrityksen jälkeen kohde hylätään hetkeksi
/** Onko yksikkö matkalla omalle paikalleen (u.spot), josta se ampuu tai lyö. */
const headsToSpot = (u: Unit): u is Unit & { goal: Vec; spot: Vec } => u.goal !== null && u.goal === u.spot;
/** Kulkeeko yksikkö jalan ja voiko se liikkua nyt. */
const onFoot = (u: Unit): boolean => !u.rooted && !u.landed && wayOf(u) === 'walk';
/** Matka päättyy jo 0,2 ruudun päähän paikasta, ja kantama voi jäädä siitä kiinni: ampuja astuu vielä paikan keskelle. */
function inch(w: World, u: Unit): boolean {
  if (!headsToSpot(u) || dist(u, u.spot) < 0.03 || dist(u, u.spot) > 0.25 || ++u.misses % 12 === 0) return false;
  steer(w, u, u.spot);
  return true;
}
/** Kiertääkö juuri suunniteltu reitti kaukaa (joen takana oleva kohde), tai eikö perille pääse ollenkaan. */
const roundabout = (u: Unit, gap: number): boolean => wayOf(u) === 'walk' && (u.partial || u.path.length > gap + ROUNDABOUT);
/** Paljonko suunniteltua reittiä on jäljellä. Suoraan näkyvä osuus on jo ohitettu polussa (pathI), joten se lasketaan erikseen. */
const pathLeft = (u: Unit): number => u.path.length - u.pathI + (u.aim ? dist(u, u.aim) : 0);
/**
 * Omalta rannalta jo ampunut lähtee kerran kiertämään, kun kohde menee pois kantamalta. Sen jälkeen se ei enää käänny takaisin rantaan:
 * kantaman rajalla liikkuva kohde juoksuttaisi sitä edestakaisin. Raja poistuu, kun reitti kohteen luo ei enää kierrä.
 */
function banked(a: ActiveOrder, spot: Vec | null, far: boolean): void {
  if (spot) a.bank = 'shot';
  else if (!far) delete a.bank;
  else if (a.bank === 'shot') a.bank = 'left';
}
const crosses = (u: Unit): boolean => u.active?.bank === 'left';
/** Lähteekö käskyn reitti kiertämään, vaikka läheltä löytyisi ampumapaikka. Paikalle jo kävelevä jatkaa sinne. */
function aimsAcross(w: World, u: Unit, t: Unit, gap: number, range: number): boolean {
  if (headsToSpot(u) && dist(u.spot, t) <= range) return true;
  if ((w.tick + u.id) % THINK_EVERY !== 0 || !u.goal || wayOf(u) !== 'walk' || pathLeft(u) <= gap + ROUNDABOUT || crosses(u)) return false;
  if (!shotSpot(w, u, (p) => dist(p, t), range)) return false;
  u.goal = null; // käskyn maali on kohteen vieressä: approachAndStrike suunnittelee uudestaan eikä jatka sinne kiertotietä
  return true;
}
/** Lähin vapaa paikka, josta ase yltää kohteeseen esteen yli: jousimies ampuu omalta rannaltaan eikä juokse sillan kautta vihollisen puolelle. */
function shotSpot(w: World, u: Unit, gapFrom: (p: Vec) => number, range: number, search = SHOT_SEARCH, from: Vec = u): Vec | null {
  if (weaponOf(w, u)?.look === 'melee') return null;
  const N = w.mapSize, start = tileOf(from, N), steps = new Map<number, number>([[start, 0]]), dry = iceRisky(w);
  // Varattuja ovat oman puolen maassa seisovien ruudut ja paikat, joille toinen ampuja on jo menossa.
  const taken = new Set<number>(), close = (p: Vec): boolean => Math.abs(p.x - from.x) <= search + 1 && Math.abs(p.y - from.y) <= search + 1;
  for (const o of w.units) {
    if (o === u || o.dead || o.team !== u.team || layerOf(o) === 'air') continue;
    const heading = headsToSpot(o) ? o.goal : null;
    if (heading ? close(heading) : close(o)) taken.add(tileOf(heading ?? o, N));
  }
  for (const [t, d] of steps) {
    const p = tileCentre(t, N), gap = gapFrom(p);
    if (!taken.has(t) && gap <= range - 0.1 && !(dry && u.nav[t] === T.ICE)) return p;
    if (d + Math.max(0, gap - range) >= search) continue; // täältä ei enää ehdi kantamalle
    const x = t % N, y = Math.floor(t / N);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const n = idx(nx, ny, N);
      if (inMap(nx, ny, N) && !steps.has(n) && walkable(u.nav, nx, ny)) steps.set(n, d + 1);
    }
  }
  return null;
}
interface ShotField { nav: Uint8Array; x: number; y: number; size: number; range: number; steps: Int16Array }
const shotFields: ShotField[] = []; // ryhmä kysyy samaa kohdetta: tulos riippuu vain näistä kentistä, joten se kelpaa seuraavillekin
const SHOT_FIELDS = 4;
/** Askelten määrä kävellen jokaisesta ruudusta lähimpään ruutuun, josta kohteeseen yltää. −1 = sinne ei pääse. Lasketaan ampujan omasta kartasta. size = rakennuksen koko, joukolla 0. */
function shotSteps(w: World, u: Unit, at: Vec, size: number, gapFrom: (p: Vec) => number, range: number): Int16Array {
  const N = w.mapSize, { nav } = u;
  const f = shotFields.find((o) => o.x === at.x && o.y === at.y && o.size === size && o.range === range && sameMap(o.nav, nav));
  if (f) return f.steps;
  const steps = new Int16Array(N * N).fill(-1), queue = new Int32Array(N * N), box = Math.ceil(range + size / 2) + 1;
  let end = 0;
  for (let y = Math.max(0, Math.floor(at.y) - box); y <= Math.min(N - 1, at.y + box); y++) for (let x = Math.max(0, Math.floor(at.x) - box); x <= Math.min(N - 1, at.x + box); x++) {
    if (walkable(nav, x, y) && gapFrom({ x: x + 0.5, y: y + 0.5 }) <= range - 0.1) { steps[y * N + x] = 0; queue[end++] = y * N + x; }
  }
  for (let i = 0; i < end; i++) {
    const t = queue[i]!, x = t % N, d = steps[t]! + 1;
    for (let k = 0; k < 4; k++) {
      const n = k === 0 ? (x + 1 < N ? t + 1 : -1) : k === 1 ? (x > 0 ? t - 1 : -1) : k === 2 ? t + N : t - N;
      if (n >= 0 && n < N * N && steps[n]! < 0 && footing(nav[n]!)) { steps[n] = d; queue[end++] = n; }
    }
  }
  shotFields.unshift({ nav: nav.slice(), x: at.x, y: at.y, size, range, steps });
  if (shotFields.length > SHOT_FIELDS) shotFields.pop();
  return steps;
}
const sameMap = (a: Uint8Array, b: Uint8Array): boolean => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return a.length === b.length; };
/** Kaukaisen kohteen ampumapaikka enintään `most` askeleen päästä: ensin lähimmän paikan luo, sitten siitä vapaa ruutu. */
function farSpot(w: World, u: Unit, at: Vec, size: number, gapFrom: (p: Vec) => number, range: number, most: number): Vec | null {
  if (weaponOf(w, u)?.look === 'melee') return null;
  const N = w.mapSize, steps = shotSteps(w, u, at, size, gapFrom, range);
  let t = tileOf(u, N), d = steps[t]!;
  if (d < 0 || d > most) return null;
  while (d > 0) t = besides(t, N).find((n) => steps[n] === d - 1)!, d--;
  return shotSpot(w, u, gapFrom, range, most - steps[tileOf(u, N)]!, tileCentre(t, N));
}
/** Alueen keskelle ei yllä omalta rannalta, mutta sen reunalle yltää: kuljetaan kohti keskustaa rannan reunaan asti ja haetaan siitä vapaa ruutu. */
function edgeSpot(w: World, u: Unit, at: Vec, radius: number, range: number, most: number): Vec | null {
  const N = w.mapSize, from = farSpot(w, u, at, 0, (p) => dist(p, at), range + radius, most + radius * Math.SQRT2);
  if (!from) return null;
  let t = tileOf(from, N);
  for (let i = 0; i < range + radius; i++) {
    const here = dist(tileCentre(t, N), at);
    const next = besides(t, N).filter((n) => footing(u.nav[n]!) && dist(tileCentre(n, N), at) < here)
      .sort((x, y) => dist(tileCentre(x, N), at) - dist(tileCentre(y, N), at))[0];
    if (next === undefined) break;
    t = next;
  }
  const bank = tileCentre(t, N), gap = (p: Vec): number => dist(p, at);
  // Ensin rannan reunaruudut, sitten niiden takana olevat.
  const edge = (p: Vec): number => {
    const dx = at.x - p.x, dy = at.y - p.y, ahead = Math.abs(dx) > Math.abs(dy) ? { x: p.x + Math.sign(dx), y: p.y } : { x: p.x, y: p.y + Math.sign(dy) };
    return footing(u.nav[tileOf(ahead, N)]!) ? 1 : 0;
  };
  return shotSpot(w, u, edge, 0.5, SHOT_SEARCH / 2, bank) ?? shotSpot(w, u, gap, gap(bank) + 1.5, SHOT_SEARCH, bank);
}
/**
 * Käsketty kohde on vielä kaukana, ja reitti sen luo kiertää: ampuja menee ensin oman puolensa ampumapaikalle, jos sellainen on sen
 * omalla kartalla. Kohteen paikka on käskyn tieto (`gapFrom`), ei todellinen paikka. Jos kohdetta ei paikalla näy, matka jatkuu reittiä pitkin.
 */
function goesToShoot(w: World, u: Unit, a: ActiveOrder, gapFrom: (p: Vec) => number, range: number, at: Vec = a.center, size = 0, radius = 0): boolean {
  if (a.aimed || crosses(u) || !onFoot(u)) return false;
  if (!headsToSpot(u) || gapFrom(u.spot) > range + radius + SHOT_SEARCH) {
    if ((w.tick + u.id) % THINK_EVERY !== 0) return false; // iso ryhmä ei hae ja suunnittele samalla askeleella
    const own = a.points[a.points.length - 1], gap = gapFrom(u), left = pathLeft(u);
    if (u.goal !== own || !(u.partial || left > gap + ROUNDABOUT)) return false;
    const most = Math.max(0, gap - range) * Math.SQRT2 + ROUNDABOUT;
    const spot = farSpot(w, u, at, size, gapFrom, range, most) ?? (radius > 0 ? edgeSpot(w, u, at, radius, range, most) : null);
    const cut = u.partial;
    passBy(w, u);
    if (spot) plan(w, u, spot);
    if (!spot || u.partial || (!cut && u.path.length >= left)) {
      if (spot) plan(w, u, own);
      a.aimed = true;
      banked(a, null, true);
      return false;
    }
    u.spot = spot;
    banked(a, spot, true);
  } else if (shootsRunning(u.kind)) passingShot(w, u);
  if (!follow(w, u)) return true;
  a.aimed = true;
  if ((a.seenAt ?? -1) >= 0) banked(a, null, true); // nähty kohde ei ole enää täällä. Näkymätön voi vielä tulla esiin.
  u.spot = null;
  halt(u);
  return false;
}

/**
 * Aluehyökkäys tai Taistele-käsky joen taakse: ampuja menee ensin oman rantansa reunaan alueen kohdalle. Jos kantamalla ei ole ketään,
 * matka jatkuu sillan kautta. Taistele voi olla myös vetäytymistä, joten sillä mennään rantaan vain, jos alueella tiedetään olevan vihollisia.
 */
function aimsAtArea(w: World, u: Unit, weapon: Weapon): boolean {
  const a = u.active;
  if (!a || a.aimed || a.home || a.patrol || a.ground || a.own || a.targetId !== 0 || a.leg !== a.points.length - 1 || weapon.look === 'melee') return false;
  if ((a.kind !== 'attack' && !sweeping(u)) || (u.area !== null && u.area.sweepI > 0) || w.players[u.master].control === 'script') return false;
  if (u.goal !== u.spot && (!u.goal || wayOf(u) !== 'walk' || !(u.partial || pathLeft(u) > dist(u, a.center) + ROUNDABOUT))) return false; // reitti ei kierrä
  const radius = areaRadiusOf(u);
  if (sweeping(u) && !foesAt(w, u, a.center, radius)) { a.aimed = true; return false; }
  return goesToShoot(w, u, a, (p) => dist(p, a.center), weapon.range, a.center, 0, radius);
}
/** Hyökkäyksessä tai Taistele-käskyssä kelpaa myös kohde, jonka luo on pitkä kierto mutta johon yltää läheltä omalta puolelta. */
const inReachFromBank = (w: World, u: Unit, t: Unit, range: number): boolean =>
  u.active !== null && !crosses(u) && !u.active.home && (u.active.kind === 'attack' || sweeping(u)) && !holding(u) && wayOf(u) === 'walk' && shotSpot(w, u, (p) => dist(p, t), range) !== null;
/** Tietääkö joukko vihollisia alueelta: oma puoli näkee sellaisen, tai sen omassa kartassa on siellä vihollisen rakennus. */
const foesAt = (w: World, u: Unit, at: Vec, radius: number): boolean =>
  hostilesOf(w, u.team).some((t) => !t.dead && dist(t, at) <= radius && hostile(u.team, t) && !spared(u.team, t) && noticeable(w, t) && sideSees(w, u, t))
  || w.buildings.some((b) => b.team !== u.team && b.hp > 0 && rectDist(at, b) <= radius && u.nav[idx(b.x, b.y, w.mapSize)] === T.BUILDING);

// ---- Sulava jää ----

const ICE_SEARCH = 40; // näin monen askeleen päästä rantaa etsitään
/** Pysähtyykö ampuja sulavalle jäälle ampumaan tai jouten: silloin se menee ensin lähimpään rantaan. Käskyä kulkeva jatkaa matkaansa. */
function leavesIce(w: World, u: Unit, weapon: Weapon): boolean {
  if (!iceRisky(w) || weapon.look === 'melee' || !onFoot(u) || !onIce(w, u, u)) return false;
  if (u.target === 0 && u.siege === 0 && (u.active !== null || (u.goal !== null && u.goal !== u.spot))) return false;
  if (!headsToSpot(u) || onIce(w, u, u.goal)) {
    const shore = shotSpot(w, u, (p) => (onIce(w, u, p) ? 1.5 : 0), 1, ICE_SEARCH);
    if (!shore) return false;
    plan(w, u, shore);
    u.spot = shore;
  }
  if (follow(w, u)) { u.spot = null; halt(u); }
  if (!u.active && u.target === 0) u.post = vec(u.goal ?? u); // jouten seissyt jää rantaan
  return true;
}
/**
 * Klikattua kohdetta ampuva ei astu maalta sulavalle jäälle vaan odottaa sen reunalla. Muuten se kulkisi edestakaisin: jäällä se kääntyisi
 * takaisin rantaan (leavesIce) ja rannalla käskyn matka jatkuisi jäälle. Reitti haetaan uudestaan välein, ja sillan kautta pääsee yhä.
 */
function waitsAtIce(w: World, u: Unit): boolean {
  const a = u.active;
  if (!iceRisky(w) || a?.kind !== 'attack' || a.targetId === 0 || !onFoot(u) || onIce(w, u, u)) return false;
  const weapon = weaponOf(w, u);
  if (!weapon || weapon.look === 'melee') return false;
  const until = u.rejected.get(-a.targetId); // miinusmerkkinen tunnus = odotus jään reunalla
  if (until !== undefined && until > w.tick) return true;
  if (until !== undefined && !u.goal) plan(w, u, vec(a.points[a.leg])); // odotus päättyi: reitti katsotaan ennen kuin otetaan askeltakaan
  if (!u.goal || !(u.path.length > u.pathI ? u.path.slice(u.pathI, u.pathI + 3).some((t) => u.nav[t] === T.ICE) : onIce(w, u, u.goal))) return false;
  return awaitThaw(w, u);
}
const awaitThaw = (w: World, u: Unit): true => { if (u.active?.targetId) u.rejected.set(-u.active.targetId, w.tick + REJECT_TICKS); return true; };
const onIce = (w: World, u: Unit, p: Vec): boolean => u.nav[tileOf(p, w.mapSize)] === T.ICE;
/** Veisikö kohteen luo suunniteltu reitti ampujan maalta sulavalle jäälle. */
const overIce = (w: World, u: Unit): boolean =>
  iceRisky(w) && wayOf(u) === 'walk' && !onIce(w, u, u) && weaponOf(w, u)?.look !== 'melee' && (u.path.slice(u.pathI).some((t) => u.nav[t] === T.ICE) || (u.goal !== null && onIce(w, u, u.goal)));

/**
 * Väistääkö aseistettu laiva latauksen ajaksi: kohde ampuu lyhyemmältä etäisyydeltä, osuu laivaan ja on omalla kantamallaan.
 * Laiva perääntyy silloin vedessä ja palaa ampumaan, kun ase on taas valmis. Paikkansa pitävä ei väistä.
 */
function kites(w: World, u: Unit, t: Unit): boolean {
  if (t.team === u.team || u.cool <= 0 || u.rooted || !canKite(u.kind) || holding(u)) return false;
  const theirs = STATS[t.kind].weapon;
  if (!theirs || !canHit(theirs, u) || theirs.range >= rangeOf(w, u)) return false;
  return dist(u, t) <= theirs.range + 1;
}

// ---- Kentauri ----
// Ampuminen ei koskaan pysäytä kentauria: käskyn matkalla se ampuu ohi juostessaan, ja taistelussa se pysyy liikkuvan kohteen perässä
// ja juoksee pakoon lähitaistelijoita ampuen samalla.

/** Laukaus juostessa tulitilan mukaan lähimpään kantamalla olevaan. Ei muuta kulkua eikä kohdetta, eikä paljasta näkymätöntä. */
function passingShot(w: World, u: Unit): void {
  if (u.cool > 0 || cloaked(w, u) || (w.tick + u.id) % THINK_EVERY !== 0) return;
  const t = chooseTarget(w, u, undefined, stanceMode(u), rangeOf(w, u));
  if (t) strike(w, u, t);
}

/** Lähin lähitaistelija, jota kentauri väistää: aivan vieressä oleva tai kantamalla sen kimppuun käyvä. Valejoukko käy oikeasta. */
function chaserOf(w: World, u: Unit, alarm = rangeOf(w, u) - RIDE_ALARM): Unit | undefined {
  let best: Unit | undefined, bestD = alarm;
  for (const t of hostilesOf(w, u.team)) {
    if (Math.abs(t.x - u.x) > alarm || Math.abs(t.y - u.y) > alarm || t.dead || !hostile(u.team, t) || spared(u.team, t)) continue;
    const gun = STATS[t.looks && !t.unmasked ? t.looks : t.kind].weapon, d = dist(u, t);
    if (gun?.look !== 'melee' || d >= bestD || !canHit(gun, u) || !noticeable(w, t)) continue;
    if ((d > gun.range + RIDE_GAP || strikesOnOrder(t.kind)) && t.target !== u.id) continue; // rauhallista työläistä ei väistetä
    best = t; bestD = d;
  }
  return best;
}

/** Ajaako lähitaistelija kentauria takaa. Takaa-ajon raja tai tauko ei silloin käännä sitä takaisin vihollisen syliin. */
const pursued = (w: World, u: Unit): boolean => shootsRunning(u.kind) && !holding(u) && chaserOf(w, u, rangeOf(w, u) + RIDE_GAP) !== undefined;

/** Kentaurin liike, kun kohde on kantamalla: pois lähitaistelijan luota tai loittonevan kohteen mukana. Paikkansa pitävä ei liiku. */
function ride(w: World, u: Unit, t: Unit): void {
  if (u.rooted || holding(u)) return;
  const chaser = chaserOf(w, u);
  if (chaser) { backOff(w, u, chaser); return; }
  const dx = t.x - u.x, dy = t.y - u.y;
  if (t.mx * dx + t.my * dy <= 1e-6 || !lineClear(u.nav, u, t, wayOf(u))) return;
  steer(w, u, dist(u, t) > rangeOf(w, u) * 0.6 ? t : { x: u.x + t.mx, y: u.y + t.my }); // lähellä samaa vauhtia kohteen rinnalla
}

function strike(w: World, u: Unit, t: Unit | Building, weapon: Weapon = weaponOf(w, u)!): void {
  if (u.kind === 'fireShip') { explode(w, u, weapon === STATS.fireShip.shore); return; } // tulilaiva räjähtää kerran eikä lataa
  if (u.kind === 'powderCart') { detonate(w, u); return; } // märkä kärry odottaa vieressä
  if (u.cool > 0) return;
  u.cool = weapon.cooldown;
  u.cloakUntil = 0; // lyönti paljastaa
  if (u.kind === 'spy') exposeSpy(w, u);
  u.foughtAt = w.tick;
  const dive = diveOf(w, u, t);
  fire(w, u, u, weapon, damageOf(w, u) * auraOf(w, u) * dive, t, dive > 1);
}

function strikePoint(w: World, u: Unit, at: Vec): void {
  if (u.cool > 0) return;
  const weapon = groundGun(u.kind)!;
  u.cool = weapon.cooldown;
  u.cloakUntil = 0;
  u.foughtAt = w.tick;
  fireAt(w, u, u, weapon, damageOf(w, u) * auraOf(w, u), at);
}

/** Näkeekö yksikkö tai oma joukko/rakennus kohdepisteen. */
function canSeePoint(w: World, u: Unit, at: Vec): boolean {
  if (dist(u, at) <= unitSight(w, u.kind, u) - 0.5) return true;
  for (const f of w.units) if (f !== u && f.team === u.team && !f.dead && dist(f, at) <= unitSight(w, f.kind, f)) return true;
  for (const b of w.buildings) if (b.team === u.team && b.done && BUILDINGS[b.kind].light > 0 && dist(centreOf(b), at) <= buildingLight(w, b.kind, centreOf(b))) return true;
  return false;
}

/** Hyökkäys maapisteeseen: lähestyy ampumaetäisyydelle ja ampuu pistettä (katapultti ja pommittaja lopettavat, kun kohdepuu kaatuu). */
function groundAttackStep(w: World, u: Unit): boolean {
  const a = u.active!;
  if (a.leg < a.points.length - 1) return false;
  const weapon = groundGun(u.kind)!, d = dist(u, a.center);
  if (a.groundTree) {
    const tile = tileOf(a.center, w.mapSize);
    if ((d <= weapon.range || u.nav[tile] !== T.FOREST) && w.ground[u.team][tile] !== T.FOREST) {
      if (u.area?.groundTree) {
        u.area.skip.add(tile);
        if (continueAreaCombat(w, u)) return true;
        u.area = null;
      }
      u.active = null; u.post = vec(u); halt(u); u.stepDone = true;
      return false;
    }
  }
  if (u.target) disengage(u);
  if (u.siege) { u.siege = 0; u.spot = null; }
  if (d < weapon.minRange) { if (!u.rooted) backOff(w, u, a.center); return true; }
  // Lippulaiva avaa tulen täydeltä kantamalta pimeäänkin: muuten se purjehtisi ensin tornien eteen.
  const wantRange = STATS[u.kind].shore || canSeePoint(w, u, a.center) ? weapon.range : Math.min(weapon.range, unitSight(w, u.kind, u) - 0.5);
  if (d <= wantRange || (a.onsite && d <= weapon.range)) {
    a.onsite = true;
    if (u.goal) halt(u);
    strikePoint(w, u, a.center);
    return true;
  }
  if (u.rooted) return true;
  return false;
}

// ---- Laivojen maatykki ----
// Toinen ase (Stats.shore) osuu maalla oleviin ja rakennuksiin: lippulaivalla 16, hävittäjä-, ilmatorjunta- ja kuljetuslaivalla 3
// ruutua. Se ei itse liikuta laivaa: laiva ei lähde maakohteen perään eikä väistä sitä, ja matkalla se ampuu ohi ajaessaan. Vain
// hyökkäyskäsky pysäyttää laivan ampumaan ja ajaa lyhyen kantaman laivan rantaan. Laukausten väli on yhteinen tykkien kanssa, joten
// laiva ampuu kerrallaan vain jompaakumpaa. Tulilaivan "maatykki" on sen räjähdys, ja se tapahtuu rannassa vain käskystä.

/** Onko tulilaiva käsketty hyökkäämään maalle: hyökkäyskäskyn kohta on maalla eikä nimettyä kohdetta ole. */
export function sentAshore(w: World, u: Unit): boolean {
  const a = u.active;
  return a !== null && a.kind === 'attack' && a.targetId === 0 && onLand(w, a.center);
}
export const onLand = (w: World, p: Vec): boolean => !isSea(w.ground[0][tileOf(p, w.mapSize)]);

/** Näkeekö yksikön puoli kohteen juuri nyt: omassa tai yhteydessä olevan liittolaisen valossa, kuten pelaajan näkymässä. */
export function sideSees(w: World, u: Unit, t: Unit | Building): boolean {
  const gap = (from: Vec): number => (isBuilding(t) ? rectDist(from, t) : dist(from, t));
  const from = (r: number): number => (isBuilding(t) ? r : throughFog(w, r, t)); // sumu kätkee joukon, ei rakennusta
  if (gap(u) <= from(unitSight(w, u.kind, u))) return true;
  const b = w.players[u.master].belief;
  if (b) return b.lights.some((l) => gap(l) <= from(l.r));
  return w.units.some((f) => f.team === u.team && !f.dead && gap(f) <= from(unitSight(w, f.kind, f)))
    || w.buildings.some((o) => o.team === u.team && o.done && BUILDINGS[o.kind].light > 0 && gap(centreOf(o)) <= from(buildingLight(w, o.kind, centreOf(o))));
}

/** Voiko maatykki ampua kohdetta tästä: vihollinen, kantamalla ja näkyvissä. */
function shoreReaches(w: World, u: Unit, gun: Weapon, t: Unit | Building): boolean {
  if (isBuilding(t)) return t.team !== u.team && t.hp > 0 && rectDist(u, t) <= gun.range && sideSees(w, u, t);
  return dist(u, t) <= gun.range && hostile(u.team, t) && !spared(u.team, t) && noticeable(w, t) && canAim(gun, t) && sideSees(w, u, t);
}
const shoreTargetOf = (w: World, id: number): Unit | Building | undefined => (id === 0 ? undefined : w.byId.get(id) ?? w.buildings.find((b) => b.id === id && b.hp > 0));

/** Käskyssä nimetty maakohde: laiva pysähtyy heti, kun tykki yltää siihen, ja ampuu tulitilasta riippumatta. */
function namedShoreStep(w: World, u: Unit, gun: Weapon): boolean {
  const a = u.active;
  if (!a || a.targetId === 0 || (a.kind !== 'attack' && a.areaRadius === undefined)) return false;
  // Aluehyökkäyksessä laivat menevät lyhyen kantaman laivalla maakohteen edelle: se ei aja rantaan laivojen tulittaessa sitä.
  if (u.area && closesIn(gun) && STATS[u.kind].weapon && (u.target !== 0 || ((w.tick + u.id) % THINK_EVERY === 0 && chooseTarget(w, u, undefined)))) return false;
  const t = shoreTargetOf(w, a.targetId);
  if (!t) {
    // Kaukaa tuhottu kohde: laiva jää ampumapaikalleen eikä aja rantaan.
    if (u.shoreTarget === a.targetId) { u.shoreTarget = 0; a.points = [vec(u)]; a.leg = 0; a.onsite = true; }
    return false;
  }
  if (!shoreReaches(w, u, gun, t)) return closeIn(w, u, gun, t);
  if (u.target) disengage(u);
  if (u.goal) halt(u);
  u.spot = null; u.misses = 0;
  a.onsite = true;
  u.shoreTarget = t.id;
  strike(w, u, t, gun);
  return true;
}

/** Ajaako laiva käskystä rantaan, jotta maatykki yltää. Lippulaiva ampuu kaukaa eikä hae paikkaa. */
export const closesIn = (gun: Weapon): boolean => gun.range < ACQUIRE_RADIUS;

/** Lyhyen kantaman laiva hakee käsketylle maakohteelle ampumapaikan vedestä: ryhmästä vain osa mahtuu suoraan kohteen edustalle. */
function closeIn(w: World, u: Unit, gun: Weapon, t: Unit | Building): boolean {
  const a = u.active!;
  if (!closesIn(gun) || u.rooted || a.leg < a.points.length - 1 || (u.rejected.get(t.id) ?? 0) > w.tick) return false;
  if (isBuilding(t) ? t.team === u.team : !hostile(u.team, t) || spared(u.team, t) || !noticeable(w, t) || !canAim(gun, t)) return false;
  const at: Rect = isBuilding(t) ? t : { x: t.x, y: t.y, size: 0 };
  if ((!a.onsite && rectDist(u, at) > ACQUIRE_RADIUS) || !sideSees(w, u, t)) return false;
  if (!u.spot || rectDist(u.spot, at) > gun.range) u.spot = seaSpot(w, u, at, gun.range);
  if (!u.spot || u.misses >= SHORE_TRIES) { // vesi ei ulotu tarpeeksi lähelle
    u.spot = null; u.misses = 0;
    u.rejected.set(t.id, w.tick + REJECT_TICKS);
    if (u.goal) halt(u);
    return false;
  }
  if (u.target) disengage(u);
  a.onsite = true;
  if (u.goal !== u.spot) plan(w, u, u.spot);
  if (follow(w, u)) { halt(u); u.spot = null; u.misses++; }
  return true;
}

/** Vapaa maatulitus tulitilan mukaan. Palauttaa true, kun laiva pysähtyy ampumaan hyökkäysalueella olevaa kohdetta. */
function shoreStep(w: World, u: Unit, gun: Weapon): boolean {
  const mode = engageMode(u), a = u.active;
  const attacking = a !== null && a.leg === a.points.length - 1 && (a.kind === 'attack' || a.areaRadius !== undefined);
  const inside = (t: Unit | Building): boolean => attacking && (isBuilding(t) ? rectDist(a.center, t) : dist(a.center, t)) <= (a.areaRadius ?? ATTACK_AREA_RADIUS);
  const think = (w.tick + u.id) % THINK_EVERY === 0;
  const assist = think && mode === 'retaliate' && defendsOthers(u) ? attackersNear(w, u) : null;
  const allowed = (t: Unit | Building): boolean => inside(t) || u.kind !== 'fireShip' && (mode === 'any'
    || (mode === 'retaliate' && (t.id === u.shoreTarget || assist?.has(t.id) || (t.id === u.attacker && w.tick - u.attackedAt <= RETALIATE_TICKS))));
  let target = shoreTargetOf(w, u.shoreTarget);
  if (target && !(allowed(target) && shoreReaches(w, u, gun, target))) target = undefined;
  if ((mode !== 'none' || attacking) && think) target = chooseShoreTarget(w, u, gun, allowed, inside, target);
  u.shoreTarget = target?.id ?? 0;
  if (!target) return false;
  strike(w, u, target, gun);
  if (!inside(target)) return false;
  if (u.goal) halt(u);
  a!.onsite = true;
  return true;
}

/** Lähin sallittu kohde: ensin hyökkäysalueella olevat, sitten aseistetut joukot ja tornit, aseettomat ja muut rakennukset. Muuria ammutaan vain käskystä. */
function chooseShoreTarget(
  w: World, u: Unit, gun: Weapon, allowed: (t: Unit | Building) => boolean, inside: (t: Unit | Building) => boolean, current: Unit | Building | undefined,
): Unit | Building | undefined {
  const found: { t: Unit | Building; score: number }[] = [];
  const add = (t: Unit | Building, d: number, rank: number): void => {
    if (d <= gun.range && allowed(t)) found.push({ t, score: d + rank * 100 - (inside(t) ? 1000 : 0) - (t === current ? 3 : 0) });
  };
  for (const t of hostilesOf(w, u.team)) {
    if (Math.abs(t.x - u.x) <= gun.range && Math.abs(t.y - u.y) <= gun.range) add(t, dist(u, t), looksArmed(t) ? 0 : 1);
  }
  for (const b of hostileBuildingsOf(w, u.team)) {
    if (!isWall(b)) add(b, rectDist(u, b), b.done && TOWERS[b.kind] ? 0 : 2);
  }
  found.sort((x, y) => x.score - y.score || x.t.id - y.t.id);
  return found.find((f) => shoreReaches(w, u, gun, f.t))?.t; // näkyvyys on kallein tarkistus, joten se tehdään vasta järjestyksessä
}

// ---- Oman puolen kohteen tuhoaminen ----

/**
 * Käsky tuhota oman puolen joukko tai rakennus. Matkalla taistellaan kuten muutenkin (null = tavalliset säännöt), perillä lyödään vain
 * käskettyä kohdetta. Vaihe päättyy, kun kohde on tuhoutunut, kadonnut näkyvistä tai suojattu, tai kun ase ei osu siihen.
 */
function razeStep(w: World, u: Unit, weapon: Weapon | null, shore: Weapon | null): boolean | null {
  const a = u.active!;
  if (a.leg < a.points.length - 1) return null;
  const t = razeTarget(w, u);
  if (!t) return a.onsite ? endRaze(u) : null;
  const hits = (gun: Weapon): boolean => (isBuilding(t) ? hitsBuildings(gun) : canHit(gun, t) && (u.kind !== 'fireShip' || gun === shore || isShip(t.kind)));
  const gap = isBuilding(t) ? rectDist(u, t) : dist(u, t);
  if (shore && hits(shore)) { // maatykki ei liikuta laivaa kohteen perään
    if (gap > shore.range || !sideSees(w, u, t)) return a.onsite ? endRaze(u) : null;
    if (u.target) disengage(u);
    if (u.goal) halt(u);
    a.onsite = true;
    u.shoreTarget = t.id;
    strike(w, u, t, shore);
    return true;
  }
  if (!weapon || !hits(weapon)) return endRaze(u);
  if (!a.onsite && gap > Math.max(ACQUIRE_RADIUS, weapon.range)) return null;
  if (isBuilding(t)) {
    a.onsite = true;
    if (u.target) disengage(u);
    return siegeStep(w, u, t);
  }
  if (!canSee(w, u, t)) return a.onsite ? endRaze(u) : null;
  a.onsite = true;
  if (u.siege) { u.siege = 0; u.spot = null; }
  u.shoreTarget = 0; u.engageFrom = null;
  u.target = t.id;
  if (gap < weapon.minRange) { backOff(w, u, t); return true; }
  approachAndStrike(w, u, t);
  return u.target !== 0 || endRaze(u); // kohteen luo ei pääse
}

function endRaze(u: Unit): false {
  u.active = null; u.target = 0; u.siege = 0; u.shoreTarget = 0; u.engageFrom = null; u.spot = null;
  u.post = vec(u);
  halt(u);
  u.stepDone = true;
  return false;
}

// ---- Klikattu kohde ----
// Pelaaja käski hyökätä tiettyyn vihollisjoukkoon tai -rakennukseen. Matkalla muihin ei tartuta, rakennusta lyödään ennen sen
// ympärillä olevia joukkoja, ja joukon perässä pysytään niin kauan kuin oma puoli näkee sen, takaa-ajon rajasta välittämättä.
// Näkyvistä kadonneen viimeiselle tunnetulle paikalle mennään, ja siellä taistellaan tavallisin säännöin, kuten kohteen kaaduttuakin.

const CHASE_SHIFT = 2; // näin paljon liikkunut kohde siirtää määränpäätä, ja näin lähempää kantamaa kohteen kimppuun käydään suoraan

/** Hyökkäyskäskyssä nimetty vihollinen, johon yksikön ase pystyy. Aluekäskyn itse valitsemat kohteet ja maatykin kohteet eivät kuulu tähän,
 *  eikä harjoitusvihollisen (enemy.ts) aalto: se nimeää päärakennuksen vain suunnaksi ja taistelee puolustajia vastaan matkalla. */
function namedFoe(w: World, u: Unit, weapon: Weapon, shore: Weapon | null): Unit | Building | undefined {
  const a = u.active;
  if (!a || a.kind !== 'attack' || a.targetId === 0 || a.areaRadius !== undefined || a.own || a.ground) return undefined;
  if (w.players[u.master].control === 'script') return undefined;
  const t = w.byId.get(a.targetId);
  if (t) {
    if (t.dead || t.safe || !hostile(u.team, t) || spared(u.team, t) || !aimsAt(u, weapon, t) || (shore && canAim(shore, t))) return undefined;
    return t;
  }
  const b = w.buildings.find((o) => o.id === a.targetId && o.team !== u.team && o.hp > 0);
  return b && hitsBuildings(weapon) && !(shore && hitsBuildings(shore)) ? b : undefined;
}

/** Klikatun kohteen kimppuun. null = tavalliset säännöt (kohde kaatui, katosi näkyvistä tai sen luo ei päässyt). */
function namedStep(w: World, u: Unit, weapon: Weapon, shore: Weapon | null): boolean | null {
  const t = namedFoe(w, u, weapon, shore);
  if (!t) stayAcross(w, u, weapon);
  if (!t || (u.rejected.get(t.id) ?? 0) > w.tick) return null;
  const a = u.active!, last = a.leg === a.points.length - 1;
  const near = Math.max(ACQUIRE_RADIUS, weapon.range) + CHASE_SHIFT;
  if (isBuilding(t)) {
    if (!last) return passBy(w, u);
    if (!a.onsite && rectDist(u, t) > near) return goesToShoot(w, u, a, (p) => rectDist(p, t), weapon.range, centreOf(t), t.size) || passBy(w, u);
    if (fightsBack(w, u, weapon, near)) return null; // lyöjä ensin tavallisin säännöin, sitten takaisin rakennukseen
    if (u.target) disengage(u);
    u.shoreTarget = 0;
    a.onsite = true;
    return siegeStep(w, u, t) || null;
  }
  const toShoot = (reach: number): boolean => goesToShoot(w, u, a, (p) => dist(p, a.center), reach);
  if (!seesNamed(w, u, a, t)) { // viimeiselle tunnetulle paikalle muista välittämättä
    if (last && toShoot(Math.min(weapon.range, sightTo(w, u, a.center)))) return true;
    return a.onsite ? null : passBy(w, u);
  }
  if (!last) return passBy(w, u);
  if (a.seenAt === w.tick) chaseTo(w, u, a, t);
  const gap = dist(u, t);
  if (gap > near && !(gap <= weapon.range + SHOT_SEARCH && aimsAcross(w, u, t, gap, weapon.range))) return toShoot(weapon.range) || passBy(w, u);
  if (gap <= near) aimsAcross(w, u, t, gap, weapon.range); // jo lähellä, mutta matkalla sillalle
  a.onsite = true;
  if (u.siege) { u.siege = 0; u.spot = null; }
  u.shoreTarget = 0; u.engageFrom = null;
  u.target = t.id;
  if (gap < weapon.minRange) { if (!u.rooted) backOff(w, u, t); return true; }
  approachAndStrike(w, u, t);
  return true;
}

/** Joen yli ammuttu kohde kaatui: ampuja jää omalle puolelleen eikä lähde kiertämään sen paikalle. Käsky päättyy tähän ja jono jatkuu. */
function stayAcross(w: World, u: Unit, weapon: Weapon): void {
  const a = u.active;
  if (!a || a.kind !== 'attack' || !a.onsite || a.targetId === 0 || a.leg !== a.points.length - 1 || weapon.look === 'melee' || wayOf(u) !== 'walk') return;
  // Vain kohteen nähnyt tietää sen kaatuneen.
  if (u.siege !== a.targetId && (a.seenAt === undefined || w.tick - a.seenAt > THINK_EVERY)) return;
  if (w.byId.get(a.targetId)?.dead === false || w.buildings.some((o) => o.id === a.targetId && o.hp > 0)) return;
  delete a.seenAt;
  const goal = a.points[a.leg], path = findPath(u.nav, u, goal);
  if (path.length <= dist(u, goal) + ROUNDABOUT && (path.length === 0 ? tileOf(u, w.mapSize) : path[path.length - 1]) === tileOf(goal, w.mapSize)) return;
  a.center = vec(u); a.dest = vec(u); a.points = [vec(u)]; a.leg = 0; a.arrivedAt = 0;
  delete a.march;
  u.target = 0; u.siege = 0; u.spot = null; u.engageFrom = null;
  halt(u);
}

/** Lyökö yksikköä juuri nyt vihollinen, johon se pystyy ja joka on lähellä. Klikatun rakennuksen piirittäjä vastaa sille. */
function fightsBack(w: World, u: Unit, weapon: Weapon, near: number): boolean {
  if (u.attacker === 0 || w.tick - u.attackedAt > RETALIATE_TICKS) return false;
  const by = w.byId.get(u.attacker);
  return by !== undefined && !by.dead && hostile(u.team, by) && !spared(u.team, by) && noticeable(w, by) && aimsAt(u, weapon, by) && dist(u, by) <= near;
}

/** Matkalla klikatun kohteen luo: ei pysähdytä muiden takia, mutta kentauri ampuu ohi juostessaan. */
function passBy(w: World, u: Unit): false {
  if (u.target) disengage(u);
  if (u.siege) { u.siege = 0; u.spot = null; }
  u.shoreTarget = 0;
  if (shootsRunning(u.kind)) passingShot(w, u);
  return false;
}

/** Näkeekö yksikkö, lähellä oleva oma tai pelaajan näkymä klikatun joukon. Tarkistetaan harvakseltaan, joten tulos pidetään käskyssä. */
function seesNamed(w: World, u: Unit, a: ActiveOrder, t: Unit): boolean {
  if (a.seenAt === undefined || (w.tick + u.id) % THINK_EVERY === 0) {
    if ((noticeable(w, t) || namedTree(u, t)) && (canSee(w, u, t) || sideSees(w, u, t))) a.seenAt = w.tick;
    else a.seenAt ??= -THINK_EVERY;
  }
  return w.tick - a.seenAt < THINK_EVERY;
}

/** Liikkunut kohde siirtää määränpään: oma paikka siirtyy muodostelmassa samalla tavalla, tai kohteen kohdalle, jos sinne ei pääse. */
function chaseTo(w: World, u: Unit, a: ActiveOrder, t: Unit): void {
  const dx = t.x - a.center.x, dy = t.y - a.center.y;
  if (dx * dx + dy * dy <= CHASE_SHIFT * CHASE_SHIFT) return;
  a.center = vec(t);
  const N = w.mapSize, way = wayOf(u), i = a.points.length - 1;
  const open = (p: Vec): boolean => walkable(u.nav, Math.floor(p.x), Math.floor(p.y), way);
  const moved = { x: Math.max(0.5, Math.min(N - 0.5, a.points[i].x + dx)), y: Math.max(0.5, Math.min(N - 0.5, a.points[i].y + dy)) };
  const spot = open(moved) ? moved : open(t) ? vec(t) : null;
  if (!spot) return;
  a.points[i] = spot;
  a.dest = vec(spot);
  a.arrivedAt = 0;
  delete a.aimed;
  delete a.march; // takaa-ajossa kukin juoksee omaa vauhtiaan
}

// ---- Rakennusten kimppuun ----
// Vain hyökkäyskäskyllä, ja vain kun lähellä ei ole muuta lyötävää.

const isWall = (b: Building): boolean => b.kind === 'wall' || b.kind === 'gate';

/** Hyökkäyskäskyssä nimetty rakennus, kun ollaan jo alueella tai se on kantamalla. */
function orderedBuilding(w: World, u: Unit): Building | undefined {
  const a = u.active;
  if (!a || a.kind !== 'attack' || a.targetId === 0) return undefined;
  const b = w.buildings.find((o) => o.id === a.targetId && o.team !== u.team && o.hp > 0);
  return b && (a.onsite || rectDist(u, b) <= rangeOf(w, u)) ? b : undefined;
}

function siegeStep(w: World, u: Unit, prime: Building | undefined): boolean {
  if (u.rooted) return false;
  if (!hitsBuildings(weaponOf(w, u)!)) { // ilmatorjunta ei lyö rakennuksia
    if (u.siege) { u.siege = 0; u.spot = null; halt(u); }
    return false;
  }
  if (!prime && (!u.active || u.active.kind !== 'attack')) {
    if (u.siege) { u.siege = 0; u.spot = null; halt(u); }
    return false;
  }
  let b = prime ?? (u.siege ? w.buildings.find((o) => o.id === u.siege && o.hp > 0) : undefined);
  if (b ? b.id !== u.siege : u.siege !== 0 || (w.tick + u.id) % THINK_EVERY === 0) {
    if (!b && u.active?.kind === 'attack') b = chooseBuilding(w, u);
    if (b || u.siege) { halt(u); u.spot = null; }
    u.siege = b ? b.id : 0;
  }
  if (!b) return false;
  const weapon = weaponOf(w, u)!, d = rectDist(u, b);
  if (d < weapon.minRange) { backOff(w, u, centreOf(b)); return true; }
  if (d <= weapon.range) {
    if (u.goal) halt(u);
    u.spot ??= vec(u);
    strike(w, u, b);
    return true;
  }
  // Jokainen hakee oman paikkansa seinän vierestä. Taistelulaiva hakee vesiruudun kantamansa sisältä.
  if (!u.spot || rectDist(u.spot, b) > weapon.range) u.spot = isShip(u.kind) ? seaSpot(w, u, b, weapon.range) : ringSpot(w, u, b);
  if (!u.spot) { u.siege = 0; return false; }
  if (u.goal !== u.spot) {
    plan(w, u, u.spot);
    const aim = roundabout(u, d) ? shotSpot(w, u, (p) => rectDist(p, b), weapon.range) : null;
    if (aim) { u.spot = aim; plan(w, u, aim); }
    if (overIce(w, u)) { awaitThaw(w, u); u.siege = 0; u.spot = null; halt(u); return false; }
  }
  if (follow(w, u) && !(wayOf(u) === 'walk' && inch(w, u))) { halt(u); u.spot = null; u.misses = (u.misses + 1) % 8; }
  return true;
}

const TURNS = [[1, 0], [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2], [0, 1], [0, -1]]; // suoraan poispäin, vinoon, sivulle

/** Liian lähellä kohdetta oleva katapultti peruuttaa ensimmäiseen vapaaseen suuntaan. Laiva peruuttaa vedessä. */
function backOff(w: World, u: Unit, c: Vec): void {
  const d = dist(u, c), x = d > 1e-6 ? (u.x - c.x) / d : 1, y = d > 1e-6 ? (u.y - c.y) / d : 0;
  if (u.goal) halt(u);
  u.spot = null;
  const way = wayOf(u), mined = way === 'sail' ? roughFor(w, u) : null;
  for (const [cos, sin] of TURNS) {
    const to = { x: u.x + (x * cos - y * sin) * 1.5, y: u.y + (x * sin + y * cos) * 1.5 };
    if (lineClear(u.nav, u, to, way, way !== 'sail' && u.nav[tileOf(u, w.mapSize)] !== T.ICE, mined)) { steer(w, u, to); return; }
  }
}

function chooseBuilding(w: World, u: Unit): Building | undefined {
  const a = u.active!;
  const ordered = orderedBuilding(w, u);
  if (ordered) return ordered;
  const blds = hostileBuildingsOf(w, u.team);
  if (blds.length === 0) return undefined;
  const mode = engageMode(u), reach = mode !== 'any' ? -1 : holding(u) ? rangeOf(w, u) : ACQUIRE_RADIUS;
  const areaR = a.areaRadius ?? ATTACK_AREA_RADIUS;
  let spreadSiege: Map<number, number> | null = null;
  if (a.areaRadius !== undefined) {
    spreadSiege = new Map();
    for (let i = 0; i < w.units.length; i++) {
      const o = w.units[i];
      if (o !== u && !o.dead && o.team === u.team && o.siege !== 0) {
        spreadSiege.set(o.siege, (spreadSiege.get(o.siege) ?? 0) + 1);
      }
    }
  }
  let best: Building | undefined, bestD = Infinity;
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (b.hp <= 0) continue;
    const inside = rectDist(a.center, b);
    if (isWall(b) && inside > (a.areaRadius !== undefined ? areaR : WALL_AIMED)) continue;
    const d = rectDist(u, b);
    if (!(a.onsite && inside <= areaR) && d > reach) continue;
    const score = d + (a.areaRadius !== undefined && isWall(b) ? 8 : 0) + (spreadSiege ? (spreadSiege.get(b.id) ?? 0) * 6 : 0);
    if (score < bestD) { best = b; bestD = score; }
  }
  return best;
}

// ---- Tornit ----

/** Käskee oman valmiin tykkitornin ampumaan maapistettä kantamansa sisällä, tai null = palaa automaattiseen tulitukseen.
 *  Puuruutuun tähdätessä torni lopettaa, kun puu kaatuu, kuten katapultti. Palauttaa true, jos käsky meni perille. */
export function aimTower(w: World, owner: PlayerId, buildingId: number, at: Vec | null): boolean {
  const b = w.buildings.find((o) => o.id === buildingId && o.owner === owner && o.hp > 0);
  if (!b || !b.done || !canAimTower(b.kind)) return false;
  if (at === null) { delete b.aim; return true; }
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return false;
  const N = w.mapSize, p = { x: Math.min(N - 0.5, Math.max(0.5, at.x)), y: Math.min(N - 0.5, Math.max(0.5, at.y)) };
  if (dist(centreOf(b), p) > TOWERS[b.kind]!.range + 1e-6) return false;
  b.aim = { at: p, tree: w.ground[b.team][tileOf(p, N)] === T.FOREST };
  b.target = 0;
  return true;
}

/** Kätkeekö loitsittu sumu kohteen tornilta: torni on sumussa tai ampuisi sumuun, eikä mikään oma näe kohdetta. Muuten torni ampuu koko kantamalleen. */
function fogBlinds(w: World, b: Building, at: Vec, t: Unit): boolean {
  if (w.spellAreas.length === 0 || (!soaked(w, at) && !soaked(w, t))) return false;
  return !w.units.some((f) => f.team === b.team && !f.dead && dist(f, t) <= sightTo(w, f, t))
    && !w.buildings.some((o) => o.team === b.team && o.done && BUILDINGS[o.kind].light > 0 && dist(centreOf(o), t) <= lightTo(w, o.kind, centreOf(o), t));
}

/** Tornit valitsevat kohteensa kuten fire at will -joukko. Päivitettävä torni ei ammu. Tykkitorni, jolle on käsketty maapiste, ampuu vain sitä. */
export function stepTowers(w: World): void {
  const blds = w.buildings;
  for (let bi = 0; bi < blds.length; bi++) {
    const b = blds[bi];
    const weapon = TOWERS[b.kind];
    if (!weapon || !b.done || b.hp <= 0) continue;
    if (b.cool > 0) b.cool--;
    if (b.queue.length > 0 && isBuildingUpgrade(b.queue[0].kind)) { b.target = 0; continue; }
    if (b.aim?.tree && w.ground[b.team][tileOf(b.aim.at, w.mapSize)] !== T.FOREST) delete b.aim; // puu kaatui: takaisin automaattiin
    if (b.cool > 0) continue;
    const at = centreOf(b);
    if (b.aim) {
      b.target = 0;
      b.cool = weapon.cooldown;
      fireAt(w, b, at, weapon, 1, b.aim.at);
      continue;
    }
    const ax = at.x, ay = at.y, range = weapon.range, range2 = range * range;
    const ok = (t: Unit): boolean => {
      if (t.dead || t.safe || !hostile(b.team, t) || spared(b.team, t)) return false;
      const dx = t.x - ax, dy = t.y - ay;
      return dx * dx + dy * dy <= range2 && noticeable(w, t) && canAim(weapon, t) && !fogBlinds(w, b, at, t);
    };
    let target = b.target ? w.byId.get(b.target) : undefined;
    if (!target || !ok(target) || !looksArmed(target)) {
      target = undefined;
      let best = Infinity;
      const foes = hostilesOf(w, b.team);
      for (let i = 0; i < foes.length; i++) {
        const t = foes[i];
        const dx = t.x - ax, dy = t.y - ay;
        const d2 = dx * dx + dy * dy;
        if (d2 > range2 || t.dead || t.safe || !hostile(b.team, t) || spared(b.team, t) || !noticeable(w, t) || !canAim(weapon, t) || fogBlinds(w, b, at, t)) continue;
        const score = Math.sqrt(d2) + (looksArmed(t) ? 0 : 100);
        if (score < best) { best = score; target = t; }
      }
    }
    b.target = target?.id ?? 0;
    if (!target) continue;
    b.cool = weapon.cooldown;
    fire(w, b, at, weapon, 1, target);
  }
}
