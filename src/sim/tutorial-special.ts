// Erikoisjoukkotutoriaalin ohjaaja: 12 vaihetta neljässä luvussa (ERIKOISJOUKKOTUTORIAALI.md). Yksi yhtenäinen piiritys käsin tehdyllä
// kartalla (tutorial-special-map.ts): jokainen joukko ratkaisee yhden esteen. Täällä ovat alkutilanne ja luvat.
import { createBelief } from './belief';
import { addBuilding, canPlaceOn, finishBuilding } from './buildings';
import { drawDisc, emptyChart } from './chart';
import { initClimate, setTutorialClimate } from './climate';
import { Rng } from './rng';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { ALL_COMMANDS, makePermissions } from './tutorial-kit';
import { chapterOne } from './tutorial-special-ch1';
import { chapterTwo } from './tutorial-special-ch2';
import { chapterThree } from './tutorial-special-ch3';
import { chapterFour } from './tutorial-special-ch4';
import { FoeArmy } from './tutorial-special-foe';
import { SPECIAL_FINALE, SPECIAL_STEPS, SpecialKit, ownKinds, specialStep, type SpecialStepId } from './tutorial-special-kit';
import { BRIDGE_WEST, ENEMY_BASE, FORT_SPOT, PLAYER_BASE, VANGUARD, buildSpecialMap } from './tutorial-special-map';
import { StepDirector } from './tutorial-steps';
import type { BuildingKind, Faction, ProductKind, SpellKind, TutorialCommandKey, TutorialPermissions, UnitKind, Vec } from './types';
import { addUnit, createWorld, type World } from './world';

export const SPECIAL_SEED = 'TUTORIAL-SPECIAL';
export const SPECIAL_STEP_COUNT = SPECIAL_STEPS.length;
export { SPECIAL_FINALE, SPECIAL_STEPS, specialStep };

const CHAPTERS: readonly { en: string; fi: string }[] = [
  { en: 'To the River', fi: 'Joelle' },
  { en: 'Night & Magic', fi: 'Yö ja taika' },
  { en: 'The Breach', fi: 'Murto' },
  { en: 'The Finale', fi: 'Loppu' },
];

/** Näistä jokainen avautuu vasta omassa vaiheessaan; miinoja ei ole lainkaan. */
const LATER: ReadonlySet<TutorialCommandKey> = new Set(['shieldWall', 'burrow', 'land', 'trap', 'mine']);

/** Kumulatiiviset luvat. Perusteissa opetetut asiat ovat auki alusta asti, erikoisjoukot ja niiden rakennukset omissa vaiheissaan. */
export function specialPermissions(step: number, faction: Faction): TutorialPermissions {
  const b: BuildingKind[] = ['main', 'farm', 'lumberMill', 'barracks', 'scoutTower', 'archerTower', 'wall', 'gate'];
  const p: ProductKind[] = ['worker', 'messenger', 'minicommander', 'scout', 'swordsman', 'spearman', 'archer', 'fortress', 'pigeon'];
  const s: SpellKind[] = ['cloak', 'heal', 'fireball', 'mindControl'];
  const c: TutorialCommandKey[] = ALL_COMMANDS.filter((k) => !LATER.has(k));
  const from = (id: SpecialStepId): boolean => step >= specialStep(id);
  const own = ownKinds(faction), brute = faction === 'brute';

  if (from('knowledge')) { b.push('blacksmith', 'knowledgeTower'); p.push('weapons', 'armor', 'siege', 'bows', 'arrows', 'beasts'); }
  if (from('centaur')) { b.push('stable'); p.push('cavalry', 'centaur'); }
  if (from('shield')) { p.push('shieldBearer'); c.push('shieldWall'); }
  if (from('night_raid')) p.push(own.raider);
  if (from('magic_one')) {
    b.push('manaFountain');
    p.push('forbiddenMagic', 'sorcerer', own.mage);
    if (brute) s.push('raiseDead'); else s.push('iceBridge', 'fog');
  }
  if (from('magic_two')) { if (brute) s.push('corpseBlast', 'deadMemory'); else s.push('mud', 'headwind', 'lightning'); }
  if (from('castle_attack')) {
    b.push('workshop');
    p.push('castle', 'cannonTower', 'catapult', 'decoy', own.breaker);
    if (brute) p.push('explosives');
    c.push(brute ? 'trap' : 'burrow');
  }
  if (from('air_strike')) {
    b.push('airComplex');
    p.push(own.flyer);
    if (!brute) c.push('land');
  }
  if (from('final_battle')) { b.push('futuristicTech'); p.push('fighter', 'bomber', 'airTransport', 'scoutPlane', 'rocketTower'); if (!brute) p.push('explosives'); } // pommittaja vaatii räjähteet
  return makePermissions(b, p, s, c);
}

/** Alkutilanteen rakennukset: vasen yläruutu. */
const START_BUILDINGS: readonly [BuildingKind, number, number][] = [
  ['fortress', FORT_SPOT.x, FORT_SPOT.y], ['barracks', 21, 49], ['lumberMill', 16, 36], ['archerTower', 30, 44],
  ['farm', 11, 59], ['farm', 14, 59], ['farm', 17, 59], ['farm', 20, 59],
  ['farm', 11, 62], ['farm', 14, 62], ['farm', 17, 62],
];
const START_UNITS: readonly [UnitKind, Vec][] = [
  ...[[11.5, 43.5], [11.5, 45.5], [11.5, 47.5], [11.5, 49.5], [11.5, 51.5], [11.5, 53.5]].map(([x, y]): [UnitKind, Vec] => ['worker', { x: x!, y: y! }]),
  ['swordsman', { x: 29.5, y: 47.5 }], ['swordsman', { x: 29.5, y: 49.5 }], ['swordsman', { x: 29.5, y: 51.5 }],
  ['spearman', { x: 28.5, y: 48.5 }], ['spearman', { x: 28.5, y: 50.5 }],
  ['archer', { x: 27.5, y: 47.5 }], ['archer', { x: 27.5, y: 49.5 }], ['archer', { x: 27.5, y: 51.5 }],
  ['sorcerer', { x: 26.5, y: 49.5 }], ['minicommander', { x: 26.5, y: 46.5 }], ['messenger', { x: 18.5, y: 51.5 }],
];
/** Joen itäpuolella saarroksissa oleva etujoukko. */
const VANGUARD_UNITS: readonly UnitKind[] = ['swordsman', 'swordsman', 'archer', 'archer'];

/** Luo tutoriaalin maailman ja ohjaajan. startStep = vaihe, josta aloitetaan (aiemmat ohitetaan valmiiksi tehtyinä). */
export function createSpecialDirector(faction: Faction = 'brute', startStep = 0): { scenario: Scenario; director: SpecialDirector } {
  const map = buildSpecialMap();
  const w = createWorld(
    map.terrain,
    [
      { faction, team: 0, control: 'seat', base: PLAYER_BASE },
      { faction: faction === 'brute' ? 'noble' : 'brute', team: 1, control: 'script', base: ENEMY_BASE },
    ],
    map.mines, new Rng(`${SPECIAL_SEED}/ottelu`), [], false,
    { seasons: false, dayNight: false, startSeason: 'summer', startNight: false, climatePace: 'normal' },
  );
  const p0 = w.players[0]!, p1 = w.players[1]!;
  p0.gold = 900;
  p0.wood = 600;
  for (const [kind, x, y] of START_BUILDINGS) {
    if (canPlaceOn(w.ground[0]!, kind, { x, y }, 'classic') !== 'ok') throw new Error(`Erikoisjoukkotutoriaali: ${kind} ei mahdu kohtaan ${x}, ${y}`);
    finishBuilding(w, addBuilding(w, 0, kind, x, y));
  }
  const chart = emptyChart(w.mapSize);
  drawDisc(chart, w.ground[0]!, PLAYER_BASE.x, PLAYER_BASE.y, 23, 0);
  drawDisc(chart, w.ground[0]!, BRIDGE_WEST.x + 4, BRIDGE_WEST.y, 9, 0); // oma ranta, silta ja sillan itäpää
  drawDisc(chart, w.ground[0]!, VANGUARD.x - 3, VANGUARD.y - 5, 11, 0);  // etujoukon kulkema maasto
  p0.king = addUnit(w, 0, 'commander', PLAYER_BASE, chart.terrain.slice());
  for (const [kind, at] of START_UNITS) addUnit(w, 0, kind, at, chart.terrain.slice());
  p0.belief = createBelief(0, chart);

  const director = new SpecialDirector(w, faction), { kit } = director;
  VANGUARD_UNITS.forEach((kind) => kit.giveUnit(kind, VANGUARD));
  p1.king = kit.army.place();
  w.news = [];
  initClimate(w);
  setTutorialClimate(w, 'summer', false, { announce: false });
  kit.syncBelief();
  updateRoutes(w, p0.belief);
  director.start(startStep);
  return { scenario: { world: w, scripts: [], envoys: [], guard: () => director.guard() }, director };
}

export class SpecialDirector extends StepDirector<SpecialKit, SpecialStepId> {
  constructor(w: World, faction: Faction) {
    super(w, faction, (perms) => new SpecialKit(w, faction, perms), {
      ids: SPECIAL_STEPS, permissions: specialPermissions, deadly: ['castle_attack'],
      chapters: [chapterOne, chapterTwo, chapterThree, chapterFour].map((make, i) => ({ ...CHAPTERS[i]!, steps: make(faction) })),
    });
    this.kit.army = new FoeArmy(this.kit);
  }
  protected override after(): void { this.kit.army.tick(); }
}
