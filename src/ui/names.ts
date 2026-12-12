// Joukkojen ja rakennusten nimet.
import type { BuildingKind, UnitKind } from '../sim/types';

export const KIND_NAMES: Record<UnitKind, [one: string, many: string]> = {
  commander: ['kuningas', 'kuningasta'],
  worker: ['työläinen', 'työläistä'],
  swordsman: ['miekkamies', 'miekkamiestä'],
  archer: ['jousimies', 'jousimiestä'],
  scout: ['scout', 'scoutia'],
  messenger: ['lähetti', 'lähettiä'],
};
export const BUILDING_NAMES: Record<BuildingKind, string> = { main: 'Päärakennus', barracks: 'Parakit', farm: 'Maatila' };

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const percent = (a: number, b: number): number => (b > 0 ? Math.max(a > 0 ? 1 : 0, Math.round((100 * a) / b)) : 0);
