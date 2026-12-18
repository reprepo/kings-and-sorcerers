// Keskitetty pikanäppäinkartta ja yhdenmukainen "Nimi (x)" -muotoilu.
// Kaikki näppäimet johdetaan englanninkielisistä nimistä ilman ristiriitoja saman kontekstin sisällä.
import type { BuildingKind, ProductKind, SpellKind, Strength } from '../sim/types';

/** Palauttaa nimen pikanäppäimellä muodossa "Nimi (x)". */
export function withKey(label: string, key?: string | null): string {
  return key ? `${label} (${key.toLowerCase()})` : label;
}

/** Tauko on Pause-näppäimessä, koska P on partio. */
export const GLOBAL_KEYS = { pause: 'pause', home: 'space', menu: 'esc' } as const;
export const QUICK_KEYS = { king: 'f1', commanders: 'f2', soldiers: 'f3', idleWorker: 'f4', idleScout: 'f5' } as const;
export const UNIT_KEYS = { move: 'm', stop: 's', follow: 'o', returnHome: 'h', selectSimilar: 'q', query: 'c', patrol: 'p' } as const;
/** Kuljetuksen napit: näkyvät, kun valituissa on kuljetus. T = unload Troops (U on käskyn voimakkuus). */
export const CARRIER_KEYS = { unload: 't' } as const;
/** A = hyökkää kohteeseen tai alueelle, G = ammu maapisteeseen (räjähtävät ampujat). Väärennys on Z: G on maahan ampumisen
 *  ja V velhon näkymättömyysloitsun, ja hallitun viestinviejän voi valita yhdessä velhon kanssa. */
export const COMBAT_KEYS = { attack: 'a', fight: 'f', fightMode: 'd', burrow: 'b', release: 'r', forge: 'z', ground: 'g' } as const;
/** BAR-tyyli: L kiertää tulitilaa (Shift+L taaksepäin), J kytkee paikan pitämisen. */
export const STANCE_KEYS = { cycle: 'l', hold: 'j' } as const;
export const STRENGTH_KEYS: Record<Strength, string> = { 1: 'n', 2: 'x', 3: 'u' };
export const SPELL_KEYS: Record<SpellKind, string> = { mindControl: 'i', cloak: 'v', heal: 'y', fireball: 'e' };
export const WORKER_KEYS = { gatherGold: 'g', gatherWood: 'w', assist: 'i', repair: 'r' } as const;
export const BUILD_TAB_KEYS = ['z', 'x', 'v'] as const;

export const BUILD_KEYS: Record<BuildingKind, string> = {
  // Basic (z)
  main: 't',
  farm: 'f',
  barracks: 'b',
  lumberMill: 'l',
  // Tech (x)
  blacksmith: 'b',
  workshop: 'k',
  airComplex: 'e',
  manaFountain: 'a',
  futuristicTech: 't',
  // Defense (v)
  scoutTower: 't',
  archerTower: 'a',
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

export const PRODUCT_KEYS: Partial<Record<BuildingKind, Partial<Record<ProductKind, string>>>> = {
  main: { worker: 'w', messenger: 'm', minicommander: 'c', fortress: 'f' },
  fortress: { worker: 'w', messenger: 'm', minicommander: 'c', castle: 'a' },
  castle: { worker: 'w', messenger: 'm', minicommander: 'c' },
  barracks: { swordsman: 's', spearman: 'e', archer: 'a', cavalry: 'c', scout: 'o', giant: 'g', spy: 'y' },
  workshop: { catapult: 'c', mole: 'm', decoy: 'd' },
  airComplex: { fighter: 'h', bomber: 'b', airTransport: 't', flyingWagon: 'f' },
  manaFountain: { sorcerer: 'o' },
  blacksmith: { weapons: 'w', armor: 'a' },
  archerTower: { cannonTower: 'c', rocketTower: 'k' },
  shipyard: { transportShip: 't', fighterShip: 'h', antiAirShip: 'a', battleship: 'b', flagship: 'f', fireShip: 'i', submarine: 's' },
};

export function productKey(building: BuildingKind, product: ProductKind): string | undefined {
  return PRODUCT_KEYS[building]?.[product];
}
