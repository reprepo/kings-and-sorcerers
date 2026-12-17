// Työmaan jono ja jonon toisto: joukot saa jonoon jo rakennettaessa, ja toisto palauttaa valmistuneen jonon perään.
import { describe, expect, it } from 'vitest';
import { syncHoldings } from '../src/sim/belief';
import { addBuilding, canTrain, cancelTrain, finishBuilding, queuedFood, setRepeat, train } from '../src/sim/buildings';
import { BUILDINGS, trainInfo } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { TPS, type ProductKind } from '../src/sim/types';
import type { Building } from '../src/sim/world';
import { arena, type Arena } from './arena';

const rich = (a: Arena): void => { a.me.gold = 20000; a.me.wood = 20000; };
const buy = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
const count = (a: Arena, kind: string): number => a.w.units.filter((u) => u.owner === 0 && u.kind === kind).length;
const site = (a: Arena, kind: 'barracks' | 'blacksmith' | 'main', x = 20, y = 20): Building => addBuilding(a.w, 0, kind, x, y);

describe('työmaan jono', () => {
  it('joukon saa jonoon kesken rakentamisen, mutta maksu ja koulutus alkavat vasta valmiina', () => {
    const a = arena();
    rich(a);
    const br = site(a, 'barracks'), cost = trainInfo('spearman', a.me.faction).cost;
    expect(buy(a, br, 'spearman')).toBe('ok');
    expect([a.me.gold, a.me.wood]).toEqual([20000, 20000]); // ei maksa vielä työmaalla
    expect(queuedFood(a.w, 0)).toBe(0);
    expect(br.queue[0]!.unpaid).toBe(true);
    const left = br.queue[0]!.left;
    a.run(5 * TPS);
    expect(br.queue[0]!.left).toBe(left);
    expect(count(a, 'spearman')).toBe(0);
    finishBuilding(a.w, br);
    a.run(1);
    expect([20000 - a.me.gold, 20000 - a.me.wood]).toEqual([cost.gold, cost.wood]);
    expect(br.queue[0]!.unpaid).toBeUndefined();
    const steps = a.until(() => count(a, 'spearman') > 0);
    expect((steps + 1) / TPS).toBeCloseTo(trainInfo('spearman', a.me.faction).seconds, 0);
  });

  it('kehityksiä ja päivityksiä ei voi jonottaa työmaalle', () => {
    const a = arena();
    rich(a);
    a.raise('fortress', 26, 14);
    a.raise('barracks', 40, 14);
    expect(canTrain(a.w, 0, site(a, 'blacksmith').id, 'weapons', 0)).toBe('notPossible');
    expect(canTrain(a.w, 0, site(a, 'main', 30, 30).id, 'fortress', 0)).toBe('notPossible');
    expect(canTrain(a.w, 0, site(a, 'main', 36, 36).id, 'worker', 0)).toBe('ok');
  });

  it('tuhoutuneen työmaan jonon hinta palautetaan, valmiin rakennuksen ei', () => {
    const a = arena();
    rich(a);
    const br = site(a, 'barracks');
    buy(a, br, 'spearman'); buy(a, br, 'archer');
    br.hp = 0;
    a.run(1);
    expect([a.me.gold, a.me.wood]).toEqual([20000, 20000]);
    const done = a.raise('barracks', 30, 20);
    buy(a, done, 'spearman');
    const gold = a.me.gold;
    done.hp = 0;
    a.run(1);
    expect(a.me.gold).toBe(gold);
  });
});

describe('jonon toisto', () => {
  it('valmistunut joukko palaa jonon perään ja jokainen jonon paikka maksetaan vasta kärjessä', () => {
    const a = arena();
    rich(a);
    const br = a.raise('barracks', 20, 20), spear = trainInfo('spearman', a.me.faction).cost, arch = trainInfo('archer', a.me.faction).cost;
    expect(setRepeat(a.w, 0, br.id, true)).toBe(true);
    buy(a, br, 'spearman'); buy(a, br, 'archer');
    expect(br.queue.map((q) => [q.kind, !!q.unpaid])).toEqual([['spearman', false], ['archer', true]]);
    expect([20000 - a.me.gold, 20000 - a.me.wood]).toEqual([spear.gold, spear.wood]);
    a.until(() => count(a, 'spearman') === 1);
    expect(br.queue.map((q) => [q.kind, !!q.unpaid])).toEqual([['archer', true], ['spearman', true]]);
    const beforeArch = a.me.gold;
    a.run(1);
    expect(br.queue.map((q) => [q.kind, !!q.unpaid])).toEqual([['archer', false], ['spearman', true]]);
    expect(a.me.gold).toBe(beforeArch - arch.gold);
    const gold = a.me.gold;
    a.until(() => count(a, 'archer') === 1);
    a.run(1);
    expect(br.queue.map((q) => [q.kind, !!q.unpaid])).toEqual([['spearman', false], ['archer', true]]);
    expect(a.me.gold).toBe(gold - spear.gold);
    a.until(() => count(a, 'spearman') === 2);
    expect(br.queue.length).toBe(2);
  });

  it('tuotanto odottaa, kun varat eivät riitä, ja jatkuu, kun ne riittävät', () => {
    const a = arena();
    const br = a.raise('barracks', 20, 20), cost = trainInfo('spearman', a.me.faction).cost;
    a.me.gold = cost.gold; a.me.wood = cost.wood;
    setRepeat(a.w, 0, br.id, true);
    expect(buy(a, br, 'spearman')).toBe('ok');
    a.until(() => count(a, 'spearman') === 1);
    a.run(3 * TPS);
    expect(br.queue[0]).toMatchObject({ kind: 'spearman', unpaid: true });
    expect(br.queue[0]!.left).toBe(br.queue[0]!.total);
    expect(a.b.buildings.find((o) => o.id === br.id)?.queue[0]).toMatchObject({ unpaid: true, progress: 0 });
    a.me.gold = cost.gold; a.me.wood = cost.wood;
    a.run(2);
    expect(br.queue[0]!.unpaid).toBeUndefined();
    expect([a.me.gold, a.me.wood]).toEqual([0, 0]);
    a.until(() => count(a, 'spearman') === 2);
  });

  it('maksamaton kohta ei varaa ruokaa eikä palauta perumalla mitään', () => {
    const a = arena();
    const br = a.raise('barracks', 20, 20), cost = trainInfo('spearman', a.me.faction).cost;
    a.me.gold = cost.gold; a.me.wood = cost.wood;
    setRepeat(a.w, 0, br.id, true);
    buy(a, br, 'spearman');
    expect(queuedFood(a.w, 0)).toBe(1);
    a.until(() => count(a, 'spearman') === 1);
    expect(queuedFood(a.w, 0)).toBe(0);
    cancelTrain(a.w, 0, br.id, 0);
    expect([a.me.gold, a.me.wood, br.queue.length]).toEqual([0, 0, 0]);
  });

  it('toiston pois kytkeminen lopettaa kierron', () => {
    const a = arena();
    rich(a);
    const br = a.raise('barracks', 20, 20);
    setRepeat(a.w, 0, br.id, true);
    buy(a, br, 'spearman');
    a.until(() => count(a, 'spearman') === 1);
    expect(setRepeat(a.w, 0, br.id, false)).toBe(true);
    expect(br.repeat).toBeUndefined();
    a.until(() => count(a, 'spearman') === 2);
    expect(br.queue.length).toBe(0);
  });

  it('toisto toimii vain omissa joukkoja kouluttavissa rakennuksissa, myös työmaalla', () => {
    const a = arena();
    expect(setRepeat(a.w, 0, a.raise('farm', 20, 20).id, true)).toBe(false);
    expect(setRepeat(a.w, 0, a.raise('barracks', 70, 70, 1).id, true)).toBe(false);
    expect(setRepeat(a.w, 0, 999_999, true)).toBe(false);
    expect(setRepeat(a.w, 0, site(a, 'barracks', 30, 20).id, true)).toBe(true);
  });

  it('julkinen rajapinta: työmaalle voi jonottaa ja toisto näkyy rakennuksen näkymässä', () => {
    const g = createGame('toisto', 'noble');
    const v0 = g.view(), king = v0.own.find((u) => u.kind === 'commander')!;
    g.command({ unitIds: [king.id], kind: 'build', building: 'main', points: [{ x: Math.floor(v0.base.x) - 1, y: Math.floor(v0.base.y) - 1 }], strength: 1 });
    for (let i = 0; i < 400 && !g.view().buildings.some((b) => b.kind === 'main'); i++) g.step();
    const main = g.view().buildings.find((b) => b.kind === 'main')!;
    expect(main.progress).toBeLessThan(1);
    expect(main.repeat).toBeUndefined();
    expect(g.canTrain(main.id, 'worker')).toBe('food'); // sallittu, mutta keskeneräinen päärakennus ei vielä tuo ruokaa
    expect(g.canTrain(main.id, 'fortress')).toBe('notPossible');
    g.setRepeat(main.id, true);
    expect(g.view().buildings.find((b) => b.id === main.id)?.repeat).toBe(true);
    g.setRepeat(main.id, false);
    expect(g.view().buildings.find((b) => b.id === main.id)?.repeat).toBeUndefined();
    // Jonoon saa lisätä vaikka ruokaa ei vielä ole. Työmaan peruminen palauttaa rakentamattoman osuuden hinnasta,
    // mutta maksamaton jonon kohta ei tuo mitään lisää.
    const goldBefore = g.view().resources.gold;
    expect(g.train(main.id, 'worker')).toBe('ok');
    expect(g.view().resources.gold).toBe(goldBefore);
    expect(g.view().buildings.find((b) => b.id === main.id)?.queue[0]?.unpaid).toBe(true);
    const { progress } = g.view().buildings.find((b) => b.id === main.id)!;
    g.cancelBuild(main.id);
    expect(g.view().buildings.find((b) => b.id === main.id)).toBeUndefined();
    expect(g.view().resources.gold).toBe(goldBefore + Math.round(BUILDINGS.main.cost.gold * (1 - progress)));
  });

  it('kehityksen ja rakennuspäivityksen saa jonoon ilman varoja ja ne alkavat heti kun varat riittävät', () => {
    const a = arena();
    a.raise('barracks', 20, 20);
    const smith = a.raise('blacksmith', 24, 20);
    const main = a.w.buildings[0]!;
    a.me.gold = 0; a.me.wood = 0;
    expect(buy(a, smith, 'weapons')).toBe('ok');
    expect(buy(a, main, 'fortress')).toBe('ok');
    expect(smith.queue[0]!.unpaid).toBe(true);
    expect(main.queue[0]!.unpaid).toBe(true);
    a.run(2 * TPS);
    expect(smith.queue[0]!.unpaid).toBe(true);
    expect(main.queue[0]!.unpaid).toBe(true);
    a.me.gold = 2000; a.me.wood = 2000;
    a.run(1);
    expect(smith.queue[0]!.unpaid).toBeUndefined();
    expect(main.queue[0]!.unpaid).toBeUndefined();
    a.until(() => a.me.upgrades.weapons === 1 && main.kind === 'fortress', 4000);
  });
});
