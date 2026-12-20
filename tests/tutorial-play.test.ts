// Perusteiden koko tutoriaali pelataan alusta voittoon tekemällä joka vaiheen tehtävät, ei ohittamalla (ERIKOISJOUKKOTUTORIAALI.md, luku 9).
import { expect, it } from 'vitest';
import { createTutorial } from '../src/sim/game';
import { BASIC_STEPS } from '../src/sim/tutorial';
import { TPS, type Faction, type TutorialUiEvent } from '../src/sim/types';
import { basicsPlay } from './basics-player';

const LIMIT = 40 * 60 * TPS;

it.each(['noble', 'brute'] as Faction[])('%s: pelaaja tekee kaikki 19 vaihetta järjestyksessä ja voittaa', (faction) => {
  const g = createTutorial(faction), seen: string[] = [], events: TutorialUiEvent[] = [];
  const play = basicsPlay({ ...g, notifyTutorial: (e) => { events.push(e); g.notifyTutorial(e); } }, faction);
  while (g.view().tick < LIMIT && g.view().result === null) {
    if (play.next().done) break;
    g.step();
    const { stepId } = g.tutorialState();
    if (seen.at(-1) !== stepId) seen.push(stepId);
  }
  expect(seen).toEqual([...BASIC_STEPS]);
  expect(g.view().result).toBe('won');
  expect(events).not.toContain('skip');
}, 120_000);
