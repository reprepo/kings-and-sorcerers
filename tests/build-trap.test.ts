// Monen rakennuksen käsky metsän tai veden vieressä: rakentaja ei sulje itseään eikä jäljellä olevia paikkoja umpikujaan.
import { describe, expect, it } from 'vitest';
import { findPath } from '../src/sim/path';
import { T, TPS, idx, type Vec } from '../src/sim/types';
import { buildShapeTiles, type BuildShape } from '../src/ui/walls';
import { arena } from './arena';

// Koordinaatit suhteessa pellon kulmaan (0, 0). Umpikuja: este kolmella puolella, aukko kuninkaan puolella.
const pocket = (x: number, y: number): boolean => x >= 0 && x < 12 && y >= -4 && y < 10 && !(x < 8 && y >= 0 && y < 6);

function field(shape: BuildShape, to: Vec, workers: Vec[], block?: { at: (x: number, y: number) => boolean; code: number }) {
  const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
  const O: Vec = { x: Math.floor(a.me.king.x) + 8, y: Math.floor(a.me.king.y) - 3 };
  if (block) {
    for (let y = -8; y < 20; y++) for (let x = -8; x < 20; x++) if (block.at(x, y)) {
      const i = idx(O.x + x, O.y + y);
      a.w.ground[0][i] = a.w.ground[1][i] = block.code;
      for (const u of a.w.units) u.nav[i] = block.code;
      a.b.chart.terrain[i] = a.b.liveTerrain[i] = block.code;
    }
  }
  a.me.gold = a.me.wood = 100000;
  const tiles = buildShapeTiles('farm', O, { x: O.x + to.x, y: O.y + to.y }, shape, 0, a.w.mapSize);
  const ws = workers.map((p) => a.put(0, 'worker', p.x + O.x, p.y + O.y));
  a.run(2);
  a.command({ unitIds: ws.map((u) => u.id), kind: 'build', building: 'farm', points: tiles });
  a.run(600 * TPS); // 16 farmia × 25 s yhdellä työläisellä ja kävelyt
  const done = a.w.buildings.filter((b) => b.owner === 0 && b.kind === 'farm' && b.done).length;
  const king = a.me.king;
  const trapped = ws.filter((u) => {
    const end = findPath(a.w.ground[0], u, king).at(-1);
    return end === undefined || Math.hypot((end % a.w.mapSize) + 0.5 - king.x, Math.floor(end / a.w.mapSize) + 0.5 - king.y) > 2;
  }).length;
  return { planned: tiles.length, done, trapped };
}

describe('rakentaja ei jää rakennustensa väliin', () => {
  it('kehän viimeinen rakennus tehdään ulkopuolelta', () => {
    expect(field('hollow', { x: 8, y: 8 }, [{ x: -1.5, y: -1.5 }])).toEqual({ planned: 16, done: 16, trapped: 0 });
  });
  for (const [label, code] of [['metsän', T.FOREST], ['veden', T.WATER]] as const) {
    for (const n of [1, 2]) {
      it(`${label} rajaama umpikuja täytetään perältä alkaen (${n} työläistä)`, () => {
        const ws = [{ x: -1.5, y: 2.5 }, { x: -1.5, y: 4.5 }].slice(0, n);
        expect(field('rect', { x: 7, y: 5 }, ws, { at: pocket, code })).toEqual({ planned: 12, done: 12, trapped: 0 });
      });
    }
  }
});
