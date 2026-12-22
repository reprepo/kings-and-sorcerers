import { describe, expect, it } from 'vitest';
import { clearChart, coverTiles, drawDisc, emptyChart, mergeChart } from '../src/sim/chart';
import { forge } from '../src/sim/forge';
import { MAP_SIZE, T, idx, type Mark } from '../src/sim/types';

const truth = new Uint8Array(MAP_SIZE * MAP_SIZE).map((_, i) => i % 3);
const mark = (id: number, x: number, y: number, tick: number): Mark => ({ id, kind: 'swordsman', x, y, tick });
const known = (t: Uint8Array): number => t.filter((v) => v !== T.UNKNOWN).length;

describe('drawDisc', () => {
  it('piirtää totuuden ympyrään ja kertoo maaston muutoksesta', () => {
    const c = emptyChart();
    expect(drawDisc(c, truth, 20.5, 20.5, 3, 7)).toBe(true);
    expect(c.terrain[idx(23, 20)]).toBe(truth[idx(23, 20)]);
    expect(c.terrain[idx(23, 23)]).toBe(T.UNKNOWN);
    expect(known(c.terrain)).toBe(29);
    expect(c.seenAt[idx(20, 20)]).toBe(7);
    expect(c.seenAt[idx(30, 20)]).toBe(-1);
    expect(drawDisc(c, truth, 20.5, 20.5, 3, 9)).toBe(false);
    expect(c.seenAt[idx(20, 20)]).toBe(9);
  });

  it('leikkautuu kartan reunaan', () => {
    const c = emptyChart();
    drawDisc(c, truth, 0.5, 0.5, 2, 1);
    expect(known(c.terrain)).toBe(6);
    expect(c.terrain[idx(MAP_SIZE - 1, 0)]).toBe(T.UNKNOWN);
  });
});

describe('mergeChart', () => {
  it('uudempi ruutu voittaa, vanhempi ei', () => {
    const into = emptyChart(), sketch = emptyChart();
    into.terrain.set([T.GRASS, T.GRASS]); into.seenAt.set([10, 10]);
    sketch.terrain.set([T.WATER, T.WATER, T.FOREST]); sketch.seenAt.set([11, 9, 0]);
    expect(mergeChart(into, sketch)).toEqual({ newTiles: 1, newMarks: 0, changed: true });
    expect([...into.terrain.slice(0, 4)]).toEqual([T.WATER, T.GRASS, T.FOREST, T.UNKNOWN]);
    expect([...into.seenAt.slice(0, 4)]).toEqual([11, 10, 0, -1]);
    expect(mergeChart(into, sketch)).toEqual({ newTiles: 0, newMarks: 0, changed: false });
  });

  it('poistaa merkinnän vain, jos paikka nähtiin myöhemmin tyhjänä', () => {
    const into = emptyChart(), sketch = emptyChart();
    for (const m of [mark(1, 20.5, 20.5, 5), mark(2, 21.5, 20.5, 50), mark(3, 60.5, 60.5, 5)]) into.marks.set(m.id, m);
    drawDisc(sketch, truth, 20.5, 20.5, 4, 30);
    expect(mergeChart(into, sketch).changed).toBe(true);
    expect([...into.marks.keys()]).toEqual([2, 3]);
  });

  it('korvaa merkinnän uudemmalla ja kopioi sen', () => {
    const into = emptyChart(), sketch = emptyChart();
    into.marks.set(1, mark(1, 5, 5, 10));
    into.marks.set(2, mark(2, 8, 8, 40));
    sketch.marks.set(1, mark(1, 6, 6, 20));
    sketch.marks.set(2, mark(2, 9, 9, 30));
    sketch.marks.set(3, mark(3, 7, 7, 20));
    expect(mergeChart(into, sketch)).toEqual({ newTiles: 0, newMarks: 1, changed: true });
    expect([1, 2, 3].map((id) => into.marks.get(id)!.x)).toEqual([6, 8, 7]);
    sketch.marks.get(1)!.x = 90;
    expect(into.marks.get(1)!.x).toBe(6);
  });

  it('ei herätä merkintää, jonka paikka on jo nähty myöhemmin tyhjänä', () => {
    const into = emptyChart(), sketch = emptyChart();
    drawDisc(into, truth, 20.5, 20.5, 4, 100);
    sketch.marks.set(1, mark(1, 20.5, 20.5, 60));
    expect(mergeChart(into, sketch)).toEqual({ newTiles: 0, newMarks: 0, changed: false });
    expect(into.marks.size).toBe(0);
  });
});

describe('forge', () => {
  it('väärennös siirtyy kartalle piirroksen mukana', () => {
    const into = emptyChart(), sketch = emptyChart();
    drawDisc(sketch, truth, 20.5, 20.5, 4, 30);
    sketch.marks.set(1, mark(1, 20.5, 20.5, 30));
    into.marks.set(1, mark(1, 20.5, 20.5, 10));
    const fake = mark(99, 22.5, 20.5, 30);
    forge(sketch, [
      { type: 'terrain', tile: idx(20, 20), value: T.BRIDGE },
      { type: 'terrain', tile: idx(50, 50), value: T.BRIDGE }, // scout ei käynyt täällä
      { type: 'terrain', tile: idx(21, 20), value: T.UNKNOWN },
      { type: 'addMark', mark: fake },
      { type: 'removeMark', id: 1 },
    ]);
    expect(sketch.seenAt[idx(20, 20)]).toBe(30);
    mergeChart(into, sketch);
    expect(into.terrain[idx(20, 20)]).toBe(T.BRIDGE);
    expect(into.terrain[idx(50, 50)]).toBe(T.BRIDGE);
    expect(into.terrain[idx(21, 20)]).toBe(T.UNKNOWN);
    expect([...into.marks.values()]).toEqual([fake]);
  });
});

describe('uudelleen käytetty piirros', () => {
  it('ympyrän ulkopuolelle piirretyt ruudut siirtyvät kartalle ja tyhjenevät seuraavalla kerralla', () => {
    const sketch = emptyChart(), into = emptyChart(), far = [idx(60, 60), idx(61, 60)];
    clearChart(sketch); // tästä alkaen piirros muistaa vain muuttuneen välin
    drawDisc(sketch, truth, 20.5, 20.5, 3, 7);
    for (const t of far) { sketch.terrain[t] = T.BUILDING; sketch.seenAt[t] = 7; }
    coverTiles(sketch, far);
    mergeChart(into, sketch);
    for (const t of far) expect(into.terrain[t]).toBe(T.BUILDING);
    clearChart(sketch);
    expect(known(sketch.terrain)).toBe(0);
    expect(sketch.seenAt.every((v) => v === -1)).toBe(true);
  });
  it('väärennetty ruutu kaukana muusta piirroksesta siirtyy kartalle', () => {
    const sketch = emptyChart(), into = emptyChart();
    clearChart(sketch);
    drawDisc(sketch, truth, 20.5, 20.5, 3, 7);
    forge(sketch, [{ type: 'terrain', tile: idx(70, 70), value: T.BRIDGE }]);
    mergeChart(into, sketch);
    expect(into.terrain[idx(70, 70)]).toBe(T.BRIDGE);
  });
});
