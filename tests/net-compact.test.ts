// Verkkopelin käsky lähetetään lyhyin koordinaatein, jotta pitkäkin jono mahtuu yhteen viestiin.
import { expect, it } from 'vitest';
import { LIMITS } from '../src/net/protocol';
import { compactSpec } from '../src/net/remote-game';
import type { CommandSpec, Vec } from '../src/sim/types';

const curve = (n: number): Vec[] => Array.from({ length: 120 }, (_, i) => ({ x: 48 + Math.cos(i / 7 + n) * 6.1234567, y: 48 + Math.sin(i / 9 + n) * 6.7654321 }));
const queue = (lines: number): CommandSpec => {
  const [first, ...then] = Array.from({ length: lines }, (_, n) => ({ kind: 'move' as const, points: [curve(n)[60]!], line: curve(n) }));
  return { unitIds: [1, 2, 3], ...first!, then };
};

it('40 mutkikkaan linjan jono mahtuu viestiin, vaikka tarkoin koordinaatein se ei mahtuisi', () => {
  const spec = queue(40), size = (s: CommandSpec): number => JSON.stringify({ t: 'cmd', spec: s }).length;
  expect(size(spec)).toBeGreaterThan(LIMITS.message);
  expect(size(compactSpec(spec))).toBeLessThan(LIMITS.message);
});

it('pyöristys säilyttää ruudun, vaiheet ja muut kentät', () => {
  const spec: CommandSpec = { unitIds: [7], kind: 'move', points: [{ x: 12.9999, y: 3.5 }], ferry: true, then: [{ kind: 'gather', points: [{ x: 4.12345, y: 0.001 }] }] };
  expect(compactSpec(spec)).toEqual({ unitIds: [7], kind: 'move', points: [{ x: 12.99, y: 3.5 }], ferry: true, then: [{ kind: 'gather', points: [{ x: 4.12, y: 0 }] }] });
  for (const p of curve(3)) { const [q] = compactSpec({ unitIds: [1], kind: 'move', points: [p] }).points; expect([Math.floor(q!.x), Math.floor(q!.y)]).toEqual([Math.floor(p.x), Math.floor(p.y)]); }
});
