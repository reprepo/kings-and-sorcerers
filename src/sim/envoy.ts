// Alussa palaava scout ja sen mukana velhon oppilas. Ne odottavat poissa näkyvistä, kunnes päärakennus on valmis.
// Harjoitusottelussa scoutin piirros on väärennetty.
import { formatLieMsg, type LieMsg } from '../i18n';
import { drawDisc, emptyChart } from './chart';
import { lieUnits } from './deceit';
import { forge, type Edit } from './forge';
import type { BridgeSite } from './mapgen';
import { makeOrder, receiveOrder } from './orders';
import { findPath, slotsAround } from './path';
import { sameIsland } from './regions';
import { disembark, embark } from './transport';
import { atMain, centreOf, centreOfTile, nearestMain } from './places';
import { MAP_SIZES, T, idx, passable, type Chart, type Mark, type PlayerId, type RevealLie, type UnitKind, type Vec } from './types';
import { drawBuildings } from './scouts';
import { STATS, isSoldier } from './units';
import { noticeable } from './weapons';
import { addUnit, dist, tileOf, vec, type Building, type Unit, type World } from './world';
import { BUILDINGS } from './data';

const FAKE_ARMY: UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'archer', 'archer', 'archer', 'archer'];
const WALK = { min: 22, max: 62, ideal: 34 }; // matka kotiin askelruutuina. Scout kulkee pisimmänkin noin 16 sekunnissa.
const LARGE_EXPLORE = { steps: 60, radius: 45 }; // suurilla kartoilla (suuri, hyvin suuri, massiivinen) rajattu tutkimusmatka
const BOAT = { min: 5, max: 11 };     // Saaristossa vene lähtee näin monen vesiruudun päästä rannasta
const DARK_MARGIN = 2.5;
const ENEMY_GAP = 12;

/** Mitä piirroksessa valehdeltiin. Kerrotaan vasta lopuksi. Tyhjä, kunnes scout on lähtenyt, ja aina, jos piirros on tosi. */
export interface Deception { fakeBridgeTiles: number[]; fakeMarks: Pick<Mark, 'kind' | 'x' | 'y'>[]; removedMarks: number; gone?: Mark[] } // gone = pyyhityt merkinnät

export interface Envoy {
  owner: PlayerId; unit: Unit | null;
  pupil: Unit | null;                 // velhon oppilas, joka kulkee scoutin rinnalla samaa vauhtia
  orders: number[];                   // kotiinpaluukäskyt: muu käsky on pelaajan oma
  fake: BridgeSite; real: BridgeSite; // paikka, jossa siltaa ei ole, ja silta, jolla scout kävi. near on omistajan puolella.
  // Saaristossa scout soutaa ja oppilas istuu hänen veneessään rantaan asti (stepAshore). Siltoja ei ole: fake ja real ovat oman saaren rantoja kahden lähimmän vapaan saaren suunnalla (tiles on tyhjä).
  fakeIds: number[] | null;           // väärennetyn armeijan merkinnät, null = piirros on tosi
  deception: Deception;
}

export const createEnvoy = (w: World, owner: PlayerId, fake: BridgeSite, real: BridgeSite, forged: boolean): Envoy => ({
  owner, unit: null, pupil: null, orders: [], fake, real, fakeIds: forged ? FAKE_ARMY.map(() => w.players[owner].ids.next++) : null,
  deception: { fakeBridgeTiles: [], fakeMarks: [], removedMarks: 0 },
});

/** Lähettää scoutin ja oppilaan kotiin, kun päärakennus valmistuu, ja uudestaan, jos se ehti tuhoutua ennen perille pääsyä. */
export function stepEnvoy(w: World, e: Envoy): void {
  const { unit, pupil } = e;
  // Scoutin turva päättyy, kun piirros on perillä (belief.ts), oppilaan kotona tai pelaajan omaan käskyyn.
  // Veneessä istuva oppilas ei saa omia käskyjä: vain scoutia ohjataan, kunnes se on rannassa.
  const riding = unit !== null && pupil !== null && pupil.aboard === unit.id && !stepAshore(w, e, unit, pupil);
  if (!riding && pupil?.safe && (!e.orders.includes(pupil.orderSeq) || atMain(w, pupil))) pupil.safe = false;
  if (w.players[e.owner].heir !== null) return;
  if (!unit) {
    const main = nearestMain(w, e.owner, w.players[e.owner].king);
    if (main) arrive(w, e, main);
    return;
  }
  if (w.tick % 10 !== 0) return;
  // Merelle toimettomaksi jäänyt scout vie oppilaan kotirantaan, vaikka pelaajan oma käsky olisi katkaissut kotimatkan:
  // muuten oppilas istuisi veneessä, kunnes scout sattuu käymään maissa.
  const lost = [unit, riding ? null : pupil].filter((u): u is Unit => u !== null && u.safe && !u.dead && !u.active
    && (e.orders.includes(u.orderSeq) || (riding && u === unit && u.rowing && !u.current && u.queue.length === 0)));
  const main = lost.length > 0 ? nearestMain(w, e.owner, lost[0]) : null;
  if (main) sendHome(w, e, lost, main, lost[0].nav.slice());
}

/**
 * Saaristossa oppilas istuu scoutin veneessä ja nousee maihin, kun scout on päässyt rantaan. Loppumatka kävellään omia reittejä.
 * false = oppilas on yhä kyydissä.
 */
function stepAshore(w: World, e: Envoy, scout: Unit, pupil: Unit): boolean {
  if (scout.dead || scout.rowing) return false;
  const main = nearestMain(w, e.owner, scout);
  // Mieluiten kuiva maa scoutin vierestä: rannan viereinen paikka voi olla vettä tai toinen saari.
  const at = slotsAround(w.ground[scout.team], scout, 6).find((p) => dist(p, scout) > 0.5 && sameIsland(w.regions, scout, p)) ?? vec(scout);
  scout.cargo = scout.cargo.filter((id) => id !== pupil.id);
  disembark(w, pupil, at);
  // Pelaajan muualle ohjaama scout voi rantautua toiselle saarelle: sieltä ei kävellä kotiin, ja oppilas jää pelaajan ohjattavaksi.
  const home = main ? slotsAround(w.ground[scout.team], centreOf(main), 1)[0] : undefined;
  if (main && home && !sameIsland(w.regions, pupil, home)) pupil.safe = false;
  else if (main && !pupil.active && !pupil.current) sendHome(w, e, [pupil], main, pupil.nav.slice());
  return true;
}

function sendHome(w: World, e: Envoy, units: Unit[], main: Building, chart: Uint8Array): void {
  const order = makeOrder(w, e.owner, { unitIds: units.map((u) => u.id), kind: 'move', points: [centreOf(main)] }, units, chart);
  for (const u of units) receiveOrder(w, u, order);
  e.orders.push(order.seq);
}

/** Pimeä ja rauhallinen paikka sopivan kävelymatkan päässä, mieluiten tutkitun sillan suunnalla. */
function hidingPlace(w: World, main: Building, towards: Vec): Vec {
  const N = w.mapSize, { owner, team } = main, ground = w.ground[team];
  const lights: { p: Vec; r: number }[] = w.buildings.filter((b) => b.owner === owner && b.done).map((b) => ({ p: centreOf(b), r: BUILDINGS[b.kind].light }));
  for (const u of w.units) if (u.owner === owner) lights.push({ p: u, r: STATS[u.kind].sight });
  const foes = w.units.filter((u) => u.team !== team && !u.dived);
  const litNear = binned(lights, (l) => l.p, (l) => l.r + DARK_MARGIN, N), foesNear = binned(foes, (f) => f, () => ENEMY_GAP, N);
  const start = tileOf(slotsAround(ground, centreOf(main), 1)[0], N);
  const steps = new Map<number, number>([[start, 0]]);
  let best = centreOfTile(start, N), bestScore = Infinity;
  for (const [t, d] of steps) {
    const p = centreOfTile(t, N);
    if (d > WALK.max) break;
    if (!litNear(p).some((l) => dist(l.p, p) <= l.r + DARK_MARGIN)) {
      const score = Math.abs(d - WALK.ideal) + dist(p, towards) * 0.3 + (d < WALK.min ? 50 : 0) + (foesNear(p).some((f) => dist(f, p) < ENEMY_GAP) ? 200 : 0);
      if (score < bestScore) { best = p; bestScore = score; }
    }
    const x = t % N, y = Math.floor(t / N);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = idx(nx, ny, N);
      if (passable(ground[n]) && !steps.has(n)) steps.set(n, d + 1);
    }
  }
  return best;
}

/** Veneen lähtöpaikka: pimeä vesiruutu lyhyen soutumatkan päässä rannasta, joka on sopivan kävelymatkan päässä kotoa.
 *  null = sopivaa vettä ei ole, jolloin tullaan maitse. */
function boatPlace(w: World, main: Building, towards: Vec): Vec | null {
  const N = w.mapSize, { owner, team } = main, ground = w.ground[team], N2 = N * N;
  const lights: { p: Vec; r: number }[] = w.buildings.filter((b) => b.owner === owner && b.done).map((b) => ({ p: centreOf(b), r: BUILDINGS[b.kind].light }));
  for (const u of w.units) if (u.owner === owner) lights.push({ p: u, r: STATS[u.kind].sight });
  const foes = w.units.filter((u) => u.team !== team && !u.dived);
  const spread = (from: Map<number, number>, open: (t: number) => boolean, max: number): Map<number, number> => {
    for (const [t, d] of from) {
      if (d >= max) continue;
      const x = t % N;
      for (const n of [x + 1 < N ? t + 1 : -1, x > 0 ? t - 1 : -1, t + N < N2 ? t + N : -1, t - N]) if (n >= 0 && !from.has(n) && open(n)) from.set(n, d + 1);
    }
    return from;
  };
  const walked = spread(new Map([[tileOf(slotsAround(ground, centreOf(main), 1)[0], N), 0]]), (t) => passable(ground[t]), WALK.max);
  // Leveyshaku rannasta merelle: kävelymatka tasoittaa rannat, joten vesiruudun arvo on sen rannan kävelymatka.
  const beach = new Map<number, number>(), row = new Map<number, number>();
  for (const [t, d] of walked) for (const n of [t + 1, t - 1, t + N, t - N]) {
    if (n < 0 || n >= N2 || Math.abs((n % N) - (t % N)) > 1 || ground[n] !== T.WATER || beach.has(n)) continue;
    beach.set(n, d); row.set(n, 1);
  }
  const from = new Map([...beach.keys()].map((t) => [t, t] as const));
  let best: Vec | null = null, bestScore = Infinity;
  for (const [t, r] of row) {
    const p = centreOfTile(t, N), walk = beach.get(from.get(t)!)!;
    if (r >= BOAT.min && !lights.some((l) => dist(l.p, p) <= l.r + DARK_MARGIN)) {
      const score = Math.abs(walk + r * 2 - WALK.ideal) + dist(p, towards) * 0.3 + (foes.some((f) => dist(f, p) < ENEMY_GAP) ? 200 : 0);
      if (score < bestScore) { best = p; bestScore = score; }
    }
    if (r >= BOAT.max) continue;
    const x = t % N;
    for (const n of [x + 1 < N ? t + 1 : -1, x > 0 ? t - 1 : -1, t + N < N2 ? t + N : -1, t - N]) {
      if (n >= 0 && !row.has(n) && ground[n] === T.WATER) { row.set(n, r + 1); from.set(n, from.get(t)!); }
    }
  }
  return best;
}

/** Kohteet soluihin, joihin niiden ulottuma (ja ruudun vara) yltää: kysely palauttaa pisteen solun kohteet, joiden joukossa
 *  ovat varmasti kaikki ulottuman sisällä olevat. Säästää satojen valojen ja vihollisten läpikäynnin jokaiselle ruudulle. */
function binned<X>(items: readonly X[], at: (x: X) => Vec, reach: (x: X) => number, N: number): (p: Vec) => X[] {
  const CELL = 8, side = Math.ceil(N / CELL), cells: X[][] = Array.from({ length: side * side }, () => []);
  const cell = (v: number): number => Math.max(0, Math.min(side - 1, Math.floor(v / CELL)));
  for (const x of items) {
    const p = at(x), r = reach(x) + 1;
    for (let cy = cell(p.y - r); cy <= cell(p.y + r); cy++) for (let cx = cell(p.x - r); cx <= cell(p.x + r); cx++) cells[cy * side + cx].push(x);
  }
  return (p) => cells[cell(p.y) * side + cell(p.x)];
}

function arrive(w: World, e: Envoy, main: Building): void {
  const N = w.mapSize, { fake, real } = e, { team } = main, ground = w.ground[team];
  const sight = STATS.scout.sight;
  const home = slotsAround(ground, centreOf(main), 1)[0];

  // Todellinen kierros: kotoa siltaa vailla olevalle rannalle ja siitä oikealle sillalle. Piirros on tältä hetkeltä,
  // joten se on uudempi kuin mikään, mitä pelaajan kartalla jo on. Suurilla kartoilla reitti rajataan keskikokoista vastaavaan matkaan.
  const sketch = emptyChart(N);
  const toFake = findPath(ground, home, fake.near).map((t) => centreOfTile(t, N));
  const fakeToReal = findPath(ground, fake.near, real.near).map((t) => centreOfTile(t, N));
  const fullWalk = [...toFake, ...fakeToReal];
  const capped = N >= MAP_SIZES.large;
  let walk = fullWalk;
  let reachedFake = true;
  let reachedReal = true;
  if (capped) {
    walk = [];
    for (const p of fullWalk) {
      if (walk.length >= LARGE_EXPLORE.steps || dist(home, p) > LARGE_EXPLORE.radius) break;
      walk.push(p);
    }
    reachedFake = walk.length >= toFake.length && dist(home, fake.near) <= LARGE_EXPLORE.radius;
    reachedReal = reachedFake && walk.length >= fullWalk.length && dist(home, real.near) <= LARGE_EXPLORE.radius;
  }
  const looks = walk.filter((_, i) => i % 2 === 0);
  if (capped && walk.length > 0 && looks[looks.length - 1] !== walk[walk.length - 1]) looks.push(walk[walk.length - 1]);
  if (reachedFake) looks.push(fake.near);
  if (reachedReal) looks.push(real.near, ...(real.tiles.length > 0 ? [centreOfTile(real.tiles[Math.floor(real.tiles.length / 2)], N)] : []));
  for (const p of looks) drawDisc(sketch, ground, p.x, p.y, sight, w.tick);
  if (reachedFake) drawDisc(sketch, ground, fake.far.x, fake.far.y, 4, w.tick);
  for (const p of looks) drawBuildings(w, sketch, team, p, sight);
  for (const o of w.units) {
    if (o.team !== team && noticeable(w, o) && looks.some((p) => dist(p, o) <= sight)) sketch.marks.set(o.id, { id: o.id, kind: o.kind, x: o.x, y: o.y, tick: w.tick });
  }

  // Scout itse tietää totuuden ja koko kotimatkan.
  const towards = capped ? (walk[walk.length - 1] ?? fake.near) : real.near;
  const afloat = w.mapKind === 'archipelago' ? boatPlace(w, main, towards) : null;
  const start = afloat ?? hidingPlace(w, main, towards);
  const nav = emptyChart(N);
  nav.terrain.set(sketch.terrain);
  for (const t of [tileOf(start, N), ...findPath(ground, start, home, afloat ? 'row' : 'walk')]) {
    const p = centreOfTile(t, N);
    drawDisc(nav, ground, p.x, p.y, 3, w.tick);
  }
  const scout = addUnit(w, e.owner, 'scout', start, nav.terrain);
  scout.safe = true;
  scout.sketch = sketch;
  e.unit = scout;
  const beside = afloat ? start : slotsAround(ground, start, 2).find((p) => dist(p, start) > 0.5) ?? start;
  const pupil = addUnit(w, e.owner, 'apprentice', beside, nav.terrain.slice());
  pupil.safe = true;
  e.pupil = pupil;
  if (afloat) {
    scout.rowing = true;
    embark(scout, pupil);
    sendHome(w, e, [scout], main, nav.terrain.slice());
  } else sendHome(w, e, [scout, pupil], main, nav.terrain.slice());

  if (e.fakeIds) falsify(w, e, e.fakeIds, sketch, reachedFake, reachedReal);
}

/** Lisää piirrokseen sillan paikkaan, jossa sitä ei ole, ja armeijan oikean sillan luo, jos scout ylsi niille. */
function falsify(w: World, e: Envoy, ids: number[], sketch: Chart, reachedFake: boolean, reachedReal: boolean): void {
  if (!reachedFake && !reachedReal) return;
  const N = w.mapSize, { fake, real } = e;
  const edits: Edit[] = [];
  const fakeBridgeTiles: number[] = [];
  const gone: Mark[] = [];
  if (reachedFake) {
    for (const tile of fake.tiles) edits.push({ type: 'terrain', tile, value: T.BRIDGE });
    fakeBridgeTiles.push(...fake.tiles);
    const middle = centreOfTile(fake.tiles[Math.floor(fake.tiles.length / 2)], N);
    for (const m of sketch.marks.values()) {
      if (isSoldier(m.kind) && dist(m, middle) < 12 && dist(m, middle) < dist(m, real.far)) { edits.push({ type: 'removeMark', id: m.id }); gone.push({ ...m }); }
    }
  }
  let fakeMarks: Vec[] = [];
  if (reachedReal) {
    const taken = [...sketch.marks.values()];
    const spots = slotsAround(w.ground[w.players[e.owner].team], real.far, 40)
      .filter((s, i, all) => all.findIndex((o) => o.x === s.x && o.y === s.y) === i)
      .filter((s) => sketch.seenAt[tileOf(s, N)] >= 0 && dist(s, real.far) > 1 && !taken.some((m) => dist(m, s) < 0.9))
      .filter((_, i) => i % 2 === 0)
      .slice(0, FAKE_ARMY.length);
    fakeMarks = spots.map((s) => ({ x: s.x + w.rng.range(-0.3, 0.3), y: s.y + w.rng.range(-0.3, 0.3) }));
    fakeMarks.forEach((p, i) => edits.push({ type: 'addMark', mark: { id: ids[i], kind: FAKE_ARMY[i], x: p.x, y: p.y, tick: w.tick } }));
  }
  if (edits.length > 0) forge(sketch, edits);
  e.deception = { fakeBridgeTiles, fakeMarks: fakeMarks.map((p, i) => ({ kind: FAKE_ARMY[i], ...vec(p) })), removedMarks: gone.length, gone };
}

/** Tiedustelijan turva päättyy vasta, kun piirros on perillä (belief.ts, collectSketches). */
const isDelivered = (e: Envoy): boolean => !!e.unit && !e.unit.safe;

/** Väärennökset jäsenneltyinä viesteinä ottelun loppuun. */
export function lieEntriesOf(e: Envoy): LieMsg[] {
  if (!e.fakeIds) return [];
  if (!e.unit) return [{ k: 'envoyUndelivered' }];
  const { fakeBridgeTiles, fakeMarks, removedMarks } = e.deception;
  const lies: LieMsg[] = [], late = isDelivered(e) ? {} : { undelivered: true as const };
  if (fakeBridgeTiles.length > 0) lies.push({ k: 'envoyFakeBridge', ...late });
  if (fakeMarks.length > 0) lies.push({ k: 'envoyFakeArmy', count: fakeMarks.length, ...late });
  if (removedMarks > 0) lies.push({ k: 'envoyRemovedMarks', count: removedMarks, ...late });
  return lies;
}

/** Samat väärennökset kartalla, samassa järjestyksessä kuin lieEntriesOf. faction = kenen joukkoja merkinnät esittävät. */
export function placesOf(w: World, e: Envoy): RevealLie[] {
  const { fakeBridgeTiles, fakeMarks, gone } = e.deception, me = w.players[e.owner];
  const faction = (w.players.find((p) => p.team !== me.team) ?? me).faction, delivered = isDelivered(e);
  return lieEntriesOf(e).map((m): RevealLie => {
    switch (m.k) {
      case 'envoyFakeBridge': return { delivered, tiles: fakeBridgeTiles.flatMap((t) => [t, T.BRIDGE]) };
      case 'envoyFakeArmy': return { delivered, units: lieUnits(fakeMarks, faction) };
      case 'envoyRemovedMarks': return { delivered, goneUnits: lieUnits(gone ?? [], faction) };
      default: return { delivered: false };
    }
  });
}

/** Väärennökset lauseina ottelun loppuun. */
export function liesOf(e: Envoy): string[] {
  return lieEntriesOf(e).map((m) => formatLieMsg(m));
}
