// Valokenttä: kuinka monta ruutua piste on lähimmän valon reunan sisäpuolella.
import { BufferImageSource } from 'pixi.js';
import { MAP_SIZE, type GameView } from '../sim/types';

const S = 2;                   // näytteitä ruutua kohti
const N = MAP_SIZE * S;
const LIM = 2;                 // kenttä rajataan välille -LIM..LIM

export class LightField {
  readonly v = new Float32Array(N * N);
  private bytes = new Uint8Array(N * N);
  readonly texture = new BufferImageSource({
    resource: this.bytes, width: N, height: N, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
  });
  private key = '';
  version = 0;

  clear(): void { this.key = ''; }

  /** Palauttaa true, jos jokin muuttui. alpha = väli edellisestä askeleesta nykyiseen. */
  update(lights: GameView['lights'], alpha: number, all: boolean): boolean {
    let key = all ? 'all' : '';
    if (!all) for (const l of lights) key += `${(l.px + (l.x - l.px) * alpha).toFixed(2)},${(l.py + (l.y - l.py) * alpha).toFixed(2)},${l.r};`;
    if (key === this.key) return false;
    this.key = key;
    this.version++;
    const v = this.v;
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

  static index(x: number, y: number): number {
    const c = (t: number): number => Math.max(0, Math.min(N - 1, Math.floor(t * S)));
    return c(y) * N + c(x);
  }

  at(x: number, y: number): number { return this.v[LightField.index(x, y)]; }
  destroy(): void { this.texture.destroy(); }
}
