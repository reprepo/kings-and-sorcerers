// Kartan väärennyksen vihreä raja piirtyy vain kartan sisälle.
import { describe, expect, it } from 'vitest';
import { arcsInside } from '../src/render/sketch';

const SIZE = 128, R = 70;
const total = (arcs: [number, number][]): number => arcs.reduce((n, [a, b]) => n + b - a, 0);

describe('väärennysalueen raja', () => {
  it('kokonaan kartan sisällä oleva raja on yksi täysi ympyrä', () => {
    expect(arcsInside({ x: 100, y: 100 }, R, 200)).toEqual([[0, Math.PI * 2]]);
  });
  it('koko kartan peittävästä alueesta ei piirry mitään', () => {
    expect(arcsInside({ x: 20, y: 20 }, R, 40)).toEqual([]);
  });
  for (const [x, y] of [[64, 64], [5, 5], [120, 10], [64, 3], [0, 64], [128, 128], [30.5, 90.5]] as const) it(`raja pysyy kartalla, keskipiste ${x}, ${y}`, () => {
    const arcs = arcsInside({ x, y }, R, SIZE);
    let want = 0; // sama osuus laskettuna tiheästi piste kerrallaan
    const N = 20000, on = (a: number, slack: number): boolean => { const px = x + R * Math.cos(a), py = y + R * Math.sin(a); return px >= -slack && py >= -slack && px <= SIZE + slack && py <= SIZE + slack; };
    for (let i = 0; i < N; i++) if (on(((i + 0.5) / N) * Math.PI * 2, 0)) want++;
    expect(total(arcs)).toBeCloseTo((want / N) * Math.PI * 2, 2);
    for (const [a, b] of arcs) for (let i = 0; i <= 50; i++) expect(on(a + ((b - a) * i) / 50, 1e-6)).toBe(true);
  });
});
