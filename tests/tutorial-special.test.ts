// Erikoisjoukkotutoriaalin runko: kartta, alkutilanne, ohittaminen ja luvat. Vaiheet: tutorial-special-ch1..4.test.ts.
import { describe, expect, it } from 'vitest';
import { missingResearch } from '../src/sim/data';
import { createTutorial } from '../src/sim/game';
import { findPath } from '../src/sim/path';
import { createSpecialDirector, SPECIAL_FINALE, SPECIAL_STEP_COUNT, SPECIAL_STEPS, specialPermissions, specialStep } from '../src/sim/tutorial-special';
import {
  AIR_SPOT, BRIDGE_EAST, BRIDGE_WEST, CAMP, COURTYARD, DEPOT, KNOWLEDGE_SPOT, NARROWS, NARROWS_EAST, NARROWS_WEST, OUTPOST, PLAYER_BASE, SANCTUM_SPOT, SPECIAL_MAP_SIZE, TECH_SPOT,
  TRAP_SPOT, VANGUARD, VANGUARD_SAFE, WORKSHOP_SPOT, YARD, buildSpecialMap,
} from '../src/sim/tutorial-special-map';
import { T, idx, type Faction, type Vec } from '../src/sim/types';
import { tileOf } from '../src/sim/world';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const N = SPECIAL_MAP_SIZE;

describe('Erikoisjoukkotutoriaali: kartta', () => {
  const { terrain } = buildSpecialMap();
  const at = (p: Vec): number => terrain[idx(Math.floor(p.x), Math.floor(p.y), N)]!;
  const reach = (g: Uint8Array, a: Vec, b: Vec): boolean => findPath(g, a, b).at(-1) === tileOf(b, N);

  it('kaikki vaiheiden paikat ovat avoimella maalla ja yhteydessä toisiinsa sillan kautta', () => {
    for (const p of [YARD, TECH_SPOT, KNOWLEDGE_SPOT, SANCTUM_SPOT, WORKSHOP_SPOT, AIR_SPOT, OUTPOST, BRIDGE_WEST, BRIDGE_EAST, TRAP_SPOT, NARROWS_WEST, NARROWS_EAST, VANGUARD, VANGUARD_SAFE, DEPOT, CAMP]) {
      expect(at(p), JSON.stringify(p)).toBe(T.GRASS);
      expect(reach(terrain, PLAYER_BASE, p), JSON.stringify(p)).toBe(true);
    }
  });
  it('joen yli pääsee vain sillasta, ja kapeikossa on enintään 4 ruutua vettä', () => {
    const cut = terrain.map((t) => (t === T.BRIDGE ? T.WATER : t));
    expect(reach(cut, PLAYER_BASE, CAMP)).toBe(false);
    let wet = 0;
    for (let x = 0; x < N; x++) if (terrain[idx(x, Math.floor(NARROWS.y), N)] === T.WATER) wet++;
    expect(wet).toBeGreaterThan(1);
    expect(wet).toBeLessThanOrEqual(4);
  });
  it('linnoitukseen ei pääse ilman aukkoa muurissa', () => {
    const { scenario: { world: w } } = createSpecialDirector('brute');
    expect(reach(w.ground[0]!, CAMP, COURTYARD)).toBe(false);
    expect(reach(w.ground[1]!, COURTYARD, PLAYER_BASE)).toBe(true); // vihollinen kulkee omasta portistaan
  });
});

describe('Erikoisjoukkotutoriaali: runko', () => {
  for (const f of FACTIONS) {
    it(`${f}: alkutilanne on suunnitelman mukainen`, () => {
      const g = createTutorial(f, 'special'), v = g.view();
      const n = (...kinds: string[]): number => v.own.filter((u) => kinds.includes(u.kind)).length;
      expect([n('commander'), n('worker'), n('sorcerer'), n('minicommander'), n('messenger'), n('apprentice')]).toEqual([1, 6, 1, 1, 1, 0]);
      expect(n('swordsman', 'spearman', 'archer')).toBe(12);
      const van = v.own.filter((u) => u.x > 47);
      expect(van).toHaveLength(4);
      expect(van.every((u) => !u.live)).toBe(true); // käskyalueen ulkopuolella
      const kinds = v.buildings.map((b) => b.kind);
      for (const k of ['fortress', 'barracks', 'lumberMill', 'archerTower', 'farm']) expect(kinds).toContain(k);
      for (const k of ['blacksmith', 'knowledgeTower', 'stable', 'manaFountain', 'castle', 'workshop', 'airComplex']) expect(kinds).not.toContain(k);
      expect(g.tutorialState()).toMatchObject({ stepCount: 12, chapterCount: 4, stepIndex: 0 });
    });

    it(`${f}: jokaisen vaiheen voi ohittaa, ja tekstit ja lavavalot ovat kunnossa`, () => {
      const g = createTutorial(f, 'special'), ids: string[] = [];
      for (let i = 0; i < SPECIAL_STEP_COUNT; i++) {
        for (let t = 0; t < 30; t++) g.step();
        const st = g.tutorialState();
        expect(st.stepIndex).toBe(i);
        ids.push(st.stepId);
        for (const text of [st.titleEn, st.titleFi]) expect(text.length, st.stepId).toBeGreaterThan(3);
        for (const text of [st.bodyEn, st.bodyFi]) expect(text.length, st.stepId).toBeGreaterThan(40);
        expect(st.bodyEn).not.toBe(st.bodyFi);
        expect(st.checklist.length).toBeGreaterThan(0);
        for (const c of st.checklist) { expect(c.labelEn.length).toBeGreaterThan(3); expect(c.labelFi.length).toBeGreaterThan(3); }
        expect(st.spotlight, st.stepId).not.toBeNull();
        for (const c of [st.spotlight!.at.x, st.spotlight!.at.y]) { expect(c).toBeGreaterThan(0); expect(c).toBeLessThan(N); }
        expect(st.canRetry).toBe(st.stepId === 'castle_attack' || st.stepId === 'final_battle');
        expect(g.view().result).toBeNull();
        if (i < SPECIAL_STEP_COUNT - 1) g.notifyTutorial('skip');
      }
      expect(ids).toEqual([...SPECIAL_STEPS]);
      g.notifyTutorial('skip');
      expect(g.tutorialState().stepIndex).toBe(SPECIAL_FINALE); // viimeistä ei voi ohittaa
    });
  }

  it('erikoisjoukot, rakennukset ja toiminnot avautuvat vasta omissa vaiheissaan ja vain omalle puolelle', () => {
    const opens: [string, Parameters<typeof specialStep>[0], Faction | null][] = [
      ['pigeon', 'pigeon', null], ['blacksmith', 'knowledge', null], ['knowledgeTower', 'knowledge', null], ['beasts', 'knowledge', null], ['forbiddenMagic', 'magic_one', null], ['centaur', 'centaur', null], ['stable', 'centaur', null], ['shieldBearer', 'shield', null], ['shieldWall', 'shield', null],
      ['giant', 'night_raid', 'brute'], ['spy', 'night_raid', 'noble'], ['manaFountain', 'magic_one', null],
      ['necromancer', 'magic_one', 'brute'], ['weatherMage', 'magic_one', 'noble'], ['raiseDead', 'magic_one', 'brute'], ['iceBridge', 'magic_one', 'noble'], ['fog', 'magic_one', 'noble'],
      ['corpseBlast', 'magic_two', 'brute'], ['deadMemory', 'magic_two', 'brute'], ['mud', 'magic_two', 'noble'], ['headwind', 'magic_two', 'noble'], ['lightning', 'magic_two', 'noble'],
      ['castle', 'castle_attack', null], ['workshop', 'castle_attack', null], ['powderCart', 'castle_attack', 'brute'], ['trap', 'castle_attack', 'brute'],
      ['mole', 'castle_attack', 'noble'], ['burrow', 'castle_attack', 'noble'],
      ['airComplex', 'air_strike', null], ['flyingWagon', 'air_strike', 'brute'], ['griffinRider', 'air_strike', 'noble'], ['land', 'air_strike', 'noble'],
    ];
    for (const f of FACTIONS) for (const [what, id, only] of opens) for (let s = 0; s < SPECIAL_STEP_COUNT; s++) {
      const { buildings, products, spells, commands } = specialPermissions(s, f);
      const on = [...buildings, ...products, ...spells].includes(what as never) || (commands as Record<string, boolean>)[what] === true;
      expect(on, `${f} ${what} ${s}`).toBe(s >= specialStep(id) && (only === null || only === f));
    }
  });

  it('Brute kehittää räjähteet ruutikärryjä varten, Noble vasta lopussa pommittajaa varten', () => {
    for (const f of FACTIONS) for (let s = 0; s < SPECIAL_STEP_COUNT; s++) {
      expect(specialPermissions(s, f).products.includes('explosives'), `${f} ${s}`).toBe(s >= specialStep(f === 'brute' ? 'castle_attack' : 'final_battle'));
    }
  });

  it('jokaisen vaiheen joukoilla on kehitys, jonka pelaaja voi tehdä viimeistään samassa vaiheessa', () => {
    for (const f of FACTIONS) for (let s = 0; s < SPECIAL_STEP_COUNT; s++) {
      const { products } = specialPermissions(s, f);
      for (const p of products) { const need = missingResearch([], p); if (need) expect(products, `${f} ${p} ${s}`).toContain(need); }
    }
  });

  it('lukittu käsky ei mene läpi myöskään jonossa', () => {
    const g = createTutorial('noble', 'special'), mage = g.view().own.find((u) => u.kind === 'sorcerer')!;
    const at = { x: 24.5, y: 46.5 };
    g.command({ unitIds: [mage.id], kind: 'move', points: [at], then: [{ kind: 'cast', spell: 'fog', points: [at] }] });
    g.step();
    expect(g.view().own.find((u) => u.id === mage.id)!.state).toBe('idle');
  });
});
