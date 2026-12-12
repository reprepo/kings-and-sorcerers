import { describe, expect, it } from 'vitest';
import type { OwnView, UnitKind } from '../src/sim/types';
import {
  advance, allSoldiers, applySelection, buildCommand, draftIntent, extendDraft, formatTime, nextFight, nextIdleScout, noteRequest,
  pickBox, pickNearest, pruneRequests, randomSeed, routeMisses, summarize, type Requested,
} from '../src/ui/logic';
import { parseSettings } from '../src/ui/settings';

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked',
  fight: false, live: true, seenAt: 0, missing: false, awaiting: false, ...o,
});

describe('valinta', () => {
  const at = (id: number, kind: UnitKind, sx: number, sy: number) => ({ id, kind, sx, sy });

  it('laatikko toimii kaikkiin suuntiin ja jättää lähetin pois, ja komentajan, kun mukana on muita', () => {
    const units = [at(1, 'swordsman', 10, 10), at(2, 'commander', 12, 12), at(3, 'messenger', 14, 14), at(4, 'scout', 90, 90)];
    expect(pickBox(units, { x0: 20, y0: 20, x1: 0, y1: 0 })).toEqual([1]);
    expect(pickBox(units, { x0: 11, y0: 11, x1: 20, y1: 20 })).toEqual([2]);
    expect(pickBox([units[1]!, units[3]!], { x0: 0, y0: 0, x1: 99, y1: 99 })).toEqual([4]);
    expect(pickBox([units[2]!], { x0: 0, y0: 0, x1: 99, y1: 99 })).toEqual([]);
  });
  it('klikkaus osuu lähimpään säteen sisällä', () => {
    const units = [at(1, 'scout', 10, 10), at(2, 'scout', 16, 10)];
    expect(pickNearest(units, 14, 10, 10)?.id).toBe(2);
    expect(pickNearest(units, 100, 10, 10)).toBeNull();
  });
  it('Shift lisää, ja poistaa vasta kun kaikki osutut olivat valittuina', () => {
    const cur = new Set([1, 2]);
    expect([...applySelection(cur, [3], false)]).toEqual([3]);
    expect([...applySelection(cur, [2, 3], true)]).toEqual([1, 2, 3]);
    expect([...applySelection(cur, [2], true)]).toEqual([1]);
    expect([...applySelection(cur, [], true)]).toEqual([1, 2]);
  });
  it('joutilaat scoutit käydään läpi vuorotellen', () => {
    const a = unit('scout'), b = unit('scout'), far = unit('scout', { live: false }), busy = unit('scout', { state: 'moving' });
    const own = [a, far, busy, b];
    expect(nextIdleScout(own, new Set())?.id).toBe(a.id);
    expect(nextIdleScout(own, new Set([a.id]))?.id).toBe(b.id);
    expect(nextIdleScout(own, new Set([b.id]))?.id).toBe(a.id);
    expect(nextIdleScout([busy], new Set())).toBeNull();
  });
});

describe('käskyt', () => {
  const sword = unit('swordsman'), scout = unit('scout'), boss = unit('commander'), mess = unit('messenger');
  const far = unit('archer', { live: false });
  const all = [sword, scout, boss, mess, far];
  const p = { x: 5, y: 6 };

  it('liike koskee kaikkia paitsi lähettiä, eikä muuta fightia', () => {
    expect(buildCommand(all, { type: 'move', points: [p] }, 2))
      .toEqual({ unitIds: [sword.id, scout.id, boss.id, far.id], kind: 'move', points: [p], strength: 2 });
    expect(buildCommand([mess], { type: 'move', points: [p] }, 1)).toBeNull();
  });
  it('F on liike, joka kytkee fightin', () => {
    expect(buildCommand([sword], { type: 'fight', points: [p] }, 3)).toEqual({ unitIds: [sword.id], kind: 'move', points: [p], strength: 3, fight: true });
  });
  it('hyökkäykseen lähtevät vain aseelliset, ja kohde kulkee mukana', () => {
    expect(buildCommand(all, { type: 'attack', points: [p], targetId: 77 }, 1))
      .toEqual({ unitIds: [sword.id, boss.id, far.id], kind: 'attack', points: [p], strength: 1, targetId: 77 });
    expect(buildCommand([scout], { type: 'attack', points: [p] }, 1)).toBeNull();
  });
  it('komentaja tottelee kuten sotilas', () => {
    expect(buildCommand([boss], { type: 'fight', points: [p] }, 2)).toEqual({ unitIds: [boss.id], kind: 'move', points: [p], strength: 2, fight: true });
    expect(summarize([boss]).armed).toBe(1);
  });
  it('tilannetta kysytään vain kaukaisilta', () => {
    expect(buildCommand(all, { type: 'query' }, 1)).toEqual({ unitIds: [far.id], kind: 'none', points: [], strength: 1 });
    expect(buildCommand([sword], { type: 'query' }, 1)).toBeNull();
  });
  it('käytöstila, fight ja seis', () => {
    expect(buildCommand(all, { type: 'stance', stance: 'dontAttack' }, 1)).toMatchObject({ kind: 'none', stance: 'dontAttack', unitIds: [sword.id, boss.id, far.id] });
    expect(buildCommand(all, { type: 'fightMode', on: false }, 1)).toMatchObject({ kind: 'none', fight: false });
    expect(buildCommand(all, { type: 'stop' }, 1)).toMatchObject({ kind: 'stop', points: [] });
  });
  it('voimakkuus ei koske pelkkiä scouteja, ja pisteet pysyvät kartalla', () => {
    expect(buildCommand([scout], { type: 'move', points: [{ x: -4, y: 200 }] }, 3)).toMatchObject({ strength: 1, points: [{ x: 0.5, y: 95.5 }] });
  });
});

describe('pikavalinnat ja esikatselu', () => {
  it('kaikki sotilaat: myös haamut, ei komentajaa, scoutteja eikä lähettejä', () => {
    const a = unit('swordsman'), b = unit('archer', { live: false, missing: true });
    expect(allSoldiers([a, unit('commander'), unit('scout'), unit('messenger'), b])).toEqual([a.id, b.id]);
  });
  it('kertoo, jos reitti päättyy selvästi muualle kuin pyydettiin', () => {
    const to = { x: 10, y: 10 }, path = (x: number) => [{ x: 0, y: 10 }, { x, y: 10 }];
    expect(routeMisses([], to, 'move')).toBe(true);
    expect(routeMisses(path(9), to, 'move')).toBe(false);
    expect(routeMisses(path(6), to, 'fight')).toBe(true);
    expect(routeMisses(path(6), to, 'attack')).toBe(false); // alueelle pääsee
    expect(routeMisses(path(3), to, 'attack')).toBe(true);
  });
});

describe('reitti', () => {
  it('kerää pisteet yhdeksi käskyksi', () => {
    let d = extendDraft(null, 'move', { x: 1, y: 1 });
    d = extendDraft(d, 'move', { x: 2, y: 2 });
    d = extendDraft(d, 'attack', { x: 3, y: 3 }, 9);
    expect(draftIntent(d!)).toEqual({ type: 'attack', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }], targetId: 9 });
    expect(extendDraft(d, 'move', { x: 4, y: 4 })).toBeNull();
  });
  it('fight säilyy, vaikka reitti jatkuu', () => {
    const d = extendDraft(extendDraft(null, 'fight', { x: 1, y: 1 }), 'move', { x: 2, y: 2 });
    expect(d).toMatchObject({ type: 'fight', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] });
  });
});

describe('yhteenveto', () => {
  it('kertoo sekalaisen käytöstilan ja yhteyden', () => {
    const s = summarize([
      unit('swordsman', { stance: 'fireAtWill', fight: true }), unit('swordsman', { live: false, awaiting: true }),
      unit('archer', { live: false, missing: true }), unit('scout', { stance: 'fireAtWill' }),
    ]);
    expect(s).toMatchObject({ total: 4, live: 2, known: 1, missing: 1, awaiting: 1, armed: 3 });
    expect(s.stance.fireAtWill).toMatchObject({ count: 1, tally: 'some' });
    expect(s.stance.dontAttack.tally).toBe('none');
    expect(s.fight).toMatchObject({ count: 1, tally: 'some' });
    expect(s.kinds.map((k) => k.kind)).toEqual(['swordsman', 'archer', 'scout']);
  });
  it('muistaa kaukaiselle lähetetyn muutoksen vahvistukseen asti', () => {
    const near = unit('swordsman'), far = unit('swordsman', { live: false });
    const req = new Map<number, Requested>();
    const spec = buildCommand([near, far], { type: 'stance', stance: 'fireAtWill' }, 1)!;
    noteRequest(req, [near, far], spec);
    expect([...req.keys()]).toEqual([far.id]);
    far.awaiting = true;
    pruneRequests(req, [near, far]);
    expect(summarize([near, far], req).stance.fireAtWill.onWay).toBe(1);
    const other = new Map(req);
    pruneRequests(other, [near, { ...far, stance: 'fireAtWill' }]); // toinen käsky on yhä matkalla
    expect(other.size).toBe(0);
    noteRequest(req, [near, far], spec);
    far.awaiting = false;
    pruneRequests(req, [near, far]);
    expect(req.size).toBe(0);
  });
  it('fight kytkeytyy ensin kaikille ja vasta sitten pois', () => {
    const a = unit('swordsman', { fight: true }), b = unit('swordsman');
    expect(nextFight([a, b], new Map())).toBe(true);
    expect(nextFight([a, b], new Map([[b.id, { fight: true }]]))).toBe(false);
    expect(nextFight([a, unit('scout')], new Map())).toBe(false);
  });
});

describe('aika ja asetukset', () => {
  it('askeleet kertyvät nopeuden mukaan, eikä pitkä tauko kasaudu', () => {
    expect(advance(0, 0.05, 1)).toEqual({ steps: 1, acc: 0 });
    expect(advance(0.5, 0.0125, 1).steps).toBe(0);
    expect(advance(0, 0.05, 2).steps).toBe(2);
    expect(advance(0, 60, 1).steps).toBe(5);
    let acc = 0, n = 0;
    for (let i = 0; i < 600; i++) { const a = advance(acc, 1 / 60, 1.5); acc = a.acc; n += a.steps; }
    expect(Math.abs(n - 300)).toBeLessThanOrEqual(1);
  });
  it('kello ja seed', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(20 * 754)).toBe('12:34');
    expect(randomSeed()).toMatch(/^[a-z2-9]{7}$/);
  });
  it('rikkinäiset asetukset palautuvat oletukseen', () => {
    expect(parseSettings('{oops')).toEqual({ seed: '', speed: 1 });
    expect(parseSettings('null')).toEqual({ seed: '', speed: 1 });
    expect(parseSettings('{"seed":"äö","speed":7}')).toEqual({ seed: 'äö', speed: 1 });
    expect(parseSettings('{"seed":"x","speed":1.5}')).toEqual({ seed: 'x', speed: 1.5 });
  });
});
