// Armeija: milloin lähdetään, mitä reittiä, miten piiritys etenee ja milloin vetäydytään.
import { FOOD_MAX, isMain } from '../sim/data';
import { MAP_SIZE, T, type OwnView, type Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, clampPoint, distanceTo, explore, gap, least, middle, openNear, pointOf, reachableNear, reaches, sum, tileAt, toward, trace } from './geo';
import { combThrough, jobless, fieldFrom, fledFrom, foeBase, foeForgotten, foeKing, foeLost, foeSite, knowsFoe, foePower, foesNear, hasFreeMessenger, lightMul, lit, minute, noteAsked, order, powerOf, sightMul, thawWarning, towersNear, unitCount, type FoeBuilding, type Mind } from './mind';
import { canFly, warnedOf } from './post';
import { newsAge } from './scouting';
import { SPEED, foodOf, isTower, towerValue } from './stats';

type Phase = 'home' | 'march' | 'siege' | 'back';
/**
 * Saaristo: matkat meren yli hoitaa laivasto (naval.ts). Mantereella War.sea puuttuu, eikä mikään alla muutu.
 * parted = pisteet ovat eri saarilla, tai jälkimmäisen saari ei ole tiedossa. cross = laivasto vie joukot kohteen saarelle:
 * 'took' = laivasto otti joukot (sota ei enää käske niitä), 'wait' = odotetaan laivoja, 'no' = sota jatkaa maitse.
 * strand = joukot ovat vieraalla saarella ja palaavat kotiin laivalla (true = laivasto otti ne).
 * hunt = kuninkaan etsintä jatkuu toisella saarella (true = laivasto hoitaa).
 */
export interface SeaHooks {
  parted(m: Mind, a: Vec, b: Vec): boolean;
  cross(m: Mind, w: War, troops: OwnView[], goal: Vec): 'took' | 'wait' | 'no';
  strand(m: Mind, w: War, force: OwnView[], at: Vec): boolean;
  hunt(m: Mind, w: War, troops: OwnView[]): boolean;
}
export interface War {
  phase: Phase; force: Set<number>; path: Vec[]; leg: number; legAt: number; phaseAt: number;
  orderedAt: number; unstuckAt: number; target: Vec | null; searched: Vec[]; moved: number;
  restUntil: number;       // epäonnistuneen hyökkäyksen jälkeen kootaan voimia
  flank: number;           // kuinka mielellään tämä tekoäly kiertää
  launches: number; stuck: number;
  sent: number;            // nykyiseen hyökkäyserään sidottu ruoka
  opening: number;         // minuutti, jolloin ensimmäinen hyökkäys voi aikaisintaan lähteä
  sea?: SeaHooks;          // vain Saaristossa
  breachAt: number; breachUntil: number; // milloin muurin murtaminen alkoi ja mihin asti joukko on siinä kiinni
  waitUntil: number;       // säävelho tekee joukolle jääsiltaa: matka odottaa tähän askeleeseen asti (mages.ts)
}
export const createWar = (m: Mind): War => ({
  phase: 'home', force: new Set(), path: [], leg: 0, legAt: 0, phaseAt: 0, orderedAt: -1e9, unstuckAt: -1e9, target: null, searched: [], moved: 0,
  restUntil: 0, flank: m.dice.next(), launches: 0, stuck: 0, sent: 0, breachAt: -1, breachUntil: -1, waitUntil: -1, opening: m.skill.firstAttack + m.dice.range(0, 2.5),
});

const SPREAD = 9;

export const forceOf = (m: Mind, w: War): OwnView[] => m.soldiers.filter((u) => w.force.has(u.id));
export const homeTroops = (m: Mind, w: War): OwnView[] => m.soldiers.filter((u) => !w.force.has(u.id) && u.live && u.state !== 'blocked' && gap(u, m.home) < 32 && onHome(m, w, u));
/** Saaristossa kotijoukot ovat kotisaarella. Mantereella aina tosi. */
const onHome = (m: Mind, w: War, u: Vec): boolean => !w.sea || !w.sea.parted(m, u, m.home);

export function runWar(m: Mind, w: War, threatened: number): void {
  const scale = Math.max(1, m.mapSize / MAP_SIZE);
  for (const id of w.force) if (!m.soldiers.some((u) => u.id === id && (u.live || m.tick - u.seenAt < 100 * SECOND * scale))) w.force.delete(id);
  const force = forceOf(m, w), near = force.filter((u) => u.live);
  if (w.phase === 'home') { gatherAtHome(m, w); if (threatened <= 0) consider(m, w); return; }
  if (force.length === 0) { w.restUntil = Math.max(w.restUntil, m.tick + (m.beaten ? 50 : m.skill.attackRest) * SECOND); finish(m, w, 'home'); return; }
  if (near.length === 0) { lostTouch(m, w, force); return; }
  const at = crowd(near), minis = m.minis.filter((u) => u.live && (!w.sea || !w.sea.parted(m, u, at))); // Saaristossa vain saman saaren
  leadMinis(m, minis, at, w);
  // Kohde on pyyhkiytynyt kartalta matkan aikana: ei jatketa vanhan tiedon varassa.
  if (w.phase !== 'back' && ((m.forgotAt > w.phaseAt && foeForgotten(m)) || goalLost(m, w)) && foesNear(m, at, 13, 4 * SECOND).length === 0) finish(m, w, 'back');
  if (w.phase === 'back') { comeBack(m, w, force, at); return; }
  if (threatened > 0 && recall(m, w, force, at, threatened)) return;
  if (losing(m, w, near, at)) { finish(m, w, 'back'); return; }
  reinforce(m, w, at, threatened);
  if (w.phase === 'march') march(m, w, near, at); else siege(m, w, near, at);
}

/** Katosiko juuri tämän hyökkäyksen kohde kartalta, vaikka toinen vihollinen tunnetaan yhä. Jos sen luota tiedetään jotain, matka jatkuu. */
function goalLost(m: Mind, w: War): boolean {
  const end = w.path[w.path.length - 1], king = foeKing(m), by = (p: Vec): boolean => gap(p, end!) <= 16;
  return end !== undefined && m.lost.some((c) => c.tick > w.phaseAt && by(c)) && !(king && by(king)) && ![...m.foeBuildings.values()].some((b) => by(centreOf(b)));
}

/** Yhteydessä oleva hyökkäysjoukko: missä se on ja minne se on menossa. null = armeija on kotona tai poissa valosta. */
export function vanguard(m: Mind, w: War): { at: Vec; ahead: Vec; near: OwnView[] } | null {
  if (w.phase === 'home') return null;
  const near = forceOf(m, w).filter((u) => u.live);
  if (near.length === 0) return null;
  return { at: crowd(near), ahead: w.phase === 'back' ? m.home : w.target ?? w.path[Math.min(w.leg, w.path.length - 1)] ?? foeBase(m), near };
}
/** Uusi reitti siitä, missä joukko nyt on (jääsillan ylitettyään). */
export function reroute(m: Mind, w: War, from: Vec): void {
  const path = routeTo(m, w, from, foeKing(m) ?? foeBase(m));
  if (path.length > 0) { w.path = path; w.leg = 0; }
  w.legAt = m.tick; w.orderedAt = -1e9;
}

/** Joukon tihein kohta: keskipiste ilman kauas jääneitä. */
function crowd(us: readonly OwnView[]): Vec {
  const c = middle(us), close = us.filter((u) => gap(u, c) < 12);
  return close.length > 0 ? middle(close) : least(us, (u) => gap(u, c))!;
}

function finish(m: Mind, w: War, phase: 'home' | 'back'): void {
  w.phase = phase; w.phaseAt = m.tick; w.orderedAt = -1e9; w.target = null; w.searched = [];
  if (phase === 'home') {
    w.force.clear();
    w.sent = 0;
    if (w.launches > 0 && !m.beaten) w.restUntil = Math.max(w.restUntil, m.tick + m.skill.attackRest * SECOND);
  }
}

// ---- Kotona ----

export const rally = (m: Mind): Vec => ({ x: m.home.x + m.front.x * 8, y: m.home.y + m.front.y * 8 });

function gatherAtHome(m: Mind, w: War): void {
  if (!m.main || m.tick - w.orderedAt < 4 * SECOND || m.tick - m.alarm < 4 * SECOND) return;
  w.orderedAt = m.tick;
  const warned = warnedOf(m), spot = warned && onHome(m, w, warned) && reaches(fieldFrom(m, 'home', m.home), warned) ? toward(warned, m.home, 3) : rally(m);
  order(m, m.soldiers.filter((u) => u.live && u.state === 'idle' && gap(u, spot) > 6 && onHome(m, w, u)), 'move', [spot], { returnHome: false });
  // Kerran jumiin jäänyt ei saa muuten uutta käskyä: jos kotoa pääsee sen luo, sekin tulee kokoontumaan.
  if (m.tick - w.unstuckAt > 25 * SECOND) {
    w.unstuckAt = m.tick;
    const field = fieldFrom(m, 'home', m.home);
    order(m, m.soldiers.filter((u) => u.live && u.state === 'blocked' && !w.force.has(u.id) && gap(u, spot) > 6 && onHome(m, w, u) && reaches(field, u)), 'move', [spot], { returnHome: false });
  }
  const far = m.minis.filter((u) => jobless(m, u) && gap(u, m.home) > 7 && onHome(m, w, u));
  order(m, far, 'move', [{ x: m.home.x + m.front.x * 4, y: m.home.y + m.front.y * 4 }]);
}

/** Onko jossain rakennuksessa tuote valmistumassa. Maksamaton odottaa kultaa: jos sitä ei enää tule, se odottaisi ikuisesti. */
const producing = (m: Mind): boolean => m.v.buildings.some((b) => b.queue.some((q) => !q.unpaid));

/** Vihollisen voima sellaisena kuin sen voi arvata: nähdyt joukot, tornit, kuningas ja se, mitä sen jälkeen on ehtinyt syntyä. */
export function guessFoe(m: Mind): number {
  const base = foeBase(m), t = minute(m);
  const known = foePower(m, [...m.foes.values()].filter((f) => f.kind !== 'commander' && m.tick - f.tick < 6 * MINUTE));
  const towers = sum([...m.foeBuildings.values()], (b) => (b.ready && isTower(b.kind) && gap(centreOf(b), base) < 16 ? towerValue(b.kind) : 0));
  const growth = 38 + 6 * Math.min(t, 15), typical = Math.max(0, t - 3.5) * growth; // tavallisen pelaajan armeija tällä hetkellä
  const blind = Math.min(4, newsAge(m) / MINUTE);
  // Tuore tieto ratkaisee, vanhaan sekoittuu yhä enemmän arvausta.
  const belief = newsAge(m) === Infinity ? typical : known + growth * blind * 0.8;
  return Math.min(belief, typical * 1.8 + 200) + towers + 80;
}

/** Yhden hyökkäysaallon enimmäiskoko ruokana: kasvaa pelin ajan kuluessa (5 min pieniä, 30 min jälkeen suuria armeijoita). */
export function waveCap(m: Mind, w: War, launched = w.launches): number {
  const p = Math.max(0, Math.min(1, (minute(m) - 5) / 25));
  const curve = 0.4 * p + 0.6 * p * p;
  const byTime = m.skill.wave + (m.skill.waveMax - m.skill.wave) * curve;
  const byWaves = Math.min(m.skill.waveStep * 2, launched * m.skill.waveStep * 0.5);
  return Math.min(m.skill.army, m.skill.waveMax, Math.round(byTime + byWaves));
}

/** Kuinka paljon joukkoja saa lähettää hyökkäykseen: alkupelissä enintään puolet (paitsi jos joukkoja on <= 20 ruokaa), loppupelissä täysi aalto. */
export function attackBudget(m: Mind, w: War, totalFood: number, launched = w.launches): number {
  const cap = m.beaten ? m.skill.army : waveCap(m, w, launched);
  if (m.beaten || totalFood <= 20) return Math.min(cap, totalFood);
  const share = 0.5 + 0.5 * Math.max(0, Math.min(1, (minute(m) - 12) / 16));
  return Math.min(cap, Math.max(1, Math.floor(totalFood * share)));
}

const HEAVY: ReadonlySet<string> = new Set(['flyingWagon', 'bomber', 'catapult', 'giant', 'mole']);

/** Valitsee hyökkäysjoukon enintään cap ruoan edestä tasapainoisesti eri joukkolajeista. Loppupelissä raskaat yksiköt priorisoidaan mukaan. */
export function pickWave(troops: readonly OwnView[], cap: number, heavyFirst = false): OwnView[] {
  if (sum(troops, (u) => foodOf(u.kind)) <= cap) return [...troops];
  const groups = new Map<string, OwnView[]>();
  for (const u of troops) {
    let g = groups.get(u.kind);
    if (!g) { g = []; groups.set(u.kind, g); }
    g.push(u);
  }
  for (const g of groups.values()) g.sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp || a.id - b.id);
  const out: OwnView[] = [];
  let used = 0;
  const pickRoundRobin = (kinds: string[], limit: number): void => {
    let added = true;
    while (added) {
      added = false;
      for (const k of kinds) {
        const g = groups.get(k)!;
        if (g.length === 0) continue;
        const u = g[0], f = foodOf(u.kind);
        if (used + f > limit && out.length > 0) continue;
        g.shift(); out.push(u); used += f; added = true;
      }
    }
  };
  const kinds = [...groups.keys()].sort();
  if (heavyFirst) {
    const heavies = kinds.filter((k) => HEAVY.has(k));
    if (heavies.length > 0) pickRoundRobin(heavies, Math.max(Math.round(cap * 0.5), 12));
  }
  pickRoundRobin(kinds, cap);
  return out;
}

/**
 * Kun vihollisen paikkaa ei tiedetä, sitä etsitään ensin tiedustelemalla: armeija ei lähde arvauksen varaan. Aika lasketaan ensimmäisen
 * hyökkäyksen sallitusta hetkestä tai siitä, kun tieto katosi. Sen jälkeen armeija lähtee itse etsimään, jottei ottelu jää
 * ratkeamatta, kun scoutit kaatuvat aina.
 */
const SEEK_FIRST = 5 * MINUTE;
function consider(m: Mind, w: War): void {
  const { skill } = m;
  const noGold = !m.mine || !m.workers.some((u) => u.job === 'gold' && (u.live || m.tick - u.seenAt < 90 * SECOND));
  const waited = m.tick - w.phaseAt;
  const stalled = noGold && minute(m) > w.opening + 4 && waited > 90 * SECOND && !producing(m) && m.v.resources.gold < Math.max(80, m.reserve.gold);
  const troops = stalled ? m.soldiers.filter((u) => !w.force.has(u.id) && u.live && gap(u, m.home) < 32 && onHome(m, w, u)) : homeTroops(m, w).filter((u) => u.hp > u.maxHp * 0.35);
  const food = sum(troops, (u) => foodOf(u.kind));
  const cap = m.beaten ? skill.army : waveCap(m, w);
  const budget = stalled ? food : attackBudget(m, w, food);
  const armyFull = stalled || food >= skill.army * 0.85 || m.v.resources.foodUsed >= FOOD_MAX - 10;
  const impatient = w.launches > 0 && waited >= (skill.attackRest + 110) * SECOND;
  const minWave = impatient ? skill.launch : Math.min(cap * 0.65, Math.max(skill.launch, Math.round(cap * 0.6)));
  const need = stalled ? (m.v.resources.gold < 60 ? 1 : 2) : m.beaten ? 8 : armyFull ? Math.min(food, minWave) : minWave;
  // Tyhjä joukko ei lähde: ruoka voi olla täynnä (laivat, työläiset), vaikka kotona ei ole yhtään sotilasta (need olisi 0).
  if (troops.length === 0 || !m.main || minute(m) < w.opening || m.tick < w.restUntil || food < need || budget < (stalled ? 1 : Math.min(skill.launch, need))) return;
  if (!m.beaten && w.launches > 0 && m.foeBuildings.size === 0 && !foeKing(m) && m.foeSeenAt > 0 && m.tick - m.foeSeenAt < (foeLost(m) ? 10 : 3) * MINUTE && m.foeHomes.length <= 1) m.beaten = true;
  if (m.beaten) {
    if (foeKing(m) || m.foeBuildings.size > 0) m.beaten = false; else { hunt(m, w, troops); return; }
  }
  if (!stalled && !knowsFoe(m) && m.tick - Math.max(m.blindSince, w.opening * MINUTE) < SEEK_FIRST) return;
  const squad = pickWave(troops, budget, skill.heavy && minute(m) >= 18 && budget >= 28);
  const readyBatch = (food >= cap && (w.launches === 0 || waited >= (skill.attackRest + 30) * SECOND)) || impatient;
  const full = armyFull || readyBatch;
  const mini = m.minis.find((u) => u.live && gap(u, m.home) < 20);
  if (!mini && !armyFull && m.v.buildings.some((b) => b.queue.some((q) => q.kind === 'minicommander'))) return;
  const mine = powerOf(m, squad), guess = guessFoe(m);
  // Ensin tuoretta tietoa. Paenneesta vihollisesta (fledFrom) sitä ei tule: raunioilla ei ole mitään nähtävää, eikä tiedustelija
  // enää käy siellä (scouting.ts), joten odottaminen pidättelisi vajaat aallot kotona koko loppuottelun.
  if (newsAge(m) > 4 * MINUTE && !full && unitCount(m, 'scout') > 0 && !fledFrom(m)) return;
  const patience = Math.min(0.35, Math.max(0, minute(m) - w.opening - 4) * 0.03);
  if (mine < guess * (skill.margin - patience) && !full) return;
  launch(m, w, squad);
}

function sweepAround(m: Mind, center: Vec): Vec[] {
  const out: Vec[] = [], s = Math.max(0.7, sightMul(m));
  const cx = (center.x > m.mapSize / 2 ? 11 : -11) * s, cy = (center.y > m.mapSize / 2 ? 11 : -11) * s;
  const pts: [number, number][] = [[cx, cy], [cx, 0], [0, cy], [9 * s, 0], [7 * s, 7 * s], [0, 9 * s], [-7 * s, 7 * s], [-9 * s, 0], [-7 * s, -7 * s], [0, -9 * s], [7 * s, -7 * s]];
  for (const [dx, dy] of pts) {
    const p = clampPoint({ x: center.x + dx, y: center.y + dy }, m.mapSize);
    const t = m.land[tileAt(p, m.mapSize)];
    if (t !== T.WATER && t !== T.ICE && t !== T.MOUNTAIN && out.every((o) => gap(o, p) > 4)) out.push(p);
  }
  return out;
}

function launch(m: Mind, w: War, troops: OwnView[]): void {
  if (troops.length === 0) return;
  const goal = foeKing(m) ?? foeBase(m);
  if (w.sea && w.sea.parted(m, crowd(troops), goal)) { w.sea.cross(m, w, troops, goal); return; }
  const path = routeTo(m, w, crowd(troops), goal);
  if (path.length === 0) return;
  w.launches++;
  if (!m.minis.some((u) => u.live && gap(u, m.home) < 20)) {
    order(m, troops, 'attack', [...path, ...sweepAround(m, goal)], { returnHome: true });
    noteAsked(m, troops);
    w.phaseAt = m.tick; w.restUntil = Math.max(w.restUntil, m.tick + (m.beaten ? 90 : m.skill.attackRest) * SECOND);
    return;
  }
  w.force = new Set(troops.map((u) => u.id));
  w.sent = sum(troops, (u) => foodOf(u.kind));
  w.phase = 'march'; w.phaseAt = m.tick; w.path = path; w.leg = 0; w.legAt = m.tick; w.orderedAt = -1e9; w.stuck = 0; w.searched = [];
}

/** Reitin välipisteet. Vaaralliset ja epäluotettavat paikat kierretään. */
function routeTo(m: Mind, w: War, from: Vec, to: Vec): Vec[] {
  const N = m.mapSize, risk = new Uint8Array(m.land.length), add = (p: Vec, r: number, by: number): void => {
    for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(N - 1, p.y + r); y++) for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(N - 1, p.x + r); x++) {
      const i = y * N + x;
      if ((x + 0.5 - p.x) * (x + 0.5 - p.x) + (y + 0.5 - p.y) * (y + 0.5 - p.y) <= r * r) risk[i] = Math.min(200, risk[i] + by);
    }
  };
  const base = foeBase(m);
  for (const f of foesNear(m, middle([from, to]), Math.ceil(N * 1.5), 3 * MINUTE)) if (gap(f, base) > 14) add(f, 6, 3);
  for (const b of m.foeBuildings.values()) if (isTower(b.kind)) add(centreOf(b), 8, 6);
  const doubtAge = m.skill.doubts ? 6 * MINUTE : 3 * MINUTE;
  for (const d of m.doubts) if (m.tick - d.tick < doubtAge) add(d.at, 4, m.skill.doubts ? 25 : 16);
  // Joka ottelussa ja hyökkäyksessä hieman eri maku: toinen puoli karttaa tuntuu kalliimmalta.
  const side = (w.launches % 2 === 0) === (w.flank < 0.5) ? 1 : -1, d = gap(m.home, base) || 1;
  const nx = (-(base.y - m.home.y) / d) * side, ny = ((base.x - m.home.x) / d) * side, weight = w.flank > 0.25 && w.flank < 0.75 ? 3 : 0;
  if (weight) for (let i = 0; i < risk.length; i++) {
    const p = pointOf(i, N);
    if ((p.x - m.home.x) * nx + (p.y - m.home.y) * ny > 0) risk[i] = Math.min(200, risk[i] + weight);
  }
  let land = m.walk;
  // Sulava jää on vettä: hyökkäys ei lähde sen yli. Talvella jää kestää kaikki, joten sitä ei kierretä.
  if (thawWarning(m)) {
    const dry = m.walk.slice();
    for (let i = 0; i < dry.length; i++) if (dry[i] === T.ICE) dry[i] = T.WATER;
    land = dry;
  }
  let tiles = trace(explore(land, from, risk), openNear(land, to));
  if (tiles.length === 0 || gap(pointOf(tiles[tiles.length - 1], N), to) > 6) {
    // Kartan mukaan perille ei pääse lainkaan: ehkä silta on pyyhitty siitä pois tai jää on ainoa reitti.
    const old = m.walk.slice();
    for (const t of m.bridges) if (!m.eyes[t]) old[t] = T.BRIDGE;
    if (thawWarning(m)) {
      for (let i = 0; i < risk.length; i++) if (old[i] === T.ICE) risk[i] = 200;
    }
    tiles = trace(explore(old, from, risk), openNear(old, to));
    // Muuri sulkee tien: reitti kulkee siitä läpi, ja joukko murtaa sen (breach).
    if (m.skill.carts !== 'never' && (tiles.length === 0 || gap(pointOf(tiles[tiles.length - 1], N), to) > 6)) {
      const open = walls(m);
      for (const b of open) { old[b.y * N + b.x] = T.GATE; risk[b.y * N + b.x] = 60; }
      if (open.length > 0) tiles = trace(explore(old, from, risk), openNear(old, to));
    }
  }
  let goal = to;
  if (tiles.length === 0) {
    // Kohdetta lähin vapaa ruutu voi olla metsän tai vuorten sulkema tasku: silloin mennään niin lähelle kuin pääsee, eikä jäädä kotiin.
    const field = explore(land, from, risk), near = reachableNear(field, to, 12);
    if (near >= 0) { tiles = trace(field, near); goal = pointOf(near, N); }
  }
  const out: Vec[] = [], end = tiles.length - 6, wet = (i: number): boolean => m.land[tiles[i]] === T.BRIDGE || m.land[tiles[i]] === T.ICE || m.bridges.has(tiles[i]);
  // Välipiste noin 11 ruudun välein sekä aina juuri ennen siltaa ja sen jälkeen. Sillalle ei pysähdytä.
  for (let i = 1, since = 0; i < end; i++) {
    since++;
    const before = !wet(i) && i + 3 < tiles.length && wet(i + 3) && !wet(i + 2), after = !wet(i) && i > 4 && wet(i - 4) && !wet(i - 3);
    if (before || after || (since >= 11 && ![0, 1, 2, 3, 4].some((k) => wet(Math.min(i + k, tiles.length - 1)) || wet(Math.max(i - k, 0))))) { out.push(pointOf(tiles[i], N)); since = 0; }
  }
  if (tiles.length > 0) out.push({ x: goal.x, y: goal.y });
  return out;
}

/**
 * Saaristo: laivasto laski joukot maihin kohteen saarelle (naval.ts). Jos hyökkäys on jo käynnissä samalla saarella,
 * ne ovat apujoukkoja; muuten tästä alkaa uusi hyökkäys kuten maitse tulleilla.
 */
export function landed(m: Mind, w: War, troops: OwnView[], at: Vec): void {
  if (troops.length === 0) return;
  const food = sum(troops, (u) => foodOf(u.kind));
  if ((w.phase === 'march' || w.phase === 'siege') && w.force.size > 0) {
    for (const u of troops) w.force.add(u.id);
    w.sent += food;
    return;
  }
  const goal = foeKing(m) ?? foeBase(m), path = w.sea && w.sea.parted(m, at, goal) ? [] : routeTo(m, w, at, goal);
  w.launches++;
  w.force = new Set(troops.map((u) => u.id));
  w.sent = food;
  w.phase = path.length > 0 ? 'march' : 'siege';
  w.phaseAt = m.tick; w.path = path; w.leg = 0; w.legAt = m.tick; w.orderedAt = -1e9; w.stuck = 0; w.searched = []; w.target = null;
}

/** Toinen reitti samaan paikkaan: valehyökkäyksen suunta. */
export const otherRoute = (m: Mind, w: War, from: Vec): Vec[] => routeTo(m, { ...w, launches: w.launches + 1, flank: w.flank < 0.5 ? 0.3 : 0.7 }, from, foeBase(m));

// ---- Matka ----

/** Edetään yhdessä: seuraavaan pisteeseen lähdetään vasta, kun suurin osa on koolla. */
function march(m: Mind, w: War, near: OwnView[], at: Vec): void {
  const point = w.path[w.leg];
  if (!point) { w.phase = 'siege'; w.phaseAt = m.tick; w.orderedAt = -1e9; return; }
  if (m.tick < w.waitUntil) return;
  const last = w.leg >= w.path.length - 1;
  const blocked = near.filter((u) => u.state === 'blocked');
  if (breach(m, w, near, at, blocked.length > near.length * 0.25)) return;
  if (blocked.length > near.length * 0.25 && m.tick - w.legAt > 2 * SECOND) { detour(m, w, near, blocked[0]); return; }
  // Silta, jota ei olekaan, huomataan jo rannalta.
  if (w.leg > 0 && m.tick % SECOND < m.skill.pace && gap(at, point) < 14 && !lineOpen(m, w.path[w.leg - 1], point)) { detour(m, w, near, at); return; }
  const there = near.filter((u) => gap(u, point) < SPREAD).length, fighting = near.filter((u) => u.state === 'fighting').length;
  const goal = foeKing(m) ?? foeBase(m);
  if (gap(at, goal) < 15 || (last && there > near.length * 0.5)) { w.phase = 'siege'; w.phaseAt = m.tick; w.orderedAt = -1e9; return; }
  const slow = Math.min(...near.map((u) => SPEED[u.kind] ?? 2.2)), limit = (12 / slow + 14) * SECOND;
  const gathered = there >= near.length * 0.75 || (there >= near.length * 0.4 && m.tick - w.legAt > limit);
  if (gathered && fighting < near.length * 0.2) {
    if (last) { w.phase = 'siege'; w.phaseAt = m.tick; w.orderedAt = -1e9; return; }
    w.leg++; w.legAt = m.tick; w.orderedAt = -1e9; return;
  }
  if (m.tick - w.legAt > limit * 3 && fighting === 0) { detour(m, w, near, at); return; }
  if (m.tick - w.orderedAt < (w.orderedAt < 0 ? 0 : 5) * SECOND) return;
  const first = w.orderedAt < w.legAt;
  w.orderedAt = m.tick;
  // Taistelevia ei keskeytetä. Muut ajavat heidät kiinni tai jatkavat pisteeseen.
  const free = near.filter((u) => u.state !== 'fighting' && (first || (u.state === 'idle' && gap(u, point) > 5)));
  if (first) free.push(...m.minis.filter((u) => u.live && gap(u, at) < 15 && u.hp > u.maxHp * 0.5));
  const foes = foesNear(m, at, 9, 2 * SECOND);
  if (foes.length > 0 && fighting > 0) order(m, near.filter((u) => u.state !== 'fighting'), 'attack', [least(foes, (f) => gap(f, at))!], { returnHome: false });
  else order(m, free, 'move', [point], { returnHome: false });
}

const walls = (m: Mind): FoeBuilding[] => [...m.foeBuildings.values()].filter((b) => b.kind === 'wall' || b.kind === 'gate');
/**
 * Muuri tai portti tukkii tien: joukko murtaa sen eikä kierrä (tavallinen ja vaikea). Ruutikärryt räjäyttävät sen (carts.ts) ja
 * katapultit ampuvat. Muut odottavat hetken räjähdystä ja hakkaavat sitten itse.
 */
function breach(m: Mind, w: War, near: OwnView[], at: Vec, blocked: boolean): boolean {
  if (m.skill.carts === 'never') return false;
  if (!blocked && m.tick % SECOND >= m.skill.pace) return m.tick < w.breachUntil; // reittihaku enintään kerran sekunnissa
  const point = w.path[w.leg] ?? foeBase(m), fort = least(walls(m).filter((b) => gap(centreOf(b), at) < 11), (b) => gap(centreOf(b), at) + gap(centreOf(b), point) * 0.5);
  if (!fort || (!blocked && lineOpen(m, at, point))) return false;
  if (w.breachAt < 0 || m.tick - w.breachAt > 90 * SECOND) w.breachAt = m.tick;
  w.legAt = m.tick; w.breachUntil = m.tick + 1.5 * SECOND;
  if (m.tick - w.orderedAt < 3 * SECOND) return true;
  w.orderedAt = m.tick;
  const carts = m.v.own.some((u) => u.kind === 'powderCart' && u.live && !u.trap && gap(u, at) < 20), c = centreOf(fort), foes = foesNear(m, at, 9, 2 * SECOND);
  const free = near.filter((u) => u.state !== 'fighting'), wait = carts && m.tick - w.breachAt < 15 * SECOND;
  if (foes.length > 0) order(m, free, 'attack', [least(foes, (f) => gap(f, at))!], { returnHome: false });
  else order(m, wait ? free.filter((u) => u.kind === 'catapult') : free, 'attack', [c], { targetId: fort.id, returnHome: false });
  return true;
}

/** Pääseekö pisteestä toiseen järkevää reittiä sen mukaan, mitä nyt tiedetään. */
const lineOpen = (m: Mind, a: Vec, b: Vec): boolean => distanceTo(fieldFrom(m, 'leg', a), b) < gap(a, b) * 2.5 + 12;

/** Matka katkesi: kartta oli väärässä. Uusi reitti siitä, mitä nyt näkyy. */
function detour(m: Mind, w: War, near: OwnView[], at: Vec): void {
  w.stuck++;
  if (w.stuck > 6) { w.stuck = 0; w.restUntil = Math.max(w.restUntil, m.tick + (m.beaten ? 60 : m.skill.attackRest) * SECOND); finish(m, w, 'back'); return; }
  const spot = { x: at.x, y: at.y };
  if (!m.doubts.some((d) => gap(d.at, spot) < 8)) m.doubts.push({ at: spot, tick: m.tick, checked: false });
  const path = routeTo(m, w, crowd(near), foeKing(m) ?? foeBase(m));
  if (path.length === 0) { finish(m, w, 'back'); return; }
  w.path = path; w.leg = 0; w.legAt = m.tick; w.orderedAt = -1e9;
  order(m, near, 'move', [path[0]], { returnHome: false });
}

/** Minikomentajat kulkevat joukon keskellä, hieman takana. */
function leadMinis(m: Mind, minis: OwnView[], at: Vec, w: War): void {
  const ahead = w.phase === 'back' ? m.home : w.target ?? w.path[Math.min(w.leg, w.path.length - 1)] ?? foeBase(m);
  const gapMax = 6 * Math.min(1, lightMul(m));
  minis.forEach((u, i) => {
    const hurt = u.hp < u.maxHp * 0.5, spot = clampPoint(toward(at, ahead, hurt ? -6 : w.phase === 'march' ? 0.5 : -2.5 - i * 1.5), m.mapSize);
    if (gap(u, spot) > (w.phase === 'march' && !hurt ? gapMax : 2.5)) order(m, [u], 'move', [spot], { stance: 'whenAttacked' });
  });
}

// ---- Piiritys ----

/** Vihollisen tukikohdassa: kuningas ensin, sitten joukot ja tornit, lopuksi rakennukset. Kadonnutta kuningasta etsitään. */
function siege(m: Mind, w: War, near: OwnView[], at: Vec): void {
  const blocked = near.filter((u) => u.state === 'blocked');
  if (blocked.length > near.length * 0.5 && breach(m, w, near, at, true)) return;
  if (blocked.length > near.length * 0.5) { w.phase = 'march'; detour(m, w, near, blocked[0]); return; }
  if (m.tick - w.orderedAt < (m.skill.focus ? 1.5 : 3) * SECOND) return;
  w.orderedAt = m.tick;
  const king = foeKing(m), idle = near.filter((u) => u.state !== 'fighting');
  const machines = near.filter((u) => u.kind === 'catapult');
  const tower = least([...m.foeBuildings.values()].filter((b) => isTower(b.kind) && gap(centreOf(b), at) < 15), (b) => gap(centreOf(b), at));
  if (tower) order(m, machines.filter((u) => u.state !== 'fighting'), 'attack', [centreOf(tower)], { targetId: tower.id, returnHome: false });
  const troops = tower ? idle.filter((u) => u.kind !== 'catapult') : idle;

  if (king?.seen) {
    w.target = { x: king.x, y: king.y };
    const guards = foePower(m, foesNear(m, king, 7, 2 * SECOND)) + sum(towersNear(m, king, 8), (b) => towerValue(b.kind));
    // Kuninkaan kimppuun kaikin voimin, kun siihen yltää tai vartijoita on vähän. Muuten ensin puolustajat.
    const all = m.skill.focus && (gap(king, at) < 7 || guards < powerOf(m, near) * 0.8);
    order(m, all ? near.filter((u) => u.kind !== 'catapult' && (u.state !== 'fighting' || gap(u, king) < 9) && !aimedAt(w, u, king, m)) : troops, 'attack', [king], { targetId: king.id, returnHome: false });
    return;
  }
  const foes = foesNear(m, at, 13, 3 * SECOND);
  if (foes.length > 0) {
    w.target = least(foes, (f) => gap(f, at))!;
    order(m, troops, 'attack', [w.target], { returnHome: false });
    return;
  }
  if (troops.length < near.length * 0.6) return;
  const goal = king && m.tick - king.tick < 3 * MINUTE ? king : foeBase(m), away = ![...m.foeBuildings.values()].some((b) => gap(centreOf(b), at) < 30);
  if (w.sea && away && seaward(m, w, near, at, goal)) return; // tämä saari on tyhjä: seuraavalle laivalla
  if (gap(at, goal) > 28 && away) {
    const path = routeTo(m, w, at, goal);
    if (path.length > 0) {
      w.phase = 'march'; w.phaseAt = m.tick; w.path = path; w.leg = 0; w.legAt = m.tick; w.orderedAt = -1e9; w.target = null; w.searched = []; w.stuck = 0;
      return;
    }
  }
  const next = nextTarget(m, w, at);
  if (!next) { if (!combThrough(m)) hunt(m, w, near); return; }
  if (w.sea && seaward(m, w, near, at, next.at)) return; // kohde on toisella saarella
  w.target = next.at;
  order(m, troops, 'attack', [next.at], { returnHome: false, ...(next.id ? { targetId: next.id } : {}) });
}

/** Saaristo: kohde on toisella saarella. Joukot laivoihin (sota päättyy, ja maihinnousu aloittaa uuden) tai odottamaan laivoja. */
function seaward(m: Mind, w: War, near: OwnView[], at: Vec, goal: Vec): boolean {
  if (!w.sea || !w.sea.parted(m, at, goal)) return false;
  const r = w.sea.cross(m, w, near, goal);
  if (r === 'took') finish(m, w, 'home');
  else if (r === 'wait' && m.tick - w.phaseAt > 4 * MINUTE) finish(m, w, 'back'); // laivoja ei tule: kotiin
  return r !== 'no';
}

const aim = new WeakMap<War, { at: Vec; tick: number }>();
export const forgetWar = (w: War): void => { aim.delete(w); };
/** Kuninkaan jahtikäskyä ei toisteta turhaan: käsky keskeyttää lyönnin. */
function aimedAt(w: War, u: OwnView, king: Vec, m: Mind): boolean {
  const a = aim.get(w);
  if (a && m.tick - a.tick < 4 * SECOND && gap(a.at, king) < 3) return u.state === 'fighting' || u.state === 'moving';
  aim.set(w, { at: { x: king.x, y: king.y }, tick: m.tick });
  return false;
}

/** Seuraava kohde: viimeksi nähty kuningas, rakennukset, sitten paikat, joita ei ole vielä katsottu. */
function nextTarget(m: Mind, w: War, at: Vec): { at: Vec; id?: number } | null {
  const king = foeKing(m);
  if (king && m.tick - king.tick < 3 * MINUTE) return { at: { x: king.x, y: king.y } };
  const worth = (b: FoeBuilding): number => gap(centreOf(b), at) - (isMain(b.kind) ? 8 : b.kind === 'barracks' ? 5 : 0) + (b.kind === 'wall' || b.kind === 'gate' ? 60 : 0);
  const b = least([...m.foeBuildings.values()].filter((o) => gap(centreOf(o), at) < 30), worth);
  if (b) return { at: centreOf(b), id: b.id };
  const base = foeBase(m);
  const spots: Vec[] = [base];
  for (const r of [11 * Math.max(0.7, sightMul(m))]) for (const [x, y] of [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]]) {
    const p = { x: base.x + x * r, y: base.y + y * r };
    const t = m.land[tileAt(p, m.mapSize)];
    if (p.x > 3 && p.y > 3 && p.x < m.mapSize - 3 && p.y < m.mapSize - 3 && t !== T.WATER && t !== T.ICE) spots.push(p);
  }
  for (const p of spots) if (lit(m, p, 1) && !w.searched.some((q) => gap(p, q) < 1)) w.searched.push(p);
  const next = least(spots.filter((p) => !w.searched.some((q) => gap(p, q) < 1)), (p) => gap(p, at) + gap(p, base) * 0.5);
  if (!next) return null;
  if (w.target && gap(w.target, next) < 1 && m.tick - w.moved > 25 * SECOND) w.searched.push(next); // sinne ei pääse
  else if (!w.target || gap(w.target, next) >= 1) w.moved = m.tick;
  return { at: next };
}

const SWEPT = 5 * MINUTE;
/** Onko kohta nähty viime minuuteilla. */
const swept = (m: Mind, p: Vec): boolean => { const t = m.v.chart.seenAt[tileAt(p, m.mapSize)]; return t >= 0 && m.tick - t < SWEPT; };

/** Tukikohta on hävitetty, mutta kuningas on karussa: pienet ryhmät haravoivat kartan ja hyökkäävät näkemänsä kimppuun. */
function hunt(m: Mind, w: War, troops: OwnView[]): void {
  m.beaten = true;
  if (w.sea && w.sea.hunt(m, w, troops)) return;
  const field = explore(m.walk, crowd(troops), null), base = foeBase(m), cells: Vec[] = [], old: Vec[] = [];
  const step = Math.max(8, Math.round(Math.max(11, m.mapSize / 8.7) * Math.max(0.7, sightMul(m))));
  for (let y = 6; y < m.mapSize; y += step) for (let x = 6; x < m.mapSize; x += step) {
    const p = { x: x + 0.5, y: y + 0.5 }, near = pointOf(openNear(m.walk, p), m.mapSize);
    if (m.land[tileAt(near, m.mapSize)] === T.ICE) continue;
    if (gap(near, p) < 5 && reaches(field, near) && gap(near, m.home) > 15 && !lit(m, near, 1)) (swept(m, near) ? old : cells).push(near);
  }
  // Haku alkaa uudelleen joka lähdöllä. Äskettäin nähdyt kohdat ohitetaan, jotta isolla kartalla päästään myös kauimmaisiin kulmiin.
  if (cells.length === 0) cells.push(...old);
  const nonCat = troops.filter((u) => u.kind !== 'catapult'), walkers = nonCat.length > 0 ? nonCat : troops, n = Math.max(1, Math.min(6, Math.floor(walkers.length / 4)));
  const squads = Array.from({ length: n }, (_, i) => ({ us: walkers.filter((_u, k) => k % n === i), at: crowd(walkers), points: [] as Vec[], length: 0 }));
  while (cells.length > 0) {
    const s = least(squads, (o) => o.length)!, p = least(cells, (c) => gap(c, s.at) + gap(c, base) * 0.25)!;
    cells.splice(cells.indexOf(p), 1);
    s.length += gap(s.at, p) + 4; s.points.push(p); s.at = p;
  }
  for (const s of squads) order(m, s.us, 'attack', s.points, { returnHome: true });
  w.restUntil = m.tick + 100 * SECOND;
  finish(m, w, 'home');
}

// ---- Vetäytyminen, apujoukot ja yhteyden katkeaminen ----

function losing(m: Mind, w: War, near: OwnView[], at: Vec): boolean {
  if (!m.skill.focus && w.phase === 'march') return false;
  const foes = foesNear(m, at, 13, 4 * SECOND);
  if (foes.length === 0) return false;
  const king = foeKing(m);
  if (king?.seen && king.health < 0.4 && gap(king, at) < 8) return false; // enää vähän
  const theirs = foePower(m, foes) + sum(towersNear(m, at, 9), (b) => towerValue(b.kind) * 0.8), mine = powerOf(m, near.filter((u) => gap(u, at) < 14)) + powerOf(m, m.minis.filter((u) => u.live && gap(u, at) < 12));
  if (theirs < 120 && m.v.resources.gold < 60 && !producing(m)) return false;
  if (mine > theirs * (m.skill.focus ? 0.62 : 0.4)) return false;
  w.restUntil = Math.max(w.restUntil, m.tick + (m.beaten ? 45 : m.skill.attackRest) * SECOND);
  return true;
}

function comeBack(m: Mind, w: War, force: OwnView[], at: Vec): void {
  if (w.sea && w.sea.strand(m, w, force, at)) { finish(m, w, 'home'); return; } // vieraalta saarelta palataan laivalla
  const home = force.filter((u) => u.live && gap(u, m.home) < 18).length;
  const timeout = 120 * SECOND * Math.max(1, m.mapSize / MAP_SIZE);
  if (home >= force.filter((u) => u.live).length * 0.7 || m.tick - w.phaseAt > timeout) { finish(m, w, 'home'); return; }
  if (m.tick - w.orderedAt < 6 * SECOND) return;
  const first = w.orderedAt < w.phaseAt;
  w.orderedAt = m.tick;
  // Paluu samaa tietä, jota tultiin: se on varmasti auki.
  const back = [...w.path.slice(0, Math.max(0, w.leg)).filter((p) => gap(p, m.home) < gap(at, m.home) - 4).reverse(), rally(m)];
  order(m, force.filter((u) => first || (u.live && u.state !== 'moving' && gap(u, m.home) > 16)), 'move', back, { returnHome: true }, true);
}

/** Kotona tarvitaan apua: armeija kääntyy, ellei se ole jo voittamassa. */
function recall(m: Mind, w: War, force: OwnView[], at: Vec, need: number): boolean {
  if (need < 60 || w.phase === 'siege' && foeKing(m)?.seen && powerOf(m, force) > need) return false;
  const site = foeSite(m) ?? fledFrom(m) ?? foeKing(m); // aloituspaikka-arvauksen takia ei jätetä kotia puolustamatta
  if (site && gap(at, m.home) > gap(at, site) * 1.4 && powerOf(m, force) > need * 0.9) return false; // lyhyempi matka on voittoon
  w.restUntil = m.tick + 20 * SECOND;
  finish(m, w, 'back');
  return true;
}

function reinforce(m: Mind, w: War, at: Vec, threatened: number): void {
  // Saaristossa apujoukot tuodaan laivoilla myös piirityksen aikana: aallot ovat laivojen kokoisia.
  if ((w.phase === 'siege' && !w.sea) || threatened > 0 || m.tick % (5 * SECOND) >= m.skill.pace) return;
  const home = homeTroops(m, w).filter((u) => u.hp > u.maxHp * 0.5);
  const allowed = attackBudget(m, w, sum(home, (u) => foodOf(u.kind)) + w.sent, Math.max(0, w.launches - 1));
  const room = allowed - w.sent;
  if (room < 6) return;
  const force = forceOf(m, w);
  const fresh = pickWave(home, room, m.skill.heavy && minute(m) >= 18 && room >= 20), power = powerOf(m, fresh);
  if (power < Math.max(160, powerOf(m, force) * 0.35)) return;
  if (w.sea && fresh.length > 0 && w.sea.parted(m, crowd(fresh), at)) { w.sea.cross(m, w, fresh, at); return; } // apujoukot laivalla
  const path = routeTo(m, w, crowd(fresh), at);
  if (path.length === 0) return;
  for (const u of fresh) w.force.add(u.id);
  w.sent += sum(fresh, (u) => foodOf(u.kind));
  order(m, fresh, 'move', path, { returnHome: false });
}

/** Minikomentaja on kaatunut tai jäänyt jälkeen: lähetti vie viimeisen käskyn. */
function lostTouch(m: Mind, w: War, force: OwnView[]): void {
  const mini = m.minis.find((u) => u.live && (!w.sea || !w.sea.parted(m, u, middle(force))));
  if (mini && m.tick - w.phaseAt < 90 * SECOND * Math.max(1, m.mapSize / MAP_SIZE)) {
    const last = middle(force), leg = w.phase === 'march' ? w.path[w.leg] : undefined;
    const at = leg && gap(last, leg) > 1 ? clampPoint(toward(last, leg, Math.min(7, gap(last, leg))), m.mapSize) : last;
    if (gap(mini, at) > 3) { if (m.tick - w.orderedAt > 3 * SECOND) { w.orderedAt = m.tick; order(m, [mini], 'move', [at]); } return; }
  }
  const goal = foeKing(m) ?? foeBase(m), bold = (w.phase === 'siege' || (!mini && w.path.length > 0)) && powerOf(m, force) > guessFoe(m) * 0.5;
  const pts = bold ? [...(w.phase === 'march' ? w.path.slice(w.leg) : [goal]), ...sweepAround(m, goal)] : [rally(m)];
  if (hasFreeMessenger(m) || canFly(m, force, true)) {
    // Kyyhky ei kerro joukkojen tilannetta: vastausta ei jäädä odottamaan, vaan viestinviejä kysyy myöhemmin (askSilent).
    if (!order(m, force, bold ? 'attack' : 'move', pts.length > 0 ? pts : [goal], { returnHome: true }, true)) noteAsked(m, force);
  }
  w.restUntil = Math.max(w.restUntil, m.tick + (m.beaten ? 40 : m.skill.attackRest) * SECOND);
  finish(m, w, 'home');
}
