import { describe, expect, it } from 'vitest';
import { TPS } from '../src/sim/types';
import { arena, DUEL } from './arena';

describe('purku ja korjaus', () => {
  it('peruttu purku ei estä partioivaa työläistä korjaamasta', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false });
    a.me.gold = a.me.wood = 2000;
    const farm = a.raise('farm', 30, 30);
    const w = a.put(0, 'worker', 33.5, 33.5);
    a.command({ unitIds: [w.id], kind: 'dismantle', points: [], buildingId: farm.id });
    a.until(() => (farm.dismantle ?? 0) > 0.05, 60 * TPS);
    a.command({ unitIds: [w.id], kind: 'stop', points: [] }); // peru purku
    a.run(10);
    farm.hp = farm.maxHp * 0.5;
    // partioi rakennuksen vierellä
    a.command({ unitIds: [w.id], kind: 'move', points: [{ x: 29.5, y: 33.5 }, { x: 34.5, y: 33.5 }], patrol: true });
    a.run(60 * TPS);
    expect(farm.hp).toBeGreaterThan(farm.maxHp * 0.5);
  });
  it('partioiva työläinen korjaa vaurioituneen rakennuksen', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false });
    a.me.gold = a.me.wood = 2000;
    const farm = a.raise('farm', 30, 30);
    const w = a.put(0, 'worker', 33.5, 33.5);
    farm.hp = farm.maxHp * 0.5;
    a.command({ unitIds: [w.id], kind: 'move', points: [{ x: 29.5, y: 33.5 }, { x: 34.5, y: 33.5 }], patrol: true });
    a.run(60 * TPS);
    expect(farm.hp).toBeGreaterThan(farm.maxHp * 0.5);
  });
  it('itsestään korjaava ei tuhlaa rahaa purettavaan rakennukseen', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false });
    a.me.gold = a.me.wood = 2000;
    const farm = a.raise('farm', 30, 30);
    farm.hp = farm.maxHp * 0.3;
    const d = a.put(0, 'worker', 33.5, 33.5);
    const r = a.put(0, 'worker', 27.5, 33.5); r.autocast = { ...r.autocast, repair: true };
    const gold = a.me.gold;
    a.command({ unitIds: [d.id], kind: 'dismantle', points: [], buildingId: farm.id });
    a.until(() => !a.w.buildings.includes(farm), 200 * TPS);
    expect(a.me.gold).toBe(gold);
  });
});
