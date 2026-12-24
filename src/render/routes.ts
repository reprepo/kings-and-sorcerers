// Reitit ja esikatselu. Viiva koostuu kynänvedoista (kuvat art.ts:ssä), jotka lasketaan määränpäästä taaksepäin:
// vedot pysyvät paikallaan, kun joukko kulkee, ja viiva vain lyhenee joukon päästä.
import { Container, Particle, ParticleContainer, Rectangle } from 'pixi.js';
import { MAP_SIZE, type GameView, type RouteView, type Vec } from '../sim/types';
import { DASHES, type Art, type ArtName, type Piece } from './art';
import type { StopIcon } from './drawings';
import { U } from './ground';
import { hash } from './pen';
import type { Overlay } from './renderer';
import { Stamps } from './stamps';

const INK = 0x33200f, RED = 0xa3200f, CREAM = 0xfbf1d2;
const PREVIEW = { move: 0xfffbe6, attack: 0xffb7a3, fight: 0xffdf7d } as const;
const SEA = 0xc4efff;       // lauttamatka esikatselussa: sininen aaltoviiva, jotta sen erottaa maamatkasta myös muodosta
const CORNER = 1;        // mutkan pyöristys ruutuina

const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Käden huojunta riippuu vain paikasta kartalla, joten se ei elä, kun reitti lasketaan uudelleen. */
const sway = (p: Vec): Vec => ({
  x: p.x + 0.055 * Math.sin(p.x * 1.1 + p.y * 2.3) + 0.03 * Math.sin(p.y * 4.1 - p.x * 1.7),
  y: p.y + 0.055 * Math.sin(p.y * 1.3 - p.x * 2.1) + 0.03 * Math.sin(p.x * 3.7 + p.y * 1.9),
});

/** Reitin alku siirretään kohtaan from ja jo kuljettu osa jätetään pois. */
function startAt(path: readonly Vec[], from: Vec): Vec[] {
  // Jonon reitti voi palata takaisin joukon luo, joten vain alkumatka kelpaa.
  let last = 1;
  for (let s = gap(path[0], path[1]); last < path.length - 1 && s < 6; last++) s += gap(path[last], path[last + 1]);
  const near = path.slice(1, last + 1).map((b, i) => {
    const a = path[i], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((from.x - a.x) * dx + (from.y - a.y) * dy) / l));
    return Math.hypot(from.x - a.x - dx * t, from.y - a.y - dy * t);
  });
  const best = Math.min(...near), seg = near.findIndex((d) => d <= best + 0.35);
  const rest = path.slice(seg + 1);
  while (rest.length > 1 && gap(rest[0], from) < 0.6) rest.shift();
  return [from, ...rest];
}

/** Pyöristetyt mutkat ja tiheät pisteet, määränpää ensin. s = matka määränpäästä. */
function trace(path: readonly Vec[]): { p: Vec; s: number }[] {
  const pts: Vec[] = [path[0]];
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1], b = path[i], c = path[i + 1], la = gap(a, b), lc = gap(b, c);
    if (la < 0.01 || lc < 0.01) continue;
    const ra = Math.min(CORNER, la / 2) / la, rc = Math.min(CORNER, lc / 2) / lc;
    const p = { x: b.x + (a.x - b.x) * ra, y: b.y + (a.y - b.y) * ra }, q = { x: b.x + (c.x - b.x) * rc, y: b.y + (c.y - b.y) * rc };
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, u = 1 - t;
      pts.push({ x: u * u * p.x + 2 * u * t * b.x + t * t * q.x, y: u * u * p.y + 2 * u * t * b.y + t * t * q.y });
    }
  }
  pts.push(path[path.length - 1]);
  const out = [{ p: pts[pts.length - 1], s: 0 }];
  for (let i = pts.length - 2; i >= 0; i--) {
    const last = out[out.length - 1];
    out.push({ p: pts[i], s: last.s + gap(pts[i], last.p) });
  }
  return out;
}

/** Matkan puoliväli, johon laivan kuva tulee. half = matka siihen. */
function halfway(path: readonly Vec[]): { p: Vec; half: number } | null {
  if (path.length < 2) return null;
  const pts = trace(path), half = pts[pts.length - 1].s / 2, n = Math.max(1, pts.findIndex((q) => q.s >= half)), a = pts[n - 1], b = pts[n] ?? a, t = b.s > a.s ? (half - a.s) / (b.s - a.s) : 0;
  return { p: { x: a.p.x + (b.p.x - a.p.x) * t, y: a.p.y + (b.p.y - a.p.y) * t }, half };
}

// ---- Saman jonon yhdistäminen ----

type Stop = RouteView['stops'][number];
/** Jono sellaisena kuin viimeisenä tulevat joukot sen näkevät, ja siitä jo piirretyt viivat. */
interface Queue { stops: Stop[]; lines: Vec[][]; chosen: boolean }

const iconOf = (s: Stop): StopIcon => (s.kind === 'assist' || s.kind === 'repair' || s.kind === 'dismantle' ? 'build' : s.kind === 'promote' ? 'cast' : s.kind === 'deliver' ? 'gather' : s.fight && s.kind === 'move' ? 'attack' : s.kind);
const SAME = 1.3;        // tätä lähempänä olevat pysähdykset ovat sama paikka
const alike = (a: Stop, b: Stop): boolean => iconOf(a) === iconOf(b) && gap(a.at, b.at) < SAME;

/** Monesko jonon vaihe on tämän reitin ensimmäinen. -1 = eri jono. */
function offsetIn(q: readonly Stop[], stops: readonly Stop[]): number {
  let best = -1, most = 0;
  for (let d = q.length - 1; d >= 0; d--) {
    const n = Math.min(stops.length, q.length - d);
    if (n > most && stops.slice(0, n).every((s, i) => alike(s, q[d + i]))) { best = d; most = n; }
  }
  return best;
}

/** Polun taitekohta, jossa pysähdys on. */
function cornerAt(path: readonly Vec[], at: Vec, from: number): number {
  let best = path.length - 1, d = Infinity;
  for (let i = from; i < path.length; i++) {
    const q = gap(path[i], at);
    if (q < 0.6) return i;
    if (q < d) { d = q; best = i; }
  }
  return best;
}

/** Piste viivoilla, joka on lähimpänä annettua. */
function nearestOn(lines: readonly Vec[][], p: Vec): { at: Vec; d: number } {
  let x = p.x, y = p.y, least = Infinity; // etäisyyden neliö: tätä kutsutaan joka ruudussa tuhansia kertoja, joten välituloksista ei tehdä olioita
  for (const l of lines) for (let i = 0; i + 1 < l.length; i++) {
    const a = l[i], b = l[i + 1], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const qx = a.x + dx * t, qy = a.y + dy * t, e = (qx - p.x) * (qx - p.x) + (qy - p.y) * (qy - p.y);
    if (e < least) { least = e; x = qx; y = qy; }
  }
  return { at: { x, y }, d: Math.sqrt(least) };
}

/** Jättää pois loppuosan, joka kulkisi jo piirretyn viivan vieressä, ja liittää viivan siihen. */
function joinTo(path: readonly Vec[], lines: readonly Vec[][]): { path: Vec[]; joined: boolean } {
  const pts: Vec[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.max(1, Math.ceil(gap(a, b) / 0.4));
    for (let k = 1; k <= n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  let k = pts.length;
  while (k > 0 && nearestOn(lines, pts[k - 1]).d < 1.1) k--;
  // Lyhyt mutka viivan vieressä näyttäisi vain piikiltä.
  if (pts.every((p) => nearestOn(lines, p).d < 2)) return { path: [], joined: true };
  if (k === pts.length) return { path: [...path], joined: false };
  return { path: k === 0 ? [] : [...pts.slice(0, k), nearestOn(lines, pts[k]).at], joined: true };
}

/** Viiva osiin: maalla ja lautan kyydissä. sea = reitin lauttamatkat (RouteView.sea), joiden päät ovat viivan taitekohtia. */
export function bySea(path: readonly Vec[], sea: readonly { from: Vec; to: Vec }[]): { path: readonly Vec[]; sea: boolean }[] {
  const out: { path: readonly Vec[]; sea: boolean }[] = [];
  let at = 0;
  for (const leg of sea) {
    const i = path.findIndex((p, k) => k >= at && gap(p, leg.from) < 0.01), j = i < 0 ? -1 : path.findIndex((p, k) => k > i && gap(p, leg.to) < 0.01);
    if (j < 0) continue;
    const start = Math.max(at, i - 1); // nousu rannasta kyytiin kuuluu lauttamatkaan
    if (start > at) out.push({ path: path.slice(at, start + 1), sea: false });
    out.push({ path: path.slice(start, j + 1), sea: true });
    at = j;
  }
  if (at < path.length - 1 || out.length === 0) out.push({ path: path.slice(at), sea: false });
  return out;
}

/** Reitistä route piirrettävä pätkä osiin: maalla ja lautan kyydissä. Pätkä voi alkaa tai loppua kesken lauttamatkan, koska joinTo lyhentää
 *  sitä toisen viivan kohdalta. Siksi osat tunnistetaan paikasta eikä taitekohdista. wet = reitin lauttamatkat (bySea). */
export function seaRuns(leg: readonly Vec[], route: readonly Vec[], wet: readonly Vec[][]): { path: Vec[]; sea: boolean }[] {
  if (wet.length === 0 || leg.length < 2) return [{ path: [...leg], sea: false }];
  const kinds = leg.slice(1).map((b, i): boolean | null => {
    const mid = { x: (leg[i].x + b.x) / 2, y: (leg[i].y + b.y) / 2 };
    return nearestOn(wet, mid).d < 0.05 ? true : nearestOn([[...route]], mid).d < 0.05 ? false : null; // null = väli toisen viivan luo: kuuluu naapuriinsa
  });
  const out: { path: Vec[]; sea: boolean }[] = [];
  let sea = kinds.find((k) => k !== null) ?? false;
  kinds.forEach((k, i) => {
    sea = k ?? sea;
    const last = out.at(-1);
    if (last?.sea === sea) last.path.push(leg[i + 1]); else out.push({ path: [leg[i], leg[i + 1]], sea });
  });
  return out;
}

interface Style { color: number; halo: number; haloAlpha: number; alpha: number; width: number; core: number; join: number; on: number; off: number; shift: number; wave?: number } // wave = aallon korkeus ruutuina, viiva kulkee vesillä

export class RouteLayer {
  readonly view = new Container();
  readonly top = new Container();  // numerot näkyvät yksiköiden ja rakennusten päällä
  private numbers: Stamps;
  private lines: ParticleContainer;
  private halos: Particle[] = [];
  private inks: Particle[] = [];
  private nHalo = 0;
  private nInk = 0;
  private shown = 0;
  private dashes: Piece[];
  private halo: Piece;
  private ends: Stamps;

  constructor(art: Art, mapSize = MAP_SIZE) {
    this.dashes = Array.from({ length: DASHES }, (_, i) => art.get(`route.dash.${i}`));
    this.halo = art.get('route.halo');
    const size = (mapSize + 8) * U;
    this.lines = new ParticleContainer({
      texture: this.halo.texture, boundsArea: new Rectangle(-4 * U, -4 * U, size, size),
      dynamicProperties: { vertex: true, position: true, rotation: true, uvs: true, color: true },
    });
    const marks = new Container();
    this.ends = new Stamps(art, marks);
    this.numbers = new Stamps(art, this.top);
    this.view.addChild(this.lines, marks);
  }

  setMapSize(n: number): void {
    const size = (n + 8) * U;
    this.lines.boundsArea = new Rectangle(-4 * U, -4 * U, size, size);
  }

  /** Joukon piirretty paikka, jos se on yhteydessä. Kaukaisen joukon reitti alkaa annetusta kohdasta. */
  private origin(view: GameView, ids: ReadonlySet<number>, path: readonly Vec[], alpha: number): Vec | null {
    let x = 0, y = 0, n = 0, near = false;
    for (const u of view.own) {
      if (!u.live || !ids.has(u.id)) continue;
      const p = { x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha };
      x += p.x; y += p.y; n++;
      near ||= gap(p, path[0]) < 4;
    }
    return n && near ? { x: x / n, y: y / n + 0.12 } : null;
  }

  private stroke(pool: Particle[], i: number, piece: Piece, a: Vec, b: Vec, width: number, extra: number, color: number, alpha: number): void {
    const p = pool[i] ??= new Particle({ texture: piece.texture, anchorX: 0.5, anchorY: 0.5 });
    const dx = b.x - a.x, dy = b.y - a.y;
    p.texture = piece.texture;
    p.x = (a.x + b.x) / 2 * U; p.y = (a.y + b.y) / 2 * U;
    p.rotation = Math.atan2(dy, dx);
    p.scaleX = ((Math.hypot(dx, dy) + extra) * U) / piece.texture.width;
    p.scaleY = (width * U) / piece.texture.height;
    p.tint = color; p.alpha = alpha;
  }

  private draw(path: readonly Vec[], st: Style, headGap: number, tailGap: number): void {
    const pts = trace(path), total = pts[pts.length - 1].s - headGap;
    let k = 0;
    const at = (s: number): Vec => {
      while (k < pts.length - 2 && pts[k + 1].s < s) k++;
      const a = pts[k], b = pts[k + 1], long = b.s - a.s, t = long > 0 ? Math.min(1, Math.max(0, (s - a.s) / long)) : 0;
      const p = sway({ x: a.p.x + (b.p.x - a.p.x) * t, y: a.p.y + (b.p.y - a.p.y) * t });
      if (!st.wave || long <= 0) return p;
      const up = st.wave * Math.sin(s / st.wave / 1.15) * Math.min(1, s, pts[pts.length - 1].s - s); // aalto tyyntyy rantaan
      return { x: p.x - ((b.p.y - a.p.y) / long) * up, y: p.y + ((b.p.x - a.p.x) / long) * up };
    };
    const period = st.on + st.off;
    for (let i = 0, s = tailGap - period + (st.shift % 1) * period; s < total; i++, s += period) {
      const s0 = Math.max(tailGap, s), s1 = Math.min(total, s + st.on);
      if (s1 - s0 < 0.06) continue;
      const a = at(s0), b = at(s1);
      this.stroke(this.halos, this.nHalo++, this.halo, a, b, st.width * 2.5, st.width * 1.5, st.halo, st.haloAlpha * st.alpha);
      this.stroke(this.inks, this.nInk++, this.dashes[i % DASHES], a, b, st.width * st.core, st.width * st.join, st.color, st.alpha);
    }
  }

  frame(view: GameView, alpha: number, o: Overlay, tilePx: number, now: number): void {
    this.nHalo = this.nInk = 0;
    this.ends.begin(); this.numbers.begin();
    const px = 1 / tilePx, mark = Math.max(1, 25 * px), tail = 0.42 * mark;
    const done: { e: Vec; name: ArtName }[] = [], spots: { x: number; y: number; n: number; kind: StopIcon; queue: Queue | null; at: Vec }[] = [];
    /** Numeroitu pysähdys. Eri jonojen sama paikka saa yhden merkin, saman jonon eri vaiheet asettuvat rinnakkain. */
    const numbered = (n: number, stop: Stop, queue: Queue | null, a: number): void => {
      const kind = iconOf(stop), y = stop.at.y, size = mark * 0.94;
      if (queue && spots.some((q) => q.queue !== queue && q.kind === kind && gap(q.at, stop.at) < SAME)) return;
      let x = stop.at.x;
      const taken = (): boolean => spots.some((q) => Math.hypot(q.x - x, q.y - y) < 0.9 * mark);
      while (taken()) x += 0.4 * mark;
      spots.push({ x, y, n, kind, queue, at: stop.at });
      this.numbers.put(`stop.${queue ? 'sent' : 'preview'}.${kind}`, x, y, size, a);
      const text = String(n), k = text.length > 1 ? 0.74 : 1;
      for (let i = 0; i < text.length; i++) {
        this.numbers.put(`digit.${Number(text[i])}`, x + (i - (text.length - 1) / 2) * 0.27 * size, y, size * k * 1.05, a, 0, queue ? CREAM : INK);
      }
    };

    // Pisin jono ensin: muut saman jonon joukot ovat jo pidemmällä ja jakavat sen numerot ja viivan.
    const shown = view.routes.map((r) => ({ r, chosen: r.unitIds.some((id) => o.selected.has(id)) }))
      .filter(({ r, chosen }) => r.path.length > 0 && (chosen || !r.confirmed))
      .sort((a, b) => Number(b.chosen) - Number(a.chosen) || (b.r.stops?.length ?? 0) - (a.r.stops?.length ?? 0) || Number(b.r.confirmed) - Number(a.r.confirmed));
    const queues: Queue[] = [], ferries: Vec[] = []; // ferries = piirretyt laivan kuvat
    for (const { r, chosen } of shown) {
      const ids = new Set(r.unitIds), from = this.origin(view, ids, r.path, alpha);
      const path = r.path.length > 1 && from ? startAt(r.path, from) : r.path;
      const e = path[path.length - 1], attack = r.kind === 'attack', stops = r.stops ?? [];
      const wet = r.sea ? bySea(r.path, r.sea).filter((p) => p.sea).map((p) => [...p.path]) : [];
      for (const leg of wet) { // kuva jokaiselle lauttamatkalle. Samaa matkaa kulkevat joukot saavat yhteisen
        const at = halfway(leg);
        if (!at || at.half <= 1.2 * mark || ferries.some((f) => gap(f, at.p) < 1.2 * mark)) continue;
        ferries.push(at.p); this.ends.put('ferry.preview', at.p.x, at.p.y, mark * 1.1, chosen ? 1 : 0.68);
      }
      const line = (whole: readonly Vec[], end: number): void => {
        const parts = seaRuns(whole, r.path, wet);
        parts.forEach(({ path: pts, sea }, i) => { if (pts.length > 1) stroke(pts, i === parts.length - 1 ? end : 0, sea); });
      };
      const stroke = (pts: readonly Vec[], end: number, sea: boolean): void => {
        this.draw(pts, {
          color: attack ? RED : INK, halo: CREAM, haloAlpha: 0.85, alpha: chosen ? 1 : 0.68, width: Math.max(0.11, 2.4 * px) * (chosen ? 1.15 : 0.95),
          core: 1.6, join: r.confirmed ? 1.2 : 0.5, shift: 0,
          ...(r.confirmed ? { on: Math.max(0.5, 9 * px), off: Math.max(0.02, 0.4 * px) } : { on: Math.max(0.44, 8.5 * px), off: Math.max(0.36, 7 * px) }),
          ...(sea ? { wave: Math.max(0.24, 5 * px) } : {}),
        }, 0.3, end);
      };

      /** Jonon vaiheet kohdasta i alkaen. Sama väli edestakaisin piirretään vain kerran. */
      const legs = (stopsLeft: readonly Stop[], i: number, lines: Vec[][]): void => {
        for (const s of stopsLeft) {
          const to = cornerAt(path, s.at, Math.min(i + 1, path.length - 1));
          if (to <= i) continue;
          const back = joinTo(path.slice(i, to + 1), lines);
          if (back.path.length > 1) {
            const leg = joinTo(back.path.reverse(), lines).path.reverse();
            line(leg, back.joined ? 0 : tail); lines.push(leg);
          }
          i = to;
        }
      };

      let offset = -1;
      const same = queues.find((q) => q.chosen === chosen && (offset = offsetIn(q.stops, stops)) >= 0);
      if (same) {
        const first = cornerAt(path, stops[0].at, path.length > 1 ? 1 : 0), shared = Math.min(stops.length, same.stops.length - offset);
        const head = joinTo(path.slice(0, first + 1), same.lines);
        line(head.path, head.joined ? 0 : tail);
        same.lines.push(head.path);
        if (shared < stops.length) { // tällä joukolla on vielä vaiheita yhteisen osan jälkeen
          let i = first;
          for (let k = 1; k < shared; k++) i = cornerAt(path, stops[k].at, Math.min(i + 1, path.length - 1));
          legs(stops.slice(shared), i, same.lines);
          same.stops.push(...stops.slice(shared));
        }
        continue;
      }
      if (stops.length > 1 || (chosen && o.queued.length && stops.length)) {
        const first = cornerAt(path, stops[0].at, path.length > 1 ? 1 : 0), lines = [path.slice(0, first + 1)];
        line(lines[0], tail);
        legs(stops.slice(1), first, lines);
        queues.push({ stops: [...stops], lines, chosen });
        continue;
      }
      line(path, tail);
      // Samaan paikkaan menevät joukot saavat yhteisen merkin.
      const fight = attack || !!stops[0]?.fight, name: ArtName = fight ? 'goal.attack' : 'goal.move';
      if (done.some((d) => d.name === name && gap(d.e, e) < 0.4)) continue;
      done.push({ e, name });
      if (o.lines?.some((l) => stops.some((s) => gap(l.goal, s.at) < 0.1))) continue; // linjakäskyn paikat näkyvät palloina
      this.ends.put(name, e.x, e.y, mark * (fight ? 1.1 : 1), chosen ? 1 : 0.85, (hash(Math.round(e.x * 7), Math.round(e.y * 7)) - 0.5) * 0.3);
    }
    for (const q of queues) q.stops.forEach((s, i) => numbered(i + 1, s, q, q.chosen ? 1 : 0.8));
    const known = Math.max(0, ...queues.map((q) => (q.chosen ? q.stops.length : 0))); // lähettämättömien numerointi jatkuu tästä

    const pre = o.preview;
    if (pre && pre.path.length) {
      const from = this.origin(view, o.selected, pre.path, alpha);
      const e = pre.path[pre.path.length - 1], on = Math.max(0.4, 8 * px), off = Math.max(0.34, 7 * px), parts = pre.parts ?? [{ path: pre.path, sea: false }];
      parts.forEach(({ path: whole, sea }, i) => {
        const path = i === 0 && whole.length > 1 && from ? startAt(whole, from) : whole;
        if (path.length < 2) return;
        this.draw(path, {
          color: sea ? SEA : PREVIEW[pre.kind], halo: INK, haloAlpha: 0.8, alpha: 1, width: Math.max(0.12, 2.7 * px), core: 2.1, join: 0.7, on: sea ? on * 0.8 : on, off: sea ? off * 0.35 : off,
          shift: 1 - (now / 620) % 1, // vedot kulkevat kohti määränpäätä
          ...(sea ? { wave: Math.max(0.24, 5 * px) } : {}),
        }, 0.3, i === parts.length - 1 ? tail : 0);
      });
      for (const { path, sea } of parts) {
        const at = sea ? halfway(path) : null;
        if (at && at.half > 1.2 * mark) this.ends.put('ferry.preview', at.p.x, at.p.y, mark * 1.1, 1);
      }
      // Kun hiiri ei osoita uutta kohtaa, viiva päättyy viimeiseen kerättyyn vaiheeseen.
      const tip = o.queued[o.queued.length - 1];
      if (!tip || gap(tip.at, e) > 0.6) this.ends.put(`goal.preview.${pre.kind}`, e.x, e.y, mark * (1 + 0.07 * Math.sin(now / 170)), 1);
    }
    o.queued.forEach((q, i) => numbered(known + i + 1, q, null, 1));
    this.ends.end(); this.numbers.end();
    this.commit();
  }

  private commit(): void {
    const n = this.nHalo + this.nInk;
    if (!n && !this.shown) return;
    this.lines.particleChildren = [...this.halos.slice(0, this.nHalo), ...this.inks.slice(0, this.nInk)];
    this.lines.update();
    this.shown = n;
  }
}
