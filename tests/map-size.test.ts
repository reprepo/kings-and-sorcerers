import { NO_UPGRADES } from '../src/sim/data';
import { describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { commandUnits } from '../src/sim/belief';
import { lieEntriesOf, liesOf } from '../src/sim/envoy';
import { createGame, createMatch, createShowcase } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { centreOf } from '../src/sim/places';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import {
  MAP_SIZES, T, TPS, idx, passable, spawnAnchors,
  type BuildingView, type GameView, type HitView, type MapSizeKey, type Vec,
} from '../src/sim/types';
import { nearestResource, placementTile } from '../src/ui/economy';
import { clampToMap } from '../src/ui/logic';
import { clampFocus, pickFocus } from '../src/ui/showcase';

const SIZE_KEYS: MapSizeKey[] = ['small', 'medium', 'large', 'huge', 'massive'];
const ALL_SIZES = SIZE_KEYS.map((k) => MAP_SIZES[k]);

describe('MAP_SIZES', () => {
  it('määrittelee viisi karttakokoa oikeilla pinta-ala- ja sivusuhteilla', () => {
    expect(MAP_SIZES).toEqual({
      small: 72,
      medium: 96,
      large: 166,
      huge: 192,
      massive: 288,
    });
    const largeRatio = (MAP_SIZES.large * MAP_SIZES.large) / (MAP_SIZES.medium * MAP_SIZES.medium);
    const hugeRatio = (MAP_SIZES.huge * MAP_SIZES.huge) / (MAP_SIZES.medium * MAP_SIZES.medium);
    expect(Math.abs(largeRatio - 3)).toBeLessThan(0.02);
    expect(hugeRatio).toBe(4);
    expect(MAP_SIZES.massive).toBe(MAP_SIZES.medium * 3);
  });
});

describe('generateMap eri karttakoilla', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => `ms-${i + 1}`);
  const cache = new Map<string, ReturnType<typeof generateMap>>();
  const getMap = (seed: string, teams: boolean, size: number): ReturnType<typeof generateMap> => {
    const k = `${teams ? 1 : 0}:${size}:${seed}`;
    let m = cache.get(k);
    if (!m) { m = generateMap(seed, teams, size); cache.set(k, m); }
    return m;
  };

  for (const teams of [false, true]) {
    const mode = teams ? '2v2' : '1v1';

    it(`${mode}: maaston koko N*N, tukikohdat turvallisesti kartalla, kaivokset rajoissa ja deterministisyys`, () => {
      for (const size of ALL_SIZES) {
        const minEdge = teams && size < 96 ? Math.min(10, Math.round(10 * (size / 96))) : 10;
        for (const seed of seeds) {
          const map = getMap(seed, teams, size);
          expect(map.terrain.length).toBe(size * size);

          const bases: Vec[] = teams
            ? (expect(map.teamBases).toBeDefined(), [...map.teamBases!])
            : [map.playerBase, map.enemyBase];

          for (const b of bases) {
            expect(b.x).toBeGreaterThanOrEqual(minEdge);
            expect(b.y).toBeGreaterThanOrEqual(minEdge);
            expect(b.x).toBeLessThanOrEqual(size - minEdge);
            expect(b.y).toBeLessThanOrEqual(size - minEdge);
          }

          expect(map.mines.length).toBeGreaterThanOrEqual(teams ? 8 : 6);
          if (size === MAP_SIZES.massive) {
            expect(map.mines.length).toBeGreaterThanOrEqual(27);
            expect(map.mines.length).toBeLessThanOrEqual(40);
          }
          expect(map.sites.length).toBeGreaterThanOrEqual(3);
          expect(map.sites.filter((s) => s.real).length).toBeGreaterThanOrEqual(2);
          expect(map.sites.filter((s) => !s.real).length).toBeGreaterThanOrEqual(1);
          for (const m of map.mines) {
            expect(m.x).toBeGreaterThanOrEqual(0);
            expect(m.y).toBeGreaterThanOrEqual(0);
            expect(m.x + 1).toBeLessThan(size);
            expect(m.y + 1).toBeLessThan(size);
            for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
              expect(map.terrain[idx(m.x + dx, m.y + dy, size)]).toBe(T.MINE);
            }
          }
        }

        // Deterministisyys samalla seedillä
        const a = getMap(seeds[0]!, teams, size);
        const b = generateMap(seeds[0]!, teams, size);
        expect(a).toEqual(b);
      }
    }, 60_000); // yksinään noin 5 s, mutta koko sarjan rinnalla moninkertaisesti

    it(`${mode}: kaivosten keskimääräinen määrä kasvaa koon mukana ja massiivisella on 27–40 kaivosta`, () => {
      const counts = (size: number): number[] => seeds.map((seed) => getMap(seed, teams, size).mines.length);
      const avg = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
      const smallC = counts(MAP_SIZES.small);
      const mediumC = counts(MAP_SIZES.medium);
      const largeC = counts(MAP_SIZES.large);
      const hugeC = counts(MAP_SIZES.huge);
      const massiveC = counts(MAP_SIZES.massive);
      expect(avg(massiveC)).toBeGreaterThan(avg(hugeC));
      expect(avg(hugeC)).toBeGreaterThan(avg(largeC));
      expect(avg(largeC)).toBeGreaterThan(avg(mediumC));
      expect(avg(mediumC)).toBeGreaterThan(avg(smallC));
      expect(new Set(massiveC).size).toBeGreaterThan(1);
    });

    it(`${mode}: suurilla kartoilla on kapeita yhden ruudun polkuja metsien tai vuorten läpi`, () => {
      const countCorridors = (terrain: Uint8Array, N: number): number => {
        const wild = (k: number): boolean => k === T.FOREST || k === T.MOUNTAIN;
        let n = 0;
        for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) {
          const i = idx(x, y, N);
          if (terrain[i] !== T.GRASS) continue;
          const l = terrain[i - 1], r = terrain[i + 1], u = terrain[i - N], d = terrain[i + N];
          if ((wild(l) && wild(r) && !wild(u) && !wild(d)) || (wild(u) && wild(d) && !wild(l) && !wild(r))) n++;
        }
        return n;
      };
      for (const size of [MAP_SIZES.large, MAP_SIZES.huge, MAP_SIZES.massive]) {
        let total = 0;
        for (const seed of seeds.slice(0, 6)) total += countCorridors(getMap(seed, teams, size).terrain, size);
        expect(total / 6).toBeGreaterThan(10);
      }
    });

    it(`${mode}: hyvin suurten ja massiivisten karttojen keskellä on aina saavutettava 3×3 iso kultakaivos (20 000 kultaa, 8 työläistä) ja tilaa päärakennukselle`, () => {
      for (const size of [MAP_SIZES.small, MAP_SIZES.medium, MAP_SIZES.large]) {
        for (const seed of seeds.slice(0, 4)) {
          expect(getMap(seed, teams, size).mines.some((m) => m.big)).toBe(false);
        }
      }

      const floodReach = (terrain: Uint8Array, N: number, start: Vec): Uint8Array => {
        const seen = new Uint8Array(N * N);
        const bx = Math.floor(start.x), by = Math.floor(start.y);
        let s = idx(bx, by, N);
        for (const [dx, dy] of [[0, 0], [0, 2], [2, 0], [-2, 0], [0, -2]] as const) {
          if (passable(terrain[idx(bx + dx, by + dy, N)])) { s = idx(bx + dx, by + dy, N); break; }
        }
        const q = [s]; seen[s] = 1;
        for (let k = 0; k < q.length; k++) {
          const i = q[k], x = i % N, y = (i / N) | 0;
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
            if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
            const j = ny * N + nx;
            if (!seen[j] && passable(terrain[j])) { seen[j] = 1; q.push(j); }
          }
        }
        return seen;
      };

      const isOnIsland = (map: ReturnType<typeof generateMap>, N: number, mx: number, my: number): boolean => {
        const noBridges = map.terrain.slice();
        for (const s of map.sites) for (const t of s.tiles) noBridges[t] = T.WATER;
        const start = idx(mx - 1, my, N);
        const seen = new Uint8Array(N * N);
        const q = [start]; seen[start] = 1;
        for (let k = 0; k < q.length; k++) {
          const i = q[k], x = i % N, y = (i / N) | 0;
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
            if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
            const j = ny * N + nx;
            if (!seen[j] && noBridges[j] !== T.WATER) { seen[j] = 1; q.push(j); }
          }
        }
        return q.length < 1800;
      };

      let islandCount = 0, dryCount = 0;
      for (const size of [MAP_SIZES.huge, MAP_SIZES.massive]) {
        for (const seed of seeds) {
          const map = getMap(seed, teams, size);
          const bigs = map.mines.filter((m) => m.big);
          expect(bigs).toHaveLength(1);
          const big = bigs[0]!;
          expect(big.size).toBe(3);
          expect(big.gold).toBe(20000);
          expect(big.maxWorkers).toBe(8);
          const cx = big.x + 1.5, cy = big.y + 1.5;
          expect(Math.hypot(cx - size / 2, cy - size / 2)).toBeLessThanOrEqual(10);

          const reach = floodReach(map.terrain, size, map.playerBase);
          for (let dy = -1; dy <= 3; dy++) for (let dx = -1; dx <= 3; dx++) {
            const t = idx(big.x + dx, big.y + dy, size);
            if (dx >= 0 && dy >= 0 && dx < 3 && dy < 3) expect(map.terrain[t]).toBe(T.MINE);
            else {
              expect(map.terrain[t]).toBe(T.GRASS);
              expect(reach[t]).toBe(1);
            }
          }

          // Päärakennus (3×3) mahtuu aina ison kaivoksen viereen (myös saarella).
          let fitsMain = false;
          for (let y = big.y - 6; y <= big.y + 6 && !fitsMain; y++) {
            for (let x = big.x - 6; x <= big.x + 6 && !fitsMain; x++) {
              if (Math.hypot(x + 1.5 - cx, y + 1.5 - cy) > 8.5) continue;
              let ok = true;
              for (let dy = 0; dy < 3 && ok; dy++) for (let dx = 0; dx < 3 && ok; dx++) {
                const t = idx(x + dx, y + dy, size);
                if (map.terrain[t] !== T.GRASS || !reach[t]) ok = false;
              }
              if (ok) fitsMain = true;
            }
          }
          expect(fitsMain).toBe(true);

          if (isOnIsland(map, size, big.x, big.y)) islandCount++; else dryCount++;
        }
      }
      // Sekä jokisaaren että kuivan maan tapaus syntyvät luonnollisesti eri siemenillä.
      expect(islandCount).toBeGreaterThan(0);
      expect(dryCount).toBeGreaterThan(0);
    }, 60_000); // yksinään noin 5 s, mutta koko sarjan rinnalla moninkertaisesti
  }
});

describe('AI vs. AI -ottelut kaikilla karttakoilla (288 -> 72 -> 192 -> 166 -> 96)', () => {
  const switchOrder = [MAP_SIZES.massive, MAP_SIZES.small, MAP_SIZES.huge, MAP_SIZES.large, MAP_SIZES.medium];

  it('createShowcase + createAi toimii kokovaihdoissa ilman puskurivirheitä', () => {
    for (const size of switchOrder) {
      const seed = `show-${size}`;
      const match = createShowcase({
        seed,
        mapSize: size,
        forgedStart: false,
        players: [
          { faction: 'brute', team: 0, control: 'seat' },
          { faction: 'noble', team: 1, control: 'seat' },
        ],
      });
      const seat0 = match.seat(0);
      const seat1 = match.seat(1);
      const ai0 = createAi({ seed: `${seed}/0`, level: 'normal' });
      const ai1 = createAi({ seed: `${seed}/1`, level: 'normal' });

      const v0Start = seat0.view();
      expect(v0Start.mapSize).toBe(size);
      expect(v0Start.liveTerrain.length).toBe(size * size);
      expect(v0Start.chart.terrain.length).toBe(size * size);
      expect(v0Start.chart.seenAt.length).toBe(size * size);

      const omniStart = match.omniscientView(0);
      expect(omniStart.mapSize).toBe(size);
      expect(omniStart.liveTerrain.length).toBe(size * size);

      let sawMove = false;
      for (let t = 0; t < 700; t++) {
        if (match.over) break;
        ai0.step(seat0);
        ai1.step(seat1);
        match.step();
        if (!sawMove && t % 20 === 0) {
          const ov = match.omniscientView(0);
          if (
            ov.own.some((u) => u.x !== u.px || u.y !== u.py)
            || ov.enemies.some((u) => u.x !== u.px || u.y !== u.py)
          ) {
            sawMove = true;
          }
        }
      }

      const v0End = seat0.view();
      const omniEnd = match.omniscientView(0);
      expect(v0End.mapSize).toBe(size);
      expect(v0End.liveTerrain.length).toBe(size * size);
      expect(omniEnd.mapSize).toBe(size);
      expect(omniEnd.liveTerrain.length).toBe(size * size);
      expect(sawMove).toBe(true);
      expect(omniEnd.buildings.length).toBeGreaterThan(0);
      expect(omniEnd.enemyBuildings.length).toBeGreaterThan(0);

      for (const u of [...omniEnd.own, ...omniEnd.enemies]) {
        expect(u.x).toBeGreaterThanOrEqual(0);
        expect(u.y).toBeGreaterThanOrEqual(0);
        expect(u.x).toBeLessThanOrEqual(size);
        expect(u.y).toBeLessThanOrEqual(size);
      }

      if (!match.over) {
        match.resign(1);
        match.step();
      }
      expect(match.over).toBe(true);
      const rev = seat0.reveal();
      expect(rev.mapSize).toBe(size);
      expect(rev.terrain.length).toBe(size * size);
    }
  });

  it('createMatch + createAi toimii kokovaihdoissa 288 -> 72 -> 192 -> 166 -> 96', () => {
    for (const size of switchOrder) {
      const seed = `match-${size}`;
      const match = createMatch({
        seed,
        mapSize: size,
        players: [
          { faction: 'noble', team: 0, control: 'seat' },
          { faction: 'brute', team: 1, control: 'seat' },
        ],
      });
      const seat0 = match.seat(0);
      const seat1 = match.seat(1);
      const ai0 = createAi({ seed: `${seed}/0`, level: 'normal' });
      const ai1 = createAi({ seed: `${seed}/1`, level: 'normal' });

      const startPos0 = new Map(seat0.view().own.map((u) => [u.id, { x: u.x, y: u.y }]));
      const startPos1 = new Map(seat1.view().own.map((u) => [u.id, { x: u.x, y: u.y }]));

      for (let t = 0; t < 650; t++) {
        if (match.over) break;
        ai0.step(seat0);
        ai1.step(seat1);
        match.step();
      }

      const v0 = seat0.view();
      const v1 = seat1.view();
      expect(v0.mapSize).toBe(size);
      expect(v1.mapSize).toBe(size);
      expect(v0.liveTerrain.length).toBe(size * size);
      expect(v1.liveTerrain.length).toBe(size * size);
      expect(v0.buildings.length).toBeGreaterThan(0);
      expect(v1.buildings.length).toBeGreaterThan(0);
      const moved = (own: GameView['own'], startPos: Map<number, Vec>): boolean => own.some((u) => {
        const s = startPos.get(u.id);
        return s ? Math.hypot(u.x - s.x, u.y - s.y) > 0.5 : true;
      });
      expect(moved(v0.own, startPos0) || v0.own.length > 1 || moved(v1.own, startPos1)).toBe(true);

      if (!match.over) {
        match.resign(0);
        match.step();
      }
      expect(match.over).toBe(true);
      const rev = seat0.reveal();
      expect(rev.mapSize).toBe(size);
      expect(rev.terrain.length).toBe(size * size);
    }
  });
});

describe('createGame harjoitustilassa eri karttakoilla', () => {
  it('createGame(seed, brute, 288) ja createGame(seed, noble, 72)', () => {
    const cases = [
      { seed: 'prac-massive', faction: 'brute' as const, size: MAP_SIZES.massive },
      { seed: 'prac-small', faction: 'noble' as const, size: MAP_SIZES.small },
    ];
    for (const { seed, faction, size } of cases) {
      const game = createGame(seed, faction, size);
      const v0 = game.view();
      expect(v0.faction).toBe(faction);
      expect(v0.mapSize).toBe(size);
      expect(v0.liveTerrain.length).toBe(size * size);
      expect(v0.chart.terrain.length).toBe(size * size);
      expect(v0.chart.seenAt.length).toBe(size * size);
      expect(v0.commander.x).toBeGreaterThanOrEqual(0);
      expect(v0.commander.x).toBeLessThanOrEqual(size);
      expect(v0.commander.y).toBeGreaterThanOrEqual(0);
      expect(v0.commander.y).toBeLessThanOrEqual(size);

      const commander = v0.own.find((u) => u.kind === 'commander');
      expect(commander).toBeDefined();
      const target = { x: size / 2, y: size / 2 };
      const planned = game.planRoute([commander!.id], [target]);
      expect(planned.length).toBeGreaterThan(0);
      game.command({ unitIds: [commander!.id], kind: 'move', points: [target] });

      for (let i = 0; i < 60; i++) game.step();
      const v1 = game.view();
      expect(v1.tick).toBe(60);
      expect(v1.mapSize).toBe(size);
      expect(v1.liveTerrain.length).toBe(size * size);
      expect(Math.hypot(v1.commander.x - v0.commander.x, v1.commander.y - v0.commander.y)).toBeGreaterThan(1);
    }
  });
});

describe('UI-apufunktiot mukautetuilla karttakoilla (72, 192 ja 288)', () => {
  it('placementTile rajaa rakennuksen vasemman yläkulman kartan koon mukaan', () => {
    for (const size of [MAP_SIZES.small, MAP_SIZES.huge, MAP_SIZES.massive]) {
      expect(placementTile('main', { x: -5, y: -5 }, size)).toEqual({ x: 0, y: 0 });
      expect(placementTile('main', { x: size + 10, y: size + 10 }, size)).toEqual({ x: size - 3, y: size - 3 });
      expect(placementTile('farm', { x: size + 5, y: size + 5 }, size)).toEqual({ x: size - 2, y: size - 2 });
      expect(placementTile('wall', { x: size + 5, y: size + 5 }, size)).toEqual({ x: size - 1, y: size - 1 });
    }
    expect(placementTile('main', { x: 260.5, y: 270.5 }, MAP_SIZES.massive)).toEqual({ x: 259, y: 269 });
  });

  it('clampToMap rajaa pisteet välille [0.5, mapSize - 0.5]', () => {
    for (const size of [MAP_SIZES.small, MAP_SIZES.huge, MAP_SIZES.massive]) {
      expect(clampToMap({ x: -10, y: 0 }, size)).toEqual({ x: 0.5, y: 0.5 });
      expect(clampToMap({ x: size + 10, y: size }, size)).toEqual({ x: size - 0.5, y: size - 0.5 });
      expect(clampToMap({ x: size - 2, y: 12 }, size)).toEqual({ x: size - 2, y: 12 });
    }
  });

  it('nearestResource löytää kaivoksen ja metsän 72×72 ja 288×288 kartoilta', () => {
    // 288×288: resurssit kaukana oikeassa alakulmassa (> 200)
    const big = MAP_SIZES.massive;
    const bigTerrain = new Uint8Array(big * big); // GRASS
    bigTerrain[idx(264, 260, big)] = T.FOREST;
    bigTerrain[idx(268, 268, big)] = T.MINE;
    const bigKnown = {
      mapSize: big,
      chart: { terrain: bigTerrain, seenAt: new Int32Array(big * big), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() },
      lights: [],
      liveTerrain: new Uint8Array(big * big).fill(T.UNKNOWN),
    };
    expect(nearestResource(bigKnown, { x: 260.5, y: 260.5 }, 'wood')).toEqual({ x: 264.5, y: 260.5 });
    expect(nearestResource(bigKnown, { x: 266.5, y: 268.5 }, 'gold')).toEqual({ x: 268.5, y: 268.5 });

    // 72×72: kartan sisällä löytyy, kartan ulkopuolelta palauttaa null
    const small = MAP_SIZES.small;
    const smallTerrain = new Uint8Array(small * small);
    smallTerrain[idx(66, 65, small)] = T.FOREST;
    smallTerrain[idx(68, 68, small)] = T.MINE;
    const smallKnown = {
      chart: { terrain: smallTerrain, seenAt: new Int32Array(small * small), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() },
      lights: [],
      liveTerrain: new Uint8Array(small * small).fill(T.UNKNOWN),
    };
    expect(nearestResource(smallKnown, { x: 64.5, y: 65.5 }, 'wood')).toEqual({ x: 66.5, y: 65.5 });
    expect(nearestResource(smallKnown, { x: 67.5, y: 68.5 }, 'gold')).toEqual({ x: 68.5, y: 68.5 });
    expect(nearestResource(smallKnown, { x: 80, y: 80 }, 'gold')).toBeNull();
  });

  it('clampFocus ja pickFocus kunnioittavat karttakokoa 72, 192 ja 288', () => {
    expect(clampFocus({ x: 0, y: 100 }, MAP_SIZES.small)).toEqual({ x: 8, y: MAP_SIZES.small - 8 });
    expect(clampFocus({ x: Number.NaN, y: Number.POSITIVE_INFINITY }, MAP_SIZES.small)).toEqual({ x: 36, y: 36 });

    expect(clampFocus({ x: 180, y: 200 }, MAP_SIZES.huge)).toEqual({ x: 180, y: MAP_SIZES.huge - 8 });
    expect(clampFocus({ x: Number.NaN, y: Number.NEGATIVE_INFINITY }, MAP_SIZES.huge)).toEqual({ x: 96, y: 96 });

    expect(clampFocus({ x: 270, y: 300 }, MAP_SIZES.massive)).toEqual({ x: 270, y: MAP_SIZES.massive - 8 });
    expect(clampFocus({ x: Number.NaN, y: Number.NEGATIVE_INFINITY }, MAP_SIZES.massive)).toEqual({ x: 144, y: 144 });

    const makeEmptyView = (size: number, o: Partial<GameView> = {}): GameView => {
      const terrain = new Uint8Array(size * size);
      return {
        tick: 100, mapSize: size, result: null, base: { x: 20, y: 20 }, faction: 'brute', enemyFaction: 'noble',
        resources: { gold: 400, wood: 200, foodUsed: 0, foodCap: 10 },
        upgrades: { ...NO_UPGRADES },
        buildings: [], mines: [], commander: { x: 20, y: 20 }, commandAreas: [],
        chart: { terrain, seenAt: new Int32Array(size * size), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() },
        chartVersion: 1, lights: [], liveTerrain: terrain, liveTerrainVersion: 1,
        own: [], ally: null, allyUnits: [], allyBuildings: [], spectating: false,
        enemies: [], enemyBuildings: [], trails: [], pending: [], routes: [], log: [], hits: [],
        ...o,
      };
    };

    const farHit: HitView = { kind: 'cannon', from: { x: 262, y: 264 }, to: { x: 264, y: 266 }, splash: 2 };
    const massiveView = makeEmptyView(MAP_SIZES.massive, { hits: [farHit] });
    const massiveFocus = pickFocus(massiveView, 'full');
    expect(massiveFocus.x).toBeCloseTo(263, 1);
    expect(massiveFocus.y).toBeCloseTo(265, 1);

    // Myös silloin kun mapSize puuttuu näkymästä, pickFocus päättelee sen chart.terrain-taulukosta
    const massiveInferred: GameView = { ...massiveView, mapSize: undefined };
    expect(pickFocus(massiveInferred, 'full')).toEqual(massiveFocus);

    const edgeBuilding: BuildingView = {
      id: 1, kind: 'main', x: 66, y: 66, size: 3, hp: 300, maxHp: 300, progress: 1, builders: 0, queue: [],
    };
    const smallView = makeEmptyView(MAP_SIZES.small, { buildings: [edgeBuilding] });
    expect(pickFocus(smallView, 'full')).toEqual({ x: MAP_SIZES.small - 8, y: MAP_SIZES.small - 8 });
  });
});

describe('aloituspaikat karttakoon mukaan ja pyörteiden sumu', () => {
  const nearestAnchor = (p: Vec, anchors: readonly Vec[]): number => {
    let best = 0, bestD = Infinity;
    anchors.forEach((a, i) => {
      const d = Math.hypot(p.x - a.x, p.y - a.y);
      if (d < bestD) { bestD = d; best = i; }
    });
    expect(bestD).toBeLessThanOrEqual(4);
    return best;
  };

  it('small ja medium käyttävät vain 4 kulmaa; large ja huge käyttävät kaikkia 8 ankkuria ja sallivat vierekkäiset spawnit', () => {
    for (const size of [MAP_SIZES.small, MAP_SIZES.medium]) {
      const anchors = spawnAnchors(size);
      expect(anchors).toHaveLength(4);
      const used = new Set<number>();
      for (let i = 0; i < 60 && (i < 16 || used.size < 4); i++) {
        const map = generateMap(`anchor-${i}`, false, size);
        const a = nearestAnchor(map.playerBase, anchors);
        const b = nearestAnchor(map.enemyBase, anchors);
        expect(a).not.toBe(b);
        used.add(a); used.add(b);
      }
      expect(used.size).toBe(4);
    }

    for (const size of [MAP_SIZES.large, MAP_SIZES.huge]) {
      const anchors = spawnAnchors(size);
      expect(anchors).toHaveLength(8);
      const used = new Set<number>();
      let adjacentCornerEdge = 0;
      for (let i = 0; i < 80 && (i < 20 || used.size < 8 || adjacentCornerEdge === 0); i++) {
        const map = generateMap(`anchor-${i}`, false, size);
        const a = nearestAnchor(map.playerBase, anchors);
        const b = nearestAnchor(map.enemyBase, anchors);
        expect(a).not.toBe(b);
        used.add(a); used.add(b);
        const step = Math.min((a - b + 8) % 8, (b - a + 8) % 8);
        if (step === 1) adjacentCornerEdge++;
      }
      expect(used.size).toBe(8);
      expect(adjacentCornerEdge).toBeGreaterThan(0);
    }
  }, 20_000);

  it('pyörteet pysyvät piilossa sumussa kunnes ne nähdään, ja näkyvät omniscient- ja reveal-näkymissä', () => {
    let seed = '';
    let map = generateMap('wh-0', false, MAP_SIZES.medium);
    for (let i = 0; i < 60; i++) {
      const s = `wh-${i}`;
      const m = generateMap(s, false, MAP_SIZES.medium);
      if (m.whirlpools.length > 0) { seed = s; map = m; break; }
    }
    expect(seed).not.toBe('');

    const match = createShowcase({
      seed,
      mapSize: MAP_SIZES.medium,
      forgedStart: false,
      players: [
        { faction: 'brute', team: 0, control: 'seat' },
        { faction: 'noble', team: 1, control: 'seat' },
      ],
    });
    const seat0 = match.seat(0);

    // Kaikkinäkevä näkymä näyttää heti kaikki pyörteet, pelaajan näkymä ei näe sumussa olevia.
    expect(match.omniscientView(0).whirlpools).toEqual(map.whirlpools);
    expect(seat0.view().whirlpools).toEqual([]);

    // Etsitään kuljettava rantaruutu lähimpänä ensimmäistä pyörrettä ja käsketään kuningas sinne.
    const targetWp = map.whirlpools[0]!;
    const N = MAP_SIZES.medium;
    let shore: Vec = map.playerBase, bestD = Infinity;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (!passable(map.terrain[idx(x, y, N)])) continue;
        const p = { x: x + 0.5, y: y + 0.5 };
        const d = Math.hypot(p.x - targetWp.x, p.y - targetWp.y);
        if (d < bestD) { bestD = d; shore = p; }
      }
    }

    const king = seat0.view().own.find((u) => u.kind === 'commander')!;
    seat0.command({ unitIds: [king.id], kind: 'move', points: [shore] });

    for (let t = 0; t < 1500 && (seat0.view().whirlpools?.length ?? 0) === 0; t++) {
      match.step();
    }

    const seen = seat0.view().whirlpools ?? [];
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((w) => w.x === targetWp.x && w.y === targetWp.y && w.r === targetWp.r && w.spin === targetWp.spin)).toBe(true);

    match.resign(1);
    match.step();
    expect(seat0.reveal().whirlpools).toEqual(map.whirlpools);
  });
});

describe('alun palaavan scoutin tutkimusmatka suurilla kartoilla', () => {
  const buildMainAndReturnScout = (size: number, seed: string, forgedStart: boolean) => {
    const s = createScenario(forgedStart
      ? practice(seed, 'brute', size)
      : {
          seed,
          mapSize: size,
          forgedStart: false,
          players: [
            { faction: 'brute', team: 0, control: 'seat' },
            { faction: 'noble', team: 1, control: 'seat' },
          ],
        });
    const w = s.world;
    const base = w.players[0].base;
    commandUnits(w, w.players[0].belief!, {
      unitIds: [w.players[0].king.id],
      kind: 'build',
      building: 'main',
      points: [{ x: Math.floor(base.x) - 1, y: Math.floor(base.y) - 1 }],
    });
    const ownMain = () => w.buildings.find((b) => b.owner === 0 && b.kind === 'main');
    for (let i = 0; i < 60 * TPS && !ownMain()?.done; i++) stepScenario(s);
    expect(ownMain()?.done).toBe(true);
    const envoy = s.envoys[0];
    expect(envoy.unit).not.toBeNull();
    const startTick = w.tick;
    for (let i = 0; i < 30 * TPS && envoy.unit!.safe; i++) stepScenario(s);
    expect(envoy.unit!.safe).toBe(false);
    expect(w.tick - startTick).toBeLessThan(25 * TPS);
    return { s, w, envoy, main: ownMain()! };
  };

  const maxRevealedDist = (terrain: Uint8Array, N: number, from: Vec): number => {
    let best = 0;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (terrain[idx(x, y, N)] === T.UNKNOWN) continue;
        const d = Math.hypot(x + 0.5 - from.x, y + 0.5 - from.y);
        if (d > best) best = d;
      }
    }
    return best;
  };

  it('suuri, hyvin suuri ja massiivinen rajaavat alun scoutin tutkimusmatkan keskikokoa vastaavaksi', () => {
    const seeds = ['scout-a', 'scout-b', 'scout-c', 'scout-d'];
    for (const size of [MAP_SIZES.large, MAP_SIZES.huge, MAP_SIZES.massive]) {
      for (const seed of seeds) {
        const { w, main } = buildMainAndReturnScout(size, seed, false);
        const centre = centreOf(main);
        const chart = w.players[0].belief!.chart;
        const maxD = maxRevealedDist(chart.terrain, size, centre);
        expect(maxD).toBeGreaterThan(25);
        expect(maxD).toBeLessThanOrEqual(62);
        // Kaikki paljastetut ruudut vastaavat todellista maastoa, kun väärennös ei ole päällä.
        for (let i = 0; i < chart.terrain.length; i++) {
          if (chart.terrain[i] !== T.UNKNOWN) expect(chart.terrain[i]).toBe(w.ground[0][i]);
        }
      }
    }
  }, 20_000);

  it('harjoitusottelu (forgedStart) noudattaa samaa matkarajaa ja jättää saavuttamattomat sillat väärentämättä', () => {
    let sawUnreached = false;
    for (const seed of ['prac-a', 'prac-b', 'prac-c', 'prac-d', 'prac-e']) {
      const { w, envoy, main } = buildMainAndReturnScout(MAP_SIZES.massive, seed, true);
      const chart = w.players[0].belief!.chart;
      const home = centreOf(main);
      const maxD = maxRevealedDist(chart.terrain, MAP_SIZES.massive, home);
      expect(maxD).toBeGreaterThan(25);
      expect(maxD).toBeLessThanOrEqual(62);
      // Jos väärä silta on matkarajan (45 ruutua) ulkopuolella, väärennöstä ei tehdä eikä valheita väitetä.
      const fakeDist = Math.hypot(envoy.fake.near.x - home.x, envoy.fake.near.y - home.y);
      const realDist = Math.hypot(envoy.real.near.x - home.x, envoy.real.near.y - home.y);
      if (fakeDist > 48) {
        sawUnreached = true;
        expect(envoy.deception.fakeBridgeTiles).toEqual([]);
        expect(envoy.deception.removedMarks).toBe(0);
      }
      if (realDist > 48) {
        expect(envoy.deception.fakeMarks).toEqual([]);
      }
      if (envoy.deception.fakeBridgeTiles.length === 0 && envoy.deception.fakeMarks.length === 0 && envoy.deception.removedMarks === 0) {
        expect(liesOf(envoy)).toEqual([]);
        for (let i = 0; i < chart.terrain.length; i++) {
          if (chart.terrain[i] !== T.UNKNOWN) expect(chart.terrain[i]).toBe(w.ground[0][i]);
        }
      }
    }
    expect(sawUnreached).toBe(true);

    // Suurella kartalla lieEntriesOf vastaa aina täsmälleen tehtyjä väärennöksiä (kielestä riippumatta).
    for (const seed of ['seed-0', 'seed-1', 'seed-2', 'seed-3', 'seed-4', 'seed-5']) {
      const { envoy } = buildMainAndReturnScout(MAP_SIZES.large, seed, true);
      const entries = lieEntriesOf(envoy);
      const { fakeBridgeTiles, fakeMarks, removedMarks } = envoy.deception;
      expect(entries.some((e) => e.k === 'envoyFakeBridge')).toBe(fakeBridgeTiles.length > 0);
      expect(entries.some((e) => e.k === 'envoyFakeArmy')).toBe(fakeMarks.length > 0);
      expect(entries.some((e) => e.k === 'envoyRemovedMarks')).toBe(removedMarks > 0);
    }
  }, 20_000);
});
