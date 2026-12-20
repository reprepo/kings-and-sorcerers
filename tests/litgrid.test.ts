// Valoruudukon vastaus on aina sama kuin käymällä kaikki valot läpi.
import { describe, expect, it } from 'vitest';
import { LitGrid } from '../src/sim/litgrid';
import { rectDist } from '../src/sim/places';

describe('valoruudukko', () => {
  it('pisteet ja neliöt vastaavat suoraa laskua, myös kartan reunoilla ja rajakohdissa', () => {
    let seed = 7;
    const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const grid = new LitGrid();
    for (let round = 0; round < 40; round++) {
      const N = [64, 96, 166][round % 3]!, whole = round % 2 === 0; // kokonaisluvuilla osutaan täsmälleen reunoille
      const num = (max: number): number => (whole ? Math.floor(rnd() * max * 2) / 2 : rnd() * max);
      const lights = Array.from({ length: round % 5 === 0 ? 1 : 25 }, () => ({ x: num(N), y: num(N), r: num(14) }));
      grid.reset(lights, N);
      for (let i = 0; i < 400; i++) {
        const p = { x: num(N + 4) - 2, y: num(N + 4) - 2 };
        expect(grid.point(p)).toBe(lights.some((l) => (l.x - p.x) ** 2 + (l.y - p.y) ** 2 <= l.r * l.r));
        const o = { x: Math.floor(num(N)), y: Math.floor(num(N)), size: 1 + (i % 5) };
        expect(grid.rect(o)).toBe(lights.some((l) => rectDist(l, o) <= l.r));
      }
    }
  });
});
