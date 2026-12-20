// Saaristotutoriaalin luku 3: ilmasota. Vaiheet pelataan pelaajan käskyillä kummallakin puolella.
import { describe, expect, it } from 'vitest';
import { createTutorial } from '../src/sim/game';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { stepScenario } from '../src/sim/sim';
import { createSeaDirector, seaStep, type SeaDirector } from '../src/sim/tutorial-sea';
import type { SeaStepId } from '../src/sim/tutorial-sea-kit';
import { GOLD_LANDING, GOLD_MAIN, GOLD_MINE, HOME_LANDING, ISLANDS } from '../src/sim/tutorial-sea-map';
import { TPS, type BuildingKind, type BuildingView, type Faction, type OwnView, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';
import type { Unit, World } from '../src/sim/world';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const GOLD = ISLANDS.gold.at;
const MINE: Vec = { x: GOLD_MINE.x + 1.5, y: GOLD_MINE.y + 1.5 };
const MAIN: Vec = { x: Math.floor(GOLD_MAIN.x), y: Math.floor(GOLD_MAIN.y) };
const MINUTE = 60 * TPS;

// ---- Pelaajan näkökulma: vain pelin julkinen rajapinta ----

const own = (g: TutorialGame, ...kinds: UnitKind[]): OwnView[] => g.view().own.filter((u) => kinds.includes(u.kind));
const ids = (us: readonly { id: number }[]): number[] => us.map((u) => u.id);
const house = (g: TutorialGame, kind: BuildingKind): BuildingView => g.view().buildings.find((b) => b.kind === kind)!;
const item = (g: TutorialGame, id: string): boolean => g.tutorialState().checklist.find((c) => c.id === id)?.done ?? false;
/** Askeltaa, kunnes ehto täyttyy, ja palauttaa kuluneet askeleet. */
function until(g: TutorialGame, what: string, ok: () => boolean, limit: number): number {
  for (let i = 0; i < limit; i++) { if (ok()) return i; g.step(); }
  throw new Error(`Ei valmistunut ${limit} askeleessa: ${what}; ${JSON.stringify(g.tutorialState().checklist)}`);
}
const reached = (g: TutorialGame, id: SeaStepId) => (): boolean => g.tutorialState().stepIndex === seaStep(id);

function trainAir(g: TutorialGame): void {
  const air = house(g, 'airComplex').id;
  for (let n = own(g, 'fighter').length; n < 3; n++) expect(g.train(air, 'fighter')).toBe('ok');
  for (let n = own(g, 'bomber').length; n < 2; n++) expect(g.train(air, 'bomber')).toBe('ok');
}
/** Laiva rantaan, joukot kyytiin ja kultasaarelle. */
function ferry(g: TutorialGame, riders: readonly OwnView[]): void {
  const ship = own(g, 'transportShip')[0]!;
  g.command({ unitIds: [ship.id], kind: 'move', points: [HOME_LANDING] });
  for (let i = 0; i < 5 * TPS; i++) g.step();
  g.command({ unitIds: ids(riders), kind: 'board', points: [ship], targetId: ship.id });
  until(g, 'lastaus', () => own(g, 'transportShip')[0]!.cargo?.length === riders.length, MINUTE);
  g.command({ unitIds: [ship.id], kind: 'unload', points: [GOLD_LANDING] });
  until(g, 'purku', () => !own(g, 'transportShip')[0]!.cargo?.length, MINUTE);
}

// ---- Ohjaajan näkökulma: suora pääsy maailmaan ----

interface Lab { w: World; d: SeaDirector; run(n: number): void; until(ok: () => boolean, limit: number): number; foes(...kinds: UnitKind[]): Unit[] }
function lab(f: Faction, id: SeaStepId): Lab {
  const { scenario, director } = createSeaDirector(f, seaStep(id)), w = scenario.world;
  const one = (): void => { expect(stepScenario(scenario)).toBe(false); director.afterStep(); };
  return {
    w, d: director,
    run(n) { for (let i = 0; i < n; i++) one(); },
    until(ok, limit) { for (let i = 0; i < limit; i++) { if (ok()) return i; one(); } throw new Error(`Ei valmistunut ${limit} askeleessa: ${JSON.stringify(director.state().checklist)}`); },
    foes: (...kinds) => w.units.filter((u) => u.owner === 1 && !u.dead && kinds.includes(u.kind)),
  };
}
const kill = (us: readonly Unit[]): void => { for (const u of us) { u.hp = 0; u.dead = true; } };

describe('Saaristotutoriaali, luku 3: ilmasota', () => {
  for (const f of FACTIONS) {
    it(`${f}: koko luvun voi pelata käskyillä`, () => {
      const g = createTutorial(f, 'sea', seaStep('air_defense'));

      // 10. Torjunta
      expect(g.train(house(g, 'archerTower').id, 'rocketTower')).toBe('ok');
      until(g, 'ilotulitustorni', () => item(g, 'tower'), MINUTE);
      until(g, 'torjunta', reached(g, 'air_complex'), MINUTE);
      expect(g.view().buildings.filter((b) => b.hp < b.maxHp * 0.5)).toEqual([]); // tukikohta jää pystyyn

      // 11. Ilmakeskus
      g.command({ unitIds: ids(own(g, 'worker').slice(0, 3)), kind: 'build', building: 'airComplex', points: [{ x: 33, y: 71 }] });
      until(g, 'ilmakeskus', () => item(g, 'complex'), MINUTE);
      if (f === 'noble') { // Brute kehitti räjähteet jo tulilaivaa varten
        expect(g.train(house(g, 'airComplex').id, 'bomber')).toBe('requires');
        expect(g.train(house(g, 'knowledgeTower').id, 'explosives')).toBe('ok');
        until(g, 'räjähteet', () => item(g, 'research'), MINUTE);
      }
      trainAir(g);
      until(g, 'ilmajoukot', reached(g, 'air_battle'), 2 * MINUTE);

      // 12. Ilmataistelu: hävittäjät edellä, pommittajat perässä
      const outpost = [...g.view().chart.buildings.values()];
      expect(outpost.map((b) => b.kind).sort()).toEqual(['barracks', 'farm', 'scoutTower']); // kartalla, joten niitä voi klikata
      g.command({ unitIds: ids(own(g, 'fighter')), kind: 'attack', points: [GOLD] });
      until(g, 'vihollisen hävittäjät', () => item(g, 'guards'), MINUTE);
      const target = outpost.find((b) => b.kind === 'barracks')!;
      g.command({ unitIds: ids(own(g, 'bomber')), kind: 'attack', points: [{ x: target.x + 1.5, y: target.y + 1.5 }], targetId: target.id });
      const bombing = until(g, 'sivutukikohta', reached(g, 'island_capture'), 2 * MINUTE);
      expect(bombing).toBeGreaterThan(20 * TPS);
      expect(bombing).toBeLessThan(MINUTE);
      expect(g.view().chart.buildings.size).toBe(0);
      expect(g.canPlace('main', MAIN)).toBe('ok');

      // 13. Saaren valtaus, kuningas mukana
      const workers = own(g, 'worker').slice(0, 3), soldiers = own(g, 'swordsman', 'spearman', 'archer').slice(0, 4);
      expect(g.canTrain(house(g, 'airComplex').id, 'airTransport')).toBe('ok'); // ilmakuljetus on toinen vaihtoehto
      ferry(g, [...own(g, 'commander'), ...workers, ...soldiers]);
      until(g, 'maihinnousu', () => item(g, 'land'), MINUTE);
      g.command({ unitIds: ids(soldiers), kind: 'attack', points: [GOLD] });
      until(g, 'eloonjääneet', () => item(g, 'survivors'), MINUTE);
      g.command({ unitIds: ids(workers), kind: 'build', building: 'main', points: [MAIN], then: [{ kind: 'gather', points: [MINE] }] });
      until(g, 'päärakennus', () => item(g, 'main'), 2 * MINUTE);
      expect(reached(g, 'island_capture')()).toBe(true); // kulta puuttuu vielä
      until(g, 'kultakuorma', reached(g, 'winter_ice'), MINUTE);
    }, 60_000);

    it(`${f}: ohitukset jättävät valmiin tilanteen eikä yhtään luvun vihollista`, () => {
      const l = lab(f, 'air_defense');
      const kinds = (): UnitKind[] => l.foes('bomber', 'fighter').map((u) => u.kind);
      const tower = l.d.kit.building('archerTower')!;
      l.d.onTrain('rocketTower');
      tower.kind = 'rocketTower';
      l.until(() => kinds().length === 3, 10 * TPS);
      l.d.notify('skip'); l.run(1);
      expect(kinds()).toEqual([]);
      expect(l.d.currentStep).toBe(seaStep('air_complex'));
      l.d.notify('skip'); l.run(1);
      expect(l.d.currentStep).toBe(seaStep('air_battle'));
      expect(l.d.kit.hasDone('airComplex')).toBe(true);
      for (const u of l.d.kit.own('fighter')) l.d.kit.place(u, GOLD);
      l.until(() => kinds().length === 2, TPS);
      l.d.notify('skip'); l.run(1);
      expect(kinds()).toEqual([]);
      expect(l.d.kit.foeBuildings('gold')).toEqual([]);
      const ashore = (): Unit[] => l.w.units.filter((u) => u.owner === 1 && !u.dead && l.d.kit.ashore(u, 'gold'));
      expect(ashore().length).toBeGreaterThan(0);
      l.d.notify('skip'); l.run(1);
      expect(ashore()).toEqual([]);
      expect(l.d.currentStep).toBe(seaStep('winter_ice'));
      expect(l.d.kit.mainOn('gold')).toBeDefined();
      const crew = l.d.kit.own('worker').filter((u) => l.d.kit.ashore(u, 'gold'));
      expect(crew.length).toBe(3);
      for (const u of crew) expect(u.gather?.kind).toBe('gold');
      l.until(() => crew.some((u) => u.carrying === 'gold'), 20 * TPS);
      l.until(() => crew.every((u) => u.carrying === null), 20 * TPS);
    });

    it(`${f}: ilotulitustorni pärjää yksin, ja tuhoutuneen tilalle tehty uusi lopettaa hyökkäyksen`, () => {
      const l = lab(f, 'air_defense'), k = l.d.kit;
      kill(k.own('archer', 'sorcerer')); // vain torni osuu lentäviin
      k.building('archerTower')!.kind = 'rocketTower';
      l.until(() => l.foes('bomber').length === 3, 10 * TPS);
      const houses = k.w.buildings.filter((b) => b.owner === 0).length;
      l.until(() => l.foes('bomber').some((u) => u.siege !== 0), 30 * TPS);
      k.raze(k.building('rocketTower')!);
      l.run(40 * TPS);
      expect(l.foes('bomber').length).toBeGreaterThan(0); // odottavat merellä eivätkä pommita puolustuksetonta tukikohtaa
      for (const u of l.foes('bomber')) expect(k.islandOf(u)).not.toBe('home');
      expect(k.w.buildings.filter((b) => b.owner === 0).length).toBeGreaterThanOrEqual(houses - 1);
      // Tornittomalla on varaa uuteen jousitorniin ja sen päivitykseen.
      expect(k.me.gold).toBeGreaterThanOrEqual(230);
      expect(k.me.wood).toBeGreaterThanOrEqual(200);
      k.giveBuilding('archerTower', { x: 20, y: 88 }).kind = 'rocketTower'; // eri paikkaan kuin vanha
      l.until(() => l.d.currentStep === seaStep('air_complex'), 2 * MINUTE);
    });

    it(`${f}: lentävä vaunu on vapaaehtoinen ja vain Brutella, ja menetetyt ilmajoukot voi tehdä uudestaan`, () => {
      const l = lab(f, 'air_complex'), k = l.d.kit;
      expect(l.d.state().checklist.filter((c) => c.optional).map((c) => c.id)).toEqual(f === 'brute' ? ['wagon'] : []);
      const air = k.giveBuilding('airComplex', { x: 33, y: 71 });
      k.ensureUnits('fighter', 3, { x: air.x, y: air.y + 5 });
      k.ensureUnits('bomber', 1, { x: air.x, y: air.y + 5 });
      kill(k.own('fighter').slice(0, 2));
      k.me.gold = k.me.wood = 0;
      l.run(2);
      expect(l.d.currentStep).toBe(seaStep('air_complex'));
      expect(l.d.state().checklist.find((c) => c.id === 'fighters')!.labelFi).toContain('(1/3)');
      k.ensureUnits('fighter', 3, { x: air.x, y: air.y + 5 });
      k.ensureUnits('bomber', 2, { x: air.x, y: air.y + 5 });
      l.run(1);
      expect(k.count('flyingWagon')).toBe(0);
      expect(l.d.currentStep).toBe(seaStep('air_battle')); // valmistui ilman vaunua
    });

    it(`${f}: pommittajat yksin kaatuvat, mutta uudet voi kouluttaa ja vaihe jatkuu`, () => {
      const g = createTutorial(f, 'sea', seaStep('air_battle')), bombers = ids(own(g, 'bomber'));
      g.command({ unitIds: bombers, kind: 'attack', points: [GOLD] });
      for (let i = 0; i < MINUTE; i++) g.step();
      expect(item(g, 'outpost')).toBe(false);
      for (let i = 0; i < 2; i++) expect(g.train(house(g, 'airComplex').id, 'bomber')).toBe('ok');
      g.command({ unitIds: ids(own(g, 'fighter')), kind: 'attack', points: [GOLD] });
      until(g, 'vihollisen hävittäjät', () => item(g, 'guards'), MINUTE);
      until(g, 'uudet pommittajat', () => own(g, 'bomber').filter((u) => !bombers.includes(u.id)).length === 2, MINUTE);
      g.command({ unitIds: ids(own(g, 'bomber')), kind: 'attack', points: [GOLD] });
      until(g, 'sivutukikohta', reached(g, 'island_capture'), 2 * MINUTE);
    }, 60_000);

    it(`${f}: kaikki ilmajoukot yhdellä kertaa riittävät, ja pommittajat yksin kaatuvat`, () => {
      const attack = (l: Lab, ...kinds: UnitKind[]): void => {
        const us = l.d.kit.own(...kinds), o = makeOrder(l.w, 0, { unitIds: us.map((u) => u.id), kind: 'attack', points: [GOLD] }, us, l.w.ground[0]!);
        for (const u of us) receiveOrder(l.w, u, o);
      };
      const all = lab(f, 'air_battle');
      attack(all, 'fighter', 'bomber');
      all.until(() => all.d.currentStep === seaStep('island_capture'), 2 * MINUTE);
      expect(all.d.kit.count('fighter')).toBeGreaterThanOrEqual(1);
      const alone = lab(f, 'air_battle');
      attack(alone, 'bomber');
      alone.until(() => alone.d.kit.count('bomber') === 0, MINUTE);
      expect(alone.d.kit.foeBuildings('gold').length).toBeGreaterThan(0);
    });

    it(`${f}: hävittäjät nousevat, vaikka sivutukikohta tuhottaisiin ilman ilmajoukkoja tai jo ennen vaihetta`, () => {
      for (const early of [false, true]) {
        const l = lab(f, early ? 'air_complex' : 'air_battle'), k = l.d.kit;
        l.run(10 * TPS);
        expect(l.foes('fighter')).toEqual([]);
        for (const b of k.foeBuildings('gold')) k.raze(b);
        if (early) { l.run(1); l.d.notify('skip'); }
        l.until(() => l.foes('fighter').length === 2, TPS);
        expect(l.d.currentStep).toBe(seaStep('air_battle'));
        l.run(10 * TPS);
        for (const u of l.foes('fighter')) expect(Math.hypot(u.x - GOLD.x, u.y - GOLD.y)).toBeLessThan(10); // eivät lähde pelaajan saarelle
        kill(l.foes('fighter'));
        l.run(1);
        expect(l.d.currentStep).toBe(seaStep('island_capture'));
      }
    });

    it(`${f}: neljä sotilasta voittaa eloonjääneet ilman ilmatukea, ja uponnut kuljetus korvataan`, () => {
      const l = lab(f, 'island_capture'), k = l.d.kit;
      const left = (): Unit[] => l.foes('swordsman', 'spearman').filter((u) => k.ashore(u, 'gold'));
      expect(left().length).toBe(3);
      l.run(20 * TPS);
      expect(left().length).toBe(3); // pysyvät saarella odottamassa
      kill([...k.own('transportShip'), ...k.own('worker')]);
      k.me.gold = k.me.wood = 0;
      l.run(1);
      expect(k.me.gold).toBeGreaterThanOrEqual(4 * 50 + 400 + 100);
      expect(k.me.wood).toBeGreaterThanOrEqual(200 + 115);
      const squad = k.own('swordsman', 'spearman', 'archer').slice(0, 4);
      squad.forEach((u, i) => k.place(u, { x: GOLD_LANDING.x + i * 0.8, y: GOLD_LANDING.y }));
      l.until(() => left().length === 0 || squad.every((u) => u.dead), MINUTE);
      expect(left()).toEqual([]);
      expect(squad.filter((u) => !u.dead).length).toBeGreaterThanOrEqual(2);
    });

    it(`${f}: kotoa mukana tuotu kultakuorma ei kelpaa saaren ensimmäiseksi kuormaksi`, () => {
      const l = lab(f, 'island_capture'), k = l.d.kit;
      kill(l.foes('swordsman', 'spearman').filter((u) => k.ashore(u, 'gold')));
      const crew = k.own('worker').slice(0, 3);
      crew.forEach((u, i) => { k.place(u, { x: 48.5 + i, y: 56.5 }); u.carrying = 'gold'; });
      l.run(1);
      k.giveBuilding('main', GOLD_MAIN);
      const tile = k.w.mines.find((m) => m.x === GOLD_MINE.x && m.y === GOLD_MINE.y)!.tile;
      for (const u of crew) u.gather = { kind: 'gold', tile };
      l.until(() => crew.every((u) => u.carrying === null), MINUTE); // kotoa tuotu kuorma on viety
      expect(l.d.currentStep).toBe(seaStep('island_capture'));
      l.until(() => l.d.currentStep === seaStep('winter_ice'), MINUTE);
    });

    it(`${f}: jo aiemmin vallattu saari kelpaa, mutta kotiin viety kulta ei`, () => {
      const l = lab(f, 'air_battle'), k = l.d.kit;
      const crew = [0, 1].map((i) => k.giveUnit('worker', { x: 50.5 + i, y: 56.5 }));
      for (const b of k.foeBuildings('gold')) k.raze(b);
      l.run(1);
      k.giveBuilding('main', GOLD_MAIN);
      l.run(1);
      kill(l.foes('fighter'));
      l.run(1);
      expect(l.d.currentStep).toBe(seaStep('island_capture'));
      expect(l.foes('swordsman', 'spearman').filter((u) => k.ashore(u, 'gold'))).toEqual([]); // saari on jo pelaajan
      expect(l.d.state().checklist.find((c) => c.id === 'main')!.done).toBe(true);
      const tile = k.w.mines.find((m) => m.x === GOLD_MINE.x && m.y === GOLD_MINE.y)!.tile;
      const homeTile = k.w.mines.find((m) => m.x === 33)!.tile;
      for (const u of k.own('worker').filter((o) => !crew.includes(o))) u.gather = { kind: 'gold', tile: homeTile };
      l.run(30 * TPS);
      expect(l.d.currentStep).toBe(seaStep('island_capture'));
      for (const u of crew) u.gather = { kind: 'gold', tile };
      l.until(() => l.d.currentStep === seaStep('winter_ice'), 30 * TPS);
    });
  }

  it('ilman sotilaita tullut pelaaja voi tuoda sotilaat perässä', () => {
    const l = lab('noble', 'island_capture'), k = l.d.kit;
    const crew = k.own('worker').slice(0, 2);
    crew.forEach((u, i) => k.place(u, { x: GOLD_LANDING.x + i, y: GOLD_LANDING.y }));
    l.run(20 * TPS);
    expect(l.d.currentStep).toBe(seaStep('island_capture'));
    k.own('swordsman', 'spearman').slice(0, 4).forEach((u, i) => k.place(u, { x: GOLD_LANDING.x + i * 0.8, y: GOLD_LANDING.y }));
    l.until(() => l.d.state().checklist.find((c) => c.id === 'survivors')!.done, MINUTE);
    expect(k.me.gold).toBeGreaterThanOrEqual(400);
  });
});
