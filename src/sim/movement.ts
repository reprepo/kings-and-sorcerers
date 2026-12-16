// Suunnistus ja liike. Yksikkö uskoo käskynsä karttaan ja siihen, mitä se itse näkee;
// oikea maasto vaikuttaa vain siihen, mihin se oikeasti mahtuu.
import { effectiveSpeed, iceCostOf, iceRisky, mudForWay, unitSight } from './climate';
import { homeSpot, isHome } from './places';
import { findPath, lineClear, openTo, searchCost } from './path';
import { MAP_SIZE, T, TPS, idx, inMap, passable, type PlayerId, type Vec } from './types';
import { STATS, isChief, layerOf, trustsMap, wayOf } from './units';
import { cloaked, dist, knowsGround, tileOf, vec, type Unit, type World } from './world';

const SETTLE_TICKS = 6;    // hyökkäyksen tai fightin lopuksi katsotaan vielä ympärille

const BODY = 0.8;          // yksiköiden vähimmäisväli
const LOOK_AHEAD = 28;     // montako polun solmua oikaistaan kerralla
const STUCK_CHECK = 10;    // askelia tarkistusten välillä
const PLAN_BUDGET = 5000;  // näin monta ruutua käskyjen reittihaut saavat käydä läpi askeleella, loput jonottavat
const MATE_RADIUS = 6;     // näin lähellä toisiaan olevat kulkevat tuntemattoman yli yhdessä
const COHESION_MAX = 22;   // marssiryhmän enimmäisetäisyys tahdin sovittamiseen
const COHESION_MAX2 = COHESION_MAX * COHESION_MAX;
const WAIT_SLOW = 1.5;     // etumatka ruutuina, jonka jälkeen nopeampi alkaa hidastaa
const WAIT_STOP = 3.5;     // etumatka ruutuina, jossa nopeampi pysähtyy odottamaan hitaampia

interface MarchMember { u: Unit; speed: number; prog: number }
interface MarchCohort {
  minSpeed: number;
  minProg: number;
  minX: number; maxX: number;
  minY: number; maxY: number;
  members: MarchMember[];
}
let marchWorld: World | null = null;
let marchTick = -1;
const marchInfo = new Map<string, MarchCohort>();

/** Jäljellä oleva murtoviivan pituus pisteestä from pisteiden points[leg..last] kautta. */
export function remainingDist(from: Vec, points: readonly Vec[], leg: number): number {
  if (leg >= points.length) return 0;
  let sum = dist(from, points[leg]!);
  for (let i = leg; i + 1 < points.length; i++) sum += dist(points[i]!, points[i + 1]!);
  return sum;
}

function getMarchInfo(w: World): Map<string, MarchCohort> {
  if (marchWorld === w && marchTick === w.tick) return marchInfo;
  marchWorld = w;
  marchTick = w.tick;
  marchInfo.clear();
  for (let i = 0; i < w.units.length; i++) {
    const o = w.units[i]!;
    const a = o.active;
    if (o.dead || !a || a.march === undefined || a.onsite || a.home || a.arrivedAt > 0) continue;
    if (o.target !== 0 || o.siege !== 0 || o.rooted || o.stuck >= 2) continue;
    const speed = effectiveSpeed(w, o);
    const rem = remainingDist(o, a.points, a.leg);
    const prog = (a.startRem ?? rem) - rem;
    let c = marchInfo.get(a.march);
    if (!c) {
      c = {
        minSpeed: speed, minProg: prog,
        minX: o.x, maxX: o.x, minY: o.y, maxY: o.y,
        members: [{ u: o, speed, prog }],
      };
      marchInfo.set(a.march, c);
    } else {
      if (speed < c.minSpeed) c.minSpeed = speed;
      if (prog < c.minProg) c.minProg = prog;
      if (o.x < c.minX) c.minX = o.x;
      if (o.x > c.maxX) c.maxX = o.x;
      if (o.y < c.minY) c.minY = o.y;
      if (o.y > c.maxY) c.maxY = o.y;
      c.members.push({ u: o, speed, prog });
    }
  }
  return marchInfo;
}

/** Palauttaa yksikön marssivauhdin: sovittaa nopeuden ryhmän hitaimpaan ja odottaa jäljessä olevia. */
function marchPace(w: World, u: Unit, baseSpeed: number): { speed: number; waiting: boolean } {
  const a = u.active;
  if (!a || a.march === undefined || a.onsite || a.home || a.arrivedAt > 0 || u.goal !== a.points[a.leg]) {
    return { speed: baseSpeed, waiting: false };
  }
  if (u.stuck >= 2) return { speed: baseSpeed, waiting: false };
  const c = getMarchInfo(w).get(a.march);
  if (!c || c.members.length <= 1) return { speed: baseSpeed, waiting: false };

  let minSpeed = c.minSpeed;
  let minProg = c.minProg;
  const spanX = c.maxX - c.minX, spanY = c.maxY - c.minY;
  if (spanX * spanX + spanY * spanY > COHESION_MAX2) {
    minSpeed = Infinity;
    minProg = Infinity;
    let count = 0;
    for (let i = 0; i < c.members.length; i++) {
      const m = c.members[i]!;
      const dx = m.u.x - u.x, dy = m.u.y - u.y;
      if (dx * dx + dy * dy > COHESION_MAX2) continue;
      count++;
      if (m.speed < minSpeed) minSpeed = m.speed;
      if (m.prog < minProg) minProg = m.prog;
    }
    if (count <= 1) return { speed: baseSpeed, waiting: false };
  }

  const pace = Math.min(baseSpeed, minSpeed);
  const rem = remainingDist(u, a.points, a.leg);
  const prog = (a.startRem ?? rem) - rem;
  const lead = prog - minProg;
  if (lead >= WAIT_STOP) return { speed: 0, waiting: true };
  if (lead > WAIT_SLOW) {
    const factor = 1 - (lead - WAIT_SLOW) / (WAIT_STOP - WAIT_SLOW);
    return { speed: pace * factor, waiting: true };
  }
  return { speed: pace, waiting: false };
}
let planMap = new Uint8Array(MAP_SIZE * MAP_SIZE);
function ensurePlanMap(n2: number): Uint8Array {
  if (n2 > planMap.length) planMap = new Uint8Array(n2);
  return planMap.length === n2 ? planMap : planMap.subarray(0, n2);
}

const centre = (t: number, N: number): Vec => ({ x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 });
const knownBlocked = (u: Unit, t: number): boolean => !openTo(wayOf(u), u.nav[t]);
/** Taistelujoukko ja komentajat luottavat karttaan, muut omiin silmiinsä. Lentävä ei tarvitse karttaa. */
const trusting = (w: World, u: Unit): boolean => trustsMap(u.kind) && !knowsGround(w, u) && !u.active?.home;

/** Päivittää yksikön tiedon lähiympäristöstä ja tarkistaa, onko loppureitti yhä auki. */
export function lookAround(w: World, u: Unit): void {
  if (knowsGround(w, u)) return;
  const N = w.mapSize;
  const tile = tileOf(u, N);
  if (tile === u.navTile) return;
  u.navTile = tile;
  const r = unitSight(w, u.kind), ground = w.ground[u.team];
  let news = false;
  for (let y = Math.max(0, Math.floor(u.y - r)); y <= Math.min(N - 1, Math.floor(u.y + r)); y++) {
    for (let x = Math.max(0, Math.floor(u.x - r)); x <= Math.min(N - 1, Math.floor(u.x + r)); x++) {
      const dx = x + 0.5 - u.x, dy = y + 0.5 - u.y;
      if (dx * dx + dy * dy > r * r) continue;
      const i = idx(x, y, N);
      if (u.nav[i] !== ground[i]) { u.nav[i] = ground[i]; news = true; }
    }
  }
  if (news && u.goal) checkPath(w, u);
}

function checkPath(w: World, u: Unit): void {
  const N = w.mapSize;
  // pathI osoittaa oikaisun takia edelle, joten tarkistus alkaa siitä kohdasta, jossa yksikkö oikeasti on.
  let here = Math.min(u.pathI, u.path.length), best = Infinity;
  for (let i = here; i >= 0 && i >= u.pathI - LOOK_AHEAD - 1; i--) {
    if (i >= u.path.length) continue;
    const d = dist(u, centre(u.path[i], N));
    if (d < best) { best = d; here = i; }
  }
  for (let i = here; i < u.path.length; i++) {
    const t = u.path[i];
    if (!knownBlocked(u, t)) continue;
    // Rakennus kierretään: omista tiedetään aina, ja vihollisen muuri on selvästi muuri. Kartan väittämää jäätä ei uskota silmiä vastaan, joten sekin kierretään.
    if (trusting(w, u) && passable(u.claimed[t]) && u.claimed[t] !== T.ICE && u.nav[t] !== T.BUILDING) { u.pathI = Math.min(u.pathI, here); cutPath(u, i); return; }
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
  const n2 = w.mapSize * w.mapSize, map = ensurePlanMap(n2);
  for (let i = 0; i < n2; i++) map[i] = passable(u.claimed[i]) && u.claimed[i] !== T.ICE && u.nav[i] !== T.BUILDING ? u.claimed[i] : u.nav[i];
  return map;
}

/**
 * Muuttaa maastoa. Omistajan rakennuksista tietävät heti kaikki hänen joukkonsa, muusta vain ne, jotka näkevät paikan.
 * toRivals = miltä ruutu näyttää omistajan vastapuolelle. owner on null, kun muutos ei ole kenenkään rakennus.
 */
export function changeTerrain(w: World, tiles: number[], to: number, owner: PlayerId | null, toRivals = to): void {
  const side = owner === null ? 0 : w.players[owner].team;
  for (const tile of tiles) {
    for (let t = 0; t < w.ground.length; t++) w.ground[t][tile] = owner === null || t === side ? to : toRivals;
    w.changed.push({ tile, owner });
    if (owner !== null) for (const p of w.players) if (p.id === owner) p.ours.add(tile); else p.ours.delete(tile);
  }
  for (const u of w.units) {
    if (!knowsGround(w, u)) {
      const ground = w.ground[u.team];
      let news = false;
      const sight = unitSight(w, u.kind);
      for (const t of tiles) if (u.nav[t] !== ground[t] && (u.master === owner || dist(u, centre(t, w.mapSize)) <= sight)) { u.nav[t] = ground[t]; news = true; }
      if (!news) continue;
    }
    if (u.goal) checkPath(w, u);
  }
}

/** Vie käskyn mukana tulleelle kartalle omat rakennukset sellaisina kuin ne ovat nyt. */
export function stampBuildings(w: World, u: Unit): void {
  const ground = w.ground[u.team];
  for (const t of w.players[u.master].ours) u.nav[t] = ground[t];
}

/** Laskee reitin maaliin. */
export function plan(w: World, u: Unit, goal: Vec): void {
  u.goal = goal;
  u.pathI = 0; u.aim = null; u.cut = false; u.stuck = 0;
  u.checkX = u.x; u.checkY = u.y;
  const trust = trusting(w, u), map = believedMap(w, u), way = wayOf(u), mud = mudForWay(w, way);
  u.path = findPath(map, u, goal, way, mud, iceCostOf(w));
  if (u.active && goal === u.active.points[u.active.leg] && u.path.some((t) => map[t] === T.UNKNOWN)) joinMate(w, u, goal, map, mud);
  const N = w.mapSize;
  const last = u.path.length ? u.path[u.path.length - 1] : tileOf(u, N);
  u.partial = last !== tileOf(goal, N);
  if (trust) {
    const i = u.path.findIndex((t) => knownBlocked(u, t));
    if (i >= 0) cutPath(u, i);
  }
}

/** Tuntemattoman yli kuljetaan samaa reittiä kuin vieressä oleva, joka on lähtenyt samalla käskyllä: muuten ryhmä hajoaisi pienistä eroista. */
function joinMate(w: World, u: Unit, goal: Vec, map: Uint8Array, mud: Uint8Array | null): void {
  const a = u.active!, way = wayOf(u);
  for (const o of w.units) {
    const b = o.active;
    if (o === u || o.master !== u.master || !b || b.seq !== a.seq || b.leg !== a.leg || o.cut || o.goal !== b.points[b.leg] || wayOf(o) !== way || dist(o, u) > MATE_RADIUS) continue;
    let end = o.path.length - 1;
    while (end >= o.pathI && map[o.path[end]] !== T.UNKNOWN) end--;
    if (end < o.pathI) continue;
    const shared = o.path.slice(o.pathI, end + 1);
    if (!shared.every((t) => openTo(way, map[t]))) continue; // toinen ei vielä tiedä esteestä
    const N = w.mapSize;
    const head = findPath(map, u, centre(shared[0], N), way, mud, iceCostOf(w));
    if (head.at(-1) !== shared[0] || head.length > 2 * MATE_RADIUS) continue;
    const cost = searchCost();
    const tail = findPath(map, centre(shared[shared.length - 1], N), goal, way, mud, iceCostOf(w));
    w.plans += cost;
    const joined = [...head, ...shared.slice(1), ...tail];
    if (joined.length > u.path.length * 1.12 + 2) continue;
    u.path = joined;
    return;
  }
}

/** Tähtää kauimpaan polun kohtaan, johon on esteetön linja. */
function updateAim(w: World, u: Unit): void {
  const way = wayOf(u), N = w.mapSize;
  while (u.pathI < u.path.length && dist(u, centre(u.path[u.pathI], N)) < 0.45) u.pathI++;
  const n = u.path.length;
  if (u.pathI >= n) {
    u.aim = !u.cut && !u.partial ? u.goal : null;
    return;
  }
  const myTile = tileOf(u, N);
  const iceFine = !iceRisky(w) || u.nav[myTile] === T.ICE; // talvella jää on tavallista maata, sulavaa ei oikaista
  const mud = mudForWay(w, way);
  const onMud = mud !== null && mud[myTile] !== 0;
  const goalTile = tileOf(u.goal!, N);
  if (!u.cut && !u.partial && n - u.pathI <= LOOK_AHEAD && lineClear(u.nav, u, u.goal!, way, !iceFine && u.nav[goalTile] !== T.ICE, !onMud && mud && mud[goalTile] === 0 ? mud : null)) { u.pathI = n; u.aim = u.goal; return; }
  for (let i = Math.min(n - 1, u.pathI + LOOK_AHEAD); i > u.pathI; i--) {
    const t = u.path[i], c = centre(t, N);
    const avoid = !iceFine && u.nav[t] !== T.ICE;
    const avoidMud = !onMud && mud && mud[t] === 0 ? mud : null;
    if (lineClear(u.nav, u, c, way, avoid, avoidMud)) { u.pathI = i; u.aim = c; return; }
  }
  const next = centre(u.path[u.pathI], N);
  if (dist(u, next) > 2.5 && !lineClear(u.nav, u, next, way)) { plan(w, u, u.goal!); if (u.pathI < u.path.length) u.aim = centre(u.path[u.pathI], N); return; }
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
  const baseSpeed = effectiveSpeed(w, u);
  const { speed, waiting } = marchPace(w, u, baseSpeed);
  steer(w, u, u.aim, speed);

  if ((w.tick + u.id) % STUCK_CHECK === 0) {
    const moved = Math.abs(u.x - u.checkX) + Math.abs(u.y - u.checkY);
    u.checkX = u.x; u.checkY = u.y;
    if (waiting || speed < 1e-6) {
      u.stuck = 0;
    } else {
      u.stuck = moved < speed * STUCK_CHECK * 0.3 ? u.stuck + 1 : 0;
      if (u.stuck >= 2) {
        if (atEnd && d < (u.cut ? 4 : 2.5)) return true; // joku on jo paikalla, jäädään viereen
        u.ghostUntil = w.tick + TPS;
        if (u.stuck >= 4) plan(w, u, u.goal);
      }
    }
  }
  // Väärän sillan eteen pysähtyneen viereen pysähdytään myös.
  if (u.cut && atEnd && d < 3.5) {
    for (const o of w.units) if (o.blocked && o.team === u.team && o.orderSeq === u.orderSeq && o !== u && dist(o, u) < 1.2) return true;
  }
  return false;
}

/** Asettaa tämän askeleen kulkusuunnan kohti pistettä. */
export function steer(w: World, u: Unit, to: Vec, speed = effectiveSpeed(w, u)): void {
  const d = dist(u, to);
  if (d < 1e-6 || speed <= 0) return;
  const step = Math.min(speed, d);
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
    const budget = Math.max(PLAN_BUDGET, Math.round(PLAN_BUDGET * (w.mapSize / MAP_SIZE)));
    if (w.plans >= budget) return; // suuri joukko lähtee liikkeelle muutaman askeleen aikana
    plan(w, u, goal);
    w.plans += searchCost() + 200; // lyhytkin haku maksaa jotain
  }
  if (!follow(w, u)) return;
  if (u.cut) { block(w, u); return; }
  if (!last) { a.leg++; return; }
  if (a.ground) {
    const weapon = STATS[u.kind].weapon, d = dist(u, a.center);
    if (weapon && d <= weapon.range && d >= weapon.minRange) { a.onsite = true; halt(u); return; }
    if (weapon && d > weapon.range) { block(w, u); return; }
  }
  if (u.partial && (trustsMap(u.kind) || (!u.build && !u.gather)) && dist(u, goal) > 4) { block(w, u); return; }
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

function block(w: World, u: Unit): void {
  const a = u.active!;
  if (!isChief(u.kind) && !a.home) {
    const from = u.current?.from ?? a.from;
    const seq = a.seq;
    u.blocked = false; u.blockedAhead = null;
    u.build = null; u.spot = null;
    u.current = null; u.queue = [];
    u.active = null;
    if (u.autoDig) { u.autoDig = false; u.wantBurrow = false; }
    u.finished = { seq, from };
    halt(u);
    if (!isHome(w, u, from)) {
      const spot = homeSpot(w, u, from);
      u.active = {
        seq, kind: 'move', points: [spot], leg: 0, strength: 1, center: vec(spot), dest: vec(spot),
        home: true, from: vec(from), onsite: false, arrivedAt: 0, targetId: 0,
      };
    } else {
      u.post = vec(u);
    }
    return;
  }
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

/** Mahtuuko yksikkö oikeasti pisteeseen. avoidIce = ruuhkatyöntö ei saa työntää siltaa/rantaa pitkin kulkevaa sulavalle jäälle. */
function free(w: World, u: Unit, x: number, y: number, avoidIce = false): boolean {
  const N = w.mapSize, tx = Math.floor(x), ty = Math.floor(y);
  if (!inMap(tx, ty, N)) return false;
  const cell = w.ground[u.team][idx(tx, ty, N)];
  return openTo(wayOf(u), cell) && (!avoidIce || cell !== T.ICE);
}

function shift(w: World, u: Unit, dx: number, dy: number, avoidIce = false): void {
  const xOk = free(w, u, u.x + dx, u.y, avoidIce), yOk = free(w, u, u.x, u.y + dy, avoidIce);
  // Vinottain ei pujahdeta kahden kulmittaisen esteen välistä.
  if ((xOk || yOk) && free(w, u, u.x + dx, u.y + dy, avoidIce)) { u.x += dx; u.y += dy; }
  else if (xOk) u.x += dx;
  else if (yOk) u.y += dy;
}

/** Siirtää yksiköt tämän askeleen verran ja työntää päällekkäiset erilleen. */
export function moveAll(w: World): void {
  for (const u of w.units) if (u.vx !== 0 || u.vy !== 0) shift(w, u, u.vx, u.vy);
  const units = w.units.filter((u) => solid(w, u));
  const N = w.mapSize, iceOn = iceRisky(w), night = w.climate.isNight;
  for (let i = 0; i < units.length; i++) {
    const a = units[i];
    const avoidA = iceOn && w.ground[a.team][tileOf(a, N)] !== T.ICE;
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      if (dx > BODY || dx < -BODY || dy > BODY || dy < -BODY || layerOf(a) !== layerOf(b)) continue;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d >= BODY || (a.team !== b.team && (cloaked(w, a) || cloaked(w, b) || (night && (a.kind === 'spy' || b.kind === 'spy'))))) continue; // näkymätön ei saa paljastua tönimisestä
      if (d < 0.01) { dx = (a.id % 2 ? 0.01 : -0.01); dy = ((b.id % 3) - 1) * 0.01; d = Math.sqrt(dx * dx + dy * dy); }
      const push = Math.min(0.05, (BODY - d) * 0.25) / d;
      const wa = a.rooted ? 0 : b.rooted ? 2 : 1;
      const wb = b.rooted ? 0 : a.rooted ? 2 : 1;
      if (wa) shift(w, a, -dx * push * wa, -dy * push * wa, avoidA);
      if (wb) shift(w, b, dx * push * wb, dy * push * wb, iceOn && w.ground[b.team][tileOf(b, N)] !== T.ICE);
    }
  }
}

/** Lähetit, työssä olevat työläiset, matkalla olevat scoutit ja maan alla kulkevat pujahtavat muiden ohi. */
const solid = (w: World, u: Unit): boolean =>
  u.kind !== 'messenger' && !u.burrowed && !(u.kind === 'worker' && (u.gather !== null || u.build !== null)) && !(u.kind === 'scout' && (u.vx !== 0 || u.vy !== 0)) && u.ghostUntil <= w.tick;
