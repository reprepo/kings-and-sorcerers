// Rakennusten ja työpaikkojen sijainnit: etäisyydet, vierusruudut ja koti.
import { isMain } from './data';
import { slotsAround, walkable } from './path';
import { BASE_RADIUS, MAP_SIZE, idx, inMap, passable, type PlayerId, type Vec } from './types';
import { cloaked, dist, vec, type Building, type Gather, type RouteLeg, type Step, type Unit, type World } from './world';

/** Neliö ruutuina: rakennus, kaivos (size 2) tai puu (size 1). */
export interface Rect { x: number; y: number; size: number }

export const REACH = 1.05;     // näin läheltä neliön reunaa yltää työhön
const CROWD = 2;               // näin paljon jo varattu paikka tuntuu kauemmalta
const HOME_NEAR = 2.9, HOME_FAR = 5.4; // kotiin palaavan etäisyys päärakennuksen keskeltä

export const centreOfTile = (t: number, mapSize = MAP_SIZE): Vec => ({ x: (t % mapSize) + 0.5, y: Math.floor(t / mapSize) + 0.5 });
export const tileRect = (t: number, size: number, mapSize = MAP_SIZE): Rect => ({ x: t % mapSize, y: Math.floor(t / mapSize), size });
export const centreOf = (r: Rect): Vec => ({ x: r.x + r.size / 2, y: r.y + r.size / 2 });
export const nearestPoint = (p: Vec, r: Rect): Vec => ({
  x: Math.max(r.x, Math.min(r.x + r.size, p.x)), y: Math.max(r.y, Math.min(r.y + r.size, p.y)),
});
export const rectDist = (p: Vec, r: Rect): number => dist(p, nearestPoint(p, r));
export const inRect = (p: Vec, r: Rect): boolean => p.x >= r.x && p.y >= r.y && p.x < r.x + r.size && p.y < r.y + r.size;

export function tilesOf(r: Rect, mapSize = MAP_SIZE): number[] {
  const out: number[] = [];
  for (let y = r.y; y < r.y + r.size; y++) for (let x = r.x; x < r.x + r.size; x++) if (inMap(x, y, mapSize)) out.push(idx(x, y, mapSize));
  return out;
}

/** Ruudut, joiden etäisyys neliöstä on täsmälleen gap ruutua. */
export function ringOf(r: Rect, gap = 1, mapSize = MAP_SIZE): number[] {
  const out: number[] = [];
  const x0 = r.x - gap, y0 = r.y - gap, x1 = r.x + r.size - 1 + gap, y1 = r.y + r.size - 1 + gap;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if ((x === x0 || x === x1 || y === y0 || y === y1) && inMap(x, y, mapSize)) out.push(idx(x, y, mapSize));
  }
  return out;
}

/** Pelaajan lähin valmis päärakennus. */
export const nearestMain = (w: World, owner: PlayerId, at: Vec): Building | null =>
  nearestBuilding(w, at, (b) => b.owner === owner && isMain(b.kind) && b.done);
/** Minne kuorma viedään: päärakennukseen, puu myös lumber milliin. */
export const nearestDrop = (w: World, owner: PlayerId, at: Vec, what: Gather['kind']): Building | null =>
  nearestBuilding(w, at, (b) => b.owner === owner && b.done && (isMain(b.kind) || (what === 'wood' && b.kind === 'lumberMill')));

export function nearestBuilding(w: World, at: Vec, ok: (b: Building) => boolean): Building | null {
  let best: Building | null = null, bestD = Infinity;
  for (const b of w.buildings) {
    if (!ok(b)) continue;
    const d = dist(at, centreOf(b));
    if (d < bestD) { best = b; bestD = d; }
  }
  return best;
}

/** Onko scout niin lähellä omaa päärakennusta, että piirros vaihtaa omistajaa. */
export function atMain(w: World, u: Unit): boolean {
  const blds = w.buildings, owner = u.owner, ux = u.x, uy = u.y;
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (b.owner !== owner || !b.done || !isMain(b.kind)) continue;
    const half = b.size * 0.5;
    const dx = ux - (b.x + half), dy = uy - (b.y + half), r = BASE_RADIUS + half;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}

/**
 * Paras vierusruutu yksikölle: lähellä ja mieluiten sellainen, johon kukaan muu ei ole menossa.
 * Jokainen epäonnistunut yritys (misses) siirtää valinnan seuraavaan.
 */
export function ringSpot(w: World, u: Unit, r: Rect, extra?: (p: Vec) => number): Vec | null {
  const N = w.mapSize;
  const spots: { p: Vec; cost: number }[] = [];
  for (const t of ringOf(r, 1, N)) {
    if (!walkable(u.nav, t % N, Math.floor(t / N))) continue;
    const p = centreOfTile(t, N);
    let cost = dist(u, p) + (extra ? extra(p) : 0);
    for (const o of w.units) if (o.id !== u.id && o.spot && Math.abs(o.spot.x - p.x) + Math.abs(o.spot.y - p.y) < 0.1) cost += CROWD;
    spots.push({ p, cost });
  }
  if (spots.length === 0) return null;
  spots.sort((a, b) => a.cost - b.cost || a.p.y - b.p.y || a.p.x - b.p.x);
  return spots[Math.min(u.misses, spots.length - 1)].p;
}

// ---- Koti ----

/** Minne joukko kävelee käskyn jälkeen: lähimmälle päärakennukselle tai sinne, missä kuningas oli. */
export function homePoint(w: World, owner: PlayerId, at: Vec, from: Vec): Vec {
  const main = nearestMain(w, owner, at);
  return main ? centreOf(main) : vec(from);
}

export function homeSpot(w: World, u: Unit, from: Vec): Vec {
  const main = nearestMain(w, u.master, u);
  const spots = main
    ? slotsAround(w.ground[u.team], centreOf(main), 90).filter((s) => { const d = dist(s, centreOf(main)); return d >= HOME_NEAR && d <= HOME_FAR; })
    : slotsAround(u.nav, from, 12);
  return spots.length > 0 ? spots[u.id % spots.length] : homePoint(w, u.master, u, from);
}

export const isHome = (w: World, u: Unit, from: Vec): boolean => {
  const main = nearestMain(w, u.master, u);
  return main ? dist(u, centreOf(main)) <= HOME_FAR + 0.5 : dist(u, from) <= 3;
};

/** Matkat, joiden varrella yksikkö on tästä eteenpäin. Näistä lähetti etsii sitä. */
export function aheadOf(w: World, u: Unit): RouteLeg[] {
  const out: RouteLeg[] = [];
  if (u.active) out.push({ seq: u.active.seq, chart: u.claimed, points: u.active.points.slice(u.active.leg).map(vec) });
  else if (u.blockedAhead) out.push(u.blockedAhead);
  for (const s of u.queue) out.push(stepLeg(s));
  const at = out.at(-1)?.points.at(-1) ?? u;
  const last = out.at(-1);
  const add = (points: Vec[]): void => { out.push({ seq: last?.seq ?? 0, chart: last?.chart ?? u.claimed, points }); };
  if (u.gather) add(workRound(w, u.owner, u.gather, at));
  else if (u.followId && u.followLast) add([vec(u.followLast)]);
  else if (u.returnHome && (u.current || u.queue.length > 0)) add([homePoint(w, u.master, at, (u.queue.at(-1) ?? u.current!).from)]);
  return out;
}
export const stepLeg = (s: Step): RouteLeg => ({ seq: s.seq, chart: s.chart, points: s.points.map(vec) });

/** Keruukierroksen päät: kaivos tai puu ja paikka, johon kuorma viedään. */
export function workRound(w: World, owner: PlayerId, g: Gather, at: Vec): Vec[] {
  const drop = nearestDrop(w, owner, at, g.kind);
  const mineSize = g.kind === 'gold' ? (w.mines.find((m) => m.tile === g.tile)?.size ?? 2) : 1;
  const target = centreOf(tileRect(g.tile, mineSize, w.mapSize));
  return drop ? [target, centreOf(drop)] : [target];
}

/** Vapaa paikka rakennuksen vieressä uudelle joukolle. */
export function exitSpot(w: World, r: Building): Vec {
  const N = w.mapSize;
  const front = { x: r.x + r.size / 2, y: r.y + r.size + 0.5 }, ground = w.ground[r.team];
  for (let gap = 1; gap <= 8; gap++) {
    const spots = ringOf(r, gap, N)
      .filter((t) => passable(ground[t]))
      .map((t) => centreOfTile(t, N))
      .filter((p) => !w.units.some((u) => Math.abs(u.x - p.x) < 0.8 && Math.abs(u.y - p.y) < 0.8 && (u.team === r.team || !cloaked(w, u))))
      .sort((a, b) => dist(a, front) - dist(b, front) || a.x - b.x);
    if (spots.length > 0) return spots[0];
  }
  return slotsAround(ground, front, 1)[0];
}
