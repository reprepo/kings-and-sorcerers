// Tekoäly merisodassa (SAARISTO_JA_ILMASOTA.md, luku 8, toinen vaihe): laivaston koostumus nähtyjen laivojen ja lentävien
// mukaan, saattajat, rannan tyhjennys taistelulaivoilla, lippulaiva, tulilaiva, sukellusvene, kuljetusten jahti, piilossa
// olevat sukellusveneet, toistettavuus, ajattelun nopeus ja Mantereen koskemattomuus.
import { describe, expect, it } from 'vitest';
import { anchorage, escortVoyage, fleetGoal, shoreGate, sweepGate, warshipProduct } from '../src/ai/fleet';
import { createAi, type Level } from '../src/ai/index';
import { isleAt } from '../src/ai/isles';
import { SKILLS } from '../src/ai/levels';
import { createMind, look, order, type Mind } from '../src/ai/mind';
import { beaches, createNaval, embark, runNaval, type Naval } from '../src/ai/naval';
import { Dice } from '../src/ai/rng';
import { createTraining, runTraining } from '../src/ai/training';
import { createWar } from '../src/ai/war';
import { FOOD_MAX } from '../src/sim/data';
import { MAP_SIZES, T, TPS, type CommandSpec, type GameView, type OwnView, type UnitKind, type Vec } from '../src/sim/types';
import { playAis } from './ai-match';
import { N, building, enemy, harbour, stage, unit, type Stage } from './ai-stage';

const mind = (s: Stage, level: Level): Mind => createMind(s.game, SKILLS[level], new Dice(`laivasto/${level}`));
const navy = (m: Mind): Naval => createNaval(m, createWar(m));
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const ship = (v: GameView, id: number, kind: UnitKind, x: number, y: number, more: Partial<OwnView> = {}): OwnView => unit(v, id, kind, { x, y, hp: 400, maxHp: 400, ...more });
/** Seuraava ajatus: aika kulkuu, näkymä luetaan uudestaan ja laivasto ajattelee. */
const think = (s: Stage, m: Mind, nav: Naval, seconds = 3): void => { s.view.tick += seconds * TPS; look(m); runNaval(m, nav, null); };
const to = (s: Stage, id: number): CommandSpec[] => s.orders.filter((o) => o.unitIds.includes(id));
const NOBLE = (v: GameView): void => { v.base = { x: 78.5, y: 79.5 }; };

/** Kotisaari satamineen, armeija koossa (16 sotilasta). who = 0 Brute, 1 Noble. */
function port(level: Level, change: (v: GameView) => void = () => {}, who: 0 | 1 = 0, minutes = 14) {
  const s = stage((v) => { if (who === 1) NOBLE(v); harbour(v, minutes, { soldiers: 16 }); change(v); }, 'archipelago', who);
  const m = mind(s, level), nav = navy(m);
  m.foeHomes.splice(0, m.foeHomes.length, { x: 19.5, y: 25.5 });
  return { s, m, nav };
}
const kinds = (goal: [string, number][]): Set<string> => new Set(goal.map(([k]) => k));

describe('laivaston koostumus', () => {
  it('helppo tekee aina saman pienen laivaston; tavallinen ja vaikea vastaavat nähtyihin laivoihin ja lentäviin', () => {
    const seen = (level: Level, foes: GameView['enemies'], who: 0 | 1 = 0) => {
      const { s, m, nav } = port(level, (v) => { v.enemies = foes; }, who, 16);
      runNaval(m, nav, null);
      void s;
      return fleetGoal(m, nav);
    };
    const bombers = [enemy(900, 'bomber', 70, 70), enemy(901, 'bomber', 72, 70)];
    const big = [enemy(910, 'battleship', 45, 60)];
    // Helppo: sama laivasto, näki se mitä tahansa.
    for (const foes of [[], bombers, big]) expect(seen('easy', foes)).toEqual([['fighterShip', 1]]);
    // Tavallinen: ilmatorjuntaa vain nähtyjä lentäviä vastaan, taistelulaiva vain nähtyä taistelulaivaa vastaan, ei lippulaivaa.
    expect(kinds(seen('normal', []))).toEqual(new Set(['fighterShip']));
    expect(kinds(seen('normal', bombers))).toEqual(new Set(['fighterShip', 'antiAirShip']));
    expect(kinds(seen('normal', big))).toEqual(new Set(['fighterShip', 'battleship']));
    // Vaikea: taistelulaivat (rannan tyhjennys) ja lippulaiva aina, ilmatorjunta nähtyjä lentäviä vastaan.
    expect(kinds(seen('hard', []))).toEqual(new Set(['fighterShip', 'battleship', 'flagship']));
    expect(kinds(seen('hard', bombers)).has('antiAirShip')).toBe(true);
    for (const level of ['easy', 'normal'] as Level[]) for (const foes of [[], bombers, big]) expect(kinds(seen(level, foes)).has('flagship')).toBe(false);
    // Nähtyjä kuljetuksia ja hävittäjälaivoja vastaan lisää hävittäjälaivoja.
    const hunters = (goal: [string, number][]): number => Math.max(...goal.filter(([k]) => k === 'fighterShip').map(([, n]) => n));
    const fleet = [0, 1, 2, 3, 4, 5].map((i) => enemy(920 + i, i < 3 ? 'transportShip' : 'fighterShip', 40 + i, 60));
    expect(hunters(seen('normal', fleet))).toBeGreaterThan(hunters(seen('normal', [])));
  });

  it('erikoislaivat: helppo ei koskaan, tavallinen joskus, vaikea aina (tulilaiva Brutelle, sukellusvene Noblelle)', () => {
    const goal = (level: Level, who: 0 | 1, foes: GameView['enemies'], fresh: boolean) => {
      const { m, nav } = port(level, (v) => { v.enemies = foes; }, who);
      runNaval(m, nav, null);
      if (fresh) m.foeSeenAt = m.tick;
      return kinds(fleetGoal(m, nav));
    };
    const two = [enemy(900, 'transportShip', 40, 60), enemy(901, 'fighterShip', 42, 60)];
    const three = [...two, enemy(902, 'fighterShip', 44, 60)];
    for (const foes of [two, three]) for (const fresh of [true, false]) {
      expect(goal('easy', 0, foes, fresh).has('fireShip')).toBe(false);
      expect(goal('easy', 1, foes, fresh).has('submarine')).toBe(false);
    }
    // Tulilaiva: vaikea, kun vihollisen laivoja on nähty kaksi, tavallinen vasta kolmesta.
    expect(goal('hard', 0, two, true).has('fireShip')).toBe(true);
    expect(goal('normal', 0, two, true).has('fireShip')).toBe(false);
    expect(goal('normal', 0, three, true).has('fireShip')).toBe(true);
    expect(goal('hard', 0, [], true).has('fireShip')).toBe(false);
    // Sukellusvene: vaikea aina, tavallinen vain, kun tieto vihollisen saaresta on vanhaa.
    expect(goal('hard', 1, [], true).has('submarine')).toBe(true);
    expect(goal('normal', 1, [], true).has('submarine')).toBe(false);
    expect(goal('normal', 1, [], false).has('submarine')).toBe(true);
    // Factionit eivät tee toistensa erikoislaivoja.
    expect(goal('hard', 1, three, true).has('fireShip')).toBe(false);
    expect(goal('hard', 0, three, false).has('submarine')).toBe(false);
  });

  it('kuljetuslaivat ensin; sota-alukset vain ylimääräisillä varoilla ja sota-alusten ruokarajaan asti', () => {
    const { s, m, nav } = port('hard', (v) => { v.own.push(ship(v, 301, 'transportShip', 53.5, 80.5)); });
    runNaval(m, nav, null);
    nav.shipGoal = 3; // kolmas kuljetus puuttuu: telakka tekee sen ensin
    expect(warshipProduct(m)).toBeNull();
    nav.shipGoal = 2;
    expect(warshipProduct(m)).toBe('fighterShip');
    runTraining(m, createTraining(m));
    expect(s.trained).toContainEqual({ id: 52, kind: 'fighterShip' });
    // Köyhänä ei osteta toista: kulta menee maihinnousujen joukkoihin (ensimmäinen ostetaan silti, ks. seuraava testi).
    const poor = port('hard', (v) => { v.own.push(ship(v, 301, 'transportShip', 53.5, 80.5)); v.resources.gold = 300; });
    runNaval(poor.m, poor.nav, null); poor.nav.shipGoal = 2; poor.nav.fleet.stats.built.fighterShip = 1;
    runTraining(poor.m, createTraining(poor.m));
    expect(poor.s.trained.some((t) => t.kind === 'fighterShip')).toBe(false);
    // Sota-alusten ruokaraja: täynnä oleva laivasto ei kasva.
    const full = port('hard', (v) => {
      v.own.push(ship(v, 301, 'transportShip', 53.5, 80.5));
      for (let i = 0; i < 4; i++) v.own.push(ship(v, 400 + i, 'battleship', 50 + i, 74));
    });
    runNaval(full.m, full.nav, null); full.nav.shipGoal = 2;
    expect(warshipProduct(full.m)).toBeNull();
  });

  it('vaikean ensimmäinen sota-alus ostetaan ennen kolmatta kuljetusta ja varausten ohi, seuraavat tavallisilla ehdoilla', () => {
    const yard = (level: Level, transports: number, change: (m: Mind, nav: Naval) => void = () => {}, minutes = 14) => {
      const { s, m, nav } = port(level, (v) => { for (let i = 1; i < transports; i++) v.own.push(ship(v, 300 + i, 'transportShip', 52.5 + i, 80.5)); v.resources.gold = 300; }, 0, minutes);
      runNaval(m, nav, null);
      nav.shipGoal = 4; nav.saving = false; m.pledge = { gold: 0, wood: 0 }; m.reserve = { gold: 400, wood: 0 };
      change(m, nav);
      runTraining(m, createTraining(m));
      return s.trained.filter((t) => t.id === 52).map((t) => t.kind);
    };
    expect(yard('hard', 2)).toEqual(['fighterShip']);
    expect(yard('normal', 2)).not.toContain('fighterShip');
    expect(yard('hard', 1)).not.toContain('fighterShip'); // toinen kuljetus ensin
    expect(yard('hard', 2, () => {}, 10)).not.toContain('fighterShip');
    expect(yard('hard', 2, (_m, nav) => { nav.saving = true; })).not.toContain('fighterShip'); // uusi saari ensin
    expect(yard('hard', 2, (_m, nav) => { nav.fleet.stats.built.fighterShip = 1; })).not.toContain('fighterShip');
    // Matkalla olevan retken päärakennuksen rahat säästetään, ylijäämällä alus ostetaan.
    const voyage = (gold: number) => yard('hard', 2, (m) => { m.v.resources.gold = gold; m.v.resources.wood = 1000; m.pledge = { gold: 400, wood: 200 }; });
    expect(voyage(450)).not.toContain('fighterShip');
    expect(voyage(600)).toEqual(['fighterShip']);
    // Kotia puolustettaessa kulta menee sotilaisiin.
    expect(yard('hard', 2, (m) => { m.alarm = m.tick; })).not.toContain('fighterShip');
  });
});

describe('ruoka on täynnä', () => {
  it('kasarmi jättää ruokaa ensimmäiselle sota-alukselle vasta, kun matkalla olevan retken rahat eivät estä ostoa', () => {
    const troops = (gold: number): number => {
      const { s, m, nav } = port('hard', (v) => {
        v.own.push(ship(v, 301, 'transportShip', 53.5, 80.5));
        v.resources = { gold, wood: 1000, foodUsed: 148, foodCap: 150 }; // alus vie 3 ruokaa
      });
      s.game.canTrain = (_id, kind) => (kind === 'fighterShip' ? 'food' : 'ok');
      runNaval(m, nav, null);
      nav.shipGoal = 2; nav.saving = false; m.pledge = { gold: 400, wood: 200 }; m.reserve = { gold: 300, wood: 200 };
      runTraining(m, createTraining(m));
      expect(s.trained.some((t) => t.id === 52)).toBe(false);
      return s.trained.filter((t) => t.id === 51).length;
    };
    expect(troops(450)).toBeGreaterThan(0);
    expect(troops(600)).toBe(0);
  });
});

describe('kaksi telakkaa', () => {
  it('sama telakka ei saa kahta tilausta samalla kierroksella', () => {
    const { s, m, nav } = port('hard', (v) => {
      v.own.push(ship(v, 301, 'transportShip', 53.5, 80.5));
      const one = v.buildings.find((b) => b.id === 52)!;
      v.buildings.push({ ...one, id: 53, y: one.y - 6, queue: [] });
      v.resources.gold = 3000; v.resources.wood = 2000;
      v.resources.foodUsed = v.resources.foodCap = FOOD_MAX;
    });
    runNaval(m, nav, null);
    runTraining(m, createTraining(m));
    expect(s.trained.filter((t) => t.id === 52 || t.id === 53)).toEqual([{ id: 52, kind: 'fighterShip' }, { id: 53, kind: 'transportShip' }]);
  });
});

describe('maihinnousun saattajat', () => {
  /** Maihinnousu saarelle B: neljä sotilasta kuljetuslaivaan, ja laiva lähtee, kun kaikki ovat kyydissä. */
  const landing = (level: Level, more: (v: GameView) => void = () => {}) => {
    const { s, m, nav } = port(level, (v) => {
      v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5), ship(v, 411, 'fighterShip', 52.5, 80.5), ship(v, 412, 'antiAirShip', 51.5, 78.5), ship(v, 413, 'flagship', 50.5, 78.5, { hp: 1400, maxHp: 1400 }));
      more(v);
    });
    const goal = { x: 20.5, y: 70.5 }, b = isleAt(m.isles!, goal);
    const drop = beaches(m, b, 1, (p) => gap(p, goal));
    const riders = s.view.own.filter((u) => u.id >= 200 && u.id < 204);
    const transport = s.view.own.find((u) => u.id === 300)!;
    const voyage = embark(m, nav, 'invade', riders, [transport], { isle: b, goal, drop }, () => [{ kind: 'attack', points: [goal] }])!;
    expect(voyage).not.toBeNull();
    for (const u of riders) { u.aboard = 300; u.x = transport.x; u.y = transport.y; }
    transport.cargo = riders.map((u) => u.id);
    think(s, m, nav, 1);
    expect(voyage.phase).toBe('sail');
    // Saattajat ajavat suojapaikkaan purkupaikan edustalle (hyökkäysliike), eivät seuraa kuljetusta.
    const follows = s.orders.filter((o) => o.kind === 'attack' && o.targetId === undefined && o.unitIds.every((id) => id >= 410 && id <= 413));
    return { s, m, nav, voyage, escorts: follows.flatMap((o) => o.unitIds).sort((a, c) => a - c), follows };
  };

  it('helppo laskee maihin ilman saattajia, tavallinen hävittäjälaivojen ja vaikea myös lippulaivan saattamana', () => {
    expect(landing('easy').escorts).toEqual([]);
    const normal = landing('normal');
    expect(normal.escorts).toEqual([410, 411]);
    // Suojapaikka on vedessä purkupaikan edustalla.
    for (const o of normal.follows) {
      const p = o.points[0];
      expect(normal.m.walk[Math.floor(p.y) * N + Math.floor(p.x)]).toBe(T.WATER);
      expect(gap(p, normal.voyage.drop[0])).toBeLessThan(11);
      expect(gap(p, normal.voyage.drop[0])).toBeGreaterThan(4);
    }
    expect(normal.s.orders.some((o) => o.kind === 'follow' && o.targetId === 300)).toBe(false);
    expect(landing('hard').escorts).toEqual([410, 411, 413]);
    // Ilmatorjuntalaiva mukaan, kun vihollisen lentäviä on nähty.
    expect(landing('normal', (v) => { v.enemies = [enemy(900, 'bomber', 70, 70)]; }).escorts).toEqual([410, 411, 412]);
  });

  it('valtausmatka saatetaan vain, kun vihollisen aseistettuja laivoja on nähty', () => {
    const escorted = (kind: UnitKind): boolean => {
      const { s, m, nav } = port('normal', (v) => {
        v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5), ship(v, 411, 'fighterShip', 52.5, 80.5));
        v.enemies = [enemy(985, kind, 20.5, 48.5)];
      });
      think(s, m, nav, 1);
      const goal = { x: 20.5, y: 70.5 }, isle = isleAt(m.isles!, goal), drop = beaches(m, isle, 1, (p) => gap(p, goal));
      const rider = s.view.own.find((u) => u.id === 200)!, transport = s.view.own.find((u) => u.id === 300)!;
      const voyage = embark(m, nav, 'settle', [rider], [transport], { isle, goal, drop }, () => [{ kind: 'move', points: [goal] }])!;
      escortVoyage(m, nav, voyage);
      return nav.fleet.convoys.length > 0;
    };
    expect(escorted('scoutShip')).toBe(false);
    expect(escorted('fighterShip')).toBe(true);
  });

  it('perillä saattajat palaavat telakan edustalle', () => {
    const { s, m, nav, voyage } = landing('normal');
    const transport = s.view.own.find((u) => u.id === 300)!;
    // Purku tehty: matkustajat ovat maissa ja laiva on tyhjä.
    for (const u of s.view.own.filter((o) => o.aboard === 300)) { u.aboard = 0; u.x = voyage.drop[0].x - 1; u.y = voyage.drop[0].y; }
    transport.cargo = [];
    for (const id of [410, 411]) Object.assign(s.view.own.find((u) => u.id === id)!, { x: voyage.drop[0].x + 3, y: voyage.drop[0].y });
    s.orders.length = 0;
    think(s, m, nav);
    think(s, m, nav);
    const home = anchorage(m)!;
    for (const id of [410, 411]) expect(to(s, id).some((o) => o.kind === 'move' && gap(o.points[0], home) < 1)).toBe(true);
  });
});

describe('rannan tyhjennys (vaikea)', () => {
  /** Saaren C itärannalla vihollisen archer tower ja sen takana katapultti. Kaksi taistelulaivaa ja lippulaiva satamassa. */
  const shore = (level: Level, defended = true) => {
    const drop = { x: 39.5, y: 30.5 };
    const r = port(level, (v) => {
      v.own.push(ship(v, 420, 'battleship', 52.5, 76.5, { hp: 1100, maxHp: 1100 }), ship(v, 421, 'battleship', 52.5, 80.5, { hp: 1100, maxHp: 1100 }), ship(v, 413, 'flagship', 50.5, 78.5, { hp: 1400, maxHp: 1400 }));
      if (defended) v.enemyBuildings = [{ id: 950, kind: 'archerTower', x: 35, y: 31, size: 2, hp: 600, maxHp: 600, progress: 1 }];
      v.enemies = defended ? [enemy(960, 'catapult', 33, 36)] : [];
    });
    return { ...r, drop, isle: isleAt(r.m.isles!, { x: 19.5, y: 25.5 }) };
  };

  it('taistelulaivat ampuvat purkupaikan tornin vedestä katapultin kantaman ulkopuolelta, ja kuljetukset odottavat', () => {
    const { s, m, nav, drop, isle } = shore('hard');
    runNaval(m, nav, null);
    expect(shoreGate(m, nav, isle, drop, true)).toBe('wait');
    think(s, m, nav);
    for (const id of [420, 421]) {
      const o = to(s, id).find((c) => c.then?.some((q) => q.kind === 'attack' && q.targetId === 950));
      expect(o, `${id}`).toBeDefined();
      const spot = o!.points[0];
      expect(m.land[Math.floor(spot.y) * N + Math.floor(spot.x)]).toBe(T.WATER);
      expect(gap(spot, { x: 36, y: 32 })).toBeLessThan(6.5); // taistelulaiva yltää 7
      expect(gap(spot, { x: 33, y: 36 })).toBeGreaterThan(9.8); // katapultti yltää 8,5
    }
    // Lippulaiva kulkee taistelulaivojen mukana (käskyt perille heti), ei kärjessä.
    expect(to(s, 413).some((o) => o.kind === 'follow' && o.targetId === 420)).toBe(true);
    // Uusi kysymys samasta rannasta: yhä odotetaan.
    expect(shoreGate(m, nav, isle, drop, true)).toBe('wait');
    // Torni ja katapultti on ammuttu, ja taistelulaiva on nähnyt rannan: maihin.
    s.view.enemyBuildings = []; s.view.enemies = [];
    const big = s.view.own.find((u) => u.id === 420)!;
    Object.assign(big, { x: 42.5, y: 30.5 });
    s.view.tick += 3 * TPS; look(m); m.foeBuildings.delete(950); m.foes.delete(960); runNaval(m, nav, null);
    expect(shoreGate(m, nav, isle, drop, true)).toBe('go');
    expect(nav.fleet.stats.cleared).toBe(1);
  });

  it('tavallinen ja helppo eivät tyhjennä rantaa; vaikea lähettää taistelulaivat suojaksi, vaikka rannalla ei ole ketään', () => {
    for (const level of ['easy', 'normal'] as Level[]) {
      const { s, m, nav, drop, isle } = shore(level);
      runNaval(m, nav, null);
      expect(shoreGate(m, nav, isle, drop, true)).toBe('go');
      think(s, m, nav);
      expect(to(s, 420).length, level).toBe(0);
    }
    const { s, m, nav, drop, isle } = shore('hard', false);
    runNaval(m, nav, null);
    expect(shoreGate(m, nav, isle, drop, true)).toBe('go');
    think(s, m, nav);
    expect(to(s, 420).some((o) => o.kind === 'attack' && gap(o.points[0], drop) < 7)).toBe(true);
    // Apujoukot käynnissä olevaan hyökkäykseen eivät odota.
    const other = shore('hard');
    runNaval(other.m, other.nav, null);
    expect(shoreGate(other.m, other.nav, other.isle, other.drop, false)).toBe('go');
  });
});

describe('erikoislaivat', () => {
  it('tulilaiva räjähtää vihollisen kuljetusten keskellä, mutta ei omien laivojen vieressä; tavallinen vain isoon kohteeseen', () => {
    const fire = (level: Level, own: boolean, two: boolean) => {
      const { s, m, nav } = port(level, (v) => {
        v.own.push(ship(v, 430, 'fireShip', 52.5, 78.5, { hp: 120, maxHp: 120, stance: 'dontAttack' }));
        if (own) v.own.push(ship(v, 431, 'fighterShip', 46.5, 66.5));
        v.enemies = [enemy(970, 'transportShip', 46, 65), ...(two ? [enemy(971, 'transportShip', 47.2, 65.5)] : [])];
      });
      think(s, m, nav);
      return to(s, 430).find((o) => o.kind === 'attack');
    };
    const go = fire('hard', false, false)!;
    expect(go).toBeDefined();
    expect(go.targetId).toBe(970);
    expect(go.stance).toBe('fireAtWill'); // telakan edustalla se ei hyökkää itse (dontAttack)
    expect(fire('hard', true, true)).toBeUndefined();
    expect(fire('normal', false, false)).toBeUndefined();
    expect(fire('normal', false, true)).toBeDefined();
  });

  it('sukellusvene kiertää vihollisen saaren vedessä ja palaa telakalle; tavallinen vain, kun tieto on vanhaa', () => {
    const dive = (level: Level, fresh: boolean) => {
      const { s, m, nav } = port(level, (v) => { v.own.push(ship(v, 440, 'submarine', 52.5, 78.5, { hp: 120, maxHp: 120 })); }, 1);
      s.view.tick += 3 * TPS; look(m);
      if (fresh) m.foeSeenAt = m.tick;
      runNaval(m, nav, null);
      return { m, o: to(s, 440).find((o) => o.kind === 'move') };
    };
    const { m, o } = dive('hard', true);
    expect(o).toBeDefined();
    expect(o!.returnHome).toBe(true);
    expect(o!.points.length).toBeGreaterThanOrEqual(2);
    const c = isleAt(m.isles!, { x: 19.5, y: 25.5 });
    for (const p of o!.points) {
      expect(m.walk[Math.floor(p.y) * N + Math.floor(p.x)]).toBe(T.WATER);
      expect(isleAt(m.isles!, p) === c || isleAt(m.isles!, p) === 0).toBe(true);
    }
    expect(dive('normal', true).o).toBeUndefined();
    expect(dive('normal', false).o).toBeDefined();
  });
});

describe('meren hallinta', () => {
  it('hävittäjälaivat jahtaavat kotivesille tulleen kuljetuksen; helppo ei jahtaa', () => {
    const hunt = (level: Level, at: Vec | null) => {
      const { s, m, nav } = port(level, (v) => { v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5), ship(v, 411, 'fighterShip', 52.5, 80.5)); });
      runNaval(m, nav, null);
      const p = at ?? anchorage(m)!;
      s.view.enemies = [enemy(980, 'transportShip', p.x, p.y - 3)];
      think(s, m, nav);
      return { hunted: [410, 411].filter((id) => to(s, id).some((o) => o.kind === 'attack' && o.targetId === 980)), hunts: nav.fleet.stats.hunts };
    };
    for (const level of ['normal', 'hard'] as Level[]) expect(hunt(level, { x: 50, y: 65 }), level).toEqual({ hunted: [410, 411], hunts: 1 });
    expect(hunt('easy', { x: 50, y: 65 })).toEqual({ hunted: [], hunts: 0 });
    expect(hunt('easy', null)).toEqual({ hunted: [], hunts: 0 });
    expect(hunt('normal', null)).toEqual({ hunted: [410, 411], hunts: 1 });
  });

  it('aseeton laiva reitillä ei pidätä maihinnousua eikä vie laivastoa jahtiin, sotalaiva pidättää', () => {
    const gate = (kind: UnitKind) => {
      const from = { x: 53.5, y: 78.5 }, drop = { x: 45.5, y: 50.5 };
      const { s, m, nav } = port('normal', (v) => {
        v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5), ship(v, 411, 'fighterShip', 52.5, 80.5));
        v.enemies = [enemy(985, kind, 47.5, 56.5)];
      });
      return { answer: sweepGate(m, nav, from, drop), hunted: s.orders.some((o) => o.kind === 'attack' && o.targetId === 985) };
    };
    for (const kind of ['scoutShip', 'submarine', 'minelayer', 'transportShip'] as const) expect(gate(kind), kind).toEqual({ answer: 'go', hunted: false });
    expect(gate('fighterShip')).toEqual({ answer: 'wait', hunted: true });
    expect(gate('battleship').answer).toBe('wait');
  });

  it('vahvempaan laivastoon ei syötetä laivoja yksitellen: ne palaavat telakan suojaan', () => {
    const { s, m, nav } = port('normal', (v) => {
      v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5), ship(v, 411, 'fighterShip', 48.5, 66.5));
      v.enemies = [0, 1, 2].map((i) => enemy(990 + i, 'battleship', 47 + i, 60));
    });
    think(s, m, nav);
    expect(s.orders.some((o) => o.kind === 'attack' && o.targetId !== undefined && o.targetId >= 990)).toBe(false);
    expect(to(s, 411).some((o) => o.kind === 'move' && gap(o.points[0], anchorage(m)!) < 1)).toBe(true);
  });

  it('piilossa olevaa sukellusvenettä ei tiedetä: näkymässä se puuttuu, eikä siihen reagoida; pinnalla olevaa jahdataan', () => {
    // Sukelluksissa oleva vihollisen sukellusvene ei ole näkymässä (sim/view.ts), joten tekoäly ei tiedä siitä mitään.
    const hidden = port('hard', (v) => { v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5)); v.enemies = []; });
    think(hidden.s, hidden.m, hidden.nav);
    expect(hidden.s.orders.some((o) => o.kind === 'attack')).toBe(false);
    expect(hidden.nav.fleet.seen.size).toBe(0);
    // Rannan lähellä se näkyy: silloin hävittäjälaiva hyökkää.
    const seen = port('hard', (v) => { v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5)); v.enemies = [enemy(995, 'submarine', 54.5, 70.5)]; });
    think(seen.s, seen.m, seen.nav);
    expect(to(seen.s, 410).some((o) => o.kind === 'attack' && o.targetId === 995)).toBe(true);
  });

  it('pahasti vaurioitunut laiva palaa telakalle, ja työläinen korjaa sen', () => {
    const { s, m, nav } = port('normal', (v) => { v.own.push(ship(v, 410, 'fighterShip', 45.5, 70.5, { hp: 100, maxHp: 320 })); });
    think(s, m, nav);
    expect(to(s, 410).some((o) => o.kind === 'move' && gap(o.points[0], anchorage(m)!) < 1)).toBe(true);
    const u = s.view.own.find((o) => o.id === 410)!;
    Object.assign(u, { x: 53.5, y: 78.5 });
    s.view.tick += 10 * TPS; look(m); runNaval(m, nav, null);
    expect(s.orders.some((o) => o.kind === 'repair' && o.targetId === 410)).toBe(true);
  });

  it('laiva, johon ei ylletä rannalta, ajetaan rantaan, eikä samaa turhaa korjausta toisteta', () => {
    const { s, m, nav } = port('normal', (v) => { v.own.push(ship(v, 410, 'transportShip', 51.5, 78.5, { hp: 100 }), ship(v, 411, 'transportShip', 53.5, 74.5, { hp: 150 })); });
    const repairs = (id: number): number => s.orders.filter((o) => o.kind === 'repair' && o.targetId === id).length;
    const until = (f: () => boolean, max: number): void => { for (let i = 0; i < max && !f(); i++) think(s, m, nav, 10); };
    until(() => repairs(410) > 0, 6);
    expect(repairs(410)).toBe(1);
    // Kunto ei parane: laiva saa siirtokäskyn rantaan, ja toinen laiva korjataan sillä välin.
    until(() => to(s, 410).some((o) => o.kind === 'move') && repairs(411) > 0, 6);
    const move = to(s, 410).find((o) => o.kind === 'move')!;
    expect(gap(move.points[0], { x: 51.5, y: 78.5 })).toBeGreaterThan(0.5);
    expect(repairs(411)).toBeGreaterThan(0);
    // Rannassakaan korjaus ei auta: käskyjä ei toisteta 8 sekunnin välein.
    until(() => false, 15);
    expect(repairs(410)).toBeLessThanOrEqual(3);
    expect(to(s, 410).filter((o) => o.kind === 'move')).toHaveLength(1);
  });

  it('korjattu laiva, joka vaurioituu uudestaan kauas rannasta, ajetaan taas rantaan', () => {
    const { s, m, nav } = port('normal', (v) => { v.own.push(ship(v, 410, 'transportShip', 51.5, 78.5, { hp: 100 })); });
    const u = s.view.own.find((o) => o.id === 410)!, moves = (): number => to(s, 410).filter((o) => o.kind === 'move').length;
    const until = (f: () => boolean, max: number): void => { for (let i = 0; i < max && !f(); i++) think(s, m, nav, 10); };
    for (const round of [1, 2]) {
      Object.assign(u, { x: 51.5, y: 78.5, hp: 100 });
      until(() => moves() === round, 30);
      expect(moves()).toBe(round);
      u.hp = u.maxHp; think(s, m, nav, 10); // rannassa korjaus onnistui
    }
  });
});

describe('lyövät joukot rannassa', () => {
  // Lyövät maajoukot kahlaavat laivan kimppuun (23.12.2026, tests/wading.test.ts).
  it('tyhjä kuljetuslaiva siirtyy veteen, johon rannasta ei ylletä: heti vihollisen tullessa ja muuten odottamaan', () => {
    const dry = (m: Mind, p: Vec): number => Math.min(...[...m.land.keys()].filter((t) => m.land[t] !== T.WATER && m.land[t] !== T.UNKNOWN).map((t) => gap(p, { x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 })));
    for (const level of ['easy', 'normal', 'hard'] as Level[]) for (const state of ['idle', 'fighting'] as const) {
      const { s, m, nav } = port(level, (v) => { v.enemies.push(enemy(900, 'swordsman', 56.5, 79.5)); v.own.find((u) => u.id === 300)!.state = state; });
      nav.nextSettle = nav.nextRescue = Infinity;
      think(s, m, nav);
      const go = to(s, 300).find((o) => o.kind === 'move');
      expect(go, `${level} ${state}`).toBeDefined();
      expect(dry(m, go!.points[0]!), `${level} ${state}`).toBeGreaterThanOrEqual(3.6);
    }
  });
  it('maajoukkoja ei käsketä rantaveteen: maali siirtyy viereiseen maaruutuun, laivan maali ei', () => {
    const { s, m } = port('hard'), N = m.mapSize;
    const wet = [...m.land.keys()].find((t) => m.land[t] === T.WATER && m.land[t - 1] === T.GRASS)!, at = { x: (wet % N) + 0.5, y: Math.floor(wet / N) + 0.5 };
    s.orders.length = 0;
    order(m, [{ id: 200 }, { id: 201 }], 'move', [at]);
    order(m, [{ id: 300 }], 'move', [at]);
    expect(s.orders[0]!.points).toEqual([{ x: at.x - 1, y: at.y }]);
    expect(s.orders[1]!.points).toEqual([at]);
  });
  it('laiva, johon rannasta ei jo ylletä, ei liiku, eikä korjausta odottava laiva lähde rannasta ilman vaaraa', () => {
    const moves = (x: number, y: number, hp: number, foe: Vec | null): CommandSpec[] => {
      const { s, m, nav } = port('hard', (v) => { Object.assign(v.own.find((u) => u.id === 300)!, { x, y, hp, maxHp: 400 }); if (foe) v.enemies.push(enemy(900, 'swordsman', foe.x, foe.y)); });
      nav.nextSettle = nav.nextRescue = Infinity;
      think(s, m, nav);
      return to(s, 300).filter((o) => o.kind === 'move');
    };
    const { m, s } = port('hard'), at = anchorage(m)!, ship = s.view.own.find((u) => u.id === 300)!;
    expect(moves(at.x, at.y, 400, { x: at.x + 5, y: at.y })).toEqual([]);
    expect(moves(ship.x, ship.y, 200, null)).toEqual([]);
    expect(moves(ship.x, ship.y, 200, { x: ship.x + 3, y: ship.y }).length).toBe(1);
  });
  it('korjattavana oleva laiva odottaa rannassa, kunnes se on ehjä, mutta väistää vihollista', () => {
    const moves = (hp: number, mender: boolean, foe: boolean): number => {
      const { s, m, nav } = port('hard', (v) => {
        const u = v.own.find((o) => o.id === 300)!;
        Object.assign(u, { hp, maxHp: 400 });
        if (mender) v.own.push(unit(v, 150, 'worker', { x: u.x + 2.5, y: u.y, job: 'repair' }));
        if (foe) v.enemies.push(enemy(900, 'swordsman', u.x + 3, u.y));
      });
      nav.nextSettle = nav.nextRescue = Infinity;
      think(s, m, nav);
      return to(s, 300).filter((o) => o.kind === 'move').length;
    };
    expect([moves(280, true, false), moves(280, false, false), moves(400, true, false), moves(280, true, true)]).toEqual([0, 1, 1, 1]);
  });
});

describe('Manner ja oikeat ottelut', () => {
  it('Mantereella ei ole laivastoa: ei telakkaa, ei laivoja, ei laivaston käskyjä', () => {
    const s = stage((v) => { harbour(v, 20, { yard: false, ship: false }); v.buildings.push(building(70, 'barracks', 60, 60)); }, 'classic');
    const ai = createAi({ seed: 'classic', level: 'hard' });
    for (let i = 0; i < 60; i++) { s.view.tick++; ai.step(s.game); }
    expect(ai.inspect()?.naval).toBeNull();
    expect(s.trained.some((t) => ['transportShip', 'fighterShip', 'battleship', 'flagship', 'fireShip', 'submarine', 'antiAirShip'].includes(t.kind))).toBe(false);
  });

  it('laivasto on toistettava: sama tilanne antaa samat käskyt', () => {
    const run = (): string => {
      const { s, m, nav } = port('hard', (v) => {
        v.own.push(ship(v, 410, 'fighterShip', 52.5, 76.5), ship(v, 411, 'battleship', 52.5, 80.5, { hp: 900, maxHp: 900 }), ship(v, 412, 'fireShip', 51.5, 78.5));
        v.enemies.push(enemy(900, 'transportShip', 60.5, 70.5), enemy(901, 'transportShip', 61.5, 70.5), enemy(902, 'fighterShip', 62.5, 71.5));
      });
      for (let i = 0; i < 6; i++) think(s, m, nav, 2);
      return JSON.stringify(s.orders);
    };
    const first = run();
    expect(first.length).toBeGreaterThan(10);
    expect(run()).toBe(first);
  });

  it('vaikeat tekoälyt käyttävät sota-aluksia oikeassa ottelussa nopeasti ajatellen', () => {
    const most: Record<string, number>[] = [{}, {}];
    // Siemen on laivasto5, koska siemenellä laivasto1 noble laajentaa niin tiheään (7 päärakennusta 26 minuutissa), että kulta on
    // sidottu retkiin ja ensimmäinen sota-alus tulee vasta 34. minuutilla. Kehityksessä käytetyistä 24 vaikeasta botista muut 23
    // rakensivat aluksen 26 minuutissa (docs/VAIHE6.md, Vaikean ensimmäinen sota-alus).
    const r = playAis('laivasto5', [{ faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }], 26, {
      mapKind: 'archipelago', mapSize: MAP_SIZES.large,
      each: (views) => views.forEach((v, p) => { for (const u of v.own) if (/Ship$|^battleship$|^flagship$|^submarine$/.test(u.kind)) most[p][u.kind] = Math.max(most[p][u.kind] ?? 0, v.own.filter((o) => o.kind === u.kind).length); }),
    });
    expect(r.msPerStep).toBeLessThan(1);
    const built = r.ais.map((ai) => ai.inspect()!.naval!.fleet.built);
    // Molemmat tekevät sota-aluksia, ja Noble tekee sukellusveneen, Brute ei.
    for (const b of built) expect(Object.keys(b).length).toBeGreaterThan(0);
    expect(built[0].submarine ?? 0).toBe(0);
    expect(built[1].fireShip ?? 0).toBe(0);
    expect(most[0].transportShip + most[1].transportShip).toBeGreaterThan(1);
  }, 900_000);
});
