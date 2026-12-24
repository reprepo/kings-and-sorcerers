// Viestinviejät: koulutetut yksiköt, jotka hakevat käskyn kuninkaalta/komentajalta, vievät sen kauas ja palaavat vapaiksi.
import { unitSight } from './climate';
import { findPath, type Way } from './path';
import { follow, halt, plan, stampBuildings } from './movement';
import { drop, receiveOrder } from './orders';
import { aheadOf } from './places';
import { ringLeads } from './pigeons';
import { hides } from './powder';
import { tripOf } from './routes';
import { mapSizeOf, type PlayerId, type UnitKind, type Vec } from './types';
import { STATS, isShip } from './units';
import { forgeryOf, redated } from './deceit';
import { dutyOf } from './ferry';
import { shadowOf, stateSeen } from './magic';
import { asOwned, dist, holdOf, jobOf, lentKings, stateOf, vec, type Courier, type CourierTarget, type Dispatch, type Errand, type Order, type Player, type Report, type RouteLeg, type Unit, type World } from './world';
import type { Belief } from './belief';

export const HANDOFF_RADIUS = 2.5;
const DELIVER_RADIUS = 2;
const CHECKED_RADIUS = 5;   // näin läheltä kuljettu paikka on jo katsottu (näkö on 7)
const TRAIL_EVERY = 8;      // askelia kuljetun reitin merkintöjen välillä
const LEAD_REACHED = 2.5;
const HOME_RADIUS = 2.5;
const ROUTE_SAMPLE = 6;     // reitiltä katsotaan piste näin monen ruudun välein
const REJECT_TICKS = 60;
const STRAGGLER_RADIUS = 15; // löytyneen ryhmän puuttuvia etsitään vain näin läheltä
const STUCK_LIMIT = 60;

/** Lähin elossa oleva komentaja (myös lippulaiva ja oman kuninkaan kuoltua liittolaisen kuningas). Jos kaikki ovat kaatuneet, kuninkaan viimeinen paikka. */
export function nearestChief(w: World, owner: PlayerId, at: Vec): Unit {
  let best = w.players[owner].king, bestD = best.dead ? Infinity : dist(best, at);
  for (const u of w.units) if ((u.kind === 'minicommander' || u.kind === 'flagship') && u.owner === owner && !u.dead && dist(u, at) < bestD) { best = u; bestD = dist(u, at); }
  for (const u of lentKings(w, owner)) if (dist(u, at) < bestD) { best = u; bestD = dist(u, at); }
  return best;
}

/** Paikka, josta pelaajan käskyt lähtevät: oma kuningas tai hänen kuoltuaan lähin elossa oleva komentaja. */
export function commandPost(w: World, owner: PlayerId): Vec {
  const { king } = w.players[owner];
  return vec(king.dead ? nearestChief(w, owner, king) : king);
}

/** Lähettää olemassa olevan viestinviejän matkaan viemään käskyä. */
export function startCourier(w: World, u: Unit, order: Order, targets: { id: number; kind: UnitKind; at: Vec; route: RouteLeg[] }[]): Unit {
  drop(u);
  halt(u);
  u.meetChiefId = 0;
  u.nav = order.chart.slice();
  u.claimed = order.chart;
  u.navTile = -1;
  stampBuildings(w, u);
  u.courier = {
    order, forged: null, dropped: [], added: new Set(), checked: [], reports: [], lost: [], found: [], home: false, current: 0, sentAt: w.tick,
    todo: targets.map((t) => ({ id: t.id, kind: t.kind, at: vec(t.at), route: t.route, leads: null })),
  };
  return u;
}

/** Peruu yksittäisen vielä ojentamattoman noudon: vapauttaa viestinviejän ja siivoaa odottavan käskyn ja reitin. */
export function cancelDispatch(w: World, b: Belief | null, chief: Unit, d: Dispatch): void {
  const m = w.byId.get(d.messengerId);
  if (m && !m.dead && m.meetChiefId === chief.id) {
    m.meetChiefId = 0;
    if (d.mLive && !m.thrall) { halt(m); m.post = vec(m); }
  }
  if (!b) return;
  const mg = b.ghosts.get(d.messengerId);
  if (mg) mg.busy = false;
  b.pending = b.pending.filter((p) => p.seq !== d.pendingSeq);
  for (const t of d.targets) {
    const g = b.ghosts.get(t.id);
    if (g) g.route = g.route.filter((leg) => leg.seq !== d.order.seq);
  }
}

/** Peruu kaikki kuninkaan/komentajan odottavat viestinviejän noudot. */
export function cancelAllDispatches(w: World, chief: Unit): void {
  if (chief.dispatches.length === 0) return;
  const b = w.players[chief.owner].belief;
  for (const d of chief.dispatches) cancelDispatch(w, b, chief, d);
  chief.dispatches = [];
  halt(chief);
}

/** Kuninkaan/komentajan askel kävellessä viestinviejää vastaan. Palauttaa true, jos nouto on yhä kesken. */
export function chiefDispatchStep(w: World, u: Unit, onHanded: (courier: Unit, d: Dispatch, chief: Unit) => void): boolean {
  const b = w.players[u.owner].belief;
  while (u.dispatches.length > 0) {
    const d = u.dispatches[0]!;
    if (b) {
      d.targets = d.targets.filter((t) => {
        const g = b.ghosts.get(t.id);
        return g !== undefined && !g.live;
      });
      if (d.targets.length === 0) {
        u.dispatches.shift();
        cancelDispatch(w, b, u, d);
        halt(u);
        if (u.dispatches.length === 0) u.post = vec(u);
        continue;
      }
    }
    const m = w.byId.get(d.messengerId);
    const usable = !!m && !m.dead && m.owner === u.owner && !m.courier;
    if (!usable) {
      const ghost = b?.ghosts.get(d.messengerId);
      if (d.mLive || !ghost || ghost.missing || dist(u, d.lastAt) <= unitSight(w, u.kind, u)) {
        // Pimeässä ollutta viestinviejää ei ollut paikallaan: se on kadonnut. Muuten haamu jäisi vapaaksi viestinviejäksi,
        // jota kuningas kävisi hakemassa yhä uudelleen, eikä yksikään käsky lähtisi (FFA h4-f0).
        if (!d.mLive && ghost && !ghost.live && !ghost.missing && (!m || m.dead || m.owner !== u.owner)) {
          ghost.missing = true; ghost.lost = true; ghost.missingAt = w.tick; ghost.returnDueAt = 0;
        }
        u.dispatches.shift();
        cancelDispatch(w, b, u, d);
        halt(u);
        if (u.dispatches.length === 0) u.post = vec(u);
        continue;
      }
      if (!u.rooted && u.aboard === 0) { // kyydissä odotetaan lähettiä paikallaan
        if (!u.goal || dist(u.goal, d.lastAt) > 1.5) plan(w, u, d.lastAt);
        if (follow(w, u)) {
          u.dispatches.shift();
          cancelDispatch(w, b, u, d);
          halt(u);
          if (u.dispatches.length === 0) u.post = vec(u);
          continue;
        }
      }
      return true;
    }

    // Jos pimeässä ollut viestinviejä tuli näkyviin, sekin lähtee nyt vastaan.
    if (!d.mLive && (b?.ghosts.get(m.id)?.live || dist(u, m) <= unitSight(w, u.kind, u))) {
      d.mLive = true;
      if (!m.thrall) { drop(m); halt(m); }
    }
    if (d.mLive) d.lastAt = vec(m);

    if (dist(u, m) <= HANDOFF_RADIUS) {
      u.dispatches.shift();
      startCourier(w, m, d.order, d.targets);
      onHanded(m, d, u);
      halt(u);
      if (u.dispatches.length === 0) u.post = vec(u);
      continue;
    }

    const target = d.mLive ? vec(m) : d.lastAt;
    if (!u.rooted && u.aboard === 0) {
      if (!u.goal || dist(u.goal, target) > 1.5) plan(w, u, target);
      if (follow(w, u)) {
        halt(u);
        if (!d.mLive && dist(u, target) <= HANDOFF_RADIUS + 0.5) {
          u.dispatches.shift();
          cancelDispatch(w, b, u, d);
          if (u.dispatches.length === 0) u.post = vec(u);
          continue;
        }
        // Lippulaiva odottaa rannassa: näkyvissä oleva lähetti soutaa sen luo.
        if (isShip(u.kind) && d.mLive) return true;
        d.stuckTicks++;
        if (d.stuckTicks > STUCK_LIMIT) {
          u.dispatches.shift();
          cancelDispatch(w, b, u, d);
          if (u.dispatches.length === 0) u.post = vec(u);
          continue;
        }
      } else {
        d.stuckTicks = 0;
      }
    }
    return true;
  }
  return false;
}

/** Peruu kuninkaattoman pelaajan noudon liittolaisen kuninkaalta. */
export function cancelErrand(w: World, p: Player, e: Errand): void {
  p.errands = p.errands.filter((o) => o !== e);
  cancelDispatch(w, p.belief, e.chief, e);
}

/** Kuninkaattoman pelaajan noudot liittolaisen kuninkaalta: viestinviejä kävelee, kuningas jatkaa omia toimiaan. */
export function stepErrands(w: World, p: Player, onHanded: (courier: Unit, e: Errand) => void): void {
  if (p.errands.length === 0) return;
  const b = p.belief;
  for (const e of p.errands.slice()) {
    if (b) e.targets = e.targets.filter((t) => b.ghosts.get(t.id)?.live === false);
    const m = w.byId.get(e.messengerId);
    if (e.targets.length === 0 || e.chief.dead || !m || m.dead || m.courier || m.meetChiefId !== e.chief.id) { cancelErrand(w, p, e); continue; }
    if (m.thrall) continue;
    if (dist(m, e.chief) <= HANDOFF_RADIUS) {
      p.errands = p.errands.filter((o) => o !== e);
      startCourier(w, m, e.order, e.targets);
      onHanded(m, e);
      continue;
    }
    e.stuckTicks = m.goal ? 0 : e.stuckTicks + 1; // pysähtynyt kesken matkan: kuninkaan luo ei pääse
    if (e.stuckTicks > STUCK_LIMIT) cancelErrand(w, p, e);
  }
}

/** Viestinviejän askel kävellessä kuninkaan/komentajan luo hakemaan käskyä. Palauttaa true, jos se kävelee vastaan. */
export function messengerMeetStep(w: World, u: Unit): boolean {
  const chief = w.byId.get(u.meetChiefId);
  const waiting = chief?.owner === u.owner ? chief.dispatches : w.players[u.owner].errands;
  const d = chief && !chief.dead ? waiting.find((x) => x.messengerId === u.id) : undefined;
  if (!chief || !d) {
    u.meetChiefId = 0;
    halt(u);
    u.post = vec(u);
    return false;
  }
  if (!d.mLive) {
    const b = w.players[u.owner].belief;
    if (b?.ghosts.get(u.id)?.live || dist(u, chief) <= STATS[chief.kind].sight) {
      d.mLive = true;
      drop(u);
      halt(u);
    } else {
      return false; // pimeässä oleva ei tiedä vielä lähteä vastaan
    }
  }
  if (dist(u, chief) <= HANDOFF_RADIUS) { halt(u); return true; }
  if (!u.goal || dist(u.goal, chief) > 1.5) plan(w, u, vec(chief));
  if (follow(w, u)) halt(u);
  return true;
}

/** Paikat, joista joukkoa etsitään: viimeisin tiedetty paikka, sitten käskettyjen matkojen varret ja määränpäät.
 *  Laivaa etsitään sen purjehdusreitin varrelta. */
function expandLeads(t: CourierTarget): Vec[] {
  const leads: Vec[] = [vec(t.at)];
  let from: Vec = t.at;
  const way: Way = isShip(t.kind) ? 'sail' : 'walk';
  for (const leg of t.route) {
    const N = mapSizeOf(leg.chart);
    for (const p of leg.points) {
      const path = findPath(leg.chart, from, p, way);
      for (let i = ROUTE_SAMPLE; i < path.length - 2; i += ROUTE_SAMPLE) {
        leads.push({ x: (path[i] % N) + 0.5, y: Math.floor(path[i] / N) + 0.5 });
      }
      leads.push(vec(p));
      from = p;
    }
  }
  return leads;
}

/** Saajien etsiminen ja käskyn antaminen. Palauttaa false, kun jäljellä on enää paluumatka. Viestikyyhky käyttää samaa (pigeons.ts). */
export function searchStep(w: World, u: Unit, c: Courier): boolean {
  if (c.todo.length > 0) {
    deliverNearby(w, u, c);
    const prey = visibleTarget(w, u, c);
    if (prey) {
      if (!u.goal || dist(u.goal, prey) > 1.5) plan(w, u, vec(prey));
      if (follow(w, u)) { halt(u); if (dist(u, prey) > DELIVER_RADIUS) u.rejected.set(prey.id, w.tick + REJECT_TICKS); }
      return true;
    }
    if ((w.tick + u.id) % TRAIL_EVERY === 0) c.checked.push(vec(u));
    const lead = nextLead(w, u, c);
    if (lead) {
      if (u.goal !== lead) plan(w, u, lead);
      // Puuttuvan perään ei lähdetä pitkälle kiertotielle (esimerkiksi joen yli), kun muut on jo löydetty.
      const detour = foundWith(c, c.todo.find((t) => t.id === c.current)!).length > 0 &&
        u.path.length - u.pathI > 2 * STRAGGLER_RADIUS;
      if (detour || dist(u, lead) < LEAD_REACHED || follow(w, u)) { c.checked.push(lead); halt(u); }
      return true;
    }
  }
  if (!c.home) { c.home = true; halt(u); }
  return false;
}

/** Viestinviejän askel käskymatkalla. Palauttaa true, kun se on palannut komentajan luo. */
export function courierStep(w: World, u: Unit): boolean {
  if (searchStep(w, u, u.courier!)) return false;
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
    if (c.added.has(t.id)) slip(w, t, c);
    else {
      c.reports.push(deliver(w, t, c));
      c.found.push({ leg: lastLeg(c.todo[i]), x: t.x, y: t.y });
    }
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
    unitId: t.id, kind: t.kind, x: t.x, y: t.y, hp: t.hp, before, state: stateOf(told),
    stance: told.stance, hold: told.hold, returnHome: told.returnHome, repeat: told.repeat, autocast: told.autocast, burrowed: t.burrowed, shieldWall: told.shieldWall, landed: t.landed, trap: told.trap, trapAll: told.trapAll, fakeTree: hides(told), aboard: t.aboard, cargo: t.cargo.slice(), job: jobOf(told), carrying: t.carrying,
    followId: told.followId,
    mana: t.mana, cloakUntil: told.cloakUntil, looks: t.looks,
    tick: w.tick, ahead: aheadOf(w, told), trip: tripOf(w, told, t), queue: told.queue.slice(), duty: dutyOf(told) ?? undefined, loads: holdOf(t), ...(told.missedOrders?.includes(c.order.seq) ? { missed: true } : {}),
  };
}

/** Antaa käskyn väärentäjän lisäämälle joukolle. Omistaja ei lähettänyt sitä, joten siitä ei tule kertomusta. Hallitun varjo ei saa sitä. */
function slip(w: World, t: Unit, c: Courier): void {
  if (t.thrall) return;
  receiveOrder(w, t, redated(c.forged!, t));
  forgeryOf(w, c)!.delivered = true;
}

function visibleTarget(w: World, u: Unit, c: Courier): Unit | null {
  let best: Unit | null = null, bestD = STATS[u.kind].sight;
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
function nextLead(w: World, u: Unit, c: Courier): Vec | null {
  while (c.todo.length > 0) {
    let t = c.todo.find((x) => x.id === c.current);
    if (!t) {
      t = c.todo.reduce((a, b) => (dist(u, b.leads?.[0] ?? b.at) < dist(u, a.leads?.[0] ?? a.at) ? b : a));
      c.current = t.id;
    }
    if (!t.leads) {
      t.leads = expandLeads(t);
      // Saaristossa kaivaja voi odottaa sukkulaa rannassa kauempana kuin lähetti kaivokselta näkee.
      if (u.kind === 'pigeon' || (w.mapKind === 'archipelago' && t.kind === 'worker')) t.leads.push(...ringLeads(t, t.leads[t.leads.length - 1], w.mapSize));
    }
    const group = foundWith(c, t);
    const { since = 0 } = t;
    const skip = (p: Vec): boolean => c.checked.some((q, i) => i >= since && dist(p, q) < CHECKED_RADIUS) ||
      (group.length > 0 && group.every((f) => dist(p, f) > STRAGGLER_RADIUS));
    while (t.leads.length > 0 && skip(t.leads[0])) t.leads.shift();
    if (t.leads.length > 0) return t.leads[0];
    if (!c.added.has(t.id)) c.lost.push(t.id);
    c.todo.splice(c.todo.indexOf(t), 1);
  }
  return null;
}
