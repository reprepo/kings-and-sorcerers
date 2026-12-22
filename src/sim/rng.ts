/** Siemenellinen satunnaisluku. Pelin säännöissä ei käytetä Math.randomia. */
export class Rng {
  private s: number;
  constructor(seed: string) {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    this.s = h >>> 0;
  }
  /** [0, 1) */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  /** Kokonaisluku väliltä a..b, molemmat mukana. */
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
  pick<X>(xs: readonly X[]): X { return xs[this.int(0, xs.length - 1)]; }
  /** Sisäinen tila tarkistussummaa varten (server/journal.ts: toistettu ottelu on sama). */
  get state(): number { return this.s; }
}
