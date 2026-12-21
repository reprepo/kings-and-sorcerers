import { describe, expect, it } from 'vitest';
import { SHIP_REPAIR_REACH } from '../src/sim/workers';
import { T, idx } from '../src/sim/types';
import { maxHpOf } from '../src/sim/world';
import { arena } from './arena';

// Salmi x = 20..30 (vettä), maata x < 20. Kuningas (17.5, 15.5) on lähellä, joten käsky menee heti perille.
const sea = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 20; x <= 30; x++) t[idx(x, y)] = T.WATER; };

describe('työläinen korjaa laivan rannasta', () => {
  for (const off of [1.5, 2.0, 2.3, 2.6, 2.75]) {
    it(`laiva ${off} ruudun päässä rannasta korjataan (ulottuma ${SHIP_REPAIR_REACH})`, () => {
      const a = arena('true', sea, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
      a.me.gold = 5000; a.me.wood = 5000;
      const ship = a.put(0, 'fighterShip', 20 + off, 17.5);
      ship.hp = Math.round(maxHpOf(a.w, ship) * 0.5);
      const worker = a.put(0, 'worker', 17.5, 18.5);
      a.run(2);
      a.command({ unitIds: [worker.id], kind: 'repair', points: [{ x: ship.x, y: ship.y }], targetId: ship.id });
      a.run(40 * 20);
      expect(ship.hp).toBe(maxHpOf(a.w, ship));
    });
  }
});
