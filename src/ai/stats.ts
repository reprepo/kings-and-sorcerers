// Mitä pelaaja tietää joukkojen arvoista (docs/VAIHE2B.md). value on arvio yhden joukon taisteluvoimasta: miekkamies = 36.
import { FACTIONS, TRAINING, hasFactionStats, isShip } from '../sim/data';
import type { BuildingKind, Faction, UnitKind } from '../sim/types';

// Voima maataistelussa. Hävittäjä ei osu maahan eikä rakennuksiin, joten sen maavoima on nolla (ilmavoima: AIR_VALUE).
const VALUE: Partial<Record<UnitKind, number>> = {
  swordsman: 36, spearman: 24, archer: 30, cavalry: 50, catapult: 55, giant: 115, flyingWagon: 190, fighter: 0, bomber: 110, mole: 105, minicommander: 60, commander: 100, sorcerer: 14,
};
const TOWER: Partial<Record<BuildingKind, number>> = { archerTower: 80, cannonTower: 120 };
export const SPEED: Partial<Record<UnitKind, number>> = {
  catapult: 1.3, giant: 1.6, flyingWagon: 1.2, fighter: 4.0, bomber: 2.2, airTransport: 2.6, mole: 1.5, cavalry: 3.9, scout: 3.8,
  transportShip: 2.4, fighterShip: 3.4, antiAirShip: 2.6, battleship: 1.5, flagship: 1.8, fireShip: 3.6, submarine: 2.2,
};

/** Yhden terveen joukon voima. Factionin kertoimet ja kehitykset muuttavat sitä vähän. */
export function valueOf(kind: UnitKind, faction: Faction, upgrades = 0): number {
  const f = FACTIONS[faction], own = kind === 'giant' || kind === 'flyingWagon' || kind === 'mole' || !hasFactionStats(kind);
  return (VALUE[kind] ?? 0) * (own ? 1 : Math.sqrt(f.hp * f.damage)) * (1 + 0.045 * upgrades);
}
export const towerValue = (kind: BuildingKind): number => TOWER[kind] ?? 0;
/** Maajoukkoihin ampuvat tornit. Rocket tower ampuu vain lentäviin: se on ilmatorjuntaa (AA_TOWER). */
export const isTower = (kind: BuildingKind): boolean => kind in TOWER;

/** Tavalliset taistelijat. Komentajat ohjataan erikseen, ja hävittäjät ja kuljetukset ohjaa ilmasota (air.ts). */
const SOLDIERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'giant', 'flyingWagon', 'bomber', 'mole']);
export const isSoldier = (kind: UnitKind): boolean => SOLDIERS.has(kind);
export const isArmed = (kind: UnitKind): boolean => kind in VALUE;
export const foodOf = (kind: UnitKind): number => (kind in TRAINING ? TRAINING[kind as keyof typeof TRAINING].food : 0);

// ---- Ilmasota ----

const FLIERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['flyingWagon', 'fighter', 'bomber', 'airTransport']);
/** Lentää: kulkee kaiken yli, ja siihen osuvat vain ilmaan ampuvat. */
export const flies = (kind: UnitKind): boolean => FLIERS.has(kind);
/** Ampuu lentäviin (jousimies, sorcererin energiaisku ja hävittäjä). */
export const hitsAir = (kind: UnitKind): boolean => kind === 'archer' || kind === 'fighter' || kind === 'sorcerer';
/** Osuu maajoukkoihin. Hävittäjä ja aseettomat eivät. */
export const hitsGround = (kind: UnitKind): boolean => isArmed(kind) && kind !== 'fighter';
/** Voima ilmataistelussa: kuinka paljon joukko satuttaa lentäviä tai kuinka paljon lentävää on kaadettavana. */
const AIR_VALUE: Partial<Record<UnitKind, number>> = { fighter: 60, archer: 22, sorcerer: 6, bomber: 30, flyingWagon: 45, airTransport: 25 };
export const airValueOf = (kind: UnitKind): number => AIR_VALUE[kind] ?? 0;
/** Ilmatorjunnan vaarallisuus lentäville (rocket tower = 3) ja kantama ruutuina rakennuksen keskeltä. */
export const AA_TOWER: Partial<Record<BuildingKind, { risk: number; range: number }>> = {
  rocketTower: { risk: 3, range: 9 }, archerTower: { risk: 1, range: 7 }, castle: { risk: 1.3, range: 8 },
};

// ---- Merisota ----

/**
 * Voima meritaistelussa laivaa vastaan (hävittäjälaiva = 40). Arvio on kestävyyden ja tulivoiman tulon neliöjuuri:
 * taistelulaiva ja lippulaiva kestävät ja satuttavat moninkertaisesti, ilmatorjuntalaiva on heikko isoja laivoja vastaan
 * (× 0,4), ja tulilaiva räjähtää kerran (190 vahinkoa 2 ruudun säteellä). Kuljetuslaiva, sukellusvene ja soutuvene eivät ammu.
 * Laivat eivät ole maavoimaa (VALUE): maalle ampuvat taistelulaiva ja lippulaiva, ja siitä huolehtii merisota (fleet.ts).
 */
const SEA_VALUE: Partial<Record<UnitKind, number>> = { fighterShip: 40, antiAirShip: 32, battleship: 95, flagship: 100, fireShip: 36 };
/** Yhden terveen laivan voima meritaistelussa. Factionin kertoimet muuttavat sitä kuten maajoukoilla. */
export function seaValueOf(kind: UnitKind, faction: Faction): number {
  const f = FACTIONS[faction], own = kind === 'fireShip' || !hasFactionStats(kind);
  return (SEA_VALUE[kind] ?? 0) * (own ? 1 : Math.sqrt(f.hp * f.damage));
}
/** Osuu laivoihin ja soutuveneisiin (SAARISTO_JA_ILMASOTA.md, luku 6): jousimies, katapultti, sorcerer, pommittaja, lentävä vaunu
 *  ja aseistetut laivat. Lähitaistelijat, hävittäjä ja rocket tower eivät. */
export const hitsSea = (kind: UnitKind): boolean =>
  kind === 'archer' || kind === 'catapult' || kind === 'sorcerer' || kind === 'bomber' || kind === 'flyingWagon' || (isShip(kind) && kind in SEA_VALUE);
/** Laivoihin ampuvat tornit ja kantama rakennuksen keskeltä (rocket tower ampuu vain lentäviin). */
export const SEA_TOWER: Partial<Record<BuildingKind, number>> = { archerTower: 7, cannonTower: 7, castle: 8 };
