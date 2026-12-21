// Oman valmiin rakennuksen purkaminen (D): työläiset purkavat sen, ja vain puut palautetaan (src/sim/dismantle.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { parseClientMessage, type ClientMessage } from '../src/net/protocol';
import { addBuilding } from '../src/sim/buildings';
import { BUILDINGS, CANNON_UPGRADE, MAIN_UPGRADES } from '../src/sim/data';
import { dismantleSeconds, dismantleWood } from '../src/sim/dismantle';
import { TPS, type BuildingView, type OwnView, type UnitKind } from '../src/sim/types';
import { tilesOf } from '../src/sim/places';
import type { Building, Unit } from '../src/sim/world';
import { judgeDismantle } from '../src/ui/picking';
import { buildSpecs, stepLabel } from '../src/ui/queue';
import { arena, type Arena } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const dismantle = (a: Arena, us: Unit[], b: Building): void =>
  a.command({ unitIds: us.map((u) => u.id), kind: 'dismantle', points: [], buildingId: b.id });
const alive = (a: Arena, b: Building): boolean => a.w.buildings.includes(b);
const workers = (a: Arena, n: number): Unit[] => Array.from({ length: n }, (_, i) => a.put(0, 'worker', 19.5 + i, 19.5));

describe('rakennuksen purkaminen', () => {
  it('työläinen purkaa valmiin kasarmin ajan kanssa: vain puut palautuvat, ruudut vapautuvat ja lokiin tulee ilmoitus', () => {
    const a = arena(), barracks = a.raise('barracks', 22, 15), [w] = workers(a, 1);
    const gold = a.me.gold, wood = a.me.wood;
    dismantle(a, [w], barracks);
    expect(w.build?.dismantle).toBe(true);
    expect(a.own(w)?.job).toBe('dismantle');
    const ticks = a.until(() => !alive(a, barracks), 4000);
    expect(ticks).toBeGreaterThanOrEqual(BUILDINGS.barracks.seconds * 0.5 * TPS);
    expect(a.me.wood).toBe(wood + BUILDINGS.barracks.cost.wood);
    expect(a.me.gold).toBe(gold);
    expect(tilesOf(barracks, a.w.mapSize).every((t) => a.w.occupied[t] === 0)).toBe(true);
    a.run(2);
    expect(w.build).toBeNull();
    expect(a.view().buildings.some((b) => b.id === barracks.id)).toBe(false);
    expect(a.texts().some((t) => t.includes('purettiin') && t.includes(`+${BUILDINGS.barracks.cost.wood} puuta`))).toBe(true);
    expect(a.texts().some((t) => t.includes('tuhoutu'))).toBe(false);
  });

  it('näkymä kertoo purkamisen edistymisen, ja vaurioitunuttakin voi purkaa', () => {
    const a = arena(), farm = a.raise('farm', 22, 15), [w] = workers(a, 1);
    farm.hp = farm.maxHp / 3;
    dismantle(a, [w], farm);
    a.until(() => (farm.dismantle ?? 0) > 0.2);
    const seen = a.view().buildings.find((b) => b.id === farm.id);
    expect(seen?.dismantle).toBeGreaterThan(0.2);
    expect(seen?.builders).toBe(1);
    a.until(() => !alive(a, farm));
  });

  it('päivitetyistä palautuu kaikki puu päivityksineen', () => {
    expect(dismantleWood('cannonTower')).toBe(BUILDINGS.archerTower.cost.wood + CANNON_UPGRADE.cost.wood);
    expect(dismantleWood('castle')).toBe(BUILDINGS.main.cost.wood + MAIN_UPGRADES.fortress.cost.wood + MAIN_UPGRADES.castle.cost.wood);
    const a = arena(), tower = a.raise('cannonTower', 22, 15), [w] = workers(a, 1), wood = a.me.wood;
    dismantle(a, [w], tower);
    a.until(() => !alive(a, tower), 6000);
    expect(a.me.wood).toBe(wood + dismantleWood('cannonTower'));
  });

  it('useampi työläinen purkaa nopeammin', () => {
    const time = (n: number): number => {
      const a = arena(), b = a.raise('barracks', 22, 15), us = workers(a, n);
      dismantle(a, us, b);
      return a.until(() => !alive(a, b), 4000);
    };
    const one = time(1), three = time(3);
    expect(three).toBeLessThan(one * 0.6);
  });

  it('jonoon maksetut palautetaan, mutta kultaa rakennuksesta ei', () => {
    const a = arena(), b = a.raise('barracks', 22, 15), [w] = workers(a, 1);
    b.queue.push({ kind: 'swordsman', left: 10 * TPS, total: 10 * TPS, cost: { gold: 60, wood: 10 } }, { kind: 'archer', left: 8 * TPS, total: 8 * TPS, cost: { gold: 50, wood: 20 }, unpaid: true });
    const gold = a.me.gold, wood = a.me.wood;
    dismantle(a, [w], b);
    a.until(() => !alive(a, b), 4000);
    // Ensimmäisen koulutus eteni purkamisen aikana: siitä palautuu jäljellä oleva osuus. Maksamattomasta ei palaudu mitään.
    expect(a.me.gold).toBeGreaterThanOrEqual(gold);
    expect(a.me.gold).toBeLessThan(gold + 60);
    expect(a.me.wood).toBeGreaterThanOrEqual(wood + BUILDINGS.barracks.cost.wood);
    expect(a.me.wood).toBeLessThanOrEqual(wood + BUILDINGS.barracks.cost.wood + 10);
  });

  it('viimeistä päärakennusta ei pureta, toisen saa purkaa, eikä silloin viimeistä', () => {
    const a = arena(), main = a.w.buildings.find((b) => b.owner === 0 && b.kind === 'main')!, us = workers(a, 2);
    dismantle(a, us, main);
    a.run(3 * TPS);
    expect(us.every((u) => !u.build)).toBe(true);
    expect(main.dismantle).toBeUndefined();
    const second = a.raise('castle', 24, 20), wood = a.me.wood;
    dismantle(a, us, second);
    a.until(() => !alive(a, second), 8000);
    expect(a.me.wood).toBe(wood + dismantleWood('castle'));
    dismantle(a, us, main);
    a.run(3 * TPS);
    expect(alive(a, main)).toBe(true);
  });

  it('tutoriaalin tarvitsemaa, keskeneräistä tai vihollisen rakennusta ei pureta, eikä kuningas pura', () => {
    const a = arena(), kept = a.raise('farm', 22, 15), site = addBuilding(a.w, 0, 'farm', 26, 15), foe = a.raise('farm', 30, 15, 1), [w] = workers(a, 1);
    a.w.kept = new Set([kept.id]);
    for (const b of [kept, site, foe]) {
      dismantle(a, [w], b);
      a.run(TPS);
      expect(w.build).toBeNull();
    }
    const barracks = a.raise('barracks', 22, 20);
    a.command({ unitIds: [a.me.king.id], kind: 'dismantle', points: [], buildingId: barracks.id });
    a.run(3 * TPS);
    expect(a.me.king.build).toBeNull();
    expect(barracks.dismantle).toBeUndefined();
    expect([kept, site, foe].every((b) => alive(a, b))).toBe(true);
  });

  it('kuningas pois lukien vain työläiset saavat käskyn, ja se kulkee verkossa', () => {
    let id = 0;
    const unit = (kind: UnitKind): OwnView => ({
      id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 50, state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false,
      job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null,
    });
    const us = [unit('worker'), unit('commander'), unit('swordsman')];
    const intent = { type: 'dismantle' as const, buildingId: 42, at: { x: 5, y: 5 } };
    const specs = buildSpecs(us, [{ intent }], false);
    expect(specs).toEqual([{ unitIds: [us[0].id], kind: 'dismantle', points: [], buildingId: 42 }]);
    expect(stepLabel(intent)).toBe('Pura rakennus');
    const message = { t: 'cmd', spec: { ...specs[0], then: [{ kind: 'dismantle', points: [], buildingId: 7 }] } } as unknown as ClientMessage;
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });

  it('kohteen valinta kertoo palautuvan puun ja keston, ja kieltää keskeneräisen ja viimeisen päärakennuksen', () => {
    const house = (kind: BuildingView['kind'], o: Partial<BuildingView> = {}): BuildingView => ({ id: 1, kind, x: 1, y: 1, size: 3, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [], ...o });
    const barracks = house('barracks', { id: 2 }), main = house('main', { id: 3 });
    const ok = judgeDismantle(barracks, [barracks, main], 1);
    expect(ok.intent).toMatchObject({ type: 'dismantle', buildingId: 2 });
    expect(ok.lines[0].text).toBe(`Pura parakit: +${BUILDINGS.barracks.cost.wood} puuta, noin ${Math.ceil(dismantleSeconds('barracks'))} s`);
    expect(judgeDismantle(barracks, [barracks, main], 3).lines[0].text).toContain(`noin ${Math.ceil(dismantleSeconds('barracks') / 2.2)} s`);
    expect(judgeDismantle(house('farm', { progress: 0.5 }), [main], 1).intent).toBeNull();
    expect(judgeDismantle(main, [barracks, main], 1).intent).toBeNull();
    expect(judgeDismantle(null, [main], 1).intent).toBeNull();
  });
});
