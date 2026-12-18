import { describe, expect, it } from 'vitest';
import { ShowcaseEngine, ViewPacker, ViewUnpacker, type EngineOut } from '../src/ui/showcase-engine';
import { laneGroups } from '../src/ui/showcase';
import { createShowcase } from '../src/sim/game';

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
