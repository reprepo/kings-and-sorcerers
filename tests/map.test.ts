import { describe, expect, it } from 'vitest';
import { generateMap, type GameMap, type RiverKind } from '../src/sim/mapgen';
import { findPath } from '../src/sim/path';
import { MAP_SIZE, T, idx, inMap, passable, type Vec } from '../src/sim/types';

const SEEDS = [
  ...Array.from({ length: 250 }, (_, i) => `seed-${i}`),
  '', ' ', '0', 'ÄÖÅ äöå', '🏰🔥', 'x'.repeat(5000), '\u0000',
];
const maps = SEEDS.map((seed) => ({ seed, map: generateMap(seed) }));
const tile = (v: Vec): number => idx(Math.floor(v.x), Math.floor(v.y));

/** Kuljettava ruutu pisteestä tai 3x3-linnan vierestä. */
function groundAt(terrain: Uint8Array, p: Vec): number {
  const bx = Math.floor(p.x), by = Math.floor(p.y);
  for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
    if (inMap(bx + dx, by + dy) && passable(terrain[idx(bx + dx, by + dy)])) return idx(bx + dx, by + dy);
  }
  return idx(bx, by);
}

/** Oma täyttö, jotta testi ei nojaa kartan luonnin omaan tarkistukseen. */
function reach(terrain: Uint8Array, base: Vec): Set<number> {
  const seen = new Set<number>([groundAt(terrain, base)]);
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

  it('sijoittaa pelaajat eri kulmiin, käyttää kaikkia kulmia sekä vastakkaisia ja vierekkäisiä pareja', () => {
    const corner = (v: Vec): string => `${v.x < 48 ? 'W' : 'E'}${v.y < 48 ? 'N' : 'S'}`;
    const playerCorners = new Set<string>();
    const enemyCorners = new Set<string>();
    let opposite = 0, adjacent = 0;
    each(({ terrain, playerBase: p, enemyBase: e }) => {
      const pc = corner(p), ec = corner(e);
      expect(pc).not.toBe(ec);
      playerCorners.add(pc);
      enemyCorners.add(ec);
      const sameX = (p.x < 48) === (e.x < 48), sameY = (p.y < 48) === (e.y < 48);
      if (!sameX && !sameY) opposite++;
      else if (sameX !== sameY) adjacent++;
      // Vain vihollisella on linna. Pelaaja aloittaa tyhjältä aukealta.
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        expect(terrain[tile({ x: e.x + dx, y: e.y + dy })]).toBe(T.KEEP);
        expect(terrain[tile({ x: p.x + dx, y: p.y + dy })]).toBe(T.GRASS);
      }
      expect(terrain.filter((t) => t === T.KEEP).length).toBe(9);
    });
    expect(playerCorners.size).toBe(4);
    expect(enemyCorners.size).toBe(4);
    expect(opposite).toBeGreaterThan(0);
    expect(adjacent).toBeGreaterThan(0);
  });

  it('tuottaa kaikki neljä vesistötyyppiä (haarautuva joki yleinen) ja kelvollisia pyörteitä', () => {
    const counts: Record<RiverKind, number> = { through: 0, whirlpool: 0, branch: 0, twin: 0 };
    let whirlpoolCount = 0;
    each((map) => {
      counts[map.riverKind]++;
      for (const wp of map.whirlpools) {
        whirlpoolCount++;
        expect(wp.r).toBeGreaterThan(0);
        expect(wp.x).toBeGreaterThan(wp.r);
        expect(wp.y).toBeGreaterThan(wp.r);
        expect(wp.x).toBeLessThan(MAP_SIZE - wp.r);
        expect(wp.y).toBeLessThan(MAP_SIZE - wp.r);
        expect([1, -1]).toContain(wp.spin);
        expect(map.terrain[tile(wp)]).toBe(T.WATER);
      }
    });
    for (const kind of ['through', 'whirlpool', 'branch', 'twin'] as const) {
      expect(counts[kind]).toBeGreaterThan(0);
    }
    expect(counts.branch).toBeGreaterThan(counts.whirlpool);
    expect(counts.branch).toBeGreaterThan(counts.twin);
    expect(counts.branch / maps.length).toBeGreaterThan(0.28);
    expect(whirlpoolCount).toBeGreaterThan(0);
  });

  it('tekee vähintään kaksi oikeaa siltaa ja yhden valesillan, joiden ruudut vastaavat maastoa', () => {
    const fakeAt = new Set<number>();
    each((map) => {
      const real = map.sites.filter((s) => s.real);
      const fake = map.sites.filter((s) => !s.real);
      expect(real.length).toBeGreaterThanOrEqual(2);
      expect(fake.length).toBeGreaterThanOrEqual(1);
      fakeAt.add(map.sites.findIndex((s) => !s.real));
      let bridges = 0;
      for (const s of map.sites) {
        expect(s.tiles.length).toBeGreaterThanOrEqual(6);
        expect(s.tiles.length).toBeLessThanOrEqual(32);
        expect(s.tiles.every((i) => map.terrain[i] === (s.real ? T.BRIDGE : T.WATER))).toBe(true);
        if (s.real) bridges += s.tiles.length;
      }
      expect(map.terrain.filter((t) => t === T.BRIDGE).length).toBe(bridges);
    });
    expect(fakeAt.size).toBeGreaterThanOrEqual(3);
  });

  it('yhdistää koko kartan silloilla ilman umpiperiä ja jakaa through-kartoilla puolet joella', () => {
    let checkedThrough = 0;
    each((map) => {
      // Kaikki kuljettavat ruudut, vihollinen, sillanpäät ja kaivokset ovat saavutettavissa.
      const all = reach(map.terrain, map.playerBase);
      expect(all.has(groundAt(map.terrain, map.enemyBase))).toBe(true);
      for (const s of map.sites) {
        expect(all.has(tile(s.near))).toBe(true);
        expect(all.has(tile(s.far))).toBe(true);
      }
      for (const m of map.mines) {
        expect(all.has(idx(m.x - 1, m.y))).toBe(true);
      }
      map.terrain.forEach((t, i) => { if (passable(t) && !all.has(i)) throw new Error(`umpiperä ruudussa ${i}`); });

      // Läpivirtaavalla joella kaikkien siltojen sulkeminen erottaa joen puolet ja yksittäinen silta yhdistää ne.
      if (map.riverKind === 'through') {
        checkedThrough++;
        const none = withBridges(map, () => false);
        map.sites.forEach((s, k) => {
          expect(reach(none, s.near).has(tile(s.far))).toBe(false);
          expect(reach(withBridges(map, (j) => j === k), s.near).has(tile(s.far))).toBe(true);
        });
      }
    });
    expect(checkedThrough).toBeGreaterThan(0);
  });

  it('pitää linnojen ja kaikkien siltapaikkojen ympäristön aukeana', () => {
    each((map) => {
      const clear = (c: Vec, r: number, ok: number[]): void => map.terrain.forEach((t, i) => {
        const dx = (i % MAP_SIZE) + 0.5 - c.x, dy = Math.floor(i / MAP_SIZE) + 0.5 - c.y;
        if (dx * dx + dy * dy <= r * r && !ok.includes(t)) throw new Error(`maasto ${t} ruudussa ${i}`);
      });
      clear(map.playerBase, 11, [T.GRASS, T.MINE]);
      clear(map.enemyBase, 11, [T.GRASS, T.KEEP, T.MINE]);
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

  it('sijoittaa kaivokset: yksi kummankin alkupaikan viereen ja 3-5 muualle, kaikki saavutettavissa', () => {
    const counts = new Set<number>();
    each((map) => {
      const { terrain, mines, playerBase: p, enemyBase: e } = map;
      counts.add(mines.length);
      expect(mines.length).toBeGreaterThanOrEqual(5);
      expect(mines.length).toBeLessThanOrEqual(7);
      expect(terrain.filter((t) => t === T.MINE).length).toBe(4 * mines.length);
      const centre = (m: Vec): Vec => ({ x: m.x + 1, y: m.y + 1 });
      const d = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
      for (const [m, b] of [[mines[0], p], [mines[1], e]]) {
        expect(d(centre(m), b)).toBeGreaterThanOrEqual(5);
        expect(d(centre(m), b)).toBeLessThanOrEqual(7);
      }
      const mine = reach(withBridges(map, () => false), p), all = reach(terrain, p);
      mines.forEach((m, k) => {
        for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(terrain[idx(m.x + x, m.y + y)]).toBe(T.MINE);
        // Koko kehä on vapaa ja sinne pääsee.
        for (let y = -1; y <= 2; y++) for (let x = -1; x <= 2; x++) {
          if (x < 0 || y < 0 || x > 1 || y > 1) expect((k === 0 ? mine : all).has(idx(m.x + x, m.y + y))).toBe(true);
        }
        mines.forEach((o, j) => { if (j !== k) expect(d(m, o)).toBeGreaterThan(8); });
      });
      expect(mines.slice(2).some((m) => mine.has(idx(m.x - 1, m.y)))).toBe(true); // ainakin yksi ilman siltaa
    });
    expect(counts).toEqual(new Set([5, 6, 7]));
  });

  it('antaa pelaajalle tilaa päärakennukselle kaivoksen vieressä ja metsää kävelymatkan päässä', () => {
    each(({ terrain, mines, playerBase: p }) => {
      const m = mines[0];
      const fits = (x: number, y: number): boolean => [0, 1, 2].every((j) => [0, 1, 2].every((i) => terrain[idx(x + i, y + j)] === T.GRASS));
      let spots = 0;
      for (let y = m.y - 7; y <= m.y + 7; y++) for (let x = m.x - 7; x <= m.x + 7; x++) {
        if (x >= 0 && y >= 0 && x < MAP_SIZE - 3 && y < MAP_SIZE - 3 && Math.hypot(x + 1.5 - m.x - 1, y + 1.5 - m.y - 1) <= 5 && fits(x, y)) spots++;
      }
      expect(spots).toBeGreaterThan(8);
      // Puun viereen pääsee enintään 20 ruudun kävelyllä.
      const near: number[] = [];
      terrain.forEach((t, i) => {
        if (t !== T.FOREST || Math.hypot((i % MAP_SIZE) + 0.5 - p.x, Math.floor(i / MAP_SIZE) + 0.5 - p.y) > 15) return;
        const way = findPath(terrain, p, { x: (i % MAP_SIZE) + 0.5, y: Math.floor(i / MAP_SIZE) + 0.5 });
        const end = way.at(-1)!;
        if (way.length <= 20 && Math.abs((end % MAP_SIZE) - (i % MAP_SIZE)) + Math.abs(Math.floor(end / MAP_SIZE) - Math.floor(i / MAP_SIZE)) === 1) near.push(i);
      });
      expect(near.length).toBeGreaterThanOrEqual(8);
    });
  });
});
