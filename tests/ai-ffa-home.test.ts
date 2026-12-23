// FFA: tekoäly ei karsi vihollisen oikeaa aloituspaikkaa arvauksistaan (h4-f1: Noble/Brute/Noble vaikea, 166).
// Ennen ehdokas karsittiin, kun sen ±4 ruudun ympäristö oli nähty, vaikka oikea päärakennus oli ~8 ruudun päässä, eikä ottelu ratkennut.
import { expect, it, vi } from 'vitest';
import { createAi } from '../src/ai/index';
import { isMain } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import type { Scenario } from '../src/sim/scenario';
import { TPS, type MatchSetup, type PlayerId } from '../src/sim/types';

const made = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('../src/sim/scenario', async (original) => {
  const real = await original<typeof import('../src/sim/scenario')>();
  return { ...real, createScenario: (setup: MatchSetup) => (made.last = real.createScenario(setup)) };
});

type Brain = { m: { foeHomes: { x: number; y: number }[]; foeBuildings: Map<number, { owner?: number; x: number; y: number }> } };

it('FFA: tekoäly ei unohda vihollisen kotia, joka on yhä pystyssä', () => {
  const seed = 'h4-f1', sides = [['noble', 'hard'], ['brute', 'hard'], ['noble', 'hard']] as const;
  const match = createMatch({ seed, ffa: true, mapSize: 166, players: sides.map(([faction], i) => ({ faction, team: i as 0, control: 'seat' as const })) });
  const w = (made.last as Scenario).world;
  const ais = sides.map(([, level], i) => createAi({ seed: `${seed}/${i}`, level }));
  // Vihollisten kodit: ensimmäinen päärakennus. Niin kauan kuin koti on pystyssä, pelaaja 0 joko tietää sen tai arvaa sitä yhä.
  // Koko ottelu tarkistetaan 10 sekunnin välein. Ennen katsottiin vain loppua (32 min), ja tarkistus riippui siitä, että p2 oli jo
  // pudonnut ja p1:n koti pystyssä. Kun kartan väärennys muuttui ilmaiseksi (23.12.), ottelun kulku siirtyi: p0 tuhosi p1:n kodin
  // 31. minuutilla ja voitti vasta 45. minuutilla, joten mitään ei ollut unohdettu.
  const homes = new Map<number, { id: number; x: number; y: number }>(), lost: string[] = [];
  let checks = 0;
  while (!match.over && match.tick < 32 * 60 * TPS) {
    ais.forEach((ai, i) => ai.step(match.seat(i as PlayerId)));
    match.step();
    if (match.tick % (10 * TPS) !== 0) continue;
    const m = (ais[0].memory as { brain?: Brain }).brain?.m;
    if (!m) continue;
    for (const p of [1, 2]) {
      const b = w.buildings.find((o) => (homes.has(p) ? o.id === homes.get(p)!.id : o.owner === p && isMain(o.kind) && o.done));
      if (!b || w.players[p].eliminated) continue;
      const c = { x: b.x + b.size / 2, y: b.y + b.size / 2 }, near = (o: { x: number; y: number }): boolean => Math.hypot(o.x - c.x, o.y - c.y) < 20;
      homes.set(p, { id: b.id, ...c });
      checks++;
      if (!m.foeHomes.some(near) && ![...m.foeBuildings.values()].some(near)) lost.push(`${(match.tick / TPS / 60).toFixed(1)} min: p${p}`);
    }
  }
  expect(checks).toBeGreaterThan(200); // kodit olivat pystyssä suurimman osan ottelusta, joten tarkistus kattoi sen
  expect(lost).toEqual([]);
}, 900_000);
