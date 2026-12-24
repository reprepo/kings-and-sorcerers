import { unbindChartBounds } from './chart';
import { T, mapSizeOf, type BuildingMark, type Chart, type Mark, type SeaMineMark } from './types';
import { tilesOf } from './places';
import { isSea } from './regions';

export type Edit =
  | { type: 'terrain'; tile: number; value: number }
  | { type: 'addMark'; mark: Mark }
  | { type: 'removeMark'; id: number }
  | { type: 'addBuilding'; mark: BuildingMark }
  | { type: 'removeBuilding'; id: number }
  | { type: 'addMine'; mark: SeaMineMark }
  | { type: 'removeMine'; id: number };

/** Vedessä olevat ruudut bitteinä kuten aidossa telakassa (Building.wet). Muut rakennukset ovat aina maalla. */
export function wetIn(terrain: Uint8Array, kind: BuildingMark['kind'], x: number, y: number, size: number): number {
  if (kind !== 'shipyard') return 0;
  return tilesOf({ x, y, size }, mapSizeOf(terrain)).reduce((bits, t, i) => (isSea(terrain[t]) ? bits | (1 << i) : bits), 0);
}
/** Mitä rakennuksen paikalle jää, kun se poistetaan: ruohoa, telakan vesiruutuihin vettä. */
export const bared = (b: { x: number; y: number; size: number; wet?: number }, N: number): [tile: number, value: number][] =>
  tilesOf(b, N).map((t, i) => [t, (b.wet ?? 0) & (1 << i) ? T.WATER : T.GRASS]);

/** Piirroksen tuorein aika. */
export const newest = (chart: Chart): number => chart.seenAt.reduce((a, b) => Math.max(a, b), 0);

/**
 * Väärentää kartan. Nähdyn ruudun aika säilyy, jotta muutosta ei erota.
 * Ennen näkemätön ruutu saa piirroksen tuoreimman ajan, ja tyhjäksi pyyhitty näyttää käymättömältä.
 */
export function forge(chart: Chart, edits: Edit[], latest = newest(chart)): void {
  const N = mapSizeOf(chart.terrain);
  unbindChartBounds(chart); // muutokset voivat olla missä tahansa
  const paint = (tile: number, value: number): void => {
    chart.terrain[tile] = value;
    if (value === T.UNKNOWN) chart.seenAt[tile] = -1;
    else if (chart.seenAt[tile] < 0) chart.seenAt[tile] = latest;
  };
  for (const e of edits) {
    if (e.type === 'terrain') paint(e.tile, e.value);
    else if (e.type === 'addMark') chart.marks.set(e.mark.id, { ...e.mark });
    else if (e.type === 'removeMark') chart.marks.delete(e.id);
    else if (e.type === 'addMine') chart.seaMines.set(e.mark.id, { ...e.mark });
    else if (e.type === 'removeMine') chart.seaMines.delete(e.id);
    else if (e.type === 'addBuilding') {
      chart.buildings.set(e.mark.id, { ...e.mark });
      // Oikea rakennus nähdään aina kerralla kokonaan, joten kaikilla sen ruuduilla on sama aika.
      for (const t of tilesOf(e.mark, N)) { chart.terrain[t] = T.BUILDING; chart.seenAt[t] = e.mark.tick; }
    } else {
      const b = chart.buildings.get(e.id);
      if (b && chart.buildings.delete(e.id)) for (const [t, value] of bared(b, N)) if (chart.terrain[t] !== T.UNKNOWN) paint(t, value);
    }
  }
}
