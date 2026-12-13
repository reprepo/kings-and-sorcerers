// Joukkojen, rakennusten ja tuotteiden nimet ja lyhyet kuvaukset.
import { isBuildingUpgrade } from '../sim/data';
import type { BuildingKind, Faction, ProductKind, SpellKind, UnitKind, UpgradeKind } from '../sim/types';

export const KIND_NAMES: Record<UnitKind, [one: string, many: string]> = {
  commander: ['kuningas', 'kuningasta'],
  minicommander: ['minikomentaja', 'minikomentajaa'],
  worker: ['työläinen', 'työläistä'],
  scout: ['scout', 'scoutia'],
  messenger: ['lähetti', 'lähettiä'],
  swordsman: ['miekkamies', 'miekkamiestä'],
  spearman: ['keihäsmies', 'keihäsmiestä'],
  archer: ['jousimies', 'jousimiestä'],
  cavalry: ['ratsumies', 'ratsumiestä'],
  catapult: ['katapultti', 'katapulttia'],
  giant: ['jätti', 'jättiä'],
  flyingWagon: ['flying wagon', 'flying wagonia'],
  spy: ['vakooja', 'vakoojaa'],
  mole: ['M.O.L.E', 'M.O.L.E:a'],
  sorcerer: ['sorcerer', 'sorcereria'],
  decoy: ['valejoukko', 'valejoukkoa'],
};
/** Komentajan nimi sanan "luota" edessä. */
export const leaderFrom = (k: UnitKind | undefined): string => (k === 'minicommander' ? 'minikomentajan' : 'kuninkaan');
/** Vahvuudet yhdellä lyhyellä rivillä. */
export const UNIT_HELP: Record<UnitKind, string> = {
  commander: 'Jos kuningas kuolee, häviät.',
  minicommander: 'Joukot hänen lähellään tottelevat heti, vaikka kuningas olisi kaukana.',
  worker: 'Hakee kultaa ja puuta ja rakentaa. Ei taistele.',
  scout: 'Nopea ratsastaja, joka piirtää karttaa. Ei taistele.',
  messenger: 'Vie käskyn kaukaiselle joukolle.',
  swordsman: 'Kestää paljon iskuja.',
  spearman: 'Vahva ratsuväkeä vastaan.',
  archer: 'Ampuu kaukaa ja osuu myös lentäviin. Kestää vähän.',
  cavalry: 'Nopea. Vahva jousimiehiä ja aseettomia vastaan.',
  catapult: 'Vahva rakennuksia vastaan. Räjähdys osuu myös omiin. Voi ampua haluttuun kohtaan (A) ja raivata puita 3 osumalla. Ei osu aivan viereen eikä lentäviin.',
  giant: 'Osuu moneen kerralla, myös omiin. Vahva rakennuksia vastaan.',
  flyingWagon: 'Pommittaa ilmasta ja osuu myös omiin. Voi pommittaa haluttua kohtaa (A). Siihen osuvat vain nuolet.',
  spy: 'Piirtää karttaa, eikä vihollinen tunnista häntä. Ei taistele.',
  mole: 'Kulkee maan alla joukkojen ja muurien ali. Pintaan nousu osuu myös omiin.',
  sorcerer: 'Heittää tulipalloja, ottaa vihollisen joukkoja hallintaan, väärentää karttoja ja käskyjä sekä tekee omista näkymättömiä. Ei taistele muuten.',
  decoy: 'Näyttää kaukaa oikealta joukolta, läheltä ei. Ei taistele.',
};

export const BUILDING_NAMES: Record<BuildingKind, string> = {
  main: 'Town hall', fortress: 'Fortress', castle: 'Castle', barracks: 'Parakit', farm: 'Maatila', lumberMill: 'Lumber mill', blacksmith: 'Blacksmith', workshop: 'Workshop', manaFountain: 'Mana fountain',
  futuristicTech: 'Futuristic tech', scoutTower: 'Scout tower', archerTower: 'Archer tower', cannonTower: 'Cannon tower', wall: 'Muuri', gate: 'Portti',
};
/** Sanan "vaatii" jälkeen tuleva muoto. */
const NEEDED: Record<BuildingKind, string> = {
  main: 'town hallin', fortress: 'fortressin', castle: 'castlen', barracks: 'parakit', farm: 'maatilan', lumberMill: 'lumber millin', blacksmith: 'blacksmithin', workshop: 'workshopin', manaFountain: 'mana fountainin',
  futuristicTech: 'futuristic techin', scoutTower: 'scout towerin', archerTower: 'archer towerin', cannonTower: 'cannon towerin', wall: 'muurin', gate: 'portin',
};
export const requiresText = (b: BuildingKind): string => `Vaatii ${NEEDED[b]}`;

export const BUILDING_HELP: Record<BuildingKind, string> = {
  main: 'Tuo 10 ruokaa ja kouluttaa työläisiä. Kulta ja puu tuodaan tänne. Voidaan päivittää fortressiksi.',
  fortress: 'Vahvempi päärakennus ja laajempi näkökenttä. Avaa blacksmithin, mana fountainin, archer towerin ja portin. Voidaan päivittää castleksi.',
  castle: 'Vahvin päärakennus, laajin näkökenttä ja ampuu nuolia 8 ruudun päähän. Avaa workshopin, cannon towerin ja 3. tason kehitykset.',
  barracks: 'Kouluttaa sotilaita ja scouteja.',
  farm: 'Tuo 8 ruokaa.',
  lumberMill: 'Myös tänne voi tuoda puuta. Rakenna se metsän viereen.',
  blacksmith: 'Parantaa kaikkien sotilaiden aseita ja haarniskoja.',
  workshop: 'Rakentaa katapultteja, muita koneita ja valejoukkoja.',
  manaFountain: 'Kouluttaa sorcererin. Sorcererin mana palautuu nopeasti sen lähellä.',
  futuristicTech: 'Radiokeskus: näyttää kaikki omat joukot reaaliajassa ja vie käskyt perille heti ilman lähettejä.',
  scoutTower: 'Näkee 14 ruudun päähän. Ei ammu.',
  archerTower: 'Ampuu itse 7 ruudun päähän, myös lentäviä. Siitä voi tehdä cannon towerin.',
  cannonTower: 'Ampuu 7 ruudun päähän, myös maan alle. Räjähtää 2 ruudun säteellä (osuu myös omiin), mutta ei lentäviin.',
  wall: 'Estää kaikkien kulun. Vedä hiirellä, niin muurista tulee pitkä.',
  gate: 'Vain omat joukkosi pääsevät läpi. Jätä sille muuriin yhden ruudun aukko.',
};

const UPGRADE_NAMES: Record<UpgradeKind, string> = { weapons: 'Aseet', armor: 'Haarniskat' };
export const isUpgrade = (k: ProductKind): k is UpgradeKind => k === 'weapons' || k === 'armor';
export const productName = (k: ProductKind): string =>
  (isUpgrade(k) ? UPGRADE_NAMES[k] : isBuildingUpgrade(k) ? BUILDING_NAMES[k] : cap(KIND_NAMES[k][0]));
export const productHelp = (k: ProductKind): string =>
  (k === 'weapons' ? 'Jokainen taso lisää sotilaiden vahinkoa 10\u00a0%.' : k === 'armor' ? 'Jokainen taso lisää sotilaille 1,5 panssaria.'
    : k === 'cannonTower' ? `${BUILDING_HELP.cannonTower} Torni ei ammu päivityksen aikana.`
    : k === 'fortress' ? `${BUILDING_HELP.fortress} Koulutus ei toimi päivityksen aikana.`
    : k === 'castle' ? `${BUILDING_HELP.castle} Koulutus ei toimi päivityksen aikana.`
    : UNIT_HELP[k]);

export const SPELL_NAMES: Record<SpellKind, string> = { mindControl: 'Mind control', veil: 'Heikko näkymättömyys', cloak: 'Vahva näkymättömyys', fireball: 'Tulipallo' };

export const FACTION_NAMES: Record<Faction, string> = { brute: 'Brute', noble: 'Noble' };
export const otherFaction = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const percent = (a: number, b: number): number => (b > 0 ? Math.max(a > 0 ? 1 : 0, Math.round((100 * a) / b)) : 0);
