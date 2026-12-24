// Väärennösten yksityiskohdat: asetukset säilyvät, kumitetun ja lisätyn telakan vesi, ja lopussa jokainen maalattu ruutu ja jokainen tekijä kerrotaan.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { refresh } from '../src/sim/belief';
import { forgeLetter, forgeSketch, forgeryLies, forgeryReports, openSketch } from '../src/sim/deceit';
import { release } from '../src/sim/magic';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { T, idx, type Chart, type MapEdit, type PlayerId, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { applyDraft, landed, toEdits, type Action } from '../src/ui/draft';
import { DUEL, arena, type Arena, type Seats } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const FFA: Seats = [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }, { team: 2 as never, base: { x: 15.5, y: 80.5 } }];
const box = (x: number, y: number, n: number): number[] => Array.from({ length: n * n }, (_, i) => idx(x + (i % n), y + Math.floor(i / n)));
const paint = (tiles: number[], value: number): MapEdit[] => tiles.map((tile) => ({ type: 'terrain', tile, value }));
const letGo = (a: Arena, u: Unit): void => { const by = u.master; release(a.w, u); refresh(a.w, a.w.players[by].belief!); };
function control(a: Arena, u: Unit, at: Vec, by: PlayerId = 1): Unit {
  const m = a.put(by, 'sorcerer', at.x, at.y); m.mana = 100; m.stance = 'dontAttack';
  a.run(1);
  receiveOrder(a.w, m, makeOrder(a.w, by, { unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: u.id, points: [{ x: u.x, y: u.y }] }, [m], a.w.ground[m.team].slice()));
  a.run(1);
  expect(u.thrall).not.toBeNull();
  return m;
}
const sketchOf = (a: Arena, s: Unit): Chart => openSketch(a.w, s.master, s.id)!;
const ground = (c: Chart, tiles: number[]): number[] => tiles.map((t) => c.terrain[t]!);

describe('väärennetty käsky', () => {
  for (const [before, wanted] of [[false, true], [true, false]] as const) it(`paikan pitäminen (${wanted}) menee perille väärennetyssäkin käskyssä`, () => {
    const a = arena('blank', undefined, undefined, { seats: DUEL }), u = a.put(0, 'archer', 55.5, 16.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y); a.b.ghosts.get(u.id)!.stance = u.stance = 'dontAttack'; a.b.ghosts.get(u.id)!.hold = u.hold = before;
    a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 26.5 }], hold: wanted }, 0);
    const c = a.w.units.find((x) => x.kind === 'messenger' && x.courier)!;
    a.until(() => c.x > 30, 400); control(a, c, { x: c.x + 4, y: c.y + 2 });
    expect(forgeLetter(a.w, 1, c.id, { kind: 'move', at: { x: 40.5, y: 30.5 } })).toBe('ok');
    letGo(a, c); a.until(() => a.w.forgeries[0]!.delivered, 1500);
    expect(u.hold).toBe(wanted);
  });
});

describe('väärennetty telakka', () => {
  const shore = (): { a: Arena; s: Unit; yard: { id: number; wet?: number } } => {
    const a = arena('blank', (t) => { for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER; }, undefined, { mapKind: 'archipelago', seats: DUEL, seasons: false, dayNight: false });
    const s = a.put(0, 'scout', 42.5, 41.5); s.stance = 'dontAttack';
    const yard = a.raise('shipyard', 44, 36, 1);
    a.run(12); control(a, s, { x: 40.5, y: 46.5 });
    return { a, s, yard };
  };
  const mixed = [T.GRASS, T.WATER, T.WATER, T.GRASS, T.WATER, T.WATER, T.GRASS, T.WATER, T.WATER];
  it('kumitetun telakan paikalle jää vettä sinne, missä se oli vedessä: piirros, luonnos ja uhrin kartta', () => {
    const { a, s, yard } = shore(), tiles = box(44, 36, 3), base = sketchOf(a, s);
    expect(base.buildings.has(yard.id)).toBe(true);
    expect(ground(applyDraft(base, [{ type: 'removeBuilding', id: yard.id }], 0), tiles)).toEqual(mixed);
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeBuilding', id: yard.id }])).toBe('ok');
    expect(ground(sketchOf(a, s), tiles)).toEqual(mixed);
    letGo(a, s); s.x = a.me.king.x + 2; s.y = a.me.king.y + 2;
    a.until(() => a.w.forgeries[0]!.delivered, 200);
    expect(ground(a.b.chart, tiles)).toEqual(mixed);
  });
  it('lisätyllä telakalla on samat vesiruudut kuin aidolla, myös luonnoksessa', () => {
    const { a, s, yard } = shore(), base = sketchOf(a, s);
    expect(yard.wet).toBeGreaterThan(0);
    expect([...applyDraft(base, [{ type: 'addBuilding', id: -1, kind: 'shipyard', x: 44, y: 41 }], 0).buildings.values()].at(-1)!.wet).toBe(yard.wet);
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'addBuilding', kind: 'shipyard', x: 44, y: 41 }])).toBe('ok');
    expect([...sketchOf(a, s).buildings.values()].find((b) => b.y === 41)!.wet).toBe(yard.wet);
  });
});

describe('lopun kertomus', () => {
  it('kumitetun rakennuksen paikalle maalattu metsä kerrotaan, pelkkää ruohoa ei', () => {
    for (const forest of [true, false]) {
      const a = arena('blank', undefined, undefined, { seats: DUEL }), s = a.put(0, 'scout', 50.5, 50.5), yard = a.raise('barracks', 52, 45, 1), tiles = box(52, 45, yard.size);
      a.run(12); control(a, s, { x: 46.5, y: 50.5 });
      expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeBuilding', id: yard.id }, ...(forest ? paint(tiles, T.FOREST) : [])])).toBe('ok');
      const { at } = forgeryReports(a.w, 0)[0]!;
      expect(at.goneHouses).toHaveLength(1);
      expect(at.tiles ?? []).toEqual(forest ? tiles.flatMap((t) => [t, T.FOREST]) : []);
      expect(forgeryLies(a.w, 0)[0]!.includes('metsää')).toBe(forest);
    }
  });
  it('kaksi pelaajaa samassa piirroksessa: kumpikin saa omat muutoksensa', () => {
    const a = arena('blank', undefined, undefined, { seats: FFA, faction: 'brute' }), s = a.put(0, 'scout', 50.5, 50.5), lake = box(50, 60, 2);
    a.run(6); control(a, s, { x: 46.5, y: 50.5 }, 1);
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'addMark', kind: 'archer', x: 60.5, y: 60.5 }])).toBe('ok');
    letGo(a, s); a.run(2); control(a, s, { x: s.x + 4, y: s.y }, 2);
    expect(forgeSketch(a.w, 2, s.id, [{ type: 'addMark', kind: 'swordsman', x: 30.5, y: 60.5 }, ...paint(lake, T.WATER)])).toBe('ok');
    const seen = (id: PlayerId): unknown[] => forgeryReports(a.w, id).map(({ at, entry }) => [at.by, at.color, at.units!.map((u) => u.kind), (at.tiles ?? []).length / 2, 'by' in entry && entry.by]);
    const [one, two] = [a.w.players[1]!.color, a.w.players[2]!.color];
    expect(seen(1)).toEqual([[0, one, ['archer'], 0, 'me'], [1, two, ['swordsman'], 4, 'foe']]);
    expect(seen(2)).toEqual([[1, one, ['archer'], 0, 'foe'], [0, two, ['swordsman'], 4, 'me']]);
  });
  it('kaksi pelaajaa samassa käskyssä: tekijä on se, jonka sisältö jäi voimaan', () => {
    const a = arena('blank', undefined, undefined, { seats: FFA, faction: 'brute' }), u = a.put(0, 'swordsman', 60.5, 16.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y); u.stance = 'dontAttack';
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 26.5 }] }, 0);
    const c = a.w.units.find((x) => x.kind === 'messenger' && x.courier)!;
    a.until(() => c.x > 25, 400); control(a, c, { x: c.x + 4, y: c.y + 2 }, 1);
    expect(forgeLetter(a.w, 1, c.id, { kind: 'move', at: { x: 40.5, y: 60.5 } })).toBe('ok');
    letGo(a, c); a.run(20); control(a, c, { x: c.x + 4, y: c.y - 2 }, 2);
    expect(forgeLetter(a.w, 2, c.id, { kind: 'attack', at: { x: 80.5, y: 40.5 } })).toBe('ok');
    expect(forgeryReports(a.w, 2).map(({ at }) => at.by)).toEqual([0]);
    expect(forgeryReports(a.w, 1).map(({ at }) => at.by)).toEqual([1]);
  });
  it('uudestaan nähty ja uudestaan kumitettu joukko lasketaan kerran', () => {
    const a = arena('blank', undefined, undefined, { seats: DUEL }), s = a.put(0, 'scout', 50.5, 50.5), e = a.put(1, 'archer', 54.5, 46.5);
    e.stance = 'dontAttack'; a.run(12); control(a, s, { x: 46.5, y: 50.5 });
    const seen = { ...sketchOf(a, s).marks.get(e.id)! };
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeMark', id: e.id }])).toBe('ok');
    s.sketch!.marks.set(e.id, { ...seen, x: 55.5 }); // tiedustelija näki sen uudestaan
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeMark', id: e.id }])).toBe('ok');
    expect(forgeryReports(a.w, 1)[0]!.at.goneUnits!.map((m) => m.x)).toEqual([55.5]);
  });
});

it('oman väärennetyn rakennuksen poisto myöhemmin palauttaa maaston sen alta', () => {
  const a = arena('blank', (t) => { for (const i of box(33, 36, 3)) t[i] = T.FOREST; for (const i of box(41, 44, 3)) t[i] = T.WATER; }, undefined, { seats: DUEL }), s = a.put(0, 'scout', 36.5, 43.5);
  a.run(6); control(a, s, { x: 32.5, y: 43.5 });
  const sites = [[33, 36], [60, 60], [41, 44]] as const, before = sites.map(([x, y]) => ground(sketchOf(a, s), box(x, y, 3)));
  expect(before.map((g) => g[0])).toEqual([T.FOREST, T.UNKNOWN, T.WATER]);
  expect(forgeSketch(a.w, 1, s.id, sites.map(([x, y]) => ({ type: 'addBuilding', kind: 'barracks', x, y })))).toBe('ok');
  expect(forgeSketch(a.w, 1, s.id, [...sketchOf(a, s).buildings.keys()].map((id) => ({ type: 'removeBuilding', id })))).toBe('ok');
  expect(sites.map(([x, y]) => ground(sketchOf(a, s), box(x, y, 3)))).toEqual(before);
  expect(forgeryLies(a.w, 1)).toEqual([]);
});
it('oikean rakennuksen paikalle väärennetty ja taas poistettu rakennus ei jätä pohjaa näkyviin', () => {
  const a = arena('blank', undefined, undefined, { seats: DUEL }), s = a.put(0, 'scout', 50.5, 50.5), yard = a.raise('barracks', 52, 45, 1), tiles = box(52, 45, 3);
  a.run(12); control(a, s, { x: 46.5, y: 50.5 });
  expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeBuilding', id: yard.id }, { type: 'addBuilding', kind: 'barracks', x: 52, y: 45 }])).toBe('ok');
  expect(forgeSketch(a.w, 1, s.id, [...sketchOf(a, s).buildings.keys()].map((id) => ({ type: 'removeBuilding', id })))).toBe('ok');
  expect(ground(sketchOf(a, s), tiles)).toEqual(tiles.map(() => T.GRASS));
});
it('toisen väärentäjän rakennuksen poisto jättää saman jäljen kuin oikean, joten väärennöstä ei erota', () => {
  const a = arena('blank', (t) => { for (const i of box(44, 52, 3)) t[i] = T.FOREST; }, undefined, { seats: FFA, faction: 'brute' }), s = a.put(0, 'scout', 50.5, 50.5), real = a.raise('barracks', 52, 45, 1);
  a.run(12); control(a, s, { x: 46.5, y: 50.5 }, 2);
  expect(ground(sketchOf(a, s), box(44, 52, 3))).toEqual(box(44, 52, 3).map(() => T.FOREST));
  expect(forgeSketch(a.w, 2, s.id, [{ type: 'addBuilding', kind: 'barracks', x: 44, y: 52 }])).toBe('ok');
  letGo(a, s); control(a, s, { x: s.x + 4, y: s.y }, 1);
  const ids = [...sketchOf(a, s).buildings.keys()];
  expect(ids).toHaveLength(2);
  expect(forgeSketch(a.w, 1, s.id, ids.map((id) => ({ type: 'removeBuilding', id })))).toBe('ok');
  expect(ground(sketchOf(a, s), box(44, 52, 3))).toEqual(ground(sketchOf(a, s), box(real.x, real.y, 3)));
});
it('oman rakennuksen alta palaa se, mitä väärentäjä itse näki: oma tai toisen maalaama järvi, ei alkuperäinen metsä', () => {
  for (const painter of [1, 2] as const) {
    const a = arena('blank', (t) => { for (const i of box(44, 52, 3)) t[i] = T.FOREST; }, undefined, { seats: FFA, faction: 'brute' }), s = a.put(0, 'scout', 50.5, 50.5), site = box(44, 52, 3);
    a.run(12); control(a, s, { x: 46.5, y: 50.5 }, painter);
    expect(forgeSketch(a.w, painter, s.id, paint(site, T.WATER))).toBe('ok');
    if (painter !== 1) { letGo(a, s); control(a, s, { x: s.x + 4, y: s.y }, 1); }
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'addBuilding', kind: 'barracks', x: 44, y: 52 }])).toBe('ok');
    const [id] = sketchOf(a, s).buildings.keys();
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeBuilding', id: id! }])).toBe('ok');
    expect(ground(sketchOf(a, s), site)).toEqual(site.map(() => T.WATER));
  }
});
it('luonnos näyttää oman rakennuksen poiston samoin kuin peli tekee sen, ja alta paljastuneeseen veteen voi lisätä miinan', () => {
  for (const kind of ['barracks', 'shipyard'] as const) {
    const a = arena('blank', undefined, undefined, { seats: DUEL }), s = a.put(0, 'scout', 40.5, 41.5), site = box(36, 36, 3);
    a.run(6); control(a, s, { x: 44.5, y: 41.5 });
    const send = (actions: Action[]): Chart => {
      const base = sketchOf(a, s), draft = applyDraft(base, actions, 0);
      expect(forgeSketch(a.w, 1, s.id, toEdits(base, actions))).toBe('ok');
      expect(ground(sketchOf(a, s), site)).toEqual(ground(draft, site).map((v, i) => (draft.buildings.size > 0 ? sketchOf(a, s).terrain[site[i]!]! : v)));
      return draft;
    };
    send([{ type: 'paint', value: T.WATER, tiles: site.slice(3) }]);
    send([{ type: 'addBuilding', id: -1, kind, x: 36, y: 36 }]);
    const [id] = sketchOf(a, s).buildings.keys(), gone: Action = { type: 'removeBuilding', id: id! };
    expect(s.sketch!.buildings.get(id!)!.under).toBeUndefined(); // tieto on vain väärentäjälle avatussa piirroksessa
    const draft = send([gone, { type: 'addMine', id: -2, x: 37.5, y: 38.5 }]);
    expect(ground(draft, site)).toEqual(site.map((_t, i) => (i < 3 ? T.GRASS : T.WATER)));
    expect(sketchOf(a, s).seaMines.size).toBe(1);
  }
});
it('alta paljastuneen veden voi maalata ruohoksi samassa lähetyksessä', () => {
  const a = arena('blank', undefined, undefined, { seats: DUEL }), s = a.put(0, 'scout', 40.5, 41.5), site = box(36, 36, 3);
  a.run(6); control(a, s, { x: 44.5, y: 41.5 });
  expect(forgeSketch(a.w, 1, s.id, paint(site, T.WATER))).toBe('ok');
  expect(forgeSketch(a.w, 1, s.id, [{ type: 'addBuilding', kind: 'barracks', x: 36, y: 36 }])).toBe('ok');
  const base = sketchOf(a, s), [id] = base.buildings.keys();
  expect(forgeSketch(a.w, 1, s.id, toEdits(base, [{ type: 'removeBuilding', id: id! }, { type: 'paint', value: T.GRASS, tiles: site }]))).toBe('ok');
  expect(ground(sketchOf(a, s), site)).toEqual(site.map(() => T.GRASS));
});
it('kumitetun telakan tilalle väärennetyn rakennuksen poisto palauttaa veden', () => {
  const a = arena('blank', (t) => { for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER; }, undefined, { mapKind: 'archipelago', seats: DUEL, seasons: false, dayNight: false });
  const s = a.put(0, 'scout', 42.5, 41.5), yard = a.raise('shipyard', 44, 36, 1), site = box(44, 36, 3); s.stance = 'dontAttack';
  a.run(12); control(a, s, { x: 40.5, y: 46.5 });
  expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeBuilding', id: yard.id }])).toBe('ok');
  const wet = ground(sketchOf(a, s), site); expect(wet).toContain(T.WATER);
  expect(forgeSketch(a.w, 1, s.id, [{ type: 'addBuilding', kind: 'barracks', x: 44, y: 36 }])).toBe('ok');
  const [id] = sketchOf(a, s).buildings.keys();
  expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeBuilding', id: id! }])).toBe('ok');
  expect(ground(sketchOf(a, s), site)).toEqual(wet);
});
it('käsky ehti jo yhdelle joukolle ennen toista väärentäjää: lopussa kerrotaan molemmat käskyt tekijöineen', () => {
  const a = arena('true', undefined, undefined, { seats: FFA, faction: 'brute', seasons: false, dayNight: false }), u = a.put(0, 'swordsman', 40.5, 16.5), v = a.put(0, 'archer', 74.5, 16.5);
  u.stance = v.stance = 'dontAttack'; a.put(0, 'messenger', a.me.king.x, a.me.king.y); a.run(1);
  a.command({ unitIds: [u.id, v.id], points: [{ x: 60.5, y: 30.5 }] }, 0);
  const c = a.w.units.find((x) => x.kind === 'messenger' && x.courier)!;
  a.until(() => c.x > 24, 400); control(a, c, { x: c.x, y: c.y + 4 }, 1);
  expect(forgeLetter(a.w, 1, c.id, { kind: 'move', at: { x: 40.5, y: 60.5 } })).toBe('ok'); letGo(a, c);
  a.until(() => c.courier!.todo.length === 1, 900);
  a.run(20); control(a, c, { x: c.x, y: c.y + 4 }, 2);
  expect(forgeLetter(a.w, 2, c.id, { kind: 'attack', at: { x: 80.5, y: 40.5 } })).toBe('ok'); letGo(a, c);
  a.until(() => !c.courier || c.courier.todo.length === 0, 900); a.run(5);
  for (const id of [0, 1, 2] as PlayerId[]) {
    const all = forgeryReports(a.w, id);
    expect(all.map((r) => [r.at.color, r.at.order!.kind, r.at.delivered])).toEqual([[a.w.players[1]!.color, 'move', true], [a.w.players[2]!.color, 'attack', true]]);
  }
});
it('katkoksen jälkeen piirroksesta näkee, menikö lähetetty väärennös läpi', () => {
  const a = arena('blank', undefined, undefined, { seats: DUEL }), s = a.put(0, 'scout', 40.5, 41.5);
  a.run(6); control(a, s, { x: 44.5, y: 41.5 });
  const before = sketchOf(a, s), actions: Action[] = [{ type: 'addMark', id: -1, kind: 'archer', x: 30.5, y: 30.5 }, { type: 'addBuilding', id: -2, kind: 'farm', x: 36, y: 36 }, { type: 'paint', value: T.WATER, tiles: box(30, 40, 2) }], edits = toEdits(before, actions);
  expect(landed(before, sketchOf(a, s), edits)).toBe(false);
  expect(forgeSketch(a.w, 1, s.id, edits)).toBe('ok');
  const now = sketchOf(a, s);
  expect(landed(before, now, edits)).toBe(true);
  expect(landed(now, now, edits)).toBe(false); // samat joukot toiseen kertaan tarkoituksella: vanhat eivät todista mitään
});
