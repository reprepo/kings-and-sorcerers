// Tekoäly ja ilmasota (SAARISTO_JA_ILMASOTA.md, luku 8): rocket towerit, Air complex, hävittäjät, pommittajat,
// maihinlasku ja kuninkaan kuljettaminen vaikeustasoittain.
import { describe, expect, it } from 'vitest';
import { airComplexWanted, airProduct, createAir, fleeByAir, foeAir, kingAway, rocketGoal, runAir, towerToRocket, type Air } from '../src/ai/air';
import { createDefence, defend, findThreat } from '../src/ai/defence';
import { SKILLS, type Level } from '../src/ai/levels';
import { createMind, look, type Mind } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { createTraining, runTraining } from '../src/ai/training';
import { createWar, homeTroops } from '../src/ai/war';
import { BUILDINGS, researchesOf } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import { T, TPS, type BuildingKind, type BuildingView, type CommandSpec, type EnemyView, type Game, type GameView, type OwnView, type ProductKind, type UnitKind } from '../src/sim/types';
import { playAis } from './ai-match';

const MIN = 60 * TPS;

/** Oikean ottelun alkunäkymä, jota testi muokkaa, ja paikka, joka vain kirjaa käskyt ja koulutukset. */
function stage(change: (v: GameView) => void): { game: Game; view: GameView; orders: CommandSpec[]; trained: { id: number; kind: ProductKind }[] } {
  const seat = createMatch({ seed: 'ilmanäyttämö', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] }).seat(0);
  const view = structuredClone(seat.view()), orders: CommandSpec[] = [], trained: { id: number; kind: ProductKind }[] = [];
  view.chart.terrain.fill(T.GRASS); view.chart.seenAt.fill(1); view.chartVersion++;
  view.research = researchesOf(view.faction);
  change(view);
  return {
    view, orders, trained,
    game: { ...seat, seed: 'ilmanäyttämö', view: () => view, command: (o) => { orders.push(o); }, train: (id, kind) => { trained.push({ id, kind }); return 'ok'; }, canTrain: () => 'ok', missingFor: () => null },
  };
}
const unit = (v: GameView, id: number, kind: UnitKind, more: Partial<OwnView> = {}): OwnView =>
  ({ ...v.own[0], id, kind, x: v.base.x + 2, y: v.base.y + 2, live: true, state: 'idle', hp: 100, maxHp: 100, job: null, followId: null, queue: [], ...more });
const building = (id: number, kind: BuildingKind, x: number, y: number, more: Partial<BuildingView> = {}): BuildingView => {
  const info = BUILDINGS[kind];
  return { id, kind, x, y, size: info.size, hp: info.hp, maxHp: info.hp, progress: 1, builders: 0, queue: [], ...more };
};
const enemy = (id: number, kind: UnitKind, x: number, y: number): EnemyView => ({ id, kind, x, y, px: x, py: y, hp: 100, maxHp: 100, state: 'moving' });

/** Linnoitettu tukikohta: fortress, saha, seppä, parakki, archer tower ja kuningas. */
function base(v: GameView, minutes: number): void {
  v.tick = minutes * MIN;
  v.resources = { gold: 3000, wood: 3000, foodUsed: 20, foodCap: 150 };
  const bx = Math.floor(v.base.x) - 1, by = Math.floor(v.base.y) - 1;
  v.buildings = [
    building(50, 'fortress', bx, by), building(51, 'lumberMill', bx - 4, by), building(52, 'blacksmith', bx - 4, by + 4),
    building(53, 'barracks', bx + 5, by), building(54, 'archerTower', bx + 2, by + 5),
  ];
  v.own = [unit(v, 1, 'commander', { x: v.base.x, y: v.base.y, hp: 500, maxHp: 500 })];
}
const mind = (s: ReturnType<typeof stage>, level: Level): Mind => createMind(s.game, SKILLS[level], new Dice(`ilma/${level}`));

describe('ilmatorjunta kaikilla tasoilla', () => {
  it('nähty pommittaja saa jokaisen tason päivittämään archer towerin rocket toweriksi, ja ilman lentäviä vain vaikea varautuu', () => {
    for (const level of ['easy', 'normal', 'hard'] as Level[]) {
      const calm = stage((v) => base(v, 12)), m0 = mind(calm, level);
      expect(rocketGoal(m0), level).toBe(0);
      runTraining(m0, createTraining(m0));
      expect(calm.trained.some((t) => t.kind === 'rocketTower'), level).toBe(false);

      const s = stage((v) => { base(v, 12); v.enemies = [enemy(900, 'bomber', v.base.x + 20, v.base.y + 20)]; }), m = mind(s, level);
      expect(foeAir(m).strikers, level).toBe(1);
      expect(towerToRocket(m)?.id, level).toBe(54);
      runTraining(m, createTraining(m));
      expect(s.trained, level).toContainEqual({ id: 54, kind: 'rocketTower' });
    }
    // Vaikea tekee yhden varmuuden vuoksi loppupelissä, muut eivät.
    for (const level of ['easy', 'normal', 'hard'] as Level[]) {
      const s = stage((v) => base(v, 20));
      expect(rocketGoal(mind(s, level)), level).toBe(level === 'hard' ? 1 : 0);
    }
  });

  it('väärennetty piirros lentävistä pelottaa: tekoäly varautuu siihen, mitä se uskoo nähneensä', () => {
    const s = stage((v) => {
      base(v, 12);
      v.chart.marks.set(950, { id: 950, kind: 'flyingWagon', x: 70, y: 70, tick: v.tick - 100 });
    });
    const m = mind(s, 'easy');
    expect(foeAir(m).strikers).toBe(1);
    expect(towerToRocket(m)?.id).toBe(54);
  });

  it('pelkkiä lentäviä vastaan lähtevät vain ilmaan ampuvat, eikä kuningas hyökkää pommittajaa vastaan', () => {
    const s = stage((v) => {
      base(v, 12);
      v.own.push(unit(v, 10, 'swordsman'), unit(v, 11, 'swordsman'), unit(v, 12, 'archer'), unit(v, 13, 'archer'));
      v.enemies = [enemy(900, 'bomber', v.base.x + 6, v.base.y + 3)];
    });
    const m = mind(s, 'hard'), war = createWar(m), home = homeTroops(m, war), threat = findThreat(m, home)!;
    expect(threat.air).toBe(true);
    defend(m, createDefence(), threat, home);
    const sent = s.orders.filter((o) => o.kind === 'attack').flatMap((o) => o.unitIds);
    expect(sent.sort()).toEqual([12, 13]);
    // Hävittäjä ei ole uhka maassa: sitä ei torjuta maajoukoilla.
    const f = stage((v) => { base(v, 12); v.own.push(unit(v, 10, 'swordsman')); v.enemies = [enemy(901, 'fighter', v.base.x + 4, v.base.y)]; });
    const mf = mind(f, 'hard');
    expect(findThreat(mf, homeTroops(mf, createWar(mf)))).toBeNull();
  });
});

describe('ilmajoukot vaikeustasoittain', () => {
  it('helppo ei rakenna Air complexia eikä kouluta ilmajoukkoja, tavallinen ja vaikea rakentavat', () => {
    for (const level of ['easy', 'normal', 'hard'] as Level[]) {
      const s = stage((v) => { base(v, 16); v.enemies = [enemy(900, 'bomber', 70, 70)]; }), m = mind(s, level);
      expect(airComplexWanted(m, 30), level).toBe(level !== 'easy');
      expect(airProduct(m) !== null, level).toBe(level !== 'easy');
    }
    // Ilman nähtyjä lentäviä: vasta, kun talous kestää (airFrom-minuutti).
    expect(airComplexWanted(mind(stage((v) => base(v, 9)), 'normal'), 30)).toBe(false);
    const diggers = (v: GameView): void => { v.own.push(...Array.from({ length: 6 }, (_, i) => unit(v, 200 + i, 'worker', { job: 'gold' }))); };
    expect(airComplexWanted(mind(stage((v) => { base(v, SKILLS.normal.airFrom); diggers(v); }), 'normal'), 30)).toBe(true);
    // Ilman kultatuloja ei rakenneta, ellei vihollisen lentäviä ole nähty.
    expect(airComplexWanted(mind(stage((v) => base(v, SKILLS.normal.airFrom)), 'normal'), 30)).toBe(false);
  });

  it('hävittäjiä tehdään vain nähtyjä lentäviä vastaan, muuten pommittajia; tavallinen tekee kuljetuksen vain pakoa varten', () => {
    const calm = stage((v) => { base(v, 20); v.buildings.push(building(60, 'airComplex', 30, 30)); });
    const mc = mind(calm, 'normal');
    expect(airProduct(mc)?.kind).toBe('bomber');
    const s = stage((v) => { base(v, 20); v.buildings.push(building(60, 'airComplex', 30, 30)); v.enemies = [enemy(900, 'bomber', 70, 70), enemy(901, 'bomber', 71, 70)]; });
    const m = mind(s, 'normal');
    expect(airProduct(m)).toEqual({ kind: 'fighter', urgent: true });
    runTraining(m, createTraining(m));
    expect(s.trained).toContainEqual({ id: 60, kind: 'fighter' });

    // Kun pommittajia on tarpeeksi, tavallinen tekee yhden kuljetuksen kuninkaan pakoa varten, vaikea maihinlaskuihin jo aiemmin.
    const late = (level: Level, minutes: number) => mind(stage((v) => {
      base(v, minutes);
      v.own.push(...Array.from({ length: 5 }, (_, i) => unit(v, 70 + i, 'bomber')));
    }), level);
    expect(airProduct(late('normal', 15))).toBeNull();
    expect(airProduct(late('normal', 19))?.kind).toBe('airTransport');
    expect(airProduct(late('hard', 15))?.kind).toBe('airTransport');
  });

  it('hävittäjät ajavat kodin yllä näkyvän vihollisen lentävän pois, kuljetus ensin', () => {
    const s = stage((v) => {
      base(v, 18);
      v.own.push(unit(v, 20, 'fighter', { hp: 220, maxHp: 220 }), unit(v, 21, 'fighter', { hp: 220, maxHp: 220 }));
      v.enemies = [enemy(900, 'bomber', v.base.x + 8, v.base.y + 6), enemy(901, 'airTransport', v.base.x + 10, v.base.y + 8)];
    });
    const m = mind(s, 'normal');
    runAir(m, createAir(), createWar(m));
    const attack = s.orders.find((o) => o.kind === 'attack');
    expect(attack?.unitIds.sort()).toEqual([20, 21]);
    expect(attack?.targetId).toBe(901);
  });

  it('pommittajat iskevät heikosti suojattuun kohteeseen ja palaavat kotiin, eivätkä lennä rocket towerin alle', () => {
    const raid = (towered: boolean) => {
      const s = stage((v) => {
        base(v, 18);
        v.own.push(unit(v, 30, 'bomber', { hp: 320, maxHp: 320 }), unit(v, 31, 'bomber', { hp: 320, maxHp: 320 }));
        v.enemyBuildings = [
          { id: 800, kind: 'fortress', x: 70, y: 70, size: 3, hp: 2250, maxHp: 2250, progress: 1 },
          { id: 801, kind: 'lumberMill', x: 76, y: 66, size: 2, hp: 500, maxHp: 500, progress: 1 },
          ...(towered ? [{ id: 802, kind: 'rocketTower' as const, x: 74, y: 64, size: 2, hp: 700, maxHp: 700, progress: 1 }] : []),
        ];
      });
      const m = mind(s, 'normal'), a = createAir();
      m.alarm = -1e9;
      runAir(m, a, createWar(m));
      return { s, a, m };
    };
    const open = raid(false);
    const strike = open.s.orders.find((o) => o.kind === 'attack' && o.unitIds.includes(30));
    expect(strike?.returnHome).toBe(true);
    expect(strike?.targetId).toBe(801);
    expect(open.a.raid).not.toBeNull();
    expect(open.m.held.has(30)).toBe(true);
    // Iskussa olevat pommittajat eivät ole sodan käytössä.
    look(open.m);
    expect(open.m.soldiers.some((u) => u.id === 30)).toBe(false);

    const guarded = raid(true);
    expect(guarded.s.orders.find((o) => o.targetId === 801)).toBeUndefined();
  });
});

describe('maihinlasku ja kuninkaan kuljettaminen', () => {
  /** Kotona kuljetus ja parikymmentä sotilasta, vihollisen tukikohta tunnetaan joen takana. */
  const landingStage = () => stage((v) => {
    base(v, 16);
    for (let y = 0; y < 96; y++) for (let x = 44; x < 50; x++) v.chart.terrain[y * 96 + x] = T.WATER; // joki ilman siltaa
    v.chartVersion++;
    v.own.push(unit(v, 40, 'airTransport', { hp: 300, maxHp: 300, cargo: [] }));
    for (let i = 0; i < 20; i++) v.own.push(unit(v, 100 + i, i % 3 === 0 ? 'cavalry' : 'swordsman', { x: v.base.x + 3 + (i % 4), y: v.base.y + 3 + Math.floor(i / 4) }));
    v.enemyBuildings = [{ id: 800, kind: 'fortress', x: 75, y: 75, size: 3, hp: 2250, maxHp: 2250, progress: 1 }];
    v.enemies = Array.from({ length: 5 }, (_, i) => enemy(700 + i, 'worker', 72 + i, 79));
  });

  it('vaikea lastaa joukot ilmakuljetukseen, lentää joen yli ja laskee ne maihin; tavallinen ja helppo eivät', () => {
    for (const level of ['easy', 'normal'] as Level[]) {
      const s = landingStage(), m = mind(s, level), a = createAir();
      m.alarm = -1e9;
      runAir(m, a, createWar(m));
      expect(s.orders.some((o) => o.kind === 'board'), level).toBe(false);
    }
    const s = landingStage(), m = mind(s, 'hard'), a = createAir(), war = createWar(m);
    m.alarm = -1e9;
    runAir(m, a, war);
    const board = s.orders.find((o) => o.kind === 'board')!;
    expect(board.targetId).toBe(40);
    expect(board.unitIds).not.toContain(1); // kuningas ei lähde maihinlaskuun
    expect(board.unitIds.length).toBeGreaterThanOrEqual(7);
    expect(board.then?.[0].kind).toBe('attack');
    expect(a.landing?.phase).toBe('board');
    // Lastatut eivät ole sodan eivätkä puolustuksen käytössä.
    look(m);
    expect(m.soldiers.filter((u) => board.unitIds.includes(u.id))).toEqual([]);

    // Kaikki nousevat kyytiin: kuljetus lähtee ja purkaa joen takana.
    for (const u of s.view.own) if (board.unitIds.includes(u.id)) u.aboard = 40;
    s.view.own.find((u) => u.id === 40)!.cargo = [...board.unitIds];
    s.view.tick += 5 * TPS;
    look(m);
    runAir(m, a, war);
    const fly = s.orders.find((o) => o.unitIds.includes(40) && (o.kind === 'unload' || o.then?.some((q) => q.kind === 'unload')))!;
    const drop = fly.kind === 'unload' ? fly.points[0] : fly.then!.find((q) => q.kind === 'unload')!.points[0];
    expect(drop.x).toBeGreaterThan(50);
    expect(a.landing?.phase).toBe('fly');
    expect(a.landings).toBe(1);
  });

  /** Kuningas kotona häviämässä: vihollisia vieressä, oma kuljetus lähellä. */
  const doomed = (level: Level, escort: boolean, hp = 250) => {
    const s = stage((v) => {
      base(v, 25);
      v.own[0].hp = hp;
      v.own.push(unit(v, 40, 'airTransport', { hp: 300, maxHp: 300, cargo: [], x: v.base.x + 1, y: v.base.y + 1 }));
      if (escort) v.own.push(unit(v, 41, 'fighter', { hp: 220, maxHp: 220 }));
      v.enemies = Array.from({ length: 8 }, (_, i) => enemy(700 + i, 'swordsman', v.base.x + 1 + (i % 3), v.base.y - 1 - Math.floor(i / 3)));
    });
    const m = mind(s, level), a: Air = createAir(), threat = findThreat(m, homeTroops(m, createWar(m)));
    return { s, m, a, flew: fleeByAir(m, a, threat) };
  };

  it('kuningasta kuljetetaan vain pakoon: helppo ei koskaan, tavallinen ilman saattajia, vaikea hävittäjien saattamana', () => {
    expect(doomed('easy', true).flew).toBe(false);

    const normal = doomed('normal', false);
    expect(normal.flew).toBe(true);
    expect(normal.s.orders.find((o) => o.kind === 'board')).toMatchObject({ unitIds: [1], targetId: 40 });

    expect(doomed('hard', false).flew).toBe(false); // ei saattajia, eikä vielä hätätila
    expect(doomed('hard', false, 120).flew).toBe(true); // hätätilassa ilmankin
    const hard = doomed('hard', true);
    expect(hard.flew).toBe(true);
    expect(hard.s.orders.find((o) => o.kind === 'follow')).toMatchObject({ unitIds: [41], targetId: 40 });

    // Kyytiin päästyään kuljetus lentää turvaan, ja maassa kuningas odottaa, kunnes kotona on rauhallista.
    const { s, m, a } = normal;
    s.view.own[0].aboard = 40;
    s.view.tick += 2 * TPS;
    look(m);
    expect(fleeByAir(m, a, null)).toBe(true);
    expect(s.orders.some((o) => o.unitIds.includes(40) && (o.kind === 'unload' || o.then?.some((q) => q.kind === 'unload')))).toBe(true);
    // Kyydissä olevaa kuningasta ei käsketä muualta.
    const before = s.orders.length;
    defend(m, createDefence(), findThreat(m, [])!, []);
    expect(s.orders.slice(before).some((o) => o.unitIds.includes(1))).toBe(false);
    s.view.own[0].aboard = undefined;
    s.view.tick += 20 * TPS;
    look(m);
    expect(fleeByAir(m, a, null)).toBe(false);
    expect(kingAway(a)).toBe(true);
  });

  it('maahinlaskuun ei oteta kuningasta, eikä kuningasta kuljeteta, kun kotona ei ole hätää', () => {
    const s = stage((v) => { base(v, 25); v.own.push(unit(v, 40, 'airTransport', { hp: 300, maxHp: 300, cargo: [] })); });
    const m = mind(s, 'hard'), a = createAir();
    expect(fleeByAir(m, a, findThreat(m, []))).toBe(false);
    expect(s.orders).toEqual([]);
  });
});

describe('ilmasota oikeissa otteluissa', () => {
  const played = (seed: string, level: Level, first: 'brute' | 'noble' = 'brute') => {
    const trace: string[] = [], air = [new Set<UnitKind>(), new Set<UnitKind>()], kingRode = [false, false], landed = [0, 0];
    const aboard = [new Set<number>(), new Set<number>()];
    const r = playAis(seed, [{ faction: first, level }, { faction: first === 'brute' ? 'noble' : 'brute', level }], 24, {
      each: (views) => {
        trace.push(views.map((v) => v.own.map((u) => `${u.id}:${u.kind}:${u.x.toFixed(2)},${u.y.toFixed(2)}:${u.aboard ?? 0}`).join(' ')).join('|'));
        views.forEach((v, p) => {
          for (const u of v.own) {
            if (['fighter', 'bomber', 'airTransport'].includes(u.kind)) air[p].add(u.kind);
            if (u.kind === 'commander' && u.aboard) kingRode[p] = true;
            if (u.aboard) aboard[p].add(u.id);
            else if (aboard[p].delete(u.id) && Math.hypot(u.x - v.base.x, u.y - v.base.y) > 25) landed[p]++;
          }
        });
      },
    });
    return { trace: trace.join('\n'), air, kingRode, landed, ms: r.msPerStep };
  };

  it('vaikea käyttää ilmajoukkoja ja tekee maihinlaskun, ottelu on toistettava ja ajattelu pysyy nopeana', () => {
    // Maihinlasku vaatii kuljetuksen, pommittajan ja kultaa, joten sitä ei nähdä joka ottelussa: tässä Brute laskee maihin
    // (Noble aloittaa; mitta5:ssä ei enää sen jälkeen, kun Puolustaudu alkoi auttaa myös lähellä olevia omia, eikä mitta0:ssa
    // 19.12. faction-kertoimien jälkeen, docs/VAIHE6.md). 20.12. mitta11 → mitta3: sama tapahtuu, mutta ottelu on 17 eikä 24 minuuttia.
    // Tallin jälkeen mitta3 ratkeaa 11 minuutissa ennen ilmajoukkoja, joten takaisin mitta11:een (docs/VAIHE6.md, Talli).
    // Viisaiden tornin jälkeen mitta11:ssä ei nähdä maihinlaskua, mitta0:ssa Noble laskee taas maihin (21 min).
    // Kun hajallaan olevia kaivoksia tuli kaksi lisää, mitta0:ssa Noble aloittaen ei nähdä maihinlaskua, Brute aloittaen Brute laskee maihin.
    // Kun klikattu hyökkäyskohde meni kaiken edelle, Brute aloittaen ei enää, Noble aloittaen taas (10 maihinlaskua). Koeajossa
    // mitta0–11 kummallakin aloittajalla maihinlasku nähtiin 9 ottelussa 24:stä, molemmilta ryhmittymiltä.
    // Kun tekoäly alkoi kutsua kauan kuulumattomia työläisiä takaisin (21.12.), mitta0:ssa Noble aloittaen ei nähdä maihinlaskua; mitta5:ssä
    // Noble laskee maihin ennen ja jälkeen. Samoissa 24 ottelussa maihinlasku nähtiin ennen 10 ja nyt 7 kertaa.
    // 22.12. (tekoälyn viimeinen hyökkäys ja kadonneen vihollisen etsintä): mitta5 ratkeaa ennen ilmajoukkoja, mitta6:ssa ja mitta7:ssä
    // Brute laskee maihin. Siemenillä mitta0–11 maihinlasku nähtiin 3 ottelussa 12:sta.
    // Kun tekoäly lakkasi rakentamasta omiaan umpeen (22.12.), mitta7:ssä ei nähdä maihinlaskua, mutta mitta6:ssa Brute laskee yhä.
    // Kun kuningas alkoi merkitä pimeässä kuolleen viestinviejän haamun kadonneeksi (22.12., FFA h4-f0), mitta5:ssä Noble aloittaen
    // Noble voittaa 12. minuutilla ennen maihinlaskua. mitta6:ssa Brute laskee maihin ennen ja jälkeen. mitta0–11 kummallakin
    // aloittajalla maihinlasku nähtiin ennen ja jälkeen 7 ottelussa 24:stä (docs/VAIHE6.md).
    // Kun tekoäly alkoi ostaa jousien, nuolien ja katapulttien kehityksiä (23.12.), mitta6:ssa ei nähdä maihinlaskua. mitta5:ssä Brute aloittaen
    // Brute laskee maihin ennen ja jälkeen. Samoissa 24 ottelussa maihinlasku nähtiin mainissa (73c4331) 7 ja kehitysten kanssa 6 kertaa.
    const a = played('mitta5', 'hard'), b = played('mitta5', 'hard');
    expect(a.trace === b.trace).toBe(true);
    expect(a.air[0].size + a.air[1].size).toBeGreaterThan(0);
    expect(a.landed[0] + a.landed[1]).toBeGreaterThan(0);
    expect(Math.min(a.ms, b.ms)).toBeLessThan(1);
  }, 600_000);

  it('helppo ei koulutuksessa tee ilmajoukkoja eikä kuljeta kuningasta', () => {
    const e = played('mitta2', 'easy');
    expect(e.air[0].size + e.air[1].size).toBe(0);
    expect(e.kingRode).toEqual([false, false]);
  }, 600_000);
});
