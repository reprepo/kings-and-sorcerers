// Scout ja vakooja piirtävät näkemänsä omaan piirrokseensa ja luovuttavat sen vasta tukikohdassa (belief.ts).
import { drawDisc } from './chart';
import { rectDist, tilesOf } from './places';
import { idx, type Chart, type Vec } from './types';
import { STATS } from './units';
import { noticeable } from './weapons';
import { dist, type Unit, type World } from './world';

export function drawSketch(w: World, u: Unit): void {
  const s = u.sketch!;
  const sight = STATS[u.kind].sight;
  drawDisc(s, w.terrain, u.x, u.y, sight, w.tick);
  for (const e of w.units) {
    if (e.team !== u.team && !e.burrowed && noticeable(w, e) && dist(e, u) <= sight) s.marks.set(e.id, { id: e.id, kind: e.kind, x: e.x, y: e.y, tick: w.tick });
  }
  drawBuildings(w, s, u, sight);
  // Paikka nähtiin juuri tyhjänä: vanha merkintä pois.
  for (const [id, m] of s.marks) if (m.tick < w.tick && seenNow(w, s, m)) s.marks.delete(id);
  for (const [id, b] of s.buildings) if (b.tick < w.tick && seenNow(w, s, { x: b.x + b.size / 2, y: b.y + b.size / 2 })) s.buildings.delete(id);
}

const seenNow = (w: World, s: Chart, p: Vec): boolean => s.seenAt[idx(Math.floor(p.x), Math.floor(p.y))] === w.tick;

/** Vihollisen rakennus piirretään kokonaan, vaikka siitä näkyisi vain reuna. */
export function drawBuildings(w: World, s: Chart, at: Vec, sight: number): void {
  for (const b of w.buildings) {
    if (b.team !== 1 || b.hp <= 0 || rectDist(at, b) > sight) continue;
    s.buildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, tick: w.tick });
    for (const t of tilesOf(b)) { s.terrain[t] = w.terrain[t]; s.seenAt[t] = w.tick; }
  }
}
