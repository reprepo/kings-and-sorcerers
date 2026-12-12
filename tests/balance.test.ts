import { describe, expect, it } from 'vitest';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { commandUnits, observe } from '../src/sim/belief';
import { generateMap } from '../src/sim/mapgen';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import type { CommandSpec } from '../src/sim/types';
import { buildView } from '../src/sim/view';
import { addUnit } from '../src/sim/world';
import { arena } from './arena';
import { playBot, SENSIBLE } from './bot';

describe('tasapaino', () => {
  it('järkevä rakennusjärjestys kestää hyökkäykset ja voittaa noin 10-20 minuutissa', () => {
    const games = Array.from({ length: 12 }, (_, i) => playBot(`tasapaino${i}`, SENSIBLE, 30));
    const won = games.filter((g) => g.result === 'won').map((g) => g.minutes).sort((a, b) => a - b);
    expect(won.length).toBeGreaterThanOrEqual(11);
    expect(won[0]).toBeGreaterThan(9);
    const middle = won[Math.floor(won.length / 2)];
    expect(middle).toBeGreaterThan(10);
    expect(middle).toBeLessThan(18);
    for (const g of games) expect(g.firstSoldier).toBeLessThan(290); // ennen ensimmäistä hyökkäystä
  }, 120_000);

  it('ilman sotilaita tukikohta ei kestä', () => {
    for (let i = 0; i < 3; i++) {
      const g = playBot(`laiska${i}`, { ...SENSIBLE, soldiers: 0, attack: false }, 20);
      expect(g.result).toBe('lost');
      expect(g.minutes).toBeGreaterThan(7);
    }
  }, 60_000);

  it('aloittelija selviää ensimmäisestä hyökkäyksestä: kuningas ja kaksi miekkamiestä', () => {
    for (let k = 0; k < 4; k++) {
      const a = arena();
      a.put(0, 'swordsman', 18.5, 18.5); a.put(0, 'swordsman', 19.5, 18.5);
      a.s.waves.nextAt = 1 + k * 9;
      a.run(a.s.waves.nextAt);
      a.s.waves.nextAt = Infinity;
      a.until(() => !a.w.units.some((u) => u.team === 1 && u.kind !== 'commander'), 3000);
      expect(a.result).toBeNull();
      expect(a.w.commanders[0].hp).toBeGreaterThan(250);
      expect(a.w.buildings[0].hp).toBe(1500);
    }
  });
});

describe('nopeus', () => {
  it.each([[60, 1], [150, 2]])('%i omaa joukkoa töissä ja matkalla: askel ja näkymä alle %i ms', (n, limit) => {
    const s = createScenario('nopeus'), w = s.world, m = generateMap('nopeus'), at = w.bases[0];
    for (const u of w.units) if (u.team === 1) u.stance = 'dontAttack';
    finishBuilding(w, addBuilding(w, 'main', Math.floor(at.x) - 1, Math.floor(at.y) - 1));
    const chart = emptyChart();
    drawDisc(chart, w.terrain, at.x, at.y, 30, 0);
    const us = Array.from({ length: n }, (_, i) => {
      const kind = i % 3 === 0 ? 'worker' : i % 10 === 1 ? 'scout' : i % 2 ? 'swordsman' : 'archer';
      const u = addUnit(w, 0, kind, { x: at.x + 2.5 + (i % 8) * 0.8, y: at.y + 2.5 + Math.floor(i / 8) * 0.3 }, chart.terrain.slice());
      if (kind === 'scout') u.sketch = emptyChart();
      return u;
    });
    observe(w, s.belief);
    const order = (spec: Partial<CommandSpec>, worker: boolean): void =>
      commandUnits(w, s.belief, { unitIds: us.filter((u) => (u.kind === 'worker') === worker).map((u) => u.id), kind: 'move', points: [], strength: 1, ...spec });
    const run = (): void => { stepScenario(s); buildView(s.belief, w.tick, null, at, w.commanders[0]); };
    for (let i = 0; i < 100; i++) run();
    const times: number[] = [];
    for (let i = 0; i < 2000; i++) {
      const t = performance.now();
      if (i === 0) order({ kind: 'gather', points: [{ x: m.mines[0].x + 0.5, y: m.mines[0].y + 0.5 }] }, true);
      if (i === 100) order({ kind: 'attack', points: [m.sites[0].near], then: [{ kind: 'move', points: [m.sites[2].near], strength: 1 }, { kind: 'move', points: [at], strength: 1 }] }, false);
      run();
      times.push(performance.now() - t);
    }
    times.sort((a, b) => b - a);
    expect(times.reduce((a, b) => a + b, 0) / times.length).toBeLessThan(limit); // tavallisesti 0,2 ja 0,5 ms
    expect(times[10]).toBeLessThan(8); // yksittäiset roskienkeruut eivät ratkaise
  }, 30_000);
});
