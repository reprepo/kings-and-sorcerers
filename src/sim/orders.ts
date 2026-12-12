// Käskyn muodostaminen ja sen vastaanottaminen. Sama koodi palvelee pelaajaa ja vihollista.
import { slotsAround } from './path';
import { BASE_RADIUS, type CommandSpec, type UnitKind, type Vec } from './types';
import { isArmed } from './units';
import { dist, vec, type Order, type Unit, type World } from './world';
import { lookAround } from './movement';

/** Käskyn saaja sellaisena kuin käskijä sen tuntee. */
export interface Addressee { id: number; kind: UnitKind; x: number; y: number }

export function makeOrder(w: World, spec: CommandSpec, group: Addressee[], chart: Uint8Array): Order {
  const moving = spec.kind === 'move' || spec.kind === 'attack';
  const t: Targets = moving ? orderTargets(spec.points, group, chart) : { points: [], slots: new Map(), dest: { x: 0, y: 0 } };
  const order: Order = {
    seq: w.nextSeq++, kind: spec.kind, points: t.points, slots: t.slots, dest: t.dest, strength: spec.strength,
    targetId: spec.kind === 'attack' ? spec.targetId ?? 0 : 0, chart,
  };
  if (spec.stance !== undefined) order.stance = spec.stance;
  if (spec.fight !== undefined) order.fight = spec.fight;
  return order;
}

interface Targets { points: Vec[]; slots: Map<number, Vec>; dest: Vec }

/** Käskyn pisteet ja jokaisen oma paikka. Ei muuta mitään, joten myös reitin esikatselu käyttää tätä. */
export function orderTargets(given: Vec[], group: Addressee[], chart: Uint8Array): Targets {
  // Välipiste voi osua kartalla metsään tai veteen: siirretään se lähimpään kuljettavaan ruutuun.
  const points = given.map((p, i) => (i < given.length - 1 ? slotsAround(chart, p, 1)[0] ?? p : vec(p)));
  const spots = slotsAround(chart, points[points.length - 1], Math.max(1, group.length));
  return { points, slots: assignSlots(points, spots, group), dest: spots[0] };
}

/** Jakaa ryhmälle omat paikat niin, että miekkamiehet tulevat eteen ja reitit risteävät vähän. */
function assignSlots(points: Vec[], spots: Vec[], group: Addressee[]): Map<number, Vec> {
  const slots = new Map<number, Vec>();
  const center = points[points.length - 1];
  let from: Vec;
  if (points.length > 1) from = points[points.length - 2];
  else {
    let x = 0, y = 0;
    for (const u of group) { x += u.x / group.length; y += u.y / group.length; }
    from = { x, y };
  }
  const len = dist(from, center);
  const dx = len > 0.5 ? (center.x - from.x) / len : 1, dy = len > 0.5 ? (center.y - from.y) / len : 0;
  const along = (v: Vec): number => v.x * dx + v.y * dy;
  const across = (v: Vec): number => v.y * dx - v.x * dy;
  const rest = spots.slice().sort((a, b) => along(b) - along(a) || across(a) - across(b));
  for (const pickKind of [(k: UnitKind) => k === 'swordsman', (k: UnitKind) => k === 'archer', (k: UnitKind) => k !== 'swordsman' && k !== 'archer']) {
    const units = group.filter((u) => pickKind(u.kind)).sort((a, b) => across(a) - across(b) || a.id - b.id);
    const mine = rest.splice(0, units.length).sort((a, b) => across(a) - across(b) || along(b) - along(a));
    units.forEach((u, i) => slots.set(u.id, mine[i] ?? center));
  }
  return slots;
}

/** Yksikkö saa käskyn. Vanhempi käsky ei kumoa uudempaa, ja asetukset seurataan liikekäskyistä erikseen. */
export function receiveOrder(w: World, u: Unit, order: Order): void {
  u.received.add(order.seq);
  if (order.stance !== undefined && order.seq > u.stanceSeq) { u.stance = order.stance; u.stanceSeq = order.seq; resetFight(u); }
  if (order.fight !== undefined && order.seq > u.fightSeq) { u.fight = order.fight; u.fightSeq = order.seq; resetFight(u); }
  if (order.kind === 'none' || order.seq <= u.orderSeq) return;

  u.orderSeq = order.seq;
  resetFight(u);
  u.blocked = false; u.blockedAhead = [];
  u.pauseUntil = 0;
  u.rejected.clear();
  u.active = null;
  u.post = vec(u);
  if (u.rooted) return;
  if (u.nav !== w.terrain) u.nav.set(order.chart);
  u.claimed = order.chart;
  u.navTile = -1;
  lookAround(w, u);
  if (order.kind === 'stop') return;

  const center = order.points[order.points.length - 1];
  const points = order.points.slice(0, -1).map(vec);
  points.push(vec(order.slots.get(u.id) ?? center));
  // Scout palaa aina lopuksi kotiin.
  const home = u.kind === 'scout' && dist(center, w.bases[u.team]) > BASE_RADIUS - 0.5;
  if (home) points.push(vec(homeSlot(w, u)));
  u.active = {
    seq: order.seq, kind: order.kind === 'attack' && isArmed(u.kind) ? 'attack' : 'move',
    points, leg: 0, strength: order.strength, center: vec(center), dest: vec(order.dest), home, onsite: false, targetId: order.targetId,
  };
}

const homeSlot = (w: World, u: Unit): Vec => w.scoutHomes[u.id % w.scoutHomes.length];

function resetFight(u: Unit): void {
  u.target = 0; u.engageFrom = null;
  u.goal = null; u.path = []; u.aim = null;
}
