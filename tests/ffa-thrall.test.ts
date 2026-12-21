// FFA: hallittu joukko, joka ei ole lyönyt omistajansa puolta, on kolmannelle osapuolelle koskematon, vaikka se lyö tätä.
import { describe, expect, it } from 'vitest';
import { castNow } from '../src/sim/magic';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { maxHpOf, type Unit } from '../src/sim/world';
import { arena, type Arena, type Seats } from './arena';

const FFA3: Seats = [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }, { team: 2, base: { x: 15.5, y: 80.5 } }];
const order = (a: Arena, by: number, u: Unit, spec: object): void =>
  receiveOrder(a.w, u, makeOrder(a.w, by as never, { unitIds: [u.id], points: [], kind: 'move', ...spec } as never, [u], a.w.ground[a.w.players[by].team].slice()));

describe('FFA: kolmas pelaaja ja hallittu yksikkö', () => {
  it('kolmas pelaaja puolustautuu sitä vastaan hyökkäävää hallittua vastaan', () => {
    const a = arena('true', undefined, undefined, { seats: FFA3 });
    // Pelaaja 1 kaappaa pelaajan 0 miekkamiehen.
    const sorc = a.put(1, 'sorcerer', 44.5, 40.5); sorc.mana = 999; sorc.stance = 'dontAttack';
    const x = a.put(0, 'swordsman', 40.5, 40.5);
    castNow(a.w, sorc, x, 'mindControl');
    sorc.x = sorc.px = 70.5; sorc.y = sorc.py = 20.5; // loitsija pois kolmannen tieltä
    expect(x.master).toBe(1);
    expect(x.thrall?.struck).toBe(false);
    // Pelaajan 2 miekkamies vieressä, tulitila fireAtWill.
    const z = a.put(2, 'swordsman', 40.5, 42.5);
    z.stance = 'fireAtWill';
    a.run(2);
    order(a, 1, x, { kind: 'attack', points: [{ x: z.x, y: z.y }], targetId: z.id });
    let hpWhileHeld = x.hp, zTargetedX = false;
    a.run(200, () => { if (x.thrall) { hpWhileHeld = x.hp; zTargetedX ||= z.target === x.id; } });
    expect(z.hp).toBeLessThan(maxHpOf(a.w, z)); // the thrall really attacked player 2
    expect(zTargetedX).toBe(true); // player 2 should fight back
    expect(hpWhileHeld).toBeLessThan(maxHpOf(a.w, x));
  });

  it('kolmas pelaaja voi käskeä hyökkäämään sen kimppuun', () => {
    const a = arena('true', undefined, undefined, { seats: FFA3 });
    const sorc = a.put(1, 'sorcerer', 44.5, 40.5); sorc.mana = 999; sorc.stance = 'dontAttack';
    const x = a.put(0, 'swordsman', 40.5, 40.5);
    castNow(a.w, sorc, x, 'mindControl');
    sorc.x = sorc.px = 70.5; sorc.y = sorc.py = 20.5; // loitsija pois kolmannen tieltä
    x.stance = 'dontAttack';
    const z = a.put(2, 'swordsman', 40.5, 43.5);
    z.stance = 'dontAttack';
    a.run(2);
    order(a, 2, z, { kind: 'attack', points: [{ x: x.x, y: x.y }], targetId: x.id });
    let hpWhileHeld = x.hp;
    a.run(200, () => { if (x.thrall) hpWhileHeld = x.hp; });
    expect(hpWhileHeld).toBeLessThan(maxHpOf(a.w, x));
  });
});
