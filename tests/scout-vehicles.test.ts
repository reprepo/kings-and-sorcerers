// Tiedustelukone ja tiedustelulaiva: tieto kulkee kotiin vasta koneen tai laivan mukana, ja scoutin säännöt (hallinta, väärennys) koskevat niitäkin.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { syncHoldings } from '../src/sim/belief';
import { canTrain, train } from '../src/sim/buildings';
import { BUILDINGS, ROWERS, SPELLS, TRAINING, isMachine, isShip, trainInfo } from '../src/sim/data';
import { forgeSketch, openSketch } from '../src/sim/deceit';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { T, TPS, idx, type Faction, type ProductKind, type UnitKind, type Vec } from '../src/sim/types';
import { STATS, flies, sketches } from '../src/sim/units';
import type { Unit } from '../src/sim/world';
import { PRODUCT_KEYS } from '../src/ui/hotkeys';
import { idleUnits } from '../src/ui/logic';
import { homeKind } from '../src/ui/panel';
import { spellFail } from '../src/ui/magic';
import { DUEL, arena, gap, type Arena } from './arena';

/** Salmi x = 45..56 erottaa saaret, kuten tests/naval-war.test.ts. */
function sea(t: Uint8Array): void {
  for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER;
}
type Opts = Parameters<typeof arena>[3];
const isles = (chart: 'true' | 'blank' = 'blank', opts: Opts = {}): Arena => arena(chart, sea, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false, ...opts });
const p = (x: number, y: number): Vec => ({ x, y });
const place = (u: Unit, x: number, y: number): void => { Object.assign(u, { x, y, px: x, py: y }); };
const NEW = ['scoutPlane', 'scoutShip'] as const;
/** Pelaajan 1 velho ottaa yksikön hallintaansa vierestä. */
function control(a: Arena, u: Unit, at: Vec, kind: 'sorcerer' | 'apprentice' = 'sorcerer'): Unit {
  const m = a.put(1, kind, at.x, at.y);
  m.mana = kind === 'sorcerer' ? 100 : 40;
  a.run(1);
  receiveOrder(a.w, m, makeOrder(a.w, 1, { unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: u.id, points: [p(u.x, u.y)] }, [m], a.w.ground[1].slice()));
  a.run(2);
  return m;
}

describe('koulutus ja arvot', () => {
  it.each(['brute', 'noble'] as const)('%s tekee koneen air complexissa ja laivan telakalla samalla hinnalla', (f: Faction) => {
    const a = isles('true', { faction: f });
    a.me.gold = a.me.wood = 50000;
    a.raise('fortress', 26, 14);
    const air = a.raise('airComplex', 20, 30), yard = a.raise('shipyard', 42, 30);
    const make = (id: number, kind: ProductKind): string => { const r = train(a.w, 0, id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
    expect([make(air.id, 'scoutPlane'), make(yard.id, 'scoutShip')]).toEqual(['ok', 'ok']);
    expect(canTrain(a.w, 0, air.id, 'scoutShip', 0)).not.toBe('ok');
    for (const k of NEW) expect(trainInfo(k, f).cost, k).toEqual(TRAINING[k].cost);
    a.until(() => NEW.every((k) => a.w.units.some((u) => u.kind === k && u.owner === 0)), 60 * TPS);
    // Valmistunut piirtää karttaa heti, kuten scout.
    for (const k of NEW) expect(a.w.units.find((u) => u.kind === k)!.sketch, k).not.toBeNull();
  });

  it('ovat aseettomia koneita, eivät souda, ja kone on nopeampi kuin hävittäjä', () => {
    for (const k of NEW) {
      expect(STATS[k].weapon, k).toBeNull();
      expect([sketches(k), isMachine(k), ROWERS.has(k)], k).toEqual([true, true, false]);
    }
    expect([flies('scoutPlane'), isShip('scoutPlane'), flies('scoutShip'), isShip('scoutShip')]).toEqual([true, false, false, true]);
    expect(STATS.scoutPlane.speed).toBeGreaterThan(STATS.fighter.speed);
    for (const k of ['fighterShip', 'antiAirShip', 'fireShip'] as const) expect(STATS.scoutShip.speed, k).toBeGreaterThan(STATS[k].speed);
  });

  it('pikanäppäin on kummassakin rakennuksessa oma', () => {
    for (const b of ['airComplex', 'shipyard'] as const) {
      const keys = BUILDINGS[b].makes.map((k) => PRODUCT_KEYS[b]?.[k]);
      expect(keys, b).not.toContain(undefined);
      for (const f of ['brute', 'noble'] as const) {
        const own = BUILDINGS[b].makes.filter((k) => ((TRAINING as Record<string, { faction?: Faction }>)[k]?.faction ?? f) === f).map((k) => PRODUCT_KEYS[b]?.[k]);
        expect(new Set(own).size, `${b} ${f}`).toBe(own.length);
      }
    }
  });
});

describe('tieto ei siirry ennen paluuta', () => {
  it('kone lentää meren yli, ja sen näkemä tulee kartalle vasta päärakennuksella', () => {
    const a = isles(), u = a.put(0, 'scoutPlane', 60.5, 80.5), foe = a.put(1, 'swordsman', 64.5, 80.5);
    foe.stance = 'dontAttack'; foe.rooted = true;
    a.run(3 * TPS);
    const seen = idx(66, 80);
    expect(u.sketch!.terrain[seen]).toBe(T.GRASS);
    expect(u.sketch!.marks.has(foe.id)).toBe(true);
    expect(a.b.chart.terrain[seen]).toBe(T.UNKNOWN);
    expect(a.b.chart.marks.has(foe.id)).toBe(false);
    // Telakka ei kelpaa koneelle.
    a.raise('shipyard', 42, 60);
    place(u, 43.5, 61.5); u.rooted = true;
    a.run(2 * TPS);
    expect(a.b.chart.terrain[seen]).toBe(T.UNKNOWN);
    place(u, 17.5, 17.5);
    a.run(2 * TPS);
    expect(a.b.chart.terrain[seen]).toBe(T.GRASS);
    expect(a.b.chart.marks.has(foe.id)).toBe(true);
  });

  it('laiva luovuttaa karttansa vain oman telakan luona', () => {
    const a = isles(), u = a.put(0, 'scoutShip', 50.5, 80.5);
    a.raise('main', 41, 50); a.raise('shipyard', 42, 30);
    a.run(TPS);
    const seen = idx(52, 80);
    expect(u.sketch!.terrain[seen]).toBe(T.WATER);
    expect(a.b.chart.terrain[seen]).toBe(T.UNKNOWN);
    place(u, 46.5, 51.5); u.rooted = true;
    a.run(2 * TPS);
    expect(a.b.chart.terrain[seen]).toBe(T.UNKNOWN);
    place(u, 47.5, 31.5);
    a.run(2 * TPS);
    expect(a.b.chart.terrain[seen]).toBe(T.WATER);
  });

  it('ammuttu kone vie tietonsa mukanaan', () => {
    const a = isles(), u = a.put(0, 'scoutPlane', 60.5, 80.5);
    a.run(TPS);
    u.hp = 0; u.dead = true;
    a.run(5 * TPS);
    expect(a.b.chart.terrain[idx(62, 80)]).toBe(T.UNKNOWN);
  });

  it('palaavat käskyn jälkeen itse kotiin: kone päärakennukselle, laiva telakalle', () => {
    const a = isles('true');
    const yard = a.raise('shipyard', 42, 14);
    const plane = a.put(0, 'scoutPlane', 18.5, 18.5), ship = a.put(0, 'scoutShip', 47.5, 16.5);
    a.raise('futuristicTech', 4, 4);
    a.command({ unitIds: [plane.id], points: [p(62.5, 30.5)] });
    a.command({ unitIds: [ship.id], points: [p(50.5, 44.5)] });
    a.until(() => gap(plane, p(62.5, 30.5)) < 2, 40 * TPS);
    a.until(() => gap(plane, a.me.base) < 7 && plane.active === null, 60 * TPS);
    a.until(() => gap(ship, p(yard.x + 1.5, yard.y + 1.5)) < 7.5 && ship.active === null, 60 * TPS);
  });
});

describe('hallinta ja väärennys', () => {
  it.each([['scoutPlane', 60.5], ['scoutShip', 54.5]] as const)('%s: velho ja oppilas hallitsevat sen halvalla, ja piirroksen voi väärentää', (kind, x) => {
    for (const by of ['sorcerer', 'apprentice'] as const) {
      const a = isles('blank', { seats: DUEL }), u = a.put(0, kind, x, 40.5);
      u.stance = 'dontAttack'; u.rooted = true;
      a.run(4);
      const m = control(a, u, p(58.5, 43.5), by);
      expect(u.thrall, `${kind} ${by}`).not.toBeNull();
      expect(m.mana).toBeGreaterThan((by === 'sorcerer' ? 100 : 40) - SPELLS.mindControl.cheapMana - 1);
      expect(openSketch(a.w, 0, u.id)).toBeNull(); // omistaja ei saa tietää hallinnasta
      expect(openSketch(a.w, 1, u.id), `${kind} ${by}`).not.toBeNull();
      m.mana = 40; // väärennys ei jää kiinni oppilaan manasta
      expect(forgeSketch(a.w, 1, u.id, [{ type: 'addMark', kind: 'archer', x: 57.5, y: 42.5 }])).toBe('ok');
      expect([...u.sketch!.marks.values()].some((k) => k.kind === 'archer')).toBe(true);
    }
  });

  it('muita lentäviä ei voi hallita, ja käyttöliittymä kertoo saman', () => {
    const a = isles('blank', { seats: DUEL }), u = a.put(0, 'fighter', 60.5, 40.5);
    u.stance = 'dontAttack'; u.rooted = true;
    control(a, u, p(58.5, 43.5));
    expect(u.thrall).toBeNull();
    const m = a.view(1).own.find((o) => o.kind === 'sorcerer')!;
    const foe = (k: UnitKind) => ({ ...a.view(1).own[0]!, kind: k }) as unknown as Parameters<typeof spellFail>[1];
    expect(spellFail('mindControl', foe('fighter'), [m])).toMatch(/Lentävää/);
    for (const k of NEW) expect(spellFail('mindControl', foe(k), [m]), k).toBeNull();
  });
});

describe('käyttöliittymä', () => {
  it('joutilaan tiedustelijan haku löytää ne, ja kotiinpaluun teksti on oikea', () => {
    const a = isles('true');
    a.raise('futuristicTech', 4, 4);
    for (const [k, x] of [['scout', 18.5], ['scoutPlane', 20.5], ['scoutShip', 47.5]] as const) a.put(0, k, x, 20.5);
    a.run(TPS);
    expect(idleUnits(a.view().own, 'scout').map((u) => u.kind)).toEqual(['scout', 'scoutPlane', 'scoutShip']);
    expect([homeKind([{ kind: 'scoutShip' }]), homeKind([{ kind: 'scoutPlane' }]), homeKind([{ kind: 'scoutShip' }, { kind: 'submarine' }]), homeKind([{ kind: 'scoutShip' }, { kind: 'fighterShip' }])])
      .toEqual(['mapShips', 'land', 'mapShips', 'ships']);
  });
});
