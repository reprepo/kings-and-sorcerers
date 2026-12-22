// BAR-tyyliset dynaamiset ympyräaluekäskyt: korjaus, rakennusapu, keruu, hyökkäys ja taistelu.
import { isDamaged, isMachineDamaged } from './buildings';
import { unitSight } from './climate';
import { canSee, closesIn, hostilesOf, onLand, sideSees } from './combat';
import { halt } from './movement';
import { slotsAround, walkable } from './path';
import { centreOf, nearestDrop, rectDist, seaSpot, tileRect, type Rect } from './places';
import { ATTACK_AREA_RADIUS, T, idx, inMap, type Vec } from './types';
import { STATS, canAttack, canAttackGround, fellsTrees, hitsBuildings, strikesOnOrder } from './units';
import { isShip } from './data';
import { canAim, noticeable } from './weapons';
import { beginBuild, buildSpot, canAssignMine, gatherSpot, mineWorkers } from './workers';
import { dist, hostile, spared, tileOf, vec, weaponOf, type AreaState, type Building, type Step, type Unit, type World } from './world';

/** Laiva hakee alueelta paikkansa vedestä, muut maalta. */
const slotWay = (u: Unit): 'walk' | 'sail' => (isShip(u.kind) ? 'sail' : 'walk');

export const AREA_MIN_RADIUS = 1;
export const AREA_MAX_RADIUS = 48;
const SPREAD_WEIGHT = 28;
const TREE_AREA_CROWD = 12;

export function clampAreaRadius(r: number, mapSize: number): number {
  const max = Math.min(AREA_MAX_RADIUS, Math.max(8, Math.floor(mapSize / 2)));
  return Math.max(AREA_MIN_RADIUS, Math.min(max, r));
}

export function areaKindOf(step: Pick<Step, 'kind' | 'fight'>): AreaState['kind'] | null {
  if (step.kind === 'repair' || step.kind === 'assist' || step.kind === 'gather' || step.kind === 'attack') return step.kind;
  if (step.kind === 'move' && step.fight) return 'fight';
  return null;
}

/** Luo taistelualueen tarkistuspisteet ja kiertää aloituksen yksikön id:n mukaan, jotta joukot jakautuvat ympyrälle. */
function makeSweepPoints(w: World, u: Unit, center: Vec, radius: number): Vec[] {
  const N = w.mapSize;
  const clamp = (p: Vec): Vec => ({
    x: Math.max(0.5, Math.min(N - 0.5, p.x)),
    y: Math.max(0.5, Math.min(N - 0.5, p.y)),
  });
  const snap = (p: Vec): Vec => {
    const c = clamp(p);
    return slotsAround(u.nav, c, 1, u, false, slotWay(u))[0] ?? c;
  };
  if (radius <= 4.5) return [snap(center)];
  const count = radius > 11 ? 6 : 4;
  const ringR = radius * (radius > 11 ? 0.66 : 0.58);
  const raw: Vec[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i * Math.PI * 2) / count + 0.35;
    raw.push(snap({ x: center.x + Math.cos(a) * ringR, y: center.y + Math.sin(a) * ringR }));
  }
  const shift = u.id % raw.length;
  const rotated = [...raw.slice(shift), ...raw.slice(0, shift)];
  if (radius > 11) rotated.push(snap(center));
  return rotated;
}

/** Lähin vaurioitunut oma rakennus alueelta, jakaen työläiset eri kohteille. */
export function pickAreaRepair(w: World, u: Unit, area: AreaState): Building | null {
  let best: Building | null = null, bestScore = Infinity;
  for (const b of w.buildings) {
    if (b.owner !== u.owner || !b.done || !isDamaged(b) || area.skip.has(b.id)) continue;
    if (rectDist(area.center, b) > area.radius) continue;
    let assigned = 0;
    for (const o of w.units) {
      if (o.id !== u.id && !o.dead && o.owner === u.owner && o.build?.repair && o.build.unitId === undefined && o.build.id === b.id) assigned++;
    }
    const score = dist(u, centreOf(b)) + assigned * SPREAD_WEIGHT;
    if (score < bestScore) { bestScore = score; best = b; }
  }
  return best;
}

export type AreaRepairTarget = { kind: 'building'; b: Building } | { kind: 'unit'; target: Unit };

/** Lähin vaurioitunut oma rakennus tai näkyvä oman puolen kone alueelta, jakaen työläiset eri kohteille. */
export function pickAreaRepairTarget(w: World, u: Unit, area: AreaState): AreaRepairTarget | null {
  let best: AreaRepairTarget | null = null, bestScore = Infinity;
  for (const b of w.buildings) {
    if (b.owner !== u.owner || !b.done || !isDamaged(b) || area.skip.has(b.id)) continue;
    if (rectDist(area.center, b) > area.radius) continue;
    let assigned = 0;
    for (const o of w.units) {
      if (o.id !== u.id && !o.dead && o.owner === u.owner && o.build?.repair && o.build.unitId === undefined && o.build.id === b.id) assigned++;
    }
    const score = dist(u, centreOf(b)) + assigned * SPREAD_WEIGHT;
    if (score < bestScore) { bestScore = score; best = { kind: 'building', b }; }
  }
  const belief = w.players[u.owner].belief;
  const sight = unitSight(w, u.kind, u);
  for (const t of w.units) {
    if (t.team !== u.team || !isMachineDamaged(w, t) || area.skip.has(-t.id)) continue;
    if (dist(area.center, t) > area.radius) continue;
    const seen = !belief || dist(u, t) <= sight || belief.lights.some((l) => dist(l, t) <= l.r);
    if (!seen) continue;
    let assigned = 0;
    for (const o of w.units) {
      if (o.id !== u.id && !o.dead && o.team === u.team && o.build?.repair && o.build.unitId === t.id) assigned++;
    }
    const score = dist(u, t) + assigned * SPREAD_WEIGHT;
    if (score < bestScore) { bestScore = score; best = { kind: 'unit', target: t }; }
  }
  return best;
}

/** Lähin keskeneräinen oma työmaa alueelta, jakaen rakentajat eri työmaille. */
export function pickAreaAssist(w: World, u: Unit, area: AreaState): Building | null {
  let best: Building | null = null, bestScore = Infinity;
  for (const b of w.buildings) {
    if (b.owner !== u.owner || b.done || b.hp <= 0 || area.skip.has(b.id)) continue;
    if (rectDist(area.center, b) > area.radius) continue;
    let assigned = 0;
    for (const o of w.units) {
      if (o.id !== u.id && !o.dead && o.owner === u.owner && o.build && !o.build.repair && o.build.id === b.id) assigned++;
    }
    const score = dist(u, centreOf(b)) + assigned * SPREAD_WEIGHT;
    if (score < bestScore) { bestScore = score; best = b; }
  }
  return best;
}

/** Onko ruudun ympärillä yksikin kuljettava naapuri, jolta puuhun yltää. */
function hasWalkableNeighbor(nav: Uint8Array, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (walkable(nav, x + dx, y + dy)) return true;
    }
  }
  return false;
}

/** Lähin saavutettava metsäruutu alueelta, jakaen työläiset eri puille. */
export function pickAreaTree(w: World, u: Unit, area: AreaState): number | null {
  const N = w.mapSize;
  const cx = area.center.x, cy = area.center.y, r2 = area.radius * area.radius;
  const x0 = Math.max(0, Math.floor(cx - area.radius));
  const x1 = Math.min(N - 1, Math.floor(cx + area.radius));
  const y0 = Math.max(0, Math.floor(cy - area.radius));
  const y1 = Math.min(N - 1, Math.floor(cy + area.radius));
  const taken = new Map<number, number>();
  for (const o of w.units) {
    if (o.id !== u.id && !o.dead && o.team === u.team && o.gather?.kind === 'wood') {
      taken.set(o.gather.tile, (taken.get(o.gather.tile) ?? 0) + 1);
    }
  }
  let best: number | null = null, bestScore = Infinity;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const dx = px - cx, dy = py - cy;
      if (dx * dx + dy * dy > r2) continue;
      const t = idx(x, y, N);
      if (u.nav[t] !== T.FOREST || area.skip.has(t)) continue;
      if (!hasWalkableNeighbor(u.nav, x, y)) continue;
      const score = Math.hypot(px - u.x, py - u.y) + (taken.get(t) ?? 0) * TREE_AREA_CROWD;
      if (score < bestScore) { bestScore = score; best = t; }
    }
  }
  return best;
}

/** Lähin vapaa ja tunnettu kultakaivos alueelta, jakaen työläiset kaivosten kesken. */
export function pickAreaMine(w: World, u: Unit, area: AreaState): number | null {
  const N = w.mapSize;
  let best: number | null = null, bestScore = Infinity;
  for (const m of w.mines) {
    if (area.skip.has(m.tile)) continue;
    const rect = tileRect(m.tile, m.size, N);
    if (rectDist(area.center, rect) > area.radius) continue;
    if (u.nav[m.tile] !== T.MINE) continue;
    if (canAssignMine(w, u, m.tile) !== 'ok') continue;
    const assigned = mineWorkers(w, m.tile, { except: u.id, only: u.team });
    const score = dist(u, centreOf(rect)) + assigned * SPREAD_WEIGHT;
    if (score < bestScore) { bestScore = score; best = m.tile; }
  }
  return best;
}

/** Katapultin tai pommittajan aluepuiden raivaus: seuraava metsäruutu alueelta. */
function pickAreaGroundTree(w: World, u: Unit, area: AreaState): Vec | null {
  const N = w.mapSize;
  const cx = area.center.x, cy = area.center.y, r2 = area.radius * area.radius;
  const x0 = Math.max(0, Math.floor(cx - area.radius));
  const x1 = Math.min(N - 1, Math.floor(cx + area.radius));
  const y0 = Math.max(0, Math.floor(cy - area.radius));
  const y1 = Math.min(N - 1, Math.floor(cy + area.radius));
  const taken = new Map<number, number>();
  for (const o of w.units) {
    if (o.id !== u.id && !o.dead && o.team === u.team && o.active?.groundTree) {
      const t = tileOf(o.active.center, N);
      taken.set(t, (taken.get(t) ?? 0) + 1);
    }
  }
  let best: Vec | null = null, bestScore = Infinity;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const dx = px - cx, dy = py - cy;
      if (dx * dx + dy * dy > r2) continue;
      const t = idx(x, y, N);
      if (u.nav[t] !== T.FOREST || area.skip.has(t)) continue;
      const score = Math.hypot(px - u.x, py - u.y) + (taken.get(t) ?? 0) * SPREAD_WEIGHT;
      if (score < bestScore) { bestScore = score; best = { x: px, y: py }; }
    }
  }
  return best;
}

/** Aloittaa dynaamisen aluevaiheen. Palauttaa false, jos vaiheella ei ole mitään tehtävää eikä siihen tarvitse kävellä. */
export function beginAreaStep(w: World, u: Unit, step: Step): boolean {
  const spec = step.area;
  if (!spec) return false;
  const kind = areaKindOf(step);
  if (!kind) return false;

  const isCombat = kind === 'attack' || kind === 'fight';
  const groundTree = Boolean(kind === 'attack' && step.ground && fellsTrees(u.kind) && canAttackGround(u.kind));
  const area: AreaState = {
    kind,
    center: vec(spec.center),
    radius: spec.radius,
    ...(spec.resource ? { resource: spec.resource } : {}),
    arrived: dist(u, spec.center) <= spec.radius + 1.5,
    sweep: isCombat && !groundTree ? makeSweepPoints(w, u, spec.center, spec.radius) : [],
    sweepI: 0,
    skip: new Set(),
    ...(groundTree ? { groundTree: true } : {}),
  };

  u.current = step;
  u.area = area;

  if (isCombat) {
    if (groundTree) return assignGroundTree(w, u, step, area);
    return startCombatSweep(u, step, area, false);
  }
  return continueAreaWork(w, u);
}

function assignGroundTree(w: World, u: Unit, step: Step, area: AreaState): boolean {
  const tree = pickAreaGroundTree(w, u, area);
  if (tree) {
    u.active = {
      seq: step.seq, kind: 'attack', points: [vec(tree)], leg: 0,
      center: vec(tree), dest: vec(tree), home: false, from: step.from, onsite: false, arrivedAt: 0, targetId: 0,
      ground: true, groundTree: true, areaRadius: area.radius,
    };
    return true;
  }
  if (!area.arrived) {
    return walkToArea(u, step, area, 'attack');
  }
  u.area = null;
  u.current = null;
  return false;
}

function startCombatSweep(u: Unit, step: Step, area: AreaState, onsite: boolean): boolean {
  const targetPt = area.sweep[area.sweepI] ?? area.center;
  const attack = area.kind === 'attack' && canAttack(u.kind);
  u.active = {
    seq: step.seq,
    kind: attack ? 'attack' : 'move',
    points: [vec(targetPt)],
    leg: 0,
    center: vec(area.center),
    dest: vec(targetPt),
    home: false,
    from: step.from,
    onsite,
    arrivedAt: 0,
    targetId: 0,
    areaRadius: area.radius,
  };
  if (u.kind === 'mole' && area.kind === 'attack' && !step.surface && !u.burrowed && dist(u, area.center) > Math.max(ATTACK_AREA_RADIUS, area.radius)) {
    u.wantBurrow = true;
    u.autoDig = true;
  }
  return true;
}

function walkToArea(u: Unit, step: Step, area: AreaState, kind: 'move' | 'attack'): boolean {
  const dest = slotsAround(u.nav, area.center, 1, u, false, slotWay(u))[0] ?? vec(area.center);
  u.active = {
    seq: step.seq, kind, points: [vec(dest)], leg: 0,
    center: vec(area.center), dest: vec(dest), home: false, from: step.from, onsite: false, arrivedAt: 0, targetId: 0,
    ...(kind === 'attack' || area.kind === 'fight' ? { areaRadius: area.radius } : {}),
  };
  return true;
}

/** Etsii työläiselle/kuninkaalle seuraavan kohteen dynaamiselta alueelta. Palauttaa true, jos työ jatkuu. */
export function continueAreaWork(w: World, u: Unit): boolean {
  const area = u.area, step = u.current;
  if (!area || !step) return false;

  if (area.kind === 'repair') {
    const picked = pickAreaRepairTarget(w, u, area);
    if (picked) {
      area.arrived = true;
      if (picked.kind === 'unit') {
        halt(u);
        u.build = { id: 0, kind: 'main', x: 0, y: 0, since: 0, tiles: null, dodged: false, repair: true, unitId: picked.target.id };
        u.active = null;
        u.spot = null; u.misses = 0; u.worked = 0;
        return true;
      }
      const b = picked.b;
      const job = beginBuild(w, u, { id: b.id, kind: b.kind, x: b.x, y: b.y }, undefined);
      if (job) {
        job.repair = true;
        halt(u);
        u.build = job;
        u.spot = null; u.misses = 0; u.worked = 0;
        const spot = buildSpot(w, u);
        if (spot) {
          u.spot = spot;
          u.active = {
            seq: step.seq, kind: 'move', points: [vec(spot)], leg: 0,
            center: vec(area.center), dest: vec(spot), home: false, from: step.from, onsite: false, arrivedAt: 0, targetId: 0,
          };
        }
        return true;
      }
    }
    if (!area.arrived) return walkToArea(u, step, area, 'move');
    return false;
  }

  if (area.kind === 'assist') {
    const b = pickAreaAssist(w, u, area);
    if (b) {
      area.arrived = true;
      const job = beginBuild(w, u, { id: b.id, kind: b.kind, x: b.x, y: b.y }, undefined);
      if (job) {
        halt(u);
        u.build = job;
        u.spot = null; u.misses = 0; u.worked = 0;
        const spot = buildSpot(w, u);
        if (spot) {
          u.spot = spot;
          u.active = {
            seq: step.seq, kind: 'move', points: [vec(spot)], leg: 0,
            center: vec(area.center), dest: vec(spot), home: false, from: step.from, onsite: false, arrivedAt: 0, targetId: 0,
          };
        }
        return true;
      }
    }
    if (!area.arrived) return walkToArea(u, step, area, 'move');
    return false;
  }

  if (area.kind === 'gather') {
    const res = area.resource ?? 'wood';
    const tile = res === 'gold' ? pickAreaMine(w, u, area) : pickAreaTree(w, u, area);
    if (tile !== null) {
      area.arrived = true;
      halt(u);
      u.gather = { kind: res, tile };
      u.worked = 0; u.spot = null; u.misses = 0;
      if (u.carrying && nearestDrop(w, u.owner, u, u.carrying)) {
        u.active = null;
        return true;
      }
      const spot = gatherSpot(w, u);
      if (spot) {
        u.spot = spot;
        u.active = {
          seq: step.seq, kind: 'move', points: [vec(spot)], leg: 0,
          center: vec(area.center), dest: vec(spot), home: false, from: step.from, onsite: false, arrivedAt: 0, targetId: 0,
        };
      } else {
        u.active = null;
      }
      return true;
    }
    if (!area.arrived) return walkToArea(u, step, area, 'move');
    return false;
  }

  return false;
}

/** Etsii seuraavan näkyvän vihollisen tai rakennuksen taistelualueelta (tai seuraavan partiopisteen). Palauttaa true, jos jatkuu. */
export function continueAreaCombat(w: World, u: Unit): boolean {
  const area = u.area, step = u.current;
  if (!area || !step || (area.kind !== 'attack' && area.kind !== 'fight')) return false;
  area.arrived = true;

  if (area.groundTree) {
    const tree = pickAreaGroundTree(w, u, area);
    if (!tree) return false;
    u.active = {
      seq: step.seq, kind: 'attack', points: [vec(tree)], leg: 0,
      center: vec(tree), dest: vec(tree), home: false, from: step.from, onsite: false, arrivedAt: 0, targetId: 0,
      ground: true, groundTree: true, areaRadius: area.radius,
    };
    return true;
  }

  // 1. Jos alueella näkyy vielä vihollisyksiköitä, edetään niitä kohti (jakaen kohteita).
  const weapon = area.kind === 'fight' && strikesOnOrder(u.kind) ? null : weaponOf(w, u); // työläinen ja vakooja kulkevat Taistele-käskyssä vain mukana
  // Tulilaiva räjähtää rannassa vain, kun hyökkäysalueen keskikohta on maalla.
  const shore = u.kind === 'fireShip' && !(area.kind === 'attack' && onLand(w, area.center)) ? null : STATS[u.kind].shore;
  // Laiva ei pääse maakohteen luo: kohde kelpaa vain, jos maatykki yltää siihen lähimmästä vedestä.
  // Lyhyen kantaman laiva hakee tarkan ampumapaikan vedestä, lippulaivalle riittää lähin vesi.
  const shot = (at: Rect): Vec | null => (shore && closesIn(shore) ? seaSpot(w, u, at, shore.range) : null);
  const outOfReach = (gap: number, id: number): boolean => {
    if (!shore || gap <= shore.range) return false;
    area.skip.add(id);
    return true;
  };
  if (weapon || shore) {
    const foes = hostilesOf(w, u.team);
    let bestFoe: Unit | null = null, bestScore = Infinity;
    for (let i = 0; i < foes.length; i++) {
      const t = foes[i]!;
      if (t.dead || t.safe || !hostile(u.team, t) || spared(u.team, t) || !noticeable(w, t) || !((weapon && canAim(weapon, t)) || (shore && canAim(shore, t) && !area.skip.has(t.id)))) continue;
      if (dist(t, area.center) > area.radius) continue;
      if (!(shore ? sideSees(w, u, t) : canSee(w, u, t))) continue;
      const until = u.rejected.get(t.id);
      if (until !== undefined && until > w.tick) continue;
      let taken = 0;
      for (const o of w.units) if (o.id !== u.id && !o.dead && o.team === u.team && o.target === t.id) taken++;
      const score = dist(u, t) + taken * 3.5;
      if (score < bestScore) { bestScore = score; bestFoe = t; }
    }
    if (bestFoe) {
      const ashore = !(weapon && canAim(weapon, bestFoe));
      const dest = (ashore ? shot({ x: bestFoe.x, y: bestFoe.y, size: 0 }) : null) ?? slotsAround(u.nav, bestFoe, 1, u, false, slotWay(u))[0] ?? vec(bestFoe);
      if (ashore && outOfReach(dist(dest, bestFoe), bestFoe.id)) return continueAreaCombat(w, u);
      u.active = {
        seq: step.seq, kind: area.kind === 'attack' ? 'attack' : 'move', points: [vec(dest)], leg: 0,
        center: vec(area.center), dest: vec(dest), home: false, from: step.from, onsite: true, arrivedAt: 0, targetId: bestFoe.id,
        areaRadius: area.radius,
      };
      return true;
    }

    // 2. Hyökkäysalueella tarkistetaan myös näkyvät tai kartalta tunnetut vihollisen rakennukset ympyrän sisältä.
    if (area.kind === 'attack' && hitsBuildings((isShip(u.kind) ? shore ?? weapon : weapon ?? shore)!)) { // rakennuksiin pystymätön (esim. hävittäjä) ohittaa ne
      let bestBld: Building | null = null, bestBScore = Infinity;
      const sight = unitSight(w, u.kind, u);
      for (const b of w.buildings) {
        if (b.team === u.team || b.hp <= 0) continue;
        if (rectDist(area.center, b) > area.radius || (shore && area.skip.has(b.id))) continue;
        const spotted = shore ? sideSees(w, u, b) : rectDist(u, b) <= sight
          || u.nav[idx(b.x, b.y, w.mapSize)] === T.BUILDING
          || w.units.some((f) => f.team === u.team && !f.dead && rectDist(f, b) <= unitSight(w, f.kind, f));
        if (!spotted) continue;
        let taken = 0;
        for (const o of w.units) if (o.id !== u.id && !o.dead && o.team === u.team && o.siege === b.id) taken++;
        const wallPen = b.kind === 'wall' || b.kind === 'gate' ? 8 : 0;
        const score = rectDist(u, b) + wallPen + taken * 6;
        if (score < bestBScore) { bestBScore = score; bestBld = b; }
      }
      if (bestBld) {
        const c = centreOf(bestBld);
        const dest = shot(bestBld) ?? slotsAround(u.nav, c, 1, u, false, slotWay(u))[0] ?? c;
        if (outOfReach(rectDist(dest, bestBld), bestBld.id)) return continueAreaCombat(w, u);
        u.active = {
          seq: step.seq, kind: 'attack', points: [vec(dest)], leg: 0,
          center: vec(area.center), dest: vec(dest), home: false, from: step.from, onsite: true, arrivedAt: 0, targetId: bestBld.id,
          areaRadius: area.radius,
        };
        return true;
      }
    }
  }

  // 3. Siirrytään seuraavaan tarkistuspisteeseen, kunnes koko alue on käyty läpi.
  area.sweepI++;
  if (area.sweepI < area.sweep.length) {
    return startCombatSweep(u, step, area, true);
  }
  return false;
}

/** Aluekeruussa käytetty puutarkistus: jatkaa seuraavaan puuhun alueella tai päättää vaiheen. */
export function advanceAreaWood(w: World, u: Unit, failedTile?: number): boolean {
  const area = u.area;
  if (!area || area.kind !== 'gather' || area.resource !== 'wood') return false;
  if (failedTile !== undefined) area.skip.add(failedTile);
  const next = pickAreaTree(w, u, area);
  if (next !== null) {
    u.gather = { kind: 'wood', tile: next };
    u.worked = 0; u.spot = null; u.misses = 0;
    return true;
  }
  u.gather = null;
  u.area = null;
  u.worked = 0; u.spot = null; u.misses = 0; u.restUntil = 0;
  halt(u);
  u.post = vec(u);
  u.stepDone = true;
  return true;
}

/** Aluekeruussa käytetty kaivostarkistus: vaihtaa toiseen kaivokseen alueella tai päättää vaiheen. */
export function advanceAreaGold(w: World, u: Unit, failedTile: number): boolean {
  const area = u.area;
  if (!area || area.kind !== 'gather' || area.resource !== 'gold') return false;
  area.skip.add(failedTile);
  const next = pickAreaMine(w, u, area);
  if (next !== null) {
    u.gather = { kind: 'gold', tile: next };
    u.worked = 0; u.spot = null; u.misses = 0; u.restUntil = 0;
    return true;
  }
  return false;
}

/** Varmistaa, ettei piste ole kartan ulkopuolella, kun aluekäskyä luodaan. */
export const validAreaPoint = (p: Vec, N: number): boolean => inMap(Math.floor(Math.max(0, Math.min(N - 1, p.x))), Math.floor(Math.max(0, Math.min(N - 1, p.y))), N);
