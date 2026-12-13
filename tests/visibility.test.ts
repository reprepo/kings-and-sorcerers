import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { T, idx } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { TREE_WOOD } from '../src/sim/workers';
import { arena, gap, type Arena } from './arena';

const put = (u: Unit, x: number, y = u.y): void => { u.x = u.px = u.post.x = x; u.y = u.py = u.post.y = y; };
const lit = (a: Arena, u: Unit): boolean => a.view().lights.some((l) => gap(l, u) <= l.r);

describe('valossa seisova oma joukko on aina oikea', () => {
  it('kuninkaan joukon valossa oleva näkyy ja tottelee heti, mutta ei itse valaise', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    const near = a.put(0, 'swordsman', king.x + 10, 15.5);   // yhteydessä kuninkaaseen, näkö 7
    const second = a.put(0, 'worker', king.x + 16, 15.5);    // edellisen valossa
    const third = a.put(0, 'worker', king.x + 21, 15.5);     // vain toisen valossa, jota ei ole
    a.run(1);
    expect([near, second, third].map((u) => a.own(u)!.live)).toEqual([true, true, false]);
    expect(a.view().lights).toHaveLength(2); // kuningas ja ensimmäinen
    expect(a.view().lights.some((l) => l.x === second.x)).toBe(false);
    a.command({ unitIds: [second.id], points: [{ x: second.x, y: 18.5 }] });
    expect(second.active).not.toBeNull();
    expect(a.w.units.some((u) => u.kind === 'messenger')).toBe(false);
  });

  it('ei välky valon reunalla', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    a.put(0, 'swordsman', king.x + 10, 15.5);
    const edge = king.x + 17;
    const u = a.put(0, 'worker', edge + 0.2, 15.5);
    const at = (x: number): boolean => { put(u, x); a.run(1); return a.own(u)!.live; };
    expect(at(edge + 0.2)).toBe(false);
    expect(at(edge - 0.1)).toBe(true);
    expect(at(edge + 0.4)).toBe(true);
    expect(at(edge + 0.6)).toBe(false);
    expect(at(edge + 0.2)).toBe(false);
  });

  it('tyhjänä näkyvä haamun paikka merkitsee joukon kateissa olevaksi, mutta varattu ruoka säilyy', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    const u = a.put(0, 'swordsman', 60.5, 15.5);
    a.run(1);
    put(u, 60.5, 60.5); // lähti jonnekin
    a.run(1);
    expect(a.own(u)).toMatchObject({ live: false, missing: false });
    put(king, 50.5); // näkö 9: paikka jää vielä pimeään
    a.run(1);
    expect(a.own(u)!.missing).toBe(false);
    put(king, 53.5);
    a.run(1);
    expect(lit(a, { ...u, x: 60.5, y: 15.5 })).toBe(true);
    expect(a.own(u)).toMatchObject({ live: false, missing: true, x: 60.5 });
    expect(a.view().resources.foodUsed).toBe(2);
    put(king, 55.5, 55.5);
    a.run(1);
    expect(a.own(u)).toMatchObject({ live: true, missing: false });
  });

  it('valossa kaatuneesta kuullaan heti, vaikka se ei ollut kuninkaan lähellä', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    a.put(0, 'swordsman', king.x + 10, 15.5);
    const u = a.put(0, 'archer', king.x + 16, 15.5);
    a.run(1);
    u.hp = 0; u.dead = true;
    a.run(1);
    expect(a.own(u)).toBeUndefined();
    expect(a.texts()).toContain('Jousimies kaatui.');
  });
});

describe('maaston muutokset', () => {
  it('pimeässä kaatunut puu näkyy liveTerrainissa vasta, kun paikka valaistaan, ja kartta korjaantuu vain piirroksella', () => {
    const tree = { x: 60, y: 15 };
    const a = arena('true', (t) => { for (let y = 13; y < 18; y++) t[idx(60, y)] = T.FOREST; });
    const king = a.me.king;
    const at = king.x;
    put(king, 55.5); a.run(1);
    expect(a.view().liveTerrain[idx(tree.x, tree.y)]).toBe(T.FOREST);
    put(king, at); a.run(1);
    const u = a.put(0, 'worker', 58.5, 15.5);
    u.gather = { kind: 'wood', tile: idx(tree.x, tree.y) };
    a.w.chopped.set(idx(tree.x, tree.y), TREE_WOOD - 10);
    const [live, chart] = [a.view().liveTerrainVersion, a.view().chartVersion];
    a.until(() => a.w.ground[0][idx(tree.x, tree.y)] === T.GRASS);
    a.run(5);
    expect(a.view().liveTerrain[idx(tree.x, tree.y)]).toBe(T.FOREST);
    expect([a.view().liveTerrainVersion, a.view().chartVersion]).toEqual([live, chart]);
    put(king, 55.5); a.run(1);
    expect(a.view().liveTerrain[idx(tree.x, tree.y)]).toBe(T.GRASS);
    expect(a.view().chart.terrain[idx(tree.x, tree.y)]).toBe(T.FOREST); // vain scout korjaa kartan
  });

  it('oma rakennus on heti kartalla, reaaliaikaisessa maastossa ja jokaisen oman tiedoissa, ja sen katoaminen samoin', () => {
    const a = arena();
    const far = a.put(0, 'swordsman', 60.5, 60.5), foe = a.put(1, 'swordsman', 85.5, 60.5);
    const o = a.raise('farm', 40, 60);
    const t = idx(41, 61);
    const look = (): number[] => [a.w.ground[0][t], a.view().chart.terrain[t], a.view().liveTerrain[t], far.nav[t]];
    expect(look()).toEqual([T.BUILDING, T.BUILDING, T.BUILDING, T.BUILDING]);
    expect(a.view().buildings.map((b) => b.id)).toContain(o.id);
    const v = a.view().chartVersion;
    o.hp = 0;
    a.run(1);
    expect(look()).toEqual([T.GRASS, T.GRASS, T.GRASS, T.GRASS]);
    expect(a.view().chartVersion).toBeGreaterThan(v);
    expect(foe.nav).toBe(a.w.ground[1]);
    expect(a.w.ground[1][t]).toBe(T.GRASS);
    expect(a.texts().at(-1)).toBe('Maatila tuhoutui.');
  });
});
