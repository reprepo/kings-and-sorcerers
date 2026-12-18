// Tekoälyvastustaja (docs/VAIHE6.md). Pelaa samalla Game-rajapinnalla kuin ihminen ja näkee vain oman näkymänsä.
import type { Game } from '../sim/types';
import { createAir, fleeByAir, kingAway, runAir, type Air } from './air';
import { createDeceit, runDeceit, trainTricksters, type Deceit } from './deceit';
import { createDefence, defend, findThreat, lastStand, outpostDefenders, type Defence } from './defence';
import { createEconomy, kingHome, runEconomy, type Economy } from './economy';
import { MINUTE, SECOND, gap } from './geo';
import { SKILLS, type Level } from './levels';
import { askSilent, createMind, look, type Mind } from './mind';
import type { FleetStats } from './fleet';
import { createNaval, fleeBySea, kingAbroad, runNaval, type Naval } from './naval';
import { Dice } from './rng';
import { createScouting, runScouting, type Scouting } from './scouting';
import { createTraining, runTraining, type Training } from './training';
import { createWar, homeTroops, runWar, type War } from './war';

export type { Level } from './levels';
export interface Ai {
  /** Kutsutaan kerran joka askeleella ennen ottelun etenemistä. */
  step(game: Game): void;
  /** Tekoälyn sisäinen tila testeille ja mittauksille (ei vaikuta peliin). null ennen ensimmäistä askelta. */
  inspect(): AiState | null;
}
/** Mitä tekoäly on tehnyt: ilmasodan ja laivaston tilastot sekä sodan vaihe. */
export interface AiState {
  war: { phase: string; launches: number; force: number };
  air: { raids: number; landings: number; flights: number };
  naval: (Naval['stats'] & { plan: number; voyages: string[]; fleet: FleetStats }) | null;
}

interface Brain { m: Mind; economy: Economy; training: Training; scouting: Scouting; defence: Defence; war: War; deceit: Deceit; air: Air; naval: Naval | null }

export function createAi(opts: { seed: string; level: Level }): Ai {
  const skill = SKILLS[opts.level], dice = new Dice(`${opts.seed}/${opts.level}`);
  let brain: Brain | null = null, clock = 0;
  return {
    step(game): void {
      const now = clock++;
      if (!brain) {
        const m = createMind(game, skill, dice);
        // Järjestys on sama kuin ennen Saaristoa: osat arpovat alkuarvonsa samasta nopasta.
        brain = { m, economy: createEconomy(), training: createTraining(m), scouting: createScouting(m), defence: createDefence(), war: createWar(m), deceit: createDeceit(), air: createAir(), naval: null };
        if (m.isles) brain.naval = createNaval(m, brain.war);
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
    inspect(): AiState | null {
      if (!brain) return null;
      const { war, air, naval } = brain;
      return {
        war: { phase: war.phase, launches: war.launches, force: war.force.size },
        air: { raids: air.raids, landings: air.landings, flights: air.flights },
        naval: naval ? { ...naval.stats, plan: naval.plan, fleet: naval.fleet.stats, voyages: naval.voyages.map((v) => `${v.kind}:${v.phase}:${v.riders.length}${v.site ? `@${v.site.x},${v.site.y}` : ''}`) } : null,
      };
    },
  };
}

function fight({ m, defence, war, air, naval }: Brain): void {
  if (m.tick > MINUTE && lastStand(m, defence)) return;
  let home = homeTroops(m, war), threat = findThreat(m, home);
  // Laajennukseen hyökätään: sen lähellä olevat joukot puolustavat, ja kotijoukot tulevat apuun.
  if (threat && gap(threat.at, m.home) >= 20) { home = outpostDefenders(m, home, threat.at, war.force); threat = findThreat(m, home); }
  const flying = fleeByAir(m, air, threat); // kuningas pakenee ilmateitse: puolustus ei käske sitä
  const sailing = naval !== null && !flying && fleeBySea(m, naval, threat); // tai meritse (Saaristo)
  if (threat) defend(m, defence, threat, home, flying || sailing);
  else if (m.tick - m.alarm > 5 * SECOND && !kingAway(air) && !sailing && !kingAbroad(m)) kingHome(m);
  runWar(m, war, threat ? threat.power - threat.ours : 0);
  runAir(m, air, war);
  if (naval) runNaval(m, naval, threat); // sodan jälkeen: maihin nousseet siirtyvät sodalle seuraavalla ajatuksella
}
