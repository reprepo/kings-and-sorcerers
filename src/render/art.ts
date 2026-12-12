// KAIKKI pelin kuvat nimettyinä tekstuureina. Muu piirtokoodi pyytää kuvia vain täältä.
//
// Kuvan vaihtaminen tiedostoksi: laita tiedosto kansioon public/art ja lisää rivi IMAGES-tauluun, esim.
//   'tree.0.colour': '/art/puu1.png',
// Kuva venytetään samaan laatikkoon (DEFS: w x h), joten pidä sivusuhde ja jätä tausta läpinäkyväksi.
// Ankkuri (ax, ay) on kohta, joka osuu ruudun keskelle: puulla tyvi, yksiköllä jalat.
import '@fontsource/im-fell-english/latin-400.css';
import { CanvasSource, Rectangle, Texture } from 'pixi.js';
import type { BuildingKind } from '../sim/types';
import * as d from './drawings';
import type { Ctx } from './pen';
import * as s from './structures';

export const TREES = 6, MOUNTAINS = 5, HOUSES = 4, TUFTS = 3, WAVES = 2, DASHES = 3;

type Look = d.Look;
type UnitLook = d.UnitLook;
type Kind = 'commander' | 'worker' | 'swordsman' | 'archer' | 'scout' | 'messenger';
export type ArtName =
  | `${'tree' | 'mountain' | 'house' | 'tuft' | 'wave'}.${number}.${Look}`
  | `keep.enemy.${Look}` | `bridge.${Look}` | `mine.${Look}` | `stump.${Look}`
  | `building.${BuildingKind}.${s.Stage}.${Look}`
  | `unit.${Kind}.${UnitLook}` | 'unit.worker.busy' | `unit.worker.${'wood' | 'build'}.${'own' | 'ghost'}`
  | `stop.${'sent' | 'preview'}.${d.StopIcon}` | `digit.${number}` | 'glow'
  | `tool.${d.Tool}` | `carry.${'gold' | 'wood'}.${'own' | 'ghost'}` | `chips.${'gold' | 'wood' | 'stone'}`
  | 'smoke' | 'dust' | `flame.${number}` | 'ring.building'
  | 'ring' | 'badge.question' | 'badge.scroll' | 'badge.stop' | 'arrow' | 'impact'
  | `route.dash.${number}` | 'route.halo' | `goal.preview.${'move' | 'attack' | 'fight'}`
  | 'goal.move' | 'goal.attack' | 'goal.lie' | 'stamp.lie' | 'white' | 'shadow';
export type GroundName = 'ground.parchment' | 'ground.grass' | 'ground.water';

/** Kuvatiedostot, jotka korvaavat koodilla piirretyn kuvan. Puuttuva tai rikkinäinen kuva korvataan piirroksella. */
export const IMAGES: Partial<Record<ArtName | GroundName, string>> = {};

interface Def {
  w: number; h: number;     // piirroksen koordinaatisto
  px: number;               // tekstuurin pikseleitä yhtä yksikköä kohti
  ax: number; ay: number;   // ankkuri 0..1
  tiles: number;            // leveys ruutuina, kun mittakaava on 1
  draw: (c: Ctx) => void;
}

const DEFS = new Map<ArtName, Def>();
const def = (name: ArtName, w: number, h: number, px: number, ax: number, ay: number, tiles: number, draw: Def['draw']): void => {
  DEFS.set(name, { w, h, px, ax: ax / w, ay: ay / h, tiles, draw });
};
const times = (n: number, f: (i: number) => void): void => { for (let i = 0; i < n; i++) f(i); };

for (const look of ['ink', 'colour'] as const) {
  times(TREES, (i) => def(`tree.${i}.${look}`, 128, 128, 1.25, 64, 112, 1.72, (c) => d.drawTree(c, look, i)));
  times(MOUNTAINS, (i) => def(`mountain.${i}.${look}`, 192, 160, 1.25, 96, 138, 2.1, (c) => d.drawMountain(c, look, i)));
  times(HOUSES, (i) => def(`house.${i}.${look}`, 128, 128, 1.5, 64, 100, 1.75, (c) => d.drawHouse(c, look, i)));
  times(TUFTS, (i) => def(`tuft.${i}.${look}`, 64, 48, 1, 32, 36, 0.6, (c) => d.drawTuft(c, look, i)));
  times(WAVES, (i) => def(`wave.${i}.${look}`, 64, 48, 1, 32, 28, 0.85, (c) => d.drawWave(c, look, i)));
  def(`keep.enemy.${look}`, 320, 320, 1.2, 160, 200, 4.1, (c) => s.drawKeep(c, look, true));
  // Rakennuksen ankkuri on sen ruutujen keskikohta.
  for (const stage of s.STAGES) {
    for (const kind of ['main', 'barracks'] as const) def(`building.${kind}.${stage}.${look}`, 320, 320, 1.2, 160, 200, 4.1, (c) => s.drawBuilding(c, kind, stage, look));
    def(`building.farm.${stage}.${look}`, 256, 256, 1.2, 128, 150, 2.9, (c) => s.drawBuilding(c, 'farm', stage, look));
  }
  def(`mine.${look}`, 256, 256, 1.2, 128, 152, 3, (c) => s.drawMine(c, look));
  def(`stump.${look}`, 64, 48, 1, 32, 38, 0.62, (c) => s.drawStump(c, look));
  def(`bridge.${look}`, 384, 192, 1.1, 192, 96, 4, (c) => d.drawBridge(c, look));
}
const SIZE: Record<Kind, number> = { commander: 2.2, worker: 1.65, swordsman: 1.7, archer: 1.7, scout: 1.95, messenger: 1.7 };
for (const look of ['own', 'enemy', 'ghost', 'mark'] as const) {
  for (const kind of ['commander', 'worker', 'swordsman', 'archer', 'scout', 'messenger'] as const) {
    def(`unit.${kind}.${look}`, 128, 128, 1.5, 62, 114, SIZE[kind], (c) => d.drawUnit(c, kind, look));
  }
}
// Työnteko: hahmo ilman työkalua, erikseen heilahtava työkalu (ankkuri otteessa) ja lastut. Kantamus kiinnittyy olalle.
def('unit.worker.busy', 128, 128, 1.5, 62, 114, SIZE.worker, (c) => d.drawUnit(c, 'workerBusy', 'own'));
for (const l of ['own', 'ghost'] as const) {
  def(`unit.worker.wood.${l}`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => d.drawUnit(c, 'workerWood', l));
  def(`unit.worker.build.${l}`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => d.drawUnit(c, 'workerBuild', l));
}
for (const t of ['pick', 'axe', 'hammer'] as const) def(`tool.${t}`, 80, 96, 1.5, 40, 78, (SIZE.worker * 80) / 128, (c) => d.drawTool(c, t));
for (const g of ['gold', 'wood'] as const) for (const l of ['own', 'ghost'] as const) def(`carry.${g}.${l}`, 72, 64, 1.5, 44, 40, (SIZE.worker * 72) / 128, (c) => d.drawCarry(c, g, l));
for (const g of ['gold', 'wood', 'stone'] as const) def(`chips.${g}`, 64, 64, 1, 32, 40, 0.9, (c) => s.drawChips(c, g));
def('smoke', 64, 64, 1, 32, 32, 1, (c) => s.drawPuff(c, true));
def('dust', 64, 64, 1, 32, 32, 1, (c) => s.drawPuff(c, false));
times(3, (i) => def(`flame.${i}`, 64, 80, 1, 32, 74, 0.8, (c) => s.drawFlame(c, i)));
def('ring.building', 384, 288, 1, 192, 144, 1, s.drawWideRing);
def('ring', 128, 80, 1, 64, 40, 1.35, d.drawRing);
for (const b of ['question', 'scroll', 'stop'] as const) def(`badge.${b}`, 64, 64, 1, 32, 32, 0.55, (c) => d.drawBadge(c, b));
def('arrow', 96, 24, 1, 48, 12, 0.95, d.drawArrow);
def('impact', 96, 96, 1, 48, 48, 0.9, d.drawImpact);
def('goal.move', 64, 64, 1, 32, 32, 0.8, (c) => d.drawCross(c, '#3b2818'));
for (const [kind, color] of [['move', '#fffbe6'], ['attack', '#ffb7a3'], ['fight', '#ffdf7d']] as const) {
  def(`goal.preview.${kind}`, 64, 64, 1, 32, 32, 0.95, (c) => d.drawPreviewGoal(c, color));
}
// Käskyjono: merkin ankkuri on numeron keskellä.
for (const k of ['move', 'attack', 'gather', 'build'] as const) {
  def(`stop.sent.${k}`, 112, 100, 1.2, 46, 56, 1.45, (c) => d.drawStop(c, k, false));
  def(`stop.preview.${k}`, 112, 100, 1.2, 46, 56, 1.45, (c) => d.drawStop(c, k, true));
}
times(10, (i) => def(`digit.${i}`, 40, 48, 1.2, 20, 24, 0.4, (c) => d.drawDigit(c, i)));
def('glow', 64, 64, 1, 32, 32, 1, (c) => {
  const g = c.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,214,120,.95)'); g.addColorStop(0.4, 'rgba(255,186,80,.5)'); g.addColorStop(1, 'rgba(255,170,60,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
});
// Valkoisia: reitin väri annetaan piirrettäessä.
times(DASHES, (i) => def(`route.dash.${i}`, 64, 12, 1, 32, 6, 0.5, (c) => d.drawDash(c, i)));
def('route.halo', 64, 16, 1, 32, 8, 0.5, d.drawDashHalo);
def('goal.lie', 64, 64, 1, 32, 32, 0.8, (c) => d.drawCross(c, '#b01d10'));
def('goal.attack', 96, 96, 1, 48, 48, 1.15, d.drawSwords);
def('stamp.lie', 320, 112, 1.2, 160, 56, 5, (c) => d.drawStamp(c, 'Väärennös'));
def('white', 8, 8, 1, 4, 4, 1, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 8, 8); });
def('shadow', 64, 32, 1, 32, 16, 1, (c) => {
  c.scale(1, 0.5);
  const g = c.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(30,22,10,.5)'); g.addColorStop(1, 'rgba(30,22,10,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
});

const GROUND: Record<GroundName, (c: Ctx, size: number) => void> = {
  'ground.parchment': d.drawParchment, 'ground.grass': d.drawGrass, 'ground.water': d.drawWater,
};

/** Kuva ja sen luontainen paikka: w = leveys ruutuina, ax ja ay = ankkuri. */
export interface Piece { texture: Texture; w: number; h: number; ax: number; ay: number }

export interface Art {
  get(name: ArtName): Piece;
  names: ArtName[];
  ground: Record<GroundName, CanvasSource>;
  atlas: CanvasSource;
  destroy(): void;
}

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  return [el, el.getContext('2d')!];
}

async function loadImage(name: ArtName | GroundName): Promise<HTMLImageElement | null> {
  const url = IMAGES[name];
  if (!url) return null;
  const img = new Image();
  img.src = url;
  try { await img.decode(); return img; } catch { console.warn(`Kuvaa ei saatu: ${name} (${url})`); return null; }
}

/** Piirtää kaikki kuvat yhteen atlakseen, jotta ne voi näyttää yhdellä piirtokutsulla. */
export async function loadArt(): Promise<Art> {
  await document.fonts.load('54px "IM Fell English"').catch(() => undefined);
  const PAD = 10, WIDTH = 4096;
  const items = [...DEFS].map(([name, f]) => ({ name, f, w: Math.round(f.w * f.px), h: Math.round(f.h * f.px), x: 0, y: 0 }));
  items.sort((a, b) => b.h - a.h || b.w - a.w);
  let x = PAD, y = PAD, row = 0;
  for (const it of items) {
    if (x + it.w + PAD > WIDTH) { x = PAD; y += row + PAD; row = 0; }
    it.x = x; it.y = y; x += it.w + PAD; row = Math.max(row, it.h);
  }
  const [sheet, sc] = canvas(WIDTH, y + row + PAD);
  await Promise.all(items.map(async ({ name, f, w, h, x: ix, y: iy }) => {
    const img = await loadImage(name);
    if (img) { sc.drawImage(img, ix, iy, w, h); return; }
    const [el, c] = canvas(w, h);
    c.scale(f.px, f.px);
    f.draw(c);
    sc.drawImage(el, ix, iy);
  }));
  const atlas = new CanvasSource({ resource: sheet, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' });
  const pieces = new Map<ArtName, Piece>();
  for (const { name, f, w, h, x: ix, y: iy } of items) {
    pieces.set(name, {
      texture: new Texture({ source: atlas, frame: new Rectangle(ix, iy, w, h) }),
      w: f.tiles, h: f.tiles * f.h / f.w, ax: f.ax, ay: f.ay,
    });
  }
  const ground = {} as Art['ground'];
  for (const name of Object.keys(GROUND) as GroundName[]) {
    const [el, c] = canvas(1024, 1024);
    const img = await loadImage(name);
    if (img) c.drawImage(img, 0, 0, 1024, 1024); else GROUND[name](c, 1024);
    ground[name] = new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', addressMode: 'repeat' });
  }
  return {
    atlas, ground, names: [...DEFS.keys()],
    get: (name) => {
      const p = pieces.get(name);
      if (!p) throw new Error(`Kuvaa ei ole: ${name}`);
      return p;
    },
    destroy: () => {
      for (const p of pieces.values()) p.texture.destroy();
      atlas.destroy();
      for (const g of Object.values(ground)) g.destroy();
    },
  };
}
