// Devmoden piirros kartan päälle: missä oma kartta eroaa totuudesta ja mitä botti uskoo.
import type { AiThought } from '../ai/index';
import { tr } from '../i18n';
import type { Renderer } from '../render/renderer';
import type { DevLies, Vec } from '../sim/types';
import { h } from './dom';
import { BUILDING_NAMES, KIND_NAMES } from './names';

const FORGED = '#d1261b', OLD = '#e58a00', BOT = '#6a2bd9';

export class DevOverlay {
  readonly el = h('canvas', { class: 'dev-piirros', 'aria-hidden': 'true' });
  private ctx = this.el.getContext('2d')!;
  private drawn = false;
  private labels: Vec[] = []; // tässä ruudussa piirretyt laput, jotta ne eivät mene päällekkäin

  constructor(private renderer: Renderer) {}

  draw(lies: DevLies | null, bot: { name: string; mind: AiThought } | null, tool: Vec | null): void {
    if (!lies && !bot && !tool) { if (this.drawn) { this.ctx.clearRect(0, 0, this.el.width, this.el.height); this.drawn = false; } return; }
    const ratio = devicePixelRatio || 1, w = Math.round(innerWidth * ratio), ht = Math.round(innerHeight * ratio), { ctx } = this;
    if (this.el.width !== w || this.el.height !== ht) { this.el.width = w; this.el.height = ht; }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    this.drawn = true;
    this.labels = [];
    ctx.font = '600 12px sans-serif';
    ctx.textAlign = 'center';
    if (lies) this.lies(lies);
    if (bot) this.mind(bot.mind);
    if (tool) this.ring(tool, 14, '#1c6b3a', 3);
  }

  private at(p: Vec): Vec { return this.renderer.tileToScreen(p); }
  private visible(p: Vec, margin = 60): boolean { return p.x > -margin && p.y > -margin && p.x < innerWidth + margin && p.y < innerHeight + margin; }
  private box(x: number, y: number, size: number, color: string, fill = true): void {
    const a = this.at({ x, y }), b = this.at({ x: x + size, y: y + size }), { ctx } = this;
    if (b.x < 0 || b.y < 0 || a.x > innerWidth || a.y > innerHeight) return;
    if (fill) { ctx.fillStyle = `${color}40`; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); }
    ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    ctx.strokeRect(a.x + 1, a.y + 1, b.x - a.x - 2, b.y - a.y - 2);
  }
  private ring(p: Vec, r: number, color: string, width = 2): void {
    const s = this.at(p), { ctx } = this;
    if (!this.visible(s)) return;
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.stroke();
  }
  private label(p: Vec, text: string, color: string, dy = -14): boolean {
    const s = this.at(p), { ctx } = this;
    if (!this.visible(s) || this.labels.some((l) => Math.abs(l.x - s.x) < 70 && Math.abs(l.y - s.y - dy) < 13)) return false;
    this.labels.push({ x: s.x, y: s.y + dy });
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff8e4';
    ctx.strokeText(text, s.x, s.y + dy);
    ctx.fillStyle = color; ctx.fillText(text, s.x, s.y + dy);
    return true;
  }
  private line(a: Vec, b: Vec, color: string): void {
    const p = this.at(a), q = this.at(b), { ctx } = this;
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    ctx.setLineDash([]);
  }

  private lies(l: DevLies): void {
    for (const t of l.tiles) this.box(t.x, t.y, 1, t.forged ? FORGED : OLD);
    for (const b of l.houses) {
      this.box(b.x, b.y, b.size, b.forged ? FORGED : OLD);
      this.label({ x: b.x + b.size / 2, y: b.y }, b.forged ? tr('forged', 'väärennetty') : tr('gone', 'ei enää ole'), b.forged ? FORGED : OLD, -4);
    }
    for (const m of l.marks) {
      const color = m.forged ? FORGED : OLD;
      if (m.now) this.line(m, m.now, color);
      this.ring(m, 13, color);
      this.label(m, m.forged ? tr('forged', 'väärennetty') : m.now ? tr('moved', 'siirtynyt') : tr('dead', 'kuollut'), color, -18);
    }
  }

  private mind(t: AiThought): void {
    for (const b of t.foeBuildings) this.box(b.x, b.y, b.size, BOT);
    for (const b of t.foeBuildings) this.label({ x: b.x + b.size / 2, y: b.y }, BUILDING_NAMES[b.kind], BOT, -4);
    for (const f of t.foes) { this.ring(f, f.seen ? 11 : 8, BOT, f.seen ? 2.5 : 1.2); this.label(f, KIND_NAMES[f.kind][0], BOT); }
    for (const d of t.doubts) { this.ring(d.at, 16, OLD); this.label(d.at, '?', OLD, 4); }
    for (const p of t.building) { this.ring(p.at, 12, '#1c6b3a'); this.label(p.at, BUILDING_NAMES[p.kind], '#1c6b3a', 26); }
    if (t.expansion) { this.ring(t.expansion, 20, '#1c6b3a', 3); this.label(t.expansion, tr('expansion', 'laajennus'), '#1c6b3a', -24); }
    if (t.foeBase) {
      // Lähellä päärakennuksen nimi on samassa kohdassa: lappu nousee sen yläpuolelle eikä jää pois.
      const at = t.foeBase, text = tr('enemy base (belief)', 'vihollisen tukikohta (uskomus)');
      this.ring(at, 24, BOT, 3);
      [-28, -42, -56, -70].some((dy) => this.label(at, text, BOT, dy));
    }
    for (const p of t.guesses) { this.ring(p, 14, OLD, 1.5); this.label(p, tr('unexplored start position', 'tutkimaton aloituspaikka'), OLD, -18); }
    if (t.target) { this.line(t.home, t.target, FORGED); this.ring(t.target, 18, FORGED, 3); this.label(t.target, tr('attack target', 'hyökkäyksen kohde'), FORGED, 34); }
  }
}
