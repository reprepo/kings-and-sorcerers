// Automaattikorjaus (UUDET_JOUKOT.md, luku 6): työläinen ja kuningas korjaavat itse lähellä olevat omat rakennukset ja koneet.
// Keruu jää odottamaan ja joutilas palaa paikalleen. Pelaajan käskyt ja rakentaminen menevät aina edelle.
import { canRepair, canRepairMachine, isDamaged, isMachineDamaged } from './buildings';
import { AUTO_REPAIR } from './data';
import { beingDismantled } from './dismantle';
import { halt } from './movement';
import { findPath, walkable } from './path';
import { centreOf, rectDist } from './places';
import { TPS, type Vec } from './types';
import { CALM_TICKS, beginBuild, endAutoRepair, repairReach, threat } from './workers';
import { devRule, dist, vec, type BuildJob, type Building, type Unit, type World } from './world';

const EVERY = 10;             // näin monen askeleen välein etsitään kohdetta ja katsotaan, onko turvallista
const SKIP = 20 * TPS;        // kohteeseen, jonka luo ei päässyt, yritetään uudestaan aikaisintaan näin pian
const DETOUR = 2.5;           // reitti saa olla enintään näin monta kertaa kantaman pituinen

type Target = { b: Building; t?: undefined } | { t: Unit; b?: undefined };
const placeOf = (x: Target): Vec => (x.b ? centreOf(x.b) : x.t);
/** Avain kartassa rejected: rakennus on negatiivinen kuten partiokorjauksessa. */
const keyOf = (x: Target): number => (x.b ? -x.b.id : x.t.id);

/** Joka askel yksikölle, jolla tila on päällä tai itse aloitettu korjaus kesken. */
export function autoRepair(w: World, u: Unit): void {
  const job = u.build?.auto ? u.build : null;
  if (job && (!u.autocast.repair || u.active || u.followId !== 0)) { endAutoRepair(u); return; }
  if ((w.tick + u.id) % EVERY !== 0) return;
  if (job) {
    const x = targetOf(w, job);
    if (x?.t && rangeTo(u, x) > reachOf(u)) endAutoRepair(u); // lähti pois: perään ei juosta
    else if (x && danger(w, u, x)) { endAutoRepair(u); u.repairAt = w.tick + CALM_TICKS; }
    return;
  }
  if (w.tick < u.repairAt || !free(u)) return;
  const x = pick(w, u);
  if (!x) return;
  if (danger(w, u, x)) { u.repairAt = w.tick + CALM_TICKS; return; }
  if (!reachable(u, x)) { u.rejected.set(keyOf(x), w.tick + SKIP); return; }
  start(w, u, x);
}

const reachOf = (u: Unit): number => (u.kind === 'commander' ? AUTO_REPAIR.kingReach : AUTO_REPAIR.reach);
const rangeTo = (from: Vec, x: Target): number => (x.b ? rectDist(from, x.b) : dist(from, x.t));

/** Joutilas tai keräämässä: mikään käsky, matka tai jono ei ole kesken. */
const free = (u: Unit): boolean =>
  !u.build && !u.active && u.followId === 0 && u.queue.length === 0 && (u.current === null || u.current.kind === 'gather') && (u.area === null || u.area.kind === 'gather');

function targetOf(w: World, job: BuildJob): Target | null {
  if (job.unitId !== undefined) { const t = w.byId.get(job.unitId); return t ? { t } : null; }
  const b = w.buildings.find((o) => o.id === job.id);
  return b ? { b } : null;
}

/** Lähin vaurioitunut oma rakennus tai paikallaan oleva oma kone, jolla ei ole vielä tarpeeksi korjaajia. */
function pick(w: World, u: Unit): Target | null {
  const p = w.players[u.owner], dev = devRule(w, 'free', u.owner), reach = reachOf(u);
  if (!dev && (p.gold < AUTO_REPAIR.reserve || p.wood < AUTO_REPAIR.reserve)) return null;
  const from = u.gather ? u : u.post; // joutilas ei ajelehdi korjaus kerrallaan kauemmas paikaltaan
  const found: { x: Target; d: number }[] = [];
  const consider = (x: Target): void => {
    if (rangeTo(from, x) <= reach && (u.rejected.get(keyOf(x)) ?? 0) <= w.tick) found.push({ x, d: rangeTo(u, x) });
  };
  for (const b of w.buildings) if (b.owner === u.owner && isDamaged(b) && canRepair(p, b.kind, dev) && !beingDismantled(w, b)) consider({ b }); // purettavaa ei korjata itsestään
  for (const t of w.units) if (t.owner === u.owner && isMachineDamaged(w, t) && !t.active && !t.goal && canRepairMachine(p, t.kind, p.faction, dev)) consider({ t });
  if (found.length === 0) return null;
  found.sort((a, b) => a.d - b.d || keyOf(a.x) - keyOf(b.x));
  return found.find(({ x }) => crewOf(w, x) < AUTO_REPAIR.crew)?.x ?? null;
}

const crewOf = (w: World, x: Target): number =>
  w.units.reduce((n, o) => n + (!o.dead && o.build?.repair && (x.b ? o.build.unitId === undefined && o.build.id === x.b.id : o.build.unitId === x.t.id) ? 1 : 0), 0);

/** Työläinen odottaa, kun kohteen luona näkyy aseistettuja vihollisia. Kuningas odottaa, kun niitä näkyy missään tukikohtansa lähellä. */
function danger(w: World, u: Unit, x: Target): boolean {
  if (u.kind !== 'commander') return threat(w, u, vec(placeOf(x)), AUTO_REPAIR.danger);
  const near = (at: Vec): boolean => threat(w, u, at, AUTO_REPAIR.kingDanger);
  return near(vec(u)) || near(vec(placeOf(x))) || w.buildings.some((b) => b.owner === u.owner && rectDist(u, b) <= AUTO_REPAIR.kingBase && near(centreOf(b)));
}

/** Pääseekö kohteen viereen ilman pitkää kiertoa, esimerkiksi joen toiselle puolelle. */
function reachable(u: Unit, x: Target): boolean {
  const N = Math.round(Math.sqrt(u.nav.length)), touch = x.b ? 1.5 : repairReach(x.t.kind), at = placeOf(x);
  let last: Vec = u, length = 0;
  if (rangeTo(u, x) <= touch) return true;
  for (const i of findPath(u.nav, u, at)) {
    const to = { x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 };
    if (!walkable(u.nav, i % N, Math.floor(i / N))) break;
    length += dist(last, to); last = to;
    if (rangeTo(to, x) <= touch) return length <= reachOf(u) * DETOUR;
  }
  return false;
}

function start(w: World, u: Unit, x: Target): void {
  const job: BuildJob = x.b
    ? beginBuild(w, u, { id: x.b.id, kind: x.b.kind, x: x.b.x, y: x.b.y }, undefined)!
    : { id: 0, kind: 'main', x: 0, y: 0, since: 0, tiles: null, dodged: false, unitId: x.t.id };
  halt(u);
  u.build = { ...job, repair: true, auto: true };
  u.spot = null; u.misses = 0; u.worked = 0; u.restUntil = 0;
}
