// Noblen erikoisyksiköt: M.O.L.E:n kaivautuminen, kohoumat ja hyökkäys alta sekä vakoojan paljastuminen.
import { follow, halt, plan } from './movement';
import { openTo, walkable } from './path';
import { centreOfTile, rectDist, ringSpot } from './places';
import { razeTarget } from './raze';
import { isSea } from './regions';
import { ATTACK_AREA_RADIUS, idx, type Vec } from './types';
import { BURROW_TICKS, EMERGE, SPY_EXPOSED_TICKS, SPY_NOTICED, STATS, TOWERS, TRAIL_TICKS, type Weapon } from './units';
import { blast, canAim, canHit, isBuilding, looksArmed, noticeable } from './weapons';
import { dist, hostile, rivalsOf, spared, tileOf, vec, type Building, type Unit, type World } from './world';

const MOUND_GAP = 0.7;       // kohoumien väli ruutuina
const UNDER_TARGET = 0.9;    // näin lähellä kohdetta noustaan
const BURST: Weapon = { ...STATS.mole.weapon!, splash: EMERGE.radius, look: 'bomb', vs: {}, hits: ['ground'] }; // räjähdys, jota kilpimies ei torju

const surfaceFree = (w: World, u: Unit): boolean => openTo('walk', w.ground[u.team][tileOf(u, w.mapSize)]);

/** Vie kaivautumista tai nousua eteenpäin. Palauttaa true, kun se vie koko askeleen. */
export function moleStep(w: World, u: Unit): boolean {
  if (u.turnUntil > 0) {
    if (w.tick < u.turnUntil) return true;
    u.turnUntil = 0;
    // Maan päälle on voitu rakentaa kesken nousun: etsitään silloin uusi paikka.
    if (!u.burrowed || surfaceFree(w, u)) turn(w, u);
  }
  if (u.wantBurrow === u.burrowed) return false;
  // Jään alla eikä vedessä voi kaivautua: M.O.L.E kulkee jään pinnalla ja kahlaa.
  if (u.wantBurrow && !u.burrowed && isSea(w.ground[u.team][tileOf(u, w.mapSize)])) {
    u.wantBurrow = false;
    return false;
  }
  if (u.burrowed && !surfaceFree(w, u)) {
    // Rakennuksen tai metsän alta siirrytään ensin lähimpään vapaaseen kohtaan.
    if (!u.goal || !openTo('walk', u.nav[tileOf(u.goal, w.mapSize)])) plan(w, u, wayOut(w, u));
    if (follow(w, u)) halt(u);
    return true;
  }
  halt(u);
  u.turnUntil = w.tick + BURROW_TICKS;
  return true;
}

/** Lähin kohta, josta pääsee pintaan, maan alla kuljettuna. */
function wayOut(w: World, u: Unit): Vec {
  const N = w.mapSize;
  const seen = new Set<number>([tileOf(u, N)]);
  for (const t of seen) {
    const x = t % N, y = Math.floor(t / N);
    if (walkable(u.nav, x, y)) return centreOfTile(t, N);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (walkable(u.nav, nx, ny, 'dig')) seen.add(idx(nx, ny, N));
  }
  return vec(u);
}

function turn(w: World, u: Unit): void {
  u.burrowed = !u.burrowed;
  halt(u);
  u.target = 0; u.engageFrom = null; u.siege = 0; u.spot = null;
  if (u.burrowed) { addMound(w, u); return; }
  u.autoDig = false;
  if (!u.active) u.post = vec(u);
  u.cloakUntil = 0;
  u.foughtAt = w.tick;
  blast(w, u.team, u, EMERGE.radius, BURST, EMERGE.damage, u.id);
  w.hits.push({ kind: 'bomb', from: vec(u), to: vec(u), splash: EMERGE.radius });
}

/** Hyökkäyskäskyllä kohteen alle ja pintaan. Muuten maan alla oleva ei taistele. */
export function digAttack(w: World, u: Unit): boolean {
  const a = u.active;
  if (!a || a.kind !== 'attack') return false;
  if (!a.onsite && (a.leg < a.points.length - 1 || dist(u, a.center) > ATTACK_AREA_RADIUS)) return false;
  a.onsite = true;
  const prey = choosePrey(w, u);
  if (!prey) return false;
  if (isBuilding(prey)) {
    if (rectDist(u, prey) <= STATS.mole.range && surfaceFree(w, u)) { u.wantBurrow = false; return true; }
    u.spot = u.spot && rectDist(u.spot, prey) <= STATS.mole.range ? u.spot : ringSpot(w, u, prey);
    if (!u.spot) return false;
    if (u.goal !== u.spot) plan(w, u, u.spot);
    if (follow(w, u)) { halt(u); u.spot = null; u.misses = (u.misses + 1) % 8; }
    return true;
  }
  if (dist(u, prey) <= UNDER_TARGET) { u.wantBurrow = false; return true; }
  if (!u.goal || dist(u.goal, prey) > 0.6) plan(w, u, vec(prey));
  if (follow(w, u)) { halt(u); u.wantBurrow = false; } // lähemmäs ei pääse
  return true;
}

/** Käsketty kohde, muuten alueen lähin: ensin aseistetut, sitten aseettomat, viimeiseksi rakennukset. */
function choosePrey(w: World, u: Unit): Unit | Building | null {
  const a = u.active!;
  if (a.own) {
    const t = razeTarget(w, u);
    return t && (isBuilding(t) || (canHit(BURST, t) && dist(t, a.center) <= ATTACK_AREA_RADIUS)) ? t : null;
  }
  let best: Unit | Building | null = null, score = Infinity;
  for (const t of w.units) {
    if (!hostile(u.team, t) || spared(u.team, t) || !noticeable(w, t) || !canAim(BURST, t)) continue;
    if (dist(t, a.center) > ATTACK_AREA_RADIUS) continue;
    const s = dist(u, t) + (looksArmed(t) ? 0 : 100) - (t.id === a.targetId ? 1000 : 0);
    if (s < score) { best = t; score = s; }
  }
  for (const b of w.buildings) {
    if (b.team === u.team || b.hp <= 0) continue;
    const wall = b.kind === 'wall' || b.kind === 'gate';
    if (b.id !== a.targetId && (wall || rectDist(a.center, b) > ATTACK_AREA_RADIUS)) continue;
    const s = rectDist(u, b) + 200 - (b.id === a.targetId ? 1000 : 0);
    if (s < score) { best = b; score = s; }
  }
  return best;
}

function addMound(w: World, u: Unit): void {
  u.mound = { x: u.x, y: u.y, tick: w.tick };
  w.trails.push({ ...u.mound, owner: u.owner, master: u.master, team: u.team });
}

/** Kohoumat syntyvät kuljetulle matkalle ja katoavat ajan myötä. Paikallaan oleva ei tee uusia. */
export function stepTrails(w: World): void {
  for (const u of w.units) if (u.burrowed && !u.dead && (!u.mound || dist(u, u.mound) >= MOUND_GAP)) addMound(w, u);
  if (w.trails.length > 0 && w.tick - w.trails[0].tick > TRAIL_TICKS) w.trails = w.trails.filter((t) => w.tick - t.tick <= TRAIL_TICKS);
}

/** Vihollisen kuningas ja tornit huomaavat vakoojan läheltä. Silloin se on kaikille tavallinen vihollinen. Yöllä vakooja ei paljastu lainkaan. */
export function stepSpies(w: World): void {
  if (w.climate.isNight) return;
  for (const u of w.units) {
    if (u.kind !== 'spy' || u.dead || u.aboard !== 0 || u.thrall) continue; // kyydissä olevaa ei näe; hallinta ei saa paljastua siitä, että oma kuningas huomaa vakoojansa
    const noticed = rivalsOf(w, u.team).some(({ king }) => !king.dead && dist(king, u) <= SPY_NOTICED)
      || w.buildings.some((b) => b.team !== u.team && b.done && (TOWERS[b.kind] !== undefined || b.kind === 'scoutTower') && rectDist(u, b) <= SPY_NOTICED);
    if (!noticed) continue;
    exposeSpy(w, u);
  }
}
/** Vakooja paljastuu: kuningas tai torni huomasi sen, tai se löi. */
export function exposeSpy(w: World, u: Unit): void {
  if (w.tick >= u.exposedUntil) w.news.push({ kind: 'exposed', owner: u.owner, what: null, at: vec(u), unitId: u.id });
  u.exposedUntil = w.tick + SPY_EXPOSED_TICKS;
}
