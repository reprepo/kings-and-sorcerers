// Saaristotutoriaalin runko: kartta, alkutilanne, ohittaminen, luvat ja kuninkaiden suoja. Vaiheet: tutorial-sea-ch1..4.test.ts.
import { describe, expect, it } from 'vitest';
import { STRAIT_MIN, missingResearch } from '../src/sim/data';
import { createTutorial } from '../src/sim/game';
import { computeRegions, islandAt } from '../src/sim/regions';
import { stepScenario } from '../src/sim/sim';
import { createSeaDirector, SEA_FINALE, SEA_STEP_COUNT, SEA_STEPS, seaPermissions, seaStep } from '../src/sim/tutorial-sea';
import { buildSeaMap, ISLANDS, SEA_MAP_SIZE, type SeaIsland } from '../src/sim/tutorial-sea-map';
import { T, type Faction } from '../src/sim/types';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const N = SEA_MAP_SIZE;

describe('Saaristotutoriaali: kartta', () => {
  const map = buildSeaMap();
  const r = computeRegions(map.terrain);

  it('neljä erillistä saarta ja yksi yhtenäinen meri', () => {
    expect(r.islandCount).toBe(4);
    expect(r.seaCount).toBe(1);
    const ids = (Object.keys(ISLANDS) as SeaIsland[]).map((k) => islandAt(r, ISLANDS[k].at));
    expect(new Set(ids).size).toBe(4);
    expect(ids).not.toContain(0);
  });

  it(`saarten välissä on vähintään ${STRAIT_MIN} ruutua vettä`, () => {
    const shore: { x: number; y: number; id: number }[] = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const id = r.island[y * N + x]!;
      if (id && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => r.sea[(y + dy!) * N + x + dx!])) shore.push({ x, y, id });
    }
    let min = Infinity;
    for (const a of shore) for (const b of shore) if (a.id < b.id) min = Math.min(min, Math.hypot(Math.max(0, Math.abs(a.x - b.x) - 1), Math.max(0, Math.abs(a.y - b.y) - 1)));
    expect(min).toBeGreaterThanOrEqual(STRAIT_MIN);
  });

  it('saaret eivät ulotu kartan reunaan', () => {
    for (let i = 0; i < N; i++) for (const t of [i, (N - 1) * N + i, i * N, i * N + N - 1]) expect(map.terrain[t]).toBe(T.WATER);
  });
});

describe('Saaristotutoriaali: runko', () => {
  for (const f of FACTIONS) {
    it(`${f}: alkutilanne on suunnitelman mukainen`, () => {
      const g = createTutorial(f, 'sea');
      const v = g.view();
      expect(v.mapKind).toBe('archipelago');
      const n = (kind: string): number => v.own.filter((u) => u.kind === kind).length;
      expect(n('commander')).toBe(1);
      expect(n('worker')).toBe(6);
      expect(n('swordsman') + n('spearman') + n('archer')).toBe(6);
      expect(n('sorcerer')).toBe(1);
      expect(n('messenger')).toBe(1);
      const kinds = v.buildings.map((b) => b.kind);
      for (const k of ['fortress', 'barracks', 'lumberMill', 'blacksmith', 'manaFountain', 'archerTower', 'farm']) expect(kinds).toContain(k);
      expect(g.tutorialState().stepCount).toBe(16);
      expect(g.tutorialState().chapterCount).toBe(4);
    });

    it(`${f}: jokaisen vaiheen voi ohittaa, ja tekstit ja lavavalot ovat kunnossa`, () => {
      const g = createTutorial(f, 'sea');
      const ids: string[] = [];
      for (let i = 0; i < SEA_STEP_COUNT; i++) {
        for (let t = 0; t < 30; t++) g.step();
        const st = g.tutorialState();
        expect(st.stepIndex).toBe(i);
        ids.push(st.stepId);
        for (const text of [st.titleEn, st.titleFi]) expect(text.length, st.stepId).toBeGreaterThan(3);
        for (const text of [st.bodyEn, st.bodyFi]) expect(text.length, st.stepId).toBeGreaterThan(40);
        expect(st.bodyEn).not.toBe(st.bodyFi);
        expect(st.checklist.length).toBeGreaterThan(0);
        for (const c of st.checklist) { expect(c.labelEn.length).toBeGreaterThan(3); expect(c.labelFi.length).toBeGreaterThan(3); }
        expect(st.spotlight, st.stepId).not.toBeNull();
        expect(st.spotlight!.at.x).toBeGreaterThan(0); expect(st.spotlight!.at.x).toBeLessThan(N);
        expect(st.spotlight!.at.y).toBeGreaterThan(0); expect(st.spotlight!.at.y).toBeLessThan(N);
        expect(g.view().result).toBeNull();
        if (i < SEA_STEP_COUNT - 1) g.notifyTutorial('skip');
      }
      expect(ids).toEqual([...SEA_STEPS]);
      g.notifyTutorial('skip');
      expect(g.tutorialState().stepIndex).toBe(SEA_FINALE); // viimeistä ei voi ohittaa
    });

    it(`${f}: lopputaistelun voi aloittaa suoraan`, () => {
      const g = createTutorial(f, 'sea', SEA_FINALE);
      expect(g.tutorialState().stepId).toBe('final_battle');
      g.step();
      expect(g.view().log.map((l) => l.text)).toEqual([]); // ohitettujen vaiheiden tapahtumat eivät näy lokissa
      for (let t = 0; t < 200; t++) g.step();
      expect(g.view().result).toBeNull();
    });

    it(`${f}: ohittaminen ei kerro tuhotuista rakennuksista, joita pelaaja ei tuhonnut`, () => {
      const g = createTutorial(f, 'sea', seaStep('air_battle'));
      g.notifyTutorial('skip'); // sivutukikohta häviää
      g.notifyTutorial('skip'); // uusi päärakennus valaisee kultasaaren
      for (let t = 0; t < 20; t++) g.step();
      expect(g.view().log.filter((l) => l.msg?.k === 'enemyBuildingDestroyed')).toEqual([]);
    });

    it(`${f}: sotilaat pääsevät rannalta laivaan, jonka ohitus tai telakka toi satamaan`, () => {
      const g = createTutorial(f, 'sea', seaStep('enemy_landing')), ship = g.view().own.find((u) => u.kind === 'transportShip')!;
      const four = g.view().own.filter((u) => ['swordsman', 'spearman', 'archer'].includes(u.kind)).slice(0, 4).map((u) => u.id);
      g.command({ unitIds: four, kind: 'board', points: [], targetId: ship.id });
      for (let t = 0; t < 400; t++) g.step();
      expect(g.view().own.find((u) => u.id === ship.id)!.cargo).toHaveLength(4);
    });

    it(`${f}: kuningas ei kuole ennen lopputaistelua edes uppoavassa laivassa, mutta lopputaistelussa kuolee`, () => {
      const { scenario, director } = createSeaDirector(f, seaStep('ship_repair'));
      const w = scenario.world, king = w.players[0]!.king, ship = director.kit.own('transportShip')[0]!;
      const board = (): void => { king.aboard = ship.id; ship.cargo.push(king.id); king.x = ship.x; king.y = ship.y; };
      board();
      ship.hp = 0; ship.dead = true;
      expect(stepScenario(scenario)).toBe(false);
      expect(king.dead).toBe(false);
      expect(king.aboard).toBe(0);
      expect(director.kit.islandOf(king)).toBe('home');
      king.hp = 0; king.dead = true;
      expect(stepScenario(scenario)).toBe(false);
      expect(king.dead).toBe(false);
      w.players[1]!.king.hp = 0; w.players[1]!.king.dead = true;
      expect(stepScenario(scenario)).toBe(false);

      const last = createSeaDirector(f, SEA_FINALE).scenario;
      last.world.players[0]!.king.hp = 0; last.world.players[0]!.king.dead = true;
      expect(stepScenario(last)).toBe(true);
    });
  }

  it('toiselle saarelle yhteyden ulkopuolelle jäänyt joutilas viestinviejä palaa kotiin', () => {
    const { scenario, director } = createSeaDirector('noble', seaStep('enemy_landing')), k = director.kit;
    const m = k.own('messenger')[0]!;
    k.place(m, k.freeSpot('messenger', ISLANDS.drill.at));
    for (let t = 0; t < 1200; t++) { stepScenario(scenario); director.afterStep(); }
    expect(m.dead).toBe(false);
    expect(k.islandOf(m)).toBe('home');
  });

  it('luovuttaa voi missä tahansa vaiheessa', () => {
    const { scenario } = createSeaDirector('noble');
    const p = scenario.world.players[0]!;
    p.left = true; p.king.hp = 0; p.king.dead = true;
    expect(stepScenario(scenario)).toBe(true);
  });

  it('Saariston asiat avautuvat vasta omissa vaiheissaan', () => {
    const opens: [string, Parameters<typeof seaStep>[0], 'b' | 'p'][] = [
      ['shipyard', 'shipyard', 'b'], ['transportShip', 'transport', 'p'], ['fighterShip', 'convoy', 'p'], ['rocketTower', 'air_defense', 'p'],
      ['antiAirShip', 'air_defense', 'p'], ['airComplex', 'air_complex', 'b'], ['knowledgeTower', 'special_ship', 'b'], ['heavyShips', 'bombardment', 'p'], ['fighter', 'air_complex', 'p'], ['bomber', 'air_complex', 'p'],
      ['airTransport', 'island_capture', 'p'], ['battleship', 'bombardment', 'p'], ['flagship', 'bombardment', 'p'],
    ];
    for (const f of FACTIONS) for (const [kind, id, where] of opens) for (let s = 0; s < SEA_STEP_COUNT; s++) {
      const perms = seaPermissions(s, f), list: readonly string[] = where === 'b' ? perms.buildings : perms.products;
      expect(list.includes(kind), `${f} ${kind} ${s}`).toBe(s >= seaStep(id));
    }
    for (let s = 0; s < SEA_STEP_COUNT; s++) {
      expect(seaPermissions(s, 'noble').products).not.toContain('fireShip');
      expect(seaPermissions(s, 'noble').products).not.toContain('flyingWagon');
      expect(seaPermissions(s, 'brute').products).not.toContain('submarine');
    }
    const g = createTutorial('noble', 'sea'), worker = g.view().own.find((u) => u.kind === 'worker')!;
    g.command({ unitIds: [worker.id], kind: 'build', building: 'shipyard', points: [{ x: 24, y: 58 }] });
    g.step();
    expect(g.view().own.find((u) => u.id === worker.id)!.job).not.toBe('build');
  });

  it('kehitystä vaativa joukko on joko valmiiksi kehitetty tai sen kehitys on auki samassa vaiheessa', () => {
    for (const f of FACTIONS) {
      const known = createSeaDirector(f).scenario.world.players[0]!.research;
      expect([...known].sort()).toEqual(['beasts', 'forbiddenMagic']);
      for (let s = 0; s < SEA_STEP_COUNT; s++) {
        const { products } = seaPermissions(s, f);
        for (const p of products) { const need = missingResearch(known, p); if (need) expect(products, `${f} ${p} ${s}`).toContain(need); }
      }
    }
  });

  it('menetetyn laivan voi aina tehdä uudestaan: varat ja ruokatila täydentyvät', () => {
    const { scenario, director } = createSeaDirector('noble', seaStep('air_complex'));
    const p = scenario.world.players[0]!;
    p.gold = 0; p.wood = 0;
    director.kit.provide([{ kind: 'fighterShip', n: 4 }, { kind: 'bomber', n: 3 }]);
    expect(p.gold).toBeGreaterThan(500);
    expect(p.wood).toBeGreaterThan(400);
  });
});
