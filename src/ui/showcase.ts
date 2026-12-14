// Alkuvalikon elävä taustapeli: tekoälyjen välisiä otteluita satunnaisilla siemenillä
// ja pehmeästi vaihtuvilla kohtauksilla.
import { createAi, type Ai, type Level } from '../ai/index';
import type { Overlay, Renderer } from '../render/renderer';
import { createShowcase } from '../sim/game';
import { MAP_SIZE, mapSizeOf, TPS, type Faction, type Game, type GameView, type PlayerId, type Season, type ShowcaseMatch, type Vec } from '../sim/types';
import { advance, isSoldier, randomSeed } from './logic';

export type ShowcaseMode = 'full' | 'ink';
export type ShowcaseFraming = 'menu' | 'center';

export interface ShowcaseInfo {
  seed: string;
  mode: ShowcaseMode;
  season: Season;
}

const SHOWCASE_SEASONS: readonly Season[] = ['summer', 'autumn', 'winter', 'spring'];

/** Kierrättää kaikki 4 vuodenaikaa sekoitetussa järjestyksessä toistamatta samaa peräkkäin. */
export function createSeasonBag(random: () => number = Math.random): () => Season {
  let bag: Season[] = [];
  let last: Season | null = null;
  return () => {
    if (bag.length === 0) {
      bag = [...SHOWCASE_SEASONS];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j]!, bag[i]!];
      }
      if (last !== null && bag[bag.length - 1] === last) {
        const swap = Math.floor(random() * (bag.length - 1));
        [bag[swap], bag[bag.length - 1]] = [bag[bag.length - 1]!, bag[swap]!];
      }
    }
    const picked = bag.pop()!;
    last = picked;
    return picked;
  };
}

export interface ShowcaseCallbacks {
  onScene?: (info: ShowcaseInfo) => void;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  framingShift: number;
  elapsed: number;
  driftAngle: number;
  driftSign: number;
}

export interface CameraStepOpts {
  target: Vec;
  dt: number;
  framing: ShowcaseFraming;
  viewportWidth: number;
  reducedMotion: boolean;
  mapSize?: number;
}

const SCENE_MS = 17_000;
const FADE_OUT_MS = 850;
const FADE_IN_MS = 950;
const OVER_GRACE_MS = 2_500;
const FOCUS_INTERVAL_MS = 1_200;
const HIT_MEMORY_MS = 1_600;

const INITIAL_WARM_MIN = 130 * TPS; // 2600 askelta (~2,1 min) — ensimmäinen kohtaus aukeaa nopeasti
const INITIAL_WARM_SPAN = 20 * TPS; // enintään ~3000 askelta
const NEXT_WARM_MIN = 130 * TPS;    // 2600 askelta (~2,1 min)
const NEXT_WARM_SPAN = 190 * TPS;   // 2600..6400 askelta (~2,1..5,3 min)

const ACTIVE_WARM_BUDGET_MS = 3.5;  // taustalämmitys elävän kohtauksen aikana
const IDLE_WARM_BUDGET_MS = 10;     // lämmitys verhon ollessa täysin peittävä
const MAX_DT_S = 0.1;
const PLAY_SPEED = 1.0;

const FOCUS_MARGIN = 8;
const SKIRMISH_DIST = 14;
const ZOOM_MIN = 31;
const ZOOM_MAX = 37;
const ZOOM_MID = (ZOOM_MIN + ZOOM_MAX) / 2;
const ZOOM_AMP = (ZOOM_MAX - ZOOM_MIN) / 2;
const MENU_DESKTOP_WIDTH = 820;
const MENU_SHIFT_FRAC = 0.16;
const MAX_SIM_RETRIES = 2;

const EMPTY_OVERLAY: Overlay = {
  selected: new Set(),
  dragBox: null,
  queued: [],
  hover: null,
  aim: null,
  preview: null,
  flashes: [],
  selectedBuilding: null,
  selectedMine: null,
  placing: null,
};

const smoothstep = (t: number): number => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

// ---- Puhdas kameran ja kohdepisteen valinta ----

interface FocusPoint { x: number; y: number; weight: number }

const isMoving = (u: { x: number; y: number; px: number; py: number }): boolean =>
  Math.hypot(u.x - u.px, u.y - u.py) > 0.002;

/** Rajaa kameran kohdepisteen siististi kartan sisäpuolelle. */
export function clampFocus(p: Vec, mapSize = MAP_SIZE): Vec {
  const clamp = (v: number): number => {
    const safe = Number.isFinite(v) ? v : mapSize / 2;
    return Math.max(FOCUS_MARGIN, Math.min(mapSize - FOCUS_MARGIN, safe));
  };
  return { x: clamp(p.x), y: clamp(p.y) };
}

/** Etsii painotetusti tiheimmän ryppään säteen sisältä, jottei kamera jää kahden eri alueen väliin tyhjän päälle. */
function bestCluster(points: readonly FocusPoint[], radius: number): Vec | null {
  if (!points.length) return null;
  const r2 = radius * radius;
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    let score = 0;
    for (let j = 0; j < points.length; j++) {
      const b = points[j]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (dx * dx + dy * dy <= r2) score += b.weight;
    }
    if (score > bestScore) { bestScore = score; bestIdx = i; }
  }
  const anchor = points[bestIdx]!;
  let sx = 0, sy = 0, sw = 0;
  for (const b of points) {
    const dx = b.x - anchor.x, dy = b.y - anchor.y;
    if (dx * dx + dy * dy <= r2) {
      sx += b.x * b.weight;
      sy += b.y * b.weight;
      sw += b.weight;
    }
  }
  return sw > 0 ? { x: sx / sw, y: sy / sw } : { x: anchor.x, y: anchor.y };
}

/** Valitsee kartan kiinnostavimman kohdepisteen: 1) taistelu, 2) liikkuva armeija/partio, 3) elävä tukikohta. */
export function pickFocus(view: GameView, mode: ShowcaseMode): Vec {
  const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
  // 1a. Tuoreet iskut ja laukaukset
  if (view.hits.length > 0) {
    const hitPts: FocusPoint[] = view.hits.map((h) => ({
      x: (h.from.x + h.to.x) / 2,
      y: (h.from.y + h.to.y) / 2,
      weight: h.splash > 0 ? 2 : 1,
    }));
    const hitFocus = bestCluster(hitPts, SKIRMISH_DIST);
    if (hitFocus) return clampFocus(hitFocus, mapSize);
  }

  const liveOwn = mode === 'ink' ? view.own.filter((u) => u.live) : view.own;
  const enemies = view.enemies;

  // 1b. Lähellä toisiaan olevat omat ja vihollisen joukot (kahakka)
  if (liveOwn.length > 0 && enemies.length > 0) {
    const d2Max = SKIRMISH_DIST * SKIRMISH_DIST;
    const engagedOwn = new Set<number>();
    const engagedEnemies = new Set<number>();
    for (let i = 0; i < liveOwn.length; i++) {
      const o = liveOwn[i]!;
      for (let j = 0; j < enemies.length; j++) {
        const e = enemies[j]!;
        const dx = o.x - e.x, dy = o.y - e.y;
        if (dx * dx + dy * dy <= d2Max) {
          engagedOwn.add(i);
          engagedEnemies.add(j);
        }
      }
    }
    if (engagedOwn.size > 0) {
      const skirmishPts: FocusPoint[] = [];
      for (const i of engagedOwn) {
        const o = liveOwn[i]!;
        skirmishPts.push({ x: o.x, y: o.y, weight: o.state === 'fighting' ? 2 : 1 });
      }
      for (const j of engagedEnemies) {
        const e = enemies[j]!;
        skirmishPts.push({ x: e.x, y: e.y, weight: e.state === 'fighting' ? 2 : 1 });
      }
      const clash = bestCluster(skirmishPts, SKIRMISH_DIST);
      if (clash) return clampFocus(clash, mapSize);
    }
  }

  // 1c. Taistelevat yksiköt (esim. rakennusta vastaan tai lyöntien välissä)
  const fighters: FocusPoint[] = [];
  for (const o of liveOwn) if (o.state === 'fighting') fighters.push({ x: o.x, y: o.y, weight: 2 });
  if (mode === 'full') {
    for (const e of enemies) if (e.state === 'fighting') fighters.push({ x: e.x, y: e.y, weight: 2 });
  }
  if (fighters.length > 0) {
    const fightFocus = bestCluster(fighters, 12);
    if (fightFocus) return clampFocus(fightFocus, mapSize);
  }

  // 2. Liikkuva armeija tai partio (ink-tilassa vain reaaliajassa valaistut omat joukot)
  const armyPts: FocusPoint[] = [];
  let hasMovingMilitary = false;
  let soldierCount = 0;
  const considerUnit = (u: { kind: GameView['own'][number]['kind']; x: number; y: number; px: number; py: number }): void => {
    if (u.kind === 'worker' || u.kind === 'messenger') return;
    const moving = isMoving(u);
    const combat = isSoldier(u.kind) || u.kind === 'sorcerer';
    if (combat) soldierCount++;
    if (moving) hasMovingMilitary = true;
    if (combat) {
      armyPts.push({ x: u.x, y: u.y, weight: moving ? 5 : 2 });
    } else if (u.kind === 'commander' || u.kind === 'minicommander') {
      if (moving) armyPts.push({ x: u.x, y: u.y, weight: 3.5 });
    } else if (moving) {
      // scout, spy, decoy liikkeessä
      armyPts.push({ x: u.x, y: u.y, weight: 2.5 });
    }
  };
  for (const o of liveOwn) considerUnit(o);
  if (mode === 'full') for (const e of enemies) considerUnit(e);

  if (armyPts.length > 0 && (hasMovingMilitary || soldierCount >= 2)) {
    const armyFocus = bestCluster(armyPts, 10);
    if (armyFocus) return clampFocus(armyFocus, mapSize);
  }

  // 3. Elävä tukikohta: rakennukset, työläiset ja päärakennus
  const basePts: FocusPoint[] = [];
  for (const b of view.buildings) {
    const main = b.kind === 'main' || b.kind === 'fortress' || b.kind === 'castle';
    basePts.push({ x: b.x + b.size / 2, y: b.y + b.size / 2, weight: main ? 3 : 1.5 });
  }
  for (const o of liveOwn) {
    if (o.kind === 'worker') basePts.push({ x: o.x, y: o.y, weight: isMoving(o) ? 1.5 : 1 });
  }
  if (mode === 'full' && basePts.length === 0) {
    for (const b of view.enemyBuildings) {
      basePts.push({ x: b.x + b.size / 2, y: b.y + b.size / 2, weight: 1.5 });
    }
    for (const e of enemies) basePts.push({ x: e.x, y: e.y, weight: 1 });
  }
  if (basePts.length > 0) {
    const baseFocus = bestCluster(basePts, 18);
    if (baseFocus) return clampFocus(baseFocus, mapSize);
  }

  return clampFocus(view.base, mapSize);
}

/** Luo kohtauksen alkuasennon kameralle suoraan kohdepisteeseen. */
export function createCameraState(focus: Vec, framing: ShowcaseFraming, viewportWidth: number, random: () => number = Math.random, mapSize = MAP_SIZE): CameraState {
  const clamped = clampFocus(focus, mapSize);
  const driftAngle = random() * Math.PI * 2;
  const driftSign = random() < 0.5 ? 1 : -1;
  const zoom = ZOOM_MID + Math.sin(driftAngle) * (ZOOM_AMP * 0.6);
  const framingShift = framing === 'menu' && viewportWidth >= MENU_DESKTOP_WIDTH ? MENU_SHIFT_FRAC : 0;
  const visW = viewportWidth / Math.max(1, zoom);
  return {
    x: clamped.x - framingShift * visW,
    y: clamped.y,
    zoom,
    framingShift,
    elapsed: 0,
    driftAngle,
    driftSign,
  };
}

/** Askeltaa kameraa pehmeästi kohti kohdepistettä hitaalla hengityksellä ja kehystyksellä. */
export function stepCamera(cam: CameraState, opts: CameraStepOpts): CameraState {
  const dt = Math.max(0, Math.min(MAX_DT_S, opts.dt));
  const elapsed = cam.elapsed + dt;

  const zoomAmp = opts.reducedMotion ? 0.5 : ZOOM_AMP;
  const wantZoom = ZOOM_MID + zoomAmp * Math.sin(elapsed * 0.28 * cam.driftSign + cam.driftAngle);
  const zoom = cam.zoom + (wantZoom - cam.zoom) * (1 - Math.exp(-dt * 1.4));

  const wantShift = opts.framing === 'menu' && opts.viewportWidth >= MENU_DESKTOP_WIDTH ? MENU_SHIFT_FRAC : 0;
  const framingShift = cam.framingShift + (wantShift - cam.framingShift) * (1 - Math.exp(-dt * 4.5));

  const driftRadius = opts.reducedMotion ? 0.4 : 2.6;
  const driftX = Math.cos(cam.driftAngle + elapsed * 0.18) * driftRadius;
  const driftY = Math.sin(cam.driftAngle + elapsed * 0.14) * driftRadius * 0.7;
  const drifted = clampFocus({ x: opts.target.x + driftX, y: opts.target.y + driftY }, opts.mapSize);

  const visW = opts.viewportWidth / Math.max(1, zoom);
  const desiredX = drifted.x - framingShift * visW;
  const desiredY = drifted.y;

  const followRate = opts.reducedMotion ? 0.6 : 1.1;
  const alpha = 1 - Math.exp(-dt * followRate);
  return {
    x: cam.x + (desiredX - cam.x) * alpha,
    y: cam.y + (desiredY - cam.y) * alpha,
    zoom,
    framingShift,
    elapsed,
    driftAngle: cam.driftAngle,
    driftSign: cam.driftSign,
  };
}

// ---- Simuloidun kohtauksen elinkaari ----

interface SceneSim {
  seed: string;
  mode: ShowcaseMode;
  season: Season;
  perspective: PlayerId;
  match: ShowcaseMatch;
  seat0: Game;
  seat1: Game;
  ai0: Ai;
  ai1: Ai;
  targetTicks: number;
  ready: boolean;
  retries: number;
  cachedView: { tick: number; perspective: PlayerId; view: GameView } | null;
}

function createSceneSim(mode: ShowcaseMode, initial: boolean, season: Season, retries = 0): SceneSim {
  const seed = randomSeed();
  const swap = Math.random() < 0.5;
  const f0: Faction = swap ? 'noble' : 'brute';
  const f1: Faction = swap ? 'brute' : 'noble';
  const perspective: PlayerId = Math.random() < 0.5 ? 0 : 1;
  const level0: Level = Math.random() < 0.5 ? 'normal' : 'hard';
  const level1: Level = Math.random() < 0.5 ? 'normal' : 'hard';
  const startNight = Math.random() < 0.4;
  const match = createShowcase({
    seed,
    forgedStart: false,
    seasons: true,
    dayNight: true,
    startSeason: season,
    startNight,
    players: [
      { faction: f0, team: 0, control: 'seat' },
      { faction: f1, team: 1, control: 'seat' },
    ],
  });
  const seat0 = match.seat(0);
  const seat1 = match.seat(1);
  const ai0 = createAi({ seed: `${seed}/0`, level: level0 });
  const ai1 = createAi({ seed: `${seed}/1`, level: level1 });
  const minTicks = initial ? INITIAL_WARM_MIN : NEXT_WARM_MIN;
  const span = initial ? INITIAL_WARM_SPAN : NEXT_WARM_SPAN;
  const targetTicks = minTicks + Math.floor(Math.random() * span);
  return { seed, mode, season, perspective, match, seat0, seat1, ai0, ai1, targetTicks, ready: false, retries, cachedView: null };
}

function stepSim(sim: SceneSim): void {
  if (sim.match.over) return;
  sim.ai0.step(sim.seat0);
  sim.ai1.step(sim.seat1);
  sim.match.step();
}

function viewFor(sim: SceneSim): GameView {
  const tick = sim.match.tick;
  if (sim.cachedView && sim.cachedView.tick === tick && sim.cachedView.perspective === sim.perspective) {
    return sim.cachedView.view;
  }
  const view = sim.mode === 'full'
    ? sim.match.omniscientView(sim.perspective)
    : { ...sim.match.seat(sim.perspective).view(), routes: [], pending: [] };
  sim.cachedView = { tick, perspective: sim.perspective, view };
  return view;
}

function isLivelyEnough(sim: SceneSim): boolean {
  const v = sim.match.omniscientView(sim.perspective);
  return v.own.length + v.enemies.length >= 4 || v.buildings.length + v.enemyBuildings.length >= 2;
}

/** Valitsee ink-tilassa sen puolen, jolla on enemmän eläviä valaistuja yksiköitä. */
function finalizePerspective(sim: SceneSim): void {
  if (sim.mode !== 'ink') return;
  const curLive = sim.match.seat(sim.perspective).view().own.filter((u) => u.live).length;
  if (curLive >= 3) return;
  const alt: PlayerId = sim.perspective === 0 ? 1 : 0;
  const altLive = sim.match.seat(alt).view().own.filter((u) => u.live).length;
  if (altLive > curLive) sim.perspective = alt;
}

function warmScene(sim: SceneSim, budgetMs: number, initial: boolean): SceneSim {
  if (sim.ready) return sim;
  const deadline = performance.now() + budgetMs;
  while (!sim.ready) {
    if (sim.match.over) {
      if (isLivelyEnough(sim) || sim.retries >= MAX_SIM_RETRIES) {
        finalizePerspective(sim);
        sim.ready = true;
        break;
      }
      // Ottelu päättyi liian tyhjänä: arvotaan uusi siemen seuraavalla ruudulla.
      return createSceneSim(sim.mode, initial, sim.season, sim.retries + 1);
    }
    if (sim.match.tick >= sim.targetTicks) {
      finalizePerspective(sim);
      sim.ready = true;
      break;
    }
    stepSim(sim);
    if (performance.now() >= deadline) break;
  }
  return sim;
}

// ---- Alkuvalikon taustaesittely ----

type Phase = 'boot' | 'fadeIn' | 'play' | 'fadeOut' | 'swap';

export class MenuShowcase {
  private veil: HTMLDivElement;
  private gl: Renderer | null = null;
  private glFailed = false;
  private running = false;
  private destroyed = false;
  private framing: ShowcaseFraming = 'menu';

  private raf = 0;
  private lastTime = 0;
  private acc = 0;

  private phase: Phase = 'boot';
  private phaseMs = 0;
  private sceneMs = 0;
  private overMs = 0;
  private focusTimerMs = 0;
  private nextMode: ShowcaseMode = 'full';
  private nextSeason = createSeasonBag();

  private active: SceneSim | null = null;
  private nextSim: SceneSim | null = null;
  private cam: CameraState | null = null;
  private focus: Vec = { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
  private recentHit: { at: Vec; leftMs: number } | null = null;

  constructor(private host: HTMLElement, renderer: Promise<Renderer>, private callbacks?: ShowcaseCallbacks) {
    this.veil = document.createElement('div');
    this.veil.className = 'tausta-verho';
    this.veil.setAttribute('aria-hidden', 'true');
    this.veil.style.pointerEvents = 'none';
    this.veil.style.opacity = '0';
    this.veil.hidden = true;
    host.append(this.veil);

    renderer.then(
      (r) => {
        if (this.destroyed) return;
        this.gl = r;
      },
      () => {
        this.glFailed = true;
        this.stop();
      },
    );

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
    }
  }

  start(): void {
    if (this.running || this.destroyed || this.glFailed) return;
    this.running = true;
    this.phase = 'boot';
    this.phaseMs = 0;
    this.sceneMs = 0;
    this.overMs = 0;
    this.focusTimerMs = 0;
    this.acc = 0;
    this.lastTime = 0;
    this.recentHit = null;
    this.active = null;
    this.nextSim = null;
    this.cam = null;
    this.nextMode = 'full';

    this.veil.hidden = false;
    this.veil.style.opacity = '1';
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    this.gl?.setFullLight(false);
    this.veil.style.opacity = '0';
    this.veil.hidden = true;
    this.active = null;
    this.nextSim = null;
    this.cam = null;
    this.recentHit = null;
    this.acc = 0;
    this.lastTime = 0;
  }

  next(): void {
    if (!this.running || this.destroyed) return;
    if (this.phase === 'play') {
      this.phase = 'fadeOut';
      this.phaseMs = 0;
    } else if (this.phase === 'fadeIn') {
      const curOpacity = 1 - smoothstep(this.phaseMs / FADE_IN_MS);
      this.phase = 'fadeOut';
      this.phaseMs = curOpacity * FADE_OUT_MS;
    }
  }

  setFraming(framing: ShowcaseFraming): void {
    this.framing = framing;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
    }
    this.veil.remove();
  }

  private onVisibility = (): void => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
      this.lastTime = 0;
    } else if (this.running && !this.destroyed && !this.glFailed) {
      this.lastTime = 0;
      this.schedule();
    }
  };

  private schedule(): void {
    if (!this.running || this.destroyed || this.glFailed || this.raf) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private reducedMotion(): boolean {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private viewportWidth(): number {
    return Math.max(1, this.host.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280));
  }

  private activateScene(sim: SceneSim): void {
    if (!this.gl) return;
    this.active = sim;
    this.nextMode = sim.mode === 'full' ? 'ink' : 'full';
    this.acc = 0;
    this.sceneMs = 0;
    this.overMs = 0;
    this.focusTimerMs = 0;
    this.recentHit = null;

    this.gl.reset();
    this.gl.setFullLight(sim.mode === 'full');
    const view = viewFor(sim);
    const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
    this.focus = pickFocus(view, sim.mode);
    this.cam = createCameraState(this.focus, this.framing, this.viewportWidth(), Math.random, mapSize);
    this.gl.setCamera(this.cam.x, this.cam.y, this.cam.zoom);
    this.gl.frame(view, 1, EMPTY_OVERLAY);

    this.callbacks?.onScene?.({ seed: sim.seed, mode: sim.mode, season: view.climate?.season ?? sim.season });
    this.phase = 'fadeIn';
    this.phaseMs = 0;
  }

  private advanceActive(dtS: number, dtMs: number): void {
    if (!this.active || !this.gl || !this.cam) return;
    const sim = this.active;
    const res = advance(this.acc, dtS, PLAY_SPEED, MAX_DT_S);
    this.acc = res.acc;

    const hitPts: FocusPoint[] = [];
    for (let i = 0; i < res.steps; i++) {
      if (sim.match.over) break;
      stepSim(sim);
      const stepView = viewFor(sim);
      for (const h of stepView.hits) {
        hitPts.push({
          x: (h.from.x + h.to.x) / 2,
          y: (h.from.y + h.to.y) / 2,
          weight: h.splash > 0 ? 2 : 1,
        });
      }
    }
    const view = viewFor(sim);
    const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
    const hitCluster = bestCluster(hitPts, SKIRMISH_DIST);
    if (hitCluster) {
      this.recentHit = { at: clampFocus(hitCluster, mapSize), leftMs: HIT_MEMORY_MS };
    } else if (this.recentHit) {
      this.recentHit.leftMs -= dtMs;
      if (this.recentHit.leftMs <= 0) this.recentHit = null;
    }

    this.focusTimerMs += dtMs;
    if (this.focusTimerMs >= FOCUS_INTERVAL_MS) {
      this.focusTimerMs = 0;
      this.focus = this.recentHit ? this.recentHit.at : pickFocus(view, sim.mode);
    }

    this.cam = stepCamera(this.cam, {
      target: this.focus,
      dt: dtS,
      framing: this.framing,
      viewportWidth: this.viewportWidth(),
      reducedMotion: this.reducedMotion(),
      mapSize,
    });
    this.gl.setCamera(this.cam.x, this.cam.y, this.cam.zoom);
    this.gl.frame(view, sim.match.over ? 1 : this.acc, EMPTY_OVERLAY);
  }

  private ensureAndWarmNext(budgetMs: number): void {
    if (!this.nextSim) {
      // Luodaan seuraava ottelu erillisellä ruudulla, jotta kartan luonti ja lämmitys eivät kasaudu.
      this.nextSim = createSceneSim(this.nextMode, false, this.nextSeason());
      return;
    }
    if (!this.nextSim.ready) {
      this.nextSim = warmScene(this.nextSim, budgetMs, false);
    }
  }

  private tick = (now: number): void => {
    this.raf = 0;
    if (!this.running || this.destroyed || this.glFailed) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const dtS = this.lastTime > 0 ? Math.min(MAX_DT_S, Math.max(0, (now - this.lastTime) / 1000)) : 0;
    const dtMs = dtS * 1000;
    this.lastTime = now;

    switch (this.phase) {
      case 'boot': {
        this.veil.style.opacity = '1';
        if (!this.active) {
          this.active = createSceneSim(this.nextMode, true, this.nextSeason());
        } else if (!this.active.ready) {
          this.active = warmScene(this.active, IDLE_WARM_BUDGET_MS, true);
        }
        if (this.active.ready && this.gl) {
          this.activateScene(this.active);
        }
        break;
      }

      case 'fadeIn': {
        this.phaseMs += dtMs;
        const opacity = 1 - smoothstep(this.phaseMs / FADE_IN_MS);
        this.veil.style.opacity = String(opacity);
        this.advanceActive(dtS, dtMs);
        if (this.phaseMs >= FADE_IN_MS) {
          this.veil.style.opacity = '0';
          this.phase = 'play';
          this.phaseMs = 0;
        }
        break;
      }

      case 'play': {
        this.veil.style.opacity = '0';
        this.sceneMs += dtMs;
        this.advanceActive(dtS, dtMs);
        if (this.active?.match.over) this.overMs += dtMs;
        this.ensureAndWarmNext(ACTIVE_WARM_BUDGET_MS);
        if (this.sceneMs >= SCENE_MS || this.overMs >= OVER_GRACE_MS) {
          this.phase = 'fadeOut';
          this.phaseMs = 0;
        }
        break;
      }

      case 'fadeOut': {
        this.phaseMs += dtMs;
        const opacity = smoothstep(this.phaseMs / FADE_OUT_MS);
        this.veil.style.opacity = String(opacity);
        this.advanceActive(dtS, dtMs);
        this.ensureAndWarmNext(ACTIVE_WARM_BUDGET_MS);
        if (this.phaseMs >= FADE_OUT_MS) {
          this.veil.style.opacity = '1';
          this.phase = 'swap';
          this.phaseMs = 0;
        }
        break;
      }

      case 'swap': {
        this.veil.style.opacity = '1';
        if (!this.nextSim) {
          this.nextSim = createSceneSim(this.nextMode, false, this.nextSeason());
        } else if (!this.nextSim.ready) {
          this.nextSim = warmScene(this.nextSim, IDLE_WARM_BUDGET_MS, false);
        }
        if (this.nextSim.ready && this.gl) {
          const ready = this.nextSim;
          this.nextSim = null;
          this.activateScene(ready);
        }
        break;
      }
    }

    this.schedule();
  };
}
