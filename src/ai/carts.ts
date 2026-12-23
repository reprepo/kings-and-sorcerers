// Ruutikärryt (Brute; UUDET_JOUKOT.md, luku 10): tavallinen räjäyttää niillä muureja, portteja ja torneja, vaikea jättää niitä myös
// ansoiksi vihollisen reitille ja ajaa niitä kotona hyökkääjien tihentymään. Kärry kulkee armeijan mukana käytöstilassa
// "älä hyökkää", jottei se räjähdä ensimmäiseen vastaantulijaan.
import { FORTS, POWDER_CART, missingResearch } from '../sim/data';
import { T, type OwnView, type Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, explore, gap, least, openNear, pointOf, toward, trace } from './geo';
import { foeSite, foesNear, isGone, minute, order, unitCount, type FoeBuilding, type Mind } from './mind';
import { flies } from './stats';
import { vanguard, type War } from './war';

export interface Carts { at: number; traps: Map<number, Vec>; blown: number; lookAt: number } // traps = ansaksi lähetetyt ja niiden paikat, blown = käskettyjä räjäytyksiä
export const createCarts = (): Carts => ({ at: -1e9, traps: new Map(), blown: 0, lookAt: -1e9 });

const isFort = (b: FoeBuilding): boolean => b.ready && FORTS.has(b.kind) && b.kind !== 'scoutTower';
const trapGoal = (m: Mind): number => (m.skill.carts !== 'traps' || minute(m) < 10 ? 0 : minute(m) < 18 ? 1 : 2);
const trapped = (m: Mind): number => m.v.own.filter((u) => u.kind === 'powderCart' && u.trap && !isGone(m, u)).length;

/** Kouluttaako työpaja nyt ruutikärryn (vaatii räjähteet). */
export const cartWanted = (m: Mind): boolean => missingResearch(m.v.research, 'powderCart') === null && cartDue(m);
/** Tarvitaanko ruutikärryjä: kaksi tai kolme tunnettuja linnoitteita vastaan ja vaikealla ansat päälle. */
export function cartDue(m: Mind): boolean {
  if (m.v.faction !== 'brute' || m.skill.carts === 'never') return false;
  if (m.isles) return m.skill.carts === 'traps' && minute(m) > 12 && unitCount(m, 'powderCart') < 1; // meren yli kärry ei pääse: vain kodin puolustukseen
  const forts = [...m.foeBuildings.values()].filter(isFort), walls = forts.filter((b) => b.kind === 'wall' || b.kind === 'gate').length;
  const breach = walls > 2 ? 3 : forts.length > 0 ? 2 : 0;
  return unitCount(m, 'powderCart') < breach + trapGoal(m);
}

export function runCarts(m: Mind, c: Carts, w: War): void {
  if (m.skill.carts === 'never' || m.tick - c.at < SECOND) return;
  c.at = m.tick;
  for (const id of c.traps.keys()) if (!m.v.own.some((u) => u.id === id && !isGone(m, u))) c.traps.delete(id);
  const free = m.v.own.filter((u) => u.kind === 'powderCart' && u.live && !u.thrall && !u.aboard && !c.traps.has(u.id));
  if (free.length === 0) return;
  const front = vanguard(m, w), army = front && !w.sea?.parted(m, m.home, front.at) ? front : null, left: OwnView[] = [];
  for (const u of free) {
    if (army && gap(u, army.at) < 16 && blowFort(m, c, u, army.at)) continue;
    if (m.skill.carts === 'traps' && m.tick - m.alarm < 3 * SECOND && blowCrowd(m, c, u)) continue;
    left.push(u);
  }
  if (m.tick - m.alarm > 20 * SECOND && trapped(m) < trapGoal(m) && left.length > 0 && m.tick - c.lookAt > 8 * SECOND) { // reittihaku koko kartalla: harvoin
    c.lookAt = m.tick;
    const spot = trapSpot(m, c), u = left.find((o) => o.state === 'idle' && gap(o, m.home) < 30);
    if (spot && u) {
      c.traps.set(u.id, spot);
      left.splice(left.indexOf(u), 1);
      order(m, [u], 'move', [spot], { trap: true, stance: 'dontAttack', returnHome: false });
    }
  }
  // Muut kulkevat armeijan takana tai odottavat kotona.
  const going = army !== null && w.phase !== 'back', post = going ? toward(army.at, army.ahead, -3) : { x: m.home.x + m.front.x * 3, y: m.home.y + m.front.y * 3 };
  order(m, left.filter((u) => gap(u, post) > 4 && (!going || gap(u, army.at) < 40) && (u.state === 'idle' || going)), 'move', [post], { stance: 'dontAttack', returnHome: false });
}

/** Lähin linnoite, jonka armeija kohtaa: torni tai tietä tukkiva muuri. Yksi kärry riittää muuriin, ja torniin lähtee yksi kerrallaan. */
function blowFort(m: Mind, c: Carts, u: OwnView, at: Vec): boolean {
  const fort = least([...m.foeBuildings.values()].filter((b) => isFort(b) && gap(centreOf(b), at) < 14), (b) => gap(centreOf(b), u) + (b.kind === 'wall' ? 6 : b.kind === 'gate' ? 3 : 0));
  if (!fort) return false;
  if (u.state !== 'idle' && u.queue.length === 0 && m.tick % (4 * SECOND) >= SECOND) return true; // jo matkalla
  c.blown++;
  order(m, [u], 'attack', [centreOf(fort)], { targetId: fort.id, stance: 'dontAttack', returnHome: false });
  return true;
}

/** Kotona (vaikea): kärry ajaa vihollisten tihentymään, jos siinä on tarpeeksi vihollisia eikä omia. */
function blowCrowd(m: Mind, c: Carts, u: OwnView): boolean {
  const near = foesNear(m, u, 11, SECOND).filter((f) => !flies(f.kind) && f.seen);
  const size = (f: Vec): number => near.filter((o) => gap(o, f) <= POWDER_CART.radius).length;
  const f = least(near, (o) => -size(o));
  if (!f || size(f) < 3 || m.v.own.filter((o) => o.live && !flies(o.kind) && o !== u && gap(o, f) < POWDER_CART.radius).length > 1) return false;
  c.blown++;
  order(m, [u], 'attack', [{ x: f.x, y: f.y }], { targetId: f.id, stance: 'fireAtWill', returnHome: true });
  return true;
}

/** Ansan paikka vihollisen reitillä: oman rannan puolella heti viimeisen sillan jälkeen, tai noin 15 ruudun päässä kotoa. Reitti tiedetään vain, kun tukikohta tiedetään. */
function trapSpot(m: Mind, c: Carts): Vec | null {
  const base = foeSite(m);
  if (!base) return null;
  const tiles = trace(explore(m.walk, base, null), openNear(m.walk, m.home));
  if (tiles.length < 30) return null;
  let last = -1;
  tiles.forEach((t, i) => { if (m.land[t] === T.BRIDGE) last = i; });
  const picks = [last >= 0 && last + 3 < tiles.length - 14 ? last + 3 : tiles.length - 16, tiles.length - 22];
  for (const i of picks) {
    const p = pointOf(tiles[i], m.mapSize);
    if (m.land[tiles[i]] === T.GRASS && gap(p, m.home) < 45 && foesNear(m, p, 12, MINUTE).length === 0 && ![...c.traps.values()].some((q) => gap(p, q) < 4)) return p;
  }
  return null;
}
