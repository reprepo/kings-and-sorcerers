// Väärennösten paikat kartalla ilman piirtoa: värit, rajat, ryhmät ja kehät.
import type { LieHouse, RevealLie, Vec } from '../sim/types';

/** Tekijän tunnusvärin numero (PLAYER_COLORS). null = alun tiedustelija, jota kukaan pelaaja ei väärentänyt. */
export const lieColor = (l: RevealLie): number | null => (l.by === undefined ? null : l.color ?? l.by);

export interface Bounds { x0: number; y0: number; x1: number; y1: number }
export interface Spot { x: number; y: number; r: number }

export const middle = (b: LieHouse): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });
/** Väärät ruudut pareina: ruutu ja sen väärä maasto. */
export const tileList = (l: RevealLie): [number, number][] => Array.from({ length: (l.tiles?.length ?? 0) / 2 }, (_, i) => [l.tiles![i * 2]!, l.tiles![i * 2 + 1]!]);

/** Kaikki kohdat, joihin väärennös koskee, ilman käskyn paikkoja. */
export function spotsOf(l: RevealLie, N: number, unit = 1): Spot[] {
  return [
    ...tileList(l).map(([t]) => ({ x: t % N + 0.5, y: Math.floor(t / N) + 0.5, r: 0.7 })),
    ...[...l.units ?? [], ...l.goneUnits ?? []].map((m) => ({ x: m.x, y: m.y, r: 0.9 * unit })),
    ...[...l.houses ?? [], ...l.goneHouses ?? []].map((b) => ({ ...middle(b), r: b.size * 0.75 })),
    ...[...l.mines ?? [], ...l.goneMines ?? []].map((m) => ({ x: m.x, y: m.y, r: 0.7 * unit })),
  ];
}

/** Alue, jolla väärennös näkyy kartalla. null = kartalla ei ole näytettävää. */
export function lieBounds(l: RevealLie, N: number): Bounds | null {
  const o = l.order, all = [...spotsOf(l, N), ...[o?.from, o?.to, o?.was].flatMap((p) => (p ? [{ ...p, r: 1 }] : []))];
  if (!all.length) return null;
  return all.reduce<Bounds>((b, p) => ({ x0: Math.min(b.x0, p.x - p.r), y0: Math.min(b.y0, p.y - p.r), x1: Math.max(b.x1, p.x + p.r), y1: Math.max(b.y1, p.y + p.r) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
}

/** Ryhmittelee lähekkäiset kohdat: saman tai viereisen karkean solun kohdat kuuluvat yhteen. */
export function clusters(spots: readonly Spot[], cell: number): Spot[][] {
  const cells = new Map<string, Spot[]>(), out: Spot[][] = [];
  for (const s of spots) {
    const key = `${Math.floor(s.x / cell)},${Math.floor(s.y / cell)}`, list = cells.get(key);
    if (list) list.push(s); else cells.set(key, [s]);
  }
  for (const first of [...cells.keys()]) {
    if (!cells.has(first)) continue;
    const part: Spot[] = [], todo = [first];
    while (todo.length) {
      const key = todo.pop()!, list = cells.get(key);
      if (!list) continue;
      cells.delete(key);
      for (const s of list) part.push(s);
      const [x, y] = key.split(',').map(Number) as [number, number];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) todo.push(`${x + dx},${y + dy}`);
    }
    out.push(part);
  }
  return out;
}

/** Kupera kehä pisteiden ympärillä. */
function hull(points: Vec[]): Vec[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Vec[]): Vec[] => {
    const h: Vec[] = [];
    for (const c of list) {
      for (; h.length > 1; h.pop()) {
        const a = h[h.length - 2]!, b = h[h.length - 1]!;
        if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0) break;
      }
      h.push(c);
    }
    h.pop();
    return h;
  };
  return p.length < 3 ? p : [...half(p), ...half(p.reverse())];
}
/** Ryhmän kehä: yhden kohdan ympärillä ympyrä, pitkän joen ympärillä kapea soikio. */
export const around = (part: readonly Spot[], pad: number): Vec[] =>
  hull(part.flatMap((s) => Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8; return { x: s.x + Math.cos(a) * (s.r + pad), y: s.y + Math.sin(a) * (s.r + pad) }; })));
