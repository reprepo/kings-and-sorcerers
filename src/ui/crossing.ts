// Esikatselun viiva, kun käsky kutsuu lautan: kävely noutorantaan, lauttamatka ja kävely perille. Puhdas logiikka, ei DOMia.
// Lautan valinta ja rannat tulevat samasta suunnittelusta kuin itse käskyssä (sim/ferry.ts, planFerry), ja lähtötietoina ovat vain pelaajan
// oma kartta ja omat joukot. Jos lauttaa ei saa, viiva päättyy oman saaren rantaan, vaikka saarten välissä olisi tutkimatonta.
import { isCarrier } from '../sim/data';
import { ferryDrop, landingAt, planFerry, sameShore, type Carrier, type FerryPlan, type Fields, type Rider } from '../sim/ferry';
import { isSea } from '../sim/regions';
import { mapSizeOf, T, type GameView, type OwnView, type Vec } from '../sim/types';
import { STATS } from '../sim/units';
import { isLeader, type StepIntent } from './logic';
import { stepPlace, takesFerry } from './queue';

/** Viivan osa. sea = lauttamatka: joukot ovat kuljetuksen kyydissä. */
export interface RoutePart { path: Vec[]; sea: boolean }
/** Pelaajan tiedot. map = pelaajan tuntema maasto, planner = sen lauttasuunnitelmat, route = Game.planRoute. */
export interface CrossingView {
  own: readonly OwnView[]; routes: GameView['routes']; map: Uint8Array; planner: FerryPlanner;
  route(unitIds: number[], points: Vec[], from?: Vec): Vec[];
}

const HOLD = 150;       // ms: näin kauan suunnitelma kelpaa vähintään
const SHARE = 10;       // ja näin monta kertaa oman laskentansa ajan: laskenta vie enintään noin kymmenesosan ajasta
/**
 * Lautan suunnittelu hiiren liikkuessa. Yksi suunnitelma maksaa isolla kartalla kymmeniä millisekunteja ja monella laivalla vielä enemmän,
 * joten uusi lasketaan vasta, kun edellinen on kelvannut hetken: sillä välin samalla saarella kelpaavat edellisen rannat, ja vain viivan loppu seuraa hiirtä. Kuuluu yhdelle kartalle.
 */
export class FerryPlanner {
  stale = false; // viimeisin viiva käytti edellisen suunnitelman rantoja: se pitää laskea kohta uudestaan
  private fields: Fields = new Map();
  private plans = new Map<string, FerryPlan | null>();
  private coasts: Vec[][] = []; // saarten tunnetut rannat: koko karttaa ei käydä läpi joka kerta, kun hiiri liikkuu
  private recent: { who: string; to: Vec; plan: FerryPlan; until: number } | null = null;
  /** before = edellisen kartan suunnittelija: tutkimattoman paljastuminen matkan varrella ei laske rantoja uudestaan joka kerta. */
  constructor(readonly map: Uint8Array, private now: () => number = () => performance.now(), before?: FerryPlanner) { this.recent = before?.recent ?? null; }

  plan(to: Vec, riders: readonly Rider[], carriers: readonly Carrier[]): FerryPlan | null {
    const place = (u: Rider): string => `${u.id}@${Math.floor(u.x)},${Math.floor(u.y)}`;
    const who = `${riders.map(place).join()}|${carriers.map((c) => place(c) + (c.own ? 'o' : '') + (c.picked ? 'p' : '')).join()}`, key = `${who}>${to.x},${to.y}`;
    const known = this.plans.get(key), old = this.recent;
    if (known !== undefined) return known;
    if (old?.who === who && this.now() < old.until && sameShore(this.map, old.to, to)) { this.stale = true; return old.plan; }
    const start = this.now(), plan = planFerry(this.map, to, riders, carriers, this.fields), end = this.now();
    if (this.plans.size > 60) this.plans.clear();
    this.plans.set(key, plan);
    if (plan) this.recent = { who, to: spot(to), plan, until: end + Math.max(HOLD, (end - start) * SHARE) };
    return plan;
  }

  /** Kohdetta to lähin tunnettu rantaruutu sillä saarella, jolla from on. */
  coastToward(from: Vec, to: Vec): Vec | null {
    let coast = this.coasts.find((c) => sameShore(this.map, c[0]!, from));
    if (!coast) { coast = coastOf(this.map, from); if (coast.length > 0) this.coasts.push(coast); }
    return coast.reduce<Vec | null>((best, p) => (best && gap(best, to) <= gap(p, to) ? best : p), null);
  }
}

const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const spot = (u: Vec): Vec => ({ x: u.x, y: u.y });

/** Valitun lautan käsky maalle koskee sen kyydissä olevia. Käsin lastattu kuljetus tottelee itse. */
export const withRiders = (units: readonly OwnView[], own: readonly OwnView[]): OwnView[] => {
  const full = new Set(units.filter((u) => Array.isArray(u.lift) && u.cargo?.length).map((u) => u.id));
  return full.size ? [...units.filter((u) => !full.has(u.id) && !full.has(u.aboard ?? 0)), ...own.filter((u) => full.has(u.aboard ?? 0))] : [...units];
};

const groundAt = (map: Uint8Array, p: Vec): number => map[Math.floor(p.y) * mapSizeOf(map) + Math.floor(p.x)] ?? T.UNKNOWN;

/**
 * Polku siihen asti, missä se jättää lähtösaarensa. Tutkimaton lasketaan saaren jatkeeksi (sameShore), joten polku voi lähteä saarelta
 * sen kautta: silloin se katkeaa viimeiseen tunnettuun kohtaan, ja dark = true.
 */
function untilShore(map: Uint8Array, path: readonly Vec[]): { path: Vec[]; dark: boolean } {
  const out = path.slice(0, 1);
  let known = out.slice(), dark = false; // known = polku viimeiseen tunnettuun kohtaan
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, n = Math.max(1, Math.ceil(gap(a, b) * 2));
    for (let k = 1; k <= n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
      if (!sameShore(map, path[0]!, p)) return { path: known, dark };
      dark = groundAt(map, p) === T.UNKNOWN;
      if (!dark) known = [...out, p];
    }
    out.push(b);
  }
  return { path: known, dark };
}

/** Tunnetut rantaruudut sillä saarella, jolla from on. */
function coastOf(map: Uint8Array, from: Vec): Vec[] {
  const N = mapSizeOf(map), out: Vec[] = [];
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const t = y * N + x;
    if (map[t] === T.UNKNOWN || isSea(map[t]!) || !(isSea(map[t - 1]!) || isSea(map[t + 1]!) || isSea(map[t - N]!) || isSea(map[t + N]!))) continue;
    const p = { x: x + 0.5, y: y + 0.5 };
    if (sameShore(map, from, p)) out.push(p);
  }
  return out;
}

/** Missä joukon tai laivan tiedetyt käskyt päättyvät. */
const lastStop = (v: CrossingView, u: OwnView): Vec => u.queue.at(-1)?.at ?? v.routes.find((r) => r.unitIds.includes(u.id))?.stops.at(-1)?.at ?? spot(u);

/** Kuljetukset, jotka käsky voi saada. queued = käsky lisätään jonoon, ids = käskyn saajat, picked = valitut. */
function carriersFor(v: CrossingView, ids: ReadonlySet<number>, picked: ReadonlySet<number>, queued: boolean, ready: (u: OwnView) => Rider): Carrier[] {
  const out: Carrier[] = [];
  for (const c of v.own) {
    if (!isCarrier(c.kind) || c.thrall) continue;
    if (Array.isArray(c.lift)) {
      if (queued ? c.lift.some((id) => ids.has(id)) : !c.cargo?.length && c.lift.every((id) => ids.has(id))) out.push({ ...ready(c), ...(queued ? lastStop(v, c) : {}), own: true });
      continue;
    }
    if (c.lift !== 'free' && !(picked.has(c.id) && !c.cargo?.length && !c.duty && !c.aboard)) continue;
    // Yhteyden ulkopuolella perille ehtinyt laiva lähtee sieltä, minne se oli matkalla.
    const berth = c.live || c.lift !== 'free' ? undefined : v.routes.find((r) => r.unitIds.includes(c.id))?.path.at(-1);
    out.push({ ...ready(c), ...(berth ?? {}), picked: picked.has(c.id) });
  }
  return out;
}

/**
 * Viivan osat vaiheille steps. units = käskyn saajat, start = missä joukot ovat aiempien käskyjensä jälkeen (null = käsky alkaa heti),
 * queued = käsky lisätään jonoon (Shift). Jos lauttaa ei saa, viimeinen osa päättyy rantaan. null = yksikään vaihe
 * ei kutsu lauttaa: silloin kelpaa tavallinen reitti.
 */
export function ferryParts(v: CrossingView, units: readonly OwnView[], start: Vec | null, steps: readonly StepIntent[], queued: boolean): RoutePart[] | null {
  v.planner.stale = false;
  const chiefs = v.own.filter((u) => isLeader(u.kind));
  const ready = (u: OwnView): Rider => ({ // kaukaisen lähtöä viivästää käskyn vienti (belief.ts, riderOf)
    id: u.id, kind: u.kind, ...spot(u), ...(u.live || !chiefs.length ? {} : { delay: Math.ceil(Math.min(...chiefs.map((c) => gap(c, u))) / STATS.messenger.speed) }),
  });
  let group: OwnView[] = units.filter((u) => !isCarrier(u.kind)).map((u) => (start ? { ...u, ...start, aboard: 0 } : u)), at = start ?? undefined, crossed = false;
  const ids = new Set(group.map((u) => u.id)), carriers = carriersFor(v, ids, new Set(units.map((u) => u.id)), queued, ready), parts: RoutePart[] = [];
  const walk = (who: readonly { id: number }[], to: Vec, from?: Vec): Vec => {
    const path = v.route(who.map((u) => u.id), [to], from);
    if (path.length > 1) parts.push({ path, sea: false });
    return path.at(-1) ?? from ?? to;
  };
  const stranded = (to: Vec): RoutePart[] => { // lauttaa ei tule: joukot jäävät oman saaren rantaan
    const reach = (p: Vec): { path: Vec[]; dark: boolean } => untilShore(v.map, v.route(group.map((u) => u.id), [p], at));
    const straight = reach(to), coast = straight.dark ? v.planner.coastToward(at ?? spot(group[0]!), to) : null;
    const path = (coast ? reach(coast) : straight).path; // reitti ei jää tutkimattomaan, vaan rasti on tunnetussa rannassa
    return [...parts, { path: path.length ? path : [at ?? spot(group[0]!)], sea: false }];
  };
  for (const step of steps) {
    const to = stepPlace(step);
    const ship = v.own.find((o) => o.id === group.find((u) => u.aboard)?.aboard);
    if (ship && takesFerry(group, [], step, v.map)) { // jo kyydissä: lautta kääntyy suoraan kohteeseen
      const drop = ferryDrop(v.map, to, ready(ship));
      if (!drop) return null; // laiva menee itse rantaa kohti lasteineen
      const land = ship.kind === 'airTransport' ? drop : landingAt(v.map, drop, to), sail = v.route([ship.id], [drop]);
      parts.push({ path: [...(sail.length ? sail : [spot(ship), drop]), land], sea: true });
      at = walk(group, to, land); crossed = true;
      carriers.push({ id: ship.id, kind: ship.kind, ...drop, own: true });
    } else if (takesFerry(group, [], step, v.map)) {
      const plan = v.planner.plan(to, group.filter((u) => !u.thrall && !u.aboard).map((u) => (at ? { id: u.id, kind: u.kind, x: u.x, y: u.y } : ready(u))), carriers);
      const trip = plan?.trips.slice().sort((a, b) => b.riders.length - a.riders.length)[0]; // isoin joukko, kuten tavallinen viiva
      if (!plan || !trip) return stranded(to);
      walk(trip.riders, trip.board, at);
      const land = trip.air ? trip.drop : landingAt(v.map, trip.drop, to), sail = trip.air ? [trip.pickup, trip.drop] : v.route([trip.carrier.id], [trip.drop], trip.pickup);
      parts.push({ path: [trip.board, ...(sail.length ? sail : [trip.pickup, trip.drop]), land], sea: true });
      at = walk(trip.riders, to, land); crossed = true;
      for (const t of plan.trips) { const c = carriers.find((o) => o.id === t.carrier.id)!; c.x = t.drop.x; c.y = t.drop.y; c.own = true; delete c.delay; }
    } else at = walk(group, to, at);
    const end = at;
    group = group.map((u) => ({ ...u, ...end, aboard: 0 }));
  }
  return crossed ? parts : null;
}
