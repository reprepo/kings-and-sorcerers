// Erikoisjoukkotutoriaalin vihollinen: muurin takana oleva linnoitus ja sen edessä kokoontumisleiri, jossa armeija kasvaa.
// Armeija lähtee leiristä kahdesti: välihyökkäykseen (vaihe castle_attack) ja lopputaistelun ensimmäiseksi aalloksi. Vihollinen
// rakentaa leiriä koko ajan uudestaan. Lopputaistelussa aallot ja täydennykset ovat kiinni rakennuksista: kun pelaaja tuhoaa sen, asia loppuu.
import { say } from './belief';
import { addBuilding, canPlaceOn } from './buildings';
import { BUILDINGS } from './data';
import { centreOf, rectDist } from './places';
import { findFreeBuildSpot } from './tutorial-kit';
import {
  BRIDGE_WEST, CAMP, COURTYARD, FOE_FORT_SPOT, FOE_KING, GATES, PLAYER_BASE, WALL_X, WALL_Y, YARD,
} from './tutorial-special-map';
import type { SpecialKit } from './tutorial-special-kit';
import { TPS, type BuildingKind, type Faction, type UnitKind, type Vec } from './types';
import { flies, isArmed } from './units';
import { dist, maxHpOf, vec, type Building, type Unit } from './world';

/** raid = välihyökkäystä varten (vaiheesta 2), final = lopputaistelun ensimmäinen aalto (välihyökkäyksen jälkeen). */
export type MusterPhase = 'raid' | 'final';

const THINK = TPS;               // näin monen askeleen välein vihollinen tekee päätöksiä

// ---- Armeijan kasvu ----

export const ARMY_START = 4;
export const ARMY_CAP = 16;
/** Kasvu: yksi joukko näin monen askeleen välein. min = näin monta lähtee aina; puuttuvat tulevat linnoituksesta. */
export const MUSTER: Record<MusterPhase, { every: number; min: number }> = { raid: { every: 60 * TPS, min: 6 }, final: { every: 45 * TPS, min: 8 } };

/** 'heavy' on factionin oma raskas joukko: Brutella jätti, Noblella M.O.L.E, joka kävelee maan päällä. */
type Recruit = UnitKind | 'heavy';
/** Armeijan joukkolajit kasvujärjestyksessä: alussa neljä ensimmäistä, sitten yksi kerrallaan. */
const ROSTER: readonly Recruit[] = [
  'swordsman', 'archer', 'spearman', 'swordsman', 'archer', 'spearman', 'cavalry', 'swordsman',
  'archer', 'shieldBearer', 'centaur', 'spearman', 'catapult', 'archer', 'cavalry', 'heavy',
];
/**
 * Välihyökkäyksen armeija vihollisen puolen mukaan. Kahdeksan ensimmäistä ovat samat kuin muuten, joten nopeasti edennyt kohtaa helpon
 * hyökkäyksen. Täysi armeija voittaa pelaajan, joka ei puolustaudu. Noblen joukot ovat Brutea heikompia, joten niitä on enemmän:
 * loppupäässä tulee kaksi kerrallaan, ja armeija on täynnä samassa ajassa kuin Brutella.
 */
const RAID_ROSTERS: Record<Faction, readonly Recruit[]> = {
  brute: [...ROSTER.slice(0, 8), 'shieldBearer', 'cavalry', 'centaur', 'heavy', 'catapult', 'centaur', 'heavy', 'heavy'],
  noble: [
    ...ROSTER.slice(0, 8), 'shieldBearer', 'cavalry', 'centaur', 'catapult', 'cavalry', 'centaur', 'catapult', 'heavy',
    'cavalry', 'centaur', 'swordsman', 'catapult', 'cavalry', 'spearman', 'centaur', 'archer',
  ],
};
/** Välihyökkäyksen täysi koko, kun vihollinen on tämä puoli. */
export const raidCap = (foe: Faction): number => RAID_ROSTERS[foe].length;
/** Joukkojen paikat leirin aukiolla tornien välissä; suurimman armeijan loppupää odottaa aukion itäpuolella. */
const CAMP_SPOTS: readonly Vec[] = [
  ...ROSTER.map((_, i) => ({ x: 61.7 + (i % 4) * 1.4, y: 45.9 + Math.floor(i / 4) * 1.25 })),
  ...Array.from({ length: 8 }, (_, i) => ({ x: 67.3 + (i % 2) * 1.4, y: 45.9 + Math.floor(i / 2) * 1.25 })),
];

// ---- Leiri ----

type Plot = readonly [BuildingKind, number, number];
const CAMP_TOWERS: readonly Plot[] = [['cannonTower', 59, 44], ['cannonTower', 59, 50], ['archerTower', 64, 43], ['archerTower', 64, 51]];
/** Aitaus lännessä, pohjoisessa ja etelässä; itäsivu linnoitukseen päin on auki, ja lännen portista armeija lähtee sillalle. */
const PALISADE: readonly Plot[] = [
  ...Array.from({ length: 12 }, (_, i): Plot => [i === 5 || i === 6 ? 'gate' : 'wall', 57, 42 + i]),
  ...Array.from({ length: 9 }, (_, i): Plot => ['wall', 58 + i, 42]),
  ...Array.from({ length: 9 }, (_, i): Plot => ['wall', 58 + i, 53]),
];
const CAMP_PLAN: readonly Plot[] = [...CAMP_TOWERS, ...PALISADE];
/** Jälleenrakennus alkaa, kun leiri on saanut olla näin kauan rauhassa, ja odottaa pelaajan joukkojen poistumista työmaan läheltä. */
const REBUILD_CALM = 15 * TPS, REBUILD_CLEAR = 5;
const REBUILD_TICKS = (kind: BuildingKind): number => (kind === 'wall' || kind === 'gate' ? 4 : 30) * TPS;

// ---- Linnoitus ----

/** Rakennukset, joiden tuhoaminen heikentää vihollista pysyvästi. */
export type FoeWork = 'fortress' | 'barracks' | 'stable' | 'workshop' | 'airComplex';
export const FOE_WORKS: readonly FoeWork[] = ['fortress', 'barracks', 'stable', 'workshop', 'airComplex'];
const FORT: readonly Plot[] = [
  ['fortress', FOE_FORT_SPOT.x, FOE_FORT_SPOT.y], ['barracks', 79, 40], ['stable', 79, 50], ['workshop', 75, 56], ['airComplex', 80, 55],
  ['blacksmith', 76, 36], ['farm', 82, 60], ['farm', 79, 60], ['farm', 76, 61],
];
/** Muurin takana olevat tornit. Pohjoisessa murtokohdan (BREACH) luona tykkitorni ei aivan yllä aukkoon asti. */
const FORT_TOWERS: readonly Plot[] = [['cannonTower', 73, 50], ['cannonTower', 73, 55], ['cannonTower', 76, 43], ['archerTower', 74, 35]];
/** Nämä nousevat vasta lopputaisteluun. */
const FINAL_TOWERS: readonly Plot[] = [['rocketTower', 76, 50], ['archerTower', 75, 40]];

/** camp = leirin vartija, gate = portin vartija, king = kuninkaan henkivartija, reserve = lopputaistelun varajoukko sisäpihalla. */
type Role = 'camp' | 'gate' | 'king' | 'reserve';
interface Post { role: Role; at: Vec; units: readonly Recruit[] }
const POSTS: readonly Post[] = [
  { role: 'camp', at: { x: 59.5, y: 47.5 }, units: ['spearman', 'spearman', 'swordsman', 'swordsman', 'archer', 'archer'] },
  { role: 'gate', at: { x: 73.5, y: 47.5 }, units: ['spearman', 'spearman', 'swordsman', 'archer'] },
  { role: 'king', at: { x: 77.5, y: 48.5 }, units: ['swordsman', 'swordsman', 'archer', 'archer'] },
];
/** Leirin lisävartijat puolen mukaan. Noblen joukot ovat Brutea heikompia, ja ilman lisäväkeä pelkkä rynnäkkö voisi tuhota sen leirin. */
const CAMP_EXTRA: Record<Faction, readonly Post[]> = {
  brute: [],
  noble: [{ role: 'camp', at: { x: 60.5, y: 47.5 }, units: ['spearman', 'spearman', 'swordsman', 'swordsman', 'archer', 'archer', 'cavalry'] }],
};
const FINAL_POSTS: readonly Post[] = [
  { role: 'reserve', at: { x: 75.5, y: 46.5 }, units: ['heavy', 'swordsman', 'swordsman', 'spearman', 'spearman', 'archer', 'archer', 'archer', 'cavalry', 'catapult'] },
  { role: 'king', at: { x: 77.5, y: 44.5 }, units: ['swordsman', 'spearman', 'archer', 'archer'] },
];
/** Yhden puolustajan paikka. Kaatuneen tilalle tulee uusi. */
interface Slot { kind: UnitKind; role: Role; at: Vec; id: number }
const CAMP_REFILL = 30 * TPS, FORT_REFILL = 22 * TPS;

// ---- Puolustus ----

/** Näin läheltä leirin tai sisäpihan keskeltä pelaajan joukon kimppuun käydään; kauempaa vain, jos se on hyökännyt. */
const WATCH = 9, CHASE = 17, REACTION = 5 * TPS;

// ---- Lopputaistelun aallot ----

/** Alun rauha, aaltojen väli ja ennakkovaroitus. Matka pelaajan tukikohtaan kestää vielä noin puoli minuuttia. */
export const CALM = 150 * TPS, WAVE_EVERY = 90 * TPS, WAVE_WARNING = 20 * TPS;
/** Ensimmäinen aalto on leiriin kertynyt armeija. Seuraavat kokoontuvat leiriin edellisen lähdettyä; kaksi kovenemista, sitten sama koko. */
const WAVE_BASE: readonly Recruit[] = ['swordsman', 'spearman', 'spearman', 'archer', 'archer', 'shieldBearer', 'cavalry'];
export const WAVES: readonly (readonly Recruit[])[] = [
  WAVE_BASE,
  [...WAVE_BASE, 'swordsman', 'centaur'],
  [...WAVE_BASE, 'swordsman', 'centaur', 'archer', 'heavy'],
];
export const WAVE_TOP = WAVES.length - 1;
/** Näin monta lentäjää (Brute: lentävä vaunu, Noble: griippiratsastaja) lähtee ilmakeskuksesta saman aallon mukana. */
const WAVE_FLYERS = [0, 1, 1];
const RAIDERS_MAX = 18;          // uusi aalto odottaa, jos edellisistä on vielä näin monta elossa
/** Mistä rakennuksesta joukko tulee. Linnoituksen pitää aina olla pystyssä. */
const sourceOf = (kind: UnitKind): FoeWork => (flies(kind) ? 'airComplex' : kind === 'cavalry' || kind === 'centaur' ? 'stable' : kind === 'catapult' || kind === 'mole' ? 'workshop' : 'barracks');

/** Hyökkääjät etenevät yhdessä: kokoontuvat joka pisteessä ja jatkavat, kun useimmat ovat perillä. */
export const MARCH: readonly Vec[] = [{ x: 53.5, y: 47.5 }, BRIDGE_WEST, { x: YARD.x + 2, y: YARD.y }];
const STAGE_NEAR = 4.5, STAGE_PATIENCE = 25 * TPS;
/** Näin suuri osa odotetaan koolle ennen jatkamista. Välihyökkäys etenee tiiviimpänä kuin lopputaistelun aallot. */
const GATHERED = 0.75, RAID_GATHERED = 0.95;
/** Näin pieni joukko luovuttaa: viimeiset pakenevat leiriin, eikä hyökkäys jää kesken yhden eksyneen takia. */
const GIVE_UP = 2;
const BOMB_TARGETS: readonly BuildingKind[] = ['workshop', 'stable', 'barracks', 'airComplex', 'blacksmith', 'farm'];
interface Raid { ids: number[]; size: number; stage: number; since: number; gathered: number }

export class FoeArmy {
  private slots: Slot[] = [];
  private refillAt: Record<'camp' | 'fort', number> = { camp: 0, fort: 0 };
  /** Armeija leirissä: kullakin paikka CAMP_SPOTS-listassa. */
  private army: { id: number; spot: number }[] = [];
  private phase: MusterPhase | null = null;
  private grewAt = 0;
  private recruited = 0;         // näin monta on tullut ROSTERista
  private raids: Raid[] = [];
  private flyers: number[] = [];
  // Leirin jälleenrakennus
  private hitAt = -1e9;          // milloin leirin rakennuksia viimeksi vahingoitettiin
  private down = false;
  // Lopputaistelu
  private begun = false;
  private sent = 0;
  private gathering: UnitKind[] = [];
  private gatherEvery = 0;
  private gatherAt = 0;
  private warnAt = 0;
  private goAt: number | null = null;
  private goLand = false;

  constructor(private readonly k: SpecialKit) {}

  private get now(): number { return this.k.w.tick; }
  private own(kind: Recruit): UnitKind { return kind === 'heavy' ? (this.k.foe.faction === 'brute' ? 'giant' : 'mole') : kind; }

  // ---- Rakennukset ----

  /** Linnoitus, muuri ja leiri heti ottelun alussa. Palauttaa kuninkaan. */
  place(): Unit {
    const { k } = this;
    for (const [kind, x, y] of [...FORT, ...FORT_TOWERS, ...CAMP_PLAN]) k.raiseFoe(kind, x, y);
    for (let y = WALL_Y[0]; y <= WALL_Y[1]; y++) k.raiseFoe(GATES.includes(y) ? 'gate' : 'wall', WALL_X, y);
    k.foe.king = k.spawnFoe('commander', FOE_KING, { rooted: true, stance: 'whenAttacked' });
    for (const p of [...POSTS, ...CAMP_EXTRA[k.foe.faction]]) this.man(p);
    return k.foe.king;
  }
  private man({ role, at, units }: Post): void {
    for (const name of units) {
      const kind = this.own(name), u = this.k.spawnFoe(kind, at, { leash: 5 });
      this.slots.push({ kind, role, at: vec(u), id: u.id });
    }
  }
  private foeBuildings(): Building[] { return this.k.w.buildings.filter((b) => b.owner === 1 && b.hp > 0); }
  private building(kind: BuildingKind): Building | undefined { return this.foeBuildings().find((b) => b.kind === kind && b.done); }
  /** Onko vihollisen rakennus pystyssä. */
  stands(kind: FoeWork): boolean { return this.building(kind) !== undefined; }
  private supplied(kind: UnitKind): boolean { return this.stands('fortress') && this.stands(sourceOf(kind)); }
  private at([, x, y]: Plot): Building | undefined { return this.k.w.buildings.find((b) => b.owner === 1 && b.hp > 0 && b.x === x && b.y === y); }
  /** Leirin pystyssä olevat rakennukset (tornit ja aitaus), myös keskeneräiset. */
  camp(): Building[] { return CAMP_PLAN.flatMap((p) => this.at(p) ?? []); }
  /** Leirin valmiit tornit. Leiri on tuhottu, kun niitä ei ole, ja taas pystyssä vasta, kun kaikki on rakennettu uudestaan. */
  campTowers(): Building[] { return CAMP_TOWERS.flatMap((p) => { const b = this.at(p); return b?.done ? [b] : []; }); }
  campDown(): boolean { return this.down; }
  /** Linnoituksen tykkitornit muurin takana (ilmaiskun kohteet). */
  cannons(): Building[] { return FORT_TOWERS.flatMap((p) => { const b = this.at(p); return b?.kind === 'cannonTower' ? [b] : []; }); }
  /** Portin vartijat sisäpuolella. */
  gateGuards(): Unit[] { return this.k.alive(this.slots.filter((s) => s.role === 'gate').map((s) => s.id)); }
  /** Portin vartijat täyteen vahvuuteen (muuten linnoituksen väki täydentyy vasta lopputaistelussa). */
  mendGate(): void { for (const s of this.slots) if (s.role === 'gate' && this.k.alive([s.id]).length === 0) this.refill(s, COURTYARD); }

  // ---- Armeija ----

  /** Keräys alkaa. full = armeija on heti täydessä koossaan (uusintayritys). Saman vaiheen toinen kutsu ei aloita alusta. */
  muster(phase: MusterPhase, full = false): void {
    if (this.phase !== phase) { this.phase = phase; this.grewAt = this.now; }
    const want = full ? this.cap : ARMY_START;
    while (this.units().length < want) this.recruit(null);
  }
  /** Leiriin kerääntyneet joukot, jotka lähtevät hyökkäykseen (ei leirin vartijoita). */
  units(): Unit[] { return this.k.alive(this.army.map((a) => a.id)).filter((u) => !u.thrall); }

  private get roster(): readonly Recruit[] { return this.phase === 'raid' ? RAID_ROSTERS[this.k.foe.faction] : ROSTER; }
  /** Kerättävän armeijan täysi koko. */
  private get cap(): number { return this.roster.length; }
  /** Vapaa paikka leirissä. */
  private spot(): number {
    const live = new Set(this.units().map((u) => u.id));
    this.army = this.army.filter((a) => live.has(a.id));
    const taken = new Set(this.army.map((a) => a.spot)), free = CAMP_SPOTS.findIndex((_, i) => !taken.has(i));
    return free < 0 ? this.army.length % CAMP_SPOTS.length : free;
  }
  private enlist(u: Unit, spot: number): void {
    this.army.push({ id: u.id, spot });
    this.settle(u, CAMP_SPOTS[spot]!);
  }
  /** Uusi joukko armeijaan: ilmestyy pisteen from luo ja kävelee paikalleen leirissä. null = suoraan paikalleen. */
  private recruit(from: Vec | null, name: Recruit = this.roster[this.recruited++ % this.roster.length]!): void {
    const spot = this.spot();
    this.enlist(this.k.spawnFoe(this.own(name), from ?? CAMP_SPOTS[spot]!, { leash: null }), spot);
  }
  private grow(): void {
    if (!this.phase) return;
    const { every } = MUSTER[this.phase];
    const { cap } = this, size = this.units().length;
    if (size >= cap || !this.stands('fortress')) { this.grewAt = this.now; return; } // täysi armeija ei kerää kasvua varastoon
    if (this.now - this.grewAt < every) return;
    this.grewAt += every;
    const n = size >= ARMY_CAP / 2 ? (cap - ARMY_CAP / 2) / (ARMY_CAP / 2) : 1; // suurempi armeija kasvaa loppupäässä nopeammin
    for (let i = 0; i < Math.min(n, cap - size); i++) this.recruit(COURTYARD);
  }

  /** Varoittaa pelaajaa lähtevästä hyökkäyksestä (WAVE_WARNING ennen lähtöä). */
  private warn(raid: 'land' | 'air'): void { say(this.k.w, this.k.me.belief!, { k: 'campRaid', raid }, 'bad', raid === 'air' ? PLAYER_BASE : CAMP); }
  /** Kerääntynyt armeija lähtee hyökkäykseen pelaajan tukikohtaa kohti. Vaiheen vähimmäiskokoon puuttuvat tulevat linnoituksesta. Palauttaa hyökkääjät. */
  launch(): Unit[] {
    const min = MUSTER[this.phase ?? 'raid'].min;
    while (this.units().length < min) this.recruit(COURTYARD);
    this.phase = null;
    return this.send(RAID_GATHERED);
  }
  private send(gathered = GATHERED): Unit[] {
    const { k } = this, units = this.units();
    this.army = [];
    this.recruited = 0;
    for (const u of units) { k.setLeash(u, null); u.hold = false; }
    k.orderFoe(units, { kind: 'attack', points: [MARCH[0]!], stance: 'fireAtWill' });
    this.raids.push({ ids: units.map((u) => u.id), size: units.length, stage: 0, since: this.now, gathered });
    return units;
  }
  /** Viimeksi lähteneen maahyökkäyksen elossa olevat joukot. Tyhjä, kun hyökkäys on torjuttu: viimeiset pakenevat leiriin. */
  raiders(): Unit[] { return this.k.alive(this.raids.at(-1)?.ids ?? []); }

  // ---- Joka askel ----

  /** Joka askel kaikissa vaiheissa: armeijan kasvu, leirin puolustus ja jälleenrakennus sekä hyökkääjien johtaminen. */
  tick(): void {
    this.rebuild();
    if (this.now % THINK !== 0) return;
    this.grow();
    this.refillPosts();
    this.defend();
    if (this.begun) this.finale();
    for (const r of this.raids) this.lead(r);
    this.raids = this.raids.filter((r) => r.ids.length > 0);
    this.leadFlyers();
  }

  // ---- Leirin jälleenrakennus ----

  private rebuild(): void {
    const { k } = this, towers = this.campTowers().length;
    if (towers === 0) this.down = true; else if (towers === CAMP_TOWERS.length) this.down = false;
    if (!this.stands('fortress')) return;
    for (const b of this.camp()) {
      if (b.attackedAt > this.hitAt) this.hitAt = b.attackedAt;
      if (b.done) {
        if (b.hp < b.maxHp && this.now - this.hitAt > REBUILD_CALM) b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * 0.02) / TPS);
        continue;
      }
      if (this.crowded(b)) continue;
      const part = 1 / REBUILD_TICKS(b.kind);
      b.progress = Math.min(1, b.progress + part);
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.9 * part);
      if (b.progress >= 1 - 1e-9) k.finish(b);
    }
    if (this.now % THINK !== 0 || this.now - this.hitAt <= REBUILD_CALM) return;
    // Yksi torni ja yksi aidan pätkä kerrallaan.
    for (const group of [CAMP_TOWERS, PALISADE]) {
      if (group.some((p) => this.at(p)?.done === false)) continue;
      const next = group.find((p) => {
        const [kind, x, y] = p;
        return !this.at(p) && canPlaceOn(k.w.ground[1]!, kind, { x, y }, 'classic') === 'ok' && !this.crowded({ x, y, size: BUILDINGS[kind].size });
      });
      if (next) addBuilding(k.w, 1, next[0], next[1], next[2]);
    }
  }
  private crowded(site: { x: number; y: number; size: number }): boolean { return this.k.own().some((u) => !flies(u.kind) && u.aboard === 0 && rectDist(u, site) < REBUILD_CLEAR); }

  // ---- Vartijat ----

  private refill(s: Slot, from: Vec): void {
    const u = this.k.spawnFoe(s.kind, from, { leash: null });
    s.id = u.id;
    this.settle(u, s.at);
  }
  /** Leirin vartijat täydentyvät aina, linnoituksen väki vasta lopputaistelussa. Lopputaistelussa joukon oman rakennuksen pitää olla pystyssä. */
  private refillPosts(): void {
    for (const area of ['camp', 'fort'] as const) {
      const every = area === 'camp' ? CAMP_REFILL : FORT_REFILL, open = area === 'camp' ? !this.down : this.begun;
      const s = !open ? undefined : this.slots.find((o) => (o.role === 'camp') === (area === 'camp') && this.k.alive([o.id]).length === 0 && (this.begun ? this.supplied(o.kind) : this.stands('fortress')));
      if (!s) { this.refillAt[area] = this.now + every; continue; }
      if (this.now < this.refillAt[area]) continue;
      this.refillAt[area] = this.now + every;
      this.refill(s, this.begun ? this.door(sourceOf(s.kind)) : COURTYARD);
    }
  }
  private door(kind: FoeWork): Vec { const b = this.building(kind); return b ? { x: centreOf(b).x - 2.5, y: centreOf(b).y } : COURTYARD; }

  /** Joukko omalle paikalleen: pitää paikkansa, ja lieka palauttaa sen sinne. */
  private settle(u: Unit, at: Vec): void {
    u.hold = true;
    this.k.setLeash(u, { at, r: 3 });
    if (dist(u, at) > 1.5) this.k.orderFoe([u], { kind: 'move', points: [at] });
  }
  /** Leirin väki käy leiriä lähestyvien ja sitä ampuvien kimppuun, linnoituksen väki muurin sisään päässeiden. Muuten kaikki pysyvät paikoillaan. */
  private defend(): void {
    const { k } = this;
    const guards = (camp: boolean): { u: Unit; at: Vec }[] => this.slots.filter((s) => (s.role === 'camp') === camp).flatMap((s) => k.alive([s.id]).map((u) => ({ u, at: s.at })));
    const army = this.army.flatMap((a) => k.alive([a.id]).map((u) => ({ u, at: CAMP_SPOTS[a.spot]! })));
    this.meet([...guards(true), ...army], CAMP, this.camp(), (u) => dist(u, CAMP) <= WATCH);
    this.meet(guards(false), COURTYARD, this.foeBuildings().filter((b) => b.x >= WALL_X), (u) => dist(u, COURTYARD) <= WATCH && u.x > WALL_X);
  }
  private meet(crew: readonly { u: Unit; at: Vec }[], centre: Vec, houses: readonly Building[], near: (u: Unit) => boolean): void {
    const { k } = this, hit = new Set<number>();
    for (const o of [...houses, ...crew.map((c) => c.u)]) if (this.now - o.attackedAt <= REACTION) hit.add(o.attacker);
    const threats = k.own().filter((u) => isArmed(u.kind) && !flies(u.kind) && !u.burrowed && u.aboard === 0 && (near(u) || (hit.has(u.id) && dist(u, centre) <= CHASE)));
    for (const { u, at } of crew) {
      if (u.thrall) continue;
      if (threats.length > 0) {
        const foe = this.nearest(u, threats)!;
        u.hold = false;
        k.setLeash(u, { at: centre, r: CHASE + 2 });
        if (u.target === 0 && (!u.active || dist(u.active.center, foe) > 3)) k.orderFoe([u], { kind: 'attack', points: [vec(foe)] });
      } else if (!u.hold) this.settle(u, at);
    }
  }

  // ---- Hyökkääjät ----

  /** Johtaa hyökkäystä kerran sekunnissa: ensin yhdessä reittiä pitkin, sitten jokainen lähimmän kohteen kimppuun. */
  private lead(r: Raid): void {
    const { k } = this, units = k.alive(r.ids);
    r.ids = units.map((u) => u.id);
    if (units.length <= GIVE_UP && r.size > 2 * GIVE_UP) {
      for (const u of units) if (!u.thrall) this.enlist(u, this.spot());
      r.ids = [];
      return;
    }
    const to = MARCH[r.stage], free = units.filter((u) => !u.thrall);
    if (to) {
      const near = free.filter((u) => dist(u, to) <= STAGE_NEAR || u.x < to.x).length;
      if (near >= free.length * r.gathered || this.now - r.since > STAGE_PATIENCE) {
        r.stage++;
        r.since = this.now;
        const next = MARCH[r.stage];
        if (next) k.orderFoe(free.filter((u) => u.target === 0), { kind: 'attack', points: [next], stance: 'fireAtWill' });
      } else for (const u of free) if (!u.active && u.target === 0 && dist(u, to) > STAGE_NEAR) k.orderFoe([u], { kind: 'attack', points: [to], stance: 'fireAtWill' });
      return;
    }
    for (const u of free) {
      if (u.active || u.target !== 0 || u.siege !== 0) continue;
      const house = this.nearest(u, this.prey().map((b) => ({ ...centreOf(b), id: b.id }))), man = this.nearest(u, k.own().filter((o) => !flies(o.kind) && o.aboard === 0));
      if (house && (!man || dist(house, u) < dist(man, u))) k.orderFoe([u], { kind: 'attack', points: [vec(house)], targetId: house.id, stance: 'fireAtWill' });
      else if (man) k.orderFoe([u], { kind: 'attack', points: [vec(man)], stance: 'fireAtWill' });
    }
  }
  private prey(): Building[] { return this.k.w.buildings.filter((b) => b.owner === 0 && b.hp > 0 && b.kind !== 'wall' && b.kind !== 'gate'); }
  private nearest<T extends Vec>(from: Vec, of: readonly T[]): T | undefined {
    return of.reduce<T | undefined>((best, o) => (!best || dist(o, from) < dist(best, from) ? o : best), undefined);
  }
  /** Lentäjät tuhoavat tukikohdan rakennuksia yksi kerrallaan; joka aalto aloittaa eri kohdasta. */
  private leadFlyers(): void {
    const { k } = this, units = k.alive(this.flyers);
    this.flyers = units.map((u) => u.id);
    for (const u of units) {
      if (u.thrall || u.target !== 0 || (u.active && k.w.buildings.some((b) => b.id === u.active!.targetId && b.hp > 0))) continue;
      const mine = this.prey().filter((b) => b.done), kinds = BOMB_TARGETS.map((_, i) => BOMB_TARGETS[(i + this.sent) % BOMB_TARGETS.length]!);
      const b = kinds.map((kind) => mine.find((o) => o.kind === kind)).find((o) => o) ?? mine[0];
      if (b) k.orderFoe([u], { kind: 'attack', points: [centreOf(b)], targetId: b.id, stance: 'fireAtWill' });
    }
  }

  // ---- Lopputaistelu ----

  /** Puolustus täyteen ja aallot käyntiin. Pelaajan jo tuhoamat tuotantorakennukset nousevat uudestaan, murrettu muuri ja tuhotut tornit eivät. */
  beginFinale(full = false): void {
    const { k } = this;
    if (this.begun) return;
    this.begun = true;
    for (const plot of FORT) if ((FOE_WORKS as readonly BuildingKind[]).includes(plot[0]) && !this.building(plot[0])) this.raiseNear(plot);
    for (const plot of FINAL_TOWERS) this.raiseNear(plot);
    for (const s of this.slots) if (k.alive([s.id]).length === 0) this.refill(s, s.at);
    for (const p of FINAL_POSTS) this.man(p);
    k.foe.king.hp = maxHpOf(k.w, k.foe.king);
    this.muster('final', full);
    this.warnAt = this.now + CALM - WAVE_WARNING;
  }
  /** Rakennus paikalleen tai viereen, jos jotain on tiellä. */
  private raiseNear([kind, x, y]: Plot): void {
    const free = (p: Vec): boolean => canPlaceOn(this.k.w.ground[1]!, kind, p, 'classic') === 'ok';
    const at = free({ x, y }) ? { x, y } : findFreeBuildSpot(this.k.w, kind, { x, y });
    if (free(at)) this.k.raiseFoe(kind, at.x, at.y);
  }
  /** Lähteneiden maa-aaltojen määrä lopputaistelussa. */
  wavesSent(): number { return this.sent; }
  /** Nyt leiriin kokoontuvan aallon taso; -1 = ensimmäinen aalto eli kertynyt armeija. */
  private get tier(): number { return Math.min(WAVE_TOP, this.sent - 1); }
  private flyerKind(): UnitKind { return this.k.foe.faction === 'brute' ? 'flyingWagon' : 'griffinRider'; }

  private finale(): void {
    this.gather();
    if (this.goAt !== null) { if (this.now >= this.goAt) this.go(); return; }
    if (this.now < this.warnAt || this.raids.reduce((sum, r) => sum + r.ids.length, 0) >= RAIDERS_MAX) return;
    const land = this.landReady();
    if (!land && !this.airReady()) return;
    this.goLand = land;
    this.goAt = this.now + WAVE_WARNING;
    this.warn(land ? 'land' : 'air');
  }
  private airReady(): boolean { return (WAVE_FLYERS[this.tier] ?? 0) > 0 && this.supplied(this.flyerKind()); }
  /** Maa-aalto tarvitsee pystyssä olevan leirin, linnoituksen ja jonkin joukkoja tekevän rakennuksen. */
  private landReady(): boolean { return !this.down && this.stands('fortress') && (['barracks', 'stable', 'workshop'] as const).some((b) => this.stands(b)); }
  private go(): void {
    const { k } = this, air = this.airReady() ? WAVE_FLYERS[this.tier]! : 0;
    this.goAt = null;
    // Jos leiri tai rakennukset tuhottiin varoituksen jälkeen, maa-aalto jää tulematta ja uusi varoitus annetaan, kun leiri on taas pystyssä.
    const land = this.goLand && this.landReady();
    this.warnAt = land || air > 0 ? this.now + WAVE_EVERY - WAVE_WARNING : this.now;
    for (let i = 0; i < air; i++) this.flyers.push(k.spawnFoe(this.flyerKind(), this.door('airComplex'), { hold: false, leash: null }).id);
    if (!land) return;
    if (this.sent === 0) this.launch(); else this.send();
    this.sent++;
    this.gathering = WAVES[this.tier]!.map((n) => this.own(n));
    this.gatherEvery = Math.floor((WAVE_EVERY - 15 * TPS) / this.gathering.length);
    this.gatherAt = this.now + this.gatherEvery;
  }
  /** Seuraavan aallon joukot kävelevät rakennuksistaan leiriin yksi kerrallaan. Tuhotun rakennuksen joukot jäävät pois. */
  private gather(): void {
    if (this.gathering.length === 0 || this.now < this.gatherAt || this.down) return;
    this.gatherAt = this.now + this.gatherEvery;
    const kind = this.gathering.shift()!;
    if (this.supplied(kind)) this.recruit(this.door(sourceOf(kind)), kind);
  }
}
