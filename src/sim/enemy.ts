// Vihollisen johtaminen: vartiot pitävät paikkansa, partiot kiertävät reittiään. Säännöt ovat samat kuin pelaajalla.
import { makeOrder, receiveOrder } from './orders';
import type { Vec } from './types';
import { vec, type Unit, type World } from './world';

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
