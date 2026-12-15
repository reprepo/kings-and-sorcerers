// Kausisysteemi ja päivä–yö-järjestelmä: vuodenajat, sääjaksot, yövalaistus,
// joen jäätyminen/kestävyys/murtuminen/sulaminen, lumijäljet ja kevään mutapaakut.
import {
  BUILDINGS, DAY_CYCLE_TICKS, DAY_TICKS, DAY_TRANSITION_TICKS, FOG_SIGHT_MUL,
  HIDDEN_TRACK_INTERVAL, MINI_RADIUS, MUD_SPEED_MUL, NIGHT_LIGHT_MUL, NIGHT_SIGHT_MUL,
  SEASON_TICKS, SNOW_MARK_TICKS, THAW_WARNING_TICKS,
} from './data';
import { changeTerrain } from './movement';
import {
  COMMAND_RADIUS, T, idx, inMap,
  type BuildingKind, type ClimatePace, type ClimateView, type IceBreakView, type MudPatch, type Season,
  type SnowMark, type SnowMarkKind, type UnitKind, type Weather,
} from './types';
import { STATS, flies, speedOf } from './units';
import { cloaked, dist, tileOf, veiled, type Unit, type World } from './world';
import type { LogMsg } from '../i18n';
import { say } from './belief';

const SEASONS: readonly Season[] = ['summer', 'autumn', 'winter', 'spring'];
const PACE_FACTOR: Record<ClimatePace, number> = { short: 0.5, normal: 1, long: 2 };
const MAX_SNOW_MARKS = 1800;
const HOOF_KINDS: ReadonlySet<UnitKind> = new Set(['cavalry', 'scout', 'messenger', 'minicommander']);
const WHEEL_KINDS: ReadonlySet<UnitKind> = new Set(['catapult', 'mole']);
const MACHINE_KINDS: ReadonlySet<UnitKind> = new Set(['catapult', 'flyingWagon', 'mole']);

export interface ClimateOptions {
  seasons?: boolean;
  dayNight?: boolean;
  startSeason?: Season;
  startNight?: boolean;
  climatePace?: ClimatePace;
}

export interface IceBreakEvent extends IceBreakView { tile: number }

interface FogSpan { start: number; end: number }
interface UnitTrack { x: number; y: number; hiddenTick: number }

export interface ClimateState {
  readonly seasons: boolean;
  readonly dayNight: boolean;
  readonly startSeasonIdx: number;
  readonly startNight: boolean;
  readonly dayTicks: number;
  readonly dayCycleTicks: number;
  readonly seasonTicks: number;
  manual: boolean;
  targetNightFactor: number;
  season: Season;
  weather: Weather;
  isNight: boolean;
  nightFactor: number;
  sightMul: number;
  lightMul: number;
  commandMul: number;
  thawWarning: boolean;
  thawLeft: number;
  iceActive: boolean;
  iceStrength: Uint8Array;
  mudPatches: MudPatch[];
  mudMask: Uint8Array;
  snowMarks: SnowMark[];
  nextMarkId: number;
  trackers: Map<number, UnitTrack>;
  iceBreaks: IceBreakEvent[];
  drownedIds: Set<number>;
  fogSpans: FogSpan[];
  terrainChanged: boolean;
}

export function createClimate(mapSize: number, seasonsOrOpts: boolean | ClimateOptions = true, dayNightArg = true): ClimateState {
  const opts: ClimateOptions = typeof seasonsOrOpts === 'boolean'
    ? { seasons: seasonsOrOpts, dayNight: dayNightArg }
    : seasonsOrOpts;
  const seasons = opts.seasons ?? true;
  const dayNight = opts.dayNight ?? true;
  const startSeason = opts.startSeason ?? 'summer';
  const startSeasonIdx = Math.max(0, SEASONS.indexOf(startSeason));
  const startNight = opts.startNight ?? false;
  const factor = PACE_FACTOR[opts.climatePace ?? 'normal'] ?? 1;
  const dayTicks = Math.max(DAY_TRANSITION_TICKS * 2, Math.round(DAY_TICKS * factor));
  const dayCycleTicks = dayTicks * 2;
  const seasonTicks = Math.max(THAW_WARNING_TICKS * 2, Math.round(SEASON_TICKS * factor));
  const n2 = mapSize * mapSize;
  return {
    seasons,
    dayNight,
    startSeasonIdx,
    startNight,
    dayTicks,
    dayCycleTicks,
    seasonTicks,
    manual: false,
    targetNightFactor: startNight ? 1 : 0,
    season: SEASONS[startSeasonIdx]!,
    weather: startSeason === 'winter' ? 'snow' : 'clear',
    isNight: startNight,
    nightFactor: startNight ? 1 : 0,
    sightMul: startNight ? NIGHT_SIGHT_MUL : 1,
    lightMul: startNight ? NIGHT_LIGHT_MUL : 1,
    commandMul: startNight ? NIGHT_LIGHT_MUL : 1,
    thawWarning: false,
    thawLeft: 0,
    iceActive: false,
    iceStrength: new Uint8Array(n2),
    mudPatches: [],
    mudMask: new Uint8Array(n2),
    snowMarks: [],
    nextMarkId: 1,
    trackers: new Map(),
    iceBreaks: [],
    drownedIds: new Set(),
    fogSpans: [],
    terrainChanged: false,
  };
}

/** Alustaa aloitusvuodenajan (esim. jään tai mutapaakut) heti ottelun alkuun, jos aloitus ei ole kesä. */
export function initClimate(w: World): void {
  const c = w.climate;
  if (c.season === 'autumn') {
    c.fogSpans = scheduleAutumnFog(w);
  } else if (c.season === 'winter') {
    c.weather = 'snow';
    freezeRivers(w);
  } else if (c.season === 'spring') {
    generateMudPatches(w);
  }
  const nightSight = c.isNight ? NIGHT_SIGHT_MUL : 1;
  const nightLight = c.isNight ? NIGHT_LIGHT_MUL : 1;
  const fogMul = c.weather === 'fog' ? FOG_SIGHT_MUL : 1;
  c.sightMul = nightSight * fogMul;
  c.lightMul = nightLight * fogMul;
  c.commandMul = nightLight;
}

const smoothstep = (t: number): number => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Pehmeä 0..1 yövalaistuskerroin (~15 s siirtymä iltahämärässä ja aamunkoitossa). */
export function computeNightFactor(
  tick: number,
  dayNight: boolean,
  dayTicks = DAY_TICKS,
  startNight = false,
): number {
  if (!dayNight) return startNight ? 1 : 0;
  const cycle = dayTicks * 2;
  const half = DAY_TRANSITION_TICKS / 2;
  if (tick < half) return startNight ? 1 : 0;
  const dt = (tick + (startNight ? dayTicks : 0)) % cycle;
  if (dt >= dayTicks - half && dt <= dayTicks + half) {
    return smoothstep((dt - (dayTicks - half)) / DAY_TRANSITION_TICKS);
  }
  if (dt >= cycle - half) {
    return 1 - smoothstep((dt - (cycle - half)) / DAY_TRANSITION_TICKS);
  }
  if (dt < half) {
    return 1 - smoothstep((dt + half) / DAY_TRANSITION_TICKS);
  }
  return dt >= dayTicks ? 1 : 0;
}

/** Yksikön tehokas näköetäisyys huomioiden yön ja syksyn sumun. */
export const unitSight = (w: World, kind: UnitKind): number => STATS[kind].sight * w.climate.sightMul;

/** Rakennuksen tehokas valosäde huomioiden yön ja syksyn sumun. */
export const buildingLight = (w: World, kind: BuildingKind): number => BUILDINGS[kind].light * w.climate.lightMul;

/** Komentajan tehokas käskyalue (vain yö vaikuttaa, ei sumu). */
export const commandRadius = (w: World, kind: 'commander' | 'minicommander'): number =>
  (kind === 'commander' ? COMMAND_RADIUS : MINI_RADIUS) * w.climate.commandMul;

/** Onko vakooja yösuojassa (täysin näkymätön vihollisille). */
export const isNightSpy = (w: World, u: { kind: UnitKind }): boolean => u.kind === 'spy' && w.climate.isNight;

/** Onko yksikkö kevään mutapaakussa (vain maajoukot hidastuvat, ei lentävä vaunu). */
export function inMud(w: World, u: { kind: UnitKind; burrowed: boolean; x: number; y: number }): boolean {
  const c = w.climate;
  if (c.mudPatches.length === 0 || flies(u.kind) || u.burrowed) return false;
  const N = w.mapSize;
  const tx = Math.floor(u.x), ty = Math.floor(u.y);
  if (!inMap(tx, ty, N) || c.mudMask[idx(tx, ty, N)] === 0) return false;
  for (let i = 0; i < c.mudPatches.length; i++) {
    const m = c.mudPatches[i]!;
    const dx = u.x - m.x, dy = u.y - m.y;
    if (dx * dx + dy * dy <= m.r * m.r) return true;
  }
  return false;
}

/** Yksikön tehokas etenemisnopeus ruutuina askeleessa (huomioi kevään mudan). */
export function effectiveSpeed(w: World, u: { kind: UnitKind; burrowed: boolean; x: number; y: number }): number {
  const base = speedOf(u);
  return inMud(w, u) ? base * MUD_SPEED_MUL : base;
}

/** Lähettää globaalin ilmastoviestin kaikkien aktiivisten pelaajien lokiin. */
function announceAll(w: World, msg: LogMsg, tone: 'info' | 'good' | 'bad' = 'info'): void {
  for (const p of w.players) {
    if (p.belief && p.heir === null && !p.eliminated) say(w, p.belief, msg, tone);
  }
}

/** Arpoo deterministisesti 2–3 syksyn sade-/sumujaksoa kauden pituuteen suhteutettuna. */
function scheduleAutumnFog(w: World): FogSpan[] {
  const total = w.climate.seasonTicks;
  const scale = total / SEASON_TICKS;
  const count = w.rng.int(2, 3);
  const slot = Math.floor(total / count);
  const spans: FogSpan[] = [];
  const minDur = Math.max(20 * 20, Math.round(60 * 20 * scale));
  const maxDur = Math.max(minDur + 20, Math.round(120 * 20 * scale));
  const pad = Math.min(20 * 20, Math.floor(slot * 0.12));
  for (let i = 0; i < count; i++) {
    const dur = w.rng.int(minDur, maxDur);
    const minStart = i * slot + pad;
    const maxStart = Math.max(minStart, (i + 1) * slot - dur - Math.floor(pad * 0.75));
    const start = maxStart > minStart ? w.rng.int(minStart, maxStart) : minStart;
    const end = Math.min(total - Math.floor(pad * 0.5), start + dur);
    if (end > start) spans.push({ start, end });
  }
  return spans;
}

/** Onko ruudun keskipiste jonkin pyörteen alueella (pyörteet eivät jäädy). */
function inWhirlpool(w: World, x: number, y: number): boolean {
  const cx = x + 0.5, cy = y + 0.5;
  for (const wh of w.whirlpools) {
    const dx = cx - wh.x, dy = cy - wh.y;
    const r = wh.r + 0.35;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}

/** Talven alku: jäädyttää kaikki ei-pyörre-vesiruudut ja päivittää tiedon globaalisti. */
function freezeRivers(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const n2 = N * N;
  const base = w.ground[0]!;
  c.iceStrength.fill(0);
  let frozeAny = false;
  for (let i = 0; i < n2; i++) {
    if (base[i] !== T.WATER) continue;
    const x = i % N, y = (i - x) / N;
    if (inWhirlpool(w, x, y)) continue;
    for (let t = 0; t < w.ground.length; t++) w.ground[t]![i] = T.ICE;
    c.iceStrength[i] = w.rng.int(1, 3);
    frozeAny = true;
  }
  c.iceActive = frozeAny;
  if (!frozeAny) return;
  c.terrainChanged = true;

  // Globaali tieto: kaikki pelaajat ja yksiköt tietävät joen jäätymisestä (tutkituilla vesiruuduilla).
  for (const p of w.players) {
    const b = p.belief;
    if (!b) continue;
    const ground = w.ground[p.team]!;
    let chartHit = false, liveHit = false;
    for (let i = 0; i < n2; i++) {
      if (ground[i] !== T.ICE) continue;
      if (b.chart.terrain[i] === T.WATER) { b.chart.terrain[i] = T.ICE; chartHit = true; }
      if (b.liveTerrain[i] === T.WATER) { b.liveTerrain[i] = T.ICE; liveHit = true; }
    }
    if (chartHit) b.chartVersion++;
    if (liveHit) b.liveTerrainVersion++;
    b.planning = null;
  }
  for (const u of w.units) {
    if (u.dead || u.nav === w.ground[u.team]) continue;
    const ground = w.ground[u.team]!;
    for (let i = 0; i < n2; i++) {
      if (ground[i] === T.ICE && u.nav[i] === T.WATER) u.nav[i] = T.ICE;
      if (ground[i] === T.ICE && u.claimed !== u.nav && u.claimed[i] === T.WATER) u.claimed[i] = T.ICE;
    }
  }
}

/** Kevään sulaminen: kaikki jäljellä oleva jää sulaa vedeksi, ja jäälle jääneet hukkuvat. */
function meltAllIce(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const n2 = N * N;
  const base = w.ground[0]!;
  let meltedAny = false;
  const meltedTiles = new Set<number>();
  for (let i = 0; i < n2; i++) {
    if (base[i] !== T.ICE) continue;
    for (let t = 0; t < w.ground.length; t++) w.ground[t]![i] = T.WATER;
    c.iceStrength[i] = 0;
    meltedTiles.add(i);
    meltedAny = true;
  }
  c.iceActive = false;
  c.thawWarning = false;
  c.thawLeft = 0;
  if (!meltedAny) return;
  c.terrainChanged = true;

  // Jäälle jääneet maajoukot hukkuvat.
  const byTile = new Map<number, Unit[]>();
  for (const u of w.units) {
    if (u.dead || flies(u.kind) || u.burrowed) continue;
    const t = tileOf(u, N);
    if (!meltedTiles.has(t)) continue;
    u.hp = 0;
    u.dead = true;
    c.drownedIds.add(u.id);
    const arr = byTile.get(t);
    if (arr) arr.push(u); else byTile.set(t, [u]);
  }
  for (const [tile, list] of byTile) {
    const x = (tile % N) + 0.5, y = Math.floor(tile / N) + 0.5;
    c.iceBreaks.push({ tile, x, y, drowned: list.length });
  }

  // Globaali tieto: kaikki pelaajat ja yksiköt tietävät joen sulamisesta.
  for (const p of w.players) {
    const b = p.belief;
    if (!b) continue;
    let chartHit = false, liveHit = false;
    for (let i = 0; i < n2; i++) {
      if (b.chart.terrain[i] === T.ICE) { b.chart.terrain[i] = T.WATER; chartHit = true; }
      if (b.liveTerrain[i] === T.ICE) { b.liveTerrain[i] = T.WATER; liveHit = true; }
    }
    if (chartHit) b.chartVersion++;
    if (liveHit) b.liveTerrainVersion++;
    b.planning = null;
  }
  for (const u of w.units) {
    if (u.dead) continue;
    if (u.nav !== w.ground[u.team]) {
      for (let i = 0; i < n2; i++) {
        if (u.nav[i] === T.ICE) u.nav[i] = T.WATER;
        if (u.claimed !== u.nav && u.claimed[i] === T.ICE) u.claimed[i] = T.WATER;
      }
    }
    if (u.goal && !flies(u.kind) && u.path.some((t) => meltedTiles.has(t))) {
      u.goal = null;
      u.path = [];
      u.pathI = 0;
      u.aim = null;
    }
  }
  announceAll(w, { k: 'iceThawed' }, 'info');
}

/** Kevään alku: arpoo deterministisesti mutapaakkuja ruoholle (painottuen jokien läheisyyteen). */
function generateMudPatches(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const ground = w.ground[0]!;
  c.mudPatches = [];
  c.mudMask.fill(0);

  const scale = (N / 96) * (N / 96);
  const target = Math.min(64, Math.max(10, Math.round(16 * scale)));
  const attempts = target * 28;
  const baseSafe = 7.5;

  const nearWater = (x: number, y: number): boolean => {
    for (let dy = -6; dy <= 6; dy += 2) {
      for (let dx = -6; dx <= 6; dx += 2) {
        const nx = x + dx, ny = y + dy;
        if (!inMap(nx, ny, N)) continue;
        const t = ground[idx(nx, ny, N)];
        if (t === T.WATER || t === T.ICE) return true;
      }
    }
    return false;
  };

  for (let a = 0; a < attempts && c.mudPatches.length < target; a++) {
    const x = w.rng.int(4, N - 5);
    const y = w.rng.int(4, N - 5);
    const ti = idx(x, y, N);
    if (ground[ti] !== T.GRASS || w.occupied[ti] !== 0) continue;
    const preferWater = c.mudPatches.length < Math.ceil(target * 0.65);
    if (preferWater && !nearWater(x, y)) continue;
    const cx = x + 0.5, cy = y + 0.5;
    const r = 1.6 + w.rng.next() * 1.5;
    // Jätetään aloituspaikat, rakennukset, kaivokset ja olemassa olevat mutapaakut rauhaan.
    if (w.players.some((p) => dist(p.base, { x: cx, y: cy }) < baseSafe + r)) continue;
    if (w.mines.some((m) => dist({ x: m.x + m.size / 2, y: m.y + m.size / 2 }, { x: cx, y: cy }) < m.size / 2 + r + 1.5)) continue;
    if (c.mudPatches.some((m) => dist(m, { x: cx, y: cy }) < m.r + r + 2.2)) continue;
    // Tarkistetaan, ettei mutapaakku peitä rakennusta.
    let blocked = false;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(N - 1, Math.floor(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(N - 1, Math.floor(cy + r));
    let grassCount = 0, totalCount = 0;
    for (let ty = y0; ty <= y1 && !blocked; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx + 0.5 - cx, dy = ty + 0.5 - cy;
        if (dx * dx + dy * dy > r * r) continue;
        totalCount++;
        const t = idx(tx, ty, N);
        if (w.occupied[t] !== 0) { blocked = true; break; }
        if (ground[t] === T.GRASS) grassCount++;
      }
    }
    if (blocked || totalCount === 0 || grassCount / totalCount < 0.65) continue;

    c.mudPatches.push({ x: cx, y: cy, r });
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx + 0.5 - cx, dy = ty + 0.5 - cy;
        if (dx * dx + dy * dy <= (r + 0.75) * (r + 0.75)) c.mudMask[idx(tx, ty, N)] = 1;
      }
    }
  }
}

/** Askeltaa päivä–yö- ja kausitilaa askeleen alussa (ennen yksiköiden ja näkymien päivitystä). */
export function stepClimate(w: World): void {
  const c = w.climate;
  c.iceBreaks = [];
  c.drownedIds.clear();
  c.terrainChanged = false;

  // Päivä–yö
  if (c.manual) {
    const step = 1 / 50; // ~2.5 s pehmeä siirtymä
    if (c.nightFactor < c.targetNightFactor) c.nightFactor = Math.min(c.targetNightFactor, c.nightFactor + step);
    else if (c.nightFactor > c.targetNightFactor) c.nightFactor = Math.max(c.targetNightFactor, c.nightFactor - step);
    c.isNight = c.nightFactor >= 0.5;
    if (c.thawWarning) {
      c.thawLeft = Math.max(0, c.thawLeft - 1);
      if (c.thawLeft === 0) meltAllIce(w);
    }
    const nightSight = c.isNight ? NIGHT_SIGHT_MUL : 1;
    const nightLight = c.isNight ? NIGHT_LIGHT_MUL : 1;
    const fogMul = c.weather === 'fog' ? FOG_SIGHT_MUL : 1;
    c.sightMul = nightSight * fogMul;
    c.lightMul = nightLight * fogMul;
    c.commandMul = nightLight;
    return;
  }
  if (c.dayNight) {
    const dt = (w.tick + (c.startNight ? c.dayTicks : 0)) % c.dayCycleTicks;
    const wasNight = c.isNight;
    c.isNight = dt >= c.dayTicks;
    c.nightFactor = computeNightFactor(w.tick, true, c.dayTicks, c.startNight);
    if (w.tick > 0 && c.isNight !== wasNight) {
      announceAll(w, { k: c.isNight ? 'nightFell' : 'dawnBroke' }, 'info');
    }
  } else {
    c.isNight = c.startNight;
    c.nightFactor = c.startNight ? 1 : 0;
  }

  // Vuodenajat
  const seasonTick = w.tick % c.seasonTicks;
  if (c.seasons) {
    const sIdx = (c.startSeasonIdx + Math.floor(w.tick / c.seasonTicks)) % 4;
    const nextSeason = SEASONS[sIdx]!;

    if (nextSeason !== c.season) {
      c.season = nextSeason;
      if (nextSeason === 'autumn') {
        c.fogSpans = scheduleAutumnFog(w);
        announceAll(w, { k: 'seasonAutumn' }, 'info');
      } else if (nextSeason === 'winter') {
        c.fogSpans = [];
        c.mudPatches = [];
        c.mudMask.fill(0);
        freezeRivers(w);
        announceAll(w, { k: 'seasonWinter' }, 'info');
      } else if (nextSeason === 'spring') {
        c.fogSpans = [];
        c.snowMarks = [];
        c.trackers.clear();
        generateMudPatches(w);
        announceAll(w, { k: 'seasonSpring' }, 'info');
        if (c.iceActive) {
          c.thawWarning = true;
          c.thawLeft = THAW_WARNING_TICKS;
          announceAll(w, { k: 'iceThawWarning' }, 'bad');
        }
      } else {
        // Kesä
        c.fogSpans = [];
        c.mudPatches = [];
        c.mudMask.fill(0);
        c.snowMarks = [];
        c.trackers.clear();
        if (c.iceActive) meltAllIce(w);
        announceAll(w, { k: 'seasonSummer' }, 'info');
      }
    } else if (c.thawWarning) {
      c.thawLeft = Math.max(0, c.thawLeft - 1);
      if (c.thawLeft === 0) meltAllIce(w);
    }
  } else {
    c.season = SEASONS[c.startSeasonIdx]!;
    c.thawWarning = false;
    c.thawLeft = 0;
  }

  if (c.season === 'winter') {
    c.weather = 'snow';
  } else if (c.season === 'autumn') {
    if (!c.seasons && w.tick > 0 && seasonTick === 0) c.fogSpans = scheduleAutumnFog(w);
    const inFog = c.fogSpans.some((sp) => seasonTick >= sp.start && seasonTick < sp.end);
    c.weather = inFog ? 'fog' : 'clear';
  } else {
    c.weather = 'clear';
  }

  const nightSight = c.isNight ? NIGHT_SIGHT_MUL : 1;
  const nightLight = c.isNight ? NIGHT_LIGHT_MUL : 1;
  const fogMul = c.weather === 'fog' ? FOG_SIGHT_MUL : 1;
  c.sightMul = nightSight * fogMul;
  c.lightMul = nightLight * fogMul;
  c.commandMul = nightLight; // sade/sumu ei vaikuta komentajan käskyalueeseen
}

function addSnowMark(c: ClimateState, x: number, y: number, angle: number, kind: SnowMarkKind, tick: number): void {
  c.snowMarks.push({ id: c.nextMarkId++, x, y, angle, kind, tick });
  if (c.snowMarks.length > MAX_SNOW_MARKS) {
    c.snowMarks.splice(0, c.snowMarks.length - MAX_SNOW_MARKS);
  }
}

function trackKindOf(kind: UnitKind): SnowMarkKind {
  if (kind === 'giant') return 'heavy';
  if (HOOF_KINDS.has(kind)) return 'hoof';
  if (WHEEL_KINDS.has(kind)) return 'wheel';
  return 'foot';
}

function trackGapOf(kind: UnitKind): number {
  if (kind === 'giant') return 1.05;
  if (HOOF_KINDS.has(kind)) return 0.92;
  if (WHEEL_KINDS.has(kind)) return 0.82;
  return 0.72;
}

/** Tarkistaa jään kuormituksen ja luo talviset lumijäljet ja osumamerkit (kutsutaan moveAll:n jälkeen). */
export function stepIceAndMarks(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const base = w.ground[0]!;

  // 1. Jään kestävyys ja murtuminen samanaikaisen kuorman alla
  if (c.iceActive) {
    let onIce: Map<number, Unit[]> | null = null;
    for (let i = 0; i < w.units.length; i++) {
      const u = w.units[i]!;
      if (u.dead || flies(u.kind) || u.burrowed) continue;
      const t = tileOf(u, N);
      if (base[t] !== T.ICE) continue;
      if (!onIce) onIce = new Map();
      const arr = onIce.get(t);
      if (arr) arr.push(u); else onIce.set(t, [u]);
    }
    if (onIce) {
      const broken: number[] = [];
      for (const [tile, list] of onIce) {
        const cap = c.iceStrength[tile]!;
        if (list.length <= cap) continue;
        c.iceStrength[tile] = 0;
        broken.push(tile);
        for (const u of list) {
          u.hp = 0;
          u.dead = true;
          c.drownedIds.add(u.id);
        }
        const x = (tile % N) + 0.5, y = Math.floor(tile / N) + 0.5;
        c.iceBreaks.push({ tile, x, y, drowned: list.length });
      }
      if (broken.length > 0) {
        // Yksittäinen avanto näkyy vain näköetäisyydeltä tai scoutin piirroksesta (ei globaalisti).
        changeTerrain(w, broken, T.WATER, null);
      }
    }
  }

  // 2. Talven lumijäljet ja taistelumerkit
  if (c.season !== 'winter') return;

  for (let i = 0; i < w.units.length; i++) {
    const u = w.units[i]!;
    if (u.dead || flies(u.kind) || u.burrowed) continue;
    const dx = u.x - u.px, dy = u.y - u.py;
    if (dx * dx + dy * dy < 0.0004) continue; // ei liikkunut
    const tx = Math.floor(u.x), ty = Math.floor(u.y);
    if (!inMap(tx, ty, N)) continue;
    const tile = base[idx(tx, ty, N)];
    if (tile === T.WATER || tile === T.BRIDGE) continue;

    const hidden = cloaked(w, u) || veiled(w, u) || isNightSpy(w, u);
    let tr = c.trackers.get(u.id);
    if (!tr) {
      tr = { x: u.px, y: u.py, hiddenTick: -HIDDEN_TRACK_INTERVAL };
      c.trackers.set(u.id, tr);
    }
    const angle = Math.atan2(dy, dx);
    if (hidden) {
      // Näkymätön joukko jättää vain 2 jalanjälkeä 4 s välein (80 askelta).
      if (w.tick - tr.hiddenTick >= HIDDEN_TRACK_INTERVAL) {
        tr.hiddenTick = w.tick;
        tr.x = u.x; tr.y = u.y;
        const nx = -Math.sin(angle), ny = Math.cos(angle);
        const fx = Math.cos(angle), fy = Math.sin(angle);
        const kind: SnowMarkKind = HOOF_KINDS.has(u.kind) ? 'hoof' : 'foot';
        addSnowMark(c, u.x - fx * 0.18 + nx * 0.11, u.y - fy * 0.18 + ny * 0.11, angle, kind, w.tick);
        addSnowMark(c, u.x + fx * 0.12 - nx * 0.11, u.y + fy * 0.12 - ny * 0.11, angle, kind, w.tick);
      }
      continue;
    }

    const gap = trackGapOf(u.kind);
    const gdx = u.x - tr.x, gdy = u.y - tr.y;
    if (gdx * gdx + gdy * gdy >= gap * gap) {
      tr.x = u.x; tr.y = u.y;
      addSnowMark(c, u.x, u.y, angle, trackKindOf(u.kind), w.tick);
    }
  }

  // Taistelun osumamerkit lumessa
  for (let i = 0; i < w.hits.length; i++) {
    const h = w.hits[i]!;
    if (h.kind === 'magic') continue;
    const tx = Math.floor(h.to.x), ty = Math.floor(h.to.y);
    if (!inMap(tx, ty, N)) continue;
    const tile = base[idx(tx, ty, N)];
    if (tile === T.WATER || tile === T.BRIDGE) continue;
    const angle = Math.atan2(h.to.y - h.from.y, h.to.x - h.from.x);
    if (h.kind === 'cannon' || h.kind === 'stone' || h.kind === 'bomb' || h.kind === 'fireball') {
      addSnowMark(c, h.to.x, h.to.y, angle, 'scorch', w.tick);
    } else if (h.kind === 'arrow') {
      // Harvennetaan hieman, jos samalla paikalla on jo tuore nuolimerkki
      const last = c.snowMarks[c.snowMarks.length - 1];
      if (!last || last.kind !== 'arrow' || w.tick - last.tick > 3 || Math.hypot(last.x - h.to.x, last.y - h.to.y) > 0.5) {
        addSnowMark(c, h.to.x + (w.rng.next() - 0.5) * 0.3, h.to.y + (w.rng.next() - 0.5) * 0.3, angle, 'arrow', w.tick);
      }
    } else if (h.kind === 'melee') {
      const last = c.snowMarks[c.snowMarks.length - 1];
      if (!last || last.kind !== 'scuff' || w.tick - last.tick > 6 || Math.hypot(last.x - h.to.x, last.y - h.to.y) > 0.65) {
        addSnowMark(c, h.to.x, h.to.y, angle, 'scuff', w.tick);
      }
    }
  }

  // Vanhentuneiden lumijälkien poisto (2,5 min = 3 000 askelta)
  if (c.snowMarks.length > 0 && w.tick - c.snowMarks[0]!.tick > SNOW_MARK_TICKS) {
    let drop = 0;
    while (drop < c.snowMarks.length && w.tick - c.snowMarks[drop]!.tick > SNOW_MARK_TICKS) drop++;
    c.snowMarks.splice(0, drop);
  }
}

/** Merkitsee kaatuneiden maajoukkojen taistelumerkit lumeen talvella. */
export function recordFallenSnowMarks(w: World): void {
  const c = w.climate;
  if (c.season !== 'winter' || w.fallen.length === 0) return;
  const N = w.mapSize, base = w.ground[0]!;
  for (const u of w.fallen) {
    c.trackers.delete(u.id);
    if (flies(u.kind) || u.burrowed || c.drownedIds.has(u.id)) continue;
    const tx = Math.floor(u.x), ty = Math.floor(u.y);
    if (!inMap(tx, ty, N)) continue;
    const tile = base[idx(tx, ty, N)];
    if (tile === T.WATER || tile === T.BRIDGE) continue;
    const angle = (u.id * 1.618) % (Math.PI * 2);
    addSnowMark(c, u.x, u.y, angle, MACHINE_KINDS.has(u.kind) ? 'scorch' : 'blood', w.tick);
  }
}

/** Asettaa vuodenajan ja vuorokaudenajan suoraan (käytetään tutoriaalissa). */
export function setTutorialClimate(
  w: World,
  season: Season,
  night: boolean,
  opts: { weather?: Weather; thawWarning?: boolean; solidIce?: boolean; announce?: boolean } = {},
): void {
  const c = w.climate;
  c.manual = true;
  const prevSeason = c.season;
  const prevNight = c.isNight;
  c.season = season;
  c.targetNightFactor = night ? 1 : 0;
  c.isNight = night;
  if (season === 'winter') {
    c.fogSpans = [];
    c.mudPatches = [];
    c.mudMask.fill(0);
    c.thawWarning = false;
    c.thawLeft = 0;
    c.weather = opts.weather ?? 'snow';
    if (!c.iceActive) freezeRivers(w);
    if (opts.solidIce) {
      const base = w.ground[0]!;
      for (let i = 0; i < base.length; i++) if (base[i] === T.ICE) c.iceStrength[i] = 3;
    }
    if (opts.announce && prevSeason !== 'winter') announceAll(w, { k: 'seasonWinter' }, 'info');
  } else if (season === 'spring') {
    c.fogSpans = [];
    c.snowMarks = [];
    c.trackers.clear();
    c.weather = opts.weather ?? 'clear';
    if (c.mudPatches.length === 0) generateMudPatches(w);
    if (opts.announce && prevSeason !== 'spring') announceAll(w, { k: 'seasonSpring' }, 'info');
    if (c.iceActive && opts.thawWarning) {
      c.thawWarning = true;
      c.thawLeft = THAW_WARNING_TICKS;
      if (opts.announce) announceAll(w, { k: 'iceThawWarning' }, 'bad');
    } else if (c.iceActive) {
      meltAllIce(w);
    }
  } else if (season === 'autumn') {
    c.mudPatches = [];
    c.mudMask.fill(0);
    c.snowMarks = [];
    c.trackers.clear();
    c.weather = opts.weather ?? 'fog';
    if (c.iceActive) meltAllIce(w);
    if (opts.announce && prevSeason !== 'autumn') announceAll(w, { k: 'seasonAutumn' }, 'info');
  } else {
    c.fogSpans = [];
    c.mudPatches = [];
    c.mudMask.fill(0);
    c.snowMarks = [];
    c.trackers.clear();
    c.weather = opts.weather ?? 'clear';
    if (c.iceActive) meltAllIce(w);
    if (opts.announce && prevSeason !== 'summer') announceAll(w, { k: 'seasonSummer' }, 'info');
  }
  if (opts.announce && night !== prevNight) {
    announceAll(w, { k: night ? 'nightFell' : 'dawnBroke' }, 'info');
  }
  const nightSight = c.isNight ? NIGHT_SIGHT_MUL : 1;
  const nightLight = c.isNight ? NIGHT_LIGHT_MUL : 1;
  const fogMul = c.weather === 'fog' ? FOG_SIGHT_MUL : 1;
  c.sightMul = nightSight * fogMul;
  c.lightMul = nightLight * fogMul;
  c.commandMul = nightLight;
}

/** Koostaa globaalin ClimateView-olion pelaajan näkymään. */
export function climateViewOf(w: World): ClimateView {
  const c = w.climate;
  if (c.manual) {
    const dayPhase = 0.25 + c.nightFactor * 0.5;
    return {
      seasons: true,
      dayNight: true,
      season: c.season,
      seasonTick: 0,
      seasonLeft: 0,
      weather: c.weather,
      isNight: c.isNight,
      dayTick: Math.round(dayPhase * c.dayCycleTicks),
      dayPhase,
      nightFactor: c.nightFactor,
      thawWarning: c.thawWarning,
      thawLeft: c.thawLeft,
      sightMul: c.sightMul,
      lightMul: c.lightMul,
      commandMul: c.commandMul,
    };
  }
  const seasonTick = c.seasons ? w.tick % c.seasonTicks : 0;
  const dayTick = c.dayNight
    ? (w.tick + (c.startNight ? c.dayTicks : 0)) % c.dayCycleTicks
    : (c.startNight ? Math.round(c.dayTicks * 1.5) : Math.round(c.dayTicks * 0.5));
  return {
    seasons: c.seasons,
    dayNight: c.dayNight,
    season: c.season,
    seasonTick,
    seasonLeft: c.seasons ? c.seasonTicks - seasonTick : 0,
    weather: c.weather,
    isNight: c.isNight,
    dayTick,
    ...(c.dayCycleTicks !== DAY_CYCLE_TICKS ? { dayCycleTicks: c.dayCycleTicks } : {}),
    dayPhase: c.dayNight ? dayTick / c.dayCycleTicks : (c.startNight ? 0.75 : 0.25),
    nightFactor: c.nightFactor,
    thawWarning: c.thawWarning,
    thawLeft: c.thawLeft,
    sightMul: c.sightMul,
    lightMul: c.lightMul,
    commandMul: c.commandMul,
  };
}
