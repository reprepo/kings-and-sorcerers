// Pelaajan tunnusväri rakennusten ja joukkojen piirroksiin. Piirrokset tehdään oletusväreillä: oma ja liittolaisen puoli
// sinisenä, vihollinen ja kartan leima punaisena. Muun aulavärin (PLAYER_COLORS) kuva maalataan samasta piirroksesta niin,
// että joukkueen sävyt siirretään pelaajan väriin: sävy kiertyy, kylläisyys ja vaaleus seuraavat värin eroa oletusväriin.
// Oletusväri jää kuvaan täsmälleen ennallaan. Ei PixiJS:ää eikä DOMia: kuvia maalaava säie käyttää samoja piirroksia.
import { PLAYER_COLORS } from '../sim/types';

/** Kenen sävyistä kuva on piirretty: oma (sininen), vihollinen (punainen) tai vihollisen merkintä kartalla (punainen leima). */
export type TeamSide = 'own' | 'enemy' | 'mark';
/** Puolen oletusväri aulan väreistä. */
export const DEFAULT_COLOR: Record<TeamSide, number> = { own: 0, enemy: 1, mark: 1 };

/** Aulavärin indeksi 0..5. */
export const colorIndex = (color: number): number => ((Math.round(color) % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length;

type Hsl = [number, number, number];
function toHsl(r: number, g: number, b: number): Hsl {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return [h < 0 ? h + 360 : h, s, l];
}
function toRgb([h, s, l]: Hsl): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round((v + m) * 255)))) as [number, number, number];
}
const hslOf = (n: number): Hsl => toHsl(n >> 16, (n >> 8) & 255, n & 255);
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

const cache = new Map<string, string>();
/** Värin sävy siirrettynä puolen oletusväristä pelaajan väriin. Hyväksyy muodot #rrggbb ja rgba(r,g,b,a).
 *  Lähes harmaat sävyt (kuten musteen paperi) jätetään ennalleen, ja oletusväri palauttaa värin sellaisenaan. */
export function shiftShade(css: string, side: TeamSide, color: number): string {
  const to = colorIndex(color), from = DEFAULT_COLOR[side];
  if (to === from) return css;
  const key = `${css}|${from}|${to}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let rgb: [number, number, number] | null = null, alpha: string | null = null;
  const hex = /^#([0-9a-f]{6})$/i.exec(css);
  if (hex) { const n = parseInt(hex[1]!, 16); rgb = [n >> 16, (n >> 8) & 255, n & 255]; } else {
    const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(css);
    if (m) { rgb = [Number(m[1]), Number(m[2]), Number(m[3])]; alpha = m[4] ?? null; }
  }
  let out = css;
  if (rgb) {
    const [h, s, l] = toHsl(...rgb);
    if (s >= 0.2) {
      const a = hslOf(PLAYER_COLORS[from]), b = hslOf(PLAYER_COLORS[to]);
      // Vaaleus muuttuu eniten keskisävyissä, jotta tummat viivat pysyvät tummina ja vaaleat katot vaaleina.
      const shifted = toRgb([(h + b[0] - a[0] + 360) % 360, clamp01(s * (b[1] / a[1])), clamp01(l + (b[2] - a[2]) * (1 - Math.abs(2 * l - 1)))]);
      out = alpha === null && hex ? '#' + shifted.map((v) => v.toString(16).padStart(2, '0')).join('') : `rgba(${shifted.join(',')},${alpha ?? 1})`;
    }
  }
  cache.set(key, out);
  return out;
}

// ---- Maalattavana oleva kuva ----
// Piirrokset ovat synkronisia, joten maalauksen ajan voimassa oleva väri riittää: kuvan nimi (art.ts) kertoo puolen ja värin.

let active: { side: TeamSide; color: number } | null = null;
let used = false;

/** Maalaa piirroksen puolen ja pelaajan värin kanssa. used = kysyikö piirros joukkueen väriä lainkaan. */
export function withTeam<T>(side: TeamSide, color: number, draw: () => T): { result: T; used: boolean } {
  const before = active, wasUsed = used;
  active = { side, color: colorIndex(color) }; used = false;
  try {
    const result = draw();
    return { result, used };
  } finally { active = before; used = wasUsed; }
}

/** Joukkueen väri maalattavaan kuvaan: oletusväri sellaisenaan, muu aulaväri siirrettynä. */
export function teamColor(css: string): string {
  if (!active) return css;
  used = true;
  return shiftShade(css, active.side, active.color);
}

/** Maalataanko kuvaa tämän puolen värillä juuri nyt. Palauttaa pelaajan värin tai null. */
export function activeColor(side: TeamSide): number | null {
  if (!active || active.side !== side) return null;
  used = true;
  return active.color;
}

/** Liittolaisen "kummittelevissa" kuvissa värit siirtyvät näin paljon kohti valkoista (atlas.ts, paleOf). */
export const PALE = 0.4;
export const paleTint = (rgb: number): number => [16, 8, 0].reduce((n, s) => { const v = (rgb >> s) & 255; return n | (Math.round(v + (255 - v) * PALE) << s); }, 0);
