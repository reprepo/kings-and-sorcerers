import { describe, expect, it } from 'vitest';
import { TPS, type Stance, type UnitKind } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { maxHpOf, type Unit } from '../src/sim/world';
import { DUEL, arena, gap, type Arena } from './arena';

/** Antaa käskyn suoraan, vaikka joukko on kaukana: lähetit testataan muualla. */
function tell(a: Arena, u: Unit, spec: Parameters<Arena['command']>[0] | object): void {
  const chief = a.me.king, at = { x: chief.x, y: chief.y };
  chief.x = u.x; chief.y = u.y - 3;
  a.run(1);
  a.command({ unitIds: [u.id], ...spec });
  chief.x = at.x; chief.y = at.y;
}
const passive = (a: Arena, x: number, y: number): Unit => { const e = a.put(1, 'swordsman', x, y); e.stance = 'dontAttack'; return e; };

describe('käytöstila ja fight matkalla', () => {
  const stances: Stance[] = ['fireAtWill', 'whenAttacked', 'dontAttack'];
  for (const stance of stances) for (const fight of [false, true]) for (const hit of [false, true]) {
    const expected = fight;
    it(`${stance}, fight ${fight}, vihollinen ${hit ? 'lyö' : 'ei lyö'}: ${expected ? 'pysähtyy' : 'jatkaa'}`, () => {
      const a = arena();
      const u = a.put(0, 'swordsman', 40.5, 40.5);
      u.stance = stance;
      const foe = a.put(1, 'archer', 48.5, 43.5);
      if (!hit) foe.stance = 'dontAttack';
      tell(a, u, { points: [{ x: 62.5, y: 40.5 }], ...(fight ? { fight } : {}) });
      let fought = false;
      a.until(() => { fought ||= u.target !== 0; return !u.active; }, 1500);
      expect(fought).toBe(expected);
      expect(foe.dead).toBe(expected);
      expect(u.x).toBeGreaterThan(61);
    });
  }

  it('perillä käytöstila on taas voimassa liikekäskyn jälkeen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const foe = passive(a, 63.5, 43.5);
    tell(a, u, { points: [{ x: 62.5, y: 40.5 }] });
    a.until(() => { if (u.active) expect(u.target).toBe(0); return u.target === foe.id; });
    expect(u.active).toBeNull();
  });

  it('normaali liikekäsky irrottaa fire at will -joukon heti taistelusta ja se hyökkää vasta perillä', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const first = passive(a, 41.6, 40.5);
    const destFoe = passive(a, 62.5, 42.5);
    a.until(() => u.target === first.id);
    tell(a, u, { points: [{ x: 60.5, y: 40.5 }] });
    a.until(() => {
      if (u.active) expect(u.target).toBe(0);
      return !u.active;
    }, 1000);
    expect(first.dead).toBe(false);
    a.until(() => u.target === destFoe.id, 50);
    a.until(() => destFoe.dead, 500);
    expect(first.dead).toBe(false);
  });

  it('hyökkäyskäsky ottaa fire at will -viholliset matkalla, mutta dontAttack marssii suoraan alueelle', () => {
    const cases: { stance: Stance; engageOnWay: boolean }[] = [
      { stance: 'fireAtWill', engageOnWay: true },
      { stance: 'dontAttack', engageOnWay: false },
    ];
    for (const { stance, engageOnWay } of cases) {
      const a = arena();
      const u = a.put(0, 'swordsman', 40.5, 40.5);
      u.stance = stance;
      const onWay = passive(a, 48.5, 43.5);
      const atArea = passive(a, 62.5, 40.5);
      tell(a, u, { kind: 'attack', points: [{ x: 62.5, y: 40.5 }] });
      a.until(() => !u.active, 2000);
      expect(onWay.dead).toBe(engageOnWay);
      if (!engageOnWay) expect(onWay.hp).toBe(120);
      expect(atArea.dead).toBe(true);
    }
  });

  it('fight-liikekäsky taistelee matkalla', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    u.stance = 'dontAttack';
    const foe = passive(a, 48.5, 43.5);
    tell(a, u, { kind: 'move', fight: true, points: [{ x: 62.5, y: 40.5 }] });
    a.until(() => !u.active, 1500);
    expect(foe.dead).toBe(true);
    expect(u.x).toBeGreaterThan(61);
  });

  it('Taistele vaikuttaa vain käskyn ajan: perillä käytöstila on taas voimassa', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    u.stance = 'dontAttack';
    tell(a, u, { kind: 'move', fight: true, points: [{ x: 50.5, y: 40.5 }] });
    a.until(() => u.current === null && !u.active, 1500);
    const foe = passive(a, u.x + 2, u.y), hp = foe.hp;
    a.run(100, () => expect(u.target).toBe(0));
    expect(foe.hp).toBe(hp);
  });

  it('liikekäsky kesken Taistele-käskyn vie suoraan perille', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const foe = passive(a, 48.5, 43.5);
    tell(a, u, { kind: 'move', fight: true, points: [{ x: 62.5, y: 40.5 }] });
    a.until(() => u.target === foe.id);
    tell(a, u, { points: [{ x: 62.5, y: 40.5 }] });
    a.until(() => { if (u.active) expect(u.target).toBe(0); return !u.active; }, 1000);
    expect(foe.dead).toBe(false);
  });

  it('Taistele ohittaa paikan pitämisen vain käskyn ajan', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    u.hold = true;
    const onWay = passive(a, 48.5, 43.5);
    tell(a, u, { kind: 'move', fight: true, points: [{ x: 62.5, y: 40.5 }] });
    a.until(() => u.current === null && !u.active, 1500);
    expect(onWay.dead).toBe(true);
    expect(u.hold).toBe(true);
    const at = { x: u.x, y: u.y }, near = passive(a, u.x + 4, u.y), hp = near.hp;
    a.run(100);
    expect(near.hp).toBe(hp);
    expect(Math.hypot(u.x - at.x, u.y - at.y)).toBeLessThan(0.5);
  });
});

describe('käytöstilat paikallaan', () => {
  it('whenAttacked lyö takaisin lyöjää eikä koske rauhalliseen', () => {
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

  /** Vihollisen jousimies ampuu uhria, joka ei taistele. Palauttaa auttajan, jonka tila on Puolustaudu. */
  const defended = (kind: 'swordsman' | 'minicommander' | 'commander') => {
    const a = arena();
    let helper = a.me.king;
    if (kind !== 'commander') helper = a.put(0, kind, 40.5, 40.5);
    else { Object.assign(helper, { x: 40.5, y: 40.5, px: 40.5, py: 40.5 }); helper.post = { x: 40.5, y: 40.5 }; }
    helper.stance = 'whenAttacked';
    const victim = a.put(0, 'swordsman', 44.5, 40.5);
    victim.stance = 'dontAttack'; victim.rooted = true; victim.hp = 1e6;
    const foe = a.put(1, 'archer', 49.2, 40.5);
    foe.rooted = true;
    return { a, helper, victim, foe };
  };

  it.each(['swordsman', 'minicommander'] as const)('whenAttacked: %s puolustaa lähellä olevaa omaa, jota lyödään, ja palaa paikalleen', (kind) => {
    const { a, helper, foe } = defended(kind);
    const calm = passive(a, 41.5, 40.5);
    a.until(() => foe.dead, 600);
    expect(calm.hp).toBe(120); // se, joka ei lyö ketään, saa olla
    a.run(200);
    expect(gap(helper, { x: 40.5, y: 40.5 })).toBeLessThan(1.6);
  });

  it('whenAttacked: kuningas ei auta muita vaan lyö takaisin vasta, kun häntä itseään vahingoitetaan', () => {
    const { a, helper, foe } = defended('commander');
    a.run(300, () => expect(helper.target).toBe(0));
    expect(foe.hp).toBe(70);
    expect(gap(helper, { x: 40.5, y: 40.5 })).toBeLessThan(0.1);
    const angry = a.put(1, 'swordsman', 39.5, 40.5);
    a.until(() => angry.dead, 600);
    expect(helper.hp).toBeLessThan(500);
  });

  it('whenAttacked puolustaa lähellä olevaa rakennusta', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL }); // vihollinenkin voi käskeä joukkojaan
    const farm = a.raise('farm', 42, 40);
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    u.stance = 'whenAttacked';
    const foe = a.put(1, 'giant', 47.5, 41); // jätti käy ensin käsketyn rakennuksen kimppuun
    a.put(1, 'minicommander', 51.5, 41).stance = 'dontAttack'; // vie käskyn heti perille
    a.run(1);
    a.command({ unitIds: [foe.id], kind: 'attack', points: [{ x: 43, y: 41 }], targetId: farm.id }, 1);
    a.until(() => farm.attackedAt > 0, 600);
    a.until(() => u.target === foe.id, 10);
    expect(u.hp).toBe(120); // lähti ennen kuin itse sai osumaa
  });

  it('whenAttacked ei luovuta kesken katapultin latauksen', () => {
    const { a, helper, victim, foe } = defended('swordsman');
    foe.dead = true;
    victim.x = victim.px = 43.5;
    const cat = a.put(1, 'catapult', 50.5, 40.5);
    cat.rooted = true; cat.hp = 1e6;
    a.until(() => helper.target === cat.id, 600);
    a.run(200, () => expect(helper.target).toBe(cat.id));
    expect(cat.hp).toBeLessThan(1e6);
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

describe('passiivinen parantuminen', () => {
  it('elävät joukot paranevat 10 s taistelun jälkeen 1 % maxHP/s (puolen kertoimilla) ja kuningas 2 HP/s', () => {
    const a = arena('true', undefined, undefined, { faction: 'brute', seasons: false, dayNight: false });
    const kinds: UnitKind[] = ['swordsman', 'archer', 'worker', 'minicommander', 'giant'];
    const units = kinds.map((k, i) => a.put(0, k, 20.5 + i * 2, 20.5));
    const king = a.me.king;

    // Tarkistetaan että brute-puolen kerroin nostaa maxHP:n perusarvosta.
    expect(maxHpOf(a.w, units[0]!)).toBeGreaterThan(STATS.swordsman.hp);

    const startHp = new Map<Unit, number>();
    for (const u of [...units, king]) {
      const hp = Math.floor(maxHpOf(a.w, u) * 0.5);
      u.hp = hp;
      u.attackedAt = a.w.tick;
      startHp.set(u, hp);
    }

    // 10 sekunnin odotusaikana kukaan ei parane vielä.
    a.run(10 * TPS);
    for (const u of [...units, king]) {
      expect(u.hp).toBe(startHp.get(u));
    }

    // Seuraavien 10 sekunnin aikana elävät joukot paranevat 10 % maxHP:stä (1 %/s) ja kuningas 20 HP (2 HP/s).
    a.run(10 * TPS);
    for (const u of units) {
      const maxHp = maxHpOf(a.w, u);
      expect(u.hp).toBeCloseTo(startHp.get(u)! + maxHp * 0.1, 2);
    }
    expect(king.hp).toBeCloseTo(startHp.get(king)! + 20, 2);

    // Täydentyy täsmälleen kunkin maxHpOf-arvoon eikä yli.
    a.run(200 * TPS);
    for (const u of [...units, king]) {
      expect(u.hp).toBe(maxHpOf(a.w, u));
    }
  });

  it('hyökkääminen ja hyökkäysloitsut nollaavat 10 s ajastimen, aktiivinen kohde keskeyttää parantumisen, mutta veil ja cloak eivät nollaa sitä', () => {
    // 1. Ampuminen (foughtAt) nollaa 10 s ajastimen, vaikka joukkoon ei osuta.
    const a1 = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const archer = a1.put(0, 'archer', 20.5, 20.5);
    archer.hp = 35;
    archer.attackedAt = -1e9;
    archer.foughtAt = -1e9;
    const foe1 = passive(a1, 24.5, 20.5);
    foe1.hp = 5; // kuolee ensimmäiseen nuoleen lyömättä takaisin
    a1.until(() => foe1.dead, 100);
    expect(archer.attackedAt).toBeLessThan(0);
    expect(archer.foughtAt).toBeGreaterThan(0);

    const hpAfterShot = archer.hp;
    const shotTick = archer.foughtAt;
    a1.run(shotTick + 10 * TPS - a1.w.tick);
    expect(archer.hp).toBe(hpAfterShot);
    a1.run(5 * TPS);
    expect(archer.hp).toBeCloseTo(hpAfterShot + maxHpOf(a1.w, archer) * 0.05, 2);

    // 2. Aktiivinen kohde (target !== 0 ja siege !== 0) keskeyttää parantumisen vaikka ajastin olisi täynnä.
    const a2 = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const fighter = a2.put(0, 'swordsman', 40.5, 40.5);
    passive(a2, 46.5, 40.5);
    a2.until(() => fighter.target !== 0, 20);
    fighter.hp = 60; fighter.attackedAt = -1e9; fighter.foughtAt = -1e9;
    let sawTargetPause = 0;
    a2.run(30, () => {
      if (fighter.target !== 0 && fighter.foughtAt < 0) {
        sawTargetPause++;
        expect(fighter.hp).toBe(60);
      }
    });
    expect(sawTargetPause).toBeGreaterThan(5);

    const a3 = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const sieger = a3.put(0, 'swordsman', 40.5, 40.5);
    const farm = a3.raise('farm', 46, 40, 1);
    tell(a3, sieger, { kind: 'attack', points: [{ x: 47, y: 41 }], targetId: farm.id });
    a3.until(() => sieger.siege !== 0, 40);
    sieger.hp = 60; sieger.attackedAt = -1e9; sieger.foughtAt = -1e9;
    let sawSiegePause = 0;
    a3.run(30, () => {
      if (sieger.siege !== 0 && sieger.foughtAt < 0) {
        sawSiegePause++;
        expect(sieger.hp).toBe(60);
      }
    });
    expect(sawSiegePause).toBeGreaterThan(5);

    // 3. Ei-taisteluloitsut heal ja cloak eivät nollaa parantumisajastinta, mutta fireball ja mindControl nollaavat.
    const a4 = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const sorc = a4.put(0, 'sorcerer', 20.5, 15.5);
    const friend = a4.put(0, 'swordsman', 22.5, 15.5);
    friend.stance = 'dontAttack';

    // heal
    sorc.hp = 35; sorc.mana = 100; sorc.attackedAt = a4.w.tick; sorc.foughtAt = -1e9;
    friend.hp = 10;
    const healStartTick = a4.w.tick;
    a4.run(8 * TPS);
    a4.command({ unitIds: [sorc.id], kind: 'cast', spell: 'heal', targetId: friend.id });
    a4.until(() => sorc.mana < 100 - 20, 60);
    expect(sorc.foughtAt).toBeLessThan(0);
    a4.run(healStartTick + 15 * TPS - a4.w.tick);
    expect(sorc.hp).toBeCloseTo(35 + maxHpOf(a4.w, sorc) * 0.05, 2);

    // cloak
    sorc.hp = 35; sorc.mana = 100; sorc.attackedAt = a4.w.tick; sorc.foughtAt = -1e9;
    const cloakStartTick = a4.w.tick;
    a4.run(8 * TPS);
    a4.command({ unitIds: [sorc.id], kind: 'cast', spell: 'cloak', targetId: friend.id });
    a4.until(() => friend.cloakUntil > a4.w.tick, 60);
    expect(sorc.foughtAt).toBeLessThan(0);
    a4.run(cloakStartTick + 15 * TPS - a4.w.tick);
    expect(sorc.hp).toBeCloseTo(35 + maxHpOf(a4.w, sorc) * 0.05, 2);

    // fireball nollaa ajastimen
    sorc.hp = 35; sorc.mana = 100; sorc.attackedAt = -1e9; sorc.foughtAt = -1e9;
    a4.command({ unitIds: [sorc.id], kind: 'cast', spell: 'fireball', points: [{ x: 25.5, y: 15.5 }] });
    a4.until(() => sorc.foughtAt > 0, 60);
    const fbHp = sorc.hp, fbTick = sorc.foughtAt;
    a4.run(fbTick + 10 * TPS - a4.w.tick);
    expect(sorc.hp).toBe(fbHp);
    a4.run(5 * TPS);
    expect(sorc.hp).toBeCloseTo(fbHp + maxHpOf(a4.w, sorc) * 0.05, 2);

    // mindControl nollaa ajastimen
    const foe4 = passive(a4, 24.5, 15.5);
    a4.run(1);
    sorc.hp = 35; sorc.mana = 100; sorc.attackedAt = -1e9; sorc.foughtAt = -1e9;
    a4.command({ unitIds: [sorc.id], kind: 'cast', spell: 'mindControl', targetId: foe4.id });
    a4.until(() => foe4.thrall !== null, 60);
    expect(sorc.foughtAt).toBeGreaterThan(0);
    const mcHp = sorc.hp, mcTick = sorc.foughtAt;
    a4.run(mcTick + 10 * TPS - a4.w.tick);
    expect(sorc.hp).toBe(mcHp);
    a4.run(5 * TPS);
    expect(sorc.hp).toBeCloseTo(mcHp + maxHpOf(a4.w, sorc) * 0.05, 2);
  });

  it('koneet ja valejoukko eivät parane passiivisesti edes yli 30 sekunnissa', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const kinds: UnitKind[] = ['catapult', 'flyingWagon', 'mole', 'decoy'];
    const units = kinds.map((k, i) => a.put(0, k, 20.5 + i * 2, 20.5));
    const startHp = new Map<Unit, number>();
    for (const u of units) {
      const hp = Math.floor(maxHpOf(a.w, u) * 0.5);
      u.hp = hp;
      u.attackedAt = a.w.tick;
      startHp.set(u, hp);
    }

    a.run(35 * TPS);
    for (const u of units) {
      expect(u.hp).toBe(startHp.get(u));
    }
  });

  it('elävät joukot paranevat myös sotasumussa (live: false) ja uusi kunto näkyy niiden palatessa valoon', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    // Sijoitetaan joukko oman kuninkaan käskyalueen reunalle (kuningas kohdassa 17.5, 15.5, säde 11).
    const u = a.put(0, 'swordsman', 28.0, 15.5);
    u.hp = 60;
    u.attackedAt = a.w.tick;
    a.run(1);
    expect(a.own(u)?.live).toBe(true);
    expect(a.own(u)?.hp).toBe(60);

    // Käsketään joukko sotasumuun pois valosta ja käskyalueelta.
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 36.5, y: 15.5 }] });
    a.until(() => !a.own(u)?.live && !u.active, 400);
    const seenInFog = a.own(u)!.hp;
    expect(seenInFog).toBe(60);

    // Odotetaan sotasumussa 25 sekuntia: todellinen HP paranee, mutta pelaajan haamu näyttää yhä vanhaa.
    a.run(25 * TPS);
    expect(a.own(u)?.live).toBe(false);
    expect(u.hp).toBeGreaterThan(seenInFog + 10);
    expect(a.own(u)?.hp).toBe(seenInFog);

    // Kun joukko tulee taas valoon (kuningas liikkuu lähemmäs), päivittynyt HP näkyy heti.
    a.command({ unitIds: [a.me.king.id], kind: 'move', points: [{ x: 28.5, y: 15.5 }] });
    a.until(() => a.own(u)?.live === true, 400);
    expect(a.own(u)?.hp).toBe(Math.ceil(u.hp));
    expect(a.own(u)!.hp).toBeGreaterThan(seenInFog + 10);
  });
});
