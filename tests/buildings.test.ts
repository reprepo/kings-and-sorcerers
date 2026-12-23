import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { syncHoldings } from '../src/sim/belief';
import { canTrain, cancelTrain, missingFor, train } from '../src/sim/buildings';
import { NO_UPGRADES, BUILDINGS, CANNON_UPGRADE, MAIN_UPGRADES, UPGRADES, trainInfo } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { openTo } from '../src/sim/path';
import { T, TPS, idx, type ProductKind, type Vec } from '../src/sim/types';
import { maxHpOf, type Building, type Unit } from '../src/sim/world';
import { arena, gap, type Arena, type Seats } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const rich = (a: Arena): void => { a.me.gold = 20000; a.me.wood = 20000; };
const buy = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
const line = (x0: number, y0: number, dx: number, dy: number, n: number): Vec[] => Array.from({ length: n }, (_, i) => p(x0 + dx * i, y0 + dy * i));
const walls = (a: Arena): Building[] => a.w.buildings.filter((b) => b.kind === 'wall');
const onOpen = (a: Arena, u: Unit): boolean => openTo('walk', a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))]);

describe('edellytykset', () => {
  it('missingFor, canTrain ja train kertovat puuttuvan rakennuksen', () => {
    const a = arena();
    rich(a);
    expect([missingFor(a.w, 0, 'blacksmith'), missingFor(a.w, 0, 'workshop'), missingFor(a.w, 0, 'archerTower'), missingFor(a.w, 0, 'gate'), missingFor(a.w, 0, 'wall')])
      .toEqual(['fortress', 'castle', 'fortress', 'fortress', null]);
    a.raise('fortress', 26, 14);
    expect([missingFor(a.w, 0, 'blacksmith'), missingFor(a.w, 0, 'archerTower'), missingFor(a.w, 0, 'gate'), missingFor(a.w, 0, 'workshop')])
      .toEqual(['barracks', 'barracks', null, 'castle']);
    const br = a.raise('barracks', 20, 20);
    expect(missingFor(a.w, 0, 'blacksmith')).toBeNull();
    a.raise('blacksmith', 70, 70, 1); // vihollisen rakennus ei kelpaa
    a.me.research.push('beasts'); // jätin ja kentaurin kehitys: research.test.ts
    expect([missingFor(a.w, 0, 'stable'), buy(a, br, 'giant')]).toEqual(['blacksmith', 'requires']);
    a.raise('blacksmith', 24, 20);
    expect([missingFor(a.w, 0, 'stable'), buy(a, br, 'giant')]).toEqual([null, 'ok']);
    const st = a.raise('stable', 30, 20);
    for (const k of ['cavalry', 'centaur'] as const) expect([canTrain(a.w, 0, br.id, k, 0), canTrain(a.w, 0, st.id, k, 0)], k).toEqual(['notPossible', 'ok']);
    expect(canTrain(a.w, 0, br.id, 'apprentice', 0)).toBe('notPossible'); // oppilas tulee vain scoutin mukana
    expect(canTrain(a.w, 0, br.id, 'spy', 0)).toBe('notPossible'); // vain Noble
    expect(canTrain(a.w, 0, br.id, 'catapult', 0)).toBe('notPossible');
  });

  it('rakennuskäsky ilman edellytystä hylätään, mutta samassa jonossa tuleva kelpaa', () => {
    const a = arena();
    rich(a);
    a.raise('fortress', 26, 14);
    a.b.log = [];
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'archerTower', points: [p(20, 20)] });
    expect(u.build).toBeNull();
    expect(a.texts()).toEqual(['Tarvitset ensin rakennuksen: Parakit.']);
    a.command({ unitIds: [u.id], kind: 'build', building: 'barracks', points: [p(20, 20)], then: [{ kind: 'build', building: 'archerTower', points: [p(25, 20)] }] });
    a.until(() => a.w.buildings.some((b) => b.kind === 'archerTower' && b.done), 3000);
    a.run(2);
    for (const kind of ['cannonTower', 'fortress', 'castle'] as const) {
      a.command({ unitIds: [u.id], kind: 'build', building: kind, points: [p(30, 20)] });
      expect(u.build).toBeNull();
    }
  });

  it('julkinen rajapinta: canTrain ei osta mitään', () => {
    const g = createGame('raja', 'noble');
    expect(g.view()).toMatchObject({ faction: 'noble', enemyFaction: 'brute', upgrades: { ...NO_UPGRADES } });
    expect(createGame('raja').view().faction).toBe('brute');
    expect(g.missingFor('workshop')).toBe('castle');
    expect(g.canTrain(999, 'worker')).toBe('notPossible');
  });
});

describe('factionin hinnat', () => {
  it('koulutus maksaa factionin hinnan, ja peruminen palauttaa saman', () => {
    for (const faction of ['brute', 'noble'] as const) {
      const a = arena('true', undefined, undefined, { faction });
      rich(a);
      const br = a.raise('barracks', 20, 20), cost = trainInfo('spearman', faction).cost;
      expect(buy(a, br, 'spearman')).toBe('ok');
      expect([20000 - a.me.gold, 20000 - a.me.wood]).toEqual([cost.gold, cost.wood]);
      const other = trainInfo('spearman', faction === 'brute' ? 'noble' : 'brute').cost;
      expect(cost.gold + cost.wood > other.gold + other.wood).toBe(faction === 'brute'); // Brute on kalliimpi kuin Noble
      let steps = 0;
      a.until(() => { steps++; return a.w.units.some((u) => u.kind === 'spearman'); });
      expect(steps / TPS).toBeCloseTo(trainInfo('spearman', faction).seconds, 0);
      buy(a, br, 'spearman');
      cancelTrain(a.w, 0, br.id, 0);
      expect(a.me.gold).toBe(20000 - cost.gold);
    }
  });
});

describe('lumber mill', () => {
  it('puu tuodaan sinne, jos se on lähempänä, kulta ei', () => {
    const a = arena('true', (t) => { for (let y = 10; y < 22; y++) t[idx(40, y)] = T.FOREST; }, undefined, { mines: [{ x: 36, y: 20 }] });
    a.raise('lumberMill', 36, 14);
    const [w, g] = [a.put(0, 'worker', 38.5, 15.5), a.put(0, 'worker', 35.5, 19.5)];
    a.command({ unitIds: [w.id], kind: 'gather', points: [p(40.5, 15.5)] });
    a.command({ unitIds: [g.id], kind: 'gather', points: [p(36.5, 20.5)] });
    a.until(() => a.me.wood === 10, 400);
    expect(w.x).toBeGreaterThan(36);
    a.until(() => g.carrying === 'gold');
    expect(a.me.gold).toBe(0);
    a.until(() => a.me.gold === 10);
    expect(g.x).toBeLessThan(20);
  });
});

describe('blacksmith', () => {
  it('kehitys koskee heti kaikkia omia taistelujoukkoja, myös kaukaisia, mutta ei vihollista eikä kuningasta', () => {
    const a = arena();
    rich(a);
    a.raise('barracks', 20, 20);
    const smith = a.raise('blacksmith', 24, 20);
    a.put(0, 'swordsman', 70.5, 20.5);
    expect(buy(a, smith, 'weapons')).toBe('ok');
    expect(20000 - a.me.gold).toBe(UPGRADES.weapons[0].cost.gold);
    expect(buy(a, smith, 'weapons')).toBe('limit'); // yksi taso kerrallaan
    expect(buy(a, smith, 'armor')).toBe('ok');
    a.until(() => a.view().upgrades.armor === 1, 2000);
    expect(a.view().upgrades).toEqual({ ...NO_UPGRADES, weapons: 1, armor: 1 });
    expect(a.texts()).toContain('Aseiden taso 1 valmistui.');
    const [own, foe] = a.w.players.map((p) => p.power);
    expect(own.swordsman).toMatchObject({ hp: 120, armor: 4.5, damage: 1.1 });
    expect(own.flyingWagon.armor).toBe(1.5);
    expect([own.commander.armor, own.worker.armor, foe.swordsman.armor, foe.swordsman.damage]).toEqual([5, 0, 3, 1]);
    expect(buy(a, smith, 'weapons')).toBe('requires'); // taso 2 vaatii fortressin
    a.raise('fortress', 26, 14);
    expect(buy(a, smith, 'weapons')).toBe('ok');
    a.until(() => a.view().upgrades.weapons === 2, 2000);
    expect(buy(a, smith, 'weapons')).toBe('requires'); // taso 3 vaatii castlen
    a.raise('castle', 30, 14);
    expect(buy(a, smith, 'weapons')).toBe('ok');
    a.until(() => a.view().upgrades.weapons === 3, 2000);
    expect(canTrain(a.w, 0, smith.id, 'weapons', 0)).toBe('limit');
    expect(own === a.me.power).toBe(false);
    expect(a.me.power.archer.damage).toBeCloseTo(1.3, 9);
    expect(a.view().resources.foodUsed).toBe(2); // kehitys ei varaa ruokaa
  });
});

describe('tornit', () => {
  it('scout tower näkee 14 ruudun päähän, muurit eivät valaise', () => {
    const a = arena();
    a.raise('scoutTower', 40, 40);
    a.raise('wall', 60, 60); a.raise('gate', 61, 60);
    expect(a.view().lights.find((l) => l.x === 40.5)).toMatchObject({ r: 14 });
    expect(a.view().lights.some((l) => l.x > 50)).toBe(false);
    const foe = a.put(1, 'swordsman', 53.5, 40.5);
    foe.stance = 'dontAttack';
    a.run(1);
    expect(a.view().enemies.map((e) => e.id)).toEqual([foe.id]);
  });

  it('valitsee lähimmän aseistetun kantamalta eikä ammu ohi kantaman', () => {
    const a = arena();
    const tower = a.raise('archerTower', 40, 40);
    const worker = a.put(1, 'worker', 43.5, 41), far = a.put(1, 'swordsman', 49.5, 41), near = a.put(1, 'swordsman', 46.5, 41);
    for (const u of [far, near]) u.stance = 'dontAttack';
    a.until(() => a.w.hits.length > 0, 10);
    expect(tower.target).toBe(near.id);
    a.until(() => near.dead, 1000);
    a.until(() => worker.dead, 400);
    a.run(100);
    expect(far.hp).toBe(120);
    expect(a.view().hits).toEqual([]);
  });

  it('cannon tower on päivitys tornin omassa jonossa: torni ei ammu sen aikana, ja peruminen palauttaa hinnan', () => {
    const a = arena();
    rich(a);
    const tower = a.raise('archerTower', 40, 40);
    tower.hp = 300;
    expect(buy(a, tower, 'cannonTower')).toBe('requires');
    a.raise('barracks', 20, 20); a.raise('blacksmith', 24, 20);
    expect(buy(a, tower, 'cannonTower')).toBe('requires'); // vaatii myös castlen
    a.raise('castle', 28, 14);
    expect(buy(a, tower, 'cannonTower')).toBe('ok');
    expect(buy(a, tower, 'cannonTower')).toBe('limit');
    expect(a.me.gold).toBe(20000 - CANNON_UPGRADE.cost.gold);
    const foe = a.put(1, 'swordsman', 45.5, 41);
    foe.stance = 'dontAttack'; foe.hp = 1e6;
    a.run(100);
    expect(foe.hp).toBe(1e6);
    expect(a.view().buildings.find((b) => b.id === tower.id)!.queue[0]).toMatchObject({ kind: 'cannonTower', progress: expect.closeTo(100 / (30 * TPS), 9) });
    cancelTrain(a.w, 0, tower.id, 0);
    // 100 / 300 = 1/3 kulunut -> jäljellä oleva 2/3 palautetaan.
    const remShare = (30 * TPS - 100) / (30 * TPS);
    expect([a.me.gold, a.me.wood]).toEqual([
      20000 - CANNON_UPGRADE.cost.gold + Math.round(CANNON_UPGRADE.cost.gold * remShare),
      20000 - CANNON_UPGRADE.cost.wood + Math.round(CANNON_UPGRADE.cost.wood * remShare),
    ]);
    a.run(40);
    expect(foe.hp).toBeLessThan(1e6);
    expect(buy(a, tower, 'cannonTower')).toBe('ok');
    a.run(30 * TPS + 1);
    expect(a.view().buildings.find((b) => b.id === tower.id)).toMatchObject({ kind: 'cannonTower', hp: 450, maxHp: 750, queue: [], progress: 1 });
    expect(a.texts()).toContain('Tykkitorni valmistui.');
    a.until(() => a.w.hits.some((h) => h.kind === 'cannon' && h.splash === 1.25), 100);
    expect(canTrain(a.w, 0, tower.id, 'cannonTower', 0)).toBe('notPossible');
  });

  it('cannon tower räjähtää 1,25 ruudun säteellä, puolikas vahinko osumaruudun ulkopuolella, osuu myös omiin muttei itseensä', () => {
    const a = arena();
    const tower = a.raise('cannonTower', 40, 40); // keskipiste (41, 41)
    const center = a.put(1, 'archer', 45.5, 41.5); // kohde (archer: armor 0, ei vs-kerrointa)
    const beside = a.put(1, 'archer', 46.5, 41.5); // viereinen ruutu -> 50 %
    const out = a.put(1, 'archer', 47.0, 41.5);    // etäisyys 1,5 > 1,25 -> 0
    const own = a.put(0, 'archer', 45.5, 42.5);    // oma yksikkö viereisessä ruudussa -> 50 %
    const ownWall = a.raise('wall', 44, 42, 0);    // oma muuri räjähdyssäteellä
    for (const u of [center, beside, out, own]) { u.stance = 'dontAttack'; u.hp = 1000; }
    a.until(() => a.w.hits.some((h) => h.kind === 'cannon' && h.splash === 1.25), 100);
    const dmgCenter = 1000 - center.hp;
    expect(dmgCenter).toBeGreaterThanOrEqual(30);
    expect(dmgCenter).toBeLessThanOrEqual(40);
    expect((1000 - beside.hp) / dmgCenter).toBeCloseTo(0.5, 5);
    expect((1000 - own.hp) / dmgCenter).toBeCloseTo(0.5, 5);
    expect(out.hp).toBe(1000);
    expect(ownWall.hp).toBeLessThan(ownWall.maxHp);
    expect(tower.hp).toBe(tower.maxHp);

    // Torni ei vahingoita itseään, vaikka vihollinen on aivan sen vieressä.
    const hugger = a.put(1, 'archer', 42.5, 41.0);
    hugger.stance = 'dontAttack'; hugger.hp = 1000;
    tower.cool = 0; tower.target = hugger.id;
    a.run(4);
    expect(hugger.hp).toBeLessThan(1000);
    expect(tower.hp).toBe(tower.maxHp);
  });
});

describe('muurit ja portit', () => {
  it('vedetty muuri rakentuu ruutu kerrallaan, ohittaa varatut ja maksaa vain rakennetuista', () => {
    const a = arena();
    rich(a);
    a.raise('farm', 24, 18);
    a.b.log = [];
    const u = a.put(0, 'worker', 18.5, 20.5);
    const tiles = line(21, 19, 1, 0, 8); // farmi peittää ruudut 24 ja 25
    a.command({ unitIds: [u.id], kind: 'build', building: 'wall', points: tiles, then: [{ kind: 'move', points: [p(22.5, 24.5)] }] });
    expect(a.own(u)!.queue).toHaveLength(1);
    a.until(() => !u.current && !u.active, 4000);
    expect(walls(a).map((b) => b.x)).toEqual([21, 22, 23, 26, 27, 28]);
    expect(walls(a).every((b) => b.done)).toBe(true);
    expect(a.me.gold).toBe(20000 - 6 * BUILDINGS.wall.cost.gold);
    expect(gap(u, p(22.5, 24.5))).toBeLessThan(1);
    expect(a.texts()).toEqual([]); // muurin paloista ei kerrota erikseen
  });

  it('kaukaiselle rakentajalle koko muuri lähtee yhtenä käskynä', () => {
    const a = arena();
    rich(a);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const u = a.put(0, 'worker', 45.5, 15.5);
    const tiles = line(48, 12, 0, 1, 5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'wall', points: tiles });
    expect(a.view().pending[0]).toMatchObject({ kind: 'build', points: tiles });
    a.until(() => walls(a).length === 5 && walls(a).every((b) => b.done), 3000);
  });

  it('monta rakentajaa jakaa ruudut keskenään', () => {
    const time = (n: number): number => {
      const a = arena();
      rich(a);
      const us = line(0, 0, 1, 0, n).map((_, i) => a.put(0, 'worker', 20.5 + i, 21.5));
      a.command({ unitIds: us.map((u) => u.id), kind: 'build', building: 'wall', points: line(16, 24, 1, 0, 12) });
      return a.until(() => walls(a).length === 12 && walls(a).every((b) => b.done), 6000);
    };
    expect(time(3)).toBeLessThan(time(1) / 2);
  });

  it('jokainen muuripala maksetaan aloitettaessa, ja rahan loppuminen peruu loput käskystä ja kertoo syyn kerran', () => {
    const a = arena();
    a.me.gold = 12; a.me.wood = 100;
    const u = a.put(0, 'worker', 18.5, 20.5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'wall', points: line(21, 19, 1, 0, 8) });
    a.until(() => walls(a).length === 1, 4000);
    expect([a.me.gold, a.me.wood]).toEqual([7, 90]); // koko pala veloitetaan heti työmaan alkaessa
    a.until(() => a.texts().length > 0, 4000);
    expect(walls(a)).toHaveLength(2); // kolmas pala ei ala lainkaan
    expect(walls(a).every((b) => b.done)).toBe(true);
    expect([a.me.gold, a.me.wood]).toEqual([2, 80]);
    expect(a.texts()).toEqual(['Kulta ei riitä. Muuri maksaa 5 kultaa ja 10 puuta.']);
    expect(u.build).toBeNull();
    // Käsky on peruttu: lokia ei roskapostiteta eikä työ jatku itsestään, vaikka varoja tulisi lisää.
    a.me.gold = 100;
    a.run(200);
    expect(a.texts()).toHaveLength(1);
    expect(walls(a)).toHaveLength(2);
    expect(a.me.gold).toBe(100);
  });

  it('rakentaja jää umpinaisen muurin sisälle päärakennuksen luo eikä ulkopuolelle', () => {
    const a = arena();
    rich(a);
    const u = a.put(0, 'worker', 22.5, 18.5);
    const ring = [...line(10, 10, 1, 0, 11), ...line(20, 11, 0, 1, 10), ...line(19, 20, -1, 0, 10), ...line(10, 19, 0, -1, 9)];
    a.command({ unitIds: [u.id], kind: 'build', building: 'wall', points: ring });
    a.until(() => !u.current, 12000);
    expect(walls(a)).toHaveLength(40);
    expect(onOpen(a, u)).toBe(true);
    expect(u.x > 11 && u.x < 20 && u.y > 11 && u.y < 20).toBe(true);
  });

  it('portista pääsevät vain omat: kartta, reitti, omat joukot ja vihollinen', () => {
    const a = arena('true', (t) => { for (let y = 0; y < 96; y++) if (y !== 30) t[idx(30, y)] = T.WATER; });
    const gate = a.raise('gate', 30, 30);
    const t = idx(30, 30);
    expect([a.w.ground[0][t], a.w.ground[1][t], a.view().chart.terrain[t], a.view().liveTerrain[t]]).toEqual([T.GATE, T.BUILDING, T.GATE, T.GATE]);
    const u = a.put(0, 'swordsman', 26.5, 30.5), foe = a.put(1, 'swordsman', 34.5, 30.5);
    u.stance = foe.stance = 'dontAttack';
    const k = a.me.king;
    k.x = k.post.x = 25.5; k.y = k.post.y = 28.5;
    a.run(1);
    expect(a.preview([u], p(36.5, 30.5)).at(-1)).toEqual(p(36.5, 30.5));
    a.command({ unitIds: [u.id], points: [p(36.5, 32.5)] });
    a.until(() => !u.active);
    expect(u.x).toBeGreaterThan(36);
    foe.post.x = 26.5;
    a.run(200);
    expect(foe.x).toBeGreaterThan(31);
    gate.hp = 0;
    a.run(1);
    expect([a.w.ground[0][t], a.w.ground[1][t], a.view().chart.terrain[t]]).toEqual([T.GRASS, T.GRASS, T.GRASS]);
  });

  it('keskeneräinen portti ei päästä ketään, ja vihollisen portti on pelaajalle tavallinen rakennus', () => {
    const a = arena();
    rich(a);
    a.raise('fortress', 26, 14);
    const u = a.put(0, 'worker', 22.5, 20.5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'gate', points: [p(24, 20)] });
    a.until(() => a.w.buildings.some((b) => b.kind === 'gate'));
    expect(a.view().chart.terrain[idx(24, 20)]).toBe(T.BUILDING);
    a.until(() => a.w.buildings.find((b) => b.kind === 'gate')!.done, 400);
    expect(a.view().chart.terrain[idx(24, 20)]).toBe(T.GATE);
    a.raise('gate', 60, 60, 1);
    expect([a.w.ground[0][idx(60, 60)], a.w.ground[1][idx(60, 60)]]).toEqual([T.BUILDING, T.GATE]);
  });

  it('kaukainen oma joukko tietää uudesta muurista heti ja kiertää sen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 50.5, 15.5);
    a.raise('wall', 70, 15);
    expect(u.nav[idx(70, 15)]).toBe(T.BUILDING);
    expect(a.preview([u], p(80.5, 15.5)).length).toBeGreaterThan(2);
  });
});

describe('päärakennuksen päivitykset', () => {
  it('town hall päivittyy fortressiksi ja castleksi: hinta, aika, jono, peruminen, hp ja näkökenttä', () => {
    const a = arena('true', (t) => { t[idx(28, 15)] = T.FOREST; t[idx(30, 15)] = T.FOREST; }, undefined, { dayNight: false });
    rich(a);
    const main = a.w.buildings.find((b) => b.kind === 'main')!;
    const cx = main.x + main.size / 2, cy = main.y + main.size / 2;
    main.hp = 1000; // vaurio säilyy päivityksen yli

    // Koulutuksen aikana ei voi päivittää, ja peruminen sallii päivityksen.
    expect(buy(a, main, 'worker')).toBe('ok');
    expect(buy(a, main, 'fortress')).toBe('limit');
    cancelTrain(a.w, 0, main.id, 0);
    expect([a.me.gold, a.me.wood]).toEqual([20000, 20000]);

    // Päivitys fortressiksi: hinta, kesto ja koulutuksen esto.
    expect(buy(a, main, 'fortress')).toBe('ok');
    expect([20000 - a.me.gold, 20000 - a.me.wood]).toEqual([MAIN_UPGRADES.fortress.cost.gold, MAIN_UPGRADES.fortress.cost.wood]);
    expect(buy(a, main, 'fortress')).toBe('limit');
    expect(buy(a, main, 'worker')).toBe('limit');
    a.run(100);
    expect(a.view().buildings.find((b) => b.id === main.id)!.queue[0])
      .toMatchObject({ kind: 'fortress', progress: expect.closeTo(100 / (MAIN_UPGRADES.fortress.seconds * TPS), 9) });

    // Peruminen palauttaa jäljellä olevan osuuden hinnasta ja koulutus toimii taas.
    cancelTrain(a.w, 0, main.id, 0);
    const fortRem = (MAIN_UPGRADES.fortress.seconds * TPS - 100) / (MAIN_UPGRADES.fortress.seconds * TPS);
    expect([a.me.gold, a.me.wood]).toEqual([
      20000 - MAIN_UPGRADES.fortress.cost.gold + Math.round(MAIN_UPGRADES.fortress.cost.gold * fortRem),
      20000 - MAIN_UPGRADES.fortress.cost.wood + Math.round(MAIN_UPGRADES.fortress.cost.wood * fortRem),
    ]);
    expect(canTrain(a.w, 0, main.id, 'worker', 0)).toBe('ok');

    // Valmis fortress: hp +750, näkökenttä 13 ja uudet ruudut paljastuvat.
    expect(a.view().liveTerrain[idx(28, 15)]).toBe(T.UNKNOWN); // etäisyys 13 -> ei näy vielä town hallilla (11)
    expect(buy(a, main, 'fortress')).toBe('ok');
    a.run(MAIN_UPGRADES.fortress.seconds * TPS + 1);
    expect(a.view().buildings.find((b) => b.id === main.id)).toMatchObject({ kind: 'fortress', hp: 1750, maxHp: 2250, queue: [], progress: 1 });
    expect(a.texts()).toContain('Linnoitus valmistui.');
    expect(a.view().lights.find((l) => l.x === cx && l.y === cy)?.r).toBe(13);
    expect(a.view().liveTerrain[idx(28, 15)]).toBe(T.FOREST); // etäisyys 13 -> näkyy nyt
    expect(a.view().liveTerrain[idx(30, 15)]).toBe(T.UNKNOWN); // etäisyys 15 -> ei vielä

    // Päivitys castleksi: hinta, kesto, hp +750 ja näkökenttä 15.
    const beforeGold = a.me.gold, beforeWood = a.me.wood;
    expect(buy(a, main, 'castle')).toBe('ok');
    expect([beforeGold - a.me.gold, beforeWood - a.me.wood]).toEqual([MAIN_UPGRADES.castle.cost.gold, MAIN_UPGRADES.castle.cost.wood]);
    expect(buy(a, main, 'worker')).toBe('limit');
    a.run(MAIN_UPGRADES.castle.seconds * TPS + 1);
    expect(a.view().buildings.find((b) => b.id === main.id)).toMatchObject({ kind: 'castle', hp: 2500, maxHp: 3000, queue: [], progress: 1 });
    expect(a.texts()).toContain('Linna valmistui.');
    expect(a.view().lights.find((l) => l.x === cx && l.y === cy)?.r).toBe(15);
    expect(a.view().liveTerrain[idx(30, 15)]).toBe(T.FOREST); // etäisyys 15 -> nyt näkyy
    expect(canTrain(a.w, 0, main.id, 'castle', 0)).toBe('notPossible');
    expect(canTrain(a.w, 0, main.id, 'fortress', 0)).toBe('notPossible');
    expect(canTrain(a.w, 0, main.id, 'worker', 0)).toBe('ok');
  });

  it('castle ampuu nuolia maahan ja ilmaan myös työläistä kouluttaessa', () => {
    const a = arena();
    rich(a);
    const castle = a.raise('castle', 40, 40);
    const ground = a.put(1, 'swordsman', 47.5, 41.5);
    const flyer = a.put(1, 'flyingWagon', 47.5, 42.5);
    ground.stance = flyer.stance = 'dontAttack';
    expect(buy(a, castle, 'worker')).toBe('ok');
    a.until(() => a.w.hits.some((h) => h.kind === 'arrow'), 10);
    a.until(() => ground.dead, 1000);
    a.until(() => flyer.hp < maxHpOf(a.w, flyer), 100);
    expect(a.w.units.some((u) => u.kind === 'worker')).toBe(true);
  });

  it('kukin päärakennus päivitetään erikseen; yksikin fortress avaa rakennukset ja sen tuhoutuminen lukitsee ne taas', () => {
    const a = arena();
    rich(a);
    const second = a.raise('main', 26, 14);
    expect(missingFor(a.w, 0, 'gate')).toBe('fortress');
    expect(buy(a, second, 'fortress')).toBe('ok');
    a.run(MAIN_UPGRADES.fortress.seconds * TPS + 1);
    expect(second.kind).toBe('fortress');
    expect(a.w.buildings.find((b) => b.id !== second.id)!.kind).toBe('main');
    expect(missingFor(a.w, 0, 'gate')).toBeNull();
    expect(missingFor(a.w, 0, 'blacksmith')).toBe('barracks');
    a.raise('barracks', 20, 20);
    expect(missingFor(a.w, 0, 'blacksmith')).toBeNull();
    expect(missingFor(a.w, 0, 'manaFountain')).toBe('blacksmith');
    a.raise('blacksmith', 24, 20);
    expect(missingFor(a.w, 0, 'manaFountain')).toBeNull();
    expect(missingFor(a.w, 0, 'workshop')).toBe('castle');
    // Fortress tuhoutuu -> town hall ei riitä enää 2. tason rakennuksiin.
    second.hp = 0;
    a.run(1);
    expect(missingFor(a.w, 0, 'gate')).toBe('fortress');
    expect(missingFor(a.w, 0, 'blacksmith')).toBe('fortress');
    expect(missingFor(a.w, 0, 'manaFountain')).toBe('fortress');
  });
});

describe('monen rakennuksen jono ja plannedBuilds', () => {
  it('monen saman rakennuksen käsky ohittaa päällekkäiset ja työläiset rakentavat jokaisen yhdessä järjestyksessä', () => {
    const a = arena();
    rich(a);
    const w1 = a.put(0, 'worker', 18.5, 20.5);
    const w2 = a.put(0, 'worker', 18.5, 21.5);
    // (23, 20) menee päällekkäin 2×2-farmin (22, 20) kanssa ja ohitetaan.
    a.command({ unitIds: [w1.id, w2.id], kind: 'build', building: 'farm', points: [p(22, 20), p(23, 20), p(24, 20), p(26, 20)] });
    expect(a.view().plannedBuilds).toEqual([
      { kind: 'farm', x: 22, y: 20, by: [w1.id, w2.id] },
      { kind: 'farm', x: 24, y: 20, by: [w1.id, w2.id] },
      { kind: 'farm', x: 26, y: 20, by: [w1.id, w2.id] },
    ]);

    const startedOrder: number[] = [];
    const maxBuilders = new Map<number, number>();
    let farm1DoneBeforeFarm2Started = false;
    let farm2DoneBeforeFarm3Started = false;
    a.until(() => {
      const farms = a.w.buildings.filter((b) => b.owner === 0 && b.kind === 'farm');
      for (const f of farms) {
        if (!startedOrder.includes(f.x)) {
          if (f.x === 24) farm1DoneBeforeFarm2Started = farms.some((o) => o.x === 22 && o.done);
          if (f.x === 26) farm2DoneBeforeFarm3Started = farms.some((o) => o.x === 24 && o.done);
          startedOrder.push(f.x);
        }
        maxBuilders.set(f.x, Math.max(maxBuilders.get(f.x) ?? 0, f.builders));
      }
      return farms.length === 3 && farms.every((f) => f.done);
    }, 6000);

    expect(startedOrder).toEqual([22, 24, 26]);
    expect(farm1DoneBeforeFarm2Started).toBe(true);
    expect(farm2DoneBeforeFarm3Started).toBe(true);
    expect([maxBuilders.get(22), maxBuilders.get(24), maxBuilders.get(26)]).toEqual([2, 2, 2]);
    expect(a.view().plannedBuilds).toEqual([]);
  });

  it('plannedBuilds näyttää omat jonossa ja lähetillä olevat rakennukset, poistuu aloituksessa eikä näy liittolaiselle', () => {
    const seats: Seats = [
      { team: 0, base: p(15.5, 15.5) },
      { team: 1, base: p(80.5, 80.5) },
      { team: 0, base: p(15.5, 25.5) },
      { team: 1, base: p(80.5, 65.5) },
    ];
    const a = arena('true', undefined, undefined, { seats });
    rich(a);
    a.run(1);
    expect(a.view(0).ally?.linked).toBe(true);
    expect(a.view(2).ally?.linked).toBe(true);

    const near = a.put(0, 'worker', 18.5, 18.5);
    const far = a.put(0, 'worker', 50.5, 15.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.command({
      unitIds: [near.id],
      kind: 'build',
      building: 'farm',
      points: [p(22, 18), p(24, 18)],
      then: [{ kind: 'build', building: 'barracks', points: [p(22, 21)] }],
    }, 0);
    a.command({
      unitIds: [far.id],
      kind: 'build',
      building: 'farm',
      points: [p(54, 15)],
      then: [{ kind: 'build', building: 'farm', points: [p(56, 15)] }],
    }, 0);

    expect(a.view(0).plannedBuilds).toEqual([
      { kind: 'farm', x: 22, y: 18, by: [near.id] },
      { kind: 'farm', x: 24, y: 18, by: [near.id] },
      { kind: 'barracks', x: 22, y: 21, by: [near.id] },
      { kind: 'farm', x: 54, y: 15, by: [far.id] },
      { kind: 'farm', x: 56, y: 15, by: [far.id] },
    ]);
    // Liittolainen ei koskaan näe pelaajan 0 plannedBuilds-merkintöjä edes linkitettynä.
    expect(a.view(2).plannedBuilds).toEqual([]);

    // Kun ensimmäinen farmi alkaa, se poistuu plannedBuildsista, muut jäävät.
    a.until(() => a.w.buildings.some((b) => b.owner === 0 && b.kind === 'farm' && b.x === 22 && b.y === 18), 500);
    expect(a.view(0).plannedBuilds).not.toContainEqual({ kind: 'farm', x: 22, y: 18, by: [near.id] });
    expect(a.view(0).plannedBuilds).toContainEqual({ kind: 'farm', x: 24, y: 18, by: [near.id] });
    expect(a.view(0).plannedBuilds).toContainEqual({ kind: 'barracks', x: 22, y: 21, by: [near.id] });
    expect(a.view(2).plannedBuilds).toEqual([]);

    // Kun kaikki läheiset ja kaukaiset työmaat ovat alkaneet, plannedBuilds on tyhjä.
    a.until(() =>
      a.w.buildings.some((b) => b.owner === 0 && b.kind === 'barracks' && b.x === 22 && b.y === 21) &&
      a.w.buildings.some((b) => b.owner === 0 && b.kind === 'farm' && b.x === 56 && b.y === 15), 6000);
    expect(a.view(0).plannedBuilds).toEqual([]);
    expect(a.view(2).plannedBuilds).toEqual([]);
  });
});
