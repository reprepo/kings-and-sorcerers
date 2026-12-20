// Vaiheista koottujen tutoriaalien yhteinen pohja: vaiheen rajapinta (TutorialStep), apurit, joilla vaiheet lukevat ja muuttavat
// maailmaa (StepKit), ja ohjaaja, joka kuljettaa pelaajaa vaiheesta toiseen (StepDirector).
// Käyttäjät: Erikoisjoukot (tutorial-special*.ts) ja Saaristo (tutorial-sea*.ts).
import { addGhost, observeOwn, seeWorld, syncHoldings } from './belief';
import { addBuilding, canPlaceOn, finishBuilding, removeDestroyed } from './buildings';
import { drawDisc, emptyChart } from './chart';
import { BUILDINGS, MAIN_UPGRADES, RESEARCH, TOWER_UPGRADES, isMainUpgrade, isResearch, isShip, isTowerUpgrade, satisfiesBuilding, trainInfo } from './data';
import { halt } from './movement';
import { drop, makeOrder, receiveOrder } from './orders';
import { findPath, slotsAround } from './path';
import { centreOf, ringSpot, tilesOf } from './places';
import { isSea } from './regions';
import { updateRoutes } from './routes';
import { ensureFoodRoom, ensureFunds, findFreeBuildSpot, foodUsed, orderAllowed, speedUpWork } from './tutorial-kit';
import { keptBuildings, razesUnit, withPrerequisites, type StepNeed } from './tutorial-needs';
import {
  T,
  type BuildingKind, type CommandSpec, type Faction, type Letter, type MapKind, type ProductKind, type ResearchKind, type Stance, type TrainableKind, type TutorialChecklistItem,
  type TutorialPermissions, type TutorialSpotlight, type TutorialState, type TutorialUiEvent, type UnitKind, type Vec,
} from './types';
import { isTrainable, sketches } from './units';
import { addUnit, dist, maxHpOf, tileOf, vec, type Building, type Player, type Unit, type World } from './world';

export type { StepNeed };

/** Vaiheen kortin sisältö. Muut TutorialState-kentät täyttää ohjaaja. */
export interface StepCard {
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
export interface TutorialStep<K, Id extends string = string> {
  readonly id: Id;
  /** Kutsutaan kerran, kun vaihe alkaa (myös silloin, kun edellinen ohitettiin). */
  enter?(k: K): void;
  /** Kutsutaan jokaisen sim-askeleen jälkeen, kun vaihe on käynnissä: käsikirjoitetut tapahtumat ja edistymisen seuranta. */
  tick?(k: K): void;
  /** Mitä vaihe vaatii pelaajalta juuri nyt. Ohjaaja pitää varat ja ruokatilan riittävinä, joten menetetyn voi aina tehdä uudestaan. */
  needs?(k: K): StepNeed[];
  done(k: K): boolean;
  /** Ohita vaihe: tekee valmiiksi kaiken, mitä seuraavat vaiheet olettavat, ja siivoaa vaiheen viholliset. */
  skip(k: K): void;
  card(k: K): StepCard;
  /** Pelaajan hyväksytty käsky ennen sen lähettämistä. */
  onCommand?(k: K, spec: CommandSpec): void;
  /** Pelaajan väärennetty viesti meni läpi. */
  onForgeLetter?(k: K, unitId: number, letter: Letter): void;
  /** Jatka-nappi (vain, kun card.canContinue). */
  onContinue?(k: K): void;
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

/** Kartan tiedot, joita yhteiset apurit tarvitsevat. name näkyy vain virheilmoituksissa. */
export interface StepGround { name: string; mapKind: MapKind; base: Vec; meadow: Vec; knowledge: Vec } // meadow = lisämaatilojen ja knowledge = viisaiden tornin paikka

export class StepKit {
  /** Askelia nykyisen vaiheen alusta. */
  stepTick = 0;
  /** Tosi vain vaiheen enter-kutsussa, kun tutoriaali aloitetaan suoraan siitä vaiheesta (hävityn vaiheen uusinta). */
  resumed = false;
  /** Vihollisten liekaympyrät (keepFoesHome). */
  private leashes = new Map<number, { at: Vec; r: number }>();

  constructor(readonly w: World, readonly faction: Faction, readonly perms: () => TutorialPermissions, readonly ground: StepGround) {}

  get me(): Player { return this.w.players[0]!; }
  get foe(): Player { return this.w.players[1]!; }
  get king(): Unit { return this.me.king; }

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

  // ---- Viisaiden torni ----

  knows(kind: ResearchKind): boolean { return this.me.research.includes(kind); }
  /** Torni pystyyn ja kehitys valmiiksi heti (Ohita vaihe). */
  learn(kind: ResearchKind): void {
    this.ensureBuilding('knowledgeTower', this.ground.knowledge);
    if (this.knows(kind)) return;
    for (const b of this.buildings('knowledgeTower')) b.queue = b.queue.filter((q) => q.kind !== kind);
    this.me.research.push(kind);
  }
  /** Mitä kehitys vielä vaatii. Valmis kehitys ei vaadi mitään, vaikka torni olisi tuhoutunut. */
  researchNeeds(kind: ResearchKind): StepNeed[] {
    return this.knows(kind) ? [] : [{ kind: 'blacksmith', n: 1 }, { kind: 'knowledgeTower', n: 1 }, { kind, n: 1 }];
  }
  /** Kortin kohdat: kehitys ja sen edellä torni, jos se opetetaan tässä vaiheessa (teach) tai on tuhoutunut. */
  researchChecks(kind: ResearchKind, en: string, fi: string, teach = false): TutorialChecklistItem[] {
    const known = this.knows(kind), tower = known || this.hasDone('knowledgeTower');
    return [
      ...(teach || !tower ? [chk('tower', tower, 'Build a Tower of knowledge (Tech tab)', 'Rakenna viisaiden torni (Kehitys-välilehti)')] : []),
      chk('research', known, `Research ${en} at the Tower of knowledge`, `Kehitä viisaiden tornissa ${fi}`),
    ];
  }
  /** Lavavalo torniin, kunnes kehitys on valmis tai ainakin aloitettu (waiting = valo pysyy myös kehityksen ajan). */
  researchSpot(kind: ResearchKind, waiting = false): TutorialSpotlight | null {
    const b = this.building('knowledgeTower');
    if (this.knows(kind) || (!waiting && b?.queue.some((q) => q.kind === kind))) return null;
    return { at: b ? centreOf(b) : this.ground.knowledge, radius: 4.5, key: `tower-${b?.done ? kind : 'build'}` };
  }

  // ---- Paikat ----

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

  /** Poistaa pelaajan kartalta joukot, jotka tuhoutuivat yhteyden ulkopuolella niin, että pelaaja tietää sen (räjähtänyt tulilaiva). */
  tellGone(ids: Iterable<number>): void {
    for (const id of ids) if (this.w.byId.get(id)?.dead ?? true) this.me.belief?.ghosts.delete(id);
  }
  /** Pelaaja saa tietää joukkonsa paikan nyt, vaikka se on yhteyden ulkopuolella. */
  protected tellWhere(u: Unit): void {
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
    const at = this.siteFor(kind, near);
    const b = addBuilding(this.w, 0, kind, at.x, at.y);
    finishBuilding(this.w, b);
    return b;
  }
  /** Vapaa paikka uudelle rakennukselle pisteen lähellä. */
  protected siteFor(kind: BuildingKind, near: Vec): Vec { return findFreeBuildSpot(this.w, kind, near); }
  /** Viimeistelee työmaan heti. */
  finish(b: Building): void { finishBuilding(this.w, b); }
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
  // ---- Varat ----

  /** Pelaajan tiedossa ruokaa vievät myös joukot, joiden kuolemasta hän ei vielä tiedä (koulutus laskee niin): tilaa tehdään niillekin. */
  foodRoom(need: number): void {
    const unaware = (this.me.belief?.resources.foodUsed ?? 0) - foodUsed(this.w);
    ensureFoodRoom(this.w, need + Math.max(0, unaware), this.ground.meadow);
  }
  /** Puuttuuko vaatimuksesta vielä jotain, jota ei ole maksettu tai aloitettu. */
  private lacking({ kind, n }: StepNeed): number {
    const w = this.w;
    const queued = w.buildings.reduce((sum, b) => (b.owner === 0 && b.hp > 0 ? sum + b.queue.filter((q) => q.kind === kind && !q.unpaid).length : sum), 0);
    if (isTrainable(kind)) return n - this.count(kind) - queued;
    if (kind in RESEARCH) return this.knows(kind as ResearchKind) ? 0 : n - queued;
    return n - w.buildings.filter((b) => b.owner === 0 && b.hp > 0 && (b.kind === kind || (kind in BUILDINGS && satisfiesBuilding(b.kind, kind as BuildingKind)))).length - queued;
  }
  /** Täydentää varat ja ruokatilan niin, että kaiken vaaditun voi tehdä heti, myös itse tuhotun rakennuksen. */
  provide(needs: readonly StepNeed[]): void {
    let gold = 0, wood = 0, food = 0;
    for (const need of withPrerequisites(this.w, needs)) {
      const n = this.lacking(need);
      if (n <= 0) continue;
      const { kind } = need;
      const cost = isTrainable(kind) ? trainInfo(kind as TrainableKind, this.faction).cost
        : isMainUpgrade(kind as ProductKind) ? MAIN_UPGRADES[kind as 'fortress' | 'castle'].cost
        : isTowerUpgrade(kind as ProductKind) ? TOWER_UPGRADES[kind as 'cannonTower' | 'rocketTower'].cost
        : isResearch(kind as ProductKind) ? RESEARCH[kind as ResearchKind].cost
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
    if (canPlaceOn(this.w.ground[1]!, kind, { x, y }, this.ground.mapKind) !== 'ok') throw new Error(`${this.ground.name}: ${kind} ei mahdu kohtaan ${x}, ${y}`);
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

  /** Vaiheissa, joita ei voi hävitä, kumpikaan kuningas ei kuole. Vedestä ja kadonneesta kuljetuksesta kuningas siirtyy kotiin.
   *  from = 1 suojaa vain vihollisen kuninkaan: pelaaja voi hävitä vaiheen, mutta ei voittaa ottelua etuajassa. */
  guardKings(from = 0): void {
    for (const p of this.w.players.slice(from)) {
      const k = p.king, max = maxHpOf(this.w, k);
      if (p.left || (!k.dead && k.hp >= max * 0.35 && !this.sinking(k))) continue;
      const lost = this.sinking(k) || (k.dead && this.adrift(k));
      k.dead = false;
      k.hp = Math.max(k.hp, max * 0.6);
      if (lost) this.place(k, this.freeSpot('commander', p.id === 0 ? this.ground.base : p.base));
    }
  }
  private sinking(u: Unit): boolean { return u.aboard !== 0 && (this.w.byId.get(u.aboard)?.dead ?? true); }
  /** Onko paikka vedessä: siellä kaatunut kuningas nostetaan kotiin. */
  protected adrift(p: Vec): boolean { return isSea(this.w.ground[0]![tileOf(p, this.w.mapSize)]!); }

  /** Vapaa paikka maalla rakennuksen vieressä. */
  beside(b: Building): Vec { return ringSpot(this.w, this.king, b) ?? { x: b.x - 0.5, y: b.y - 0.5 }; }
}

// ---- Ohjaaja ----

/** Varat, jotka pelaajalla on aina vähintään ennen lopputaistelua: vahingossa tyhjentynyt kassa ei jumita peliä. */
const FLOOR = { gold: 150, wood: 150 };

export interface StepPlan<K extends StepKit, Id extends string> {
  /** Vaiheiden tunnisteet järjestyksessä. Viimeinen on lopputaistelu: se päättyy vasta kuninkaan kuolemaan. */
  ids: readonly Id[];
  chapters: readonly { en: string; fi: string; steps: TutorialStep<K, Id>[] }[];
  permissions: (step: number, faction: Faction) => TutorialPermissions;
  /** Vaiheet, joissa pelaajan kuningas voi kuolla ja joita voi yrittää uudestaan. Lopputaistelu kuuluu niihin aina. */
  deadly?: readonly Id[];
}

export abstract class StepDirector<K extends StepKit, Id extends string> {
  readonly kit: K;
  private step = 0;
  private readonly steps: readonly { chapter: number; step: TutorialStep<K, Id> }[];

  constructor(protected readonly w: World, private readonly faction: Faction, makeKit: (perms: () => TutorialPermissions) => K, private readonly plan: StepPlan<K, Id>) {
    this.kit = makeKit(() => this.perms());
    this.steps = plan.chapters.flatMap(({ steps }, chapter) => steps.map((step) => ({ chapter, step })));
    if (this.steps.length !== plan.ids.length || this.steps.some(({ step }, i) => step.id !== plan.ids[i])) throw new Error(`${this.kit.ground.name}: vaiheet ovat väärässä järjestyksessä.`);
  }

  get currentStep(): number { return this.step; }
  private get last(): number { return this.steps.length - 1; }
  private get now(): TutorialStep<K, Id> { return this.steps[this.step]!.step; }
  private get deadly(): boolean { return this.step === this.last || (this.plan.deadly?.includes(this.now.id) ?? false); }
  private perms(): TutorialPermissions { return this.plan.permissions(this.step, this.faction); }

  /** Aloittaa ensimmäisen vaiheen ja ohittaa vaiheet startStepiin asti. */
  start(startStep: number): void {
    const to = Math.min(startStep, this.last);
    this.kit.resumed = to === 0 && startStep > 0;
    this.now.enter?.(this.kit);
    while (this.step < to) { this.kit.resumed = this.step === to - 1; this.skip(); }
    this.provide();
    // Ohitettujen vaiheiden tapahtumat eivät kuulu ottelun lokiin.
    this.w.news = [];
    this.w.players[0]!.belief!.log = [];
  }

  /** Valvoo pelaajan käskyä ennen sen lähettämistä. */
  onCommand(spec: CommandSpec): boolean {
    if (!orderAllowed(this.perms(), spec) || razesUnit(this.w, spec)) return false;
    this.now.onCommand?.(this.kit, spec);
    return true;
  }
  onTrain(kind: ProductKind): boolean { return this.perms().products.includes(kind); }
  onRelease(_unitId: number): boolean { return true; }
  onForgeSketch(): boolean { return true; }
  onForgeLetter(unitId: number, letter: Letter): boolean {
    this.now.onForgeLetter?.(this.kit, unitId, letter);
    return true;
  }
  notify(event: TutorialUiEvent): void {
    if (event === 'continue' && this.now.card(this.kit).canContinue) this.now.onContinue?.(this.kit);
    else if (event === 'skip') this.skip();
  }

  /** Juuri ennen kaatuneiden poistoa (Scenario.guard): kuninkaat kuolevat vain niissä vaiheissa, joita voi yrittää uudestaan. */
  guard(): void { if (!this.deadly) this.kit.guardKings(); else if (this.step < this.last) this.kit.guardKings(1); }

  /** Jokaisen sim-askeleen jälkeen. */
  afterStep(): void {
    this.kit.stepTick++;
    speedUpWork(this.w);
    this.before();
    this.now.tick?.(this.kit);
    if (this.w.tick % 10 === 0) this.kit.keepFoesHome();
    this.after();
    this.provide();
    if (this.step < this.last && this.now.done(this.kit)) this.advance();
  }
  /** Tutoriaalin omat toimet ennen vaiheen askelta ja sen jälkeen. */
  protected before(): void { /* oletus: ei mitään */ }
  protected after(): void { /* oletus: ei mitään */ }

  private provide(): void {
    if (this.step >= this.last) { this.w.kept = new Set(); return; } // lopputaistelussa varat tulevat kaivoksista
    const needs = this.now.needs?.(this.kit) ?? [];
    this.w.kept = keptBuildings(this.w, needs);
    this.kit.provide(needs);
    const p = this.w.players[0]!;
    if (p.gold < FLOOR.gold) p.gold = FLOOR.gold;
    if (p.wood < FLOOR.wood) p.wood = FLOOR.wood;
  }

  private skip(): void {
    if (this.step >= this.last) return;
    this.now.skip(this.kit);
    this.kit.syncBelief();
    this.advance();
  }

  private advance(): void {
    this.step++;
    this.kit.stepTick = 0;
    this.now.enter?.(this.kit);
    this.kit.resumed = false;
    this.provide();
    this.kit.syncBelief();
  }

  state(): TutorialState {
    const { chapter, step } = this.steps[this.step]!, names = this.plan.chapters[chapter]!;
    const card = step.card(this.kit);
    return {
      ...card,
      stepIndex: this.step, stepCount: this.steps.length, stepId: step.id,
      chapterIndex: chapter, chapterCount: this.plan.chapters.length, chapterTitleEn: names.en, chapterTitleFi: names.fi,
      permissions: this.perms(),
      canContinue: card.canContinue ?? false, slowMoHint: card.slowMoHint ?? true, canRetry: this.deadly,
      kept: [...(this.w.kept ?? [])],
    };
  }
}
