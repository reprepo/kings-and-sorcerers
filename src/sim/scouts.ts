// Scout ja vakooja piirtävät näkemänsä omaan piirrokseensa ja luovuttavat sen vasta tukikohdassa (belief.ts).
import { drawDisc } from './chart';
import { forgeryOf } from './deceit';
import { drawnAs } from './magic';
import { rectDist, tilesOf } from './places';
import { MAP_SIZE, T, idx, type Chart, type Team, type Vec } from './types';
import { STATS } from './units';
import { noticeable } from './weapons';
import { asOwned, dist, veiled, type Unit, type World } from './world';

export function drawSketch(w: World, u: Unit): void {
  if (u.thrall) { drawHeld(w, u); return; }
  const s = u.sketch!;
  const sight = STATS[u.kind].sight;
  drawDisc(s, w.ground[u.team], u.x, u.y, sight, w.tick);
  for (const e of w.units) {
    // Hallittu oma ei näytä viholliselta, ja heikkokin näkymättömyys piilottaa scoutilta.
    if (e.team === u.team || e.thrall || e.burrowed || veiled(w, e) || !noticeable(w, e) || dist(e, u) > sight) continue;
    s.marks.set(e.id, { id: e.id, kind: drawnAs(u, e, s.marks.get(e.id)?.kind), x: e.x, y: e.y, tick: w.tick });
  }
  drawBuildings(w, s, u.team, u, sight);
  // Paikka nähtiin juuri tyhjänä: vanha merkintä pois.
  for (const [id, m] of s.marks) if (m.tick < w.tick && seenNow(w, s, m)) s.marks.delete(id);
  for (const [id, b] of s.buildings) if (b.tick < w.tick && seenNow(w, s, { x: b.x + b.size / 2, y: b.y + b.size / 2 })) s.buildings.delete(id);
}

/**
 * Hallittu scout ei näe isäntänsä puolen joukkoja eikä rakennuksia: niiden paikat näyttävät tyhjiltä.
 * Väärennetty pysyy väärennettynä, ja sen aika päivittyy kuin scout näkisi sen, jotta sitä ei erota ympäristöstään.
 */
function drawHeld(w: World, u: Unit): void {
  const s = u.sketch!, { team } = asOwned(u), f = forgeryOf(w, s), sight = STATS[u.kind].sight;
  const hidden = new Set(w.buildings.filter((b) => b.team !== team && rectDist(u, b) <= sight).flatMap(tilesOf)), truth = w.ground[team];
  for (let y = Math.max(0, Math.floor(u.y - sight)); y <= Math.min(MAP_SIZE - 1, Math.floor(u.y + sight)); y++) {
    for (let x = Math.max(0, Math.floor(u.x - sight)); x <= Math.min(MAP_SIZE - 1, Math.floor(u.x + sight)); x++) {
      const i = idx(x, y), dx = x + 0.5 - u.x, dy = y + 0.5 - u.y;
      if (dx * dx + dy * dy > sight * sight) continue;
      const fake = f?.tiles.get(i);
      if (fake?.now === T.UNKNOWN) continue;
      if (!fake) s.terrain[i] = hidden.has(i) ? T.GRASS : truth[i];
      s.seenAt[i] = w.tick;
    }
  }
  for (const [id, m] of s.marks) if (seenNow(w, s, m)) { if (f?.marks.has(id)) m.tick = w.tick; else s.marks.delete(id); }
  for (const [id, b] of s.buildings) {
    const tiles = tilesOf(b);
    if (!tiles.some((t) => s.seenAt[t] === w.tick)) continue;
    if (f?.houses.has(id)) { b.tick = w.tick; for (const t of tiles) s.seenAt[t] = w.tick; continue; }
    s.buildings.delete(id);
    for (const t of tiles) { if (s.terrain[t] === T.BUILDING) s.terrain[t] = T.GRASS; s.seenAt[t] = w.tick; }
  }
}

const seenNow = (w: World, s: Chart, p: Vec): boolean => s.seenAt[idx(Math.floor(p.x), Math.floor(p.y))] === w.tick;

/** Vastapuolen rakennus piirretään kokonaan, vaikka siitä näkyisi vain reuna. team = piirtäjän puoli. */
export function drawBuildings(w: World, s: Chart, team: Team, at: Vec, sight: number): void {
  for (const b of w.buildings) {
    if (b.team === team || b.hp <= 0 || rectDist(at, b) > sight) continue;
    s.buildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, tick: w.tick });
    for (const t of tilesOf(b)) { s.terrain[t] = w.ground[team][t]; s.seenAt[t] = w.tick; }
  }
}
