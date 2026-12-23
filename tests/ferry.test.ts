// Autolautta: pelaajan käsky toisen saaren kohteeseen tuo vapaan kuljetuksen hakemaan maajoukot ja vie ne perille.
import { describe, expect, it } from 'vitest';
import { formatLogMsg, setLang } from '../src/i18n';
import { setTutorialClimate } from '../src/sim/climate';
import { isMain } from '../src/sim/data';
import { centreOf } from '../src/sim/places';
import { FERRY_WAIT, SHUTTLE_WAIT, dutyOf, planFerry, shuttleOf } from '../src/sim/ferry';
import { T, TPS, idx, type CommandSpec, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import type { Unit } from '../src/sim/world';
import { holdLine } from '../src/ui/panel-text';
import { buildSpecs, carriersLast, clickMates } from '../src/ui/queue';
import { arena, gap, type Arena } from './arena';

// Saari A (oma) x 4..30, saari B x 46..80 (salmi 31..45), vihollisen saari C oikeassa alakulmassa.
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const a = x >= 4 && x <= 30 && y >= 4 && y <= 40, b = x >= 46 && x <= 80 && y >= 4 && y <= 40, c = x >= 60 && x <= 92 && y >= 60 && y <= 92;
    t[idx(x, y)] = a || b || c ? T.GRASS : T.WATER;
  }
};
const TARGET: Vec = { x: 62.5, y: 20.5 };

function setup(): Arena {
  const a = arena('true', isles, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
  const k = a.me.king; k.x = 26.5; k.y = 16.5; k.post = { x: k.x, y: k.y };
  a.run(2);
  return a;
}
const squad = (a: Arena, n: number, kind: 'swordsman' | 'worker' = 'swordsman'): Unit[] =>
  Array.from({ length: n }, (_, i) => a.put(0, kind, 22.5 + (i % 4), 18.5 + Math.floor(i / 4)));
// Metsä saarella B kohteen kohdalla: keruukäsky sinne.
const woods = (t: Uint8Array): void => {
  isles(t);
  for (let y = 18; y <= 23; y++) for (let x = 60; x <= 64; x++) t[idx(x, y)] = T.FOREST;
};
function forest(): Arena {
  const a = arena('true', woods, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
  const k = a.me.king; k.x = 26.5; k.y = 16.5; k.post = { x: k.x, y: k.y };
  a.run(2);
  return a;
}
const said = (a: Arena, k: string): boolean => a.b.log.some((l) => l.msg?.k === k);
const ashore = (us: Unit[]): boolean => us.every((u) => !u.dead && u.aboard === 0 && u.x > 45);
const noCarrier = (a: Arena): boolean => a.b.log.some((l) => l.msg?.k === 'noFreeCarrier');

describe('autolautta', () => {
  it('liikekäsky toiselle saarelle: lähellä oleva laiva hakee joukot rannasta ja vie ne perille, ja laiva jää rantaan', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 3);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(false);
    expect(ship.current?.kind).toBe('move');
    expect(ship.queue.map((s) => s.kind)).toEqual(['unload']);
    for (const u of us) expect(u.current).toMatchObject({ kind: 'board', targetId: ship.id });
    a.run(1);
    // Kartalla näkyy laivan reitti noutorantaan ja kohderantaan sekä joukkojen reitti nousupaikan kautta.
    const routes = a.view().routes, mine = routes.find((r) => r.unitIds.includes(ship.id))!, theirs = routes.find((r) => r.unitIds.includes(us[0].id))!;
    expect(mine.stops.map((x) => x.kind)).toEqual(['move', 'unload']);
    expect(mine.stops[1].at.x).toBeGreaterThan(40);
    expect(theirs.stops.map((x) => x.kind)).toEqual(['board', 'move']);
    expect(theirs.stops[0].at.x).toBeLessThan(31);
    a.until(() => us.every((u) => u.aboard === ship.id), 60 * TPS);
    a.until(() => ashore(us), 120 * TPS);
    a.until(() => us.every((u) => gap(u, TARGET) < 4), 60 * TPS);
    expect(ship.cargo).toEqual([]);
    expect(ship.x).toBeGreaterThan(38); // jäi kohderantaan
    a.run(10 * TPS);
    expect(ship.x).toBeGreaterThan(38);
  }, 120_000);

  it('valittu laiva kuljettaa samassa käskyssä valitut joukot, vaikka toinen vapaa laiva olisi lähempänä', () => {
    const a = setup();
    const near = a.put(0, 'transportShip', 33.5, 18.5), picked = a.put(0, 'transportShip', 33.5, 8.5), us = squad(a, 2);
    a.command({ unitIds: [picked.id, ...us.map((u) => u.id)], points: [TARGET], ferry: true });
    expect(picked.queue[0]?.riders?.ids).toEqual(us.map((u) => u.id));
    expect(near.current).toBeNull();
    a.until(() => ashore(us), 120 * TPS);
  }, 120_000);

  it('ilman lauttalippua (tekoäly) käsky menee sellaisenaan', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET] });
    expect(ship.current).toBeNull();
    for (const u of us) expect(u.current?.kind).toBe('move');
  });

  it('yhteyden ulkopuolella olevalle laivalle lähtee viestinviejä', () => {
    const a = setup();
    a.put(0, 'messenger', 25.5, 16.5);
    const ship = a.put(0, 'transportShip', 38.5, 33.5), us = squad(a, 2);
    expect(a.own(ship)?.live).toBe(false);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(a.w.units.some((u) => u.kind === 'messenger' && (u.courier !== null || u.meetChiefId !== 0))).toBe(true);
    expect(ship.current).toBeNull();
    for (const u of us) expect(u.current?.kind).toBe('board');
    a.until(() => ship.current !== null, 60 * TPS);
    a.until(() => ashore(us), 240 * TPS);
    a.until(() => us.every((u) => gap(u, TARGET) < 4), 60 * TPS);
  }, 120_000);

  it('ilman vapaata kuljetusta tulee ilmoitus ja joukot kävelevät rantaan kuten ennen', () => {
    const a = setup();
    const busy = a.put(0, 'transportShip', 33.5, 16.5);
    a.command({ unitIds: [busy.id], points: [{ x: 33.5, y: 50.5 }] }); // käskyssä oleva laiva ei ole vapaa
    const us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(true);
    for (const u of us) expect(u.current?.kind).toBe('move');
    expect(busy.queue).toEqual([]);
    a.until(() => us.every((u) => u.x > 28), 10 * TPS); // rantaan asti
  });

  it('ilmoitus kuljetuksen puuttumisesta pitää paikkansa joka käskyllä: osa palaa ja osa jää, mutta kaikki pääsevät vain rantaan', () => {
    const orders: ((friend: Unit) => Partial<CommandSpec>)[] = [
      () => ({ points: [TARGET] }), (friend) => ({ kind: 'follow', targetId: friend.id }), () => ({ kind: 'build', building: 'farm', points: [{ x: 54, y: 30 }] }),
    ];
    const ends = orders.map((spec) => {
      const a = setup(), friend = a.put(0, 'swordsman', TARGET.x, TARGET.y), [u] = squad(a, 1, 'worker');
      a.me.wood = a.me.gold = 1000;
      a.command({ unitIds: [u.id], ...spec(friend), ferry: true });
      expect(formatLogMsg(a.b.log.find((l) => l.msg?.k === 'noFreeCarrier')!.msg!, 'fi')).toBe('Ei vapaata kuljetusalusta: joukot pääsevät vain rantaan asti.');
      let far = 0;
      a.run(60 * TPS, () => { far = Math.max(far, u.x); });
      expect(far).toBeGreaterThan(28);
      expect(far).toBeLessThan(32);
      return u.x > 28 ? 'rannassa' : 'palasi';
    });
    expect(ends).toEqual(['palasi', 'rannassa', 'rannassa']);
  }, 60_000);

  it('kaukaiselle laivalle ei ole viestinviejää: joukot saavat käskyn sellaisenaan', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 38.5, 33.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(a.b.log.some((l) => l.msg?.k === 'ferryNoMessenger')).toBe(true);
    for (const u of us) expect(u.current?.kind).toBe('move');
    a.run(30 * TPS);
    expect(ship.current).toBeNull();
  });

  it('isompi ryhmä kuin yhteen mahtuu jaetaan kahdelle laivalle', () => {
    const a = setup();
    const s1 = a.put(0, 'transportShip', 33.5, 14.5), s2 = a.put(0, 'transportShip', 33.5, 22.5), us = squad(a, 12);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(false);
    expect([s1, s2].map((s) => s.queue[0]?.riders?.ids.length).sort()).toEqual([10, 2]);
    a.until(() => ashore(us), 240 * TPS);
    expect(s1.cargo.length + s2.cargo.length).toBe(0);
  }, 120_000);

  it('ilmakuljetus hakee, kun laivaa ei ole', () => {
    const a = setup();
    const air = a.put(0, 'airTransport', 20.5, 22.5), us = squad(a, 3, 'worker');
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(false);
    expect(air.queue[0]?.riders?.ids).toEqual(us.map((u) => u.id));
    a.until(() => ashore(us), 120 * TPS);
    a.until(() => us.every((u) => gap(u, TARGET) < 4), 60 * TPS);
  }, 120_000);

  it('lautta ei odota uuden käskyn saanutta, ja uuden käskyn saanut lautta jättää matkustajat jatkamaan käskyään', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    a.command({ unitIds: [us[1].id], points: [{ x: 10.5, y: 30.5 }] });
    a.until(() => us[0].aboard === ship.id, 60 * TPS);
    a.until(() => us[0].x > 45 && us[0].aboard === 0, 60 * TPS); // ei jäänyt odottamaan toista
    expect(us[1].aboard).toBe(0);

    const b = setup();
    const ship2 = b.put(0, 'transportShip', 33.5, 16.5), them = [b.put(0, 'swordsman', 8.5, 20.5), b.put(0, 'swordsman', 9.5, 20.5)];
    b.command({ unitIds: them.map((u) => u.id), points: [TARGET], ferry: true });
    b.run(10);
    expect(them.every((u) => u.current?.kind === 'board')).toBe(true);
    b.command({ unitIds: [ship2.id], points: [{ x: 33.5, y: 50.5 }] });
    b.run(2);
    expect(them.every((u) => u.current?.kind === 'move' && u.aboard === 0)).toBe(true);
  }, 120_000);

  it('lautta lähtee odotusajan jälkeen niiden kanssa, jotka ehtivät', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    us[1].stunUntil = a.w.tick + 1000 * TPS; // ei pääse liikkeelle
    a.until(() => us[0].aboard === ship.id, 60 * TPS);
    a.until(() => ship.ferry?.left === true, FERRY_WAIT + 10 * TPS);
    a.until(() => us[0].aboard === 0 && us[0].x > 45, 60 * TPS);
    expect(us[1].x).toBeLessThan(31);
  }, 120_000);

  it('ryhmän uusi kohde samalla saarella: jo matkalla oleva lautta hakee heidät silti', () => {
    for (const partly of [false, true]) {
      const a = setup();
      const ship = a.put(0, 'transportShip', 33.5, partly ? 16.5 : 20.5), us = [...squad(a, 2), a.put(0, 'swordsman', partly ? 8.5 : 24.5, 18.5)], ids = us.map((u) => u.id);
      a.command({ unitIds: ids, points: [TARGET], ferry: true });
      if (partly) a.until(() => ship.cargo.length === 2, 60 * TPS); else a.run(20);
      a.command({ unitIds: ids, points: [{ x: 66.5, y: 20.5 }], ferry: true });
      expect(noCarrier(a)).toBe(false);
      a.until(() => us.every((u) => u.aboard === 0 && gap(u, { x: 66.5, y: 20.5 }) < 4), 180 * TPS);
    }
  }, 120_000);

  it('kyydissä olevien uusi kohde kolmannella saarella: lautta vie heidät sinne', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 3), ids = us.map((u) => u.id), far = { x: 70.5, y: 80.5 };
    a.command({ unitIds: ids, points: [TARGET], ferry: true });
    a.until(() => ship.cargo.length === 3, 60 * TPS);
    a.run(20);
    a.command({ unitIds: ids, points: [far], ferry: true });
    a.until(() => us.every((u) => u.aboard === 0 && u.y > 58), 180 * TPS);
  }, 120_000);

  it('toisen ryhmän lautta ei vaihda kohdetta', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    a.command({ unitIds: [us[0].id], points: [{ x: 70.5, y: 80.5 }], ferry: true });
    expect(noCarrier(a)).toBe(true);
    a.until(() => us[1].aboard === 0 && us[1].x > 45 && us[1].y < 45, 120 * TPS);
    expect(ship.cargo).toEqual([]);
  }, 120_000);

  it('tiedustelija soutaa itse: ei lauttaa eikä ilmoitusta', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), scout = a.put(0, 'scout', 28.5, 16.5);
    a.command({ unitIds: [scout.id], points: [TARGET], ferry: true });
    expect(ship.current).toBeNull();
    expect(noCarrier(a)).toBe(false);
    a.until(() => gap(scout, TARGET) < 3, 40 * TPS);
  });

  it('lautan käskyn vieneen lähetin kaaduttua joukot eivät jää rantaan odottamaan', () => {
    const a = setup();
    const m = a.put(0, 'messenger', 25.5, 16.5);
    a.put(0, 'transportShip', 38.5, 36.5);
    const us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    a.run(30);
    expect(us.every((u) => u.current?.kind === 'board')).toBe(true);
    m.hp = 0; m.dead = true;
    a.until(() => us.every((u) => u.current?.kind !== 'board'), 240 * TPS);
  }, 120_000);

  it('uusi kohde, kun lautan käsky on vielä viestinviejällä: toinen lähetti vie uuden käskyn', () => {
    const a = setup();
    a.put(0, 'messenger', 25.5, 16.5); a.put(0, 'messenger', 25.5, 17.5);
    a.put(0, 'transportShip', 38.5, 36.5);
    const us = squad(a, 2), ids = us.map((u) => u.id), next = { x: 64.5, y: 22.5 };
    a.command({ unitIds: ids, points: [TARGET], ferry: true });
    a.run(30);
    a.command({ unitIds: ids, points: [next], ferry: true });
    expect(noCarrier(a)).toBe(false);
    a.until(() => us.every((u) => u.aboard === 0 && gap(u, next) < 4), 240 * TPS);
  }, 120_000);

  it('merelle pysäytetty lautta vie kyydissä olevat heidän uuteen kohteeseensa', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 3), ids = us.map((u) => u.id);
    a.command({ unitIds: ids, points: [TARGET], ferry: true });
    a.until(() => ship.x > 37 && ship.cargo.length === 3, 90 * TPS);
    a.command({ unitIds: [ship.id], kind: 'stop', points: [] });
    a.run(5 * TPS);
    a.command({ unitIds: ids, points: [TARGET], ferry: true });
    a.until(() => us.every((u) => u.aboard === 0 && gap(u, TARGET) < 4), 120 * TPS);
  }, 120_000);

  it('nähty kyyhkyn kuolema vapauttaa sen viemää lauttaa odottavat', () => {
    const a = setup();
    a.raise('fortress', 18, 22);
    for (let i = 0; i < 2; i++) a.put(0, 'pigeon', 18.5, 21.5);
    a.put(0, 'transportShip', 38.5, 36.5);
    const us = squad(a, 2);
    a.run(40);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true, pigeon: true });
    a.run(25);
    const bird = a.w.units.find((u) => u.kind === 'pigeon' && u.courier)!;
    expect(bird).toBeDefined();
    bird.hp = 0; bird.dead = true;
    a.until(() => us.every((u) => u.current?.kind !== 'board'), 10 * TPS);
  }, 120_000);

  it('kaukaisen lautan kaappaus tai uppoaminen ei näy matkustajista ennen kuin omistaja kuulee siitä', () => {
    for (const fate of ['thrall', 'sunk'] as const) {
      const a = setup();
      const m = a.put(0, 'messenger', 25.5, 16.5);
      const ship = a.put(0, 'transportShip', 38.5, 36.5), us = squad(a, 2);
      a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
      a.run(5);
      m.stunUntil = a.w.tick + 1000 * TPS; // käsky ei ehdi perille
      if (fate === 'sunk') { ship.hp = 0; ship.dead = true; } else ship.owner = 1;
      a.run(10 * TPS);
      expect(us.every((u) => u.current?.kind === 'board')).toBe(true);
      a.until(() => us.every((u) => u.current?.kind !== 'board'), 240 * TPS); // lähetti on myöhässä
    }
  }, 120_000);

  it('talvella lauttaa odotetaan maalla, ei rantajäällä', () => {
    const a = setup();
    setTutorialClimate(a.w, 'winter', false);
    a.put(0, 'messenger', 25.5, 16.5);
    a.put(0, 'transportShip', 33.5, 85.5);
    const us = squad(a, 10);
    a.run(3);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    a.run(15 * TPS);
    const under = us.map((u) => a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))]);
    expect(us.every((u) => u.current?.kind === 'board')).toBe(true);
    expect(under.filter((t) => t === T.ICE)).toEqual([]);
  }, 60_000);

  it('pelaaja kuulee, tuleeko lautta: hakee, ranta tuntematon tai viestinviejää ei ole', () => {
    const said = (a: Arena): string[] => a.b.log.flatMap((l) => (l.msg?.k.startsWith('ferry') ? [l.msg.k] : []));
    const ok = setup();
    ok.put(0, 'transportShip', 33.5, 16.5);
    ok.command({ unitIds: squad(ok, 2).map((u) => u.id), points: [TARGET], ferry: true });
    expect(said(ok)).toEqual(['ferryComing']);
    expect(ok.b.log.every((l) => l.unitId === undefined)).toBe(true); // unitId avaisi väärentämisen

    const far = setup();
    far.put(0, 'transportShip', 38.5, 33.5);
    far.command({ unitIds: squad(far, 2).map((u) => u.id), points: [TARGET], ferry: true });
    expect(said(far)).toEqual(['ferryNoMessenger']);
    expect(far.b.log.some((l) => l.msg?.k === 'noFreeMessengers')).toBe(false); // sama asia vain kerran
  });

  it('kohdesaaresta tunnetaan vain sisäosa: viesti kertoo rannan puuttuvan', () => {
    const map = new Uint8Array(96 * 96).fill(T.UNKNOWN);
    for (let y = 0; y < 41; y++) for (let x = 0; x < 45; x++) map[idx(x, y)] = x >= 4 && x <= 30 && y >= 4 ? T.GRASS : T.WATER;
    for (let y = 18; y < 23; y++) for (let x = 60; x < 65; x++) map[idx(x, y)] = T.GRASS;
    const plan = planFerry(map, TARGET, [{ id: 1, kind: 'swordsman', x: 22.5, y: 18.5 }], [{ id: 2, kind: 'transportShip', x: 33.5, y: 16.5 }])!;
    expect(plan.trips).toEqual([]);
    expect(plan.noShore).toBe(true);
    expect(planFerry(map, TARGET, [{ id: 1, kind: 'swordsman', x: 22.5, y: 18.5 }], [])!.noShore).toBe(false);
  });

  it('sama käsky uudelleen, kun lähetti on jo palannut kaukaisen lautan luota: lautta hakee heidät yhä', () => {
    const a = setup();
    for (let i = 0; i < 4; i++) a.put(0, 'messenger', 25.5, 15.5 + i);
    const ship = a.put(0, 'transportShip', 38.5, 33.5), us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 10.5 + i, 20.5)), ids = us.map((u) => u.id);
    a.run(2);
    a.command({ unitIds: ids, points: [TARGET], ferry: true });
    a.until(() => a.b.log.some((l) => l.msg?.k === 'courierDelivered'), 60 * TPS);
    expect(a.own(ship)?.live).toBe(false);
    a.command({ unitIds: ids, points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(false);
    a.until(() => us.every((u) => u.aboard === 0 && gap(u, TARGET) < 4), 180 * TPS);
  }, 120_000);

  // ---- Viestinviejän katoaminen ja pula ----

  it('lautta ei tule (käskyn saanut lautta jäi matkalle ja lähetti katosi): joukot luopuvat määräajassa ja pelaaja kuulee siitä', () => {
    const a = setup();
    a.me.king.y = 24.5; a.me.king.post = { x: 26.5, y: 24.5 }; a.run(2); // joukko kävelee lauttaa vastaan etelään: kuningas pysyy yhteydessä
    const m = a.put(0, 'messenger', 25.5, 24.5);
    const ship = a.put(0, 'transportShip', 38.5, 38.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    const by = us[0].current!.ferryBy!;
    expect(by).toBeGreaterThan(a.w.tick + 60 * TPS);
    a.until(() => ship.current !== null, 120 * TPS); // lähetti toi lautalle käskyn
    m.stunUntil = a.w.tick + 10_000 * TPS; // eikä palaa koskaan
    ship.stunUntil = a.w.tick + 10_000 * TPS; // lautta jää matkalle (esimerkiksi jäihin)
    a.run(10 * TPS);
    expect(us.every((u) => u.current?.kind === 'board')).toBe(true);
    expect(said(a, 'ferryLate')).toBe(false);
    a.until(() => us.every((u) => u.current?.kind !== 'board'), Math.max(0, by - a.w.tick) + 2 * TPS);
    expect(said(a, 'ferryLate')).toBe(true);
    a.until(() => us.every((u) => u.x > 27), 30 * TPS); // jatkavat käskyä kuten ilman lauttaa: rantaan
  }, 120_000);

  it('lautta saapuu vasta matkustajien luovuttua: se palaa lähtöpaikkaansa, reitti näkyy ja pelaaja kuulee siitä kerran', () => {
    const a = setup();
    const start = { x: 33.5, y: 10.5 }, ship = a.put(0, 'transportShip', start.x, start.y), us = squad(a, 2);
    a.run(2);
    expect(a.own(ship)?.live).toBe(true);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    const by = us[0].current!.ferryBy!;
    ship.stunUntil = by + 5 * TPS; // lautta myöhästyy määräajasta
    a.until(() => us.every((u) => u.current?.kind !== 'board'), Math.max(0, by - a.w.tick) + 2 * TPS);
    expect(said(a, 'ferryLate')).toBe(true);
    expect(said(a, 'ferryEmpty')).toBe(false);
    a.until(() => said(a, 'ferryEmpty'), 60 * TPS);
    expect(ship.current?.kind).toBe('move');
    expect(ship.current?.dest).toEqual(start);
    a.run(1);
    const mine = a.view().routes.find((r) => r.unitIds.includes(ship.id));
    expect(mine?.stops.at(-1)?.at).toEqual(start);
    a.until(() => gap(ship, start) < 1.5 && ship.current === null, 60 * TPS);
    a.run(10 * TPS);
    expect(a.b.log.filter((l) => l.msg?.k === 'ferryEmpty').length).toBe(1);
    expect(us.every((u) => u.aboard === 0)).toBe(true);
    expect(formatLogMsg({ k: 'ferryEmpty' }, 'fi')).toContain('kyytiläiset olivat jo lähteneet');
  }, 120_000);

  it('pelaajan uusi käsky korvaa lautan paluun lähtöpaikkaan', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 10.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    const by = us[0].current!.ferryBy!;
    ship.stunUntil = by + 5 * TPS;
    a.until(() => said(a, 'ferryEmpty'), Math.max(0, by - a.w.tick) + 60 * TPS);
    const there = { x: 33.5, y: 50.5 };
    a.command({ unitIds: [ship.id], points: [there] });
    expect(ship.current?.dest).toEqual(there);
    expect(ship.queue).toEqual([]);
  }, 120_000);

  it('lautan pitkä kierto saaren ympäri: matkustajat odottavat, kunnes lautta ehtii perille (määräaika reitinhaulla)', () => {
    // Saarten A ja B välissä on pitkä kapea saari, joka ulottuu kartan yläreunasta y = 75 asti: suora matka lyhyt, purjehdus pitkä.
    const a = arena('true', (t) => {
      isles(t);
      for (let y = 0; y <= 75; y++) for (let x = 33; x <= 35; x++) t[idx(x, y)] = T.GRASS;
    }, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
    const k = a.me.king; k.x = 29.5; k.y = 18.5; k.post = { x: k.x, y: k.y };
    const ship = a.put(0, 'transportShip', 37.5, 18.5), us = squad(a, 2);
    a.run(2);
    expect(a.own(ship)?.live).toBe(true);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(ship.queue[0]?.riders?.ids).toEqual(us.map((u) => u.id));
    const pickup = ship.current!.dest, by = us[0].current!.ferryBy!;
    expect(gap(ship, pickup)).toBeLessThan(30); // joukko tulee lauttaa vastaan saaren etelärantaan
    const arrived = a.until(() => ship.ferry !== null, 200 * TPS);
    expect(arrived).toBeGreaterThan(50 * TPS); // kierto kestää kauemmin kuin suoran matkan määräaika (noin 40 s)
    expect(a.w.tick).toBeLessThan(by);
    expect(said(a, 'ferryLate')).toBe(false);
    a.until(() => us.every((u) => u.aboard === ship.id), 60 * TPS);
  }, 120_000);

  it('vain yksi viestinviejä, kun sekä lautta että joukot ovat kaukana: lautta ei lähde turhaan, ja joukot jatkavat ilman sitä', () => {
    const a = setup();
    a.put(0, 'messenger', 25.5, 16.5);
    const ship = a.put(0, 'transportShip', 38.5, 36.5), us = [a.put(0, 'swordsman', 6.5, 38.5), a.put(0, 'swordsman', 7.5, 38.5)];
    a.run(2);
    expect(us.every((u) => a.own(u)?.live === false) && a.own(ship)?.live === false).toBe(true);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(said(a, 'ferryNoMessenger')).toBe(true);
    a.until(() => us.every((u) => u.received.size > 0), 120 * TPS); // joukkojen käsky meni perille
    a.until(() => us.every((u) => u.current?.kind === 'move'), 2 * TPS);
    a.run(30 * TPS);
    expect(ship.current).toBeNull();
    expect(ship.queue).toEqual([]);
    expect(us.every((u) => u.aboard === 0)).toBe(true);
  }, 120_000);

  it('lautta ei odota matkustajaa, jonka käskyä ei enää viedä: korvattu käsky ei tuo ketään', () => {
    const a = setup();
    a.put(0, 'messenger', 25.5, 16.5); a.put(0, 'messenger', 25.5, 17.5);
    const ship = a.put(0, 'transportShip', 33.5, 16.5), far = a.put(0, 'swordsman', 6.5, 38.5), near = a.put(0, 'swordsman', 24.5, 18.5);
    a.run(2);
    expect(a.own(far)?.live).toBe(false);
    a.command({ unitIds: [far.id, near.id], points: [TARGET], ferry: true });
    expect(ship.queue[0]?.riders?.ids.sort()).toEqual([far.id, near.id].sort());
    a.command({ unitIds: [far.id], points: [{ x: 8.5, y: 30.5 }] }); // kaukaiselle uusi käsky ennen kuin lauttakäsky tavoittaa sen
    a.until(() => near.aboard === ship.id, 90 * TPS);
    const boarded = a.w.tick;
    a.until(() => ship.ferry?.left === true, FERRY_WAIT);
    expect(a.w.tick - boarded).toBeLessThan(FERRY_WAIT / 2); // ei jäänyt odottamaan kaukaista
    a.until(() => near.aboard === 0 && near.x > 45, 90 * TPS);
  }, 120_000);

  // ---- Keruu toisella saarella: lautta sukkuloi ----

  it('keruu saarella ilman varastoa: lautta jää sukkulaksi ja vie kuormat kotisaaren rantaan', () => {
    const a = forest();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 3, 'worker');
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [{ x: 62.5, y: 20.5 }], ferry: true });
    expect(ship.queue.map((s) => s.kind)).toEqual(['unload']);
    a.until(() => ship.shuttle !== null, 180 * TPS);
    expect(ship.shuttle!.workers.sort()).toEqual(us.map((u) => u.id).sort());
    expect(dutyOf(ship)).toBe('shuttle');
    expect(us.every((u) => shuttleOf(a.w, u) === ship)).toBe(true);
    const wood = a.me.wood;
    a.until(() => ship.loads !== null && ship.loads.wood > 0, 120 * TPS); // ensimmäinen kuorma ruumaan
    a.until(() => ship.x < 36, SHUTTLE_WAIT + 60 * TPS); // vie ne kotisaaren rantaan
    a.until(() => ship.shuttle?.leg === 'unload', 60 * TPS); // ja purkaa ne: tulot vasta kävelyajan päästä
    expect(dutyOf(ship)).toBe('unload');
    expect(a.me.wood).toBe(wood);
    a.until(() => a.me.wood >= wood + 30, 60 * TPS);
    a.until(() => ship.shuttle?.leg === 'dock', 120 * TPS); // ja palaa
    expect(ship.x).toBeGreaterThan(38);
    expect(us.every((u) => u.x > 45 && u.gather?.kind === 'wood')).toBe(true);
  }, 240_000);

  it.each<['gold' | 'wood', boolean]>([['gold', true], ['wood', true], ['gold', false], ['wood', false]])('kuorma (%s) toiselta saarelta: lautta tuo kantajan kotiin (varastoa klikattu: %s)', (what, clicked) => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!;
    const ship = a.put(0, 'transportShip', 33.5, 16.5), u = a.put(0, 'worker', 50.5, 18.5), before = a.me[what];
    a.put(0, 'minicommander', 52.5, 18.5); // yhteys toiselle saarelle
    u.carrying = what;
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'deliver', points: [centreOf(main)], ferry: true, ...(clicked ? { buildingId: main.id } : { resource: what }) });
    expect(u.current).toMatchObject({ kind: 'board', targetId: ship.id });
    a.until(() => a.me[what] > before, 240 * TPS);
    expect(u.carrying).toBe(null);
    expect(u.x).toBeLessThan(31);
  }, 240_000);

  it('toisen saaren sahaa klikattu: puun kantaja lähtee lautalla, mutta kullan kantaja vie kuormansa kotisaaren päärakennukseen', () => {
    const a = setup(), mill = a.raise('lumberMill', 50, 18), ship = a.put(0, 'transportShip', 33.5, 16.5), [gold, wood] = squad(a, 2, 'worker'), had = { gold: a.me.gold, wood: a.me.wood };
    gold.carrying = 'gold'; wood.carrying = 'wood';
    a.run(1);
    a.command({ unitIds: [gold.id, wood.id], kind: 'deliver', buildingId: mill.id, points: [centreOf(mill)], ferry: true });
    expect(wood.current).toMatchObject({ kind: 'board', targetId: ship.id });
    expect(gold.current?.kind).toBe('deliver');
    a.until(() => a.me.gold > had.gold && a.me.wood > had.wood, 240 * TPS);
    expect(gold.x).toBeLessThan(31);
    expect(wood.x).toBeGreaterThan(45);
  }, 240_000);

  it('sekavalinta toiselta saarelta: tyhjä työläinen pääsee samaan lauttaan kuin kantaja, vaikka käskyjä on kaksi', () => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, ship = a.put(0, 'transportShip', 33.5, 16.5);
    const full = a.put(0, 'worker', 50.5, 18.5), empty = a.put(0, 'worker', 51.5, 19.5), before = a.me.gold;
    a.put(0, 'minicommander', 52.5, 18.5); // yhteys toiselle saarelle
    full.carrying = 'gold';
    a.run(1);
    a.command({ unitIds: [full.id], kind: 'deliver', buildingId: main.id, points: [centreOf(main)], ferry: true, party: [empty.id] });
    a.command({ unitIds: [empty.id], kind: 'move', points: [centreOf(main)], ferry: true, party: [full.id] });
    expect(noCarrier(a)).toBe(false);
    for (const u of [full, empty]) expect(u.current).toMatchObject({ kind: 'board', targetId: ship.id });
    a.until(() => a.me.gold > before && empty.x < 31 && empty.aboard === 0, 240 * TPS);
  }, 240_000);

  it.each([1, 10, 40, 100])('sekavalinta: uusi klikkaus %i askeleen päästä ei jätä ketään rantaan', (wait) => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, us = [0, 1, 2, 3].map((i) => a.put(0, 'worker', 58.5 + i, 18.5)), before = a.me.gold;
    a.put(0, 'transportShip', 33.5, 16.5);
    a.put(0, 'minicommander', 52.5, 18.5);
    us[0].carrying = us[1].carrying = 'gold';
    const click = (): void => {
      a.command({ unitIds: [us[0].id, us[1].id], kind: 'deliver', buildingId: main.id, points: [centreOf(main)], ferry: true, party: [us[2].id, us[3].id] });
      a.command({ unitIds: [us[2].id, us[3].id], kind: 'move', points: [centreOf(main)], ferry: true, party: [us[0].id, us[1].id] });
    };
    a.run(1); click(); a.run(wait); click();
    expect(noCarrier(a)).toBe(false);
    a.until(() => a.me.gold >= before + 20 && us.every((u) => u.x < 31 && u.aboard === 0), 240 * TPS);
  }, 240_000);

  it.each([2, 10, 60])('sekavalinta: uusi klikkaus %i askeleen päästä kolmannen saaren sahaan vie kaikki sinne', (wait) => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, mill = a.raise('lumberMill', 70, 66);
    const us = [0, 1, 2, 3].map((i) => a.put(0, 'worker', 58.5 + i, 18.5)), before = a.me.wood;
    a.put(0, 'transportShip', 33.5, 16.5);
    a.put(0, 'minicommander', 52.5, 18.5);
    us[0].carrying = us[1].carrying = 'wood';
    for (let i = 0; i < 6; i++) a.put(0, 'messenger', 24.5, 14.5 + i); // laiva on välillä yhteyden ulkopuolella
    const click = (b: typeof main): void => {
      a.command({ unitIds: [us[0].id, us[1].id], kind: 'deliver', buildingId: b.id, points: [centreOf(b)], ferry: true, party: [us[2].id, us[3].id] });
      a.command({ unitIds: [us[2].id, us[3].id], kind: 'move', points: [centreOf(b)], ferry: true, party: [us[0].id, us[1].id] });
    };
    a.run(1); click(main); a.run(wait); click(mill);
    expect(noCarrier(a)).toBe(false);
    a.until(() => a.me.wood >= before + 20 && us.every((u) => u.y > 55 && u.aboard === 0), 300 * TPS);
  }, 240_000);

  it.each([false, true])('kullan ja puun kantajat klikataan kotiin ja sitten kolmannen saaren sahaan: puu pääsee perille (tyhjä mukana: %s)', (idle) => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, mill = a.raise('lumberMill', 70, 66);
    const [gold, wood, empty] = [0, 1, 2].map((i) => a.put(0, 'worker', 58.5 + i, 18.5)), before = a.me.wood;
    a.put(0, 'transportShip', 33.5, 16.5);
    a.put(0, 'minicommander', 52.5, 18.5);
    gold.carrying = 'gold'; wood.carrying = 'wood';
    const click = (b: typeof main): void => {
      a.command({ unitIds: [gold.id, wood.id], kind: 'deliver', buildingId: b.id, points: [centreOf(b)], ferry: true, ...(idle ? { party: [empty.id] } : {}) });
      if (idle) a.command({ unitIds: [empty.id], kind: 'move', points: [centreOf(b)], ferry: true, party: [gold.id, wood.id] });
    };
    a.run(1); click(main); a.run(10); click(mill);
    expect(noCarrier(a)).toBe(false);
    a.until(() => a.me.wood >= before + 10 && (!idle || (empty.y > 55 && empty.aboard === 0)), 300 * TPS);
    expect(gold.carrying).toBe('gold');
    expect(a.b.log.some((l) => l.msg?.k === 'pathBlocked')).toBe(true); // kullalle ei ole siellä varastoa
  }, 240_000);

  it('sekavalinta: kaksi nopeaa klikkausta, joiden käskyt tulevat eri askelilla, vie kaikki kotiin', () => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, us = [0, 1, 2, 3].map((i) => a.put(0, 'worker', 58.5 + i, 18.5)), before = a.me.gold;
    const [full, empty] = [us.slice(0, 2).map((u) => u.id), us.slice(2).map((u) => u.id)];
    a.put(0, 'transportShip', 33.5, 16.5);
    a.put(0, 'minicommander', 52.5, 18.5);
    us[0].carrying = us[1].carrying = 'gold';
    a.run(1);
    for (let i = 0; i < 2; i++) {
      a.command({ unitIds: full, kind: 'deliver', buildingId: main.id, points: [centreOf(main)], ferry: true, party: empty });
      a.run(2);
      a.command({ unitIds: empty, kind: 'move', points: [centreOf(main)], ferry: true, party: full });
      a.run(2);
    }
    a.until(() => a.me.gold >= before + 20 && us.every((u) => u.x < 31 && u.aboard === 0), 240 * TPS);
  }, 240_000);

  it.each([[true, 0], [true, 3], [false, 0], [false, 3]])('sekavalinta, jossa kuljetuslaiva on itse mukana, vie kaikki kotiin (tyhjä työläinen: %s, käskyjen väli %i)', (idle, wait) => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, ship = a.put(0, 'transportShip', 33.5, 16.5);
    const [gold, wood, empty] = [0, 1, 2].map((i) => a.put(0, 'worker', 50.5 + i, 18.5)), before = [a.me.gold, a.me.wood];
    a.put(0, 'minicommander', 52.5, 18.5);
    gold.carrying = 'gold'; wood.carrying = 'wood';
    const full = [gold.id, wood.id], rest = [...(idle ? [empty.id] : []), ship.id];
    a.run(1);
    a.command({ unitIds: full, kind: 'deliver', buildingId: main.id, points: [centreOf(main)], ferry: true, party: rest });
    if (wait) a.run(wait);
    a.command({ unitIds: rest, kind: 'move', points: [centreOf(main)], ferry: true, party: full });
    a.until(() => a.me.gold > before[0] && a.me.wood > before[1] && (!idle || (empty.x < 31 && empty.aboard === 0)), 240 * TPS);
  }, 240_000);

  it.each([[true, false], [true, true], [false, false], [false, true]])('kantajat ja valittu kuljetuslaiva: järjestys, jossa ne on koulutettu, ei vaikuta (laiva ensin: %s, tyhjä mukana: %s)', (first, idle) => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!;
    const early = first ? a.put(0, 'transportShip', 33.5, 16.5) : null, us = [0, 1, ...(idle ? [2] : [])].map((i) => a.put(0, 'worker', 50.5 + i, 18.5)), ship = early ?? a.put(0, 'transportShip', 33.5, 16.5);
    a.put(0, 'minicommander', 52.5, 18.5);
    us[0].carrying = 'gold'; us[1].carrying = 'wood';
    a.run(1);
    const ids = new Set([ship.id, ...us.map((u) => u.id)]);
    const given = buildSpecs(a.view().own.filter((u) => ids.has(u.id)), [{ intent: { type: 'deliver', buildingId: main.id, at: centreOf(main) }, othersMove: true }], false);
    const specs = given.map((s): CommandSpec => ({ ...s, ferry: true, party: clickMates(s, given, a.view().buildings) }));
    for (const s of carriersLast(specs, new Set([ship.id]))) a.command(s);
    a.until(() => us.every((u) => u.x < 31 && u.aboard === 0 && !u.carrying), 240 * TPS);
  }, 240_000);

  it('korjaajat ja valittu kuljetuslaiva: laiva hakee korjaajat eikä lähde tyhjänä', () => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, ship = a.put(0, 'transportShip', 33.5, 16.5), us = [0, 1].map((i) => a.put(0, 'worker', 50.5 + i, 18.5));
    a.put(0, 'minicommander', 52.5, 18.5);
    main.hp = main.maxHp / 2; a.me.gold = a.me.wood = 5000;
    a.run(1);
    const specs: CommandSpec[] = [{ unitIds: us.map((u) => u.id), kind: 'repair', points: [], buildingId: main.id }, { unitIds: [ship.id], kind: 'move', points: [centreOf(main)] }];
    for (const s of specs) a.command({ ...s, ferry: true, party: clickMates(s, specs, a.view().buildings) });
    a.until(() => us.every((u) => u.x < 31 && u.aboard === 0), 240 * TPS);
  }, 240_000);

  it('pelkälle lautalle annettu oma käsky menee läpi heti kutsun jälkeenkin', () => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, ship = a.put(0, 'transportShip', 33.5, 16.5), full = a.put(0, 'worker', 50.5, 18.5);
    a.put(0, 'minicommander', 52.5, 18.5);
    full.carrying = 'gold';
    a.run(1);
    a.command({ unitIds: [full.id], kind: 'deliver', buildingId: main.id, points: [centreOf(main)], ferry: true });
    expect([ship.current, ...ship.queue].some((s) => s?.riders?.ids.includes(full.id))).toBe(true);
    a.command({ unitIds: [ship.id], kind: 'move', points: [{ x: 36.5, y: 40.5 }], ferry: true });
    expect([ship.current, ...ship.queue].some((s) => s?.riders)).toBe(false);
  });

  it('lautta ei lähde liittyneiden luota, kun vain sen kutsuja lähetetään toiselle saarelle', () => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!, mill = a.raise('lumberMill', 70, 66);
    const [full, empty] = [0, 1].map((i) => a.put(0, 'worker', 58.5 + i, 18.5));
    a.put(0, 'transportShip', 33.5, 16.5);
    a.put(0, 'minicommander', 52.5, 18.5);
    full.carrying = 'wood';
    a.run(1);
    a.command({ unitIds: [full.id], kind: 'deliver', buildingId: main.id, points: [centreOf(main)], ferry: true, party: [empty.id] });
    a.command({ unitIds: [empty.id], kind: 'move', points: [centreOf(main)], ferry: true, party: [full.id] });
    a.run(10);
    a.command({ unitIds: [full.id], kind: 'deliver', buildingId: mill.id, points: [centreOf(mill)], ferry: true });
    expect(noCarrier(a)).toBe(true); // ainoa lautta on varattu
    a.until(() => empty.x < 31 && empty.aboard === 0, 240 * TPS);
  }, 240_000);

  it('lautta odottaa kaukaista, jonka käsky on vielä lähetillä, ja lähellä oleva nousee samaan lauttaan', () => {
    const a = setup(), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!;
    const near = a.put(0, 'worker', 54.5, 18.5), far = a.put(0, 'worker', 66.5, 18.5), chief = a.put(0, 'minicommander', 64.5, 18.5), before = a.me.gold;
    a.put(0, 'transportShip', 33.5, 16.5);
    for (let i = 0; i < 2; i++) a.put(0, 'messenger', 53.5, 19.5 + i);
    far.carrying = 'gold';
    a.run(5); // omistaja näkee kuorman
    chief.x = chief.post.x = 50.5;
    a.run(5);
    expect(a.me.belief!.ghosts.get(far.id)!.live).toBe(false);
    a.command({ unitIds: [far.id], kind: 'deliver', buildingId: main.id, points: [centreOf(main)], ferry: true, party: [near.id] });
    a.command({ unitIds: [near.id], kind: 'move', points: [centreOf(main)], ferry: true, party: [far.id] });
    a.until(() => a.me.gold >= before + 10 && near.x < 31 && near.aboard === 0, 300 * TPS);
  }, 240_000);

  it('sekavalinta: täyteen lauttaan ei oteta enempää, ja muille kerrotaan, ettei kuljetusta ole', () => {
    const a = setup(), ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 10), more = a.put(0, 'swordsman', 24.5, 22.5);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(false);
    a.command({ unitIds: [more.id], points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(true);
    expect(more.current?.kind).toBe('move');
    expect(ship.queue[0]?.riders?.ids).toHaveLength(10);
  });

  it('myöhemmin käsketty ryhmä ei nouse jo aiemmin kutsuttuun lauttaan', () => {
    const a = setup(), us = squad(a, 2);
    a.put(0, 'transportShip', 33.5, 16.5);
    a.command({ unitIds: [us[0].id], points: [TARGET], ferry: true });
    a.run(10);
    a.command({ unitIds: [us[1].id], points: [TARGET], ferry: true });
    expect(noCarrier(a)).toBe(true);
  });

  it('kuorman palautusnappi ei tuo lauttaa, jos sukkula palvelee työläistä', () => {
    const a = forest(), ship = a.put(0, 'transportShip', 33.5, 16.5), [u] = squad(a, 1, 'worker'), main = a.w.buildings.find((b) => b.owner === 0 && isMain(b.kind))!;
    a.command({ unitIds: [u.id], kind: 'gather', points: [{ x: 62.5, y: 20.5 }], ferry: true });
    a.until(() => ship.shuttle !== null && u.carrying === 'wood', 240 * TPS);
    a.put(0, 'transportShip', 33.5, 20.5);
    a.put(0, 'minicommander', u.x, u.y + 2); // yhteys toiselle saarelle
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'deliver', points: [centreOf(main)], resource: 'wood', ferry: true });
    expect(u.current?.kind).toBe('deliver');
    a.until(() => ship.loads !== null && ship.loads.wood > 0, 120 * TPS);
  }, 240_000);

  it('ilmakuljetuskin sukkuloi: kuormat lentävät kotisaarelle', () => {
    const a = forest();
    const air = a.put(0, 'airTransport', 20.5, 22.5), us = squad(a, 2, 'worker');
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [{ x: 62.5, y: 20.5 }], ferry: true });
    a.until(() => air.shuttle !== null, 180 * TPS);
    const wood = a.me.wood;
    a.until(() => a.me.wood >= wood + 20, SHUTTLE_WAIT + 180 * TPS);
    a.until(() => air.shuttle?.leg === 'dock', 120 * TPS);
    expect(air.x).toBeGreaterThan(45);
  }, 240_000);

  it('pelaajan käsky lautalle lopettaa sukkuloinnin; saaren oma saha tekee sukkulan tarpeettomaksi', () => {
    const a = forest();
    a.put(0, 'messenger', 25.5, 16.5);
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2, 'worker');
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [{ x: 62.5, y: 20.5 }], ferry: true });
    a.until(() => ship.shuttle !== null, 180 * TPS);
    a.command({ unitIds: [ship.id], points: [{ x: 40.5, y: 50.5 }] }); // kaukaiselle lautalle viestinviejän kautta
    a.until(() => ship.shuttle === null, 120 * TPS);
    expect(ship.current?.kind).toBe('move');
    expect(us.every((u) => shuttleOf(a.w, u) === null)).toBe(true);
    expect(dutyOf(ship)).toBeNull();

    const b = forest();
    b.raise('lumberMill', 66, 24);
    const ship2 = b.put(0, 'transportShip', 33.5, 16.5), them = squad(b, 2, 'worker');
    b.command({ unitIds: them.map((u) => u.id), kind: 'gather', points: [{ x: 62.5, y: 20.5 }], ferry: true });
    b.until(() => ashore(them), 180 * TPS);
    b.run(2);
    expect(ship2.shuttle).toBeNull();
    const wood = b.me.wood;
    b.until(() => b.me.wood > wood, 90 * TPS); // kuorma menee saaren omaan sahaan
  }, 240_000);

  it('ruuman kuormat näkyvät omassa näkymässä ja paneelissa, ja uppoavan kuljetuksen kuormista kerrotaan', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 35.5, 16.5); // yli UNLOAD_NEAR ruudun päässä rannasta: ei purkua
    a.run(1);
    expect(a.own(ship)).toMatchObject({ live: true });
    expect(a.own(ship)?.loads).toBeUndefined();
    ship.loads = { gold: 40, wood: 20 };
    a.run(1);
    expect(a.own(ship)?.loads).toEqual({ gold: 40, wood: 20 });
    setLang('fi');
    expect(holdLine([a.own(ship)!])).toBe('Ruumassa: 40 kultaa, 20 puuta');
    expect(holdLine([{ loads: { gold: 0, wood: 15 } }, { loads: { gold: 0, wood: 5 } }, {}])).toBe('Ruumassa: 20 puuta');
    expect(holdLine([{}])).toBeNull();
    setLang('en');
    expect(holdLine([a.own(ship)!])).toBe('In the hold: 40 gold, 20 wood');
    ship.loads = { gold: 0, wood: 0 };
    a.run(1);
    expect(a.own(ship)?.loads).toBeUndefined(); // tyhjä ruuma ei näy
    const near = a.put(0, 'transportShip', 33.5, 20.5), wood = a.me.wood; // kotisaaren rannassa: ruuma puretaan
    near.loads = { gold: 0, wood: 25 };
    a.run(1);
    expect(a.own(near)?.loads).toEqual({ gold: 0, wood: 25 });
    a.until(() => a.me.wood === wood + 25, 20 * TPS); // purku vie kävelyn rannasta varastoon verran aikaa
    a.run(1);
    expect(a.own(near)?.loads).toBeUndefined();
    ship.loads = { gold: 40, wood: 0 };
    a.run(1);
    ship.hp = 0; ship.dead = true;
    a.run(1);
    expect(ship.loads).toBeNull();
    const lost = a.b.log.find((l) => l.msg?.k === 'holdLost');
    expect(lost?.msg).toEqual({ k: 'holdLost', gold: 40, wood: 0 });
    expect(formatLogMsg(lost!.msg!, 'fi')).toBe('Kuljetus tuhoutui, ja ruuman kuormat menetettiin: 40 kultaa.');
    expect(formatLogMsg(lost!.msg!, 'en')).toBe('A transport was lost with its hold: 40 gold.');
  });

  // ---- Pelaaja ottaa lautan ohjat ----

  it('lautan uusi käsky matkustajien ollessa kyydissä: autolautta päättyy, matkustajat jäävät kyytiin ja pelaaja purkaa', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 3), ids = us.map((u) => u.id);
    a.command({ unitIds: ids, points: [TARGET], ferry: true });
    a.until(() => ship.ferry?.left === true && ship.x > 36, 90 * TPS);
    a.command({ unitIds: [ship.id], points: [{ x: 35.5, y: 22.5 }] });
    expect(ship.ferry).toBeNull();
    expect([ship.current, ...ship.queue].some((s) => s?.riders)).toBe(false);
    expect(us.every((u) => u.aboard === ship.id && u.current === null && u.queue.every((s) => s.kind !== 'board'))).toBe(true);
    a.run(1);
    expect(a.view().routes.filter((r) => r.unitIds.some((id) => ids.includes(id))).flatMap((r) => r.stops.map((x) => x.kind))).not.toContain('board');
    a.until(() => !ship.goal && !ship.active, 60 * TPS);
    a.run(10 * TPS);
    expect(us.every((u) => u.aboard === ship.id)).toBe(true); // ei purkua ilman pelaajaa
    expect(a.own(ship)?.duty).toBeUndefined();
    a.command({ unitIds: [ship.id], kind: 'unload', points: [{ x: 45.5, y: 20.5 }] });
    a.until(() => us.every((u) => u.aboard === 0), 60 * TPS);
    a.until(() => us.every((u) => gap(u, TARGET) < 4), 60 * TPS); // jatkavat alkuperäistä käskyään
  }, 120_000);

  // ---- Tila paneelissa ----

  it('noutorannassa odottava lautta näkyy odottavan kyytiläisiä, ei liikkuvan', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = squad(a, 2);
    a.command({ unitIds: us.map((u) => u.id), points: [TARGET], ferry: true });
    us[1].stunUntil = a.w.tick + 1000 * TPS;
    expect(a.own(ship)?.duty).toBeUndefined(); // matkalla noutorantaan
    a.until(() => ship.ferry !== null, 60 * TPS);
    a.run(1);
    expect(a.own(ship)?.duty).toBe('riders');
    a.until(() => ship.ferry?.left === true, FERRY_WAIT + 30 * TPS);
    a.run(1);
    expect(a.own(ship)?.duty).toBeUndefined();
  }, 120_000);
});

// ---- Purku kotisaaren rannassa vie aikaa (KORJAUSOHJEET M) ----

describe('ruuman purku: tulot vasta kävelyajan päästä', () => {
  const SHORE: Vec = { x: 33.5, y: 20.5 }; // kotisaaren A rannassa (maa x <= 30)
  /** Kuljetus, jonka ruumassa on puuta kotisaaren rannassa. Palauttaa tikit, joiden päästä puu kirjattiin. */
  function unloadTicks(a: Arena): number {
    const ship = a.put(0, 'transportShip', SHORE.x, SHORE.y), wood = a.me.wood;
    ship.loads = { gold: 0, wood: 25 };
    a.until(() => ship.loads?.unload !== undefined, 2 * TPS);
    const start = a.w.tick;
    expect(a.me.wood).toBe(wood); // ei heti rannassa
    a.run(1);
    expect(dutyOf(ship)).toBe('unload');
    a.until(() => a.me.wood === wood + 25, 30 * TPS);
    expect(ship.loads).toBeNull();
    return a.w.tick - start;
  }

  it('kuormat kirjataan vasta, kun työläinen olisi kävellyt rannasta varastoon, ja kaukainen varasto hidastaa', () => {
    const far = setup(); // päärakennus 14..16: noin 17 ruudun kävely
    const slow = unloadTicks(far);
    expect(slow).toBeGreaterThanOrEqual(Math.floor(17 / STATS.worker.speed));
    const near = setup();
    near.raise('lumberMill', 27, 19); // saha rannan tuntumassa
    const quick = unloadTicks(near);
    expect(quick).toBeGreaterThan(0);
    expect(quick).toBeLessThan(slow / 2);
  }, 120_000);

  it('käsky keskeyttää purun: kuormat jäävät ruumaan, ja purku alkaa alusta seuraavassa rannassa', () => {
    const a = setup();
    const ship = a.put(0, 'transportShip', SHORE.x, SHORE.y), wood = a.me.wood;
    a.run(1);
    ship.loads = { gold: 0, wood: 25 };
    a.until(() => ship.loads?.unload !== undefined, 2 * TPS);
    const until = ship.loads!.unload!.until;
    a.command({ unitIds: [ship.id], points: [{ x: 40.5, y: 50.5 }] });
    a.until(() => ship.current !== null, 60 * TPS);
    expect(ship.loads?.unload).toBeUndefined();
    a.until(() => a.w.tick > until + TPS, 60 * TPS);
    expect(a.me.wood).toBe(wood);
    expect(ship.loads).toMatchObject({ gold: 0, wood: 25 });
  }, 120_000);

  it('varasto tuhoutuu purun aikana: purku siirtyy seuraavaan varastoon, tai kuormat jäävät ruumaan', () => {
    const a = setup();
    const mill = a.raise('lumberMill', 27, 19);
    const ship = a.put(0, 'transportShip', SHORE.x, SHORE.y), wood = a.me.wood;
    ship.loads = { gold: 0, wood: 25 };
    a.until(() => ship.loads?.unload !== undefined, 2 * TPS);
    const first = ship.loads!.unload!.until;
    mill.hp = 0; a.w.buildings = a.w.buildings.filter((b) => b !== mill);
    a.until(() => a.w.tick > first + TPS, 10 * TPS); // joutilas kuljetus tarkistaa purun kerran sekunnissa
    expect(a.me.wood).toBe(wood); // saha ehti tuhoutua: kävely jatkuu päärakennukseen
    expect(ship.loads?.unload?.until).toBeGreaterThan(first);
    a.until(() => a.me.wood === wood + 25, 30 * TPS);

    const b = arena('true', isles, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false, main: false });
    const k = b.me.king; k.x = 26.5; k.y = 16.5; k.post = { x: k.x, y: k.y };
    const only = b.raise('lumberMill', 27, 19), boat = b.put(0, 'transportShip', SHORE.x, SHORE.y), wood2 = b.me.wood;
    boat.loads = { gold: 0, wood: 25 };
    b.until(() => boat.loads?.unload !== undefined, 2 * TPS);
    only.hp = 0; b.w.buildings = b.w.buildings.filter((x) => x !== only);
    b.run(10 * TPS);
    expect(b.me.wood).toBe(wood2);
    expect(boat.loads).toEqual({ gold: 0, wood: 25 }); // ei varastoa: kuormat jäävät ruumaan
  }, 120_000);
});
