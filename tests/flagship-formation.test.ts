// Lippulaiva on laivaston keskellä sekä vedetyllä viivalla että yhteen kohtaan käskettäessä (käyttäjän pyyntö 23.12.2026).
import { describe, expect, it } from 'vitest';
import { FLAGSHIP } from '../src/sim/data';
import { formationTargets, type FormationUnit } from '../src/sim/formation';
import { orderTargets, shipsApart } from '../src/sim/orders';
import { MAP_SIZE, T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import { arena, gap } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
/** Merta kaikkialla, paitsi maata sarakkeissa x < land. */
const sea = (land = 0): Uint8Array => {
  const chart = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(T.WATER);
  for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < land; x++) chart[idx(x, y)] = T.GRASS;
  return chart;
};
const ship = (id: number, kind: UnitKind, x: number, y: number): FormationUnit => ({ id, kind, x, y });
/** Muut laivat vasemmalta oikealle, lippulaiva (id 99) reunassa kohdassa x. */
const fleet = (others: number, flagX: number, y = 45): FormationUnit[] =>
  [ship(99, 'flagship', flagX, y), ...Array.from({ length: others }, (_, i) => ship(i + 1, 'fighterShip', 30 + i * 2, y))];
/** Laivojen numerot vasemmalta oikealle riveittäin, etummainen rivi ensin (viiva on vaakasuora ja laivat tulevat alhaalta). */
function rows(slots: Map<number, Vec>): number[][] {
  const out = new Map<number, [number, number][]>();
  for (const [id, at] of slots) { const y = Math.round(at.y * 10); out.set(y, [...(out.get(y) ?? []), [at.x, id]]); }
  return [...out].sort((a, b) => a[0] - b[0]).map(([, row]) => row.sort((a, b) => a[0] - b[0]).map(([, id]) => id));
}

describe('lippulaiva vedetyllä viivalla', () => {
  const wide = [p(20.5, 30.5), p(60.5, 30.5)];

  it('on parittoman rivin keskimmäinen, tulipa se kummalta reunalta tahansa, ja muut säilyttävät järjestyksensä', () => {
    expect(rows(formationTargets(wide, fleet(6, 10), sea()).slots)).toEqual([[1, 2, 3, 99, 4, 5, 6]]);
    expect(rows(formationTargets(wide, fleet(6, 70), sea()).slots)).toEqual([[1, 2, 3, 99, 4, 5, 6]]);
  });

  it('saa parillisessa rivissä keskimmäisistä paikoista lähemmän', () => {
    expect(rows(formationTargets(wide, fleet(5, 10), sea()).slots)).toEqual([[1, 2, 99, 3, 4, 5]]);
    expect(rows(formationTargets(wide, fleet(5, 70), sea()).slots)).toEqual([[1, 2, 3, 99, 4, 5]]);
  });

  it('on monessa rivissä keskimmäisen rivin keskellä ja lähempänä muita kuin reunapaikalla', () => {
    // 13,2 ruudun viivalle mahtuu viisi laivaa: rivit 5 + 5 + 4 ja 5 + 3.
    const line = [p(30.5, 30.5), p(43.8, 30.5)];
    for (const flagX of [10, 70]) for (const flagY of [32, 60]) {
      const group = [ship(99, 'flagship', flagX, flagY), ...Array.from({ length: 13 }, (_, i) => ship(i + 1, 'fighterShip', 30 + (i % 5) * 3, 45 + Math.floor(i / 5) * 3))];
      const r = rows(formationTargets(line, group, sea()).slots);
      expect(r.map((x) => x.length)).toEqual([5, 5, 4]);
      expect(r[1]![2]).toBe(99);
      const two = rows(formationTargets(line, group.slice(0, 8), sea()).slots);
      expect(two.map((x) => x.length)).toEqual([5, 3]);
      expect(two[0]![2]).toBe(99);
    }
  });

  it('kaksi lippulaivaa ovat keskellä vierekkäin', () => {
    const group = [ship(98, 'flagship', 70, 45), ...fleet(4, 10)];
    expect(rows(formationTargets(wide, group, sea()).slots)).toEqual([[1, 2, 99, 98, 3, 4]]);
  });

  it('valitsee vesipaikkansa ennen muita, kun viivan keskikohta on maalla', () => {
    const chart = sea(40), line = [p(28.5, 30.5), p(50.5, 30.5)]; // keskikohta x = 39,5 on maata
    for (const flagX of [42, 60]) {
      const { slots } = formationTargets(line, [ship(99, 'flagship', flagX, 45), ...Array.from({ length: 6 }, (_, i) => ship(i + 1, 'fighterShip', 42 + i * 2, 45))], chart);
      for (const at of slots.values()) expect(chart[idx(Math.floor(at.x), Math.floor(at.y))]).toBe(T.WATER);
      expect(slots.get(99)).toEqual(p(40.5, 30.5)); // lähin vesiruutu
    }
  });

  it('laivasto ilman lippulaivaa järjestyy kuten ennenkin nykyisen paikkansa mukaan', () => {
    const { slots } = formationTargets(wide, fleet(5, 70).slice(1), sea());
    expect(rows(slots)).toEqual([[1, 2, 3, 4, 5]]);
  });
});

describe('lippulaiva yhteen kohtaan käsketyssä laivastossa', () => {
  const kinds: UnitKind[] = ['battleship', 'fighterShip', 'antiAirShip', 'fighterShip', 'battleship', 'transportShip', 'fighterShip', 'antiAirShip'];
  const group = (flagX: number): FormationUnit[] => [...kinds.map((k, i) => ship(i + 1, k, 30 + i * 2, 60)), ship(99, 'flagship', flagX, 75)];

  it('saa käsketyn kohdan, vaikka se on kauimpana, ja muut asettuvat sen ympärille', () => {
    const goal = p(50.5, 30.5), units = group(80), { slots } = orderTargets([goal], units, sea());
    expect(slots.get(99)).toEqual(goal);
    const others = units.filter((u) => u.id !== 99).map((u) => slots.get(u.id)!);
    // Laivoja on lippulaivan kaikilla puolilla.
    expect(others.some((v) => v.x < goal.x - 1) && others.some((v) => v.x > goal.x + 1) && others.some((v) => v.y < goal.y - 1) && others.some((v) => v.y > goal.y + 1)).toBe(true);
    for (const v of others) expect(gap(v, goal)).toBeLessThanOrEqual(FLAGSHIP.aura); // vahinkobonus kattaa kaikki yhdeksän
    for (const a of units) for (const b of units) if (a.id < b.id) expect(shipsApart(slots.get(a.id)!, a.kind, slots.get(b.id)!, b.kind)).toBe(true);
  });

  it('saa rannalla lähimmän vesipaikan', () => {
    const { slots } = orderTargets([p(38.5, 30.5)], group(80), sea(40));
    expect(slots.get(99)).toEqual(p(40.5, 30.5));
  });

  it('päätyy ottelussa laivaston keskelle', () => {
    const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 30; x <= 70; x++) t[idx(x, y)] = T.WATER; }, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
    a.raise('futuristicTech', 4, 4, 0); // radio: käsky tulee heti
    const ships = (['fighterShip', 'battleship', 'fighterShip', 'antiAirShip', 'fighterShip', 'battleship'] as const).map((k, i) => a.put(0, k, 40.5 + i * 3, 20.5));
    const flag = a.put(0, 'flagship', 62.5, 20.5);
    a.run(2);
    a.command({ unitIds: [...ships, flag].map((u) => u.id), kind: 'move', points: [p(50.5, 50.5)] });
    a.until(() => [...ships, flag].every((u) => u.active === null), 120 * TPS);
    expect(gap(flag, p(50.5, 50.5))).toBeLessThan(1);
    for (const s of ships) expect(gap(s, flag)).toBeLessThanOrEqual(FLAGSHIP.aura + 0.5);
  });
});
