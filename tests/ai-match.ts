// Tekoälyottelu testeihin: samat kutsut samassa järjestyksessä kuin palvelimella.
import { createAi, type Ai, type Level } from '../src/ai/index';
import { createMatch } from '../src/sim/game';
import { TPS, type CommandSpec, type Faction, type Game, type GameView, type MapKind, type MatchHandle, type MatchSetup, type PlayerId, type Team } from '../src/sim/types';

export interface Side { faction: Faction; level: Level; team?: Team }
export interface Played { winner: number | null; minutes: number; match: MatchHandle; msPerStep: number; peakMs: number; ais: Ai[] }
export interface PlayOpts {
  forgedStart?: boolean;
  each?: (views: GameView[], ais: Ai[]) => void; // saa näkymät kerran sekunnissa
  mapKind?: MapKind; mapSize?: number;
  ffa?: boolean;                         // kaikki kaikkia vastaan (puolet otetaan pelaajien numeroista)
  seasons?: boolean;
  spy?: (player: number, order: CommandSpec, view: GameView) => void; // näkee jokaisen tekoälyn käskyn ja näkymän, jonka se sai
}

/** Ottelu kahden tai useamman tekoälyn kesken. 1 vs. 1:ssä voittaja on 0 tai 1, muuten voittajan pelaajanumero. */
export function playAis(seed: string, sides: Side[], maxMinutes: number, opts: PlayOpts = {}): Played {
  const setup: MatchSetup = {
    seed, forgedStart: opts.forgedStart, mapKind: opts.mapKind, mapSize: opts.mapSize, ffa: opts.ffa, seasons: opts.seasons,
    players: sides.map((s, i) => ({ faction: s.faction, team: (s.team ?? i) as Team, control: 'seat' as const })),
  };
  const match = createMatch(setup);
  const ais = sides.map((s, i) => createAi({ seed: `${seed}/${i}`, level: s.level }));
  // Urkkija näkee käskyt ja näkymän, jonka perusteella ne annettiin. Ilman sitä tekoäly saa paikan sellaisenaan.
  const seats: Game[] = sides.map((_s, i) => {
    const seat = match.seat(i as PlayerId), spy = opts.spy;
    if (!spy) return seat;
    let seen: GameView | null = null;
    return { ...seat, view: () => (seen = seat.view()), command: (o: CommandSpec) => { if (seen) spy(i, o, seen); seat.command(o); } };
  });
  let spent = 0, peak = 0;
  while (!match.over && match.tick < maxMinutes * 60 * TPS) {
    for (let i = 0; i < ais.length; i++) {
      const from = performance.now();
      ais[i].step(seats[i]);
      const took = performance.now() - from;
      spent += took;
      if (took > peak) peak = took;
    }
    match.step();
    if (opts.each && match.tick % TPS === 0) opts.each(sides.map((_s, i) => match.seat(i as PlayerId).view()), ais);
  }
  const won = sides.map((_s, i) => match.seat(i as PlayerId).view().result === 'won');
  const winners = won.flatMap((w, i) => (w ? [i] : []));
  const winner = sides.length === 2 ? (won[0] === won[1] ? null : won[0] ? 0 : 1) : winners.length === 0 ? null : winners[0];
  return { winner, minutes: match.tick / TPS / 60, match, msPerStep: spent / match.tick / ais.length, peakMs: peak, ais };
}
