// Monta samanlaista rakennusta valittuna: kuka kuuluu valintaan ja mille rakennuksille käsky menee.
import { describe, expect, it } from 'vitest';
import { setQuota, train } from '../src/sim/buildings';
import { QUEUE_MAX } from '../src/sim/data';
import { TPS, type BuildingKind, type BuildingView } from '../src/sim/types';
import {
  addBuildings, cancelTargets, isAlike, keepAlike, makersOf, mergeProduction, queuesTitle, sameRally, sharedProblem, toggleBuilding, trainTargets,
} from '../src/ui/building-selection';
import { productClick, productCounter, type Shortage } from '../src/ui/economy';
import { groupTooltip, pruneGroups, resolveGroups, type ControlGroup } from '../src/ui/groups';
import { arena } from './arena';

const b = (id: number, kind: BuildingKind = 'barracks', o: Partial<BuildingView> = {}): BuildingView => ({
  id, kind, x: id * 4, y: 10, size: 3, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [], ...o,
});
const lack: Shortage = { lacks: ['gold'], missing: { gold: 5 }, text: 'Puuttuu 5 kultaa' };
const locked: Shortage = { lacks: [], missing: {}, text: 'Vaatii toisen rakennuksen' };
const ids = (list: readonly BuildingView[]): number[] => list.map((x) => x.id);

describe('valinta', () => {
  const town = [b(1), b(2), b(3, 'stable'), b(4, 'main'), b(5, 'fortress'), b(6, 'castle'), b(7, 'archerTower'), b(8, 'cannonTower')];
  it('vain sama laji käy yhteen, mutta päärakennuksen kaikki tasot käyvät keskenään', () => {
    expect(isAlike('barracks', 'barracks')).toBe(true);
    expect(isAlike('barracks', 'stable')).toBe(false);
    expect(isAlike('main', 'castle')).toBe(true);
    expect(isAlike('archerTower', 'cannonTower')).toBe(false);
  });
  it('Shift + klikkaus lisää samanlaisen, poistaa valitun ja vaihtaa valinnan erilaiseen', () => {
    expect(toggleBuilding([], town[0]!, town)).toEqual([1]);
    expect(toggleBuilding([1], town[1]!, town)).toEqual([1, 2]);
    expect(toggleBuilding([1, 2], town[0]!, town)).toEqual([2]);
    expect(toggleBuilding([1, 2], town[2]!, town)).toEqual([3]);
    expect(toggleBuilding([4, 5], town[5]!, town)).toEqual([4, 5, 6]);
  });
  it('ryhmään lisätään samanlaiset, erilaiset korvaavat', () => {
    expect(addBuildings([1], [2, 1], town)).toEqual([1, 2]);
    expect(addBuildings([1], [3], town)).toEqual([3]);
    expect(addBuildings([], [2], town)).toEqual([2]);
  });
  it('tuhoutuneet ja eri lajiksi päivittyneet putoavat pois, suurin joukko jää', () => {
    expect(keepAlike([1, 2, 99], town)).toEqual([1, 2]);
    expect(keepAlike([8, 7, 9], [...town, b(9, 'archerTower')])).toEqual([7, 9]);
    expect(keepAlike([8, 7], town)).toEqual([8]);
    expect(keepAlike([99], town)).toEqual([]);
  });
});

describe('mille rakennuksille käsky menee', () => {
  it('joukot kaikille, myös työmaille', () => {
    const list = [b(1), b(2), b(3, 'barracks', { progress: 0.4 })];
    expect(ids(trainTargets(makersOf(list, 'swordsman'), 'swordsman', () => null))).toEqual([1, 2, 3]);
  });
  it('varojen puute ei estä jonoon lisäämistä, mutta muu este jättää rakennuksen väliin', () => {
    const list = [b(1), b(2), b(3)];
    expect(ids(trainTargets(list, 'swordsman', (x) => (x.id === 2 ? locked : lack)))).toEqual([1, 3]);
    expect(trainTargets(list, 'swordsman', () => locked)).toEqual([]);
  });
  it('eritasoisista päärakennuksista vain ne, jotka tekevät tuotetta', () => {
    const list = [b(1, 'main'), b(2, 'fortress'), b(3, 'castle')];
    expect(ids(makersOf(list, 'worker'))).toEqual([1, 2, 3]);
    expect(ids(makersOf(list, 'fortress'))).toEqual([1]);
    expect(ids(makersOf(list, 'pigeon'))).toEqual([2, 3]);
  });
  it('otsikko kertoo, meneekö käsky jokaiselle vai yhdelle', () => {
    expect(queuesTitle(2, ['swordsman', 'archer'])).toMatch(/Each building|jokaiselle/);
    expect(queuesTitle(2, ['weapons', 'armor'])).toMatch(/One building|yhdelle/);
    expect(queuesTitle(0, [])).toMatch(/Each building|jokaiselle/);
  });
  it('päärakennuksen päivitys ja kehitykset menevät yhteen, lyhimpään jonoon', () => {
    const mains = [b(1, 'main'), b(2, 'main'), b(3, 'main', { progress: 0.5 })];
    expect(ids(trainTargets(makersOf(mains, 'fortress'), 'fortress', () => null))).toEqual([1]);
    expect(ids(trainTargets(makersOf(mains, 'fortress'), 'fortress', (x) => (x.id === 1 ? locked : null)))).toEqual([2]);
    const smiths = [b(1, 'blacksmith', { queue: [{ kind: 'armor', progress: 0.2 }] }), b(2, 'blacksmith')];
    expect(ids(trainTargets(smiths, 'weapons', () => null))).toEqual([2]);
  });
  it('tornien päivitys menee kaikille valmiille', () => {
    const towers = [b(1, 'archerTower'), b(2, 'archerTower'), b(3, 'archerTower', { progress: 0.5 })];
    expect(ids(trainTargets(makersOf(towers, 'cannonTower'), 'cannonTower', () => null))).toEqual([1, 2]);
  });
  it('peruminen ottaa jokaisesta, mutta päärakennuksen päivityksistä vain vähiten edenneen', () => {
    const list = [b(1, 'barracks', { queue: [{ kind: 'archer', progress: 0 }] }), b(2), b(3, 'barracks', { queue: [{ kind: 'archer', progress: 0.5 }] })];
    expect(ids(cancelTargets(list, 'archer'))).toEqual([1, 3]);
    const mains = [b(1, 'main', { queue: [{ kind: 'fortress', progress: 0.8 }] }), b(2, 'main', { queue: [{ kind: 'fortress', progress: 0.1 }] })];
    expect(ids(cancelTargets(mains, 'fortress'))).toEqual([2]);
  });
  it('este kerrotaan vain, kun mikään rakennus ei voi', () => {
    expect(sharedProblem([locked, null])).toBeNull();
    expect(sharedProblem([locked, lack])).toBe(lack);
    expect(sharedProblem([locked])).toBe(locked);
  });
});

describe('yhteinen tuotanto', () => {
  it('laskuri on jonojen summa', () => {
    const list = [b(1, 'barracks', { queue: [{ kind: 'archer', progress: 0 }, { kind: 'archer', progress: 0 }] }), b(2, 'barracks', { queue: [{ kind: 'archer', progress: 0 }] })];
    expect(productCounter(mergeProduction(list), 'archer', 0).queue).toBe('3');
  });
  it('kiintiötila on voimassa vain, jos se on kaikilla, ja tavoite lähtee suurimmasta', () => {
    const quota = [b(1, 'barracks', { prodMode: 'quota', quota: { archer: 10 } }), b(2, 'barracks', { prodMode: 'quota', quota: { archer: 4 } })];
    expect(productClick(mergeProduction(quota), 'archer', false, false)).toEqual({ type: 'quota', kind: 'archer', target: 11 });
    expect(productClick(mergeProduction([...quota, b(3)]), 'archer', false, false)).toEqual({ type: 'train', count: 1 });
    const full = [b(1, 'barracks', { prodMode: 'quota', quota: { archer: QUEUE_MAX } })];
    expect(productClick(mergeProduction(full), 'archer', false, false)).toBeNull();
  });
  it('tunnistaa saman kokoontumispisteen', () => {
    const at = { x: 5, y: 6 };
    expect(sameRally([b(1), b(2, 'barracks', { rally: null })])).toBe(true);
    expect(sameRally([b(1, 'barracks', { rally: { kind: 'move', at } }), b(2, 'barracks', { rally: { kind: 'move', at: { ...at } } })])).toBe(true);
    expect(sameRally([b(1, 'barracks', { rally: { kind: 'move', at } }), b(2)])).toBe(false);
  });
});

describe('simulaatiossa', () => {
  it('sama kiintiö kolmella kasarmilla tuottaa tavoitteen verran koko armeijaan, ei kolminkertaista', () => {
    const a = arena();
    a.me.gold = a.me.wood = 20000;
    a.raise('castle', 30, 30);
    const three = [a.raise('barracks', 20, 14), a.raise('barracks', 26, 14), a.raise('barracks', 32, 14)];
    for (const x of three) expect(setQuota(a.w, 0, x.id, 'spearman', 5)).toBe(true);
    a.run(1);
    expect(three.filter((x) => x.queue.length > 0).length).toBe(3); // kaikki kouluttavat rinnakkain
    a.run(120 * TPS);
    expect(a.w.units.filter((u) => u.owner === 0 && u.kind === 'spearman').length).toBe(5);
  });
  it('kun varat riittävät yhteen, muut jäävät odottamaan jonoonsa', () => {
    const a = arena();
    const two = [a.raise('barracks', 20, 14), a.raise('barracks', 26, 14)];
    a.me.gold = 20000;
    a.me.wood = 20000;
    train(a.w, 0, two[0]!.id, 'spearman', 0);
    a.me.gold = a.me.wood = 0;
    expect(train(a.w, 0, two[1]!.id, 'spearman', 0)).toBe('ok');
    expect(two.map((x) => !!x.queue[0]!.unpaid)).toEqual([false, true]);
  });
});

describe('rakennusryhmä', () => {
  it('pitää pystyssä olevat, laskee jonot yhteen ja kertoo määrän', () => {
    const groups = new Map<number, ControlGroup>([[3, { kind: 'building', ids: [1, 2, 9] }]]);
    const town = [b(1, 'barracks', { queue: [{ kind: 'archer', progress: 0.5 }] }), b(2, 'barracks', { queue: [{ kind: 'archer', progress: 0 }] })];
    expect(pruneGroups(groups, [], town)).toBe(true);
    expect(groups.get(3)).toEqual({ kind: 'building', ids: [1, 2] });
    const [g] = resolveGroups(groups, [], town, new Set(), [2, 1]);
    expect(g).toMatchObject({ ids: [1, 2], queueLength: 2, queueProgress: 0.5, selected: true });
    expect(groupTooltip(g!)).toContain('×2');
    expect(resolveGroups(groups, [], town, new Set(), [1])[0]!.selected).toBe(false);
  });
});
