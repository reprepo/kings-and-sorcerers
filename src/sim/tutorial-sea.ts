// Saaristotutoriaalin ohjaaja: 16 vaihetta neljässä luvussa (SAARISTOTUTORIAALI.md). Opettaa meren, laivat, maihinnousun,
// ilmasodan ja talven jään käsin tehdyllä kartalla (tutorial-sea-map.ts). Vaiheet ovat tiedostoissa tutorial-sea-ch1..4.ts;
// täällä on alkutilanne, luvat, varojen täydennys, kuninkaiden suoja ja vaiheesta toiseen siirtyminen.
import { researchesOf } from './data';
import { createBelief, observeOwn, seeWorld } from './belief';
import { addBuilding, canPlaceOn, finishBuilding } from './buildings';
import { drawDisc, emptyChart } from './chart';
import { initClimate, setTutorialClimate } from './climate';
import { Rng } from './rng';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { ALL_COMMANDS, makePermissions } from './tutorial-kit';
import { chapterOne } from './tutorial-sea-ch1';
import { chapterTwo } from './tutorial-sea-ch2';
import { chapterThree, placeOutpost } from './tutorial-sea-ch3';
import { chapterFour, placeFoeFort } from './tutorial-sea-ch4';
import { SEA_FINALE, SEA_STEPS, SeaKit, seaStep, type SeaStepId } from './tutorial-sea-kit';
import { ENEMY_BASE, ISLANDS, PLAYER_BASE, buildSeaMap } from './tutorial-sea-map';
import { StepDirector } from './tutorial-steps';
import {
  TPS, type BuildingKind, type Faction, type ProductKind, type ResearchKind, type SpellKind, type TutorialPermissions, type UnitKind, type Vec,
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
    'fortress', 'cannonTower', 'weapons', 'armor', 'siege', 'bows', 'arrows',
  ];
  if (faction === 'brute') p.push('giant'); else p.push('spy', 'mole');
  const s: SpellKind[] = ['cloak', 'heal', 'fireball', 'mindControl'];
  const from = (id: Parameters<typeof seaStep>[0]): boolean => step >= seaStep(id);

  if (from('shipyard')) b.push('shipyard');
  if (from('transport')) p.push('transportShip');
  if (from('convoy')) p.push('fighterShip');
  if (from('special_ship')) {
    p.push('scoutShip');
    b.push('knowledgeTower');
    if (faction === 'brute') p.push('explosives', 'fireShip'); else p.push('diving', 'submarine');
  }
  if (from('air_defense')) p.push('rocketTower', 'antiAirShip');
  if (from('air_complex')) {
    b.push('airComplex');
    p.push('fighter', 'bomber');
    if (faction === 'noble') p.push('explosives'); // Brute on kehittänyt ne jo tulilaivaa varten
    p.push(faction === 'brute' ? 'flyingWagon' : 'griffinRider');
  }
  if (from('island_capture')) p.push('airTransport', 'scoutPlane');
  if (from('bombardment')) p.push('heavyShips', 'battleship', 'flagship', 'minelayer', 'castle');
  if (from('final_battle')) b.push('futuristicTech');
  return makePermissions(b, p, s, ALL_COMMANDS);
}

/** Nämä pelaaja kehittää itse viisaiden tornissa, jonka Erikoisjoukot jo opetti. Muut ovat valmiina alusta asti. */
const TAUGHT: ReadonlySet<ResearchKind> = new Set<ResearchKind>(['explosives', 'diving', 'heavyShips']);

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
  p0.research = researchesOf(faction, 'archipelago').filter((k) => !TAUGHT.has(k));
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

export class SeaDirector extends StepDirector<SeaKit, SeaStepId> {
  constructor(w: World, faction: Faction) {
    super(w, faction, (perms) => new SeaKit(w, faction, perms), {
      ids: SEA_STEPS, permissions: seaPermissions,
      chapters: [chapterOne, chapterTwo, chapterThree, chapterFour].map((make, i) => ({ ...CHAPTERS[i]!, steps: make(faction) })),
    });
  }
  protected override before(): void { this.kit.noteLandings(); } // maihin lasketut voi valita heti myös yhteyden ulkopuolella
  protected override after(): void { if (this.w.tick % TPS === 0) this.kit.recallMessengers(); }
}
