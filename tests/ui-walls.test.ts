import { describe, expect, it } from 'vitest';
import { affordable, fromNearest, gateInWall, planLine, wallLine } from '../src/ui/walls';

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
