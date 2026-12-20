// Erikoisjoukkotutoriaali pelattuna alusta voittoon yhtenä ottelua jatkavana pelinä: jokainen vaihe tehdään, mitään ei ohiteta.
import { describe, expect, it } from 'vitest';
import { createTutorial } from '../src/sim/game';
import { SPECIAL_STEPS } from '../src/sim/tutorial-special';
import { TPS, type Faction } from '../src/sim/types';
import { specialPlay } from './special-player';

const LIMIT = 40 * 60 * TPS;

describe('Erikoisjoukkotutoriaali: koko läpipeluu', () => {
  it.each<Faction>(['noble', 'brute'])('%s: vaiheet tulevat järjestyksessä ja ottelu päättyy voittoon', (faction) => {
    const g = createTutorial(faction, 'special'), play = specialPlay(g, faction), seen: string[] = [];
    const notify = g.notifyTutorial.bind(g);
    g.notifyTutorial = (e) => { expect(e).not.toBe('skip'); notify(e); };
    for (let t = 0; t < LIMIT && !g.view().result; t++) {
      const { stepId } = g.tutorialState();
      if (seen.at(-1) !== stepId) seen.push(stepId);
      play.next();
      g.step();
    }
    expect(seen).toEqual([...SPECIAL_STEPS]);
    expect(g.view().result).toBe('won');
  }, 180_000);
});
