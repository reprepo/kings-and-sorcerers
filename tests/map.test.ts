import { describe, expect, it } from 'vitest';
import { generateMap, type GameMap } from '../src/sim/mapgen';
import { findPath } from '../src/sim/path';
import { MAP_SIZE, T, idx, inMap, passable, type Vec } from '../src/sim/types';

const SEEDS = [
  ...Array.from({ length: 250 }, (_, i) => `seed-${i}`),
  '', ' ', '0', 'ÄÖÅ äöå', '🏰🔥', 'x'.repeat(5000), '\u0000',
];
const maps = SEEDS.map((seed) => ({ seed, map: generateMap(seed) }));
const tile = (v: Vec): number => idx(Math.floor(v.x), Math.floor(v.y));

/** Oma täyttö, jotta testi ei nojaa kartan luonnin omaan tarkistukseen. */
function reach(terrain: Uint8Array, base: Vec): Set<number> {
  const seen = new Set<number>([idx(Math.floor(base.x) + 2, Math.floor(base.y))]);
  for (const i of seen) {
    const x = i % MAP_SIZE, y = Math.floor(i / MAP_SIZE);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (inMap(nx, ny) && passable(terrain[idx(nx, ny)])) seen.add(idx(nx, ny));
    }
  }
  return seen;
}
function withBridges(map: GameMap, on: (k: number) => boolean): Uint8Array {
  const terrain = map.terrain.slice();
  map.sites.forEach((s, k) => { for (const i of s.tiles) terrain[i] = on(k) ? T.BRIDGE : T.WATER; });
  return terrain;
}
function each(check: (map: GameMap) => void): void {
  for (const { seed, map } of maps) {
    try { check(map); } catch (e) { throw new Error(`seed ${JSON.stringify(seed.slice(0, 20))}: ${(e as Error).message}`); }
  }
}

describe('generateMap', () => {
  it('antaa samalla seedillä saman kartan ja eri seedillä eri kartan', () => {
    for (const { seed, map } of maps.slice(0, 20)) expect(generateMap(seed)).toEqual(map);
    expect(new Set(maps.map(({ map }) => map.terrain.join())).size).toBe(maps.length);
  });

  it('sijoittaa linnat vastakkaisiin kulmiin ja käyttää kaikkia kulmia', () => {
    each(({ terrain, playerBase: p, enemyBase: e }) => {
      expect((p.x - 48) * (e.x - 48)).toBeLessThan(0);
      expect((p.y - 48) * (e.y - 48)).toBeLessThan(0);
      for (const b of [p, e]) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          expect(terrain[tile({ x: b.x + dx, y: b.y + dy })]).toBe(T.KEEP);
        }
      }
      expect(terrain.filter((t) => t === T.KEEP).length).toBe(18);
    });
    expect(new Set(maps.map(({ map: m }) => `${m.playerBase.x < 48}${m.playerBase.y < 48}`)).size).toBe(4);
  });

  it('tekee kolme paikkaa, joista yksi on vale ja totuudessa vettä', () => {
    const fakeAt = new Set<number>();
    each((map) => {
      expect(map.sites.length).toBe(3);
      expect(map.sites.filter((s) => !s.real).length).toBe(1);
      fakeAt.add(map.sites.findIndex((s) => !s.real));
      let bridges = 0;
      for (const s of map.sites) {
        expect(s.tiles.length).toBeGreaterThanOrEqual(9);
        expect(s.tiles.every((i) => map.terrain[i] === (s.real ? T.BRIDGE : T.WATER))).toBe(true);
        if (s.real) bridges += s.tiles.length;
      }
      expect(map.terrain.filter((t) => t === T.BRIDGE).length).toBe(bridges);
    });
    expect(fakeAt.size).toBe(3);
  });

  it('erottaa linnat joella, jonka yli pääsee vain silloista', () => {
    each((map) => {
      const none = withBridges(map, () => false);
      const mine = reach(none, map.playerBase), theirs = reach(none, map.enemyBase);
      expect([...mine].some((i) => theirs.has(i))).toBe(false);
      map.sites.forEach((s, k) => {
        expect(mine.has(tile(s.near))).toBe(true);
        expect(theirs.has(tile(s.far))).toBe(true);
        expect(reach(withBridges(map, (j) => j === k), map.playerBase).has(tile(s.far))).toBe(true);
      });
      // Umpinaisia aukeita ei jää.
      const all = reach(map.terrain, map.playerBase);
      map.terrain.forEach((t, i) => { if (passable(t) && !all.has(i)) throw new Error(`umpiperä ruudussa ${i}`); });
    });
  });

  it('pitää linnojen ja kaikkien siltapaikkojen ympäristön aukeana', () => {
    each((map) => {
      const clear = (c: Vec, r: number, ok: number[]): void => map.terrain.forEach((t, i) => {
        const dx = (i % MAP_SIZE) + 0.5 - c.x, dy = Math.floor(i / MAP_SIZE) + 0.5 - c.y;
        if (dx * dx + dy * dy <= r * r && !ok.includes(t)) throw new Error(`maasto ${t} ruudussa ${i}`);
      });
      clear(map.playerBase, 11, [T.GRASS, T.KEEP]);
      clear(map.enemyBase, 11, [T.GRASS, T.KEEP]);
      for (const s of map.sites) for (const e of [s.near, s.far]) clear(e, 5, [T.GRASS, T.WATER, T.BRIDGE]);
    });
  });

  it('tekee vaihtelevaa maastoa ja polku löytyy linnalta linnalle', () => {
    each((map) => {
      const share = (k: number): number => map.terrain.filter((t) => t === k).length / map.terrain.length;
      expect(share(T.GRASS)).toBeGreaterThan(0.4);
      expect(share(T.FOREST)).toBeGreaterThan(0.1);
      expect(share(T.MOUNTAIN)).toBeGreaterThan(0.04);
      expect(map.terrain.filter((t) => t === T.VILLAGE).length).toBeGreaterThanOrEqual(3);
      const goal = { x: map.enemyBase.x, y: map.enemyBase.y + 2 };
      const path = findPath(map.terrain, { x: map.playerBase.x, y: map.playerBase.y + 2 }, goal);
      expect(path.at(-1)).toBe(tile(goal));
    });
  });
});
