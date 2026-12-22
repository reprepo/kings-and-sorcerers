// Kuvat tekstuureina. Kuva maalataan vasta, kun sitä ensi kerran tarvitaan, joten ensimmäinen ruutu ei odota pelin
// kaikkia noin tuhatta kuvaa. Loput maalataan ensimmäisen ruudun jälkeen atlaksiin omassa säikeessään (paint-worker.ts).
import '@fontsource/im-fell-english/latin-400.css';
import { CanvasSource, ImageSource, Rectangle, Texture, type TextureSource } from 'pixi.js';
import { artNames, defOf, DEFS, FLAT, GROUND, IMAGES, missing, paintSlot, paintTeam, splitArt, teamOf, type ArtName, type GroundName, type Slot } from './art';
import { shiftShade } from './tint';
import type { PaintedPage, PageJob } from './paint-worker';
import { newCanvas } from './pen';

/** Kuva ja sen luontainen paikka: w = leveys ruutuina, ax ja ay = ankkuri. */
export interface Piece { texture: Texture; w: number; h: number; ax: number; ay: number }

export interface Art {
  get(name: ArtName): Piece;
  /** Valkoinen pehmeä hohtoreunus kuvan ympärille näkymättömille joukoille. Tehdään vasta tarvittaessa. */
  aura(name: ArtName): Piece;
  /** Talviversio rakennuksen/muurin/kaivoksen kuvasta: lisää lunta katoille ja yläreunoille. Tehdään vasta tarvittaessa. */
  winter(name: ArtName): Piece;
  /** Tekee talviversion etukäteen. Palauttaa false, jos se oli jo olemassa. */
  prepareWinter(name: ArtName): boolean;
  /** Vaalennettu kuva liittolaisen "kummittelevaan" ilmeeseen (talvella lumikattoinen). Tehdään vasta tarvittaessa. */
  pale(name: ArtName, winter?: boolean): Piece;
  ground: Record<GroundName, CanvasSource>;
  readonly atlases: readonly TextureSource[];
  /** Lähettää näytönohjaimelle kuvat, jotka on maalattu yhteiselle sivulle edellisen ruudun jälkeen. Kutsutaan ennen piirtoa. */
  flush(): void;
  /** Seuraava valmis atlaksen sivu (tai etukäteen tehty talvikuva), jota näytönohjain ei vielä tunne. Lähetetään heti valmistuttuaan eikä vasta, kun jokin sen kuva tarvitaan kesken taistelun. */
  nextPage(): TextureSource | null;
  /** Maalaa loput kuvat taustalla. Saa kutsua joka ruudussa. Lupaus täyttyy, kun kaikki on valmista. */
  paintRest(): Promise<void>;
  /** Ovatko kaikki kuvat valmiina. */
  readonly complete: boolean;
  /** Vaihtaa yksittäin maalatut kuvat atlaksen kuviin. Kutsutaan, kun ruutu on tyhjä eli uuden ottelun alussa. */
  settle(): void;
  destroy(): void;
}

async function loadImage(name: ArtName | GroundName): Promise<HTMLImageElement | null> {
  const url = IMAGES[name];
  if (!url) return null;
  const img = new Image();
  img.src = url;
  try { await img.decode(); return img; } catch { console.warn(`Kuvaa ei saatu: ${name} (${url})`); return null; }
}

/** Kuvan ääriviivan ulkopuolinen reunus. Keskusta jää tyhjäksi, jotta läpikuultava hahmo näkyy puhtaana. */
function outlineOf(p: Piece): Piece {
  const f = p.texture.frame, k = 0.75, pad = 14, w = Math.ceil(f.width * k) + pad * 2, h = Math.ceil(f.height * k) + pad * 2;
  const [el, c] = newCanvas(w, h), from = p.texture.source.resource as CanvasImageSource;
  const stamp = (r: number, alpha: number): void => {
    c.globalAlpha = alpha;
    for (let i = 0; i < 16; i++) c.drawImage(from, f.x, f.y, f.width, f.height, pad + Math.cos(i * 0.3927) * r, pad + Math.sin(i * 0.3927) * r, f.width * k, f.height * k);
  };
  for (const [r, a] of [[11, 0.03], [8, 0.05], [5.5, 0.1]]) stamp(r, a);
  stamp(3, 1);
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-in'; c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'destination-out'; c.drawImage(from, f.x, f.y, f.width, f.height, pad, pad, f.width * k, f.height * k);
  const texture = new Texture({ source: new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' }) });
  const unit = p.w / (f.width * k);
  return { texture, w: w * unit, h: h * unit, ax: (pad + p.ax * f.width * k) / w, ay: (pad + p.ay * f.height * k) / h };
}

const PALE = 0.4; // näin paljon värit siirtyvät kohti valkoista

/** Sama kuva vaaleampana: läpinäkyvyys säilyy, värit ja viivat vaalenevat. */
function paleOf(p: Piece): Piece {
  const f = p.texture.frame, w = Math.ceil(f.width), h = Math.ceil(f.height);
  const [el, c] = newCanvas(w, h);
  c.drawImage(p.texture.source.resource as CanvasImageSource, f.x, f.y, f.width, f.height, 0, 0, w, h);
  c.globalCompositeOperation = 'source-atop'; c.fillStyle = `rgba(255,255,255,${PALE})`; c.fillRect(0, 0, w, h);
  const texture = new Texture({ source: new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' }) });
  return { texture, w: p.w, h: p.h, ax: p.ax, ay: p.ay };
}

/** Lisää talvisen lumikerroksen valmiin rakennuksen, muurin, portin tai kaivoksen katoille ja yläreunoille. */
function snowRoofOf(p: Piece, name: ArtName): Piece {
  const f = p.texture.frame;
  const padTop = 4;
  const w = Math.ceil(f.width), h = Math.ceil(f.height) + padTop;
  const [el, c] = newCanvas(w, h);
  const from = p.texture.source.resource as CanvasImageSource;
  c.drawImage(from, f.x, f.y, f.width, f.height, 0, padTop, f.width, f.height);
  const img = c.getImageData(0, 0, w, h);
  const data = img.data;

  const alphaAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : data[(y * w + x) * 4 + 3]);
  let minY = h, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 140) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const spanH = Math.max(1, maxY - minY);
  const isWall = name.startsWith('wall.') || name.startsWith('gate.');
  const isMine = name.startsWith('mine');
  const isTower = name.includes('Tower');
  const baseFrac = isWall ? 0.14 : isMine ? 0.14 : isTower ? 0.15 : 0.15;
  const maxYFrac = isWall ? 0.50 : isMine ? 0.56 : isTower ? 0.44 : 0.62;
  const yCapLimit = minY + spanH * maxYFrac;

  let seed = 0;
  for (let i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) & 0xffff;
  const wave = (x: number): number =>
    0.5 + 0.30 * Math.sin(x * 0.085 + seed * 0.17) + 0.20 * Math.sin(x * 0.19 + seed * 0.41);

  const spanWidth = (x: number, y: number): number => {
    if (alphaAt(x, y) <= 120) return 0;
    let l = 0, r = 0;
    while (l < 14 && alphaAt(x - l - 1, y) > 120) l++;
    while (r < 14 && alphaAt(x + r + 1, y) > 120) r++;
    return 1 + l + r;
  };
  /** Palauttaa y-koordinaatin, johon hypätään, jos (x, y) kuuluu ilmassa liehuvaan lippuun tai ohueen tankoon. */
  const skipFloating = (x: number, y: number): number => {
    if (isWall || isMine || isTower || y > minY + spanH * 0.34) return -1;
    let thin = 0;
    const lim = Math.min(yCapLimit, y + 44);
    for (let yy = y + 3; yy <= lim; yy++) {
      if (spanWidth(x, yy) <= 8) {
        thin++;
        if (thin >= 6) {
          let end = yy;
          while (end <= yCapLimit && spanWidth(x, end) <= 8) end++;
          return end - 1;
        }
      } else thin = 0;
    }
    return -1;
  };

  // Etsi jokaisesta sarakkeesta ylin leveä kattopinta (ohittaa ohuet tangot ja ilmassa liehuvat liput)
  const rawTop = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) {
    for (let y = minY; y <= yCapLimit; y++) {
      if (alphaAt(x, y) <= 150) continue;
      if (spanWidth(x, y + 2) >= 7) {
        const jump = skipFloating(x, y);
        if (jump >= 0) { y = jump; continue; }
        rawTop[x] = y;
        break;
      }
    }
  }
  // Pehmeä mediaanisuodatus yhden pikselin piikeille säilyttäen sakarat ja tornit
  const topY = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) {
    const a = x > 0 ? rawTop[x - 1] : rawTop[x], b = rawTop[x], d0 = x + 1 < w ? rawTop[x + 1] : rawTop[x];
    if (b < 0) continue;
    if (a >= 0 && d0 >= 0) topY[x] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), d0));
    else topY[x] = b;
  }

  // Erottele kapeat katon yläpuolelle nousevat ulokkeet (esim. savupiiput) yhtenäisestä kattolinjasta,
  // jotta katon harjalumi jatkuu niiden ohi luontevasti eikä katkea jyrkkään suorakulmaiseen pykälään.
  const roofY = Int32Array.from(topY);
  const bumpW = new Int32Array(w);
  const bumpEdge = new Float32Array(w);
  if (!isWall && !isMine && !isTower) {
    const isDropL = (i: number): boolean => i >= 4 && i + 1 < w && topY[i - 4] >= 0 && topY[i + 1] >= 0 && topY[i - 4] - topY[i + 1] >= 9;
    const isDropR = (i: number): boolean => i >= 1 && i + 4 < w && topY[i + 4] >= 0 && topY[i - 1] >= 0 && topY[i + 4] - topY[i - 1] >= 9;
    let x = 4;
    while (x < w - 5) {
      if (!isDropL(x)) { x++; continue; }
      const xL = x - 4;
      let xR = -1;
      for (let r = x + 4; r <= Math.min(w - 5, x + 46); r++) {
        if (topY[r] < 0) break;
        if (isDropR(r)) { xR = r + 4; break; }
      }
      if (xR > 0 && xR - xL <= 54 && Math.abs(topY[xL] - topY[xR]) <= 16) {
        const yL = topY[xL], yR = topY[xR];
        const span = xR - xL;
        for (let i = xL + 1; i < xR; i++) {
          const t = (i - xL) / span;
          const base = Math.round(yL + (yR - yL) * t);
          if (topY[i] >= 0 && base > topY[i] && alphaAt(i, base) > 120) {
            roofY[i] = base;
            if (base - topY[i] >= 6) {
              bumpW[i] = span;
              // 0 ulokkeen reunoilla, 1 keskellä (pyöristää savupiipun lumilakin kulmat)
              bumpEdge[i] = Math.sin(Math.PI * t);
            }
          }
        }
        x = xR;
      } else {
        x++;
      }
    }
  }

  const snowMask = new Float32Array(w * h);
  const shadowMask = new Uint8Array(w * h);
  const markCap = (x: number, startY: number, thick: number, crown: boolean, yLim: number): void => {
    const t = Math.max(4, thick);
    const y0 = crown ? Math.max(1, startY - 2) : startY;
    const y1 = Math.min(h - 2, Math.floor(Math.min(yLim, startY + t)));
    for (let y = y0; y <= y1; y++) {
      const idx = y * w + x;
      if (y >= startY && data[idx * 4 + 3] <= 125) continue;
      const depth = Math.max(0.08, Math.min(1, (y1 - y + 1) / (t + (crown ? 2 : 0))));
      if (depth > snowMask[idx]) snowMask[idx] = depth;
    }
    for (let dy = 1; dy <= 2; dy++) {
      const sy = y1 + dy;
      if (sy < h && data[(sy * w + x) * 4 + 3] > 140) shadowMask[sy * w + x] = 1;
    }
  };

  // Vaihe A: ylin katto-/harjapinta jokaiselle rakennukselle, muurille, portille ja kaivokselle
  const maxBase = isWall ? 14 : isMine ? 22 : isTower ? 19 : 21;
  const baseThick = Math.max(6, Math.min(maxBase, spanH * baseFrac));
  for (let x = 0; x < w; x++) {
    const ry = roofY[x];
    if (ry < 0) continue;
    const xl = x >= 2 && roofY[x - 2] >= 0 ? roofY[x - 2] : ry;
    const xr = x + 2 < w && roofY[x + 2] >= 0 ? roofY[x + 2] : ry;
    const slope = Math.abs(xr - xl) * 0.25;
    const slopeScale = Math.max(0.28, Math.min(1, 1 - (slope - 1.5) * 0.32));
    const thick = Math.max(5, baseThick * (0.62 + 0.68 * wave(x))) * slopeScale;
    markCap(x, ry, thick, slope < 2.2, yCapLimit);
    // Kapea savupiippu tms. uloke saa yläreunaansa vain pienen pyöreän lumilakin
    if (bumpW[x] > 0 && topY[x] >= 0 && ry - topY[x] >= 6) {
      const capThick = Math.max(4, Math.min(10, (ry - topY[x]) * 0.42)) * (0.45 + 0.55 * bumpEdge[x]);
      markCap(x, topY[x], capThick, true, ry - 2);
    }
  }

  // Vaihe B: alemmat katonlappeet (joukkueen katon väri + mahdolliset sivusiivet tyhjän välin alla)
  const tinted = teamRoofHue(name);
  const isTeamRoof = (idx4: number): boolean => {
    const r = data[idx4], g = data[idx4 + 1], b = data[idx4 + 2], a = data[idx4 + 3];
    if (a < 180) return false;
    if (tinted !== null) { // pelaajan värinen katto: sävy lähellä katon väriä ja selvästi kylläinen
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = (mx - mn) / (255 - Math.abs(mx + mn - 255));
      if (mx - mn < 40 || mx < 90 || sat < 0.5) return false; // puu ja kulta ovat himmeämpiä
      let h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
      h = (h * 60 + 360) % 360;
      return Math.min(Math.abs(h - tinted), 360 - Math.abs(h - tinted)) < 16;
    }
    // Sininen oma katto tai punainen viholliskatto (jättää räystään alareunan näkyviin joukkuevärin tunnistamiseksi)
    const blueRoof = b > 110 && b > r + 26 && b > g + 6 && r < 115;
    const redRoof = r > 125 && r > g + 34 && r > b + 34 && g < 110;
    return blueRoof || redRoof;
  };
  if (!isWall && !isMine) {
    const secLim = minY + spanH * 0.65;
    for (let x = 0; x < w; x++) {
      const ty = roofY[x];
      if (ty < 0) continue;
      // 1) Sivusiipi/uloke tyhjän välin alla
      let gap = 0;
      for (let y = ty + 6; y <= secLim; y++) {
        if (alphaAt(x, y) < 80) gap++;
        else if (gap >= 4) {
          let solid = 0;
          for (let dx = -2; dx <= 2; dx++) if (alphaAt(x + dx, y + 2) > 130) solid++;
          if (solid >= 4) {
            const thick = Math.max(5, Math.min(22, spanH * 0.11 * (0.75 + 0.55 * wave(x + 19))));
            markCap(x, y, thick, true, secLim);
          }
          gap = 0;
        } else gap = 0;
      }
      // 2) Joukkueväriset alempien kerrosten katot (peitetään vain yläosa ~52%, jotta joukkueväri pysyy selvänä)
      let y = Math.floor(ty + 4);
      while (y <= secLim) {
        if (!isTeamRoof((y * w + x) * 4)) { y++; continue; }
        const start = y;
        while (y <= secLim && isTeamRoof((y * w + x) * 4)) y++;
        const runH = y - start;
        if (runH >= 9) {
          const cover = runH * (0.46 + 0.18 * wave(x + 37));
          markCap(x, start, Math.min(26, cover), false, start + runH * 0.72);
        }
      }
    }
  }

  // Vaihe C: piirrä lumikerros, pehmeä viileä varjoreuna ja yläreunan ohut musteviiva
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x, o = idx * 4;
      const sm = snowMask[idx];
      if (sm > 0) {
        const edgeMix = Math.max(0, Math.min(1, (sm - 0.12) / 0.34));
        const jitter = (Math.sin(x * 0.7 + y * 1.1 + seed) * 0.5 + 0.5) * 6 - 3;
        const sr = Math.min(255, Math.max(0, 204 + (246 - 204) * edgeMix + jitter));
        const sg = Math.min(255, Math.max(0, 222 + (250 - 222) * edgeMix + jitter));
        const sb = Math.min(255, Math.max(0, 238 + (254 - 238) * edgeMix + jitter * 0.6));
        const a0 = data[o + 3];
        if (a0 < 120) {
          data[o] = sr; data[o + 1] = sg; data[o + 2] = sb; data[o + 3] = 242;
        } else {
          const lum = 0.3 * data[o] + 0.59 * data[o + 1] + 0.11 * data[o + 2];
          // Säilytä tummien musteviivojen rakenne kevyesti läpikuultavana
          const blend = lum < 58 ? 0.58 + 0.28 * edgeMix : 0.90 + 0.06 * edgeMix;
          data[o] = data[o] + (sr - data[o]) * blend;
          data[o + 1] = data[o + 1] + (sg - data[o + 1]) * blend;
          data[o + 2] = data[o + 2] + (sb - data[o + 2]) * blend;
          data[o + 3] = Math.max(a0, 245);
        }
      } else if (shadowMask[idx] && data[o + 3] > 140) {
        data[o] *= 0.78;
        data[o + 1] *= 0.82;
        data[o + 2] *= 0.90;
      }
    }
  }
  // Ohut satukirjamainen mustereuna uuden lumikinoksen yläpuolella
  for (let y = 1; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (snowMask[idx] > 0.6 && snowMask[idx - w] === 0) {
        const up = (idx - w) * 4;
        if (data[up + 3] < 90) {
          data[up] = 66; data[up + 1] = 56; data[up + 2] = 48; data[up + 3] = 175;
        }
      }
    }
  }
  c.putImageData(img, 0, 0);

  const texture = new Texture({
    source: new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' }),
  });
  const unit = p.w / f.width;
  return { texture, w: w * unit, h: h * unit, ax: p.ax, ay: (padTop + p.ay * f.height) / h };
}

/** Pelaajan värisen rakennuksen katon sävy (0..360) tai null, jos kuva on oletusvärinen. */
function teamRoofHue(name: ArtName): number | null {
  const { base, color } = splitArt(name), side = color === null ? null : teamOf(base);
  if (side === null || color === null) return null;
  const n = parseInt(shiftShade(side === 'enemy' ? '#b23a2c' : '#3465a8', side, color).slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === mn) return null;
  const h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
  return (h * 60 + 360) % 360;
}

const PAD = 8, SIZE = 4096;
const FLAT_GAP_MS = 16;   // pohjasivun loput kuvat maalataan pääsäikeessä yksi kerrallaan, jottei ruutu nyi
const REST_DELAY_MS = 4_000; // ellei mitään piirretä (esim. verkkoaula), loput kuvat aloitetaan viimeistään tällöin

const pause = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms); });

/** Asettelee kuvat riveittäin niin monelle sivulle kuin tarvitaan. */
function pack(names: readonly ArtName[]): { slots: Slot[]; h: number }[] {
  const items = names.map((name): Slot => { const f = DEFS.get(name)!; return { name, x: 0, y: 0, w: Math.round(f.w * f.px), h: Math.round(f.h * f.px) }; });
  items.sort((a, b) => b.h - a.h || b.w - a.w);
  const pages: { slots: Slot[]; h: number }[] = [];
  let x = PAD, y = PAD, row = 0;
  for (const it of items) {
    if (x + it.w + PAD > SIZE) { x = PAD; y += row + PAD; row = 0; }
    if (!pages.length || y + it.h + PAD > SIZE) { x = y = PAD; row = 0; pages.push({ slots: [], h: 0 }); }
    const page = pages[pages.length - 1]!;
    it.x = x; it.y = y; x += it.w + PAD; row = Math.max(row, it.h);
    page.h = Math.max(page.h, y + it.h + PAD);
    page.slots.push(it);
  }
  return pages;
}

const sheetSource = (resource: HTMLCanvasElement): CanvasSource =>
  new CanvasSource({ resource, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' });

export async function loadArt(): Promise<Art> {
  const files = new Map<ArtName, HTMLImageElement>();
  await Promise.all((Object.keys(IMAGES) as (ArtName | GroundName)[]).filter((n) => !(n in GROUND)).map(async (n) => {
    const img = await loadImage(n);
    if (img) files.set(n as ArtName, img);
  }));

  // Pohjasivu: ParticleContainerin kuvat pysyvät aina samassa atlaksessa. Leimojen fontti on vain pääsäikeessä.
  const own = (n: ArtName): boolean => FLAT.test(n) || n.startsWith('stamp.');
  const names = artNames().filter((n) => !n.startsWith('icon.'));
  const flat = pack(names.filter(own));
  if (flat.length !== 1) throw new Error('Pohjakuvat eivät mahdu yhdelle sivulle.');
  const rest = pack(names.filter((n) => !own(n) && !files.has(n)));
  const flatSlots = new Map(flat[0]!.slots.map((s) => [s.name, s]));
  const [flatSheet, flatCtx] = newCanvas(SIZE, flat[0]!.h), flatSource = sheetSource(flatSheet);

  const sources: TextureSource[] = [flatSource];
  const arrived = new Set<number>(); // valmiit atlaksen sivut
  const pieces = new Map<ArtName, Piece>();
  const loose = new Map<ArtName, Piece>();  // yksittäin maalatut
  const same = new Map<ArtName, ArtName>();  // värillinen nimi, jonka kuva on sama kuin perusnimen
  const later = new Map<ArtName, Piece>();  // samat kuvat atlaksessa: vaihdetaan settle()-kutsussa
  const retired: Piece[] = [];
  const waiting: TextureSource[] = [];      // sivut ja talvikuvat, joita ei ole vielä lähetetty näytönohjaimelle
  const unsent = new Set<ArtName>();        // pohjasivulle maalatut, joita näytönohjain ei vielä tunne
  let stale = false, complete = false, destroyed = false;
  let job: Promise<void> | null = null, worker: Worker | null = null;

  const pieceOf = (name: ArtName, source: TextureSource, frame?: Rectangle): Piece => {
    const f = defOf(name)!;
    return { texture: new Texture({ source, ...(frame ? { frame } : {}) }), w: f.tiles, h: f.tiles * f.h / f.w, ax: f.ax, ay: f.ay };
  };
  const frameOf = (s: Slot): Rectangle => new Rectangle(s.x, s.y, s.w, s.h);
  const paintFlat = (s: Slot): Piece => {
    const img = files.get(s.name);
    if (img) flatCtx.drawImage(img, s.x, s.y, s.w, s.h); else paintSlot(flatCtx, s);
    const p = pieceOf(s.name, flatSource, frameOf(s));
    pieces.set(s.name, p);
    unsent.add(s.name);
    return p;
  };
  const paintLoose = (name: ArtName): Piece => {
    let el: HTMLCanvasElement;
    const img = files.get(name);
    if (img) {
      const f = DEFS.get(name)!, [c, ctx] = newCanvas(Math.round(f.w * f.px), Math.round(f.h * f.px));
      ctx.drawImage(img, 0, 0, c.width, c.height);
      el = c;
    } else {
      const painted = paintTeam(name);
      el = painted.el;
      // Pelaajan värissä pyydetty kuva, jossa ei ole joukkueen väriä (esim. muurin työmaa): käytetään perusnimen kuvaa.
      if (!painted.team && name.includes('@')) { const base = splitArt(name).base; same.set(name, base); return get(base); }
    }
    const p = pieceOf(name, sheetSource(el));
    pieces.set(name, p);
    loose.set(name, p);
    return p;
  };
  const get = (name: ArtName): Piece => {
    const alias = same.get(name);
    if (alias) return get(alias);
    let p = pieces.get(name);
    if (!p) {
      if (!defOf(name) || name.startsWith('icon.')) return get(missing(name));
      const slot = flatSlots.get(name);
      p = slot ? paintFlat(slot) : paintLoose(name);
    }
    if (unsent.size && unsent.has(name)) stale = true;
    return p;
  };

  const addPage = (page: number, source: TextureSource): void => {
    arrived.add(page);
    sources.push(source);
    for (const s of rest[page]!.slots) (loose.has(s.name) ? later : pieces).set(s.name, pieceOf(s.name, source, frameOf(s)));
  };
  const inWorker = (): Promise<void> => new Promise((ok, fail) => {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('OffscreenCanvas ei ole käytettävissä');
    worker = new Worker(new URL('./paint-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<PaintedPage>) => {
      if (destroyed) { e.data.image.close(); return; }
      // Säikeestä tullut kuva on jo kerrottu läpinäkyvyydellä.
      const source = new ImageSource({ resource: e.data.image, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiplied-alpha' });
      source.autoGarbageCollect = false; // PixiJS vapauttaisi minuutin käyttämättä olleen sivun, ja kymmenien megatavujen uusi lähetys nykäisisi peliä
      addPage(e.data.page, source);
      waiting.push(source);
      if (arrived.size === rest.length) ok();
    };
    worker.onerror = (e) => fail(new Error(e.message));
    worker.postMessage({ size: SIZE, pages: rest } satisfies PageJob);
  });
  /** Varatapa ilman säiettä: samat sivut pääsäikeessä kuva kerrallaan. */
  const inline = async (): Promise<void> => {
    for (const [i, page] of rest.entries()) {
      if (arrived.has(i)) continue; // säie ehti tehdä tämän ennen virhettä
      const [el, c] = newCanvas(SIZE, page.h);
      for (const s of page.slots) {
        paintSlot(c, s);
        await pause(0);
        if (destroyed) return;
      }
      addPage(i, sheetSource(el));
    }
  };
  const paintAll = async (): Promise<void> => {
    const pages = inWorker().catch(inline).finally(() => { worker?.terminate(); worker = null; });
    await document.fonts.load('54px "IM Fell English"').catch(() => undefined); // leimojen teksti
    for (const s of flatSlots.values()) {
      if (destroyed) return;
      if (pieces.has(s.name)) continue;
      paintFlat(s);
      await pause(FLAT_GAP_MS);
    }
    if (unsent.size) stale = true;
    await pages;
    complete = !destroyed;
  };
  const paintRest = (): Promise<void> => (job ??= paintAll());
  const timer = setTimeout(() => void paintRest(), REST_DELAY_MS);

  const ground = {} as Art['ground'];
  for (const name of Object.keys(GROUND) as GroundName[]) {
    const [el, c] = newCanvas(1024, 1024);
    const img = await loadImage(name);
    if (img) c.drawImage(img, 0, 0, 1024, 1024); else GROUND[name](c, 1024);
    ground[name] = new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', addressMode: 'repeat' });
  }
  const auras = new Map<ArtName, Piece>();
  const winters = new Map<ArtName, Piece>();
  const pales = new Map<string, Piece>();
  const winterOf = (name: ArtName): Piece => {
    let p = winters.get(name);
    if (!p) { p = snowRoofOf(get(name), name); winters.set(name, p); }
    return p;
  };
  return {
    atlases: sources, ground, get, paintRest,
    get complete() { return complete; },
    aura: (name) => {
      let p = auras.get(name);
      if (!p) { p = outlineOf(get(name)); auras.set(name, p); }
      return p;
    },
    winter: winterOf,
    prepareWinter: (name) => {
      if (winters.has(name)) return false;
      const p = snowRoofOf(get(name), name);
      winters.set(name, p);
      waiting.push(p.texture.source);
      return true;
    },
    pale: (name, winter = false) => {
      const key = winter ? `${name}|W` : name;
      let p = pales.get(key);
      if (!p) { p = paleOf(winter ? winterOf(name) : get(name)); pales.set(key, p); }
      return p;
    },
    nextPage: () => waiting.shift() ?? null,
    flush: () => {
      if (!stale) return;
      stale = false;
      unsent.clear();
      flatSource.update();
    },
    settle: () => {
      for (const [name, p] of later) {
        const old = loose.get(name);
        if (old) retired.push(old); // kerrokset voivat vielä pitää vanhaa kuvaa varastossa olevissa hahmoissa
        loose.delete(name);
        pieces.set(name, p);
      }
      later.clear();
    },
    destroy: () => {
      destroyed = true;
      clearTimeout(timer);
      worker?.terminate();
      for (const p of [...auras.values(), ...winters.values(), ...pales.values(), ...retired, ...loose.values()]) p.texture.destroy(true);
      for (const [name, p] of pieces) if (!loose.has(name)) p.texture.destroy();
      for (const p of later.values()) p.texture.destroy();
      for (const s of sources) s.destroy();
      for (const g of Object.values(ground)) g.destroy();
    },
  };
}
