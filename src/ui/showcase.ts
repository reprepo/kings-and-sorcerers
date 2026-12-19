// Alkuvalikon elävä taustapeli: tekoälyjen välisiä otteluita satunnaisilla siemenillä
// ja pehmeästi vaihtuvilla kohtauksilla. Klassisen kartan pikaklippien lisäksi taustalla haetaan
// hetkiä, joissa armeija hyökkää vastustajan tukikohtaan, sekä Saariston maihinnousuja,
// meritaisteluja ja saarten valtauksia. Ottelut pyörivät Web Workereissa (showcase-engine.ts);
// tämä tiedosto hoitaa verhon, kameran ja piirron.
// Sivun ensimmäinen klippi on kevyt (opening), jotta se näkyy heti: lavastettu ottelu, vain sen omat kuvat ja
// yksinkertainen maan varjostin. Muu valmistellaan sen taustalla.
import type { Overlay, Renderer } from '../render/renderer';
import { MAP_SIZE, mapSizeOf, type GameView, type Vec } from '../sim/types';
import {
  clampFocus, drawLane, LANES, ShowcaseEngine, TICK_MS, ViewUnpacker,
  type EngineIn, type EngineOut, type Lane, type ShowcaseInfo, type ShowcaseMode,
} from './showcase-engine';

export { clampFocus, createSeasonBag, drawLane, findClip, LANES, pickFocus } from './showcase-engine';
export type { ClipEvent, ClipKind, Lane, ShowcaseInfo, ShowcaseMode } from './showcase-engine';

export type ShowcaseFraming = 'menu' | 'center';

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
const OPENING_FADE_MS = 350; // sivun ensimmäinen klippi tulee näkyviin nopeammin
const OVER_GRACE_MS = 2_500;
const MAX_DT_S = 0.1;

const ZOOM_MIN = 31;
const ZOOM_MAX = 37;
const ZOOM_MID = (ZOOM_MIN + ZOOM_MAX) / 2;
const ZOOM_AMP = (ZOOM_MAX - ZOOM_MIN) / 2;
const MENU_DESKTOP_WIDTH = 820;
const MENU_SHIFT_FRAC = 0.16;

// Moottorin ajo pääsäikeessä, jos Web Workeria ei saada: noin neljännes ruudun ajasta.
const INLINE_SLICE_MS = 4.5;
const INLINE_GAP_MS = 12;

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

// ---- Kamera ----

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


// ---- Moottorit ----

/** Jonot säikeille: jokainen jono saa oman säikeensä, jos ytimiä riittää. */
export function laneGroups(cores: number): Lane[][] {
  if (cores >= 4) return [['quick'], ['raid'], ['isles']];
  if (cores >= 3) return [['quick', 'raid'], ['isles']];
  return [['quick', 'raid', 'isles']];
}

/** Yhteys yhteen moottoriin: Web Worker tai pääsäikeessä pyörivä varamoottori. */
interface EngineLink {
  send(msg: EngineIn): void;
  close(): void;
  unpacker: ViewUnpacker;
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

  private phase: Phase = 'boot';
  private phaseMs = 0;
  private sceneMs = 0;
  private overMs = 0;
  private nextMode: ShowcaseMode = 'full';
  /** Sivun ensimmäinen klippi: wait = odottaa, show = ruudulla, skip = pelaaja pyysi jo seuraavaa. */
  private opening: 'off' | 'wait' | 'show' | 'skip' = 'off';

  private links: EngineLink[] = [];
  /** Käynnistää loput moottorit, kun sivun ensimmäinen klippi on näkyvissä. */
  private openLater: (() => void) | null = null;
  /** Valmiit klipit ja moottori, jossa kukin on. */
  private ready = new Map<Lane, EngineLink>();
  /** Jono, joka arvottiin mutta ei ollut valmis: se näytetään heti kun ehtii, jottei Saariston osuus jää pieneksi. */
  private owed: Lane | null = null;
  /** Klippi, jonka toistoa on pyydetty ja jonka ensimmäistä näkymää odotetaan. */
  private awaiting: { lane: Lane; link: EngineLink } | null = null;
  private playingLink: EngineLink | null = null;

  private view: GameView | null = null;
  private viewDrawn = true;
  private viewAt = 0;
  private over = false;
  private cam: CameraState | null = null;
  private focus: Vec = { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };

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
        if (this.opening === 'wait') r.prepareOpening();
        this.hurryOpening();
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

  /** opening = sivu avattiin juuri: ensimmäinen klippi on kevyt, jotta se tulee heti näkyviin. */
  start(opening = false): void {
    if (this.running || this.destroyed || this.glFailed) return;
    this.running = true;
    this.phase = 'boot';
    this.phaseMs = 0;
    this.sceneMs = 0;
    this.overMs = 0;
    this.lastTime = 0;
    this.nextMode = 'full';
    this.owed = null;
    this.awaiting = null;
    this.playingLink = null;
    this.view = null;
    this.cam = null;
    this.opening = opening ? 'wait' : 'off';
    this.openEngines();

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
    this.closeEngines();
    this.view = null;
    this.cam = null;
    this.lastTime = 0;
  }

  next(): void {
    if (!this.running || this.destroyed) return;
    if (this.opening !== 'off' && !this.successorReady()) {
      if (this.opening === 'show') this.opening = 'skip'; // vaihtuu heti, kun on mihin vaihtaa
      return;
    }
    if (this.phase === 'play') {
      this.phase = 'fadeOut';
      this.phaseMs = 0;
    } else if (this.phase === 'fadeIn') {
      const curOpacity = 1 - smoothstep(this.phaseMs / this.fadeInMs());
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

  /** Käynnistää moottorit: Web Workerit, tai jos niitä ei saada, yhden moottorin pääsäikeessä. */
  private openEngines(): void {
    this.closeEngines();
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
    try {
      if (typeof Worker === 'undefined') throw new Error('Web Worker ei ole käytettävissä');
      const groups = laneGroups(cores);
      if (this.opening === 'wait') {
        // Ensimmäinen klippi saa koneen itselleen: muut ottelut alkavat vasta, kun se on näkyvissä.
        const first = groups.find((g) => g.includes('quick'))!;
        const link = this.openWorker();
        link.send({ t: 'init', lanes: ['quick'], opening: true });
        this.openLater = () => {
          link.send({ t: 'init', lanes: first });
          for (const lanes of groups) if (lanes !== first) this.openWorker().send({ t: 'init', lanes });
        };
      } else {
        for (const lanes of groups) this.openWorker().send({ t: 'init', lanes });
      }
    } catch {
      this.fallBackInline();
    }
  }

  private openWorker(): EngineLink {
    const worker = new Worker(new URL('./showcase-worker.ts', import.meta.url), { type: 'module' });
    const link: EngineLink = {
      send: (msg) => worker.postMessage(msg),
      close: () => worker.terminate(),
      unpacker: new ViewUnpacker(),
    };
    worker.onmessage = (e: MessageEvent<EngineOut>) => this.onEngine(link, e.data);
    worker.onerror = () => {
      if (this.links.includes(link)) this.fallBackInline();
    };
    this.links.push(link);
    return link;
  }

  private startLater(): void {
    const open = this.openLater;
    this.openLater = null;
    if (!open) return;
    try {
      open();
    } catch {
      this.fallBackInline();
    }
  }

  private fallBackInline(): void {
    if (!this.running) return;
    this.closeEngines();
    let closed = false;
    const link: EngineLink = {
      send: (msg) => engine.handle(msg),
      close: () => {
        closed = true;
        engine.handle({ t: 'pause' });
      },
      unpacker: new ViewUnpacker(),
    };
    const engine = new ShowcaseEngine({
      post: (msg) => queueMicrotask(() => {
        if (!closed) this.onEngine(link, msg);
      }),
      schedule: (fn, delayMs) => {
        setTimeout(fn, Math.max(delayMs, INLINE_GAP_MS));
      },
      sliceMs: INLINE_SLICE_MS,
    });
    this.links.push(link);
    if (this.opening === 'wait') {
      link.send({ t: 'init', lanes: ['quick'], opening: true });
      this.openLater = () => link.send({ t: 'init', lanes: [...LANES] });
    } else {
      this.opening = 'off';
      link.send({ t: 'init', lanes: [...LANES] });
    }
    // Kesken jäänyt toisto alkaa alusta varamoottorissa.
    if (this.phase !== 'boot') {
      this.phase = 'swap';
      this.veil.style.opacity = '1';
    }
  }

  private closeEngines(): void {
    for (const link of this.links) link.close();
    this.links = [];
    this.openLater = null;
    this.ready.clear();
    this.awaiting = null;
    this.playingLink = null;
  }

  private onEngine(link: EngineLink, msg: EngineOut): void {
    if (!this.links.includes(link)) return;
    switch (msg.t) {
      case 'ready':
        this.ready.set(msg.lane, link);
        this.hurryOpening();
        break;
      case 'missing':
        this.ready.delete(msg.lane);
        if (this.awaiting?.lane === msg.lane) this.awaiting = null;
        break;
      case 'scene':
        if (this.awaiting?.link === link && this.awaiting.lane === msg.lane) {
          this.awaiting = null;
          this.activateScene(link, msg.info, msg.view, msg.focus);
        }
        break;
      case 'frame': {
        if (this.playingLink !== link) break;
        const view = link.unpacker.unpack(msg.view);
        if (!view) break;
        // Edellisen piirtämättömän näkymän iskut kulkevat mukana, ettei yksikään osuma jää näkymättä.
        if (this.view && !this.viewDrawn && this.view.hits.length > 0) view.hits = [...this.view.hits, ...view.hits];
        this.view = view;
        this.viewDrawn = false;
        this.viewAt = performance.now();
        this.focus = msg.focus;
        this.over = msg.over;
        break;
      }
    }
  }

  private onVisibility = (): void => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
      this.lastTime = 0;
      for (const link of this.links) link.send({ t: 'pause' });
    } else if (this.running && !this.destroyed && !this.glFailed) {
      this.lastTime = 0;
      for (const link of this.links) link.send({ t: 'resume' });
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

  private fadeInMs(): number { return this.opening === 'off' ? FADE_IN_MS : OPENING_FADE_MS; }

  /** Voiko sivun ensimmäisestä klipistä siirtyä eteenpäin ilman tyhjää taustaa: seuraava klippi, kaikki kuvat ja maan varjostin ovat valmiina. */
  private successorReady(): boolean {
    return this.ready.size > 0 && !!this.gl?.complete;
  }

  /** Sivun ensimmäinen klippi pyydetään heti eikä vasta ruudunpäivityksessä, joka on sivun avautuessa jopa sekunnin myöhässä. */
  private hurryOpening(): void {
    if (this.running && this.opening === 'wait' && !document.hidden) this.requestNext();
  }

  /** Pyytää seuraavan valmiin klipin: velkaa oleva jono ensin, muuten arvottu. Jos arvottu ei ole valmis, se jää velaksi. */
  private requestNext(): void {
    if (this.awaiting || !this.gl || this.ready.size === 0) return;
    const ready = LANES.filter((l) => this.ready.has(l));
    let lane: Lane;
    if (this.owed && ready.includes(this.owed)) {
      lane = this.owed;
      this.owed = null;
    } else {
      const want = drawLane(Math.random());
      if (ready.includes(want)) {
        lane = want;
      } else {
        this.owed ??= want;
        lane = ready.includes('quick') ? 'quick' : ready[0]!;
      }
    }
    const link = this.ready.get(lane)!;
    this.ready.delete(lane);
    this.awaiting = { lane, link };
    link.send({ t: 'play', lane, mode: this.nextMode });
  }

  private activateScene(link: EngineLink, info: ShowcaseInfo, packed: Parameters<ViewUnpacker['unpack']>[0], focus: Vec): void {
    const view = link.unpacker.unpack(packed);
    if (!this.gl || !view) return;
    this.playingLink = link;
    this.view = view;
    this.viewDrawn = true;
    this.viewAt = performance.now();
    this.over = false;
    this.focus = focus;
    this.nextMode = info.mode === 'full' ? 'ink' : 'full';
    this.sceneMs = 0;
    this.overMs = 0;

    this.gl.reset();
    this.gl.setFullLight(info.mode === 'full');
    if (this.opening === 'wait') this.gl.setOpening();
    const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
    this.cam = createCameraState(focus, this.framing, this.viewportWidth(), Math.random, mapSize);
    this.gl.setCamera(this.cam.x, this.cam.y, this.cam.zoom);
    this.gl.frame(view, 1, EMPTY_OVERLAY);

    this.callbacks?.onScene?.(info);
    this.phase = 'fadeIn';
    this.phaseMs = 0;
    this.opening = this.opening === 'wait' ? 'show' : 'off';
  }

  /** Piirtää moottorin uusimman näkymän ja liu'uttaa yksiköt edellisestä askeleesta tähän. */
  private drawActive(dtS: number): void {
    if (!this.view || !this.gl || !this.cam) return;
    const view = this.view;
    const mapSize = view.mapSize ?? (mapSizeOf(view.chart.terrain) || MAP_SIZE);
    this.cam = stepCamera(this.cam, {
      target: this.focus,
      dt: dtS,
      framing: this.framing,
      viewportWidth: this.viewportWidth(),
      reducedMotion: this.reducedMotion(),
      mapSize,
    });
    const alpha = this.over ? 1 : Math.min(1, (performance.now() - this.viewAt) / TICK_MS);
    this.gl.setCamera(this.cam.x, this.cam.y, this.cam.zoom);
    this.gl.frame(view, alpha, EMPTY_OVERLAY);
    this.viewDrawn = true;
  }

  private tick = (now: number): void => {
    this.raf = 0;
    if (!this.running || this.destroyed || this.glFailed) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const dtS = this.lastTime > 0 ? Math.min(MAX_DT_S, Math.max(0, (now - this.lastTime) / 1000)) : 0;
    const dtMs = dtS * 1000;
    this.lastTime = now;

    switch (this.phase) {
      case 'boot':
      case 'swap':
        this.veil.style.opacity = '1';
        this.requestNext();
        break;

      case 'fadeIn': {
        this.phaseMs += dtMs;
        const opacity = 1 - smoothstep(this.phaseMs / this.fadeInMs());
        this.veil.style.opacity = String(opacity);
        this.drawActive(dtS);
        if (this.phaseMs >= this.fadeInMs()) {
          this.veil.style.opacity = '0';
          this.phase = 'play';
          this.phaseMs = 0;
          this.startLater();
        }
        break;
      }

      case 'play': {
        this.veil.style.opacity = '0';
        this.sceneMs += dtMs;
        this.drawActive(dtS);
        if (this.over) this.overMs += dtMs;
        // Sivun ensimmäinen klippi jatkuu, kunnes seuraava on valmis.
        const done = this.opening === 'skip' || this.sceneMs >= SCENE_MS || this.overMs >= OVER_GRACE_MS;
        if (done && (this.opening === 'off' || this.successorReady())) {
          this.phase = 'fadeOut';
          this.phaseMs = 0;
        }
        break;
      }

      case 'fadeOut': {
        this.phaseMs += dtMs;
        const opacity = smoothstep(this.phaseMs / FADE_OUT_MS);
        this.veil.style.opacity = String(opacity);
        this.drawActive(dtS);
        if (this.phaseMs >= FADE_OUT_MS) {
          this.veil.style.opacity = '1';
          this.playingLink?.send({ t: 'stop' });
          this.playingLink = null;
          this.phase = 'swap';
          this.phaseMs = 0;
        }
        break;
      }
    }

    this.schedule();
  };
}
