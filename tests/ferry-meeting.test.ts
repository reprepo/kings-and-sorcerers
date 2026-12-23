// Autolautan kohtaamispaikka: joukko ja kuljetus lähtevät toisiaan vastaan, ja paikka lasketaan vain omistajan tiedoista.
import { describe, expect, it } from 'vitest';
import { chartRegions, ferryDrop, planFerry, type Carrier, type Rider } from '../src/sim/ferry';
import { T, TPS, idx, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

// Saari A (oma) x 4..30 ja saari B x 46..80, molemmat y 4..90. Salmi x 31..45.
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) t[idx(x, y)] = y >= 4 && y <= 90 && ((x >= 4 && x <= 30) || (x >= 46 && x <= 80)) ? T.GRASS : T.WATER;
};
function setup(shape = isles): Arena {
  const a = arena('true', shape, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
  const k = a.me.king; k.x = 24.5; k.y = 40.5; k.post = { x: k.x, y: k.y };
  a.run(2);
  return a;
}
const map = (shape = isles): Uint8Array => { const t = new Uint8Array(96 * 96); shape(t); return t; };
const squad = (a: Arena, n: number): Unit[] => Array.from({ length: n }, (_, i) => a.put(0, 'swordsman', 26.5 + (i % 3), 38.5 + Math.floor(i / 3)));
const rider = (id: number, x: number, y: number, o: Partial<Rider> = {}): Rider => ({ id, kind: 'swordsman', x, y, ...o });
const ship = (x: number, y: number, o: Partial<Carrier> = {}): Carrier => ({ id: 90, kind: 'transportShip', x, y, ...o });

describe('lautta ja joukko kohtaavat', () => {
  it('laiva rannan suunnassa kaukana: joukko kävelee sitä vastaan, ja molemmat ovat perillä lähes yhtä aikaa', () => {
    const a = setup(), us = squad(a, 3), c = a.put(0, 'transportShip', 33.5, 75.5);
    a.me.king.y = 70.5; a.me.king.post = { x: 24.5, y: 70.5 }; a.put(0, 'minicommander', 24.5, 41.5); a.run(2); // sekä laiva että joukko ovat yhteydessä
    a.command({ unitIds: us.map((u) => u.id), points: [{ x: 62.5, y: 40.5 }], ferry: true });
    const at = us[0].current!.dest;
    expect(at.y).toBeGreaterThan(45);
    expect(at.y).toBeLessThan(70);
    let walked = 0, sailed = 0;
    a.until(() => {
      if (!walked && us.every((u) => u.aboard === c.id || gap(u, u.current!.slots.get(u.id)!) <= 1.5)) walked = a.w.tick;
      if (!sailed && c.current?.riders) sailed = a.w.tick;
      return walked > 0 && sailed > 0;
    }, 60 * TPS);
    expect(Math.abs(walked - sailed)).toBeLessThan(6 * TPS);
    a.until(() => us.every((u) => u.aboard === 0 && u.x > 45), 120 * TPS);
  }, 120_000);

  it('vieressä oleva laiva ei lähetä joukkoa kävelemään turhaan', () => {
    const t = planFerry(map(), { x: 62.5, y: 40.5 }, [rider(1, 29.5, 40.5)], [ship(32.5, 40.5)])!.trips[0];
    expect(gap(t.board, { x: 29.5, y: 40.5 })).toBeLessThan(3);
  });

  it('ranta, jolle ei pääse kävellen, ei kelpaa kohtaamispaikaksi', () => {
    const wall = (t: Uint8Array): void => { isles(t); for (let x = 4; x <= 30; x++) t[idx(x, 50)] = T.MOUNTAIN; };
    const t = planFerry(map(wall), { x: 62.5, y: 75.5 }, [rider(1, 28.5, 40.5)], [ship(33.5, 75.5)])!.trips[0];
    expect(t.board.y).toBeLessThan(50);
    expect(t.drop.y).toBeGreaterThan(60);
  });

  it('hitain ja kauimmainen matkustaja ratkaisee: paikka on lähempänä häntä kuin nopean yksin', () => {
    const near = rider(1, 29.5, 60.5), far = rider(2, 29.5, 30.5), c = ship(33.5, 80.5), to = { x: 62.5, y: 45.5 };
    const alone = planFerry(map(), to, [near], [c])!.trips[0], both = planFerry(map(), to, [near, far], [c])!.trips[0];
    expect(both.board.y).toBeLessThan(alone.board.y);
  });

  it('kaukaisen laivan käskyn vienti lasketaan mukaan: joukko ehtii kävellä pidemmälle', () => {
    const to = { x: 62.5, y: 70.5 }, us = [rider(1, 29.5, 30.5)];
    const now = planFerry(map(), to, us, [ship(33.5, 70.5)])!.trips[0], later = planFerry(map(), to, us, [ship(33.5, 70.5, { delay: 10 * TPS })])!.trips[0];
    expect(later.board.y).toBeGreaterThan(now.board.y);
  });

  describe('laiva tutkimattomassa ruudussa lähellä maata', () => {
    // Salmen keskellä on tuntematon laikku, ja laivan vieressä yksi tunnettu maaruutu: laikku lasketaan silloin mahdolliseksi maaksi.
    const fog = (t: Uint8Array): void => { isles(t); for (let y = 36; y <= 44; y++) for (let x = 35; x <= 41; x++) t[idx(x, y)] = T.UNKNOWN; t[idx(38, 40)] = T.GRASS; };
    const c = ship(37.5, 40.5), to = { x: 62.5, y: 40.5 };
    it('purkuranta löytyy', () => {
      expect(ferryDrop(map(fog), to, c)).toEqual(ferryDrop(map(), to, c));
    });
    it('laiva kelpaa lautaksi ja noutaa joukon rannasta', () => {
      const plan = planFerry(map(fog), to, [rider(1, 29.5, 40.5)], [c])!;
      expect(plan.stranded).toEqual([]);
      expect(plan.trips[0].pickup.x).toBeLessThan(33);
      expect(plan.trips[0].drop.x).toBeGreaterThan(44);
      expect(plan.trips[0].carrier).toEqual(c);
    });
    // Lähin tunnettu vesi on kahden ruudun tasku tuntemattoman vyön sisällä: siltä ei pääse kummankaan saaren rantaan.
    const pocket = (t: Uint8Array): void => { fog(t); t[idx(38, 40)] = T.UNKNOWN; for (const y of [37, 43]) t[idx(38, y)] = T.GRASS; t[idx(37, 40)] = t[idx(38, 40)] = T.WATER; };
    for (const [where, at] of [['vieressä', ship(36.5, 40.5)], ['taskussa', ship(37.5, 40.5)]] as const) it(`irrallinen vesitasku, laiva ${where}: purku- ja noutoranta löytyvät avomereltä`, () => {
      const r = chartRegions(map(pocket));
      expect(r.sea[idx(37, 40)]).not.toBe(0);
      expect(r.sea[idx(37, 40)]).not.toBe(r.sea[idx(33, 40)]);
      expect(ferryDrop(map(pocket), to, at)).toEqual(ferryDrop(map(), to, at));
      const plan = planFerry(map(pocket), to, [rider(1, 29.5, 40.5)], [at])!;
      expect(plan.stranded).toEqual([]);
      expect(plan.trips[0].pickup.x).toBeLessThan(33);
      expect(plan.trips[0].drop.x).toBeGreaterThan(44);
    });
    it('maan ympäröimä tuntematon lampi ei kelpaa mereksi', () => {
      const pond = (t: Uint8Array): void => { isles(t); for (let y = 38; y <= 42; y++) for (let x = 10; x <= 14; x++) t[idx(x, y)] = T.UNKNOWN; };
      expect(ferryDrop(map(pond), to, ship(12.5, 40.5))).toBeNull();
    });
  });

  it('ilmakuljetusta vastaan kävellään kohteen suuntaan', () => {
    const from: Vec = { x: 10.5, y: 40.5 }, t = planFerry(map(), { x: 62.5, y: 40.5 }, [rider(1, from.x, from.y)], [ship(24.5, 40.5, { kind: 'airTransport' })])!.trips[0];
    expect(t.air).toBe(true);
    expect(t.board.x).toBeGreaterThan(from.x + 1);
    expect(t.board.x).toBeLessThan(24.5);
  });

  it('paikka lasketaan siitä, missä omistaja luulee kaukaisen laivan olevan', () => {
    const plan = (moved: boolean): Vec => {
      const a = setup(), us = squad(a, 2), c = a.put(0, 'transportShip', 33.5, 75.5);
      a.put(0, 'messenger', 24.5, 41.5);
      if (moved) { c.x = 38.5; c.y = 88.5; c.post = { x: c.x, y: c.y }; } // omistaja ei ole kuullut siirrosta
      expect(a.own(c)?.live).toBe(false);
      a.command({ unitIds: us.map((u) => u.id), points: [{ x: 62.5, y: 60.5 }], ferry: true });
      return us[0].current!.dest;
    };
    expect(plan(true)).toEqual(plan(false));
  });
});
