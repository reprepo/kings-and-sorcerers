// Erikoisjoukkotutoriaali, luku 3: linna ja välihyökkäys, muuri ja ilmaisku. Pelaaja: special-player-ch3.ts.
import { describe, expect, it } from 'vitest';
import { createTutorial } from '../src/sim/game';
import { stepScenario } from '../src/sim/sim';
import { createSpecialDirector, specialStep } from '../src/sim/tutorial-special';
import { MUSTER, WAVE_WARNING, raidCap } from '../src/sim/tutorial-special-foe';
import { BREAKERS, type SpecialKit, type SpecialStepId } from '../src/sim/tutorial-special-kit';
import { BREACH, TRAP_SPOT, WALL_X, YARD } from '../src/sim/tutorial-special-map';
import { TPS, type Faction, type TutorialGame } from '../src/sim/types';
import { chapterThreePlay } from './special-player-ch3';

const FACTIONS: readonly Faction[] = ['brute', 'noble'];
const STEPS = ['castle_attack', 'wall', 'air_strike'] as const;

interface Rig { k: SpecialKit; step: () => number; run: (ticks: number) => void; done: (id: string) => boolean; notify: (e: 'skip') => void; over: () => boolean }
/** Ohjaaja ilman pelaajan näkymää: maailmaa voi muuttaa suoraan. */
function rig(f: Faction, id: SpecialStepId): Rig {
  const { scenario, director } = createSpecialDirector(f, specialStep(id));
  let over = false;
  return {
    k: director.kit, step: () => director.currentStep, over: () => over, notify: (e) => director.notify(e),
    run: (ticks) => { for (let i = 0; i < ticks && !over; i++) { over = stepScenario(scenario); director.afterStep(); } },
    done: (c) => director.state().checklist.find((x) => x.id === c)!.done,
  };
}
function playAll(g: TutorialGame, f: Faction): { marks: string[]; seconds: number } {
  const marks: string[] = [];
  let t = 0;
  for (const m of chapterThreePlay(g, f)) if (m === undefined) { g.step(); t++; } else marks.push(m);
  return { marks, seconds: t / TPS };
}

for (const f of FACTIONS) describe(`Erikoisjoukkotutoriaali, luku 3 (${f})`, () => {
  it('järkevä pelaaja läpäisee luvun täysikokoista armeijaa vastaan', () => {
    const g = createTutorial(f, 'special', specialStep('castle_attack'));
    expect(g.tutorialState()).toMatchObject({ stepId: 'castle_attack', canRetry: true });
    const { marks, seconds } = playAll(g, f);
    expect(g.tutorialState().stepId).toBe('final_battle');
    expect(g.view().result).toBeNull();
    expect(marks).toContain(f === 'brute' ? 'rajahdys' : 'pinnalla');
    if (process.env.AIKA) console.log(f, seconds);
    expect(seconds).toBeLessThan(10 * 60);
  }, 60_000);

  it('edellisestä vaiheesta tuleva rakentaa linnan ja työpajan itse ja läpäisee luvun', () => {
    const g = createTutorial(f, 'special', specialStep('magic_two'));
    g.notifyTutorial('skip');
    g.step();
    const open = g.tutorialState().checklist;
    expect(open.find((c) => c.id === 'castle')!.done || open.find((c) => c.id === 'workshop')!.done).toBe(false);
    const { seconds } = playAll(g, f);
    expect(g.tutorialState().stepId).toBe('final_battle');
    if (process.env.AIKA) console.log(f, 'alusta', seconds);
    expect(seconds).toBeLessThan(12 * 60);
  }, 60_000);

  it('uusintayritys alkaa valmiilla tukikohdalla ja täydellä vihollisarmeijalla', () => {
    const { k, step, done } = rig(f, 'castle_attack');
    expect(step()).toBe(specialStep('castle_attack'));
    expect(k.army.units()).toHaveLength(raidCap(k.foe.faction));
    expect(done('castle') && done('workshop')).toBe(true);
    expect(done('breakers')).toBe(false); // hyökkäys lähtee vasta, kun pelaaja on tehnyt koneet
    expect(k.own('swordsman', 'spearman', 'archer').length).toBeGreaterThanOrEqual(12);
  });

  it('hyökkäys lähtee vasta koneiden jälkeen, 20 sekuntia varoituksesta', () => {
    const { k, run } = rig(f, 'castle_attack'), warned = (): number => k.me.belief!.log.filter((l) => l.msg?.k === 'campRaid').length;
    run(60 * TPS);
    expect(warned()).toBe(0);
    expect(k.army.raiders()).toHaveLength(0);
    k.ensureUnits(k.kinds.breaker, BREAKERS[f], YARD);
    run(TPS);
    expect(warned()).toBe(1);
    run(WAVE_WARNING - 2 * TPS);
    expect(k.army.raiders()).toHaveLength(0);
    run(3 * TPS);
    expect(k.army.raiders()).toHaveLength(raidCap(k.foe.faction));
    expect(warned()).toBe(1);
  });

  it('vähintään 6 hyökkää, vaikka leirin armeija on tuhottu', () => {
    const { k, run } = rig(f, 'castle_attack');
    k.ensureUnits(k.kinds.breaker, BREAKERS[f], YARD);
    run(WAVE_WARNING - TPS);
    k.remove(k.army.units().map((u) => u.id));
    run(3 * TPS);
    expect(k.army.raiders()).toHaveLength(MUSTER.raid.min);
  });

  it('täysi armeija voittaa yleensä pelaajan, joka vain odottaa, mutta kahdeksan joukon hyökkäyksen tukikohta kestää', () => {
    const wait = (late: number, size = Infinity): boolean => { // tosi, kun kuningas kuoli
      const { k, run, over } = rig(f, 'castle_attack');
      run(late);
      k.remove(k.army.units().slice(size).map((u) => u.id));
      k.ensureUnits(k.kinds.breaker, BREAKERS[f], YARD);
      run(WAVE_WARNING + 2 * TPS);
      for (let t = 0; t < 400 && !over() && k.army.raiders().length > 0; t++) run(TPS);
      return over();
    };
    expect([0, 61, 210].filter((late) => wait(late)).length).toBeGreaterThanOrEqual(2);
    expect(wait(0, 8)).toBe(false);
  }, 60_000);

  it('hyökkäys voi voittaa pelaajan, jolla ei ole sotilaita', () => {
    const { k, run, over } = rig(f, 'castle_attack');
    k.ensureUnits(k.kinds.breaker, BREAKERS[f], YARD);
    k.remove(k.own().filter((u) => !['commander', 'worker', 'messenger'].includes(u.kind) && u.kind !== k.kinds.breaker).map((u) => u.id));
    run(6 * 60 * TPS);
    expect(over()).toBe(true);
    expect(k.king.dead).toBe(true);
  }, 30_000);

  it('koneiden menetys tai ansan unohtaminen ei jumita linnan vaihetta', () => {
    const { k, run, step, done } = rig(f, 'castle_attack');
    k.ensureUnits(k.kinds.breaker, BREAKERS[f], YARD);
    run(WAVE_WARNING + TPS);
    k.remove([...k.own(k.kinds.breaker), ...k.army.raiders()].map((u) => u.id));
    k.me.gold = 0; k.me.wood = 0;
    run(2 * TPS);
    expect(done('beaten')).toBe(true);
    expect(step()).toBe(specialStep('castle_attack')); // koneen käyttöä ei ole vielä harjoiteltu
    expect(k.me.gold).toBeGreaterThanOrEqual(f === 'brute' ? 100 : 260);
    const u = k.ensureUnits(k.kinds.breaker, 1, TRAP_SPOT)[0]!;
    if (f === 'brute') u.trap = true; else u.wantBurrow = true;
    run(3 * TPS);
    expect(step()).toBe(specialStep('wall'));
  });

  it('jokaisen vaiheen voi ohittaa kesken, eikä viholliskoneita jää jäljelle', () => {
    for (const id of STEPS) {
      const { k, run, step, notify } = rig(f, id);
      if (id === 'castle_attack') { k.ensureUnits(k.kinds.breaker, BREAKERS[f], YARD); run(WAVE_WARNING + 15 * TPS); expect(k.army.raiders().length).toBeGreaterThan(0); } else run(5 * TPS);
      notify('skip');
      expect(step()).toBe(specialStep(id) + 1);
      run(TPS);
      expect(k.hasDone('castle') && k.hasDone('workshop')).toBe(true);
      if (id === 'castle_attack') { expect(k.count(k.kinds.breaker)).toBeGreaterThanOrEqual(BREAKERS[f]); expect(k.army.units().length).toBeLessThanOrEqual(5); }
      if (id === 'air_strike') { expect(k.hasDone('airComplex')).toBe(true); expect(k.count(k.kinds.flyer)).toBeGreaterThan(0); expect(k.alive(k.w.units.filter((u) => u.owner === 1 && u.kind === 'pigeon').map((u) => u.id))).toHaveLength(0); }
    }
  });

  it('muurin ja ilmaiskun menetetyn koneen voi aina tehdä uudestaan, ja menetys kerrotaan', () => {
    for (const [id, kind] of [['wall', 'breaker'], ['air_strike', 'flyer']] as const) {
      const { k, run, step } = rig(f, id), unit = k.kinds[kind];
      const far = k.ensureUnits(unit, 1, YARD)[0]!;
      k.place(far, { x: 52.5, y: 30.5 });
      run(TPS);
      expect(k.me.belief!.ghosts.has(far.id)).toBe(true);
      k.remove(k.own(unit).map((u) => u.id));
      k.me.gold = 0; k.me.wood = 0;
      run(2);
      expect(k.me.belief!.ghosts.has(far.id)).toBe(false);
      expect(k.me.gold).toBeGreaterThanOrEqual(unit === 'powderCart' ? 50 : unit === 'griffinRider' ? 400 : 250);
      expect(step()).toBe(specialStep(id));
    }
  });

  it('tekstit neuvovat oikeat näppäimet eivätkä käytä sanaa minikomentaja', () => {
    const keys = { castle_attack: ['[A]', '[K]', f === 'brute' ? '[P]' : '[B]'], wall: ['[A]'], air_strike: ['[E]', f === 'brute' ? '[G]' : '[B]'] };
    for (const id of STEPS) {
      const { permissions: _, ...st } = createTutorial(f, 'special', specialStep(id)).tutorialState();
      for (const text of [st.bodyEn, st.bodyFi]) for (const key of keys[id]) expect(text, id).toContain(key);
      expect(JSON.stringify(st)).not.toMatch(/mini ?commander|minikomentaja/i);
      expect(st.checklist.every((c) => !c.done || id !== 'air_strike')).toBe(true);
    }
  });
});

describe('Erikoisjoukkotutoriaali, luku 3: muuri', () => {
  it('muuri on ehjä, kun murtaminen alkaa, ja aukko jää auki', () => {
    const { k, run, step, notify } = rig('brute', 'castle_attack');
    const wall = (): number => k.w.buildings.filter((b) => b.owner === 1 && b.hp > 0 && b.x === WALL_X).length, whole = wall();
    k.raze(k.w.buildings.find((b) => b.x === WALL_X && b.y === Math.floor(BREACH.y))!);
    expect(wall()).toBe(whole - 1);
    notify('skip');
    run(2);
    expect(step()).toBe(specialStep('wall'));
    expect(wall()).toBe(whole);
    notify('skip');
    run(60 * TPS);
    expect(wall()).toBeLessThan(whole);
  });
});
