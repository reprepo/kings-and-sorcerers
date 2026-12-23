// Lähetti väittää vieneensä käskyn joukolle, jonka väärentäjä poisti saajista (docs/VAIHE3.md).
// Kertomus syntyy vain siitä, mitä omistaja itse luuli joukosta, joten se ei paljasta, ettei lähetti käynyt siellä.
import type { Belief, Ghost } from './belief';
import { canAutocast } from './data';
import { canDo, withoutBuild } from './orders';
import { homePoint, stepLeg, workRound } from './places';
import { lifts, resumedTrip, stopOf, tripWithout, type Trip } from './routes';
import type { Vec } from './types';
import { STATS, wayOf } from './units';
import { dist, vec, type Courier, type CourierTarget, type Order, type Report, type RouteLeg, type Step, type Unit, type World } from './world';

const AT_HOME = 8; // näin lähellä päärakennusta joukko on jo kotona

/** Kertomukset poistetuista saajista. Joukosta, jota omistaja ei enää muista, ei puhuta: samoin kuin jos se olisi jäänyt löytymättä. */
export const claimsOf = (w: World, b: Belief, courier: Unit, c: Courier): Report[] =>
  c.dropped.flatMap((t) => { const g = b.ghosts.get(t.id); return g ? [claim(w, b, courier, c, t, g)] : []; });

/** Mitä omistaja voi päätellä joukosta, kun hän tietää vain käskyn menneen perille (viestikyyhky). null = hänen oma tietonsa on uudempaa. */
export function claimOf(w: World, b: Belief, courier: Unit, c: Courier, g: Ghost): Report | null {
  const r = claim(w, b, courier, c, { id: g.id, kind: g.kind, at: vec(g), route: g.route.filter((leg) => leg.seq < c.order.seq), leads: null }, g);
  return r.tick < 0 ? null : r;
}

function claim(w: World, b: Belief, courier: Unit, c: Courier, t: CourierTarget, g: Ghost): Report {
  const { order } = c, roams = g.followId !== 0 || g.trip?.stop.patrol === true;
  const halts = roams && g.kind === 'powderCart' && order.trap === true && order.steps.length === 0 && g.aboard === 0; // ansa pysäyttää seuraavan ja partioivan kärryn
  const busy = !halts && (g.job !== null || roams || g.aboard !== 0);
  const at = busy || halts ? vec(g) : restingPlace(b, t, g);
  const trap = order.trap ?? (g.trap && order.steps.length === 0);
  const r: Report = {
    unitId: g.id, kind: g.kind, x: at.x, y: at.y, hp: g.hp, before: busy ? 'moving' : 'idle', state: busy ? g.state : 'idle',
    stance: order.stance ?? g.stance, hold: order.hold ?? g.hold, returnHome: order.returnHome ?? g.returnHome, repeat: order.repeat ?? g.repeat,
    autocast: order.autocast && canAutocast(g.kind, order.autocast.spell) ? { ...g.autocast, [order.autocast.spell]: order.autocast.on } : g.autocast,
    burrowed: g.burrowed, shieldWall: order.shieldWall !== undefined && g.kind === 'shieldBearer' ? order.shieldWall : g.shieldWall, landed: g.landed, trap, trapAll: order.trapAll ?? g.trapAll, fakeTree: trap && !busy && order.steps.length === 0, aboard: g.aboard, cargo: g.cargo.slice(), job: g.job, carrying: g.carrying, followId: halts ? 0 : g.followId, mana: g.mana, cloakUntil: g.cloakUntil, looks: g.looks,
    tick: visitTick(w, courier, c, at, g), ahead: [], trip: null, queue: [], loads: g.loads, // ruumasta ei opittu mitään uutta
    duty: order.kind !== 'stop' && order.steps.length === 0 ? g.duty : undefined, // uusi käsky päättää autolautan tehtävän
  };
  // Omistaja on jo itse nähnyt joukon käskyn lähdettyä tai korvannut käskyn uudella: hänen oma tietonsa jää voimaan.
  if (g.live || seqOf(g.trip) > order.seq || !b.pending.some((p) => p.order.seq === order.seq && p.unitIds.includes(g.id))) return { ...r, tick: -1 };
  const before = g.route.filter((leg) => leg.seq < order.seq);
  const steps = order.steps.filter((s, i) => canDo(g.kind, s) && !(s.gather && !s.area && i < order.steps.length - 1)); // keruuseen palataan vasta jonon jälkeen
  if (order.kind !== 'stop' && order.steps.length === 0) return settle(w, b, r, g, order, busy, before);

  const later = g.queue.filter((s) => s.seq > order.seq), home = r.returnHome ? homePoint(w, b.me, steps.at(-1)?.dest ?? at, order.from) : null;
  if (order.first && steps.length > 0 && g.aboard === 0) {
    const rest = [...resumedTrip(g), ...g.queue];
    return { ...r, state: 'moving', trip: tripFor(g, steps[0]!, at), queue: [...steps.slice(1), ...rest], ahead: [...steps.map(stepLeg), ...before], job: jobIn(steps[0]!), followId: 0 };
  }
  if (g.aboard !== 0 || (order.append && (g.job === 'build' || g.job === 'repair' || g.job === 'dismantle' || g.trip?.stop.patrol))) {
    return { ...r, trip: g.trip, queue: order.append ? [...g.queue, ...steps] : [...steps, ...later], ahead: [...before, ...steps.map(stepLeg)] };
  }
  const first = steps[0];
  if (!first) return { ...r, state: 'idle', job: null, followId: 0, queue: later };
  const trip = tripFor(g, first, at), last = steps[steps.length - 1]!;
  const ahead: RouteLeg[] = [{ seq: first.seq, chart: first.chart, points: trip.points.map(vec) }, ...steps.slice(1).map(stepLeg)];
  if (last.gather) ahead.push({ seq: last.seq, chart: last.chart, points: workRound(w, b.me, last.gather, last.dest) });
  else if (home) ahead.push({ seq: last.seq, chart: last.chart, points: [home] });
  return {
    ...r, state: 'moving', trip, queue: [...steps.slice(1), ...later], ahead,
    job: jobIn(first), followId: first.kind === 'follow' ? first.targetId : 0,
  };
}

const jobIn = (s: Step): Report['job'] => s.gather?.kind ?? (s.kind === 'repair' ? 'repair' : s.kind === 'dismantle' ? 'dismantle' : s.site ? 'build' : null);

/** Käsky muutti vain asetuksia: joukko jatkaa sitä, mitä omistaja luuli sen tekevän, tai lähtee kotiin, jos niin käskettiin. */
function settle(w: World, b: Belief, r: Report, g: Ghost, order: Order, busy: boolean, before: RouteLeg[]): Report {
  if (order.unqueue && busy) {
    const trip = tripWithout(g.trip, order.unqueue), queue = withoutBuild(g.queue, order.unqueue);
    if (trip || queue.length > 0) return { ...r, trip, queue, ahead: before };
    return { ...r, state: 'idle', job: null, trip, queue, ahead: before };
  }
  if (busy) return { ...r, trip: g.trip, queue: g.queue, ahead: before };
  const home = homePoint(w, b.me, r, order.from);
  if (!order.returnHome || dist(home, r) <= AT_HOME) return r;
  const trip: Trip = { id: `h${order.seq}`, kind: 'move', way: wayOf(g), map: order.chart, from: vec(r), points: [home], dest: home, stop: { at: home, kind: 'move' }, mined: null };
  return { ...r, state: 'moving', trip, ahead: [{ seq: order.seq, chart: order.chart, points: [home] }] };
}

/** Ensimmäinen vaihe sellaisena kuin joukko olisi sen juuri aloittanut. */
const tripFor = (g: Ghost, s: Step, from: Vec): Trip => ({
  id: s.id, kind: s.kind === 'attack' ? 'attack' : 'move', way: wayOf(g), map: s.chart, from: vec(from),
  points: [...s.points.slice(0, -1).map(vec), vec(s.slots.get(g.id) ?? s.points[s.points.length - 1]!)], dest: vec(s.dest), stop: stopOf(s), mined: g.kind === 'minelayer' ? null : s.mined ?? null,
  ...(s.kind === 'build' && s.site ? { build: { kind: s.site.kind, tiles: (s.tiles ?? [s.site]).map(vec) } } : {}),
  ...(lifts(s) ? { lift: true } : {}),
});

/** Käsky, jonka vaihetta haamu tekee. */
const seqOf = (trip: Trip | null): number => (trip ? Number(trip.id.replace('h', '').split('.')[0]) : -1);

/** Missä joukon pitäisi odottaa: aiemman matkansa päässä. Omistajan näkemään paikkaan ei voi väittää ketään, jota siellä ei ole. */
function restingPlace(b: Belief, t: CourierTarget, g: Ghost): Vec {
  const end = t.route.at(-1)?.points.at(-1);
  return vec(end && !b.lights.some((l) => dist(l, end) <= l.r) ? end : g);
}

/** Milloin lähetti olisi ollut paikalla suoraan kävellen. Ei ennen viimeisintä tietoa eikä niin myöhään, ettei se ehtisi takaisin. */
function visitTick(w: World, courier: Unit, c: Courier, at: Vec, g: Ghost): number {
  const { speed } = STATS.messenger, there = c.sentAt + dist(c.order.from, at) / speed, back = w.tick - dist(at, courier) / speed;
  return Math.round(Math.max(g.seenAt, c.sentAt + 1, Math.min(there, back)));
}
