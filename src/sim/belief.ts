// Pelaajan tieto: mitä hän luulee. Päivittyy vain siitä, mitä yhteydessä olevat joukot näkevät,
// mitä scoutit tuovat tukikohtaan ja mitä palaavat lähetit kertovat.
import { emptyChart, mergeChart } from './chart';
import { sendCourier } from './messengers';
import { findPath } from './path';
import { makeOrder, receiveOrder } from './orders';
import {
  BASE_RADIUS, COMMAND_RADIUS, MAP_SIZE, T, TPS, idx,
  type Chart, type CommandSpec, type EnemyView, type HitView, type LogEntry, type RouteView, type Stance, type UnitKind, type UnitState, type Vec,
} from './types';
import { createRouteCache, previewRoute, tripOf, updateRoutes, type RouteCache, type Trip } from './routes';
import { STATS } from './units';
import { aheadOf, dist, stateOf, vec, type Order, type RouteLeg, type Unit, type World } from './world';

const LOG_LIMIT = 50;
const MERGE_EVERY = 10;
const WORTHWHILE_TILES = 12;  // näin monesta uudesta ruudusta kannattaa kertoa
const ALARM_GAP = 30 * TPS;
const KEEP_SIGHT = 9;         // oma linna valaisee aina
const NEAR_BASE = 14;
const LATE_FACTOR = 1.5;      // lähetin matka-arvion vara
const LATE_EXTRA = 20 * TPS;

/** Oma yksikkö sellaisena kuin pelaaja sen tuntee. */
export interface Ghost {
  id: number; kind: UnitKind;
  x: number; y: number; px: number; py: number;
  hp: number; state: UnitState; stance: Stance; fight: boolean;
  live: boolean; seenAt: number; missing: boolean;
  route: RouteLeg[];  // minne joukon pitäisi olla matkalla viimeisen tiedon jälkeen
  trip: Trip | null;  // viimeksi tiedetty matka piirtämistä varten, kun yhteyttä ei ole
  litX: number; litY: number; // paikka, josta liveTerrain on viimeksi päivitetty
}

/** Valaistu ympyrä: yhteydessä oleva joukko tai oma linna. */
export interface Light { x: number; y: number; px: number; py: number; r: number }

/** Matkalla oleva lähetti ja askel, jolloin sen pitäisi viimeistään olla takaisin. */
export interface Expected { courierId: number; dueAt: number; unitIds: number[]; at: Vec }

export interface Pending { order: Order; from: Vec; unitIds: number[] }

export interface Belief {
  chart: Chart; chartVersion: number;
  /** Kartta, jolla käskyt ja reitit suunnitellaan tällä askeleella. null = laskematta. Valmista taulukkoa ei muuteta. */
  planning: Uint8Array | null;
  ghosts: Map<number, Ghost>;
  pending: Pending[];
  expected: Expected[];
  lights: Light[];
  routes: RouteView[]; routeCache: RouteCache;
  liveTerrain: Uint8Array; liveTerrainVersion: number;
  enemies: EnemyView[];
  hits: HitView[];
  log: LogEntry[];
  nextLogId: number;
  away: Set<number>;      // scoutit, jotka ovat käyneet poissa viime luovutuksen jälkeen
  toldBlocked: Set<number>; // käskyt, joiden katkeamisesta on jo kerrottu
  alarmAt: number; fieldAlarmAt: number; chiefAlarmAt: number;
}

export function createBelief(chart: Chart): Belief {
  return {
    chart, chartVersion: 1, planning: null, ghosts: new Map(), pending: [], expected: [], lights: [], routes: [], routeCache: createRouteCache(),
    liveTerrain: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(T.UNKNOWN), liveTerrainVersion: 1,
    enemies: [], hits: [], log: [], nextLogId: 1, away: new Set(), toldBlocked: new Set(),
    alarmAt: -1e9, fieldAlarmAt: -1e9, chiefAlarmAt: -1e9,
  };
}

export function say(w: World, b: Belief, text: string, tone: LogEntry['tone'], at?: Vec): void {
  b.log.push(at ? { id: b.nextLogId++, tick: w.tick, text, tone, at: vec(at) } : { id: b.nextLogId++, tick: w.tick, text, tone });
  if (b.log.length > LOG_LIMIT) b.log.shift();
}

export function addGhost(b: Belief, u: Unit, live: boolean, tick: number): Ghost {
  const g: Ghost = {
    id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.x, py: u.y, hp: u.hp, state: stateOf(u), stance: u.stance, fight: u.fight,
    live, seenAt: tick, missing: false, route: [], trip: null, litX: -99, litY: -99,
  };
  b.ghosts.set(u.id, g);
  return g;
}

const inTouch = (w: World, u: Vec): boolean => dist(u, w.commanders[0]) <= COMMAND_RADIUS;

// ---- Käskyt ----

const isQuery = (o: Order): boolean => o.kind === 'none' && o.stance === undefined && o.fight === undefined;

/** Kumoaako uusi käsky vanhan vielä vahvistamattoman. */
function supersedes(next: Order, old: Order): boolean {
  if (isQuery(old)) return true;
  if (old.kind !== 'none') return next.kind !== 'none';
  return (old.stance === undefined || next.stance !== undefined) && (old.fight === undefined || next.fight !== undefined);
}

function dropPending(b: Belief, unitId: number, match: (o: Order) => boolean): void {
  for (const p of b.pending) if (match(p.order)) p.unitIds = p.unitIds.filter((i) => i !== unitId);
  b.pending = b.pending.filter((p) => p.unitIds.length > 0);
}

/** Pelaajan käsky: lähellä olevat tottelevat heti, muille lähtee lähetti. */
export function commandUnits(w: World, b: Belief, spec: CommandSpec): void {
  const moving = spec.kind === 'move' || spec.kind === 'attack';
  const points = moving ? validPoints(spec.points) : [];
  if (moving && points.length === 0) return;
  const group: Ghost[] = [];
  for (const id of new Set(spec.unitIds)) {
    const g = b.ghosts.get(id);
    if (!g || g.kind === 'messenger') continue;
    group.push(g);
  }
  if (group.length === 0) return;

  const order = makeOrder(w, { ...spec, points }, group, planningMap(b));
  const far: Ghost[] = [];
  for (const g of group) {
    dropPending(b, g.id, (old) => supersedes(order, old));
    if (g.live) receiveOrder(w, w.byId.get(g.id)!, order);
    else far.push(g);
  }
  if (far.length > 0) {
    const chief = w.commanders[0];
    b.pending.push({ order, from: vec(chief), unitIds: far.map((g) => g.id) });
    const courier = sendCourier(w, chief, order, far.map((g) => ({ id: g.id, at: g, route: g.route.slice() })));
    b.expected.push({ courierId: courier.id, dueAt: w.tick + tripLimit(b, chief, far), unitIds: far.map((g) => g.id), at: vec(far[0]) });
    if (moving) {
      for (const g of far) {
        const pts = order.points.map(vec);
        if (g.kind === 'scout') pts.push(vec(w.bases[0]));
        g.route.push({ seq: order.seq, chart: order.chart, points: pts });
      }
    }
    say(w, b, isQuery(order) ? 'Lähetti lähti kysymään tilannetta.' : 'Lähetti lähti viemään käskyä.', 'info');
  }
  syncGhosts(w, b);
  updateRoutes(w, b);
}

const clampToMap = (p: Vec): Vec => ({ x: Math.max(0.5, Math.min(MAP_SIZE - 0.5, p.x)), y: Math.max(0.5, Math.min(MAP_SIZE - 0.5, p.y)) });

const validPoints = (points: Vec[]): Vec[] => points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map(clampToMap);

/**
 * Pelaajan kartta, jonka päällä on oikea maasto niissä ruuduissa, jotka ovat juuri nyt valossa: ne pelaaja näkee itse.
 * Vain suunnittelua varten. Pelaajan karttaan tämä ei jää, eikä aiemmin nähty pimeä ruutu kelpaa.
 */
export function planningMap(b: Belief): Uint8Array {
  if (b.planning) return b.planning;
  const map = b.chart.terrain.slice();
  for (const l of b.lights) {
    for (let y = Math.max(0, Math.floor(l.y - l.r)); y <= Math.min(MAP_SIZE - 1, Math.floor(l.y + l.r)); y++) {
      for (let x = Math.max(0, Math.floor(l.x - l.r)); x <= Math.min(MAP_SIZE - 1, Math.floor(l.x + l.r)); x++) {
        const dx = x + 0.5 - l.x, dy = y + 0.5 - l.y, i = idx(x, y);
        if (dx * dx + dy * dy <= l.r * l.r && b.liveTerrain[i] !== T.UNKNOWN) map[i] = b.liveTerrain[i];
      }
    }
  }
  return (b.planning = map);
}

/** Reitin esikatselu ennen käskyä. */
export const planRoute = (b: Belief, unitIds: number[], points: Vec[]): Vec[] => previewRoute(b, planningMap(b), unitIds, validPoints(points));

// ---- Joka askel ----

export function observe(w: World, b: Belief): void {
  b.planning = null;
  buryFallen(w, b);
  syncGhosts(w, b);
  collectSketches(w, b);
  lightTerrain(w, b);
  seeEnemies(w, b);
  noticeLate(w, b);
}

/** Kuolemasta kuullaan vain, jos se tapahtui komentajan lähellä. */
function buryFallen(w: World, b: Belief): void {
  for (const u of w.fallen) {
    if (u.team !== 0 || !inTouch(w, u)) continue;
    b.ghosts.delete(u.id);
    dropPending(b, u.id, () => true);
    if (u.kind !== 'messenger' && u.kind !== 'commander') say(w, b, `${NAMES[u.kind]} kaatui.`, 'bad', u);
  }
}
const NAMES: Record<UnitKind, string> = {
  swordsman: 'Miekkamies', archer: 'Jousimies', scout: 'Scout', messenger: 'Lähetti', commander: 'Pääkomentaja',
};

/** Päivittää yhteydessä olevat joukot. Muut jäävät siihen, missä ne viimeksi tiedettiin. */
function syncGhosts(w: World, b: Belief): void {
  for (const u of w.units) {
    if (u.team !== 0 || !inTouch(w, u)) continue;
    let g = b.ghosts.get(u.id);
    if (!g) g = addGhost(b, u, true, w.tick);
    else if (!g.live) {
      // Joukko tuli kuuluville: matkalla olevat käskyt voi antaa sille suoraan.
      for (const p of b.pending) if (p.unitIds.includes(u.id) && !u.received.has(p.order.seq)) receiveOrder(w, u, p.order);
      dropPending(b, u.id, () => true);
    }
    g.x = u.x; g.y = u.y; g.px = u.px; g.py = u.py;
    g.hp = u.hp; g.state = stateOf(u); g.stance = u.stance; g.fight = u.fight;
    g.live = true; g.seenAt = w.tick; g.missing = false;
    if (g.state === 'blocked' && !b.toldBlocked.has(u.orderSeq)) {
      b.toldBlocked.add(u.orderSeq);
      say(w, b, u.kind === 'commander' ? 'Pääkomentaja pysähtyi: reitti on poikki.' : 'Joukko pysähtyi: reitti on poikki.', 'bad', u);
    }
  }
  for (const g of b.ghosts.values()) {
    if (!g.live || g.seenAt === w.tick) continue;
    const u = w.byId.get(g.id) ?? w.fallen.find((f) => f.id === g.id); // kaatuminen yhteyden reunalla ei saa näkyä
    if (u && !u.dead && inTouch(w, u)) continue;
    if (g.kind === 'messenger') { b.ghosts.delete(g.id); continue; }
    // Yhteys katkesi juuri: muistetaan, minne joukko oli menossa.
    g.live = false; g.px = g.x; g.py = g.y;
    const ahead = u ? aheadOf(u) : [];
    g.route = ahead.length ? [{ seq: u!.orderSeq, chart: u!.claimed, points: ahead }] : [];
    g.trip = u ? tripOf(w, u, g) : null;
  }
}

function collectSketches(w: World, b: Belief): void {
  for (const u of w.units) {
    if (u.team !== 0 || !u.sketch) continue;
    if (dist(u, w.bases[0]) > BASE_RADIUS) { b.away.add(u.id); continue; }
    const back = b.away.has(u.id);
    if (!back && (w.tick + u.id) % MERGE_EVERY !== 0) continue;
    const got = mergeChart(b.chart, u.sketch);
    u.sketch = emptyChart();
    b.away.delete(u.id);
    if (back) meetAtKeep(w, b, u);
    if (got.changed) b.chartVersion++;
    if (!back || (got.newTiles < WORTHWHILE_TILES && got.newMarks === 0)) continue;
    const seen = got.newMarks === 0 ? '' : got.newMarks === 1 ? ' Siinä on yksi uusi vihollinen.' : ` Siinä on ${got.newMarks} uutta vihollista.`;
    say(w, b, `Scout palasi ja toi piirroksen.${seen}`, 'good', u);
  }
}

/** Piirroksen luovutuksesta tiedetään, että scout oli linnalla, vaikka pääkomentaja olisi muualla. */
function meetAtKeep(w: World, b: Belief, u: Unit): void {
  const g = b.ghosts.get(u.id);
  if (!g || g.live) return;
  g.x = g.px = u.x; g.y = g.py = u.y;
  g.hp = u.hp; g.state = stateOf(u); g.seenAt = w.tick; g.missing = false;
  const ahead = aheadOf(u);
  const unheard = g.route.filter((leg) => !u.received.has(leg.seq));
  g.route = ahead.length ? [{ seq: u.orderSeq, chart: u.claimed, points: ahead }, ...unheard] : unheard;
  const goal = u.active?.points.at(-1);
  g.trip = goal && u.active!.leg === u.active!.points.length - 1 && dist(goal, w.bases[0]) <= BASE_RADIUS ? null : tripOf(w, u, u);
}

function lightTerrain(w: World, b: Belief): void {
  const keep = w.bases[0];
  b.lights = [{ x: keep.x, y: keep.y, px: keep.x, py: keep.y, r: KEEP_SIGHT }];
  let news = w.tick === 0 && reveal(w, b, keep, KEEP_SIGHT);
  for (const g of b.ghosts.values()) {
    if (!g.live) continue;
    b.lights.push({ x: g.x, y: g.y, px: g.px, py: g.py, r: STATS[g.kind].sight });
    if (Math.abs(g.x - g.litX) + Math.abs(g.y - g.litY) < 0.25) continue;
    g.litX = g.x; g.litY = g.y;
    if (reveal(w, b, g, STATS[g.kind].sight)) news = true;
  }
  if (news) b.liveTerrainVersion++;
}

function reveal(w: World, b: Belief, at: Vec, sight: number): boolean {
  const r = sight + 0.75; // myös ruudut, joihin valon reuna vain osuu
  let news = false;
  for (let y = Math.max(0, Math.floor(at.y - r)); y <= Math.min(MAP_SIZE - 1, Math.floor(at.y + r)); y++) {
    for (let x = Math.max(0, Math.floor(at.x - r)); x <= Math.min(MAP_SIZE - 1, Math.floor(at.x + r)); x++) {
      const dx = x + 0.5 - at.x, dy = y + 0.5 - at.y, i = idx(x, y);
      if (b.liveTerrain[i] !== T.UNKNOWN || dx * dx + dy * dy > r * r) continue;
      b.liveTerrain[i] = w.terrain[i];
      news = true;
    }
  }
  return news;
}

function seeEnemies(w: World, b: Belief): void {
  const lit = (p: Vec): boolean => b.lights.some((l) => dist(l, p) <= l.r);
  b.enemies = [];
  for (const u of w.units) {
    if (u.team !== 1 || !lit(u)) continue;
    b.enemies.push({
      id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.px, py: u.py,
      hp: Math.ceil(u.hp), maxHp: STATS[u.kind].hp, state: stateOf(u),
    });
  }
  // Lyönti näytetään vain, kun sen molemmat päät ovat valossa: muuten nuoli paljastaisi ampujan.
  b.hits = w.hits.filter((h) => lit(h.from) && lit(h.to)).map((h) => ({ kind: h.kind, from: vec(h.from), to: vec(h.to) }));

  const chief = w.commanders[0];
  if (chief.attackedAt === w.tick && w.tick - b.chiefAlarmAt > ALARM_GAP) {
    b.chiefAlarmAt = w.tick;
    say(w, b, 'Pääkomentajan kimppuun on hyökätty!', 'bad', chief);
  }
  const atBase = b.enemies.find((e) => dist(e, w.bases[0]) <= NEAR_BASE);
  if (atBase) {
    if (w.tick - b.alarmAt > ALARM_GAP) say(w, b, 'Tukikohdan lähellä näkyy vihollisia.', 'bad', atBase);
    b.alarmAt = w.tick;
  }
  const inField = b.enemies.find((e) => dist(e, w.bases[0]) > NEAR_BASE);
  if (inField) {
    if (w.tick - b.fieldAlarmAt > ALARM_GAP) say(w, b, 'Pääkomentajan lähellä näkyy vihollisia.', 'bad', inField);
    b.fieldAlarmAt = w.tick;
  }
}

// ---- Myöhässä oleva lähetti ----

/** Matkan pituus pelaajan kartalla. */
function knownDistance(chart: Uint8Array, a: Vec, b: Vec): number {
  const direct = dist(a, b);
  if (direct < 4) return direct;
  let sum = 0, prev = -1;
  for (const t of findPath(chart, a, b)) {
    sum += prev >= 0 && t % MAP_SIZE !== prev % MAP_SIZE && Math.floor(t / MAP_SIZE) !== Math.floor(prev / MAP_SIZE) ? Math.SQRT2 : 1;
    prev = t;
  }
  return Math.max(sum, direct);
}

/** Kuinka monessa askeleessa lähetin pitäisi ehtiä takaisin. Perustuu vain siihen, mitä pelaaja tietää. */
function tripLimit(b: Belief, chief: Vec, targets: Ghost[]): number {
  const chart = planningMap(b);
  // Samalla käskyllä lähteneet kulkevat yhdessä, joten heistä riittää yksi.
  const legOf = (g: Ghost): number => g.route.at(-1)?.seq ?? 0;
  const rest = targets.filter((g, i) => legOf(g) === 0 || targets.findIndex((o) => legOf(o) === legOf(g)) === i);
  let at: Vec = chief, length = 0;
  while (rest.length > 0) {
    const next = rest.reduce((p, q) => (dist(at, q) < dist(at, p) ? q : p));
    rest.splice(rest.indexOf(next), 1);
    length += knownDistance(chart, at, next);
    at = next;
    for (const leg of next.route) for (const p of leg.points) { length += knownDistance(leg.chart, at, p); at = p; }
  }
  const back = knownDistance(chart, at, chief);
  return Math.ceil(((length + back) / STATS.messenger.speed) * LATE_FACTOR) + LATE_EXTRA;
}

/** Kertoo kerran jokaisesta lähetistä, joka ei ole palannut ajoissa. Ei erota kuollutta myöhästyneestä. */
function noticeLate(w: World, b: Belief): void {
  const late = b.expected.filter((e) => w.tick >= e.dueAt);
  if (late.length === 0) return;
  b.expected = b.expected.filter((e) => w.tick < e.dueAt);
  for (const e of late) {
    const known = e.unitIds.map((id) => b.ghosts.get(id)).find((g) => g !== undefined);
    say(w, b, 'Lähettiä ei ole kuulunut takaisin.', 'bad', known ?? e.at);
  }
}

// ---- Lähetin kertomus ----

const STATE_TEXT: Record<UnitState, [string, string]> = {
  blocked: ['joukko oli pysähtynyt, reitti oli poikki', 'joukkoa oli pysähtynyt, reitti oli poikki'],
  fighting: ['joukko oli taistelussa', 'joukkoa oli taistelussa'],
  moving: ['joukko oli matkalla', 'joukkoa oli matkalla'],
  idle: ['joukko oli paikallaan', 'joukkoa oli paikallaan'],
};

/** Lähetti on palannut: vasta nyt pelaaja saa tietää, mitä se näki. */
export function hearCourier(w: World, b: Belief, courier: Unit): void {
  const c = courier.courier!;
  const seq = c.order.seq;
  const query = isQuery(c.order);
  b.ghosts.delete(courier.id);
  b.expected = b.expected.filter((e) => e.courierId !== courier.id);

  for (const r of c.reports) {
    const g = b.ghosts.get(r.unitId);
    dropPending(b, r.unitId, (o) => o.seq === seq);
    if (!g || g.live || r.tick < g.seenAt) continue;
    g.x = g.px = r.x; g.y = g.py = r.y;
    g.hp = r.hp; g.state = r.state; g.stance = r.stance; g.fight = r.fight;
    g.seenAt = r.tick; g.missing = false;
    g.trip = r.trip;
    const later = g.route.filter((leg) => leg.seq > seq);
    g.route = r.ahead.length ? [{ seq, chart: r.chart, points: r.ahead }, ...later] : later;
  }

  let lost = 0;
  let lostAt: Vec | undefined;
  for (const id of c.lost) {
    const g = b.ghosts.get(id);
    dropPending(b, id, (o) => o.seq === seq);
    if (!g || g.live || g.seenAt > c.sentAt) continue;
    g.missing = true;
    g.trip = null; // koko reitti on katsottu, eikä joukkoa ollut siellä
    lost++;
    lostAt ??= g;
  }

  const n = c.reports.length;
  const where = n > 0 ? c.reports[0] : undefined;
  if (n > 0 && !query) say(w, b, n === 1 ? 'Lähetti palasi: käsky meni perille.' : `Lähetti palasi: käsky meni perille ${n} joukolle.`, 'good', where);
  for (const state of ['blocked', 'fighting', 'moving', 'idle'] as const) {
    const those = c.reports.filter((r) => r.before === state);
    if (those.length === 0 || (!query && (state === 'moving' || state === 'idle'))) continue;
    let text = those.length === 1 ? STATE_TEXT[state][0] : `${those.length} ${STATE_TEXT[state][1]}`;
    const left = query && state === 'moving' ? Math.round(Math.max(...those.map(distanceLeft))) : 0;
    if (left > 0) text += `, perille oli noin ${left} ruutua`;
    say(w, b, `Lähetti kertoo: ${text}.`, state === 'blocked' || state === 'fighting' ? 'bad' : 'info', those[0]);
  }
  if (lost > 0) say(w, b, lost === 1 ? 'Lähetti palasi, mutta ei löytänyt joukkoa.' : `Lähetti palasi, mutta ei löytänyt ${lost} joukkoa.`, 'bad', lostAt);
}


function distanceLeft(r: { x: number; y: number; ahead: Vec[] }): number {
  let sum = 0;
  let from: Vec = r;
  for (const p of r.ahead) { sum += dist(from, p); from = p; }
  return sum;
}
