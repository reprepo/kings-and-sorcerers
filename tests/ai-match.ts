// Tekoälyottelu testeihin: samat kutsut samassa järjestyksessä kuin palvelimella.
import { createAi, type Level } from '../src/ai/index';
import { createMatch } from '../src/sim/game';
import { TPS, type Faction, type GameView, type MatchHandle, type PlayerId } from '../src/sim/types';

export interface Side { faction: Faction; level: Level }
export interface Played { winner: 0 | 1 | null; minutes: number; match: MatchHandle; msPerStep: number }

/** each saa näkymät kerran sekunnissa. */
export function playAis(seed: string, sides: [Side, Side], maxMinutes: number, opts: { forgedStart?: boolean; each?: (views: GameView[]) => void } = {}): Played {
  const match = createMatch({ seed, players: sides.map((s, i) => ({ faction: s.faction, team: i as 0 | 1, control: 'seat' as const })), forgedStart: opts.forgedStart });
  const ais = sides.map((s, i) => createAi({ seed: `${seed}/${i}`, level: s.level }));
  let spent = 0;
  while (!match.over && match.tick < maxMinutes * 60 * TPS) {
    const from = performance.now();
    ais.forEach((ai, i) => ai.step(match.seat(i as PlayerId)));
    spent += performance.now() - from;
    match.step();
    if (opts.each && match.tick % TPS === 0) opts.each([0, 1].map((i) => match.seat(i as PlayerId).view()));
  }
  const won = [0, 1].map((i) => match.seat(i as PlayerId).view().result === 'won');
  return { winner: won[0] === won[1] ? null : won[0] ? 0 : 1, minutes: match.tick / TPS / 60, match, msPerStep: spent / match.tick / 2 };
}
