import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { waveKinds } from '../src/sim/enemy';
import { generateMap } from '../src/sim/mapgen';
import { findPath } from '../src/sim/path';
import { centreOf, rectDist, tilesOf } from '../src/sim/places';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import { maxHpOf, type Building, type Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
function near(a: Arena, x: number, y: number): void {
  const k = a.me.king;
  k.x = k.post.x = x; k.y = k.post.y = y; k.stance = 'dontAttack';
  a.run(1);
}
const damage = (b: Building): number => b.maxHp - b.hp;

describe('rakennusten kimppuun', () => {
  it('jouten oleva tai liikkuva joukko ei hyökkää vihollisen rakennukseen', () => {
    const a = arena();
    near(a, 40.5, 36.5);
    const farm = a.raise('farm', 42, 40, 1);
    const u = a.put(0, 'swordsman', 40.5, 40.5);
    a.run(100);
    a.command({ unitIds: [u.id], points: [p(40.5, 44.5)] });
    a.until(() => !u.active);
    a.run(60);
    expect(damage(farm)).toBe(0);
  });

  it('hyökkäyskäsky alueelle tuhoaa rakennuksen, ensin kuitenkin lähellä olevat joukot, ja päättyy sitten', () => {
    const a = arena();
    near(a, 40.5, 36.5);
    const farm = a.raise('farm', 46, 40, 1);
    const us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 38.5, 39.5 + i));
    const foe = a.put(1, 'swordsman', 45.5, 43.5);
    a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [p(47, 41)] });
    a.until(() => foe.dead);
    expect(farm.hp).toBeGreaterThan(300);
    a.until(() => farm.hp <= 0, 3000);
    a.until(() => us.every((u) => !u.active), 200);
    expect(a.w.ground[0][idx(46, 40)]).toBe(T.GRASS);
    expect(a.texts().filter((t) => t.includes('tuhoutui'))).toEqual([]); // vihollisen rakennuksen tuhosta ei kerrota
  });

  it('nimetty kohde: katapultti, jätti ja miekkamies käyvät ensin rakennuksen kimppuun eivätkä sen vieressä olevan joukon', () => {
    for (const [kind, first] of [['catapult', 'building'], ['giant', 'building'], ['swordsman', 'building']] as const) {
      const a = arena();
      near(a, 34.5, 36.5);
      const tower = a.raise('farm', 44, 40, 1);
      const u = a.put(0, kind, 38.5, 40.5);
      u.hp = 1e6;
      const foe = a.put(1, 'swordsman', 42.5, 43.5);
      foe.stance = 'dontAttack'; foe.hp = 1e6;
      a.command({ unitIds: [u.id], kind: 'attack', points: [centreOf(tower)], targetId: tower.id });
      a.until(() => damage(tower) > 0 || foe.hp < 1e6);
      expect(damage(tower) > 0 ? 'building' : 'unit', kind).toBe(first);
    }
  });

  it('muuriin koskee vain käsky, joka osoittaa sitä', () => {
    const a = arena();
    near(a, 40.5, 36.5);
    const wall = a.raise('wall', 44, 40, 1), farm = a.raise('farm', 46, 42, 1);
    const u = a.put(0, 'swordsman', 41.5, 41.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(47, 43)] });
    a.until(() => farm.hp <= 0, 4000);
    a.until(() => !u.active);
    expect(damage(wall)).toBe(0);
    a.command({ unitIds: [u.id], kind: 'attack', points: [centreOf(wall)], targetId: wall.id });
    a.until(() => wall.hp <= 0, 2000);
  });

  it('rakennuksiin tehoavat katapultti ja jätti, ja vartijat tulevat rakennuksen avuksi', () => {
    const hit = (kind: UnitKind): number => {
      const a = arena();
      near(a, 30.5, 36.5);
      const main = a.raise('main', 44, 40, 1);
      const u = a.put(0, kind, 38.5, 40.5);
      a.command({ unitIds: [u.id], kind: 'attack', points: [p(45.5, 41.5)], targetId: main.id });
      a.run(40 * TPS);
      return damage(main);
    };
    expect(hit('catapult')).toBeGreaterThan(2 * hit('swordsman'));
    expect(hit('giant')).toBeGreaterThan(4 * hit('swordsman'));
    const a = arena();
    near(a, 30.5, 36.5);
    const farm = a.raise('farm', 44, 40, 1);
    const u = a.put(0, 'catapult', 36.5, 40.5), guard = a.put(1, 'swordsman', 47.5, 41.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(45, 41)], targetId: farm.id });
    a.until(() => guard.target === u.id, 400);
  });

  it('flying wagon ja jousimiehet tuhoavat rakennuksia, ja torni ampuu takaisin', () => {
    const a = arena();
    near(a, 30.5, 36.5);
    const tower = a.raise('archerTower', 44, 40, 1);
    const u = a.put(0, 'flyingWagon', 38.5, 40.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(45, 41)] });
    a.until(() => tower.hp <= 0, 2000);
    expect(u.hp).toBeLessThan(maxHpOf(a.w, u));
    expect(u.hp).toBeGreaterThan(0); // selviää niukasti yhdestä tornista, mutta ei kahdesta
  });
});

describe('vihollisen tukikohta', () => {
  it('on jokaisella kartalla ehjä: rakennukset, torneja, muuria ja portti, ja kuninkaan luo pääsee', () => {
    for (let i = 0; i < 60; i++) {
      const seed = `linna${i}`, s = createScenario(practice(seed, i % 2 ? 'brute' : 'noble')), w = s.world, m = generateMap(seed);
      const count = (k: string): number => w.buildings.filter((b) => b.kind === k && b.team === 1 && b.done).length;
      expect([count('main'), count('barracks')], seed).toEqual([1, 1]);
      expect(count('farm'), seed).toBeGreaterThanOrEqual(2);
      expect(count('archerTower') + count('cannonTower'), seed).toBeGreaterThanOrEqual(2);
      expect(count('wall') + count('gate'), seed).toBeGreaterThanOrEqual(6);
      expect(count('gate'), seed).toBeGreaterThanOrEqual(1);
      expect(w.ground[0].includes(T.KEEP)).toBe(false);
      expect(w.buildings.every((b) => tilesOf(b).every((t) => w.ground[0][t] === T.BUILDING)), seed).toBe(true); // portti on pelaajalle kiinni
      expect(w.units.filter((u) => w.ground[1][idx(Math.floor(u.x), Math.floor(u.y))] === T.BUILDING).map((u) => u.kind), seed).toEqual([]);
      const king = w.players[1].king, bridge = m.sites.find((x) => x.real)!;
      expect(findPath(w.ground[0], bridge.near, king).at(-1), seed).toBe(idx(Math.floor(king.x), Math.floor(king.y)));
    }
  }, 20_000); // 60 karttaa: yksinään noin 2 s, mutta muiden testien rinnalla moninkertaisesti

  it('näkymässä vihollisen rakennukset ovat vain valossa, ja kartalle ne tuo scout', () => {
    const a = arena('blank');
    const farm = a.raise('farm', 45, 18, 1), far = a.raise('barracks', 60, 60, 1);
    const t = idx(45, 18);
    expect([a.view().enemyBuildings, a.view().chart.buildings.size, a.view().chart.terrain[t]]).toEqual([[], 0, T.UNKNOWN]);
    const scout = a.put(0, 'scout', 20.5, 18.5);
    a.command({ unitIds: [scout.id], points: [p(38.5, 18.5)] });
    a.until(() => scout.x > 38);
    expect(a.view().chart.buildings.size).toBe(0);
    a.until(() => a.view().chart.buildings.size > 0);
    expect([...a.view().chart.buildings.values()]).toMatchObject([{ id: farm.id, kind: 'farm', x: 45, y: 18, size: 2 }]);
    for (const q of tilesOf(farm)) expect(a.view().chart.terrain[q]).toBe(T.BUILDING);
    // Rakennus ei haalistu, vaikka aikaa kuluu.
    a.run(6 * 60 * TPS);
    expect(a.view().chart.buildings.size).toBe(1);
    // Tuhoutuminen ei kuulu mistään, ennen kuin scout näkee paikan tyhjänä.
    const v = a.view().chartVersion;
    farm.hp = 0;
    a.run(5);
    expect([a.view().chart.buildings.size, a.view().chartVersion, a.view().chart.terrain[t]]).toEqual([1, v, T.BUILDING]);
    a.command({ unitIds: [scout.id], points: [p(38.5, 18.5)] });
    a.until(() => a.view().chart.buildings.size === 0, 2000);
    expect(a.view().chart.terrain[t]).toBe(T.GRASS);
    // Elävänä nähty näkyy vain valossa.
    near(a, 52.5, 61.5);
    expect(a.view().enemyBuildings).toMatchObject([{ id: far.id, kind: 'barracks', hp: 800, maxHp: 800, progress: 1 }]);
    near(a, 20.5, 20.5);
    expect(a.view().enemyBuildings).toEqual([]);
    expect(a.view().chart.buildings.size).toBe(0);
  });

  it('kaukaiset tapahtumat eivät näy missään näkymän osassa', () => {
    const [x, y] = [arena(), arena()];
    const both = [x, y].map((a) => ({
      farm: a.raise('farm', 60, 60, 1), tower: a.raise('archerTower', 64, 60, 1), mole: a.put(0, 'mole', 50.5, 50.5), spy: a.put(0, 'spy', 55.5, 70.5),
    }));
    for (const a of [x, y]) a.run(3);
    const b = both[0];
    b.farm.hp = 0;                                  // vihollisen rakennus tuhoutuu
    b.mole.burrowed = b.mole.wantBurrow = true;     // oma kaukainen M.O.L.E menee maan alle
    b.mole.post.x = 45.5;
    b.spy.exposedUntil = 1e9;                       // ja vakooja paljastuu
    x.me.upgrades.weapons = y.me.upgrades.weapons = 1;
    for (let i = 0; i < 200; i++) { x.run(1); y.run(1); expect(x.view()).toEqual(y.view()); }
    expect(x.w.trails.length).toBeGreaterThan(0);
  });
});

describe('hyökkäykset ja muurit', () => {
  it('uusia lajeja tulee ajan myötä', () => {
    const kinds = (minute: number, faction: 'brute' | 'noble', wave = 5): Set<UnitKind> => new Set(waveKinds(minute * 60 * TPS, 8, faction, wave));
    expect([...kinds(5, 'brute')].sort()).toEqual(['archer', 'swordsman']);
    expect(kinds(8, 'brute').has('spearman') && !kinds(8, 'brute').has('cavalry')).toBe(true);
    expect(kinds(11, 'brute').has('cavalry') && !kinds(11, 'brute').has('catapult')).toBe(true);
    expect(kinds(14, 'noble').has('catapult') && !kinds(14, 'noble').has('mole')).toBe(true);
    expect(kinds(18, 'noble').has('mole')).toBe(true);
    expect([kinds(20, 'brute', 4).has('giant'), kinds(23, 'brute', 5).has('flyingWagon')]).toEqual([true, true]);
  });

  it('puolittuvat, kun vihollisen parakit on tuhottu', () => {
    const size = (barracks: boolean): number => {
      const a = arena();
      if (barracks) a.raise('barracks', 75, 75, 1);
      a.s.scripts[0].waves.count = 6; a.s.scripts[0].waves.nextAt = 1;
      a.run(1);
      return a.w.units.filter((u) => u.team === 1 && u.kind !== 'commander').length;
    };
    expect(size(false)).toBe(Math.round(size(true) / 2));
  });

  /** Umpinainen muuri päärakennuksen ympärillä. */
  function fortress(a: Arena): Building[] {
    const out: Building[] = [];
    for (let x = 10; x <= 20; x++) for (let y = 10; y <= 20; y++) if (x === 10 || y === 10 || x === 20 || y === 20) out.push(a.raise('wall', x, y));
    return out;
  }
  const attack = (a: Arena): Unit[] => {
    a.raise('barracks', 75, 75, 1);
    a.s.scripts[0].waves.nextAt = 1; a.s.scripts[0].waves.count = 3;
    a.run(1);
    a.s.scripts[0].waves.nextAt = Infinity;
    return a.w.units.filter((u) => u.team === 1 && u.kind !== 'commander');
  };

  it('umpeen muurattu tie murretaan yhdestä kohdasta, ja sitten jatketaan päärakennukselle', () => {
    const a = arena();
    near(a, 80.5, 12.5);
    const ring = fortress(a);
    attack(a);
    const main = a.w.buildings[0];
    a.until(() => ring.some((b) => damage(b) > 0), 3000);
    a.until(() => damage(main) > 0, 3000);
    expect(ring.filter((b) => b.hp <= 0).length).toBeLessThanOrEqual(3);
    expect(a.texts()).toContain('Muuri murtui.');
  });

  it('avoin portti muurissa ei auta hyökkääjää, mutta aukko kierretään muuria rikkomatta', () => {
    for (const hole of [false, true]) {
      const a = arena();
      near(a, 80.5, 12.5);
      const ring = fortress(a);
      ring[5].hp = 0;
      a.run(1);
      if (!hole) a.raise('gate', ring[5].x, ring[5].y);
      attack(a);
      const main = a.w.buildings[0];
      a.until(() => damage(main) > 0, 4000);
      expect(a.w.buildings.filter((b) => b.kind === 'wall' || b.kind === 'gate').some((b) => damage(b) > 0)).toBe(!hole);
    }
  });

  it('katapultit ja M.O.L.E hyökkäävät osana ryhmää', () => {
    const a = arena('true', undefined, undefined, { faction: 'brute' });
    near(a, 80.5, 12.5);
    a.raise('barracks', 75, 75, 1);
    a.w.tick = 20 * 60 * TPS;
    a.s.scripts[0].waves.count = 6; a.s.scripts[0].waves.nextAt = 1;
    a.run(1);
    a.s.scripts[0].waves.nextAt = Infinity;
    const all = a.w.units.filter((u) => u.team === 1), mole = all.find((u) => u.kind === 'mole')!, cat = all.find((u) => u.kind === 'catapult')!;
    a.run(40);
    expect(mole.burrowed).toBe(true);
    const main = a.w.buildings[0];
    a.until(() => !mole.burrowed, 4000);
    expect(rectDist(mole, main)).toBeLessThan(3);
    a.until(() => rectDist(cat, main) < 9 || main.hp <= 0, 4000);
    a.until(() => main.hp <= 0, 4000);
    expect(gap(cat, p(15.5, 15.5))).toBeLessThan(12);
  });
});

it('koko ottelu etenee kummallakin factionilla ilman virheitä, ja joukot pysyvät sallituilla ruuduilla', () => {
  for (const faction of ['brute', 'noble'] as const) {
    const s = createScenario(practice('pitkä', faction)), w = s.world;
    w.players[0].king.hp = 1e9;
    for (let i = 0; i < 25 * 60 * TPS; i++) {
      stepScenario(s);
      if (i % 50 === 0) for (const u of w.units) {
        const t = w.ground[1][idx(Math.floor(u.x), Math.floor(u.y))];
        if (u.kind === 'flyingWagon' || u.burrowed) continue;
        if (t !== T.GRASS && t !== T.BRIDGE && t !== T.GATE && t !== T.ICE) throw new Error(`${u.kind} ruudussa ${t}`);
      }
    }
  }
}, 60_000);
