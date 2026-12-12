// Vihollisen johtaminen: vartiot pitävät paikkansa, partiot kiertävät reittiään ja hyökkäykset kulkevat
// pelaajan tukikohtaan. Säännöt ovat samat kuin pelaajalla.
import { makeOrder, receiveOrder } from './orders';
import { slotsAround } from './path';
import { centreOf, nearestMain } from './places';
import { TPS, type UnitKind, type Vec } from './types';
import { addUnit, dist, vec, type Unit, type World } from './world';

export interface PatrolStop { at: Vec; rest: number } // rest = odotus pisteessä askelina
export interface Patrol { ids: number[]; stops: PatrolStop[]; i: number; waitUntil: number }

export function stepPatrols(w: World, patrols: Patrol[]): void {
  for (const p of patrols) {
    if ((w.tick + p.ids[0]) % 10 !== 0) continue;
    const alive = p.ids.map((id) => w.byId.get(id)).filter((u): u is Unit => u !== undefined && !u.dead);
    if (alive.length === 0) continue;
    if (alive.some((u) => u.active !== null || u.target !== 0)) { p.waitUntil = 0; continue; }
    if (p.waitUntil === 0) { p.waitUntil = w.tick + p.stops[p.i].rest; continue; }
    if (w.tick < p.waitUntil) continue;
    p.i = (p.i + 1) % p.stops.length;
    p.waitUntil = 0;
    const order = makeOrder(w, { unitIds: p.ids, kind: 'move', points: [vec(p.stops[p.i].at)], strength: 1 }, alive, w.terrain);
    for (const u of alive) receiveOrder(w, u, order);
  }
}

// ---- Hyökkäykset ----

const FIRST_WAVE = 5 * 60 * TPS;
const WAVE_EVERY = 3 * 60 * TPS;
const FIRST_SIZE = 2, MAX_SIZE = 8;
const WAVE_KINDS: UnitKind[] = ['swordsman', 'swordsman', 'archer'];
const THINK_EVERY = 20;
const KING_MOVED = 6; // kuninkaan perässä suunta tarkistetaan, kun hän on siirtynyt näin kauas

export interface Waves { count: number; nextAt: number; groups: { ids: number[]; target: number; at: Vec }[] }
export const createWaves = (): Waves => ({ count: 0, nextAt: FIRST_WAVE, groups: [] });

/** Lähettää ryhmiä vihollisen linnasta kohti pelaajan päärakennusta, tai kuningasta, jos sitä ei ole. */
export function stepWaves(w: World, waves: Waves): void {
  if (w.tick >= waves.nextAt) {
    const size = Math.min(MAX_SIZE, FIRST_SIZE + waves.count);
    waves.count++;
    waves.nextAt = w.tick + WAVE_EVERY;
    const keep = w.bases[1], d = dist(keep, w.bases[0]);
    const gate = { x: keep.x + ((w.bases[0].x - keep.x) / d) * 5, y: keep.y + ((w.bases[0].y - keep.y) / d) * 5 };
    const spots = slotsAround(w.terrain, gate, size);
    const ids = spots.map((p, i) => addUnit(w, 1, WAVE_KINDS[i % WAVE_KINDS.length], p, w.terrain).id);
    waves.groups.push({ ids, target: -1, at: vec(keep) });
  }
  if (w.tick % THINK_EVERY !== 0) return;
  for (const g of waves.groups) {
    const alive = g.ids.map((id) => w.byId.get(id)).filter((u): u is Unit => u !== undefined && !u.dead);
    g.ids = alive.map((u) => u.id);
    if (alive.length === 0) continue;
    const main = nearestMain(w, alive[0], true);
    const target = main ? main.id : 0, at = main ? centreOf(main) : w.commanders[0];
    const changed = target !== g.target || dist(at, g.at) > KING_MOVED;
    const idle = alive.filter((u) => !u.active && !u.target && !u.siege && dist(u, at) > 4);
    const group = changed ? alive : idle;
    if (group.length === 0) continue;
    if (changed) { g.target = target; g.at = vec(at); }
    const order = makeOrder(w, { unitIds: [], kind: 'attack', points: [vec(at)], strength: 1 }, group, w.terrain);
    for (const u of group) receiveOrder(w, u, order);
  }
  waves.groups = waves.groups.filter((g) => g.ids.length > 0);
}
