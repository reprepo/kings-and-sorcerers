// Annetut linjakäskyt: vedetty viiva ja joukkojen paikat näkyvät kartalla, kunnes joukot ovat perillä. Simulaation reitissä
// on vain linjan keskipiste, joten käyttöliittymä muistaa itse, minkä linjan pelaaja veti.
import { TPS, type CommandSpec, type RouteView, type Vec } from '../sim/types';

export type LineKind = 'move' | 'attack' | 'fight';
/** Kartalle piirrettävä linja. goal = linjaa vastaava reitin pysähdys, faint = käsky on vielä matkalla valitsemattomille. */
export interface LineView { kind: LineKind; curve: readonly Vec[]; slots: readonly Vec[]; goal: Vec; faint: boolean }
interface LineOrder { kind: LineKind; curve: readonly Vec[]; slots: readonly Vec[]; at: Vec; ids: Set<number>; seenAt: number; found: boolean; goals: Vec[]; settled: boolean } // goals = määränpäät, joihin simulaatio siirsi keskipisteen, settled = ne tiedetään

const REACH = 3;            // näin kaukana vedetyn viivan keskeltä määränpää voi olla: simulaatio siirtää sen vapaaseen ruutuun
const GRACE = 3 * TPS;      // verkkopelissä käsky näkyy reiteissä vasta hetken päästä
const FORGET = 10 * TPS;    // reitti voi puuttua hetken, vaikka käsky on voimassa

const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
type Stop = RouteView['stops'][number];
const alike = (o: LineOrder, s: Stop): boolean =>
  !s.areaRadius && !s.patrol && (o.kind === 'attack' ? s.kind === 'attack' : s.kind === 'move' && !!s.fight === (o.kind === 'fight'));
const fits = (o: LineOrder, s: Stop): boolean => alike(o, s) && [o.at, ...o.goals].some((g) => gap(s.at, g) <= REACH);
/** Vedessä tai metsässä oleva keskipiste siirtyy lähimpään vapaaseen maahan, joka voi olla kaukanakin, mutta tuskin linjan päitä kauempana. */
function movedGoal(o: LineOrder, routes: readonly RouteView[]): Vec | null {
  const most = Math.max(...o.curve.map((p) => gap(p, o.at))) + REACH;
  const all = routes.filter((r) => r.confirmed && r.unitIds.some((id) => o.ids.has(id))).flatMap((r) => r.stops.filter((s) => alike(o, s)).map((s) => s.at));
  const best = all.sort((a, b) => gap(a, o.at) - gap(b, o.at))[0];
  return best && gap(best, o.at) <= most ? best : null;
}

export class LineOrders {
  private drafts: LineOrder[] = []; // vedetyt, joita ei ole vielä lähetetty
  private orders: LineOrder[] = [];

  /** Pelaaja veti linjan. at = käskyn paikka, slots = joukkojen paikat linjalla. */
  drawn(kind: LineKind, curve: readonly Vec[], slots: readonly Vec[], at: Vec): void {
    this.drafts.push({ kind, curve, slots, at, ids: new Set(), seenAt: 0, found: false, goals: [], settled: false });
  }

  /** Käskyt lähtivät. Uusi käsky korvaa joukon aiemmat linjat, jonon perään lisätty tai sen edelle otettu ei. */
  sent(specs: readonly CommandSpec[], tick: number): void {
    for (const spec of specs) {
      if (!spec.append && !spec.first && spec.kind !== 'none') for (const o of this.orders) for (const id of spec.unitIds) o.ids.delete(id);
    }
    for (const spec of specs) for (const step of [spec, ...(spec.then ?? [])]) {
      if (!step.line) continue;
      const at = step.points[0]!, d = this.drafts.find((x) => gap(x.at, at) < 0.01);
      if (!d) continue;
      for (const id of spec.unitIds) d.ids.add(id);
      d.seenAt = tick;
      if (!this.orders.includes(d)) this.orders.push(d);
    }
    this.drafts = [];
    this.orders = this.orders.filter((o) => o.ids.size > 0);
  }

  /** Nyt näkyvät linjat: valittujen käskyt, matkalla olevat käskyt ja lähettämätön jono (queued = sen linjat). */
  visible(routes: readonly RouteView[], selected: ReadonlySet<number>, queued: readonly (readonly Vec[])[], tick: number): LineView[] {
    // Luonnos unohdetaan vasta lähetyksessä: jono tyhjenee näytöltä juuri ennen kuin sen käskyt lähtevät.
    const out: LineView[] = this.drafts.filter((d) => queued.includes(d.curve)).map((d) => ({ kind: d.kind, curve: d.curve, slots: d.slots, goal: d.at, faint: false }));
    this.orders = this.orders.filter((o) => tick - o.seenAt <= FORGET);
    for (const o of this.orders) {
      let goal: Vec | null = null, chosen = false, pending = false;
      // Vain ennen ensimmäistä osumaa: perille päästyä linjaa ei saa sekoittaa jonon seuraavaan käskyyn.
      if (!o.settled) {
        if (routes.some((r) => r.confirmed && r.unitIds.some((id) => o.ids.has(id)) && r.stops.some((s) => fits(o, s)))) o.settled = true;
        else { const moved = movedGoal(o, routes); if (moved) { o.goals.push(moved); o.settled = true; } }
      }
      for (const r of routes) {
        if (!r.unitIds.some((id) => o.ids.has(id))) continue;
        const stop = r.stops.find((s) => fits(o, s));
        if (!stop) continue;
        goal ??= stop.at;
        chosen ||= r.unitIds.some((id) => o.ids.has(id) && selected.has(id));
        pending ||= !r.confirmed;
      }
      if (goal) { o.found = true; o.seenAt = tick; }
      else if (!o.found && tick - o.seenAt <= GRACE) { goal = o.at; chosen = [...o.ids].some((id) => selected.has(id)); }
      if (goal && (chosen || pending)) out.push({ kind: o.kind, curve: o.curve, slots: o.slots, goal, faint: !chosen });
    }
    return out;
  }
}
