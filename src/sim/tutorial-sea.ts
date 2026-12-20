// Saaristotutoriaalin ohjaaja: 16 vaihetta neljässä luvussa (SAARISTOTUTORIAALI.md). Opettaa meren, laivat, maihinnousun,
// ilmasodan ja talven jään käsin tehdyllä kartalla (tutorial-sea-map.ts). Vaiheet ovat tiedostoissa tutorial-sea-ch1..4.ts;
// täällä on alkutilanne, luvat, varojen täydennys, kuninkaiden suoja ja vaiheesta toiseen siirtyminen.
import { autoUnlocked, canPromoteIn, researchesOf } from './data';
import { createBelief, observeOwn, seeWorld } from './belief';
import { addBuilding, canPlaceOn, finishBuilding } from './buildings';
import { drawDisc, emptyChart } from './chart';
import { initClimate, setTutorialClimate } from './climate';
import { Rng } from './rng';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { ALL_COMMANDS, makePermissions, speedUpWork } from './tutorial-kit';
import { chapterOne } from './tutorial-sea-ch1';
import { chapterTwo } from './tutorial-sea-ch2';
import { chapterThree, placeOutpost } from './tutorial-sea-ch3';
import { chapterFour, placeFoeFort } from './tutorial-sea-ch4';
import { SEA_FINALE, SEA_STEPS, SeaKit, seaStep, type SeaStep } from './tutorial-sea-kit';
import { ENEMY_BASE, ISLANDS, PLAYER_BASE, buildSeaMap } from './tutorial-sea-map';
import {
  TPS, type BuildingKind, type CommandSpec, type Faction, type Letter, type ProductKind, type SpellKind, type TutorialPermissions, type TutorialState,
  type TutorialUiEvent, type UnitKind, type Vec,
} from './types';
import { addUnit, createWorld, type World } from './world';

export const SEA_SEED = 'TUTORIAL-SEA';
export const SEA_STEP_COUNT = SEA_STEPS.length;
export { SEA_FINALE, SEA_STEPS, seaStep };

const CHAPTERS: readonly { en: string; fi: string }[] = [
  { en: 'To Sea', fi: 'Merelle' },
  { en: 'Naval War', fi: 'Merisota' },
  { en: 'Air War', fi: 'Ilmasota' },
  { en: 'Winter & Finale', fi: 'Talvi ja loppu' },
];

/** Kumulatiiviset luvat. Perusteissa opetetut asiat ovat auki alusta asti, Saariston omat avautuvat omissa vaiheissaan. */
export function seaPermissions(step: number, faction: Faction): TutorialPermissions {
  const b: BuildingKind[] = [
    'main', 'farm', 'lumberMill', 'barracks', 'blacksmith', 'stable', 'manaFountain', 'workshop',
    'scoutTower', 'archerTower', 'wall', 'gate',
  ];
  const p: ProductKind[] = [
    'worker', 'messenger', 'minicommander', 'scout', 'swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'decoy', 'sorcerer',
    'fortress', 'cannonTower', 'weapons', 'armor',
  ];
  if (faction === 'brute') p.push('giant'); else p.push('spy', 'mole');
  const s: SpellKind[] = ['cloak', 'heal', 'fireball', 'mindControl'];
  const from = (id: Parameters<typeof seaStep>[0]): boolean => step >= seaStep(id);

  if (from('shipyard')) b.push('shipyard');
  if (from('transport')) p.push('transportShip');
  if (from('convoy')) p.push('fighterShip');
  if (from('special_ship')) p.push(faction === 'brute' ? 'fireShip' : 'submarine');
  if (from('air_defense')) p.push('rocketTower', 'antiAirShip');
  if (from('air_complex')) {
    b.push('airComplex');
    p.push('fighter', 'bomber');
    p.push(faction === 'brute' ? 'flyingWagon' : 'griffinRider');
  }
  if (from('island_capture')) p.push('airTransport');
  if (from('bombardment')) p.push('battleship', 'flagship', 'minelayer', 'castle');
  if (from('final_battle')) b.push('futuristicTech');
  return makePermissions(b, p, s, ALL_COMMANDS);
}

/** Alkutilanteen rakennukset: vasen yläruutu. */
const START_BUILDINGS: readonly [BuildingKind, number, number][] = [
  ['fortress', 23, 73], ['barracks', 28, 70], ['lumberMill', 18, 68], ['blacksmith', 29, 75], ['manaFountain', 22, 66],
  ['archerTower', 31, 65],
  ['farm', 17, 78], ['farm', 20, 78], ['farm', 23, 78], ['farm', 26, 78],
  ['farm', 18, 81], ['farm', 21, 81], ['farm', 24, 81], ['farm', 27, 81],
];
const START_UNITS: readonly [UnitKind, Vec][] = [
  ...[[17.5, 72.5], [17.5, 74.5], [17.5, 76.5], [19.5, 72.5], [19.5, 74.5], [19.5, 76.5]].map(([x, y]): [UnitKind, Vec] => ['worker', { x: x!, y: y! }]),
  ['swordsman', { x: 24.5, y: 63.5 }], ['swordsman', { x: 26.5, y: 63.5 }],
  ['spearman', { x: 25.5, y: 64.5 }], ['spearman', { x: 27.5, y: 64.5 }],
  ['archer', { x: 26.5, y: 65.5 }], ['archer', { x: 28.5, y: 65.5 }],
  ['sorcerer', { x: 25.5, y: 67.5 }], ['messenger', { x: 27.5, y: 76.5 }],
];

/** Luo saaristotutoriaalin maailman ja ohjaajan. startStep = vaihe, josta aloitetaan (aiemmat ohitetaan valmiiksi tehtyinä). */
export function createSeaDirector(faction: Faction = 'brute', startStep = 0): { scenario: Scenario; director: SeaDirector } {
  const map = buildSeaMap();
  const w = createWorld(
    map.terrain,
    [
      { faction, team: 0, control: 'seat', base: PLAYER_BASE },
      { faction: faction === 'brute' ? 'noble' : 'brute', team: 1, control: 'script', base: ENEMY_BASE },
    ],
    map.mines, new Rng(`${SEA_SEED}/ottelu`), [], false,
    { seasons: false, dayNight: false, startSeason: 'summer', startNight: false, climatePace: 'normal' }, undefined,
    { mapKind: 'archipelago', islands: map.islands },
  );
  const p0 = w.players[0]!, p1 = w.players[1]!;
  p0.research = researchesOf(faction, 'archipelago'); // tutoriaalissa ei ole oppiaineiden tornia: vaiheet avaavat joukot luvillaan
  p0.gold = 1200;
  p0.wood = 800;
  const raise = (kind: BuildingKind, x: number, y: number): void => {
    if (canPlaceOn(w.ground[0]!, kind, { x, y }, 'archipelago') !== 'ok') throw new Error(`Saaristotutoriaali: ${kind} ei mahdu kohtaan ${x}, ${y}`);
    finishBuilding(w, addBuilding(w, 0, kind, x, y));
  };
  for (const [kind, x, y] of START_BUILDINGS) raise(kind, x, y);
  const chart = emptyChart(w.mapSize);
  drawDisc(chart, w.ground[0]!, ISLANDS.home.at.x, ISLANDS.home.at.y, ISLANDS.home.r + 5, 0);
  p0.king = addUnit(w, 0, 'commander', PLAYER_BASE, chart.terrain.slice());
  for (const [kind, at] of START_UNITS) addUnit(w, 0, kind, at, chart.terrain.slice());
  p0.belief = createBelief(0, chart, 'archipelago');

  const director = new SeaDirector(w, faction);
  p1.king = placeFoeFort(director.kit);
  placeOutpost(director.kit);
  w.news = [];
  initClimate(w);
  setTutorialClimate(w, 'summer', false, { announce: false });
  observeOwn(w, p0.belief);
  seeWorld(w, p0.belief);
  updateRoutes(w, p0.belief);
  director.start(startStep);
  return { scenario: { world: w, scripts: [], envoys: [], guard: () => director.guard() }, director };
}

/** Varat, jotka pelaajalla on aina vähintään ennen lopputaistelua: vahingossa tyhjentynyt kassa ei jumita peliä. */
const FLOOR = { gold: 150, wood: 150 };

export class SeaDirector {
  readonly kit: SeaKit;
  private step = 0;
  private readonly steps: readonly { chapter: number; step: SeaStep }[];

  constructor(private readonly w: World, private readonly faction: Faction) {
    this.kit = new SeaKit(w, faction, () => this.perms());
    this.steps = [chapterOne, chapterTwo, chapterThree, chapterFour].flatMap((make, chapter) => make(faction).map((step) => ({ chapter, step })));
    if (this.steps.length !== SEA_STEPS.length || this.steps.some(({ step }, i) => step.id !== SEA_STEPS[i])) throw new Error('Saaristotutoriaalin vaiheet ovat väärässä järjestyksessä.');
  }

  get currentStep(): number { return this.step; }
  private get now(): SeaStep { return this.steps[this.step]!.step; }
  private perms(): TutorialPermissions { return seaPermissions(this.step, this.faction); }

  /** Aloittaa ensimmäisen vaiheen ja ohittaa vaiheet startStepiin asti. */
  start(startStep: number): void {
    this.now.enter?.(this.kit);
    while (this.step < Math.min(startStep, SEA_FINALE)) this.skip();
    this.provide();
    // Ohitettujen vaiheiden tapahtumat eivät kuulu ottelun lokiin.
    this.w.news = [];
    this.w.players[0]!.belief!.log = [];
  }

  /** Valvoo pelaajan käskyä ennen sen lähettämistä. */
  onCommand(spec: CommandSpec): boolean {
    const perms = this.perms();
    const locked = (s: Pick<CommandSpec, 'kind' | 'building' | 'spell'>): boolean =>
      (s.kind === 'promote' && !canPromoteIn(perms))
      || (s.kind === 'build' && s.building !== undefined && !perms.buildings.includes(s.building))
      || (s.kind === 'cast' && s.spell !== undefined && !perms.spells.includes(s.spell));
    if (spec.shieldWall !== undefined && !perms.commands.shieldWall) return false;
    if (locked(spec) || spec.then?.some((s) => locked(s)) || (spec.autocast && !autoUnlocked(perms, spec.autocast.spell))) return false;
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

  /** Juuri ennen kaatuneiden poistoa (Scenario.guard): kuninkaat eivät kuole ennen lopputaistelua. */
  guard(): void { if (this.step < SEA_FINALE) this.kit.guardKings(); }

  /** Jokaisen sim-askeleen jälkeen. */
  afterStep(): void {
    this.kit.stepTick++;
    speedUpWork(this.w);
    this.kit.noteLandings(); // maihin lasketut voi valita heti myös yhteyden ulkopuolella
    this.now.tick?.(this.kit);
    if (this.w.tick % 10 === 0) this.kit.keepFoesHome();
    if (this.w.tick % TPS === 0) this.kit.recallMessengers();
    this.provide();
    if (this.step < SEA_FINALE && this.now.done(this.kit)) this.advance();
  }

  private provide(): void {
    if (this.step >= SEA_FINALE) return; // lopputaistelussa varat tulevat kaivoksista
    const needs = this.now.needs?.(this.kit);
    if (needs) this.kit.provide(needs);
    const p = this.w.players[0]!;
    if (p.gold < FLOOR.gold) p.gold = FLOOR.gold;
    if (p.wood < FLOOR.wood) p.wood = FLOOR.wood;
  }

  private skip(): void {
    if (this.step >= SEA_FINALE) return;
    this.now.skip(this.kit);
    this.kit.syncBelief();
    this.advance();
  }

  private advance(): void {
    this.step++;
    this.kit.stepTick = 0;
    this.now.enter?.(this.kit);
    this.provide();
    this.kit.syncBelief();
  }

  state(): TutorialState {
    const { chapter, step } = this.steps[this.step]!, names = CHAPTERS[chapter]!;
    const card = step.card(this.kit);
    return {
      ...card,
      stepIndex: this.step, stepCount: SEA_STEP_COUNT, stepId: step.id,
      chapterIndex: chapter, chapterCount: CHAPTERS.length, chapterTitleEn: names.en, chapterTitleFi: names.fi,
      permissions: this.perms(),
      canContinue: card.canContinue ?? false, slowMoHint: card.slowMoHint ?? true,
    };
  }
}
