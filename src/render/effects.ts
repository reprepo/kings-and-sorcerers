// Ammukset, osumat ja räjähdykset. Kaikki piirretään joka kuvassa leimoina: mitään ei jää siivottavaksi.
import { Container } from 'pixi.js';
import type { HitView, ShotView, UnitKind, Vec } from '../sim/types';
import { BLASTS, FIREBALLS, SPLASHES, WRECKS, type Art, type ArtName } from './art';
import { hash } from './pen';
import { Stamps } from './stamps';

export const BODY = 0.42;           // vartalon korkeus maasta ruutuina
const SCORCH_MS = 9000, MAX = 220;
/** Lentonopeus ruutuina sekunnissa, kaaren korkeus suhteessa matkaan ja kuvan koko. */
const FLIGHT = {
  arrow: { speed: 17, arc: 0.2, top: 1.3 }, magic: { speed: 26, arc: 0.1, top: 0.5 }, bolt: { speed: 20, arc: 0, top: 0 }, heal: { speed: 24, arc: 0.12, top: 0.55 },
  gun: { speed: 36, arc: 0, top: 0 }, rocket: { speed: 14, arc: 0.14, top: 0.9 },
  shell: { speed: 24, arc: 0.06, top: 0.45 }, // laivan tykinkuula, joka osuu heti simulaatiossa
} as const;
/** Laivat, joiden tykit osuvat heti (ei lentävää ammusta simulaatiossa). Lippulaiva ampuu kaksi kuulaa kerralla. */
const SHIP_GUNS: Partial<Record<UnitKind, { balls: number; size: number }>> = {
  fighterShip: { balls: 1, size: 0.75 }, antiAirShip: { balls: 1, size: 0.7 }, flagship: { balls: 2, size: 0.9 },
  transportShip: { balls: 1, size: 0.55 },
};
const SMALL_SCORCH_MS = 3500; // nopean kanuunan palojälki: jäljet eivät kasaannu tiheässä tulessa
const SPLASH_MS = 900, WRECK_MS = 5200, FLAK_MS = 700, DIVE_MS = 900;
const LAST_LEG_MS = 50; // osuva ammus lentää viimeisen askeleensa loppuun tässä ajassa
const FLASH_MS = 420, HEAL_MS = 680, ZAP_MS = 240, BOLT_MS = 620, FLARE_MS = 190, GUN_FLASH_MS = 70, POP_MS = 230, BURST_MS = 1350, PINK = 0xd9b0ff, EMBER = 0xffc65c, EMERALD = 0x4ee68a, AZURE = 0x4aa8ff, ICE = 0xbfe6ff, HEAL_GOLD = 0xfff0a0;

/** Nuoli, energiaisku, loitsu, luotivana tai ilotulitusraketti, joka lentää vain kuvassa. Räjähtävät ammukset lentävät simulaatiossa (ShotView). */
interface Shot { kind: keyof typeof FLIGHT; from: Vec; to: Vec; born: number; ms: number; seed: number }
/** Ilotulitteen purkaus ilmassa: r = säde ruutuina. */
interface Burst { at: Vec; born: number; r: number; seed: number }
/** Osuneen ammuksen viimeinen askel: se ei ole enää näkymässä, mutta räjähdys on vasta askeleen lopussa. */
interface LastLeg { kind: ShotView['kind']; from: Vec; to: Vec; z: number; born: number; seed: number }
/** seen = paikka, jossa ammus tuli näkyviin (vana ei ulotu sen taakse), shift = kuvan lähtöpaikka simulaation lähtöpaikkaan nähden. */
interface Flight { seen: Vec; shift: Vec | null; seed: number }
interface Boom { at: Vec; born: number; ms: number; splash: number; fire: number; seed: number; air: boolean; wet: boolean; big?: boolean }
/** Vesipatsas: size = korkeus suhteessa tavalliseen, foam = vaahtorengas leviää. */
interface Spray { at: Vec; born: number; size: number; seed: number }

export class Effects {
  readonly under = new Container(); // palojäljet maassa
  readonly over = new Container();
  private low: Stamps;
  private high: Stamps;
  private shots: Shot[] = [];
  private legs: LastLeg[] = [];
  private flying: readonly ShotView[] = [];
  private flights = new Map<number, Flight>();
  private alpha = 1;
  private booms: Boom[] = [];
  private flashes: { at: Vec; angle: number; born: number; size?: number }[] = [];
  private flares: { at: Vec; angle: number; born: number; seed: number }[] = []; // tulipallon laukaisuleimahdus
  private glints: { at: Vec; born: number; seed: number }[] = []; // loitsun välähdykset
  private zaps: { at: Vec; born: number; seed: number }[] = [];   // energiaiskun osumat
  private bolts: { at: Vec; lift: number; born: number; seed: number }[] = []; // säävelhon salamat
  private heals: { at: Vec; born: number; seed: number }[] = [];  // parannusloitsun purkaukset
  private guns: { at: Vec; angle: number; born: number }[] = [];  // hävittäjän suuliekit
  private pops: { at: Vec; born: number; seed: number }[] = [];   // luotien osumat
  private bursts: Burst[] = [];                                    // ilotulitteet
  private sprays: Spray[] = [];                                    // vesipatsaat
  private wrecks: { at: Vec; born: number; seed: number }[] = [];  // palavat hylynkappaleet tulilaivan räjähdyksen jälkeen
  private flak: { at: Vec; born: number; seed: number }[] = [];    // ilmatorjunnan tuprahdukset
  private dives: { at: Vec; born: number; up: boolean; seed: number }[] = []; // sukellusveneen sukellus ja pintaan nousu
  private seed = 0;
  /** Onko kohta avovettä. Asetetaan joka kuvassa (units.ts). */
  wet: (x: number, y: number) => boolean = () => false;

  constructor(art: Art) { this.low = new Stamps(art, this.under); this.high = new Stamps(art, this.over); }
  reset(): void { this.shots = []; this.legs = []; this.flying = []; this.flights.clear(); this.booms = []; this.flashes = []; this.flares = []; this.glints = []; this.zaps = []; this.bolts = []; this.heals = []; this.guns = []; this.pops = []; this.bursts = []; this.sprays = []; this.wrecks = []; this.flak = []; this.dives = []; }

  /** Lisää osuman. lift ja aim ovat lähtö- ja osumakohdan korkeudet maasta. shooter = ampujan laji, jos se tiedetään (laivan tykki).
   *  Palauttaa hetken, jolloin isku osuu. */
  add(h: HitView, from: Vec, aim: number, now: number, shooter?: UnitKind): number {
    const to = { x: h.to.x, y: h.to.y - aim }, rise = h.kind === 'bomb' && h.z === undefined; // pintaan nouseva M.O.L.E räjäyttää maan heti
    const gun = h.kind === 'cannon' && h.z === undefined && shooter ? SHIP_GUNS[shooter] : undefined;
    if (gun) return this.broadside(h, from, to, aim > 1, gun, now);
    if (h.kind === 'lightning') { if (this.bolts.length < MAX) this.bolts.push({ at: to, lift: aim, born: now, seed: this.seed++ }); return now; }
    let land = now + (rise ? 0 : 90);
    if (h.z !== undefined) {
      land = now + LAST_LEG_MS;
      if (this.legs.length < MAX) this.legs.push({ kind: h.kind as ShotView['kind'], from: h.from, to: h.to, z: h.z, born: now, seed: this.seed++ });
    } else if (h.kind in FLIGHT) {
      const kind = h.kind as Shot['kind'], f = FLIGHT[kind], len = Math.hypot(to.x - from.x, to.y - from.y), fly = (len / f.speed) * 1000;
      const ms = kind === 'gun' ? Math.max(60, Math.min(200, fly)) : kind === 'rocket' ? Math.max(420, Math.min(700, fly)) : kind === 'arrow' || kind === 'bolt' ? Math.max(120, fly) : Math.max(140, Math.min(280, fly));
      if (this.shots.length < MAX) this.shots.push({ kind, from, to, born: now, ms, seed: this.seed++ });
      land = now + ms;
    }
    if (h.kind === 'gun') {
      if (this.guns.length < MAX) this.guns.push({ at: from, angle: Math.atan2(to.y - from.y, to.x - from.x), born: now });
      if (this.pops.length < MAX) this.pops.push({ at: to, born: land, seed: this.seed++ });
      return land;
    }
    if (h.kind === 'rocket') { if (this.bursts.length < MAX) this.bursts.push({ at: to, born: land, r: Math.max(0.8, h.splash), seed: this.seed++ }); return land; }
    if (h.kind === 'magic') { if (this.glints.length < MAX) this.glints.push({ at: to, born: land, seed: this.seed++ }); return land; }
    if (h.kind === 'bolt') { if (this.zaps.length < MAX) this.zaps.push({ at: to, born: land, seed: this.seed++ }); return land; }
    if (h.kind === 'heal') { if (this.heals.length < MAX) this.heals.push({ at: to, born: land, seed: this.seed++ }); return land; }
    const dx = to.x - from.x, l = Math.hypot(dx, to.y - from.y) || 1;
    if (this.booms.length > MAX) this.booms.shift();
    const wet = h.splash > 0 && aim <= 1 && this.wet(h.to.x, h.to.y);
    // Tulilaiva räjähtää paikallaan (from = to) merellä: iso tulipatsas, höyry ja palavia hylynkappaleita.
    const big = h.kind === 'fireball' && wet && h.from.x === h.to.x && h.from.y === h.to.y;
    this.booms.push({
      at: h.splash > 0 ? { x: h.to.x, y: h.to.y } : { x: to.x - (dx / l) * 0.22, y: to.y }, born: land, ms: h.splash > 0 ? (wet ? (big ? WRECK_MS : 1400) : h.kind === 'cannon' && h.splash < 1 ? SMALL_SCORCH_MS : SCORCH_MS) : 210,
      splash: h.splash, fire: rise ? 0.4 : h.kind === 'fireball' ? 2 : h.kind === 'cannon' || h.kind === 'bomb' ? 1 : h.kind === 'stone' ? 0.55 : 0, seed: this.seed++, air: aim > 1, wet, big,
    });
    if (wet) this.spray(h.to, land, Math.max(0.8, h.splash * (big ? 1.25 : 0.9)));
    if (big) for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + hash(this.seed, i) * 0.8, d = h.splash * (0.35 + 0.5 * hash(this.seed, i + 7));
      const at = { x: h.to.x + Math.cos(a) * d, y: h.to.y + Math.sin(a) * d * 0.66 };
      if (this.wet(at.x, at.y) && this.wrecks.length < MAX) this.wrecks.push({ at, born: land + 120 + i * 40, seed: this.seed++ });
    }
    return land;
  }

  /** Laivan tykit (osuvat heti simulaatiossa): suuliekki ja savu laidalla, kuula lentää, ja perillä osuma, vesipatsas tai ilmassa
   *  ilmatorjunnan tuprahdus. Lippulaiva ampuu kaksi kuulaa, joista toinen nostaa vesipatsaan laivan viereen. */
  private broadside(h: HitView, from: Vec, to: Vec, air: boolean, gun: { balls: number; size: number }, now: number): number {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    let first = now;
    for (let i = 0; i < gun.balls; i++) {
      const born = now + i * 90, len = Math.hypot(to.x - from.x, to.y - from.y), ms = Math.max(90, Math.min(320, (len / FLIGHT.shell.speed) * 1000));
      const off = i ? { x: (hash(this.seed, 3) - 0.5) * 0.9, y: 0.35 + hash(this.seed, 4) * 0.3 } : { x: 0, y: 0 };
      const end = { x: to.x + off.x, y: to.y + off.y };
      if (this.flashes.length < MAX) this.flashes.push({ at: from, angle, born, size: gun.size });
      if (this.shots.length < MAX) this.shots.push({ kind: 'shell', from, to: end, born, ms, seed: this.seed++ });
      const land = born + ms;
      if (i === 0) first = land;
      if (air) { if (this.flak.length < MAX) this.flak.push({ at: end, born: land, seed: this.seed++ }); continue; }
      if (i === 0) {
        this.booms.push({ at: { x: to.x, y: to.y }, born: land, ms: 210, splash: 0, fire: 1, seed: this.seed++, air: false, wet: false });
        // Osuman viereen nousee pieni roiske: kuula osuu laivan kylkeen vesirajassa.
        const side = { x: h.to.x + (hash(this.seed, 5) - 0.5) * 0.6, y: h.to.y + 0.3 };
        if (this.wet(side.x, side.y)) this.spray(side, land + 40, 0.4 * gun.size);
      } else if (this.wet(h.to.x + off.x, h.to.y + off.y)) this.spray({ x: h.to.x + off.x, y: h.to.y + off.y }, land, 0.6);
    }
    return first;
  }

  private spray(at: Vec, born: number, size: number): void { if (this.sprays.length < MAX) this.sprays.push({ at: { x: at.x, y: at.y }, born, size, seed: this.seed++ }); }

  /** Sukellusvene sukeltaa (up = false) tai nousee pintaan: kuplia, vaahtoa ja pieni loiskahdus. */
  dive(at: Vec, up: boolean, now: number): void { if (this.dives.length < MAX) this.dives.push({ at, born: now, up, seed: this.seed++ }); }
  /** Maa pöllähtää: M.O.L.E kaivautuu tai nousee. */
  burst(at: Vec, size: number, now: number): void { this.booms.push({ at, born: now, ms: 900, splash: size, fire: 0, seed: this.seed++, air: false, wet: false }); }

  frame(now: number, inView: (x: number, y: number) => boolean): void {
    const { low, high } = this;
    low.begin(); high.begin();
    this.booms = this.booms.filter((b) => now < b.born + b.ms);
    this.shots = this.shots.filter((s) => now < s.born + s.ms);
    this.flashes = this.flashes.filter((f) => now < f.born + 520);
    this.flares = this.flares.filter((f) => now < f.born + FLARE_MS);
    for (const b of this.booms) if (now >= b.born && inView(b.at.x, b.at.y)) { if (b.splash > 0) this.blast(b, now); else { const t = (now - b.born) / b.ms; high.put('impact', b.at.x, b.at.y, 0.45 + 0.75 * t, 1 - t * t, hash(b.seed, 3) * 6); } }
    for (const f of this.flashes) {
      const t = (now - f.born) / 520, co = Math.cos(f.angle), si = Math.sin(f.angle), k = f.size ?? 1;
      if (t < 0) continue;
      if (t < 0.2) high.put('muzzle', f.at.x, f.at.y, (0.75 + t * 2) * k, 1 - t, f.angle);
      for (let i = 0; i < 4; i++) high.put(f.size ? 'smoke' : 'dust', f.at.x + co * (0.3 + i * 0.28) * (0.5 + t) * k, f.at.y + si * (0.3 + i * 0.28) * (0.5 + t) * k - 0.35 * t, (0.45 + 0.7 * t) * k, 0.85 * (1 - t), i + t);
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
    for (const s of this.flying) if (inView(s.x, s.y)) this.flight(s, now);
    this.legs = this.legs.filter((l) => now < l.born + LAST_LEG_MS);
    for (const l of this.legs) {
      const t = (now - l.born) / LAST_LEG_MS, g = { x: l.from.x + (l.to.x - l.from.x) * t, y: l.from.y + (l.to.y - l.from.y) * t };
      this.missile(l.kind, { x: g.x, y: g.y - l.z + (l.z - Math.min(l.z, BODY)) * t }, g, Math.atan2(l.to.y - l.from.y, l.to.x - l.from.x), 0, 1, l.seed, now);
    }
    this.glints = this.glints.filter((g) => now < g.born + FLASH_MS);
    for (const g of this.glints) if (now >= g.born && inView(g.at.x, g.at.y)) this.glint(g.at, (now - g.born) / FLASH_MS, g.seed);
    this.zaps = this.zaps.filter((g) => now < g.born + ZAP_MS);
    for (const g of this.zaps) if (now >= g.born && inView(g.at.x, g.at.y)) this.zap(g.at, (now - g.born) / ZAP_MS, g.seed);
    this.bolts = this.bolts.filter((g) => now < g.born + BOLT_MS);
    for (const g of this.bolts) if (inView(g.at.x, g.at.y)) this.lightning(g.at, g.lift, (now - g.born) / BOLT_MS, g.seed);
    this.heals = this.heals.filter((g) => now < g.born + HEAL_MS);
    for (const g of this.heals) if (now >= g.born && inView(g.at.x, g.at.y)) this.healBurst(g.at, (now - g.born) / HEAL_MS, g.seed);
    this.guns = this.guns.filter((g) => now < g.born + GUN_FLASH_MS);
    for (const g of this.guns) if (inView(g.at.x, g.at.y)) {
      const t = (now - g.born) / GUN_FLASH_MS;
      high.put('glow.white', g.at.x, g.at.y, 0.55 + 0.3 * t, 0.9 * (1 - t), 0, 0xffd77a, 'add');
      high.put('spark', g.at.x + Math.cos(g.angle) * 0.18, g.at.y + Math.sin(g.angle) * 0.18, 0.55, 1 - t, g.angle + now * 0.05, 0xfff3c4, 'add');
    }
    this.pops = this.pops.filter((g) => now < g.born + POP_MS);
    for (const g of this.pops) if (now >= g.born && inView(g.at.x, g.at.y)) this.pop(g.at, (now - g.born) / POP_MS, g.seed);
    this.bursts = this.bursts.filter((b) => now < b.born + BURST_MS);
    for (const b of this.bursts) if (now >= b.born && inView(b.at.x, b.at.y)) this.firework(b, now);
    this.sprays = this.sprays.filter((g) => now < g.born + SPLASH_MS);
    for (const g of this.sprays) if (now >= g.born && inView(g.at.x, g.at.y)) this.water(g, (now - g.born) / SPLASH_MS);
    this.wrecks = this.wrecks.filter((g) => now < g.born + WRECK_MS);
    for (const g of this.wrecks) if (now >= g.born && inView(g.at.x, g.at.y)) this.wreck(g.at, (now - g.born) / WRECK_MS, g.seed, now);
    this.flak = this.flak.filter((g) => now < g.born + FLAK_MS);
    for (const g of this.flak) if (now >= g.born && inView(g.at.x, g.at.y)) this.puff(g.at, (now - g.born) / FLAK_MS, g.seed);
    this.dives = this.dives.filter((g) => now < g.born + DIVE_MS);
    for (const g of this.dives) if (now >= g.born && inView(g.at.x, g.at.y)) this.bubbles(g.at, (now - g.born) / DIVE_MS, g.up, g.seed);
    low.end(); high.end();
  }

  /** Vesipatsas nousee ja romahtaa, ja vaahtorengas leviää. */
  private water(g: Spray, t: number): void {
    const rise = t < 0.35 ? Math.sqrt(t / 0.35) : 1 - ((t - 0.35) / 0.65) ** 1.4, k = g.size;
    this.low.put('foam', g.at.x, g.at.y, k * (0.6 + 1.1 * Math.sqrt(t)), 0.85 * (1 - t), 0);
    if (rise > 0.02) this.high.put(`splash.${g.seed % SPLASHES}`, g.at.x, g.at.y + 0.05, k * (0.75 + 0.15 * t), Math.min(1, rise * 1.4) * (1 - t * 0.6), (hash(g.seed, 2) - 0.5) * 0.15, 0xffffff, 'normal', hash(g.seed, 3) < 0.5);
    // Putoavat pisarat
    if (t > 0.3) for (let i = 0; i < 4; i++) {
      const a = (hash(g.seed, i + 10) - 0.5) * 2.4, d = k * (0.3 + 0.5 * t);
      this.high.put('spark', g.at.x + Math.sin(a) * d, g.at.y - k * 1.1 * (1 - t) + 0.6 * t * t, 0.35 * k, 0.8 * (1 - t), a, 0xe4f6ff);
    }
  }

  /** Tulilaivan jälkeen kelluva palava hylynkappale: liekki hiipuu, savu nousee ja kappale painuu veteen. */
  private wreck(at: Vec, t: number, seed: number, now: number): void {
    const bob = Math.sin(now / 420 + seed) * 0.03, sink = t > 0.75 ? (t - 0.75) / 0.25 : 0;
    this.low.put('foam', at.x, at.y + 0.05, 0.55, 0.45 * (1 - t), 0);
    this.high.put(`wreck.${seed % WRECKS}`, at.x, at.y + bob + sink * 0.25, 0.75, 1 - sink, (hash(seed, 1) - 0.5) * 0.4, 0xffffff, 'normal', hash(seed, 2) < 0.5);
    if (t < 0.8) {
      this.high.put('glow.white', at.x, at.y - 0.2, 0.9, 0.45 * (1 - t / 0.8), 0, 0xff8a24, 'add');
      for (let i = 0; i < 2; i++) {
        const q = ((now / 1300 + i * 0.5 + hash(seed, 4)) % 1);
        this.high.put('smoke', at.x + (hash(seed, i + 5) - 0.5) * 0.3 + q * 0.25, at.y - 0.4 - q * 1.3, 0.35 + q * 0.6, 0.5 * (1 - q) * (1 - t), i + q);
      }
    }
  }

  /** Ilmatorjunnan kuula räjähtää ilmassa: oranssi välähdys ja musta savutuprahdus. */
  private puff(at: Vec, t: number, seed: number): void {
    const st = this.high, turn = hash(seed, 1) * 6;
    if (t < 0.3) st.put('glow.white', at.x, at.y, 0.8 + t, 0.9 * (1 - t / 0.3), 0, 0xffb347, 'add');
    for (let i = 0; i < 5; i++) {
      const a = turn + i * 1.26, d = 0.12 + 0.4 * Math.sqrt(t);
      st.put('smoke', at.x + Math.cos(a) * d, at.y + Math.sin(a) * d * 0.8 + 0.15 * t, 0.35 + 0.45 * t, 0.85 * (1 - t), a, 0x3a3633);
    }
    for (let i = 0; i < 3; i++) { const a = turn + i * 2.1; st.put('spark', at.x + Math.cos(a) * 0.4 * t, at.y + Math.sin(a) * 0.4 * t + 0.3 * t * t, 0.4, 1 - t, a, 0xff9a2e); }
  }

  /** Sukellus: kuplia nousee ja vaahtorengas leviää. Pintaan noustessa vettä valuu ja pieni roiske. */
  private bubbles(at: Vec, t: number, up: boolean, seed: number): void {
    this.low.put('foam', at.x, at.y, 0.7 + 0.9 * Math.sqrt(t), 0.8 * (1 - t), 0);
    for (let i = 0; i < 7; i++) {
      const q = (t * 1.6 + hash(seed, i)) % 1, a = hash(seed, i + 20) * Math.PI * 2, d = 0.2 + 0.6 * hash(seed, i + 30);
      this.high.put('spark', at.x + Math.cos(a) * d, at.y + Math.sin(a) * d * 0.5 - q * 0.25, 0.28 + 0.15 * q, (1 - q) * (1 - t), 0, 0xeaf8ff);
    }
    if (up && t < 0.5) this.high.put(`splash.${seed % SPLASHES}`, at.x, at.y + 0.05, 0.45 * (1 - t), 1 - t * 2);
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

  /** Luoti osui: pieni välähdys, kolme kipinää ja savunhiven. */
  private pop(at: Vec, t: number, seed: number): void {
    const st = this.high, turn = hash(seed, 5) * 6;
    if (t < 0.5) st.put('glow.white', at.x, at.y, 0.5 + 0.4 * t, 0.85 * (1 - t * 2), 0, 0xffc65c, 'add');
    st.put('dust', at.x, at.y - 0.15 * t, 0.3 + 0.35 * t, 0.6 * (1 - t), turn);
    for (let i = 0; i < 3; i++) {
      const a = turn + i * 2.094, d = 0.08 + 0.32 * Math.sqrt(t);
      st.put('spark', at.x + Math.cos(a) * d, at.y + Math.sin(a) * d * 0.8 + 0.2 * t * t, 0.5 * (1 - t * 0.5), 1 - t, a, 0xff9a2e);
    }
  }

  /** Ilotulite: valkoinen leimahdus, kaksivärinen kipinärengas, hehku ja hitaasti putoava kimallus. Värit arvotaan siemenestä. */
  private firework(b: Burst, now: number): void {
    const st = this.high, age = now - b.born, t = age / BURST_MS, { x, y } = b.at, r = b.r;
    const h1 = hash(b.seed, 1) * 360, c1 = hue(h1), c2 = hue(h1 + 110 + hash(b.seed, 2) * 140), turn = hash(b.seed, 3) * 6;
    if (age < 170) { const g = age / 170; st.put('glow.white', x, y, r * (0.7 + 0.9 * g), 0.95 * (1 - g) ** 1.3, 0, 0xfff6dc, 'add'); }
    st.put('glow.white', x, y, r * (1.6 + 0.8 * Math.sqrt(t)), 0.4 * (1 - t) ** 1.8, 0, c1);
    const open = 1 - (1 - Math.min(1, t * 1.7)) ** 3, fall = 0.75 * t * t, fade = t < 0.7 ? 1 : (1 - t) / 0.3;
    const n = 18;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2 + (hash(b.seed, i + 10) - 0.5) * 0.2, v = r * (0.9 + 0.2 * hash(b.seed, i + 30));
      const ring = (k: number): Vec => ({ x: x + Math.cos(a) * v * open * k, y: y + Math.sin(a) * v * open * k * 0.85 + fall * k });
      const p = ring(1), q = ring(0.8), tint = i % 2 ? c1 : c2;
      st.put('spark', q.x, q.y, 0.55 * (1 - 0.4 * t), 0.6 * fade, a, tint);
      st.put('spark', p.x, p.y, 0.88 * (1 - 0.45 * t), fade, a + t * 3, tint);
      if (t < 0.45) st.put('spark', p.x, p.y, 0.3, 1 - t / 0.45, a, 0xffffff, 'add');
    }
    for (let i = 0; i < 9; i++) {
      const a = turn + 0.35 + (i / 9) * Math.PI * 2, v = r * 0.5 * open;
      st.put('spark', x + Math.cos(a) * v, y + Math.sin(a) * v * 0.85 + fall * 0.6, 0.66 * (1 - 0.5 * t), fade * 0.9, a, c2);
    }
    if (t > 0.3) for (let i = 0; i < 12; i++) {
      const a = turn + (i / 12) * Math.PI * 2 + 0.13, v = r * (0.55 + 0.4 * hash(b.seed, i + 50)), k = (t - 0.3) / 0.7;
      const tw = 0.5 + 0.5 * Math.sin(now * 0.028 + i * 1.7);
      st.put('spark', x + Math.cos(a) * v, y + Math.sin(a) * v * 0.85 + 0.35 + 1.1 * k ** 1.4, 0.3, tw * (1 - k), i, i % 3 ? 0xfff0a0 : 0xffffff, 'add');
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

  /** Energiaisku osui: pieni sininen leimahdus ja kolme kipinää. Selvästi loitsun välähdystä pienempi. */
  private zap(at: Vec, t: number, seed: number): void {
    const st = this.high, turn = hash(seed, 3) * 6;
    st.put('glow.white', at.x, at.y, 0.7 + 0.5 * t, 0.75 * (1 - t), 0, AZURE, 'add');
    for (let i = 0; i < 3; i++) {
      const a = turn + i * 2.094, d = 0.1 + 0.35 * Math.sqrt(t);
      st.put('spark', at.x + Math.cos(a) * d, at.y + Math.sin(a) * d * 0.8, 0.55 * (1 - t * 0.5), 1 - t, a, ICE, 'add');
    }
  }

  /** Salama: murtoviiva taivaalta kohteeseen, kaksi leimahdusta, kipinät ja hiipuva palojälki maassa. */
  private lightning(at: Vec, lift: number, t: number, seed: number): void {
    const st = this.high, flash = t < 0.18 ? 1 : t < 0.3 ? 0.25 : t < 0.48 ? 0.85 : Math.max(0, 1 - (t - 0.48) / 0.3);
    if (lift <= 1) this.low.put('scorch', at.x, at.y + lift, 0.7, 0.75 * (1 - t), hash(seed, 1) * 6);
    if (flash > 0) {
      let p: Vec = { x: at.x, y: at.y };
      for (let i = 0; i < 9; i++) {
        const n = { x: at.x + (hash(seed, i + 2) - 0.5) * 1.3 * (0.4 + i * 0.12), y: at.y - (i + 1) * 0.85 }, dx = p.x - n.x, dy = p.y - n.y, a = Math.atan2(dy, dx);
        for (let k = 0; k < 4; k++) {
          const q = (k + 0.5) / 4, x = n.x + dx * q, y = n.y + dy * q;
          st.put('glow.white', x, y, 0.75, 0.5 * flash, 0, 0x8fc4ff, 'add');
          st.put('energy.bolt', x, y, 0.9, flash, a, 0xffffff, 'add');
        }
        p = n;
      }
      st.put('glow.white', at.x, at.y, 2.6, 0.9 * flash, 0, 0xcfe6ff, 'add');
    }
    for (let i = 0; i < 7; i++) {
      const a = hash(seed, i + 20) * Math.PI * 2, d = 0.2 + 0.9 * Math.sqrt(t);
      st.put('spark', at.x + Math.cos(a) * d, at.y + Math.sin(a) * d * 0.7 + 0.4 * t * t, 0.7 * (1 - t * 0.5), 1 - t, a, ICE, 'add');
    }
  }

  private shot(s: Shot, now: number): void {
    if (now < s.born) return; // lippulaivan toinen kuula lähtee hetken päästä
    const t = (now - s.born) / s.ms, st = this.high;
    const f = FLIGHT[s.kind], arc = Math.min(f.top, Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) * f.arc);
    const at = (q: number): Vec => ({ x: s.from.x + (s.to.x - s.from.x) * q, y: s.from.y + (s.to.y - s.from.y) * q - arc * 4 * q * (1 - q) });
    const p = at(t);
    if (s.kind === 'arrow') { const n = at(t + 0.04); st.put('arrow', p.x, p.y, 1, 1, Math.atan2(n.y - p.y, n.x - p.x)); return; }
    if (s.kind === 'shell') { // tykinkuula ja lyhyt savuvana
      for (let i = 2; i > 0; i--) if (t - i * 0.12 > 0) { const q = at(t - i * 0.12); st.put('dust', q.x, q.y, 0.22 + i * 0.05, 0.45 - i * 0.12, i); }
      st.put('shot.cannon', p.x, p.y, 0.7);
      return;
    }
    if (s.kind === 'gun') { // kaksi luotivanaa peräkkäin
      const angle = Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x);
      st.put('tracer', p.x, p.y, 1, 1, angle);
      if (t > 0.3) { const q = at(t - 0.3); st.put('tracer', q.x, q.y, 0.8, 0.85, angle); }
      return;
    }
    if (s.kind === 'rocket') { // raketti ja värikäs kipinävana
      const n = at(t + 0.04), angle = Math.atan2(n.y - p.y, n.x - p.x), h0 = hash(s.seed, 7) * 360;
      for (let i = 1; i < 8; i++) if (t - i * 0.045 > 0) {
        const q = at(t - i * 0.045), j = (hash(s.seed, i, Math.floor(s.born / 40)) - 0.5) * 0.16;
        st.put('spark', q.x + j, q.y - j + i * 0.015, 0.62 - i * 0.05, 0.95 - i * 0.11, i + t * 9, hue(h0 + i * 47));
        if (i >= 4) st.put('smoke', q.x, q.y + 0.04 * i, 0.22 + i * 0.03, 0.22 - i * 0.02, i);
      }
      st.put('glow.white', p.x, p.y, 0.7, 0.65, 0, 0xffc060, 'add');
      st.put('shot.rocket', p.x, p.y, 1, 1, angle);
      return;
    }
    if (s.kind === 'bolt') {
      const n = at(t + 0.04);
      st.put('glow.white', p.x, p.y, 0.6, 0.5, 0, AZURE, 'add');
      st.put('energy.bolt', p.x, p.y, 1, 1, Math.atan2(n.y - p.y, n.x - p.x));
      for (let i = 1; i < 3; i++) if (t - i * 0.12 > 0) { const q = at(t - i * 0.12); st.put('spark', q.x, q.y, 0.45 - i * 0.1, 0.7 - i * 0.2, i, ICE, 'add'); }
      return;
    }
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
  }

  /** Näkymän ammukset tälle kuvalle. */
  fly(shots: readonly ShotView[], alpha: number): void {
    this.flying = shots; this.alpha = alpha;
    if (this.flights.size > 0) { const ids = new Set(shots.map((s) => s.id)); for (const id of this.flights.keys()) if (!ids.has(id)) this.flights.delete(id); }
  }
  knows(id: number): boolean { return this.flights.has(id); }
  /** Uusi ammus tuli näkyviin. muzzle = piipun suu tai sauvan pää, jos laukaisu näkyi. size = laivan kanuunan suuliekki. */
  track(s: ShotView, muzzle: Vec | null, now: number, size?: number): void {
    this.flights.set(s.id, { seen: { x: s.px, y: s.py }, shift: muzzle && s.from ? { x: muzzle.x - s.from.x, y: muzzle.y - (s.from.y - s.pz) } : null, seed: this.seed++ });
    if (muzzle && s.kind === 'cannon') this.flashes.push({ at: muzzle, angle: s.angle, born: now, size });
    if (muzzle && s.kind === 'fireball') this.flares.push({ at: muzzle, angle: s.angle, born: now, seed: this.seed++ });
  }

  private flight(s: ShotView, now: number): void {
    const f = this.flights.get(s.id), a = this.alpha, z = s.pz + (s.z - s.pz) * a;
    const x = s.px + (s.x - s.px) * a, y = s.py + (s.y - s.py) * a;
    // Kuva lähtee piipun suusta ja liukuu parissa ruudussa simulaation radalle.
    const k = f?.shift && s.from ? Math.max(0, 1 - Math.hypot(x - s.from.x, y - s.from.y) / 2) : 0, shift = f?.shift ?? { x: 0, y: 0 };
    const step = Math.hypot(s.x - s.px, s.y - s.py);
    this.missile(s.kind, { x: x + shift.x * k, y: y - z + shift.y * k }, { x, y }, s.angle, step > 0 ? (s.z - s.pz) / step : 0, f ? Math.hypot(x - f.seen.x, y - f.seen.y) : 0, f?.seed ?? 0, now);
  }

  /** Räjähtävä ammus kohdassa p. ground = paikka maassa sen alla, climb = nousu ruutua kohti, trail = vanan enimmäispituus ruutuina. */
  private missile(kind: ShotView['kind'], p: Vec, ground: Vec, angle: number, climb: number, trail: number, seed: number, now: number): void {
    const st = this.high, high = Math.max(0, ground.y - p.y), dx = Math.cos(angle), dy = Math.sin(angle) - climb;
    const back = (d: number): Vec => ({ x: p.x - dx * d, y: p.y - dy * d });
    if (kind === 'bomb') {
      const near = Math.max(0, 1 - high / 1.9);
      st.put('shadow', ground.x, ground.y, 0.4 + 0.5 * near, 0.35 + 0.5 * near);
      st.put('shot.bomb', p.x, p.y, 1, 1, 0.5 * Math.sin(now * 0.0096 + seed));
      return;
    }
    if (kind === 'stone') {
      st.put('shadow', ground.x, ground.y + 0.2, 0.7, 0.6);
      st.put('shot.stone', p.x, p.y, 1 + 0.35 * Math.min(1, high / 3.6), 1, now * 0.009 + seed);
      return;
    }
    if (kind === 'cannon') {
      for (let i = 3; i > 0; i--) if (i * 0.3 <= trail) { const q = back(i * 0.3); st.put('dust', q.x, q.y, 0.28 + i * 0.05, 0.5 - i * 0.12, i); }
      st.put('shot.cannon', p.x, p.y, 0.85);
      return;
    }
    const turn = Math.atan2(dy, dx), nx = -Math.sin(turn), ny = Math.cos(turn);
    // Tulipallo valaisee maan altaan lentäessään
    this.low.put('glow.white', ground.x, ground.y, 2.2, 0.34, 0, 0xff7a1a, 'add');
    // Savu- ja hehkuvana suoraan ammuksen takana
    for (let i = 6; i >= 1; i--) {
      if (i * 0.36 > trail) continue;
      const q = back(i * 0.36), spread = (hash(i, seed) - 0.5) * (0.14 + i * 0.03), k = 1 - i / 7;
      if (i >= 3) st.put('smoke', q.x + nx * spread, q.y + ny * spread - (i - 2) * 0.04, 0.32 + i * 0.06, 0.34 * k, i + now * 0.008);
      st.put('glow.white', q.x + nx * spread * 0.5, q.y + ny * spread * 0.5, 0.95 * k + 0.25, 0.65 * k, 0, i <= 2 ? 0xffb838 : i <= 4 ? 0xf55e12 : 0xb82406, 'add');
      if (i % 2 === 1) st.put('spark', q.x + nx * spread * 1.6, q.y + ny * spread * 1.6, 0.6 * k + 0.15, 0.9 * k, turn + i, EMBER, 'add');
    }
    st.put(`shot.fireball.${Math.floor(now / 38) % FIREBALLS}`, p.x, p.y, 1, 1, turn);
    st.put('glow.white', p.x, p.y, 1.35 + 0.12 * Math.sin(now * 0.05), 0.55, 0, 0xffaa30, 'add');
  }

  /** Räjähdys, jonka koko on splash ruutua: leimahdus, kokkareet, savurengas ja palojälki. */
  private blast(b: Boom, now: number): void {
    const age = now - b.born, r = b.splash, st = this.high, { x, y } = b.at, turn = hash(b.seed, 1) * 6;
    if (b.wet) { this.seaBlast(b, now); return; }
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

  /** Räjähdys merellä: ei palojälkeä eikä kokkareita, vaan höyryä ja savua. Tulipallo (tulilaiva) leimahtaa isona tulipatsaana,
   *  ja sen ympärille jää hetkeksi palava vesirengas. Vesipatsas ja vaahto piirretään erikseen (water). */
  private seaBlast(b: Boom, now: number): void {
    const age = now - b.born, r = b.splash, st = this.high, { x, y } = b.at, turn = hash(b.seed, 1) * 6, d = age / 1100;
    if (d < 1) for (let i = 0; i < 6; i++) { // höyry ja savu nousevat
      const a = turn + (i / 6) * Math.PI * 2, k = r * (0.3 + 0.6 * Math.sqrt(d));
      st.put(b.fire >= 2 || i % 2 ? 'smoke' : 'dust', x + Math.cos(a) * k, y + Math.sin(a) * k * 0.5 - 0.9 * d * (1 + i * 0.1), (0.5 + 0.9 * d) * (0.5 + r * 0.35), 0.75 * (1 - d), a + d, b.fire >= 2 ? 0x5b4a3e : 0xe8f2f6);
    }
    if (b.fire < 2) {
      const f = age / 220;
      if (b.fire && f < 1) st.put(`blast.${b.seed % BLASTS}`, x, y - 0.2, r * (0.4 + 0.4 * Math.sqrt(f)), f < 0.4 ? 1 : 1 - (f - 0.4) / 0.6, turn);
      return;
    }
    const k = b.big ? 1.35 : 1, f = age / 520;
    if (f < 1) {
      st.put(`fire.blast.${b.seed % BLASTS}`, x, y - 0.3 - 0.4 * f, r * k * (0.5 + 0.75 * Math.sqrt(f)), f < 0.3 ? 1 : (1 - (f - 0.3) / 0.7) ** 1.25, turn + f * 0.25);
      if (age < 260) { const g = age / 260; st.put('glow.white', x, y - 0.2, r * k * (1.3 + 1.2 * Math.sqrt(g)), 0.95 * (1 - g) ** 1.3, 0, g < 0.4 ? 0xffe49c : 0xff8020, 'add'); }
    }
    // Palava vesirengas: liekinkielet kiertävät räjähdyksen reunaa ja hiipuvat.
    const ring = age / 2600;
    if (b.big && ring < 1) {
      this.low.put('glow.white', x, y, r * 2.4, 0.45 * (1 - ring), 0, 0xff6a10, 'add');
      for (let i = 0; i < 10; i++) {
        const a = turn + (i / 10) * Math.PI * 2, rr = r * (0.55 + 0.4 * Math.sqrt(ring));
        st.put(`flame.${(i + Math.floor(now / 110)) % 3}`, x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.6, 0.55 * (1 - ring) + 0.15, 0.9 * (1 - ring), 0);
      }
    }
    const sp = age / 750;
    if (sp < 1) for (let i = 0; i < 14; i++) {
      const a = turn + (i / 14) * Math.PI * 2 + (hash(b.seed, i + 20) - 0.5) * 0.35;
      const reach = r * k * (0.35 + 0.95 * Math.sqrt(sp)) * (0.75 + 0.45 * hash(b.seed, i + 40));
      const lift = -1.1 * Math.sin(sp * Math.PI) * (0.6 + 0.6 * hash(b.seed, i + 60));
      st.put('spark', x + Math.cos(a) * reach, y + Math.sin(a) * reach * 0.6 + lift, (0.8 - 0.35 * sp) * (0.8 + 0.4 * hash(b.seed, i)), (1 - sp) ** 1.1, a, i % 3 ? EMBER : 0xff7b24, 'add');
    }
  }
}

/** Kirkas värisävy kulmasta h (asteina) Pixin värinumeroksi. */
function hue(h: number): number {
  const f = (n: number): number => { const k = (n + h / 30) % 12; return Math.round(255 * (0.56 - 0.42 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}
