import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import type { SfxName } from '../src/audio/sfx';
import { WorldAudioTracker } from '../src/audio/world-tracker';
import { SEASON_TICKS } from '../src/sim/data';
import { COMMAND_RADIUS, T, TPS } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import type { Unit } from '../src/sim/world';
import { arena, FAKE, gap, river, type Arena } from './arena';

const couriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger' && u.courier !== null);
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };
const LATE = 'Viestinviejää ei ole kuulunut takaisin.';

describe('liikkuva kuningas', () => {
  it('tottelee heti missä tahansa, ja näkymä kertoo hänen nykyisen paikkansa', () => {
    const a = arena();
    const chief = a.me.king;
    a.command({ unitIds: [chief.id], points: [{ x: 50.5, y: 15.5 }] });
    expect(a.own(chief)).toMatchObject({ live: true, state: 'moving', awaiting: false });
    a.until(() => !chief.active);
    expect(gap(chief, { x: 50.5, y: 15.5 })).toBeLessThan(1);
    expect(a.view().commander).toEqual({ x: chief.x, y: chief.y });
    a.command({ unitIds: [chief.id], points: [{ x: 50.5, y: 40.5 }] });
    expect(couriers(a)).toHaveLength(0);
    expect(a.own(chief)).toMatchObject({ live: true, state: 'moving' });
  });

  it('yhteys kulkee hänen mukanaan: taakse jäänyt on haamu, matkalla oleva kuulolla', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const chief = a.me.king;
    const stays = a.put(0, 'archer', 20.5, 20.5), far = a.put(0, 'swordsman', 55.5, 15.5);
    expect([a.own(stays)!.live, a.own(far)!.live]).toEqual([true, false]);
    a.command({ unitIds: [chief.id], points: [{ x: 50.5, y: 15.5 }] });
    a.until(() => !chief.active);
    expect([a.own(stays)!.live, a.own(far)!.live]).toEqual([false, true]);
    a.command({ unitIds: [far.id], points: [{ x: 60.5, y: 15.5 }] });
    expect(far.active).not.toBeNull();
    a.put(0, 'messenger', chief.x, chief.y);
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

  it('päärakennus valaisee, ja sen luona olevat joukot tottelevat heti, vaikka hän on poissa', () => {
    const a = arena('blank');
    const chief = a.me.king;
    const guard = a.put(0, 'swordsman', 19.5, 18.5);
    guard.stance = 'dontAttack';
    a.command({ unitIds: [chief.id], points: [{ x: 60.5, y: 15.5 }] });
    a.until(() => !chief.active);
    expect(a.view().lights).toContainEqual({ x: 15.5, y: 15.5, px: 15.5, py: 15.5, r: 11 });
    const foe = a.put(1, 'swordsman', 20.5, 18.5);
    foe.stance = 'dontAttack';
    a.run(1);
    expect(a.view().enemies.map((e) => e.id)).toEqual([foe.id]);
    expect(a.texts()).toContain('Tukikohdan lähellä näkyy vihollisia.');
    a.command({ unitIds: [guard.id], points: [{ x: 12.5, y: 18.5 }] });
    expect(a.own(guard)).toMatchObject({ live: true, awaiting: false, state: 'moving' });
    expect(couriers(a)).toHaveLength(0);
    kill(guard);
    a.run(1);
    expect(a.own(guard)).toBeUndefined();
    expect(a.texts()).toContain('Miekkamies kaatui.');
  });

  it('kaukana oleva haamu muuttuu oikeaksi heti, kun se tulee rakennuksen valoon', () => {
    const a = arena('blank');
    const chief = a.me.king;
    chief.x = chief.post.x = 70.5;
    const u = a.put(0, 'swordsman', 40.5, 15.5);
    expect(a.own(u)!.live).toBe(false);
    a.raise('farm', 30, 15);
    u.x = u.post.x = 38.1;
    a.run(1);
    expect(a.own(u)!.live).toBe(false); // 7,1 ruudun päässä maatilasta
    u.x = u.post.x = 37.9;
    a.run(1);
    expect(a.own(u)).toMatchObject({ live: true, x: 37.9 });
  });

  it('scout luovuttaa piirroksen päärakennuksella, vaikka hän on poissa', () => {
    const a = arena('blank');
    const chief = a.me.king;
    const s = a.put(0, 'scout', 13.5, 13.5);
    a.command({ unitIds: [s.id], points: [{ x: 15.5, y: 50.5 }] });
    a.command({ unitIds: [chief.id], points: [{ x: 60.5, y: 15.5 }] });
    a.until(() => !s.active && !chief.active);
    expect(a.view().chart.terrain[50 * 96 + 15]).toBe(T.GRASS);
    expect(a.texts()).toContain('Tiedustelija palasi ja toi piirroksen.');
    expect(gap(a.own(s)!, a.me.base)).toBeLessThanOrEqual(6);
  });

  it('pysähtyy väärälle sillalle kuten taistelujoukot', () => {
    const a = arena('true', river, (c) => { for (const t of FAKE) c[t] = T.BRIDGE; });
    const chief = a.me.king;
    a.command({ unitIds: [chief.id], points: [{ x: 60.5, y: 15.5 }] });
    a.until(() => chief.blocked);
    expect(chief.x).toBeLessThan(40);
    expect(a.own(chief)!.state).toBe('blocked');
    expect(a.texts().at(-1)).toBe('Kuningas pysähtyi: reitti on poikki.');
  });

  it('taistelee samoilla säännöillä: lyö takaisin, hyökkää käskystä, ohittaa voimakkaalla', () => {
    const a = arena();
    const chief = a.me.king;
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
    expect(a.texts()).toContain('Kuninkaan kimppuun on hyökätty!');
  });

  it('vihollisen kuningas pysyy paikallaan, ja oman kuolema kentällä on tappio', () => {
    const a = arena();
    const foe = a.foe.king, chief = a.me.king;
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

  it('komentaja (minicommander) ratsastaa ratsuväen nopeudella ja jättää kavionjäljet sekä kavioäänen, kuningas pysyy jalan', () => {
    expect(STATS.minicommander.speed).toBeCloseTo(STATS.cavalry.speed, 6);
    expect(STATS.minicommander.speed * TPS).toBeCloseTo(3.9, 5);
    expect(STATS.commander.speed * TPS).toBeCloseTo(2.0, 5);
    const a = arena('true', undefined, undefined, { main: false });
    a.w.tick = SEASON_TICKS * 2 + 9;
    a.run(1); // Talvi
    const chief = a.me.king;
    const rider = a.put(0, 'minicommander', chief.x, chief.y + 4);
    const foot = a.put(0, 'swordsman', chief.x, chief.y + 8);
    const startX = chief.x;
    const heard: SfxName[] = [];
    const tracker = new WorldAudioTracker({
      play: (name) => { heard.push(name); },
      playWorld: (name) => { heard.push(name); },
    });
    const cam = { x: rider.x, y: rider.y, halfW: 20, halfH: 15, zoom: 32 };
    tracker.update(a.view(), cam);

    a.command({ unitIds: [chief.id], points: [{ x: startX + 20, y: chief.y }] });
    a.command({ unitIds: [rider.id], points: [{ x: startX + 20, y: rider.y }] });
    a.command({ unitIds: [foot.id], points: [{ x: startX + 20, y: foot.y }] });
    for (let i = 0; i < 2 * TPS; i++) {
      a.run(1);
      tracker.update(a.view(), { ...cam, x: rider.x, y: rider.y });
    }

    const kingDist = chief.x - startX;
    const riderDist = rider.x - startX;
    const footDist = foot.x - startX;
    expect(riderDist).toBeGreaterThan(7.4);
    expect(riderDist).toBeLessThan(8.2);
    expect(riderDist).toBeGreaterThan(footDist * 1.6);
    expect(kingDist).toBeGreaterThan(3.6);
    expect(kingDist).toBeLessThan(4.4);

    const riderMarks = a.view().snowMarks!.filter((m) => Math.abs(m.y - rider.y) < 1.5);
    expect(riderMarks.length).toBeGreaterThan(0);
    expect(riderMarks.every((m) => m.kind === 'hoof')).toBe(true);
    const kingMarks = a.view().snowMarks!.filter((m) => Math.abs(m.y - chief.y) < 1.5);
    expect(kingMarks.length).toBeGreaterThan(0);
    expect(kingMarks.every((m) => m.kind === 'foot')).toBe(true);
    expect(heard).toContain('hoofStep');
  });
});

describe('myöhässä oleva lähetti', () => {
  /** Lähettää käskyn ja tekee lähetille jotain, kun se on poissa näkyvistä. */
  function send(then: (a: Arena, c: Unit) => void): { a: Arena; c: Unit; u: Unit } {
    const a = arena();
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const u = a.put(0, 'swordsman', 60.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 30.5 }] });
    const c = couriers(a)[0];
    a.until(() => gap(c, a.me.king) > COMMAND_RADIUS + 3);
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
  }, 30_000);

  it('ajallaan palaavasta ei valiteta', () => {
    const { a } = send(() => {});
    a.run(2400);
    expect(couriers(a)).toHaveLength(0);
    expect(a.texts()).not.toContain(LATE);
  });
});
