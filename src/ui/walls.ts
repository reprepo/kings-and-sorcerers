// Muurin ja rakennusmuotojen vetäminen hiirellä. Puhdas logiikka, ei DOMia.
import { BUILDINGS } from '../sim/data';
import { MAP_SIZE, type BuildingKind, type PlaceResult, type Resources, type Vec } from '../sim/types';

export type BuildShape = 'single' | 'line' | 'rect' | 'hollow';
export const BUILD_MAX = 200;
export const SPACING_MAX = 8;

/** Rakennukset, joita tehdään monta peräkkäin samaan linjaan. */
export const isWallPart = (k: BuildingKind | null | undefined): boolean => k === 'wall' || k === 'gate';

/** Ruudut kahden ruudun välillä. Peräkkäisillä on aina yhteinen sivu, joten vinostikaan ei pääse läpi. */
export function wallLine(a: Vec, b: Vec): Vec[] {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y), sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
  const out: Vec[] = [{ x: a.x, y: a.y }];
  let nx = 0, ny = 0;
  while (nx < dx || ny < dy) {
    if ((0.5 + nx) / dx < (0.5 + ny) / dy) nx++; else ny++;
    out.push({ x: a.x + sx * nx, y: a.y + sy * ny });
  }
  return out;
}

const clampCoord = (v: number, max: number): number => {
  const n = Math.max(0, Math.min(max, Math.round(v)));
  return n === 0 ? 0 : n;
};

/** Rakennusrivi pisteestä toiseen: pääakselilla aina size + spacing askel, jolloin rakennukset eivät mene päällekkäin. */
export function buildLine(from: Vec, to: Vec, size: number, spacing = 0, mapSize = MAP_SIZE): Vec[] {
  const step = size + Math.max(0, spacing);
  const max = Math.max(0, mapSize - size);
  const fx = clampCoord(from.x, max), fy = clampCoord(from.y, max);
  const tx = clampCoord(to.x, max), ty = clampCoord(to.y, max);
  const dx = tx - fx, dy = ty - fy;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  const span = Math.max(ax, ay);
  const count = Math.min(BUILD_MAX, Math.floor(span / step) + 1);
  const out: Vec[] = [];
  const seen = new Set<string>();
  const push = (rx: number, ry: number): void => {
    const x = clampCoord(rx, max), y = clampCoord(ry, max);
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, y });
  };
  if (span === 0 || count <= 1) {
    push(fx, fy);
    return out;
  }
  const sx = Math.sign(dx), sy = Math.sign(dy);
  for (let i = 0; i < count; i++) {
    const dist = i * step;
    if (ax >= ay) push(fx + sx * dist, fy + Math.round((dy * dist) / span));
    else push(fx + Math.round((dx * dist) / span), fy + sy * dist);
  }
  return out;
}

/** Rakennusalue: täysi nelikulmio (vuororiveittäin) tai kehä (reunaa pitkin yhtenäisesti). */
export function buildRect(from: Vec, to: Vec, size: number, spacing = 0, hollow = false, mapSize = MAP_SIZE): Vec[] {
  const step = size + Math.max(0, spacing);
  const max = Math.max(0, mapSize - size);
  const fx = clampCoord(from.x, max), fy = clampCoord(from.y, max);
  const tx = clampCoord(to.x, max), ty = clampCoord(to.y, max);
  const sx = tx < fx ? -1 : 1, sy = ty < fy ? -1 : 1;
  const cols = Math.floor(Math.abs(tx - fx) / step) + 1;
  const rows = Math.floor(Math.abs(ty - fy) / step) + 1;
  const out: Vec[] = [];
  const seen = new Set<string>();
  const push = (c: number, r: number): boolean => {
    if (out.length >= BUILD_MAX) return false;
    const x = clampCoord(fx + sx * c * step, max);
    const y = clampCoord(fy + sy * r * step, max);
    const key = `${x},${y}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ x, y });
    }
    return out.length < BUILD_MAX;
  };
  if (!hollow) {
    for (let r = 0; r < rows && out.length < BUILD_MAX; r++) {
      if (r % 2 === 0) {
        for (let c = 0; c < cols; c++) if (!push(c, r)) break;
      } else {
        for (let c = cols - 1; c >= 0; c--) if (!push(c, r)) break;
      }
    }
  } else if (cols > 1 && rows > 1) {
    for (let c = 0; c < cols; c++) if (!push(c, 0)) return out;
    for (let r = 1; r < rows; r++) if (!push(cols - 1, r)) return out;
    for (let c = cols - 2; c >= 0; c--) if (!push(c, rows - 1)) return out;
    for (let r = rows - 2; r >= 1; r--) if (!push(0, r)) return out;
  } else {
    for (let r = 0; r < rows && out.length < BUILD_MAX; r++) {
      for (let c = 0; c < cols; c++) if (!push(c, r)) break;
    }
  }
  return out;
}

/** Muodon mukaiset rakennusruudut. Tiivis muuriviiva käyttää aukotonta wallLineä. */
export function buildShapeTiles(
  kind: BuildingKind,
  from: Vec,
  to: Vec,
  shape: BuildShape,
  spacing = 0,
  mapSize = MAP_SIZE,
): Vec[] {
  if (shape === 'single') return [to];
  const size = BUILDINGS[kind].size;
  if (shape === 'line') {
    return kind === 'wall' && spacing === 0
      ? wallLine(from, to).slice(0, BUILD_MAX)
      : buildLine(from, to, size, spacing, mapSize);
  }
  return buildRect(from, to, size, spacing, shape === 'hollow', mapSize);
}

/** Montako kappaletta varat riittävät. */
export function affordable(r: Resources, kind: BuildingKind): number {
  if (r.free) return Infinity;
  const c = BUILDINGS[kind].cost;
  return Math.min(c.gold ? Math.floor(r.gold / c.gold) : Infinity, c.wood ? Math.floor(r.wood / c.wood) : Infinity);
}

export interface LinePlan {
  tiles: { at: Vec; result: PlaceResult; affordable?: boolean }[]; // kaikki vedetyt ruudut näytettäviksi
  build: Vec[];                                                    // ruudut, jotka rakennetaan
  free: number;                                                    // vapaat ruudut, myös ne, joihin varat eivät riitä
  affordableCount?: number;                                        // montako mahtuu nykyisiin varoihin
}
/** Metsä, vesi ja vanha muuri estävät kulun jo, joten ne ohitetaan. Varojen loputtua loput jäävät pois. */
export function planLine(tiles: readonly Vec[], place: (at: Vec) => PlaceResult, budget: number): LinePlan {
  const plan: LinePlan = { tiles: [], build: [], free: 0 };
  for (const at of tiles) {
    let result = place(at);
    if (result === 'ok') {
      plan.free++;
      if (plan.build.length < budget) plan.build.push(at);
      else result = 'blocked';
    }
    plan.tiles.push({ at, result });
  }
  return plan;
}

/** Kaikki vapaat paikat laitetaan jonoon vaikka varat eivät vielä riittäisi; affordable kertoo, mihin varat riittävät nyt. */
export function planBuild(tiles: readonly Vec[], place: (at: Vec) => PlaceResult, budget: number): LinePlan {
  const cap = Math.max(0, budget);
  const plan: LinePlan = { tiles: [], build: [], free: 0, affordableCount: 0 };
  for (const at of tiles) {
    const result = place(at);
    let okAffordable = false;
    if (result === 'ok') {
      plan.free++;
      plan.build.push(at);
      okAffordable = plan.build.length <= cap;
    }
    plan.tiles.push({ at, result, affordable: okAffordable });
  }
  plan.affordableCount = Math.min(plan.build.length, cap);
  return plan;
}

/** Rakentaminen alkaa rakentajaa lähemmästä päästä. */
export function fromNearest(tiles: readonly Vec[], from: Vec): Vec[] {
  const d = (p: Vec | undefined): number => (p ? Math.hypot(p.x + 0.5 - from.x, p.y + 0.5 - from.y) : 0);
  return d(tiles[tiles.length - 1]) < d(tiles[0]) ? [...tiles].reverse() : [...tiles];
}

/**
 * Portti suunnitellun muurin ruudussa tehdään ennen muuria, muuten paikka olisi jo varattu.
 * Palauttaa muurista vielä puuttuvat ruudut ilman porttia, tai null, jos portti ei ole muurin kohdalla.
 */
export function gateInWall(wall: readonly Vec[], gate: Vec, place: (at: Vec) => PlaceResult): Vec[] | null {
  const other = wall.filter((t) => t.x !== gate.x || t.y !== gate.y);
  return other.length === wall.length ? null : other.filter((t) => place(t) === 'ok');
}
