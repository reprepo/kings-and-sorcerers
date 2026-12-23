// Lopun kartan väärennökset ilman piirtoa: rajat, ryhmät ja tekijän väri.
import { describe, expect, it } from 'vitest';
import { around, clusters, lieBounds, lieColor, spotsOf } from '../src/render/lie-places';
import { T, idx, type RevealLie } from '../src/sim/types';

const N = 96, man = (x: number, y: number) => ({ kind: 'giant' as const, x, y, faction: 'brute' as const });

describe('väärennösten paikat', () => {
  it('rajat kattavat maaston, joukot, rakennukset, miinat ja käskyn kohteet', () => {
    const l: RevealLie = { by: 1, delivered: true, tiles: [idx(10, 20), T.FOREST], goneUnits: [man(30, 25)], goneHouses: [{ kind: 'farm', x: 40, y: 60, size: 2, faction: 'noble' }] };
    const b = lieBounds(l, N)!;
    expect([b.x0 < 10.5, b.y0 < 20.5, b.x1 > 41, b.y1 > 61]).toEqual([true, true, true, true]);
    const o = lieBounds({ by: 0, delivered: true, order: { kind: 'move', from: { x: 5, y: 5 }, to: { x: 50, y: 8 }, was: { x: 9, y: 70 } } }, N)!;
    expect([o.x0, o.y0, o.x1, o.y1]).toEqual([4, 4, 51, 71]);
    expect(lieBounds({ delivered: false }, N)).toBeNull(); // tiedustelija ei koskaan lähtenyt: kartalla ei ole mitään
  });

  it('lähekkäiset kohdat ovat yksi ryhmä ja kaukaiset omansa', () => {
    const spots = spotsOf({ by: 1, delivered: true, units: [man(10, 10), man(12, 11), man(60, 60), man(15, 12)] }, N);
    expect(clusters(spots, 3).map((c) => c.length).sort()).toEqual([1, 3]);
  });

  it('kehä kiertää jokaisen kohdan, ja pitkän joen kehä pysyy kapeana', () => {
    const river = Array.from({ length: 30 }, (_, i) => ({ x: 10 + i, y: 10 + i, r: 0.7 })), path = around(river, 0.6);
    let area = 0;
    path.forEach((p, i) => { const q = path[(i + 1) % path.length]!; area += (p.x * q.y - q.x * p.y) / 2; });
    expect(Math.abs(area)).toBeGreaterThan(42);
    expect(Math.abs(area)).toBeLessThan(130); // ympyrä samojen päiden ympärillä olisi yli 1 300
  });

  it('kehän väri on tekijän, ja alun tiedustelijalla ei ole tekijää', () => {
    expect([lieColor({ by: 0, delivered: true }), lieColor({ by: 1, delivered: true }), lieColor({ by: 1, color: 4, delivered: true }), lieColor({ delivered: true })]).toEqual([0, 1, 4, null]);
  });
});
