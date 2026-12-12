// Suunnistus ja liike. Yksikkö uskoo käskynsä karttaan ja siihen, mitä se itse näkee;
// oikea maasto vaikuttaa vain siihen, mihin se oikeasti mahtuu.
import { homeSpot, isHome } from './places';
import { findPath, lineClear, openTo, searchCost } from './path';
import { MAP_SIZE, T, TPS, idx, inMap, passable, type Vec } from './types';
import { STATS, layerOf, speedOf, trustsMap, wayOf } from './units';
import { dist, terrainFor, tileOf, vec, type Unit, type World } from './world';

const SETTLE_TICKS = 6;    // hyökkäyksen tai fightin lopuksi katsotaan vielä ympärille

const BODY = 0.8;          // yksiköiden vähimmäisväli
const LOOK_AHEAD = 12;     // montako polun solmua oikaistaan kerralla
const STUCK_CHECK = 10;    // askelia tarkistusten välillä
const PLAN_BUDGET = 5000;  // näin monta ruutua käskyjen reittihaut saavat käydä läpi askeleella, loput jonottavat
const planMap = new Uint8Array(MAP_SIZE * MAP_SIZE);

const centre = (t: number): Vec => ({ x: (t % MAP_SIZE) + 0.5, y: Math.floor(t / MAP_SIZE) + 0.5 });
const knownBlocked = (u: Unit, t: number): boolean => !openTo(wayOf(u), u.nav[t]);
/** Taistelujoukko ja komentajat luottavat karttaan, muut omiin silmiinsä. Lentävä ei tarvitse karttaa. */
const trusting = (w: World, u: Unit): boolean => trustsMap(u.kind) && u.nav !== w.foe;

/** Päivittää yksikön tiedon lähiympäristöstä ja tarkistaa, onko loppureitti yhä auki. */
export function lookAround(w: World, u: Unit): void {
  if (u.nav === w.foe) return;
  const tile = tileOf(u);
  if (tile === u.navTile) return;
  u.navTile = tile;
  const r = STATS[u.kind].sight;
  let news = false;
  for (let y = Math.max(0, Math.floor(u.y - r)); y <= Math.min(MAP_SIZE - 1, Math.floor(u.y + r)); y++) {
    for (let x = Math.max(0, Math.floor(u.x - r)); x <= Math.min(MAP_SIZE - 1, Math.floor(u.x + r)); x++) {
      const dx = x + 0.5 - u.x, dy = y + 0.5 - u.y;
      if (dx * dx + dy * dy > r * r) continue;
      const i = idx(x, y);
      if (u.nav[i] !== w.terrain[i]) { u.nav[i] = w.terrain[i]; news = true; }
    }
  }
  if (news && u.goal) checkPath(w, u);
}

function checkPath(w: World, u: Unit): void {
  // pathI osoittaa oikaisun takia edelle, joten tarkistus alkaa siitä kohdasta, jossa yksikkö oikeasti on.
  let here = Math.min(u.pathI, u.path.length), best = Infinity;
  for (let i = here; i >= 0 && i >= u.pathI - LOOK_AHEAD - 1; i--) {
    if (i >= u.path.length) continue;
    const d = dist(u, centre(u.path[i]));
    if (d < best) { best = d; here = i; }
  }
  for (let i = here; i < u.path.length; i++) {
    const t = u.path[i];
    if (!knownBlocked(u, t)) continue;
    // Rakennus kierretään: omista tiedetään aina, ja vihollisen muuri on selvästi muuri.
    if (trusting(w, u) && passable(u.claimed[t]) && u.nav[t] !== T.BUILDING) { u.pathI = Math.min(u.pathI, here); cutPath(u, i); return; }
    plan(w, u, u.goal!);
    return;
  }
  if (u.aim && !lineClear(u.nav, u, u.aim, wayOf(u))) { u.pathI = here; u.aim = null; }
}

/** Kartta valehteli: kävellään esteelle asti ja jäädään siihen. */
function cutPath(u: Unit, at: number): void {
  u.path.length = at;
  u.cut = true;
  u.aim = null;
}

/** Kartta, jonka mukaan yksikkö suunnittelee reittinsä. Tulos on voimassa vain seuraavaan kutsuun asti. */
export function believedMap(w: World, u: Unit): Uint8Array {
  if (!trusting(w, u)) return u.nav;
  // Kartan väite kuljettavasta ruudusta pitää, vaikka silmät sanoisivat muuta: muuten joukko kiertäisi itse.
  for (let i = 0; i < planMap.length; i++) planMap[i] = passable(u.claimed[i]) && u.nav[i] !== T.BUILDING ? u.claimed[i] : u.nav[i];
  return planMap;
}

/**
 * Muuttaa maastoa. Omista rakennuksista (known) tietävät heti kaikki omat, muusta vain ne, jotka näkevät paikan.
 * Vihollinen tuntee aina oman näkökulmansa totuuden (toFoe).
 */
export function changeTerrain(w: World, tiles: number[], to: number, known: boolean, toFoe = to): void {
  for (const tile of tiles) {
    w.terrain[tile] = to; w.foe[tile] = toFoe;
    w.changed.push({ tile, known });
    if (known) w.ours.add(tile);
  }
  for (const u of w.units) {
    if (u.nav !== w.foe) {
      let news = false;
      for (const t of tiles) if (u.nav[t] !== to && (known || dist(u, centre(t)) <= STATS[u.kind].sight)) { u.nav[t] = to; news = true; }
      if (!news) continue;
    }
    if (u.goal) checkPath(w, u);
  }
}

/** Vie käskyn mukana tulleelle kartalle omat rakennukset sellaisina kuin ne ovat nyt. */
export function stampBuildings(w: World, nav: Uint8Array): void {
  for (const t of w.ours) nav[t] = w.terrain[t];
}

/** Laskee reitin maaliin. */
export function plan(w: World, u: Unit, goal: Vec): void {
  u.goal = goal;
  u.pathI = 0; u.aim = null; u.cut = false; u.stuck = 0;
  u.checkX = u.x; u.checkY = u.y;
  const trust = trusting(w, u);
  u.path = findPath(believedMap(w, u), u, goal, wayOf(u));
  const last = u.path.length ? u.path[u.path.length - 1] : tileOf(u);
  u.partial = last !== tileOf(goal);
  if (trust) {
    const i = u.path.findIndex((t) => knownBlocked(u, t));
    if (i >= 0) cutPath(u, i);
  }
}

/** Tähtää kauimpaan polun kohtaan, johon on esteetön linja. */
function updateAim(w: World, u: Unit): void {
  const way = wayOf(u);
  while (u.pathI < u.path.length && dist(u, centre(u.path[u.pathI])) < 0.45) u.pathI++;
  const n = u.path.length;
  if (u.pathI >= n) {
    u.aim = !u.cut && !u.partial ? u.goal : null;
    return;
  }
  if (!u.cut && !u.partial && n - u.pathI <= LOOK_AHEAD && lineClear(u.nav, u, u.goal!, way)) { u.pathI = n; u.aim = u.goal; return; }
  for (let i = Math.min(n - 1, u.pathI + LOOK_AHEAD); i > u.pathI; i--) {
    const c = centre(u.path[i]);
    if (lineClear(u.nav, u, c, way)) { u.pathI = i; u.aim = c; return; }
  }
  const next = centre(u.path[u.pathI]);
  if (dist(u, next) > 2.5 && !lineClear(u.nav, u, next, way)) { plan(w, u, u.goal!); if (u.pathI < u.path.length) u.aim = centre(u.path[u.pathI]); return; }
  u.aim = next;
}

/** Kulkee polkua eteenpäin. Palauttaa true, kun polku on kuljettu loppuun tai pidemmälle ei pääse. */
export function follow(w: World, u: Unit): boolean {
  if (!u.goal) return true;
  if (!u.aim || dist(u, u.aim) < 0.3 || (w.tick + u.id) % 4 === 0) updateAim(w, u);
  if (!u.aim) return true;
  const d = dist(u, u.aim);
  const atEnd = u.aim === u.goal || u.pathI >= u.path.length - 1;
  if (atEnd && d < 0.2) return true;
  steer(u, u.aim);

  if ((w.tick + u.id) % STUCK_CHECK === 0) {
    const moved = Math.abs(u.x - u.checkX) + Math.abs(u.y - u.checkY);
    u.checkX = u.x; u.checkY = u.y;
    u.stuck = moved < speedOf(u) * STUCK_CHECK * 0.3 ? u.stuck + 1 : 0;
    if (u.stuck >= 2) {
      if (atEnd && d < (u.cut ? 4 : 2.5)) return true; // joku on jo paikalla, jäädään viereen
      u.ghostUntil = w.tick + TPS;
      if (u.stuck >= 4) plan(w, u, u.goal);
    }
  }
  // Väärän sillan eteen pysähtyneen viereen pysähdytään myös.
  if (u.cut && atEnd && d < 3.5) {
    for (const o of w.units) if (o.blocked && o.team === u.team && o.orderSeq === u.orderSeq && o !== u && dist(o, u) < 1.2) return true;
  }
  return false;
}

/** Asettaa tämän askeleen kulkusuunnan kohti pistettä. */
export function steer(u: Unit, to: Vec): void {
  const d = dist(u, to);
  if (d < 1e-6) return;
  const step = Math.min(speedOf(u), d);
  u.vx = ((to.x - u.x) / d) * step;
  u.vy = ((to.y - u.y) / d) * step;
}

export function halt(u: Unit): void {
  u.goal = null; u.path = []; u.pathI = 0; u.aim = null; u.cut = false; u.partial = false; u.stuck = 0;
}

/** Vie aktiivista liikekäskyä eteenpäin. */
export function followOrder(w: World, u: Unit): void {
  const a = u.active!;
  const goal = a.points[a.leg];
  const last = a.leg === a.points.length - 1;
  if (!last && dist(u, goal) < 2) { a.leg++; return; }
  if (u.goal !== goal) {
    if (w.plans >= PLAN_BUDGET) return; // suuri joukko lähtee liikkeelle muutaman askeleen aikana
    plan(w, u, goal);
    w.plans += searchCost() + 200; // lyhytkin haku maksaa jotain
  }
  if (!follow(w, u)) return;
  if (u.cut) { block(u); return; }
  if (!last) { a.leg++; return; }
  if (u.partial && trustsMap(u.kind) && dist(u, goal) > 4) { block(u); return; }
  // Hyökkäys- ja fight-käsky päättyvät vasta, kun alueella ei enää ole ketään: kohteen nähnyt yksikkö ei tule tänne.
  if (a.kind === 'attack' || u.current?.fight) {
    a.onsite = true;
    if (a.arrivedAt === 0) a.arrivedAt = w.tick;
    if (w.tick - a.arrivedAt < SETTLE_TICKS) return;
    if (u.autoDig) { u.autoDig = false; u.wantBurrow = false; } // ketään ei löytynyt: nousee silti pintaan
  }
  u.active = null;
  u.post = vec(u);
  halt(u);
  if (!a.home && !u.build) u.stepDone = true; // rakentaminen alkaa vasta perillä
}

/** Kun kaikki käskyt on täytetty, joukko kävelee kotiin, jos asetus on päällä. */
export function goHome(w: World, u: Unit): void {
  const f = u.finished;
  if (!u.returnHome || !f || u.active || u.current || u.gather || u.blocked || u.rooted || isHome(w, u, f.from)) return;
  const spot = homeSpot(w, u, f.from);
  halt(u);
  u.active = {
    seq: f.seq, kind: 'move', points: [spot], leg: 0, strength: 1, center: vec(spot), dest: vec(spot), home: true, from: f.from, onsite: false, arrivedAt: 0, targetId: 0,
  };
}

function block(u: Unit): void {
  u.blocked = true;
  u.build = null; u.spot = null;
  u.blockedAt = u.current?.id ?? '';
  u.blockedAhead = { seq: u.active!.seq, chart: u.claimed, points: u.active!.points.slice(u.active!.leg) };
  u.current = null; // loput vaiheet jäävät odottamaan uutta käskyä
  u.active = null;
  u.post = vec(u);
  halt(u);
}

/** Vapaa yksikkö palaa paikalleen, jos taistelu tai tungos on vienyt sen sivuun. */
export function holdPost(w: World, u: Unit): void {
  if (u.goal !== u.post) {
    if (u.goal) halt(u);
    if (dist(u, u.post) < 1.5) return;
    plan(w, u, u.post);
  }
  if (follow(w, u)) { halt(u); u.post = vec(u); }
}

/** Mahtuuko yksikkö oikeasti pisteeseen. */
function free(w: World, u: Unit, x: number, y: number): boolean {
  const tx = Math.floor(x), ty = Math.floor(y);
  return inMap(tx, ty) && openTo(wayOf(u), terrainFor(w, u.team)[idx(tx, ty)]);
}

function shift(w: World, u: Unit, dx: number, dy: number): void {
  const xOk = free(w, u, u.x + dx, u.y), yOk = free(w, u, u.x, u.y + dy);
  // Vinottain ei pujahdeta kahden kulmittaisen esteen välistä.
  if ((xOk || yOk) && free(w, u, u.x + dx, u.y + dy)) { u.x += dx; u.y += dy; }
  else if (xOk) u.x += dx;
  else if (yOk) u.y += dy;
}

/** Siirtää yksiköt tämän askeleen verran ja työntää päällekkäiset erilleen. */
export function moveAll(w: World): void {
  for (const u of w.units) if (u.vx !== 0 || u.vy !== 0) shift(w, u, u.vx, u.vy);
  const units = w.units.filter((u) => solid(w, u));
  for (let i = 0; i < units.length; i++) {
    const a = units[i];
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      if (dx > BODY || dx < -BODY || dy > BODY || dy < -BODY || layerOf(a) !== layerOf(b)) continue;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d >= BODY) continue;
      if (d < 0.01) { dx = (a.id % 2 ? 0.01 : -0.01); dy = ((b.id % 3) - 1) * 0.01; d = Math.sqrt(dx * dx + dy * dy); }
      const push = Math.min(0.05, (BODY - d) * 0.25) / d;
      const wa = a.rooted ? 0 : b.rooted ? 2 : 1;
      const wb = b.rooted ? 0 : a.rooted ? 2 : 1;
      if (wa) shift(w, a, -dx * push * wa, -dy * push * wa);
      if (wb) shift(w, b, dx * push * wb, dy * push * wb);
    }
  }
}

/** Lähetit, työssä olevat työläiset, matkalla olevat scoutit ja maan alla kulkevat pujahtavat muiden ohi. */
const solid = (w: World, u: Unit): boolean =>
  u.kind !== 'messenger' && !u.burrowed && !(u.kind === 'worker' && (u.gather !== null || u.build !== null)) && !(u.kind === 'scout' && (u.vx !== 0 || u.vy !== 0)) && u.ghostUntil <= w.tick;
