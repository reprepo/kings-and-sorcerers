import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { idx, MAP_SIZE, T } from '../src/sim/types';
import { NO_UPGRADES, BUILDINGS, MAIN_UPGRADES, QUEUE_MAX, isBuildingUpgrade, trainInfo, UPGRADES } from '../src/sim/data';
import type { BuildingKind, BuildingView, GameView, OwnView, ProductKind, TrainResult, UnitKind } from '../src/sim/types';
import {
  BUILD_GROUPS, buildingAt, buildOptions, buildProblem, canStart, enemyBuildingAt, knownTile, mineAt, nearestResource, nearestSite, placementTile,
  productInfo, productProblem, productsOf, resourceAt, resourceCenter, shortage,
} from '../src/ui/economy';
import { mineBlocks } from '../src/render/features';
import { GOAL_COUNT, goalIndex, goalText } from '../src/ui/goals';

const unit = (kind: UnitKind): OwnView => ({
  id: 1, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, live: true, seenAt: 0, missing: false, awaiting: false, queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null,
});
const building = (kind: BuildingKind, o: Partial<BuildingView> = {}): BuildingView => ({
  id: 1, kind, x: 10, y: 10, size: 3, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [], ...o,
});
const rich = { gold: 1000, wood: 1000, foodUsed: 0, foodCap: 10 };

describe('kuka rakentaa mitä', () => {
  it('kuningas aloittaa vain päärakennuksen, työläinen kaikki, hallittu ei mitään', () => {
    expect(canStart('commander', 'main')).toBe(true);
    expect(canStart('commander', 'farm')).toBe(false);
    expect(buildOptions([unit('commander')])).toEqual(['main']);
    // Telakka vain Saaristossa
    expect(buildOptions([unit('commander'), unit('worker')])).toEqual(BUILD_GROUPS.flatMap((g) => g.kinds).filter((k) => k !== 'shipyard'));
    expect(buildOptions([unit('commander'), unit('worker')], 'archipelago')).toEqual(BUILD_GROUPS.flatMap((g) => g.kinds));
    expect(buildOptions([unit('worker'), unit('archer')])).toEqual([]);
    expect(buildOptions([])).toEqual([]);
    expect(buildOptions([unit('minicommander')])).toEqual([]);
    const thrallWorker: OwnView = { ...unit('worker'), thrall: { until: 100, total: 500, edit: null } };
    expect(buildOptions([thrallWorker])).toEqual([]);
    expect(buildOptions([unit('worker'), thrallWorker])).toEqual([]);
  });
  it('ryhmissä on jokainen rakennus kerran, paitsi päivityksenä syntyvät rakennukset', () => {
    const all = Object.keys(BUILDINGS).filter((k) => !isBuildingUpgrade(k as ProductKind)).sort();
    expect(BUILD_GROUPS.flatMap((g) => g.kinds).sort()).toEqual(all);
  });
});

describe('varat', () => {
  it('kertoo, mitä puuttuu ja paljonko', () => {
    expect(shortage(rich, { gold: 10, wood: 10, food: 10 })).toBeNull();
    expect(shortage({ ...rich, gold: 5, wood: 0 }, { gold: 60, wood: 60 })).toMatchObject({ lacks: ['gold', 'wood'], missing: { gold: 55, wood: 60 }, text: 'Puuttuu 55 kultaa ja 60 puuta' });
    expect(shortage({ ...rich, foodUsed: 9 }, { gold: 0, wood: 0, food: 2 })).toMatchObject({ lacks: ['food'], text: 'Puuttuu 1 ruokaa' });
    expect(buildProblem({ ...rich, wood: 59 }, 'farm', null)?.lacks).toEqual(['wood']);
    expect(buildProblem({ ...rich, wood: 0 }, 'blacksmith', 'barracks')).toMatchObject({ lacks: [], text: 'Vaatii parakit' });
    expect(buildProblem(rich, 'workshop', 'blacksmith')?.text).toBe('Vaatii sepän pajan');
  });
});

describe('koulutus, kehitys ja päivitys', () => {
  const town = (o: Partial<GameView> = {}): GameView =>
    ({ resources: rich, buildings: [], upgrades: { ...NO_UPGRADES }, faction: 'brute', ...o }) as GameView;
  const why = (v: GameView, b: BuildingView, kind: ProductKind, result: TrainResult = 'ok') => productProblem(v, b, kind, result)?.text ?? null;

  it('vain oman factionin tuotteet', () => {
    expect(productsOf('barracks', 'brute')).toContain('giant');
    expect(productsOf('barracks', 'brute')).not.toContain('spy');
    expect(productsOf('workshop', 'noble')).toEqual(['catapult', 'mole', 'decoy']);
    expect(productsOf('blacksmith', 'noble')).toEqual(['weapons', 'armor', 'siege']);
    expect(productsOf('farm', 'noble')).toEqual([]);
  });
  it('hinta tulee factionin mukaan ja kehityksen hinta seuraavasta tasosta', () => {
    expect(productInfo(town(), 'swordsman')).toEqual(trainInfo('swordsman', 'brute'));
    expect(productInfo(town({ faction: 'noble' }), 'swordsman')!.cost.gold).toBeLessThan(productInfo(town(), 'swordsman')!.cost.gold);
    expect(productInfo(town({ upgrades: { ...NO_UPGRADES, weapons: 1 } }), 'weapons')).toMatchObject({ level: 2, cost: UPGRADES.weapons[1]!.cost });
    const smith = building('blacksmith', { queue: [{ kind: 'weapons', progress: 0.5 }] });
    expect(productInfo(town({ buildings: [smith] }), 'weapons')?.level).toBe(2);
    expect(productInfo(town({ upgrades: { ...NO_UPGRADES, weapons: 3 } }), 'weapons')).toBeNull();
  });
  it('syyt sanoin: kesken, täynnä, edellytys, enimmäismäärä ja varat', () => {
    const q = { kind: 'worker' as const, progress: 0 }, main = building('main'), v = town({ buildings: [main] });
    expect(why(v, main, 'worker')).toBeNull();
    expect(why(v, building('main', { progress: 0.9 }), 'worker')).toBeNull(); // joukkoja saa jonoon jo työmaalle
    expect(why(v, building('main', { progress: 0.9 }), 'fortress')).toBe('Rakennus on kesken');
    expect(why(v, building('main', { queue: Array.from({ length: QUEUE_MAX }, () => q) }), 'worker')).toBe('Jono on täynnä');
    expect(why(v, main, 'minicommander', 'requires')).toBe('Vaatii parakit');
    expect(why(town({ buildings: [building('barracks')] }), main, 'minicommander', 'limit')).toBe('Yksi jokaista päärakennusta kohti');
    expect(why(town({ upgrades: { ...NO_UPGRADES, weapons: 3 } }), building('blacksmith'), 'weapons', 'limit')).toBe('Kaikki tasot valmiina');
    expect(why(v, building('barracks'), 'swordsman', 'notPossible')).toBe('Tätä ei voi tehdä täällä');
    expect(productProblem(town({ resources: { ...rich, gold: 0, foodCap: 0 } }), building('barracks'), 'archer', 'gold')?.lacks).toEqual(['gold', 'food']);
  });
  it('puuttuva rakennus kerrotaan ennen puuttuvia varoja, eikä keskeneräinen kelpaa', () => {
    const v = town({ resources: { ...rich, gold: 0 }, buildings: [building('blacksmith', { progress: 0.5 })] });
    expect(why(v, building('barracks'), 'giant', 'gold')).toBe('Vaatii sepän pajan');
    expect(why(v, building('archerTower'), 'cannonTower', 'requires')).toBe('Vaatii linnan ja sepän pajan');
    const withCastle = town({ resources: { ...rich, gold: 0 }, buildings: [building('castle'), building('blacksmith', { progress: 0.5 })] });
    expect(why(withCastle, building('archerTower'), 'cannonTower', 'requires')).toBe('Vaatii sepän pajan');
  });
  it('päärakennuksen päivitykset: hinta, jonon esto ja blacksmithin tasovaatimukset', () => {
    expect(productInfo(town(), 'fortress')).toEqual({ ...MAIN_UPGRADES.fortress, food: 0 });
    expect(productInfo(town(), 'castle')).toEqual({ ...MAIN_UPGRADES.castle, food: 0 });
    const main = building('main'), busy = building('main', { queue: [{ kind: 'worker', progress: 0.3 }] });
    const upgrading = building('main', { queue: [{ kind: 'fortress', progress: 0.5 }] });
    expect(why(town({ buildings: [busy] }), busy, 'fortress', 'limit')).toBe('Odota, että jono tyhjenee');
    expect(why(town({ buildings: [upgrading] }), upgrading, 'worker', 'limit')).toBe('Päivitys on käynnissä');
    expect(why(town({ buildings: [upgrading] }), upgrading, 'fortress', 'limit')).toBe('Päivitys on jo käynnissä');
    expect(why(town({ buildings: [main], upgrades: { ...NO_UPGRADES, weapons: 1 } }), building('blacksmith'), 'weapons', 'requires')).toBe('Vaatii linnoituksen');
    expect(why(town({ buildings: [building('fortress')], upgrades: { ...NO_UPGRADES, weapons: 2 } }), building('blacksmith'), 'weapons', 'requires')).toBe('Vaatii linnan');
  });
});

describe('kartta', () => {
  const size = MAP_SIZE * MAP_SIZE;
  const world = (): GameView => ({
    chart: { terrain: new Uint8Array(size).fill(T.GRASS), seenAt: new Int32Array(size), marks: new Map() },
    liveTerrain: new Uint8Array(size).fill(T.UNKNOWN), lights: [],
  }) as unknown as GameView;

  it('rakennus keskittyy hiireen ja pysyy kartalla', () => {
    expect(placementTile('main', { x: 10.5, y: 10.5 })).toEqual({ x: 9, y: 9 });
    expect(placementTile('farm', { x: 10.9, y: 10.1 })).toEqual({ x: 10, y: 9 });
    expect(placementTile('main', { x: -3, y: 200 })).toEqual({ x: 0, y: MAP_SIZE - 3 });
  });
  it('rakennukseen osuu sen ruuduilta, ja lähin työmaa löytyy', () => {
    const a = building('main'), b = building('farm', { id: 2, x: 20, y: 10, size: 2, progress: 0.2 }), c = building('farm', { id: 3, x: 60, y: 60, size: 2, progress: 0 });
    expect(buildingAt([a, b], { x: 12.9, y: 10 })?.id).toBe(1);
    expect(buildingAt([a, b], { x: 13, y: 10 })).toBeNull();
    expect(nearestSite([a, b, c], { x: 11, y: 11 })?.id).toBe(2);
    expect(nearestSite([a], { x: 11, y: 11 })).toBeNull();
  });
  it('vihollisen rakennukseen osuu, näkyi se nyt tai vain kartalla', () => {
    const live = { id: 5, kind: 'barracks' as const, x: 60, y: 60, size: 3, hp: 1, maxHp: 1, progress: 1 };
    const mark = { id: 6, kind: 'archerTower' as const, x: 70, y: 60, size: 2, tick: 0 };
    const v = { enemyBuildings: [live], chart: { buildings: new Map([[6, mark]]) } };
    expect(enemyBuildingAt(v, { x: 61, y: 62.9 })).toEqual({ id: 5, kind: 'barracks', at: { x: 61.5, y: 61.5 } });
    expect(enemyBuildingAt(v, { x: 71, y: 61 })).toEqual({ id: 6, kind: 'archerTower', at: { x: 71, y: 61 } });
    expect(enemyBuildingAt(v, { x: 50, y: 50 })).toBeNull();
  });
  it('oikea maasto näkyy vain valossa, muualla oma kartta', () => {
    const v = world();
    v.liveTerrain[idx(5, 5)] = T.FOREST;
    expect(knownTile(v, 5, 5)).toBe(T.GRASS);
    v.lights.push({ x: 5, y: 5, px: 5, py: 5, r: 3 });
    expect(knownTile(v, 5, 5)).toBe(T.FOREST);
    expect(knownTile(v, 6, 5)).toBe(T.GRASS); // ei vielä nähty oikeasti
    expect(knownTile(v, -1, 5)).toBe(T.UNKNOWN);
    expect(resourceAt(v, { x: 5.9, y: 5.1 })).toBe('wood');
    expect(resourceAt(v, { x: 7, y: 5 })).toBeNull();
  });
  it('lähin resurssi on se, jonne on lyhin kävelymatka', () => {
    const v = world(), t = v.chart.terrain;
    for (let y = 0; y < MAP_SIZE; y++) t[idx(12, y)] = T.WATER;
    t[idx(14, 10)] = T.FOREST; // lähellä mutta joen takana
    expect(nearestResource(v, { x: 10.5, y: 10.5 }, 'wood')).toBeNull();
    t[idx(3, 10)] = T.FOREST;
    expect(nearestResource(v, { x: 10.5, y: 10.5 }, 'wood')).toEqual({ x: 3.5, y: 10.5 });
    expect(nearestResource(v, { x: 10.5, y: 10.5 }, 'gold')).toBeNull();
  });
  it('kaivoksen keskikohta löytyy kaikista sen ruuduista', () => {
    const v = world();
    for (const [x, y] of [[8, 8], [9, 8], [8, 9], [9, 9]] as const) v.chart.terrain[idx(x, y)] = T.MINE;
    for (const p of [{ x: 8.5, y: 8.5 }, { x: 9.5, y: 8.5 }, { x: 9.5, y: 9.5 }]) expect(resourceCenter(v, p)).toEqual({ x: 9, y: 9 });
  });
  it('mineAt osuu kaivoksen kaikkiin ruutuihin ja nearestResource ohittaa täydet ja tyhjät kaivokset', () => {
    const v = world();
    const put = (mx: number, my: number) => {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) v.chart.terrain[idx(mx + dx, my + dy)] = T.MINE;
    };
    put(12, 10); put(16, 10); put(22, 10);
    v.mines = [
      { tile: idx(12, 10), x: 12, y: 10, gold: 0, maxGold: 5000, workers: 0, maxWorkers: 5, live: true, seenAt: 0 },
      { tile: idx(16, 10), x: 16, y: 10, gold: 4000, maxGold: 5000, workers: 5, maxWorkers: 5, live: true, seenAt: 0 },
      { tile: idx(22, 10), x: 22, y: 10, gold: 3000, maxGold: 5000, workers: 2, maxWorkers: 5, live: true, seenAt: 0 },
    ];
    expect(mineAt(v.mines, { x: 13.9, y: 11.9 })?.tile).toBe(idx(12, 10));
    expect(mineAt(v.mines, { x: 14, y: 11 })).toBeNull();
    expect(nearestResource(v, { x: 10.5, y: 10.5 }, 'gold')).toEqual({ x: 22.5, y: 10.5 });
  });
  it('iso 3×3-kultakaivos tunnistuu kaikista 9 ruudusta sekä UI:ssa että piirron mineBlocks-apufunktiossa', () => {
    const v = world();
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) v.chart.terrain[idx(30 + dx, 20 + dy)] = T.MINE;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) v.chart.terrain[idx(10 + dx, 10 + dy)] = T.MINE;
    v.mines = [
      { tile: idx(10, 10), x: 10, y: 10, size: 2, gold: 5000, maxGold: 5000, workers: 0, maxWorkers: 5, big: false, live: true, seenAt: 0 },
      { tile: idx(30, 20), x: 30, y: 20, size: 3, gold: 20000, maxGold: 20000, workers: 0, maxWorkers: 8, big: true, live: true, seenAt: 0 },
    ];
    expect(mineAt(v.mines, { x: 32.9, y: 22.9 })?.tile).toBe(idx(30, 20));
    expect(mineAt(v.mines, { x: 33.0, y: 22.5 })).toBeNull();
    expect(resourceCenter(v, { x: 32.5, y: 22.5 })).toEqual({ x: 31.5, y: 21.5 });
    expect(mineBlocks(v.chart.terrain, MAP_SIZE)).toEqual([
      { x: 10, y: 10, size: 2 },
      { x: 30, y: 20, size: 3 },
    ]);
  });
});

describe('alun tavoitteet', () => {
  const info = (own: UnitKind[], buildings: BuildingView[] = [], wood = 0) =>
    ({ own: own.map(unit), buildings, resources: { ...rich, wood } });
  it('etenevät järjestyksessä eivätkä palaa taaksepäin', () => {
    expect(goalIndex(info(['commander']), 0)).toBe(0);
    expect(goalIndex(info(['commander'], [building('main', { progress: 0.5 })]), 0)).toBe(0);
    expect(goalIndex(info(['commander'], [building('main')]), 0)).toBe(1);
    const base = [building('main'), building('farm'), building('barracks')];
    expect(goalIndex(info(['worker', 'worker', 'worker'], base), 1)).toBe(3);
    expect(goalIndex(info(['worker', 'worker', 'worker', 'archer', 'archer', 'swordsman'], base), 0)).toBe(4);
    expect(goalIndex(info(['commander'], [building('archerTower')]), 4)).toBe(5);
    expect(goalIndex(info(['commander']), 4)).toBe(4);
    expect(goalText(info(['commander']), 4).optional).toBe(true);
  });
  it('neuvo riippuu tilanteesta', () => {
    expect(goalText(info([], [building('main', { progress: 0.5 })]), 0).how).toMatch(/kesken/);
    expect(goalText(info([], [building('main', { progress: 0.5, builders: 1 })]), 0).how).toMatch(/tekeillä/);
    expect(goalText(info([], [building('main')], 10), 2).how).toMatch(/Hae puuta/);
    expect(goalText(info([], [building('main')], 60), 2).how).toMatch(/Maatila/);
  });
  it('mikään neuvo ei puhu väärennöksestä', () => {
    for (let i = 0; i < GOAL_COUNT; i++) expect(Object.values(goalText(info([]), i)).join(' ')).not.toMatch(/väär|vale|huija/i);
  });
});
