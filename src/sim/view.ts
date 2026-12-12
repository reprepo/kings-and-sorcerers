// Rakentaa pelaajalle näytettävän näkymän. Lukee VAIN pelaajan tietoa (belief), ei koskaan totuutta.
import type { Belief } from './belief';
import type { GameView, OwnView, Vec } from './types';
import { centreOf } from './places';
import { queueOf, stopOf } from './routes';
import { STATS } from './units';
import { dist, type Order } from './world';

/** start = aloituspaikka, jota näytetään tukikohtana, kunnes päärakennus on valmis. */
export function buildView(b: Belief, tick: number, result: GameView['result'], start: Vec, commander: Vec): GameView {
  let base = start, nearest = Infinity;
  for (const o of b.buildings) {
    if (o.kind !== 'main' || o.progress < 1) continue;
    const d = dist(centreOf(o), commander);
    if (d < nearest) { nearest = d; base = centreOf(o); }
  }
  const awaiting = new Set<number>();
  for (const p of b.pending) for (const id of p.unitIds) awaiting.add(id);
  const own: OwnView[] = [];
  for (const g of b.ghosts.values()) {
    own.push({
      id: g.id, kind: g.kind, x: g.x, y: g.y, px: g.px, py: g.py,
      hp: Math.ceil(g.hp), maxHp: STATS[g.kind].hp, state: g.state, stance: g.stance, fight: g.fight, returnHome: g.returnHome,
      job: g.job, carrying: g.carrying,
      queue: queueOf(b, g).map((s) => ({ ...stopOf(s), ...(s.site ? { building: s.site.kind } : {}) })),
      live: g.live, seenAt: g.seenAt, missing: g.missing, awaiting: awaiting.has(g.id),
    });
  }
  return {
    tick, result, base: { x: base.x, y: base.y }, resources: { ...b.resources },
    buildings: b.buildings.map((o) => ({ ...o, queue: o.queue.map((q) => ({ ...q })) })), commander: { x: commander.x, y: commander.y },
    chart: b.chart, chartVersion: b.chartVersion,
    lights: b.lights.map((l) => ({ ...l })), liveTerrain: b.liveTerrain, liveTerrainVersion: b.liveTerrainVersion,
    own, enemies: b.enemies.map((e) => ({ ...e })),
    pending: b.pending.map((p) => ({
      seq: p.order.seq, kind: p.order.kind, from: { ...p.from }, points: pendingPoints(p.order), unitIds: p.unitIds.slice(),
    })),
    routes: b.routes.slice(),
    log: b.log.slice(), hits: b.hits.slice(),
  };
}

/** Samat pisteet kuin käskyssä: rakennuksesta vasen yläruutu. */
function pendingPoints(o: Order): Vec[] {
  const s = o.kind === 'none' || o.kind === 'stop' ? undefined : o.steps[0];
  if (!s || s.kind === 'assist') return [];
  return s.kind === 'build' && s.site ? [{ x: s.site.x, y: s.site.y }] : s.points.map((p) => ({ ...p }));
}
