// Omat rakennukset työmaavaiheineen, kultakaivokset, kaatuvat puut ja sijoitettavan rakennuksen esikatselu.
// Rakennukset ovat samassa kerroksessa yksiköiden kanssa, joten joukko voi kulkea niiden edestä ja takaa.
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { MAP_SIZE, T, type BuildingKind, type BuildingView, type Vec } from '../sim/types';
import { BUILDINGS } from '../sim/data';
import type { Art, ArtName } from './art';
import { blocks } from './features';
import { U } from './ground';
import type { LightField } from './light';
import { hash } from './pen';
import type { Overlay } from './renderer';
import { Stamps } from './stamps';

type Stage = 'site' | 'frame' | 'almost' | 'done';
const stageOf = (progress: number): Stage => (progress >= 1 ? 'done' : progress >= 0.62 ? 'almost' : progress >= 0.22 ? 'frame' : 'site');

/** Kuvan yläreuna vaiheittain, sekä liekkien paikat. Ruutuina keskikohdasta. */
const SHAPE: Record<BuildingKind, { top: Record<Stage, number>; fires: [number, number, number][] }> = {
  main: { top: { site: -1.75, frame: -1.6, almost: -2.2, done: -2.75 }, fires: [[-1.1, -0.05, 1], [0.35, -1.15, 1.25], [1.2, -0.55, 0.9], [-0.35, 0.75, 1.1], [-1.0, -1.3, 0.8]] },
  barracks: { top: { site: -1.75, frame: -1.85, almost: -1.85, done: -2.35 }, fires: [[0.5, -0.75, 1.2], [-0.55, -0.9, 1], [1.1, 0.35, 0.9], [-0.2, -0.3, 1.1], [0.1, 0.6, 0.9]] },
  farm: { top: { site: -1.35, frame: -1.3, almost: -1.5, done: -1.5 }, fires: [[-0.1, -0.5, 1], [0.35, -0.25, 0.8], [-0.75, 0.5, 0.8], [0.5, 0.7, 0.8], [-0.5, -0.6, 0.8]] },
};
const CHIMNEY: Partial<Record<BuildingKind, Vec>> = { farm: { x: 0.2, y: -1.42 } };
/** Koulutuksen merkit: valo ovessa ja savu hormista tai tornista. */
const BUSY: Partial<Record<BuildingKind, { door: Vec; smoke: Vec }>> = {
  main: { door: { x: 0, y: 0.62 }, smoke: { x: 0.2, y: -1.75 } }, barracks: { door: { x: -0.94, y: 0.32 }, smoke: { x: 0.56, y: -1.83 } },
};
const DUST_MS = 800, FALL_MS = 1500;
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
/** Sama raja kuin kartan kuvilla: 0 = muste, 1 = väri. */
const lit = (light: LightField, p: Vec): number => clamp(light.at(p.x, p.y) / 0.45 + 0.35);

function dress(s: Sprite, art: Art, name: ArtName, width?: number): void {
  const p = art.get(name);
  s.texture = p.texture; s.anchor.set(p.ax, p.ay);
  s.scale.set(((width ?? p.w) * U) / p.texture.width);
}

class House {
  readonly root = new Container();
  private ring = new Sprite();
  private ink = new Sprite();
  private body = new Sprite();
  private fxLayer = new Container();
  private fx: Stamps;
  private bars: Sprite[] = [];
  private icon = new Sprite();
  private stage: Stage | null = null;
  private stageBorn = -1e9;
  private top = -2;
  hurt = -1e9;
  gone = 0;
  c: Vec = { x: 0, y: 0 };

  constructor(private art: Art, public b: BuildingView) {
    this.fx = new Stamps(art, this.fxLayer);
    dress(this.ring, art, 'ring.building', b.size * 1.66);
    this.ring.tint = 0xfff07a;
    this.root.addChild(this.ring, this.ink, this.body, this.fxLayer);
    for (const tint of [0x2a1a0e, 0xffffff, 0x2a1a0e, 0xe9b13a]) {
      const s = new Sprite(art.get('white').texture);
      s.tint = tint; s.anchor.set(this.bars.length % 2 ? 0 : 0.5, 0.5);
      this.bars.push(s); this.root.addChild(s);
    }
    dress(this.icon, art, 'tool.hammer', 0.55);
    this.icon.anchor.set(0.5); this.icon.rotation = 0.6;
    this.root.addChild(this.icon);
    this.c = { x: b.x + b.size / 2, y: b.y + b.size / 2 };
    this.root.position.set(this.c.x * U, this.c.y * U);
    this.root.zIndex = b.y + b.size * 0.78;
  }

  contains(p: Vec, margin: number): boolean {
    const b = this.b;
    return p.x > b.x - margin && p.y > b.y - margin && p.x < b.x + b.size + margin && p.y < b.y + b.size + margin;
  }

  private bar(i: number, y: number, part: number, tint: number, tilePx: number): void {
    const k = Math.max(1, 15 / tilePx), w = this.b.size * 0.8 * U, h = 0.19 * U * k, [back, fill] = [this.bars[i], this.bars[i + 1]];
    back.visible = fill.visible = true;
    back.position.set(0, y * U); back.scale.set((w + 4 * k) / 8, (h + 4 * k) / 8);
    fill.position.set(-w / 2, y * U); fill.scale.set((w * clamp(part)) / 8, h / 8);
    fill.tint = tint;
  }

  set(b: BuildingView, light: LightField, selected: boolean, tilePx: number, now: number): void {
    this.b = b;
    const stage = stageOf(b.progress), shape = SHAPE[b.kind];
    if (stage !== this.stage) {
      if (this.stage) this.stageBorn = now; // ensimmäisellä kerralla ei tupruta
      this.stage = stage;
      dress(this.body, this.art, `building.${b.kind}.${stage}.colour`);
      dress(this.ink, this.art, `building.${b.kind}.${stage}.ink`);
    }
    this.top = shape.top[stage];
    const l = lit(light, this.c);
    this.body.alpha = l; this.body.visible = l > 0;
    this.ink.alpha = 1 - l; this.ink.visible = l < 1;
    const k = this.art.get(`building.${b.kind}.${stage}.colour`), base = (k.w * U) / k.texture.width;
    const pop = (now - this.stageBorn) / 320, hit = (now - this.hurt) / 170;
    const grow = pop < 1 ? 1 - 0.16 * (1 - pop) * Math.cos(pop * 7) : 1;
    this.body.scale.set(base, base * grow); this.ink.scale.set(base, base * grow);
    this.body.tint = hit >= 0 && hit < 1 ? 0xffb09c : 0xffffff;
    this.body.x = hit >= 0 && hit < 1 ? Math.sin(hit * 12) * 0.03 * U : 0;

    this.ring.visible = selected;
    // Keskeneräisen kestopisteet kasvavat työn mukana, joten vaurio on vajaus siihen nähden.
    const hp = b.maxHp > 0 ? b.hp / b.maxHp : 1, health = b.progress < 1 ? Math.min(1, hp / (0.1 + 0.9 * b.progress)) : hp;
    for (const s of this.bars) s.visible = false;
    let y = this.top - 0.18;
    const step = 0.36 * Math.max(1, 15 / tilePx);
    this.icon.visible = b.progress < 1;
    if (b.progress < 1) {
      this.bar(2, y, b.progress, 0xf0bb3f, tilePx);
      this.icon.position.set((-b.size * 0.4 - 0.22) * U, (y + 0.02) * U);
      this.icon.rotation = b.builders > 0 ? 0.35 + 0.45 * Math.sin(now / 130) : 0.6;
      y -= step;
    }
    if (health < 0.985 || (selected && b.progress >= 1)) this.bar(0, y, hp, health > 0.55 ? 0x6cae3e : health > 0.28 ? 0xe2a52b : 0xd0402a, tilePx);

    this.effects(stage, health, now);
  }

  private effects(stage: Stage, health: number, now: number): void {
    const b = this.b, fx = this.fx, R = b.size / 2;
    fx.begin();
    const puffs = (name: 'smoke' | 'dust', at: Vec, n: number, size: number, rise: number, ms: number, alpha: number): void => {
      for (let i = 0; i < n; i++) {
        const t = (now / ms + i / n + hash(b.id, 4)) % 1;
        fx.put(name, at.x + (0.5 * t + 0.1 * Math.sin(t * 7 + i * 2)) * size, at.y - rise * t, size * (0.35 + 0.75 * t), alpha * Math.min(1, t * 6) * (1 - t), t * 1.5 + i);
      }
    };
    if (stage === 'done' && CHIMNEY[b.kind] && health > 0.5) puffs('dust', CHIMNEY[b.kind]!, 3, 0.5, 1.1, 4200, 0.55);
    const busy = stage === 'done' && b.queue.length > 0 && this.body.visible ? BUSY[b.kind] : undefined;
    if (busy) {
      fx.put('glow', busy.door.x, busy.door.y, 1.0 + 0.08 * Math.sin(now / 90) + 0.06 * Math.sin(now / 53), 0.8);
      if (health > 0.5) puffs('dust', busy.smoke, 4, 0.6, 1.3, 3400, 0.8);
    }
    if (health < 0.66) { // mitä huonompi kunto, sitä useampi palo
      const low = stage === 'site' ? 0.45 : stage === 'frame' ? 0.75 : 1;
      const n = health < 0.2 ? 5 : health < 0.33 ? 4 : health < 0.5 ? 2 : 1;
      for (let i = n - 1; i >= 0; i--) {
        const [fx0, fy, s] = SHAPE[b.kind].fires[i], at = { x: fx0, y: fy * low };
        puffs('smoke', { x: at.x, y: at.y - 0.35 }, 4, s * (b.size > 2 ? 1 : 0.75), 1.9, 2300 + i * 170, 0.85);
        if (health < 0.5) fx.put(`flame.${Math.floor(now / 115 + i * 1.7) % 3}`, at.x, at.y + 0.1, s * (1 + 0.12 * Math.sin(now / 70 + i * 2)), 1);
      }
    }
    const d = (now - this.stageBorn) / DUST_MS;
    if (d < 1) for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, r = R * (0.75 + 0.55 * d);
      fx.put('dust', Math.cos(a) * r, Math.sin(a) * r * 0.72 + 0.35 * R - 0.3 * d, 0.75 + 0.8 * d, 0.95 * (1 - d) ** 1.2, i + d);
    }
    fx.end();
  }

  /** Romahdus. Palauttaa false, kun jäljellä ei ole enää mitään. */
  collapse(now: number): boolean {
    this.gone ||= now;
    const t = (now - this.gone) / 1300, R = this.b.size / 2;
    if (t >= 1) return false;
    this.ring.visible = this.icon.visible = false;
    for (const s of this.bars) s.visible = false;
    const s = Math.abs(this.body.scale.x);
    for (const pic of [this.body, this.ink]) {
      pic.scale.y = s * Math.max(0.08, 1 - 1.25 * Math.min(1, t * 1.6) ** 2);
      pic.x = Math.sin(now / 22) * 0.05 * U * (1 - t);
    }
    if (t > 0.5) this.body.alpha = this.ink.alpha = Math.min(this.ink.alpha || 1, 1 - (t - 0.5) * 2);
    this.fx.begin();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, r = R * (0.5 + 0.8 * t) * (i % 2 ? 1 : 0.6);
      this.fx.put(i % 3 ? 'dust' : 'smoke', Math.cos(a) * r, Math.sin(a) * r * 0.7 - 0.6 * t, 1 + 1.3 * t, 0.95 * Math.min(1, t * 8) * (1 - t), i + t);
    }
    this.fx.end();
    return true;
  }
}

/** Puu, joka hakattiin loppuun. */
interface Falling { s: Sprite; born: number; side: number; at: Vec }
interface Mine { s: Sprite; c: Vec }

export class BuildingLayer {
  readonly plan = new Container();
  private tiles = new Graphics();
  private ghost = new Sprite();
  private mark = new Sprite();
  private houses = new Map<number, House>();
  private mines: Mine[] = [];
  private falling: Falling[] = [];

  constructor(private art: Art, private layer: Container) {
    this.mark.texture = art.get('badge.question').texture; this.mark.anchor.set(0.5);
    this.plan.addChild(this.tiles, this.ghost, this.mark);
    this.plan.visible = false;
  }

  reset(): void {
    for (const h of this.houses.values()) h.root.destroy({ children: true });
    for (const m of this.mines) m.s.destroy();
    for (const f of this.falling) f.s.destroy();
    this.houses.clear(); this.mines = []; this.falling = [];
    this.plan.visible = false;
  }

  /** Elävä maasto muuttui: kaivokset etsitään uudelleen. */
  terrain(tiles: Uint8Array): void {
    const found = blocks(tiles, T.MINE, 2).map((m) => ({ x: m.x + 1, y: m.y + 1 }));
    if (found.length === this.mines.length && found.every((c, i) => c.x === this.mines[i].c.x && c.y === this.mines[i].c.y)) return;
    for (const m of this.mines) m.s.destroy();
    this.mines = found.map((c) => {
      const s = new Sprite();
      dress(s, this.art, 'mine.colour');
      s.position.set(c.x * U, c.y * U); s.zIndex = c.y + 0.6;
      this.layer.addChild(s);
      return { s, c };
    });
  }

  /** Kaataa puun, jonka kuva oli tässä kohdassa. */
  fell(tree: { texture: Texture; x: number; y: number; anchorX: number; anchorY: number; scaleX: number }, now: number): void {
    if (this.falling.length > 12) return;
    const s = new Sprite(tree.texture);
    s.anchor.set(tree.anchorX, tree.anchorY); s.position.set(tree.x, tree.y); s.scale.set(tree.scaleX);
    s.zIndex = tree.y / U;
    this.layer.addChild(s);
    this.falling.push({ s, born: now, side: hash(Math.round(tree.x), Math.round(tree.y), 5) < 0.5 ? -1 : 1, at: { x: tree.x / U, y: tree.y / U } });
  }

  /** Osuma rakennukseen. */
  hit(at: Vec, when: number): void {
    for (const h of this.houses.values()) if (!h.gone && h.contains(at, 0.7)) { h.hurt = when; return; }
  }

  frame(buildings: readonly BuildingView[], light: LightField, selected: number | null, tilePx: number, now: number): void {
    const keep = new Set<number>();
    for (const b of buildings) {
      keep.add(b.id);
      let h = this.houses.get(b.id);
      if (!h) { h = new House(this.art, b); this.houses.set(b.id, h); this.layer.addChild(h.root); }
      h.set(b, light, b.id === selected, tilePx, now);
    }
    for (const [id, h] of this.houses) if (!keep.has(id) && !h.collapse(now)) { h.root.destroy({ children: true }); this.houses.delete(id); }
    for (const m of this.mines) { const l = lit(light, m.c); m.s.alpha = l; m.s.visible = l > 0; }
    this.falling = this.falling.filter((f) => {
      const t = (now - f.born) / FALL_MS;
      if (t >= 1) { f.s.destroy(); return false; }
      const a = Math.min(1, t / 0.5) ** 2.6, shake = t < 0.12 ? Math.sin(now / 18) * 0.03 : 0, bounce = t > 0.5 && t < 0.66 ? Math.sin(((t - 0.5) / 0.16) * Math.PI) * 0.07 : 0;
      f.s.rotation = f.side * (a * 1.5 - bounce) + shake;
      f.s.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      return true;
    });
  }

  /** Sijoitettava rakennus hiiren kohdalla. known antaa ruudun maaston sellaisena kuin pelaaja sen tietää. */
  place(p: Overlay['placing'], buildings: readonly BuildingView[], known: (i: number) => number, tilePx: number, now: number): void {
    this.plan.visible = !!p;
    if (!p) return;
    const size = BUILDINGS[p.kind].size, px = U / tilePx, g = this.tiles, unknown = p.result === 'unknown';
    const bad: boolean[] = [];
    for (let i = 0; i < size * size; i++) {
      const x = p.at.x + (i % size), y = p.at.y + ((i / size) | 0);
      bad.push(x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE || known(y * MAP_SIZE + x) !== T.GRASS
        || buildings.some((b) => x >= b.x && y >= b.y && x < b.x + b.size && y < b.y + b.size));
    }
    const ok = p.result === 'ok', all = unknown || !bad.includes(true); // jos syy ei ole maastossa, koko ala on punainen
    g.clear();
    for (let i = 0; i < size * size; i++) {
      const x = (p.at.x + (i % size)) * U, y = (p.at.y + ((i / size) | 0)) * U, red = !ok && (all || bad[i]);
      if (unknown) g.rect(x, y, U, U).fill({ color: 0xf0dfae, alpha: 0.62 });
      g.roundRect(x + 1.5, y + 1.5, U - 3, U - 3, 4).fill({ color: red ? 0xc8321f : 0x3f9a35, alpha: unknown ? 0.34 : 0.42 })
        .stroke({ width: Math.max(1.6, 1.5 * px), color: red ? 0x8e1a0e : 0x1f5f20, alpha: 0.85 });
    }
    const c = { x: p.at.x + size / 2, y: p.at.y + size / 2 };
    dress(this.ghost, this.art, `building.${p.kind}.done.${unknown ? 'ink' : 'colour'}`);
    this.ghost.position.set(c.x * U, c.y * U);
    this.ghost.alpha = (unknown ? 0.6 : 0.68) + 0.06 * Math.sin(now / 260);
    this.ghost.tint = ok ? 0xe4ffd8 : unknown ? 0xffc9ae : 0xff9f8c;
    this.mark.visible = unknown;
    if (unknown) { this.mark.position.set(c.x * U, c.y * U); this.mark.scale.set((Math.max(0.9, 26 * px / U) * U) / this.mark.texture.width); }
  }
}
