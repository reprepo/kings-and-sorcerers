// Kilpimies (UUDET_JOUKOT.md, luku 2): kilpimuurin suoja nuolilta, torjunta, tainnutus ja kilpimuurin kytkin käskyketjussa.
import { describe, expect, it } from 'vitest';
import { effectiveSpeed } from '../src/sim/climate';
import { PARRY, SHIELD_WALL } from '../src/sim/data';
import { release } from '../src/sim/magic';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { arrowShare, stun, stunned } from '../src/sim/shield';
import { TPS, type UnitKind } from '../src/sim/types';
import { STATS, TOWERS, type Weapon } from '../src/sim/units';
import { blast, fire } from '../src/sim/weapons';
import type { Unit } from '../src/sim/world';
import { COMBAT_KEYS } from '../src/ui/hotkeys';
import { buildCommand, nextShieldWall, noteRequest, pruneRequests, summarize, type Requested } from '../src/ui/logic';
import { DUEL, arena, gap, type Arena } from './arena';

const even = (kind: UnitKind, extra: Partial<Weapon> = {}): Weapon => ({ ...STATS[kind].weapon!, dmgMin: 10, dmgMax: 10, vs: {}, ...extra });
const quiet = (a: Arena, owner: 0 | 1, kind: UnitKind, x: number, y: number): Unit => { const u = a.put(owner, kind, x, y); u.stance = 'dontAttack'; return u; };
/** Kilpimies kilpimuurissa. */
const wall = (a: Arena, x: number, y: number, owner: 0 | 1 = 0): Unit => { const u = quiet(a, owner, 'shieldBearer', x, y); u.shieldWall = true; return u; };
/** Yhden osuman vahinko. */
const hurt = (a: Arena, by: Unit, t: Unit, weapon: Weapon): number => { const hp = t.hp; fire(a.w, by, by, weapon, 1, t); return hp - t.hp; };
const duel = (): Arena => arena('true', undefined, undefined, { seats: DUEL });

describe('kilpimuurin suoja', () => {
  it('nuoli tekee 60 % vähemmän vahinkoa kilven takana olevaan, eikä suoja kasaudu', () => {
    const a = arena(), t = quiet(a, 0, 'worker', 40.5, 40.5), foe = quiet(a, 1, 'archer', 46.5, 40.5);
    const bare = hurt(a, foe, t, even('archer'));
    const s = wall(a, 41.5, 40.5);
    expect(hurt(a, foe, t, even('archer'))).toBeCloseTo(bare * SHIELD_WALL.arrows, 6);
    expect(SHIELD_WALL.arrows).toBeCloseTo(0.4, 6);
    wall(a, 42.0, 40.7);
    expect(hurt(a, foe, t, even('archer'))).toBeCloseTo(bare * SHIELD_WALL.arrows, 6);
    s.shieldWall = false;
    expect(arrowShare(a.w, foe, t)).toBe(SHIELD_WALL.arrows); // toinen kilpi riittää
  });

  it('suojaa vain ampujan puolella, linjalla ja enintään 2 ruudun päässä kohteesta, eikä ilman kilpimuuria', () => {
    const at = (x: number, y: number, up = true, owner: 0 | 1 = 0): number => {
      const a = arena(), t = quiet(a, 0, 'worker', 40.5, 40.5), s = wall(a, x, y, owner);
      s.shieldWall = up;
      return arrowShare(a.w, { x: 46.5, y: 40.5 }, t);
    };
    expect(at(42.4, 40.5)).toBe(SHIELD_WALL.arrows);
    expect(at(41.5, 41.2)).toBe(SHIELD_WALL.arrows);
    expect(at(42.6, 40.5)).toBe(1); // liian kaukana
    expect(at(39.5, 40.5)).toBe(1); // väärällä puolella
    expect(at(41.0, 41.6)).toBe(1); // sivussa
    expect(at(41.5, 40.5, false)).toBe(1);
    expect(at(41.5, 40.5, true, 1)).toBe(1); // vihollisen kilpi
  });

  it('ampujan takana oleva kilpi ei auta, kun ampuja on vieressä', () => {
    const a = arena(), t = quiet(a, 0, 'worker', 40.5, 40.5);
    wall(a, 42.3, 40.5);
    expect(arrowShare(a.w, { x: 41.7, y: 40.5 }, t)).toBe(1);
  });

  it('ei suojaa kilpimiestä itseään, eikä tainnutettu tai kyydissä oleva kilpimies suojaa', () => {
    const a = arena(), t = quiet(a, 0, 'worker', 40.5, 40.5), s = wall(a, 41.5, 40.5), from = { x: 46.5, y: 40.5 };
    expect(arrowShare(a.w, from, s)).toBe(1);
    s.aboard = 99;
    expect(arrowShare(a.w, from, t)).toBe(1);
    s.aboard = 0;
    stun(a.w, s, 1);
    expect(arrowShare(a.w, from, t)).toBe(1);
  });

  it('kaikki nuolet: kentauri, luurankojousimies, jousitorni ja linna ampuvat nuolia', () => {
    for (const k of ['archer', 'centaur', 'skeletonArcher'] as const) expect(STATS[k].weapon!.look).toBe('arrow');
    for (const k of ['archerTower', 'castle'] as const) {
      const a = duel(), t = quiet(a, 0, 'giant', 46.5, 41), b = a.raise(k, 40, 40, 1), gun = { ...TOWERS[k]!, dmgMin: 10, dmgMax: 10 }, from = { x: 41, y: 41 };
      const shot = (): number => { const hp = t.hp; fire(a.w, b, from, gun, 1, t); return hp - t.hp; }, bare = shot();
      wall(a, 45, 41);
      expect(shot()).toBeCloseTo(bare * SHIELD_WALL.arrows, 6);
    }
  });

  it('ei suojaa räjähdyksiltä, taialta eikä lähitaistelulta', () => {
    const a = arena(), t = quiet(a, 0, 'giant', 40.5, 40.5), foe = quiet(a, 1, 'archer', 41.9, 40.5);
    const full = hurt(a, foe, t, even('swordsman'));
    wall(a, 41.2, 40.5);
    expect(hurt(a, foe, t, even('swordsman'))).toBe(full);
    expect(hurt(a, foe, t, even('sorcerer', { speed: 0 }))).toBe(full);
    const hp = t.hp;
    blast(a.w, 1, t, 1.25, even('catapult'), 10, foe.id);
    expect(hp - t.hp).toBeCloseTo(full, 6);
  });
});

describe('torjunta ja tainnutus', () => {
  it('joka 8 s yksi lähitaisteluisku ei tee vahinkoa ja tainnuttaa lyöjän 2,5 s, ilman kilpimuuriakin', () => {
    const a = arena(), t = quiet(a, 0, 'shieldBearer', 40.5, 40.5), foe = quiet(a, 1, 'swordsman', 41.5, 40.5), other = quiet(a, 1, 'spearman', 39.5, 40.5);
    expect(hurt(a, foe, t, even('swordsman'))).toBe(0);
    expect(a.w.hits.at(-1)).toMatchObject({ kind: 'melee', blocked: true });
    expect(foe.stunUntil - a.w.tick).toBe(2.5 * TPS);
    expect(hurt(a, other, t, even('swordsman'))).toBeGreaterThan(0); // torjunta lataa
    expect(stunned(a.w, other)).toBe(false);
    a.run(PARRY.every * TPS - 1);
    expect(hurt(a, other, t, even('swordsman'))).toBeGreaterThan(0);
    a.run(1);
    expect(hurt(a, other, t, even('swordsman'))).toBe(0);
    expect(stunned(a.w, other)).toBe(true);
  });

  it('kuningas, komentaja ja jätti ovat tainnutettuina vain sekunnin', () => {
    for (const kind of ['commander', 'minicommander', 'giant'] as const) {
      const a = arena(), t = quiet(a, 0, 'shieldBearer', 40.5, 40.5), foe = quiet(a, 1, kind, 41.5, 40.5);
      expect(hurt(a, foe, t, STATS[kind].weapon!)).toBe(0);
      expect(foe.stunUntil - a.w.tick).toBe(TPS);
    }
  });

  it('jätin alueiskusta kilpimies torjuu oman osuutensa, vieressä oleva kärsii', () => {
    const a = arena(), t = quiet(a, 0, 'shieldBearer', 40.5, 40.5), mate = quiet(a, 0, 'swordsman', 40.5, 41.3), giant = quiet(a, 1, 'giant', 41.8, 40.5), hp = mate.hp;
    expect(hurt(a, giant, t, STATS.giant.weapon!)).toBe(0);
    expect(mate.hp).toBeLessThan(hp);
    expect(stunned(a.w, giant)).toBe(true);
  });

  it('nuolta, räjähdystä tai oman jätin osumaa ei torjuta', () => {
    const a = arena(), t = quiet(a, 0, 'shieldBearer', 40.5, 40.5), foe = quiet(a, 1, 'archer', 43.5, 40.5), own = quiet(a, 0, 'giant', 41.8, 40.5);
    expect(hurt(a, foe, t, even('archer'))).toBeGreaterThan(0);
    const hp = t.hp;
    blast(a.w, 1, t, 1.25, even('catapult'), 10, foe.id);
    expect(t.hp).toBeLessThan(hp);
    blast(a.w, 0, t, 1.6, STATS.giant.weapon!, 10, own.id);
    expect(t.parryAt).toBe(0);
    expect(stunned(a.w, own)).toBe(false);
  });

  it('tainnutettua ei tainnuteta uudestaan, ja tainnutettu kilpimies ei torju', () => {
    const a = arena(), foe = quiet(a, 1, 'swordsman', 41.5, 40.5), t = quiet(a, 0, 'shieldBearer', 40.5, 40.5);
    expect(stun(a.w, foe, 1)).toBe(true);
    const until = foe.stunUntil;
    expect(stun(a.w, foe, 10)).toBe(false);
    expect(foe.stunUntil).toBe(until);
    stun(a.w, t, 1);
    expect(hurt(a, foe, t, even('swordsman'))).toBeGreaterThan(0);
    expect(t.parryAt).toBe(0);
  });

  it('tainnutettu ei liiku, lyö eikä tottele, ja käsky jatkuu tainnutuksen jälkeen', () => {
    const a = arena(), u = quiet(a, 0, 'swordsman', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [{ x: 28.5, y: 20.5 }] });
    a.run(10);
    stun(a.w, u, 2.5);
    const at = { x: u.x, y: u.y };
    expect(a.own(u)!.stunned).toBe(true);
    a.run(2.5 * TPS - 1);
    expect(gap(u, at)).toBe(0);
    a.run(20);
    expect(u.x).toBeGreaterThan(at.x + 1);
    expect(a.own(u)!.stunned).toBeUndefined();

    const foe = quiet(a, 1, 'worker', u.x + 0.9, u.y), hp = foe.hp;
    u.stance = 'fireAtWill'; u.active = null; u.current = null;
    stun(a.w, u, 1);
    a.run(TPS - 1);
    expect(foe.hp).toBe(hp);
    a.until(() => foe.hp < hp, 60);
  });

  it('vastustaja näkee tainnutuksen ja kilpimuurin, jos näkee yksikön', () => {
    const a = duel(), s = wall(a, 74.5, 80.5), far = wall(a, 60.5, 20.5);
    stun(a.w, s, 5);
    a.run(1);
    const seen = a.view(1).enemies;
    expect(seen.find((e) => e.id === s.id)).toMatchObject({ shieldWall: true, stunned: true });
    expect(seen.some((e) => e.id === far.id)).toBe(false);
    a.foe.king.stance = 'dontAttack';
    const scout = quiet(a, 0, 'scout', 45.5, 40.5);
    stun(a.w, scout, 5);
    a.run(1);
    expect(a.own(scout)).toMatchObject({ live: false });
    expect(a.own(scout)!.stunned).toBeUndefined(); // yhteyden ulkopuolella olevasta ei tiedetä
  });
});

describe('kilpimuurin kytkin', () => {
  it('puolittaa nopeuden, ja vain kilpimies tottelee', () => {
    const a = arena(), s = a.put(0, 'shieldBearer', 20.5, 20.5), o = a.put(0, 'swordsman', 20.5, 22.5), fast = effectiveSpeed(a.w, s);
    a.command({ unitIds: [s.id, o.id], kind: 'none', shieldWall: true });
    expect([s.shieldWall, o.shieldWall]).toEqual([true, false]);
    expect(effectiveSpeed(a.w, s)).toBeCloseTo(fast * SHIELD_WALL.speed, 6);
    a.run(1);
    expect(a.own(s)!.shieldWall).toBe(true);
    a.command({ unitIds: [s.id], kind: 'none', shieldWall: false });
    a.run(1);
    expect(a.own(s)!.shieldWall).toBeUndefined();
  });

  it('kytkin ei keskeytä käynnissä olevaa käskyä', () => {
    const a = arena(), s = a.put(0, 'shieldBearer', 20.5, 20.5);
    a.command({ unitIds: [s.id], points: [{ x: 26.5, y: 20.5 }] });
    a.run(5);
    a.command({ unitIds: [s.id], kind: 'none', shieldWall: true });
    a.until(() => !s.active, 400);
    expect(s.x).toBeGreaterThan(25.5);
  });

  it('kaukaiselle käsky kulkee viestinviejän mukana, ja pelaaja tietää tuloksen vasta paluun jälkeen', () => {
    const a = arena(), m = a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y), s = a.put(0, 'shieldBearer', 45.5, 15.5);
    a.command({ unitIds: [s.id], kind: 'none', shieldWall: true });
    expect(s.shieldWall).toBe(false);
    expect(a.own(s)).toMatchObject({ live: false, awaiting: true });
    a.until(() => s.shieldWall, 1000);
    expect(a.own(s)!.shieldWall).toBeUndefined();
    a.until(() => m.courier === null, 2000);
    expect(a.own(s)).toMatchObject({ live: false, awaiting: false, shieldWall: true });
  });

  it('vanhempi käsky ei kumoa uudempaa', () => {
    const a = arena(), s = a.put(0, 'shieldBearer', 20.5, 20.5), spec = { unitIds: [s.id], kind: 'none' as const, points: [] }, nav = a.w.ground[0].slice();
    const first = makeOrder(a.w, 0, { ...spec, shieldWall: true }, [s], nav), second = makeOrder(a.w, 0, { ...spec, shieldWall: false }, [s], nav);
    receiveOrder(a.w, s, second);
    receiveOrder(a.w, s, first);
    expect(s.shieldWall).toBe(false);
  });

  it('hallittu: kytkin vaikuttaa, omistaja ei saa siitä tietoa, ja omistajan asetus palaa vapautuksessa', () => {
    const a = duel(), s = quiet(a, 0, 'shieldBearer', 20.5, 20.5), mage = a.put(1, 'sorcerer', 24.5, 20.5);
    mage.mana = 100;
    receiveOrder(a.w, mage, makeOrder(a.w, 1, { unitIds: [mage.id], kind: 'cast', spell: 'mindControl', targetId: s.id, points: [{ x: s.x, y: s.y }] }, [mage], a.w.ground[1].slice()));
    a.until(() => s.thrall !== null, 60);
    a.command({ unitIds: [s.id], kind: 'none', shieldWall: true }, 1);
    a.until(() => s.shieldWall, 100);
    a.run(1);
    expect(a.own(s)!.shieldWall).toBeUndefined();
    expect(a.view(1).own.find((u) => u.id === s.id)).toMatchObject({ shieldWall: true });
    release(a.w, s);
    expect(s.shieldWall).toBe(false);
  });
});

describe('kilpimuurin nappi', () => {
  it('X rakentaa käskyn vain kilpimiehille ja seuraa matkalla olevaa pyyntöä', () => {
    expect(COMBAT_KEYS.shieldWall).toBe('x');
    const a = arena(), s = a.put(0, 'shieldBearer', 45.5, 15.5), o = a.put(0, 'swordsman', 45.5, 17.5), own = a.view().own, units = own.filter((u) => u.id === s.id || u.id === o.id);
    const asked = new Map<number, Requested>();
    const spec = buildCommand(units, { type: 'shieldWall', on: nextShieldWall(units, asked) })!;
    expect(spec).toEqual({ unitIds: [s.id], points: [], kind: 'none', shieldWall: true });
    expect(buildCommand(units.filter((u) => u.id === o.id), { type: 'shieldWall', on: true })).toBeNull();
    noteRequest(asked, own, spec);
    expect(summarize(units, asked).shieldWall).toMatchObject({ count: 0, of: 1, onWayOn: 1 });
    expect(nextShieldWall(units, asked)).toBe(false);
    pruneRequests(asked, own.map((u) => ({ ...u, awaiting: true, ...(u.id === s.id ? { shieldWall: true as const } : {}) })));
    expect(asked.size).toBe(0);
  });
});
