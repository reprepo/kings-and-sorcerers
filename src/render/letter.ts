// Lähetin käsky muokkaustilassa: iso musteella vedetty nuoli, jonka päässä on kahva.
import { Container, Graphics } from 'pixi.js';
import type { Vec } from '../sim/types';
import type { Art } from './art';
import { U } from './ground';
import { dashedCircle } from './orders';
import { Stamps } from './stamps';

export interface LetterSketch { from: Vec; to: Vec | null; kind: 'move' | 'attack' | 'stop'; dragging: boolean; marks: LetterMark[]; fixed?: true } // fixed = luettu kirje, jota ei voi muuttaa: ei kahvaa
/** Vihollisjoukko, joka saa käskyn (on), jolta se on otettu pois tai jonka kohdalla hiiri on (hover). */
export interface LetterMark { id: number; x: number; y: number; px: number; py: number; on: boolean; hover: boolean }

const INK = { move: 0x2d1c0f, attack: 0x96200f, stop: 0x2d1c0f } as const, CREAM = 0xfbf1d2, VIOLET = 0x7a3fc4;

/** Käsin piirretty rengas: säde elää hieman, eri joukoilla eri tavalla. */
function inkRing(g: Graphics, x: number, y: number, r: number, seed: number): void {
  const pts: number[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, k = r * (1 + 0.035 * Math.sin(a * 2 + seed) + 0.025 * Math.sin(a * 5 + seed * 2.3));
    pts.push((x + Math.cos(a) * k) * U, (y + Math.sin(a) * k) * U);
  }
  g.poly(pts);
}

export class LetterLayer {
  readonly view = new Container();
  private arrow = new Graphics();
  private rings = new Graphics(); // saajat
  private handle = new Graphics();
  private ends: Stamps;
  private key = '';
  private letter: LetterSketch | null = null;

  constructor(art: Art) {
    const marks = new Container();
    this.ends = new Stamps(art, marks);
    this.view.addChild(this.rings, this.arrow, this.handle, marks);
  }

  show(letter: LetterSketch | null): void { this.letter = letter; }

  frame(tilePx: number, now: number, alpha = 1): void {
    const l = this.letter, px = U / tilePx, st = this.ends, g = this.handle;
    this.view.visible = !!l;
    if (!l) return;
    const to = l.kind === 'stop' ? null : l.to, size = Math.max(0.36, 13 / tilePx); // nuolen paksuus ruutuina
    const key = `${l.kind}${l.from.x},${l.from.y},${to?.x},${to?.y},${size.toFixed(3)}`;
    if (key !== this.key) { this.key = key; this.draw(l, to, size, px); }

    st.begin(); g.clear();
    this.drawRecipients(l.marks, tilePx, now, alpha);
    const big = Math.max(1, 26 / tilePx);
    if (l.kind === 'stop') st.put('badge.stop', l.from.x, l.from.y, 2.6 * big);
    else st.put('badge.scroll', l.from.x, l.from.y, 1.7 * big); // kirje, josta nuoli lähtee
    if (to && l.fixed) st.put(l.kind === 'attack' ? 'goal.attack' : 'goal.move', to.x, to.y, 1.35 * Math.max(0.5, 15 / tilePx));
    else if (to) { // kahva: rengas, jossa on neljä siirtonuolta
      const r = Math.max(0.5 * U, 15 * px) * (l.dragging ? 1.16 : 1 + 0.05 * Math.sin(now / 230)), x = to.x * U, y = to.y * U, w = Math.max(2.4, 2.4 * px);
      if (l.dragging) g.ellipse(x, y + r * 0.35, r * 1.2, r * 0.85).fill({ color: 0x1e160a, alpha: 0.25 });
      g.circle(x, y, r).fill({ color: CREAM, alpha: 0.95 }).stroke({ width: w * 2.4, color: INK[l.kind] });
      g.circle(x, y, r * 0.8).stroke({ width: w * 0.7, color: VIOLET, alpha: 0.9 });
      const d = r * (l.dragging ? 1.85 : 1.5), s = r * 0.5;
      for (let i = 0; i < (l.fixed ? 0 : 4); i++) {
        const c = Math.cos(i * Math.PI / 2), q = Math.sin(i * Math.PI / 2);
        g.poly([x + c * (d + s), y + q * (d + s), x + c * d - q * s, y + q * d + c * s, x + c * d + q * s, y + q * d - c * s]).fill({ color: VIOLET }).stroke({ width: w * 0.6, color: CREAM });
      }
      st.put(l.kind === 'attack' ? 'goal.attack' : 'goal.move', to.x, to.y, (r / U) * (l.kind === 'attack' ? 1.15 : 1.35));
    }
    st.end();
  }

  /** Musterengas joukon jalkojen ympärillä. Saajalla on kirje, poistetulla enää haalea katkoviiva. */
  private drawRecipients(marks: readonly LetterMark[], tilePx: number, now: number, alpha: number): void {
    const g = this.rings, px = U / tilePx;
    g.clear();
    for (const m of marks) {
      const x = m.px + (m.x - m.px) * alpha, y = m.py + (m.y - m.py) * alpha, r = Math.max(0.72, 17 / tilePx) * (m.hover ? 1.14 + 0.04 * Math.sin(now / 160) : 1);
      const color = m.hover ? VIOLET : INK.move;
      if (m.on) {
        inkRing(g, x, y, r, m.id); g.stroke({ width: Math.max(6, 6 * px), color: CREAM, alpha: 0.85, join: 'round' });
        inkRing(g, x, y, r, m.id); g.stroke({ width: Math.max(3, 2.8 * px), color, alpha: 0.95, join: 'round' });
        this.ends.put('badge.scroll', x + r * 0.95, y + r * 0.6, Math.max(1.35, 27 / tilePx));
      } else {
        dashedCircle(g, { x, y }, r, CREAM, Math.max(4.5, 4.5 * px), m.hover ? 0.8 : 0.5, 0, 0.5);
        dashedCircle(g, { x, y }, r, color, Math.max(2.2, 2.2 * px), m.hover ? 0.95 : 0.55, 0, 0.5);
      }
    }
  }

  /** Siveltimenveto, joka levenee kohti kärkeä ja kaartuu hieman. */
  private draw(l: LetterSketch, to: Vec | null, size: number, px: number): void {
    const g = this.arrow;
    g.clear();
    if (!to) return;
    const dx = to.x - l.from.x, dy = to.y - l.from.y, len = Math.hypot(dx, dy), gapA = size * 1.9, gapB = Math.max(0.75, 23 * px / U);
    if (len < gapA + gapB + size) return;
    const ux = dx / len, uy = dy / len, bow = Math.min(1.4, len * 0.07), head = Math.min(size * 3.2, len * 0.4);
    /** Keskiviivan piste ja sen normaali matkan s kohdalla. */
    const at = (s: number, side: number): [number, number] => {
      const off = bow * Math.sin((Math.PI * s) / len), b = (bow * Math.PI * Math.cos((Math.PI * s) / len)) / len, n = Math.hypot(1, b);
      const along = s - (b / n) * side, across = off + side / n; // sivusuunta on (-uy, ux)
      return [(l.from.x + ux * along - uy * across) * U, (l.from.y + uy * along + ux * across) * U];
    };
    const end = len - gapB, neck = end - head, n = Math.max(6, Math.round((neck - gapA) / 0.35)), up: number[] = [], down: [number, number][] = [];
    const wave = (i: number, k: number): number => 1 + 0.13 * Math.sin(i * 1.7 + k) + 0.07 * Math.sin(i * 3.9 + k * 2);
    for (let i = 0; i <= n; i++) {
      const s = gapA + ((neck - gapA) * i) / n, w = size * (0.2 + 0.36 * (i / n)) * Math.min(1, 0.45 + i * 0.3);
      up.push(...at(s, w * wave(i, 0))); down.unshift(at(s, -w * wave(i, 2)));
    }
    const pts = [...up, ...at(neck - head * 0.16, size * 1.45), ...at(end, 0), ...at(neck - head * 0.16, -size * 1.45), ...down.flat()];
    const edge = Math.max(3, 3 * px), color = INK[l.kind];
    g.poly(pts).stroke({ width: edge * 2.2, color: CREAM, alpha: 0.9, join: 'round' });
    g.poly(pts).fill({ color, alpha: 0.94 }).stroke({ width: edge * 0.5, color, join: 'round' });
    // Kuivan siveltimen raidat
    for (const [k, a, b] of [[0.25, 0.1, 0.72], [-0.3, 0.3, 0.95]]) {
      for (let i = 0; i <= 14; i++) { const s = gapA + (neck - gapA) * (a + ((b - a) * i) / 14), p = at(s, k * size * (0.2 + 0.36 * (s / len)) * 1.6); if (i) g.lineTo(...p); else g.moveTo(...p); }
      g.stroke({ width: Math.max(1, size * 0.07 * U), color: CREAM, alpha: 0.4, cap: 'round' });
    }
  }
}
