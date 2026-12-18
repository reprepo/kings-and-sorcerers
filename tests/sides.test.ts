// Epätasaiset puolet: esim. 1 vs. 2, 1 vs. 4 ja 2 vs. 4.
import { describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { createMatch } from '../src/sim/game';
import { createScenario } from '../src/sim/scenario';
import { MAP_SIZES, TPS, type Faction, type MatchSetup, type PlayerId, type Team, type TeamSpawnMode } from '../src/sim/types';
import { dist } from '../src/sim/world';

const sides = (seed: string, a: number, b: number, extra: Partial<MatchSetup> = {}): MatchSetup => ({
  seed,
  players: [
    ...Array.from({ length: a }, (_, i) => ({ faction: (i % 2 ? 'noble' : 'brute') as Faction, team: 0 as Team, control: 'seat' as const })),
    ...Array.from({ length: b }, (_, i) => ({ faction: (i % 2 ? 'brute' : 'noble') as Faction, team: 1 as Team, control: 'seat' as const })),
  ],
  ...extra,
});

describe('epätasaiset puolet', () => {
  it('1 vs. 2, 1 vs. 3 ja 3 vs. 1 toimivat kaikilla kartoilla, ja 5–6 pelaajaa vaatii suuren kartan', () => {
    for (const [a, b] of [[1, 2], [1, 3], [2, 1], [3, 1]] as const) {
      const w = createScenario(sides(`puolet-${a}-${b}`, a, b, { mapSize: MAP_SIZES.medium })).world;
      expect(w.players).toHaveLength(a + b);
      expect(w.ffa).toBe(false);
      expect(w.players.filter((p) => p.team === 0)).toHaveLength(a);
      const bases = w.players.map((p) => `${p.base.x},${p.base.y}`);
      expect(new Set(bases).size).toBe(a + b);
    }
    expect(() => createScenario(sides('puolet-pieni', 2, 4, { mapSize: MAP_SIZES.medium }))).toThrow(/suuren kartan/);
    expect(() => createScenario(sides('puolet-iso', 2, 4, { mapSize: MAP_SIZES.large }))).not.toThrow();
    expect(() => createScenario(sides('puolet-iso', 1, 5, { mapSize: MAP_SIZES.large }))).not.toThrow();
    expect(() => createScenario(sides('puolet-liikaa', 3, 4, { mapSize: MAP_SIZES.massive }))).toThrow();
  });

  it("'sides' pitää liittolaiset lähempänä toisiaan kuin vihollisia", () => {
    for (let i = 0; i < 6; i++) {
      const w = createScenario(sides(`puolet-ryhma-${i}`, 3, 3, { mapSize: MAP_SIZES.large })).world;
      const mine = w.players.filter((p) => p.team === 0), theirs = w.players.filter((p) => p.team === 1);
      const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;
      const intra = mean([...mine, ...theirs].flatMap((p, k, all) => all.slice(k + 1).filter((q) => q.team === p.team).map((q) => dist(p.base, q.base))));
      const inter = mean(mine.flatMap((p) => theirs.map((q) => dist(p.base, q.base))));
      expect(inter).toBeGreaterThan(intra);
    }
  });

  it("'random' ja Saaristo toimivat, ja sama asetelma tuottaa saman kartan", () => {
    for (const teamSpawn of ['sides', 'random'] as TeamSpawnMode[]) {
      const setup = sides('puolet-saaristo', 1, 3, { mapSize: MAP_SIZES.large, mapKind: 'archipelago', teamSpawn });
      const a = createScenario(setup).world, b = createScenario(setup).world;
      expect(a.players.map((p) => p.base)).toEqual(b.players.map((p) => p.base));
      expect(new Set(a.players.map((p) => `${p.base.x},${p.base.y}`)).size).toBe(4);
    }
  });

  it('1 vs. 2 tekoälyillä etenee, ja puoli häviää vasta kun sen kaikki kuninkaat ovat kaatuneet', () => {
    const m = createMatch(sides('puolet-ai', 1, 2));
    const seats = ([0, 1, 2] as PlayerId[]).map((id) => m.seat(id));
    const ais = seats.map((_, i) => createAi({ seed: `puolet-ai/${i}`, level: 'easy' }));
    const run = (s: number): void => {
      for (let t = 0; t < s * TPS; t++) { for (let i = 0; i < 3; i++) ais[i]!.step(seats[i]!); m.step(); }
    };
    run(10);
    m.resign(1);
    run(2);
    expect(m.over).toBe(false);
    expect(seats[1]!.view().spectating).toBe(true);
    m.resign(2);
    run(2);
    expect(m.over).toBe(true);
    expect(seats[0]!.view().result).toBe('won');
  });
});
