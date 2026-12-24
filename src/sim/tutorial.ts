// Perusteiden tutoriaali: opettaa pelin perusmekaniikat yhdessä jatkuvassa ottelussa käsikirjoitetulla 72×72-kartalla.
// Huijaaminen alkaa heti päärakennuksen jälkeen velhon oppilaalla, joka tulee alun scoutin mukana kuten ottelussa (envoy.ts).
// Vaiheisiin viitataan tunnuksella (BASIC_STEPS), ei numerolla. Puolten erikoisjoukot: tutorial-special.ts.
import { createBelief, knownFoodUsed, observeOwn, seeWorld, syncHoldings } from './belief';
import { addBuilding, finishBuilding } from './buildings';
import { drawDisc, emptyChart } from './chart';
import { initClimate, setTutorialClimate } from './climate';
import { BUILDINGS, FORGE, PROMOTION, SPELLS, TRAINING, autoUnlocked, canPromoteIn, isCarrierOfNews, isForger, isMain, manaMaxOf, researchesOf } from './data';
import { createEnvoy, stepEnvoy, type Envoy } from './envoy';
import { startCourier } from './messengers';
import { halt } from './movement';
import type { BridgeSite } from './mapgen';
import { drop, makeOrder, receiveOrder } from './orders';
import { atMain, centreOf, ringSpot } from './places';
import { Rng } from './rng';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { keptBuildings, missingCost, razesUnit, type StepNeed } from './tutorial-needs';
import {
  T, idx, inMap,
  type BuildingKind, type CommandSpec, type Faction, type Letter, type MineSpec, type ProductKind, type SpellKind,
  type TutorialChecklistItem, type TutorialCommandKey,
  type TutorialPermissions, type TutorialSpotlight, type TutorialState,
  type TutorialUiEvent, type UnitKind, type Vec, type Whirlpool,
} from './types';
import {
  COMBAT_SOLDIERS, ensureFoodRoom, ensureFunds, findFreeBuildSpot, foodUsed, makePermissions, mapBrush, rescueUnitsFromIce, speedUpWork,
} from './tutorial-kit';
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
const FAR_POST: Vec = { x: 43.5, y: 41.5 };      // käskyalueen ulkopuolella, mutta kaukana vihollisista
const SANCTUM_SPOT: Vec = { x: 22.5, y: 36.5 };
const CATAPULT_TREES: Vec = { x: 29.5, y: 31.5 };
const ICE_CROSSING: Vec = { x: 35.5, y: 21.5 };
const ICE_CROSSING_EAST: Vec = { x: 40.5, y: 21.5 };
const ENEMY_OUTPOST: Vec = { x: 47.5, y: 49.5 };
const HIDEOUT: Vec = { x: 8.5, y: 31.5 };       // tukikohdan takana: tänne vihollisen viestinviejä on matkalla, ja täältä tiedustelija lähtee kotiin
const ENEMY_GATE: Vec = { x: 47.5, y: 36.5 };   // vihollisen tiedustelijan kotimatkan suunta
const EAST_BANK = 40.5;                         // tästä itään tiedustelija on käynyt sillan toisella puolella
const PASS_NEAR = 12;                           // näin lähellä päärakennusta vihollisen viestintuoja hidastaa
const LETTER_MANA = SPELLS.mindControl.cheapMana + FORGE.letterMana;
const SKETCH_MANA = SPELLS.mindControl.cheapMana; // kartan väärennys ei maksa hallinnan päälle mitään
const AUTO_MANA = SPELLS.mindControl.cheapMana + 30; // automaattihallinta jättää aina 30 (autocast.ts)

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
  const { set, rect: fillRect, disc: fillDisc } = mapBrush(terrain, N);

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
  { index: 0, titleEn: 'First Steps', titleFi: 'Ensimmäiset askeleet' },
  { index: 1, titleEn: 'Scouting & Deception', titleFi: 'Tiedustelu ja huijaaminen' },
  { index: 2, titleEn: 'Economy & Army', titleFi: 'Talous ja armeija' },
  { index: 3, titleEn: 'Fortress & Defense', titleFi: 'Linnoitus ja puolustus' },
  { index: 4, titleEn: 'Leading Your Army', titleFi: 'Joukkojen johtaminen' },
  { index: 5, titleEn: 'Magic', titleFi: 'Taikuus' },
  { index: 6, titleEn: 'Castle, Seasons & Finale', titleFi: 'Linna, vuodenajat ja lopputaistelu' },
];

/** Perusteiden vaiheet järjestyksessä. Koodi ja testit viittaavat vaiheisiin näillä tunnuksilla. */
export const BASIC_STEPS = [
  'move_king', 'build_main',
  'scout_explore', 'deceive_messenger', 'deceive_scout',
  'workers_economy', 'farm_barracks', 'train_soldiers',
  'upgrade_fortress_blacksmith', 'build_defense', 'defend_and_repair',
  'combat_controls', 'messengers_minicommander',
  'build_sorcerer', 'practice_spells', 'sorcerer_control',
  'castle_workshop_catapult_decoy', 'climate_lesson', 'final_battle',
] as const;
export type BasicStepId = typeof BASIC_STEPS[number];

/** Vaiheen järjestysnumero (0 = ensimmäinen). */
export const basicStep = (id: BasicStepId): number => BASIC_STEPS.indexOf(id);

export const STEP_FINALE = basicStep('final_battle');
export const TUTORIAL_STEP_COUNT = BASIC_STEPS.length;

/** Kumulatiiviset luvat kullekin vaiheelle. Ne ovat samat molemmille puolille, koska erikoisjoukot opetetaan omassa tutoriaalissaan. */
export function permissionsForStep(step: number, _faction?: Faction): TutorialPermissions {
  const b: BuildingKind[] = [];
  const p: ProductKind[] = [];
  const s: SpellKind[] = [];
  const c: TutorialCommandKey[] = ['move', 'stop'];
  const from = (id: BasicStepId): boolean => step >= basicStep(id);

  if (from('build_main')) { b.push('main'); c.push('assist'); }
  // Viestinviejiä ei vielä ole, joten käskyalueelta poistunut tiedustelija tulee takaisin vain Palaa kotiin -asetuksella.
  if (from('scout_explore')) { c.push('returnHome'); }
  if (from('deceive_messenger')) { s.push('mindControl'); c.push('forgeLetter', 'release'); }
  if (from('deceive_scout')) { c.push('forgeSketch'); }
  if (from('workers_economy')) { b.push('lumberMill'); p.push('worker'); c.push('gather'); }
  if (from('farm_barracks')) { b.push('farm', 'barracks'); }
  if (from('train_soldiers')) { p.push('swordsman', 'spearman', 'archer', 'scout'); }
  if (from('upgrade_fortress_blacksmith')) { b.push('blacksmith', 'stable'); p.push('fortress', 'weapons', 'armor', 'cavalry'); }
  // Hyökkäys avautuu muurien kanssa: muurin taakse jäänyt joukko pääsee pois tuhoamalla oman muurin.
  if (from('build_defense')) { b.push('scoutTower', 'archerTower', 'wall', 'gate'); c.push('attack'); }
  if (from('defend_and_repair')) { c.push('fight', 'repair'); }
  if (from('combat_controls')) { c.push('stance', 'formation', 'queue', 'patrol', 'follow'); }
  if (from('messengers_minicommander')) { p.push('messenger', 'minicommander'); c.push('query'); }
  if (from('build_sorcerer')) { b.push('manaFountain'); p.push('apprentice', 'sorcerer'); } // molemmat = ylennys (canPromoteIn)
  if (from('practice_spells')) { s.push('cloak', 'heal', 'fireball'); }
  if (from('castle_workshop_catapult_decoy')) { b.push('workshop'); p.push('castle', 'cannonTower', 'catapult', 'decoy'); c.push('looks'); }
  if (from('final_battle')) { b.push('futuristicTech'); p.push('siege', 'bows', 'arrows'); }

  return makePermissions(b, p, s, c);
}

/** Varat, jotka pelaajalla on vähintään vaiheen alkaessa: kulta ja puu. */
const STEP_FUNDS: Partial<Record<BasicStepId, readonly [number, number]>> = {
  build_main: [500, 220],
  workers_economy: [250, 120],
  farm_barracks: [380, 280],
  train_soldiers: [450, 150],
  upgrade_fortress_blacksmith: [1000, 520],
  build_defense: [350, 320],
  defend_and_repair: [220, 180],
  messengers_minicommander: [420, 140],
  build_sorcerer: [420, 240],
  castle_workshop_catapult_decoy: [1650, 1050],
  final_battle: [800, 500],
};

/** Joukot, joita vaihe tarvitsee. Jos ne kuolevat, pelaajalla on aina varaa ja ruokaa uusiin, joten vaihe ei jää jumiin. */
type TrainedUnit = Extract<ProductKind, UnitKind>;
const STEP_UNITS: Partial<Record<BasicStepId, readonly TrainedUnit[]>> = {
  messengers_minicommander: ['messenger', 'minicommander'],
  practice_spells: ['sorcerer'],
  sorcerer_control: ['sorcerer'],
  castle_workshop_catapult_decoy: ['catapult', 'decoy'],
};
/** Rakennukset, jotka vaiheen tehtävät vaativat. Pelaaja ei voi tuhota niitä itse vaiheen aikana. */
const STEP_BUILDINGS: Partial<Record<BasicStepId, readonly StepNeed[]>> = {
  farm_barracks: [{ kind: 'farm', n: 2 }, { kind: 'barracks', n: 1 }],
  train_soldiers: [{ kind: 'barracks', n: 1 }],
  upgrade_fortress_blacksmith: [{ kind: 'fortress', n: 1 }, { kind: 'blacksmith', n: 1 }],
  build_defense: [{ kind: 'archerTower', n: 1 }],
  build_sorcerer: [{ kind: 'manaFountain', n: 1 }],
  castle_workshop_catapult_decoy: [{ kind: 'castle', n: 1 }, { kind: 'workshop', n: 1 }],
};

/**
 * Alun scoutin kierros: ensin sillan länsipäähän ja sieltä joen vartta pohjoiseen, mistä se palaa oppilaan kanssa kotiin.
 * Piirros on tosi. Itärannasta siinä näkyy vain sillan pää: loput pelaaja tutkii itse.
 */
const ENVOY_BRIDGE: BridgeSite = { t: 41, tiles: [], near: BRIDGE_WEST, far: { x: 39.5, y: 41.5 }, real: true };
const ENVOY_NORTH: BridgeSite = { t: 21, tiles: [], near: { x: 31.5, y: 21.5 }, far: { x: 39.5, y: 21.5 }, real: false };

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
  p0.research = researchesOf(faction); // tutoriaalissa ei ole viisaiden tornia: vaiheet avaavat joukot luvillaan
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

  // Aito piirros (forged = false): scout ja oppilas lähtevät kotiin, kun päärakennus valmistuu, kuten ottelussa.
  const envoy = createEnvoy(w, 0, ENVOY_BRIDGE, ENVOY_NORTH, false);
  const scenario: Scenario = { world: w, scripts: [], envoys: [envoy] };
  const director = new TutorialDirector(w, envoy);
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

const MANA_STEPS: ReadonlySet<BasicStepId> = new Set(['deceive_messenger', 'deceive_scout', 'practice_spells', 'sorcerer_control', 'castle_workshop_catapult_decoy']);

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
  private didStance = false;
  private didQueue = false;
  private crossed = new Set<number>(); // tiedustelijat, jotka ovat käyneet sillan itäpuolella eivätkä vielä palanneet
  private explored = false;            // sillan takaa on tuotu uusi piirros kotiin
  private messengerDispatched = false;
  private castStealth = false;
  private castHeal = false;
  private castFireball = false;
  private healTargetId = 0;
  private dummyIds: number[] = [];
  private enemyScoutId = 0;
  private scoutForged = false;
  private scoutReleased = false;
  private enemyMessengerId = 0;
  private messengerBlocked = false; // viestinviejä kääntyi takaisin ennen kuin velho ylsi siihen (esimerkiksi pelaajan muuri on tiellä)
  private messengerTargetIds: number[] = [];
  private messengerForged = false;
  private messengerReleased = false;
  private heldFire = new Set<number>(); // velhot, jotka eivät saa ampua kaapattavaa vihollista
  private walkers = new Set<number>();  // viholliset, jotka saavat kulkea länsirannalla: viestintuojat ja velhon hallitsemat
  private sanctumReady = false;
  private controlledSoldier = false;
  private thrallOrdered = false;
  private autoCaught = false;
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

  constructor(private w: World, private envoy: Envoy) {
    this.kingStart = vec(w.players[0]!.king);
    this.startWood = w.players[0]!.wood;
  }

  get currentStep(): number { return this.step; }
  private get id(): BasicStepId { return BASIC_STEPS[this.step]!; }

  /** Valvoo pelaajan käskyä ennen sen lähettämistä pelimoottoriin ja tallentaa tutoriaalitapahtumat. */
  onCommand(spec: CommandSpec): boolean {
    const perms = this.perms();
    const cmds = perms.commands;
    if (razesUnit(this.w, spec)) return false;

    if (spec.kind === 'move' && !cmds.move) return false;
    if (spec.kind === 'stop' && !cmds.stop) return false;
    if (spec.kind === 'attack' && !cmds.attack) return false;
    if ((spec.kind === 'gather' || spec.kind === 'deliver') && !cmds.gather) return false;
    if (spec.kind === 'assist' && !cmds.assist) return false;
    if (spec.kind === 'repair' && !cmds.repair) return false;
    if (spec.kind === 'follow' && !cmds.follow) return false;
    if ((spec.kind === 'mine' || spec.then?.some((s) => s.kind === 'mine')) && !cmds.mine) return false;
    if (spec.kind === 'build' && spec.building && !perms.buildings.includes(spec.building)) return false;
    if (spec.kind === 'cast' && spec.spell && !perms.spells.includes(spec.spell)) return false;
    if (spec.autocast && !autoUnlocked(perms, spec.autocast.spell)) return false;
    if ((spec.kind === 'promote' || spec.then?.some((s) => s.kind === 'promote')) && !canPromoteIn(perms)) return false;
    const isQuery = spec.kind === 'none'
      && spec.stance === undefined
      && spec.hold === undefined
      && spec.returnHome === undefined
      && spec.looks === undefined
      && spec.autocast === undefined
      && spec.burrow === undefined
      && spec.shieldWall === undefined
      && spec.land === undefined
      && spec.trap === undefined
      && spec.trapAll === undefined
      && spec.unqueue === undefined;
    if (isQuery && !cmds.query) return false;
    if ((spec.stance !== undefined || spec.hold !== undefined) && !cmds.stance) return false;
    if ((spec.patrol || spec.then?.some((s) => s.patrol)) && !cmds.patrol) return false;
    if ((spec.fight || spec.then?.some((s) => s.fight)) && !cmds.fight) return false;
    if (spec.returnHome !== undefined && !cmds.returnHome) return false;
    if (spec.looks !== undefined && !cmds.looks) return false;
    if (spec.burrow !== undefined && !cmds.burrow) return false;
    if (spec.shieldWall !== undefined && !cmds.shieldWall) return false;
    if ((spec.land !== undefined && !cmds.land) || (spec.pigeon && !cmds.pigeon)) return false;
    if ((spec.trap !== undefined || spec.trapAll !== undefined) && !cmds.trap) return false;
    if (spec.line && spec.line.length >= 2 && !cmds.formation) return false;
    if ((spec.append || spec.first || spec.unqueue || (spec.then && spec.then.length > 0)) && !cmds.queue) return false;

    // Kirjataan pelaajan tekemät erikoistoiminnot
    if (spec.line && spec.line.length >= 2) this.didFormation = true;
    if (spec.append || (spec.then && spec.then.length > 0)) this.didQueue = true;
    if (spec.stance !== undefined || spec.hold !== undefined) this.didStance = true;
    if (spec.looks !== undefined) this.decoyChangedLooks = true;
    if (spec.kind === 'cast') {
      if (spec.spell === 'cloak') this.castStealth = true;
      if (spec.spell === 'heal') this.castHeal = true;
      if (spec.spell === 'fireball') this.castFireball = true;
    }
    if (this.id === 'sorcerer_control' && spec.kind !== 'none' && spec.unitIds.some((id) => this.heldSoldier(id))) this.thrallOrdered = true;
    return true;
  }

  private perms(): TutorialPermissions {
    return permissionsForStep(this.step);
  }

  onTrain(kind: ProductKind): boolean {
    return this.perms().products.includes(kind);
  }

  onForgeSketch(): boolean {
    if (!this.perms().commands.forgeSketch) return false;
    if (this.id === 'deceive_scout') this.scoutForged = true;
    return true;
  }

  onForgeLetter(_unitId?: number, _letter?: Letter): boolean {
    if (!this.perms().commands.forgeLetter) return false;
    if (this.id === 'deceive_messenger') this.messengerForged = true;
    return true;
  }

  onRelease(unitId: number): boolean {
    if (!this.perms().commands.release) return false;
    if (unitId === this.enemyScoutId && this.scoutForged) this.scoutReleased = true;
    if (unitId === this.enemyMessengerId && this.messengerForged) this.messengerReleased = true;
    return true;
  }

  notify(event: TutorialUiEvent): void {
    if (event === 'formation') this.didFormation = true;
    else if (event === 'queue') this.didQueue = true;
    else if (event === 'stance') this.didStance = true;
    else if (event === 'continue') {
      if (this.id === 'climate_lesson') this.manualContinue = true;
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
    this.w.kept = keptBuildings(this.w, this.needs());
  }

  /** Mitä nykyinen vaihe tarvitsee: rakennukset ja joukot, joista puuttuvat koulutetaan uudestaan. Lopputaistelussa ei mitään. */
  private needs(): StepNeed[] {
    if (this.step < basicStep('workers_economy') || this.id === 'final_battle') return [];
    const lacking = this.soldiersWanted() - this.countSoldiers();
    return [
      { kind: 'worker', n: 1 },
      ...(STEP_BUILDINGS[this.id] ?? []),
      ...(STEP_UNITS[this.id] ?? []).map((kind) => ({ kind, n: 1 })),
      ...(lacking > 0 ? [{ kind: 'swordsman' as const, n: this.countOwn('swordsman') + lacking }] : []),
    ];
  }
  private soldiersWanted(): number { return this.id === 'train_soldiers' ? 3 : this.id === 'defend_and_repair' ? 1 : this.id === 'combat_controls' ? 2 : 0; }

  /** Nopeuttaa pelaajan rakentamista ja kouluttamista tutoriaalissa (~2.5×), jotta odottelu jää lyhyeksi. */
  private acceleratePlayerProgress(): void {
    const w = this.w;
    speedUpWork(w);
    // Pidä oppilaalla ja velholla mukavasti manaa loitsu- ja huijausvaiheissa (3 lisää sekunnissa)
    if (MANA_STEPS.has(this.id)) {
      for (const u of w.units) {
        if (u.owner === 0 && !u.dead && isForger(u.kind)) u.mana = Math.min(manaMaxOf(u.kind), u.mana + 0.15);
      }
    }
  }

  /** Varmistaa, ettei vihollinen hyökkää omin päin ennen lupaa. */
  private keepEnemySafe(): void {
    const w = this.w;
    if (this.id === 'final_battle') return;
    // Estä vihollisen karkailu länsirannalle (lukuun ottamatta käsikirjoitettua hyökkäystä, viestintuojia ja velhon hallitsemia)
    for (const u of w.units) {
      if (u.owner !== 1 || u.dead) continue;
      if (u.thrall) { this.walkers.add(u.id); continue; } // vapauduttuaan se saa jäädä sinne, minne pelaaja sen vei
      if (!this.walkers.has(u.id) && !this.raidIds.includes(u.id) && u.x < 39) {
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

    this.keepNeedsAffordable();
    if (this.id === 'scout_explore') this.keepScout();
    if (this.id === 'deceive_messenger') { this.keepPupil(); this.scriptMessenger(); }
    if (this.id === 'deceive_scout') { this.keepPupil(); this.scriptEnemyScout(); }
    if (this.id === 'build_sorcerer' && !this.sanctumReady && this.hasDone('manaFountain')) {
      this.sanctumReady = true;
      this.affordPromotion();
    }
    // Koulutusjono on voinut viedä varat tai ruoan matkan aikana, joten ne varmistetaan vielä sanctumin ovella.
    if (this.id === 'build_sorcerer' && w.units.some((u) => u.owner === 0 && !u.dead && u.current?.kind === 'promote' && this.nearSanctum(u))) this.affordPromotion();
    if (this.id === 'sorcerer_control') this.scriptSorcererControl();

    // Käsikirjoitettu hyökkäys & korjausharjoitus
    if (this.id === 'defend_and_repair' && !this.raidSpawned && this.stepTick >= 15) {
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
        { unitIds: raiders.map((u) => u.id), kind: 'attack', points: [target] },
        raiders.map((u) => ({ id: u.id, kind: u.kind, x: u.x, y: u.y })),
        w.ground[1]!,
      );
      for (const u of raiders) receiveOrder(w, u, order);
    }
    if (this.id === 'defend_and_repair' && this.raidSpawned && !this.repairChipped && this.raidersRemaining() === 0) {
      // Jos puolustus tuhosi hyökkääjät niin nopeasti ettei mikään rakennus naarmuuntunut,
      // annetaan etummaiselle tornille/muurille pieni kolhu korjausharjoitusta varten.
      const damaged = w.buildings.some((b) => b.owner === 0 && b.done && b.hp < b.maxHp - 5);
      if (!damaged) {
        const front = this.frontPlayerBuilding();
        if (front) front.hp = Math.max(40, Math.round(front.maxHp * 0.78));
      }
      this.repairChipped = true;
    }

    // Loitsuharjoitus — passiivinen kohdepartio sillan itäpäässä
    if (this.id === 'practice_spells' && this.dummyIds.length === 0) {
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

    // Lasketaan katapultin kohdemetsän puut vaiheen alussa
    if (this.id === 'castle_workshop_catapult_decoy' && this.catapultTreesBefore === 0) {
      this.catapultTreesBefore = this.countCatapultTrees();
      if (this.catapultTreesBefore === 0) this.catapultClearedTree = true; // työläiset ovat jo hakanneet kohdemetsän
    }

    // Vuodenajat ja yö — talven jäätyminen + yö
    if (this.id === 'climate_lesson' && !this.climateEntered) {
      this.climateEntered = true;
      setTutorialClimate(w, 'winter', true, { announce: true });
      // Paljastetaan pohjoisen jääylitys kartalle, jotta pelaaja näkee jäätyneen joen heti
      if (p0.belief) {
        drawDisc(p0.belief.chart, w.ground[0]!, ICE_CROSSING.x, ICE_CROSSING.y, 8, w.tick);
        p0.belief.chartVersion++;
      }
    }

    // Lopputaistelu — siirrä mahdolliset jäälle jääneet rannalle, palauta kesäpäivä ja avaa linnan suunta
    if (this.id === 'final_battle' && !this.finaleStarted) {
      this.finaleStarted = true;
      rescueUnitsFromIce(w);
      setTutorialClimate(w, 'summer', false, { announce: false });
      // Paljasta vihollisen linnoituksen suunta kartalle, jos pelaaja ei ole vielä tutkinut sinne asti
      if (p0.belief) {
        drawDisc(p0.belief.chart, w.ground[0]!, ENEMY_BASE.x, ENEMY_BASE.y, 7, w.tick);
        p0.belief.chartVersion++;
      }
      // Siivoa mahdolliset harjoitusnuket
      for (const id of [...this.dummyIds, ...this.messengerTargetIds]) {
        const u = w.byId.get(id);
        if (u && !u.thrall) this.remove(u);
      }
    }
  }

  /** Poistaa käsikirjoitetun vihollisen. */
  private remove(u: Unit | undefined): void {
    if (u && !u.dead) { u.hp = 0; u.dead = true; }
  }

  // ---- Alun scout ja oppilas ----

  /** Uusi oma joukko päärakennuksen viereen kuolleen tilalle. */
  private replace(kind: UnitKind): Unit {
    const w = this.w, main = this.ownBuilding('main');
    return addUnit(w, 0, kind, (main && ringSpot(w, w.players[0]!.king, main)) ?? { x: PLAYER_BASE.x + 2, y: PLAYER_BASE.y });
  }

  /** Parakkeja ei vielä ole, joten kuolleen tiedustelijan tilalle annetaan uusi. */
  private keepScout(): void {
    if (this.envoy.unit && this.countOwn('scout') === 0) this.replace('scout');
  }

  /** Oppilaan vaiheissa kuolleen tilalle tulee uusi: muuten huijaaminen jäisi kesken. Myöhemmin uutta ei saa. */
  private keepPupil(): void {
    if (this.envoy.unit && this.countOwn('apprentice') === 0) this.replace('apprentice');
  }

  /** Tuo scoutin ja oppilaan paikalle heti, jos vaihe ohitettiin ennen kuin ne ehtivät lähteä. */
  private ensureEnvoy(): void {
    if (!this.envoy.unit) stepEnvoy(this.w, this.envoy);
    this.keepScout();
    this.keepPupil();
  }

  // ---- Huijattavat viestintuojat ----

  /** Oppilas on ehtinyt kotiin ja sen mana riittää koko huijaukseen, joten vihollinen voi lähteä matkaan. */
  private pupilReady(mana: number): boolean {
    const pupil = this.firstUnitOf('apprentice');
    return !!pupil && pupil.mana >= mana && (atMain(this.w, pupil) || this.stepTick > 300);
  }

  /** Hidastaa vihollisen viestintuojaa tukikohdan kohdalla kolmasosaan, jotta hidas oppilas ehtii sen luo. */
  private slowPast(u: Unit): void {
    const main = this.ownBuilding('main');
    if (u.thrall || !main || dist(u, centreOf(main)) > PASS_NEAR || this.w.tick % 3 === 0) return;
    u.x = u.px;
    u.y = u.py;
  }

  /** Onko viestinviejä yhä viemässä käskyään. */
  private carrying(u: Unit | undefined): u is Unit {
    return !!u && !u.dead && u.courier !== null && !u.courier.home && u.courier.todo.length > 0;
  }

  /** Edellinen viestintuoja poistuu vasta pelaajan silmistä: joen takana tai tukikohdan takana. Tosi, kun uusi saa tulla. */
  private dismiss(u: Unit | undefined): boolean {
    if (!u || u.dead || u.thrall) return true;
    if (u.x < BRIDGE_MID.x + 2 && dist(u, HIDEOUT) > 5) return false;
    this.remove(u);
    return true;
  }

  /** Viestinviejä vie hyökkäyskäskyä tukikohdan ohi. Jos se pääsee perille, uusi tulee. */
  private scriptMessenger(): void {
    if (this.messengerForged) return;
    const m = this.w.byId.get(this.enemyMessengerId);
    if (this.carrying(m)) this.slowPast(m);
    else if (this.pupilReady(LETTER_MANA) && this.dismiss(m)) this.spawnEnemyMessenger();
  }

  /** Tiedustelija on piirtänyt tukikohdan ja lähtee kotiin sen ohi. Jos se pääsee sillalle, uusi tulee. */
  private scriptEnemyScout(): void {
    if (this.scoutForged) return;
    const u = this.w.byId.get(this.enemyScoutId);
    if (u && !u.dead && (u.thrall || u.x < BRIDGE_WEST.x)) this.slowPast(u);
    else if (this.pupilReady(SKETCH_MANA) && this.dismiss(u)) this.spawnEnemyScout();
  }

  // ---- Velhon hallinta ----

  /** Pelaajan hallitsema vihollisen taistelujoukko. */
  private heldSoldier(id: number): boolean {
    const u = this.w.byId.get(id);
    return !!u && !u.dead && u.thrall !== null && u.owner === 1 && u.master === 0 && !isCarrierOfNews(u.kind);
  }

  private autoSorcerer(): Unit | undefined {
    return this.w.units.find((u) => u.owner === 0 && !u.dead && !u.thrall && u.kind === 'sorcerer' && u.autocast.mindControl);
  }

  /** Ensin kaapattava taistelujoukko sillan itäpäässä, sitten viestinviejä, jonka automaattihallinta pysäyttää. */
  private scriptSorcererControl(): void {
    const w = this.w;
    if (!this.thrallOrdered) {
      // Loitsuharjoituksen vartijat kelpaavat kohteiksi. Juurtunut ei tottelisi käskyä.
      let foes = this.dummyIds.map((id) => w.byId.get(id)).filter((u): u is Unit => !!u && !u.dead);
      if (foes.length === 0) {
        const u = addUnit(w, 1, 'swordsman', { x: 40.5, y: 40.5 });
        this.dummyIds = [u.id];
        foes = [u];
      }
      for (const u of foes) {
        if (u.thrall) continue;
        u.rooted = false;
        u.stance = 'dontAttack';
        u.hp = maxHpOf(w, u); // pelaajan muut joukot eivät saa tappaa kaapattavaa
      }
    }
    if (w.units.some((u) => this.heldSoldier(u.id))) this.controlledSoldier = true;
    if (this.autoCaught) return;
    const m = w.byId.get(this.enemyMessengerId), auto = this.autoSorcerer();
    if (this.carrying(m) && m.thrall) {
      if (m.master === 0 && m.thrall.wait !== undefined) this.autoCaught = true;
    } else if (this.carrying(m) && !m.letGo) {
      m.hp = maxHpOf(w, m);
      this.slowPast(m);
    } else {
      if (m?.courier?.home) this.messengerBlocked = true;
      if (auto && auto.mana >= AUTO_MANA && this.dismiss(m)) this.spawnEnemyMessenger();
    }
  }

  // ---- Varat ja ruoka ----

  private nearSanctum(u: Unit): boolean {
    const b = this.ownBuilding('manaFountain');
    return !!b && dist(u, centreOf(b)) <= 5;
  }

  private affordPromotion(): void {
    const { cost, food } = PROMOTION, pupil = this.countOwn('apprentice') > 0;
    ensureFunds(this.w, pupil ? cost.gold : TRAINING.sorcerer.cost.gold, pupil ? cost.wood : TRAINING.sorcerer.cost.wood);
    this.ensureFoodRoom(pupil ? food : TRAINING.sorcerer.food);
  }

  /** Jos vaiheen tarvitsemat joukot ovat kuolleet, pelaajalla on aina varaa kouluttaa uudet. */
  private keepNeedsAffordable(): void {
    if (this.stepTick % 40 !== 1) return;
    // Perutusta työmaasta saa takaisin vain osan, eikä alussa voi vielä kerätä: ensimmäiseen päärakennukseen on aina varaa.
    if (this.id === 'build_main' && !this.w.buildings.some((b) => b.owner === 0 && b.hp > 0 && b.kind === 'main')) this.topUpForStep(this.step);
    if (this.step < basicStep('workers_economy')) return;
    const w = this.w, started = (kind: ProductKind): boolean => w.buildings.some((b) => b.owner === 0 && b.hp > 0 && b.queue.some((q) => q.kind === kind && !q.unpaid));
    const afford = (kind: TrainedUnit): void => {
      if (this.countOwn(kind) > 0 || started(kind)) return;
      const { cost, food } = TRAINING[kind];
      ensureFunds(w, cost.gold, cost.wood);
      this.ensureFoodRoom(food);
    };
    afford('worker');
    for (const kind of STEP_UNITS[this.id] ?? []) afford(kind);
    if (this.countSoldiers() < this.soldiersWanted()) afford('swordsman');
    // Aiemmassa vaiheessa opetetun rakennuksen voi menettää tai tuhota itse: uusi on aina varaa rakentaa.
    const taught = permissionsForStep(this.step - 1).buildings, rebuild = missingCost(w, this.needs(), (kind) => taught.includes(kind));
    if (rebuild.gold > 0 || rebuild.wood > 0) ensureFunds(w, rebuild.gold, rebuild.wood);
    if (this.id === 'build_sorcerer' && this.sanctumReady && this.countOwn('apprentice') === 0) afford('sorcerer');
  }

  /** Kun velhon pitää kaapata vihollisia, se ei saa ampua niitä ennen loitsua. Pelaajan oma käytöstilan vaihto pysyy voimassa. */
  private holdSorcererFire(): void {
    const hold = this.id === 'sorcerer_control';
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

  private spawnEnemyScout(): void {
    const w = this.w;
    const u = addUnit(w, 1, 'scout', HIDEOUT);
    u.stance = 'dontAttack';
    u.sketch = emptyChart(w.mapSize);
    // Esipiirretään tiedustelijan karttaan pelaajan tukikohdan ympäristö, jotta väärennettävää riittää!
    drawDisc(u.sketch, w.ground[1]!, PLAYER_BASE.x + 4, PLAYER_BASE.y, 16, Math.max(0, w.tick - 10));
    drawDisc(u.sketch, w.ground[1]!, BRIDGE_MID.x, BRIDGE_MID.y, 10, w.tick);
    for (const b of w.buildings) {
      if (b.owner === 0 && b.done) {
        u.sketch.buildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, tick: w.tick });
      }
    }
    for (const pu of w.units) {
      if (pu.owner === 0 && !pu.dead && isArmed(pu.kind)) {
        u.sketch.marks.set(pu.id, { id: pu.id, kind: pu.kind, x: pu.x, y: pu.y, tick: w.tick });
      }
    }
    const ord = makeOrder(
      w, 1,
      { unitIds: [u.id], kind: 'move', points: [ENEMY_GATE] },
      [{ id: u.id, kind: u.kind, x: u.x, y: u.y }],
      w.ground[1]!,
    );
    receiveOrder(w, u, ord);
    this.enemyScoutId = u.id;
    this.walkers.add(u.id);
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

  /** Vihollisen viestinviejä sillan itäpäähän. Se luulee saajien olevan pelaajan tukikohdan takana, joten reitti kulkee tukikohdan ohi. */
  private spawnEnemyMessenger(): void {
    const w = this.w;
    this.ensureMessengerTargets();
    const targets = this.messengerTargetIds.map((id) => w.byId.get(id)!);
    const m = addUnit(w, 1, 'messenger', { x: 39.5, y: 41.5 });
    m.stance = 'dontAttack';
    const order = makeOrder(
      w, 1,
      { unitIds: targets.map((t) => t.id), kind: 'attack', points: [PLAYER_BASE], stance: 'fireAtWill' },
      targets.map((t) => ({ id: t.id, kind: t.kind, x: HIDEOUT.x, y: HIDEOUT.y })),
      w.ground[1]!,
    );
    startCourier(w, m, order, targets.map((t) => ({ id: t.id, kind: t.kind, at: vec(HIDEOUT), route: [] })));
    this.enemyMessengerId = m.id;
    this.walkers.add(m.id);
  }

  private trackProgress(): void {
    const w = this.w;
    const p0 = w.players[0]!;
    if (!this.kingMoved && dist(p0.king, this.kingStart) >= 1.5) this.kingMoved = true;
    if (!this.gatheredWood) {
      const chopping = w.units.some((u) => u.owner === 0 && !u.dead && u.kind === 'worker' && (u.gather?.kind === 'wood' || u.carrying === 'wood'));
      if (chopping || p0.wood > this.startWood) this.gatheredWood = true;
    }
    if (this.id === 'scout_explore') this.trackExploration();
    if (!this.messengerDispatched) {
      const dispatched = w.units.some((u) => u.owner === 0 && !u.dead && u.kind === 'messenger' && (u.courier !== null || u.meetChiefId !== 0));
      if (dispatched) this.messengerDispatched = true;
    }
    // Hallinta voi päättyä myös itsestään: silloinkin väärennös lähtee matkaan.
    const free = (id: number): boolean => { const u = w.byId.get(id); return !u || u.dead || !u.thrall; };
    if (this.scoutForged && free(this.enemyScoutId)) this.scoutReleased = true;
    if (this.messengerForged && free(this.enemyMessengerId)) this.messengerReleased = true;
    if (!this.catapultClearedTree && this.catapultTreesBefore > 0 && this.countCatapultTrees() < this.catapultTreesBefore) {
      this.catapultClearedTree = true;
    }
    if (this.id === 'climate_lesson' && !this.crossedIce) {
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

  /** Saapuvan scoutin piirros ei riitä: tiedustelijan pitää itse käydä sillan takana ja tuoda sieltä uusi piirros kotiin. */
  private trackExploration(): void {
    const w = this.w, away = w.players[0]!.belief?.away;
    for (const id of this.crossed) if (w.byId.get(id)?.dead ?? true) this.crossed.delete(id); // kaatuneen tilalle tulleen pitää käydä siellä itse
    for (const u of w.units) {
      if (u.owner !== 0 || u.dead || u.thrall || u.safe || u.kind !== 'scout') continue; // safe = alun scout vielä tulossa kotiin
      if (u.x >= EAST_BANK) this.crossed.add(u.id);
      else if (this.crossed.has(u.id) && atMain(w, u) && !away?.has(u.id)) { this.crossed.delete(u.id); this.explored = true; }
    }
  }

  private checkAdvance(): void {
    if (this.step >= TUTORIAL_STEP_COUNT - 1) return;
    if (this.isStepDone()) {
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
    const funds = STEP_FUNDS[BASIC_STEPS[step]!];
    if (funds) ensureFunds(this.w, funds[0], funds[1]);
  }

  /** Tutoriaalin apu: jos ruoka ei riitä vaiheen joukoille, pystytetään valmis maatila tukikohdan niitylle. */
  private ensureFoodRoom(need: number): void {
    // Kaukana kuollut joukko vie pelaajan tiedossa yhä ruokaa, kunnes kuolemasta kuullaan.
    const { belief } = this.w.players[0]!, unheard = belief ? Math.max(0, knownFoodUsed(this.w, belief) - foodUsed(this.w)) : 0;
    ensureFoodRoom(this.w, need + unheard, { x: MEADOW_SPOT.x - 4, y: MEADOW_SPOT.y + 4 });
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

    switch (this.id) {
      case 'build_main': ensureBuilding('main', MAIN_SPOT); break;
      case 'scout_explore':
        ensureBuilding('main', MAIN_SPOT);
        this.ensureEnvoy();
        this.explored = true;
        break;
      case 'deceive_messenger':
        this.ensureEnvoy();
        this.remove(w.byId.get(this.enemyMessengerId));
        this.messengerForged = this.messengerReleased = true;
        break;
      case 'deceive_scout':
        this.ensureEnvoy();
        this.remove(w.byId.get(this.enemyScoutId));
        this.scoutForged = this.scoutReleased = true;
        break;
      case 'workers_economy':
        ensureBuilding('main', MAIN_SPOT);
        while (this.countOwn('worker') < 2) addUnit(w, 0, 'worker', { x: PLAYER_BASE.x + 2, y: PLAYER_BASE.y });
        break;
      case 'farm_barracks': {
        for (const b of w.buildings) if (b.owner === 0 && b.hp > 0 && b.kind === 'farm' && !b.done) finishBuilding(w, b);
        const farmSpots: Vec[] = [MEADOW_SPOT, { x: MEADOW_SPOT.x, y: MEADOW_SPOT.y + 3 }];
        while (this.countDone('farm') < 2) {
          const spot = this.findFreeBuildSpot('farm', farmSpots[this.countDone('farm')] ?? MEADOW_SPOT);
          finishBuilding(w, addBuilding(w, 0, 'farm', spot.x, spot.y));
        }
        ensureBuilding('barracks', { x: MEADOW_SPOT.x + 3, y: MEADOW_SPOT.y });
        break;
      }
      case 'train_soldiers': {
        const bar = ensureBuilding('barracks', MEADOW_SPOT);
        while (this.countSoldiers() < 3) addUnit(w, 0, 'swordsman', ringSpot(w, p0.king, bar) ?? MEADOW_SPOT);
        break;
      }
      case 'upgrade_fortress_blacksmith': {
        const m = ensureBuilding('main', MAIN_SPOT);
        if (m.kind === 'main') { m.kind = 'fortress'; m.maxHp = BUILDINGS.fortress.hp; m.hp = m.maxHp; }
        ensureBuilding('blacksmith', { x: MEADOW_SPOT.x - 3, y: MEADOW_SPOT.y + 2 });
        if (p0.upgrades.weapons === 0) p0.upgrades.weapons = 1;
        break;
      }
      case 'build_defense':
        ensureBuilding('archerTower', DEFENSE_SPOT);
        ensureBuilding('wall', { x: Math.floor(DEFENSE_SPOT.x) + 2, y: Math.floor(DEFENSE_SPOT.y) });
        break;
      case 'defend_and_repair':
        for (const id of this.raidIds) this.remove(w.byId.get(id));
        for (const b of w.buildings) if (b.owner === 0 && b.done) b.hp = b.maxHp;
        break;
      case 'messengers_minicommander':
        if (this.countOwn('messenger') < 1) addUnit(w, 0, 'messenger', PLAYER_BASE);
        if (this.countOwn('minicommander') < 1) addUnit(w, 0, 'minicommander', STAGING_SPOT);
        break;
      case 'build_sorcerer':
        this.skipPromotion(ensureBuilding('manaFountain', SANCTUM_SPOT));
        break;
      case 'practice_spells':
        for (const id of this.dummyIds) this.remove(w.byId.get(id));
        break;
      case 'sorcerer_control':
        for (const id of this.dummyIds) { const u = w.byId.get(id); if (u && !u.thrall) this.remove(u); }
        this.remove(w.byId.get(this.enemyMessengerId));
        this.controlledSoldier = this.thrallOrdered = this.autoCaught = true;
        break;
      case 'castle_workshop_catapult_decoy': {
        const m = ensureBuilding('main', MAIN_SPOT);
        m.kind = 'castle'; m.maxHp = BUILDINGS.castle.hp; m.hp = m.maxHp;
        ensureBuilding('workshop', { x: SANCTUM_SPOT.x, y: SANCTUM_SPOT.y - 4 });
        if (this.countOwn('catapult') < 1) addUnit(w, 0, 'catapult', STAGING_SPOT);
        if (this.countOwn('decoy') < 1) addUnit(w, 0, 'decoy', STAGING_SPOT);
        break;
      }
      case 'climate_lesson':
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

  /** Ohitus: oppilas ylennetään heti sanctumissa. Jos se on kuollut, velho tulee koulutettuna. */
  private skipPromotion(sanctum: Building): void {
    const w = this.w;
    if (this.countOwn('sorcerer') > 0) return;
    const pupil = this.firstUnitOf('apprentice');
    if (!pupil) { addUnit(w, 0, 'sorcerer', { x: SANCTUM_SPOT.x + 2, y: SANCTUM_SPOT.y }); return; }
    drop(pupil);
    halt(pupil);
    pupil.queue = [];
    pupil.safe = false;
    pupil.promotion = { left: 1, total: 1, cost: { gold: 0, wood: 0 } }; // valmistuu seuraavalla askeleella (promote.ts)
    pupil.aboard = sanctum.id;
    const at = centreOf(sanctum);
    pupil.x = pupil.px = at.x;
    pupil.y = pupil.py = at.y;
  }

  private findFreeBuildSpot(kind: BuildingKind, near: Vec): Vec {
    return findFreeBuildSpot(this.w, kind, near);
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

  private isStepDone(): boolean {
    const p0 = this.w.players[0]!;
    switch (this.id) {
      case 'move_king': return this.kingMoved;
      case 'build_main': return this.hasMainTier(1);
      case 'scout_explore': return this.explored;
      case 'deceive_messenger': return this.messengerForged && this.messengerReleased;
      case 'deceive_scout': return this.scoutForged && this.scoutReleased;
      case 'workers_economy': return this.countOwn('worker') >= 2 && this.gatheredWood;
      case 'farm_barracks': return this.countDone('farm') >= 2 && this.hasDone('barracks');
      case 'train_soldiers': return this.countSoldiers() >= 3;
      case 'upgrade_fortress_blacksmith': return this.hasMainTier(2) && this.hasDone('blacksmith') && (p0.upgrades.weapons >= 1 || p0.upgrades.armor >= 1);
      case 'build_defense': return (this.hasDone('archerTower') || this.hasDone('cannonTower')) && (this.hasDone('wall') || this.hasDone('gate'));
      case 'defend_and_repair': return this.raidSpawned && this.raidersRemaining() === 0 && this.repairChipped && !this.damagedBuilding();
      case 'combat_controls': return this.didFormation && this.didStance && this.didQueue;
      case 'messengers_minicommander': return this.countOwn('messenger') >= 1 && this.countOwn('minicommander') >= 1 && this.messengerDispatched;
      // Elossa oleva oppilas pitää ylentää. Vasta sen kuoltua koulutettu velho riittää.
      case 'build_sorcerer': return this.hasDone('manaFountain') && this.countOwn('sorcerer') >= 1 && this.countOwn('apprentice') === 0;
      case 'practice_spells': return this.castStealth && this.castHeal && this.castFireball;
      case 'sorcerer_control': return this.thrallOrdered && this.autoCaught;
      case 'castle_workshop_catapult_decoy': return this.hasMainTier(3) && this.hasDone('workshop') && this.decoyChangedLooks && this.catapultClearedTree;
      case 'climate_lesson': return this.crossedIce || this.manualContinue;
      case 'final_battle': return false;
    }
  }

  /** Palauttaa käyttöliittymän ja piirron tarvitseman täydellisen tutoriaalitilan. */
  state(): TutorialState {
    const w = this.w;
    const p0 = w.players[0]!;
    const step = this.step, id = this.id;
    const perms = this.perms();
    const make = (
      chapter: number,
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
        stepId: id,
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
        kept: [...(w.kept ?? [])],
        permissions: perms,
        spotlight,
        canContinue: opts.canContinue ?? false,
        slowMoHint: opts.slowMoHint ?? true,
      };
    };

    switch (id) {
      case 'move_king':
        return make(
          0,
          'Move your king & explore the camera',
          'Liikuta kuningasta ja tutki kameraa',
          'You begin with your King. Right-click the illuminated spot near the gold mine to move your King there, or press Move [M] and click the spot. You can zoom with the scroll wheel and pan with arrow keys or the middle mouse button.',
          'Aloitat pelin kuninkaallasi. Siirrä kuningas klikkaamalla hiiren oikealla valaistua kohtaa kultakaivoksen vieressä, tai paina Liiku [M] ja klikkaa kohtaa. Voit zoomata rullalla ja siirtää karttaa nuolilla tai rulla pohjassa.',
          [{ id: 'move', done: this.kingMoved, labelEn: 'Move the King toward the gold mine', labelFi: 'Siirrä kuningas kohti kultakaivosta' }],
          { at: MAIN_SPOT, radius: 4.5, key: 'move' },
          { tipEn: 'If your King dies, you lose the match!', tipFi: 'Jos kuninkaasi kuolee, häviät ottelun!' },
        );

      case 'build_main':
        return make(
          0,
          'Build your Town Hall',
          'Rakenna päärakennus',
          'Select your King, click Town Hall in the Build panel at the bottom left, and place it near the gold mine. The King must stay at the site until it finishes (if interrupted, click Help build).',
          'Valitse kuningas, paina Päärakennus vasemman alakulman Rakenna-paneelista ja sijoita se kultakaivoksen viereen. Kuninkaan pitää pysyä paikalla, kunnes rakennus valmistuu.',
          [{ id: 'main', done: this.hasMainTier(1), labelEn: 'Finish building a Town Hall', labelFi: 'Rakenna päärakennus valmiiksi' }],
          { at: MAIN_SPOT, radius: 5.0, key: 'main' },
          { tipEn: 'Building close to a gold mine shortens workers’ gold trips.', tipFi: 'Kaivoksen viereen rakennettu päärakennus lyhentää työläisten kultamatkoja.' },
        );

      case 'scout_explore': {
        const { unit } = this.envoy;
        const arrived = unit !== null && !unit.safe;
        const crossed = this.crossed.size > 0;
        const main = this.ownBuilding('main'), home = main ? centreOf(main) : MAIN_SPOT;
        const spot = !arrived
          ? { at: home, radius: 5.5, key: 'scout-arrival' }
          : !crossed
            ? { at: BRIDGE_EAST, radius: 6.5, key: 'scout-explore' }
            : { at: home, radius: 5.5, key: 'scout-return' };
        return make(
          1,
          'The Ink Map & Scouting',
          'Mustekartta ja tiedustelija',
          'A Scout is coming home with a sketch of the land, and a Sorcerer’s apprentice walks beside them. Outside your light you only see an ink chart, and it never updates on its own: it shows what your scouts last brought home. When the sketch arrives, select the Scout and send them across the eastern bridge. They sketch what they see, but the new marks reach your map only when the Scout is back at your Town Hall.',
          'Tiedustelija on tulossa kotiin piirroksen kanssa, ja velhon oppilas kulkee sen rinnalla. Valoalueesi ulkopuolella näet vain mustekartan, eikä se päivity itsestään: siinä on se, minkä tiedustelijat ovat viimeksi tuoneet kotiin. Kun piirros on perillä, valitse tiedustelija ja lähetä se itäisen sillan yli. Se piirtää näkemänsä, mutta uudet merkinnät tulevat kartallesi vasta, kun tiedustelija on palannut päärakennuksen luo.',
          [
            { id: 'sketch', done: arrived, labelEn: 'Wait for the Scout to bring the first sketch', labelFi: 'Odota, että tiedustelija tuo ensimmäisen piirroksen' },
            { id: 'cross', done: crossed || this.explored, labelEn: 'Send the Scout across the eastern bridge', labelFi: 'Lähetä tiedustelija itäisen sillan yli' },
            { id: 'chart', done: this.explored, labelEn: 'Bring the new sketch home', labelFi: 'Tuo uusi piirros kotiin' },
          ],
          spot,
          {
            tipEn: 'Return home [H] brings the Scout back by itself after its orders. Keep it on: outside your command radius you cannot call anyone back yet. F5 selects an idle scout.',
            tipFi: 'Palaa kotiin [H] tuo tiedustelijan takaisin itsestään, kun käsky on täytetty. Pidä se päällä: käskyalueen ulkopuolelta et saa vielä ketään kutsuttua takaisin. F5 valitsee vapaan tiedustelijan.',
          },
        );
      }

      case 'deceive_messenger': {
        const m = w.byId.get(this.enemyMessengerId), pupil = this.firstUnitOf('apprentice');
        const here = !!m && !m.dead;
        const controlled = here && !!m.thrall && m.master === 0;
        return make(
          1,
          'Deception I: forge an enemy Messenger’s order!',
          'Huijaaminen I: väärennä vihollisen viestinviejän käsky!',
          'An enemy Messenger is carrying an attack order right past your base! Your Sorcerer’s apprentice cannot fight, but it can take over those who carry information. Select the apprentice, press Mind Control [I] and click the Messenger. The spell reaches only 6 tiles, so the apprentice walks closer first. Then select the Messenger, click Forge order [Z], turn the arrow elsewhere or change the order to Stop, save it and click Release [R].',
          'Vihollisen viestinviejä vie hyökkäyskäskyä aivan tukikohtasi ohi! Velhon oppilas ei osaa taistella, mutta se voi ottaa hallintaan ne, jotka kuljettavat tietoa. Valitse oppilas, paina Mielenhallinta [I] ja klikkaa viestinviejää. Loitsu kantaa vain 6 ruutua, joten oppilas kävelee ensin lähemmäs. Valitse sitten viestinviejä, paina Väärennä käsky [Z], käännä nuoli muualle tai vaihda käsky Seis-tilaan, tallenna ja paina Vapauta [R].',
          [
            { id: 'capture', done: controlled || this.messengerForged, labelEn: 'Mind Control [I] the enemy Messenger with the apprentice', labelFi: 'Ota vihollisen viestinviejä oppilaan mielenhallintaan [I]' },
            { id: 'forge', done: this.messengerForged, labelEn: 'Open Forge order and save a forged order', labelFi: 'Avaa Väärennä käsky ja tallenna väärennös' },
            { id: 'release', done: this.messengerReleased, labelEn: 'Release the Messenger to deliver the lie', labelFi: 'Vapauta viestinviejä viemään valhe perille' },
          ],
          { at: here ? vec(m) : pupil ? vec(pupil) : MAIN_SPOT, radius: 5.0, key: here ? 'enemy-messenger' : 'pupil-letter' },
          {
            tipEn: 'Control costs 25 mana and a forged order 15, so the apprentice’s 40 mana is enough for one trick. If the Messenger gets past, another one comes.',
            tipFi: 'Hallinta maksaa 25 manaa ja käskyn väärennös 15, joten oppilaan 40 manaa riittää yhteen huijaukseen. Jos viestinviejä pääsee ohi, uusi tulee.',
          },
        );
      }

      case 'deceive_scout': {
        const sc = w.byId.get(this.enemyScoutId), pupil = this.firstUnitOf('apprentice');
        const here = !!sc && !sc.dead;
        const controlled = here && !!sc.thrall && sc.master === 0;
        return make(
          1,
          'Deception II: forge an enemy Scout’s map!',
          'Huijaaminen II: väärennä vihollisen tiedustelijan kartta!',
          'An enemy Scout has sketched your whole base and is leaving for home! Catch it with the apprentice’s Mind Control [I], select the Scout and click Forge map [Z]. A controlled Scout no longer sees your own units and buildings, so the base around it vanishes from the sketch by itself. Make the lie better: paint terrain or add fake units and buildings. Save it and click Release [R], and the Scout carries your lie home. The enemy has no idea!',
          'Vihollisen tiedustelija on piirtänyt koko tukikohtasi ja lähtee kotiin! Nappaa se oppilaan Mielenhallinnalla [I], valitse tiedustelija ja paina Väärennä kartta [Z]. Hallittu tiedustelija ei enää näe omia joukkojasi eikä rakennuksiasi, joten tukikohta sen ympäriltä katoaa piirroksesta itsestään. Paranna valhetta: maalaa maastoa tai lisää valejoukkoja ja -rakennuksia. Tallenna ja paina Vapauta [R], niin tiedustelija vie valheesi kotiin. Vihollinen ei aavista mitään!',
          [
            { id: 'capture', done: controlled || this.scoutForged, labelEn: 'Mind Control [I] the enemy Scout with the apprentice', labelFi: 'Ota vihollisen tiedustelija oppilaan mielenhallintaan [I]' },
            { id: 'forge', done: this.scoutForged, labelEn: 'Open Forge map and save a forgery', labelFi: 'Avaa Väärennä kartta ja tallenna väärennös' },
            { id: 'release', done: this.scoutReleased, labelEn: 'Release the Scout to deliver the fake map', labelFi: 'Vapauta tiedustelija viemään valekartta kotiin' },
          ],
          { at: here ? vec(sc) : pupil ? vec(pupil) : MAIN_SPOT, radius: 5.0, key: here ? 'enemy-scout' : 'pupil-sketch' },
          {
            tipEn: 'Control costs 25 mana, and forging the map costs nothing more. Here mana returns faster than in a real match, and the Scout sets off when the apprentice is ready. Controlled units appear in the top-right "Under your control" list.',
            tipFi: 'Hallinta maksaa 25 manaa, eikä kartan väärennys maksa sen päälle mitään. Tässä mana palautuu nopeammin kuin oikeassa ottelussa, ja tiedustelija lähtee, kun oppilas on valmis. Hallitut yksiköt näkyvät oikeassa yläkulmassa.',
          },
        );
      }

      case 'workers_economy': {
        const mainB = this.ownBuilding('main');
        const workers = this.countOwn('worker');
        const spot = workers < 2
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 4.5, key: 'train' }
          : { at: FOREST_SPOT, radius: 5.5, key: 'wood' };
        return make(
          2,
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

      case 'farm_barracks': {
        const farms = this.countDone('farm');
        return make(
          2,
          'Build 2 Farms and Barracks',
          'Rakenna 2 maatilaa ja parakit',
          'Every unit needs Food (shown in the top bar). Select a worker and build 2 Farms (+8 food each, so you have enough food for your whole army) and Barracks to train soldiers. Assigning multiple workers speeds up construction!',
          'Jokainen joukko vaatii ruokaa (näkyy yläpalkissa). Valitse työläinen ja rakenna 2 maatilaa (+8 ruokaa kukin, jotta ruoka riittää koko armeijalle) sekä parakit sotilaiden kouluttamiseen. Useampi työläinen rakentaa nopeammin!',
          [
            { id: 'farm', done: farms >= 2, labelEn: `Build 2 Farms (${Math.min(farms, 2)}/2)`, labelFi: `Rakenna 2 maatilaa (${Math.min(farms, 2)}/2)` },
            { id: 'barracks', done: this.hasDone('barracks'), labelEn: 'Build Barracks', labelFi: 'Rakenna parakit' },
          ],
          { at: MEADOW_SPOT, radius: 6.0, key: 'farm-barracks' },
        );
      }

      case 'train_soldiers': {
        const bar = this.ownBuilding('barracks');
        const n = this.countSoldiers();
        return make(
          2,
          'Train your first soldiers',
          'Kouluta ensimmäiset sotilaasi',
          'Click your Barracks and train any 3 soldiers of your choice — Swordsmen, Spearmen, or Archers! Left-click a unit button to add 1 (Shift: +5) and right-click to remove 1 (Shift: −5). Queue / Quota [Q] switches between a plain queue and a standing army target.',
          'Klikkaa parakkeja ja kouluta haluamasi 3 sotilasta — miekkamiehiä, keihäsmiehiä tai jousimiehiä! Vasen klikkaus yksikkönappiin lisää yhden (Shift: +5) ja oikea poistaa yhden (Shift: −5). Jono / Kiintiö [Q] vaihtaa tavallisen jonon ja pysyvän armeijatavoitteen välillä.',
          [{ id: 'soldiers', done: n >= 3, labelEn: `Train any 3 soldiers (${Math.min(n, 3)}/3)`, labelFi: `Kouluta mitkä tahansa 3 sotilasta (${Math.min(n, 3)}/3)` }],
          { at: bar ? centreOf(bar) : MEADOW_SPOT, radius: 5.0, key: 'train' },
          { tipEn: 'Spearmen counter cavalry, Archers strike from afar, Swordsmen hold the front line.', tipFi: 'Keihäsmiehet ovat vahvoja ratsuväkeä vastaan, jousimiehet ampuvat kaukaa ja miekkamiehet pitävät etulinjan.' },
        );
      }

      case 'upgrade_fortress_blacksmith': {
        const mainB = this.ownBuilding('main');
        const smith = this.ownBuilding('blacksmith');
        const fortDone = this.hasMainTier(2);
        const smithDone = this.hasDone('blacksmith');
        const upgDone = p0.upgrades.weapons >= 1 || p0.upgrades.armor >= 1;
        const spot = !fortDone
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 5.0, key: 'fortress' }
          : !smithDone
            ? { at: MEADOW_SPOT, radius: 5.5, key: 'smith-build' }
            : { at: smith ? centreOf(smith) : MEADOW_SPOT, radius: 4.5, key: 'smith-upg' };
        return make(
          3,
          'Upgrade to Fortress & research at Blacksmith',
          'Päivitä Linnoitukseksi ja kehitä sepän pajassa',
          'Click your Town Hall and upgrade it to a Fortress (unlocks advanced buildings!). Then select a worker, open the Tech tab [X], build a Blacksmith, and research either Weapons or Armor.',
          'Klikkaa päärakennusta ja päivitä se Linnoitukseksi (avaa edistyneemmät rakennukset!). Valitse sitten työläinen, avaa Kehitys-välilehti [X], rakenna Sepän paja ja tutki joko ase- tai haarniskapäivitys.',
          [
            { id: 'fortress', done: fortDone, labelEn: 'Upgrade Town Hall to Fortress', labelFi: 'Päivitä päärakennus Linnoitukseksi' },
            { id: 'blacksmith', done: smithDone, labelEn: 'Build a Blacksmith (Tech tab [X])', labelFi: 'Rakenna sepän paja (Kehitys-välilehti [X])' },
            { id: 'upgrade', done: upgDone, labelEn: 'Research Weapons or Armor', labelFi: 'Kehitä ase- tai haarniskapäivitys' },
          ],
          spot,
          { tipEn: 'Blacksmith also unlocks the Stable, which trains Cavalry!', tipFi: 'Sepän paja avaa myös tallin, jossa koulutetaan ratsuväkeä!' },
        );
      }

      case 'build_defense': {
        const towerDone = this.hasDone('archerTower') || this.hasDone('cannonTower');
        const wallDone = this.hasDone('wall') || this.hasDone('gate');
        return make(
          3,
          'Defend your base: Walls, Gates & Towers',
          'Suojaa tukikohta: muurit, portit ja tornit',
          'Select a worker and open the Defense tab. Build an Archer Tower facing the eastern bridge (towers fire automatically!), and drag with the mouse to build a Wall or place a Gate (only your units can pass through gates).',
          'Valitse työläinen ja avaa Puolustus-välilehti. Rakenna Jousitorni itäisen sillan suuntaan (tornit ampuvat automaattisesti!), ja vedä hiirellä Muuri tai aseta Portti (portista pääsevät vain omat joukkosi).',
          [
            { id: 'tower', done: towerDone, labelEn: 'Build an Archer Tower facing east', labelFi: 'Rakenna jousitorni itään päin' },
            { id: 'wall', done: wallDone, labelEn: 'Build a Wall or Gate', labelFi: 'Rakenna muuri tai portti' },
          ],
          { at: DEFENSE_SPOT, radius: 6.5, key: 'defense' },
          { tipEn: 'Is a unit stuck behind your own wall? Select a soldier, press Attack area [A] and click the wall to destroy it. Scout Towers don’t shoot, but illuminate a huge 14-tile radius!', tipFi: 'Jäikö joukko oman muurin taakse? Valitse sotilas, paina Hyökkää alueelle [A] ja klikkaa muuria, niin se tuhoutuu. Tähystystorni ei ammu, mutta valaisee valtavan 14 ruudun alueen!' },
        );
      }

      case 'defend_and_repair': {
        const aliveRaider = this.raidIds.map((id) => w.byId.get(id)).find((u) => u && !u.dead);
        const damaged = this.damagedBuilding();
        const raidersDefeated = this.raidSpawned && this.raidersRemaining() === 0;
        const spot = aliveRaider
          ? { at: vec(aliveRaider), radius: 5.5, key: 'raiders' }
          : damaged
            ? { at: centreOf(damaged), radius: 4.5, key: 'repair' }
            : { at: BRIDGE_MID, radius: 5.5, key: 'bridge' };
        return make(
          3,
          'Repel the raid & repair damaged buildings',
          'Torju hyökkäys ja korjaa vauriot',
          'Enemy raiders are crossing the bridge! Select your soldiers and right-click the raiders, or use Attack area [A] or Fight [F]. Your Archer Tower helps too! Afterward, select a worker or the King and click Repair [R] (or right-click) on the damaged building.',
          'Vihollisen hyökkääjät ylittävät sillan! Valitse sotilaasi ja klikkaa hyökkääjiä oikealla, tai käytä käskyä Hyökkää alueelle [A] tai Taistele [F]. Jousitornisi auttaa! Valitse lopuksi työläinen tai kuningas ja korjaa vaurioitunut rakennus: paina Korjaa [R] tai klikkaa oikealla.',
          [
            { id: 'defend', done: raidersDefeated, labelEn: 'Defeat the enemy raiding party', labelFi: 'Torju vihollisen hyökkäysjoukko' },
            { id: 'repair', done: this.repairChipped && !damaged, labelEn: 'Repair the damaged building', labelFi: 'Korjaa vaurioitunut rakennus' },
          ],
          spot,
          { tipEn: 'Repair cost scales with the missing health.', tipFi: 'Korjauksen hinta riippuu rakennuksen vaurion määrästä.' },
        );
      }

      case 'combat_controls':
        return make(
          4,
          'Formations, stances & queuing',
          'Muodostelmat, käytöstilat ja käskyjono',
          'Select at least 2 soldiers and try the tactical controls:\n1) Hold right-click and drag a line to arrange a formation.\n2) Change stance: [L] cycles stances, [D] holds position. Patrol [P] loops between points.\n3) Hold Shift while clicking two spots to queue orders (sent when you release Shift).',
          'Valitse vähintään 2 sotilasta ja kokeile taktiikkakäskyjä:\n1) Pidä oikea nappi pohjassa ja vedä viiva muodostelmaksi.\n2) Vaihda käytöstilaa: [L] vaihtaa tilaa, [D] pitää paikan. Partioi [P] kiertää pisteiden välillä.\n3) Pidä Shift pohjassa ja klikkaa kaksi pistettä käskyjonoksi (lähtee, kun nostat Shiftin).',
          [
            { id: 'formation', done: this.didFormation, labelEn: 'Drag a formation line with right-click', labelFi: 'Vedä muodostelmaviiva oikealla napilla' },
            { id: 'stance', done: this.didStance, labelEn: 'Change Stance or Hold position', labelFi: 'Vaihda käytöstilaa tai pidä paikka' },
            { id: 'queue', done: this.didQueue, labelEn: 'Queue orders by holding Shift', labelFi: 'Luo käskyjono pitämällä Shift pohjassa' },
          ],
          { at: STAGING_SPOT, radius: 6.0, key: 'tactics' },
          { tipEn: 'Return home [H] walks units back after orders; right-clicking an ally makes units Follow and guard them.', tipFi: 'Palaa kotiin [H] palauttaa joukot käskyn jälkeen; oman joukon oikea klikkaus käskee seuraamaan ja vartioimaan sitä.' },
        );

      case 'messengers_minicommander': {
        const mainB = this.ownBuilding('main');
        const hasMsg = this.countOwn('messenger') >= 1;
        const hasMini = this.countOwn('minicommander') >= 1;
        // Pelaajan oman tiedon mukaan: joukko, jolle käsky ei enää mene suoraan perille.
        const farUnit = [...(p0.belief?.ghosts.values() ?? [])].find((u) => !u.live && !u.lost && !u.thrall && u.kind !== 'messenger');
        const spot = !(hasMsg && hasMini)
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 5.0, key: 'train' }
          : { at: farUnit ? vec(farUnit) : FAR_POST, radius: 5.0, key: farUnit ? 'courier' : 'far' };
        return make(
          4,
          'Command radius, Messengers & Commander',
          'Käskyalue, viestinviejät ja komentaja',
          'Inside the dashed circle around your King or buildings, units obey immediately. Distant orders are carried by a Messenger! Train both a Messenger and a Commander (who carries their own command radius) at your Fortress. Then march a soldier across the bridge until it leaves your light, and give it a new order or Check status [C]: watch the Messenger set off!',
          'Katkoviivakehän sisällä kuninkaan tai rakennusten lähellä joukot tottelevat heti. Kauas käskyn vie Viestinviejä! Kouluta Linnoituksessa sekä Viestinviejä että Komentaja (jolla on oma liikkuva käskyalue). Marssita sitten sotilas sillan yli, kunnes se on poissa valostasi, ja anna sille uusi käsky tai Kysy tilanne [C]: viestinviejä lähtee matkaan!',
          [
            { id: 'msg', done: hasMsg, labelEn: 'Train a Messenger at the Fortress', labelFi: 'Kouluta viestinviejä Linnoituksessa' },
            { id: 'mini', done: hasMini, labelEn: 'Train a Commander at the Fortress', labelFi: 'Kouluta komentaja Linnoituksessa' },
            { id: 'far', done: this.messengerDispatched || farUnit !== undefined, labelEn: 'Send a soldier across the bridge, out of your light', labelFi: 'Lähetä sotilas sillan yli pois valostasi' },
            { id: 'dispatch', done: this.messengerDispatched, labelEn: 'Send an order or Check status [C] to a distant unit', labelFi: 'Lähetä käsky tai Kysy tilanne [C] kaukaiselle joukolle' },
          ],
          spot,
        );
      }

      case 'build_sorcerer': {
        const sanctum = this.ownBuilding('manaFountain');
        const hasSanctum = this.hasDone('manaFountain');
        const pupilAlive = this.countOwn('apprentice') >= 1;
        const hasSorc = this.countOwn('sorcerer') >= 1 && !pupilAlive;
        const trains = !pupilAlive; // oppilas on kuollut, joten koulutettu velho riittää
        return make(
          5,
          'Magical Sanctum & the apprentice’s promotion',
          'Taian pyhäkkö ja oppilaan ylennys',
          trains
            ? 'Select a worker, open the Tech tab [X], and build a Magical Sanctum. Each player gets only one Sorcerer’s apprentice in the whole match, and yours is gone. Click the finished Sanctum and train a Sorcerer instead. Mana returns quickly within 6 tiles of a Sanctum.'
            : 'Select a worker, open the Tech tab [X], and build a Magical Sanctum. Then click the Sanctum and press Promote [P]: your apprentice walks inside and comes out as a full Sorcerer. Promotion costs less than training a new Sorcerer. You get only one apprentice in the whole match, so keep it alive! Mana returns quickly within 6 tiles of a Sanctum.',
          trains
            ? 'Valitse työläinen, avaa Kehitys-välilehti [X] ja rakenna Taian pyhäkkö. Velhon oppilaita saa vain yhden koko ottelussa, ja sinun oppilaasi on poissa. Klikkaa valmista pyhäkköä ja kouluta sen sijaan Velho. Mana palautuu nopeasti 6 ruudun säteellä pyhäköstä.'
            : 'Valitse työläinen, avaa Kehitys-välilehti [X] ja rakenna Taian pyhäkkö. Klikkaa sitten pyhäkköä ja paina Ylennä [P]: oppilas kävelee sisään ja tulee ulos täytenä velhona. Ylennys on halvempi kuin uuden velhon koulutus. Oppilaita saa vain yhden koko ottelussa, joten pidä se elossa! Mana palautuu nopeasti 6 ruudun säteellä pyhäköstä.',
          [
            { id: 'sanctum', done: hasSanctum, labelEn: 'Build a Magical Sanctum (Tech tab [X])', labelFi: 'Rakenna taian pyhäkkö (Kehitys-välilehti [X])' },
            trains
              ? { id: 'sorcerer', done: hasSorc, labelEn: 'Train a Sorcerer', labelFi: 'Kouluta velho' }
              : { id: 'promote', done: hasSorc, labelEn: 'Promote the apprentice to a Sorcerer [P]', labelFi: 'Ylennä oppilas velhoksi [P]' },
          ],
          { at: sanctum ? centreOf(sanctum) : SANCTUM_SPOT, radius: 5.0, key: hasSanctum ? 'sorc' : 'sanctum' },
          {
            tipEn: 'More Sorcerers can be trained at the Sanctum, but never more apprentices.',
            tipFi: 'Lisää velhoja voi kouluttaa pyhäkössä, mutta uusia oppilaita ei saa.',
          },
        );
      }

      case 'practice_spells': {
        const dummy = this.dummyIds.map((id) => w.byId.get(id)).find((u) => u && !u.dead);
        const sorc = this.firstUnitOf('sorcerer');
        const hurt = w.byId.get(this.healTargetId);
        const spot = !this.castStealth
          ? { at: sorc ? vec(sorc) : SANCTUM_SPOT, radius: 5.0, key: 'stealth' }
          : !this.castHeal
            ? { at: hurt && !hurt.dead ? vec(hurt) : sorc ? vec(sorc) : SANCTUM_SPOT, radius: 5.0, key: 'heal' }
            : { at: dummy ? vec(dummy) : BRIDGE_EAST, radius: 5.5, key: 'fireball' };
        return make(
          5,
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
          { tipEn: 'Machines (such as Catapults) and Decoys cannot be healed — repair machines with workers.', tipFi: 'Koneita (kuten katapulttia) ja valejoukkoja ei voi parantaa — korjaa koneet työläisillä.' },
        );
      }

      case 'sorcerer_control': {
        const foe = this.dummyIds.map((fid) => w.byId.get(fid)).find((u) => u && !u.dead);
        const ms = w.byId.get(this.enemyMessengerId), coming = this.carrying(ms);
        const sorc = this.firstUnitOf('sorcerer');
        const autoOn = this.autoCaught || this.autoSorcerer() !== undefined;
        const spot = !this.thrallOrdered
          ? { at: foe ? vec(foe) : BRIDGE_EAST, radius: 5.0, key: 'control-soldier' }
          : coming
            ? { at: vec(ms), radius: 5.0, key: 'control-messenger' }
            : { at: sorc ? vec(sorc) : SANCTUM_SPOT, radius: 5.0, key: 'control-auto' };
        return make(
          5,
          'The Sorcerer’s Mind Control',
          'Velhon mielenhallinta',
          'An apprentice controls only those who carry information. A Sorcerer can also take over combat units!\n1) Cast Mind Control [I] on an enemy guard at the eastern end of the bridge (75 mana, lasts 25 seconds). Select the guard and give it an order, for example move it to your side.\n2) Right-click the Mind Control button to turn on automatic control. The next enemy Messenger that comes close is then caught by itself and waits for you.',
          'Oppilas hallitsee vain niitä, jotka kuljettavat tietoa. Velho voi ottaa hallintaan myös taistelujoukkoja!\n1) Loitsi Mielenhallinta [I] vihollisvartijaan sillan itäpäässä (75 manaa, kestää 25 sekuntia). Valitse vartija ja anna sille käsky, esimerkiksi siirrä se omalle puolellesi.\n2) Klikkaa Mielenhallinnan painiketta hiiren oikealla napilla, niin automaattihallinta menee päälle. Seuraava lähelle tuleva vihollisen viestinviejä jää silloin kiinni itsestään ja odottaa sinua.',
          [
            { id: 'soldier', done: this.controlledSoldier || this.thrallOrdered, labelEn: 'Mind Control [I] an enemy combat unit', labelFi: 'Ota vihollisen taistelujoukko mielenhallintaan [I]' },
            { id: 'order', done: this.thrallOrdered, labelEn: 'Give the controlled unit an order', labelFi: 'Käske hallittua joukkoa' },
            { id: 'auto', done: autoOn, labelEn: 'Turn on automatic control (right-click Mind Control)', labelFi: 'Kytke automaattihallinta (oikea nappi Mielenhallinnan painikkeeseen)' },
            { id: 'caught', done: this.autoCaught, labelEn: 'Let the Sorcerer catch the next enemy Messenger', labelFi: 'Anna velhon napata seuraava vihollisen viestinviejä' },
          ],
          spot,
          this.messengerBlocked && !this.autoCaught ? {
            tipEn: 'The Messenger turned back before the Sorcerer could reach it. Move the Sorcerer next to the bridge: a wall or gate on the road stops the Messenger there.',
            tipFi: 'Viestinviejä kääntyi takaisin, ennen kuin velho ylsi siihen. Siirrä velho aivan sillan viereen: tiellä oleva muuri tai portti pysäyttää viestinviejän sinne.',
          } : {
            tipEn: 'Automatic control needs 55 mana and always leaves 30, enough to forge what the prey carries. It catches only those who carry information, never combat units.',
            tipFi: 'Automaattihallinta vaatii 55 manaa ja jättää aina 30, joten mana riittää saaliin viestin väärentämiseen. Se nappaa vain tiedon kuljettajia, ei taistelujoukkoja.',
          },
        );
      }

      case 'castle_workshop_catapult_decoy': {
        const mainB = this.ownBuilding('main');
        const ws = this.ownBuilding('workshop');
        const castleDone = this.hasMainTier(3);
        const wsDone = this.hasDone('workshop');
        const spot = !castleDone
          ? { at: mainB ? centreOf(mainB) : MAIN_SPOT, radius: 5.0, key: 'castle' }
          : !wsDone
            ? { at: SANCTUM_SPOT, radius: 5.5, key: 'workshop' }
            : !this.decoyChangedLooks
              ? { at: ws ? centreOf(ws) : SANCTUM_SPOT, radius: 5.0, key: 'decoy' }
              : { at: CATAPULT_TREES, radius: 5.0, key: 'trees' };
        return make(
          6,
          'Castle, Workshop, Decoys & Catapults',
          'Linna, työpaja, valejoukot ja katapultit',
          'Upgrade your Fortress to a Castle (it shoots arrows and unlocks Cannon Towers & Workshop!). Build a Workshop (Tech tab [X]), train a Decoy and a Catapult:\n• Select the Decoy and change its disguise so enemies see a fake threat.\n• Select the Catapult, press Attack ground [G], and bombard the spotlighted trees (3 hits clear a tree!).',
          'Päivitä Linnoitus Linnaksi (se ampuu nuolia ja avaa tykkitornit sekä työpajan!). Rakenna Työpaja (Kehitys-välilehti [X]) ja kouluta Valejoukko sekä Katapultti:\n• Valitse valejoukko ja vaihda sen ulkoasua paneelista.\n• Valitse katapultti, paina Ammu kohtaan [G] ja pommita valaistuja puita (3 osumaa kaataa puun!).',
          [
            { id: 'castle', done: castleDone, labelEn: 'Upgrade Fortress to Castle', labelFi: 'Päivitä Linnoitus Linnaksi' },
            { id: 'workshop', done: wsDone, labelEn: 'Build a Workshop (Tech tab [X])', labelFi: 'Rakenna työpaja (Kehitys-välilehti [X])' },
            { id: 'decoy', done: this.decoyChangedLooks, labelEn: 'Train a Decoy and change its disguise', labelFi: 'Kouluta valejoukko ja vaihda sen ulkoasu' },
            { id: 'catapult', done: this.catapultClearedTree, labelEn: 'Clear a tree with Catapult Attack ground [G]', labelFi: 'Raivaa puu katapultin Ammu kohtaan [G] -käskyllä' },
          ],
          spot,
          { tipEn: 'You can also click your Archer Tower to upgrade it into a Cannon Tower!', tipFi: 'Voit myös klikata jousitornia ja päivittää sen tykkitorniksi!' },
        );
      }

      case 'climate_lesson':
        return make(
          6,
          'Night, Seasons & Frozen Rivers',
          'Yö, vuodenajat ja jäätyvät joet',
          'Winter night has fallen! Watch the top bar: Night shrinks sight (−25%) and command radius (−10%). Autumn fog also lowers sight. In Winter, rivers freeze into crossable ice (except whirlpools!) and units leave footprints in the snow — even invisible ones! In Spring, a thaw warning flashes before ice melts (units left on ice drown!) and mud slows marching. March a unit across the frozen northern crossing to dry land to test it!',
          'Talviyö on laskeutunut! Katso yläpalkkia: yö pienentää näköetäisyyttä (−25 %) ja käskyaluetta (−10 %). Syksyn sumu heikentää myös näkyvyyttä. Talvella joet jäätyvät ylitettäviksi (paitsi pyörteet!) ja joukot jättävät lumeen jälkiä — myös näkymättömät! Keväällä sulamisvaroitus varoittaa ennen kuin jää sulaa (jäälle jääneet hukkuvat!), ja muta hidastaa kulkua. Kokeile marssia joukolla pohjoisen jääylityksen yli kuivalle maalle!',
          [
            { id: 'ice', done: this.touchedIce, labelEn: 'Step onto the frozen northern river crossing', labelFi: 'Marssi pohjoiselle jääylitykselle' },
            { id: 'shore', done: this.crossedIce, labelEn: 'Cross to the other bank so no units remain on ice', labelFi: 'Ylitä joki vastarannalle, jotta kukaan ei jää jäälle' },
          ],
          this.touchedIce
            ? { at: ICE_CROSSING_EAST, radius: 5.5, key: 'winter-shore' }
            : { at: ICE_CROSSING, radius: 6.5, key: 'winter-ice' },
          { canContinue: true, tipEn: 'The ice holds any number of units, but it melts in Spring — get off it in time!', tipFi: 'Jää kestää kuinka monta joukkoa tahansa, mutta se sulaa keväällä — poistu siitä ajoissa!' },
        );

      case 'final_battle':
        return make(
          6,
          'Final Battle: Slay the Enemy King!',
          'Lopputaistelu: surmaa vihollisen kuningas!',
          'You have mastered the basics! Gather your army, Catapult, Commander and Sorcerer, cross the river, storm the enemy fortress in the northeast, and defeat the Enemy King to win! Afterward, click "Show true map" to inspect your match forgeries.',
          'Osaat nyt pelin perusteet! Kokoa armeijasi, katapultti, komentaja ja velho, ylitä joki, valtaa koillinen vihollislinnoitus ja surmaa vihollisen kuningas voittaaksesi! Lopuksi voit katsoa "Näytä oikea kartta" -napista kaikki väärennöksesi.',
          [{ id: 'king', done: w.players[1]!.king.dead, labelEn: 'Defeat the Enemy King in the northeast fortress', labelFi: 'Surmaa vihollisen kuningas koillisessa linnoituksessa' }],
          { at: ENEMY_BASE, radius: 8.0, key: 'finale' },
        );
    }
  }
}
