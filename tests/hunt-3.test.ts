// Bugijahdin 22.12.2026 korjausten testit.
import { expect, it } from 'vitest';
import { requiresBuildingText } from '../src/i18n';
import { BUILDINGS } from '../src/sim/data';
import { createTutorial } from '../src/sim/game';
import { missingBuildings } from '../src/ui/economy';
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

it('tutoriaali: peruttuun ensimmäiseen päärakennukseen saa taas varat', () => {
  const g = createTutorial('brute');
  const run = (n: number): void => { for (let i = 0; i < n; i++) g.step(); };
  g.notifyTutorial('skip');
  run(5);
  const king = g.view().own.find((u) => u.kind === 'commander')!;
  let ok = '';
  for (let y = 35; y < 46 && ok !== 'ok'; y++) for (let x = 8; x < 19 && ok !== 'ok'; x++) {
    ok = g.canPlace('main', { x, y });
    if (ok === 'ok') g.command({ unitIds: [king.id], kind: 'build', building: 'main', points: [{ x, y }] });
  }
  for (let i = 0; i < 1200 && !((g.view().buildings[0]?.progress ?? 0) > 0.4); i++) run(1);
  g.cancelBuild(g.view().buildings[0]!.id);
  run(60);
  expect(g.tutorialState().stepId).toBe('build_main');
  expect(g.view().buildings).toEqual([]);
  expect(g.view().resources.gold).toBeGreaterThanOrEqual(400);
  expect(g.view().resources.wood).toBeGreaterThanOrEqual(200);
});

it('lukittu rakennus kertoo kaikki puuttuvat rakennukset', () => {
  const none = missingBuildings([], BUILDINGS.airComplex.requires);
  expect(requiresBuildingText(none, 'fi')).toBe('Vaatii linnoituksen, sahan ja sepän pajan');
  expect(missingBuildings([{ kind: 'castle', progress: 1 }, { kind: 'blacksmith', progress: 0.5 }], BUILDINGS.airComplex.requires)).toEqual(['lumberMill', 'blacksmith']);
});
