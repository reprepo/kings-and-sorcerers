import { describe, expect, it } from 'vitest';
import { inkBoxPath } from '../src/ui/ink';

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
});
