// Käskyt ja hiiren palaute: reittipisteet, käskyalue, tähtäys ja valintalaatikko.
import { Container, Graphics } from 'pixi.js';
import { ATTACK_AREA_RADIUS, COMMAND_RADIUS, type GameView, type RevealView, type Vec } from '../sim/types';
import type { Art } from './art';
import { spans } from './features';
import { U } from './ground';
import type { Overlay } from './renderer';
import { RouteLayer } from './routes';
import { Stamps } from './stamps';

const INK = 0x33200f, CREAM = 0xfbf1d2, RED = 0xa82a1a, BLUE = 0x2b5796, GOLD = 0xc98a1c;
const TONES = { move: BLUE, attack: RED, fight: GOLD } as const;

/** Vedet katkoviivana pisteiden läpi. px = yksikköä ruudun pikseliä kohti. */
function dashes(g: Graphics, pts: readonly Vec[], color: number, px: number, alpha = 1): void {
  const on = Math.max(0.42 * U, 9 * px), off = Math.max(0.27 * U, 6 * px), w = Math.max(0.085 * U, 2.2 * px);
  const runs: [Vec, Vec][] = [];
  let phase = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = (b.x - a.x) * U, dy = (b.y - a.y) * U, len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const at = (d: number): Vec => {
      const k = Math.sin((d / len) * Math.PI) * Math.min(0.35 * U, len * 0.03); // viiva kaartuu hieman, kuten käsin vedetty
      return { x: a.x * U + (dx * d) / len - (dy / len) * k, y: a.y * U + (dy * d) / len + (dx / len) * k };
    };
    for (let d = -phase; d < len; d += on + off) if (d + on > 0) runs.push([at(Math.max(0, d)), at(Math.min(len, d + on))]);
    phase = (phase + len) % (on + off);
  }
  if (!runs.length) return;
  for (const [a, b] of runs) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
  g.stroke({ width: w * 2.1, color: CREAM, alpha: 0.62 * alpha, cap: 'round' });
  for (const [a, b] of runs) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
  g.stroke({ width: w, color, alpha, cap: 'round' });
}

function dashedCircle(g: Graphics, c: Vec, r: number, color: number, width: number, alpha: number, turn = 0, gap = 0.45): void {
  const n = Math.max(12, Math.round(r * 5)), step = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    const a = turn + i * step, b = a + step * (1 - gap);
    g.moveTo((c.x + Math.cos(a) * r) * U, (c.y + Math.sin(a) * r) * U).arc(c.x * U, c.y * U, r * U, a, b);
  }
  g.stroke({ width, color, alpha, cap: 'round' });
}

export class OrderLayer {
  readonly below = new Container();  // yksiköiden alla
  readonly above = new Container();  // yksiköiden päällä
  readonly screen = new Graphics();  // ruudun pikseleissä
  private radius = new Graphics();
  private routes: RouteLayer;
  private draft = new Graphics();
  private live = new Graphics();
  private aimLayer = new Container();
  private aim: Stamps;
  private lies = new Container();
  private lieLines = new Graphics();
  private lieStamps: Stamps;
  private radiusKey = ''; private draftKey = ''; private lieKey: RevealView | null = null;
  private lieZoom = 0;

  constructor(private art: Art) {
    this.routes = new RouteLayer(art);
    this.below.addChild(this.radius, this.routes.view, this.draft);
    const lieImages = new Container();
    this.lies.addChild(lieImages, this.lieLines);
    this.above.addChild(this.lies, this.live, this.aimLayer);
    this.aim = new Stamps(art, this.aimLayer);
    this.lieStamps = new Stamps(art, lieImages);
  }

  reset(): void { this.radiusKey = this.draftKey = ''; this.lieKey = null; }

  frame(view: GameView, alpha: number, o: Overlay, tilePx: number, now: number, revealed: boolean): void {
    const px = U / tilePx, zoom = Math.round(Math.log2(tilePx) * 4), big = Math.max(1, 20 / tilePx / 0.8);
    this.below.visible = !revealed;

    // Käskyalue kulkee komentajan mukana.
    const rk = `${zoom}`;
    if (rk !== this.radiusKey) {
      this.radiusKey = rk;
      this.radius.clear();
      dashedCircle(this.radius, { x: 0, y: 0 }, COMMAND_RADIUS, CREAM, Math.max(2.6, 3.4 * px), 0.28);
      dashedCircle(this.radius, { x: 0, y: 0 }, COMMAND_RADIUS, INK, Math.max(1.5, 1.5 * px), 0.5);
    }
    const boss = view.own.find((u) => u.kind === 'commander');
    if (boss?.live) this.radius.position.set((boss.px + (boss.x - boss.px) * alpha) * U, (boss.py + (boss.y - boss.py) * alpha) * U);
    else this.radius.position.set(view.commander.x * U, view.commander.y * U);

    if (!revealed) this.routes.frame(view, alpha, o, tilePx, now);

    // Kerättävät reittipisteet
    let start: Vec | null = null, n = 0, sx = 0, sy = 0;
    if (o.draftPoints.length) for (const u of view.own) if (o.selected.has(u.id)) { sx += u.x; sy += u.y; n++; }
    if (n) start = { x: sx / n, y: sy / n };
    const dk = o.draftPoints.length ? `${zoom}|${o.draftPoints.map((q) => `${q.x},${q.y}`).join(';')}|${start ? `${start.x.toFixed(1)},${start.y.toFixed(1)}` : ''}` : '';
    if (dk !== this.draftKey) {
      this.draftKey = dk;
      this.draft.clear();
      if (dk) {
        dashes(this.draft, start ? [start, ...o.draftPoints] : o.draftPoints, BLUE, px);
        for (const q of o.draftPoints) {
          this.draft.circle(q.x * U, q.y * U, Math.max(0.24 * U, 6 * px)).fill(CREAM).stroke({ width: Math.max(0.08 * U, 2 * px), color: BLUE });
          this.draft.circle(q.x * U, q.y * U, Math.max(0.1 * U, 2.4 * px)).fill(BLUE);
        }
      }
    }

    // Painallusten palaute ja tähtäys
    const g = this.live;
    g.clear();
    this.aim.begin();
    for (const f of o.flashes) {
      const t = (now - f.born) / 620;
      if (t < 0 || t >= 1) continue;
      const e = 1 - (1 - t) ** 3, c = TONES[f.tone], r = Math.max(0.75 * U, 17 * px), w = Math.max(0.1 * U, 2.6 * px);
      g.ellipse(f.at.x * U, f.at.y * U, r * (1.25 - 0.95 * e), r * 0.72 * (1.25 - 0.95 * e)).stroke({ width: w * 2, color: CREAM, alpha: (1 - t) * 0.7 });
      g.ellipse(f.at.x * U, f.at.y * U, r * (1.25 - 0.95 * e), r * 0.72 * (1.25 - 0.95 * e)).stroke({ width: w, color: c, alpha: 1 - t * t });
      for (let i = 0; i < 4; i++) { // nuolenkärjet osoittavat kohtaan
        const a = i * Math.PI / 2 + Math.PI / 4, d = r * (1.7 - 1.0 * e), co = Math.cos(a), si = Math.sin(a) * 0.72, s = r * 0.26;
        const x = f.at.x * U + co * d, y = f.at.y * U + si * d;
        g.poly([x - co * s, y - si * s, x + co * s - si * s, y + si * s + co * s, x + co * s + si * s, y + si * s - co * s]).fill({ color: c, alpha: 1 - t * t });
      }
    }
    if (o.aim && o.hover && !revealed) {
      const turn = now / 5200;
      if (o.aim === 'attack') {
        g.circle(o.hover.x * U, o.hover.y * U, ATTACK_AREA_RADIUS * U).fill({ color: RED, alpha: 0.1 });
        dashedCircle(g, o.hover, ATTACK_AREA_RADIUS, CREAM, Math.max(5, 4.4 * px), 0.6, turn);
        dashedCircle(g, o.hover, ATTACK_AREA_RADIUS, RED, Math.max(3, 2.4 * px), 0.95, turn);
        if (!o.preview) this.aim.put('goal.attack', o.hover.x, o.hover.y, big, 0.95);
      } else {
        const r = Math.max(0.9, 18 / tilePx);
        dashedCircle(g, o.hover, r, CREAM, Math.max(4.5, 4 * px), 0.6, turn * 3, 0.4);
        dashedCircle(g, o.hover, r, TONES[o.aim], Math.max(2.8, 2.2 * px), 1, turn * 3, 0.4);
      }
    }
    this.aim.end();

    this.screen.clear();
    const b = o.dragBox;
    if (b && !revealed) {
      const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
      this.screen.rect(x, y, w, h).fill({ color: CREAM, alpha: 0.16 }).stroke({ width: 3.5, color: INK, alpha: 0.55 });
      this.screen.rect(x, y, w, h).stroke({ width: 1.5, color: 0xfff3c4, alpha: 1 });
    }
  }

  /** Loppunäkymä: väärennetty silta ja valejoukot merkitään selvästi valheiksi. */
  reveal(r: RevealView | null, view: GameView, tilePx: number, now: number): void {
    this.lies.visible = !!r;
    if (!r) return;
    const zoom = Math.round(Math.log2(tilePx) * 4);
    this.lies.children[0].alpha = 0.86 + 0.14 * Math.sin(now / 380);
    if (this.lieKey === r && this.lieZoom === zoom) return;
    this.lieKey = r; this.lieZoom = zoom;
    const g = this.lieLines, px = U / tilePx, st = this.lieStamps;
    const label = Math.max(0.75, 118 / tilePx / 5), unit = Math.max(1, 25 / (tilePx * 1.7));
    g.clear(); st.begin();
    const ring = (c: Vec, rad: number): void => {
      dashedCircle(g, c, rad, CREAM, Math.max(7, 6 * px), 0.8, 0, 0.35);
      dashedCircle(g, c, rad, RED, Math.max(4, 3.2 * px), 1, 0, 0.35);
    };
    const tags: { c: Vec; rad: number }[] = [];
    for (const b of spans(r.terrain, r.fakeBridgeTiles)) {
      const p = this.art.get('bridge.ink');
      st.put('bridge.ink', b.c.x, b.c.y, b.length / p.w, 1, b.angle);
      st.put('goal.lie', b.c.x, b.c.y, (b.width * 0.62) / 0.8, 1);
      tags.push({ c: b.c, rad: Math.max(b.length, b.width) / 2 + 1 });
    }
    // Lähekkäiset valejoukot saavat yhteisen kehän ja leiman.
    const left = [...r.fakeMarks];
    while (left.length) {
      const group = [left.pop()!];
      for (let i = 0; i < group.length; i++) for (let j = left.length - 1; j >= 0; j--) {
        if (Math.hypot(left[j].x - group[i].x, left[j].y - group[i].y) < 5) group.push(...left.splice(j, 1));
      }
      group.sort((a, b) => a.y - b.y);
      const c = { x: 0, y: 0 };
      for (const m of group) { c.x += m.x / group.length; c.y += m.y / group.length; }
      let rad = 0;
      for (const m of group) {
        rad = Math.max(rad, Math.hypot(m.x - c.x, m.y - c.y));
        const mark = [...view.chart.marks.values()].find((k) => Math.hypot(k.x - m.x, k.y - m.y) < 0.3);
        st.put(`unit.${mark?.kind ?? 'swordsman'}.mark`, m.x, m.y + 0.3, unit, 1);
      }
      for (const m of group) st.put('goal.lie', m.x, m.y - 0.35 * unit, unit * 0.95, 0.95);
      tags.push({ c, rad: rad + 1.5 * unit });
    }
    for (const t of tags) {
      ring(t.c, t.rad);
      const h = 5 * label * 0.35;
      const above = t.c.y - t.rad - h * 0.75;
      st.put('stamp.lie', Math.max(2.5 * label, Math.min(96 - 2.5 * label, t.c.x)), above < 0.5 ? t.c.y + t.rad + h * 0.75 : above, label);
    }
    st.end();
  }
}
