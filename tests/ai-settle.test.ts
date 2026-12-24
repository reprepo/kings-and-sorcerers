// Tekoälyn laajentuminen Saaristossa (docs/VAIHE6.md, Laajentuminen Saaristossa): milloin, minne ja millä laivalla uusi saari vallataan.
import { describe, expect, it } from 'vitest';
import { createEconomy, runEconomy } from '../src/ai/economy';
import type { Level } from '../src/ai/index';
import { isleAt, islesOf } from '../src/ai/isles';
import { SKILLS } from '../src/ai/levels';
import { createMind, type FoeBuilding, type Mind } from '../src/ai/mind';
import { createNaval, runNaval, type Naval } from '../src/ai/naval';
import { Dice } from '../src/ai/rng';
import { createTraining, runTraining } from '../src/ai/training';
import { createWar } from '../src/ai/war';
import { T, type CommandSpec, type GameView } from '../src/sim/types';
import { MIN, N, building, enemy, harbour, stage, unit, type Stage } from './ai-stage';

const FAR = { x: 90.5, y: 5.5 }; // vihollisen koti: rikas saari C on siitä 74 ja kotoa 80 ruudun päässä
const mind = (s: Stage, level: Level): Mind => { const m = createMind(s.game, SKILLS[level], new Dice(`valtaus/${level}`)); m.foeHomes.splice(0, m.foeHomes.length, FAR); return m; };
const navy = (m: Mind): Naval => createNaval(m, createWar(m));
const sites = (s: Stage): CommandSpec['points'] => s.orders.filter((o) => o.kind === 'board').flatMap((o) => o.then ?? []).filter((o) => o.kind === 'build' && o.building === 'main').map((o) => o.points[0]);
const isleAtSite = (m: Mind, p: { x: number; y: number }): number => isleAt(m.isles!, { x: p.x + 1.5, y: p.y + 1.5 });
const B = { x: 20.5, y: 70.5 }, C = { x: 19.5, y: 25.5 };
/** Saari B on jo vallattu: valmis päärakennus kaivoksen vieressä. */
const settled = (v: GameView): void => { v.buildings.push(building(60, 'main', 24, 73)); };

describe('minne', () => {
  it('ensimmäisen saaren jälkeen vaikea lähtee rikkaalle saarelle, vaikka se on lähes yhtä lähellä vihollista', () => {
    const s = stage((v) => { harbour(v, 12); settled(v); }), m = mind(s, 'hard'), nav = navy(m);
    runNaval(m, nav, null);
    const to = sites(s);
    expect(to.length).toBeGreaterThan(0);
    expect(isleAtSite(m, to[0])).toBe(isleAt(m.isles!, C));
  });

  it('jos perillä on jo vihollisen päärakennus, saari hylätään heti, ja sinne palataan vasta, kun se on tuhottu', () => {
    const lands = (taken: boolean): { again: boolean; waiting: boolean; freed: boolean } => {
      const s = stage((v) => { harbour(v, 11); Object.assign(v.own.find((u) => u.id === 100)!, { x: 30.5, y: 72.5 }); }), m = mind(s, 'hard'), nav = navy(m), b = isleAt(m.isles!, B);
      const at = { x: 21, y: 75 };
      if (taken) m.foeBuildings.set(700, { id: 700, kind: 'main', x: 24, y: 73, size: 3, ready: true, tick: m.tick } as unknown as FoeBuilding);
      nav.voyages.push({ kind: 'settle', phase: 'ashore', ships: [300], riders: [100], seat: new Map([[100, 300]]), plan: new Map(), fliers: [], mini: 0, pickup: [], drop: [], failed: [], isle: b, goal: at, site: { x: 24, y: 73 }, back: { x: 54.5, y: 78.5 }, at: m.tick, due: m.tick + MIN, idle: new Map(), touch: new Map(), tries: 0 });
      runNaval(m, nav, null);
      const waiting = nav.voyages.some((v) => v.kind === 'settle' && v.phase === 'ashore');
      // Viisi minuuttia myöhemmin muita saaria ei ole tarjolla: ensin päärakennus on yhä pystyssä, sitten se on tuhottu.
      const leaves = (): boolean => {
        m.tick = s.view.tick += 5 * MIN; s.orders.length = 0; nav.voyages.length = 0; nav.nextSettle = 0;
        for (const c of m.isles!.id) if (c !== b) nav.failed.set(c, 2);
        runNaval(m, nav, null);
        return sites(s).some((p) => isleAtSite(m, p) === b);
      };
      Object.assign(s.view.own.find((u) => u.id === 100)!, { x: 70, y: 75 });
      const again = leaves();
      m.foeBuildings.clear(); nav.claimed.clear();
      return { again, waiting, freed: leaves() };
    };
    expect(lands(true)).toEqual({ again: false, waiting: false, freed: true });
    expect(lands(false).waiting).toBe(true);
  });
});

describe('saarten numerot', () => {
  // Tiedustelija löytää pienen saaren pohjoisesta: se saa numeron 1, ja muiden saarten numerot siirtyvät.
  const discover = (m: Mind): void => {
    for (let y = 2; y < 8; y++) for (let x = 45; x < 52; x++) m.land[y * m.mapSize + x] = T.GRASS;
    m.isles = islesOf(m.land, m.mapSize, m.isles!.landVersion, m.tick, m.isles);
  };
  it('uuden saaren löytyminen ei unohda, minne äsken lähdettiin', () => {
    for (const found of [false, true]) {
      const s = stage((v) => harbour(v, 11)), m = mind(s, 'normal'), nav = navy(m);
      runNaval(m, nav, null);
      const first = sites(s)[0], before = isleAtSite(m, first);
      nav.voyages.length = 0; s.orders.length = 0; m.held.clear();
      if (found) discover(m);
      expect(isleAtSite(m, first) !== before).toBe(found);
      m.tick = s.view.tick += MIN; nav.nextSettle = 0;
      runNaval(m, nav, null);
      expect(sites(s).some((p) => isleAtSite(m, p) === isleAtSite(m, first)), `uusi saari ${found}`).toBe(false);
    }
  });

  it('epäonnistunut valtaus kirjataan oikealle saarelle ja uusi rakennuspaikka haetaan sieltä', () => {
    const s = stage((v) => { harbour(v, 11); Object.assign(v.own.find((u) => u.id === 100)!, { x: 30.5, y: 72.5 }); }), m = mind(s, 'normal'), nav = navy(m), b = isleAt(m.isles!, B);
    nav.failed.set(b, 1); nav.spots.set(b, { x: 21, y: 75 });
    nav.voyages.push({ kind: 'settle', phase: 'ashore', ships: [300], riders: [100], seat: new Map([[100, 300]]), plan: new Map(), fliers: [], mini: 0, pickup: [], drop: [], failed: [], isle: b, goal: { x: 21, y: 75 }, site: { x: 24, y: 73 }, back: { x: 54.5, y: 78.5 }, at: m.tick - 2 * MIN, due: m.tick, idle: new Map(), touch: new Map(), tries: 0 });
    discover(m);
    const now = isleAt(m.isles!, B);
    expect(now).not.toBe(b);
    runNaval(m, nav, null);
    expect([...nav.failed]).toEqual([[now, 1]]);
    const again = s.orders.filter((o) => o.kind === 'build' && o.building === 'main').map((o) => isleAtSite(m, o.points[0]));
    expect(again).toEqual([now]);
  });
});

describe('milloin', () => {
  const sailsWith = (level: Level, foe: { x: number; y: number }): boolean => {
    const s = stage((v) => { harbour(v, 14); settled(v); v.enemies = [enemy(900, 'swordsman', foe.x, foe.y)]; }), m = mind(s, level), nav = navy(m);
    m.alarm = m.tick; // findThreat asettaa tämän, kun vihollinen on minkä tahansa oman rakennuksen lähellä
    runNaval(m, nav, null);
    return sites(s).length > 0;
  };
  it('sivusaaren kahakka ei pysäytä valtauksia, mutta kotisaaren uhka pysäyttää', () => {
    for (const level of ['normal', 'hard'] as Level[]) {
      expect(sailsWith(level, { x: 27, y: 76 }), `${level}, sivusaari`).toBe(true);
      expect(sailsWith(level, { x: 74, y: 80 }), `${level}, koti`).toBe(false);
    }
  });

  it('fortress aloitetaan Saaristossa ennen 4,5 minuuttia pienellä armeijalla, Mantereella ei', () => {
    const upgrades = (map: 'archipelago' | 'classic', minutes: number): boolean => {
      const s = stage((v) => { harbour(v, minutes, { yard: false, ship: false }); v.buildings = [building(50, 'main', 77, 78), building(51, 'barracks', 82, 78)]; }, map), m = mind(s, 'hard');
      runTraining(m, createTraining(m));
      return s.trained.some((t) => t.kind === 'fortress');
    };
    expect(upgrades('archipelago', 3.5)).toBe(true);
    expect(upgrades('archipelago', 2.5)).toBe(false);
    expect(upgrades('classic', 3.5)).toBe(false);
  });
});

describe('laivat', () => {
  it('ensimmäinen kuljetus tilataan, vaikka varat on varattu muille rakennuksille', () => {
    const s = stage((v) => { harbour(v, 7, { ship: false }); v.resources = { ...v.resources, gold: 300, wood: 300 }; }), m = mind(s, 'hard');
    runNaval(m, navy(m), null);
    m.reserve = { gold: 280, wood: 280 };
    runTraining(m, createTraining(m));
    expect(s.trained).toContainEqual({ id: 52, kind: 'transportShip' });
  });

  it('ennen ensimmäistä saarta tallia, viisaiden tornia ja lisäparakkia ei aloiteta, ja sen jälkeen aloitetaan', () => {
    const LATER = new Set(['barracks', 'stable', 'knowledgeTower', 'manaFountain', 'workshop', 'airComplex']);
    const starts = (more: (v: GameView) => void): string[] => {
      const s = stage((v) => { harbour(v, 8.5, { soldiers: 20, workers: 16 }); v.buildings.push(building(53, 'blacksmith', 70, 86), building(54, 'lumberMill', 80, 86)); more(v); }), m = mind(s, 'hard'), e = createEconomy();
      runNaval(m, navy(m), null);
      for (let i = 0; i < 6; i++) { s.view.tick += 40; m.tick = s.view.tick; runEconomy(m, e); }
      return s.orders.filter((o) => o.kind === 'build' && LATER.has(o.building!)).map((o) => o.building!);
    };
    expect(starts(() => {})).toEqual([]);
    expect(starts(settled).length).toBeGreaterThan(0);
  });

  it('valtaus, joka odottaa laivaa, nostaa laivatavoitetta yhdellä', () => {
    const s = stage((v) => { harbour(v, 7, { ship: false }); }), m = mind(s, 'hard'), nav = navy(m);
    runNaval(m, nav, null);
    expect(nav.settler).toBe(true);
    const poor = stage((v) => { harbour(v, 7, { ship: false }); v.resources = { ...v.resources, gold: 50 }; }), mp = mind(poor, 'hard'), np = navy(mp);
    runNaval(mp, np, null);
    expect(np.settler).toBe(false);
    runNaval(m, nav, null);
    expect(nav.shipGoal).toBe(np.shipGoal + 1);
  });

  it('vaikealla on ensimmäisen saaren jälkeen kaksi valtausmatkaa yhtä aikaa, tavallisella yksi', () => {
    const trips = (level: Level): number => {
      const s = stage((v) => { harbour(v, 20, { workers: 24 }); settled(v); v.own.push(unit(v, 301, 'transportShip', { x: 54.5, y: 74.5, hp: 400, maxHp: 400, cargo: [] })); }), m = mind(s, level), nav = navy(m);
      nav.voyages.push({ kind: 'settle', phase: 'sail', isle: 99, ships: [], riders: [100], seat: new Map(), fliers: [], at: m.tick, due: m.tick + 9999, drop: [], pickup: [], goal: B, touch: new Map(), idle: new Map(), failed: [], plan: new Map(), tries: 0, back: B, mini: 0 } as unknown as Naval['voyages'][number]);
      const before = nav.stats.settles;
      nav.voyages[0].ships = [300]; nav.voyages[0].riders = [100]; nav.voyages[0].seat.set(100, 300);
      runNaval(m, nav, null);
      return nav.stats.settles - before;
    };
    expect(trips('hard')).toBe(1);
    expect(trips('normal')).toBe(0);
  });
});

describe('kehitykset ja laajentuminen', () => {
  /** Ostaako vaikea nuolien kehityksen. Seppää ei ole. Varoista noin 300 kultaa menee ensin minikomentajaan ja viestinviejiin. */
  const arrows = (map: 'archipelago' | 'classic', minutes: number, funds: number, more: (v: GameView) => void = () => {}): boolean => {
    const s = stage((v) => {
      harbour(v, minutes, { soldiers: 20, workers: 16, yard: map === 'archipelago', ship: map === 'archipelago' });
      v.buildings[0].kind = 'castle';
      v.buildings.push(building(54, 'lumberMill', 80, 86));
      for (const u of v.own) if (u.kind === 'swordsman') u.kind = 'archer';
      if (map === 'archipelago') for (const id of [301, 302, 303]) v.own.push(unit(v, id, 'transportShip', { x: 54.5, y: 78.5 - (id - 300) * 2, hp: 400, maxHp: 400, cargo: [] }));
      v.resources = { ...v.resources, gold: funds, wood: funds }; more(v);
    }, map), m = mind(s, 'hard');
    if (map === 'archipelago') runNaval(m, navy(m), null);
    m.reserve = { ...m.pledge };
    runTraining(m, createTraining(m));
    return s.trained.some((t) => t.kind === 'arrows');
  };
  it('Saaristossa kehitys ostetaan vain, kun varoja jää uuden saaren päärakennukseen ja laivaan', () => {
    expect(arrows('archipelago', 8.3, 700)).toBe(false);
    expect(arrows('archipelago', 8.3, 3000)).toBe(true);
    // Ensimmäinen saari on vallattu, eikä toisen aika ole vielä: laivaston tavallinen vara riittää.
    expect(arrows('archipelago', 8.3, 700, settled)).toBe(true);
  });
  it('puuttuva kuljetuslaiva menee kehityksen edelle', () => {
    expect(arrows('archipelago', 8.3, 3000, (v) => { v.own = v.own.filter((u) => u.kind !== 'transportShip'); })).toBe(false);
  });
  it('Mantereella varoja jätetään päärakennukseen vasta, kun laajennus on ajankohtainen', () => {
    const mine = (v: GameView): void => { for (const [x, y] of [[58, 78], [59, 78], [58, 79], [59, 79]]) v.chart.terrain[y * N + x] = T.MINE; };
    expect(arrows('classic', 3.5, 450, mine)).toBe(true);
    expect(arrows('classic', 8.3, 450, mine)).toBe(false);
    expect(arrows('classic', 8.3, 3000, mine)).toBe(true);
    expect(arrows('classic', 8.3, 450), 'vapaata kaivosta ei tiedetä').toBe(true);
  });
});
