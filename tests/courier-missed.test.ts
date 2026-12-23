// Kaksi käskyä peräkkäin kaukaiselle joukolle: ensimmäinen viejä tavoittaa sen, toinen ei. Pelaaja kuulee, ettei viimeinen käsky mennyt perille.
import { describe, expect, it } from 'vitest';
import { TPS, type CommandSpec } from '../src/sim/types';
import { arena, type Arena } from './arena';

const HOME = { x: 20.5, y: 30.5 };
/** Joukko kaukana, neljä viestinviejää kuninkaan luona. Joukko siirtyy pois, kun se on saanut ensimmäisen käskyn. */
function twoOrders(): { a: Arena; id: number; second: number } {
  const a = arena('true', undefined, undefined, { seasons: false, dayNight: false }), k = a.me.king;
  k.x = k.post.x = HOME.x; k.y = k.post.y = HOME.y;
  const u = a.put(0, 'swordsman', 26.5, 30.5); a.run(2);
  for (const p of [u, u.post]) { p.x = 60.5; p.y = 30.5; }
  for (let i = 0; i < 4; i++) a.put(0, 'messenger', HOME.x - 1, HOME.y - 1.5 + i);
  const g = a.b.ghosts.get(u.id)!; a.run(2);
  g.x = g.px = 60.5; g.y = g.py = 30.5; g.missing = false; // omistaja tietää, minne se jäi
  a.command({ unitIds: [u.id], points: [{ x: 62.5, y: 40.5 }], returnHome: false }); a.run(4 * TPS);
  a.command({ unitIds: [u.id], points: [{ x: 62.5, y: 20.5 }], returnHome: false });
  const second = Math.max(...a.b.pending.filter((p) => p.unitIds.includes(u.id)).map((p) => p.order.seq));
  a.until(() => u.orderSeq > 0 && u.current !== null, 60 * TPS);
  for (const p of [u, u.post]) { p.x = 62.5; p.y = 85.5; }
  return { a, id: u.id, second };
}
const missed = (a: Arena): number => a.b.log.filter((l) => l.msg?.k === 'courierLostUnits').length;

describe('viimeinen käsky ei tavoittanut joukkoa', () => {
  it('pelaaja kuulee siitä, vaikka ensimmäinen viejä on kertonut joukosta tällä välin', () => {
    const { a, id, second } = twoOrders();
    a.until(() => a.b.log.some((l) => l.msg?.k === 'courierDelivered'), 120 * TPS);
    expect(missed(a)).toBe(0);
    a.until(() => a.w.units.every((u) => !u.courier), 180 * TPS);
    expect(a.w.byId.get(id)!.orderSeq).toBeLessThan(second);
    expect(missed(a)).toBe(1);
    const g = a.b.ghosts.get(id)!;
    expect(g.lost).toBe(false); // siitä on kuultu, joten se ei ole kadonnut
    expect(g.route.some((leg) => leg.seq === second)).toBe(false);
  });
  // Vain korvaava käsky tekee vanhasta turhan. Jonoon lisätty tai pelkkä asento ei korvaa siirtoa, joka jäi viemättä.
  for (const [how, spec, notices] of [['korvaava', {}, 0], ['jonoon lisätty', { append: true }, 1], ['asento', { kind: 'none', points: [], stance: 'defensive' }, 1]] as const) it(`uudempi käsky (${how}) on jo matkalla: ilmoituksia ${notices}`, () => {
    const { a, id, second } = twoOrders();
    a.until(() => a.b.log.some((l) => l.msg?.k === 'courierDelivered'), 120 * TPS);
    a.command({ unitIds: [id], points: [{ x: 60.5, y: 30.5 }], returnHome: false, ...(spec as Partial<CommandSpec>) });
    expect(a.b.pending.some((p) => p.order.seq > second && p.unitIds.includes(id))).toBe(true);
    a.until(() => !a.w.units.some((u) => u.courier?.order.seq === second), 180 * TPS);
    expect(missed(a)).toBe(notices);
  });
});
