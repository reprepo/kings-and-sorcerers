// Maan piirto yhdellä varjostimella: pergamentti, musteinen kartta ja elävät värit valojen sisällä.
// Ruudukosta lasketaan sileä etäisyys rantaviivaan, joten rannat eivät näytä palikoilta.
import { BufferImageSource, Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import { MAP_SIZE, T, type ClimateView, type Whirlpool } from '../sim/types';
import type { Art } from './art';
import type { LightField } from './light';
import { rand } from './pen';
import { DEPTH_MAX, LEAD_DEPTH, seaDepth, winterIce } from './sea';

/** Maailman yksiköitä ruutua kohti. */
export const U = 32;
/** Paperin reunus kartan ulkopuolella ruutuina. */
export const MARGIN = 2.6;

const S = 4;             // etäisyyskentän näytteitä ruutua kohti
const FAR = 4;           // etäisyys rajataan tähän (ruutua)
const SHORE = 0.46;

const fbuf = new Float32Array(1), ibuf = new Uint32Array(fbuf.buffer);
function toHalf(v: number): number {
  fbuf[0] = v;
  const i = ibuf[0], s = (i >>> 16) & 0x8000, e = ((i >>> 23) & 0xff) - 112;
  if (e <= 0) return s;
  return s | (e << 10) | ((i >>> 13) & 0x3ff);
}

/** Painot ruudun ja sen naapurien yhdistämiseen kussakin alinäytteessä (neliöllinen B-splini). */
const W = Array.from({ length: S }, (_, s) => {
  const t = (s + 0.5) / S - 0.5;
  return [0.5 * (0.5 - t) ** 2, 0.75 - t * t, 0.5 * (0.5 + t) ** 2];
});

/** Rantaviivan kannalta: tuntematon, vesi vai maa. */
const wet = (t: number): number => (t === T.UNKNOWN ? -1 : isWater(t) ? 1 : 0);
/** Näiden vaihtuminen toisikseen ei piirrä karttaa uudelleen: puu katoaa tai rakennus ilmestyy. */
const soft = (t: number): boolean => t === T.GRASS || t === T.FOREST || t === T.BUILDING || t === T.GATE;
const isWater = (t: number): boolean => t === T.WATER || t === T.BRIDGE || t === T.ICE;
const iceFlip = (a: number, b: number): boolean => (a === T.WATER && b === T.ICE) || (a === T.ICE && b === T.WATER);

interface Box { x0: number; y0: number; x1: number; y1: number }
function grow(b: Box, x: number, y: number): Box {
  if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
  return b;
}

/** Yhden maaston (kartan tai todellisuuden) tekstuurit. Päivittää vain muuttuneen alueen. */
export class TerrainField {
  private readonly ns: number;
  readonly tiles: Uint8Array;
  private half: Uint16Array;
  private kinds: Uint8Array;
  readonly shape: BufferImageSource;
  readonly kind: BufferImageSource;
  /** Saaristossa meren syvyys (etäisyys maahan / DEPTH_MAX). Klassisella kartalla nolla eikä sitä lasketa. */
  readonly depth: BufferImageSource;
  private depthTiles: Float32Array;
  private depthBytes: Uint8Array;
  private sea = false;

  constructor(readonly mapSize = MAP_SIZE) {
    const N = mapSize, NS = mapSize * S;
    this.ns = NS;
    this.tiles = new Uint8Array(N * N).fill(T.UNKNOWN);
    this.half = new Uint16Array(NS * NS * 2);
    this.kinds = new Uint8Array(N * N * 4);
    this.depthTiles = new Float32Array(N * N);
    this.depthBytes = new Uint8Array(N * N);
    this.depth = new BufferImageSource({
      resource: this.depthBytes, width: N, height: N, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
    this.shape = new BufferImageSource({
      resource: this.half, width: NS, height: NS, format: 'rg16float', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
    this.kind = new BufferImageSource({
      resource: this.kinds, width: N, height: N, format: 'rgba8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
    this.reset();
  }

  /** Jääruutujen määrä: kun jäätä on, Saariston reunuksen avovesi on railoa. */
  iceTiles = 0;

  reset(): void {
    const NS = this.ns;
    this.tiles.fill(T.UNKNOWN);
    this.iceTiles = 0;
    for (let i = 0; i < NS * NS; i++) { this.half[i * 2] = toHalf(-FAR); this.half[i * 2 + 1] = 0; }
    this.kinds.fill(0);
    this.shape.update(); this.kind.update();
    if (this.sea) this.measureDepth(0, 0, this.mapSize - 1, this.mapSize - 1);
  }

  /** Saaristo: meren syvyys lasketaan ja pidetään ajan tasalla. Klassisella kartalla ei tehdä mitään. */
  setSea(on: boolean): void {
    if (on === this.sea) return;
    this.sea = on;
    if (on) this.measureDepth(0, 0, this.mapSize - 1, this.mapSize - 1);
    else { this.depthBytes.fill(0); this.depth.update(); }
  }

  /** Laskee syvyyden uudelleen alueella, johon ruutujen x0..x1, y0..y1 muutos voi vaikuttaa. */
  private measureDepth(x0: number, y0: number, x1: number, y1: number): void {
    const N = this.mapSize, R = Math.ceil(DEPTH_MAX) + 1;
    // Kirjoitetaan alueelle W (muutos + R). Sen lähin maa on enintään R:n päässä, joten lasketaan alueella C (W + R).
    const wx0 = Math.max(0, x0 - R), wy0 = Math.max(0, y0 - R), wx1 = Math.min(N - 1, x1 + R), wy1 = Math.min(N - 1, y1 + R);
    const cx0 = Math.max(0, wx0 - R), cy0 = Math.max(0, wy0 - R), cx1 = Math.min(N - 1, wx1 + R), cy1 = Math.min(N - 1, wy1 + R);
    const w = cx1 - cx0 + 1, h = cy1 - cy0 + 1, part = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) part.set(this.tiles.subarray((y + cy0) * N + cx0, (y + cy0) * N + cx0 + w), y * w);
    const d = seaDepth(part, w, h);
    for (let y = wy0; y <= wy1; y++) for (let x = wx0; x <= wx1; x++) {
      const v = d[(y - cy0) * w + x - cx0], i = y * N + x;
      this.depthTiles[i] = v;
      this.depthBytes[i] = Math.round((v / DEPTH_MAX) * 255);
    }
    this.depth.update();
  }

  /** Ruudun syvyys ruutuina (Saaristossa), muuten 0. */
  depthAt(i: number): number { return this.sea ? this.depthTiles[i] : 0; }

  /** Viimeisimmän päivityksen ruudut, jotka pitää piirtää musteella alusta. */
  fresh: number[] = [];

  /** Palauttaa muuttuneet ruudut. */
  update(next: Uint8Array): number[] {
    const N = this.mapSize, cur = this.tiles, changed: number[] = [], shore: Box[] = [];
    let box: Box | null = null;
    this.fresh = [];
    for (let i = 0; i < cur.length; i++) {
      const old = cur[i], t = next[i];
      if (old === t) continue;
      cur[i] = t;
      changed.push(i);
      this.iceTiles += (t === T.ICE ? 1 : 0) - (old === T.ICE ? 1 : 0);
      if ((!soft(old) || !soft(t)) && !iceFlip(old, t)) this.fresh.push(i);
      const x = i % N, y = (i / N) | 0;
      box = box ? grow(box, x, y) : { x0: x, y0: y, x1: x, y1: y };
      if (wet(old) === wet(t)) continue; // ranta ei muutu
      const near = shore.find((b) => x >= b.x0 - 8 && x <= b.x1 + 8 && y >= b.y0 - 8 && y <= b.y1 + 8);
      if (near) grow(near, x, y); else shore.push({ x0: x, y0: y, x1: x, y1: y });
    }
    for (const b of shore) this.compute(b.x0, b.y0, b.x1, b.y1); // kaukana toisistaan olevat alueet erikseen
    if (shore.length) this.shape.update();
    if (this.sea) for (const b of shore) this.measureDepth(b.x0, b.y0, b.x1, b.y1);
    if (box) { this.mix(box); this.kind.update(); }
    return changed;
  }

  /** Pinnan sävyt: metsä, vuori, piha sekä jään peitto alfa-kanavassa. Sumennetaan, jotta raja on pehmeä. */
  private mix(b: Box): void {
    const N = this.mapSize, t = this.tiles, out = this.kinds;
    const code = (x: number, y: number): number => t[Math.max(0, Math.min(N - 1, y)) * N + Math.max(0, Math.min(N - 1, x))];
    for (let y = Math.max(0, b.y0 - 1); y <= Math.min(N - 1, b.y1 + 1); y++) for (let x = Math.max(0, b.x0 - 1); x <= Math.min(N - 1, b.x1 + 1); x++) {
      let f = 0, m = 0, v = 0, iceW = 0, watW = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const w = (2 - Math.abs(dx)) * (2 - Math.abs(dy)), k = code(x + dx, y + dy);
        if (k === T.FOREST) f += w; else if (k === T.MOUNTAIN) m += w; else if (k === T.VILLAGE || k === T.MINE || k === T.BUILDING || k === T.GATE) v += w;
        if (k === T.ICE || k === T.WATER) {
          const iw = dx === 0 && dy === 0 ? 20 : dx && dy ? 1 : 2;
          watW += iw;
          if (k === T.ICE) iceW += iw;
        }
      }
      const o = (y * N + x) * 4;
      out[o] = f * 15.9; out[o + 1] = m * 15.9; out[o + 2] = Math.min(255, v * 24);
      out[o + 3] = watW > 0 ? Math.round((iceW / watW) * 255) : 0;
    }
  }

  private compute(bx0: number, by0: number, bx1: number, by1: number): void {
    const N = this.mapSize, NS = this.ns;
    // Kirjoitetaan alueelle W, lasketaan vähän isommalla alueella C.
    const wx0 = Math.max(0, bx0 - 6), wy0 = Math.max(0, by0 - 6), wx1 = Math.min(N - 1, bx1 + 6), wy1 = Math.min(N - 1, by1 + 6);
    const cx0 = Math.max(0, wx0 - 5), cy0 = Math.max(0, wy0 - 5), cx1 = Math.min(N - 1, wx1 + 5), cy1 = Math.min(N - 1, wy1 + 5);
    const w = cx1 - cx0 + 1, h = cy1 - cy0 + 1;
    // Tuntematon ruutu saa lähimpien tunnettujen veden tai maan, jolloin rajalle ei synny keksittyä rantaa.
    const water = new Float32Array(w * h), known = new Float32Array(w * h), state = new Int8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = this.tiles[(y + cy0) * N + x + cx0], i = y * w + x;
      state[i] = t === T.UNKNOWN ? -1 : isWater(t) ? 1 : 0;
      known[i] = t === T.UNKNOWN ? 0 : 1;
    }
    for (let pass = 0; pass < 3; pass++) {
      const prev = state.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (prev[y * w + x] >= 0) continue;
        let a = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const s = prev[Y * w + X];
          if (s < 0) continue;
          const k = dx && dy ? 1 : 2;
          n += k; a += s * k;
        }
        if (n) state[y * w + x] = a * 2 > n ? 1 : 0;
      }
    }
    for (let i = 0; i < water.length; i++) water[i] = state[i] > 0 ? 1 : 0;

    const sw = w * S, sh = h * S;
    const smooth = (src: Float32Array): Float32Array => {
      const tmp = new Float32Array(sw * h), out = new Float32Array(sw * sh);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = src[y * w + Math.max(0, x - 1)], b = src[y * w + x], c = src[y * w + Math.min(w - 1, x + 1)];
        for (let s = 0; s < S; s++) tmp[y * sw + x * S + s] = a * W[s][0] + b * W[s][1] + c * W[s][2];
      }
      for (let y = 0; y < h; y++) {
        const ya = Math.max(0, y - 1) * sw, yb = y * sw, yc = Math.min(h - 1, y + 1) * sw;
        for (let s = 0; s < S; s++) {
          const o = (y * S + s) * sw, k = W[s];
          for (let x = 0; x < sw; x++) out[o + x] = tmp[ya + x] * k[0] + tmp[yb + x] * k[1] + tmp[yc + x] * k[2];
        }
      }
      return out;
    };
    const f = smooth(water), kn = smooth(known);

    // Jokainen näyte tietää lähimmän rantapisteen. Tieto levitetään kahdella pyyhkäisyllä.
    const px = new Float32Array(sw * sh).fill(1e6), py = new Float32Array(sw * sh).fill(1e6), d2 = new Float32Array(sw * sh).fill(1e12);
    const offer = (i: number, x: number, y: number, qx: number, qy: number): void => {
      const d = (x - qx) * (x - qx) + (y - qy) * (y - qy);
      if (d < d2[i]) { d2[i] = d; px[i] = qx; py[i] = qy; }
    };
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const i = y * sw + x, a = f[i] - SHORE;
      if (x + 1 < sw) {
        const b = f[i + 1] - SHORE;
        if (a > 0 !== b > 0) { const q = x + a / (a - b); offer(i, x, y, q, y); offer(i + 1, x + 1, y, q, y); }
      }
      if (y + 1 < sh) {
        const b = f[i + sw] - SHORE;
        if (a > 0 !== b > 0) { const q = y + a / (a - b); offer(i, x, y, x, q); offer(i + sw, x, y + 1, x, q); }
      }
    }
    const pull = (i: number, x: number, y: number, dx: number, dy: number): void => {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= sw || Y >= sh) return;
      const j = Y * sw + X;
      if (px[j] < 1e6) offer(i, x, y, px[j], py[j]);
    };
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) { const i = y * sw + x; pull(i, x, y, -1, 0); pull(i, x, y, 0, -1); pull(i, x, y, -1, -1); pull(i, x, y, 1, -1); }
      for (let x = sw - 2; x >= 0; x--) pull(y * sw + x, x, y, 1, 0);
    }
    for (let y = sh - 1; y >= 0; y--) {
      for (let x = sw - 1; x >= 0; x--) { const i = y * sw + x; pull(i, x, y, 1, 0); pull(i, x, y, 0, 1); pull(i, x, y, 1, 1); pull(i, x, y, -1, 1); }
      for (let x = 1; x < sw; x++) pull(y * sw + x, x, y, -1, 0);
    }

    for (let y = (wy0 - cy0) * S; y < (wy1 - cy0 + 1) * S; y++) for (let x = (wx0 - cx0) * S; x < (wx1 - cx0 + 1) * S; x++) {
      const i = y * sw + x, o = ((y + cy0 * S) * NS + x + cx0 * S) * 2;
      const d = Math.min(FAR, Math.sqrt(d2[i]) / S);
      this.half[o] = toHalf(f[i] > SHORE ? d : -d);
      this.half[o + 1] = toHalf(kn[i]);
    }
  }

  destroy(): void { this.shape.destroy(); this.kind.destroy(); this.depth.destroy(); }
}

/** Musteen piirtyminen: 0 = ei vielä, 1 = valmis. */
export class InkProgress {
  readonly v: Float32Array;
  private born: Float64Array;
  private active: number[] = [];
  private bytes: Uint8Array;
  readonly texture: BufferImageSource;

  /** ms = yhden ruudun piirtymisen kesto. */
  constructor(readonly mapSize = MAP_SIZE, private ms = 650) {
    const N = mapSize;
    this.v = new Float32Array(N * N);
    this.born = new Float64Array(N * N);
    this.bytes = new Uint8Array(N * N);
    this.texture = new BufferImageSource({
      resource: this.bytes, width: N, height: N, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
  }

  reset(): void { this.v.fill(0); this.active = []; this.bytes.fill(0); this.texture.update(); }
  /** Kaikki valmiiksi heti. */
  finish(): void { this.v.fill(1); this.active = []; this.bytes.fill(255); this.texture.update(); }

  /** Muuttuneet ruudut piirtyvät uudelleen, lähimmät ensin. */
  start(tiles: number[], now: number, fromX: number, fromY: number): void {
    const N = this.mapSize;
    const dist = (i: number): number => Math.hypot(i % N + 0.5 - fromX, ((i / N) | 0) + 0.5 - fromY);
    let near = Infinity, far = 0;
    for (const i of tiles) { const d = dist(i); near = Math.min(near, d); far = Math.max(far, d); }
    const per = Math.min(45, 1500 / Math.max(1, far - near)); // ms ruutua kohti
    const set = new Set(this.active);
    for (const i of tiles) { this.v[i] = 0; this.born[i] = now + (dist(i) - near) * per; set.add(i); }
    this.active = [...set];
  }

  /** Palauttaa tällä kertaa muuttuneet ruudut. */
  frame(now: number): number[] {
    if (!this.active.length) return this.active;
    const was = this.active, left: number[] = [];
    for (const i of was) {
      const p = Math.max(0, Math.min(1, (now - this.born[i]) / this.ms));
      this.v[i] = p; this.bytes[i] = p * 255;
      if (p < 1) left.push(i);
    }
    this.texture.update();
    this.active = left;
    return was;
  }
  destroy(): void { this.texture.destroy(); }
}

/** Toistuva kohina: r ja g pehmeää, b karkeaa, a rakeista. */
function noiseTexture(): BufferImageSource {
  const size = 256, out = new Uint8Array(size * size * 4);
  const layer = (seed: number, base: number, oct: number): Float32Array => {
    const acc = new Float32Array(size * size);
    let amp = 1;
    for (let o = 0, n = base; o < oct; o++, n *= 2, amp *= 0.5) {
      const r = rand(seed + o * 17), g = Float32Array.from({ length: n * n }, () => r());
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = (x / size) * n, fy = (y / size) * n, ix = fx | 0, iy = fy | 0;
        const sm = (t: number): number => t * t * (3 - 2 * t);
        const u = sm(fx - ix), v = sm(fy - iy), X = (ix + 1) % n, Y = (iy + 1) % n;
        const a = g[iy * n + ix] + (g[iy * n + X] - g[iy * n + ix]) * u, b = g[Y * n + ix] + (g[Y * n + X] - g[Y * n + ix]) * u;
        acc[y * size + x] += (a + (b - a) * v) * amp;
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const q of acc) { lo = Math.min(lo, q); hi = Math.max(hi, q); }
    return acc.map((q) => (q - lo) / (hi - lo));
  };
  const ls = [layer(1, 8, 4), layer(2, 8, 4), layer(3, 32, 3), layer(4, 128, 1)];
  for (let i = 0; i < size * size; i++) for (let k = 0; k < 4; k++) out[i * 4 + k] = ls[k][i] * 255;
  return new BufferImageSource({
    resource: out, width: size, height: size, format: 'rgba8unorm', scaleMode: 'linear', addressMode: 'repeat',
    autoGenerateMipmaps: true, alphaMode: 'no-premultiply-alpha',
  });
}

const VERTEX = `#version 300 es
in vec2 aPosition;
out vec2 vP;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vP = aPosition / ${U}.0;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

/**
 * Maan varjostin. Täysi versio kääntyy Windowsin Direct3D:llä jopa neljä sekuntia, kun selain näkee sen ensimmäistä kertaa.
 * KEVYT jättää pois mustekartan, pyörteet, jään, Saariston, yön, sumun ja mudan: sitä käyttää vain sivun ensimmäinen klippi.
 */
const fragment = (light: boolean): string => `#version 300 es
${light ? '#define KEVYT' : ''}
precision highp float;
in vec2 vP;
out vec4 color;
uniform sampler2D uNoise, uParchment, uGrass, uWater;
uniform sampler2D uInkShape, uInkKind, uLiveShape, uLiveKind, uInkTime, uLight, uMud, uTorch, uInkDepth, uLiveDepth;
uniform float uPx;    // pikseleitä ruutua kohti
uniform float uTime;
#ifdef KEVYT
const float uOld = 0.0, uNight = 0.0, uThaw = 0.0, uFog = 0.0, uMudFade = 0.0, uSea = 0.0;
#else
uniform float uOld;   // 1 = toisen piirros muokkaustilassa
uniform vec4 uW0, uW1, uW2, uW3; // pyörteet: (x, y, r, spin), r <= 0 = käyttämätön
uniform float uNight; // 0 = päivä, 1 = yö
uniform float uThaw;  // 0..1 kevään jään sulamisvaroitus
uniform float uFog;   // 0..1 syksyn sade-/sumuhuntu
uniform float uMudFade; // 0..1 kevään muta-alueiden näkyvyys
uniform float uSea;   // 1 = Saaristo: avomeri, matalikot ja hiekkarannat
uniform float uInkLeads, uLiveLeads; // 1 = kartalla on jäätä, joten jääreunuksen avovesi on laivojen rikkomaa railoa
#endif
uniform float uN;     // kartan sivun pituus ruutuina
uniform vec2 uSize;   // näkymän koko pikseleinä
uniform vec4 uSeason; // (kesä, syksy, talvi, kevät), summa = 1
const vec3 INK = vec3(0.215, 0.145, 0.085);
const float DEPTH_MAX = ${DEPTH_MAX.toFixed(1)};
const float LEAD_DEPTH = ${LEAD_DEPTH.toFixed(2)};

// Viiva, jonka keskikohta on kohdassa d = 0 ja puolikas leveys w ruutuina.
float stroke(float d, float w) {
  float aa = 0.75 / uPx;
  return 1.0 - smoothstep(w - aa, w + aa, abs(d));
}
float width(float tiles, float px) { return max(tiles, px / uPx); }

vec2 rot2(vec2 v, float a) {
  float c = cos(a), s = sin(a);
  return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
}

#ifndef KEVYT
// Merikartan käsin piirretty pyörre: spiraaliviivat ja keskipisteen silmä.
vec2 inkWhirl(vec2 p, vec4 wh, float d, vec4 n2, vec4 n3) {
  float R = wh.z;
  if (R <= 0.0) return vec2(0.0);
  vec2 rel = p - wh.xy;
  float rad = length(rel);
  float rn = rad / R;
  if (rn > 1.2) return vec2(0.0);
  float shoreFade = smoothstep(0.06, 0.45, d);
  if (shoreFade <= 0.0) return vec2(0.0);
  float wobAmt = 0.08 + 0.10 * smoothstep(0.0, 0.5, rn);
  vec2 wrel = rel + ((vec2(n2.r, n2.g) - 0.5) * 0.7 + (vec2(n3.r, n3.g) - 0.5) * 0.3) * wobAmt;
  float r = length(wrel);
  float ang = r > 0.0001 ? atan(wrel.y, wrel.x) : 0.0;
  float spin = wh.w;
  float stepR = clamp(R * 0.24, 0.36, 0.62);
  float arms = 2.0;
  float phase = r / stepR - spin * ang * (arms / 6.2831853);
  float k = (stepR * arms) / (6.2831853 * max(r, 0.08));
  float sd = (fract(phase) - 0.5) * stepR / sqrt(1.0 + k * k);
  float pen = 0.72 + 0.55 * n3.b;
  float lw = width(mix(0.032, 0.017, clamp(rn, 0.0, 1.0)), 0.52) * pen;
  float sp = stroke(sd, lw);
  float dash = mix(1.0, smoothstep(0.22, 0.48, n3.r * 0.65 + n2.g * 0.35), smoothstep(0.42, 0.95, rn));
  float basin = 1.0 - smoothstep(0.65, 1.15, rn);
  float spMask = smoothstep(0.09, 0.22, rn) * basin;
  float eyeR = clamp(R * 0.09, 0.13, 0.26);
  float aa = 0.75 / uPx;
  float eye = 1.0 - smoothstep(eyeR - aa, eyeR + aa, r);
  float ink = clamp((sp * 0.76 * dash * spMask + eye * 0.92) * shoreFade, 0.0, 1.0);
  float wash = (1.0 - smoothstep(0.0, 0.85, rn)) * shoreFade;
  return vec2(ink, wash);
}

// Elävän veden pyörre: rajattu kaksivaiheinen pyörivä virtaus, syvä silmä ja vaahtonauhat.
void liveWhirl(vec2 p, vec4 wh, float e, vec4 n3, float t0, float t1,
               inout vec2 sw0, inout vec2 sw1, inout float swMask,
               inout float vDepth, inout float vEye, inout float vFoam) {
  float R = wh.z;
  if (R <= 0.0) return;
  vec2 rel = p - wh.xy;
  float rad = length(rel);
  float rn = rad / R;
  if (rn > 1.25) return;
  float shoreFade = smoothstep(0.04, 0.45, e);
  if (shoreFade <= 0.0) return;
  float spin = wh.w;
  float env = (1.0 - smoothstep(0.35, 1.15, rn)) * shoreFade;

  float rate = spin * mix(0.45, 2.2, 1.0 - smoothstep(0.0, 0.9, rn)) * env;
  float d0 = t0 - 0.5, d1 = t1 - 0.5;
  sw0 += rot2(rel, -rate * d0) * (1.0 + 0.22 * env * d0) - rel;
  sw1 += rot2(rel, -rate * d1) * (1.0 + 0.22 * env * d1) - rel;
  swMask = max(swMask, env);

  float basinD = (1.0 - smoothstep(0.0, 0.98, rn)) * shoreFade;
  float eyeD = exp(-rn * rn * 10.5) * shoreFade;
  vDepth = max(vDepth, basinD);
  vEye = max(vEye, eyeD);

  float ang = rad > 0.0001 ? atan(rel.y, rel.x) : 0.0;
  vec2 rRel = rot2(rel, -spin * uTime * 0.55);
  vec4 wn = texture(uNoise, (wh.xy + rRel) / 5.5);

  float arm1 = ang - spin * (2.8 * log(rn + 0.09) + 1.45 * uTime);
  float s1 = 0.5 + 0.5 * cos(3.0 * arm1 + (wn.r - 0.5) * 0.95 + (n3.g - 0.5) * 0.45);
  float rib1 = smoothstep(0.70, 0.93, s1) * smoothstep(0.22, 0.60, wn.b * 0.7 + n3.r * 0.3);

  float arm2 = ang - spin * (3.4 * log(rn + 0.06) + 2.05 * uTime) + 1.1;
  float s2 = 0.5 + 0.5 * cos(2.0 * arm2 + (wn.g - 0.5) * 0.8);
  float rib2 = smoothstep(0.78, 0.96, s2) * smoothstep(0.26, 0.64, wn.r) * (1.0 - smoothstep(0.35, 0.85, rn));

  float foamMask = smoothstep(0.11, 0.28, rn) * (1.0 - smoothstep(0.55, 1.08, rn)) * shoreFade;
  vFoam = max(vFoam, (rib1 * 0.72 + rib2 * 0.52) * foamMask);
}
#endif

void main() {
  vec2 p = vP;
  vec4 n1 = texture(uNoise, p / 37.0), n2 = texture(uNoise, p / 11.0), n3 = texture(uNoise, p / 5.0);
  vec2 wob = (vec2(n2.r, n2.g) - 0.5) * 0.5;
  vec2 q = p + wob;

  // Pergamentti
  vec3 paper = texture(uParchment, p / 23.0).rgb;
  paper *= 0.97 + 0.07 * n1.r;
  float out_ = max(abs(p.x - uN * 0.5), abs(p.y - uN * 0.5)) - uN * 0.5;
  float edge = ${MARGIN.toFixed(1)} - out_ + (n2.r - 0.5) * 0.5 + (n3.g - 0.5) * 0.22;
  paper *= 1.0 - 0.34 * exp(-max(edge, 0.0) * 1.3);
  if (uOld > 0.5) { // vanha paperi: kellastunut, laikukas ja taitettu
    paper *= vec3(0.93, 0.85, 0.74) * (0.90 + 0.15 * smoothstep(0.2, 0.8, n1.g));
    vec2 fold = abs(fract(p / 16.0 + 0.25) - 0.5) * 16.0 + (n3.rg - 0.5) * 0.16;
    float crease = exp(-min(fold.x, fold.y) * 5.0);
    paper *= 1.0 - 0.17 * crease;
    paper += 0.07 * exp(-abs(min(fold.x, fold.y) - 0.35) * 6.0);
  }
  // Pergamenttikartta pysyy selkeästi luettavana yöllä, vain hienovarainen iltahämärän sävy
  paper *= mix(vec3(1.0), vec3(0.90, 0.91, 0.96), uNight);
  vec3 col = paper;
  vec2 uv = p / uN, uq = q / uN;
  float press = 0.7 + 0.75 * n3.b;

#ifndef KEVYT
  // ---- Musteinen kartta ----
  vec2 ik = texture(uInkShape, uq).rg;
  vec4 ikind = texture(uInkKind, uq);
  float prog = texture(uInkTime, uv).r;
  float drawn = smoothstep(0.0, 0.35, prog * 1.35 - n3.r * 0.6 - n2.b * 0.4);
  float kn = ik.g + (n1.g - 0.5) * 0.34 + (n3.r - 0.5) * 0.34;
  float known = smoothstep(0.40, 0.62, kn) * drawn;
  float rim = smoothstep(0.36, 0.52, kn) * (1.0 - smoothstep(0.52, 0.86, kn)) * drawn;
  vec3 land = paper * vec3(0.945, 0.925, 0.80);
  land *= mix(vec3(1.0), vec3(0.86, 0.90, 0.78), ikind.r * 0.75);
  land *= mix(vec3(1.0), vec3(0.88, 0.83, 0.75), ikind.g * 0.8);
  land *= 0.96 + 0.08 * n2.b;
  float d = ik.r + (n3.g - 0.5) * 0.10;
  float inkIce = smoothstep(0.54, 0.70, ikind.a + (n3.r - 0.5) * 0.14);
  vec3 sea = paper * mix(vec3(0.66, 0.75, 0.74), vec3(0.79, 0.84, 0.79), smoothstep(0.0, 1.8, d));
  vec3 inkFrozen = paper * mix(vec3(0.82, 0.89, 0.92), vec3(0.90, 0.94, 0.96), smoothstep(0.0, 1.8, d));
  // Saaristo: avomeri on hieman viileämpää ja tummempaa kuin rantavesi.
  float depI = uSea > 0.5 ? texture(uInkDepth, uq).r * DEPTH_MAX + (n1.b - 0.5) * 2.6 + (n2.r - 0.5) * 0.9 : 0.0;
  if (uSea > 0.5) sea = mix(sea, sea * vec3(0.90, 0.94, 0.99), smoothstep(3.0, 11.0, depI) * (1.0 - inkIce));
  // Railo: tumma laveeraus jään keskellä ja pieniä jäälohkareita.
  float leadI = uSea * uInkLeads * (1.0 - smoothstep(LEAD_DEPTH - 0.45, LEAD_DEPTH + 0.25, texture(uInkDepth, uq).r * DEPTH_MAX)) * (1.0 - inkIce);
  float inkFloe = leadI * smoothstep(0.66, 0.69, texture(uNoise, p / 2.3 + vec2(0.41, 0.17)).r + (n3.g - 0.5) * 0.12);
  sea = mix(sea, sea * vec3(0.74, 0.80, 0.84), leadI * 0.85);
  sea = mix(sea, inkFrozen, inkFloe * 0.9);
  sea = mix(sea, inkFrozen, inkIce * 0.82);
  vec3 map = mix(land, sea, smoothstep(-0.03, 0.05, d));
  // Rantaviiva ja sen suuntaiset vesiviivat
  float inside = smoothstep(0.50, 0.74, kn) * drawn;
  float shore = stroke(d, width(0.048, 0.85) * press);
  float far = smoothstep(9.0, 20.0, uPx);
  float lines = stroke(d - 0.34 - (n2.g - 0.5) * 0.1, width(0.022, 0.45)) * 0.62 * smoothstep(0.26, 0.42, n3.r)
    + stroke(d - 0.68 - (n2.r - 0.5) * 0.16, width(0.018, 0.4)) * 0.42 * smoothstep(0.36, 0.52, n3.g)
    + stroke(d - 1.08 - (n2.g - 0.5) * 0.2, width(0.015, 0.38)) * 0.28 * smoothstep(0.44, 0.58, n3.r);
  map = mix(map, INK, shore * 0.92 * inside);
  map = mix(map, INK, lines * (1.0 - inkIce * 0.76) * far * inside);
  // Avannon ja jään reuna mustekartalla
  float inkIceRim = inkIce * (1.0 - inkIce) * 4.0 * smoothstep(0.02, 0.14, d);
  map = mix(map, INK, inkIceRim * (0.55 + 0.3 * leadI) * inside);
  if (uSea > 0.5) {
    // Matalikon raja katkoviivana ja hiekkaranta pisteinä, kuten vanhoissa merikartoissa.
    float shoal = stroke(depI - 4.2, width(0.024, 0.5)) * smoothstep(0.42, 0.58, fract((p.x + p.y) * 0.85 + n2.b * 1.4));
    float sand = smoothstep(0.10, 0.28, -d) * (1.0 - smoothstep(0.65, 1.15, -d)) * smoothstep(0.80, 0.86, n3.a);
    map = mix(map, INK, (shoal * 0.55 * (1.0 - inkIce) * far + sand * 0.5) * inside);
  }
  if (d > 0.06 && inside > 0.0) {
    vec2 wi = max(max(inkWhirl(p, uW0, d, n2, n3), inkWhirl(p, uW1, d, n2, n3)),
                  max(inkWhirl(p, uW2, d, n2, n3), inkWhirl(p, uW3, d, n2, n3)));
    if (wi.y > 0.0) map *= 1.0 - wi.y * vec3(0.09, 0.07, 0.04) * inside;
    if (wi.x > 0.0) map = mix(map, INK, wi.x * inside);
  }
  col = mix(col, map, known);
  col *= 1.0 - rim * vec3(0.10, 0.13, 0.17);
#endif

  // ---- Elävä väri ----
  float light = texture(uLight, uv).r * 4.0 - 2.0 + (n2.g - 0.5) * 0.3 + (n3.r - 0.5) * 0.16;
  vec2 lv = texture(uLiveShape, uq).rg;
  float seen = smoothstep(0.25, 0.5, lv.g);
  float lit = smoothstep(0.0, 0.22, light) * seen;
  if (lit > 0.0) {
    vec4 lk = texture(uLiveKind, uq);
    vec3 grassTex = texture(uGrass, p / 15.0).rgb;
    float grassLum = dot(grassTex, vec3(0.30, 0.58, 0.12));
    vec3 grassSummer = grassTex * mix(vec3(0.90, 0.95, 0.84), vec3(1.10, 1.05, 0.96), n1.r);
    vec3 grassAutumn = grassTex * mix(vec3(1.12, 0.89, 0.54), vec3(1.04, 0.74, 0.44), n1.g);
    vec3 grassWinter = mix(vec3(0.79, 0.86, 0.93), vec3(0.95, 0.97, 0.99), smoothstep(0.22, 0.80, n1.r * 0.65 + n2.b * 0.35))
      * (0.91 + 0.14 * grassLum);
    vec3 grassSpring = grassTex * mix(vec3(0.90, 1.06, 0.82), vec3(1.06, 1.12, 0.90), n1.r);
    float flowerSeed = smoothstep(0.89, 0.95, n3.a) * (1.0 - smoothstep(0.05, 0.35, lk.r + lk.g + lk.b));
    vec3 flowerCol = mix(vec3(0.99, 0.94, 0.62), vec3(0.98, 0.88, 0.92), step(0.55, n2.r));
    grassSpring = mix(grassSpring, flowerCol, flowerSeed * 0.65);

    vec3 grass = grassSummer * uSeason.x + grassAutumn * uSeason.y + grassWinter * uSeason.z + grassSpring * uSeason.w;
    vec3 forestCol = vec3(0.46, 0.59, 0.31) * uSeason.x
      + vec3(0.56, 0.38, 0.21) * uSeason.y
      + vec3(0.74, 0.82, 0.90) * uSeason.z
      + vec3(0.44, 0.61, 0.30) * uSeason.w;
    vec3 mountCol = vec3(0.66, 0.61, 0.46) * (1.0 - uSeason.z) + vec3(0.76, 0.80, 0.86) * uSeason.z;
    vec3 yardCol = vec3(0.82, 0.71, 0.49) * uSeason.x
      + vec3(0.76, 0.63, 0.42) * uSeason.y
      + vec3(0.82, 0.85, 0.89) * uSeason.z
      + vec3(0.78, 0.69, 0.48) * uSeason.w;
    vec3 bankCol = vec3(0.88, 0.80, 0.58) * (1.0 - uSeason.z) + vec3(0.84, 0.89, 0.94) * uSeason.z;

    vec3 g = mix(grass, forestCol * (0.82 + 0.32 * n2.b), smoothstep(0.1, 0.85, lk.r) * 0.85);
    g = mix(g, mountCol * (0.82 + 0.34 * n2.b), smoothstep(0.1, 0.8, lk.g) * 0.8);
    g = mix(g, yardCol * (0.88 + 0.22 * n3.b), smoothstep(0.35, 0.9, lk.b + (n3.r - 0.5) * 0.4) * 0.75);
    float e = lv.r + (n3.g - 0.5) * 0.10;
    g = mix(g, bankCol * (0.94 + 0.1 * n3.b), smoothstep(-0.42, -0.2, e + (n2.b - 0.5) * 0.25));
    if (uSea > 0.5) { // saarten hiekkaranta on leveämpi kuin joen äyräs
      vec3 sandCol = mix(vec3(0.90, 0.82, 0.60), vec3(0.97, 0.91, 0.72), n2.b) * (1.0 - uSeason.z) + vec3(0.88, 0.92, 0.96) * uSeason.z;
      g = mix(g, sandCol * (0.95 + 0.08 * n3.b), smoothstep(-1.15, -0.55, e + (n2.b - 0.5) * 0.45) * 0.85);
    }

#ifndef KEVYT
    // Kevään laajat, orgaaniset muta-alueet maalla (kuraista/liejuista maata ilman vesilammikoita)
    if (uMudFade > 0.001 && e < -0.02) {
      float mudRaw = texture(uMud, uq).r;
      if (mudRaw > 0.01) {
        float terrainKeep = smoothstep(-0.02, -0.22, e)
          * (1.0 - smoothstep(0.25, 0.72, lk.g))
          * (1.0 - smoothstep(0.45, 0.88, lk.b));
        float edgeWarp = (n2.b - 0.5) * 0.28 + (n3.r - 0.5) * 0.16;
        float dampHalo = smoothstep(0.18, 0.46, mudRaw + edgeWarp * 0.85) * terrainKeep * uMudFade;
        float mudMask = smoothstep(0.34, 0.64, mudRaw + edgeWarp) * terrainKeep * uMudFade;
        float mudCore = smoothstep(0.55, 0.92, mudRaw + (n2.r - 0.5) * 0.18);
        float loamTone = n1.r * 0.55 + n2.g * 0.45;
        float clod = n3.b * 0.6 + n3.g * 0.4;
        float rut = 1.0 - smoothstep(0.0, 0.28, abs(n2.r - 0.5 + (n3.r - 0.5) * 0.35));
        vec3 mudLight = vec3(0.42, 0.32, 0.20);
        vec3 mudMid = vec3(0.33, 0.23, 0.14);
        vec3 mudDark = vec3(0.23, 0.16, 0.10);
        vec3 mudCol = mix(mudLight, mudMid, smoothstep(0.20, 0.80, loamTone));
        mudCol = mix(mudCol, mudDark, mudCore * 0.62 + clod * 0.28);
        mudCol *= 0.90 + 0.18 * n3.b - rut * 0.10;
        g = mix(g, g * vec3(0.76, 0.70, 0.58), dampHalo * 0.48);
        g = mix(g, mudCol, mudMask * 0.90);
      }
    }
#endif

    vec2 flow = vec2(sin(uTime * 0.5 + p.y * 0.7), cos(uTime * 0.4 + p.x * 0.6)) * 0.12;
    vec2 sw0 = vec2(0.0), sw1 = vec2(0.0);
    float swMask = 0.0, vDepth = 0.0, vEye = 0.0, vFoam = 0.0, lead = 0.0;
    float t0 = fract(uTime * 0.25), t1 = fract(uTime * 0.25 + 0.5);
#ifndef KEVYT
    if (e > 0.02) {
      liveWhirl(p, uW0, e, n3, t0, t1, sw0, sw1, swMask, vDepth, vEye, vFoam);
      liveWhirl(p, uW1, e, n3, t0, t1, sw0, sw1, swMask, vDepth, vEye, vFoam);
      liveWhirl(p, uW2, e, n3, t0, t1, sw0, sw1, swMask, vDepth, vEye, vFoam);
      liveWhirl(p, uW3, e, n3, t0, t1, sw0, sw1, swMask, vDepth, vEye, vFoam);
    }
#endif
    vec3 w = texture(uWater, (p + flow + sw0) / 13.0).rgb;
#ifndef KEVYT
    if (swMask > 0.0) {
      float cyc = abs(2.0 * t0 - 1.0) * smoothstep(0.0, 0.08, swMask);
      vec3 w1 = texture(uWater, (p + flow + sw1) / 13.0).rgb;
      w = mix(w, w1, cyc);
    }
#endif
    w *= mix(vec3(1.16, 1.12, 1.06), vec3(0.86, 0.91, 0.97), smoothstep(0.0, 1.7, e));
    w *= mix(vec3(1.0), vec3(0.86, 0.90, 0.94), uSeason.y) * mix(vec3(1.0), vec3(0.62, 0.74, 0.88), uSeason.z);
#ifndef KEVYT
    if (uSea > 0.5) {
      // Saaristo: turkoosi matalikko rannan lähellä, syvä sininen avomeri ja hidas maininki.
      float depL = texture(uLiveDepth, uq).r * DEPTH_MAX + (n1.b - 0.5) * 1.8 + (n2.r - 0.5) * 0.9;
      float shelf = 1.0 - smoothstep(0.9, 4.2, depL);
      float deep = smoothstep(3.5, 11.0, depL);
      float swell = texture(uNoise, p / 34.0 + vec2(uTime * 0.0045, -uTime * 0.003)).g;
      w = mix(w, w * vec3(0.90, 1.05, 1.00) + vec3(0.02, 0.05, 0.04), shelf * 0.55);
      w = mix(w, w * vec3(0.58, 0.70, 0.87) * (0.93 + 0.14 * swell), deep);
      lead = uLiveLeads * (1.0 - smoothstep(LEAD_DEPTH - 0.45, LEAD_DEPTH + 0.25, texture(uLiveDepth, uq).r * DEPTH_MAX));
    }
    if (vDepth > 0.0) {
      w = mix(w, vec3(0.05, 0.16, 0.24), clamp(vDepth * 0.72, 0.0, 0.80));
      w = mix(w, vec3(0.02, 0.07, 0.14), clamp(vEye * 0.88, 0.0, 0.92));
    }
    // Railon reuna on rikottua jäätä: rosoisempi kuin luonnollinen avanto.
    float ice = smoothstep(0.54, 0.70, lk.a + (n3.r - 0.5) * 0.16 + lead * (n2.g - 0.5) * 0.36);
#else
    float ice = 0.0;
#endif
    float foam = stroke(e - 0.24 - 0.05 * sin(uTime * 1.3 + p.x * 1.1 + p.y * 1.7) - (n2.g - 0.5) * 0.16, width(0.035, 0.5));
    w = mix(w, vec3(0.95, 0.98, 0.94), foam * (1.0 - ice) * 0.75 * smoothstep(0.25, 0.42, n3.r));
#ifndef KEVYT
    if (vFoam > 0.0) {
      vec3 foamCol = mix(vec3(0.82, 0.93, 0.94), vec3(0.95, 0.98, 0.95), smoothstep(0.25, 0.75, vFoam));
      w = mix(w, foamCol, clamp(vFoam * 0.85, 0.0, 0.88));
    }
    if (ice > 0.001) {
      vec3 iceCol = mix(vec3(0.75, 0.86, 0.94), vec3(0.92, 0.96, 0.99), smoothstep(0.18, 0.85, n2.r * 0.6 + n1.g * 0.4));
      iceCol *= mix(vec3(1.02, 1.03, 1.04), vec3(0.89, 0.94, 0.99), smoothstep(0.0, 1.6, e));
      float frostLine = 1.0 - smoothstep(0.0, 0.09, abs(n3.r - 0.5));
      float fineCrack = 1.0 - smoothstep(0.0, 0.06, abs(n2.g - 0.5 + (n3.b - 0.5) * 0.35));
      iceCol = mix(iceCol, vec3(0.98, 0.99, 1.0), frostLine * 0.35 * smoothstep(0.3, 0.75, n2.b));
      iceCol = mix(iceCol, vec3(0.60, 0.75, 0.88), fineCrack * 0.32);
      if (uThaw > 0.001) {
        float pulse = 0.65 + 0.35 * sin(uTime * 2.6 + n1.r * 4.0);
        float meltCrack = 1.0 - smoothstep(0.0, 0.11, abs(n3.g - 0.5 + (n2.r - 0.5) * 0.45));
        float slush = smoothstep(0.35, 0.78, n2.b * 0.6 + n3.r * 0.4) * uThaw;
        iceCol = mix(iceCol, vec3(0.38, 0.54, 0.68), slush * 0.42 * pulse);
        iceCol = mix(iceCol, vec3(0.16, 0.30, 0.44), meltCrack * uThaw * 0.68);
      }
      float iceRim = ice * (1.0 - ice) * 4.0;
      w = mix(w, iceCol, ice);
      w = mix(w, vec3(0.90, 0.96, 1.0), iceRim * 0.72);
    }
    if (lead > 0.001) {
      // Railo: kylmä, tumma avovesi, jonka pinnalla kelluu rikottuja jäälohkareita, eniten jään reunan lähellä.
      float open = lead * (1.0 - ice);
      w = mix(w, vec3(0.06, 0.15, 0.24) * (0.9 + 0.2 * n2.b), open * 0.72);
      float fn = texture(uNoise, p / 3.6 + vec2(0.37, 0.11)).r + (n3.a - 0.5) * 0.05;
      float many = mix(0.0, 0.06, smoothstep(0.08, 0.45, lk.a)); // jään reunan lähellä lohkareita on enemmän
      float chunk = smoothstep(0.700, 0.712, fn + many) * open;
      float chunkRim = (smoothstep(0.672, 0.688, fn + many) - smoothstep(0.700, 0.712, fn + many)) * open;
      w = mix(w, vec3(0.10, 0.22, 0.32), chunkRim * 0.75);
      w = mix(w, mix(vec3(0.78, 0.88, 0.95), vec3(0.93, 0.97, 1.0), n2.r), chunk * 0.95);
      w = mix(w, vec3(0.30, 0.44, 0.56), ice * (1.0 - ice) * 4.0 * lead * 0.55); // murtunut reuna
    }
#endif
    g = mix(g, w, smoothstep(-0.03, 0.05, e));
    g = mix(g, vec3(0.17, 0.13, 0.10), stroke(e, width(0.046, 0.85) * press) * 0.9);

#ifndef KEVYT
    // Syksyn sade-/sumuhuntu elävällä alueella
    if (uFog > 0.001) {
      float mist = texture(uNoise, (p + vec2(uTime * 0.35, uTime * 0.18)) / 24.0).r;
      vec3 fogCol = vec3(0.60, 0.64, 0.66) * mix(1.0, 0.48, uNight);
      g = mix(g, fogCol, uFog * (0.14 + 0.10 * mist));
    }

    // Yövalaistus ja rakennusten lämmin soihtuhehku
    if (uNight > 0.001) {
      float luma = dot(g, vec3(0.299, 0.587, 0.114));
      vec3 nightG = mix(g, vec3(luma) * vec3(0.82, 0.90, 1.12), 0.28) * vec3(0.44, 0.53, 0.74);
      float torch = texture(uTorch, uv).r;
      float flick = 0.95 + 0.05 * sin(uTime * 5.2 + n3.r * 6.28);
      float warm = clamp(torch * flick * 1.15, 0.0, 1.0);
      vec3 litG = g * vec3(1.05, 0.90, 0.68) + vec3(0.10, 0.055, 0.01) * warm;
      g = mix(g, mix(nightG, litG, warm * 0.80), uNight);
    }
#endif

    col = mix(col, g, lit);
  }
  // Vesivärin tummempi reuna valon rajalla
  float halo = smoothstep(-0.5, 0.08, light) * (1.0 - smoothstep(0.08, 0.42, light)) * seen;
  col *= 1.0 - halo * vec3(0.16, 0.19, 0.22);

  // ---- Kehys ja paperin ulkopuoli ----
  float frame = out_ + (n2.g - 0.5) * 0.12;
  if (frame > 0.0) col = mix(paper, paper * vec3(0.93, 0.86, 0.74), 1.0 - smoothstep(0.5, 0.75, frame));
  float border = stroke(frame, width(0.05, 0.7) * press) + stroke(frame - 0.62, width(0.07, 0.9) * press) + stroke(frame - 0.92, width(0.03, 0.5));
  // Mitta-asteikko kehyksessä
  float along = abs(p.x - uN * 0.5) > abs(p.y - uN * 0.5) ? p.y : p.x;
  float cell = step(0.5, fract(along / 8.0)) * step(0.14, frame) * step(frame, 0.50) * step(along, uN) * step(0.0, along);
  col = mix(col, INK, clamp(border + cell * 0.62, 0.0, 1.0) * 0.88);

  if (edge < 0.1) {
    float grain = texture(uNoise, vec2(p.x / 60.0, p.y / 4.5)).r;
    float fine = texture(uNoise, vec2(p.x / 23.0, p.y / 1.3)).b;
    float plank = fract(p.y / 7.0 + 0.3);
    vec3 wood = mix(vec3(0.205, 0.130, 0.080), vec3(0.315, 0.205, 0.125), grain * 0.7 + fine * 0.35);
    wood *= 0.55 + 0.45 * smoothstep(0.0, 0.03, min(plank, 1.0 - plank));
    float sh = max(abs(p.x - uN * 0.5 - 0.5), abs(p.y - uN * 0.5 - 0.7)) - uN * 0.5 - ${MARGIN.toFixed(1)};
    wood *= 0.45 + 0.55 * smoothstep(-0.4, 1.6, sh);
    col = mix(wood, col * 0.82, smoothstep(0.0, max(0.05, 1.2 / uPx), edge));
  }
  if (uOld > 0.5) { // violetti reunus kertoo, että katsotaan toisen piirrosta
    vec2 e2 = min(gl_FragCoord.xy, uSize - gl_FragCoord.xy);
    float rimPx = min(e2.x, e2.y) / uSize.y + (n2.g - 0.5) * 0.012;
    col = mix(col, vec3(0.42, 0.20, 0.70), 0.78 * exp(-max(rimPx, 0.0) * 24.0));
    col = mix(col, vec3(0.27, 0.10, 0.48), 1.0 - smoothstep(0.008, 0.013, rimPx));
  }
  color = vec4(col, 1.0);
}`;

/** Sama ohjelma samasta lähteestä: PixiJS palauttaa aiemmin tehdyn. */
export const groundProgram = (simple: boolean): GlProgram =>
  GlProgram.from({ vertex: VERTEX, fragment: fragment(simple), name: simple ? 'peli-ground-kevyt' : 'peli-ground' });

export interface TorchSource { x: number; y: number; r: number }

export class Ground {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly mapSize: number;
  private uniforms = new UniformGroup({
    uPx: { value: 32, type: 'f32' },
    uTime: { value: 0, type: 'f32' },
    uOld: { value: 0, type: 'f32' },
    uN: { value: MAP_SIZE, type: 'f32' },
    uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
    uW0: { value: new Float32Array(4), type: 'vec4<f32>' },
    uW1: { value: new Float32Array(4), type: 'vec4<f32>' },
    uW2: { value: new Float32Array(4), type: 'vec4<f32>' },
    uW3: { value: new Float32Array(4), type: 'vec4<f32>' },
    uSeason: { value: new Float32Array([1, 0, 0, 0]), type: 'vec4<f32>' },
    uNight: { value: 0, type: 'f32' },
    uThaw: { value: 0, type: 'f32' },
    uFog: { value: 0, type: 'f32' },
    uMudFade: { value: 0, type: 'f32' },
    uSea: { value: 0, type: 'f32' },
    uInkLeads: { value: 0, type: 'f32' },
    uLiveLeads: { value: 0, type: 'f32' },
  });
  private whirls = [
    this.uniforms.uniforms.uW0,
    this.uniforms.uniforms.uW1,
    this.uniforms.uniforms.uW2,
    this.uniforms.uniforms.uW3,
  ];
  private noise = noiseTexture();
  private mudBytes: Uint8Array;
  private mudTex: BufferImageSource;
  private mudVersion = -1;
  private hasMud = false;
  private torchBytes: Uint8Array;
  private torchTex: BufferImageSource;
  private torchKey = '';
  private inkField: TerrainField;
  private liveField: TerrainField;
  private lastSec = -1;
  private snapped = false;

  private main: Shader;
  private light: Shader | null = null; // sivun ensimmäinen klippi (KEVYT)
  private simple = false;
  private makeLight: () => Shader;
  private old: Shader;   // toisen piirros

  constructor(art: Art, ink: TerrainField, live: TerrainField, progress: InkProgress, light: LightField, sketch: { field: TerrainField; progress: InkProgress; light: LightField }, mapSize = ink.mapSize) {
    this.mapSize = mapSize;
    this.uniforms.uniforms.uN = mapSize;
    const mudN = mapSize * 2;
    this.mudBytes = new Uint8Array(mudN * mudN);
    this.mudTex = new BufferImageSource({
      resource: this.mudBytes, width: mudN, height: mudN, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
    this.torchBytes = new Uint8Array(mapSize * mapSize);
    this.torchTex = new BufferImageSource({
      resource: this.torchBytes, width: mapSize, height: mapSize, format: 'r8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
    const a = -160 * U, b = (mapSize + 160) * U; // pöytä riittää leveimmillekin näytöille
    const geometry = new Geometry({
      attributes: { aPosition: { buffer: new Float32Array([a, a, b, a, b, b, a, b]), format: 'float32x2' } },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    this.inkField = ink; this.liveField = live;
    this.main = this.shader(art, ink, live, progress, light);
    this.makeLight = () => this.shader(art, ink, live, progress, light, true);
    this.old = this.shader(art, sketch.field, live, sketch.progress, sketch.light);
    this.mesh = new Mesh({ geometry, shader: this.main });
  }

  private shader(art: Art, ink: TerrainField, live: TerrainField, progress: InkProgress, light: LightField, simple = false): Shader {
    return new Shader({
      glProgram: groundProgram(simple),
      resources: {
        ground: this.uniforms,
        uNoise: this.noise, uParchment: art.ground['ground.parchment'], uGrass: art.ground['ground.grass'], uWater: art.ground['ground.water'],
        uInkShape: ink.shape, uInkKind: ink.kind, uLiveShape: live.shape, uLiveKind: live.kind,
        uInkTime: progress.texture, uLight: light.texture, uMud: this.mudTex, uTorch: this.torchTex,
        uInkDepth: ink.depth, uLiveDepth: live.depth,
      },
    });
  }

  /** Kevyt varjostin sivun ensimmäiseen klippiin: vain täysi valo, klassinen kartta, kesä tai syksy ja päivä. */
  setSimple(on: boolean): void { this.simple = on; }

  /** Saaristo: meren syvyys, matalikot ja hiekkarannat piirretään. */
  setSea(on: boolean): void { this.uniforms.uniforms.uSea = on ? 1 : 0; }

  resetClimate(): void {
    this.snapped = false;
    this.lastSec = -1;
    this.mudVersion = -1;
    this.hasMud = false;
    this.mudBytes.fill(0); this.mudTex.update();
    this.torchKey = '';
    this.torchBytes.fill(0); this.torchTex.update();
    const u = this.uniforms.uniforms;
    u.uSeason[0] = 1; u.uSeason[1] = 0; u.uSeason[2] = 0; u.uSeason[3] = 0;
    u.uNight = 0; u.uThaw = 0; u.uFog = 0; u.uMudFade = 0;
  }

  /** Päivittää kevään muta-alueiden pehmeän tekstuurin ruutumaskista vain sen muuttuessa. */
  setMud(mask: Uint8Array | undefined, version?: number): void {
    const N = this.mapSize;
    this.hasMud = mask !== undefined && mask.length === N * N;
    if (!this.hasMud || !mask) return; // annetaan uMudFade:n kuivattaa muta pehmeästi ennen nollausta
    if (version !== undefined && version === this.mudVersion) return;
    this.mudVersion = version ?? -1;
    const M = N * 2, buf = this.mudBytes;
    const tmp = new Float32Array(M * N);
    // Neliöllinen B-splini-ylinäytteistys (N×N -> 2N×2N): pehmeät kaarevat rajat ilman ruutupalikoita.
    for (let y = 0; y < N; y++) {
      const row = y * N, out = y * M;
      for (let x = 0; x < N; x++) {
        const a = mask[row + (x > 0 ? x - 1 : 0)] !== 0 ? 1 : 0;
        const b = mask[row + x] !== 0 ? 1 : 0;
        const c = mask[row + (x + 1 < N ? x + 1 : N - 1)] !== 0 ? 1 : 0;
        tmp[out + x * 2] = 0.28125 * a + 0.6875 * b + 0.03125 * c;
        tmp[out + x * 2 + 1] = 0.03125 * a + 0.6875 * b + 0.28125 * c;
      }
    }
    for (let y = 0; y < N; y++) {
      const rA = (y > 0 ? y - 1 : 0) * M, rB = y * M, rC = (y + 1 < N ? y + 1 : N - 1) * M;
      const o0 = y * 2 * M, o1 = (y * 2 + 1) * M;
      for (let sx = 0; sx < M; sx++) {
        const a = tmp[rA + sx]!, b = tmp[rB + sx]!, c = tmp[rC + sx]!;
        buf[o0 + sx] = Math.round((0.28125 * a + 0.6875 * b + 0.03125 * c) * 255);
        buf[o1 + sx] = Math.round((0.03125 * a + 0.6875 * b + 0.28125 * c) * 255);
      }
    }
    this.mudTex.update();
  }

  /** Päivittää rakennusten lämpimän yövalokentän vain valolähteiden muuttuessa. */
  setTorches(sources: readonly TorchSource[]): void {
    const key = sources.map((s) => `${s.x.toFixed(1)},${s.y.toFixed(1)},${s.r.toFixed(1)}`).join(';');
    if (key === this.torchKey) return;
    this.torchKey = key;
    const N = this.mapSize, buf = this.torchBytes;
    buf.fill(0);
    for (const s of sources) {
      if (s.r <= 0) continue;
      const cx = s.x - 0.5, cy = s.y - 0.5, r = s.r;
      const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(N - 1, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(N - 1, Math.ceil(cy + r));
      for (let y = y0; y <= y1; y++) {
        const dy2 = (y - cy) * (y - cy), row = y * N;
        for (let x = x0; x <= x1; x++) {
          const d = Math.sqrt((x - cx) * (x - cx) + dy2);
          if (d >= r) continue;
          const v = Math.round(Math.pow(1 - d / r, 1.55) * 255);
          if (v > buf[row + x]) buf[row + x] = v;
        }
      }
    }
    this.torchTex.update();
  }

  /** w ja h ovat näkymän koko näytön pikseleinä. */
  frame(px: number, seconds: number, sketch: boolean, w: number, h: number, whirlpools: readonly Whirlpool[] = [], climate?: ClimateView): void {
    const u = this.uniforms.uniforms;
    const dt = this.lastSec < 0 ? 0 : Math.max(0, Math.min(0.25, seconds - this.lastSec));
    this.lastSec = seconds;

    const season = climate?.season ?? 'summer';
    const tgt0 = season === 'summer' ? 1 : 0;
    const tgt1 = season === 'autumn' ? 1 : 0;
    const tgt2 = season === 'winter' ? 1 : 0;
    const tgt3 = season === 'spring' ? 1 : 0;
    const tgtThaw = climate?.thawWarning ? 1 : 0;
    const tgtFog = climate?.weather === 'fog' ? 1 : 0;
    const tgtMud = this.hasMud ? 1 : 0;

    if (!this.snapped) {
      this.snapped = true;
      u.uSeason[0] = tgt0; u.uSeason[1] = tgt1; u.uSeason[2] = tgt2; u.uSeason[3] = tgt3;
      u.uThaw = tgtThaw; u.uFog = tgtFog; u.uMudFade = tgtMud;
    } else if (dt > 0) {
      // ~8 s pehmeä siirtymä kausien välillä
      const k = Math.min(1, dt / 8.0);
      const move = (cur: number, tgt: number, step: number): number => cur + Math.max(-step, Math.min(step, tgt - cur));
      let s0 = move(u.uSeason[0], tgt0, k), s1 = move(u.uSeason[1], tgt1, k), s2 = move(u.uSeason[2], tgt2, k), s3 = move(u.uSeason[3], tgt3, k);
      const sum = s0 + s1 + s2 + s3;
      if (sum > 0.0001) { s0 /= sum; s1 /= sum; s2 /= sum; s3 /= sum; }
      u.uSeason[0] = s0; u.uSeason[1] = s1; u.uSeason[2] = s2; u.uSeason[3] = s3;
      u.uThaw = move(u.uThaw, tgtThaw, dt / 1.5);
      u.uFog = move(u.uFog, tgtFog, dt / 3.5);
      u.uMudFade = move(u.uMudFade, tgtMud, dt / 3.5);
    }

    u.uNight = sketch ? 0 : (climate?.nightFactor ?? 0);
    const ice = winterIce(climate);
    u.uInkLeads = ice && this.inkField.iceTiles > 0 ? 1 : 0;
    u.uLiveLeads = ice && this.liveField.iceTiles > 0 ? 1 : 0;
    u.uPx = px; u.uTime = seconds % 1000; u.uOld = sketch ? 1 : 0;
    u.uSize[0] = w; u.uSize[1] = h;
    for (let i = 0; i < 4; i++) {
      const wh = !sketch && i < whirlpools.length ? whirlpools[i] : null;
      const dst = this.whirls[i];
      if (wh && wh.r > 0) {
        dst[0] = wh.x; dst[1] = wh.y; dst[2] = wh.r; dst[3] = wh.spin;
      } else {
        dst[0] = 0; dst[1] = 0; dst[2] = 0; dst[3] = 0;
      }
    }
    const shader = sketch ? this.old : this.simple ? this.light ??= this.makeLight() : this.main;
    if (this.mesh.shader !== shader) this.mesh.shader = shader;
    this.uniforms.update();
  }

  destroy(): void {
    const { geometry } = this.mesh;
    this.mesh.removeFromParent();
    this.mesh.destroy();
    geometry.destroy(); this.main.destroy(); this.light?.destroy(); this.old.destroy(); this.noise.destroy();
    this.mudTex.destroy(); this.torchTex.destroy();
  }
}
