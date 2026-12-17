// Joukkojen, rakennusten ja tuotteiden nimet ja lyhyet kuvaukset.
import {
  BUILDING_NAMES_EN, BUILDING_NAMES_FI, FACTION_NAMES_COMMON, SPELL_NAMES_EN, SPELL_NAMES_FI,
  UNIT_NAMES_EN, UNIT_NAMES_FI, UPGRADE_NAMES_EN, UPGRADE_NAMES_FI,
  buildingInline, cap, getLang, localizedRecord, requiresBuildingText, tr,
} from '../i18n';
import { isBuildingUpgrade } from '../sim/data';
import type { BuildingKind, Faction, ProductKind, SpellKind, UnitKind, UpgradeKind } from '../sim/types';

export { buildingInline, cap };

export const KIND_NAMES: Record<UnitKind, [one: string, many: string]> = localizedRecord(UNIT_NAMES_EN, UNIT_NAMES_FI);

/** Komentajan nimi sanan "luota" edessä (suomi) tai "from the ..." (englanti). */
export const leaderFrom = (k: UnitKind | undefined): string =>
  getLang() === 'fi'
    ? (k === 'minicommander' ? 'komentajan' : 'kuninkaan')
    : (k === 'minicommander' ? 'commander' : 'king');

const UNIT_HELP_EN: Record<UnitKind, string> = {
  commander: 'If your king dies, you lose.',
  minicommander: 'Units near them obey immediately, even when the king is far away.',
  worker: 'Gathers gold and wood, and builds. Does not fight.',
  scout: 'Fast rider who maps the terrain. Does not fight.',
  messenger: 'Delivers orders to distant units.',
  swordsman: 'Can withstand many hits.',
  spearman: 'Strong against cavalry.',
  archer: 'Shoots from range and can also hit flying units. Low health.',
  cavalry: 'Fast. Strong against archers and unarmed units.',
  catapult: 'Strong against buildings. Splash hits friendly units too. Can fire at ground (A) and clear trees in 3 hits. The stone explodes on the first enemy in its way. Cannot hit adjacent or flying targets.',
  giant: 'Hits multiple targets at once, including allies. Strong against buildings.',
  flyingWagon: 'Bombs ground units and buildings from the air and hits friendly units too. Cannot hit flying units. Can bomb a target spot (A). Only archers, sorcerers, fighters, archer and rocket towers and the castle can hit it.',
  spy: 'Maps the terrain without being recognized by enemies. Does not fight.',
  mole: 'Travels underground beneath units and walls. Surfacing hits nearby allies too.',
  sorcerer: 'Shoots weak energy bolts for free, also at flying units. Uses mana to throw fireballs, mind-control enemy units, forge maps and orders, heal, and turn allies invisible.',
  decoy: 'Looks like a real unit from afar, not up close. Does not fight.',
  fighter: 'Fast aircraft. Its guns hit only flying units (aircraft and flying wagons), never ground units or buildings. Only archers, sorcerers, fighters, archer and rocket towers and the castle can hit it.',
  bomber: 'Drops powder bombs on ground units, buildings (double damage) and machines below, hitting friendly units too. Cannot hit flying units. Can bomb a target spot (A). Only archers, sorcerers, fighters, archer and rocket towers and the castle can hit it.',
  airTransport: 'Unarmed. Carries 10 units (a giant takes 2) over rivers, walls and water. To board, select units and right-click the transport; to unload, press Unload (T) and click the map. Loads and unloads on any walkable ground. If it is destroyed, everyone aboard dies. Only archers, sorcerers, fighters, archer and rocket towers and the castle can hit it.',
  transportShip: 'Carries 10 units (a giant takes 2) between islands. Loads and unloads at the shore. Unarmed. If it sinks, everyone aboard dies.',
  fighterShip: 'Fast and cheap warship that hunts transport ships (×1.75 damage) and rowboats. Fires only at ships.',
  antiAirShip: 'Double damage to flying units, normal damage to small ships and weak damage (×0.4) to transport ships, battleships and flagships.',
  battleship: 'Beats other ships one on one. The only ship that fires at the shore: units and buildings (double damage to buildings). The catapult outranges it.',
  flagship: 'A floating commander: ships and units within 8 tiles obey immediately, and messengers carry orders through it. Your ships within 6 tiles deal 10 % more damage. One per player.',
  fireShip: 'Sails among enemy ships and explodes once (130 damage in radius 2), hurting friendly ships too. If it is sunk first, it does not explode.',
  submarine: 'Does not attack. Maps the sea like a scout with twice the scout\'s view. Enemies can see and hit it only within 2 tiles of a shore. Its map reaches you when it returns to your shipyard.',
};

const UNIT_HELP_FI: Record<UnitKind, string> = {
  commander: 'Jos kuningas kuolee, häviät.',
  minicommander: 'Joukot hänen lähellään tottelevat heti, vaikka kuningas olisi kaukana.',
  worker: 'Hakee kultaa ja puuta ja rakentaa. Ei taistele.',
  scout: 'Nopea ratsastaja, joka piirtää karttaa. Ei taistele.',
  messenger: 'Vie käskyn kaukaiselle joukolle.',
  swordsman: 'Kestää paljon iskuja.',
  spearman: 'Vahva ratsuväkeä vastaan.',
  archer: 'Ampuu kaukaa ja osuu myös lentäviin. Kestää vähän.',
  cavalry: 'Nopea. Vahva jousimiehiä ja aseettomia vastaan.',
  catapult: 'Vahva rakennuksia vastaan. Räjähdys osuu myös omiin. Voi ampua haluttuun kohtaan (A) ja raivata puita 3 osumalla. Kivi räjähtää ensimmäiseen eteen tulevaan viholliseen. Ei osu aivan viereen eikä lentäviin.',
  giant: 'Osuu moneen kerralla, myös omiin. Vahva rakennuksia vastaan.',
  flyingWagon: 'Pommittaa ilmasta maajoukkoja ja rakennuksia ja osuu myös omiin. Ei osu lentäviin. Voi pommittaa haluttua kohtaa (A). Siihen osuvat vain jousimiehet, velhot, hävittäjät, jousi- ja ilotulitustornit sekä linna.',
  spy: 'Piirtää karttaa, eikä vihollinen tunnista häntä. Ei taistele.',
  mole: 'Kulkee maan alla joukkojen ja muurien ali. Pintaan nousu osuu myös omiin.',
  sorcerer: 'Ampuu heikkoja energiaiskuja ilman manaa, myös lentäviin. Manalla se heittää tulipalloja, ottaa vihollisen joukkoja hallintaan, väärentää karttoja ja käskyjä, parantaa ja tekee omista näkymättömiä.',
  decoy: 'Näyttää kaukaa oikealta joukolta, läheltä ei. Ei taistele.',
  fighter: 'Nopea lentokone. Sen tykit osuvat vain lentäviin (ilmajoukkoihin ja lentäviin vaunuihin), eivät maajoukkoihin eivätkä rakennuksiin. Siihen osuvat vain jousimiehet, velhot, hävittäjät, jousi- ja ilotulitustornit sekä linna.',
  bomber: 'Pudottaa ruutipommeja alla oleviin maajoukkoihin, rakennuksiin (kaksinkertainen vahinko) ja koneisiin, myös omiin. Ei osu lentäviin. Voi pommittaa haluttua kohtaa (A). Siihen osuvat vain jousimiehet, velhot, hävittäjät, jousi- ja ilotulitustornit sekä linna.',
  airTransport: 'Aseeton. Kuljettaa 10 joukkoa (jätti vie 2 paikkaa) jokien, muurien ja veden yli. Kyytiin: valitse joukot ja klikkaa kuljetusta oikealla. Maihin: paina Pura (T) ja klikkaa karttaa. Lastaa ja purkaa missä tahansa kuljettavassa maastossa. Jos se tuhoutuu, kaikki kyydissä olevat kuolevat. Siihen osuvat vain jousimiehet, velhot, hävittäjät, jousi- ja ilotulitustornit sekä linna.',
  transportShip: 'Kuljettaa 10 joukkoa (jätti vie 2 paikkaa) saarelta toiselle. Lastaa ja purkaa rannassa. Ei ammu. Jos se uppoaa, kaikki kyydissä olevat kuolevat.',
  fighterShip: 'Nopea ja halpa sotalaiva, joka jahtaa kuljetuslaivoja (vahinko × 1,75) ja soutuveneitä. Ampuu vain laivoihin.',
  antiAirShip: 'Kaksinkertainen vahinko lentäviin, normaali pieniin laivoihin ja heikko (× 0,4) kuljetus-, taistelu- ja lippulaivoihin.',
  battleship: 'Voittaa muut laivat yksi vastaan yksi. Ainoa laiva, joka ampuu rannalle: joukkoihin ja rakennuksiin (rakennuksiin kaksinkertainen vahinko). Katapultti yltää kauemmas.',
  flagship: 'Kelluva komentaja: laivat ja joukot 8 ruudun sisällä tottelevat heti, ja lähetit kulkevat sen kautta. Omat laivat 6 ruudun sisällä tekevät 10 % enemmän vahinkoa. Yksi pelaajaa kohti.',
  fireShip: 'Purjehtii vihollislaivojen keskelle ja räjähtää kerran (130 vahinkoa 2 ruudun säteellä), myös omiin. Jos se upotetaan ensin, se ei räjähdä.',
  submarine: 'Ei hyökkää. Piirtää merta kuten scout ja näkee kaksi kertaa niin suuren alueen. Vihollinen näkee sen ja osuu siihen vain 2 ruudun päässä rannasta. Piirros tulee perille, kun se palaa omalle telakalle.',
};

/** Vahvuudet yhdellä lyhyellä rivillä. */
export const UNIT_HELP: Record<UnitKind, string> = localizedRecord(UNIT_HELP_EN, UNIT_HELP_FI);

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
  archerTower: 'Automatically shoots 7 tiles away, at ground and flying units. Upgrade it into either a cannon tower (castle) or a rocket tower (fortress), not both.',
  cannonTower: 'Fires 7 tiles away, including underground targets. Explodes in a 2-tile radius (hits allies too), but cannot hit flying units. The ball explodes on the first enemy in its way, and a distant wall of yours can stop it.',
  rocketTower: 'Fireworks tower: fires rockets 9 tiles away that burst in a 1.8-tile radius. Hits only flying units (aircraft and flying wagons), never ground units or buildings.',
  shipyard: 'Builds ships. Archipelago only: build it on land with one full side against the sea. Ships leave from that side.',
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
  archerTower: 'Ampuu itse 7 ruudun päähän sekä maajoukkoja että lentäviä. Siitä voi tehdä joko tykkitornin (linna) tai ilotulitustornin (linnoitus), ei molempia.',
  cannonTower: 'Ampuu 7 ruudun päähän, myös maan alle. Räjähtää 2 ruudun säteellä (osuu myös omiin), mutta ei lentäviin. Kuula räjähtää ensimmäiseen viholliseen, ja kaukana oleva oma muuri voi pysäyttää sen.',
  rocketTower: 'Ampuu ilotulitteita 9 ruudun päähän, ja ne räjähtävät 1,8 ruudun säteellä. Osuu vain lentäviin (ilmajoukkoihin ja lentäviin vaunuihin), ei koskaan maajoukkoihin eikä rakennuksiin.',
  shipyard: 'Rakentaa laivoja. Vain Saaristossa: rakenna maalle niin, että yksi sivu on kokonaan merta vasten. Laivat lähtevät siltä sivulta.',
  wall: 'Estää kaikkien kulun. Vedä hiirellä, niin muurista tulee pitkä.',
  gate: 'Vain omat joukkosi pääsevät läpi. Jätä sille muuriin yhden ruudun aukko.',
};

export const BUILDING_HELP: Record<BuildingKind, string> = localizedRecord(BUILDING_HELP_EN, BUILDING_HELP_FI);

const UPGRADE_NAMES: Record<UpgradeKind, string> = localizedRecord(UPGRADE_NAMES_EN, UPGRADE_NAMES_FI);
export const isUpgrade = (k: ProductKind): k is UpgradeKind => k === 'weapons' || k === 'armor';
export const productName = (k: ProductKind): string =>
  (isUpgrade(k) ? UPGRADE_NAMES[k] : isBuildingUpgrade(k) ? BUILDING_NAMES[k] : cap(KIND_NAMES[k][0]));
export const productHelp = (k: ProductKind): string =>
  (k === 'weapons' ? tr('Each level increases soldier damage by 10%.', 'Jokainen taso lisää sotilaiden vahinkoa 10\u00a0%.')
    : k === 'armor' ? tr('Each level adds 1.5 armor to soldiers.', 'Jokainen taso lisää sotilaille 1,5 panssaria.')
    : k === 'cannonTower' || k === 'rocketTower' ? `${BUILDING_HELP[k]} ${tr('The tower does not fire while upgrading.', 'Torni ei ammu päivityksen aikana.')}`
    : k === 'fortress' ? `${BUILDING_HELP.fortress} ${tr('Training is paused while upgrading.', 'Koulutus ei toimi päivityksen aikana.')}`
    : k === 'castle' ? `${BUILDING_HELP.castle} ${tr('Training is paused while upgrading.', 'Koulutus ei toimi päivityksen aikana.')}`
    : UNIT_HELP[k]);

export const SPELL_NAMES: Record<SpellKind, string> = localizedRecord(SPELL_NAMES_EN, SPELL_NAMES_FI);

export const FACTION_NAMES: Record<Faction, string> = FACTION_NAMES_COMMON;

const FACTION_HELP_EN: Record<Faction, string> = {
  brute: 'Strong and expensive units. Special units: giant and flying wagon.',
  noble: 'Cheap and weaker units. Special units: spy and M.O.L.E.',
};
const FACTION_HELP_FI: Record<Faction, string> = {
  brute: 'Voimakkaat ja kalliit joukot. Erikoisjoukot: jätti ja lentävä vaunu.',
  noble: 'Halvat ja heikommat joukot. Erikoisjoukot: vakooja ja M.O.L.E.',
};
export const FACTION_HELP: Record<Faction, string> = localizedRecord(FACTION_HELP_EN, FACTION_HELP_FI);

export const otherFaction = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');

export const percent = (a: number, b: number): number => (b > 0 ? Math.max(a > 0 ? 1 : 0, Math.round((100 * a) / b)) : 0);
