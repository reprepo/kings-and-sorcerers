import { T, type Chart, type Mark } from './types';

export type Edit =
  | { type: 'terrain'; tile: number; value: number }
  | { type: 'addMark'; mark: Mark }
  | { type: 'removeMark'; id: number };

/**
 * Väärentää kartan. Nähdyn ruudun aika säilyy, jotta muutosta ei erota.
 * Ennen näkemätön ruutu saa piirroksen tuoreimman ajan, ja tyhjäksi pyyhitty näyttää käymättömältä.
 */
export function forge(chart: Chart, edits: Edit[]): void {
  let latest = -1;
  for (const e of edits) {
    if (e.type === 'addMark') chart.marks.set(e.mark.id, { ...e.mark });
    else if (e.type === 'removeMark') chart.marks.delete(e.id);
    else {
      chart.terrain[e.tile] = e.value;
      if (e.value === T.UNKNOWN) chart.seenAt[e.tile] = -1;
      else if (chart.seenAt[e.tile] < 0) {
        if (latest < 0) latest = chart.seenAt.reduce((a, b) => Math.max(a, b), 0);
        chart.seenAt[e.tile] = latest;
      }
    }
  }
}
