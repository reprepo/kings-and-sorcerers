// Työläisen ja kuninkaan automaattikorjaus (UUDET_JOUKOT.md, luku 6).
import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../src/net/protocol';
import { AUTO_REPAIR, autoUnlocked } from '../src/sim/data';
import { seaPermissions } from '../src/sim/tutorial-sea';
import { basicStep, permissionsForStep } from '../src/sim/tutorial';
import { T, TPS, idx, type PlayerId } from '../src/sim/types';
import { jobOf, type Building, type Unit } from '../src/sim/world';
import { mineWorkers } from '../src/sim/workers';
import { autocastOf, buildCommand, nextAutocast } from '../src/ui/logic';
import { DUEL, FOUR, arena, gap, type Arena } from './arena';

const duel = (shape?: (t: Uint8Array) => void, mines?: { x: number; y: number; gold: number }[]): Arena => {
  const a = arena('true', shape, undefined, { seats: DUEL, seasons: false, dayNight: false, ...(mines ? { mines } : {}) });
  a.me.gold = a.me.wood = 1000;
  for (const k of [a.me.king, a.foe.king]) k.stance = 'dontAttack';
  return a;
};
const auto = (u: Unit): Unit => { u.autocast = { ...u.autocast, repair: true }; return u; };
const worker = (a: Arena, x: number, y: number, by: PlayerId = 0): Unit => auto(a.put(by, 'worker', x, y));
/** Vaurioitunut rakennus. */
const hurt = (a: Arena, x: number, y: number, share = 0.9): Building => { const b = a.raise('farm', x, y); b.hp = b.maxHp * share; return b; };
const whole = (b: Building): boolean => b.hp === b.maxHp;

describe('työläisen automaattikorjaus', () => {
  it('joutilas korjaa, palaa paikalleen ja maksaa, mutta pois päältä ei tee mitään', () => {
    const a = duel(), u = worker(a, 30.5, 30.5), b = hurt(a, 36, 30, 0.5);
    a.until(() => whole(b), 60 * TPS);
    expect(a.me.gold + a.me.wood).toBeLessThan(2000);
    a.until(() => gap(u, { x: 30.5, y: 30.5 }) < 1.6, 20 * TPS);
    expect(jobOf(u)).toBeNull();
    u.autocast = { ...u.autocast, repair: false };
    b.hp = 10;
    a.run(10 * TPS);
    expect(b.hp).toBe(10);
  });

  it('lähtee 10 ruudun päästä, ei kauempaa, ja laskee matkan omalta paikaltaan', () => {
    const a = duel(), u = worker(a, 30.5, 30.5), near = hurt(a, 40, 30), far = hurt(a, 48, 30); // kaukainen on lähellä läheistä
    a.until(() => whole(near), 60 * TPS);
    a.run(20 * TPS);
    expect(whole(far)).toBe(false);
    expect(gap(u, { x: 30.5, y: 30.5 })).toBeLessThan(1.6);
  });

  it('keskeyttää keruun, pitää paikkansa kaivoksella ja palaa samaan keruuseen', () => {
    const a = duel(undefined, [{ x: 20, y: 22, gold: 5000 }]), u = worker(a, 22.5, 20.5);
    a.command({ unitIds: [u.id], kind: 'gather', resource: 'gold', points: [{ x: 20.5, y: 22.5 }] });
    a.until(() => u.gather !== null && u.active === null && u.carrying === null && u.worked > 5, 30 * TPS);
    const tile = u.gather!.tile, b = hurt(a, 24, 24);
    a.until(() => jobOf(u) === 'repair', 3 * TPS);
    expect(mineWorkers(a.w, tile)).toBe(1);
    a.until(() => whole(b), 60 * TPS);
    const gold = a.me.gold;
    a.until(() => a.me.gold > gold, 60 * TPS);
    expect(u.gather).toMatchObject({ kind: 'gold', tile });
  });

  it('pelaajan käskyt ja rakentaminen menevät edelle, ja käsky katkaisee korjauksen', () => {
    const a = duel(), u = worker(a, 24.5, 20.5), b = hurt(a, 27, 20, 0.2);
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 24.5, y: 10.5 }] });
    a.run(2 * TPS);
    expect([u.build, u.current?.kind]).toEqual([null, 'move']);
    a.until(() => jobOf(u) === 'repair', 60 * TPS);
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 20.5, y: 22.5 }] });
    expect([jobOf(u), u.active?.dest]).toEqual([null, { x: 20.5, y: 22.5 }]);
    a.until(() => jobOf(u) === 'repair', 60 * TPS);
    a.command({ unitIds: [u.id], kind: 'none', autocast: { spell: 'repair', on: false } });
    a.run(2);
    expect([jobOf(u), whole(b)]).toEqual([null, false]);
  });

  it('korjaa oman koneen, mutta ei vihollisen eikä liittolaisen', () => {
    const a = duel(), u = worker(a, 30.5, 30.5), c = a.put(0, 'catapult', 34.5, 30.5), foe = a.put(1, 'flyingWagon', 30.5, 36.5);
    c.hp = c.hp - 30; foe.hp -= 20;
    const hp = foe.hp;
    a.until(() => a.own(c)!.hp === a.own(c)!.maxHp, 60 * TPS);
    expect(foe.hp).toBe(hp);
    expect(gap(u, c)).toBeLessThan(5);

    const b = arena('true', undefined, undefined, { seats: FOUR, seasons: false, dayNight: false });
    b.me.gold = b.me.wood = 1000;
    worker(b, 30.5, 30.5);
    const ally = b.put(2, 'catapult', 33.5, 30.5);
    ally.hp -= 30;
    const was = ally.hp;
    b.run(10 * TPS);
    expect(ally.hp).toBe(was);
  });

  it('ei aloita, jos kultaa tai puuta on alle 100', () => {
    const a = duel(), b = hurt(a, 33, 30);
    worker(a, 30.5, 30.5);
    a.me.wood = AUTO_REPAIR.reserve - 1;
    a.run(5 * TPS);
    expect(b.hp).toBe(b.maxHp * 0.9);
    a.me.wood = AUTO_REPAIR.reserve;
    a.until(() => whole(b), 60 * TPS);
  });

  it('samaan kohteeseen lähtee enintään kolme', () => {
    const a = duel(), us = Array.from({ length: 6 }, (_, i) => worker(a, 28.5 + i, 34.5));
    hurt(a, 30, 29, 0.1);
    let most = 0;
    a.run(10 * TPS, () => { most = Math.max(most, us.filter((u) => jobOf(u) === 'repair').length); });
    expect(most).toBe(AUTO_REPAIR.crew);
  });

  it('odottaa, kunnes kohteen luona ei näy vihollisia', () => {
    const a = duel(), u = worker(a, 30.5, 30.5), b = hurt(a, 38, 30, 0.5), foe = a.put(1, 'swordsman', 45.5, 31.5);
    foe.stance = 'dontAttack'; foe.hold = true;
    a.run(10 * TPS);
    expect([b.hp, jobOf(u)]).toEqual([b.maxHp * 0.5, null]);
    foe.dead = true; foe.hp = 0;
    a.until(() => jobOf(u) === 'repair', 10 * TPS);
    a.until(() => b.hp > b.maxHp * 0.5, 20 * TPS);
    const late = a.put(1, 'swordsman', 45.5, 31.5);
    late.stance = 'dontAttack'; late.hold = true;
    a.until(() => jobOf(u) !== 'repair', TPS);
  });

  it('ei lähde joen yli pitkää kiertoa eikä valita siitä', () => {
    const a = duel((t) => { for (let y = 0; y < 96; y++) for (let x = 33; x < 36; x++) t[idx(x, y)] = T.WATER; });
    const u = worker(a, 30.5, 30.5), b = hurt(a, 37, 30);
    const logs = a.texts().length;
    a.run(30 * TPS);
    expect([whole(b), a.texts().length]).toEqual([false, logs]);
    expect(gap(u, { x: 30.5, y: 30.5 })).toBeLessThan(0.5);
  });
});

describe('kuninkaan automaattikorjaus', () => {
  it('korjaa 6 ruudun päästä ja palaa paikalleen', () => {
    const a = duel(), k = auto(a.me.king), at = { x: k.x, y: k.y }, near = hurt(a, 22, 15), far = hurt(a, 25, 22);
    a.until(() => whole(near), 60 * TPS);
    a.run(10 * TPS);
    expect(whole(far)).toBe(false);
    expect(gap(k, at)).toBeLessThan(1.6);
  });

  it('odottaa, kun tukikohdan lähellä on havaittu vihollisia, vaikka kohde itse olisi rauhassa', () => {
    const a = duel(), k = auto(a.me.king), w = worker(a, 22.5, 19.5), b = hurt(a, 21, 15, 0.5);
    a.raise('scoutTower', 15, 30);
    const foe = a.put(1, 'swordsman', 15.5, 36.5);
    foe.stance = 'dontAttack'; foe.hold = true; foe.rooted = true;
    expect(gap(foe, { x: 22, y: 16 })).toBeGreaterThan(AUTO_REPAIR.kingDanger * 2);
    a.until(() => b.hp > b.maxHp * 0.5, 20 * TPS); // työläinen korjaa, kuningas ei
    expect([jobOf(w), jobOf(k)]).toEqual(['repair', null]);
    w.dead = true; w.hp = 0;
    a.run(10 * TPS);
    expect(jobOf(k)).toBeNull();
    foe.dead = true; foe.hp = 0;
    a.until(() => jobOf(k) === 'repair', 8 * TPS);
    // Uhka ilmestyy kesken työn: kuningas lopettaa.
    const late = a.put(1, 'swordsman', 15.5, 36.5);
    late.stance = 'dontAttack'; late.rooted = true;
    a.until(() => jobOf(k) === null, TPS);
    a.run(5 * TPS);
    expect(jobOf(k)).toBeNull();
  });
});

it('tila kytkeytyy työläisille ja kuninkaalle, muille ei, ja se on aluksi pois', () => {
  const a = duel(), k = a.me.king, u = a.put(0, 'worker', k.x + 2, k.y), s = a.put(0, 'swordsman', k.x, k.y + 2);
  expect([a.own(k)!.autocast!.repair, a.own(u)!.autocast!.repair, a.own(s)!.autocast]).toEqual([false, false, undefined]);
  const units = [k, u, s].map((x) => a.own(x)!), spec = buildCommand(units, { type: 'autocast', spell: 'repair', on: true })!;
  expect(spec.unitIds).toEqual([k.id, u.id]);
  a.command(spec);
  expect([k.autocast.repair, u.autocast.repair, s.autocast.repair]).toEqual([true, true, false]);
  const now = [k, u].map((x) => a.own(x)!);
  expect(autocastOf(now, new Map(), 'repair')).toMatchObject({ tally: 'all', of: 2 });
  expect(nextAutocast(now, new Map(), 'repair')).toBe(false);
  expect(parseClientMessage(JSON.stringify({ t: 'cmd', spec: { unitIds: [1], kind: 'none', points: [], autocast: { spell: 'repair', on: true } } }))).not.toBeNull();
  expect([autoUnlocked(permissionsForStep(0, 'noble'), 'repair'), autoUnlocked(permissionsForStep(basicStep('defend_and_repair'), 'noble'), 'repair')]).toEqual([false, true]);
  expect(autoUnlocked(seaPermissions(0, 'noble'), 'repair')).toBe(seaPermissions(0, 'noble').commands.repair);
});

it('sama alku tuottaa saman ottelun', () => {
  const play = (): string => {
    const a = duel(), us = [worker(a, 28.5, 30.5), worker(a, 30.5, 34.5), auto(a.me.king)];
    hurt(a, 33, 30, 0.4); hurt(a, 30, 37, 0.6); hurt(a, 20, 18, 0.3);
    a.run(30 * TPS);
    return JSON.stringify([us.map((u) => [u.x, u.y]), a.w.buildings.map((b) => b.hp), a.me.gold, a.me.wood]);
  };
  expect(play()).toBe(play());
});
