// Pelin kuvat käyttöliittymän nappeihin: samat piirrokset kuin kartalla, data-osoitteina omissa väreissä.
import type { BuildingKind, Faction, UnitKind } from '../sim/types';
import { buildingArt, IMAGES, paint, unitArt, type ArtName } from './art';
import type { MagicIcon } from './magic-art';

export type { MagicIcon };

const cache = new Map<ArtName, string>();

/** Rajaa tyhjät reunat pois ja keskittää kuvan neliöön. */
function icon(name: ArtName, size = 128): string {
  const old = cache.get(name) ?? IMAGES[name];
  if (old) return old;
  const pic = paint(name), { width: w, height: h } = pic, px = pic.getContext('2d')!.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const out = document.createElement('canvas'), bw = x1 - x0 + 1, bh = y1 - y0 + 1, k = (size - 4) / Math.max(bw, bh);
  out.width = out.height = size;
  const c = out.getContext('2d', { willReadFrequently: true })!;
  c.imageSmoothingQuality = 'high';
  c.drawImage(pic, x0, y0, bw, bh, (size - bw * k) / 2, (size - bh * k) / 2, bw * k, bh * k);
  const url = out.toDataURL();
  cache.set(name, url);
  return url;
}

export const unitIcon = (kind: UnitKind, faction: Faction): string => icon(unitArt(kind, faction, 'own'));
/** Muurista näytetään suora pätkä. */
/** Telakasta näytetään eteläsuunta: laituri ja runko vajan edessä. */
export const buildingIcon = (kind: BuildingKind, faction: Faction): string => icon(buildingArt(kind, 'done', 'colour', false, faction, 10, 's'));
/** Manan, loitsujen, väärentämisen, korjaamisen ja koulutusajan kuvat paneeliin. */
export const magicIcon = (name: MagicIcon): string => icon(`icon.${name}`);
