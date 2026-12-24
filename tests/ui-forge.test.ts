import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { idx, MAP_SIZE, T } from '../src/sim/types';
import type { Chart, GameView, LetterView, UnitKind } from '../src/sim/types';
import { applyDraft, brushTiles, editCount, eraseAction, FORGE_FAIL, houseSpot, manaFail, markKinds, paintable, strokeTiles, toEdits, type Action } from '../src/ui/draft';
import { LIMITS } from '../src/net/protocol';
import { letterFor, letterOf, sameLetter } from '../src/ui/letter';
import { contactsOf, Recipients } from '../src/ui/recipients';

const chart = (): Chart => ({
  terrain: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(T.GRASS), seenAt: new Int32Array(MAP_SIZE * MAP_SIZE),
  marks: new Map([[5, { id: 5, kind: 'archer', x: 8.5, y: 8.5, tick: 1 }]]), buildings: new Map([[7, { id: 7, kind: 'farm', x: 20, y: 20, size: 2, tick: 1 }]]), mines: [], seaMines: new Map(),
});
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

describe('muutosten raja verkkopelissä', () => {
  const plain = (s: string): string => s.replace(/\u00a0/g, ' ');
  it('laskuri näyttää ruudut, ei vetoja', () => {
    const tiles = Array.from({ length: 1850 }, (_, i) => 30 * MAP_SIZE + i), edits = toEdits(chart(), [{ type: 'paint', value: T.WATER, tiles }]);
    expect(plain(editCount(edits.length).text)).toBe('1 850 / 2 000 muutosta odottaa.');
  });
  it('rajalla väärennös lähtee, ja sen yli kerrotaan, paljonko pitää kumota', () => {
    expect(editCount(LIMITS.edits).over).toBe(false);
    expect(editCount(LIMITS.edits + 1).over).toBe(true);
    expect(plain(editCount(2001).text)).toBe('2 001 / 2 000 muutosta. Kumoa vähintään 1 muutos, muuten mitään ei lähetetä.');
    expect(plain(editCount(3130).text)).toBe('3 130 / 2 000 muutosta. Kumoa vähintään 1 130 muutosta, muuten mitään ei lähetetä.');
  });
  it('sama englanniksi, ja virhetekstissä on raja', () => {
    expect(plain(FORGE_FAIL.limit)).toBe('Muutoksia on liikaa: yhteen väärennökseen mahtuu enintään 2 000');
    setLang('en');
    expect(plain(editCount(1850).text)).toBe('1,850 / 2,000 changes pending.');
    expect(plain(editCount(2130).text)).toBe('2,130 / 2,000 changes. Undo at least 130 changes, or nothing will be sent.');
    expect(FORGE_FAIL.limit).toBe('Too many changes: one forgery holds at most 2,000');
    setLang('fi');
  });
});

describe('sorcererin mana väärentämisessä', () => {
  it('kertoo, jos mana ei riitä, ja hyväksyy kun mana riittää tai ei ole tiedossa', () => {
    expect(manaFail(20, 19.9)).toBe('Mana ei riitä: tarvitaan 20, nyt 19');
    expect(manaFail(20, 20)).toBeNull();
    expect(manaFail(15, 14)).toBe('Mana ei riitä: tarvitaan 15, nyt 14');
    expect(manaFail(15, null)).toBeNull();
  });
});

describe('käsky', () => {
  const letter: LetterView = { kind: 'attack', at: { x: 4, y: 5 }, unitKinds: ['archer', 'swordsman', 'swordsman'], from: { x: 1, y: 1 }, recipients: [] };
  it('kertoo saajat sanoin', () => {
    expect(letterFor(letter.unitKinds)).toBe('Käskyn saa: 2 miekkamiestä ja jousimies.');
    expect(letterFor(['scout'])).toBe('Käskyn saa: tiedustelija.');
    expect(letterFor([])).toMatch(/ei tiedetä/);
  });
  it('tunnistaa, muuttuiko vaikutus', () => {
    const a = letterOf(letter);
    expect(sameLetter(a, letterOf(letter))).toBe(true);
    expect(sameLetter(a, { ...a, at: { x: 9, y: 5 } })).toBe(false);
    expect(sameLetter({ ...a, kind: 'stop' }, { ...a, kind: 'stop', at: null })).toBe(true);
    expect(sameLetter(a, { ...a, stance: 'dontAttack' })).toBe(false);
  });
});

describe('käskyn saajat', () => {
  const at = { x: 1, y: 1, px: 1, py: 1 }, foe = (id: number, kind: UnitKind, owner?: number) => ({ id, kind, ...at, ...(owner === undefined ? {} : { owner }) });
  const see = (enemies: object[], marks: object[] = [], own: object[] = []) => ({ enemies, own, chart: { marks: new Map(marks.map((m) => [(m as { id: number }).id, m])) } }) as unknown as GameView;
  const letter = { recipients: [{ id: 1, kind: 'swordsman', on: true }, { id: 2, kind: 'swordsman', on: true }, { id: 3, kind: 'archer', on: true }] } as Pick<LetterView, 'recipients'>;

  it('kelpaavat vain kartalla olevat lähetin omistajan joukot, ei komentajia eikä viestinviejiä', () => {
    const v = see([foe(1, 'swordsman', 2), foe(5, 'archer', 3), foe(6, 'commander', 2), foe(7, 'messenger', 2), foe(8, 'worker', 2)], [foe(1, 'swordsman', 2), foe(9, 'archer', 2), foe(10, 'archer', 3), foe(11, 'scout'), foe(12, 'spy', 2)], [foe(12, 'spy')]);
    expect(contactsOf(v, { owner: 2 }).map((c) => [c.id, c.live])).toEqual([[1, true], [8, true], [9, false], [11, false]]);
    expect(contactsOf(v, {}).map((c) => c.id)).toEqual([1, 5, 8, 9, 10, 11]);
  });

  it('alkuperäiset ovat valmiina, ja klikkaus lisää ja poistaa', () => {
    const r = new Recipients(letter);
    r.update(contactsOf(see([foe(1, 'swordsman'), foe(9, 'cavalry')]), {}));
    expect([r.ids, r.changed, r.hidden]).toEqual([[1, 2, 3], false, [{ kind: 'swordsman', on: 1, all: 1 }, { kind: 'archer', on: 1, all: 1 }]]);
    r.toggle(1); r.toggle(9);
    expect([r.ids, r.kinds, r.changed, r.removed(1), r.removed(9)]).toEqual([[2, 3, 9], ['swordsman', 'archer', 'cavalry'], true, true, false]);
    r.toggle(1); r.toggle(9); r.toggle(555);
    expect([r.ids.sort(), r.changed]).toEqual([[1, 2, 3], false]);
  });

  it('kartalta puuttuvan voi poistaa ja palauttaa, ja kartalta kadonnut lisäys jää pois', () => {
    const r = new Recipients(letter);
    r.update(contactsOf(see([], [foe(9, 'cavalry')]), {}));
    r.shift('swordsman', false); r.shift('swordsman', false); r.shift('swordsman', false);
    expect(r.hidden).toEqual([{ kind: 'swordsman', on: 0, all: 2 }, { kind: 'archer', on: 1, all: 1 }]);
    r.shift('swordsman', true); r.toggle(9);
    expect(r.ids).toHaveLength(3);
    r.update([]);
    expect(r.ids).toEqual(expect.not.arrayContaining([9]));
    r.reset();
    expect([r.ids, r.changed]).toEqual([[1, 2, 3], false]);
  });
});
