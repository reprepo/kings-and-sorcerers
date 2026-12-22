import { describe, expect, it } from 'vitest';
import { inkBoxFillPath, inkBoxPath, inkOvalPath, inkStroke } from '../src/ui/ink';

describe('musteella piirretty laatikko', () => {
  it('on neljä erillistä vetoa ja sama siemen antaa saman viivan', () => {
    const a = inkBoxPath(120, 27, 17);
    expect(a.match(/M/g)).toHaveLength(4);
    expect(inkBoxPath(120, 27, 17)).toBe(a);
    expect(inkBoxPath(120, 27, 42)).not.toBe(a);
  });

  it('vedot jatkuvat kulmissa vain vähän laatikon yli', () => {
    const nums = inkBoxPath(120, 27, 5).match(/-?\d+(\.\d+)?/g)!.map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    expect(Math.min(...xs)).toBeGreaterThan(-4);
    expect(Math.max(...xs)).toBeLessThan(124);
    expect(Math.min(...ys)).toBeGreaterThan(-4);
    expect(Math.max(...ys)).toBeLessThan(31);
  });

  it('päänapin täyttö on yksi suljettu alue, joka ei ylitä reunaviivan paksuutta', () => {
    for (let seed = 1; seed < 60; seed++) {
      const d = inkBoxFillPath(120, 27, seed);
      expect(d.match(/M/g)).toHaveLength(1);
      expect(d.endsWith('Z')).toBe(true);
      const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
      const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
      expect(Math.min(...xs, ...ys)).toBeGreaterThan(-1.1);
      expect(Math.max(...xs)).toBeLessThan(121.1);
      expect(Math.max(...ys)).toBeLessThan(28.1);
    }
  });
});

describe('kynän veto', () => {
  it('on suljettu muoto ilman kelvottomia lukuja ja sama siemen antaa saman vedon', () => {
    const d = inkStroke([[0, 0], [10, 4], [20, 0]], 2, 9);
    expect(d).toMatch(/^M[\d.\- L]+Z$/);
    expect(inkStroke([[0, 0], [10, 4], [20, 0]], 2, 9)).toBe(d);
  });
});

describe('valinnan ympärille piirretty rengas', () => {
  const points = (d: string): [number, number][] => {
    const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    return n.flatMap((x, i): [number, number][] => (i % 2 ? [] : [[x, n[i + 1]!]]));
  };
  it('pysyy alueellaan ja kiertää tekstin, oli teksti lyhyt tai pitkä', () => {
    for (const text of [8, 40, 74, 150, 240]) for (const height of [15, 18]) for (let seed = 1; seed < 80; seed++) {
      // Nappi: tekstin sivuilla 6 px ja ylhäällä 2 px, rengas ulottuu siitä 4 px sivuille ja 5 px ylös.
      const w = text + 12 + 8, h = Math.max(28, height + 4) + 10;
      for (const [x, y] of points(inkOvalPath(w, h, seed, 2.6, [text, height]))) {
        expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(w);
        expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(h);
        const onText = Math.abs(x - w / 2) < text / 2 && Math.abs(y - h / 2) < height / 2 - 2;
        expect(onText, `teksti ${text}x${height}, siemen ${seed}`).toBe(false);
      }
    }
  });
});
