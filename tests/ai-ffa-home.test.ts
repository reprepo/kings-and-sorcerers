// FFA: tekoäly ei karsi viimeisen vihollisen oikeaa aloituspaikkaa arvauksistaan (h4-f1: Noble/Brute/Noble vaikea, 166).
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

it('FFA: tekoäly ei unohda viimeisen elossa olevan vihollisen tukikohtaa', () => {
  const seed = 'h4-f1', sides = [['noble', 'hard'], ['brute', 'hard'], ['noble', 'hard']] as const;
  const match = createMatch({ seed, ffa: true, mapSize: 166, players: sides.map(([faction], i) => ({ faction, team: i as 0, control: 'seat' as const })) });
  const w = (made.last as Scenario).world;
  const ais = sides.map(([, level], i) => createAi({ seed: `${seed}/${i}`, level }));
  while (!match.over && match.tick < 32 * 60 * TPS) { ais.forEach((ai, i) => ai.step(match.seat(i as PlayerId))); match.step(); }
  expect(w.players[2].eliminated).toBe(true);
  // 22.12.: pelaaja 0 löytää viimeisen vihollisen, tuhoaa sen tukikohdan ja voittaa 28 minuutissa. Silloin mitään ei ole unohtunut.
  if (match.over) { expect(w.players[0].king.dead).toBe(false); expect(w.players[1].king.dead).toBe(true); return; }
  const home = w.buildings.find((b) => b.owner === 1 && isMain(b.kind) && b.done)!; // p1:n kotipäärakennus, yhä pystyssä
  expect(home).toBeDefined();
  const m = (ais[0].memory as { brain: Brain }).brain.m;
  const c = { x: home.x + home.size / 2, y: home.y + home.size / 2 };
  const guessed = m.foeHomes.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 20);
  const known = [...m.foeBuildings.values()].some((b) => Math.hypot(b.x - c.x, b.y - c.y) < 20);
  expect(guessed || known).toBe(true);
}, 900_000);
