import { describe, expect, it } from 'vitest';
import { castNow } from '../src/sim/magic';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { maxHpOf, type Unit } from '../src/sim/world';
import { arena, DUEL, type Arena } from './arena';

const passive = (a: Arena, kind: 'cavalry' | 'swordsman', x: number, y: number): Unit => { const e = a.put(1, kind, x, y); e.stance = 'dontAttack'; return e; };
const order = (a: Arena, by: 0 | 1, u: Unit, spec: object): void =>
  receiveOrder(a.w, u, makeOrder(a.w, by, { unitIds: [u.id], points: [], kind: 'move', ...spec } as never, [u], a.w.ground[a.w.players[by].team].slice()));

describe('klikattu hyökkäyskohde hallitulla yksiköllä (harjoitusvihollinen)', () => {
  for (const [held, seats] of [[false, false], [true, false], [true, true]] as const) {
    it(`${held ? 'hallittu' : 'oma ratsuväki'}${seats ? ' (pelaajavihollinen)' : ''} ajaa klikattua pakenevaa kohdetta sivullisen ohi`, () => {
      const a = seats ? arena('true', undefined, undefined, { seats: DUEL }) : arena();
      const sorc = a.put(0, 'sorcerer', 36.5, 40.5); sorc.mana = 999; sorc.stance = 'dontAttack';
      let u: Unit;
      if (held) { u = a.put(1, 'cavalry', 40.5, 40.5); castNow(a.w, sorc, u, 'mindControl'); expect(u.master).toBe(0); }
      else u = a.put(0, 'cavalry', 40.5, 40.5);
      u.stance = 'fireAtWill';
      const prey = passive(a, 'cavalry', 46.5, 40.5);
      const bystander = passive(a, 'swordsman', 52.5, 42.5);
      a.run(2);
      order(a, 0, u, { kind: 'attack', points: [{ x: prey.x, y: prey.y }], targetId: prey.id });
      order(a, 1, prey, { kind: 'move', points: [{ x: 72.5, y: 40.5 }] });
      a.run(1500);
      expect(prey.dead).toBe(true);
      expect(bystander.hp).toBe(maxHpOf(a.w, bystander));
    });
  }
});
