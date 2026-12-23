// Rantaviivan etäisyyskenttä ruudukosta. Erillään piirrosta, jotta iso alue voidaan laskea taustasäikeessä (shore-worker.ts).
import { T } from '../sim/types';

export interface Box { x0: number; y0: number; x1: number; y1: number }
/** Laskettu osa kentästä näytteinä: kohta, koko ja arvot (etäisyys ja tunnettuus puolitarkkoina liukulukuina). */
export interface ShorePart { x0: number; y0: number; w: number; h: number; half: Uint16Array }

export const S = 4;             // etäisyyskentän näytteitä ruutua kohti
export const FAR = 4;           // etäisyys rajataan tähän (ruutua)
const SHORE = 0.46;

const fbuf = new Float32Array(1), ibuf = new Uint32Array(fbuf.buffer);
export function toHalf(v: number): number {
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

export const isWater = (t: number): boolean => t === T.WATER || t === T.BRIDGE || t === T.ICE;

/** Näytteiden lähimmät rantapisteet (px, py) ja niiden etäisyyksien neliöt d2. */
interface Near { px: Float32Array; py: Float32Array; d2: Float32Array; sw: number; sh: number }

/** Rivien y0..y1-1 rantapisteet: kohdat, joissa vesikenttä f ylittää rajan kahden näytteen välissä. Palauttaa, oliko niitä. */
function shoreRows({ px, py, d2, sw, sh }: Near, f: Float32Array, y0: number, y1: number): boolean {
  let any = false;
  const offer = (i: number, x: number, y: number, qx: number, qy: number): void => {
    const d = (x - qx) * (x - qx) + (y - qy) * (y - qy);
    if (d < d2[i]) { d2[i] = d; px[i] = qx; py[i] = qy; }
  };
  for (let y = y0; y < y1; y++) for (let x = 0; x < sw; x++) {
    const i = y * sw + x, a = f[i] - SHORE;
    if (x + 1 < sw) {
      const b = f[i + 1] - SHORE;
      if (a > 0 !== b > 0) { const q = x + a / (a - b); any = true; offer(i, x, y, q, y); offer(i + 1, x + 1, y, q, y); }
    }
    if (y + 1 < sh) {
      const b = f[i + sw] - SHORE;
      if (a > 0 !== b > 0) { const q = y + a / (a - b); any = true; offer(i, x, y, x, q); offer(i + sw, x, y + 1, x, q); }
    }
  }
  return any;
}

/** Ensimmäinen pyyhkäisy ylhäältä alas riveille y0..y1-1. */
function sweepDown({ px, py, d2, sw }: Near, y0: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    const row = y * sw, up = y > 0;
    for (let x = 0; x < sw; x++) {
      const i = row + x;
      if (x > 0) pull(px, py, d2, i, i - 1, x, y);
      if (up) { pull(px, py, d2, i, i - sw, x, y); if (x > 0) pull(px, py, d2, i, i - sw - 1, x, y); if (x + 1 < sw) pull(px, py, d2, i, i - sw + 1, x, y); }
    }
    for (let x = sw - 2; x >= 0; x--) pull(px, py, d2, row + x, row + x + 1, x, y);
  }
}

/** Toinen pyyhkäisy alhaalta ylös riveille y0..y1+1 (y0 > y1). */
function sweepUp({ px, py, d2, sw, sh }: Near, y0: number, y1: number): void {
  for (let y = y0; y > y1; y--) {
    const row = y * sw, down = y + 1 < sh;
    for (let x = sw - 1; x >= 0; x--) {
      const i = row + x;
      if (x + 1 < sw) pull(px, py, d2, i, i + 1, x, y);
      if (down) { pull(px, py, d2, i, i + sw, x, y); if (x + 1 < sw) pull(px, py, d2, i, i + sw + 1, x, y); if (x > 0) pull(px, py, d2, i, i + sw - 1, x, y); }
    }
    for (let x = 1; x < sw; x++) pull(px, py, d2, row + x, row + x - 1, x, y);
  }
}

/** Rantaetäisyyden pyyhkäisy: näyte i (kohdassa x, y) ottaa naapurin j lähimmän rantapisteen, jos se on lähempänä. */
function pull(px: Float32Array, py: Float32Array, d2: Float32Array, i: number, j: number, x: number, y: number): void {
  const qx = px[j];
  if (qx >= 1e6) return;
  const qy = py[j], d = (x - qx) * (x - qx) + (y - qy) * (y - qy);
  if (d < d2[i]) { d2[i] = d; px[i] = qx; py[i] = qy; }
}


/** Alueet, joille muutoksen (ruudut b) tulos kirjoitetaan (W) ja jolta se lasketaan (C). */
function areas(N: number, b: Box): { wx0: number; wy0: number; wx1: number; wy1: number; cx0: number; cy0: number; cx1: number; cy1: number } {
  const wx0 = Math.max(0, b.x0 - 6), wy0 = Math.max(0, b.y0 - 6), wx1 = Math.min(N - 1, b.x1 + 6), wy1 = Math.min(N - 1, b.y1 + 6);
  return { wx0, wy0, wx1, wy1, cx0: Math.max(0, wx0 - 5), cy0: Math.max(0, wy0 - 5), cx1: Math.min(N - 1, wx1 + 5), cy1: Math.min(N - 1, wy1 + 5) };
}

/** Työn arvio (noin 10 ns:n yksikköinä). */
export function shoreCost(N: number, b: Box): number {
  const a = areas(N, b);
  return 15 * (a.cx1 - a.cx0 + 1) * (a.cy1 - a.cy0 + 1) * S * S;
}

/** Etäisyys rantaviivaan muutoksen b ympäristöön. tiles = koko kartta, N = sen leveys. */
export function shoreField(tiles: Uint8Array, N: number, b: Box): ShorePart {
  const { wx0, wy0, wx1, wy1, cx0, cy0, cx1, cy1 } = areas(N, b);
  const w = cx1 - cx0 + 1, h = cy1 - cy0 + 1, sw = w * S, sh = h * S, n = sw * sh;
  // Tuntematon ruutu saa lähimpien tunnettujen veden tai maan, jolloin rajalle ei synny keksittyä rantaa.
  const water = new Float32Array(w * h), known = new Float32Array(w * h), state = new Int8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = tiles[(y + cy0) * N + x + cx0], i = y * w + x;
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
  const near: Near = { px: new Float32Array(n).fill(1e6), py: new Float32Array(n).fill(1e6), d2: new Float32Array(n).fill(1e12), sw, sh };
  if (shoreRows(near, f, 0, sh)) { // avomerellä ei ole levitettävää
    sweepDown(near, 0, sh);
    sweepUp(near, sh - 1, -1);
  }

  // Kaukana rannasta ja täysin tunnetulla tai tuntemattomalla alueella arvot ovat aina samat.
  const { d2 } = near, far2 = (FAR * S) ** 2, land = toHalf(-FAR), sea = toHalf(FAR), none = toHalf(0), all = toHalf(1);
  const x0 = (wx0 - cx0) * S, y0 = (wy0 - cy0) * S, ow = (wx1 - wx0 + 1) * S, oh = (wy1 - wy0 + 1) * S, half = new Uint16Array(ow * oh * 2);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const i = (y + y0) * sw + x + x0, o = (y * ow + x) * 2, k = kn[i];
    half[o] = d2[i] >= far2 ? (f[i] > SHORE ? sea : land) : toHalf(f[i] > SHORE ? Math.min(FAR, Math.sqrt(d2[i]) / S) : -Math.min(FAR, Math.sqrt(d2[i]) / S));
    half[o + 1] = k === 0 ? none : k === 1 ? all : toHalf(k);
  }
  return { x0: wx0 * S, y0: wy0 * S, w: ow, h: oh, half };
}

/** Taustasäie: undefined = ei vielä yritetty, null = ei käytettävissä (esim. testit), jolloin lasketaan heti. */
let worker: Worker | null | undefined;
const waiting = new Map<number, { tiles: Uint8Array; N: number; b: Box; done: (p: ShorePart) => void }>();
let nextId = 0;

/** Käynnistää taustasäikeen valmiiksi, jottei sen käynnistys osu ensimmäisen ison paljastumisen kohdalle. */
export function startShoreWorker(): void {
  if (worker === undefined) {
    try {
      worker = typeof Worker === 'undefined' ? null : new Worker(new URL('./shore-worker.ts', import.meta.url), { type: 'module' });
    } catch { worker = null; }
    if (worker) {
      worker.onmessage = (e: MessageEvent<{ id: number; part: ShorePart }>) => {
        const job = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        job?.done(e.data.part);
      };
      // Säie ei käynnistynyt: lasketaan jonossa olevat heti, järjestyksessä.
      worker.onerror = () => {
        worker?.terminate(); worker = null;
        const left = [...waiting.values()];
        waiting.clear();
        for (const j of left) j.done(shoreField(j.tiles, j.N, j.b));
      };
    }
  }
}

/** Laskee taustasäikeessä ja kutsuu done(tulos). Tulokset tulevat lähetysjärjestyksessä. */
export function shoreAsync(tiles: Uint8Array, N: number, b: Box, done: (p: ShorePart) => void): void {
  startShoreWorker();
  if (!worker) { done(shoreField(tiles, N, b)); return; }
  const id = nextId++;
  waiting.set(id, { tiles, N, b, done });
  worker.postMessage({ id, tiles, N, b });
}
