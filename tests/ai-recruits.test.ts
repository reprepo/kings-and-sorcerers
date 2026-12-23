// Tekoäly ja uudet joukot (UUDET_JOUKOT.md, luku 10): taulukon jokainen rivi ja taso lyhyinä näyttämöinä, jotka vain kirjaavat käskyt.
import { describe, expect, it } from 'vitest';
import { createCarts, cartWanted, runCarts } from '../src/ai/carts';
import { createDeceit, runDeceit, trainTricksters } from '../src/ai/deceit';
import { findThreat } from '../src/ai/defence';
import { createFleet, shoreGate } from '../src/ai/fleet';
import { createGriffins, griffinWanted, runGriffins } from '../src/ai/griffins';
import type { Level } from '../src/ai/index';
import { SKILLS } from '../src/ai/levels';
import { createMages, mageWanted, runMages } from '../src/ai/mages';
import { createMind, look, order, type Mind } from '../src/ai/mind';
import { createMinelayer, layerWanted, runMinelayer } from '../src/ai/minelayer';
import { createNaval, runNaval } from '../src/ai/naval';
import { canFly, pigeonLoft, warnedOf } from '../src/ai/post';
import { Dice } from '../src/ai/rng';
import { createShields, runShields } from '../src/ai/shields';
import { isArmed, isRaider, isSoldier } from '../src/ai/stats';
import { createTraining, runTraining } from '../src/ai/training';
import { createWar, type War } from '../src/ai/war';
import { BUILDINGS, TRAINING, buildingAllowed } from '../src/sim/data';
import { T, TPS, type CommandSpec, type CorpseView, type GameView, type ProductKind, type TrainableKind, type UnitKind, type Vec } from '../src/sim/types';
import { arena } from './arena';
import { MIN, N, building, enemy, harbour, stage, unit, type Stage } from './ai-stage';

const LEVELS: readonly Level[] = ['easy', 'normal', 'hard'];
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
interface Set_ { s: Stage; m: Mind; w: War; home: Vec }

/** Mannerkartta, oma tukikohta kaikkine rakennuksineen ja armeija. Vihollisen aloituspaikka-arvaus on 60 ruudun päässä. */
function camp(level: Level, who: 0 | 1, change: (v: GameView, home: Vec) => void = () => {}, minutes = 20): Set_ {
  const s = stage((v) => {
    v.tick = minutes * MIN;
    v.resources = { gold: 5000, wood: 5000, foodUsed: 60, foodCap: 200 };
    const { x, y } = v.base, bx = Math.floor(x) - 1, by = Math.floor(y) - 1;
    v.buildings = [building(50, 'castle', bx, by), building(51, 'barracks', bx + 5, by), building(52, 'manaFountain', bx, by + 5), building(53, 'workshop', bx - 5, by), building(54, 'airComplex', bx - 5, by + 5), building(55, 'blacksmith', bx + 5, by + 5), building(56, 'lumberMill', bx + 8, by + 5)];
    v.own = [unit(v, 1, 'commander', { x, y: y + 2, hp: 500, maxHp: 500 })];
    for (let i = 0; i < 20; i++) v.own.push(unit(v, 200 + i, i % 2 ? 'archer' : 'swordsman', { x: x - 3 + (i % 5), y: y - 3 }));
    v.enemies = []; v.enemyBuildings = []; v.lights = [{ x, y, px: x, py: y, r: 20 }];
    change(v, { x, y });
  }, 'classic', who);
  const m = createMind(s.game, SKILLS[level], new Dice(`uudet/${level}`));
  const far = { x: m.home.x > N / 2 ? 18 : 78, y: m.home.y > N / 2 ? 18 : 78 };
  m.foeHomes.splice(0, m.foeHomes.length, far);
  look(m);
  return { s, m, w: createWar(m), home: m.home };
}
/** Vihollisen päärakennus on kartalla. */
const foeAt = (v: GameView, x: number, y: number): void => { v.chart.buildings.set(900, { id: 900, kind: 'main', x: Math.floor(x) - 1, y: Math.floor(y) - 1, size: 3, tick: 1 }); };
const later = (o: Set_, seconds: number): void => { o.s.view.tick += seconds * TPS; look(o.m); };
const to = (s: Stage, id: number): CommandSpec[] => s.orders.filter((o) => o.unitIds.includes(id));
/** Armeija matkalla: koko joukko ja minikomentaja paikassa at, valossa. */
function marching(o: Set_, at: Vec, ahead: Vec, ids: number[]): void {
  const { view } = o.s;
  view.lights.push({ x: at.x, y: at.y, px: at.x, py: at.y, r: 12 });
  for (const u of view.own) if (ids.includes(u.id)) { u.x = at.x; u.y = at.y; }
  view.own.push(unit(view, 90, 'minicommander', { x: at.x, y: at.y }));
  o.w.phase = 'march'; o.w.force = new Set(ids); o.w.path = [ahead]; o.w.phaseAt = view.tick;
  look(o.m);
}
const ARMY = Array.from({ length: 10 }, (_, i) => 200 + i);

describe('joukkojen luokittelu', () => {
  it('kuljetuslaiva maatykkeineen ei ole vaarallinen maajoukko, eikä viestikyyhky pelota rakentamaan ilmatorjuntaa', () => {
    expect(isArmed('transportShip')).toBe(false);
    expect(isSoldier('transportShip')).toBe(false);
    expect(isRaider('pigeon')).toBe(false);
    expect(isRaider('griffinRider')).toBe(true);
    const { m } = camp('hard', 0, (v, h) => { v.enemies = [enemy(900, 'transportShip', h.x + 4, h.y), enemy(901, 'pigeon', h.x + 5, h.y)]; });
    expect(findThreat(m, m.soldiers)).toBeNull();
    expect(m.foeFliers.size).toBe(0);
  });

  it('jokaisen uuden joukon voi kouluttaa jossakin rakennuksessa', () => {
    const made = new Set<ProductKind>(Object.values(BUILDINGS).flatMap((b) => b.makes));
    for (const k of Object.keys(TRAINING) as TrainableKind[]) expect(made.has(k), k).toBe(k !== 'apprentice'); // oppilas tulee alussa scoutin mukana
    expect(buildingAllowed('workshop', 'classic')).toBe(true);
  });
});

describe('kilpimies ja kentauri', () => {
  const styles = (level: Level) => {
    const { m } = camp(level, 0);
    return Array.from({ length: 60 }, (_, i) => createTraining({ ...m, dice: new Dice(`tyyli${i}`) }).style);
  };
  it('helppo käyttää joskus, tavallinen ja vaikea aina', () => {
    const uses = (level: Level): number => styles(level).filter((t) => t.shieldBearer || t.centaur).length;
    expect(uses('easy')).toBeGreaterThan(8);
    expect(uses('easy')).toBeLessThan(45);
    for (const level of ['normal', 'hard'] as const) expect(styles(level).every((t) => t.shieldBearer && t.centaur)).toBe(true);
  });

  /** Mitä parakki kouluttaa, kun jokainen koulutettu tulee heti armeijaan. Osuus ruoasta 60 erän jälkeen. */
  const share = (level: Level, kind: UnitKind, foes: UnitKind[]): number => {
    const o = camp(level, 0, (v, h) => {
      v.buildings = v.buildings.filter((b) => b.kind === 'castle' || b.kind === 'barracks' || b.kind === 'blacksmith');
      v.own = v.own.filter((u) => u.id < 206);
      v.enemies = foes.map((k, i) => enemy(900 + i, k, h.x + 16, h.y + (i % 5)));
    });
    const t = createTraining(o.m);
    t.style = { swordsman: 2.5, spearman: 2.5, archer: 2.5, cavalry: 1, shieldBearer: 0.6, centaur: 0.65 }; // sama maku joka tasolle
    for (let i = 0; i < 60; i++) {
      t.restUntil = 0; o.s.trained.length = 0;
      runTraining(o.m, t);
      for (const q of o.s.trained) if (isSoldier(q.kind as UnitKind)) o.s.view.own.push(unit(o.s.view, 1000 + o.s.view.own.length, q.kind as UnitKind, { x: o.home.x, y: o.home.y - 3 }));
      o.s.view.resources = { gold: 5000, wood: 5000, foodUsed: 60, foodCap: 200 };
      later(o, 1);
    }
    const mine = o.s.view.own.filter((u) => isSoldier(u.kind));
    return mine.filter((u) => u.kind === kind).length / mine.length;
  };
  it('vaikea vastaa nähtyihin: kilpimiehiä jousimiehiä ja kentaureja miekkamiehiä vastaan', () => {
    const many = (k: UnitKind): UnitKind[] => Array.from({ length: 10 }, () => k);
    expect(share('hard', 'shieldBearer', many('archer'))).toBeGreaterThan(share('hard', 'shieldBearer', many('catapult')));
    expect(share('hard', 'centaur', many('swordsman'))).toBeGreaterThan(share('hard', 'centaur', many('cavalry')));
  });

  it('kilpimuuri nousee nuolten tulossa ja laskee rauhassa; helppo ei käytä sitä', () => {
    for (const level of LEVELS) {
      const o = camp(level, 0, (v, h) => { v.own.push(unit(v, 300, 'shieldBearer', { x: h.x, y: h.y - 4 })); v.enemies = [enemy(900, 'archer', h.x + 6, h.y - 4)]; });
      const sh = createShields();
      runShields(o.m, sh);
      expect(to(o.s, 300).some((c) => c.shieldWall === true), level).toBe(level !== 'easy');
      if (level === 'easy') continue;
      o.s.view.own.find((u) => u.id === 300)!.shieldWall = true; o.s.view.enemies = [];
      later(o, 5); runShields(o.m, sh);
      expect(to(o.s, 300).at(-1)!.shieldWall).toBe(false);
    }
  });
});

describe('ruutikärry (Brute)', () => {
  const wall = (v: GameView): void => { v.enemyBuildings = [0, 1, 2, 3].map((i) => building(700 + i, 'wall', 40, 46 + i)); };
  it('helppo ei kouluta, tavallinen vain linnoitteita vastaan, vaikea myös ansoiksi', () => {
    expect(LEVELS.map((l) => cartWanted(camp(l, 0).m))).toEqual([false, false, true]);
    expect(LEVELS.map((l) => cartWanted(camp(l, 0, wall).m))).toEqual([false, true, true]);
    expect(cartWanted(camp('hard', 1, wall).m)).toBe(false); // Noblella ei ole kärryjä
  });

  it('armeijan kohtaama muuri räjäytetään: kärry saa kohteekseen muurin', () => {
    for (const level of ['normal', 'hard'] as const) {
      const o = camp(level, 0, (v) => { wall(v); v.own.push(unit(v, 300, 'powderCart', { x: 44, y: 48 })); });
      marching(o, { x: 46, y: 48 }, { x: 30, y: 48 }, ARMY);
      runCarts(o.m, createCarts(), o.w);
      const hit = to(o.s, 300).find((c) => c.kind === 'attack');
      expect(hit?.targetId, level).toBeGreaterThanOrEqual(700);
      expect(hit?.stance).toBe('dontAttack');
    }
  });

  it('kärry ajaa oikeassa kentässä muurille asti vihollisen ohi ja räjähtää vasta siinä', () => {
    const a = arena(), c = a.put(0, 'powderCart', 30.5, 40.5), by = a.put(1, 'swordsman', 34.5, 42.5), b = a.raise('wall', 42, 40, 1);
    by.stance = 'dontAttack'; by.rooted = true;
    a.put(0, 'minicommander', 34.5, 37.5).stance = 'dontAttack';
    a.run(2);
    a.command({ unitIds: [c.id], kind: 'attack', points: [{ x: 42.5, y: 40.5 }], targetId: b.id, stance: 'dontAttack', returnHome: false });
    a.until(() => c.dead, 400);
    expect(c.dead).toBe(true);
    expect(b.hp).toBeLessThanOrEqual(0);
    expect(by.hp).toBe(120);
  });

  it('vain vaikea jättää kärryn ansaksi vihollisen reitille', () => {
    for (const level of LEVELS) {
      for (const known of [true, false]) { // reitti tiedetään vain, kun tukikohta on löydetty
        const o = camp(level, 0, (v, h) => { v.own.push(unit(v, 300, 'powderCart', { x: h.x, y: h.y - 4 })); if (known) foeAt(v, N - h.x, N - h.y); });
        runCarts(o.m, createCarts(), o.w);
        const trap = to(o.s, 300).find((c) => c.trap);
        expect(trap !== undefined, `${level}, ${known}`).toBe(level === 'hard' && known);
        if (trap) expect(gap(trap.points[0], o.home)).toBeGreaterThan(10);
      }
    }
  });
});

describe('miinalaiva (Saaristo)', () => {
  const sea = (level: Level, change: (v: GameView) => void = () => {}) => {
    const s = stage((v) => { harbour(v, 20, { soldiers: 16 }); v.own.push(unit(v, 310, 'fighterShip', { x: 53, y: 78 })); foeAt(v, 19.5, 25.5); change(v); });
    const m = createMind(s.game, SKILLS[level], new Dice(`miina/${level}`));
    m.foeHomes.splice(0, m.foeHomes.length, { x: 19.5, y: 25.5 });
    look(m);
    return { s, m };
  };
  const layer = (v: GameView): void => { v.own.push(unit(v, 320, 'minelayer', { x: 51, y: 78, hp: 260, maxHp: 260 })); };
  it('helppo ei tee miinalaivaa; tavallinen ja vaikea tekevät yhden', () => {
    expect(LEVELS.map((l) => layerWanted(sea(l).m, 24))).toEqual([false, true, true]);
    expect(layerWanted(sea('hard', layer).m, 24)).toBe(false);
  });

  it('tavallinen miinoittaa telakan edustan, vaikea myös salmen kauempana', () => {
    const rows = (level: Level): Vec[] => {
      const { s, m } = sea(level, layer), l = createMinelayer(), out: Vec[] = [];
      for (let i = 0; i < 4; i++) {
        runMinelayer(m, l);
        const row = s.orders.filter((o) => o.kind === 'mine').flatMap((o) => o.points);
        s.orders.length = 0; out.push(...row);
        s.view.seaMines = out.map((p, k) => ({ id: 800 + k, x: p.x, y: p.y, own: true })) as GameView['seaMines'];
        s.view.tick += 30 * TPS; look(m);
      }
      return out;
    };
    const dock = { x: 56, y: 78 }, easy = rows('easy'), normal = rows('normal'), hard = rows('hard');
    expect(easy).toHaveLength(0);
    expect(normal.length).toBeGreaterThanOrEqual(4);
    expect(normal.every((p) => gap(p, dock) < 18)).toBe(true);
    expect(hard.length).toBeGreaterThan(normal.length);
    expect(hard.length).toBeLessThanOrEqual(12);
    expect(hard.some((p) => gap(p, dock) > 14)).toBe(true);
  });

  it('kun vihollisen tukikohtaa ei tiedetä, meritietä ei miinoiteta arvauksen varaan', () => {
    const { s, m } = sea('hard', (v) => { layer(v); v.chart.buildings.clear(); });
    runMinelayer(m, createMinelayer());
    expect(s.orders.filter((o) => o.kind === 'mine')).toEqual([]);
  });

  it('vain vaikea raivaa kartalle merkityt vihollisen miinat, eikä sotalaivan vierestä', () => {
    const sweeps = (level: Level, guarded = false): boolean => {
      const { s, m } = sea(level, (v) => {
        layer(v);
        v.chart.seaMines = new Map([[5, { id: 5, x: 47.5, y: 66.5 }]]);
        if (guarded) v.enemies = [enemy(900, 'fighterShip', 47, 62)];
      });
      runMinelayer(m, createMinelayer());
      return to(s, 320).some((o) => o.kind === 'move' && gap(o.points[0], { x: 47.5, y: 66.5 }) <= 4);
    };
    expect(LEVELS.map((l) => sweeps(l))).toEqual([false, false, true]);
    expect(sweeps('hard', true)).toBe(false);
  });
});

describe('viestikyyhky', () => {
  const FAR = { x: 48, y: 48 };
  const loft = (level: Level, change: (v: GameView, h: Vec) => void = () => {}): Set_ => camp(level, 0, (v, h) => {
    v.own.push(unit(v, 300, 'pigeon', { x: h.x, y: h.y, aboard: 50 }), unit(v, 301, 'swordsman', { ...FAR, live: false, seenAt: v.tick - 60 * TPS }));
    change(v, h);
  });
  it('helppo ei käytä, tavallinen vain kiireisiin käskyihin, vaikea kaikkiin kaukokäskyihin', () => {
    const uses = (level: Level, urgent: boolean): boolean => { const o = loft(level); order(o.m, [{ id: 301 }], 'move', [o.home], {}, urgent); return o.s.orders.at(-1)!.pigeon === true; };
    expect(LEVELS.map((l) => uses(l, true))).toEqual([false, true, true]);
    expect(LEVELS.map((l) => uses(l, false))).toEqual([false, false, true]);
  });
  it('vaikea väistää nähtyjä jousimiehiä, tavallinen ei osaa; yöllä käsky menee viestinviejällä', () => {
    const archers = (v: GameView, h: Vec): void => { v.enemies = [enemy(900, 'archer', (h.x + FAR.x) / 2, (h.y + FAR.y) / 2 + 2)]; };
    expect(canFly(loft('normal', archers).m, [{ id: 301 }], true)).toBe(true);
    expect(canFly(loft('hard', archers).m, [{ id: 301 }], true)).toBe(false);
    const night = (v: GameView): void => { v.climate = { ...v.climate!, isNight: true }; };
    expect(canFly(loft('hard', night).m, [{ id: 301 }], true)).toBe(false);
    // Lähellä oleva joukko tottelee heti: kyyhkyä ei tarvita.
    expect(canFly(loft('hard').m, [{ id: 200 }], true)).toBe(false);
  });
  it('koulutus: helppo ei yhtään, tavallinen yhden ja vaikea kaksi', () => {
    const has = (level: Level, n: number): boolean => pigeonLoft(camp(level, 0, (v, h) => { for (let i = 0; i < n; i++) v.own.push(unit(v, 300 + i, 'pigeon', { x: h.x, y: h.y, aboard: 50 })); }).m, 30) !== null;
    expect([0, 1, 2].map((n) => has('easy', n))).toEqual([false, false, false]);
    expect([0, 1, 2].map((n) => has('normal', n))).toEqual([true, false, false]);
    expect([0, 1, 2].map((n) => has('hard', n))).toEqual([true, true, false]);
  });
  it('luettu vihollisen käsky oman tukikohdan lähelle varoittaa', () => {
    const { m, home } = camp('hard', 0, (v, h) => { v.readLetters = [{ tick: v.tick - 5 * TPS, at: h, letter: { kind: 'attack', at: { x: h.x - 8, y: h.y }, unitKinds: ['swordsman'], from: h, recipients: [] } }] as unknown as GameView['readLetters']; });
    expect(gap(warnedOf(m)!, home)).toBeLessThan(12);
  });
});

describe('griippiratsastaja (Noble)', () => {
  const riders = (level: Level, change: (v: GameView, h: Vec) => void): Set_ => camp(level, 1, (v, h) => {
    for (let i = 0; i < 2; i++) v.own.push(unit(v, 300 + i, 'griffinRider', { x: h.x, y: h.y - 4 }));
    change(v, h);
  });
  it('helppo ei kouluta, tavallinen kaksi, vaikea enintään kolme; Brute ei koskaan', () => {
    expect(LEVELS.map((l) => griffinWanted(camp(l, 1).m))).toEqual([false, true, true]);
    expect(LEVELS.map((l) => griffinWanted(riders(l, () => {}).m))).toEqual([false, false, true]);
    expect(griffinWanted(camp('hard', 0).m)).toBe(false);
  });
  it('isku lähtee nähtyjen työläisten kimppuun, muttei monen jousimiehen keskelle', () => {
    const raid = (level: Level, archers: number): boolean => {
      const o = riders(level, (v) => { v.enemies = [0, 1, 2].map((i) => enemy(900 + i, 'worker', 48 + i, 48)).concat(Array.from({ length: archers }, (_, i) => enemy(950 + i, 'archer', 49 + i, 50))); });
      runGriffins(o.m, createGriffins());
      return to(o.s, 300).some((c) => c.kind === 'attack' && c.targetId! >= 900 && c.targetId! < 903);
    };
    expect(LEVELS.map((l) => raid(l, 0))).toEqual([false, true, true]);
    expect(raid('hard', 8)).toBe(false);
  });
  it('vain vaikea ajaa viestinviejiä ja viestikyyhkyjä', () => {
    for (const kind of ['messenger', 'pigeon'] as const) expect(LEVELS.map((level) => {
      const o = riders(level, (v, h) => { v.enemies = [enemy(900, kind, h.x + 8, h.y - 8)]; });
      runGriffins(o.m, createGriffins());
      return o.s.orders.some((c) => c.targetId === 900);
    }), kind).toEqual([false, false, true]);
  });
  it('tiedustelukonetta ja tiedustelulaivaa ei jahdata: griippi ei osu niihin', () => {
    for (const kind of ['scoutPlane', 'scoutShip'] as const) {
      const o = riders('hard', (v, h) => { v.enemies = [enemy(900, kind, h.x + 8, h.y - 8)]; }), g = createGriffins();
      runGriffins(o.m, g);
      expect(o.s.orders.some((c) => c.targetId === 900), kind).toBe(false);
      expect(g.caught, kind).toBe(0);
    }
  });
  it('haavoittunut laskeutuu kotona lepäämään', () => {
    const o = riders('normal', (v) => { v.own.at(-1)!.hp = 30; });
    runGriffins(o.m, createGriffins());
    expect(to(o.s, 301).some((c) => c.land === true)).toBe(true);
  });
});

describe('manaaja (Brute) ja säävelho (Noble)', () => {
  const corpse = (id: number, kind: UnitKind, x: number, y: number, team: 0 | 1 = 1): CorpseView => ({ id, kind, x, y, tick: 0, until: 1e9, team }) as CorpseView;
  /** Loitsija kotona, omat joukot kaukana sen takana. Palauttaa loitsut, jotka se sai käskyksi. */
  const spells = (level: Level, who: 0 | 1, mana: number, change: (v: GameView, at: Vec) => void, near = false): string[] => {
    const o = camp(level, who, (v, h) => {
      const at = { x: h.x, y: h.y - 6 };
      v.own.push(unit(v, 300, who ? 'weatherMage' : 'necromancer', { ...at, mana }));
      for (const u of v.own) if (u.id >= 200 && u.id < 220) { u.y = near ? at.y + 2 : h.y + 5; if (near) u.kind = u.id < 214 ? 'swordsman' : 'archer'; }
      change(v, at);
    });
    runMages(o.m, createMages(), o.w);
    return to(o.s, 300).filter((c) => c.kind === 'cast').map((c) => c.spell!);
  };
  it('koulutus: helppo ei yhtään, tavallinen yhden ja vaikea kaksi', () => {
    for (const who of [0, 1] as const) {
      const kind: UnitKind = who ? 'weatherMage' : 'necromancer';
      const wants = (level: Level, n: number): boolean => mageWanted(camp(level, who, (v) => { for (let i = 0; i < n; i++) v.own.push(unit(v, 300 + i, kind)); }).m, 40);
      expect(LEVELS.map((l) => [0, 1, 2].filter((n) => wants(l, n)).length)).toEqual([0, 1, 2]);
    }
  });
  it('manaaja: tavallinen nostaa kaatuneita, vaikea myös räjäyttää ruumiin vihollisten keskellä, muttei omien vieressä', () => {
    const scene = (v: GameView, at: Vec): void => { v.corpses = [corpse(800, 'swordsman', at.x, at.y - 5)]; v.enemies = [0, 1, 2].map((i) => enemy(900 + i, 'swordsman', at.x + i * 0.5, at.y - 5)); };
    expect(LEVELS.map((l) => spells(l, 0, 60, scene))).toEqual([[], ['raiseDead'], ['corpseBlast']]);
    const own = (v: GameView, at: Vec): void => { scene(v, at); v.own.push(unit(v, 310, 'swordsman', { x: at.x + 1, y: at.y - 5 })); };
    expect(spells('hard', 0, 60, own)).toEqual(['raiseDead']);
    expect(spells('normal', 0, 60, (v, at) => { v.corpses = [corpse(800, 'swordsman', at.x, at.y - 3)]; })).toEqual([]); // rauhassa luurangoista ei ole hyötyä
  });
  it('vain vaikea lukee kuolleen vihollisen viestinviejän muistin', () => {
    const scene = (team: 0 | 1) => (v: GameView, at: Vec): void => { v.corpses = [corpse(800, 'messenger', at.x + 2, at.y, team)]; };
    expect(LEVELS.map((l) => spells(l, 0, 60, scene(1)))).toEqual([[], [], ['deadMemory']]);
    expect(spells('hard', 0, 60, scene(0))).toEqual([]);
  });
  it('säävelho: tavallinen osaa salaman ja mudan', () => {
    const boss = (v: GameView, at: Vec): void => { v.enemies = [enemy(900, 'minicommander', at.x, at.y - 6)]; };
    const crowd = (v: GameView, at: Vec): void => { v.enemies = [0, 1, 2, 3, 4].map((i) => enemy(900 + i, 'swordsman', at.x + i * 0.6, at.y - 8)); };
    expect(LEVELS.map((l) => spells(l, 1, 100, boss))).toEqual([[], ['lightning'], ['lightning']]);
    expect(LEVELS.map((l) => spells(l, 1, 40, crowd))).toEqual([[], ['mud'], ['mud']]);
  });
  it('vain vaikea loitsii sumun ja vastatuulen', () => {
    const arrows = (v: GameView, at: Vec): void => { v.enemies = [0, 1, 2, 3].map((i) => enemy(900 + i, 'archer', at.x + i * 4 - 6, at.y - 7)); };
    const fliers = (v: GameView, at: Vec): void => { v.enemies = [0, 1].map((i) => enemy(900 + i, 'flyingWagon', at.x + i, at.y - 9)); };
    expect(LEVELS.map((l) => spells(l, 1, 50, arrows, true))).toEqual([[], [], ['fog']]);
    expect(LEVELS.map((l) => spells(l, 1, 50, fliers))).toEqual([[], [], ['headwind']]);
  });

  /** Joki katkaisee kartan, ja silta on kaukana. Armeija seisoo rannassa keskellä karttaa. */
  const river = (level: Level, troops: UnitKind) => {
    const o = camp(level, 1, (v) => {
      for (let y = 0; y < N; y++) for (let x = 47; x < 50; x++) v.chart.terrain[y * N + x] = y > 4 && y < 8 ? T.BRIDGE : T.WATER;
      v.own.push(unit(v, 300, 'weatherMage', { x: 48, y: 48, mana: 100 }));
    });
    const side = o.home.x > N / 2 ? 1 : -1, at = { x: 48.5 + side * 9, y: 48.5 };
    for (const u of o.s.view.own) { if (ARMY.includes(u.id)) u.kind = troops; if (u.id === 300) { u.x = at.x; u.y = at.y; } }
    marching(o, at, { x: 48.5 - side * 20, y: 48.5 }, ARMY);
    const g = createMages();
    runMages(o.m, g, o.w);
    return { o, g, side };
  };
  it('jääsilta: vain vaikea, vain nopealla joukolla, ja sillalle lähdetään vasta kun kaikki ovat rannassa', () => {
    expect(river('normal', 'swordsman').g.crossing).toBeNull();
    expect(river('hard', 'catapult').g.crossing).toBeNull();
    const { o, g, side } = river('hard', 'swordsman'), c = g.crossing!;
    expect(c).not.toBeNull();
    expect(o.w.waitUntil).toBeGreaterThan(o.m.tick); // armeija odottaa
    expect((c.from.x - 48.5) * side).toBeGreaterThan(0);
    expect((c.to.x - 48.5) * side).toBeLessThan(0);
    for (const u of o.s.view.own) if (c.ids.includes(u.id) || u.id === 300 || u.id === 90) { u.x = c.from.x; u.y = c.from.y; }
    const late = o.s.view.own.find((u) => u.id === 205)!;
    late.x += side * 8;
    later(o, 1); runMages(o.m, g, o.w);
    expect(o.s.orders.some((q) => q.spell === 'iceBridge')).toBe(false); // yksi on vielä matkalla
    late.x = c.from.x;
    later(o, 1); runMages(o.m, g, o.w);
    expect(o.s.orders.at(-1)).toMatchObject({ kind: 'cast', spell: 'iceBridge', unitIds: [300] });
    o.s.view.spellAreas = [{ id: 1, kind: 'iceBridge', x: c.mid.x, y: c.mid.y, r: 2.5, tiles: [], cracking: false }];
    later(o, 1); runMages(o.m, g, o.w);
    const go = o.s.orders.at(-1)!;
    expect(go.kind).toBe('move');
    expect(go.unitIds).toEqual(expect.arrayContaining([...ARMY, 90, 300]));
    expect(go.points[0]).toEqual(c.to);
  });
});

describe('velhon automaattitila ja oppilaat', () => {
  it('automaattitila: helppo ei mitään, tavallinen parannus, vaikea parannus ja hallinta', () => {
    const on = (level: Level): string[] => {
      const o = camp(level, 0, (v, h) => { v.own.push(unit(v, 300, 'sorcerer', { x: h.x, y: h.y - 3, mana: 80, autocast: { mindControl: false, heal: false, raiseDead: false, repair: false } })); });
      runDeceit(o.m, createDeceit(), o.w);
      return o.s.orders.flatMap((c) => (c.autocast?.on ? [c.autocast.spell] : [])).sort();
    };
    expect(LEVELS.map(on)).toEqual([[], ['heal'], ['heal', 'mindControl']]);
  });
  it('kartan väärennys on ilmainen, mutta tekoäly pitää vanhan tahdin: 20 manaa ja 40 sekunnin väli velhoa kohti', () => {
    const o = camp('hard', 0, (v, h) => {
      v.own.push(unit(v, 300, 'sorcerer', { x: h.x, y: h.y - 3, mana: 15 }));
      for (const id of [400, 401]) v.own.push(unit(v, id, 'scout', { x: h.x + 2, y: h.y - 3, thrall: { until: v.tick + 200 * TPS, total: 200 * TPS, edit: { what: 'sketch' } } }));
    });
    const forged: number[] = [], d = createDeceit(), chart = structuredClone(o.s.view.chart), run = (seconds: number): void => { later(o, seconds); runDeceit(o.m, d, o.w); };
    Object.assign(o.m.game, { openSketch: () => chart, forgeSketch: (id: number) => { forged.push(id); return 'ok'; }, release: (id: number) => { o.s.view.own = o.s.view.own.filter((u) => u.id !== id); } });
    run(1);
    expect(forged).toEqual([]); // manaa on alle 20
    o.s.view.own.find((u) => u.id === 300)!.mana = 60;
    run(1); run(1);
    expect(forged).toEqual([400]);
    run(30);
    expect(forged).toEqual([400]);
    run(10);
    expect(forged).toEqual([400, 401]);
  });
  it('oppilas hallitsee viestinviejän, tiedustelijan ja viestikyyhkyn 25 manalla, muttei sotilasta', () => {
    const casts = (kind: UnitKind, away: number): boolean => {
      const o = camp('hard', 0, (v, h) => { v.own.push(unit(v, 300, 'apprentice', { x: h.x, y: h.y - 5, mana: 30 })); v.enemies = [enemy(900, kind, h.x, h.y - 5 - away)]; });
      const d = createDeceit();
      for (let i = 0; i < 12; i++) { runDeceit(o.m, d, o.w); o.s.view.tick += 6 * TPS; look(o.m); } // tilaisuus huomataan vain joskus
      return to(o.s, 300).some((c) => c.kind === 'cast' && c.spell === 'mindControl' && c.targetId === 900);
    };
    for (const k of ['messenger', 'scout', 'pigeon'] as const) expect(casts(k, 5), k).toBe(true);
    expect(casts('swordsman', 7.5)).toBe(false);
    expect(casts('pigeon', 8)).toBe(false); // nopea kyyhky ehtisi pois ennen kuin oppilas on kantamalla
  });
  it('oppilas ylennetään velhoksi, kun sanctum on valmis ja velho puuttuu', () => {
    const o = camp('hard', 0, (v, h) => { v.own.push(unit(v, 300, 'apprentice', { x: h.x, y: h.y + 3, mana: 30 })); });
    trainTricksters(o.m);
    expect(to(o.s, 300)).toEqual([expect.objectContaining({ kind: 'promote', buildingId: 52 })]);
    expect(o.s.trained.some((q) => q.kind === 'sorcerer')).toBe(false);
  });
});

describe('hidas lippulaiva', () => {
  it('maihinnousu ei odota kaukaa tulevaa lippulaivaa, mutta lähellä oleva tyhjentää rannan ensin', () => {
    const gate = (drop: Vec): string => {
      const s = stage((v) => {
        harbour(v, 20, { soldiers: 16 });
        v.own.push(unit(v, 400, 'flagship', { x: 52, y: 78, hp: 1400, maxHp: 1400 }));
        v.enemyBuildings = [building(700, 'archerTower', Math.floor(drop.x) - 4, Math.floor(drop.y))];
      });
      const m = createMind(s.game, SKILLS.hard, new Dice('lippu')), nav = createNaval(m, createWar(m));
      expect(nav.fleet).toEqual(createFleet());
      runNaval(m, nav, null);
      return shoreGate(m, nav, 1, drop, true);
    };
    expect(gate({ x: 39, y: 30 })).toBe('go');
    expect(gate({ x: 39, y: 72 })).toBe('wait');
  });
});

describe('jousien, nuolien ja katapulttien kehitykset', () => {
  const UP = { weapons: 1, armor: 1, siege: 0, bows: 0, arrows: 0 };
  /** Kehitykset, jotka tekoäly aloittaa: rakennus 55 on seppä ja 56 saha. */
  const started = (level: Level, change: (v: GameView, home: Vec) => void): { id: number; kind: ProductKind }[] => {
    const o = camp(level, 0, (v, h) => { v.upgrades = { ...UP }; change(v, h); });
    runTraining(o.m, createTraining(o.m));
    return o.s.trained.filter((t) => t.id === 55 || t.id === 56);
  };
  const all = (v: GameView, kind: UnitKind): void => { for (const u of v.own) if (u.id >= 200) u.kind = kind; };

  const mill = (level: Level, levels: Partial<typeof UP>, gold = 3000, kind: UnitKind = 'archer') =>
    started(level, (v) => { all(v, kind); Object.assign(v.upgrades, levels); v.resources.gold = gold; }).filter((t) => t.id === 56).map((t) => t.kind);
  it('jousimiehiä käyttävä tekoäly ostaa sahalta ensin nuolet', () => {
    for (const level of LEVELS) expect(mill(level, {}), level).toEqual(['arrows']);
    expect(mill('hard', { arrows: 1 })).toEqual(['arrows']);
    expect(mill('hard', {}, 3000, 'centaur')).toEqual(['arrows']);
  });
  it('jouset ostetaan nuolien jälkeen ja vain ylimääräisellä kullalla', () => {
    expect(mill('normal', { arrows: 2 })).toEqual(['bows']);
    expect(mill('normal', { arrows: 2 }, 1000)).toEqual([]);
    expect(mill('normal', {}, 1000)).toEqual(['arrows']);
  });
  it('katapulttien kehitys ei vie seppää, kun armeija riittää jo haarniskojen seuraavaan tasoon', () => {
    const smith = (armor: number) => started('hard', (v) => { all(v, 'catapult'); Object.assign(v.upgrades, { weapons: 3, armor }); }).filter((t) => t.id === 55).map((t) => t.kind);
    expect(smith(2)).toEqual(['armor']);
    expect(smith(3)).toEqual(['siege']);
  });
  it('ilman jousimiehiä ja katapultteja niiden kehityksiä ei osteta', () => {
    expect(started('hard', (v) => all(v, 'swordsman')).filter((t) => t.kind !== 'weapons' && t.kind !== 'armor')).toEqual([]);
  });
  it('kehitykset loppuvat tason ylärajaan', () => {
    expect(started('easy', (v) => { all(v, 'archer'); v.upgrades = { ...UP, bows: 1, arrows: 1 }; }).filter((t) => t.id === 56)).toEqual([]);
  });
  it('katapulttien vahinkoa kehitetään vasta, kun katapultteja on ja aseet ovat edellä', () => {
    const siege = (weapons: number) => started('hard', (v) => { all(v, 'catapult'); v.upgrades = { ...UP, weapons, armor: 3 }; }).some((t) => t.kind === 'siege');
    expect(siege(3)).toBe(true);
    expect(siege(0)).toBe(false);
  });
});
