import { describe, expect, it } from 'vitest';
import type { Stance, Strength } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

/** Antaa käskyn suoraan, vaikka joukko on kaukana: lähetit testataan muualla. */
function tell(a: Arena, u: Unit, spec: Parameters<Arena['command']>[0] | object): void {
  const chief = a.me.king, at = { x: chief.x, y: chief.y };
  chief.x = u.x; chief.y = u.y - 3;
  a.run(1);
  a.command({ unitIds: [u.id], ...spec });
  chief.x = at.x; chief.y = at.y;
}
const passive = (a: Arena, x: number, y: number): Unit => { const e = a.put(1, 'swordsman', x, y); e.stance = 'dontAttack'; return e; };

describe('käskyn voimakkuus, käytöstila ja fight', () => {
  const stances: Stance[] = ['fireAtWill', 'whenAttacked', 'dontAttack'];
  for (const stance of stances) for (const fight of [false, true]) for (const strength of [1, 2, 3] as Strength[]) for (const hit of [false, true]) {
    const expected = fight && strength < 3;
    it(`${stance}, fight ${fight}, voimakkuus ${strength}, vihollinen ${hit ? 'lyö' : 'ei lyö'}: ${expected ? 'pysähtyy' : 'jatkaa'}`, () => {
      const a = arena();
      const u = a.put(0, 'swordsman', 40.5, 40.5);
      u.stance = stance; u.fight = fight;
      const foe = a.put(1, 'archer', 48.5, 43.5);
      if (!hit) foe.stance = 'dontAttack';
      tell(a, u, { points: [{ x: 62.5, y: 40.5 }], strength });
      let fought = false;
      a.until(() => { fought ||= u.target !== 0; return !u.active; }, 1500);
      expect(fought).toBe(expected);
      expect(foe.dead).toBe(expected);
      expect(u.x).toBeGreaterThan(61);
    });
  }

  it('perillä käytöstila on taas voimassa ehdottoman käskyn jälkeen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const foe = passive(a, 63.5, 43.5);
    tell(a, u, { points: [{ x: 62.5, y: 40.5 }], strength: 3 });
    a.until(() => { if (u.active) expect(u.target).toBe(0); return u.target === foe.id; });
    expect(u.active).toBeNull();
  });

  it('normaali liikekäsky irrottaa fire at will -joukon heti taistelusta ja se hyökkää vasta perillä', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const first = passive(a, 41.6, 40.5);
    const destFoe = passive(a, 62.5, 42.5);
    a.until(() => u.target === first.id);
    tell(a, u, { points: [{ x: 60.5, y: 40.5 }], strength: 1 });
    a.until(() => {
      if (u.active) expect(u.target).toBe(0);
      return !u.active;
    }, 1000);
    expect(first.dead).toBe(false);
    a.until(() => u.target === destFoe.id, 50);
    a.until(() => destFoe.dead, 500);
    expect(first.dead).toBe(false);
  });

  it('hyökkäyskäsky ottaa fire at will -viholliset matkalla voimakkuudella 1, mutta 2/3 tai dontAttack marssii suoraan alueelle', () => {
    const cases: { stance: Stance; strength: Strength; engageOnWay: boolean }[] = [
      { stance: 'fireAtWill', strength: 1, engageOnWay: true },
      { stance: 'fireAtWill', strength: 2, engageOnWay: false },
      { stance: 'fireAtWill', strength: 3, engageOnWay: false },
      { stance: 'dontAttack', strength: 1, engageOnWay: false },
    ];
    for (const { stance, strength, engageOnWay } of cases) {
      const a = arena();
      const u = a.put(0, 'swordsman', 40.5, 40.5);
      u.stance = stance;
      const onWay = passive(a, 48.5, 43.5);
      const atArea = passive(a, 62.5, 40.5);
      tell(a, u, { kind: 'attack', points: [{ x: 62.5, y: 40.5 }], strength });
      a.until(() => !u.active, 2000);
      expect(onWay.dead).toBe(engageOnWay);
      if (!engageOnWay) expect(onWay.hp).toBe(120);
      expect(atArea.dead).toBe(true);
    }
  });

  it('fight-liikekäsky taistelee matkalla voimakkuuksilla 1 ja 2 mutta ei 3:lla', () => {
    for (const strength of [1, 2, 3] as Strength[]) {
      const a = arena();
      const u = a.put(0, 'swordsman', 40.5, 40.5);
      u.stance = 'dontAttack';
      const foe = passive(a, 48.5, 43.5);
      tell(a, u, { kind: 'move', fight: true, points: [{ x: 62.5, y: 40.5 }], strength });
      a.until(() => !u.active, 1500);
      expect(foe.dead).toBe(strength < 3);
      expect(u.x).toBeGreaterThan(61);
    }
  });
});

describe('käytöstilat paikallaan', () => {
  it('whenAttacked lyö takaisin vain lyöjää', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    u.stance = 'whenAttacked';
    const calm = passive(a, 41.5, 40.5);
    const angry = a.put(1, 'archer', 40.5, 45);
    a.run(400, () => { if (u.target) expect(u.target).toBe(angry.id); });
    expect(angry.dead).toBe(true);
    expect(calm.hp).toBe(120);
    expect(gap(u, { x: 40.5, y: 40.5 })).toBeLessThan(1.6); // palasi paikalleen
  });

  it('fire at will auttaa lähellä olevaa omaa, jota lyödään', () => {
    const a = arena();
    const helper = a.put(0, 'swordsman', 40.5, 40.5);
    const victim = a.put(0, 'swordsman', 44.5, 40.5);
    victim.stance = 'dontAttack';
    const foe = a.put(1, 'archer', 49.2, 40.5); // kauempana kuin 6 ruutua auttajasta
    a.until(() => foe.dead, 600);
    expect(helper.hp).toBeGreaterThan(0);
  });

  it('dontAttack ei taistele edes lyötynä', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    u.stance = 'dontAttack';
    const foe = a.put(1, 'swordsman', 41.5, 40.5);
    a.run(100);
    expect(u.hp).toBeLessThan(120);
    expect(foe.hp).toBe(120);
  });

  it('aseistettu kohde menee aseettoman edelle', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    a.put(1, 'scout', 41.5, 40.5);
    const armed = passive(a, 44.5, 40.5);
    a.until(() => u.target !== 0);
    expect(u.target).toBe(armed.id);
  });

  it('takaa-ajo katkeaa ja joukko palaa paikalleen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const bait = a.put(1, 'scout', 43.5, 40.5);
    let far = 0;
    a.run(400, () => { bait.x = bait.post.x = Math.min(80, Math.max(bait.x, u.x + 3)); far = Math.max(far, gap(u, { x: 40.5, y: 40.5 })); });
    expect(far).toBeGreaterThan(8);
    expect(far).toBeLessThan(10);
    expect(gap(u, { x: 40.5, y: 40.5 })).toBeLessThan(1.6);
  });

  it('miekkamies ei lähde joen yli ampuvan perään mahdotonta reittiä', () => {
    const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 43; x < 46; x++) t[y * 96 + x] = 3; });
    const u = a.put(0, 'swordsman', 41.5, 40.5);
    a.put(1, 'archer', 46.5, 40.5);
    a.run(100);
    expect(gap(u, { x: 41.5, y: 40.5 })).toBeLessThan(1.6);
  });
});

describe('hyökkäys alueelle ja seis', () => {
  it('hyökkää käytöstilasta riippumatta alueella oleviin, ei ulkopuolisiin, ja päättyy alueen tyhjennyttyä', () => {
    const a = arena();
    const us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 40.5, 39.5 + i));
    for (const u of us) u.stance = 'dontAttack';
    const inside = [passive(a, 60.5, 40.5), passive(a, 62.5, 44.5)];
    const outside = passive(a, 68.5, 40.5), onWay = passive(a, 50.5, 42.5);
    const chief = a.me.king;
    chief.x = 40.5; chief.y = 36.5;
    a.run(1);
    a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [{ x: 60.5, y: 40.5 }] });
    a.until(() => us.every((u) => !u.active), 2500);
    expect(inside.every((e) => e.dead)).toBe(true);
    expect(outside.hp).toBe(120);
    expect(onWay.hp).toBe(120);
    a.run(1);
    expect(us.every((u) => u.target === 0)).toBe(true);
  });

  it('targetId on ensisijainen kohde', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 50.5, 40.5);
    passive(a, 58.5, 40.5);
    const prime = passive(a, 63.5, 40.5);
    u.stance = 'dontAttack';
    tell(a, u, { kind: 'attack', points: [{ x: 60.5, y: 40.5 }], targetId: prime.id });
    a.until(() => u.target !== 0 && gap(u, a.w.byId.get(u.target)!) <= 1.1);
    expect(u.target).toBe(prime.id);
  });

  it('seis pysäyttää heti', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 20.5 }] });
    a.run(30);
    const x = u.x;
    a.command({ unitIds: [u.id], kind: 'stop' });
    a.run(60);
    expect(u.x).toBeCloseTo(x, 1);
    expect(a.own(u)!.state).toBe('idle');
  });

  it('kuningas paranee vasta, kun häneen ei ole osuttu 10 sekuntiin', () => {
    const a = arena();
    const king = a.me.king;
    king.hp = 100; king.attackedAt = a.w.tick;
    a.run(200);
    expect(king.hp).toBe(100);
    a.run(200);
    expect(king.hp).toBeCloseTo(120, 0);
    a.run(20 * 300);
    expect(king.hp).toBe(500);
  });
});
