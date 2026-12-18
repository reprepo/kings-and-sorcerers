// Partio (BAR Patrol) ja BAR-tyylinen tulitila + paikan pitäminen.
import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../src/net/protocol';
import { STATS } from '../src/sim/units';
import { TPS, idx, T, type OwnView, type UnitKind, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { fireStateOf, nextHold, nextStance, summarize } from '../src/ui/logic';
import { buildSpecs, stepLabel } from '../src/ui/queue';
import { arena, gap, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const target = (a: Arena, kind: UnitKind, x: number, y: number): Unit => { const u = a.put(1, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; u.hp = 1e6; return u; };

/** Ajaa ja kirjaa järjestyksessä, missä pisteissä yksikkö kävi (lähempänä kuin r). */
function visits(a: Arena, u: Unit, spots: Vec[], steps: number, r = 1.5): number[] {
  const out: number[] = [];
  a.run(steps, () => {
    const i = spots.findIndex((s) => gap(u, s) < r);
    if (i >= 0 && out.at(-1) !== i) out.push(i);
  });
  return out;
}

describe('partio', () => {
  it('kulkee edestakaisin lähtöpaikan ja kohdan välillä loputtomasti', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'move', points: [p(27.5, 18.5)], patrol: true });
    const seen = visits(a, u, [p(20.5, 18.5), p(27.5, 18.5)], 40 * TPS);
    expect(seen.slice(0, 5)).toEqual([0, 1, 0, 1, 0]);
    expect(u.current?.patrol).toBe(true);
  });

  it('Shift-pisteet muodostavat kierroksen kaikkien pisteiden kautta', () => {
    const a = arena();
    const u = a.put(0, 'archer', 20.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'move', points: [p(26.5, 18.5)], patrol: true, then: [{ kind: 'move', points: [p(26.5, 24.5)], strength: 1, patrol: true }] });
    const seen = visits(a, u, [p(20.5, 18.5), p(26.5, 18.5), p(26.5, 24.5)], 60 * TPS);
    expect(seen.slice(0, 7)).toEqual([0, 1, 2, 0, 1, 2, 0]);
    // Pelaaja näkee partion: jonossa on partiovaiheita ja reitillä partiopisteet.
    expect(a.own(u)!.queue.some((q) => q.patrol)).toBe(true);
    expect(a.view().routes.find((r) => r.unitIds.includes(u.id))!.stops.filter((s) => s.patrol).length).toBe(3);
  });

  it('jo partioivalle Shiftillä lisätty piste liittyy kierrokseen ilman uutta paluuta', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'move', points: [p(26.5, 18.5)], patrol: true });
    a.run(5);
    a.command({ unitIds: [u.id], kind: 'move', points: [p(26.5, 24.5)], patrol: true, append: true });
    const steps = [u.current!, ...u.queue];
    expect(steps.every((s) => s.patrol)).toBe(true);
    expect(steps).toHaveLength(3); // meno, paluu ja uusi piste
  });

  it('taistelee matkalla tulitilan mukaan ja palaa sitten reitille', () => {
    const run = (stance: 'fireAtWill' | 'dontAttack'): { hit: boolean; patrolling: boolean; back: boolean } => {
      const a = arena();
      const u = a.put(0, 'swordsman', 20.5, 18.5);
      u.stance = stance;
      const foe = a.put(1, 'worker', 24.5, 20.5);
      foe.rooted = true; foe.stance = 'dontAttack';
      a.command({ unitIds: [u.id], kind: 'move', points: [p(28.5, 18.5)], patrol: true });
      a.run(15 * TPS);
      const back = visits(a, u, [p(20.5, 18.5), p(28.5, 18.5)], 25 * TPS).length >= 2;
      return { hit: foe.dead || foe.hp < STATS.worker.hp, patrolling: !!u.current?.patrol, back };
    };
    const fire = run('fireAtWill'), hold = run('dontAttack');
    expect(fire).toEqual({ hit: true, patrolling: true, back: true });
    expect(hold.hit).toBe(false);
    expect(hold.patrolling).toBe(true);
  });

  it('seis ja uusi käsky ilman Shiftiä lopettavat partion', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5), v = a.put(0, 'swordsman', 20.5, 19.5);
    a.command({ unitIds: [u.id, v.id], kind: 'move', points: [p(27.5, 18.5)], patrol: true });
    a.run(10);
    a.command({ unitIds: [u.id], kind: 'stop' });
    a.command({ unitIds: [v.id], kind: 'move', points: [p(22.5, 22.5)] });
    a.run(15 * TPS);
    expect([u.current, u.queue.length]).toEqual([null, 0]);
    expect([v.current, v.queue.length]).toEqual([null, 0]);
    expect(gap(v, p(22.5, 22.5))).toBeLessThan(1.5);
  });

  it('tulitilan vaihto ei katkaise partiota', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'move', points: [p(27.5, 18.5)], patrol: true });
    a.run(10);
    a.command({ unitIds: [u.id], kind: 'none', stance: 'whenAttacked', hold: true });
    a.run(10);
    expect([u.stance, u.hold, !!u.current?.patrol]).toEqual(['whenAttacked', true, true]);
  });

  it('partioiva työläinen korjaa reitin varrella vaurioituneen rakennuksen ja jatkaa partiota', () => {
    const a = arena();
    a.me.gold = a.me.wood = 2000;
    const farm = a.raise('farm', 24, 20);
    farm.hp = farm.maxHp - 80;
    const w = a.put(0, 'worker', 20.5, 18.5);
    a.command({ unitIds: [w.id], kind: 'move', points: [p(30.5, 18.5)], patrol: true });
    a.until(() => farm.hp >= farm.maxHp, 60 * TPS);
    a.until(() => !!w.current?.patrol && w.active !== null, 10 * TPS);
    expect(visits(a, w, [p(20.5, 18.5), p(30.5, 18.5)], 30 * TPS).length).toBeGreaterThanOrEqual(2);
  });

  it('lentävät partioivat myös', () => {
    const a = arena();
    const f = a.put(0, 'fighter', 20.5, 18.5);
    a.command({ unitIds: [f.id], kind: 'move', points: [p(28.5, 22.5)], patrol: true });
    expect(visits(a, f, [p(20.5, 18.5), p(28.5, 22.5)], 30 * TPS).slice(0, 3)).toEqual([0, 1, 0]);
  });

  it('laivat partioivat vedessä', () => {
    const sea = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER; };
    const a = arena('true', sea, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
    const k = a.me.king;
    Object.assign(k, { x: 43.5, y: 30.5, px: 43.5, py: 30.5 }); k.post = { x: 43.5, y: 30.5 }; k.stance = 'dontAttack';
    a.run(1);
    const ship = a.put(0, 'fighterShip', 50.5, 26.5);
    a.command({ unitIds: [ship.id], kind: 'move', points: [p(50.5, 36.5)], patrol: true });
    expect(visits(a, ship, [p(50.5, 26.5), p(50.5, 36.5)], 60 * TPS, 2).slice(0, 3)).toEqual([0, 1, 0]);
  });

  it('kaukaiselle joukolle partiokäsky menee viestinviejän mukana', () => {
    const a = arena();
    a.put(0, 'messenger', 18.5, 16.5);
    const u = a.put(0, 'swordsman', 50.5, 50.5);
    a.run(1);
    expect(a.own(u)!.live).toBe(false);
    a.command({ unitIds: [u.id], kind: 'move', points: [p(56.5, 50.5)], patrol: true });
    a.until(() => !!u.current?.patrol, 120 * TPS);
    expect(visits(a, u, [p(50.5, 50.5), p(56.5, 50.5)], 30 * TPS).length).toBeGreaterThanOrEqual(2);
  });

  it('käyttöliittymä rakentaa partiokäskyn ja protokolla hyväksyy sen', () => {
    const own = [{ id: 1, kind: 'worker', thrall: null, live: true } as unknown as OwnView, { id: 2, kind: 'archer', thrall: null, live: true } as unknown as OwnView];
    const specs = buildSpecs(own, [{ intent: { type: 'patrol', at: p(10.5, 10.5) }, strength: 1 }, { intent: { type: 'patrol', at: p(14.5, 10.5) }, strength: 1 }], false);
    expect(specs).toHaveLength(1);
    expect(specs[0]).toMatchObject({ unitIds: [1, 2], kind: 'move', patrol: true, then: [{ kind: 'move', patrol: true }] });
    expect(stepLabel({ type: 'patrol', at: p(1, 1) })).toMatch(/Patrol|Partioi/);
    const parsed = parseClientMessage(JSON.stringify({ t: 'cmd', spec: specs[0] }));
    expect(parsed).toMatchObject({ spec: { patrol: true, then: [{ patrol: true }] } });
  });
});

describe('tulitila ja paikan pitäminen (BAR)', () => {
  const unit = (id: number, kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
    id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'fireAtWill', hold: false,
    fight: false, returnHome: false, repeat: false, job: null, carrying: null, followId: null, live: true, seenAt: 0, missing: false, awaiting: false,
    queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
  });

  it('nappi kiertää tilat eteen- ja taaksepäin, ja sekavalinta näkyy omana tilanaan', () => {
    const all = [unit(1, 'swordsman'), unit(2, 'archer')];
    expect(fireStateOf(all, new Map())).toBe('fireAtWill');
    expect(nextStance(all, new Map(), 1)).toBe('dontAttack'); // palkin oikeasta päästä kierretään alkuun
    expect(nextStance(all, new Map(), -1)).toBe('whenAttacked');
    expect(nextStance([unit(1, 'archer', { stance: 'dontAttack' })], new Map(), 1)).toBe('whenAttacked');
    const mixed = [unit(1, 'swordsman', { stance: 'dontAttack' }), unit(2, 'archer'), unit(3, 'worker', { stance: 'dontAttack' })];
    expect(fireStateOf(mixed, new Map())).toBe('mixed');
    expect(summarize(mixed).fireState).toBe('mixed');
    expect(fireStateOf(mixed, new Map([[2, { stance: 'dontAttack' }]]))).toBe('dontAttack'); // matkalla oleva pyyntö lasketaan
    expect(fireStateOf([unit(3, 'worker')], new Map())).toBeNull();
  });

  it('paikan pitäminen on erillinen kytkin', () => {
    const all = [unit(1, 'swordsman', { hold: true }), unit(2, 'archer')];
    expect(summarize(all).hold).toMatchObject({ count: 1, tally: 'some' });
    expect(nextHold(all, new Map())).toBe(true);
    expect(nextHold(all, new Map([[2, { hold: true }]]))).toBe(false);
  });

  it('puolustautuva ja paikkansa pitävä lyö takaisin vain kantamalla eikä lähde ampujan perään', () => {
    const moved = (hold: boolean): number => {
      const a = arena();
      const u = a.put(0, 'swordsman', 20.5, 20.5), archer = a.put(1, 'archer', 25.3, 20.5);
      u.stance = 'whenAttacked'; u.hold = hold; u.hp = 1e6; archer.rooted = true; archer.hp = 1e6;
      let far = 0;
      a.run(6 * TPS, () => { far = Math.max(far, gap(u, p(20.5, 20.5))); });
      expect(u.hp).toBeLessThan(1e6);
      return far;
    };
    expect(moved(true)).toBeLessThan(0.3);
    expect(moved(false)).toBeGreaterThan(2);
  });

  it('paikkansa pitävä ampuu kantamalla olevaa tulitilasta riippumatta, mutta "älä hyökkää" ei ammu', () => {
    const shoots = (stance: 'fireAtWill' | 'dontAttack'): boolean => {
      const a = arena();
      const u = a.put(0, 'archer', 20.5, 20.5);
      u.stance = stance; u.hold = true;
      const foe = target(a, 'swordsman', 20.5 + STATS.archer.range - 1, 20.5);
      a.run(4 * TPS);
      expect(gap(u, p(20.5, 20.5))).toBeLessThan(0.3);
      return foe.hp < 1e6;
    };
    expect(shoots('fireAtWill')).toBe(true);
    expect(shoots('dontAttack')).toBe(false);
  });
});
