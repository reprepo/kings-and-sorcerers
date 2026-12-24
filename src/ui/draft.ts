// Kartan väärennöksen luonnos: muutokset kootaan vaiheiksi, ja ne lähetetään vasta valmiina. Ei DOMia.
import { TERRAIN_NAMES_EN, TERRAIN_NAMES_FI, getLang, localizedRecord, tr } from '../i18n';
import { LIMITS } from '../net/protocol';
import { BUILDINGS, forgeReaches, isShip, PUPIL_FORGE, TRAINING } from '../sim/data';
import { bared, wetIn } from '../sim/forge';
import { tilesOf } from '../sim/places';
import { isTrainable } from '../sim/units';
import { idx, inMap, MAP_SIZE, mapSizeOf, overlaps, T } from '../sim/types';
import type { BuildingKind, Chart, Faction, ForgeResult, MapEdit, Mark, UnitKind, Vec } from '../sim/types';
import { buildingAt, placementTile } from './economy';
import { KIND_ORDER } from './logic';
import { wallLine } from './walls';

/** Yksi kumottava vaihe. Luonnoksessa lisätyillä on negatiivinen id. */
export type Action =
  | { type: 'paint'; value: number; tiles: number[] }
  | { type: 'addMark'; id: number; kind: UnitKind; x: number; y: number }
  | { type: 'addBuilding'; id: number; kind: BuildingKind; x: number; y: number }
  | { type: 'addMine'; id: number; x: number; y: number }
  | { type: 'removeMark' | 'removeBuilding' | 'removeMine'; id: number };

const TERRAIN_VALUES = [T.GRASS, T.FOREST, T.MOUNTAIN, T.WATER, T.BRIDGE, T.UNKNOWN] as const;
export const TERRAINS: readonly { value: number; readonly name: string }[] = TERRAIN_VALUES.map((value) => ({
  value,
  get name(): string { return (getLang() === 'fi' ? TERRAIN_NAMES_FI : TERRAIN_NAMES_EN)[value]!; },
}));
/** Joukot, joita karttaan voi piirtää: oman factionin omat, koska ne ovat pelaajan joukkoja. */
export const markKinds = (faction: Faction, sea = true): UnitKind[] =>
  KIND_ORDER.filter((k) => (sea || !isShip(k)) && (k === 'commander' || (isTrainable(k) && [undefined, faction].includes(TRAINING[k].faction))));
/** Laivat ja telakka vain Saaristoon: muualla niitä ei voi olla, ja väärennös paljastuisi heti. */
export const houseKinds = (sea = true): BuildingKind[] => (Object.keys(BUILDINGS) as BuildingKind[]).filter((k) => sea || k !== 'shipyard');

// ---- Sivellin ----
/** Siveltimen ruudut hiiren ympärillä. Kartan ulkopuoli jää pois. */
export function brushTiles(p: Vec, size: 1 | 3, mapSize = MAP_SIZE): number[] {
  const out: number[] = [], r = (size - 1) / 2, cx = Math.floor(p.x), cy = Math.floor(p.y);
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (inMap(x, y, mapSize)) out.push(idx(x, y, mapSize));
  return out;
}
/** Ruudut, joiden yli sivellin kulki kahden hiiren kohdan välillä. Nopeakaan veto ei jätä aukkoja. */
export function strokeTiles(from: Vec, to: Vec, size: 1 | 3, mapSize = MAP_SIZE): number[] {
  const t = (p: Vec): Vec => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
  return [...new Set(wallLine(t(from), t(to)).flatMap((c) => brushTiles(c, size, mapSize)))];
}

// ---- Luonnos kartalla ----
/** Maalattavat ruudut: rakennusten alle ei maalata, eikä ruutuun, jossa on jo sama maasto. */
export function paintable(chart: Chart, tiles: readonly number[], value: number): number[] {
  const size = mapSizeOf(chart.terrain) || MAP_SIZE;
  const houses = [...chart.buildings.values()];
  return tiles.filter((i) => chart.terrain[i] !== value && !buildingAt(houses, { x: i % size + 0.5, y: Math.floor(i / size) + 0.5 }));
}

/** Piirros, jossa luonnoksen vaiheet näkyvät. Alkuperäinen ei muutu. */
export function applyDraft(base: Chart, actions: readonly Action[], tick: number): Chart {
  const size = mapSizeOf(base.terrain) || MAP_SIZE;
  const out: Chart = { terrain: base.terrain.slice(), seenAt: base.seenAt, marks: new Map(base.marks), buildings: new Map(base.buildings), mines: base.mines.map((m) => ({ ...m })), seaMines: new Map(base.seaMines) };
  // Miina katoaa, kun sen ruutu maalataan muuksi kuin vedeksi tai sen päälle tulee rakennus: uuden takia palvelin hylkäisi kaiken, ja maalle jäänyt vanha paljastaisi väärennöksen.
  const sink = (tiles: readonly number[]): void => { for (const m of [...out.seaMines.values()]) if (tiles.includes(idx(Math.floor(m.x), Math.floor(m.y), size))) out.seaMines.delete(m.id); };
  for (const a of actions) switch (a.type) {
    case 'paint':
      for (const i of a.tiles) out.terrain[i] = a.value;
      if (a.value !== T.WATER && a.value !== T.ICE) sink(a.tiles);
      break;
    case 'addMark': out.marks.set(a.id, { id: a.id, kind: a.kind, x: a.x, y: a.y, tick }); break;
    case 'removeMark': out.marks.delete(a.id); break;
    case 'addBuilding': {
      const { size: wide } = BUILDINGS[a.kind], wet = wetIn(out.terrain, a.kind, a.x, a.y, wide);
      const b = { id: a.id, kind: a.kind, x: a.x, y: a.y, size: wide, tick, ...(wet ? { wet } : {}) };
      out.buildings.set(a.id, b);
      sink(tilesOf(b, size));
      break;
    }
    case 'removeBuilding': {
      const b = out.buildings.get(a.id);
      if (!b || !out.buildings.delete(a.id) || a.id < 0) break; // luonnoksessa lisätyn alla maasto on ennallaan
      if (b.under) tilesOf(b, size).forEach((i, n) => { out.terrain[i] = b.under![n]!; });
      else for (const [i, value] of bared(b, size)) if (out.terrain[i] !== T.UNKNOWN) out.terrain[i] = value;
      break;
    }
    case 'addMine': out.seaMines.set(a.id, { id: a.id, x: a.x, y: a.y }); break;
    case 'removeMine': out.seaMines.delete(a.id);
  }
  return out;
}

/** Muutokset lähetettäviksi: maastosta vain lopputulos, ja luonnoksessa lisätty ja taas pyyhitty jää kokonaan pois. */
export function toEdits(base: Chart, actions: readonly Action[]): MapEdit[] {
  const { marks, buildings, seaMines } = applyDraft(base, actions, 0), { terrain: bare } = applyDraft(base, actions.filter((a) => a.type === 'removeBuilding'), 0), tiles = new Map<number, number>(), things: MapEdit[] = [];
  for (const a of actions) switch (a.type) {
    case 'paint': for (const i of a.tiles) tiles.set(i, a.value); break;
    case 'addMark': if (marks.has(a.id)) things.push({ type: a.type, kind: a.kind, x: a.x, y: a.y }); break;
    case 'addBuilding': if (buildings.has(a.id)) things.push({ type: a.type, kind: a.kind, x: a.x, y: a.y }); break;
    case 'addMine': if (seaMines.has(a.id)) things.push({ type: a.type, x: a.x, y: a.y }); break;
    case 'removeMine': break; // alla: myös maalattu ruutu ja rakennus poistavat miinan
    default: if (a.id >= 0) things.push({ type: a.type, id: a.id });
  }
  for (const id of base.seaMines.keys()) if (!seaMines.has(id)) things.push({ type: 'removeMine', id });
  // Poistot ennen lisäyksiä, jotta uuden rakennuksen paikka on vapaa.
  const order = (e: MapEdit): number => (e.type === 'removeMark' || e.type === 'removeBuilding' || e.type === 'removeMine' ? 0 : e.type === 'terrain' ? 1 : 2);
  const terrain = [...tiles].filter(([i, v]) => bare[i] !== v).map(([tile, value]): MapEdit => ({ type: 'terrain', tile, value }));
  return [...things, ...terrain].sort((a, b) => order(a) - order(b));
}

/** Näkyvätkö lähetetyt muutokset piirroksessa: vastaus voi kadota katkoksessa, vaikka väärennös meni läpi. before = piirros lähetettäessä. */
export function landed(before: Chart, now: Chart, edits: readonly MapEdit[]): boolean {
  const fresh = <M extends { id: number; x: number; y: number }>(old: Map<number, M>, all: Map<number, M>, e: Vec, kind?: string): boolean =>
    [...all.values()].some((m) => !old.has(m.id) && m.x === e.x && m.y === e.y && (kind === undefined || (m as { kind?: string }).kind === kind));
  return edits.length > 0 && edits.every((e) => {
    switch (e.type) {
      case 'terrain': return now.terrain[e.tile] === e.value;
      case 'addMark': return fresh(before.marks, now.marks, e, e.kind);
      case 'addBuilding': return fresh(before.buildings, now.buildings, e, e.kind);
      case 'addMine': return fresh(before.seaMines, now.seaMines, e);
      case 'removeMark': return !now.marks.has(e.id);
      case 'removeBuilding': return !now.buildings.has(e.id);
      case 'removeMine': return !now.seaMines.has(e.id);
    }
  });
}

// ---- Mitä saa tehdä ----
export type Tool = 'mark' | 'building' | 'terrain' | 'mine' | 'erase';
/** Miksi väärennöstä ei voi lähettää manan puolesta, tai null. mana = kantamalla olevan sorcererin mana, null = ei tiedossa. */
export const manaFail = (cost: number, mana: number | null): string | null =>
  (mana !== null && mana < cost
    ? (getLang() === 'fi' ? `Mana ei riitä: tarvitaan ${cost}, nyt ${Math.floor(mana)}` : `Not enough mana: need ${cost}, have ${Math.floor(mana)}`)
    : null);

/** Rakennuksen vasen yläruutu hiiren kohdalla ja syy, jos paikka ei kelpaa. */
export function houseSpot(chart: Chart, kind: BuildingKind, mouse: Vec): { at: Vec; fail: string | null } {
  const at = placementTile(kind, mouse, mapSizeOf(chart.terrain) || MAP_SIZE), spot = { ...at, size: BUILDINGS[kind].size };
  const hit = [...chart.buildings.values()].some((b) => overlaps(spot, b));
  return { at, fail: hit ? tr('There is already a building here', 'Tässä on jo rakennus') : null };
}
/** Käykö miina tähän: vain piirroksen veteen. */
export function mineFail(chart: Chart, p: Vec): string | null {
  const n = mapSizeOf(chart.terrain) || MAP_SIZE, t = chart.terrain[idx(Math.floor(p.x), Math.floor(p.y), n)];
  return (t === T.WATER || t === T.ICE) && !buildingAt([...chart.buildings.values()], p) ? null : tr('A mine fits only in water', 'Miina käy vain veteen');
}
/** Miksi kohtaa ei voi muuttaa, kun oppilas hallitsee piirtäjää, tai null. */
export const reachFail = (limit: Vec | undefined, e: MapEdit, mapSize: number): string | null =>
  (forgeReaches(limit, e, mapSize) ? null : tr(`Too far from the place of capture (max ${PUPIL_FORGE.edit} tiles)`, `Liian kaukana kaappauspaikasta (enintään ${PUPIL_FORGE.edit} ruutua)`));
/** Mitä pyyhekumi poistaisi: merkintä ensin, sitten miina ja rakennus. Merkinnän etsii kutsuja, koska sen koko riippuu zoomista. */
export function eraseAction(chart: Chart, mark: Mark | null, p: Vec): (Action & { type: 'removeMark' | 'removeBuilding' | 'removeMine' }) | null {
  if (mark) return { type: 'removeMark', id: mark.id };
  let mine: number | null = null, best = 0.8;
  for (const m of chart.seaMines.values()) { const d = Math.hypot(m.x - p.x, m.y - p.y); if (d < best) { best = d; mine = m.id; } }
  if (mine !== null) return { type: 'removeMine', id: mine };
  const b = buildingAt([...chart.buildings.values()], p);
  return b && { type: 'removeBuilding', id: b.id };
}

/** Suuri luku ryhmiteltynä: 2 000 tai 2,000. Väli on sitova, jotta luku ei katkea riville. */
const grouped = (n: number, fi: boolean): string => String(n).replace(/\B(?=(\d{3})+$)/g, fi ? '\u00a0' : ',');
/** Verkkopelissä yhteen väärennökseen mahtuu LIMITS.edits muutosta: jokainen maalattu ruutu, joukko ja rakennus on yksi. */
export function editCount(n: number): { text: string; over: boolean } {
  const max = LIMITS.edits, fi = getLang() === 'fi', share = `${grouped(n, fi)}\u00a0/\u00a0${grouped(max, fi)}`;
  if (n <= max) return { text: tr(`${share} changes pending.`, `${share} muutosta odottaa.`), over: false };
  const extra = grouped(n - max, fi), one = n - max === 1;
  return {
    text: tr(`${share} changes. Undo at least ${extra} ${one ? 'change' : 'changes'}, or nothing will be sent.`, `${share} muutosta. Kumoa vähintään ${extra} ${one ? 'muutos' : 'muutosta'}, muuten mitään ei lähetetä.`),
    over: true,
  };
}

export const FORGE_FAIL: Record<Exclude<ForgeResult, 'ok'>, string> = localizedRecord(
  {
    far: 'Sorcerer is no longer close enough', limit: `Too many changes: one forgery holds at most ${grouped(LIMITS.edits, false)}`, mana: 'Sorcerer does not have enough mana', notPossible: 'Cannot apply this change',
  },
  {
    far: 'Velho ei ole enää tarpeeksi lähellä', limit: `Muutoksia on liikaa: yhteen väärennökseen mahtuu enintään ${grouped(LIMITS.edits, true)}`, mana: 'Velhon mana ei riitä', notPossible: 'Muutosta ei voi tehdä',
  },
);
