// Alas ammutun viestikyyhkyn kirje maassa: lepattava pergamentti ja rengas, joka kutistuu kirjeen hävitessä.
import { Container, Graphics } from 'pixi.js';
import { PIGEON } from '../sim/data';
import { TPS, type FallenLetterView } from '../sim/types';
import type { Art } from './art';
import { U } from './ground';
import { Stamps } from './stamps';

export class LetterDrops {
  readonly view = new Container();
  private rings = new Graphics();
  private scrolls: Stamps;
  private drawn = false;

  constructor(art: Art) {
    const marks = new Container();
    this.scrolls = new Stamps(art, marks);
    this.view.addChild(this.rings, marks);
  }

  frame(letters: readonly FallenLetterView[], tilePx: number, now: number, inView: (x: number, y: number) => boolean): void {
    if (letters.length === 0 && !this.drawn) return;
    this.drawn = letters.length > 0;
    const g = this.rings, px = U / tilePx, size = Math.max(1.5, 30 / tilePx);
    g.clear();
    this.scrolls.begin();
    for (const l of letters) {
      if (!inView(l.x, l.y)) continue;
      const left = Math.max(0, Math.min(1, l.left / (PIGEON.letterSeconds * TPS))), x = l.x * U, y = l.y * U, r = size * 0.62 * U;
      g.circle(x, y, r).fill({ color: 0xfbf1d2, alpha: 0.28 }).stroke({ width: Math.max(1.5, 1.5 * px), color: 0x2d1c0f, alpha: 0.35 });
      g.moveTo(x, y - r).arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2).stroke({ width: Math.max(3, 3 * px), color: 0x96200f, alpha: 0.9 });
      this.scrolls.put('badge.scroll', l.x, l.y - 0.04 * Math.abs(Math.sin(now / 260)), size, 1, 0.14 * Math.sin(now / 300 + l.id));
    }
    this.scrolls.end();
  }
}
