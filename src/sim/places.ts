// Rakennusten ja työpaikkojen sijainnit: etäisyydet, vierusruudut ja koti.
import { isMain, isShip } from './data';
import { slotsAround, walkable } from './path';
import { occupiedIce } from './naval';
import { isSea, sameIsland } from './regions';
import { BASE_RADIUS, MAP_SIZE, T, idx, inMap, passable, type PlayerId, type SeaSide, type UnitKind, type Vec } from './types';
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

/** Pelaajan valmis magical sanctum, jossa oppilaan voi ylentää. Omista rakennuksista tiedetään aina. */
export const sanctumOf = (w: World, owner: PlayerId, id: number | undefined): Building | undefined =>
  w.buildings.find((b) => b.id === id && b.owner === owner && b.kind === 'manaFountain' && b.done && b.hp > 0);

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
  nearestAshore(w, at, (b) => b.owner === owner && isMain(b.kind) && b.done);
/** Minne kuorma viedään: päärakennukseen, puu myös lumber milliin. */
export const nearestDrop = (w: World, owner: PlayerId, at: Vec, what: Gather['kind']): Building | null =>
  nearestAshore(w, at, (b) => b.owner === owner && takesLoad(b, what));
export const takesLoad = (b: Building, what: Gather['kind']): boolean => b.done && (isMain(b.kind) || (what === 'wood' && b.kind === 'lumberMill'));

/** Lähin rakennus, jonne pääsee kävellen: Saaristossa ensin saman saaren rakennukset, ja vasta niiden puuttuessa salmen takaiset. */
export const nearestAshore = (w: World, at: Vec, ok: (b: Building) => boolean): Building | null =>
  (w.mapKind === 'archipelago' ? nearestBuilding(w, at, (b) => ok(b) && sameIsland(w.regions, at, centreOf(b))) : null) ?? nearestBuilding(w, at, ok);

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

/**
 * Vesiruutu, josta laiva yltää neliöön kantamallaan (taistelulaiva rantaa vastaan). Laivan kartan mukaan, lähin ensin;
 * muiden jo valitsemat paikat tuntuvat kauemmilta. null, jos sopivaa vettä ei ole.
 */
export function seaSpot(w: World, u: Unit, r: Rect, range: number): Vec | null {
  const N = w.mapSize, reach = range - 0.5;
  const x0 = Math.max(0, Math.floor(r.x - reach)), x1 = Math.min(N - 1, Math.floor(r.x + r.size + reach));
  const y0 = Math.max(0, Math.floor(r.y - reach)), y1 = Math.min(N - 1, Math.floor(r.y + r.size + reach));
  const spots: { p: Vec; cost: number }[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = u.nav[idx(x, y, N)];
      if (c !== T.WATER && c !== T.ICE) continue;
      const p = { x: x + 0.5, y: y + 0.5 };
      if (rectDist(p, r) > reach) continue;
      let cost = dist(u, p);
      for (const o of w.units) if (o.id !== u.id && o.spot && Math.abs(o.spot.x - p.x) + Math.abs(o.spot.y - p.y) < 1.5) cost += CROWD;
      spots.push({ p, cost });
    }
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
  if (isShip(u.kind)) return shipHome(w, u, from);
  const main = nearestMain(w, u.master, u);
  const spots = main
    ? slotsAround(w.ground[u.team], centreOf(main), 90).filter((s) => { const d = dist(s, centreOf(main)); return d >= HOME_NEAR && d <= HOME_FAR; })
    : slotsAround(u.nav, from, 12);
  return spots.length > 0 ? spots[u.id % spots.length] : homePoint(w, u.master, u, from);
}

export const isHome = (w: World, u: Unit, from: Vec): boolean => {
  if (isShip(u.kind)) { const yard = nearestYard(w, u.master, u); return yard ? dist(u, centreOf(yard)) <= SHIP_HOME_FAR + 0.5 : dist(u, from) <= 3; }
  const main = nearestMain(w, u.master, u);
  return main ? dist(u, centreOf(main)) <= HOME_FAR + 0.5 : dist(u, from) <= 3;
};

// ---- Laivojen koti: lähin oma valmis telakka ----

const SHIP_HOME_FAR = 7;
/** Onko joukko oman valmiin telakan luona (sukellusvene luovuttaa piirroksensa vain siellä). */
export function atYard(w: World, u: Unit): boolean {
  const yard = nearestYard(w, u.owner, u);
  return yard !== null && dist(u, centreOf(yard)) <= SHIP_HOME_FAR + 0.5;
}
/** Pelaajan lähin valmis telakka. */
export const nearestYard = (w: World, owner: PlayerId, at: Vec): Building | null =>
  nearestBuilding(w, at, (b) => b.owner === owner && b.kind === 'shipyard' && b.done);

function shipHome(w: World, u: Unit, from: Vec): Vec {
  const yard = nearestYard(w, u.master, u);
  const ground = w.ground[u.team];
  const spots = yard
    ? slotsAround(ground, dockFront(yard, 3), 24, undefined, false, 'sail').filter((s) => dist(s, centreOf(yard)) <= SHIP_HOME_FAR)
    : slotsAround(u.nav, from, 8, undefined, false, 'sail');
  return spots.length > 0 ? spots[u.id % spots.length] : vec(from);
}

/** Piste telakan merenpuoleisen sivun edessä gap ruudun päässä keskeltä. */
export function dockFront(b: { x: number; y: number; size: number; dock?: SeaSide }, gap: number): Vec {
  const h = b.size / 2;
  switch (b.dock) {
    case 'n': return { x: b.x + h, y: b.y - gap + 0.5 };
    case 'e': return { x: b.x + b.size + gap - 0.5, y: b.y + h };
    case 'w': return { x: b.x - gap + 0.5, y: b.y + h };
    default: return { x: b.x + h, y: b.y + b.size + gap - 0.5 };
  }
}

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

/** Vapaa paikka rakennuksen vieressä uudelle joukolle. Laiva lähtee telakan merenpuoleiselta sivulta veteen. */
export function exitSpot(w: World, r: Building, kind?: UnitKind): Vec {
  const N = w.mapSize;
  if (kind && isShip(kind)) return shipExit(w, r);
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

/** Vapaa vesiruutu telakan merenpuoleisen sivun edessä. Jos sivu on jäässä tai täynnä, lähin vapaa vesi tai jää. */
function shipExit(w: World, r: Building): Vec {
  const N = w.mapSize, ground = w.ground[r.team];
  // Vihollisen sukelluksissa oleva sukellusvene ei saa paljastua siitä, ettei uusi laiva mahdu sen kohdalle.
  // Uusi laiva ei synny jäälle, jolla seisoo joukko: se rikkoisi jään ja hukuttaisi joukon (laiva väistää, naval.ts).
  const free = (p: Vec): boolean => !occupiedIce(w, r, idx(Math.floor(p.x), Math.floor(p.y), N))
    && !w.units.some((u) => isShip(u.kind) && !u.dead && (u.team === r.team || !u.dived) && Math.abs(u.x - p.x) < 1.4 && Math.abs(u.y - p.y) < 1.4);
  for (let gap = 1; gap <= 4; gap++) {
    const front = dockFront(r, gap);
    for (const p of slotsAround(ground, front, 12, undefined, false, 'sail')) {
      if (dist(p, front) > r.size + 1) break;
      const t = idx(Math.floor(p.x), Math.floor(p.y), N);
      if (isSea(ground[t]) && ground[t] !== T.BUILDING && free(p)) return p;
    }
  }
  return slotsAround(ground, dockFront(r, 1), 1, undefined, false, 'sail')[0] ?? dockFront(r, 1);
}
