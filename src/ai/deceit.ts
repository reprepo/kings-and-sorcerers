// Huijaaminen: vihollisen scoutien ja lähettien sieppaus, kartan ja käskyjen väärentäminen sekä valejoukot (docs/VAIHE3.md).
import { DECOY_MAX, FORGE, MANA, PROMOTION, forgeReaches, isCarrierOfNews, spellInfo } from '../sim/data';
import { T, TPS, idx, inMap, passable, type AutoSpell, type Chart, type MapEdit, type OwnView, type UnitKind, type Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, explore, gap, least, middle, openNear, pointOf, sum, toward, trace } from './geo';
import { mageKind, mageWanted } from './mages';
import { foeSite, foesNear, minute, order, ownCount, powerOf, ready, unitCount, type Mind } from './mind';
import { SPEED, foodOf, isSoldier, valueOf } from './stats';
import { guessFoe, otherRoute, rally, type War } from './war';

export interface Deceit {
  castAt: Map<number, number>; // kohde -> milloin siihen on viimeksi yritetty loitsia
  sketched: Map<number, number>; // velho -> milloin se viimeksi väärensi kartan (tekoälyn oma tahti)
  forged: Set<number>;         // hallitut, joiden piirros tai käsky on tämän hallinnan aikana jo väärennetty
  launches: number;            // monennenko hyökkäyksen valejoukot on jo lähetetty
  movedAt: number; postAt: number;
  feint: boolean;              // valejoukot toista reittiä (true) vai armeijan edellä
}
export const createDeceit = (): Deceit => ({ castAt: new Map(), sketched: new Map(), forged: new Set(), launches: 0, movedAt: 0, postAt: -1e9, feint: false });

/**
 * Kartan väärennys ei maksa manaa, mutta tekoäly väärentää samaa tahtia kuin silloin, kun se maksoi 20 manaa: velholla on oltava
 * sen verran manaa, ja sama velho väärentää uudestaan vasta, kun 20 manaa olisi palautunut (docs/VAIHE6.md, Ilmainen väärennys).
 */
const SKETCH = { mana: 20, every: 20 / MANA.perSecond * SECOND };
const REST = 40 * SECOND; // juuri väärennettyä ei kaapata heti uudestaan: se vie vielä samaa valetta kotiin

/** Velhot ja oppilaat: ne kaappaavat ja väärentävät. Ylennettävä oppilas on sanctumissa. */
const isTrickster = (u: OwnView): boolean => u.kind === 'sorcerer' || (u.kind === 'apprentice' && u.promoting === undefined);

// ---- Koulutus ----

export function trainTricksters(m: Mind): void {
  const { skill, game, v } = m;
  const army = sum(m.soldiers, (u) => foodOf(u.kind));
  if (skill.tricks === 0 || m.tick - m.alarm < 15 * SECOND) return;
  if (army < 20) return;
  const rising = v.own.filter((u) => u.kind === 'apprentice' && u.promoting !== undefined).length;
  const fountain = ready(m, 'manaFountain')[0], sorcerers = unitCount(m, 'sorcerer') + rising;
  if (fountain && fountain.queue.length === 0) {
    const want = skill.tricks === 1 ? 2 : 1, { cost } = PROMOTION;
    // Oppilaan ylennys on halvempi ja nopeampi kuin uusi velho.
    const pupil = sorcerers < want ? v.own.find((u) => u.kind === 'apprentice' && u.live && !u.thrall && u.promoting === undefined && u.state === 'idle' && gap(u, centreOf(fountain)) < 25) : undefined;
    if (pupil && v.resources.gold - cost.gold >= m.reserve.gold && v.resources.wood - cost.wood >= m.reserve.wood) game.command({ unitIds: [pupil.id], kind: 'promote', buildingId: fountain.id, points: [] });
    else if (!pupil && sorcerers < want && v.resources.gold - 180 >= m.reserve.gold && game.canTrain(fountain.id, 'sorcerer') === 'ok') game.train(fountain.id, 'sorcerer');
    else if (sorcerers >= want && mageWanted(m, army) && v.resources.gold - 180 >= m.reserve.gold && v.resources.wood - 80 >= m.reserve.wood && game.canTrain(fountain.id, mageKind(m)) === 'ok') game.train(fountain.id, mageKind(m));
  }
  const workshop = ready(m, 'workshop')[0], room = Math.round(DECOY_MAX * (skill.tricks === 1 ? 1 : 0.5)) - unitCount(m, 'decoy');
  if (workshop && room > 0 && workshop.queue.length < 2 && v.resources.gold - 30 >= m.reserve.gold && v.resources.wood - 60 >= m.reserve.wood && v.resources.gold > 250 && v.resources.wood > 150) for (let i = 0; i < Math.min(room, 3); i++) if (game.canTrain(workshop.id, 'decoy') === 'ok') game.train(workshop.id, 'decoy');
  m.outpost = skill.tricks === 1 && minute(m) > 8 && ready(m, 'manaFountain').length > 0 && ownCount(m, 'scoutTower') === 0 ? ambushSpot(m) : null;
}

/** Oman rannan paikka sillan luona, jota vihollisen scoutit ja lähetit kulkevat. Tuntemattomasta tukikohdasta ei tiedetä, mitä siltaa. */
function ambushSpot(m: Mind): Vec | null {
  const base = foeSite(m);
  if (!base) return null;
  const tiles = trace(explore(m.walk, base, null), openNear(m.walk, m.home));
  let last = -1;
  tiles.forEach((t, i) => { if (m.land[t] === T.BRIDGE) last = i; });
  if (last < 0 || last + 7 >= tiles.length - 12) return null;
  const at = pointOf(tiles[last + 7], m.mapSize);
  return gap(at, m.home) < 42 * Math.max(1, m.mapSize / 96) && foesNear(m, at, 12, MINUTE).length === 0 ? at : null;
}

// ---- Joka ajatuksella ----

export function runDeceit(m: Mind, d: Deceit, w: War): void {
  if (m.skill.tricks === 0) return;
  const live = m.v.own.filter((u) => u.live && !u.thrall), sorcerers = live.filter((u) => isTrickster(u) && !u.aboard);
  setAutocast(m, sorcerers);
  // Vapautunut voi tulla myöhemmin uudestaan uuden piirroksen tai käskyn kanssa.
  for (const id of d.forged) if (!m.v.own.some((u) => u.id === id && u.thrall)) d.forged.delete(id);
  for (const u of m.v.own) if (u.thrall) useThrall(m, d, u, sorcerers);
  for (const u of sorcerers) if (!dodge(m, u)) ensnare(m, d, u);
  if (m.tick - d.postAt > 3 * SECOND) { d.postAt = m.tick; takePosts(m, sorcerers); }
  useDecoys(m, d, w, live.filter((u) => u.kind === 'decoy'));
}

/** Velhon automaattiloitsut tason mukaan. Parannus odottaa, kun väärennettävä saalis on velhon luona: manaa on oltava jäljellä siihen. */
function setAutocast(m: Mind, casters: readonly OwnView[]): void {
  const prey = m.v.own.some((u) => u.thrall?.edit);
  for (const spell of ['heal', 'mindControl'] as AutoSpell[]) {
    const on = m.skill.autocast.includes(spell) && !(spell === 'heal' && prey);
    const wrong = casters.filter((u) => u.kind === 'sorcerer' && (u.autocast?.[spell] === true) !== on);
    if (wrong.length > 0) m.game.command({ unitIds: wrong.map((u) => u.id), kind: 'none', points: [], autocast: { spell, on } });
  }
}

/** Aseettomat väistävät vihollisia kotiin päin. */
function dodge(m: Mind, u: OwnView): boolean {
  const close = foesNear(m, u, 6.5, SECOND);
  if (close.length === 0 || powerOf(m, m.soldiers.filter((s) => s.live && gap(s, u) < 8)) > 120) return false;
  const f = least(close, (o) => gap(o, u))!, home = { x: m.home.x - m.front.x * 4, y: m.home.y - m.front.y * 4 };
  order(m, [u], 'move', [gap(u, m.home) > 9 ? home : toward(u, f, -7)]);
  return true;
}

/** Väijytys sillan luona, kun siellä on torni ja manaa riittää. Muuten kodin etureunassa, jossa mana palautuu. */
function takePosts(m: Mind, casters: OwnView[]): void {
  const sorcerers = casters.filter((u) => u.kind === 'sorcerer');
  // Oppilaan kantama on lyhyt: se väijyy oman valon reunassa siellä, mistä tiedustelijat ja lähetit tulevat.
  casters.filter((u) => u.kind === 'apprentice').forEach((u, i) => {
    const side = [0, 7, -7][i % 3], post = { x: m.home.x + m.front.x * 9 - m.front.y * side, y: m.home.y + m.front.y * 9 + m.front.x * side };
    if (u.state === 'idle' && gap(u, post) > 3 && (m.walk[idx(Math.floor(post.x), Math.floor(post.y), m.mapSize)] ?? T.WATER) === T.GRASS) order(m, [u], 'move', [post]);
  });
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
  const mana = u.mana ?? 0, info = spellInfo(u.kind, 'mindControl'), pupil = u.kind === 'apprentice';
  if (u.state === 'fighting') return;
  const worth = (kind: UnitKind): number => (kind === 'scout' ? 6 : kind === 'messenger' || kind === 'pigeon' ? 8 : pupil ? -1 : kind === 'spy' ? 4 : mana >= 85 && isSoldier(kind) && kind !== 'flyingWagon' ? valueOf(kind, m.v.enemyFaction) / 25 : -1);
  let best = 0, target = null;
  for (const e of m.v.enemies) {
    const value = worth(e.kind), away = gap(e, u);
    if (value < 0 || mana < (isCarrierOfNews(e.kind) ? info.cheapMana : info.mana) || away > (e.kind === 'pigeon' ? info.range : info.range + 4.3) || m.tick - (d.castAt.get(e.id) ?? -1e9) < 5 * SECOND) continue;
    const score = value - away * 0.35;
    if (score > best || target === null) { best = score; target = e; }
  }
  // Tavallinen taso huomaa tilaisuuden vain joskus.
  if (!target || (m.skill.tricks < 1 && m.dice.next() > 0.35)) { if (target) d.castAt.set(target.id, m.tick); return; }
  d.castAt.set(target.id, m.tick);
  m.game.command({ unitIds: [u.id], kind: 'cast', spell: 'mindControl', targetId: target.id, points: [] });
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
  // Auttajan on ehdittävä väärentämisen etäisyydelle ennen hallinnan loppua, ja manan on riitettävä perillä.
  const letter = t.edit ? t.edit.what === 'order' : u.kind === 'messenger' || u.kind === 'pigeon', need = letter ? FORGE.letterMana : SKETCH.mana;
  const rested = (o: OwnView): boolean => letter || m.tick - (d.sketched.get(o.id) ?? -1e9) >= SKETCH.every;
  const trip = (o: OwnView): number => Math.max(0, gap(o, u) - FORGE.radius) / ((SPEED[u.kind] ?? 2.2) + 2.2) * SECOND;
  const helper = least(sorcerers.filter((o) => rested(o) && gap(o, u) < 45 && trip(o) < left && (o.mana ?? 0) + (trip(o) / TPS) * MANA.perSecond >= need), trip);
  if (t.edit) {
    const readyCaster = sorcerers.find((o) => rested(o) && gap(o, u) <= FORGE.radius && (o.mana ?? 0) >= need);
    if (readyCaster) {
      const done = t.edit.what === 'order' ? rewriteOrder(m, u) : redraw(m, u);
      if (done && !letter) d.sketched.set(readyCaster.id, m.tick);
      if (done) { d.forged.add(u.id); d.castAt.set(u.id, m.tick + REST); m.game.release(u.id); }
      return;
    }
    if (left < 3 * SECOND) return;
  }
  if (!helper || left < 3 * SECOND) return;
  if (m.tick - d.movedAt > SECOND) {
    d.movedAt = m.tick;
    order(m, [u], 'move', [helper]);
    if (gap(helper, u) > FORGE.radius - 1) order(m, [helper], 'move', [{ x: u.x, y: u.y }]);
  }
}

/** Käsky vie vihollisen joukot kauas sekä heidän omasta että meidän kodistamme. */
function rewriteOrder(m: Mind, u: OwnView): boolean {
  const letter = m.game.openLetter(u.id);
  if (!letter) return false;
  const base = foeSite(m) ?? letter.from, corners = [{ x: m.home.x, y: base.y }, { x: base.x, y: m.home.y }];
  const at = least(corners, (c) => -gap(c, letter.at ?? letter.from))!;
  return m.game.forgeLetter(u.id, { kind: 'move', at: pointOf(openNear(m.land, at), m.mapSize) }) === 'ok';
}

/** Valheellinen piirros: hallitsija väärentää kartan vapaasti. Oppilas yltää vain kaappauspaikan ympärille. */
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
  const can = (e: MapEdit): boolean => forgeReaches(u.thrall!.limit, e, m.mapSize), bridge = moveBridge(m, sketch);
  if (bridge.every(can)) edits.push(...bridge); // puolikas silta ei huijaa ketään
  return m.game.forgeSketch(u.id, edits.filter(can)) === 'ok';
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

/** Pyyhkii sillan, jota pitkin meille tullaan, ja piirtää toisen paikkaan, jossa sitä ei ole. Reitti tiedetään vain, kun tukikohta tiedetään. */
function moveBridge(m: Mind, sketch: Chart): MapEdit[] {
  const base = foeSite(m);
  if (!base) return [];
  const N = m.mapSize, out: MapEdit[] = [], tiles = trace(explore(m.walk, base, null), openNear(m.walk, m.home)).filter((t) => m.land[t] === T.BRIDGE);
  if (tiles.length === 0) return out;
  const old = pointOf(tiles[Math.floor(tiles.length / 2)], N), fake = fakeCrossing(m, sketch, old, base);
  if (!fake) return out;
  for (let i = 0; i < m.land.length; i++) if (sketch.terrain[i] === T.BRIDGE && gap(pointOf(i, N), old) < 8) out.push({ type: 'terrain', tile: i, value: T.WATER });
  for (const t of fake) out.push({ type: 'terrain', tile: t, value: T.BRIDGE });
  return out;
}

/** Kapea kohta joessa kaukana oikeista silloista: kolmen ruudun levyinen kaistale vettä, jonka päissä on ruohoa. */
function fakeCrossing(m: Mind, sketch: Chart, old: Vec, base: Vec): number[] | null {
  const N = m.mapSize, options: { tiles: number[]; score: number }[] = [], land = (t: number): number => (sketch.terrain[t] === T.UNKNOWN ? m.land[t] : sketch.terrain[t]);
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
    if (path.length > 0) order(m, decoys, 'move', path, { returnHome: false });
    return;
  }
  const plain = decoys.filter((u) => u.looks === 'swordsman' || u.looks === null);
  if (plain.length > 0 && m.dice.next() < 0.2) {
    const looks = m.dice.pick<UnitKind>(m.v.faction === 'brute' ? ['giant', 'swordsman', 'cavalry', 'archer'] : ['mole', 'swordsman', 'cavalry', 'archer']);
    if (looks !== 'swordsman') m.game.command({ unitIds: plain.slice(0, 3).map((u) => u.id), kind: 'none', points: [], looks });
  }
  const post = toward(rally(m), m.home, -2), idle = decoys.filter((u) => u.state === 'idle' && gap(u, post) > 6 && gap(u, m.home) < 30);
  if (w.phase === 'home' && idle.length > 0 && m.tick % (4 * SECOND) < m.skill.pace) order(m, idle, 'move', [post], { returnHome: false, stance: 'dontAttack' });
}
