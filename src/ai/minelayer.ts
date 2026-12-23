// Miinalaiva (Saaristo; UUDET_JOUKOT.md, luku 10): tavallinen miinoittaa oman telakan edustan, vaikea myös salmen vihollisen
// meritiellä ja raivaa kartalle merkityt vihollisen miinat. Miinalaiva on aseeton, joten se pakenee telakalle vihollisen sotalaivoja.
import { SEA_MINE, isShip, missingResearch } from '../sim/data';
import { T, type OwnView, type Vec } from '../sim/types';
import { anchorage } from './fleet';
import { MINUTE, SECOND, explore, gap, least, openNear, pointOf, tileAt, toward, trace } from './geo';
import { foeSite, isGone, minute, order, unitCount, type Mind } from './mind';
import { seaValueOf } from './stats';

export interface Minelayer { at: number; planAt: number; spots: Vec[]; swept: Map<number, number>; laidAt: number; rows: number; sweeps: number }
export const createMinelayer = (): Minelayer => ({ at: -1e9, planAt: -1e9, spots: [], swept: new Map(), laidAt: -1e9, rows: 0, sweeps: 0 });

const HARBOUR = 5; // miinoja telakan edustalla, loput (enintään 12) vaikean salmeen

/** Tekeekö telakka nyt miinalaivan (vaatii räjähteet). */
export const layerWanted = (m: Mind, army: number): boolean => missingResearch(m.v.research, 'minelayer') === null && layerDue(m, army);
/** Tarvitaanko miinalaiva: yksi, kun laivastolla on jo saattaja ja armeija on kasassa. */
export const layerDue = (m: Mind, army: number): boolean =>
  m.isles !== null && m.skill.mines !== 'never' && minute(m) > 11 && army >= 14 && unitCount(m, 'minelayer') === 0 && unitCount(m, 'fighterShip') > 0;

export function runMinelayer(m: Mind, l: Minelayer): void {
  if (!m.isles || m.skill.mines === 'never' || m.tick - l.at < 3 * SECOND) return;
  l.at = m.tick;
  const u = m.v.own.find((o) => o.kind === 'minelayer' && o.live && !o.thrall && !isGone(m, o)), port = u ? anchorage(m) : null;
  if (!u || !port) return;
  if (foeShipNear(m, u, 11) || u.hp < u.maxHp * 0.5) { if (gap(u, port) > 4) order(m, [u], 'move', [port]); return; }
  if (u.state !== 'idle' || m.v.climate?.season === 'winter') return; // jäähän ei lasketa
  if (m.skill.mines === 'straits' && sweep(m, l, u, port)) return;
  if (m.tick - l.planAt > 3 * MINUTE || l.planAt < 0) { l.planAt = m.tick; l.spots = plan(m, port); }
  const mine = m.v.seaMines ?? [], left = SEA_MINE.max - mine.length;
  const open = l.spots.filter((p) => !mine.some((o) => gap(o, p) < SEA_MINE.gap * 0.8)).slice(0, left);
  if (open.length >= 2 && m.tick - l.laidAt > 20 * SECOND && m.v.resources.gold >= m.reserve.gold + 100 + open.length * SEA_MINE.gold) {
    // Yksi rivi kerrallaan: ensin telakan edusta, sitten salmi.
    const row = open.filter((p) => gap(p, open[0]) < 14);
    l.laidAt = m.tick; l.rows++;
    m.game.command({ unitIds: [u.id], kind: 'mine', points: row, returnHome: true });
    return;
  }
  if (gap(u, port) > 8) order(m, [u], 'move', [port], { returnHome: true });
}

/** Äskettäin nähty vihollisen sotalaiva lähellä. */
const foeShipNear = (m: Mind, p: Vec, r: number): boolean =>
  [...m.foes.values()].some((f) => isShip(f.kind) && seaValueOf(f.kind, m.v.enemyFaction) > 0 && m.tick - f.tick < 30 * SECOND && gap(f, p) < r);

/** Raivaus: lähin kartalle merkitty vihollisen miina, jonka luona ei ole sotalaivoja. Miinalaiva nostaa sen 4 ruudun päästä. */
function sweep(m: Mind, l: Minelayer, u: OwnView, port: Vec): boolean {
  const known = [...m.v.chart.seaMines.values()].filter((o) => m.tick - (l.swept.get(o.id) ?? -1e9) > 90 * SECOND && gap(o, port) < 60 && !foeShipNear(m, o, 12));
  const t = least(known, (o) => gap(o, u));
  if (!t) return false;
  l.swept.set(t.id, m.tick); l.sweeps++;
  order(m, [u], 'move', [toward(t, u, Math.min(SEA_MINE.spotted - 1, gap(t, u)))], { returnHome: true });
  return true;
}

/** Miinojen paikat: rivi telakan edustalla vihollisen suunnassa ja vaikealla rivi meritien kapeimmassa kohdassa. */
function plan(m: Mind, port: Vec): Vec[] {
  const N = m.mapSize, lane = seaLane(m, port), wet = (p: Vec): boolean => p.x > 1 && p.y > 1 && p.x < N - 1 && p.y < N - 1 && m.land[tileAt(p, N)] === T.WATER;
  if (lane.length < 12) return [];
  /** Rivi meritien poikki ruudun i kohdalla, keskeltä reunoille. */
  const row = (i: number, most: number): Vec[] => {
    const c = lane[i], a = lane[Math.max(0, i - 4)], b = lane[Math.min(lane.length - 1, i + 4)], d = gap(a, b) || 1, nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d, out: Vec[] = [];
    for (let k = 0; k < 14 && out.length < most; k++) {
      const off = (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * SEA_MINE.gap, p = { x: c.x + nx * off, y: c.y + ny * off };
      if (wet(p)) out.push(p);
    }
    return out.sort((p, q) => (p.x - c.x) * nx + (p.y - c.y) * ny - ((q.x - c.x) * nx + (q.y - c.y) * ny)); // laiva ajaa rivin päästä päähän
  };
  const near = lane.findIndex((p) => gap(p, port) > 5), out = row(near < 0 ? lane.length - 1 : near, HARBOUR);
  if (m.skill.mines !== 'straits') return out;
  // Salmi: kapein kohta matkan kotipuoliskolla, ei kuitenkaan aivan telakalla.
  const width = (i: number): number => {
    const c = lane[i], a = lane[Math.max(0, i - 4)], b = lane[Math.min(lane.length - 1, i + 4)], d = gap(a, b) || 1;
    let w = 1;
    for (const s of [1, -1]) for (let k = 1; k < 16; k++) { if (!wet({ x: c.x - ((b.y - a.y) / d) * k * s, y: c.y + ((b.x - a.x) / d) * k * s })) break; w++; }
    return w;
  };
  let best = -1, score = Infinity;
  for (let i = 14; i < lane.length * 0.6; i += 2) { const w = width(i) + i * 0.1; if (gap(lane[i], port) > 12 && w < score) { best = i; score = w; } }
  return best < 0 ? out : [...out, ...row(best, SEA_MINE.max - HARBOUR)];
}

/** Meritie omalta telakalta vihollisen rantaan oman kartan mukaan. Tuntematonkin voi olla merta. Tyhjä, kun tukikohtaa ei tiedetä. */
function seaLane(m: Mind, port: Vec): Vec[] {
  const base = foeSite(m);
  if (!base) return [];
  const sea = new Uint8Array(m.land.length);
  for (let i = 0; i < sea.length; i++) sea[i] = m.land[i] === T.WATER || m.land[i] === T.ICE ? T.GRASS : m.land[i] === T.UNKNOWN ? T.UNKNOWN : T.WATER;
  return trace(explore(sea, port, null), openNear(sea, base)).map((t) => pointOf(t, m.mapSize));
}
