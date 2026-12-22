// Laivojen lyhyt maatykki (SAARISTO_JA_ILMASOTA.md, luku 6): kantama 3, teho, käytös, tulilaivan räjähdys rannassa ja kuljetuslaivan rooli.
import { describe, expect, it } from 'vitest';
import { FIRE_SHIP, SHIPS } from '../src/sim/data';
import { isSea } from '../src/sim/regions';
import { T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import { BUILDING_ARMOR, STATS, armorFactor, isArmed, isSoldier } from '../src/sim/units';
import { looksArmed } from '../src/sim/weapons';
import type { Unit } from '../src/sim/world';
import { recipients } from '../src/ui/logic';
import type { OwnView } from '../src/sim/types';
import { arena, gap, type Arena } from './arena';

/** Salmi x = 45..56 erottaa saaret A (x < 45) ja B (x > 56). */
function sea(t: Uint8Array): void { for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER; }
const isles = (): Arena => {
  const a = arena('true', sea, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
  for (const pl of a.w.players) pl.king.stance = 'dontAttack';
  a.raise('futuristicTech', 4, 4); // kaikki omat tottelevat heti
  return a;
};
const p = (x: number, y: number): Vec => ({ x, y });
const dummy = (a: Arena, kind: UnitKind, x: number, y: number): Unit => {
  const u = a.put(1, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; u.hp = 1e6; return u;
};
const lost = (u: Unit): number => 1e6 - u.hp;
const GUNS = ['fighterShip', 'antiAirShip', 'transportShip'] as const;

describe('lyhyt maatykki', () => {
  it('kaikilla laivoilla paitsi sukellusveneellä sekä aseettomilla miinalaivalla ja tiedustelulaivalla on keino osua maalle', () => {
    for (const k of SHIPS) {
      const { weapon, shore } = STATS[k];
      expect(Boolean(weapon?.hits.includes('ground') || shore?.hits.includes('ground')), k).toBe(k !== 'submarine' && k !== 'minelayer' && k !== 'scoutShip');
    }
    const dps = (k: UnitKind): number => { const g = STATS[k].shore!; return (g.dmgMin + g.dmgMax) / 2 / (g.cooldown / TPS); };
    for (const k of GUNS) expect(STATS[k].shore, k).toMatchObject({ range: 3, building: 0.5, splash: 0, hits: ['ground'] });
    expect([dps('fighterShip'), dps('antiAirShip'), dps('transportShip')]).toEqual([6, 6, 3]);
  });

  it('ampuu itse 3 ruudun päähän, muttei kauemmas, eikä lähde kohteen perään', () => {
    for (const kind of GUNS) for (const [d, hit] of [[2.9, true], [3.4, false]] as const) {
      const a = isles(), ship = a.put(0, kind, 56.5, 40.5), foe = dummy(a, 'swordsman', 56.5 + d, 40.5);
      a.run(5 * TPS);
      expect(lost(foe) > 0, `${kind} ${d}`).toBe(hit);
      expect(gap(ship, p(56.5, 40.5)), kind).toBeLessThan(0.1);
    }
  });

  it('tulitila Älä hyökkää pitää maatykinkin hiljaa', () => {
    const a = isles(), ship = a.put(0, 'transportShip', 56.5, 40.5), foe = dummy(a, 'swordsman', 58.5, 40.5);
    ship.stance = 'dontAttack';
    a.run(5 * TPS);
    expect(lost(foe)).toBe(0);
  });

  it('rakennus kärsii puolella teholla', () => {
    const a = isles(), farm = a.raise('farm', 58, 40, 1), full = farm.hp;
    a.put(0, 'fighterShip', 56.5, 41.5);
    let shots = 0;
    a.run(10 * TPS, () => { shots += a.w.hits.filter((h) => h.kind === 'cannon').length; });
    const one = (full - farm.hp) / shots / armorFactor(BUILDING_ARMOR);
    expect(shots).toBeGreaterThan(4);
    expect(one).toBeGreaterThanOrEqual(4);
    expect(one).toBeLessThanOrEqual(5);
  });

  it('hävittäjälaiva ampuu ensin laivan, vaikka sotilas on lähempänä', () => {
    const a = isles();
    a.put(0, 'fighterShip', 56.5, 40.5);
    const soldier = dummy(a, 'swordsman', 57.5, 40.5), ship = dummy(a, 'fighterShip', 56.5, 44.5);
    a.run(5 * TPS);
    expect(lost(ship)).toBeGreaterThan(0);
    expect(lost(soldier)).toBe(0);
  });
});

describe('hyökkäyskäsky', () => {
  it('ajaa koko ryhmän ampumapaikoille rannan rakennusta vastaan, ja laivat pysyvät vedessä', () => {
    const a = isles(), tower = a.raise('farm', 58, 40, 1);
    tower.hp = tower.maxHp = 1e6;
    const ships = [0, 1, 2, 3, 4].map((i) => a.put(0, 'fighterShip', 47.5, 36.5 + i * 2));
    a.command({ unitIds: ships.map((s) => s.id), kind: 'attack', points: [p(59, 41)], targetId: tower.id });
    a.run(25 * TPS);
    for (const s of ships) {
      expect(s.shoreTarget).toBe(tower.id);
      expect(isSea(a.w.ground[0][idx(Math.floor(s.x), Math.floor(s.y))])).toBe(true);
    }
  });

  it('kuljetuslaivakin hyökkää käskystä', () => {
    const a = isles(), ship = a.put(0, 'transportShip', 49.5, 40.5), foe = dummy(a, 'swordsman', 57.5, 40.5);
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(57.5, 40.5)], targetId: foe.id });
    a.run(10 * TPS);
    expect(lost(foe)).toBeGreaterThan(0);
  });

  it('kaukana sisämaassa olevaan kohteeseen käsky päättyy eikä laiva jää jumiin', () => {
    const a = isles(), ship = a.put(0, 'fighterShip', 52.5, 40.5), foe = dummy(a, 'swordsman', 61.5, 40.5);
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(61.5, 40.5)], targetId: foe.id });
    a.run(20 * TPS);
    expect(lost(foe)).toBe(0);
    expect(ship.active).toBeNull();
  });

  it('aluehyökkäys käy läpi rannan kohteet', () => {
    const a = isles(), ship = a.put(0, 'fighterShip', 50.5, 40.5);
    const foes = [dummy(a, 'swordsman', 58.5, 36.5), dummy(a, 'swordsman', 58.5, 44.5)];
    for (const f of foes) f.hp = 30;
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(57.5, 40.5)], areaRadius: 7 });
    a.run(40 * TPS);
    expect(foes.map((f) => f.dead)).toEqual([true, true]);
  });
});

describe('tulilaiva rannassa', () => {
  it('ei räjähdä itsestään maajoukon vieressä eikä taistele-käskyllä', () => {
    const a = isles(), fire = a.put(0, 'fireShip', 56.5, 40.5), foe = dummy(a, 'swordsman', 57.5, 40.5);
    a.run(5 * TPS);
    a.command({ unitIds: [fire.id], kind: 'move', fight: true, points: [p(56.5, 42.5)], areaRadius: 4 });
    a.run(10 * TPS);
    expect(fire.dead).toBe(false);
    expect(lost(foe)).toBe(0);
  });

  it('käskettynä räjähtää ja vahingoittaa rannan joukkoja ja rakennuksia', () => {
    for (const aim of ['farm', 'foe'] as const) {
      const a = isles(), fire = a.put(0, 'fireShip', 50.5, 39.5), farm = a.raise('farm', 57, 40, 1), full = farm.hp;
      const foe = dummy(a, 'swordsman', 57.1, 39.5);
      a.command({ unitIds: [fire.id], kind: 'attack', points: [aim === 'farm' ? p(58, 41) : p(57.1, 39.5)], targetId: aim === 'farm' ? farm.id : foe.id });
      a.until(() => fire.dead, 20 * TPS);
      expect(fire.dead, aim).toBe(true);
      expect(full - farm.hp, aim).toBeCloseTo(FIRE_SHIP.damage * armorFactor(BUILDING_ARMOR), 3);
      if (aim === 'foe') expect(lost(foe)).toBeCloseTo(FIRE_SHIP.damage * armorFactor(a.foe.power.swordsman.armor), 3);
    }
  });

  it('hyökkäys merelle ei räjäytä laivaa rannan sotilaaseen, hyökkäys maalle räjäyttää', () => {
    for (const [at, boom] of [[p(56.5, 40.5), false], [p(57.5, 40.5), true]] as const) for (const area of [undefined, 4]) {
      const a = isles(), fire = a.put(0, 'fireShip', 50.5, 40.5);
      dummy(a, 'swordsman', 57.5, 40.5);
      a.command({ unitIds: [fire.id], kind: 'attack', points: [at], ...(area ? { areaRadius: area } : {}) });
      a.run(15 * TPS);
      expect(fire.dead, `${at.x} ${area}`).toBe(boom);
    }
  });
});

describe('kuljetuslaivan rooli', () => {
  it('on aseistettu, mutta ei sotilas eikä houkuttele tulta sotalaivan tavoin', () => {
    const a = isles(), ship = a.put(1, 'transportShip', 50.5, 40.5);
    expect([isArmed('transportShip'), isSoldier('transportShip'), looksArmed(ship)]).toEqual([true, false, false]);
    expect(ship.stance).toBe('fireAtWill');
  });

  it('lähtee hyökkäämään vain, kun valittuna ei ole muita aseistettuja', () => {
    const u = (id: number, kind: UnitKind) => ({ id, kind, live: true }) as unknown as OwnView;
    const ids = (us: OwnView[], type: 'attack' | 'stance') => recipients(us, type).map((x) => x.id);
    expect(ids([u(1, 'transportShip')], 'attack')).toEqual([1]);
    expect(ids([u(1, 'transportShip'), u(2, 'fighterShip')], 'attack')).toEqual([2]);
    expect(ids([u(1, 'transportShip'), u(2, 'fighterShip')], 'stance')).toEqual([1, 2]);
  });
});
