// Mitä pelaaja tietää joukkojen arvoista (docs/VAIHE2B.md). value on arvio yhden joukon taisteluvoimasta: miekkamies = 36.
import { FACTIONS, TRAINING, hasFactionStats, isShip } from '../sim/data';
import type { BuildingKind, Faction, UnitKind } from '../sim/types';

// Voima maataistelussa. Hävittäjä ei osu maahan eikä rakennuksiin, joten sen maavoima on nolla (ilmavoima: AIR_VALUE).
const VALUE: Partial<Record<UnitKind, number>> = {
  swordsman: 36, spearman: 24, archer: 30, cavalry: 50, catapult: 55, giant: 115, flyingWagon: 190, fighter: 0, bomber: 110, mole: 105, minicommander: 60, commander: 100, sorcerer: 14,
  // Uudet joukot (UUDET_JOUKOT.md): kilpimies kestää ja torjuu mutta lyö heikosti, griippi iskee ensin kaksinkertaisesti, ruutikärry räjähtää kerran.
  shieldBearer: 33, centaur: 36, griffinRider: 98, powderCart: 40, weatherMage: 14, necromancer: 14, skeleton: 15, skeletonArcher: 13, skeletonRider: 24,
};
const TOWER: Partial<Record<BuildingKind, number>> = { archerTower: 80, cannonTower: 120 };
export const SPEED: Partial<Record<UnitKind, number>> = {
  catapult: 1.3, giant: 1.6, flyingWagon: 1.2, fighter: 4.0, bomber: 2.2, airTransport: 2.6, mole: 1.5, cavalry: 3.9, scout: 3.8,
  shieldBearer: 2.0, centaur: 3.3, powderCart: 2.6, griffinRider: 3.6, pigeon: 7.0, minelayer: 1.8,
  transportShip: 1.8, fighterShip: 2.55, antiAirShip: 1.95, battleship: 1.125, flagship: 0.675, fireShip: 2.7, submarine: 1.65, scoutPlane: 4.3, scoutShip: 2.9,
};

/** Yhden terveen joukon voima. Factionin kertoimet ja kehitykset muuttavat sitä vähän. */
export function valueOf(kind: UnitKind, faction: Faction, upgrades = 0): number {
  const f = FACTIONS[faction], own = !hasFactionStats(kind) || !(kind in TRAINING) || TRAINING[kind as keyof typeof TRAINING].faction !== undefined;
  return (VALUE[kind] ?? 0) * (own ? 1 : Math.sqrt(f.hp * f.damage)) * (1 + 0.045 * upgrades);
}
export const towerValue = (kind: BuildingKind): number => TOWER[kind] ?? 0;
/** Maajoukkoihin ampuvat tornit. Rocket tower ampuu vain lentäviin: se on ilmatorjuntaa (AA_TOWER). */
export const isTower = (kind: BuildingKind): boolean => kind in TOWER;

/** Tavalliset taistelijat. Komentajat ohjataan erikseen, hävittäjät ja kuljetukset ohjaa ilmasota (air.ts), ja ruutikärryt, griipit ja
 *  loitsijat omat osansa (carts.ts, griffins.ts, mages.ts, deceit.ts). */
const SOLDIERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'giant', 'flyingWagon', 'bomber', 'mole', 'shieldBearer', 'centaur']);
export const isSoldier = (kind: UnitKind): boolean => SOLDIERS.has(kind);
/** Onko joukko vaarallinen maajoukoille. Laivat eivät ole: kuljetuslaivan heikko maatykki ei tee siitä sotalaivaa (laivasto: fleet.ts). */
export const isArmed = (kind: UnitKind): boolean => kind in VALUE;
export const foodOf = (kind: UnitKind): number => (kind in TRAINING ? TRAINING[kind as keyof typeof TRAINING].food : 0);

// ---- Ilmasota ----

const FLIERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['flyingWagon', 'fighter', 'bomber', 'airTransport', 'griffinRider', 'pigeon', 'scoutPlane']);
/** Lentää: kulkee kaiken yli, ja siihen osuvat vain ilmaan ampuvat. */
export const flies = (kind: UnitKind): boolean => FLIERS.has(kind);
/** Vaatiiko lentävä ilmatorjuntaa. Viestikyyhky ja tiedustelukone eivät satuta ketään: ne eivät saa pelotella rakentamaan rocket towereita tai hävittäjiä. */
export const isRaider = (kind: UnitKind): boolean => flies(kind) && kind !== 'pigeon' && kind !== 'scoutPlane';
const SHOOTERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['archer', 'centaur', 'skeletonArcher', 'sorcerer', 'weatherMage', 'necromancer']);
/** Ampuu lentäviin ja laivoihin: jousimies, kentauri, loitsijoiden energiaisku ja (vain lentäviin) hävittäjä. */
export const hitsAir = (kind: UnitKind): boolean => SHOOTERS.has(kind) || kind === 'fighter';
/** Ampuu nuolia, joilta kilpimuuri suojaa. */
export const shootsArrows = (kind: UnitKind): boolean => kind === 'archer' || kind === 'centaur' || kind === 'skeletonArcher';
/** Osuu maajoukkoihin. Hävittäjä ja aseettomat eivät. */
export const hitsGround = (kind: UnitKind): boolean => isArmed(kind) && kind !== 'fighter';
/** Voima ilmataistelussa: kuinka paljon joukko satuttaa lentäviä tai kuinka paljon lentävää on kaadettavana. */
const AIR_VALUE: Partial<Record<UnitKind, number>> = {
  fighter: 60, archer: 22, centaur: 25, skeletonArcher: 9, sorcerer: 6, weatherMage: 6, necromancer: 6, bomber: 30, flyingWagon: 45, airTransport: 25, griffinRider: 44,
};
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
/** Lyö laivaa rannasta tai rantavedestä itsestään (sim/combat.ts). Työläinen ja vakooja vain käskystä. */
export const wadesToShips = (kind: UnitKind): boolean => isArmed(kind) && !hitsAir(kind) && !hitsSea(kind) && !flies(kind) && !isShip(kind) && kind !== 'worker' && kind !== 'spy';
/** Osuu laivoihin ja soutuveneisiin (SAARISTO_JA_ILMASOTA.md, luku 6): ampujat (hitsAir), katapultti, pommittaja, lentävä vaunu
 *  ja aseistetut laivat. Lähitaistelijat lyövät vain rannassa olevaa laivaa, joten ne eivät ole vaaraksi matkalla. */
export const hitsSea = (kind: UnitKind): boolean =>
  SHOOTERS.has(kind) || kind === 'catapult' || kind === 'bomber' || kind === 'flyingWagon' || (isShip(kind) && kind in SEA_VALUE);
/** Laivoihin ampuvat tornit ja kantama rakennuksen keskeltä (rocket tower ampuu vain lentäviin). */
export const SEA_TOWER: Partial<Record<BuildingKind, number>> = { archerTower: 7, cannonTower: 7, castle: 8 };
