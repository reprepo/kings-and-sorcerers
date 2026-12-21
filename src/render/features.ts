// Puut, vuoret, talot, kaivokset ja sillat. Yksi kerros musteelle ja toinen väreille.
// Värillinen kaivos piirretään tiedostossa buildings.ts, koska työläiset kulkevat sen edestä ja takaa.
import { Particle, ParticleContainer, Rectangle, Texture } from 'pixi.js';
import { MAP_SIZE, mapSizeOf, T, type FakeTreeView, type Season, type Vec } from '../sim/types';
import { HOUSES, MOUNTAINS, type Art, type ArtName, type Piece } from './art';
import { U } from './ground';
import type { Area, LightField } from './light';
import { hash } from './pen';

type Look = 'ink' | 'colour';

type SeasonalKind = 'tree' | 'mountain' | 'house' | 'tuft';

interface Item {
  p: Particle;
  tile: number;    // ruutu, jonka musteen mukana kuva piirtyy
  fx: number; fy: number; // kohta valokentässä ruutuina
  spot: number;    // indeksi valokentässä (-1 = laskematta)
  sx: number; sy: number;
  order: number;
  alpha: number;
  kind?: SeasonalKind;
  variant?: number;
  hidden?: boolean;
  on: boolean;     // mukana piirrettävissä
}

/** Silta tai sen osa: keskikohta, kulkusuunta, pituus ja leveys ruutuina. */
export interface Span { c: Vec; angle: number; length: number; width: number; tiles: number[] }

const at = (t: Uint8Array, x: number, y: number, n: number): number => (x < 0 || y < 0 || x >= n || y >= n ? T.UNKNOWN : t[y * n + x]);

/** Yhtenäisten siltaruutujen joukot. Suunta päätellään joesta: silta kulkee sen poikki. */
export function spans(tiles: Uint8Array, only?: readonly number[], mapSize = mapSizeOf(tiles)): Span[] {
  const N = mapSize;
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
      const k = at(tiles, x, y, N), dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > R * R || (k !== T.WATER && k !== T.BRIDGE && k !== T.ICE && !inPart.has(y * N + x))) continue;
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

/** Kultakaivoksen ruutupeite (vasen yläkulma ja sivun pituus: 2 tai 3). */
export interface MineBlock { x: number; y: number; size: number }

/** Etsii maastosta kultakaivokset (2×2 ja 3×3). Tunnetut kaivokset antavat tarkan koon myös sumun reunalla. */
export function mineBlocks(
  tiles: Uint8Array,
  mapSize = mapSizeOf(tiles),
  known?: readonly { x: number; y: number; size?: number }[],
): MineBlock[] {
  const N = mapSize;
  const left = new Set<number>(), out: MineBlock[] = [];
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === T.MINE) left.add(i);
  if (left.size === 0) return out;
  if (known) {
    for (const k of known) {
      const s = k.size ?? 2;
      let hit = false;
      for (let dy = 0; dy < s && !hit; dy++) for (let dx = 0; dx < s && !hit; dx++) {
        if (left.has((k.y + dy) * N + k.x + dx)) hit = true;
      }
      if (!hit) continue;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) left.delete((k.y + dy) * N + k.x + dx);
      out.push({ x: k.x, y: k.y, size: s });
    }
  }
  while (left.size > 0) {
    const first = left.values().next().value!;
    const comp = [first];
    left.delete(first);
    let minX = first % N, maxX = minX, minY = (first / N) | 0, maxY = minY;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k], x = i % N, y = (i / N) | 0;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (const n of [x > 0 ? i - 1 : -1, x + 1 < N ? i + 1 : -1, y > 0 ? i - N : -1, y + 1 < N ? i + N : -1]) {
        if (n >= 0 && left.has(n)) { left.delete(n); comp.push(n); }
      }
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const size = w > 2 || h > 2 ? 3 : 2;
    let best = { x: minX, y: minY }, score = -Infinity;
    const x0 = Math.max(0, maxX - size + 1), x1 = Math.min(N - size, minX);
    const y0 = Math.max(0, maxY - size + 1), y1 = Math.min(N - size, minY);
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
        let s = 0;
        for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
          const t = at(tiles, x + dx, y + dy, N);
          s += t === T.MINE ? 1 : t === T.UNKNOWN ? 0.1 : -1;
        }
        if (s > score) { score = s; best = { x, y }; }
      }
    }
    out.push({ x: best.x, y: best.y, size });
  }
  out.sort((a, b) => a.y * N + a.x - (b.y * N + b.x));
  return out;
}

/** Neliönmuotoisten rakennelmien vasemmat yläruudut. Osittain piirretty sovitetaan kohtaan, johon se mahtuu. */
export function blocks(tiles: Uint8Array, code: number, size: number, mapSize = mapSizeOf(tiles)): Vec[] {
  const N = mapSize;
  const left = new Set<number>(), out: Vec[] = [];
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === code) left.add(i);
  for (const first of left) {
    const fx = first % N, fy = (first / N) | 0;
    let best = { x: fx, y: fy }, score = -Infinity;
    for (let y = fy - size + 1; y <= fy; y++) for (let x = fx - size + 1; x <= fx; x++) {
      let s = 0;
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        const t = at(tiles, x + dx, y + dy, N);
        s += t === code ? 1 : t === T.UNKNOWN ? 0.1 : -1;
      }
      if (s > score) { score = s; best = { x, y }; }
    }
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) left.delete((best.y + dy) * N + best.x + dx);
    left.delete(first);
    out.push(best);
  }
  return out;
}

/** Näiden muutokset eivät vaikuta siltojen tai kaivosten piirtoon. */
const SIMPLE = new Set<number>([T.GRASS, T.FOREST, T.BUILDING, T.GATE]);
const iceFlip = (a: number, b: number): boolean => (a === T.WATER && b === T.ICE) || (a === T.ICE && b === T.WATER);
const SHAKE_MS = 520;
const CHUNK = 800;       // ruutuja, joiden kuvat tehdään yhdessä ruudussa vähintään
const SPLIT = 4;         // iso muutos jaetaan näin monelle ruudulle

/** Pehmeä vaihtelu, jolla havu- ja lehtimetsät jakautuvat alueiksi. */
function grove(x: number, y: number): number {
  const s = 7, ix = Math.floor(x / s), iy = Math.floor(y / s), fx = x / s - ix, fy = y / s - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, 9) * (1 - u) + hash(ix + 1, iy, 9) * u, b = hash(ix, iy + 1, 9) * (1 - u) + hash(ix + 1, iy + 1, 9) * u;
  return a * (1 - v) + b * v;
}

/** Ruutuun kasvavan puun laji ja koko. Valepuu on samaa lajia kuin oikea puu samassa ruudussa olisi. */
export function treeAt(x: number, y: number): { variant: number; scale: number } {
  const h = hash(x, y, 1), s = hash(x, y, 4), g = grove(x, y) + (h - 0.5) * 0.3;
  return { variant: g < 0.42 ? [0, 1, 5][Math.floor(s * 3)]! : g < 0.56 ? 4 : 2 + Math.floor(s * 2), scale: 0.86 + h * 0.26 };
}
/** Värillisen puun kuva vuodenajan mukaan. */
export const treeArt = (v: number, season: Season): ArtName => (season === 'summer' ? `tree.${v}.colour` : `tree.${v}.${season}`);
export const TREE_FOOT = 0.32; // puun juuri on näin paljon ruudun keskikohdan alapuolella

export class FeatureLayer {
  readonly view: ParticleContainer;
  private byTile = new Map<number, Item>();
  private special: Item[] = [];  // sillat ja kaivokset
  private fakes: Item[] = [];    // puuksi naamioidut ruutikärryt
  private fakeKey = '';
  private was: Uint8Array;
  private stumps = new Set<number>(); // ruudut, joista puu on hakattu
  private slices: Texture[][] = [];
  private all: Item[] = [];
  private near: Item[] = [];     // niistä ne, jotka ovat laskettavalla alueella
  private area: Area | null = null;
  private emptyMines = new Set<number>();
  private knownMines: readonly { x: number; y: number; size?: number }[] = [];
  private knownMineKey = '';
  private shakes = new Map<number, { born: number; dir: number }>();
  private season: Season = 'summer';
  private dirty = true;
  /** Ruudut, joiden kuvat on vielä tehtävä. Iso paljastuminen piirtyy muutamassa ruudussa, jottei peli nyi. */
  private todo = new Set<number>();
  private todoTiles: Uint8Array | null = null;
  private todoPer = 0;
  private wait = false;
  private respecial = false;            // sillat ja kaivokset on laskettava uudelleen
  private restyle: Item[] = [];         // kuvat, joiden vuodenaika on vielä vaihtamatta
  private restylePer = 0;
  private restyleWait = false;
  /** Saaristo: avomerellä aaltoja on harvemmassa, koska meren pinta piirtyy varjostimessa. */
  private sea = false;

  constructor(private art: Art, private look: Look, readonly mapSize = MAP_SIZE) {
    this.was = new Uint8Array(mapSize * mapSize).fill(T.UNKNOWN);
    const size = (mapSize + 8) * U;
    this.view = new ParticleContainer({
      texture: art.get('white').texture,
      dynamicProperties: { vertex: look === 'ink', position: false, rotation: false, uvs: false, color: true },
      boundsArea: new Rectangle(-4 * U, -4 * U, size, size),
    });
  }

  reset(): void {
    this.byTile.clear(); this.todo.clear(); this.respecial = false; this.restyle = []; this.restyleWait = false; this.special = []; this.fakes = []; this.fakeKey = ''; this.all = []; this.near = []; this.was.fill(T.UNKNOWN); this.stumps.clear(); this.emptyMines.clear(); this.knownMines = []; this.knownMineKey = ''; this.shakes.clear();
    this.season = 'summer';
    this.view.particleChildren.length = 0; this.view.update(); this.dirty = true;
  }

  /** Saaristo päälle tai pois. Vaikuttaa vasta seuraavaan päivitykseen, joten kutsutaan ennen ensimmäistä. */
  setSea(on: boolean): void { this.sea = on; }

  /** Vaihtaa puiden, vuorten, talojen ja mättäiden vuodenaikailmeen elävällä kartalla. */
  setSeason(season: Season): void {
    if (this.look !== 'colour' || season === this.season) return;
    this.season = season;
    // Kaikki kerralla nykäisisi: kuvat vaihdetaan SPLIT seuraavassa ruudussa, koska vuodenajan ruudussa maastokin muuttuu.
    // Uudet kuvat saavat heti oikean vuodenajan.
    this.restyle = this.all.slice();
    this.restylePer = Math.ceil(this.restyle.length / SPLIT);
    this.restyleWait = true;
  }

  /** Vaihtaa osan kuvista nykyiseen vuodenaikaan. */
  private restyleSome(): void {
    const winter = this.season === 'winter';
    for (const it of this.restyle.splice(-this.restylePer)) {
      if (!it.kind || it.variant === undefined) continue;
      if (it.kind === 'tuft') {
        it.hidden = winter;
        if (!it.hidden) it.p.texture = this.art.get(this.artFor('tuft', it.variant)).texture;
      } else {
        it.p.texture = this.art.get(this.artFor(it.kind, it.variant)).texture;
      }
    }
    this.dirty = true;
  }

  private artFor(kind: SeasonalKind, v: number): ArtName {
    if (this.look === 'ink') return `${kind}.${v}.ink` as ArtName;
    if (kind === 'tree') return treeArt(v, this.season);
    if (kind === 'mountain') return (this.season === 'winter' ? `mountain.${v}.winter` : `mountain.${v}.colour`) as ArtName;
    if (kind === 'house') return (this.season === 'winter' ? `house.${v}.winter` : `house.${v}.colour`) as ArtName;
    return (this.season === 'autumn' || this.season === 'spring' ? `tuft.${v}.${this.season}` : `tuft.${v}.colour`) as ArtName;
  }

  /** Ravistaa räjähdyksen säteellä olevia puita, kun katapultin kivi osuu maahan. */
  shakeTrees(at: Vec, radius: number, when: number): void {
    const N = this.mapSize;
    const x0 = Math.max(0, Math.floor(at.x - radius)), x1 = Math.min(N - 1, Math.floor(at.x + radius));
    const y0 = Math.max(0, Math.floor(at.y - radius)), y1 = Math.min(N - 1, Math.floor(at.y + radius));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * N + x;
      if (this.was[i] === T.FOREST && Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y) <= radius) {
        this.shakes.set(i, { born: when, dir: x + 0.5 >= at.x ? 1 : -1 });
      }
    }
  }

  /** Palauttaa poistuneiden puiden kuvat, jotta ne voi kaataa näkyvästi. */
  update(
    tiles: Uint8Array,
    changed: readonly number[],
    emptyMines?: ReadonlySet<number>,
    knownMines?: readonly { x: number; y: number; size?: number }[],
  ): Particle[] {
    const felled: Particle[] = [];
    const emptyChanged = emptyMines !== undefined && (emptyMines.size !== this.emptyMines.size || [...emptyMines].some((id) => !this.emptyMines.has(id)));
    if (emptyChanged) this.emptyMines = new Set(emptyMines);
    const nextKnownKey = knownMines ? knownMines.map((m) => `${m.x},${m.y},${m.size ?? 2}`).join(';') : this.knownMineKey;
    const knownChanged = knownMines !== undefined && nextKnownKey !== this.knownMineKey;
    if (knownChanged) { this.knownMines = knownMines; this.knownMineKey = nextKnownKey; }
    const minesChanged = emptyChanged || knownChanged;
    if (!changed.length && !minesChanged) return felled;
    const N = this.mapSize, redo = new Set<number>();
    let simple = !minesChanged;
    for (const i of changed) {
      const x = i % N, y = (i / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx >= 0 && y + dy >= 0 && x + dx < N && y + dy < N) redo.add((y + dy) * N + x + dx);
      }
      if ((!SIMPLE.has(this.was[i]) || !SIMPLE.has(tiles[i])) && !iceFlip(this.was[i], tiles[i])) simple = false;
      if (this.was[i] === T.FOREST && tiles[i] === T.GRASS && this.look === 'colour') {
        this.stumps.add(i);
        // Jonossa olevan ruudun puuta ei ehkä ole vielä tehty: kaatuva puu tehdään silloin tässä.
        const tree = this.todo.has(i) ? this.tree(i) : this.byTile.get(i);
        if (tree) felled.push(tree.p);
      } else if (tiles[i] !== T.GRASS) this.stumps.delete(i);
      if (tiles[i] !== T.FOREST) this.shakes.delete(i);
      this.was[i] = tiles[i];
    }
    for (const i of redo) this.todo.add(i);
    this.todoTiles = tiles;
    if (!simple) this.respecial = true;
    if (this.todo.size <= CHUNK) this.build(CHUNK);
    else if (redo.size > CHUNK) { this.todoPer = Math.max(CHUNK, Math.ceil(this.todo.size / SPLIT)); this.wait = true; } // iso aloitetaan vasta seuraavassa ruudussa
    return felled;
  }

  /** Tekee enintään n jonossa olevan ruudun kuvat. */
  private build(n: number): void {
    const tiles = this.todoTiles!, gone = new Set<Item>(), fresh: Item[] = [];
    for (const i of this.todo) {
      if (n-- <= 0) break;
      this.todo.delete(i);
      const old = this.byTile.get(i), item = this.plain(tiles, i);
      if (old) gone.add(old);
      if (item) { this.byTile.set(i, item); fresh.push(item); } else this.byTile.delete(i);
    }
    // Sillat ja kaivokset lasketaan koko kartalta, joten ne tehdään vasta, kun jono on tyhjä.
    if (!this.todo.size && this.respecial) {
      this.respecial = false;
      for (const it of this.special) gone.add(it);
      this.special = [...this.bridges(tiles), ...this.mines(tiles)];
      fresh.push(...this.special);
    }
    this.swap(gone, fresh);
  }

  /** Vihollisen puuksi naamioidut ruutikärryt. Ne ovat samassa kerroksessa ja järjestyksessä kuin oikeat puut, joten niitä ei erota: valo, vuodenaika ja peittyminen ovat samat. */
  disguise(trees: readonly FakeTreeView[]): void {
    const key = trees.map((t) => `${t.id}:${t.x},${t.y}`).join(';');
    if (key === this.fakeKey) return;
    this.fakeKey = key;
    const gone = new Set(this.fakes), N = this.mapSize;
    this.fakes = trees.map((t) => {
      const x = Math.floor(t.x), y = Math.floor(t.y), { variant, scale } = treeAt(x, y);
      const it = this.make(this.art.get(this.artFor('tree', variant)), t.x, t.y + TREE_FOOT, scale, y * N + x, t);
      it.kind = 'tree'; it.variant = variant;
      return it;
    });
    this.swap(gone, this.fakes.slice());
  }

  /** Poistaa ja lisää kuvia. */
  private swap(gone: ReadonlySet<Item>, fresh: Item[]): void {
    // Vanha lista on jo järjestyksessä: uudet lomitetaan siihen.
    fresh.sort((a, b) => a.order - b.order);
    const all: Item[] = [];
    let k = 0;
    for (const it of this.all) {
      if (gone.has(it)) continue;
      while (k < fresh.length && fresh[k].order < it.order) all.push(fresh[k++]);
      all.push(it);
    }
    while (k < fresh.length) all.push(fresh[k++]);
    this.all = all;
    this.dirty = true;
  }

  private make(piece: Piece, x: number, y: number, scale: number, tile: number, foot: Vec = { x, y }): Item {
    const k = (piece.w * U * scale) / piece.texture.width;
    const p = new Particle({ texture: piece.texture, x: x * U, y: y * U, anchorX: piece.ax, anchorY: piece.ay, scaleX: k, scaleY: k, alpha: 0 });
    return { p, tile, fx: foot.x, fy: foot.y, spot: -1, sx: k, sy: k, order: y, alpha: 0, on: false };
  }

  /** Metsäruudun puu. Se riippuu vain ruudusta. */
  private tree(i: number): Item {
    const N = this.mapSize, x = i % N, y = (i / N) | 0, jx = (hash(x, y, 2) - 0.5), jy = (hash(x, y, 3) - 0.5);
    const { variant, scale } = treeAt(x, y), centre = { x: x + 0.5, y: y + 0.5 };
    const it = this.make(this.art.get(this.artFor('tree', variant)), centre.x + jx * 0.42, centre.y + TREE_FOOT + jy * 0.3, scale, i, centre);
    it.kind = 'tree'; it.variant = variant;
    return it;
  }

  private plain(tiles: Uint8Array, i: number): Item | null {
    const N = this.mapSize, t = tiles[i], x = i % N, y = (i / N) | 0;
    const h = hash(x, y, 1), jx = (hash(x, y, 2) - 0.5), jy = (hash(x, y, 3) - 0.5), s = hash(x, y, 4);
    const name = (n: string, v: number): ArtName => `${n}.${v}.${this.look}` as ArtName;
    const centre = { x: x + 0.5, y: y + 0.5 };
    if (t === T.FOREST) return this.tree(i);
    if (t === T.MOUNTAIN) {
      let same = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = at(tiles, x + dx, y + dy, N);
        if ((dx || dy) && (k === T.MOUNTAIN || k === T.UNKNOWN)) same++;
      }
      const inner = same / 8;
      // Vuorijonon sisällä harvemmin mutta isompia huippuja.
      if (inner === 1 && (x + (y % 2)) % 2 === 1) return null;
      const size = inner === 1 ? 1.08 + h * 0.3 : 0.6 + inner * 0.3 + h * 0.12;
      const v = Math.floor(s * MOUNTAINS);
      const it = this.make(this.art.get(this.artFor('mountain', v)), centre.x + jx * 0.4, centre.y + 0.4 + jy * 0.3, size, i, centre);
      it.kind = 'mountain'; it.variant = v;
      return it;
    }
    if (t === T.VILLAGE) {
      const v = h < 0.16 ? 3 : Math.floor(s * (HOUSES - 1));
      const it = this.make(this.art.get(this.artFor('house', v)), centre.x, centre.y + 0.3, 1, i, centre);
      it.kind = 'house'; it.variant = v;
      return it;
    }
    if (t === T.GRASS && this.stumps.has(i)) return this.make(this.art.get('stump.colour'), centre.x + jx * 0.42, centre.y + 0.2 + jy * 0.3, 0.9 + h * 0.25, i, centre);
    if (t === T.GRASS && h < 0.085) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = at(tiles, x + dx, y + dy, N);
        if (k === T.WATER || k === T.BRIDGE || k === T.ICE) return null;
      }
      const v = Math.floor(s * 3);
      const it = this.make(this.art.get(this.artFor('tuft', v)), centre.x + jx * 0.8, centre.y + jy * 0.8, 0.8 + s * 0.4, i, centre);
      it.kind = 'tuft'; it.variant = v;
      it.hidden = this.look === 'colour' && this.season === 'winter';
      return it;
    }
    if (t === T.WATER && h < (this.sea ? 0.075 : 0.2)) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = at(tiles, x + dx, y + dy, N);
        if (k !== T.WATER && k !== T.UNKNOWN) return null;
      }
      return this.make(this.art.get(name('wave', Math.floor(s * 2))), centre.x + jx * 0.5, centre.y + jy * 0.5, 0.8 + s * 0.4, i, centre);
    }
    return null;
  }

  /** Silta piirretään viipaleina, jotta valon raja voi kulkea sen yli. */
  private bridges(tiles: Uint8Array): Item[] {
    const N = this.mapSize, piece = this.art.get(`bridge.${this.look}`), out: Item[] = [];
    for (const b of spans(tiles, undefined, N)) {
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
        out.push({ p, tile, fx: x, fy: y, spot: -1, sx, sy, order: -1000 + i, alpha: 0, on: false });
      }
    }
    return out;
  }

  private mines(tiles: Uint8Array): Item[] {
    if (this.look === 'colour') return [];
    const N = this.mapSize;
    return mineBlocks(tiles, N, this.knownMines).map((m) => {
      const c = { x: m.x + m.size / 2, y: m.y + m.size / 2 };
      let tile = m.y * N + m.x;
      for (let dy = 0; dy < m.size; dy++) {
        let found = false;
        for (let dx = 0; dx < m.size; dx++) {
          const i = (m.y + dy) * N + m.x + dx;
          if (tiles[i] === T.MINE) { tile = i; found = true; break; }
        }
        if (found) break;
      }
      const art = this.emptyMines.has(m.y * N + m.x) ? 'mineEmpty.ink' : 'mine.ink';
      const item = this.make(this.art.get(art), c.x, c.y, m.size / 2, tile, c);
      item.order = c.y + 0.9;
      return item;
    });
  }

  /**
   * Päivittää läpinäkyvyyden: muste näkyy valojen ulkopuolella, väri niiden sisällä. Kartalla voi olla kymmeniä tuhansia kuvia,
   * joten vain alueella area olevat lasketaan, ja piirrettäväksi annetaan niistä vain näkyvät ja kohta näkyviin tulevat.
   */
  frame(light: LightField, lightChanged: boolean, ink: Float32Array | null, inkMoving: boolean, now: number, area: Area): void {
    if (this.wait) this.wait = false; else if (this.todo.size) this.build(this.todoPer);
    if (this.restyleWait) this.restyleWait = false; else if (this.restyle.length) this.restyleSome();
    let renew = this.dirty || area !== this.area;
    if (lightChanged || inkMoving || renew) {
      const colour = this.look === 'colour';
      if (renew) {
        this.dirty = false; this.area = area;
        this.near = this.all.filter((it) => it.fx >= area.x0 && it.fx <= area.x1 && it.fy >= area.y0 && it.fy <= area.y1);
      }
      for (const it of this.near) {
        if (it.spot < 0) it.spot = light.index(it.fx, it.fy);
        const l = Math.max(0, Math.min(1, light.v[it.spot] / 0.45 + 0.35));
        let a = it.hidden ? 0 : colour ? l : 1 - l;
        if (ink) {
          const t = ink[it.tile];
          if (t < 1 || it.p.scaleX !== it.sx) {
            const pop = t <= 0 ? 0 : 1 - (1 - t) ** 3;
            it.p.scaleX = it.sx * (0.55 + 0.45 * pop); it.p.scaleY = it.sy * (0.55 + 0.45 * pop);
          }
          a *= Math.min(1, t * 1.6);
        }
        if (a !== it.alpha) { it.alpha = a; it.p.alpha = a; }
        if (a > 0 && !it.on) renew = true;
      }
      if (renew) {
        // Vajaan ruudun päässä valon reunasta olevat otetaan mukaan jo nyt, jottei listaa tarvitse uusia joka kuvassa.
        const list: Particle[] = [];
        for (const it of this.near) {
          it.on = it.alpha > 0 || (!it.hidden && (colour ? light.v[it.spot] > -0.9 : light.v[it.spot] < 1.1));
          if (it.on) list.push(it.p);
        }
        this.view.particleChildren = list;
        this.view.update();
      }
    }
    if (this.shakes.size > 0) {
      let moved = false;
      for (const [tile, s] of this.shakes) {
        if (now < s.born) continue;
        const t = (now - s.born) / SHAKE_MS, it = this.byTile.get(tile);
        if (!it || t >= 1) {
          if (it) { it.p.rotation = 0; moved = true; }
          this.shakes.delete(tile);
        } else {
          it.p.rotation = s.dir * Math.sin(t * Math.PI * 5) * (1 - t) ** 1.3 * 0.24;
          moved = true;
        }
      }
      if (moved) this.view.update();
    }
  }

  destroy(): void {
    this.view.removeFromParent();
    this.view.destroy();
    for (const s of this.slices) if (s) for (const t of s) t.destroy();
  }
}
