// Rakentamisen, kouluttamisen ja resurssien puhdas logiikka. Ei DOMia.
import { BUILDINGS, QUEUE_MAX, TRAINING, type TrainableKind } from '../sim/data';
import { idx, inMap, MAP_SIZE, passable, T } from '../sim/types';
import type { BuildingKind, BuildingView, GameView, OwnView, PlaceResult, Resources, TrainResult, UnitKind, Vec } from '../sim/types';

export const isBuilder = (k: UnitKind): boolean => k === 'worker' || k === 'commander';
/** Kuka saa aloittaa rakennuksen: kuningas vain päärakennuksen, työläinen kaikki. */
export const canStart = (k: UnitKind, b: BuildingKind): boolean => k === 'worker' || (k === 'commander' && b === 'main');

const BUILD_ORDER: readonly BuildingKind[] = ['main', 'farm', 'barracks'];
/** Rakennukset, jotka valitut voivat aloittaa. Tyhjä, jos mukana on muitakin kuin rakentajia. */
export function buildOptions(units: readonly OwnView[]): BuildingKind[] {
  if (!units.length || !units.every((u) => isBuilder(u.kind))) return [];
  return BUILD_ORDER.filter((b) => units.some((u) => canStart(u.kind, b)));
}

// ---- Varat ----
export type Lack = 'gold' | 'wood' | 'food';
export interface Shortage { lacks: Lack[]; missing: Partial<Record<Lack, number>>; text: string }
const LACK_NAMES: Record<Lack, string> = { gold: 'kultaa', wood: 'puuta', food: 'ruokaa' };

/** Mitä hinnasta puuttuu. Null, kun varat riittävät. */
export function shortage(r: Resources, need: { gold: number; wood: number; food?: number }): Shortage | null {
  const missing: Shortage['missing'] = {}, food = need.food ?? 0;
  if (r.gold < need.gold) missing.gold = Math.ceil(need.gold - r.gold);
  if (r.wood < need.wood) missing.wood = Math.ceil(need.wood - r.wood);
  if (food > 0 && r.foodUsed + food > r.foodCap) missing.food = r.foodUsed + food - r.foodCap;
  const lacks = Object.keys(missing) as Lack[];
  return lacks.length ? { lacks, missing, text: `Puuttuu ${lacks.map((k) => `${missing[k]} ${LACK_NAMES[k]}`).join(' ja ')}` } : null;
}
export const buildShortage = (r: Resources, b: BuildingKind): Shortage | null => shortage(r, BUILDINGS[b].cost);

/** Miksi joukkoa ei voi kouluttaa juuri nyt, tai null, jos voi. */
export function trainProblem(r: Resources, b: BuildingView, kind: TrainableKind): Shortage | null {
  if (b.progress < 1) return { lacks: [], missing: {}, text: 'Rakennus on kesken' };
  if (b.queue.length >= QUEUE_MAX) return { lacks: [], missing: {}, text: 'Jono on täynnä' };
  const t = TRAINING[kind];
  return shortage(r, { ...t.cost, food: t.food });
}
export const TRAIN_FAIL: Record<Exclude<TrainResult, 'ok'>, string> = {
  gold: 'Kulta ei riitä', wood: 'Puu ei riitä', food: 'Ruoka ei riitä. Rakenna maatila.',
  queueFull: 'Jono on täynnä', notPossible: 'Tätä joukkoa ei voi kouluttaa täällä',
};

// ---- Sijoittaminen ----
/** Rakennuksen vasen yläruutu, kun hiiri osoittaa sen keskikohtaa. */
export function placementTile(kind: BuildingKind, mouse: Vec): Vec {
  const size = BUILDINGS[kind].size;
  const c = (v: number): number => Math.min(MAP_SIZE - size, Math.max(0, Math.round(v - size / 2)));
  return { x: c(mouse.x), y: c(mouse.y) };
}
export const footprintCenter = (b: { x: number; y: number; size: number }): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });
export const PLACE_FAIL: Record<Exclude<PlaceResult, 'ok'>, string> = {
  blocked: 'Tähän ei mahdu. Tarvitaan tyhjää ruohoa.',
  unknown: 'Tätä paikkaa ei ole kartallasi.',
};

/** Rakennus, jonka ruuduilla piste on. */
export const buildingAt = (bs: readonly BuildingView[], p: Vec): BuildingView | null =>
  bs.find((b) => p.x >= b.x && p.y >= b.y && p.x < b.x + b.size && p.y < b.y + b.size) ?? null;

/** Lähin keskeneräinen rakennus. */
export function nearestSite(bs: readonly BuildingView[], from: Vec): BuildingView | null {
  const d = (b: BuildingView): number => { const c = footprintCenter(b); return Math.hypot(c.x - from.x, c.y - from.y); };
  return bs.filter((b) => b.progress < 1).sort((a, b) => d(a) - d(b))[0] ?? null;
}

// ---- Resurssit kartalla ----
type Known = Pick<GameView, 'chart' | 'lights' | 'liveTerrain'>;
/** Maasto sellaisena kuin pelaaja sen näkee: valossa oikea, muualla oma kartta. */
export function knownTile(v: Known, x: number, y: number): number {
  if (!inMap(x, y)) return T.UNKNOWN;
  const i = idx(x, y), live = v.liveTerrain[i]!;
  if (live !== T.UNKNOWN && v.lights.some((l) => Math.hypot(l.x - x - 0.5, l.y - y - 0.5) <= l.r)) return live;
  return v.chart.terrain[i]!;
}
export type Resource = 'gold' | 'wood';
const CODE: Record<Resource, number> = { gold: T.MINE, wood: T.FOREST };

export function resourceAt(v: Known, p: Vec): Resource | null {
  const t = knownTile(v, Math.floor(p.x), Math.floor(p.y));
  return t === T.MINE ? 'gold' : t === T.FOREST ? 'wood' : null;
}

/** Kävelymatkaltaan lähin tunnettu kaivos tai metsäruutu. Null, jos kartalla ei ole sellaista, johon pääsee. */
export function nearestResource(v: Known, from: Vec, what: Resource): Vec | null {
  const sx = Math.floor(from.x), sy = Math.floor(from.y);
  if (!inMap(sx, sy)) return null;
  const seen = new Uint8Array(MAP_SIZE * MAP_SIZE), queue = [idx(sx, sy)];
  seen[queue[0]!] = 1;
  for (let n = 0; n < queue.length; n++) {
    const x = queue[n]! % MAP_SIZE, y = Math.floor(queue[n]! / MAP_SIZE);
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny) || seen[idx(nx, ny)]) continue;
      seen[idx(nx, ny)] = 1;
      const t = knownTile(v, nx, ny);
      if (t === CODE[what]) return { x: nx + 0.5, y: ny + 0.5 };
      if (passable(t)) queue.push(idx(nx, ny));
    }
  }
  return null;
}

/** Kultakaivos on 2×2 ruutua. Palauttaa sen keskikohdan, jos piste on kaivoksessa. */
export function resourceCenter(v: Known, p: Vec): Vec {
  const x = Math.floor(p.x), y = Math.floor(p.y);
  if (knownTile(v, x, y) !== T.MINE) return { x: x + 0.5, y: y + 0.5 };
  const left = knownTile(v, x - 1, y) === T.MINE, up = knownTile(v, x, y - 1) === T.MINE;
  return { x: left ? x : x + 1, y: up ? y : y + 1 };
}
