// Scout piirtää näkemänsä omaan piirrokseensa ja luovuttaa sen vasta tukikohdassa (belief.ts).
import { drawDisc } from './chart';
import { idx } from './types';
import { STATS } from './units';
import { dist, type Unit, type World } from './world';

export function drawSketch(w: World, u: Unit): void {
  const s = u.sketch!;
  const sight = STATS.scout.sight;
  drawDisc(s, w.terrain, u.x, u.y, sight, w.tick);
  for (const e of w.units) {
    if (e.team !== u.team && dist(e, u) <= sight) s.marks.set(e.id, { id: e.id, kind: e.kind, x: e.x, y: e.y, tick: w.tick });
  }
  // Paikka nähtiin juuri tyhjänä: vanha merkintä pois.
  for (const [id, m] of s.marks) {
    if (m.tick < w.tick && s.seenAt[idx(Math.floor(m.x), Math.floor(m.y))] === w.tick) s.marks.delete(id);
  }
}
