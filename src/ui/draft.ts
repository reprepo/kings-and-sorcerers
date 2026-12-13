// Kartan väärennöksen luonnos: muutokset kootaan vaiheiksi, ja ne lähetetään vasta valmiina. Ei DOMia.
import { BUILDINGS, FORGE, TRAINING } from '../sim/data';
import { idx, inMap, MAP_SIZE, T } from '../sim/types';
import type { BuildingKind, Chart, Faction, ForgeResult, MapEdit, Mark, ThrallView, UnitKind, Vec } from '../sim/types';
import { buildingAt, placementTile } from './economy';
import { KIND_ORDER } from './logic';
import { wallLine } from './walls';

/** Yksi kumottava vaihe. Luonnoksessa lisätyillä on negatiivinen id. */
export type Action =
  | { type: 'paint'; value: number; tiles: number[] }
  | { type: 'addMark'; id: number; kind: UnitKind; x: number; y: number }
  | { type: 'addBuilding'; id: number; kind: BuildingKind; x: number; y: number }
  | { type: 'removeMark' | 'removeBuilding'; id: number };

export const TERRAINS: readonly { value: number; name: string }[] = [
  { value: T.GRASS, name: 'Ruoho' }, { value: T.FOREST, name: 'Metsä' }, { value: T.MOUNTAIN, name: 'Vuori' },
  { value: T.WATER, name: 'Vesi' }, { value: T.BRIDGE, name: 'Silta' }, { value: T.UNKNOWN, name: 'Tyhjä' },
];
/** Joukot, joita karttaan voi piirtää: oman factionin omat, koska ne ovat pelaajan joukkoja. */
export const markKinds = (faction: Faction): UnitKind[] =>
  KIND_ORDER.filter((k) => k === 'commander' || [undefined, faction].includes(TRAINING[k as keyof typeof TRAINING].faction));
export const HOUSE_KINDS = Object.keys(BUILDINGS) as BuildingKind[];

// ---- Sivellin ----
/** Siveltimen ruudut hiiren ympärillä. Kartan ulkopuoli jää pois. */
export function brushTiles(p: Vec, size: 1 | 3): number[] {
  const out: number[] = [], r = (size - 1) / 2, cx = Math.floor(p.x), cy = Math.floor(p.y);
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (inMap(x, y)) out.push(idx(x, y));
  return out;
}
/** Ruudut, joiden yli sivellin kulki kahden hiiren kohdan välillä. Nopeakaan veto ei jätä aukkoja. */
export function strokeTiles(from: Vec, to: Vec, size: 1 | 3): number[] {
  const t = (p: Vec): Vec => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
  return [...new Set(wallLine(t(from), t(to)).flatMap((c) => brushTiles(c, size)))];
}

// ---- Luonnos kartalla ----
const footprint = (b: { x: number; y: number; size: number }): number[] => {
  const out: number[] = [];
  for (let y = b.y; y < b.y + b.size; y++) for (let x = b.x; x < b.x + b.size; x++) out.push(idx(x, y));
  return out;
};
/** Maalattavat ruudut: rakennusten alle ei maalata, eikä ruutuun, jossa on jo sama maasto. */
export function paintable(chart: Chart, tiles: readonly number[], value: number): number[] {
  const houses = [...chart.buildings.values()];
  return tiles.filter((i) => chart.terrain[i] !== value && !buildingAt(houses, { x: i % MAP_SIZE + 0.5, y: Math.floor(i / MAP_SIZE) + 0.5 }));
}

/** Piirros, jossa luonnoksen vaiheet näkyvät. Alkuperäinen ei muutu. */
export function applyDraft(base: Chart, actions: readonly Action[], tick: number): Chart {
  const out: Chart = { terrain: base.terrain.slice(), seenAt: base.seenAt, marks: new Map(base.marks), buildings: new Map(base.buildings) };
  const ground = (b: { x: number; y: number; size: number }): void => { for (const i of footprint(b)) if (out.terrain[i] !== T.UNKNOWN) out.terrain[i] = T.GRASS; };
  for (const a of actions) switch (a.type) {
    case 'paint': for (const i of a.tiles) out.terrain[i] = a.value; break;
    case 'addMark': out.marks.set(a.id, { id: a.id, kind: a.kind, x: a.x, y: a.y, tick }); break;
    case 'removeMark': out.marks.delete(a.id); break;
    case 'addBuilding': out.buildings.set(a.id, { id: a.id, kind: a.kind, x: a.x, y: a.y, size: BUILDINGS[a.kind].size, tick }); break;
    case 'removeBuilding': {
      const b = out.buildings.get(a.id);
      if (b && out.buildings.delete(a.id)) ground(b);
    }
  }
  return out;
}

/** Muutokset lähetettäviksi: maastosta vain lopputulos, ja luonnoksessa lisätty ja taas pyyhitty jää kokonaan pois. */
export function toEdits(base: Chart, actions: readonly Action[]): MapEdit[] {
  const gone = new Set(actions.flatMap((a) => (a.type === 'removeMark' || a.type === 'removeBuilding' ? [`${a.type}${a.id}`] : [])));
  const tiles = new Map<number, number>(), things: MapEdit[] = [];
  for (const a of actions) switch (a.type) {
    case 'paint': for (const i of a.tiles) tiles.set(i, a.value); break;
    case 'addMark': if (!gone.has(`removeMark${a.id}`)) things.push({ type: a.type, kind: a.kind, x: a.x, y: a.y }); break;
    case 'addBuilding': if (!gone.has(`removeBuilding${a.id}`)) things.push({ type: a.type, kind: a.kind, x: a.x, y: a.y }); break;
    default: if (a.id >= 0) things.push({ type: a.type, id: a.id });
  }
  // Poistot ennen lisäyksiä, jotta uuden rakennuksen paikka on vapaa.
  const order = (e: MapEdit): number => (e.type === 'removeMark' || e.type === 'removeBuilding' ? 0 : e.type === 'terrain' ? 1 : 2);
  const terrain = [...tiles].filter(([i, v]) => base.terrain[i] !== v).map(([tile, value]): MapEdit => ({ type: 'terrain', tile, value }));
  return [...things, ...terrain].sort((a, b) => order(a) - order(b));
}

// ---- Mitä saa tehdä ----
export type Tool = 'mark' | 'building' | 'terrain' | 'erase';
export const isMarkEdit = (e: MapEdit): boolean => e.type === 'addMark' || e.type === 'removeMark';
/** Luonnoksen hinta ja raja. left = montako merkintää voi vielä muuttaa, null = ei rajaa. */
export interface Budget { left: number | null; cost: number; marks: number; max: number | null }
export function budget(edit: NonNullable<ThrallView['edit']>, edits: readonly MapEdit[]): Budget {
  const marks = edits.filter(isMarkEdit).length;
  if (edit.by !== 'sorcerer') return { left: null, cost: 0, marks, max: null };
  const max = edit.left ?? FORGE.sorcererEdits;
  return { left: Math.max(0, max - marks), cost: marks * FORGE.sorcererMana, marks, max };
}
/** Miksi yhtä merkintää ei voi enää muuttaa, tai null. mana = vieressä olevan sorcererin mana, null = ei tiedossa. */
export function limitFail(b: Budget, mana: number | null): string | null {
  if (b.left === null) return null;
  if (b.left < 1) return 'Sorcerer ei voi muuttaa enempää tässä kartassa';
  const need = b.cost + FORGE.sorcererMana;
  return mana !== null && mana < need ? `Mana ei riitä: tarvitaan ${need}, nyt ${Math.floor(mana)}` : null;
}
/** Miksi luonnosta ei voi lähettää, tai null. Writer on voinut lähteä ja sorcerer jäädä. */
export const sendFail = (edit: NonNullable<ThrallView['edit']>, edits: readonly MapEdit[]): string | null =>
  (edit.by === 'sorcerer' && edits.some((e) => !isMarkEdit(e)) ? 'Writer ei ole enää vieressä. Sorcerer voi muuttaa vain joukkoja. Tuo writer takaisin tai kumoa muut muutokset.'
    : edit.by === 'sorcerer' && budget(edit, edits).marks > (edit.left ?? FORGE.sorcererEdits) ? 'Sorcerer ei voi muuttaa näin montaa joukkoa. Kumoa osa.' : null);

/** Rakennuksen vasen yläruutu hiiren kohdalla ja syy, jos paikka ei kelpaa. */
export function houseSpot(chart: Chart, kind: BuildingKind, mouse: Vec): { at: Vec; fail: string | null } {
  const at = placementTile(kind, mouse), { size } = BUILDINGS[kind];
  const hit = [...chart.buildings.values()].some((b) => at.x < b.x + b.size && b.x < at.x + size && at.y < b.y + b.size && b.y < at.y + size);
  return { at, fail: hit ? 'Tässä on jo rakennus' : null };
}
/** Mitä pyyhekumi poistaisi: merkintä ensin, sitten rakennus. Merkinnän etsii kutsuja, koska sen koko riippuu zoomista. */
export function eraseAction(chart: Chart, mark: Mark | null, p: Vec): (Action & { type: 'removeMark' | 'removeBuilding' }) | null {
  if (mark) return { type: 'removeMark', id: mark.id };
  const b = buildingAt([...chart.buildings.values()], p);
  return b && { type: 'removeBuilding', id: b.id };
}

export const FORGE_FAIL: Record<Exclude<ForgeResult, 'ok'>, string> = {
  far: 'Väärentäjä ei ole enää vieressä', limit: 'Sorcerer ei voi muuttaa näin montaa joukkoa', mana: 'Sorcererin mana ei riitä', notPossible: 'Muutosta ei voi tehdä',
};
