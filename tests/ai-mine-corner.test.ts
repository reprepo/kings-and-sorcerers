// Kaivos, josta on nähty vain osa (src/ai/mines.ts). FFA-ottelussa j9-f5 kaivoksen vasen yläruutu oli botin kartalla tuntematon:
// viereinen ruutu luultiin kulmaksi, keräyskäsky osui nurmikolle ja raukesi, ja 13 työläistä seisoi jouten 25 minuuttia
// kulta lopussa. Toinen tunnettu kaivos jäi kokeilematta (docs/VAIHE6.md, Kaivos, josta on nähty vain osa).
import { describe, expect, it } from 'vitest';
import { createEconomy, expansionSite, runEconomy } from '../src/ai/economy';
import { SKILLS } from '../src/ai/levels';
import { createMind, look, type Mind } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { T, TPS, type GameView, type MineView, type Vec } from '../src/sim/types';
import { MIN, N, building, stage, unit, type Stage } from './ai-stage';

const mine = (x: number, y: number, size = 2, gold = 6500): MineView =>
  ({ tile: y * N + x, x, y, size, gold, maxGold: gold, workers: 0, maxWorkers: 5, big: size === 3, live: false, seenAt: 1 });
const paint = (v: GameView, x: number, y: number, size: number, unknown: readonly (readonly [number, number])[] = []): void => {
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) v.chart.terrain[(y + dy) * N + x + dx] = T.MINE;
  for (const [dx, dy] of unknown) v.chart.terrain[(y + dy) * N + x + dx] = T.UNKNOWN;
};
/** Paikka pelaajan tukikohdasta kohti kartan keskustaa. */
const inward = (v: GameView, dx: number, dy: number): Vec =>
  ({ x: Math.round(v.base.x + (v.base.x > N / 2 ? -dx : dx)), y: Math.round(v.base.y + (v.base.y > N / 2 ? -dy : dy)) });

/** Rahaton botti, jolla on kotona kolme joutilasta työläistä ja runsaasti puuta: kaikkien pitäisi louhia. */
function idle(change: (v: GameView) => void): { s: Stage; m: Mind } {
  const s = stage((v) => {
    v.tick = 38 * MIN;
    v.resources = { gold: 8, wood: 4000, foodUsed: 40, foodCap: 200 };
    v.buildings = [building(50, 'fortress', Math.floor(v.base.x) - 1, Math.floor(v.base.y) - 1)];
    v.own = [unit(v, 1, 'commander', { x: v.base.x, y: v.base.y + 3, hp: 500, maxHp: 500 })];
    for (let i = 0; i < 3; i++) v.own.push(unit(v, 100 + i, 'worker', { x: v.base.x - 3, y: v.base.y + i }));
    v.enemies = []; v.enemyBuildings = [];
    v.liveTerrain.fill(T.UNKNOWN); // muuten alkuperäisen kartan kaivos ja metsä näkyisivät
    change(v);
  }, 'classic');
  const m = createMind(s.game, SKILLS.hard, new Dice('kaivos'));
  look(m);
  return { s, m };
}
/** Mille ruuduille keräyskäskyt menevät, kun työläiset eivät lähde liikkeelle. */
function digs(o: { s: Stage; m: Mind }, seconds: number): number[] {
  const e = createEconomy(), out: number[] = [];
  for (let t = 0; t < seconds * 2; t++) {
    look(o.m); o.s.orders.length = 0; runEconomy(o.m, e);
    for (const c of o.s.orders) if (c.kind === 'gather') out.push(Math.floor(c.points[0].y) * N + Math.floor(c.points[0].x));
    o.s.view.tick += TPS / 2;
  }
  return out;
}

describe('kaivos, josta on nähty vain osa', () => {
  const corners: [string, number, [number, number][], boolean][] = [
    ['vasen yläruutu puuttuu', 2, [[0, 0]], true],
    ['vasen yläruutu puuttuu eikä kaivoksen tietoja ole', 2, [[0, 0]], false],
    ['oikea alaruutu puuttuu', 2, [[1, 1]], true],
    ['vain oikea alaruutu näkyy', 2, [[0, 0], [1, 0], [0, 1]], false],
    ['ison kaivoksen yläreuna ja keskiruutu puuttuvat', 3, [[0, 0], [1, 0], [2, 0], [1, 1]], true],
  ];
  for (const [name, size, unknown, info] of corners) it(`keräyskäsky osuu kaivokseen: ${name}`, () => {
    const o = idle((v) => { const p = inward(v, 24, 8); paint(v, p.x, p.y, size, unknown); if (info) v.mines = [mine(p.x, p.y, size)]; });
    const hits = digs(o, 1);
    expect(hits.length).toBeGreaterThan(0);
    for (const t of hits) expect(o.s.view.chart.terrain[t]).toBe(T.MINE);
  });

  it('tyhjäksi tiedettyyn kaivokseen ei lähetetä, vaikka sen kulma on tuntematon', () => {
    const o = idle((v) => { const p = inward(v, 24, 8); paint(v, p.x, p.y, 2, [[0, 0]]); v.mines = [mine(p.x, p.y, 2, 0)]; });
    expect(digs(o, 1)).toEqual([]);
  });

  it('laajennus suunnitellaan kaivoksen oikean keskipisteen mukaan', () => {
    let at: Vec = { x: 0, y: 0 };
    const o = idle((v) => { at = inward(v, 24, 8); paint(v, at.x, at.y, 2, [[0, 0]]); v.mines = [mine(at.x, at.y)]; });
    expect(expansionSite(o.m)).toEqual({ x: at.x + 1, y: at.y + 1 });
  });
});

it('kun sama keräyskäsky ei saa työläisiä liikkeelle, kokeillaan toista kaivosta', () => {
  let near: Vec = { x: 0, y: 0 }, far: Vec = near;
  const o = idle((v) => {
    near = inward(v, 24, 8); far = inward(v, 34, 20);
    paint(v, near.x, near.y, 2); paint(v, far.x, far.y, 2); v.mines = [mine(near.x, near.y), mine(far.x, far.y)];
  });
  const tiles = digs(o, 20), on = (p: Vec) => (t: number): boolean => { const x = t % N, y = (t - x) / N; return x >= p.x && x < p.x + 2 && y >= p.y && y < p.y + 2; };
  expect(on(near)(tiles[0])).toBe(true); // lähin ensin
  expect(tiles.some(on(far))).toBe(true);
});
