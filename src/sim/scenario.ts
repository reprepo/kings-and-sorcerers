// Ottelun alku: jokaisella paikalla kuningas aukealla ja scout matkalla kotiin, script linnassaan.
import { drawDisc, emptyChart } from './chart';
import { createBelief, linkAllies, observeOwn, say, seeWorld } from './belief';
import { initClimate, type ClimateOptions } from './climate';
import { BUILDINGS, START } from './data';
import { createWaves, type Patrol, type Script } from './enemy';
import { createEnvoy, type Envoy } from './envoy';
import { generateArchipelago, type IslandSpec } from './archipelago';
import { generateMap, type BridgeSite } from './mapgen';
import { slotsAround } from './path';
import { Rng } from './rng';
import { updateRoutes } from './routes';
import { stageOpening, type Stage } from './staging';
import { addBuilding, canPlaceOn, finishBuilding } from './buildings';
import { ringOf } from './places';
import { ARCHIPELAGO_MIN_SIZE, LARGE_SPAWN_MIN, MAP_SIZE, MAX_PLAYERS, T, TPS, type BuildingKind, type Faction, type MatchSetup, type UnitKind, type Vec } from './types';
import { addUnit, createWorld, dist, rivalsOf, tileOf, type Player, type Unit, type World } from './world';

const START_CHART_RADIUS = 13;
const SAFE_FROM_BASE = 24;   // partiot eivät tule tätä lähemmäs vastapuolen aloituspaikkaa
// Voimat on säädetty pelikaavalla, joka rakentaa tukikohdan ja armeijan: ks. tests/balance.test.ts.
const BASE_GUARDS: UnitKind[] = [...Array<UnitKind>(6).fill('swordsman'), ...Array<UnitKind>(4).fill('spearman'), 'cavalry', 'cavalry', ...Array<UnitKind>(7).fill('archer')];
const BRIDGE_GUARDS: UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'archer', 'archer', 'archer', 'archer'];
/** Vahvemman factionin joukkoja on vähemmän, jotta vastus on yhtä kova. */
const STRENGTH: Record<Faction, number> = { brute: 0.55, noble: 0.68 };
const PATROL: UnitKind[] = ['swordsman', 'swordsman', 'archer'];

export interface Scenario {
  world: World; scripts: Script[]; envoys: Envoy[];
  /** Kutsutaan joka askeleella juuri ennen kuin uponneen kuljetuksen matkustajat kuolevat ja kaatuneet poistetaan: tutoriaali suojaa tässä kuninkaat. */
  guard?: (w: World) => void;
}

/** Harjoitusottelu: yksi pelaaja scriptiä vastaan, ja palaavan scoutin piirros on väärennetty. */
export const practice = (
  seed: string, faction: Faction = 'brute', mapSize: number = MAP_SIZE,
  seasons = true, dayNight = true, climate: Partial<ClimateOptions> = {},
): MatchSetup => ({
  seed, mapSize, forgedStart: true, seasons, dayNight, ...climate,
  players: [{ faction, team: 0, control: 'seat' }, { faction: faction === 'brute' ? 'noble' : 'brute', team: 1, control: 'script' }],
});

/** Sillan paikka niin, että near on annetun tukikohdan puolella. */
const seenFromBase = (base: Vec, s: BridgeSite): BridgeSite => (dist(base, s.near) <= dist(base, s.far) ? s : { ...s, near: s.far, far: s.near });

/** stage = alkuvalikon ensimmäisen klipin lavastus (vain Manner). */
export function createScenario(setup: MatchSetup, stage?: Stage): Scenario {
  const mapKind = setup.mapKind ?? 'classic';
  const mapSize = setup.mapSize ?? MAP_SIZE;
  if (mapKind === 'archipelago') {
    if (mapSize < ARCHIPELAGO_MIN_SIZE) throw new Error('Saaristo vaatii vähintään suuren kartan.');
    if (setup.players.some((p) => p.control === 'script')) throw new Error('Harjoitusvihollinen ei ole käytettävissä Saaristossa.');
  }
  const t0 = setup.players.filter((p) => p.team === 0).length, t1 = setup.players.filter((p) => p.team === 1).length;
  const uniqueTeams = new Set(setup.players.map((p) => p.team)).size;
  const ffa = (setup.ffa === true || uniqueTeams > 2)
    && setup.players.length >= 2 && setup.players.length <= MAX_PLAYERS
    && uniqueTeams === setup.players.length
    && setup.players.every((p) => p.control === 'seat');
  const duel = !ffa && setup.players.length === 2 && t0 === 1 && t1 === 1;
  const teams = !ffa && setup.players.length === 4 && t0 === 2 && t1 === 2 && setup.players.every((p) => p.control === 'seat');
  // Muut kahden puolen asetelmat, esim. 1 vs. 2 tai 2 vs. 4: kartta tehdään kuten FFA:lle ja paikat jaetaan puolille.
  const sided = !ffa && !duel && !teams && t0 >= 1 && t1 >= 1 && t0 + t1 === setup.players.length
    && setup.players.length <= MAX_PLAYERS && setup.players.every((p) => p.control === 'seat');
  if (!duel && !teams && !ffa && !sided) throw new Error('Ottelussa pitää olla kaksi puolta (yhteensä 2–6 pelaajaa) tai FFA (2–6 pelaajaa).');
  if ((ffa || sided) && setup.players.length > 4 && mapSize < LARGE_SPAWN_MIN) {
    throw new Error('5–6 pelaajan ottelu vaatii vähintään suuren kartan.');
  }
  const count = ffa || sided ? setup.players.length : undefined;
  if (mapKind === 'archipelago') return createIslands(setup, mapSize, ffa, teams, count);
  const map = generateMap(setup.seed, teams, mapSize, setup.teamSpawn ?? 'sides', count);
  const rng = new Rng(`${setup.seed}/ottelu`);
  for (let i = 0; i < map.terrain.length; i++) if (map.terrain[i] === T.KEEP) map.terrain[i] = T.GRASS; // linnan paikalle nousee päärakennus
  const bases = basesOf(setup, map, ffa, teams, sided);
  const w = createWorld(map.terrain, setup.players.map((p, i) => ({ ...p, base: bases[i] })), map.mines, rng, map.whirlpools, ffa, climateOf(setup));
  const seats = w.players.filter((p) => p.control === 'seat'), scripts = w.players.filter((p) => p.control === 'script');
  startSeats(w);
  if (stage) stageOpening(w, stage);

  const sitesOf = (p: Player): { fake: BridgeSite; real: BridgeSite[] } => {
    const sites = map.sites.map((s) => seenFromBase(p.base, s));
    const fake = sites.filter((s) => !s.real).sort((a, b) => dist(p.base, a.near) - dist(p.base, b.near))[0]!;
    return { fake, real: sites.filter((s) => s.real).sort((a, b) => dist(a.near, fake.near) - dist(b.near, fake.near)) };
  };
  const forts = scripts.map((me) => {
    const { fake, real } = sitesOf(rivalsOf(w, me.team)[0]), guarded = real[rng.int(0, real.length - 1)];
    placeFort(w, me);
    me.king = placeFortKing(w, me);
    placeSquad(w, me, inFront(w, me, 3), scaled(me, BASE_GUARDS));
    placeSquad(w, me, guarded.far, scaled(me, BRIDGE_GUARDS));
    return { me, fake, guarded, free: real.find((s) => s !== guarded) ?? guarded };
  });
  const envoys = seats.map((p) => { const { fake, real } = sitesOf(p); return createEnvoy(w, p.id, fake, real[0], setup.forgedStart === true); });
  const s: Scenario = { world: w, scripts: forts.map((f) => ({ owner: f.me.id, patrols: placePatrols(w, f.me, f.fake, f.guarded, f.free), waves: createWaves() })), envoys };

  begin(w);
  return s;
}

/** Aloituspaikat pelaajajärjestyksessä: FFA:ssa listasta, 2 vs. 2 -ottelussa puolittain, muuten puolen mukaan. */
function basesOf(
  setup: MatchSetup, map: { playerBase: Vec; enemyBase: Vec; teamBases?: Vec[]; bases?: Vec[] }, ffa: boolean, teams: boolean, sided = false,
): Vec[] {
  if (sided) return sideBases(setup, map.bases!);
  const teamSlot = [0, 0];
  return setup.players.map((p, i) => {
    if (ffa) return (map.bases ?? [map.playerBase, map.enemyBase])[i]!;
    if (!teams) return p.team === 0 ? map.playerBase : map.enemyBase;
    const slot = teamSlot[p.team]++;
    return map.teamBases![p.team * 2 + slot];
  });
}

/**
 * Epätasaisten puolten aloituspaikat. 'sides': puolet saavat ryhmät, joissa omat ovat lähekkäin ja viholliset kaukana
 * (kaikki jaot käydään läpi, niitä on enintään 20). 'random': paikat arvotaan.
 */
function sideBases(setup: MatchSetup, bases: readonly Vec[]): Vec[] {
  const n = setup.players.length, want = setup.players.filter((p) => p.team === 0).length;
  let order: number[];
  if (setup.teamSpawn === 'random') {
    const rng = new Rng(`${setup.seed}/puolet`);
    order = bases.map((_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = rng.int(0, i); [order[i], order[j]] = [order[j]!, order[i]!]; }
  } else {
    let best = -Infinity, bestMask = 0;
    for (let mask = 0; mask < 1 << n; mask++) {
      let bits = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) bits++;
      if (bits !== want) continue;
      let inter = 0, interN = 0, intra = 0, intraN = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const d = dist(bases[i]!, bases[j]!), same = ((mask >> i) & 1) === ((mask >> j) & 1);
        if (same) { intra += d; intraN++; } else { inter += d; interN++; }
      }
      const score = inter / interN - (intraN ? intra / intraN : 0);
      if (score > best + 1e-9) { best = score; bestMask = mask; }
    }
    order = [...bases.keys()].sort((a, b) => ((bestMask >> b) & 1) - ((bestMask >> a) & 1) || a - b);
  }
  // order: ensin puolen 0 paikat, sitten puolen 1.
  const slot = [0, want];
  return setup.players.map((p) => bases[order[slot[p.team]!++]!]!);
}

const climateOf = (setup: MatchSetup): ClimateOptions => ({
  seasons: setup.seasons ?? true,
  dayNight: setup.dayNight ?? true,
  startSeason: setup.startSeason ?? 'summer',
  startNight: setup.startNight ?? false,
  climatePace: setup.climatePace ?? 'normal',
});

/** Paikalla istuvalla on vain kuningas, varat ja kartta aloituspaikan ympäristöstä. */
function startSeats(w: World): void {
  for (const p of w.players) {
    if (p.control !== 'seat') continue;
    p.gold = START.gold; p.wood = START.wood;
    const chart = emptyChart(w.mapSize);
    drawDisc(chart, w.ground[p.team], p.base.x, p.base.y, START_CHART_RADIUS, 0);
    p.king = addUnit(w, p.id, 'commander', p.base, chart.terrain.slice());
    p.belief = createBelief(p.id, chart, w.mapKind);
  }
}

/** Ilmasto, avausviesti, liittolaisten yhteys ja ensimmäinen näkymä. */
function begin(w: World): void {
  const seats = w.players.filter((p) => p.control === 'seat');
  initClimate(w);
  for (const { belief } of seats) {
    say(w, belief!, { k: 'openingScout' }, 'info');
    observeOwn(w, belief!);
  }
  linkAllies(w);
  for (const { belief } of seats) {
    seeWorld(w, belief!);
    updateRoutes(w, belief!);
  }
}

// ---- Saaristo ----

/**
 * Saariston ottelu: jokainen aloittaa omalta saareltaan. Harjoitusvihollista, partioita ja vartijoita ei ole.
 * Alussa palaava scout tutkii oman saaren rannat kahden lähimmän vapaan saaren suunnalta. Piirros on aina tosi.
 */
function createIslands(setup: MatchSetup, mapSize: number, ffa: boolean, teams: boolean, count: number | undefined): Scenario {
  // Epätasaiset puolet (esim. 4 vs. 2): kartan luonti sijoittaa liittolaiset vierekkäin, ja paikat jaetaan puolen mukaan järjestyksessä.
  const sided = !ffa && !teams && count !== undefined, grouped = sided && setup.teamSpawn !== 'random';
  const sizeOf = (team: number): number => setup.players.filter((p) => p.team === team).length;
  const map = generateArchipelago(setup.seed, teams, mapSize, setup.teamSpawn ?? 'sides', count, grouped ? [sizeOf(0), sizeOf(1)] : undefined);
  const rng = new Rng(`${setup.seed}/ottelu`);
  const slot = [0, sizeOf(0)];
  const bases = grouped ? setup.players.map((p) => map.bases[slot[p.team]++]) : basesOf(setup, map, ffa, teams, sided);
  const w = createWorld(
    map.terrain, setup.players.map((p, i) => ({ ...p, base: bases[i] })), map.mines, rng, [], ffa, climateOf(setup), undefined,
    { mapKind: 'archipelago', islands: map.islands },
  );
  startSeats(w);
  const envoys = w.players.map((p) => { const { first, second } = shoresOf(w, map.islands, p); return createEnvoy(w, p.id, first, second, false); });
  begin(w);
  return { world: w, scripts: [], envoys };
}

/**
 * Scoutin tutkimat paikat Saaristossa sillan paikkojen muodossa: near = oman saaren rantaruutu lähimpänä vapaata saarta (ei aloitussaarta),
 * far = sen saaren lähin ranta (scout näkee vastarannan salmen yli). Sillan ruutuja ei ole.
 */
function shoresOf(w: World, islands: readonly IslandSpec[], p: Player): { first: BridgeSite; second: BridgeSite } {
  const N = w.mapSize, { island } = w.regions, own = island[tileOf(p.base, N)];
  const centre = (t: number): Vec => ({ x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 });
  // Jokaiselle vapaalle saarelle sen lähin ruutu aloituspaikasta. Aloitussaaret ohitetaan, myös tyhjät: muuten kohteen valinta
  // kertoisi, mitkä niistä ovat käytössä.
  const near = islands.filter((s) => s.kind !== 'start').map((s) => {
    const id = island[tileOf(s.at, N)];
    let best = -1, bestD = Infinity;
    for (let t = 0; t < island.length; t++) {
      if (island[t] !== id) continue;
      const d = dist(centre(t), p.base);
      if (d < bestD) { best = t; bestD = d; }
    }
    return { far: centre(best), d: bestD };
  }).sort((a, b) => a.d - b.d);
  const site = (far: Vec, real: boolean): BridgeSite => {
    let best = tileOf(p.base, N), bestD = Infinity;
    for (let t = 0; t < island.length; t++) {
      if (island[t] !== own || w.ground[p.team][t] !== T.GRASS) continue;
      const d = dist(centre(t), far);
      if (d < bestD) { best = t; bestD = d; }
    }
    return { t: 0, tiles: [], near: centre(best), far, real };
  };
  const first = site(near[0].far, false);
  return { first, second: site((near[1] ?? near[0]).far, true) };
}

// ---- Harjoitusvihollisen linna ----

const foeBase = (w: World, me: Player): Vec => rivalsOf(w, me.team)[0].base;

/** Suunta linnasta vastapuolen aloituspaikkaan. */
function forward(w: World, me: Player): Vec {
  const a = me.base, b = foeBase(w, me), d = dist(a, b);
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}

function inFront(w: World, me: Player, steps: number): Vec {
  const c = me.king, f = forward(w, me);
  return { x: c.x + f.x * steps, y: c.y + f.y * steps };
}

/** Ryhmä factionin mukaisessa koossa. Lajien suhde säilyy. */
function scaled(me: Player, kinds: UnitKind[]): UnitKind[] {
  const n = Math.max(1, Math.round(kinds.length * STRENGTH[me.faction]));
  return Array.from({ length: n }, (_, i) => kinds[Math.floor((i * kinds.length) / n)]);
}

/**
 * Tukikohta linnan ympärillä. Paikat ovat suhteessa linnan keskiruutuun: +x ja +y osoittavat vastapuolta kohti.
 * Muuri suojaa vain sen puoleista kulmaa, joten sen voi myös kiertää.
 */
const FORT: [BuildingKind, number, number][] = [
  ['barracks', -5, 2], ['farm', -4, -5], ['farm', -1, -6], ['farm', 2, -5],
  ['cannonTower', 4, 4], ['archerTower', 7, -1], ['archerTower', -1, 7],
  ['gate', 8, 4], ['gate', 4, 8],
  ...[2, 3, 5, 6, 7, 8].flatMap((k): [BuildingKind, number, number][] => (k === 8 ? [['wall', 8, 8]] : [['wall', 8, k], ['wall', k, 8]])),
];

function placeFort(w: World, me: Player): void {
  const bx = Math.floor(me.base.x), by = Math.floor(me.base.y), foe = foeBase(w, me), mid = w.mapSize / 2;
  const sx = Math.abs(foe.x - bx) < 4 ? (bx < mid ? 1 : -1) : foe.x > bx ? 1 : -1;
  const sy = Math.abs(foe.y - by) < 4 ? (by < mid ? 1 : -1) : foe.y > by ? 1 : -1;
  const raise = (kind: BuildingKind, x: number, y: number): void => finishBuilding(w, addBuilding(w, me.id, kind, x, y));
  raise('main', bx - 1, by - 1);
  for (const [kind, dx, dy] of FORT) {
    const size = BUILDINGS[kind].size;
    // (dx, dy) on rakennuksen linnaa lähin kulma peilattuna oikeaan suuntaan.
    const corner = (b: number, s: number, d: number): number => (s > 0 ? b + d : b - d - size + 1);
    const at = freeSpot(w, w.ground[me.team], kind, { x: corner(bx, sx, dx), y: corner(by, sy, dy) });
    if (at) raise(kind, at.x, at.y);
  }
  w.news = [];
}

/** Toivottu paikka tai, jos kaivos tai metsä on tiellä, lähin vapaa. Muuri jätetään silloin pois. */
function freeSpot(w: World, ground: Uint8Array, kind: BuildingKind, at: Vec): Vec | null {
  if (canPlaceOn(ground, kind, at) === 'ok') return at;
  if (kind === 'wall' || kind === 'gate') return null;
  let best: Vec | null = null, bestD = 5;
  for (let y = at.y - 4; y <= at.y + 4; y++) for (let x = at.x - 4; x <= at.x + 4; x++) {
    const d = dist({ x, y }, at), size = BUILDINGS[kind].size;
    // Rakennusten väliin jää kulkutie.
    const roomy = canPlaceOn(ground, kind, { x, y }) === 'ok' && ringOf({ x, y, size }, 1, w.mapSize).every((t) => w.occupied[t] === 0 && ground[t] !== T.MINE);
    if (d < bestD && roomy) { best = { x, y }; bestD = d; }
  }
  return best;
}

/** Kuningas seisoo linnan edessä vastapuolen puolella eikä lähde siitä. */
function placeFortKing(w: World, me: Player): Unit {
  const { base } = me, f = forward(w, me);
  const spots = slotsAround(w.ground[me.team], base, 24).filter((s) => dist(s, base) < 3);
  const along = (s: Vec): number => (s.x - base.x) * f.x + (s.y - base.y) * f.y;
  const u = addUnit(w, me.id, 'commander', spots.reduce((a, b) => (along(b) > along(a) + 1e-9 ? b : a)));
  u.rooted = true;
  return u;
}

/** slotsAround toistaa paikkoja, jos alue on ahdas. Alkuasetelmaan kelpaa jokainen vain kerran. */
const distinctSlots = (terrain: Uint8Array, at: Vec, count: number): Vec[] =>
  slotsAround(terrain, at, count).filter((s, i, all) => all.findIndex((o) => o.x === s.x && o.y === s.y) === i);

/** Sijoittaa ryhmän pisteen ympärille, miekkamiehet eteen. */
function placeSquad(w: World, me: Player, at: Vec, kinds: UnitKind[]): Unit[] {
  const f = forward(w, me);
  const spots = distinctSlots(w.ground[me.team], at, kinds.length * 2 + 4)
    .filter((s) => !w.units.some((u) => dist(u, s) < 0.9))
    .slice(0, kinds.length)
    .sort((a, b) => (b.x - a.x) * f.x + (b.y - a.y) * f.y || a.x - b.x);
  return kinds.map((kind, i) => addUnit(w, me.id, kind, spots[i] ?? at));
}

/** Partiot eivät pysähdy vartioidulle sillalle, jotta voimat eivät kasaannu sinne. */
function placePatrols(w: World, me: Player, fake: BridgeSite, guarded: BridgeSite, free: BridgeSite): Patrol[] {
  const sec = TPS;
  // Kohta, joka on vastapuolella mutta kaukana sen aloituspaikasta.
  const outpost = (s: BridgeSite): Vec => {
    const base = foeBase(w, me), d = dist(s.near, base), step = Math.max(0, Math.min(7, d - SAFE_FROM_BASE)) / d;
    return { x: s.near.x + (base.x - s.near.x) * step, y: s.near.y + (base.y - s.near.y) * step };
  };
  const keep = me.base;
  const inland: Vec = { x: (guarded.far.x + keep.x) / 2, y: (guarded.far.y + keep.y) / 2 };
  const routes: { at: Vec; rest: number }[][] = [
    // Pysyy omalla puolella: väärän sillan ranta ja sisämaa.
    [{ at: fake.far, rest: 12 * sec }, { at: inland, rest: 10 * sec }],
    // Käy välillä vartioimattoman sillan yli.
    [{ at: inFront(w, me, 12), rest: 45 * sec }, { at: free.far, rest: 15 * sec }, { at: outpost(free), rest: 12 * sec }, { at: free.far, rest: 20 * sec }],
  ];
  return routes.map((stops) => ({ ids: placeSquad(w, me, stops[0].at, PATROL).map((u) => u.id), stops, i: 0, waitUntil: 0 }));
}
