// Griippiratsastajat (Noble; UUDET_JOUKOT.md, luku 10): tavallinen iskee työläisten kimppuun, vaikea ajaa myös viestinviejiä,
// tiedustelijoita ja viestikyyhkyjä. Hyökkäyksen aikana kotona ne puolustavat, katapultit ensin. Haavoittunut laskeutuu kotona lepäämään.
import { isMain, missingResearch } from '../sim/data';
import type { OwnView, UnitKind, Vec } from '../sim/types';
import { aaRisk, flightPath } from './air';
import { MINUTE, SECOND, centreOf, gap, least, middle } from './geo';
import { minute, order, unitCount, type Mind } from './mind';
import { flies, hitsAir } from './stats';

export interface Griffins { at: number; raid: { ids: number[]; at: number } | null; restUntil: number; raids: number; caught: number }
export const createGriffins = (): Griffins => ({ at: -1e9, raid: null, restUntil: 0, raids: 0, caught: 0 });

/** Kouluttaako Air complex nyt griippiratsastajan (vaatii petojen kesytyksen). */
export const griffinWanted = (m: Mind): boolean => missingResearch(m.v.research, 'griffinRider') === null && griffinDue(m);
/** Tarvitaanko griippejä. */
export function griffinDue(m: Mind): boolean {
  if (m.v.faction !== 'noble' || m.skill.griffins === 'never') return false;
  // Saarilla vaikea pitää yhden vähemmän: siellä Brute ei saa omaa ruutikärryään meren yli, ja griipit ratkaisisivat ottelut (docs/VAIHE6.md).
  const most = m.skill.griffins === 'couriers' ? (minute(m) < 18 ? 2 : 3) - (m.isles ? 1 : 0) : 2;
  return unitCount(m, 'griffinRider') < most;
}

export function runGriffins(m: Mind, g: Griffins): void {
  if (m.skill.griffins === 'never' || m.tick - g.at < SECOND) return;
  g.at = m.tick;
  const all = m.v.own.filter((u) => u.kind === 'griffinRider' && !u.thrall);
  if (g.raid && (m.tick - g.raid.at > 150 * SECOND * Math.max(1, m.mapSize / 96) || !all.some((u) => g.raid!.ids.includes(u.id)))) g.raid = null;
  const live = all.filter((u) => u.live && !u.aboard);
  if (live.length === 0) return;
  if (g.raid && m.tick - g.raid.at > 20 * SECOND && live.every((u) => gap(u, m.home) < 20)) { g.raid = null; g.restUntil = m.tick + 45 * SECOND; }
  const fit: OwnView[] = [];
  for (const u of live) if (!rest(m, u)) fit.push(u);
  const busy = new Set<number>();
  if (m.skill.griffins === 'couriers') for (const u of fit) if (snatch(m, g, u)) busy.add(u.id);
  const home = fit.filter((u) => !busy.has(u.id) && gap(u, m.home) < 30);
  if (home.length === 0) return;
  if (m.tick - m.alarm < 4 * SECOND) { protect(m, home); return; }
  if (!g.raid && m.tick >= g.restUntil && home.length >= 2) {
    const spot = workerSpot(m, home.length);
    if (spot) {
      order(m, home, 'attack', flightPath(m, middle(home), spot.at), { ...(spot.id ? { targetId: spot.id } : {}), stance: 'fireAtWill', returnHome: true });
      g.raid = { ids: home.map((u) => u.id), at: m.tick };
      g.raids++;
      return;
    }
    g.restUntil = m.tick + 3 * SECOND;
  }
  const post = { x: m.home.x + m.front.x * 4, y: m.home.y + m.front.y * 4 };
  order(m, home.filter((u) => u.state === 'idle' && gap(u, post) > 8 && !g.raid?.ids.includes(u.id)), 'move', [post]);
}

/** Haavoittunut lentää kotiin ja laskeutuu lepäämään: maassa se paranee nopeasti. Palauttaa, lepääkö se. */
function rest(m: Mind, u: OwnView): boolean {
  const health = u.hp / u.maxHp, home = gap(u, m.home) < 14, calm = m.tick - m.alarm > 5 * SECOND;
  if (!home) {
    if (health > 0.4) return false;
    if (u.state !== 'moving') order(m, [u], 'move', [m.home], { land: true });
    return true;
  }
  if (u.landed && health < 0.95 && calm) return true;
  if (health < 0.85 && calm) { if (u.state !== 'moving') m.game.command({ unitIds: [u.id], kind: 'none', points: [], land: true }); return true; }
  if (u.landed) m.game.command({ unitIds: [u.id], kind: 'none', points: [], land: false });
  return false;
}

/** Tiedon kantajat, joihin griippi osuu (sim/griffins.ts, snatches). Tiedustelukoneeseen ja tiedustelulaivaan se ei yllä. */
const PREY: ReadonlySet<UnitKind> = new Set<UnitKind>(['scout', 'messenger', 'pigeon']);
/** Vaikea: lähelle osuva viestinviejä, viestikyyhky tai tiedustelija kiinni, jos sen luona ei ole ampujia. */
function snatch(m: Mind, g: Griffins, u: OwnView): boolean {
  const prey = least(m.v.enemies.filter((e) => PREY.has(e.kind) && gap(e, u) < 15 && aaRisk(m, e) < 0.8), (e) => gap(e, u) - (e.kind === 'scout' ? 0 : 4));
  if (!prey) return false;
  if (u.state !== 'fighting' || m.tick % (2 * SECOND) < SECOND) { g.caught++; order(m, [u], 'attack', [{ x: prey.x, y: prey.y }], { targetId: prey.id, stance: 'fireAtWill', returnHome: true }); }
  return true;
}

/** Puolustus: katapultit ja muut koneet ensin, sitten lähin, joka ei ammu ilmaan. Muihin lentäviin griippi ei osu. */
function protect(m: Mind, us: OwnView[]): void {
  const at = middle(us), foes = m.v.enemies.filter((e) => !flies(e.kind) && gap(e, m.home) < 28);
  const f = least(foes, (e) => gap(e, at) - (e.kind === 'catapult' ? 15 : 0) + (hitsAir(e.kind) ? 2 : 0));
  if (f) order(m, us.filter((u) => u.state !== 'fighting'), 'attack', [{ x: f.x, y: f.y }], { targetId: f.id, stance: 'fireAtWill', returnHome: true });
}

/** Heikoimmin suojattu paikka, jossa on nähty vihollisen työläisiä. Ilman tietoa kelpaa kaivos vihollisen päärakennuksen luona. */
export function workerSpot(m: Mind, riders: number): { at: Vec; id: number } | null {
  let best: { at: Vec; id: number } | null = null, score = 0;
  const consider = (at: Vec, id: number, worth: number): void => {
    const risk = aaRisk(m, at);
    if (risk > riders * 0.5) return;
    const s = worth - risk * 4 - gap(at, m.home) * 0.02;
    if (s > score) { best = { at: { x: at.x, y: at.y }, id }; score = s; }
  };
  const workers = [...m.foes.values()].filter((f) => f.kind === 'worker' && m.tick - f.tick < 3 * MINUTE);
  for (const f of workers) consider(f, f.id, 3 + workers.filter((o) => gap(o, f) < 5).length);
  for (const b of m.foeBuildings.values()) {
    if (!isMain(b.kind)) continue;
    const mine = least(m.v.mines.map((o) => centreOf({ x: o.x, y: o.y, size: o.size ?? 2 })), (o) => gap(o, centreOf(b)));
    if (mine && gap(mine, centreOf(b)) < 12) consider(mine, 0, 3.5);
  }
  return best;
}
