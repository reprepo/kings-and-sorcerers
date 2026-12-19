// Pelaajien tunnusvärit joukkueotteluissa ja aloituskaivosten kulta.
import { describe, expect, it } from 'vitest';
import { HOME_MINE_GOLD, MINE_GOLD } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import { MAP_SIZES, sideColors, type PlayerId, type Team } from '../src/sim/types';

const match = (teams: Team[], extra = {}) => createMatch({
  seed: 'varit', forgedStart: false, players: teams.map((team) => ({ faction: 'brute' as const, team, control: 'seat' as const })), ...extra,
});

describe('tunnusvärit', () => {
  it('puolet saavat omat värinsä eikä sama väri toistu', () => {
    expect(sideColors([0, 0, 1, 1])).toEqual([0, 2, 1, 3]);
    expect(sideColors([0, 1, 0, 1, 0, 1])).toEqual([0, 1, 2, 3, 5, 4]);
    for (const teams of [[0, 1], [0, 1, 1], [0, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 1], [0, 0, 1, 1, 1, 1]]) {
      const c = sideColors(teams);
      expect(new Set(c).size).toBe(teams.length);
      expect([c[teams.indexOf(0)], c[teams.indexOf(1)]]).toEqual([0, 1]);
    }
  });
  it('joukkueottelussa liittolaisella ja itsellä on oma väri, 1 vs. 1 -ottelussa ei', () => {
    const m = match([0, 0, 1, 1]);
    for (let i = 0; i < 3; i++) m.step();
    const v = m.seat(0 as PlayerId).view();
    expect(v.ffa).toBeUndefined();
    expect(v.playerColor).toBe(0);
    expect(v.ally!.color).toBe(2);
    expect(v.allyUnits.every((u) => u.color === 2)).toBe(true);
    expect(v.allyBuildings.every((b) => b.color === 2)).toBe(true);
    expect(m.seat(2 as PlayerId).view().playerColor).toBe(1);
    const d = match([0, 1]);
    d.step();
    expect(d.seat(0 as PlayerId).view().playerColor).toBeUndefined();
  });
});

describe('aloituskaivokset', () => {
  it('aloituspaikan kaivoksissa on 8500 kultaa, muissa tavallisissa 5000', () => {
    expect([HOME_MINE_GOLD, MINE_GOLD]).toEqual([8500, 5000]);
    for (const extra of [{}, { mapKind: 'archipelago' as const, mapSize: MAP_SIZES.large }]) {
      const m = match([0, 1], extra);
      m.step();
      const v = m.seat(0 as PlayerId).view();
      const near = v.mines.filter((x) => Math.hypot(x.x + 1 - v.base.x, x.y + 1 - v.base.y) < 7.5);
      expect(near.length).toBeGreaterThan(0);
      expect(near.every((x) => x.gold === HOME_MINE_GOLD)).toBe(true);
    }
  });
});
