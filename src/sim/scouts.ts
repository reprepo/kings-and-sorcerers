// Scout ja vakooja piirtävät näkemänsä omaan piirrokseensa ja luovuttavat sen vasta tukikohdassa (belief.ts).
import { coverTiles, drawDisc, unbindChartBounds } from './chart';
import { unitSight } from './climate';
import { BLIND_RADIUS } from './data';
import { forgeryOf } from './deceit';
import { drawnAs } from './magic';
import { chartMines } from './mines';
import { rectDist, tileRect, tilesOf, type Rect } from './places';
import { T, idx, type Chart, type Team, type Vec } from './types';
import { noticeable } from './weapons';
import { throughFog } from './weather';
import { mineWorkers, type MineCount } from './workers';
import { asOwned, dist, type Blind, type Building, type Unit, type World } from './world';

export function drawSketch(w: World, u: Unit): void {
  if (u.thrall) { drawHeld(w, u); return; }
  const s = u.sketch!;
  const sight = unitSight(w, u.kind, u);
  const blind = u.blind.filter((z) => dist(u, z) <= BLIND_RADIUS + sight);
  drawDisc(s, w.ground[u.team], u.x, u.y, sight, w.tick);
  if (blind.length > 0) hideFootprints(w, s, u, sight, blind);
  for (const e of w.units) {
    // Hallittu oma ei näytä viholliselta.
    if (e.team === u.team || (e.thrall && w.players[e.owner].team === u.team) || e.burrowed || !noticeable(w, e) || dist(e, u) > throughFog(w, sight, e)) continue;
    if (blind.length > 0 && (hides(blind, e.team, (z) => dist(z, e)) || hides(blind, w.players[e.owner].team, (z) => dist(z, e)))) continue;
    const owner = w.players[e.owner];
    s.marks.set(e.id, {
      id: e.id, kind: drawnAs(u, e, s.marks.get(e.id)?.kind), x: e.x, y: e.y, tick: w.tick,
      ...(w.colored ? { owner: e.owner, faction: owner.faction, color: owner.color } : {}),
    });
  }
  drawBuildings(w, s, u.team, u, sight, blind.length > 0 ? (b) => hides(blind, b.team, (z) => rectDist(z, b)) : undefined);
  drawMines(w, s, u, sight, (r) => ({ own: u.team, ...(blind.length > 0 ? { hide: new Set(blind.filter((z) => rectDist(z, r) <= BLIND_RADIUS).map((z) => z.team)) } : {}) }));
  chartMines(w, s, u.minesGone, [u], u.team);
  // Paikka nähtiin juuri tyhjänä: vanha merkintä pois. Palaava lähettiscout ei pyyhi valmista piirrostaan matkalla.
  if (!u.safe) for (const [id, m] of s.marks) if (m.tick < w.tick && seenNow(w, s, m)) s.marks.delete(id);
  for (const [id, b] of s.buildings) if (b.tick < w.tick && seenNow(w, s, { x: b.x + b.size / 2, y: b.y + b.size / 2 })) s.buildings.delete(id);
}

/** Onko paikka jollakin puolen team sokealla alueella. far = paikan etäisyys alueen keskeltä. */
const hides = (blind: readonly Blind[], team: Team, far: (z: Blind) => number): boolean => blind.some((z) => z.team === team && far(z) <= BLIND_RADIUS);

/** Sokealla alueella olevan rakennuksen ruudut näyttävät tyhjältä maalta, kuten hallitun scoutin piirroksessa. */
function hideFootprints(w: World, s: Chart, u: Unit, sight: number, blind: readonly Blind[]): void {
  for (const b of w.buildings) {
    if (rectDist(u, b) > sight || !hides(blind, b.team, (z) => rectDist(z, b))) continue;
    for (const t of tilesOf(b, w.mapSize)) if (s.seenAt[t] === w.tick) s.terrain[t] = w.regions.sea[t] ? T.WATER : T.GRASS; // telakan alla on vettä
  }
}

/**
 * Hallittu scout ei näe isäntänsä puolen joukkoja eikä rakennuksia: niiden paikat näyttävät tyhjiltä.
 * Kolmannen osapuolen (FFA) joukot ja rakennukset se piirtää kuten vapaanakin, ellei niitä ole väärennetty pois.
 * Väärennetty pysyy väärennettynä, ja sen aika päivittyy kuin scout näkisi sen, jotta sitä ei erota ympäristöstään.
 */
function drawHeld(w: World, u: Unit): void {
  const N = w.mapSize;
  const s = u.sketch!, { team } = asOwned(u), f = forgeryOf(w, s), sight = unitSight(w, u.kind, u);
  unbindChartBounds(s);
  const drawn = new Set<number>(); // kolmannen osapuolen joukot tällä askeleella
  const hidden = new Set(w.buildings.filter((b) => b.team === u.team && rectDist(u, b) <= sight).flatMap((b) => tilesOf(b, N))), truth = w.ground[team];
  for (let y = Math.max(0, Math.floor(u.y - sight)); y <= Math.min(N - 1, Math.floor(u.y + sight)); y++) {
    for (let x = Math.max(0, Math.floor(u.x - sight)); x <= Math.min(N - 1, Math.floor(u.x + sight)); x++) {
      const i = idx(x, y, N), dx = x + 0.5 - u.x, dy = y + 0.5 - u.y;
      if (dx * dx + dy * dy > sight * sight) continue;
      const fake = f?.tiles.get(i);
      if (fake?.now === T.UNKNOWN) continue;
      if (!fake) s.terrain[i] = hidden.has(i) ? (w.regions.sea[i] ? T.WATER : T.GRASS) : truth[i]; // telakan alla on vettä
      s.seenAt[i] = w.tick;
    }
  }
  for (const e of w.units) {
    const owner = w.players[e.owner];
    if (e.dead || e.team === team || e.team === u.team || owner.team === team || owner.team === u.team || f?.goneIds?.has(e.id)
      || f?.tiles.has(idx(Math.floor(e.x), Math.floor(e.y), N)) || e.burrowed || !noticeable(w, e) || dist(e, u) > throughFog(w, sight, e)) continue;
    s.marks.set(e.id, { id: e.id, kind: drawnAs(u, e, s.marks.get(e.id)?.kind), x: e.x, y: e.y, tick: w.tick, ...(w.colored ? { owner: e.owner, faction: owner.faction, color: owner.color } : {}) });
    drawn.add(e.id);
  }
  for (const [id, m] of s.marks) if (!drawn.has(id) && seenNow(w, s, m)) { if (f?.marks.has(id)) m.tick = w.tick; else s.marks.delete(id); }
  for (const [id, b] of s.buildings) {
    const tiles = tilesOf(b, N);
    if (!tiles.some((t) => s.seenAt[t] === w.tick)) continue;
    if (f?.houses.has(id)) { b.tick = w.tick; for (const t of tiles) s.seenAt[t] = w.tick; continue; }
    s.buildings.delete(id);
    for (const t of tiles) { if (s.terrain[t] === T.BUILDING) s.terrain[t] = w.regions.sea[t] ? T.WATER : T.GRASS; s.seenAt[t] = w.tick; }
  }
  drawBuildings(w, s, team, u, sight, (b) => b.team === u.team || !!f?.goneIds?.has(b.id) || tilesOf(b, N).some((t) => f?.tiles.has(t)));
  drawMines(w, s, u, sight, () => ({ own: team, hide: new Set([u.team]) }));
}

/** Kultakaivoksen viimeksi nähty kultamäärä ja työläiset. count = kenen työläiset näkyvät (hallittu scout piilottaa isännän työläiset). */
function drawMines(w: World, s: Chart, at: Vec, sight: number, count: (r: Rect) => MineCount): void {
  for (const m of w.mines) {
    const r = tileRect(m.tile, m.size, w.mapSize);
    if (rectDist(at, r) > sight) continue;
    const workers = m.gold > 0 ? mineWorkers(w, m.tile, count(r)) : 0;
    const entry = { tile: m.tile, x: m.x, y: m.y, gold: m.gold, workers, tick: w.tick };
    const i = s.mines.findIndex((o) => o.tile === m.tile);
    if (i >= 0) s.mines[i] = entry; else s.mines.push(entry);
  }
}

const seenNow = (w: World, s: Chart, p: Vec): boolean => s.seenAt[idx(Math.floor(p.x), Math.floor(p.y), w.mapSize)] === w.tick;

/** Vastapuolen rakennus piirretään kokonaan, vaikka siitä näkyisi vain reuna. team = piirtäjän puoli. skip = rakennukset, joita ei piirretä. */
export function drawBuildings(w: World, s: Chart, team: Team, at: Vec, sight: number, skip?: (b: Building) => boolean): void {
  for (const b of w.buildings) {
    if (b.team === team || b.hp <= 0 || rectDist(at, b) > sight || skip?.(b)) continue;
    const owner = w.players[b.owner];
    s.buildings.set(b.id, {
      id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, tick: w.tick, ...(b.wet ? { wet: b.wet } : {}),
      ...(w.colored ? { owner: b.owner, faction: owner.faction, color: owner.color } : {}),
    });
    const tiles = tilesOf(b, w.mapSize);
    for (const t of tiles) { s.terrain[t] = w.ground[team][t]; s.seenAt[t] = w.tick; }
    coverTiles(s, tiles);
  }
}
