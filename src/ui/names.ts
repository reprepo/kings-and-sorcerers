// Joukkojen, rakennusten ja tuotteiden nimet sekä rakennusten ja joukkojen lyhyet kuvaukset.
import {
  BUILDING_NAMES_EN, BUILDING_NAMES_FI, FACTION_NAMES_COMMON, SPELL_NAMES_EN, SPELL_NAMES_FI,
  UNIT_NAMES_EN, UNIT_NAMES_FI, UPGRADE_NAMES_EN, UPGRADE_NAMES_FI,
  buildingInline, cap, getLang, localizedRecord, requiresBuildingText, requiresResearchText, researchName, tr,
} from '../i18n';
import { isBuildingUpgrade, isResearch, isUpgrade, unlockedBy } from '../sim/data';
import type { BuildingKind, Faction, MapKind, ProductKind, ResearchKind, SpellKind, TrainableKind, UnitKind, UpgradeKind } from '../sim/types';

export { buildingInline, cap, requiresResearchText };

export const KIND_NAMES: Record<UnitKind, [one: string, many: string]> = localizedRecord(UNIT_NAMES_EN, UNIT_NAMES_FI);

/** Komentajan nimi sanan "luota" edessä (suomi) tai "from the ..." (englanti). */
export const leaderFrom = (k: UnitKind | undefined): string =>
  getLang() === 'fi'
    ? (k === 'minicommander' ? 'komentajan' : k === 'flagship' ? 'lippulaivan' : 'kuninkaan')
    : (k === 'minicommander' ? 'commander' : k === 'flagship' ? 'flagship' : 'king');

/** Ottelun karttatyyppi ohjeteksteille: Mantereella ohjeet eivät puhu laivoista. Match asettaa sen ennen paneelien luontia. */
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

export const requiresText = (...b: BuildingKind[]): string => requiresBuildingText(b);

const BUILDING_HELP_EN: Record<BuildingKind, string> = {
  main: 'Provides 10 food and trains workers. Gold and wood are delivered here. Can be upgraded to a fortress.',
  fortress: 'Stronger main building with wider sight. Unlocks the blacksmith, archer tower, rocket tower upgrade and gate, with a blacksmith the stable, magical sanctum and tower of knowledge, and with a lumber mill and blacksmith the air complex. Can be upgraded to a castle.',
  castle: 'Strongest main building with the widest sight, firing arrows up to 8 tiles away. Unlocks the workshop, cannon tower, and level 3 upgrades.',
  barracks: 'Trains troops.',
  farm: 'Provides 8 food.',
  lumberMill: 'Wood can also be delivered here. Build it next to a forest. Improves the bows and arrows of archers, centaurs and skeleton archers.',
  blacksmith: 'Improves weapons, armor and catapults.',
  stable: 'Trains cavalry and centaurs.',
  workshop: 'Builds war machines and decoys.',
  airComplex: 'Builds aircraft.',
  manaFountain: "Trains sorcerers and your faction's own mage. Mana regenerates rapidly nearby.",
  futuristicTech: 'Radio hub: See your units in real time, and orders arrive instantly.',
  scoutTower: 'Sees 14 tiles away. Does not attack.',
  archerTower: 'Shoots ground and flying units. Can be upgraded to a cannon tower or rocket tower.',
  cannonTower: 'Fires 7 tiles away, including underground targets. Explodes in a 1.25-tile radius (hits allies too) at half damage outside the tile it hits, but cannot hit flying units. The ball explodes on the first enemy in its way, and a distant wall of yours can stop it. Can be ordered to fire at a chosen spot (G) and fells trees in 3 hits.',
  rocketTower: 'Fireworks tower: fires rockets 9 tiles away that burst in a 1.8-tile radius. Hits only flying units (aircraft, griffins and pigeons), never ground units or buildings.',
  shipyard: 'Builds ships.',
  knowledgeTower: 'Research here unlocks stronger troops. Finished research is kept even if the tower falls.',
  wall: 'Blocks the way. Drag with the mouse for a long wall.',
  gate: 'Only your own units can pass through. Goes in a 1-tile gap in the wall, or where its builders have not started yet.',
};

const BUILDING_HELP_FI: Record<BuildingKind, string> = {
  main: 'Tuo 10 ruokaa ja kouluttaa työläisiä. Kulta ja puu tuodaan tänne. Voidaan päivittää linnoitukseksi.',
  fortress: 'Vahvempi päärakennus ja laajempi näkökenttä. Avaa sepän pajan, jousitornin, ilotulitustornin ja portin, sepän kanssa tallin, taian pyhäkön ja viisaiden tornin sekä sahan ja sepän kanssa ilmakeskuksen. Voidaan päivittää linnaksi.',
  castle: 'Vahvin päärakennus, laajin näkökenttä ja ampuu nuolia 8 ruudun päähän. Avaa työpajan, tykkitornin ja 3. tason kehitykset.',
  barracks: 'Kouluttaa joukkoja.',
  farm: 'Tuo 8 ruokaa.',
  lumberMill: 'Myös tänne voi tuoda puuta. Rakenna se metsän viereen. Parantaa jousimiesten, kentaurien ja luurankojousimiesten jousia ja nuolia.',
  blacksmith: 'Parantaa aseita, haarniskoja ja katapultteja.',
  stable: 'Kouluttaa ratsuväkeä ja kentaureja.',
  workshop: 'Rakentaa sotakoneita ja valejoukkoja.',
  airComplex: 'Rakentaa ilmajoukkoja.',
  manaFountain: 'Kouluttaa velhoja ja puolesi oman loitsijan. Mana palautuu nopeasti lähellä.',
  futuristicTech: 'Radiokeskus: Näet joukkosi reaaliajassa, ja käskyt menevät perille heti.',
  scoutTower: 'Näkee 14 ruudun päähän. Ei ammu.',
  archerTower: 'Ampuu maajoukkoja ja lentäviä. Voidaan päivittää tykki- tai ilotulitustorniksi.',
  cannonTower: 'Ampuu 7 ruudun päähän, myös maan alle. Räjähtää 1,25 ruudun säteellä (osuu myös omiin, osumaruudun ulkopuolella puolella vahingolla), mutta ei osu lentäviin. Kuula räjähtää ensimmäiseen viholliseen, ja kaukana oleva oma muuri voi pysäyttää sen. Sen voi käskeä ampumaan haluttuun kohtaan (G), ja se kaataa puita 3 osumalla.',
  rocketTower: 'Ampuu ilotulitteita 9 ruudun päähän, ja ne räjähtävät 1,8 ruudun säteellä. Osuu vain lentäviin (ilmajoukkoihin, griippeihin ja kyyhkyihin), ei koskaan maajoukkoihin eikä rakennuksiin.',
  shipyard: 'Rakentaa laivoja.',
  knowledgeTower: 'Täällä kehitetään taitoja, jotka avaavat uusia joukkoja. Valmis kehitys säilyy, vaikka torni tuhoutuisi.',
  wall: 'Estää kulun. Vedä hiirellä pitkä muuri.',
  gate: 'Vain omat joukkosi pääsevät läpi. Tulee muurin yhden ruudun aukkoon tai kohtaan, jota muurin rakentajat eivät ole vielä aloittaneet.',
};

export const BUILDING_HELP: Record<BuildingKind, string> = mapAware(localizedRecord(BUILDING_HELP_EN, BUILDING_HELP_FI), (text, k) => text + seaExtra(k));

/** Rakennusvalikon selitykselle on aina varattu kaksi riviä (tests/ui-shop.test.ts), joten pitkistä ohjeista on siellä lyhyempi muoto. */
const BUILD_HELP_EN: Partial<Record<BuildingKind, string>> = {
  main: 'Trains workers, provides 10 food, and takes in gold and wood. Can be upgraded to a fortress.',
  lumberMill: 'Takes in wood, so build it next to a forest. Improves bows and arrows.',
  manaFountain: "Trains sorcerers and your faction's own mage. Mana regenerates fast nearby.",
  futuristicTech: 'See your units in real time, and orders arrive instantly.',
  archerTower: 'Shoots ground and flying units. Upgrades to a cannon or rocket tower.',
  knowledgeTower: 'Research unlocks stronger troops and is kept even if the tower falls.',
  gate: 'Only your own units can pass. Goes in a 1-tile gap or an unbuilt spot in a wall.',
};
const BUILD_HELP_FI: Partial<Record<BuildingKind, string>> = {
  main: 'Tuo 10 ruokaa ja kouluttaa työläisiä. Kulta ja puu tuodaan tänne. Päivittyy linnoitukseksi.',
  lumberMill: 'Tänne voi tuoda puuta, joten rakenna se metsän viereen. Parantaa jousia ja nuolia.',
  futuristicTech: 'Näet joukkosi reaaliajassa, ja käskyt menevät perille heti.',
  knowledgeTower: 'Kehitykset avaavat uusia joukkoja ja säilyvät, vaikka torni tuhoutuisi.',
  gate: 'Vain omat pääsevät läpi. Tulee muurin 1 ruudun aukkoon tai aloittamattomaan kohtaan.',
};
export const buildHelp = (k: BuildingKind): string => tr(BUILD_HELP_EN[k] ?? BUILDING_HELP_EN[k], BUILD_HELP_FI[k] ?? BUILDING_HELP_FI[k]);

/** Joukkojen lyhyet kuvaukset koulutusvalikkoon, kun osoitat joukkoa. */
const UNIT_HELP_EN: Record<TrainableKind, string> = {
  worker: 'Gathers gold and wood, builds, and attacks with an axe on order.',
  messenger: 'Delivers orders to distant units.',
  minicommander: 'Nearby units obey immediately.',
  swordsman: 'Tough melee fighter.',
  spearman: 'Weak melee fighter, strong against cavalry.',
  archer: 'Shoots ground and flying units from range.',
  cavalry: 'Fast. Strong against archers.',
  scout: 'Fast rider who maps the terrain.',
  giant: 'Hits many at once, strong against buildings.',
  spy: 'Maps the terrain unnoticed. Stabs on order, which reveals it.',
  catapult: 'Fires from long range. Strong against buildings.',
  mole: 'Travels underground beneath units and walls.',
  decoy: 'Fools the enemy by looking like a real unit from afar.',
  sorcerer: 'Skilled spellcaster and forger.',
  fighter: 'Fast nightmare for everything that flies.',
  bomber: 'Bombs ground units and buildings.',
  airTransport: 'Carries units by air. Crashing on land only hurts and stuns them.',
  flyingWagon: 'Slow and tough bomber.',
  transportShip: 'Carries units across the sea. Weak gun for the shore.',
  fighterShip: 'Fast warship for small threats. Short reach on land.',
  antiAirShip: 'Strong against flying units, weak against big ships and land.',
  battleship: 'Slow and tough. Fires farther inland than smaller ships.',
  flagship: "Commander's ship, very long range. The fleet keeps its slow pace.",
  fireShip: 'Explodes among enemy ships, or at the shore when ordered.',
  submarine: 'Maps the terrain hidden underwater. Visible only near the shore.',
  scoutPlane: 'Unarmed flyer who maps the terrain from above and brings the map home.',
  scoutShip: 'Fast unarmed ship. Maps seas and shores, reports at a shipyard.',
  shieldBearer: 'Shields units behind it from arrows and stuns attackers.',
  centaur: 'Shoots while running. Fragile.',
  powderCart: 'Blows up walls, or waits disguised as a trap.',
  minelayer: 'Lays mines and clears enemy mines. Unarmed.',
  pigeon: 'Lives here and flies your orders straight to distant units.',
  griffinRider: 'Dives on weak targets and hunts pigeons.',
  weatherMage: 'Changes the weather and the terrain.',
  necromancer: 'Raises the fallen as skeletons.',
  apprentice: 'Cheap trickster who captures messengers.',
};
const UNIT_HELP_FI: Record<TrainableKind, string> = {
  worker: 'Kerää kultaa ja puuta, rakentaa ja hyökkää käskystä kirveellä.',
  messenger: 'Vie käskyjä kaukaisille joukoille.',
  minicommander: 'Lähellä olevat joukot tottelevat heti.',
  swordsman: 'Kestävä lähitaistelija.',
  spearman: 'Heikko lähitaistelija, vahva ratsuväkeä vastaan.',
  archer: 'Ampuu kaukaa maajoukkoja ja lentäviä.',
  cavalry: 'Nopea. Vahva jousimiehiä vastaan.',
  scout: 'Nopea ratsastaja, joka piirtää karttaa.',
  giant: 'Osuu moneen kerralla, vahva rakennuksia vastaan.',
  spy: 'Piirtää karttaa huomaamatta. Iskee käskystä, mutta paljastuu silloin.',
  catapult: 'Ampuu kauas. Vahva rakennuksia vastaan.',
  mole: 'Kulkee maan alla joukkojen ja muurien ali.',
  decoy: 'Huijaa vihollista näyttäen kaukaa oikealta joukolta.',
  sorcerer: 'Taitava loitsija, joka osaa väärentää.',
  fighter: 'Nopea kaikkien lentävien painajainen.',
  bomber: 'Pommittaa maajoukkoja ja rakennuksia.',
  airTransport: 'Kuljettaa joukkoja. Maahan pudotessa kyytiläiset vain haavoittuvat.',
  flyingWagon: 'Hidas ja kestävä pommittaja.',
  transportShip: 'Kuljettaa joukkoja meren yli. Heikko tykki yltää vain rantaan.',
  fighterShip: 'Nopea sotalaiva pikku-uhkien torjuntaan. Yltää maalle vain lähelle.',
  antiAirShip: 'Vahva lentäviä, heikko isoja laivoja ja maakohteita vastaan.',
  battleship: 'Hidas ja kestävä. Ampuu maalle pienempiä laivoja kauemmas.',
  flagship: 'Komentajan laiva, pitkä kantama. Laivasto kulkee sen hidasta vauhtia.',
  fireShip: 'Räjähtää vihollislaivojen keskellä tai käskystä rannassa.',
  submarine: 'Piirtää karttaa piilossa veden alla. Näkyy vain rannan lähellä.',
  scoutPlane: 'Aseeton lentäjä, joka piirtää karttaa ilmasta ja tuo sen kotiin.',
  scoutShip: 'Nopea ja aseeton. Piirtää meret ja rannat, tuo kartan telakalle.',
  shieldBearer: 'Suojaa takana olevia nuolilta ja tainnuttaa lyöjiä.',
  centaur: 'Ampuu juostessaan. Hauras.',
  powderCart: 'Räjäyttää muureja tai väijyy naamioituna ansana.',
  minelayer: 'Laskee miinoja ja raivaa vihollisen miinoja. Aseeton.',
  pigeon: 'Asuu täällä ja lentää käskysi suoraan kaukaisille joukoille.',
  griffinRider: 'Syöksyy heikkojen kimppuun ja metsästää kyyhkyjä.',
  weatherMage: 'Muuttaa säätä ja maastoa.',
  necromancer: 'Nostaa kaatuneista luurankoja.',
  apprentice: 'Halpa huijari, joka kaappaa viestintuojia.',
};
export const UNIT_HELP: Record<TrainableKind, string> = localizedRecord(UNIT_HELP_EN, UNIT_HELP_FI);

const UPGRADE_NAMES: Record<UpgradeKind, string> = localizedRecord(UPGRADE_NAMES_EN, UPGRADE_NAMES_FI);
export const productName = (k: ProductKind): string =>
  (isUpgrade(k) ? UPGRADE_NAMES[k] : isResearch(k) ? researchName(k) : isBuildingUpgrade(k) ? BUILDING_NAMES[k] : cap(KIND_NAMES[k][0]));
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

/** Puolten todelliset erot (data.ts FACTIONS). */
export const FACTION_TRAITS: Record<Faction, string> = localizedRecord(
  { brute: 'Tougher, stronger units that cost more and train more slowly.', noble: 'Cheaper units that train faster.' },
  { brute: 'Kestävämmät ja vahvemmat joukot, jotka maksavat enemmän ja valmistuvat hitaammin.', noble: 'Halvemmat ja nopeammin valmistuvat joukot.' },
);

type UpgradeWare = 'fortress' | 'castle' | 'cannonTower' | 'rocketTower' | UpgradeKind;
/** Päivitysten ja kehitysten lyhyet kuvaukset rakennuspaneeliin. */
export const UPGRADE_HELP: Record<UpgradeWare, string> = mapAware(localizedRecord<UpgradeWare, string>(
  {
    fortress: 'Sees farther. Unlocks the blacksmith, archer tower and gate, and with a blacksmith the stable, magical sanctum and tower of knowledge.',
    castle: 'Shoots arrows 8 tiles away. Unlocks the workshop, cannon tower and level 3 upgrades.',
    cannonTower: 'Explosive shots against ground units. Cannot hit flying units.',
    rocketTower: 'Hits only flying units, 9 tiles away.',
    weapons: 'Soldiers deal 10% more damage per level.',
    armor: 'Soldiers gain 1.5 armor per level.',
    siege: 'Catapults deal 15% more damage per level, on top of weapon levels.',
    bows: 'Archers, centaurs and skeleton archers shoot half a tile farther per level.',
    arrows: 'Archers, centaurs and skeleton archers deal 10% more damage per level, on top of weapon levels.',
  },
  {
    fortress: 'Näkee kauemmas. Avaa sepän pajan, jousitornin ja portin, ja sepän pajan kanssa tallin, taian pyhäkön ja viisaiden tornin.',
    castle: 'Ampuu nuolia 8 ruudun päähän. Avaa työpajan, tykkitornin ja 3. tason kehitykset.',
    cannonTower: 'Räjähtävä ammus maajoukkoja vastaan. Ei osu lentäviin.',
    rocketTower: 'Osuu vain lentäviin, 9 ruudun päähän.',
    weapons: 'Sotilaiden vahinko kasvaa 10 % tasoa kohti.',
    armor: 'Sotilaiden panssari kasvaa 1,5 tasoa kohti.',
    siege: 'Katapulttien vahinko kasvaa 15 % tasoa kohti, aseiden tasojen lisäksi.',
    bows: 'Jousimiehet, kentaurit ja luurankojousimiehet ampuvat puoli ruutua kauemmas tasoa kohti.',
    arrows: 'Jousimiesten, kentaurien ja luurankojousimiesten vahinko kasvaa 10 % tasoa kohti, aseiden tasojen lisäksi.',
  },
), (text, k) => text + seaExtra(k as BuildingKind));

/** Puolten järjestys kaikissa valinnoissa: uusi ottelu, verkkopeli ja tutoriaali. */
export const FACTION_ORDER: readonly Faction[] = ['brute', 'noble'];

export const percent = (a: number, b: number): number => (b > 0 ? Math.max(a > 0 ? 1 : 0, Math.round((100 * a) / b)) : 0);
/** Suuri luku ryhmiteltynä: 2 000 tai 2,000. Väli on sitova, jotta luku ei katkea riville. */
export const grouped = (n: number, fi: boolean): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, fi ? '\u00a0' : ',');
/** Mitä kehitys avaa tällä puolella ja ottelun kartalla, esimerkiksi "Avaa: pommittaja, lentävä vaunu." */
export const researchHelp = (k: ResearchKind, faction: Faction): string =>
  `${tr('Unlocks', 'Avaa')}: ${unlockedBy(k, faction, helpMap).map((u) => KIND_NAMES[u][0]).join(', ')}.`;
