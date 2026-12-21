// Pimeän kaivoksen työläismäärä näkymässä sisältää omat kaivokselle määrätyt, kuten säännöt (canAssignMine).
// Ilman niitä tekoäly näki vapaan paikan ja toisti torjutun keruukäskyn joka talouskierroksella.
import { expect, it } from 'vitest';
import { MINE_WORKERS } from '../src/sim/data';
import { idx } from '../src/sim/types';
import { arena } from './arena';

it('pimeän kaivoksen työläismäärä näkymässä vastaa sääntöjen laskemaa omien osalta', () => {
  const MINE = { x: 70, y: 15 }, tile = idx(MINE.x, MINE.y);
  const a = arena('true', undefined, undefined, { mines: [MINE] });
  // Viisi omaa työläistä kaivaa tätä kaivosta, mutta ovat juuri nyt kotimatkalla kauempana (kaivos ei ole valossa).
  for (let i = 0; i < MINE_WORKERS; i++) {
    const d = a.put(0, 'worker', 22.5, 22.5 + i);
    d.gather = { kind: 'gold', tile, held: true };
    d.carrying = 'gold';
  }
  a.run(1);
  const seen = a.view().mines.find((m) => m.tile === tile)!;
  expect(seen.live).toBe(false);
  const u = a.put(0, 'worker', 17.5, 16.5);
  a.command({ unitIds: [u.id], kind: 'gather', points: [{ x: MINE.x + 1, y: MINE.y + 1 }] });
  expect(u.gather).toBeNull(); // säännöt: kaivos on täynnä
  expect(a.texts()).toContain(`Gold mine already has ${MINE_WORKERS} workers.`);
  expect(seen.workers).toBe(MINE_WORKERS);
});
