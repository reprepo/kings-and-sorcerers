// Nopea vastaus kysymykseen "onko paikka valossa", kun samoja valoja kysytään satoja kertoja askeleessa.
// Kartta jaetaan karkeisiin soluihin: kokonaan pimeä ja kokonaan yhden valon sisällä oleva solu ratkeavat heti, ja
// vain valon reunalla olevat tarkistetaan valo kerrallaan. Vastaus on aina täsmälleen sama kuin käymällä kaikki valot läpi.
import type { Vec } from './types';

interface Disc { x: number; y: number; r: number }
const CELL = 4, DARK = 0, EDGE = 1, LIT = 2;
const SLOP = 1e-6; // pyöristysvara: epäselvä solu on reunaa

export class LitGrid {
  private cells = new Uint8Array(0);
  private side = 0;
  private size = 0;
  private lights: readonly Disc[] = [];
  /** Viimeksi osunut valo: vierekkäiset kysymykset osuvat usein samaan. */
  private last = 0;

  reset(lights: readonly Disc[], mapSize: number): this {
    const side = Math.ceil(mapSize / CELL);
    if (side !== this.side) { this.side = side; this.cells = new Uint8Array(side * side); } else this.cells.fill(DARK);
    this.size = mapSize;
    this.lights = lights;
    this.last = 0;
    const cells = this.cells;
    for (let i = 0; i < lights.length; i++) {
      const { x, y, r } = lights[i]!, reach = r + SLOP, sure = Math.max(0, r - SLOP);
      const x0 = Math.max(0, Math.floor((x - reach) / CELL)), x1 = Math.min(side - 1, Math.floor((x + reach) / CELL));
      const y0 = Math.max(0, Math.floor((y - reach) / CELL)), y1 = Math.min(side - 1, Math.floor((y + reach) / CELL));
      for (let cy = y0; cy <= y1; cy++) {
        const top = cy * CELL - y, bottom = top + CELL, nearY = top > 0 ? top : bottom < 0 ? bottom : 0, farY = Math.max(-top, bottom);
        for (let cx = x0; cx <= x1; cx++) {
          const c = cy * side + cx;
          if (cells[c] === LIT) continue;
          const left = cx * CELL - x, right = left + CELL, nearX = left > 0 ? left : right < 0 ? right : 0, farX = Math.max(-left, right);
          if (farX * farX + farY * farY < sure * sure) cells[c] = LIT;
          else if (nearX * nearX + nearY * nearY <= reach * reach) cells[c] = EDGE;
        }
      }
    }
    return this;
  }

  /** Onko piste jonkin valon sisällä. */
  point(p: Vec): boolean {
    const { x, y } = p;
    if (x >= 0 && y >= 0 && x < this.size && y < this.size) {
      const c = this.cells[Math.floor(y / CELL) * this.side + Math.floor(x / CELL)];
      if (c !== EDGE) return c === LIT;
    }
    const lights = this.lights, n = lights.length;
    if (this.last < n && inside(lights[this.last]!, x, y)) return true;
    for (let i = 0; i < n; i++) if (inside(lights[i]!, x, y)) { this.last = i; return true; }
    return false;
  }

  /** Ulottuuko jokin valo neliöön (rakennus tai kaivos). */
  rect(o: { x: number; y: number; size: number }): boolean {
    if (o.x >= 0 && o.y >= 0 && o.x + o.size <= this.size && o.y + o.size <= this.size) {
      let edge = false;
      const x1 = Math.min(this.side - 1, Math.floor((o.x + o.size) / CELL)), y1 = Math.min(this.side - 1, Math.floor((o.y + o.size) / CELL));
      const x0 = Math.max(0, Math.ceil(o.x / CELL) - 1), y0 = Math.max(0, Math.ceil(o.y / CELL) - 1); // myös reunaansa koskettavat solut
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const c = this.cells[y * this.side + x];
        if (c === LIT) return true;
        if (c === EDGE) edge = true;
      }
      if (!edge) return false;
    }
    const right = o.x + o.size, bottom = o.y + o.size;
    for (const l of this.lights) {
      const dx = l.x - Math.max(o.x, Math.min(right, l.x)), dy = l.y - Math.max(o.y, Math.min(bottom, l.y));
      if (Math.sqrt(dx * dx + dy * dy) <= l.r) return true;
    }
    return false;
  }
}

const inside = (l: Disc, x: number, y: number): boolean => { const dx = l.x - x, dy = l.y - y; return dx * dx + dy * dy <= l.r * l.r; };
