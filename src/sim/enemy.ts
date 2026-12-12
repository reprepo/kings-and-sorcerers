// Vihollisen johtaminen: vartiot pitävät paikkansa, partiot kiertävät reittiään ja hyökkäykset kulkevat
// pelaajan tukikohtaan. Säännöt ovat samat kuin pelaajalla.
import { makeOrder, receiveOrder } from './orders';
import { findPath, slotsAround } from './path';
import { centreOf, centreOfTile, nearestMain, rectDist } from './places';
import { TPS, type Faction, type UnitKind, type Vec } from './types';
import { wayOf } from './units';
import { addUnit, dist, vec, type Building, type Unit, type World } from './world';

export interface PatrolStop { at: Vec; rest: number } // rest = odotus pisteessä askelina
export interface Patrol { ids: number[]; stops: PatrolStop[]; i: number; waitUntil: number }

const aliveOf = (w: World, ids: number[]): Unit[] => ids.map((id) => w.byId.get(id)).filter((u): u is Unit => u !== undefined && !u.dead);

export function stepPatrols(w: World, patrols: Patrol[]): void {
  for (const p of patrols) {
    if ((w.tick + p.ids[0]) % 10 !== 0) continue;
    const alive = aliveOf(w, p.ids);
    if (alive.length === 0) continue;
    if (alive.some((u) => u.active !== null || u.target !== 0)) { p.waitUntil = 0; continue; }
    if (p.waitUntil === 0) { p.waitUntil = w.tick + p.stops[p.i].rest; continue; }
    if (w.tick < p.waitUntil) continue;
    p.i = (p.i + 1) % p.stops.length;
    p.waitUntil = 0;
    const order = makeOrder(w, { unitIds: p.ids, kind: 'move', points: [vec(p.stops[p.i].at)], strength: 1 }, alive, w.foe);
    for (const u of alive) receiveOrder(w, u, order);
  }
}

// ---- Hyökkäykset ----

const MINUTE = 60 * TPS;
const FIRST_WAVE = 5 * MINUTE;
const WAVE_EVERY = 3 * MINUTE;
const FIRST_SIZE = 2, MAX_SIZE = 8;
/** Vahvemman factionin ryhmät ovat pienempiä, jotta hyökkäykset ovat yhtä vaarallisia. */
const WAVE_SIZE: Record<Faction, number> = { brute: 0.7, noble: 1.1 };
const THINK_EVERY = 20;
const ROUTE_EVERY = 5 * TPS;  // näin usein tarkistetaan, onko tie muurattu umpeen
const KING_MOVED = 6; // kuninkaan perässä suunta tarkistetaan, kun hän on siirtynyt näin kauas

export interface WaveGroup {
  ids: number[]; target: number; at: Vec;
  breach: number;   // este, jota murretaan, 0 = tie on auki
  checkAt: number;
}
export interface Waves { count: number; nextAt: number; groups: WaveGroup[] }
export const createWaves = (): Waves => ({ count: 0, nextAt: FIRST_WAVE, groups: [] });

/** Ryhmän kokoonpano ajan mukaan: uusia lajeja tulee vähitellen, ja raskaat korvaavat tavallisia joukkoja. */
export function waveKinds(tick: number, size: number, faction: Faction, wave: number): UnitKind[] {
  const minute = tick / MINUTE;
  const line: UnitKind[] = ['swordsman', 'swordsman', 'archer'];
  if (minute >= 8) line.push('spearman');
  if (minute >= 11) line.push('cavalry');
  const heavy: UnitKind[] = [];
  if (minute >= 18) heavy.push(faction === 'noble' ? 'mole' : wave % 2 === 1 ? 'flyingWagon' : 'giant');
  if (minute >= 14) heavy.push('catapult');
  const out: UnitKind[] = [];
  let room = size;
  // Raskas vie useamman tavallisen paikan.
  for (const k of heavy) if (room > 3) { out.push(k); room -= HEAVY_ROOM[k] ?? 2; }
  for (let i = 0; i < room; i++) out.push(line[i % line.length]);
  return out;
}
const HEAVY_ROOM: Partial<Record<UnitKind, number>> = { catapult: 2, giant: 3, mole: 3, flyingWagon: 4 };

function sendWave(w: World, waves: Waves): void {
  const faction = w.factions[1], wave = waves.count++;
  const full = Math.max(FIRST_SIZE, Math.round(Math.min(MAX_SIZE, FIRST_SIZE + wave) * WAVE_SIZE[faction]));
  const barracks = w.buildings.some((b) => b.team === 1 && b.kind === 'barracks');
  const size = barracks ? full : Math.round(full / 2);
  const keep = w.bases[1], d = dist(keep, w.bases[0]);
  const gate = { x: keep.x + ((w.bases[0].x - keep.x) / d) * 5, y: keep.y + ((w.bases[0].y - keep.y) / d) * 5 };
  const kinds = waveKinds(w.tick, size, faction, wave), spots = slotsAround(w.foe, gate, kinds.length);
  waves.groups.push({ ids: kinds.map((k, i) => addUnit(w, 1, k, spots[i]).id), target: -1, at: vec(keep), breach: 0, checkAt: 0 });
}

/** Lähettää ryhmiä vihollisen linnasta kohti pelaajan päärakennusta, tai kuningasta, jos sitä ei ole. */
export function stepWaves(w: World, waves: Waves): void {
  if (w.tick >= waves.nextAt) {
    waves.nextAt = w.tick + WAVE_EVERY;
    sendWave(w, waves);
  }
  if (w.tick % THINK_EVERY !== 0) return;
  for (const g of waves.groups) {
    const alive = aliveOf(w, g.ids);
    g.ids = alive.map((u) => u.id);
    if (alive.length === 0) continue;
    const main = nearestMain(w, alive[0], true);
    let goal: Building | null = main, at = main ? centreOf(main) : vec(w.commanders[0]);
    // Muurattu tie murretaan auki.
    const walkers = alive.filter((u) => wayOf(u) === 'walk');
    const broken = g.breach !== 0 && !w.buildings.some((b) => b.id === g.breach);
    if (walkers.length > 0 && (w.tick >= g.checkAt || broken)) {
      g.checkAt = w.tick + ROUTE_EVERY;
      g.breach = obstacle(w, walkers[0], at, main)?.id ?? 0;
    }
    if (g.breach) { goal = w.buildings.find((b) => b.id === g.breach)!; at = centreOf(goal); }
    const target = goal?.id ?? 0;
    const changed = target !== g.target || dist(at, g.at) > KING_MOVED;
    const idle = alive.filter((u) => !u.active && !u.target && !u.siege && (g.breach !== 0 || dist(u, at) > 4));
    const group = changed ? alive : idle;
    if (group.length === 0) continue;
    if (changed) { g.target = target; g.at = vec(at); }
    const order = makeOrder(w, { unitIds: [], kind: 'attack', points: [vec(at)], strength: 1, targetId: target }, group, w.foe);
    for (const u of group) receiveOrder(w, u, order);
  }
  waves.groups = waves.groups.filter((g) => g.ids.length > 0);
}

/** Ensimmäinen pelaajan rakennus, joka pitää murtaa, jotta perille pääsee. null = tie on auki. */
function obstacle(w: World, u: Unit, at: Vec, main: Building | null): Building | null {
  const there = (p: Vec): boolean => (main ? rectDist(p, main) <= 1.5 : dist(p, at) <= 1.5);
  if (there(u)) return null;
  const end = findPath(w.foe, u, at).at(-1);
  if (end !== undefined && there(centreOfTile(end))) return null;
  for (const t of findPath(w.foe, u, at, 'breach')) {
    const b = w.owner[t] ? w.buildings.find((o) => o.id === w.owner[t]) : undefined;
    if (b && b.team === 0) return b;
  }
  return null;
}
