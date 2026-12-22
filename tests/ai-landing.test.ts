// Tekoälyn maihinnousujen johto Saaristossa (docs/VAIHE6.md, Saariston maihinnousut 2): aalto yhteen paikkaan, reitti
// avomerellä, purku johtoon heti, haamulaivat ja lastattu laiva ilman matkaa.
import { describe, expect, it } from 'vitest';
import { gap } from '../src/ai/geo';
import { isleAt } from '../src/ai/isles';
import { SKILLS } from '../src/ai/levels';
import { createMind, look, type Mind } from '../src/ai/mind';
import { createNaval, embark, landingBeaches, landings, runNaval, seaLane, shipsWanted, type Naval } from '../src/ai/naval';
import { Dice } from '../src/ai/rng';
import { createTraining, runTraining } from '../src/ai/training';
import { createWar } from '../src/ai/war';
import { T, TPS, type EnemyView, type GameView } from '../src/sim/types';
import { MIN, N, building, enemy, harbour, stage, unit, type Stage } from './ai-stage';

const mind = (s: Stage, level: 'normal' | 'hard' = 'normal'): Mind => createMind(s.game, SKILLS[level], new Dice(`maihinnousu/${level}`));
const navy = (m: Mind): Naval => createNaval(m, createWar(m));
const FOE = { x: 20.5, y: 60.5 }; // kohde tavallisella saarella B (x < 40, y >= 52)
const foeHall = (v: GameView): void => { v.enemyBuildings = [{ ...building(800, 'main', 19, 59), owner: 1 } as never]; };

describe('maihinnousun paikat', () => {
  it('kaikki laivat purkavat samaan paikkaan, eivät eri puolille saarta', () => {
    const s = stage((v) => { harbour(v, 15); foeHall(v); }), m = mind(s);
    const drops = landingBeaches(m, isleAt(m.isles!, FOE), FOE, 4, { x: 54.5, y: 78.5 });
    expect(drops.length).toBeGreaterThanOrEqual(2);
    for (const p of drops) expect(gap(p, drops[0]!)).toBeLessThanOrEqual(14);
  });

  it('umpinaiseen tukikohtaan noustaan maihin sen lähelle: muuten koko loppuottelu jäisi odottamaan', () => {
    const s = stage((v) => {
      harbour(v, 15);
      // Vihollisen tukikohta on vuorten ympäröimä: kohteeseen ei pääse yhdeltäkään rannalta.
      for (let y = 54; y <= 66; y++) for (let x = 14; x <= 26; x++) if (x === 14 || x === 26 || y === 54 || y === 66) v.chart.terrain[y * N + x] = T.MOUNTAIN;
    });
    const m = mind(s), isle = isleAt(m.isles!, { x: 30.5, y: 70.5 });
    expect(landings(m, isle, 2, FOE, (p) => gap(p, FOE), null, true).length).toBeGreaterThan(0);
    expect(landingBeaches(m, isle, FOE, 2, { x: 54.5, y: 78.5 }).length).toBeGreaterThan(0);
    // Vain hyökkäys tyytyy rantaan, jolta pääsee kohteen lähelle: pakeneva kuningas tai uuden saaren työläiset jäisivät muurin taakse.
    expect(landings(m, isle, 2, FOE, (p) => gap(p, FOE))).toEqual([]);
  });
});

describe('reitti merellä', () => {
  it('laiva kiertää vieraan saaren rannan ja nähdyt jousimiehet', () => {
    const archer: EnemyView = enemy(900, 'archer', 38.5, 62.5);
    const s = stage((v) => { harbour(v, 15); v.enemies = [archer]; }), m = mind(s);
    // Rikkaan saaren C rannalle (39, 20) suoraan salmea pitkin: jousimies B:n rannalla yltää laivaan salmen länsilaidalla.
    const { points, length } = seaLane(m, { x: 39.5, y: 20.5 })({ x: 54.5, y: 78.5 });
    expect(points.length).toBeGreaterThan(2);
    expect(length).toBeGreaterThan(50);
    for (const p of points) {
      expect(s.view.chart.terrain[Math.floor(p.y) * N + Math.floor(p.x)]).toBe(T.WATER);
      expect(gap(p, archer), JSON.stringify(p)).toBeGreaterThan(8.5);
    }
  });
});

describe('väylän pituus', () => {
  it('vino väylä on pidempi kuin sen ruutujen määrä: aikaraja ei alita todellista matkaa', () => {
    const s = stage((v) => { harbour(v, 15); v.chart.terrain.fill(T.WATER); }), m = mind(s);
    const diagonal = seaLane(m, { x: 10.5, y: 10.5 })({ x: 70.5, y: 70.5 }), straight = seaLane(m, { x: 10.5, y: 70.5 })({ x: 70.5, y: 70.5 });
    expect(diagonal.length).toBeGreaterThan(Math.hypot(60, 60) - 2);
    expect(straight.length).toBeGreaterThan(60);
    expect(straight.length).toBeLessThan(60 * 1.15 + 4); // suoran väylän arvio ei muuttunut
  });
});

describe('purku ja johto', () => {
  it('joukko saa käskyt pian ensimmäisen maihin noustua, vaikka joku jäi rannalla pimeään', () => {
    const s = stage((v) => { harbour(v, 15); foeHall(v); }), m = mind(s), nav = navy(m);
    const troops = s.view.own.filter((u) => u.id >= 200 && u.id < 300), ship = s.view.own.find((u) => u.id === 300)!;
    const isle = isleAt(m.isles!, FOE), drop = landingBeaches(m, isle, FOE, 1, ship);
    const v = embark(m, nav, 'invade', troops, [ship], { isle, goal: FOE, drop }, () => [])!;
    for (const u of troops) Object.assign(u, { aboard: 300, x: ship.x, y: ship.y });
    ship.cargo = troops.map((u) => u.id);
    const step = (): void => { s.view.tick += TPS; look(m); runNaval(m, nav, null); };
    step();
    expect(v.phase).toBe('sail');
    // Laiva on pimeässä rannalla. Yhdestä matkustajasta ei kuulu mitään, muut ovat maissa.
    Object.assign(ship, { live: false, x: drop[0]!.x - 1, y: drop[0]!.y });
    troops[0]!.live = false;
    for (const u of troops.slice(1)) Object.assign(u, { aboard: 0, x: drop[0]!.x, y: drop[0]!.y });
    for (let i = 0; i < 8; i++) step();
    expect(nav.voyages.includes(v)).toBe(false);
    expect(nav.stats.landings).toBe(1);
    expect(s.view.tick).toBeLessThan(v.due);
  });

  it('laivasta myöhästynyt tai kaatunut minikomentaja: sotilaat eivät jää rantaan odottamaan vaan hyökkäävät kohteeseen', () => {
    const gather = { x: 30.5, y: 70.5 };
    const start = () => {
      const s = stage((v) => { harbour(v, 15); foeHall(v); v.own.push(unit(v, 400, 'minicommander', { x: 66, y: 81 })); }), m = mind(s), nav = navy(m);
      const troops = s.view.own.filter((u) => u.id >= 200 && u.id < 300), mini = s.view.own.find((u) => u.id === 400)!, ship = s.view.own.find((u) => u.id === 300)!;
      const isle = isleAt(m.isles!, FOE), drop = landingBeaches(m, isle, FOE, 1, ship);
      const v = embark(m, nav, 'invade', [mini, ...troops], [ship], { isle, goal: FOE, drop }, (u) => (u.kind === 'minicommander' ? [] : [{ kind: 'attack', points: [gather] }]))!;
      expect(v.mini).toBe(400);
      for (const u of troops) Object.assign(u, { aboard: 300, x: ship.x, y: ship.y });
      ship.cargo = troops.map((u) => u.id);
      const step = (): void => { s.view.tick += TPS; look(m); runNaval(m, nav, null); };
      const charge = () => s.orders.filter((o) => o.kind === 'attack' && o.points[0]!.x === FOE.x && o.points[0]!.y === FOE.y);
      return { s, v, troops, mini, ship, step, charge };
    };

    // Minikomentaja ei ehdi kyytiin ennen lastauksen aikarajaa.
    const late = start();
    for (let i = 0; i < 600 && late.v.phase === 'board'; i++) late.step();
    expect(late.v.phase).toBe('sail');
    expect(late.v.mini).toBe(0);
    expect(late.charge().at(-1)!.unitIds.slice().sort()).toEqual(late.troops.map((u) => u.id).sort());

    // Minikomentaja on kyydissä, laivat lähtevät, ja se kaatuu matkalla.
    const sunk = start();
    Object.assign(sunk.mini, { aboard: 300, x: sunk.ship.x, y: sunk.ship.y });
    sunk.ship.cargo = [400, ...sunk.troops.map((u) => u.id)];
    sunk.step();
    expect(sunk.v.phase).toBe('sail');
    expect(sunk.charge()).toEqual([]);
    sunk.s.view.own = sunk.s.view.own.filter((u) => u.id !== 400);
    sunk.ship.cargo = sunk.troops.map((u) => u.id);
    sunk.step();
    expect(sunk.charge().at(-1)!.unitIds.slice().sort()).toEqual(sunk.troops.map((u) => u.id).sort());
  });

  it('lastattu laiva, jolla ei ole matkaa, purkaa joukot kotirantaan', () => {
    const s = stage((v) => {
      harbour(v, 15, { soldiers: 3 });
      const ship = v.own.find((u) => u.id === 300)!;
      ship.cargo = [200, 201, 202]; ship.x = 47.5; ship.y = 70.5;
      for (const u of v.own) if (u.id >= 200 && u.id < 203) Object.assign(u, { aboard: 300, x: ship.x, y: ship.y });
    });
    const m = mind(s), nav = navy(m);
    for (let i = 0; i < 25; i++) { s.view.tick += TPS; look(m); runNaval(m, nav, null); }
    const unload = s.orders.find((o) => o.kind === 'unload' && o.unitIds.includes(300))!;
    expect(unload).toBeDefined();
    expect(isleAt(m.isles!, unload.points[0]!)).toBe(isleAt(m.isles!, m.home));
  });
});

describe('haamulaivat', () => {
  const ghosts = (seenAt: number) => {
    const s = stage((v) => {
      harbour(v, 20, { soldiers: 30 });
      for (let i = 0; i < 6; i++) v.own.push(unit(v, 301 + i, 'transportShip', { x: 44.5, y: 60.5 + i, cargo: [], live: false, seenAt, state: 'moving' }));
    });
    const m = mind(s), nav = navy(m);
    nav.shipGoal = 4;
    return { s, m, nav };
  };

  it('laiva, josta ei ole kuulunut minuuttiin, ei täytä laivojen tavoitetta', () => {
    expect(shipsWanted(ghosts(20 * MIN - 2 * MIN).m)).toBe(3);
    expect(shipsWanted(ghosts(20 * MIN - 5 * TPS).m)).toBe(0); // juuri nähdyt lasketaan
  });

  it('onnistuneen maihinnousun laiva on paluumatkalla pimeässä: sitä ei lasketa kadonneeksi ennen kuin sen pitäisi olla kotona', () => {
    const s = stage((v) => { harbour(v, 15); foeHall(v); }), m = mind(s), nav = navy(m);
    const troops = s.view.own.filter((u) => u.id >= 200 && u.id < 300), ship = s.view.own.find((u) => u.id === 300)!;
    const isle = isleAt(m.isles!, FOE), drop = landingBeaches(m, isle, FOE, 1, ship);
    const v = embark(m, nav, 'invade', troops, [ship], { isle, goal: FOE, drop }, () => [])!;
    for (const u of troops) Object.assign(u, { aboard: 300, x: ship.x, y: ship.y });
    ship.cargo = troops.map((u) => u.id);
    const step = (n = 1): void => { for (let i = 0; i < n; i++) { s.view.tick += TPS; look(m); runNaval(m, nav, null); } };
    step();
    expect(v.phase).toBe('sail');
    step(90); // menomatka pimeässä
    Object.assign(ship, { live: false, x: drop[0]!.x - 1, y: drop[0]!.y, cargo: [], seenAt: s.view.tick - 90 * TPS });
    for (const u of troops) Object.assign(u, { aboard: 0, x: drop[0]!.x, y: drop[0]!.y });
    step(3);
    expect(nav.voyages.includes(v)).toBe(false);
    nav.shipGoal = 1;
    expect(shipsWanted(m)).toBe(0); // laiva on tulossa kotiin, korvaajaa ei tehdä
    s.view.tick += 4 * MIN; look(m);
    expect(shipsWanted(m)).toBe(1); // ei palannut ajallaan: nyt se on kadonnut
    Object.assign(ship, { live: true, seenAt: s.view.tick });
    look(m);
    expect(shipsWanted(m)).toBe(0);
  });

  it('parakit jättävät puuttuville laivoille ruokaa', () => {
    const { s, m } = ghosts(18 * MIN);
    // Telakka tekee jo laivaa, ja ruokaa on vapaana vain kahdelle vielä puuttuvalle (2 × 2).
    s.view.buildings.find((b) => b.kind === 'shipyard')!.queue = [{ kind: 'transportShip' } as never];
    s.view.resources = { ...s.view.resources, foodUsed: 147, foodCap: 150 };
    look(m); runTraining(m, createTraining(m));
    expect(s.trained.filter((t) => t.id === 51)).toEqual([]);
  });

  it('vaaran aikana parakit kouluttavat puolustajia, vaikka laivoja puuttuu', () => {
    const { s, m } = ghosts(18 * MIN);
    s.view.buildings.find((b) => b.kind === 'shipyard')!.queue = [{ kind: 'transportShip' } as never];
    s.view.resources = { ...s.view.resources, foodUsed: 147, foodCap: 150 };
    look(m);
    m.alarm = m.tick; // kotiin hyökätään juuri nyt
    runTraining(m, createTraining(m));
    expect(s.trained.filter((t) => t.id === 51).length).toBeGreaterThan(0);
  });
});
