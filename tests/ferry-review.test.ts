// Autolautan ja keräyssukkulan reunatapaukset: jonossa oleva keruu, uudelleenohjattu lautta, lautan omat jonokäskyt ja aamua odottava kyyhky.
import { describe, expect, it } from 'vitest';
import { setTutorialClimate } from '../src/sim/climate';
import { dutyOf, shuttleOf } from '../src/sim/ferry';
import { settleIn } from '../src/sim/pigeons';
import { T, TPS, idx, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

// Saari A (oma) x 4..30, saari B x 46..80 (salmi 31..45), metsä saarella B.
const woods = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const a = x >= 4 && x <= 30 && y >= 4 && y <= 40, b = x >= 46 && x <= 80 && y >= 4 && y <= 40, c = x >= 60 && x <= 92 && y >= 60 && y <= 92;
    t[idx(x, y)] = a || b || c ? T.GRASS : T.WATER;
  }
  for (let y = 18; y <= 23; y++) for (let x = 60; x <= 64; x++) t[idx(x, y)] = T.FOREST;
};
const TREE: Vec = { x: 62.5, y: 20.5 }, TARGET: Vec = { x: 62.5, y: 30.5 };

function forest(): Arena {
  const a = arena('true', woods, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
  const k = a.me.king; k.x = 26.5; k.y = 16.5; k.post = { x: k.x, y: k.y };
  a.run(2);
  return a;
}
const squad = (a: Arena, n: number, kind: 'swordsman' | 'worker' = 'worker'): Unit[] =>
  Array.from({ length: n }, (_, i) => a.put(0, kind, 22.5 + (i % 4), 18.5 + Math.floor(i / 4)));
const said = (a: Arena, k: string): boolean => a.b.log.some((l) => l.msg?.k === k);
const ashore = (us: Unit[]): boolean => us.every((u) => !u.dead && u.aboard === 0 && u.x > 45);

describe('keräyssukkula alkaa, vaikka keruu ei ole vielä käynnissä purkuhetkellä', () => {
  it('siirto toiselle saarelle ja jonossa keruu: lautta jää sukkulaksi ja puu tulee kotiin', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [{ x: 56.5, y: 28.5 }], then: [{ kind: 'gather', points: [TREE] }], ferry: true });
    a.until(() => ashore(us), 180 * TPS);
    a.run(2);
    expect(ship.shuttle?.workers.slice().sort()).toEqual(us.map((u) => u.id).sort());
    const wood = a.me.wood;
    a.until(() => a.me.wood > wood, 300 * TPS);
    expect(us.every((u) => shuttleOf(a.w, u) === ship)).toBe(true);
  }, 240_000);

  it('kyydissä olevien uusi keruukohde: uudelleenohjattu lauttakin jää sukkulaksi', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2), ids = us.map((u) => u.id);
    a.command({ unitIds: ids, kind: 'gather', points: [TREE], ferry: true });
    a.until(() => ship.cargo.length === 2, 60 * TPS);
    a.run(20); // lautta on jo lähtenyt noutorannasta
    a.command({ unitIds: ids, kind: 'gather', points: [{ x: 63.5, y: 22.5 }], ferry: true });
    a.until(() => ashore(us), 180 * TPS);
    a.run(2);
    expect(ship.shuttle?.workers.slice().sort()).toEqual(ids.slice().sort());
    expect(dutyOf(ship)).toBe('shuttle');
  }, 240_000);
});

describe('sukkula ja lautan omat käskyt', () => {
  it('lautalle jonoon annettu käsky menee sukkuloinnin edelle: lautta ei jää sukkulaksi', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [TREE], ferry: true });
    a.command({ unitIds: [ship.id], points: [{ x: 40.5, y: 50.5 }], append: true });
    a.until(() => ashore(us), 180 * TPS);
    a.until(() => ship.y > 45, 120 * TPS);
    expect([ship.shuttle, dutyOf(ship)]).toEqual([null, null]);
    expect(us.every((u) => shuttleOf(a.w, u) === null)).toBe(true);
  }, 240_000);

  it('toisto päällä olevan lautan oma noutovaihe ei estä sukkulaa eikä vie sitä pois laiturista', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: [ship.id], kind: 'none', repeat: true });
    expect(ship.repeat).toBe(true);
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [TREE], ferry: true });
    a.until(() => ashore(us), 180 * TPS);
    a.run(2);
    expect(ship.shuttle).not.toBeNull();
    const dock = { ...ship.shuttle!.dock };
    a.run(10 * TPS, () => { if (ship.shuttle?.leg === 'dock') expect(Math.hypot(ship.x - dock.x, ship.y - dock.y)).toBeLessThan(2.5); });
    expect(ship.current).toBeNull();
  }, 240_000);

  it('sukkuloivan lautan "palaa kotiin" -asetus ei vie sitä pois laiturista', () => {
    const a = forest();
    a.put(0, 'messenger', 25.5, 16.5);
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [TREE], ferry: true });
    a.until(() => ship.shuttle !== null, 180 * TPS);
    a.command({ unitIds: [ship.id], kind: 'none', returnHome: true });
    a.until(() => ship.returnHome, 120 * TPS);
    a.run(5 * TPS, () => expect(ship.active?.home).toBeFalsy());
    expect(ship.shuttle).not.toBeNull();
  }, 240_000);
});

describe('lautan käsky odottaa aamua kyyhkyn mukana', () => {
  it('matkustajat eivät luovu lautasta määräajassa, kun käsky on yhä tiedetysti tulossa', () => {
    const a = forest();
    const loft = a.raise('fortress', 18, 22);
    for (let i = 0; i < 2; i++) settleIn(a.put(0, 'pigeon', 19.5, 23.5), loft);
    const ship = a.put(0, 'transportShip', 38.5, 36.5), us = squad(a, 2, 'swordsman');
    a.run(40);
    setTutorialClimate(a.w, 'summer', true);
    a.run(60);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true, pigeon: true });
    expect(said(a, 'pigeonWaits')).toBe(true);
    const by = us[0].current!.ferryBy!;
    a.run(by - a.w.tick + 5 * TPS);
    expect(us.every((u) => u.current?.kind === 'board')).toBe(true);
    expect(said(a, 'ferryLate')).toBe(false);
    setTutorialClimate(a.w, 'summer', false); // aamu: kyyhky lähtee, ja lautta hakee yhä odottavat
    a.until(() => ship.current !== null, 120 * TPS);
    a.until(() => ashore(us), 240 * TPS);
  }, 240_000);
});

describe('tyhjä autolautta ja sen paluu lähtöpaikkaan', () => {
  const START: Vec = { x: 33.5, y: 10.5 };
  const lift = (ship: Unit) => [ship.current, ...ship.queue].find((s) => s?.riders);

  it('lautta ei lähde tyhjänä eikä väitä kyytiläisten lähteneen, kun he ovat vasta tulossa rantaan', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', START.x, START.y), us = squad(a, 2, 'swordsman');
    a.run(2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    for (const u of us) u.stunUntil = a.w.tick + 35 * TPS; // viivästyvät matkalla rantaan, käsky on yhä voimassa
    a.until(() => ship.ferry !== null, 30 * TPS);
    a.run(30 * TPS);
    expect(said(a, 'ferryEmpty')).toBe(false);
    expect(us.every((u) => u.current?.kind === 'board')).toBe(true);
    a.until(() => ashore(us), 180 * TPS);
    expect(said(a, 'ferryEmpty')).toBe(false);
  }, 120_000);

  it('uudestaan annettu käsky matkalla olevalle lautalle: tyhjäksi jäänyt lautta palaa alkuperäiseen laituriinsa, ei merelle', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', START.x, START.y), us = squad(a, 2, 'swordsman');
    a.run(2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(lift(ship)?.riders?.back?.dest).toEqual(START);
    a.until(() => gap(ship, START) > 3, 20 * TPS);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true }); // sama käsky uudestaan, lautta on jo matkalla
    expect(lift(ship)?.riders?.back?.dest).toEqual(START);
    a.command({ unitIds: us.map((u) => u.id), points: [{ x: 10.5, y: 30.5 }] }); // joukot saavatkin muuta tekemistä
    a.until(() => said(a, 'ferryEmpty'), 90 * TPS);
    a.until(() => gap(ship, START) < 1.5 && ship.current === null, 90 * TPS);
  }, 120_000);

  it('tyhjänä kotiin palaava lautta on vapaa: sama käsky uudestaan saa sen heti takaisin, ja laituri pysyy samana', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', START.x, START.y), us = squad(a, 2, 'swordsman');
    a.run(2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    const by = us[0].current!.ferryBy!;
    ship.stunUntil = by + 5 * TPS; // lautta myöhästyy, ja matkustajat luopuvat
    a.until(() => said(a, 'ferryEmpty'), Math.max(0, by - a.w.tick) + 60 * TPS);
    a.until(() => ship.current?.kind === 'move' && ship.current.id.endsWith('.back'), 5 * TPS);
    a.run(TPS);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(false);
    for (const u of us) expect(u.current).toMatchObject({ kind: 'board', targetId: ship.id });
    expect(lift(ship)?.riders?.back?.dest).toEqual(START);
    a.until(() => ashore(us), 180 * TPS);
  }, 120_000);
});
