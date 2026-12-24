// Käskyn viejästä ei kuulu ajoissa: näkymä erottaa sen käskystä, jonka viejää voi vielä odottaa. (Testaajan löytö 24.12.: paneelissa
// luki "Käsky matkalla" vielä, kun loki oli jo kertonut jokaisesta viejästä, ettei sitä ole kuulunut takaisin.)
import { expect, it } from 'vitest';
import { TPS } from '../src/sim/types';
import { summarize } from '../src/ui/logic';
import { arena, type Arena } from './arena';

const far = (): { a: Arena; id: number } => {
  const a = arena('true', undefined, undefined, { seasons: false, dayNight: false }), k = a.me.king;
  k.x = k.post.x = 20.5; k.y = k.post.y = 30.5;
  const u = a.put(0, 'swordsman', 26.5, 30.5); a.run(2);
  for (const p of [u, u.post]) { p.x = 60.5; p.y = 30.5; }
  for (let i = 0; i < 3; i++) a.put(0, 'messenger', 19.5, 29 + i);
  a.run(2);
  const g = a.b.ghosts.get(u.id)!; g.x = g.px = 60.5; g.y = g.py = 30.5; g.missing = false;
  return { a, id: u.id };
};
const own = (a: Arena, id: number): [boolean, boolean] => { const u = a.view().own.find((o) => o.id === id)!; return [u.awaiting, u.overdue === true]; };

it('viejän paluuajan mentyä käsky on yhä viemättä, mutta viejä on myöhässä; uusi viejä palauttaa odotuksen', () => {
  const { a, id } = far(), order = (x: number): void => a.command({ unitIds: [id], kind: 'move', points: [{ x, y: 40.5 }], returnHome: false });
  expect(own(a, id)).toEqual([false, false]);
  order(62.5); a.run(4 * TPS);
  expect(own(a, id)).toEqual([true, false]);
  for (const m of a.w.units) if (m.courier) { m.dead = true; m.hp = 0; } // viejä kaatuu yhteyden ulkopuolella
  a.run(5);
  expect(own(a, id)).toEqual([true, false]); // pelaaja ei saa tietää kaatumisesta heti
  a.until(() => a.b.log.some((l) => l.msg?.k === 'courierLate'), 300 * TPS);
  expect(own(a, id)).toEqual([true, true]);
  const s = summarize(a.view().own.filter((u) => u.id === id));
  expect([s.awaiting, s.overdue]).toEqual([1, 1]);
  order(58.5); a.run(2);
  expect(own(a, id)).toEqual([true, false]);
});
