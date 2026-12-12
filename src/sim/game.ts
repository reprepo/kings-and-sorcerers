// Pelin julkinen rajapinta. Käyttöliittymä tuo säännöistä vain tämän ja types.ts:n.
import { commandUnits, planRoute } from './belief';
import { createScenario } from './scenario';
import { stepScenario } from './sim';
import type { CommandSpec, Game, GameView, RevealView, Vec } from './types';
import { buildView } from './view';

export function createGame(seed: string): Game {
  const s = createScenario(seed);
  let result: GameView['result'] = null;
  let cached: GameView | null = null;

  return {
    seed,
    step(): void {
      if (result) return;
      result = stepScenario(s);
      cached = null;
    },
    command(spec: CommandSpec): void {
      if (result) return;
      commandUnits(s.world, s.belief, spec);
      cached = null;
    },
    view(): GameView {
      return (cached ??= buildView(s.belief, s.world.tick, result, s.world.bases[0], s.world.commanders[0]));
    },
    planRoute(unitIds: number[], points: Vec[]): Vec[] {
      return result ? [] : planRoute(s.belief, unitIds, points);
    },
    reveal(): RevealView {
      if (!result) throw new Error('Totuuden saa nähdä vasta ottelun päätyttyä.');
      const { fakeBridgeTiles, fakeMarks, removedMarks } = s.deception;
      const lies = [
        'Scoutin piirroksessa oli silta kohdassa, jossa siltaa ei ole.',
        `Oikean sillan luona ei ollut piirrokseen merkittyä ${fakeMarks.length} joukon armeijaa.`,
      ];
      if (removedMarks > 0) {
        lies.push(removedMarks === 1
          ? 'Väärän sillan läheltä oli pyyhitty pois yksi oikea vihollinen.'
          : `Väärän sillan läheltä oli pyyhitty pois ${removedMarks} oikeaa vihollista.`);
      }
      return {
        terrain: s.world.terrain.slice(),
        units: s.world.units.map((u) => ({ team: u.team, kind: u.kind, x: u.x, y: u.y })),
        fakeBridgeTiles: fakeBridgeTiles.slice(), fakeMarks: fakeMarks.map((p) => ({ ...p })), lies,
      };
    },
  };
}
