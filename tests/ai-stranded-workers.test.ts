// Tekoäly kutsuu takaisin työläiset, jotka ovat olleet kauan kuulumattomissa (h1-hard-3: kolme työläistä jäi täyden kaivoksen viereen
// minuutilla 16 ja seisoi ottelun loppuun, koska askSilent kysyi työläisiltä vain ruuan ollessa tiukalla).
import { expect, it, vi } from 'vitest';
import { createAi } from '../src/ai/index';
import { createMatch } from '../src/sim/game';
import type { Scenario } from '../src/sim/scenario';
import { TPS, type MatchSetup, type PlayerId } from '../src/sim/types';

const made = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('../src/sim/scenario', async (original) => {
  const real = await original<typeof import('../src/sim/scenario')>();
  return { ...real, createScenario: (setup: MatchSetup) => (made.last = real.createScenario(setup)) };
});

it('tekoäly hakee jouten seisovat, yhteyden ulkopuolella olevat työläiset takaisin töihin', () => {
  const seed = 'h1-hard-3';
  const match = createMatch({ seed, players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] });
  const w = (made.last as Scenario).world;
  const ais = [createAi({ seed: `${seed}/0`, level: 'hard' }), createAi({ seed: `${seed}/1`, level: 'hard' })];
  const idleSince = new Map<number, number>();
  let worst = 0;
  while (!match.over && match.tick < 26 * 60 * TPS) {
    ais.forEach((ai, i) => ai.step(match.seat(i as PlayerId)));
    match.step();
    if (match.tick % TPS !== 0) continue;
    const v = match.seat(0).view();
    for (const u of w.units) {
      if (u.dead || u.owner !== 0 || u.kind !== 'worker') continue;
      const stale = v.own.find((o) => o.id === u.id)?.live === false;
      const idle = !u.gather && !u.build && !u.active && !u.current && u.queue.length === 0 && !u.aboard;
      if (idle && stale) { if (!idleSince.has(u.id)) idleSince.set(u.id, match.tick); worst = Math.max(worst, match.tick - idleSince.get(u.id)!); }
      else idleSince.delete(u.id);
    }
  }
  expect(worst / TPS / 60).toBeLessThan(5);
}, 300_000);
