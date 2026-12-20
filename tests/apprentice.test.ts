// Velhon oppilas (UUDET_JOUKOT.md, luku 5): hallitsee vain tiedon kantajia, väärentää ja ylenee velhoksi magical sanctumissa.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { parseClientMessage } from '../src/net/protocol';
import { syncHoldings } from '../src/sim/belief';
import { train } from '../src/sim/buildings';
import { APPRENTICE_CONTROL, FORGE, MANA, PROMOTION, SPELLS, TRAINING } from '../src/sim/data';
import { forgeLetter, openLetter } from '../src/sim/deceit';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { rectDist } from '../src/sim/places';
import { capture } from '../src/sim/snapshot';
import { TPS, type OwnView, type UnitKind } from '../src/sim/types';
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

  it('neljättä oppilasta ei voi kouluttaa', () => {
    const a = duel(), b = a.raise('barracks', 20, 20, 0);
    for (const x of [8, 12]) a.raise('farm', x, 8, 0);
    a.me.gold = 5000; a.me.wood = 5000;
    const order = () => { const r = train(a.w, 0, b.id, 'apprentice', a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
    a.put(0, 'apprentice', 18.5, 18.5);
    expect([order(), order()]).toEqual(['ok', 'ok']);
    expect(order()).not.toBe('ok');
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

  it('ylennetty velho loitsii kuin muutkin, ja oppilaan paikka vapautuu', () => {
    const { a, b, p } = school();
    promote(a, p, b);
    a.until(() => p.kind === 'sorcerer', 40 * TPS);
    a.run(1);
    const hurt = a.put(0, 'swordsman', p.x + 1, p.y);
    hurt.hp = 10; p.mana = 100;
    a.command({ unitIds: [p.id], kind: 'cast', spell: 'heal', targetId: hurt.id });
    a.until(() => hurt.hp > 60, 5 * TPS);
    const bar = a.raise('barracks', 26, 26, 0);
    a.raise('farm', 12, 8, 0);
    a.me.gold = a.me.wood = 5000;
    for (let i = 0; i < 3; i++) { expect(train(a.w, 0, bar.id, 'apprentice', a.b.resources.foodUsed)).toBe('ok'); syncHoldings(a.w, a.b); }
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
