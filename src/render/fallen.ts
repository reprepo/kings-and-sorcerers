// Maassa makaavat kaatuneet: joukon omat vaatteet ja varusteet haalistuneina, ase pudonneena viereen. Kasvot jäävät aina piiloon.
// Pää on oikealla ja jalat vasemmalla; corpses.ts peilaa kuvan. Ei vaaleaa reunusta, joka kuuluu eläville. Vain art.ts käyttää näitä.
import type { Faction, UnitKind } from '../sim/types';
import { FALLEN_FOOT } from './fallen-foot';
import { FALLEN_MOUNTED } from './fallen-mounted';
import { FALLEN_ROBED } from './fallen-robed';
import { newCanvas, Pen, type Ctx } from './pen';
import { kit, type Kit } from './troops';

/** Kaatuneen piirros laatikon koordinaateissa. (ax, ay) = kohta, jossa joukko kuoli. unit = montako yksikköä on yksi ruutu. */
export interface Fallen { w: number; h: number; ax: number; ay: number; draw: (p: Pen, k: Kit) => void }
/** Piirroksen yksiköitä ruutua kohti: kaatunut on samaa kokoa kuin elävä joukko. */
export const FALLEN_UNIT = 78;

const DUST = [0x8a, 0x7c, 0x66] as const;
/** Väri haalistettuna kohti maan pölyä. */
function fade(color: string, t: number): string {
  const n = parseInt(color.slice(1), 16);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v, i) => Math.round((v + (DUST[i]! - v) * t) * 0.97).toString(16).padStart(2, '0')).join('');
}
/** Kaatuneen värit: puolen väri erottuu yhä, mutta kaikki on himmeämpää kuin elävällä ja iho on kalpea. */
export function deadKit(look: 'own' | 'enemy', faction: Faction): Kit {
  const k = kit(look, faction), out: Kit = { ...k };
  for (const q of ['main', 'dark', 'steel', 'wood', 'gold', 'horse', 'mane', 'paper', 'plume', 'fur', 'furDark', 'horn', 'trim', 'leather'] as const) out[q] = fade(k[q], 0.42);
  out.skin = look === 'own' ? '#c3b6a0' : '#b9aa95'; out.shine = out.steel; out.ink = '#33261a';
  return out;
}
/** Muut kuin kitin värit haalistetaan samoin. */
export const dull = (color: string): string => fade(color, 0.42);

export const fallenOf = (kind: UnitKind, faction: Faction): Fallen | undefined => (FALLEN_MOUNTED[kind] ?? FALLEN_ROBED[kind] ?? FALLEN_FOOT[kind])?.[faction];
const SNOW = '#f3f8fc', SNOW_SHADE = '#cfdde8';
/** Erikoisjoukolla on vain oman puolensa hahmo, vaikka toisen puolen liittolainen olisi perinyt sen. */
export const fallenFaction = (kind: UnitKind, faction: Faction): Faction => (fallenOf(kind, faction) ? faction : faction === 'brute' ? 'noble' : 'brute');

export function drawFallen(c: Ctx, kind: UnitKind, faction: Faction, look: 'own' | 'enemy' | 'snow'): void {
  const f = fallenOf(kind, faction);
  if (!f) return;
  if (look === 'snow') { snowOn(c, f, faction); return; }
  const k = deadKit(look, faction);
  f.draw(new Pen(c, 370, k.ink, 0.7), k);
}
/** Ruumiin päälle satanut lumi: yläreunoille kertyy kinos, vartalolla on laikkuja ja alareuna hukkuu lumeen. Kuva tulee ruumiin päälle. */
function snowOn(c: Ctx, f: Fallen, faction: Faction): void {
  const t = c.getTransform(), w = c.canvas.width, h = c.canvas.height, k = deadKit('own', faction);
  const [fig, g] = newCanvas(w, h), [snow, s] = newCanvas(w, h), p = new Pen(s, 371, k.ink, 1.6);
  g.setTransform(t); f.draw(new Pen(g, 370, k.ink, 0.7), k);
  // Hahmo miinus sama hahmo alempana = ylöspäin osoittavat reunat
  s.drawImage(fig, 0, 0); s.globalCompositeOperation = 'destination-out'; s.drawImage(fig, 0, 5.5 * t.d);
  s.globalCompositeOperation = 'source-over'; s.setTransform(t);
  for (let i = 0, n = Math.round(f.w / 34); i < n; i++) {
    const x = f.w * (0.1 + 0.8 * ((i + p.r() * 0.8) / n)), y = f.ay + (p.r() - 0.5) * f.h * 0.5;
    p.oval(x, y, 10 + p.r() * 8, 4 + p.r() * 3, '#fff', 0, k.ink, (p.r() - 0.5) * 0.5);
  }
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.globalCompositeOperation = 'destination-in'; s.drawImage(fig, 0, 0); s.drawImage(fig, 0, 0);
  s.globalCompositeOperation = 'source-in'; s.fillStyle = SNOW; s.fillRect(0, 0, w, h);
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 0.95; c.drawImage(snow, 0, 0); c.restore(); c.setTransform(t);
  const q = new Pen(c, 372, SNOW_SHADE, 1.2); // matala kinos alareunassa
  for (let i = 0; i < 5; i++) { const x = f.w * (0.2 + i * 0.15), y = f.ay + f.h * (0.24 + q.r() * 0.08); q.oval(x, y + 2, f.w * 0.085, 4.6, SNOW_SHADE); q.oval(x, y, f.w * 0.08, 4, SNOW); }
}
