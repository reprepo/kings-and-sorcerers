import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { T, idx, type CommandSpec, type GameView, type QueueStep, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, FAKE, gap, river, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const move = (x: number, y: number, extra: Partial<QueueStep> = {}): QueueStep => ({ kind: 'move', points: [p(x, y)], strength: 1, ...extra });
const couriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger' && u.courier !== null);
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };
const routeOf = (v: GameView, u: { id: number }) => v.routes.find((r) => r.unitIds.includes(u.id));
/** Antaa käskyn suoraan yksikölle ohi lähettien. */
const give = (a: Arena, u: Unit, spec: Partial<CommandSpec>) =>
  makeOrder(a.w, 0, { unitIds: [u.id], kind: 'move', points: [], strength: 1, ...spec }, [u], a.w.ground[0]);

describe('käskyjono lähellä', () => {
  it('vaiheet tehdään järjestyksessä, ja näkymän jono ja pysähdykset lyhenevät', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    const places = [p(24.5, 20.5), p(24.5, 14.5), p(19.5, 11.5)];
    a.command({ unitIds: [u.id], points: [places[0]], then: places.slice(1).map((q) => move(q.x, q.y)) });
    expect(a.own(u)!.queue).toEqual([{ kind: 'move', at: places[1] }, { kind: 'move', at: places[2] }]);
    const r = routeOf(a.view(), u)!;
    expect(r.stops.map((s) => s.at)).toEqual(places);
    for (const q of places) expect(r.path.some((v) => gap(v, q) < 0.01)).toBe(true);
    const near: number[] = [];
    a.until(() => {
      const next = places[near.length];
      if (next && gap(u, next) < 0.5) near.push(a.w.tick);
      const left = routeOf(a.view(), u)?.stops.length ?? 0;
      expect(left === 0 ? 0 : a.own(u)!.queue.length + 1).toBe(left);
      return u.current === null;
    });
    expect(near).toHaveLength(3);
    expect(a.own(u)).toMatchObject({ state: 'idle', queue: [] });
    a.run(1);
    expect(a.view().routes).toEqual([]);
  });

  it('append lisää perään, käsky ilman sitä korvaa kaiken ja seis tyhjentää', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [p(25.5, 20.5)], append: true }); // jouten: alkaa heti
    expect(u.active!.points[0]).toEqual(p(25.5, 20.5));
    a.command({ unitIds: [u.id], points: [p(25.5, 14.5)], append: true, then: [move(20.5, 12.5)] });
    expect(u.active!.points[0]).toEqual(p(25.5, 20.5));
    expect(a.own(u)!.queue.map((q) => q.at)).toEqual([p(25.5, 14.5), p(20.5, 12.5)]);
    a.command({ unitIds: [u.id], points: [p(19.5, 21.5)] });
    expect(a.own(u)!.queue).toEqual([]);
    expect(routeOf(a.view(), u)!.stops).toEqual([{ at: p(19.5, 21.5), kind: 'move' }]);
    a.command({ unitIds: [u.id], points: [p(25.5, 14.5)], append: true });
    a.command({ unitIds: [u.id], kind: 'stop' });
    a.run(40);
    expect(a.own(u)).toMatchObject({ queue: [], state: 'idle' });
  });

  it('hyökkäys ja fight jatkuvat, kunnes alue on tyhjä, ja jokaisella vaiheella on oma voimakkuutensa', () => {
    for (const first of [{ kind: 'attack' as const }, { kind: 'move' as const, fight: true }]) {
      const a = arena();
      const u = a.put(0, 'swordsman', 20.5, 18.5);
      u.stance = 'dontAttack';
      const foes = [a.put(1, 'worker', 24.5, 21.5), a.put(1, 'worker', 26.5, 15.5)];
      a.command({ unitIds: [u.id], ...first, points: [p(25.5, 18.5)], then: [move(19.5, 12.5, { strength: 3, fight: false })] });
      a.until(() => u.active?.points[0].y === 12.5);
      expect(foes.every((f) => f.dead)).toBe(true);
      expect(u.active!.strength).toBe(3);
      expect(a.own(u)!.fight).toBe(false);
      a.until(() => u.current === null);
      expect(gap(u, p(19.5, 12.5))).toBeLessThan(1);
    }
  });

  it('vaiheen fight alkaa vasta vaiheen alkaessa', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [p(24.5, 20.5)], then: [move(24.5, 15.5, { fight: true })] });
    expect(u.fight).toBe(false);
    expect(a.own(u)!.queue).toEqual([{ kind: 'move', at: p(24.5, 15.5), fight: true }]);
    expect(routeOf(a.view(), u)!.stops).toEqual([{ kind: 'move', at: p(24.5, 20.5) }, { kind: 'move', at: p(24.5, 15.5), fight: true }]);
    a.until(() => u.active?.points[0].y === 15.5);
    expect(u.fight).toBe(true);
  });

  it('monen pisteen liike on yksi vaihe', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [p(25.5, 20.5), p(25.5, 14.5)], then: [move(20.5, 12.5)] });
    expect(routeOf(a.view(), u)!.stops.map((s) => s.at)).toEqual([p(25.5, 14.5), p(20.5, 12.5)]);
    expect(a.own(u)!.queue).toHaveLength(1);
  });

  it('palaa kotiin vasta koko jonon jälkeen', () => {
    const a = arena();
    const u = a.put(0, 'scout', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [p(40.5, 15.5)], then: [move(40.5, 30.5)] });
    let seen = 0;
    a.until(() => { if (gap(u, p(40.5, 15.5)) < 1) seen |= 1; if (seen === 1 && gap(u, p(40.5, 30.5)) < 1) seen |= 2; expect(u.active?.home && seen !== 3).toBeFalsy(); return !u.active; });
    expect(seen).toBe(3);
    expect(gap(u, a.me.base)).toBeLessThan(6);
  });

  it('väärän kartan takia pysähtynyt komentaja pitää loput vaiheet, kunnes saa uuden käskyn', () => {
    const build = (): { a: Arena; u: Unit } => {
      const a = arena('true', river, (c) => { for (const t of FAKE) c[t] = T.BRIDGE; });
      const u = a.put(0, 'minicommander', 25.5, 15.5);
      a.command({ unitIds: [u.id], points: [p(60.5, 15.5)], then: [move(30.5, 20.5), move(30.5, 25.5)] });
      a.until(() => u.blocked);
      a.run(100);
      return { a, u };
    };
    const one = build();
    expect(one.u.blocked).toBe(true);
    expect(one.a.own(one.u)).toMatchObject({ live: true, state: 'blocked' });
    expect(one.a.own(one.u)!.queue).toHaveLength(2);
    expect(one.a.view().routes).toEqual([]);
    // Lisätty käsky saa jonon jatkumaan poikki menneen vaiheen jälkeen.
    one.a.command({ unitIds: [one.u.id], points: [p(25.5, 25.5)], append: true });
    expect(one.u.blocked).toBe(false);
    expect(one.u.active!.points[0]).toEqual(p(30.5, 20.5));
    expect(one.a.own(one.u)!.queue).toHaveLength(2);
    const two = build();
    two.a.command({ unitIds: [two.u.id], points: [p(25.5, 25.5)] });
    expect(two.a.own(two.u)!.queue).toEqual([]);
    expect(two.u.active!.points[0]).toEqual(p(25.5, 25.5));
  });

  it('väärälle sillalle törmännyt tavallinen joukko tyhjentää jonon ja palaa kotiin', () => {
    const a = arena('true', river, (c) => { for (const t of FAKE) c[t] = T.BRIDGE; });
    const u = a.put(0, 'swordsman', 25.5, 15.5);
    a.command({ unitIds: [u.id], points: [p(60.5, 15.5)], then: [move(30.5, 20.5), move(30.5, 25.5)] });
    a.until(() => u.active?.home === true, 1200);
    expect(u.blocked).toBe(false);
    expect(u.queue).toEqual([]);
    expect(u.current).toBeNull();
    expect(u.x).toBeLessThan(40);
    a.until(() => !u.active, 2400);
    expect(u.blocked).toBe(false);
    expect(u.queue).toEqual([]);
    expect(gap(u, a.me.base)).toBeLessThan(7);
    expect(a.own(u)).toMatchObject({ live: true, state: 'idle', queue: [] });
  });
});

describe('rakentaminen ja keruu jonossa', () => {
  const site = (x: number, y: number): QueueStep => ({ kind: 'build', building: 'farm', points: [p(x, y)], strength: 1 });

  it('hinta kuluu asteittain rakentamisen edetessä, varojen loppuessa jäädään odottamaan ja lopuksi palataan työhön', () => {
    const a = arena('true', undefined, undefined, { mines: [{ x: 19, y: 15 }] });
    a.me.gold = 70; a.me.wood = 200;
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(19.5, 15.5)] });
    a.run(20);
    // Jatkuva keruu ei estä jonoa: työ alkaa heti.
    a.command({ unitIds: [u.id], ...site(18, 20), append: true, then: [site(21, 20), move(24.5, 18.5)] });
    expect(a.own(u)!.job).toBe('build');
    expect(a.own(u)!.queue).toEqual([{ kind: 'build', at: p(22, 21), building: 'farm' }, { kind: 'move', at: p(24.5, 18.5) }]);
    expect(a.me.gold).toBe(70);
    a.until(() => a.w.buildings.length === 2);
    expect([a.me.gold, a.me.wood]).toEqual([70, 200]); // ei veloiteta etukäteen
    a.until(() => a.w.buildings[1].done);
    expect([a.me.gold, a.me.wood]).toEqual([10, 140]);
    // Toinen maatila alkaa ja kuluttaa loput 10 kultaa, sitten jää odottamaan.
    a.until(() => a.w.buildings.length === 3 && a.me.gold === 0 && a.texts().some((t) => t.includes('Kulta ei riitä.')));
    expect(a.w.buildings[2]!.done).toBe(false);
    // Kun kultaa tulee lisää, toinen maatila valmistuu ja työläinen jatkaa jonon loppuun sekä palaa kultakaivokselle.
    a.me.gold = 100;
    a.until(() => a.w.buildings[2]!.done);
    a.until(() => u.active?.points.at(-1)!.x === 24.5);
    a.until(() => u.carrying === 'gold');
    expect(a.own(u)).toMatchObject({ job: 'gold', queue: [] });
  });

  it('keruu viimeisenä jatkuu, ja keruu välissä on työ, johon jonon jälkeen palataan', () => {
    const a = arena('true', (t) => { for (let y = 10; y < 22; y++) t[idx(24, y)] = T.FOREST; });
    const gather: QueueStep = { kind: 'gather', points: [p(24.5, 15.5)], strength: 1 };
    const [u, v] = [a.put(0, 'worker', 18.5, 18.5), a.put(0, 'worker', 18.5, 12.5)];
    a.command({ unitIds: [u.id], ...move(20.5, 20.5), then: [gather] });
    a.command({ unitIds: [v.id], ...gather, then: [move(20.5, 10.5)] });
    expect(v.active!.points[0]).toEqual(p(20.5, 10.5));
    a.until(() => a.me.wood >= 40);
    expect([a.own(u)!.job, a.own(v)!.job]).toEqual(['wood', 'wood']);
  });

  it('sotilas ohittaa vaiheet, joita se ei osaa', () => {
    const a = arena();
    a.me.gold = 500; a.me.wood = 500;
    const [s, u] = [a.put(0, 'swordsman', 20.5, 18.5), a.put(0, 'worker', 19.5, 18.5)];
    a.command({ unitIds: [s.id, u.id], ...move(20.5, 21.5), then: [site(22, 22), move(18.5, 10.5)] });
    expect([a.own(s)!.queue.length, a.own(u)!.queue.length]).toEqual([1, 2]);
    a.until(() => !s.current && !u.current);
    expect(gap(s, p(18.5, 10.5))).toBeLessThan(2);
    expect(a.w.buildings).toHaveLength(2);
  });
});

describe('käskyjono kaukana', () => {
  const far = (): { a: Arena; u: Unit } => { const a = arena(); a.put(0, 'messenger', a.me.king.x, a.me.king.y); return { a, u: a.put(0, 'swordsman', 50.5, 40.5) }; };

  it('koko jono kulkee yhdellä lähetillä, ja pelaaja näkee sen aikomuksena heti', () => {
    const { a, u } = far();
    a.command({ unitIds: [u.id], points: [p(60.5, 40.5)], then: [move(60.5, 50.5), move(50.5, 50.5)] });
    expect(couriers(a)).toHaveLength(1);
    expect(a.own(u)).toMatchObject({ awaiting: true, queue: [{ kind: 'move', at: p(60.5, 50.5) }, { kind: 'move', at: p(50.5, 50.5) }] });
    const r = a.view().routes[0];
    expect(r).toMatchObject({ confirmed: false });
    expect(r.stops.map((s) => s.at)).toEqual([p(60.5, 40.5), p(60.5, 50.5), p(50.5, 50.5)]);
    expect(u.current).toBeNull();
    a.until(() => u.current !== null);
    expect(u.queue).toHaveLength(2);
    a.until(() => couriers(a).length === 0);
    expect(a.view().routes[0]).toMatchObject({ confirmed: true });
  });

  it('eteneminen jonossa ei näy, ennen kuin siitä kuullaan', () => {
    const [x, y] = [far(), far()];
    for (const { a, u } of [x, y]) {
      a.command({ unitIds: [u.id], points: [p(55.5, 40.5)], then: [move(55.5, 45.5), move(70.5, 60.5)] });
      a.until(() => couriers(a).length === 0);
    }
    kill(y.u);
    for (let i = 0; i < 400; i++) { x.a.run(1); y.a.run(1); expect(x.a.view()).toEqual(y.a.view()); }
    expect(x.u.queue).toHaveLength(0); // totuudessa viimeinen vaihe on jo menossa
    expect(x.a.own(x.u)!.queue).toHaveLength(2);
    x.a.command({ unitIds: [x.u.id], kind: 'none' });
    x.a.until(() => couriers(x.a).length === 0);
    expect(x.a.own(x.u)!.queue).toEqual([]);
    expect(x.a.view().routes[0]?.stops.map((s) => s.at) ?? [p(70.5, 60.5)]).toEqual([p(70.5, 60.5)]);
  });

  it('lisätty käsky menee sen perään, mitä joukolla oikeasti on, ja raportti korjaa pelaajan tiedon', () => {
    const { a, u } = far();
    a.command({ unitIds: [u.id], points: [p(53.5, 40.5)], then: [move(53.5, 60.5)] });
    a.until(() => couriers(a).length === 0);
    a.until(() => u.queue.length === 0); // ensimmäinen vaihe on jo valmis, mutta pelaaja ei tiedä sitä
    a.command({ unitIds: [u.id], points: [p(70.5, 60.5)], append: true });
    expect(a.view().pending).toHaveLength(1);
    expect(a.own(u)!.queue.map((q) => q.at)).toEqual([p(53.5, 60.5), p(70.5, 60.5)]);
    expect(a.view().routes[0].stops).toHaveLength(3);
    a.until(() => u.received.size === 2);
    expect([u.current?.dest, ...u.queue.map((q) => q.dest)].at(-1)).toEqual(p(70.5, 60.5));
    a.until(() => couriers(a).length === 0);
    expect(a.own(u)!.queue.length).toBeLessThanOrEqual(1);
    a.until(() => !u.current);
    expect(gap(u, p(70.5, 60.5))).toBeLessThan(1);
  });
});

describe('jono, kun lähetit saapuvat väärässä järjestyksessä', () => {
  const at = (u: Unit): number[] => [u.current, ...u.queue].filter((s) => s !== null).map((s) => s.dest.x);
  const setup = (): { a: Arena; u: Unit } => { const a = arena(); return { a, u: a.put(0, 'swordsman', 50.5, 40.5) }; };

  it('lisätyt tehdään antamisjärjestyksessä', () => {
    const { a, u } = setup();
    const orders = [60.5, 61.5, 62.5].map((x, i) => give(a, u, { points: [p(x, 40.5)], append: i > 0 }));
    receiveOrder(a.w, u, orders[0]); receiveOrder(a.w, u, orders[2]); receiveOrder(a.w, u, orders[1]);
    expect(at(u)).toEqual([60.5, 61.5, 62.5]);
    receiveOrder(a.w, u, orders[1]); // sama käsky toiseen kertaan ei vaikuta
    expect(at(u)).toEqual([60.5, 61.5, 62.5]);
  });

  it('korvaava poistaa vain itseään vanhemmat, eikä uudempi lisäys katoa', () => {
    const { a, u } = setup();
    const [old, older, fresh, extra] = [
      give(a, u, { points: [p(60.5, 40.5)] }), give(a, u, { points: [p(61.5, 40.5)], append: true }),
      give(a, u, { points: [p(62.5, 40.5)] }), give(a, u, { points: [p(63.5, 40.5)], append: true }),
    ];
    receiveOrder(a.w, u, old);
    receiveOrder(a.w, u, extra);
    expect(at(u)).toEqual([60.5, 63.5]);
    receiveOrder(a.w, u, fresh);
    expect(at(u)).toEqual([62.5, 63.5]);
    receiveOrder(a.w, u, older); // korvattua vanhempi lisäys tulee myöhässä
    expect(at(u)).toEqual([62.5, 63.5]);
  });

  it('jos uudempi vaihe on jo alkanut, vanhempi korvaava ei keskeytä sitä', () => {
    const { a, u } = setup();
    const fresh = give(a, u, { points: [p(62.5, 40.5)] }), extra = give(a, u, { points: [p(63.5, 40.5)], append: true });
    receiveOrder(a.w, u, extra);
    receiveOrder(a.w, u, fresh);
    expect(at(u)).toEqual([63.5]);
    const halt = give(a, u, { kind: 'stop' });
    receiveOrder(a.w, u, halt);
    expect(at(u)).toEqual([]);
  });
});

it('esikatselu kulkee jonon paikkojen kautta', () => {
  const a = arena();
  const u = a.put(0, 'swordsman', 20.5, 20.5);
  const path = a.preview([u], p(25.5, 20.5), p(25.5, 12.5), p(35.5, 12.5));
  expect(path).toEqual([p(20.5, 20.5), p(25.5, 20.5), p(25.5, 12.5), p(35.5, 12.5)]);
});
