// Lähetit: etsivät kaukana olevat joukot, vievät käskyn ja tuovat tiedon takaisin vasta palattuaan.
import { findPath } from './path';
import { follow, halt, plan } from './movement';
import { receiveOrder } from './orders';
import { aheadOf } from './places';
import { tripOf } from './routes';
import { mapSizeOf, type PlayerId, type UnitKind, type Vec } from './types';
import { STATS } from './units';
import { forgeryOf } from './deceit';
import { shadowOf, stateSeen } from './magic';
import { addUnit, asOwned, dist, jobOf, stateOf, vec, type Courier, type CourierTarget, type Order, type Report, type RouteLeg, type Unit, type World } from './world';

const DELIVER_RADIUS = 2;
const CHECKED_RADIUS = 5;   // näin läheltä kuljettu paikka on jo katsottu (näkö on 7)
const TRAIL_EVERY = 8;      // askelia kuljetun reitin merkintöjen välillä
const LEAD_REACHED = 2.5;
const HOME_RADIUS = 2.5;
const ROUTE_SAMPLE = 6;     // reitiltä katsotaan piste näin monen ruudun välein
const REJECT_TICKS = 60;
const STRAGGLER_RADIUS = 15; // löytyneen ryhmän puuttuvia etsitään vain näin läheltä

/** Lähin elossa oleva komentaja. Jos kaikki ovat kaatuneet, kuninkaan viimeinen paikka. */
export function nearestChief(w: World, owner: PlayerId, at: Vec): Unit {
  let best = w.players[owner].king, bestD = best.dead ? Infinity : dist(best, at);
  for (const u of w.units) if (u.kind === 'minicommander' && u.owner === owner && !u.dead && dist(u, at) < bestD) { best = u; bestD = dist(u, at); }
  return best;
}

export function sendCourier(w: World, commander: Unit, order: Order, targets: { id: number; kind: UnitKind; at: Vec; route: RouteLeg[] }[]): Unit {
  const u = addUnit(w, commander.owner, 'messenger', commander, order.chart.slice());
  u.claimed = order.chart;
  u.courier = {
    order, forged: null, checked: [], reports: [], lost: [], found: [], home: false, current: 0, sentAt: w.tick,
    todo: targets.map((t) => ({ id: t.id, kind: t.kind, at: vec(t.at), route: t.route, leads: null })),
  };
  return u;
}

/** Paikat, joista joukkoa etsitään: viimeisin tiedetty paikka, sitten käskettyjen matkojen varret ja määränpäät. */
function expandLeads(t: CourierTarget): Vec[] {
  const leads: Vec[] = [vec(t.at)];
  let from: Vec = t.at;
  for (const leg of t.route) {
    const N = mapSizeOf(leg.chart);
    for (const p of leg.points) {
      const path = findPath(leg.chart, from, p);
      for (let i = ROUTE_SAMPLE; i < path.length - 2; i += ROUTE_SAMPLE) {
        leads.push({ x: (path[i] % N) + 0.5, y: Math.floor(path[i] / N) + 0.5 });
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
  const chief = nearestChief(w, u.owner, u);
  if (dist(u, chief) <= HOME_RADIUS) return true;
  if (!u.goal || dist(u.goal, chief) > 1.5) plan(w, u, vec(chief)); // tietää aina, missä komentajat ovat
  if (follow(w, u)) halt(u);
  return false;
}

function deliverNearby(w: World, u: Unit, c: Courier): void {
  for (let i = c.todo.length - 1; i >= 0; i--) {
    const t = w.byId.get(c.todo[i].id);
    if (!t || t.dead || dist(u, t) > DELIVER_RADIUS) continue;
    c.reports.push(deliver(w, t, c));
    c.found.push({ leg: lastLeg(c.todo[i]), x: t.x, y: t.y });
    c.todo.splice(i, 1);
    halt(u);
  }
}

/** Antaa käskyn. Kertomuksessa joukon paikka ja kunto ovat tosia, mutta tottelemisesta kerrotaan aina se, mitä alkuperäinen käsky olisi saanut aikaan. */
function deliver(w: World, t: Unit, c: Courier): Report {
  const before = stateSeen(t);
  let told = asOwned(t);
  if (c.forged && told === t) {
    told = shadowOf(w, t);
    receiveOrder(w, told, c.order);
    receiveOrder(w, t, c.forged);
    forgeryOf(w, c)!.delivered = true;
  } else receiveOrder(w, t, c.order);
  return {
    unitId: t.id, x: t.x, y: t.y, hp: t.hp, before, state: stateOf(told),
    stance: told.stance, fight: told.fight, returnHome: told.returnHome, burrowed: t.burrowed, job: jobOf(told), carrying: t.carrying,
    followId: told.followId,
    mana: t.mana, veilUntil: told.veilUntil, cloakUntil: told.cloakUntil, looks: t.looks,
    tick: w.tick, ahead: aheadOf(w, told), trip: tripOf(w, told, t), queue: told.queue.slice(),
  };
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
