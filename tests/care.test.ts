// Pienet parannukset (docs/VAIHE3.md): työläisten pako, rakennusten korjaaminen ja ryhmän pysyminen koossa.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { BUILDINGS, REPAIR, trainInfo } from '../src/sim/data';
import { T, TPS, idx, type CommandSpec } from '../src/sim/types';
import { rectDist } from '../src/sim/places';
import { maxHpOf, type Building, type Unit } from '../src/sim/world';
import { arena, FOUR, gap, type Arena } from './arena';

const MINE = { x: 24, y: 15 };
const home = (a: Arena): Building => a.w.buildings.find((b) => b.kind === 'main')!;
/** Tyynni vihollinen, joka ei itse lyö. */
const scare = (a: Arena, x: number, y: number): Unit => { const u = a.put(1, 'swordsman', x, y); u.stance = 'dontAttack'; u.rooted = true; return u; };
const calm = (a: Arena): void => { a.me.king.stance = 'dontAttack'; };

describe('työläisten pako', () => {
  const miner = (): { a: Arena; u: Unit } => {
    const a = arena('true', undefined, undefined, { mines: [MINE] }), u = a.put(0, 'worker', 22.5, 17.5);
    calm(a);
    a.command({ unitIds: [u.id], kind: 'gather', points: [{ x: 24.5, y: 15.5 }] });
    a.until(() => u.worked > 5);
    return { a, u };
  };

  it('kaivaja juoksee päärakennukselle ja palaa töihin, kun vihollisia ei ole näkynyt viiteen sekuntiin', () => {
    const { a, u } = miner(), foe = scare(a, 26.3, 16.5), gold = a.me.gold;
    a.until(() => rectDist(u, home(a)) <= 1.05, 10 * TPS);
    expect(a.own(u)!.job).toBe('gold');
    a.run(8 * TPS); // kaivoksen vieressä seisova vihollinen näkyy päärakennuksen valossa
    expect(rectDist(u, home(a))).toBeLessThanOrEqual(1.05);
    foe.hp = 0; foe.dead = true;
    a.run(TPS);
    expect(u.fleeUntil).toBeGreaterThan(a.w.tick);
    a.until(() => a.me.gold > gold, 40 * TPS);
    expect(u.gather).toEqual({ kind: 'gold', tile: idx(24, 15) });
  });

  it('pakenee lähimpään torniin, mutta ei aseetonta, näkymätöntä eikä kaukaista', () => {
    const { a, u } = miner();
    a.raise('archerTower', 26, 20, 0).cool = 1e6;
    a.put(1, 'worker', 26.5, 17.5).rooted = true;
    a.put(1, 'swordsman', 25.5, 18.5).cloakUntil = 1e6;
    a.w.units.at(-1)!.stance = 'dontAttack';
    scare(a, u.x + 4.6, u.y - 2);
    a.run(2 * TPS);
    expect(u.fleeUntil).toBe(0);
    scare(a, u.x + 2, u.y - 3);
    a.run(3 * TPS);
    const tower = a.w.buildings.find((b) => b.kind === 'archerTower')!;
    expect(rectDist(u, tower)).toBeLessThan(1.2);
  });

  it('pelaajan liikekäsky voittaa pelon, ja rakentaja pakenee vasta osumasta', () => {
    const a = arena(), mover = a.put(0, 'worker', 30.5, 30.5), builder = a.put(0, 'worker', 40.5, 60.5);
    a.me.gold = a.me.wood = 1000;
    scare(a, 34.5, 32.5); scare(a, 43.5, 64.5);
    a.command({ unitIds: [a.me.king.id], kind: 'none', stance: 'dontAttack' });
    mover.gather = null;
    Object.assign(mover, { x: 25.5, y: 25.5, post: { x: 25.5, y: 25.5 } });
    const order = (u: Unit, spec: Partial<CommandSpec>): void => { a.b.ghosts.get(u.id)!.live = true; a.command({ unitIds: [u.id], ...spec }); };
    order(mover, { points: [{ x: 36.5, y: 34.5 }] });
    order(builder, { kind: 'build', building: 'farm', points: [{ x: 42, y: 61 }] });
    a.until(() => gap(mover, { x: 36.5, y: 34.5 }) < 1, 200);
    a.until(() => a.w.buildings.some((b) => b.kind === 'farm' && b.builders === 1), 200);
    a.run(20);
    expect(builder.fleeUntil).toBe(0);
    builder.hp -= 5; builder.attackedAt = a.w.tick;
    a.run(2);
    expect(builder.fleeUntil).toBeGreaterThan(a.w.tick);
    expect(builder.build).not.toBeNull(); // työ jatkuu, kun vaara on ohi
  });
});

describe('korjaaminen', () => {
  const hurt = (kind: 'farm' | 'barracks' | 'cannonTower', share: number) => {
    const a = arena(), b = a.raise(kind, 20, 18), u = a.put(0, 'worker', 19.5, 17.5);
    if (kind === 'cannonTower') b.cool = 1e9;
    b.hp = b.maxHp * (1 - share);
    a.me.gold = a.me.wood = 1000;
    a.run(1);
    a.b.log = [];
    return { a, b, u };
  };

  it('maksaa ja kestää vaurion mukaan, ja työläinen palaa aiempaan työhönsä', () => {
    const { a, b, u } = hurt('barracks', 0.5);
    a.command({ unitIds: [u.id], kind: 'repair', buildingId: b.id });
    a.until(() => b.builders === 1, 200);
    expect(a.own(u)!.job).toBe('repair');
    expect(a.view().buildings.find((o) => o.id === b.id)!.builders).toBe(1);
    const ticks = a.until(() => b.hp === b.maxHp, 2000);
    expect(ticks / TPS).toBeCloseTo(BUILDINGS.barracks.seconds * REPAIR.time * 0.5, 0);
    expect(1000 - a.me.gold).toBeCloseTo(BUILDINGS.barracks.cost.gold * REPAIR.cost * 0.5, -0.5);
    expect(Math.abs(1000 - a.me.wood - BUILDINGS.barracks.cost.wood * REPAIR.cost * 0.5)).toBeLessThanOrEqual(1);
    expect(Number.isInteger(a.me.gold) && Number.isInteger(a.me.wood)).toBe(true);
    a.run(2);
    expect([u.build, u.current, b.builders]).toEqual([null, null, 0]);
  });

  it('kuningas korjaa nopeammin, ja sen voi laittaa jonoon', () => {
    const { a, b } = hurt('cannonTower', 0.2), c = a.raise('farm', 12, 20);
    c.hp = 100;
    a.command({ unitIds: [a.me.king.id], kind: 'repair', buildingId: b.id, then: [{ kind: 'repair', points: [], strength: 1, buildingId: c.id }] });
    expect(a.own(a.me.king)!.queue.map((q) => q.kind)).toEqual(['repair']);
    a.until(() => b.hp === b.maxHp, 400);
    a.until(() => c.hp === c.maxHp, 600);
    expect(a.me.gold).toBeLessThan(1000);
  });

  it('ehjää, keskeneräistä, vierasta ja keksittyä ei korjata, ja varojen loppuessa työ loppuu', () => {
    const { a, b, u } = hurt('farm', 0), theirs = a.raise('farm', 25, 25, 1);
    theirs.hp = 50;
    for (const buildingId of [b.id, theirs.id, 4242, NaN]) a.command({ unitIds: [u.id], kind: 'repair', buildingId });
    expect([u.current, a.texts()]).toEqual([null, []]);
    b.hp = 40; a.me.gold = 5;
    a.command({ unitIds: [u.id], kind: 'repair', buildingId: b.id });
    a.until(() => u.build === null, 600);
    a.run(1);
    expect([a.me.gold, b.hp < b.maxHp]).toEqual([0, true]);
    expect(a.texts()).toContain('Varat eivät riitä korjaukseen.');
  });
});

describe('koneiden korjaaminen', () => {
  it('työläinen korjaa vaurioituneen oman katapultin: hinta ja kesto vaurion mukaan ja palaa aiempaan keruutyöhön', () => {
    const a = arena('true', undefined, undefined, { mines: [MINE] });
    calm(a);
    const u = a.put(0, 'worker', 22.5, 17.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [{ x: 24.5, y: 15.5 }] });
    a.until(() => u.worked > 5, 400);

    const cat = a.put(0, 'catapult', u.x, u.y + 1);
    const maxHp = maxHpOf(a.w, cat);
    const share = 0.5;
    cat.hp = maxHp * (1 - share);
    a.me.gold = a.me.wood = 1000;
    a.run(1);
    a.b.log = [];

    a.command({ unitIds: [u.id], kind: 'repair', targetId: cat.id });
    a.run(1);
    expect(a.own(u)!.job).toBe('repair');
    const ticks = a.until(() => cat.hp === maxHp, 2000) + 1;

    const info = trainInfo('catapult', a.me.faction);
    expect(ticks / TPS).toBeCloseTo(info.seconds * REPAIR.time * share, 0);
    expect(Math.abs(1000 - a.me.gold - info.cost.gold * REPAIR.cost * share)).toBeLessThanOrEqual(1);
    expect(Math.abs(1000 - a.me.wood - info.cost.wood * REPAIR.cost * share)).toBeLessThanOrEqual(1);
    expect(Number.isInteger(a.me.gold) && Number.isInteger(a.me.wood)).toBe(true);

    const goldAfter = a.me.gold;
    a.run(2);
    expect([u.build, u.current]).toEqual([null, null]);
    expect(u.gather).toEqual({ kind: 'gold', tile: idx(24, 15) });
    a.until(() => a.me.gold > goldAfter, 40 * TPS);
  });

  it('kuningas korjaa vaurioituneen M.O.L.E:n kolme kertaa nopeammin kuin työläinen', () => {
    const a = arena();
    a.me.gold = a.me.wood = 2000;
    const w = a.put(0, 'worker', 22.5, 20.5);
    const mWorker = a.put(0, 'mole', 23.5, 20.5);
    const mKing = a.put(0, 'mole', a.me.king.x + 1, a.me.king.y);
    const maxHp = maxHpOf(a.w, mWorker);
    mWorker.hp = maxHp * 0.5;
    mKing.hp = maxHp * 0.5;
    a.run(1);

    a.command({ unitIds: [w.id], kind: 'repair', targetId: mWorker.id });
    a.command({ unitIds: [a.me.king.id], kind: 'repair', targetId: mKing.id });

    let kingTicks = 0, workerTicks = 0;
    a.until(() => {
      if (!kingTicks && mKing.hp === maxHp) kingTicks = a.w.tick;
      if (!workerTicks && mWorker.hp === maxHp) workerTicks = a.w.tick;
      return kingTicks > 0 && workerTicks > 0;
    }, 2000);

    expect(kingTicks).toBeLessThan(workerTicks);
    expect(workerTicks / kingTicks).toBeCloseTo(3, 1);
  });

  it('työläinen korjaa lentävän vaunun maasta sen alta, mutta veden päällä oleva epäonnistuu siististi', () => {
    const a = arena('true', (t) => {
      for (let y = 12; y <= 22; y++) for (let x = 22; x <= 30; x++) t[idx(x, y)] = T.WATER;
    });
    a.me.gold = a.me.wood = 2000;
    const reachable = a.put(0, 'flyingWagon', 19.5, 17.5);
    const overWater = a.put(0, 'flyingWagon', 25.5, 17.5);
    const maxHp = maxHpOf(a.w, reachable);
    reachable.hp = maxHp * 0.8;
    overWater.hp = maxHp * 0.8;
    const u = a.put(0, 'worker', 18.5, 17.5);
    a.run(1);
    a.b.log = [];

    a.command({ unitIds: [u.id], kind: 'repair', targetId: reachable.id });
    a.until(() => reachable.hp === maxHp, 1500);
    a.run(2);
    expect(u.build).toBeNull();

    a.command({ unitIds: [u.id], kind: 'repair', targetId: overWater.id });
    a.until(() => u.build === null && u.current === null, 600);
    a.run(1);
    expect(overWater.hp).toBeLessThan(maxHp);
    expect(a.texts()).toContain('Rakentaja ei pääse rakennuspaikalle.');
  });

  it('työläinen juoksee hitaasti liikkuvan vaurioituneen katapultin perässä ja korjaa sen', () => {
    const a = arena();
    a.me.gold = a.me.wood = 1000;
    const cat = a.put(0, 'catapult', 20.5, 20.5);
    const maxHp = maxHpOf(a.w, cat);
    cat.hp = maxHp * 0.7;
    const u = a.put(0, 'worker', 17.5, 20.5);
    a.run(1);

    a.command({ unitIds: [cat.id], kind: 'move', points: [{ x: 42.5, y: 20.5 }] });
    a.command({ unitIds: [u.id], kind: 'repair', targetId: cat.id });
    a.until(() => cat.hp === maxHp, 1000);
    a.run(2);
    expect(cat.x).toBeGreaterThan(24);
    expect([u.build, u.current]).toEqual([null, null]);
  });

  it('maan alla olevaa M.O.L.E:a ei voi käskeä korjattavaksi, ja kesken työn kaivautuminen lopettaa korjauksen siististi', () => {
    const a = arena();
    a.me.gold = a.me.wood = 1000;
    const burrowed = a.put(0, 'mole', 21.5, 14.5);
    const surface = a.put(0, 'mole', 21.5, 20.5);
    const u = a.put(0, 'worker', 20.5, 20.5);
    const maxHp = maxHpOf(a.w, surface);
    burrowed.hp = maxHp * 0.5;
    surface.hp = maxHp * 0.5;
    a.command({ unitIds: [burrowed.id], kind: 'none', burrow: true });
    a.until(() => burrowed.burrowed, 200);
    a.run(1);

    a.command({ unitIds: [u.id], kind: 'repair', targetId: burrowed.id });
    expect([u.build, u.current]).toEqual([null, null]);

    // Korjaus alkaa pinnalla, ja kun M.O.L.E kaivautuu kesken työn, korjaus päättyy siististi
    const startHp = surface.hp;
    a.command({ unitIds: [u.id], kind: 'repair', targetId: surface.id });
    a.until(() => surface.hp > startHp, 200);

    a.command({ unitIds: [surface.id], kind: 'none', burrow: true });
    a.until(() => surface.burrowed && u.build === null && u.current === null, 300);
    expect(surface.hp).toBeLessThan(maxHp);
  });

  it('työläinen ja kuningas voivat korjata liittolaisen koneita ja hinta menee korjaajan omistajalta', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const ally = a.w.players[2]!;
    a.me.gold = a.me.wood = 2000;
    ally.gold = ally.wood = 0;

    const allyCat = a.put(2, 'catapult', 20.5, 16.5);
    const allyWagon = a.put(2, 'flyingWagon', 21.5, 18.5);
    const allyMole = a.put(2, 'mole', a.me.king.x + 1, a.me.king.y);
    const catMax = maxHpOf(a.w, allyCat), wagonMax = maxHpOf(a.w, allyWagon), moleMax = maxHpOf(a.w, allyMole);
    allyCat.hp = catMax * 0.5;
    allyWagon.hp = wagonMax * 0.8;
    allyMole.hp = moleMax * 0.6;

    const w1 = a.put(0, 'worker', 19.5, 16.5);
    const w2 = a.put(0, 'worker', 20.5, 18.5);
    a.run(1);

    a.command({ unitIds: [w1.id], kind: 'repair', targetId: allyCat.id });
    a.command({ unitIds: [w2.id], kind: 'repair', targetId: allyWagon.id });
    a.command({ unitIds: [a.me.king.id], kind: 'repair', targetId: allyMole.id });

    a.until(() => allyCat.hp === catMax && allyWagon.hp === wagonMax && allyMole.hp === moleMax, 2500);
    expect(a.me.gold).toBeLessThan(2000);
    expect(a.me.wood).toBeLessThan(2000);
    expect([ally.gold, ally.wood]).toEqual([0, 0]);
  });

  it('varojen loppuessa koneen korjaus pysähtyy ja lokiin tulee ilmoitus', () => {
    const a = arena();
    const cat = a.put(0, 'catapult', 21.5, 20.5);
    const u = a.put(0, 'worker', 20.5, 20.5);
    const maxHp = maxHpOf(a.w, cat);
    const startHp = maxHp * 0.5;
    cat.hp = startHp;
    a.me.gold = 5;
    a.me.wood = 1000;
    a.run(1);
    a.b.log = [];

    a.command({ unitIds: [u.id], kind: 'repair', targetId: cat.id });
    a.until(() => u.build === null, 600);
    a.run(1);
    expect(a.me.gold).toBe(0);
    expect(cat.hp).toBeGreaterThan(startHp);
    expect(cat.hp).toBeLessThan(maxHp);
    expect(a.texts()).toContain('Varat eivät riitä korjaukseen.');
  });
});

describe('ryhmä pysyy koossa', () => {
  it('samalla käskyllä lähteneet kulkevat tuntemattoman esteen samalta puolelta', () => {
    // Kohtisuorassa oleva tuntematon järvi: pienikin ero lähtöpaikassa ratkaisisi muuten, kummalta puolelta se kierretään.
    const a = arena('blank', (t) => { for (let y = 12; y < 40; y++) for (let x = 45; x < 49; x++) t[idx(x, y)] = T.WATER; });
    const us = Array.from({ length: 6 }, (_, i) => a.put(0, 'worker', 23.5, 23.5 + i));
    a.command({ unitIds: us.map((u) => u.id), points: [{ x: 70.5, y: 26.5 }] });
    let widest = 0;
    a.run(2000, () => { if (a.w.tick % 10 === 0) for (const u of us) if (u.active) widest = Math.max(widest, ...us.filter((o) => o.active).map((o) => gap(o, u))); });
    for (const u of us) expect(gap(u, { x: 70.5, y: 26.5 })).toBeLessThan(4);
    expect(widest).toBeLessThan(10);
  });
});
