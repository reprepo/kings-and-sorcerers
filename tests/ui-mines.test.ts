// Miinarivin veto, ruutikärryn asetukset ja kartan miinojen väärentäminen käyttöliittymässä (UUDET_JOUKOT.md, luvut 2 ja 3).
import { describe, expect, it } from 'vitest';
import { emptyChart } from '../src/sim/chart';
import { SEA_MINE } from '../src/sim/data';
import { T, idx, type Chart, type OwnView, type UnitKind, type Vec } from '../src/sim/types';
import { applyDraft, eraseAction, mineFail, toEdits, type Action } from '../src/ui/draft';
import { buildCommand, nextTrap, noteRequest, pruneRequests, recipients, summarize, type Requested } from '../src/ui/logic';
import { fromNearEnd, mineLines, mineRow, planMines } from '../src/ui/mines';
import { buildSpecs } from '../src/ui/queue';
import { arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const open = (): number => T.WATER;

describe('miinarivi', () => {
  it('miinat tulevat vedon alusta hiireen tasavälein', () => {
    expect(mineRow(p(10, 10), p(10, 10))).toEqual([p(10, 10)]);
    const row = mineRow(p(10, 10), p(16.2, 10));
    expect(row.map((m) => m.x)).toEqual([10, 11.5, 13, 14.5, 16]);
    for (const m of mineRow(p(-5, 3), p(3, 200), 96)) expect(m.x >= 0.5 && m.x <= 95.5 && m.y >= 0.5 && m.y <= 95.5).toBe(true);
  });

  it('vain vesi ja tuntematon kelpaavat, eikä vanhan tai käsketyn miinan päälle tule toista', () => {
    const known = (x: number): number => (x < 12 ? T.GRASS : x < 14 ? T.UNKNOWN : T.WATER);
    const plan = planMines(mineRow(p(10.5, 5), p(18, 5)), known, [p(15, 5)], [p(16.7, 5)], 1000);
    expect(plan.spots.map((s) => [s.at.x, s.ok])).toEqual([[10.5, false], [12, true], [13.5, true], [15, false], [16.5, false], [18, true]]);
    expect(plan.lay).toHaveLength(3);
  });

  it('raja lasketaan omista, käsketyistä ja rivin miinoista, ja kullan loppuminen kerrotaan', () => {
    const many = Array.from({ length: SEA_MINE.max - 4 }, (_, i) => p(60, i * 2));
    const plan = planMines(mineRow(p(10, 5), p(40, 5)), open, many, [p(70, 1), p(70, 5)], 3 * SEA_MINE.gold);
    expect([plan.left, plan.lay.length, plan.affordable]).toEqual([2, 2, 1]);
    expect(plan.spots.slice(0, 3)).toMatchObject([{ ok: true, paid: true }, { ok: true, paid: false }, { ok: false }]);
    expect(mineLines(plan)).toMatchObject([{ text: expect.stringContaining(`${2 * SEA_MINE.gold}`) }, { bad: true }]);
    const full = planMines([p(5, 5)], open, Array.from({ length: SEA_MINE.max }, (_, i) => p(60, i)), [], 1000);
    expect([full.lay, mineLines(full)[0]!.bad]).toEqual([[], true]);
    expect(mineLines(planMines([p(5, 5)], () => T.GRASS, [], [], 1000))[0]!.bad).toBe(true);
  });

  it('rivi alkaa laivaa lähempänä olevasta päästä, ja käsky menee vain miinalaivoille', () => {
    const row = mineRow(p(10, 5), p(20, 5));
    expect(fromNearEnd(row, p(25, 5))[0]).toEqual(row[row.length - 1]);
    expect(fromNearEnd(row, p(0, 5))).toEqual(row);
    const a = arena(), ship = a.put(0, 'minelayer', 30.5, 30.5), guard = a.put(0, 'archer', 31.5, 30.5);
    const units = a.view().own.filter((u) => u.id === ship.id || u.id === guard.id);
    expect(buildSpecs(units, [{ intent: { type: 'mine', at: row[0]!, tiles: row } }], false)).toEqual([{ unitIds: [ship.id], kind: 'mine', points: row }]);
  });
});

describe('ruutikärryn painikkeet', () => {
  const fake = (id: number, kind: UnitKind, more: Partial<OwnView> = {}): OwnView => ({ ...arena().view().own[0]!, id, kind, ...more });
  it('ansa koskee vain kärryjä, ja kaukaiselle lähetetty muutos näkyy matkalla olevana', () => {
    const near = fake(1, 'powderCart', { trap: true }), far = fake(2, 'powderCart', { live: false, awaiting: true }), other = fake(3, 'archer');
    const units = [near, far, other], asked = new Map<number, Requested>();
    expect(recipients(units, 'trap').map((u) => u.id)).toEqual([1, 2]);
    expect(nextTrap(units, asked, 'trap')).toBe(true);
    const spec = buildCommand(units, { type: 'trap', on: true })!;
    expect(spec).toEqual({ unitIds: [1, 2], kind: 'none', points: [], trap: true });
    noteRequest(asked, units, spec);
    expect(summarize(units, asked).trap).toMatchObject({ count: 1, of: 2, tally: 'some', onWayOn: 1 });
    expect([nextTrap(units, asked, 'trap'), nextTrap(units, asked, 'trapAll')]).toEqual([false, true]);
    pruneRequests(asked, [near, { ...far, trap: true }, other]);
    expect(asked.size).toBe(0);
    expect(buildCommand([other], { type: 'trapAll', on: true })).toBeNull();
  });
});

describe('miinat kartan väärentämisessä', () => {
  const chart = (): Chart => {
    const c = emptyChart();
    c.terrain.fill(T.WATER); c.terrain[idx(5, 5)] = T.GRASS;
    c.seaMines.set(7, { id: 7, x: 20.5, y: 20.5 });
    return c;
  };
  it('lisätty miina näkyy luonnoksessa ja poistettu katoaa; alkuperäinen ei muutu', () => {
    const base = chart(), actions: Action[] = [{ type: 'addMine', id: -1, x: 30, y: 30 }, { type: 'addMine', id: -2, x: 40, y: 30 }, { type: 'removeMine', id: -2 }, { type: 'removeMine', id: 7 }];
    expect([...applyDraft(base, actions, 1).seaMines.values()]).toEqual([{ id: -1, x: 30, y: 30 }]);
    expect(base.seaMines.size).toBe(1);
    expect(toEdits(base, actions)).toEqual([{ type: 'removeMine', id: 7 }, { type: 'addMine', x: 30, y: 30 }]);
  });
  it('miinan päälle maalattu maa tai lisätty rakennus poistaa luonnoksen miinan, ja kumoaminen tuo sen takaisin', () => {
    const base = chart(), mine: Action = { type: 'addMine', id: -1, x: 30.5, y: 30.5 }, paint = (value: number): Action => ({ type: 'paint', value, tiles: [idx(30, 30)] }), farm: Action = { type: 'addBuilding', id: -2, kind: 'farm', x: 30, y: 30 };
    expect(toEdits(base, [mine, paint(T.GRASS)]).map((e) => e.type)).toEqual(['terrain']);
    expect(toEdits(base, [mine, farm]).map((e) => e.type)).toEqual(['addBuilding']);
    expect(applyDraft(base, [mine, farm], 1).seaMines.has(-1)).toBe(false);
    expect(toEdits(base, [mine])).toEqual([{ type: 'addMine', x: 30.5, y: 30.5 }]);
  });
  it('piirroksessa jo ollut miina poistuu maalatun maan ja rakennuksen alta: maalle jäänyt miina paljastaisi väärennöksen', () => {
    const base = chart(), paint = (value: number): Action => ({ type: 'paint', value, tiles: [idx(20, 20)] }), farm: Action = { type: 'addBuilding', id: -2, kind: 'farm', x: 20, y: 20 };
    expect(applyDraft(base, [paint(T.GRASS)], 1).seaMines.has(7)).toBe(false);
    expect(toEdits(base, [paint(T.GRASS)])).toEqual([{ type: 'removeMine', id: 7 }, { type: 'terrain', tile: idx(20, 20), value: T.GRASS }]);
    expect(toEdits(base, [farm]).map((e) => e.type)).toEqual(['removeMine', 'addBuilding']);
    expect(toEdits(base, [{ type: 'removeMine', id: 7 }, paint(T.GRASS)]).filter((e) => e.type === 'removeMine')).toHaveLength(1);
    expect(applyDraft(base, [paint(T.ICE)], 1).seaMines.has(7)).toBe(true); // jään alla miina pysyy
    expect(toEdits(base, [])).toEqual([]);
  });
  it('miina ei käy rakennuksen kohdalle vedessä, ja pyyhitty uusi rakennus jättää veden ennalleen', () => {
    const base = chart(), farm: Action = { type: 'addBuilding', id: -2, kind: 'farm', x: 30, y: 30 };
    expect(mineFail(applyDraft(base, [farm], 1), p(30.5, 30.5))).not.toBeNull();
    expect(applyDraft(base, [farm, { type: 'removeBuilding', id: -2 }], 1).terrain[idx(30, 30)]).toBe(T.WATER);
  });
  it('miina käy vain veteen, ja pyyhekumi osuu miinaan', () => {
    const base = chart();
    expect([mineFail(base, p(5.5, 5.5)) !== null, mineFail(base, p(8.5, 5.5))]).toEqual([true, null]);
    expect(eraseAction(base, null, p(20.9, 20.6))).toEqual({ type: 'removeMine', id: 7 });
    expect(eraseAction(base, null, p(25, 20.6))).toBeNull();
  });
});
