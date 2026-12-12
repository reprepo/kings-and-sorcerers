// Pelin piirto. Piirtää vain sen, mitä GameView kertoo: musteisen kartan, elävän alueen ja yksiköt.
import { Container, WebGLRenderer } from 'pixi.js';
import { MAP_SIZE, type GameView, type RevealView, type Vec } from '../sim/types';
import { loadArt, type Art } from './art';
import { FeatureLayer } from './features';
import { Ground, InkProgress, MARGIN, TerrainField, U } from './ground';
import { LightField } from './light';
import { OrderLayer } from './orders';
import { UnitLayer } from './units';

export interface Overlay {
  selected: ReadonlySet<number>;                 // omien yksiköiden id:t
  dragBox: { x0: number; y0: number; x1: number; y1: number } | null; // ruudun pikseleinä
  draftPoints: Vec[];                            // kerättävät reittipisteet ruutuina
  hover: Vec | null;                             // hiiren kohta ruutuina
  aim: null | 'move' | 'attack' | 'fight';       // tähdättävä käsky
  preview: { path: Vec[]; kind: 'move' | 'attack' | 'fight' } | null; // reitti, joka syntyisi klikkauksesta
  flashes: { at: Vec; tone: 'move' | 'attack' | 'fight'; born: number }[]; // born = performance.now()
}

const MAX_ZOOM = 60;      // pikseleitä ruutua kohti
const START_ZOOM = 32;
const SLACK = 200;        // pikseleitä, jotka kartan reunan yli voi siirtyä, jotta paneelit eivät peitä kulmia

export class Renderer {
  private stage = new Container();
  private world = new Container();
  private ink = new TerrainField();
  private liveField = new TerrainField();
  private progress = new InkProgress();
  private light = new LightField();
  private ground: Ground;
  private inkFeatures: FeatureLayer;
  private liveFeatures: FeatureLayer;
  private units: UnitLayer;
  private orders: OrderLayer;
  private cam = { x: MAP_SIZE / 2, y: MAP_SIZE / 2, zoom: START_ZOOM };
  private size = { w: 1, h: 1, dpr: 1 };
  private placed = false;        // onko kamera asetettu tälle ottelulle
  private chartVersion = -1;
  private liveVersion = -1;
  private revealView: RevealView | null = null;
  private revealDirty = false;
  private watcher: ResizeObserver;

  static async create(host: HTMLElement): Promise<Renderer> {
    const gl = new WebGLRenderer();
    await gl.init({
      width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight),
      resolution: window.devicePixelRatio || 1, autoDensity: true, antialias: true, backgroundColor: 0x1d140d,
    });
    return new Renderer(host, gl, await loadArt());
  }

  private constructor(private host: HTMLElement, private gl: WebGLRenderer, private art: Art) {
    const canvas = gl.canvas;
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none'; // hiiri kuuluu käyttöliittymälle
    host.prepend(canvas);
    this.ground = new Ground(art, this.ink, this.liveField, this.progress, this.light);
    this.inkFeatures = new FeatureLayer(art, 'ink');
    this.liveFeatures = new FeatureLayer(art, 'colour');
    this.units = new UnitLayer(art);
    this.orders = new OrderLayer(art);
    this.world.addChild(
      this.ground.mesh, this.inkFeatures.view, this.liveFeatures.view,
      this.units.marks, this.orders.below, this.units.ghosts, this.units.live, this.units.effects, this.orders.above,
    );
    this.stage.addChild(this.world, this.orders.screen);
    this.stage.eventMode = 'none';
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), dpr = window.devicePixelRatio || 1;
    if (w === this.size.w && h === this.size.h && dpr === this.size.dpr) return;
    this.size = { w, h, dpr };
    this.gl.resize(w, h, dpr);
    this.clamp();
  }

  // ---- Kamera ----

  private minZoom(): number {
    return Math.min(MAX_ZOOM, Math.min(this.size.w, this.size.h) / (MAP_SIZE + 2 * MARGIN));
  }

  private clamp(): void {
    const c = this.cam;
    c.zoom = Math.max(this.minZoom(), Math.min(MAX_ZOOM, c.zoom));
    // Koko kartan näkymässä kartta pysyy keskellä, lähempänä reunan yli pääsee hieman.
    const slack = (SLACK / c.zoom) * Math.min(1, c.zoom / this.minZoom() - 1);
    const axis = (v: number, px: number): number => {
      const half = px / 2 / c.zoom, lo = half - MARGIN - slack, hi = MAP_SIZE + MARGIN - half + slack;
      return lo > hi ? MAP_SIZE / 2 : Math.max(lo, Math.min(hi, v));
    };
    c.x = axis(c.x, this.size.w); c.y = axis(c.y, this.size.h);
  }

  screenToTile(sx: number, sy: number): Vec {
    const c = this.cam;
    return { x: c.x + (sx - this.size.w / 2) / c.zoom, y: c.y + (sy - this.size.h / 2) / c.zoom };
  }
  tileToScreen(p: Vec): Vec {
    const c = this.cam;
    return { x: this.size.w / 2 + (p.x - c.x) * c.zoom, y: this.size.h / 2 + (p.y - c.y) * c.zoom };
  }
  /** Siirtää kameraa: positiivinen dx näyttää lisää oikealta. */
  panBy(dxPx: number, dyPx: number): void {
    this.cam.x += dxPx / this.cam.zoom; this.cam.y += dyPx / this.cam.zoom;
    this.placed = true;
    this.clamp();
  }
  /** Lähentää niin, että kohdistimen alla oleva kohta pysyy paikallaan. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.screenToTile(sx, sy);
    this.cam.zoom = Math.max(this.minZoom(), Math.min(MAX_ZOOM, this.cam.zoom * factor));
    const after = this.screenToTile(sx, sy);
    this.cam.x += before.x - after.x; this.cam.y += before.y - after.y;
    this.placed = true;
    this.clamp();
  }
  centerOn(p: Vec): void {
    this.cam.x = p.x; this.cam.y = p.y;
    this.placed = true;
    this.clamp();
  }

  // ---- Piirto ----

  /** Uusi ottelu: unohdetaan kaikki edellisestä. */
  reset(): void {
    this.ink.reset(); this.liveField.reset(); this.progress.reset(); this.light.clear();
    this.inkFeatures.reset(); this.liveFeatures.reset(); this.units.reset(); this.orders.reset();
    this.chartVersion = this.liveVersion = -1;
    this.revealView = null; this.revealDirty = false; this.placed = false;
    this.cam.zoom = START_ZOOM;
    this.clamp();
  }

  /** Ottelun jälkeen koko totuus väreissä. null palauttaa pelaajan näkymän. */
  showReveal(reveal: RevealView | null): void {
    if (reveal === this.revealView) return;
    this.revealView = reveal;
    this.revealDirty = true;
    this.units.reset();
  }

  frame(view: GameView, alpha: number, overlay: Overlay): void {
    const now = performance.now(), a = Math.max(0, Math.min(1, alpha)), truth = this.revealView;
    if ((window.devicePixelRatio || 1) !== this.size.dpr) this.resize();
    if (!this.placed) this.centerOn(view.base);

    if (view.chartVersion !== this.chartVersion) {
      this.chartVersion = view.chartVersion;
      const changed = this.ink.update(view.chart.terrain);
      if (changed.length) {
        this.progress.start(changed, now, view.base.x, view.base.y);
        this.inkFeatures.update(this.ink.tiles, changed, view.base);
      }
    }
    if (view.liveTerrainVersion !== this.liveVersion || this.revealDirty) {
      this.liveVersion = view.liveTerrainVersion;
      this.revealDirty = false;
      this.liveFeatures.update(this.liveField.tiles, this.liveField.update(truth ? truth.terrain : view.liveTerrain), view.base);
    }
    const inkMoved = this.progress.frame(now).length > 0;
    const lightMoved = this.light.update(view.lights, a, !!truth);
    this.inkFeatures.frame(this.light, lightMoved, this.progress.v, inkMoved);
    this.liveFeatures.frame(this.light, lightMoved, null, false);

    const zoom = this.cam.zoom;
    if (truth) this.units.reveal(truth.units, zoom, now);
    else this.units.frame(view, a, overlay.selected, this.light, zoom, now);
    this.orders.frame(view, a, overlay, zoom, now, !!truth);
    this.orders.reveal(truth, view, zoom, now);

    this.world.scale.set(zoom / U);
    this.world.position.set(this.size.w / 2 - this.cam.x * zoom, this.size.h / 2 - this.cam.y * zoom);
    this.ground.frame(zoom * this.size.dpr, now / 1000);
    this.gl.render(this.stage);
  }

  destroy(): void {
    this.watcher.disconnect();
    this.gl.canvas.remove();
    this.units.reset();
    this.inkFeatures.destroy(); this.liveFeatures.destroy(); this.ground.destroy();
    this.stage.destroy({ children: true });
    this.ink.destroy(); this.liveField.destroy(); this.progress.destroy(); this.light.destroy();
    this.gl.destroy();
    this.art.destroy();
  }
}
