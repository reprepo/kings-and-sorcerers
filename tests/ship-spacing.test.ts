// Laivat eivät kasaudu: telakan kokoontumispisteeseen ja yhteen kohtaan käsketty laivasto levittäytyvät veteen.
import { describe, expect, it } from 'vitest';
import { syncHoldings } from '../src/sim/belief';
import { train } from '../src/sim/buildings';
import { SHIP_LENGTH, orderTargets, shipsApart } from '../src/sim/orders';
import { T, TPS, idx, type ProductKind, type UnitKind, type Vec } from '../src/sim/types';
import { SHIP_BOX, SHIP_KINDS } from '../src/render/ships';
import type { Building, Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

/** Salmi x = 45..56 erottaa saaret, kuten tests/naval-war.test.ts. */
function sea(t: Uint8Array): void {
  for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER;
}
const isles = (): Arena => arena('true', sea, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
const buy = (a: Arena, b: Building, kind: ProductKind): string => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
const radio = (a: Arena): void => { a.raise('futuristicTech', 4, 4, 0); };
const p = (x: number, y: number): Vec => ({ x, y });
/** Parit, joiden paikat ovat liian lähekkäin (shipsApart). */
function crowded(berths: { at: Vec; kind: UnitKind }[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < berths.length; i++) for (let j = i + 1; j < berths.length; j++) {
    const a = berths[i]!, b = berths[j]!;
    if (!shipsApart(a.at, a.kind, b.at, b.kind)) out.push(`${a.kind}@${a.at.x},${a.at.y} ${b.kind}@${b.at.x},${b.at.y}`);
  }
  return out;
}

describe('laivojen väli', () => {
  it('paikkojen väli perustuu piirroksen leveyteen', () => {
    for (const k of SHIP_KINDS) expect(SHIP_LENGTH[k], k).toBe(SHIP_BOX[k].tiles);
    // Kaksi taistelulaivaa vierekkäin: vähintään 3 ruutua sivusuunnassa, mutta pystysuunnassa riittää 2,1.
    expect(shipsApart(p(10, 10), 'battleship', p(12.5, 10), 'battleship')).toBe(false);
    expect(shipsApart(p(10, 10), 'battleship', p(13.2, 10), 'battleship')).toBe(true);
    expect(shipsApart(p(10, 10), 'battleship', p(10, 12.2), 'battleship')).toBe(true);
    expect(shipsApart(p(10, 10), 'fighterShip', p(11.5, 11.5), 'fighterShip')).toBe(false);
  });

  it('telakan kokoontumispisteeseen tulevat laivat asettuvat eri paikkoihin', () => {
    const a = isles();
    a.me.gold = 50000; a.me.wood = 50000;
    for (const x of [30, 33, 36]) a.raise('farm', x, 30);
    a.raise('farm', 30, 40); a.raise('farm', 33, 40);
    a.raise('fortress', 26, 14);
    const yard = a.raise('shipyard', 42, 30);
    const rally = p(50.5, 60.5);
    yard.rally = { kind: 'move', at: rally };
    for (let i = 0; i < 8; i++) expect(buy(a, yard, 'fighterShip')).toBe('ok');
    const berths = new Map<number, Vec>();
    const ships = (): Unit[] => a.w.units.filter((u) => u.kind === 'fighterShip' && !u.dead);
    a.until(() => {
      for (const s of ships()) if (!berths.has(s.id) && s.active) berths.set(s.id, s.active.points[s.active.points.length - 1]!);
      return berths.size === 8;
    }, 8 * 30 * TPS);
    a.run(40 * TPS);
    expect(crowded([...berths.values()].map((at) => ({ at, kind: 'fighterShip' as const })))).toEqual([]);
    for (const s of ships()) {
      expect(gap(s, rally)).toBeLessThan(7);
      expect(gap(s, berths.get(s.id)!)).toBeLessThan(1.2); // laiva on omalla paikallaan eikä kasassa muiden kanssa
    }
  });

  it('yhteen kohtaan käsketty laivasto levittäytyy', () => {
    const a = isles();
    radio(a);
    const kinds = ['battleship', 'battleship', 'fighterShip', 'antiAirShip', 'transportShip', 'fighterShip', 'battleship', 'fighterShip', 'antiAirShip', 'transportShip', 'fighterShip', 'battleship'] as const;
    const fleet = kinds.map((k, i) => a.put(0, k, 47.5 + (i % 4) * 2, 10.5 + Math.floor(i / 4) * 2));
    a.run(2);
    const goal = p(50.5, 70.5);
    const t = orderTargets([goal], fleet, a.b.chart.terrain);
    expect(crowded(fleet.map((s) => ({ at: t.slots.get(s.id)!, kind: s.kind })))).toEqual([]);
    a.command({ unitIds: fleet.map((s) => s.id), kind: 'move', points: [goal] });
    a.run(90 * TPS);
    for (const s of fleet) expect(gap(s, goal)).toBeLessThan(9);
  });
});
