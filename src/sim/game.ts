// Pelin julkinen rajapinta. Käyttöliittymä tuo säännöistä vain tämän, types.ts:n ja data.ts:n.
import { formatLieMsg } from '../i18n';
import { buildingView, canPlace, commandUnits, donateResources, planFormation, planRoute, refresh, syncHoldings } from './belief';
import { canTrain, cancelTrain, missingFor, setRally, train } from './buildings';
import { forgeLetter, forgeSketch, forgeryLieEntries, openLetter, openSketch } from './deceit';
import { lieEntriesOf } from './envoy';
import { release } from './magic';
import { createScenario, practice, type Scenario } from './scenario';
import type { ClimateOptions } from './climate';
import { stepScenario } from './sim';
import { MAP_SIZE, T, type BuildingKind, type Chart, type CommandSpec, type Faction, type ForgeResult, type Game, type GameView, type Letter, type LetterView, type MapEdit, type MatchHandle, type MatchSetup, type PlaceResult, type PlayerId, type ProductKind, type RallyPoint, type RevealView, type ShowcaseMatch, type SpectatorMode, type TrainResult, type Vec } from './types';
import { buildOmniscientView, buildSpectatorView, buildView, sideOf } from './view';
import type { Player } from './world';

/** Harjoitusottelu: pelaaja 0 scriptiä vastaan. */
export const createGame = (
  seed: string, faction: Faction = 'brute', mapSize: number = MAP_SIZE,
  seasons = true, dayNight = true, climate: Partial<ClimateOptions> = {},
): Game =>
  createMatch(practice(seed, faction, mapSize, seasons, dayNight, climate)).seat(0);

export function createMatch(setup: MatchSetup): MatchHandle {
  return buildMatch(setup).match;
}

/** Taustaesittelyyn tarkoitettu ottelu, josta saa myös kaikkinäkevän live-näkymän. */
export function createShowcase(setup: MatchSetup): ShowcaseMatch {
  const { match, scenario, getTerrainVersion } = buildMatch(setup);
  return {
    get over() { return match.over; },
    get tick() { return match.tick; },
    step: () => match.step(),
    resign: (id) => match.resign(id),
    seat: (id) => match.seat(id),
    omniscientView: (perspective: PlayerId = 0) => buildOmniscientView(scenario.world, perspective, getTerrainVersion()),
  };
}

function buildMatch(setup: MatchSetup): { match: MatchHandle; scenario: Scenario; getTerrainVersion: () => number } {
  const s = createScenario(setup);
  const alone = setup.players.filter((p) => p.control === 'seat').length === 1;
  const resigned = new Set<Player>();
  let version = 0;
  let terrainVersion = 1;
  const dirty = (): number => ++version;
  const match: MatchHandle & { over: boolean } = {
    over: false,
    get tick() { return s.world.tick; },
    step(): void {
      if (match.over) return;
      for (const { king } of resigned) { king.hp = 0; king.dead = true; }
      match.over = stepScenario(s);
      if (s.world.changed.length > 0 || s.world.climate.terrainChanged) terrainVersion++;
    },
    resign(id: PlayerId): void {
      const p = s.world.players[id];
      if (p) resigned.add(p);
    },
    seat(id: PlayerId): Game {
      const game = seats[id];
      if (!game) throw new Error(`Ottelussa ei ole paikkaa pelaajalle ${id}.`);
      return game;
    },
    spectatorView(viewer: PlayerId, mode: SpectatorMode, target?: PlayerId): GameView {
      return buildSpectatorView(s.world, viewer, mode, target, terrainVersion);
    },
  };
  const seats = setup.players.map((p, i) => (p.control === 'seat' ? createSeat(setup.seed, s, match, i as PlayerId, alone, () => version, dirty) : null));
  return { match, scenario: s, getTerrainVersion: () => terrainVersion };
}

/** Yhden pelaajan paikka. Kaikki tieto tulee hänen omasta käsityksestään, tai katsojana liittolaisen käsityksestä. */
function createSeat(seed: string, s: Scenario, match: MatchHandle, me: PlayerId, alone: boolean, getVersion: () => number, dirty: () => number): Game {
  const w = s.world, player = w.players[me], b = player.belief!;
  let cached: GameView | null = null;
  let cachedSpectating = false;
  let cachedVer = -1;
  const spectating = (): boolean => player.heir !== null || player.eliminated;
  const activeBelief = () => (player.heir !== null ? w.players[player.heir].belief! : b);

  return {
    seed,
    step(): void {
      if (!alone) throw new Error('Monen paikan ottelu etenee vain MatchHandle.step()-kutsulla.');
      match.step();
    },
    command(spec: CommandSpec): void {
      if (match.over || spectating()) return;
      commandUnits(w, b, spec);
      cached = null;
    },
    view(): GameView {
      const spec = spectating(), ver = getVersion();
      if (cached?.tick === w.tick && cachedSpectating === spec && cachedVer === ver) return cached;
      cachedSpectating = spec;
      cachedVer = ver;
      return (cached = buildView(w, activeBelief(), spec));
    },
    planRoute(unitIds: number[], points: Vec[]): Vec[] {
      return match.over || spectating() ? [] : planRoute(b, unitIds, points);
    },
    planFormation(unitIds: number[], line: Vec[], from?: Vec): Vec[] {
      return match.over || spectating() ? [] : planFormation(b, unitIds, line, from);
    },
    canPlace(kind: BuildingKind, at: Vec): PlaceResult {
      return canPlace(activeBelief(), kind, at);
    },
    missingFor(kind: BuildingKind): BuildingKind | null {
      return missingFor(w, player.heir ?? me, kind);
    },
    canTrain(buildingId: number, kind: ProductKind): TrainResult {
      return match.over || spectating() ? 'notPossible' : canTrain(w, me, buildingId, kind, b.resources.foodUsed);
    },
    train(buildingId: number, kind: ProductKind): TrainResult {
      if (match.over || spectating()) return 'notPossible';
      const answer = train(w, me, buildingId, kind, b.resources.foodUsed);
      syncHoldings(w, b);
      cached = null;
      return answer;
    },
    cancelTrain(buildingId: number, index: number): void {
      if (match.over || spectating()) return;
      cancelTrain(w, me, buildingId, index);
      syncHoldings(w, b);
      cached = null;
    },
    setRally(buildingId: number, rally: RallyPoint | null): void {
      if (match.over || spectating()) return;
      if (setRally(w, me, buildingId, rally)) {
        syncHoldings(w, b);
        cached = null;
        dirty();
      }
    },
    release(unitId: number): void {
      const u = w.byId.get(unitId);
      if (match.over || spectating() || !u?.thrall || u.master !== me || u.dead) return;
      release(w, u);
      refresh(w, b);
      cached = null;
    },
    donate(what: 'gold' | 'wood'): boolean {
      if (match.over || spectating()) return false;
      const ok = donateResources(w, me, what);
      if (ok) { cached = null; dirty(); }
      return ok;
    },
    openSketch(unitId: number): Chart | null {
      return match.over || spectating() ? null : openSketch(w, me, unitId);
    },
    forgeSketch(unitId: number, edits: MapEdit[]): ForgeResult {
      if (match.over || spectating()) return 'notPossible';
      cached = null; // sorcererin mana muuttuu
      return forgeSketch(w, me, unitId, edits);
    },
    openLetter(unitId: number): LetterView | null {
      return match.over || spectating() ? null : openLetter(w, me, unitId);
    },
    forgeLetter(unitId: number, letter: Letter): ForgeResult {
      return match.over || spectating() ? 'notPossible' : forgeLetter(w, me, unitId, letter);
    },
    reveal(): RevealView {
      if (!match.over) throw new Error('Totuuden saa nähdä vasta ottelun päätyttyä.');
      const { team } = w.players[me], told = s.envoys.map((e) => e.deception), fakes = w.forgeries;
      const lieEntries = [...s.envoys.flatMap(lieEntriesOf), ...forgeryLieEntries(w, me)];
      return {
        mapSize: w.mapSize,
        terrain: w.ground[team].slice(),
        whirlpools: w.whirlpools.map((wh) => ({ ...wh })),
        units: w.units.map((u) => {
          const owner = w.players[u.owner];
          return {
            team: sideOf(team, owner), kind: u.kind, x: u.x, y: u.y,
            ...(w.ffa ? { faction: owner.faction, color: owner.color } : {}),
          };
        }),
        buildings: w.buildings.map((o) => {
          const owner = w.players[o.owner];
          return {
            ...buildingView(o), team: sideOf(team, o),
            ...(w.ffa ? { faction: owner.faction, color: owner.color } : {}),
          };
        }),
        mines: w.mines.map((m) => ({ x: m.x, y: m.y, gold: m.gold, size: m.size })),
        fakeBridgeTiles: [...told.flatMap((d) => d.fakeBridgeTiles), ...fakes.flatMap((f) => [...f.tiles].filter(([, t]) => t.now === T.BRIDGE).map(([i]) => i))],
        fakeMarks: [...told.flatMap((d) => d.fakeMarks), ...fakes.flatMap((f) => [...f.marks.values()])].map(({ x, y }) => ({ x, y })),
        lies: lieEntries.map((m) => formatLieMsg(m)),
        lieEntries,
      };
    },
  };
}
