// Valokenttä: kuinka monta ruutua piste on lähimmän valon reunan sisäpuolella.
import { BufferImageSource } from 'pixi.js';
import { MAP_SIZE, type GameView } from '../sim/types';

const S = 2;                   // näytteitä ruutua kohti
const LIM = 2;                 // kenttä rajataan välille -LIM..LIM

export class LightField {
  private readonly n: number;
  readonly v: Float32Array;
  private bytes: Uint8Array;
  readonly texture: BufferImageSource;
  private key = '';
  version = 0;

  constructor(readonly mapSize = MAP_SIZE) {
    this.n = mapSize * S;
    this.v = new Float32Array(this.n * this.n);
    this.bytes = new Uint8Array(this.n * this.n);
    this.texture = new BufferImageSource({
      resource: this.bytes, width: this.n, height: this.n, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
  }

  clear(): void { this.key = ''; }

  /** Palauttaa true, jos jokin muuttui. alpha = väli edellisestä askeleesta nykyiseen. */
  update(lights: GameView['lights'], alpha: number, all: boolean): boolean {
    let key = all ? 'all' : '';
    if (!all) for (const l of lights) key += `${(l.px + (l.x - l.px) * alpha).toFixed(2)},${(l.py + (l.y - l.py) * alpha).toFixed(2)},${l.r};`;
    if (key === this.key) return false;
    this.key = key;
    this.version++;
    const v = this.v, N = this.n;
    v.fill(all ? LIM : -LIM);
    if (!all) for (const l of lights) {
      const x = (l.px + (l.x - l.px) * alpha) * S - 0.5, y = (l.py + (l.y - l.py) * alpha) * S - 0.5;
      const r = l.r * S, reach = r + LIM * S;
      const y1 = Math.min(N - 1, Math.floor(y + reach)), x1 = Math.min(N - 1, Math.floor(x + reach));
      for (let j = Math.max(0, Math.ceil(y - reach)); j <= y1; j++) {
        const dy = (j - y) * (j - y), row = j * N;
        for (let i = Math.max(0, Math.ceil(x - reach)); i <= x1; i++) {
          const old = v[row + i];
          if (old >= LIM) continue; // jo kirkas
          const d2 = (i - x) * (i - x) + dy, need = r - old * S;
          if (need > 0 && d2 < need * need) v[row + i] = (r - Math.sqrt(d2)) / S;
        }
      }
    }
    const b = this.bytes, k = 255 / (2 * LIM);
    for (let i = 0; i < v.length; i++) b[i] = (Math.min(LIM, v[i]) + LIM) * k + 0.5;
    this.texture.update();
    return true;
  }

  index(x: number, y: number): number {
    const N = this.n;
    const c = (t: number): number => Math.max(0, Math.min(N - 1, Math.floor(t * S)));
    return c(y) * N + c(x);
  }

  at(x: number, y: number): number { return this.v[this.index(x, y)]; }
  destroy(): void { this.texture.destroy(); }
}
