// Työläinen (kirves) ja vakooja (tikari) lyövät vain hyökkäyskäskystä. Muuten ne käyttäytyvät kuin aseettomat.
import { describe, expect, it } from 'vitest';
import { DAY_TICKS } from '../src/sim/data';
import type { OwnView, UnitKind } from '../src/sim/types';
import { STATS, canAttack, isArmed, isSoldier } from '../src/sim/units';
import { looksArmed, noticeable } from '../src/sim/weapons';
import { maxHpOf, type Unit } from '../src/sim/world';
import { attacksOnClick, buildCommand, recipients, summarize } from '../src/ui/logic';
import { BUILD_KEYS, COMBAT_KEYS } from '../src/ui/hotkeys';
import { arena, type Arena } from './arena';

const NEAR = { x: 18.5, y: 18.5 };
const OUT = { x: 22.5, y: 15.5 }; // kauempana kuninkaasta
const dummy = (a: Arena, kind: UnitKind, x: number, y: number): Unit => { const e = a.put(1, kind, x, y); e.stance = 'dontAttack'; return e; };
const hurt = (a: Arena, u: Unit): boolean => u.hp < maxHpOf(a.w, u);

describe('hyökkäys vain käskystä: simulaatio', () => {
  it.each(['worker', 'spy'] as const)('%s ei lyö itse, mutta lyö käskystä', (kind) => {
    const a = arena(), u = a.put(0, kind, NEAR.x, NEAR.y), foe = dummy(a, 'scout', NEAR.x + 1, NEAR.y);
    foe.hold = true;
    a.run(60);
    expect(hurt(a, foe)).toBe(false);
    a.command({ unitIds: [u.id], kind: 'attack', points: [{ x: foe.x, y: foe.y }], targetId: foe.id });
    a.until(() => hurt(a, foe), 200);
    expect(maxHpOf(a.w, foe) - foe.hp).toBeLessThanOrEqual(6);
  });

  it('työläinen tappaa kohteen, lopettaa hyökkäyksen eikä jatka itse seuraavaan', () => {
    const a = arena(), u = a.put(0, 'worker', NEAR.x, NEAR.y), foe = dummy(a, 'worker', NEAR.x + 2, NEAR.y);
    a.command({ unitIds: [u.id], kind: 'attack', points: [{ x: foe.x, y: foe.y }], targetId: foe.id });
    a.until(() => foe.dead, 1500);
    a.until(() => !u.current && !u.active, 200);
    const next = dummy(a, 'worker', u.x + 1, u.y);
    a.run(80);
    expect(hurt(a, next)).toBe(false);
  });

  it('työläinen hyökkää rakennukseen ja alueelle', () => {
    const a = arena(), u = a.put(0, 'worker', NEAR.x, NEAR.y), farm = a.raise('farm', 22, 18, 1), full = farm.hp;
    a.command({ unitIds: [u.id], kind: 'attack', points: [{ x: 23, y: 19 }], targetId: farm.id });
    a.until(() => farm.hp < full, 400);
    const b = arena(), v = b.put(0, 'worker', NEAR.x, NEAR.y), foe = dummy(b, 'worker', NEAR.x + 4, NEAR.y);
    b.command({ unitIds: [v.id], kind: 'attack', points: [{ x: foe.x, y: foe.y }], areaRadius: 4 });
    b.until(() => hurt(b, foe), 400);
  });

  it('hyökkäävä työläinen ei pakene lyötynä, mutta joutilas pakenee', () => {
    const struck = (a: Arena, u: Unit, foe: Unit): void => a.run(40, () => { u.attacker = foe.id; u.attackedAt = a.w.tick; });
    const a = arena(), u = a.put(0, 'worker', OUT.x, OUT.y), foe = dummy(a, 'giant', OUT.x + 1, OUT.y);
    a.command({ unitIds: [u.id], kind: 'attack', points: [{ x: foe.x, y: foe.y }], targetId: foe.id });
    struck(a, u, foe);
    expect(u.fleeUntil).toBe(0);
    expect(hurt(a, foe)).toBe(true);
    const b = arena(), w = b.put(0, 'worker', OUT.x, OUT.y);
    struck(b, w, dummy(b, 'giant', OUT.x + 1, OUT.y));
    expect(w.fleeUntil).toBeGreaterThan(0);
  });

  it('lyönti paljastaa vakoojan päivällä ja yöllä', () => {
    for (const night of [false, true]) {
      const a = arena('true', undefined, undefined, { faction: 'noble' }), spy = a.put(0, 'spy', NEAR.x, NEAR.y), foe = dummy(a, 'giant', NEAR.x + 1, NEAR.y);
      if (night) { a.w.tick = DAY_TICKS + 10; a.run(1); }
      expect(a.w.climate.isNight).toBe(night);
      a.run(5);
      expect(noticeable(a.w, spy)).toBe(false);
      a.command({ unitIds: [spy.id], kind: 'attack', points: [{ x: foe.x, y: foe.y }], targetId: foe.id });
      a.until(() => hurt(a, foe), 200);
      expect(noticeable(a.w, spy)).toBe(true);
    }
  });

  it('eivät ole sotilaita eivätkä näytä aseistetuilta', () => {
    const a = arena();
    for (const k of ['worker', 'spy'] as const) {
      expect(STATS[k].weapon).not.toBeNull();
      expect([canAttack(k), isArmed(k), isSoldier(k), looksArmed(a.put(0, k, 20.5, 20.5))]).toEqual([true, false, false, false]);
    }
    for (const k of ['scout', 'messenger', 'pigeon', 'apprentice', 'decoy', 'submarine', 'minelayer', 'airTransport'] as const) expect(canAttack(k), k).toBe(false);
  });
});

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'dontAttack', hold: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});
const kindsOf = (us: OwnView[]): UnitKind[] => us.map((u) => u.kind);

describe('hyökkäys vain käskystä: käyttöliittymä', () => {
  it('työläinen lähtee sotilaiden mukaan, vakooja vain ilman niitä, tiedustelija ei koskaan', () => {
    expect(kindsOf(recipients([unit('swordsman'), unit('worker'), unit('spy'), unit('scout')], 'attack'))).toEqual(['swordsman', 'worker']);
    expect(kindsOf(recipients([unit('spy'), unit('scout'), unit('messenger')], 'attack'))).toEqual(['spy']);
  });
  it('käytöstila ja paikan pitäminen eivät koske niitä, eikä paikan pitäminen kuljetuslaivaa', () => {
    expect(recipients([unit('worker'), unit('spy')], 'stance')).toEqual([]);
    expect(summarize([unit('worker'), unit('spy')]).armed).toBe(0);
    expect(summarize([unit('transportShip')])).toMatchObject({ armed: 1, hold: { of: 0 } });
    expect(buildCommand([unit('transportShip')], { type: 'hold', on: true })).toBeNull();
  });
  it('klikkaus viholliseen: työläinen hyökkää, vakooja ei', () => {
    expect([attacksOnClick('worker'), attacksOnClick('swordsman'), attacksOnClick('spy'), attacksOnClick('scout')]).toEqual([true, true, false, false]);
  });
  it('A on hyökkäys myös työläisillä, joten mikään työläisen rakennus ei käytä sitä', () => {
    expect(Object.entries(BUILD_KEYS).filter(([k, v]) => v === COMBAT_KEYS.attack && k !== 'castle')).toEqual([]);
  });
});
