// Manaaja: kaatuneet, luurangot, ruumiin räjäytys ja kuolleen muisti (UUDET_JOUKOT.md, luku 5).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { knownFoodUsed, refresh } from '../src/sim/belief';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { setDevClimate } from '../src/sim/climate';
import { leavesCorpse, skeletonOf } from '../src/sim/corpses';
import { CORPSE_BLAST, CORPSES, RAISED, SPELLS } from '../src/sim/data';
import { parseClientMessage } from '../src/net/protocol';
import { forgeLetter } from '../src/sim/deceit';
import { release } from '../src/sim/magic';
import { startCourier } from '../src/sim/messengers';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { T, TPS, idx, type CommandSpec, type PlayerId, type SpellKind, type UnitKind, type UpgradeKind, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { buildOmniscientView } from '../src/sim/view';
import { damageOf, maxHpOf, rangeOf, refreshPower, type Unit } from '../src/sim/world';
import { judgeCorpse, skeletonText } from '../src/ui/corpse-cast';
import { autocastOf, buildCommand, isCommandable, nextAutocast, pickBox, recipients } from '../src/ui/logic';
import { spellFail } from '../src/ui/magic';
import { letterOrder } from '../src/ui/read-letter';
import { DUEL, FOUR, arena, gap, type Arena } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

type Upgrades = Record<UpgradeKind, number>;
const duel = (shape?: (t: Uint8Array) => void): Arena => arena('true', shape, undefined, { seats: DUEL, seasons: false, dayNight: false });
const necro = (a: Arena, x: number, y: number, by: PlayerId = 0): Unit => { const u = a.put(by, 'necromancer', x, y); u.mana = 100; return u; };
const kill = (...us: Unit[]): void => { for (const u of us) { u.hp = 0; u.dead = true; } };
/** Kaatunut kohdassa (x, y). */
function body(a: Arena, kind: UnitKind, x: number, y: number, owner: PlayerId = 1): Unit { const u = a.put(owner, kind, x, y); kill(u); a.run(1); return u; }
/** Käsky suoraan joukolle, vaikka se on kaukana kuninkaasta. */
const tell = (a: Arena, u: Unit, spec: Partial<CommandSpec>): void => receiveOrder(a.w, u, makeOrder(a.w, u.owner, { unitIds: [u.id], kind: 'move', points: [], ...spec }, [u], a.w.ground[u.team]!.slice()));
const zap = (a: Arena, u: Unit, spell: SpellKind, at: Vec): void => { tell(a, u, { kind: 'cast', spell, points: [{ x: at.x, y: at.y }] }); };
const cast = (a: Arena, u: Unit, spell: SpellKind, at: Vec): void => { zap(a, u, spell, at); a.until(() => u.current?.kind !== 'cast', 400); };
const bones = (a: Arena, by: Unit): Unit[] => a.w.units.filter((u) => u.raised?.by === by.id);
/** Nostaa kaatuneesta luurangon manaajan viereen. */
function rise(a: Arena, m: Unit, kind: UnitKind, owner: PlayerId = 1): Unit {
  const c = body(a, kind, m.x + 1, m.y, owner), before = new Set(a.w.units);
  m.mana = 100;
  cast(a, m, 'raiseDead', c);
  return a.w.units.find((u) => !before.has(u))!;
}
/** Vihollisen viestinviejä, jolla on vietävä käsky. */
function courier(a: Arena, x: number, y: number, spec: Partial<CommandSpec>, owner: PlayerId = 1): Unit {
  const to = a.put(owner, 'archer', 60.5, 90.5), u = a.put(owner, 'messenger', x, y);
  to.rooted = true;
  startCourier(a.w, u, makeOrder(a.w, owner, { unitIds: [to.id], kind: 'move', points: [], ...spec }, [to], a.w.ground[to.team]!.slice()), [{ id: to.id, kind: to.kind, at: { x: to.x, y: to.y }, route: [] }]);
  return u;
}

describe('kaatuneet', () => {
  it('elävästä maajoukosta jää ruumis minuutiksi, talvella kahdeksi', () => {
    for (const [season, seconds] of [['summer', 60], ['winter', 120]] as const) {
      const a = duel();
      setDevClimate(a.w, { season });
      const u = body(a, 'swordsman', 30.5, 30.5);
      expect(a.w.corpses.map((c) => [c.id, c.kind, c.until - c.tick])).toEqual([[u.id, 'swordsman', seconds * TPS]]);
      a.run(seconds * TPS - 1);
      expect(a.w.corpses.length).toBe(1);
      a.run(1);
      expect(a.w.corpses).toEqual([]);
    }
  });

  it('koneesta, laivasta, valejoukosta, luurangosta, kyyhkystä ja kuninkaasta ei jää ruumista', () => {
    const none: UnitKind[] = ['catapult', 'mole', 'flyingWagon', 'powderCart', 'battleship', 'decoy', 'skeleton', 'skeletonArcher', 'skeletonRider', 'pigeon', 'commander'];
    for (const k of none) expect([k, leavesCorpse(k)]).toEqual([k, false]);
    for (const k of ['worker', 'scout', 'messenger', 'giant', 'griffinRider', 'minicommander', 'necromancer'] as UnitKind[]) expect([k, leavesCorpse(k)]).toEqual([k, true]);
  });

  it('hukkuneesta, kyydissä kuolleesta ja veden päältä pudonneesta ei jää ruumista, maalle pudonneesta griipistä jää', () => {
    const a = duel((t) => { for (let y = 28; y < 34; y++) for (let x = 40; x < 50; x++) t[idx(x, y)] = T.WATER; });
    body(a, 'griffinRider', 45.5, 30.5);
    expect(a.w.corpses).toEqual([]);
    const rider = a.put(1, 'swordsman', 30.5, 30.5);
    rider.aboard = 12345;
    kill(rider);
    a.run(1);
    expect(a.w.corpses).toEqual([]);
    body(a, 'griffinRider', 30.5, 30.5);
    expect(a.w.corpses.map((c) => c.kind)).toEqual(['griffinRider']);
  });

  it('ruumiita on rajattu määrä, ja rakennuksen alle jäänyt katoaa', () => {
    const a = duel();
    for (let i = 0; i < 25; i++) { kill(...Array.from({ length: 10 }, (_, k) => a.put(1, 'worker', 30.5 + k, 30.5 + (i % 10)))); }
    a.run(1);
    expect(a.w.corpses.length).toBe(CORPSES.max);
    const b = duel();
    body(b, 'worker', 30.5, 30.5);
    b.raise('farm', 30, 30, 1);
    b.run(1);
    expect(b.w.corpses).toEqual([]);
  });

  it('pelaaja näkee kaatuneen vain valossa, eikä näkymä kerro, mitä se kantoi', () => {
    const a = duel();
    const near = courier(a, 20.5, 15.5, { points: [{ x: 70, y: 70 }] }), far = a.put(1, 'swordsman', 55.5, 30.5);
    kill(near, far);
    a.run(1);
    expect(a.w.corpses.length).toBe(2);
    const seen = a.view().corpses!;
    expect(seen.map((c) => [c.id, c.team])).toEqual([[near.id, 1]]);
    expect(Object.keys(seen[0]!).sort()).toEqual(['id', 'kind', 'team', 'tick', 'until', 'x', 'y']);
    expect(a.view(1).corpses).toEqual([]); // omistajakaan ei tiedä kaukaisesta kaatuneestaan
    a.put(0, 'scout', 55.5, 33.5);
    expect(a.view().corpses!.map((c) => c.id)).toEqual([near.id]); // kaukainen scout ei ole yhteydessä
    expect(buildOmniscientView(a.w, 0, 1).corpses!.length).toBe(2);
  });
});

describe('nosta kaatunut', () => {
  it('luuranko muistaa aseensa', () => {
    const want: Partial<Record<UnitKind, UnitKind>> = {
      archer: 'skeletonArcher', centaur: 'skeletonArcher', cavalry: 'skeletonRider', minicommander: 'skeletonRider', scout: 'skeletonRider', messenger: 'skeletonRider',
      swordsman: 'skeleton', spearman: 'skeleton', giant: 'skeleton', worker: 'skeleton', spy: 'skeleton', sorcerer: 'skeleton', shieldBearer: 'skeleton',
    };
    for (const [from, to] of Object.entries(want)) expect([from, skeletonOf(from as UnitKind)]).toEqual([from, to]);
  });

  it('maksaa 15 manaa, kuluttaa ruumiin ja antaa 40 % kestosta ja 60 % vahingosta omistajan kertoimilla', () => {
    const a = duel(), m = necro(a, 20.5, 15.5);
    a.foe.power.swordsman = { ...a.foe.power.swordsman, hp: 200, damage: 1.5 };
    const c = body(a, 'swordsman', 23.5, 15.5), food = knownFoodUsed(a.w, a.b);
    m.mana = 50;
    cast(a, m, 'raiseDead', c);
    const [s] = bones(a, m);
    expect(s).toMatchObject({ kind: 'skeleton', owner: 0, master: 0, hp: 80 });
    expect([a.w.corpses.length, maxHpOf(a.w, s!)]).toEqual([0, 80]);
    expect(50 - m.mana).toBeGreaterThan(SPELLS.raiseDead.mana - 1);
    expect(50 - m.mana).toBeLessThanOrEqual(SPELLS.raiseDead.mana);
    const rate = (k: UnitKind): number => { const x = STATS[k].weapon!; return (x.dmgMin + x.dmgMax) / 2 / x.cooldown; };
    expect(damageOf(a.w, s!) * rate('skeleton')).toBeCloseTo(0.6 * 1.5 * rate('swordsman'));
    // Näkymät kertovat saman keston, eikä luuranko vie ruokaa.
    expect(a.own(s!)).toMatchObject({ hp: 80, maxHp: 80, raised: { by: m.id, until: s!.raised!.until } });
    expect(knownFoodUsed(a.w, a.b)).toBe(food);
  });

  it('luurankojousimies ampuu nostajansa jousilla ja nuolilla: kaatuneen omistajan nuolet eivät periydy, aseet periytyvät', () => {
    // Vahinko sekunnissa suhteessa kehittämättömän jousimiehen vahinkoon.
    const share = (mine: Partial<Upgrades>, theirs: Partial<Upgrades>, kind: 'archer' | 'centaur' = 'archer', owner: PlayerId = 1): { share: number; range: number } => {
      const a = duel(), m = necro(a, 20.5, 15.5);
      Object.assign(a.foe.upgrades, theirs); refreshPower(a.foe);
      Object.assign(a.me.upgrades, mine); refreshPower(a.me);
      const s = rise(a, m, kind, owner), old = STATS[kind].weapon!, own = STATS.skeletonArcher.weapon!, by = a.w.players[owner]!.multipliers.damage;
      const rate = (x: typeof old): number => (x.dmgMin + x.dmgMax) / 2 / x.cooldown;
      return { share: (damageOf(a.w, s) * rate(own)) / rate(old) / by, range: rangeOf(a.w, s) };
    };
    const near = (got: { share: number; range: number }, share: number, range: number): void => { expect(got.share).toBeCloseTo(share, 9); expect(got.range).toBeCloseTo(range, 9); };
    near(share({}, {}), 0.6, 5.5);
    near(share({ bows: 3, arrows: 3 }, {}), 0.6 * 1.3, 7);
    near(share({}, { bows: 3, arrows: 3 }), 0.6, 5.5);
    near(share({ bows: 1, arrows: 1 }, { bows: 3, arrows: 3, weapons: 2 }, 'centaur'), 0.6 * 1.3, 6);
    near(share({ arrows: 3, weapons: 3 }, {}, 'archer', 0), 0.6 * 1.6, 5.5); // oma kaatunut: lisä tulee kerran
  });

  it('kesken luurangon elinajan valmistunut kehitys vaikuttaa siihen heti, mutta ei lähitaistelijaan', () => {
    const a = duel(), m = necro(a, 20.5, 15.5), archer = rise(a, m, 'archer'), sword = rise(a, m, 'swordsman');
    const was = [damageOf(a.w, archer), damageOf(a.w, sword)] as const, reach = rangeOf(a.w, sword);
    Object.assign(a.me.upgrades, { bows: 2, arrows: 2 }); refreshPower(a.me);
    expect(damageOf(a.w, archer) / was[0]).toBeCloseTo(1.2, 9);
    expect([damageOf(a.w, sword), rangeOf(a.w, sword), rangeOf(a.w, archer)]).toEqual([was[1], reach, 6.5]);
  });

  it('vihollinen näkee luurangon oikean keston mutta ei muuta', () => {
    const a = duel(), m = necro(a, 78.5, 70.5), s = rise(a, m, 'giant');
    const seen = a.view(1).enemies.find((e) => e.id === s.id)!;
    expect(seen).toMatchObject({ kind: 'skeleton', hp: Math.ceil(s.hp), maxHp: Math.round(STATS.giant.hp * RAISED.hp) });
    expect('raised' in seen).toBe(false);
  });

  it('aseettomastakin nouseva lyö, mutta heikosti', () => {
    const a = duel(), m = necro(a, 20.5, 15.5), s = rise(a, m, 'worker'), w = STATS.skeleton.weapon!;
    expect(s.hp).toBe(20);
    expect(damageOf(a.w, s) * (w.dmgMin + w.dmgMax) / 2).toBeCloseTo(RAISED.minHit);
  });

  it('kestää 60 sekuntia ja hajoaa ilman ruumista ja lokiviestiä', () => {
    const a = duel(), m = necro(a, 20.5, 15.5), s = rise(a, m, 'archer', 0);
    s.hp = 5;
    a.run(58 * TPS);
    expect([s.dead, s.hp]).toEqual([false, 5]); // ei parane itsestään
    const logs = a.b.log.length;
    a.run(3 * TPS);
    expect([s.dead, a.own(s), a.w.corpses.length]).toEqual([true, undefined, 0]);
    expect(a.b.log.length).toBe(logs);
  });

  it('enintään viisi manaajaa kohti, eikä epäonnistunut loitsu kuluta manaa tai ruumista', () => {
    const a = duel(), m = necro(a, 20.5, 15.5), other = necro(a, 20.5, 20.5);
    for (let i = 0; i < RAISED.max; i++) rise(a, m, 'worker', 0);
    expect(bones(a, m).length).toBe(5);
    const c = body(a, 'worker', 21.5, 17.5, 0);
    m.mana = 50;
    cast(a, m, 'raiseDead', c);
    expect([bones(a, m).length, a.w.corpses.length]).toEqual([5, 1]);
    expect(m.mana).toBeGreaterThanOrEqual(50);
    expect(a.texts().at(-1)).toBe('Manaajalla on jo 5 luurankoa.');
    cast(a, other, 'raiseDead', c); // toisella on omat paikkansa
    expect(bones(a, other).length).toBe(1);
  });

  it('valitsee lähimmän ruumiin ruudun säteeltä, ja tyhjästä kerrotaan', () => {
    const a = duel(), m = necro(a, 20.5, 15.5);
    kill(a.put(1, 'worker', 23.5, 15.5), a.put(1, 'archer', 24.5, 15.5));
    a.run(1);
    cast(a, m, 'raiseDead', { x: 24.3, y: 15.5 });
    expect(bones(a, m).map((u) => u.kind)).toEqual(['skeletonArcher']);
    m.mana = 60;
    cast(a, m, 'raiseDead', { x: 20.5, y: 19.5 });
    expect(bones(a, m).length).toBe(1);
    expect(m.mana).toBeGreaterThanOrEqual(60);
    expect(a.texts().at(-1)).toBe('Tässä ei ole kaatunutta.');
  });

  it('manaaja kävelee ensin kantamalle', () => {
    const a = duel(), m = necro(a, 20.5, 15.5);
    body(a, 'swordsman', 32.5, 15.5);
    zap(a, m, 'raiseDead', { x: 32.5, y: 15.5 });
    a.until(() => bones(a, m).length === 1, 300);
    expect(m.x).toBeGreaterThan(25);
  });
});

describe('luurankojen ohjaus', () => {
  it('seuraa manaajaa eikä tottele käskyjä', () => {
    const a = duel(), m = necro(a, 20.5, 15.5), s = rise(a, m, 'swordsman');
    a.command({ unitIds: [s.id], kind: 'move', points: [{ x: 5, y: 40 }], stance: 'dontAttack' });
    tell(a, s, { points: [{ x: 5, y: 40 }], stance: 'dontAttack' });
    expect([s.active, s.current, s.queue.length, s.stance]).toEqual([null, null, 0, 'fireAtWill']);
    tell(a, m, { points: [{ x: 35, y: 35 }] });
    a.until(() => m.active === null, 400);
    a.run(2 * TPS);
    expect(gap(s, m)).toBeLessThan(4);
  });

  it('manaajaa ei voi käskeä seuraamaan omaa luurankoaan', () => {
    const a = duel(), m = necro(a, 20.5, 15.5), s = rise(a, m, 'swordsman');
    a.command({ unitIds: [m.id], kind: 'follow', targetId: s.id });
    a.run(1);
    expect([m.followId, s.followId]).toEqual([0, m.id]);
  });

  it('hyökkää lähellä olevan kimppuun mutta ei jahtaa kauas manaajasta', () => {
    const a = duel(), m = necro(a, 20.5, 25.5), s = rise(a, m, 'cavalry'), foe = a.put(1, 'worker', 25.5, 25.5);
    foe.hp = 1e6;
    a.until(() => foe.hp < 1e6, 60);
    tell(a, foe, { points: [{ x: 60, y: 25 }] });
    let far = 0;
    a.run(12 * TPS, () => { far = Math.max(far, gap(s, m)); });
    expect(far).toBeLessThan(RAISED.leash + 2);
    expect(gap(s, m)).toBeLessThan(4);
  });

  it('menee manaajan edellä sinne, minne manaaja käsketään hyökkäämään, ja iskee samaan rakennukseen', () => {
    const a = duel(), m = necro(a, 20.5, 25.5), s = rise(a, m, 'swordsman'), farm = a.raise('farm', 36, 25, 1), hp = farm.hp;
    tell(a, m, { kind: 'attack', points: [{ x: 37, y: 26 }], targetId: farm.id });
    a.until(() => s.siege === farm.id, 400);
    expect(s.x).toBeGreaterThan(m.x);
    a.run(5 * TPS);
    expect(farm.hp).toBeLessThan(hp);
  });

  it('hajoaa, kun manaaja kuolee tai vaihtaa puolta', () => {
    const a = duel(), m = necro(a, 20.5, 25.5), s = rise(a, m, 'swordsman');
    kill(m);
    a.run(1);
    expect([s.dead, a.w.corpses.map((c) => c.kind)]).toEqual([true, ['necromancer']]);

    const b = duel(), n = necro(b, 40.5, 40.5), z = rise(b, n, 'swordsman'), thief = b.put(1, 'sorcerer', 44.5, 40.5);
    thief.mana = 100;
    receiveOrder(b.w, thief, makeOrder(b.w, 1, { unitIds: [thief.id], kind: 'cast', spell: 'mindControl', targetId: n.id, points: [{ x: n.x, y: n.y }] }, [thief], b.w.ground[1]!.slice()));
    b.until(() => n.thrall !== null, 60);
    expect(z.dead).toBe(true);
    // Hallittu manaaja nostaa hallitsijalleen, ja hallinnan päättyessä luurangot hajoavat.
    const c = body(b, 'archer', n.x + 1, n.y + 1);
    n.mana = 100;
    b.command({ unitIds: [n.id], kind: 'cast', spell: 'raiseDead', points: [{ x: c.x, y: c.y }] }, 1);
    b.until(() => bones(b, n).length === 1, 60);
    const own = bones(b, n)[0]!;
    expect(own.owner).toBe(1);
    release(b.w, n);
    b.run(1);
    expect(own.dead).toBe(true);
  });

  it('luurankoa ei voi ottaa hallintaan', () => {
    const a = duel(), m = necro(a, 40.5, 40.5), s = rise(a, m, 'swordsman'), thief = a.put(1, 'sorcerer', 43.5, 40.5);
    thief.mana = 100;
    refresh(a.w, a.w.players[1]!.belief!);
    receiveOrder(a.w, thief, makeOrder(a.w, 1, { unitIds: [thief.id], kind: 'cast', spell: 'mindControl', targetId: s.id, points: [{ x: s.x, y: s.y }] }, [thief], a.w.ground[1]!.slice()));
    a.run(5);
    expect(s.thrall).toBeNull();
    expect(thief.mana).toBeGreaterThanOrEqual(100);
    expect(spellFail('mindControl', { id: 1, kind: 'skeleton', at: s, side: 'foe' })).toMatch(/Luurankoa/);
  });

  it('kaukana nostettu näkyy vasta yhteydessä, ja tieto poistuu ajan loputtua', () => {
    const a = duel(), m = necro(a, 50.5, 50.5), s = rise(a, m, 'swordsman');
    expect(a.own(s)).toBeUndefined();
    m.x = s.x = 20.5; m.y = 20.5; s.y = 21.5;
    a.run(1);
    expect(a.own(s)?.live).toBe(true);
    m.x = s.x = 50.5; m.y = 50.5; s.y = 51.5;
    a.run(2);
    expect(a.own(s)?.live).toBe(false);
    a.w.tick = s.raised!.until - 1;
    a.run(2);
    expect(a.own(s)).toBeUndefined();
    expect(a.texts().some((t) => /[Ll]uuran/.test(t))).toBe(false);
  });
});

describe('ruumiin räjäytys', () => {
  it('tekee 50–65 vahinkoa 1,25 ruudun säteellä, myös omiin, ja ruumis poistuu', () => {
    const a = duel(), m = necro(a, 20.5, 25.5);
    const c = body(a, 'worker', 25.5, 25.5), put = (o: PlayerId, x: number, y: number): Unit => { const u = a.put(o, 'spy', x, y); u.hp = 1000; return u; };
    const foe = put(1, 25.6, 25.4), own = put(0, 25.4, 25.6), edge = put(1, 26.6, 25.5), out = put(1, 27.2, 25.5);
    m.mana = 60;
    cast(a, m, 'corpseBlast', c);
    const lost = (u: Unit): number => 1000 - u.hp;
    expect(lost(foe)).toBeGreaterThanOrEqual(CORPSE_BLAST.dmgMin);
    expect(lost(foe)).toBeLessThanOrEqual(CORPSE_BLAST.dmgMax);
    expect(lost(own)).toBe(lost(foe));
    expect(lost(edge)).toBeCloseTo(lost(foe) / 2);
    expect([lost(out), a.w.corpses.length]).toEqual([0, 0]);
    expect(60 - m.mana).toBeGreaterThan(SPELLS.corpseBlast.mana - 1);
  });

  it('räjähdys näkyy sille, joka näkee paikan, mutta pimeässä seisova manaaja ei', () => {
    const a = duel(), m = necro(a, 64.5, 75.5);
    const c = body(a, 'worker', 70.9, 75.5);
    for (const u of [a.foe.king]) { u.x = 78.5; u.y = 75.5; u.hp = 1e5; }
    a.run(1);
    const b = a.w.players[1]!.belief!;
    expect([b.enemies.some((e) => e.id === m.id), a.view(1).corpses?.length]).toEqual([false, 1]);
    zap(a, m, 'corpseBlast', c);
    a.run(1);
    expect(a.w.corpses).toEqual([]);
    expect(a.view(1).hits.map((h) => [h.kind, h.from.x])).toEqual([['fireball', c.x]]);
  });
});

describe('kuolleen muisti', () => {
  it('lukee kaatuneen viestinviejän käskyn kirjeeksi, ja ruumis jää', () => {
    const a = duel(), m = necro(a, 20.5, 25.5), u = courier(a, 23.5, 25.5, { kind: 'attack', points: [{ x: 33, y: 44 }], stance: 'fireAtWill' });
    kill(u);
    a.run(1);
    m.mana = 50;
    cast(a, m, 'deadMemory', u);
    const [read] = a.view().readLetters!;
    expect(read).toMatchObject({ id: 1, kind: 'messenger', letter: { kind: 'attack', at: { x: 33, y: 44 }, stance: 'fireAtWill', unitKinds: ['archer'], from: { x: u.x, y: u.y } } }); // ei kerro, missä käskyn lähettänyt kuningas oli
    expect(a.texts().at(-1)).toBe('Kuolleen muisti: viestinviejä kantoi käskyä.');
    expect([a.w.corpses.length, a.view(1).readLetters]).toEqual([1, []]);
    expect(m.mana).toBeLessThan(50 - SPELLS.deadMemory.mana + 1);
    expect(letterOrder(read!.letter)).toBe('Hyökkää');
  });

  it('väärennetystä käskystä luetaan väärennös, eikä kirje kerro väärentämisestä', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR, seasons: false, dayNight: false });
    // Pelaaja 1 hallitsee pelaajan 0 viestinviejää, väärentää sen käskyn, ja kaatunut luetaan.
    const u = courier(a, 60.5, 60.5, { points: [{ x: 10, y: 10 }] }, 0), mage = a.put(1, 'sorcerer', 63.5, 60.5), m = necro(a, 63.5, 62.5, 1);
    mage.mana = 100;
    a.run(1);
    receiveOrder(a.w, mage, makeOrder(a.w, 1, { unitIds: [mage.id], kind: 'cast', spell: 'mindControl', targetId: u.id, points: [{ x: u.x, y: u.y }] }, [mage], a.w.ground[1]!.slice()));
    a.until(() => u.thrall !== null, 60);
    expect(forgeLetter(a.w, 1, u.id, { kind: 'stop', at: null })).toBe('ok');
    kill(u);
    a.run(1);
    cast(a, m, 'deadMemory', u);
    const memory = m.learned[0] ?? null, letter = memory?.letter ?? a.view(1).readLetters?.[0]?.letter;
    expect(letter).toMatchObject({ kind: 'stop', at: null });
    expect(letter!.recipients).toEqual([{ id: expect.any(Number), kind: 'archer', on: true }]);
  });

  it('tiedustelijan piirros yhdistyy karttaan: maasto tulee, omat pysyvät oikeina eikä vihollismerkintöjä katoa', () => {
    const a = arena('blank', (t) => { t[idx(60, 60)] = T.FOREST; }, undefined, { seats: DUEL, seasons: false, dayNight: false });
    const m = necro(a, 20.5, 25.5), u = a.put(1, 'scout', 23.5, 25.5), own = a.put(0, 'archer', 61.5, 61.5);
    a.raise('gate', 58, 60, 1);
    drawDisc(u.sketch!, a.w.ground[1]!, 60, 60, 5, a.w.tick);
    drawDisc(u.sketch!, a.w.ground[1]!, 15, 15, 5, a.w.tick);
    u.sketch!.marks.set(own.id, { id: own.id, kind: 'archer', x: 61.5, y: 61.5, tick: a.w.tick });
    a.b.chart.marks.set(777, { id: 777, kind: 'giant', x: 62.5, y: 60.5, tick: 0 });
    kill(u);
    a.run(1);
    cast(a, m, 'deadMemory', u);
    const { terrain, marks } = a.view().chart;
    expect([terrain[idx(60, 60)], terrain[idx(58, 60)], terrain[idx(15, 15)]]).toEqual([T.FOREST, T.BUILDING, a.w.ground[0]![idx(15, 15)]]);
    expect([marks.has(own.id), marks.has(777)]).toEqual([false, true]);
    expect(a.texts().at(-1)).toMatch(/tiedustelija oli piirtänyt karttaa/);
  });

  it('tyhjästä kaatuneesta kerrotaan, eikä manaa kulu', () => {
    const a = duel(), m = necro(a, 20.5, 25.5);
    const empty = a.put(1, 'messenger', 23.5, 25.5), fresh = a.put(1, 'spy', 20.5, 28.5), own = a.put(0, 'scout', 18.5, 22.5), sword = a.put(1, 'swordsman', 17.5, 28.5);
    fresh.sketch = emptyChart();
    kill(empty, fresh, own, sword);
    a.run(1);
    m.mana = 70;
    for (const [c, text] of [[empty, /ei ollut käskyä/], [fresh, /ei ollut käskyä/], [own, /ei ole kaatunutta viestinviejää/], [sword, /ei ole kaatunutta viestinviejää/]] as const) {
      cast(a, m, 'deadMemory', c);
      expect(a.texts().at(-1)).toMatch(text);
      a.run(3 * TPS);
    }
    expect(m.mana).toBeGreaterThanOrEqual(70);
  });

  it('kaukana luettu tulee pelaajalle vasta, kun manaaja on taas yhteydessä', () => {
    const a = duel(), m = necro(a, 50.5, 50.5), u = courier(a, 52.5, 50.5, { points: [{ x: 33, y: 44 }] });
    kill(u);
    a.run(1);
    cast(a, m, 'deadMemory', u);
    a.run(TPS);
    expect([a.view().readLetters, a.texts().length]).toEqual([[], 0]);
    m.x = 20.5; m.y = 20.5;
    a.run(1);
    expect(a.view().readLetters!.length).toBe(1);
    expect(m.learned).toEqual([]);
    a.run(TPS);
    expect(a.view().readLetters!.length).toBe(1);
  });
});

describe('manaajan käyttöliittymä', () => {
  it('luurankoa ei voi valita eikä se saa käskyjä', () => {
    const a = duel(), m = necro(a, 20.5, 15.5), s = rise(a, m, 'swordsman'), view = a.view();
    const bone = view.own.find((u) => u.id === s.id)!, caster = view.own.find((u) => u.id === m.id)!;
    expect([isCommandable(bone), isCommandable(caster)]).toEqual([false, true]);
    expect(recipients([bone, caster], 'move').map((u) => u.id)).toEqual([m.id]);
    const screen = (u: typeof bone) => ({ id: u.id, kind: u.kind, sx: 5, sy: 5, raised: !!u.raised });
    expect(pickBox([screen(bone), screen(caster)], { x0: 0, y0: 0, x1: 9, y1: 9 })).toEqual([m.id]);
    expect(skeletonText([caster], view.own, view.tick)).toMatch(/^Luurankoja 1\/5, seuraava hajoaa \d+ s kuluttua$/);
    expect(skeletonText([bone], view.own, view.tick)).toBeNull();
  });

  it('tähtäys kertoo, mitä nousee tai miksi loitsu ei onnistu', () => {
    const a = duel(), m = necro(a, 20.5, 15.5);
    kill(a.put(1, 'archer', 23.5, 15.5), a.put(0, 'messenger', 23.5, 19.5));
    a.run(1);
    const view = a.view(), units = view.own.filter((u) => u.id === m.id), at = { x: 23.7, y: 15.6 };
    const good = judgeCorpse('raiseDead', view, units, at);
    expect(good.lines[0]!.text).toBe('Kaatunut jousimies: nousee luurankojousimies');
    expect(good.intent).toMatchObject({ type: 'cast', spell: 'raiseDead', casterId: m.id, at: { x: 23.5, y: 15.5 } });
    expect(good.aim!.spots!.length).toBe(2);
    const miss = judgeCorpse('raiseDead', view, units, { x: 30, y: 30 });
    expect([miss.intent, miss.lines[0]!.text]).toEqual([null, 'Osoita kaatunutta']);
    const own = judgeCorpse('deadMemory', view, units, { x: 23.5, y: 19.5 });
    expect([own.intent, own.aim!.spots]).toEqual([null, []]); // oma viestinviejä ei kelpaa
    const poor = judgeCorpse('corpseBlast', view, units.map((u) => ({ ...u, mana: 3 })), at);
    expect([poor.intent, poor.lines.at(-1)!.text]).toEqual([null, 'Mana ei riitä: tarvitaan 25, nyt 3']);
    const five = Array.from({ length: RAISED.max }, (_, i) => ({ ...units[0]!, id: 900 + i, kind: 'skeleton' as const, raised: { by: m.id, until: 999 } }));
    const full = judgeCorpse('raiseDead', { ...view, own: [...view.own, ...five] }, units, at);
    expect([full.intent, full.lines[0]!.text]).toEqual([null, 'Manaajalla on jo 5 luurankoa']);
  });
});

describe('automaattinosto', () => {
  const auto = (a: Arena, x: number, y: number, mana = 100, by: PlayerId = 0): Unit => { const u = necro(a, x, y, by); u.mana = mana; u.autocast = { ...u.autocast, raiseDead: true, repair: false }; return u; };
  const drop = (a: Arena, ...all: [UnitKind, number, number, PlayerId?][]): Unit[] => { const us = all.map(([k, x, y, o = 1]) => a.put(o, k, x, y)); kill(...us); return us; };
  const from = (a: Arena, m: Unit): UnitKind[] => bones(a, m).map((u) => u.raised!.from);

  it('nostaa kantamalla olevan ilman käskyä ja ilman vihollisia, mutta ei kauempaa eikä lähde perään', () => {
    const a = duel(), m = auto(a, 30.5, 30.5);
    drop(a, ['swordsman', 30.5 + SPELLS.raiseDead.range - 0.5, 30.5], ['swordsman', 30.5 - SPELLS.raiseDead.range - 0.5, 30.5]);
    a.run(5 * TPS);
    expect([bones(a, m).length, a.w.corpses.length, m.x, m.y]).toEqual([1, 1, 30.5, 30.5]);
  });

  it('pois päältä ei nosta mitään', () => {
    const a = duel(), m = necro(a, 30.5, 30.5);
    drop(a, ['swordsman', 32.5, 30.5]);
    a.run(5 * TPS);
    expect(bones(a, m)).toEqual([]);
  });

  it('nostaa vahvimman ensin', () => {
    const a = duel(), m = auto(a, 30.5, 30.5, 41);
    drop(a, ['worker', 31.5, 30.5], ['giant', 34.5, 30.5], ['swordsman', 32.5, 30.5]);
    a.run(5 * TPS);
    expect(from(a, m)).toEqual(['giant']);
  });

  it('jättää aina 25 manaa, mutta itse loitsittua raja ei koske', () => {
    const a = duel(), m = auto(a, 30.5, 30.5, 38);
    const [c] = drop(a, ['swordsman', 32.5, 30.5], ['swordsman', 33.5, 30.5]);
    a.run(2);
    expect(bones(a, m)).toEqual([]);
    let least = 100;
    a.run(10 * TPS, () => { least = Math.min(least, m.mana); });
    expect(bones(a, m).length).toBe(1);
    expect(least).toBeGreaterThanOrEqual(25);
    cast(a, m, 'raiseDead', a.w.corpses[0] ?? c!);
    expect(bones(a, m).length).toBe(2);
    expect(m.mana).toBeLessThan(25);
  });

  it('säästää vihollisen luettavat kuolleen muistille, mutta nostaa omat', () => {
    const a = duel(), m = auto(a, 30.5, 30.5);
    drop(a, ['messenger', 32.5, 30.5], ['scout', 32.5, 31.5], ['spy', 32.5, 29.5], ['messenger', 33.5, 30.5, 0]);
    a.run(10 * TPS);
    expect(from(a, m)).toEqual(['messenger']);
    expect(a.w.corpses.map((c) => [c.kind, c.owner])).toEqual([['messenger', 1], ['scout', 1], ['spy', 1]]);
  });

  it('pysähtyy viiteen luurankoon, ja toinen manaaja nostaa omansa', () => {
    const a = duel(), m = auto(a, 30.5, 30.5), all = Array.from({ length: 12 }, (_, i): [UnitKind, number, number] => ['swordsman', 28.5 + (i % 4), 32.5 + Math.floor(i / 4)]);
    drop(a, ...all);
    a.run(20 * TPS, () => { m.mana = 100; });
    expect([bones(a, m).length, a.w.corpses.length]).toEqual([5, 7]);
    expect(a.texts().some((t) => t.includes('luurankoa'))).toBe(false); // rajasta ei valiteta itsestään
    const other = auto(a, 31.5, 30.5);
    a.run(20 * TPS, () => { m.mana = other.mana = 100; });
    expect([bones(a, m).length, bones(a, other).length, a.w.corpses.length]).toEqual([5, 5, 2]);
  });

  it('ei paljasta näkymätöntä manaajaa eikä sotke pelaajan omaa loitsua', () => {
    const a = duel(), m = auto(a, 30.5, 30.5);
    drop(a, ['swordsman', 32.5, 30.5]);
    m.cloakUntil = a.w.tick + 2 * TPS;
    a.run(2 * TPS - 2);
    expect(bones(a, m)).toEqual([]);
    a.run(4);
    expect(bones(a, m).length).toBe(1);

    const b = duel(), n = auto(b, 30.5, 30.5);
    n.autocast = { ...n.autocast, raiseDead: false, repair: false };
    const [, far] = drop(b, ['giant', 31.5, 30.5], ['archer', 44.5, 30.5]);
    b.run(1);
    zap(b, n, 'raiseDead', far!);
    n.autocast = { ...n.autocast, raiseDead: true, repair: false };
    b.until(() => bones(b, n).length > 0, 400);
    expect(from(b, n)).toEqual(['archer']);
  });

  it('tila kulkee käskynä vain loitsun osaavalle', () => {
    const a = duel(), k = a.me.king, m = necro(a, k.x + 2, k.y), s = a.put(0, 'sorcerer', k.x - 2, k.y);
    a.run(1);
    expect(a.own(m)!.autocast).toEqual({ mindControl: false, heal: false, raiseDead: false, repair: false });
    a.command({ unitIds: [m.id, s.id], kind: 'none', autocast: { spell: 'raiseDead', on: true } });
    a.command({ unitIds: [m.id, s.id], kind: 'none', autocast: { spell: 'heal', on: true } });
    expect([a.own(m)!.autocast, a.own(s)!.autocast]).toEqual([{ mindControl: false, heal: false, raiseDead: true, repair: false }, { mindControl: false, heal: true, raiseDead: false, repair: false }]);
    const units = [a.own(m)!, a.own(s)!];
    expect(autocastOf(units, new Map(), 'raiseDead')).toMatchObject({ tally: 'all', of: 1 });
    expect(nextAutocast(units, new Map(), 'raiseDead')).toBe(false);
    expect(buildCommand(units, { type: 'autocast', spell: 'raiseDead', on: false })!.unitIds).toEqual([m.id]);
    expect(parseClientMessage(JSON.stringify({ t: 'cmd', spec: { unitIds: [1], kind: 'none', points: [], autocast: { spell: 'raiseDead', on: true } } }))).not.toBeNull();
  });
});

it('sama ottelu etenee samalla tavalla', () => {
  const play = (): string => {
    const a = duel(), m = necro(a, 30.5, 30.5);
    for (let i = 0; i < 4; i++) kill(a.put(1, (['swordsman', 'archer', 'cavalry', 'giant'] as const)[i]!, 32.5, 29.5 + i));
    for (let i = 0; i < 4; i++) a.put(1, 'swordsman', 38.5, 29.5 + i);
    a.run(1);
    for (const c of a.w.corpses.slice(0, 3)) { cast(a, m, 'raiseDead', c); m.mana = 100; }
    cast(a, m, 'corpseBlast', a.w.corpses[0]!);
    a.run(15 * TPS);
    return JSON.stringify([a.w.units.map((u) => [u.id, u.x, u.y, u.hp, u.target]), a.w.corpses.map((c) => c.id), a.w.rng.next()]);
  };
  expect(play()).toBe(play());
});
