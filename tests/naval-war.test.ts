// Merisota (SAARISTO_JA_ILMASOTA.md, vaihe 3): sotalaivat, lippulaiva, tulilaiva, sukellusvene sekä talven jäänmurto.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { ViewDecoder, ViewEncoder } from '../src/net/codec';
import { PROTOCOL_VERSION, parseClientMessage } from '../src/net/protocol';
import { syncHoldings } from '../src/sim/belief';
import { canTrain, train } from '../src/sim/buildings';
import { AIRCRAFT, BIG_SHIPS, FACTIONS, FIRE_SHIP, FLAGSHIP, MINI_RADIUS, SHIPS, SUB_SHORE, TRAINING, UNIT_LIMITS, trainInfo } from '../src/sim/data';
import { auraOf, breakIce, iceToAvoid, nearLand } from '../src/sim/naval';
import { isSea } from '../src/sim/regions';
import { T, TPS, idx, type Faction, type ProductKind, type UnitKind, type Vec } from '../src/sim/types';
import { STATS, armorFactor, isChief, layerOf } from '../src/sim/units';
import { blast, noticeable } from '../src/sim/weapons';
import type { Building, Unit } from '../src/sim/world';
import { DUEL, arena, gap, type Arena } from './arena';

beforeAll(() => setLang('en'));
afterAll(() => setLang(DEFAULT_LANG));

/** Sama kenttä kuin tests/sea.test.ts: salmi x = 45..56 erottaa saaret A (x < 45) ja B (x > 56). B:n keskellä on järvi. */
const STRAIT = { x0: 45, x1: 56 };
function sea(t: Uint8Array): void {
  for (let y = 0; y < 96; y++) for (let x = STRAIT.x0; x <= STRAIT.x1; x++) t[idx(x, y)] = T.WATER;
  for (let y = 56; y <= 66; y++) for (let x = 70; x <= 80; x++) t[idx(x, y)] = T.WATER;
}
/** Saaren B sisällä kapea kanava (y = 20, x = 60..75) ja leveämpi kanava (y = 26..28, x = 60..75), molemmat omia merialueitaan. */
function channels(t: Uint8Array): void {
  sea(t);
  for (let x = 60; x <= 75; x++) t[idx(x, 20)] = T.WATER;
  for (let y = 26; y <= 28; y++) for (let x = 60; x <= 75; x++) t[idx(x, y)] = T.WATER;
}
type Opts = Parameters<typeof arena>[3];
const isles = (opts: Opts = {}, chart: 'true' | 'blank' = 'true', shape = sea): Arena =>
  arena(chart, shape, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false, ...opts });
const rich = (a: Arena): void => { a.me.gold = 50000; a.me.wood = 50000; };
const buy = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
const dummy = (a: Arena, kind: UnitKind, x: number, y: number, owner: 0 | 1 = 1): Unit => {
  const u = a.put(owner, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; u.hp = 1e6; return u;
};
const kingAt = (a: Arena, x: number, y: number, id: 0 | 1 = 0): void => {
  const k = a.w.players[id].king;
  Object.assign(k, { x, y, px: x, py: y }); k.post = { x, y }; k.stance = 'dontAttack';
  a.run(1);
};
const p = (x: number, y: number): Vec => ({ x, y });
/** Futuristic tech: kaikki omat joukot ovat yhteydessä, joten käskyt menevät perille heti ilman lähettejä. */
const radio = (a: Arena, owner: 0 | 1 = 0): void => { a.raise('futuristicTech', owner === 0 ? 4 : 88, 4, owner); };
const tileOf = (u: Vec): number => idx(Math.floor(u.x), Math.floor(u.y));
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };
const WAR: readonly UnitKind[] = ['fighterShip', 'antiAirShip', 'battleship', 'flagship'];

describe('laivat ja niiden arvot', () => {
  it('kuusi uutta laivaa tehdään telakalla luvun 6 arvoilla', () => {
    expect(TRAINING.fighterShip).toEqual({ cost: { gold: 140, wood: 110 }, food: 3, seconds: 24 });
    expect(TRAINING.antiAirShip).toEqual({ cost: { gold: 170, wood: 120 }, food: 3, seconds: 28 });
    expect(TRAINING.battleship).toEqual({ cost: { gold: 420, wood: 320 }, food: 7, seconds: 60, research: 'heavyShips' });
    expect(TRAINING.flagship).toEqual({ cost: { gold: 600, wood: 450 }, food: 8, seconds: 120, requires: ['castle'], research: 'heavyShips' });
    for (const f of ['brute', 'noble'] as const) expect(trainInfo('flagship', f).seconds, f).toBe(120); // puolen aikakerroin ei vaikuta
    expect(TRAINING.fireShip).toEqual({ cost: { gold: 60, wood: 80 }, food: 1, seconds: 14, faction: 'brute', research: 'explosives' });
    expect(TRAINING.submarine).toEqual({ cost: { gold: 180, wood: 120 }, food: 2, seconds: 35, faction: 'noble', research: 'diving' });
    const row = (k: UnitKind) => {
      const s = STATS[k], w = s.weapon;
      return [s.hp, s.armor, +(s.speed * TPS).toFixed(3), w ? [w.range, w.dmgMin, w.dmgMax, w.cooldown / TPS, w.splash] : null];
    };
    expect(row('fighterShip')).toEqual([320, 1, 2.55, [5, 14, 18, 1.4, 0]]);
    expect(row('antiAirShip')).toEqual([420, 1, 1.95, [7, 16, 22, 1.5, 0]]);
    expect(row('battleship')).toEqual([1100, 4, 1.125, [7, 50, 65, 3.5, 1.25]]);
    expect(row('flagship')).toEqual([1400, 5, 0.675, [6, 30, 40, 2.5, 0]]);
    expect(STATS.flagship.shore).toMatchObject({ range: 16, dmgMin: 12, dmgMax: 18, cooldown: TPS / 2, splash: 0.75, outside: 0.5, look: 'cannon', fells: false, building: 1.3, hits: ['ground'] });
    for (const k of ['battleship', 'submarine'] as const) expect(STATS[k].shore, k).toBeNull(); // muiden maatykki: shore-guns.test.ts
    expect(row('fireShip').slice(0, 3)).toEqual([120, 0, 2.7]);
    expect(FIRE_SHIP).toMatchObject({ damage: 190, radius: 2 });
    expect(STATS.fireShip.weapon).toMatchObject({ splash: 2, outside: 1 }); // täysi vahinko koko säteellä
    expect(row('submarine')).toEqual([120, 0, 1.65, null]);
    expect(STATS.submarine.sight).toBeCloseTo(9 * Math.SQRT2, 1);
    for (const k of [...WAR, 'fireShip', 'submarine'] as const) expect(SHIPS.has(k)).toBe(true);
  });

  it('tulilaiva vain Brutelle, sukellusvene vain Noblelle; factionin kertoimet koskevat neljää muuta', () => {
    for (const faction of ['brute', 'noble'] as Faction[]) {
      const a = isles({ faction });
      rich(a);
      a.me.research.push('explosives', 'heavyShips', 'diving');
      a.raise('farm', 30, 30); a.raise('farm', 33, 30); a.raise('farm', 36, 30); a.raise('farm', 30, 33);
      a.raise('castle', 26, 14);
      const yard = a.raise('shipyard', 42, 30);
      for (const k of ['fighterShip', 'antiAirShip', 'battleship', 'flagship', 'transportShip'] as const) expect(canTrain(a.w, 0, yard.id, k, 0), `${faction} ${k}`).toBe('ok');
      expect(canTrain(a.w, 0, yard.id, 'fireShip', 0)).toBe(faction === 'brute' ? 'ok' : 'notPossible');
      expect(canTrain(a.w, 0, yard.id, 'submarine', 0)).toBe(faction === 'noble' ? 'ok' : 'notPossible');
      const f = FACTIONS[faction], power = a.me.power;
      for (const k of WAR) {
        expect(power[k].hp).toBe(Math.round(STATS[k].hp * f.hp));
        expect(power[k].damage).toBeCloseTo(f.damage, 6);
        expect(trainInfo(k as 'battleship', faction).cost.gold).toBe(Math.round(TRAINING[k as 'battleship'].cost.gold * f.cost / 5) * 5);
      }
      const own = faction === 'brute' ? 'fireShip' : 'submarine';
      expect(power[own].hp).toBe(STATS[own].hp);
      expect(power[own].damage).toBe(1);
      expect(trainInfo(own, faction)).toEqual(TRAINING[own]);
    }
  });

  it('kertoimet: hävittäjälaiva × 1,75 kuljetuslaivaan, ilmatorjunta × 2,6 lentäviin ja × 0,4 isoihin laivoihin', () => {
    const a = isles();
    const at = (x: number, y: number) => p(x, y);
    const hurt = (shooter: UnitKind, target: UnitKind): number => {
      const t = a.put(1, target, AIRCRAFT.has(target) ? 30.5 : 50.5, 60.5);
      t.hp = 1e4; // hauraskin kohde kestää koko vahingon, jotta kerroin näkyy
      const before = t.hp;
      blast(a.w, 0, at(t.x, t.y), 0.1, STATS[shooter].weapon!, 100, -1);
      const lost = before - t.hp;
      kill(t);
      a.run(1);
      return lost / (100 * armorFactor(a.foe.power[target].armor));
    };
    expect(hurt('fighterShip', 'transportShip')).toBeCloseTo(1.75, 6);
    expect(hurt('fighterShip', 'fighterShip')).toBeCloseTo(1, 6);
    for (const k of ['fighter', 'bomber', 'airTransport', 'flyingWagon'] as const) expect(hurt('antiAirShip', k), k).toBeCloseTo(2.6, 6);
    for (const k of ['fighterShip', 'fireShip'] as const) expect(hurt('antiAirShip', k), k).toBeCloseTo(1, 6);
    for (const k of ['transportShip', 'battleship', 'flagship'] as const) expect(hurt('antiAirShip', k), k).toBeCloseTo(0.4, 6);
    expect([...BIG_SHIPS].sort()).toEqual(['battleship', 'flagship', 'transportShip']);
    // Soutuvene: normaali vahinko.
    const m = a.put(1, 'messenger', 48.5, 70.5);
    a.run(1);
    expect(m.rowing).toBe(true);
    const before = m.hp;
    blast(a.w, 0, p(m.x, m.y), 0.1, STATS.antiAirShip.weapon!, 10, -1);
    expect(before - m.hp).toBeCloseTo(10 * armorFactor(a.foe.power.messenger.armor), 6);
  });

  it('laivoihin osuvat myös lähitaistelijat mutta eivät hävittäjä eikä rocket tower; laivojen tykit eivät osu maajoukkoihin (paitsi taistelulaivan; lippulaivalla on maalle oma ase)', () => {
    const a = isles();
    expect(STATS.fighter.weapon!.hits).not.toContain('sea');
    for (const k of ['swordsman', 'spearman', 'cavalry', 'giant', 'archer', 'catapult', 'sorcerer', 'bomber', 'flyingWagon', ...WAR] as const) expect(STATS[k].weapon!.hits, k).toContain('sea');
    for (const k of ['fighterShip', 'antiAirShip', 'flagship', 'fireShip'] as const) {
      expect(STATS[k].weapon!.hits, k).not.toContain('ground');
      expect(STATS[k].weapon!.building, k).toBe(0);
    }
    expect(STATS.battleship.weapon!.hits).toContain('ground');
    expect(STATS.battleship.weapon!.building).toBe(2);
    expect(layerOf(a.put(0, 'battleship', 50.5, 50.5))).toBe('sea');
  });
});

describe('taistelu merellä', () => {
  it('taistelulaiva (× 2) ja lippulaiva ampuvat rantaan 6 ruudun päästä, muut vain käskystä aivan rannasta', () => {
    for (const kind of ['battleship', 'fighterShip', 'antiAirShip', 'flagship'] as const) {
      const a = isles();
      kingAt(a, 20.5, 20.5);
      radio(a);
      const ship = a.put(0, kind, 51.5, 40.5);
      const sw = dummy(a, 'swordsman', 57.5, 40.5);
      a.run(8 * TPS);
      const shells = kind === 'battleship' || kind === 'flagship';
      if (shells) expect(sw.hp, kind).toBeLessThan(1e6);
      else expect(sw.hp, kind).toBe(1e6);
      kill(sw);
      const farm = a.raise('farm', 59, 30, 1), full = farm.hp;
      a.command({ unitIds: [ship.id], kind: 'attack', points: [p(60, 31)], targetId: farm.id });
      a.run(25 * TPS);
      expect(farm.hp, kind).toBeLessThan(full);
      expect(isSea(a.w.ground[0][tileOf(ship)])).toBe(true);
    }
  });

  it('taistelulaiva hakee rakennuksen luo kantamalleen vettä pitkin ja tekee siihen kaksinkertaisen vahingon', () => {
    const a = isles();
    kingAt(a, 20.5, 20.5);
    radio(a);
    const ship = a.put(0, 'battleship', 48.5, 60.5);
    const farm = a.raise('farm', 59, 30, 1), full = farm.hp;
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(60, 31)], targetId: farm.id });
    a.until(() => farm.hp < full, 60 * TPS);
    expect(Math.hypot(ship.x - 60, ship.y - 31)).toBeLessThan(STATS.battleship.range + 2);
    expect(isSea(a.w.ground[0][tileOf(ship)])).toBe(true);
    // Yksi osuma: 50–65 × 2 rakennuksen panssarin läpi.
    expect(full - farm.hp).toBeGreaterThan(50 * 2 * 0.5);
  });

  it('katapultti yltää taistelulaivaa kauemmas, joten sillä voi puolustaa rantaa', () => {
    expect(STATS.catapult.range).toBe(8.5);
    expect(STATS.catapult.range).toBeGreaterThan(STATS.battleship.range);
    const a = isles();
    kingAt(a, 20.5, 20.5);
    radio(a);
    const ship = a.put(0, 'battleship', 49.5, 40.5);
    ship.hold = true;
    ship.rooted = true;
    const cat = a.put(1, 'catapult', 57.5, 40.5);
    cat.rooted = true;
    a.run(15 * TPS);
    expect(ship.hp).toBeLessThan(STATS.battleship.hp);
    expect(cat.hp).toBe(STATS.catapult.hp);
  });

  it('aseistettu laiva väistää lyhyemmän kantaman ampujaa latauksen ajan ja pysyy vedessä; paikkansa pitävä ei väistä', () => {
    const run = (hold: boolean) => {
      const a = isles();
      kingAt(a, 20.5, 20.5);
      radio(a);
      const aa = a.put(0, 'antiAirShip', 50.5, 40.5);
      aa.hold = hold;
      const foe = dummy(a, 'fighterShip', 50.5, 45.5);
      let far = 0, wet = true;
      a.run(12 * TPS, () => { far = Math.max(far, gap(aa, foe)); if (!isSea(a.w.ground[0][tileOf(aa)])) wet = false; });
      return { far, hit: foe.hp < 1e6, wet };
    };
    const kite = run(false), hold = run(true);
    expect(kite.hit && hold.hit).toBe(true);
    expect(kite.wet).toBe(true);
    expect(kite.far).toBeGreaterThan(STATS.fighterShip.range + 0.5);
    expect(kite.far).toBeLessThan(STATS.antiAirShip.range + 1.5);
    expect(hold.far).toBeLessThan(5.2);
  });

  it('laivaston muodostelma ja aluekäskyt antavat laivoille paikat vedestä', () => {
    const a = isles();
    kingAt(a, 40.5, 40.5);
    radio(a);
    const fleet = [0, 1, 2, 3].map((i) => a.put(0, 'fighterShip', 48.5 + (i % 2) * 2, 30.5 + i * 2));
    a.command({ unitIds: fleet.map((u) => u.id), points: [p(51.5, 50.5)], line: [p(44.5, 50.5), p(58.5, 50.5)] });
    a.run(15 * TPS);
    for (const u of fleet) expect(isSea(a.w.ground[0][tileOf(u)])).toBe(true);
    expect(fleet.every((u) => Math.abs(u.y - 50.5) < 0.6)).toBe(true); // yksi linja: ei rivejä lajin mukaan
    a.command({ unitIds: fleet.map((u) => u.id), kind: 'move', fight: true, points: [p(42.5, 70.5)], areaRadius: 8 });
    a.run(15 * TPS);
    for (const u of fleet) expect(isSea(a.w.ground[0][tileOf(u)])).toBe(true);
    expect(fleet.every((u) => gap(u, p(46, 70.5)) < 9)).toBe(true);
  });

  it('telakalta tulevat laivat noudattavat kokoontumispistettä', () => {
    const a = isles();
    rich(a);
    kingAt(a, 40.5, 33.5);
    a.raise('farm', 30, 30); a.raise('farm', 33, 30); a.raise('fortress', 26, 14);
    const yard = a.raise('shipyard', 42, 30);
    yard.rally = { kind: 'move', at: p(50.5, 60.5) };
    expect(buy(a, yard, 'fighterShip')).toBe('ok');
    a.until(() => a.w.units.some((u) => u.kind === 'fighterShip'), 40 * TPS);
    const ship = a.w.units.find((u) => u.kind === 'fighterShip')!;
    a.until(() => gap(ship, p(50.5, 60.5)) < 2.5, 40 * TPS);
  });
});

describe('lippulaiva', () => {
  it('vaatii castlen: fortress ei riitä', () => {
    const a = isles();
    rich(a);
    a.raise('farm', 30, 30); a.raise('farm', 33, 30); a.raise('farm', 36, 30);
    const keep = a.raise('fortress', 26, 14);
    const yard = a.raise('shipyard', 42, 30);
    a.me.research.push('heavyShips');
    expect(canTrain(a.w, 0, yard.id, 'flagship', 0)).toBe('requires');
    expect(canTrain(a.w, 0, yard.id, 'battleship', 0)).toBe('ok');
    keep.kind = 'castle';
    expect(canTrain(a.w, 0, yard.id, 'flagship', 0)).toBe('ok');
  });

  it('niitä saa olla yksi pelaajaa kohti', () => {
    const a = isles();
    rich(a);
    a.raise('farm', 30, 30); a.raise('farm', 33, 30); a.raise('farm', 36, 30); a.raise('castle', 26, 14);
    const yard = a.raise('shipyard', 42, 30);
    a.me.research.push('heavyShips');
    expect(UNIT_LIMITS.flagship).toBe(1);
    expect(buy(a, yard, 'flagship')).toBe('ok');
    expect(buy(a, yard, 'flagship')).toBe('limit');
    a.until(() => a.w.units.some((u) => u.kind === 'flagship'), 125 * TPS);
    syncHoldings(a.w, a.b);
    expect(canTrain(a.w, 0, yard.id, 'flagship', 0)).toBe('limit');
    kill(a.w.units.find((u) => u.kind === 'flagship')!);
    a.run(2);
    syncHoldings(a.w, a.b);
    expect(canTrain(a.w, 0, yard.id, 'flagship', a.b.resources.foodUsed)).toBe('ok');
  });

  it('on kelluva komentaja: 8 ruudun käskyalue, lähellä olevat tottelevat heti, kaukana olevat eivät', () => {
    const a = isles();
    kingAt(a, 15.5, 15.5);
    const flag = a.put(0, 'flagship', 50.5, 60.5);
    const near = a.put(0, 'fighterShip', 50.5, 60.5 + MINI_RADIUS - 1), far = a.put(0, 'fighterShip', 50.5, 60.5 + MINI_RADIUS + 13);
    a.run(1);
    expect(isChief('flagship')).toBe(true);
    expect(flag.stance).toBe('fireAtWill'); // maatykki ampuu itse näkyviin kohteisiin
    expect([flag, near, far].map((u) => a.own(u)!.live)).toEqual([true, true, false]);
    expect(a.view().commandAreas.some((c) => c.x === flag.x && c.r === MINI_RADIUS)).toBe(true);
    a.command({ unitIds: [flag.id, near.id], points: [p(50.5, 40.5)] });
    expect(flag.active !== null && near.active !== null).toBe(true);
    a.command({ unitIds: [far.id], points: [p(50.5, 85.5)] });
    a.run(2);
    expect(far.active).toBeNull(); // ilman lähettiä käsky ei mene perille
  });

  it('viestinviejä lähtee lippulaivalta ja soutaa käskyn perille', () => {
    const a = isles();
    kingAt(a, 15.5, 15.5);
    const flag = a.put(0, 'flagship', 50.5, 50.5);
    a.put(0, 'messenger', 49.5, 51.5);
    const far = a.put(0, 'fighterShip', 50.5, 80.5);
    a.command({ unitIds: [far.id], points: [p(50.5, 88.5)] });
    const couriers = (): Unit[] => a.w.units.filter((u) => u.kind === 'messenger' && u.courier !== null);
    expect(couriers()).toHaveLength(1);
    expect(gap(couriers()[0], flag)).toBeLessThan(2);
    a.until(() => far.active !== null, 60 * TPS);
  });

  it('omat laivat 6 ruudun sisällä tekevät 10 % enemmän vahinkoa', () => {
    const a = isles();
    const flag = a.put(0, 'flagship', 50.5, 50.5);
    const near = a.put(0, 'fighterShip', 50.5, 50.5 + FLAGSHIP.aura - 0.5), far = a.put(0, 'fighterShip', 50.5, 50.5 + FLAGSHIP.aura + 1);
    const enemy = a.put(1, 'fighterShip', 48.5, 50.5), sw = a.put(0, 'swordsman', 43.5, 50.5);
    expect(auraOf(a.w, near)).toBeCloseTo(1.1, 6);
    expect(auraOf(a.w, far)).toBe(1);
    expect(auraOf(a.w, flag)).toBe(1);
    expect(auraOf(a.w, enemy)).toBe(1);
    expect(auraOf(a.w, sw)).toBe(1);
    // Taistelussa: sama ampuja, sama kohde, lippulaiva vieressä tai ei.
    const shots = (withFlag: boolean): number => {
      const b = isles();
      kingAt(b, 20.5, 20.5);
      if (withFlag) { const f = b.put(0, 'flagship', 47.5, 40.5); f.stance = 'dontAttack'; }
      const shooter = b.put(0, 'fighterShip', 50.5, 40.5);
      const target = dummy(b, 'battleship', 50.5, 44.5);
      b.run(30 * TPS);
      expect(shooter.dead).toBe(false);
      return 1e6 - target.hp;
    };
    expect(shots(true) / shots(false)).toBeCloseTo(1.1, 1);
  });
});

describe('tulilaiva', () => {
  it('räjähtää vihollislaivojen keskellä kerran: 190 vahinkoa 2 ruudun säteellä, myös omiin, ja tuhoutuu', () => {
    const a = isles();
    kingAt(a, 20.5, 20.5);
    radio(a);
    const fire = a.put(0, 'fireShip', 50.5, 35.5);
    const targets = [dummy(a, 'fighterShip', 50.5, 40.5), dummy(a, 'transportShip', 52.5, 41.5)];
    const away = dummy(a, 'fighterShip', 50.5, 50.5);
    const friend = a.put(0, 'fighterShip', 52.0, 39.0);
    friend.stance = 'dontAttack'; friend.rooted = true;
    let boom = 0, at = p(0, 0);
    a.until(() => { if (a.w.hits.some((h) => h.kind === 'fireball')) boom++; if (!fire.dead) at = p(fire.x, fire.y); return fire.dead; }, 20 * TPS);
    expect(boom).toBe(1);
    expect(gap(at, targets[0])).toBeLessThanOrEqual(FIRE_SHIP.reach + 0.2);
    expect(gap(at, friend)).toBeLessThanOrEqual(FIRE_SHIP.radius);
    expect(a.w.units.includes(fire)).toBe(false);
    const hit = (u: Unit): number => 1e6 - u.hp;
    expect(hit(targets[0])).toBeCloseTo(FIRE_SHIP.damage * armorFactor(a.foe.power.fighterShip.armor), 3);
    expect(hit(away)).toBe(0);
    expect(friend.hp).toBeLessThan(STATS.fighterShip.hp);
    a.run(5 * TPS);
    expect(hit(targets[0])).toBeCloseTo(FIRE_SHIP.damage * armorFactor(a.foe.power.fighterShip.armor), 3); // vain kerran
  });

  it('upotettu tulilaiva ei räjähdä, eikä tulilaiva tähtää soutuveneisiin', () => {
    const a = isles();
    kingAt(a, 20.5, 20.5);
    radio(a);
    const fire = a.put(0, 'fireShip', 50.5, 35.5);
    fire.hp = 5;
    const guard = a.put(1, 'fighterShip', 50.5, 41.5);
    guard.rooted = true;
    a.until(() => fire.dead, 20 * TPS);
    expect(guard.hp).toBe(a.foe.power.fighterShip.hp);
    expect(a.w.hits.some((h) => h.kind === 'fireball')).toBe(false);

    const b = isles();
    kingAt(b, 20.5, 20.5);
    const f2 = b.put(0, 'fireShip', 50.5, 33.5);
    const m = b.put(1, 'messenger', 50.5, 36.5);
    m.rooted = true;
    b.run(5 * TPS);
    expect(m.rowing).toBe(true);
    expect(f2.dead).toBe(false);
    expect(m.hp).toBe(STATS.messenger.hp);
  });
});

describe('sukellusvene', () => {
  const nobleSub = (x: number, y: number, chart: 'true' | 'blank' = 'true') => {
    const a = isles({ faction: 'noble', seats: DUEL }, chart);
    kingAt(a, 20.5, 20.5);
    radio(a);
    kingAt(a, 80.5, 80.5, 1);
    radio(a, 1);
    const sub = a.put(0, 'submarine', x, y);
    a.run(1);
    return { a, sub };
  };

  it('kaukana rannasta vihollinen ei näe eikä osu siihen; enintään 2 ruudun päässä rannasta näkee ja osuu', () => {
    const { a, sub } = nobleSub(50.5, 40.5);
    expect(sub.dived).toBe(true);
    expect(layerOf(sub)).toBe('deep');
    expect(noticeable(a.w, sub)).toBe(false);
    expect(a.own(sub)!.submerged).toBe(true);
    const hunters = [a.put(1, 'fighterShip', 50.5, 43.5), a.put(1, 'battleship', 52.5, 40.5), a.put(1, 'antiAirShip', 48.5, 38.5)];
    const tower = a.raise('archerTower', 42, 40, 1);
    a.run(6 * TPS);
    expect(sub.hp).toBe(STATS.submarine.hp);
    expect(hunters.every((h) => h.target !== sub.id)).toBe(true);
    expect(a.view(1).enemies.some((e) => e.id === sub.id)).toBe(false);
    expect(tower.hp).toBeGreaterThan(0);
    // Rannan lähelle: näkyy ja siihen osutaan.
    expect(nearLand(a.w, p(46.5, 40.5), SUB_SHORE)).toBe(true);
    Object.assign(sub, { x: 46.5, y: 40.5, px: 46.5, py: 40.5 });
    sub.rooted = true;
    a.run(2);
    expect(sub.dived).toBe(false);
    expect(a.own(sub)!.submerged).toBeUndefined();
    expect(a.view(1).enemies.some((e) => e.id === sub.id)).toBe(true);
    a.until(() => sub.hp < STATS.submarine.hp, 10 * TPS);
  });

  it('piilossa oleva sukellusvene ei näy missään vihollisen tiedossa: näkymä, haamut, osumat, loki eikä verkkoviesti', () => {
    const { a, sub } = nobleSub(50.5, 20.5);
    // Vihollisen laivasto ja tiedustelijat partioivat ympärillä.
    const foes = [a.put(1, 'fighterShip', 50.5, 30.5), a.put(1, 'antiAirShip', 50.5, 10.5), a.put(1, 'battleship', 52.5, 25.5), a.put(1, 'scout', 58.5, 20.5)];
    a.put(1, 'messenger', 49.5, 24.5);
    a.command({ unitIds: [sub.id], points: [p(50.5, 70.5)] });
    for (const f of foes) a.command({ unitIds: [f.id], points: [p(51.5, 75.5)] }, 1);
    const e = new ViewEncoder(), d = new ViewDecoder();
    let checked = 0;
    a.run(30 * TPS, () => {
      if (!sub.dived) return;
      const v = a.view(1), b1 = a.w.players[1].belief!;
      expect(v.enemies.some((x) => x.id === sub.id)).toBe(false);
      expect(b1.ghosts.has(sub.id)).toBe(false);
      expect(b1.enemies.some((x) => x.id === sub.id)).toBe(false);
      expect(v.hits.some((h) => gap(h.to, sub) < 0.5)).toBe(false);
      expect(foes.every((f) => f.target !== sub.id)).toBe(true);
      const bytes = e.encode(v);
      expect(Buffer.from(bytes).toString('latin1').includes('submarine')).toBe(false);
      expect(d.decode(bytes)).toEqual(v);
      checked++;
    });
    expect(checked).toBeGreaterThan(20 * TPS);
    expect(a.texts(1).some((t) => /submarine/i.test(t))).toBe(false);
    expect(sub.hp).toBe(STATS.submarine.hp);
  });

  it('ei hyökkää; piirros siirtyy vain oman telakan luona, ei päärakennuksella', () => {
    expect(STATS.submarine.weapon).toBeNull();
    const { a, sub } = nobleSub(50.5, 80.5, 'blank');
    a.raise('fortress', 26, 14);
    const main2 = a.raise('main', 41, 50);
    const yard = a.raise('shipyard', 42, 30);
    expect(sub.sketch).not.toBeNull();
    a.run(10);
    const seen = idx(52, 80);
    expect(sub.sketch!.terrain[seen]).toBe(T.WATER);
    expect(a.b.chart.terrain[seen]).toBe(T.UNKNOWN);
    // Päärakennuksen vieressä (rannassa) ei luovuteta.
    Object.assign(sub, { x: 46.5, y: 51.5, px: 46.5, py: 51.5 });
    sub.rooted = true;
    a.run(2 * TPS);
    expect(Math.hypot(sub.x - (main2.x + 1.5), sub.y - (main2.y + 1.5))).toBeLessThan(6);
    expect(a.b.chart.terrain[seen]).toBe(T.UNKNOWN);
    // Oman telakan luona luovutetaan.
    Object.assign(sub, { x: 47.5, y: 31.5, px: 47.5, py: 31.5 });
    a.run(2 * TPS);
    expect(Math.hypot(sub.x - (yard.x + 1.5), sub.y - (yard.y + 1.5))).toBeLessThan(7);
    expect(a.b.chart.terrain[seen]).toBe(T.WATER);
  });

  it('palaa käskyn jälkeen telakalle', () => {
    const { a, sub } = nobleSub(47.5, 33.5);
    a.raise('fortress', 26, 14);
    const yard = a.raise('shipyard', 42, 30);
    expect(sub.returnHome).toBe(true);
    a.command({ unitIds: [sub.id], points: [p(50.5, 70.5)] });
    a.until(() => gap(sub, p(50.5, 70.5)) < 2, 40 * TPS);
    a.until(() => Math.hypot(sub.x - (yard.x + 1.5), sub.y - (yard.y + 1.5)) < 7.5 && sub.active === null, 60 * TPS);
  });
});

describe('talvi: jäänmurto ja railot', () => {
  const winter = (shape = sea) => {
    const a = isles({ seasons: true }, 'true', shape);
    const jump = (tick: number): void => { a.w.tick = tick - 1; a.run(1); };
    const season = a.w.climate.seasonTicks;
    jump(season * 2);
    kingAt(a, 20.5, 20.5);
    radio(a);
    return { a, jump, season };
  };

  it('laiva rikkoo jään puolella nopeudella; railo pysyy auki kevääseen ja jäätyy taas seuraavana talvena', () => {
    const { a, jump, season } = winter();
    expect(a.w.ground[0][idx(46, 31)]).toBe(T.ICE);
    const ship = a.put(0, 'fighterShip', 50.5, 31.5);
    a.command({ unitIds: [ship.id], points: [p(45.5, 31.5)] });
    let leads = 0;
    a.until(() => { leads += a.w.climate.iceBreaks.filter((b) => b.lead).length; return ship.x < 45.9; }, 20 * TPS);
    expect(leads).toBeGreaterThanOrEqual(2);
    for (const x of [45, 46, 47]) expect(a.w.ground[0][idx(x, 31)], `x ${x}`).toBe(T.WATER);
    expect(a.w.ground[0][idx(46, 35)]).toBe(T.ICE);
    // Railo näkyy pelaajan kartalla ja tapahtumana.
    expect(a.b.liveTerrain[idx(46, 31)]).toBe(T.WATER);
    // Ylitys jäässä kestää noin kaksi kertaa niin kauan kuin vedessä.
    const b2 = winter();
    const s2 = b2.a.put(0, 'fighterShip', 53.5, 30.5);
    b2.a.command({ unitIds: [s2.id], points: [p(45.5, 30.5)] });
    b2.a.until(() => s2.x < 50.5, 20 * TPS);
    const water = b2.a.until(() => s2.x < 48, 20 * TPS) / 2.5;
    b2.a.until(() => s2.x < 47.9, 20 * TPS);
    const ice = b2.a.until(() => s2.x < 45.9, 20 * TPS) / 2;
    expect(ice / water).toBeGreaterThan(1.6);
    expect(ice / water).toBeLessThan(2.6);
    // Railo pysyy auki talven loppuun.
    a.command({ unitIds: [ship.id], points: [p(50.5, 31.5)] });
    jump(season * 3 - 5);
    expect(a.w.ground[0][idx(46, 31)]).toBe(T.WATER);
    // Keväällä kaikki sulaa, ja seuraavana talvena koko reunus jäätyy taas.
    jump(season * 3 + 1);
    a.run(a.w.climate.thawLeft + 2);
    expect(a.w.ground[0][idx(46, 35)]).toBe(T.WATER);
    jump(season * 4 + 1);
    jump(season * 5 + 1);
    jump(season * 6);
    expect(a.w.ground[0][idx(46, 31)]).toBe(T.ICE);
  });

  it('sukellusvene sukeltaa jään alta täydellä nopeudella rikkomatta sitä; soutaja ei riko jäätä', () => {
    const { a } = winter();
    const sub = a.put(0, 'submarine', 46.5, 40.5);
    const m = a.put(0, 'messenger', 46.5, 50.5);
    a.command({ unitIds: [sub.id], points: [p(46.5, 30.5)] });
    a.command({ unitIds: [m.id], points: [p(46.5, 60.5)] });
    a.run(2 * TPS);
    expect(40.5 - sub.y).toBeGreaterThan(STATS.submarine.speed * TPS * 2 * 0.85);
    for (let y = 30; y <= 60; y++) expect(a.w.ground[0][idx(46, y)], `y ${y}`).toBe(T.ICE);
  });

  it('laiva kiertää jäällä seisovan joukon, jos voi; muuten jää rikkoutuu, ja rantaruudussa seisova jää kahlaamaan', () => {
    // Leveä kanava (3 ruutua): kierretään.
    const { a } = winter(channels);
    expect(a.w.ground[0][idx(67, 27)]).toBe(T.ICE);
    const ship = a.put(0, 'fighterShip', 60.5, 27.5);
    const sw = dummy(a, 'swordsman', 67.5, 27.5);
    const mine = a.put(0, 'swordsman', 70.5, 27.5);
    mine.rooted = true;
    a.command({ unitIds: [ship.id], points: [p(74.5, 27.5)] });
    a.until(() => gap(ship, p(74.5, 27.5)) < 0.8, 40 * TPS);
    expect(sw.dead).toBe(false);
    expect(mine.dead).toBe(false);
    expect(a.w.ground[0][idx(67, 27)]).toBe(T.ICE);
    expect(a.w.ground[0][idx(70, 27)]).toBe(T.ICE);

    // Kapea kanava (1 ruutu): kiertotietä ei ole. Ruutu on kiinni rannassa, joten joukko ei huku (kahlaaminen, 23.12.2026).
    const b = winter(channels).a;
    const s2 = b.put(0, 'fighterShip', 60.5, 20.5);
    const victim = dummy(b, 'swordsman', 67.5, 20.5);
    victim.hp = STATS.swordsman.hp;
    b.command({ unitIds: [s2.id], points: [p(74.5, 20.5)] });
    let drowned = 0;
    b.until(() => { drowned += b.w.climate.iceBreaks.reduce((n, x) => n + x.drowned, 0); return gap(s2, p(74.5, 20.5)) < 0.8; }, 60 * TPS);
    expect(victim.dead).toBe(false);
    expect(victim.wading).toBe(true);
    expect(drowned).toBe(0);
    expect(b.w.ground[0][idx(67, 20)]).toBe(T.WATER);
  });

  it('jään rikkoutuessa hukkuu myös joukko, joka astui ruutuun samalla askeleella kuin laiva', () => {
    const { a } = winter();
    expect(a.w.ground[0][idx(46, 31)]).toBe(T.ICE);
    const ship = a.put(0, 'fighterShip', 46.5, 31.5);
    // Väistötieto lasketaan askeleen alussa (reitti ja liike), ennen kuin joukko on astunut ruutuun.
    expect(iceToAvoid(a.w, ship)).toEqual([]);
    const sw = a.put(0, 'swordsman', 46.5, 31.5);
    breakIce(a.w);
    expect(a.w.ground[0][idx(46, 31)]).toBe(T.WATER);
    expect(sw.dead).toBe(true);
    expect(a.w.climate.iceBreaks.find((b) => b.tile === idx(46, 31))).toMatchObject({ drowned: 1, lead: true });
  });

  it('telakalta talvella lähtevä laiva ei synny jäälle, jolla seisoo joukko', () => {
    const { a } = winter();
    rich(a);
    a.raise('fortress', 26, 14);
    a.raise('farm', 30, 24);
    const yard = a.raise('shipyard', 42, 30);
    expect(yard.dock).toBe('e');
    // Työläiset seisovat jääreunuksella telakan edessä.
    const ws = [p(45.5, 31.5), p(46.5, 31.5), p(45.5, 30.5), p(45.5, 32.5), p(46.5, 30.5), p(46.5, 32.5)].map((q) => a.put(0, 'worker', q.x, q.y));
    for (const wk of ws) { wk.rooted = true; expect(a.w.ground[0][tileOf(wk)]).toBe(T.ICE); }
    expect(buy(a, yard, 'fighterShip')).toBe('ok');
    a.until(() => a.w.units.some((u) => u.kind === 'fighterShip'), 40 * TPS);
    const ship = a.w.units.find((u) => u.kind === 'fighterShip')!;
    a.run(2);
    expect(ws.filter((wk) => wk.dead)).toHaveLength(0);
    expect(isSea(a.w.ground[0][tileOf(ship)])).toBe(true);
    expect(gap(ship, p(45.5, 31.5))).toBeLessThan(5);
  });

  it('railon yli kulkeva maajoukko etsii uuden reitin eikä jää jumiin', () => {
    const { a } = winter();
    const ship = a.put(0, 'fighterShip', 50.5, 40.5);
    a.command({ unitIds: [ship.id], points: [p(56.5, 40.5)] });
    a.until(() => ship.x > 56.1, 20 * TPS);
    for (const x of [54, 55, 56]) expect(a.w.ground[0][idx(x, 40)], `x ${x}`).toBe(T.WATER);
    a.command({ unitIds: [ship.id], points: [p(50.5, 40.5)] });
    const sw = a.put(0, 'swordsman', 55.5, 33.5);
    a.run(1);
    a.command({ unitIds: [sw.id], points: [p(55.5, 47.5)] });
    a.until(() => gap(sw, p(55.5, 47.5)) < 1, 40 * TPS);
    expect(sw.dead).toBe(false);
  });

  it('Mantereen joet eivät muutu: siellä ei ole laivoja eikä railoja', () => {
    expect([...SHIPS].every((k) => (TRAINING as Record<string, { faction?: Faction }>)[k] !== undefined)).toBe(true);
    const a = arena('true', undefined, undefined, { seasons: true, dayNight: false });
    a.w.tick = a.w.climate.seasonTicks * 2 - 1;
    a.run(1);
    const iced = a.w.ground[0].filter((t) => t === T.ICE).length;
    a.run(5 * TPS);
    expect(a.w.ground[0].filter((t) => t === T.ICE).length).toBe(iced);
  });
});

describe('verkko ja determinismi', () => {
  it('uudet laivat kulkevat protokollassa, ja näkymän uudet kentät säilyvät koodekissa', () => {
    for (const kind of ['fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine'] as const) {
      const m = { t: 'train', buildingId: 5, kind };
      expect(parseClientMessage(JSON.stringify(m))).toEqual(m);
    }
    expect(PROTOCOL_VERSION).toBe(29);
    const a = isles({ faction: 'noble', seasons: true });
    a.w.tick = a.w.climate.seasonTicks * 2 - 1;
    a.run(1);
    kingAt(a, 20.5, 20.5);
    radio(a);
    const sub = a.put(0, 'submarine', 50.5, 40.5), ship = a.put(0, 'battleship', 50.5, 31.5);
    a.put(0, 'flagship', 52.5, 50.5);
    a.command({ unitIds: [ship.id], points: [p(46.5, 31.5)] });
    const e = new ViewEncoder(), d = new ViewDecoder();
    let sawLead = false;
    a.run(6 * TPS, () => {
      const v = a.view();
      if (v.iceBreaks?.some((b) => b.lead)) sawLead = true;
      expect(d.decode(e.encode(v))).toEqual(v);
    });
    expect(sawLead).toBe(true);
    expect(a.own(sub)!.submerged).toBe(true);
  });

  it('merisota on determinististä', () => {
    const play = (): string => {
      const a = isles({ seats: DUEL, seasons: true });
      a.w.tick = a.w.climate.seasonTicks * 2 - 1;
      a.run(1);
      kingAt(a, 20.5, 20.5);
      radio(a);
      kingAt(a, 80.5, 80.5, 1);
      const mine = (['fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'transportShip'] as const).map((k, i) => a.put(0, k, 46.5 + (i % 3) * 2, 20.5 + i * 2));
      const theirs = (['fighterShip', 'antiAirShip', 'battleship', 'flagship', 'submarine', 'fighterShip'] as const).map((k, i) => a.put(1, k, 54.5 - (i % 3) * 2, 60.5 + i * 2));
      a.command({ unitIds: mine.map((u) => u.id), points: [p(50.5, 60.5)], fight: true });
      a.command({ unitIds: theirs.map((u) => u.id), points: [p(50.5, 25.5)], fight: true }, 1);
      a.run(40 * TPS);
      return JSON.stringify(a.w.units.map((u) => [u.id, u.kind, u.x.toFixed(4), u.y.toFixed(4), u.hp.toFixed(3), u.dead, u.dived])) + a.w.ground[0].join('');
    };
    expect(play()).toBe(play());
  });
});
