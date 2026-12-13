import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { commandUnits } from '../src/sim/belief';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { createWaves, stepScript } from '../src/sim/enemy';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { T, TPS, idx } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { arena, gap, river } from './arena';

describe('hyökkäykset', () => {
  it('lähtevät viidestä minuutista alkaen kolmen minuutin välein ja kasvavat kahdeksaan', () => {
    const a = arena('true', river, undefined, { faction: 'noble' }); // vihollinen on silloin Brute
    a.raise('barracks', 75, 75, 1);
    const w: World = a.w, waves = createWaves();
    const sent: [number, number][] = [];
    for (w.tick = 1; w.tick <= 30 * 60 * TPS; w.tick++) {
      const before = w.units.length;
      stepScript(w, { owner: 1, patrols: [], waves });
      if (w.units.length > before) { sent.push([w.tick / TPS / 60, w.units.length - before]); w.units.length = before; w.byId.clear(); for (const u of w.units) w.byId.set(u.id, u); }
    }
    expect(sent.map(([t]) => t)).toEqual([5, 8, 11, 14, 17, 20, 23, 26, 29]);
    const sizes = sent.map(([, n]) => n);
    expect(sizes.slice(0, 4)).toEqual([2, 2, 3, 3]); // Bruten ryhmä on 0,7-kertainen mutta vähintään kaksi
    expect(Math.max(...sizes)).toBeLessThanOrEqual(8);
  });

  it('ryhmä tulee oikean sillan kautta päärakennukselle ja tuhoaa sen, sitten kuninkaan', () => {
    const a = arena('true', river);
    const king = a.me.king;
    king.x = king.post.x = 15.5; king.y = king.post.y = 60.5; king.stance = 'dontAttack';
    a.raise('barracks', 75, 75, 1);
    a.s.scripts[0].waves.nextAt = 1;
    a.s.scripts[0].waves.count = 3; // noblella kuusi
    a.run(1);
    const foes = a.w.units.filter((u) => u.team === 1 && u.kind !== 'commander');
    expect(foes).toHaveLength(6);
    a.s.scripts[0].waves.nextAt = Infinity;
    const crossed = new Set<number>();
    let hinted = false;
    a.until(() => {
      for (const f of foes) if (a.w.ground[0][idx(Math.floor(f.x), Math.floor(f.y))] === T.BRIDGE) crossed.add(f.id);
      if (a.view().enemies.length === 0 && a.texts().length > 0) hinted = true;
      return a.view().enemies.length > 0;
    });
    expect(hinted).toBe(false); // ennen näkymistä loki on hiljaa
    expect(crossed.size).toBeGreaterThan(0);
    a.until(() => !a.w.buildings.some((b) => b.team === 0), 6000);
    expect(crossed.size).toBe(6);
    expect(a.texts()).toContain('Vihollinen hyökkää rakennuksen kimppuun: päärakennus.');
    expect(a.texts().filter((t) => t.startsWith('Vihollinen hyökkää')).length).toBeLessThan(4);
    expect(a.texts()).toContain('Päärakennus tuhoutui.');
    expect(a.w.ground[0][idx(15, 15)]).toBe(T.GRASS);
    expect(a.result).toBeNull();
    a.until(() => a.result === 'lost', 6000);
  });

  it('aseistettu joukko kiinnostaa enemmän kuin rakennus', () => {
    const a = arena();
    const king = a.me.king;
    king.x = king.post.x = 15.5; king.y = king.post.y = 70.5;
    const foe = a.put(1, 'swordsman', 18.5, 15.5);
    const order = makeOrder(a.w, 1, { unitIds: [], kind: 'attack', points: [{ x: 15.5, y: 15.5 }], strength: 1 }, [foe], a.w.ground[1]);
    receiveOrder(a.w, foe, order);
    a.until(() => foe.siege !== 0);
    const s = a.put(0, 'swordsman', 18.5, 19.5);
    s.stance = 'dontAttack';
    a.until(() => foe.target === s.id, 40);
    expect(foe.siege).toBe(0);
  });

  it('kaikilla kartoilla ensimmäinen hyökkäys löytää perille', () => {
    for (let i = 0; i < 12; i++) {
      const s = createScenario(practice(`aalto${i}`)), w = s.world, king = w.players[0].king;
      commandUnits(w, w.players[0].belief!, { unitIds: [king.id], kind: 'build', building: 'main', points: [{ x: Math.floor(king.x) - 1, y: Math.floor(king.y) - 1 }], strength: 1 });
      s.scripts[0].waves.nextAt = 40 * TPS;
      let best = Infinity;
      for (let t = 0; t < 180 * TPS && best > 6; t++) {
        stepScenario(s);
        for (const g of s.scripts[0].waves.groups) for (const id of g.ids) { const u = w.byId.get(id); if (u) best = Math.min(best, gap(u, w.players[0].base)); }
      }
      expect(best, `aalto${i}`).toBeLessThanOrEqual(6);
    }
  }, 30_000);
});
