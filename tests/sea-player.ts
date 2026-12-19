// Saaristotutoriaalin pelaaja: pelaa vaiheet 1–16 kuten järkevä ihminen. Käyttää vain pelin julkista rajapintaa (näkymä, käskyt, koulutus),
// joten sama ajuri käy testiin ja selaimeen. Jokainen vaihe on generaattori: yield = yksi simulaatioaskel, yield 'teksti' = merkki katsojalle.
import { COAST_TOWER, DRILL_LANDING, DRILL_POST, EAST_SEA, GOLD_LANDING, GOLD_MAIN, GOLD_MINE, HOME_LANDING, ISLANDS, LOOKOUT, PLAYER_BASE, WEAK_BEACH, WEAK_SEA } from '../src/sim/tutorial-sea-map';
import { SEA_STEPS, type SeaStepId } from '../src/sim/tutorial-sea-kit';
import { TPS, type BuildingKind, type BuildingView, type CommandSpec, type Faction, type GameView, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

export type Play = Generator<string | undefined, void, undefined>;

type Recruit = UnitKind & ProductKind;
const MINUTE = 60 * TPS;
const THINK = 5; // ihminenkään ei reagoi joka askeleella: ehdot katsotaan neljä kertaa sekunnissa
const SOLDIERS: readonly UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'giant'];
const LANDERS: readonly UnitKind[] = [...SOLDIERS, 'catapult', 'minicommander', 'sorcerer'];
const WARSHIPS: readonly UnitKind[] = ['battleship', 'flagship', 'fighterShip', 'antiAirShip'];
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
    if (this.own(kind).length === 0) yield* this.trainAnd('shipyard', kind);
    yield 'laiva';
    this.order(this.own(kind), { kind: 'attack', ground: true, points: [{ x: COAST_TOWER.x + 1, y: COAST_TOWER.y + 1 }] });
    yield* this.until('torni osuu', () => this.done('tower') || this.view.enemyBuildings.some((b) => b.hp < b.maxHp) || this.step !== 'bombardment', 4 * MINUTE);
    yield 'tulitus';
    yield* this.leave('bombardment', 4 * MINUTE);
  }

  // ---- 16. Lopputaistelu ----
  /** Pitää jonossa sen, mihin on varaa. */
  private recruit(at: BuildingKind, kind: Recruit, n: number): void {
    const b = at === 'fortress' ? this.keep : this.house(at);
    if (!b) return;
    const queued = b.queue.filter((q) => q.kind === kind).length;
    if (this.own(kind).length + queued < n && b.queue.length < 3 && this.g.canTrain(b.id, kind) === 'ok') this.g.train(b.id, kind);
  }
  *finalBattle(): Play {
    this.kingAshore();
    const army: readonly [BuildingKind, Recruit, number][] = [
      ['fortress', 'worker', 14], ['shipyard', 'flagship', 1], ['shipyard', 'battleship', 3], ['shipyard', 'fighterShip', 5], ['shipyard', 'transportShip', 4],
      ['fortress', 'minicommander', 1], ['barracks', 'swordsman', 14], ['barracks', 'archer', 14], ['barracks', 'spearman', 5], ['airComplex', 'fighter', 5], ['airComplex', 'bomber', 4],
    ];
    yield* this.wait(THINK);
    yield 'alku';
    for (const kind of ['weapons', 'armor'] as const) if (this.g.canTrain(this.house('blacksmith')!.id, kind) === 'ok') this.train('blacksmith', kind);
    const ready = (): boolean => army.every(([, kind, n]) => this.own(kind).length >= n);
    for (let t = 0; t < 20 * MINUTE && !ready(); t += TPS) {
      this.sendIdle();
      const { foodCap, foodUsed } = this.view.resources, site = this.view.buildings.some((b) => b.kind === 'farm' && b.progress < 1);
      if (foodCap - foodUsed < 8 && !site) this.farm();
      for (const [at, kind, n] of army) this.recruit(at, kind, n);
      yield* this.wait(TPS);
    }
    if (!ready()) throw new Error(`Armeija ei valmistunut: ${army.map(([, k, n]) => `${k} ${this.own(k).length}/${n}`).join(', ')}; ${JSON.stringify(this.view.resources)}`);
    yield 'armeija';
    yield* this.embarkAll();
    yield 'lastattu';
    yield* this.assault();
  }
  /** Joutilaat työläiset kaivokseen, jossa on tilaa, ja joka toinen kotisaaren metsään. */
  private sendIdle(): void {
    for (const u of this.on('gold', 'worker').filter((o) => !o.job)) this.order([u], { kind: 'gather', points: [MINE] });
    const idle = this.on('home', 'worker').filter((u) => !u.job);
    const room = this.view.mines.filter((m) => !m.big && m.gold > 0 && m.workers < m.maxWorkers && gap(m, ISLANDS.home.at) < ISLANDS.home.r)[0];
    const u = idle[0];
    if (u) this.order([u], { kind: 'gather', points: [room && this.view.resources.wood > this.view.resources.gold ? { x: room.x + 1, y: room.y + 1 } : { x: 14.5, y: 69.5 }] });
  }
  private farm(): void {
    if (this.view.resources.wood < 60 || this.view.resources.gold < 60) return;
    for (let y = 79; y < 90; y += 3) for (let x = 14; x < 30; x += 3) {
      if (this.g.canPlace('farm', { x, y }) !== 'ok') continue;
      this.build('farm', { x, y }, this.on('home', 'worker').slice(0, 2));
      return;
    }
  }
  private *embarkAll(): Play {
    const ships = this.own('transportShip').filter((u) => u.live);
    const berths = [{ x: 22.5, y: 56.5 }, { x: 29.5, y: 56.5 }, { x: 32.5, y: 57.5 }, { x: 19.5, y: 57.5 }];
    ships.forEach((s, i) => this.move([s], berths[i % berths.length]!));
    const troops = this.on('home', ...LANDERS);
    this.move(troops, { x: 27.5, y: 61.5 });
    yield* this.wait(15 * TPS);
    const queue = [...this.on('home', 'minicommander'), ...this.on('home', ...LANDERS).filter((u) => u.kind !== 'minicommander')];
    for (const s of ships) yield* this.load(s.id, queue.splice(0, 10 - (s.cargo?.length ?? 0)), HOME_LANDING);
  }
  private *assault(): Play {
    const flag = (): OwnView | undefined => this.own('flagship')[0];
    const over = (): boolean => this.view.result !== null;
    const loaded = (): OwnView[] => this.own('transportShip').filter((u) => (u.cargo?.length ?? 0) > 0);
    // Laivasto kokoontuu lippulaivan ympärille vihollisen näkymättömiin, ja kuljetukset jäävät siihen odottamaan.
    const fleet = [{ x: 40.5, y: 45.5 }, { x: 42.5, y: 25.5 }, { x: 50.5, y: 14.5 }];
    const sail = (us: readonly OwnView[], path: readonly Vec[]): void => this.order(us, { kind: 'move', points: [path[0]!], then: path.slice(1).map((p) => ({ kind: 'move' as const, points: [p] })) });
    sail(this.own(...WARSHIPS), fleet);
    sail(this.own('transportShip'), fleet.slice(0, 2));
    yield* this.insist('laivasto koolla', () => this.own(...WARSHIPS).filter((u) => gap(u, fleet[2]!) > 7), (us) => sail(us, fleet), 4 * MINUTE);
    yield 'laivasto';
    this.attack(this.own(...WARSHIPS), WEAK_SEA, 8);
    yield* this.until('meri puhdas', () => over() || (flag() !== undefined && gap(flag()!, WEAK_SEA) < 9 && !this.view.enemies.some((e) => WARSHIPS.includes(e.kind) && gap(e, WEAK_SEA) < 14)), 3 * MINUTE);
    yield 'meritaistelu';
    this.order(this.own('battleship', 'flagship'), { kind: 'attack', ground: true, points: [{ x: 70, y: 15 }] });
    this.move(this.own('transportShip'), { x: 58.5, y: 12.5 });
    yield* this.wait(40 * TPS);
    for (let i = 0; i < 8 && loaded().length > 0 && !over(); i++) {
      loaded().forEach((s, j) => this.unload(s, { x: WEAK_BEACH.x, y: WEAK_BEACH.y - 2 + ((i + j) % 4) * 1.5 }));
      yield* this.wait(8 * TPS);
    }
    yield 'maissa';
    const troops = (): OwnView[] => this.on('foe', ...LANDERS).filter((u) => u.kind !== 'minicommander');
    const king = { x: 76.5, y: 25.5 };
    // Ilmajoukot odottavat kotona, josta ne saavat käskyn heti. Maajoukot lähtevät rannalta vasta, kun ne ovat melkein perillä.
    this.attack(this.own('fighter', 'bomber'), king);
    this.order(this.own('battleship', 'flagship'), { kind: 'attack', points: [{ x: 74, y: 17 }] });
    yield* this.wait(18 * TPS);
    this.attack(troops(), { x: 71.5, y: 17.5 });
    yield* this.wait(6 * TPS);
    let seen = false;
    for (let i = 0; i < 40 && !over() && troops().length > 0; i++) {
      const foe = this.view.enemies.find((e) => e.kind === 'commander'), lead = troops()[0]!;
      this.order(troops(), { kind: 'attack', points: [foe ? { x: foe.x, y: foe.y } : king], ...(foe ? { targetId: foe.id } : {}) });
      this.move(this.on('foe', 'minicommander'), { x: (lead.x * 2 + WEAK_BEACH.x) / 3, y: (lead.y * 2 + WEAK_BEACH.y) / 3 });
      if (foe && !seen) { seen = true; yield 'kuningas'; }
      yield* this.wait(5 * TPS);
    }
    if (!over()) throw new Error(`Maihinnousu ei riittänyt: ${troops().length} sotilasta elossa`);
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
