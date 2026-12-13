// Rakentaa pelaajalle näytettävän näkymän. Lukee pelaajan tietoa (belief) ja maailmasta vain sen, mikä tiedetään aina:
// ajan, factionit, ottelun tuloksen, omat kehitystasot, aloituspaikan ja oman kuninkaan paikan.
import type { Belief } from './belief';
import { isMain } from './data';
import { editionOf } from './deceit';
import type { GameView, OwnView, Team, Vec } from './types';
import { centreOf } from './places';
import { queueOf, stopOf } from './routes';
import { alliesOf, dist, maxHpOf, resultFor, rivalsOf, type Order, type Trail, type World } from './world';

export function buildView(w: World, b: Belief, spectating = false): GameView {
  const me = w.players[b.me], commander = me.king;
  let base = me.base, nearest = Infinity; // aloituspaikka, kunnes päärakennus on valmis
  for (const o of b.buildings) {
    if (!isMain(o.kind) || o.progress < 1) continue;
    const d = dist(centreOf(o), commander);
    if (d < nearest) { nearest = d; base = centreOf(o); }
  }
  const awaiting = new Set<number>();
  for (const p of b.pending) for (const id of p.unitIds) awaiting.add(id);
  const own: OwnView[] = [];
  for (const g of b.ghosts.values()) {
    const held = g.thrall ? w.byId.get(g.id) : undefined; // hallitusta isäntä tietää aina kaiken
    own.push({
      id: g.id, kind: g.kind, x: g.x, y: g.y, px: g.px, py: g.py,
      hp: Math.ceil(g.hp), maxHp: maxHpOf(w, { owner: held?.owner ?? b.me, kind: g.kind }), state: g.state, stance: g.stance, fight: g.fight, returnHome: g.returnHome,
      job: g.job, carrying: g.carrying,
      queue: queueOf(b, g).map((s) => ({ ...stopOf(s), ...(s.site ? { building: s.site.kind } : {}) })),
      burrowed: g.burrowed, mana: g.kind === 'sorcerer' ? g.mana : null, hidden: w.tick < g.cloakUntil ? 'cloak' : w.tick < g.veilUntil ? 'veil' : null, looks: g.looks,
      thrall: held?.thrall ? { until: held.thrall.until, edit: editionOf(w, held) } : null, live: g.live, seenAt: g.seenAt, missing: g.missing, awaiting: awaiting.has(g.id),
    });
  }
  const mate = alliesOf(w, b.me)[0] ?? null;
  const ally = mate ? { id: mate.id, faction: mate.faction, kingAlive: !mate.king.dead, linked: b.allyLinked && !mate.king.dead } : null;
  return {
    tick: w.tick, result: resultFor(w, me.team), base: { x: base.x, y: base.y }, faction: me.faction, enemyFaction: rivalsOf(w, me.team)[0].faction,
    resources: { ...b.resources }, upgrades: { ...me.upgrades },
    buildings: b.buildings.map((o) => ({ ...o, queue: o.queue.map((q) => ({ ...q })) })),
    mines: b.mines.map((m) => ({ ...m })),
    commander: { x: commander.x, y: commander.y },
    commandAreas: b.areas.map((a) => ({ ...a })),
    chart: b.chart, chartVersion: b.chartVersion,
    lights: b.lights.map(({ x, y, px, py, r }) => ({ x, y, px, py, r })), liveTerrain: b.liveTerrain, liveTerrainVersion: b.liveTerrainVersion,
    own, ally,
    allyUnits: b.allyUnits.map((a) => ({ ...a })),
    allyBuildings: b.allyBuildings.map((a) => ({ ...a })),
    spectating,
    enemies: b.enemies.map((e) => ({ ...e })),
    enemyBuildings: b.enemyBuildings.map((e) => ({ ...e })), trails: b.trails.map((t) => ({ x: t.x, y: t.y, tick: t.tick, team: trailSide(w, me.team, t) })),
    pending: b.pending.map((p) => ({
      seq: p.seq, kind: p.order.kind, from: { ...p.from }, points: pendingPoints(p.order), unitIds: p.unitIds.slice(),
    })),
    routes: b.routes.slice(),
    log: b.log.slice(), hits: b.hits.slice(),
  };
}

/** Kenen puolella omistaja on katsojan kannalta: 0 = katsojan, 1 = vastapuolen. */
export const sideOf = (viewer: Team, o: { team: Team }): Team => (o.team === viewer ? 0 : 1);

/** Hallitun M.O.L.E:n kohouma näyttää omalta sekä omistajalle että isännälle. */
const trailSide = (w: World, viewer: Team, t: Trail): Team => (w.players[t.owner].team === viewer ? 0 : sideOf(viewer, t));

/** Samat pisteet kuin käskyssä: rakennuksesta vasen yläruutu. */
function pendingPoints(o: Order): Vec[] {
  const s = o.kind === 'none' || o.kind === 'stop' ? undefined : o.steps[0];
  if (!s || s.kind === 'assist' || s.kind === 'repair' || s.kind === 'cast') return [];
  return s.kind === 'build' && s.site ? (s.tiles ?? [s.site]).map((p) => ({ x: p.x, y: p.y })) : s.points.map((p) => ({ ...p }));
}
