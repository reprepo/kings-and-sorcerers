// Käsin piirretyn näköinen kynä canvasille: huojuvat viivat, joiden paksuus vaihtelee.

export type Pt = readonly [number, number];
export type Ctx = CanvasRenderingContext2D;

/** Pelin tavallinen tekstifontti kartan teksteissä: sama kuin tyylien --teksti (ui/style.css). */
export const TEXT_FONT = "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, 'Liberation Serif', 'DejaVu Serif', serif";

/** Uusi piirtoalusta. Piirretään heti suorittimella: muuten työ kasautuu näytönohjaimelle. Säikeessä ei ole DOMia. */
export function newCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const el = typeof document === 'undefined' ? new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement : document.createElement('canvas');
  el.width = w; el.height = h;
  return [el, el.getContext('2d', { willReadFrequently: true })!];
}

/** Toistettava satunnaisluku [0, 1). Vain ulkonäköön. */
export function rand(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ruudusta laskettu pysyvä arvo [0, 1). */
export function hash(x: number, y: number, k = 0): number {
  let h = Math.imul(x + 101, 374761393) ^ Math.imul(y + 57, 668265263) ^ Math.imul(k + 13, 2147483629);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Pen {
  readonly r: () => number;
  constructor(readonly c: Ctx, seed: number, readonly ink = '#3a2717', readonly wobble = 0.9) {
    this.r = rand(seed);
  }

  /** Catmull-Rom pisteiden läpi ja pieni huojunta. round = 0 pitää kulmat terävinä. */
  private trace(pts: readonly Pt[], closed: boolean, round: number, wob: number): Pt[] {
    const n = pts.length, out: Pt[] = [];
    const at = (i: number): Pt => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
    let ox = 0, oy = 0;
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const steps = Math.max(2, Math.ceil(len / 2.5));
      for (let s = 0; s < steps; s++) {
        const t = s / steps, t2 = t * t, t3 = t2 * t;
        const f = (k: 0 | 1): number => {
          const a = (p2[k] - p0[k]) * 0.5 * round, b = (p3[k] - p1[k]) * 0.5 * round;
          const lin = p1[k] + (p2[k] - p1[k]) * t;
          const cr = (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * a + (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * b;
          return round > 0 ? cr : lin;
        };
        ox = ox * 0.8 + (this.r() - 0.5) * wob; oy = oy * 0.8 + (this.r() - 0.5) * wob;
        out.push([f(0) + ox, f(1) + oy]);
      }
    }
    out.push(closed ? out[0] : at(n - 1));
    return out;
  }

  private path(p: readonly Pt[]): void {
    this.c.beginPath();
    p.forEach((q, i) => (i ? this.c.lineTo(q[0], q[1]) : this.c.moveTo(q[0], q[1])));
  }

  private strokeTrace(p: readonly Pt[], w: number, color: string, taper: boolean): void {
    const c = this.c;
    c.strokeStyle = color; c.lineCap = 'round'; c.lineJoin = 'round';
    let v = 0.5;
    const per = 3;
    for (let i = 0; i < p.length - 1; i += per) {
      const t = i / Math.max(1, p.length - 1);
      v = v * 0.7 + this.r() * 0.3;
      const end = taper ? 0.35 + 0.65 * Math.min(1, Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)) * 1.5) : 1;
      c.lineWidth = w * (0.75 + v * 0.5) * end;
      c.beginPath(); c.moveTo(p[i][0], p[i][1]);
      for (let k = 1; k <= per && i + k < p.length; k++) c.lineTo(p[i + k][0], p[i + k][1]);
      c.stroke();
    }
  }

  /** Piirtää osan skaalattuna ja siirrettynä. */
  save(scale: number, dx: number, dy: number, draw: () => void): void {
    this.c.save(); this.c.translate(dx, dy); this.c.scale(scale, scale); draw(); this.c.restore();
  }

  line(pts: readonly Pt[], w: number, color = this.ink, round = 1): void {
    this.strokeTrace(this.trace(pts, false, round, this.wobble), w, color, true);
  }

  shape(pts: readonly Pt[], fill: string | null, w = 0, color = this.ink, round = 1): void {
    const p = this.trace(pts, true, round, this.wobble);
    if (fill) { this.path(p); this.c.closePath(); this.c.fillStyle = fill; this.c.fill(); }
    if (w > 0) this.strokeTrace(p, w, color, false);
  }

  /** Piirtää sisällön leikattuna muodon sisään ja ääriviivan päälle. */
  within(pts: readonly Pt[], fill: string, w: number, inside: () => void, round = 1, color = this.ink): void {
    const p = this.trace(pts, true, round, this.wobble);
    this.path(p); this.c.closePath(); this.c.fillStyle = fill; this.c.fill();
    this.c.save(); this.c.clip(); inside(); this.c.restore();
    if (w > 0) this.strokeTrace(p, w, color, false);
  }

  oval(x: number, y: number, rx: number, ry: number, fill: string | null, w = 0, color = this.ink, rot = 0): void {
    const n = 10, pts: Pt[] = [], co = Math.cos(rot), si = Math.sin(rot);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      pts.push([x + ex * co - ey * si, y + ex * si + ey * co]);
    }
    this.shape(pts, fill, w, color);
  }

  /** Rinnakkaisia viivoja (varjostus) kohdasta a kohtaan b, jokainen vektorin d mittainen. */
  hatch(a: Pt, b: Pt, d: Pt, n: number, w: number, color = this.ink): void {
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0.5, k = 0.7 + this.r() * 0.5;
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      this.line([[x, y], [x + d[0] * k * 0.5 + this.r() - 0.5, y + d[1] * k * 0.5], [x + d[0] * k, y + d[1] * k]], w, color);
    }
  }
}
