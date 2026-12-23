// Muodostelmaviiva (BAR-tyylinen veto): sijoittaa joukot riveihin vapaasti vedetylle viivalle tai kaarelle.
import { openTo, slotsAround } from './path';
import { MAP_SIZE, T, idx, inMap, mapSizeOf, type UnitKind, type Vec } from './types';
import { flies } from './units';
import { SHIP_GAP, SHIP_LENGTH, isShip } from './data';
import { dist, vec } from './world';

export interface FormationUnit { id: number; kind: UnitKind; x: number; y: number }
export interface FormationResult { points: Vec[]; slots: Map<number, Vec>; dest: Vec }

const MIN_SPACING = 1.05;  // vähimmäisväli saman rivin yksiköiden välillä ruutuina
const ROW_GAP = 1.25;      // rivien väli syvyyssuunnassa ruutuina
const MIN_SEPARATION = 0.78;
const SHIP_SEPARATION = SHIP_GAP; // laivat ovat isompia: sama väli kuin shipSlots-paikoilla (orders.ts)
const AIR_SPACING = 1.2;   // lentävien väli linjalla ja rivien välillä (sama kuin AIR_SLOTS, orders.ts)
const SNAP_RADIUS = 12;
const SIMPLIFY_EPS = 0.18; // Ramer-Douglas-Peucker -tarkkuus ruutuina
const MAX_CURVE_POINTS = 48;

/** Missä rivissä maajoukko kulkee: lähitaistelijat eteen, jousimiehet niiden taakse, muut perälle.
 *  Laivoilla ja lentävillä ei ole rivejä lajin mukaan: ne muodostavat oman yhden linjansa (formationTargets). */
export const FORMATION_ROWS: Partial<Record<UnitKind, number>> = {
  shieldBearer: 0, swordsman: 0, skeleton: 0, giant: 0, mole: 0, spearman: 1, cavalry: 1, skeletonRider: 1, archer: 2, centaur: 2, skeletonArcher: 2, catapult: 3,
};
export const formationRowOf = (k: UnitKind): number => FORMATION_ROWS[k] ?? 4;

const clampPoint = (p: Vec, size = MAP_SIZE): Vec => ({
  x: Math.max(0.5, Math.min(size - 0.5, p.x)),
  y: Math.max(0.5, Math.min(size - 0.5, p.y)),
});

/** Tiivistää vedetyn viivan kohtuulliseen määrään pisteitä säilyttäen kaaret ja suorat linjat. */
export function simplifyCurve(pts: readonly Vec[], maxPoints = MAX_CURVE_POINTS): Vec[] {
  if (pts.length <= 2) return pts.map(vec);
  const clean: Vec[] = [vec(pts[0]!)];
  for (let i = 1; i < pts.length; i++) {
    if (dist(pts[i]!, clean[clean.length - 1]!) > 1e-3) clean.push(vec(pts[i]!));
  }
  if (clean.length <= 2) return clean;
  let simplified = rdp(clean, SIMPLIFY_EPS);
  if (simplified.length > maxPoints) {
    simplified = resampleCurve(simplified, maxPoints);
  }
  return simplified;
}

function rdp(pts: readonly Vec[], eps: number): Vec[] {
  if (pts.length <= 2) return pts.map(vec);
  const a = pts[0]!, b = pts[pts.length - 1]!;
  let best = -1, bestD = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointSegDist(pts[i]!, a, b);
    if (d > bestD) { bestD = d; best = i; }
  }
  if (bestD <= eps || best < 0) return [vec(a), vec(b)];
  const left = rdp(pts.slice(0, best + 1), eps);
  const right = rdp(pts.slice(best), eps);
  return [...left.slice(0, -1), ...right];
}

function pointSegDist(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  if (l2 < 1e-9) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function resampleCurve(pts: readonly Vec[], count: number): Vec[] {
  const { lengths, total } = arcLengths(pts);
  if (total < 1e-6) return [vec(pts[0]!), vec(pts[pts.length - 1]!)];
  const out: Vec[] = [];
  for (let i = 0; i < count; i++) {
    out.push(samplePos(pts, lengths, (i / (count - 1)) * total));
  }
  return out;
}

function arcLengths(pts: readonly Vec[]): { lengths: number[]; total: number } {
  const lengths = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += dist(pts[i - 1]!, pts[i]!);
    lengths.push(total);
  }
  return { lengths, total };
}

function samplePos(pts: readonly Vec[], lengths: readonly number[], s: number): Vec {
  if (s <= 0) return vec(pts[0]!);
  const last = pts.length - 1;
  if (s >= lengths[last]!) return vec(pts[last]!);
  let lo = 0, hi = last;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid]! <= s) lo = mid; else hi = mid;
  }
  const seg = lengths[hi]! - lengths[lo]!;
  const t = seg > 1e-9 ? (s - lengths[lo]!) / seg : 0;
  return {
    x: pts[lo]!.x + (pts[hi]!.x - pts[lo]!.x) * t,
    y: pts[lo]!.y + (pts[hi]!.y - pts[lo]!.y) * t,
  };
}

/** Sileä yksikkötangentti kaaren kohdassa s. */
function sampleTangent(pts: readonly Vec[], lengths: readonly number[], total: number, s: number): Vec {
  const h = Math.min(1.5, Math.max(0.25, total * 0.25));
  const a = samplePos(pts, lengths, Math.max(0, s - h));
  const b = samplePos(pts, lengths, Math.min(total, s + h));
  const len = dist(a, b);
  if (len > 1e-6) return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const c = pts[pts.length - 1]!, d = pts[0]!, cl = dist(d, c);
  return cl > 1e-6 ? { x: (c.x - d.x) / cl, y: (c.y - d.y) / cl } : { x: 1, y: 0 };
}

/** Lähin kaarenpituusparametri s annetulle pisteelle p (risteämätöntä järjestystä varten). */
function closestArcS(pts: readonly Vec[], lengths: readonly number[], p: Vec): number {
  let bestS = 0, bestD2 = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const qx = a.x + dx * t, qy = a.y + dy * t;
    const d2 = (p.x - qx) ** 2 + (p.y - qy) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestS = lengths[i]! + t * (lengths[i + 1]! - lengths[i]!);
    }
  }
  return bestS;
}

/** Käyrän keskipiste (kaarenpituuden puolivälissä). */
export function curveMidpoint(curve: readonly Vec[]): Vec {
  if (curve.length === 0) return { x: 0.5, y: 0.5 };
  if (curve.length === 1) return vec(curve[0]!);
  const { lengths, total } = arcLengths(curve);
  return samplePos(curve, lengths, total / 2);
}

/**
 * Sijoittaa joukot riveihin vedetyn viivan tai kaaren taakse. Maa-, meri- ja ilmajoukot muodostavat kukin oman linjansa samalle viivalle:
 * - Maajoukoista lähitaistelijat (swordsman, giant, mole) etulinjaan, muut lajit riveittäin taakse.
 * - Laivat ovat yhtä linjaa lajista riippumatta, väljemmin kuin maajoukot, ja asettuvat lähimpään veteen. Lippulaiva on aina keskellä.
 * - Lentävät ovat yhtä linjaa lajista riippumatta tarkasti viivalla, maajoukkojen yllä.
 * - Jos viiva on lyhyt, ylimääräiset menevät seuraavaan riviin taakse (lähtöpaikan puolelle).
 * - Maayksiköiden ja laivojen esteeseen osuvat paikat siirretään lähimpään vapaaseen kuljettavaan ruutuun.
 */
export function formationTargets(
  curve: readonly Vec[],
  group: readonly FormationUnit[],
  chart: Uint8Array,
  approachFrom?: Vec,
): FormationResult {
  const N = mapSizeOf(chart);
  const pts = curve.map((p) => clampPoint(p, N));
  const { lengths, total } = arcLengths(pts);
  const mid = samplePos(pts, lengths, total / 2);
  const slots = new Map<number, Vec>();
  if (group.length === 0) return { points: [mid], slots, dest: mid };

  // Määritetään takasuunta (minne seuraavat rivit asetetaan): kohti joukon lähtöpaikkaa.
  let from = approachFrom;
  if (!from) {
    let sx = 0, sy = 0;
    for (const u of group) { sx += u.x / group.length; sy += u.y / group.length; }
    from = { x: sx, y: sy };
  }
  const midTan = sampleTangent(pts, lengths, total, total / 2);
  const chordDx = pts[pts.length - 1]!.x - pts[0]!.x, chordDy = pts[pts.length - 1]!.y - pts[0]!.y;
  const chordLen = Math.hypot(chordDx, chordDy);
  const refTx = chordLen > 0.5 ? chordDx / chordLen : midTan.x;
  const refTy = chordLen > 0.5 ? chordDy / chordLen : midTan.y;
  // Normaali (-ty, tx): valitaan merkki, joka osoittaa lähtöpaikan (from) puolelle.
  const dot = (from.x - mid.x) * (-refTy) + (from.y - mid.y) * refTx;
  const backSign = dot >= 0 ? 1 : -1;
  const backNormal = (s: number): Vec => {
    const t = sampleTangent(pts, lengths, total, s);
    return { x: backSign * -t.y, y: backSign * t.x };
  };
  const globalBack = { x: backSign * -refTy, y: backSign * refTx };

  /** Asettaa joukot riveihin viivan taakse syvyydestä depth alkaen (gap = rivien väli). Rivi on täynnä, kun viivalle ei mahdu
   *  enempää spacing-välein. put sovittaa ihannepaikan maastoon. Lippulaivat tulevat keskimmäisen rivin keskelle (kahdesta rivistä
   *  etummaiseen, joka on täysi) ja valitsevat paikkansa ennen muita. Palauttaa seuraavan vapaan syvyyden. */
  const placeRows = (units: readonly FormationUnit[], spacing: number, gap: number, put: (ideal: Vec) => Vec, depth = 0): number => {
    const perRow = Math.max(1, Math.floor(total / spacing) + 1);
    // Jos joukkoja on enemmän kuin yhteen riviin mahtuu, edempänä olevat menevät etummaiseen aliriviin.
    const byDepth = units.filter((u) => u.kind !== 'flagship').sort((a, b) => {
      const da = a.x * globalBack.x + a.y * globalBack.y;
      const db = b.x * globalBack.x + b.y * globalBack.y;
      return da - db || a.id - b.id;
    });
    const rows = Math.ceil(units.length / perRow);
    byDepth.splice(Math.floor((rows - 1) / 2) * perRow, 0, ...units.filter((u) => u.kind === 'flagship').sort((a, b) => a.id - b.id));
    const ideals: { u: FormationUnit; at: Vec }[] = [];
    for (let start = 0; start < byDepth.length; start += perRow) {
      const sub = byDepth.slice(start, start + perRow);
      const m = sub.length;
      // Järjestetään alirivin joukot kaaren suuntaisesti, jotta reitit eivät risteä.
      const ordered = flagshipsToMiddle(sub
        .map((u) => ({ u, s: closestArcS(pts, lengths, u) }))
        .sort((a, b) => a.s - b.s || a.u.id - b.u.id)
        .map((x) => x.u));

      // Jos yksiköitä on vähemmän kuin ensimmäisessä täydessä rivissä, keskitetään lyhyempi takarivi kaaren keskelle.
      const spanRatio = start > 0 && m < perRow ? (m - 1) / Math.max(1, perRow - 1) : 1;
      const sStart = total * (1 - spanRatio) / 2;
      const sSpan = total * spanRatio;

      for (let i = 0; i < m; i++) {
        const u = ordered[i]!;
        const s = m === 1 ? total / 2 : sStart + (i / (m - 1)) * sSpan;
        const p = samplePos(pts, lengths, s);
        const n = backNormal(s);
        ideals.push({ u, at: clampPoint({ x: p.x + n.x * depth * gap, y: p.y + n.y * depth * gap }, N) });
      }
      depth++;
    }
    for (const first of [true, false]) for (const { u, at } of ideals) if ((u.kind === 'flagship') === first) slots.set(u.id, put(at));
    return depth;
  };

  // Maajoukot: rivit lajin mukaan.
  const land = group.filter((u) => !flies(u.kind) && !isShip(u.kind));
  const walk = snapper(chart, N, from, 'walk');
  let depth = 0;
  for (let row = 0; row <= 4; row++) {
    const rowUnits = land.filter((u) => formationRowOf(u.kind) === row);
    if (rowUnits.length > 0) depth = placeRows(rowUnits, MIN_SPACING, ROW_GAP, walk, depth);
  }
  // Laivat: yksi linja lähimpään veteen, väli suurimman laivan mukaan.
  const ships = group.filter((u) => isShip(u.kind));
  if (ships.length > 0) {
    const longest = Math.max(...ships.map((u) => SHIP_LENGTH[u.kind] ?? 2.4));
    placeRows(ships, Math.max(SHIP_GAP, longest * 0.75), Math.max(SHIP_GAP, longest * 0.6), snapper(chart, N, from, 'sail'));
  }
  // Lentävät: yksi linja tarkasti viivalla.
  const air = group.filter((u) => flies(u.kind));
  if (air.length > 0) placeRows(air, AIR_SPACING, AIR_SPACING, (ideal) => ideal);

  const walkers = group.some((u) => !flies(u.kind) && !isShip(u.kind)), fleet = !walkers && group.some((u) => isShip(u.kind));
  const dest = walkers || fleet ? (slotsAround(chart, mid, 1, from, false, fleet ? 'sail' : 'walk')[0] ?? mid) : mid;
  return { points: [dest], slots, dest };
}

/** Siirtää rivin lippulaivat keskelle vierekkäin. Muiden järjestys säilyy. Parillisessa rivissä lippulaiva saa keskimmäisistä paikoista
 *  sen, joka on lähempänä sen nykyistä paikkaa rivissä. */
function flagshipsToMiddle(row: FormationUnit[]): FormationUnit[] {
  const at = row.findIndex((u) => u.kind === 'flagship');
  if (at < 0) return row;
  const others = row.filter((u) => u.kind !== 'flagship'), half = others.length / 2;
  others.splice(Math.max(Math.floor(half), Math.min(Math.ceil(half), at)), 0, ...row.filter((u) => u.kind === 'flagship'));
  return others;
}

/** Yhden kulkutavan sijoittaja: muistaa jo varatut paikat, jotta saman linjan joukot eivät mene päällekkäin. */
function snapper(chart: Uint8Array, N: number, from: Vec, way: 'walk' | 'sail'): (ideal: Vec) => Vec {
  const taken: Vec[] = [], takenTiles = new Set<number>();
  return (ideal) => snapWalker(ideal, chart, N, taken, takenTiles, from, way);
}

/** Siirtää maayksikön kohdepisteen lähimpään vapaaseen kuljettavaan ruutuun, jos se osuu esteeseen tai toisen päälle.
 *  Laiva (way 'sail') siirretään samoin lähimpään veteen, väljemmin. */
function snapWalker(ideal: Vec, chart: Uint8Array, N: number, taken: Vec[], takenTiles: Set<number>, from: Vec, way: 'walk' | 'sail' = 'walk'): Vec {
  const sep = way === 'sail' ? SHIP_SEPARATION : MIN_SEPARATION;
  const tileOpen = (x: number, y: number): boolean => {
    if (!inMap(x, y, N)) return false;
    const v = chart[idx(x, y, N)]!;
    return openTo(way, v) && v !== T.GATE;
  };
  const clearOfOthers = (p: Vec): boolean => {
    for (let i = 0; i < taken.length; i++) {
      const o = taken[i]!;
      const dx = p.x - o.x, dy = p.y - o.y;
      if (dx * dx + dy * dy < sep * sep) return false;
    }
    return true;
  };

  const tx = Math.floor(ideal.x), ty = Math.floor(ideal.y);
  if (tileOpen(tx, ty)) {
    // Jos viereinen ruutu on este, pysytään ruudun keskellä, jottei yksikkö törmää reunaan.
    const margin = 0.35;
    let px = ideal.x, py = ideal.y;
    if (px - tx < margin && !tileOpen(tx - 1, ty)) px = tx + 0.5;
    else if (tx + 1 - px < margin && !tileOpen(tx + 1, ty)) px = tx + 0.5;
    if (py - ty < margin && !tileOpen(tx, ty - 1)) py = ty + 0.5;
    else if (ty + 1 - py < margin && !tileOpen(tx, ty + 1)) py = ty + 0.5;
    const candidate = { x: px, y: py };
    if (clearOfOthers(candidate)) {
      taken.push(candidate);
      takenTiles.add(idx(tx, ty, N));
      return candidate;
    }
  }

  let best: Vec | null = null, bestTile = -1, bestD2 = Infinity, bestFromD2 = Infinity;
  for (let r = 1; r <= SNAP_RADIUS; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = tx + dx, y = ty + dy;
        if (!tileOpen(x, y)) continue;
        const t = idx(x, y, N);
        if (takenTiles.has(t)) continue;
        const c = { x: x + 0.5, y: y + 0.5 };
        if (!clearOfOthers(c)) continue;
        const d2 = (c.x - ideal.x) ** 2 + (c.y - ideal.y) ** 2;
        const fd2 = (c.x - from.x) ** 2 + (c.y - from.y) ** 2;
        if (d2 < bestD2 - 1e-6 || (Math.abs(d2 - bestD2) <= 1e-6 && fd2 < bestFromD2)) {
          bestD2 = d2; bestFromD2 = fd2; best = c; bestTile = t;
        }
      }
    }
    if (best) {
      taken.push(best);
      takenTiles.add(bestTile);
      return best;
    }
  }

  const fallback = slotsAround(chart, ideal, 1, from, false, way)[0] ?? ideal;
  taken.push(fallback);
  takenTiles.add(idx(Math.floor(fallback.x), Math.floor(fallback.y), N));
  return fallback;
}
