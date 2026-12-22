// Rakentaa pelaajalle näytettävän näkymän. Lukee pelaajan tietoa (belief) ja maailmasta vain sen, mikä tiedetään aina:
// ajan, factionit, ottelun tuloksen, omat kehitystasot, aloituspaikan ja oman kuninkaan paikan.
import { buildingView, gearSeen, kingStatuses, labourOf, loftsOf, unitOf, type Belief } from './belief';
import { climateViewOf, isNightSpy } from './climate';
import { SPY_EXPOSED_TICKS } from './units';
import { corpseView } from './corpses';
import { NO_UPGRADES, hasAutocast, isCaster, isMain } from './data';
import { editionOf } from './deceit';
import { dutyOf } from './ferry';
import { idx, T, TPS, type AllyInfo, type AreaOrderView, type BuildingView, type EnemyBuildingView, type EnemyView, type GameView, type OwnView, type PlannedBuildView, type PlayerId, type PlayerSummary, type SpectatorMode, type Team, type Vec, type Whirlpool } from './types';
import { centreOf } from './places';
import { believedSteps, queueOf, stopOf } from './routes';
import { poseOf, stunned } from './shield';
import { hitView, shotView } from './shots';
import { areaView } from './weather';
import { alliesOf, dist, holdOf, isPlaying, jobOf, maxHpOf, resultFor, rivalsOf, stateOf, type Order, type Player, type Step, type Trail, type World } from './world';

const allSeenCache = new Map<number, Int32Array>();
function allSeenFor(size: number): Int32Array {
  let arr = allSeenCache.get(size);
  if (!arr) allSeenCache.set(size, (arr = new Int32Array(size * size)));
  return arr;
}

const playerSummaries = (w: World): PlayerSummary[] =>
  w.players.map((p) => ({ id: p.id, faction: p.faction, color: p.color, alive: isPlaying(w, p), name: p.name }));


/** Karttatyyppi näkymään. Mantereella kenttä jää pois (puuttuva = 'classic'). */
const mapKindOf = (w: World): Pick<GameView, 'mapKind'> => (w.mapKind === 'classic' ? {} : { mapKind: w.mapKind });
export function buildView(w: World, b: Belief, spectating = false): GameView {
  const me = w.players[b.me], commander = me.king;
  let base = me.base, nearest = Infinity; // aloituspaikka, kunnes päärakennus on valmis
  for (const o of b.buildings) {
    if (!isMain(o.kind) || o.progress < 1) continue;
    const d = dist(centreOf(o), commander);
    if (d < nearest) { nearest = d; base = centreOf(o); }
  }
  let awaiting: Set<number> | null = null;
  let repeatAsked: Map<number, boolean> | null = null; // lähetin matkalla oleva toistoasetus, uusin voittaa
  if (b.pending.length > 0) {
    awaiting = new Set<number>();
    for (let i = 0; i < b.pending.length; i++) {
      const ids = b.pending[i].unitIds, rep = b.pending[i].order.repeat;
      for (let j = 0; j < ids.length; j++) awaiting.add(ids[j]);
      if (rep !== undefined) for (let j = 0; j < ids.length; j++) (repeatAsked ??= new Map()).set(ids[j], rep);
    }
  }
  const own = new Array<OwnView>(b.ghosts.size);
  let ownI = 0;
  const mePower = me.power;
  const tick = w.tick, night = w.climate.isNight;
  for (const g of b.ghosts.values()) {
    const held = g.thrall ? w.byId.get(g.id) : undefined; // hallitusta isäntä tietää aina kaiken
    const heldOwner = held ? w.players[held.owner] : undefined;
    const maxHp = g.raised ? g.raised.hp : heldOwner ? heldOwner.power[g.kind].hp : mePower[g.kind].hp;
    const item: OwnView = {
      id: g.id, kind: g.kind, x: g.x, y: g.y, px: g.px, py: g.py,
      hp: Math.ceil(g.hp), maxHp, state: g.state, stance: g.stance, hold: g.hold, returnHome: g.returnHome, repeat: g.repeat,
      job: g.job, carrying: g.carrying, followId: g.followId || null,
      queue: g.live && g.queue.length === 0 ? [] : queueOf(b, g).map((s) => ({ ...stopOf(s), ...(s.site ? { building: s.site.kind } : {}), ...((s.kind === 'follow' || s.kind === 'repair') && s.targetId ? { targetId: s.targetId } : {}) })),
      burrowed: g.burrowed, mana: isCaster(g.kind) ? g.mana : null, hidden: tick < g.cloakUntil || (night && g.kind === 'spy' && !(g.live && tick - (w.byId.get(g.id)?.foughtAt ?? -1e9) < SPY_EXPOSED_TICKS)) ? 'cloak' : null, looks: g.looks,
      thrall: held?.thrall ? {
        until: held.thrall.until, total: held.thrall.total, edit: editionOf(w, held),
        ...(w.colored && heldOwner ? { faction: heldOwner.faction, color: heldOwner.color } : {}),
      } : null, live: g.live, seenAt: g.seenAt, missing: g.missing, awaiting: awaiting !== null && awaiting.has(g.id),
    };
    if (tick < g.cloakUntil) item.hiddenUntil = g.cloakUntil;
    if (g.raised) item.raised = { until: g.raised.until, by: g.raised.by };
    if (g.busy) item.busy = true;
    if (g.lost) item.lost = true;
    if (hasAutocast(g.kind) && !g.thrall) item.autocast = g.autocast;
    if (g.aboard) item.aboard = g.aboard;
    if (g.duty) item.duty = g.duty;
    if (g.loads) item.loads = { ...g.loads };
    const pupil = g.live && g.kind === 'apprentice' && !g.thrall ? unitOf(w, b, g.id) : null, rise = pupil?.promotion;
    if (rise) item.promoting = 1 - rise.left / rise.total;
    else if (pupil?.current?.kind === 'promote') item.promoting = 0;
    if (g.rowing) item.rowing = true;
    if (g.trap) item.trap = true;
    if (g.trapAll) item.trapAll = true;
    if (g.fakeTree) item.fakeTree = true;
    if (g.kind === 'pigeon' && g.busy && g.aboard && g.live) { const c = w.byId.get(g.id)?.courier; if (c && c.sentAt < 0) item.dawnFor = c.todo.map((t) => t.id); }
    if (g.kind === 'submarine' && g.live && w.byId.get(g.id)?.dived) item.submerged = true;
    if (g.shieldWall) item.shieldWall = true;
    if (g.live) { const u = w.byId.get(g.id); if (u && stunned(w, u)) item.stunned = true; }
    if (g.landed) item.landed = true;
    if (g.cargo.length > 0) item.cargo = g.cargo.slice();
    const wantRepeat = repeatAsked?.get(g.id);
    if (wantRepeat !== undefined && wantRepeat !== g.repeat) item.pendingRepeat = wantRepeat;
    const activeArea = areaOfGhost(w, b, g);
    if (activeArea) item.area = activeArea;
    own[ownI++] = item;
  }
  // Jokainen liittolainen omana rivinään. ally on sama, jolle lahjoitukset menevät, kun vastaanottajaa ei valita.
  const mates = alliesOf(w, b.me), mate = mates.find((p) => isPlaying(w, p)) ?? mates[0];
  const allies: AllyInfo[] = mates.map((p) => ({
    id: p.id, faction: p.faction, kingAlive: !p.king.dead, linked: b.allyLinked && isPlaying(w, p), ...(w.colored ? { color: p.color } : {}), name: p.name,
  }));
  const ally = mate ? allies[mates.indexOf(mate)]! : null;
  const buildings = new Array<BuildingView>(b.buildings.length), lofts = loftsOf(w, b);
  for (let i = 0; i < b.buildings.length; i++) {
    const o = b.buildings[i];
    const bv: BuildingView = {
      id: o.id, kind: o.kind, x: o.x, y: o.y, size: o.size, hp: o.hp, maxHp: o.maxHp, progress: o.progress, builders: o.builders,
      queue: o.queue.length === 0 ? [] : o.queue.map((q) => ({ kind: q.kind, progress: q.progress, ...(q.unpaid ? { unpaid: true as const } : {}), ...(q.quota ? { quota: true as const } : {}) })),
    };
    if (o.repeat) bv.repeat = true;
    if (o.prodMode) bv.prodMode = o.prodMode;
    if (o.quota) bv.quota = { ...o.quota };
    if (o.rally) bv.rally = { ...o.rally, at: { x: o.rally.at.x, y: o.rally.at.y } };
    if (o.dock) bv.dock = o.dock;
    if (o.wet) bv.wet = o.wet;
    if (o.gear) bv.gear = o.gear;
    if (o.aim) bv.aim = { x: o.aim.x, y: o.aim.y };
    if (o.dismantle !== undefined) bv.dismantle = o.dismantle;
    const birds = lofts.get(o.id);
    if (birds) bv.pigeons = birds;
    buildings[i] = bv;
  }
  const razed = new Set<number>();
  for (let i = 0; i < w.units.length; i++) {
    const u = w.units[i], a = u.active;
    if (a?.own && a.onsite && u.master === b.me && (b.ghosts.get(a.targetId)?.live || b.buildings.some((o) => o.id === a.targetId))) razed.add(a.targetId);
  }
  const lights = new Array<{ x: number; y: number; px: number; py: number; r: number }>(b.lights.length);
  for (let i = 0; i < b.lights.length; i++) {
    const l = b.lights[i];
    lights[i] = { x: l.x, y: l.y, px: l.px, py: l.py, r: l.r };
  }
  return {
    tick, mapSize: w.mapSize, ...mapKindOf(w), result: resultFor(w, me.team), base: { x: base.x, y: base.y }, faction: me.faction, enemyFaction: rivalsOf(w, me.team)[0]?.faction ?? me.faction,
    resources: { ...b.resources }, upgrades: { ...me.upgrades }, ...(me.research.length > 0 ? { research: [...me.research] } : {}),
    buildings,
    mines: b.mines.map((m) => ({ ...m })),
    commander: { x: commander.x, y: commander.y },
    commandAreas: b.areas.map((a) => ({ ...a })),
    chart: b.chart, chartVersion: b.chartVersion,
    lights, liveTerrain: b.liveTerrain, liveTerrainVersion: b.liveTerrainVersion,
    own, ally, ...(allies.length > 0 ? { allies } : {}), ...(razed.size > 0 ? { razed: [...razed] } : {}),
    allyUnits: b.allyUnits.map((a) => ({ ...a })),
    allyBuildings: b.allyBuildings.map((a) => ({ ...a })),
    spectating,
    enemies: b.enemies.map((e) => ({ ...e })),
    enemyBuildings: b.enemyBuildings.map((e) => ({ ...e })), ...(b.fakeTrees.length > 0 ? { fakeTrees: b.fakeTrees.map((h) => ({ ...h })) } : {}), trails: b.trails.map((t) => ({ x: t.x, y: t.y, tick: t.tick, team: trailSide(w, me.team, t) })),
    pending: b.pending.map((p) => ({
      seq: p.seq, kind: p.order.kind, from: { ...p.from }, points: pendingPoints(p.order), unitIds: p.unitIds.slice(),
    })),
    plannedBuilds: collectPlannedBuilds(w, b),
    ...friendlyMines(w, me), ...plannedMines(w, b),
    routes: b.routes.slice(),
    log: b.log.slice(), hits: b.hits.slice(), shots: b.shots.slice(),
    whirlpools: seenWhirlpools(w, b),
    climate: climateViewOf(w),
    snowMarks: b.snowMarks.slice(),
    corpses: b.corpses.slice(), readLetters: b.readLetters.slice(), // aina mukana: kentän ilmestyminen lähettäisi koko näkymän uudestaan
    mudMask: w.climate.mudActive ? w.climate.mudMask : undefined,
    mudVersion: w.climate.mudVersion,
    spellAreas: b.spellAreas,
    iceBreaks: b.iceBreaks.slice(),
    ...(b.letters.length > 0 ? { letters: b.letters.map((l) => ({ ...l })) } : {}),
    ...(w.colored ? { playerColor: me.color } : {}),
    players: playerSummaries(w), // aina mukana: nimet kuninkaiden päälle
    kings: kingStatuses(w, b),
    ...(w.ffa ? { ffa: true, eliminated: me.eliminated } : {}),
  };
}

/** Pyörteet, joista pelaaja on nähnyt ainakin yhden ruudun sisäosasta (kartalta tai reaaliajassa). */
function seenWhirlpools(w: World, b: Belief): Whirlpool[] {
  if (w.whirlpools.length === 0) return [];
  const N = w.mapSize, chart = b.chart.terrain, live = b.liveTerrain;
  const out: Whirlpool[] = [];
  for (const wh of w.whirlpools) {
    const r = wh.r * 0.85, r2 = r * r;
    const x0 = Math.max(0, Math.floor(wh.x - r)), x1 = Math.min(N - 1, Math.floor(wh.x + r));
    const y0 = Math.max(0, Math.floor(wh.y - r)), y1 = Math.min(N - 1, Math.floor(wh.y + r));
    let seen = false;
    for (let y = y0; y <= y1 && !seen; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - wh.x, dy = y + 0.5 - wh.y;
        if (dx * dx + dy * dy > r2) continue;
        const i = idx(x, y, N);
        if (chart[i] !== T.UNKNOWN || live[i] !== T.UNKNOWN) { seen = true; break; }
      }
    }
    if (seen) out.push({ ...wh });
  }
  return out;
}

/** Kenen puolella omistaja on katsojan kannalta: 0 = katsojan, 1 = vastapuolen. */
export const sideOf = (viewer: Team, o: { team: Team }): Team => (o.team === viewer ? 0 : 1);

/** Hallitun M.O.L.E:n kohouma näyttää omalta sekä omistajalle että isännälle. */
const trailSide = (w: World, viewer: Team, t: Trail): Team => (w.players[t.owner].team === viewer ? 0 : sideOf(viewer, t));

/** Pelaajan omien joukkojen jonossa olevat, vielä aloittamattomat rakennukset (vain omistajalle). */
function collectPlannedBuilds(w: World, b: Belief): PlannedBuildView[] {
  let started: Set<string> | null = null;
  let seen: Set<string> | null = null;
  const out: PlannedBuildView[] = [];
  const push = (kind: PlannedBuildView['kind'], x: number, y: number): void => {
    if (!started) {
      started = new Set<string>();
      for (const o of b.buildings) started.add(`${o.kind}:${o.x},${o.y}`);
      seen = new Set<string>();
    }
    const key = `${kind}:${x},${y}`;
    if (started.has(key) || seen!.has(key)) return;
    seen!.add(key);
    out.push({ kind, x, y });
  };
  const pushSteps = (steps: Step[]): void => {
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (s.kind !== 'build' || !s.site) continue;
      for (const t of s.tiles ?? [s.site]) push(s.site.kind, t.x, t.y);
    }
  };
  for (const g of b.ghosts.values()) {
    if (g.thrall) continue;
    if (g.live) {
      const u = unitOf(w, b, g.id);
      if (!u) continue;
      if (u.build && !u.build.repair) {
        if (u.build.tiles) {
          if (u.build.id === 0) push(u.build.kind, u.build.x, u.build.y);
          for (const t of u.build.tiles) {
            if (t.x === u.build.x && t.y === u.build.y) continue;
            push(u.build.kind, t.x, t.y);
          }
        } else if (u.build.id === 0) {
          push(u.build.kind, u.build.x, u.build.y);
        }
      }
      if (u.queue.length > 0) pushSteps(u.queue);
    } else {
      const { trip, steps } = believedSteps(b, g);
      if (trip?.build) {
        for (const t of trip.build.tiles) push(trip.build.kind, t.x, t.y);
      }
      if (steps.length > 0) pushSteps(steps);
    }
  }
  return out;
}

/** Omat ja liittolaisten merimiinat, jotka pelaaja luulee olevan paikallaan. truth = todelliset. Kenttä puuttuu, kun miinoja ei ole. */
export function friendlyMines(w: World, me: Player, truth = false): Pick<GameView, 'seaMines'> {
  const known = truth ? undefined : me.belief?.ownMines;
  const list = (known ? [...known.values()] : w.seaMines.filter((m) => !m.gone && m.team === me.team)).map((m) => ({ id: m.id, x: m.x, y: m.y, own: m.owner === me.id }));
  return list.length > 0 ? { seaMines: list } : {};
}
/** Kaikki muiden kuin oman puolen miinat (kaikkitietävä näkymä). team null = kaikki. */
export const mineMarks = (w: World, team: Team | null): GameView['chart']['seaMines'] =>
  new Map(w.seaMines.filter((m) => !m.gone && m.team !== team).map((m) => [m.id, { id: m.id, x: m.x, y: m.y }]));

/** Paikat, joihin omat miinalaivat ovat menossa laskemaan miinan. */
function plannedMines(w: World, b: Belief): Pick<GameView, 'plannedMines'> {
  const out: Vec[] = [];
  const push = (steps: Step[]): void => { for (const s of steps) if (s.kind === 'mine') for (const p of s.tiles ?? []) if (!out.some((o) => o.x === p.x && o.y === p.y)) out.push({ ...p }); };
  for (const g of b.ghosts.values()) {
    if (g.kind !== 'minelayer' || g.thrall) continue;
    const u = g.live ? unitOf(w, b, g.id) : undefined;
    if (u?.current?.kind === 'mine') push([{ ...u.current, tiles: u.current.tiles!.slice(u.misses) }]);
    push(u ? u.queue : believedSteps(b, g).steps);
  }
  return out.length > 0 ? { plannedMines: out } : {};
}

/** Samat pisteet kuin käskyssä: rakennuksesta vasen yläruutu. */
function pendingPoints(o: Order): Vec[] {
  const s = o.kind === 'none' || o.kind === 'stop' ? undefined : o.steps[0];
  if (!s || s.kind === 'cast' || s.kind === 'follow') return [];
  if (s.area) return [{ ...s.area.center }];
  if (s.kind === 'assist' || s.kind === 'repair' || s.kind === 'dismantle') return [];
  if (s.kind === 'mine') return s.tiles!.map((p) => ({ ...p }));
  return s.kind === 'build' && s.site ? (s.tiles ?? [s.site]).map((p) => ({ x: p.x, y: p.y })) : s.points.map((p) => ({ ...p }));
}

function areaOfGhost(w: World, b: Belief, g: Belief['ghosts'] extends Map<number, infer G> ? G : never): AreaOrderView | null {
  if (g.live) {
    const u = unitOf(w, b, g.id);
    if (!u?.area) return null;
    return { kind: u.area.kind, at: { x: u.area.center.x, y: u.area.center.y }, radius: u.area.radius, ...(u.area.resource ? { resource: u.area.resource } : {}) };
  }
  if (!g.trip?.stop.areaRadius) return null; // matkalla oleva käsky voi vain poistaa vaiheen
  const { trip } = believedSteps(b, g);
  const st = trip?.stop;
  if (!st?.areaRadius) return null;
  const k = st.kind === 'move' && st.fight ? 'fight' : st.kind;
  if (k !== 'repair' && k !== 'assist' && k !== 'gather' && k !== 'attack' && k !== 'fight') return null;
  return { kind: k, at: { x: st.at.x, y: st.at.y }, radius: st.areaRadius, ...(st.resource ? { resource: st.resource } : {}) };
}

/** Kaikkinäkevä live-näkymä alkuvalikon taustapeliin: koko maasto, molempien puolten elävät joukot, rakennukset ja iskut. */
export function buildOmniscientView(w: World, perspective: PlayerId, terrainVersion: number): GameView {
  const me = w.players[perspective] ?? w.players[0]!;
  const rival = rivalsOf(w, me.team)[0] ?? me;
  const commander = me.king;
  let base = me.base, nearest = Infinity;
  const buildings: BuildingView[] = [];
  const enemyBuildings: EnemyBuildingView[] = [];
  for (const o of w.buildings) {
    const bv = { ...buildingView(o), ...gearSeen(w, o) };
    if (o.team === me.team) {
      buildings.push(bv);
      if (isMain(o.kind) && o.progress >= 1) {
        const d = dist(centreOf(o), commander);
        if (d < nearest) { nearest = d; base = centreOf(o); }
      }
    } else {
      enemyBuildings.push({
        id: bv.id, kind: bv.kind, x: bv.x, y: bv.y, size: bv.size, hp: bv.hp, maxHp: bv.maxHp, progress: bv.progress, ...(o.dock ? { dock: o.dock } : {}), ...(o.wet ? { wet: o.wet } : {}), ...gearSeen(w, o),
      });
    }
  }
  const own: OwnView[] = [];
  const enemies: EnemyView[] = [];
  for (const u of w.units) {
    if (u.dead) continue;
    const maxHp = maxHpOf(w, u);
    if (u.team === me.team) {
      own.push({
        id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.px, py: u.py,
        hp: Math.ceil(u.hp), maxHp, state: stateOf(u), stance: u.stance, hold: u.hold, returnHome: u.returnHome, repeat: u.repeat,
        job: jobOf(u), carrying: u.carrying, followId: u.followId || null, queue: [],
        burrowed: u.burrowed, mana: isCaster(u.kind) ? u.mana : null,
        hidden: w.tick < u.cloakUntil || isNightSpy(w, u) ? 'cloak' : null,
        looks: u.looks, thrall: null, live: true, seenAt: w.tick, missing: false, awaiting: false,
        ...(w.tick < u.cloakUntil ? { hiddenUntil: u.cloakUntil } : {}),
        ...(hasAutocast(u.kind) ? { autocast: u.autocast } : {}),
        ...(u.courier || u.meetChiefId ? { busy: true } : {}), ...(u.raised ? { raised: { until: u.raised.until, by: u.raised.by } } : {}),
        ...(u.aboard ? { aboard: u.aboard } : {}), ...(u.cargo.length > 0 ? { cargo: u.cargo.slice() } : {}), ...(dutyOf(u) ? { duty: dutyOf(u)! } : {}), ...(holdOf(u) ? { loads: holdOf(u)! } : {}),
        ...(u.rowing ? { rowing: true as const } : {}), ...(u.landed ? { landed: true as const } : {}), ...(u.dived ? { submerged: true as const } : {}), ...poseOf(w, u),
      });
    } else if (!u.burrowed && !u.aboard) {
      enemies.push({
        id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.px, py: u.py, hp: Math.ceil(u.hp), maxHp, state: stateOf(u),
        ...(u.rowing ? { rowing: true as const } : {}), ...poseOf(w, u), ...(u.landed ? { landed: true as const } : {}), ...labourOf(u),
      });
    }
  }
  const terrain = w.ground[me.team];
  return {
    tick: w.tick, mapSize: w.mapSize, ...mapKindOf(w), result: resultFor(w, me.team), base: { x: base.x, y: base.y },
    faction: me.faction, enemyFaction: rival.faction,
    resources: { gold: me.gold, wood: me.wood, foodUsed: 0, foodCap: 0 },
    upgrades: { ...me.upgrades }, ...(me.research.length > 0 ? { research: [...me.research] } : {}),
    buildings,
    mines: w.mines.map((m) => ({
      tile: m.tile, x: m.x, y: m.y, size: m.size, gold: m.gold, maxGold: m.maxGold, workers: 0, maxWorkers: m.maxWorkers, big: m.big, live: true, seenAt: w.tick,
    })),
    commander: { x: commander.x, y: commander.y },
    commandAreas: [],
    chart: { terrain, seenAt: allSeenFor(w.mapSize), marks: new Map(), buildings: new Map(), mines: [], seaMines: mineMarks(w, me.team) }, ...friendlyMines(w, me, true),
    chartVersion: terrainVersion,
    lights: [],
    liveTerrain: terrain,
    liveTerrainVersion: terrainVersion,
    own, ally: null, allyUnits: [], allyBuildings: [], spectating: false,
    enemies, enemyBuildings,
    trails: w.trails.map((t) => ({ x: t.x, y: t.y, tick: t.tick, team: sideOf(me.team, t) })),
    pending: [], plannedBuilds: [], routes: [], log: [],
    hits: w.hits.map(hitView), shots: w.shots.map((s) => shotView(s, true)),
    whirlpools: w.whirlpools.map((wh) => ({ ...wh })),
    climate: climateViewOf(w),
    snowMarks: w.climate.snowMarks.slice(),
    corpses: w.corpses.map((c) => corpseView(w, me.team, c)),
    mudMask: w.climate.mudActive ? w.climate.mudMask : undefined,
    mudVersion: w.climate.mudVersion,
    spellAreas: w.spellAreas.map((a) => areaView(w, a)),
    iceBreaks: w.climate.iceBreaks.map(({ x, y, drowned, lead }) => ({ x, y, drowned, ...(lead ? { lead } : {}) })),
  };
}

/** Katsojan näkymä pudonneelle pelaajalle FFA-ottelussa: koko kartta, oma viimeinen kartta tai elossa olevan pelaajan näkymä. */
export function buildSpectatorView(w: World, viewer: PlayerId, mode: SpectatorMode, target: PlayerId | undefined, terrainVersion: number): GameView {
  const me = w.players[viewer] ?? w.players[0]!;
  const players = playerSummaries(w);
  if (mode === 'own') {
    const v = buildView(w, me.belief!, true);
    return { ...v, result: 'lost', eliminated: true, omniscient: false, spectateMode: 'own', spectateTarget: null, players };
  }
  if (mode === 'follow') {
    const chosen = (target !== undefined && w.players[target] && isPlaying(w, w.players[target]) ? w.players[target] : null)
      ?? w.players.find((p) => isPlaying(w, p))
      ?? me;
    const v = buildView(w, chosen.belief!, true);
    return { ...v, result: 'lost', eliminated: true, omniscient: false, spectateMode: 'follow', spectateTarget: chosen.id, players };
  }
  // mode === 'omniscient': koko kartta, kaikkien elossa olevien joukot ja rakennukset omissa väreissään.
  const enemyBuildings: EnemyBuildingView[] = [];
  for (const o of w.buildings) {
    const bv = buildingView(o);
    const owner = w.players[o.owner];
    enemyBuildings.push({
      id: bv.id, kind: bv.kind, x: bv.x, y: bv.y, size: bv.size, hp: bv.hp, maxHp: bv.maxHp, progress: bv.progress,
      owner: o.owner, faction: owner.faction, color: owner.color, ...(o.dock ? { dock: o.dock } : {}), ...(o.wet ? { wet: o.wet } : {}), ...gearSeen(w, o),
    });
  }
  const enemies: EnemyView[] = [];
  for (const u of w.units) {
    if (u.dead || u.burrowed || u.aboard) continue;
    const owner = w.players[u.owner];
    enemies.push({
      id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.px, py: u.py,
      hp: Math.ceil(u.hp), maxHp: maxHpOf(w, u), state: stateOf(u),
      owner: u.owner, faction: owner.faction, color: owner.color, ...(u.rowing ? { rowing: true as const } : {}), ...poseOf(w, u), ...(u.landed ? { landed: true as const } : {}), ...(u.fakeTree ? { fakeTree: true as const } : {}), ...labourOf(u),
    });
  }
  const terrain = w.ground[0]!;
  return {
    tick: w.tick, mapSize: w.mapSize, ...mapKindOf(w), result: 'lost', base: { x: me.base.x, y: me.base.y },
    faction: me.faction, enemyFaction: rivalsOf(w, me.team)[0]?.faction ?? me.faction,
    resources: { gold: 0, wood: 0, foodUsed: 0, foodCap: 0 },
    upgrades: { ...NO_UPGRADES },
    buildings: [],
    mines: w.mines.map((m) => ({
      tile: m.tile, x: m.x, y: m.y, size: m.size, gold: m.gold, maxGold: m.maxGold, workers: 0, maxWorkers: m.maxWorkers, big: m.big, live: true, seenAt: w.tick,
    })),
    commander: { x: me.base.x, y: me.base.y },
    commandAreas: [],
    chart: { terrain, seenAt: allSeenFor(w.mapSize), marks: new Map(), buildings: new Map(), mines: [], seaMines: mineMarks(w, null) },
    chartVersion: terrainVersion,
    lights: [],
    liveTerrain: terrain,
    liveTerrainVersion: terrainVersion,
    own: [], ally: null, allyUnits: [], allyBuildings: [], spectating: true,
    enemies, enemyBuildings,
    trails: w.trails.map((t) => ({ x: t.x, y: t.y, tick: t.tick, team: sideOf(me.team, t) })),
    pending: [], plannedBuilds: [], routes: [], log: me.belief ? me.belief.log.slice() : [],
    hits: w.hits.map(hitView), shots: w.shots.map((s) => shotView(s, true)),
    whirlpools: w.whirlpools.map((wh) => ({ ...wh })),
    climate: climateViewOf(w),
    snowMarks: w.climate.snowMarks.slice(),
    corpses: w.corpses.map((c) => corpseView(w, me.team, c)),
    mudMask: w.climate.mudActive ? w.climate.mudMask : undefined,
    mudVersion: w.climate.mudVersion,
    spellAreas: w.spellAreas.map((a) => areaView(w, a)),
    iceBreaks: w.climate.iceBreaks.map(({ x, y, drowned, lead }) => ({ x, y, drowned, ...(lead ? { lead } : {}) })),
    ffa: w.ffa, playerColor: me.color, eliminated: true, omniscient: true,
    spectateMode: 'omniscient', spectateTarget: null, players,
    kings: w.players.map((p) => ({ player: p.id, foe: p.team !== me.team, down: p.king.dead, seenAt: w.tick - w.tick % TPS })),
  };
}
