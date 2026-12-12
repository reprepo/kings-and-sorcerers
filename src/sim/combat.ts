// Taistelu: milloin yksikkö tarttuu viholliseen, kenen kimppuun se käy ja miten lyönti osuu.
import { findPath, lineClear } from './path';
import { ATTACK_AREA_RADIUS, MAP_SIZE, TPS, type Vec } from './types';
import { STATS, armorFactor, isArmed, isSoldier } from './units';
import { follow, halt, plan, steer } from './movement';
import { dist, vec, type Unit, type World } from './world';

const ACQUIRE_RADIUS = 6;             // fire at will huomaa tätä lähempänä olevat
const ASSIST_RADIUS = 5;              // näin lähellä olevaa omaa autetaan
const ASSIST_REACH = 11;              // auttaja ei lähde tätä kauempana olevan perään
const ASSIST_TICKS = 2 * TPS;
const RETALIATE_TICKS = 4 * TPS;      // lyöjä muistetaan näin kauan
const LEASH = 9;
const PAUSE_TICKS = 2 * TPS;          // tauko katkenneen takaa-ajon jälkeen
const PAUSE_REACH = 2;                // tauon aikana vastataan vain viereisille
const REJECT_TICKS = 3 * TPS;         // saavuttamatonta kohdetta ei yritetä heti uudestaan
const MAX_CHASE_PATH = 16;
const THINK_EVERY = 5;

type Mode = 'any' | 'retaliate' | 'none';

/** Käskyn voimakkuus, käytöstila ja fight yhdessä: saako taistella nyt. */
export function engageMode(u: Unit): Mode {
  const travelling = u.active !== null && !u.active.onsite;
  const strength = travelling ? u.active!.strength : 1;
  if (strength === 3) return 'none';
  if (u.fight) return 'any';
  if (strength === 2) return 'none';
  return u.stance === 'fireAtWill' ? 'any' : u.stance === 'whenAttacked' ? 'retaliate' : 'none';
}

const inArea = (u: Unit, t: Unit, slack: number): boolean =>
  u.active !== null && u.active.onsite && dist(t, u.active.center) <= ATTACK_AREA_RADIUS + slack;

/** Näkeekö yksikkö tai lähellä oleva oma kohteen. */
function canSee(w: World, u: Unit, t: Unit): boolean {
  if (dist(u, t) <= STATS[u.kind].sight) return true;
  for (const f of w.units) if (f.team === u.team && f !== u && dist(f, t) <= STATS[f.kind].sight && dist(f, u) <= 10) return true;
  return false;
}

/** Hoitaa taistelun tälle askeleelle. Palauttaa true, jos yksikkö taistelee eikä siksi jatka matkaa. */
export function fightStep(w: World, u: Unit): boolean {
  if (u.cool > 0) u.cool--;
  if (!isArmed(u.kind)) return false;
  const a = u.active;
  if (a && a.kind === 'attack' && !a.onsite && a.leg === a.points.length - 1 && dist(u, a.center) <= ATTACK_AREA_RADIUS) a.onsite = true;

  let target = u.target ? w.byId.get(u.target) : undefined;
  if (target && (target.dead || !canSee(w, u, target))) target = undefined;
  if (u.target && !target) u.target = 0;

  // Takaa-ajon raja. Alueella taistellaan niin kauan kuin kohde on alueella.
  if (target && u.engageFrom && dist(u, u.engageFrom) > LEASH && !inArea(u, target, 1.5)) {
    u.pauseUntil = w.tick + PAUSE_TICKS;
    disengage(u);
    target = undefined;
  }
  if ((w.tick + u.id) % THINK_EVERY === 0 || (u.target === 0 && u.engageFrom)) {
    const best = chooseTarget(w, u, target);
    if (best !== target) {
      target = best;
      if (best) {
        if (!u.engageFrom) u.engageFrom = !u.active && dist(u, u.post) < 5 ? vec(u.post) : vec(u);
        u.target = best.id;
        halt(u);
      }
    }
  }
  if (!target) {
    if (u.engageFrom) disengage(u);
    return false;
  }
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
  const range = STATS[u.kind].range;
  const maxReach = u.rooted ? range : paused ? PAUSE_REACH : Infinity;

  let assist: Set<number> | null = null;
  if (mode === 'any') {
    for (const f of w.units) {
      if (f.team === u.team && w.tick - f.attackedAt <= ASSIST_TICKS && dist(f, u) <= ASSIST_RADIUS) (assist ??= new Set()).add(f.attacker);
    }
  }
  const candidates: { t: Unit; score: number }[] = [];
  for (const t of w.units) {
    if (t.team === u.team || t.dead) continue;
    const d = dist(u, t);
    if (d > maxReach) continue;
    const provoked = t.id === u.attacker && w.tick - u.attackedAt <= RETALIATE_TICKS && d <= ASSIST_REACH;
    const allowed =
      (onsite && inArea(u, t, t === current ? 1.5 : 0) && canSee(w, u, t)) ||
      (onsite && t.id === u.active!.targetId && inArea(u, t, 3) && canSee(w, u, t)) ||
      (mode === 'any' && (d <= ACQUIRE_RADIUS || provoked || (d <= ASSIST_REACH && assist !== null && assist.has(t.id)))) ||
      (mode === 'retaliate' && (provoked || (t === current && d <= range)));
    if (!allowed) continue;
    const until = u.rejected.get(t.id);
    if (until !== undefined && d > range) { if (until > w.tick) continue; u.rejected.delete(t.id); }
    let score = d;
    if (!isArmed(t.kind)) score += 100;
    if (t === current) score -= d <= range ? 3 : 1.5;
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
  if (lineClear(u.nav, u, t)) return true;
  const path = findPath(u.nav, u, t);
  if (path.length === 0) return false;
  for (let i = 0; i < path.length && i < MAX_CHASE_PATH; i++) {
    if (dist(tileCentre(path[i]), t) <= range) return true;
  }
  return false;
}
const tileCentre = (t: number): Vec => ({ x: (t % MAP_SIZE) + 0.5, y: Math.floor(t / MAP_SIZE) + 0.5 });

function approachAndStrike(w: World, u: Unit, t: Unit): void {
  const s = STATS[u.kind];
  const d = dist(u, t);
  if (d <= s.range) {
    if (u.goal) halt(u);
    if (u.cool <= 0) strike(w, u, t);
    return;
  }
  if (u.rooted) return;
  if (lineClear(u.nav, u, t)) {
    if (u.goal) halt(u);
    steer(u, t);
    return;
  }
  if (!u.goal || dist(u.goal, t) > 1.5) plan(w, u, vec(t));
  if (follow(w, u)) { // polku loppui, mutta kohde ei ole kantamalla
    u.rejected.set(t.id, w.tick + REJECT_TICKS);
    u.target = 0;
    halt(u);
  }
}

function strike(w: World, u: Unit, t: Unit): void {
  const s = STATS[u.kind];
  u.cool = s.cooldown;
  t.hp -= w.rng.int(s.dmgMin, s.dmgMax) * armorFactor(STATS[t.kind].armor);
  t.attacker = u.id;
  t.attackedAt = w.tick;
  w.hits.push({ kind: s.range > 2 ? 'arrow' : 'melee', from: vec(u), to: vec(t) });
  if (t.hp <= 0) { t.hp = 0; t.dead = true; }
}

export const soldiersAlive = (w: World, team: 0 | 1): boolean => w.units.some((u) => u.team === team && isSoldier(u.kind) && !u.dead);
