// Tekoäly Saaristossa (SAARISTO_JA_ILMASOTA.md, luku 8): saaret omasta kartasta, telakka ja kuljetuslaivat, uusien saarten
// valtaus, maihinnousu, kuninkaan kuljetus vaikeustasoittain, väärennetty kartta merellä, toistettavuus ja Mantereen koskemattomuus.
import { describe, expect, it } from 'vitest';
import { findThreat } from '../src/ai/defence';
import { createAi, type Level } from '../src/ai/index';
import { isleAt } from '../src/ai/isles';
import { SKILLS } from '../src/ai/levels';
import { createMind, look, type Mind } from '../src/ai/mind';
import { createNaval, fleeBySea, isleNear, navalWants, parted, runNaval, sameIsle, shipyardSpot, type Naval } from '../src/ai/naval';
import { Dice } from '../src/ai/rng';
import { createTraining, runTraining } from '../src/ai/training';
import { createWar, homeTroops } from '../src/ai/war';
import { BUILDINGS } from '../src/sim/data';
import { computeRegions, shoreAt } from '../src/sim/regions';
import { MAP_SIZES, T, TPS, islandAnchors, type CommandSpec, type GameView, type PlayerId, type UnitKind } from '../src/sim/types';
import { playAis } from './ai-match';
import { N, building, enemy, harbour, stage, unit, type Stage } from './ai-stage';

const mind = (s: Stage, level: Level): Mind => createMind(s.game, SKILLS[level], new Dice(`saaristo/${level}`));
const navy = (m: Mind): Naval => createNaval(m, createWar(m));
const boards = (s: Stage): CommandSpec[] => s.orders.filter((o) => o.kind === 'board');

describe('saaret omasta kartasta', () => {
  it('kotisaari, toiset saaret ja vesi erotetaan, ja kaukainen tuntematon on vettä mutta rannan tuntematon maata', () => {
    const s = stage((v) => {
      harbour(v, 5);
      // Salmen keskellä ei ole käyty: se on yli 3 ruudun päässä tunnetusta maasta, joten se on vettä.
      for (let y = 0; y < N; y++) for (let x = 43; x <= 52; x++) v.chart.seenAt[y * N + x] = 0;
      for (let y = 0; y < N; y++) for (let x = 43; x <= 52; x++) v.chart.terrain[y * N + x] = T.UNKNOWN;
    });
    const m = mind(s, 'normal');
    expect(m.isles).not.toBeNull();
    const home = isleAt(m.isles!, m.home), b = isleAt(m.isles!, { x: 20.5, y: 70.5 }), c = isleAt(m.isles!, { x: 19.5, y: 25.5 });
    expect(home).toBeGreaterThan(0);
    expect(new Set([home, b, c]).size).toBe(3);
    expect(m.walk[78 * N + 47]).toBe(T.WATER); // kaukainen tuntematon
    expect(parted(m, m.home, { x: 20.5, y: 70.5 })).toBe(true);
    expect(sameIsle(m, m.home, { x: 60.5, y: 10.5 })).toBe(true);
    // Vedessä oleva piste kuuluu lähimpään saareen, jos ranta on lähellä.
    expect(isleNear(m, { x: 54.5, y: 78.5 })).toBe(home);
    // Vihollinen voi olla millä tahansa muulla aloitussaarella: arvauksia on enemmän kuin vastustajia.
    expect(m.homeSpots).toEqual(islandAnchors(m.start, N, 2).slice(1));
    expect(m.guesses.length).toBeGreaterThan(1);
  });

  it('Mantereella saaria ei ole: kävelykartta on maakartta, eikä mikään ole eri saarella', () => {
    const s = stage(() => {}, 'classic'), m = mind(s, 'hard');
    expect(m.isles).toBeNull();
    expect(m.walk).toBe(m.land);
    expect(parted(m, m.home, { x: 5, y: 5 })).toBe(false);
    expect(sameIsle(m, m.home, { x: 5, y: 5 })).toBe(true);
    const ai = createAi({ seed: 'classic', level: 'hard' });
    for (let i = 0; i < 40; i++) { s.view.tick++; ai.step(s.game); }
    expect(ai.inspect()?.naval).toBeNull();
    expect(s.orders.some((o) => o.kind === 'board')).toBe(false);
  });
});

describe('telakka ja kuljetuslaivat', () => {
  it('jokainen taso rakentaa telakan heti fortressin jälkeen rannalle ja kouluttaa kuljetuslaivan', () => {
    for (const level of ['easy', 'normal', 'hard'] as Level[]) {
      const early = stage((v) => { harbour(v, 6, { yard: false, ship: false }); v.buildings = v.buildings.filter((b) => b.kind !== 'fortress'); v.buildings.push(building(50, 'main', 77, 78)); });
      expect(navalWants(mind(early, level), () => 0), level).toEqual([]);
      const s = stage((v) => harbour(v, 7, { yard: false, ship: false })), m = mind(s, level);
      expect(navalWants(m, () => 0), level).toEqual(['shipyard']);
      const spot = shipyardSpot(m, new Map())!;
      expect(spot, level).not.toBeNull();
      // Rannalla on tilaa: tekoäly rakentaa telakan kokonaan maalle (vesiruutu tuntuu kauemmalta, naval.ts YARD_WET).
      const tiles = [0, 1, 2].flatMap((dy) => [0, 1, 2].map((dx) => m.land[(spot.y + dy) * N + spot.x + dx]));
      expect(tiles.every((t) => t === T.GRASS), level).toBe(true);
      expect(isleAt(m.isles!, { x: spot.x + 1.5, y: spot.y + 1.5 })).toBe(isleAt(m.isles!, m.home));
      expect(m.land[(spot.y + 1) * N + spot.x - 1] === T.WATER || m.land[(spot.y - 1) * N + spot.x + 1] === T.WATER || m.land[(spot.y + 3) * N + spot.x + 1] === T.WATER).toBe(true);

      const y = stage((v) => harbour(v, 8, { ship: false })), my = mind(y, level), ny = navy(my);
      runNaval(my, ny, null);
      runTraining(my, createTraining(my));
      expect(y.trained, level).toContainEqual({ id: 52, kind: 'transportShip' });
    }
    expect(SKILLS.easy.ships).toBeLessThan(SKILLS.normal.ships);
    expect(SKILLS.normal.ships).toBeLessThan(SKILLS.hard.ships);
  });

  it('ahtaalla rannalla telakka ulottuu veteen: yksi rivi maata riittää', () => {
    const m = mind(stage((v) => harbour(v, 7, { yard: false, ship: false })), 'hard');
    // Metsää toiseen riviin rannasta (8-naapuruus): kuivalle telakalle ei ole tilaa, vain rantarivi on ruohoa.
    const wet = (i: number): boolean => m.land[i] === T.WATER || m.land[i] === T.ICE;
    const near = (i: number, f: (j: number) => boolean): boolean => {
      const x = i % N, y = Math.floor(i / N);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const tx = x + dx, ty = y + dy;
        if ((dx || dy) && tx >= 0 && ty >= 0 && tx < N && ty < N && f(ty * N + tx)) return true;
      }
      return false;
    };
    const shore = new Set<number>();
    for (let i = 0; i < N * N; i++) if (m.land[i] === T.GRASS && near(i, wet)) shore.add(i);
    for (let i = 0; i < N * N; i++) if (m.land[i] === T.GRASS && !shore.has(i) && near(i, (j) => shore.has(j))) m.land[i] = T.FOREST;
    const spot = shipyardSpot(m, new Map())!;
    expect(spot).not.toBeNull();
    const tiles = [0, 1, 2].flatMap((dy) => [0, 1, 2].map((dx) => m.land[(spot.y + dy) * N + spot.x + dx]));
    for (const t of tiles) expect([T.GRASS, T.WATER, T.ICE]).toContain(t);
    const land = tiles.filter((t) => t === T.GRASS).length;
    expect(land).toBeGreaterThan(0);
    expect(land).toBeLessThan(9);
    expect(isleAt(m.isles!, { x: spot.x + 1.5, y: spot.y + 1.5 })).toBe(isleAt(m.isles!, m.home));
  });
});

describe('uudet saaret', () => {
  it('valtausten määrä: helppo 1–2, tavallinen 3–4, vaikea niin monta kuin kannattaa', () => {
    const plans = (level: Level): number[] => Array.from({ length: 12 }, (_, i) => {
      const s = stage((v) => harbour(v, 5));
      return createNaval(createMind(s.game, SKILLS[level], new Dice(`suunnitelma${i}`)), createWar(mind(s, level))).plan;
    });
    expect(new Set(plans('easy'))).toEqual(new Set([1, 2]));
    expect(new Set(plans('normal'))).toEqual(new Set([3, 4]));
    expect(Math.min(...plans('hard'))).toBeGreaterThan(10);
  });

  it('työläiset ja vartijat laivaan uuden päärakennuksen rakentajiksi: ensimmäinen saari on jokaisella lähin turvallinen', () => {
    const picks: Record<string, number> = {};
    for (const level of ['easy', 'normal', 'hard'] as Level[]) {
      const s = stage((v) => harbour(v, 9)), m = mind(s, level), nav = navy(m);
      m.foeHomes.splice(0, m.foeHomes.length, { x: 90.5, y: 5.5 });
      runNaval(m, nav, null);
      const b = boards(s);
      expect(b.length, level).toBeGreaterThan(0);
      expect(b.every((o) => o.targetId === 300 && o.returnHome === true), level).toBe(true);
      const riders = b.flatMap((o) => o.unitIds);
      const workers = riders.filter((id) => id >= 100 && id < 200), guards = riders.filter((id) => id >= 200 && id < 300);
      expect(workers.length, level).toBe(SKILLS[level].settlers);
      expect(guards.length, level).toBe(Math.min(4, SKILLS[level].guards));
      const build = b.flatMap((o) => o.then ?? []).find((q) => q.kind === 'build' && q.building === 'main')!;
      expect(build, level).toBeDefined();
      picks[level] = isleAt(m.isles!, { x: build.points[0].x + 1.5, y: build.points[0].y + 1.5 });
      // Kotiin jää työläisiä: talous ei pysähdy.
      expect(10 - workers.length, level).toBeGreaterThanOrEqual(3);
      // Päärakennuksen hinta on varattu, kunnes rakennus on pystyssä.
      expect(m.pledge.gold, level).toBe(BUILDINGS.main.cost.gold);
      expect(nav.voyages[0].kind).toBe('settle');
    }
    const s = stage((v) => harbour(v, 9)), m = mind(s, 'hard');
    const b = isleAt(m.isles!, { x: 20.5, y: 70.5 }), c = isleAt(m.isles!, { x: 19.5, y: 25.5 });
    // Rikas saari on lähes yhtä lähellä vihollista (74) kuin kotia (80). Ennen vaikea valitsi sen, ja kun molemmat lähtivät samalle
    // rikkaalle saarelle, myöhempi seisoi siellä 3–4 minuuttia ilman päärakennusta (docs/VAIHE6.md, Laajentuminen Saaristossa).
    // Ensimmäisen saaren jälkeen vaikea uskaltaa rikkaalle saarelle (tests/ai-settle.test.ts).
    expect(c).toBeGreaterThan(0);
    expect(picks.hard).toBe(b);
    expect(picks.normal).toBe(b);
    expect(picks.easy).toBe(b);
  });

  it('ilman telakkaa tai laivaa ei lähdetä, eikä työläisiä käsketä kävellen toiselle saarelle', () => {
    const s = stage((v) => harbour(v, 9, { ship: false })), m = mind(s, 'hard'), nav = navy(m);
    m.foeHomes.splice(0, m.foeHomes.length, { x: 90.5, y: 5.5 });
    runNaval(m, nav, null);
    expect(boards(s)).toEqual([]);
    // Säästetään silti päärakennukseen: laiva on tulossa.
    expect(m.pledge.gold).toBe(BUILDINGS.main.cost.gold);
    for (const o of s.orders) for (const p of o.points) expect(isleAt(m.isles!, p), JSON.stringify(o)).toBe(isleAt(m.isles!, m.home));
  });
});

describe('kuninkaan kuljetus', () => {
  /** Kuningas rannalla ylivoimaisen vihollisen keskellä, turvasaarella (B) oma valmis päärakennus, laiva lähellä. */
  const siege = (level: Level, escorts: number, hp = 260) => {
    const s = stage((v) => {
      harbour(v, 20, { soldiers: 0 });
      v.buildings.push(building(60, 'main', 18, 68));
      v.own[0] = unit(v, 1, 'commander', { x: 59.5, y: 79.5, hp, maxHp: 500 });
      for (let i = 0; i < escorts; i++) v.own.push(unit(v, 200 + i, 'swordsman', { x: 60.5 + (i % 3), y: 81.5 }));
      v.enemies = Array.from({ length: 14 }, (_, i) => enemy(900 + i, 'swordsman', 61 + (i % 4), 76 + Math.floor(i / 4)));
    });
    const m = mind(s, level), nav = navy(m), threat = findThreat(m, homeTroops(m, nav.war));
    return { s, m, nav, threat, fled: fleeBySea(m, nav, threat) };
  };

  it('helppo ei koskaan kuljeta kuningasta, tavallinen pakenee yksin, vaikea vain saattajien kanssa', () => {
    const easy = siege('easy', 2);
    expect(easy.threat).not.toBeNull();
    expect(easy.fled).toBe(false);
    expect(boards(easy.s)).toEqual([]);

    const normal = siege('normal', 2);
    expect(normal.fled).toBe(true);
    expect(boards(normal.s).flatMap((o) => o.unitIds)).toEqual([1]);
    expect(normal.nav.voyages[0].kind).toBe('flee');

    const hard = siege('hard', 3);
    expect(hard.fled).toBe(true);
    const riders = boards(hard.s).flatMap((o) => o.unitIds).sort((a, b) => a - b);
    expect(riders).toEqual([1, 200, 201, 202]);

    // Vaikea ei lähde ilman saattajia, ellei hätä ole suuri.
    expect(siege('hard', 0).fled).toBe(false);
    expect(siege('hard', 0, 120).fled).toBe(true);
  });

  it('ilman turvasaarta tai laivaa kuningasta ei viedä merelle', () => {
    const s = stage((v) => {
      harbour(v, 20, { soldiers: 0, ship: false });
      v.buildings.push(building(60, 'main', 18, 68));
      v.own[0] = unit(v, 1, 'commander', { x: 59.5, y: 79.5, hp: 200, maxHp: 500 });
      v.enemies = Array.from({ length: 14 }, (_, i) => enemy(900 + i, 'swordsman', 61 + (i % 4), 76 + Math.floor(i / 4)));
    });
    const m = mind(s, 'normal'), nav = navy(m);
    expect(fleeBySea(m, nav, findThreat(m, homeTroops(m, nav.war)))).toBe(false);
    expect(boards(s)).toEqual([]);
  });
});

describe('pimeässä oleva laiva', () => {
  it('ei kelpaa uuteen matkaan: sen tieto on vanha (voi olla upotettu tai paluumatkalla), joten matkustajat jäisivät rantaan', () => {
    // Laiva 301 on kotia lähempänä, mutta pimeässä (live = false): valtausmatka ottaa laiturissa olevan laivan 300.
    const s = stage((v) => {
      harbour(v, 9);
      v.own.push(unit(v, 301, 'transportShip', { x: 60.5, y: 74.5, hp: 400, maxHp: 400, cargo: [], live: false, state: 'moving' }));
    });
    const m = mind(s, 'normal'), nav = navy(m);
    m.foeHomes.splice(0, m.foeHomes.length, { x: 90.5, y: 5.5 });
    runNaval(m, nav, null);
    expect(nav.voyages[0]?.ships).toEqual([300]);
    expect(boards(s).every((o) => o.targetId === 300)).toBe(true);
  });
});

describe('väärennetty kartta merellä', () => {
  it('tekoäly luottaa karttaansa: purku olemattomalle rannalle epäonnistuu, paikka kirjataan epäilyttäväksi ja yritetään toista', () => {
    // Saari B on piirretty karttaan, mutta laiva ei pääse purkamaan (sen kyydissä olevat jäävät laivaan).
    const s = stage((v) => harbour(v, 9)), m = mind(s, 'normal'), nav = navy(m);
    m.foeHomes.splice(0, m.foeHomes.length, { x: 90.5, y: 5.5 });
    runNaval(m, nav, null);
    const voyage = nav.voyages[0];
    expect(voyage.kind).toBe('settle');
    const ship = s.view.own.find((u) => u.id === 300)!;
    // Kaikki nousevat kyytiin.
    for (const id of voyage.riders) { const u = s.view.own.find((o) => o.id === id)!; u.aboard = 300; u.x = ship.x; u.y = ship.y; }
    ship.cargo = [...voyage.riders];
    s.view.tick += TPS; look(m); runNaval(m, nav, null);
    expect(voyage.phase).toBe('sail');
    // Laiva ajaa ensin avomeren välipisteisiin (seaLane) ja purkaa jonossa olevalla askeleella.
    const unloads = (): number => s.orders.filter((o) => o.kind === 'unload' || (o.then ?? []).some((q) => q.kind === 'unload')).length;
    expect(unloads()).toBe(1);
    const drop = voyage.drop[0];
    // Laiva on perillä, mutta lasti on yhä kyydissä ja laiva seisoo.
    Object.assign(ship, { x: drop.x - 1.5, y: drop.y, state: 'idle', live: true });
    for (let i = 0; i < 9; i++) { s.view.tick += TPS; look(m); runNaval(m, nav, null); }
    expect(m.doubts.some((d) => Math.hypot(d.at.x - drop.x, d.at.y - drop.y) < 2)).toBe(true);
    expect(unloads()).toBe(2);
    expect(Math.hypot(voyage.drop[0].x - drop.x, voyage.drop[0].y - drop.y)).toBeGreaterThan(6);
    expect(nav.stats.noShore).toBe(1);
  });
});

describe('Saaristo oikeissa otteluissa', () => {
  it('sama siemen antaa saman ottelun, ajattelu on nopeaa, eikä maajoukkoja käsketä tunnetun veden yli', () => {
    const play = () => {
      const trace: string[] = [];
      let crossings = 0, land = 0;
      const r = playAis('saaritoisto', [{ faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'normal' }], 14, {
        mapKind: 'archipelago', mapSize: MAP_SIZES.large,
        each: (views) => trace.push(views.map((v) => `${v.resources.gold}/${v.resources.wood}/${v.own.map((u) => `${u.id}:${u.x.toFixed(3)},${u.y.toFixed(3)}`).join(' ')}`).join('|')),
        spy: (p, o, v) => {
          // Kävelijän määränpää: sama saari kuin kävelijällä pelaajan oman kartan mukaan (tuntematon lasketaan maaksi).
          if (o.kind !== 'move' && o.kind !== 'attack' && o.kind !== 'gather' && o.kind !== 'build') return;
          const walkers = v.own.filter((u) => o.unitIds.includes(u.id) && u.live && !u.aboard && WALKS.has(u.kind));
          if (walkers.length === 0 || o.points.length === 0) return;
          const r = regions(p, v), goal = o.points[o.points.length - 1];
          for (const u of walkers) { land++; if (shoreAt(r, u) !== 0 && shoreAt(r, goal) !== 0 && shoreAt(r, u) !== shoreAt(r, goal)) crossings++; }
        },
      });
      return { trace: trace.join('\n'), ms: r.msPerStep, crossings, land };
    };
    const a = play(), b = play();
    expect(a.trace === b.trace).toBe(true);
    expect(Math.min(a.ms, b.ms)).toBeLessThan(1);
    expect(a.land).toBeGreaterThan(100);
    expect(a.crossings).toBe(0);
  }, 600_000);

  it('vaikea valtaa saaria, rakentaa laivoja ja ratkaisee ottelun maihinnousulla kuninkaan kuolemaan', () => {
    const r = playAis(WIN.seed, [{ faction: 'noble', level: 'hard' }, { faction: 'brute', level: 'easy' }], 45, { mapKind: 'archipelago', mapSize: MAP_SIZES.large });
    expect(r.winner).toBe(0);
    expect(r.minutes).toBeGreaterThan(12);
    const hard = r.ais[0].inspect()!.naval!, easy = r.ais[1].inspect()!.naval!;
    expect(hard.landings).toBeGreaterThan(0);
    expect(hard.settled).toBeGreaterThan(0);
    expect(SKILLS.easy.isles).toContain(easy.plan);
    // Hävinnyt kuningas kuoli: ottelu ei päättynyt aikarajaan.
    expect(r.match.over).toBe(true);
    expect(r.match.seat(1 as PlayerId).view().result).toBe('lost');
  }, 900_000); // yksin noin 55 s, mutta koko sarjan kuormassa yli 120 s

  it('tavallinen–tavallinen ratkeaa: maihinnousu lähtee kaikilla laivoillaan ja pääsee perille', () => {
    // Ennen pimeässä olevia laivoja valittiin maihinnousuun, ja aalto lähti kolmanneksen kokoisena; saari0..11 ratkesi 2/12
    // (docs/VAIHE6.md, Saariston maihinnousut). Ensin saari0 (Noble voitti 23. minuutilla). Kun mainiin tulivat autolautta ja
    // työläisten hyökkäys (fc6a037), saari0 jäi ratkaisematta sekä mainissa että tässä; saari0..11 ratkesi mainissa 5/12 ja
    // tässä 4/12. saari7 (Noble aloittaa) ratkeaa molemmissa: tässä Brute voittaa 27. minuutilla.
    // Bugijahdin yhdistämisen jälkeen (22.12.) saari7 jää ratkaisematta, mutta saari0..11 ratkesi 5/12. saari11 (Noble aloittaa)
    // ratkeaa 27. minuutilla. Saariston maihinnousut 2 (22.12.): saari0..11 ratkesi 12/12 (ennen 4/12), mutta saari11 vasta
    // 43. minuutilla. saari7 (Noble aloittaa) ratkeaa nyt 29. minuutilla: Noble voittaa.
    // Kun Saaristoon tuli noin 1,5-kertaisesti saaria (23.12.), saari7 ratkeaa vasta 48,2 minuutissa (Brute voittaa). Tavallisen tason
    // ottelut pitenivät uudella kartalla keskimäärin 7–8 minuuttia (docs/VAIHE6.md, Saaristoon lisää saaria), joten raja nousi 35 → 60 min.
    const r = playAis(EVEN.seed, [{ faction: 'noble', level: 'normal' }, { faction: 'brute', level: 'normal' }], 60, { mapKind: 'archipelago', mapSize: MAP_SIZES.large });
    expect(r.winner).not.toBeNull();
    expect(r.match.over).toBe(true);
    expect(r.ais.some((ai) => ai.inspect()!.naval!.landings > 0)).toBe(true);
  }, 900_000);
});

const WIN = { seed: 'saarivoitto7' }; // saarivoitto: tallin jälkeen voitto vasta 31. minuutilla (docs/VAIHE6.md, Talli), 22.12. 23.–33. minuutilla
const EVEN = { seed: 'saari7' };
const WALKS = new Set<UnitKind>(['worker', 'swordsman', 'spearman', 'archer', 'cavalry', 'giant', 'catapult', 'sorcerer', 'commander', 'minicommander', 'mole', 'decoy']);
const regionCache = new Map<number, { version: number; r: ReturnType<typeof computeRegions> }>();
function regions(p: number, v: GameView): ReturnType<typeof computeRegions> {
  const old = regionCache.get(p);
  if (old && old.version === v.chartVersion) return old.r;
  // Tuntematon lasketaan maaksi: vain tunnettu vesi erottaa saaret.
  const t = Uint8Array.from(v.chart.terrain, (k) => (k === T.UNKNOWN ? T.GRASS : k));
  const r = computeRegions(t);
  regionCache.set(p, { version: v.chartVersion, r });
  return r;
}
