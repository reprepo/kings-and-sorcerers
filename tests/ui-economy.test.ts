import { describe, expect, it } from 'vitest';
import { idx, MAP_SIZE, T } from '../src/sim/types';
import type { BuildingKind, BuildingView, GameView, OwnView, UnitKind } from '../src/sim/types';
import {
  buildingAt, buildOptions, buildShortage, canStart, knownTile, nearestResource, nearestSite, placementTile, resourceAt, resourceCenter, shortage, trainProblem,
} from '../src/ui/economy';
import { goalIndex, goalText } from '../src/ui/goals';

const unit = (kind: UnitKind): OwnView => ({
  id: 1, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', fight: false, returnHome: false,
  job: null, carrying: null, live: true, seenAt: 0, missing: false, awaiting: false, queue: [],
});
const building = (kind: BuildingKind, o: Partial<BuildingView> = {}): BuildingView => ({
  id: 1, kind, x: 10, y: 10, size: 3, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [], ...o,
});
const rich = { gold: 1000, wood: 1000, foodUsed: 0, foodCap: 10 };

describe('kuka rakentaa mitä', () => {
  it('kuningas aloittaa vain päärakennuksen, työläinen kaikki', () => {
    expect(canStart('commander', 'main')).toBe(true);
    expect(canStart('commander', 'farm')).toBe(false);
    expect(buildOptions([unit('commander')])).toEqual(['main']);
    expect(buildOptions([unit('commander'), unit('worker')])).toEqual(['main', 'farm', 'barracks']);
    expect(buildOptions([unit('worker'), unit('archer')])).toEqual([]);
    expect(buildOptions([])).toEqual([]);
  });
});

describe('varat', () => {
  it('kertoo, mitä puuttuu ja paljonko', () => {
    expect(shortage(rich, { gold: 10, wood: 10, food: 10 })).toBeNull();
    expect(shortage({ ...rich, gold: 5, wood: 0 }, { gold: 60, wood: 60 })).toMatchObject({ lacks: ['gold', 'wood'], missing: { gold: 55, wood: 60 }, text: 'Puuttuu 55 kultaa ja 60 puuta' });
    expect(shortage({ ...rich, foodUsed: 9 }, { gold: 0, wood: 0, food: 2 })).toMatchObject({ lacks: ['food'], text: 'Puuttuu 1 ruokaa' });
    expect(buildShortage({ ...rich, wood: 59 }, 'farm')?.lacks).toEqual(['wood']);
  });
  it('koulutus: keskeneräinen, täysi jono, varat', () => {
    const q = { kind: 'worker' as const, progress: 0 };
    expect(trainProblem(rich, building('main'), 'worker')).toBeNull();
    expect(trainProblem(rich, building('main', { progress: 0.9 }), 'worker')?.text).toBe('Rakennus on kesken');
    expect(trainProblem(rich, building('main', { queue: [q, q, q, q, q] }), 'worker')?.text).toBe('Jono on täynnä');
    expect(trainProblem({ ...rich, gold: 0, foodCap: 0 }, building('barracks'), 'archer')?.lacks).toEqual(['gold', 'food']);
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
    expect(goalIndex(info(['commander']), 4)).toBe(4);
  });
  it('neuvo riippuu tilanteesta', () => {
    expect(goalText(info([], [building('main', { progress: 0.5 })]), 0).how).toMatch(/kesken/);
    expect(goalText(info([], [building('main', { progress: 0.5, builders: 1 })]), 0).how).toMatch(/tekeillä/);
    expect(goalText(info([], [building('main')], 10), 2).how).toMatch(/Hae puuta/);
    expect(goalText(info([], [building('main')], 60), 2).how).toMatch(/Maatila/);
  });
  it('mikään neuvo ei puhu väärennöksestä', () => {
    for (let i = 0; i < 5; i++) expect(Object.values(goalText(info([]), i)).join(' ')).not.toMatch(/väär|vale|huija/i);
  });
});
