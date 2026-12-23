// Pelin julkinen rajapinta. Käyttöliittymä tuo säännöistä vain tämän, types.ts:n ja data.ts:n.
import { formatLieMsg } from '../i18n';
import { buildingView, gearSeen, canPlace, commandUnits, donateResources, planFormation, planRoute, refresh, syncHoldings } from './belief';
import { canTrain, cancelBuild, cancelTrain, cancelTrainKind, missingFor, setProdMode, setQuota, setRally, setRepeat, train } from './buildings';
import { forgeLetter, forgeSketch, forgeryLieEntries, openLetter, openSketch } from './deceit';
import { lieEntriesOf } from './envoy';
import { corpseView } from './corpses';
import { perchOf, roosting } from './pigeons';
import { areaView } from './weather';
import { release } from './magic';
import { aimTower } from './combat';
import { createDevHandle, forgetCaches } from './dev';
import { openImage, takeImage } from './image';
import { createScenario, practice, type Scenario } from './scenario';
import type { Stage } from './staging';
import { createTutorialDirector, TUTORIAL_SEED } from './tutorial';
import { createSeaDirector, SEA_SEED } from './tutorial-sea';
import { createSpecialDirector, SPECIAL_SEED } from './tutorial-special';
import { iceRisky, type ClimateOptions } from './climate';
import { stepScenario } from './sim';
import { MAP_SIZE, T, type BuildingKind, type Chart, type CommandSpec, type DevHandle, type Faction, type ForgeResult, type Game, type GameView, type Letter, type LetterView, type MapEdit, type MatchHandle, type MatchSetup, type PlaceResult, type PlayerId, type ProdMode, type ProductKind, type RallyPoint, type RevealView, type ShowcaseMatch, type SpectatorMode, type TrainResult, type TutorialGame, type TutorialPart, type TutorialUiEvent, type UnitKind, type Vec } from './types';
import { buildOmniscientView, buildSpectatorView, buildView, sideOf } from './view';
import type { Player } from './world';

// Saaret ja merialueet: käyttöliittymä ja tekoäly voivat laskea ne omasta kartastaan (Chart.terrain). Ks. regions.ts.
export { computeRegions, isSea, islandAt, sameIsland, sameSea, seaAt, seaSideOf, seasOf, shoreAt, type Regions, type SeaSide } from './regions';

/** Harjoitusottelu: pelaaja 0 scriptiä vastaan. */
export const createGame = (
  seed: string, faction: Faction = 'brute', mapSize: number = MAP_SIZE,
  seasons = true, dayNight = true, climate: Partial<ClimateOptions> = {},
): Game =>
  createMatch(practice(seed, faction, mapSize, seasons, dayNight, climate)).seat(0);

export { devBuildings, devUnits } from './dev';
export { practice };

/** Yksinpelin ottelu, jossa on mukana devmoden rajapinta. Ennen kuin sitä käytetään, ottelu on sama kuin createMatchissa. */
export function createLocalMatch(setup: MatchSetup): { match: MatchHandle; dev: DevHandle } {
  const { match, dev } = buildMatch(setup);
  return { match, dev };
}

export function createMatch(setup: MatchSetup): MatchHandle {
  return buildMatch(setup).match;
}

/**
 * Interaktiivinen tutoriaaliottelu: part 'basics' = perusteet, 'special' = Erikoisjoukot, 'sea' = Saaristo.
 * startStep = Erikoisjoukkojen tai Saariston vaihe, josta aloitetaan: aiemmat vaiheet ohitetaan valmiiksi tehtyinä (hävityn vaiheen uusinta).
 */
export function createTutorial(faction: Faction = 'brute', part: TutorialPart = 'basics', startStep = 0): TutorialGame {
  const { scenario: s, director } = part === 'sea' ? createSeaDirector(faction, startStep)
    : part === 'special' ? createSpecialDirector(faction, startStep) : createTutorialDirector(faction);
  let version = 0;
  const dirty = (): number => ++version;
  const match: MatchHandle & { over: boolean } = {
    over: false,
    get tick() { return s.world.tick; },
    step(): void {
      if (match.over) return;
      match.over = stepScenario(s);
      if (!match.over) {
        director.afterStep();
        if (s.world.players[0]!.belief) {
          syncHoldings(s.world, s.world.players[0]!.belief);
        }
      }
      dirty();
    },
    resign(id: PlayerId): void {
      const p = s.world.players[id];
      if (p) { p.left = true; p.king.hp = 0; p.king.dead = true; }
    },
    seat(): Game { return base; },
  };
  const base = createSeat({ basics: TUTORIAL_SEED, special: SPECIAL_SEED, sea: SEA_SEED }[part], s, match, 0, true, () => version, dirty);
  return {
    ...base,
    command(spec: CommandSpec): void {
      if (!director.onCommand(spec)) return;
      base.command(spec);
      dirty();
    },
    canTrain(buildingId: number, kind: ProductKind): TrainResult {
      if (!director.onTrain(kind)) return 'notPossible';
      return base.canTrain(buildingId, kind);
    },
    train(buildingId: number, kind: ProductKind, count?: number): TrainResult {
      if (!director.onTrain(kind)) return 'notPossible';
      const res = base.train(buildingId, kind, count);
      dirty();
      return res;
    },
    release(unitId: number): void {
      if (!director.onRelease(unitId)) return;
      base.release(unitId);
      dirty();
    },
    forgeSketch(unitId: number, edits: MapEdit[]): ForgeResult {
      if (!director.state().permissions.commands.forgeSketch) return 'notPossible';
      const res = base.forgeSketch(unitId, edits);
      if (res === 'ok' && edits.length > 0) director.onForgeSketch();
      dirty();
      return res;
    },
    forgeLetter(unitId: number, letter: Letter): ForgeResult {
      if (!director.state().permissions.commands.forgeLetter) return 'notPossible';
      const res = base.forgeLetter(unitId, letter);
      if (res === 'ok') director.onForgeLetter(unitId, letter);
      dirty();
      return res;
    },
    tutorialState: () => director.state(),
    notifyTutorial(event: TutorialUiEvent): void {
      director.notify(event);
      dirty();
    },
  };
}

export type { Stage };

/** Taustaesittelyyn tarkoitettu ottelu, josta saa myös kaikkinäkevän live-näkymän. stage = valmis alkuasetelma. */
export function createShowcase(setup: MatchSetup, stage?: Stage): ShowcaseMatch {
  const { match, scenario, getTerrainVersion } = buildMatch(setup, stage);
  return {
    get over() { return match.over; },
    get tick() { return match.tick; },
    step: () => match.step(),
    resign: (id) => match.resign(id),
    seat: (id) => match.seat(id),
    omniscientView: (perspective: PlayerId = 0) => buildOmniscientView(scenario.world, perspective, getTerrainVersion()),
  };
}

function buildMatch(setup: MatchSetup, stage?: Stage): { match: MatchHandle; dev: DevHandle; scenario: Scenario; getTerrainVersion: () => number } {
  const s = createScenario(setup, stage);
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
      for (const p of resigned) { p.left = true; p.king.hp = 0; p.king.dead = true; }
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
    eliminated(id: PlayerId): boolean {
      const w = s.world, p = w.players[id];
      if (!p || !w.ffa) return false;
      return (p.heir !== null ? w.players[p.heir]! : p).eliminated; // näkymä on perijän, kun sellainen on
    },
    checksum(): string {
      const w = s.world;
      let h = 2166136261;
      const add = (n: number): void => { h = Math.imul(h ^ (Math.round(n * 4096) | 0), 16777619); };
      add(w.tick); add(w.rng.state); add(w.units.length); add(w.buildings.length);
      for (const p of w.players) { add(p.gold); add(p.wood); }
      for (const u of w.units) { add(u.id); add(u.x); add(u.y); add(u.hp); }
      for (const b of w.buildings) { add(b.id); add(b.hp); add(b.progress); }
      return (h >>> 0).toString(36);
    },
    forget: forgetCaches,
    takeImage(extra) {
      return { tick: s.world.tick, over: match.over, terrainVersion, resigned: [...resigned].map((p) => p.id), state: takeImage([s, ...extra]) };
    },
    openImage(image, extra) {
      openImage(image.state, [s, ...extra]);
      match.over = image.over;
      terrainVersion = image.terrainVersion;
      resigned.clear();
      for (const id of image.resigned) resigned.add(s.world.players[id]!);
      forgetCaches();
      dirty();
    },
  };
  const seats = setup.players.map((p, i) => (p.control === 'seat' ? createSeat(setup.seed, s, match, i as PlayerId, alone, () => version, dirty) : null));
  const dev = createDevHandle(s, {
    dirty: () => { dirty(); terrainVersion++; },
    over: () => match.over,
    setOver: (over) => { match.over = over; resigned.clear(); },
  });
  return { match, dev, scenario: s, getTerrainVersion: () => terrainVersion };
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
    remembered: () => b.sighted,
    planRoute(unitIds: number[], points: Vec[]): Vec[] {
      return match.over || spectating() ? [] : planRoute(b, unitIds, points, w.climate.mudActive ? w.climate.mudMask : null, iceRisky(w));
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
    train(buildingId: number, kind: ProductKind, count?: number): TrainResult {
      if (match.over || spectating()) return 'notPossible';
      const answer = train(w, me, buildingId, kind, b.resources.foodUsed, count);
      syncHoldings(w, b);
      cached = null;
      return answer;
    },
    cancelTrain(buildingId: number, index: number): void {
      if (match.over || spectating()) return;
      cancelTrain(w, me, buildingId, index);
      syncHoldings(w, b);
      cached = null;
      dirty();
    },
    cancelTrainKind(buildingId: number, kind: ProductKind, count?: number): boolean {
      if (match.over || spectating()) return false;
      const ok = cancelTrainKind(w, me, buildingId, kind, count);
      if (ok) { syncHoldings(w, b); cached = null; dirty(); }
      return ok;
    },
    setProdMode(buildingId: number, mode: ProdMode): boolean {
      if (match.over || spectating()) return false;
      const ok = setProdMode(w, me, buildingId, mode);
      if (ok) { syncHoldings(w, b); cached = null; dirty(); }
      return ok;
    },
    setQuota(buildingId: number, kind: UnitKind, target: number): boolean {
      if (match.over || spectating()) return false;
      const ok = setQuota(w, me, buildingId, kind, target);
      if (ok) { syncHoldings(w, b); cached = null; dirty(); }
      return ok;
    },
    cancelBuild(buildingId: number): void {
      if (match.over || spectating()) return;
      if (cancelBuild(w, me, buildingId)) {
        syncHoldings(w, b);
        cached = null;
        dirty();
      }
    },
    setRally(buildingId: number, rally: RallyPoint | null): void {
      if (match.over || spectating()) return;
      if (setRally(w, me, buildingId, rally)) {
        syncHoldings(w, b);
        cached = null;
        dirty();
      }
    },
    setRepeat(buildingId: number, on: boolean): void {
      if (match.over || spectating()) return;
      if (setRepeat(w, me, buildingId, on)) {
        syncHoldings(w, b);
        cached = null;
        dirty();
      }
    },
    aimTower(buildingId: number, at: Vec | null): void {
      if (match.over || spectating()) return;
      if (aimTower(w, me, buildingId, at)) {
        syncHoldings(w, b);
        cached = null;
        dirty();
      }
    },
    release(unitId: number): void {
      const u = w.byId.get(unitId);
      if (match.over || spectating() || !u?.thrall || u.master !== me || u.dead) return;
      release(w, u);
      u.pen = null; // itse vapautettu ei ole keskeytys
      refresh(w, b);
      cached = null;
    },
    donate(what: 'gold' | 'wood', to?: PlayerId): boolean {
      if (match.over || spectating()) return false;
      const ok = donateResources(w, me, what, to);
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
      return revealOf(s, me);
    },
  };
}

/** Koko totuus ottelun päätyttyä, myös se mitä piiloteltiin: miinat, ansat, kotona olevat kyyhkyt, ruumiit ja säävelhon loitsut. */
export function revealOf(s: Scenario, me: PlayerId): RevealView {
  const w = s.world;
  const { team } = w.players[me], told = s.envoys.map((e) => e.deception), fakes = w.forgeries;
  const lieEntries = [...s.envoys.flatMap(lieEntriesOf), ...forgeryLieEntries(w, me)];
  return {
    mapSize: w.mapSize,
    ...(w.mapKind === 'classic' ? {} : { mapKind: w.mapKind }),
    terrain: w.ground[team].slice(),
    whirlpools: w.whirlpools.map((wh) => ({ ...wh })),
    units: w.units.filter((u) => u.aboard === 0 || roosting(u)).map((u) => {
      const owner = w.players[u.owner], at = roosting(u) ? perchOf(w, u) : u;
      return {
        team: sideOf(team, owner), kind: u.kind, x: at.x, y: at.y, ...(u.landed ? { landed: true as const } : {}),
        ...(w.colored ? { faction: owner.faction, color: owner.color } : {}),
      };
    }),
    buildings: w.buildings.map((o) => {
      const owner = w.players[o.owner];
      return {
        ...buildingView(o), ...gearSeen(w, o), team: sideOf(team, o),
        ...(w.colored ? { faction: owner.faction, color: owner.color } : {}),
      };
    }),
    mines: w.mines.map((m) => ({ x: m.x, y: m.y, gold: m.gold, size: m.size })),
    seaMines: w.seaMines.filter((m) => !m.gone).map((m) => ({ id: m.id, team: sideOf(team, m), x: m.x, y: m.y })),
    corpses: w.corpses.map((c) => corpseView(w, team, c)),
    spellAreas: w.spellAreas.map((a) => areaView(w, a)),
    fakeBridgeTiles: [...told.flatMap((d) => d.fakeBridgeTiles), ...fakes.flatMap((f) => [...f.tiles].filter(([, t]) => t.now === T.BRIDGE).map(([i]) => i))],
    fakeMarks: [...told.flatMap((d) => d.fakeMarks), ...fakes.flatMap((f) => [...f.marks.values()])].map(({ x, y }) => ({ x, y })),
    lies: lieEntries.map((m) => formatLieMsg(m)),
    lieEntries,
  };
}
