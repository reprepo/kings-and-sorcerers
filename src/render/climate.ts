// Vuodenaikojen ja sään piirto: lumijäljet, taistelumerkit, jään murtuminen sekä sade-, lumi- ja lehtihiukkaset.
import { Container, Graphics } from 'pixi.js';
import { SNOW_MARK_TICKS } from '../sim/data';
import type { ClimateView, IceBreakView, SnowMark } from '../sim/types';
import type { Art } from './art';
import { U } from './ground';
import type { LightField } from './light';
import { hash, rand } from './pen';
import { Stamps } from './stamps';

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const ICE_FX_MS = 950;

/** Yövalaistuksen pehmeä viileä sävy maailman hahmoille ja rakennuksille (0 = päivä, 1 = yö). */
export function nightTint(nightFactor: number): number {
  const n = clamp(nightFactor);
  if (n <= 0.002) return 0xffffff;
  const r = Math.round(255 + (166 - 255) * n);
  const g = Math.round(255 + (188 - 255) * n);
  const b = Math.round(255 + (224 - 255) * n);
  return (r << 16) | (g << 8) | b;
}

interface IceShard { a: number; sp: number; spin: number; sz: number; lift: number }
interface IceDrop { a: number; sp: number; lift: number; r: number }
interface IceBreakFx {
  x: number; y: number; born: number; drowned: number;
  shards: IceShard[]; drops: IceDrop[];
  cracks: number[][]; // laivan rikkoma railo: säröt säteittäin (ruutuina keskipisteestä, x,y-pareja)
}

interface SnowFlake { u: number; v: number; vx: number; vy: number; r: number; phase: number; a: number }
interface LeafPart { u: number; v: number; vx: number; vy: number; rx: number; ry: number; rot: number; vrot: number; color: number; phase: number }
interface RainDrop { u: number; v: number; len: number; vy: number; a: number }
interface PetalPart { u: number; v: number; vx: number; vy: number; r: number; rot: number; vrot: number; color: number; phase: number }

const LEAF_COLORS = [0xd46a24, 0xe29f2c, 0xb83f26, 0xc77d28, 0xa84824];
const PETAL_COLORS = [0xfff6ee, 0xf8d4e0, 0xfff0b8, 0xeae2fa];

export class ClimateLayer {
  /** Lumijäljet ja taistelumerkit maan päällä, yksiköiden alla. */
  readonly under = new Container();
  /** Jään murtumis- ja roisketehosteet yksiköiden päällä. */
  readonly over = new Container();
  /** Ruudun päällä leijaileva lumisade, syyslehdet, sade/sumu ja kevään terälehdet. */
  readonly screen = new Container();

  private marks: Stamps;
  private hadMarks = false;
  private iceGfx = new Graphics();
  private iceFx: IceBreakFx[] = [];
  private lastIceTick = -1;
  private iceDrawn = false;

  private weatherGfx = new Graphics();
  private weatherDrawn = false;
  private lastNow = -1;
  private snowAmt = 0;
  private leafAmt = 0;
  private rainAmt = 0;
  private petalAmt = 0;

  private flakes: SnowFlake[];
  private leaves: LeafPart[];
  private rain: RainDrop[];
  private petals: PetalPart[];

  constructor(art: Art) {
    this.marks = new Stamps(art, this.under);
    this.over.addChild(this.iceGfx);
    this.screen.addChild(this.weatherGfx);

    const r = rand(777);
    this.flakes = Array.from({ length: 88 }, () => ({
      u: r(), v: r(),
      vx: -14 + r() * 28,
      vy: 34 + r() * 44,
      r: 1.4 + r() * 2.4,
      phase: r() * Math.PI * 2,
      a: 0.45 + r() * 0.45,
    }));
    this.leaves = Array.from({ length: 32 }, () => ({
      u: r(), v: r(),
      vx: 26 + r() * 34,
      vy: 22 + r() * 26,
      rx: 3.4 + r() * 2.8,
      ry: 1.8 + r() * 1.4,
      rot: r() * Math.PI * 2,
      vrot: (r() - 0.5) * 2.8,
      color: LEAF_COLORS[Math.floor(r() * LEAF_COLORS.length)],
      phase: r() * Math.PI * 2,
    }));
    this.rain = Array.from({ length: 82 }, () => ({
      u: r(), v: r(),
      len: 14 + r() * 16,
      vy: 380 + r() * 200,
      a: 0.14 + r() * 0.18,
    }));
    this.petals = Array.from({ length: 26 }, () => ({
      u: r(), v: r(),
      vx: 16 + r() * 22,
      vy: 14 + r() * 18,
      r: 1.6 + r() * 1.8,
      rot: r() * Math.PI * 2,
      vrot: (r() - 0.5) * 1.8,
      color: PETAL_COLORS[Math.floor(r() * PETAL_COLORS.length)],
      phase: r() * Math.PI * 2,
    }));
  }

  reset(): void {
    this.hadMarks = false;
    this.marks.begin(); this.marks.end();
    this.iceFx = [];
    this.lastIceTick = -1;
    if (this.iceDrawn) { this.iceGfx.clear(); this.iceDrawn = false; }
    if (this.weatherDrawn) { this.weatherGfx.clear(); this.weatherDrawn = false; }
    this.lastNow = -1;
    this.snowAmt = this.leafAmt = this.rainAmt = this.petalAmt = 0;
  }

  /** Päivittää lumijäljet ja jään murtumiset maailmakoordinaateissa. */
  frameWorld(
    snowMarks: readonly SnowMark[] | undefined,
    iceBreaks: readonly IceBreakView[] | undefined,
    tick: number,
    light: LightField,
    now: number,
    inView: (x: number, y: number) => boolean,
  ): void {
    this.updateSnowMarks(snowMarks ?? [], tick, light, inView);
    this.updateIceBreaks(iceBreaks, tick, now, inView);
  }

  private updateSnowMarks(
    marks: readonly SnowMark[],
    tick: number,
    light: LightField,
    inView: (x: number, y: number) => boolean,
  ): void {
    if (!marks.length && !this.hadMarks) return;
    this.hadMarks = marks.length > 0;
    const st = this.marks;
    st.begin();
    for (const m of marks) {
      const age = tick - m.tick;
      if (age < 0 || age >= SNOW_MARK_TICKS || !inView(m.x, m.y)) continue;
      const l = clamp(light.at(m.x, m.y) / 0.45 + 0.35);
      if (l <= 0.02) continue;
      const t = age / SNOW_MARK_TICKS;
      const fade = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
      const h = hash(m.id, 13);
      const baseAlpha = m.kind === 'blood' || m.kind === 'scorch' ? 0.92 : m.kind === 'arrow' ? 0.9 : 0.84;
      st.put(`snowmark.${m.kind}`, m.x, m.y, 0.9 + 0.2 * h, fade * l * baseAlpha, m.angle);
    }
    st.end();
  }

  private updateIceBreaks(
    breaks: readonly IceBreakView[] | undefined,
    tick: number,
    now: number,
    inView: (x: number, y: number) => boolean,
  ): void {
    if (breaks?.length && tick !== this.lastIceTick) {
      this.lastIceTick = tick;
      for (const b of breaks) {
        const cx = b.x, cy = b.y; // simulaatio antaa jo ruudun keskipisteen
        if (!inView(cx, cy)) continue;
        const r = rand(tick * 31 + Math.floor(b.x) * 97 + Math.floor(b.y) * 193);
        // Laivan keula työntää lohkareita sivuun (matala kaari), kevään sulaminen sinkoaa ne ylös.
        const lead = !!b.lead;
        const shards: IceShard[] = Array.from({ length: lead ? 9 : 12 }, (_, i) => ({
          a: (i / (lead ? 9 : 12)) * Math.PI * 2 + (r() - 0.5) * 0.45,
          sp: lead ? 0.3 + r() * 0.45 : 0.45 + r() * 0.85,
          spin: (r() - 0.5) * (lead ? 2.5 : 7),
          sz: lead ? 0.16 + r() * 0.2 : 0.14 + r() * 0.16,
          lift: lead ? 0.08 + r() * 0.18 : 0.45 + r() * 0.7,
        }));
        const cracks = lead ? Array.from({ length: 6 }, (_, i) => {
          const a = (i / 6) * Math.PI * 2 + (r() - 0.5) * 0.7, len = 0.55 + r() * 0.55, pts: number[] = [0, 0];
          for (let k = 1; k <= 4; k++) { const q = (k / 4) * len, j = (r() - 0.5) * 0.18; pts.push(Math.cos(a) * q - Math.sin(a) * j, Math.sin(a) * q + Math.cos(a) * j); }
          return pts;
        }) : [];
        const dropCount = b.drowned > 0 ? 14 : 9;
        const drops: IceDrop[] = Array.from({ length: dropCount }, () => ({
          a: r() * Math.PI * 2,
          sp: 0.35 + r() * 0.95,
          lift: 0.6 + r() * 0.95,
          r: 0.05 + r() * 0.06,
        }));
        this.iceFx.push({ x: cx, y: cy, born: now, drowned: b.drowned, shards, drops, cracks });
      }
      if (this.iceFx.length > 24) this.iceFx.splice(0, this.iceFx.length - 24);
    }
    if (!this.iceFx.length) {
      if (this.iceDrawn) { this.iceGfx.clear(); this.iceDrawn = false; }
      return;
    }
    const g = this.iceGfx;
    g.clear();
    this.iceDrawn = true;
    const alive: IceBreakFx[] = [];
    for (const fx of this.iceFx) {
      const t = (now - fx.born) / ICE_FX_MS;
      if (t >= 1) continue;
      alive.push(fx);
      if (!inView(fx.x, fx.y)) continue;
      const cx = fx.x * U, cy = fx.y * U;
      const fade = 1 - t;

      // Railon säröt leviävät jäähän keskipisteestä ja haalistuvat.
      for (const c of fx.cracks) {
        const grow = Math.min(1, t * 5), n = Math.max(2, Math.ceil((c.length / 2) * grow));
        const pts: number[] = [];
        for (let k = 0; k < n; k++) pts.push(cx + c[k * 2] * U * grow, cy + c[k * 2 + 1] * U * 0.72 * grow);
        g.poly(pts, false).stroke({ color: 0x24465e, width: Math.max(1, 2.2 * fade), alpha: 0.8 * fade });
        g.poly(pts, false).stroke({ color: 0xf4fbff, width: Math.max(0.6, 0.9 * fade), alpha: 0.6 * fade });
      }

      // Tumma avannon vesiaalto + vaalea roiskekehä
      const ring1 = (0.28 + t * 0.95) * U;
      g.ellipse(cx, cy, ring1, ring1 * 0.72)
        .stroke({ color: 0xdcf0fa, width: Math.max(1.2, 3.2 * fade), alpha: 0.8 * fade });
      if (t > 0.14) {
        const t2 = (t - 0.14) / 0.86;
        const ring2 = (0.18 + t2 * 0.72) * U;
        g.ellipse(cx, cy, ring2, ring2 * 0.72)
          .stroke({ color: 0x2a5472, width: Math.max(1, 2.4 * (1 - t2)), alpha: 0.65 * (1 - t2) });
      }

      // Sinkoilevat jääsirpaleet
      for (const s of fx.shards) {
        const dist = s.sp * Math.pow(t, 0.72) * U;
        const arc = (s.lift * t - 1.25 * t * t) * U;
        const sx = cx + Math.cos(s.a) * dist;
        const sy = cy + Math.sin(s.a) * dist * 0.72 - Math.max(-0.18 * U, arc);
        const ang = s.a + s.spin * t;
        const sz = s.sz * U * (1 - 0.35 * t);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        g.poly([
          sx + ca * sz, sy + sa * sz,
          sx - sa * sz * 0.55, sy + ca * sz * 0.55,
          sx - ca * sz * 0.85, sy - sa * sz * 0.85,
          sx + sa * sz * 0.45, sy - ca * sz * 0.45,
        ]).fill({ color: 0xeef8ff, alpha: 0.92 * fade })
          .stroke({ color: 0x5c85a6, width: 1.1, alpha: 0.85 * fade });
      }

      // Vesiroiskeet
      for (const d of fx.drops) {
        const dist = d.sp * Math.pow(t, 0.68) * U;
        const arc = (d.lift * t - 1.55 * t * t) * U;
        if (arc < -0.25 * U) continue;
        const dx = cx + Math.cos(d.a) * dist;
        const dy = cy + Math.sin(d.a) * dist * 0.72 - arc;
        g.circle(dx, dy, d.r * U * (0.6 + 0.5 * fade))
          .fill({ color: 0xd4eefc, alpha: 0.82 * fade });
      }
    }
    this.iceFx = alive;
  }

  /** Päivittää ruutukoordinaattien säähiukkaset (lumisade, syyslehdet, sade/sumu, kevät). */
  frameScreen(climate: ClimateView | undefined, sketch: boolean, w: number, h: number, now: number): void {
    this.screen.visible = !sketch;
    if (sketch) { this.lastNow = now; return; }
    const dt = this.lastNow < 0 ? 0.016 : Math.max(0, Math.min(0.1, (now - this.lastNow) / 1000));
    this.lastNow = now;

    const season = climate?.season ?? 'summer';
    const weather = climate?.weather ?? 'clear';
    const night = climate?.nightFactor ?? 0;

    const move = (cur: number, tgt: number, rate: number): number => cur + Math.max(-rate * dt, Math.min(rate * dt, tgt - cur));
    this.snowAmt = move(this.snowAmt, season === 'winter' || weather === 'snow' ? 1 : 0, 0.35);
    this.leafAmt = move(this.leafAmt, season === 'autumn' ? 1 : 0, 0.35);
    this.rainAmt = move(this.rainAmt, weather === 'fog' ? 1 : 0, 0.45);
    this.petalAmt = move(this.petalAmt, season === 'spring' ? 1 : 0, 0.35);

    if (this.snowAmt < 0.01 && this.leafAmt < 0.01 && this.rainAmt < 0.01 && this.petalAmt < 0.01) {
      if (this.weatherDrawn) { this.weatherGfx.clear(); this.weatherDrawn = false; }
      return;
    }

    const g = this.weatherGfx;
    g.clear();
    this.weatherDrawn = true;
    const invW = 1 / Math.max(1, w), invH = 1 / Math.max(1, h);
    const sec = now / 1000;
    const wrap = (v: number): number => ((v % 1) + 1) % 1;

    // Syksyn sumu-/sadetunnelma (hyvin hillitty, jotta kartta pysyy terävänä)
    if (this.rainAmt >= 0.01) {
      const veilColor = night > 0.5 ? 0x2c3c52 : 0x8ea0ae;
      g.rect(0, 0, w, h).fill({ color: veilColor, alpha: 0.075 * this.rainAmt });
      const rainCol = night > 0.4 ? 0xa4bdd4 : 0xd0dfe8;
      for (const d of this.rain) {
        d.u = wrap(d.u - 95 * dt * invW);
        d.v = wrap(d.v + d.vy * dt * invH);
        const x = d.u * w, y = d.v * h;
        g.moveTo(x, y).lineTo(x - d.len * 0.24, y + d.len)
          .stroke({ color: rainCol, width: 1.15, alpha: d.a * this.rainAmt });
      }
    }

    // Talven lumihiutaleet
    if (this.snowAmt >= 0.01) {
      const snowCol = night > 0.45 ? 0xc8daee : 0xf4f9ff;
      for (const f of this.flakes) {
        const sway = Math.sin(sec * 1.4 + f.phase) * 18;
        f.u = wrap(f.u + (f.vx + sway) * dt * invW);
        f.v = wrap(f.v + f.vy * dt * invH);
        g.circle(f.u * w, f.v * h, f.r)
          .fill({ color: snowCol, alpha: f.a * this.snowAmt * (1 - 0.18 * night) });
      }
    }

    // Syksyn leijailevat ruskan lehdet
    if (this.leafAmt >= 0.01) {
      for (const l of this.leaves) {
        const gust = Math.sin(sec * 1.1 + l.phase) * 20;
        l.u = wrap(l.u + (l.vx + gust) * dt * invW);
        l.v = wrap(l.v + (l.vy + Math.cos(sec * 1.8 + l.phase) * 8) * dt * invH);
        l.rot += l.vrot * dt;
        const x = l.u * w, y = l.v * h;
        const ca = Math.cos(l.rot), sa = Math.sin(l.rot);
        const rx = l.rx, ry = l.ry * (0.45 + 0.55 * Math.abs(Math.sin(sec * 2.2 + l.phase)));
        g.poly([
          x + ca * rx, y + sa * rx,
          x - sa * ry, y + ca * ry,
          x - ca * rx, y - sa * rx,
          x + sa * ry, y - ca * ry,
        ]).fill({ color: l.color, alpha: 0.72 * this.leafAmt * (1 - 0.25 * night) });
      }
    }

    // Kevään kevyet terälehdet / siitepöly
    if (this.petalAmt >= 0.01) {
      for (const p of this.petals) {
        const sway = Math.sin(sec * 1.3 + p.phase) * 14;
        p.u = wrap(p.u + (p.vx + sway) * dt * invW);
        p.v = wrap(p.v + p.vy * dt * invH);
        p.rot += p.vrot * dt;
        const x = p.u * w, y = p.v * h;
        g.ellipse(x, y, p.r * 1.3, p.r * 0.75)
          .fill({ color: p.color, alpha: 0.58 * this.petalAmt * (1 - 0.28 * night) });
      }
    }
  }

  destroy(): void {
    this.under.removeFromParent();
    this.over.removeFromParent();
    this.screen.removeFromParent();
    this.under.destroy({ children: true });
    this.over.destroy({ children: true });
    this.screen.destroy({ children: true });
  }
}
