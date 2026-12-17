// Tekoälyvastustaja (docs/VAIHE6.md). Pelaa samalla Game-rajapinnalla kuin ihminen ja näkee vain oman näkymänsä.
import type { Game } from '../sim/types';
import { createAir, fleeByAir, kingAway, runAir, type Air } from './air';
import { createDeceit, runDeceit, trainTricksters, type Deceit } from './deceit';
import { createDefence, defend, findThreat, lastStand, type Defence } from './defence';
import { createEconomy, kingHome, runEconomy, type Economy } from './economy';
import { MINUTE, SECOND } from './geo';
import { SKILLS, type Level } from './levels';
import { askSilent, createMind, look, type Mind } from './mind';
import { Dice } from './rng';
import { createScouting, runScouting, type Scouting } from './scouting';
import { createTraining, runTraining, type Training } from './training';
import { createWar, homeTroops, runWar, type War } from './war';

export type { Level } from './levels';
export interface Ai {
  /** Kutsutaan kerran joka askeleella ennen ottelun etenemistä. */
  step(game: Game): void;
}

interface Brain { m: Mind; economy: Economy; training: Training; scouting: Scouting; defence: Defence; war: War; deceit: Deceit; air: Air }

export function createAi(opts: { seed: string; level: Level }): Ai {
  const skill = SKILLS[opts.level], dice = new Dice(`${opts.seed}/${opts.level}`);
  let brain: Brain | null = null, clock = 0;
  return {
    step(game): void {
      const now = clock++;
      if (!brain) {
        const m = createMind(game, skill, dice);
        brain = { m, economy: createEconomy(), training: createTraining(m), scouting: createScouting(m), defence: createDefence(), war: createWar(m), deceit: createDeceit(), air: createAir() };
        runEconomy(m, brain.economy);
        return;
      }
      // Ajattelu jaetaan usealle askeleelle: taistelu useimmin, muut vuorotellen, jotta yksittäinen askel ei veny.
      const beat = Math.floor(now / skill.pace), part = now % skill.pace, half = skill.pace >> 1;
      if (part !== 0 && part !== half) return;
      look(brain.m);
      if (brain.m.v.result || brain.m.v.spectating || brain.m.v.own.length === 0) return;
      if (part === 0) fight(brain);
      else if (beat % 4 === 0) runEconomy(brain.m, brain.economy);
      else if (beat % 4 === 1) { runTraining(brain.m, brain.training); trainTricksters(brain.m); }
      else if (beat % 4 === 2) { askSilent(brain.m, (brain.war.phase === 'home' ? 45 : 80) * SECOND); runScouting(brain.m, brain.scouting); }
      else runDeceit(brain.m, brain.deceit, brain.war);
    },
  };
}

function fight({ m, defence, war, air }: Brain): void {
  if (m.tick > MINUTE && lastStand(m, defence)) return;
  const home = homeTroops(m, war), threat = findThreat(m, home);
  const flying = fleeByAir(m, air, threat); // kuningas pakenee ilmateitse: puolustus ei käske sitä
  if (threat) defend(m, defence, threat, home, flying);
  else if (m.tick - m.alarm > 5 * SECOND && !kingAway(air)) kingHome(m);
  runWar(m, war, threat ? threat.power - threat.ours : 0);
  runAir(m, air, war);
}
