// Tekoälyvastustaja (docs/VAIHE6.md). Pelaa samalla Game-rajapinnalla kuin ihminen ja näkee vain oman näkymänsä.
import type { BuildingKind, Game, UnitKind, Vec } from '../sim/types';
import { createAir, fleeByAir, forgetAir, kingAway, runAir, type Air } from './air';
import { createCarts, runCarts, type Carts } from './carts';
import { createDeceit, runDeceit, trainTricksters, type Deceit } from './deceit';
import { createDefence, defend, findThreat, lastPush, lastStand, offIce, outpostDefenders, type Defence } from './defence';
import { createEconomy, kingHome, runEconomy, type Economy } from './economy';
import { MINUTE, SECOND, gap } from './geo';
import { createGriffins, runGriffins, type Griffins } from './griffins';
import { SKILLS, type Level } from './levels';
import { createMages, runMages, type Mages } from './mages';
import { askSilent, createMind, foeSite, look, type Mind } from './mind';
import { forgetFleet, type FleetStats } from './fleet';
import { createMinelayer, runMinelayer, type Minelayer } from './minelayer';
import { createNaval, fleeBySea, forgetNaval, kingAbroad, runNaval, type Naval } from './naval';
import { Dice } from './rng';
import { createScouting, runScouting, type Scouting } from './scouting';
import { createShields, runShields, type Shields } from './shields';
import { createTraining, runTraining, type Training } from './training';
import { createWar, forgetWar, homeTroops, runWar, type War } from './war';

export type { Level } from './levels';
export interface Ai {
  /** Kutsutaan kerran joka askeleella ennen ottelun etenemistä. */
  step(game: Game): void;
  /** Tekoälyn sisäinen tila testeille ja mittauksille (ei vaikuta peliin). null ennen ensimmäistä askelta. */
  inspect(): AiState | null;
  /** Mitä tekoäly aikoo ja uskoo. Vain luettavaksi (yksinpelin devmode). null ennen ensimmäistä askelta. */
  think(): AiThought | null;
  /** Olio, josta koko muisti löytyy, tilan tallennusta varten. */
  readonly memory: object;
  /** Unohtaa lasketut välitulokset, kun muisti on palautettu aiempaan tilaan. */
  forget(): void;
}
/** Tekoälyn aikeet ja käsitys vihollisesta sen omien havaintojen mukaan. */
export interface AiThought {
  level: Level; phase: string; launches: number; force: number; soldiers: number; workers: number;
  threatAgo: number | null;                          // askelia siitä, kun kotona nähtiin uhka
  beaten: boolean;                                   // uskoo vihollisen tukikohdan olevan hävitetty
  saving: { gold: number; wood: number };            // tähän säästetään
  home: Vec; foeBase: Vec | null; guesses: Vec[]; target: Vec | null; expansion: Vec | null;
  // foeBase = tiedossa oleva tukikohta, null = ei tiedetä. guesses = aloituspaikat, joista sitä silloin etsitään
  building: { kind: BuildingKind; at: Vec }[];       // tilatut työmaat
  foes: { kind: UnitKind; x: number; y: number; tick: number; seen: boolean; sketch: boolean }[];
  foeBuildings: { kind: BuildingKind; x: number; y: number; size: number }[];
  doubts: { at: Vec; checked: boolean }[];           // paikat, joissa kartta on ollut ristiriidassa
}
/** Mitä tekoäly on tehnyt: ilmasodan ja laivaston tilastot sekä sodan vaihe. */
export interface AiState {
  war: { phase: string; launches: number; force: number };
  air: { raids: number; landings: number; flights: number };
  recruits: { blown: number; traps: number; griffinRaids: number; caught: number; casts: Mages['casts']; mineRows: number; sweeps: number; pigeons: number }; // uusien joukkojen käyttö
  naval: (Naval['stats'] & { plan: number; voyages: string[]; fleet: FleetStats }) | null;
}

/** Uudet joukot (UUDET_JOUKOT.md, luku 10), kukin omassa tiedostossaan. */
interface Recruits { shields: Shields; carts: Carts; griffins: Griffins; mages: Mages; minelayer: Minelayer }
const createRecruits = (): Recruits => ({ shields: createShields(), carts: createCarts(), griffins: createGriffins(), mages: createMages(), minelayer: createMinelayer() });
interface Brain { m: Mind; economy: Economy; training: Training; scouting: Scouting; defence: Defence; war: War; deceit: Deceit; air: Air; naval: Naval | null; recruits: Recruits }

/** shift = montako askelta ajatteluvuorot ovat edellä. Saman ottelun tekoälyt ajattelevat eri askelilla, jottei yksikään askel veny. */
export function createAi(opts: { seed: string; level: Level; shift?: number }): Ai {
  const skill = SKILLS[opts.level], dice = new Dice(`${opts.seed}/${opts.level}`);
  const memory: { brain: Brain | null; clock: number; dice: Dice } = { brain: null, clock: opts.shift ?? 0, dice };
  return {
    memory,
    step(game): void {
      const now = memory.clock++;
      let brain = memory.brain;
      if (!brain) {
        const m = createMind(game, skill, dice);
        // Järjestys on sama kuin ennen Saaristoa: osat arpovat alkuarvonsa samasta nopasta.
        brain = memory.brain = { m, economy: createEconomy(), training: createTraining(m), scouting: createScouting(m), defence: createDefence(), war: createWar(m), deceit: createDeceit(), air: createAir(), naval: null, recruits: createRecruits() };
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
    forget(): void {
      if (!memory.brain) return;
      const { m, war } = memory.brain;
      forgetAir(m); forgetFleet(m); forgetNaval(m); forgetWar(war);
    },
    think(): AiThought | null {
      if (!memory.brain) return null;
      const { m, war, economy } = memory.brain, site = foeSite(m);
      return {
        level: opts.level, phase: war.phase, launches: war.launches, force: war.force.size, soldiers: m.soldiers.length, workers: m.workers.length,
        threatAgo: m.alarm > 0 ? m.tick - m.alarm : null, beaten: m.beaten, saving: { ...m.reserve },
        home: { ...m.home }, foeBase: site && { ...site }, guesses: site ? [] : m.foeHomes.map((p) => ({ ...p })), target: war.target && { ...war.target }, expansion: economy.expansion && { ...economy.expansion },
        building: economy.projects.map((p) => ({ kind: p.kind, at: { ...p.at } })),
        foes: [...m.foes.values()].map(({ kind, x, y, tick, seen, sketch }) => ({ kind, x, y, tick, seen, sketch })),
        foeBuildings: [...m.foeBuildings.values()].map(({ kind, x, y, size }) => ({ kind, x, y, size })),
        doubts: m.doubts.map((d) => ({ at: { ...d.at }, checked: d.checked })),
      };
    },
    inspect(): AiState | null {
      const { brain } = memory;
      if (!brain) return null;
      const { m, war, air, naval, recruits: r } = brain;
      return {
        war: { phase: war.phase, launches: war.launches, force: war.force.size },
        air: { raids: air.raids, landings: air.landings, flights: air.flights },
        recruits: { blown: r.carts.blown, traps: r.carts.traps.size, griffinRaids: r.griffins.raids, caught: r.griffins.caught, casts: { ...r.mages.casts }, mineRows: r.minelayer.rows, sweeps: r.minelayer.sweeps, pigeons: m.wings.total },
        naval: naval ? { ...naval.stats, plan: naval.plan, fleet: naval.fleet.stats, voyages: naval.voyages.map((v) => `${v.kind}:${v.phase}:${v.riders.length}${v.site ? `@${v.site.x},${v.site.y}` : ''}`) } : null,
      };
    },
  };
}

function fight({ m, defence, war, air, naval, recruits }: Brain): void {
  if (m.tick > MINUTE && lastStand(m, defence)) return;
  if (lastPush(m, defence)) { runAir(m, air, war); runGriffins(m, recruits.griffins); runMages(m, recruits.mages, war); return; }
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
  runShields(m, recruits.shields);
  runCarts(m, recruits.carts, war);
  runGriffins(m, recruits.griffins);
  runMages(m, recruits.mages, war);
  runMinelayer(m, recruits.minelayer);
  offIce(m, flying || sailing);
}
