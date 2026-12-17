// Ammukset, osumat ja räjähdykset. Kaikki piirretään joka kuvassa leimoina: mitään ei jää siivottavaksi.
import { Container } from 'pixi.js';
import { FIREBALL } from '../sim/data';
import type { HitView, Vec } from '../sim/types';
import { BLASTS, FIREBALLS, type Art, type ArtName } from './art';
import { hash } from './pen';
import { Stamps } from './stamps';

export const BODY = 0.42;           // vartalon korkeus maasta ruutuina
const SCORCH_MS = 9000, MAX = 220;
/** Lentonopeus ruutuina sekunnissa, kaaren korkeus suhteessa matkaan ja kuvan koko. */
const FLIGHT = { arrow: { speed: 17, arc: 0.2, top: 1.3 }, cannon: { speed: 19, arc: 0.07, top: 0.7 }, stone: { speed: 10, arc: 0.36, top: 3.6 }, bomb: { speed: 0, arc: 0, top: 0 }, magic: { speed: 26, arc: 0.1, top: 0.5 }, heal: { speed: 24, arc: 0.12, top: 0.55 }, fireball: { speed: FIREBALL.speed, arc: 0, top: 0 } } as const;
const FLASH_MS = 420, HEAL_MS = 680, FLARE_MS = 190, PINK = 0xd9b0ff, EMBER = 0xffc65c, EMERALD = 0x4ee68a, HEAL_GOLD = 0xfff0a0;

interface Shot { kind: Exclude<HitView['kind'], 'melee'>; from: Vec; to: Vec; born: number; ms: number }
interface Boom { at: Vec; born: number; ms: number; splash: number; fire: number; seed: number; air: boolean }

export class Effects {
  readonly under = new Container(); // palojäljet maassa
  readonly over = new Container();
  private low: Stamps;
  private high: Stamps;
  private shots: Shot[] = [];
  private booms: Boom[] = [];
  private flashes: { at: Vec; angle: number; born: number }[] = [];
  private flares: { at: Vec; angle: number; born: number; seed: number }[] = []; // tulipallon laukaisuleimahdus
  private glints: { at: Vec; born: number; seed: number }[] = []; // loitsun välähdykset
  private heals: { at: Vec; born: number; seed: number }[] = [];  // parannusloitsun purkaukset
  private seed = 0;

  constructor(art: Art) { this.low = new Stamps(art, this.under); this.high = new Stamps(art, this.over); }
  reset(): void { this.shots = []; this.booms = []; this.flashes = []; this.flares = []; this.glints = []; this.heals = []; }

  /** Lisää osuman. lift ja aim ovat lähtö- ja osumakohdan korkeudet maasta. Palauttaa hetken, jolloin isku osuu. */
  add(h: HitView, from: Vec, aim: number, now: number): number {
    const to = { x: h.to.x, y: h.to.y - aim }, rise = h.kind === 'bomb' && h.from.x === h.to.x && h.from.y === h.to.y; // pintaan nouseva M.O.L.E räjäyttää maan heti
    let land = now + (rise ? 0 : 90);
    if (h.kind !== 'melee' && !rise) {
      const f = FLIGHT[h.kind], len = Math.hypot(to.x - from.x, to.y - from.y);
      const ms = h.kind === 'bomb' ? 520 : h.kind === 'magic' || h.kind === 'heal' ? Math.max(140, Math.min(280, (len / f.speed) * 1000)) : h.kind === 'fireball' ? Math.max(70, (len / f.speed) * 1000) : Math.max(h.kind === 'stone' ? 380 : 120, (len / f.speed) * 1000);
      if (this.shots.length < MAX) this.shots.push({ kind: h.kind, from, to, born: now, ms });
      if (h.kind === 'cannon') this.flashes.push({ at: from, angle: Math.atan2(to.y - from.y, to.x - from.x), born: now });
      if (h.kind === 'fireball') this.flares.push({ at: from, angle: Math.atan2(to.y - from.y, to.x - from.x), born: now, seed: this.seed++ });
      land = now + ms;
    }
    if (h.kind === 'magic') { if (this.glints.length < MAX) this.glints.push({ at: to, born: land, seed: this.seed++ }); return land; }
    if (h.kind === 'heal') { if (this.heals.length < MAX) this.heals.push({ at: to, born: land, seed: this.seed++ }); return land; }
    const dx = to.x - from.x, l = Math.hypot(dx, to.y - from.y) || 1;
    if (this.booms.length > MAX) this.booms.shift();
    this.booms.push({
      at: h.splash > 0 ? { x: h.to.x, y: h.to.y } : { x: to.x - (dx / l) * 0.22, y: to.y }, born: land, ms: h.splash > 0 ? SCORCH_MS : 210,
      splash: h.splash, fire: rise ? 0.4 : h.kind === 'fireball' ? 2 : h.kind === 'cannon' || h.kind === 'bomb' ? 1 : h.kind === 'stone' ? 0.55 : 0, seed: this.seed++, air: aim > 1,
    });
    return land;
  }
  /** Maa pöllähtää: M.O.L.E kaivautuu tai nousee. */
  burst(at: Vec, size: number, now: number): void { this.booms.push({ at, born: now, ms: 900, splash: size, fire: 0, seed: this.seed++, air: false }); }

  frame(now: number, inView: (x: number, y: number) => boolean): void {
    const { low, high } = this;
    low.begin(); high.begin();
    this.booms = this.booms.filter((b) => now < b.born + b.ms);
    this.shots = this.shots.filter((s) => now < s.born + s.ms);
    this.flashes = this.flashes.filter((f) => now < f.born + 520);
    this.flares = this.flares.filter((f) => now < f.born + FLARE_MS);
    for (const b of this.booms) if (now >= b.born && inView(b.at.x, b.at.y)) { if (b.splash > 0) this.blast(b, now); else { const t = (now - b.born) / b.ms; high.put('impact', b.at.x, b.at.y, 0.45 + 0.75 * t, 1 - t * t, hash(b.seed, 3) * 6); } }
    for (const f of this.flashes) {
      const t = (now - f.born) / 520, co = Math.cos(f.angle), si = Math.sin(f.angle);
      if (t < 0.2) high.put('muzzle', f.at.x, f.at.y, 0.75 + t * 2, 1 - t, f.angle);
      for (let i = 0; i < 4; i++) high.put('dust', f.at.x + co * (0.3 + i * 0.28) * (0.5 + t), f.at.y + si * (0.3 + i * 0.28) * (0.5 + t) - 0.35 * t, 0.45 + 0.7 * t, 0.85 * (1 - t), i + t);
    }
    for (const f of this.flares) if (inView(f.at.x, f.at.y)) {
      const t = (now - f.born) / FLARE_MS;
      high.put('glow.white', f.at.x, f.at.y, 1.35 + 0.8 * t, 0.85 * (1 - t) ** 1.3, 0, 0xff922b, 'add');
      for (let i = 0; i < 5; i++) {
        const a = f.angle + (hash(f.seed, i) - 0.5) * 1.1, d = 0.2 + (0.65 + 0.45 * hash(f.seed, i + 9)) * Math.sqrt(t);
        high.put('spark', f.at.x + Math.cos(a) * d, f.at.y + Math.sin(a) * d, 0.65 * (1 - t * 0.5), 1 - t, a, EMBER, 'add');
      }
    }
    for (const s of this.shots) this.shot(s, now);
    this.glints = this.glints.filter((g) => now < g.born + FLASH_MS);
    for (const g of this.glints) if (now >= g.born && inView(g.at.x, g.at.y)) this.glint(g.at, (now - g.born) / FLASH_MS, g.seed);
    this.heals = this.heals.filter((g) => now < g.born + HEAL_MS);
    for (const g of this.heals) if (now >= g.born && inView(g.at.x, g.at.y)) this.healBurst(g.at, (now - g.born) / HEAL_MS, g.seed);
    low.end(); high.end();
  }

  /** Parannusloitsu osui: smaragdinvihreä hohto, laajeneva rengas ja ylös leijailevat parannusristit sekä tuikkeet. */
  private healBurst(at: Vec, t: number, seed: number): void {
    const st = this.high;
    this.low.put('ring', at.x, at.y + BODY * 0.85, 0.7 + 0.85 * Math.sqrt(t), 0.78 * (1 - t) ** 1.2, 0, EMERALD);
    st.put('glow.white', at.x, at.y, 1.45 + 0.95 * Math.sqrt(t), 0.72 * (1 - t) ** 1.25, 0, EMERALD, 'add');
    if (t < 0.55) st.put('glow.white', at.x, at.y, 0.9 + 0.45 * (t / 0.55), 0.55 * (1 - t / 0.55), 0, HEAL_GOLD, 'add');
    for (let i = 0; i < 7; i++) {
      const a = hash(seed, i + 10) * Math.PI * 2;
      const spread = 0.22 + 0.52 * hash(seed, i + 20);
      const lift = (0.35 + 0.85 * hash(seed, i + 30)) * t + 0.15 * Math.sqrt(t);
      const px = at.x + Math.cos(a) * spread * (0.75 + 0.45 * t);
      const py = at.y + Math.sin(a) * spread * 0.45 - lift;
      const fade = t < 0.15 ? t / 0.15 : (1 - (t - 0.15) / 0.85) ** 1.15;
      const isCross = i % 2 === 0;
      const tint = i % 3 === 0 ? HEAL_GOLD : EMERALD;
      const sc = (isCross ? 0.58 : 0.65) * (0.75 + 0.35 * hash(seed, i + 40)) * (1 - 0.35 * t);
      st.put(isCross ? 'heal.cross' : 'spark', px, py, sc, 0.95 * fade, isCross ? 0 : a + t * 1.4, tint, 'add');
    }
  }

  /** Loitsu osui: pieni violetti tähti ja muutama ulos lentävä tuike. */
  private glint(at: Vec, t: number, seed: number): void {
    const st = this.high, turn = hash(seed, 2) * 6;
    st.put('glow.white', at.x, at.y, 1.5 + 0.7 * t, 0.5 * (1 - t), 0, 0xa868f4);
    st.put('magic.flash', at.x, at.y, 0.5 + 0.35 * Math.sqrt(t), 0.9 * (1 - t) ** 1.2, turn + t * 0.5);
    for (let i = 0; i < 5; i++) {
      const a = turn + i * 1.257, d = 0.3 + 0.65 * Math.sqrt(t);
      st.put('spark', at.x + Math.cos(a) * d, at.y + Math.sin(a) * d * 0.8 - 0.2 * t, 0.75 * (1 - t * 0.6), 1 - t, a, PINK);
    }
  }

  private shot(s: Shot, now: number): void {
    const t = Math.max(0, (now - s.born) / s.ms), st = this.high;
    if (s.kind === 'bomb') { // putoaa kiihtyen
      const q = t * t;
      st.put('shadow', s.to.x, s.to.y, 0.4 + 0.5 * q, 0.35 + 0.5 * q);
      st.put('shot.bomb', s.from.x + (s.to.x - s.from.x) * t, s.from.y + (s.to.y - s.from.y) * q, 1, 1, 0.5 * Math.sin(t * 5));
      return;
    }
    const f = FLIGHT[s.kind], arc = Math.min(f.top, Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) * f.arc);
    const at = (q: number): Vec => ({ x: s.from.x + (s.to.x - s.from.x) * q, y: s.from.y + (s.to.y - s.from.y) * q - arc * 4 * q * (1 - q) });
    const p = at(t);
    if (s.kind === 'arrow') { const n = at(t + 0.04); st.put('arrow', p.x, p.y, 1, 1, Math.atan2(n.y - p.y, n.x - p.x)); return; }
    if (s.kind === 'magic') {
      const n = at(t + 0.04);
      st.put('magic.bolt', p.x, p.y, 1, 0.95, Math.atan2(n.y - p.y, n.x - p.x));
      for (let i = 1; i < 5; i++) if (t - i * 0.15 > 0) { const q = at(t - i * 0.15); st.put('spark', q.x + (hash(i, s.born | 0) - 0.5) * 0.3, q.y + (hash(i, s.born | 0, 1) - 0.5) * 0.3, 0.75 - i * 0.12, 0.9 - i * 0.17, i, PINK); }
      return;
    }
    if (s.kind === 'heal') {
      const n = at(t + 0.04), angle = Math.atan2(n.y - p.y, n.x - p.x);
      st.put('glow.white', p.x, p.y, 1.05, 0.55, 0, EMERALD, 'add');
      st.put('heal.bolt', p.x, p.y, 0.95, 0.95, angle);
      for (let i = 1; i < 6; i++) if (t - i * 0.13 > 0) {
        const q = at(t - i * 0.13);
        const sx = q.x + (hash(i, s.born | 0) - 0.5) * 0.28;
        const sy = q.y + (hash(i, s.born | 0, 1) - 0.5) * 0.28 - i * 0.03;
        st.put('spark', sx, sy, 0.72 - i * 0.1, 0.92 - i * 0.15, i * 0.8 + t * 2, i % 2 ? HEAL_GOLD : EMERALD, 'add');
      }
      return;
    }
    if (s.kind === 'fireball') {
      const angle = Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x), frame = Math.floor((now - s.born) / 38) % FIREBALLS;
      const nx = -Math.sin(angle), ny = Math.cos(angle);
      // Tulipallo valaisee maan altaan lentäessään
      this.low.put('glow.white', p.x, p.y + 0.55, 2.2, 0.34, 0, 0xff7a1a, 'add');
      // Savu- ja hehkuvana suoraan ammuksen takana
      for (let i = 6; i >= 1; i--) {
        const qt = t - i * 0.055;
        if (qt <= 0) continue;
        const q = at(qt), spread = (hash(i, s.born | 0) - 0.5) * (0.14 + i * 0.03), k = 1 - i / 7;
        if (i >= 3) st.put('smoke', q.x + nx * spread, q.y + ny * spread - (i - 2) * 0.04, 0.32 + i * 0.06, 0.34 * k, i + t * 3);
        st.put('glow.white', q.x + nx * spread * 0.5, q.y + ny * spread * 0.5, 0.95 * k + 0.25, 0.65 * k, 0, i <= 2 ? 0xffb838 : i <= 4 ? 0xf55e12 : 0xb82406, 'add');
        if (i % 2 === 1) st.put('spark', q.x + nx * spread * 1.6, q.y + ny * spread * 1.6, 0.6 * k + 0.15, 0.9 * k, angle + i, EMBER, 'add');
      }
      st.put(`shot.fireball.${frame}`, p.x, p.y, 1, 1, angle);
      st.put('glow.white', p.x, p.y, 1.35 + 0.12 * Math.sin(now * 0.05), 0.55, 0, 0xffaa30, 'add');
      return;
    }
    if (s.kind === 'stone') {
      st.put('shadow', p.x, s.from.y + (s.to.y - s.from.y) * t + BODY + 0.2, 0.7, 0.6);
      st.put('shot.stone', p.x, p.y, 1 + 0.35 * Math.sin(t * Math.PI), 1, t * 7);
      return;
    }
    for (let i = 3; i > 0; i--) { const q = at(Math.max(0, t - i * 0.05)); st.put('dust', q.x, q.y, 0.28 + i * 0.05, 0.5 - i * 0.12, i); }
    st.put('shot.cannon', p.x, p.y, 0.85);
  }

  /** Räjähdys, jonka koko on splash ruutua: leimahdus, kokkareet, savurengas ja palojälki. */
  private blast(b: Boom, now: number): void {
    const age = now - b.born, r = b.splash, st = this.high, { x, y } = b.at, turn = hash(b.seed, 1) * 6;
    if (!b.air) {
      const fade = Math.min(1, age / 120) * (b.fire ? Math.min(1, (b.ms - age) / 4000) : Math.max(0, 1 - age / 900));
      if (fade > 0) this.low.put('scorch', x, y, r * 1.05, fade * (b.fire ? 0.95 : 0.4), turn);
      if (b.fire === 2 && age < 480) this.low.put('glow.white', x, y, r * (1.8 + 0.6 * (age / 480)), 0.7 * (1 - age / 480) ** 1.5, 0, 0xff7818, 'add');
    }
    const d = age / 900;
    if (d < 1 && !b.air) st.put('clods', x, y + 0.15 - 0.7 * Math.sin(Math.min(1, d * 1.15) * Math.PI) * r * 0.5, r * (0.35 + 0.85 * Math.sqrt(d)), d < 0.6 ? 1 : 1 - (d - 0.6) / 0.4);
    const n = Math.round(7 + r * 3);
    if (d < 1) for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2, k = r * (0.25 + 0.75 * (1 - (1 - d) ** 2)) * (0.8 + 0.3 * hash(b.seed, i)), name: ArtName = b.fire >= 1 && i % 2 ? 'smoke' : 'dust';
      st.put(name, x + Math.cos(a) * k, y + Math.sin(a) * k * 0.66 - 0.5 * d, (0.55 + 0.75 * d) * (0.55 + r * 0.4), 0.92 * (1 - d) ** 1.1, a + d);
    }
    if (b.fire >= 1 && d < 1) for (let i = 0; i < 3; i++) st.put('smoke', x + (i - 1) * 0.35 * r, y - 0.3 - 1.5 * d * (1 + i * 0.2), (0.6 + 1.1 * d) * (0.5 + r * 0.45), 0.8 * (1 - d), i + d * 1.4);
    if (b.fire === 2) {
      const f = age / 420;
      if (f < 1) {
        const ease = Math.sqrt(f);
        st.put(`fire.blast.${b.seed % BLASTS}`, x, y - 0.15 - 0.22 * f, r * (0.48 + 0.68 * ease), f < 0.3 ? 1 : (1 - (f - 0.3) / 0.7) ** 1.25, turn + f * 0.25);
        if (age < 220) {
          const g = age / 220;
          st.put('glow.white', x, y - 0.15, r * (1.2 + 1.1 * Math.sqrt(g)), 0.95 * (1 - g) ** 1.3, 0, g < 0.4 ? 0xffe49c : 0xff8020, 'add');
        }
      }
      const sp = age / 650;
      if (sp < 1) for (let i = 0; i < 12; i++) {
        const a = turn + (i / 12) * Math.PI * 2 + (hash(b.seed, i + 20) - 0.5) * 0.35;
        const reach = r * (0.35 + 0.95 * Math.sqrt(sp)) * (0.75 + 0.45 * hash(b.seed, i + 40));
        const lift = -0.85 * Math.sin(sp * Math.PI) * (0.6 + 0.6 * hash(b.seed, i + 60));
        st.put('spark', x + Math.cos(a) * reach, y + Math.sin(a) * reach * 0.66 + lift, (0.75 - 0.35 * sp) * (0.8 + 0.4 * hash(b.seed, i)), (1 - sp) ** 1.1, a, i % 3 ? EMBER : 0xff7b24, 'add');
      }
      return;
    }
    const f = age / 260;
    if (b.fire && f < 1) st.put(`blast.${b.seed % BLASTS}`, x, y - 0.15, r * (0.55 + 0.6 * Math.sqrt(f)) * (0.6 + 0.4 * b.fire), f < 0.4 ? 1 : 1 - (f - 0.4) / 0.6, turn);
    else if (!b.fire && f < 1) st.put('impact', x, y - 0.1, r * (0.7 + 0.9 * f), 1 - f, turn);
  }
}

