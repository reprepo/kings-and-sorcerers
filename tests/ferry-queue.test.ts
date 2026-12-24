// Jonoon lisätty käsky (Shift) toiselle saarelle kutsuu lautan samoin kuin tavallinen käsky (käyttäjän päätös 24.12.).
// Ennen joukot jäivät jonon lopussa rantaan, ja loki sanoi reitin olevan poikki.
import { describe, expect, it } from 'vitest';
import { T, TPS, idx, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

const B = { x: 67.5, y: 35.5 }, C = { x: 67.5, y: 66.5 }, FAR = { x: 10.5, y: 32.5 }, NEAR = { x: 24.5, y: 28.5 };
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const home = x >= 4 && x <= 28 && y >= 4 && y <= 36, b = x >= 60 && x <= 74 && y >= 30 && y <= 40, c = x >= 60 && x <= 74 && y >= 60 && y <= 72;
    t[idx(x, y)] = home || b || c ? T.GRASS : T.WATER;
  }
};
function stage(ships = 1): { a: Arena; us: Unit[]; ids: number[] } {
  const a = arena('true', isles, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false }), k = a.me.king;
  k.x = k.post.x = 22.5; k.y = k.post.y = 20.5; a.run(2);
  for (let i = 0; i < 4; i++) a.put(0, 'messenger', 21.5, 17.5 + i);
  for (let i = 0; i < ships; i++) a.put(0, 'transportShip', 31.5, 18.5 + 4 * i);
  const us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 24.5, 19.5 + i)); a.run(2);
  return { a, us, ids: us.map((u) => u.id) };
}
const said = (a: Arena, k: string): number => a.b.log.filter((l) => l.msg?.k === k).length;
const near = (us: Unit[], p: Vec, r = 6): boolean => us.every((u) => !u.dead && !u.aboard && Math.hypot(u.x - p.x, u.y - p.y) < r);

describe('Shift-käsky toiselle saarelle', () => {
  it('joutilaat joukot: lautta tulee heti kuten tavallisella käskyllä', () => {
    const { a, us, ids } = stage();
    a.command({ unitIds: ids, points: [B], append: true, ferry: true }); a.run(5);
    expect([said(a, 'ferryComing'), said(a, 'noFreeCarrier')]).toEqual([1, 0]);
    a.until(() => near(us, B), 200 * TPS);
  });
  it('ensin kävely kotisaarella, sitten toiselle saarelle: aiempi käsky tehdään loppuun ja lautta odottaa', () => {
    const { a, us, ids } = stage();
    a.command({ unitIds: ids, points: [FAR], ferry: true });
    a.command({ unitIds: ids, points: [NEAR], append: true, ferry: true });
    a.command({ unitIds: ids, points: [B], append: true, ferry: true });
    expect(said(a, 'ferryComing')).toBe(1);
    a.until(() => near(us, FAR), 90 * TPS);
    a.until(() => near(us, B), 300 * TPS);
    expect(said(a, 'pathBlocked')).toBe(0);
  });
  it('kaksi saarta peräkkäin yhdellä laivalla: sama lautta vie ensin saarelle B ja sitten saarelle C', () => {
    const { a, us, ids } = stage();
    a.command({ unitIds: ids, points: [B], ferry: true });
    a.command({ unitIds: ids, points: [C], append: true, ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(0);
    a.until(() => near(us, B, 9), 200 * TPS);
    a.until(() => near(us, C), 400 * TPS);
    expect(said(a, 'pathBlocked')).toBe(0);
  });
  it('vapaata laivaa ei ole: siitä kerrotaan, ja aiempi käsky tehdään silti', () => {
    const { a, us, ids } = stage(0);
    a.command({ unitIds: ids, points: [FAR], ferry: true });
    a.command({ unitIds: ids, points: [B], append: true, ferry: true }); a.run(5);
    expect([said(a, 'ferryComing'), said(a, 'noFreeCarrier')]).toEqual([0, 1]);
    a.until(() => near(us, FAR), 90 * TPS);
  });
  it('uusi tavallinen käsky korvaa jonon: joukot jäävät kotiin ja tyhjä lautta palaa', () => {
    const { a, us, ids } = stage(); const ship = a.w.units.find((u) => u.kind === 'transportShip')!, berth = { x: ship.x, y: ship.y };
    a.command({ unitIds: ids, points: [FAR], ferry: true });
    a.command({ unitIds: ids, points: [B], append: true, ferry: true }); a.run(3 * TPS);
    a.command({ unitIds: ids, points: [NEAR], ferry: true });
    a.run(120 * TPS);
    expect(near(us, NEAR)).toBe(true);
    expect([ship.cargo.length, Math.hypot(ship.x - berth.x, ship.y - berth.y) < 4]).toEqual([0, true]);
  });
  it('jonoon lisätty käsky samalla saarella ei kutsu lauttaa', () => {
    const { a, us, ids } = stage();
    a.command({ unitIds: ids, points: [FAR], ferry: true });
    a.command({ unitIds: ids, points: [NEAR], append: true, ferry: true }); a.run(5);
    expect(said(a, 'ferryComing')).toBe(0);
    a.until(() => near(us, FAR), 90 * TPS); a.until(() => near(us, NEAR), 90 * TPS);
  });
  it('laiva on itse mukana valinnassa: se vie joukot saarelta toiselle eikä lähde tyhjänä edeltä', () => {
    const { a, us, ids } = stage(), ship = a.w.units.find((u) => u.kind === 'transportShip')!, all = [...ids, ship.id];
    a.command({ unitIds: all, points: [B], append: true, ferry: true });
    a.command({ unitIds: all, points: [C], append: true, ferry: true });
    a.command({ unitIds: all, points: [NEAR], append: true, ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(0);
    a.until(() => near(us, B, 9), 200 * TPS); a.until(() => near(us, C, 9), 400 * TPS); a.until(() => near(us, NEAR), 500 * TPS);
  });
  // Testaajan löytö 24.12.: laivan oma liikekäsky kotisaaren kohtaan vei sen pois vapaista, ja se lähti saarelle tyhjänä.
  for (const [name, first] of [['jonossa', true], ['tavallisena klikkauksena', false]] as const) it(`laiva on itse mukana valinnassa ja ensimmäinen kohta on kotisaarella (${name}): laiva odottaa joukkoja ja vie ne`, () => {
    const { a, us, ids } = stage(), ship = a.w.units.find((u) => u.kind === 'transportShip')!, all = [...ids, ship.id];
    a.command({ unitIds: all, points: [FAR], append: first, ferry: true }); if (!first) a.run(10);
    a.command({ unitIds: all, points: [B], append: true, ferry: true });
    a.command({ unitIds: all, points: [C], append: true, ferry: true });
    expect([said(a, 'ferryComing') > 0, said(a, 'noFreeCarrier')]).toEqual([true, 0]);
    a.until(() => near(us, FAR, 9), 90 * TPS); a.until(() => near(us, B, 9), 400 * TPS); a.until(() => near(us, C, 9), 400 * TPS);
  });
  it('valittu laiva on yhteyden ulkopuolella omalla matkallaan: joukot haetaan silti', () => {
    const { a, us, ids } = stage(), ship = a.w.units.find((u) => u.kind === 'transportShip')!, all = [...ids, ship.id];
    a.command({ unitIds: [ship.id], points: [{ x: 50.5, y: 50.5 }], ferry: true });
    a.until(() => !a.b.ghosts.get(ship.id)!.live, 120 * TPS);
    a.command({ unitIds: all, points: [FAR], append: true, ferry: true });
    a.command({ unitIds: all, points: [B], append: true, ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(0);
    a.until(() => near(us, B, 9), 900 * TPS);
  });
  it('partioiva laiva valinnassa ei lähde lautaksi: siitä kerrotaan', () => {
    const { a, ids } = stage(), ship = a.w.units.find((u) => u.kind === 'transportShip')!, all = [...ids, ship.id];
    a.command({ unitIds: [ship.id], points: [{ x: 45.5, y: 20.5 }], patrol: true, ferry: true }); a.run(5);
    a.command({ unitIds: all, points: [B], append: true, ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(1);
  });
  for (const pick of ['joukot', 'laiva'] as const) it(`lautta on merellä yhteyden ulkopuolella, ja valittuna on ${pick}: sama lautta jatkaa seuraavalle saarelle`, () => {
    const { a, us, ids } = stage(), ship = a.w.units.find((u) => u.kind === 'transportShip')!;
    a.command({ unitIds: ids, points: [B], ferry: true });
    a.until(() => ship.cargo.length === 3 && !a.b.ghosts.get(ship.id)!.live, 120 * TPS);
    a.command({ unitIds: pick === 'laiva' ? [ship.id] : ids, points: [C], append: true, ferry: true }); a.run(2);
    expect(said(a, 'noFreeCarrier')).toBe(0);
    a.until(() => near(us, C), 600 * TPS);
  });
  it('yksi klikkaus kahtena käskynä: kaikki pääsevät samalla lautalla, eikä puuttuvasta lautasta ilmoiteta', () => {
    const { a, us, ids } = stage(), [one, ...rest] = ids as [number, ...number[]];
    a.command({ unitIds: ids, points: [FAR], ferry: true });
    a.command({ unitIds: [one], points: [B], append: true, ferry: true });
    a.command({ unitIds: rest, points: [B], append: true, ferry: true });
    expect([said(a, 'ferryComing'), said(a, 'noFreeCarrier')]).toEqual([1, 0]);
    a.until(() => near(us, FAR), 90 * TPS); a.until(() => near(us, B), 300 * TPS);
  });
  // Testaajan löytö 24.12.: lautta kiersi perutun jonon kaikki saaret tyhjänä, ilmoitti joka rannassa palaavansa ja jäi viimeiselle saarelle.
  for (const when of ['kotona', 'saarella B'] as const) it(`kolmen saaren jono perutaan, kun joukot ovat ${when}: tyhjä lautta palaa suoraan lähtöpaikkaansa ja ilmoittaa kerran`, () => {
    const { a, us, ids } = stage(), ship = a.w.units.find((u) => u.kind === 'transportShip')!, berth = { x: ship.x, y: ship.y };
    a.command({ unitIds: ids, points: [B], ferry: true });
    a.command({ unitIds: ids, points: [C], append: true, ferry: true });
    a.command({ unitIds: ids, points: [NEAR], append: true, ferry: true });
    if (when === 'saarella B') a.until(() => us.every((u) => !u.aboard && u.x > 55), 200 * TPS); else a.run(5);
    if (when === 'saarella B') { const k = a.me.king; k.x = k.post.x = 64.5; k.y = k.post.y = 35.5; a.run(2); } // yhteys joukkoihin ja lauttaan
    const at = { x: us[0]!.x, y: us[0]!.y }, trips: Vec[] = [];
    a.command({ unitIds: ids, points: [at], ferry: true });
    for (let i = 0; i < 300; i++) { a.run(TPS); trips.push({ x: ship.x, y: ship.y }); }
    expect(said(a, 'ferryEmpty')).toBe(1);
    expect(ship.queue.length).toBe(0);
    expect(Math.hypot(ship.x - berth.x, ship.y - berth.y)).toBeLessThan(4);
    expect(trips.some((p) => Math.hypot(p.x - C.x, p.y - C.y) < 14)).toBe(false);
    expect(near(us, at)).toBe(true);
  });
  it('osa joukoista jatkaa jonoa: lautta ei hylkää heidän matkojaan', () => {
    const { a, us, ids } = stage();
    a.command({ unitIds: ids, points: [B], ferry: true });
    a.command({ unitIds: ids, points: [C], append: true, ferry: true });
    a.run(5); a.command({ unitIds: [ids[0]!], points: [NEAR], ferry: true });
    a.until(() => near(us.slice(1), C), 500 * TPS); expect(near(us.slice(0, 1), NEAR)).toBe(true);
  });
  // Katselmuksen löytö 24.12.: laiva lähti saarelta B vajaana, kun osa sen seuraavista matkustajista oli vielä toisen laivan kyydissä.
  for (const picked of [true, false]) it(`joukko tarvitsee kaksi laivaa (${picked ? 'laivat valittuina' : 'vain joukot valittuina'}): kukaan ei jää välisaarelle`, () => {
    const { a, us } = stage(2);
    for (let i = 0; i < 9; i++) us.push(a.put(0, 'swordsman', 20.5 + (i % 3), 23.5 + Math.floor(i / 3)));
    a.run(2);
    const all = [...us, ...(picked ? a.w.units.filter((u) => u.kind === 'transportShip') : [])].map((u) => u.id);
    for (const p of [FAR, B, C]) a.command({ unitIds: all, points: [p], append: true, ferry: true });
    expect(said(a, 'noFreeCarrier')).toBe(0);
    a.until(() => near(us, C, 9), 900 * TPS);
  });
});
