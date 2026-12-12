// Palaava scout ja sen valmiiksi väärennetty piirros. Odottaa poissa näkyvistä, kunnes päärakennus on valmis.
import { drawDisc, emptyChart } from './chart';
import { forge, type Edit } from './forge';
import type { BridgeSite } from './mapgen';
import { makeOrder, receiveOrder } from './orders';
import { findPath, slotsAround } from './path';
import { centreOf, centreOfTile, nearestMain } from './places';
import { MAP_SIZE, T, idx, passable, type UnitKind, type Vec } from './types';
import { drawBuildings } from './scouts';
import { STATS, isSoldier } from './units';
import { addUnit, dist, tileOf, vec, type Building, type Unit, type World } from './world';
import { BUILDINGS } from './data';

const FAKE_ARMY: UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'swordsman', 'archer', 'archer', 'archer', 'archer'];
const WALK = { min: 22, max: 62, ideal: 34 }; // matka kotiin askelruutuina. Scout kulkee pisimmänkin noin 16 sekunnissa.
const DARK_MARGIN = 2.5;
const ENEMY_GAP = 12;

/** Mitä piirroksessa valehdeltiin. Kerrotaan vasta lopuksi. Tyhjä, kunnes scout on lähtenyt. */
export interface Deception { fakeBridgeTiles: number[]; fakeMarks: Vec[]; removedMarks: number }

export interface Envoy {
  unit: Unit | null; orderSeq: number;
  fake: BridgeSite; real: BridgeSite; // väärä silta ja oikea silta, jolla scout kävi
  fakeIds: number[];
  deception: Deception;
}

export const createEnvoy = (w: World, fake: BridgeSite, real: BridgeSite): Envoy => ({
  unit: null, orderSeq: 0, fake, real, fakeIds: FAKE_ARMY.map(() => w.nextId++),
  deception: { fakeBridgeTiles: [], fakeMarks: [], removedMarks: 0 },
});

/** Lähettää scoutin kotiin, kun päärakennus valmistuu, ja uudestaan, jos se ehti tuhoutua ennen perille pääsyä. */
export function stepEnvoy(w: World, e: Envoy): void {
  const u = e.unit;
  if (u && (!u.safe || u.dead || u.active || u.orderSeq !== e.orderSeq || w.tick % 10 !== 0)) return;
  const main = nearestMain(w, u ?? w.commanders[0]);
  if (!main) return;
  if (!u) { arrive(w, e, main); return; }
  sendHome(w, e, u, main, u.nav.slice());
}

function sendHome(w: World, e: Envoy, u: Unit, main: Building, chart: Uint8Array): void {
  const order = makeOrder(w, { unitIds: [u.id], kind: 'move', points: [centreOf(main)], strength: 1 }, [u], chart);
  receiveOrder(w, u, order);
  e.orderSeq = order.seq;
}

/** Pimeä ja rauhallinen paikka sopivan kävelymatkan päässä, mieluiten tutkitun sillan suunnalla. */
function hidingPlace(w: World, main: Building, towards: Vec): Vec {
  const lights: { p: Vec; r: number }[] = w.buildings.filter((b) => b.team === 0 && b.done).map((b) => ({ p: centreOf(b), r: BUILDINGS[b.kind].light }));
  for (const u of w.units) if (u.team === 0) lights.push({ p: u, r: STATS[u.kind].sight });
  const foes = w.units.filter((u) => u.team === 1);
  const start = tileOf(slotsAround(w.terrain, centreOf(main), 1)[0]);
  const steps = new Map<number, number>([[start, 0]]);
  let best = centreOfTile(start), bestScore = Infinity;
  for (const [t, d] of steps) {
    const p = centreOfTile(t);
    if (d > WALK.max) break;
    if (!lights.some((l) => dist(l.p, p) <= l.r + DARK_MARGIN)) {
      const score = Math.abs(d - WALK.ideal) + dist(p, towards) * 0.3 + (d < WALK.min ? 50 : 0) + (foes.some((f) => dist(f, p) < ENEMY_GAP) ? 200 : 0);
      if (score < bestScore) { best = p; bestScore = score; }
    }
    const x = t % MAP_SIZE, y = Math.floor(t / MAP_SIZE);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const n = idx(nx, ny);
      if (passable(w.terrain[n]) && !steps.has(n)) steps.set(n, d + 1);
    }
  }
  return best;
}

function arrive(w: World, e: Envoy, main: Building): void {
  const { fake, real } = e;
  const sight = STATS.scout.sight;
  const home = slotsAround(w.terrain, centreOf(main), 1)[0];

  // Todellinen kierros: kotoa väärälle paikalle ja siitä oikealle sillalle. Piirros on tältä hetkeltä,
  // joten se on uudempi kuin mikään, mitä pelaajan kartalla jo on.
  const sketch = emptyChart();
  const walk = [...findPath(w.terrain, home, fake.near), ...findPath(w.terrain, fake.near, real.near)].map(centreOfTile);
  const looks = walk.filter((_, i) => i % 2 === 0).concat([fake.near, real.near, centreOfTile(real.tiles[Math.floor(real.tiles.length / 2)])]);
  for (const p of looks) drawDisc(sketch, w.terrain, p.x, p.y, sight, w.tick);
  drawDisc(sketch, w.terrain, fake.far.x, fake.far.y, 4, w.tick);
  for (const p of looks) drawBuildings(w, sketch, p, sight);
  for (const o of w.units) {
    if (o.team === 1 && looks.some((p) => dist(p, o) <= sight)) sketch.marks.set(o.id, { id: o.id, kind: o.kind, x: o.x, y: o.y, tick: w.tick });
  }

  // Scout itse tietää totuuden ja koko kotimatkan.
  const start = hidingPlace(w, main, real.near);
  const nav = emptyChart();
  nav.terrain.set(sketch.terrain);
  for (const t of [tileOf(start), ...findPath(w.terrain, start, home)]) drawDisc(nav, w.terrain, centreOfTile(t).x, centreOfTile(t).y, 3, w.tick);
  const scout = addUnit(w, 0, 'scout', start, nav.terrain);
  scout.safe = true;
  e.unit = scout;
  sendHome(w, e, scout, main, nav.terrain.slice());

  // Väärennös
  const edits: Edit[] = fake.tiles.map((tile) => ({ type: 'terrain', tile, value: T.BRIDGE }));
  const middle = centreOfTile(fake.tiles[Math.floor(fake.tiles.length / 2)]);
  let removedMarks = 0;
  for (const m of sketch.marks.values()) {
    if (isSoldier(m.kind) && dist(m, middle) < 12 && dist(m, middle) < dist(m, real.far)) { edits.push({ type: 'removeMark', id: m.id }); removedMarks++; }
  }
  const taken = [...sketch.marks.values()];
  const spots = slotsAround(w.terrain, real.far, 40)
    .filter((s, i, all) => all.findIndex((o) => o.x === s.x && o.y === s.y) === i)
    .filter((s) => sketch.seenAt[tileOf(s)] >= 0 && dist(s, real.far) > 1 && !taken.some((m) => dist(m, s) < 0.9))
    .filter((_, i) => i % 2 === 0)
    .slice(0, FAKE_ARMY.length);
  const fakeMarks: Vec[] = spots.map((s) => ({ x: s.x + w.rng.range(-0.3, 0.3), y: s.y + w.rng.range(-0.3, 0.3) }));
  fakeMarks.forEach((p, i) => edits.push({ type: 'addMark', mark: { id: e.fakeIds[i], kind: FAKE_ARMY[i], x: p.x, y: p.y, tick: w.tick } }));
  forge(sketch, edits);
  scout.sketch = sketch;
  e.deception = { fakeBridgeTiles: fake.tiles.slice(), fakeMarks: fakeMarks.map(vec), removedMarks };
}

/** Väärennökset lauseina ottelun loppuun. */
export function liesOf(e: Envoy): string[] {
  const { fakeBridgeTiles, fakeMarks, removedMarks } = e.deception;
  if (fakeBridgeTiles.length === 0) return ['Palaavan scoutin piirros oli väärennetty, mutta scout ei ehtinyt tuoda sitä.'];
  const lies = [
    'Scoutin piirroksessa oli silta kohdassa, jossa siltaa ei ole.',
    `Oikean sillan luona ei ollut piirrokseen merkittyä ${fakeMarks.length} joukon armeijaa.`,
  ];
  if (removedMarks > 0) {
    lies.push(removedMarks === 1
      ? 'Väärän sillan läheltä oli pyyhitty pois yksi oikea vihollinen.'
      : `Väärän sillan läheltä oli pyyhitty pois ${removedMarks} oikeaa vihollista.`);
  }
  return lies;
}
