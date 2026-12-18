// Huijaaminen: vihollisen scoutien ja lähettien sieppaus, kartan ja käskyjen väärentäminen sekä valejoukot (docs/VAIHE3.md).
import { DECOY_MAX, FORGE, SPELLS } from '../sim/data';
import { T, idx, inMap, passable, type Chart, type MapEdit, type OwnView, type UnitKind, type Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, explore, gap, least, middle, openNear, pointOf, sum, toward, trace } from './geo';
import { foeBase, foesNear, minute, order, ownCount, powerOf, ready, unitCount, type Mind } from './mind';
import { foodOf, isSoldier, valueOf } from './stats';
import { guessFoe, otherRoute, rally, type War } from './war';

export interface Deceit {
  castAt: Map<number, number>; // kohde -> milloin siihen on viimeksi yritetty loitsia
  forged: Set<number>;         // yksiköt, joiden piirros tai käsky on jo väärennetty
  launches: number;            // monennenko hyökkäyksen valejoukot on jo lähetetty
  movedAt: number; postAt: number;
  feint: boolean;              // valejoukot toista reittiä (true) vai armeijan edellä
}
export const createDeceit = (): Deceit => ({ castAt: new Map(), forged: new Set(), launches: 0, movedAt: 0, postAt: -1e9, feint: false });

const isCheap = (k: UnitKind): boolean => k === 'scout' || k === 'messenger';

// ---- Koulutus ----

export function trainTricksters(m: Mind): void {
  const { skill, game, v } = m;
  if (skill.tricks === 0 || m.tick - m.alarm < 15 * SECOND || sum(m.soldiers, (u) => foodOf(u.kind)) < 20) return;
  const fountain = ready(m, 'manaFountain')[0], sorcerers = unitCount(m, 'sorcerer');
  if (fountain && fountain.queue.length === 0) {
    const want = skill.tricks === 1 ? 2 : 1;
    if (sorcerers < want && v.resources.gold - 180 >= m.reserve.gold && game.canTrain(fountain.id, 'sorcerer') === 'ok') game.train(fountain.id, 'sorcerer');
  }
  const workshop = ready(m, 'workshop')[0], room = Math.round(DECOY_MAX * (skill.tricks === 1 ? 1 : 0.5)) - unitCount(m, 'decoy');
  if (workshop && room > 0 && workshop.queue.length < 2 && v.resources.gold - 30 >= m.reserve.gold && v.resources.wood - 60 >= m.reserve.wood && v.resources.gold > 250 && v.resources.wood > 150) for (let i = 0; i < Math.min(room, 3); i++) if (game.canTrain(workshop.id, 'decoy') === 'ok') game.train(workshop.id, 'decoy');
  m.outpost = skill.tricks === 1 && minute(m) > 8 && ready(m, 'manaFountain').length > 0 && ownCount(m, 'scoutTower') === 0 ? ambushSpot(m) : null;
}

/** Oman rannan paikka sillan luona, jota vihollisen scoutit ja lähetit kulkevat. */
function ambushSpot(m: Mind): Vec | null {
  const tiles = trace(explore(m.walk, foeBase(m), null), openNear(m.walk, m.home));
  let last = -1;
  tiles.forEach((t, i) => { if (m.land[t] === T.BRIDGE) last = i; });
  if (last < 0 || last + 7 >= tiles.length - 12) return null;
  const at = pointOf(tiles[last + 7], m.mapSize);
  return gap(at, m.home) < 42 * Math.max(1, m.mapSize / 96) && foesNear(m, at, 12, MINUTE).length === 0 ? at : null;
}

// ---- Joka ajatuksella ----

export function runDeceit(m: Mind, d: Deceit, w: War): void {
  if (m.skill.tricks === 0) return;
  const live = m.v.own.filter((u) => u.live && !u.thrall), sorcerers = live.filter((u) => u.kind === 'sorcerer');
  for (const u of m.v.own) if (u.thrall) useThrall(m, d, u, sorcerers);
  for (const u of sorcerers) if (!dodge(m, u)) ensnare(m, d, u);
  if (m.tick - d.postAt > 3 * SECOND) { d.postAt = m.tick; takePosts(m, sorcerers); }
  useDecoys(m, d, w, live.filter((u) => u.kind === 'decoy'));
}

/** Aseettomat väistävät vihollisia kotiin päin. */
function dodge(m: Mind, u: OwnView): boolean {
  const close = foesNear(m, u, 6.5, SECOND);
  if (close.length === 0 || powerOf(m, m.soldiers.filter((s) => s.live && gap(s, u) < 8)) > 120) return false;
  const f = least(close, (o) => gap(o, u))!, home = { x: m.home.x - m.front.x * 4, y: m.home.y - m.front.y * 4 };
  order(m, [u], 'move', [gap(u, m.home) > 9 ? home : toward(u, f, -7)], { strength: 3 });
  return true;
}

/** Väijytys sillan luona, kun siellä on torni ja manaa riittää. Muuten kodin etureunassa, jossa mana palautuu. */
function takePosts(m: Mind, sorcerers: OwnView[]): void {
  const tower = ready(m, 'scoutTower')[0], calm = m.tick - m.alarm > 20 * SECOND;
  const ambush = tower && calm && foesNear(m, centreOf(tower), 14, 20 * SECOND).length === 0 ? centreOf(tower) : null;
  const fountain = ready(m, 'manaFountain')[0], near = fountain ? centreOf(fountain) : m.home;
  const front = { x: m.home.x + m.front.x * 5, y: m.home.y + m.front.y * 5 }, base = gap(front, near) < 7 ? front : toward(near, front, 4);
  sorcerers.forEach((u, i) => {
    const away = ambush !== null && i === sorcerers.length - 1 && (u.mana ?? 0) >= (gap(u, ambush) < 6 ? 25 : 70);
    const post = away ? ambush! : base;
    if (u.state === 'idle' && gap(u, post) > 3) order(m, [u], 'move', [post]);
  });
}

/** Kaappaa lähelle tulevan scoutin, lähetin tai taistelussa vahvimman joukon. */
function ensnare(m: Mind, d: Deceit, u: OwnView): void {
  const mana = u.mana ?? 0;
  const worth = (kind: UnitKind): number => (kind === 'scout' ? 6 : kind === 'messenger' ? 8 : kind === 'spy' ? 4 : mana >= 85 && isSoldier(kind) && kind !== 'flyingWagon' ? valueOf(kind, m.v.enemyFaction) / 25 : -1);
  let best = 0, target = null;
  for (const e of m.v.enemies) {
    const value = worth(e.kind), away = gap(e, u);
    if (value < 0 || mana < (isCheap(e.kind) ? SPELLS.mindControl.cheapMana : SPELLS.mindControl.mana) || away > 13 || m.tick - (d.castAt.get(e.id) ?? -1e9) < 5 * SECOND) continue;
    const score = value - away * 0.35;
    if (score > best || target === null) { best = score; target = e; }
  }
  // Tavallinen taso huomaa tilaisuuden vain joskus.
  if (!target || (m.skill.tricks < 1 && m.dice.next() > 0.35)) { if (target) d.castAt.set(target.id, m.tick); return; }
  d.castAt.set(target.id, m.tick);
  m.game.command({ unitIds: [u.id], kind: 'cast', spell: 'mindControl', targetId: target.id, points: [], strength: 2 });
}

// ---- Hallittu yksikkö ----

function useThrall(m: Mind, d: Deceit, u: OwnView, sorcerers: OwnView[]): void {
  const t = u.thrall!, left = t.until - m.tick;
  if (isSoldier(u.kind)) {
    const foe = least(foesNear(m, u, 12, SECOND), (f) => gap(f, u));
    if (foe && u.state !== 'fighting') order(m, [u], 'attack', [foe], { stance: 'fireAtWill' });
    return;
  }
  if (d.forged.has(u.id)) { m.game.release(u.id); return; }
  const helper = least(sorcerers.filter((o) => gap(o, u) < 45), (o) => gap(o, u));
  if (t.edit) {
    const need = t.edit.what === 'order' ? FORGE.letterMana : FORGE.sketchMana;
    const readyCaster = sorcerers.some((o) => gap(o, u) <= FORGE.radius && (o.mana ?? 0) >= need);
    if (readyCaster) {
      const done = t.edit.what === 'order' ? rewriteOrder(m, u) : redraw(m, u);
      if (done) { d.forged.add(u.id); m.game.release(u.id); }
      return;
    }
    if (left < 3 * SECOND) return;
  }
  if (!helper || left < 3 * SECOND) return;
  if (m.tick - d.movedAt > SECOND) {
    d.movedAt = m.tick;
    order(m, [u], 'move', [helper], { strength: 3 });
    if (gap(helper, u) > FORGE.radius - 1) order(m, [helper], 'move', [{ x: u.x, y: u.y }]);
  }
}

/** Käsky vie vihollisen joukot kauas sekä heidän omasta että meidän kodistamme. */
function rewriteOrder(m: Mind, u: OwnView): boolean {
  const letter = m.game.openLetter(u.id);
  if (!letter) return false;
  const base = foeBase(m), corners = [{ x: m.home.x, y: base.y }, { x: base.x, y: m.home.y }];
  const at = least(corners, (c) => -gap(c, letter.at ?? letter.from))!;
  return m.game.forgeLetter(u.id, { kind: 'move', at: pointOf(openNear(m.land, at), m.mapSize), strength: 3 }) === 'ok';
}

/** Valheellinen piirros: sorcerer väärentää kartan vapaasti manalla. */
function redraw(m: Mind, u: OwnView): boolean {
  const sketch = m.game.openSketch(u.id);
  if (!sketch) return false;
  const weak = powerOf(m, m.soldiers.filter((s) => s.live)) < guessFoe(m) * 1.1, marks = [...sketch.marks.values()].filter((k) => isSoldier(k.kind));
  const edits: MapEdit[] = [];
  if (weak) edits.push(...ghostArmy(m, sketch, rally(m), 14 + Math.floor(m.dice.next() * 8), false));
  else {
    // Houkutellaan liian aikaiseen hyökkäykseen: armeija ja tornit katoavat kartalta.
    for (const k of marks) edits.push({ type: 'removeMark', id: k.id });
    for (const b of sketch.buildings.values()) if (b.kind === 'archerTower' || b.kind === 'cannonTower') edits.push({ type: 'removeBuilding', id: b.id });
  }
  edits.push(...moveBridge(m, sketch));
  return m.game.forgeSketch(u.id, edits) === 'ok';
}

/** Olematon armeija ruohikolle paikan ympärille. */
function ghostArmy(m: Mind, sketch: Chart, at: Vec, n: number, strong: boolean): MapEdit[] {
  const N = m.mapSize, out: MapEdit[] = [], kinds: UnitKind[] = strong ? [m.v.faction === 'brute' ? 'giant' : 'mole'] : ['swordsman', 'swordsman', 'archer', 'archer', 'spearman', 'cavalry'];
  for (let tries = 0; tries < n * 8 && out.length < n; tries++) {
    const p = { x: at.x + m.dice.range(-5, 5), y: at.y + m.dice.range(-5, 5) };
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    const cell = inMap(tx, ty, N) ? sketch.terrain[idx(tx, ty, N)] : T.UNKNOWN;
    if (passable(cell) && cell !== T.ICE) out.push({ type: 'addMark', kind: m.dice.pick(kinds), x: p.x, y: p.y });
  }
  return out;
}

/** Pyyhkii sillan, jota pitkin meille tullaan, ja piirtää toisen paikkaan, jossa sitä ei ole. */
function moveBridge(m: Mind, sketch: Chart): MapEdit[] {
  const N = m.mapSize, out: MapEdit[] = [], tiles = trace(explore(m.walk, foeBase(m), null), openNear(m.walk, m.home)).filter((t) => m.land[t] === T.BRIDGE);
  if (tiles.length === 0) return out;
  const old = pointOf(tiles[Math.floor(tiles.length / 2)], N), fake = fakeCrossing(m, sketch, old);
  if (!fake) return out;
  for (let i = 0; i < m.land.length; i++) if (sketch.terrain[i] === T.BRIDGE && gap(pointOf(i, N), old) < 8) out.push({ type: 'terrain', tile: i, value: T.WATER });
  for (const t of fake) out.push({ type: 'terrain', tile: t, value: T.BRIDGE });
  return out;
}

/** Kapea kohta joessa kaukana oikeista silloista: kolmen ruudun levyinen kaistale vettä, jonka päissä on ruohoa. */
function fakeCrossing(m: Mind, sketch: Chart, old: Vec): number[] | null {
  const N = m.mapSize, options: { tiles: number[]; score: number }[] = [], land = (t: number): number => (sketch.terrain[t] === T.UNKNOWN ? m.land[t] : sketch.terrain[t]);
  const base = foeBase(m);
  for (const [dx, dy] of [[1, 0], [0, 1]]) for (let y = 4; y < N - 4; y += 2) for (let x = 4; x < N - 4; x += 2) {
    if (land(idx(x, y, N)) !== T.GRASS || land(idx(x + dx, y + dy, N)) !== T.WATER) continue;
    let n = 1;
    while (n < 9 && inMap(x + dx * (n + 1), y + dy * (n + 1), N) && land(idx(x + dx * n, y + dy * n, N)) === T.WATER) n++;
    const end = { x: x + dx * n, y: y + dy * n };
    if (n > 8 || n < 3 || land(idx(end.x, end.y, N)) !== T.GRASS) continue;
    const at = { x: (x + end.x) / 2, y: (y + end.y) / 2 };
    if (gap(at, old) < 14 || [...m.bridges].some((b) => gap(pointOf(b, N), at) < 10)) continue;
    const tiles: number[] = [];
    for (let k = 1; k < n; k++) for (const s of [-1, 0, 1]) { const t = idx(x + dx * k + dy * s, y + dy * k + dx * s, N); if (land(t) === T.WATER) tiles.push(t); }
    options.push({ tiles, score: gap(at, base) + gap(at, m.home) + m.dice.next() * 10 });
  }
  return least(options, (o) => o.score)?.tiles ?? null;
}

// ---- Valejoukot ----

/** Kotona ne seisovat etulinjassa scouteja varten. Hyökkäyksessä ne kulkevat edellä tai vievät huomion toiselle suunnalle. */
function useDecoys(m: Mind, d: Deceit, w: War, decoys: OwnView[]): void {
  if (decoys.length === 0) return;
  if (w.phase === 'march' && w.launches !== d.launches && m.tick - w.phaseAt > 2 * SECOND) {
    d.launches = w.launches;
    d.feint = decoys.length >= 5 && m.dice.next() < 0.55;
    const path = d.feint ? otherRoute(m, w, middle(decoys)) : w.path;
    if (path.length > 0) order(m, decoys, 'move', path, { strength: 3, returnHome: false });
    return;
  }
  const plain = decoys.filter((u) => u.looks === 'swordsman' || u.looks === null);
  if (plain.length > 0 && m.dice.next() < 0.2) {
    const looks = m.dice.pick<UnitKind>(m.v.faction === 'brute' ? ['giant', 'swordsman', 'cavalry', 'archer'] : ['mole', 'swordsman', 'cavalry', 'archer']);
    if (looks !== 'swordsman') m.game.command({ unitIds: plain.slice(0, 3).map((u) => u.id), kind: 'none', points: [], strength: 1, looks });
  }
  const post = toward(rally(m), m.home, -2), idle = decoys.filter((u) => u.state === 'idle' && gap(u, post) > 6 && gap(u, m.home) < 30);
  if (w.phase === 'home' && idle.length > 0 && m.tick % (4 * SECOND) < m.skill.pace) order(m, idle, 'move', [post], { returnHome: false, stance: 'dontAttack' });
}
