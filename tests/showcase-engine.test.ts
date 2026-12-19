import { describe, expect, it } from 'vitest';
import { ShowcaseEngine, ViewPacker, ViewUnpacker, type EngineOut } from '../src/ui/showcase-engine';
import { laneGroups } from '../src/ui/showcase';
import { createAi } from '../src/ai/index';
import { createShowcase } from '../src/sim/game';
import { TPS, type GameView } from '../src/sim/types';
import { isSoldier } from '../src/ui/logic';

const waitFor = async (cond: () => boolean, ms: number): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('aikakatkaisu');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('näkymän siirto säikeiden välillä', () => {
  it('jättää muuttumattomat maastotaulukot pois ja vastaanottaja palauttaa ne', () => {
    const match = createShowcase({ seed: 'pakkaus', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
    const packer = new ViewPacker(), unpacker = new ViewUnpacker();
    const first = match.omniscientView(0);
    const p1 = packer.pack(first);
    expect(p1.chart).toBe(first.chart);
    expect(p1.liveTerrain).toBe(first.liveTerrain);
    match.step();
    const second = match.omniscientView(0);
    const p2 = packer.pack(second);
    expect(second.chartVersion).toBe(first.chartVersion);
    expect(p2.chart).toBeUndefined();
    expect(p2.liveTerrain).toBeUndefined();
    unpacker.unpack(structuredClone(p1));
    const back = unpacker.unpack(structuredClone(p2))!;
    expect(back.tick).toBe(second.tick);
    expect(back.liveTerrain).toEqual(second.liveTerrain);
    expect(back.chart.terrain).toEqual(second.chart.terrain);
    expect(back.own.length).toBe(second.own.length);
    // Vastaanottaja ilman maastoa ei piirrä mitään.
    expect(new ViewUnpacker().unpack(structuredClone(p2))).toBeNull();
  });
});

describe('ShowcaseEngine', () => {
  it('lämmittää pikaklipin, toistaa sen todellisessa ajassa ja lopettaa pyydettäessä', async () => {
    const out: EngineOut[] = [];
    const engine = new ShowcaseEngine({
      post: (msg) => out.push(structuredClone(msg)),
      schedule: (fn, delayMs) => { setTimeout(fn, delayMs); },
      sliceMs: 30,
    });
    engine.handle({ t: 'init', lanes: ['quick'] });
    await waitFor(() => out.some((m) => m.t === 'ready'), 30_000);
    expect(out).toEqual([{ t: 'ready', lane: 'quick' }]);

    engine.handle({ t: 'play', lane: 'quick', mode: 'ink' });
    const scene = out.find((m) => m.t === 'scene');
    expect(scene).toMatchObject({ t: 'scene', lane: 'quick', info: { mode: 'ink', mapKind: 'classic', clip: 'any' } });
    await waitFor(() => out.filter((m) => m.t === 'frame').length >= 3, 5_000);
    const frames = out.filter((m): m is Extract<EngineOut, { t: 'frame' }> => m.t === 'frame');
    const ticks = frames.map((f) => f.view.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
    expect(ticks[ticks.length - 1]!).toBeGreaterThan((scene as Extract<EngineOut, { t: 'scene' }>).view.tick);

    // Toisto ei ole valmis toiseen kertaan: moottori kertoo, että klippi puuttuu.
    engine.handle({ t: 'play', lane: 'quick', mode: 'full' });
    expect(out[out.length - 1]).toEqual({ t: 'missing', lane: 'quick' });

    engine.handle({ t: 'stop' });
    engine.handle({ t: 'pause' });
    const count = out.length;
    await new Promise((r) => setTimeout(r, 200));
    expect(out.length).toBe(count);
  }, 60_000);

  it('laneGroups: jonot jaetaan säikeille ytimien mukaan, ja jokainen jono on mukana tasan kerran', () => {
    for (const cores of [1, 2, 3, 4, 16]) {
      const lanes = laneGroups(cores).flat().sort();
      expect(lanes).toEqual(['isles', 'quick', 'raid']);
    }
    expect(laneGroups(8)).toHaveLength(3);
    expect(laneGroups(2)).toHaveLength(1);
  });
});

describe('sivun ensimmäinen klippi', () => {
  const players = [{ faction: 'brute' as const, team: 0 as const, control: 'seat' as const }, { faction: 'noble' as const, team: 1 as const, control: 'seat' as const }];
  const soldiers = (v: GameView): number => [...v.own, ...v.enemies].filter((u) => isSoldier(u.kind)).length;

  it('lavastetussa ottelussa on heti päärakennukset ja työläiset, ja kahakassa taistellaan kolmessa sekunnissa', () => {
    for (const seed of ['alku1', 'alku2', 'alku3']) {
      const base = createShowcase({ seed, players }, 'base').omniscientView(0);
      expect(base.buildings.map((b) => b.kind)).toEqual(['main']);
      expect(base.enemyBuildings.map((b) => b.kind)).toEqual(['main']);
      expect(base.own.filter((u) => u.kind === 'worker')).toHaveLength(5);
      expect(soldiers(base)).toBe(0);

      const battle = createShowcase({ seed, players }, 'battle');
      const start = battle.omniscientView(0), units = [...start.own, ...start.enemies];
      expect(soldiers(start)).toBe(18);
      for (const a of units) for (const b of units) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.5);
      const seats = [battle.seat(0), battle.seat(1)], ais = seats.map((_, i) => createAi({ seed: `${seed}/${i}`, level: 'normal' }));
      let hits = 0;
      for (let i = 0; i < 3 * TPS; i++) { ais.forEach((ai, k) => ai.step(seats[k]!)); battle.step(); hits += battle.omniscientView(0).hits.length; }
      expect(hits).toBeGreaterThan(0);
    }
  });

  it('tavallinen ottelu ei muutu: ilman lavastusta alussa ei ole rakennuksia eikä työläisiä', () => {
    const v = createShowcase({ seed: 'alku1', players }).omniscientView(0);
    expect(v.buildings).toEqual([]);
    expect(v.own.some((u) => u.kind === 'worker')).toBe(false);
  });

  it('moottori antaa ensimmäisen klipin ilman lämmitystä, ja seuraava klippi on tavallinen', async () => {
    const out: EngineOut[] = [];
    const engine = new ShowcaseEngine({ post: (msg) => out.push(msg), schedule: (fn, ms) => { setTimeout(fn, ms); }, sliceMs: 30 });
    engine.handle({ t: 'init', lanes: ['quick'], opening: true });
    await waitFor(() => out.some((m) => m.t === 'ready'), 20_000);
    engine.handle({ t: 'play', lane: 'quick', mode: 'full' });
    const first = out.find((m) => m.t === 'scene') as Extract<EngineOut, { t: 'scene' }>;
    expect(first.view.tick).toBe(0);
    expect(first.info.season).toMatch(/summer|autumn/);

    await waitFor(() => out.filter((m) => m.t === 'ready').length === 2, 40_000);
    engine.handle({ t: 'play', lane: 'quick', mode: 'ink' });
    const scenes = out.filter((m): m is Extract<EngineOut, { t: 'scene' }> => m.t === 'scene');
    expect(scenes[1]!.view.tick).toBeGreaterThanOrEqual(130 * TPS);
    engine.handle({ t: 'pause' });
  }, 70_000);
});
