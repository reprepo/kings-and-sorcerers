// Keskitetty pikanäppäinkartta ja yhdenmukainen "Nimi (x)" -muotoilu.
// Kaikki näppäimet johdetaan englanninkielisistä nimistä ilman ristiriitoja saman kontekstin sisällä.
import type { AutoKind, BuildingKind, ProductKind, SpellKind } from '../sim/types';

/** Palauttaa nimen pikanäppäimellä muodossa "Nimi (x)". */
export function withKey(label: string, key?: string | null): string {
  return key ? `${label} (${key.toLowerCase()})` : label;
}

/** Tauko on Pause-näppäimessä, koska P on partio. */
export const GLOBAL_KEYS = { pause: 'pause', home: 'space', menu: 'esc' } as const;
export const QUICK_KEYS = { king: 'f1', commanders: 'f2', soldiers: 'f3', idleWorker: 'f4', idleScout: 'f5' } as const;
export const UNIT_KEYS = { move: 'm', stop: 's', follow: 'o', returnHome: 'h', selectSimilar: 'q', query: 'c', patrol: 'p' } as const;
/** Kuljetuksen napit: näkyvät, kun valituissa on kuljetus. T = unload Troops. */
export const CARRIER_KEYS = { unload: 't' } as const;
/** A = hyökkää kohteeseen tai alueelle, G = ammu maapisteeseen (räjähtävät ampujat). Väärennys on Z: G on maahan ampumisen
 *  ja V velhon näkymättömyysloitsun, ja hallitun viestinviejän voi valita yhdessä velhon kanssa. */
export const COMBAT_KEYS = { attack: 'a', fight: 'f', burrow: 'b', shieldWall: 'x', release: 'r', forge: 'z', ground: 'g' } as const;
/** Ruutikärryn ansa (vain Brute; Noblen säävelholla K on salama) ja miinarivi. Loitsut menevät näiden edelle sekavalinnassa.
 *  Shift+K: laukaisevatko ansan myös viestinviejät ja tiedustelijat. */
export const SPECIAL_KEYS = { trap: 'k', mine: 'n' } as const;
/** BAR-tyyli: L kiertää tulitilaa (Shift+L taaksepäin), D kytkee paikan pitämisen. */
export const STANCE_KEYS = { cycle: 'l', hold: 'd' } as const;
export const SPELL_KEYS: Record<SpellKind, string> = { mindControl: 'i', cloak: 'v', heal: 'y', fireball: 'e',
  // Säävelho (Noble) ja manaaja (Brute) ovat eri puolilla, joten ne saavat käyttää samoja näppäimiä.
  iceBridge: 'j', fog: 'u', mud: 'n', headwind: 'w', lightning: 'k',
  raiseDead: 'j', corpseBlast: 'u', deadMemory: 'n',
};
/** Automaattiloitsut näppäimellä (hiirellä loitsun oikea nappi): velhon Shift+X = hallinta ja Shift+Z = parannus, manaajan Shift+C = nosto
 *  sekä työläisen ja kuninkaan Shift+C = korjaus (jos molemmat on valittu, molemmat kytkeytyvät). Shift + loitsun näppäin
 *  on jonoon lisättävä loitsu, joten se ei käy. Pelkkä X on kilpimuuri, Z väärennys ja C tilannekysely. */
export const AUTOCAST_KEYS: Record<AutoKind, { key: string; shift: boolean; label: string }> = {
  mindControl: { key: 'x', shift: true, label: 'Shift+X' }, heal: { key: 'z', shift: true, label: 'Shift+Z' },
  raiseDead: { key: 'c', shift: true, label: 'Shift+C' }, repair: { key: 'c', shift: true, label: 'Shift+C' },
};
/** Ylennä velhon oppilas valitussa magical sanctumissa. */
export const PROMOTE_KEY = 'p';
/** D = pura oma rakennus. Paikan pitämisen D (STANCE_KEYS) koskee vain taistelijoita, eikä työläisiä sisältävä valinta ole taistelijoiden. */
export const WORKER_KEYS = { gatherGold: 'g', gatherWood: 'w', assist: 'i', repair: 'r', dismantle: 'd' } as const;
export const BUILD_TAB_KEYS = ['z', 'x', 'v'] as const;

export const BUILD_KEYS: Record<BuildingKind, string> = {
  // Basic (z)
  main: 't',
  farm: 'f',
  barracks: 'b',
  lumberMill: 'l',
  // Tech (x)
  blacksmith: 'b',
  stable: 'l',
  workshop: 'k',
  airComplex: 'e',
  manaFountain: 'j', // A on hyökkäys, myös työläisillä
  futuristicTech: 't',
  knowledgeTower: 'n',
  // Defense (v)
  scoutTower: 't',
  archerTower: 'u',
  wall: 'l',
  gate: 'e',
  // Upgrades (fallback entries to satisfy Record)
  fortress: 'f',
  castle: 'a',
  cannonTower: 'c',
  rocketTower: 'k',
  // Saaristo
  shipyard: 'y',
};

/** prodMode = tuotantorakennuksen Jono/Kiintiö-kytkin (Q, vapaa kaikissa rakennuksissa). */
export const BUILDING_ACTION_KEYS = { rally: 'r', clearRally: 'l', cancelBuild: 'x', prodMode: 'q' } as const;
/** Tykkitornin käskyt: G = ammu maapisteeseen, S = lopeta ja palaa automaattiseen tulitukseen. */
export const TOWER_KEYS = { ground: 'g', stop: 's' } as const;
/** Toisto: Shift+R, jottei törmää kokoontumispisteen tai vapautuksen R-näppäimeen.
 *  Sama näppäin kytkee rakennuksen jonon toiston ja yksiköiden käskyjonon toiston. */
export const REPEAT_KEY = { key: 'r', shift: true, label: 'Shift+R' } as const;
/** Pelaajien nimet kuninkaiden päällä päälle tai pois. */
export const KING_NAMES_KEY = { code: 'KeyN', label: 'Alt+N' } as const; // code: Macilla Alt+N kirjoittaa kuolleen merkin

export const PRODUCT_KEYS: Partial<Record<BuildingKind, Partial<Record<ProductKind, string>>>> = {
  main: { worker: 'w', messenger: 'm', minicommander: 'c', fortress: 'f' },
  fortress: { worker: 'w', messenger: 'm', minicommander: 'c', pigeon: 'p', castle: 'a' },
  castle: { worker: 'w', messenger: 'm', minicommander: 'c', pigeon: 'p' },
  barracks: { swordsman: 's', spearman: 'e', archer: 'a', scout: 'o', giant: 'g', spy: 'y', shieldBearer: 'h' },
  stable: { cavalry: 'c', centaur: 'n' },
  workshop: { catapult: 'c', mole: 'm', decoy: 'd', powderCart: 'p' },
  airComplex: { fighter: 'h', bomber: 'b', airTransport: 't', flyingWagon: 'f', griffinRider: 'g', scoutPlane: 'o' },
  manaFountain: { sorcerer: 'o', weatherMage: 'w', necromancer: 'n' },
  lumberMill: { bows: 'b', arrows: 'a' },
  blacksmith: { weapons: 'w', armor: 'a', siege: 'c' },
  knowledgeTower: { explosives: 'e', beasts: 'b', forbiddenMagic: 'm', heavyShips: 'h', diving: 'd' },
  archerTower: { cannonTower: 'c', rocketTower: 'k' },
  shipyard: { transportShip: 't', fighterShip: 'h', antiAirShip: 'a', battleship: 'b', flagship: 'f', fireShip: 'i', submarine: 's', minelayer: 'm', scoutShip: 'o' },
};

export function productKey(building: BuildingKind, product: ProductKind): string | undefined {
  return PRODUCT_KEYS[building]?.[product];
}
