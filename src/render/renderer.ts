// Pelin piirto. Piirtää vain sen, mitä GameView kertoo: musteisen kartan, elävän alueen ja yksiköt.
import 'pixi.js/browser'; // suoraan mukaan: muuten PixiJS hakisi nämä verkosta vasta ennen ensimmäistä ruutua
import { Container, WebGLRenderer } from 'pixi.js';
import type { CameraView } from '../audio/spatial';
import { BUILDINGS } from '../sim/data';
import { MAP_SIZE, mapSizeOf, T, TPS, type BuildingKind, type Chart, type Faction, type GameView, type PlaceResult, type QueueStep, type RevealView, type UnitKind, type Vec } from '../sim/types';
import { loadArt, type Art } from './atlas';
import { BuildingLayer } from './buildings';
import { wetTiles } from './dock';
import { ClimateLayer, nightTint } from './climate';
import { FeatureLayer } from './features';
import { Ground, groundProgram, InkProgress, MARGIN, TerrainField, U, type TorchSource } from './ground';
import { LetterLayer, type LetterSketch } from './letter';
import { LightField, type Area } from './light';
import { lieBounds } from './lie-places';
import { MineLayer } from './mines';
import { CorpseLayer } from './corpses';
import { OrderLayer, type SpellAim } from './orders';
import { SketchLayer, type SketchHover } from './sketch';
import { TrailLayer } from './trails';
import { LetterDrops } from './letter-drops';
import { bodyHeight, bodyReach, UnitLayer } from './units';
import { WeatherLayer } from './weather';
import { warmProgram, type WarmProgram } from './warm-program';

export type { LetterSketch, SketchHover, SpellAim };

export interface AreaDragOverlay {
  action: 'repair' | 'assist' | 'gatherWood' | 'gatherGold' | 'attack' | 'fight';
  center: Vec;
  radius: number;
  cursor: Vec;
  highlights: { at: Vec; r: number }[];
}

export interface Overlay {
  selected: ReadonlySet<number>;                 // omien yksiköiden id:t
  dragBox: { x0: number; y0: number; x1: number; y1: number } | null; // ruudun pikseleinä
  queued: { at: Vec; kind: QueueStep['kind']; fight?: boolean; ground?: boolean; areaRadius?: number; resource?: 'gold' | 'wood' }[]; // Shift pohjassa kerätyt vaiheet, joita ei ole vielä lähetetty
  hover: Vec | null;                             // hiiren kohta ruutuina
  aim: null | 'move' | 'attack' | 'fight' | 'patrol'; // tähdättävä käsky
  aimSplash?: number;                            // räjähdyssäde ruutuina, kun tähdätään katapultilla maahan
  raze?: { at: Vec; r: number } | null;          // oma tai liittolaisen kohde hiiren alla, kun tähdätään hyökkäystä
  areaAim?: AreaDragOverlay['action'] | null;    // aluetila päällä ennen hiirivetoa
  areaDrag?: AreaDragOverlay | null;             // BAR-tyylisen ympyräalueen veto käynnissä
  /** Reitti, joka syntyisi klikkauksesta. parts = sama reitti osina, kun osa siitä kuljetaan lautalla (sea). */
  preview: { path: Vec[]; kind: 'move' | 'attack' | 'fight'; parts?: { path: Vec[]; sea: boolean }[] } | null;
  formation?: { kind: 'move' | 'attack' | 'fight'; curve: Vec[]; slots: Vec[] } | null; // vedetyn muodostelman viiva ja yksikköpaikat
  /** Annetut ja jonoon kerätyt linjakäskyt. goal = linjan pysähdys reitillä, faint = valitsemattomien käsky matkalla. */
  lines?: readonly { kind: 'move' | 'attack' | 'fight'; curve: readonly Vec[]; slots: readonly Vec[]; goal: Vec; faint: boolean }[];
  flashes: { at: Vec; tone: 'move' | 'attack' | 'fight' | 'patrol' | 'gather' | 'build' | 'cast' | 'follow'; born: number }[]; // born = performance.now()
  selectedBuildings: readonly number[];          // omien valittujen rakennusten id:t, ensimmäisenä valittu ensin
  selectedMine?: number | null;                  // valitun kultakaivoksen id (vasemman yläruudun indeksi)
  /** Sijoitettava rakennus, at = vasen yläruutu. Vedolla monta kohtaa järjestyksessä, muuten yksi. */
  placing: { kind: BuildingKind; tiles: { at: Vec; result: PlaceResult; affordable?: boolean }[] } | null;
  /** Miinarivin esikatselu: ok = miina tulee tähän, paid = kulta riittää siihen nyt. */
  mines?: { at: Vec; ok: boolean; paid: boolean }[] | null;
  /** Jonossa olevat, vielä aloittamattomat rakennukset (haamukuvat kartalla). */
  queuedBuilds?: { kind: BuildingKind; x: number; y: number; affordable: boolean }[];
  /** Sijoitettavan tornin näkö- ja ampumakehä. Puuttuva = näytetään, false = piilossa. */
  lightPreview?: boolean;
  /** Tutoriaalin lavavalo: valaisee kohdealueen ja himmentää muun näkymän. */
  spotlight?: { at: Vec; radius: number; intensity: number } | null;
}

const MAX_ZOOM = 60;      // pikseleitä ruutua kohti
const START_ZOOM = 32;
const WINTER_NOTICE = 30 * TPS; // askelia ennen talvea, jolloin rakennusten lumisia kuvia aletaan tehdä
const AREA_MARGIN = 8;    // ruutuja näkymän ympärillä: suurinkin kuva ulottuu korkeintaan näin kauas paikastaan
const LIE_ZOOM = 30;      // näin läheltä yksittäinen väärennös korkeintaan näytetään
const SLACK = 320;        // pikseleitä, jotka kartan reunan yli voi siirtyä, jotta paneelit ja leveä tutoriaalikortti eivät peitä kulmia

/** Kuinka monta pikseliä paneelit peittävät näkymän reunoista. */
export interface Cover { left: number; top: number; right: number; bottom: number }
const NO_COVER: Cover = { left: 0, top: 0, right: 0, bottom: 0 };

export class Renderer {
  private stage = new Container();
  private world = new Container();
  private normal = new Container();  // pelaajan oma näkymä, piilossa muokkaustilassa
  private sketch: SketchLayer;
  private letter: LetterLayer;
  private ink = new TerrainField();
  private liveField = new TerrainField();
  private progress = new InkProgress();
  private light = new LightField();
  private ground: Ground;
  private inkFeatures: FeatureLayer;
  private liveFeatures: FeatureLayer;
  private units: UnitLayer;
  private buildings: BuildingLayer;
  private trails: TrailLayer;
  private climate: ClimateLayer;
  private mines: MineLayer;
  private corpses: CorpseLayer;
  private weather: WeatherLayer;
  private orders: OrderLayer;
  private mapSize = MAP_SIZE;
  private sea = false;           // Saaristo (view.mapKind)
  private cam = { x: MAP_SIZE / 2, y: MAP_SIZE / 2, zoom: START_ZOOM };
  private size = { w: 1, h: 1, dpr: 1 };
  private placed = false;        // onko kamera asetettu tälle ottelulle
  private chartVersion = -1;
  private liveVersion = -1;
  private season = '';
  private chartWait = 0;                // ruutuja, jotka kartan päivitys vielä odottaa
  private spectateKey = '';
  private emptyMineKey = '';
  private wetKey = '';           // veteen ulottuvien telakoiden vesiruudut viimeksi
  private inkRaw: Uint8Array | null = null;  // kartta sellaisenaan (ink.tiles on telakoiden alta vettä)
  private liveRaw: Uint8Array | null = null; // valossa näkyvä maasto sellaisenaan
  private revealView: RevealView | null = null;
  private cover: Cover = NO_COVER; // lopun kortin, yläpalkin ja lokin peittämät reunat
  private revealDirty = false;
  private fullLight = false;
  private watcher: ResizeObserver;
  private warm: WarmProgram | null = null;
  private drops: LetterDrops;
  private warmSimple: WarmProgram | null = null;

  static async create(host: HTMLElement): Promise<Renderer> {
    const gl = new WebGLRenderer();
    await gl.init({
      width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight),
      resolution: window.devicePixelRatio || 1, autoDensity: true, antialias: true, backgroundColor: 0x1d140d, skipExtensionImports: true,
    });
    return new Renderer(host, gl, await loadArt());
  }

  private constructor(private host: HTMLElement, private gl: WebGLRenderer, private art: Art) {
    const canvas = gl.canvas;
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none'; // hiiri kuuluu käyttöliittymälle
    host.prepend(canvas);
    this.sketch = new SketchLayer(art);
    this.letter = new LetterLayer(art);
    this.ground = new Ground(art, this.ink, this.liveField, this.progress, this.light, this.sketch);
    this.inkFeatures = new FeatureLayer(art, 'ink');
    this.liveFeatures = new FeatureLayer(art, 'colour');
    this.units = new UnitLayer(art);
    this.buildings = new BuildingLayer(art, this.units.live);
    this.buildings.known = this.known;
    this.units.onBuildingHit = (at, when, strict) => this.buildings.hit(at, when, strict);
    this.units.onTreeHit = (at, radius, when) => this.liveFeatures.shakeTrees(at, radius, when);
    this.units.towerTop = (from, to) => this.buildings.towerTop(from, to);
    this.trails = new TrailLayer(art);
    this.units.onBridge = this.trails.onBridge = this.onBridge;
    this.climate = new ClimateLayer(art);
    this.corpses = new CorpseLayer(art);
    this.drops = new LetterDrops(art);
    this.mines = new MineLayer(art, this.units.live);
    this.weather = new WeatherLayer(art);
    this.orders = new OrderLayer(art);
    this.normal.addChild(
      this.trails.view, this.units.below, // maan alla: puut ja vuoret peittävät
      this.inkFeatures.view, this.liveFeatures.view,
      this.trails.bridge, this.weather.under, this.climate.under, this.corpses.view, this.units.effects.under, this.mines.view, this.buildings.chart, this.units.marks, this.orders.below, this.drops.view, this.units.ghosts,
      this.units.live, this.units.status, this.units.air, this.units.effects.over, this.weather.over, this.climate.over, this.buildings.plan, this.orders.above,
    );
    this.world.addChild(this.ground.mesh, this.normal, this.sketch.view, this.letter.view);
    this.stage.addChild(this.world, this.climate.screen, this.orders.screen);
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

  private resizeMap(n: number): void {
    if (n === this.mapSize) return;
    this.normal.removeChild(this.inkFeatures.view, this.liveFeatures.view);
    this.world.removeChild(this.ground.mesh, this.sketch.view);
    this.inkFeatures.destroy();
    this.liveFeatures.destroy();
    // Maan varjostin ensin: se sitoo myös luonnoskerroksen tekstuurit, eikä sidottua tekstuuria saa tuhota (PixiJS varoittaa).
    this.ground.destroy();
    this.sketch.destroy();
    this.ink.destroy();
    this.liveField.destroy();
    this.progress.destroy();
    this.light.destroy();

    this.mapSize = n;
    this.ink = new TerrainField(n);
    this.liveField = new TerrainField(n);
    this.progress = new InkProgress(n);
    this.light = new LightField(n);
    this.sketch = new SketchLayer(this.art, n);
    this.ground = new Ground(this.art, this.ink, this.liveField, this.progress, this.light, this.sketch, n);
    this.inkFeatures = new FeatureLayer(this.art, 'ink', n);
    this.liveFeatures = new FeatureLayer(this.art, 'colour', n);
    const above = this.normal.getChildIndex(this.units.below) + 1;
    this.normal.addChildAt(this.inkFeatures.view, above);
    this.normal.addChildAt(this.liveFeatures.view, above + 1);
    this.world.addChildAt(this.ground.mesh, 0);
    this.world.addChildAt(this.sketch.view, 2);

    if (this.sea) { this.sea = false; this.setSea(true); }
    this.buildings.mapSize = n;
    this.orders.setMapSize(n);
    this.chartVersion = this.liveVersion = -1;
    this.spectateKey = '';
    this.emptyMineKey = '';
    this.revealDirty = !!this.revealView;
    this.units.reset(); this.buildings.reset(); this.trails.reset(); this.corpses.reset(); this.climate.reset(); this.weather.reset(); this.orders.reset(); this.mines.reset();
    this.clamp();
  }

  // ---- Kamera ----

  private minZoom(): number {
    const { left, top, right, bottom } = this.cover, n = this.mapSize + 2 * MARGIN;
    // Lopun koko kartta mahtuu paneelien väliin. Ilman niitä riittää, että kartta mahtuu ikkunaan.
    return Math.min(MAX_ZOOM, Math.max(1, Math.min(this.size.w - left - right, this.size.h - top - bottom)) / n);
  }

  /** Alue, jolle valot sekä puut ja vuoret lasketaan: näkymä ja sen ympäriltä sen verran, ettei kameran liike uusi sitä joka kuvassa. */
  private area: Area = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private watchArea(): void {
    const c = this.cam, n = this.mapSize, hw = this.size.w / 2 / c.zoom, hh = this.size.h / 2 / c.zoom, a = this.area;
    const grown = (m: number): Area => ({ x0: Math.max(0, c.x - hw - m), y0: Math.max(0, c.y - hh - m), x1: Math.min(n, c.x + hw + m), y1: Math.min(n, c.y + hh + m) });
    const need = grown(AREA_MARGIN), max = grown(AREA_MARGIN * 3);
    if (need.x0 >= a.x0 && need.y0 >= a.y0 && need.x1 <= a.x1 && need.y1 <= a.y1 && a.x0 >= max.x0 && a.y0 >= max.y0 && a.x1 <= max.x1 && a.y1 <= max.y1) return;
    this.area = grown(AREA_MARGIN * 1.75);
  }

  private clamp(): void {
    const c = this.cam;
    c.zoom = Math.max(this.minZoom(), Math.min(MAX_ZOOM, c.zoom));
    // Koko kartan näkymässä kartta pysyy keskellä, lähempänä reunan yli pääsee hieman.
    const slack = (SLACK / c.zoom) * Math.min(1, c.zoom / this.minZoom() - 1);
    const axis = (v: number, px: number, before = 0, after = 0): number => { // before ja after = reunoista peitetyt pikselit
      const half = px / 2 / c.zoom, lo = half - MARGIN - slack - before / c.zoom, hi = this.mapSize + MARGIN - half + slack + after / c.zoom;
      return lo > hi ? this.mapSize / 2 - (before - after) / 2 / c.zoom : Math.max(lo, Math.min(hi, v));
    };
    c.x = axis(c.x, this.size.w, this.cover.left, this.cover.right); c.y = axis(c.y, this.size.h, this.cover.top, this.cover.bottom);
  }

  screenToTile(sx: number, sy: number): Vec {
    const c = this.cam;
    return { x: c.x + (sx - this.size.w / 2) / c.zoom, y: c.y + (sy - this.size.h / 2) / c.zoom };
  }
  tileToScreen(p: Vec): Vec {
    const c = this.cam;
    return { x: this.size.w / 2 + (p.x - c.x) * c.zoom, y: this.size.h / 2 + (p.y - c.y) * c.zoom };
  }
  /** Montako pikseliä yksikön kuvan keskikohta on sen paikan yläpuolella. Lentävä vaunu on selvästi korkeammalla. */
  bodyOffset(kind: UnitKind, faction: Faction, low = false): number { return bodyHeight(kind, faction, low) * this.unitZoom; }
  /** Montako pikseliä osuma-alue jatkuu ylös ja alas, jotta myös jätin jalat ja vaunun pallo kelpaavat. */
  bodyReach(kind: UnitKind, faction: Faction): number { return bodyReach(kind, faction) * this.unitZoom; }
  private get unitZoom(): number { return Math.max(this.cam.zoom, 25 / 1.7); }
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
  /** at = näytön kohta (pikseleinä), johon paikka tulee. Puuttuu = näytön keskelle. */
  centerOn(p: Vec, at: Vec | null = null): void {
    const { x, y } = this.offset(at);
    this.cam.x = p.x + x; this.cam.y = p.y + y;
    this.placed = true;
    this.clamp();
  }
  /** Montako ruutua kameran keskikohta on näytön kohdasta at. */
  offset(at: Vec | null): Vec {
    return at ? { x: (this.size.w / 2 - at.x) / this.cam.zoom, y: (this.size.h / 2 - at.y) / this.cam.zoom } : { x: 0, y: 0 };
  }
  /** Asettaa kameran paikan ja lähennyksen suoraan (esim. alkuvalikon taustapeli). */
  setCamera(x: number, y: number, zoom: number): void {
    this.cam.x = x; this.cam.y = y; this.cam.zoom = zoom;
    this.placed = true;
    this.clamp();
  }
  /** Valaisee koko kartan elävin värein elävän piirron päälle (esim. alkuvalikon taustapeli). */
  setFullLight(on: boolean): void { this.fullLight = on; }
  /** Kameran nykyinen keskipiste ja näkyvä alue kartan ruutuina (esim. karttaäänille). */
  camera(): CameraView {
    return {
      x: this.cam.x,
      y: this.cam.y,
      halfW: this.size.w / 2 / this.cam.zoom,
      halfH: this.size.h / 2 / this.cam.zoom,
      zoom: this.cam.zoom,
    };
  }

  // ---- Piirto ----

  /** Uusi ottelu: unohdetaan kaikki edellisestä. mapSize = uuden ottelun kartan koko, jotta kameran voi heti asettaa sen mukaan. */
  reset(mapSize?: number): void {
    this.art.settle();
    this.ground.setSimple(false);
    this.ink.reset(); this.liveField.reset(); this.progress.reset(); this.light.clear(); this.ground.resetClimate();
    this.inkFeatures.reset(); this.liveFeatures.reset(); this.units.reset(); this.buildings.reset(); this.trails.reset(); this.corpses.reset(); this.climate.reset(); this.weather.reset(); this.orders.reset(); this.mines.reset();
    this.units.live.tint = this.units.below.tint = this.units.status.tint = this.units.air.tint = this.liveFeatures.view.tint = this.climate.under.tint = 0xffffff;
    this.chartVersion = this.liveVersion = -1;
    this.spectateKey = '';
    this.emptyMineKey = '';
    this.revealView = null; this.revealDirty = false; this.cover = NO_COVER; this.fullLight = false; this.placed = false;
    this.sketch.show(null, null); this.letter.show(null);
    this.cam.zoom = START_ZOOM;
    if (mapSize) this.resizeMap(mapSize); // muuten kamera rajattaisiin edellisen kartan (esim. valikon taustapelin) reunoihin
    this.clamp();
  }

  /** Ottelun jälkeen koko totuus väreissä. null palauttaa pelaajan näkymän. */
  showReveal(reveal: RevealView | null): void {
    if (reveal === this.revealView) return;
    this.revealView = reveal;
    this.revealDirty = true;
    this.units.reset(); this.buildings.reset(); this.mines.reset();
  }

  /** Näyttää lopun kartalla vain yhden väärennöksen läheltä. null = kaikki väärennökset ja koko kartta.
   *  Kumpikin mahtuu alueelle, jota paneelit eivät peitä. */
  showLie(i: number | null, cover: Cover): void {
    this.cover = cover;
    this.orders.lies.pick(i);
    const lie = i === null ? undefined : this.revealView?.fakes?.[i], b = lie && lieBounds(lie, this.mapSize);
    if (!b) { this.setCamera(this.mapSize / 2, this.mapSize / 2, 0); return; }
    const w = this.size.w - cover.left - cover.right, h = this.size.h - cover.top - cover.bottom, room = 0.72; // reunoille jää tilaa kehälle ja leimalle
    this.cam.zoom = Math.max(this.minZoom(), Math.min(LIE_ZOOM, (w * room) / (b.x1 - b.x0), (h * room) / (b.y1 - b.y0)));
    this.centerOn({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, { x: cover.left + w / 2, y: cover.top + h / 2 });
  }

  // ---- Väärentäminen ja loitsut ---- Jokainen tila pysyy, kunnes se annetaan uudelleen tai suljetaan arvolla null.

  /** Muokkaustila: näyttää oman näkymän sijaan vain tämän piirroksen. Saa kutsua joka kuvassa tai napsautuksella, myös
   *  samalla muutetulla Chartilla: vain muuttunut piirretään. hover = esikatselu siitä, mitä napsautus lisäisi tai maalaisi.
   *  limit = oppilaan kaappauspaikka: sen ympärille piirretään muokattavan alueen raja. */
  showSketch(chart: Chart | null, hover: SketchHover | null = null, limit?: Vec): void {
    if (!chart && this.sketch.open) this.liveVersion = -1; // piilossa kaadetut puut eivät kaadu uudelleen
    this.sketch.show(chart, hover, limit);
  }
  /** Lähetin käsky isona nuolena. Kahva piirtyy kohtaan to, dragging = pelaaja vetää sitä. stop näyttää pysäytysmerkin. */
  showLetter(letter: LetterSketch | null): void { this.letter.show(letter); }
  /** Loitsun tähtäys: kantama loitsijan ympärillä ja osoitettu kohde. ok = kohde kelpaa (saa olla kantaman ulkopuolella). */
  aimSpell(opts: SpellAim | null): void { this.orders.spell = opts; }

  frame(view: GameView, alpha: number, overlay: Overlay): void {
    const now = performance.now(), a = Math.max(0, Math.min(1, alpha)), truth = this.revealView;
    if ((window.devicePixelRatio || 1) !== this.size.dpr) this.resize();
    this.resizeMap(view.mapSize ?? (view.liveTerrain.length >= 4 ? mapSizeOf(view.liveTerrain) : MAP_SIZE));
    this.setSea(view.mapKind === 'archipelago');
    if (!this.placed) this.centerOn(view.base);
    const zoom = this.cam.zoom, { x: cx, y: cy } = this.cam, hw = this.size.w / 2 / zoom + 3, hh = this.size.h / 2 / zoom;
    // Korkeat kuvat ulottuvat ylös paikastaan, joten alareunassa on enemmän varaa.
    const inView = (x: number, y: number): boolean => x > cx - hw && x < cx + hw && y > cy - hh - 3 && y < cy + hh + 6;
    const sketch = this.sketch.open && !truth;
    this.normal.visible = this.orders.screen.visible = !sketch;
    this.sketch.view.visible = sketch;
    if (sketch) this.sketch.frame(view.tick, view.faction, zoom, now, inView);
    else { this.watchArea(); this.play(view, a, overlay, truth, now, zoom, inView); }
    this.letter.frame(zoom, now, a);

    this.world.scale.set(zoom / U);
    this.world.position.set(this.size.w / 2 - this.cam.x * zoom, this.size.h / 2 - this.cam.y * zoom);
    const whirlpools = (truth ? truth.whirlpools : view.whirlpools) ?? [];
    this.ground.frame(zoom * this.size.dpr, now / 1000, sketch, this.size.w * this.size.dpr, this.size.h * this.size.dpr, whirlpools, view.climate);
    this.climate.frameScreen(view.climate, sketch, this.size.w, this.size.h, now);
    const tint = sketch ? 0xffffff : nightTint(view.climate?.nightFactor ?? 0);
    this.units.live.tint = this.units.below.tint = this.units.status.tint = this.units.air.tint = this.liveFeatures.view.tint = this.climate.under.tint = this.corpses.view.tint = tint;
    // Yksitavuiset tekstuurit (muste, soihdut) ovat kartan levyisiä. Suuren kartan 166 ei ole neljällä jaollinen,
    // joten WebGL:n oletusrivitys (4) hylkäisi niiden lähetyksen eikä mustekarttaa näkyisi lainkaan.
    this.gl.gl.pixelStorei(this.gl.gl.UNPACK_ALIGNMENT, 1);
    this.art.flush();
    this.gl.render(this.stage);
    // Ensimmäinen ruutu on näkyvissä: nyt on aikaa lopuille kuville ja maan täydelle varjostimelle.
    void this.art.paintRest();
    const page = this.art.nextPage();
    if (page) this.gl.texture.initSource(page);
    this.warm ??= warmProgram(this.gl.gl, groundProgram(false));
  }

  /** Onko kaikki taustalla valmisteltu: pelin kuvat (atlas.ts) ja maan täysi varjostin. */
  get complete(): boolean { return this.art.complete && !!this.warm?.ready(); }

  /** Sivun ensimmäinen klippi on tulossa: kevyt maan varjostin kääntyy sillä välin, kun ottelua luodaan. */
  prepareOpening(): void { this.warmSimple ??= warmProgram(this.gl.gl, groundProgram(true)); }
  /** Sivun ensimmäinen klippi: kevyt maan varjostin, kunnes reset() palauttaa täyden. */
  setOpening(): void { this.ground.setSimple(true); }

  /** Saaristo: syvyys lasketaan kartoille ja meri piirretään avomerenä. Pysyy, kunnes karttatyyppi vaihtuu. */
  private setSea(on: boolean): void {
    if (on === this.sea) return;
    this.sea = on;
    this.ink.setSea(on); this.liveField.setSea(on); this.sketch.setSea(on);
    this.ground.setSea(on);
    this.inkFeatures.setSea(on); this.liveFeatures.setSea(on);
  }

  /** Pelaajan oma näkymä tai ottelun jälkeen totuus. */
  private play(view: GameView, a: number, overlay: Overlay, truth: RevealView | null, now: number, zoom: number, inView: (x: number, y: number) => boolean): void {
    const specKey = `${view.spectateMode ?? ''}:${view.spectateTarget ?? ''}:${view.omniscient ? 1 : 0}`;
    if (specKey !== this.spectateKey) {
      this.spectateKey = specKey;
      this.chartVersion = -1;
      this.liveVersion = -1;
    }
    const knownMines = truth ? truth.mines : view.mines;
    const emptyList = truth ? truth.mines.filter((m) => m.gold <= 0).map((m) => m.y * this.mapSize + m.x) : view.mines.filter((m) => m.gold <= 0).map((m) => m.tile);
    const emptyKey = `${emptyList.join()}|${knownMines.map((m) => `${m.x},${m.y},${m.size ?? 2}`).join(';')}`;
    const minesKeyChanged = emptyKey !== this.emptyMineKey;
    // Veteen ulottuvan telakan alla maa piirretään vedeksi: rakennus seisoo paalujen päällä (buildings.ts).
    const wet = wetUnder(truth ? truth.buildings : [...view.buildings, ...view.allyBuildings, ...view.enemyBuildings, ...view.chart.buildings.values()], this.mapSize);
    const wetChanged = wet.key !== this.wetKey;
    this.wetKey = wet.key;
    this.inkRaw = view.chart.terrain;
    this.liveRaw = truth ? truth.terrain : view.liveTerrain;
    const season = view.climate?.season ?? 'summer';
    const winter = season === 'winter';
    // Vuodenajan vaihtuessa kartan joet jäätyvät vasta kahden ruudun päästä: kaikki samassa ruudussa nykäisisi.
    if (season !== this.season) { if (this.season) this.chartWait = 2; this.season = season; }
    const chartLater = this.chartWait > 0 && !wetChanged;
    if (this.chartWait > 0) this.chartWait--;
    if (!chartLater && (view.chartVersion !== this.chartVersion || minesKeyChanged || wetChanged)) {
      const chartChanged = view.chartVersion !== this.chartVersion || wetChanged;
      this.chartVersion = view.chartVersion;
      this.emptyMineKey = emptyKey;
      const changed = chartChanged ? this.ink.update(floodUnder(view.chart.terrain, wet.tiles)) : [];
      if (chartChanged && this.ink.fresh.length) this.progress.start(this.ink.fresh, now, view.base.x, view.base.y);
      // Täydessä valossa musteen puut ja vuoret ovat läpinäkyviä: niitä ei tehdä eikä maalata. reset() aloittaa alusta.
      if (!this.fullLight) this.inkFeatures.update(this.ink.tiles, changed, new Set(emptyList), knownMines);
    }
    this.liveFeatures.setSeason(season); // ennen päivitystä, jotta uudet puut saavat heti oikean kuvan
    const liveChanged = view.liveTerrainVersion !== this.liveVersion || this.revealDirty || wetChanged;
    if (liveChanged) {
      const changed = this.liveField.update(floodUnder(this.liveRaw, wet.tiles)), playing = !this.revealDirty && this.liveVersion >= 0;
      this.liveVersion = view.liveTerrainVersion;
      this.revealDirty = false;
      const felled = this.liveFeatures.update(this.liveField.tiles, changed);
      // Puu kaatuu näkyvästi vain, jos se oli jo selvästi valossa. Muuten se oli hakattu aiemmin.
      if (playing) for (const tree of felled) if (this.light.at(tree.x / U, tree.y / U) > 0.7) this.buildings.fell(tree, now);
    }
    if (liveChanged || minesKeyChanged) this.buildings.terrain(this.liveRaw, knownMines);
    this.ground.setMud(view.mudMask, view.mudVersion);
    const torches: TorchSource[] = [];
    const addTorch = (b: { kind: BuildingKind; x: number; y: number; size: number; progress: number }): void => {
      if (b.progress < 1) return;
      const r = BUILDINGS[b.kind].light;
      if (r > 0) torches.push({ x: b.x + b.size / 2, y: b.y + b.size / 2, r: r * 0.72 });
    };
    if (truth) for (const b of truth.buildings) addTorch(b);
    else {
      for (const b of view.buildings) addTorch(b);
      for (const b of view.allyBuildings) addTorch(b);
      for (const b of view.enemyBuildings) addTorch(b);
    }
    this.ground.setTorches(torches);

    const inkMoved = this.progress.frame(now).length > 0;
    this.liveFeatures.disguise(truth ? [] : view.fakeTrees ?? []);
    const lightMoved = this.light.update(view.lights, a, !!truth || this.fullLight || !!view.omniscient, this.area);
    this.inkFeatures.frame(this.light, lightMoved, this.progress.v, inkMoved, now, this.area);
    this.liveFeatures.frame(this.light, lightMoved, null, false, now, this.area);

    this.buildings.faction = view.faction;
    this.buildings.color = view.playerColor;
    if (season === 'autumn' && view.climate!.seasons && view.climate!.seasonLeft < WINTER_NOTICE) this.buildings.prepareWinter(now);
    this.buildings.frame(view, truth, this.light, truth ? [] : overlay.selectedBuildings, truth ? null : (overlay.selectedMine ?? null), zoom, now, inView, winter);
    this.trails.frame(truth ? [] : view.trails, view.tick, inView);
    this.climate.frameWorld(truth ? undefined : view.snowMarks, truth ? undefined : view.iceBreaks, view.tick, this.light, now, inView);
    this.drops.frame(truth ? [] : view.letters ?? [], zoom, now, inView);
    this.corpses.frame((truth ?? view).corpses ?? [], [view.faction, view.enemyFaction], view.tick, winter, this.light, inView);
    this.weather.frame((truth ?? view).spellAreas ?? [], this.mapSize, now, inView);
    if (truth) {
      this.units.reveal(truth.units, [view.faction, view.enemyFaction], zoom, now, inView, truth.terrain);
      this.mines.reveal(truth.seaMines ?? [], zoom, now, inView);
    }
    else {
      this.units.frame(view, a, overlay.selected, this.light, this.liveRaw, zoom, now, inView);
      this.mines.frame(view, overlay, a, zoom, now, inView);
    }
    this.buildings.place(truth ? null : overlay, view.buildings, this.known, zoom, now);
    this.units.settle();
    const sp = !truth && overlay.spotlight ? overlay.spotlight : null;
    const spotScreen = sp
      ? { ...this.tileToScreen(sp.at), r: Math.max(46, sp.radius * zoom), w: this.size.w, h: this.size.h, intensity: sp.intensity }
      : null;
    this.orders.frame(view, a, overlay, zoom, now, !!truth, spotScreen);
    this.orders.lies.frame(truth, this.mapSize, zoom, now);
  }

  /** Ruudun maasto pelaajan tietojen mukaan: valossa todellisuus, muualla kartta. */
  private known = (i: number): number => {
    const live = (this.liveRaw ?? this.liveField.tiles)[i];
    return live !== T.UNKNOWN && this.light.at(i % this.mapSize + 0.5, ((i / this.mapSize) | 0) + 0.5) >= 0 ? live : (this.inkRaw ?? this.ink.tiles)[i];
  };

  /** Onko kohta sillan kannella. Kansi ulottuu vähän siltaruutujen päiden yli. */
  private onBridge = (x: number, y: number): boolean => {
    const n = this.mapSize, reach = 0.8;
    for (const py of [y - reach, y, y + reach]) for (const px of [x - reach, x, x + reach]) {
      const tx = Math.floor(px), ty = Math.floor(py);
      if (tx >= 0 && ty >= 0 && tx < n && ty < n && this.known(ty * n + tx) === T.BRIDGE) return true;
    }
    return false;
  };

  destroy(): void {
    this.watcher.disconnect();
    this.warm?.dispose(); this.warmSimple?.dispose();
    this.gl.canvas.remove();
    this.units.reset(); this.buildings.reset();
    this.ground.destroy(); this.sketch.destroy(); this.inkFeatures.destroy(); this.liveFeatures.destroy(); this.climate.destroy(); this.weather.destroy();
    this.stage.destroy({ children: true });
    this.ink.destroy(); this.liveField.destroy(); this.progress.destroy(); this.light.destroy();
    this.gl.destroy();
    this.art.destroy();
  }
}

/** Veteen ulottuvien telakoiden vesiruudut (Building.wet) ja niiden tunniste muutosten huomaamiseen. */
function wetUnder(buildings: Iterable<{ x: number; y: number; size: number; wet?: number }>, n: number): { tiles: number[]; key: string } {
  const tiles: number[] = [];
  for (const b of buildings) if (b.wet) for (const t of wetTiles(b.wet, b.x, b.y, b.size)) if (t.x >= 0 && t.y >= 0 && t.x < n && t.y < n) tiles.push(t.y * n + t.x);
  tiles.sort((a, b) => a - b);
  return { tiles: [...new Set(tiles)], key: tiles.join() };
}
/** Maasto, jossa telakan vesiruudut ovat vettä rakennuksen sijaan. Ilman telakoita sama taulukko. */
function floodUnder(terrain: Uint8Array, wet: readonly number[]): Uint8Array {
  if (wet.length === 0) return terrain;
  const out = terrain.slice();
  for (const t of wet) if (out[t] === T.BUILDING) out[t] = T.WATER;
  return out;
}
