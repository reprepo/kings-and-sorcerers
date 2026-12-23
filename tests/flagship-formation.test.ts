// Lippulaiva on laivaston keskellä sekä vedetyllä viivalla että yhteen kohtaan käskettäessä (käyttäjän pyyntö 23.12.2026),
// ja laivasto kulkee sen vauhtia.
import { describe, expect, it } from 'vitest';
import { FLAGSHIP } from '../src/sim/data';
import { formationTargets, type FormationUnit } from '../src/sim/formation';
import { orderTargets, shipsApart } from '../src/sim/orders';
import { MAP_SIZE, T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import { arena, gap, type Arena } from './arena';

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

describe('laivasto kulkee lippulaivan vauhtia (käyttäjän päätös 23.12.2026)', () => {
  const SEA = { mapKind: 'archipelago', seasons: false, dayNight: false } as const;
  /** Merta x = 25..75, muu maata. Radio vie käskyt heti. */
  const open = (): Arena => {
    const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 25; x <= 75; x++) t[idx(x, y)] = T.WATER; }, undefined, SEA);
    a.raise('futuristicTech', 4, 4, 0);
    return a;
  };
  const KINDS = ['fighterShip', 'battleship', 'fighterShip', 'antiAirShip', 'transportShip', 'battleship'] as const;

  it('lippulaiva on keskellä koko matkan, ja muut pysyvät bonuksen piirissä', () => {
    const a = open(), ships = KINDS.map((k, i) => a.put(0, k, 44.5 + (i % 3) * 4, i < 3 ? 12.5 : 18.5)), flag = a.put(0, 'flagship', 48.5, 15.5);
    a.run(2);
    a.command({ unitIds: [...ships, flag].map((u) => u.id), kind: 'move', points: [p(48.5, 75.5)] });
    a.run(15 * TPS); // muodostelma järjestyy
    let steps = 0;
    while (flag.active && steps++ < 120 * TPS) {
      a.run(1);
      const mid = { x: ships.reduce((q, u) => q + u.x, 0) / ships.length, y: ships.reduce((q, u) => q + u.y, 0) / ships.length };
      expect(gap(flag, mid)).toBeLessThan(2.5);
      for (const u of ships) expect(gap(u, flag)).toBeLessThanOrEqual(FLAGSHIP.aura + 1);
    }
    expect(steps).toBeGreaterThan(50 * TPS);
    expect(gap(flag, p(48.5, 75.5))).toBeLessThan(1);
  });

  it('edellä oleva odottaa ja jäänyt ottaa paikkansa kiinni', () => {
    const a = open(), ahead = a.put(0, 'fighterShip', 48.5, 25.5), behind = a.put(0, 'fighterShip', 48.5, 5.5), flag = a.put(0, 'flagship', 48.5, 15.5);
    a.run(2);
    a.command({ unitIds: [ahead.id, behind.id, flag.id], kind: 'move', points: [p(48.5, 75.5)] });
    a.run(5 * TPS);
    expect(ahead.y).toBeLessThan(26); // odottaa paikallaan
    a.run(25 * TPS);
    expect(gap(ahead, flag)).toBeLessThan(6);
    expect(gap(behind, flag)).toBeLessThan(6);
  });

  it('omalla käskyllä lähtenyt laiva, maajoukot ja lentävät eivät odota', () => {
    const a = open(), flag = a.put(0, 'flagship', 48.5, 15.5), own = a.put(0, 'fighterShip', 44.5, 15.5), mate = a.put(0, 'fighterShip', 52.5, 15.5);
    const flier = a.put(0, 'fighter', 50.5, 12.5), sword = a.put(0, 'swordsman', 20.5, 15.5), other = a.put(0, 'swordsman', 15.5, 15.5);
    a.run(2);
    a.command({ unitIds: [flag.id, mate.id, flier.id, sword.id], kind: 'move', points: [p(48.5, 70.5)] });
    a.command({ unitIds: [own.id], kind: 'move', points: [p(40.5, 70.5)] });
    a.command({ unitIds: [other.id], kind: 'move', points: [p(15.5, 70.5)] });
    a.run(15 * TPS);
    expect(own.y - mate.y).toBeGreaterThan(20);
    expect(flier.y - mate.y).toBeGreaterThan(5);
    expect(Math.abs(mate.y - flag.y)).toBeLessThan(4);
    expect(sword.y - 15.5).toBeGreaterThan((other.y - 15.5) * 0.6);
  });

  it('muut jatkavat omaa vauhtiaan, kun lippulaiva uppoaa kesken matkan', () => {
    const a = open(), ship = a.put(0, 'fighterShip', 45.5, 15.5), mate = a.put(0, 'fighterShip', 51.5, 15.5), flag = a.put(0, 'flagship', 48.5, 15.5);
    a.run(2);
    a.command({ unitIds: [ship.id, mate.id, flag.id], kind: 'move', points: [p(48.5, 75.5)] });
    a.run(10 * TPS);
    const slow = ship.y;
    flag.hp = 0; flag.dead = true;
    a.run(10 * TPS);
    expect(ship.y - slow).toBeGreaterThan(2 * (slow - 15.5));
    a.until(() => ship.active === null && mate.active === null, 60 * TPS);
  });

  it('saaren kiertävä laivasto pääsee perille', () => {
    const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 25; x <= 75; x++) if (!(x >= 38 && x <= 60 && y >= 35 && y <= 50)) t[idx(x, y)] = T.WATER; }, undefined, SEA);
    a.raise('futuristicTech', 4, 4, 0);
    const ships = KINDS.map((k, i) => a.put(0, k, 44.5 + (i % 3) * 4, i < 3 ? 12.5 : 18.5)), flag = a.put(0, 'flagship', 48.5, 15.5);
    a.run(2);
    a.command({ unitIds: [...ships, flag].map((u) => u.id), kind: 'attack', points: [p(48.5, 72.5)] });
    a.until(() => gap(flag, p(48.5, 72.5)) < 2 && ships.every((u) => gap(u, flag) < FLAGSHIP.aura + 1), 180 * TPS);
  });
});
