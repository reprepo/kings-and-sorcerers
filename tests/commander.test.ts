import { describe, expect, it } from 'vitest';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { COMMAND_RADIUS, T } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, FAKE, gap, river, type Arena } from './arena';

const couriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger');
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };
const LATE = 'Lähettiä ei ole kuulunut takaisin.';

describe('liikkuva pääkomentaja', () => {
  it('tottelee heti missä tahansa, ja näkymä kertoo hänen nykyisen paikkansa', () => {
    const a = arena();
    const chief = a.w.commanders[0];
    a.command({ unitIds: [chief.id], points: [{ x: 50.5, y: 15.5 }] });
    expect(a.own(chief)).toMatchObject({ live: true, state: 'moving', awaiting: false });
    a.until(() => !chief.active);
    expect(gap(chief, { x: 50.5, y: 15.5 })).toBeLessThan(1);
    expect(a.view().commander).toEqual({ x: chief.x, y: chief.y });
    a.command({ unitIds: [chief.id], points: [{ x: 50.5, y: 40.5 }] });
    expect(couriers(a)).toHaveLength(0);
    expect(a.own(chief)).toMatchObject({ live: true, state: 'moving' });
  });

  it('yhteys kulkee hänen mukanaan: linnalle jäänyt on haamu, matkalla oleva kuulolla', () => {
    const a = arena();
    const chief = a.w.commanders[0];
    const stays = a.put(0, 'archer', 20.5, 20.5), far = a.put(0, 'swordsman', 55.5, 15.5);
    expect([a.own(stays)!.live, a.own(far)!.live]).toEqual([true, false]);
    a.command({ unitIds: [chief.id], points: [{ x: 50.5, y: 15.5 }] });
    a.until(() => !chief.active);
    expect([a.own(stays)!.live, a.own(far)!.live]).toEqual([false, true]);
    a.command({ unitIds: [far.id], points: [{ x: 60.5, y: 15.5 }] });
    expect(far.active).not.toBeNull();
    a.command({ unitIds: [stays.id], kind: 'stop', stance: 'dontAttack' });
    expect(couriers(a)).toHaveLength(1);
    expect(gap(couriers(a)[0], chief)).toBeLessThan(0.1); // lähtee komentajan luota
    expect(a.view().pending[0].from.x).toBeGreaterThan(49);
    // Palaa sinne, missä hän on silloin.
    a.command({ unitIds: [chief.id], points: [{ x: 50.5, y: 45.5 }] });
    const c = couriers(a)[0];
    a.until(() => couriers(a).length === 0);
    expect(gap(c, chief)).toBeLessThan(3);
    expect(c.y).toBeGreaterThan(20);
    expect(a.own(stays)).toMatchObject({ awaiting: false, stance: 'dontAttack', live: false });
  });

  it('oma linna valaisee, vaikka hän on poissa, mutta siellä olevat joukot eivät ole yhteydessä', () => {
    const a = arena('blank');
    const chief = a.w.commanders[0];
    const guard = a.put(0, 'swordsman', 19.5, 18.5);
    guard.stance = 'dontAttack';
    a.command({ unitIds: [chief.id], points: [{ x: 60.5, y: 15.5 }] });
    a.until(() => !chief.active);
    expect(a.view().lights).toContainEqual({ x: 15.5, y: 15.5, px: 15.5, py: 15.5, r: 9 });
    const foe = a.put(1, 'swordsman', 20.5, 18.5);
    foe.stance = 'dontAttack';
    a.run(1);
    expect(a.view().enemies.map((e) => e.id)).toEqual([foe.id]);
    expect(a.own(guard)!.live).toBe(false);
    expect(a.texts()).toContain('Tukikohdan lähellä näkyy vihollisia.');
    const before = a.texts();
    kill(guard);
    a.run(5);
    expect(a.own(guard)).toBeDefined();
    expect(a.texts()).toEqual(before);
  });

  it('scout luovuttaa piirroksen linnalla, vaikka hän on poissa', () => {
    const a = arena('blank');
    const chief = a.w.commanders[0];
    const s = a.put(0, 'scout', 13.5, 14.5);
    a.command({ unitIds: [s.id], points: [{ x: 15.5, y: 50.5 }] });
    a.command({ unitIds: [chief.id], points: [{ x: 60.5, y: 15.5 }] });
    a.until(() => !s.active && !chief.active);
    expect(a.view().chart.terrain[50 * 96 + 15]).toBe(T.GRASS);
    expect(a.texts()).toContain('Scout palasi ja toi piirroksen.');
    expect(a.own(s)!.live).toBe(false);
    expect(gap(a.own(s)!, a.w.bases[0])).toBeLessThanOrEqual(5);
  });

  it('pysähtyy väärälle sillalle kuten taistelujoukot', () => {
    const a = arena('true', river, (c) => { for (const t of FAKE) c[t] = T.BRIDGE; });
    const chief = a.w.commanders[0];
    a.command({ unitIds: [chief.id], points: [{ x: 60.5, y: 15.5 }] });
    a.until(() => chief.blocked);
    expect(chief.x).toBeLessThan(40);
    expect(a.own(chief)!.state).toBe('blocked');
    expect(a.texts().at(-1)).toBe('Pääkomentaja pysähtyi: reitti on poikki.');
  });

  it('taistelee samoilla säännöillä: lyö takaisin, hyökkää käskystä, ohittaa voimakkaalla', () => {
    const a = arena();
    const chief = a.w.commanders[0];
    for (const u of a.w.units) if (u.kind === 'swordsman') u.stance = 'dontAttack';
    const calm = a.put(1, 'swordsman', 19.5, 16.5);
    calm.stance = 'dontAttack';
    a.run(60);
    expect(calm.hp).toBe(120); // attack when attacked ei aloita
    a.command({ unitIds: [chief.id], points: [{ x: 30.5, y: 15.5 }], strength: 2, stance: 'fireAtWill' });
    a.until(() => !chief.active);
    expect(calm.hp).toBe(120);
    a.command({ unitIds: [chief.id], kind: 'attack', points: [{ x: 19.5, y: 16.5 }] });
    a.until(() => calm.dead);
    const angry = a.put(1, 'swordsman', chief.x + 1, chief.y);
    a.command({ unitIds: [chief.id], kind: 'none', stance: 'whenAttacked' });
    a.until(() => angry.dead);
    expect(chief.hp).toBeLessThan(500);
    expect(a.texts()).toContain('Pääkomentajan kimppuun on hyökätty!');
  });

  it('vihollisen pääkomentaja pysyy paikallaan, ja oman kuolema kentällä on tappio', () => {
    const a = arena();
    const foe = a.w.commanders[1], chief = a.w.commanders[0];
    const u = a.put(0, 'archer', 74, 80.5);
    a.run(60);
    expect(foe.hp).toBeLessThan(500);
    expect([foe.x, foe.y]).toEqual([78.5, 80.5]);
    kill(u);
    chief.x = chief.post.x = 50.5;
    a.run(1);
    kill(chief);
    a.run(1);
    expect(a.result).toBe('lost');
  });

  it('oikeassa ottelussa yhteys mitataan koko ajan hänen paikastaan', () => {
    const g = createGame('retki');
    const site = generateMap('retki').sites.find((s) => s.real)!;
    g.command({ unitIds: g.view().own.filter((o) => o.live).map((o) => o.id), kind: 'move', points: [site.near], strength: 1 });
    for (let i = 0; i < 700; i++) {
      g.step();
      const v = g.view();
      const chief = v.own.find((o) => o.kind === 'commander')!;
      expect(v.commander).toEqual({ x: chief.x, y: chief.y });
      for (const o of v.own) if (o.live) expect(gap(o, v.commander)).toBeLessThanOrEqual(COMMAND_RADIUS);
    }
    expect(gap(g.view().commander, g.view().base)).toBeGreaterThan(20);
  });
});

describe('myöhässä oleva lähetti', () => {
  /** Lähettää käskyn ja tekee lähetille jotain, kun se on poissa näkyvistä. */
  function send(then: (a: Arena, c: Unit) => void): { a: Arena; c: Unit; u: Unit } {
    const a = arena();
    const u = a.put(0, 'swordsman', 60.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 30.5 }] });
    const c = couriers(a)[0];
    a.until(() => gap(c, a.w.commanders[0]) > COMMAND_RADIUS + 3);
    then(a, c);
    return { a, c, u };
  }
  const pin = (c: Unit): void => { c.x = c.px = 35.5; c.y = c.py = 60.5; };

  it('kuolleesta ja myöhästyneestä tulee täsmälleen sama ilmoitus samalla hetkellä, vain kerran', () => {
    const dead = send((_, c) => kill(c)), slow = send(() => {});
    for (let i = 0; i < 2400; i++) {
      pin(slow.c); // elossa mutta eksyksissä
      dead.a.run(1); slow.a.run(1);
      expect(dead.a.view()).toEqual(slow.a.view());
    }
    const told = dead.a.view().log.filter((l) => l.text === LATE);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ tone: 'bad', at: { x: 60.5, y: 15.5 } });
    expect(dead.a.own(dead.u)).toMatchObject({ awaiting: true, missing: false });
    // Myöhästynyt voi silti vielä palata ja kertoa asiansa.
    slow.a.until(() => couriers(slow.a).length === 0);
    expect(slow.a.own(slow.u)!.awaiting).toBe(false);
    expect(slow.a.texts().filter((t) => t === LATE)).toHaveLength(1);
  });

  it('ajallaan palaavasta ei valiteta', () => {
    const { a } = send(() => {});
    a.run(2400);
    expect(couriers(a)).toHaveLength(0);
    expect(a.texts()).not.toContain(LATE);
  });
});
