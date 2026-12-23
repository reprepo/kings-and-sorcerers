// Erikoisjoukkotutoriaalin vihollinen: leirin armeijan kasvu, hyökkäys ja leirin jälleenrakennus.
import { describe, expect, it } from 'vitest';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { centreOf } from '../src/sim/places';
import { stepScenario } from '../src/sim/sim';
import { createSpecialDirector } from '../src/sim/tutorial-special';
import { ARMY_CAP, ARMY_START, MUSTER, raidCap, type FoeArmy } from '../src/sim/tutorial-special-foe';
import type { SpecialKit } from '../src/sim/tutorial-special-kit';
import { BRIDGE_EAST, CAMP, VANGUARD, YARD } from '../src/sim/tutorial-special-map';
import { TPS, type CommandSpec, type Faction, type UnitKind, type Vec } from '../src/sim/types';
import { dist, vec, type Unit, type World } from '../src/sim/world';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
interface Rig { w: World; k: SpecialKit; army: FoeArmy; run: (ticks: number, each?: () => void) => void }
/** Vihollinen ilman vaiheiden omia tapahtumia: vain armeija askeltaa ohjaajan tavoin. */
function rig(f: Faction): Rig {
  const { scenario, director: { kit: k } } = createSpecialDirector(f, 0), w = scenario.world;
  return { w, k, army: k.army, run: (ticks, each) => { for (let i = 0; i < ticks; i++) { stepScenario(scenario); k.keepFoesHome(); k.army.tick(); each?.(); } } };
}
const still = (army: FoeArmy): boolean => army.units().every((u) => dist(u, CAMP) < 8);
const squad = (k: SpecialKit, at: Vec, list: readonly [UnitKind, number][]): Unit[] => list.flatMap(([kind, n]) => Array.from({ length: n }, () => {
  const u = k.giveUnit(kind, at);
  u.stance = 'fireAtWill';
  return u;
}));

describe('Erikoisjoukkotutoriaali: vihollisen armeija', () => {
  for (const f of FACTIONS) {
    it(`${f}: armeija alkaa neljästä, kasvaa ajan mukaan ja pysähtyy kattoon leirin sisällä`, () => {
      const { k, army, run } = rig(f);
      run(MUSTER.raid.every * 2);
      expect(army.units()).toHaveLength(0); // keräys ei ole alkanut
      army.muster('raid');
      expect(army.units()).toHaveLength(ARMY_START);
      run(MUSTER.raid.every * 3 + TPS);
      expect(army.units()).toHaveLength(ARMY_START + 3);
      army.muster('raid'); // toinen kutsu ei aloita alusta
      expect(army.units()).toHaveLength(ARMY_START + 3);
      run(MUSTER.raid.every * (ARMY_CAP - ARMY_START - 4)); // suurempikin armeija on täynnä samassa ajassa
      expect(army.units().length).toBeLessThan(raidCap(k.foe.faction));
      run(MUSTER.raid.every * 4);
      expect(army.units()).toHaveLength(raidCap(k.foe.faction));
      run(20 * TPS);
      expect(still(army)).toBe(true);
    }, 60_000);

    it(`${f}: lopputaistelun armeija kasvaa nopeammin, ja uusintayritys alkaa täydellä armeijalla`, () => {
      const { army, run } = rig(f);
      army.muster('final');
      run(MUSTER.final.every * 2 + TPS);
      expect(army.units()).toHaveLength(ARMY_START + 2);
      army.muster('final', true);
      expect(army.units()).toHaveLength(ARMY_CAP);
    });

    it(`${f}: hyökkäyksessä on vähintään 6 joukkoa, vaikka leiri ja armeija on tuhottu`, () => {
      const { k, army, run } = rig(f);
      army.muster('raid');
      k.remove(army.units().map((u) => u.id));
      for (const b of army.camp()) b.hp = 0;
      run(1);
      expect(army.camp()).toHaveLength(0);
      const raiders = army.launch();
      expect(raiders).toHaveLength(MUSTER.raid.min);
      expect(army.units()).toHaveLength(0);
      let near = Infinity;
      run(75 * TPS, () => { for (const u of army.raiders()) near = Math.min(near, dist(u, YARD)); });
      expect(near).toBeLessThan(10); // pääsee tukikohtaan asti
    });

    it(`${f}: tuhottu leiri rakentuu uudestaan, mutta ei pelaajan joukkojen päälle`, () => {
      const { w, k, army, run } = rig(f), all = army.camp().length;
      for (const b of army.camp()) b.hp = 0;
      run(2);
      expect(army.campDown()).toBe(true);
      const [camper] = squad(k, CAMP, [['worker', 1]]);
      camper!.hp = 1e6;
      run(40 * TPS);
      expect(army.camp().every((b) => Math.hypot(b.x - CAMP.x, b.y - CAMP.y) > 3)).toBe(true);
      k.remove([camper!.id]);
      run(40 * TPS);
      expect(army.camp().length).toBeGreaterThan(0);
      run(150 * TPS);
      expect(army.camp()).toHaveLength(all);
      expect(army.camp().every((b) => b.done)).toBe(true);
      expect(army.campDown()).toBe(false);
      expect(w.buildings.filter((b) => b.owner === 1 && b.kind === 'cannonTower')).toHaveLength(5);
    }, 60_000);

    it(`${f}: jousimiesten rynnäkkö ei tuhoa leiriä, vaikka ne ampuvat esteiden yli`, () => {
      const rush = rig(f);
      rush.army.muster('raid');
      const us = squad(rush.k, { x: BRIDGE_EAST.x + 0.8, y: BRIDGE_EAST.y + 0.6 }, [['archer', 15], ['shieldBearer', 4], ...(f === 'brute' ? [['giant', 1] as [UnitKind, number]] : [])]);
      let least = 4;
      order(rush, us, CAMP);
      rush.run(120 * TPS, () => {
        least = Math.min(least, rush.army.campTowers().length);
        if (rush.w.tick % (5 * TPS) === 0) order(rush, us.filter((u) => !u.dead && !u.active && u.target === 0), CAMP);
      });
      expect(least).toBeGreaterThanOrEqual(1);
    }, 60_000);

    it(`${f}: rynnäkkö ei tuhoa leiriä, mutta katapultit ja taikajoukko yhdessä tuhoavat`, () => {
      // Kaikki, mitä pelaajalla voi olla ennen työpajaa.
      const troops: [UnitKind, number][] = [['swordsman', 6], ['spearman', 4], ['archer', 6], ['centaur', 3], ['shieldBearer', 2]];
      if (f === 'brute') troops.push(['giant', 1]);
      const rush = rig(f);
      rush.army.muster('raid');
      const rushers = squad(rush.k, BRIDGE_EAST, troops);
      let least = 4;
      order(rush, rushers, CAMP);
      rush.run(120 * TPS, () => {
        least = Math.min(least, rush.army.campTowers().length);
        if (rush.w.tick % (5 * TPS) === 0) order(rush, rushers.filter((u) => !u.dead && !u.active && u.target === 0), CAMP);
      });
      expect(least).toBeGreaterThanOrEqual(2);
      expect(rush.k.alive(rushers.map((u) => u.id)).length).toBeLessThan(4);

      const siege = rig(f), { k, w } = siege, post = { x: 51.5, y: 47.5 };
      siege.army.muster('raid');
      const line = squad(k, post, troops), guns = squad(k, { x: 50, y: 47.5 }, [['catapult', 4]]), mages = squad(k, { x: 49.5, y: 47.5 }, [[k.kinds.mage, 2]]);
      for (const u of mages) if (f === 'brute') u.autocast = { ...u.autocast, raiseDead: true };
      let fallen = false;
      siege.run(150 * TPS, () => {
        fallen ||= siege.army.campDown();
        if (fallen || w.tick % (2 * TPS) !== 0) return;
        const target = siege.army.campTowers().sort((a, b) => dist(centreOf(a), post) - dist(centreOf(b), post))[0];
        if (target) for (const u of guns) if (!u.dead && u.siege !== target.id) give(siege, [u], { kind: 'attack', points: [centreOf(target)], targetId: target.id });
        order(siege, line.filter((u) => !u.dead && !u.active && u.target === 0 && dist(u, post) > 4), post);
        const foe = k.alive([...siege.army.units()].map((u) => u.id)).find((u) => dist(u, post) < 7);
        if (f === 'noble' && foe) for (const u of mages) if (!u.dead && u.mana >= 30 && !u.active) give(siege, [u], { kind: 'cast', spell: 'mud', points: [vec(foe)] });
      });
      expect(fallen).toBe(true);
    }, 60_000);
  }

  it('leirin väki ei lähde sillan itäpään tai etujoukon taisteluihin', () => {
    const { k, army, run } = rig('brute');
    army.muster('raid', true);
    const foe = k.spawnFoe('archer', BRIDGE_EAST, { leash: null, hp: 1 });
    squad(k, BRIDGE_EAST, [['swordsman', 2], ['archer', 2]]);
    expect(dist(VANGUARD, CAMP)).toBeGreaterThan(17);
    run(30 * TPS, () => { expect(still(army)).toBe(true); });
    expect(foe.dead).toBe(true);
  });
});

function give({ k }: Rig, us: readonly Unit[], spec: Omit<CommandSpec, 'unitIds'>): void {
  if (us.length === 0) return;
  const o = makeOrder(k.w, 0, { ...spec, unitIds: us.map((u) => u.id) }, us.map((u) => ({ id: u.id, kind: u.kind, x: u.x, y: u.y })), k.w.ground[0]!);
  for (const u of us) receiveOrder(k.w, u, o);
}
function order(r: Rig, us: readonly Unit[], to: Vec): void { give(r, us, { kind: 'attack', points: [to], stance: 'fireAtWill' }); }
