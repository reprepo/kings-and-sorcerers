// Kilpimies (UUDET_JOUKOT.md, luku 2): kilpimuurin suoja nuolilta, lähitaisteluiskun torjunta ja siitä seuraava tainnutus.
import { PARRY, SHIELD_WALL } from './data';
import { TPS, type UnitKind, type Vec } from './types';
import { layerOf, type Weapon } from './units';
import type { Unit, World } from './world';

const TOUGH: ReadonlySet<UnitKind> = new Set(['commander', 'minicommander', 'giant']);

/** Tainnutettu ei liiku, lyö, ammu, loitsi, väistä eikä torju. Käskyt jäävät odottamaan, ja ase lataa vasta tainnutuksen jälkeen (sim.ts). */
export const stunned = (w: World, u: Unit): boolean => w.tick < u.stunUntil;

/** Tainnuttaa yksikön. Jo tainnutettuun ei vaikuta: palauttaa silloin false. */
export function stun(w: World, u: Unit, seconds: number): boolean {
  if (u.dead || stunned(w, u)) return false;
  u.stunUntil = w.tick + Math.round(seconds * TPS);
  u.vx = 0; u.vy = 0;
  return true;
}

/** Tainnuttaa vähintään seconds sekunniksi: pidempi aiempi tainnutus jää voimaan, lyhyempi pitenee. */
export function stunAtLeast(w: World, u: Unit, seconds: number): void {
  if (u.dead) return;
  u.stunUntil = Math.max(u.stunUntil, w.tick + Math.round(seconds * TPS));
  u.vx = 0; u.vy = 0;
}

/** Torjuuko kilpimies vihollisen lähitaisteluiskun. Torjuttu isku ei tee vahinkoa, ja lyöjä on hetken tainnutettu. Toimii ilman kilpimuuriakin. */
export function parry(w: World, t: Unit, weapon: Weapon, attacker: number): boolean {
  if (t.kind !== 'shieldBearer' || weapon.look !== 'melee' || w.tick < t.parryAt || stunned(w, t)) return false;
  const by = w.byId.get(attacker);
  if (!by || by.team === t.team) return false;
  t.parryAt = w.tick + PARRY.every * TPS;
  stun(w, by, TOUGH.has(by.kind) ? PARRY.toughStun : PARRY.stun);
  return true;
}

/** Osuus nuolen vahingosta, joka pääsee läpi. Suoja: oman puolen kilpimuuri on ampujan ja kohteen välissä enintään 2 ruudun päässä kohteesta.
 *  Kilpimies ei suojaa itseään, eivätkä suojat kasaudu. Lentävää tai soutavaa kilpi ei peitä. */
export function arrowShare(w: World, from: Vec, t: Unit): number {
  const dx = from.x - t.x, dy = from.y - t.y, len = Math.sqrt(dx * dx + dy * dy), { reach, width } = SHIELD_WALL;
  if (len < 1e-6 || layerOf(t) !== 'ground') return 1;
  for (const s of w.units) {
    if (!s.shieldWall || s === t || s.team !== t.team || s.dead || s.aboard !== 0) continue;
    const sx = s.x - t.x, sy = s.y - t.y;
    if (sx * sx + sy * sy > reach * reach) continue;
    const along = (sx * dx + sy * dy) / len;
    if (along > 0 && along < len && Math.abs(sx * dy - sy * dx) <= width * len && !stunned(w, s)) return SHIELD_WALL.arrows;
  }
  return 1;
}

/** Näkymän kentät, jotka kertovat kilpimuurista ja tainnutuksesta niille, jotka näkevät yksikön. */
const PLAIN: { shieldWall?: true; stunned?: true } = {};
export const poseOf = (w: World, u: Unit, known = u): typeof PLAIN => // known = hallitun omistajan käsitys (liittolaisen näkymä)
  (known.shieldWall || stunned(w, u) ? { ...(known.shieldWall ? { shieldWall: true as const } : {}), ...(stunned(w, u) ? { stunned: true as const } : {}) } : PLAIN);
