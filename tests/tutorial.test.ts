import { describe, expect, it } from 'vitest';
import { addBuilding, canPlaceOn, finishBuilding } from '../src/sim/buildings';
import { PROMOTION, canPromoteIn } from '../src/sim/data';
import { createTutorial } from '../src/sim/game';
import { stepScenario } from '../src/sim/sim';
import {
  BASIC_STEPS, basicStep, createTutorialDirector, permissionsForStep, STEP_FINALE, TUTORIAL_MAP_SIZE, TUTORIAL_STEP_COUNT, type BasicStepId,
} from '../src/sim/tutorial';
import { idx, T, type EnemyView, type Faction, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

const FACTIONS: readonly Faction[] = ['brute', 'noble'];
const SPECIALS: readonly ProductKind[] = [
  'giant', 'flyingWagon', 'spy', 'mole', 'powderCart', 'necromancer', 'weatherMage', 'griffinRider', 'pigeon', 'centaur', 'shieldBearer',
];
const FORT: Vec = { x: 51.5, y: 33.5 }; // vihollisen tornien edessä: sinne lähetetty aseeton kuolee

function stepMany(g: TutorialGame, ticks: number): void {
  for (let i = 0; i < ticks && !g.view().result; i++) g.step();
}
function until(g: TutorialGame, ok: () => boolean, ticks: number): void {
  for (let i = 0; i < ticks && !ok(); i++) g.step();
  expect(ok()).toBe(true);
}
const stepId = (g: TutorialGame): string => g.tutorialState().stepId;
const skip = (g: TutorialGame): void => { g.notifyTutorial('skip'); g.step(); };
/** Ohittaa vaiheet, kunnes pyydetty vaihe alkaa. */
function skipTo(g: TutorialGame, id: BasicStepId): void {
  while (g.tutorialState().stepIndex < basicStep(id)) skip(g);
  expect(stepId(g)).toBe(id);
}
const at = (id: BasicStepId, faction: Faction = 'brute'): TutorialGame => { const g = createTutorial(faction); skipTo(g, id); return g; };
const ownOf = (g: TutorialGame, kind: UnitKind): OwnView[] => g.view().own.filter((u) => u.kind === kind && !u.thrall);
const thrallOf = (g: TutorialGame, kind: UnitKind): OwnView | undefined => g.view().own.find((u) => u.kind === kind && u.thrall);
const foeOf = (g: TutorialGame, kind: UnitKind): EnemyView | undefined => g.view().enemies.find((u) => u.kind === kind);
const done = (g: TutorialGame, item: string): boolean | undefined => g.tutorialState().checklist.find((c) => c.id === item)?.done;
const move = (g: TutorialGame, id: number, to: Vec): void => g.command({ unitIds: [id], kind: 'move', points: [to] });

/** Kaappaa vihollisen viestintuojan heti, kun pelaaja näkee sen, ja palauttaa kaapatun. */
function catchCarrier(g: TutorialGame, kind: 'messenger' | 'scout', pupil = ownOf(g, 'apprentice')[0]!.id): OwnView {
  until(g, () => foeOf(g, kind) !== undefined, 1200);
  g.command({ unitIds: [pupil], kind: 'cast', spell: 'mindControl', targetId: foeOf(g, kind)!.id, points: [] });
  until(g, () => thrallOf(g, kind) !== undefined, 500);
  return thrallOf(g, kind)!;
}

describe('Basics tutorial', () => {
  it('starts at step 0 with strict progressive locks', () => {
    const g = createTutorial('brute');
    const st = g.tutorialState();
    expect(st.stepIndex).toBe(0);
    expect(st.stepCount).toBe(19);
    expect(TUTORIAL_STEP_COUNT).toBe(19);
    expect(st.permissions.commands.move).toBe(true);
    expect(st.permissions.commands.attack).toBe(false);
    expect(st.permissions.commands.gather).toBe(false);
    expect(st.permissions.commands.formation).toBe(false);
    expect(st.permissions.commands.burrow).toBe(false);
    expect(st.permissions.buildings).toEqual([]);
    expect(st.permissions.products).toEqual([]);
    expect(st.permissions.spells).toEqual([]);
  });

  it.each(FACTIONS)('%s: no step unlocks or mentions faction units, and permissions only grow', (faction) => {
    const g = createTutorial(faction);
    let before = permissionsForStep(0, faction);
    for (let s = 0; s < TUTORIAL_STEP_COUNT; s++) {
      const p = permissionsForStep(s, faction);
      for (const sp of SPECIALS) expect(p.products).not.toContain(sp);
      for (const b of ['airComplex', 'shipyard']) expect(p.buildings).not.toContain(b);
      for (const c of ['burrow', 'trap', 'land', 'pigeon', 'shieldWall'] as const) expect(p.commands[c]).toBe(false);
      for (const k of ['buildings', 'products', 'spells'] as const) expect(p[k]).toEqual(expect.arrayContaining([...before[k]]));
      before = p;
      const st = g.tutorialState();
      expect([st.stepIndex, st.stepId]).toEqual([s, BASIC_STEPS[s]]);
      expect(JSON.stringify(st)).not.toMatch(/giant|jätti|flying|lentävä|vakooja|\bspy\b|m\.o\.l\.e|griffin|griippi/i);
      if (s < TUTORIAL_STEP_COUNT - 1) skip(g);
    }
    expect(g.view().own.some((u) => (SPECIALS as readonly string[]).includes(u.kind))).toBe(false);
  });

  it('opens scouting, deception and promotion in their own steps', () => {
    const first = (ok: (p: ReturnType<typeof permissionsForStep>) => boolean): string => BASIC_STEPS.find((_, i) => ok(permissionsForStep(i)))!;
    expect(first((p) => p.commands.returnHome)).toBe('scout_explore');
    expect(first((p) => p.spells.includes('mindControl'))).toBe('deceive_messenger');
    expect(first((p) => p.commands.forgeLetter && p.commands.release)).toBe('deceive_messenger');
    expect(first((p) => p.commands.forgeSketch)).toBe('deceive_scout');
    expect(first((p) => p.products.includes('sorcerer'))).toBe('build_sorcerer');
    expect(first(canPromoteIn)).toBe('build_sorcerer');
  });

  it('teaches Invisibility, Heal and Fireball with the promoted Sorcerer', () => {
    const g = at('practice_spells', 'noble');
    g.step();
    expect(g.tutorialState().permissions.spells).toEqual(expect.arrayContaining(['cloak', 'heal', 'fireball']));
    expect(g.tutorialState().checklist.map((c) => c.id)).toEqual(['stealth', 'heal', 'fireball']);
    // Haavoittunut sotilas on valmiina parannettavaksi
    expect(g.view().own.some((u) => u.kind !== 'commander' && u.hp < u.maxHp)).toBe(true);

    const [sorc] = ownOf(g, 'sorcerer'), [ally] = ownOf(g, 'swordsman');
    g.command({ unitIds: [sorc!.id], kind: 'cast', spell: 'cloak', targetId: ally!.id, points: [] });
    g.command({ unitIds: [sorc!.id], kind: 'cast', spell: 'fireball', points: [{ x: 40.5, y: 40.5 }] });
    g.step();
    expect(stepId(g)).toBe('practice_spells'); // parannus puuttuu vielä
    g.command({ unitIds: [sorc!.id], kind: 'cast', spell: 'heal', targetId: ally!.id, points: [] });
    g.step();
    expect(stepId(g)).toBe('sorcerer_control');
  });

  it('provides complete bilingual fi + en text and valid in-bounds spotlights for every step', () => {
    const g = createTutorial('noble');
    for (let i = 0; i < TUTORIAL_STEP_COUNT; i++) {
      const st = g.tutorialState();
      expect(st.stepIndex).toBe(i);
      expect(st.titleEn.length).toBeGreaterThan(3);
      expect(st.titleFi.length).toBeGreaterThan(3);
      expect(st.bodyEn.length).toBeGreaterThan(10);
      expect(st.bodyFi.length).toBeGreaterThan(10);
      expect(st.chapterTitleEn.length).toBeGreaterThan(2);
      expect(st.chapterTitleFi.length).toBeGreaterThan(2);
      const texts = [
        st.titleEn, st.titleFi, st.bodyEn, st.bodyFi,
        st.chapterTitleEn, st.chapterTitleFi, st.tipEn ?? '', st.tipFi ?? '',
        ...st.checklist.flatMap((item) => [item.labelEn, item.labelFi]),
      ];
      for (const text of texts) {
        expect(text).not.toMatch(/mini.?commander|mini.?komentaja/i);
      }
      expect(st.checklist.length).toBeGreaterThan(0);
      for (const item of st.checklist) {
        expect(item.labelEn.length).toBeGreaterThan(2);
        expect(item.labelFi.length).toBeGreaterThan(2);
      }
      expect(st.spotlight).not.toBeNull();
      expect(st.spotlight!.at.x).toBeGreaterThan(0);
      expect(st.spotlight!.at.x).toBeLessThan(TUTORIAL_MAP_SIZE);
      expect(st.spotlight!.at.y).toBeGreaterThan(0);
      expect(st.spotlight!.at.y).toBeLessThan(TUTORIAL_MAP_SIZE);
      if (i < TUTORIAL_STEP_COUNT - 1) {
        g.notifyTutorial('skip');
        g.step();
      }
    }
  });

  it('keeps the enemy strictly passive before permission is granted', () => {
    const g = createTutorial('brute');
    const startHp = g.view().own[0]!.hp;
    stepMany(g, 800);
    const v = g.view();
    expect(v.result).toBeNull();
    expect(v.own[0]!.hp).toBe(startHp);
    expect(v.enemies.some((e) => e.x < 38)).toBe(false);
  });

  it.each(FACTIONS)('%s: plays the first five steps and the economy step with ordinary commands', (faction) => {
    const g = createTutorial(faction);
    const king = g.view().own[0]!;

    // 1: kuningas ja 2: päärakennus
    move(g, king.id, { x: 13.5, y: 41.5 });
    until(g, () => stepId(g) === 'build_main', 120);
    g.command({ unitIds: [king.id], kind: 'build', building: 'main', points: [{ x: 13, y: 40 }] });
    until(g, () => stepId(g) === 'scout_explore', 1000);

    // 3: scout ja oppilas saapuvat kuten ottelussa, ja piirros on tosi. Se ei vielä riitä tutkimiseen.
    expect(done(g, 'sketch')).toBe(false);
    until(g, () => ownOf(g, 'scout').length === 1 && ownOf(g, 'apprentice').length === 1, 300);
    until(g, () => done(g, 'sketch') === true, 600);
    expect(g.view().chart.terrain[idx(35, 41, TUTORIAL_MAP_SIZE)]).toBe(T.BRIDGE);
    expect(g.view().chart.terrain[idx(35, 21, TUTORIAL_MAP_SIZE)]).toBe(T.WATER);
    stepMany(g, 200);
    expect([stepId(g), done(g, 'cross'), done(g, 'chart')]).toEqual(['scout_explore', false, false]);
    const unknown = idx(47, 41, TUTORIAL_MAP_SIZE);
    expect(g.view().chart.terrain[unknown]).toBe(T.UNKNOWN);
    move(g, ownOf(g, 'scout')[0]!.id, { x: 42.5, y: 41.5 });
    until(g, () => done(g, 'cross') === true, 400);
    expect([stepId(g), done(g, 'chart')]).toEqual(['scout_explore', false]);
    until(g, () => stepId(g) === 'deceive_messenger', 500); // palaa kotiin itsestään
    expect(g.view().chart.terrain[unknown]).not.toBe(T.UNKNOWN);

    // 4: oppilaan 40 manaa riittää heti kaappaukseen ja käskyn väärentämiseen
    const messenger = catchCarrier(g, 'messenger');
    expect(g.openLetter(messenger.id)).toMatchObject({ kind: 'attack' });
    expect([stepId(g), done(g, 'capture'), done(g, 'forge')]).toEqual(['deceive_messenger', true, false]);
    expect(g.forgeSketch(messenger.id, [])).toBe('notPossible');
    expect(g.forgeLetter(messenger.id, { kind: 'stop', at: null })).toBe('ok');
    g.step();
    expect([stepId(g), done(g, 'forge'), done(g, 'release')]).toEqual(['deceive_messenger', true, false]);
    g.release(messenger.id);
    g.step();
    expect(stepId(g)).toBe('deceive_scout');

    // 5: mana palautuu nopeutettuna, ja piirroksessa on tukikohdan maasto
    const scout = catchCarrier(g, 'scout');
    const sketch = g.openSketch(scout.id)!, main = g.view().buildings.find((b) => b.kind === 'main')!;
    expect(sketch.terrain[idx(20, 42, TUTORIAL_MAP_SIZE)]).toBe(T.GRASS);
    expect(g.forgeSketch(scout.id, [{ type: 'addMark', kind: 'swordsman', x: 22.5, y: 42.5 }, { type: 'terrain', tile: idx(35, 41, TUTORIAL_MAP_SIZE), value: T.WATER }])).toBe('ok');
    g.release(scout.id);
    g.step();
    expect(stepId(g)).toBe('workers_economy');
    expect(ownOf(g, 'sorcerer')).toEqual([]);

    // 6: työläiset ja puu
    for (let i = 0; i < 2; i++) expect(g.train(main.id, 'worker')).toBe('ok');
    until(g, () => ownOf(g, 'worker').length >= 2, 350);
    g.command({ unitIds: [ownOf(g, 'worker')[0]!.id], kind: 'gather', points: [{ x: 16.5, y: 26.5 }] });
    until(g, () => stepId(g) === 'farm_barracks', 400);
    expect(g.view().result).toBeNull();
  });

  it('sends a new Messenger and a new Scout when they get past the base', () => {
    const g = at('deceive_messenger');
    for (const kind of ['messenger', 'scout'] as const) {
      until(g, () => foeOf(g, kind) !== undefined, 1200);
      const first = foeOf(g, kind)!.id;
      let seen = 0;
      until(g, () => { if (foeOf(g, kind)) seen++; return foeOf(g, kind) !== undefined && foeOf(g, kind)!.id !== first; }, 2400);
      expect(seen).toBeGreaterThan(8 * 20); // hidastaa tukikohdan kohdalla: oppilaalla on aikaa
      if (kind === 'messenger') skip(g);
    }
    expect(stepId(g)).toBe('deceive_scout');
  });

  it('gives replacements for a Scout and an apprentice lost in the first steps, but never two at once', () => {
    const g = at('scout_explore');
    stepMany(g, 400);
    const lost = ownOf(g, 'scout')[0]!.id, pupil = ownOf(g, 'apprentice')[0]!.id;
    move(g, lost, FORT);
    until(g, () => ownOf(g, 'scout').some((u) => u.id !== lost), 1200);
    expect(stepId(g)).toBe('scout_explore'); // kuollut ei tuonut piirrosta
    move(g, ownOf(g, 'scout').find((u) => u.id !== lost)!.id, { x: 42.5, y: 41.5 });
    until(g, () => stepId(g) === 'deceive_messenger', 900);

    move(g, pupil, FORT);
    until(g, () => ownOf(g, 'apprentice').some((u) => u.id !== pupil), 1500);
    stepMany(g, 100);
    expect(ownOf(g, 'apprentice').filter((u) => u.id !== pupil)).toHaveLength(1);
    catchCarrier(g, 'messenger', ownOf(g, 'apprentice').find((u) => u.id !== pupil)!.id);
  });

  it.each([[0], [1], [400]])('skipping steps 3–5 with %i steps between leaves one Scout and one apprentice', (wait) => {
    const g = createTutorial('noble');
    while (g.tutorialState().stepIndex < basicStep('workers_economy')) { g.notifyTutorial('skip'); stepMany(g, wait); }
    stepMany(g, 600);
    expect([ownOf(g, 'scout').length, ownOf(g, 'apprentice').length]).toEqual([1, 1]);
    const home = g.view().buildings.find((b) => b.kind === 'main')!;
    for (const u of [...ownOf(g, 'scout'), ...ownOf(g, 'apprentice')]) expect(Math.hypot(u.x - home.x - 1.5, u.y - home.y - 1.5)).toBeLessThan(9);
  });

  it('requires 2 farms and barracks and creates 2 farms when skipped', () => {
    const g = at('farm_barracks');

    const workers = g.view().own.filter((u) => u.kind === 'worker');
    expect(workers.length).toBeGreaterThanOrEqual(2);

    // 1 maatila + parakit eivät vielä riitä etenemiseen
    g.command({ unitIds: [workers[0]!.id], kind: 'build', building: 'farm', points: [{ x: 18, y: 45 }] });
    g.command({ unitIds: [workers[1]!.id], kind: 'build', building: 'barracks', points: [{ x: 21, y: 45 }] });
    stepMany(g, 500);
    expect(stepId(g)).toBe('farm_barracks');
    expect(g.tutorialState().checklist.find((c) => c.id === 'farm')?.done).toBe(false);
    expect(g.tutorialState().checklist.find((c) => c.id === 'barracks')?.done).toBe(true);

    // Toinen maatila vie seuraavaan vaiheeseen, ja ruokakapasiteetti on 26 (10 + 2×8)
    g.command({ unitIds: [workers[0]!.id], kind: 'build', building: 'farm', points: [{ x: 18, y: 48 }] });
    stepMany(g, 500);
    expect(stepId(g)).toBe('train_soldiers');
    expect(g.view().buildings.filter((b) => b.kind === 'farm' && b.progress >= 1)).toHaveLength(2);
    expect(g.view().resources.foodCap).toBe(26);

    // Myös ohitus luo 2 valmista maatilaa
    const g2 = at('train_soldiers', 'noble');
    expect(g2.view().buildings.filter((b) => b.kind === 'farm' && b.progress >= 1)).toHaveLength(2);
    expect(g2.view().resources.foodCap).toBe(26);
  });

  it('allows choosing any soldier type (e.g. spearmen instead of swordsmen)', () => {
    const g = at('train_soldiers', 'noble');
    const barracks = g.view().buildings.find((b) => b.kind === 'barracks')!;
    expect(g.train(barracks.id, 'spearman')).toBe('ok');
    expect(g.train(barracks.id, 'spearman')).toBe('ok');
    expect(g.train(barracks.id, 'spearman')).toBe('ok');
    stepMany(g, 500);
    expect(stepId(g)).toBe('upgrade_fortress_blacksmith');
  });

  it.each(['swordsman', 'spearman', 'archer'] as UnitKind[])(
    'always wins the scripted defense raid regardless of which soldier kind (%s) was trained',
    (kind) => {
      const g = at('train_soldiers');
      const bar = g.view().buildings.find((b) => b.kind === 'barracks')!;
      for (let i = 0; i < 3; i++) g.train(bar.id, kind as ProductKind);
      stepMany(g, 600);
      expect(stepId(g)).toBe('upgrade_fortress_blacksmith');
      skipTo(g, 'defend_and_repair'); // luo linnoituksen, pajan, jousitornin ja muurin

      // Siirretään sotilaat puolustuslinjalle sillan eteen
      const soldiers = g.view().own.filter((u) => u.kind === kind);
      expect(soldiers.length).toBeGreaterThanOrEqual(3);
      g.command({ unitIds: soldiers.map((u) => u.id), kind: 'attack', points: [{ x: 32.5, y: 41.5 }] });
      stepMany(g, 600);

      const st = g.tutorialState();
      // Kaikki hyökkääjät on torjuttu ja kuningas on elossa
      expect(g.view().result).toBeNull();
      expect(st.checklist.find((c) => c.id === 'defend')?.done).toBe(true);
    },
  );

  it.each(FACTIONS)('%s: promotes the apprentice in the Sanctum even when funds and food have run out', (faction) => {
    const g = at('build_sorcerer', faction);
    until(g, () => ownOf(g, 'apprentice').length === 1, 400); // nopeasti ohitettuna se on vielä kotimatkalla
    const [pupil] = ownOf(g, 'apprentice');
    expect(g.tutorialState().checklist.map((c) => c.id)).toEqual(['sanctum', 'promote']);
    expect(g.tutorialState().bodyFi).toMatch(/vain yhden koko ottelussa/);
    const worker = ownOf(g, 'worker')[0]!;
    g.command({ unitIds: [worker.id], kind: 'build', building: 'manaFountain', points: [{ x: 22, y: 36 }] });
    until(g, () => done(g, 'sanctum') === true, 1200);
    // Kulutetaan varat ja ruoka loppuun
    const bar = g.view().buildings.find((b) => b.kind === 'barracks')!;
    for (let i = 0; i < 40; i++) g.train(bar.id, i % 2 ? 'archer' : 'swordsman');
    stepMany(g, 2400);
    const { gold, foodUsed, foodCap } = g.view().resources;
    expect(gold < PROMOTION.cost.gold || foodUsed >= foodCap).toBe(true);
    const sanctum = g.view().buildings.find((b) => b.kind === 'manaFountain')!;
    g.command({ unitIds: [pupil!.id], kind: 'promote', buildingId: sanctum.id, points: [] });
    until(g, () => stepId(g) === 'practice_spells', 1200);
    expect(ownOf(g, 'sorcerer').map((u) => u.id)).toEqual([pupil!.id]);
    expect(ownOf(g, 'apprentice')).toEqual([]);
  });

  it('asks to train a Sorcerer when the apprentice has died, and gives no new apprentice', () => {
    const g = at('workers_economy');
    stepMany(g, 400);
    const pupil = ownOf(g, 'apprentice')[0]!.id;
    move(g, pupil, FORT);
    stepMany(g, 1200); // kuolee vihollisen tornien eteen
    skipTo(g, 'build_sorcerer');
    const worker = ownOf(g, 'worker')[0]!;
    expect(g.tutorialState().checklist.map((c) => [c.id, c.labelFi])).toContainEqual(['sorcerer', 'Kouluta velho']);
    g.command({ unitIds: [worker.id], kind: 'build', building: 'manaFountain', points: [{ x: 22, y: 36 }] });
    until(g, () => done(g, 'sanctum') === true, 1200);
    const sanctum = g.view().buildings.find((b) => b.kind === 'manaFountain')!;
    expect(g.train(sanctum.id, 'apprentice')).not.toBe('ok');
    expect(g.train(sanctum.id, 'sorcerer')).toBe('ok');
    until(g, () => stepId(g) === 'practice_spells', 900);
    expect(ownOf(g, 'sorcerer')).toHaveLength(1);
  });

  it.each(FACTIONS)('%s: the Sorcerer controls a soldier, orders it, and catches the next Messenger automatically', (faction) => {
    const g = at('sorcerer_control', faction);
    stepMany(g, 2);
    const id = ownOf(g, 'sorcerer')[0]!.id;
    g.command({ unitIds: [id], kind: 'move', points: [{ x: 33.5, y: 41.5 }] });
    until(g, () => foeOf(g, 'swordsman') !== undefined && ownOf(g, 'sorcerer')[0]!.mana! >= 75, 800);
    g.command({ unitIds: [id], kind: 'cast', spell: 'mindControl', targetId: foeOf(g, 'swordsman')!.id, points: [] });
    until(g, () => done(g, 'soldier') === true, 300);
    expect(done(g, 'order')).toBe(false);
    const held = thrallOf(g, 'swordsman')!;
    expect(held.thrall).toBeTruthy();
    move(g, held.id, { x: 32.5, y: 40.5 });
    g.step();
    expect([stepId(g), done(g, 'order'), done(g, 'auto')]).toEqual(['sorcerer_control', true, false]);
    stepMany(g, 100);
    expect(foeOf(g, 'messenger')).toBeUndefined(); // tulee vasta, kun automaattihallinta on päällä
    expect(g.view().own.find((u) => u.id === held.id)!.x).toBeLessThan(held.x);

    g.command({ unitIds: [id], kind: 'none', autocast: { spell: 'mindControl', on: true }, points: [] });
    until(g, () => done(g, 'auto') === true, 10);
    expect(stepId(g)).toBe('sorcerer_control');
    until(g, () => stepId(g) === 'castle_workshop_catapult_decoy', 900);
    expect(thrallOf(g, 'messenger')?.thrall?.edit?.what).toBe('order');
    expect(g.forgeLetter(thrallOf(g, 'messenger')!.id, { kind: 'stop', at: null })).toBe('ok'); // 30 manaa jäi väärentämiseen
  });

  it('automatic control can be done before the soldier, but the soldier is still needed', () => {
    const g = at('sorcerer_control');
    const id = ownOf(g, 'sorcerer')[0]!.id;
    g.command({ unitIds: [id], kind: 'none', autocast: { spell: 'mindControl', on: true }, points: [] });
    until(g, () => done(g, 'caught') === true, 1500);
    expect([stepId(g), done(g, 'order')]).toEqual(['sorcerer_control', false]); // taistelujoukko puuttuu vielä
  });

  it('a walled bridge is explained, and the Messengers that turn back do not pile up', () => {
    const { scenario, director } = createTutorialDirector('noble'), w = scenario.world;
    const run = (ticks: number): void => { for (let i = 0; i < ticks; i++) { stepScenario(scenario); director.afterStep(); } };
    while (director.state().stepIndex < basicStep('sorcerer_control')) { director.notify('skip'); run(1); }
    for (let y = 30; y <= 54; y++) if (canPlaceOn(w.ground[0]!, 'wall', { x: 32, y }, 'classic') === 'ok') finishBuilding(w, addBuilding(w, 0, 'wall', 32, y));
    const mage = w.units.find((u) => u.owner === 0 && u.kind === 'sorcerer' && !u.dead)!;
    mage.autocast = { ...mage.autocast, mindControl: true };
    run(1800);
    const couriers = w.units.filter((u) => u.owner === 1 && u.kind === 'messenger' && !u.dead);
    expect(couriers.length).toBeLessThanOrEqual(2);
    expect(director.state().checklist.find((c) => c.id === 'caught')!.done).toBe(false);
    expect(director.state().tipFi).toMatch(/Siirrä velho aivan sillan viereen/);
  });

  it('a Scout lost across the bridge must be replaced by one that crosses itself', () => {
    const { scenario, director } = createTutorialDirector('brute'), w = scenario.world;
    const run = (ticks: number): void => { for (let i = 0; i < ticks; i++) { stepScenario(scenario); director.afterStep(); } };
    while (director.state().stepIndex < basicStep('scout_explore')) { director.notify('skip'); run(1); }
    const crossed = (): boolean => director.state().checklist.find((c) => c.id === 'cross')!.done;
    const scout = () => w.units.find((u) => u.owner === 0 && u.kind === 'scout' && !u.dead && !u.safe);
    for (let i = 0; i < 1200 && !scout(); i++) run(1);
    const lost = scout()!;
    lost.x = lost.px = 45.5; lost.y = lost.py = 41.5;
    run(1);
    expect(crossed()).toBe(true);
    lost.hp = 0; lost.dead = true;
    run(3);
    expect(scout()!.id).not.toBe(lost.id);
    expect(crossed()).toBe(false);
  });

  it('a Sorcerer lost in the control step can always be trained again', () => {
    const g = at('sorcerer_control');
    stepMany(g, 60);
    const lost = ownOf(g, 'sorcerer')[0]!.id;
    const bar = g.view().buildings.find((b) => b.kind === 'barracks')!;
    for (let i = 0; i < 60 && g.train(bar.id, 'swordsman') === 'ok'; i++);
    move(g, lost, FORT);
    stepMany(g, 1200);
    const sanctum = g.view().buildings.find((b) => b.kind === 'manaFountain')!;
    expect(g.train(sanctum.id, 'sorcerer')).toBe('ok');
    until(g, () => ownOf(g, 'sorcerer').some((u) => u.id !== lost), 900);
  });

  it('triggers winter night with frozen river in the climate step and advances to final battle on ice crossing', () => {
    const g = at('climate_lesson');
    stepMany(g, 55); // pehmeä iltahämäräsiirtymä (~2,5 s) yöksi
    expect(stepId(g)).toBe('climate_lesson');

    const v = g.view();
    expect(v.climate?.season).toBe('winter');
    expect(v.climate?.isNight).toBe(true);
    expect(v.climate?.nightFactor).toBeGreaterThan(0.9);
    // Pohjoinen joki on jäätynyt (x=35, y=21)
    expect(v.chart.terrain[idx(35, 21, TUTORIAL_MAP_SIZE)]).toBe(T.ICE);

    // Jatka-nappi (continue) vie lopputaisteluun (viimeinen vaihe)
    g.notifyTutorial('continue');
    stepMany(g, 5);
    expect(stepId(g)).toBe('final_battle');
    expect(g.view().climate?.season).toBe('summer');
  });

  it('waits until crossing units leave the ice before advancing to summer, so units never drown', () => {
    const g = at('climate_lesson');
    stepMany(g, 5);
    expect(stepId(g)).toBe('climate_lesson');

    // Käytetään komentajaa (aina live-näkymässä) ja käsketään se jään yli itärannalle
    const mini = g.view().own.find((u) => u.kind === 'minicommander')!;
    expect(mini).toBeDefined();
    g.command({
      unitIds: [mini.id],
      kind: 'move',
      points: [{ x: 31.5, y: 21.5 }],
      then: [{ kind: 'move', points: [{ x: 40.5, y: 21.5 }] }],
    });

    let sawOnIce = false;
    for (let t = 0; t < 800 && stepId(g) === 'climate_lesson'; t++) {
      g.step();
      const m = g.view().own.find((u) => u.id === mini.id);
      if (m && m.x >= 34 && m.x < 38 && m.y >= 18 && m.y <= 25) {
        sawOnIce = true;
        // Jäällä ollessa ei saa siirtyä vielä lopputaisteluun eikä kesä saa sulattaa jäätä alta
        expect(stepId(g)).toBe('climate_lesson');
        expect(g.view().climate?.season).toBe('winter');
        expect(g.tutorialState().checklist.find((c) => c.id === 'ice')?.done).toBe(true);
        expect(g.tutorialState().checklist.find((c) => c.id === 'shore')?.done).toBe(false);
      }
    }

    expect(sawOnIce).toBe(true);
    expect(stepId(g)).toBe('final_battle');
    stepMany(g, 5);
    expect(g.view().climate?.season).toBe('summer');
    // Komentaja selvisi elossa itärannalle eikä hukkunut!
    const survivor = g.view().own.find((u) => u.id === mini.id);
    expect(survivor).toBeDefined();
    expect(survivor!.x).toBeGreaterThanOrEqual(38);
  });

  it('rescues a unit standing on ice if the player clicks Continue during the climate step', () => {
    const g = at('climate_lesson');
    stepMany(g, 5);

    const mini = g.view().own.find((u) => u.kind === 'minicommander')!;
    // Lähetetään komentaja keskelle jäätä ja pysäytetään siihen
    g.command({
      unitIds: [mini.id],
      kind: 'move',
      points: [{ x: 31.5, y: 21.5 }],
      then: [{ kind: 'move', points: [{ x: 35.5, y: 21.5 }] }],
    });
    let reachedIce = false;
    for (let t = 0; t < 800; t++) {
      g.step();
      const m = g.view().own.find((u) => u.id === mini.id);
      if (m && m.x >= 34.5 && m.x <= 36.5 && m.y >= 20.5 && m.y <= 22.5) { reachedIce = true; break; }
    }
    expect(reachedIce).toBe(true);
    expect(stepId(g)).toBe('climate_lesson');

    // Painetaan Jatka-nappia joukon seistessä jäällä -> joukko pelastetaan rannalle eikä huku
    g.notifyTutorial('continue');
    stepMany(g, 10);
    expect(stepId(g)).toBe('final_battle');
    expect(g.view().climate?.season).toBe('summer');
    const survivor = g.view().own.find((u) => u.id === mini.id);
    expect(survivor).toBeDefined();
  });

  it.each(FACTIONS)('%s: every step can be skipped, and nothing is missing from the finale', (faction) => {
    const g = createTutorial(faction);
    for (let i = 0; i < STEP_FINALE; i++) skip(g);
    expect(stepId(g)).toBe('final_battle');
    stepMany(g, 300); // poissa näkyvistä alkanut paluumatka ehtii kotiin
    for (const kind of ['scout', 'sorcerer', 'messenger', 'minicommander', 'catapult', 'decoy'] as const) expect(ownOf(g, kind).length).toBeGreaterThanOrEqual(1);
    skip(g);
    expect(stepId(g)).toBe('final_battle');
    expect(g.view().result).toBeNull();
  });
});
