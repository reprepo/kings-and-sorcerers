// Kuninkaan ja työläisten käskynappien paikat. Jokaisella käskyllä on oma paikkansa, joten napit eivät siirry, vaikka teksti pitenee
// (Hae puuta → Palauta puu), käsky ei ole tarjolla tai valinta vaihtuu kuninkaasta työläisiin.

/** Rivin leveys on 206 osaa (2 px, style.css: .kaskyt.vakio). Leveydet riittävät pisimmälle tekstille suomeksi ja englanniksi. */
export const COLUMNS = 206;
export type Command = 'move' | 'attack' | 'fight' | 'gold' | 'patrol' | 'stop' | 'repeat' | 'wood' | 'assist' | 'repair' | 'dismantle' | 'home';
export interface Cell { row: number; from: number; width: number }

const cell = (row: number, from: number, width: number): Cell => ({ row, from, width });
/** Työläisten käskyt, myös kuninkaan ollessa mukana. */
const WORKERS: Partial<Record<Command, Cell>> = {
  move: cell(1, 1, 46), attack: cell(1, 47, 86), gold: cell(1, 133, 74),
  patrol: cell(2, 1, 45), stop: cell(2, 46, 36), repeat: cell(2, 82, 57), wood: cell(2, 139, 68),
  assist: cell(3, 1, 87), repair: cell(3, 88, 45), dismantle: cell(3, 133, 74),
  home: cell(4, 1, COLUMNS),
};
/** Kuningas yksin: Taistele on kullan paikalla, ja puun ja purkamisen paikan täyttää vieressä oleva nappi. */
const KING: Partial<Record<Command, Cell>> = {
  ...WORKERS, gold: undefined, wood: undefined, dismantle: undefined,
  fight: WORKERS.gold!, repeat: cell(2, 82, 125), repair: cell(3, 88, 119),
};
export const commandCells = (workers: boolean): Partial<Record<Command, Cell>> => (workers ? WORKERS : KING);
export const gridArea = (c: Cell): string => `${c.row} / ${c.from} / auto / span ${c.width}`;
