import { describe, expect, it } from 'vitest';
import { commandUnits } from '../src/sim/belief';
import { createWaves, stepWaves } from '../src/sim/enemy';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { T, TPS, idx } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { arena, gap, river } from './arena';

describe('hyökkäykset', () => {
  it('lähtevät viidestä minuutista alkaen kolmen minuutin välein ja kasvavat kahdeksaan', () => {
    const a = arena('true', river);
    const w: World = a.w, waves = createWaves();
    const sent: [number, number][] = [];
    for (w.tick = 1; w.tick <= 30 * 60 * TPS; w.tick++) {
      const before = w.units.length;
      stepWaves(w, waves);
      if (w.units.length > before) { sent.push([w.tick / TPS / 60, w.units.length - before]); w.units.length = before; w.byId.clear(); for (const u of w.units) w.byId.set(u.id, u); }
    }
    expect(sent).toEqual([[5, 2], [8, 3], [11, 4], [14, 5], [17, 6], [20, 7], [23, 8], [26, 8], [29, 8]]);
  });

  it('ryhmä tulee oikean sillan kautta päärakennukselle ja tuhoaa sen, sitten kuninkaan', () => {
    const a = arena('true', river);
    const king = a.w.commanders[0];
    king.x = king.post.x = 15.5; king.y = king.post.y = 60.5; king.stance = 'dontAttack';
    a.s.waves.nextAt = 1;
    a.s.waves.count = 4; // kuusi
    a.run(1);
    const foes = a.w.units.filter((u) => u.team === 1 && u.kind !== 'commander');
    expect(foes).toHaveLength(6);
    a.s.waves.nextAt = Infinity;
    const crossed = new Set<number>();
    let hinted = false;
    a.until(() => {
      for (const f of foes) if (a.w.terrain[idx(Math.floor(f.x), Math.floor(f.y))] === T.BRIDGE) crossed.add(f.id);
      if (a.view().enemies.length === 0 && a.texts().length > 0) hinted = true;
      return a.view().enemies.length > 0;
    });
    expect(hinted).toBe(false); // ennen näkymistä loki on hiljaa
    expect(crossed.size).toBeGreaterThan(0);
    a.until(() => a.w.buildings.length === 0, 6000);
    expect(crossed.size).toBe(6);
    expect(a.texts()).toContain('Vihollinen hyökkää rakennuksen kimppuun: päärakennus.');
    expect(a.texts().filter((t) => t.startsWith('Vihollinen hyökkää')).length).toBeLessThan(4);
    expect(a.texts()).toContain('Päärakennus tuhoutui.');
    expect(a.w.terrain[idx(15, 15)]).toBe(T.GRASS);
    expect(a.result).toBeNull();
    a.until(() => a.result === 'lost', 6000);
  });

  it('aseistettu joukko kiinnostaa enemmän kuin rakennus', () => {
    const a = arena();
    const king = a.w.commanders[0];
    king.x = king.post.x = 15.5; king.y = king.post.y = 70.5;
    const foe = a.put(1, 'swordsman', 18.5, 15.5);
    a.until(() => foe.siege !== 0);
    const s = a.put(0, 'swordsman', 18.5, 19.5);
    s.stance = 'dontAttack';
    a.until(() => foe.target === s.id, 40);
    expect(foe.siege).toBe(0);
  });

  it('omat joukot eivät hyökkää vihollisen linnaan eivätkä omiin rakennuksiin', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 80.5, 76.5);
    a.w.commanders[1].x = a.w.commanders[1].post.x = 10.5;
    a.run(100);
    expect(u.target).toBe(0);
    expect(a.w.terrain[idx(80, 80)]).toBe(T.KEEP);
  });

  it('kaikilla kartoilla ensimmäinen hyökkäys löytää perille', () => {
    for (let i = 0; i < 12; i++) {
      const s = createScenario(`aalto${i}`), w = s.world, king = w.commanders[0];
      commandUnits(w, s.belief, { unitIds: [king.id], kind: 'build', building: 'main', points: [{ x: Math.floor(king.x) - 1, y: Math.floor(king.y) - 1 }], strength: 1 });
      s.waves.nextAt = 40 * TPS;
      let best = Infinity;
      for (let t = 0; t < 180 * TPS && best > 6; t++) {
        stepScenario(s);
        for (const g of s.waves.groups) for (const id of g.ids) { const u = w.byId.get(id); if (u) best = Math.min(best, gap(u, w.bases[0])); }
      }
      expect(best, `aalto${i}`).toBeLessThanOrEqual(6);
    }
  }, 30_000);
});
