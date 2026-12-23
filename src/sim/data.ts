// Hinnat ja muut luvut, joita sekä säännöt että käyttöliittymä tarvitsevat. Selitykset: docs/VAIHE2.md ja docs/VAIHE2B.md.
import type { AutoKind, BuildingKind, Faction, MapEdit, MapKind, ProductKind, ResearchKind, SpellKind, TrainableKind, TutorialPermissions, UnitKind, UpgradeKind, Vec } from './types';

export interface Cost { gold: number; wood: number }
export interface BuildingInfo {
  size: number; cost: Cost; seconds: number; hp: number; food: number; light: number;
  makes: ProductKind[];               // mitä rakennuksessa voi kouluttaa, kehittää tai päivittää
  requires?: readonly BuildingKind[]; // nämä rakennukset pitää olla valmiina
  maps?: readonly MapKind[];          // vain näillä karttatyypeillä, puuttuu = kaikilla
}
export interface TrainInfo {
  cost: Cost; food: number; seconds: number; requires?: readonly BuildingKind[]; faction?: Faction;
  research?: ResearchKind; // viisaiden tornin kehitys, joka pitää olla valmiina
}

export const BUILDINGS: Record<BuildingKind, BuildingInfo> = {
  main: { size: 3, cost: { gold: 400, wood: 200 }, seconds: 90, hp: 1500, food: 10, light: 11, makes: ['worker', 'messenger', 'minicommander', 'fortress'] },
  fortress: { size: 3, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 2250, food: 10, light: 13, makes: ['worker', 'messenger', 'minicommander', 'pigeon', 'castle'] }, // vain town hallin päivityksenä
  castle: { size: 3, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 3000, food: 10, light: 15, makes: ['worker', 'messenger', 'minicommander', 'pigeon'] }, // vain fortressin päivityksenä; ampuu nuolia
  barracks: { size: 3, cost: { gold: 150, wood: 100 }, seconds: 45, hp: 800, food: 0, light: 7, makes: ['swordsman', 'spearman', 'archer', 'shieldBearer', 'scout', 'giant', 'spy'] },
  farm: { size: 2, cost: { gold: 60, wood: 60 }, seconds: 25, hp: 400, food: 8, light: 7, makes: [] },
  lumberMill: { size: 2, cost: { gold: 80, wood: 80 }, seconds: 30, hp: 500, food: 0, light: 7, makes: ['bows', 'arrows'] },
  blacksmith: { size: 2, cost: { gold: 150, wood: 100 }, seconds: 40, hp: 600, food: 0, light: 7, makes: ['weapons', 'armor', 'siege'], requires: ['fortress', 'barracks'] },
  stable: { size: 3, cost: { gold: 200, wood: 150 }, seconds: 50, hp: 800, food: 0, light: 7, makes: ['cavalry', 'centaur'], requires: ['fortress', 'blacksmith'] },
  workshop: { size: 3, cost: { gold: 250, wood: 200 }, seconds: 60, hp: 900, food: 0, light: 7, makes: ['catapult', 'mole', 'decoy', 'powderCart'], requires: ['castle', 'blacksmith'] },
  airComplex: { size: 3, cost: { gold: 300, wood: 250 }, seconds: 60, hp: 900, food: 0, light: 7, makes: ['fighter', 'bomber', 'airTransport', 'flyingWagon', 'griffinRider', 'scoutPlane'], requires: ['fortress', 'lumberMill', 'blacksmith'] },
  manaFountain: { size: 2, cost: { gold: 120, wood: 120 }, seconds: 35, hp: 500, food: 0, light: 7, makes: ['sorcerer', 'weatherMage', 'necromancer'], requires: ['fortress', 'blacksmith'] },
  knowledgeTower: { size: 2, cost: { gold: 150, wood: 150 }, seconds: 45, hp: 700, food: 0, light: 8, makes: ['explosives', 'beasts', 'forbiddenMagic', 'heavyShips', 'diving'], requires: ['fortress', 'blacksmith'] },
  futuristicTech: { size: 3, cost: { gold: 8_000, wood: 3_500 }, seconds: 90, hp: 1200, food: 0, light: 9, makes: [], requires: ['workshop'] },
  scoutTower: { size: 1, cost: { gold: 40, wood: 60 }, seconds: 20, hp: 300, food: 0, light: 14, makes: [] },
  archerTower: { size: 2, cost: { gold: 100, wood: 120 }, seconds: 35, hp: 600, food: 0, light: 9, makes: ['cannonTower', 'rocketTower'], requires: ['fortress', 'barracks'] },
  cannonTower: { size: 2, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 750, food: 0, light: 9, makes: [] }, // vain archer towerin päivityksenä
  rocketTower: { size: 2, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 700, food: 0, light: 9, makes: [] }, // vain archer towerin päivityksenä, ampuu vain lentäviin
  wall: { size: 1, cost: { gold: 5, wood: 10 }, seconds: 6, hp: 500, food: 0, light: 0, makes: [] },
  gate: { size: 1, cost: { gold: 20, wood: 30 }, seconds: 10, hp: 450, food: 0, light: 0, makes: [], requires: ['fortress'] },
  // Telakka rakennetaan rantaan niin, että yksi sivu on kokonaan merta vasten; se saa ulottua veteen, kunhan vähintään yksi ruutu on maalla (yard.ts).
  shipyard: { size: 3, cost: { gold: 200, wood: 250 }, seconds: 55, hp: 900, food: 0, light: 7, makes: ['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine', 'minelayer', 'scoutShip'], requires: ['fortress'], maps: ['archipelago'] },
};
/** Voiko rakennusta rakentaa tällä karttatyypillä (telakka vain Saaristossa). */
export const buildingAllowed = (kind: BuildingKind, map: MapKind): boolean => BUILDINGS[kind].maps?.includes(map) ?? true;

export const TRAINING: Record<TrainableKind, TrainInfo> = {
  worker: { cost: { gold: 50, wood: 0 }, food: 1, seconds: 12 },
  messenger: { cost: { gold: 25, wood: 0 }, food: 0, seconds: 8 },
  scout: { cost: { gold: 60, wood: 0 }, food: 1, seconds: 14 },
  swordsman: { cost: { gold: 95, wood: 0 }, food: 2, seconds: 16 },
  spearman: { cost: { gold: 50, wood: 20 }, food: 1, seconds: 13 },
  archer: { cost: { gold: 60, wood: 30 }, food: 2, seconds: 16 },
  cavalry: { cost: { gold: 115, wood: 20 }, food: 3, seconds: 18 }, // tallissa, joka itse vaatii blacksmithin
  catapult: { cost: { gold: 160, wood: 140 }, food: 4, seconds: 32 },
  minicommander: { cost: { gold: 250, wood: 50 }, food: 4, seconds: 40, requires: ['barracks'] },
  sorcerer: { cost: { gold: 180, wood: 60 }, food: 2, seconds: 30 },
  decoy: { cost: { gold: 10, wood: 20 }, food: 0, seconds: 6 },
  giant: { cost: { gold: 380, wood: 100 }, food: 6, seconds: 35, requires: ['blacksmith'], faction: 'brute', research: 'beasts' },
  flyingWagon: { cost: { gold: 350, wood: 250 }, food: 6, seconds: 75, faction: 'brute', research: 'explosives' }, // Air complexissa, joka itse vaatii lumber millin
  fighter: { cost: { gold: 150, wood: 80 }, food: 3, seconds: 24 },
  bomber: { cost: { gold: 260, wood: 180 }, food: 4, seconds: 40, research: 'explosives' },
  airTransport: { cost: { gold: 180, wood: 120 }, food: 2, seconds: 30 },
  // Laivat (SAARISTO_JA_ILMASOTA.md, luku 6). Tulilaiva ja sukellusvene ovat factionin omia, joten niiden arvot ovat valmiita.
  transportShip: { cost: { gold: 120, wood: 140 }, food: 2, seconds: 25 },
  fighterShip: { cost: { gold: 140, wood: 110 }, food: 3, seconds: 24 },
  antiAirShip: { cost: { gold: 170, wood: 120 }, food: 3, seconds: 28 },
  battleship: { cost: { gold: 420, wood: 320 }, food: 7, seconds: 60, research: 'heavyShips' },
  flagship: { cost: { gold: 600, wood: 450 }, food: 8, seconds: 120, requires: ['castle'], research: 'heavyShips' },
  fireShip: { cost: { gold: 60, wood: 80 }, food: 1, seconds: 14, faction: 'brute', research: 'explosives' },
  submarine: { cost: { gold: 180, wood: 120 }, food: 2, seconds: 35, faction: 'noble', research: 'diving' },
  // Lentävä ja purjehtiva tiedustelija: aseettomia, samat arvot kummallakin puolella kuten scoutilla
  scoutPlane: { cost: { gold: 110, wood: 50 }, food: 1, seconds: 20 },
  scoutShip: { cost: { gold: 80, wood: 60 }, food: 1, seconds: 18 },
  spy: { cost: { gold: 100, wood: 0 }, food: 1, seconds: 20, requires: ['blacksmith'], faction: 'noble' },
  mole: { cost: { gold: 260, wood: 160 }, food: 5, seconds: 45, requires: ['lumberMill'], faction: 'noble' },
  // Uudet joukot (UUDET_JOUKOT.md, luku 1)
  shieldBearer: { cost: { gold: 80, wood: 30 }, food: 2, seconds: 18 },
  centaur: { cost: { gold: 110, wood: 40 }, food: 3, seconds: 18, research: 'beasts' },
  powderCart: { cost: { gold: 50, wood: 35 }, food: 1, seconds: 16, faction: 'brute', research: 'explosives' },
  minelayer: { cost: { gold: 150, wood: 130 }, food: 3, seconds: 30, research: 'explosives' },
  pigeon: { cost: { gold: 40, wood: 0 }, food: 0, seconds: 8 },
  griffinRider: { cost: { gold: 200, wood: 80 }, food: 4, seconds: 30, faction: 'noble', research: 'beasts' },
  weatherMage: { cost: { gold: 180, wood: 80 }, food: 2, seconds: 32, faction: 'noble', research: 'forbiddenMagic' },
  necromancer: { cost: { gold: 180, wood: 80 }, food: 2, seconds: 32, faction: 'brute', research: 'forbiddenMagic' },
  apprentice: { cost: { gold: 100, wood: 20 }, food: 1, seconds: 20 }, // ei kouluteta missään: yksi tulee alussa scoutin mukana (envoy.ts). Hinnasta lasketaan ylennys.
};

/** Velhon oppilaan ylennys velhoksi magical sanctumissa maksaa hintojen erotuksen. */
export const PROMOTION: { cost: Cost; food: number; seconds: number } = {
  cost: { gold: TRAINING.sorcerer.cost.gold - TRAINING.apprentice.cost.gold, wood: TRAINING.sorcerer.cost.wood - TRAINING.apprentice.cost.wood },
  food: TRAINING.sorcerer.food - TRAINING.apprentice.food, seconds: 15,
};

/** Tutoriaalissa ylennys on auki vasta, kun sekä oppilas että velho on sallittu. */
export const canPromoteIn = (t: { products: readonly ProductKind[] }): boolean => t.products.includes('apprentice') && t.products.includes('sorcerer');

/** Blacksmithin ja sahan kehitystasot: hinta, aika ja vaadittu päärakennuksen taso (1 = town hall, 2 = fortress, 3 = castle). */
export const UPGRADES: Record<UpgradeKind, { cost: Cost; seconds: number; requires: readonly BuildingKind[] }[]> = {
  weapons: [
    { cost: { gold: 120, wood: 60 }, seconds: 40, requires: ['main'] },
    { cost: { gold: 220, wood: 120 }, seconds: 55, requires: ['fortress'] },
    { cost: { gold: 350, wood: 200 }, seconds: 70, requires: ['castle'] },
  ],
  armor: [
    { cost: { gold: 120, wood: 60 }, seconds: 40, requires: ['main'] },
    { cost: { gold: 220, wood: 120 }, seconds: 55, requires: ['fortress'] },
    { cost: { gold: 350, wood: 200 }, seconds: 70, requires: ['castle'] },
  ],
  siege: [
    { cost: { gold: 120, wood: 100 }, seconds: 40, requires: ['main'] },
    { cost: { gold: 200, wood: 160 }, seconds: 55, requires: ['fortress'] },
    { cost: { gold: 320, wood: 240 }, seconds: 70, requires: ['castle'] },
  ],
  // Sahan kehitykset koskevat vain jousimiehiä ja kentaureja, joten ne ovat halvempia kuin sepän.
  bows: [
    { cost: { gold: 80, wood: 80 }, seconds: 35, requires: ['main'] },
    { cost: { gold: 140, wood: 140 }, seconds: 50, requires: ['fortress'] },
    { cost: { gold: 220, wood: 220 }, seconds: 65, requires: ['castle'] },
  ],
  arrows: [
    { cost: { gold: 80, wood: 60 }, seconds: 35, requires: ['main'] },
    { cost: { gold: 150, wood: 110 }, seconds: 50, requires: ['fortress'] },
    { cost: { gold: 240, wood: 170 }, seconds: 65, requires: ['castle'] },
  ],
};
export const isUpgrade = (k: ProductKind): k is UpgradeKind => k in UPGRADES;
/** Lähtötilanne: ei yhtään valmista tasoa. */
export const NO_UPGRADES: Readonly<Record<UpgradeKind, number>> = Object.freeze({ weapons: 0, armor: 0, siege: 0, bows: 0, arrows: 0 });
/** Viisaiden tornin kehitykset. Kukin tehdään kerran ja on pysyvä, vaikka torni tuhoutuisi. Mitä kukin avaa, lukee joukkojen kohdalla (TrainInfo.research). */
export const RESEARCH: Record<ResearchKind, { cost: Cost; seconds: number; faction?: Faction; maps?: readonly MapKind[] }> = {
  explosives: { cost: { gold: 200, wood: 120 }, seconds: 45 },
  beasts: { cost: { gold: 180, wood: 100 }, seconds: 45 },
  forbiddenMagic: { cost: { gold: 200, wood: 100 }, seconds: 45 },
  heavyShips: { cost: { gold: 250, wood: 150 }, seconds: 55, maps: ['archipelago'] },
  diving: { cost: { gold: 150, wood: 80 }, seconds: 35, faction: 'noble', maps: ['archipelago'] }, // avaa vain noblen sukellusveneen
};
/** Rakennuksen ulkona näkyvät kehitykset. Sepän ja sahan tasot 0–3 ovat kahden bitin lukuina tässä järjestyksessä, viisaiden tornin
 *  kehitykset yksittäisinä bitteinä. Näkymä vie tämän vain rakennuksesta, jonka katsoja juuri nyt näkee. */
export const GEAR_UPGRADES: Partial<Record<BuildingKind, readonly UpgradeKind[]>> = { blacksmith: ['weapons', 'armor', 'siege'], lumberMill: ['bows', 'arrows'] };
export const GEAR_RESEARCH: readonly ResearchKind[] = ['explosives', 'beasts', 'forbiddenMagic', 'heavyShips', 'diving'];
export function gearOf(kind: BuildingKind, upgrades: Readonly<Record<UpgradeKind, number>>, research: readonly ResearchKind[] = []): number {
  if (kind === 'knowledgeTower') return GEAR_RESEARCH.reduce((n, r, i) => n | (research.includes(r) ? 1 << i : 0), 0);
  return (GEAR_UPGRADES[kind] ?? []).reduce((n, u, i) => n | Math.min(3, upgrades[u]) << (i * 2), 0);
}
export const isResearch = (k: ProductKind): k is ResearchKind => k in RESEARCH;
/** Voiko tällä puolella ja karttatyypillä tehdä kehityksen. map puuttuu = karttaa ei rajata. */
export const researchAllowed = (k: ResearchKind, faction: Faction, map?: MapKind): boolean =>
  (RESEARCH[k].faction ?? faction) === faction && (!map || (RESEARCH[k].maps?.includes(map) ?? true));
export const researchesOf = (faction: Faction, map?: MapKind): ResearchKind[] =>
  (Object.keys(RESEARCH) as ResearchKind[]).filter((k) => researchAllowed(k, faction, map));
/** Kehitys, joka tuotteelta vielä puuttuu, tai null. known = valmiit kehitykset. */
export const missingResearch = (known: readonly ResearchKind[] | undefined, kind: ProductKind): ResearchKind | null => {
  const need = kind in TRAINING ? TRAINING[kind as TrainableKind].research : undefined;
  return need && !known?.includes(need) ? need : null;
};
/** Joukot, jotka kehitys avaa tällä puolella ja kartalla. */
export const unlockedBy = (k: ResearchKind, faction: Faction, map?: MapKind): TrainableKind[] =>
  (Object.keys(TRAINING) as TrainableKind[]).filter((u) => TRAINING[u].research === k && (TRAINING[u].faction ?? faction) === faction
    && (!map || (Object.keys(BUILDINGS) as BuildingKind[]).some((b) => BUILDINGS[b].makes.includes(u) && buildingAllowed(b, map))));
export const CANNON_UPGRADE: { cost: Cost; seconds: number; requires: readonly BuildingKind[] } = {
  cost: { gold: 150, wood: 80 }, seconds: 30, requires: ['castle', 'blacksmith'],
};
/** Archer towerin toinen päivitys: rocket tower ampuu vain lentäviin. Archer towerista tulee joko cannon tai rocket tower. */
export const ROCKET_UPGRADE: { cost: Cost; seconds: number; requires: readonly BuildingKind[] } = {
  cost: { gold: 130, wood: 80 }, seconds: 30, requires: ['fortress'],
};
/** Archer towerin päivitykset ja niiden hinnat. */
export const TOWER_UPGRADES: Record<'cannonTower' | 'rocketTower', { cost: Cost; seconds: number; requires: readonly BuildingKind[] }> = {
  cannonTower: CANNON_UPGRADE, rocketTower: ROCKET_UPGRADE,
};
export const MAIN_UPGRADES: Record<'fortress' | 'castle', { cost: Cost; seconds: number }> = {
  fortress: { cost: { gold: 600, wood: 300 }, seconds: 60 },
  castle: { cost: { gold: 900, wood: 500 }, seconds: 90 },
};

export const isMain = (k: BuildingKind): boolean => k === 'main' || k === 'fortress' || k === 'castle';
export const mainTier = (k: BuildingKind): 0 | 1 | 2 | 3 => (k === 'castle' ? 3 : k === 'fortress' ? 2 : k === 'main' ? 1 : 0);
/** Kelpaako olemassa oleva rakennus edellytykseksi: korkeampi päärakennuksen taso täyttää myös alemman vaatimuksen. */
export const satisfiesBuilding = (have: BuildingKind, need: BuildingKind): boolean =>
  have === need || (isMain(need) && mainTier(have) >= mainTier(need));
export const isMainUpgrade = (k: ProductKind): k is 'fortress' | 'castle' => k === 'fortress' || k === 'castle';
/** Tornit, joille voi käskeä maapisteen (G): tykkitornin räjähtävät kuulat kuten katapultilla. */
export const canAimTower = (k: BuildingKind): boolean => k === 'cannonTower';
export const isTowerUpgrade = (k: ProductKind | BuildingKind): k is 'cannonTower' | 'rocketTower' => k === 'cannonTower' || k === 'rocketTower';
export const isBuildingUpgrade = (k: ProductKind): k is 'cannonTower' | 'rocketTower' | 'fortress' | 'castle' => isTowerUpgrade(k) || isMainUpgrade(k);
/** Voiko rakennus kouluttaa joukkoja ja käyttää kokoontumispistettä. */
export const canRally = (kind: BuildingKind): boolean =>
  BUILDINGS[kind].makes.some((k) => k in TRAINING);
/** Rakennuksen kokonaishinta ja rakennusaika päivityksineen (korjaamista varten). */
export function fullBuildingValue(kind: BuildingKind): { cost: Cost; seconds: number } {
  const sum = (a: { cost: Cost; seconds: number }, b: { cost: Cost; seconds: number }) =>
    ({ cost: { gold: a.cost.gold + b.cost.gold, wood: a.cost.wood + b.cost.wood }, seconds: a.seconds + b.seconds });
  if (isTowerUpgrade(kind)) return sum(BUILDINGS.archerTower, TOWER_UPGRADES[kind]);
  if (kind === 'fortress') return sum(BUILDINGS.main, MAIN_UPGRADES.fortress);
  if (kind === 'castle') return sum(sum(BUILDINGS.main, MAIN_UPGRADES.fortress), MAIN_UPGRADES.castle);
  return BUILDINGS[kind];
}

/**
 * Kertoimet taistelujoukoille. Työläiset, scoutit ja kuningas ovat samat kaikilla.
 * Bruten joukoilla on Nobleen verrattuna 10 % enemmän kestoa ja 5 % enemmän vahinkoa, ja ne maksavat 10 % enemmän ja koulutus kestää 15 % kauemmin.
 */
export const FACTIONS: Record<Faction, { hp: number; damage: number; cost: number; time: number }> = {
  brute: { hp: 1.13, damage: 1.08, cost: 0.935, time: 0.8625 },
  noble: { hp: 1.027, damage: 1.029, cost: 0.85, time: 0.75 },
};
/** Näiden kestoon puolen kerroin ei vaikuta: ilmakuljetus kestää kummallakin puolella yhtä paljon. */
export const SAME_HP: ReadonlySet<UnitKind> = new Set<UnitKind>(['airTransport']);
/** Näiden koulutusaikaan puolen kerroin ei vaikuta: lippulaivan rakentaminen kestää kummallakin puolella yhtä kauan. */
export const SAME_TIME: ReadonlySet<UnitKind> = new Set<UnitKind>(['flagship']);
const SHARED: ReadonlySet<UnitKind> = new Set<UnitKind>(['worker', 'scout', 'messenger', 'commander', 'sorcerer', 'decoy', 'apprentice', 'pigeon', 'scoutPlane', 'scoutShip']);
export const hasFactionStats = (k: UnitKind): boolean => !SHARED.has(k);

const round5 = (n: number): number => Math.round(n / 5) * 5;
export function trainInfo(kind: TrainableKind, faction: Faction): TrainInfo {
  const t = TRAINING[kind], f = FACTIONS[faction];
  if (!hasFactionStats(kind) || t.faction) return t; // omat erikoisyksiköt on hinnoiteltu valmiiksi
  return { ...t, cost: { gold: round5(t.cost.gold * f.cost), wood: round5(t.cost.wood * f.cost) }, seconds: SAME_TIME.has(kind) ? t.seconds : t.seconds * f.time };
}

export const START: Cost = { gold: 550, wood: 200 };
export const HOME_MINE_GOLD = 8500;  // kultaa aloituspaikan omassa kultakaivoksessa
export const MINE_GOLD = 6500;       // kultaa yhdessä muussa tavallisessa kultakaivoksessa
export const TUTORIAL_MINE_GOLD = 5000; // tutoriaalien kaivoksissa on kultaa entiseen tapaan
export const MINE_WORKERS = 5;       // enintään näin monta työläistä tavallisessa kultakaivoksessa kerrallaan
export const MINE_SIZE = 2;          // tavallisen kultakaivoksen sivun pituus ruutuina (2×2)
export const BIG_MINE_GOLD = 20000;  // kultaa isossa keskustan kultakaivoksessa
export const BIG_MINE_WORKERS = 8;   // enintään näin monta työläistä isossa kultakaivoksessa kerrallaan
export const BIG_MINE_SIZE = 3;      // ison kultakaivoksen sivun pituus ruutuina (3×3)
// ---- Saaristo (SAARISTO_JA_ILMASOTA.md) ----
export const STRAIT_MIN = 10;        // kahden saaren välissä on aina vähintään näin monta ruutua vettä (myös vinottain)
export const ICE_RIM = 3;            // talvella saaren ympärille jäätyvän reunuksen leveys ruutuina
/** Jääreunus: vesiruutu jäätyy, jos jokin maaruutu on siitä enintään näin kaukana (dx² + dy²). 3 ruutua suoraan, (3, 1) ja (2, 2) vinottain. */
export const ICE_RIM_REACH2 = ICE_RIM * ICE_RIM + 1;
export const QUEUE_MAX = 99;
export const FOOD_MAX = 250;
/** Joukkojen enimmäismäärät pelaajaa kohti. Minikomentajien määrä riippuu päärakennuksista (buildings.ts). */
export const UNIT_LIMITS: Partial<Record<UnitKind, number>> = { decoy: 12, flagship: 1, pigeon: 5 };
export const DECOY_MAX = UNIT_LIMITS.decoy!;
export const MANA = { max: 100, start: 50, perSecond: 0.5, fountain: 2.5, fountainRadius: 6 };
/** Loitsijat: mitä ne osaavat, montako manaa niihin mahtuu ja millä määrällä ne aloittavat. Mana palautuu kaikilla samaa tahtia (MANA). */
export const CASTERS: Partial<Record<UnitKind, { spells: readonly SpellKind[]; mana: number; start: number }>> = {
  sorcerer: { spells: ['mindControl', 'cloak', 'heal', 'fireball'], mana: MANA.max, start: MANA.start },
  apprentice: { spells: ['mindControl'], mana: 50, start: 40 },
  weatherMage: { spells: ['iceBridge', 'fog', 'mud', 'headwind', 'lightning'], mana: MANA.max, start: MANA.start },
  necromancer: { spells: ['raiseDead', 'corpseBlast', 'deadMemory'], mana: MANA.max, start: MANA.start },
};
export const isCaster = (k: UnitKind): boolean => k in CASTERS;
export const spellsOf = (k: UnitKind): readonly SpellKind[] => CASTERS[k]?.spells ?? [];
export const canCast = (k: UnitKind, spell: SpellKind): boolean => spellsOf(k).includes(spell);
/** Automaattitilat (autocast.ts, autorepair.ts). Oppilaalla ja säävelholla ei ole yhtään. */
const AUTO_KINDS: Partial<Record<UnitKind, readonly AutoKind[]>> = { sorcerer: ['mindControl', 'heal'], necromancer: ['raiseDead'], worker: ['repair'], commander: ['repair'] };
export const hasAutocast = (k: UnitKind): boolean => k in AUTO_KINDS;
export const canAutocast = (k: UnitKind, spell: AutoKind): boolean => AUTO_KINDS[k]?.includes(spell) ?? false;
/** Onko automaattitila avattu tutoriaalissa: loitsu loitsun mukana, korjaus korjauskäskyn mukana. */
export const autoUnlocked = (t: Pick<TutorialPermissions, 'spells' | 'commands'>, spell: AutoKind): boolean => (spell === 'repair' ? t.commands.repair : t.spells.includes(spell));
export const manaMaxOf = (k: UnitKind): number => CASTERS[k]?.mana ?? 0;
/** Velho ja oppilas väärentävät käskyjä ja karttoja. */
export const isForger = (k: UnitKind): boolean => k === 'sorcerer' || k === 'apprentice';
/** Nämä loitsitaan pisteeseen, muut yksikköön (targetId). */
export const POINT_SPELLS: ReadonlySet<SpellKind> = new Set<SpellKind>(['fireball', 'iceBridge', 'fog', 'mud', 'headwind', 'raiseDead', 'corpseBlast', 'deadMemory']);
export const isPointSpell = (s: SpellKind): boolean => POINT_SPELLS.has(s);
/** Tiedustelijat maalla, ilmassa ja merellä: aseettomia, piirtävät karttaa ja vievät piirroksen kotiin. */
export const isScout = (k: UnitKind): boolean => k === 'scout' || k === 'scoutPlane' || k === 'scoutShip';
/** Tiedon kantajat: hallinta on niihin halvempi ja kestää pidempään (cheapMana, cheapSeconds), ja vain ne velhon oppilas voi hallita. */
export const isCarrierOfNews = (k: UnitKind): boolean => isScout(k) || k === 'messenger' || k === 'pigeon';
/** Loitsujen hinnat, kantama ruutuina ja kesto sekunteina. cheap = scoutti tai lähetti. */
export const SPELLS: Record<SpellKind, { mana: number; cheapMana: number; range: number; seconds: number; cheapSeconds: number }> = {
  mindControl: { mana: 75, cheapMana: 25, range: 8.7, seconds: 25, cheapSeconds: 60 },
  cloak: { mana: 50, cheapMana: 50, range: 6, seconds: 20, cheapSeconds: 20 },
  heal: { mana: 30, cheapMana: 30, range: 6, seconds: 0, cheapSeconds: 0 },
  fireball: { mana: 40, cheapMana: 40, range: 7, seconds: 0, cheapSeconds: 0 },
  iceBridge: { mana: 45, cheapMana: 45, range: 8, seconds: 20, cheapSeconds: 20 },
  fog: { mana: 35, cheapMana: 35, range: 8, seconds: 25, cheapSeconds: 25 },
  mud: { mana: 30, cheapMana: 30, range: 8, seconds: 25, cheapSeconds: 25 },
  headwind: { mana: 35, cheapMana: 35, range: 8, seconds: 20, cheapSeconds: 20 },
  lightning: { mana: 60, cheapMana: 60, range: 7, seconds: 0, cheapSeconds: 0 },
  raiseDead: { mana: 15, cheapMana: 15, range: 6, seconds: 60, cheapSeconds: 60 },
  corpseBlast: { mana: 25, cheapMana: 25, range: 7, seconds: 0, cheapSeconds: 0 },
  deadMemory: { mana: 20, cheapMana: 20, range: 6, seconds: 0, cheapSeconds: 0 },
};
/** Velhon oppilaan hallinta yltää lyhyemmälle ja kestää vähemmän kuin velhon. */
export const APPRENTICE_CONTROL = { range: 6, seconds: 40 } as const;
export function spellInfo(caster: UnitKind, spell: SpellKind): (typeof SPELLS)[SpellKind] {
  const s = SPELLS[spell];
  return caster === 'apprentice' && spell === 'mindControl' ? { ...s, range: APPRENTICE_CONTROL.range, cheapSeconds: APPRENTICE_CONTROL.seconds } : s;
}
/** Parannusloitsun palauttama kestopistemäärä. */
export const HEAL_AMOUNT = 90;
/** Räjähtävien aseiden säde ruutuina ja vahingon osuus osumaruudun ulkopuolella. Ei koske tulilaivaa, ilotulitustornia, jättiä eikä M.O.L.E:a. */
export const SPLASH = { radius: 1.25, outside: 0.5 } as const;
/** Tulipallon vahinko, räjähdyksen säde ruutuina ja lentonopeus ruutuina sekunnissa. */
export const FIREBALL = { dmgMin: 55, dmgMax: 75, splash: SPLASH.radius, speed: 20 };
/** Säävelhon loitsut: alueiden säteet ruutuina ja vaikutukset. seeIn = näin läheltä sumun sisään näkee. stuckSeconds = laiva jumissa jääsillassa. */
export const WEATHER = {
  radius: { fog: 4, mud: 3.5, headwind: 5 },
  fogSight: 0.5, seeIn: 3, soakedBlast: 0.5, headwindSpeed: 0.6,
  bridgeLength: 5, bridgeWidth: 2, crackSeconds: 5, stuckSeconds: 5,
} as const;
export const LIGHTNING = { dmgMin: 70, dmgMax: 90 };
/** Hallitun scoutin kaappauspaikan ympäriltä (ruutuina) piirros ei näytä hallinneen puolen rakennuksia eikä joukkoja ennen kotiinpaluuta. */
export const BLIND_RADIUS = 50;
/** Oppilaan hallitseman piirroksesta näkee vain lähimmät ruudut kaappauspaikan ympäriltä (see), ja sitä voi muuttaa vähän kauempaakin (edit).
 *  Muuten pelaaja löytäisi vihollisen tukikohdan suoraan tämän kartasta. Velhon hallinnassa rajoja ei ole. */
export const PUPIL_FORGE = { see: 50, edit: 70 } as const;
/** Ovatko alueen kaikki ruudut enintään r ruudun päässä paikasta at. Alueen vasen yläruutu on (x, y). */
const tilesWithin = (at: Vec, r: number, x: number, y: number, size = 1): boolean =>
  Math.hypot(Math.max(Math.abs(x + 0.5 - at.x), Math.abs(x + size - 0.5 - at.x)), Math.max(Math.abs(y + 0.5 - at.y), Math.abs(y + size - 0.5 - at.y))) <= r;
/** Saako piirrosta muuttaa tästä. limit = kaappauspaikka, kun hallitsija on oppilas (ThrallView.limit). Poistettavan pitää muutenkin näkyä. */
export function forgeReaches(limit: Vec | undefined, e: MapEdit, mapSize: number): boolean {
  if (!limit) return true;
  switch (e.type) {
    case 'terrain': return tilesWithin(limit, PUPIL_FORGE.edit, e.tile % mapSize, Math.floor(e.tile / mapSize));
    case 'addBuilding': return tilesWithin(limit, PUPIL_FORGE.edit, e.x, e.y, BUILDINGS[e.kind].size);
    case 'addMark': case 'addMine': return Math.hypot(e.x - limit.x, e.y - limit.y) <= PUPIL_FORGE.edit;
    default: return true;
  }
}
/** Kartan väärennys ei maksa hallinnan päälle mitään, käskyn väärennys maksaa letterMana. */
export const FORGE = { radius: 6, letterMana: 15, graceSeconds: 2 }; // graceSeconds = näin kauan kesken jäänyt väärennös ehtii vielä perille hallinnan tai kantaman loputtua
export const REPAIR = { cost: 0.3, time: 0.4 }; // osuus rakentamisen hinnasta ja ajasta, kun vaurio on täysi
/** Työläisen ja kuninkaan automaattikorjaus (autorepair.ts). */
export const AUTO_REPAIR = {
  reach: 10, kingReach: 6,  // näin kaukaa lähdetään: keruusta työläisen luota, joutilaana omalta paikalta
  reserve: 100,             // uutta korjausta ei aloiteta, jos kultaa tai puuta on vähemmän
  crew: 3,                  // enempää korjaajia ei kerry itsestään samaan kohteeseen
  danger: 8,                // aseistettu vihollinen näin lähellä kohdetta pysäyttää korjauksen
  kingDanger: 10,           // kuninkaalle sama, ja lisäksi sen tukikohdan jokaisen rakennuksen ympärillä
  kingBase: 20,             // näin lähellä kuningasta olevat omat rakennukset ovat sen tukikohta
} as const;
/** Laivat: kulkevat vain vedessä ja jäässä (kulkutapa 'sail'), ovat merellä (kerros 'sea') ja lasketaan koneiksi. Uudet laivat lisätään tähän. */
export const SHIPS: ReadonlySet<UnitKind> = new Set<UnitKind>(['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine', 'minelayer', 'scoutShip']);
export const isShip = (k: UnitKind): boolean => SHIPS.has(k);
/** Laivojen vähimmäisväli ruutuina. */
export const SHIP_GAP = 1.8;
/**
 * Laivan piirroksen leveys ruutuina (render/ships.ts SHIP_BOX.tiles; tests/ship-spacing.test.ts pitää ne samoina).
 * Paikoilleen asettuvat laivat jättävät toisilleen tilaa tämän mukaan, jotteivät ne peitä toisiaan.
 */
export const SHIP_LENGTH: Partial<Record<UnitKind, number>> = {
  transportShip: 3.3, fighterShip: 2.45, antiAirShip: 2.85, battleship: 4.2, flagship: 4.4, fireShip: 2.2, submarine: 2.6, minelayer: 2.8, scoutShip: 2.1,
};
/** Isot laivat: ilmatorjuntalaivan vahinko niihin on heikko (× 0,4). Muut laivat ja soutuveneet ovat pieniä. */
export const BIG_SHIPS: ReadonlySet<UnitKind> = new Set<UnitKind>(['transportShip', 'battleship', 'flagship']);
/** Kilpimuuri: nopeuskerroin, suojan enimmäismatka kohteesta ja puolileveys ruutuina sekä nuolen vahingosta läpi pääsevä osuus. */
export const SHIELD_WALL = { speed: 0.5, reach: 2, width: 0.8, arrows: 0.4 } as const;
/** Kilpimiehen torjunta sekunteina: väli, lyöjän tainnutus, ja tainnutus, kun lyöjä on kuningas, komentaja tai jätti. */
export const PARRY = { every: 8, stun: 2.5, toughStun: 1 } as const;

/** Lippulaiva: oma käskyalue (sama kuin minikomentajalla, MINI_RADIUS) ja vahinkobonus omille laivoille auran sisällä. */
export const FLAGSHIP = { aura: 6, damage: 1.1 } as const;
/** Tulilaiva räjähtää kerran: vahinko ja säde ruutuina. Räjähdys satuttaa myös omia. Upotettu tulilaiva ei räjähdä. */
export const FIRE_SHIP = { damage: 190, radius: 2, reach: 1.8 } as const;
/** Ruutikärry (Brute): räjähdyksen vahinko ja säde, etäisyys jolta se räjähtää, ja kerroin muureihin, portteihin ja torneihin. */
/** Griippiratsastaja (griffins.ts): syöksyn kerroin ja väli, laskeutumisen ja nousun kesto, osuus kestosta, jonka maassa lepäävä paranee
 *  sekunnissa, ja kuinka kaukaa laskeutumispaikkaa haetaan. */
export const GRIFFIN = { dive: 2, diveSeconds: 10, turnSeconds: 1, healPerSecond: 0.04, landingReach: 16 } as const;
/** Viestikyyhky (pigeons.ts): etsintäsäde viimeisen paikan ympärillä, nopeuskerroin syyssumussa, pudonneen kirjeen aika ja poimimisen etäisyys. */
export const PIGEON = { searchRadius: 15, fogSpeed: 0.7, letterSeconds: 20, letterReach: 1.5 } as const;
/** Merimiina: hinta, montako pelaajalla saa olla, räjähdys, laukeamisetäisyys, mistä vihollinen ja raivaaja huomaavat sen, ja väli rivillä. */
export const SEA_MINE = { gold: 15, max: 12, damage: 160, radius: 1.5, trigger: 0.8, seen: 2, spotted: 4, gap: 1.5 } as const;

export const POWDER_CART = { damage: 220, radius: 1.75, reach: 1.1, walls: 3 } as const;
/** Linnoitteet, joihin ruutikärryn kerroin vaikuttaa. */
export const FORTS: ReadonlySet<BuildingKind> = new Set<BuildingKind>(['wall', 'gate', 'scoutTower', 'archerTower', 'cannonTower', 'rocketTower']);
/** Sukellusvene näkyy viholliselle ja siihen voi osua vain, kun se on enintään näin monen ruudun päässä maasta. */
export const SUB_SHORE = 2;
/** Koneet eivät parane itsestään: työläiset korjaavat ne (laivat rannasta käsin). */
export const MACHINES: ReadonlySet<UnitKind> = new Set<UnitKind>(['catapult', 'flyingWagon', 'mole', 'fighter', 'bomber', 'airTransport', 'scoutPlane', 'powderCart', ...SHIPS]);
/** Lentävät joukot: leijuvat rajatta, kulkevat kaiken yli ja niihin osuvat vain ilmaan ampuvat aseet. */
export const AIRCRAFT: ReadonlySet<UnitKind> = new Set<UnitKind>(['flyingWagon', 'fighter', 'bomber', 'airTransport', 'pigeon', 'griffinRider', 'scoutPlane']);
/** Luurangot (necromancer). */
export const SKELETONS: ReadonlySet<UnitKind> = new Set<UnitKind>(['skeleton', 'skeletonArcher', 'skeletonRider']);
export const isSkeleton = (k: UnitKind): boolean => SKELETONS.has(k);
/** Kaatuneet: kuinka kauan ruumis säilyy, montako niitä pidetään muistissa ja kuinka läheltä pistettä loitsu löytää ruumiin (ruutuina). */
export const CORPSES = { seconds: 60, winterSeconds: 120, max: 200, reach: 1 } as const;
/** Luurangot: määrä manaajaa kohti, osuudet alkuperäisen kestosta ja vahingosta, heikoimman isku, etäisyys manaajasta ja kuinka kauas edelle ne menevät hyökätessä. */
export const RAISED = { max: 5, hp: 0.4, damage: 0.6, minHit: 3, leash: 8, lead: 6 } as const;
export const CORPSE_BLAST = { dmgMin: 50, dmgMax: 65 } as const;
export const isMachine = (k: UnitKind): boolean => MACHINES.has(k);
/** Saaristossa nämä vaihtavat rannassa itse soutuveneeseen (kulkutapa 'row') ja nousevat perillä maihin. Kaikki muut tarvitsevat kuljetuksen. */
export const ROWERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['messenger', 'scout']);
export const canRow = (k: UnitKind): boolean => ROWERS.has(k);
/** Soutuveneen nopeus ruutuina sekunnissa. Vene on joukon oma: sen kestopisteet ovat joukon omat. */
export const ROW_SPEED = 1.8;
/** Laivan nopeuskerroin jäässä. Laiva rikkoo jään (railo), paitsi sukellusvene, joka sukeltaa jään alta täydellä nopeudella. */
export const SHIP_ICE_SPEED = 0.5;
/** Kahlaaminen rantavedessä (path.ts, shallow): nopeuden ja kärsityn vahingon kerroin. */
export const WADING = { speed: 0.5, hurt: 1.25 } as const;

/** Koneen täyden korjauksen hinta ja kesto sekunteina (sama kaava kuin rakennuksissa). */
export function machineRepairValue(kind: UnitKind, faction: Faction): { cost: Cost; seconds: number } {
  if (!isMachine(kind)) return { cost: { gold: 0, wood: 0 }, seconds: 1 };
  const { cost, seconds } = trainInfo(kind as TrainableKind, faction);
  return { cost: { gold: cost.gold * REPAIR.cost, wood: cost.wood * REPAIR.cost }, seconds: seconds * REPAIR.time };
}
export const MINI_RADIUS = 8; // minikomentajan käskyalue ruutuina
/** Näin lähellä omaa rakennusta (ruutuina sen keskeltä) vihollinen tai osuma on tukikohdassa: ilmoitus lokiin ja hätäkello. */
export const NEAR_BASE = 14;
/** Aluevahinkoa ampuvien yksiköiden räjähdyssäde ruutuina (voivat ampua maapisteeseen a-komennolla). */
export const GROUND_SPLASH: Partial<Record<UnitKind, number>> = {
  catapult: SPLASH.radius, flyingWagon: SPLASH.radius, bomber: SPLASH.radius, battleship: SPLASH.radius,
  flagship: 0.75, // nopea maakanuuna
};

// ---- Kuljetukset (src/sim/transport.ts) ----
/** Kuljetusten paikkamäärät. */
export const TRANSPORT_SLOTS: Partial<Record<UnitKind, number>> = { airTransport: 10, transportShip: 10 };
export const isCarrier = (k: UnitKind): boolean => TRANSPORT_SLOTS[k] !== undefined;
/** Montako paikkaa joukko vie kuljetuksesta: jätti kaksi, muut yhden. */
export const cargoSize = (k: UnitKind): number => (k === 'giant' ? 2 : 1);
/** Voiko joukon lastata kuljetukseen. Lentävät, laivat, kuljetukset ja lähetit eivät nouse kyytiin. */
export const canBoard = (k: UnitKind): boolean => !AIRCRAFT.has(k) && !SHIPS.has(k) && !isCarrier(k) && k !== 'messenger';
/** Montako katapultin osumaa tarvitaan yhden puuruudun raivaamiseen. */
export const CATAPULT_TREE_HITS = 3;

// ---- Vuodenajat ja päivä–yö ----
export const DAY_TICKS = 150 * 20;            // 2,5 min = 3 000 askelta
export const NIGHT_TICKS = 150 * 20;          // 2,5 min = 3 000 askelta
export const DAY_CYCLE_TICKS = DAY_TICKS + NIGHT_TICKS; // 5 min = 6 000 askelta
export const DAY_TRANSITION_TICKS = 15 * 20;  // ~15 s pehmeä siirtymä hämärän/aamunkoiton kautta
export const SEASON_TICKS = 450 * 20;         // 7,5 min = 9 000 askelta
export const THAW_WARNING_TICKS = 20 * 20;    // ~20 s sulamisvaroitus kevään alussa
export const SNOW_MARK_TICKS = 150 * 20;      // 2,5 min = 3 000 askelta
export const HIDDEN_TRACK_INTERVAL = 4 * 20;  // näkymättömän yksikön 2 jalanjälkeä 4 s välein (80 askelta)
export const NIGHT_SIGHT_MUL = 0.75;          // yksiköiden näköetäisyys yöllä (75 %)
export const NIGHT_LIGHT_MUL = 0.90;          // rakennusten valo ja käskyalue yöllä (90 %)
export const FOG_SIGHT_MUL = 0.85;            // syksyn sade-/sumujakson näkökerroin (−15 %)
export const MUD_SPEED_MUL = 0.65;            // kevään muta-alueiden nopeuskerroin (−35 %)
export const MUD_PATH_COST = 1.6;             // mudan reittikustannuskerroin (kiertää, jos lyhyt kiertotie löytyy)
export const ICE_PATH_COST = 3;               // sulavan jään reittikustannuskerroin (3×) sulamisvaroituksen aikana
