// Omat ja viholliset, haamut, punaiset merkinnät sekä lyönnit ja nuolet.
import { Container, Sprite } from 'pixi.js';
import { MARK_FADE_TICKS, type GameView, type HitView, type RevealView, type UnitKind, type Vec } from '../sim/types';
import type { Art, ArtName } from './art';
import { U } from './ground';
import type { LightField } from './light';
import { hash } from './pen';

const MIN_PX = 25;          // yksikön pienin leveys ruudulla, kun kartta on kaukana
const LUNGE_MS = 230;

function sprite(art: Art, name: ArtName, scale = 1): Sprite {
  const p = art.get(name), s = new Sprite(p.texture);
  s.anchor.set(p.ax, p.ay);
  s.scale.set((p.w * U * scale) / p.texture.width);
  return s;
}

class Figure {
  readonly root = new Container();
  private shadow: Sprite;
  private ring: Sprite;
  private body: Sprite;
  private badge: Sprite;
  private hpBack: Sprite;
  private hpFill: Sprite;
  private badgeName = '';
  private bodyName = '';
  private face = 1;
  private w = 1;
  private lastSeen = { x: NaN, y: NaN };
  lunge = { born: -1e9, dx: 0, dy: 0 };
  hurt = -1e9;
  pos: Vec = { x: 0, y: 0 };
  gone = 0;                 // hetki, jolloin yksikkö katosi näkyvistä

  constructor(private art: Art, readonly id: number) {
    this.shadow = sprite(art, 'shadow');
    this.ring = sprite(art, 'ring');
    this.body = new Sprite();
    this.badge = new Sprite();
    this.hpBack = sprite(art, 'white'); this.hpFill = sprite(art, 'white');
    this.hpBack.tint = 0x2a1a0e;
    this.hpBack.anchor.set(0.5); this.hpFill.anchor.set(0, 0.5);
    this.root.addChild(this.shadow, this.ring, this.body, this.hpBack, this.hpFill, this.badge);
  }

  set(o: {
    kind: UnitKind; look: 'own' | 'enemy' | 'ghost' | 'mark'; x: number; y: number; dx: number; dy: number; alpha: number;
    selected?: boolean; hp?: number; badge?: 'question' | 'scroll' | 'stop' | ''; now: number; tilePx: number;
  }): void {
    const name: ArtName = `unit.${o.kind}.${o.look}`;
    if (name !== this.bodyName) {
      this.bodyName = name;
      const p = this.art.get(name);
      this.body.texture = p.texture; this.body.anchor.set(p.ax, p.ay); this.w = p.w;
    }
    const live = o.look === 'own' || o.look === 'enemy';
    const k = Math.max(1, MIN_PX / (o.tilePx * 1.7));
    this.pos = { x: o.x, y: o.y };
    this.root.position.set(o.x * U, (o.y + 0.3) * U);
    this.root.scale.set(k);
    this.root.alpha = o.alpha;
    this.root.zIndex = o.y;

    const moving = live && Math.abs(o.dx) + Math.abs(o.dy) > 0.004;
    if (Math.abs(o.dx) > 0.008) this.face = Math.sign(o.dx);
    if (!Number.isFinite(this.lastSeen.x)) this.face = o.dx < 0 ? -1 : 1;
    this.lastSeen = { x: o.x, y: o.y };

    // Kävelyn keinunta ja iskun nytkähdys
    let bx = 0, by = 0, rot = 0;
    if (moving) {
      const t = o.now / (o.kind === 'scout' || o.kind === 'messenger' ? 62 : 88) + hash(this.id, 3) * 6;
      by = -Math.abs(Math.sin(t)) * 0.09; rot = Math.sin(t) * 0.065;
    } else if (live) by = Math.sin(o.now / 620 + hash(this.id, 5) * 6) * 0.012;
    const l = (o.now - this.lunge.born) / LUNGE_MS;
    if (l >= 0 && l < 1) {
      const s = Math.sin(l * Math.PI) * 0.34;
      bx += this.lunge.dx * s; by += this.lunge.dy * s; rot += this.face * Math.sin(l * Math.PI) * 0.2;
    }
    const scale = (this.w * U) / this.body.texture.width;
    const squash = moving ? 0 : live ? Math.sin(o.now / 620 + hash(this.id, 5) * 6) * 0.012 : 0;
    this.body.position.set(bx * U, by * U);
    this.body.rotation = rot;
    this.body.scale.set(scale * this.face, scale * (1 + squash));
    const hit = (o.now - this.hurt) / 160;
    this.body.tint = hit >= 0 && hit < 1 ? 0xff8f78 : 0xffffff;

    this.shadow.visible = live;
    this.shadow.scale.set((this.w * 0.72 * U) / 64);
    this.ring.visible = !!o.selected;
    if (o.selected) {
      const r = this.art.get('ring');
      this.ring.scale.set((r.w * U * (o.kind === 'commander' ? 1.3 : o.kind === 'scout' ? 1.15 : 1)) / r.texture.width);
      this.ring.tint = live ? 0xfff07a : 0xf4dfa6;
    }

    const top = -this.w * 0.96;
    const hp = o.hp ?? 1, bar = hp > 0 && (hp < 0.999 || !!o.selected);
    this.hpBack.visible = this.hpFill.visible = bar && o.look !== 'mark';
    if (bar) {
      const w = (o.kind === 'commander' ? 1.5 : 0.95) * U, h = 0.15 * U;
      this.hpBack.position.set(0, top * U); this.hpBack.scale.set((w + 3) / 8, (h + 3) / 8);
      this.hpFill.position.set(-w / 2, top * U); this.hpFill.scale.set((w * Math.min(1, hp)) / 8, h / 8);
      this.hpFill.tint = !live ? 0xb59c6c : hp > 0.55 ? 0x6cae3e : hp > 0.28 ? 0xe2a52b : 0xd0402a;
    }

    const badge = o.badge ?? '';
    if (badge !== this.badgeName) {
      this.badgeName = badge;
      if (badge) { const p = this.art.get(`badge.${badge}`); this.badge.texture = p.texture; this.badge.anchor.set(0.5); }
    }
    this.badge.visible = !!badge;
    if (badge) {
      this.badge.position.set(this.w * 0.36 * U, (top * 0.86 + Math.sin(o.now / 330) * 0.03) * U);
      this.badge.scale.set((0.66 * U) / this.badge.texture.width);
    }
  }

  faceTo(dx: number): void { if (Math.abs(dx) > 0.05) this.face = Math.sign(dx); }
}

interface Shot { s: Sprite; from: Vec; to: Vec; born: number; ms: number }
interface Boom { s: Sprite; born: number; ms: number }

export class UnitLayer {
  readonly marks = new Container({ sortableChildren: true });
  readonly ghosts = new Container({ sortableChildren: true });
  readonly live = new Container({ sortableChildren: true });
  readonly effects = new Container();
  private figures = new Map<string, Figure>();
  private shots: Shot[] = [];
  private booms: Boom[] = [];
  private hitTick = -1;

  constructor(private art: Art) {}

  reset(): void {
    for (const f of this.figures.values()) f.root.destroy({ children: true });
    this.figures.clear();
    for (const s of this.shots) s.s.destroy();
    for (const b of this.booms) b.s.destroy();
    this.shots = []; this.booms = []; this.hitTick = -1;
  }

  private figure(key: string, id: number, layer: Container): Figure {
    let f = this.figures.get(key);
    if (!f) { f = new Figure(this.art, id); this.figures.set(key, f); }
    if (f.root.parent !== layer) layer.addChild(f.root);
    f.gone = 0;
    return f;
  }

  frame(view: GameView, alpha: number, selected: ReadonlySet<number>, light: LightField, tilePx: number, now: number): void {
    const keep = new Set<string>();
    for (const u of view.own) {
      const key = `o${u.id}`;
      keep.add(key);
      const f = this.figure(key, u.id, u.live ? this.live : this.ghosts);
      const age = Math.max(0, view.tick - u.seenAt) / MARK_FADE_TICKS;
      f.set({
        kind: u.kind, look: u.live ? 'own' : 'ghost', now, tilePx,
        x: u.live ? u.px + (u.x - u.px) * alpha : u.x, y: u.live ? u.py + (u.y - u.py) * alpha : u.y,
        dx: u.live ? u.x - u.px : 0, dy: u.live ? u.y - u.py : 0,
        alpha: u.live ? 1 : 0.97 - 0.27 * Math.min(1, age),
        selected: selected.has(u.id), hp: u.maxHp > 0 ? u.hp / u.maxHp : 1,
        badge: u.missing ? 'question' : u.awaiting ? 'scroll' : u.state === 'blocked' ? 'stop' : '',
      });
    }
    for (const e of view.enemies) {
      const key = `e${e.id}`;
      keep.add(key);
      this.figure(key, e.id, this.live).set({
        kind: e.kind, look: 'enemy', now, tilePx, x: e.px + (e.x - e.px) * alpha, y: e.py + (e.y - e.py) * alpha,
        dx: e.x - e.px, dy: e.y - e.py, alpha: 1, hp: e.maxHp > 0 ? e.hp / e.maxHp : 1,
      });
    }
    for (const m of view.chart.marks.values()) {
      // Valossa näkyy todellisuus, joten merkintä väistyy.
      const shown = 1 - Math.max(0, Math.min(1, light.at(m.x, m.y) / 0.5 + 0.5));
      if (shown <= 0) continue;
      const key = `m${m.id}`, age = Math.max(0, view.tick - m.tick) / MARK_FADE_TICKS;
      keep.add(key);
      const f = this.figure(key, m.id, this.marks);
      f.set({ kind: m.kind, look: 'mark', now, tilePx, x: m.x, y: m.y, dx: hash(m.id, 8) < 0.5 ? -1 : 1, dy: 0, alpha: (1 - 0.6 * Math.min(1, age)) * shown });
      f.root.rotation = (hash(m.id, 9) - 0.5) * 0.16; // leimat eivät osu aivan suoraan
    }
    for (const [key, f] of this.figures) {
      if (keep.has(key)) continue;
      f.gone ||= now;
      const a = key[0] === 'm' ? 0 : 1 - (now - f.gone) / 260;
      if (a <= 0) { f.root.destroy({ children: true }); this.figures.delete(key); } else f.root.alpha = a;
    }
    if (view.tick !== this.hitTick) {
      this.hitTick = view.tick;
      for (const h of view.hits) this.hit(h, now);
    }
    this.animate(now);
  }

  /** Ottelun jälkeen: kaikki todelliset yksiköt. */
  reveal(units: RevealView['units'], tilePx: number, now: number): void {
    const keep = new Set<string>();
    units.forEach((u, i) => {
      const key = `r${i}`;
      keep.add(key);
      this.figure(key, i, this.live).set({ kind: u.kind, look: u.team === 0 ? 'own' : 'enemy', x: u.x, y: u.y, dx: 0, dy: 0, alpha: 1, now, tilePx });
    });
    for (const [key, f] of this.figures) if (!keep.has(key)) { f.root.destroy({ children: true }); this.figures.delete(key); }
    this.animate(now);
  }

  private nearest(p: Vec): Figure | null {
    let best: Figure | null = null, d = 0.9;
    for (const [key, f] of this.figures) {
      if (key[0] === 'm') continue;
      const q = Math.hypot(f.pos.x - p.x, f.pos.y - p.y);
      if (q < d) { d = q; best = f; }
    }
    return best;
  }

  private hit(h: HitView, now: number): void {
    const dx = h.to.x - h.from.x, dy = h.to.y - h.from.y, len = Math.hypot(dx, dy) || 1;
    const who = this.nearest(h.from), whom = this.nearest(h.to);
    who?.faceTo(dx);
    let land = now + 90;
    if (h.kind === 'melee') {
      if (who) who.lunge = { born: now, dx: dx / len, dy: dy / len };
    } else {
      if (who) who.lunge = { born: now, dx: -0.3 * dx / len, dy: -0.3 * dy / len };
      const s = sprite(this.art, 'arrow'), ms = Math.max(120, (len / 17) * 1000);
      this.effects.addChild(s);
      this.shots.push({ s, from: h.from, to: h.to, born: now, ms });
      land = now + ms;
    }
    if (whom && whom !== who) whom.hurt = land;
    const b = sprite(this.art, 'impact');
    b.position.set((h.to.x - (dx / len) * 0.22) * U, (h.to.y - 0.38) * U);
    b.rotation = hash(Math.round(now), Math.round(h.to.x * 10)) * 6;
    b.visible = false;
    this.effects.addChild(b);
    this.booms.push({ s: b, born: land, ms: 210 });
  }

  private animate(now: number): void {
    this.shots = this.shots.filter((a) => {
      const t = (now - a.born) / a.ms;
      if (t >= 1) { a.s.destroy(); return false; }
      const arc = Math.min(1.3, Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y) * 0.2);
      const at = (q: number): Vec => ({ x: a.from.x + (a.to.x - a.from.x) * q, y: a.from.y + (a.to.y - a.from.y) * q - 0.42 - arc * 4 * q * (1 - q) });
      const p = at(t), n = at(t + 0.04);
      a.s.position.set(p.x * U, p.y * U);
      a.s.rotation = Math.atan2(n.y - p.y, n.x - p.x);
      return true;
    });
    const size = this.art.get('impact');
    this.booms = this.booms.filter((b) => {
      const t = (now - b.born) / b.ms;
      if (t >= 1) { b.s.destroy(); return false; }
      b.s.visible = t >= 0;
      b.s.scale.set(((size.w * U) / size.texture.width) * (0.45 + 0.75 * Math.max(0, t)));
      b.s.alpha = 1 - Math.max(0, t) ** 2;
      return true;
    });
  }
}
