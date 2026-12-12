// Lähetit: etsivät kaukana olevat joukot, vievät käskyn ja tuovat tiedon takaisin vasta palattuaan.
import { findPath } from './path';
import { follow, halt, plan } from './movement';
import { receiveOrder } from './orders';
import { aheadOf } from './places';
import { tripOf } from './routes';
import { MAP_SIZE, type Vec } from './types';
import { STATS } from './units';
import { addUnit, dist, jobOf, stateOf, vec, type Courier, type CourierTarget, type Order, type RouteLeg, type Unit, type World } from './world';

const DELIVER_RADIUS = 2;
const CHECKED_RADIUS = 5;   // näin läheltä kuljettu paikka on jo katsottu (näkö on 7)
const TRAIL_EVERY = 8;      // askelia kuljetun reitin merkintöjen välillä
const LEAD_REACHED = 2.5;
const HOME_RADIUS = 2.5;
const ROUTE_SAMPLE = 6;     // reitiltä katsotaan piste näin monen ruudun välein
const REJECT_TICKS = 60;
const STRAGGLER_RADIUS = 15; // löytyneen ryhmän puuttuvia etsitään vain näin läheltä

/** Kuningas tai lähin elossa oleva minikomentaja. */
export function nearestChief(w: World, at: Vec, team: Unit['team'] = 0): Unit {
  let best = w.commanders[team], bestD = dist(best, at);
  for (const u of w.units) if (u.kind === 'minicommander' && u.team === team && !u.dead && dist(u, at) < bestD) { best = u; bestD = dist(u, at); }
  return best;
}

export function sendCourier(w: World, commander: Unit, order: Order, targets: { id: number; at: Vec; route: RouteLeg[] }[]): Unit {
  const u = addUnit(w, commander.team, 'messenger', commander, order.chart.slice());
  u.claimed = order.chart;
  u.courier = {
    order, checked: [], reports: [], lost: [], found: [], home: false, current: 0, sentAt: w.tick,
    todo: targets.map((t) => ({ id: t.id, at: vec(t.at), route: t.route, leads: null })),
  };
  return u;
}

/** Paikat, joista joukkoa etsitään: viimeisin tiedetty paikka, sitten käskettyjen matkojen varret ja määränpäät. */
function expandLeads(t: CourierTarget): Vec[] {
  const leads: Vec[] = [vec(t.at)];
  let from: Vec = t.at;
  for (const leg of t.route) {
    for (const p of leg.points) {
      const path = findPath(leg.chart, from, p);
      for (let i = ROUTE_SAMPLE; i < path.length - 2; i += ROUTE_SAMPLE) {
        leads.push({ x: (path[i] % MAP_SIZE) + 0.5, y: Math.floor(path[i] / MAP_SIZE) + 0.5 });
      }
      leads.push(vec(p));
      from = p;
    }
  }
  return leads;
}

/** Lähetin askel. Palauttaa true, kun se on palannut komentajan luo. */
export function courierStep(w: World, u: Unit): boolean {
  const c = u.courier!;
  if (c.todo.length > 0) {
    deliverNearby(w, u, c);
    const prey = visibleTarget(w, u, c);
    if (prey) {
      if (!u.goal || dist(u.goal, prey) > 1.5) plan(w, u, vec(prey));
      if (follow(w, u)) { halt(u); if (dist(u, prey) > DELIVER_RADIUS) u.rejected.set(prey.id, w.tick + REJECT_TICKS); }
      return false;
    }
    if ((w.tick + u.id) % TRAIL_EVERY === 0) c.checked.push(vec(u));
    const lead = nextLead(u, c);
    if (lead) {
      if (u.goal !== lead) plan(w, u, lead);
      // Puuttuvan perään ei lähdetä pitkälle kiertotielle (esimerkiksi joen yli), kun muut on jo löydetty.
      const detour = foundWith(c, c.todo.find((t) => t.id === c.current)!).length > 0 &&
        u.path.length - u.pathI > 2 * STRAGGLER_RADIUS;
      if (detour || dist(u, lead) < LEAD_REACHED || follow(w, u)) { c.checked.push(lead); halt(u); }
      return false;
    }
  }
  if (!c.home) { c.home = true; halt(u); }
  const chief = nearestChief(w, u);
  if (dist(u, chief) <= HOME_RADIUS) return true;
  if (!u.goal || dist(u.goal, chief) > 1.5) plan(w, u, vec(chief)); // tietää aina, missä komentajat ovat
  if (follow(w, u)) halt(u);
  return false;
}

function deliverNearby(w: World, u: Unit, c: Courier): void {
  for (let i = c.todo.length - 1; i >= 0; i--) {
    const t = w.byId.get(c.todo[i].id);
    if (!t || t.dead || dist(u, t) > DELIVER_RADIUS) continue;
    const before = stateOf(t);
    receiveOrder(w, t, c.order);
    c.reports.push({
      unitId: t.id, x: t.x, y: t.y, hp: t.hp, before, state: stateOf(t),
      stance: t.stance, fight: t.fight, returnHome: t.returnHome, burrowed: t.burrowed, job: jobOf(t), carrying: t.carrying,
      tick: w.tick, ahead: aheadOf(w, t), trip: tripOf(w, t, t), queue: t.queue.slice(),
    });
    c.found.push({ leg: lastLeg(c.todo[i]), x: t.x, y: t.y });
    c.todo.splice(i, 1);
    halt(u);
  }
}

function visibleTarget(w: World, u: Unit, c: Courier): Unit | null {
  let best: Unit | null = null, bestD = STATS.messenger.sight;
  for (const t of c.todo) {
    const o = w.byId.get(t.id);
    if (!o || o.dead || (u.rejected.get(o.id) ?? 0) > w.tick) continue;
    const d = dist(u, o);
    if (d <= bestD) { best = o; bestD = d; }
  }
  return best;
}

/** Käsky, jota joukon pitäisi olla toteuttamassa. Samalla käskyllä lähteneet kulkevat yhdessä. */
const lastLeg = (t: CourierTarget): number => t.route.at(-1)?.seq ?? 0;

const foundWith = (c: Courier, t: CourierTarget): Courier['found'] => c.found.filter((f) => f.leg !== 0 && f.leg === lastLeg(t));

/** Seuraava etsintäpaikka. Joukko, jonka kaikki paikat on katsottu, jää löytymättä. */
function nextLead(u: Unit, c: Courier): Vec | null {
  while (c.todo.length > 0) {
    let t = c.todo.find((x) => x.id === c.current);
    if (!t) {
      t = c.todo.reduce((a, b) => (dist(u, b.leads?.[0] ?? b.at) < dist(u, a.leads?.[0] ?? a.at) ? b : a));
      c.current = t.id;
    }
    t.leads ??= expandLeads(t);
    const group = foundWith(c, t);
    const skip = (p: Vec): boolean => c.checked.some((q) => dist(p, q) < CHECKED_RADIUS) ||
      (group.length > 0 && group.every((f) => dist(p, f) > STRAGGLER_RADIUS));
    while (t.leads.length > 0 && skip(t.leads[0])) t.leads.shift();
    if (t.leads.length > 0) return t.leads[0];
    c.lost.push(t.id);
    c.todo.splice(c.todo.indexOf(t), 1);
  }
  return null;
}
