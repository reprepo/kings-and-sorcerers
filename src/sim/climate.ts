// Kausisysteemi ja päivä–yö-järjestelmä: vuodenajat, sääjaksot, yövalaistus,
// joen jäätyminen/sulaminen, lumijäljet ja kevään muta-alueet.
import {
  BUILDINGS, DAY_CYCLE_TICKS, DAY_TICKS, DAY_TRANSITION_TICKS, FOG_SIGHT_MUL,
  HIDDEN_TRACK_INTERVAL, ICE_PATH_COST, MINI_RADIUS, MUD_SPEED_MUL, NIGHT_LIGHT_MUL, NIGHT_SIGHT_MUL, PIGEON,
  SEASON_TICKS, SHIP_ICE_SPEED, SNOW_MARK_TICKS, THAW_WARNING_TICKS, WEATHER, isMachine,
} from './data';
import { shallow, slotsAround, type Way } from './path';
import {
  COMMAND_RADIUS, T, idx, inMap,
  type BuildingKind, type ClimatePace, type ClimateView, type IceBreakView, type Season,
  type SnowMark, type SnowMarkKind, type UnitKind, type Vec, type Weather,
} from './types';
import { SPY_EXPOSED_TICKS, STATS, flies, isShip, offGround, speedOf } from './units';
import { naturalFreeze, soaked, spellIceTiles, spellMud, spellWind, throughFog } from './weather';
import { cloaked, devRule, dist, tileOf, type Unit, type World } from './world';
import type { LogMsg } from '../i18n';
import { say } from './belief';

const SEASONS: readonly Season[] = ['summer', 'autumn', 'winter', 'spring'];
const PACE_FACTOR: Record<ClimatePace, number> = { short: 0.5, normal: 1, long: 2 };
const MAX_SNOW_MARKS = 1800;
const HOOF_KINDS: ReadonlySet<UnitKind> = new Set(['cavalry', 'scout', 'messenger', 'minicommander']);
const WHEEL_KINDS: ReadonlySet<UnitKind> = new Set(['catapult', 'mole']);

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
  mudActive: boolean;
  mudMask: Uint8Array;
  mudVersion: number;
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
    mudActive: false,
    mudMask: new Uint8Array(n2),
    mudVersion: 0,
    snowMarks: [],
    nextMarkId: 1,
    trackers: new Map(),
    iceBreaks: [],
    drownedIds: new Set(),
    fogSpans: [],
    terrainChanged: false,
  };
}

/** Alustaa aloitusvuodenajan (esim. jään tai muta-alueet) heti ottelun alkuun, jos aloitus ei ole kesä. */
export function initClimate(w: World): void {
  const c = w.climate;
  if (c.season === 'autumn') {
    c.fogSpans = scheduleAutumnFog(w);
  } else if (c.season === 'winter') {
    c.weather = 'snow';
    freezeRivers(w);
  } else if (c.season === 'spring') {
    generateMudAreas(w);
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

const inSpellFog = (w: World, at: Vec | undefined): number => (at !== undefined && soaked(w, at) ? WEATHER.fogSight : 1);

/** Yksikön tehokas näköetäisyys huomioiden yön, syksyn sumun ja paikassa at olevan loitsitun sumun. */
export const unitSight = (w: World, kind: UnitKind, at?: Vec): number => STATS[kind].sight * w.climate.sightMul * inSpellFog(w, at);

/** Rakennuksen tehokas valosäde huomioiden yön, syksyn sumun ja loitsitun sumun. at = rakennuksen keskikohta. */
export const buildingLight = (w: World, kind: BuildingKind, at?: Vec): number => BUILDINGS[kind].light * w.climate.lightMul * inSpellFog(w, at);

/** Kuinka kaukaa yksikkö näkee paikassa to olevan joukon: loitsitun sumun sisään näkee vain läheltä. */
export const sightTo = (w: World, f: Vec & { kind: UnitKind }, to: Vec): number => throughFog(w, unitSight(w, f.kind, f), to);

/** Sama rakennukselle, jonka keskikohta on at. */
export const lightTo = (w: World, kind: BuildingKind, at: Vec, to: Vec): number => throughFog(w, buildingLight(w, kind, at), to);

/** Komentajan tehokas käskyalue (vain yö vaikuttaa, ei sumu). Minikomentajalla ja lippulaivalla on sama alue. */
export const commandRadius = (w: World, kind: UnitKind): number =>
  (kind === 'commander' ? COMMAND_RADIUS : MINI_RADIUS) * w.climate.commandMul;

/** Onko vakooja yösuojassa (täysin näkymätön vihollisille). Lyönti paljastaa sen hetkeksi yölläkin. */
export const isNightSpy = (w: World, u: { kind: UnitKind; foughtAt: number }): boolean => u.kind === 'spy' && w.climate.isNight && w.tick - u.foughtAt >= SPY_EXPOSED_TICKS;

/** Onko yksikkö kevään tai loitsun muta-alueella (vain maajoukot hidastuvat, ei lentävä vaunu eikä kaivautuja). Mudat eivät kasaudu. */
export function inMud(w: World, u: { kind: UnitKind; burrowed: boolean; x: number; y: number; rowing?: boolean }): boolean {
  const c = w.climate;
  if (flies(u.kind) || u.burrowed) return false;
  if (!u.rowing && spellMud(w, u)) return true;
  if (!c.mudActive) return false;
  const N = w.mapSize;
  const tx = Math.floor(u.x), ty = Math.floor(u.y);
  return inMap(tx, ty, N) && c.mudMask[idx(tx, ty, N)] !== 0;
}

/** Jää kestää aina kaikki joukot; sitä vältetään vain sulamisvaroituksen aikana, kun se on sulamassa joukkojen alta. */
export const iceRisky = (w: World): boolean => w.climate.iceActive && w.climate.thawWarning;

/** Jään reittikustannuskerroin: talvella jää on tavallista maata, sulamisvaroituksen aikana sitä kierretään. */
export const iceCostOf = (w: World): number => (iceRisky(w) ? ICE_PATH_COST : 1);

/** Palauttaa mutamaskin reitinhaulle, jos muta hidastaa tätä kulkutapaa. */
export function mudForWay(w: World, way: Way): Uint8Array | null {
  return w.climate.mudActive && way !== 'fly' && way !== 'dig' ? w.climate.mudMask : null;
}

/** Yksikön tehokas etenemisnopeus ruutuina askeleessa (huomioi mudan, jään ja säävelhon vastatuulen). */
export function effectiveSpeed(w: World, u: { kind: UnitKind; burrowed: boolean; x: number; y: number; rowing?: boolean; wading?: boolean; iceSlow?: number; shieldWall?: boolean; iceStuck?: number; dived?: boolean; safe?: boolean }): number {
  if ((u.iceStuck ?? 0) > w.tick) return 0; // jääsilta jäätyi laivan ympärille
  const ship = isShip(u.kind);
  if (!ship && u.kind !== 'pigeon' && w.spellAreas.length === 0 && !w.climate.mudActive) return speedOf(u); // tavallisin tapaus: mikään ei hidasta
  const base = (ship && !u.dived) || flies(u.kind) ? speedOf(u) * spellWind(w, u) : speedOf(u);
  if (ship) {
    // Jäätä rikkova laiva kulkee puolella nopeudella (naval.ts, Unit.iceSlow). Sukellusvene sukeltaa jään alta täydellä nopeudella.
    if (u.kind === 'submarine') return base;
    if ((u.iceSlow ?? 0) > w.tick) return base * SHIP_ICE_SPEED;
    const N = w.mapSize, tx = Math.floor(u.x), ty = Math.floor(u.y);
    return inMap(tx, ty, N) && w.ground[0][idx(tx, ty, N)] === T.ICE ? base * SHIP_ICE_SPEED : base;
  }
  if (u.kind === 'pigeon' && w.climate.weather === 'fog') return base * PIGEON.fogSpeed;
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
export function inWhirlpool(w: Pick<World, 'whirlpools'>, x: number, y: number): boolean {
  const cx = x + 0.5, cy = y + 0.5;
  for (const wh of w.whirlpools) {
    const dx = cx - wh.x, dy = cy - wh.y;
    const r = wh.r + 0.35;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}

/**
 * Talven alku: jäädyttää kaikki ei-pyörre-vesiruudut ja päivittää tiedon globaalisti.
 * Saaristossa jäätyy vain kapea reunus saarten ympärillä (regions.shore, ICE_RIM ruutua). Avomeri pysyy auki, eikä
 * jää koskaan yhdistä saaria, koska niiden välissä on aina vähintään STRAIT_MIN ruutua vettä.
 */
function freezeRivers(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const n2 = N * N;
  const base = w.ground[0]!;
  const rimOnly = w.mapKind === 'archipelago', shore = w.regions.shore;
  let frozeAny = false;
  // Jääsillan alla jäätyvä ruutu on tästä lähtien tavallista jäätä. Muu loitsittu jää pysyy loitsuna, eikä siitä kerrota kaikille.
  const spellIce = naturalFreeze(w, (i) => (!rimOnly || shore[i] !== 0) && !inWhirlpool(w, i % N, Math.floor(i / N)));
  if (spellIce.turned) frozeAny = true;
  for (let i = 0; i < n2; i++) {
    if (base[i] !== T.WATER) continue;
    if (rimOnly && shore[i] === 0) continue;
    const x = i % N, y = (i - x) / N;
    if (inWhirlpool(w, x, y)) continue;
    for (let t = 0; t < w.ground.length; t++) w.ground[t]![i] = T.ICE;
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
      if (ground[i] !== T.ICE || spellIce.left.has(i)) continue;
      if (b.chart.terrain[i] === T.WATER) { b.chart.terrain[i] = T.ICE; chartHit = true; }
      if (b.liveTerrain[i] === T.WATER) { b.liveTerrain[i] = T.ICE; liveHit = true; }
    }
    if (chartHit) b.chartVersion++;
    if (liveHit) b.liveTerrainVersion++;
    b.planning = null;
  }
  // Jääruudut lasketaan kerran puolta kohti: joukkoja on satoja, eikä jokaisen tarvitse käydä koko karttaa läpi.
  const iceOf = new Map<Uint8Array, Int32Array>();
  for (const u of w.units) {
    if (u.dead || u.nav === w.ground[u.team]) continue;
    const ground = w.ground[u.team]!;
    let ice = iceOf.get(ground);
    if (!ice) {
      const tiles: number[] = [];
      for (let i = 0; i < n2; i++) if (ground[i] === T.ICE && !spellIce.left.has(i)) tiles.push(i);
      iceOf.set(ground, (ice = Int32Array.from(tiles)));
    }
    freezeOn(u.nav, ice);
    if (u.claimed !== u.nav) freezeOn(u.claimed, ice);
  }
}
/** Jää vedeksi maskin ruuduissa. indexOf hyppää jäättömien ohi, ja jääjono käydään suoraan. */
function thawMasked(map: Uint8Array, mask: Uint8Array): void {
  const n = map.length;
  for (let i = map.indexOf(T.ICE); i >= 0; i = map.indexOf(T.ICE, i)) {
    for (; i < n && map[i] === T.ICE; i++) if (mask[i]) map[i] = T.WATER;
  }
}
/** Erillinen pieni funktio: sitä kutsutaan joukkoa kohti, joten se optimoituu heti, vaikka talvi tulee vain kerran. */
function freezeOn(map: Uint8Array, ice: Int32Array): void {
  for (let k = 0; k < ice.length; k++) { const i = ice[k]; if (map[i] === T.WATER) map[i] = T.ICE; }
}

/** Devmoden kuolemattomuus: hukkuva siirtyy lähimmälle maalle. false = sääntö ei koske tätä joukkoa. */
export function rescued(w: World, u: Unit): boolean {
  if (!devRule(w, 'god', u.owner)) return false;
  const at = slotsAround(w.ground[u.team]!, u, 1)[0]!;
  u.x = u.px = at.x; u.y = u.py = at.y;
  u.goal = null; u.path = []; u.pathI = 0; u.aim = null;
  if (!u.active) u.post = { x: at.x, y: at.y };
  return true;
}

/** Kevään sulaminen: kaikki jäljellä oleva jää sulaa vedeksi, ja jäälle jääneet hukkuvat. */
function meltAllIce(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const n2 = N * N;
  const base = w.ground[0]!;
  const meltedTiles = new Set<number>();
  const kept = spellIceTiles(w); // jääsilta kestää omaan loppuunsa asti
  for (let i = 0; i < n2; i++) {
    if (base[i] !== T.ICE || kept.has(i)) continue;
    for (let t = 0; t < w.ground.length; t++) w.ground[t]![i] = T.WATER;
    meltedTiles.add(i);
  }
  c.iceActive = false;
  c.thawWarning = false;
  c.thawLeft = 0;
  if (meltedTiles.size === 0) return;
  c.terrainChanged = true;
  drownAt(w, meltedTiles);

  // Globaali tieto: kaikki pelaajat ja yksiköt tietävät joen sulamisesta.
  const known: number[] = [];
  for (let i = 0; i < n2; i++) if (!kept.has(i)) known.push(i);
  forgetIce(w, known, meltedTiles);
  announceAll(w, { k: 'iceThawed' }, 'info');
}

/** Jää petti rannassa: joukko jää kahlaamaan rantaveteen eikä huku. */
export function staysAfloat(w: World, u: Unit, t: number): boolean {
  if (!shallow(w.ground[u.team], t, w.mapSize)) return false;
  u.wading = true;
  return true;
}

/** Jää petti: sillä ollut paikka siirtyy lähimpään maahan. Muuten joutilas kahlaisi paikalleen ja jäisi veteen. Koskee myös niitä, jotka ovat juuri muualla. */
export function postsAshore(w: World, melted: ReadonlySet<number>): void {
  for (const u of w.units) {
    if (u.dead || flies(u.kind) || isShip(u.kind) || u.oars || !melted.has(tileOf(u.post, w.mapSize))) continue;
    u.post = slotsAround(w.ground[u.team], u.post, 1, u)[0] ?? u.post;
  }
}

/** Jää petti ruuduista: niillä olevat maajoukot hukkuvat, paitsi rannassa kiinni olevissa. Laivat jäävät veteen, ja Saariston lähetti ja scout jatkavat soutaen. */
export function drownAt(w: World, melted: ReadonlySet<number>, all = false): void {
  const c = w.climate, N = w.mapSize;
  const byTile = new Map<number, number>();
  postsAshore(w, melted);
  if (all) for (const t of melted) byTile.set(t, 0); // myös tyhjän ruudun särkyminen näkyy ja kuuluu
  for (const u of w.units) {
    if (u.dead || offGround(u) || u.burrowed || u.oars) continue;
    const t = tileOf(u, N);
    if (!melted.has(t)) continue;
    if (staysAfloat(w, u, t) || rescued(w, u)) continue;
    u.hp = 0;
    u.dead = true;
    c.drownedIds.add(u.id);
    byTile.set(t, (byTile.get(t) ?? 0) + 1);
  }
  for (const [tile, drowned] of byTile) c.iceBreaks.push({ tile, x: (tile % N) + 0.5, y: Math.floor(tile / N) + 0.5, drowned });
}

/** Jää on sulanut: ne pelaajat ja yksiköt, jotka tiesivät jäästä, tietävät myös sulamisesta. melted = ruudut, joiden yli menevä reitti lasketaan uudestaan. */
export function forgetIce(w: World, tiles: readonly number[], melted: ReadonlySet<number>): void {
  for (const p of w.players) {
    const b = p.belief;
    if (!b) continue;
    let chartHit = false, liveHit = false;
    for (const i of tiles) {
      if (b.chart.terrain[i] === T.ICE) { b.chart.terrain[i] = T.WATER; chartHit = true; }
      if (b.liveTerrain[i] === T.ICE) { b.liveTerrain[i] = T.WATER; liveHit = true; }
    }
    if (chartHit) b.chartVersion++;
    if (liveHit) b.liveTerrainVersion++;
    b.planning = null;
  }
  // Kevään sulaessa ruutuja on koko kartta: silloin joukon kartasta etsitään vain jääruudut (indexOf), ja ne
  // tarkistetaan maskista. Tulos on sama kuin ruutu kerrallaan, koska kukin ruutu muuttuu vain jäästä vedeksi.
  const mask = tiles.length > 4096 ? new Uint8Array(w.mapSize * w.mapSize) : null;
  if (mask) for (const i of tiles) mask[i] = 1;
  const thaw = (map: Uint8Array): void => {
    if (mask) thawMasked(map, mask);
    else for (const i of tiles) if (map[i] === T.ICE) map[i] = T.WATER;
  };
  for (const u of w.units) {
    if (u.dead) continue;
    if (u.nav !== w.ground[u.team]) {
      thaw(u.nav);
      if (u.claimed !== u.nav) thaw(u.claimed);
    }
    if (u.goal && !flies(u.kind) && !isShip(u.kind) && !u.oars && u.path.some((t) => melted.has(t))) {
      u.goal = null;
      u.path = [];
      u.pathI = 0;
      u.aim = null;
    }
  }
}

/** Tyhjentää kevään muta-alueet. */
function clearMud(c: ClimateState): void {
  if (!c.mudActive) return;
  c.mudActive = false;
  c.mudMask.fill(0);
  c.mudVersion++;
}

/** Deterministinen 2D-gradienttikohina (vain aritmetiikkaa + Math.sqrt). */
function makeMudNoise(rng: World['rng'], cell: number): (x: number, y: number) => number {
  const size = 32;
  const gx = new Float64Array(size * size);
  const gy = new Float64Array(size * size);
  for (let i = 0; i < gx.length; i++) {
    let x: number, y: number, l: number;
    do { x = rng.range(-1, 1); y = rng.range(-1, 1); l = x * x + y * y; } while (l > 1 || l < 0.01);
    l = Math.sqrt(l);
    gx[i] = x / l; gy[i] = y / l;
  }
  const dot = (cx: number, cy: number, fx: number, fy: number): number => {
    const i = (cy & (size - 1)) * size + (cx & (size - 1));
    return gx[i]! * fx + gy[i]! * fy;
  };
  const fade = (v: number): number => v * v * v * (v * (v * 6 - 15) + 10);
  return (px, py) => {
    const x = px / cell, y = py / cell;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const u = fade(fx), v = fade(fy);
    const a = dot(x0, y0, fx, fy), b = dot(x0 + 1, y0, fx - 1, fy);
    const c = dot(x0, y0 + 1, fx, fy - 1), d = dot(x0 + 1, y0 + 1, fx - 1, fy - 1);
    return a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v;
  };
}

function randUnit(rng: World['rng']): [number, number] {
  let x: number, y: number, l: number;
  do { x = rng.range(-1, 1); y = rng.range(-1, 1); l = x * x + y * y; } while (l > 1 || l < 0.01);
  l = Math.sqrt(l);
  return [x / l, y / l];
}

/** Kevään alku: arpoo deterministisesti suuria, satunnaisen muotoisia orgaanisia muta-alueita ruoholle. */
function generateMudAreas(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const n2 = N * N;
  const ground = w.ground[0]!;
  c.mudMask.fill(0);
  c.mudActive = false;

  // 1. Kelvolliset ruohoruudut: vältetään tukikohdat, kaivokset, rakennukset ja niiden välitön reuna.
  const eligible = new Uint8Array(n2);
  const baseSafe = 8.5;
  let totalGrass = 0;
  let eligibleCount = 0;
  // Kaivosten lähiruudut merkitään kerran kaivoksen ympäriltä samalla etäisyysehdolla, eikä jokaiselle ruudulle käydä kaikkia kaivoksia.
  const here = { x: 0, y: 0 }, nearMine = new Uint8Array(n2);
  for (const m of w.mines) {
    const at = { x: m.x + m.size / 2, y: m.y + m.size / 2 }, r = m.size / 2 + 2.5;
    for (let y = Math.max(1, Math.floor(at.y - r - 1)); y <= Math.min(N - 2, Math.ceil(at.y + r + 1)); y++) {
      for (let x = Math.max(1, Math.floor(at.x - r - 1)); x <= Math.min(N - 2, Math.ceil(at.x + r + 1)); x++) {
        here.x = x + 0.5; here.y = y + 0.5;
        if (dist(at, here) < r) nearMine[idx(x, y, N)] = 1;
      }
    }
  }

  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const ti = idx(x, y, N);
      if (ground[ti] !== T.GRASS) continue;
      totalGrass++;
      if (w.occupied[ti] !== 0) continue;
      // Jätetään 1 ruudun reuna rakennusten ympärille
      let nearBld = false;
      for (let dy = -1; dy <= 1 && !nearBld; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (w.occupied[idx(x + dx, y + dy, N)] !== 0) { nearBld = true; break; }
        }
      }
      if (nearBld) continue;
      here.x = x + 0.5; here.y = y + 0.5;
      if (w.players.some((p) => dist(p.base, here) < baseSafe)) continue;
      if (nearMine[ti]) continue;
      eligible[ti] = 1;
      eligibleCount++;
    }
  }
  if (eligibleCount < 24) {
    c.mudVersion++;
    return;
  }

  // 2. Etäisyyskenttä vesistöihin (jokiin / jäähän) monilähteisellä BFS:llä.
  const waterDist = new Int16Array(n2).fill(999);
  const q = new Int32Array(n2);
  let qh = 0, qt = 0;
  for (let i = 0; i < n2; i++) {
    if (ground[i] === T.WATER || ground[i] === T.ICE) {
      waterDist[i] = 0;
      q[qt++] = i;
    }
  }
  const hasWater = qt > 0;
  while (qh < qt) {
    const cur = q[qh++]!;
    const nd = waterDist[cur]! + 1;
    if (nd > 20) continue;
    const cx = cur % N, cy = (cur - cx) / N;
    if (cx > 0 && waterDist[cur - 1]! > nd) { waterDist[cur - 1] = nd; q[qt++] = cur - 1; }
    if (cx + 1 < N && waterDist[cur + 1]! > nd) { waterDist[cur + 1] = nd; q[qt++] = cur + 1; }
    if (cy > 0 && waterDist[cur - N]! > nd) { waterDist[cur - N] = nd; q[qt++] = cur - N; }
    if (cy + 1 < N && waterDist[cur + N]! > nd) { waterDist[cur + N] = nd; q[qt++] = cur + N; }
  }

  // 3. Määritellään alueiden määrä (5–9 kpl 96×96-kartalla) ja tavoitepinta-ala (~15–20 % ruohosta).
  const scale = (N / 96) * (N / 96);
  const targetAreas = Math.min(24, Math.max(3, Math.round(w.rng.int(5, 9) * scale)));
  const targetShare = w.rng.range(0.15, 0.20);
  const targetTotal = Math.min(Math.floor(eligibleCount * 0.55), Math.max(50, Math.round(totalGrass * targetShare)));
  const rawWeights: number[] = [];
  let wSum = 0;
  for (let k = 0; k < targetAreas; k++) {
    const wt = w.rng.range(0.65, 1.45);
    rawWeights.push(wt);
    wSum += wt;
  }

  // Kerrostettu kohina, jolla jokainen alue saa vapaan, orgaanisen ja epäsäännöllisen muodon.
  const nCoarse = makeMudNoise(w.rng, 11.5);
  const nMed = makeMudNoise(w.rng, 4.8);
  const nFine = makeMudNoise(w.rng, 2.4);
  const mudNoise = (x: number, y: number): number => nCoarse(x, y) + 0.5 * nMed(x, y) + 0.22 * nFine(x, y);

  // Kerätään ehdokassiemenet vesistöjen läheltä ja sisämaasta.
  const nearSeeds: number[] = [];
  const inlandSeeds: number[] = [];
  const allSeeds: number[] = [];
  for (let i = 0; i < n2; i++) {
    if (eligible[i] === 0) continue;
    allSeeds.push(i);
    if (hasWater && waterDist[i]! <= 10) nearSeeds.push(i);
    if (!hasWater || waterDist[i]! >= 7) inlandSeeds.push(i);
  }

  // Varattu maski pitää erilliset muta-alueet selkeästi omina alueinaan (1 ruudun rako väliin).
  const taken = new Uint8Array(n2);
  const seeds: { x: number; y: number }[] = [];
  const visited = new Int32Array(n2);
  let visitMark = 0;
  const inRegion = new Uint8Array(n2);
  let placedAreas = 0;
  let placedTiles = 0;

  // Minimikeko alueen kohinaohjattuun kasvatukseen.
  const heapT: number[] = [];
  const heapS: number[] = [];
  const heapPush = (tile: number, score: number): void => {
    let i = heapT.length;
    heapT.push(tile);
    heapS.push(score);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapS[p]! <= score) break;
      heapT[i] = heapT[p]!; heapS[i] = heapS[p]!;
      i = p;
    }
    heapT[i] = tile; heapS[i] = score;
  };
  const heapPop = (): number => {
    const top = heapT[0]!;
    const lt = heapT.pop()!;
    const ls = heapS.pop()!;
    if (heapT.length > 0) {
      let i = 0;
      const len = heapT.length;
      for (;;) {
        let l = (i << 1) + 1;
        if (l >= len) break;
        const r = l + 1;
        if (r < len && heapS[r]! < heapS[l]!) l = r;
        if (ls <= heapS[l]!) break;
        heapT[i] = heapT[l]!; heapS[i] = heapS[l]!;
        i = l;
      }
      heapT[i] = lt; heapS[i] = ls;
    }
    return top;
  };

  const nearTarget = hasWater ? Math.ceil(targetAreas * 0.65) : 0;
  const maxAttempts = targetAreas * 4;

  for (let attempt = 0; attempt < maxAttempts && placedAreas < targetAreas; attempt++) {
    const preferWater = placedAreas < nearTarget && nearSeeds.length > 0;
    const pool = preferWater ? nearSeeds : (inlandSeeds.length > 0 ? inlandSeeds : allSeeds);
    if (pool.length === 0) break;

    // Etsitään hyvin erillään oleva aloituspiste.
    const minGap = Math.max(7, 13 - Math.floor(attempt / targetAreas) * 2);
    let seed = -1;
    for (let tries = 0; tries < 40; tries++) {
      const cand = pool[w.rng.int(0, pool.length - 1)]!;
      if (taken[cand] !== 0) continue;
      const sx = cand % N, sy = (cand - sx) / N;
      if (seeds.some((s) => dist(s, { x: sx, y: sy }) < minGap)) continue;
      seed = cand;
      break;
    }
    if (seed < 0) continue;

    const sx = seed % N, sy = (seed - sx) / N;
    const wt = rawWeights[placedAreas] ?? 1;
    const budget = Math.max(36, Math.min(220, Math.round((targetTotal * wt) / wSum)));

    // Satunnainen venytysakseli + 1–2 sivulohkoa luovat luonnollisia kaarevia, munuaismaisia ja haarautuvia muotoja.
    const [ax, ay] = randUnit(w.rng);
    const stretch = w.rng.range(1.2, 2.05);
    const lobes: { x: number; y: number }[] = [{ x: sx, y: sy }];
    const extraLobes = w.rng.int(1, 2);
    for (let l = 0; l < extraLobes; l++) {
      const [lx, ly] = randUnit(w.rng);
      const d = w.rng.range(3.0, 6.2);
      lobes.push({ x: sx + lx * d, y: sy + ly * d });
    }
    const noiseAmp = w.rng.range(4.4, 6.4);
    const ox = w.rng.range(0, 64), oy = w.rng.range(0, 64);

    const scoreOf = (x: number, y: number, ti: number): number => {
      let bestD = Infinity;
      for (let l = 0; l < lobes.length; l++) {
        const lb = lobes[l]!;
        const dx = x - lb.x, dy = y - lb.y;
        const along = dx * ax + dy * ay;
        const across = -dx * ay + dy * ax;
        const d = Math.sqrt((along / stretch) * (along / stretch) + across * across);
        if (d < bestD) bestD = d;
      }
      const riverPull = preferWater && waterDist[ti]! <= 9 ? -0.30 * Math.max(0, 7 - waterDist[ti]!) : 0;
      return bestD + mudNoise(x + ox, y + oy) * noiseAmp + riverPull;
    };

    visitMark++;
    heapT.length = 0;
    heapS.length = 0;
    visited[seed] = visitMark;
    heapPush(seed, scoreOf(sx, sy, seed));

    const region: number[] = [];
    while (heapT.length > 0 && region.length < budget) {
      const cur = heapPop();
      region.push(cur);
      inRegion[cur] = 1;
      const cx = cur % N, cy = (cur - cx) / N;
      const nbs = [cur - 1, cur + 1, cur - N, cur + N];
      for (let k = 0; k < 4; k++) {
        const nb = nbs[k]!;
        if (nb < 0 || nb >= n2 || visited[nb] === visitMark) continue;
        const nx = nb % N, ny = (nb - nx) / N;
        if (Math.abs(nx - cx) + Math.abs(ny - cy) !== 1) continue;
        visited[nb] = visitMark;
        if (eligible[nb] === 0 || taken[nb] !== 0) continue;
        heapPush(nb, scoreOf(nx, ny, nb));
      }
    }

    // Morfologinen siistiminen: täytetään 1 ruudun reiät ja karsitaan yksittäiset piikit.
    const toAdd: number[] = [];
    const seenHole = new Set<number>();
    for (let i = 0; i < region.length; i++) {
      const t = region[i]!;
      const nbs = [t - 1, t + 1, t - N, t + N];
      for (let k = 0; k < 4; k++) {
        const nb = nbs[k]!;
        if (nb < 0 || nb >= n2 || inRegion[nb] !== 0 || eligible[nb] === 0 || taken[nb] !== 0 || seenHole.has(nb)) continue;
        seenHole.add(nb);
        let cnt = 0;
        if (nb > 0 && inRegion[nb - 1] !== 0) cnt++;
        if (nb + 1 < n2 && inRegion[nb + 1] !== 0) cnt++;
        if (nb >= N && inRegion[nb - N] !== 0) cnt++;
        if (nb + N < n2 && inRegion[nb + N] !== 0) cnt++;
        if (cnt >= 3) toAdd.push(nb);
      }
    }
    for (const t of toAdd) { inRegion[t] = 1; region.push(t); }

    let kept = region;
    for (let pass = 0; pass < 2; pass++) {
      const trim: number[] = [];
      for (let i = 0; i < kept.length; i++) {
        const t = kept[i]!;
        let cnt = 0;
        if (t > 0 && inRegion[t - 1] !== 0) cnt++;
        if (t + 1 < n2 && inRegion[t + 1] !== 0) cnt++;
        if (t >= N && inRegion[t - N] !== 0) cnt++;
        if (t + N < n2 && inRegion[t + N] !== 0) cnt++;
        if (cnt <= 1) trim.push(t);
      }
      if (trim.length === 0) break;
      for (const t of trim) inRegion[t] = 0;
      kept = kept.filter((t) => inRegion[t] !== 0);
    }

    // Säilytetään vain suurin yhtenäinen komponentti, jotta erillisiä täpliä ei jää.
    let bestComp: number[] = [];
    visitMark++;
    for (let i = 0; i < kept.length; i++) {
      const start = kept[i]!;
      if (visited[start] === visitMark) continue;
      const comp: number[] = [start];
      visited[start] = visitMark;
      for (let h = 0; h < comp.length; h++) {
        const cur = comp[h]!;
        const cx = cur % N, cy = (cur - cx) / N;
        const nbs = [cur - 1, cur + 1, cur - N, cur + N];
        for (let k = 0; k < 4; k++) {
          const nb = nbs[k]!;
          if (nb < 0 || nb >= n2 || inRegion[nb] === 0 || visited[nb] === visitMark) continue;
          const nx = nb % N, ny = (nb - nx) / N;
          if (Math.abs(nx - cx) + Math.abs(ny - cy) !== 1) continue;
          visited[nb] = visitMark;
          comp.push(nb);
        }
      }
      if (comp.length > bestComp.length) bestComp = comp;
    }

    // Nollataan väliaikainen aluetaulukko.
    for (let i = 0; i < region.length; i++) inRegion[region[i]!] = 0;

    if (bestComp.length < 20) continue;

    // Kirjataan muta-alue kartalle ja varataan 1 ruudun reuna erottamaan naapurialueet.
    for (let i = 0; i < bestComp.length; i++) {
      const t = bestComp[i]!;
      c.mudMask[t] = 1;
      const tx = t % N, ty = (t - tx) / N;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = tx + dx, ny = ty + dy;
          if (inMap(nx, ny, N)) taken[idx(nx, ny, N)] = 1;
        }
      }
    }
    seeds.push({ x: sx, y: sy });
    placedAreas++;
    placedTiles += bestComp.length;
  }

  c.mudActive = placedTiles > 0;
  c.mudVersion++;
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
        clearMud(c);
        freezeRivers(w);
        announceAll(w, { k: 'seasonWinter' }, 'info');
      } else if (nextSeason === 'spring') {
        c.fogSpans = [];
        c.snowMarks = [];
        c.trackers.clear();
        generateMudAreas(w);
        announceAll(w, { k: 'seasonSpring' }, 'info');
        if (c.iceActive) {
          c.thawWarning = true;
          c.thawLeft = THAW_WARNING_TICKS;
          announceAll(w, { k: 'iceThawWarning' }, 'bad');
        }
      } else {
        // Kesä
        c.fogSpans = [];
        clearMud(c);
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
  c.snowMarks.push(Object.freeze({ id: c.nextMarkId++, x, y, angle, kind, tick })); // ei muutu enää: pakkaus tunnistaa saman jäljen heti (codec.ts)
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

/** Luo talviset lumijäljet ja osumamerkit (kutsutaan moveAll:n jälkeen). Jää ei murru kuorman alla. */
export function stepSnowMarks(w: World): void {
  const c = w.climate;
  const N = w.mapSize;
  const base = w.ground[0]!;

  if (c.season !== 'winter') return;

  for (let i = 0; i < w.units.length; i++) {
    const u = w.units[i]!;
    if (u.dead || offGround(u) || u.burrowed) continue;
    const dx = u.x - u.px, dy = u.y - u.py;
    if (dx * dx + dy * dy < 0.0004) continue; // ei liikkunut
    const tx = Math.floor(u.x), ty = Math.floor(u.y);
    if (!inMap(tx, ty, N)) continue;
    const tile = base[idx(tx, ty, N)];
    if (tile === T.WATER || tile === T.BRIDGE) continue;

    const hidden = cloaked(w, u) || isNightSpy(w, u);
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
    if (offGround(u) || u.burrowed || u.raised || c.drownedIds.has(u.id)) continue;
    const tx = Math.floor(u.x), ty = Math.floor(u.y);
    if (!inMap(tx, ty, N)) continue;
    const tile = base[idx(tx, ty, N)];
    if (tile === T.WATER || tile === T.BRIDGE) continue;
    const angle = (u.id * 1.618) % (Math.PI * 2);
    addSnowMark(c, u.x, u.y, angle, isMachine(u.kind) ? 'scorch' : 'blood', w.tick);
  }
}

/** Asettaa vuodenajan ja vuorokaudenajan suoraan (käytetään tutoriaalissa). */
export function setTutorialClimate(
  w: World,
  season: Season,
  night: boolean,
  opts: { weather?: Weather; thawWarning?: boolean; announce?: boolean } = {},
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
    clearMud(c);
    c.thawWarning = false;
    c.thawLeft = 0;
    c.weather = opts.weather ?? 'snow';
    if (!c.iceActive) freezeRivers(w);
    if (opts.announce && prevSeason !== 'winter') announceAll(w, { k: 'seasonWinter' }, 'info');
  } else if (season === 'spring') {
    c.fogSpans = [];
    c.snowMarks = [];
    c.trackers.clear();
    c.weather = opts.weather ?? 'clear';
    if (!c.mudActive) generateMudAreas(w);
    if (opts.announce && prevSeason !== 'spring') announceAll(w, { k: 'seasonSpring' }, 'info');
    if (c.iceActive && opts.thawWarning) {
      c.thawWarning = true;
      c.thawLeft = THAW_WARNING_TICKS;
      if (opts.announce) announceAll(w, { k: 'iceThawWarning' }, 'bad');
    } else if (c.iceActive) {
      meltAllIce(w);
    }
  } else if (season === 'autumn') {
    clearMud(c);
    c.snowMarks = [];
    c.trackers.clear();
    c.weather = opts.weather ?? 'fog';
    if (c.iceActive) meltAllIce(w);
    if (opts.announce && prevSeason !== 'autumn') announceAll(w, { k: 'seasonAutumn' }, 'info');
  } else {
    c.fogSpans = [];
    clearMud(c);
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

/** Devmode: vaihtaa kauden, vuorokaudenajan tai sään heti, ja ilmasto pysyy siinä. null = takaisin ottelun omaan kelloon. */
export function setDevClimate(w: World, change: { season?: Season; night?: boolean; weather?: Weather } | null): void {
  const c = w.climate;
  if (change === null) {
    if (!c.manual) return;
    const season = SEASONS[(c.startSeasonIdx + (c.seasons ? Math.floor(w.tick / c.seasonTicks) : 0)) % 4]!;
    if (season !== c.season) setTutorialClimate(w, season, c.isNight, { weather: season === 'winter' ? 'snow' : 'clear' });
    if (season === 'autumn' && c.fogSpans.length === 0) c.fogSpans = scheduleAutumnFog(w);
    c.manual = false;
    return;
  }
  const season = change.season ?? c.season, calm = season === 'winter' ? 'snow' : 'clear';
  const weather = change.weather ?? (season === c.season ? c.weather : calm);
  setTutorialClimate(w, season, change.night ?? c.isNight, { weather, thawWarning: season === c.season && c.thawWarning });
  c.nightFactor = c.targetNightFactor;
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
