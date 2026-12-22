// Yksikön seuraaminen: kulkee kohteen mukana ja toistaa sen rakentamisen, korjauksen ja keruun.
// Taistelun vartiointi ja hyökkäyksen seuraaminen hoidetaan tiedostossa combat.ts.
import { isDamaged, isMachineDamaged } from './buildings';
import { BUILDINGS } from './data';
import { follow, halt, plan, roughFor, steer } from './movement';
import { clampToMap } from './orders';
import { lineClear, openTo } from './path';
import { centreOfTile, inRect, type Rect } from './places';
import { TPS, idx, inMap, type Vec } from './types';
import { flies, isShip, wayOf } from './units';
import { canAssignMine, chooseTree, workStep, type Crews, type UnitCrews } from './workers';
import { dist, vec, type Unit, type World } from './world';

const ESCORT_R = 1.65;        // väli, jolle seuraaja asettuu kohteen ympärille
const STOP_IDLE = 2.6;        // paikallaan olevan kohteen luona ei liikehditä tätä lähempänä
const STOP_CLOSE = 1.8;       // liikkeen päätteeksi pysähdytään tälle etäisyydelle
const DIRECT_MAX = 6;         // tätä lähempänä ohjataan suoraan, jos linja on vapaa
const REPLAN_DIST = 2.0;      // näin paljon siirtynyt kohde laskee uuden polun
const REPLAN_EVERY = 6;
const NOTICE_R = 6;           // näin läheltä joukko itse huomaa, ettei kohde ole enää paikalla tai seurattavissa
const WOOD_NEAR = 12;         // puunhakkuun katsotaan olevan samassa metsässä tätä lähempänä
const GOLDEN_ANGLE = 2.3999632;
const ANGLES = [0, Math.PI / 3, -Math.PI / 3, (2 * Math.PI) / 3, (-2 * Math.PI) / 3, Math.PI];

/** Seurattava yksikkö, jos se on yhä elossa ja samalla puolella. */
export function followLeader(w: World, u: Unit): Unit | undefined {
  if (!u.followId) return undefined;
  const leader = w.byId.get(u.followId);
  return leader && !leader.dead && leader.team === u.team && !(u.raised && leader.aboard !== 0) ? leader : undefined;
}

/**
 * Kadonneen kohteen (kuollut tai hallittu) luo kävellään yhä, kun omistaja ei ole kuullut kohteen kuolemasta ja paikka at on vielä kaukana.
 * Muuten joukon pysähtyminen kertoisi kaukaisen kohteen kohtalon heti, vaikka viestiä siitä ei ole tullut.
 */
export function unaware(w: World, u: Unit, targetId: number, at: Vec): boolean {
  return u.thrall === null && dist(u, at) > NOTICE_R && !!w.players[u.owner]?.belief?.ghosts.has(targetId);
}

/** Estää kehäseurannan (A -> B -> A). Palauttaa false, jos kehää ei voi katkaista (eri omistajat). */
export function breakFollowCycle(w: World, u: Unit, target: Unit): boolean {
  const seen = new Set<number>([u.id]);
  let cur: Unit | undefined = target;
  while (cur && cur.followId) {
    if (cur.followId === u.id) {
      if (cur.master !== u.master) return false;
      clearFollowWork(cur);
      cur.followId = 0;
      cur.followLast = null;
      if (cur.current?.kind === 'follow') cur.current = null;
      halt(cur);
      cur.post = vec(cur);
      return true;
    }
    if (seen.has(cur.followId)) break;
    seen.add(cur.followId);
    cur = w.byId.get(cur.followId);
  }
  return true;
}

/** Lopettaa seurannan kautta aloitetun rakentamisen tai keruun mutta pitää itse seurannan voimassa. */
export function clearFollowWork(u: Unit): void {
  if (!u.followWork) return;
  u.build = null;
  u.gather = null;
  u.followWork = false;
  u.spot = null;
  u.worked = 0;
  u.misses = 0;
  u.restUntil = 0;
  halt(u);
}

/** Lopettaa seurannan kokonaan (esim. kun seurattava kuoli). */
function stopFollow(u: Unit): void {
  clearFollowWork(u);
  u.followId = 0;
  u.followLast = null;
  halt(u);
  u.post = vec(u);
  u.stepDone = true;
}

/** Seurannan askel: toistaa kohteen työn tai kulkee sen mukana. */
export function followUnitStep(w: World, u: Unit, crews: Crews, unitCrews?: UnitCrews): void {
  const leader = followLeader(w, u);
  if (!leader) {
    const at = u.followLast;
    if (!at || !unaware(w, u, u.followId, at)) { stopFollow(u); return; }
    clearFollowWork(u);
    if (!u.goal) plan(w, u, at);
    if (follow(w, u)) stopFollow(u);
    return;
  }
  u.followLast = vec(leader);

  const canBuild = (u.kind === 'worker' || u.kind === 'commander') && !u.thrall;
  const canGather = u.kind === 'worker' && !u.thrall;

  // 1. Rakentaminen ja korjaus (esim. kuningas seuraa työläistä tai työläinen kuningasta/työläistä)
  if (leader.build) {
    const lb = leader.build;
    if (canBuild && lb.repair && lb.unitId !== undefined) {
      const target = w.byId.get(lb.unitId);
      if (target && target.team === u.team && isMachineDamaged(w, target)) {
        if (u.followWork && u.gather) { u.gather = null; u.worked = 0; }
        if (!u.build || u.build.unitId !== target.id || !u.build.repair) {
          u.build = { id: 0, kind: 'main', x: 0, y: 0, since: 0, tiles: null, dodged: false, repair: true, unitId: target.id };
          u.followWork = true;
          u.spot = null; u.misses = 0; u.restUntil = 0;
          halt(u);
        }
        workStep(w, u, crews, unitCrews);
        return;
      }
    } else if (canBuild && lb.unitId === undefined) {
      const site = w.buildings.find((b) => (lb.id ? b.id === lb.id : b.owner === leader.owner && b.kind === lb.kind && b.x === lb.x && b.y === lb.y));
      if (site && (lb.repair ? isDamaged(site) : !site.done)) {
        if (u.followWork && u.gather) { u.gather = null; u.worked = 0; }
        if (!u.build || u.build.unitId !== undefined || u.build.id !== site.id || !!u.build.repair !== !!lb.repair) {
          u.build = { id: site.id, kind: site.kind, x: site.x, y: site.y, since: 0, tiles: null, dodged: false, ...(lb.repair ? { repair: true } : {}) };
          u.followWork = true;
          u.spot = null; u.misses = 0; u.restUntil = 0;
          halt(u);
        }
        workStep(w, u, crews, unitCrews);
        return;
      }
    }
    clearFollowWork(u);
  } else {
    if (u.followWork && u.build) clearFollowWork(u);
    // 2. Keruu (työläinen seuraa keräävää työläistä)
    if (canGather && leader.gather) {
      const lg = leader.gather;
      if (lg.kind === 'gold') {
        if (u.gather?.kind === 'gold' && u.gather.tile === lg.tile) { workStep(w, u, crews, unitCrews); return; }
        if (canAssignMine(w, u, lg.tile) === 'ok') {
          u.gather = { kind: 'gold', tile: lg.tile };
          u.followWork = true;
          u.spot = null; u.worked = 0; u.misses = 0; u.restUntil = 0;
          halt(u);
          workStep(w, u, crews, unitCrews);
          return;
        }
        clearFollowWork(u);
      } else {
        const lgAt = centreOfTile(lg.tile, w.mapSize);
        if (u.gather?.kind === 'wood' && dist(centreOfTile(u.gather.tile, w.mapSize), lgAt) <= WOOD_NEAR) { workStep(w, u, crews, unitCrews); return; }
        const tree = chooseTree(w, u, lg.tile) ?? lg.tile;
        u.gather = { kind: 'wood', tile: tree };
        u.followWork = true;
        u.spot = null; u.worked = 0; u.misses = 0; u.restUntil = 0;
        halt(u);
        workStep(w, u, crews, unitCrews);
        return;
      }
    } else if (u.followWork && u.gather) {
      clearFollowWork(u);
    }
  }

  // 3. Liikkeenseuranta: pysyy kohteen vierellä tönimättä sitä tai peittämättä tulevaa työmaata.
  const avoid: Rect | null = leader.build && leader.build.unitId === undefined && leader.build.id === 0
    ? { x: leader.build.x, y: leader.build.y, size: BUILDINGS[leader.build.kind].size }
    : null;
  const spot = escortSpot(w, u, leader, avoid);
  const dLeader = dist(u, leader), dSpot = dist(u, spot);
  const leaderMoving = leader.px !== leader.x || leader.py !== leader.y || leader.active !== null || leader.goal !== null;
  const inAvoid = avoid !== null && inRect(u, avoid);

  if (!inAvoid) {
    if (!leaderMoving) {
      if (!u.goal && dLeader <= STOP_IDLE) return;
      if (u.goal && (dSpot < 0.6 || dLeader <= STOP_CLOSE)) { halt(u); u.post = vec(u); return; }
    } else if (dSpot < 0.6 && dLeader <= 2.2) {
      halt(u);
      return;
    }
  }

  if (dLeader <= DIRECT_MAX && lineClear(u.nav, u, spot, wayOf(u), false, isShip(u.kind) ? roughFor(w, u) : null)) {
    if (u.goal) halt(u);
    steer(w, u, spot);
    u.post = vec(u);
    return;
  }

  if (w.tick < u.restUntil) return;
  if (!u.goal || (dist(u.goal, spot) > REPLAN_DIST && (w.tick + u.id) % REPLAN_EVERY === 0)) {
    plan(w, u, spot);
  }
  if (follow(w, u)) {
    halt(u);
    u.post = vec(u);
    if (dist(u, spot) > 2.5) u.restUntil = w.tick + TPS;
  }
}

/** Vakaa paikka seurattavan ympärillä, jotta useampi seuraaja ei kasaannu päällekkäin. */
function escortSpot(w: World, u: Unit, leader: Unit, avoid: Rect | null): Vec {
  const N = w.mapSize, base = (u.id * GOLDEN_ANGLE) % (Math.PI * 2), air = flies(u.kind), way = wayOf(u);
  const r = avoid ? Math.max(ESCORT_R, avoid.size * 0.75 + 0.8) : ESCORT_R;
  for (const off of ANGLES) {
    const a = base + off;
    const p = clampToMap({ x: leader.x + Math.cos(a) * r, y: leader.y + Math.sin(a) * r }, N);
    if (avoid && inRect(p, avoid)) continue;
    if (air) return p;
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    if (inMap(tx, ty, N) && openTo(way, u.nav[idx(tx, ty, N)])) return p;
  }
  return clampToMap(vec(leader), N);
}
