// Bugijahdin 22.12.2026 korjausten testit.
import { expect, it } from 'vitest';
import { castNow } from '../src/sim/magic';
import { arena, FOUR } from './arena';

it('hallittu joukko näkyy uhrin liittolaiselle yhä liittolaisena', () => {
  const a = arena('true', undefined, undefined, { seats: FOUR });
  const x = a.put(2, 'worker', 20, 50), s = a.put(1, 'sorcerer', 24, 50);
  a.run(2);
  expect(a.view(0).allyUnits.some((u) => u.id === x.id)).toBe(true);
  s.mana = 999;
  castNow(a.w, s, x, 'mindControl');
  a.run(1);
  expect(x.thrall).not.toBeNull();
  expect(a.view(0).allyUnits.filter((u) => u.id === x.id)).toHaveLength(1);
  expect(a.view(0).enemies.some((u) => u.id === x.id)).toBe(false);
});
