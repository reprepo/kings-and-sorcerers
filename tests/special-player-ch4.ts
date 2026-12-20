// Erikoisjoukkotutoriaalin lopputaistelun pelaaja: pelaa kuten taitava ihminen. Käyttää vain pelin julkista rajapintaa, joten sama ajuri
// käy testiin ja selaimeen. yield = yksi simulaatioaskel, yield 'teksti' = merkki katsojalle.
import { BREACH, CAMP, COURTYARD, FOE_KING, WALL_X } from '../src/sim/tutorial-special-map';
import { T, TPS, type BuildingKind, type BuildingView, type CommandSpec, type EnemyBuildingView, type EnemyView, type Faction, type GameView, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

export type Play = Generator<string | undefined, void, undefined>;
type Recruit = UnitKind & ProductKind;

const MINUTE = 60 * TPS;
const LINE: readonly UnitKind[] = ['swordsman', 'spearman', 'shieldBearer', 'giant', 'cavalry'];
const SHOOTERS: readonly UnitKind[] = ['archer', 'centaur', 'sorcerer', 'necromancer', 'weatherMage'];
const FIGHTERS: readonly UnitKind[] = [...LINE, ...SHOOTERS, 'mole'];
const FLYERS: readonly UnitKind[] = ['flyingWagon', 'griffinRider', 'fighter', 'bomber'];
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (b: { x: number; y: number; size: number }): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });

const LINE_POST: Vec = { x: 33.5, y: 47.5 }, SHOOT_POST: Vec = { x: 30.5, y: 47.5 }, KING_POST: Vec = { x: 24.5, y: 46.5 };
const TRAPS: readonly Vec[] = [{ x: 37.5, y: 47.5 }, { x: 36, y: 47.5 }];
const BRIDGEHEAD: Vec = { x: 50.5, y: 47.5 }, HOLD: Vec = { x: 55, y: 47.5 };
/** Piirityksen asemat: kilvet ja miekat edessä, jouset ja katapultit niiden takana. */
interface Siege { line: Vec; shoot: Vec; guns: Vec }
const CAMP_SIEGE: Siege = { line: { x: 52.5, y: 47.5 }, shoot: { x: 50.5, y: 47.5 }, guns: { x: 49.8, y: 47.5 } };
const WALL_SIEGE: Siege = { line: { x: 66.5, y: 40.5 }, shoot: { x: 64.5, y: 40.5 }, guns: { x: 63.5, y: 40.5 } };

class Player {
  private begun: number;
  private away = false;   // armeija on liikkeellä: kotiin jäävät vain uudet joukot
  constructor(readonly g: TutorialGame, readonly faction: Faction) { this.begun = this.view.tick; }

  // ---- Mitä pelaaja näkee ----
  get view(): GameView { return this.g.view(); }
  get over(): boolean { return this.view.result !== null; }
  get seconds(): number { return (this.view.tick - this.begun) / TPS; }
  done(id: string): boolean { return this.g.tutorialState().checklist.find((c) => c.id === id)?.done ?? false; }
  own(...kinds: UnitKind[]): OwnView[] { return this.view.own.filter((u) => !u.thrall && !u.lost && kinds.includes(u.kind) && (u.live || this.view.tick - u.seenAt < 40 * TPS)); }
  house(kind: BuildingKind): BuildingView | undefined { return this.view.buildings.find((b) => b.kind === kind && b.progress >= 1); }
  foes(at: Vec, r: number): EnemyView[] { return this.view.enemies.filter((e) => gap(e, at) <= r).sort((a, b) => gap(a, at) - gap(b, at)); }

  // ---- Käskyt ----
  order(us: readonly OwnView[], spec: Omit<CommandSpec, 'unitIds'>): void { if (us.length > 0) this.g.command({ ...spec, unitIds: us.map((u) => u.id) }); }
  move(us: readonly OwnView[], to: Vec): void { this.order(us, { kind: 'move', points: [to] }); }
  attack(us: readonly OwnView[], to: Vec): void { this.order(us, { kind: 'attack', points: [{ x: to.x, y: to.y }] }); }
  *wait(ticks: number): Play { for (let i = 0; i < ticks && !this.over; i++) yield; }

  // ---- Talous ----
  private recruit(kind: Recruit, at: BuildingKind, n: number): void {
    const b = this.house(at);
    if (!b) return;
    const queued = b.queue.filter((q) => q.kind === kind).length;
    if (this.own(kind).length + queued < n && b.queue.length < 3 && this.g.canTrain(b.id, kind) === 'ok') this.g.train(b.id, kind);
  }
  private army(): readonly [Recruit, BuildingKind, number][] {
    const brute = this.faction === 'brute';
    return [
      ['worker', 'castle', 18], ['minicommander', 'castle', 2], ['catapult', 'workshop', 5],
      ...(brute ? [['powderCart', 'workshop', 2], ['giant', 'barracks', 3], ['necromancer', 'manaFountain', 2]] satisfies [Recruit, BuildingKind, number][] : [['mole', 'workshop', 3], ['weatherMage', 'manaFountain', 2], ['griffinRider', 'airComplex', 2]] satisfies [Recruit, BuildingKind, number][]),
      ['swordsman', 'barracks', 10], ['archer', 'barracks', 14], ['shieldBearer', 'barracks', 3], ['spearman', 'barracks', 5], ['centaur', 'stable', 5], ['messenger', 'castle', 3],
    ];
  }
  private build(kind: BuildingKind, near: Vec, crew = 3): boolean {
    for (let r = 0; r <= 8; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const at = { x: Math.floor(near.x) + dx, y: Math.floor(near.y) + dy };
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || this.g.canPlace(kind, at) !== 'ok') continue;
      this.order(this.own('worker').slice(0, crew), { kind: 'build', building: kind, points: [at] });
      return true;
    }
    return false;
  }
  private trees(): Vec {
    const { terrain } = this.view.chart, N = Math.sqrt(terrain.length), found: Vec[] = [];
    for (let t = 0; t < terrain.length; t++) {
      const p = { x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 };
      if (terrain[t] === T.FOREST && gap(p, { x: 11.5, y: 33.5 }) < 7) found.push(p);
    }
    return found[(this.view.tick * 7) % Math.max(1, found.length)] ?? { x: 26.5, y: 62.5 };
  }
  private economy(): void {
    const { gold, wood, foodCap, foodUsed } = this.view.resources, workers = this.own('worker');
    const site = this.view.buildings.find((b) => b.progress < 1), cutters = workers.filter((u) => u.job === 'wood').length;
    const mine = this.view.mines.find((m) => m.gold > 0 && m.x < 20 && m.workers < m.maxWorkers);
    workers.filter((u) => !u.job && u.state === 'idle').forEach((u, i) => this.order([u], { kind: 'gather', points: [mine && (cutters + i >= 6 || wood > gold + 700) ? { x: mine.x + 1, y: mine.y + 1 } : this.trees()] }));
    const cutter = workers.find((u) => u.job === 'wood' && u.carrying === null);
    if (mine && wood > gold + 700 && cutter && cutters > 2) this.order([cutter], { kind: 'gather', points: [{ x: mine.x + 1, y: mine.y + 1 }] }); // puuta kertyy yli tarpeen
    if (site) { if (!workers.some((u) => u.job === 'build')) this.order(workers.slice(0, 2), { kind: 'assist', points: [], targetId: site.id }); }
    else if (foodCap - foodUsed < 10 && gold > 60 && wood > 60) this.build('farm', { x: 14, y: 64 }, 2);
    else if (this.view.buildings.filter((b) => ['archerTower', 'cannonTower'].includes(b.kind) && b.x > 27).length < 4 && gold > 250 && wood > 320) this.build('archerTower', { x: 31, y: 50 });
    const smith = this.house('blacksmith');
    if (smith && smith.queue.length === 0) for (const kind of ['weapons', 'armor'] as const) if (this.g.canTrain(smith.id, kind) === 'ok') { this.g.train(smith.id, kind); break; }
    for (const [kind, at, n] of this.army()) this.recruit(kind, at, n);
    if (gold > 900) for (const [kind, n] of [['swordsman', 18], ['archer', 20]] as const) this.recruit(kind, 'barracks', n); // rikas kasvattaa armeijaa
  }

  // ---- Puolustus ----
  private home(...kinds: UnitKind[]): OwnView[] { return this.own(...kinds).filter((u) => u.x < 42); }
  private defend(): void {
    const foe = this.foes({ x: 28, y: 48 }, 17)[0], idle = (us: OwnView[]): OwnView[] => us.filter((u) => u.state === 'idle' && u.live);
    if (foe) {
      const flying = FLYERS.includes(foe.kind);
      this.attack(idle(this.home(...(flying ? SHOOTERS : FIGHTERS))), foe);
      const gun = this.foes({ x: 28, y: 48 }, 22).find((e) => !FLYERS.includes(e.kind));
      if (gun) this.attack(idle(this.home('catapult')), gun);
    } else {
      this.move(idle(this.home(...LINE, 'mole')).filter((u) => gap(u, LINE_POST) > 4), LINE_POST);
      this.move(idle(this.home(...SHOOTERS, 'catapult', 'minicommander', 'griffinRider', 'flyingWagon')).filter((u) => gap(u, SHOOT_POST) > 4), SHOOT_POST);
    }
    const wagon = this.view.enemies.find((e) => e.kind === 'flyingWagon' || e.kind === 'griffinRider');
    if (wagon) this.order(this.own('griffinRider').filter((u) => u.state === 'idle'), { kind: 'attack', points: [{ x: wagon.x, y: wagon.y }], targetId: wagon.id });
    if (gap(this.own('commander')[0] ?? KING_POST, KING_POST) > 4) this.move(this.own('commander'), KING_POST);
    this.home('powderCart').forEach((u, i) => {
      const at = TRAPS[i % TRAPS.length]!;
      if (!u.trap && u.state === 'idle') this.order([u], { kind: 'move', points: [at], trap: true });
    });
    for (const u of this.own('necromancer')) if (!u.autocast?.raiseDead) this.order([u], { kind: 'none', points: [], autocast: { spell: 'raiseDead', on: true } });
  }
  /** Säävelho: muta kapeaan kohtaan ja salama joukon keskelle. */
  private spells(): void {
    for (const u of this.own('weatherMage').filter((o) => o.live)) {
      const near = this.foes(u, 8).filter((e) => !FLYERS.includes(e.kind)), crowd = near.find((e) => near.filter((o) => gap(o, e) < 2).length >= 3), air = this.foes(u, 6.5).find((e) => FLYERS.includes(e.kind));
      if ((u.mana ?? 0) >= 60 && (air || crowd) && gap(air ?? crowd!, u) < 6.8) this.order([u], { kind: 'cast', spell: 'lightning', points: [{ x: (air ?? crowd!).x, y: (air ?? crowd!).y }] });
    }
  }
  /** Kadonneiden perään lähetetään viestinviejä: vasta sen palattua kaatuneet eivät enää vie ruokaa. */
  private ask(): void {
    const stale = this.view.own.filter((u) => !u.live && !u.lost && !u.thrall && !u.awaiting && u.kind !== 'messenger' && u.kind !== 'pigeon' && this.view.tick - u.seenAt > 40 * TPS);
    if (stale.length > 0 && this.own('messenger').some((u) => u.live && !u.busy)) this.move(stale, SHOOT_POST);
  }
  *manage(seconds = 1): Play {
    for (let i = 0; i < seconds && !this.over; i++) {
      this.economy();
      this.defend();
      this.spells();
      if (Math.round(this.seconds) % 15 === 0) this.ask();
      yield* this.wait(TPS);
    }
  }

  // ---- Hyökkäys ----
  private waveId = 0;
  private waveAt = -1e9;
  /** Hyvä hetki lähteä: edellinen aalto on torjuttu kotona, ja seuraavaan on vielä aikaa. */
  private lull(): boolean {
    for (const e of this.view.log) if (e.msg?.k === 'campRaid' && e.id > this.waveId) { this.waveId = e.id; this.waveAt = this.view.tick; }
    const since = (this.view.tick - this.waveAt) / TPS;
    return since > 50 && this.foes({ x: 34, y: 48 }, 24).length === 0;
  }
  private troops(): OwnView[] { return this.own(...FIGHTERS).filter((u) => u.x > 42); }
  private strength(): number { return this.own(...FIGHTERS).length; }
  /** Piiritys: rivi ja ampujat asemissa, katapultit tulittavat kohteita yksi kerrallaan. Lähelle tulevat viholliset torjutaan. */
  private *siege(at: Siege, targets: () => EnemyBuildingView[], limit: number): Play {
    for (let t = 0; t < limit && !this.over && targets().length > 0 && this.troops().length + this.home(...FIGHTERS).length >= 10 && this.own('catapult').length > 0; t++) {
      // Rivi pitää paikkansa tornien kantaman ulkopuolella: vihollinen tulee sen luo, kun katapultit tulittavat.
      const late = (us: OwnView[], to: Vec, r: number): OwnView[] => us.filter((u) => u.state === 'idle' && gap(u, to) > r);
      if (t % 2 === 0) {
        for (const [us, to] of [[this.front(...LINE, 'mole'), at.line], [this.front(...SHOOTERS), at.shoot]] as const) this.order(late(us, to, 3.5), { kind: 'move', points: [to], fight: true, hold: true });
        this.move(this.front('minicommander').filter((u) => gap(u, at.shoot) > 3), at.shoot);
        const b = targets().sort((a, c) => gap(mid(a), at.guns) - gap(mid(c), at.guns))[0]!;
        for (const gun of this.front('catapult').filter((u) => u.state === 'idle')) this.order([gun], { kind: 'attack', points: [mid(b)], targetId: b.id });
      }
      yield* this.manage();
    }
  }
  private squad = new Set<number>();
  private front(...kinds: UnitKind[]): OwnView[] { return this.own(...kinds).filter((u) => this.squad.has(u.id)); }
  private enlist(): void { for (const u of this.own(...FIGHTERS, 'catapult', 'minicommander')) this.squad.add(u.id); }
  private known(): EnemyBuildingView[] {
    const { chart } = this.view;
    return [...chart.buildings.values()] as unknown as EnemyBuildingView[];
  }

  *play(): Play {
    yield* this.manage(2);
    yield 'alku';
    // Ensimmäiset aallot torjutaan kotona: armeija kasvaa samalla.
    while (!this.over && !(this.lull() && this.seconds > 200 && this.strength() >= 38 && this.own('catapult').length >= 4)) yield* this.manage();
    yield 'armeija';
    while (!this.over) {
      if (this.seconds > 30 * 60) throw new Error(`Lopputaistelu ei ratkennut 30 minuutissa: ${this.state()}`);
      yield* this.assault();
      while (!this.over && !(this.lull() && this.strength() >= 36 && this.own('catapult').length >= 4)) yield* this.manage();
    }
  }
  state(): string {
    const { gold, wood, foodUsed, foodCap } = this.view.resources, n = (k: UnitKind): number => this.own(k).length;
    return `${Math.round(this.seconds)} s, kulta ${Math.round(gold)} puu ${Math.round(wood)} ruoka ${foodUsed}/${foodCap}, ${(['worker', ...LINE, ...SHOOTERS, 'mole', 'catapult', 'powderCart', 'minicommander'] as const).map((k) => `${k} ${n(k)}`).join(' ')}; ${this.g.tutorialState().checklist.filter((c) => c.done).map((c) => c.id).join(' ')}`;
  }
  private *assault(): Play {
    this.squad.clear();
    this.enlist();
    this.away = true;
    const camp = (): EnemyBuildingView[] => this.known().filter((b) => ['cannonTower', 'archerTower'].includes(b.kind) && gap(mid(b), CAMP) < 8);
    // Nopeat eivät ryntää edeltä leirin torneja päin: kaikki kokoontuvat ensin sillan itäpäähän.
    this.order(this.front(...FIGHTERS, 'catapult', 'minicommander'), { kind: 'move', points: [BRIDGEHEAD], fight: true, hold: true });
    yield* this.manage(25);
    yield 'silta';
    yield* this.siege(CAMP_SIEGE, camp, 180);
    yield 'leiri';
    if (this.front(...FIGHTERS).length < 10) { this.retreat(); return; }
    // Ilman leiriä maa-aaltoja ei tule: pidetään paikka, ettei sitä rakenneta uudestaan, ja haetaan täydennystä ennen muuria.
    for (let t = 0; t < 150 && !this.over && !(this.front(...FIGHTERS).filter((u) => u.x > 46).length >= 36 && this.front('catapult').filter((u) => u.x > 46).length >= 3); t++) {
      if (t % 5 === 0) {
        this.enlist();
        for (const [us, to] of [[this.front(...LINE, 'mole'), HOLD], [this.front(...SHOOTERS, 'catapult', 'minicommander'), BRIDGEHEAD]] as const) this.order(us.filter((u) => u.state === 'idle' && gap(u, to) > 4), { kind: 'move', points: [to], fight: true });
      }
      yield* this.manage();
    }
    if (this.front(...FIGHTERS).length < 20) { this.retreat(); return; }
    yield 'taydennys';
    const gapOpen = (): boolean => !this.known().some((b) => b.x === WALL_X && Math.abs(b.y - Math.floor(BREACH.y)) <= 1);
    yield* this.siege(WALL_SIEGE, () => (gapOpen() ? [] : this.known().filter((b) => b.x === WALL_X && Math.abs(b.y - Math.floor(BREACH.y)) <= 1)), 120);
    yield 'muuri';
    this.order(this.front(...FIGHTERS), { kind: 'none', points: [], hold: false });
    // M.O.L.E:t kaivautuvat muurin ali suoraan kuninkaan viereen samalla, kun muut tulevat aukosta.
    this.order(this.own('mole'), { kind: 'attack', points: [FOE_KING], burrow: true });
    for (let t = 0; t < 60 && !this.over && this.front(...FIGHTERS).length >= 8; t++) {
      const king = this.view.enemies.find((e) => e.kind === 'commander'), men = this.front(...LINE, ...SHOOTERS), moles = this.own('mole').filter((u) => !u.burrowed && u.x > WALL_X), lead = men.reduce<OwnView | undefined>((a, b) => (!a || b.x > a.x ? b : a), undefined);
      if (!lead) break;
      if (t % 4 === 0) {
        this.order(men, { kind: 'attack', points: [king ? { x: king.x, y: king.y } : FOE_KING], ...(king && t > 8 ? { targetId: king.id } : {}) });
        if (king) this.order(moles, { kind: 'attack', points: [{ x: king.x, y: king.y }], targetId: king.id });
        this.attack(this.front('catapult').filter((u) => u.state === 'idle'), COURTYARD);
        this.move(this.front('minicommander'), { x: lead.x - 4, y: lead.y });
      }
      yield* this.manage();
    }
    this.retreat();
  }
  private retreat(): void { this.away = false; this.order(this.front(...FIGHTERS, 'catapult', 'minicommander'), { kind: 'move', points: [SHOOT_POST], hold: false }); this.squad.clear(); }
  get busy(): boolean { return this.away; }
}

/** Pelaa lopputaistelun, kunnes vihollisen kuningas kaatuu. Toimii myös suoraan aloitetussa vaiheessa (createTutorial(puoli, 'special', SPECIAL_FINALE)). */
export function* finalePlay(g: TutorialGame, faction: Faction): Generator<string | undefined, void, undefined> { yield* new Player(g, faction).play(); }
export { Player as FinalePlayer, MINUTE };
