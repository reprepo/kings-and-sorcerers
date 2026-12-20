// Griippiratsastaja (UUDET_JOUKOT.md, luku 4): laskeutuminen ja nousu, nopea paraneminen, syöksyisku, kohteet ja mitä kukin siitä näkee.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { pack, unpack } from '../src/net/codec';
import { GRIFFIN, TRAINING, isMachine } from '../src/sim/data';
import { diveReady } from '../src/sim/griffins';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { settleIn } from '../src/sim/pigeons';
import { T, TPS, idx, type CommandSpec, type UnitKind } from '../src/sim/types';
import { STATS, layerOf } from '../src/sim/units';
import type { Unit } from '../src/sim/world';
import { buildCommand, canHit, nextLand, summarize } from '../src/ui/logic';
import { cannotHitReason } from '../src/ui/sea';
import { DUEL, arena, type Arena } from './arena';

const CALM = { seats: DUEL, dayNight: false, seasons: false };
const DOWN: Pick<CommandSpec, 'kind' | 'points'> = { kind: 'none', points: [] };
/** Käsky suoraan joukolle, vaikka se on kaukana kuninkaasta. */
const tell = (a: Arena, u: Unit, spec: Partial<CommandSpec>): void => {
  const full = { unitIds: [u.id], kind: 'move', points: [], ...spec } as CommandSpec;
  receiveOrder(a.w, u, makeOrder(a.w, u.owner, full, [u], a.w.ground[u.team].slice()));
};
const down = (a: Arena, u: Unit): void => { tell(a, u, { ...DOWN, land: true }); a.until(() => u.landed, 200); };

describe('laskeutuminen', () => {
  it('B laskee maahan ja nostaa takaisin, ja vaihto kestää sekunnin', () => {
    const a = arena('true', undefined, undefined, CALM), g = a.put(0, 'griffinRider', 22.5, 18.5);
    expect(layerOf(g)).toBe('air');
    a.command({ unitIds: [g.id], ...DOWN, land: true });
    a.run(5);
    expect(g.landed).toBe(false);
    const steps = a.until(() => g.landed, 100) + 5;
    expect(steps).toBeGreaterThanOrEqual(GRIFFIN.turnSeconds * TPS);
    expect(layerOf(g)).toBe('ground');
    expect(a.own(g)).toMatchObject({ landed: true });
    const at = { x: g.x, y: g.y };
    a.run(3 * TPS);
    expect({ x: g.x, y: g.y }).toEqual(at);
    a.command({ unitIds: [g.id], ...DOWN, land: false });
    a.until(() => !g.landed, 100);
    expect(a.own(g)!.landed).toBeUndefined();
  });
  it('liikekäsky nostaa itse ilmaan, ja uudempi käsky voittaa vanhemman', () => {
    const a = arena('true', undefined, undefined, CALM), g = a.put(0, 'griffinRider', 22.5, 18.5);
    down(a, g);
    const old = makeOrder(a.w, 0, { unitIds: [g.id], ...DOWN, land: true }, [g], g.nav);
    a.command({ unitIds: [g.id], points: [{ x: 30.5, y: 18.5 }] });
    a.until(() => !g.landed, 100);
    receiveOrder(a.w, g, old); // myöhässä perille tullut vanha käsky
    a.until(() => g.x > 29, 400);
    a.run(3 * TPS);
    expect(g.landed).toBe(false);
  });
  it('ei laskeudu veteen, vuorelle, metsään eikä rakennuksen päälle, vaan etsii viereisen aukean', () => {
    for (const tile of [T.WATER, T.MOUNTAIN, T.FOREST, 'farm'] as const) {
      const a = arena('true', (t) => { if (tile !== 'farm') for (let y = 28; y < 33; y++) for (let x = 28; x < 33; x++) t[idx(x, y)] = tile; }, undefined, CALM);
      if (tile === 'farm') a.raise('farm', 30, 30);
      const g = a.put(0, 'griffinRider', 30.9, 30.9);
      down(a, g);
      const here = idx(Math.floor(g.x), Math.floor(g.y));
      expect(a.w.ground[0][here]).not.toBe(tile);
      expect(a.w.occupied[here]).toBe(0);
    }
  });
  it('maassa paranee 4 % sekunnissa, kun ei ole taistelussa, ja ilmassa hitaasti', () => {
    const a = arena('true', undefined, undefined, CALM), g = a.put(0, 'griffinRider', 22.5, 18.5), air = a.put(0, 'griffinRider', 26.5, 22.5);
    expect(isMachine('griffinRider')).toBe(false);
    down(a, g);
    a.run(11 * TPS);
    g.hp = air.hp = 50;
    a.run(5 * TPS);
    expect(g.hp - 50).toBeCloseTo(STATS.griffinRider.hp * GRIFFIN.healPerSecond * 5, 0);
    expect(air.hp - 50).toBeLessThan((g.hp - 50) / 2);
    g.attackedAt = a.w.tick;
    const hp = g.hp;
    a.run(2 * TPS);
    expect(g.hp).toBe(hp);
  });
  it('kaukaiselle käsky kulkee viestinviejän mukana, ja tila selviää vasta sen palattua', () => {
    const a = arena('true', undefined, undefined, { dayNight: false, seasons: false });
    a.put(0, 'messenger', 18.5, 15.5);
    const g = a.put(0, 'griffinRider', 45.5, 15.5);
    a.command({ unitIds: [g.id], ...DOWN, land: true });
    a.until(() => g.landed);
    expect(a.own(g)!.landed).toBeUndefined();
    a.until(() => !a.own(g)!.awaiting);
    expect(a.own(g)).toMatchObject({ live: false });
    // Lähetti kertoo tilan käskyn toimitushetkeltä, jolloin griippi oli vasta laskeutumassa; kysely kertoo uuden tilan.
    a.command({ unitIds: [g.id], kind: 'none' });
    a.until(() => a.own(g)!.landed === true);
  });
});

describe('osumat', () => {
  const fights = (kind: UnitKind, landed: boolean): boolean => {
    const a = arena('true', undefined, undefined, CALM), g = a.put(0, 'griffinRider', 45.5, 45.5);
    g.stance = 'dontAttack';
    if (landed) down(a, g);
    for (let i = 0; i < 2; i++) a.put(1, kind, 46.3, 45 + i);
    const hp = g.hp;
    a.run(6 * TPS);
    return g.hp < hp || g.dead;
  };
  it('ilmassa osuvat jousimies ja hävittäjä, maassa miekkamies mutta ei ilmatorjunta', () => {
    expect(fights('archer', false)).toBe(true);
    expect(fights('fighter', false)).toBe(true);
    expect(fights('swordsman', false)).toBe(false);
    expect(fights('swordsman', true)).toBe(true);
    expect(fights('fighter', true)).toBe(false);
  });
  it('rocket tower ampuu ilmassa olevaa mutta ei laskeutunutta', () => {
    for (const landed of [false, true]) {
      const a = arena('true', undefined, undefined, CALM), g = a.put(0, 'griffinRider', 45.5, 45.5);
      g.stance = 'dontAttack';
      if (landed) down(a, g);
      a.raise('rocketTower', 49, 45, 1);
      a.run(6 * TPS);
      expect(g.hp < STATS.griffinRider.hp).toBe(!landed);
    }
  });
  it('ensimmäinen isku ilmasta on kaksinkertainen, ja uusi syöksy tulee 10 sekunnin päästä', () => {
    const a = arena('true', undefined, undefined, CALM), foe = a.put(1, 'giant', 46.5, 45.5);
    a.put(0, 'griffinRider', 45.5, 45.5);
    foe.stance = 'dontAttack'; foe.hp = 100000;
    const blows: { tick: number; hurt: number }[] = [];
    let hp = foe.hp;
    a.run(14 * TPS, () => { if (foe.hp < hp) blows.push({ tick: a.w.tick, hurt: hp - foe.hp }); hp = foe.hp; });
    // Vahinko arvotaan välillä 20–27, joten syöksy on aina yli puolitoistakertainen heikoimpaan iskuun verrattuna.
    const plain = Math.min(...blows.map((b) => b.hurt)), dives = blows.filter((b) => b.hurt > plain * 1.5);
    expect(dives[0]).toBe(blows[0]);
    expect(dives).toHaveLength(2);
    expect(dives[1].tick - dives[0].tick).toBeGreaterThanOrEqual(GRIFFIN.diveSeconds * TPS);
    expect(dives[1].tick - dives[0].tick).toBeLessThan((GRIFFIN.diveSeconds + 2) * TPS);
  });
  it('maasta lyöty isku ei ole syöksy, eikä laskeutunut lähde kohteen perään', () => {
    const a = arena('true', undefined, undefined, CALM), g = a.put(0, 'griffinRider', 45.5, 45.5);
    down(a, g);
    expect(diveReady(a.w, g)).toBe(false);
    const at = { x: g.x, y: g.y }, foe = a.put(1, 'worker', 49.5, 45.5);
    a.run(3 * TPS);
    expect({ x: g.x, y: g.y }).toEqual(at);
    expect(foe.hp).toBe(STATS.worker.hp);
  });
  it('jahtaa itse vihollisen viestikyyhkyä mutta ei muita lentäviä', () => {
    const a = arena('true', undefined, undefined, CALM), home = a.raise('fortress', 20, 14), p = a.put(0, 'pigeon', 21, 15);
    settleIn(p, home);
    const far = a.put(0, 'archer', 75.5, 15.5);
    far.stance = 'dontAttack';
    a.put(1, 'griffinRider', 50.5, 16.5);
    a.command({ unitIds: [far.id], kind: 'stop', pigeon: true });
    a.until(() => p.dead || (!p.courier && p.aboard !== 0));
    expect(p.dead).toBe(true);

    const b = arena('true', undefined, undefined, CALM), g = b.put(1, 'griffinRider', 45.5, 45.5), wagon = b.put(0, 'airTransport', 46.5, 45.5);
    b.run(5 * TPS);
    expect(g.target).toBe(0);
    expect(wagon.hp).toBe(STATS.airTransport.hp);
  });
  it('osuu soutuveneeseen mutta ei laivaan', () => {
    const a = arena('true', (t) => { for (let y = 30; y < 60; y++) for (let x = 30; x < 60; x++) t[idx(x, y)] = T.WATER; }, undefined, { ...CALM, mapKind: 'archipelago' });
    const g = a.put(0, 'griffinRider', 40.5, 45.5), ship = a.put(1, 'transportShip', 41.5, 45.5), boat = a.put(1, 'messenger', 44.5, 45.5);
    a.run(1);
    expect(boat.rowing).toBe(true);
    a.until(() => boat.dead, 600);
    expect(ship.hp).toBe(STATS.transportShip.hp);
    expect(g.dead).toBe(false);
  });
  it('tainnutettu putoaa maahan ja nousee itse tainnutuksen jälkeen; veden yllä se pysyy ilmassa', () => {
    const a = arena('true', (t) => { for (let y = 60; y < 70; y++) for (let x = 60; x < 70; x++) t[idx(x, y)] = T.WATER; }, undefined, CALM);
    const g = a.put(0, 'griffinRider', 45.5, 45.5), wet = a.put(0, 'griffinRider', 65.5, 65.5);
    g.stunUntil = wet.stunUntil = a.w.tick + 2 * TPS;
    a.run(2);
    expect(g.landed).toBe(true);
    expect(wet.landed).toBe(false);
    a.run(2 * TPS - 4);
    expect(g.landed).toBe(true);
    a.until(() => !g.landed, (GRIFFIN.turnSeconds + 1) * TPS);
    expect(g.wantLand).toBe(false);
  });
});

describe('mitä muut näkevät', () => {
  it('vihollinen ja liittolainen näkevät laskeutuneen, myös verkon yli', () => {
    const a = arena('true', undefined, undefined, { ...CALM, seats: [...DUEL, { team: 0, base: { x: 15.5, y: 50.5 } }] });
    const g = a.put(0, 'griffinRider', 22.5, 18.5);
    a.put(2, 'scout', 24.5, 20.5);
    a.raise('farm', 25, 18, 1); // vihollisen valo
    a.run(1);
    const foeSees = () => a.view(1).enemies.find((e) => e.id === g.id), allySees = () => a.view(2).allyUnits.find((e) => e.id === g.id);
    expect(foeSees()?.landed).toBeUndefined();
    g.stance = 'dontAttack';
    tell(a, g, { ...DOWN, land: true, stance: 'dontAttack' });
    a.until(() => g.landed, 200);
    expect(foeSees()).toMatchObject({ landed: true });
    expect(allySees()).toMatchObject({ landed: true });
    expect(unpack(pack(a.view(1)))).toMatchObject({ enemies: expect.arrayContaining([expect.objectContaining({ id: g.id, landed: true })]) });
  });
});

describe('käyttöliittymä', () => {
  it('nappi koskee vain griippejä ja kertoo tilan', () => {
    const a = arena('true', undefined, undefined, CALM);
    const g = a.put(0, 'griffinRider', 22.5, 18.5), s = a.put(0, 'swordsman', 24.5, 18.5), up = a.put(0, 'griffinRider', 26.5, 20.5);
    const own = () => a.view().own.filter((u) => [g.id, s.id, up.id].includes(u.id));
    expect(buildCommand(own(), { type: 'land', on: true })).toEqual({ unitIds: [g.id, up.id], kind: 'none', points: [], land: true });
    expect(buildCommand(own().filter((u) => u.id === s.id), { type: 'land', on: true })).toBeNull();
    down(a, g);
    expect(summarize(own()).land).toMatchObject({ count: 1, of: 2, tally: 'some' });
    expect(nextLand(own(), new Map())).toBe(true);
    expect(nextLand(own().filter((u) => u.id === g.id), new Map())).toBe(false);
  });
  it('sekavalinnan yhteinen käsky kaivaa M.O.L.E:n ja laskee griipin', () => {
    const a = arena('true', undefined, undefined, CALM), g = a.put(0, 'griffinRider', 22.5, 18.5), m = a.put(0, 'mole', 24.5, 20.5);
    a.command({ unitIds: [m.id, g.id], ...DOWN, burrow: true, land: true });
    a.until(() => g.landed && m.burrowed, 200);
    expect(m.landed || g.burrowed).toBe(false);
  });
  it('osoittimen selitys erottaa lentävän ja laskeutuneen griipin', () => {
    expect(canHit('swordsman', 'griffinRider')).toBe(false);
    expect(canHit('swordsman', 'griffinRider', false, true)).toBe(true);
    expect(canHit('fighter', 'griffinRider', false, true)).toBe(false);
    expect(canHit('griffinRider', 'pigeon')).toBe(true);
    expect(canHit('griffinRider', 'fighter')).toBe(false);
    expect(cannotHitReason(['swordsman'], { unit: 'griffinRider' })).not.toBeNull();
    expect(cannotHitReason(['swordsman'], { unit: 'griffinRider', landed: true })).toBeNull();
  });
  it('on vain Noblen joukko', () => expect(TRAINING.griffinRider.faction).toBe('noble'));
});
