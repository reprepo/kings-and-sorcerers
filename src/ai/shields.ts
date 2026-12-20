// Kilpimuuri (UUDET_JOUKOT.md, luku 10): tavallinen ja vaikea nostavat sen, kun nuolia on odotettavissa ja takana on suojattavia.
// Muurissa kuljetaan puolella nopeudella, joten se lasketaan, kun ampujia ei enää näy. Helppo ei käytä kilpimuuria.
import type { OwnView } from '../sim/types';
import { SECOND, centreOf, gap } from './geo';
import type { Mind } from './mind';
import { shootsArrows } from './stats';

export interface Shields { at: number; calm: Map<number, number> } // calm = milloin kilpimiehen luona viimeksi oli ampujia
export const createShields = (): Shields => ({ at: -1e9, calm: new Map() });

const ARROWS = 8; // jousimiehen kantama 5,5 ja matka, jonka muurissa ehtii kulkea

/** Ampuuko joku kilpimiehen luo: nähty jousimies tai kentauri, archer tower tai castle. */
function underArrows(m: Mind, u: OwnView): boolean {
  for (const f of m.foes.values()) if (shootsArrows(f.kind) && m.tick - f.tick <= 2 * SECOND && gap(f, u) < ARROWS) return true;
  for (const b of m.foeBuildings.values()) if ((b.kind === 'archerTower' || b.kind === 'castle') && b.ready && gap(centreOf(b), u) < 9) return true;
  return false;
}

export function runShields(m: Mind, s: Shields): void {
  if (m.skill.footmen === 'rare' || m.tick - s.at < SECOND) return;
  s.at = m.tick;
  const up: number[] = [], down: number[] = [];
  for (const u of m.soldiers) {
    if (u.kind !== 'shieldBearer' || !u.live) continue;
    if (underArrows(m, u)) s.calm.set(u.id, m.tick);
    const want = m.tick - (s.calm.get(u.id) ?? -1e9) < 3 * SECOND && m.v.own.some((o) => o !== u && o.live && !o.aboard && o.kind !== 'shieldBearer' && gap(o, u) < 5);
    if (want !== (u.shieldWall === true)) (want ? up : down).push(u.id);
  }
  if (up.length > 0) m.game.command({ unitIds: up, kind: 'none', points: [], shieldWall: true });
  if (down.length > 0) m.game.command({ unitIds: down, kind: 'none', points: [], shieldWall: false });
  for (const id of s.calm.keys()) if (!m.soldiers.some((u) => u.id === id)) s.calm.delete(id);
}
