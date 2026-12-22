import { NO_UPGRADES } from '../src/sim/data';
import { describe, expect, it } from 'vitest';
import { STATS } from '../src/sim/units';
import { rangeClass, unitStats } from '../src/ui/unit-stats';

describe('joukon arvot paneelissa', () => {
  it('kantama on lyhyt, keski tai pitkä', () => {
    expect(rangeClass(STATS.swordsman.range)).toBe('short');
    expect(rangeClass(STATS.spearman.range)).toBe('short');
    expect(rangeClass(STATS.archer.range)).toBe('medium');
    expect(rangeClass(STATS.sorcerer.range)).toBe('medium');
    expect(rangeClass(STATS.catapult.range)).toBe('long');
    expect(rangeClass(STATS.battleship.range)).toBe('long');
  });

  it('factionin kertoimet ja blacksmithin kehitys näkyvät', () => {
    expect(unitStats('swordsman', 'noble', null)).toEqual({ armor: 3, damage: [10, 14], range: 'short', reach: STATS.swordsman.weapon!.range, sight: 7 });
    // brute × 1,08 ja aseiden taso 1 × 1,1; haarniskan taso 1 lisää 1,5
    expect(unitStats('swordsman', 'brute', { ...NO_UPGRADES, weapons: 1, armor: 1 })).toEqual({ armor: 4.5, damage: [12, 17], range: 'short', reach: STATS.swordsman.weapon!.range, sight: 7 });
  });

  it('aseettomalla ei ole vahinkoa eikä kantamaa, ja kuningas ei saa factionin kertoimia', () => {
    expect(unitStats('scout', 'brute', { ...NO_UPGRADES, weapons: 3, armor: 3 })).toMatchObject({ damage: null, range: null });
    expect(unitStats('worker', 'brute', { ...NO_UPGRADES, weapons: 3, armor: 3 })).toEqual({ armor: 0, damage: [3, 5], range: 'short', reach: STATS.worker.weapon!.range, sight: 6 }); // kirves
    expect(unitStats('commander', 'brute', null).damage).toEqual([18, 24]);
  });

  it('laivatykki ja maatykki näkyvät erikseen, muilla vain yksi ase', () => {
    expect(unitStats('fighterShip', 'noble', null)).toMatchObject({ shore: { range: 3, seaRange: 5 } });
    expect(unitStats('transportShip', 'noble', null)).toMatchObject({ landOnly: 3 });
    expect(unitStats('transportShip', 'noble', null).shore).toBeUndefined();
    expect(unitStats('fireShip', 'brute', null).shore).toBeUndefined();
    expect(unitStats('flagship', 'noble', null)).toMatchObject({ range: 'long', shore: { range: 16, perSecond: 2, seaRange: 6 } });
    expect(unitStats('battleship', 'noble', null).shore).toBeUndefined();
  });

  it('näkökenttä pyöristetään kokonaisiksi ruuduiksi', () => {
    expect(unitStats('submarine', 'noble', null).sight).toBe(13);
  });
});
