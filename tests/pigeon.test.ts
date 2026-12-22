// Viestikyyhky (UUDET_JOUKOT.md, luku 4): koti, matka, yö, vaitonainen paluu, pudonnut kirje, hallinta ja tietovuodot.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { pack, unpack } from '../src/net/codec';
import { parseClientMessage } from '../src/net/protocol';
import { canTrain, train } from '../src/sim/buildings';
import { setTutorialClimate } from '../src/sim/climate';
import { BUILDINGS, PIGEON, SPELLS, TRAINING, UNIT_LIMITS } from '../src/sim/data';
import { forgeLetter, openLetter } from '../src/sim/deceit';
import { release } from '../src/sim/magic';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { effectiveSpeed } from '../src/sim/climate';
import { roosting, settleIn } from '../src/sim/pigeons';
import { TPS, type CommandSpec, type PlayerId, type UnitKind } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import type { Building, Unit } from '../src/sim/world';
import { isCommandable, isStatusQuery, nextCarrier } from '../src/ui/logic';
import { letterOrder } from '../src/ui/read-letter';
import { DUEL, arena, gap, type Arena } from './arena';

const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };
/** Kenttä, jossa pelaajan vieressä on fortress, pitkä päivä ja siellä kyyhkyjä. */
function loft(n = 1, opts: Parameters<typeof arena>[3] = { dayNight: false, seasons: false }, chart: 'true' | 'blank' = 'true'): { a: Arena; home: Building; birds: Unit[] } {
  const a = arena(chart, undefined, undefined, opts), home = a.raise('fortress', 20, 14);
  const birds = Array.from({ length: n }, () => { const p = a.put(0, 'pigeon', 21.5, 15.5); settleIn(p, home); return p; });
  a.run(1);
  return { a, home, birds };
}
const fly = (a: Arena, us: Unit[], spec: Partial<CommandSpec> = {}, by: PlayerId = 0): void =>
  a.command({ unitIds: us.map((u) => u.id), points: [{ x: 50.5, y: 45.5 }], pigeon: true, ...spec }, by);
const back = (a: Arena, p: Unit): number => a.until(() => roosting(p) && !p.courier);
/** Rakennuksen kyyhkypaikat omistajan näkymässä. */
const birds = (a: Arena, home: Building) => a.view().buildings.find((b) => b.id === home.id)?.pigeons;
const night = (a: Arena, on: boolean): void => setTutorialClimate(a.w, 'summer', on);

describe('koti ja koulutus', () => {
  it('koulutetaan vain fortressissa ja castlessa, enintään viisi, eikä syö ruokaa', () => {
    expect(BUILDINGS.main.makes).not.toContain('pigeon');
    expect(BUILDINGS.fortress.makes).toContain('pigeon');
    expect(BUILDINGS.castle.makes).toContain('pigeon');
    expect(TRAINING.pigeon).toMatchObject({ cost: { gold: 40, wood: 0 }, food: 0 });
    const { a, home } = loft(5);
    a.me.gold = 1000;
    expect(UNIT_LIMITS.pigeon).toBe(5);
    expect(canTrain(a.w, 0, home.id, 'pigeon', 0)).toBe('limit');
  });
  it('valmistunut jää rakennuksen sisään: sitä ei liikuteta, se ei ole tiellä eikä maalitauluna', () => {
    const { a, home } = loft(0);
    a.me.gold = 1000;
    home.rally = { kind: 'move', at: { x: 40.5, y: 40.5 } };
    expect(train(a.w, 0, home.id, 'pigeon', 0)).toBe('ok');
    a.run(TRAINING.pigeon.seconds * TPS + 2);
    const p = a.w.units.find((u) => u.kind === 'pigeon')!;
    expect(p.aboard).toBe(home.id);
    a.command({ unitIds: [p.id], points: [{ x: 30.5, y: 30.5 }] });
    a.run(5 * TPS);
    expect(p.aboard).toBe(home.id);
    expect(p.active).toBeNull();
    const archer = a.put(1, 'archer', 23.8, 15.5);
    a.run(3 * TPS);
    expect(archer.target).not.toBe(p.id);
    expect(p.hp).toBe(STATS.pigeon.hp);
    expect(a.own(p)).toMatchObject({ live: true, aboard: home.id });
    expect(isCommandable(a.own(p)!)).toBe(false);
    expect(birds(a, home)).toEqual([{ id: p.id, state: 'home' }]);
  });
  it('kodin tuhouduttua muuttaa toiseen linnoitukseen, ja ilman sellaista katoaa', () => {
    const { a, home, birds: [p] } = loft();
    const other = a.raise('castle', 20, 30);
    home.hp = 0; a.w.buildings = a.w.buildings.filter((b) => b !== home);
    a.run(1);
    expect(p.aboard).toBe(0);
    a.until(() => p.aboard === other.id, 200);
    a.w.buildings = a.w.buildings.filter((b) => b !== other);
    a.run(2);
    expect(p.dead).toBe(true);
    expect(a.own(p)).toBeUndefined();
  });
});

describe('käsky kyyhkyn mukana', () => {
  it('lähtee kodista heti ja vie käskyn perille; viestinviejä on yhä oletus', () => {
    const { a, home, birds: [p] } = loft();
    const m = a.put(0, 'messenger', 18.5, 15.5), u = a.put(0, 'swordsman', 60.5, 20.5);
    fly(a, [u]);
    expect(p.courier).not.toBeNull();
    expect(m.courier).toBeNull();
    expect(a.own(p)).toMatchObject({ busy: true });
    a.run(1);
    expect(gap(p, { x: home.x + 1.5, y: home.y + 1.5 })).toBeLessThan(0.5);
    const steps = a.until(() => u.active !== null);
    expect(steps).toBeLessThan((40 / 7) * TPS + 40);
    back(a, p);
    expect(a.own(u)!.awaiting).toBe(false);
    expect(a.view().buildings.flatMap((b) => b.pigeons ?? [])).toEqual([{ id: p.id, state: 'home' }]);
    a.command({ unitIds: [u.id], kind: 'stop' });
    expect(m.courier !== null || a.me.king.dispatches.length > 0).toBe(true);
    expect(p.courier).toBeNull();
  });
  it('yhteydessä olevat tottelevat heti, eikä kyyhky lähde turhaan', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 22.5, 20.5);
    fly(a, [u], { points: [{ x: 30.5, y: 20.5 }] });
    expect(u.active).not.toBeNull();
    expect(p.courier).toBeNull();
  });
  it('kysely ei lähde kyyhkyllä, ja ilman vapaata kyyhkyä käskyn vie viestinviejä', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5), v = a.put(0, 'swordsman', 60.5, 60.5);
    const m = a.put(0, 'messenger', 18.5, 15.5), n = a.put(0, 'messenger', 18.5, 16.5);
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'none', pigeon: true });
    expect(p.courier).toBeNull();
    expect(a.own(m)!.busy || a.own(n)!.busy).toBe(true);
    fly(a, [u]);
    expect(p.courier).not.toBeNull();
    expect(a.own(m)!.busy && a.own(n)!.busy).toBeFalsy();
    fly(a, [v]);
    expect(a.own(m)!.busy && a.own(n)!.busy).toBe(true);
    expect(a.own(v)!.awaiting).toBe(true);
    const w = a.put(0, 'swordsman', 40.5, 60.5);
    fly(a, [w]);
    expect(a.texts().at(-1)).toBe('Ei vapaita viestinviejiä. Kouluta lisää päärakennuksessa.');
    expect(a.own(w)!.awaiting).toBe(false);
  });
  it('etsii siirtyneen joukon noin 15 ruudun säteeltä', () => {
    for (const [away, found] of [[11, true], [30, false]] as const) {
      const { a, birds: [p] } = loft();
      const u = a.put(0, 'swordsman', 55.5, 40.5);
      u.y = u.py = 40.5 + away; u.post = { x: u.x, y: u.y };
      fly(a, [u], { kind: 'stop', points: [], stance: 'dontAttack' });
      back(a, p);
      expect(u.stance === 'dontAttack').toBe(found);
      expect(a.texts().at(-1)).toContain(found ? 'Perille meni: 1 miekkamies' : 'Ei löytynyt: 1 miekkamies');
    }
  });
  it('syyssumu hidastaa kyyhkyä', () => {
    const { a, birds: [p] } = loft();
    const clear = effectiveSpeed(a.w, p);
    setTutorialClimate(a.w, 'autumn', false, { weather: 'fog' });
    expect(effectiveSpeed(a.w, p) / clear).toBeCloseTo(PIGEON.fogSpeed, 5);
  });
});

describe('yö', () => {
  it('yöllä annettu käsky odottaa kotona aamua, ja uusi käsky korvaa sen', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5);
    night(a, true);
    a.run(60);
    fly(a, [u]);
    expect(a.texts().at(-1)).toContain('lähtee aamulla');
    a.run(20 * TPS);
    expect(p.aboard).not.toBe(0);
    expect(a.own(u)!.awaiting).toBe(true);
    fly(a, [u], { kind: 'stop', points: [], stance: 'whenAttacked' });
    expect(p.courier!.order.stance).toBe('whenAttacked');
    night(a, false);
    a.until(() => u.stance === 'whenAttacked', 600);
  });
  it('matkalla yön yllättämä lentää loppuun', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5);
    fly(a, [u]);
    a.run(2 * TPS);
    night(a, true);
    back(a, p);
    expect(u.active !== null || u.x < 60).toBe(true);
  });
  it('ikuisessa yössä kyyhky ei lähde', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5);
    a.w.climate.isNight = true;
    fly(a, [u]);
    expect(p.courier).toBeNull();
    expect(a.texts().at(-1)).toBe('Ei vapaita viestinviejiä. Kouluta lisää päärakennuksessa.');
    expect(nextCarrier(a.view().own, a.view().own.filter((o) => o.id === u.id), a.view().climate)).toBeNull();
    const m = a.put(0, 'messenger', 18.5, 15.5);
    a.run(1);
    a.w.climate.isNight = true; // askel laskee vuorokauden uudelleen
    fly(a, [u]);
    expect(p.courier).toBeNull();
    expect(a.own(m)!.busy).toBe(true);
  });
  it('yöllä käskyn vie viestinviejä, jos sellainen on, ja se korvaa kyyhkyn odottavan käskyn', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5);
    night(a, true);
    a.run(60);
    fly(a, [u]);
    expect(p.courier).not.toBeNull();
    const m = a.put(0, 'messenger', 18.5, 15.5);
    a.run(1);
    fly(a, [u], { points: [{ x: 50.5, y: 25.5 }] });
    expect(a.own(m)!.busy).toBe(true);
    expect(p.courier).toBeNull();
  });
});

describe('mitä omistaja saa tietää', () => {
  it('paluu kertoo joukoittain vain, menikö käsky perille: ei paikkaa, kuntoa eikä tilaa', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5), dead = a.put(0, 'archer', 62.5, 20.5);
    a.run(1);
    const before = a.own(u)!;
    u.hp = 7; u.x = u.px = 64.5; u.y = u.py = 24.5; u.post = { x: 64.5, y: 24.5 };
    kill(dead);
    fly(a, [u, dead], { kind: 'stop', points: [], stance: 'dontAttack' });
    back(a, p);
    expect(u.stance).toBe('dontAttack');
    const now = a.own(u)!;
    expect(now).toMatchObject({ x: before.x, y: before.y, hp: before.hp, seenAt: before.seenAt, live: false, missing: false, awaiting: false, stance: 'dontAttack' });
    expect(a.own(dead)).toMatchObject({ live: false, missing: false, awaiting: false }); // ei löytynyt, mutta kuolemasta ei kerrota
    const note = a.b.log.at(-1)!;
    expect(note.msg).toEqual({ k: 'pigeonBack', done: ['swordsman'], missed: ['archer'] });
    expect(note.at).toBeUndefined();
  });
  it('kyyhkyn viemä asetus näkyy omistajalle, kun kyyhky palaa', () => {
    const cases: [UnitKind, Partial<CommandSpec>, object][] = [
      ['shieldBearer', { shieldWall: true }, { shieldWall: true }], ['powderCart', { trap: true, trapAll: true }, { trap: true, trapAll: true, fakeTree: true }],
      ['sorcerer', { autocast: { spell: 'heal', on: true } }, { autocast: { heal: true } }],
    ];
    for (const [kind, spec, shown] of cases) {
      const { a, birds } = loft(), far = a.put(0, kind, 55.5, 20.5);
      far.stance = 'dontAttack';
      a.run(2);
      fly(a, [far], { kind: 'none', points: [], ...spec });
      a.until(() => a.own(far)!.awaiting === true, 20);
      back(a, birds[0]);
      a.run(2);
      expect(a.own(far), kind).toMatchObject({ live: false, ...shown });
    }
  });

  it('alas ammuttu kyyhky katoaa hiljaa: menetys selviää vasta, kun sitä ei ole kuulunut takaisin', () => {
    const { a, home, birds: [p] } = loft(5);
    const u = a.put(0, 'swordsman', 70.5, 20.5), room = (): string => canTrain(a.w, 0, home.id, 'pigeon', 0);
    a.me.gold = 1000;
    a.run(1);
    fly(a, [u]);
    a.until(() => p.x > 40);
    expect(a.own(p)).toBeUndefined();
    const before = a.texts().length;
    kill(p);
    a.run(5);
    expect(a.w.letters).toHaveLength(1);
    expect(room()).toBe('limit'); // raja ei paljasta kuolemaa
    expect(birds(a, home)).toHaveLength(5); // eivätkä paikat
    expect(birds(a, home)!.find((b) => b.id === p.id)?.state).toBe('away');
    expect(a.texts()).toHaveLength(before);
    expect(a.view().letters).toBeUndefined();
    a.until(() => a.texts().some((t) => t.includes('ei ole kuulunut takaisin')));
    expect(a.own(u)).toMatchObject({ missing: false });
    expect(room()).toBe('ok');
    expect(birds(a, home)!.map((b) => b.state)).toEqual(['home', 'home', 'home', 'home']);
  });
});

/** Pelaajan 1 alas ampuma kyyhky: kirje jää kohtaan (45, n. 20). */
function shot(opts = { seats: DUEL, dayNight: false, seasons: false }): { a: Arena; at: { x: number; y: number }; u: Unit; p: Unit } {
  const { a, birds: [p] } = loft(1, opts);
  const u = a.put(0, 'swordsman', 70.5, 20.5);
  fly(a, [u], { kind: 'attack', points: [{ x: 72.5, y: 60.5 }] });
  a.until(() => p.x > 45);
  kill(p);
  a.run(1);
  return { a, at: { x: p.x, y: p.y }, u, p };
}

describe('pudonnut kirje', () => {
  it('kirjeen näkevät vain ne, jotka näkevät paikan, ja sen lukee 20 sekunnissa ehtivä vihollinen', () => {
    const { a, at } = shot();
    expect(a.view(1).letters).toBeUndefined();
    const reader = a.put(1, 'scout', at.x + 5, at.y);
    a.raise('farm', Math.ceil(at.x) + 1, Math.floor(at.y) + 2, 1); // yhteys
    a.run(1);
    expect(a.view(1).letters).toEqual([expect.objectContaining({ x: at.x, y: at.y })]);
    expect(JSON.stringify(a.view(1).letters)).not.toContain('attack'); // sisältö aukeaa vasta luettaessa
    expect(a.view(1).readLetters).toEqual([]);
    receiveOrder(a.w, reader, makeOrder(a.w, 1, { unitIds: [reader.id], kind: 'move', points: [at] }, [reader], a.w.ground[1].slice()));
    a.until(() => a.w.letters.length === 0, 200);
    const [read] = a.view(1).readLetters!;
    expect(read.letter).toMatchObject({ kind: 'attack', at: { x: 72.5, y: 60.5 }, unitKinds: ['swordsman'], from: at });
    expect(letterOrder(read.letter)).toBe('Hyökkää');
    expect(a.texts(1).some((t) => t.includes('Luit vihollisen kyyhkyn kirjeen: hyökkää (1 miekkamies)'))).toBe(true);
    expect(a.view(0).readLetters).toEqual([]);
    expect(a.texts(0).some((t) => t.includes('kirjeen'))).toBe(false);
    expect(unpack(pack(a.view(1)))).toMatchObject({ readLetters: [{ letter: { kind: 'attack' } }] });
  });
  it('yhteyden ulkopuolella poimittu kirje luetaan vasta, kun joukko on taas yhteydessä, ja kaatuneen mukana se katoaa', () => {
    for (const dies of [false, true]) {
      const { a, at } = shot(), reader = a.put(1, 'swordsman', at.x + 1, at.y);
      a.run(5);
      expect(a.view(1).readLetters).toEqual([]);
      expect(a.view(1).letters).toBeUndefined();
      if (dies) kill(reader);
      a.run(PIGEON.letterSeconds * TPS);
      a.raise('farm', Math.ceil(at.x) + 3, Math.floor(at.y), 1);
      a.run(1);
      expect(a.view(1).readLetters?.length ?? 0).toBe(dies ? 0 : 1);
    }
  });
  it('lentävä tai oma joukko ei poimi kirjettä, ja 20 sekunnin jälkeen se on poissa', () => {
    const { a, at } = shot();
    a.put(1, 'flyingWagon', at.x, at.y);
    a.put(0, 'swordsman', at.x, at.y);
    a.run(PIGEON.letterSeconds * TPS - 5);
    expect(a.w.letters).toHaveLength(1);
    a.run(6);
    expect(a.w.letters).toHaveLength(0);
    a.put(1, 'scout', at.x, at.y);
    a.run(2);
    expect(a.view(1).readLetters).toEqual([]);
  });
  it('käskynsä vienyt tai käskytön kyyhky ei pudota mitään', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5);
    fly(a, [u], { kind: 'stop', points: [] });
    a.until(() => p.courier!.todo.length === 0);
    kill(p);
    a.run(1);
    expect(a.w.letters).toHaveLength(0);
  });
});

describe('vihollinen', () => {
  it('ilmaan ampuvat osuvat kyyhkyyn itse, lähitaistelijat eivät', () => {
    for (const [kind, dies] of [['archer', true], ['fighter', true], ['swordsman', false]] as [UnitKind, boolean][]) {
      const { a, birds: [p] } = loft(1, { seats: DUEL, dayNight: false, seasons: false });
      const u = a.put(0, 'archer', 75.5, 15.5);
      u.stance = 'dontAttack';
      for (let i = 0; i < 6; i++) a.put(1, kind, 44.5, 12.5 + i);
      fly(a, [u], { kind: 'stop', points: [] });
      a.until(() => p.dead || roosting(p) && !p.courier);
      expect(p.dead, kind).toBe(dies);
    }
  });
  it('velho hallitsee kyyhkyn halvalla ja väärentää sen käskyn, omistaja ei huomaa mitään', () => {
    const { a, birds: [p] } = loft(1, { seats: DUEL, dayNight: false, seasons: false });
    const u = a.put(0, 'swordsman', 70.5, 20.5);
    fly(a, [u], { points: [{ x: 70.5, y: 40.5 }] });
    a.until(() => p.x > 40);
    const mage = a.put(1, 'sorcerer', p.x + 4, p.y);
    mage.mana = 100;
    a.run(1);
    receiveOrder(a.w, mage, makeOrder(a.w, 1, { unitIds: [mage.id], kind: 'cast', spell: 'mindControl', targetId: p.id, points: [{ x: p.x, y: p.y }] }, [mage], a.w.ground[1].slice()));
    a.until(() => p.thrall !== null, 40);
    expect(mage.mana).toBeLessThanOrEqual(100 - SPELLS.mindControl.cheapMana + 1);
    expect(openLetter(a.w, 1, p.id)).toMatchObject({ kind: 'move', unitKinds: ['swordsman'] });
    expect(forgeLetter(a.w, 1, p.id, { kind: 'attack', at: { x: 30.5, y: 70.5 } })).toBe('ok');
    const log = a.texts(0).length;
    release(a.w, p);
    a.until(() => u.active !== null, 400);
    expect(u.active).toMatchObject({ kind: 'attack', points: [{ x: 30.5, y: 70.5 }] });
    back(a, p);
    expect(a.texts(0).slice(log).join()).not.toMatch(/väären|halli/i);
    const { route } = a.b.ghosts.get(u.id)!;
    expect(JSON.stringify(route)).not.toContain('30.5'); // omistaja uskoo antamaansa käskyyn
  });
  it('kyyhkyä ei näy liittolaisen tai vihollisen näkymässä sen ollessa kotona', () => {
    const { a, birds: [p] } = loft(1, { seats: DUEL, dayNight: false, seasons: false });
    a.put(1, 'scout', 25.5, 15.5);
    a.run(1);
    expect(a.view(1).enemies.some((e) => e.id === p.id)).toBe(false);
    expect([...a.view(1).chart.marks.keys()]).not.toContain(p.id);
  });
});

describe('käyttöliittymä ja protokolla', () => {
  it('viejän ennuste: päivällä kyyhky, sitten viestinviejä, yöllä toisin päin', () => {
    const { a, birds: [p] } = loft();
    const u = a.put(0, 'swordsman', 60.5, 20.5), v = a.put(0, 'archer', 60.5, 25.5), m = a.put(0, 'messenger', 18.5, 15.5);
    a.run(1);
    const who = (us: Unit[], pigeons = true) => { const { own, climate } = a.view(); return nextCarrier(own, own.filter((o) => us.some((x) => x.id === o.id)), climate, pigeons); };
    expect(who([u])).toBe('pigeon');
    expect(who([u], false)).toBe('messenger'); // tilannekysely ja tutoriaalin lukko
    night(a, true);
    a.run(60);
    expect(who([u])).toBe('messenger');
    kill(m);
    a.run(2);
    expect(who([u])).toBe('dawn');
    fly(a, [u, v]);
    expect(p.courier).not.toBeNull();
    expect(who([u, v])).toBe('dawn'); // korvaa odottavan
    expect(who([u])).toBeNull(); // v jäisi ilman käskyään
  });
  it('paikat: kotona, aamua odottamassa ja matkalla, kukin kyyhky omassa rakennuksessaan', () => {
    const { a, home, birds: [p, q] } = loft(2), other = a.raise('castle', 20, 30), third = a.put(0, 'pigeon', 21.5, 31.5);
    settleIn(third, other);
    const main = a.raise('main', 30, 30), u = a.put(0, 'swordsman', 60.5, 14.5);
    night(a, true);
    a.run(60);
    expect(birds(a, main)).toBeUndefined();
    expect(birds(a, home)).toEqual([{ id: p.id, state: 'home' }, { id: q.id, state: 'home' }]);
    expect(birds(a, other)).toEqual([{ id: third.id, state: 'home' }]);
    fly(a, [u]);
    const sent = [p, q].find((b) => b.courier)!, state = () => birds(a, home)!.find((b) => b.id === sent.id)!.state;
    expect(state()).toBe('dawn');
    night(a, false);
    a.until(() => sent.x > 45, 400);
    expect(state()).toBe('away');
    expect(birds(a, home)!.map((b) => b.id)).toEqual([p.id, q.id]); // järjestys säilyy
    back(a, sent);
    a.run(1);
    expect(state()).toBe('home');
  });
  it('vain pelkkä kysely on kysely: ansan, kilpimuurin ja automaattiloitsun asetus lähtee kyyhkyllä', () => {
    expect(isStatusQuery({ unitIds: [1], kind: 'none', points: [] })).toBe(true);
    for (const set of [{ trap: true }, { trapAll: false }, { shieldWall: true }, { autocast: { spell: 'heal', on: true } }] as const) {
      expect(isStatusQuery({ unitIds: [1], kind: 'none', points: [], ...set }), JSON.stringify(set)).toBe(false);
    }
  });
  it('palvelin hyväksyy vain totuusarvot', () => {
    const msg = (extra: object): unknown => parseClientMessage(JSON.stringify({ t: 'cmd', spec: { unitIds: [1], kind: 'move', points: [{ x: 5, y: 5 }], ...extra } }));
    expect(msg({ pigeon: true, land: false })).not.toBeNull();
    for (const bad of [{ pigeon: 1 }, { pigeon: 'kyllä' }, { land: 2 }, { land: {} }]) expect(msg(bad)).toBeNull();
  });
});
