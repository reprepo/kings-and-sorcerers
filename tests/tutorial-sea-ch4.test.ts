// Saaristotutoriaali, luku 4: talven jää, rannan tulitus ja lopputaistelu pelattuina sekä niiden tapahtumat.
import { describe, expect, it } from 'vitest';
import { setTutorialClimate } from '../src/sim/climate';
import { isShip } from '../src/sim/data';
import { createTutorial } from '../src/sim/game';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { stepScenario } from '../src/sim/sim';
import { embark } from '../src/sim/transport';
import { createSeaDirector, SEA_FINALE, seaStep } from '../src/sim/tutorial-sea';
import type { SeaKit } from '../src/sim/tutorial-sea-kit';
import { COAST_TOWER, ENEMY_BASE, ISLANDS, PLAYER_BASE, STRONG_BEACH, WEAK_BEACH, WEAK_SEA, type SeaIsland } from '../src/sim/tutorial-sea-map';
import { T, TPS, type CommandSpec, type Faction, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';
import { flies } from '../src/sim/units';
import { dist, maxHpOf, resultFor, tileOf, type Unit } from '../src/sim/world';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const MINUTE = 60 * TPS;
const FOE_TOWERS = ['archerTower', 'cannonTower'];

type Sea = ReturnType<typeof createSeaDirector>;
/** Askel kuten pelissä: simulaatio ja ohjaaja. Palauttaa true, kun ottelu on ohi. */
function step({ scenario, director }: Sea): boolean {
  if (stepScenario(scenario)) return true;
  director.afterStep();
  return false;
}
function until(done: () => boolean, tick: () => unknown, limit: number, what: string): void {
  for (let i = 0; i < limit; i++) { if (done()) return; tick(); }
  throw new Error(`Ei valmistunut ajoissa: ${what}`);
}
const reach = (g: TutorialGame, id: string, limit: number): void => until(() => g.tutorialState().stepId === id, () => g.step(), limit, id);
/** Käsky heti perille, kuten komentajan vieressä. */
function order(k: SeaKit, units: readonly Unit[], spec: Omit<CommandSpec, 'unitIds'>): void {
  const live = units.filter((u) => !u.dead);
  if (live.length === 0) return;
  const o = makeOrder(k.w, 0, { ...spec, unitIds: live.map((u) => u.id) }, live, k.w.ground[0]!);
  for (const u of live) receiveOrder(k.w, u, o);
}

describe('Saaristotutoriaali: luku 4 pelattuna', { timeout: 60_000 }, () => {
  for (const f of FACTIONS) {
    it(`${f}: laiva rikkoo jään, uusi taistelulaiva tuhoaa rantatornin ja lopputaistelu alkaa`, () => {
      const g = createTutorial(f, 'sea', seaStep('winter_ice'));
      for (let i = 0; i < 40; i++) g.step();
      const st = g.tutorialState();
      expect(st.stepId).toBe('winter_ice'); // paikallaan olevat laivat eivät täytä tehtävää
      expect(st.canContinue).toBe(true);
      expect(g.view().climate!.season).toBe('winter');
      const ship = g.view().own.find((u) => u.kind === 'transportShip')!;
      g.command({ unitIds: [ship.id], kind: 'move', points: [{ x: 31.5, y: 57.5 }] });
      reach(g, 'bombardment', 3 * MINUTE);
      expect(g.view().climate!.season).toBe('summer');
      expect(g.view().buildings.some((b) => b.kind === 'castle')).toBe(true);
      expect([...g.view().chart.buildings.values()].map((b) => b.kind)).toEqual(['archerTower']); // vain rantatorni on kartalla

      const yard = g.view().buildings.find((b) => b.kind === 'shipyard')!;
      expect(g.train(yard.id, 'battleship')).toBe('ok');
      until(() => g.view().own.some((u) => u.kind === 'battleship'), () => g.step(), 3 * MINUTE, 'taistelulaiva');
      expect(g.tutorialState().checklist.map((c) => c.done)).toEqual([true, false]);
      const gun = g.view().own.find((u) => u.kind === 'battleship')!;
      g.command({ unitIds: [gun.id], kind: 'attack', ground: true, points: [{ x: COAST_TOWER.x + 1, y: COAST_TOWER.y + 1 }] });
      reach(g, 'final_battle', 5 * MINUTE);
      const after = g.view().own.find((u) => u.id === gun.id)!;
      expect(after.hp).toBeGreaterThan(after.maxHp * 0.5);
      expect(g.view().result).toBeNull();
    });
  }
});

describe('Saaristotutoriaali: talvi ja jää', { timeout: 60_000 }, () => {
  it('Jatka-nappi vie eteenpäin', () => {
    const g = createTutorial('noble', 'sea', seaStep('winter_ice'));
    g.step();
    g.notifyTutorial('continue');
    g.step();
    expect(g.tutorialState().stepId).toBe('bombardment');
  });

  it('sukellusvene ja vihollisen laiva eivät täytä tehtävää', () => {
    const sea = createSeaDirector('noble', seaStep('winter_ice')), k = sea.director.kit;
    const sub = k.ensureUnits('submarine', 1, { x: 25.5, y: 52.5 })[0]!, foe = k.spawnFoe('fighterShip', { x: 45.5, y: 72.5 }, { leash: null });
    step(sea); step(sea);
    order(k, [sub], { kind: 'move', points: [{ x: 31.5, y: 57.5 }] });
    k.orderFoe([foe], { kind: 'move', points: [{ x: 42.5, y: 72.5 }] });
    for (let i = 0; i < 400; i++) step(sea);
    expect(sea.scenario.world.ground[0]![tileOf(foe, 100)]).toBe(T.WATER); // vihollisen railo
    expect(sea.director.state().stepId).toBe('winter_ice');
    expect(sea.director.state().checklist[0]!.done).toBe(false);
  });

  it('satamassa jäihin jäänyt laiva täyttää tehtävän suoraan merelle ajamalla, vaikka se ei riko uusia ruutuja', () => {
    const sea = createSeaDirector('brute', seaStep('island_capture')), k = sea.director.kit;
    k.remove(k.own().filter((u) => isShip(u.kind)).map((u) => u.id));
    const ship = k.giveUnit('transportShip', { x: 22.5, y: 54.5 });
    k.place(ship, { x: 22.5, y: 54.5 });
    sea.director.notify('skip');
    for (let i = 0; i < 40; i++) step(sea);
    expect(sea.director.state().stepId).toBe('winter_ice');
    order(k, [ship], { kind: 'move', points: [{ x: 22.5, y: 49.5 }] });
    for (let i = 0; i < 200; i++) step(sea);
    expect(sea.director.state().stepId).toBe('bombardment');
  });

  it('jos kaikki laivat menetetään, uuden saa tehtyä heti', () => {
    const sea = createSeaDirector('brute', seaStep('winter_ice')), k = sea.director.kit;
    k.remove(k.own().filter((u) => isShip(u.kind)).map((u) => u.id));
    k.me.gold = 0; k.me.wood = 0;
    step(sea);
    expect(sea.director.state().spotlight!.key).toBe('ice-yard');
    expect(k.me.gold).toBeGreaterThanOrEqual(110);
    expect(k.me.wood).toBeGreaterThanOrEqual(130);
  });

  for (const f of FACTIONS) {
    it(`${f}: kesän paluu ei hukuta ketään jäältä`, () => {
      const sea = createSeaDirector(f, seaStep('winter_ice')), k = sea.director.kit, w = sea.scenario.world;
      const placed: { u: Unit; island: SeaIsland }[] = [];
      for (const island of Object.keys(ISLANDS) as SeaIsland[]) {
        const { at, r } = ISLANDS[island];
        for (let a = 0; a < 24; a++) {
          const dir = { x: Math.cos((a * Math.PI) / 12), y: Math.sin((a * Math.PI) / 12) };
          for (let d = r + 4; d > r - 3; d -= 0.5) { // uloin jääruutu tässä suunnassa
            const p = { x: at.x + dir.x * d, y: at.y + dir.y * d };
            if (w.ground[0]![tileOf(p, 100)] !== T.ICE) continue;
            const u = island === 'foe' ? k.spawnFoe('spearman', at) : k.giveUnit('worker', at);
            k.place(u, p);
            placed.push({ u, island });
            break;
          }
        }
      }
      expect(placed.length).toBeGreaterThan(80);
      const king = k.king, boarding = placed.find((p) => p.island === 'home')!;
      k.place(king, { x: 25.5, y: 55.5 });
      expect(w.ground[0]![tileOf(king, 100)]).toBe(T.ICE);
      const ship = k.own('transportShip')[0]!;
      order(k, [boarding.u], { kind: 'board', points: [], targetId: ship.id });
      sea.director.notify('skip');
      for (let i = 0; i < 60; i++) step(sea);
      expect(w.climate.iceActive).toBe(false);
      expect(w.climate.drownedIds.size).toBe(0);
      expect(king.dead).toBe(false);
      expect(k.islandOf(king)).toBe('home');
      const hub: Record<SeaIsland, Vec> = { // pelaajan joukot eivät saa jäädä metsän saartamiksi
        home: { x: 26.5, y: 63.5 }, drill: { x: 23.5, y: 37.5 }, gold: { x: 50.5, y: 54.5 }, foe: { x: 76.5, y: 33.5 } };
      for (const { u, island } of placed) {
        expect(u.dead).toBe(false);
        if (u.aboard) continue;
        expect(k.islandOf(u)).toBe(island);
        if (u.owner === 0) expect(k.reachable(u, hub[island]), `${island} ${u.x} ${u.y}`).toBe(true);
      }
    });
  }
});

describe('Saaristotutoriaali: rannan tulitus', { timeout: 60_000 }, () => {
  it('jos rantatorni on jo tuhottu, uusi nousee ennen vaihetta', () => {
    const sea = createSeaDirector('noble', seaStep('winter_ice')), k = sea.director.kit;
    for (const b of k.foeBuildings('foe')) if (FOE_TOWERS.includes(b.kind)) k.raze(b);
    for (let i = 0; i < 5; i++) step(sea);
    expect(k.foeBuildings('foe').some((b) => FOE_TOWERS.includes(b.kind))).toBe(false);
    sea.director.notify('skip');
    for (let i = 0; i < 5; i++) step(sea);
    expect(sea.director.state().stepId).toBe('bombardment');
    expect(k.foeBuildings('foe').filter((b) => FOE_TOWERS.includes(b.kind))).toHaveLength(1);
  });

  for (const f of FACTIONS) {
    it(`${f}: menetetyn laivan tilalle saa uuden, ja lippulaivakin kelpaa`, () => {
      const sea = createSeaDirector(f, seaStep('bombardment')), k = sea.director.kit;
      k.ensureUnits('battleship', 1, { x: 25.5, y: 50.5 });
      step(sea);
      k.remove(k.own('battleship').map((u) => u.id));
      k.me.gold = 0; k.me.wood = 0;
      step(sea); step(sea);
      expect(sea.director.state().spotlight!.key).toBe('shell-yard');
      expect(k.me.gold).toBeGreaterThanOrEqual(500);
      expect(k.me.wood).toBeGreaterThanOrEqual(380);
      const flag = k.ensureUnits('flagship', 1, { x: 48.5, y: 33.5 })[0]!;
      order(k, [flag], { kind: 'attack', ground: true, points: [{ x: COAST_TOWER.x + 1, y: COAST_TOWER.y + 1 }] });
      until(() => sea.director.state().stepId === 'final_battle', () => step(sea), 2 * MINUTE, 'lippulaivan tulitus');
      expect(flag.hp).toBe(maxHpOf(k.w, flag));
    });
  }
});

/** Maihinnousu heikolle rannalle: laivat edellä, sitten kuljetukset ja lopuksi rynnäkkö kuninkaan kimppuun. Palauttaa, kaatuiko kuningas. */
function assault(f: Faction, army: Partial<Record<UnitKind, number>>): { won: boolean; result: string | null } {
  const sea = createSeaDirector(f, SEA_FINALE), k = sea.director.kit, w = k.w, king = k.foe.king;
  for (const [kind, n] of Object.entries(army) as [UnitKind, number][]) k.ensureUnits(kind, n, isShip(kind) ? { x: 25.5, y: 50.5 } : { x: 26.5, y: 64.5 });
  const troops = k.own('swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'sorcerer', 'giant');
  const ships = k.own('transportShip'), guns = (): Unit[] => k.own('battleship'), air = k.own('fighter'), bombers = k.own('bomber');
  troops.forEach((u, i) => { const c = ships[Math.floor(i / 10)]; if (c) embark(c, u); });
  let over = false;
  const run = (done: () => boolean, limit: number): void => { for (let i = 0; i < limit && !over && !done(); i++) over = step(sea); };
  const near = (u: { x: number; y: number }, r: number): boolean => dist(u, WEAK_SEA) < r;
  const target = { points: [{ x: king.x, y: king.y }], targetId: king.id };
  const ashore = (): Unit[] => troops.filter((u) => !u.dead && u.aboard === 0);

  order(k, k.own('battleship', 'fighterShip'), { kind: 'attack', points: [WEAK_SEA], areaRadius: 10 });
  order(k, air, { kind: 'move', points: [WEAK_SEA], fight: true });
  run(() => guns().some((u) => near(u, 8)) && !w.units.some((u) => u.owner === 1 && isShip(u.kind) && near(u, 12)), 4 * MINUTE);
  const tower = k.foeBuildings('foe').find((b) => FOE_TOWERS.includes(b.kind) && near(b, 13));
  if (tower) order(k, guns(), { kind: 'attack', points: [{ x: tower.x + 1, y: tower.y + 1 }], targetId: tower.id });
  order(k, ships, { kind: 'move', points: [WEAK_SEA] });
  run(() => !tower || tower.hp <= 0 || guns().length === 0, 3 * MINUTE);
  order(k, guns(), { kind: 'attack', points: [WEAK_BEACH] });
  for (let tries = 0; tries < 15 && !over && ships.some((c) => !c.dead && c.cargo.length > 0); tries++) {
    for (const c of ships) if (c.cargo.length > 0) order(k, [c], { kind: 'unload', points: [{ x: WEAK_BEACH.x, y: WEAK_BEACH.y + ((c.id + tries) % 3) - 1 }] });
    run(() => false, 8 * TPS);
  }
  order(k, ashore(), { kind: 'move', points: [{ x: 72.5, y: 19.5 }], fight: true });
  run(() => false, 30 * TPS);
  order(k, [...air, ...bombers], { kind: 'attack', ...target });
  for (let i = 0; i < 12 && !over && ashore().length > 0; i++) {
    order(k, ashore(), { kind: 'attack', ...target });
    run(() => false, 10 * TPS);
  }
  return { won: king.dead, result: over ? resultFor(w, 0) : null };
}

describe('Saaristotutoriaali: lopputaistelu', { timeout: 60_000 }, () => {
  it('rantatornin tuhonnut laiva vetäytyy nousevan puolustuksen edestä eikä uppoa heti', () => {
    const sea = createSeaDirector('noble', seaStep('bombardment')), k = sea.director.kit;
    const gun = k.ensureUnits('battleship', 1, { x: 59.5, y: 34.5 })[0]!;
    k.raze(k.foeBuildings('foe').find((b) => b.kind === 'archerTower')!);
    for (let i = 0; i < 5; i++) step(sea);
    expect(sea.director.state().stepId).toBe('final_battle');
    expect(k.me.belief!.chart.buildings.size).toBe(0); // tuhottu torni ei jää kartalle
    for (let i = 0; i < MINUTE; i++) step(sea);
    expect(gun.hp).toBe(maxHpOf(k.w, gun));
  });

  for (const f of FACTIONS) {
    it(`${f}: puolustus on sovitun taulukon mukainen, ja kummaltakin rannalta pääsee kuninkaan luo`, () => {
      const { director } = createSeaDirector(f, SEA_FINALE), k = director.kit, w = k.w;
      const towers = k.foeBuildings('foe').filter((b) => b.hp > 0);
      expect(towers.filter((b) => FOE_TOWERS.includes(b.kind))).toHaveLength(6);
      expect(towers.filter((b) => b.kind === 'rocketTower')).toHaveLength(2);
      const foes = w.units.filter((u) => u.owner === 1 && !u.dead);
      const land = foes.filter((u) => !isShip(u.kind) && !flies(u.kind) && u.kind !== 'commander');
      expect(land).toHaveLength(24);
      expect(foes.filter((u) => isShip(u.kind))).toHaveLength(5);
      expect(foes.filter((u) => u.kind === 'battleship')).toHaveLength(1);
      expect(foes.filter((u) => u.kind === 'fighter')).toHaveLength(3);
      const close = (at: Vec): number => [...land, ...towers.filter((b) => b.kind !== 'fortress' && b.kind !== 'barracks')].filter((o) => dist(o, at) < 9).length;
      expect(close(STRONG_BEACH)).toBeGreaterThan(close(WEAK_BEACH) * 1.5);
      const king = k.foe.king;
      for (const u of land) expect(dist(u, king) < 1.5 || k.reachable(u, { x: king.x - 1, y: king.y }), `${u.kind} ${u.x} ${u.y}`).toBe(true);
      for (const beach of [STRONG_BEACH, WEAK_BEACH]) expect(k.reachable(beach, { x: king.x - 1, y: king.y })).toBe(true);
      expect(dist(king, ENEMY_BASE)).toBeLessThan(5);
    });

    it(`${f}: suoraan aloittavalla on perusarmeija ja tilaa kouluttaa, mutta varoja ei enää täydennetä`, () => {
      const g = createTutorial(f, 'sea', SEA_FINALE), v = g.view();
      const n = (...kinds: UnitKind[]): number => v.own.filter((u) => kinds.includes(u.kind)).length;
      for (const kind of ['castle', 'barracks', 'shipyard', 'airComplex'] as const) expect(v.buildings.some((b) => b.kind === kind && b.progress === 1), kind).toBe(true);
      expect(n('worker')).toBeGreaterThanOrEqual(8);
      expect(n('swordsman', 'spearman', 'archer', 'cavalry')).toBeGreaterThanOrEqual(10);
      expect(n('battleship', 'flagship')).toBeGreaterThanOrEqual(1);
      expect(n('transportShip')).toBeGreaterThanOrEqual(2);
      expect(n('fighter')).toBeGreaterThanOrEqual(3);
      expect(v.resources.gold).toBeGreaterThanOrEqual(3000);
      expect(v.resources.foodCap - v.resources.foodUsed).toBeGreaterThanOrEqual(40);

      const sea = createSeaDirector(f, SEA_FINALE), me = sea.scenario.world.players[0]!;
      me.gold = 0; me.wood = 0;
      for (let i = 0; i < 100; i++) step(sea);
      expect(me.gold).toBe(0);
      expect(me.wood).toBe(0);
    });

    it(`${f}: vihollinen ei hyökkää pelaajan saarille 10 minuutissa eikä saa uusia joukkoja`, () => {
      const sea = createSeaDirector(f, SEA_FINALE), k = sea.director.kit, w = k.w;
      const mine = new Map([...k.own().map((u) => [u, u.hp] as const)]), houses = w.buildings.filter((b) => b.owner === 0).map((b) => [b, b.hp] as const);
      const foes = (): Unit[] => w.units.filter((u) => u.owner === 1 && !u.dead);
      const before = foes().length;
      let closest = Infinity;
      for (let i = 0; i < 10 * MINUTE; i++) {
        expect(step(sea)).toBe(false);
        if (i % 100 === 0) for (const u of foes()) for (const key of ['home', 'gold', 'drill'] as const) closest = Math.min(closest, dist(u, ISLANDS[key].at) - ISLANDS[key].r);
      }
      expect(closest).toBeGreaterThan(8);
      expect(foes()).toHaveLength(before);
      for (const [u, hp] of mine) expect(u.hp).toBeGreaterThanOrEqual(hp);
      for (const [b, hp] of houses) expect(b.hp).toBe(hp);
    });

    it(`${f}: perusarmeija ei riitä, mutta kunnon maihinnousu voittaa`, () => {
      expect(assault(f, {}).won).toBe(false);
      const big = assault(f, { swordsman: 14, spearman: 6, archer: 14, catapult: 3, battleship: 3, fighterShip: 5, transportShip: 4, fighter: 5, bomber: 4 });
      expect(big).toEqual({ won: true, result: 'won' });
    });

    it(`${f}: lippulaiva ei surmaa kuningasta yksin mereltä`, () => {
      const sea = createSeaDirector(f, SEA_FINALE), k = sea.director.kit, king = k.foe.king, start = { x: king.x, y: king.y };
      const at = { x: 90.5, y: 30.5 }; // lähin meren kohta kaakossa, näkyvyys ilmasta
      expect(dist(at, king)).toBeLessThan(16);
      const flag = k.giveUnit('flagship', at);
      const spotter = k.giveUnit('fighter', { x: 84.5, y: 27.5 }); // lippulaivan käskyalueella, joten sen valo näkyy laivalle
      spotter.stance = 'dontAttack';
      let hurt = false, over = false, moved = 0;
      for (let i = 0; i < 2 * MINUTE && !over; i++) {
        spotter.hp = maxHpOf(k.w, spotter);
        if (i % 100 === 0) order(k, [flag], { kind: 'attack', points: [{ x: king.x, y: king.y }], targetId: king.id });
        over = step(sea);
        hurt ||= king.hp < maxHpOf(k.w, king);
        moved = Math.max(moved, dist(king, start));
      }
      expect(hurt).toBe(true);
      expect(moved).toBeGreaterThan(1); // väisti suojaan
      expect(king.dead).toBe(false);
      expect(k.islandOf(king)).toBe('foe');
    });
  }

  it('talvi alkaa vain vaiheessa 14: lopputaistelussa on kesä eikä jäätä', () => {
    const { director } = createSeaDirector('brute', SEA_FINALE), k = director.kit;
    expect(k.w.climate.season).toBe('summer');
    expect(k.w.ground[0]!.includes(T.ICE)).toBe(false);
    setTutorialClimate(k.w, 'winter', false);
    expect(k.reachable(PLAYER_BASE, ISLANDS.gold.at)).toBe(false); // jää ei yhdistä saaria
  });
});
