import { describe, expect, it } from 'vitest';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { addBuilding, canPlaceOn, finishBuilding } from '../src/sim/buildings';
import { commandUnits, observe } from '../src/sim/belief';
import { generateMap } from '../src/sim/mapgen';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import type { BuildingKind, CommandSpec, Faction, UnitKind } from '../src/sim/types';
import { buildView } from '../src/sim/view';
import { addUnit } from '../src/sim/world';
import { arena } from './arena';
import { playBot, SENSIBLE, sensibleWins } from './bot';

describe('tasapaino', () => {
  it('Brute: järkevä rakennusjärjestys kestää hyökkäykset ja voittaa noin 10-20 minuutissa', () => sensibleWins('brute'), 120_000);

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
      a.s.scripts[0].waves.nextAt = 1 + k * 9;
      a.run(a.s.scripts[0].waves.nextAt);
      a.s.scripts[0].waves.nextAt = Infinity;
      a.until(() => !a.w.units.some((u) => u.team === 1 && u.kind !== 'commander'), 3000);
      expect(a.result).toBeNull();
      expect(a.me.king.hp).toBeGreaterThan(250);
      expect(a.w.buildings[0].hp).toBe(1500);
    }
  });
});

describe('nopeus', () => {
  /** Yksi ajo: keskiarvo ja kymmenenneksi pahin askel millisekunteina. */
  function measure(faction: Faction): { average: number; peak: number } {
    const s = createScenario(practice('nopeus', faction)), w = s.world, m = generateMap('nopeus'), at = w.players[0].base;
    const raise = (kind: BuildingKind, x: number, y: number): void => finishBuilding(w, addBuilding(w, 0, kind, x, y));
    raise('main', Math.floor(at.x) - 1, Math.floor(at.y) - 1);
    let walls = 0;
    const sx = at.x < 48 ? 1 : -1, sy = at.y < 48 ? 1 : -1;
    for (const off of [-10, -11, -8]) {
      for (let k = 0; k < 80 && walls < 60; k++) for (const [dx, dy] of [[(-12 + k) * sx, off * sy], [off * sx, (-12 + k) * sy]]) {
        const q = { x: Math.floor(at.x) + dx, y: Math.floor(at.y) + dy };
        if (walls < 60 && k % 9 !== 4 && canPlaceOn(w.ground[0], 'wall', q) === 'ok') { raise('wall', q.x, q.y); walls++; }
      }
    }
    expect(walls).toBe(60);
    const chart = emptyChart();
    drawDisc(chart, w.ground[0], at.x, at.y, 30, 0);
    const kinds: UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'worker', 'worker', faction === 'brute' ? 'giant' : 'mole', 'scout', 'archer'];
    const us = Array.from({ length: 200 }, (_, i) => {
      const u = addUnit(w, 0, kinds[i % 10], { x: at.x + 2.5 + (i % 8) * 0.8, y: at.y + 2.5 + Math.floor(i / 8) * 0.3 }, chart.terrain.slice());
      if (u.kind === 'scout') u.sketch = emptyChart();
      return u;
    });
    observe(w, w.players[0].belief!);
    const order = (spec: Partial<CommandSpec>, worker: boolean): void =>
      commandUnits(w, w.players[0].belief!, { unitIds: us.filter((u) => (u.kind === 'worker') === worker).map((u) => u.id), kind: 'move', points: [], strength: 1, ...spec });
    const run = (): void => { stepScenario(s); buildView(w, w.players[0].belief!); };
    for (let i = 0; i < 100; i++) run();
    const times: number[] = [];
    for (let i = 0; i < 2000; i++) {
      const t = performance.now();
      if (i === 0) {
        const ws = us.filter((u) => u.kind === 'worker');
        commandUnits(w, w.players[0].belief!, { unitIds: ws.slice(0, 5).map((u) => u.id), kind: 'gather', points: [{ x: m.mines[0].x + 0.5, y: m.mines[0].y + 0.5 }], strength: 1 });
        let tree = { x: at.x, y: at.y }, best = Infinity;
        for (let k = 0; k < w.ground[0].length; k++) if (w.ground[0][k] === 1) {
          const p = { x: (k % 96) + 0.5, y: Math.floor(k / 96) + 0.5 }, d = Math.hypot(p.x - at.x, p.y - at.y);
          if (d < best) { best = d; tree = p; }
        }
        commandUnits(w, w.players[0].belief!, { unitIds: ws.slice(5).map((u) => u.id), kind: 'gather', points: [tree], strength: 1 });
      }
      if (i === 100) {
        const nearSites = m.sites.slice().sort((a, b) => Math.hypot(a.near.x - at.x, a.near.y - at.y) - Math.hypot(b.near.x - at.x, b.near.y - at.y));
        order({ kind: 'attack', points: [nearSites[0].near], then: [{ kind: 'move', points: [nearSites[1].near], strength: 1 }, { kind: 'attack', points: [m.enemyBase], strength: 1 }] }, false);
      }
      run();
      times.push(performance.now() - t);
    }
    times.sort((a, b) => b - a);
    return { average: times.reduce((a, b) => a + b, 0) / times.length, peak: times[9] };
  }

  it.each(['brute', 'noble'] as const)('%s: 200 joukkoa ja 60 muuria, askel ja näkymä keskimäärin alle 1,5 ms', (faction) => {
    // Paras kolmesta: koneen muu kuorma ei ratkaise.
    let best = measure(faction);
    for (let k = 0; k < 2 && (best.average > 1.5 || best.peak > 12); k++) { const next = measure(faction); if (next.average < best.average) best = next; }
    expect(best.average).toBeLessThan(1.5);
    expect(best.peak).toBeLessThan(12);
  }, 60_000);
});
