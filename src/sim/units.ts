// Yksiköiden arvot (docs/VAIHE1.md, taulukko "Taistelu").
import { TPS, type UnitKind } from './types';

export interface Stats {
  hp: number; dmgMin: number; dmgMax: number; armor: number;
  cooldown: number; // askelia
  range: number;    // ruutuja, 0 = aseeton
  speed: number;    // ruutuja askeleessa
  sight: number;
}

const stats = (hp: number, dmgMin: number, dmgMax: number, armor: number, cdSec: number, range: number, speed: number, sight: number): Stats =>
  ({ hp, dmgMin, dmgMax, armor, cooldown: Math.round(cdSec * TPS), range, speed: speed / TPS, sight });

export const STATS: Record<UnitKind, Stats> = {
  swordsman: stats(120, 10, 14, 3, 1.3, 1.1, 2.2, 7),
  archer: stats(70, 8, 12, 0, 1.5, 5.5, 2.3, 8),
  scout: stats(60, 0, 0, 0, 0, 0, 3.8, 9),
  messenger: stats(40, 0, 0, 0, 0, 0, 4.2, 7),
  commander: stats(500, 18, 24, 5, 1.4, 1.2, 2.0, 9),
};

export const isSoldier = (k: UnitKind): boolean => k === 'swordsman' || k === 'archer';
/** Kulkee käskynsä kartan mukaan ja pysähtyy, jos kartta oli väärä. Muut kiertävät itse. */
export const trustsMap = (k: UnitKind): boolean => isSoldier(k) || k === 'commander';
export const isArmed = (k: UnitKind): boolean => STATS[k].range > 0;
/** Panssarin läpi pääsevä osuus vahingosta. */
export const armorFactor = (armor: number): number => 1 - (0.06 * armor) / (1 + 0.06 * armor);
