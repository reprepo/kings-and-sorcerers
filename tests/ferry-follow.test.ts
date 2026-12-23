// Autolautta seuraamiskäskyllä: laiva hakee joukot myös toisella saarella olevan oman joukon luo. Seurattava voi liikkua, nousta itse
// laivaan tai kaatua matkan aikana. Lisäksi itse valittu laiva: uusi klikkaus kesken matkan ja liikkeellä oleva laiva.
import { describe, expect, it } from 'vitest';
import { T, TPS, idx, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

// Saari A (oma) x 4..30, saari B x 46..80 (salmi 31..45), saari C etelässä. Metsä saarella B.
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const a = x >= 4 && x <= 30 && y >= 4 && y <= 40, b = x >= 46 && x <= 80 && y >= 4 && y <= 40, c = x >= 60 && x <= 92 && y >= 60 && y <= 92;
    t[idx(x, y)] = a || b || c ? T.GRASS : T.WATER;
  }
  for (let y = 34; y <= 37; y++) for (let x = 70; x <= 74; x++) t[idx(x, y)] = T.FOREST;
};
const ON_B: Vec = { x: 56.5, y: 20.5 }, ON_C: Vec = { x: 70.5, y: 70.5 }, TREE: Vec = { x: 71.5, y: 35.5 };

function setup(lie?: (chart: Uint8Array) => void): Arena {
  const a = arena('true', isles, lie, { mapKind: 'archipelago', seasons: false, dayNight: false });
  const k = a.me.king; k.x = 26.5; k.y = 16.5; k.post = { x: k.x, y: k.y };
  a.run(2);
  return a;
}
const squad = (a: Arena, n: number, kind: 'swordsman' | 'worker' = 'swordsman'): Unit[] =>
  Array.from({ length: n }, (_, i) => a.put(0, kind, 22.5 + (i % 4), 18.5 + Math.floor(i / 4)));
const ship = (a: Arena, x = 33.5, y = 16.5): Unit => a.put(0, 'transportShip', x, y);
const ids = (us: Unit[]): number[] => us.map((u) => u.id);
const follow = (a: Arena, us: Unit[], leader: Unit): void => a.command({ unitIds: ids(us), kind: 'follow', targetId: leader.id, ferry: true });
const near = (us: Unit[], to: Vec, r = 5): boolean => us.every((u) => !u.dead && u.aboard === 0 && gap(u, to) < r);
const onA = (us: Unit[]): boolean => us.every((u) => !u.dead && u.aboard === 0 && u.x < 32), onB = (us: Unit[]): boolean => us.every((u) => !u.dead && u.aboard === 0 && u.x > 45 && u.y < 42);
const onC = (us: Unit[]): boolean => us.every((u) => !u.dead && u.aboard === 0 && u.y > 58);
const said = (a: Arena, k: string): boolean => a.b.log.some((l) => l.msg?.k === k);
/** Siirtää seurattavan toiselle saarelle: sen oma matka ei ole kokeen aihe. */
const move = (u: Unit, to: Vec): void => { u.x = u.px = to.x; u.y = u.py = to.y; u.post = { ...to }; u.navTile = -1; };

describe('autolautta seuraamiskäskyllä', () => {
  it('laiva hakee joukot toisella saarella olevan oman joukon luo, ja ne seuraavat sitä siellä', () => {
    const a = setup(), s = ship(a), us = squad(a, 3), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    a.put(0, 'minicommander', 58.5, 21.5); // yhteys saarelle B
    follow(a, us, leader);
    expect(said(a, 'ferryComing')).toBe(true);
    a.until(() => near(us, leader), 180 * TPS);
    a.command({ unitIds: [leader.id], points: [{ x: 74.5, y: 12.5 }] });
    a.until(() => gap(leader, { x: 74.5, y: 12.5 }) < 1 && near(us, leader), 90 * TPS);
    expect(us.every((u) => u.followId === leader.id)).toBe(true);
    expect(s.cargo).toEqual([]);
  }, 120_000);

  it('sama saari: lauttaa ei kutsuta', () => {
    const a = setup(), s = ship(a), us = squad(a, 2), leader = a.put(0, 'swordsman', 10.5, 30.5);
    follow(a, us, leader);
    expect(us.every((u) => u.followId === leader.id)).toBe(true);
    expect(s.current).toBeNull();
  });

  it('seurattava laiva tai lentävä: ei lauttaa eikä ilmoitusta, joukko seuraa kuten ennen', () => {
    for (const kind of ['transportShip', 'airTransport'] as const) {
      const a = setup(), s = ship(a), us = squad(a, 2), leader = a.put(0, kind, kind === 'airTransport' ? 56.5 : 43.5, 20.5);
      follow(a, us, leader);
      expect(us.every((u) => u.followId === leader.id)).toBe(true);
      expect(s.current).toBeNull();
      expect(said(a, 'noFreeCarrier')).toBe(false);
    }
  });

  it('seurattava siirtyy kolmannelle saarelle, kun joukot ovat merellä: lautta kääntyy sen perään', () => {
    const a = setup(), s = ship(a), us = squad(a, 3), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    follow(a, us, leader);
    a.until(() => s.ferry?.left === true, 90 * TPS);
    move(leader, ON_C);
    a.until(() => near(us, leader), 240 * TPS);
    expect(onC(us)).toBe(true);
  }, 120_000);

  it('seurattava tulee joukkojen omalle saarelle ennen lauttaa: joukot eivät lähde, ja lautta palaa', () => {
    const a = setup(), s = ship(a, 33.5, 38.5), us = squad(a, 3), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    follow(a, us, leader);
    a.run(TPS);
    move(leader, { x: 12.5, y: 30.5 });
    a.until(() => near(us, leader), 60 * TPS);
    a.until(() => !s.current && !s.active, 120 * TPS);
    expect(s.cargo).toEqual([]);
    expect(gap(s, { x: 33.5, y: 38.5 })).toBeLessThan(3);
  }, 120_000);

  it('seurattava tulee joukkojen omalle saarelle, kun ne ovat merellä: lautta tuo ne takaisin', () => {
    const a = setup(), s = ship(a), us = squad(a, 3), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    follow(a, us, leader);
    a.until(() => s.ferry?.left === true && s.x > 36, 90 * TPS);
    move(leader, { x: 12.5, y: 30.5 });
    a.until(() => near(us, leader), 180 * TPS);
    expect(onA(us)).toBe(true);
  }, 120_000);

  it('seurattava nousee itse lauttaan ja lähtee kolmannelle saarelle: joukot viedään sinne', () => {
    const a = setup(), s = ship(a), other = ship(a, 60.5, 45.5), us = squad(a, 3), leader = a.put(0, 'swordsman', ON_B.x, 36.5);
    a.put(0, 'minicommander', 58.5, 38.5); // yhteys saarelle B
    a.run(2);
    follow(a, us, leader);
    a.until(() => us.every((u) => u.aboard === s.id), 90 * TPS);
    a.command({ unitIds: [leader.id], points: [ON_C], ferry: true });
    expect(other.current).not.toBeNull();
    a.until(() => onC([leader]) && near(us, leader), 300 * TPS);
  }, 120_000);

  it('seurattava odottaa rannassa omaa lauttaansa toiselle saarelle: seuraajat viedään sinne toisella laivalla', () => {
    const a = setup(), us = squad(a, 2), leader = a.put(0, 'swordsman', 20.5, 20.5);
    ship(a); ship(a, 33.5, 24.5);
    a.command({ unitIds: [leader.id], points: [ON_B], ferry: true });
    a.run(TPS);
    follow(a, us, leader);
    a.until(() => onB([leader]) && near(us, leader), 240 * TPS);
  }, 120_000);

  it('seurattava kaatuu omistajan nähden ennen lauttaa: joukot jäävät kotiin, eikä lautta jää odottamaan', () => {
    const a = setup(), s = ship(a, 33.5, 38.5), us = squad(a, 2), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    follow(a, us, leader);
    a.run(TPS);
    leader.dead = true; a.b.ghosts.delete(leader.id);
    a.until(() => us.every((u) => !u.current && u.followId === 0), 10 * TPS);
    a.until(() => !s.current && !s.active, 120 * TPS);
    expect(onA(us)).toBe(true);
  }, 120_000);

  it('seurattava kaatuu matkan aikana: joukot lasketaan maihin, eivätkä ne jää laivaan', () => {
    const a = setup(), s = ship(a), us = squad(a, 2), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    follow(a, us, leader);
    a.until(() => s.ferry?.left === true, 90 * TPS);
    leader.hp = 0; leader.dead = true;
    a.until(() => onB(us), 120 * TPS);
    a.until(() => us.every((u) => u.followId === 0 && !u.goal), 90 * TPS);
    expect(s.cargo).toEqual([]);
  }, 120_000);

  it('ilman vapaata laivaa pelaaja kuulee siitä, ja joukot seuraavat kuten ennen', () => {
    const a = setup(), us = squad(a, 2), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    follow(a, us, leader);
    expect(said(a, 'noFreeCarrier')).toBe(true);
    expect(us.every((u) => u.followId === leader.id)).toBe(true);
  });

  it('ilmakuljetus hakee seuraajat, ja se kääntyy seurattavan perään', () => {
    const a = setup(), s = a.put(0, 'airTransport', 26.5, 26.5), us = squad(a, 2), leader = a.put(0, 'swordsman', ON_B.x, ON_B.y);
    follow(a, us, leader);
    a.until(() => s.ferry?.left === true, 90 * TPS);
    move(leader, ON_C);
    a.until(() => near(us, leader), 180 * TPS);
  }, 120_000);
});

describe('itse valittu laiva', () => {
  it('uusi klikkaus samaan paikkaan, kun kaikki ovat kyydissä: matka jatkuu ja joukot pääsevät maihin', () => {
    const a = setup(), s = ship(a), us = squad(a, 3);
    a.command({ unitIds: ids(us), points: [ON_B], ferry: true });
    a.until(() => s.cargo.length === 3, 90 * TPS);
    a.command({ unitIds: [s.id], points: [ON_B], ferry: true });
    a.until(() => near(us, ON_B), 120 * TPS);
  }, 120_000);

  it('uusi klikkaus toiselle saarelle vie kyydissä olevat sinne', () => {
    const a = setup(), s = ship(a), us = squad(a, 3);
    a.command({ unitIds: ids(us), points: [ON_B], ferry: true });
    a.until(() => s.cargo.length === 3, 90 * TPS);
    a.command({ unitIds: [s.id], points: [ON_C], ferry: true });
    a.until(() => near(us, ON_C), 240 * TPS);
  }, 120_000);

  it('työhön menossa olevat jatkavat työtään, kun klikataan samaa paikkaa uudestaan', () => {
    const a = setup(), s = ship(a), us = squad(a, 2, 'worker');
    a.command({ unitIds: ids(us), kind: 'gather', points: [TREE], ferry: true });
    a.until(() => s.cargo.length === 2, 90 * TPS);
    a.command({ unitIds: [s.id], points: [TREE], ferry: true });
    a.until(() => onB(us) && us.every((u) => u.gather !== null), 180 * TPS);
  }, 120_000);

  it('osa kyydissä ja osa rannassa: klikkaus kolmannelle saarelle vie kaikki sinne', () => {
    const a = setup(), s = ship(a), us = squad(a, 3);
    a.command({ unitIds: [...ids(us), s.id], points: [ON_B], ferry: true });
    us[2].stunUntil = a.w.tick + 15 * TPS;
    a.until(() => s.cargo.length === 2, 90 * TPS);
    a.command({ unitIds: [us[2].id, s.id], points: [ON_C], ferry: true });
    a.until(() => near(us, ON_C), 300 * TPS);
  }, 120_000);

  it('klikkaus merelle vie laivan sinne lasteineen, eikä käsin lastattu laiva pura itse', () => {
    const a = setup(), s = ship(a), us = squad(a, 2);
    a.command({ unitIds: ids(us), points: [ON_B], ferry: true });
    a.until(() => s.cargo.length === 2, 90 * TPS);
    a.command({ unitIds: [s.id], points: [{ x: 38.5, y: 60.5 }], ferry: true });
    a.until(() => gap(s, { x: 38.5, y: 60.5 }) < 2, 90 * TPS);
    expect(s.cargo.length).toBe(2);
    a.command({ unitIds: [s.id], points: [ON_C], ferry: true });
    a.until(() => !s.active && !s.goal, 120 * TPS);
    a.run(5 * TPS);
    expect(s.cargo.length).toBe(2);
  }, 120_000);

  it('liikkeellä oleva tyhjä laiva hakee samassa klikkauksessa valitut joukot', () => {
    const a = setup(), s = ship(a), us = squad(a, 3);
    a.command({ unitIds: [s.id], points: [{ x: 38.5, y: 60.5 }] });
    a.run(3 * TPS);
    expect(s.active).not.toBeNull();
    a.command({ unitIds: [...ids(us), s.id], points: [ON_B], ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(false);
    a.until(() => near(us, ON_B), 240 * TPS);
  }, 120_000);

  it('liikkeellä oleva laiva, joka ei ole valittuna, jatkaa omaa matkaansa', () => {
    const a = setup(), s = ship(a), us = squad(a, 2);
    a.command({ unitIds: [s.id], points: [{ x: 38.5, y: 60.5 }] });
    a.run(TPS);
    a.command({ unitIds: ids(us), points: [ON_B], ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(true);
    a.until(() => gap(s, { x: 38.5, y: 60.5 }) < 2, 90 * TPS);
  }, 120_000);

  it('klikkaus sumuun: laiva menee sinne lasteineen, eivätkä matkustajat jää vanhalle saarelle', () => {
    const fog = (chart: Uint8Array): void => { for (let y = 55; y < 96; y++) for (let x = 0; x < 58; x++) chart[idx(x, y)] = T.UNKNOWN; };
    const a = setup(fog), s = ship(a), us = squad(a, 3), at: Vec = { x: 40.5, y: 70.5 };
    a.command({ unitIds: ids(us), points: [ON_B], ferry: true });
    a.until(() => s.cargo.length === 3, 90 * TPS);
    a.command({ unitIds: [s.id], points: [at], ferry: true });
    a.until(() => gap(s, at) < 3, 120 * TPS);
    expect(s.cargo.length).toBe(3);
  }, 120_000);

  it.each([[true, 2], [false, 2], [true, 1]])('kaukainen lautta: uusi klikkaus vie kyydissä olevat uudelle saarelle (laiva valittuna: %s, viestinviejiä %i)', (own, couriers) => {
    const a = setup(), s = ship(a), us = squad(a, 3);
    a.command({ unitIds: ids(us), points: [ON_C], ferry: true });
    a.until(() => s.cargo.length === 3 && !a.b.ghosts.get(s.id)!.live, 90 * TPS);
    for (let i = 0; i < couriers; i++) a.put(0, 'messenger', 27.5, 17.5 + i);
    a.command({ unitIds: own ? [s.id] : ids(us), points: [ON_B], ferry: true });
    a.until(() => onB(us), 240 * TPS);
    if (couriers > 1) a.until(() => near(us, ON_B), 60 * TPS);
  }, 120_000);

  it('kaukainen käsin purkamaan lähetetty laiva: uusi klikkaus on pelkkä laivan liikekäsky', () => {
    const a = setup(), s = ship(a), us = squad(a, 2);
    a.command({ unitIds: ids(us), kind: 'board', targetId: s.id });
    a.until(() => s.cargo.length === 2, 90 * TPS);
    a.command({ unitIds: [s.id], kind: 'unload', points: [ON_C] });
    a.until(() => !a.b.ghosts.get(s.id)!.live, 90 * TPS);
    a.put(0, 'messenger', 27.5, 17.5); a.put(0, 'messenger', 27.5, 18.5);
    a.command({ unitIds: [s.id], points: [ON_B], ferry: true });
    expect(a.b.pending.map((p) => [p.unitIds, p.order.steps.map((o) => o.kind)])).toEqual([[[s.id], ['move']]]);
  }, 120_000);

  /** Lautta on viemässä kolmea joukkoa saarelle C ja melkein perillä: käsky saarelle B tavoittaa sen vasta purun jälkeen. */
  const late = (kind: 'swordsman' | 'worker', couriers: number, lie?: (chart: Uint8Array) => void): { a: Arena; s: Unit; us: Unit[] } => {
    const a = setup(lie), s = ship(a), us = squad(a, 3, kind);
    a.command({ unitIds: ids(us), points: [ON_C], ferry: true });
    a.until(() => s.cargo.length === 3, 90 * TPS);
    a.until(() => gap(s, ON_C) < 14 || s.cargo.length < 3, 90 * TPS);
    expect(s.cargo.length).toBe(3);
    for (let i = 0; i < couriers; i++) a.put(0, 'messenger', 27.5, 17.5 + i);
    return { a, s, us };
  };

  it.each([['laiva', 1], ['laiva', 2], ['joukot', 2], ['molemmat', 2]] as const)('kaukainen lautta ehtii purkaa ennen uutta käskyä: se hakee joukot takaisin kyytiin ja vie ne uudelle saarelle (valittuna %s, viestinviejiä %i)', (who, couriers) => {
    const { a, s, us } = late('swordsman', couriers);
    a.command({ unitIds: who === 'laiva' ? [s.id] : who === 'joukot' ? ids(us) : [s.id, ...ids(us)], points: [ON_B], ferry: true });
    for (const p of a.b.pending) expect(new Set(p.unitIds).size).toBe(p.unitIds.length); // sama joukko on kirjeessä vain kerran
    a.until(() => onC(us), 60 * TPS); // vanha käsky ehti ensin
    a.until(() => onB(us) && near(us, ON_B), 180 * TPS);
  }, 120_000);

  it('keräämään käsketyt työläiset haetaan samoin, ja ne alkavat kerätä uudella saarella', () => {
    const { a, us } = late('worker', 2);
    a.command({ unitIds: ids(us), kind: 'gather', points: [TREE], ferry: true });
    a.until(() => onC(us), 60 * TPS);
    a.until(() => onB(us) && us.some((u) => u.carrying === 'wood'), 240 * TPS);
  }, 120_000);

  /** Saari B on omistajalle sumua: sen rantaa ei tunneta. */
  const fog = (chart: Uint8Array): void => { for (let y = 0; y < 50; y++) for (let x = 40; x < 96; x++) chart[idx(x, y)] = T.UNKNOWN; };
  it('tuntemattomaan paikkaan käsketty kaukainen lautta hakee maihin ehtineet joukot ruumaan ja menee sinne päin lasteineen', () => {
    const { a, s, us } = late('worker', 1, fog);
    a.command({ unitIds: [s.id], points: [ON_B], ferry: true });
    a.until(() => onC(us), 60 * TPS); // vanha käsky ehti ensin
    a.until(() => s.y < 45, 180 * TPS);
    expect(s.cargo.length).toBe(3);
    a.until(() => gap(s, ON_B) < 14, 90 * TPS);
    expect(s.cargo.length).toBe(3);
  }, 120_000);

  it('tuntemattomaan paikkaan käsketty lautta lähtee ilman joukkoja, jos ne eivät ole enää rannassa', () => {
    const { a, s, us } = late('worker', 1, fog);
    a.command({ unitIds: [s.id], points: [ON_B], ferry: true });
    a.until(() => onC(us), 60 * TPS);
    for (const u of us) { u.dead = true; u.hp = 0; }
    a.until(() => s.y < 45, 180 * TPS);
    expect(s.cargo).toEqual([]);
  }, 120_000);

  it('jos haettavia ei ole, kaukainen lautta jää rantaan eikä aja tyhjänä uudelle saarelle', () => {
    const { a, s, us } = late('swordsman', 1);
    a.command({ unitIds: [s.id], points: [ON_B], ferry: true });
    const [{ order }] = a.b.pending as [Arena['b']['pending'][number]];
    a.until(() => onC(us), 60 * TPS);
    for (const u of us) { u.hp = 0; u.dead = true; }
    a.until(() => s.received.has(order.seq), 120 * TPS);
    a.run(30 * TPS);
    expect(s.y).toBeGreaterThan(50);
    expect(s.current).toBeNull();
  }, 120_000);
});
