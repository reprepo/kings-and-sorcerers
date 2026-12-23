// Yksinpelin devmode: maailman muokkaus askelten välissä ja koko totuuden näyttäminen.
// Verkkopelin palvelin ei luo tätä rajapintaa, joten sääntöjä ei voi kytkeä siellä.
import { addGhost, buildingView, gearSeen, linkAllies, observeOwn, planningMap, seeWorld } from './belief';
import { addBuilding, canPlaceOn, clearSite, finishBuilding } from './buildings';
import { emptyChart } from './chart';
import { setDevClimate } from './climate';
import { forgetCombatCaches } from './combat';
import { corpseView } from './corpses';
import { BUILDINGS, TRAINING, isCaster, isShip, isSkeleton, manaMaxOf } from './data';
import { cancelAllDispatches } from './messengers';
import { changeTerrain, forgetMarchCache, halt, lookAround, stampBuildings } from './movement';
import { forgetNavalCaches } from './naval';
import { drop } from './orders';
import { OPEN, slotsAround, type Way } from './path';
import { perchOf, roosting } from './pigeons';
import { inRect, tilesOf } from './places';
import { updateRoutes } from './routes';
import { poseOf } from './shield';
import type { Scenario } from './scenario';
import { hitView, shotView } from './shots';
import { capture } from './snapshot';
import {
  T,
  type AllyBuildingView, type AllyView, type BuildingKind, type DevHandle, type DevLies, type DevPlayer, type DevRules, type DevSave, type DevThing,
  type EnemyBuildingView, type EnemyView, type GameView, type PlaceResult, type PlayerId, type TrainableKind, type UnitKind, type Vec,
} from './types';
import { flies, isTrainable, sketches } from './units';
import { friendlyMines, mineMarks, sideOf } from './view';
import { areaView } from './weather';
import { addUnit, dist, isPlaying, maxHpOf, rowsOn, stateOf, tileOf, vec, type Building, type Player, type Unit, type World } from './world';

const SPAWN_MAX = 200;   // kerralla luotavien joukkojen yläraja
const APART = 0.6;       // luodut joukot eivät tule tätä lähemmäs toisia
const PICK_REACH = 1.1;  // näin läheltä klikkaus osuu joukkoon
const MOVED = 4;         // näin kauas siirtynyt joukko on kartalla väärässä paikassa

/** Ottelun osat, jotka eivät ole maailmassa. dirty = näkymät ja maasto lasketaan uudestaan. */
export interface DevHooks { dirty(): void; over(): boolean; setOver(over: boolean): void }

const DRY = new Map<number, Uint8Array>(); // pelkkää ruohoa: lentäville kelpaa mikä tahansa ruutu
const openGround = (size: number): Uint8Array => {
  let map = DRY.get(size);
  if (!map) DRY.set(size, (map = new Uint8Array(size * size)));
  return map;
};
const wayFor = (w: World, kind: UnitKind): Way => (flies(kind) ? 'fly' : isShip(kind) ? 'sail' : rowsOn(w.mapKind, kind) ? 'row' : 'walk');

/** Vapaat paikat pisteen ympäriltä. Tyhjä, jos lähistöllä ei ole sopivaa maastoa. */
function freeSpots(w: World, owner: Player, kind: UnitKind, at: Vec, count: number, moving: ReadonlySet<number> = new Set()): Vec[] {
  const way = wayFor(w, kind), ground = way === 'fly' ? openGround(w.mapSize) : w.ground[owner.team]!;
  const around = slotsAround(ground, at, count * 2 + 30, undefined, false, way === 'fly' ? 'walk' : way === 'walk' ? 'walk' : way === 'sail' ? 'sail' : 'row');
  const taken = new Set<number>(), out: Vec[] = [];
  for (const p of around) {
    const t = tileOf(p, w.mapSize);
    if (taken.has(t) || OPEN[way][ground[t]!] !== 1) continue;
    taken.add(t);
    if (w.units.some((u) => !u.dead && !moving.has(u.id) && u.aboard === 0 && flies(u.kind) === (way === 'fly') && Math.abs(u.x - p.x) < APART && Math.abs(u.y - p.y) < APART)) continue;
    out.push(p);
    if (out.length === count) break;
  }
  return out;
}

/** Maailma muuttui askelten välissä: jokaisen pelaajan tieto päivitetään kuten askeleen lopussa. */
function inform(w: World): void {
  const seats = w.players.filter((p) => p.belief && p.heir === null && !p.eliminated);
  for (const p of seats) observeOwn(w, p.belief!);
  linkAllies(w);
  for (const p of seats) { seeWorld(w, p.belief!); updateRoutes(w, p.belief!); }
  w.news = []; w.changed = [];
}

/** Kaikki simulaation välitulokset uusiksi: maailma on muuttunut askelten välissä. */
export function forgetCaches(): void { forgetCombatCaches(); forgetMarchCache(); forgetNavalCaches(); }

/** Poistaa yksikön ilman kuolemaa: kukaan ei kuule siitä mitään. */
function erase(w: World, u: Unit): void {
  if (u.dispatches.length > 0) cancelAllDispatches(w, u);
  if (u.aboard) { const c = w.byId.get(u.aboard); if (c) c.cargo = c.cargo.filter((id) => id !== u.id); }
  w.units = w.units.filter((o) => o !== u);
  w.byId.delete(u.id);
  for (const p of w.players) {
    const b = p.belief;
    if (!b) continue;
    b.ghosts.delete(u.id);
    for (const order of b.pending) order.unitIds = order.unitIds.filter((id) => id !== u.id);
    b.pending = b.pending.filter((order) => order.unitIds.length > 0);
    b.expected = b.expected.filter((e) => e.courierId !== u.id);
    if (b.chart.marks.delete(u.id)) b.chartVersion++;
  }
}
function eraseBuilding(w: World, o: Building): void {
  w.buildings = w.buildings.filter((b) => b !== o);
  clearSite(w, o);
  for (const p of w.players) if (p.belief?.chart.buildings.delete(o.id)) p.belief.chartVersion++;
}

function place(w: World, owner: Player, kind: UnitKind, at: Vec): Unit {
  const b = owner.belief, u = addUnit(w, owner.id, kind, at, b ? planningMap(b).slice() : undefined);
  if (b) {
    stampBuildings(w, u);
    if (sketches(kind)) u.sketch = emptyChart(w.mapSize);
  }
  return u;
}
/** Omistaja tietää luodun joukon, vaikka se olisi kaukana yhteydestä. */
function makeKnown(w: World, us: readonly Unit[]): void {
  for (const u of us) {
    const b = w.players[u.owner]!.belief;
    if (b && !b.ghosts.has(u.id)) addGhost(b, u, false, w.tick);
  }
}

export function createDevHandle(s: Scenario, hooks: DevHooks): DevHandle {
  const w = s.world;
  /** Muokkaus askelten välissä. Edellisen askeleen tapahtumat eivät saa kuulua toiseen kertaan. */
  function edit<R>(change: () => R): R {
    w.news = []; w.changed = []; w.fallen = []; w.hits = [];
    forgetCaches(); staleTruth(w);
    const out = change();
    inform(w);
    hooks.dirty();
    return out;
  }
  const units = (ids: readonly number[]): Unit[] => ids.map((id) => w.byId.get(id)).filter((u): u is Unit => u !== undefined && !u.dead);
  const houses = (ids: readonly number[]): Building[] => { const set = new Set(ids); return w.buildings.filter((b) => set.has(b.id) && b.hp > 0); };
  const isKing = (u: Unit): boolean => w.players.some((p) => p.king === u);
  const thingOf = (id: number): DevThing | null => {
    const u = w.byId.get(id);
    if (u && !u.dead) return { id, type: 'unit', kind: u.kind, owner: u.owner, x: u.x, y: u.y, hp: Math.ceil(u.hp), maxHp: maxHpOf(w, u), state: stateOf(u), known: w.players[u.owner]!.name };
    const b = w.buildings.find((o) => o.id === id && o.hp > 0);
    return b ? { id, type: 'building', kind: b.kind, owner: b.owner, x: b.x + b.size / 2, y: b.y + b.size / 2, hp: Math.ceil(b.hp), maxHp: b.maxHp, state: null, known: w.players[b.owner]!.name } : null;
  };

  return {
    get rules() { return w.dev; },
    setRules(rules: DevRules | null): void {
      const linked = !w.dev?.contact && rules?.contact === true;
      w.dev = rules ? { ...rules } : null;
      const b = rules ? w.players[rules.who]?.belief : null;
      // Yhteys kaikkiin alkaa: kaatuneiden joukkojen vanhat tiedot poistuvat samalla.
      if (b && linked) for (const g of [...b.ghosts.values()]) if (!w.byId.has(g.id)) b.ghosts.delete(g.id);
      if (rules?.mana) for (const u of w.units) if (isCaster(u.kind) && u.master === rules.who) u.mana = manaMaxOf(u.kind);
      if (!hooks.over()) edit(() => undefined);
      hooks.dirty();
    },
    players: (): DevPlayer[] => w.players.map((p) => ({ id: p.id, name: p.name, faction: p.faction, team: p.team, color: p.color, seat: p.control === 'seat', playing: isPlaying(w, p) && (w.dev?.endless || !p.king.dead) })),
    truth: (view, me) => truthOf(w, view, me),
    lies: (me) => liesOf(s, me),
    pick(at: Vec): DevThing | null {
      let best: Unit | null = null, bestD = PICK_REACH;
      for (const u of w.units) {
        if (u.dead || u.aboard) continue;
        // Kuva nousee paikastaan ylöspäin, lentävän vielä enemmän.
        const top = u.y - (flies(u.kind) ? 1.6 : 0.8), d = dist(at, { x: u.x, y: Math.max(top, Math.min(u.y, at.y)) });
        if (d < bestD) { best = u; bestD = d; }
      }
      if (best) return thingOf(best.id);
      const b = w.buildings.find((o) => o.hp > 0 && inRect(at, o));
      return b ? thingOf(b.id) : null;
    },
    thing: thingOf,
    count: () => ({ units: w.units.length, buildings: w.buildings.length }),

    spawnUnits(owner, kind, count, at): number {
      const p = w.players[owner];
      if (!p || p.eliminated || p.heir !== null || !isTrainable(kind) || !Number.isFinite(count)) return 0;
      if ((TRAINING[kind].faction ?? p.faction) !== p.faction || (isShip(kind) && w.mapKind !== 'archipelago')) return 0;
      const n = Math.max(0, Math.min(SPAWN_MAX, Math.floor(count)));
      let made: Unit[] = [];
      return edit(() => {
        made = freeSpots(w, p, kind, at, n).map((spot) => place(w, p, kind, spot));
        makeKnown(w, made);
        return made.length;
      });
    },
    spawnBuilding(owner, kind, at): PlaceResult {
      const p = w.players[owner];
      if (!p || p.eliminated || p.heir !== null) return 'blocked';
      const result = canPlaceOn(w.ground[p.team]!, kind, at, w.mapKind);
      if (result !== 'ok') return result;
      edit(() => finishBuilding(w, addBuilding(w, owner, kind, at.x, at.y)));
      return 'ok';
    },
    remove: (ids) => edit(() => {
      const us = units(ids).filter((u) => !isKing(u)), bs = houses(ids);
      for (const u of us) { for (const c of units(u.cargo)) erase(w, c); erase(w, u); }
      for (const b of bs) eraseBuilding(w, b);
      return us.length + bs.length;
    }),
    // Kuolema ja tuho käsitellään seuraavalla askeleella samoin kuin taistelussa.
    kill: (ids) => edit(() => {
      const us = units(ids), bs = houses(ids);
      for (const u of us) { u.hp = 0; u.dead = true; }
      for (const b of bs) b.hp = 0;
      return us.length + bs.length;
    }),
    heal: (ids) => edit(() => {
      const us = units(ids), bs = houses(ids).filter((b) => b.done);
      for (const u of us) u.hp = maxHpOf(w, u);
      for (const b of bs) b.hp = b.maxHp;
      return us.length + bs.length;
    }),
    teleport: (ids, at) => edit(() => {
      const moving = units(ids).filter((u) => u.aboard === 0), all = new Set(moving.map((u) => u.id));
      let n = 0;
      for (const u of moving) {
        const spot = freeSpots(w, w.players[u.owner]!, u.kind, at, 1, all)[0];
        all.delete(u.id); // jo siirretty vie paikkansa muilta
        if (!spot) continue;
        if (u.dispatches.length > 0) cancelAllDispatches(w, u);
        drop(u); halt(u);
        u.queue = [];
        u.x = u.px = spot.x; u.y = u.py = spot.y;
        u.post = vec(u); u.navTile = -1;
        for (const c of units(u.cargo)) { c.x = c.px = u.x; c.y = c.py = u.y; }
        lookAround(w, u);
        n++;
      }
      return n;
    }),
    /** Joukko syntyy uudelle omistajalle uutena, jolloin vanhan omistajan käskyt ja tiedot eivät jää siihen. */
    give: (ids, to) => edit(() => {
      const p = w.players[to];
      if (!p || p.eliminated || p.heir !== null) return 0;
      let n = 0;
      const made: Unit[] = [];
      for (const u of units(ids)) {
        if (u.owner === to || isKing(u) || u.aboard || u.cargo.length > 0) continue;
        if (isSkeleton(u.kind)) continue; // luuranko kuuluu nostajalleen
        if (isTrainable(u.kind) && (TRAINING[u.kind].faction ?? p.faction) !== p.faction) continue; // toisen puolen erikoisjoukko
        const share = u.hp / maxHpOf(w, u);
        erase(w, u);
        const next = place(w, p, u.kind, vec(u));
        next.hp = Math.max(1, share * maxHpOf(w, next));
        next.mana = u.mana;
        made.push(next);
        n++;
      }
      makeKnown(w, made);
      for (const b of houses(ids)) {
        if (b.owner === to) continue;
        b.owner = to; b.team = p.team;
        b.queue = []; b.rally = null; b.target = 0;
        delete b.repeat; delete b.quota; delete b.prodMode; delete b.aim;
        changeTerrain(w, tilesOf(b, w.mapSize), b.kind === 'gate' && b.done ? T.GATE : T.BUILDING, to, T.BUILDING);
        for (const o of w.players) if (o.belief?.chart.buildings.delete(b.id)) o.belief.chartVersion++;
        n++;
      }
      return n;
    }),
    addResources: (owner, gold, wood) => edit(() => {
      const p = w.players[owner];
      if (!p || !Number.isFinite(gold) || !Number.isFinite(wood)) return;
      p.gold = Math.max(0, p.gold + Math.round(gold));
      p.wood = Math.max(0, p.wood + Math.round(wood));
    }),
    setClimate: (change) => edit(() => setDevClimate(w, change)),
    finish(me, won): void {
      const { team } = w.players[me]!;
      if (w.dev) w.dev = { ...w.dev, endless: false };
      for (const p of w.players) if ((p.team === team) !== won && !p.king.dead) { p.king.hp = 0; p.king.dead = true; }
      forgetCaches();
      hooks.dirty();
    },
    save(extra): DevSave {
      const over = hooks.over(), back = capture([s, ...extra]);
      return {
        tick: w.tick,
        restore(): void {
          const rules = w.dev && { ...w.dev }; // kytkimet jäävät sellaisiksi kuin ne nyt ovat
          back();
          w.dev = rules;
          hooks.setOver(over);
          forgetCaches(); staleTruth(w);
          hooks.dirty();
        },
      };
    },
  };
}

// ---- Totuus ----

function truthOf(w: World, view: GameView, me: PlayerId): GameView {
  const { team } = w.players[me]!, N = w.mapSize, ground = w.ground[team]!;
  const tag = (owner: Player): { owner: PlayerId; faction: Player['faction']; color: number } => ({ owner: owner.id, faction: owner.faction, color: owner.color });
  const known = new Map(view.own.map((o) => [o.id, o]));
  const enemies: EnemyView[] = [], allyUnits: AllyView[] = [];
  const own = view.own.flatMap((o) => {
    const u = w.byId.get(o.id);
    if (!u) return []; // kaatunut, josta pelaaja ei vielä tiedä
    if (o.live) return [o];
    const { landed: _l, fakeTree: _h, shieldWall: _w, stunned: _s, aboard: _a, cargo: _c, ...known } = o;
    return [{ ...known, x: u.x, y: u.y, px: u.px, py: u.py, hp: Math.ceil(u.hp), state: stateOf(u), burrowed: u.burrowed, ...poseOf(w, u), ...(u.landed ? { landed: true as const } : {}), ...(u.fakeTree ? { fakeTree: true as const } : {}), ...(u.aboard ? { aboard: u.aboard } : {}), ...(u.cargo.length > 0 ? { cargo: u.cargo.slice() } : {}), queue: u.current || u.queue.length > 0 ? o.queue : [], live: true }];
  });
  for (const u of w.units) {
    if (u.dead || (u.aboard && !roosting(u)) || known.has(u.id) || u.owner === me) continue;
    const home = roosting(u) ? perchOf(w, u) : null; // kotona oleva viestikyyhky näytetään rakennuksensa päällä
    const owner = w.players[u.owner]!;
    const base = { id: u.id, kind: u.kind, x: home?.x ?? u.x, y: home?.y ?? u.y, px: home?.x ?? u.px, py: home?.y ?? u.py, hp: Math.ceil(u.hp), maxHp: maxHpOf(w, u), state: stateOf(u), ...(w.colored ? tag(owner) : {}), ...(u.rowing ? { rowing: true as const } : {}), ...poseOf(w, u), ...(u.landed ? { landed: true as const } : {}), ...(u.fakeTree ? { fakeTree: true as const } : {}) };
    if (owner.team === team) allyUnits.push({ ...base, faction: owner.faction, burrowed: u.burrowed, ...(u.dived ? { submerged: true as const } : {}) });
    else enemies.push(base);
  }
  const enemyBuildings: EnemyBuildingView[] = [], allyBuildings: AllyBuildingView[] = [];
  for (const b of w.buildings) {
    if (b.owner === me) continue;
    const v = buildingView(b), owner = w.players[b.owner]!;
    const base = { id: v.id, kind: v.kind, x: v.x, y: v.y, size: v.size, hp: v.hp, maxHp: v.maxHp, progress: v.progress, ...(w.colored ? tag(owner) : {}), ...(b.dock ? { dock: b.dock } : {}), ...(b.wet ? { wet: b.wet } : {}), ...gearSeen(w, b) };
    if (owner.team === team) allyBuildings.push({ ...base, faction: owner.faction }); else enemyBuildings.push(base);
  }
  const workers = new Map(view.mines.map((m) => [m.tile, m.workers]));
  return {
    ...view, own, enemies, enemyBuildings, allyUnits, allyBuildings,
    chart: { ...view.chart, terrain: ground, marks: new Map(), buildings: new Map(), seaMines: mineMarks(w, team) }, seaMines: friendlyMines(w, w.players[me]!, true).seaMines ?? [], liveTerrain: ground, fakeTrees: [],
    chartVersion: view.chartVersion + truthEpoch(w), liveTerrainVersion: view.liveTerrainVersion + truthEpoch(w),
    lights: [...view.lights, { x: N / 2, y: N / 2, px: N / 2, py: N / 2, r: N }],
    mines: w.mines.map((m) => ({ tile: m.tile, x: m.x, y: m.y, size: m.size, gold: m.gold, maxGold: m.maxGold, workers: workers.get(m.tile) ?? 0, maxWorkers: m.maxWorkers, big: m.big, live: true, seenAt: w.tick })),
    trails: w.trails.map((t) => ({ x: t.x, y: t.y, tick: t.tick, team: sideOf(team, t) })),
    hits: w.hits.map(hitView), shots: w.shots.map((shot) => shotView(shot, true)),
    whirlpools: w.whirlpools.map((p) => ({ ...p })),
    snowMarks: w.climate.snowMarks.slice(), corpses: w.corpses.map((c) => corpseView(w, team, c)),
    spellAreas: w.spellAreas.map((a) => areaView(w, a)),
    iceBreaks: w.climate.iceBreaks.map(({ x, y, drowned, lead }) => ({ x, y, drowned, ...(lead ? { lead } : {}) })),
    omniscient: true,
  };
}

/** Oikea maasto muuttuu myös pelaajan tietämättä, joten piirto tarvitsee oman versionsa: summa maaston tarkistusluvusta. */
const epochs = new WeakMap<World, { tick: number; sum: number; n: number }>();
function staleTruth(w: World): void { const e = epochs.get(w); if (e) e.tick = -1; }
function truthEpoch(w: World): number {
  let e = epochs.get(w);
  if (e && e.tick === w.tick && w.changed.length === 0) return e.n;
  let sum = 0;
  for (const g of w.ground) for (let i = 0; i < g.length; i++) sum = (Math.imul(sum, 31) + g[i]!) | 0;
  if (!e) epochs.set(w, (e = { tick: w.tick, sum, n: 1_000_000 }));
  else { if (e.sum !== sum) e.n += 1000; e.sum = sum; e.tick = w.tick; }
  return e.n;
}

function liesOf(s: Scenario, me: PlayerId): DevLies {
  const w = s.world, p = w.players[me]!, b = p.belief, out: DevLies = { tiles: [], marks: [], houses: [] };
  if (!b) return out;
  const ground = w.ground[p.team]!, N = w.mapSize, told = s.envoys.filter((e) => e.owner === me).map((e) => e.deception);
  const mine = w.forgeries.filter((f) => f.owner === me);
  const forgedTiles = new Set([...told.flatMap((d) => d.fakeBridgeTiles), ...mine.flatMap((f) => [...f.tiles.keys()])]);
  const forgedHouses = new Set(mine.flatMap((f) => [...f.houses.keys()])), forgedMarks = new Set(mine.flatMap((f) => [...f.marks.keys()]));
  const fakeSpots = told.flatMap((d) => d.fakeMarks);
  const lit = planningMap(b); // valossa pelaaja näkee totuuden
  for (let i = 0; i < ground.length; i++) {
    if (lit[i] === T.UNKNOWN || lit[i] === ground[i]) continue;
    out.tiles.push({ x: i % N, y: Math.floor(i / N), believed: lit[i]!, real: ground[i]!, forged: forgedTiles.has(i) });
  }
  for (const m of b.chart.marks.values()) {
    const u = w.byId.get(m.id), forged = forgedMarks.has(m.id) || fakeSpots.some((f) => dist(f, m) < 0.01);
    if (!forged && u && !u.dead && dist(u, m) <= MOVED) continue;
    out.marks.push({ x: m.x, y: m.y, kind: m.kind, forged, now: u && !u.dead ? vec(u) : null });
  }
  for (const h of b.chart.buildings.values()) {
    if (w.buildings.some((o) => o.id === h.id && o.hp > 0)) continue;
    out.houses.push({ x: h.x, y: h.y, size: h.size, kind: h.kind, forged: forgedHouses.has(h.id) });
  }
  return out;
}

/** Saako lajin luoda pelaajalle tällä kartalla. */
export const devUnits = (faction: Player['faction'], archipelago: boolean): UnitKind[] =>
  (Object.keys(TRAINING) as TrainableKind[]).filter((k) => (TRAINING[k].faction ?? faction) === faction && (archipelago || !isShip(k)));
export const devBuildings = (archipelago: boolean): BuildingKind[] =>
  (Object.keys(BUILDINGS) as BuildingKind[]).filter((k) => BUILDINGS[k].maps?.includes(archipelago ? 'archipelago' : 'classic') ?? true);
