// Saaristotutoriaalin pelaaja: pelaa vaiheet 1–16 kuten järkevä ihminen. Käyttää vain pelin julkista rajapintaa (näkymä, käskyt, koulutus),
// joten sama ajuri käy testiin ja selaimeen. Jokainen vaihe on generaattori: yield = yksi simulaatioaskel, yield 'teksti' = merkki katsojalle.
import { COAST_TOWER, DRILL_LANDING, DRILL_POST, EAST_SEA, KNOWLEDGE_SPOT, GOLD_LANDING, GOLD_MAIN, GOLD_MINE, HOME_LANDING, HOME_SEA, ISLANDS, LOOKOUT, PLAYER_BASE, WEAK_BEACH, WEAK_SEA } from '../src/sim/tutorial-sea-map';
import { SEA_STEPS, type SeaStepId } from '../src/sim/tutorial-sea-kit';
import { isShip } from '../src/sim/data';
import { T, TPS, type BuildingKind, type BuildingView, type CommandSpec, type Faction, type GameView, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

export type Play = Generator<string | undefined, void, undefined>;

type Recruit = UnitKind & ProductKind;
const MINUTE = 60 * TPS;
const THINK = 5; // ihminenkään ei reagoi joka askeleella: ehdot katsotaan neljä kertaa sekunnissa
const SOLDIERS: readonly UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'giant'];
const LANDERS: readonly UnitKind[] = [...SOLDIERS, 'catapult', 'minicommander', 'sorcerer'];
const WARSHIPS: readonly UnitKind[] = ['battleship', 'flagship', 'fighterShip', 'antiAirShip'];
const FLYERS: readonly UnitKind[] = ['fighter', 'bomber', 'flyingWagon'];
const HOME_POST: Vec = { x: 33.5, y: 69.5 };   // tässä kotijoukot odottavat maihinnousua
const BEACHHEAD: Vec = { x: 68.5, y: 14.5 };   // sillanpää heikon rannan takana, laivojen tykkien suojassa
const COAST_GUN: Vec = { x: 69, y: 14 };       // näin sisämaahan taistelulaivat yltävät (säde 5)
const MINE: Vec = { x: GOLD_MINE.x + 1.5, y: GOLD_MINE.y + 1.5 };
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const ids = (us: readonly { id: number }[]): number[] => us.map((u) => u.id);
/** Samat joukot kuin pelin ottelunäkymässä voi valita: kyydissä olevat ja matkalla olevat viestinviejät eivät käy. */
const selectable = (u: OwnView): boolean => !u.aboard && !u.lost && !u.thrall && (u.kind !== 'messenger' || !u.busy);

export class SeaPlayer {
  constructor(readonly g: TutorialGame, readonly faction: Faction) {}

  // ---- Mitä pelaaja näkee ----
  get view(): GameView { return this.g.view(); }
  get step(): string { return this.g.tutorialState().stepId; }
  done(id: string): boolean { return this.g.tutorialState().checklist.find((c) => c.id === id)?.done ?? false; }
  own(...kinds: UnitKind[]): OwnView[] { return this.view.own.filter((u) => !u.thrall && !u.lost && kinds.includes(u.kind)); }
  on(island: keyof typeof ISLANDS, ...kinds: UnitKind[]): OwnView[] {
    return this.own(...kinds).filter((u) => !u.aboard && gap(u, ISLANDS[island].at) < ISLANDS[island].r + 2);
  }
  house(kind: BuildingKind): BuildingView | undefined { return this.view.buildings.find((b) => b.kind === kind && b.progress >= 1); }
  /** Pelaajan linnoitus: se on vaiheesta 15 alkaen linna. */
  get keep(): BuildingView { return (this.house('castle') ?? this.house('fortress'))!; }
  get state(): string {
    const s = this.g.tutorialState();
    return `${s.stepId}: ${s.checklist.map((c) => `${c.labelEn} ${c.done ? 'ok' : '-'}`).join('; ')}`;
  }

  // ---- Aika ----
  *wait(ticks: number): Play { for (let i = 0; i < ticks; i++) yield; }
  *until(what: string, ok: () => boolean, limit = 2 * MINUTE): Play {
    for (let i = 0; i < limit; i += THINK) { if (ok()) return; yield* this.wait(THINK); }
    throw new Error(`Ei tapahtunut ajoissa: ${what} [${this.state}]`);
  }
  /** Odottaa enintään limit askelta ja jatkaa sitten joka tapauksessa; taistelussa suunnitelma voi mennä toisin. */
  private *upTo(limit: number, ok: () => boolean): Play {
    for (let i = 0; i < limit && !ok() && this.view.result === null; i += TPS) yield* this.manage();
  }
  /** Antaa käskyn uudestaan 10 sekunnin välein niille, jotka eivät ole vielä perillä: ahtaassa satamassa laiva voi luovuttaa. */
  *insist(what: string, late: () => OwnView[], order: (us: OwnView[]) => void, limit = 3 * MINUTE): Play {
    for (let i = 0; i < limit; i += 10 * TPS) {
      const us = late();
      if (us.length === 0) return;
      if (i > 0) order(us.filter((u) => u.state === 'idle'));
      for (let t = 0; t < 10 * TPS && late().length > 0; t += THINK) yield* this.wait(THINK);
    }
    throw new Error(`Ei tapahtunut ajoissa: ${what} [${this.state}]`);
  }
  *leave(step: SeaStepId, limit = 2 * MINUTE): Play { yield* this.until(`vaihe ${step} valmis`, () => this.step !== step, limit); }

  // ---- Käskyt ----
  order(us: readonly OwnView[], spec: Omit<CommandSpec, 'unitIds'>): void {
    const free = us.filter(selectable);
    if (free.length > 0) this.g.command({ ...spec, unitIds: ids(free) });
  }
  move(us: readonly OwnView[], to: Vec): void { this.order(us, { kind: 'move', points: [to] }); }
  attack(us: readonly OwnView[], to: Vec, areaRadius?: number): void { this.order(us, { kind: 'attack', points: [to], ...(areaRadius ? { areaRadius } : {}) }); }
  board(us: readonly OwnView[], ship: OwnView): void { this.order(us, { kind: 'board', points: [{ x: ship.x, y: ship.y }], targetId: ship.id }); }
  unload(ship: OwnView, to: Vec): void { this.order([ship], { kind: 'unload', points: [to] }); }
  train(at: BuildingKind, kind: ProductKind, n = 1): void {
    const b = at === 'fortress' ? this.keep : this.house(at);
    const res = b ? this.g.train(b.id, kind, n) : 'ei rakennusta';
    if (res !== 'ok') throw new Error(`Koulutus ei onnistu: ${kind} ${n}: ${res} [${this.state}]`);
  }
  *trainAnd(at: BuildingKind, kind: Recruit, n = 1): Play {
    const want = this.own(kind).length + n;
    this.train(at, kind, n);
    yield* this.until(`${kind} valmis`, () => this.own(kind).length >= want);
  }
  *research(kind: ProductKind): Play {
    this.train('knowledgeTower', kind);
    yield* this.until(`${kind} kehitetty`, () => this.done('research'));
  }
  build(kind: BuildingKind, at: Vec, crew: readonly OwnView[], then?: CommandSpec['then']): void {
    const ok = this.g.canPlace(kind, at);
    if (ok !== 'ok') throw new Error(`${kind} ei mahdu kohtaan ${at.x}, ${at.y}: ${ok}`);
    this.order(crew, { kind: 'build', building: kind, points: [at], ...(then ? { then } : {}) });
  }
  ship(id: number): OwnView | undefined { return this.view.own.find((u) => u.id === id && !u.lost); }
  /** Joukot laivaan, joka on jo rannassa, ja odotus, kunnes kaikki ovat kyydissä. */
  *load(id: number, riders: readonly OwnView[], berth?: Vec): Play {
    const who = new Set(ids(riders));
    this.board(riders, this.ship(id)!);
    yield* this.insist('lastaus', () => this.view.own.filter((u) => who.has(u.id) && u.aboard !== id), (us) => { this.board(us, this.ship(id)!); if (berth) this.move([this.ship(id)!], berth); }, MINUTE);
  }

  // ---- Luku 1 ----
  *row(): Play {
    yield* this.trainAnd('barracks', 'scout');
    yield 'koulutettu';
    this.move(this.own('scout'), ISLANDS.drill.at);
    yield* this.leave('row');
  }
  *shipyard(): Play {
    this.build('shipyard', { x: 24, y: 57 }, this.own('worker').slice(0, 3), [{ kind: 'gather', points: [{ x: 13, y: 75 }] }]);
    yield* this.until('työmaa', () => this.done('site'));
    yield 'tyomaa';
    yield* this.leave('shipyard');
  }
  *transport(): Play {
    yield* this.trainAnd('shipyard', 'transportShip');
    const id = this.own('transportShip')[0]!.id;
    yield* this.load(id, this.own(...SOLDIERS).slice(0, 4));
    yield 'lastattu';
    this.unload(this.ship(id)!, DRILL_LANDING);
    yield* this.leave('transport');
  }
  *seaOrders(): Play {
    this.move(this.on('drill', ...SOLDIERS), DRILL_POST);
    yield* this.until('käsky matkalla', () => this.done('order'));
    yield* this.until('viestinviejä soutaa', () => this.own('messenger').some((u) => u.rowing), MINUTE);
    yield 'soutaa';
    yield* this.leave('sea_orders');
  }

  // ---- Luku 2 ----
  *convoy(): Play {
    this.train('shipyard', 'fighterShip', 2);
    const id = this.own('transportShip')[0]!.id, squad = this.on('drill', ...SOLDIERS).length;
    // Kuljetuslaiva jäi harjoitussaaren rantaan: viestinviejä vie sille käskyn tulla kotiin hakemaan kuningas.
    yield* this.until('viestinviejä vapaa', () => this.own('messenger').some((u) => u.live && !u.busy), MINUTE);
    this.move([this.ship(id)!], HOME_LANDING);
    yield* this.until('hävittäjälaivat', () => this.done('fighters'));
    yield* this.until('kuljetus kotona', () => this.ship(id)!.live && gap(this.ship(id)!, HOME_LANDING) < 5);
    yield* this.load(id, this.own('commander'));
    this.order(this.own('fighterShip'), { kind: 'follow', points: [{ ...this.ship(id)! }], targetId: id });
    this.move([this.ship(id)!], { x: 23.5, y: 45.5 });
    yield* this.until('laiva saarella', () => gap(this.ship(id)!, { x: 23.5, y: 45.5 }) < 2, MINUTE);
    yield 'saarella';
    const riders = this.on('drill', ...SOLDIERS);
    if (riders.length !== squad) throw new Error(`Harjoitussaarelta katosi sotilaita: ${squad} -> ${riders.length}`);
    yield* this.load(id, riders);
    this.unload(this.ship(id)!, HOME_LANDING);
    yield* this.until('jahtaaja näkyy', () => this.view.enemies.some((e) => e.kind === 'fighterShip') || this.step !== 'convoy');
    yield 'jahtaaja';
    // Saattajat vastaan, kuningas palaa kotiin.
    const foe = this.view.enemies.find((e) => e.kind === 'fighterShip');
    if (foe) this.attack(this.own('fighterShip'), foe);
    yield* this.leave('convoy');
  }
  *enemyLanding(): Play {
    this.move(this.own('commander'), PLAYER_BASE);
    this.attack(this.own('fighterShip'), EAST_SEA);
    this.attack(this.on('home', ...SOLDIERS), { x: 36.5, y: 70.5 });
    yield* this.until('laiva näkyy', () => this.view.enemies.some((e) => e.kind === 'transportShip') || this.step !== 'enemy_landing');
    yield 'laiva';
    yield* this.leave('enemy_landing', 3 * MINUTE);
  }
  *shipRepair(): Play {
    yield* this.wait(THINK);
    for (let i = 0; i < 6 && this.step === 'ship_repair'; i++) {
      const hurt = this.own('transportShip', 'fighterShip').filter((u) => u.hp < u.maxHp);
      const ship = hurt[0];
      if (ship) {
        const berth = { x: 29.5, y: 56.5 };
        this.move([ship], berth);
        yield* this.until('laiva rannassa', () => gap(this.ship(ship.id)!, berth) < 3);
        this.order(this.own('worker').filter((u) => u.live).slice(0, 3), { kind: 'repair', points: [], targetId: ship.id });
        yield* this.until('korjaus alkoi', () => this.ship(ship.id)!.hp > ship.hp);
        yield 'korjaus';
        yield* this.until('laiva korjattu', () => this.step !== 'ship_repair' || this.ship(ship.id)!.hp >= this.ship(ship.id)!.maxHp);
      }
      yield* this.wait(THINK);
    }
    yield* this.leave('ship_repair', 10 * TPS);
    this.order(this.own('worker').filter((u) => !u.job), { kind: 'gather', points: [{ x: 34, y: 80 }] });
  }
  *seaForgery(): Play {
    const mage = (): OwnView => this.own('sorcerer')[0]!;
    const foe = () => this.view.enemies.find((e) => e.kind === 'messenger');
    const thrall = (): OwnView | undefined => this.view.own.find((u) => u.thrall && u.kind === 'messenger');
    if (this.own('sorcerer').length === 0) yield* this.trainAnd('manaFountain', 'sorcerer'); // velho kaatui maihinnousussa
    this.move([mage()], LOOKOUT);
    yield* this.until('viestinviejä kantamalla', () => foe() !== undefined && gap(mage(), LOOKOUT) < 2 && gap(foe()!, mage()) < 8.5);
    yield 'viestinvieja';
    this.order([mage()], { kind: 'cast', spell: 'mindControl', targetId: foe()!.id, points: [] });
    yield* this.until('kaappaus', () => thrall() !== undefined, 20 * TPS);
    const id = thrall()!.id;
    if (!thrall()!.thrall!.edit) {
      this.g.command({ unitIds: [id], kind: 'move', points: [{ x: mage().x + 3.5, y: mage().y }] });
      yield* this.until('viestinviejä velhon lähellä', () => thrall()!.thrall!.edit !== null, 30 * TPS);
    }
    yield 'kaapattu';
    const res = this.g.forgeLetter(id, { kind: 'move', at: { x: 85.5, y: 88.5 } });
    if (res !== 'ok') throw new Error(`Väärennös ei onnistunut: ${res}`);
    yield* this.wait(THINK);
    this.g.release(id);
    yield* this.leave('sea_forgery', 10 * TPS);
  }
  *specialShip(): Play {
    const kind = this.faction === 'brute' ? 'fireShip' : 'submarine';
    this.build('knowledgeTower', { x: Math.floor(KNOWLEDGE_SPOT.x), y: Math.floor(KNOWLEDGE_SPOT.y) }, this.own('worker').slice(0, 3), [{ kind: 'gather', points: [{ x: 13, y: 75 }] }]);
    yield* this.until('viisaiden torni', () => this.done('tower'));
    yield 'torni';
    yield* this.research(this.faction === 'brute' ? 'explosives' : 'diving');
    yield* this.trainAnd('shipyard', kind);
    yield 'laiva';
    if (kind === 'fireShip') this.move(this.own(kind), this.g.tutorialState().spotlight!.at);
    else {
      const [first, ...rest] = [{ x: 60.5, y: 39.5 }, { x: 56.5, y: 24.5 }, { x: 59.5, y: 11.5 }];
      this.order(this.own(kind), { kind: 'move', points: [first!], then: rest.map((p) => ({ kind: 'move' as const, points: [p] })) });
    }
    if (kind === 'submarine') { yield* this.until('ranta tutkittu', () => this.done('scout')); yield 'tutkittu'; }
    yield* this.leave('special_ship', 3 * MINUTE);
  }

  // ---- Luku 3 ----
  *airDefense(): Play {
    this.train('archerTower', 'rocketTower');
    yield* this.until('torni', () => this.done('tower'));
    yield* this.until('pommittajat näkyvät', () => this.view.enemies.some((e) => e.kind === 'bomber'), MINUTE);
    yield 'pommittajat';
    yield* this.leave('air_defense');
  }
  *airComplex(): Play {
    this.build('airComplex', { x: 33, y: 71 }, this.own('worker').slice(0, 4), [{ kind: 'gather', points: [{ x: 34, y: 80 }] }]);
    yield* this.until('ilmakeskus', () => this.done('complex'));
    yield 'keskus';
    if (this.faction === 'noble') yield* this.research('explosives');
    for (const [kind, n] of [['fighter', 3], ['bomber', 2]] as const) if (this.own(kind).length < n) this.train('airComplex', kind, n - this.own(kind).length);
    yield* this.leave('air_complex', 3 * MINUTE);
  }
  *airBattle(): Play {
    this.attack(this.own('fighter'), ISLANDS.gold.at);
    yield* this.until('vihollisen hävittäjät', () => this.done('guards') || this.view.enemies.some((e) => e.kind === 'fighter'), MINUTE);
    yield 'havittajat';
    yield* this.until('ilma puhdas', () => this.done('guards'), MINUTE);
    const target = [...this.view.chart.buildings.values()].find((b) => b.kind === 'barracks')!;
    this.order(this.own('bomber'), { kind: 'attack', points: [{ x: target.x + 1.5, y: target.y + 1.5 }], targetId: target.id });
    yield* this.leave('air_battle', 3 * MINUTE);
  }
  *islandCapture(): Play {
    const ship = this.own('transportShip').sort((a, b) => gap(a, HOME_LANDING) - gap(b, HOME_LANDING))[0]!, id = ship.id;
    this.move([ship], HOME_LANDING);
    const workers = this.on('home', 'worker').slice(0, 3), troops = this.on('home', ...SOLDIERS).slice(0, 4);
    this.move([...workers, ...troops, ...this.own('commander')], { x: 28.5, y: 61.5 });
    yield* this.until('laiva rannassa', () => this.ship(id)!.live && gap(this.ship(id)!, HOME_LANDING) < 5);
    yield* this.load(id, this.view.own.filter((u) => ids([...workers, ...troops, ...this.own('commander')]).includes(u.id)));
    yield 'lastattu';
    this.unload(this.ship(id)!, GOLD_LANDING);
    yield* this.until('maihin', () => this.done('land'));
    yield 'maissa';
    this.attack(this.on('gold', ...SOLDIERS), ISLANDS.gold.at);
    yield* this.until('eloonjääneet', () => this.done('survivors'), MINUTE);
    this.build('main', { x: Math.floor(GOLD_MAIN.x), y: Math.floor(GOLD_MAIN.y) }, this.on('gold', 'worker'), [{ kind: 'gather', points: [MINE] }]);
    yield* this.until('päärakennus', () => this.done('main'), 3 * MINUTE);
    yield 'paarakennus';
    yield* this.leave('island_capture');
  }

  // ---- Luku 4 ----
  *winterIce(): Play {
    yield* this.wait(3 * TPS);
    yield 'talvi';
    // Kultasaaren rannassa oleva laiva palaa kotiin kuninkaan kanssa: jää rikkoutuu lähtiessä ja tullessa.
    const ship = this.own('transportShip').sort((a, b) => gap(a, GOLD_LANDING) - gap(b, GOLD_LANDING))[0]!;
    yield* this.load(ship.id, this.own('commander'));
    const away = gap(this.ship(ship.id)!, HOME_LANDING) > 8;
    if (away) this.unload(this.ship(ship.id)!, HOME_LANDING); else this.move([this.ship(ship.id)!], { x: 25.5, y: 50.5 });
    yield* this.until('jää rikki', () => this.step !== 'winter_ice');
  }
  /** Kuningas jää kotiin: lopputaistelussa hän voi kuolla. */
  private kingAshore(): void {
    const ferry = this.own('transportShip').find((u) => u.cargo?.some((id) => this.own('commander').some((c) => c.id === id)));
    if (ferry) this.unload(ferry, HOME_LANDING);
  }
  /** Noble tekee taistelulaivan ja Brute lippulaivan, jotta kumpikin tulee kokeiltua. */
  *bombardment(): Play {
    const kind = this.faction === 'noble' ? 'battleship' : 'flagship';
    yield 'linna';
    this.kingAshore();
    yield* this.research('heavyShips');
    if (this.own(kind).length === 0) yield* this.trainAnd('shipyard', kind);
    yield 'laiva';
    this.order(this.own(kind), { kind: 'attack', ground: true, points: [{ x: COAST_TOWER.x + 1, y: COAST_TOWER.y + 1 }] });
    yield* this.until('torni osuu', () => this.done('tower') || this.view.enemyBuildings.some((b) => b.hp < b.maxHp) || this.step !== 'bombardment', 4 * MINUTE);
    yield 'tulitus';
    yield* this.leave('bombardment', 4 * MINUTE);
  }

  // ---- 16. Lopputaistelu ----
  // Pelitapa: ensin laivasto ja armeija (kotijoukot torjuvat samalla vihollisen aallot), sitten rannan puolustus palasiksi mereltä ja
  // maihinnousu. Maissa ei rynnätä heti, vaan varajoukkojen annetaan tulla laivojen tykkien eteen, haetaan lisää väkeä ja vasta sitten edetään.
  /** Joukot, joista on tuoretta tietoa. Yhteyden katkettua taisteluun jääneet oletetaan kaatuneiksi: tilalle tehdään uudet. */
  private sure(...kinds: UnitKind[]): OwnView[] { return this.own(...kinds).filter((u) => u.live || this.view.tick - u.seenAt < 40 * TPS); }
  /** Pitää jonossa sen, mihin on varaa. */
  private recruit(at: BuildingKind, kind: Recruit, n: number): void {
    const b = at === 'fortress' ? this.keep : this.house(at);
    if (!b) return;
    const queued = b.queue.filter((q) => q.kind === kind).length;
    if (this.sure(kind).length + queued < n && b.queue.length < 3 && this.g.canTrain(b.id, kind) === 'ok') this.g.train(b.id, kind);
  }
  private boarding = false;
  private begun = 0;       // lopputaistelun alku
  private sailed = false; // laivasto on lähtenyt: tämän jälkeen armeija saa kasvaa yli suunnitelman
  private army: readonly [BuildingKind, Recruit, number][] = [
    ['fortress', 'worker', 16], ['shipyard', 'flagship', 1], ['shipyard', 'battleship', 3], ['shipyard', 'fighterShip', 4], ['shipyard', 'antiAirShip', 2], ['shipyard', 'transportShip', 4],
    ['fortress', 'minicommander', 1], ['barracks', 'swordsman', 14], ['barracks', 'archer', 14], ['barracks', 'spearman', 5], ['airComplex', 'fighter', 5], ['airComplex', 'bomber', 4],
  ];
  /** Kerran sekunnissa tehtävät: työläiset, maatilat, koulutus ja kotisaaren puolustus. */
  private *manage(seconds = 1): Play {
    for (let i = 0; i < seconds && this.view.result === null; i++) {
      this.sendIdle();
      const { foodCap, foodUsed } = this.view.resources, site = this.view.buildings.find((b) => b.progress < 1);
      if (site) { if (!this.own('worker').some((u) => u.job === 'build')) this.order(this.on('home', 'worker').slice(0, 2), { kind: 'assist', points: [], targetId: site.id }); } // työmaa jäi kesken
      else if (foodCap - foodUsed < 12) this.farm();
      for (const kind of ['weapons', 'armor'] as const) if (this.house('blacksmith') && this.g.canTrain(this.house('blacksmith')!.id, kind) === 'ok' && this.house('blacksmith')!.queue.length === 0) this.g.train(this.house('blacksmith')!.id, kind);
      for (const [at, kind, n] of this.army) this.recruit(at, kind, n);
      if (this.sailed && this.view.resources.gold > 1200) for (const [kind, n] of [['swordsman', 26], ['archer', 20], ['cavalry', 6]] as const) this.recruit('barracks', kind, n); // rikas kasvattaa armeijaa
      this.fortify();
      this.defendHome();
      this.guardFleet();
      yield* this.wait(TPS);
    }
  }
  /** Kotona olevat sotilaat ja hävittäjät hyökkääjien kimppuun, muuten itärannan tuntumaan. */
  private defendHome(): void {
    const near = (e: Vec): boolean => gap(e, ISLANDS.home.at) < ISLANDS.home.r + 5;
    const foes = this.view.enemies.filter(near), land = foes.find((e) => !WARSHIPS.includes(e.kind) && !FLYERS.includes(e.kind) && e.kind !== 'transportShip'), air = foes.find((e) => FLYERS.includes(e.kind));
    const free = this.on('home', ...SOLDIERS).filter((u) => u.state === 'idle');
    if (this.boarding) return;
    if (land) this.attack(free, land);
    else this.move(free.filter((u) => gap(u, HOME_POST) > 6), HOME_POST);
    if (air) this.attack(this.own('fighter').filter((u) => u.state === 'idle' && near(u)), air);
  }
  *finalBattle(): Play {
    this.begun = this.view.tick;
    this.kingAshore();
    yield* this.wait(THINK);
    yield 'alku';
    const ready = (): boolean => this.army.every(([, kind, n]) => this.sure(kind).length >= n);
    for (let t = 0; t < 8 * 60 && !ready() && this.view.result === null; t++) yield* this.manage();
    yield 'armeija';
    yield* this.assault();
  }
  /** Joutilaat työläiset kaivokseen, jossa on tilaa, ja joka toinen kotisaaren metsään. */
  private sendIdle(): void {
    for (const u of this.on('gold', 'worker').filter((o) => !o.job)) this.order([u], { kind: 'gather', points: [MINE] });
    const idle = this.on('home', 'worker').filter((u) => !u.job);
    const room = this.view.mines.filter((m) => !m.big && m.gold > 0 && m.workers < m.maxWorkers && gap(m, ISLANDS.home.at) < ISLANDS.home.r)[0];
    // Yhtä varaa kertyy yli tarpeen: yksi työläinen vaihtaa työtä.
    const { gold, wood } = this.view.resources, forest = this.trees();
    const moveFrom = (job: 'wood' | 'gold'): OwnView | undefined => { // kumpaankin jää aina muutama, ettei koko väki heilahda edestakaisin
      const busy = this.on('home', 'worker').filter((o) => o.job === job);
      return busy.length > 5 ? busy.find((o) => o.carrying === null) : undefined;
    };
    const toMine = room !== undefined && wood > gold, u = idle[0] ?? (room && wood > gold + 250 && wood > 400 ? moveFrom('wood') : gold > wood + 800 ? moveFrom('gold') : undefined);
    if (u) this.order([u], { kind: 'gather', points: [toMine ? { x: room.x + 1, y: room.y + 1 } : forest] });
  }
  /** Jokin kotisaaren metsäruutu. Ruutu vaihtuu joka kerta, koska osa kartan puista on jo kaadettu. */
  private trees(): Vec {
    const { terrain } = this.view.chart, N = Math.sqrt(terrain.length), found: Vec[] = [];
    for (let t = 0; t < terrain.length; t++) {
      const p = { x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 };
      if (terrain[t] === T.FOREST && gap(p, ISLANDS.home.at) < ISLANDS.home.r + 2) found.push(p);
    }
    return found[(this.view.tick * 7) % Math.max(1, found.length)] ?? { x: 14.5, y: 69.5 };
  }
  /** Pari tornia itärannalle: ne pitävät maihinnousut kurissa, kun armeija on poissa. */
  private fortify(): void {
    const { gold, wood } = this.view.resources, towers = this.view.buildings.filter((b) => b.kind === 'archerTower' && gap(b, HOME_POST) < 8);
    if (gold < 250 || wood < 300 || towers.length >= 3 || towers.some((b) => b.progress < 1)) return;
    const at = [{ x: 35, y: 69 }, { x: 35, y: 73 }, { x: 36, y: 66 }, { x: 33, y: 67 }].find((p) => this.g.canPlace('archerTower', p) === 'ok');
    if (at) this.build('archerTower', at, this.on('home', 'worker').slice(0, 3));
  }
  private farm(): void {
    if (this.view.resources.wood < 60 || this.view.resources.gold < 60) return;
    for (let y = 79; y < 90; y += 3) for (let x = 14; x < 30; x += 3) {
      if (this.g.canPlace('farm', { x, y }) !== 'ok') continue;
      this.build('farm', { x, y }, this.on('home', 'worker').slice(0, 2));
      return;
    }
  }
  /** Kotona olevat kuljetuslaivat rantaan ja sotilaat kyytiin. */
  private *embarkAll(): Play {
    const ships = this.own('transportShip').filter((u) => u.live && gap(u, HOME_LANDING) < 20);
    const berths = [{ x: 22.5, y: 56.5 }, { x: 29.5, y: 56.5 }, { x: 32.5, y: 57.5 }, { x: 19.5, y: 57.5 }];
    ships.forEach((s, i) => this.move([s], berths[i % berths.length]!));
    this.move(this.on('home', ...LANDERS), { x: 27.5, y: 61.5 });
    yield* this.wait(15 * TPS);
    const queue = [...this.on('home', 'minicommander'), ...this.on('home', ...LANDERS).filter((u) => u.kind !== 'minicommander')];
    this.boarding = true; // kyytiin käsketyt eivät lähde kesken kaiken puolustamaan rantaa
    const plan = ships.map((s) => ({ id: s.id, riders: new Set(ids(queue.splice(0, 10 - (s.cargo?.length ?? 0)))) }));
    for (let i = 0; i < 6; i++) {
      const late = plan.map(({ id, riders }) => ({ ship: this.ship(id), out: this.view.own.filter((u) => riders.has(u.id) && u.aboard !== id) })).filter((p) => p.ship && p.out.length > 0);
      if (late.length === 0) break;
      for (const { ship, out } of late) { this.board(out, ship!); if (i > 1) this.move([ship!], HOME_LANDING); }
      yield* this.manage(5);
    }
    this.boarding = false;
  }
  private sail(us: readonly OwnView[], path: readonly Vec[]): void {
    this.order(us, { kind: 'move', points: [path[0]!], then: path.slice(1).map((p) => ({ kind: 'move' as const, points: [p] })) });
  }
  private loaded(): OwnView[] { return this.sure('transportShip').filter((u) => (u.cargo?.length ?? 0) > 0); }
  private landed(): OwnView[] { return this.on('foe', ...LANDERS).filter((u) => u.kind !== 'minicommander' && (u.live || this.view.tick - u.seenAt < 40 * TPS)); }
  /** Lastatut laivat heikon rannan edustalta maihin: käsky uusitaan, kunnes kaikki ovat maissa. */
  private *disembark(): Play {
    for (let i = 0; i < 10 && this.loaded().length > 0 && this.view.result === null; i++) {
      this.loaded().filter((s) => gap(s, WEAK_BEACH) < 25).forEach((s, j) => this.unload(s, { x: WEAK_BEACH.x, y: WEAK_BEACH.y - 2 + ((i + j) % 4) * 1.5 }));
      yield* this.manage(8);
    }
  }
  /** Laivojen tykit lähimpään torniin tai rannalle tulevaan viholliseen. Taistelulaiva yltää vain rantaan, lippulaiva myös sisämaahan. */
  private shell(): void {
    const towers = this.view.enemyBuildings.filter((b) => gap(b, WEAK_SEA) < 16).sort((a, b) => gap(a, WEAK_SEA) - gap(b, WEAK_SEA)), foe = this.view.enemies.filter((e) => gap(e, BEACHHEAD) < 13 && !WARSHIPS.includes(e.kind) && !FLYERS.includes(e.kind))[0];
    for (const gun of this.own('battleship', 'flagship')) {
      if (gap(gun, WEAK_SEA) > 14) continue;
      const tower = towers.find((b) => gun.kind === 'flagship' || gap(b, COAST_GUN) < 5);
      if (tower) this.order([gun], { kind: 'attack', points: [{ x: tower.x + 1, y: tower.y + 1 }], targetId: tower.id });
      else if (foe && gun.state === 'idle') this.attack([gun], foe);
    }
  }
  /** Hävittäjät ilmatorjuntaan laivaston päälle. */
  private airCover(): void {
    const flag = this.own('flagship')[0];
    if (flag) this.order(this.own('fighter').filter((u) => u.followId !== flag.id && u.state !== 'fighting'), { kind: 'follow', points: [{ x: flag.x, y: flag.y }], targetId: flag.id });
  }
  /** Maihin nousseet pysyvät sillanpäässä, ja laivojen tykit ampuvat sinne tulevia. */
  private *holdBeach(seconds: number): Play {
    for (let i = 0; i < seconds && this.view.result === null; i += 5) {
      this.attack(this.landed().filter((u) => u.state === 'idle' && gap(u, BEACHHEAD) > 4), BEACHHEAD);
      this.shell();
      yield* this.manage(5);
    }
  }
  /** Saattajat lippulaivaa lähestyvien laivojen ja lentävien kimppuun, muuten sen vierelle. */
  private guardFleet(): void {
    const flag = this.own('flagship')[0];
    if (!flag) return;
    const foe = this.view.enemies.filter((e) => (isShip(e.kind) || FLYERS.includes(e.kind)) && gap(e, flag) < 13).sort((a, b) => gap(a, flag) - gap(b, flag))[0];
    const escorts = this.own('fighterShip', 'antiAirShip', 'battleship').filter((u) => u.state === 'idle' && gap(u, flag) < 14);
    if (foe) for (const u of escorts) if (u.kind === 'antiAirShip' || isShip(foe.kind)) this.order([u], { kind: 'attack', points: [{ x: foe.x, y: foe.y }], targetId: foe.id });
  }
  private *assault(): Play {
    this.sailed = true;
    const flag = (): OwnView | undefined => this.own('flagship')[0];
    const over = (): boolean => this.view.result !== null;
    // Laivasto kokoontuu lippulaivan ympärille vihollisen näkymättömiin. Kuljetukset lähtevät kotoa vasta, kun ranta on pommitettu.
    const fleet = [{ x: 40.5, y: 45.5 }, { x: 42.5, y: 25.5 }, { x: 50.5, y: 14.5 }], gunLine = { x: 61.5, y: 12.5 }, off = { x: 58.5, y: 12.5 };
    this.sail(this.own(...WARSHIPS), fleet);
    this.airCover();
    yield* this.upTo(2 * MINUTE, () => this.own('battleship', 'flagship').every((u) => gap(u, fleet[2]!) < 8));
    yield 'laivasto';
    this.attack(this.own(...WARSHIPS), WEAK_SEA, 8);
    yield* this.upTo(MINUTE, () => over() || (flag() !== undefined && gap(flag()!, WEAK_SEA) < 9 && !this.view.enemies.some((e) => WARSHIPS.includes(e.kind) && gap(e, WEAK_SEA) < 14)));
    yield 'meritaistelu';
    // Rannan tornit ensin: jousitorni kaikilla tykeillä, sitten tykkitorni sen takana lippulaivalla.
    this.move(this.own('flagship'), gunLine);
    this.order(this.own('battleship'), { kind: 'attack', ground: true, points: [{ x: 70, y: 15 }] });
    yield* this.manage(12);
    // Meritaistelu on voinut viedä lippulaivan kauas: tykkikäsky vasta asemassa, muuten se jäisi ampumaan 16 ruudun päästä kesken matkan.
    yield* this.upTo(MINUTE, () => over() || flag() === undefined || gap(flag()!, gunLine) < 4);
    this.order(this.own('flagship'), { kind: 'attack', ground: true, points: [{ x: 70, y: 15 }] });
    yield* this.manage(15);
    this.order(this.own('flagship'), { kind: 'attack', ground: true, points: [{ x: 72, y: 18 }] });
    // Maihinnousuja niin monta kuin tarvitaan: jokaisella matkalla tulevat mukaan myös kotona valmistuneet uudet laivat.
    while (!over()) {
      if (this.view.tick - this.begun > 30 * MINUTE) throw new Error(`Lopputaistelu ei ratkennut 30 minuutissa (${this.state})`);
      if (this.landed().length >= 24) yield* this.advance(); // väkeä on jo tarpeeksi: ei jäädä odottamaan seuraavia laivoja
      yield* this.embarkAll();
      yield 'lastattu';
      this.sail(this.loaded(), [fleet[0]!, fleet[1]!, off]);
      this.sail(this.own(...WARSHIPS).filter((u) => u.live && gap(u, HOME_SEA) < 14), [fleet[0]!, fleet[1]!, gunLine]);
      this.airCover();
      yield* this.holdBeach(45);
      yield* this.disembark();
      yield 'maissa';
      this.sail(this.own('transportShip').filter((u) => gap(u, WEAK_BEACH) < 25), [fleet[1]!, fleet[0]!, HOME_SEA]);
      yield* this.holdBeach(40);
      if (this.landed().length >= 18) yield* this.advance();
    }
  }
  /** Rynnäkkö kuninkaan luo, kunnes hän kaatuu tai joukko on liian pieni jatkamaan. */
  private *advance(): Play {
    const king = { x: 76.5, y: 25.5 };
    this.attack(this.own('bomber'), king);
    yield 'rynnakko';
    for (let i = 0; i < 30 && this.view.result === null && this.landed().length >= 6; i++) {
      const troops = this.landed(), foe = this.view.enemies.find((e) => e.kind === 'commander'), lead = troops[0]!;
      this.order(troops, { kind: 'attack', points: [foe ? { x: foe.x, y: foe.y } : king], ...(foe ? { targetId: foe.id } : {}) });
      this.move(this.on('foe', 'minicommander'), { x: (lead.x * 2 + WEAK_BEACH.x) / 3, y: (lead.y * 2 + WEAK_BEACH.y) / 3 });
      yield* this.manage(5);
    }
  }
}

/** Vaiheiden pelaaminen. */
export const SEA_PLAY: Record<SeaStepId, (p: SeaPlayer) => Play> = {
  row: (p) => p.row(), shipyard: (p) => p.shipyard(), transport: (p) => p.transport(), sea_orders: (p) => p.seaOrders(),
  convoy: (p) => p.convoy(), enemy_landing: (p) => p.enemyLanding(), ship_repair: (p) => p.shipRepair(), sea_forgery: (p) => p.seaForgery(), special_ship: (p) => p.specialShip(),
  air_defense: (p) => p.airDefense(), air_complex: (p) => p.airComplex(), air_battle: (p) => p.airBattle(), island_capture: (p) => p.islandCapture(),
  winter_ice: (p) => p.winterIce(), bombardment: (p) => p.bombardment(), final_battle: (p) => p.finalBattle(),
};

/** Pelaa koko tutoriaalin yhtenä otteluna vaiheesta 1 kuninkaan kaatumiseen. onMark kutsutaan jokaisen vaiheen alussa ('') ja merkkien kohdalla. */
export function playSea(p: SeaPlayer, onMark: (step: SeaStepId, mark: string) => void = () => undefined): Map<SeaStepId, number> {
  const seconds = new Map<SeaStepId, number>();
  for (const id of SEA_STEPS) {
    if (p.step !== id) throw new Error(`Vaiheen piti olla ${id}, mutta se on ${p.state}`);
    const from = p.view.tick;
    onMark(id, '');
    for (const mark of SEA_PLAY[id](p)) { if (mark === undefined) p.g.step(); else onMark(id, mark); }
    seconds.set(id, (p.view.tick - from) / TPS);
  }
  return seconds;
}
