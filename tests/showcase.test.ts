import { NO_UPGRADES } from '../src/sim/data';
import { describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { createShowcase } from '../src/sim/game';
import {
  ARCHIPELAGO_MIN_SIZE, MAP_SIZE, T, TPS,
  type BuildingKind, type BuildingView, type EnemyBuildingView, type EnemyView, type GameView, type HitView, type OwnView, type UnitKind,
} from '../src/sim/types';
import { clampFocus, createCameraState, drawLane, findClip, pickFocus, stepCamera, type ClipKind } from '../src/ui/showcase';

let nextId = 0;

const makeOwn = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++nextId, kind, x: 48, y: 48, px: 48, py: 48, hp: 50, maxHp: 100,
  state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], burrowed: false, mana: null,
  hidden: null, looks: null, thrall: null, live: true, seenAt: 0, missing: false, awaiting: false,
  ...o,
});

const makeEnemy = (kind: UnitKind, o: Partial<EnemyView> = {}): EnemyView => ({
  id: ++nextId, kind, x: 48, y: 48, px: 48, py: 48, hp: 50, maxHp: 100, state: 'idle',
  ...o,
});

const makeBuilding = (kind: BuildingKind, o: Partial<BuildingView> = {}): BuildingView => ({
  id: ++nextId, kind, x: 20, y: 20, size: kind === 'main' || kind === 'fortress' || kind === 'castle' ? 3 : 2,
  hp: 300, maxHp: 300, progress: 1, builders: 0, queue: [],
  ...o,
});

const makeEnemyBuilding = (kind: BuildingKind, o: Partial<EnemyBuildingView> = {}): EnemyBuildingView => ({
  id: ++nextId, kind, x: 70, y: 70, size: kind === 'main' || kind === 'fortress' || kind === 'castle' ? 3 : 2,
  hp: 300, maxHp: 300, progress: 1,
  ...o,
});

const makeHit = (x: number, y: number, o: Partial<HitView> = {}): HitView => ({
  kind: 'melee', from: { x: x - 0.5, y }, to: { x: x + 0.5, y }, splash: 0,
  ...o,
});

const EMPTY_TERRAIN = new Uint8Array(MAP_SIZE * MAP_SIZE);
const EMPTY_SEEN = new Int32Array(MAP_SIZE * MAP_SIZE);

const makeView = (o: Partial<GameView> = {}): GameView => ({
  tick: 100, result: null, base: { x: 20, y: 20 }, faction: 'brute', enemyFaction: 'noble',
  resources: { gold: 400, wood: 200, foodUsed: 0, foodCap: 10 },
  upgrades: { ...NO_UPGRADES },
  buildings: [], mines: [], commander: { x: 20, y: 20 }, commandAreas: [],
  chart: { terrain: EMPTY_TERRAIN, seenAt: EMPTY_SEEN, marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() },
  chartVersion: 1, lights: [], liveTerrain: EMPTY_TERRAIN, liveTerrainVersion: 1,
  own: [], ally: null, allyUnits: [], allyBuildings: [], spectating: false,
  enemies: [], enemyBuildings: [], trails: [], pending: [], routes: [], log: [], hits: [],
  ...o,
});

const makeShowcaseMatch = (seed = 'show01') => {
  const match = createShowcase({
    seed,
    forgedStart: false,
    players: [
      { faction: 'brute', team: 0, control: 'seat' },
      { faction: 'noble', team: 1, control: 'seat' },
    ],
  });
  const seat0 = match.seat(0);
  const seat1 = match.seat(1);
  const ai0 = createAi({ seed: `${seed}/0`, level: 'normal' });
  const ai1 = createAi({ seed: `${seed}/1`, level: 'normal' });
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      if (match.over) break;
      ai0.step(seat0);
      ai1.step(seat1);
      match.step();
    }
  };
  return { match, seat0, seat1, step };
};

describe('createShowcase ja omniscientView', () => {
  it('näyttää koko maaston ilman UNKNOWN-ruutuja, molempien puolten joukot ja rakennukset sekä tyhjät HUD-kerrokset', () => {
    const { match, step } = makeShowcaseMatch('full01');
    // Edetään kunnes kumpikin tekoäly on aloittanut tukikohdan rakentamisen.
    for (let i = 0; i < 600; i++) {
      const v = match.omniscientView(0);
      if (v.buildings.length > 0 && v.enemyBuildings.length > 0) break;
      step(1);
    }

    const view = match.omniscientView(0);
    expect(view.liveTerrain.length).toBe(MAP_SIZE * MAP_SIZE);
    expect(view.liveTerrain.includes(T.UNKNOWN)).toBe(false);
    expect(view.chart.terrain.includes(T.UNKNOWN)).toBe(false);

    expect(view.own.length).toBeGreaterThan(0);
    expect(view.enemies.length).toBeGreaterThan(0);
    expect(view.buildings.length).toBeGreaterThan(0);
    expect(view.enemyBuildings.length).toBeGreaterThan(0);
    expect(view.own.every((u) => u.live && !u.missing)).toBe(true);

    expect(view.commandAreas).toEqual([]);
    expect(view.routes).toEqual([]);
    expect(view.pending).toEqual([]);
    expect(view.lights).toEqual([]);
  });

  it('näkökulman vaihto (0 vs. 1) kääntää factionit, omat/viholliset ja rakennukset', () => {
    const { match, step } = makeShowcaseMatch('persp01');
    for (let i = 0; i < 600; i++) {
      const v = match.omniscientView(0);
      if (v.buildings.length > 0 && v.enemyBuildings.length > 0) break;
      step(1);
    }

    const v0 = match.omniscientView(0);
    const v1 = match.omniscientView(1);

    expect(v0.faction).toBe('brute');
    expect(v0.enemyFaction).toBe('noble');
    expect(v1.faction).toBe('noble');
    expect(v1.enemyFaction).toBe('brute');

    expect(v0.buildings.length).toBeGreaterThan(0);
    expect(v0.enemyBuildings.length).toBeGreaterThan(0);

    const ids = (list: { id: number }[]) => list.map((x) => x.id).sort((a, b) => a - b);
    expect(ids(v0.own)).toEqual(ids(v1.enemies));
    expect(ids(v0.enemies)).toEqual(ids(v1.own));
    expect(ids(v0.buildings)).toEqual(ids(v1.enemyBuildings));
    expect(ids(v0.enemyBuildings)).toEqual(ids(v1.buildings));
  });

  it('AI vs. AI -esittelyn askeltaminen kasvattaa tickiä, liikuttaa joukkoja ja päivittää liveTerrainVersionin', () => {
    const { match, step } = makeShowcaseMatch('step01');
    const start = match.omniscientView(0);
    expect(start.tick).toBe(0);
    expect(start.liveTerrainVersion).toBe(1);

    const steps = 450;
    let sawMoving = false;
    for (let i = 0; i < steps; i++) {
      step(1);
      if (!sawMoving) {
        const v = match.omniscientView(0);
        if (
          v.own.some((u) => u.x !== u.px || u.y !== u.py)
          || v.enemies.some((u) => u.x !== u.px || u.y !== u.py)
        ) {
          sawMoving = true;
        }
      }
    }

    const end = match.omniscientView(0);
    expect(match.tick).toBe(steps);
    expect(end.tick).toBe(steps);
    expect(sawMoving).toBe(true);
    expect(end.liveTerrainVersion).toBeGreaterThan(start.liveTerrainVersion);
  });
});

describe('clampFocus ja pickFocus', () => {
  it('clampFocus rajaa koordinaatit välille [8, MAP_SIZE - 8] ja kestää NaN/Infinity-arvot', () => {
    expect(clampFocus({ x: -10, y: 0 })).toEqual({ x: 8, y: 8 });
    expect(clampFocus({ x: MAP_SIZE + 25, y: MAP_SIZE })).toEqual({ x: MAP_SIZE - 8, y: MAP_SIZE - 8 });
    expect(clampFocus({ x: 42, y: 63 })).toEqual({ x: 42, y: 63 });
    expect(clampFocus({ x: Number.NaN, y: Number.POSITIVE_INFINITY })).toEqual({ x: MAP_SIZE / 2, y: MAP_SIZE / 2 });
    expect(clampFocus({ x: Number.NEGATIVE_INFINITY, y: 20 })).toEqual({ x: MAP_SIZE / 2, y: 20 });
  });

  it('prioriteetti 1a: tuoreet iskut voittavat kaukaisen armeijan ja tukikohdan, ja splash-isku painaa enemmän', () => {
    const view = makeView({
      buildings: [makeBuilding('main', { x: 18, y: 18 })],
      own: [makeOwn('swordsman', { x: 24, y: 24, px: 23.5, py: 24 })],
      hits: [makeHit(22, 22, { splash: 0 }), makeHit(74, 70, { kind: 'cannon', splash: 2 })],
    });

    const fFull = pickFocus(view, 'full');
    const fInk = pickFocus(view, 'ink');
    expect(fFull.x).toBeCloseTo(74, 1);
    expect(fFull.y).toBeCloseTo(70, 1);
    expect(fInk).toEqual(fFull);
  });

  it('prioriteetti 1b: lähellä olevien omien ja vihollisten kahakka voittaa kaukaiset liikkuvat joukot', () => {
    const view = makeView({
      own: [
        makeOwn('cavalry', { x: 18, y: 18, px: 17, py: 18 }),
        makeOwn('cavalry', { x: 19, y: 18, px: 18, py: 18 }),
        makeOwn('swordsman', { x: 60, y: 64 }),
      ],
      enemies: [
        makeEnemy('archer', { x: 80, y: 20 }),
        makeEnemy('swordsman', { x: 64, y: 64 }),
      ],
    });

    const focus = pickFocus(view, 'full');
    expect(focus.x).toBeCloseTo(62, 1);
    expect(focus.y).toBeCloseTo(64, 1);
  });

  it('prioriteetti 1c: taisteleva yksikkö (state === fighting) voittaa liikkuvan armeijan; ink-tila ei seuraa pelkkää vihollista', () => {
    const ownFight = makeView({
      own: [
        makeOwn('swordsman', { x: 20, y: 20, px: 19, py: 20 }),
        makeOwn('swordsman', { x: 52, y: 54, state: 'fighting' }),
      ],
    });
    expect(pickFocus(ownFight, 'full')).toEqual({ x: 52, y: 54 });
    expect(pickFocus(ownFight, 'ink')).toEqual({ x: 52, y: 54 });

    const enemyOnlyFight = makeView({
      buildings: [makeBuilding('main', { x: 18, y: 18 })],
      enemies: [makeEnemy('swordsman', { x: 76, y: 74, state: 'fighting' })],
    });
    expect(pickFocus(enemyOnlyFight, 'full')).toEqual({ x: 76, y: 74 });
    const inkFocus = pickFocus(enemyOnlyFight, 'ink');
    expect(inkFocus.x).toBeLessThan(30);
    expect(inkFocus.y).toBeLessThan(30);
  });

  it('prioriteetti 2: liikkuva armeija voittaa tukikohdan, ja ink-tila jättää live: false -haamut huomiotta', () => {
    const liveArmy = makeView({
      buildings: [makeBuilding('main', { x: 18, y: 18 })],
      own: [
        makeOwn('worker', { x: 20, y: 20, px: 19.8, py: 20 }),
        makeOwn('archer', { x: 68, y: 62, px: 67.5, py: 62, live: true }),
      ],
    });
    expect(pickFocus(liveArmy, 'full')).toEqual({ x: 68, y: 62 });
    expect(pickFocus(liveArmy, 'ink')).toEqual({ x: 68, y: 62 });

    const ghostArmy = makeView({
      buildings: [makeBuilding('main', { x: 18, y: 18 })],
      own: [
        makeOwn('worker', { x: 20, y: 20, live: true }),
        makeOwn('swordsman', { x: 72, y: 70, px: 71.5, py: 70, live: false }),
        makeOwn('archer', { x: 73, y: 70, px: 72.5, py: 70, live: false }),
      ],
      enemies: [makeEnemy('swordsman', { x: 74, y: 70 })],
    });
    // Full-tilassa haamu ei esiinny oikeasti, mutta pickFocus käyttää kaikkia own-yksiköitä -> fokus kaukana.
    expect(pickFocus(ghostArmy, 'full').x).toBeGreaterThan(60);
    // Ink-tilassa live: false -haamut ohitetaan, jotta värivalo pysyy keskellä tukikohdassa.
    const inkFocus = pickFocus(ghostArmy, 'ink');
    expect(inkFocus.x).toBeLessThan(25);
    expect(inkFocus.y).toBeLessThan(25);
  });

  it('prioriteetti 3 ja varasija: keskittyy elävään tukikohtaan ja tyhjänä rajattuun base-pisteeseen', () => {
    const baseView = makeView({
      base: { x: 80, y: 80 },
      buildings: [makeBuilding('main', { x: 30, y: 34 })],
      own: [makeOwn('worker', { x: 32, y: 36, px: 31.8, py: 36 })],
    });
    const baseFocus = pickFocus(baseView, 'full');
    expect(baseFocus.x).toBeGreaterThan(29);
    expect(baseFocus.x).toBeLessThan(34);
    expect(baseFocus.y).toBeGreaterThan(33);
    expect(baseFocus.y).toBeLessThan(38);

    const enemyBaseOnly = makeView({
      base: { x: 20, y: 20 },
      enemyBuildings: [makeEnemyBuilding('main', { x: 70, y: 72 })],
    });
    const enemyBaseFull = pickFocus(enemyBaseOnly, 'full');
    expect(enemyBaseFull.x).toBeCloseTo(71.5, 1);
    expect(enemyBaseFull.y).toBeCloseTo(73.5, 1);
    expect(pickFocus(enemyBaseOnly, 'ink')).toEqual({ x: 20, y: 20 });

    const emptyInBounds = makeView({ base: { x: 41, y: 53 } });
    expect(pickFocus(emptyInBounds, 'full')).toEqual({ x: 41, y: 53 });

    const emptyOutOfBounds = makeView({ base: { x: 2, y: MAP_SIZE + 5 } });
    expect(pickFocus(emptyOutOfBounds, 'ink')).toEqual({ x: 8, y: MAP_SIZE - 8 });
  });
});

describe('createCameraState ja stepCamera', () => {
  it('menu-kehystys siirtää kameraa vasemmalle työpöytäleveydellä (>= 820) ja jättää siirron nollaksi center-tilassa ja mobiilissa', () => {
    const fixedRand = () => 0; // driftAngle = 0 -> zoom = 34
    const focus = { x: 48, y: 48 };

    const desktopMenu = createCameraState(focus, 'menu', 1280, fixedRand);
    expect(desktopMenu.framingShift).toBeCloseTo(0.16, 6);
    expect(desktopMenu.x).toBeCloseTo(focus.x - 0.16 * (1280 / desktopMenu.zoom), 6);
    expect(desktopMenu.x).toBeLessThan(focus.x);

    const edgeDesktop = createCameraState(focus, 'menu', 820, fixedRand);
    expect(edgeDesktop.framingShift).toBeCloseTo(0.16, 6);

    const mobileMenu = createCameraState(focus, 'menu', 819, fixedRand);
    expect(mobileMenu.framingShift).toBe(0);
    expect(mobileMenu.x).toBeCloseTo(focus.x, 6);

    const desktopCenter = createCameraState(focus, 'center', 1280, fixedRand);
    expect(desktopCenter.framingShift).toBe(0);
    expect(desktopCenter.x).toBeCloseTo(focus.x, 6);

    // stepCamera liu'uttaa framingShiftin kohti nollaa, kun kehystys vaihtuu center-tilaan.
    let cam = desktopMenu;
    for (let i = 0; i < 40; i++) {
      cam = stepCamera(cam, { target: focus, dt: 0.05, framing: 'center', viewportWidth: 1280, reducedMotion: false });
    }
    expect(cam.framingShift).toBeLessThan(0.01);
  });

  it('lähestyy kohdetta pehmeästi ja pitää zoomin aina välillä [31, 37]', () => {
    let cam = createCameraState({ x: 20, y: 20 }, 'center', 1280, () => 0.25);
    const target = { x: 70, y: 60 };

    // Yksi askel ei hyppää suoraan kohteeseen.
    const first = stepCamera(cam, { target, dt: 0.05, framing: 'center', viewportWidth: 1280, reducedMotion: false });
    expect(first.x).toBeGreaterThan(cam.x);
    expect(first.x).toBeLessThan(target.x - 20);
    expect(first.y).toBeGreaterThan(cam.y);
    expect(first.y).toBeLessThan(target.y - 20);

    cam = first;
    for (let i = 0; i < 400; i++) {
      cam = stepCamera(cam, { target, dt: 0.05, framing: 'center', viewportWidth: 1280, reducedMotion: false });
      expect(cam.zoom).toBeGreaterThanOrEqual(31);
      expect(cam.zoom).toBeLessThanOrEqual(37);
    }
    expect(Math.hypot(cam.x - target.x, cam.y - target.y)).toBeLessThan(3.5);
  });

  it('reducedMotion pienentää kameran ajautumista ja zoom-hengitystä', () => {
    const target = { x: 48, y: 48 };
    let normal = createCameraState(target, 'center', 1280, () => 0);
    let reduced = createCameraState(target, 'center', 1280, () => 0);

    let maxDispNormal = 0, maxDispReduced = 0;
    let minZoomN = Infinity, maxZoomN = -Infinity;
    let minZoomR = Infinity, maxZoomR = -Infinity;

    for (let i = 0; i < 500; i++) {
      normal = stepCamera(normal, { target, dt: 0.05, framing: 'center', viewportWidth: 1280, reducedMotion: false });
      reduced = stepCamera(reduced, { target, dt: 0.05, framing: 'center', viewportWidth: 1280, reducedMotion: true });

      maxDispNormal = Math.max(maxDispNormal, Math.hypot(normal.x - target.x, normal.y - target.y));
      maxDispReduced = Math.max(maxDispReduced, Math.hypot(reduced.x - target.x, reduced.y - target.y));

      minZoomN = Math.min(minZoomN, normal.zoom);
      maxZoomN = Math.max(maxZoomN, normal.zoom);
      minZoomR = Math.min(minZoomR, reduced.zoom);
      maxZoomR = Math.max(maxZoomR, reduced.zoom);

      expect(reduced.zoom).toBeGreaterThanOrEqual(31);
      expect(reduced.zoom).toBeLessThanOrEqual(37);
    }

    expect(maxDispReduced).toBeLessThan(maxDispNormal * 0.35);
    expect(maxZoomR - minZoomR).toBeLessThan((maxZoomN - minZoomN) * 0.35);
  });
});

describe('haettavat klipit: findClip ja drawLane', () => {
  const ALL: ClipKind[] = ['raid', 'landing', 'naval', 'capture'];

  it('hyökkäys: vähintään kolme taistelevaa vihollista omien rakennusten lähellä, kamera hyökkääjiin ja näkökulma puolustajaan', () => {
    const view = makeView({
      buildings: [makeBuilding('main', { x: 18, y: 18 })],
      enemies: [
        makeEnemy('swordsman', { x: 22, y: 20, state: 'fighting' }),
        makeEnemy('archer', { x: 23, y: 21, state: 'fighting' }),
        makeEnemy('spearman', { x: 21, y: 22, state: 'fighting' }),
      ],
    });
    const ev = findClip(view, ALL);
    expect(ev?.kind).toBe('raid');
    expect(ev?.own).toBe(true);
    expect(Math.hypot(ev!.at.x - 22, ev!.at.y - 21)).toBeLessThan(2);
    // Kaksi ei vielä riitä, eikä kaukana taisteleva joukko ole hyökkääjä.
    expect(findClip({ ...view, enemies: view.enemies.slice(0, 2) }, ALL)).toBeNull();
    expect(findClip({ ...view, enemies: view.enemies.map((e) => ({ ...e, x: e.x + 30 })) }, ALL)).toBeNull();
    // Työläiset ja lähetit eivät ole hyökkääjiä.
    expect(findClip({ ...view, enemies: view.enemies.map((e) => ({ ...e, kind: 'worker' as const })) }, ALL)).toBeNull();
  });

  it('omien hyökkäys vastustajan tukikohtaan näytetään vastustajan näkökulmasta', () => {
    const view = makeView({
      enemyBuildings: [makeEnemyBuilding('barracks', { x: 70, y: 70 })],
      own: [0, 1, 2].map((i) => makeOwn('cavalry', { x: 68 + i, y: 72, state: 'fighting' })),
    });
    expect(findClip(view, ['raid'])).toMatchObject({ kind: 'raid', own: false });
    expect(findClip(view, ['capture'])).toBeNull();
  });

  it('Saaristossa hyökkäys on maihinnousu, meritaistelu tunnistetaan laivoista ja valtaus keskeneräisestä päärakennuksesta', () => {
    const sea = { mapKind: 'archipelago' as const, mapSize: ARCHIPELAGO_MIN_SIZE, tick: 5 * 60 * TPS };
    const landing = makeView({
      ...sea,
      buildings: [makeBuilding('main', { x: 40, y: 40 })],
      enemies: [makeEnemy('swordsman', { x: 42, y: 44, state: 'fighting' }), makeEnemy('giant', { x: 43, y: 43, state: 'fighting' })],
    });
    expect(findClip(landing, ['landing', 'naval'])?.kind).toBe('landing');
    expect(findClip(landing, ['raid'])).toBeNull();

    const naval = makeView({
      ...sea,
      own: [makeOwn('battleship', { x: 80, y: 90, state: 'fighting' })],
      enemies: [makeEnemy('fireShip', { x: 86, y: 92 })],
    });
    expect(findClip(naval, ['landing', 'naval'])).toMatchObject({ kind: 'naval', own: true });
    expect(findClip({ ...naval, mapKind: 'classic' }, ALL)).toBeNull();

    const capture = makeView({ ...sea, enemyBuildings: [makeEnemyBuilding('main', { x: 120, y: 30, progress: 0.2 })] });
    expect(findClip(capture, ['capture'])).toMatchObject({ kind: 'capture', own: false });
    expect(findClip({ ...capture, enemyBuildings: [makeEnemyBuilding('main', { progress: 0.9 })] }, ['capture'])).toBeNull();
    expect(findClip({ ...capture, tick: 10 }, ['capture'])).toBeNull(); // aloituksen rakennus ei ole valtaus
  });

  it('drawLane: noin puolet Saaristoa, loput Mantereen pikaklippejä ja hyökkäyksiä', () => {
    const counts = { isles: 0, raid: 0, quick: 0 };
    for (let i = 0; i < 1000; i++) counts[drawLane((i + 0.5) / 1000)]++;
    expect(counts).toEqual({ isles: 500, raid: 250, quick: 250 });
  });

  it('oikeassa Mantereen tekoälyottelussa löytyy hyökkäys vastustajan tukikohtaan', () => {
    const { match, step } = makeShowcaseMatch('raid01');
    let found = null;
    while (!found && !match.over && match.tick < 14 * 60 * TPS) {
      step(TPS);
      found = findClip(match.omniscientView(0), ['raid']);
    }
    expect(found?.kind).toBe('raid');
  }, 60_000);
});
