// Sahan jouset ja nuolet jousimiehille ja kentaureille sekä sepän katapulttikehitys.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { train } from '../src/sim/buildings';
import { NO_UPGRADES, UPGRADES } from '../src/sim/data';
import { STATS, TOWERS } from '../src/sim/units';
import type { UnitKind, UpgradeKind } from '../src/sim/types';
import { rangeOf, refreshPower, type Building } from '../src/sim/world';
import { unitStats } from '../src/ui/unit-stats';
import { arena, type Arena } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const levels = (a: Arena, o: Partial<Record<UpgradeKind, number>>): void => { Object.assign(a.me.upgrades, o); refreshPower(a.me); };
const buy = (a: Arena, b: Building, kind: UpgradeKind): string => train(a.w, 0, b.id, kind, 0);

describe('sahan kehitykset', () => {
  it('jouset ja nuolet tehdään sahalla kolmessa tasossa päärakennuksen mukaan', () => {
    const a = arena();
    a.me.gold = a.me.wood = 20000;
    const mill = a.raise('lumberMill', 24, 20);
    expect(buy(a, mill, 'bows')).toBe('ok');
    expect(20000 - a.me.gold).toBe(UPGRADES.bows[0]!.cost.gold);
    expect(buy(a, mill, 'bows')).toBe('limit'); // yksi taso kerrallaan
    expect(buy(a, mill, 'arrows')).toBe('ok');
    expect(buy(a, mill, 'weapons')).toBe('notPossible');
    a.until(() => a.view().upgrades.arrows === 1, 3000);
    expect(a.view().upgrades).toEqual({ ...NO_UPGRADES, bows: 1, arrows: 1 });
    expect(a.texts()).toContain('Jousien taso 1 valmistui.');
    expect(a.texts()).toContain('Nuolten taso 1 valmistui.');
    expect(buy(a, mill, 'bows')).toBe('requires');
    a.raise('fortress', 26, 14);
    expect(buy(a, mill, 'bows')).toBe('ok');
    a.until(() => a.me.upgrades.bows === 2, 3000);
    expect(buy(a, mill, 'bows')).toBe('requires');
    a.raise('castle', 30, 14);
    expect(buy(a, mill, 'bows')).toBe('ok');
    a.until(() => a.me.upgrades.bows === 3, 3000);
    expect(buy(a, mill, 'bows')).toBe('limit');
  });

  it('jouset pidentävät jousimiehen, kentaurin ja luurankojousimiehen kantamaa, eivät muiden, ja nuolet lisäävät vahinkoa aseiden päälle', () => {
    const a = arena();
    levels(a, { bows: 3, arrows: 3, weapons: 3 });
    const { power } = a.me;
    for (const k of ['archer', 'centaur', 'skeletonArcher'] as const) {
      expect(power[k].weapon!.range, k).toBeCloseTo(STATS[k].range + 1.5, 9);
      expect(power[k].damage, k).toBeCloseTo(1.6, 9);
      expect(STATS[k].weapon!.range, k).toBe(STATS[k].range); // taulukko ei muutu
    }
    for (const k of ['skeleton', 'swordsman', 'catapult'] as UnitKind[]) {
      expect(power[k].weapon).toBe(STATS[k].weapon);
      expect(power[k].damage).toBeCloseTo(1.3, 9);
    }
    expect(a.foe.power.archer.weapon!.range).toBe(STATS.archer.range);
    expect(TOWERS.archerTower!.range).toBe(7);
  });

  it.each(['archer', 'centaur'] as const)('kehitetty %s osuu kauempaa: paikkansa pitävä ampuu kohdetta, johon kehittämätön ei yllä', (kind) => {
    const shoots = (bows: number): boolean => {
      const a = arena();
      levels(a, { bows });
      const u = a.put(0, kind, 40.5, 40.5), foe = a.put(1, 'swordsman', 47, 40.5);
      u.hold = true; foe.rooted = true; foe.stance = 'dontAttack';
      expect(rangeOf(a.w, u)).toBe(5.5 + bows * 0.5);
      a.run(100);
      return foe.hp < 120;
    };
    expect(shoots(0)).toBe(false);
    expect(shoots(1)).toBe(false); // 6 ruutua ei riitä 6,5 ruudun päähän
    expect(shoots(2)).toBe(true);
  });

  it('kehitys koskee rakennuksiakin ammuttaessa: jousimies jää kauemmas', () => {
    const gapAt = (bows: number): number => {
      const a = arena();
      levels(a, { bows });
      a.me.king.x = a.me.king.post.x = 40.5; a.me.king.y = a.me.king.post.y = 36.5;
      a.run(1);
      const farm = a.raise('farm', 52, 40, 1), u = a.put(0, 'archer', 40.5, 40.5);
      a.command({ unitIds: [u.id], kind: 'attack', points: [{ x: 53, y: 41 }], targetId: farm.id });
      a.until(() => farm.hp < farm.maxHp, 600);
      return farm.x - u.x;
    };
    expect(gapAt(3)).toBeGreaterThan(gapAt(0) + 1);
  });
});

describe('sepän katapulttikehitys', () => {
  it('nostaa vain katapulttien vahinkoa, kummallakin puolella', () => {
    const a = arena();
    a.me.gold = a.me.wood = 20000;
    const smith = a.raise('blacksmith', 24, 20);
    a.raise('castle', 30, 14);
    for (let n = 1; n <= 3; n++) {
      expect(buy(a, smith, 'siege')).toBe('ok');
      a.until(() => a.me.upgrades.siege === n, 3000);
    }
    expect(buy(a, smith, 'siege')).toBe('limit');
    expect(a.texts()).toContain('Katapulttien taso 3 valmistui.');
    expect(a.me.power.catapult.damage).toBeCloseTo(1.45, 9);
    for (const k of ['archer', 'flyingWagon', 'bomber', 'battleship', 'giant'] as UnitKind[]) expect(a.me.power[k].damage).toBe(1);
  });
});

describe('käyttöliittymän arvot', () => {
  it('jousimiehen kantama ja vahinko näkyvät kehityksineen', () => {
    const base = unitStats('archer', 'noble', null), up = unitStats('archer', 'noble', { ...NO_UPGRADES, bows: 2, arrows: 3 });
    expect([base.reach, up.reach, base.range, up.range]).toEqual([5.5, 6.5, 'medium', 'long']);
    expect(up.damage![1]).toBeGreaterThan(base.damage![1]);
    expect(unitStats('catapult', 'brute', { ...NO_UPGRADES, siege: 3 }).damage![1]).toBeGreaterThan(unitStats('catapult', 'brute', null).damage![1]);
  });
});
