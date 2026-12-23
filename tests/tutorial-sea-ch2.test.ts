// Saaristotutoriaali, luku 2: vaiheet 5–9 pelataan läpi pelaajan omilla käskyillä kummallakin puolella.
import { describe, expect, it } from 'vitest';
import { TRAINING, isShip } from '../src/sim/data';
import { createTutorial } from '../src/sim/game';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { stepScenario } from '../src/sim/sim';
import { createSeaDirector, seaStep } from '../src/sim/tutorial-sea';
import type { SeaStepId } from '../src/sim/tutorial-sea-kit';
import { ANCHORAGES, DRILL_LANDING, EAST_SEA, EAST_SHORE, HOME_LANDING, HOME_SEA, KNOWLEDGE_SPOT, LOOKOUT } from '../src/sim/tutorial-sea-map';
import type { Faction, OwnView, ProductKind, TutorialGame, UnitKind, Vec } from '../src/sim/types';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const SOLDIERS: readonly UnitKind[] = ['swordsman', 'spearman', 'archer'];
const start = (f: Faction, id: SeaStepId): TutorialGame => createTutorial(f, 'sea', seaStep(id));
const now = (g: TutorialGame): string => g.tutorialState().stepId;
const own = (g: TutorialGame, ...kinds: UnitKind[]): OwnView[] => g.view().own.filter((u) => !u.thrall && !u.lost && kinds.includes(u.kind));
const ids = (units: readonly { id: number }[]): number[] => units.map((u) => u.id);
const near = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const ticked = (g: TutorialGame, id: string): boolean => g.tutorialState().checklist.find((c) => c.id === id)!.done;
function steps(g: TutorialGame, n: number): void { for (let i = 0; i < n; i++) g.step(); }
/** Pelaa, kunnes ehto täyttyy. Palauttaa kuluneet askeleet. */
function until(g: TutorialGame, what: string, ok: () => boolean, limit = 2400): number {
  for (let i = 0; i < limit; i++) { if (ok()) return i; g.step(); }
  throw new Error(`Ei onnistunut: ${what} (vaihe ${now(g)}: ${g.tutorialState().checklist.map((c) => `${c.labelFi} ${c.done}`).join(', ')})`);
}
function trainAt(g: TutorialGame, building: string, kind: ProductKind, n: number): void {
  const b = g.view().buildings.find((o) => o.kind === building && o.progress >= 1)!;
  for (let i = 0; i < n; i++) expect(g.train(b.id, kind), kind).toBe('ok');
}
const move = (g: TutorialGame, units: readonly OwnView[], at: Vec): void => g.command({ unitIds: ids(units), kind: 'move', points: [at] });
const follow = (g: TutorialGame, units: readonly OwnView[], at: OwnView): void => g.command({ unitIds: ids(units), kind: 'follow', points: [{ x: at.x, y: at.y }], targetId: at.id });
const board = (g: TutorialGame, units: readonly OwnView[], ship: OwnView): void => g.command({ unitIds: ids(units), kind: 'board', points: [{ x: ship.x, y: ship.y }], targetId: ship.id });
const onDrill = (u: OwnView): boolean => u.y < 46 && SOLDIERS.includes(u.kind);

function buildEscort(g: TutorialGame): void {
  trainAt(g, 'shipyard', 'fighterShip', 2);
  until(g, 'hävittäjälaivat', () => own(g, 'fighterShip').length >= 2);
}
/** Kuningas nousee laivaan, laiva hakee sotilaat harjoitussaarelta ja palaa. */
function fetchSoldiers(g: TutorialGame, escort: boolean): void {
  const king = own(g, 'commander')[0]!, ship = (): OwnView | undefined => own(g, 'transportShip')[0];
  if (escort) follow(g, own(g, 'fighterShip'), ship()!);
  move(g, [ship()!], { x: 28.5, y: 56.5 });
  steps(g, 60);
  board(g, [king], ship()!);
  until(g, 'kuningas laivassa', () => own(g, 'commander')[0]!.aboard !== undefined);
  move(g, [ship()!], { x: 23.5, y: 45.5 });
  until(g, 'laiva harjoitussaarella', () => near(ship()!, { x: 23.5, y: 45.5 }) < 2);
  steps(g, 5);
  board(g, g.view().own.filter(onDrill), ship()!);
  until(g, 'sotilaat kyydissä', () => !ship() || ship()!.cargo!.length >= 5);
  if (!escort) steps(g, 260); // saattamaton laiva viipyy rannassa
  if (ship()) g.command({ unitIds: [ship()!.id], kind: 'unload', points: [HOME_LANDING] });
}
/** Velho rannalle, kaappaus ja viestinviejä väärennysetäisyydelle. Palauttaa hallitun viestinviejän tunnuksen. */
function captureCourier(g: TutorialGame, shore: Vec): number {
  const mage = own(g, 'sorcerer')[0]!;
  const enemy = () => g.view().enemies.find((e) => e.kind === 'messenger');
  const thrall = () => g.view().own.find((u) => u.thrall && u.kind === 'messenger');
  move(g, [mage], shore);
  until(g, 'viestinviejä näkyvissä', () => enemy() !== undefined && near(own(g, 'sorcerer')[0]!, shore) < 2 && near(enemy()!, own(g, 'sorcerer')[0]!) < 8.5);
  g.command({ unitIds: [mage.id], kind: 'cast', spell: 'mindControl', targetId: enemy()!.id, points: [] });
  until(g, 'kaappaus', () => thrall() !== undefined);
  const id = thrall()!.id;
  if (!thrall()!.thrall!.edit) {
    g.command({ unitIds: [id], kind: 'move', points: [{ x: own(g, 'sorcerer')[0]!.x + 3.5, y: own(g, 'sorcerer')[0]!.y }] });
    until(g, 'viestinviejä velhon lähellä', () => thrall()!.thrall!.edit !== null, 600);
  }
  return id;
}

for (const f of FACTIONS) {
  describe(`Saaristotutoriaali, merisota (${f})`, () => {
    it('saattue: saatettu kuljetus selviää, jahtaaja uppoaa ja vaihe etenee', () => {
      const g = start(f, 'convoy');
      steps(g, 5);
      expect(g.tutorialState().spotlight!.key).toBe('sea5-yard');
      buildEscort(g);
      expect(ticked(g, 'fighters')).toBe(true);
      const ship = own(g, 'transportShip')[0]!.id, soldiers = own(g, ...SOLDIERS).length;
      fetchSoldiers(g, true);
      until(g, 'saattue kotona', () => now(g) === 'enemy_landing');
      expect(g.view().own.some((u) => u.id === ship)).toBe(true);
      expect(own(g, ...SOLDIERS).length).toBe(soldiers);
    });

    it('saattue: ilman saattajia kuljetus on vaarassa, mutta vaihe ei jumitu', () => {
      const g = start(f, 'convoy');
      buildEscort(g);
      const ship = own(g, 'transportShip')[0]!;
      fetchSoldiers(g, false);
      until(g, 'kuljetus uppoaa', () => !own(g, 'transportShip').some((u) => u.id === ship.id));
      expect(own(g, 'commander')).toHaveLength(1); // kuningas palasi kotiin
      // Kuolleista ei vielä tiedetä kaikkea, joten pelaaja katsoo puuttuvat tarkistuslistasta.
      steps(g, 5);
      const left = /uusia sotilaita \((\d)\/4\)/.exec(g.tutorialState().checklist[2]!.labelFi);
      if (left) trainAt(g, 'barracks', 'swordsman', 4 - Number(left[1]));
      until(g, 'jahtaaja tulee kotisatamaan ja uppoaa', () => now(g) === 'enemy_landing', 3000);
    });

    it('saattue: jahtaaja tulee, vaikka sotilaat olisivat jo kotona', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('convoy')), k = director.kit;
      k.ensureSoldiersOn('home', 6, HOME_LANDING);
      for (const u of k.own()) if (k.ashore(u, 'drill') && u.kind !== 'scout') k.place(u, k.freeSpot(u.kind, HOME_LANDING));
      k.ensureUnits('fighterShip', 2, HOME_SEA);
      for (let t = 0; t < 2400 && director.currentStep === seaStep('convoy'); t++) { stepScenario(scenario); director.afterStep(); }
      expect(director.currentStep).toBe(seaStep('enemy_landing'));
    });

    it('maihinnousu: sotilaat ja torni lyövät hyökkääjät rannassa', () => {
      const g = start(f, 'enemy_landing');
      g.command({ unitIds: ids(own(g, ...SOLDIERS)), kind: 'attack', points: [{ x: 36.5, y: 70.5 }] });
      until(g, 'laiva näkyy', () => g.tutorialState().spotlight!.key === 'sea6-ship', 200);
      until(g, 'maihin', () => g.tutorialState().spotlight!.key === 'sea6-raiders', 1200);
      until(g, 'torjuttu', () => now(g) === 'ship_repair', 2400);
      expect(g.view().result).toBeNull();
    });

    it('maihinnousu: hävittäjälaivat upottavat kuljetuksen ja kaikki hukkuvat', () => {
      const g = start(f, 'enemy_landing');
      g.command({ unitIds: ids(own(g, 'fighterShip')), kind: 'attack', points: [EAST_SEA] });
      let landed = false;
      until(g, 'upotettu', () => { landed ||= g.tutorialState().spotlight?.key === 'sea6-raiders'; return now(g) === 'ship_repair'; }, 1200);
      expect(landed).toBe(false);
    });

    it('maihinnousu: vaihe ratkeaa, vaikka pelaaja ei tee mitään tai itäranta on tukossa', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('enemy_landing')), k = director.kit;
      for (let y = 62; y < 84; y += 1) for (let x = 35; x < 42; x++) if (scenario.world.ground[0]![y * 100 + x] === 0 && scenario.world.occupied[y * 100 + x] === 0) k.giveBuilding('wall', { x, y });
      let king = true;
      for (let t = 0; t < 6000 && director.currentStep === seaStep('enemy_landing'); t++) {
        if (stepScenario(scenario)) king = false;
        director.afterStep();
        // Joukot lähetetään hyökkääjien kimppuun, kun ne ovat maissa.
        if (t % 200 === 0) {
          const foe = scenario.world.units.find((u) => u.owner === 1 && k.islandOf(u) === 'home' && u.aboard === 0);
          if (foe) for (const u of k.own('swordsman', 'spearman', 'archer')) k.place(u, k.freeSpot(u.kind, foe));
        }
      }
      expect(king).toBe(true);
      expect(director.currentStep).toBe(seaStep('ship_repair'));
    });

    it('korjaus: laiva ajetaan rantaan ja työläiset korjaavat sen', () => {
      const g = start(f, 'ship_repair');
      steps(g, 3);
      const hurt = g.view().own.find((u) => isShip(u.kind) && u.hp < u.maxHp)!;
      expect(hurt).toBeDefined();
      expect(g.tutorialState().checklist[1]!.done).toBe(false);
      move(g, [hurt], { x: 29.5, y: 56.5 });
      until(g, 'rannassa', () => ticked(g, 'shore') && near(own(g, hurt.kind).find((u) => u.id === hurt.id)!, { x: 29.5, y: 56.5 }) < 2);
      g.command({ unitIds: ids(own(g, 'worker').slice(0, 3)), kind: 'repair', points: [], targetId: hurt.id });
      until(g, 'korjattu', () => now(g) === 'sea_forgery');
    });

    it('korjaus: ilman laivoja uuden voi tehdä heti', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('ship_repair')), k = director.kit, p = scenario.world.players[0]!;
      k.remove(k.own().filter((u) => isShip(u.kind)).map((u) => u.id));
      p.gold = 0; p.wood = 0;
      for (let t = 0; t < 5; t++) { stepScenario(scenario); director.afterStep(); }
      expect(director.currentStep).toBe(seaStep('ship_repair'));
      expect(p.gold).toBeGreaterThan(TRAINING.fighterShip.cost.gold * 0.8);
      const ship = k.giveUnit('fighterShip', HOME_SEA);
      for (let t = 0; t < 5; t++) { stepScenario(scenario); director.afterStep(); }
      expect(ship.hp).toBeLessThan(250); // uusikin laiva saa kolhun
      ship.hp = 1e6; ship.hp = p.power.fighterShip.hp;
      for (let t = 0; t < 3; t++) { stepScenario(scenario); director.afterStep(); }
      expect(director.currentStep).toBe(seaStep('sea_forgery'));
    });

    it.each([LOOKOUT, { x: 36.5, y: 64.5 }, { x: 38.5, y: 67.5 }, { x: 40.5, y: 70.5 }, EAST_SHORE])('väärentäminen merellä onnistuu rannalta %o', (shore) => {
      const g = start(f, 'sea_forgery');
      const id = captureCourier(g, shore);
      expect(ticked(g, 'capture') && ticked(g, 'near')).toBe(true);
      expect(g.openLetter(id)).toMatchObject({ kind: 'attack' });
      expect(g.forgeLetter(id, { kind: 'move', at: { x: 85.5, y: 85.5 } })).toBe('ok');
      steps(g, 3);
      expect(now(g)).toBe('sea_forgery'); // viestinviejä on vielä hallinnassa
      g.release(id);
      steps(g, 2);
      expect(now(g)).toBe('special_ship');
    });

    it('väärentäminen: omat laivat ja torni eivät upota viestinviejää, ja ohi päässeen tilalle tulee uusi', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('sea_forgery')), k = director.kit, w = scenario.world;
      k.own('fighterShip').forEach((u) => k.place(u, k.freeSpot(u.kind, { x: 44.5, y: 68.5 })));
      k.place(k.own('sorcerer')[0]!, LOOKOUT);
      const couriers = new Set<number>(), fighters = k.own('fighterShip').length;
      for (let t = 0; t < 3200; t++) {
        stepScenario(scenario); director.afterStep();
        for (const u of w.units) if (u.owner === 1 && u.kind === 'messenger' && !u.dead) { couriers.add(u.id); expect(u.hp).toBe(40); }
        for (const u of w.units) if (u.owner === 1 && isShip(u.kind)) expect(u.active).toBeNull(); // väärentämätön käsky ei mene perille
      }
      expect(couriers.size).toBeGreaterThanOrEqual(2);
      expect(couriers.size).toBeLessThanOrEqual(4);
      expect(k.own('fighterShip')).toHaveLength(fighters);
      expect(director.currentStep).toBe(seaStep('sea_forgery'));
    });

    it('väärentäminen: kaatuneen velhon tilalle voi kouluttaa uuden, ja vähäkin mana riittää pian', () => {
      const g = start(f, 'sea_forgery'), { scenario, director } = createSeaDirector(f, seaStep('sea_forgery')), k = director.kit, p = scenario.world.players[0]!;
      const run = (n: number): void => { for (let t = 0; t < n; t++) { stepScenario(scenario); director.afterStep(); } };
      k.own('sorcerer')[0]!.mana = 0;
      run(300);
      expect(k.own('sorcerer')[0]!.mana).toBeGreaterThan(40);
      k.remove(k.own('sorcerer').map((u) => u.id));
      p.gold = 0; p.wood = 0;
      run(3);
      expect(p.gold).toBeGreaterThanOrEqual(TRAINING.sorcerer.cost.gold);
      trainAt(g, 'manaFountain', 'sorcerer', 1);
    });

    it('väärennetty käsky menee perille: laivat purjehtivat harhaan ja poistuvat lopuksi', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('sea_forgery')), k = director.kit, w = scenario.world;
      const run = (n: number): void => { for (let t = 0; t < n; t++) { stepScenario(scenario); director.afterStep(); } };
      run(3);
      const m = w.units.find((u) => u.owner === 1 && u.kind === 'messenger')!;
      const fleet = w.units.filter((u) => u.owner === 1 && u.kind === 'fighterShip');
      expect(fleet).toHaveLength(2);
      const decoy = { x: 85.5, y: 88.5 };
      m.courier!.forged = { ...m.courier!.order, kind: 'move', steps: m.courier!.order.steps.map((s) => ({ ...s, kind: 'move' as const, points: [decoy], dest: decoy, slots: new Map() })) };
      w.forgeries.push({ tick: 0, by: 0, owner: 1, kind: 'messenger', thing: m.courier!, delivered: false, tiles: new Map(), marks: new Map(), goneMarks: [], houses: new Map(), goneHouses: [], mines: new Map(), goneMines: [] });
      director.onForgeLetter(m.id, { kind: 'move', at: decoy });
      run(2);
      expect(director.currentStep).toBe(seaStep('special_ship'));
      for (let t = 0; t < 1500 && !fleet.every((u) => u.x > 75); t++) run(1);
      expect(fleet.every((u) => u.x > 75)).toBe(true);
      run(1200);
      expect(fleet.every((u) => u.dead)).toBe(true);
      expect(k.own('fighterShip').length).toBe(2);
    });

    it('erikoislaiva: vaatii viisaiden tornin kehityksen, tehdään telakalla ja käytetään', () => {
      const g = start(f, 'special_ship');
      steps(g, 5);
      expect(g.tutorialState().spotlight!.key).toBe('tower-build');
      const kind = f === 'brute' ? 'fireShip' : 'submarine', study = f === 'brute' ? 'explosives' : 'diving';
      const yard = g.view().buildings.find((b) => b.kind === 'shipyard')!;
      expect(g.train(yard.id, kind)).toBe('requires');
      const site = { x: Math.floor(KNOWLEDGE_SPOT.x), y: Math.floor(KNOWLEDGE_SPOT.y) };
      expect(g.canPlace('knowledgeTower', site)).toBe('ok');
      g.command({ unitIds: ids(own(g, 'worker').slice(0, 3)), kind: 'build', building: 'knowledgeTower', points: [site] });
      until(g, 'viisaiden torni', () => ticked(g, 'tower'));
      expect([ticked(g, 'research'), g.tutorialState().spotlight!.key]).toEqual([false, `tower-${study}`]);
      trainAt(g, 'knowledgeTower', study, 1);
      until(g, 'kehitys', () => ticked(g, 'research'), 600);
      expect(g.tutorialState().spotlight!.key).toBe('sea9-yard');
      trainAt(g, 'shipyard', kind, 1);
      until(g, kind, () => own(g, kind).length > 0);
      steps(g, 2);
      expect(ticked(g, 'train')).toBe(true);
      if (f === 'brute') {
        move(g, own(g, kind), ANCHORAGES[0]!);
      } else {
        const [first, ...rest] = [{ x: 60.5, y: 39.5 }, { x: 56.5, y: 24.5 }, { x: 59.5, y: 11.5 }];
        g.command({ unitIds: ids(own(g, kind)), kind: 'move', points: [first!], then: rest.map((p) => ({ kind: 'move' as const, points: [p] })) });
      }
      until(g, 'valmis', () => now(g) === 'air_defense', 3000);
      if (f === 'brute') expect(own(g, kind)).toEqual([]); // räjähtänyt laiva ei jää haamuna kartalle
      steps(g, 5);
      expect(g.view().result).toBeNull();
    });

    it('erikoislaiva: menetetyn tilalle voi tehdä uuden', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('special_ship')), k = director.kit, p = scenario.world.players[0]!;
      const run = (n: number): void => { for (let t = 0; t < n; t++) { stepScenario(scenario); director.afterStep(); } };
      k.giveUnit(k.specialShip, HOME_SEA);
      run(5);
      k.remove(k.own(k.specialShip).map((u) => u.id));
      p.gold = 0; p.wood = 0;
      run(5);
      expect(director.currentStep).toBe(seaStep('special_ship'));
      expect(p.gold).toBeGreaterThanOrEqual(f === 'brute' ? 150 : 180);
      if (f === 'brute') { // pelaajan omat laivat upottavat parin: uusi ankkuroituu tilalle
        const pair = scenario.world.units.filter((u) => u.owner === 1 && u.kind === 'fighterShip' && u.rooted);
        expect(pair).toHaveLength(2);
        k.remove(pair.map((u) => u.id));
        run(3);
        expect(scenario.world.units.filter((u) => u.owner === 1 && u.kind === 'fighterShip' && u.rooted)).toHaveLength(2);
      }
    });

    if (f === 'brute') it('tulilaiva: laivojen väliin ajettu räjähtää keskellä ja osuu kumpaankin', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('special_ship')), k = director.kit, w = scenario.world;
      const bomb = k.giveUnit('fireShip', HOME_SEA), at = ANCHORAGES[0]!;
      stepScenario(scenario); director.afterStep();
      receiveOrder(w, bomb, makeOrder(w, 0, { unitIds: [bomb.id], kind: 'move', points: [at] }, [bomb], w.ground[0]!));
      let struck = 0;
      for (let t = 0; t < 600 && struck === 0; t++) {
        stepScenario(scenario); director.afterStep();
        struck = w.fallen.filter((u) => u.owner === 1 && u.attacker === bomb.id).length;
      }
      expect(struck).toBe(2);
      expect(director.currentStep).toBe(seaStep('air_defense'));
    });

    it('ohittaminen siivoaa luvun viholliset mereltä', () => {
      const { scenario, director } = createSeaDirector(f, seaStep('convoy')), k = director.kit, w = scenario.world;
      const run = (n: number): void => { for (let t = 0; t < n; t++) { stepScenario(scenario); director.afterStep(); } };
      k.ensureUnits('fighterShip', 2, HOME_SEA);
      k.ensureSoldiersOn('home', 6, DRILL_LANDING);
      for (let s = seaStep('convoy'); s < seaStep('air_defense'); s++) {
        expect(director.currentStep).toBe(s);
        run(120);
        director.notify('skip');
        run(1);
        expect(director.currentStep).toBe(s + 1);
        const left = w.units.filter((u) => u.owner === 1 && !u.dead && u.kind !== 'commander');
        if (s + 1 === seaStep('ship_repair') || s + 1 === seaStep('air_defense')) expect(left.map((u) => u.kind)).toEqual([]);
      }
      expect(k.count('transportShip')).toBeGreaterThan(0);
      expect(k.count(k.specialShip)).toBeGreaterThan(0);
    });
  });
}
