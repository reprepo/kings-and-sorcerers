// Säävelhon alueet: muta ja jään halkeamat maassa, sumu ja vastatuuli joukkojen päällä. Näyttää vain sen, mitä näkymä kertoo.
import { Container, Graphics } from 'pixi.js';
import type { SpellAreaView, Vec } from '../sim/types';
import type { Art } from './art';
import { U } from './ground';
import { hash } from './pen';
import { Stamps } from './stamps';

const FADE_IN_MS = 450, FADE_OUT_MS = 700, CRACK_MS = 5000;
const FOG = 0xe4ebef, MUD = 0x5b4027, WIND = 0xeef7fb;

interface Shown { area: SpellAreaView; born: number; gone: number; cracked: number } // cracked = milloin halkeilu alkoi

export class WeatherLayer {
  readonly under = new Container();
  readonly over = new Container();
  private low: Stamps;
  private high: Stamps;
  private ground = new Graphics();
  private air = new Graphics();
  private shown = new Map<number, Shown>();
  private drawn = false;

  constructor(art: Art) {
    this.low = new Stamps(art, this.under);
    this.high = new Stamps(art, this.over);
    this.under.addChild(this.ground);
    this.over.addChild(this.air);
  }

  reset(): void { this.shown.clear(); this.clear(); }
  private clear(): void {
    this.low.begin(); this.low.end(); this.high.begin(); this.high.end();
    this.ground.clear(); this.air.clear();
    this.drawn = false;
  }

  frame(areas: readonly SpellAreaView[], mapSize: number, now: number, inView: (x: number, y: number) => boolean): void {
    if (areas.length === 0 && this.shown.size === 0) { if (this.drawn) this.clear(); return; }
    const seen = new Set<number>();
    for (const area of areas) {
      seen.add(area.id);
      const s = this.shown.get(area.id);
      if (!s) this.shown.set(area.id, { area, born: now, gone: 0, cracked: area.cracking ? now : 0 });
      else { s.area = area; s.gone = 0; if (area.cracking) s.cracked ||= now; }
    }
    this.clear();
    this.low.begin(); this.high.begin();
    for (const [id, s] of this.shown) {
      if (!seen.has(id)) {
        s.gone ||= now;
        if (s.area.kind === 'iceBridge' || now - s.gone >= FADE_OUT_MS) { this.shown.delete(id); continue; }
      }
      const { area } = s;
      if (!inView(area.x, area.y) && !inView(area.x - area.r, area.y - area.r) && !inView(area.x + area.r, area.y + area.r)) continue;
      const k = Math.min(1, (now - s.born) / FADE_IN_MS) * (s.gone ? 1 - (now - s.gone) / FADE_OUT_MS : 1);
      if (area.kind === 'iceBridge') this.ice(s, mapSize, now);
      else if (area.kind === 'fog') this.fog(area, k, now);
      else if (area.kind === 'mud') this.mud(area, k, now);
      else this.wind(area, k, now);
    }
    this.low.end(); this.high.end();
    this.drawn = true;
  }

  /** Loitsittu jää: kirkas reuna erottaa sen talven jäästä. Viimeiset sekunnit säröt kasvavat ja punainen reuna varoittaa. */
  private ice(s: Shown, N: number, now: number): void {
    const g = this.ground, { tiles } = s.area, own = new Set(tiles);
    const t = s.cracked ? Math.min(1, (now - s.cracked) / CRACK_MS) : 0;
    const pulse = t > 0 ? 0.55 + 0.45 * Math.sin(now / (190 - 90 * t)) : 1;
    for (const i of tiles) {
      const x = i % N, y = Math.floor(i / N);
      g.rect(x * U, y * U, U, U).fill({ color: 0xe6f7ff, alpha: 0.62 });
      const edge = (other: number, ax: number, ay: number, bx: number, by: number): void => {
        if (own.has(other)) return;
        g.moveTo((x + ax) * U, (y + ay) * U).lineTo((x + bx) * U, (y + by) * U).stroke({ width: 0.07 * U, color: t > 0 ? 0xc8402e : 0xffffff, alpha: t > 0 ? pulse : 0.8, cap: 'round' });
      };
      edge(i - N, 0, 0, 1, 0); edge(i + N, 0, 1, 1, 1); edge(x > 0 ? i - 1 : -1, 0, 0, 0, 1); edge(x < N - 1 ? i + 1 : -1, 1, 0, 1, 1);
      if (t <= 0) continue;
      const cx = x + 0.3 + 0.4 * hash(i, 1), cy = y + 0.3 + 0.4 * hash(i, 2);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + hash(i, k + 3), len = (0.25 + 0.4 * hash(i, k + 9)) * (0.35 + 0.65 * t), bend = (hash(i, k + 15) - 0.5) * 0.7;
        const mid = { x: cx + Math.cos(a) * len * 0.5, y: cy + Math.sin(a) * len * 0.5 }, end = { x: mid.x + Math.cos(a + bend) * len * 0.5, y: mid.y + Math.sin(a + bend) * len * 0.5 };
        const line = (width: number, color: number, alpha: number): void => { g.moveTo(cx * U, cy * U).lineTo(mid.x * U, mid.y * U).lineTo(end.x * U, end.y * U).stroke({ width, color, alpha, cap: 'round' }); };
        line((0.05 + 0.06 * t) * U, 0x17384f, 0.9);
        line(0.02 * U, 0xf4fbff, 0.7);
      }
    }
  }

  /** Paikkoja ympyrän sisällä tasaisesti (auringonkukkakuvio). */
  private spot(a: SpellAreaView, i: number, n: number, reach: number): Vec {
    const q = Math.sqrt((i + 0.5) / n) * a.r * reach, w = i * 2.39996 + (a.id % 628) / 100;
    return { x: a.x + Math.cos(w) * q, y: a.y + Math.sin(w) * q };
  }

  /** Sumu: pehmeitä hitaasti ajelehtivia hattaroita. Joukot erottuvat yhä läpi. */
  private fog(a: SpellAreaView, k: number, now: number): void {
    const n = 26;
    for (let i = 0; i < n; i++) {
      const p = this.spot(a, i, n, 0.86), f = now / 2600 + i * 1.7;
      this.high.put('glow.white', p.x + Math.sin(f) * 0.35, p.y + Math.cos(f * 0.8) * 0.2, 2.9 + 0.5 * Math.sin(f * 0.6), 0.42 * k, 0, FOG);
    }
    this.rim(this.air, a, FOG, 0.5 * k, now / 9000);
  }

  /** Muta: tummia lätäköitä ja nousevia kuplia. */
  private mud(a: SpellAreaView, k: number, now: number): void {
    const n = 20, g = this.ground;
    for (let i = 0; i < n; i++) {
      const p = this.spot(a, i, n, 0.82);
      this.low.put('glow.white', p.x, p.y, 2.5 + hash(a.id, i), 0.62 * k, 0, MUD);
      const r = 0.28 + 0.34 * hash(a.id, i, 1);
      g.ellipse(p.x * U, p.y * U, r * U, r * 0.6 * U).fill({ color: 0x3d2916, alpha: 0.55 * k }).stroke({ width: 0.035 * U, color: 0x8d6b45, alpha: 0.6 * k });
      const q = (now / 1700 + hash(a.id, i, 2)) % 1;
      if (i % 3 === 0) g.circle(p.x * U, p.y * U, 0.1 * q * U).stroke({ width: 0.03 * U, color: 0xb08d62, alpha: (1 - q) * 0.8 * k });
    }
    this.rim(g, a, 0x3d2916, 0.55 * k, 0);
  }

  /** Vastatuuli: kaarevia viiruja, jotka kiitävät alueen poikki. */
  private wind(a: SpellAreaView, k: number, now: number): void {
    const g = this.air;
    for (let i = 0; i < 16; i++) {
      const q = (now / 1150 + hash(a.id, i)) % 1, row = ((i + 0.5) / 16) * 2 - 1, half = Math.sqrt(1 - row * row) * a.r;
      const y = a.y + row * a.r, x = a.x + half - q * 2 * half, len = Math.min(1.7, half * 0.7), fade = Math.sin(q * Math.PI) * k;
      const left = Math.max(a.x - half, x - len);
      g.moveTo(x * U, y * U).bezierCurveTo((x - len * 0.35) * U, (y - 0.22) * U, (x - len * 0.65) * U, (y + 0.22) * U, left * U, y * U);
      g.stroke({ width: (0.05 + 0.04 * hash(a.id, i, 3)) * U, color: WIND, alpha: 0.85 * fade, cap: 'round' });
    }
    this.rim(g, a, WIND, 0.5 * k, -now / 2500);
  }

  /** Alueen raja katkoviivana, jotta vaikutuksen ala on luettavissa. */
  private rim(g: Graphics, a: SpellAreaView, color: number, alpha: number, turn: number): void {
    const n = Math.round(a.r * 7);
    for (let i = 0; i < n; i++) {
      const w = turn + (i / n) * Math.PI * 2, e = w + (Math.PI * 1.1) / n;
      g.moveTo((a.x + Math.cos(w) * a.r) * U, (a.y + Math.sin(w) * a.r) * U).lineTo((a.x + Math.cos(e) * a.r) * U, (a.y + Math.sin(e) * a.r) * U);
    }
    g.stroke({ width: 0.06 * U, color, alpha, cap: 'round' });
  }

  destroy(): void {
    for (const c of [this.under, this.over]) { c.removeFromParent(); c.destroy({ children: true }); }
  }
}
