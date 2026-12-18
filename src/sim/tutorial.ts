// Yhtenäinen interaktiivinen tutoriaali: opettaa kaikki pelimekaniikat sekä valitun puolen erikoisjoukot
// (Brute: jätti + lentävä vaunu, Noble: vakooja + M.O.L.E) yhdessä jatkuvassa ottelussa käsikirjoitetulla 72×72-kartalla.
import { createBelief, observeOwn, seeWorld, syncHoldings } from './belief';
import { addBuilding, finishBuilding, foodCap, queuedFood } from './buildings';
import { drawDisc, emptyChart } from './chart';
import { initClimate, setTutorialClimate } from './climate';
import { BUILDINGS, MANA, TRAINING, isMain } from './data';
import { startCourier } from './messengers';
import { halt } from './movement';
import { makeOrder, receiveOrder } from './orders';
import { centreOf, ringSpot } from './places';
import { Rng } from './rng';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import {
  T, TPS, idx, inMap,
  type BuildingKind, type CommandSpec, type Faction, type MineSpec, type ProductKind, type SpellKind,
  type TutorialChecklistItem, type TutorialCommandKey,
  type TutorialPermissions, type TutorialSpotlight, type TutorialState,
  type TutorialUiEvent, type UnitKind, type Vec, type Whirlpool,
} from './types';
import { flies, isArmed, STATS } from './units';
import { addUnit, createWorld, dist, maxHpOf, vec, type Building, type Unit, type World } from './world';

export const TUTORIAL_MAP_SIZE = 72;
export const TUTORIAL_SEED = 'TUTORIAL';

const PLAYER_BASE: Vec = { x: 16.5, y: 42.5 };
const ENEMY_BASE: Vec = { x: 56.5, y: 30.5 };
const MAIN_SPOT: Vec = { x: 14.5, y: 41.5 };
const FOREST_SPOT: Vec = { x: 17.5, y: 27.5 };
const MEADOW_SPOT: Vec = { x: 20.5, y: 46.5 };
const DEFENSE_SPOT: Vec = { x: 27.5, y: 41.5 };
const STAGING_SPOT: Vec = { x: 30.5, y: 41.5 };
const BRIDGE_MID: Vec = { x: 35.5, y: 41.5 };
const BRIDGE_WEST: Vec = { x: 32.5, y: 41.5 };
const BRIDGE_EAST: Vec = { x: 42.5, y: 41.5 };
const SANCTUM_SPOT: Vec = { x: 22.5, y: 36.5 };
const AIR_SPOT: Vec = { x: SANCTUM_SPOT.x + 4, y: SANCTUM_SPOT.y - 4 }; // Air complexin suunta
const CATAPULT_TREES: Vec = { x: 29.5, y: 31.5 };
const ICE_CROSSING: Vec = { x: 35.5, y: 21.5 };
const ICE_CROSSING_EAST: Vec = { x: 40.5, y: 21.5 };
const ENEMY_OUTPOST: Vec = { x: 47.5, y: 49.5 };

const ALL_COMMANDS: readonly TutorialCommandKey[] = [
  'move', 'attack', 'fight', 'stop',
  'gather', 'assist', 'repair',
  'stance', 'strength', 'queue', 'formation', 'patrol',
  'returnHome', 'follow', 'query', 'burrow',
  'forgeSketch', 'forgeLetter', 'release', 'looks',
];

const COMBAT_SOLDIERS: ReadonlySet<UnitKind> = new Set(['swordsman', 'spearman', 'archer', 'cavalry']);

interface TutorialMapData {
  terrain: Uint8Array;
  mines: MineSpec[];
  whirlpools: Whirlpool[];
}

/** Rakentaa käsin suunnitellun, deterministisen 72×72-tutoriaalikartan. */
function buildTutorialMap(): TutorialMapData {
  const N = TUTORIAL_MAP_SIZE;
  const terrain = new Uint8Array(N * N);
  terrain.fill(T.GRASS);
  const set = (x: number, y: number, tile: number): void => {
    if (inMap(x, y, N)) terrain[idx(x, y, N)] = tile;
  };
  const fillRect = (x0: number, y0: number, x1: number, y1: number, tile: number): void => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, tile);
  };
  const fillDisc = (cx: number, cy: number, r: number, tile: number): void => {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) set(x, y, tile);
      }
    }
  };

  // Reunoille luonnollinen metsä- ja vuorikehys
  fillRect(0, 0, N - 1, 2, T.MOUNTAIN);
  fillRect(0, N - 3, N - 1, N - 1, T.MOUNTAIN);
  fillRect(0, 0, 2, N - 1, T.MOUNTAIN);
  fillRect(N - 3, 0, N - 1, N - 1, T.MOUNTAIN);

  // Joki pohjoisesta etelään keskellä karttaa (x ~ 34..37)
  for (let y = 0; y < N; y++) {
    const bend = Math.round(Math.sin(y * 0.11) * 1.4);
    const cx = 35 + (y >= 37 && y <= 46 ? 0 : y >= 18 && y <= 25 ? 0 : bend);
    for (let dx = -1; dx <= 2; dx++) set(cx + dx, y, T.WATER);
  }
  // Etelän pyörre (pysyy sulana talvellakin)
  const whirlpools: Whirlpool[] = [{ x: 35.5, y: 56.5, r: 2.3, spin: 1 }];
  fillDisc(35.5, 56.5, 3.2, T.WATER);

  // Pääsilta (y = 40..42, x = 33..38) pelaajan tukikohdan edessä
  fillRect(33, 40, 38, 42, T.BRIDGE);

  // Metsät pelaajan lähellä (helppo puunhakkuu pohjoisessa ja etelässä)
  fillDisc(16, 23, 5.5, T.FOREST);
  fillDisc(22, 24, 4.2, T.FOREST);
  fillDisc(9, 55, 5.0, T.FOREST);
  fillDisc(18, 60, 4.8, T.FOREST);

  // Pieni puuvyöhyke katapulttiharjoitusta varten (x = 28..30, y = 30..33)
  fillRect(28, 30, 30, 33, T.FOREST);

  // Koristeellisia vuoria ja metsiä itärannalla
  fillDisc(47, 15, 4.5, T.MOUNTAIN);
  fillDisc(62, 52, 5.0, T.FOREST);
  fillDisc(44, 58, 4.2, T.FOREST);
  fillDisc(52, 41, 3.2, T.FOREST);

  // Selkeät aukeat tukikohtien, sillan ja jääylityksen ympärille
  fillDisc(PLAYER_BASE.x, PLAYER_BASE.y, 10.5, T.GRASS);
  fillDisc(DEFENSE_SPOT.x, DEFENSE_SPOT.y, 5.5, T.GRASS);
  fillDisc(BRIDGE_EAST.x, BRIDGE_EAST.y, 5.5, T.GRASS);
  fillDisc(ENEMY_BASE.x, ENEMY_BASE.y, 10.5, T.GRASS);
  fillDisc(ENEMY_OUTPOST.x, ENEMY_OUTPOST.y, 5.0, T.GRASS);
  // Pohjoisen jääylityksen rannat selkeäksi ruohoksi (vesi säilyy joessa x=34..37)
  fillRect(29, 19, 33, 24, T.GRASS);
  fillRect(38, 19, 43, 24, T.GRASS);
  // Varmistetaan silta ja sen päät
  fillRect(33, 40, 38, 42, T.BRIDGE);
  fillRect(30, 39, 32, 43, T.GRASS);
  fillRect(39, 39, 43, 43, T.GRASS);

  // Kultakaivokset (2×2): kotikaivos heti lännessä, varakaivos etelässä, vihollisen kaivos idässä
  const mines: MineSpec[] = [
    { x: 9, y: 40, gold: 12000 },
    { x: 22, y: 53, gold: 8000 },
    { x: 60, y: 24, gold: 8000 },
  ];
  for (const m of mines) {
    fillDisc(m.x + 1, m.y + 1, 3.2, T.GRASS);
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) set(m.x + dx, m.y + dy, T.MINE);
  }

  return { terrain, mines, whirlpools };
}

interface ChapterMeta {
  index: number;
  titleEn: string;
  titleFi: string;
}

const CHAPTERS: readonly ChapterMeta[] = [
  { index: 0, titleEn: 'Basics & Base', titleFi: 'Perusteet ja tukikohta' },
  { index: 1, titleEn: 'Training & Defense', titleFi: 'Koulutus ja puolustus' },
  { index: 2, titleEn: 'Combat Controls', titleFi: 'Taistelun hallinta' },
  { index: 3, titleEn: 'Scouting & Messengers', titleFi: 'Tutkiminen ja viestinviejät' },
  { index: 4, titleEn: 'Magic & Deception', titleFi: 'Taikuus ja huijaaminen' },
  { index: 5, titleEn: 'Faction Specials', titleFi: 'Puolen erikoisjoukot' },
  { index: 6, titleEn: 'Seasons & Finale', titleFi: 'Vuodenajat ja lopputaistelu' },
];

/** Vaiheiden indeksit, joihin viitataan useassa kohdassa. */
export const STEP_FACTION_UNIT = 16;
export const STEP_FACTION_MACHINE = 17;
export const STEP_CLIMATE = 18;
export const STEP_FINALE = 19;
export const TUTORIAL_STEP_COUNT = 20;

/** Valitun puolen erikoisjoukot: jalkaväki parakeista ja kone (Brute: lentävä vaunu Air complexista, Noble: M.O.L.E työpajasta). Molemmat vaativat sahan. */
export function factionSpecials(faction: Faction): { unit: 'giant' | 'spy'; machine: 'flyingWagon' | 'mole' } {
  return faction === 'brute' ? { unit: 'giant', machine: 'flyingWagon' } : { unit: 'spy', machine: 'mole' };
}

function makePermissions(
  buildings: BuildingKind[],
  products: ProductKind[],
  spells: SpellKind[],
  cmds: TutorialCommandKey[],
): TutorialPermissions {
  const commands = {} as Record<TutorialCommandKey, boolean>;
  for (const k of ALL_COMMANDS) commands[k] = false;
  for (const k of cmds) commands[k] = true;
  return { buildings, products, spells, commands };
}

/** Kumulatiiviset luvat kullekin vaiheelle (0..19). Vain valitun puolen erikoisjoukot avautuvat omissa vaiheissaan. */
export function permissionsForStep(step: number, faction: Faction = 'brute'): TutorialPermissions {
  const b: BuildingKind[] = [];
  const p: ProductKind[] = [];
  const s: SpellKind[] = [];
  const c: TutorialCommandKey[] = ['move', 'stop'];
  const specials = factionSpecials(faction);

  if (step >= 1) { b.push('main'); c.push('assist'); }
  if (step >= 2) { b.push('lumberMill'); p.push('worker'); c.push('gather'); }
  if (step >= 3) { b.push('farm', 'barracks'); }
  if (step >= 4) { p.push('swordsman', 'spearman', 'archer'); }
  if (step >= 5) { b.push('blacksmith'); p.push('fortress', 'weapons', 'armor', 'cavalry'); }
  if (step >= 6) { b.push('scoutTower', 'archerTower', 'wall', 'gate'); }
  if (step >= 7) { c.push('attack', 'fight', 'repair'); }
  if (step >= 8) { c.push('stance', 'strength', 'formation', 'queue', 'patrol', 'returnHome', 'follow'); }
  if (step >= 9) { p.push('scout'); }
  if (step >= 10) { p.push('messenger', 'minicommander'); c.push('query'); }
  if (step >= 11) { b.push('manaFountain'); p.push('sorcerer'); }
  if (step >= 12) { s.push('cloak', 'heal', 'fireball'); }
  if (step >= 13) { s.push('mindControl'); c.push('forgeSketch', 'release'); }
  if (step >= 14) { c.push('forgeLetter'); }
  if (step >= 15) { b.push('workshop'); p.push('castle', 'cannonTower', 'catapult', 'decoy'); c.push('looks'); }
  if (step >= STEP_FACTION_UNIT) { p.push(specials.unit); }
  if (step >= STEP_FACTION_MACHINE) {
    p.push(specials.machine);
    if (specials.machine === 'mole') c.push('burrow');
    else b.push('airComplex'); // lentävä vaunu tehdään Air complexissa
  }
  if (step >= STEP_FINALE) { b.push('futuristicTech'); }

  return makePermissions(b, p, s, c);
}

/** Luo tutoriaaliottelun pelimoottorin tilan ja ohjaajan. */
export function createTutorialDirector(faction: Faction = 'brute'): {
  scenario: Scenario;
  director: TutorialDirector;
} {
  const enemyFaction: Faction = faction === 'brute' ? 'noble' : 'brute';
  const map = buildTutorialMap();
  const rng = new Rng(`${TUTORIAL_SEED}/ottelu`);
  const w = createWorld(
    map.terrain,
    [
      { faction, team: 0, control: 'seat', base: PLAYER_BASE },
      { faction: enemyFaction, team: 1, control: 'script', base: ENEMY_BASE },
    ],
    map.mines,
    rng,
    map.whirlpools,
    false,
    { seasons: false, dayNight: false, startSeason: 'summer', startNight: false, climatePace: 'normal' },
  );

  // Pelaaja 0: kuningas ja alkuresurssit
  const p0 = w.players[0]!;
  p0.gold = 650;
  p0.wood = 260;
  const chart = emptyChart(w.mapSize);
  drawDisc(chart, w.ground[0]!, PLAYER_BASE.x, PLAYER_BASE.y, 16, 0);
  p0.king = addUnit(w, 0, 'commander', PLAYER_BASE, chart.terrain.slice());
  p0.belief = createBelief(0, chart);

  // Pelaaja 1: vihollisen linnoitus idässä (täysin passiivinen kunnes käsikirjoitus sallii!)
  const p1 = w.players[1]!;
  placeTutorialEnemyFort(w);
  p1.king = addUnit(w, 1, 'commander', { x: ENEMY_BASE.x - 2.5, y: ENEMY_BASE.y + 1.5 });
  p1.king.rooted = true;
  p1.king.stance = 'whenAttacked';

  // Vihollisen vartijat linnan edessä (passiivisia ennen lopputaistelua, mutta puolustavat jos pelaaja hyökkää)
  const fortGuardSpots: [UnitKind, Vec][] = [
    ['swordsman', { x: ENEMY_BASE.x - 5.5, y: ENEMY_BASE.y + 0.5 }],
    ['swordsman', { x: ENEMY_BASE.x - 5.5, y: ENEMY_BASE.y + 2.5 }],
    ['archer', { x: ENEMY_BASE.x - 3.5, y: ENEMY_BASE.y - 1.5 }],
    ['archer', { x: ENEMY_BASE.x - 3.5, y: ENEMY_BASE.y + 3.5 }],
  ];
  for (const [kind, pos] of fortGuardSpots) {
    const u = addUnit(w, 1, kind, pos);
    u.stance = 'whenAttacked';
  }

  initClimate(w);
  setTutorialClimate(w, 'summer', false, { announce: false });
  observeOwn(w, p0.belief);
  seeWorld(w, p0.belief);
  updateRoutes(w, p0.belief);

  const scenario: Scenario = { world: w, scripts: [], envoys: [] };
  const director = new TutorialDirector(w, faction);
  return { scenario, director };
}

function placeTutorialEnemyFort(w: World): void {
  const bx = Math.floor(ENEMY_BASE.x);
  const by = Math.floor(ENEMY_BASE.y);
  const raise = (kind: BuildingKind, x: number, y: number): void => {
    finishBuilding(w, addBuilding(w, 1, kind, x, y));
  };
  raise('main', bx - 1, by - 1);
  raise('barracks', bx + 3, by - 2);
  raise('farm', bx + 3, by + 2);
  raise('farm', bx - 1, by - 5);
  raise('archerTower', bx - 5, by - 3);
  raise('archerTower', bx - 5, by + 4);
  // Lyhyt etumuuri
  for (let dy = -2; dy <= 3; dy++) {
    if (dy === 0 || dy === 1) continue;
    raise('wall', bx - 7, by + dy);
  }
  w.news = [];
}

/** Ohjaa tutoriaalin vaiheita, skriptattuja tapahtumia, resursseja ja tavoitteiden täyttymistä. */
export class TutorialDirector {
  private step = 0;
  private stepTick = 0;

  // Seurattavat suoritukset
  private kingStart: Vec;
  private kingMoved = false;
  private startWood = 0;
  private gatheredWood = false;
  private raidSpawned = false;
  private raidIds: number[] = [];
  private repairChipped = false;
  private didFormation = false;
  private didStanceOrStrength = false;
  private didQueue = false;
  private scoutTrained = false;
  private messengerDispatched = false;
  private castStealth = false;
  private castHeal = false;
  private castFireball = false;
  private healTargetId = 0;
  private dummyIds: number[] = [];
  private decoyScoutId = 0;
  private scoutForged = false;
  private heldFire = new Set<number>(); // velhot, jotka eivät saa ampua kaapattavaa vihollista
  private scoutReleasedAfterForge = false;
  private enemyMessengerId = 0;
  private messengerTargetIds: number[] = [];
  private messengerForged = false;
  private decoyChangedLooks = false;
  private catapultTreesBefore = 0;
  private catapultClearedTree = false;
  private climateEntered = false;
  private touchedIce = false;
  private completedCrossing = false;
  private crossedIce = false;
  private iceCrossers = new Map<number, 'west' | 'east'>();
  private manualContinue = false;
  private finaleStarted = false;
  private spyCrossed = false;
  private didBurrow = false;

  constructor(private w: World, private faction: Faction = 'brute') {
    this.kingStart = vec(w.players[0]!.king);
    this.startWood = w.players[0]!.wood;
  }

  get currentStep(): number { return this.step; }

  /** Valvoo pelaajan käskyä ennen sen lähettämistä pelimoottoriin ja tallentaa tutoriaalitapahtumat. */
  onCommand(spec: CommandSpec): boolean {
    const perms = this.perms();
    const cmds = perms.commands;

    if (spec.kind === 'move' && !cmds.move) return false;
    if (spec.kind === 'stop' && !cmds.stop) return false;
    if (spec.kind === 'attack' && !cmds.attack) return false;
    if (spec.kind === 'gather' && !cmds.gather) return false;
    if (spec.kind === 'assist' && !cmds.assist) return false;
    if (spec.kind === 'repair' && !cmds.repair) return false;
    if (spec.kind === 'follow' && !cmds.follow) return false;
    if (spec.kind === 'build' && spec.building && !perms.buildings.includes(spec.building)) return false;
    if (spec.kind === 'cast' && spec.spell && !perms.spells.includes(spec.spell)) return false;
    const isQuery = spec.kind === 'none'
      && spec.stance === undefined
      && spec.hold === undefined
      && spec.fight === undefined
      && spec.returnHome === undefined
      && spec.looks === undefined
      && spec.burrow === undefined;
    if (isQuery && !cmds.query) return false;
    if ((spec.stance !== undefined || spec.hold !== undefined) && !cmds.stance) return false;
    if ((spec.patrol || spec.then?.some((s) => s.patrol)) && !cmds.patrol) return false;
    if (spec.fight !== undefined && !cmds.fight) return false;
    if (spec.returnHome !== undefined && !cmds.returnHome) return false;
    if (spec.looks !== undefined && !cmds.looks) return false;
    if (spec.burrow !== undefined && !cmds.burrow) return false;
    if (spec.line && spec.line.length >= 2 && !cmds.formation) return false;
    if ((spec.append || (spec.then && spec.then.length > 0)) && !cmds.queue) return false;

    // Kirjataan pelaajan tekemät erikoistoiminnot
    if (spec.line && spec.line.length >= 2) this.didFormation = true;
    if (spec.append || (spec.then && spec.then.length > 0)) this.didQueue = true;
    if (spec.stance !== undefined || spec.hold !== undefined || spec.fight !== undefined || spec.strength !== 1) this.didStanceOrStrength = true;
    if (spec.looks !== undefined) this.decoyChangedLooks = true;
    if (spec.burrow === true) this.didBurrow = true;
    if (spec.kind === 'cast') {
      if (spec.spell === 'cloak') this.castStealth = true;
      if (spec.spell === 'heal') this.castHeal = true;
      if (spec.spell === 'fireball') this.castFireball = true;
    }
    return true;
  }

  private perms(): TutorialPermissions {
    return permissionsForStep(this.step, this.faction);
  }

  onTrain(kind: ProductKind): boolean {
    return this.perms().products.includes(kind);
  }

  onForgeSketch(): boolean {
    if (!this.perms().commands.forgeSketch) return false;
    this.scoutForged = true;
    return true;
  }

  onForgeLetter(): boolean {
    if (!this.perms().commands.forgeLetter) return false;
    this.messengerForged = true;
    return true;
  }

  onRelease(unitId: number): boolean {
    if (!this.perms().commands.release) return false;
    if (unitId === this.decoyScoutId && this.scoutForged) this.scoutReleasedAfterForge = true;
    return true;
  }

  notify(event: TutorialUiEvent): void {
    if (event === 'formation') this.didFormation = true;
    else if (event === 'queue') this.didQueue = true;
    else if (event === 'stanceOrStrength') this.didStanceOrStrength = true;
    else if (event === 'continue') {
      if (this.step === STEP_CLIMATE) this.manualContinue = true;
    } else if (event === 'skip') {
      this.skipCurrentStep();
    }
  }

  /** Kutsutaan jokaisen sim-askeleen jälkeen: nopeuttaa rakentamista/koulutusta, ohjaa vihollisia ja tarkistaa etenemisen. */
  afterStep(): void {
    this.stepTick++;
    this.acceleratePlayerProgress();
    this.keepEnemySafe();
    this.updateStepScripts();
    this.trackProgress();
    this.checkAdvance();
  }

  /** Nopeuttaa pelaajan rakentamista ja kouluttamista tutoriaalissa (~2.5×), jotta odottelu jää lyhyeksi. */
  private acceleratePlayerProgress(): void {
    const w = this.w;
    for (const b of w.buildings) {
      if (b.owner !== 0 || b.hp <= 0) continue;
      if (!b.done && b.builders > 0) {
        const extra = (1.5 * b.builders) / (BUILDINGS[b.kind].seconds * TPS);
        b.progress = Math.min(0.999, b.progress + extra);
        b.hp = Math.min(b.maxHp, b.hp + b.maxHp * extra);
      }
      if (b.done && b.queue.length > 0) {
        const q = b.queue[0]!;
        if (q.left > 2) q.left -= 2;
      }
    }
    // Pidä pelaajan velholla mukavasti manaa loitsu- ja huijausvaiheissa
    if (this.step >= 12 && this.step <= 15) {
      for (const u of w.units) {
        if (u.owner === 0 && !u.dead && u.kind === 'sorcerer' && u.mana < MANA.max) {
          u.mana = Math.min(MANA.max, u.mana + 0.15);
        }
      }
    }
  }

  /** Varmistaa, ettei vihollinen hyökkää omin päin ennen lupaa. */
  private keepEnemySafe(): void {
    const w = this.w;
    if (this.step >= STEP_FINALE) return;
    // Estä vihollisen karkailu länsirannalle (lukuun ottamatta vaiheen 7 käsikirjoitettua hyökkäystä & huijaustiedustelijaa/lähettiä)
    const allowedWest = new Set<number>([...this.raidIds, this.decoyScoutId, this.enemyMessengerId]);
    for (const u of w.units) {
      if (u.owner !== 1 || u.dead || u.thrall) continue;
      if (!allowedWest.has(u.id) && u.x < 39) {
        halt(u);
        u.x = Math.max(u.x, 40);
        u.post = vec(u);
      }
    }
    // Varmista, ettei pelaajan kuningas kuole vahingossa ennen lopputaistelua
    const king = w.players[0]!.king;
    if (!king.dead && king.hp < STATS.commander.hp * 0.35) {
      king.hp = STATS.commander.hp * 0.6;
    }
  }

  /** Käsikirjoitetut tapahtumat kussakin vaiheessa. */
  private updateStepScripts(): void {
    const w = this.w;
    const p0 = w.players[0]!;

    // Vaihe 7 (index 7): Käsikirjoitettu hyökkäys & korjausharjoitus
    if (this.step === 7 && !this.raidSpawned && this.stepTick >= 15) {
      this.raidSpawned = true;
      // Tasapainotettu pieni hyökkäys: 2 miekkamiestä + 1 jousimies (70% HP),
      // jotta jousitorni + mitkä tahansa 3 pelaajan sotilasta torjuvat sen aina varmasti!
      const specs: [UnitKind, Vec][] = [
        ['swordsman', { x: 38.5, y: 40.5 }],
        ['swordsman', { x: 38.5, y: 42.5 }],
        ['archer', { x: 39.8, y: 41.5 }],
      ];
      const target = this.playerDefenseTarget();
      const raiders: Unit[] = [];
      for (const [kind, pos] of specs) {
        const u = addUnit(w, 1, kind, pos);
        u.hp = Math.round(u.hp * 0.7);
        u.stance = 'fireAtWill';
        raiders.push(u);
        this.raidIds.push(u.id);
      }
      const order = makeOrder(
        w, 1,
        { unitIds: raiders.map((u) => u.id), kind: 'attack', points: [target], strength: 2 },
        raiders.map((u) => ({ id: u.id, kind: u.kind, x: u.x, y: u.y })),
        w.ground[1]!,
      );
      for (const u of raiders) receiveOrder(w, u, order);
    }
    if (this.step === 7 && this.raidSpawned && !this.repairChipped && this.raidersRemaining() === 0) {
      // Jos puolustus tuhosi hyökkääjät niin nopeasti ettei mikään rakennus naarmuuntunut,
      // annetaan etummaiselle tornille/muurille pieni kolhu korjausharjoitusta varten.
      const damaged = w.buildings.some((b) => b.owner === 0 && b.done && b.hp < b.maxHp - 5);
      if (!damaged) {
        const front = this.frontPlayerBuilding();
        if (front) front.hp = Math.max(40, Math.round(front.maxHp * 0.78));
      }
      this.repairChipped = true;
    }

    // Vaihe 12 (index 12): Loitsuharjoitus — passiivinen kohdepartio sillan itäpäässä
    if (this.step === 12 && this.dummyIds.length === 0) {
      const spots: [UnitKind, Vec][] = [
        ['swordsman', { x: 40.5, y: 40.5 }],
        ['spearman', { x: 41.2, y: 42.0 }],
      ];
      for (const [kind, pos] of spots) {
        const u = addUnit(w, 1, kind, pos);
        u.stance = 'dontAttack';
        u.rooted = true;
        this.dummyIds.push(u.id);
      }
      // Haavoitetaan yksi oma elävä sotilas, jotta Parannus-loitsulla on järkevä kohde
      const wounded = w.units.find((u) => u.owner === 0 && !u.dead && !u.thrall && COMBAT_SOLDIERS.has(u.kind))
        ?? w.units.find((u) => u.owner === 0 && !u.dead && !u.thrall && u.kind === 'sorcerer');
      if (wounded) {
        wounded.hp = Math.max(1, Math.round(maxHpOf(w, wounded) * 0.45));
        this.healTargetId = wounded.id;
      }
    }

    this.holdSorcererFire();

    // Vaihe 13 (index 13): Vihollisen tiedustelija sillalla -> kaappaa, väärennä kartta ja vapauta
    if (this.step === 13 && !this.scoutForged) {
      const existing = w.byId.get(this.decoyScoutId);
      if (!existing || existing.dead) {
        this.spawnTutorialEnemyScout();
      } else if (!existing.thrall && dist(existing, BRIDGE_WEST) > 2.2) {
        // Ohjaa tiedustelija sillan länsipäähän näkyviin
        if (!existing.active) {
          const ord = makeOrder(
            w, 1,
            { unitIds: [existing.id], kind: 'move', points: [BRIDGE_WEST], strength: 2 },
            [{ id: existing.id, kind: existing.kind, x: existing.x, y: existing.y }],
            w.ground[1]!,
          );
          receiveOrder(w, existing, ord);
        }
      }
    }

    // Vaihe 14 (index 14): Vihollisen viestinviejä sillalla -> kaappaa ja väärennä käsky
    if (this.step === 14 && !this.messengerForged) {
      this.ensureMessengerTargets();
      const existing = w.byId.get(this.enemyMessengerId);
      const valid = existing && !existing.dead && existing.courier && !existing.courier.home && existing.courier.todo.length > 0;
      if (!valid) {
        // Estä perille menneen väärentämättömän hyökkäyskäskyn käynnistyminen
        for (const tid of this.messengerTargetIds) {
          const tu = w.byId.get(tid);
          if (tu && !tu.dead) { halt(tu); tu.active = null; tu.queue = []; tu.stance = 'dontAttack'; }
        }
        this.spawnTutorialEnemyMessenger();
      } else if (existing && !existing.thrall && existing.x < 35.5 && w.tick % 3 !== 0) {
        // Hidastetaan lähetin ravia sillan länsipäässä, jotta pelaajan velho ehtii loitsia ja väärentää mukavasti
        existing.x = existing.px;
        existing.y = existing.py;
      }
    }

    // Vaihe 15 (index 15): Lasketaan katapultin kohdemetsän puut vaiheen alussa
    if (this.step === 15 && this.catapultTreesBefore === 0) {
      this.catapultTreesBefore = this.countCatapultTrees();
    }

    // Vaihe 18: Vuodenajat ja yö — talven jäätyminen + yö
    if (this.step === STEP_CLIMATE && !this.climateEntered) {
      this.climateEntered = true;
      setTutorialClimate(w, 'winter', true, { announce: true });
      // Paljastetaan pohjoisen jääylitys kartalle, jotta pelaaja näkee jäätyneen joen heti
      if (p0.belief) {
        drawDisc(p0.belief.chart, w.ground[0]!, ICE_CROSSING.x, ICE_CROSSING.y, 8, w.tick);
        p0.belief.chartVersion++;
      }
    }

    // Vaihe 19: Lopputaistelu — siirrä mahdolliset jäälle jääneet rannalle, palauta kesäpäivä ja avaa linnan suunta
    if (this.step === STEP_FINALE && !this.finaleStarted) {
      this.finaleStarted = true;
      this.rescueUnitsFromIce();
      setTutorialClimate(w, 'summer', false, { announce: false });
      // Paljasta vihollisen linnoituksen suunta kartalle, jos pelaaja ei ole vielä tutkinut sinne asti
      if (p0.belief) {
        drawDisc(p0.belief.chart, w.ground[0]!, ENEMY_BASE.x, ENEMY_BASE.y, 7, w.tick);
        p0.belief.chartVersion++;
      }
      // Siivoa mahdolliset harjoitusnuket
      for (const id of [...this.dummyIds, ...this.messengerTargetIds]) {
        const u = w.byId.get(id);
        if (u && !u.dead) { u.hp = 0; u.dead = true; }
      }
    }
  }

  /** Vaiheissa 13–14 kaapataan vihollisia: velho ei saa ampua niitä ennen loitsua. Pelaajan oma käytöstilan vaihto pysyy voimassa. */
  private holdSorcererFire(): void {
    const hold = this.step === 13 || this.step === 14;
    if (!hold && this.heldFire.size === 0) return;
    for (const u of this.w.units) {
      if (u.owner !== 0 || u.dead || u.thrall || u.kind !== 'sorcerer') continue;
      if (hold && !this.heldFire.has(u.id)) {
        this.heldFire.add(u.id);
        if (u.stance === 'fireAtWill' && u.hold) u.stance = 'dontAttack'; // velhon oletus: vapaasti, paikka pidetään
      } else if (!hold && this.heldFire.has(u.id) && u.stance === 'dontAttack') u.stance = 'fireAtWill';
    }
    if (!hold) this.heldFire.clear();
  }

  private spawnTutorialEnemyScout(): void {
    const w = this.w;
    const u = addUnit(w, 1, 'scout', { x: 37.5, y: 41.2 });
    u.stance = 'dontAttack';
    u.returnHome = true;
    u.sketch = emptyChart(w.mapSize);
    // Esipiirretään tiedustelijan karttaan pelaajan tukikohdan ympäristö, jotta väärennettävää riittää!
    drawDisc(u.sketch, w.ground[1]!, PLAYER_BASE.x + 4, PLAYER_BASE.y, 16, Math.max(0, w.tick - 10));
    drawDisc(u.sketch, w.ground[1]!, BRIDGE_MID.x, BRIDGE_MID.y, 10, w.tick);
    let markId = 9000;
    for (const b of w.buildings) {
      if (b.owner === 0 && b.done) {
        u.sketch.buildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, tick: w.tick });
      }
    }
    for (const pu of w.units) {
      if (pu.owner === 0 && !pu.dead && isArmed(pu.kind)) {
        u.sketch.marks.set(markId++, { id: pu.id, kind: pu.kind, x: pu.x, y: pu.y, tick: w.tick });
      }
    }
    const ord = makeOrder(
      w, 1,
      { unitIds: [u.id], kind: 'move', points: [BRIDGE_WEST], strength: 2 },
      [{ id: u.id, kind: u.kind, x: u.x, y: u.y }],
      w.ground[1]!,
    );
    receiveOrder(w, u, ord);
    this.decoyScoutId = u.id;
  }

  private ensureMessengerTargets(): void {
    const w = this.w;
    this.messengerTargetIds = this.messengerTargetIds.filter((id) => {
      const u = w.byId.get(id);
      return u && !u.dead;
    });
    if (this.messengerTargetIds.length === 0) {
      const spots: Vec[] = [{ x: ENEMY_OUTPOST.x - 1, y: ENEMY_OUTPOST.y }, { x: ENEMY_OUTPOST.x + 1, y: ENEMY_OUTPOST.y }];
      for (const pos of spots) {
        const u = addUnit(w, 1, 'swordsman', pos);
        u.stance = 'dontAttack';
        u.rooted = true;
        this.messengerTargetIds.push(u.id);
      }
    }
  }

  private spawnTutorialEnemyMessenger(): void {
    const w = this.w;
    const targets = this.messengerTargetIds
      .map((id) => w.byId.get(id))
      .filter((u): u is Unit => !!u && !u.dead);
    if (!targets.length) return;
    const m = addUnit(w, 1, 'messenger', { x: 32.5, y: 41.0 });
    m.stance = 'dontAttack';
    const order = makeOrder(
      w, 1,
      { unitIds: targets.map((t) => t.id), kind: 'attack', points: [DEFENSE_SPOT], strength: 2, stance: 'fireAtWill' },
      targets.map((t) => ({ id: t.id, kind: t.kind, x: t.x, y: t.y })),
      w.ground[1]!,
    );
    startCourier(w, m, order, targets.map((t) => ({ id: t.id, kind: t.kind, at: vec(t), route: [] })));
    this.enemyMessengerId = m.id;
  }

  private trackProgress(): void {
    const w = this.w;
    const p0 = w.players[0]!;
    if (!this.kingMoved && dist(p0.king, this.kingStart) >= 2.2) this.kingMoved = true;
    if (!this.gatheredWood) {
      const chopping = w.units.some((u) => u.owner === 0 && !u.dead && u.kind === 'worker' && (u.gather?.kind === 'wood' || u.carrying === 'wood'));
      if (chopping || p0.wood > this.startWood) this.gatheredWood = true;
    }
    if (!this.scoutTrained && this.countOwn('scout') >= 1) this.scoutTrained = true;
    if (!this.messengerDispatched) {
      const dispatched = w.units.some((u) => u.owner === 0 && !u.dead && u.kind === 'messenger' && (u.courier !== null || u.meetChiefId !== 0));
      if (dispatched) this.messengerDispatched = true;
    }
    if (!this.scoutReleasedAfterForge && this.scoutForged) {
      const sc = w.byId.get(this.decoyScoutId);
      if (!sc || sc.dead || !sc.thrall) this.scoutReleasedAfterForge = true;
    }
    if (!this.catapultClearedTree && this.catapultTreesBefore > 0 && this.countCatapultTrees() < this.catapultTreesBefore) {
      this.catapultClearedTree = true;
    }
    if (!this.spyCrossed && w.units.some((u) => u.owner === 0 && !u.dead && !u.thrall && u.kind === 'spy' && u.x >= 38.5)) {
      this.spyCrossed = true;
    }
    if (!this.didBurrow && w.units.some((u) => u.owner === 0 && !u.dead && !u.thrall && u.kind === 'mole' && u.burrowed)) {
      this.didBurrow = true;
    }
    if (this.step === STEP_CLIMATE && !this.crossedIce) {
      const N = w.mapSize;
      const ground = w.ground[0]!;
      let onIce = false;
      for (const u of w.units) {
        if (u.owner !== 0 || u.dead || u.thrall || flies(u.kind) || u.burrowed) continue;
        const tx = Math.floor(u.x), ty = Math.floor(u.y);
        if (!inMap(tx, ty, N)) continue;
        const tile = ground[idx(tx, ty, N)];
        if (tile === T.ICE) {
          onIce = true;
          this.touchedIce = true;
          if (!this.iceCrossers.has(u.id)) {
            this.iceCrossers.set(u.id, u.x < 35.5 ? 'west' : 'east');
          }
        } else {
          const entry = this.iceCrossers.get(u.id);
          if (entry && tile !== T.WATER) {
            const reachedOtherBank = entry === 'west' ? u.x >= 36.5 : u.x <= 34.5;
            if (reachedOtherBank) this.completedCrossing = true;
            this.iceCrossers.delete(u.id);
          }
        }
      }
      // Vaihe valmistuu vasta, kun joki on ylitetty jään yli vastarannalle JA kaikki omat joukot ovat poissa jäältä
      if (this.completedCrossing && !onIce) this.crossedIce = true;
    }
  }

  private checkAdvance(): void {
    if (this.step >= TUTORIAL_STEP_COUNT - 1) return;
    if (this.isStepDone(this.step)) {
      this.advanceTo(this.step + 1);
    }
  }

  private advanceTo(next: number): void {
    this.step = Math.min(TUTORIAL_STEP_COUNT - 1, next);
    this.stepTick = 0;
    this.topUpForStep(this.step);
  }

  /** Varmistaa, ettei pelaaja joudu odottamaan resursseja kohtuuttomasti uuden vaiheen alkaessa. */
  private topUpForStep(step: number): void {
    const p0 = this.w.players[0]!;
    const ensure = (gold: number, wood: number): void => {
      if (p0.gold < gold) p0.gold = gold;
      if (p0.wood < wood) p0.wood = wood;
      if (p0.belief) syncHoldings(this.w, p0.belief);
    };
    switch (step) {
      case 1: ensure(500, 220); break;
      case 2: ensure(250, 120); break;
      case 3: ensure(380, 280); break;
      case 4: ensure(450, 150); break;
      case 5: ensure(1000, 520); break;
      case 6: ensure(350, 320); break;
      case 7: ensure(220, 180); break;
      case 9: ensure(200, 100); break;
      case 10: ensure(420, 140); break;
      case 11: ensure(420, 240); break;
      case 15: ensure(1650, 1050); break;
      case STEP_FACTION_UNIT: ensure(600, 250); this.ensureFoodRoom(TRAINING[factionSpecials(this.faction).unit].food); break;
      case STEP_FACTION_MACHINE: ensure(1000, 750); this.ensureFoodRoom(TRAINING[factionSpecials(this.faction).machine].food); break;
      case STEP_FINALE: ensure(800, 500); break;
    }
  }

  /** Tutoriaalin apu: jos ruoka ei riitä erikoisjoukolle, pystytetään valmis maatila tukikohdan niitylle. */
  private ensureFoodRoom(need: number): void {
    const w = this.w;
    for (let guard = 0; guard < 4; guard++) {
      let used = queuedFood(w, 0);
      for (const u of w.units) {
        if (u.owner !== 0 || u.dead || u.thrall) continue;
        used += (TRAINING as Partial<Record<UnitKind, { food: number }>>)[u.kind]?.food ?? 0;
      }
      if (foodCap(w, 0) - used >= need) break;
      const spot = this.findFreeBuildSpot('farm', { x: MEADOW_SPOT.x - 4, y: MEADOW_SPOT.y + 4 });
      finishBuilding(w, addBuilding(w, 0, 'farm', spot.x, spot.y));
    }
    const p0 = w.players[0]!;
    if (p0.belief) { observeOwn(w, p0.belief); syncHoldings(w, p0.belief); }
  }

  /** Ohita nykyinen vaihe turvallisesti (täyttää puuttuvat tekniset edellytykset tarvittaessa). */
  private skipCurrentStep(): void {
    if (this.step >= TUTORIAL_STEP_COUNT - 1) return;
    const w = this.w;
    const p0 = w.players[0]!;
    const ensureBuilding = (kind: BuildingKind, near: Vec): Building => {
      const existing = w.buildings.find((b) => b.owner === 0 && b.hp > 0 && (isMain(kind) ? isMain(b.kind) : b.kind === kind));
      if (existing) {
        if (!existing.done) finishBuilding(w, existing);
        return existing;
      }
      const spot = this.findFreeBuildSpot(kind, near);
      const b = addBuilding(w, 0, kind, spot.x, spot.y);
      finishBuilding(w, b);
      return b;
    };

    switch (this.step) {
      case 1: ensureBuilding('main', MAIN_SPOT); break;
      case 2:
        ensureBuilding('main', MAIN_SPOT);
        while (this.countOwn('worker') < 2) addUnit(w, 0, 'worker', { x: PLAYER_BASE.x + 2, y: PLAYER_BASE.y });
        break;
      case 3: {
        for (const b of w.buildings) if (b.owner === 0 && b.hp > 0 && b.kind === 'farm' && !b.done) finishBuilding(w, b);
        const farmSpots: Vec[] = [MEADOW_SPOT, { x: MEADOW_SPOT.x, y: MEADOW_SPOT.y + 3 }];
        while (this.countDone('farm') < 2) {
          const spot = this.findFreeBuildSpot('farm', farmSpots[this.countDone('farm')] ?? MEADOW_SPOT);
          finishBuilding(w, addBuilding(w, 0, 'farm', spot.x, spot.y));
        }
        ensureBuilding('barracks', { x: MEADOW_SPOT.x + 3, y: MEADOW_SPOT.y });
        break;
      }
      case 4: {
        const bar = ensureBuilding('barracks', MEADOW_SPOT);
        while (this.countSoldiers() < 3) addUnit(w, 0, 'swordsman', ringSpot(w, p0.king, bar) ?? MEADOW_SPOT);
        break;
      }
      case 5: {
        const m = ensureBuilding('main', MAIN_SPOT);
        if (m.kind === 'main') { m.kind = 'fortress'; m.maxHp = BUILDINGS.fortress.hp; m.hp = m.maxHp; }
        ensureBuilding('blacksmith', { x: MEADOW_SPOT.x - 3, y: MEADOW_SPOT.y + 2 });
        if (p0.upgrades.weapons === 0) p0.upgrades.weapons = 1;
        break;
      }
      case 6:
        ensureBuilding('archerTower', DEFENSE_SPOT);
        ensureBuilding('wall', { x: Math.floor(DEFENSE_SPOT.x) + 2, y: Math.floor(DEFENSE_SPOT.y) });
        break;
      case 7:
        for (const id of this.raidIds) { const u = w.byId.get(id); if (u && !u.dead) { u.hp = 0; u.dead = true; } }
        for (const b of w.buildings) if (b.owner === 0 && b.done) b.hp = b.maxHp;
        break;
      case 9:
        if (this.countOwn('scout') < 1) addUnit(w, 0, 'scout', BRIDGE_WEST);
        if (p0.belief) { drawDisc(p0.belief.chart, w.ground[0]!, BRIDGE_EAST.x, BRIDGE_EAST.y, 10, w.tick); p0.belief.chartVersion++; }
        break;
      case 10:
        if (this.countOwn('messenger') < 1) addUnit(w, 0, 'messenger', PLAYER_BASE);
        if (this.countOwn('minicommander') < 1) addUnit(w, 0, 'minicommander', STAGING_SPOT);
        break;
      case 11:
        ensureBuilding('manaFountain', SANCTUM_SPOT);
        if (this.countOwn('sorcerer') < 1) addUnit(w, 0, 'sorcerer', { x: SANCTUM_SPOT.x + 2, y: SANCTUM_SPOT.y });
        break;
      case 12:
        for (const id of this.dummyIds) { const u = w.byId.get(id); if (u && !u.dead) { u.hp = 0; u.dead = true; } }
        break;
      case 13: {
        const sc = w.byId.get(this.decoyScoutId);
        if (sc && !sc.dead) { sc.hp = 0; sc.dead = true; }
        this.scoutForged = true;
        this.scoutReleasedAfterForge = true;
        break;
      }
      case 14: {
        const ms = w.byId.get(this.enemyMessengerId);
        if (ms && !ms.dead) { ms.hp = 0; ms.dead = true; }
        this.messengerForged = true;
        break;
      }
      case 15: {
        const m = ensureBuilding('main', MAIN_SPOT);
        m.kind = 'castle'; m.maxHp = BUILDINGS.castle.hp; m.hp = m.maxHp;
        ensureBuilding('workshop', { x: SANCTUM_SPOT.x, y: SANCTUM_SPOT.y - 4 });
        if (this.countOwn('catapult') < 1) addUnit(w, 0, 'catapult', STAGING_SPOT);
        if (this.countOwn('decoy') < 1) addUnit(w, 0, 'decoy', STAGING_SPOT);
        break;
      }
      case STEP_FACTION_UNIT: {
        const { unit } = factionSpecials(this.faction);
        const bar = ensureBuilding('barracks', { x: MEADOW_SPOT.x + 3, y: MEADOW_SPOT.y });
        ensureBuilding('blacksmith', { x: MEADOW_SPOT.x - 3, y: MEADOW_SPOT.y + 2 });
        if (this.countOwn(unit) < 1) addUnit(w, 0, unit, ringSpot(w, p0.king, bar) ?? MEADOW_SPOT);
        this.spyCrossed = true;
        break;
      }
      case STEP_FACTION_MACHINE: {
        const { machine } = factionSpecials(this.faction);
        ensureBuilding('lumberMill', FOREST_SPOT);
        if (machine === 'flyingWagon') ensureBuilding('airComplex', AIR_SPOT);
        if (this.countOwn(machine) < 1) addUnit(w, 0, machine, STAGING_SPOT);
        this.didBurrow = true;
        break;
      }
      case STEP_CLIMATE:
        this.completedCrossing = true;
        this.crossedIce = true;
        break;
    }
    if (p0.belief) {
      observeOwn(w, p0.belief);
      seeWorld(w, p0.belief);
      syncHoldings(w, p0.belief);
    }
    this.advanceTo(this.step + 1);
  }

  private findFreeBuildSpot(kind: BuildingKind, near: Vec): Vec {
    const w = this.w, N = w.mapSize, size = BUILDINGS[kind].size;
    const gx = Math.floor(near.x), gy = Math.floor(near.y);
    for (let r = 0; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = gx + dx, y = gy + dy;
          if (!inMap(x, y, N) || !inMap(x + size - 1, y + size - 1, N)) continue;
          let ok = true;
          for (let oy = 0; oy < size && ok; oy++) {
            for (let ox = 0; ox < size && ok; ox++) {
              const t = idx(x + ox, y + oy, N);
              if (w.ground[0]![t] !== T.GRASS || w.occupied[t] !== 0) ok = false;
            }
          }
          if (ok) return { x, y };
        }
      }
    }
    return { x: gx, y: gy };
  }

  // ---- Kyselyavut ----

  private hasDone(kind: BuildingKind): boolean {
    return this.countDone(kind) >= 1;
  }
  private countDone(kind: BuildingKind): number {
    return this.w.buildings.filter((b) => b.owner === 0 && b.done && b.hp > 0 && b.kind === kind).length;
  }
  private hasMainTier(minTier: 1 | 2 | 3): boolean {
    return this.w.buildings.some((b) => {
      if (b.owner !== 0 || !b.done || b.hp <= 0) return false;
      const tier = b.kind === 'castle' ? 3 : b.kind === 'fortress' ? 2 : b.kind === 'main' ? 1 : 0;
      return tier >= minTier;
    });
  }
  private ownBuilding(kind: BuildingKind): Building | undefined {
    return this.w.buildings.find((b) => b.owner === 0 && b.hp > 0 && (isMain(kind) ? isMain(b.kind) : b.kind === kind));
  }
  private countOwn(kind: UnitKind): number {
    return this.w.units.filter((u) => u.owner === 0 && !u.dead && !u.thrall && u.kind === kind).length;
  }
  private countSoldiers(): number {
    return this.w.units.filter((u) => u.owner === 0 && !u.dead && !u.thrall && COMBAT_SOLDIERS.has(u.kind)).length;
  }
  private raidersRemaining(): number {
    return this.raidIds.filter((id) => { const u = this.w.byId.get(id); return u && !u.dead; }).length;
  }
  private countEasternKnownTiles(): number {
    const b = this.w.players[0]!.belief;
    if (!b) return 0;
    const N = this.w.mapSize;
    let n = 0;
    for (let y = 30; y <= 54; y++) {
      for (let x = 40; x <= 55; x++) {
        if (b.chart.terrain[idx(x, y, N)] !== T.UNKNOWN) n++;
      }
    }
    return n;
  }
  private countCatapultTrees(): number {
    const N = this.w.mapSize;
    let n = 0;
    for (let y = 29; y <= 34; y++) {
      for (let x = 27; x <= 31; x++) {
        if (this.w.ground[0]![idx(x, y, N)] === T.FOREST) n++;
      }
    }
    return n;
  }
  private playerDefenseTarget(): Vec {
    const front = this.frontPlayerBuilding();
    return front ? centreOf(front) : DEFENSE_SPOT;
  }
  private frontPlayerBuilding(): Building | undefined {
    const ours = this.w.buildings.filter((b) => b.owner === 0 && b.done && b.hp > 0);
    return ours.sort((a, b) => b.x - a.x)[0];
  }
  private damagedBuilding(): Building | undefined {
    return this.w.buildings.find((b) => b.owner === 0 && b.done && b.hp > 0 && b.hp < b.maxHp - 1);
  }
  private firstUnitOf(kind: UnitKind): Unit | undefined {
    return this.w.units.find((u) => u.owner === 0 && !u.dead && !u.thrall && u.kind === kind);
  }
  /** Siirtää jäälle jääneet maajoukot lähimmälle turvalliselle rantaruudulle ennen kesän sulatusta. */
  private rescueUnitsFromIce(): void {
    const w = this.w;
    const N = w.mapSize;
    const ground = w.ground[0]!;
    for (const u of w.units) {
      if (u.dead || flies(u.kind) || u.burrowed) continue;
      const tx = Math.floor(u.x), ty = Math.floor(u.y);
      if (!inMap(tx, ty, N) || ground[idx(tx, ty, N)] !== T.ICE) continue;
      let best: Vec | null = null, bestD = Infinity;
      for (let r = 1; r <= 8 && !best; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = tx + dx, ny = ty + dy;
            if (!inMap(nx, ny, N)) continue;
            const tile = ground[idx(nx, ny, N)];
            if (tile !== T.GRASS && tile !== T.BRIDGE) continue;
            const d = (nx + 0.5 - u.x) ** 2 + (ny + 0.5 - u.y) ** 2;
            if (d < bestD) { bestD = d; best = { x: nx + 0.5, y: ny + 0.5 }; }
          }
        }
      }
      if (best) {
        u.x = u.px = best.x;
        u.y = u.py = best.y;
        if (!u.active) u.post = vec(u);
      }
    }
  }

  private isStepDone(step: number): boolean {
    const p0 = this.w.players[0]!;
    switch (step) {
      case 0: return this.kingMoved;
      case 1: return this.hasMainTier(1);
      case 2: return this.countOwn('worker') >= 2 && this.gatheredWood;
      case 3: return this.countDone('farm') >= 2 && this.hasDone('barracks');
      case 4: return this.countSoldiers() >= 3;
      case 5: return this.hasMainTier(2) && this.hasDone('blacksmith') && (p0.upgrades.weapons >= 1 || p0.upgrades.armor >= 1);
      case 6: return (this.hasDone('archerTower') || this.hasDone('cannonTower')) && (this.hasDone('wall') || this.hasDone('gate'));
      case 7: return this.raidSpawned && this.raidersRemaining() === 0 && this.repairChipped && !this.damagedBuilding();
      case 8: return this.didFormation && this.didStanceOrStrength && this.didQueue;
      case 9: return this.scoutTrained && this.countEasternKnownTiles() >= 25;
      case 10: return this.countOwn('messenger') >= 1 && this.countOwn('minicommander') >= 1 && this.messengerDispatched;
      case 11: return this.hasDone('manaFountain') && this.countOwn('sorcerer') >= 1;
      case 12: return this.castStealth && this.castHeal && this.castFireball;
      case 13: return this.scoutForged && this.scoutReleasedAfterForge;
      case 14: return this.messengerForged;
      case 15: return this.hasMainTier(3) && this.hasDone('workshop') && this.decoyChangedLooks && this.catapultClearedTree;
      case STEP_FACTION_UNIT: {
        const { unit } = factionSpecials(this.faction);
        return this.countOwn(unit) >= 1 && (unit !== 'spy' || this.spyCrossed);
      }
      case STEP_FACTION_MACHINE: {
        const { machine } = factionSpecials(this.faction);
        return this.hasDone('lumberMill') && (machine !== 'flyingWagon' || this.hasDone('airComplex')) && this.countOwn(machine) >= 1 && (machine !== 'mole' || this.didBurrow);
      }
      case STEP_CLIMATE: return this.crossedIce || this.manualContinue;
      default: return false;
    }
  }

  /** Palauttaa käyttöliittymän ja piirron tarvitseman täydellisen tutoriaalitilan. */
  state(): TutorialState {
    const w = this.w;
    const p0 = w.players[0]!;
    const step = this.step;
    const perms = this.perms();
    const make = (
      chapter: number,
      stepId: string,
      titleEn: string,
      titleFi: string,
      bodyEn: string,
      bodyFi: string,
      checklist: TutorialChecklistItem[],
      spotlight: TutorialSpotlight | null,
      opts: { tipEn?: string; tipFi?: string; canContinue?: boolean; slowMoHint?: boolean } = {},
    ): TutorialState => {
      const ch = CHAPTERS[chapter]!;
      return {
        stepIndex: step,
        stepCount: TUTORIAL_STEP_COUNT,
        stepId,
        chapterIndex: ch.index,
        chapterCount: CHAPTERS.length,
        chapterTitleEn: ch.titleEn,
        chapterTitleFi: ch.titleFi,
        titleEn,
        titleFi,
        bodyEn,
        bodyFi,
        tipEn: opts.tipEn,
        tipFi: opts.tipFi,
        checklist,
        permissions: perms,
        spotlight,
        canContinue: opts.canContinue ?? false,
        slowMoHint: opts.slowMoHint ?? true,
      };
    };

    switch (step) {
      case 0:
        return make(
          0, 'move_king',
          'Move your king & explore the camera',
          'Liikuta kuningasta ja tutki kameraa',
          'You begin with your King. Right-click the illuminated spot near the gold mine (or press Move [M] and click) to move your King there. You can zoom with the scroll wheel and pan with arrow keys or the middle mouse button.',
          'Aloitat pelin kuninkaallasi. Klikkaa hiiren oikealla valaistua kohtaa kultakaivoksen vieressä (tai paina Liiku [M] ja klikkaa) siirtääksesi kuninkaan. Voit zoomata rullalla ja siirtää karttaa nuolilla tai rulla pohjassa.',
          [{ id: 'move', done: this.kingMoved, labelEn: 'Move the King toward the gold mine', labelFi: 'Siirrä kuningas kohti kultakaivosta' }],
          { at: MAIN_SPOT, radius: 4.5, key: 'step0-move' },
          { tipEn: 'If your King dies, you lose the match!', tipFi: 'Jos kuninkaasi kuolee, häviät ottelun!' },
        );

      case 1:
        return make(
          0, 'build_main',
          'Build your Town Hall',
          'Rakenna päärakennus',
          'Select your King, click Town Hall in the Build panel at the bottom left, and place it near the gold mine. The King must stay at the site until it finishes (if interrupted, click Help build).',
          'Valitse kuningas, paina Päärakennus vasemman alakulman Rakenna-paneelista ja sijoita se kultakaivoksen viereen. Kuninkaan pitää pysyä paikalla, kunnes rakennus valmistuu.',
          [{ id: 'main', done: this.hasMainTier(1), labelEn: 'Finish building a Town Hall', labelFi: 'Rakenna päärakennus valmiiksi' }],
          { at: MAIN_SPOT, radius: 5.0, key: 'step1-main' },
          { tipEn: 'Building close to a gold mine shortens workers’ gold trips.', tipFi: 'Kaivoksen viereen rakennettu päärakennus lyhentää työläisten kultamatkoja.' },
        );

      case 2: {
        const mainB = this.ownBuilding('main');
        const workers = this.countOwn('worker');
        const spot = workers < 2
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 4.5, key: 'step2-train' }
          : { at: FOREST_SPOT, radius: 5.5, key: 'step2-wood' };
        return make(
          0, 'workers_economy',
          'Train workers & gather gold and wood',
          'Kouluta työläisiä ja kerää kultaa sekä puuta',
          'Click your finished Town Hall, then right-click the gold mine to set its rally point there, and train 2 Workers. New workers go to the rally point; without one they just wait next to the Town Hall. Then select a worker and right-click the forest (or press Gather wood). You can also build a Lumber Mill near trees.',
          'Klikkaa valmista päärakennusta, klikkaa sitten kultakaivosta oikealla asettaaksesi kokoontumispisteen sinne ja kouluta 2 työläistä. Uudet työläiset menevät kokoontumispisteeseen; ilman sitä ne jäävät odottamaan päärakennuksen viereen. Valitse sitten työläinen ja klikkaa metsää oikealla (tai paina Hae puuta). Voit rakentaa myös sahan puiden lähelle.',
          [
            { id: 'workers', done: workers >= 2, labelEn: `Train 2 workers (${Math.min(workers, 2)}/2)`, labelFi: `Kouluta 2 työläistä (${Math.min(workers, 2)}/2)` },
            { id: 'wood', done: this.gatheredWood, labelEn: 'Send a worker to gather wood', labelFi: 'Lähetä työläinen hakemaan puuta' },
          ],
          spot,
          { tipEn: 'Press F4 to quickly select an idle worker.', tipFi: 'Näppäin F4 valitsee nopeasti vapaan työläisen.' },
        );
      }

      case 3: {
        const farms = this.countDone('farm');
        return make(
          0, 'farm_barracks',
          'Build 2 Farms and Barracks',
          'Rakenna 2 maatilaa ja parakit',
          'Every unit needs Food (shown in the top bar). Select a worker and build 2 Farms (+8 food each, so you have enough food for your whole army) and Barracks to train soldiers. Assigning multiple workers speeds up construction!',
          'Jokainen joukko vaatii ruokaa (näkyy yläpalkissa). Valitse työläinen ja rakenna 2 maatilaa (+8 ruokaa kukin, jotta ruoka riittää koko armeijalle) sekä parakit sotilaiden kouluttamiseen. Useampi työläinen rakentaa nopeammin!',
          [
            { id: 'farm', done: farms >= 2, labelEn: `Build 2 Farms (${Math.min(farms, 2)}/2)`, labelFi: `Rakenna 2 maatilaa (${Math.min(farms, 2)}/2)` },
            { id: 'barracks', done: this.hasDone('barracks'), labelEn: 'Build Barracks', labelFi: 'Rakenna parakit' },
          ],
          { at: MEADOW_SPOT, radius: 6.0, key: 'step3-farm-barracks' },
        );
      }

      case 4: {
        const bar = this.ownBuilding('barracks');
        const n = this.countSoldiers();
        return make(
          1, 'train_soldiers',
          'Train your first soldiers',
          'Kouluta ensimmäiset sotilaasi',
          'Click your Barracks and train any 3 soldiers of your choice — Swordsmen, Spearmen, or Archers! Left-click a unit button to add 1 (Shift: +5) and right-click to remove 1 (Shift: −5). Queue / Quota [Q] switches between a plain queue and a standing army target.',
          'Klikkaa parakkeja ja kouluta haluamasi 3 sotilasta — miekkamiehiä, keihäsmiehiä tai jousimiehiä! Vasen klikkaus yksikkönappiin lisää yhden (Shift: +5) ja oikea poistaa yhden (Shift: −5). Jono / Kiintiö [Q] vaihtaa tavallisen jonon ja pysyvän armeijatavoitteen välillä.',
          [{ id: 'soldiers', done: n >= 3, labelEn: `Train any 3 soldiers (${Math.min(n, 3)}/3)`, labelFi: `Kouluta mitkä tahansa 3 sotilasta (${Math.min(n, 3)}/3)` }],
          { at: bar ? centreOf(bar) : MEADOW_SPOT, radius: 5.0, key: 'step4-train' },
          { tipEn: 'Spearmen counter cavalry, Archers strike from afar, Swordsmen hold the front line.', tipFi: 'Keihäsmiehet ovat vahvoja ratsuväkeä vastaan, jousimiehet ampuvat kaukaa ja miekkamiehet pitävät etulinjan.' },
        );
      }

      case 5: {
        const mainB = this.ownBuilding('main');
        const smith = this.ownBuilding('blacksmith');
        const fortDone = this.hasMainTier(2);
        const smithDone = this.hasDone('blacksmith');
        const upgDone = p0.upgrades.weapons >= 1 || p0.upgrades.armor >= 1;
        const spot = !fortDone
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 5.0, key: 'step5-fortress' }
          : !smithDone
            ? { at: MEADOW_SPOT, radius: 5.5, key: 'step5-smith-build' }
            : { at: smith ? centreOf(smith) : MEADOW_SPOT, radius: 4.5, key: 'step5-smith-upg' };
        return make(
          1, 'upgrade_fortress_blacksmith',
          'Upgrade to Fortress & research at Blacksmith',
          'Päivitä Linnoitukseksi ja kehitä sepän pajassa',
          'Click your Town Hall and upgrade it to a Fortress (unlocks advanced buildings!). Then select a worker, open the Tech tab, build a Blacksmith, and research either Weapons or Armor.',
          'Klikkaa päärakennusta ja päivitä se Linnoitukseksi (avaa edistyneemmät rakennukset!). Valitse sitten työläinen, avaa Kehitys-välilehti, rakenna Sepän paja ja tutki joko ase- tai haarniskapäivitys.',
          [
            { id: 'fortress', done: fortDone, labelEn: 'Upgrade Town Hall to Fortress', labelFi: 'Päivitä päärakennus Linnoitukseksi' },
            { id: 'blacksmith', done: smithDone, labelEn: 'Build a Blacksmith (Tech tab)', labelFi: 'Rakenna sepän paja (Kehitys-välilehti)' },
            { id: 'upgrade', done: upgDone, labelEn: 'Research Weapons or Armor', labelFi: 'Tutki ase- tai haarniskapäivitys' },
          ],
          spot,
          { tipEn: 'Blacksmith also unlocks Cavalry at the Barracks!', tipFi: 'Sepän paja avaa myös ratsuväen parakeissa!' },
        );
      }

      case 6: {
        const towerDone = this.hasDone('archerTower') || this.hasDone('cannonTower');
        const wallDone = this.hasDone('wall') || this.hasDone('gate');
        return make(
          1, 'build_defense',
          'Defend your base: Walls, Gates & Towers',
          'Suojaa tukikohta: muurit, portit ja tornit',
          'Select a worker and open the Defense tab. Build an Archer Tower facing the eastern bridge (towers fire automatically!), and drag with the mouse to build a Wall or place a Gate (only your units can pass through gates).',
          'Valitse työläinen ja avaa Puolustus-välilehti. Rakenna Jousitorni itäisen sillan suuntaan (tornit ampuvat automaattisesti!), ja vedä hiirellä Muuri tai aseta Portti (portista pääsevät vain omat joukkosi).',
          [
            { id: 'tower', done: towerDone, labelEn: 'Build an Archer Tower facing east', labelFi: 'Rakenna jousitorni itään päin' },
            { id: 'wall', done: wallDone, labelEn: 'Build a Wall or Gate', labelFi: 'Rakenna muuri tai portti' },
          ],
          { at: DEFENSE_SPOT, radius: 6.5, key: 'step6-defense' },
          { tipEn: 'Scout Towers don’t shoot, but illuminate a huge 14-tile radius!', tipFi: 'Tähystystorni ei ammu, mutta valaisee valtavan 14 ruudun alueen!' },
        );
      }

      case 7: {
        const aliveRaider = this.raidIds.map((id) => w.byId.get(id)).find((u) => u && !u.dead);
        const damaged = this.damagedBuilding();
        const raidersDefeated = this.raidSpawned && this.raidersRemaining() === 0;
        const spot = aliveRaider
          ? { at: vec(aliveRaider), radius: 5.5, key: 'step7-raiders' }
          : damaged
            ? { at: centreOf(damaged), radius: 4.5, key: 'step7-repair' }
            : { at: BRIDGE_MID, radius: 5.5, key: 'step7-bridge' };
        return make(
          1, 'defend_and_repair',
          'Repel the raid & repair damaged buildings',
          'Torju hyökkäys ja korjaa vauriot',
          'Enemy raiders are crossing the bridge! Select your soldiers and right-click the raiders (or use Attack area [A] / Fight [F]). Your Archer Tower helps too! Afterward, select a worker or the King and click Repair [R] (or right-click) on the damaged building.',
          'Vihollisen hyökkääjät ylittävät sillan! Valitse sotilaasi ja klikkaa hyökkääjiä oikealla (tai käytä Hyökkää alueelle [A] / Taistele [F]). Jousitornisi auttaa! Valitse lopuksi työläinen tai kuningas ja korjaa vaurioitunut rakennus (Korjaa [R] tai oikea klikkaus).',
          [
            { id: 'defend', done: raidersDefeated, labelEn: 'Defeat the enemy raiding party', labelFi: 'Torju vihollisen hyökkäysjoukko' },
            { id: 'repair', done: this.repairChipped && !damaged, labelEn: 'Repair the damaged building', labelFi: 'Korjaa vaurioitunut rakennus' },
          ],
          spot,
          { tipEn: 'Repair cost scales with the missing health.', tipFi: 'Korjauksen hinta riippuu rakennuksen vaurion määrästä.' },
        );
      }

      case 8:
        return make(
          2, 'combat_controls',
          'Formations, stances, order strength & queuing',
          'Muodostelmat, käytöstilat, voimakkuus ja käskyjono',
          'Select at least 2 soldiers and try the tactical controls:\n1) Hold right-click and drag a line to arrange a formation.\n2) Change Stance (L cycles, J holds position), Fight mode (D), or Order strength (N/X/U). Patrol (P) loops between points.\n3) Hold Shift while clicking two spots to queue orders (sent when you release Shift).',
          'Valitse vähintään 2 sotilasta ja kokeile taktiikkakäskyjä:\n1) Pidä oikea nappi pohjassa ja vedä viiva muodostelmaksi.\n2) Vaihda käytöstilaa (L kiertää, J pitää paikan), taistelutilaa (D) tai käskyn voimakkuutta (N/X/U). Partio (P) kiertää pisteiden välillä.\n3) Pidä Shift pohjassa ja klikkaa kaksi pistettä käskyjonoksi (lähtee, kun nostat Shiftin).',
          [
            { id: 'formation', done: this.didFormation, labelEn: 'Drag a formation line with right-click', labelFi: 'Vedä muodostelmaviiva oikealla napilla' },
            { id: 'stance', done: this.didStanceOrStrength, labelEn: 'Change Stance, Fight mode, or Order strength', labelFi: 'Vaihda käytöstilaa, taistelutilaa tai voimakkuutta' },
            { id: 'queue', done: this.didQueue, labelEn: 'Queue orders by holding Shift', labelFi: 'Luo käskyjono pitämällä Shift pohjassa' },
          ],
          { at: STAGING_SPOT, radius: 6.0, key: 'step8-tactics' },
          { tipEn: 'Return home (H) walks units back after orders; right-clicking an ally makes units Follow and guard them.', tipFi: 'Palaa kotiin (H) palauttaa joukot käskyn jälkeen; oman joukon oikea klikkaus käskee seuraamaan ja vartioimaan sitä.' },
        );

      case 9: {
        const eastDone = this.countEasternKnownTiles() >= 25;
        const bar = this.ownBuilding('barracks');
        const spot = !this.scoutTrained
          ? { at: bar ? centreOf(bar) : MEADOW_SPOT, radius: 5.0, key: 'step9-train-scout' }
          : { at: BRIDGE_EAST, radius: 6.5, key: 'step9-explore' };
        return make(
          3, 'scout_explore',
          'The Ink Map & Scouting',
          'Mustekartta ja tiedustelija',
          'Outside your light, you only see an ink chart — it never updates on its own! Train a Scout at the Barracks, send them across the eastern bridge to sketch unknown lands, then bring them back near your Fortress (tip: enable Return home [H]) to add the sketch to your map.',
          'Valoalueesi ulkopuolella näet vain mustekartan — se ei päivity itsestään! Kouluta Tiedustelija parakeissa, lähetä se sillan yli itärannalle piirtämään tuntematonta maastoa ja tuo se takaisin tukikohdan luo (vinkki: Palaa kotiin [H]), niin piirros siirtyy kartallesi.',
          [
            { id: 'scout', done: this.scoutTrained, labelEn: 'Train a Scout at the Barracks', labelFi: 'Kouluta tiedustelija parakeissa' },
            { id: 'chart', done: eastDone, labelEn: 'Explore across the bridge and return the sketch', labelFi: 'Tutki sillan itäpuoli ja tuo piirros tukikohtaan' },
          ],
          spot,
          { tipEn: 'Press F5 to select an idle scout.', tipFi: 'Näppäin F5 valitsee vapaan tiedustelijan.' },
        );
      }

      case 10: {
        const mainB = this.ownBuilding('main');
        const hasMsg = this.countOwn('messenger') >= 1;
        const hasMini = this.countOwn('minicommander') >= 1;
        const farUnit = w.units.find((u) => u.owner === 0 && !u.dead && !u.thrall && dist(u, p0.king) > 13);
        const spot = !(hasMsg && hasMini)
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 5.0, key: 'step10-train' }
          : { at: farUnit ? vec(farUnit) : BRIDGE_EAST, radius: 6.0, key: 'step10-courier' };
        return make(
          3, 'messengers_minicommander',
          'Command radius, Messengers & Commander',
          'Käskyalue, viestinviejät ja komentaja',
          'Inside the dashed circle around your King or buildings, units obey immediately. Distant orders are carried by a Messenger! Train both a Messenger and a Commander (who carries their own command radius) at your Fortress, then give an order or Check status [C] to a distant unit.',
          'Katkoviivakehän sisällä kuninkaan tai rakennusten lähellä joukot tottelevat heti. Kauas käskyn vie Viestinviejä! Kouluta Linnoituksessa sekä Viestinviejä että Komentaja (jolla on oma liikkuva käskyalue), ja anna sitten käsky tai Kysy tilanne [C] kaukaiselle joukolle (esim. tiedustelijalle sillan toisella puolella).',
          [
            { id: 'msg', done: hasMsg, labelEn: 'Train a Messenger at the Fortress', labelFi: 'Kouluta viestinviejä Linnoituksessa' },
            { id: 'mini', done: hasMini, labelEn: 'Train a Commander at the Fortress', labelFi: 'Kouluta komentaja Linnoituksessa' },
            { id: 'dispatch', done: this.messengerDispatched, labelEn: 'Send an order or Check status [C] to a distant unit', labelFi: 'Lähetä käsky tai Kysy tilanne [C] kaukaiselle joukolle' },
          ],
          spot,
        );
      }

      case 11: {
        const sanctum = this.ownBuilding('manaFountain');
        const hasSanctum = this.hasDone('manaFountain');
        const hasSorc = this.countOwn('sorcerer') >= 1;
        return make(
          4, 'build_sorcerer',
          'Magical Sanctum & Sorcerer',
          'Taian pyhäkkö ja velho',
          'Select a worker, open the Tech tab, and build a Magical Sanctum. Then click the Sanctum to train a Sorcerer. Sorcerers regenerate mana quickly within 6 tiles of a Sanctum.',
          'Valitse työläinen, avaa Kehitys-välilehti ja rakenna Taian pyhäkkö. Klikkaa sitten pyhäkköä ja kouluta Velho. Velhon mana palautuu nopeasti 6 ruudun säteellä pyhäköstä.',
          [
            { id: 'sanctum', done: hasSanctum, labelEn: 'Build a Magical Sanctum (Tech tab)', labelFi: 'Rakenna taian pyhäkkö (Kehitys-välilehti)' },
            { id: 'sorcerer', done: hasSorc, labelEn: 'Train a Sorcerer', labelFi: 'Kouluta velho' },
          ],
          { at: sanctum ? centreOf(sanctum) : SANCTUM_SPOT, radius: 5.0, key: hasSanctum ? 'step11-sorc' : 'step11-sanctum' },
        );
      }

      case 12: {
        const dummy = this.dummyIds.map((id) => w.byId.get(id)).find((u) => u && !u.dead);
        const sorc = this.firstUnitOf('sorcerer');
        const hurt = w.byId.get(this.healTargetId);
        const spot = !this.castStealth
          ? { at: sorc ? vec(sorc) : SANCTUM_SPOT, radius: 5.0, key: 'step12-stealth' }
          : !this.castHeal
            ? { at: hurt && !hurt.dead ? vec(hurt) : sorc ? vec(sorc) : SANCTUM_SPOT, radius: 5.0, key: 'step12-heal' }
            : { at: dummy ? vec(dummy) : BRIDGE_EAST, radius: 5.5, key: 'step12-fireball' };
        return make(
          4, 'practice_spells',
          'Magic: Invisibility, Heal & Fireball',
          'Taikuus: näkymättömyys, parannus ja tulipallo',
          'Select your Sorcerer. First cast Invisibility [V] on a friendly unit (hides it from everyone until it attacks). Then cast Heal [Y] on the wounded soldier (+90 HP, works on living units only, also allies). Finally march near the bridge and cast Fireball [E] at the enemy guards on the eastern bank!',
          'Valitse velhosi. Loitsi ensin Näkymättömyys [V] omaan joukkoon (piilottaa sen kaikilta, kunnes se hyökkää). Loitsi sitten Parannus [Y] haavoittuneeseen sotilaaseen (+90 HP, vain eläville joukoille, myös liittolaisille). Siirry lopuksi lähemmäs siltaa ja heitä Tulipallo [E] itärannan vihollisvartijoihin!',
          [
            { id: 'stealth', done: this.castStealth, labelEn: 'Cast Invisibility [V] on a friendly unit', labelFi: 'Loitsi Näkymättömyys [V] omaan joukkoon' },
            { id: 'heal', done: this.castHeal, labelEn: 'Cast Heal [Y] on the wounded soldier', labelFi: 'Loitsi Parannus [Y] haavoittuneeseen sotilaaseen' },
            { id: 'fireball', done: this.castFireball, labelEn: 'Cast Fireball [E] at the enemy guards', labelFi: 'Heitä Tulipallo [E] vihollisvartijoihin' },
          ],
          spot,
          { tipEn: 'Machines (Catapults, Flying wagons, M.O.L.E) and Decoys cannot be healed — repair machines with workers.', tipFi: 'Koneita (katapultti, lentävä vaunu, M.O.L.E) ja valejoukkoja ei voi parantaa — korjaa koneet työläisillä.' },
        );
      }

      case 13: {
        const sc = w.byId.get(this.decoyScoutId);
        const controlled = !!sc && !sc.dead && !!sc.thrall && sc.master === 0;
        return make(
          4, 'deceive_scout',
          'Deception I: Forge an enemy Scout’s map!',
          'Huijaaminen I: väärennä vihollisen tiedustelijan kartta!',
          'An enemy Scout is snooping at the bridge! Bring your Sorcerer within range and cast Mind Control [I] on the enemy Scout (costs only 25 mana on scouts!). Select the controlled scout, click Forge map, alter their sketch (paint terrain or add/remove marks), Save, and click Release so they carry the lie home!',
          'Vihollisen tiedustelija hiippailee sillalla! Vie velhosi lähelle ja loitsi Mielenhallinta [I] vihollisen tiedustelijaan (maksaa vain 25 manaa!). Valitse hallittu tiedustelija, paina Väärennä kartta, muokkaa sen piirrosta (maalaa maastoa tai muuta merkintöjä), tallenna ja paina Vapauta — niin se vie valheen viholliselle!',
          [
            { id: 'capture', done: controlled || this.scoutForged, labelEn: 'Mind Control [I] the enemy Scout', labelFi: 'Ota vihollisen tiedustelija mielenhallintaan [I]' },
            { id: 'forge', done: this.scoutForged, labelEn: 'Open Forge map and save a forgery', labelFi: 'Avaa Väärennä kartta ja tallenna väärennös' },
            { id: 'release', done: this.scoutReleasedAfterForge, labelEn: 'Release the Scout to deliver the fake map', labelFi: 'Vapauta tiedustelija viemään valekartta kotiin' },
          ],
          { at: sc && !sc.dead ? vec(sc) : BRIDGE_WEST, radius: 5.0, key: 'step13-enemy-scout' },
          { tipEn: 'Controlled units appear in the top-right "Under your control" list. The enemy has no idea!', tipFi: 'Hallitut yksiköt näkyvät oikeassa yläkulmassa. Vihollinen ei aavista mitään!' },
        );
      }

      case 14: {
        const ms = w.byId.get(this.enemyMessengerId);
        const controlled = !!ms && !ms.dead && !!ms.thrall && ms.master === 0;
        return make(
          4, 'deceive_messenger',
          'Deception II: Forge an enemy Messenger’s order!',
          'Huijaaminen II: väärennä vihollisen viestinviejän käsky!',
          'An enemy Messenger is crossing the bridge with an attack order! Cast Mind Control [I] on the enemy Messenger (25 mana), select them, click Forge order, redirect their arrow elsewhere or change it to Stop, and save! Release them to send enemy troops astray.',
          'Vihollisen viestinviejä ylittää sillan hyökkäyskäskyn kanssa! Loitsi Mielenhallinta [I] viestinviejään (25 manaa), valitse se, paina Väärennä käsky, käännä nuoli harhaan tai vaihda käsky Seis-tilaan ja tallenna! Vapauta se viemään väärä käsky vihollisille.',
          [
            { id: 'capture', done: controlled || this.messengerForged, labelEn: 'Mind Control [I] the enemy Messenger', labelFi: 'Ota vihollisen viestinviejä mielenhallintaan [I]' },
            { id: 'forge', done: this.messengerForged, labelEn: 'Open Forge order and save a forged order', labelFi: 'Avaa Väärennä käsky ja tallenna väärennös' },
          ],
          { at: ms && !ms.dead ? vec(ms) : BRIDGE_MID, radius: 5.0, key: 'step14-enemy-messenger' },
        );
      }

      case 15: {
        const mainB = this.ownBuilding('main');
        const ws = this.ownBuilding('workshop');
        const castleDone = this.hasMainTier(3);
        const wsDone = this.hasDone('workshop');
        const spot = !castleDone
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 5.0, key: 'step15-castle' }
          : !wsDone
            ? { at: SANCTUM_SPOT, radius: 5.5, key: 'step15-workshop' }
            : !this.decoyChangedLooks
              ? { at: ws ? centreOf(ws) : SANCTUM_SPOT, radius: 5.0, key: 'step15-decoy' }
              : { at: CATAPULT_TREES, radius: 5.0, key: 'step15-trees' };
        return make(
          4, 'castle_workshop_catapult_decoy',
          'Castle, Workshop, Decoys & Catapults',
          'Linna, työpaja, valejoukot ja katapultit',
          'Upgrade your Fortress to a Castle (it shoots arrows and unlocks Cannon Towers & Workshop!). Build a Workshop (Tech tab), train a Decoy and a Catapult:\n• Select the Decoy and change its disguise so enemies see a fake threat.\n• Select the Catapult, press Attack ground [A], and bombard the spotlighted trees (3 hits clear a tree!).',
          'Päivitä Linnoitus Linnaksi (se ampuu nuolia ja avaa tykkitornit sekä työpajan!). Rakenna Työpaja (Kehitys-välilehti) ja kouluta Valejoukko sekä Katapultti:\n• Valitse valejoukko ja vaihda sen ulkoasua paneelista.\n• Valitse katapultti, paina Ammu kohtaan [A] ja pommita valaistuja puita (3 osumaa kaataa puun!).',
          [
            { id: 'castle', done: castleDone, labelEn: 'Upgrade Fortress to Castle', labelFi: 'Päivitä Linnoitus Linnaksi' },
            { id: 'workshop', done: wsDone, labelEn: 'Build a Workshop (Tech tab)', labelFi: 'Rakenna työpaja (Kehitys-välilehti)' },
            { id: 'decoy', done: this.decoyChangedLooks, labelEn: 'Train a Decoy and change its disguise', labelFi: 'Kouluta valejoukko ja vaihda sen ulkoasu' },
            { id: 'catapult', done: this.catapultClearedTree, labelEn: 'Clear a tree with Catapult Attack ground [A]', labelFi: 'Raivaa puu katapultin Ammu kohtaan [A] -käskyllä' },
          ],
          spot,
          { tipEn: 'You can also click your Archer Tower to upgrade it into a Cannon Tower!', tipFi: 'Voit myös klikata jousitornia ja päivittää sen tykkitorniksi!' },
        );
      }

      case STEP_FACTION_UNIT: return this.factionUnitState(make);
      case STEP_FACTION_MACHINE: return this.factionMachineState(make);

      case STEP_CLIMATE:
        return make(
          6, 'climate_lesson',
          'Night, Seasons & Frozen Rivers',
          'Yö, vuodenajat ja jäätyvät joet',
          'Winter night has fallen! Watch the top bar: Night shrinks sight (−25%) and command radius (−10%). Autumn fog also lowers sight. In Winter, rivers freeze into crossable ice (except whirlpools!) and units leave footprints in the snow — even invisible ones! In Spring, a thaw warning flashes before ice melts (units left on ice drown!) and mud slows marching. March a unit across the frozen northern crossing to dry land to test it!',
          'Talviyö on laskeutunut! Katso yläpalkkia: yö pienentää näköetäisyyttä (−25 %) ja käskyaluetta (−10 %). Syksyn sumu heikentää myös näkyvyyttä. Talvella joet jäätyvät ylitettäviksi (paitsi pyörteet!) ja joukot jättävät lumeen jälkiä — myös näkymättömät! Keväällä sulamisvaroitus varoittaa ennen kuin jää sulaa (jäälle jääneet hukkuvat!), ja muta hidastaa kulkua. Kokeile marssia joukolla pohjoisen jääylityksen yli kuivalle maalle!',
          [
            { id: 'ice', done: this.touchedIce, labelEn: 'Step onto the frozen northern river crossing', labelFi: 'Marssi pohjoiselle jääylitykselle' },
            { id: 'shore', done: this.crossedIce, labelEn: 'Cross to the other bank so no units remain on ice', labelFi: 'Ylitä joki vastarannalle, jotta kukaan ei jää jäälle' },
          ],
          this.touchedIce
            ? { at: ICE_CROSSING_EAST, radius: 5.5, key: 'step18-winter-shore' }
            : { at: ICE_CROSSING, radius: 6.5, key: 'step18-winter-ice' },
          { canContinue: true, tipEn: 'The ice holds any number of units, but it melts in Spring — get off it in time!', tipFi: 'Jää kestää kuinka monta joukkoa tahansa, mutta se sulaa keväällä — poistu siitä ajoissa!' },
        );

      default: {
        const sp = this.faction === 'brute'
          ? { en: 'Giant, Flying wagon', fi: 'jätti, lentävä vaunu' }
          : { en: 'Spy, M.O.L.E', fi: 'vakooja, M.O.L.E' };
        return make(
          6, 'final_battle',
          'Final Battle: Slay the Enemy King!',
          'Lopputaistelu: surmaa vihollisen kuningas!',
          `You have mastered every mechanic! Gather your army, Catapult, Commander, Sorcerer and your faction specials (${sp.en}), cross the river, storm the enemy fortress in the northeast, and defeat the Enemy King to win! Afterward, click "Show true map" to inspect your match forgeries.`,
          `Osaat nyt kaikki pelimekaniikat! Kokoa armeijasi, katapultti, komentaja, velho ja puolesi erikoisjoukot (${sp.fi}), ylitä joki, valtaa koillinen vihollislinnoitus ja surmaa vihollisen kuningas voittaaksesi! Lopuksi voit katsoa "Näytä oikea kartta" -napista kaikki väärennöksesi.`,
          [{ id: 'king', done: w.players[1]!.king.dead, labelEn: 'Defeat the Enemy King in the northeast fortress', labelFi: 'Surmaa vihollisen kuningas koillisessa linnoituksessa' }],
          { at: ENEMY_BASE, radius: 8.0, key: 'step19-finale' },
        );
      }
    }
  }

  /** Vaihe 16: puolen erikoisjalkaväki (Brute: jätti, Noble: vakooja). */
  private factionUnitState(make: StateMaker): TutorialState {
    const bar = this.ownBuilding('barracks');
    const barSpot = { at: bar ? centreOf(bar) : MEADOW_SPOT, radius: 5.0, key: 'step16-train' };
    if (this.faction === 'brute') {
      const has = this.countOwn('giant') >= 1;
      return make(
        5, 'faction_giant',
        'Brute special: the Giant',
        'Brutejen erikoisjoukko: jätti',
        'Your faction has its own special units! Click your Barracks and train a Giant [G]. Giants are slow but very tough, smash several enemies at once and are especially strong against buildings — but their swings hit your own units too, so keep them away from your soldiers.',
        'Puolellasi on omat erikoisjoukkonsa! Klikkaa parakkeja ja kouluta Jätti [G]. Jätti on hidas mutta erittäin kestävä, osuu moneen vihollisen kerralla ja on erittäin vahva rakennuksia vastaan — mutta sen iskut osuvat myös omiin, joten pidä se erillään omista sotilaista.',
        [{ id: 'giant', done: has, labelEn: 'Train a Giant at the Barracks', labelFi: 'Kouluta jätti parakeissa' }],
        barSpot,
        { tipEn: 'A Giant needs a Blacksmith and 6 food.', tipFi: 'Jätti vaatii sepän pajan ja 6 ruokaa.' },
      );
    }
    const has = this.countOwn('spy') >= 1;
    return make(
      5, 'faction_spy',
      'Noble special: the Spy',
      'Noblejen erikoisjoukko: vakooja',
      'Your faction has its own special units! Click your Barracks and train a Spy [Y]. A Spy sketches the map like a Scout, but enemies do not recognise it — only an enemy King or tower nearby exposes it, and at night it is never exposed. Send the Spy across the eastern bridge.',
      'Puolellasi on omat erikoisjoukkonsa! Klikkaa parakkeja ja kouluta Vakooja [Y]. Vakooja piirtää karttaa kuten tiedustelija, mutta vihollinen ei tunnista sitä — vain lähellä oleva vihollisen kuningas tai torni paljastaa sen, eikä yöllä koskaan. Lähetä vakooja itäisen sillan yli.',
      [
        { id: 'spy', done: has, labelEn: 'Train a Spy at the Barracks', labelFi: 'Kouluta vakooja parakeissa' },
        { id: 'cross', done: this.spyCrossed, labelEn: 'Send the Spy across the eastern bridge', labelFi: 'Lähetä vakooja itäisen sillan yli' },
      ],
      !has ? barSpot : { at: BRIDGE_EAST, radius: 5.5, key: 'step16-spy-cross' },
      { tipEn: 'Spies do not fight. Bring them home to add their sketch to your map.', tipFi: 'Vakooja ei taistele. Tuo se kotiin, niin sen piirros siirtyy kartallesi.' },
    );
  }

  /** Vaihe 17: saha ja puolen erikoiskone (Brute: lentävä vaunu, Noble: M.O.L.E + kaivautuminen). */
  private factionMachineState(make: StateMaker): TutorialState {
    const millDone = this.hasDone('lumberMill');
    const ws = this.ownBuilding('workshop');
    const wsSpot = { at: ws ? centreOf(ws) : SANCTUM_SPOT, radius: 5.0, key: 'step17-workshop' };
    const millSpot = { at: FOREST_SPOT, radius: 5.5, key: 'step17-mill' };
    const millItem: TutorialChecklistItem = { id: 'mill', done: millDone, labelEn: 'Build a Lumber mill (Basic tab)', labelFi: 'Rakenna saha (Perus-välilehti)' };
    if (this.faction === 'brute') {
      const has = this.countOwn('flyingWagon') >= 1;
      const air = this.ownBuilding('airComplex'), airDone = this.hasDone('airComplex');
      const airSpot = { at: air ? centreOf(air) : AIR_SPOT, radius: 5.0, key: 'step17-air' };
      return make(
        5, 'faction_flying_wagon',
        'Air complex & Flying wagon',
        'Ilmakeskus ja lentävä vaunu',
        'The Flying wagon is built at the Air complex, which needs a Lumber mill and a Blacksmith. Select a worker and build a Lumber mill next to a forest (if you do not have one yet), then build an Air complex (Tech tab). Click it and train a Flying wagon [F]. It flies over walls and rivers and bombs from the air — only archers, sorcerers, fighters, archer and rocket towers and the castle can hit it. Its bombs hit your own units too, and Attack ground [A] bombs a chosen spot.',
        'Lentävä vaunu tehdään ilmakeskuksessa, joka vaatii sahan ja sepän pajan. Valitse työläinen ja rakenna saha metsän viereen (jos sinulla ei vielä ole), rakenna sitten ilmakeskus (Kehitys-välilehti). Klikkaa sitä ja kouluta Lentävä vaunu [F]. Se lentää muurien ja jokien yli ja pommittaa ilmasta — siihen osuvat vain jousimiehet, velhot, hävittäjät, jousi- ja ilotulitustornit sekä linna. Pommit osuvat myös omiin, ja Ammu kohtaan [A] pommittaa valittua kohtaa.',
        [
          millItem,
          { id: 'air', done: airDone, labelEn: 'Build an Air complex (Tech tab)', labelFi: 'Rakenna ilmakeskus (Kehitys-välilehti)' },
          { id: 'wagon', done: has, labelEn: 'Train a Flying wagon at the Air complex', labelFi: 'Kouluta lentävä vaunu ilmakeskuksessa' },
        ],
        !millDone ? millSpot : airSpot,
        { tipEn: 'If food runs short, build another Farm.', tipFi: 'Jos ruoka loppuu, rakenna lisää maatiloja.' },
      );
    }
    const has = this.countOwn('mole') >= 1;
    const mole = this.firstUnitOf('mole');
    return make(
      5, 'faction_mole',
      'Lumber mill & M.O.L.E',
      'Saha ja M.O.L.E',
      'The M.O.L.E needs a Lumber mill. Select a worker and build a Lumber mill next to a forest (if you do not have one yet), then click your Workshop and train a M.O.L.E [M]. Select it and press Burrow [B]: underground it travels beneath units, buildings and walls, leaving only mounds. Press [B] again to surface — surfacing hits nearby units, allies too!',
      'M.O.L.E vaatii sahan. Valitse työläinen ja rakenna saha metsän viereen (jos sinulla ei vielä ole), klikkaa sitten työpajaa ja kouluta M.O.L.E [M]. Valitse se ja paina Kaivaudu [B]: maan alla se kulkee joukkojen, rakennusten ja muurien ali jättäen vain kohoumia. Paina [B] uudelleen noustaksesi pintaan — pintaan nousu osuu lähellä oleviin, myös omiin!',
      [
        millItem,
        { id: 'mole', done: has, labelEn: 'Train a M.O.L.E at the Workshop', labelFi: 'Kouluta M.O.L.E työpajassa' },
        { id: 'burrow', done: this.didBurrow, labelEn: 'Burrow underground with [B]', labelFi: 'Kaivaudu maan alle [B]' },
      ],
      !millDone ? millSpot : !has ? wsSpot : { at: mole ? vec(mole) : STAGING_SPOT, radius: 4.5, key: 'step17-burrow' },
      { tipEn: 'If food runs short, build another Farm.', tipFi: 'Jos ruoka loppuu, rakenna lisää maatiloja.' },
    );
  }
}

type StateMaker = (
  chapter: number,
  stepId: string,
  titleEn: string,
  titleFi: string,
  bodyEn: string,
  bodyFi: string,
  checklist: TutorialChecklistItem[],
  spotlight: TutorialSpotlight | null,
  opts?: { tipEn?: string; tipFi?: string; canContinue?: boolean; slowMoHint?: boolean },
) => TutorialState;
