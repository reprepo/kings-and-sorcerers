// Kaukainen tyhjä laiva, jonka arvioidaan jo ehtineen perille, kelpaa lautaksi (käyttäjän päätös 24.12.): viestinviejä etsii sen
// matkan varrelta ja määränpäästä. Ennen peli sanoi "Ei vapaata kuljetusalusta", kunnes laivasta kuultiin.
import { describe, expect, it } from 'vitest';
import { T, TPS, idx, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

const GOAL = { x: 66.5, y: 20.5 }, ISLE = { x: 67.5, y: 35.5 };
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const home = x >= 4 && x <= 28 && y >= 4 && y <= 36, isle = x >= 60 && x <= 74 && y >= 30 && y <= 40;
    t[idx(x, y)] = home || isle ? T.GRASS : T.WATER;
  }
};
/** Laiva lähti kotoa pisteeseen GOAL yhteyden ulkopuolelle, ja kaksi miekkamiestä jäi kotiin. */
function away(goals: Vec[] = [GOAL]): { a: Arena; ship: Unit; us: Unit[]; ids: number[] } {
  const a = arena('true', isles, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false }), k = a.me.king;
  k.x = k.post.x = 22.5; k.y = k.post.y = 20.5; a.run(2);
  for (let i = 0; i < 4; i++) a.put(0, 'messenger', 21.5, 17.5 + i);
  const ship = a.put(0, 'transportShip', 31.5, 20.5), us = [0, 1].map((i) => a.put(0, 'swordsman', 24.5, 19.5 + i)); a.run(2);
  goals.forEach((p, i) => a.command({ unitIds: [ship.id], points: [p], returnHome: false, append: i > 0 }));
  a.until(() => !a.b.ghosts.get(ship.id)!.live, 60 * TPS);
  return { a, ship, us, ids: us.map((u) => u.id) };
}
const said = (a: Arena, k: string): number => a.b.log.filter((l) => l.msg?.k === k).length;
const onIsle = (us: Unit[]): boolean => us.every((u) => !u.dead && !u.aboard && u.x > 59 && u.y > 29);

describe('perille ehtineeksi arvioitu laiva lautaksi', () => {
  it('laiva on määränpäässä: viejä vie käskyn, ja laiva kuljettaa joukot', () => {
    const { a, ship, us, ids } = away(); a.run(120 * TPS);
    expect(a.b.ghosts.get(ship.id)!.live).toBe(false);
    a.command({ unitIds: ids, points: [ISLE], ferry: true }); a.run(5);
    expect([said(a, 'ferryComing'), said(a, 'noFreeCarrier')]).toEqual([1, 0]);
    a.until(() => onIsle(us), 400 * TPS);
    expect(onIsle(us)).toBe(true);
  });
  it('laivan ei vielä arvioida ehtineen perille: sitä ei voi kutsua', () => {
    const { a, ids } = away(); a.run(5 * TPS);
    a.command({ unitIds: ids, points: [ISLE], ferry: true }); a.run(5);
    expect([said(a, 'ferryComing'), said(a, 'noFreeCarrier')]).toEqual([0, 1]);
  });
  it('laiva upposi matkalla: viejä lähtee turhaan, eivätkä joukot jää odottamaan loputtomiin', () => {
    const { a, ship, us, ids } = away(); ship.hp = 0; ship.dead = true; a.run(120 * TPS);
    a.command({ unitIds: ids, points: [ISLE], ferry: true }); a.run(5);
    expect(said(a, 'ferryComing')).toBe(1);
    a.until(() => said(a, 'courierLostUnits') > 0, 400 * TPS);
    expect(said(a, 'courierLostUnits')).toBe(1);
    a.until(() => us.every((u) => u.current?.kind !== 'board'), 600 * TPS);
    expect(us.every((u) => !u.dead && u.current?.kind !== 'board')).toBe(true);
  });
  it('laiva, joka jäi partioimaan, ei ole vapaa', () => {
    const { a, ship, ids } = away(); const g = a.b.ghosts.get(ship.id)!;
    expect(g.trip).not.toBeNull(); g.trip = { ...g.trip!, stop: { ...g.trip!.stop, patrol: true } }; a.run(120 * TPS);
    a.command({ unitIds: ids, points: [ISLE], ferry: true }); a.run(5);
    expect([said(a, 'ferryComing'), said(a, 'noFreeCarrier')]).toEqual([0, 1]);
  });
});
