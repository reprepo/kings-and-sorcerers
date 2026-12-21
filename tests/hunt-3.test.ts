// Bugijahdin 22.12.2026 korjausten testit.
import { expect, it } from 'vitest';
import { castNow, release } from '../src/sim/magic';
import { defOf, FALLEN_KINDS, fallenArt } from '../src/render/art';
import { fallenFaction } from '../src/render/fallen';
import { arena, DUEL, FOUR } from './arena';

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

it('hallinnasta portissa vapautunut pääsee ulos omistajansa käskystä', () => {
  const a = arena('true', undefined, undefined, { seats: DUEL });
  for (const p of a.w.players) a.raise('futuristicTech', Math.floor(p.base.x) + (p.base.x > 50 ? 6 : -10), Math.floor(p.base.y) + 4, p.id); // yhteys kaikkialle
  a.raise('gate', 50, 50, 1);
  for (let i = 1; i < 6; i++) { a.raise('wall', 50, 50 - i, 1); a.raise('wall', 50, 50 + i, 1); }
  const u = a.put(0, 'swordsman', 53.5, 50.5), s = a.put(1, 'sorcerer', 57.5, 50.5);
  u.stance = s.stance = 'dontAttack';
  s.mana = 100;
  castNow(a.w, s, u, 'mindControl');
  a.run(2);
  expect(u.thrall).not.toBeNull();
  a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 50.5 }] }, 1);
  a.run(100);
  expect([Math.floor(u.x), Math.floor(u.y)]).toEqual([50, 50]);
  release(a.w, u);
  a.run(20);
  a.command({ unitIds: [u.id], points: [{ x: 45.5, y: 50.5 }] }, 0);
  a.run(300);
  expect([Math.floor(u.x), Math.floor(u.y)]).not.toEqual([50, 50]);
});

it('FFA: hallittu scout piilottaa piirroksesta vain hallitsijan, ei kolmatta pelaajaa', () => {
  const a = arena('blank', undefined, undefined, { seats: [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }, { team: 2, base: { x: 80.5, y: 40.5 } }] });
  const u = a.put(0, 'scout', 74.5, 40.5), s = a.put(1, 'sorcerer', 72.5, 44.5);
  s.stance = 'dontAttack';
  a.run(4);
  const owners = (): (number | undefined)[] => [...u.sketch!.buildings.values()].map((b) => b.owner);
  expect(owners()).toEqual([2]);
  expect([...u.sketch!.marks.values()].some((m) => m.owner === 1)).toBe(true);
  s.mana = 100;
  castNow(a.w, s, u, 'mindControl');
  a.run(10);
  expect(u.thrall).not.toBeNull();
  expect(owners()).toEqual([2]);
  expect([...u.sketch!.marks.values()].some((m) => m.owner === 1)).toBe(false);
});

it('perityllä erikoisjoukolla on kaatuneen kuva kummankin puolen omistajalla', () => {
  for (const kind of FALLEN_KINDS) for (const f of ['brute', 'noble'] as const) for (const look of ['own', 'enemy', 'snow'] as const) {
    expect(defOf(fallenArt(kind, fallenFaction(kind, f), look)), `${kind} ${f} ${look}`).toBeTruthy();
  }
});
