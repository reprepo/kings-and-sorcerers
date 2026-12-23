// Vihollislaivan katoaminen: upotettu uppoaa kuvassa, mutta vaurioitunut laiva, joka sukeltaa tai purjehtii pois näkyvistä, vain häipyy.
import { describe, expect, it } from 'vitest';
import { Texture } from 'pixi.js';
import type { Art } from '../src/render/atlas';
import type { LightField } from '../src/render/light';
import { UnitLayer } from '../src/render/units';
import { T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import type { Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

const plain = { texture: new Texture(), w: 1, h: 1, ax: 0.5, ay: 1 };
const art = { get: () => plain, aura: () => plain, winter: () => plain, pale: () => plain, prepareWinter: () => false } as unknown as Art;
const light = { at: () => 1 } as unknown as LightField;
const isles = (faction: 'brute' | 'noble'): Arena => {
  const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 35; x <= 66; x++) t[idx(x, y)] = T.WATER; }, undefined, {
    mapKind: 'archipelago', seasons: false, dayNight: false, faction,
    seats: [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }],
  } as never);
  for (const o of [0, 1] as const) a.raise('futuristicTech', o === 0 ? 4 : 88, 4, o);
  return a;
};
/** Piirtää askel kerrallaan pelaajan 1 silmin, kunnes laiva katoaa kuvasta. true = uppoaa, false = häipyy, null = ei kadonnut. */
function vanishes(a: Arena, u: Unit, ticks: number): boolean | null {
  const layer = new UnitLayer(art), figures = (layer as unknown as { figures: Map<string, { sinks: boolean; gone: number }> }).figures;
  let now = 1000;
  for (let i = 0; i < ticks; i++) {
    const v = a.view(1);
    layer.frame(v, 1, new Set(), light, v.chart.terrain, 32, now += 50, () => true);
    const f = figures.get(`e${u.id}`);
    if (f?.gone) return f.sinks;
    a.run(1);
  }
  return null;
}

describe('vihollislaivan katoaminen kuvasta', () => {
  it.each<[number, UnitKind, UnitKind]>([[3, 'battleship', 'scoutShip'], [5, 'battleship', 'transportShip'], [4, 'fighterShip', 'scoutShip']])('%i x %s upottaa: %s uppoaa', (n, gun, prey) => {
    const a = isles('brute'), u = a.put(0, prey, 50.5, 40.5);
    u.stance = 'dontAttack'; u.rooted = true;
    for (let i = 0; i < n; i++) a.put(1, gun, 46.5 + i * 2, 44.5);
    expect(vanishes(a, u, 90 * TPS)).toBe(true);
    expect(u.dead).toBe(true);
  });

  it.each<['noble' | 'brute', UnitKind, Vec, Vec, UnitKind, Vec]>([
    ['noble', 'submarine', { x: 36.5, y: 40.5 }, { x: 50.5, y: 40.5 }, 'scoutShip', { x: 38.5, y: 43.5 }],
    ['brute', 'fighterShip', { x: 50.5, y: 40.5 }, { x: 50.5, y: 5.5 }, 'transportShip', { x: 50.5, y: 43.5 }],
  ])('%s: vaurioitunut %s poistuu näkyvistä eikä uppoa', (faction, kind, from, to, eye, at) => {
    const a = isles(faction), u = a.put(0, kind, from.x, from.y);
    a.put(1, eye, at.x, at.y).stance = u.stance = 'dontAttack';
    a.run(2);
    u.hp = STATS[kind].hp * 0.4;
    a.run(1);
    expect(a.view(1).enemies.some((e) => e.id === u.id)).toBe(true);
    a.command({ unitIds: [u.id], kind: 'move', points: [to] }, 0);
    expect(vanishes(a, u, 90 * TPS)).toBe(false);
    expect(u.dead).toBe(false);
  });
});
