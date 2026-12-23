// Pikkukartta: näyttää pelaajan tunteman mustekartan, elävän valon alueet, yksiköt, rakennukset ja kameran kehyksen.
import type { CameraView } from '../audio/spatial';
import { tr } from '../i18n';
import { BUILDINGS, isShip } from '../sim/data';
import {
  MAP_SIZE,
  MARK_FADE_TICKS,
  PLAYER_COLOR_HEX,
  T,
  mapSizeOf,
  type BuildingKind,
  type Chart,
  type GameView,
  type RevealView,
  type Season,
  type UnitKind,
  type Vec,
} from '../sim/types';
import { coveringLights } from '../render/light-cover';
import { leadMask, seaBand, seaDepth, winterIce, type SeaBand } from '../render/sea';
import { h, setAttr } from './dom';

export type MinimapPingTone = 'move' | 'attack' | 'build' | 'gather' | 'follow' | 'alarm';

export interface MinimapActions {
  centerOn(at: Vec): void;
  rightClick(at: Vec, shift: boolean): void;
}

type Rgb = readonly [number, number, number];

interface TerrainPalette {
  grass: Rgb;
  forest: Rgb;
  mountain: Rgb;
  water: Rgb;
  ice: Rgb;
  bridge: Rgb;
  village: Rgb;
  mine: Rgb;
  building: Rgb;
}

const UNKNOWN_RGB: Rgb = [225, 208, 168];
const MUD_RGB: Rgb = [105, 80, 54];
const UNKNOWN_HEX = '#e1d0a8';

const INK_PALETTE: TerrainPalette = {
  grass: [217, 200, 159],
  forest: [173, 153, 114],
  mountain: [130, 110, 82],
  water: [160, 174, 168],
  ice: [204, 214, 214],
  bridge: [148, 120, 82],
  village: [186, 162, 120],
  mine: [174, 140, 74],
  building: [196, 177, 134],
};

const LIVE_PALETTES: Record<Season, TerrainPalette> = {
  summer: {
    grass: [126, 162, 86],
    forest: [72, 114, 48],
    mountain: [132, 122, 98],
    water: [68, 132, 172],
    ice: [196, 224, 240],
    bridge: [162, 122, 74],
    village: [196, 172, 118],
    mine: [198, 160, 68],
    building: [184, 162, 114],
  },
  autumn: {
    grass: [174, 142, 78],
    forest: [146, 86, 44],
    mountain: [132, 120, 96],
    water: [60, 114, 154],
    ice: [194, 220, 236],
    bridge: [156, 114, 68],
    village: [184, 154, 102],
    mine: [192, 152, 64],
    building: [174, 146, 98],
  },
  winter: {
    grass: [214, 226, 238],
    forest: [124, 152, 162],
    mountain: [156, 168, 184],
    water: [44, 92, 140],
    ice: [202, 228, 244],
    bridge: [148, 122, 92],
    village: [196, 206, 218],
    mine: [186, 158, 86],
    building: [186, 196, 208],
  },
  spring: {
    grass: [128, 174, 86],
    forest: [70, 120, 50],
    mountain: [130, 122, 100],
    water: [70, 138, 176],
    ice: [176, 208, 226],
    bridge: [160, 120, 74],
    village: [190, 168, 116],
    mine: [196, 158, 68],
    building: [180, 160, 114],
  },
};

const PING_COLORS: Record<MinimapPingTone, string> = {
  move: '#2c4a6e',
  attack: '#c9382b',
  gather: '#d4a634',
  build: '#4d6132',
  follow: '#2e9a4c',
  alarm: '#c9382b',
};

const PING_MS = 550, ALARM_MS = 5000, ALARM_BEAT = 900; // hälytys sykkii samassa kohdassa, jotta sen ehtii huomata
const pingLife = (p: { tone: MinimapPingTone }): number => (p.tone === 'alarm' ? ALARM_MS : PING_MS);

/** Pikkukartalla näytetään yksiköistä vain kuningas ja minikomentajat. */
export function isLeader(kind: UnitKind): boolean {
  return kind === 'commander' || kind === 'minicommander';
}

/** Päärakennukset (town hall ja sen päivitykset) piirretään pikkukartalle pyöreinä. */
export function isMainBuilding(kind: BuildingKind): boolean {
  return kind === 'main' || kind === 'fortress' || kind === 'castle';
}

/** Muuntaa pikkukartan paikalliset pikselikoordinaatit kartan ruutukoordinaateiksi [0, mapSize]. */
export function minimapTileAt(localX: number, localY: number, width: number, height: number, mapSize: number): Vec {
  const max = Math.max(0, mapSize);
  const x = width > 0 ? Math.max(0, Math.min(max, (localX / width) * max)) : 0;
  const y = height > 0 ? Math.max(0, Math.min(max, (localY / height) * max)) : 0;
  return { x, y };
}

/** Muuntaa kameran näkyvän alueen (ruutuina) pikkukartan pikselisuorakulmioksi. */
export function minimapViewportRect(
  cam: CameraView,
  mapSize: number,
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } {
  if (mapSize <= 0 || width <= 0 || height <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  const sx = width / mapSize;
  const sy = height / mapSize;
  return {
    x: (cam.x - cam.halfW) * sx,
    y: (cam.y - cam.halfH) * sy,
    w: cam.halfW * 2 * sx,
    h: cam.halfH * 2 * sy,
  };
}

function terrainColorRef(tile: number, mode: 'ink' | 'live', season: Season = 'summer', mud = false): Rgb {
  if (tile === T.UNKNOWN) return UNKNOWN_RGB;
  if (mode === 'live' && mud && tile === T.GRASS) return MUD_RGB;
  const p = mode === 'ink' ? INK_PALETTE : LIVE_PALETTES[season];
  switch (tile) {
    case T.GRASS: return p.grass;
    case T.FOREST: return p.forest;
    case T.MOUNTAIN: return p.mountain;
    case T.WATER: return p.water;
    case T.ICE: return p.ice;
    case T.BRIDGE: return p.bridge;
    case T.VILLAGE: return p.village;
    case T.MINE: return p.mine;
    case T.BUILDING:
    case T.GATE:
    case T.KEEP:
      return p.building;
    default:
      return p.grass;
  }
}

// ---- Saaristo: meri syvyyden mukaan ja hiekkarannat ----

const SEA_SHADE: Record<'ink' | 'live', Record<SeaBand, readonly [mul: number, add: Rgb]>> = {
  ink: { coast: [1.0, [16, 14, 10]], shelf: [1.0, [0, 0, 0]], open: [0.9, [0, 2, 4]] },
  live: { coast: [1.0, [34, 40, 16]], shelf: [1.0, [0, 0, 0]], open: [0.7, [0, 2, 8]] },
};
const BEACH_RGB: Record<Season, Rgb> = {
  summer: [214, 196, 140], autumn: [200, 178, 124], winter: [222, 230, 240], spring: [210, 194, 140],
};

/**
 * Saariston ruudun väri pikkukartalla: vesi vaalenee rannan lähellä ja tummuu avomerellä (depth = etäisyys maahan
 * ruutuina), ja veden vieressä oleva ruoho on hiekkarantaa elävällä kartalla. Muut ruudut kuten terrainColor.
 */
/**
 * Railot pikkukartalle: ruudun levyinen railo jää suurella kartalla alle pikselin, joten sen viereiset
 * jääruudut maalataan samalla värillä. Pelkkä kuva, ei vaikuta mihinkään muuhun.
 */
export function widenLeads(leads: Uint8Array, terrain: ArrayLike<number>, N: number): Uint8Array {
  const out = leads.slice();
  for (let i = 0; i < leads.length; i++) {
    if (leads[i] !== 1) continue;
    const x = i % N, y = (i - x) / N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const j = ny * N + nx;
      if (terrain[j] === T.ICE) out[j] = 1;
    }
  }
  return out;
}

/** Railo talven jääreunuksessa: tumma avovesi erottuu valkoisesta jäästä. */
export const LEAD_RGB: Record<'ink' | 'live', Rgb> = { ink: [96, 112, 116], live: [30, 62, 92] };

export function seaTerrainColor(tile: number, mode: 'ink' | 'live', season: Season, depth: number, shore: boolean, mud = false, lead = false): [number, number, number] {
  if ((tile === T.WATER || tile === T.ICE) && lead) { const c = LEAD_RGB[mode]; return [c[0], c[1], c[2]]; }
  if (tile === T.WATER) {
    const base = terrainColorRef(tile, mode, season), [mul, add] = SEA_SHADE[mode][seaBand(depth)];
    return [Math.min(255, Math.round(base[0] * mul + add[0])), Math.min(255, Math.round(base[1] * mul + add[1])), Math.min(255, Math.round(base[2] * mul + add[2]))];
  }
  if (mode === 'live' && shore && tile === T.GRASS && !mud) { const c = BEACH_RGB[season]; return [c[0], c[1], c[2]]; }
  if (mode === 'live' && tile === T.ICE) return [176, 210, 234]; // jääreunus erottuu lumisesta saaresta
  return terrainColor(tile, mode, season, mud);
}

/** seaTerrainColor muistettuna: värejä on vain kymmeniä, joten jokaiselle ruudulle ei tehdä omaa taulukkoa.
 *  Syvyys vaikuttaa vain vesiruudun väriin ja silloinkin vain vyöhykkeen (seaBand) kautta. */
function seaColors(mode: 'ink' | 'live', season: Season): (tile: number, depth: number, shore: boolean, mud: boolean, lead: boolean) => Rgb {
  const memo = new Map<number, Rgb>();
  return (tile, depth, shore, mud, lead) => {
    const band = tile === T.WATER ? seaBand(depth) : 'coast';
    const key = tile * 32 + (band === 'coast' ? 0 : band === 'shelf' ? 8 : 16) + (shore ? 4 : 0) + (mud ? 2 : 0) + (lead ? 1 : 0);
    let c = memo.get(key);
    if (!c) memo.set(key, (c = seaTerrainColor(tile, mode, season, depth, shore, mud, lead)));
    return c;
  };
}

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Märkä ruutu kuten seaDepthissa (render/sea.ts): vesi, jää, silta ja tuntematon. */
export const wetTile = (t: number): boolean => t === T.WATER || t === T.ICE || t === T.BRIDGE || t === T.UNKNOWN;
/** Kirjoittaa märät ruudut taulukkoon. Palauttaa true, jos mikään ei muuttunut. */
function markWet(terrain: ArrayLike<number>, wet: Uint8Array): boolean {
  let same = true;
  for (let i = 0; i < wet.length; i++) {
    const w = wetTile(terrain[i]!) ? 1 : 0;
    if (wet[i] !== w) { wet[i] = w; same = false; }
  }
  return same;
}
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
/** Onko maaruutu veden (tai jään) vieressä. */
function nextToWater(terrain: Uint8Array, N: number, i: number): boolean {
  const x = i % N, y = (i - x) / N;
  for (const [dx, dy] of SIDES) {
    const X = x + dx, Y = y + dy;
    if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
    const t = terrain[Y * N + X];
    if (t === T.WATER || t === T.ICE) return true;
  }
  return false;
}

/** Palauttaa maastoruudun RGB-värin joko mustekartalle ('ink') tai elävälle värinäkymälle ('live'). */
export function terrainColor(
  tile: number,
  mode: 'ink' | 'live',
  season: Season = 'summer',
  mud = false,
): [number, number, number] {
  const c = terrainColorRef(tile, mode, season, mud);
  return [c[0], c[1], c[2]];
}

/** Tarkistaa, onko ruutukoordinaatti (x, y) minkään valoympyrän sisällä. */
export function isLitAt(x: number, y: number, lights: readonly { x: number; y: number; r: number }[]): boolean {
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i]!;
    if (l.r <= 0) continue;
    const dx = x - l.x;
    const dy = y - l.y;
    if (dx * dx + dy * dy <= l.r * l.r) return true;
  }
  return false;
}

function playerHex(color: number): string {
  const n = PLAYER_COLOR_HEX.length;
  return PLAYER_COLOR_HEX[((color % n) + n) % n]!;
}

interface Ping {
  x: number;
  y: number;
  tone: MinimapPingTone;
  born: number;
}

/** Oman puolen pingit ja piirrokset (team-marks.ts). Värit ovat CSS-värejä. */
export interface MinimapMarks {
  readonly version: number;
  readonly pings: readonly { at: Vec; color: string; born: number }[];
  readonly strokes: readonly { points: readonly Vec[]; color: string }[];
}
const TEAM_PING_CYCLE_MS = 1100;

interface TerrainCache {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  size: number;
}

function ensureTerrainCache(cache: TerrainCache | null, mapSize: number): TerrainCache | null {
  if (cache && cache.size === mapSize) return cache;
  const canvas = document.createElement('canvas');
  canvas.width = mapSize;
  canvas.height = mapSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(mapSize, mapSize);
  return { canvas, ctx, img, size: mapSize };
}

/** Askeleet päivittävät kuvan enintään näin usein (ms): normaalinopeudella joka askel, 50 ms. */
const REDRAW_MS = 40;

/** Pelin pikkukartta: kameraa voi siirtää vasemmalla klikkauksella/vedolla ja käskyjä antaa oikealla. */
export class Minimap {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private off = new AbortController();

  private _dragging = false;
  private activePointerId: number | null = null;
  private mapSize = MAP_SIZE;

  private inkCache: TerrainCache | null = null;
  private inkMapSize = -1;
  private inkChartVersion = -1;
  private inkSpecKey = '';
  private inkEditorChart: Chart | null = null;
  private inkSea = false;
  private inkIcy = false; // talven jää rannoilla: sen aukot ovat railoja
  private inkTerrain = new Uint8Array(0); // kopio, josta kuva on piirretty
  private liveIcy = false;
  private liveSea = false;

  private liveCache: TerrainCache | null = null;
  private liveMapSize = -1;
  private liveTerrainVersion = -1;
  private liveSeason: Season | '' = '';
  private liveMudVersion = -2;
  private liveSpecKey = '';
  private liveReveal: RevealView | null = null;
  private liveDepth = new Float32Array(0);
  private liveWet = new Uint8Array(0); // märät ruudut, joista liveDepth on laskettu
  private liveWetValid = false;
  private liveTerrain = new Uint8Array(0); // kopio, josta kuva on piirretty
  private drawnAt = -Infinity;
  private lastLookKey = '';

  /** Oman puolen merkit, joita tämä vain lukee. */
  marks: MinimapMarks | null = null;
  private pings: Ping[] = [];
  private hadPings = false;
  private lastRenderKey = '';
  private lastView: GameView | null = null;
  private lastReveal: RevealView | null = null;
  private lastEditorChart: Chart | null = null;

  constructor(private act: MinimapActions) {
    this.canvas = h('canvas', { class: 'minimap-canvas' });
    this.el = h('section', { class: 'pergamentti revittu minimap' }, this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.retranslate();

    const sig = this.off.signal;
    const o = { signal: sig };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0) {
        e.preventDefault();
        this._dragging = true;
        this.activePointerId = e.pointerId;
        try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synteettinen tapahtuma */ }
        this.act.centerOn(this.tileFromEvent(e));
      } else if (e.button === 2) {
        e.preventDefault();
        this.act.rightClick(this.tileFromEvent(e), e.shiftKey);
      }
    }, o);

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this._dragging) return;
      if ((e.buttons & 1) !== 0) {
        this.act.centerOn(this.tileFromEvent(e));
      } else {
        this.stopDrag();
      }
    }, o);

    const endDrag = (e: PointerEvent): void => {
      if (this._dragging && (this.activePointerId === null || e.pointerId === this.activePointerId)) {
        this.stopDrag();
      }
    };
    this.canvas.addEventListener('pointerup', endDrag, o);
    this.canvas.addEventListener('pointercancel', endDrag, o);
    this.canvas.addEventListener('lostpointercapture', endDrag, o);
    this.canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); }, o);
    this.canvas.addEventListener('wheel', (e) => { e.preventDefault(); }, { passive: false, signal: sig });
  }

  get dragging(): boolean { return this._dragging; }

  /** Kartan ruutu ikkunan pisteessä tai null, jos piste ei ole pikkukartan päällä. */
  tileAt(clientX: number, clientY: number): Vec | null {
    const r = this.canvas.getBoundingClientRect();
    if (clientX < r.left || clientX >= r.right || clientY < r.top || clientY >= r.bottom) return null;
    return minimapTileAt(clientX - r.left, clientY - r.top, r.width, r.height, this.mapSize);
  }

  private tileFromEvent(e: PointerEvent): Vec {
    const rect = this.canvas.getBoundingClientRect();
    return minimapTileAt(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, this.mapSize);
  }

  private stopDrag(): void {
    if (this.activePointerId !== null) {
      try {
        if (this.canvas.hasPointerCapture?.(this.activePointerId)) {
          this.canvas.releasePointerCapture(this.activePointerId);
        }
      } catch { /* sivuutetaan */ }
    }
    this._dragging = false;
    this.activePointerId = null;
  }

  /** Lisää lyhyen laajenevan ympyräpalautteen annettuun karttapisteeseen. */
  ping(at: Vec, tone: MinimapPingTone = 'move'): void {
    this.pings.push({ x: at.x, y: at.y, tone, born: performance.now() });
    if (this.pings.length > 16) this.pings.shift();
  }

  /** Päivittää saavutettavuustekstit ja vihjeet nykyiselle kielelle. */
  retranslate(): void {
    setAttr(this.el, 'aria-label', tr('Minimap', 'Pikkukartta'));
    this.canvas.title = tr(
      'Left-click or drag to move camera, right-click to issue orders',
      'Vasen klikkaus tai veto siirtää kameraa, oikea klikkaus antaa käskyn',
    );
  }

  /** Piirtää pikkukartan uudelleen vain, kun näkymä, kamera, valinta tai aktiiviset pingit muuttuvat. */
  update(
    view: GameView,
    cam: CameraView,
    selected: ReadonlySet<number>,
    reveal?: RevealView | null,
    editorChart?: Chart | null,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const rev = reveal ?? null;
    const ed = editorChart ?? null;
    const mapSize = view.mapSize
      ?? rev?.mapSize
      ?? (view.liveTerrain.length >= 4
        ? mapSizeOf(view.liveTerrain)
        : view.chart.terrain.length >= 4
          ? mapSizeOf(view.chart.terrain)
          : MAP_SIZE);
    this.mapSize = mapSize;

    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    const pxW = Math.max(1, Math.round(cssW * dpr));
    const pxH = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
      this.lastRenderKey = '';
    }

    const now = performance.now();
    if (this.pings.length > 0) {
      this.pings = this.pings.filter((p) => now - p.born < pingLife(p));
    }
    const hasPings = this.pings.length > 0 || (this.marks?.pings.length ?? 0) > 0;

    const season: Season = view.climate?.season ?? 'summer';
    const mudVersion = view.mudMask ? (view.mudVersion ?? 0) : -1;
    const specKey = `${view.spectateMode ?? ''}:${view.spectateTarget ?? ''}:${view.omniscient ? 1 : 0}`;

    let selH1 = 0;
    let selH2 = 0;
    for (const id of selected) {
      selH1 = (selH1 + Math.imul(id ^ 0x9e3779b1, 2654435761)) | 0;
      selH2 ^= Math.imul(id ^ 0x85ebca6b, 3266489917);
    }

    const lookKey = `${mapSize}|${season}|${mudVersion}|${specKey}`
      + `|${Math.round(cam.x * 20)},${Math.round(cam.y * 20)},${Math.round(cam.halfW * 20)},${Math.round(cam.halfH * 20)}`
      + `|${selected.size}:${selH1}:${selH2}|${pxW}x${pxH}|${this.marks?.version ?? 0}`;
    const renderKey = `${view.tick}|${view.chartVersion}|${view.liveTerrainVersion}|${lookKey}`;

    if (
      !hasPings
      && !this.hadPings
      && view === this.lastView
      && renderKey === this.lastRenderKey
      && rev === this.lastReveal
      && ed === this.lastEditorChart
    ) {
      return;
    }
    // Nopeutettunakin riittää normaalin pelin tahti: pelkkä uusi askel odottaa hetken, muut muutokset näkyvät heti.
    if (
      !hasPings && !this.hadPings && this.lastRenderKey !== '' && lookKey === this.lastLookKey
      && rev === this.lastReveal && ed === this.lastEditorChart && now - this.drawnAt < REDRAW_MS
    ) return;

    this.drawnAt = now;
    this.lastLookKey = lookKey;
    this.lastRenderKey = renderKey;
    this.lastView = view;
    this.lastReveal = rev;
    this.lastEditorChart = ed;
    this.hadPings = hasPings;

    const sea = (rev?.mapKind ?? view.mapKind) === 'archipelago';
    const icy = sea && winterIce(view.climate);
    this.syncInkCache(ed ?? view.chart, mapSize, view.chartVersion, specKey, ed, sea, icy);
    const fakeTrees = new Set(rev ? [] : (view.fakeTrees ?? []).map((t) => Math.floor(t.y) * mapSize + Math.floor(t.x))); // naamioitu ruutikärry on kuin oikea puu
    this.syncLiveCache(view, rev, mapSize, season, mudVersion, `${specKey}:${[...fakeTrees].join()}`, sea, icy, fakeTrees);

    const sx = cssW / mapSize;
    const sy = cssH / mapSize;
    const scale = Math.min(sx, sy);

    ctx.setTransform(pxW / cssW, 0, 0, pxH / cssH, 0, 0);

    // 1. Tuntematon pergamenttipohja
    ctx.fillStyle = UNKNOWN_HEX;
    ctx.fillRect(0, 0, cssW, cssH);

    // 2. Tutkittu mustekartta
    if (this.inkCache) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.inkCache.canvas, 0, 0, cssW, cssH);
    }

    // 3. Elävä värimaasto valoympyröiden sisällä (tai koko kartta paljastuksessa / kaikkinäkevässä tilassa)
    if (this.liveCache) {
      if (rev || view.omniscient) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(this.liveCache.canvas, 0, 0, cssW, cssH);
      } else if (!ed && view.lights.length > 0) {
        ctx.save();
        ctx.beginPath();
        for (const l of coveringLights(view.lights)) {
          if (l.r <= 0) continue;
          const lx = l.x * sx;
          const ly = l.y * sy;
          const rx = l.r * sx;
          const ry = l.r * sy;
          ctx.moveTo(lx + rx, ly);
          if (sx === sy) ctx.arc(lx, ly, rx, 0, Math.PI * 2);
          else ctx.ellipse(lx, ly, rx, ry, 0, 0, Math.PI * 2);
        }
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(this.liveCache.canvas, 0, 0, cssW, cssH);
        ctx.restore();
      }
    }

    // 4. Pyörteet vesistöissä
    const whirlpools = rev ? (rev.whirlpools ?? []) : ed ? [] : (view.whirlpools ?? []);
    for (const w of whirlpools) {
      if (w.r <= 0) continue;
      const wx = w.x * sx;
      const wy = w.y * sy;
      const wr = Math.max(2, w.r * scale * 0.55);
      ctx.beginPath();
      ctx.arc(wx, wy, wr, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18, 44, 62, 0.55)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(wx, wy, wr * 0.55, 0, Math.PI * 1.35);
      ctx.strokeStyle = 'rgba(214, 234, 238, 0.5)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Pyöreä merkki ruutualueen keskelle (kultakaivokset ja päärakennukset).
    const roundPath = (x: number, y: number, size: number, min: number): void => {
      const rx = Math.max(min, size * sx) / 2;
      const ry = Math.max(min, size * sy) / 2;
      const cx = (x + size / 2) * sx;
      const cy = (y + size / 2) * sy;
      ctx.beginPath();
      if (rx === ry) ctx.arc(cx, cy, rx, 0, Math.PI * 2);
      else ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    };

    // 5. Kultakaivokset
    const drawMine = (mx: number, my: number, size: number, gold: number, live: boolean): void => {
      roundPath(mx, my, size, 3.5);
      ctx.fillStyle = gold > 0 ? (live ? '#f2c438' : '#c8a248') : '#8a7959';
      ctx.fill();
      ctx.strokeStyle = 'rgba(42, 28, 14, 0.85)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    };

    if (rev) {
      for (const m of rev.mines) drawMine(m.x, m.y, m.size ?? 2, m.gold, true);
    } else if (ed) {
      for (const m of ed.mines) drawMine(m.x, m.y, 2, m.gold, false);
    } else {
      for (const m of view.mines) drawMine(m.x, m.y, m.size ?? 2, m.gold, m.live);
    }

    /** Merimiina: pieni risti. */
    const drawSeaMine = (x: number, y: number, color: string): void => {
      const r = 1.6, cx = x * sx, cy = y * sy;
      ctx.strokeStyle = color; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r); ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r); ctx.stroke();
    };

    // 6. Kartalle piirretyt musterakennukset ja vihollismerkinnät
    if (!rev && !view.omniscient) {
      const chart = ed ?? view.chart;
      const liveEnemyBldIds = !ed && view.enemyBuildings.length > 0
        ? new Set(view.enemyBuildings.map((b) => b.id))
        : null;

      ctx.globalAlpha = 0.65;
      for (const b of chart.buildings.values()) {
        if (liveEnemyBldIds?.has(b.id)) continue;
        const sz = b.size || BUILDINGS[b.kind].size;
        ctx.fillStyle = b.color != null ? playerHex(b.color) : ed ? '#4d3a28' : '#8c2f22';
        if (isMainBuilding(b.kind)) {
          roundPath(b.x, b.y, sz, 3);
          ctx.fill();
          continue;
        }
        const bw = Math.max(2.5, sz * sx);
        const bh = Math.max(2.5, sz * sy);
        const cx = (b.x + sz / 2) * sx;
        const cy = (b.y + sz / 2) * sy;
        ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
      }

      ctx.globalAlpha = 1;
      for (const m of chart.marks.values()) {
        if (!isLeader(m.kind)) continue;
        if (!ed && isLitAt(m.x, m.y, view.lights)) continue;
        const age = view.tick - m.tick;
        const fade = 1 - 0.6 * Math.min(1, Math.max(0, age) / MARK_FADE_TICKS);
        ctx.globalAlpha = fade * 0.72;
        ctx.fillStyle = m.color != null ? playerHex(m.color) : ed ? '#4d3a28' : '#8c2f22';
        ctx.beginPath();
        ctx.arc(m.x * sx, m.y * sy, m.kind === 'commander' ? 2.6 : 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.globalAlpha = 0.9;
    if (rev) for (const m of rev.seaMines ?? []) drawSeaMine(m.x, m.y, m.team === 0 ? '#1c3550' : '#8c2f22');
    else {
      for (const m of (ed ?? view.chart).seaMines.values()) drawSeaMine(m.x, m.y, ed ? '#4d3a28' : '#8c2f22');
      if (!ed) for (const m of view.seaMines ?? []) drawSeaMine(m.x, m.y, m.own ? '#1c3550' : '#1f5a3a');
    }
    ctx.globalAlpha = 1;

    // 7. Elävät rakennukset ja yksiköt
    const drawBuilding = (bx: number, by: number, size: number, fill: string, kind: BuildingKind): void => {
      if (isMainBuilding(kind)) {
        roundPath(bx, by, size, 3.5);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = 'rgba(24, 16, 10, 0.8)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        return;
      }
      const bw = Math.max(3, size * sx);
      const bh = Math.max(3, size * sy);
      const cx = (bx + size / 2) * sx;
      const cy = (by + size / 2) * sy;
      ctx.fillStyle = fill;
      ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
      ctx.strokeStyle = 'rgba(24, 16, 10, 0.8)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
    };

    const drawKingRing = (ux: number, uy: number, r: number, color = '#f7e29c'): void => {
      ctx.beginPath();
      ctx.arc(ux, uy, r + 1.3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(24, 16, 10, 0.75)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ux, uy, r + 1.3, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    };

    // Minikomentajalla ohut tumma rengas, joka erottaa sen kuninkaan kultarenkaasta.
    const drawCommanderRing = (ux: number, uy: number, r: number): void => {
      ctx.beginPath();
      ctx.arc(ux, uy, r + 0.6, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(24, 16, 10, 0.85)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    };

    // Tavallisia joukkoja ei piirretä pikkukartalle, vain kuningas ja minikomentajat.
    const drawLeader = (ux: number, uy: number, kind: UnitKind, fill: string, kingRing?: string): number => {
      const king = kind === 'commander';
      const r = king ? 3.2 : 2.4;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(ux, uy, r, 0, Math.PI * 2);
      ctx.fill();
      if (king) drawKingRing(ux, uy, r, kingRing);
      else drawCommanderRing(ux, uy, r);
      return r;
    };

    // Laivat näkyvät pienenä runkona: kuningaskin voi olla kyydissä.
    const drawShip = (ux: number, uy: number, fill: string): void => {
      ctx.beginPath();
      ctx.moveTo(ux - 3.4, uy - 0.6); ctx.lineTo(ux + 3.4, uy - 0.6); ctx.lineTo(ux + 2, uy + 1.6); ctx.lineTo(ux - 2, uy + 1.6); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = 'rgba(24, 16, 10, 0.85)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ux, uy - 0.6); ctx.lineTo(ux, uy - 3.6); ctx.stroke();
    };

    if (rev) {
      for (const u of rev.units) if (isShip(u.kind)) drawShip(u.x * sx, u.y * sy, u.color != null ? playerHex(u.color) : u.team === 0 ? '#2e72d2' : '#d93829');
      for (const b of rev.buildings) {
        const col = b.color != null ? playerHex(b.color) : b.team === 0 ? '#2457a8' : '#c9382b';
        drawBuilding(b.x, b.y, b.size, col, b.kind);
      }
      for (const u of rev.units) {
        if (!isLeader(u.kind)) continue;
        const col = u.color != null ? playerHex(u.color) : u.team === 0 ? '#2e72d2' : '#d93829';
        drawLeader(u.x * sx, u.y * sy, u.kind, col);
      }
    } else if (!ed) {
      const ownBldColor = view.playerColor != null ? playerHex(view.playerColor) : '#2457a8';
      const ownUnitColor = view.playerColor != null ? playerHex(view.playerColor) : '#2e72d2';

      for (const b of view.buildings) drawBuilding(b.x, b.y, b.size, ownBldColor, b.kind);
      for (const b of view.allyBuildings) drawBuilding(b.x, b.y, b.size, b.color != null ? playerHex(b.color) : '#2e9a4c', b.kind);
      for (const b of view.enemyBuildings) {
        const col = b.color != null ? playerHex(b.color) : '#c9382b';
        drawBuilding(b.x, b.y, b.size, col, b.kind);
      }

      for (const u of view.own) if (isShip(u.kind) && u.live) drawShip(u.x * sx, u.y * sy, ownUnitColor);
      for (const u of view.allyUnits) if (isShip(u.kind)) drawShip(u.x * sx, u.y * sy, u.color != null ? playerHex(u.color) : '#3ec47c');
      for (const u of view.enemies) if (isShip(u.kind)) drawShip(u.x * sx, u.y * sy, u.color != null ? playerHex(u.color) : '#d93829');
      for (const u of view.allyUnits) {
        if (!isLeader(u.kind)) continue;
        drawLeader(u.x * sx, u.y * sy, u.kind, u.color != null ? playerHex(u.color) : '#3ec47c');
      }

      for (const u of view.enemies) {
        if (!isLeader(u.kind)) continue;
        const col = u.color != null ? playerHex(u.color) : '#d93829';
        drawLeader(u.x * sx, u.y * sy, u.kind, col, '#f2c438');
      }

      // Piirretään ensin minikomentajat, sitten valitut ja kuningas päällimmäiseksi.
      for (let pass = 0; pass < 2; pass++) {
        for (const u of view.own) {
          if (!isLeader(u.kind)) continue;
          const king = u.kind === 'commander';
          const sel = selected.has(u.id);
          const priority = king || sel;
          if ((pass === 0) === priority) continue;
          const ux = u.x * sx;
          const uy = u.y * sy;
          ctx.globalAlpha = u.live ? 1 : 0.5;
          const r = drawLeader(ux, uy, u.kind, u.thrall !== null ? '#8c44c9' : ownUnitColor);
          if (sel) {
            ctx.beginPath();
            ctx.arc(ux, uy, r + (king ? 2.5 : 1.5), 0, Math.PI * 2);
            ctx.strokeStyle = '#fffdf4';
            ctx.lineWidth = 1.3;
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    // 8. Aktiiviset pingit
    for (const p of this.pings) {
      const t = Math.max(0, Math.min(1, p.tone === 'alarm' ? ((now - p.born) % ALARM_BEAT) / ALARM_BEAT : (now - p.born) / PING_MS));
      const px = p.x * sx;
      const py = p.y * sy;
      const r = 3 + t * 14;
      const color = PING_COLORS[p.tone];
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2 * (1 - t * 0.4);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.stroke();
      if (t < 0.4) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, 2.2 * (1 - t / 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    if (this.marks) this.drawMarks(ctx, this.marks, sx, sy, now);

    // 9. Kameran näkymäkehys
    const vp = minimapViewportRect(cam, mapSize, cssW, cssH);
    const x0 = Math.max(1, vp.x);
    const y0 = Math.max(1, vp.y);
    const x1 = Math.min(cssW - 1, vp.x + vp.w);
    const y1 = Math.min(cssH - 1, vp.y + vp.h);
    const rw = Math.max(4, Math.min(cssW - 2, x1 - x0));
    const rh = Math.max(4, Math.min(cssH - 2, y1 - y0));
    const rx = Math.max(1, Math.min(x0, cssW - 1 - rw));
    const ry = Math.max(1, Math.min(y0, cssH - 1 - rh));

    ctx.strokeStyle = 'rgba(42, 28, 14, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.strokeStyle = '#fff8e4';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, rw, rh);
  }

  /** Oman puolen piirrokset ja sykkivät neliöpingit lähettäjän värillä. */
  private drawMarks(ctx: CanvasRenderingContext2D, marks: MinimapMarks, sx: number, sy: number, now: number): void {
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    for (const s of marks.strokes) {
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      s.points.forEach((p, i) => { if (i) ctx.lineTo(p.x * sx, p.y * sy); else ctx.moveTo(p.x * sx, p.y * sy); });
      ctx.stroke();
    }
    for (const p of marks.pings) {
      const x = p.at.x * sx, y = p.at.y * sy, t = ((now - p.born) % TEAM_PING_CYCLE_MS) / TEAM_PING_CYCLE_MS;
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.5;
      const ring = 4 + t * 16, half = 4 + Math.sin(t * Math.PI * 2);
      ctx.strokeRect(x - ring, y - ring, 2 * ring, 2 * ring);
      ctx.globalAlpha = 1;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#fffdf4';
      ctx.lineWidth = 1.5;
      ctx.fillRect(x - half, y - half, 2 * half, 2 * half);
      ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
    }
  }

  private syncInkCache(chart: Chart, mapSize: number, chartVersion: number, specKey: string, ed: Chart | null, sea: boolean, icy: boolean): void {
    if (
      this.inkCache
      && this.inkIcy === icy
      && this.inkSea === sea
      && this.inkMapSize === mapSize
      && this.inkSpecKey === specKey
      && this.inkEditorChart === ed
      // Versio vaihtuu myös merkintöjen mukana, mutta kuva riippuu vain maastosta: sama maasto, sama kuva.
      && (this.inkChartVersion === chartVersion || sameBytes(this.inkTerrain, chart.terrain))
    ) {
      this.inkChartVersion = chartVersion;
      return;
    }
    const cache = ensureTerrainCache(this.inkCache, mapSize);
    this.inkCache = cache;
    if (!cache) return;

    this.inkMapSize = mapSize;
    this.inkSea = sea;
    this.inkIcy = icy;
    this.inkChartVersion = chartVersion;
    this.inkSpecKey = specKey;
    this.inkEditorChart = ed;

    const terrain = chart.terrain;
    this.inkTerrain = terrain.slice();
    const data = cache.img.data;
    const total = mapSize * mapSize;
    const depth = sea && terrain.length === total ? seaDepth(terrain, mapSize) : null;
    const leads = depth && icy ? widenLeads(leadMask(terrain, mapSize, depth), terrain, mapSize) : null;
    const seaColor = seaColors('ink', 'summer');
    for (let i = 0; i < total; i++) {
      const tile = i < terrain.length ? terrain[i]! : T.UNKNOWN;
      const c = depth && (tile === T.WATER || (tile === T.ICE && leads?.[i] === 1)) ? seaColor(tile, depth[i]!, false, false, leads?.[i] === 1) : terrainColorRef(tile, 'ink');
      const o = i * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    }
    cache.ctx.putImageData(cache.img, 0, 0);
  }

  private syncLiveCache(
    view: GameView,
    rev: RevealView | null,
    mapSize: number,
    season: Season,
    mudVersion: number,
    specKey: string,
    sea: boolean,
    icy: boolean,
    fakeTrees: ReadonlySet<number>,
  ): void {
    if (
      this.liveCache
      && this.liveIcy === icy
      && this.liveSea === sea
      && this.liveMapSize === mapSize
      && this.liveTerrainVersion === view.liveTerrainVersion
      && this.liveSeason === season
      && this.liveMudVersion === mudVersion
      && this.liveSpecKey === specKey
      && this.liveReveal === rev
    ) {
      return;
    }
    const old = this.liveCache;
    // Vain maasto muuttui: kuvaan korjataan muuttuneet ruudut. Railot ja syvyys ulottuvat kauemmas, joten niiden muutos piirtää kaiken.
    const patch = old !== null && !icy && this.liveIcy === icy && this.liveSea === sea && this.liveMapSize === mapSize
      && this.liveSeason === season && this.liveMudVersion === mudVersion && this.liveSpecKey === specKey && this.liveReveal === rev;
    const cache = ensureTerrainCache(old, mapSize);
    this.liveCache = cache;
    if (!cache) return;

    this.liveMapSize = mapSize;
    this.liveSea = sea;
    this.liveIcy = icy;
    this.liveTerrainVersion = view.liveTerrainVersion;
    this.liveSeason = season;
    this.liveMudVersion = mudVersion;
    this.liveSpecKey = specKey;
    this.liveReveal = rev;

    const terrain = rev ? rev.terrain : view.liveTerrain;
    const mudMask = !rev && view.mudMask && view.mudMask.length === mapSize * mapSize ? view.mudMask : null;
    const data = cache.img.data;
    const total = mapSize * mapSize;
    // Syvyys riippuu vain siitä, mitkä ruudut ovat märkiä. Maasto muuttuu usein (paljastuminen, puut), märät ruudut harvoin,
    // joten edellinen syvyys kelpaa, kun märkien joukko on sama.
    let depth: Float32Array | null = null, sameDepth = true;
    if (sea && terrain.length === total) {
      if (this.liveDepth.length !== total) { this.liveDepth = new Float32Array(total); this.liveWet = new Uint8Array(total); this.liveWetValid = false; }
      sameDepth = markWet(terrain, this.liveWet) && this.liveWetValid;
      if (!sameDepth) seaDepth(terrain, mapSize, mapSize, this.liveDepth);
      this.liveWetValid = true;
      depth = this.liveDepth;
    }
    const leads = depth && icy ? widenLeads(leadMask(terrain, mapSize, depth), terrain, mapSize) : null;
    const seaColor = seaColors('live', season);
    const paint = (i: number): void => {
      const ground = i < terrain.length ? terrain[i]! : T.UNKNOWN;
      const tile = ground === T.GRASS && fakeTrees.has(i) ? T.FOREST : ground;
      const o = i * 4;
      if (depth && (tile === T.WATER || tile === T.GRASS || tile === T.ICE)) {
        const mud = mudMask !== null && mudMask[i] !== 0;
        const c = seaColor(tile, depth[i]!, tile === T.GRASS && nextToWater(terrain, mapSize, i), mud, leads?.[i] === 1);
        data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
        return;
      }
      if (tile === T.UNKNOWN) {
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 0;
        return;
      }
      const c = terrainColorRef(tile, 'live', season, mudMask !== null && mudMask[i] !== 0);
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    };
    const drawn = this.liveTerrain;
    if (patch && sameDepth && terrain.length === total && drawn.length === total) {
      let y0 = mapSize, y1 = -1;
      for (let i = 0; i < total; i++) {
        if (terrain[i] === drawn[i]) continue;
        drawn[i] = terrain[i]!;
        const x = i % mapSize, y = (i - x) / mapSize;
        paint(i); // naapurin hiekkaranta riippuu tästä ruudusta
        if (x > 0) paint(i - 1);
        if (x + 1 < mapSize) paint(i + 1);
        if (y > 0) paint(i - mapSize);
        if (y + 1 < mapSize) paint(i + mapSize);
        y0 = Math.min(y0, Math.max(0, y - 1)); y1 = Math.max(y1, Math.min(mapSize - 1, y + 1));
      }
      if (y1 >= y0) cache.ctx.putImageData(cache.img, 0, 0, 0, y0, mapSize, y1 - y0 + 1);
      return;
    }
    this.liveTerrain = terrain.slice();
    for (let i = 0; i < total; i++) paint(i);
    cache.ctx.putImageData(cache.img, 0, 0);
  }

  destroy(): void {
    this.stopDrag();
    this.off.abort();
  }
}
