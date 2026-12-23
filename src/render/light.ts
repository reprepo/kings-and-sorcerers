// Valokenttä: kuinka monta ruutua piste on lähimmän valon reunan sisäpuolella.
import { BufferImageSource } from 'pixi.js';
import { MAP_SIZE, type GameView } from '../sim/types';
import { coveringLights, type Disc } from './light-cover';

const S = 2;                   // näytteitä ruutua kohti
const LIM = 2;                 // kenttä rajataan välille -LIM..LIM

/** Alue kartan ruutuina. */
export interface Area { x0: number; y0: number; x1: number; y1: number }

export class LightField {
  private readonly n: number;
  readonly v: Float32Array;
  private bytes: Uint8Array;
  readonly texture: BufferImageSource;
  /** Viimeksi lasketut valot: x, y ja säde sadasosaruutuina. */
  private last = new Int32Array(0);
  private state: 'none' | 'all' | 'lights' = 'none';
  /** Näytteet, joihin kenttä on laskettu. Muualla at() laskee arvon suoraan valoista. */
  private box = { x0: 0, y0: 0, x1: -1, y1: -1 };
  /** Joka rivin kirkas jakso kenttää laskettaessa. */
  private from: Int32Array;
  private to: Int32Array;
  version = 0;

  constructor(readonly mapSize = MAP_SIZE) {
    this.n = mapSize * S;
    this.v = new Float32Array(this.n * this.n);
    this.from = new Int32Array(this.n); this.to = new Int32Array(this.n);
    this.bytes = new Uint8Array(this.n * this.n);
    this.texture = new BufferImageSource({
      resource: this.bytes, width: this.n, height: this.n, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
  }

  clear(): void { this.state = 'none'; }

  /** Palauttaa true, jos jokin muuttui. alpha = väli edellisestä askeleesta nykyiseen. area = kenttä lasketaan vain tälle alueelle. */
  update(lights: GameView['lights'], alpha: number, all: boolean, area?: Area): boolean {
    const N = this.n, v = this.v;
    const box = all || !area ? { x0: 0, y0: 0, x1: N - 1, y1: N - 1 }
      : { x0: Math.max(0, Math.floor(area.x0 * S)), y0: Math.max(0, Math.floor(area.y0 * S)), x1: Math.min(N - 1, Math.ceil(area.x1 * S)), y1: Math.min(N - 1, Math.ceil(area.y1 * S)) };
    const was = this.box, state = all ? 'all' : 'lights';
    let same = this.state === state && box.x0 === was.x0 && box.y0 === was.y0 && box.x1 === was.x1 && box.y1 === was.y1;
    const discs = all ? [] : coveringLights(lights, alpha);
    if (!all) {
      if (this.last.length !== discs.length * 3) { this.last = new Int32Array(discs.length * 3); same = false; }
      const last = this.last;
      for (let i = 0, k = 0; i < discs.length; i++) {
        const l = discs[i], x = Math.round(l.x * 100), y = Math.round(l.y * 100), r = Math.round(l.r * 100);
        if (last[k] !== x || last[k + 1] !== y || last[k + 2] !== r) { last[k] = x; last[k + 1] = y; last[k + 2] = r; same = false; }
        k += 3;
      }
    }
    if (same) return false;
    const full = this.state !== 'lights'; // muuten edellisen alueen ulkopuoli on jo tyhjä
    this.state = state; this.box = box; this.discs = discs;
    this.version++;
    const b = this.bytes;
    if (all) { v.fill(LIM); b.fill(255); this.texture.update(); return true; }
    if (full) { v.fill(-LIM); b.fill(0); } else for (let j = was.y0; j <= was.y1; j++) { v.fill(-LIM, j * N + was.x0, j * N + was.x1 + 1); b.fill(0, j * N + was.x0, j * N + was.x1 + 1); }
    const { from, to } = this;
    from.fill(0); to.fill(-1);
    for (const l of discs) {
      const x = l.x * S - 0.5, y = l.y * S - 0.5;
      const r = l.r * S, reach = r + LIM * S, core = r - LIM * S;
      const y1 = Math.min(box.y1, Math.floor(y + reach)), x0 = Math.max(box.x0, Math.ceil(x - reach)), x1 = Math.min(box.x1, Math.floor(x + reach));
      for (let j = Math.max(box.y0, Math.ceil(y - reach)); j <= y1; j++) {
        // Armeijan valot ovat päällekkäin: rivin jo kirkas jakso hypätään yli.
        const a = from[j], z = to[j];
        if (a <= x0 && z >= x1) continue;
        const dy = (j - y) * (j - y), row = j * N;
        for (let i = x0; i <= x1; i++) {
          if (i >= a && i <= z) { i = z; continue; }
          const old = v[row + i];
          if (old >= LIM) continue; // jo kirkas
          const d2 = (i - x) * (i - x) + dy, need = r - old * S;
          if (need > 0 && d2 < need * need) v[row + i] = (r - Math.sqrt(d2)) / S;
        }
        if (core <= 0 || dy >= core * core) continue;
        const h = Math.sqrt(core * core - dy) - 0.01, c0 = Math.max(x0, Math.ceil(x - h)), c1 = Math.min(x1, Math.floor(x + h)); // vara: pyöristys ei saa jättää aukkoa
        if (c0 > c1) continue;
        if (c0 <= z + 1 && c1 >= a - 1) { from[j] = Math.min(a, c0); to[j] = Math.max(z, c1); } else if (c1 - c0 > z - a) { from[j] = c0; to[j] = c1; }
      }
    }
    const k = 255 / (2 * LIM);
    for (let j = box.y0; j <= box.y1; j++) for (let i = j * N + box.x0, end = j * N + box.x1; i <= end; i++) b[i] = (Math.min(LIM, v[i]) + LIM) * k + 0.5;
    this.texture.update();
    return true;
  }
  private discs: readonly Disc[] = [];

  index(x: number, y: number): number {
    const N = this.n;
    const c = (t: number): number => Math.max(0, Math.min(N - 1, Math.floor(t * S)));
    return c(y) * N + c(x);
  }

  at(x: number, y: number): number {
    const i = this.index(x, y), b = this.box, sx = i % this.n, sy = (i / this.n) | 0;
    if (sx >= b.x0 && sx <= b.x1 && sy >= b.y0 && sy <= b.y1) return this.v[i];
    let best = -LIM;
    for (const l of this.discs) { // sama lasku kuin kentässä
      if (best >= LIM) break;
      const dx = sx - (l.x * S - 0.5), dy = sy - (l.y * S - 0.5), r = l.r * S, need = r - best * S;
      if (need > 0 && dx * dx + dy * dy < need * need) best = (r - Math.sqrt(dx * dx + dy * dy)) / S;
    }
    return best;
  }
  destroy(): void { this.texture.destroy(); }
}
