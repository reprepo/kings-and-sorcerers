import { describe, expect, it } from 'vitest';
import { TPS, type Stance, type UnitKind } from '../src/sim/types';
import { STATS, isSoldier, trustsMap } from '../src/sim/units';
import type { Unit } from '../src/sim/world';
import { allSoldiers, buildCommand, canHit, recipients, STANCES, summarize } from '../src/ui/logic';
import { arena, gap, type Arena } from './arena';

/** Vihollinen, joka ei taistele, liiku eikä kuole. */
const target = (a: Arena, kind: UnitKind, x: number, y: number): Unit => { const u = a.put(1, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; u.hp = 1e6; return u; };
const bolts = (a: Arena): number => a.w.hits.filter((h) => h.kind === 'bolt').length;

describe('velhon energiaisku', () => {
  it('velho ampuu itse kantamalla olevaa: vähän vahinkoa, tasainen tahti eikä manaa kulu', () => {
    const a = arena();
    const m = a.put(0, 'sorcerer', 20.5, 20.5), foe = target(a, 'scout', 24.5, 20.5);
    expect([m.stance, m.hold]).toEqual(['fireAtWill', true]);
    const mana = m.mana, hp = foe.hp;
    let shots = 0;
    a.run(15 * TPS, () => { shots += bolts(a); });
    expect(shots).toBeGreaterThanOrEqual(9);
    expect(shots).toBeLessThanOrEqual(11);
    expect(hp - foe.hp).toBeGreaterThanOrEqual(shots * 4);
    expect(hp - foe.hp).toBeLessThanOrEqual(shots * 6);
    expect(m.mana).toBeGreaterThan(mana);
  });

  it('osuu lentävään mutta ei maan alla olevaan', () => {
    const a = arena();
    a.put(0, 'sorcerer', 20.5, 20.5);
    const mole = target(a, 'mole', 22.5, 20.5);
    mole.burrowed = mole.wantBurrow = true;
    a.run(3 * TPS);
    expect(mole.hp).toBe(1e6);
    const wagon = target(a, 'flyingWagon', 24.5, 20.5);
    a.run(3 * TPS);
    expect(wagon.hp).toBeLessThan(1e6);
    expect(mole.hp).toBe(1e6);
  });

  it('hyökkäyskäskyllä velho kävelee kohti ja vahingoittaa rakennusta, ilman käskyä ei', () => {
    const a = arena();
    const m = a.put(0, 'sorcerer', 20.5, 20.5), farm = a.raise('farm', 23, 20, 1), hp = farm.hp;
    a.run(4 * TPS);
    expect(farm.hp).toBe(hp);
    // Toinen maatila kaukana ensimmäisestä, jottei velho jää matkalla ampumaan lähempää.
    const far = a.raise('farm', 20, 34, 1);
    a.command({ unitIds: [m.id], kind: 'attack', points: [{ x: 21, y: 35 }], targetId: far.id, strength: 2 });
    a.until(() => far.hp < hp, 600);
    expect(m.y).toBeGreaterThan(27);
  });

  it('loitsu menee iskun edelle myös taistelutilassa, ja sen jälkeen ampuminen jatkuu', () => {
    const a = arena();
    const m = a.put(0, 'sorcerer', 20.5, 20.5), foe = target(a, 'swordsman', 23.5, 20.5), own = a.put(0, 'worker', 18.5, 30.5);
    own.rooted = true;
    a.until(() => m.target === foe.id, 50);
    m.mana = 100; m.fight = true;
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'cloak', targetId: own.id });
    a.until(() => { expect(m.target).toBe(0); return own.cloakUntil > a.w.tick; }, 400);
    m.fight = false;
    const near = target(a, 'swordsman', m.x + 3, m.y);
    a.until(() => near.hp < 1e6, 100);
  });

  it('isku paljastaa näkymättömän velhon, ja "älä hyökkää" pitää sen piilossa', () => {
    for (const stance of ['fireAtWill', 'dontAttack'] as Stance[]) {
      const a = arena();
      const m = a.put(0, 'sorcerer', 20.5, 20.5);
      target(a, 'scout', 23.5, 20.5);
      m.stance = stance; m.cloakUntil = 1e6;
      a.run(2 * TPS);
      expect(m.cloakUntil > a.w.tick).toBe(stance === 'dontAttack');
    }
  });

  it('velho on tukijoukko: käskyt ja käytöstila koskevat sitä, sotilasvalinta ja päivitykset eivät', () => {
    expect(isSoldier('sorcerer')).toBe(false);
    expect(trustsMap('sorcerer')).toBe(false);
    const a = arena();
    const m = a.put(0, 'sorcerer', 17.5, 17.5), s = a.put(0, 'swordsman', 18.5, 17.5);
    a.run(1);
    const own = a.view().own.filter((u) => u.id === m.id || u.id === s.id);
    expect(allSoldiers(own)).toEqual([s.id]);
    expect(recipients(own, 'attack').map((u) => u.id).sort()).toEqual([m.id, s.id].sort());
    expect(buildCommand(own, { type: 'hold', on: true })!.unitIds).toContain(m.id);
    expect(summarize(own).hold).toMatchObject({ count: 1, tally: 'some' });
    expect(canHit('sorcerer', 'flyingWagon')).toBe(true);
    const before = a.w.players[0]!.power.sorcerer.damage;
    expect(before).toBe(1);
  });
});

describe('paikan pitäminen (hold position)', () => {
  it('tulitiloja on kolme, ja paikan pitäminen on erillinen kytkin', () => {
    expect(STANCES).toEqual(['dontAttack', 'whenAttacked', 'fireAtWill']);
  });

  for (const kind of ['swordsman', 'archer', 'cavalry', 'sorcerer'] as UnitKind[]) {
    it(`${kind} hyökkää kantamalla mutta ei liiku lähellä olevan perään`, () => {
      const a = arena();
      const range = STATS[kind].range, u = a.put(0, kind, 20.5, 20.5);
      u.stance = 'fireAtWill'; u.hold = true;
      const out = target(a, 'swordsman', 20.5 + range + 0.5, 20.5);
      a.run(5 * TPS);
      expect([u.x, u.y, u.target, out.hp]).toEqual([20.5, 20.5, 0, 1e6]);
      const inside = target(a, 'swordsman', 20.5 - range * 0.9, 20.5);
      a.run(5 * TPS);
      expect(inside.hp).toBeLessThan(1e6);
      expect(out.hp).toBe(1e6);
      expect(gap(u, { x: 20.5, y: 20.5 })).toBeLessThan(0.3);
    });
  }

  it('ei lähde pakenevan eikä kaukaa ampuvan perään, toisin kuin fire at will', () => {
    const moved = (hold: boolean): number => {
      const a = arena();
      const u = a.put(0, 'swordsman', 20.5, 20.5), archer = a.put(1, 'archer', 25.3, 20.5), run = a.put(1, 'swordsman', 21.5, 20.5);
      u.hold = hold; u.hp = 1e6; archer.rooted = true; archer.hp = 1e6; run.hp = 1e6; run.stance = 'dontAttack';
      a.until(() => u.target === run.id, 50);
      run.x = run.post.x = 24.5; run.y = run.post.y = 20.5;
      let far = 0;
      a.run(4 * TPS, () => { far = Math.max(far, gap(u, { x: 20.5, y: 20.5 })); });
      expect(u.hp).toBeLessThan(1e6); // jousimies osui
      return far;
    };
    expect(moved(true)).toBeLessThan(0.3);
    expect(moved(false)).toBeGreaterThan(2);
  });

  it('hyökkäyskäsky alueelle saa liikkumaan alueella, ja sen jälkeen joukko taas pysyy paikallaan', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5), foe = a.put(1, 'worker', 31.5, 22.5);
    u.hold = true; foe.rooted = true;
    a.command({ unitIds: [u.id], kind: 'attack', points: [{ x: 30.5, y: 20.5 }] });
    a.until(() => foe.dead, 800);
    a.until(() => !u.active, 200);
    a.run(3 * TPS);
    const at = { x: u.x, y: u.y };
    target(a, 'swordsman', u.x + 3, u.y);
    a.run(3 * TPS);
    expect(gap(u, at)).toBeLessThan(0.3);
  });

  it('vartija auttaa vain kantamalla, kun se pitää paikkansa', () => {
    const a = arena();
    const lead = a.put(0, 'worker', 20.5, 20.5), guard = a.put(0, 'swordsman', 19, 20.5);
    guard.hold = true; lead.rooted = true; lead.hp = 1e6;
    a.command({ unitIds: [guard.id], kind: 'follow', targetId: lead.id, points: [] });
    const raider = target(a, 'swordsman', 23.5, 20.5);
    lead.attacker = raider.id; lead.attackedAt = a.w.tick;
    a.run(TPS);
    expect(guard.target).toBe(0);
  });

  it('käsky välittyy verkon ja käskyn väärennyksen läpi', async () => {
    const { parseClientMessage } = await import('../src/net/protocol');
    const spec = { unitIds: [1], kind: 'none', points: [], strength: 1, stance: 'whenAttacked', hold: true };
    expect(parseClientMessage(JSON.stringify({ t: 'cmd', spec }))).toMatchObject({ spec: { stance: 'whenAttacked', hold: true } });
    // Vanha neljäs tila ei enää kelpaa: paikan pitäminen on oma kytkimensä.
    expect(parseClientMessage(JSON.stringify({ t: 'cmd', spec: { ...spec, stance: 'standGround' } }))).toBeNull();
  });
});
