import { describe, expect, it } from 'vitest';
import {
  affordable, BUILD_MAX, buildLine, buildRect, buildShapeTiles, fromNearest, gateInWall, planBuild, planLine, wallLine,
} from '../src/ui/walls';

const overlaps = (a: { x: number; y: number }, b: { x: number; y: number }, size: number): boolean =>
  a.x < b.x + size && b.x < a.x + size && a.y < b.y + size && b.y < a.y + size;

describe('muurin vetäminen', () => {
  it('klikkaus tekee yhden ja suora veto suoran', () => {
    expect(wallLine({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual([{ x: 5, y: 5 }]);
    expect(wallLine({ x: 5, y: 5 }, { x: 8, y: 5 }).map((t) => t.x)).toEqual([5, 6, 7, 8]);
    expect(wallLine({ x: 5, y: 8 }, { x: 5, y: 5 }).map((t) => t.y)).toEqual([8, 7, 6, 5]);
  });
  it('vinossa linjassa ei ole rakoa: peräkkäisillä ruuduilla on yhteinen sivu', () => {
    for (const [x, y] of [[9, 9], [-7, 3], [2, -11], [1, 1], [-5, -5]] as const) {
      const from = { x: 20, y: 20 }, line = wallLine(from, { x: 20 + x, y: 20 + y });
      expect(line).toHaveLength(Math.abs(x) + Math.abs(y) + 1);
      expect(line[line.length - 1]).toEqual({ x: 20 + x, y: 20 + y });
      for (let i = 1; i < line.length; i++) expect(Math.abs(line[i]!.x - line[i - 1]!.x) + Math.abs(line[i]!.y - line[i - 1]!.y)).toBe(1);
    }
  });
  it('varatut ruudut ohitetaan ja varojen loputtua loput jäävät pois', () => {
    const line = wallLine({ x: 0, y: 0 }, { x: 5, y: 0 });
    const plan = planLine(line, (t) => (t.x === 1 ? 'blocked' : t.x === 5 ? 'unknown' : 'ok'), 3);
    expect(plan.build.map((t) => t.x)).toEqual([0, 2, 3]);
    expect(plan.free).toBe(4);
    expect(plan.tiles.map((t) => t.result)).toEqual(['ok', 'blocked', 'ok', 'ok', 'blocked', 'unknown']);
  });
  it('varat riittävät niukemman resurssin mukaan', () => {
    const r = { gold: 100, wood: 45, foodUsed: 0, foodCap: 0 };
    expect(affordable(r, 'wall')).toBe(4);
    expect(affordable({ ...r, wood: 9 }, 'wall')).toBe(0);
  });
  it('rakentaminen alkaa lähemmästä päästä', () => {
    const line = wallLine({ x: 0, y: 0 }, { x: 5, y: 0 });
    expect(fromNearest(line, { x: 9, y: 0 })[0]).toEqual({ x: 5, y: 0 });
    expect(fromNearest(line, { x: 1, y: 3 })[0]).toEqual({ x: 0, y: 0 });
  });
  it('portti suunnitellun muurin ruudussa tehdään ensin, ja muurista jäävät puuttuvat ruudut', () => {
    const wall = wallLine({ x: 0, y: 0 }, { x: 4, y: 0 }), place = (t: { x: number }) => (t.x === 0 ? 'blocked' : 'ok') as 'blocked' | 'ok';
    expect(gateInWall(wall, { x: 2, y: 0 }, place)!.map((t) => t.x)).toEqual([1, 3, 4]);
    expect(gateInWall(wall, { x: 2, y: 1 }, place)).toBeNull();
  });
});

describe('BAR-tyylinen rakennusveto (buildLine, buildRect, buildShapeTiles, planBuild)', () => {
  it('buildLine sijoittaa suorat ja vinot rivit koon ja välin mukaan', () => {
    expect(buildLine({ x: 10, y: 10 }, { x: 10, y: 10 }, 2, 0)).toEqual([{ x: 10, y: 10 }]);
    expect(buildLine({ x: 10, y: 10 }, { x: 16, y: 10 }, 2, 0)).toEqual([
      { x: 10, y: 10 }, { x: 12, y: 10 }, { x: 14, y: 10 }, { x: 16, y: 10 },
    ]);
    expect(buildLine({ x: 10, y: 10 }, { x: 16, y: 10 }, 2, 1)).toEqual([
      { x: 10, y: 10 }, { x: 13, y: 10 }, { x: 16, y: 10 },
    ]);
    expect(buildLine({ x: 10, y: 20 }, { x: 10, y: 10 }, 3, 2)).toEqual([
      { x: 10, y: 20 }, { x: 10, y: 15 }, { x: 10, y: 10 },
    ]);
    // 45 asteen vino linja 2x2-rakennuksille
    expect(buildLine({ x: 10, y: 10 }, { x: 14, y: 14 }, 2, 0)).toEqual([
      { x: 10, y: 10 }, { x: 12, y: 12 }, { x: 14, y: 14 },
    ]);
  });

  it('buildLine rajaa koordinaatit kartalle eikä mene päällekkäin missään kulmassa', () => {
    const mapSize = 64;
    const edge = buildLine({ x: 60, y: 0 }, { x: 80, y: -5 }, 3, 0, mapSize);
    for (const p of edge) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(mapSize - 3);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(mapSize - 3);
    }
    for (let i = 0; i < edge.length; i++) {
      for (let j = i + 1; j < edge.length; j++) expect(overlaps(edge[i]!, edge[j]!, 3)).toBe(false);
    }

    // Tarkista päällekkäisyyksien puuttuminen kaikilla kulmilla, ko'oilla ja väleillä
    for (const size of [1, 2, 3]) {
      for (const spacing of [0, 1, 2]) {
        for (let deg = 0; deg < 360; deg += 15) {
          const rad = (deg * Math.PI) / 180;
          const from = { x: 30, y: 30 };
          const to = { x: Math.round(30 + Math.cos(rad) * 20), y: Math.round(30 + Math.sin(rad) * 20) };
          const pts = buildLine(from, to, size, spacing, mapSize);
          expect(pts.length).toBeGreaterThanOrEqual(1);
          for (let i = 0; i < pts.length; i++) {
            expect(pts[i]!.x).toBeGreaterThanOrEqual(0);
            expect(pts[i]!.y).toBeGreaterThanOrEqual(0);
            expect(pts[i]!.x).toBeLessThanOrEqual(mapSize - size);
            expect(pts[i]!.y).toBeLessThanOrEqual(mapSize - size);
            for (let j = i + 1; j < pts.length; j++) {
              expect(overlaps(pts[i]!, pts[j]!, size)).toBe(false);
            }
          }
        }
      }
    }
  });

  it('buildRect täyttää vuororiveittäin (boustrophedon) ja tukee negatiivista suuntaa ja väliä', () => {
    const filled = buildRect({ x: 10, y: 10 }, { x: 14, y: 14 }, 2, 0, false);
    expect(filled).toEqual([
      { x: 10, y: 10 }, { x: 12, y: 10 }, { x: 14, y: 10 },
      { x: 14, y: 12 }, { x: 12, y: 12 }, { x: 10, y: 12 },
      { x: 10, y: 14 }, { x: 12, y: 14 }, { x: 14, y: 14 },
    ]);

    const neg = buildRect({ x: 20, y: 20 }, { x: 14, y: 17 }, 2, 1, false);
    expect(neg).toEqual([
      { x: 20, y: 20 }, { x: 17, y: 20 }, { x: 14, y: 20 },
      { x: 14, y: 17 }, { x: 17, y: 17 }, { x: 20, y: 17 },
    ]);
  });

  it('buildRect (hollow) kiertää reunan yhtenäisesti ja käsittelee kapeat 1×N / N×1 -alueet', () => {
    const ring = buildRect({ x: 10, y: 10 }, { x: 14, y: 14 }, 2, 0, true);
    expect(ring).toEqual([
      { x: 10, y: 10 }, { x: 12, y: 10 }, { x: 14, y: 10 },
      { x: 14, y: 12 }, { x: 14, y: 14 },
      { x: 12, y: 14 }, { x: 10, y: 14 },
      { x: 10, y: 12 },
    ]);
    // 1×N ja N×1
    expect(buildRect({ x: 10, y: 10 }, { x: 16, y: 10 }, 2, 0, true)).toEqual([
      { x: 10, y: 10 }, { x: 12, y: 10 }, { x: 14, y: 10 }, { x: 16, y: 10 },
    ]);
    expect(buildRect({ x: 10, y: 10 }, { x: 10, y: 16 }, 2, 0, true)).toEqual([
      { x: 10, y: 10 }, { x: 10, y: 12 }, { x: 10, y: 14 }, { x: 10, y: 16 },
    ]);
    expect(buildRect({ x: 10, y: 10 }, { x: 10, y: 10 }, 2, 0, true)).toEqual([{ x: 10, y: 10 }]);
  });

  it('BUILD_MAX rajoittaa suurimman vedon pituuden', () => {
    const huge = buildRect({ x: 0, y: 0 }, { x: 40, y: 40 }, 1, 0, false, 96);
    expect(huge).toHaveLength(BUILD_MAX);
    const hugeLine = buildLine({ x: 0, y: 0 }, { x: 250, y: 0 }, 1, 0, 288);
    expect(hugeLine).toHaveLength(BUILD_MAX);
  });

  it('buildShapeTiles käyttää tiiviille muurille wallLineä ja välillä askellusta, muille kokoa', () => {
    expect(buildShapeTiles('farm', { x: 10, y: 10 }, { x: 14, y: 14 }, 'single')).toEqual([{ x: 14, y: 14 }]);
    // Tiivis muuri säilyttää aukottoman wallLinen vinossa vedossa
    const denseWall = buildShapeTiles('wall', { x: 10, y: 10 }, { x: 12, y: 12 }, 'line', 0);
    expect(denseWall).toEqual(wallLine({ x: 10, y: 10 }, { x: 12, y: 12 }));
    // Välillinen muuri käyttää buildLine-askellusta
    const spacedWall = buildShapeTiles('wall', { x: 10, y: 10 }, { x: 14, y: 10 }, 'line', 1);
    expect(spacedWall).toEqual([{ x: 10, y: 10 }, { x: 12, y: 10 }, { x: 14, y: 10 }]);
    // Maatila (2×2) nelikulmio & kehä
    expect(buildShapeTiles('farm', { x: 10, y: 10 }, { x: 14, y: 14 }, 'rect', 0)).toHaveLength(9);
    expect(buildShapeTiles('farm', { x: 10, y: 10 }, { x: 14, y: 14 }, 'hollow', 0)).toHaveLength(8);
  });

  it('planBuild jonottaa kaikki vapaat paikat yli varojen ja merkitsee affordable-tilan', () => {
    const tiles = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }, { x: 8, y: 0 }];
    const plan = planBuild(tiles, (t) => (t.x === 2 ? 'blocked' : t.x === 8 ? 'unknown' : 'ok'), 2);
    expect(plan.build).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }]);
    expect(plan.free).toBe(3);
    expect(plan.affordableCount).toBe(2);
    expect(plan.tiles).toEqual([
      { at: { x: 0, y: 0 }, result: 'ok', affordable: true },
      { at: { x: 2, y: 0 }, result: 'blocked', affordable: false },
      { at: { x: 4, y: 0 }, result: 'ok', affordable: true },
      { at: { x: 6, y: 0 }, result: 'ok', affordable: false },
      { at: { x: 8, y: 0 }, result: 'unknown', affordable: false },
    ]);

    const zero = planBuild([{ x: 0, y: 0 }, { x: 2, y: 0 }], () => 'ok', 0);
    expect(zero.build).toHaveLength(2);
    expect(zero.affordableCount).toBe(0);
    expect(zero.tiles.every((t) => t.affordable === false)).toBe(true);
  });
});
