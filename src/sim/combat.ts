// Taistelu: milloin yksikkö tarttuu viholliseen, kenen kimppuun se käy ja miten lyönti osuu.
import { buildingLight, unitSight } from './climate';
import { BUILDINGS, isBuildingUpgrade } from './data';
import { followLeader } from './follow';
import { findPath, lineClear } from './path';
import { ATTACK_AREA_RADIUS, T, TPS, mapSizeOf, type Vec } from './types';
import { STATS, TOWERS, isArmed, sketches, wayOf } from './units';
import { follow, halt, plan, steer } from './movement';
import { centreOf, rectDist, ringSpot } from './places';
import { digAttack } from './special';
import { canAim, fire, fireAt, looksArmed, noticeable } from './weapons';
import { dist, hostile, spared, tileOf, veiled, vec, type Building, type Unit, type World } from './world';

const ACQUIRE_RADIUS = 6;             // fire at will huomaa tätä lähempänä olevat, pitkän kantaman ase kantamansa päästä
const ASSIST_RADIUS = 5;              // näin lähellä olevaa omaa autetaan
const ASSIST_REACH = 11;              // auttaja ei lähde tätä kauempana olevan perään
const ASSIST_TICKS = 2 * TPS;
const RETALIATE_TICKS = 4 * TPS;      // lyöjä muistetaan näin kauan
const LEASH = 9;
const GUARD_LEASH = 12;               // vartija ei aja vihollista tätä kauemmaksi suojeltavastaan
const PAUSE_TICKS = 2 * TPS;          // tauko katkenneen takaa-ajon jälkeen
const PAUSE_REACH = 2;                // tauon aikana vastataan vain viereisille
const REJECT_TICKS = 3 * TPS;         // saavuttamatonta kohdetta ei yritetä heti uudestaan
const MAX_CHASE_PATH = 16;
const THINK_EVERY = 5;
const WALL_AIMED = 1.5;               // muuriin koskee vain käsky, joka osoittaa sitä

type Mode = 'any' | 'retaliate' | 'none';

/** Käskyn voimakkuus, käytöstila ja fight yhdessä: saako taistella nyt. */
export function engageMode(u: Unit): Mode {
  const travelling = u.active !== null && !u.active.onsite;
  const strength = travelling ? u.active!.strength : u.current?.kind === 'follow' ? u.current.strength : 1;
  if (strength === 3) return 'none';
  if (u.fight) return 'any';
  if (strength === 2) return 'none';
  if (travelling && u.active!.kind === 'move' && !u.active!.home) return 'none';
  return u.stance === 'fireAtWill' ? 'any' : u.stance === 'whenAttacked' ? 'retaliate' : 'none';
}

const inArea = (u: Unit, t: Unit, slack: number): boolean =>
  u.active !== null && u.active.onsite && dist(t, u.active.center) <= ATTACK_AREA_RADIUS + slack;

/** Näkeekö yksikkö tai lähellä oleva oma joukko/rakennus kohteen. */
export function canSee(w: World, u: Unit, t: Unit): boolean {
  if (dist(u, t) <= unitSight(w, u.kind)) return true;
  for (const f of w.units) if (f.team === u.team && f !== u && dist(f, t) <= unitSight(w, f.kind) && dist(f, u) <= 10 && !(sketches(f.kind) && veiled(w, t))) return true;
  for (const b of w.buildings) {
    if (b.team !== u.team || !b.done || BUILDINGS[b.kind].light === 0) continue;
    const c = centreOf(b), r = buildingLight(w, b.kind);
    if (dist(c, t) <= r && dist(c, u) <= Math.max(10, r)) return true;
  }
  return false;
}

/** Hoitaa taistelun tälle askeleelle. Palauttaa true, jos yksikkö taistelee eikä siksi jatka matkaa. */
export function fightStep(w: World, u: Unit): boolean {
  if (u.cool > 0) u.cool--;
  if (!isArmed(u.kind)) return false;
  if (u.burrowed) return digAttack(w, u);
  const a = u.active;
  if (a?.ground) return groundAttackStep(w, u);
  if (a && a.kind === 'attack' && !a.onsite && a.leg === a.points.length - 1 && dist(u, a.center) <= ATTACK_AREA_RADIUS) a.onsite = true;

  // Katapultti ja jätti käyvät ensin käsketyn rakennuksen kimppuun.
  const prime = STATS[u.kind].weapon!.building > 1 ? orderedBuilding(w, u) : undefined;
  if (prime) {
    if (u.target) disengage(u);
    return siegeStep(w, u, prime);
  }
  const leader = followLeader(w, u);
  let target = u.target ? w.byId.get(u.target) : undefined;
  const sees = (t: Unit): boolean => canSee(w, u, t) || (leader !== undefined && dist(u, leader) <= GUARD_LEASH && canSee(w, leader, t));
  const alerted = (t: Unit): boolean => {
    if (t.id === u.attacker && w.tick - u.attackedAt <= RETALIATE_TICKS) return true;
    if (t.target) {
      const v = w.byId.get(t.target);
      if (v && v.team === u.team && w.tick - v.attackedAt <= ASSIST_TICKS && dist(v, u) <= ASSIST_RADIUS) return true;
    }
    if (t.siege) {
      const b = w.buildings.find((o) => o.id === t.siege);
      if (b && b.team === u.team && w.tick - b.attackedAt <= ASSIST_TICKS && rectDist(u, b) <= ASSIST_RADIUS) return true;
    }
    return false;
  };
  if (target && (!hostile(u.team, target) || spared(u.team, target) || !noticeable(w, target) || !canAim(STATS[u.kind].weapon!, target) || dist(u, target) < STATS[u.kind].weapon!.minRange || (!sees(target) && !alerted(target)))) target = undefined;
  if (u.target && !target) u.target = 0;

  // Takaa-ajon raja. Vartija pysyy suojeltavansa lähellä; hyökkäysalueella taistellaan niin kauan kuin kohde on alueella.
  if (target && leader) {
    if (dist(u, leader) > GUARD_LEASH && dist(target, leader) > GUARD_LEASH) {
      u.pauseUntil = w.tick + PAUSE_TICKS;
      disengage(u);
      target = undefined;
    } else {
      u.engageFrom = vec(leader);
    }
  } else if (target && u.engageFrom && dist(u, u.engageFrom) > LEASH && !inArea(u, target, 1.5)) {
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
    const guardSiege = leader && leader.siege && engageMode(u) !== 'none' && dist(u, leader) <= GUARD_LEASH
      ? w.buildings.find((o) => o.id === leader.siege && o.team !== u.team && o.hp > 0)
      : undefined;
    return siegeStep(w, u, guardSiege);
  }
  if (u.siege) { u.siege = 0; u.spot = null; }
  approachAndStrike(w, u, target);
  return u.target !== 0;
}

function disengage(u: Unit): void {
  u.target = 0; u.engageFrom = null;
  halt(u);
}

/** Paras kohde säännöillä, jotka ovat nyt voimassa. Nykyinen pidetään, ellei selvästi parempaa ole. */
function chooseTarget(w: World, u: Unit, current: Unit | undefined): Unit | undefined {
  const mode = engageMode(u);
  const onsite = u.active !== null && u.active.onsite;
  if (mode === 'none' && !onsite) return undefined;
  const paused = w.tick < u.pauseUntil;
  const weapon = STATS[u.kind].weapon!, range = weapon.range;
  const acquire = Math.max(ACQUIRE_RADIUS, range);
  const leader = followLeader(w, u);
  const leaderNear = leader !== undefined && dist(u, leader) <= GUARD_LEASH;
  const leaderThreat = leaderNear && w.tick - leader.attackedAt <= RETALIATE_TICKS ? leader.attacker : 0;
  const leaderTarget = leaderNear ? leader.target : 0;
  // Muualla kuin hyökkäysalueella kaukaisempi ei kelpaa millään säännöllä.
  const maxReach = u.rooted ? range : paused ? PAUSE_REACH : onsite ? Infinity : Math.max(acquire, ASSIST_REACH, leaderNear ? GUARD_LEASH : 0);

  let assist: Set<number> | null = null;
  if (mode === 'any') {
    for (const f of w.units) {
      if (f.team === u.team && w.tick - f.attackedAt <= ASSIST_TICKS && dist(f, u) <= ASSIST_RADIUS) (assist ??= new Set()).add(f.attacker);
    }
    for (const b of w.buildings) if (b.team === u.team && w.tick - b.attackedAt <= ASSIST_TICKS && rectDist(u, b) <= ASSIST_RADIUS) (assist ??= new Set()).add(b.attacker);
  }
  const sight = unitSight(w, u.kind);
  const candidates: { t: Unit; score: number }[] = [];
  for (const t of w.units) {
    if (!hostile(u.team, t) || spared(u.team, t)) continue;
    const dx = u.x - t.x, dy = u.y - t.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d > maxReach || d < weapon.minRange || !noticeable(w, t) || !canAim(weapon, t)) continue;
    const provoked = t.id === u.attacker && w.tick - u.attackedAt <= RETALIATE_TICKS && d <= ASSIST_REACH;
    const guardCall = leaderNear && (t.id === leaderThreat || t.id === leaderTarget) && (d <= ASSIST_REACH || dist(leader, t) <= ASSIST_REACH)
      && (canSee(w, u, t) || canSee(w, leader, t));
    const guardNear = leaderNear && mode === 'any' && dist(leader, t) <= acquire && (canSee(w, u, t) || canSee(w, leader, t));
    const inAcquire = d <= acquire && (d <= sight || canSee(w, u, t));
    const allowed =
      (onsite && inArea(u, t, t === current ? 1.5 : 0) && (d <= sight || canSee(w, u, t))) ||
      (onsite && t.id === u.active!.targetId && inArea(u, t, 3) && (d <= sight || canSee(w, u, t))) ||
      (mode === 'any' && (inAcquire || provoked || guardCall || guardNear || (d <= ASSIST_REACH && assist !== null && assist.has(t.id)))) ||
      (mode === 'retaliate' && (provoked || guardCall || (t === current && d <= range)));
    if (!allowed) continue;
    const until = u.rejected.get(t.id);
    if (until !== undefined && d > range) { if (until > w.tick) continue; u.rejected.delete(t.id); }
    let score = d;
    if (!looksArmed(t)) {
      // Rakennus, jota jo lyödään, kiinnostaa enemmän kuin kauempana juokseva aseeton.
      if (u.siege && d > range + 1) continue;
      score += 100;
    }
    if (t === current) score -= d <= range ? 3 : 1.5;
    if (leaderNear && t.id === leaderThreat) score -= 50;
    else if (leaderNear && t.id === leaderTarget) score -= 40;
    if (onsite && t.id === u.active!.targetId) score -= 1000;
    candidates.push({ t, score });
  }
  candidates.sort((x, y) => x.score - y.score || x.t.id - y.t.id);
  for (let i = 0; i < candidates.length && i < 3; i++) {
    const t = candidates[i].t;
    if (t === current || reachable(u, t)) return t;
    u.rejected.set(t.id, w.tick + REJECT_TICKS);
  }
  return undefined;
}

/** Pääseekö kohteen luo järkevää reittiä (ei esimerkiksi joen yli kaukaa kiertäen). */
function reachable(u: Unit, t: Unit): boolean {
  const range = STATS[u.kind].range;
  if (dist(u, t) <= range) return true;
  if (u.rooted) return false;
  const way = wayOf(u), N = mapSizeOf(u.nav);
  const avoidIce = u.nav[tileOf(u, N)] !== T.ICE && u.nav[tileOf(t, N)] !== T.ICE;
  if (lineClear(u.nav, u, t, way, avoidIce)) return true;
  const path = findPath(u.nav, u, t, way);
  if (path.length === 0) return false;
  for (let i = 0; i < path.length && i < MAX_CHASE_PATH; i++) {
    if (dist(tileCentre(path[i], N), t) <= range) return true;
  }
  return false;
}
const tileCentre = (t: number, N: number): Vec => ({ x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 });

function approachAndStrike(w: World, u: Unit, t: Unit): void {
  if (dist(u, t) <= STATS[u.kind].range) {
    if (u.goal) halt(u);
    strike(w, u, t);
    return;
  }
  if (u.rooted) return;
  const N = w.mapSize, avoidIce = u.nav[tileOf(u, N)] !== T.ICE && u.nav[tileOf(t, N)] !== T.ICE;
  if (lineClear(u.nav, u, t, wayOf(u), avoidIce)) {
    if (u.goal) halt(u);
    steer(w, u, t);
    return;
  }
  if (!u.goal || dist(u.goal, t) > 1.5) plan(w, u, vec(t));
  if (follow(w, u)) { // polku loppui, mutta kohde ei ole kantamalla
    u.rejected.set(t.id, w.tick + REJECT_TICKS);
    u.target = 0;
    halt(u);
  }
}

function strike(w: World, u: Unit, t: Unit | Building): void {
  if (u.cool > 0) return;
  const weapon = STATS[u.kind].weapon!;
  u.cool = weapon.cooldown;
  u.cloakUntil = 0; // lyönti paljastaa
  fire(w, u, u, weapon, w.players[u.owner].power[u.kind].damage, t);
}

function strikePoint(w: World, u: Unit, at: Vec): void {
  if (u.cool > 0) return;
  const weapon = STATS[u.kind].weapon!;
  u.cool = weapon.cooldown;
  u.cloakUntil = 0;
  fireAt(w, u, u, weapon, w.players[u.owner].power[u.kind].damage, at);
}

/** Näkeekö yksikkö tai oma joukko/rakennus kohdepisteen. */
function canSeePoint(w: World, u: Unit, at: Vec): boolean {
  if (dist(u, at) <= unitSight(w, u.kind) - 0.5) return true;
  for (const f of w.units) if (f !== u && f.team === u.team && !f.dead && dist(f, at) <= unitSight(w, f.kind)) return true;
  for (const b of w.buildings) if (b.team === u.team && b.done && BUILDINGS[b.kind].light > 0 && dist(centreOf(b), at) <= buildingLight(w, b.kind)) return true;
  return false;
}

/** Hyökkäys maapisteeseen: lähestyy ampumaetäisyydelle ja ampuu pistettä (katapultti lopettaa, kun kohdepuu kaatuu). */
function groundAttackStep(w: World, u: Unit): boolean {
  const a = u.active!;
  if (a.leg < a.points.length - 1) return false;
  const weapon = STATS[u.kind].weapon!, d = dist(u, a.center);
  if (a.groundTree) {
    const tile = tileOf(a.center, w.mapSize);
    if ((d <= weapon.range || u.nav[tile] !== T.FOREST) && w.ground[u.team][tile] !== T.FOREST) {
      u.active = null; u.post = vec(u); halt(u); u.stepDone = true;
      return false;
    }
  }
  if (u.target) disengage(u);
  if (u.siege) { u.siege = 0; u.spot = null; }
  if (d < weapon.minRange) { if (!u.rooted) backOff(w, u, a.center); return true; }
  const wantRange = canSeePoint(w, u, a.center) ? weapon.range : Math.min(weapon.range, unitSight(w, u.kind) - 0.5);
  if (d <= wantRange || (a.onsite && d <= weapon.range)) {
    a.onsite = true;
    if (u.goal) halt(u);
    strikePoint(w, u, a.center);
    return true;
  }
  if (u.rooted) return true;
  return false;
}

// ---- Rakennusten kimppuun ----
// Vain hyökkäyskäskyllä, ja vain kun lähellä ei ole muuta lyötävää.

const isWall = (b: Building): boolean => b.kind === 'wall' || b.kind === 'gate';

/** Hyökkäyskäskyssä nimetty rakennus, kun ollaan jo alueella tai se on kantamalla. */
function orderedBuilding(w: World, u: Unit): Building | undefined {
  const a = u.active;
  if (!a || a.kind !== 'attack' || a.targetId === 0) return undefined;
  const b = w.buildings.find((o) => o.id === a.targetId && o.team !== u.team && o.hp > 0);
  return b && (a.onsite || rectDist(u, b) <= STATS[u.kind].range) ? b : undefined;
}

function siegeStep(w: World, u: Unit, prime: Building | undefined): boolean {
  if (u.rooted) return false;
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
  const weapon = STATS[u.kind].weapon!, d = rectDist(u, b);
  if (d < weapon.minRange) { backOff(w, u, centreOf(b)); return true; }
  if (d <= weapon.range) {
    if (u.goal) halt(u);
    u.spot ??= vec(u);
    strike(w, u, b);
    return true;
  }
  // Jokainen hakee oman paikkansa seinän vierestä.
  if (!u.spot || rectDist(u.spot, b) > weapon.range) u.spot = ringSpot(w, u, b);
  if (!u.spot) { u.siege = 0; return false; }
  if (u.goal !== u.spot) plan(w, u, u.spot);
  if (follow(w, u)) { halt(u); u.spot = null; u.misses = (u.misses + 1) % 8; }
  return true;
}

const TURNS = [[1, 0], [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2], [0, 1], [0, -1]]; // suoraan poispäin, vinoon, sivulle

/** Liian lähellä kohdetta oleva katapultti peruuttaa ensimmäiseen vapaaseen suuntaan. */
function backOff(w: World, u: Unit, c: Vec): void {
  const d = dist(u, c), x = d > 1e-6 ? (u.x - c.x) / d : 1, y = d > 1e-6 ? (u.y - c.y) / d : 0;
  if (u.goal) halt(u);
  u.spot = null;
  for (const [cos, sin] of TURNS) {
    const to = { x: u.x + (x * cos - y * sin) * 1.5, y: u.y + (x * sin + y * cos) * 1.5 };
    if (lineClear(u.nav, u, to, 'walk', u.nav[tileOf(u, w.mapSize)] !== T.ICE)) { steer(w, u, to); return; }
  }
}

function chooseBuilding(w: World, u: Unit): Building | undefined {
  const a = u.active!;
  const ordered = orderedBuilding(w, u);
  if (ordered) return ordered;
  const free = engageMode(u) === 'any';
  let best: Building | undefined, bestD = Infinity;
  for (const b of w.buildings) {
    if (b.team === u.team || b.hp <= 0) continue;
    const inside = rectDist(a.center, b);
    if (isWall(b) && inside > WALL_AIMED) continue;
    const d = rectDist(u, b);
    if (!(a.onsite && inside <= ATTACK_AREA_RADIUS) && !(free && d <= ACQUIRE_RADIUS)) continue;
    if (d < bestD) { best = b; bestD = d; }
  }
  return best;
}

// ---- Tornit ----

/** Tornit valitsevat kohteensa kuten fire at will -joukko. Päivitettävä torni ei ammu. */
export function stepTowers(w: World): void {
  for (const b of w.buildings) {
    const weapon = TOWERS[b.kind];
    if (!weapon || !b.done || b.hp <= 0) continue;
    if (b.cool > 0) b.cool--;
    if (b.queue.length > 0 && isBuildingUpgrade(b.queue[0].kind)) { b.target = 0; continue; }
    if (b.cool > 0) continue;
    const at = centreOf(b);
    const ok = (t: Unit): boolean => hostile(b.team, t) && !spared(b.team, t) && dist(t, at) <= weapon.range && noticeable(w, t) && canAim(weapon, t);
    let target = b.target ? w.byId.get(b.target) : undefined;
    if (!target || !ok(target) || !looksArmed(target)) {
      target = undefined;
      let best = Infinity;
      for (const t of w.units) {
        if (!ok(t)) continue;
        const score = dist(t, at) + (looksArmed(t) ? 0 : 100);
        if (score < best) { best = score; target = t; }
      }
    }
    b.target = target?.id ?? 0;
    if (!target) continue;
    b.cool = weapon.cooldown;
    fire(w, b, at, weapon, 1, target);
  }
}
