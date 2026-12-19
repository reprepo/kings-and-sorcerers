// Saaristotutoriaalin vaiheiden yhteinen pohja: vaiheen rajapinta (SeaStep) ja apurit, joilla vaiheet lukevat ja muuttavat
// maailmaa (SeaKit). Luvut ovat omissa tiedostoissaan (tutorial-sea-ch1..4.ts) ja ohjaaja tiedostossa tutorial-sea.ts.
import { addGhost, observeOwn, planningMap, seeWorld, syncHoldings } from './belief';
import { addBuilding, canPlaceOn, finishBuilding, removeDestroyed } from './buildings';
import { drawDisc, emptyChart } from './chart';
import { BUILDINGS, TOWER_UPGRADES, isMain, isShip, isTowerUpgrade, satisfiesBuilding, trainInfo } from './data';
import { halt } from './movement';
import { drop, makeOrder, receiveOrder } from './orders';
import { findPath, slotsAround } from './path';
import { ringSpot, tilesOf } from './places';
import { islandAt, isSea } from './regions';
import { updateRoutes } from './routes';
import { ensureFoodRoom, ensureFunds, findFreeBuildSpot, foodUsed } from './tutorial-kit';
import { HARBOUR, HOME_SEA, ISLANDS, MEADOW, PLAYER_BASE, type SeaIsland } from './tutorial-sea-map';
import {
  T, idx, inMap,
  type BuildingKind, type CommandSpec, type Faction, type Letter, type ProductKind, type Stance, type TrainableKind, type TutorialChecklistItem,
  type TutorialPermissions, type TutorialSpotlight, type UnitKind, type Vec,
} from './types';
import { flies, isTrainable, sketches } from './units';
import { addUnit, dist, maxHpOf, tileOf, vec, type Building, type Player, type Unit, type World } from './world';

/** Vaiheiden järjestys ja tunnisteet. Indeksi on TutorialState.stepIndex. */
export const SEA_STEPS = [
  'row', 'shipyard', 'transport', 'sea_orders',
  'convoy', 'enemy_landing', 'ship_repair', 'sea_forgery', 'special_ship',
  'air_defense', 'air_complex', 'air_battle', 'island_capture',
  'winter_ice', 'bombardment', 'final_battle',
] as const;
export type SeaStepId = (typeof SEA_STEPS)[number];
export const seaStep = (id: SeaStepId): number => SEA_STEPS.indexOf(id);
export const SEA_FINALE = SEA_STEPS.length - 1;

/** Mitä vaihe vaatii pelaajalta juuri nyt: näin monta tätä joukkoa tai rakennusta. Varat ja ruokatila täydennetään puuttuviin. */
export interface SeaNeed { kind: BuildingKind | ProductKind; n: number }

/** Vaiheen kortin sisältö. Muut TutorialState-kentät täyttää ohjaaja. */
export interface SeaCard {
  titleEn: string; titleFi: string;
  bodyEn: string; bodyFi: string;
  tipEn?: string; tipFi?: string;
  checklist: TutorialChecklistItem[];
  /** key vaihtuu, kun kohde vaihtuu: uusi key käynnistää lavavalon uudestaan. Ei saa vaihtua liikkuvan kohteen paikan mukana. */
  spotlight: TutorialSpotlight | null;
  canContinue?: boolean;
  slowMoHint?: boolean; // oletus true
}

/** Yksi vaihe. Tila on vaiheen luovan funktion sulkeumassa, joten jokaisella ottelulla on oma tilansa. */
export interface SeaStep {
  readonly id: SeaStepId;
  /** Kutsutaan kerran, kun vaihe alkaa (myös silloin, kun edellinen ohitettiin). */
  enter?(k: SeaKit): void;
  /** Kutsutaan jokaisen sim-askeleen jälkeen, kun vaihe on käynnissä: käsikirjoitetut tapahtumat ja edistymisen seuranta. */
  tick?(k: SeaKit): void;
  /** Mitä vaihe vaatii pelaajalta juuri nyt. Ohjaaja pitää varat ja ruokatilan riittävinä, joten menetetyn voi aina tehdä uudestaan. */
  needs?(k: SeaKit): SeaNeed[];
  done(k: SeaKit): boolean;
  /** Ohita vaihe: tekee valmiiksi kaiken, mitä seuraavat vaiheet olettavat, ja siivoaa vaiheen viholliset. */
  skip(k: SeaKit): void;
  card(k: SeaKit): SeaCard;
  /** Pelaajan hyväksytty käsky ennen sen lähettämistä. */
  onCommand?(k: SeaKit, spec: CommandSpec): void;
  /** Pelaajan väärennetty viesti meni läpi. */
  onForgeLetter?(k: SeaKit, unitId: number, letter: Letter): void;
  /** Jatka-nappi (vain, kun card.canContinue). */
  onContinue?(k: SeaKit): void;
}

export interface FoeOptions {
  stance?: Stance;    // oletus fireAtWill (aseettomilla dontAttack)
  hold?: boolean;     // pitää paikkansa eikä lähde kohteen perään, oletus true
  rooted?: boolean;   // ei liiku koskaan
  hp?: number;        // osuus täydestä kestosta, oletus 1
  /** Näin kauas synnyinpaikastaan vihollinen saa mennä; kauempaa ohjaaja palauttaa sen. null = vapaa (käsikirjoitettu hyökkääjä). Oletus 8. */
  leash?: number | null;
}

export const chk = (id: string, done: boolean, labelEn: string, labelFi: string, optional = false): TutorialChecklistItem =>
  ({ id, done, labelEn, labelFi, ...(optional ? { optional: true } : {}) });

const STRAY_SECONDS = 5;

export class SeaKit {
  /** Askelia nykyisen vaiheen alusta. */
  stepTick = 0;
  /** Vihollisten liekaympyrät (keepFoesHome). */
  private leashes = new Map<number, { at: Vec; r: number }>();
  /** Montako sekuntia viestinviejä on ollut joutilaana yhteyden ulkopuolella (recallMessengers). */
  private strays = new Map<number, number>();

  constructor(readonly w: World, readonly faction: Faction, readonly perms: () => TutorialPermissions) {}

  get me(): Player { return this.w.players[0]!; }
  get foe(): Player { return this.w.players[1]!; }
  get king(): Unit { return this.me.king; }
  /** Noblella sukellusvene, Brutella tulilaiva. */
  get specialShip(): 'fireShip' | 'submarine' { return this.faction === 'brute' ? 'fireShip' : 'submarine'; }

  // ---- Pelaajan joukot ja rakennukset ----

  /** Pelaajan elossa olevat, omassa hallinnassa olevat joukot. */
  own(...kinds: UnitKind[]): Unit[] {
    return this.w.units.filter((u) => u.owner === 0 && !u.dead && !u.thrall && (kinds.length === 0 || kinds.includes(u.kind)));
  }
  count(kind: UnitKind): number { return this.own(kind).length; }
  /** Pelaajan valmiit tai (done = false) kaikki rakennukset. Päärakennuksen taso täyttää myös alemman vaatimuksen. */
  buildings(kind: BuildingKind, done = true): Building[] {
    return this.w.buildings.filter((b) => b.owner === 0 && b.hp > 0 && (b.done || !done) && satisfiesBuilding(b.kind, kind));
  }
  hasDone(kind: BuildingKind): boolean { return this.buildings(kind).length > 0; }
  building(kind: BuildingKind): Building | undefined { return this.buildings(kind)[0] ?? this.buildings(kind, false)[0]; }
  /** Pelaajan valmis päärakennus, joka on annetulla saarella. */
  mainOn(island: SeaIsland): Building | undefined {
    return this.w.buildings.find((b) => b.owner === 0 && b.hp > 0 && b.done && isMain(b.kind) && this.islandOf({ x: b.x + 1.5, y: b.y + 1.5 }) === island);
  }

  // ---- Paikat ----

  islandOf(p: Vec): SeaIsland | null {
    const id = islandAt(this.w.regions, p);
    if (id === 0) return null;
    for (const key of Object.keys(ISLANDS) as SeaIsland[]) if (islandAt(this.w.regions, ISLANDS[key].at) === id) return key;
    return null;
  }
  /** Seisooko joukko saaren maalla (ei kyydissä, ei soutamassa, ei ilmassa). */
  ashore(u: Unit, island: SeaIsland): boolean {
    return u.aboard === 0 && !u.rowing && !isShip(u.kind) && !flies(u.kind) && this.islandOf(u) === island;
  }
  /** Lähin vesiruutu pisteen luota (laivojen synnyinpaikat ja käskyt). */
  seaNear(p: Vec): Vec {
    return slotsAround(this.w.ground[0]!, p, 1, undefined, false, 'sail')[0] ?? p;
  }
  /** Lähin kuljettava maaruutu. */
  landNear(p: Vec): Vec { return slotsAround(this.w.ground[0]!, p, 1)[0] ?? p; }

  // ---- Kartta ----

  /** Piirtää pelaajan kartalle oikean maaston ympyrästä (esim. kohdesaari ennen maihinnousua). Ei näytä vihollisia. */
  reveal(at: Vec, r: number): void {
    const b = this.me.belief;
    if (!b) return;
    // Vihollisen rakennuksia ei paljasteta: niiden alla näytetään tyhjä maa.
    drawDisc(b.chart, this.bareGround(), at.x, at.y, r, this.w.tick);
    b.chartVersion++;
  }
  /** Maasto ilman vihollisen rakennuksia. */
  private bareGround(): Uint8Array {
    const g = this.w.ground[0]!.slice();
    for (const b of this.w.buildings) {
      if (b.owner === 0) continue;
      for (const t of tilesOf(b, this.w.mapSize)) g[t] = T.GRASS;
    }
    return g;
  }
  /** Päivittää pelaajan tiedon heti, kun ohjaaja on lisännyt tai siirtänyt pelaajan omaisuutta. */
  syncBelief(): void {
    const b = this.me.belief;
    if (!b) return;
    this.w.news = []; // askeleen uutiset on jo kuultu: muuten sama ilmoitus tulisi lokiin kahdesti
    observeOwn(this.w, b);
    seeWorld(this.w, b);
    // Yhteyden ulkopuolelle luodut joukot (esim. harjoitussaarella) pelaaja tuntee myös. Käskyä vievä viestinviejä on matkalla.
    for (const u of this.own()) if (!u.courier && !b.ghosts.has(u.id)) addGhost(b, u, false, this.w.tick);
    syncHoldings(this.w, b);
    updateRoutes(this.w, b);
  }

  /**
   * Kertoo pelaajalle joukoista, jotka purettiin maihin yhteyden ulkopuolella. Muuten ne näkyisivät hänelle yhä kyydissä
   * olevina, eikä niitä voisi valita eikä käskeä ennen kuin komentaja tulee niiden luo.
   */
  noteLandings(): void {
    const b = this.me.belief;
    if (!b) return;
    for (const g of b.ghosts.values()) {
      const u = g.live || g.aboard === 0 ? undefined : this.w.byId.get(g.id);
      if (u && !u.dead && u.aboard === 0) this.tellWhere(u);
    }
  }
  /** Poistaa pelaajan kartalta joukot, jotka tuhoutuivat yhteyden ulkopuolella niin, että pelaaja tietää sen (räjähtänyt tulilaiva). */
  tellGone(ids: Iterable<number>): void {
    for (const id of ids) if (this.w.byId.get(id)?.dead ?? true) this.me.belief?.ghosts.delete(id);
  }
  /** Pelaaja saa tietää joukkonsa paikan nyt, vaikka se on yhteyden ulkopuolella. */
  private tellWhere(u: Unit): void {
    const b = this.me.belief, g = b?.ghosts.get(u.id);
    if (!b || !g) return;
    const carrier = b.ghosts.get(g.aboard);
    if (carrier) carrier.cargo = carrier.cargo.filter((id) => id !== g.id);
    g.aboard = u.aboard;
    g.x = g.px = u.x; g.y = g.py = u.y;
    g.live = false; // jos joukko on yhteydessä, seuraava havainto kertoo sen
    g.seenAt = this.w.tick;
    g.route = []; g.queue = []; g.trip = null; g.returnDueAt = 0;
    g.missing = g.lost = false;
  }

  /**
   * Toiselle saarelle yhteyden ulkopuolelle jäänyt joutilas viestinviejä soutaa kotiin. Näin käy, kun kuningas käskee laivasta ja
   * purjehtii pois: ilman tätä ainoa viestinviejä jäisi saarelle, eikä yksikään kaukainen käsky lähtisi enää matkaan.
   * Kutsutaan kerran sekunnissa.
   */
  recallMessengers(): void {
    const b = this.me.belief;
    if (!b) return;
    for (const u of this.own('messenger')) {
      const stray = !u.courier && !u.active && u.aboard === 0 && !b.ghosts.get(u.id)?.live && !this.ashore(u, 'home');
      const idle = stray ? (this.strays.get(u.id) ?? 0) + 1 : 0;
      this.strays.set(u.id, idle);
      if (idle < STRAY_SECONDS) continue;
      this.strays.delete(u.id);
      receiveOrder(this.w, u, makeOrder(this.w, 0, { unitIds: [u.id], kind: 'move', points: [PLAYER_BASE] }, [u], planningMap(b)));
    }
  }

  // ---- Valmiiksi tekeminen (Ohita vaihe) ----

  /** Pelaajan rakennus valmiina: nykyinen viimeistellään tai uusi pystytetään lähimpään vapaaseen paikkaan. */
  ensureBuilding(kind: BuildingKind, near: Vec): Building {
    const have = this.building(kind);
    if (have) {
      if (!have.done) finishBuilding(this.w, have);
      return have;
    }
    return this.giveBuilding(kind, near);
  }
  /** Uusi valmis rakennus pelaajalle lähimpään vapaaseen paikkaan, vaikka sellainen jo olisi. */
  giveBuilding(kind: BuildingKind, near: Vec): Building {
    const at = kind === 'shipyard' ? this.yardSpot(near) : findFreeBuildSpot(this.w, kind, near);
    const b = addBuilding(this.w, 0, kind, at.x, at.y);
    finishBuilding(this.w, b);
    return b;
  }
  /** Viimeistelee työmaan heti. */
  finish(b: Building): void { finishBuilding(this.w, b); }
  ensureShipyard(): Building { return this.ensureBuilding('shipyard', HARBOUR); }
  /** Telakan paikka pisteen lähellä: sääntöjen mukainen, kokonaan maalla jos mahdollista. */
  yardSpot(near: Vec): Vec {
    const w = this.w, N = w.mapSize, g = w.ground[0]!;
    let best: Vec = { x: 24, y: 58 }, score = Infinity;
    for (let y = Math.floor(near.y) - 8; y <= near.y + 8; y++) for (let x = Math.floor(near.x) - 8; x <= near.x + 8; x++) {
      if (canPlaceOn(g, 'shipyard', { x, y }, 'archipelago') !== 'ok') continue;
      let wet = 0;
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) if (inMap(x + dx, y + dy, N) && isSea(g[idx(x + dx, y + dy, N)]!)) wet++;
      const s = dist({ x: x + 1.5, y: y + 1.5 }, near) + wet;
      if (s < score) { best = { x, y }; score = s; }
    }
    return best;
  }
  /** Pelaajalla on vähintään n tätä joukkoa; puuttuvat luodaan pisteen viereen (laivat veteen, muut maalle). Ruokatila lisätään. */
  ensureUnits(kind: UnitKind, n: number, near: Vec): Unit[] {
    const missing = n - this.count(kind);
    if (missing > 0) {
      if (isTrainable(kind)) this.foodRoom(trainInfo(kind, this.faction).food * missing);
      for (let i = 0; i < missing; i++) this.giveUnit(kind, near);
      this.syncBelief();
    }
    return this.own(kind);
  }
  /** Luo pelaajalle joukon. Se tuntee pelaajan kartan, kuten rakennuksessa koulutettu. */
  giveUnit(kind: UnitKind, near: Vec): Unit {
    const u = addUnit(this.w, 0, kind, this.freeSpot(kind, near), this.me.belief!.chart.terrain.slice());
    if (sketches(kind)) u.sketch = emptyChart(this.w.mapSize);
    return u;
  }
  /** Vapaa paikka joukolle pisteen lähellä: laivalle vettä, muille maata. */
  freeSpot(kind: UnitKind, near: Vec): Vec {
    const gap = isShip(kind) ? 2 : 0.8;
    const spots = slotsAround(this.w.ground[0]!, near, 60, undefined, false, isShip(kind) ? 'sail' : 'walk');
    return spots.find((s) => !this.w.units.some((u) => !u.dead && u.aboard === 0 && dist(u, s) < gap)) ?? spots[0] ?? near;
  }
  /** Siirtää joukon heti paikkaan ja lopettaa sen käskyt. Kyydissä oleva poistuu kyydistä. */
  place(u: Unit, at: Vec): void {
    if (u.aboard !== 0) {
      const c = this.w.byId.get(u.aboard);
      if (c) c.cargo = c.cargo.filter((id) => id !== u.id);
      u.aboard = 0;
    }
    drop(u);
    halt(u);
    u.gather = null;
    u.x = u.px = at.x;
    u.y = u.py = at.y;
    u.post = vec(at);
    u.navTile = -1;
    u.rowing = false;
    if (u.owner === 0) this.tellWhere(u);
  }
  /** Vähintään n sotilasta saarella: puuttuvat siirretään oman saaren sotilaista tai luodaan. Kuningas ja velho eivät lähde. */
  ensureSoldiersOn(island: SeaIsland, n: number, near: Vec): void {
    const isSoldier = (u: Unit): boolean => u.kind === 'swordsman' || u.kind === 'spearman' || u.kind === 'archer' || u.kind === 'cavalry';
    let have = this.own().filter((u) => isSoldier(u) && this.ashore(u, island)).length;
    for (const u of this.own().filter((o) => isSoldier(o) && !this.ashore(o, island))) {
      if (have >= n) break;
      this.place(u, this.freeSpot(u.kind, near));
      have++;
    }
    for (; have < n; have++) { this.foodRoom(2); this.giveUnit('swordsman', near); }
    this.syncBelief();
  }

  // ---- Varat ----

  /** Pelaajan tiedossa ruokaa vievät myös joukot, joiden kuolemasta hän ei vielä tiedä (koulutus laskee niin): tilaa tehdään niillekin. */
  foodRoom(need: number): void {
    const unaware = (this.me.belief?.resources.foodUsed ?? 0) - foodUsed(this.w);
    ensureFoodRoom(this.w, need + Math.max(0, unaware), MEADOW);
  }
  /** Puuttuuko vaatimuksesta vielä jotain, jota ei ole maksettu tai aloitettu. */
  private lacking({ kind, n }: SeaNeed): number {
    const w = this.w;
    const queued = w.buildings.reduce((sum, b) => (b.owner === 0 && b.hp > 0 ? sum + b.queue.filter((q) => q.kind === kind && !q.unpaid).length : sum), 0);
    if (isTrainable(kind)) return n - this.count(kind) - queued;
    return n - w.buildings.filter((b) => b.owner === 0 && b.hp > 0 && (b.kind === kind || (kind in BUILDINGS && satisfiesBuilding(b.kind, kind as BuildingKind)))).length - queued;
  }
  /** Täydentää varat ja ruokatilan niin, että kaiken vaaditun voi tehdä heti. */
  provide(needs: readonly SeaNeed[]): void {
    let gold = 0, wood = 0, food = 0;
    for (const need of needs) {
      const n = this.lacking(need);
      if (n <= 0) continue;
      const { kind } = need;
      const cost = isTrainable(kind) ? trainInfo(kind as TrainableKind, this.faction).cost
        : isTowerUpgrade(kind as ProductKind) ? TOWER_UPGRADES[kind as 'cannonTower' | 'rocketTower'].cost
          : kind in BUILDINGS ? BUILDINGS[kind as BuildingKind].cost : { gold: 0, wood: 0 };
      gold += cost.gold * n;
      wood += cost.wood * n;
      if (isTrainable(kind)) food += trainInfo(kind as TrainableKind, this.faction).food * n;
    }
    if (this.me.gold < gold || this.me.wood < wood) ensureFunds(this.w, gold, wood);
    if (food > 0) this.foodRoom(food);
  }

  // ---- Vihollinen ----

  /** Luo vihollisen joukon (laiva lähimpään veteen, muut maalle). Ks. FoeOptions. */
  spawnFoe(kind: UnitKind, near: Vec, o: FoeOptions = {}): Unit {
    const u = addUnit(this.w, 1, kind, this.freeSpot(kind, near));
    if (o.stance) u.stance = o.stance;
    u.hold = o.hold ?? true;
    u.rooted = o.rooted ?? false;
    if (o.hp !== undefined) u.hp = Math.max(1, Math.round(maxHpOf(this.w, u) * o.hp));
    if (o.leash !== null) this.leashes.set(u.id, { at: vec(u), r: o.leash ?? 8 });
    return u;
  }
  /** Antaa vihollisen joukoille käskyn heti (kuten niiden kuningas olisi vieressä). */
  orderFoe(units: readonly Unit[], spec: Omit<CommandSpec, 'unitIds'>): void {
    const live = units.filter((u) => !u.dead && !u.thrall);
    if (live.length === 0) return;
    const order = makeOrder(
      this.w, 1, { ...spec, unitIds: live.map((u) => u.id) },
      live.map((u) => ({ id: u.id, kind: u.kind, x: u.x, y: u.y })), this.w.ground[1]!,
    );
    for (const u of live) receiveOrder(this.w, u, order);
  }
  /** Muuttaa liekaa: null = vapaa. */
  setLeash(u: Unit, leash: { at: Vec; r: number } | null): void {
    if (leash) this.leashes.set(u.id, leash); else this.leashes.delete(u.id);
  }
  /** Palauttaa liekansa ulkopuolelle eksyneet viholliset paikalleen. */
  keepFoesHome(): void {
    for (const [id, l] of this.leashes) {
      const u = this.w.byId.get(id);
      if (!u || u.dead) { this.leashes.delete(id); continue; }
      if (u.thrall || u.owner !== 1 || dist(u, l.at) <= l.r) continue;
      if (u.active && !u.active.home && dist(u.active.dest, l.at) <= 1.5) continue; // on jo palaamassa
      this.orderFoe([u], { kind: 'move', points: [l.at] });
    }
  }
  /** Pystyttää vihollisen valmiin rakennuksen. Heittää virheen, jos paikka ei kelpaa. */
  raiseFoe(kind: BuildingKind, x: number, y: number): Building {
    if (canPlaceOn(this.w.ground[1]!, kind, { x, y }, 'archipelago') !== 'ok') throw new Error(`Saaristotutoriaali: ${kind} ei mahdu kohtaan ${x}, ${y}`);
    const b = addBuilding(this.w, 1, kind, x, y);
    finishBuilding(this.w, b);
    return b;
  }
  /** Annetuista tunnuksista elossa olevat joukot. */
  alive(ids: Iterable<number>): Unit[] {
    const out: Unit[] = [];
    for (const id of ids) { const u = this.w.byId.get(id); if (u && !u.dead) out.push(u); }
    return out;
  }
  /** Vihollisen pystyssä olevat rakennukset annetulla saarella. */
  foeBuildings(island: SeaIsland): Building[] {
    return this.w.buildings.filter((b) => b.owner === 1 && b.hp > 0 && this.islandOf({ x: b.x + b.size / 2, y: b.y + b.size / 2 }) === island);
  }
  /** Poistaa vaiheen viholliset kentältä (Ohita vaihe). */
  remove(ids: Iterable<number>): void {
    for (const u of this.alive(ids)) { u.hp = 0; u.dead = true; }
  }
  /** Tuhoaa rakennuksen heti (Ohita vaihe). Seuraava syncBelief vaientaa uutisen: pelaaja ei tuhonnut sitä itse. */
  raze(b: Building): void { b.hp = 0; removeDestroyed(this.w); }
  /** Pääseekö joukko pisteestä toiseen oikeassa maastossa. */
  reachable(from: Vec, to: Vec, way: 'walk' | 'sail' | 'row' = 'walk'): boolean {
    const path = findPath(this.w.ground[0]!, from, to, way);
    const last = path[path.length - 1];
    return last !== undefined && last === tileOf(to, this.w.mapSize);
  }

  // ---- Kuninkaiden suoja ----

  /** Ennen lopputaistelua kumpikaan kuningas ei kuole. Uppoavasta kuljetuksesta, jäästä tai vedestä pelaajan kuningas siirtyy kotiin. */
  guardKings(): void {
    for (const p of this.w.players) {
      const k = p.king, max = maxHpOf(this.w, k);
      if (p.left || (!k.dead && k.hp >= max * 0.35 && !this.sinking(k))) continue;
      const lost = this.sinking(k) || (k.dead && this.islandOf(k) === null);
      k.dead = false;
      k.hp = Math.max(k.hp, max * 0.6);
      if (lost) this.place(k, this.freeSpot('commander', p.id === 0 ? PLAYER_BASE : p.base));
    }
  }
  private sinking(u: Unit): boolean { return u.aboard !== 0 && (this.w.byId.get(u.aboard)?.dead ?? true); }

  /** Vapaa paikka maalla rakennuksen vieressä. */
  beside(b: Building): Vec { return ringSpot(this.w, this.king, b) ?? { x: b.x - 0.5, y: b.y - 0.5 }; }
  /** Laivojen odotuspaikka telakan edustalla. */
  get harbourSea(): Vec { return HOME_SEA; }
}
