// Työ: kullan ja puun haku sekä rakentaminen. Työläinen jatkaa kierrostaan itse, myös näkymättömissä.
import { advanceAreaGold, advanceAreaWood, continueAreaWork } from './area';
import { addBuilding, canPlaceOn, canRepair, canRepairMachine, isDamaged, isMachineDamaged, missingFor } from './buildings';
import { lightTo, sightTo, unitSight } from './climate';
import { hostilesOf } from './combat';
import { BUILDINGS, isMain, isShip } from './data';
import { beingDismantled, canDismantle } from './dismantle';
import { changeTerrain, follow, halt, plan, steer } from './movement';
import { REACH, centreOf, centreOfTile, inRect, nearestAshore, nearestDrop, nearestMain, rectDist, ringOf, ringSpot, takesLoad, tileRect, tilesOf, type Rect } from './places';
import { findPath, lineClear, walkArea, walkable } from './path';
import { sameIsland } from './regions';
import { handLoad, islandDrop, shuttleBoard, shuttleDocked, shuttleOf } from './ferry';
import { boardReach, shoreSpot } from './transport';
import { T, TPS, idx, inMap, type PlayerId, type Team, type UnitKind, type Vec } from './types';
import { TOWERS, layerOf } from './units';
import { looksArmed, noticeable } from './weapons';
import { devRule, dist, hostile, tileOf, vec, type BuildJob, type Building, type Gather, type Mine, type News, type Site, type Unit, type World } from './world';

export const LOAD = 10;                  // kuorman koko
export const TREE_WOOD = 200;
export const UNIT_REPAIR_REACH = 1.8;    // koneen korjausetäisyys ruutuina
export const SHIP_REPAIR_REACH = 3.1;    // laiva korjataan rannasta käsin: työläinen seisoo noin 0,3 ruutua rannan sisäpuolella, joten rannasta ylletään noin 2,8
export const repairReach = (k: UnitKind): number => (isShip(k) ? SHIP_REPAIR_REACH : UNIT_REPAIR_REACH);
const WORK_TICKS = { gold: 4 * TPS, wood: 4 * TPS };
const REST_TICKS = 2 * TPS;              // tauko, kun mihinkään ei pääse
const MAX_MISSES = 6;
const TREE_CROWD = 3;                    // toisen työläisen puu tuntuu näin monta ruutua kauemmalta
const TREE_SEARCH = 1400;                // näin monta ruutua katsotaan enintään puuta etsittäessä
const SITE_WAIT = 3 * TPS;               // näin kauan odotetaan, että muut väistyvät paikalta
const HELPER_WAIT = 20 * TPS;            // näin kauan kuningas odottaa, että työläinen aloittaa
const AUTO_SKIP = 20 * TPS;              // epäonnistuneeseen automaattikorjaukseen palataan aikaisintaan näin pian
const DANGER = 4;                        // näin lähellä oleva aseistettu vihollinen pelottaa työläistä
export const CALM_TICKS = 5 * TPS;              // töihin palataan, kun vihollisia ei ole näkynyt näin pitkään aikaan

const resourceRect = (w: World, g: Gather): Rect =>
  tileRect(g.tile, g.kind === 'gold' ? (mineByTile(w, g.tile)?.size ?? 2) : 1, w.mapSize);

// ---- Kohteen valinta ----

export function mineByTile(w: World, tile: number): Mine | null {
  return w.mines.find((o) => o.tile === tile) ?? null;
}

export function mineAt(w: World, tile: number): number | null {
  const p = centreOfTile(tile, w.mapSize);
  const m = w.mines.find((o) => inRect(p, { x: o.x, y: o.y, size: o.size }));
  return m ? m.tile : null;
}

/**
 * Kenen työläiset kaivoksella lasketaan. except = laskija itse. own = puoli, jonka matkalla olevatkin lasketaan.
 * only = vain tämän puolen työläiset (kaivamassa ja matkalla). hide = näiden puolten työläisiä ei lasketa.
 */
export interface MineCount { except?: number; own?: Team; only?: Team; hide?: ReadonlySet<Team> }

/**
 * Montako paikkaa kaivoksesta on varattu. Paikan varaa vasta kaivamaan päässyt työläinen (gather.held), ja se pitää paikkansa
 * kuljetusmatkoillakin. Matkalla olevat lasketaan vain puolelta own, jotta oma joukko jakautuu kaivoksille järkevästi
 * eikä vihollinen voi viedä paikkoja pelkästään lähettämällä työläisiä kaivokselle.
 */
export function mineWorkers(w: World, tile: number, c: MineCount = {}): number {
  const own = c.only ?? c.own;
  let n = 0;
  for (const o of w.units) {
    if (o.dead || o.id === c.except || o.kind !== 'worker' || o.thrall || (o.build && !o.build.auto)) continue; // itse korjaamaan lähtenyt palaa kaivokselleen
    if ((c.only !== undefined && o.team !== c.only) || c.hide?.has(o.team)) continue;
    if (o.gather?.kind === 'gold' && o.gather.tile === tile && (o.gather.held || o.team === own)) n++;
  }
  return n;
}

/** Näkeekö yksikkö tai sen omistaja kaivoksen juuri nyt. */
function seesMine(w: World, u: Unit, m: Mine): boolean {
  const s = unitSight(w, u.kind, u);
  const dx = Math.max(m.x - u.x, 0, u.x - (m.x + m.size)), dy = Math.max(m.y - u.y, 0, u.y - (m.y + m.size));
  if (dx * dx + dy * dy <= s * s) return true;
  const b = w.players[u.owner].belief;
  if (!b) return true;
  for (let i = 0; i < b.lights.length; i++) {
    const l = b.lights[i];
    const lx = Math.max(m.x - l.x, 0, l.x - (m.x + m.size)), ly = Math.max(m.y - l.y, 0, l.y - (m.y + m.size));
    if (lx * lx + ly * ly <= l.r * l.r) return true;
  }
  return false;
}

/** Voiko työläinen aloittaa tai jatkaa tällä kaivoksella sen tiedon perusteella, mitä hänellä on. */
export function canAssignMine(w: World, u: Unit, tile: number): 'ok' | 'full' | 'empty' {
  const m = mineByTile(w, tile);
  if (!m) return 'empty';
  const visible = seesMine(w, u, m);
  if (visible) {
    if (m.gold <= 0) return 'empty';
    if (mineWorkers(w, tile, { except: u.id, own: u.team }) >= m.maxWorkers) return 'full';
    return 'ok';
  }
  const b = w.players[u.owner].belief;
  const known = b?.mines.find((o) => o.tile === tile);
  if (known && known.gold <= 0) return 'empty';
  if (mineWorkers(w, tile, { except: u.id, only: u.team }) >= m.maxWorkers) return 'full';
  return 'ok';
}

/** Onko ruutu vihollisen tornin tulessa: pelaajan kartalle piirretyt tornit ja se, joka juuri ampui työläistä. null = torneja ei tunneta. */
function underTowers(w: World, u: Unit, by?: Building): ((t: number) => boolean) | null {
  const N = w.mapSize, known = w.players[u.owner].belief?.chart.buildings.values() ?? []; // kartalla on vain vihollisen rakennuksia
  const towers = [...known, ...(by ? [by] : [])].filter((b) => hitsWalkers(b.kind)).map((b) => ({ at: centreOf(b), r: TOWERS[b.kind]!.range + 1.5 })); // hakkaaja seisoo puun vieressä
  return towers.length === 0 ? null : (t) => towers.some((o) => dist(o.at, centreOfTile(t, N)) <= o.r);
}
const hitsWalkers = (k: Building['kind']): boolean => TOWERS[k]?.hits.includes('ground') === true;

/** Torni ampui hakkaajaa: työ jatkuu puulla, johon torni ei yllä. Muuten työläinen palaisi pakonsa jälkeen samaan tuleen, kunnes kuolee. */
function leaveTower(w: World, u: Unit): void {
  if (u.gather?.kind !== 'wood') return;
  const by = w.buildings.find((b) => b.id === u.attacker && b.team !== u.team);
  const danger = by ? underTowers(w, u, by) : null;
  if (!danger || !danger(u.gather.tile)) return;
  if (u.active) { // matka alkuperäiselle puulle päättyy kuin perillä: muuten se jatkuisi pakon jälkeen
    u.active = null;
    if (!u.area) u.stepDone = true;
  }
  if (u.area?.kind === 'gather' && u.area.resource === 'wood') {
    for (let t = 0; t < u.nav.length; t++) if (u.nav[t] === T.FOREST && danger(t)) u.area.skip.add(t);
    advanceAreaWood(w, u);
    return;
  }
  const tile = nearestTree(w, u, u, danger);
  if (tile !== null) { u.gather = { kind: 'wood', tile }; u.worked = 0; u.spot = null; u.misses = 0; return; }
  w.news.push({ kind: 'noTrees', owner: u.owner, what: null, at: vec(u), unitId: u.id });
  u.gather = null; u.worked = 0;
}

/** Lähin puu, jonka viereen pääsee paikasta from kävellen. Muiden hakkaamia puita vältetään, eikä vihollisen tunnetun tornin alle mennä. */
export function nearestTree(w: World, u: Unit, from: Vec, danger = underTowers(w, u)): number | null {
  const N = w.mapSize;
  const taken = new Map<number, number>();
  for (const o of w.units) if (o.id !== u.id && o.team === u.team && o.gather?.kind === 'wood') taken.set(o.gather.tile, (taken.get(o.gather.tile) ?? 0) + 1);
  const start = tileOf(from, N);
  const steps = new Map<number, number>([[start, 0]]);
  let best: number | null = null, bestCost = Infinity;
  // Leveyshaku: steps kasvaa järjestyksessä, joten haku loppuu, kun lähempää ei enää voi löytyä.
  for (const [t, d] of steps) {
    if (d >= bestCost || steps.size > TREE_SEARCH) break;
    const x = t % N, y = Math.floor(t / N);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = idx(nx, ny, N);
      if (u.nav[n] === T.FOREST) {
        if (danger?.(n)) continue;
        const cost = d + TREE_CROWD * (taken.get(n) ?? 0);
        if (cost < bestCost) { best = n; bestCost = cost; }
      } else if (walkable(u.nav, nx, ny) && !steps.has(n)) steps.set(n, d + 1);
    }
  }
  return best;
}

/** Käsketyn puun lähistöltä oma puu, jotta joukko ei kasaannu samaan ruutuun. */
export function chooseTree(w: World, u: Unit, tile: number): number | null {
  const N = w.mapSize;
  const x = tile % N, y = Math.floor(tile / N);
  let best: Vec | null = null, bestD = Infinity;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (!walkable(u.nav, x + dx, y + dy)) continue;
    const p = { x: x + dx + 0.5, y: y + dy + 0.5 }, d = dx * dx + dy * dy + dist(p, u) * 0.01;
    if (d < bestD) { best = p; bestD = d; }
  }
  return (best && nearestTree(w, u, best, null)) ?? nearestTree(w, u, u, null); // pelaajan osoittama metsä kelpaa tornin allakin
}

/** Paikka, johon keruukäskyn saanut ensin kävelee. */
export function gatherSpot(w: World, u: Unit): Vec | null {
  const drop = nearestDrop(w, u.owner, u, u.gather!.kind);
  return ringSpot(w, u, resourceRect(w, u.gather!), drop ? (p) => dist(p, centreOf(drop)) : undefined);
}

// ---- Joka askel ----

export interface Crews extends Map<number, { workers: number; kings: number; dismantlers?: number }> {} // dismantlers = purkajat (dismantle.ts)
export interface UnitCrews extends Map<number, Map<PlayerId, { workers: number; kings: number }>> {}

/** Työn askel. Palauttaa true, jos yksiköllä on työtä. */
export function workStep(w: World, u: Unit, crews: Crews, unitCrews?: UnitCrews): boolean {
  if (u.build) {
    if (!u.build.auto && u.gather?.held) u.gather.held = false; // rakentaessa kaivospaikka vapautuu muille: se varataan uudelleen perillä
    buildStep(w, u, crews, unitCrews);
    return true;
  }
  if (!u.gather) return false;
  if (w.tick < u.restUntil) return true;
  if (u.carrying) deliver(w, u); else collect(w, u);
  return true;
}

/**
 * Kävelee neliön viereen. true = perillä. Huonoksi osoittautunut paikka vaihdetaan.
 * own = työskentelypaikka, jonka pitää olla oma: siihen kävellään, vaikka työhön yltäisi jo. Kuorman voi jättää mistä vain.
 */
function walkTo(w: World, u: Unit, r: Rect, own: boolean, extra?: (p: Vec) => number): boolean {
  if (!u.goal && rectDist(u, r) <= REACH && (!own || u.spot)) { u.misses = 0; return true; }
  if (!u.spot || rectDist(u.spot, r) > REACH) u.spot = ringSpot(w, u, r, extra);
  if (!u.spot) { rest(w, u); return false; }
  if (u.goal !== u.spot) plan(w, u, u.spot);
  if (!follow(w, u)) return false;
  halt(u);
  if (rectDist(u, r) <= REACH) { u.misses = 0; return true; }
  u.spot = null;
  if (++u.misses > MAX_MISSES) rest(w, u);
  return false;
}

function rest(w: World, u: Unit): void {
  halt(u);
  u.misses = 0; u.spot = null;
  u.restUntil = w.tick + REST_TICKS;
}

function stopMine(w: World, u: Unit, tile: number, kind: 'mineEmpty' | 'mineFull'): void {
  if (u.area?.kind === 'gather' && u.area.resource === 'gold') {
    if (advanceAreaGold(w, u, tile)) return;
  }
  const sz = mineByTile(w, tile)?.size ?? 2;
  w.news.push({ kind, owner: u.owner, what: null, at: centreOf(tileRect(tile, sz, w.mapSize)), unitId: u.id });
  u.gather = null;
  u.worked = 0; u.spot = null; u.misses = 0; u.restUntil = 0;
  halt(u);
  u.post = vec(u);
  if (u.area?.kind === 'gather') { u.area = null; u.stepDone = true; }
}

/** Voiko työläinen viedä kuormansa nyt johonkin: varastoon tai autolautan sukkulalle. */
export const canHaul = (w: World, u: Unit): boolean =>
  u.carrying !== null && (islandDrop(w, u.owner, u, u.carrying) !== null || (w.mapKind === 'archipelago' && shuttleOf(w, u) !== null));

/** Lähin varasto, jonka viereen pääsee kävellen työläisen oman kartan mukaan. */
export function reachableDrop(w: World, u: Unit): Building | null {
  const N = w.mapSize, drops = w.buildings.filter((b) => b.owner === u.owner && takesLoad(b, u.carrying!) && (w.mapKind !== 'archipelago' || sameIsland(w.regions, u, centreOf(b))));
  if (drops.length === 0) return null;
  drops.sort((a, b) => dist(u, centreOf(a)) - dist(u, centreOf(b)) || a.id - b.id);
  // Tavallisesti lähimpään pääsee suoraan. Muuten kuljettava alue käydään läpi kerran, ei erikseen joka varastolle ja ruudulle.
  const end = findPath(u.nav, u, centreOf(drops[0]), 'walk').at(-1);
  if (rectDist(u, drops[0]) <= REACH || (end !== undefined && rectDist(centreOfTile(end, N), drops[0]) <= REACH)) return drops[0];
  const area = walkArea(u.nav, u);
  return drops.find((b) => rectDist(u, b) <= REACH || ringOf(b, 1, N).some((t) => area[t] === 1 && rectDist(centreOfTile(t, N), b) <= REACH)) ?? null;
}

/** Kuorman vienti omana vaiheenaan (deliver). Jos varaston viereen ei pääse, kuorma viedään seuraavaksi lähimpään, johon pääsee.
 *  Ellei sellaista ole, työläinen jää paikalleen kuorma mukanaan, ja pelaajalle kerrotaan siitä. */
export function haulStep(w: World, u: Unit): void {
  if (w.tick < u.restUntil && u.queue.length === 0) return;
  const stuck = w.tick < u.restUntil;
  if (!stuck && canHaul(w, u)) deliver(w, u);
  if (!stuck && canHaul(w, u)) {
    if (w.tick >= u.restUntil || u.queue.length > 0 || (w.mapKind === 'archipelago' && !islandDrop(w, u.owner, u, u.carrying!))) return; // matkalla, tai sukkula vie
    const other = reachableDrop(w, u), at = other && centreOf(other);
    if (other && at) { u.current = { ...u.current!, targetId: other.id, points: [at], dest: at, slots: new Map([[u.id, at]]) }; return; }
    w.news.push({ kind: 'noDrop', owner: u.owner, what: null, at: vec(u), unitId: u.id });
  }
  u.restUntil = 0; u.misses = 0; u.spot = null;
  halt(u);
  u.post = vec(u);
  u.stepDone = true;
}

/** Pelaajan klikkaama varasto, jos se on yhä pystyssä, ottaa tämän kuorman ja on samalla saarella. */
function orderedDrop(w: World, u: Unit): Building | null {
  const id = u.current?.kind === 'deliver' ? u.current.targetId : 0;
  const b = id ? w.buildings.find((o) => o.id === id && o.owner === u.owner && takesLoad(o, u.carrying!)) : undefined;
  return b && (w.mapKind !== 'archipelago' || sameIsland(w.regions, u, centreOf(b))) ? b : null;
}

function deliver(w: World, u: Unit): void {
  // Saarella ilman varastoa kuorma menee autolautan sukkulalle (ferry.ts), jos sellainen palvelee työläistä.
  const shuttle = w.mapKind === 'archipelago' && !islandDrop(w, u.owner, u, u.carrying!) ? shuttleOf(w, u) : null;
  if (shuttle) { toShuttle(w, u, shuttle); return; }
  const drop = orderedDrop(w, u) ?? nearestDrop(w, u.owner, u, u.carrying!);
  if (!drop) { halt(u); u.spot = null; return; } // odottaa, kunnes päärakennus valmistuu
  if (!walkTo(w, u, drop, false)) return;
  w.players[u.owner][u.carrying!] += LOAD;
  delivered(w, u);
}

/** Työläinen vie kuorman sukkulalle: kävelee rantaan laiturissa olevan lautan luo ja luovuttaa kuorman, tai odottaa rannassa
 *  lautan paluuta. */
function toShuttle(w: World, u: Unit, c: Unit): void {
  const docked = shuttleDocked(c);
  if (docked && dist(u, c) <= boardReach(c)) {
    handLoad(w, c, u.carrying!, LOAD);
    halt(u);
    delivered(w, u);
    return;
  }
  const want = (docked && c.kind === 'transportShip' ? shoreSpot(w, u, c) : null) ?? (docked ? vec(c) : shuttleBoard(c));
  if (u.goal && dist(u.goal, want) > 1) halt(u);
  if (!u.goal) {
    if (dist(u, want) <= 1 || (w.tick + u.id) % 6 !== 0) return; // odottaa rannassa
    plan(w, u, want);
  }
  if (follow(w, u)) { halt(u); u.post = vec(u); }
}

/** Kuorma on perillä. Kultakaivoksen tilanne tarkistetaan: tyhjästä tai täydestä kaivoksesta lähdetään. */
function delivered(w: World, u: Unit): void {
  u.carrying = null;
  u.worked = 0; u.spot = null;
  if (u.gather?.kind === 'gold') {
    const m = mineByTile(w, u.gather.tile);
    if (!m || (m.gold <= 0 && (seesMine(w, u, m) || m.emptiedBy === u.id))) stopMine(w, u, u.gather.tile, 'mineEmpty');
    else if (!u.gather.held && seesMine(w, u, m) && mineWorkers(w, m.tile, { except: u.id, own: u.team }) >= m.maxWorkers) stopMine(w, u, m.tile, 'mineFull'); // kaivava pitää paikkansa
  }
}

function collect(w: World, u: Unit): void {
  const g = u.gather!;
  if (g.kind === 'gold') {
    const m = mineByTile(w, g.tile);
    if (!m) { stopMine(w, u, g.tile, 'mineEmpty'); return; }
    if (m.gold <= 0) {
      if (seesMine(w, u, m)) { stopMine(w, u, g.tile, 'mineEmpty'); return; }
    } else if (!g.held && u.worked === 0 && (w.tick + u.id) % 5 === 0 && seesMine(w, u, m) && mineWorkers(w, g.tile, { except: u.id, own: u.team }) >= m.maxWorkers) {
      stopMine(w, u, g.tile, 'mineFull');
      return;
    }
  } else if (u.nav[g.tile] !== T.FOREST) {
    if (u.area?.kind === 'gather' && u.area.resource === 'wood') {
      advanceAreaWood(w, u, g.tile);
      if (!u.gather) return;
    } else {
      const next = nearestTree(w, u, rectDist(u, resourceRect(w, g)) < 3 ? u : freeSide(u, g.tile, w.mapSize) ?? u);
      if (next === null) {
        w.news.push({ kind: 'noTrees', owner: u.owner, what: null, at: vec(u), unitId: u.id });
        u.gather = null;
        halt(u);
        u.post = vec(u);
        return;
      }
      u.gather = { kind: 'wood', tile: next };
      u.worked = 0; u.spot = null;
    }
  }
  const r = resourceRect(w, u.gather!);
  let drop: Vec | null | undefined; // haetaan vasta, kun työpaikkaa valitaan: yleensä paikka on jo valittu
  if (!walkTo(w, u, r, true, (p) => {
    if (drop === undefined) { const b = nearestDrop(w, u.owner, u, g.kind); drop = b && centreOf(b); }
    return drop ? dist(p, drop) : 0;
  })) {
    u.worked = 0;
    // Puulle ei pääse: kokeillaan sellaista, jonka luo pääsee varmasti.
    if (u.restUntil > w.tick && g.kind === 'wood') {
      if (u.area?.kind === 'gather' && u.area.resource === 'wood') {
        u.restUntil = 0;
        advanceAreaWood(w, u, g.tile);
      } else {
        u.gather = { kind: 'wood', tile: nearestTree(w, u, u) ?? g.tile };
      }
    }
    return;
  }
  if (g.kind === 'gold' && !g.held) {
    // Kaivamaan pääsee, jos kaivamassa olevia on vähemmän kuin paikkoja. Paikka on tästä lähtien tämän työläisen.
    const m = mineByTile(w, g.tile);
    if (m && mineWorkers(w, g.tile, { except: u.id }) >= m.maxWorkers) { stopMine(w, u, g.tile, 'mineFull'); return; }
    g.held = true;
  }
  if (++u.worked < WORK_TICKS[g.kind]) return;
  u.worked = 0; u.spot = null;
  if (g.kind === 'gold') {
    const m = mineByTile(w, g.tile);
    if (!m || m.gold <= 0) { stopMine(w, u, g.tile, 'mineEmpty'); return; }
    m.gold = Math.max(0, m.gold - LOAD);
    u.carrying = 'gold';
    if (m.gold === 0) {
      m.emptiedBy = u.id;
      w.news.push({ kind: 'mineEmpty', owner: u.owner, what: null, at: centreOf(tileRect(m.tile, m.size, w.mapSize)), unitId: u.id });
    }
    return;
  }
  u.carrying = 'wood';
  chop(w, u.gather!.tile);
}

/** Kaadetun puun oma ruutu on nyt kuljettava: siitä jatketaan etsintää. */
const freeSide = (u: Unit, tile: number, N: number): Vec | null =>
  (walkable(u.nav, tile % N, Math.floor(tile / N)) ? centreOfTile(tile, N) : null);

function chop(w: World, tile: number): void {
  const taken = (w.chopped.get(tile) ?? 0) + LOAD;
  if (taken < TREE_WOOD) { w.chopped.set(tile, taken); return; }
  w.chopped.delete(tile);
  changeTerrain(w, [tile], T.GRASS, null);
}

// ---- Pako ----

/** Onko lähellä aseistettu vihollinen, jonka oma puoli näkee. */
export function threat(w: World, u: Unit, at: Vec, r: number): boolean {
  const all = hostilesOf(w, u.team), team = u.team, r2 = r * r, ax = at.x, ay = at.y;
  for (let i = 0; i < all.length; i++) {
    const o = all[i];
    const dx = o.x - ax;
    if (dx > r || dx < -r) continue;
    const dy = o.y - ay;
    if (dy > r || dy < -r || dx * dx + dy * dy > r2) continue;
    if (!o.dead && !o.safe && !o.burrowed && hostile(team, o) && looksArmed(o) && noticeable(w, o) && (at === u || inSight(w, u, o))) return true;
  }
  return false;
}
const inSight = (w: World, u: Unit, o: Unit): boolean =>
  w.buildings.some((b) => b.owner === u.owner && b.done && dist(o, centreOf(b)) <= lightTo(w, b.kind, centreOf(b), o)) || w.units.some((f) => f.team === u.team && dist(f, o) <= sightTo(w, f, o));
const workplace = (w: World, u: Unit): Vec => (u.build ? (u.build.unitId !== undefined ? w.byId.get(u.build.unitId) ?? u.post : centreOf(siteRect(u.build))) : u.gather ? centreOf(resourceRect(w, u.gather)) : u.post);

/** Pakenee töistä tai joutilaana päärakennuksen tai tornin viereen. Pelaajan liikekäskyä ei keskeytetä. Palauttaa true, kun paossa. */
export function fleeStep(w: World, u: Unit): boolean {
  const before = w.tick < u.fleeUntil, hit = u.attackedAt >= w.tick - 1;
  if (before || hit || (w.tick + u.id) % 5 === 0) {
    const ordered = u.current?.kind === 'attack' || u.active !== null && (u.active.home || u.current?.kind === 'move');
    if (!before && (ordered || (u.build && !hit))) return false;
    const ws = unitSight(w, 'worker', u);
    if (hit) leaveTower(w, u);
    if (hit || threat(w, u, u, before ? ws : DANGER) || (before && threat(w, u, workplace(w, u), ws))) u.fleeUntil = w.tick + CALM_TICKS;
  }
  if (w.tick >= u.fleeUntil) {
    if (before) endFlight(u);
    return false;
  }
  const to = nearestAshore(w, u, (b) => b.owner === u.owner && b.done && (isMain(b.kind) || TOWERS[b.kind] !== undefined));
  if (!to) { endFlight(u); return false; }
  if (!before) { endFlight(u); u.fleeUntil = w.tick + CALM_TICKS; }
  u.spot ??= ringSpot(w, u, to);
  if (!u.spot || dist(u, u.spot) < 0.3) { if (u.goal) halt(u); return true; }
  if (u.goal !== u.spot) plan(w, u, u.spot);
  if (follow(w, u)) { halt(u); if (rectDist(u, to) > REACH && u.misses < 4) { u.misses++; u.spot = null; } else u.spot = vec(u); } // muutaman yrityksen jälkeen jäädään siihen
  return true;
}
function endFlight(u: Unit): void {
  u.fleeUntil = 0; u.spot = null; u.misses = 0; u.worked = 0;
  halt(u);
}

// ---- Rakentaminen ----

export const canStart = (u: { kind: Unit['kind'] }, kind: Building['kind']): boolean => u.kind === 'worker' || (u.kind === 'commander' && kind === 'main');

/** Seuraava rakennuspaikka: muurissa jaetaan ruudut rakentajien kesken, muissa kaikki rakentavat samaa järjestyksessä. */
function nextTile(w: World, u: Unit, kind: Building['kind'], tiles: Vec[]): Site | null {
  const N = w.mapSize;
  const taken = kind === 'wall' ? new Set<number>() : null;
  if (taken) {
    for (const o of w.units) if (o.id !== u.id && o.owner === u.owner && o.build?.unitId === undefined && o.build?.kind === kind) taken.add(idx(o.build.x, o.build.y, N));
  }
  let shared: Site | null = null;
  const open: Site[] = [];
  for (const { x, y } of tiles) {
    const site = w.buildings.find((b) => b.owner === u.owner && b.kind === kind && b.x === x && b.y === y);
    if (site) {
      if (site.done) continue;
    } else if (canPlaceOn(u.nav, kind, { x, y }, w.mapKind) !== 'ok') continue; // valmis tai varattu paikka ohitetaan
    const next: Site = { id: site?.id ?? 0, kind, x, y };
    if (!taken) { open.push(next); continue; }
    if (!taken.has(idx(x, y, N))) return next;
    shared ??= next;
  }
  return taken ? shared : open.length > 1 ? keepsWayOpen(w, u, open) : open[0] ?? null;
}

/**
 * Monen rakennuksen käskyssä seuraava paikka, joka ei sulje kotiin johtavaa tietä muilta vielä rakentamattomilta paikoilta.
 * Metsän tai veden rajaama umpikuja täytetään näin perältä alkaen. Jos jokainen paikka sulkisi jonkin, käytetään järjestystä.
 */
function keepsWayOpen(w: World, u: Unit, open: Site[]): Site {
  const N = w.mapSize, size = BUILDINGS[open[0].kind].size;
  const before = homeReach(w, u, null);
  if (!before) return open[0];
  const touches = (reach: Uint8Array, s: Site): boolean => ringOf({ x: s.x, y: s.y, size }, 1, N).some((t) => reach[t] === 1);
  const want = open.filter((s) => touches(before, s));
  for (const s of want) {
    const after = homeReach(w, u, { x: s.x, y: s.y, size })!;
    if (want.every((o) => touches(after, o))) return s;
  }
  return open[0];
}

/** Ruudut, joista pääsee kävellen kotiin (lähimmän oman päärakennuksen viereen), kun closed-alue on rakennettu. Jää ei ole reitti, koska se sulaa. null = kotia ei ole. */
function homeReach(w: World, u: Unit, closed: Rect | null): Uint8Array | null {
  const main = nearestMain(w, u.owner, u);
  if (!main) return null;
  const N = w.mapSize, nav = u.nav, reach = new Uint8Array(N * N), queue = new Int32Array(N * N);
  const shut = (x: number, y: number): boolean => nav[idx(x, y, N)] === T.ICE || closed !== null && x >= closed.x && y >= closed.y && x < closed.x + closed.size && y < closed.y + closed.size;
  let head = 0, tail = 0;
  for (const t of ringOf(main, 1, N)) {
    const x = t % N, y = Math.floor(t / N);
    if (walkable(nav, x, y) && !shut(x, y)) { reach[t] = 1; queue[tail++] = t; }
  }
  while (head < tail) {
    const t = queue[head++], x = t % N, y = Math.floor(t / N);
    for (let k = 0; k < 8; k += 2) {
      const nx = x + ROUND[k][0], ny = y + ROUND[k][1];
      if (!inMap(nx, ny, N)) continue;
      const i = idx(nx, ny, N);
      if (reach[i] === 0 && walkable(nav, nx, ny) && !shut(nx, ny)) { reach[i] = 1; queue[tail++] = i; }
    }
  }
  return reach;
}

/** Aloittaa rakennustyön. null = mitään ei ole tehtävänä. */
export function beginBuild(w: World, u: Unit, site: Site, tiles: Vec[] | undefined): BuildJob | null {
  const first = tiles ? nextTile(w, u, site.kind, tiles) : site;
  return first && { ...first, since: 0, tiles: tiles ?? null, dodged: false };
}

/** Onko paikan rakennus jo valmis tai toinen oma rakennus sen tiellä: jonossa ollut käsky raukeaa hiljaa. */
export const siteGone = (w: World, owner: PlayerId, s: Site): boolean => {
  const { size } = BUILDINGS[s.kind];
  return w.buildings.some((b) => b.owner === owner && (b.kind === s.kind && b.x === s.x && b.y === s.y ? b.done
    : s.x < b.x + b.size && b.x < s.x + size && s.y < b.y + b.size && b.y < s.y + size));
};

/** Poistaa rakentajan työstä paikan, jota ei ole vielä aloitettu. Jos se oli juuri vuorossa, siirrytään seuraavaan. */
export function skipSite(w: World, u: Unit, q: { x: number; y: number }): void {
  const s = u.build!;
  if (s.tiles) s.tiles = s.tiles.filter((t) => t.x !== q.x || t.y !== q.y);
  if (s.x !== q.x || s.y !== q.y) return;
  u.active = null;
  moveOn(w, u);
}

/** Rakentajan paikka työmaan vieressä. Tulevan muurin kohdalle ei jäädä seisomaan. */
export function buildSpot(w: World, u: Unit): Vec | null {
  return ringSpot(w, u, siteRect(u.build!), spotCost(w, u, u.build!));
}

const CUT_OFF = 1000; // paikka, josta ei rakennuksen valmistuttua pääse kotiin, kelpaa vain, jos muuta ei ole
/** Rakentajan paikan lisähinta: tuleva muuri tai rakennus sen kohdalla ja paikka, jonka työmaa sulkisi kotoa erilleen. */
function spotCost(w: World, u: Unit, s: BuildJob): ((p: Vec) => number) | undefined {
  const plan = offPlan(s, w.mapSize);
  if (s.repair || s.dismantle || s.kind === 'wall') return plan; // muurin rakentajan sivu valitaan erikseen (openSide)
  let reach: Uint8Array | null | undefined;
  return (p) => {
    if (reach === undefined) reach = homeReach(w, u, siteRect(s));
    return (plan ? plan(p) : 0) + (reach && reach[tileOf(p, w.mapSize)] !== 1 ? CUT_OFF : 0);
  };
}
function offPlan(s: BuildJob, N: number): ((p: Vec) => number) | undefined {
  if (!s.tiles) return undefined;
  const size = BUILDINGS[s.kind].size;
  const planned = new Set<number>();
  for (const t of s.tiles) for (const i of tilesOf({ x: t.x, y: t.y, size }, N)) planned.add(i);
  return (p) => (planned.has(tileOf(p, N)) ? 3 : 0);
}
/** Yksikön oman ruudun piste, joka on lähimpänä kohdetta: ruudun reuna, josta ylletään vielä vähän pidemmälle. */
function tileEdgeToward(u: Unit, to: Vec): Vec {
  const tx = Math.floor(u.x), ty = Math.floor(u.y), clamp = (v: number, lo: number): number => Math.max(lo + 0.1, Math.min(lo + 0.9, v));
  return { x: clamp(to.x, tx), y: clamp(to.y, ty) };
}
const siteRect = (s: Site): Rect => ({ x: s.x, y: s.y, size: BUILDINGS[s.kind].size });

function buildStep(w: World, u: Unit, crews: Crews, unitCrews?: UnitCrews): void {
  const s = u.build!;
  if (s.unitId !== undefined) {
    const target = w.byId.get(s.unitId);
    if (!target || target.team !== u.team || !isMachineDamaged(w, target)) { moveOn(w, u); return; }
    if (w.tick < u.restUntil) return;
    const d = dist(u, target);
    const reach = repairReach(target.kind);
    if (d > reach) {
      if (d <= 5 && lineClear(u.nav, u, target)) {
        if (u.goal) halt(u);
        steer(w, u, target);
      } else {
        // Laivaan polku päättyy lähimmän maaruudun keskelle. Sieltä astutaan vielä ruudun reunalle veden puolelle (u.spot).
        if (u.spot && dist(u.spot, target) > reach) u.spot = null;
        const want = u.spot ?? vec(target);
        if (!u.goal || dist(u.goal, want) > 1.5) plan(w, u, want);
        if (follow(w, u)) {
          halt(u);
          const edge = u.spot ? null : tileEdgeToward(u, target);
          if (dist(u, target) <= reach) { /* perillä */ } else if (edge && dist(edge, target) <= reach) u.spot = edge;
          else failMachine(w, u, target, 'unreachable');
        }
      }
      return;
    }
    if (u.goal) halt(u);
    if (!canRepairMachine(w.players[u.owner], target.kind, w.players[target.owner].faction, devRule(w, 'free', u.owner))) {
      failMachine(w, u, target, 'repair');
      return;
    }
    if (unitCrews) {
      let byPayer = unitCrews.get(target.id);
      if (!byPayer) unitCrews.set(target.id, (byPayer = new Map()));
      let crew = byPayer.get(u.owner);
      if (!crew) byPayer.set(u.owner, (crew = { workers: 0, kings: 0 }));
      if (u.kind === 'commander') crew.kings++; else crew.workers++;
    }
    return;
  }
  const site = w.buildings.find((b) => (s.id ? b.id === s.id : b.owner === u.owner && b.kind === s.kind && b.x === s.x && b.y === s.y));
  if (site ? (s.repair ? !isDamaged(site) || (s.auto && beingDismantled(w, site)) : s.dismantle ? !canDismantle(w, u.owner, site) : site.done) : s.id !== 0) { moveOn(w, u); return; }
  const r = siteRect(s);
  if (w.tick < u.restUntil) return;
  if (!walkTo(w, u, r, true, u.spot ? undefined : spotCost(w, u, s))) {
    if (u.restUntil > w.tick) { u.restUntil = 0; fail(w, u, 'unreachable', r); }
    return;
  }
  if (site) {
    if (s.repair && !canRepair(w.players[site.owner], site.kind, devRule(w, 'free', site.owner))) { fail(w, u, 'repair', r); return; }
    s.id = site.id;
    let crew = crews.get(site.id);
    if (!crew) crews.set(site.id, (crew = { workers: 0, kings: 0 }));
    if (s.dismantle) crew.dismantlers = (crew.dismantlers ?? 0) + 1;
    else if (u.kind === 'commander') crew.kings++; else crew.workers++;
    return;
  }
  if (s.since === 0) s.since = w.tick;
  if (!canStart(u, s.kind)) { if (w.tick - s.since > HELPER_WAIT) endBuild(w, u); return; }
  begin(w, u, r);
}

/** Muurin seuraava ruutu tai aluekäskyn seuraava kohde tai työn loppu. */
function moveOn(w: World, u: Unit): void {
  const s = u.build!;
  if (s.auto) { endAutoRepair(u); return; }
  if (u.area && (u.area.kind === 'repair' || u.area.kind === 'assist')) {
    if (continueAreaWork(w, u)) return;
    u.area = null;
  }
  const rest = s.tiles?.filter((t) => t.x !== s.x || t.y !== s.y);
  const next = rest && beginBuild(w, u, s, rest);
  if (!next) { endBuild(w, u); return; }
  halt(u);
  u.build = next;
  u.spot = null; u.misses = 0;
}

function begin(w: World, u: Unit, r: Rect): void {
  const s = u.build!, p = w.players[u.owner], cost = devRule(w, 'free', u.owner) ? { gold: 0, wood: 0 } : BUILDINGS[s.kind].cost;
  if (canPlaceOn(w.ground[u.team], s.kind, r, w.mapKind) !== 'ok') { fail(w, u, 'occupied', r); return; }
  if (missingFor(w, u.owner, s.kind)) { fail(w, u, 'requires', r); return; }
  if (p.gold < cost.gold) { fail(w, u, 'gold', r); return; }
  if (p.wood < cost.wood) { fail(w, u, 'wood', r); return; }
  // Huomaamaton vihollinen (vakooja) ei saa paljastua siitä, että paikka on varattu. Se vain siirtyy työmaan alta.
  // Veteen ulottuvan telakan alla voi olla laiva tai soutaja: ne väistyvät samoin (addBuilding siirtää jääneet viereiseen veteen).
  const inWay = w.units.filter((o) => (layerOf(o) === 'ground' || layerOf(o) === 'sea') && inRect(o, r) && (o.team === u.team || noticeable(w, o)));
  if (inWay.length > 0 && w.tick - s.since < SITE_WAIT) {
    for (const o of inWay) if (o.team === u.team && layerOf(o) === 'ground' && !o.active && !o.gather && !o.build) stepAside(o, r, w.mapSize);
    return;
  }
  if (inWay.some((o) => hostile(u.team, o))) { fail(w, u, 'occupied', r); return; }
  if (s.kind === 'wall' && !s.dodged) {
    s.dodged = true;
    const side = openSide(w, u, idx(s.x, s.y, w.mapSize));
    if (side) { u.spot = side; plan(w, u, side); return; }
  }
  // Koko hinta veloitetaan heti, kun työmaa aloitetaan.
  p.gold -= cost.gold;
  p.wood -= cost.wood;
  s.id = addBuilding(w, u.owner, s.kind, s.x, s.y).id;
}

// Kahdeksan naapuria kiertojärjestyksessä: parilliset ovat sivuja, parittomat kulmia.
const ROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Jakaako ruudun sulkeminen sen ympäristön kahtia. */
function splits(nav: Uint8Array, x: number, y: number): boolean {
  let parts = 0;
  for (let i = 0; i < 8; i += 2) {
    const at = (k: number): boolean => walkable(nav, x + ROUND[k % 8][0], y + ROUND[k % 8][1]);
    if (at(i) && !(at(i + 1) && at(i + 2))) parts++;
  }
  return parts > 1;
}

/** Jos muuriruutu sulkisi rakentajan pois päärakennuksen luota, paikka ruudun toiselta puolelta. null = tässä on hyvä. */
function openSide(w: World, u: Unit, tile: number): Vec | null {
  const N = w.mapSize, x = tile % N, y = Math.floor(tile / N), main = nearestMain(w, u.owner, u);
  if (!main || !splits(u.nav, x, y)) return null;
  const closed = u.nav.slice();
  closed[tile] = T.BUILDING;
  const home = (from: Vec): boolean => {
    if (rectDist(from, main) <= REACH) return true;
    const end = findPath(closed, from, centreOf(main)).at(-1);
    return end !== undefined && rectDist(centreOfTile(end, N), main) <= REACH;
  };
  if (home(u)) return null;
  for (const t of ringOf({ x, y, size: 1 }, 1, N)) {
    const p = centreOfTile(t, N);
    if (walkable(closed, t % N, Math.floor(t / N)) && home(p)) return p;
  }
  return null;
}

/** Joutilas joukko väistyy itse rakennuspaikalta. */
function stepAside(o: Unit, r: Rect, N: number): void {
  if (o.landed) o.wantLand = false; // maassa oleva griippi nousee työmaan tieltä
  if (!inRect(o.post, r)) return;
  const taken = new Set(tilesOf(r, N));
  let best: Vec | null = null, bestD = Infinity;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = Math.floor(o.x) + dx, y = Math.floor(o.y) + dy;
    if (!walkable(o.nav, x, y) || taken.has(idx(x, y, N))) continue;
    const p = { x: x + 0.5, y: y + 0.5 }, d = dist(p, o) + (rectDist(p, r) < 1 ? 1.2 : 0); // vierusruudut jäävät rakentajille
    if (d < bestD) { best = p; bestD = d; }
  }
  if (best) o.post = best;
}

function failMachine(w: World, u: Unit, target: Unit, kind: News['kind']): void {
  if (u.build?.auto) { u.rejected.set(target.id, w.tick + AUTO_SKIP); endAutoRepair(u); return; }
  if (u.area?.kind === 'repair') {
    if (kind === 'unreachable') {
      u.area.skip.add(-target.id);
      if (continueAreaWork(w, u)) return;
    }
    u.area = null;
  }
  w.news.push({ kind, owner: u.owner, what: null, at: vec(target), unitId: u.id });
  endBuild(w, u);
}

function fail(w: World, u: Unit, kind: News['kind'], r: Rect): void {
  const s = u.build!;
  if (s.auto) { u.rejected.set(-s.id, w.tick + AUTO_SKIP); endAutoRepair(u); return; }
  if (u.area && (u.area.kind === 'repair' || u.area.kind === 'assist')) {
    if (kind === 'unreachable' && s.id) {
      u.area.skip.add(s.id);
      if (continueAreaWork(w, u)) return;
    }
    u.area = null;
  }
  // Muurista ohitetaan ruudut, joihin ei voi rakentaa. Rahan loppuminen lopettaa koko työn.
  if (s.tiles && (kind === 'occupied' || kind === 'unreachable')) { moveOn(w, u); return; }
  w.news.push({ kind, owner: u.owner, what: s.kind, at: centreOf(r), unitId: u.id });
  endBuild(w, u);
}

/** Itse aloitettu korjaus loppui: keruu jatkuu siitä, mihin se jäi, ja joutilas palaa paikalleen. Pelaajalle ei kerrota mitään. */
export function endAutoRepair(u: Unit): void {
  u.build = null;
  u.spot = null; u.worked = 0; u.misses = 0; u.restUntil = 0;
  halt(u);
}

/** Rakentaminen päättyi tai ei onnistunut: seuraava vaihe, aiempi työ tai koti. */
function endBuild(w: World, u: Unit): void {
  u.build = null;
  u.spot = null; u.worked = 0; u.misses = 0; u.restUntil = 0;
  halt(u);
  u.post = vec(u);
  if (u.followId) { u.followWork = false; return; }
  u.stepDone = true;
  if (u.gather?.kind === 'gold' && !u.carrying) {
    const check = canAssignMine(w, u, u.gather.tile);
    if (check !== 'ok') stopMine(w, u, u.gather.tile, check === 'full' ? 'mineFull' : 'mineEmpty');
  }
}
