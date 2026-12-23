// Velhon oppilas (UUDET_JOUKOT.md, luku 5): hallitsee vain tiedon kantajia, väärentää ja ylenee velhoksi magical sanctumissa.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { parseClientMessage } from '../src/net/protocol';
import { APPRENTICE_CONTROL, BUILDINGS, FORGE, MANA, PROMOTION, PUPIL_FORGE, SPELLS, TRAINING } from '../src/sim/data';
import { forgeLetter, forgeSketch, openLetter, openSketch } from '../src/sim/deceit';
import { castNow, release } from '../src/sim/magic';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { rectDist } from '../src/sim/places';
import { capture } from '../src/sim/snapshot';
import { T, TPS, idx, type MapEdit, type OwnView, type Team, type UnitKind, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { type Building, type Unit } from '../src/sim/world';
import { castLines, pickCaster, spellFail, type SpellTarget } from '../src/ui/magic';
import { nearestSanctum, nextPupil, promoteShortage, pupilsOf } from '../src/ui/promote';
import { DUEL, arena, gap, type Arena } from './arena';

const duel = (chart: 'true' | 'blank' = 'true'): Arena => arena(chart, undefined, undefined, { seats: DUEL });
const texts = (a: Arena): string[] => a.texts(0);
/** Pelaajan 0 sanctum kuninkaan lähellä, oppilas sen vieressä ja varaa ylennykseen. */
function school(chart: 'true' | 'blank' = 'true', at = { x: 24.5, y: 16.5 }): { a: Arena; b: Building; p: Unit } {
  const a = duel(chart), b = a.raise('manaFountain', 20, 18, 0), p = a.put(0, 'apprentice', at.x, at.y);
  a.raise('farm', 8, 8, 0);
  a.me.gold = 500; a.me.wood = 500;
  return { a, b, p };
}
const promote = (a: Arena, p: Unit, b: Building): void => a.command({ unitIds: [p.id], kind: 'promote', buildingId: b.id }, p.owner);
const STEPS = PROMOTION.seconds * TPS;

describe('oppilaan loitsut', () => {
  it('on aseeton, ja molempien kansojen oppilas on samanlainen', () => {
    expect([STATS.apprentice.weapon, STATS.apprentice.hp]).toEqual([null, 50]);
    const a = arena('true', undefined, undefined, { seats: DUEL, faction: 'brute' }), one = a.put(0, 'apprentice', 20.5, 20.5), two = a.put(1, 'apprentice', 75.5, 75.5);
    expect([one.hp, two.hp]).toEqual([50, 50]);
    expect(one.mana).toBe(40);
  });

  it.each(['messenger', 'scout', 'pigeon'] as const)('ottaa hallintaan 40 sekunniksi: %s', (kind) => {
    const a = duel(), p = a.put(0, 'apprentice', 18.5, 18.5), t = a.put(1, kind, 22.5, 18.5);
    if (kind === 'pigeon') a.raise('fortress', 22, 20, 1); // koditon kyyhky katoaisi heti, kotimatkalla olevan ehtii kaapata
    a.run(1);
    a.command({ unitIds: [p.id], kind: 'cast', spell: 'mindControl', targetId: t.id });
    a.until(() => t.thrall !== null, 3 * TPS);
    expect(Math.abs(t.thrall!.until - a.w.tick - APPRENTICE_CONTROL.seconds * TPS)).toBeLessThanOrEqual(1);
    expect(p.mana).toBeCloseTo(40 - SPELLS.mindControl.cheapMana, 0);
  });

  it('ei voi ottaa hallintaan muita, eikä mana tai matka kulu yritykseen', () => {
    const a = duel(), p = a.put(0, 'apprentice', 18.5, 18.5);
    a.me.king.stance = 'dontAttack';
    p.mana = 50;
    for (const kind of ['swordsman', 'worker', 'sorcerer', 'griffinRider', 'apprentice'] as UnitKind[]) {
      const t = a.put(1, kind, 22.5, 18.5);
      t.stance = 'dontAttack';
      a.run(1);
      a.command({ unitIds: [p.id], kind: 'cast', spell: 'mindControl', targetId: t.id });
      a.run(TPS);
      expect([kind, t.thrall, p.mana, p.x]).toEqual([kind, null, 50, 18.5]);
      t.dead = true;
      a.run(1);
    }
  });

  it('valejoukko ei paljastu oppilaan loitsusta', () => {
    const a = duel(), p = a.put(0, 'apprentice', 18.5, 18.5), t = a.put(1, 'decoy', 22.5, 18.5);
    t.looks = 'swordsman'; t.stance = 'dontAttack'; a.me.king.stance = 'dontAttack';
    a.run(1);
    a.command({ unitIds: [p.id], kind: 'cast', spell: 'mindControl', targetId: t.id });
    a.run(TPS);
    expect(texts(a).join()).not.toMatch(/valejoukko/i);
    expect(p.mana).toBeGreaterThanOrEqual(40);
  });

  it('kantama on 6 ruutua: kauempaa se kävelee ensin lähemmäs', () => {
    const a = duel(), p = a.put(0, 'apprentice', 18.5, 18.5), t = a.put(1, 'scout', 26, 18.5);
    a.run(1);
    a.command({ unitIds: [p.id], kind: 'cast', spell: 'mindControl', targetId: t.id });
    a.run(2);
    expect(t.thrall).toBeNull();
    a.until(() => t.thrall !== null, 5 * TPS);
    expect(gap(p, t)).toBeLessThanOrEqual(APPRENTICE_CONTROL.range + 0.1);
  });

  it('väärentää käskyn 15 manalla', () => {
    const a = duel(), far = a.put(1, 'swordsman', 40.5, 80.5), t = a.put(1, 'messenger', 76.5, 80.5), p = a.put(0, 'apprentice', 62.5, 77.5);
    for (const u of [far, a.foe.king]) u.stance = 'dontAttack';
    a.command({ unitIds: [far.id], kind: 'move', points: [{ x: 40.5, y: 70.5 }] }, 1);
    a.until(() => gap(t, p) < 5, 20 * TPS);
    // Suoraan oppilaalle, vaikka se on kaukana kuninkaastaan.
    receiveOrder(a.w, p, makeOrder(a.w, 0, { unitIds: [p.id], kind: 'cast', spell: 'mindControl', targetId: t.id, points: [{ x: t.x, y: t.y }] }, [p], a.w.ground[0].slice()));
    a.until(() => t.thrall !== null, 2 * TPS);
    p.mana = 20;
    expect(openLetter(a.w, 0, t.id)).not.toBeNull();
    expect(forgeLetter(a.w, 0, t.id, { kind: 'stop', at: null })).toBe('ok');
    expect(p.mana).toBeCloseTo(20 - FORGE.letterMana, 5);
    expect(t.courier!.forged).not.toBeNull();
  });

  it('mana palautuu hitaasti, sanctumin luona nopeasti, eikä ylitä viittäkymmentä', () => {
    const a = duel(), far = a.put(0, 'apprentice', 40.5, 15.5), near = a.put(0, 'apprentice', 24.5, 18.5);
    a.raise('manaFountain', 20, 18, 0);
    far.mana = near.mana = 10;
    a.run(10 * TPS);
    expect(far.mana).toBeCloseTo(10 + 10 * MANA.perSecond, 1);
    expect(near.mana).toBeCloseTo(10 + 10 * (MANA.perSecond + MANA.fountain), 1);
    let most = 0;
    a.run(120 * TPS, () => { most = Math.max(most, far.mana, near.mana); });
    expect(most).toBe(50);
  });

  it('oppilasta ei voi kouluttaa missään rakennuksessa', () => {
    expect(Object.values(BUILDINGS).some((b) => b.makes.includes('apprentice'))).toBe(false);
  });
});

describe('oppilaan väärentämä kartta', () => {
  /** Tiedustelija kaapataan paikassa (10,5; 40,5). full = se on nähnyt koko kartan, ja kaukana siinä on rakennus, joukko, metsää ja miina. */
  function caught(kind: 'apprentice' | 'sorcerer' = 'apprentice', full = true): { a: Arena; s: Unit; p: Unit } {
    const a = duel('blank'), s = a.put(1, 'scout', 10.5, 40.5), p = a.put(0, kind, 13.5, 40.5), c = s.sketch!;
    s.stance = a.me.king.stance = 'dontAttack';
    p.mana = 50;
    a.run(1);
    if (full) {
      c.terrain.fill(T.GRASS); c.seenAt.fill(1);
      for (let x = 70; x < 90; x++) c.terrain[idx(x, 40)] = T.FOREST;
      for (const [id, x] of [[9001, 30], [9002, 72]] as const) {
        c.buildings.set(id, { id, kind: 'farm', x, y: 44, size: 2, tick: 1 });
        for (const t of [idx(x, 44), idx(x + 1, 44), idx(x, 45), idx(x + 1, 45)]) c.terrain[t] = T.BUILDING;
        c.marks.set(id + 10, { id: id + 10, kind: 'commander', x: x + 0.5, y: 36.5, tick: 1 });
        c.seaMines.set(id + 20, { id: id + 20, x: x + 0.5, y: 34.5 });
        c.mines.push({ tile: idx(x, 50), x, y: 50, gold: 500, workers: 3, tick: 1 });
      }
    }
    castNow(a.w, p, s, 'mindControl');
    a.run(1);
    return { a, s, p };
  }
  const tile = (x: number, y: number, value: number = T.WATER): MapEdit => ({ type: 'terrain', tile: idx(x, y), value });

  it('kartasta näkyy vain 50 ruutua kaappauspaikan ympäriltä', () => {
    const { a, s } = caught(), c = openSketch(a.w, 0, s.id)!, at = s.thrall!.limit!;
    expect(a.view(0).own.find((u) => u.id === s.id)!.thrall!.limit).toEqual(at);
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
      const near = Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y) <= PUPIL_FORGE.see, i = idx(x, y);
      if ((c.terrain[i] !== T.UNKNOWN) !== near || (c.seenAt[i] >= 0) !== near) throw new Error(`ruutu ${x},${y}`);
    }
    expect([[...c.buildings.keys()], [...c.marks.keys()], [...c.seaMines.keys()], c.mines.map((m) => m.x)]).toEqual([[9001], [9011], [9021], [30]]);
    expect([s.sketch!.buildings.size, s.sketch!.marks.size]).toEqual([2, 2]); // piirros itse ei muutu katsomisesta
  });

  it('karttaa voi muuttaa 70 ruudun päähän, ja omat muutokset näkyvät myös 50 ruudun takana', () => {
    const { a, s } = caught(), at = s.thrall!.limit!;
    const far: MapEdit[] = [
      tile(Math.floor(at.x) + 71, 40), { type: 'addMark', kind: 'archer', x: at.x + 70.5, y: at.y },
      { type: 'addBuilding', kind: 'main', x: Math.floor(at.x) + 69, y: 40 }, { type: 'addMine', x: at.x + 70.5, y: at.y },
    ];
    for (const e of far) expect(forgeSketch(a.w, 0, s.id, [e]), JSON.stringify(e)).toBe('notPossible');
    expect(a.w.forgeries).toEqual([]);
    expect(forgeSketch(a.w, 0, s.id, [tile(75, 41), { type: 'addMark', kind: 'archer', x: 68.5, y: 40.5 }, { type: 'addBuilding', kind: 'farm', x: 66, y: 42 }, { type: 'addMine', x: 75.5, y: 41.5 }])).toBe('ok');
    const c = openSketch(a.w, 0, s.id)!;
    expect([c.terrain[idx(75, 41)], c.terrain[idx(76, 41)], c.terrain[idx(66, 42)]]).toEqual([T.WATER, T.UNKNOWN, T.BUILDING]);
    expect([[...c.marks.values()].filter((m) => m.kind === 'archer').length, c.buildings.size, c.seaMines.size]).toEqual([1, 2, 2]);
    expect(s.sketch!.terrain[idx(75, 41)]).toBe(T.WATER);
  });

  it('saman piirroksen toinen väärentäjä näkee omat muutoksensa 50 ruudun takana mutta ei ensimmäisen tekemiä', () => {
    const seats: { team: Team; base: Vec }[] = [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }, { team: 2, base: { x: 15.5, y: 80.5 } }];
    const a = arena('blank', undefined, undefined, { seats }), s = a.put(1, 'scout', 10.5, 40.5), first = a.put(2, 'apprentice', 13.5, 40.5);
    s.stance = 'dontAttack';
    for (const p of a.w.players) p.king.stance = 'dontAttack';
    first.mana = 50;
    a.run(1);
    s.sketch!.terrain.fill(T.GRASS); s.sketch!.seenAt.fill(1);
    castNow(a.w, first, s, 'mindControl');
    a.run(1);
    expect(forgeSketch(a.w, 2, s.id, [tile(66, 36), { type: 'addMark', kind: 'giant', x: 68.5, y: 38.5 }])).toBe('ok');
    release(a.w, s);
    const second = a.put(0, 'apprentice', s.x + 3, s.y);
    second.mana = 50;
    castNow(a.w, second, s, 'mindControl');
    a.run(1);
    expect(forgeSketch(a.w, 0, s.id, [
      tile(69, 40), { type: 'addMark', kind: 'archer', x: 68.5, y: 40.5 }, { type: 'addBuilding', kind: 'farm', x: 66, y: 45 }, { type: 'addMine', x: 69.5, y: 40.5 },
    ])).toBe('ok');
    const c = openSketch(a.w, 0, s.id)!;
    expect([[...c.marks.values()].map((m) => m.kind), [...c.buildings.values()].map((b) => b.x), c.seaMines.size]).toEqual([['archer'], [66], 1]);
    expect([c.terrain[idx(69, 40)], c.terrain[idx(66, 36)]]).toEqual([T.WATER, T.UNKNOWN]);
    expect([...s.sketch!.marks.values()].map((m) => m.kind).sort()).toEqual(['archer', 'giant']); // perille menevät molempien muutokset
  });

  it('näkymättömän alueen muuttaminen ei kerro, mitä siellä on', () => {
    const probe = (full: boolean): unknown => {
      const { a, s } = caught('apprentice', full), out: unknown[] = [];
      const tries: MapEdit[][] = [
        [{ type: 'addMine', x: 72.5, y: 41.5 }], [tile(72, 40, T.FOREST)], [tile(73, 40, T.GRASS)], [tile(72, 44)], [{ type: 'addBuilding', kind: 'farm', x: 73, y: 45 }],
        [{ type: 'removeBuilding', id: 9002 }], [{ type: 'removeMark', id: 9012 }], [{ type: 'removeMine', id: 9022 }], [{ type: 'addMark', kind: 'archer', x: 74.5, y: 38.5 }],
      ];
      for (const edits of tries) out.push(forgeSketch(a.w, 0, s.id, edits));
      const c = openSketch(a.w, 0, s.id)!, latest = Math.max(...c.seenAt);
      for (let y = 0; y < 96; y++) for (let x = 62; x < 96; x++) { const i = idx(x, y); if (c.terrain[i] !== T.UNKNOWN) out.push([x, y, c.terrain[i], c.seenAt[i] === latest]); }
      out.push([...c.buildings.values()].filter((b) => b.x > 61).map((b) => [b.kind, b.x, b.y, b.tick === latest]), [...c.marks.values()].filter((m) => m.x > 61).map((m) => [m.kind, m.x, m.tick === latest]));
      return out;
    };
    expect(probe(true)).toEqual(probe(false));
  });

  it('näkymätön rakennus jää maalatun alle myös perille menevässä piirroksessa', () => {
    const { a, s } = caught();
    expect(forgeSketch(a.w, 0, s.id, [tile(72, 44)])).toBe('ok');
    expect(s.sketch!.buildings.has(9002)).toBe(false);
    expect([s.sketch!.terrain[idx(72, 44)], s.sketch!.terrain[idx(73, 45)]]).toEqual([T.WATER, T.GRASS]);
    expect(openSketch(a.w, 0, s.id)!.terrain[idx(73, 45)]).toBe(T.UNKNOWN);
  });

  it.each<[string, MapEdit[], number]>([
    ['maa', [tile(72, 41, T.GRASS)], 0], ['rakennus', [{ type: 'addBuilding', kind: 'farm', x: 72, y: 41 }], 0], ['vesi', [tile(72, 41, T.WATER)], 1], ['maa viereen', [tile(71, 41, T.GRASS)], 1],
  ])('näkymätön miina poistuu maan ja rakennuksen alta, vesi säilyttää sen: %s', (_, edits, left) => {
    const { a, s } = caught();
    s.sketch!.seaMines.clear();
    s.sketch!.seaMines.set(9022, { id: 9022, x: 72.5, y: 41.5 });
    expect(openSketch(a.w, 0, s.id)!.seaMines.size).toBe(0); // oppilas ei näe sitä
    expect(forgeSketch(a.w, 0, s.id, edits)).toBe('ok');
    expect(s.sketch!.seaMines.size).toBe(left);
  });

  it('raja koskee myös hallinnan päätyttyä ehtivää luonnosta', () => {
    const { a, s } = caught(), x = Math.floor(s.thrall!.limit!.x);
    s.thrall!.until = a.w.tick + 1;
    a.run(3);
    expect(s.thrall).toBeNull();
    expect(forgeSketch(a.w, 0, s.id, [tile(x + 71, 40)])).toBe('notPossible');
    expect(forgeSketch(a.w, 0, s.id, [tile(x + 68, 40)])).toBe('ok');
  });

  it('velhon hallinnassa rajoja ei ole', () => {
    const { a, s } = caught('sorcerer'), c = openSketch(a.w, 0, s.id)!;
    expect(a.view(0).own.find((u) => u.id === s.id)!.thrall!.limit).toBeUndefined();
    expect([c.buildings.size, c.marks.size, c.terrain[idx(95, 95)]]).toEqual([2, 2, T.GRASS]);
    expect(forgeSketch(a.w, 0, s.id, [tile(95, 95)])).toBe('ok');
  });
});

describe('ylennys velhoksi', () => {
  it('hinta on koulutusten erotus', () => {
    expect(PROMOTION).toMatchObject({ cost: { gold: 80, wood: 40 }, food: 1, seconds: 15 });
    expect(PROMOTION.cost.gold + TRAINING.apprentice.cost.gold).toBe(TRAINING.sorcerer.cost.gold);
  });

  it('kävelee itse sanctumille, maksaa erotuksen, on sisällä turvassa ja tulee ulos tavallisena velhona mana tallella', () => {
    const { a, b, p } = school('true', { x: 26.5, y: 13.5 }), before = a.view().resources.foodUsed;
    p.mana = 12; p.hp = 25;
    const foe = a.put(1, 'archer', 27.5, 22.5);
    for (const u of [foe, a.me.king]) u.stance = 'dontAttack';
    promote(a, p, b);
    expect([a.me.gold, p.aboard]).toEqual([500, 0]); // maksetaan vasta ovella
    a.until(() => p.aboard === b.id, 20 * TPS);
    expect([a.me.gold, a.me.wood]).toEqual([420, 460]);
    const hp = p.hp;
    expect(a.view(1).enemies.some((e) => e.id === p.id)).toBe(false);
    foe.stance = 'fireAtWill';
    a.run(Math.floor(STEPS / 2));
    expect(p.hp).toBeGreaterThanOrEqual(hp);
    expect(a.own(p)!.promoting).toBeCloseTo(0.5, 1);
    expect(a.view().resources.foodUsed).toBe(before + 1);
    const mana = p.mana;
    foe.stance = 'dontAttack';
    const left = a.until(() => p.kind === 'sorcerer', STEPS);
    expect(Math.abs(Math.floor(STEPS / 2) + left - STEPS)).toBeLessThanOrEqual(1);
    expect(p).toMatchObject({ aboard: 0, promotion: null });
    expect(p.mana).toBeGreaterThanOrEqual(mana);
    expect(p.hp / STATS.sorcerer.hp).toBeGreaterThan(0.49);
    expect(rectDist(p, b)).toBeGreaterThan(0);
    expect(a.view().resources.foodUsed).toBe(before + 1);
    a.run(1);
    expect(a.own(p)).toMatchObject({ id: p.id, kind: 'sorcerer', maxHp: STATS.sorcerer.hp, autocast: { mindControl: false, heal: false, raiseDead: false, repair: false } });
    expect(a.own(p)!.promoting).toBeUndefined();
    expect(texts(a)).toContain('Velhon oppilas ylennettiin velhoksi.');
  });

  it('ylennetty velho loitsii kuin muutkin', () => {
    const { a, b, p } = school();
    promote(a, p, b);
    a.until(() => p.kind === 'sorcerer', 40 * TPS);
    a.run(1);
    const hurt = a.put(0, 'swordsman', p.x + 1, p.y);
    hurt.hp = 10; p.mana = 100;
    a.command({ unitIds: [p.id], kind: 'cast', spell: 'heal', targetId: hurt.id });
    a.until(() => hurt.hp > 60, 5 * TPS);
  });

  it('varojen puuttuessa oppilas jää oven eteen ja syy kerrotaan', () => {
    const { a, b, p } = school();
    promote(a, p, b);
    a.me.gold = 50;
    a.run(20 * TPS);
    expect([p.kind, p.aboard, p.promotion, a.me.gold, a.me.wood]).toEqual(['apprentice', 0, null, 50, 500]);
    expect(texts(a).join()).toMatch(/Varat eivät riitä ylennykseen/);
  });

  it('ruuan puuttuessa ei ylennetä', () => {
    const { a, b, p } = school();
    while (a.view().resources.foodUsed < a.view().resources.foodCap) a.put(0, 'swordsman', 6.5 + (a.w.units.length % 20), 30.5 + Math.floor(a.w.units.length / 20));
    promote(a, p, b);
    a.run(15 * TPS);
    expect([p.kind, p.aboard, a.me.gold]).toEqual(['apprentice', 0, 500]);
  });

  it('sanctumin tuhoutuessa oppilas tulee ulos elossa ja loppuosa hinnasta palautuu', () => {
    const { a, b, p } = school();
    promote(a, p, b);
    a.until(() => p.aboard === b.id, 20 * TPS);
    a.run(Math.floor(STEPS / 2));
    b.hp = 0;
    a.run(2);
    expect(p).toMatchObject({ kind: 'apprentice', aboard: 0, promotion: null, dead: false });
    expect(a.me.gold).toBeGreaterThan(450);
    expect(a.me.gold).toBeLessThan(470);
    expect(a.own(p)).toMatchObject({ kind: 'apprentice' });
    a.command({ unitIds: [p.id], kind: 'move', points: [{ x: 30.5, y: 16.5 }] });
    a.run(8 * TPS);
    expect(gap(p, { x: 30.5, y: 16.5 } as Unit)).toBeLessThan(1);
  });

  it('sisällä olevalle annettu käsky alkaa vasta ylennyksen jälkeen', () => {
    const { a, b, p } = school();
    promote(a, p, b);
    a.until(() => p.aboard === b.id, 20 * TPS);
    a.command({ unitIds: [p.id], kind: 'move', points: [{ x: 35.5, y: 16.5 }] });
    a.run(STEPS - 5);
    expect([p.kind, p.aboard]).toEqual(['apprentice', b.id]);
    a.until(() => gap(p, { x: 35.5, y: 16.5 } as Unit) < 1, 15 * TPS);
    expect(p.kind).toBe('sorcerer');
  });

  it('toinen ylennyskäsky ei veloita eikä vie valmista velhoa takaisin sisään', () => {
    const { a, b, p } = school();
    promote(a, p, b);
    a.until(() => p.aboard === b.id, 20 * TPS);
    promote(a, p, b);
    a.run(3 * STEPS);
    expect([p.kind, p.aboard, a.me.gold, a.me.wood]).toEqual(['sorcerer', 0, 420, 460]);
  });

  it('kaukainen oppilas saa käskyn viestinviejältä', () => {
    const { a, b, p } = school('blank', { x: 45.5, y: 18.5 });
    a.put(0, 'messenger', 18.5, 15.5);
    promote(a, p, b);
    expect([p.current, a.own(p)!.awaiting]).toEqual([null, true]);
    a.until(() => p.kind === 'sorcerer', 120 * TPS);
  });

  it('muut joukot, vieras sanctum, keskeneräinen sanctum ja hallittu oppilas eivät kelpaa', () => {
    const { a, b, p } = school(), sword = a.put(0, 'swordsman', 24.5, 17.5), foreign = a.raise('manaFountain', 70, 70, 1);
    promote(a, sword, b);
    promote(a, p, foreign);
    a.run(2);
    expect([sword.current, p.current]).toEqual([null, null]);
    b.done = false;
    promote(a, p, b);
    a.run(2);
    expect(p.current).toBeNull();
    b.done = true;
    const theirs = a.put(1, 'apprentice', 25.5, 17.5), m = a.put(0, 'sorcerer', 22.5, 16.5);
    theirs.stance = m.stance = a.me.king.stance = 'dontAttack'; sword.stance = 'dontAttack'; m.mana = 100;
    a.run(1);
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: theirs.id });
    a.until(() => theirs.thrall !== null, 5 * TPS);
    a.run(1);
    a.command({ unitIds: [theirs.id], kind: 'promote', buildingId: b.id });
    a.run(10 * TPS);
    expect([theirs.kind, theirs.aboard, theirs.promotion]).toEqual(['apprentice', 0, null]);
  });

  it('matkalla kaapattu oppilas näyttää omistajalle yhä olevan menossa ylennettäväksi', () => {
    const { a, b, p } = school('true', { x: 26.5, y: 12.5 }), thief = a.put(1, 'sorcerer', 31.5, 10.5);
    for (const u of [thief, a.me.king]) u.stance = 'dontAttack';
    thief.mana = 100;
    promote(a, p, b);
    a.run(2);
    expect(a.own(p)!.promoting).toBe(0);
    receiveOrder(a.w, thief, makeOrder(a.w, 1, { unitIds: [thief.id], kind: 'cast', spell: 'mindControl', targetId: p.id, points: [{ x: p.x, y: p.y }] }, [thief], a.w.ground[1].slice()));
    a.until(() => p.thrall !== null, 3 * TPS);
    a.run(1);
    expect(a.own(p)).toMatchObject({ promoting: 0, thrall: null });
    expect(a.view(1).own.find((u) => u.id === p.id)!.promoting).toBeUndefined();
  });

  it('käsky kulkee verkon yli, ja tallennuksen palautus peruu myös lajin vaihdon', () => {
    const cmd = (spec: object) => parseClientMessage(JSON.stringify({ t: 'cmd', spec: { unitIds: [1], kind: 'promote', points: [], ...spec } }));
    expect(cmd({ buildingId: 4 })).toMatchObject({ spec: { kind: 'promote', buildingId: 4 } });
    expect(cmd({ buildingId: 'x' })).toBeNull();
    const { a, b, p } = school(), ids = (): unknown => [p.kind, p.aboard, p.mana, p.x, p.y, a.me.gold, p.promotion?.left];
    promote(a, p, b);
    a.until(() => p.aboard === b.id, 20 * TPS);
    const restore = capture([a.s]), saved = ids();
    a.until(() => p.kind === 'sorcerer', STEPS + 1);
    const end = ids();
    restore();
    expect(ids()).toEqual(saved);
    a.until(() => p.kind === 'sorcerer', STEPS + 1);
    expect(ids()).toEqual(end);
  });
});

describe('käyttöliittymä', () => {
  let id = 0;
  const own = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
    id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 50, state: 'idle', stance: 'dontAttack', hold: true, returnHome: false, repeat: false, job: null, carrying: null, followId: null,
    queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: 50, hidden: null, looks: null, thrall: null, ...o,
  });
  const foe = (kind: UnitKind): SpellTarget => ({ id: 900, kind, at: { x: 12, y: 10 }, side: 'foe' });

  it('pelkälle oppilaalle kerrotaan, mitä se voi hallita, ja loitsijaksi valitaan vain kohteeseen sopiva', () => {
    const p = own('apprentice', { x: 11 }), m = own('sorcerer', { mana: 100 });
    expect(spellFail('mindControl', foe('swordsman'), [p])).toMatch(/Oppilas/);
    expect(spellFail('mindControl', foe('swordsman'), [p, m])).toBeNull();
    for (const k of ['messenger', 'scout', 'pigeon'] as const) expect(spellFail('mindControl', foe(k), [p])).toBeNull();
    expect(spellFail('mindControl', foe('griffinRider'), [m])).toMatch(/Lentävää/);
    expect(pickCaster([p, m], { x: 12, y: 10 }, 75, 0, undefined, 'mindControl', 'swordsman')!.unit.id).toBe(m.id);
    expect(pickCaster([p, m], { x: 12, y: 10 }, 25, 0, undefined, 'mindControl', 'messenger')!.unit.id).toBe(p.id);
    expect(castLines('mindControl', foe('messenger'), pickCaster([p], { x: 12, y: 10 }, 25, 0, undefined, 'mindControl', 'messenger'), undefined, [p]).map((l) => l.text).join()).toContain('40');
  });

  it('sanctumin nappi valitsee lähimmän vapaan oppilaan ja näyttää puutteen', () => {
    const { a, b, p } = school(), far = a.put(0, 'apprentice', 35.5, 16.5);
    const v = a.view(), bv = nearestSanctum(v, p)!;
    expect(bv.id).toBe(b.id);
    expect(nextPupil(v, bv)!.id).toBe(p.id);
    expect(promoteShortage(v)).toBeNull();
    promote(a, p, b);
    a.run(1);
    expect(nextPupil(a.view(), bv)!.id).toBe(far.id); // edellinen on jo matkalla
    a.until(() => p.aboard === b.id, 20 * TPS);
    expect(pupilsOf(a.view()).map((u) => u.id)).toEqual([far.id]);
    a.me.gold = 10;
    a.run(1);
    expect(promoteShortage(a.view())).not.toBeNull();
  });
});
