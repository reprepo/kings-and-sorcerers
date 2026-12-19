// Hinnat ja muut luvut, joita sekä säännöt että käyttöliittymä tarvitsevat. Selitykset: docs/VAIHE2.md ja docs/VAIHE2B.md.
import type { BuildingKind, Faction, MapKind, ProductKind, SpellKind, TrainableKind, UnitKind, UpgradeKind } from './types';

export interface Cost { gold: number; wood: number }
export interface BuildingInfo {
  size: number; cost: Cost; seconds: number; hp: number; food: number; light: number;
  makes: ProductKind[];               // mitä rakennuksessa voi kouluttaa, kehittää tai päivittää
  requires?: readonly BuildingKind[]; // nämä rakennukset pitää olla valmiina
  maps?: readonly MapKind[];          // vain näillä karttatyypeillä, puuttuu = kaikilla
}
export interface TrainInfo { cost: Cost; food: number; seconds: number; requires?: readonly BuildingKind[]; faction?: Faction }

export const BUILDINGS: Record<BuildingKind, BuildingInfo> = {
  main: { size: 3, cost: { gold: 400, wood: 200 }, seconds: 90, hp: 1500, food: 10, light: 11, makes: ['worker', 'messenger', 'minicommander', 'fortress'] },
  fortress: { size: 3, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 2250, food: 10, light: 13, makes: ['worker', 'messenger', 'minicommander', 'castle'] }, // vain town hallin päivityksenä
  castle: { size: 3, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 3000, food: 10, light: 15, makes: ['worker', 'messenger', 'minicommander'] }, // vain fortressin päivityksenä; ampuu nuolia
  barracks: { size: 3, cost: { gold: 150, wood: 100 }, seconds: 45, hp: 800, food: 0, light: 7, makes: ['swordsman', 'spearman', 'archer', 'cavalry', 'scout', 'giant', 'spy'] },
  farm: { size: 2, cost: { gold: 60, wood: 60 }, seconds: 25, hp: 400, food: 8, light: 7, makes: [] },
  lumberMill: { size: 2, cost: { gold: 80, wood: 80 }, seconds: 30, hp: 500, food: 0, light: 7, makes: [] },
  blacksmith: { size: 2, cost: { gold: 150, wood: 100 }, seconds: 40, hp: 600, food: 0, light: 7, makes: ['weapons', 'armor'], requires: ['fortress', 'barracks'] },
  workshop: { size: 3, cost: { gold: 250, wood: 200 }, seconds: 60, hp: 900, food: 0, light: 7, makes: ['catapult', 'mole', 'decoy'], requires: ['castle', 'blacksmith'] },
  airComplex: { size: 3, cost: { gold: 300, wood: 250 }, seconds: 60, hp: 900, food: 0, light: 7, makes: ['fighter', 'bomber', 'airTransport', 'flyingWagon'], requires: ['fortress', 'lumberMill', 'blacksmith'] },
  manaFountain: { size: 2, cost: { gold: 120, wood: 120 }, seconds: 35, hp: 500, food: 0, light: 7, makes: ['sorcerer'], requires: ['fortress', 'blacksmith'] },
  futuristicTech: { size: 3, cost: { gold: 8_000, wood: 3_500 }, seconds: 90, hp: 1200, food: 0, light: 9, makes: [], requires: ['workshop'] },
  scoutTower: { size: 1, cost: { gold: 40, wood: 60 }, seconds: 20, hp: 300, food: 0, light: 14, makes: [] },
  archerTower: { size: 2, cost: { gold: 100, wood: 120 }, seconds: 35, hp: 600, food: 0, light: 9, makes: ['cannonTower', 'rocketTower'], requires: ['fortress', 'barracks'] },
  cannonTower: { size: 2, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 750, food: 0, light: 9, makes: [] }, // vain archer towerin päivityksenä
  rocketTower: { size: 2, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 700, food: 0, light: 9, makes: [] }, // vain archer towerin päivityksenä, ampuu vain lentäviin
  wall: { size: 1, cost: { gold: 5, wood: 10 }, seconds: 6, hp: 500, food: 0, light: 0, makes: [] },
  gate: { size: 1, cost: { gold: 20, wood: 30 }, seconds: 10, hp: 450, food: 0, light: 0, makes: [], requires: ['fortress'] },
  // Telakka rakennetaan rantaan niin, että yksi sivu on kokonaan merta vasten; se saa ulottua veteen, kunhan vähintään yksi ruutu on maalla (yard.ts).
  shipyard: { size: 3, cost: { gold: 200, wood: 250 }, seconds: 55, hp: 900, food: 0, light: 7, makes: ['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine'], requires: ['fortress'], maps: ['archipelago'] },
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
  cavalry: { cost: { gold: 115, wood: 20 }, food: 3, seconds: 22, requires: ['blacksmith'] },
  catapult: { cost: { gold: 160, wood: 140 }, food: 4, seconds: 32 },
  minicommander: { cost: { gold: 250, wood: 50 }, food: 4, seconds: 40, requires: ['barracks'] },
  sorcerer: { cost: { gold: 180, wood: 60 }, food: 2, seconds: 30 },
  decoy: { cost: { gold: 10, wood: 20 }, food: 0, seconds: 6 },
  giant: { cost: { gold: 380, wood: 100 }, food: 6, seconds: 35, requires: ['blacksmith'], faction: 'brute' },
  flyingWagon: { cost: { gold: 350, wood: 250 }, food: 6, seconds: 75, faction: 'brute' }, // Air complexissa, joka itse vaatii lumber millin
  fighter: { cost: { gold: 150, wood: 80 }, food: 3, seconds: 24 },
  bomber: { cost: { gold: 260, wood: 180 }, food: 4, seconds: 40 },
  airTransport: { cost: { gold: 180, wood: 120 }, food: 2, seconds: 30 },
  // Laivat (SAARISTO_JA_ILMASOTA.md, luku 6). Tulilaiva ja sukellusvene ovat factionin omia, joten niiden arvot ovat valmiita.
  transportShip: { cost: { gold: 120, wood: 140 }, food: 2, seconds: 25 },
  fighterShip: { cost: { gold: 140, wood: 110 }, food: 3, seconds: 24 },
  antiAirShip: { cost: { gold: 170, wood: 120 }, food: 3, seconds: 28 },
  battleship: { cost: { gold: 420, wood: 320 }, food: 7, seconds: 60 },
  flagship: { cost: { gold: 600, wood: 450 }, food: 8, seconds: 80, requires: ['castle'] },
  fireShip: { cost: { gold: 60, wood: 80 }, food: 1, seconds: 14, faction: 'brute' },
  submarine: { cost: { gold: 180, wood: 120 }, food: 2, seconds: 35, faction: 'noble' },
  spy: { cost: { gold: 100, wood: 0 }, food: 1, seconds: 20, requires: ['blacksmith'], faction: 'noble' },
  mole: { cost: { gold: 260, wood: 160 }, food: 5, seconds: 45, requires: ['lumberMill'], faction: 'noble' },
};

/** Blacksmithin kehitystasot: hinta, aika ja vaadittu päärakennuksen taso (1 = town hall, 2 = fortress, 3 = castle). */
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
};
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
const SHARED: ReadonlySet<UnitKind> = new Set<UnitKind>(['worker', 'scout', 'messenger', 'commander', 'sorcerer', 'decoy']);
export const hasFactionStats = (k: UnitKind): boolean => !SHARED.has(k);

const round5 = (n: number): number => Math.round(n / 5) * 5;
export function trainInfo(kind: TrainableKind, faction: Faction): TrainInfo {
  const t = TRAINING[kind], f = FACTIONS[faction];
  if (!hasFactionStats(kind) || t.faction) return t; // omat erikoisyksiköt on hinnoiteltu valmiiksi
  return { ...t, cost: { gold: round5(t.cost.gold * f.cost), wood: round5(t.cost.wood * f.cost) }, seconds: t.seconds * f.time };
}

export const START: Cost = { gold: 550, wood: 200 };
export const HOME_MINE_GOLD = 8500;  // kultaa aloituspaikan omassa kultakaivoksessa
export const MINE_GOLD = 5000;       // kultaa yhdessä muussa tavallisessa kultakaivoksessa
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
export const UNIT_LIMITS: Partial<Record<UnitKind, number>> = { decoy: 12, flagship: 1 };
export const DECOY_MAX = UNIT_LIMITS.decoy!;
export const MANA = { max: 100, start: 50, perSecond: 0.5, fountain: 2.5, fountainRadius: 6 };
/** Loitsujen hinnat, kantama ruutuina ja kesto sekunteina. cheap = scoutti tai lähetti. */
export const SPELLS: Record<SpellKind, { mana: number; cheapMana: number; range: number; seconds: number; cheapSeconds: number }> = {
  mindControl: { mana: 75, cheapMana: 25, range: 8.7, seconds: 25, cheapSeconds: 60 },
  cloak: { mana: 50, cheapMana: 50, range: 6, seconds: 20, cheapSeconds: 20 },
  heal: { mana: 30, cheapMana: 30, range: 6, seconds: 0, cheapSeconds: 0 },
  fireball: { mana: 40, cheapMana: 40, range: 7, seconds: 0, cheapSeconds: 0 },
};
/** Parannusloitsun palauttama kestopistemäärä. */
export const HEAL_AMOUNT = 90;
/** Räjähtävien aseiden säde ruutuina ja vahingon osuus osumaruudun ulkopuolella. Ei koske tulilaivaa, ilotulitustornia, jättiä eikä M.O.L.E:a. */
export const SPLASH = { radius: 1.25, outside: 0.5 } as const;
/** Tulipallon vahinko, räjähdyksen säde ruutuina ja lentonopeus ruutuina sekunnissa. */
export const FIREBALL = { dmgMin: 55, dmgMax: 75, splash: SPLASH.radius, speed: 20 };
export const FORGE = { radius: 6, sketchMana: 20, letterMana: 15, graceSeconds: 2 }; // graceSeconds = näin kauan kesken jäänyt väärennös ehtii vielä perille hallinnan tai kantaman loputtua
export const REPAIR = { cost: 0.3, time: 0.4 }; // osuus rakentamisen hinnasta ja ajasta, kun vaurio on täysi
/** Laivat: kulkevat vain vedessä ja jäässä (kulkutapa 'sail'), ovat merellä (kerros 'sea') ja lasketaan koneiksi. Uudet laivat lisätään tähän. */
export const SHIPS: ReadonlySet<UnitKind> = new Set<UnitKind>(['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine']);
export const isShip = (k: UnitKind): boolean => SHIPS.has(k);
/** Laivojen vähimmäisväli ruutuina. */
export const SHIP_GAP = 1.8;
/**
 * Laivan piirroksen leveys ruutuina (render/ships.ts SHIP_BOX.tiles; tests/ship-spacing.test.ts pitää ne samoina).
 * Paikoilleen asettuvat laivat jättävät toisilleen tilaa tämän mukaan, jotteivät ne peitä toisiaan.
 */
export const SHIP_LENGTH: Partial<Record<UnitKind, number>> = {
  transportShip: 3.3, fighterShip: 2.45, antiAirShip: 2.85, battleship: 4.2, flagship: 4.4, fireShip: 2.2, submarine: 2.6,
};
/** Isot laivat: ilmatorjuntalaivan vahinko niihin on heikko (× 0,4). Muut laivat ja soutuveneet ovat pieniä. */
export const BIG_SHIPS: ReadonlySet<UnitKind> = new Set<UnitKind>(['transportShip', 'battleship', 'flagship']);
/** Lippulaiva: oma käskyalue (sama kuin minikomentajalla, MINI_RADIUS) ja vahinkobonus omille laivoille auran sisällä. */
export const FLAGSHIP = { aura: 6, damage: 1.1 } as const;
/** Tulilaiva räjähtää kerran: vahinko ja säde ruutuina. Räjähdys satuttaa myös omia. Upotettu tulilaiva ei räjähdä. */
export const FIRE_SHIP = { damage: 190, radius: 2, reach: 1.8 } as const;
/** Sukellusvene näkyy viholliselle ja siihen voi osua vain, kun se on enintään näin monen ruudun päässä maasta. */
export const SUB_SHORE = 2;
/** Koneet eivät parane itsestään: työläiset korjaavat ne (laivat rannasta käsin). */
export const MACHINES: ReadonlySet<UnitKind> = new Set<UnitKind>(['catapult', 'flyingWagon', 'mole', 'fighter', 'bomber', 'airTransport', ...SHIPS]);
/** Lentävät joukot: leijuvat rajatta, kulkevat kaiken yli ja niihin osuvat vain ilmaan ampuvat aseet. */
export const AIRCRAFT: ReadonlySet<UnitKind> = new Set<UnitKind>(['flyingWagon', 'fighter', 'bomber', 'airTransport']);
export const isMachine = (k: UnitKind): boolean => MACHINES.has(k);
/** Saaristossa nämä vaihtavat rannassa itse soutuveneeseen (kulkutapa 'row') ja nousevat perillä maihin. Kaikki muut tarvitsevat kuljetuksen. */
export const ROWERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['messenger', 'scout']);
export const canRow = (k: UnitKind): boolean => ROWERS.has(k);
/** Soutuveneen nopeus ruutuina sekunnissa. Vene on joukon oma: sen kestopisteet ovat joukon omat. */
export const ROW_SPEED = 1.8;
/** Laivan nopeuskerroin jäässä. Laiva rikkoo jään (railo), paitsi sukellusvene, joka sukeltaa jään alta täydellä nopeudella. */
export const SHIP_ICE_SPEED = 0.5;

/** Koneen täyden korjauksen hinta ja kesto sekunteina (sama kaava kuin rakennuksissa). */
export function machineRepairValue(kind: UnitKind, faction: Faction): { cost: Cost; seconds: number } {
  if (!isMachine(kind)) return { cost: { gold: 0, wood: 0 }, seconds: 1 };
  const { cost, seconds } = trainInfo(kind as TrainableKind, faction);
  return { cost: { gold: cost.gold * REPAIR.cost, wood: cost.wood * REPAIR.cost }, seconds: seconds * REPAIR.time };
}
export const MINI_RADIUS = 8; // minikomentajan käskyalue ruutuina
/** Aluevahinkoa ampuvien yksiköiden räjähdyssäde ruutuina (voivat ampua maapisteeseen a-komennolla). */
export const GROUND_SPLASH: Partial<Record<UnitKind, number>> = {
  catapult: SPLASH.radius, flyingWagon: SPLASH.radius, bomber: SPLASH.radius, battleship: SPLASH.radius,
  flagship: 0.75, // maatykki: säde koskee vain maapisteeseen ampumista, kohteeseen tähdätty luoti osuu vain siihen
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
export const YEAR_TICKS = SEASON_TICKS * 4;   // 30 min = 36 000 askelta
export const THAW_WARNING_TICKS = 20 * 20;    // ~20 s sulamisvaroitus kevään alussa
export const SNOW_MARK_TICKS = 150 * 20;      // 2,5 min = 3 000 askelta
export const HIDDEN_TRACK_INTERVAL = 4 * 20;  // näkymättömän yksikön 2 jalanjälkeä 4 s välein (80 askelta)
export const NIGHT_SIGHT_MUL = 0.75;          // yksiköiden näköetäisyys yöllä (75 %)
export const NIGHT_LIGHT_MUL = 0.90;          // rakennusten valo ja käskyalue yöllä (90 %)
export const FOG_SIGHT_MUL = 0.85;            // syksyn sade-/sumujakson näkökerroin (−15 %)
export const MUD_SPEED_MUL = 0.65;            // kevään muta-alueiden nopeuskerroin (−35 %)
export const MUD_PATH_COST = 1.6;             // mudan reittikustannuskerroin (kiertää, jos lyhyt kiertotie löytyy)
export const ICE_PATH_COST = 3;               // sulavan jään reittikustannuskerroin (3×) sulamisvaroituksen aikana
