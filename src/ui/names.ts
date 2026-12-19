// Joukkojen, rakennusten ja tuotteiden nimet sekä rakennusten lyhyet kuvaukset.
import {
  BUILDING_NAMES_EN, BUILDING_NAMES_FI, FACTION_NAMES_COMMON, SPELL_NAMES_EN, SPELL_NAMES_FI,
  UNIT_NAMES_EN, UNIT_NAMES_FI, UPGRADE_NAMES_EN, UPGRADE_NAMES_FI,
  buildingInline, cap, getLang, localizedRecord, requiresBuildingText, tr,
} from '../i18n';
import { isBuildingUpgrade } from '../sim/data';
import type { BuildingKind, Faction, MapKind, ProductKind, SpellKind, UnitKind, UpgradeKind } from '../sim/types';

export { buildingInline, cap };

export const KIND_NAMES: Record<UnitKind, [one: string, many: string]> = localizedRecord(UNIT_NAMES_EN, UNIT_NAMES_FI);

/** Komentajan nimi sanan "luota" edessä (suomi) tai "from the ..." (englanti). */
export const leaderFrom = (k: UnitKind | undefined): string =>
  getLang() === 'fi'
    ? (k === 'minicommander' ? 'komentajan' : k === 'flagship' ? 'lippulaivan' : 'kuninkaan')
    : (k === 'minicommander' ? 'commander' : k === 'flagship' ? 'flagship' : 'king');

/** Ottelun karttatyyppi ohjeteksteille: Classicissa ohjeet eivät puhu laivoista. Match asettaa sen ennen paneelien luontia. */
let helpMap: MapKind = 'classic';
export const setHelpMap = (map: MapKind | undefined): void => { helpMap = map ?? 'classic'; };
/** Ollaanko ohjeissa Saariston kartalla: laivoja koskevat lauseet näytetään vain siellä. */
export const helpOnArchipelago = (): boolean => helpMap === 'archipelago';
/** Saaristossa linnoitus avaa myös telakan. */
const seaExtra = (k: BuildingKind): string =>
  helpMap === 'archipelago' && k === 'fortress' ? tr(' On the Archipelago it also unlocks the shipyard.', ' Saaristossa se avaa myös telakan.') : '';
/** Proxy, joka lukee tekstin kielen mukaan ja muokkaa sen karttatyypin mukaan. */
function mapAware<K extends string>(base: Record<K, string>, adjust: (text: string, k: K) => string): Record<K, string> {
  return new Proxy(base, { get: (t, k, r) => { const v = Reflect.get(t, k, r); return typeof v === 'string' ? adjust(v, k as K) : v; } });
}

export const BUILDING_NAMES: Record<BuildingKind, string> = localizedRecord(BUILDING_NAMES_EN, BUILDING_NAMES_FI);

export const requiresText = (b: BuildingKind): string => requiresBuildingText(b);

const BUILDING_HELP_EN: Record<BuildingKind, string> = {
  main: 'Provides 10 food and trains workers. Gold and wood are delivered here. Can be upgraded to a fortress.',
  fortress: 'Stronger main building with wider sight. Unlocks the blacksmith, magical sanctum, archer tower, rocket tower upgrade and gate, and with a lumber mill and blacksmith the air complex. Can be upgraded to a castle.',
  castle: 'Strongest main building with the widest sight, firing arrows up to 8 tiles away. Unlocks the workshop, cannon tower, and level 3 upgrades.',
  barracks: 'Trains soldiers and scouts.',
  farm: 'Provides 8 food.',
  lumberMill: 'Wood can also be delivered here. Build it next to a forest.',
  blacksmith: 'Improves weapons and armor for all soldiers.',
  workshop: 'Builds catapults, M.O.L.E.s (Noble) and decoys.',
  airComplex: 'Builds aircraft: fighters, bombers and air transports, and for the Brute flying wagons. Requires a fortress, lumber mill and blacksmith.',
  manaFountain: 'Trains the sorcerer. Sorcerer mana regenerates rapidly nearby.',
  futuristicTech: 'Radio hub: shows all your units in real time and delivers orders instantly without messengers.',
  scoutTower: 'Sees 14 tiles away. Does not attack.',
  archerTower: 'Automatically shoots 7 tiles away, at ground and flying units. Upgrade it into either a cannon tower (castle and blacksmith) or a rocket tower (fortress), not both.',
  cannonTower: 'Fires 7 tiles away, including underground targets. Explodes in a 1.25-tile radius (hits allies too) at half damage outside the tile it hits, but cannot hit flying units. The ball explodes on the first enemy in its way, and a distant wall of yours can stop it. Can be ordered to fire at a chosen spot (G) and fells trees in 3 hits.',
  rocketTower: 'Fireworks tower: fires rockets 9 tiles away that burst in a 1.8-tile radius. Hits only flying units (aircraft and flying wagons), never ground units or buildings.',
  shipyard: 'Builds ships. Archipelago only: build it on the shore with one full side against the sea. It may stand partly in the water if at least one tile (for example a corner) is on land and workers can reach it from land. Ships leave from the sea side.',
  wall: 'Blocks everyone. Drag with the mouse to build a long wall.',
  gate: 'Only your own units can pass through. Leave a 1-tile gap in the wall for it.',
};

const BUILDING_HELP_FI: Record<BuildingKind, string> = {
  main: 'Tuo 10 ruokaa ja kouluttaa työläisiä. Kulta ja puu tuodaan tänne. Voidaan päivittää linnoitukseksi.',
  fortress: 'Vahvempi päärakennus ja laajempi näkökenttä. Avaa sepän pajan, taian pyhäkön, jousitornin, ilotulitustornin ja portin sekä sahan ja sepän kanssa ilmakeskuksen. Voidaan päivittää linnaksi.',
  castle: 'Vahvin päärakennus, laajin näkökenttä ja ampuu nuolia 8 ruudun päähän. Avaa työpajan, tykkitornin ja 3. tason kehitykset.',
  barracks: 'Kouluttaa sotilaita ja tiedustelijoita.',
  farm: 'Tuo 8 ruokaa.',
  lumberMill: 'Myös tänne voi tuoda puuta. Rakenna se metsän viereen.',
  blacksmith: 'Parantaa kaikkien sotilaiden aseita ja haarniskoja.',
  workshop: 'Rakentaa katapultteja, M.O.L.E:ja (Noble) ja valejoukkoja.',
  airComplex: 'Rakentaa ilmajoukkoja: hävittäjiä, pommittajia ja ilmakuljetuksia sekä Brutelle lentäviä vaunuja. Vaatii linnoituksen, sahan ja sepän pajan.',
  manaFountain: 'Kouluttaa velhon. Velhon mana palautuu nopeasti sen lähellä.',
  futuristicTech: 'Radiokeskus: näyttää kaikki omat joukot reaaliajassa ja vie käskyt perille heti ilman viestinviejiä.',
  scoutTower: 'Näkee 14 ruudun päähän. Ei ammu.',
  archerTower: 'Ampuu itse 7 ruudun päähän sekä maajoukkoja että lentäviä. Siitä voi tehdä joko tykkitornin (linna ja sepän paja) tai ilotulitustornin (linnoitus), ei molempia.',
  cannonTower: 'Ampuu 7 ruudun päähän, myös maan alle. Räjähtää 1,25 ruudun säteellä (osuu myös omiin, osumaruudun ulkopuolella puolella vahingolla), mutta ei osu lentäviin. Kuula räjähtää ensimmäiseen viholliseen, ja kaukana oleva oma muuri voi pysäyttää sen. Sen voi käskeä ampumaan haluttuun kohtaan (G), ja se kaataa puita 3 osumalla.',
  rocketTower: 'Ampuu ilotulitteita 9 ruudun päähän, ja ne räjähtävät 1,8 ruudun säteellä. Osuu vain lentäviin (ilmajoukkoihin ja lentäviin vaunuihin), ei koskaan maajoukkoihin eikä rakennuksiin.',
  shipyard: 'Rakentaa laivoja. Vain Saaristossa: rakenna rantaan niin, että yksi sivu on kokonaan merta vasten. Telakka saa olla osin vedessä, kunhan vähintään yksi ruutu (esimerkiksi kulma) on maalla ja työläiset pääsevät sen viereen maalta. Laivat lähtevät merenpuoleiselta sivulta.',
  wall: 'Estää kaikkien kulun. Vedä hiirellä, niin muurista tulee pitkä.',
  gate: 'Vain omat joukkosi pääsevät läpi. Jätä sille muuriin yhden ruudun aukko.',
};

export const BUILDING_HELP: Record<BuildingKind, string> = mapAware(localizedRecord(BUILDING_HELP_EN, BUILDING_HELP_FI), (text, k) => text + seaExtra(k));

const UPGRADE_NAMES: Record<UpgradeKind, string> = localizedRecord(UPGRADE_NAMES_EN, UPGRADE_NAMES_FI);
export const isUpgrade = (k: ProductKind): k is UpgradeKind => k === 'weapons' || k === 'armor';
export const productName = (k: ProductKind): string =>
  (isUpgrade(k) ? UPGRADE_NAMES[k] : isBuildingUpgrade(k) ? BUILDING_NAMES[k] : cap(KIND_NAMES[k][0]));
export const SPELL_NAMES: Record<SpellKind, string> = localizedRecord(SPELL_NAMES_EN, SPELL_NAMES_FI);

export const FACTION_NAMES: Record<Faction, string> = FACTION_NAMES_COMMON;

const FACTION_HELP_EN: Record<Faction, string> = {
  brute: 'Smash the opponent.',
  noble: 'Outsmart the opponent.',
};
const FACTION_HELP_FI: Record<Faction, string> = {
  brute: 'Murskaa vihollinen.',
  noble: 'Päihitä vastustaja älyllä.',
};
export const FACTION_HELP: Record<Faction, string> = localizedRecord(FACTION_HELP_EN, FACTION_HELP_FI);

export const otherFaction = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');

export const percent = (a: number, b: number): number => (b > 0 ? Math.max(a > 0 ? 1 : 0, Math.round((100 * a) / b)) : 0);
