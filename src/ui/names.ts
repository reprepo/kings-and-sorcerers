// Joukkojen, rakennusten ja tuotteiden nimet ja lyhyet kuvaukset.
import {
  BUILDING_NAMES_EN, BUILDING_NAMES_FI, FACTION_NAMES_COMMON, SPELL_NAMES_EN, SPELL_NAMES_FI,
  UNIT_NAMES_EN, UNIT_NAMES_FI, UPGRADE_NAMES_EN, UPGRADE_NAMES_FI,
  buildingInline, cap, getLang, localizedRecord, requiresBuildingText, tr,
} from '../i18n';
import { FIRE_SHIP, FLAGSHIP, isBuildingUpgrade, MINI_RADIUS, SUB_SHORE } from '../sim/data';
import { STATS } from '../sim/units';
import type { BuildingKind, Faction, MapKind, ProductKind, SpellKind, UnitKind, UpgradeKind } from '../sim/types';

export { buildingInline, cap };

export const KIND_NAMES: Record<UnitKind, [one: string, many: string]> = localizedRecord(UNIT_NAMES_EN, UNIT_NAMES_FI);

/** Komentajan nimi sanan "luota" edessä (suomi) tai "from the ..." (englanti). */
export const leaderFrom = (k: UnitKind | undefined): string =>
  getLang() === 'fi'
    ? (k === 'minicommander' ? 'komentajan' : k === 'flagship' ? 'lippulaivan' : 'kuninkaan')
    : (k === 'minicommander' ? 'commander' : k === 'flagship' ? 'flagship' : 'king');

// Laivojen luvut tulevat suoraan simulaation taulukoista, jotta teksti pysyy oikeana, vaikka arvoja säädetään.
const shipNum = (v: number, fi: boolean): string => { const t = String(Math.round(v * 100) / 100); return fi ? t.replace('.', ',') : t; };
const reach = (k: UnitKind): number => STATS[k].range;
const vsOf = (k: UnitKind, t: UnitKind): number => STATS[k].weapon?.vs[t] ?? 1;
const pct = Math.round((FLAGSHIP.damage - 1) * 100);
/** Kaikille laivoille yhteinen loppu: kuka niihin osuu ja miten ne korjataan. */
const SHIP_TAIL_EN = ' Ships are hit by archers, catapults, sorcerers, archer and cannon towers, the castle, bombers, flying wagons and warships, never by melee units or fighters. They do not heal: workers repair them from the shore.';
const SHIP_TAIL_FI = ' Laivoihin osuvat jousimiehet, katapultit, velhot, jousi- ja tykkitornit, linna, pommittajat, lentävät vaunut ja sotalaivat, eivät koskaan lähitaistelijat eivätkä hävittäjät. Laivat eivät parane itsestään: työläiset korjaavat ne rannasta käsin.';
const AIR_HITTERS_EN = 'Only archers, sorcerers, fighters, archer and rocket towers, the castle and anti-air ships can hit it.';
const AIR_HITTERS_FI = 'Siihen osuvat vain jousimiehet, velhot, hävittäjät, jousi- ja ilotulitustornit, linna ja ilmatorjuntalaivat.';
// Classicissa ei ole laivoja: sama lause ilman ilmatorjuntalaivoja.
const AIR_HITTERS_CLASSIC_EN = 'Only archers, sorcerers, fighters, archer and rocket towers and the castle can hit it.';
const AIR_HITTERS_CLASSIC_FI = 'Siihen osuvat vain jousimiehet, velhot, hävittäjät, jousi- ja ilotulitustornit sekä linna.';

/** Ottelun karttatyyppi ohjeteksteille: Classicissa ohjeet eivät puhu laivoista. Match asettaa sen ennen paneelien luontia. */
let helpMap: MapKind = 'classic';
export const setHelpMap = (map: MapKind | undefined): void => { helpMap = map ?? 'classic'; };
/** Ollaanko ohjeissa Saariston kartalla: laivoja koskevat lauseet näytetään vain siellä. */
export const helpOnArchipelago = (): boolean => helpMap === 'archipelago';
const seaFree = (text: string): string =>
  helpMap === 'archipelago' ? text : text.replace(AIR_HITTERS_EN, AIR_HITTERS_CLASSIC_EN).replace(AIR_HITTERS_FI, AIR_HITTERS_CLASSIC_FI);
/** Saaristossa linnoitus avaa myös telakan. */
const seaExtra = (k: BuildingKind): string =>
  helpMap === 'archipelago' && k === 'fortress' ? tr(' On the Archipelago it also unlocks the shipyard.', ' Saaristossa se avaa myös telakan.') : '';
/** Proxy, joka lukee tekstin kielen mukaan ja muokkaa sen karttatyypin mukaan. */
function mapAware<K extends string>(base: Record<K, string>, adjust: (text: string, k: K) => string): Record<K, string> {
  return new Proxy(base, { get: (t, k, r) => { const v = Reflect.get(t, k, r); return typeof v === 'string' ? adjust(v, k as K) : v; } });
}
function shipHelp(fi: boolean): Record<'transportShip' | 'fighterShip' | 'antiAirShip' | 'battleship' | 'flagship' | 'fireShip' | 'submarine', string> {
  const n = (v: number): string => shipNum(v, fi);
  const aa = vsOf('antiAirShip', 'fighter'), weak = vsOf('antiAirShip', 'battleship'), hunt = vsOf('fighterShip', 'transportShip');
  const bs = STATS.battleship.weapon!, cat = STATS.catapult.range;
  const tail = fi ? SHIP_TAIL_FI : SHIP_TAIL_EN;
  return fi ? {
    transportShip: `Kuljettaa 10 joukkoa (jätti vie 2 paikkaa) saarelta toiselle. Kyytiin: tuo laiva rantaan, valitse joukot ja klikkaa laivaa oikealla. Maihin: paina Pura (T) ja klikkaa rantaa. Ei ammu. Jos se uppoaa, kaikki kyydissä olevat kuolevat, myös kuningas.${tail}`,
    fighterShip: `Nopea ja halpa. Tykit (kantama ${n(reach('fighterShip'))}) osuvat vain laivoihin ja soutuveneisiin, kuljetuslaivoihin × ${n(hunt)} vahingolla. Ei osu maajoukkoihin, rakennuksiin eikä lentäviin.${tail}`,
    antiAirShip: `Ilmatorjuntatykit (kantama ${n(reach('antiAirShip'))}) osuvat lentäviin × ${n(aa)} vahingolla sekä laivoihin ja soutuveneisiin: hävittäjä-, ilmatorjunta- ja tulilaivoihin, sukellusveneisiin ja veneisiin normaalisti, kuljetus-, taistelu- ja lippulaivoihin vain × ${n(weak)}. Ei osu maajoukkoihin eikä rakennuksiin.${tail}`,
    battleship: `Raskaat tykit (kantama ${n(reach('battleship'))}) voittavat muut laivat yksi vastaan yksi. Ainoa laiva, joka ampuu maalle: joukkoihin, maan alla oleviin M.O.L.E:ihin ja rakennuksiin (rakennuksiin × ${n(bs.building)}). Ammus räjähtää ${n(bs.splash)} ruudun säteellä ja osuu myös omiin. Ei osu lentäviin. Voi ampua haluttuun kohtaan (G). Katapultti (kantama ${n(cat)}) yltää rannalta kauemmas.${tail}`,
    flagship: `Kelluva komentaja: joukot ja laivat ${MINI_RADIUS} ruudun sisällä tottelevat heti, ja lähetit lähtevät sen luota ja palaavat sille. Omat laivat ${FLAGSHIP.aura} ruudun sisällä tekevät ${pct} % enemmän vahinkoa. Tykit (kantama ${n(reach('flagship'))}) osuvat vain laivoihin ja soutuveneisiin, eivät maalle eivätkä lentäviin. Vaatii castlen. Yksi pelaajaa kohti.${tail}`,
    fireShip: `Ei ammu. Purjehtii vihollislaivojen keskelle ja räjähtää kerran: ${FIRE_SHIP.damage} vahinkoa kaikille laivoille ja soutuveneille ${n(FIRE_SHIP.radius)} ruudun säteellä, myös omille. Tähtää vain laivoihin, eikä räjähdys osu maalle. Jos se upotetaan ensin, se ei räjähdä.${tail}`,
    submarine: `Ei koskaan hyökkää. Piirtää merta kuten tiedustelija ja näkee kaksi kertaa niin suuren alueen. Yli ${SUB_SHORE} ruudun päässä rannasta se on sukelluksissa: vihollinen ei näe sitä eikä osu siihen. Rannan lähellä se nousee pintaan, ja silloin siihen voi osua. Piirros siirtyy kartallesi, kun se palaa omalle telakalle (Palaa telakalle, H). Kulkee jään alta eikä riko sitä.`,
  } : {
    transportShip: `Carries 10 units (a giant takes 2) between islands. To board, bring the ship to the shore, select units and right-click the ship. To unload, press Unload (T) and click the shore. Unarmed. If it sinks, everyone aboard dies, the king too.${tail}`,
    fighterShip: `Fast and cheap. Its cannons (range ${n(reach('fighterShip'))}) hit only ships and rowboats, with ×${n(hunt)} damage to transport ships. Cannot hit land units, buildings or flying units.${tail}`,
    antiAirShip: `Anti-air cannons (range ${n(reach('antiAirShip'))}) hit flying units for ×${n(aa)} damage, and ships and rowboats: normal damage to fighter ships, anti-air ships, fire ships, submarines and rowboats, only ×${n(weak)} to transport ships, battleships and flagships. Cannot hit land units or buildings.${tail}`,
    battleship: `Heavy guns (range ${n(reach('battleship'))}) beat other ships one on one. The only ship that fires at land: units, M.O.L.E.s underground and buildings (×${n(bs.building)} damage to buildings). Shells burst in a ${n(bs.splash)}-tile radius and hit friendly units too. Cannot hit flying units. Can fire at a chosen spot (G). Catapults (range ${n(cat)}) outrange it from the shore.${tail}`,
    flagship: `A floating commander: units and ships within ${MINI_RADIUS} tiles obey immediately, and messengers leave from and return to it. Your ships within ${FLAGSHIP.aura} tiles deal ${pct}% more damage. Its cannons (range ${n(reach('flagship'))}) hit only ships and rowboats, never land or flying units. Requires a castle. One per player.${tail}`,
    fireShip: `Does not shoot. Sails among enemy ships and explodes once: ${FIRE_SHIP.damage} damage to every ship and rowboat within ${n(FIRE_SHIP.radius)} tiles, friendly ones too. Targets only ships, and the blast does not reach land. If it is sunk first, it does not explode.${tail}`,
    submarine: `Never attacks. Maps the sea like a scout with twice the scout's view. More than ${SUB_SHORE} tiles from shore it is submerged: enemies cannot see or hit it. Near a shore it surfaces and can be hit. Its map is added to yours when it returns to your shipyard (Return to shipyard, H). Travels under ice without breaking it.`,
  };
}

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
  catapult: 'Strong against buildings. Splash hits friendly units too. Can fire at a chosen spot (G) and fells trees in 3 hits. The stone explodes on the first enemy in its way. Cannot hit adjacent or flying targets.',
  giant: 'Hits multiple targets at once, including allies. Strong against buildings.',
  flyingWagon: 'Bombs ground units and buildings from the air and hits friendly units too. Cannot hit flying units. Can bomb a chosen spot (G). ' + AIR_HITTERS_EN,
  spy: 'Maps the terrain without being recognized by enemies. Does not fight.',
  mole: 'Travels underground beneath units and walls. Surfacing hits nearby allies too.',
  sorcerer: 'Shoots weak energy bolts for free, also at flying units. Uses mana to throw fireballs, mind-control enemy units, forge maps and orders, heal, and turn allies invisible.',
  decoy: 'Looks like a real unit from afar, not up close. Does not fight.',
  fighter: 'Fast aircraft. Its guns hit only flying units (aircraft and flying wagons), never ground units or buildings. ' + AIR_HITTERS_EN,
  bomber: 'Drops powder bombs on ground units, buildings (double damage) and machines below, hitting friendly units too. Cannot hit flying units. Can bomb a chosen spot (G) and fells trees in 3 hits. ' + AIR_HITTERS_EN,
  airTransport: 'Unarmed. Carries 10 units (a giant takes 2) over rivers, walls and water. To board, select units and right-click the transport; to unload, press Unload (T) and click the map. Loads and unloads on any walkable ground. If it is destroyed, everyone aboard dies. ' + AIR_HITTERS_EN,
  ...shipHelp(false),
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
  catapult: 'Vahva rakennuksia vastaan. Räjähdys osuu myös omiin. Voi ampua haluttuun kohtaan (G) ja kaataa puita 3 osumalla. Kivi räjähtää ensimmäiseen eteen tulevaan viholliseen. Ei osu aivan viereen eikä lentäviin.',
  giant: 'Osuu moneen kerralla, myös omiin. Vahva rakennuksia vastaan.',
  flyingWagon: 'Pommittaa ilmasta maajoukkoja ja rakennuksia ja osuu myös omiin. Ei osu lentäviin. Voi pommittaa haluttua kohtaa (G). ' + AIR_HITTERS_FI,
  spy: 'Piirtää karttaa, eikä vihollinen tunnista häntä. Ei taistele.',
  mole: 'Kulkee maan alla joukkojen ja muurien ali. Pintaan nousu osuu myös omiin.',
  sorcerer: 'Ampuu heikkoja energiaiskuja ilman manaa, myös lentäviin. Manalla se heittää tulipalloja, ottaa vihollisen joukkoja hallintaan, väärentää karttoja ja käskyjä, parantaa ja tekee omista näkymättömiä.',
  decoy: 'Näyttää kaukaa oikealta joukolta, läheltä ei. Ei taistele.',
  fighter: 'Nopea lentokone. Sen tykit osuvat vain lentäviin (ilmajoukkoihin ja lentäviin vaunuihin), eivät maajoukkoihin eivätkä rakennuksiin. ' + AIR_HITTERS_FI,
  bomber: 'Pudottaa ruutipommeja alla oleviin maajoukkoihin, rakennuksiin (kaksinkertainen vahinko) ja koneisiin, myös omiin. Ei osu lentäviin. Voi pommittaa haluttua kohtaa (G) ja kaataa puita 3 osumalla. ' + AIR_HITTERS_FI,
  airTransport: 'Aseeton. Kuljettaa 10 joukkoa (jätti vie 2 paikkaa) jokien, muurien ja veden yli. Kyytiin: valitse joukot ja klikkaa kuljetusta oikealla. Maihin: paina Pura (T) ja klikkaa karttaa. Lastaa ja purkaa missä tahansa kuljettavassa maastossa. Jos se tuhoutuu, kaikki kyydissä olevat kuolevat. ' + AIR_HITTERS_FI,
  ...shipHelp(true),
};

/** Vahvuudet yhdellä lyhyellä rivillä. */
const seaUnitExtra = (k: UnitKind): string =>
  helpMap === 'archipelago' && k === 'bomber' ? tr(' It also hits ships.', ' Osuu myös laivoihin.') : '';
export const UNIT_HELP: Record<UnitKind, string> = mapAware(localizedRecord(UNIT_HELP_EN, UNIT_HELP_FI), (text, k) => seaFree(text) + seaUnitExtra(k));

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
  cannonTower: 'Fires 7 tiles away, including underground targets. Explodes in a 2-tile radius (hits allies too), but cannot hit flying units. The ball explodes on the first enemy in its way, and a distant wall of yours can stop it. Can be ordered to fire at a chosen spot (G) and fells trees in 3 hits.',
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
  cannonTower: 'Ampuu 7 ruudun päähän, myös maan alle. Räjähtää 2 ruudun säteellä (osuu myös omiin), mutta ei lentäviin. Kuula räjähtää ensimmäiseen viholliseen, ja kaukana oleva oma muuri voi pysäyttää sen. Sen voi käskeä ampumaan haluttuun kohtaan (G), ja se kaataa puita 3 osumalla.',
  rocketTower: 'Ampuu ilotulitteita 9 ruudun päähän, ja ne räjähtävät 1,8 ruudun säteellä. Osuu vain lentäviin (ilmajoukkoihin ja lentäviin vaunuihin), ei koskaan maajoukkoihin eikä rakennuksiin.',
  shipyard: 'Rakentaa laivoja. Vain Saaristossa: rakenna rantaan niin, että yksi sivu on kokonaan merta vasten. Telakka saa olla osin vedessä, kunhan vähintään yksi ruutu (esimerkiksi kulma) on maalla ja työläiset pääsevät sen viereen maalta. Laivat lähtevät merenpuoleiselta sivulta.',
  wall: 'Estää kaikkien kulun. Vedä hiirellä, niin muurista tulee pitkä.',
  gate: 'Vain omat joukkosi pääsevät läpi. Jätä sille muuriin yhden ruudun aukko.',
};

export const BUILDING_HELP: Record<BuildingKind, string> = mapAware(localizedRecord(BUILDING_HELP_EN, BUILDING_HELP_FI), (text, k) => seaFree(text) + seaExtra(k));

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
const FACTION_SHIP: Record<Faction, readonly [string, string]> = {
  brute: [' On the Archipelago also the fire ship.', ' Saaristossa myös tulilaiva.'],
  noble: [' On the Archipelago also the submarine.', ' Saaristossa myös sukellusvene.'],
};
export const FACTION_HELP: Record<Faction, string> = mapAware(localizedRecord(FACTION_HELP_EN, FACTION_HELP_FI),
  (text, f) => text + (helpMap === 'archipelago' ? tr(...FACTION_SHIP[f]) : ''));

export const otherFaction = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');

export const percent = (a: number, b: number): number => (b > 0 ? Math.max(a > 0 ? 1 : 0, Math.round((100 * a) / b)) : 0);
