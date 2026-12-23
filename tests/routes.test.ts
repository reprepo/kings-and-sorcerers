import { describe, expect, it } from 'vitest';
import { createGame, createMatch } from '../src/sim/game';
import { lineClear } from '../src/sim/path';
import { T, type GameView, type MatchHandle, type PlayerId, type RouteView, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, FAKE, gap, river, type Arena } from './arena';

const lie = (c: Uint8Array): void => { for (const t of FAKE) c[t] = T.BRIDGE; };
const beyond: Vec = { x: 60.5, y: 15.5 };
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };
const messengers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger' && u.courier !== null);
const routeOf = (v: GameView, u: { id: number }): RouteView | undefined => v.routes.find((r) => r.unitIds.includes(u.id));
const squad = (a: Arena, n: number, x = 20.5, y = 13.5): Unit[] => Array.from({ length: n }, (_, i) => a.put(0, i % 3 === 2 ? 'archer' : 'swordsman', x + (i % 4), y + Math.floor(i / 4)));
const ids = (us: Unit[]): number[] => us.map((u) => u.id);
/** Missä reitti ylittää joen (x = 42). */
function crossing(path: Vec[]): number {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (a.x < 42 && b.x >= 42) return a.y + ((b.y - a.y) * (42 - a.x)) / (b.x - a.x);
  }
  return NaN;
}

describe('reitin esikatselu', () => {
  it('kulkee pelaajan kartan väärän sillan yli muutamalla taitekohdalla', () => {
    const a = arena('true', river, lie);
    const us = squad(a, 16);
    const path = a.preview(us, beyond);
    expect(crossing(path)).toBeGreaterThan(15);
    expect(crossing(path)).toBeLessThan(17);
    expect(path.length).toBeLessThan(8);
    expect(path.at(-1)).toEqual(beyond);
    for (let i = 1; i < path.length; i++) expect(lineClear(a.b.chart.terrain, path[i - 1], path[i])).toBe(true);
    const honest = arena('true', river);
    expect(crossing(honest.preview(squad(honest, 16), beyond))).toBeGreaterThan(40);
  });

  it('on sama kuin sen jälkeen annetun käskyn reitti, lähelle ja kauas', () => {
    for (const x of [20.5, 23.5, 32.5]) for (const n of [1, 16]) for (const kind of ['move', 'attack'] as const) {
      const a = arena('true', river, lie);
      a.put(0, 'messenger', a.me.king.x, a.me.king.y);
      a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y);
      const us = squad(a, n, x, x === 32.5 ? 30.5 : 13.5);
      a.command({ unitIds: ids(us), points: [{ x: 15.5, y: 60.5 }] }); // vanha käsky ei saa vaikuttaa uuteen
      if (x !== 32.5) a.run(20);
      const points = [{ x: 30.5, y: 25.5 }, beyond];
      const path = a.preview(us, ...points);
      a.command({ unitIds: ids(us), kind, points });
      const routes = a.view().routes.filter((r) => r.unitIds.includes(us[0].id));
      expect(routes).toHaveLength(1);
      expect(routes[0]).toMatchObject({ kind, confirmed: x !== 32.5, unitIds: ids(us) });
      expect(routes[0].path).toEqual(path);
    }
  });

  it('päättyy lähimpään saavutettavaan paikkaan, ja on tyhjä, kun reittiä ei ole', () => {
    const a = arena('true', river);
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    const end = a.preview([u], { x: 41.2, y: 15.1 }).at(-1)!;
    expect(end).toEqual({ x: 39.5, y: 15.5 });
    expect(a.preview([u], { x: 20.6, y: 15.4 })).toEqual([]);
    expect(a.preview([], beyond)).toEqual([]);
    expect(a.preview([u])).toEqual([]);
    expect(a.preview([{ id: 999 }], beyond)).toEqual([]);
  });

  it('ei sisällä scoutin paluumatkaa', () => {
    const a = arena();
    const s = a.put(0, 'scout', 13.5, 14.5);
    expect(a.preview([s], beyond).at(-1)).toEqual(beyond);
    a.command({ unitIds: [s.id], points: [beyond] });
    expect(routeOf(a.view(), s)!.path.at(-1)).toEqual(beyond);
  });

  it('ottaa huomioon sen, mikä on juuri nyt valossa, mutta ei kirjoita sitä karttaan', () => {
    // Tyhjä kartta, jonka päälle kuningas näkee vuoren päärakennuksen ja kohteen välissä.
    const wall = (t: Uint8Array): void => { for (let y = 2; y < 40; y++) t[y * 96 + 33] = T.MOUNTAIN; };
    const a = arena('blank', wall);
    const chief = a.me.king;
    const goal = { x: 40.5, y: 20.5 };
    const u = a.put(0, 'swordsman', 25.5, 20.5);
    const straight = a.preview([chief], goal);
    expect(straight).toHaveLength(2); // päärakennukselta vuorta ei näe
    a.command({ unitIds: [chief.id], points: [{ x: 28.5, y: 20.5 }] });
    a.until(() => !chief.active);
    const seen = a.preview([u], goal);
    expect(seen.length).toBeGreaterThan(2);
    const lit = (x: number, y: number): boolean => a.view().lights.some((l) => gap(l, { x: x + 0.5, y: y + 0.5 }) <= l.r);
    for (let i = 1; i < seen.length; i++) for (let k = 0; k <= 100; k++) {
      const x = Math.floor(seen[i - 1].x + ((seen[i].x - seen[i - 1].x) * k) / 100), y = Math.floor(seen[i - 1].y + ((seen[i].y - seen[i - 1].y) * k) / 100);
      if (lit(x, y)) expect(a.w.ground[0][y * 96 + x]).not.toBe(T.MOUNTAIN);
    }
    expect(a.view().chart.terrain[20 * 96 + 33]).toBe(T.UNKNOWN);
    expect(a.view().liveTerrain[20 * 96 + 33]).toBe(T.MOUNTAIN);
    a.command({ unitIds: [u.id], points: [goal] });
    expect(routeOf(a.view(), u)!.path).toEqual(seen);
    expect(a.view().chart.terrain[20 * 96 + 33]).toBe(T.UNKNOWN);

    // Pimeäksi jäänyt, aiemmin nähty vuori ei enää vaikuta.
    a.command({ unitIds: [chief.id, u.id], points: [{ x: 17.5, y: 18.5 }] });
    a.until(() => !chief.active && !u.active);
    expect(a.view().liveTerrain[20 * 96 + 33]).toBe(T.MOUNTAIN);
    expect(a.preview([chief], goal)).toHaveLength(2);
  });

  it('valossa olevaa väärää siltaa ei tarjota: reitti ja käsky kiertävät sen', () => {
    const a = arena('true', river, lie);
    const chief = a.me.king;
    a.command({ unitIds: [chief.id], points: [beyond] });
    a.until(() => chief.blocked);
    const path = a.preview([chief], beyond);
    expect(crossing(path)).toBeGreaterThan(39);
    expect(a.view().chart.terrain[FAKE[0]]).toBe(T.BRIDGE); // kartta on yhä väärässä
    a.command({ unitIds: [chief.id], points: [beyond] });
    expect(routeOf(a.view(), chief)!.path).toEqual(path);
    a.until(() => !chief.active);
    expect(chief.blocked).toBe(false);
    expect(gap(chief, beyond)).toBeLessThan(1);
  });

  it('ei muuta ottelua', () => {
    const [g, h] = [createGame('esikatselu'), createGame('esikatselu')];
    const units = g.view().own.filter((o) => o.live).map((o) => o.id);
    for (let i = 0; i < 1500; i++) {
      for (let k = 0; k < 3; k++) g.planRoute(units.slice(0, 1 + (i % 20)), [{ x: 5 + (i * 7) % 90, y: 5 + (i * 13 + k) % 90 }]);
      if (i === 100) for (const x of [g, h]) x.command({ unitIds: units, kind: 'attack', points: [{ x: 48, y: 48 }] });
      g.step(); h.step();
      if (i % 25 === 0) expect(g.view()).toEqual(h.view());
    }
  });
});

describe('voimassa olevat reitit', () => {
  it('yhteydessä: yksi viiva ryhmälle, lyhenee matkalla ja katoaa perillä tai seis-käskystä', () => {
    const a = arena('true', river);
    const us = [...squad(a, 12), a.me.king];
    a.command({ unitIds: ids(us), points: [beyond] });
    expect(a.view().routes).toHaveLength(1);
    expect(a.view().routes[0].unitIds).toHaveLength(13);
    let length = Infinity;
    const limit = a.until(() => {
      const r = a.view().routes;
      expect(r.length).toBeLessThanOrEqual(2);
      if (a.w.tick % 40 === 0 && r.length > 0) {
        const now = r[0].path.slice(1).reduce((s, p, i) => s + gap(p, r[0].path[i]), 0);
        expect(now).toBeLessThan(length + 6); // edustaja voi vaihtua
        length = now;
        expect(r[0].path.at(-1)).toEqual(beyond);
        expect(r[0].confirmed).toBe(true);
      }
      return us.every((u) => !u.active);
    });
    expect(limit).toBeGreaterThan(100);
    a.run(1);
    expect(a.view().routes).toEqual([]);

    a.command({ unitIds: ids(us), points: [{ x: 60.5, y: 40.5 }] });
    a.run(5);
    expect(a.view().routes).toHaveLength(1);
    a.command({ unitIds: ids(us), kind: 'stop' });
    expect(a.view().routes).toEqual([]);
  });

  it('yhteydessä: kuninkaan reitti yltää väärälle sillalle ja katoaa, kun hän pysähtyy', () => {
    const a = arena('true', river, lie);
    const chief = a.me.king;
    a.command({ unitIds: [chief.id], points: [beyond] });
    expect(crossing(routeOf(a.view(), chief)!.path)).toBeLessThan(17);
    a.until(() => chief.blocked);
    expect(a.view().routes).toEqual([]);
  });

  it('yhteydessä: kiertävän scoutin reitti päivittyy, ja paluumatka näkyy vasta käännyttyä', () => {
    const a = arena('true', river, lie);
    const chief = a.me.king;
    chief.x = chief.post.x = 28.5; // väärä silta jää hänen valonsa ulkopuolelle
    a.run(1);
    const s = a.put(0, 'scout', 25.5, 15.5);
    a.command({ unitIds: [s.id], points: [beyond] });
    expect(crossing(routeOf(a.view(), s)!.path)).toBeLessThan(17);
    a.until(() => crossing(routeOf(a.view(), s)!.path) > 39, 200);
    expect(s.x).toBeLessThan(35); // kääntyy heti nähtyään veden, ei vasta rannassa
    expect(a.own(s)!.live).toBe(true);
    a.command({ unitIds: [s.id], points: [{ x: 36.5, y: 10.5 }] });
    expect(routeOf(a.view(), s)!.path.at(-1)).toEqual({ x: 36.5, y: 10.5 });
    a.until(() => s.active!.home);
    a.run(1);
    expect(gap(routeOf(a.view(), s)!.path.at(-1)!, a.me.base)).toBeLessThan(5);
  });

  it('kaukana: vahvistamaton, kunnes viestinviejä palaa, ja uusi käsky peittää vanhan', () => {
    const a = arena('true', river);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const us = squad(a, 4, 50.5, 60.5);
    a.command({ unitIds: ids(us), points: [{ x: 60.5, y: 70.5 }] });
    const first = a.view().routes[0];
    expect(first).toMatchObject({ confirmed: false, unitIds: ids(us) });
    a.until(() => us.every((u) => u.orderSeq === 1));
    a.run(20);
    expect(a.view().routes).toEqual([first]);
    expect(a.view().routes[0]).toBe(first); // sama olio: mitään ei laskettu uudestaan
    a.until(() => messengers(a).length === 0);
    expect(a.view().routes).toHaveLength(1);
    expect(a.view().routes[0]).toMatchObject({ confirmed: true, unitIds: ids(us) });

    a.command({ unitIds: ids(us).slice(0, 2), points: [{ x: 80.5, y: 60.5 }] });
    const v = a.view();
    expect(v.routes).toHaveLength(2);
    expect(routeOf(v, us[0])).toMatchObject({ confirmed: false });
    expect(routeOf(v, us[0])!.path.at(-1)).toEqual({ x: 80.5, y: 60.5 });
    expect(routeOf(v, us[3])).toMatchObject({ confirmed: true });

    // Vahvistettu reitti poistuu vasta, kun kuullaan, että joukko on perillä.
    a.until(() => us.every((u) => !u.active) && messengers(a).length === 0);
    expect(a.view().routes).toHaveLength(2);
    a.command({ unitIds: ids(us), kind: 'none' });
    a.until(() => messengers(a).length === 0);
    expect(a.view().routes).toEqual([]);
  });

  it('kaukana pysähtynyt, kuollut tai perille päässyt joukko ei muuta reittiä', () => {
    const bridged = (t: Uint8Array): void => { river(t); lie(t); };
    const make = (): { a: Arena; us: Unit[] } => {
      const a = arena('true', bridged);
      const us = squad(a, 6);
      a.command({ unitIds: ids(us), points: [beyond] });
      a.until(() => us.every((u) => !a.own(u)!.live));
      return { a, us };
    };
    const halted = make(), dead = make();
    const was = halted.a.view().routes;
    expect(was).toHaveLength(1);
    expect(was[0]).toMatchObject({ confirmed: true, unitIds: ids(halted.us) });
    expect(crossing(was[0].path)).toBeLessThan(17);
    for (const u of dead.us) kill(u);
    for (let i = 0; i < 400; i++) {
      halted.a.run(1); dead.a.run(1);
      expect(dead.a.view()).toEqual(halted.a.view());
    }
    expect(halted.us.every((u) => !u.active && gap(u, beyond) < 4)).toBe(true);
    expect(halted.a.view().routes).toEqual(was);
    halted.a.put(0, 'messenger', halted.a.me.king.x, halted.a.me.king.y);
    halted.a.command({ unitIds: ids(halted.us), kind: 'none' });
    halted.a.until(() => messengers(halted.a).length === 0);
    expect(halted.a.view().routes).toEqual([]);
  });

  it('kaukana kiertävän scoutin reitti ei muutu, ja jälkijoukko saa oman viivansa', () => {
    const a = arena('true', river, lie);
    const s = a.put(0, 'scout', 13.5, 14.5);
    a.command({ unitIds: [s.id], points: [beyond] });
    a.until(() => !a.own(s)!.live);
    const was = a.view().routes;
    a.until(() => s.x > 55);
    expect(a.view().routes).toEqual(was);
    a.until(() => !s.active);
    a.run(1);
    expect(a.view().routes).toEqual([]);

    const near = squad(a, 3), tail = a.put(0, 'swordsman', 60.5, 60.5), tail2 = a.put(0, 'swordsman', 61.5, 80.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.command({ unitIds: [...ids(near), tail.id, tail2.id], points: [{ x: 30.5, y: 40.5 }] });
    expect(a.view().routes.map((r) => [r.confirmed, r.unitIds])).toEqual([[true, ids(near)], [false, [tail.id]], [false, [tail2.id]]]);
  });

  it('pitkän jonon loppu piirretään suorina: satojen vaiheiden reittiä ei haeta kartalta joka vaiheen jälkeen', () => {
    const a = arena('true', river), u = a.put(0, 'swordsman', 20.5, 13.5), sides = [{ x: 60.5, y: 15.5 }, { x: 24.5, y: 15.5 }];
    const queue = (n: number): Vec[] => {
      a.command({ unitIds: [u.id], points: [sides[0]], then: Array.from({ length: n - 1 }, (_, i) => ({ kind: 'move' as const, points: [sides[(i + 1) % 2]] })) });
      a.run(2);
      return routeOf(a.view(0), u)!.path;
    };
    const short = queue(40), long = queue(200);
    const straight = (path: Vec[]): number => path.slice(1).filter((p, i) => Math.abs(p.x - path[i].x) > 30 && Math.abs(p.y - path[i].y) < 1).length;
    expect(straight(short)).toBe(0); // joka väli kiertää sillan kautta
    expect(straight(long)).toBeGreaterThan(130);
    expect(long.at(-1)!.x).toBeCloseTo(sides[1].x, 0);
  });

  it('lyhyt suora matka näkyy liikkeen loppuun asti', () => {
    const a = arena('true', river);
    const [u] = squad(a, 1);
    const home = { x: u.x, y: u.y };
    for (const d of [2, -2, 4, -4, 6, -6]) { // edestakaisin, jotta yhteys kuninkaaseen säilyy
      const to = { x: home.x, y: d > 0 ? home.y + d : home.y };
      a.command({ unitIds: [u.id], points: [to] });
      for (let i = 0; i < 12; i++) {
        a.run(1);
        expect(routeOf(a.view(), u)?.path.length, `${d} ruutua, askel ${i}`).toBe(2);
      }
      a.run(200);
      expect(a.view().own.find((o) => o.id === u.id)?.live).toBe(true);
      expect(routeOf(a.view(), u)).toBeUndefined();
    }
  });
});

describe('tekoälyn reitit', () => {
  /** Kuninkaalle kävelykäsky kotoa poispäin, jotta sillä on reitti. */
  const walk = (m: MatchHandle, id: PlayerId): void => {
    const v = m.seat(id).view(), king = v.own.find((u) => u.kind === 'commander')!;
    m.seat(id).command({ unitIds: [king.id], kind: 'move', points: [{ x: king.x + (king.x < 48 ? 12 : -12), y: king.y }] });
  };
  const steps = (m: MatchHandle, n: number): void => { for (let i = 0; i < n; i++) m.step(); };

  it('lasketaan vain, kun joku ihminen voi nähdä ne: muuten tekoälyn näkymässä ei ole reittejä', () => {
    const m = createMatch({ seed: 'botit', mapSize: 96, players: [
      { faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat', bot: true },
    ] });
    walk(m, 0 as PlayerId); walk(m, 1 as PlayerId);
    steps(m, 5);
    expect(m.seat(0 as PlayerId).view().routes.length).toBeGreaterThan(0);
    expect(m.seat(1 as PlayerId).view().routes).toEqual([]);
  });

  it('ihmisen luovutettua hänen tekoälyliittolaisensa reitit näkyvät hänelle', () => {
    const m = createMatch({ seed: 'perijä', mapSize: 96, players: [
      { faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat', bot: true },
      { faction: 'noble', team: 0, control: 'seat', bot: true }, { faction: 'brute', team: 1, control: 'seat', bot: true },
    ] });
    steps(m, 2);
    m.resign(0 as PlayerId);
    steps(m, 2);
    walk(m, 2 as PlayerId);
    steps(m, 5);
    expect(m.seat(0 as PlayerId).view().routes.length).toBeGreaterThan(0); // perijän käsitys
    expect(m.seat(1 as PlayerId).view().routes).toEqual([]);
  });

  it('FFA:sta pudonnut ihminen voi seurata tekoälyä, joten silloin kaikkien reitit lasketaan', () => {
    const m = createMatch({ seed: 'seuraa', mapSize: 96, ffa: true, players: [
      { faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat', bot: true },
      { faction: 'brute', team: 2, control: 'seat', bot: true },
    ] });
    walk(m, 1 as PlayerId);
    steps(m, 5);
    expect(m.seat(1 as PlayerId).view().routes).toEqual([]);
    m.resign(0 as PlayerId);
    steps(m, 3);
    walk(m, 1 as PlayerId);
    steps(m, 5);
    expect(m.spectatorView!(0 as PlayerId, 'follow', 1 as PlayerId).routes.length).toBeGreaterThan(0);
  });
});
