// Reitit ja esikatselu. Viiva koostuu kynänvedoista (kuvat art.ts:ssä), jotka lasketaan määränpäästä taaksepäin:
// vedot pysyvät paikallaan, kun joukko kulkee, ja viiva vain lyhenee joukon päästä.
import { Container, Particle, ParticleContainer, Rectangle } from 'pixi.js';
import { MAP_SIZE, type GameView, type Vec } from '../sim/types';
import { DASHES, type Art, type ArtName, type Piece } from './art';
import { U } from './ground';
import { hash } from './pen';
import type { Overlay } from './renderer';
import { Stamps } from './stamps';

const INK = 0x33200f, RED = 0xa3200f, CREAM = 0xfbf1d2;
const PREVIEW = { move: 0xfffbe6, attack: 0xffb7a3, fight: 0xffdf7d } as const;
const CORNER = 1;        // mutkan pyöristys ruutuina

const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Käden huojunta riippuu vain paikasta kartalla, joten se ei elä, kun reitti lasketaan uudelleen. */
const sway = (p: Vec): Vec => ({
  x: p.x + 0.055 * Math.sin(p.x * 1.1 + p.y * 2.3) + 0.03 * Math.sin(p.y * 4.1 - p.x * 1.7),
  y: p.y + 0.055 * Math.sin(p.y * 1.3 - p.x * 2.1) + 0.03 * Math.sin(p.x * 3.7 + p.y * 1.9),
});

/** Reitin alku siirretään kohtaan from ja jo kuljettu osa jätetään pois. */
function startAt(path: readonly Vec[], from: Vec): Vec[] {
  const near = path.slice(1).map((b, i) => {
    const a = path[i], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((from.x - a.x) * dx + (from.y - a.y) * dy) / l));
    return Math.hypot(from.x - a.x - dx * t, from.y - a.y - dy * t);
  });
  const best = Math.min(...near), seg = near.findIndex((d) => d <= best + 0.35);
  const rest = path.slice(seg + 1);
  while (rest.length > 1 && gap(rest[0], from) < 0.6) rest.shift();
  return [from, ...rest];
}

/** Pyöristetyt mutkat ja tiheät pisteet, määränpää ensin. s = matka määränpäästä. */
function trace(path: readonly Vec[]): { p: Vec; s: number }[] {
  const pts: Vec[] = [path[0]];
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1], b = path[i], c = path[i + 1], la = gap(a, b), lc = gap(b, c);
    if (la < 0.01 || lc < 0.01) continue;
    const ra = Math.min(CORNER, la / 2) / la, rc = Math.min(CORNER, lc / 2) / lc;
    const p = { x: b.x + (a.x - b.x) * ra, y: b.y + (a.y - b.y) * ra }, q = { x: b.x + (c.x - b.x) * rc, y: b.y + (c.y - b.y) * rc };
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, u = 1 - t;
      pts.push({ x: u * u * p.x + 2 * u * t * b.x + t * t * q.x, y: u * u * p.y + 2 * u * t * b.y + t * t * q.y });
    }
  }
  pts.push(path[path.length - 1]);
  const out = [{ p: pts[pts.length - 1], s: 0 }];
  for (let i = pts.length - 2; i >= 0; i--) {
    const last = out[out.length - 1];
    out.push({ p: pts[i], s: last.s + gap(pts[i], last.p) });
  }
  return out;
}

interface Style { color: number; halo: number; haloAlpha: number; alpha: number; width: number; core: number; join: number; on: number; off: number; shift: number }

export class RouteLayer {
  readonly view = new Container();
  private lines: ParticleContainer;
  private halos: Particle[] = [];
  private inks: Particle[] = [];
  private nHalo = 0;
  private nInk = 0;
  private shown = 0;
  private dashes: Piece[];
  private halo: Piece;
  private ends: Stamps;

  constructor(art: Art) {
    this.dashes = Array.from({ length: DASHES }, (_, i) => art.get(`route.dash.${i}`));
    this.halo = art.get('route.halo');
    const size = (MAP_SIZE + 8) * U;
    this.lines = new ParticleContainer({
      texture: this.halo.texture, boundsArea: new Rectangle(-4 * U, -4 * U, size, size),
      dynamicProperties: { vertex: true, position: true, rotation: true, uvs: true, color: true },
    });
    const marks = new Container();
    this.ends = new Stamps(art, marks);
    this.view.addChild(this.lines, marks);
  }

  /** Joukon piirretty paikka, jos se on yhteydessä. Kaukaisen joukon reitti alkaa annetusta kohdasta. */
  private origin(view: GameView, ids: ReadonlySet<number>, path: readonly Vec[], alpha: number): Vec | null {
    let x = 0, y = 0, n = 0, near = false;
    for (const u of view.own) {
      if (!u.live || !ids.has(u.id)) continue;
      const p = { x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha };
      x += p.x; y += p.y; n++;
      near ||= gap(p, path[0]) < 4;
    }
    return n && near ? { x: x / n, y: y / n + 0.12 } : null;
  }

  private stroke(pool: Particle[], i: number, piece: Piece, a: Vec, b: Vec, width: number, extra: number, color: number, alpha: number): void {
    const p = pool[i] ??= new Particle({ texture: piece.texture, anchorX: 0.5, anchorY: 0.5 });
    const dx = b.x - a.x, dy = b.y - a.y;
    p.texture = piece.texture;
    p.x = (a.x + b.x) / 2 * U; p.y = (a.y + b.y) / 2 * U;
    p.rotation = Math.atan2(dy, dx);
    p.scaleX = ((Math.hypot(dx, dy) + extra) * U) / piece.texture.width;
    p.scaleY = (width * U) / piece.texture.height;
    p.tint = color; p.alpha = alpha;
  }

  private draw(path: readonly Vec[], st: Style, headGap: number, tailGap: number): void {
    const pts = trace(path), total = pts[pts.length - 1].s - headGap;
    let k = 0;
    const at = (s: number): Vec => {
      while (k < pts.length - 2 && pts[k + 1].s < s) k++;
      const a = pts[k], b = pts[k + 1], t = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
      return sway({ x: a.p.x + (b.p.x - a.p.x) * t, y: a.p.y + (b.p.y - a.p.y) * t });
    };
    const period = st.on + st.off;
    for (let i = 0, s = tailGap - period + (st.shift % 1) * period; s < total; i++, s += period) {
      const s0 = Math.max(tailGap, s), s1 = Math.min(total, s + st.on);
      if (s1 - s0 < 0.06) continue;
      const a = at(s0), b = at(s1);
      this.stroke(this.halos, this.nHalo++, this.halo, a, b, st.width * 2.5, st.width * 1.5, st.halo, st.haloAlpha * st.alpha);
      this.stroke(this.inks, this.nInk++, this.dashes[i % DASHES], a, b, st.width * st.core, st.width * st.join, st.color, st.alpha);
    }
  }

  frame(view: GameView, alpha: number, o: Overlay, tilePx: number, now: number): void {
    this.nHalo = this.nInk = 0;
    this.ends.begin();
    const px = 1 / tilePx, mark = Math.max(1, 25 * px), tail = 0.42 * mark;
    const done: { e: Vec; name: ArtName }[] = [];

    for (const r of view.routes) {
      const chosen = r.unitIds.some((id) => o.selected.has(id));
      if (!r.path.length || (r.confirmed && !chosen)) continue;
      const ids = new Set(r.unitIds), from = this.origin(view, ids, r.path, alpha);
      const path = r.path.length > 1 && from ? startAt(r.path, from) : r.path;
      const e = path[path.length - 1], attack = r.kind === 'attack';
      const strength = chosen ? 1 : 0.68;
      if (path.length > 1) {
        const base = Math.max(0.11, 2.4 * px) * (chosen ? 1.15 : 0.95);
        this.draw(path, {
          color: attack ? RED : INK, halo: CREAM, haloAlpha: 0.85, alpha: strength, width: base, core: 1.6, join: r.confirmed ? 1.2 : 0.5, shift: 0,
          ...(r.confirmed ? { on: Math.max(0.5, 9 * px), off: Math.max(0.02, 0.4 * px) } : { on: Math.max(0.44, 8.5 * px), off: Math.max(0.36, 7 * px) }),
        }, 0.3, tail);
      }
      // Samaan paikkaan menevät joukot saavat yhteisen merkin.
      const name: ArtName = attack ? 'goal.attack' : 'goal.move';
      if (done.some((d) => d.name === name && gap(d.e, e) < 0.4)) continue;
      done.push({ e, name });
      this.ends.put(name, e.x, e.y, mark * (attack ? 1.1 : 1), chosen ? 1 : 0.85, (hash(Math.round(e.x * 7), Math.round(e.y * 7)) - 0.5) * 0.3);
    }

    const pre = o.preview;
    if (pre && pre.path.length) {
      const from = this.origin(view, o.selected, pre.path, alpha);
      const path = pre.path.length > 1 && from ? startAt(pre.path, from) : pre.path;
      const e = path[path.length - 1], on = Math.max(0.4, 8 * px), off = Math.max(0.34, 7 * px);
      if (path.length > 1) {
        this.draw(path, {
          color: PREVIEW[pre.kind], halo: INK, haloAlpha: 0.8, alpha: 1, width: Math.max(0.12, 2.7 * px), core: 2.1, join: 0.7, on, off,
          shift: 1 - (now / 620) % 1, // vedot kulkevat kohti määränpäätä
        }, 0.3, tail);
      }
      this.ends.put(`goal.preview.${pre.kind}`, e.x, e.y, mark * (1 + 0.07 * Math.sin(now / 170)), 1);
    }
    this.ends.end();
    this.commit();
  }

  private commit(): void {
    const n = this.nHalo + this.nInk;
    if (!n && !this.shown) return;
    this.lines.particleChildren = [...this.halos.slice(0, this.nHalo), ...this.inks.slice(0, this.nInk)];
    this.lines.update();
    this.shown = n;
  }
}
