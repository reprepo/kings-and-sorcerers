// Väärennökset oikean kartan päällä ottelun jälkeen: lisätyt asiat musteella, väärä maasto, kumitetut haaleina ja käskyt nuolina.
import { Container, Graphics } from 'pixi.js';
import { getLang } from '../i18n';
import { PLAYER_COLORS, T, type LieHouse, type LieUnit, type RevealLie, type RevealView, type Vec } from '../sim/types';
import { buildingArt, teamArt, unitArt, type Art } from './art';
import { addLinks, maskAt, sides } from './buildings';
import { spans, treeAt, TREE_FOOT } from './features';
import { U } from './ground';
import { around, clusters, lieColor, middle, spotsOf, tileList, type Bounds } from './lie-places';
import { hash } from './pen';
import { Stamps } from './stamps';

const INK = 0x33200f, CREAM = 0xfbf1d2, RED = 0xa82a1a, GHOST = 0xff2a1a;
const CROWD = 14;   // näin monen kehän jälkeen kaikki leimat ovat pieniä, jotta kartta näkyy
const LATE = 0.45;  // perille menemättömän väärennöksen vahvuus
const GONE = 0.42;  // kumitetun kuvan vahvuus

/** Väärä maasto: punainen kummitus, jonka läpi oikea maasto näkyy, tai sama mustepiirros kuin väärennettäessä. */
export type LieGround = 'ghost' | 'ink';

/** Katkoviiva suljettua murtoviivaa pitkin. */
function dashed(g: Graphics, path: readonly Vec[], dash: number, gap: number): void {
  let left = dash, on = true;
  g.moveTo(path[0]!.x * U, path[0]!.y * U);
  for (let i = 0; i < path.length; i++) {
    const a = path[i]!, b = path[(i + 1) % path.length]!, len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 0; d < len;) {
      const step = Math.min(left, len - d);
      d += step; left -= step;
      const x = (a.x + ((b.x - a.x) * d) / len) * U, y = (a.y + ((b.y - a.y) * d) / len) * U;
      if (on) g.lineTo(x, y); else g.moveTo(x, y);
      if (left <= 1e-6) { on = !on; left = on ? dash : gap; }
    }
  }
}

export class LieLayer {
  readonly view = new Container();
  /** Kehityssivu vertaa maaston kahta esitystapaa. */
  ground: LieGround = 'ghost';
  private terrain = new Container();   // väärä maasto, kummitus huojuu
  private fill = new Graphics();
  private land: Stamps;
  private figures = new Container();   // joukot, rakennukset ja miinat
  private pictures: Stamps;
  private lines = new Graphics();
  private tops: Stamps;                // rastit, nuolten päät ja leimat
  private key: RevealView | null = null;
  private zoom = 0;
  private only: number | null = null;

  constructor(private art: Art) {
    const land = new Container(), tops = new Container();
    this.terrain.addChild(this.fill, land);
    this.view.addChild(this.terrain, this.figures, this.lines, tops);
    this.land = new Stamps(art, land);
    this.pictures = new Stamps(art, this.figures);
    this.tops = new Stamps(art, tops);
  }

  reset(): void { this.key = null; this.only = null; }
  /** Näyttää vain yhden väärennöksen. null = kaikki. */
  pick(only: number | null): void { if (only !== this.only) { this.only = only; this.key = null; } }

  frame(r: RevealView | null, N: number, tilePx: number, now: number): void {
    this.view.visible = !!r;
    if (!r) return;
    const ghost = this.ground === 'ghost';
    this.figures.alpha = 0.86 + 0.14 * Math.sin(now / 380);
    this.terrain.alpha = ghost ? 0.78 + 0.22 * Math.sin(now / 620) : 1;
    this.terrain.y = ghost ? Math.sin(now / 900) * 0.07 * U : 0;
    const zoom = Math.round(Math.log2(tilePx) * 4);
    if (this.key === r && this.zoom === zoom) return;
    this.key = r; this.zoom = zoom;
    this.draw((r.fakes ?? []).filter((_, i) => this.only === null || i === this.only), r.terrain, N, tilePx);
  }

  private draw(lies: readonly RevealLie[], terrain: Uint8Array, N: number, tilePx: number): void {
    const g = this.lines, st = this.pictures, top = this.tops, px = U / tilePx;
    const unit = Math.max(1, 25 / (tilePx * 1.7)); // kaukaa katsottuna hahmot ja rastit pysyvät näkyvinä
    const rings: { path: Vec[]; color: number; alpha: number }[] = [];
    g.clear(); this.fill.clear(); this.land.begin(); st.begin(); top.begin();
    // Perille menneet viimeisinä eli päällimmäisinä.
    for (const l of [...lies].sort((a, b) => Number(a.delivered) - Number(b.delivered))) {
      const alpha = l.delivered ? 1 : LATE, c = lieColor(l), color = c === null ? INK : PLAYER_COLORS[c] ?? RED;
      this.drawGround(l, terrain, N, tilePx, alpha);
      const houses = [...l.goneHouses ?? [], ...l.houses ?? []].sort((a, b) => a.y + a.size - b.y - b.size), links = addLinks(new Set(), houses, N);
      const gone = new Set<LieHouse | LieUnit>([...l.goneHouses ?? [], ...l.goneUnits ?? []]);
      for (const b of houses) {
        const m = middle(b), mask = b.size === 1 ? maskAt(links, b.x, b.y, N) : sides(links, b, N);
        st.put(buildingArt(b.kind, 'done', 'ink', true, b.faction, mask, undefined, b.color), m.x, m.y, Math.max(1, 20 / (tilePx * b.size)), alpha * (gone.has(b) ? GONE : 1));
        if (gone.has(b)) top.put('goal.lie', m.x, m.y, Math.max(b.size, unit), alpha);
      }
      for (const m of [...l.goneUnits ?? [], ...l.units ?? []].sort((a, b) => a.y - b.y)) {
        st.put(teamArt(unitArt(m.kind, m.faction, 'mark'), m.color), m.x, m.y + 0.3, unit, alpha * (gone.has(m) ? GONE : 1));
        if (gone.has(m)) top.put('goal.lie', m.x, m.y - 0.35 * unit, unit * 0.95, alpha * 0.95);
      }
      const mine = Math.max(1, 15 / tilePx);
      for (const m of l.mines ?? []) st.put('seamine.ink', m.x, m.y, mine, alpha);
      for (const m of l.goneMines ?? []) { st.put('seamine.ink', m.x, m.y, mine, alpha * GONE); top.put('goal.lie', m.x, m.y, mine, alpha * 0.95); }
      for (const part of clusters(spotsOf(l, N, unit), Math.max(4.5, 2.2 * unit))) rings.push({ path: around(part, 0.6 * unit), color, alpha });
      if (l.order) {
        const { from, to, was, kind } = l.order, big = Math.max(1, 26 / tilePx);
        if (was) this.arrow(from, was, CREAM, INK, 0.62 * alpha, tilePx);
        if (to) this.arrow(from, to, RED, CREAM, alpha, tilePx);
        top.put(kind === 'stop' ? 'badge.stop' : 'badge.scroll', from.x, from.y, (kind === 'stop' ? 2.4 : 1.7) * big, alpha);
        if (to) g.circle(to.x * U, to.y * U, 0.62 * big * U).fill({ color: CREAM, alpha: 0.85 * alpha });
        if (to) top.put(kind === 'attack' ? 'goal.attack' : 'goal.move', to.x, to.y, 1.35 * Math.max(0.7, 18 / tilePx), alpha);
        rings.push({ path: around([{ ...(to ?? from), r: 0.7 * big }], 0.6 * unit), color, alpha });
      }
    }
    for (const r of rings) for (const [width, color, a] of [[Math.max(7, 6 * px), CREAM, 0.8], [Math.max(4, 3.2 * px), r.color, 1]] as const) {
      dashed(g, r.path, Math.max(0.42, 9 / tilePx), Math.max(0.26, 6 / tilePx));
      g.stroke({ width, color, alpha: a * r.alpha, cap: 'round' });
    }
    this.labels(rings, N, tilePx);
    this.land.end(); st.end(); top.end();
  }

  /** Leima jokaisen kehän viereen, ensisijaisesti sinne, missä se ei peitä muita väärennöksiä. Leimat eivät koskaan peitä toisiaan:
   *  ahtaassa leima pienenee, ja täydestä paikasta se jää pois (kehä ja kuvat kertovat väärennöksestä silti). */
  private labels(rings: readonly { path: Vec[]; alpha: number }[], N: number, tilePx: number): void {
    const name = getLang() === 'fi' ? 'stamp.lie' : 'stamp.lie.en', used: Bounds[] = [];
    const hits = (list: readonly Bounds[], b: Bounds): boolean => list.some((o) => o.x0 < b.x1 && b.x0 < o.x1 && o.y0 < b.y1 && b.y0 < o.y1);
    const boxes = [...rings].sort((a, b) => b.alpha - a.alpha).map(({ path, alpha }) => {
      const xs = path.map((p) => p.x), ys = path.map((p) => p.y);
      return { alpha, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const tries = rings.length > CROWD ? [[0.55, true], [0.55, false]] as const : [[1, true], [0.6, true], [0.6, false]] as const;
    for (const r of boxes) {
      const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, others = boxes.filter((o) => o !== r);
      place: for (const [size, clear] of tries) {
        const k = Math.max(0.75, 118 / tilePx / 5) * size, w = 2.5 * k, h = 0.875 * k;
        for (const [x, y] of [[cx, r.y0 - h * 1.3], [cx, r.y1 + h * 1.3], [r.x1 + w, cy], [r.x0 - w, cy]] as const) {
          const at = Math.max(w, Math.min(N - w, x)), box = { x0: at - w, x1: at + w, y0: y - h, y1: y + h };
          if (box.y0 < 0 || box.y1 > N || hits(used, box) || (clear && hits(others, box))) continue;
          this.tops.put(name, at, y, k, r.alpha);
          used.push(box);
          break place;
        }
      }
    }
  }

  private drawGround(l: RevealLie, terrain: Uint8Array, N: number, tilePx: number, alpha: number): void {
    const tiles = tileList(l).sort((a, b) => a[0] - b[0]);
    if (!tiles.length) return;
    const ghost = this.ground === 'ghost', f = this.fill, st = this.land, tint = ghost ? 0xff5a48 : 0xffffff, a = alpha * (ghost ? 0.74 : 1);
    // Vierekkäiset ruudut yhtenä suorakaiteena
    for (let i = 0; i < tiles.length;) {
      const [t, now] = tiles[i]!;
      let n = 1;
      while (i + n < tiles.length && tiles[i + n]![0] === t + n && tiles[i + n]![1] === now && (t + n) % N) n++;
      const x = (t % N) * U, y = Math.floor(t / N) * U;
      f.rect(x, y, n * U, U).fill(ghost ? { color: GHOST, alpha: alpha * (now === T.WATER ? 0.34 : 0.22) } : { color: now === T.WATER ? 0xb9c9bd : 0xead8ad, alpha: alpha * 0.92 });
      i += n;
    }
    const big = Math.max(1, 9 / tilePx); // kaukaa vain osa kuvista, mutta isompina
    const every = Math.ceil(big);
    for (const [t, now] of tiles) {
      const x = t % N, y = Math.floor(t / N), cx = x + 0.5, cy = y + 0.5;
      if (now === T.UNKNOWN) { // tyhjäksi pyyhitty: vinoviivat
        f.moveTo((x + 0.15) * U, (y + 0.85) * U).lineTo((x + 0.85) * U, (y + 0.15) * U).stroke({ width: Math.max(2.5, (1.5 * U) / tilePx), color: ghost ? RED : INK, alpha: alpha * 0.6 });
        continue;
      }
      if (x % every || y % every) continue;
      if (now === T.FOREST) { const { variant, scale } = treeAt(x, y); st.put(`tree.${variant}.ink`, cx, cy + TREE_FOOT, scale * big, a, 0, tint); }
      else if (now === T.MOUNTAIN) st.put(`mountain.${Math.floor(hash(x, y, 2) * 2)}.ink`, cx, cy + 0.35, 0.72 * big, a, 0, tint);
      else if (now === T.WATER && (x + y * 2) % 3 === 0) st.put('wave.1.ink', cx, cy, big, alpha * 0.9, 0, ghost ? 0xff3020 : 0xffffff);
      else if (now === T.GRASS && (x + y) % 2 === 0) st.put('tuft.0.ink', cx, cy + 0.15, 1.2 * big, alpha * 0.8, 0, ghost ? 0xff3020 : 0xffffff);
    }
    const deck = this.art.get('bridge.ink');
    for (const b of spans(terrain, tiles.filter(([, now]) => now === T.BRIDGE).map(([t]) => t), N)) st.put('bridge.ink', b.c.x, b.c.y, b.length / deck.w, a, b.angle, tint);
  }

  private arrow(from: Vec, to: Vec, color: number, edge: number, alpha: number, tilePx: number): void {
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy), size = Math.max(0.3, 6 / tilePx), end = len - Math.max(0.8, 16 / tilePx);
    if (end < size * 4) return;
    const ux = dx / len, uy = dy / len, at = (s: number, side: number): [number, number] => [(from.x + ux * s - uy * side) * U, (from.y + uy * s + ux * side) * U];
    const neck = end - size * 3.2, start = Math.min(neck, Math.max(1, 22 / tilePx));
    const pts = [at(start, size * 0.3), at(neck, size * 0.5), at(neck, size * 1.6), at(end, 0), at(neck, -size * 1.6), at(neck, -size * 0.5), at(start, -size * 0.3)].flat();
    this.lines.poly(pts).fill({ color, alpha }).stroke({ width: Math.max(2, (1.5 * U) / tilePx), color: edge, alpha: alpha * 0.85, join: 'round' });
  }
}
