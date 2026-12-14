import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { syncHoldings } from '../src/sim/belief';
import { canTrain, train } from '../src/sim/buildings';
import { MINI_RADIUS } from '../src/sim/data';
import { COMMAND_RADIUS, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const couriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger' && u.courier !== null);

describe('minikomentaja', () => {
  it('niitä saa olla yksi valmista päärakennusta kohti, ja ylimääräinen säilyy', () => {
    const a = arena();
    a.me.gold = a.me.wood = 5000;
    a.raise('farm', 8, 8); a.raise('farm', 8, 11);
    const main = a.w.buildings[0], ask = () => canTrain(a.w, 0, main.id, 'minicommander', a.b.resources.foodUsed);
    expect(ask()).toBe('requires');
    a.raise('barracks', 20, 20);
    expect(train(a.w, 0, main.id, 'minicommander', 0)).toBe('ok');
    syncHoldings(a.w, a.b);
    expect(ask()).toBe('limit');
    a.until(() => a.w.units.some((u) => u.kind === 'minicommander'), 1000);
    expect(ask()).toBe('limit');
    const second = a.raise('main', 40, 14);
    expect(ask()).toBe('ok');
    train(a.w, 0, second.id, 'minicommander', 0);
    a.until(() => a.w.units.filter((u) => u.kind === 'minicommander').length === 2, 1000);
    second.hp = 0;
    a.run(1);
    expect(a.w.units.filter((u) => u.kind === 'minicommander')).toHaveLength(2);
    expect(ask()).toBe('limit');
  });

  it('näkyy aina, valaisee, ja joukot 8 ruudun sisällä ovat yhteydessä', () => {
    const a = arena();
    const mini = a.put(0, 'minicommander', 60.5, 60.5);
    const near = a.put(0, 'worker', 60.5 + MINI_RADIUS - 0.3, 60.5), far = a.put(0, 'worker', 60.5 + MINI_RADIUS + 6.5, 60.5);
    a.run(1);
    expect([mini, near, far].map((u) => a.own(u)!.live)).toEqual([true, true, false]);
    expect(a.view().lights.some((l) => l.x === near.x)).toBe(true); // valaisee itse
    expect(a.view().commandAreas.map((c) => [c.x, c.r])).toEqual([[a.me.king.x, COMMAND_RADIUS], [60.5, MINI_RADIUS]]);
    a.command({ unitIds: [mini.id, near.id], points: [p(60.5, 70.5)] });
    expect(couriers(a)).toHaveLength(0);
    expect(mini.active !== null && near.active !== null).toBe(true);
    expect(mini.stance).toBe('whenAttacked');
  });

  it('viestinviejä lähtee lähimmän komentajan luota ja palaa lähimmän luo', () => {
    const a = arena();
    const mini = a.put(0, 'minicommander', 60.5, 40.5);
    a.put(0, 'messenger', 60.5, 40.5);
    const u = a.put(0, 'swordsman', 80.5, 40.5);
    a.command({ unitIds: [u.id], points: [p(80.5, 60.5)] });
    const [m] = couriers(a);
    expect(gap(m, mini)).toBeLessThan(0.1);
    expect(a.view().pending[0].from).toEqual(p(60.5, 40.5));
    let last = p(m.x, m.y);
    a.until(() => { if (couriers(a).length) last = p(m.x, m.y); return couriers(a).length === 0; });
    expect(gap(last, mini)).toBeLessThan(3.2);
    expect(a.texts()).toContain('Viestinviejä palasi: käsky meni perille.');
  });

  it('jos komentaja kaatuu, viestinviejä palaa kuninkaan luo eikä ottelu lopu', () => {
    const a = arena();
    const mini = a.put(0, 'minicommander', 50.5, 15.5);
    a.put(0, 'messenger', 50.5, 15.5);
    const u = a.put(0, 'swordsman', 70.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'none' });
    a.run(20);
    mini.hp = 0; mini.dead = true;
    a.run(1);
    expect(a.result).toBeNull();
    expect(a.texts()).toContain('Komentaja kaatui.');
    expect(a.view().commandAreas).toHaveLength(1);
    const [m] = couriers(a);
    a.until(() => couriers(a).length === 0);
    expect(gap(m, a.me.king)).toBeLessThan(3);
  });

  it('ei osaa rakentaa eikä hakea kultaa', () => {
    const a = arena('true', undefined, undefined, { mines: [{ x: 20, y: 15 }] });
    a.me.gold = a.me.wood = 1000;
    const mini = a.put(0, 'minicommander', 18.5, 18.5);
    a.command({ unitIds: [mini.id], kind: 'build', building: 'farm', points: [p(20, 20)] });
    a.command({ unitIds: [mini.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect([mini.build, mini.gather, mini.active]).toEqual([null, null, null]);
  });
});
