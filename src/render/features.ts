// Puut, vuoret, talot, linnat ja sillat. Yksi kerros musteelle ja toinen väreille.
import { Particle, ParticleContainer, Rectangle, Texture } from 'pixi.js';
import { MAP_SIZE, T, type Vec } from '../sim/types';
import { HOUSES, MOUNTAINS, type Art, type ArtName, type Piece } from './art';
import { U } from './ground';
import { LightField } from './light';
import { hash } from './pen';

const N = MAP_SIZE;
type Look = 'ink' | 'colour';

interface Item {
  p: Particle;
  tile: number;    // ruutu, jonka musteen mukana kuva piirtyy
  spot: number;    // kohta valokentässä
  sx: number; sy: number;
  order: number;
  alpha: number;
}

/** Silta tai sen osa: keskikohta, kulkusuunta, pituus ja leveys ruutuina. */
export interface Span { c: Vec; angle: number; length: number; width: number; tiles: number[] }

const at = (t: Uint8Array, x: number, y: number): number => (x < 0 || y < 0 || x >= N || y >= N ? T.UNKNOWN : t[y * N + x]);

/** Yhtenäisten siltaruutujen joukot. Suunta päätellään joesta: silta kulkee sen poikki. */
export function spans(tiles: Uint8Array, only?: readonly number[]): Span[] {
  const todo = new Set<number>(only ?? []), out: Span[] = [];
  if (!only) for (let i = 0; i < tiles.length; i++) if (tiles[i] === T.BRIDGE) todo.add(i);
  for (const first of todo) {
    const part = [first];
    todo.delete(first);
    for (let k = 0; k < part.length; k++) {
      const x = part[k] % N, y = (part[k] / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * N + x + dx;
        if (x + dx >= 0 && x + dx < N && todo.delete(j)) part.push(j);
      }
    }
    let cx = 0, cy = 0;
    for (const i of part) { cx += i % N + 0.5; cy += ((i / N) | 0) + 0.5; }
    cx /= part.length; cy /= part.length;
    // Veden pääakseli lähiympäristössä = joen suunta.
    const R = 6, inPart = new Set(part);
    let mx = 0, my = 0, n = 0, xx = 0, xy = 0, yy = 0;
    const pts: Vec[] = [];
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const k = at(tiles, x, y), dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > R * R || (k !== T.WATER && k !== T.BRIDGE && !inPart.has(y * N + x))) continue;
      pts.push({ x: dx, y: dy }); mx += dx; my += dy; n++;
    }
    mx /= n; my /= n;
    for (const p of pts) { xx += (p.x - mx) ** 2; yy += (p.y - my) ** 2; xy += (p.x - mx) * (p.y - my); }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy) + Math.PI / 2;
    const ux = Math.cos(angle), uy = Math.sin(angle);
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const i of part) {
      const dx = i % N + 0.5 - cx, dy = ((i / N) | 0) + 0.5 - cy;
      const a = dx * ux + dy * uy, b = -dx * uy + dy * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
    out.push({
      c: { x: cx + am * ux - bm * uy, y: cy + am * uy + bm * ux },
      angle: Math.abs(angle) > Math.PI / 2 + 0.01 ? angle - Math.PI * Math.sign(angle) : angle,
      length: a1 - a0 + 1.7, width: Math.max(1.5, b1 - b0 + 1), tiles: part,
    });
  }
  return out;
}

/** Linnojen keskiruudut. Osittain piirretty linna sovitetaan kohtaan, johon se mahtuu. */
export function keeps(tiles: Uint8Array): { x: number; y: number }[] {
  const left = new Set<number>(), out: { x: number; y: number }[] = [];
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === T.KEEP) left.add(i);
  while (left.size) {
    const [first] = left;
    const fx = first % N, fy = (first / N) | 0;
    let best = { x: fx, y: fy }, score = -1;
    for (let y = fy - 1; y <= fy + 1; y++) for (let x = fx - 1; x <= fx + 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const t = at(tiles, x + dx, y + dy);
        s += t === T.KEEP ? 1 : t === T.UNKNOWN ? 0.1 : -1;
      }
      if (s > score) { score = s; best = { x, y }; }
    }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) left.delete((best.y + dy) * N + best.x + dx);
    left.delete(first);
    out.push(best);
  }
  return out;
}

/** Pehmeä vaihtelu, jolla havu- ja lehtimetsät jakautuvat alueiksi. */
function grove(x: number, y: number): number {
  const s = 7, ix = Math.floor(x / s), iy = Math.floor(y / s), fx = x / s - ix, fy = y / s - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, 9) * (1 - u) + hash(ix + 1, iy, 9) * u, b = hash(ix, iy + 1, 9) * (1 - u) + hash(ix + 1, iy + 1, 9) * u;
  return a * (1 - v) + b * v;
}

export class FeatureLayer {
  readonly view: ParticleContainer;
  private byTile = new Map<number, Item>();
  private special: Item[] = [];  // sillat ja linnat
  private slices: Texture[][] = [];
  private all: Item[] = [];
  private dirty = true;

  constructor(private art: Art, private look: Look) {
    const size = (N + 8) * U;
    this.view = new ParticleContainer({
      texture: art.get('white').texture,
      dynamicProperties: { vertex: look === 'ink', position: false, rotation: false, uvs: false, color: true },
      boundsArea: new Rectangle(-4 * U, -4 * U, size, size),
    });
  }

  reset(): void {
    this.byTile.clear(); this.special = []; this.all = [];
    this.view.particleChildren.length = 0; this.view.update(); this.dirty = true;
  }

  update(tiles: Uint8Array, changed: readonly number[], base: Vec): void {
    if (!changed.length) return;
    const redo = new Set<number>();
    for (const i of changed) {
      const x = i % N, y = (i / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx >= 0 && y + dy >= 0 && x + dx < N && y + dy < N) redo.add((y + dy) * N + x + dx);
      }
    }
    for (const i of redo) {
      const item = this.plain(tiles, i);
      if (item) this.byTile.set(i, item); else this.byTile.delete(i);
    }
    this.special = [...this.bridges(tiles), ...this.castles(tiles, base)];
    this.all = [...this.byTile.values(), ...this.special].sort((a, b) => a.order - b.order);
    this.view.particleChildren = this.all.map((i) => i.p);
    this.view.update();
    this.dirty = true;
  }

  private make(piece: Piece, x: number, y: number, scale: number, tile: number, foot: Vec = { x, y }): Item {
    const k = (piece.w * U * scale) / piece.texture.width;
    const p = new Particle({ texture: piece.texture, x: x * U, y: y * U, anchorX: piece.ax, anchorY: piece.ay, scaleX: k, scaleY: k, alpha: 0 });
    return { p, tile, spot: LightField.index(foot.x, foot.y), sx: k, sy: k, order: y, alpha: 0 };
  }

  private plain(tiles: Uint8Array, i: number): Item | null {
    const t = tiles[i], x = i % N, y = (i / N) | 0;
    const h = hash(x, y, 1), jx = (hash(x, y, 2) - 0.5), jy = (hash(x, y, 3) - 0.5), s = hash(x, y, 4);
    const name = (n: string, v: number): ArtName => `${n}.${v}.${this.look}` as ArtName;
    const centre = { x: x + 0.5, y: y + 0.5 };
    if (t === T.FOREST) {
      const g = grove(x, y) + (h - 0.5) * 0.3;
      const v = g < 0.42 ? [0, 1, 5][Math.floor(s * 3)] : g < 0.56 ? 4 : 2 + Math.floor(s * 2);
      return this.make(this.art.get(name('tree', v)), centre.x + jx * 0.42, centre.y + 0.32 + jy * 0.3, 0.86 + h * 0.26, i, centre);
    }
    if (t === T.MOUNTAIN) {
      let same = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = at(tiles, x + dx, y + dy);
        if ((dx || dy) && (k === T.MOUNTAIN || k === T.UNKNOWN)) same++;
      }
      const inner = same / 8;
      // Vuorijonon sisällä harvemmin mutta isompia huippuja.
      if (inner === 1 && (x + (y % 2)) % 2 === 1) return null;
      const size = inner === 1 ? 1.08 + h * 0.3 : 0.6 + inner * 0.3 + h * 0.12;
      return this.make(this.art.get(name('mountain', Math.floor(s * MOUNTAINS))), centre.x + jx * 0.4, centre.y + 0.4 + jy * 0.3, size, i, centre);
    }
    if (t === T.VILLAGE) {
      const v = h < 0.16 ? 3 : Math.floor(s * (HOUSES - 1));
      return this.make(this.art.get(name('house', v)), centre.x, centre.y + 0.3, 1, i, centre);
    }
    if (t === T.GRASS && h < 0.085) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = at(tiles, x + dx, y + dy);
        if (k === T.WATER || k === T.BRIDGE || k === T.KEEP) return null;
      }
      return this.make(this.art.get(name('tuft', Math.floor(s * 3))), centre.x + jx * 0.8, centre.y + jy * 0.8, 0.8 + s * 0.4, i, centre);
    }
    if (t === T.WATER && h < 0.2) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = at(tiles, x + dx, y + dy);
        if (k !== T.WATER && k !== T.UNKNOWN) return null;
      }
      return this.make(this.art.get(name('wave', Math.floor(s * 2))), centre.x + jx * 0.5, centre.y + jy * 0.5, 0.8 + s * 0.4, i, centre);
    }
    return null;
  }

  /** Silta piirretään viipaleina, jotta valon raja voi kulkea sen yli. */
  private bridges(tiles: Uint8Array): Item[] {
    const piece = this.art.get(`bridge.${this.look}`), out: Item[] = [];
    for (const b of spans(tiles)) {
      const n = Math.max(2, Math.round(b.length / 0.6));
      const cut = this.slices[n] ??= Array.from({ length: n }, (_, i) => {
        const f = piece.texture.frame, w = f.width / n;
        return new Texture({ source: piece.texture.source, frame: new Rectangle(f.x + i * w, f.y, w, f.height) });
      });
      const ux = Math.cos(b.angle), uy = Math.sin(b.angle), step = b.length / n;
      for (let i = 0; i < n; i++) {
        const a = (i + 0.5) * step - b.length / 2;
        const x = b.c.x + ux * a, y = b.c.y + uy * a;
        const sx = (step * U) / cut[i].width * 1.015, sy = (b.width * 1.38 * U) / cut[i].height;
        let tile = b.tiles[0], best = Infinity;
        for (const j of b.tiles) { const d = Math.hypot(j % N + 0.5 - x, ((j / N) | 0) + 0.5 - y); if (d < best) { best = d; tile = j; } }
        const p = new Particle({ texture: cut[i], x: x * U, y: y * U, anchorX: 0.5, anchorY: 0.5, scaleX: sx, scaleY: sy, rotation: b.angle, alpha: 0 });
        out.push({ p, tile, spot: LightField.index(x, y), sx, sy, order: -1000 + i, alpha: 0 });
      }
    }
    return out;
  }

  private castles(tiles: Uint8Array, base: Vec): Item[] {
    return keeps(tiles).map((k) => {
      const c = { x: k.x + 0.5, y: k.y + 0.5 };
      const own = Math.hypot(c.x - base.x, c.y - base.y) < 2.5;
      const item = this.make(this.art.get(`keep.${own ? 'own' : 'enemy'}.${this.look}`), c.x, c.y, 1, k.y * N + k.x, c);
      item.order = c.y + 1.3;
      return item;
    });
  }

  /** Päivittää läpinäkyvyyden: muste näkyy valojen ulkopuolella, väri niiden sisällä. */
  frame(light: LightField, lightChanged: boolean, ink: Float32Array | null, inkMoving: boolean): void {
    if (!lightChanged && !inkMoving && !this.dirty) return;
    this.dirty = false;
    const colour = this.look === 'colour';
    for (const it of this.all) {
      const l = Math.max(0, Math.min(1, light.v[it.spot] / 0.45 + 0.35));
      let a = colour ? l : 1 - l;
      if (ink) {
        const t = ink[it.tile];
        if (t < 1 || it.p.scaleX !== it.sx) {
          const pop = t <= 0 ? 0 : 1 - (1 - t) ** 3;
          it.p.scaleX = it.sx * (0.55 + 0.45 * pop); it.p.scaleY = it.sy * (0.55 + 0.45 * pop);
        }
        a *= Math.min(1, t * 1.6);
      }
      if (a !== it.alpha) { it.alpha = a; it.p.alpha = a; }
    }
  }

  destroy(): void {
    this.view.destroy();
    for (const s of this.slices) if (s) for (const t of s) t.destroy();
  }
}
