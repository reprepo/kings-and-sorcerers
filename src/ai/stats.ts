// Mitä pelaaja tietää joukkojen arvoista (docs/VAIHE2B.md). value on arvio yhden joukon taisteluvoimasta: miekkamies = 36.
import { FACTIONS, TRAINING, hasFactionStats } from '../sim/data';
import type { BuildingKind, Faction, UnitKind } from '../sim/types';

const VALUE: Partial<Record<UnitKind, number>> = {
  swordsman: 36, spearman: 24, archer: 30, cavalry: 50, catapult: 55, giant: 115, flyingWagon: 190, fighter: 60, bomber: 110, mole: 105, minicommander: 60, commander: 100, sorcerer: 14,
};
const TOWER: Partial<Record<BuildingKind, number>> = { archerTower: 80, cannonTower: 120 };
export const SPEED: Partial<Record<UnitKind, number>> = { catapult: 1.3, giant: 1.6, flyingWagon: 1.2, fighter: 4.0, bomber: 2.2, mole: 1.5, cavalry: 3.9, scout: 3.8 };

/** Yhden terveen joukon voima. Factionin kertoimet ja kehitykset muuttavat sitä vähän. */
export function valueOf(kind: UnitKind, faction: Faction, upgrades = 0): number {
  const f = FACTIONS[faction], own = kind === 'giant' || kind === 'flyingWagon' || kind === 'mole' || !hasFactionStats(kind);
  return (VALUE[kind] ?? 0) * (own ? 1 : Math.sqrt(f.hp * f.damage)) * (1 + 0.045 * upgrades);
}
export const towerValue = (kind: BuildingKind): number => TOWER[kind] ?? 0;
export const isTower = (kind: BuildingKind): boolean => kind in TOWER;

/** Tavalliset taistelijat. Komentajat ohjataan erikseen. */
const SOLDIERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'giant', 'flyingWagon', 'fighter', 'bomber', 'mole']);
export const isSoldier = (kind: UnitKind): boolean => SOLDIERS.has(kind);
export const isArmed = (kind: UnitKind): boolean => kind in VALUE;
export const foodOf = (kind: UnitKind): number => (kind in TRAINING ? TRAINING[kind as keyof typeof TRAINING].food : 0);
