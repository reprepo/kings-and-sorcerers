// Saaristotutoriaalin lopputaistelun vihollinen: pääsaaren puolustus ja varajoukot, kaatuneiden täydennys sekä ajoittaiset
// hyökkäysaallot pelaajan saarille. Jokainen asia on kiinni rakennuksesta: kun pelaaja tuhoaa sen, asia loppuu.
import { say } from './belief';
import { canPlaceOn } from './buildings';
import { isMain, isShip } from './data';
import { centreOf } from './places';
import { embark } from './transport';
import { findFreeBuildSpot } from './tutorial-kit';
import type { FoeOptions, SeaKit } from './tutorial-sea-kit';
import { EAST_SEA, EAST_SHORE, GOLD_LANDING, GOLD_MAIN, HOME_SEA, ISLANDS, LOOKOUT, RAID_TARGET, type SeaIsland } from './tutorial-sea-map';
import { TPS, type BuildingKind, type UnitKind, type Vec } from './types';
import { flies, isArmed } from './units';
import { dist, maxHpOf, vec, type Building, type Unit } from './world';

const THINK = TPS;               // näin monen askeleen välein vihollinen tekee päätöksiä

// ---- Rakennukset ----

/** Linnoitus ja parakit näkyvät alusta asti: vasen yläruutu. */
export const FORT: readonly [BuildingKind, number, number][] = [['fortress', 78, 22], ['barracks', 81, 26]];
/** Nämä vihollinen rakentaa vasta lopputaisteluun: telakka etelärannalle ja ilmakeskus linnoituksen pohjoispuolelle. */
const WORKS: readonly [BuildingKind, number, number][] = [['shipyard', 75, 37], ['airComplex', 81, 16]];
/** Lopputaistelun tornit: lounaisranta vahva, luoteisranta heikompi, loput kuninkaan ympärillä. Rantatorni (COAST_TOWER) on näiden lisäksi. */
const TOWER_PLACES: readonly [BuildingKind, number, number][] = [
  ['cannonTower', 68, 31], ['archerTower', 70, 35], ['cannonTower', 72, 30],
  ['archerTower', 69, 14], ['cannonTower', 71, 17],
  ['archerTower', 76, 18], ['cannonTower', 73, 26],
  ['rocketTower', 75, 21], ['rocketTower', 75, 28],
];
/** Rakennukset, joiden tuhoaminen heikentää vihollista pysyvästi. */
export type FoeWork = 'fortress' | 'barracks' | 'shipyard' | 'airComplex';
export const FOE_WORKS: readonly FoeWork[] = ['fortress', 'barracks', 'shipyard', 'airComplex'];

/** Pystyttää vihollisen rakennuksen annettuun kohtaan tai sen viereen, jos pelaaja on rakentanut tielle. */
export function raise(k: SeaKit, kind: BuildingKind, x: number, y: number): void {
  const free = (p: Vec): boolean => canPlaceOn(k.w.ground[1]!, kind, p, 'archipelago') === 'ok';
  const at = free({ x, y }) ? { x, y } : kind === 'shipyard' ? k.yardSpot({ x: x + 1.5, y: y + 1.5 }) : findFreeBuildSpot(k.w, kind, { x, y });
  if (free(at)) k.raiseFoe(kind, at.x, at.y);
}

// ---- Puolustus ----

/** guard = vartioi paikkaansa, reserve = lähtee maihin nousseita vastaan, king = kuninkaan henkivartija. */
type Role = 'guard' | 'reserve' | 'king';
/** 'heavy' on factionin oma raskas joukko: Brutella jätti, Noblella M.O.L.E. */
interface Post { at: Vec; o: FoeOptions & { leash: number }; role?: Role; units: readonly (UnitKind | 'heavy')[] }
const roam = (leash: number): Post['o'] => ({ hold: false, leash });
/** Maajoukot ja hävittäjät saavat ajaa takaa liekansa verran; taistelulaiva pitää paikkansa. Mikään lieka ei yllä kultasaarelle. */
const POSTS: readonly Post[] = [
  // Lounaisranta
  { at: { x: 68.5, y: 34.5 }, o: roam(10), units: ['swordsman', 'swordsman', 'swordsman', 'spearman', 'spearman', 'spearman', 'archer', 'archer', 'archer'] },
  { at: { x: 71.5, y: 33.5 }, o: { leash: 6 }, units: ['catapult', 'catapult', 'archer'] },
  // Luoteisranta
  { at: { x: 69.5, y: 16.5 }, o: roam(10), units: ['swordsman', 'swordsman', 'spearman', 'archer', 'archer'] },
  { at: { x: 72.5, y: 15.5 }, o: { leash: 6 }, units: ['catapult'] },
  // Varajoukot linnoituksella
  { at: { x: 77.5, y: 28.5 }, o: roam(10), role: 'reserve', units: ['heavy', 'cavalry', 'cavalry', 'swordsman', 'swordsman', 'swordsman', 'spearman', 'spearman', 'archer', 'archer', 'archer'] },
  // Kuninkaan henkivartijat
  { at: { x: 75.5, y: 24.5 }, o: roam(6), role: 'king', units: ['heavy', 'swordsman', 'swordsman', 'spearman', 'archer', 'archer', 'catapult'] },
  // Laivat rantojen edustalla
  { at: { x: 61.5, y: 34.5 }, o: { leash: 5 }, units: ['battleship'] },
  { at: { x: 63.5, y: 37.5 }, o: roam(5), units: ['fighterShip', 'fighterShip'] },
  { at: { x: 62.5, y: 11.5 }, o: roam(6), units: ['fighterShip', 'antiAirShip'] },
  // Ilmajoukot
  { at: { x: 77.5, y: 20.5 }, o: roam(12), units: ['fighter', 'fighter', 'fighter'] },
];

/** Yhden puolustajan paikka. Kaatuneen tilalle tulee uusi joukko samasta rakennuksesta. */
interface Slot { kind: UnitKind; at: Vec; o: Post['o']; role: Role; id: number; home: boolean }
type Branch = 'land' | 'sea' | 'air';
const branchOf = (kind: UnitKind): Branch => (isShip(kind) ? 'sea' : flies(kind) ? 'air' : 'land');
/** Mistä rakennuksesta täydennys tulee ja kuinka usein (askelia). Linnoituksen pitää aina olla pystyssä. */
const SOURCE: Record<Branch, { from: FoeWork; every: number }> = {
  land: { from: 'barracks', every: 22 * TPS }, sea: { from: 'shipyard', every: 60 * TPS }, air: { from: 'airComplex', every: 45 * TPS },
};
const LANDING_FORCE = 3;         // näin monen aseistetun maihin nousseen kimppuun varajoukot lähtevät
const COAST_WATCH = 33;          // näin kaukana saaren keskeltä rantaa tulittavan laivan kimppuun käydään
const HUNT_TICKS = 5 * TPS;

// ---- Hyökkäysaallot ----

export type RaidKind = 'ships' | 'air' | 'landing';
const RAID_ORDER: readonly RaidKind[] = ['ships', 'air', 'landing'];
/** Alun rauha, aaltojen väli ja ennakkovaroitus. Matka pelaajan saarille kestää vielä noin puoli minuuttia. */
export const CALM = 170 * TPS, RAID_EVERY = 90 * TPS, RAID_WARNING = 20 * TPS;
/** Aallot kovenevat joka kolmannella (kerran kierroksessa), kunnes viimeinen taso on saavutettu. 'own' on factionin oma lisä. */
const RAIDS: Record<RaidKind, readonly (readonly UnitKind[])[]> = {
  ships: [['fighterShip', 'fighterShip'], ['fighterShip', 'fighterShip', 'fighterShip', 'antiAirShip'], ['fighterShip', 'fighterShip', 'fighterShip', 'antiAirShip', 'battleship']],
  air: [['bomber', 'bomber', 'fighter'], ['bomber', 'bomber', 'bomber', 'fighter', 'fighter'], ['bomber', 'bomber', 'bomber', 'bomber', 'fighter', 'fighter', 'fighter']],
  landing: [
    ['swordsman', 'swordsman', 'spearman', 'archer', 'archer'],
    ['swordsman', 'swordsman', 'swordsman', 'spearman', 'spearman', 'archer', 'archer', 'archer', 'cavalry'],
    ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'spearman', 'spearman', 'spearman', 'archer', 'archer', 'archer', 'archer', 'cavalry', 'cavalry', 'catapult'],
  ],
};
export const RAID_TOP = RAIDS.ships.length - 1;
/** Viimeisen tason oma lisä: Brute tuo tulilaivoja, lentävän vaunun ja jätin. Noblen erikoisjoukot eivät hyökkää mereltä, joten se tuo lisää tavallisia. */
const OWN_EXTRA: Record<'brute' | 'noble', Record<RaidKind, readonly UnitKind[]>> = {
  brute: { ships: ['fireShip', 'fireShip'], air: ['flyingWagon'], landing: ['giant'] },
  noble: { ships: ['fighterShip'], air: ['fighter'], landing: ['cavalry', 'cavalry'] },
};
const ESCORT = [0, 1, 2];        // maihinnousun saattajat tasoittain
const SHIP_LOAD = 8;             // näin monta sotilasta yhdessä kuljetuslaivassa
const RAIDERS_MAX = 18;          // uusi aalto odottaa, jos edellisistä on vielä näin monta elossa
const LANDING_PATIENCE = 40 * TPS; // näin kauan laiva yrittää yhteen paikkaan
const LANDINGS: Record<'home' | 'gold', readonly Vec[]> = {
  home: [EAST_SHORE, LOOKOUT, { x: 38.5, y: 80.5 }],
  gold: [{ x: 57.5, y: 46.5 }, { x: 58.5, y: 52.5 }, GOLD_LANDING],
};
/** Pommitettavat rakennukset tärkeysjärjestyksessä: joka aalto aloittaa eri kohdasta. */
const BOMB_TARGETS: readonly BuildingKind[] = ['shipyard', 'airComplex', 'barracks', 'lumberMill', 'blacksmith', 'farm'];

interface Ferry { id: number; attempt: number; since: number }
interface Raid { kind: RaidKind; tier: number; where: 'home' | 'gold'; ids: number[]; ferries: Ferry[]; n: number }

export class SeaFoe {
  private slots: Slot[] = [];
  private refillAt: Record<Branch, number> = { land: 0, sea: 0, air: 0 };
  private raids: Raid[] = [];
  private sent = 0;              // lähteneet aallot
  private nextAt = CALM - RAID_WARNING;
  private warned: { kind: RaidKind; where: 'home' | 'gold' } | null = null;

  constructor(private readonly k: SeaKit) {}

  /** Puolustus pystyyn: rakennukset, tornit, joukot, laivat ja hävittäjät. Pelaajan jo tuhoama linnoitus rakentuu uudestaan. */
  raiseGarrison(): void {
    const { k } = this, heavy: UnitKind = k.foe.faction === 'brute' ? 'giant' : 'mole';
    for (const [kind, x, y] of [...FORT, ...WORKS]) if (!this.stands(kind)) raise(k, kind, x, y);
    for (const [kind, x, y] of TOWER_PLACES) raise(k, kind, x, y);
    for (const { at, o, role, units } of POSTS) for (const name of units) {
      const kind = name === 'heavy' ? heavy : name, u = k.spawnFoe(kind, at, o);
      this.slots.push({ kind, at: vec(u), o, role: role ?? 'guard', id: u.id, home: true });
      if (role === 'reserve') k.setLeash(u, null); // varajoukkoja johdetaan itse
    }
    k.foe.king.hp = maxHpOf(k.w, k.foe.king);
  }

  stands(kind: BuildingKind): boolean { return this.building(kind) !== undefined; }
  private building(kind: BuildingKind): Building | undefined { return this.k.foeBuildings('foe').find((b) => b.kind === kind); }
  /** Saako vihollinen vielä uusia joukkoja tästä lajista. */
  private supplied(branch: Branch): boolean { return this.stands('fortress') && this.stands(SOURCE[branch].from); }
  private unit(id: number): Unit | undefined { return this.k.alive([id])[0]; }

  tick(): void {
    const { k } = this;
    if (k.stepTick % THINK !== 0) return;
    this.refill();
    this.defendLand();
    if (k.stepTick % HUNT_TICKS === 0) this.defendCoast();
    this.launchRaids();
    for (const r of this.raids) this.lead(r);
    this.raids = this.raids.filter((r) => r.ids.length + r.ferries.length > 0);
  }

  // ---- Täydennys ----

  /** Uuden joukon synnyinpaikka: oman rakennuksen edusta. */
  private muster(branch: Branch): Vec {
    const c = centreOf(this.building(SOURCE[branch].from)!);
    return branch === 'sea' ? { x: c.x, y: c.y + 2.5 } : { x: c.x, y: c.y + 2 };
  }
  private refill(): void {
    const { k } = this;
    for (const branch of ['land', 'sea', 'air'] as const) {
      const empty = this.slots.find((s) => branchOf(s.kind) === branch && !this.unit(s.id));
      if (!empty || !this.supplied(branch)) { this.refillAt[branch] = k.stepTick + SOURCE[branch].every; continue; }
      if (k.stepTick < this.refillAt[branch]) continue;
      this.refillAt[branch] = k.stepTick + SOURCE[branch].every;
      const u = k.spawnFoe(empty.kind, this.muster(branch), { hold: false, leash: null });
      empty.id = u.id;
      empty.home = branch !== 'land';
      if (branch !== 'land') this.tether(empty, u);
    }
  }
  /** Joukko on paikallaan (tai lentää ja purjehtii sinne itse): tästä lähtien lieka pitää sen siellä. */
  private tether(s: Slot, u: Unit): void {
    u.hold = s.o.hold ?? true;
    this.k.setLeash(u, { at: s.at, r: s.o.leash });
    if (dist(u, s.at) > 1.5) this.k.orderFoe([u], { kind: 'move', points: [s.at] });
  }

  // ---- Puolustus ----

  /** Varajoukot ja matkalla olevat täydennykset käyvät maihin nousseiden kimppuun. Kun saari on tyhjä, kaikki palaavat paikoilleen. */
  private defendLand(): void {
    const { k } = this, landed = k.own().filter((u) => k.ashore(u, 'foe') && isArmed(u.kind));
    const king = k.foe.king, front = landed.length >= LANDING_FORCE ? landed.reduce((a, b) => (dist(b, king) < dist(a, king) ? b : a)) : undefined;
    for (const s of this.slots) {
      const u = branchOf(s.kind) === 'land' && (s.role === 'reserve' || !s.home) ? this.unit(s.id) : undefined;
      if (!u || u.target !== 0) continue;
      if (front) {
        if (!u.active || dist(u.active.center, front) > 5) k.orderFoe([u], { kind: 'attack', points: [vec(front)] });
      } else if (dist(u, s.at) > 2.5) {
        if (!u.active || dist(u.active.center, s.at) > 1.5) k.orderFoe([u], { kind: 'move', points: [s.at], fight: true });
      } else if (!s.home) {
        s.home = true;
        if (s.role !== 'reserve') this.tether(s, u);
      }
    }
  }

  /** Saarta viimeksi tulittanut pelaajan laiva. */
  private raider(): Unit | undefined {
    const { k } = this, { at } = ISLANDS.foe;
    return k.own('battleship', 'flagship')
      .filter((u) => k.w.tick - u.foughtAt <= HUNT_TICKS && dist(u, at) <= COAST_WATCH)
      .sort((a, b) => dist(a, at) - dist(b, at))[0];
  }
  /** Vartiolaivat käyvät saarta tulittavan taistelulaivan tai lippulaivan kimppuun ja palaavat sitten paikoilleen. */
  private defendCoast(): void {
    const { k } = this, raider = this.raider();
    for (const s of this.slots) {
      const u = isShip(s.kind) && s.o.hold === false ? this.unit(s.id) : undefined;
      if (!u) continue;
      k.setLeash(u, raider ? { at: ISLANDS.foe.at, r: COAST_WATCH + 1 } : { at: s.at, r: s.o.leash });
      if (raider && u.target === 0) k.orderFoe([u], { kind: 'attack', points: [vec(raider)], targetId: raider.id });
    }
  }

  // ---- Aallot ----

  private possible(kind: RaidKind): boolean {
    return kind === 'air' ? this.supplied('air') : this.supplied('sea') && (kind === 'ships' || this.supplied('land'));
  }
  /** Varoitus ensin, aalto vasta RAID_WARNING myöhemmin. Jos rakennus tuhotaan sitä ennen, aalto jää tulematta. */
  private launchRaids(): void {
    const { k } = this;
    if (k.stepTick < this.nextAt) return;
    if (this.warned) {
      const { kind, where } = this.warned;
      this.warned = null;
      this.nextAt = k.stepTick + RAID_EVERY - RAID_WARNING;
      if (this.possible(kind)) this.launch(kind, where);
      return;
    }
    if (this.raids.reduce((sum, r) => sum + k.alive(r.ids).filter((u) => !k.ashore(u, 'gold')).length, 0) >= RAIDERS_MAX) return; // kultasaaren vallanneet eivät pidättele
    const kind = [0, 1, 2].map((i) => RAID_ORDER[(this.sent + i) % RAID_ORDER.length]!).find((r) => this.possible(r));
    if (!kind) return;
    // Joka toinen maihinnousu kohdistuu kultasaarelle, jos pelaajalla on siellä päärakennus.
    const round = Math.floor(this.sent / RAID_ORDER.length), where = kind === 'landing' && round % 2 === 1 && k.mainOn('gold') ? 'gold' : 'home';
    this.warned = { kind, where };
    this.nextAt = k.stepTick + RAID_WARNING;
    const at = kind === 'ships' ? HOME_SEA : kind === 'air' ? this.bombSpot(this.sent) : LANDINGS[where][0]!;
    say(k.w, k.me.belief!, { k: 'seaRaid', raid: kind, gold: where === 'gold' }, 'bad', at);
  }

  private launch(kind: RaidKind, where: 'home' | 'gold'): void {
    const { k } = this, n = this.sent++, tier = Math.min(RAID_TOP, Math.floor(n / RAID_ORDER.length));
    const units = [...RAIDS[kind][tier]!, ...(tier === RAID_TOP ? OWN_EXTRA[k.foe.faction][kind] : [])];
    const raid: Raid = { kind, tier, where, ids: [], ferries: [], n };
    const spawn = (u: UnitKind, at: Vec): Unit => {
      const unit = k.spawnFoe(u, at, { hold: false, leash: null, ...(u === 'bomber' ? { stance: 'dontAttack' } : {}) });
      raid.ids.push(unit.id);
      return unit;
    };
    if (kind === 'landing') {
      const sea = this.muster('sea');
      for (let i = 0; i < units.length; i += SHIP_LOAD) {
        const ship = k.spawnFoe('transportShip', sea, { leash: null });
        raid.ferries.push({ id: ship.id, attempt: i / SHIP_LOAD, since: k.stepTick });
        for (const u of units.slice(i, i + SHIP_LOAD)) { const rider = spawn(u, this.muster('land')); embark(ship, rider); rider.px = rider.x; rider.py = rider.y; }
        k.orderFoe([ship], { kind: 'unload', points: [LANDINGS[where][(i / SHIP_LOAD) % 3]!] });
      }
      for (let i = 0; i < ESCORT[tier]!; i++) spawn('fighterShip', sea);
    } else for (const u of units) spawn(u, this.muster(kind === 'air' ? 'air' : 'sea'));
    this.raids.push(raid);
  }

  /** Johtaa aaltoa kerran sekunnissa: joutilaat saavat uuden kohteen. */
  private lead(r: Raid): void {
    const { k } = this;
    r.ids = k.alive(r.ids).map((u) => u.id);
    for (const f of r.ferries) this.sail(r, f);
    r.ferries = r.ferries.filter((f) => this.unit(f.id));
    for (const u of k.alive(r.ids)) {
      if (u.thrall || u.aboard !== 0) continue;
      if (isShip(u.kind)) this.leadShip(r, u);
      else if (flies(u.kind)) this.leadFlyer(r, u);
      else this.leadSoldier(u);
    }
  }
  /** Kuljetus yrittää rantoja vuorotellen. Tyhjä laiva palaa telakalle ja poistuu. */
  private sail(r: Raid, f: Ferry): void {
    const { k } = this, ship = this.unit(f.id);
    if (!ship || ship.thrall) return;
    if (ship.cargo.length === 0) {
      const home = { x: 76.5, y: 43.5 };
      if (dist(ship, home) < 4) k.remove([ship.id]);
      else if (!ship.active) k.orderFoe([ship], { kind: 'move', points: [home] });
    } else if (!ship.active || k.stepTick - f.since > LANDING_PATIENCE) {
      if (!ship.active && k.stepTick - f.since < 3 * TPS) return;
      f.since = k.stepTick;
      k.orderFoe([ship], { kind: 'unload', points: [LANDINGS[r.where][++f.attempt % 3]!] });
    }
  }
  private nearest(from: Vec, of: readonly Unit[]): Unit | undefined {
    return of.reduce<Unit | undefined>((best, u) => (!best || dist(u, from) < dist(best, from) ? u : best), undefined);
  }
  private nearestHouse(from: Vec, island?: SeaIsland): Building | undefined {
    const { k } = this;
    return k.w.buildings.filter((b) => b.owner === 0 && b.hp > 0 && b.kind !== 'wall' && b.kind !== 'gate' && (!island || k.islandOf(centreOf(b)) === island))
      .reduce<Building | undefined>((best, b) => (!best || dist(centreOf(b), from) < dist(centreOf(best), from) ? b : best), undefined);
  }
  /** Laivat jahtaavat lähintä pelaajan laivaa; ilman kohdetta ne tulittavat satamaa. */
  private leadShip(r: Raid, u: Unit): void {
    const { k } = this;
    if (u.target !== 0) return;
    const prey = this.nearest(u, k.own().filter((o) => isShip(o.kind) && !o.dived));
    const house = prey ? undefined : this.nearestHouse(HOME_SEA);
    const to = prey ? vec(prey) : house ? centreOf(house) : r.kind === 'landing' ? EAST_SEA : HOME_SEA;
    if (u.active ? dist(u.active.center, to) > 3 : dist(u, to) > 4) k.orderFoe([u], { kind: 'attack', points: [to], ...(house ? { targetId: house.id } : {}) });
  }
  private bombTarget(n: number): Building | undefined {
    const mine = this.k.w.buildings.filter((b) => b.owner === 0 && b.done && b.hp > 0);
    const round = Math.floor(n / RAID_ORDER.length);
    for (let i = 0; i < BOMB_TARGETS.length; i++) {
      const b = mine.find((o) => o.kind === BOMB_TARGETS[(round + i) % BOMB_TARGETS.length]);
      if (b) return b;
    }
    return mine.find((b) => !isMain(b.kind));
  }
  private bombSpot(n: number): Vec { const b = this.bombTarget(n); return b ? centreOf(b) : vec(this.k.king); }
  /** Pommittajat pommittavat saarta tulittavaa laivaa tai tukikohdan rakennusta, hävittäjät lentävät edellä. */
  private leadFlyer(r: Raid, u: Unit): void {
    const { k } = this, gun = this.raider();
    if (u.kind === 'fighter') {
      if (u.target !== 0) return;
      const prey = this.nearest(u, k.own().filter((o) => flies(o.kind)));
      const to = prey ? vec(prey) : this.bombSpot(r.n);
      if (u.active ? dist(u.active.center, to) > 4 : dist(u, to) > 4) k.orderFoe([u], { kind: 'attack', points: [to] });
      return;
    }
    const now = u.active?.targetId ?? 0;
    if (now !== 0 && (this.unit(now) !== undefined || k.w.buildings.some((b) => b.id === now && b.hp > 0)) && (!gun || now === gun.id)) return;
    const house = gun ? undefined : this.bombTarget(r.n);
    if (gun) k.orderFoe([u], { kind: 'attack', points: [vec(gun)], targetId: gun.id });
    else if (house) k.orderFoe([u], { kind: 'attack', points: [centreOf(house)], targetId: house.id });
  }
  /** Maihin noussut etenee tukikohtaan ja käy sitten lähimmän rakennuksen tai joukon kimppuun. */
  private leadSoldier(u: Unit): void {
    const { k } = this;
    if (u.active || u.target !== 0 || u.siege !== 0) return;
    const island = k.islandOf(u);
    const goal = island === 'home' ? RAID_TARGET : island === 'gold' ? GOLD_MAIN : undefined;
    if (goal && dist(u, goal) > 6 && !this.nearHouse(u)) { k.orderFoe([u], { kind: 'attack', points: [goal], stance: 'fireAtWill' }); return; }
    const house = island ? this.nearestHouse(u, island) : undefined;
    const man = island ? this.nearest(u, k.own().filter((o) => k.ashore(o, island))) : undefined;
    if (house && (!man || dist(centreOf(house), u) < dist(man, u))) k.orderFoe([u], { kind: 'attack', points: [centreOf(house)], targetId: house.id, stance: 'fireAtWill' });
    else if (man) k.orderFoe([u], { kind: 'attack', points: [vec(man)], stance: 'fireAtWill' });
  }
  private nearHouse(u: Unit): boolean {
    const b = this.nearestHouse(u);
    return b !== undefined && dist(centreOf(b), u) < 6;
  }
}
