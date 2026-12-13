import { describe, expect, it } from 'vitest';
import { idx, MAP_SIZE, T } from '../src/sim/types';
import type { Chart, LetterView, ThrallView } from '../src/sim/types';
import { applyDraft, brushTiles, budget, eraseAction, houseSpot, limitFail, markKinds, paintable, sendFail, strokeTiles, toEdits, type Action } from '../src/ui/draft';
import { letterFor, letterOf, sameLetter } from '../src/ui/letter';

const chart = (): Chart => ({
  terrain: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(T.GRASS), seenAt: new Int32Array(MAP_SIZE * MAP_SIZE),
  marks: new Map([[5, { id: 5, kind: 'archer', x: 8.5, y: 8.5, tick: 1 }]]), buildings: new Map([[7, { id: 7, kind: 'farm', x: 20, y: 20, size: 2, tick: 1 }]]),
});
const by = (who: 'sorcerer' | 'writer', left: number | null = null): NonNullable<ThrallView['edit']> => ({ what: 'sketch', by: who, left });
const mark = (id: number, x = 3): Action => ({ type: 'addMark', id, kind: 'giant', x, y: 4 });

describe('sivellin', () => {
  it('maalaa yhden tai yhdeksän ruutua eikä mene kartan yli', () => {
    expect(brushTiles({ x: 4.7, y: 2.1 }, 1)).toEqual([idx(4, 2)]);
    expect(brushTiles({ x: 4.7, y: 2.1 }, 3)).toHaveLength(9);
    expect(brushTiles({ x: 0.5, y: 0.5 }, 3)).toEqual([idx(0, 0), idx(1, 0), idx(0, 1), idx(1, 1)]);
  });
  it('nopeakaan veto ei jätä aukkoja', () => {
    expect(strokeTiles({ x: 2.5, y: 3.5 }, { x: 9.5, y: 3.5 }, 1)).toEqual([2, 3, 4, 5, 6, 7, 8, 9].map((x) => idx(x, 3)));
    const wide = strokeTiles({ x: 2.5, y: 3.5 }, { x: 4.5, y: 3.5 }, 3);
    expect(wide).toHaveLength(15);
    expect(new Set(wide).size).toBe(15);
  });
  it('ei maalaa rakennusten alle eikä samaa uudestaan', () => {
    const c = chart();
    c.terrain[idx(1, 1)] = T.WATER;
    expect(paintable(c, [idx(1, 1), idx(2, 1), idx(20, 21)], T.WATER)).toEqual([idx(2, 1)]);
  });
});

describe('luonnos', () => {
  it('näkyy piirroksessa, mutta alkuperäinen ei muutu', () => {
    const c = chart(), out = applyDraft(c, [mark(-1), { type: 'removeMark', id: 5 }, { type: 'removeBuilding', id: 7 }, { type: 'paint', value: T.WATER, tiles: [idx(1, 1)] }, { type: 'addBuilding', id: -2, kind: 'main', x: 30, y: 30 }], 9);
    expect([...out.marks.keys()]).toEqual([-1]);
    expect([...out.buildings.values()]).toEqual([{ id: -2, kind: 'main', x: 30, y: 30, size: 3, tick: 9 }]);
    expect([out.terrain[idx(1, 1)], c.terrain[idx(1, 1)]]).toEqual([T.WATER, T.GRASS]);
    expect([c.marks.size, c.buildings.size]).toEqual([1, 1]);
  });
  it('lähetetään lopputuloksena: kumottu ja taas pyyhitty ei maksa mitään', () => {
    const c = chart(), t = idx(1, 1);
    expect(toEdits(c, [mark(-1), { type: 'removeMark', id: -1 }])).toEqual([]);
    expect(toEdits(c, [{ type: 'paint', value: T.WATER, tiles: [t] }, { type: 'paint', value: T.BRIDGE, tiles: [t] }])).toEqual([{ type: 'terrain', tile: t, value: T.BRIDGE }]);
    expect(toEdits(c, [{ type: 'paint', value: T.WATER, tiles: [t] }, { type: 'paint', value: T.GRASS, tiles: [t] }])).toEqual([]);
  });
  it('poistot lähtevät ennen lisäyksiä, ja samannumeroinen rakennus ja merkintä eivät sekoitu', () => {
    const edits = toEdits(chart(), [mark(-1), { type: 'addBuilding', id: -1, kind: 'farm', x: 1, y: 1 }, { type: 'removeBuilding', id: -1 }, { type: 'removeBuilding', id: 7 }]);
    expect(edits).toEqual([{ type: 'removeBuilding', id: 7 }, { type: 'addMark', kind: 'giant', x: 3, y: 4 }]);
  });
  it('viimeisimmän kumoaminen palauttaa edellisen tilanteen', () => {
    const c = chart(), actions: Action[] = [mark(-1), { type: 'removeMark', id: -1 }];
    expect(applyDraft(c, actions.slice(0, -1), 1).marks.has(-1)).toBe(true);
  });
  it('pyyhekumi ottaa merkinnän ennen rakennusta, ja rakennus tarvitsee vapaan paikan', () => {
    const c = chart();
    expect(eraseAction(c, c.marks.get(5)!, { x: 20.5, y: 20.5 })).toEqual({ type: 'removeMark', id: 5 });
    expect(eraseAction(c, null, { x: 20.5, y: 20.5 })).toEqual({ type: 'removeBuilding', id: 7 });
    expect(eraseAction(c, null, { x: 1, y: 1 })).toBeNull();
    expect(houseSpot(c, 'main', { x: 21, y: 21 }).fail).toMatch(/jo rakennus/);
    expect(houseSpot(c, 'main', { x: 40.5, y: 40.5 })).toEqual({ at: { x: 39, y: 39 }, fail: null });
  });
  it('karttaan piirretään oman factionin joukkoja', () => {
    expect(markKinds('brute')).toContain('giant');
    expect(markKinds('brute')).not.toContain('mole');
    expect(markKinds('noble')).toContain('commander');
  });
});

describe('sorcererin raja', () => {
  const edits = (n: number) => toEdits(chart(), Array.from({ length: n }, (_, i) => mark(-1 - i)));
  it('laskee jäljellä olevat merkinnät ja manan', () => {
    expect(budget(by('sorcerer', 4), edits(3))).toEqual({ left: 1, cost: 15, marks: 3, max: 4 });
    expect(budget(by('sorcerer', 1), edits(1)).left).toBe(0);
    expect(budget(by('writer'), edits(9))).toMatchObject({ left: null, cost: 0 });
  });
  it('kertoo, miksi enempää ei voi muuttaa', () => {
    expect(limitFail(budget(by('sorcerer', 4), edits(4)), 100)).toMatch(/enempää/);
    expect(limitFail(budget(by('sorcerer', 4), edits(1)), 9)).toBe('Mana ei riitä: tarvitaan 10, nyt 9');
    expect(limitFail(budget(by('sorcerer', 4), edits(1)), 10)).toBeNull();
    expect(limitFail(budget(by('writer'), edits(40)), 0)).toBeNull();
  });
  it('jos writer lähtee kesken, maastoa ei voi lähettää, mutta joukot voi', () => {
    const land = toEdits(chart(), [{ type: 'paint', value: T.WATER, tiles: [3] }]);
    expect(sendFail(by('sorcerer', 4), land)).toMatch(/Writer ei ole enää vieressä/);
    expect(sendFail(by('writer'), land)).toBeNull();
    expect(sendFail(by('sorcerer', 4), edits(4))).toBeNull();
    expect(sendFail(by('sorcerer', 2), edits(4))).toMatch(/Kumoa osa/);
  });
});

describe('käsky', () => {
  const letter: LetterView = { kind: 'attack', at: { x: 4, y: 5 }, strength: 2, unitKinds: ['archer', 'swordsman', 'swordsman'], from: { x: 1, y: 1 } };
  it('kertoo saajat sanoin', () => {
    expect(letterFor(letter.unitKinds)).toBe('Käskyn saa: 2 miekkamiestä ja jousimies.');
    expect(letterFor(['scout'])).toBe('Käskyn saa: scout.');
    expect(letterFor([])).toMatch(/ei tiedetä/);
  });
  it('tunnistaa, muuttuiko vaikutus', () => {
    const a = letterOf(letter);
    expect(sameLetter(a, letterOf(letter))).toBe(true);
    expect(sameLetter(a, { ...a, at: { x: 9, y: 5 } })).toBe(false);
    expect(sameLetter({ ...a, kind: 'stop' }, { ...a, kind: 'stop', at: null, strength: 1 })).toBe(true);
    expect(sameLetter(a, { ...a, stance: 'dontAttack' })).toBe(false);
  });
});
