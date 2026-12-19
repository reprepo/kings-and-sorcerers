import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { FACTIONS } from '../src/sim/data';
import { T, TPS, idx, type BuildingKind, type Team, type UnitKind, type Vec } from '../src/sim/types';
import { EMERGE, STATS, armorFactor } from '../src/sim/units';
import { maxHpOf, type Unit } from '../src/sim/world';
import { arena, gap, river, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
/** Vihollinen, joka ei tee mitään ja kestää kaiken. */
function dummy(a: Arena, kind: UnitKind, x: number, y: number, team: Team = 1): Unit {
  const u = a.put(team, kind, x, y);
  u.stance = 'dontAttack'; u.hp = 1e6;
  return u;
}
const lost = (u: { hp: number }): number => 1e6 - u.hp;
/** Kuningas joukon viereen, jotta käskyt menevät heti perille. Hän ei taistele. */
function near(a: Arena, x: number, y: number): void {
  const k = a.me.king;
  k.x = k.post.x = x; k.y = k.post.y = y; k.stance = 'dontAttack';
  a.run(1);
}

describe('factionin kertoimet', () => {
  it('koskevat taistelujoukkoja, eivät työläisiä, kuningasta eivätkä omia erikoisyksiköitä', () => {
    for (const faction of ['brute', 'noble'] as const) {
      const a = arena('true', undefined, undefined, { faction }), f = FACTIONS[faction];
      expect(a.view()).toMatchObject({ faction, enemyFaction: faction === 'brute' ? 'noble' : 'brute' });
      const hp = (k: UnitKind): number => a.own(a.put(0, k, 30.5, 30.5))!.maxHp;
      expect(hp('swordsman')).toBe(Math.round(120 * f.hp));
      expect(hp('minicommander')).toBe(Math.round(260 * f.hp));
      expect([hp('worker'), hp('scout'), hp(faction === 'brute' ? 'giant' : 'mole')]).toEqual([50, 60, faction === 'brute' ? 550 : 420]);
      expect(a.own(a.me.king)!.maxHp).toBe(500);
      expect(a.me.power.swordsman.damage).toBe(f.damage);
      expect(a.me.power.giant.damage).toBe(1);
      expect(a.foe.power.swordsman.hp).toBe(Math.round(120 * FACTIONS[faction === 'brute' ? 'noble' : 'brute'].hp));
    }
  });
});

describe('ase osuu vain oikeaan kerrokseen', () => {
  const shooters: [UnitKind | BuildingKind, ground: boolean, air: boolean, below: boolean][] = [
    ['swordsman', true, false, false], ['spearman', true, false, false], ['archer', true, true, false], ['cavalry', true, false, false],
    ['catapult', true, false, true], ['minicommander', true, false, false], ['giant', true, false, false], ['flyingWagon', true, false, true],
    ['mole', true, false, false], ['archerTower', true, true, false], ['cannonTower', true, false, true],
  ];
  it.each(shooters)('%s: maa %s, ilma %s, maan alla %s', (kind, ...expected) => {
    const hit = (what: 'swordsman' | 'flyingWagon' | 'mole'): boolean => {
      const a = arena();
      if (kind === 'archerTower' || kind === 'cannonTower') a.raise(kind, 40, 40, 0);
      else { const u = a.put(0, kind as UnitKind, 40.5, 40.5); u.stance = 'fireAtWill'; }
      const t = dummy(a, what, kind === 'catapult' ? 46.5 : 43.4, 40.5);
      if (what === 'mole') { t.burrowed = t.wantBurrow = true; }
      a.run(20 * TPS);
      return lost(t) > 0;
    };
    expect([hit('swordsman'), hit('flyingWagon'), hit('mole')]).toEqual(expected);
  });

  it('joukko ei lähde sellaisen perään, johon se ei voi osua', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    const wagon = a.put(1, 'flyingWagon', 43.5, 40.5);
    wagon.stance = 'dontAttack';
    a.run(60);
    expect([u.target, u.x]).toEqual([0, 40.5]);
  });
});

describe('vahinkokertoimet', () => {
  /** Keskimääräinen vahinko lyöntiä kohti, kun panssari on otettu pois laskusta. */
  function perHit(kind: UnitKind, prey: UnitKind): number {
    const a = arena();
    const u = a.put(0, kind, 40.5, 40.5), t = dummy(a, prey, 41.5, 40.5);
    let n = 0;
    a.run(60 * TPS, () => { n += a.w.hits.length; t.x = t.post.x = 41.5; t.y = t.post.y = 40.5; u.hp = 1e6; });
    return lost(t) / n / armorFactor(STATS[prey].armor);
  }
  it('keihäsmies lyö ratsuväkeä 2,5-kertaisesti ja ratsuväki jousimiehiä ja aseettomia 1,5-kertaisesti', () => {
    expect(perHit('spearman', 'cavalry') / 8.5).toBeCloseTo(2.5, 0);
    expect(perHit('spearman', 'swordsman') / 8.5).toBeCloseTo(1, 0);
    expect(perHit('cavalry', 'archer') / 16.5).toBeCloseTo(1.5, 1);
    expect(perHit('cavalry', 'worker') / 16.5).toBeCloseTo(1.5, 1);
    expect(perHit('cavalry', 'swordsman') / 16.5).toBeCloseTo(1, 1);
  });
});

describe('katapultti ja jätti', () => {
  it('kivi osuu sinne, missä kohde oli, räjähtää ja satuttaa myös omia, mutta ei kaukaisia', () => {
    const a = arena();
    a.put(0, 'catapult', 40.5, 40.5);
    const still = dummy(a, 'swordsman', 48.5, 40.5), beside = dummy(a, 'swordsman', 48.5, 41.5), own = dummy(a, 'swordsman', 48.5, 39.6, 0), away = dummy(a, 'swordsman', 48.5, 42.8);
    let shot = 0;
    a.until(() => a.w.shots.length > 0);
    shot = a.w.tick;
    expect(a.w.shots).toMatchObject([{ x: 40.5, y: 40.5, to: { x: 48.5, y: 40.5 } }]);
    expect(a.w.hits).toEqual([]);
    expect(lost(still)).toBe(0);
    a.until(() => a.w.shots.length === 0);
    expect(a.w.hits[0]).toMatchObject({ kind: 'stone', splash: 1.25 });
    expect((a.w.tick - shot) / TPS).toBeCloseTo(0.8, 1);
    expect(lost(still)).toBeGreaterThan(20);
    expect(lost(beside)).toBeCloseTo(lost(still) / 2, 6); // osumaruudun ulkopuolella 50 %
    expect(lost(own)).toBeCloseTo(lost(still) / 2, 6);
    expect(lost(away)).toBe(0);
    // Liikkuva ehtii alta pois.
    a.until(() => a.w.shots.length > 0);
    const before = lost(still);
    still.x = still.post.x = 52.5;
    a.until(() => a.w.shots.length === 0);
    expect(lost(still)).toBe(before);
  });

  it('katapultti ei ammu alle 2,5 ruudun päähän', () => {
    const a = arena();
    const u = a.put(0, 'catapult', 40.5, 40.5);
    const close = dummy(a, 'swordsman', 42.3, 40.5);
    a.run(200);
    expect([lost(close), u.target, a.w.shots.length]).toEqual([0, 0, 0]);
    const far = dummy(a, 'swordsman', 47.5, 40.5);
    a.run(200);
    expect(lost(far)).toBeGreaterThan(0);
  });

  it('katapultti peruuttaa rakennuksen vierestä ja ampuu sitten', () => {
    const a = arena();
    near(a, 40.5, 34.5);
    const farm = a.raise('farm', 42, 40, 1);
    const u = a.put(0, 'catapult', 41.2, 40.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(43, 41)], targetId: farm.id });
    a.until(() => farm.hp < farm.maxHp, 600);
    expect(gap(u, p(42, 40.5))).toBeGreaterThan(2.4);
    a.until(() => farm.hp <= 0, 1200);
  });

  it('jätti lyö kaikkia kohteen ympärillä, myös omia, mutta ei itseään eikä kaukaisia', () => {
    const a = arena();
    const g = a.put(0, 'giant', 40.5, 40.5);
    const t = dummy(a, 'swordsman', 41.8, 40.5), beside = dummy(a, 'archer', 42.9, 41.2), own = dummy(a, 'swordsman', 41.8, 41.5, 0), away = dummy(a, 'swordsman', 44.5, 40.5);
    a.until(() => a.w.hits.length > 0);
    expect(a.w.hits[0]).toMatchObject({ kind: 'melee', splash: 1.6 });
    expect(lost(t)).toBeGreaterThan(0);
    expect(lost(beside)).toBeGreaterThan(0);
    expect(lost(own)).toBeGreaterThan(0);
    expect([g.hp, lost(away)]).toEqual([STATS.giant.hp, 0]);
  });
});

describe('flying wagon', () => {
  it('lentää suoraan veden ja muurien yli eikä törmää maassa oleviin', () => {
    const a = arena('true', river);
    near(a, 34.5, 60.5);
    const u = a.put(0, 'flyingWagon', 36.5, 60.5);
    for (let y = 58; y < 63; y++) a.raise('wall', 38, y, 1);
    const block = dummy(a, 'swordsman', 45.5, 60.5, 0);
    a.command({ unitIds: [u.id], points: [p(48.5, 60.5)] });
    expect(a.view().routes.find((r) => r.unitIds.includes(u.id))!.path).toEqual([p(36.5, 60.5), p(48.5, 60.5)]);
    expect(a.preview([u], p(42.5, 70.5)).at(-1)).toEqual(p(42.5, 70.5)); // myös veden ylle
    a.until(() => { expect(u.y).toBeCloseTo(60.5, 6); return !u.active; }, 400);
    expect(u.x).toBeCloseTo(48.5, 0);
    expect(gap(block, p(45.5, 60.5))).toBeLessThan(0.01);
    near(a, 46.5, 62.5);
    a.command({ unitIds: [u.id], points: [p(42.5, 60.5)] });
    a.until(() => !u.active, 400);
    expect(a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))]).toBe(T.WATER);
  });

  it('pommi osuu vain maahan (myös omiin), ja siihen osuvat vain jousimiehet', () => {
    const a = arena();
    const u = a.put(0, 'flyingWagon', 40.5, 40.5);
    const foes = [p(43, 40.5), p(43.8, 41.2)].map((q) => a.put(1, 'swordsman', q.x, q.y));
    const own = a.put(0, 'worker', 43.3, 40.8);
    a.run(8 * TPS);
    expect(foes.some((f) => f.hp < 120)).toBe(true);
    expect(own.hp).toBeLessThan(STATS.worker.hp);
    expect(u.hp).toBe(maxHpOf(a.w, u));
    a.put(1, 'archer', 43.5, 38.5).hp = 1e6;
    a.run(5 * TPS);
    expect(u.hp).toBeLessThan(maxHpOf(a.w, u));
  });
});

describe('vakooja', () => {
  it('vihollinen ei hyökkää sen kimppuun, ennen kuin kuningas tai torni huomaa sen', () => {
    const a = arena();
    const spy = a.put(0, 'spy', 60.5, 60.5);
    const foe = a.put(1, 'archer', 61.5, 60.5);
    expect(spy.returnHome).toBe(true);
    a.run(10 * TPS);
    expect([spy.hp, foe.target]).toEqual([60, 0]);
    const tower = a.raise('archerTower', 62, 62, 1);
    a.run(2);
    expect(spy.exposedUntil).toBe(a.w.tick + 8 * TPS);
    a.until(() => spy.hp < 60, 60);
    expect(foe.target === spy.id || tower.target === spy.id).toBe(true);
    spy.x = spy.post.x = 45.5; spy.hp = 60;
    foe.x = foe.post.x = 46.5; foe.y = foe.post.y = 60.5;
    a.run(6 * TPS); // paljastuminen kestää vielä hetken
    expect(spy.hp).toBeLessThan(60);
    spy.hp = 60;
    a.run(3 * TPS);
    spy.hp = 60;
    a.run(5 * TPS);
    expect([spy.hp, foe.target]).toEqual([60, 0]);
    const king = a.foe.king;
    spy.x = spy.post.x = king.x - 2; spy.y = spy.post.y = king.y;
    a.run(1);
    expect(spy.exposedUntil).toBeGreaterThan(a.w.tick);
  });

  it('piirtää karttaa kuten scout ja tuo piirroksen kotiin', () => {
    const a = arena('blank');
    const spy = a.put(0, 'spy', 20.5, 18.5);
    const foe = a.put(1, 'swordsman', 45.5, 20.5);
    foe.stance = 'dontAttack';
    a.command({ unitIds: [spy.id], points: [p(42.5, 18.5)] });
    a.until(() => spy.x > 41);
    expect(a.view().chart.terrain[idx(45, 20)]).toBe(T.UNKNOWN);
    a.until(() => !spy.active && spy.x < 25, 3000);
    a.run(12);
    expect(a.view().chart.terrain[idx(45, 20)]).toBe(T.GRASS);
    expect(a.view().chart.marks.get(foe.id)).toMatchObject({ kind: 'swordsman' });
    expect(a.texts().some((t) => t.startsWith('Vakooja palasi ja toi piirroksen.'))).toBe(true);
  });
});

describe('M.O.L.E', () => {
  it('kaivautuu sekunnissa käskystä, kulkee rakennusten ja joukkojen ali mutta ei veden', () => {
    const a = arena('true', river);
    near(a, 24.5, 40.5);
    const u = a.put(0, 'mole', 26.5, 60.5);
    near(a, 26.5, 57.5);
    for (let y = 50; y < 72; y++) a.raise('wall', 30, y, 1);
    a.command({ unitIds: [u.id], kind: 'none', burrow: true });
    a.run(10);
    expect(a.own(u)!.burrowed).toBe(false);
    a.run(14);
    expect(a.own(u)!.burrowed).toBe(true);
    a.command({ unitIds: [u.id], points: [p(34.5, 60.5)] });
    const from = a.w.tick;
    let under = false;
    a.until(() => { under ||= a.w.occupied[idx(Math.floor(u.x), Math.floor(u.y))] !== 0; return !u.active; }, 400);
    expect(under).toBe(true);
    expect(8 / ((a.w.tick - from) / TPS)).toBeCloseTo(1.5, 0);
    near(a, 34.5, 57.5);
    expect(a.preview([u], p(48.5, 60.5)).some((q) => Math.abs(q.y - 41) < 1.5)).toBe(true); // joki kierretään sillan kautta
    a.command({ unitIds: [u.id], kind: 'none', burrow: false });
    a.run(24);
    expect(a.own(u)!.burrowed).toBe(false);
  });

  it('nousee rakennuksen alta vasta sen vierestä', () => {
    const a = arena();
    near(a, 40.5, 36.5);
    const u = a.put(0, 'mole', 40.5, 40.5);
    u.burrowed = u.wantBurrow = true;
    a.raise('main', 39, 39, 1);
    a.command({ unitIds: [u.id], kind: 'none', burrow: false });
    a.until(() => !u.burrowed, 200);
    expect(a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))]).toBe(T.GRASS);
  });

  it('hyökkäyskäskyllä kulkee maan alla, nousee kohteen alta räjähtäen ja taistelee sitten tavallisesti', () => {
    const a = arena();
    near(a, 30.5, 37.5);
    const u = a.put(0, 'mole', 30.5, 40.5);
    const foes = [p(46.5, 40.5), p(46.5, 41.4)].map((q) => a.put(1, 'swordsman', q.x, q.y));
    const guard = a.put(1, 'archer', 49.5, 43.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(46.5, 40.5)] });
    a.run(25);
    expect(u.burrowed).toBe(true);
    a.until(() => !u.burrowed, 600);
    expect(gap(u, foes[0])).toBeLessThan(1.6);
    for (const f of foes) expect(f.hp).toBeCloseTo(120 - EMERGE.damage * armorFactor(3), 3);
    expect(u.hp).toBeGreaterThan(380);
    expect(a.w.hits.some((h) => h.kind === 'bomb' && h.splash === 1.5)).toBe(true);
    a.until(() => guard.dead && foes.every((f) => f.dead), 1500);
    a.until(() => !u.active);
    expect([u.burrowed, u.wantBurrow]).toEqual([false, false]);
  });

  it('M.O.L.E:n pintaan nousu vahingoittaa myös lähellä olevia omia, muttei itseään', () => {
    const a = arena();
    near(a, 40.5, 37.5);
    const u = a.put(0, 'mole', 40.5, 40.5);
    u.burrowed = u.wantBurrow = true;
    const own = dummy(a, 'swordsman', 41.2, 40.5, 0);
    a.command({ unitIds: [u.id], kind: 'none', burrow: false });
    a.until(() => !u.burrowed, 200);
    expect(lost(own)).toBeCloseTo(EMERGE.damage * armorFactor(3), 3);
    expect(u.hp).toBe(STATS.mole.hp);
  });

  it('nousee pintaan, vaikka alue olisi tyhjä, ja jatkaa jonoa', () => {
    const a = arena();
    near(a, 30.5, 37.5);
    const u = a.put(0, 'mole', 30.5, 40.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(42.5, 40.5)], then: [{ kind: 'move', points: [p(46.5, 40.5)], strength: 1 }] });
    a.until(() => u.burrowed);
    a.until(() => !u.burrowed, 600);
    a.until(() => !u.active);
    expect(gap(u, p(46.5, 40.5))).toBeLessThan(1);
  });

  it('kaivautumiskäsky kulkee viestinviejän mukana, ja pelaaja tietää vasta kun viestinviejä palaa', () => {
    const a = arena();
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const u = a.put(0, 'mole', 50.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'none', burrow: true });
    expect(a.own(u)!.awaiting).toBe(true);
    a.until(() => u.burrowed);
    expect(a.own(u)!.burrowed).toBe(false);
    a.until(() => !a.own(u)!.awaiting);
    // Lähetti näki joukon ennen kuin se ehti maan alle.
    expect(a.view().trails).toEqual([]);
  });

  it('kohouma näkyy 20 sekuntia: oma yhteydessä, vihollisen vain valossa', () => {
    const a = arena();
    const mine = a.put(0, 'mole', 20.5, 20.5), theirs = a.put(1, 'mole', 60.5, 40.5);
    for (const u of [mine, theirs]) { u.burrowed = u.wantBurrow = true; u.stance = 'dontAttack'; }
    a.run(5);
    expect(a.view().trails.map((t) => t.team)).toEqual([0]);
    near(a, 55.5, 40.5);
    expect(a.view().trails.some((t) => t.team === 1)).toBe(true);
    expect(a.view().enemies.some((e) => e.id === theirs.id)).toBe(false); // itse yksikkö ei näy
    near(a, 17.5, 15.5);
    expect(a.view().trails.some((t) => t.team === 1)).toBe(false);
    a.run(20 * TPS);
    expect(a.w.trails).toEqual([]);
  });
});

describe('uudet joukot ja kartta', () => {
  it('komentaja pysähtyy väärälle sillalle, muut taistelujoukot palaavat kotiin, vakooja ja flying wagon eivät pysähdy', () => {
    for (const [kind, outcome] of [
      ['cavalry', 'home'], ['catapult', 'home'], ['giant', 'home'], ['mole', 'home'],
      ['minicommander', 'blocked'], ['spy', 'cross'], ['flyingWagon', 'cross'],
    ] as const) {
      const a = arena('true', river, (c) => { for (let x = 40; x < 44; x++) c[idx(x, 15)] = c[idx(x, 16)] = T.BRIDGE; });
      const u: Unit = a.put(0, kind, 26.5, 15.5);
      near(a, 24.5, 13.5);
      a.command({ unitIds: [u.id], points: [p(48.5, 15.5)], returnHome: false });
      a.until(() => !u.active, 4000);
      if (outcome === 'blocked') {
        expect(u.blocked, kind).toBe(true);
        expect(u.x, kind).toBeLessThan(45);
      } else if (outcome === 'home') {
        expect(u.blocked, kind).toBe(false);
        expect(u.x, kind).toBeLessThan(45);
        expect(gap(u, a.me.base), kind).toBeLessThan(7);
      } else {
        expect(u.blocked, kind).toBe(false);
        expect(u.x, kind).toBeGreaterThan(45);
      }
    }
  });

  it('kotiinpaluu ja voimakkuus toimivat myös raskailla', () => {
    const a = arena();
    const u = a.put(0, 'giant', 20.5, 18.5);
    const foe: Unit = a.put(1, 'swordsman', 28.5, 19.5);
    foe.stance = 'dontAttack';
    a.command({ unitIds: [u.id], points: [p(34.5, 18.5)], strength: 3, returnHome: true });
    a.until(() => u.active?.home === true);
    expect(foe.hp).toBe(120);
    foe.x = foe.post.x = 80;
    a.until(() => !u.active);
    expect(gap(u, a.me.base)).toBeLessThan(6);
  });
});

