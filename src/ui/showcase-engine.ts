// Alkuvalikon taustaklippien moottori: tekoälyjen väliset ottelut, haettavien tapahtumien tunnistus,
// klippijonot ja toisto. Pyörii Web Workerissa (showcase-worker.ts), joten haku ei vie aikaa valikon
// piirrolta. Jos workeria ei saada, sama moottori pyörii pääsäikeessä pienellä aikabudjetilla.
// Ei DOMia eikä piirtoa: piirrettävä näkymä ja kameran kohde lähetetään viesteinä (EngineOut).
import { createAi, type Ai, type Level } from '../ai/index';
import { isCaster } from '../sim/data';
import { createShowcase, type Stage } from '../sim/game';
import { ARCHIPELAGO_MIN_SIZE, MAP_SIZE, mapSizeOf, TPS, type Chart, type Faction, type Game, type GameView, type MapKind, type PlayerId, type Season, type ShowcaseMatch, type UnitKind, type Vec } from '../sim/types';
import { isSoldier, randomSeed } from './logic';

export type ShowcaseMode = 'full' | 'ink';
/** Klipin aihe: any = kamera valitsee kiinnostavimman, muut ovat taustalla haettuja tapahtumia.
 *  raid = hyökkäys vastustajan tukikohtaan (Manner), landing = maihinnousu vihollisen saarelle,
 *  naval = meritaistelu, capture = uuden päärakennuksen rakentaminen saarelle (Saaristo). */
export type ClipKind = 'any' | 'raid' | 'landing' | 'naval' | 'capture';

export interface ShowcaseInfo {
  seed: string;
  mode: ShowcaseMode;
  season: Season;
  mapKind: MapKind;
  clip: ClipKind;
}

const SHOWCASE_SEASONS: readonly Season[] = ['summer', 'autumn', 'winter', 'spring'];
const OPENING_SEASONS: readonly Season[] = ['summer', 'autumn'];

/** Kierrättää kaikki 4 vuodenaikaa sekoitetussa järjestyksessä toistamatta samaa peräkkäin. */
export function createSeasonBag(random: () => number = Math.random): () => Season {
  let bag: Season[] = [];
  let last: Season | null = null;
  return () => {
    if (bag.length === 0) {
      bag = [...SHOWCASE_SEASONS];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j]!, bag[i]!];
      }
      if (last !== null && bag[bag.length - 1] === last) {
        const swap = Math.floor(random() * (bag.length - 1));
        [bag[swap], bag[bag.length - 1]] = [bag[bag.length - 1]!, bag[swap]!];
      }
    }
    const picked = bag.pop()!;
    last = picked;
    return picked;
  };
}

const FOCUS_INTERVAL_MS = 1_200;
const HIT_MEMORY_MS = 1_600;
const PLAY_SPEED = 1.0;
/** Yhden pelin askeleen kesto toistossa millisekunteina. */
export const TICK_MS = 1000 / (TPS * PLAY_SPEED);
const MAX_CATCHUP_STEPS = 5;        // jos toisto jää jälkeen enemmän, kello siirretään eteenpäin

const INITIAL_WARM_MIN = 130 * TPS; // 2600 askelta (~2,1 min) — ensimmäinen kohtaus aukeaa nopeasti
const INITIAL_WARM_SPAN = 20 * TPS; // enintään ~3000 askelta
const NEXT_WARM_MIN = 130 * TPS;    // 2600 askelta (~2,1 min)
const NEXT_WARM_SPAN = 190 * TPS;   // 2600..6400 askelta (~2,1..5,3 min)

// Haettavat klipit: tapahtumaa etsitään vasta minimiajan jälkeen ja enintään kattoon asti (mittaukset: Mantereen
// hyökkäykset alkavat noin 6–8 min, Saariston valtaukset noin 7–9 min ja maihinnousut noin 11–13 min kohdalla).
const RAID_MIN = 4 * 60 * TPS;
const RAID_CAP = 14 * 60 * TPS;
const ISLES_MIN = 5 * 60 * TPS;
const ISLES_CAP = 16 * 60 * TPS;
const HUNT_SPAN = 60 * TPS;         // satunnainen lisäviive, ettei jokainen klippi ala samasta kohdasta
const CAPTURE_MIN_TICK = 60 * TPS;  // aloituksen keskeneräiset rakennukset eivät ole valtauksia
const CAPTURE_MAX_PROGRESS = 0.6;   // valtaus näytetään, kun rakennus on vielä kesken
const REUSE_GAP = 30 * TPS;         // näytetyn ottelun seuraava tapahtuma haetaan aikaisintaan näin myöhemmin
const REUSE_SPAN = 4 * 60 * TPS;    // ja enintään näin pitkältä
const REUSE_MAX = 2;                // sama ottelu antaa enintään 1 + REUSE_MAX klippiä
const RAID_DIST = 12;               // näin lähellä vastustajan rakennusta taisteleva joukko on hyökkääjä
const RAID_MIN_UNITS = 3;
const LANDING_MIN_UNITS = 2;

const FOCUS_MARGIN = 8;
const SKIRMISH_DIST = 14;
const MAX_SIM_RETRIES = 2;
const WARM_PIECE_MS = 4;            // lämmitys paloina, joiden välissä toisto saa askeleensa ajallaan

// ---- Puhdas kameran ja kohdepisteen valinta ----

interface FocusPoint { x: number; y: number; weight: number }

const isMoving = (u: { x: number; y: number; px: number; py: number }): boolean =>
  Math.hypot(u.x - u.px, u.y - u.py) > 0.002;

/** Rajaa kameran kohdepisteen siististi kartan sisäpuolelle. */
export function clampFocus(p: Vec, mapSize = MAP_SIZE): Vec {
  const clamp = (v: number): number => {
    const safe = Number.isFinite(v) ? v : mapSize / 2;
    return Math.max(FOCUS_MARGIN, Math.min(mapSize - FOCUS_MARGIN, safe));
  };
  return { x: clamp(p.x), y: clamp(p.y) };
}

/** Etsii painotetusti tiheimmän ryppään säteen sisältä, jottei kamera jää kahden eri alueen väliin tyhjän päälle. */
function bestCluster(points: readonly FocusPoint[], radius: number): Vec | null {
  if (!points.length) return null;
  const r2 = radius * radius;
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    let score = 0;
    for (let j = 0; j < points.length; j++) {
      const b = points[j]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (dx * dx + dy * dy <= r2) score += b.weight;
    }
    if (score > bestScore) { bestScore = score; bestIdx = i; }
  }
  const anchor = points[bestIdx]!;
  let sx = 0, sy = 0, sw = 0;
  for (const b of points) {
    const dx = b.x - anchor.x, dy = b.y - anchor.y;
    if (dx * dx + dy * dy <= r2) {
      sx += b.x * b.weight;
      sy += b.y * b.weight;
      sw += b.weight;
    }
  }
  return sw > 0 ? { x: sx / sw, y: sy / sw } : { x: anchor.x, y: anchor.y };
}

/** Valitsee kartan kiinnostavimman kohdepisteen: 1) taistelu, 2) liikkuva armeija/partio, 3) elävä tukikohta. */
export function pickFocus(view: GameView, mode: ShowcaseMode): Vec {
  const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
  // 1a. Tuoreet iskut ja laukaukset
  if (view.hits.length > 0) {
    const hitPts: FocusPoint[] = view.hits.map((h) => ({
      x: (h.from.x + h.to.x) / 2,
      y: (h.from.y + h.to.y) / 2,
      weight: h.splash > 0 ? 2 : 1,
    }));
    const hitFocus = bestCluster(hitPts, SKIRMISH_DIST);
    if (hitFocus) return clampFocus(hitFocus, mapSize);
  }

  const liveOwn = mode === 'ink' ? view.own.filter((u) => u.live) : view.own;
  const enemies = view.enemies;

  // 1b. Lähellä toisiaan olevat omat ja vihollisen joukot (kahakka)
  if (liveOwn.length > 0 && enemies.length > 0) {
    const d2Max = SKIRMISH_DIST * SKIRMISH_DIST;
    const engagedOwn = new Set<number>();
    const engagedEnemies = new Set<number>();
    for (let i = 0; i < liveOwn.length; i++) {
      const o = liveOwn[i]!;
      for (let j = 0; j < enemies.length; j++) {
        const e = enemies[j]!;
        const dx = o.x - e.x, dy = o.y - e.y;
        if (dx * dx + dy * dy <= d2Max) {
          engagedOwn.add(i);
          engagedEnemies.add(j);
        }
      }
    }
    if (engagedOwn.size > 0) {
      const skirmishPts: FocusPoint[] = [];
      for (const i of engagedOwn) {
        const o = liveOwn[i]!;
        skirmishPts.push({ x: o.x, y: o.y, weight: o.state === 'fighting' ? 2 : 1 });
      }
      for (const j of engagedEnemies) {
        const e = enemies[j]!;
        skirmishPts.push({ x: e.x, y: e.y, weight: e.state === 'fighting' ? 2 : 1 });
      }
      const clash = bestCluster(skirmishPts, SKIRMISH_DIST);
      if (clash) return clampFocus(clash, mapSize);
    }
  }

  // 1c. Taistelevat yksiköt (esim. rakennusta vastaan tai lyöntien välissä)
  const fighters: FocusPoint[] = [];
  for (const o of liveOwn) if (o.state === 'fighting') fighters.push({ x: o.x, y: o.y, weight: 2 });
  if (mode === 'full') {
    for (const e of enemies) if (e.state === 'fighting') fighters.push({ x: e.x, y: e.y, weight: 2 });
  }
  if (fighters.length > 0) {
    const fightFocus = bestCluster(fighters, 12);
    if (fightFocus) return clampFocus(fightFocus, mapSize);
  }

  // 2. Liikkuva armeija tai partio (ink-tilassa vain reaaliajassa valaistut omat joukot)
  const armyPts: FocusPoint[] = [];
  let hasMovingMilitary = false;
  let soldierCount = 0;
  const considerUnit = (u: { kind: GameView['own'][number]['kind']; x: number; y: number; px: number; py: number }): void => {
    if (u.kind === 'worker' || u.kind === 'messenger') return;
    const moving = isMoving(u);
    const combat = isSoldier(u.kind) || isCaster(u.kind);
    if (combat) soldierCount++;
    if (moving) hasMovingMilitary = true;
    if (combat) {
      armyPts.push({ x: u.x, y: u.y, weight: moving ? 5 : 2 });
    } else if (u.kind === 'commander' || u.kind === 'minicommander') {
      if (moving) armyPts.push({ x: u.x, y: u.y, weight: 3.5 });
    } else if (moving) {
      // scout, spy, decoy liikkeessä
      armyPts.push({ x: u.x, y: u.y, weight: 2.5 });
    }
  };
  for (const o of liveOwn) considerUnit(o);
  if (mode === 'full') for (const e of enemies) considerUnit(e);

  if (armyPts.length > 0 && (hasMovingMilitary || soldierCount >= 2)) {
    const armyFocus = bestCluster(armyPts, 10);
    if (armyFocus) return clampFocus(armyFocus, mapSize);
  }

  // 3. Elävä tukikohta: rakennukset, työläiset ja päärakennus
  const basePts: FocusPoint[] = [];
  for (const b of view.buildings) {
    const main = b.kind === 'main' || b.kind === 'fortress' || b.kind === 'castle';
    basePts.push({ x: b.x + b.size / 2, y: b.y + b.size / 2, weight: main ? 3 : 1.5 });
  }
  for (const o of liveOwn) {
    if (o.kind === 'worker') basePts.push({ x: o.x, y: o.y, weight: isMoving(o) ? 1.5 : 1 });
  }
  if (mode === 'full' && basePts.length === 0) {
    for (const b of view.enemyBuildings) {
      basePts.push({ x: b.x + b.size / 2, y: b.y + b.size / 2, weight: 1.5 });
    }
    for (const e of enemies) basePts.push({ x: e.x, y: e.y, weight: 1 });
  }
  if (basePts.length > 0) {
    const baseFocus = bestCluster(basePts, 18);
    if (baseFocus) return clampFocus(baseFocus, mapSize);
  }

  return clampFocus(view.base, mapSize);
}

// ---- Haettavien klippien tunnistus ----

const SHIPS: ReadonlySet<UnitKind> = new Set<UnitKind>(['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine', 'minelayer', 'scoutShip']);
const NOT_RAIDERS: ReadonlySet<UnitKind> = new Set<UnitKind>([...SHIPS, 'fighter', 'bomber', 'airTransport', 'scoutPlane', 'worker', 'messenger']);

/** Tunnistettu tapahtuma. own = tapahtuma näkyy parhaiten näkymän omalle pelaajalle (puolustaja, laivaston tai rakennuksen omistaja). */
export interface ClipEvent {
  kind: Exclude<ClipKind, 'any'>;
  at: Vec;
  own: boolean;
}

interface Fighter { kind: UnitKind; x: number; y: number; state: string }
interface Footprint { x: number; y: number; size: number }

/** Maajoukot, jotka taistelevat vastustajan rakennusten lähellä. */
function raiders(units: readonly Fighter[], targets: readonly Footprint[]): FocusPoint[] {
  const pts: FocusPoint[] = [];
  const r2 = RAID_DIST * RAID_DIST;
  for (const u of units) {
    if (u.state !== 'fighting' || NOT_RAIDERS.has(u.kind)) continue;
    for (const b of targets) {
      const dx = u.x - (b.x + b.size / 2), dy = u.y - (b.y + b.size / 2);
      if (dx * dx + dy * dy <= r2) {
        pts.push({ x: u.x, y: u.y, weight: 1 });
        break;
      }
    }
  }
  return pts;
}

/** Etsii kaikkinäkevästä näkymästä halutun tapahtuman: meritaistelun, hyökkäyksen tukikohtaan tai saaren valtauksen. */
export function findClip(view: GameView, wanted: readonly ClipKind[]): ClipEvent | null {
  const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
  const sea = view.mapKind === 'archipelago';

  if (sea && wanted.includes('naval')) {
    const mine = view.own.filter((u) => SHIPS.has(u.kind));
    const theirs = view.enemies.filter((u) => SHIPS.has(u.kind));
    const d2Max = SKIRMISH_DIST * SKIRMISH_DIST;
    const pts = new Map<object, FocusPoint>();
    for (const a of mine) {
      for (const b of theirs) {
        const dx = a.x - b.x, dy = a.y - b.y;
        if (dx * dx + dy * dy > d2Max || (a.state !== 'fighting' && b.state !== 'fighting')) continue;
        pts.set(a, { x: a.x, y: a.y, weight: 1 });
        pts.set(b, { x: b.x, y: b.y, weight: 1 });
      }
    }
    const at = pts.size >= 2 ? bestCluster([...pts.values()], SKIRMISH_DIST) : null;
    if (at) return { kind: 'naval', at: clampFocus(at, mapSize), own: true };
  }

  const raidKind = sea ? 'landing' : 'raid';
  if (wanted.includes(raidKind)) {
    const intoOurs = raiders(view.enemies, view.buildings);
    const intoTheirs = raiders(view.own, view.enemyBuildings);
    const own = intoOurs.length >= intoTheirs.length;
    const pts = own ? intoOurs : intoTheirs;
    const at = pts.length >= (sea ? LANDING_MIN_UNITS : RAID_MIN_UNITS) ? bestCluster(pts, SKIRMISH_DIST) : null;
    if (at) return { kind: raidKind, at: clampFocus(at, mapSize), own };
  }

  if (sea && wanted.includes('capture') && view.tick >= CAPTURE_MIN_TICK) {
    const fresh = (b: Footprint & { kind: string; progress: number }): boolean => b.kind === 'main' && b.progress < CAPTURE_MAX_PROGRESS;
    const ours = view.buildings.find(fresh);
    const theirs = ours ? undefined : view.enemyBuildings.find(fresh);
    const b = ours ?? theirs;
    if (b) return { kind: 'capture', at: clampFocus({ x: b.x + b.size / 2, y: b.y + b.size / 2 }, mapSize), own: !!ours };
  }
  return null;
}


// ---- Simuloidun kohtauksen elinkaari ----

/** Klippijono: quick = Mantereen pikaklippi, raid = hyökkäys vastustajan tukikohtaan, isles = Saariston tapahtuma. */
export type Lane = 'quick' | 'raid' | 'isles';
export const LANES: readonly Lane[] = ['isles', 'raid', 'quick'];
/** Noin puolet klipeistä on Saaristosta. Mantereen klipit jakautuvat pikaklippeihin ja hyökkäyksiin. */
const LANE_WEIGHTS: Readonly<Record<Lane, number>> = { isles: 0.5, raid: 0.25, quick: 0.25 };

/** Arpoo halutun jonon painojen mukaan (r väliltä [0, 1)). */
export function drawLane(r: number): Lane {
  let acc = 0;
  for (const lane of LANES) {
    acc += LANE_WEIGHTS[lane];
    if (r < acc) return lane;
  }
  return 'quick';
}

interface SceneSim {
  seed: string;
  lane: Lane;
  initial: boolean;            // valikon ensimmäinen klippi: lyhyt lämmitys
  mapKind: MapKind;
  mode: ShowcaseMode;
  season: Season;
  perspective: PlayerId;
  match: ShowcaseMatch;
  seat0: Game;
  seat1: Game;
  ai0: Ai;
  ai1: Ai;
  targetTicks: number;
  capTicks: number;
  wanted: readonly ClipKind[]; // tyhjä = pikaklippi, joka on valmis targetTicksin kohdalla
  clip: ClipKind;
  anchor: Vec | null;          // löydetyn tapahtuman paikka
  ready: boolean;
  retries: number;
  reuses: number;
  cachedView: { tick: number; perspective: PlayerId; view: GameView } | null;
}

/** Saaren valtaus tai taistelu (maihinnousu tai meritaistelu sen mukaan, kumpi tulee ensin). */
const islesWanted = (): readonly ClipKind[] => (Math.random() < 0.4 ? ['capture'] : ['landing', 'naval']);

/** Näytetty haettu klippi jatkaa samaa ottelua seuraavaan tapahtumaan: myöhemmät hyökkäykset tulevat
 *  1–3 minuutin välein, joten ne löytyvät paljon nopeammin kuin uudesta ottelusta. null = ottelu on käytetty. */
const reusable = (sim: SceneSim): boolean =>
  sim.wanted.length > 0 && sim.clip !== 'any' && !sim.match.over && sim.reuses < REUSE_MAX;

function reuseSim(sim: SceneSim): SceneSim | null {
  if (!reusable(sim)) return null;
  const tick = sim.match.tick;
  return {
    ...sim,
    wanted: sim.lane === 'isles' ? islesWanted() : sim.wanted,
    targetTicks: tick + REUSE_GAP,
    capTicks: tick + REUSE_SPAN,
    clip: 'any',
    anchor: null,
    ready: false,
    reuses: sim.reuses + 1,
    cachedView: null,
  };
}

/** Sivun ensimmäinen klippi: lavastettu ottelu on valmis heti ilman lämmitystä. Vuodenaika on kesä tai syksy ja aika
 *  päivä, koska kevyt maan varjostin ei piirrä lunta, jäätä, mutaa eikä yötä. */
function createOpeningSim(): SceneSim {
  const season = OPENING_SEASONS[Math.floor(Math.random() * OPENING_SEASONS.length)]!;
  const sim = createSceneSim('quick', true, season, 0, Math.random() < 0.5 ? 'battle' : 'base');
  sim.ready = true;
  return sim;
}

function createSceneSim(lane: Lane, initial: boolean, season: Season, retries = 0, stage?: Stage): SceneSim {
  const seed = randomSeed();
  const swap = Math.random() < 0.5;
  const f0: Faction = swap ? 'noble' : 'brute';
  const f1: Faction = swap ? 'brute' : 'noble';
  const perspective: PlayerId = Math.random() < 0.5 ? 0 : 1;
  const level0: Level = Math.random() < 0.5 ? 'normal' : 'hard';
  const level1: Level = Math.random() < 0.5 ? 'normal' : 'hard';
  const startNight = !stage && Math.random() < 0.4;
  const mapKind: MapKind = lane === 'isles' ? 'archipelago' : 'classic';
  const match = createShowcase({
    seed,
    forgedStart: false,
    seasons: true,
    dayNight: true,
    startSeason: season,
    startNight,
    ...(mapKind === 'archipelago' ? { mapKind, mapSize: ARCHIPELAGO_MIN_SIZE } : {}),
    players: [
      { faction: f0, team: 0, control: 'seat' },
      { faction: f1, team: 1, control: 'seat' },
    ],
  }, stage);
  const seat0 = match.seat(0);
  const seat1 = match.seat(1);
  const ai0 = createAi({ seed: `${seed}/0`, level: level0 });
  const ai1 = createAi({ seed: `${seed}/1`, level: level1 });
  let targetTicks: number, capTicks: number, wanted: readonly ClipKind[];
  if (lane === 'quick') {
    const minTicks = initial ? INITIAL_WARM_MIN : NEXT_WARM_MIN;
    const span = initial ? INITIAL_WARM_SPAN : NEXT_WARM_SPAN;
    targetTicks = capTicks = minTicks + Math.floor(Math.random() * span);
    wanted = [];
  } else if (lane === 'raid') {
    targetTicks = RAID_MIN + Math.floor(Math.random() * HUNT_SPAN);
    capTicks = RAID_CAP;
    wanted = ['raid'];
  } else {
    targetTicks = ISLES_MIN + Math.floor(Math.random() * HUNT_SPAN);
    capTicks = ISLES_CAP;
    // Saaren valtaus tai taistelu (maihinnousu tai meritaistelu sen mukaan, kumpi tulee ensin).
    wanted = islesWanted();
  }
  return {
    seed, lane, initial, mapKind, mode: 'full', season, perspective, match, seat0, seat1, ai0, ai1,
    targetTicks, capTicks, wanted, clip: 'any', anchor: null, ready: false, retries, reuses: 0, cachedView: null,
  };
}

function stepSim(sim: SceneSim): void {
  if (sim.match.over) return;
  sim.ai0.step(sim.seat0);
  sim.ai1.step(sim.seat1);
  sim.match.step();
}

function viewFor(sim: SceneSim): GameView {
  const tick = sim.match.tick;
  if (sim.cachedView && sim.cachedView.tick === tick && sim.cachedView.perspective === sim.perspective) {
    return sim.cachedView.view;
  }
  const view = sim.mode === 'full'
    ? sim.match.omniscientView(sim.perspective)
    : { ...sim.match.seat(sim.perspective).view(), routes: [], pending: [] };
  sim.cachedView = { tick, perspective: sim.perspective, view };
  return view;
}

function isLivelyEnough(sim: SceneSim): boolean {
  const v = sim.match.omniscientView(sim.perspective);
  return v.own.length + v.enemies.length >= 4 || v.buildings.length + v.enemyBuildings.length >= 2;
}

/** Valitsee ink-tilassa sen puolen, jolla on enemmän eläviä valaistuja yksiköitä. */
function finalizePerspective(sim: SceneSim): void {
  if (sim.mode !== 'ink') return;
  const curLive = sim.match.seat(sim.perspective).view().own.filter((u) => u.live).length;
  if (curLive >= 3) return;
  const alt: PlayerId = sim.perspective === 0 ? 1 : 0;
  const altLive = sim.match.seat(alt).view().own.filter((u) => u.live).length;
  if (altLive > curLive) sim.perspective = alt;
}

/** Hakee tapahtumaa kerran pelisekunnissa. Löytyessä kohtaus alkaa siitä, ja näkökulma on tapahtuman puolella. */
function detect(sim: SceneSim): boolean {
  if (sim.match.tick % TPS !== 0) return false;
  const ev = findClip(sim.match.omniscientView(sim.perspective), sim.wanted);
  if (!ev) return false;
  sim.clip = ev.kind;
  sim.anchor = ev.at;
  if (!ev.own) sim.perspective = sim.perspective === 0 ? 1 : 0;
  return true;
}

function warmScene(sim: SceneSim, budgetMs: number): SceneSim {
  const initial = sim.initial;
  if (sim.ready) return sim;
  const deadline = performance.now() + budgetMs;
  const hunting = sim.wanted.length > 0;
  while (!sim.ready) {
    // Jatkettu ottelu päättyi tai seuraavaa tapahtumaa ei tullut: tilalle uusi ottelu.
    if (sim.reuses > 0 && (sim.match.over || sim.match.tick >= sim.capTicks)) return createSceneSim(sim.lane, initial, sim.season);
    if (sim.match.over) {
      // Haettu tapahtuma jäi näkemättä tai ottelu päättyi liian tyhjänä: arvotaan uusi siemen seuraavalla ruudulla.
      if (sim.retries < MAX_SIM_RETRIES && (hunting || !isLivelyEnough(sim))) {
        return createSceneSim(sim.lane, initial, sim.season, sim.retries + 1);
      }
      sim.ready = true;
      break;
    }
    if (sim.match.tick >= sim.targetTicks && (!hunting || detect(sim) || sim.match.tick >= sim.capTicks)) {
      sim.ready = true; // katossa haku päättyy, ja klippi näytetään tavallisena (clip = 'any')
      break;
    }
    stepSim(sim);
    if (performance.now() >= deadline) break;
  }
  return sim;
}

// ---- Näkymän siirto säikeiden välillä ----

/** Näkymä viestinä: isot maastotaulukot jätetään pois, kun niiden versio ei ole muuttunut (vastaanottaja muistaa ne). */
export type PackedView = Omit<GameView, 'chart' | 'liveTerrain' | 'mudMask'> & {
  chart?: Chart;
  liveTerrain?: Uint8Array;
  mudMask?: Uint8Array;
  mudCached?: true;
};

export class ViewPacker {
  private chart = -1;
  private live = -1;
  private mud: number | null = null;

  reset(): void {
    this.chart = this.live = -1;
    this.mud = null;
  }

  pack(v: GameView): PackedView {
    const { chart, liveTerrain, mudMask, ...rest } = v;
    const out: PackedView = rest;
    if (v.chartVersion !== this.chart) {
      out.chart = chart;
      this.chart = v.chartVersion;
    }
    if (v.liveTerrainVersion !== this.live) {
      out.liveTerrain = liveTerrain;
      this.live = v.liveTerrainVersion;
    }
    if (mudMask && v.mudVersion !== undefined && v.mudVersion === this.mud) {
      out.mudCached = true;
    } else {
      if (mudMask) out.mudMask = mudMask;
      this.mud = mudMask && v.mudVersion !== undefined ? v.mudVersion : null;
    }
    return out;
  }
}

export class ViewUnpacker {
  private chart: Chart | null = null;
  private live: Uint8Array | null = null;
  private mud: Uint8Array | undefined;

  unpack(p: PackedView): GameView | null {
    const { chart, liveTerrain, mudMask, mudCached, ...rest } = p;
    if (chart) this.chart = chart;
    if (liveTerrain) this.live = liveTerrain;
    if (!mudCached) this.mud = mudMask;
    if (!this.chart || !this.live) return null;
    return { ...rest, chart: this.chart, liveTerrain: this.live, ...(this.mud ? { mudMask: this.mud } : {}) };
  }
}

// ---- Moottori ----

export type EngineIn =
  // Moottorin jonot; quick-jonon ensimmäinen klippi on nopea. opening = sivun ensimmäinen klippi, joka lavastetaan
  // quick-jonoon. Jonoja voi lisätä uudella init-viestillä.
  | { t: 'init'; lanes: Lane[]; opening?: boolean }
  | { t: 'play'; lane: Lane; mode: ShowcaseMode }
  | { t: 'stop' }                             // nykyinen klippi päättyi: haettu ottelu jatkuu seuraavaan tapahtumaan
  | { t: 'pause' }                            // välilehti piilossa: ei laskentaa
  | { t: 'resume' };

export type EngineOut =
  | { t: 'ready'; lane: Lane }
  | { t: 'missing'; lane: Lane }
  | { t: 'scene'; lane: Lane; info: ShowcaseInfo; view: PackedView; focus: Vec }
  | { t: 'frame'; view: PackedView; focus: Vec; over: boolean };

export interface EngineHost {
  post(msg: EngineOut): void;
  /** Ajaa fn:n delayMs:n päästä. 0 = heti kun viestit on käsitelty. */
  schedule(fn: () => void, delayMs: number): void;
  /** Yhden kierroksen laskenta-aika millisekunteina. */
  sliceMs: number;
}

const LANE_PRIORITY: readonly Lane[] = ['quick', 'isles', 'raid'];

export class ShowcaseEngine {
  private lanes: Lane[] = [];
  private pool: Partial<Record<Lane, SceneSim>> = {};
  private opening = false;
  private quickInitial = true;
  private nextSeason = createSeasonBag();
  private paused = false;
  private token = 0;

  private playing: SceneSim | null = null;
  private clockStart = 0;
  private stepsDone = 0;
  private overSent = false;
  private packer = new ViewPacker();
  private focus: Vec = { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
  private focusTimerMs = 0;
  private recentHit: { at: Vec; leftMs: number } | null = null;

  constructor(private host: EngineHost) {}

  handle(msg: EngineIn): void {
    switch (msg.t) {
      case 'init':
        this.lanes = LANE_PRIORITY.filter((l) => msg.lanes.includes(l));
        if (msg.opening) this.opening = true;
        this.kick();
        break;
      case 'play':
        this.play(msg.lane, msg.mode);
        break;
      case 'stop':
        this.stopPlaying();
        this.kick();
        break;
      case 'pause':
        this.paused = true;
        this.token++;
        break;
      case 'resume':
        if (!this.paused) break;
        this.paused = false;
        this.clockStart = performance.now() - this.stepsDone * TICK_MS;
        this.kick();
        break;
    }
  }

  /** Ajastaa seuraavan kierroksen. Uusi ajastus kumoaa aiemman. */
  private kick(delayMs = 0): void {
    if (this.paused) return;
    const my = ++this.token;
    this.host.schedule(() => {
      if (my === this.token && !this.paused) this.loop();
    }, delayMs);
  }

  private loop(): void {
    const deadline = performance.now() + this.host.sliceMs;
    this.servePlay();
    let warming = false;
    for (;;) {
      const left = deadline - performance.now();
      if (left <= 0) break;
      const lane = this.laneToWarm();
      if (!lane) break;
      warming = true;
      const sim = this.pool[lane];
      if (!sim && this.opening && lane === 'quick') {
        this.opening = false;
        this.pool[lane] = createOpeningSim();
        this.host.post({ t: 'ready', lane });
      } else if (!sim) {
        this.pool[lane] = createSceneSim(lane, lane === 'quick' && this.quickInitial, this.nextSeason());
        if (lane === 'quick') this.quickInitial = false;
      } else {
        const warmed = warmScene(sim, Math.min(left, WARM_PIECE_MS));
        this.pool[lane] = warmed;
        if (warmed.ready) this.host.post({ t: 'ready', lane });
      }
      this.servePlay();
    }
    if (warming) this.kick(0);
    else if (this.playing) this.kick(Math.max(1, this.clockStart + (this.stepsDone + 1) * TICK_MS - performance.now()));
  }

  /** Lämmitettävä jono: pikaklippi ensin. Ruudulla oleva haettu ottelu varaa jononsa, koska se jatkuu klipin jälkeen. */
  private laneToWarm(): Lane | null {
    for (const lane of this.lanes) {
      const sim = this.pool[lane];
      if (sim?.ready) continue;
      if (!sim && this.playing?.lane === lane && reusable(this.playing)) continue;
      return lane;
    }
    return null;
  }

  private play(lane: Lane, mode: ShowcaseMode): void {
    const sim = this.pool[lane];
    if (!sim?.ready) {
      this.host.post({ t: 'missing', lane });
      return;
    }
    this.stopPlaying();
    delete this.pool[lane];
    sim.mode = mode;
    sim.cachedView = null;
    if (sim.clip === 'any') finalizePerspective(sim);
    this.playing = sim;
    this.clockStart = performance.now();
    this.stepsDone = 0;
    this.overSent = false;
    this.focusTimerMs = 0;
    this.recentHit = null;
    this.packer.reset();
    const view = viewFor(sim);
    this.focus = sim.anchor ?? pickFocus(view, mode);
    this.host.post({
      t: 'scene',
      lane,
      info: { seed: sim.seed, mode, season: view.climate?.season ?? sim.season, mapKind: sim.mapKind, clip: sim.clip },
      view: this.packer.pack(view),
      focus: this.focus,
    });
    this.kick();
  }

  private stopPlaying(): void {
    const done = this.playing;
    if (!done) return;
    this.playing = null;
    const again = this.pool[done.lane] ? null : reuseSim(done);
    if (again) this.pool[done.lane] = again;
  }

  /** Etenee toistettavaa ottelua todellisessa ajassa ja lähettää näkymän sekä kameran kohteen. */
  private servePlay(): void {
    const sim = this.playing;
    if (!sim) return;
    if (sim.match.over) {
      if (!this.overSent) {
        this.overSent = true;
        this.host.post({ t: 'frame', view: this.packer.pack(viewFor(sim)), focus: this.focus, over: true });
      }
      return;
    }
    const now = performance.now();
    let n = Math.floor((now - this.clockStart) / TICK_MS) - this.stepsDone;
    if (n <= 0) return;
    if (n > MAX_CATCHUP_STEPS) {
      this.stepsDone += n - MAX_CATCHUP_STEPS;
      n = MAX_CATCHUP_STEPS;
    }
    const hits: GameView['hits'] = [];
    const hitPts: FocusPoint[] = [];
    for (let i = 0; i < n && !sim.match.over; i++) {
      stepSim(sim);
      this.stepsDone++;
      for (const h of viewFor(sim).hits) {
        hits.push(h);
        hitPts.push({ x: (h.from.x + h.to.x) / 2, y: (h.from.y + h.to.y) / 2, weight: h.splash > 0 ? 2 : 1 });
      }
    }
    const view = viewFor(sim);
    const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
    const elapsedMs = n * TICK_MS;
    const hitCluster = bestCluster(hitPts, SKIRMISH_DIST);
    if (hitCluster) {
      this.recentHit = { at: clampFocus(hitCluster, mapSize), leftMs: HIT_MEMORY_MS };
    } else if (this.recentHit) {
      this.recentHit.leftMs -= elapsedMs;
      if (this.recentHit.leftMs <= 0) this.recentHit = null;
    }
    this.focusTimerMs += elapsedMs;
    if (this.focusTimerMs >= FOCUS_INTERVAL_MS) {
      this.focusTimerMs = 0;
      this.focus = this.eventFocus(sim, view) ?? (this.recentHit ? this.recentHit.at : pickFocus(view, sim.mode));
    }
    const over = sim.match.over;
    if (over) this.overSent = true;
    this.host.post({ t: 'frame', view: this.packer.pack({ ...view, hits }), focus: this.focus, over });
  }

  /** Haetun klipin kamera pysyy tapahtumassa niin kauan kuin se jatkuu. */
  private eventFocus(sim: SceneSim, view: GameView): Vec | null {
    if (sim.clip === 'any') return null;
    const seen = sim.mode === 'full' ? view : sim.match.omniscientView(sim.perspective);
    return findClip(seen, sim.wanted)?.at ?? null;
  }
}
