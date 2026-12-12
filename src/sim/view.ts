// Rakentaa pelaajalle näytettävän näkymän. Lukee VAIN pelaajan tietoa (belief), ei koskaan totuutta.
import type { Belief } from './belief';
import type { GameView, OwnView, Vec } from './types';
import { STATS } from './units';

export function buildView(b: Belief, tick: number, result: GameView['result'], base: Vec, commander: Vec): GameView {
  const awaiting = new Set<number>();
  for (const p of b.pending) for (const id of p.unitIds) awaiting.add(id);
  const own: OwnView[] = [];
  for (const g of b.ghosts.values()) {
    own.push({
      id: g.id, kind: g.kind, x: g.x, y: g.y, px: g.px, py: g.py,
      hp: Math.ceil(g.hp), maxHp: STATS[g.kind].hp, state: g.state, stance: g.stance, fight: g.fight,
      live: g.live, seenAt: g.seenAt, missing: g.missing, awaiting: awaiting.has(g.id),
    });
  }
  return {
    tick, result, base: { x: base.x, y: base.y }, commander: { x: commander.x, y: commander.y },
    chart: b.chart, chartVersion: b.chartVersion,
    lights: b.lights.map((l) => ({ ...l })), liveTerrain: b.liveTerrain, liveTerrainVersion: b.liveTerrainVersion,
    own, enemies: b.enemies.map((e) => ({ ...e })),
    pending: b.pending.map((p) => ({
      seq: p.order.seq, kind: p.order.kind, from: { ...p.from }, points: p.order.points.map((q) => ({ ...q })), unitIds: p.unitIds.slice(),
    })),
    routes: b.routes.slice(),
    log: b.log.slice(), hits: b.hits.slice(),
  };
}
