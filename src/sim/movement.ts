// Suunnistus ja liike. Yksikkö uskoo käskynsä karttaan ja siihen, mitä se itse näkee;
// oikea maasto vaikuttaa vain siihen, mihin se oikeasti mahtuu.
import { continueAreaCombat, continueAreaWork } from './area';
import { isDamaged, isMachineDamaged } from './buildings';
import { effectiveSpeed, iceCostOf, iceRisky, mudForWay, unitSight } from './climate';
import { breaksIce, iceToAvoid, occupiedIce } from './naval';
import { homeSpot, isHome } from './places';
import { OPEN, SHORE_ONLY, besideBuilding, cutOff, findPath, lineClear, openTo, searchCost, slotsAround, wadeOpen, type Way } from './path';
import type { Regions } from './regions';
import { stunned } from './shield';
import { MAP_SIZE, T, TPS, passable, type PlayerId, type Vec } from './types';
import { canWade, groundGun, isChief, isShip, layerOf, strikesFromShore, strikesOnOrder, trustsMap, wayOf } from './units';
import { anyIce } from './weather';
import { cloaked, dist, knowsGround, tileOf, vec, type Unit, type World } from './world';

const SETTLE_TICKS = 6;    // hyökkäyksen tai fightin lopuksi katsotaan vielä ympärille

const BODY = 0.8;          // yksiköiden vähimmäisväli
const SHIP_BODY = 1.6;     // laivojen vähimmäisväli (laivat ovat isompia)
const SEA_BODY = 1.2;      // laivan ja soutuveneen vähimmäisväli
const LOOK_AHEAD = 28;     // montako polun solmua oikaistaan kerralla
const STUCK_CHECK = 10;    // askelia tarkistusten välillä
const PLAN_BUDGET = 5000;  // näin monta ruutua käskyjen reittihaut saavat käydä läpi askeleella, loput jonottavat
const MATE_RADIUS = 6;     // näin lähellä toisiaan olevat kulkevat tuntemattoman yli yhdessä
const COHESION_MAX = 22;   // marssiryhmän enimmäisetäisyys tahdin sovittamiseen
const COHESION_MAX2 = COHESION_MAX * COHESION_MAX;
const WAIT_SLOW = 1.5;     // etumatka ruutuina, jonka jälkeen nopeampi alkaa hidastaa
const CATCH_UP = 1.5;      // laivastossa näin monta ruutua paikastaan jäänyt laiva ajaa täyttä vauhtia
const WAIT_STOP = 3.5;     // etumatka ruutuina, jossa nopeampi pysähtyy odottamaan hitaampia

interface MarchCohort {
  minSpeed: number;
  minProg: number;
  minX: number; maxX: number;
  minY: number; maxY: number;
  count: number;
  xs: Float64Array;
  ys: Float64Array;
  speeds: Float64Array;
  progs: Float64Array;
  flag: { x: number; y: number; speed: number; prog: number } | null; // laivaston lippulaiva
}
let marchWorld: World | null = null;
let marchTick = -1;
/** Unohtaa askelkohtaisen välimuistin, kun maailmaa on muutettu askelten välissä (dev.ts). */
export function forgetMarchCache(): void { marchWorld = null; }
const marchInfo = new Map<string, MarchCohort>();
const marchPool: MarchCohort[] = [];
let marchPoolUsed = 0;
let marchProgArr = new Float64Array(1024);
let marchProgTick = new Int32Array(1024);
let marchProgStamp = 0;
const marchProgOverflow = new Map<number, number>();
let marchWaiting = false;

function allocCohort(): MarchCohort {
  if (marchPoolUsed < marchPool.length) {
    const c = marchPool[marchPoolUsed++];
    c.count = 0;
    c.flag = null;
    return c;
  }
  const c: MarchCohort = {
    minSpeed: Infinity, minProg: Infinity,
    minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity,
    count: 0,
    xs: new Float64Array(64),
    ys: new Float64Array(64),
    speeds: new Float64Array(64),
    progs: new Float64Array(64),
    flag: null,
  };
  marchPool.push(c);
  marchPoolUsed++;
  return c;
}

function pushCohortMember(c: MarchCohort, x: number, y: number, speed: number, prog: number): void {
  const n = c.count;
  if (n >= c.xs.length) {
    const cap = c.xs.length * 2;
    const xs = new Float64Array(cap), ys = new Float64Array(cap), sp = new Float64Array(cap), pr = new Float64Array(cap);
    xs.set(c.xs); ys.set(c.ys); sp.set(c.speeds); pr.set(c.progs);
    c.xs = xs; c.ys = ys; c.speeds = sp; c.progs = pr;
  }
  c.xs[n] = x; c.ys[n] = y; c.speeds[n] = speed; c.progs[n] = prog;
  c.count = n + 1;
}

/** Jäljellä oleva murtoviivan pituus pisteestä from pisteiden points[leg..last] kautta. */
export function remainingDist(from: Vec, points: readonly Vec[], leg: number): number {
  const len = points.length;
  if (leg >= len) return 0;
  let p = points[leg]!;
  let dx = from.x - p.x, dy = from.y - p.y;
  let sum = Math.sqrt(dx * dx + dy * dy);
  for (let i = leg; i + 1 < len; i++) {
    const q = points[i + 1]!;
    dx = p.x - q.x; dy = p.y - q.y;
    sum += Math.sqrt(dx * dx + dy * dy);
    p = q;
  }
  return sum;
}

function getMarchInfo(w: World): Map<string, MarchCohort> {
  if (marchWorld === w && marchTick === w.tick) return marchInfo;
  marchWorld = w;
  marchTick = w.tick;
  marchInfo.clear();
  marchPoolUsed = 0;
  marchProgStamp++;
  if (marchProgStamp === 0x7fffffff) { marchProgTick.fill(0); marchProgStamp = 1; }
  marchProgOverflow.clear();
  const units = w.units;
  for (let i = 0; i < units.length; i++) {
    const o = units[i]!;
    const a = o.active;
    if (o.dead || !a || a.march === undefined || a.onsite || a.home || a.arrivedAt > 0) continue;
    if (o.target !== 0 || o.siege !== 0 || o.rooted || o.stuck >= 2 || o.iceStuck > w.tick) continue;
    const speed = effectiveSpeed(w, o);
    const rem = remainingDist(o, a.points, a.leg);
    const prog = progress(a, rem);
    if (o.id < marchProgArr.length) {
      marchProgArr[o.id] = prog;
      marchProgTick[o.id] = marchProgStamp;
    } else if (o.id < 8192) {
      const cap = Math.max(o.id + 256, marchProgArr.length * 2);
      const na = new Float64Array(cap), nt = new Int32Array(cap);
      na.set(marchProgArr); nt.set(marchProgTick);
      marchProgArr = na; marchProgTick = nt;
      marchProgArr[o.id] = prog;
      marchProgTick[o.id] = marchProgStamp;
    } else {
      marchProgOverflow.set(o.id, prog);
    }
    let c = marchInfo.get(a.march);
    if (!c) {
      c = allocCohort();
      c.minSpeed = speed; c.minProg = prog;
      c.minX = o.x; c.maxX = o.x; c.minY = o.y; c.maxY = o.y;
      pushCohortMember(c, o.x, o.y, speed, prog);
      marchInfo.set(a.march, c);
    } else {
      if (speed < c.minSpeed) c.minSpeed = speed;
      if (prog < c.minProg) c.minProg = prog;
      if (o.x < c.minX) c.minX = o.x;
      if (o.x > c.maxX) c.maxX = o.x;
      if (o.y < c.minY) c.minY = o.y;
      if (o.y > c.maxY) c.maxY = o.y;
      pushCohortMember(c, o.x, o.y, speed, prog);
    }
    if (a.fleet && o.kind === 'flagship' && !c.flag) c.flag = { x: o.x, y: o.y, speed, prog };
  }
  return marchInfo;
}

/** Marssin eteneminen: kuljettu matka. Laivastossa jäljellä oleva matka miinusmerkkisenä: kun se on kaikilla sama, laivat ovat
 *  toisiinsa nähden samoilla paikoilla kuin perillä, eli lippulaiva on keskellä myös matkalla. */
const progress = (a: { startRem?: number; fleet?: true }, rem: number): number => (a.fleet ? 0 : a.startRem ?? rem) - rem;

/** Palauttaa yksikön marssivauhdin (ja asettaa marchWaiting): sovittaa nopeuden ryhmän hitaimpaan ja odottaa jäljessä olevia.
 *  Laivastossa verrataan vain lippulaivaan: edellä olevat odottavat sitä ja jääneet ottavat paikkansa kiinni. */
function marchPace(w: World, u: Unit, baseSpeed: number): number {
  marchWaiting = false;
  const a = u.active;
  if (!a || a.march === undefined || a.onsite || a.home || a.arrivedAt > 0 || u.goal !== a.points[a.leg]) {
    return baseSpeed;
  }
  if (u.stuck >= 2) return baseSpeed;
  const c = getMarchInfo(w).get(a.march);
  if (!c || c.count <= 1) return baseSpeed;

  let minSpeed = c.minSpeed;
  let minProg = c.minProg;
  if (a.fleet) {
    // Lippulaiva ei odota ketään, joten laivasto ei voi jäädä odottamaan toisiaan. Taisteleva tai tuhoutunut ei johda.
    const f = c.flag;
    if (!f || u.kind === 'flagship' || (f.x - u.x) ** 2 + (f.y - u.y) ** 2 > COHESION_MAX2) return baseSpeed;
    minSpeed = f.speed;
    minProg = f.prog;
  }
  const spanX = c.maxX - c.minX, spanY = c.maxY - c.minY;
  if (!a.fleet && spanX * spanX + spanY * spanY > COHESION_MAX2) {
    minSpeed = Infinity;
    minProg = Infinity;
    let count = 0;
    const ux = u.x, uy = u.y;
    const xs = c.xs, ys = c.ys, speeds = c.speeds, progs = c.progs, n = c.count;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - ux;
      if (dx > COHESION_MAX || dx < -COHESION_MAX) continue;
      const dy = ys[i] - uy;
      if (dy > COHESION_MAX || dy < -COHESION_MAX || dx * dx + dy * dy > COHESION_MAX2) continue;
      count++;
      const s = speeds[i];
      if (s < minSpeed) minSpeed = s;
      const pr = progs[i];
      if (pr < minProg) minProg = pr;
      if (minSpeed === c.minSpeed && minProg === c.minProg && count > 1) break; // pienempää ei koko ryhmässä ole
    }
    if (count <= 1) return baseSpeed;
  }

  const pace = baseSpeed < minSpeed ? baseSpeed : minSpeed;
  let prog: number;
  if (u.id < marchProgArr.length && marchProgTick[u.id] === marchProgStamp) {
    prog = marchProgArr[u.id];
  } else {
    const ov = marchProgOverflow.get(u.id);
    if (ov !== undefined) prog = ov;
    else {
      const rem = remainingDist(u, a.points, a.leg);
      prog = progress(a, rem);
    }
  }
  const lead = prog - minProg;
  if (a.fleet && lead < 0) return pace + (baseSpeed - pace) * Math.min(1, -lead / CATCH_UP);
  if (lead >= WAIT_STOP) { marchWaiting = true; return 0; }
  if (lead > WAIT_SLOW) {
    const factor = 1 - (lead - WAIT_SLOW) / (WAIT_STOP - WAIT_SLOW);
    marchWaiting = true;
    return pace * factor;
  }
  return pace;
}
let planMap = new Uint8Array(MAP_SIZE * MAP_SIZE);
function ensurePlanMap(n2: number): Uint8Array {
  if (n2 > planMap.length) planMap = new Uint8Array(n2);
  return planMap.length === n2 ? planMap : planMap.subarray(0, n2);
}

const centre = (t: number, N: number): Vec => ({ x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 });
/** Ruudut, joita yksikkö välttää: laiva kartan miinoja, muut mutaa. Miinalaiva raivaa miinat, joten se ei kierrä niitä. */
export const roughFor = (w: World, u: Unit, way: Way = wayOf(u)): Uint8Array | null => (way === 'sail' ? (u.kind === 'minelayer' ? null : u.mined) : mudForWay(w, way));
const knownBlocked = (u: Unit, t: number): boolean => !openTo(wayOf(u), u.nav[t]);
/**
 * Saariston saaret ja merialueet reitinhakuun: mahdoton matka toiselle saarelle tai merelle hylätään heti (path.ts, sameRegionGoal).
 * Mantereella jää ja sillat yhdistävät alueita, joten ei käytetä. Maa ja vesi eivät muutu, joten kartta voi olla tästä väärässä
 * vain väärennöksen takia: jos pelaajan piirrosta on väärennetty, hylkäys jätetään pois, jotta väärennetty salmi tai saari
 * johtaa joukot harhaan kuten ennenkin (haku tehdään silloin kokonaan pelaajan kartalla).
 */
export function regionsOf(w: World, u?: { owner: number; master: number }): Regions | null {
  if (w.mapKind !== 'archipelago') return null;
  if (u) for (const f of w.forgeries) if ((f.owner === u.owner || f.owner === u.master) && f.tiles.size > 0) return null;
  return w.regions;
}
/** Väittikö käskyn kartta ruutua kuljettavaksi tällä kulkutavalla: maata kävelijälle, avovettä laivalle. Jäätä ei uskota silmiä vastaan. */
const claimedOpen = (way: Way, c: number): boolean => (way === 'sail' ? c === T.WATER : passable(c) && c !== T.ICE);
/** Taistelujoukko ja komentajat luottavat karttaan, muut omiin silmiinsä. Lentävä ei tarvitse karttaa. */
const trusting = (w: World, u: Unit): boolean => trustsMap(u.kind) && !knowsGround(w, u) && !u.active?.home;

/** Päivittää yksikön tiedon lähiympäristöstä ja tarkistaa, onko loppureitti yhä auki. */
export function lookAround(w: World, u: Unit): void {
  if (knowsGround(w, u)) return;
  const N = w.mapSize;
  const tile = tileOf(u, N);
  if (tile === u.navTile) return;
  u.navTile = tile;
  const r = unitSight(w, u.kind, u), ground = w.ground[u.team];
  let news = false;
  const nav = u.nav, r2 = r * r;
  const x0 = Math.max(0, Math.floor(u.x - r)), x1 = Math.min(N - 1, Math.floor(u.x + r)), y1 = Math.min(N - 1, Math.floor(u.y + r));
  for (let y = Math.max(0, Math.floor(u.y - r)); y <= y1; y++) {
    const dy = y + 0.5 - u.y, row = y * N;
    for (let x = x0; x <= x1; x++) {
      const i = row + x;
      if (nav[i] === ground[i]) continue; // lähes aina: etäisyys lasketaan vain muuttuneille
      const dx = x + 0.5 - u.x;
      if (dx * dx + dy * dy <= r2) { nav[i] = ground[i]; news = true; }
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
    if (trusting(w, u) && claimedOpen(wayOf(u), u.claimed[t]) && u.nav[t] !== T.BUILDING) { u.pathI = Math.min(u.pathI, here); cutPath(u, i); return; }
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
  if (!trusting(w, u) || u.claimed === u.nav) return u.nav;
  // Kartan väite kuljettavasta ruudusta pitää, vaikka silmät sanoisivat muuta: muuten joukko kiertäisi itse.
  // Laivalle väite avovedestä pitää samoin: väärennetty salmi johtaa sen rantaan.
  const n2 = w.mapSize * w.mapSize, map = ensurePlanMap(n2);
  const claimed = u.claimed, nav = u.nav;
  const BLD = T.BUILDING;
  if (isShip(u.kind)) {
    const WATER = T.WATER;
    for (let i = 0; i < n2; i++) {
      const c = claimed[i], n = nav[i];
      map[i] = c === WATER && n !== BLD ? c : n;
    }
    return map;
  }
  const GRASS = T.GRASS, BRIDGE = T.BRIDGE;
  for (let i = 0; i < n2; i++) {
    const c = claimed[i], n = nav[i];
    map[i] = (c === GRASS || c === BRIDGE) && n !== BLD ? c : n;
  }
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
      const sight = unitSight(w, u.kind, u);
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

/** Saako yksikkö lähteä kahlaamaan laivan luo. Työläinen ja vakooja lyövät vain hyökkäyskäskystä. */
export const mayWade = (u: Unit): boolean => strikesFromShore(u.kind) && !u.burrowed && (!strikesOnOrder(u.kind) || u.active?.kind === 'attack');
/** Onko maali rantavedessä, johon yksikkö on käsketty: käskyn oma paikka tai paikka, johon se jäi käskyn jälkeen. Jäälle annettu
 *  käsky ei vie veteen, kun jää on sulanut (Step.wet). Työ, kyytiin nousu ja seuraaminen hoituvat maalta. */
const sentToWater = (u: Unit, goal: Vec): boolean => canWade(u.kind) && !u.burrowed && !u.oars
  && (goal === u.post || (u.active !== null && u.current?.wet === true && goal === u.active.points[u.active.points.length - 1]));

/** Laskee reitin maaliin. */
export function plan(w: World, u: Unit, goal: Vec): void {
  u.goal = goal;
  u.pathI = 0; u.aim = null; u.cut = false; u.stuck = 0;
  u.checkX = u.x; u.checkY = u.y;
  const N = w.mapSize, trust = trusting(w, u), map = believedMap(w, u);
  // Veteen mennään vain lyömään laivaa tai kun käskyn maali on siellä: muuten joukko hajoaisi, kun osa oikoisi lahtien yli, ja
  // laivaa seuraava tai kyytiin nouseva kahlaisi turhaan. Vedestä nousee aina itse.
  u.wade = map[tileOf(goal, N)] === T.WATER && ((u.target !== 0 && mayWade(u)) || sentToWater(u, goal));
  const way = wayOf(u), mud = roughFor(w, u, way);
  const avoid = way === 'sail' ? iceToAvoid(w, u) : NO_TILES;
  u.path = avoid.length > 0 ? sailAround(w, u, goal, map, avoid, mud) : findPath(map, u, goal, way, mud, iceCostOf(w), regionsOf(w, u), u.safe);
  if (u.active && goal === u.active.points[u.active.leg] && u.path.some((t) => map[t] === T.UNKNOWN)) joinMate(w, u, goal, map, mud);
  if (way === 'wade') u.wade = u.path.some((t) => map[t] === T.WATER);
  const last = u.path.length ? u.path[u.path.length - 1] : tileOf(u, N);
  u.partial = last !== tileOf(goal, N);
  if (trust) {
    const i = u.path.findIndex((t) => knownBlocked(u, t));
    if (i >= 0) cutPath(u, i);
  }
}

const NO_TILES: number[] = [];
let aroundMap = new Uint8Array(0);
const AROUND_SLACK = 1.5; // kiertotie kelpaa, jos se päättyy enintään näin kauas suoran reitin päästä

/**
 * Jäätä rikkovan laivan reitti: jääruudut, joilla laiva näkee joukon seisovan, kierretään (naval.ts). Jos kiertotietä ei ole,
 * laiva menee suoraan ja rikkoo ensimmäisen tällaisen ruudun (Unit.icePlow).
 */
function sailAround(w: World, u: Unit, goal: Vec, map: Uint8Array, avoid: readonly number[], mined: Uint8Array | null): number[] {
  const n2 = map.length, cost = iceCostOf(w), regions = regionsOf(w, u);
  if (aroundMap.length < n2) aroundMap = new Uint8Array(n2);
  const blocked = aroundMap.length === n2 ? aroundMap : aroundMap.subarray(0, n2);
  blocked.set(map);
  for (const t of avoid) blocked[t] = T.BUILDING;
  const around = findPath(blocked, u, goal, 'sail', mined, cost, regions);
  const straight = findPath(map, u, goal, 'sail', mined, cost, regions);
  const N = w.mapSize;
  const end = (p: number[]): Vec => (p.length > 0 ? centre(p[p.length - 1], N) : vec(u));
  if (straight.length === 0 || dist(end(around), end(straight)) <= AROUND_SLACK) return around;
  u.icePlow = straight.find((t) => avoid.includes(t)) ?? -1;
  return straight;
}

/** Jäätä rikkova laiva ei aja jäällä seisovan joukon alle, jos se voi kiertää (naval.ts). Palauttaa false, jos laiva odottaa tämän askeleen. */
function mayBreak(w: World, u: Unit): boolean {
  const N = w.mapSize, here = tileOf(u, N);
  const nx = Math.floor(u.x + u.vx), ny = Math.floor(u.y + u.vy);
  if (nx < 0 || ny < 0 || nx >= N || ny >= N) return true;
  const next = ny * N + nx;
  if (next === here || next === u.icePlow || !occupiedIce(w, u, next)) return true;
  if (u.goal) plan(w, u, u.goal);
  if (u.icePlow === next) return true;
  // Odotetaan ja keskitytään omaan ruutuun, josta kiertotie lähtee kulmia leikkaamatta.
  u.iceDodge = w.tick + TPS;
  const c = centre(here, N), d = dist(u, c), step = Math.min(d, effectiveSpeed(w, u));
  u.vx = d > 1e-6 ? ((c.x - u.x) / d) * step : 0;
  u.vy = d > 1e-6 ? ((c.y - u.y) / d) * step : 0;
  u.aim = null;
  return false;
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
    const head = findPath(map, u, centre(shared[0], N), way, mud, iceCostOf(w), regionsOf(w, u));
    if (head.at(-1) !== shared[0] || head.length > 2 * MATE_RADIUS) continue;
    const cost = searchCost();
    const tail = findPath(map, centre(shared[shared.length - 1], N), goal, way, mud, iceCostOf(w), regionsOf(w, u));
    w.plans += cost;
    const joined = [...head, ...shared.slice(1), ...tail];
    if (joined.length > u.path.length * 1.12 + 2) continue;
    u.path = joined;
    return;
  }
}

const aimCand: Vec = { x: 0, y: 0 };

/** Alun kotimatkalla olevan soutajan (scout, envoy.ts) reitin osuus, joka jatkuu samassa maastossa: viimeinen kohta ennen rantaviivaa. Muilla koko reitti. */
function legEnd(u: Unit, split: boolean, wet: boolean, last: number): number {
  if (!split) return last;
  let i = u.pathI;
  while (i <= last && (u.nav[u.path[i]] === T.WATER) === wet) i++;
  return i - 1;
}

/** Tähtää kauimpaan polun kohtaan, johon on esteetön linja. */
function updateAim(w: World, u: Unit): void {
  const way = wayOf(u), N = w.mapSize;
  const path = u.path, n = path.length;
  while (u.pathI < n) {
    const t = path[u.pathI];
    const dx = u.x - ((t % N) + 0.5), dy = u.y - (Math.floor(t / N) + 0.5);
    if (dx * dx + dy * dy >= 0.45 * 0.45) break;
    u.pathI++;
  }
  if (u.pathI >= n) {
    u.aim = !u.cut && !u.partial ? u.goal : null;
    return;
  }
  // Jäällä seisovaa joukkoa kiertävä laiva kulkee reittiä ruutu kerrallaan oikaisematta.
  if (u.iceDodge > w.tick) { u.aim = centre(path[u.pathI], N); return; }
  const myTile = tileOf(u, N);
  const iceFine = !iceRisky(w) || u.nav[myTile] === T.ICE; // talvella jää on tavallista maata, sulavaa ei oikaista
  const mud = roughFor(w, u, way);
  const onMud = mud !== null && mud[myTile] !== 0;
  // Alussa saapuva scout oikaisee merellä vain vettä ja maalla vain maata pitkin: muuten ratsu vaihtuisi rannan mutkassa hetkeksi takaisin veneeksi.
  // Vain kotimatkalla (safe): muiden scoutien ja lähettien soutu pysyy ennallaan, jotta sääntö ei muuta Saariston otteluiden kulkua.
  const split = way === 'row' && u.safe, wet = u.nav[myTile] === T.WATER, end = Math.min(n - 1, u.pathI + LOOK_AHEAD), leg = legEnd(u, split, wet, end);
  const legWay: Way = !split ? way : wet ? 'sail' : 'walk', only = !split ? undefined : wet ? SHORE_ONLY.wet : SHORE_ONLY.dry;
  const near = !u.cut && !u.partial && n - u.pathI <= LOOK_AHEAD, goalTile = near ? tileOf(u.goal!, N) : 0;
  if (near && leg === n - 1 && lineClear(u.nav, u, u.goal!, legWay, !iceFine && u.nav[goalTile] !== T.ICE, !onMud && mud && mud[goalTile] === 0 ? mud : null, only)) { u.pathI = n; u.aim = u.goal; return; }
  for (let i = leg; i > u.pathI; i--) {
    const t = path[i];
    aimCand.x = (t % N) + 0.5;
    aimCand.y = Math.floor(t / N) + 0.5;
    const avoid = !iceFine && u.nav[t] !== T.ICE;
    const avoidMud = !onMud && mud && mud[t] === 0 ? mud : null;
    if (lineClear(u.nav, u, aimCand, legWay, avoid, avoidMud, only)) { u.pathI = i; u.aim = { x: aimCand.x, y: aimCand.y }; return; }
  }
  const next = centre(path[u.pathI], N);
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
  const speed = marchPace(w, u, baseSpeed);
  const waiting = marchWaiting;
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
  if (u.wade) u.wade = false;
  u.goal = null; u.path = []; u.pathI = 0; u.aim = null; u.cut = false; u.partial = false; u.stuck = 0;
}

/** Vie aktiivista liikekäskyä eteenpäin. */
export function followOrder(w: World, u: Unit): void {
  if (u.area !== null && u.build !== null) {
    if (u.build.unitId !== undefined) {
      const target = w.byId.get(u.build.unitId);
      if (!target || target.team !== u.team || !isMachineDamaged(w, target)) {
        u.active = null; u.build = null; u.spot = null; halt(u);
        if (continueAreaWork(w, u)) return;
        u.area = null; u.post = vec(u); u.stepDone = true;
        return;
      }
    } else if (u.build.id !== 0) {
      const site = w.buildings.find((b) => b.id === u.build!.id);
      if (!site || (u.build.repair ? !isDamaged(site) : site.done)) {
        u.active = null; u.build = null; u.spot = null; halt(u);
        if (continueAreaWork(w, u)) return;
        u.area = null; u.post = vec(u); u.stepDone = true;
        return;
      }
    }
  }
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
    const weapon = groundGun(u.kind), d = dist(u, a.center);
    if (weapon && d <= weapon.range && d >= weapon.minRange) { a.onsite = true; halt(u); return; }
    if (weapon && d > weapon.range) { block(w, u); return; }
  }
  if (u.partial && (trustsMap(u.kind) || (!u.build && !u.gather)) && dist(u, goal) > 4) { block(w, u); return; }
  // Hyökkäys- ja fight-käsky päättyvät vasta, kun alueella ei enää ole ketään: kohteen nähnyt yksikkö ei tule tänne.
  if (a.kind === 'attack' || u.current?.fight) {
    a.onsite = true;
    if (a.arrivedAt === 0) a.arrivedAt = w.tick;
    if (w.tick - a.arrivedAt < SETTLE_TICKS) return;
    if (u.area !== null && (u.area.kind === 'attack' || u.area.kind === 'fight')) {
      if (continueAreaCombat(w, u)) return;
      u.area = null;
    }
    if (u.autoDig) { u.autoDig = false; u.wantBurrow = false; } // ketään ei löytynyt: nousee silti pintaan
  }
  if (u.area !== null && !u.build && !u.gather && (u.area.kind === 'repair' || u.area.kind === 'assist' || u.area.kind === 'gather')) {
    u.area.arrived = true;
    u.active = null;
    halt(u);
    if (continueAreaWork(w, u)) return;
    u.area = null;
    u.post = vec(u);
    u.stepDone = true;
    return;
  }
  u.active = null;
  u.post = u.wading && (a.kind === 'attack' || !isWet(w, goal)) ? slotsAround(u.nav, u, 1)[0] ?? vec(u) : vec(u); // laivan lyönyt nousee maalle, veteen käsketty jää sinne
  halt(u);
  if (!a.home && !u.build && !(u.gather && u.area)) u.stepDone = true; // rakentaminen ja aluekeruu jatkuvat perillä
}

/** Kun kaikki käskyt on täytetty, joukko kävelee kotiin, jos asetus on päällä. */
export function goHome(w: World, u: Unit): void {
  const f = u.finished;
  if (!u.returnHome || !f || u.active || u.current || u.gather || u.blocked || u.rooted || isHome(w, u, f.from)) return;
  const spot = homeSpot(w, u, f.from);
  halt(u);
  u.active = {
    seq: f.seq, kind: 'move', points: [spot], leg: 0, center: vec(spot), dest: vec(spot), home: true, from: f.from, onsite: false, arrivedAt: 0, targetId: 0,
  };
}

function block(w: World, u: Unit): void {
  const a = u.active!;
  if (!isChief(u.kind) && !a.home) {
    const from = u.current?.from ?? a.from;
    const seq = a.seq;
    u.blocked = false; u.blockedAhead = null;
    u.build = null; u.spot = null; u.area = null;
    u.current = null; u.queue = [];
    u.active = null;
    if (u.autoDig) { u.autoDig = false; u.wantBurrow = false; }
    u.finished = { seq, from };
    halt(u);
    if (!isHome(w, u, from)) {
      const spot = homeSpot(w, u, from);
      u.active = {
        seq, kind: 'move', points: [spot], leg: 0, center: vec(spot), dest: vec(spot),
        home: true, from: vec(from), onsite: false, arrivedAt: 0, targetId: 0,
      };
    } else {
      u.post = vec(u);
    }
    return;
  }
  u.blocked = true;
  u.build = null; u.spot = null; u.area = null;
  u.blockedAt = u.current?.id ?? '';
  u.blockedAhead = { seq: u.active!.seq, chart: u.claimed, points: u.active!.points.slice(u.active!.leg) };
  u.current = null; // loput vaiheet jäävät odottamaan uutta käskyä
  u.active = null;
  u.post = vec(u);
  halt(u);
}

const isWet = (w: World, p: Vec): boolean => w.ground[0][tileOf(p, w.mapSize)] === T.WATER;

/** Vapaa yksikkö palaa paikalleen, jos taistelu tai tungos on vienyt sen sivuun. */
export function holdPost(w: World, u: Unit): void {
  if (u.goal !== u.post) {
    if (u.goal) halt(u);
    if (dist(u, u.post) < 1.5 && !(u.wading && !isWet(w, u.post))) return; // vedestä noustaan aina
    plan(w, u, u.post);
  }
  if (follow(w, u)) { halt(u); u.post = vec(u); }
}

function shift(w: World, u: Unit, dx: number, dy: number, avoidIce = false): void {
  const N = w.mapSize, ground = w.ground[u.team], way = wayOf(u), open = OPEN[way];
  if (way === 'wade') { shiftWader(u, ground, N, dx, dy, avoidIce); return; }
  const ux = u.x, uy = u.y;
  const nx = ux + dx, ny = uy + dy;
  const tx0 = Math.floor(ux), ty0 = Math.floor(uy);
  const tx1 = Math.floor(nx), ty1 = Math.floor(ny);
  const ICE = T.ICE;
  // Hallinnasta vapautunut voi seistä portissa, joka on sen omalle puolelle kiinni: ruudun sisällä saa liikkua, jotta se pääsee ulos.
  if (tx1 === tx0 && ty1 === ty0 && ground[ty0 * N + tx0] === T.BUILDING) { u.x = nx; u.y = ny; return; }
  let xOk = false;
  if (tx1 >= 0 && tx1 < N && ty0 >= 0 && ty0 < N) {
    const c = ground[ty0 * N + tx1];
    xOk = open[c] === 1 && (!avoidIce || c !== ICE);
  }
  let yOk = false;
  if (tx0 >= 0 && tx0 < N && ty1 >= 0 && ty1 < N) {
    const c = ground[ty1 * N + tx0];
    yOk = open[c] === 1 && (!avoidIce || c !== ICE);
  }
  // Vinottain ei pujahdeta kahden kulmittaisen esteen välistä.
  if (xOk || yOk) {
    if (tx1 >= 0 && tx1 < N && ty1 >= 0 && ty1 < N) {
      const c = ground[ty1 * N + tx1];
      if (open[c] === 1 && (!avoidIce || c !== ICE)) { u.x = nx; u.y = ny; return; }
    }
    if (xOk) u.x = nx;
    else u.y = ny;
  }
}

/** Kahlaajan siirto: maalle kuten kävelijä, veteen vain rantaan. Omassa ruudussaan saa aina liikkua, jotta vedestä pääsee pois, ja jos
 *  eteen on rakennettu, myös rakennuksen viertä. */
function shiftWader(u: Unit, ground: Uint8Array, N: number, dx: number, dy: number, avoidIce: boolean): void {
  const nx = u.x + dx, ny = u.y + dy, x0 = Math.floor(u.x), y0 = Math.floor(u.y), x1 = Math.floor(nx), y1 = Math.floor(ny);
  const out = cutOff(ground, y0 * N + x0, N);
  const ok = (x: number, y: number): boolean => {
    if (x === x0 && y === y0) return true;
    if (x < 0 || y < 0 || x >= N || y >= N) return false;
    const t = y * N + x;
    return (wadeOpen(ground, t, N) || (out && besideBuilding(ground, t, N))) && (!avoidIce || ground[t] !== T.ICE);
  };
  const xOk = ok(x1, y0), yOk = ok(x0, y1);
  if ((xOk || yOk) && ok(x1, y1)) { u.x = nx; u.y = ny; return; }
  if (xOk) u.x = nx;
  else if (yOk) u.y = ny;
}

const PUSH_PAD = BODY + 0.35; // riittää kattamaan saman askeleen sisäiset työnnöt
let pushHead = new Int32Array(MAP_SIZE * MAP_SIZE).fill(-1);
let pushDirty = new Int32Array(512);
let pushNext = new Int32Array(256);
let pushCand = new Int32Array(64);
let pushLayer = new Uint8Array(256);
const pushUnits: Unit[] = [];

/** Siirtää yksiköt tämän askeleen verran ja työntää päällekkäiset erilleen. */
export function moveAll(w: World): void {
  const all = w.units;
  pushUnits.length = 0;
  const breaking = anyIce(w);
  for (let i = 0; i < all.length; i++) {
    const u = all[i];
    if (u.iceStuck > w.tick) u.vx = u.vy = 0;
    if (breaking && (u.vx !== 0 || u.vy !== 0) && breaksIce(u)) mayBreak(w, u);
    if ((u.vx !== 0 || u.vy !== 0) && !u.landed) shift(w, u, u.vx, u.vy); // maassa oleva griippi nousee ennen kuin liikkuu
    if (solid(w, u)) pushUnits.push(u);
  }
  const count = pushUnits.length;
  if (count <= 1) return;
  const N = w.mapSize, iceOn = iceRisky(w), night = w.climate.isNight;

  const cells = N * N;
  if (cells > pushHead.length) pushHead = new Int32Array(cells).fill(-1);
  if (count > pushNext.length) pushNext = new Int32Array(Math.max(count, pushNext.length * 2));
  if (count > pushDirty.length) pushDirty = new Int32Array(Math.max(count, pushDirty.length * 2));
  if (count > pushLayer.length) pushLayer = new Uint8Array(Math.max(count, pushLayer.length * 2));

  // Rakennetaan ruutuhajautus (1 ruutu/solu) käänteisessä järjestyksessä ja kirjataan vain käytetyt solut.
  let dirtyLen = 0;
  for (let i = count - 1; i >= 0; i--) {
    const u = pushUnits[i];
    const ly = layerOf(u);
    pushLayer[i] = ly === 'ground' ? 0 : ly === 'air' ? 1 : ly === 'sea' ? 3 : ly === 'deep' ? 4 : 2;
    let cx = Math.floor(u.x), cy = Math.floor(u.y);
    if (cx < 0) cx = 0; else if (cx >= N) cx = N - 1;
    if (cy < 0) cy = 0; else if (cy >= N) cy = N - 1;
    const ci = cy * N + cx;
    const prev = pushHead[ci];
    if (prev === -1) pushDirty[dirtyLen++] = ci;
    pushNext[i] = prev;
    pushHead[ci] = i;
  }

  for (let i = 0; i < count; i++) {
    const a = pushUnits[i];
    const ax = a.x, ay = a.y;
    const avoidA = iceOn && w.ground[a.team][tileOf(a, N)] !== T.ICE;
    const layerA = pushLayer[i];
    // Merellä laivat ovat isompia: haetaan kahden ruudun päästä.
    const reach = layerA === 3 ? 2 : 1, pad = layerA === 3 ? SHIP_BODY + 0.35 : PUSH_PAD;
    let cx = Math.floor(ax), cy = Math.floor(ay);
    if (cx < 0) cx = 0; else if (cx >= N) cx = N - 1;
    if (cy < 0) cy = 0; else if (cy >= N) cy = N - 1;
    const x0 = cx >= reach ? cx - reach : 0, x1 = cx + reach < N ? cx + reach : N - 1;
    const y0 = cy >= reach ? cy - reach : 0, y1 = cy + reach < N ? cy + reach : N - 1;
    let candLen = 0;
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * N;
      for (let gx = x0; gx <= x1; gx++) {
        for (let j = pushHead[row + gx]; j !== -1; j = pushNext[j]) {
          if (j <= i || pushLayer[j] !== layerA) continue;
          const b = pushUnits[j];
          const dx0 = b.x - ax, dy0 = b.y - ay;
          if (dx0 > pad || dx0 < -pad || dy0 > pad || dy0 < -pad) continue;
          if (candLen >= pushCand.length) {
            const next = new Int32Array(pushCand.length * 2);
            next.set(pushCand);
            pushCand = next;
          }
          pushCand[candLen++] = j;
        }
      }
    }
    if (candLen > 1) {
      // Säilytetään täsmälleen sama parijärjestys (nouseva j) kuin kaksoissilmukassa.
      for (let k = 1; k < candLen; k++) {
        const v = pushCand[k];
        let p = k - 1;
        while (p >= 0 && pushCand[p] > v) { pushCand[p + 1] = pushCand[p]; p--; }
        pushCand[p + 1] = v;
      }
    }
    for (let k = 0; k < candLen; k++) {
      const b = pushUnits[pushCand[k]];
      const body = layerA !== 3 ? BODY : isShip(a.kind) && isShip(b.kind) ? SHIP_BODY : SEA_BODY;
      let dx = b.x - a.x, dy = b.y - a.y;
      if (dx > body || dx < -body || dy > body || dy < -body) continue;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d >= body || (a.team !== b.team && (cloaked(w, a) || cloaked(w, b) || a.dived || b.dived || (night && (a.kind === 'spy' || b.kind === 'spy'))))) continue; // näkymätön ei saa paljastua tönimisestä
      if (d < 0.01) { dx = (a.id % 2 ? 0.01 : -0.01); dy = ((b.id % 3) - 1) * 0.01; d = Math.sqrt(dx * dx + dy * dy); }
      const push = Math.min(0.05, (body - d) * 0.25) / d;
      const fixedA = a.rooted || a.landed || a.iceStuck > w.tick || stunned(w, a), fixedB = b.rooted || b.landed || b.iceStuck > w.tick || stunned(w, b);
      const wa = fixedA ? 0 : fixedB ? 2 : 1;
      const wb = fixedB ? 0 : fixedA ? 2 : 1;
      if (wa) shift(w, a, -dx * push * wa, -dy * push * wa, avoidA);
      if (wb) shift(w, b, dx * push * wb, dy * push * wb, iceOn && w.ground[b.team][tileOf(b, N)] !== T.ICE);
    }
  }
  for (let i = 0; i < dirtyLen; i++) pushHead[pushDirty[i]] = -1;
}

/** Soutaako lähetti tai scout nyt: vedessä soutaa, maalla ja jäällä kävelee. Samoin, seisooko kahlaaja vedessä. Päivitetään liikkeen jälkeen. */
export function updateRowing(w: World): void {
  const N = w.mapSize, ground = w.ground[0];
  for (const u of w.units) {
    if (u.wade || u.wading) u.wading = !u.dead && u.aboard === 0 && !u.burrowed && ground[tileOf(u, N)] === T.WATER;
    if (!u.oars) continue;
    u.rowing = !u.dead && u.aboard === 0 && ground[tileOf(u, N)] === T.WATER;
  }
}

/** Lähetit, työssä olevat työläiset, matkalla olevat scoutit ja maan alla kulkevat pujahtavat muiden ohi. Valepuuta ei tönitä. Kyydissä olevat eivät ole maassa lainkaan. */
const solid = (w: World, u: Unit): boolean =>
  u.aboard === 0 && u.kind !== 'messenger' && u.kind !== 'pigeon' && !u.burrowed && u.fakeTree === 0 && !(u.kind === 'worker' && (u.gather !== null || u.build !== null)) && !(u.kind === 'scout' && (u.vx !== 0 || u.vy !== 0)) && u.ghostUntil <= w.tick;
