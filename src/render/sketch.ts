// Toisen scoutin piirros muokkaustilassa: pelkkä kartta musteella, ei valoa eikä joukkoja. Näyttää vain annetun Chartin.
import { Container, Graphics } from 'pixi.js';
import { MAP_SIZE, MARK_FADE_TICKS, T, type BuildingKind, type Chart, type Faction, type UnitKind, type Vec } from '../sim/types';
import { BUILDINGS, PUPIL_FORGE } from '../sim/data';
import { buildingArt, unitArt, type Art } from './art';
import { addLinks, House, maskAt, sides, type Entry, type Links } from './buildings';
import { FeatureLayer } from './features';
import { InkProgress, TerrainField, U } from './ground';
import { LightField, type Area } from './light';
import { hash } from './pen';
import { Stamps } from './stamps';
import { Figure, settleDepths } from './units';

/** Siveltimen kohta: keskimmäinen maastoruutu, sen uusi arvo ja siveltimen sivu ruutuina (oletus 1), lisättävä joukkomerkintä tai lisättävä rakennus (vasen yläruutu). */
export type SketchHover = { tile: number; value: number; size?: 1 | 3 } | { mark: UnitKind; x: number; y: number } | { building: BuildingKind; x: number; y: number } | { mine: true; x: number; y: number };
type InView = (x: number, y: number) => boolean;

const VIOLET = 0x7a3fc4, PALE = 0xf0e0ff, GREEN = 0x2f9e44; // vihreä = oppilaan muokattavan alueen raja

/** Ympyrän kaaret (alku- ja loppukulma), jotka ovat kartan sisällä: raja ei jatku kartan ulkopuolelle. */
export function arcsInside(c: Vec, r: number, size: number): [number, number][] {
  const TAU = Math.PI * 2, cuts: number[] = [];
  for (const d of [-c.x, size - c.x]) if (Math.abs(d) < r) { const a = Math.acos(d / r); cuts.push(a, TAU - a); }       // pystyreunat
  for (const d of [-c.y, size - c.y]) if (Math.abs(d) < r) { const a = Math.asin(d / r); cuts.push((a + TAU) % TAU, Math.PI - a); } // vaakareunat
  cuts.sort((a, b) => a - b);
  const inside = (a: number): boolean => { const x = c.x + r * Math.cos(a), y = c.y + r * Math.sin(a); return x >= 0 && y >= 0 && x <= size && y <= size; };
  if (cuts.length === 0) return inside(0) ? [[0, TAU]] : [];
  return cuts.map((a, i): [number, number] => [a, i + 1 < cuts.length ? cuts[i + 1]! : cuts[0]! + TAU]).filter(([a, b]) => b - a > 1e-9 && inside((a + b) / 2));
}

export class SketchLayer {
  readonly view = new Container();
  readonly field: TerrainField;
  readonly progress: InkProgress;
  readonly light: LightField;                // pimeä: koko kartta on mustetta
  private features: FeatureLayer;
  private buildings = new Container({ sortableChildren: true });
  private marks = new Container({ sortableChildren: true });
  private brush = new Graphics();
  private ghost: Stamps;
  private mines: Stamps;
  private houses = new Map<number, House>();
  private figures = new Map<number, Figure>();
  private readonly whole: Area;              // piirros näytetään aina koko kartalta
  private fresh = true;                      // piirros avattiin juuri: näytetään heti valmiina
  private chart: Chart | null = null;
  private hover: SketchHover | null = null;
  private limit: Vec | undefined;             // oppilaan kaappauspaikka: vain sen ympäriltä näkee ja voi muuttaa

  constructor(private art: Art, readonly mapSize = MAP_SIZE) {
    this.field = new TerrainField(mapSize);
    this.whole = { x0: 0, y0: 0, x1: mapSize, y1: mapSize };
    this.progress = new InkProgress(mapSize, 230);
    this.light = new LightField(mapSize);
    this.features = new FeatureLayer(art, 'ink', mapSize);
    this.light.update([{ x: -99, y: -99, px: -99, py: -99, r: 0 }], 1, false);
    const ghost = new Container();
    this.ghost = new Stamps(art, ghost);
    const mines = new Container();
    this.mines = new Stamps(art, mines);
    this.view.addChild(this.features.view, mines, this.buildings, this.marks, this.brush, ghost);
  }

  get open(): boolean { return !!this.chart; }
  /** Saaristo: syvyys ja harvemmat aallot kuten omalla kartalla. */
  setSea(on: boolean): void { this.field.setSea(on); this.features.setSea(on); }

  show(chart: Chart | null, hover: SketchHover | null, limit?: Vec): void {
    if (!chart || !this.chart) this.fresh = true;
    if (!chart) this.clear();
    this.chart = chart; this.hover = chart ? hover : null; this.limit = limit;
  }

  private clear(): void {
    for (const f of this.figures.values()) f.root.destroy({ children: true });
    for (const h of this.houses.values()) h.root.destroy({ children: true });
    this.figures.clear(); this.houses.clear();
  }

  /** faction = kenen joukkoja merkinnät esittävät: vihollisen scout piirtää pelaajan joukkoja. */
  frame(tick: number, faction: Faction, tilePx: number, now: number, inView: InView): void {
    const chart = this.chart;
    if (!chart) return;
    const changed = this.field.update(chart.terrain); // vertaa ruudut, piirtää vain muuttuneet
    const emptyMines = new Set(chart.mines.filter((m) => m.gold <= 0).map((m) => m.tile));
    this.features.update(this.field.tiles, changed, emptyMines);
    if (this.fresh) { this.progress.finish(); this.fresh = false; }
    else if (this.field.fresh.length) { const i = this.field.fresh[0]; this.progress.start(this.field.fresh, now, i % this.mapSize + 0.5, ((i / this.mapSize) | 0) + 0.5); }
    this.features.frame(this.light, false, this.progress.v, this.progress.frame(now).length > 0, now, this.whole);

    for (const m of chart.marks.values()) {
      let f = this.figures.get(m.id);
      if (!f) { f = new Figure(this.art, m.id); this.figures.set(m.id, f); this.marks.addChild(f.root); }
      if (!(f.root.visible = inView(m.x, m.y))) continue;
      const age = Math.min(1, Math.max(0, tick - m.tick) / MARK_FADE_TICKS);
      f.set({ kind: m.kind, faction: m.faction ?? faction, look: 'mark', now, tilePx, x: m.x, y: m.y, dx: hash(m.id, 8) < 0.5 ? -1 : 1, dy: 0, alpha: 1 - 0.55 * age });
      f.root.rotation = (hash(m.id, 9) - 0.5) * 0.16;
    }
    for (const [id, f] of this.figures) if (!chart.marks.has(id)) { f.root.destroy({ children: true }); this.figures.delete(id); }
    settleDepths(this.marks);

    const links: Links = addLinks(new Set(), chart.buildings.values(), this.mapSize);
    for (const b of chart.buildings.values()) {
      const e: Entry = { key: '', mode: 'chart', enemy: true, faction: b.faction ?? faction, mask: b.size === 1 ? maskAt(links, b.x, b.y, this.mapSize) : sides(links, b, this.mapSize), b: { ...b, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [] } };
      let h = this.houses.get(b.id);
      if (!h) { h = new House(this.art, e); this.houses.set(b.id, h); this.buildings.addChild(h.root); }
      h.root.visible = inView(h.c.x, h.c.y);
      if (h.root.visible) h.set(e, 0, false, tilePx, now);
    }
    for (const [id, h] of this.houses) if (!chart.buildings.has(id)) { h.root.destroy({ children: true }); this.houses.delete(id); }

    this.mines.begin();
    for (const m of chart.seaMines.values()) if (inView(m.x, m.y)) this.mines.put('seamine.ink', m.x, m.y, Math.max(1, 15 / tilePx));
    this.mines.end();

    this.paint(faction, tilePx, now);
  }

  /** Esikatselu siitä, mitä napsautus muuttaa. */
  private paint(faction: Faction, tilePx: number, now: number): void {
    const g = this.brush, st = this.ghost, o = this.hover, px = U / tilePx, a = 0.66 + 0.08 * Math.sin(now / 260);
    g.clear(); st.begin();
    const square = (x: number, y: number, size: number, fill: number, alpha: number): void => {
      const w = Math.max(2.2, 2 * px);
      g.roundRect(x * U, y * U, size * U, size * U, 5).fill({ color: fill, alpha }).stroke({ width: w * 2, color: PALE, alpha: 0.9 });
      g.roundRect(x * U, y * U, size * U, size * U, 5).stroke({ width: w, color: VIOLET, alpha: 1 });
    };
    if (this.limit) {
      const { x, y } = this.limit, w = Math.max(2.2, 2 * px);
      const arcs = arcsInside({ x, y }, PUPIL_FORGE.edit, this.mapSize);
      const line = (width: number, color: number, alpha: number): void => {
        for (const [from, to] of arcs) g.moveTo((x + PUPIL_FORGE.edit * Math.cos(from)) * U, (y + PUPIL_FORGE.edit * Math.sin(from)) * U).arc(x * U, y * U, PUPIL_FORGE.edit * U, from, to);
        if (arcs.length) g.stroke({ width, color, alpha });
      };
      line(w * 2.4, PALE, 0.8); line(w * 1.3, GREEN, 1);
    }
    if (o && 'tile' in o) {
      const x = o.tile % this.mapSize, y = (o.tile / this.mapSize) | 0, c: Vec = { x: x + 0.5, y: y + 0.5 };
      const n = o.size ?? 1;
      square(x - (n - 1) / 2, y - (n - 1) / 2, n, o.value === T.WATER || o.value === T.BRIDGE ? 0x8fb3b8 : o.value === T.UNKNOWN ? 0xead8ad : 0xdfcf9c, o.value === T.UNKNOWN ? 0.9 : 0.6);
      if (o.value === T.FOREST) st.put('tree.1.ink', c.x, c.y + 0.32, 0.9, a + 0.15);
      else if (o.value === T.MOUNTAIN) st.put('mountain.0.ink', c.x, c.y + 0.35, 0.72, a + 0.15);
      else if (o.value === T.WATER) st.put('wave.1.ink', c.x, c.y, 1, a + 0.2);
      else if (o.value === T.BRIDGE) st.put('bridge.ink', c.x, c.y, 0.3, a + 0.2);
      else if (o.value === T.GRASS) st.put('tuft.0.ink', c.x, c.y + 0.15, 1.2, a + 0.2);
      else st.put('goal.lie', c.x, c.y, 0.8, a, 0, 0xc9a8ff); // pyyhekumi
    } else if (o && 'mark' in o) {
      const k = Math.max(1, 25 / (tilePx * 1.7));
      g.ellipse(o.x * U, (o.y + 0.3) * U, 0.62 * k * U, 0.34 * k * U).fill({ color: VIOLET, alpha: 0.2 }).stroke({ width: Math.max(2, 1.8 * px), color: VIOLET, alpha: 0.9 });
      st.put(unitArt(o.mark, faction, 'mark'), o.x, o.y + 0.3, k, a + 0.1);
    } else if (o && 'mine' in o) {
      st.put('seamine.ink', o.x, o.y, Math.max(1, 15 / tilePx), a + 0.2, 0, 0xc9a8ff);
    } else if (o) {
      const size = BUILDINGS[o.building].size;
      square(o.x, o.y, size, VIOLET, 0.16);
      st.put(buildingArt(o.building, 'done', 'ink', true, faction, o.building === 'wall' || o.building === 'gate' ? 10 : 0), o.x + size / 2, o.y + size / 2, 1, a);
    }
    st.end();
  }

  destroy(): void {
    this.clear();
    this.features.destroy();
    this.field.destroy();
    this.progress.destroy();
    this.light.destroy();
    this.view.removeFromParent();
    this.view.destroy({ children: true });
  }
}
