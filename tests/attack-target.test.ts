// Klikattu hyökkäyskohde: joukko käy juuri sen kimppuun eikä lähempien vihollisten tai rakennusten.
import { describe, expect, it } from 'vitest';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import type { Vec } from '../src/sim/types';
import { maxHpOf, type Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

/** Antaa käskyn suoraan, vaikka joukko on kaukana: lähetit testataan muualla. */
function tell(a: Arena, us: Unit[], spec: Parameters<Arena['command']>[0] | object): void {
  const chief = a.me.king, at = { x: chief.x, y: chief.y };
  chief.x = us[0].x; chief.y = us[0].y - 3;
  a.run(1);
  a.command({ unitIds: us.map((u) => u.id), ...spec });
  chief.x = at.x; chief.y = at.y;
}
const attack = (a: Arena, us: Unit[], t: { id: number } & Vec): void => tell(a, us, { kind: 'attack', points: [{ x: t.x, y: t.y }], targetId: t.id });
/** Vihollinen, joka ei itse hyökkää. */
const passive = (a: Arena, kind: Parameters<Arena['put']>[1], x: number, y: number): Unit => { const e = a.put(1, kind, x, y); e.stance = 'dontAttack'; return e; };
/** Vihollisen liikekäsky suoraan yksikölle. */
const flee = (a: Arena, u: Unit, to: Vec): void => receiveOrder(a.w, u, makeOrder(a.w, 1, { unitIds: [u.id], kind: 'move', points: [to] }, [u], a.w.ground[1].slice()));

describe('klikattu hyökkäyskohde', () => {
  it('jousiampuja klikattuna: lähemmät parakit jäävät rauhaan', () => {
    const a = arena();
    const us = [a.put(0, 'swordsman', 40.5, 40.5), a.put(0, 'swordsman', 40.5, 42.5), a.put(0, 'swordsman', 40.5, 38.5)];
    const barracks = a.raise('barracks', 47, 39, 1);
    const archer = passive(a, 'archer', 55.5, 40.5);
    const full = barracks.hp;
    attack(a, us, archer);
    a.run(10);
    flee(a, archer, { x: 52.5, y: 45.5 }); // kohde siirtyy parakkien viereen
    a.until(() => { expect(barracks.hp).toBe(full); return archer.dead; }, 2000);
  });

  it('pakeneva kohde: perässä pysytään alueen ja takaa-ajon rajan yli, eikä matkalla oleviin tartuta', () => {
    const a = arena();
    const us = [a.put(0, 'cavalry', 40.5, 40.5), a.put(0, 'cavalry', 40.5, 42.5)];
    const prey = passive(a, 'cavalry', 46.5, 40.5);
    const bystander = passive(a, 'swordsman', 52.5, 42.5);
    attack(a, us, prey);
    flee(a, prey, { x: 72.5, y: 40.5 });
    a.until(() => prey.dead, 2000);
    expect(prey.x).toBeGreaterThan(46.5 + 6 + 9);
    expect(bystander.hp).toBe(maxHpOf(a.w, bystander));
  });

  it('näkyvistä kadonnut kohde: mennään viimeiseen tunnettuun paikkaan eikä jatketa sokkona', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const archer = passive(a, 'archer', 47.5, 40.5);
    attack(a, [u], archer);
    a.run(5);
    archer.x = 75.5; archer.post = { x: 75.5, y: 40.5 }; // katoaa kerralla näkyvistä
    a.until(() => !u.active, 1500);
    expect(archer.hp).toBe(maxHpOf(a.w, archer));
    expect(u.x).toBeLessThan(55);
  });

  it('klikattu rakennus: miekkamiehet lyövät sitä eivätkä sen ympärillä olevia joukkoja', () => {
    const a = arena();
    const us = [a.put(0, 'swordsman', 40.5, 40.5), a.put(0, 'swordsman', 40.5, 42.5)];
    const barracks = a.raise('barracks', 52, 40, 1);
    const guards = [passive(a, 'swordsman', 50.5, 39.5), passive(a, 'spearman', 50.5, 43.5)];
    const full = barracks.hp;
    tell(a, us, { kind: 'attack', points: [{ x: 53.5, y: 41.5 }], targetId: barracks.id });
    a.until(() => barracks.hp < full - 100, 2000);
    for (const g of guards) expect(g.hp).toBe(maxHpOf(a.w, g));
  });

  it('kohteen kaaduttua taistellaan taas tavallisesti sen paikalla', () => {
    const a = arena();
    const us = [a.put(0, 'swordsman', 40.5, 40.5), a.put(0, 'swordsman', 40.5, 42.5)];
    const archer = passive(a, 'archer', 52.5, 40.5);
    archer.hp = 10;
    const other = passive(a, 'swordsman', 54.5, 42.5);
    attack(a, us, archer);
    a.until(() => archer.dead, 1500);
    expect(other.hp).toBe(maxHpOf(a.w, other));
    a.until(() => other.dead, 1500);
  });
});
