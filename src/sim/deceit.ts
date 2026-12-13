// Väärentäminen: hallitun scoutin piirros ja hallitun lähetin käsky (docs/VAIHE3.md), ja niiden paljastaminen ottelun lopuksi.
// Syötteet tulevat suoraan verkosta, joten mikä tahansa arvo pitää kestää.
import { BUILDINGS, FORGE } from './data';
import { forge, newest, type Edit } from './forge';
import { clampToMap, makeOrder } from './orders';
import { tilesOf } from './places';
import {
  MAP_SIZE, T, TPS, idx, inMap,
  type BuildingKind, type BuildingMark, type Chart, type ForgeResult, type Letter, type LetterView, type MapEdit, type Mark, type PlayerId, type Stance, type ThrallView, type UnitKind,
} from './types';
import { STATS, isChief, sketches } from './units';
import { dist, vec, type Courier, type Unit, type World } from './world';

/** Yhden piirroksen tai käskyn kaikki muutokset. Samat muutokset eri kerroilla ovat yksi väärennös. */
export interface Forgery {
  tick: number; by: PlayerId; owner: PlayerId; kind: UnitKind; // kenen yksikkö ja minkälainen
  thing: Chart | Courier;
  delivered: boolean;
  // Piirros. was = maasto ennen väärennöstä
  tiles: Map<number, { was: number; now: number }>;
  marks: Map<number, Mark>; goneMarks: UnitKind[];
  houses: Map<number, BuildingMark>; goneHouses: BuildingMark[];
  bySorcerer: number;          // merkintöjä, jotka sorcerer on muuttanut
}

export const forgeryOf = (w: World, thing: Chart | Courier | null): Forgery | undefined => w.forgeries.find((f) => f.thing === thing);
function record(w: World, u: Unit, thing: Chart | Courier): Forgery {
  let f = forgeryOf(w, thing);
  if (!f) {
    f = {
      tick: w.tick, by: u.master, owner: u.owner, kind: u.kind, thing, delivered: false,
      tiles: new Map(), marks: new Map(), goneMarks: [], houses: new Map(), goneHouses: [], bySorcerer: 0,
    };
    w.forgeries.push(f);
  }
  return f;
}

// ---- Kuka voi väärentää ----

type Edition = NonNullable<ThrallView['edit']>;

/** Isännän omat, jotka ovat hallitun vieressä. Itse hallinnassa oleva ei osaa auttaa. */
const helpers = (w: World, u: Unit, ok: (k: UnitKind) => boolean): Unit[] =>
  w.units.filter((o) => o.owner === u.master && !o.thrall && !o.dead && ok(o.kind) && dist(o, u) <= FORGE.radius);

/** Käsky, jonka voi vielä muuttaa: lähetti ei ole palaamassa. */
const openOrder = (u: Unit): Courier | null => (u.courier && !u.courier.home && u.courier.todo.length > 0 ? u.courier : null);

/** Mitä hallitulta voi juuri nyt väärentää. */
export function editionOf(w: World, u: Unit): Edition | null {
  const near = (k: UnitKind): boolean => helpers(w, u, (o) => o === k).length > 0;
  if (openOrder(u)) return near('writer') ? { what: 'order', by: 'writer', left: null } : helpers(w, u, isChief).length > 0 ? { what: 'order', by: 'chief', left: null } : null;
  if (!u.sketch || !sketches(u.kind)) return null;
  if (near('writer')) return { what: 'sketch', by: 'writer', left: null };
  return near('sorcerer') ? { what: 'sketch', by: 'sorcerer', left: FORGE.sorcererEdits - (forgeryOf(w, u.sketch)?.bySorcerer ?? 0) } : null;
}

/** Pelaajan hallitsema yksikkö. Kaikki muut tunnukset, myös keksityt, ovat samanlaisia. */
const heldBy = (w: World, me: PlayerId, id: number): Unit | null => {
  const u = w.byId.get(id);
  return u && u.thrall && u.master === me && !u.dead ? u : null;
};

// ---- Piirros ----

const copyOf = (c: Chart): Chart => ({
  terrain: c.terrain.slice(), seenAt: c.seenAt.slice(), marks: new Map([...c.marks].map(([id, m]) => [id, { ...m }])), buildings: new Map([...c.buildings].map(([id, b]) => [id, { ...b }])),
});

export function openSketch(w: World, me: PlayerId, unitId: number): Chart | null {
  const u = heldBy(w, me, unitId);
  return u?.sketch && editionOf(w, u)?.what === 'sketch' ? copyOf(u.sketch) : null;
}

const PAINTS: readonly number[] = [T.GRASS, T.FOREST, T.MOUNTAIN, T.WATER, T.BRIDGE, T.UNKNOWN];
const has = <K extends string>(table: Record<K, unknown>, k: unknown): k is K => typeof k === 'string' && Object.hasOwn(table, k);
const inside = (p: { x: number; y: number }): boolean => Number.isFinite(p.x) && Number.isFinite(p.y) && inMap(p.x, p.y);

/** Muutos sellaisena kuin se tehdään piirrokseen. null = mahdoton, 'none' = ei mitään tehtävää. */
function edited(sketch: Chart, e: MapEdit, latest: number, nextId: () => number): Edit | null | 'none' {
  const covered = (t: number): boolean => [...sketch.buildings.values()].some((b) => tilesOf(b).includes(t));
  switch (e.type) {
    case 'terrain':
      if (!Number.isInteger(e.tile) || e.tile < 0 || e.tile >= MAP_SIZE * MAP_SIZE || !PAINTS.includes(e.value) || covered(e.tile)) return null;
      return sketch.terrain[e.tile] === e.value ? 'none' : { type: 'terrain', tile: e.tile, value: e.value };
    case 'addMark': {
      if (!has(STATS, e.kind) || !inside(e)) return null;
      // Aito merkintä on yhtä vanha kuin ruutu, jossa se on.
      const seen = sketch.seenAt[idx(Math.floor(e.x), Math.floor(e.y))];
      return { type: 'addMark', mark: { id: nextId(), kind: e.kind, x: e.x, y: e.y, tick: seen < 0 ? latest : seen } };
    }
    case 'addBuilding': {
      if (!has(BUILDINGS, e.kind) || !Number.isInteger(e.x) || !Number.isInteger(e.y)) return null;
      const { size } = BUILDINGS[e.kind], box = { x: e.x, y: e.y, size };
      if (!inMap(e.x, e.y) || !inMap(e.x + size - 1, e.y + size - 1) || tilesOf(box).some(covered)) return null;
      const seen = Math.max(...tilesOf(box).map((t) => sketch.seenAt[t]));
      return { type: 'addBuilding', mark: { id: nextId(), kind: e.kind, ...box, tick: seen < 0 ? latest : seen } };
    }
    case 'removeMark': return sketch.marks.has(e.id) ? { type: 'removeMark', id: e.id } : 'none'; // merkintä ehti kadota luonnostelun aikana
    case 'removeBuilding': return sketch.buildings.has(e.id) ? { type: 'removeBuilding', id: e.id } : 'none';
    default: return null;
  }
}

/** Kaikki muutokset tai ei yhtäkään. */
export function forgeSketch(w: World, me: PlayerId, unitId: number, edits: MapEdit[]): ForgeResult {
  const u = heldBy(w, me, unitId);
  if (!u?.sketch || u.courier) return 'notPossible';
  const edition = editionOf(w, u);
  if (!edition) return 'far';
  const limited = edition.by === 'sorcerer';
  if (limited && edits.some((e) => e.type !== 'addMark' && e.type !== 'removeMark')) return 'notPossible';

  // Väärennetty saa numeron isännän joukkojen sarjasta, koska aidotkin merkinnät ovat siitä. Numerot kuluvat vasta lopuksi.
  const { ids } = w.players[me], draft = copyOf(u.sketch), latest = newest(u.sketch);
  let next = ids.next;
  const steps: { edit: Edit; mark?: Mark; house?: BuildingMark }[] = [], was = new Map<number, number>();
  for (const e of edits) {
    const edit = edited(draft, e, latest, () => next++);
    if (edit === null) return 'notPossible';
    if (edit === 'none') continue;
    const house = edit.type === 'removeBuilding' ? draft.buildings.get(edit.id)! : edit.type === 'addBuilding' ? edit.mark : undefined;
    for (const t of edit.type === 'terrain' ? [edit.tile] : house ? tilesOf(house) : []) if (!was.has(t)) was.set(t, draft.terrain[t]);
    steps.push({ edit, house, ...(edit.type === 'removeMark' ? { mark: draft.marks.get(edit.id)! } : {}) });
    forge(draft, [edit], latest);
  }
  if (limited) {
    if (steps.length > edition.left!) return 'limit';
    const sorcerer = helpers(w, u, (k) => k === 'sorcerer').reduce((a, b) => (b.mana > a.mana ? b : a)), cost = steps.length * FORGE.sorcererMana;
    if (sorcerer.mana < cost) return 'mana';
    sorcerer.mana -= cost;
  }
  if (steps.length === 0) return 'ok';

  ids.next = next;
  Object.assign(u.sketch, draft);
  const f = record(w, u, u.sketch);
  if (limited) f.bySorcerer += steps.length;
  for (const { edit, mark, house } of steps) {
    // Oman väärennöksen poistaminen vain kumoaa sen.
    if (edit.type === 'addMark') f.marks.set(edit.mark.id, edit.mark);
    else if (edit.type === 'removeMark') { if (!f.marks.delete(edit.id)) f.goneMarks.push(mark!.kind); }
    else if (edit.type === 'addBuilding') f.houses.set(edit.mark.id, edit.mark);
    else if (edit.type === 'removeBuilding' && !f.houses.delete(edit.id)) f.goneHouses.push(house!);
  }
  for (const [t, value] of was) {
    const first = f.tiles.get(t)?.was ?? value, now = u.sketch.terrain[t];
    if (first === now) f.tiles.delete(t); else f.tiles.set(t, { was: first, now });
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
    kind: order.kind === 'stop' && !last ? 'stop' : last?.kind === 'attack' ? 'attack' : 'move', at: last ? vec(last.points.at(-1)!) : null, strength: last?.strength ?? 1,
    ...(order.stance ? { stance: order.stance } : {}), unitKinds: c.todo.map((t) => t.kind), from: vec(order.from),
  };
}

const STANCES: Record<Stance, true> = { fireAtWill: true, whenAttacked: true, dontAttack: true };

export function forgeLetter(w: World, me: PlayerId, unitId: number, letter: Letter): ForgeResult {
  const u = heldBy(w, me, unitId), c = u && openOrder(u);
  if (!u || !c) return 'notPossible';
  if (!editionOf(w, u)) return 'far';
  const { kind, at, strength, stance } = letter, go = kind === 'move' || kind === 'attack';
  if ((!go && kind !== 'stop') || ![1, 2, 3].includes(strength) || (stance !== undefined && !has(STANCES, stance))) return 'notPossible';
  if (go && !(at && Number.isFinite(at.x) && Number.isFinite(at.y))) return 'notPossible';
  // Muut asetukset säilyvät, jotta joukko ei poikkea odotetusta enempää kuin väärentäjä halusi.
  const old = c.order, last = old.steps.at(-1), fight = go ? (kind === 'move' && last?.kind === 'move' ? last.fight : undefined) : old.fight;
  c.forged = makeOrder(w, u.owner, {
    unitIds: [], kind, points: go ? [clampToMap(at!)] : [], strength,
    ...(stance ? { stance } : {}), ...(fight !== undefined ? { fight } : {}),
    ...(old.returnHome !== undefined ? { returnHome: old.returnHome } : {}), ...(old.burrow !== undefined ? { burrow: old.burrow } : {}),
  }, c.todo.map((t) => ({ id: t.id, kind: t.kind, x: t.at.x, y: t.at.y })), old.chart, old.seq);
  c.forged.from = old.from;
  for (const s of c.forged.steps) s.from = old.from;
  record(w, u, c);
  return 'ok';
}

// ---- Paljastus ----

const UNIT_WORDS: Record<UnitKind, [string, string]> = { // yksikkö ja partitiivi
  commander: ['kuningas', 'kuningasta'], minicommander: ['minikomentaja', 'minikomentajaa'], worker: ['työläinen', 'työläistä'], scout: ['scout', 'scoutia'],
  messenger: ['lähetti', 'lähettiä'], sorcerer: ['sorcerer', 'sorcereria'], writer: ['writer', 'writeria'], decoy: ['valejoukko', 'valejoukkoa'],
  swordsman: ['miekkamies', 'miekkamiestä'], spearman: ['keihäsmies', 'keihäsmiestä'], archer: ['jousimies', 'jousimiestä'], cavalry: ['ratsumies', 'ratsumiestä'],
  catapult: ['katapultti', 'katapulttia'], giant: ['jätti', 'jättiä'], flyingWagon: ['flying wagon', 'flying wagonia'], spy: ['vakooja', 'vakoojaa'], mole: ['M.O.L.E', 'M.O.L.E:a'],
};
const HOUSE_WORDS: Record<BuildingKind, [string, string]> = {
  main: ['päärakennus', 'päärakennusta'], barracks: ['parakit', 'parakkia'], farm: ['maatila', 'maatilaa'], lumberMill: ['lumber mill', 'lumber milliä'],
  blacksmith: ['blacksmith', 'blacksmithiä'], workshop: ['workshop', 'workshopia'], manaFountain: ['mana fountain', 'mana fountainia'],
  scoutTower: ['scout tower', 'scout toweria'], archerTower: ['archer tower', 'archer toweria'], cannonTower: ['cannon tower', 'cannon toweria'],
  wall: ['muuri', 'muuria'], gate: ['portti', 'porttia'],
};
const GROUND_WORDS: Record<number, string> = { [T.GRASS]: 'ruohoa', [T.FOREST]: 'metsää', [T.MOUNTAIN]: 'vuorta', [T.WATER]: 'vettä', [T.BRIDGE]: 'siltaa', [T.UNKNOWN]: 'tyhjää' };
const GENITIVE: Partial<Record<UnitKind, [string, string]>> = { scout: ['scoutin', 'scoutisi'], spy: ['vakoojan', 'vakoojasi'], messenger: ['lähetin', 'lähettisi'] }; // toisen ja oman

const listed = (parts: string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ja ${parts.at(-1)}` : parts[0]);
function counted<K extends string>(kinds: K[], words: Record<K, [string, string]>): string {
  const n = new Map<K, number>();
  for (const k of kinds) n.set(k, (n.get(k) ?? 0) + 1);
  return listed([...n].map(([k, c]) => (c === 1 ? `1 ${words[k][0]}` : `${c} ${words[k][1]}`)));
}

/** Mitä väärennöksestä kerrotaan, tai null, jos kaikki muutokset kumottiin. */
function changesOf(f: Forgery): string | null {
  if ('order' in f.thing) {
    const { order, forged } = f.thing, a = forged!.steps.at(-1), b = order.steps.at(-1);
    const what = !a ? 'joukko käskettiin pysähtymään' : `joukko käskettiin ${a.kind === 'attack' ? 'hyökkäämään' : 'liikkumaan'} ${b && dist(a.dest, b.dest) < 2 ? 'samaan' : 'toiseen'} paikkaan`;
    return `${what}${f.delivered ? '' : ', mutta käsky ei ehtinyt perille'}.`;
  }
  const out: string[] = [];
  const added = [...(f.marks.size ? [counted([...f.marks.values()].map((m) => m.kind), UNIT_WORDS)] : []), ...(f.houses.size ? [counted([...f.houses.values()].map((m) => m.kind), HOUSE_WORDS)] : [])];
  const gone = [...(f.goneMarks.length ? [counted(f.goneMarks, UNIT_WORDS)] : []), ...(f.goneHouses.length ? [counted(f.goneHouses.map((b) => b.kind), HOUSE_WORDS)] : [])];
  if (added.length) out.push(`siihen lisättiin ${listed(added)}`);
  if (gone.length) out.push(`siitä poistettiin ${listed(gone)}`);
  const under = new Set([...f.houses.values(), ...f.goneHouses].flatMap(tilesOf)), painted = new Map<number, number>();
  for (const [t, { now }] of f.tiles) if (!under.has(t)) painted.set(now, (painted.get(now) ?? 0) + 1);
  if (painted.size) out.push(`maastoa muutettiin (${listed([...painted].map(([v, n]) => `${n} ${n === 1 ? 'ruutu' : 'ruutua'} ${GROUND_WORDS[v]}`))})`);
  if (out.length === 0) return null;
  return `${listed(out)}${f.delivered ? '' : ', mutta piirros ei ehtinyt perille'}.`;
}

/** Kaikkien pelaajien väärennökset lauseina katsojan kannalta. */
export function forgeryLies(w: World, me: PlayerId): string[] {
  const side = w.players[me].team;
  return w.forgeries.flatMap((f) => {
    const changes = changesOf(f);
    if (!changes) return [];
    const ally = (id: PlayerId): boolean => w.players[id].team === side;
    const who = f.by === me ? 'Väärensit' : ally(f.by) ? 'Liittolaisesi väärensi' : 'Vihollinen väärensi';
    const [theirs, mine] = GENITIVE[f.kind] ?? ['joukon', 'joukkosi'], whose = f.owner === me ? mine : `${ally(f.owner) ? 'liittolaisesi' : 'vihollisen'} ${theirs}`;
    const s = Math.floor(f.tick / TPS);
    return [`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${who} ${whose} ${'order' in f.thing ? 'käskyn' : 'piirroksen'}: ${changes}`];
  });
}
