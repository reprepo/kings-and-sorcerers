// Erikoisjoukkotutoriaali, luku 4: lopputaistelun aallot, täydennykset, häviö ja uusinta. Koko taistelun pelaa special-player-ch4.ts.
import { describe, expect, it } from 'vitest';
import { formatLogMsg } from '../src/i18n';
import { createTutorial } from '../src/sim/game';
import { stepScenario } from '../src/sim/sim';
import { createSpecialDirector, SPECIAL_FINALE } from '../src/sim/tutorial-special';
import { ARMY_CAP, CALM, FOE_WORKS, MUSTER, WAVES, WAVE_EVERY, WAVE_WARNING, type FoeArmy, type FoeWork } from '../src/sim/tutorial-special-foe';
import type { SpecialKit } from '../src/sim/tutorial-special-kit';
import { FOE_KING, WALL_X } from '../src/sim/tutorial-special-map';
import { TPS, type Faction, type UnitKind } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { finalePlay } from './special-player-ch4';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
interface Rig { w: World; k: SpecialKit; army: FoeArmy; scenario: ReturnType<typeof createSpecialDirector>['scenario']; director: ReturnType<typeof createSpecialDirector>['director'] }
function rig(f: Faction): Rig {
  const { scenario, director } = createSpecialDirector(f, SPECIAL_FINALE);
  return { w: scenario.world, k: director.kit, army: director.kit.army, scenario, director };
}
/** Pelaajan kuningas ja rakennukset kestävät: testissä katsotaan vain vihollisen toimia. */
function run({ w, scenario, director }: Rig, ticks: number, each?: () => void): void {
  for (let i = 0; i < ticks; i++) {
    for (const b of w.buildings) if (b.owner === 0) b.hp = b.maxHp;
    w.players[0]!.king.hp = 500;
    stepScenario(scenario);
    director.afterStep();
    each?.();
  }
}
const raze = ({ k }: Rig, kind: FoeWork): void => { for (const b of k.w.buildings) if (b.owner === 1 && b.kind === kind) b.hp = 0; };
const clear = ({ k, army }: Rig): void => k.remove(army.raiders().map((u) => u.id));

describe('Erikoisjoukkotutoriaali: lopputaistelu', () => {
  for (const f of FACTIONS) {
    it(`${f}: suoraan aloittava saa valmiin tukikohdan ja jokaisen opetetun joukon`, () => {
      const g = createTutorial(f, 'special', SPECIAL_FINALE), v = g.view(), kinds = v.buildings.map((b) => b.kind), own = v.own.map((u) => u.kind);
      for (const b of ['castle', 'barracks', 'blacksmith', 'stable', 'manaFountain', 'workshop', 'airComplex', 'lumberMill'] as const) expect(kinds).toContain(b);
      const mine: UnitKind[] = f === 'brute' ? ['giant', 'necromancer', 'powderCart', 'flyingWagon'] : ['spy', 'weatherMage', 'mole', 'griffinRider'];
      for (const u of ['worker', 'centaur', 'shieldBearer', 'catapult', 'messenger', 'minicommander', ...mine] as const) expect(own).toContain(u);
      expect(v.resources.gold).toBeGreaterThanOrEqual(3000);
      expect(v.resources.foodCap - v.resources.foodUsed).toBeGreaterThanOrEqual(20);
      const st = g.tutorialState();
      expect(st).toMatchObject({ stepId: 'final_battle', canRetry: true });
      expect(st.checklist.map((c) => c.id)).toEqual(['king', 'foe-camp', 'foe-barracks', 'foe-stable', 'foe-workshop', 'foe-airComplex', 'foe-fortress']);
      expect(st.checklist.every((c) => !c.done)).toBe(true);
      // Tuhottavat rakennukset näkyvät kartalla alusta asti, tornit eivät.
      const seen = [...v.chart.buildings.values()].filter((b) => b.x > WALL_X).map((b) => b.kind);
      for (const kind of FOE_WORKS) expect(seen).toContain(kind);
      expect(seen).not.toContain('rocketTower');
    });

    it(`${f}: ensimmäinen aalto on koko armeija, seuraavat kovenevat kaksi kertaa, ja jokaisesta varoitetaan`, () => {
      const r = rig(f), { k, army } = r, sizes: number[] = [], at: number[] = [], warned: number[] = [], from = r.w.tick;
      expect(army.units()).toHaveLength(ARMY_CAP); // uusinta: täysi koko
      let last = 0;
      run(r, CALM + 4 * WAVE_EVERY + 2 * TPS, () => {
        for (const e of k.me.belief!.log) if (e.msg?.k === 'campRaid' && e.id > last) { last = e.id; warned.push(r.w.tick - from); }
        if (army.wavesSent() > sizes.length) { sizes.push(army.raiders().length); at.push(r.w.tick - from); clear(r); }
      });
      expect(sizes).toHaveLength(5);
      expect(sizes[0]).toBe(ARMY_CAP);
      expect(sizes.slice(1)).toEqual([WAVES[0]!.length, WAVES[1]!.length, WAVES[2]!.length, WAVES[2]!.length]);
      at.forEach((t, i) => { expect(t).toBeGreaterThanOrEqual(CALM + i * WAVE_EVERY); expect(t - warned[i]!).toBeGreaterThanOrEqual(WAVE_WARNING - TPS); });
      expect(at[0]).toBeLessThan(CALM + 2 * TPS);
    }, 60_000);

    it(`${f}: aalloissa on vain pystyssä olevien rakennusten joukkoja, ja linnoituksen tuho lopettaa kaiken`, () => {
      const r = rig(f), { k, army } = r;
      run(r, CALM + TPS);
      expect(army.wavesSent()).toBe(1);
      clear(r);
      raze(r, 'stable'); raze(r, 'workshop'); raze(r, 'airComplex');
      const kinds = new Set<UnitKind>();
      run(r, 3 * WAVE_EVERY, () => { for (const u of army.raiders()) kinds.add(u.kind); if (r.w.tick % WAVE_EVERY === 0) clear(r); });
      expect(army.wavesSent()).toBeGreaterThanOrEqual(3);
      expect(kinds).toContain('swordsman');
      for (const gone of ['cavalry', 'centaur', 'catapult', 'mole', 'griffinRider', 'flyingWagon'] as const) expect(kinds).not.toContain(gone);
      raze(r, 'fortress');
      run(r, 1);
      clear(r);
      k.remove(army.units().map((u) => u.id));
      const sent = army.wavesSent(), foes = (): number => k.w.units.filter((u) => u.owner === 1 && !u.dead).length, before = foes();
      run(r, 2 * WAVE_EVERY);
      expect(army.wavesSent()).toBe(sent);
      expect(foes()).toBeLessThanOrEqual(before);
    }, 60_000);

    it(`${f}: leirin tuhoaminen viivyttää maa-aaltoa, kunnes leiri on rakennettu uudestaan`, () => {
      const r = rig(f), { army } = r, from = r.w.tick;
      run(r, CALM - 40 * TPS);
      for (const b of army.camp()) b.hp = 0;
      let built = 0;
      for (let i = 0; i < 400 && army.wavesSent() === 0; i++) { run(r, TPS); if (army.campDown()) { expect(army.wavesSent()).toBe(0); built = r.w.tick; } }
      expect(army.wavesSent()).toBe(1);
      expect(r.w.tick - from).toBeGreaterThan(CALM + 30 * TPS);
      expect(r.w.tick).toBeGreaterThanOrEqual(built + WAVE_WARNING - TPS); // varoitus vasta leirin valmistuttua
      expect(army.raiders().length).toBeGreaterThanOrEqual(MUSTER.final.min);
    }, 60_000);

    it(`${f}: suora rynnäkkö alun armeijalla häviää`, () => {
      const g = createTutorial(f, 'special', SPECIAL_FINALE), men = (): number[] => g.view().own.filter((u) => !['worker', 'messenger'].includes(u.kind)).map((u) => u.id);
      g.command({ unitIds: men(), kind: 'attack', points: [FOE_KING] });
      for (let t = 0; t < 360 * TPS && g.view().result === null; t++) {
        g.step();
        if (t % (10 * TPS) === 0) g.command({ unitIds: g.view().own.filter((u) => u.state === 'idle' && men().includes(u.id)).map((u) => u.id), kind: 'attack', points: [FOE_KING] });
      }
      expect(g.view().result).toBe('lost');
      expect(g.tutorialState()).toMatchObject({ stepIndex: SPECIAL_FINALE, canRetry: true }); // loppuruutu tarjoaa uusintaa
      const again = createTutorial(f, 'special', g.tutorialState().stepIndex);
      expect(again.view().result).toBeNull();
    }, 60_000);

    it(`${f}: taitava pelaaja voittaa`, () => {
      const g = createTutorial(f, 'special', SPECIAL_FINALE);
      for (const mark of finalePlay(g, f)) if (mark === undefined) g.step();
      expect(g.view().result).toBe('won');
      expect(g.view().tick).toBeGreaterThan(4 * 60 * TPS); // ei ratkea ennen ensimmäisiä aaltoja
    }, 200_000);
  }

  it('muurin sisään jääneet joukot palaavat kotiin, ja jo tuhottu talli nousee uudestaan lopputaisteluun', () => {
    const { scenario, director } = createSpecialDirector('noble', SPECIAL_FINALE - 1), { kit: k } = director;
    const u = k.giveUnit('swordsman', { x: WALL_X + 4.5, y: 64.5 });
    expect(u.x).toBeGreaterThan(WALL_X);
    k.w.buildings.find((o) => o.owner === 1 && o.kind === 'stable')!.hp = 0;
    stepScenario(scenario);
    expect(k.army.stands('stable')).toBe(false);
    director.notify('skip');
    expect(director.currentStep).toBe(SPECIAL_FINALE);
    expect(u.x).toBeLessThan(45);
    expect(k.army.stands('stable')).toBe(true);
  });

  it('varoitukset ja kortti ovat suomeksi ja englanniksi ilman sisäisiä nimiä', () => {
    const texts = (['land', 'air'] as const).map((raid) => formatLogMsg({ k: 'campRaid', raid }));
    expect(new Set(texts).size).toBe(2);
    for (const f of FACTIONS) {
      const s = createTutorial(f, 'special', SPECIAL_FINALE).tutorialState();
      const all = [s.titleEn, s.titleFi, s.bodyEn, s.bodyFi, s.tipEn!, s.tipFi!, ...s.checklist.flatMap((c) => [c.labelEn, c.labelFi])];
      for (const t of all) { expect(t.length).toBeGreaterThan(5); expect(t).not.toMatch(/mini(commander|komentaja)/i); }
      for (const c of s.checklist) expect(c.labelEn).not.toBe(c.labelFi);
    }
  });
});
