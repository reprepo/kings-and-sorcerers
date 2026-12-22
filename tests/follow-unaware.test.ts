// Kaukaisen joukon kuolema tai hallintaan otto ei saa näkyä siitä, että sitä seuraavat tai sen kyytiin menevät joukot pysähtyvät.
import { expect, it } from 'vitest';
import { castNow } from '../src/sim/magic';
import { TPS } from '../src/sim/types';
import { arena, gap } from './arena';

for (const kind of ['follow', 'board'] as const) for (const fate of ['kuolee', 'kaapataan'] as const) {
  it(`${kind}: kaukainen kohde ${fate}, joukko kävelee yhä viimeiseen tiedettyyn paikkaan`, () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const target = a.put(0, kind === 'board' ? 'airTransport' : 'swordsman', 60.5, 20.5), u = a.put(0, 'swordsman', 21.5, 17.5);
    target.stance = u.stance = 'dontAttack';
    a.run(3);
    expect(a.own(target)?.live).toBe(false);
    a.command({ unitIds: [u.id], kind, targetId: target.id, points: [{ x: target.x, y: target.y }] });
    a.run(20);
    if (fate === 'kuolee') { target.hp = 0; target.dead = true; } else {
      const z = a.put(1, 'sorcerer', 62.5, 22.5);
      z.stance = 'dontAttack'; z.mana = 100;
      castNow(a.w, z, target, 'mindControl');
      expect(target.thrall).not.toBeNull();
      target.stance = z.stance;
    }
    const from = u.x;
    a.run(10 * TPS);
    expect(u.x).toBeGreaterThan(from + 8);
    a.until(() => !u.current && !u.goal && u.followId === 0, 90 * TPS); // perillä luovuttaa
    expect(gap(u, { x: 60.5, y: 20.5 })).toBeLessThan(12);
  }, 60_000);
}
