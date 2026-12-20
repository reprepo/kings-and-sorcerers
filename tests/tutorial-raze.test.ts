// Tutoriaalissa voi tuhota omia rakennuksia (A + klikkaus), mutta ei joukkoja eikä vaiheen tarvitsemia rakennuksia (src/sim/tutorial-needs.ts).
// Lisäksi griippivaiheen katapultti, joka ei saa syntyä heti uudestaan.
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { createTutorial } from '../src/sim/game';
import { stepScenario } from '../src/sim/sim';
import { basicStep, createTutorialDirector, type BasicStepId } from '../src/sim/tutorial';
import { createSeaDirector, seaStep } from '../src/sim/tutorial-sea';
import { createSpecialDirector, specialStep } from '../src/sim/tutorial-special';
import type { SpecialKit, SpecialStepId } from '../src/sim/tutorial-special-kit';
import { YARD } from '../src/sim/tutorial-special-map';
import { TPS, type BuildingKind, type BuildingView, type CommandSpec, type Faction, type OwnView, type TutorialGame, type Vec } from '../src/sim/types';
import { dist } from '../src/sim/world';

afterAll(() => setLang(DEFAULT_LANG));

const until = (g: TutorialGame, ok: () => boolean, ticks: number): void => { for (let i = 0; i < ticks && !ok(); i++) g.step(); expect(ok()).toBe(true); };
const house = (g: TutorialGame, kind: BuildingKind): BuildingView | undefined => g.view().buildings.find((b) => b.kind === kind);
const own = (g: TutorialGame, kind: OwnView['kind']): OwnView[] => g.view().own.filter((u) => u.kind === kind);
const raze = (us: readonly { id: number }[], t: { id: number } & Vec): CommandSpec => ({ unitIds: us.map((u) => u.id), kind: 'attack', points: [{ x: t.x, y: t.y }], targetId: t.id, own: true });
function basics(id: BasicStepId): TutorialGame {
  const g = createTutorial('brute');
  while (g.tutorialState().stepIndex < basicStep(id)) { g.notifyTutorial('skip'); g.step(); }
  return g;
}

describe('Perusteet: oman rakennuksen tuhoaminen', () => {
  it('muurin voi tuhota jo muurien vaiheessa, mutta vaiheen tornia ja omia joukkoja ei', () => {
    const g = basics('build_defense'), men = own(g, 'swordsman'), [a, b] = own(g, 'worker');
    expect(men.length).toBeGreaterThanOrEqual(3);
    expect(g.tutorialState().permissions.commands).toMatchObject({ attack: true, fight: false });
    g.command({ unitIds: [a!.id], kind: 'build', building: 'wall', points: [{ x: 29, y: 40 }] });
    until(g, () => (house(g, 'wall')?.progress ?? 0) >= 1, 1200);
    expect(g.tutorialState().kept).not.toContain(house(g, 'wall')!.id);
    g.command(raze(men, house(g, 'wall')!));
    until(g, () => !house(g, 'wall'), 2400);

    g.command({ unitIds: [a!.id], kind: 'build', building: 'archerTower', points: [{ x: 27, y: 41 }] });
    until(g, () => (house(g, 'archerTower')?.progress ?? 0) >= 1, 2400);
    const tower = house(g, 'archerTower')!;
    expect(g.tutorialState().kept).toContain(tower.id);
    g.command(raze(men, tower));
    g.command(raze(men, b!));
    for (let i = 0; i < 15 * TPS; i++) g.step();
    expect(house(g, 'archerTower')!.hp).toBe(tower.hp);
    expect(own(g, 'worker').some((u) => u.id === b!.id)).toBe(true);
  });

  it('muussa vaiheessa tuhottuun rakennukseen annetaan varat, kun vaihe taas tarvitsee sitä', () => {
    const { scenario: { world: w, ...rest }, director } = createTutorialDirector('brute');
    const step = (n: number): void => { for (let i = 0; i < n; i++) { stepScenario({ world: w, ...rest }); director.afterStep(); } };
    while (director.currentStep < basicStep('combat_controls')) { director.notify('skip'); step(1); }
    const barracks = w.buildings.find((b) => b.owner === 0 && b.kind === 'barracks')!;
    expect(director.state().kept).not.toContain(barracks.id); // sotilaita on jo tarpeeksi
    barracks.hp = 0;
    director.notify('skip');
    step(1);
    expect(director.state().stepId).toBe('messengers_minicommander');
    w.players[0]!.gold = 0; w.players[0]!.wood = 0;
    step(45);
    expect(w.players[0]!.gold).toBeGreaterThanOrEqual(150); // joukkojohtaja vaatii parakit
    expect(w.players[0]!.wood).toBeGreaterThanOrEqual(100);
  });
});

interface Rig { k: SpecialKit; run: (ticks: number) => void; state: () => { kept: readonly number[]; tipFi?: string }; command: (s: CommandSpec) => boolean; done: (id: string) => boolean }
function rig(f: Faction, id: SpecialStepId): Rig {
  const { scenario, director } = createSpecialDirector(f, specialStep(id));
  return {
    k: director.kit, state: () => director.state(), command: (s) => director.onCommand(s), done: (c) => director.state().checklist.find((x) => x.id === c)!.done,
    run: (ticks) => { for (let i = 0; i < ticks; i++) { stepScenario(scenario); director.afterStep(); } },
  };
}

describe('Erikoisjoukot ja Saaristo: oman rakennuksen tuhoaminen', () => {
  it('vaiheen tarvitsemat rakennukset ovat suojassa, muut eivät, ja kahdesta saa tuhota toisen', () => {
    const { k, run, state } = rig('noble', 'air_strike');
    run(1);
    const id = (kind: BuildingKind): number => k.building(kind)!.id, kept = (kind: BuildingKind): boolean => state().kept.includes(id(kind));
    expect([kept('blacksmith'), kept('lumberMill')]).toEqual([true, true]);
    expect([kept('barracks'), kept('workshop'), kept('farm')]).toEqual([false, false, false]);
    const first = id('lumberMill'), second = k.giveBuilding('lumberMill', YARD);
    run(1);
    expect(state().kept).not.toContain(first);
    k.raze(second);
    run(1);
    expect(state().kept).toContain(first);
  });

  it('puuttuvan rakennuksen edellytyksetkin voi rakentaa uudestaan', () => {
    const { k, run, state } = rig('noble', 'air_strike');
    k.raze(k.building('barracks')!); k.raze(k.building('blacksmith')!);
    k.me.gold = 0; k.me.wood = 0;
    run(2);
    expect(k.me.gold).toBeGreaterThanOrEqual(300); // sepän paja ja sen vaatimat parakit
    expect(k.me.wood).toBeGreaterThanOrEqual(200);
    const again = k.giveBuilding('barracks', YARD);
    run(1);
    expect(state().kept).toContain(again.id); // nyt sepän paja vaatii parakit
  });

  it('omaa joukkoa ei voi käskeä tuhottavaksi, ja lopputaistelussa mitään ei suojata', () => {
    const { k, command } = rig('brute', 'centaur'), [a, b] = k.ensureUnits('swordsman', 2, YARD);
    const farm = k.building('farm')!;
    expect(command(raze([a!], b!))).toBe(false);
    expect(command({ unitIds: [a!.id], kind: 'move', points: [YARD], then: [{ kind: 'attack', points: [YARD], targetId: b!.id, own: true }] })).toBe(false);
    expect(command(raze([a!], farm))).toBe(true);
    const end = rig('brute', 'final_battle');
    end.run(2);
    expect(end.state().kept).toEqual([]);
  });

  it('Saariston telakka on suojassa vaiheessa, joka tarvitsee laivoja', () => {
    const { director } = createSeaDirector('brute', seaStep('transport')), yard = director.kit.building('shipyard')!;
    expect(director.state().kept).toContain(yard.id);
    expect(director.state().kept).not.toContain(director.kit.building('farm')!.id);
  });
});

describe('griippivaiheen katapultti', () => {
  const guns = (k: SpecialKit) => k.w.units.filter((u) => u.owner === 1 && !u.dead && u.kind === 'catapult' && dist(u, { x: 53.5, y: 38 }) < 5);
  it('ilman syöksyä kaatunut pysyy poissa, ja uusi kävelee leiristä vasta griipin kanssa 20 sekunnin päästä', () => {
    const { k, run, state, done } = rig('noble', 'air_strike'), all = () => k.w.units.filter((u) => u.owner === 1 && !u.dead && u.kind === 'catapult').length;
    run(2);
    expect(guns(k)).toHaveLength(2);
    const before = all();
    k.remove(guns(k).map((u) => u.id));
    run(60 * TPS); // griippejä ei ole, joten uutta ei tule
    expect(guns(k)).toHaveLength(0);
    expect(all()).toBe(before - 2);
    expect(state().tipFi).toMatch(/ilman syöksyä.*kun sinulla on griippiratsastaja/);

    k.ensureUnits('griffinRider', 1, YARD);
    run(19 * TPS);
    expect(all()).toBe(before - 2);
    expect(state().tipFi).toMatch(/on tulossa vihollisen leiristä/);
    run(2 * TPS);
    expect(all()).toBe(before - 1);
    expect(guns(k)).toHaveLength(0); // vielä matkalla
    run(60 * TPS);
    expect(guns(k)).toHaveLength(1);
    expect(done('dive')).toBe(false);
    expect(state().tipFi).not.toMatch(/ilman syöksyä/);
  });
});

describe('tutoriaalin A-klikkaus', () => {
  it('oman rakennuksen klikkaus tuhoaa sen, mutta vaiheen tarvitsemasta kerrotaan syy eikä käskyä lähde', async () => {
    setLang('fi');
    const { Match } = await import('../src/ui/match');
    const none = (): void => { /* ei käytössä */ }, said: string[] = [], sent: object[] = [];
    const building = (id: number, x: number): Partial<BuildingView> => ({ id, kind: 'farm', x, y: 10, size: 2, progress: 1 });
    const m = Object.assign(Object.create(Match.prototype) as object, {
      view: { own: [{ id: 1, kind: 'swordsman', x: 5, y: 5, queue: [], live: true }], buildings: [building(7, 10), building(8, 20)], allyBuildings: [], allyUnits: [] },
      selected: new Set([1]), tutorialState: { permissions: { commands: { attack: true } }, kept: [8] }, input: { shift: false },
      renderer: { screenToTile: (x: number, y: number) => ({ x, y }) }, audio: { play: none }, hud: { say: (t: string) => said.push(t) },
      foeAt: () => null, fakeTreeAt: () => null, issue: (i: object) => sent.push(i),
    }) as unknown as { razeAt(x: number, y: number): { id: number; kept?: true } | null };
    expect(m.razeAt(11, 11)).toMatchObject({ id: 7 });
    expect(m.razeAt(11, 11)!.kept).toBeUndefined();
    expect(m.razeAt(21, 11)).toMatchObject({ id: 8, kept: true });
    expect(m.razeAt(5, 5)).toBeNull(); // oma joukko
  });
});
