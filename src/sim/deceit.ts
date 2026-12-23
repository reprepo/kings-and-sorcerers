// Väärentäminen: hallitun scoutin piirros ja hallitun lähetin käsky (docs/VAIHE3.md), ja niiden paljastaminen ottelun lopuksi.
// Syötteet tulevat suoraan verkosta, joten mikä tahansa arvo pitää kestää.
import { formatLieMsg, type LieMsg } from '../i18n';
import { BUILDINGS, FORGE, PUPIL_FORGE, SEA_MINE, TRAINING, forgeReaches, isForger } from './data';
import { bared, forge, newest, wetIn, type Edit } from './forge';
import { clampToMap, makeOrder } from './orders';
import { tilesOf } from './places';
import { isSea } from './regions';
import {
  T, TPS, idx, inMap, mapSizeOf,
  type BuildingMark, type Chart, type ForgeResult, type Faction, type Letter, type LetterView, type LieHouse, type LieUnit, type MapEdit, type Mark, type PlayerId, type RevealLie, type SeaMineMark, type Stance, type ThrallView, type UnitKind, type Vec,
} from './types';
import { STATS, isTrainable, sketches, takesLetter } from './units';
import { dist, vec, type Courier, type CourierTarget, type Order, type Unit, type World } from './world';

/** Yhden piirroksen tai käskyn kaikki muutokset. Samat muutokset eri kerroilla ovat yksi väärennös. */
export interface Forgery {
  tick: number; by: PlayerId; owner: PlayerId; kind: UnitKind; // kenen yksikkö ja minkälainen
  thing: Chart | Courier;
  delivered: boolean;
  // Piirros. was = maasto ennen väärennöstä
  tiles: Map<number, { was: number; now: number }>;
  marks: Map<number, Mark>; goneMarks: Mark[]; goneIds?: Set<number>; // goneIds = poistettujen oikeiden joukkojen ja rakennusten tunnukset
  houses: Map<number, BuildingMark>; goneHouses: BuildingMark[];
  changed?: number;    // milloin piirrosta viimeksi muutettiin (tick = ensimmäinen kerta): sen jälkeen nähtyä pyyhkiminen ei vie
  // Kunkin väärentäjän omat muutokset: ne hän näkee oppilaan hallinnassa myös PUPIL_FORGE.see-rajan takana. ids = lisätyt merkinnät,
  // rakennukset ja miinat, tiles = oppilaan hallinnassa muutetut ruudut. Samaa piirrosta voi väärentää usea pelaaja.
  drawn?: Map<PlayerId, { tiles: Set<number>; ids: Set<number> }>;
  // Kuka muutti ruutua viimeksi ja kuka poisti oikean merkinnän, ja milloin kukin aloitti: lopussa jokaiselle kerrotaan omat muutoksensa.
  authors?: { tiles: Map<number, PlayerId>; gone: Map<number, PlayerId>; since: Map<PlayerId, number> };
  // Velhon lisäämän rakennuksen alla ollut maasto sellaisena kuin hän sen näki: se palaa, kun hän itse poistaa rakennuksen. Toisen
  // väärentämä käyttäytyy kuin aito, eikä alkuperäinen maasto kelpaa, koska kumpikin paljastaisi väärennöksen.
  beneath?: Map<number, { by: PlayerId; tiles: number[] }>;
  mines: Map<number, SeaMineMark>; goneMines: SeaMineMark[]; // olemattomat miinat ja poistetut oikeat
}

export const forgeryOf = (w: World, thing: Chart | Courier | null): Forgery | undefined => w.forgeries.find((f) => f.thing === thing);
function record(w: World, u: Unit, by: PlayerId, thing: Chart | Courier): Forgery {
  let f = forgeryOf(w, thing);
  if (!f) {
    f = {
      tick: w.tick, by, owner: u.owner, kind: u.kind, thing, delivered: false,
      tiles: new Map(), marks: new Map(), goneMarks: [], houses: new Map(), goneHouses: [], mines: new Map(), goneMines: [],
    };
    w.forgeries.push(f);
  }
  return f;
}

// ---- Kuka voi väärentää ----

type Edition = NonNullable<ThrallView['edit']>;

/** Hallitsijan oma sorcerer kantamalla, jolla on eniten manaa. Itse hallinnassa oleva ei osaa auttaa. */
function casterFor(w: World, u: Unit): Unit | null {
  const all = w.units.filter((o) => o.owner === u.master && !o.thrall && !o.dead && isForger(o.kind) && dist(o, u) <= FORGE.radius);
  return all.length ? all.reduce((a, b) => (b.mana > a.mana ? b : a)) : null;
}

/** Käsky, jonka voi vielä muuttaa: lähetti ei ole palaamassa. */
const openOrder = (u: Unit): Courier | null => (u.courier && !u.courier.home && u.courier.todo.length > 0 ? u.courier : null);

/** Mitä hallitulta voi juuri nyt väärentää. */
export function editionOf(w: World, u: Unit): Edition | null {
  if (!casterFor(w, u)) return null;
  if (openOrder(u)) return { what: 'order' };
  return u.sketch && sketches(u.kind) ? { what: 'sketch' } : null;
}

/** Pelaajan hallitsema yksikkö. Kaikki muut tunnukset, myös keksityt, ovat samanlaisia. */
const heldBy = (w: World, me: PlayerId, id: number): Unit | null => {
  const u = w.byId.get(id);
  return u && u.thrall && u.master === me && !u.dead ? u : null;
};

const sketchOf = (u: Unit): Chart | null => (u.courier ? null : u.sketch);

/** Muistaa joka askeleella, että väärentäminen onnistui vielä nyt ja kenen manalla. */
export function notePen(w: World, u: Unit): void {
  const thing = openOrder(u) ?? (sketches(u.kind) ? sketchOf(u) : null), caster = thing && casterFor(w, u);
  if (caster) u.pen = { tick: w.tick, by: u.master, thing: thing!, caster, ...(u.thrall?.limit ? { limit: u.thrall.limit } : {}) };
}

/**
 * Kuka väärentää ja kenen manalla. late = muokkaus jäi kesken, kun hallinta tai kantama loppui tai sorcerer kuoli: pelaaja saa siitä
 * tiedon myöhässä, joten hänen luonnoksensa kelpaa vielä hetken, jos yksikkö kantaa yhä samaa piirrosta tai käskyä.
 */
function penOf<C extends Chart | Courier>(w: World, me: PlayerId, id: number, load: (u: Unit) => C | null): { u: Unit; thing: C; caster: Unit; late: boolean; limit?: Vec } | 'notPossible' | 'far' {
  const u = w.byId.get(id), thing = u && !u.dead ? load(u) : null;
  if (!u || !thing || (u.thrall && u.master !== me)) return 'notPossible';
  const caster = u.thrall && casterFor(w, u);
  if (caster) return { u, thing, caster, late: false, limit: u.thrall!.limit };
  const { pen } = u;
  if (pen && pen.by === me && pen.thing === thing && w.tick - pen.tick <= FORGE.graceSeconds * TPS) return { u, thing, caster: pen.caster, late: true, limit: pen.limit };
  return u.thrall ? 'far' : 'notPossible';
}

// ---- Piirros ----

export const copyOf = (c: Chart): Chart => ({
  terrain: c.terrain.slice(), seenAt: c.seenAt.slice(), marks: new Map([...c.marks].map(([id, m]) => [id, { ...m }])),
  buildings: new Map([...c.buildings].map(([id, b]) => [id, { ...b }])),
  mines: c.mines.map((m) => ({ ...m })), seaMines: new Map([...c.seaMines].map(([id, m]) => [id, { ...m }])),
});

/**
 * Piirros sellaisena kuin oppilaan hallinnassa sen näkee: vain lähellä kaappauspaikkaa oleva ja se, minkä pelaaja on itse lisännyt.
 * Kauempana olevasta ei saa jäädä mitään jälkeä, ei edes tietoa siitä, onko tiedustelija käynyt siellä.
 */
function nearSketch(w: World, me: PlayerId, sketch: Chart, limit: Vec): Chart {
  const out = copyOf(sketch), N = w.mapSize, own = forgeryOf(w, sketch)?.drawn?.get(me), shown = new Set(own?.tiles);
  const r2 = PUPIL_FORGE.see ** 2;
  const near = (x: number, y: number): boolean => (x + 0.5 - limit.x) ** 2 + (y + 0.5 - limit.y) ** 2 <= r2;
  for (const [id, b] of out.buildings) {
    const tiles = tilesOf(b, N);
    if (own?.ids.has(id) || tiles.some((t) => near(t % N, Math.floor(t / N)))) for (const t of tiles) shown.add(t);
    else out.buildings.delete(id);
  }
  let latest = 0;
  for (let t = 0; t < out.terrain.length; t++) {
    if (near(t % N, Math.floor(t / N))) latest = Math.max(latest, out.seenAt[t]);
    else if (!shown.has(t)) { out.terrain[t] = T.UNKNOWN; out.seenAt[t] = -1; }
  }
  for (const t of shown) if (out.terrain[t] !== T.UNKNOWN && !near(t % N, Math.floor(t / N))) out.seenAt[t] = latest;
  const close = (p: Vec): boolean => near(Math.floor(p.x), Math.floor(p.y));
  for (const [id, m] of out.marks) if (!close(m)) { if (own?.ids.has(id)) m.tick = latest; else out.marks.delete(id); }
  for (const [id, b] of out.buildings) if (own?.ids.has(id) && !tilesOf(b, N).every((t) => near(t % N, Math.floor(t / N)))) b.tick = latest;
  out.mines = out.mines.filter((m) => close(m));
  for (const [id, m] of out.seaMines) if (!close(m) && !own?.ids.has(id)) out.seaMines.delete(id);
  return out;
}

export function openSketch(w: World, me: PlayerId, unitId: number): Chart | null {
  const u = heldBy(w, me, unitId);
  if (!u?.sketch || editionOf(w, u)?.what !== 'sketch') return null;
  if (u.thrall!.limit) return nearSketch(w, me, u.sketch, u.thrall!.limit);
  const out = copyOf(u.sketch);
  for (const [id, { by, tiles }] of forgeryOf(w, u.sketch)?.beneath ?? []) { const b = out.buildings.get(id); if (b && by === me) b.under = tiles.slice(); }
  return out;
}

const PAINTS: readonly number[] = [T.GRASS, T.FOREST, T.MOUNTAIN, T.WATER, T.BRIDGE, T.UNKNOWN];
const has = <K extends string>(table: Record<K, unknown>, k: unknown): k is K => typeof k === 'string' && Object.hasOwn(table, k);
const inside = (p: { x: number; y: number }, N: number): boolean => Number.isFinite(p.x) && Number.isFinite(p.y) && inMap(p.x, p.y, N);

type Livery = Pick<Mark, 'owner' | 'faction' | 'color'>;
/** Väärennetyn merkinnän omistaja, kun pelaajia on yli kaksi: väärentäjä itse tai liittolainen, jonka joukkoihin laji kuuluu. Ilman omistajaa väärennös erottuisi aidoista. */
function liveryOf(w: World, me: PlayerId, faction?: Faction): Livery {
  if (!w.colored) return {};
  const own = w.players[me], fits = (p: { faction: Faction }): boolean => faction === undefined || p.faction === faction;
  const o = fits(own) ? own : w.players.find((p) => p.team === own.team && !p.eliminated && fits(p)) ?? own;
  return { owner: o.id, faction: o.faction, color: o.color };
}

/** Milloin tiedustelija näki ruudut viimeksi. Näkemätön saa piirroksen tuoreimman ajan. */
function ageAt(sketch: Chart, tiles: readonly number[], latest: number): number {
  const seen = Math.max(...tiles.map((t) => sketch.seenAt[t]));
  return seen < 0 ? latest : seen;
}

/** Muutos sellaisena kuin se tehdään piirrokseen. null = mahdoton, 'none' = ei mitään tehtävää, 'covered' = rakennus on tiellä. */
function edited(sketch: Chart, e: MapEdit, latest: number, nextId: () => number, livery: (faction?: Faction) => Livery): Edit | null | 'none' | 'covered' {
  const N = mapSizeOf(sketch.terrain);
  const covered = (t: number): boolean => [...sketch.buildings.values()].some((b) => tilesOf(b, N).includes(t));
  switch (e.type) {
    case 'terrain':
      if (!Number.isInteger(e.tile) || e.tile < 0 || e.tile >= N * N || !PAINTS.includes(e.value)) return null;
      if (covered(e.tile)) return 'covered';
      return sketch.terrain[e.tile] === e.value ? 'none' : { type: 'terrain', tile: e.tile, value: e.value };
    case 'addMark': {
      if (!has(STATS, e.kind) || !inside(e, N)) return null;
      // Aito merkintä on yhtä vanha kuin ruutu, jossa se on.
      return { type: 'addMark', mark: { id: nextId(), kind: e.kind, x: e.x, y: e.y, tick: ageAt(sketch, [idx(Math.floor(e.x), Math.floor(e.y), N)], latest), ...livery(isTrainable(e.kind) ? TRAINING[e.kind].faction : undefined) } };
    }
    case 'addBuilding': {
      if (!has(BUILDINGS, e.kind) || !Number.isInteger(e.x) || !Number.isInteger(e.y)) return null;
      const { size } = BUILDINGS[e.kind], box = { x: e.x, y: e.y, size };
      if (!inMap(e.x, e.y, N) || !inMap(e.x + size - 1, e.y + size - 1, N)) return null;
      if (tilesOf(box, N).some(covered)) return 'covered';
      const wet = wetIn(sketch.terrain, e.kind, e.x, e.y, size);
      return { type: 'addBuilding', mark: { id: nextId(), kind: e.kind, ...box, tick: ageAt(sketch, tilesOf(box, N), latest), ...(wet ? { wet } : {}), ...livery() } };
    }
    case 'removeMark': return sketch.marks.has(e.id) ? { type: 'removeMark', id: e.id } : 'none'; // merkintä ehti kadota luonnostelun aikana
    case 'removeBuilding': return sketch.buildings.has(e.id) ? { type: 'removeBuilding', id: e.id } : 'none';
    // Miina käy vain veteen: muualle merkitty ei menisi kenellekään läpi.
    case 'addMine': return inside(e, N) && isSea(sketch.terrain[idx(Math.floor(e.x), Math.floor(e.y), N)]) ? { type: 'addMine', mark: { id: nextId(), x: e.x, y: e.y } } : null;
    case 'removeMine': return sketch.seaMines.has(e.id) ? { type: 'removeMine', id: e.id } : 'none';
    default: return null;
  }
}

const MAX_FAKE_MINES = 5 * SEA_MINE.max; // enempää ei mahdu uskottavaan karttaan, ja jokainen jää maailmaan haamuna
/** Kaikki muutokset tai ei yhtäkään. */
export function forgeSketch(w: World, me: PlayerId, unitId: number, edits: MapEdit[]): ForgeResult {
  const pen = penOf(w, me, unitId, sketchOf);
  if (typeof pen === 'string') return pen;
  const { u, thing: sketch, late, limit } = pen, N = w.mapSize;

  // Väärennetty saa numeron isännän joukkojen sarjasta, koska aidotkin merkinnät ovat siitä. Numerot kuluvat vasta lopuksi.
  const { ids } = w.players[me], draft = copyOf(sketch), latest = newest(sketch);
  // Oppilaan muutokset tarkistetaan siitä, mitä hän näkee: vastaus ei saa kertoa mitään näkymättömästä.
  const seen = limit ? nearSketch(w, me, sketch, limit) : draft, touched: number[] = [];
  let next = ids.next;
  const steps: { edit: Edit; mark?: Mark; house?: BuildingMark; mine?: SeaMineMark }[] = [], was = new Map<number, number>();
  const beneath = new Map(forgeryOf(w, sketch)?.beneath);
  for (const e of edits) {
    const edit = edited(seen, e, latest, () => next++, (faction) => liveryOf(w, me, faction));
    // Vapautunut scout on voinut jo nähdä rakennuksen, joka hallinnan aikana oli piilossa: totuus jää silloin voimaan.
    if (edit === null || (edit === 'covered' && !late) || !forgeReaches(limit, e, N)) return 'notPossible';
    if (edit === 'none' || edit === 'covered') continue;
    const take = (one: Edit): number[] => {
      const house = one.type === 'removeBuilding' ? draft.buildings.get(one.id)! : one.type === 'addBuilding' ? one.mark : undefined;
      const tiles = one.type === 'terrain' ? [one.tile] : house ? tilesOf(house, N) : [];
      for (const t of tiles) if (!was.has(t)) was.set(t, draft.terrain[t]);
      steps.push({ edit: one, house, ...(one.type === 'removeMark' ? { mark: draft.marks.get(one.id)! } : one.type === 'removeMine' ? { mine: draft.seaMines.get(one.id)! } : {}) });
      if (one.type === 'addBuilding' && !limit) beneath.set(one.mark.id, { by: me, tiles: tiles.map((t) => draft.terrain[t]) }); // oppilas ei näe kaikkea alla olevaa
      forge(draft, [one], latest);
      const under = one.type === 'removeBuilding' && !limit ? beneath.get(one.id) : undefined;
      if (under?.by === me) forge(draft, tiles.map((t, i) => ({ type: 'terrain', tile: t, value: under.tiles[i]! })), latest);
      return tiles;
    };
    if (limit) {
      const over = edit.type === 'terrain' ? [edit.tile] : edit.type === 'addBuilding' ? tilesOf(edit.mark, N) : [];
      // Rakennus, jota oppilas ei näe, jää maalatun alle: torjunta paljastaisi sen.
      for (const b of [...draft.buildings.values()]) if (!seen.buildings.has(b.id) && tilesOf(b, N).some((t) => over.includes(t))) take({ type: 'removeBuilding', id: b.id });
      // Samoin miina, jota oppilas ei näe: maalle tai rakennuksen alle jäänyt miina paljastaisi väärennöksen.
      if (edit.type !== 'terrain' || !isSea(edit.value)) for (const m of [...draft.seaMines.values()]) if (!seen.seaMines.has(m.id) && over.includes(idx(Math.floor(m.x), Math.floor(m.y), N))) take({ type: 'removeMine', id: m.id });
      // Aito merkintä on yhtä vanha kuin ruutunsa, myös silloin, kun oppilas ei näe ruutua.
      if (edit.type === 'addMark') edit.mark.tick = ageAt(draft, [idx(Math.floor(edit.mark.x), Math.floor(edit.mark.y), N)], latest);
      if (edit.type === 'addBuilding') edit.mark.tick = ageAt(draft, over, latest);
      forge(seen, [edit], latest);
    }
    touched.push(...take(edit));
  }
  if (steps.length === 0) return 'ok';
  if (steps.filter((s) => s.edit.type === 'addMine').length > MAX_FAKE_MINES) return 'notPossible';

  ids.next = next;
  u.pen = null; // yksi keskeytys, yksi väärennös
  Object.assign(sketch, draft);
  const f = record(w, u, me, sketch);
  f.changed = w.tick;
  if (beneath.size > 0) f.beneath = beneath;
  const authors = (f.authors ??= { tiles: new Map(), gone: new Map(), since: new Map() });
  if (!authors.since.has(me)) authors.since.set(me, w.tick);
  /** Tiedustelija on voinut nähdä poistetun uudestaan: toinen poisto korvaa ensimmäisen. */
  const drop = <M extends { id: number }>(list: M[], m: M): void => {
    const i = list.findIndex((o) => o.id === m.id);
    if (i < 0) list.push(m); else list[i] = m;
    authors.gone.set(m.id, me);
  };
  for (const { edit, mark, house, mine } of steps) {
    // Oman väärennöksen poistaminen vain kumoaa sen.
    if (edit.type === 'addMark') f.marks.set(edit.mark.id, edit.mark);
    else if (edit.type === 'removeMark') { if (!f.marks.delete(edit.id)) { drop(f.goneMarks, mark!); (f.goneIds ??= new Set()).add(edit.id); } }
    else if (edit.type === 'addBuilding') f.houses.set(edit.mark.id, edit.mark);
    else if (edit.type === 'removeBuilding') { if (!f.houses.delete(edit.id)) { drop(f.goneHouses, house!); (f.goneIds ??= new Set()).add(edit.id); } }
    else if (edit.type === 'addMine') {
      f.mines.set(edit.mark.id, edit.mark);
      w.seaMines.push({ ...edit.mark, owner: me, team: w.players[me].team, gone: true }); // merkintä poistuu, kun paikka nähdään tyhjäksi
    } else if (edit.type === 'removeMine' && !f.mines.delete(edit.id)) drop(f.goneMines, mine!);
  }
  f.drawn ??= new Map();
  const own = f.drawn.get(me) ?? { tiles: new Set(), ids: new Set() };
  f.drawn.set(me, own);
  for (const { edit } of steps) if ('mark' in edit) own.ids.add(edit.mark.id);
  if (limit) for (const t of touched) own.tiles.add(t);
  for (const [t, value] of was) {
    const first = f.tiles.get(t)?.was ?? value, now = sketch.terrain[t];
    if (first === now) f.tiles.delete(t); else f.tiles.set(t, { was: first, now });
    authors.tiles.set(t, me);
  }
  return 'ok';
}

// ---- Käsky ----

/** Käsky yhtenä vaiheena: jonosta viimeinen, koska sinne joukko lopulta päätyy. */
export function openLetter(w: World, me: PlayerId, unitId: number): LetterView | null {
  const u = heldBy(w, me, unitId), c = u && editionOf(w, u) ? openOrder(u) : null;
  if (!c) return null;
  const order = c.forged ?? c.order, last = order.steps.at(-1);
  return {
    kind: order.kind === 'stop' && !last ? 'stop' : last?.kind === 'attack' ? 'attack' : 'move', at: last ? vec(last.points.at(-1)!) : null,
    ...(order.stance ? { stance: order.stance } : {}), unitKinds: c.todo.map((t) => t.kind), from: vec(order.from),
    recipients: [
      ...c.todo.map((t) => ({ id: t.id, kind: t.kind, on: true, ...(c.added.has(t.id) ? { added: true as const } : {}) })),
      ...c.dropped.map((t) => ({ id: t.id, kind: t.kind, on: false })),
    ],
    ...(w.colored ? { owner: u!.owner } : {}),
  };
}

/** Kuolleelta luettu käsky: sellaisena kuin joukot olisivat sen saaneet. Se ei kerro, onko se väärennetty eikä missä lähettäjän kuningas on: from = ruumiin paikka. */
export function readOrder(w: World, c: Courier, owner: PlayerId, from: Vec): LetterView {
  const order = c.forged ?? c.order, last = order.steps.at(-1);
  return {
    kind: order.kind === 'stop' && !last ? 'stop' : last?.kind === 'attack' ? 'attack' : 'move', at: last ? vec(last.points.at(-1)!) : null,
    ...(order.stance ? { stance: order.stance } : {}), unitKinds: c.todo.map((t) => t.kind), from: vec(from),
    recipients: c.todo.map((t) => ({ id: t.id, kind: t.kind, on: true })), ...(w.colored ? { owner } : {}),
  };
}

/** Vihollinen, jolle käskyn voi ohjata: hallitsija näkee sen nyt tai se on piirretty hänen kartalleen. Paikka ja laji ovat hänen tietonsa,
 *  joten vanhan, väärennetyn tai kuolleen merkintä kelpaa samoin kuin elävän: lähetti vain ei löydä sieltä ketään. */
function knownFoe(w: World, me: PlayerId, u: Unit, c: Courier, id: number): CourierTarget | null {
  const b = w.players[me].belief, foe = b?.enemies.find((e) => e.id === id) ?? b?.chart.marks.get(id);
  if (!foe || foe.id === u.id || !takesLetter(foe.kind) || (foe.owner !== undefined && foe.owner !== u.owner)) return null;
  return { id, kind: foe.kind, at: vec(foe), route: [], leads: null, since: c.checked.length };
}

/** Alkuperäiset saajat, joille käskyä ei ole vielä viety. */
const originalsOf = (c: Courier): CourierTarget[] => [...c.todo.filter((t) => !c.added.has(t.id)), ...c.dropped];

/** Valitut saajat: alkuperäiset, jo lisätyt ja hallitsijan tuntemat. Muut tunnukset ohitetaan, joten vastaus ei kerro, onko niitä olemassa. */
function chosen(w: World, me: PlayerId, u: Unit, c: Courier, ids: number[] | undefined): CourierTarget[] {
  const originals = originalsOf(c);
  if (ids === undefined) return originals;
  const want = new Set(ids), old = [...originals, ...c.todo.filter((t) => c.added.has(t.id))].filter((t) => want.delete(t.id));
  return [...old, ...[...want].flatMap((id) => knownFoe(w, me, u, c, id) ?? [])];
}

/** Sama käsky niin, että lisätty joukko tottelee sitä: uudempi kuin kaikki, mitä joukko on jo saanut, mutta vanhempi kuin mikään, mikä on
 *  vielä matkalla sille. Siksi omistajan myöhemmät käskyt toimivat ja näyttävät samalta kuin aina. */
export function redated(order: Order, t: Unit): Order {
  const last = Math.max(t.orderSeq, t.stanceSeq, t.holdSeq, t.homeSeq, t.repeatSeq, t.burrowSeq, ...Object.values(t.autocastSeq), t.shieldSeq, t.landSeq, t.trapSeq, t.trapAllSeq, t.current?.seq ?? 0, ...t.queue.map((s) => s.seq));
  const seq = (last + Math.floor(last) + 1) / 2;
  return { ...order, seq, steps: order.steps.map((s, i) => ({ ...s, seq, id: `${seq}.${i}` })) };
}

const STANCES: Record<Stance, true> = { fireAtWill: true, whenAttacked: true, dontAttack: true };

export function forgeLetter(w: World, me: PlayerId, unitId: number, letter: Letter): ForgeResult {
  const pen = penOf(w, me, unitId, openOrder);
  if (typeof pen === 'string') return pen;
  const { u, thing: c, caster: sorcerer } = pen;
  const { kind, at, stance } = letter, go = kind === 'move' || kind === 'attack';
  if ((!go && kind !== 'stop') || (stance !== undefined && !has(STANCES, stance))) return 'notPossible';
  if (go && !(at && Number.isFinite(at.x) && Number.isFinite(at.y))) return 'notPossible';
  if (letter.recipients !== undefined && !Array.isArray(letter.recipients)) return 'notPossible';
  const originals = originalsOf(c), todo = chosen(w, me, u, c, letter.recipients);
  if (todo.length === 0) return 'notPossible';
  if (sorcerer.mana < FORGE.letterMana) return 'mana';
  sorcerer.mana -= FORGE.letterMana;
  // Joku sai jo aiemman väärennöksen: se jää omaksi merkinnäkseen, jotta lopussa kerrotaan molemmat.
  const told = forgeryOf(w, c);
  if (told?.delivered) told.thing = { ...c, added: new Set(c.added), dropped: c.dropped.slice() };
  u.pen = null; // yksi keskeytys, yksi väärennös
  const reached = [...c.added].filter((id) => !c.todo.some((t) => t.id === id)); // lisätyt, jotka saivat jo aiemman väärennöksen
  c.added = new Set([...reached, ...todo.filter((t) => !originals.includes(t)).map((t) => t.id)]);
  c.dropped = originals.filter((t) => !todo.includes(t));
  c.todo = todo;
  // Muut asetukset säilyvät, jotta joukko ei poikkea odotetusta enempää kuin väärentäjä halusi.
  const old = c.order, last = old.steps.at(-1), fight = kind === 'move' && last?.kind === 'move' && last.fight;
  c.forged = makeOrder(w, u.owner, {
    unitIds: [], kind, points: go ? [clampToMap(at!, w.mapSize)] : [],
    ...(stance ? { stance } : {}), ...(fight ? { fight } : {}),
    ...(old.returnHome !== undefined ? { returnHome: old.returnHome } : {}), ...(old.repeat !== undefined ? { repeat: old.repeat } : {}), ...(old.hold !== undefined ? { hold: old.hold } : {}), ...(old.burrow !== undefined ? { burrow: old.burrow } : {}), ...(old.autocast ? { autocast: old.autocast } : {}), ...(old.shieldWall !== undefined ? { shieldWall: old.shieldWall } : {}), ...(old.land !== undefined ? { land: old.land } : {}),
    ...(old.trap !== undefined ? { trap: old.trap } : {}), ...(old.trapAll !== undefined ? { trapAll: old.trapAll } : {}),
  }, c.todo.map((t) => ({ id: t.id, kind: t.kind, x: t.at.x, y: t.at.y })), old.chart, old.seq);
  c.forged.from = old.from;
  for (const s of c.forged.steps) s.from = old.from;
  record(w, u, me, c).by = me; // edellisen väärentäjän sisältö korvautui
  return 'ok';
}

// ---- Paljastus ----

function countKinds<K extends string>(kinds: K[]): [K, number][] {
  const n = new Map<K, number>();
  for (const k of kinds) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n];
}

/** Merkintöjen paikat paljastusta varten. faction = kenen joukkoja merkinnät esittävät, kun merkintä ei itse kerro sitä. */
export const lieUnits = (marks: Iterable<Pick<Mark, 'kind' | 'x' | 'y' | 'faction' | 'color'>>, faction: Faction): LieUnit[] =>
  [...marks].map((m) => ({ kind: m.kind, x: m.x, y: m.y, faction: m.faction ?? faction, ...(m.color === undefined ? {} : { color: m.color }) }));
const lieHouses = (marks: Iterable<BuildingMark>, faction: Faction): LieHouse[] =>
  [...marks].map((b) => ({ kind: b.kind, x: b.x, y: b.y, size: b.size, faction: b.faction ?? faction, ...(b.color === undefined ? {} : { color: b.color }) }));
/** Pudottaa tyhjät taulukot. */
const filled = (lie: RevealLie): RevealLie => Object.fromEntries(Object.entries(lie).filter(([, v]) => !(Array.isArray(v) && v.length === 0))) as unknown as RevealLie;

/** Väärennöksen paikat kartalla. under = ruudut, jotka ovat muutoksessa vain rakennuksen takia. */
function placesOf(w: World, me: PlayerId, f: Forgery, under: ReadonlySet<number>): RevealLie {
  const by = w.players[f.by], base: RevealLie = { by: by.team === w.players[me].team ? 0 : 1, delivered: f.delivered, ...(w.colored ? { color: by.color } : {}) };
  if ('order' in f.thing) {
    const { order, forged } = f.thing, end = (o: Order): Vec | null => { const s = o.steps.at(-1); return s ? vec(s.dest) : null; }, to = end(forged!);
    return { ...base, order: { kind: !to ? 'stop' : forged!.steps.at(-1)!.kind === 'attack' ? 'attack' : 'move', from: vec(order.from), to, was: end(order) } };
  }
  // Piirroksessa on omistajan vihollisia eli väärentäjän puolen joukkoja.
  return filled({
    ...base, tiles: [...f.tiles].flatMap(([t, { now }]) => (under.has(t) ? [] : [t, now])),
    units: lieUnits(f.marks.values(), by.faction), goneUnits: lieUnits(f.goneMarks, by.faction),
    houses: lieHouses(f.houses.values(), by.faction), goneHouses: lieHouses(f.goneHouses, by.faction),
    mines: [...f.mines.values()].map(vec), goneMines: f.goneMines.map(vec),
  });
}

/** Ruudut, joiden muutos johtuu vain rakennuksesta: lisätyn rakennuksen pohja ja se, mitä poistetun paikalle jää. Muuten maalattu ei kuulu näihin. */
function underHouses(f: Forgery, N: number): Set<number> {
  const out = new Set([...f.houses.values()].flatMap((b) => tilesOf(b, N)));
  for (const b of f.goneHouses) for (const [t, value] of bared(b, N)) if (f.tiles.get(t)?.now === value) out.add(t);
  return out;
}
/** Usean pelaajan väärentämä piirros jaettuna tekijöittäin. */
function byAuthor(f: Forgery): Forgery[] {
  const { authors, drawn } = f;
  if (!authors || authors.since.size < 2) return [f];
  return [...authors.since].map(([by, tick]) => {
    const added = <M>(all: Map<number, M>): Map<number, M> => new Map([...all].filter(([id]) => drawn?.get(by)?.ids.has(id)));
    const gone = <M extends { id: number }>(all: M[]): M[] => all.filter((m) => authors.gone.get(m.id) === by);
    return {
      ...f, by, tick, tiles: new Map([...f.tiles].filter(([t]) => authors.tiles.get(t) === by)), marks: added(f.marks), houses: added(f.houses), mines: added(f.mines),
      goneMarks: gone(f.goneMarks), goneHouses: gone(f.goneHouses), goneMines: gone(f.goneMines),
    };
  });
}

/** Kaikkien pelaajien väärennökset jäsenneltyinä katsojan kannalta. */
export const forgeryLieEntries = (w: World, me: PlayerId): LieMsg[] => forgeryReports(w, me).map((r) => r.entry);

/** Jokainen väärennös viestinä ja kartalla katsojan kannalta. Vain ottelun loppuun: paikat kertovat kaiken. */
export function forgeryReports(w: World, me: PlayerId): { entry: LieMsg; at: RevealLie }[] {
  const side = w.players[me].team;
  const role = (id: PlayerId): 'me' | 'ally' | 'foe' => (id === me ? 'me' : w.players[id].team === side ? 'ally' : 'foe');
  const N = w.mapSize;
  return w.forgeries.flatMap((f) => ('order' in f.thing ? [f] : byAuthor(f))).flatMap((f): { entry: LieMsg; at: RevealLie }[] => {
    const s = Math.floor(f.tick / TPS);
    const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if ('order' in f.thing) {
      const { order, forged, added, dropped } = f.thing, a = forged!.steps.at(-1), b = order.steps.at(-1);
      return [{ at: placesOf(w, me, f, new Set()), entry: {
        k: 'forgeryOrder', time, by: role(f.by), owner: role(f.owner), kind: f.kind,
        action: !a ? 'stop' : a.kind === 'attack' ? 'attack' : 'move',
        sameSpot: Boolean(a && b && dist(a.dest, b.dest) < 2),
        delivered: f.delivered, ...(added.size > 0 ? { added: added.size } : {}), ...(dropped.length > 0 ? { dropped: dropped.length } : {}),
      } }];
    }
    const addedUnits = countKinds([...f.marks.values()].map((m) => m.kind));
    const addedHouses = countKinds([...f.houses.values()].map((m) => m.kind));
    const goneUnits = countKinds(f.goneMarks.map((m) => m.kind));
    const goneHouses = countKinds(f.goneHouses.map((b) => b.kind));
    const under = underHouses(f, N);
    const paintedMap = new Map<number, number>();
    for (const [t, { now }] of f.tiles) if (!under.has(t)) paintedMap.set(now, (paintedMap.get(now) ?? 0) + 1);
    const painted = [...paintedMap];
    const mines = { ...(f.mines.size > 0 ? { addedMines: f.mines.size } : {}), ...(f.goneMines.length > 0 ? { goneMines: f.goneMines.length } : {}) };
    if (!addedUnits.length && !addedHouses.length && !goneUnits.length && !goneHouses.length && !painted.length && !f.mines.size && !f.goneMines.length) return [];
    return [{ at: placesOf(w, me, f, under), entry: {
      k: 'forgerySketch', time, by: role(f.by), owner: role(f.owner), kind: f.kind,
      addedUnits, addedHouses, goneUnits, goneHouses, painted, ...mines, delivered: f.delivered,
    } }];
  });
}

/** Kaikkien pelaajien väärennökset lauseina katsojan kannalta. */
export function forgeryLies(w: World, me: PlayerId): string[] {
  return forgeryLieEntries(w, me).map((m) => formatLieMsg(m));
}
