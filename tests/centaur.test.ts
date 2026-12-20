// Kentauri (UUDET_JOUKOT.md, luku 2): ampuu täydellä vauhdilla juostessaan ja väistää itse lähitaistelijoita.
import { describe, expect, it } from 'vitest';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { STATS, isSoldier } from '../src/sim/units';
import { TPS, type Stance, type UnitKind } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

function tell(a: Arena, u: Unit, spec: object): void {
  const chief = a.me.king, at = { x: chief.x, y: chief.y };
  chief.x = u.x; chief.y = u.y - 3;
  a.run(1);
  a.command({ unitIds: [u.id], ...spec });
  chief.x = at.x; chief.y = at.y;
}
const still = (a: Arena, kind: UnitKind, x: number, y: number): Unit => { const e = a.put(1, kind, x, y); e.stance = 'dontAttack'; e.rooted = true; return e; };
/** Vihollinen kulkee käskystä taistelematta. */
function walk(a: Arena, u: Unit, x: number, y: number): void {
  u.stance = 'dontAttack';
  receiveOrder(a.w, u, makeOrder(a.w, u.owner, { unitIds: [u.id], kind: 'move', points: [{ x, y }] }, [u], a.w.ground[u.team]));
}
/** Ratsastaa (30, 40) → (56, 40) vihollisen ohi. Palauttaa matkan keston ja vihollisen. */
function rideBy(stance: Stance, withFoe: boolean): { steps: number; foe: Unit | null; max: number } {
  const a = arena(), u = a.put(0, 'centaur', 30.5, 40.5);
  u.stance = stance;
  const foe = withFoe ? still(a, 'giant', 43.5, 43.5) : null, max = foe?.hp ?? 0;
  tell(a, u, { points: [{ x: 56.5, y: 40.5 }] });
  return { steps: a.until(() => !u.active, 1000), foe, max };
}

describe('ampuminen juostessa', () => {
  it('liikekäsky ei hidastu, ja kentauri ampuu ohi ratsastaessaan', () => {
    const free = rideBy('fireAtWill', false), shot = rideBy('fireAtWill', true);
    expect(shot.foe!.hp).toBeLessThan(shot.max);
    expect(shot.steps).toBe(free.steps);
  });

  it('tulitila ratkaisee: muut eivät ammu ohi, ja takaisin ammutaan vain lyöjää', () => {
    expect(rideBy('dontAttack', true)).toSatisfy((r: ReturnType<typeof rideBy>) => r.foe!.hp === r.max);
    expect(rideBy('whenAttacked', true)).toSatisfy((r: ReturnType<typeof rideBy>) => r.foe!.hp === r.max);
    const a = arena(), u = a.put(0, 'centaur', 30.5, 40.5), foe = a.put(1, 'archer', 38.5, 43.5), by = still(a, 'giant', 41.5, 38.5), hp = foe.hp, calm = by.hp;
    foe.rooted = true; u.stance = 'whenAttacked';
    tell(a, u, { points: [{ x: 56.5, y: 40.5 }] });
    a.until(() => !u.active, 1000);
    expect(foe.hp).toBeLessThan(hp);
    expect(by.hp).toBe(calm);
  });

  it('jousimies ei ammu liikekäskyn matkalla', () => {
    const a = arena(), u = a.put(0, 'archer', 30.5, 40.5), foe = still(a, 'giant', 43.5, 43.5), hp = foe.hp;
    tell(a, u, { points: [{ x: 50.5, y: 40.5 }] });
    a.until(() => !u.active, 1000);
    expect(foe.hp).toBe(hp);
  });

  it('pakenevan perässä ampuu pysähtymättä', () => {
    const a = arena(), u = a.put(0, 'centaur', 40.5, 40.5), prey = a.put(1, 'worker', 44.5, 40.5);
    prey.hp = 1000;
    walk(a, prey, 85.5, 40.5);
    tell(a, u, { kind: 'attack', targetId: prey.id, points: [{ x: prey.x, y: prey.y }] });
    a.run(10);
    let shots = 0, stops = 0, cool = u.cool;
    a.run(3.5 * TPS, () => { if (u.cool > cool) shots++; cool = u.cool; if (Math.hypot(u.x - u.px, u.y - u.py) < 0.01) stops++; });
    expect(shots).toBeGreaterThanOrEqual(2);
    expect(gap(u, prey)).toBeLessThanOrEqual(STATS.centaur.weapon!.range + 0.5);
    expect(stops).toBeLessThan(6);
  });

  it('näkymätön ei paljasta itseään ampumalla ohi', () => {
    const a = arena(), u = a.put(0, 'centaur', 30.5, 40.5), foe = still(a, 'giant', 40.5, 43.5), hp = foe.hp;
    u.cloakUntil = 1e6;
    tell(a, u, { points: [{ x: 50.5, y: 40.5 }] });
    a.until(() => !u.active, 1000);
    expect(foe.hp).toBe(hp);
  });
});

describe('väistö', () => {
  const chase = (kind: UnitKind, hold = false): { a: Arena; u: Unit; foe: Unit } => {
    const a = arena(), u = a.put(0, 'centaur', 48.5, 48.5), foe = a.put(1, kind, 52.5, 48.5);
    u.hold = hold;
    return { a, u, foe };
  };

  it('miekkamies ei saa kentauria kiinni, ja kentauri ampuu paetessaan', () => {
    const { a, u, foe } = chase('swordsman'), hp = u.hp, max = foe.hp;
    a.run(6 * TPS);
    expect(u.hp).toBe(hp);
    expect(foe.hp).toBeLessThan(max - 30);
  });

  it('hold position estää väistön', () => {
    const { a, u } = chase('swordsman', true), hp = u.hp;
    a.run(5 * TPS);
    expect(gap(u, { x: 48.5, y: 48.5 })).toBeLessThan(0.6);
    expect(u.hp).toBeLessThan(hp);
  });

  it('ratsuväki saa kentaurin kiinni avoimella', () => {
    const { a, u, foe } = chase('cavalry'), hp = u.hp;
    a.until(() => { // pelaaja ajaa kentauria takaa uusilla käskyillä, joten takaa-ajon raja ei katkaise hyökkäystä
      if (a.w.tick % TPS === 0) receiveOrder(a.w, foe, makeOrder(a.w, 1, { unitIds: [foe.id], kind: 'attack', targetId: u.id, points: [{ x: u.x, y: u.y }] }, [foe], a.w.ground[1]));
      return u.hp < hp;
    }, 12 * TPS);
    expect(foe.dead).toBe(false);
  });

  it('väistää muutakin lähitaistelijaa kuin omaa kohdettaan', () => {
    const a = arena(), u = a.put(0, 'centaur', 48.5, 48.5), target = still(a, 'archer', 44.5, 48.5);
    target.hp = 5000;
    a.until(() => u.target === target.id, 40);
    const foe = a.put(1, 'swordsman', 51.0, 48.5), hp = u.hp;
    a.run(2 * TPS);
    expect(u.hp).toBe(hp);
    expect(gap(u, foe)).toBeGreaterThan(STATS.swordsman.weapon!.range);
  });

  it('ei juokse pakoon ampujaa', () => {
    const a = arena(), u = a.put(0, 'centaur', 48.5, 48.5), foe = still(a, 'archer', 52.5, 48.5);
    foe.hp = 5000;
    a.run(4 * TPS);
    expect(gap(u, { x: 48.5, y: 48.5 })).toBeLessThan(0.3);
  });

  it('on sotilas ja tainnutettuna ei ammu eikä väistä', () => {
    expect(isSoldier('centaur')).toBe(true);
    const { a, u, foe } = chase('swordsman'), max = foe.hp;
    u.stunUntil = a.w.tick + 2 * TPS;
    a.run(2 * TPS - 1);
    expect(gap(u, { x: 48.5, y: 48.5 })).toBe(0);
    expect(foe.hp).toBe(max);
  });
});
