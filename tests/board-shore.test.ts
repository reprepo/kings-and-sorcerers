// Laivaan noustaan rannasta: joukko kävelee rannan kohtaan, josta laivaan yltää, ja käyttöliittymän varoitus noudattaa samaa sääntöä.
import { describe, expect, it } from 'vitest';
import { T, idx } from '../src/sim/types';
import { shipAtShore } from '../src/ui/sea';
import { arena } from './arena';

describe('laivaan nousu rannasta', () => {
  for (const shape of ['suora', 'kulma'] as const) {
    it(`${shape} ranta: joukko pääsee kyytiin juuri silloin, kun käyttöliittymä ei varoita`, () => {
      const sea = (x: number, y: number): boolean => (shape === 'suora' ? x >= 30 : x >= 30 && y >= 30);
      let boarded = 0;
      for (let off = 0.5; off <= 4.01; off += 0.5) {
        const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if (sea(x, y)) t[idx(x, y)] = T.WATER; }, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
        const k = a.me.king; k.x = 26.5; k.y = 27.5;
        const ship = shape === 'suora' ? a.put(0, 'transportShip', 30 + off, 35.5) : a.put(0, 'transportShip', 30 + off * 0.7071, 30 + off * 0.7071);
        const u = a.put(0, 'swordsman', 27.5, 28.5);
        a.run(2);
        a.command({ unitIds: [u.id], kind: 'board', targetId: ship.id, points: [{ x: ship.x, y: ship.y }] });
        a.run(30 * 20);
        if (u.aboard !== 0) boarded++;
        expect(u.aboard !== 0, `${off}`).toBe(shipAtShore((x, y) => a.w.ground[0][idx(x, y)], ship));
      }
      expect(boarded).toBeGreaterThanOrEqual(shape === 'suora' ? 5 : 7); // suoralta rannalta yltää 2,5 ruudun päähän
    }, 120_000);
  }
});
