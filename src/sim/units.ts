// Yksiköiden ja tornien arvot (docs/VAIHE1.md, VAIHE2.md ja VAIHE2B.md, taulukot).
import { AIRCRAFT, BIG_SHIPS, CORPSE_BLAST, isCaster, isScout, isSkeleton, FACTIONS, FIRE_SHIP, FIREBALL, POWDER_CART, GROUND_SPLASH, LIGHTNING, ROW_SPEED, SHIELD_WALL, WADING, SEA_MINE, hasFactionStats, isMachine, isShip, MACHINES, SAME_HP, SPELLS, SPLASH, TRAINING } from './data';
import type { Way } from './path';
import { TPS, type BuildingKind, type Faction, type HitView, type TrainableKind, type UnitKind, type UpgradeKind } from './types';

/** Missä kohde on. Ase osuu vain niihin kerroksiin, jotka sille on annettu (Weapon.hits).
 *  sea = laiva tai soutuveneessä soutava lähetti tai scout. carried = kuljetuksen kyydissä: mikään ase ei osu siihen, eikä sitä voi valita kohteeksi.
 *  deep = sukellusvene kaukana rannasta (Unit.dived): mikään ase tai räjähdys ei osu siihen, eikä vihollinen huomaa sitä. */
export type Layer = 'ground' | 'air' | 'below' | 'carried' | 'sea' | 'deep';

export interface Weapon {
  dmgMin: number; dmgMax: number;
  cooldown: number;          // askelia
  range: number; minRange: number; // ruutuja
  splash: number;            // räjähdyksen säde, 0 = osuu vain kohteeseen
  around: number;            // vahingon osuus niille, jotka ovat säteen sisällä mutta eivät itse kohde
  outside: number;           // vahingon osuus osumaruudun ulkopuolella (1 = koko säteellä täysi vahinko)
  hits: readonly Layer[];
  look: HitView['kind'];
  speed: number;             // ammuksen nopeus ruutua askeleessa, 0 = osuu heti (ellei fall > 0)
  fall: number;              // putoavan pommin lentoaika askelina matkasta riippumatta, 0 = ei putoa
  vs: Partial<Record<UnitKind, number>>; // vahinkokertoimet
  building: number;          // vahinkokerroin rakennuksiin, 0 = ei osu rakennuksiin lainkaan (ilmatorjunta)
  forts?: number;            // lisäkerroin muureihin, portteihin ja torneihin (ruutikärry)
  fells: boolean;            // räjähdys kaataa puita (katapultti, pommittaja ja tykkitorni)
}
export interface Stats {
  hp: number; armor: number;
  range: number;    // aseen kantama ruutuina, 0 = aseeton
  speed: number;    // ruutuja askeleessa
  sight: number;
  weapon: Weapon | null;
  shore: Weapon | null; // toinen ase maalla oleviin ja rakennuksiin (lippulaiva), null = weapon hoitaa kaiken
}

/** Lyövä ase osuu maalla oleviin ja laivoihin: rannassa olevaan yltää maalta tai rantavedestä (combat.ts). */
const STRIKES: readonly Layer[] = ['ground', 'sea'];
const weapon = (dmgMin: number, dmgMax: number, cdSec: number, range: number, extra: Partial<Weapon> = {}): Weapon => ({
  dmgMin, dmgMax, cooldown: Math.round(cdSec * TPS), range, minRange: 0, splash: 0, around: 1, outside: 1, hits: extra.look ? ['ground'] : STRIKES, look: 'melee', speed: 0, fall: 0, vs: {}, building: 1, fells: false, ...extra,
});
const stats = (hp: number, armor: number, speed: number, sight: number, w: Weapon | null = null, shore: Weapon | null = null): Stats =>
  ({ hp, armor, range: w?.range ?? 0, speed: speed / TPS, sight, weapon: w, shore });

// Laivoihin osuvat jousimiehet, katapultit, sorcererit, archer tower, cannon tower, castle, pommittaja ja lentävä vaunu
// (SAARISTO_JA_ILMASOTA.md, luku 6) sekä rannassa oleviin lähitaistelijat. Hävittäjä ja rocket tower eivät osu.
const AIRBORNE: readonly Layer[] = ['ground', 'air', 'sea'];
const EXPLOSIVE: readonly Layer[] = ['ground', 'below', 'sea'];
const ANTI_AIR: readonly Layer[] = ['air'];
/** Laivojen tykit osuvat vain merellä oleviin (laivat ja soutuveneet). Maalle ampuvat taistelulaiva ja muiden laivojen maatykki (Stats.shore). */
const NAVAL: readonly Layer[] = ['sea'];
const FLAK: readonly Layer[] = ['air', 'sea'];
/** Ilmatorjuntalaivan kertoimet: lentäviin × 2,6, isoihin laivoihin × 0,4, muihin normaali. */
const AA_VS: Partial<Record<UnitKind, number>> = Object.fromEntries([
  ...[...AIRCRAFT].map((k) => [k, 2.6] as const),
  ...[...BIG_SHIPS].map((k) => [k, 0.4] as const),
]);
/** Tavallisen laivan maatykki: lyhyt kantama ja rakennuksiin puoli tehoa. Rannan tyhjennys jää taistelulaivalle ja lippulaivalle. */
export const SHORE_GUN = { range: 3, seconds: 1.5, building: 0.5 } as const;
const shoreGun = (dmgMin: number, dmgMax: number): Weapon => weapon(dmgMin, dmgMax, SHORE_GUN.seconds, SHORE_GUN.range, { look: 'cannon', building: SHORE_GUN.building });
/** Katapultin kiven ja tykinkuulan nopeus ruutua sekunnissa sekä pommin putoamisaika sekunteina. */
export const STONE_SPEED = 10, CANNON_SPEED = 19, BOMB_FALL = 0.5;

/** Räjähtävien ammusten lentorata: lähtökorkeus, kaaren korkeus suhteessa matkaan ja kaaren yläraja ruutuina. */
const ARCS: Partial<Record<HitView['kind'], { start: number; arc: number; top: number }>> = {
  stone: { start: 1.4, arc: 0.36, top: 3.6 }, cannon: { start: 1.6, arc: 0.07, top: 0.7 }, fireball: { start: 1.2, arc: 0, top: 0 }, bomb: { start: 1.9, arc: 0, top: 0 },
};
/** Ammuksen korkeus maasta, kun matkasta (length ruutua) on lennetty osuus q. Pommi putoaa kiihtyen. */
export function heightAt(look: HitView['kind'], length: number, q: number): number {
  const a = ARCS[look];
  if (!a) return 0;
  return a.start * (1 - (look === 'bomb' ? q * q : q)) + Math.min(a.top, length * a.arc) * 4 * q * (1 - q);
}

export const STATS: Record<UnitKind, Stats> = {
  swordsman: stats(120, 3, 2.2, 7, weapon(10, 14, 1.3, 1.1)),
  spearman: stats(85, 1, 2.2, 7, weapon(7, 10, 1.4, 1.6, { vs: { cavalry: 2.5, centaur: 2.5 } })),
  archer: stats(70, 0, 2.3, 8, weapon(10, 14, 1.5, 5.5, { hits: AIRBORNE, look: 'arrow', vs: { spearman: 1.4 } })),
  cavalry: stats(170, 2, 3.9, 8, weapon(14, 19, 1.3, 1.2, { vs: { archer: 1.5, centaur: 1.5, worker: 1.5, scout: 1.5, messenger: 1.5, spy: 1.5 } })),
  catapult: stats(130, 0, 1.3, 8, weapon(40, 55, 4.5, 8.5, { minRange: 2.5, splash: GROUND_SPLASH.catapult!, outside: SPLASH.outside, hits: EXPLOSIVE, look: 'stone', speed: STONE_SPEED / TPS, building: 3, fells: true })),
  minicommander: stats(260, 4, 3.9, 8, weapon(14, 18, 1.4, 1.2)),
  giant: stats(550, 2, 1.6, 7, weapon(29, 40, 2.2, 1.6, { splash: 1.6, around: 0.35, building: 2.5 })),
  flyingWagon: stats(450, 0, 1.2, 9, weapon(45, 60, 2.8, 3.5, { splash: GROUND_SPLASH.flyingWagon!, outside: SPLASH.outside, hits: EXPLOSIVE, look: 'bomb', fall: Math.round(BOMB_FALL * TPS) })),
  spy: stats(60, 0, 2.4, 8, weapon(3, 5, 1.5, 1.1)), // tikari, vain hyökkäyskäskystä (strikesOnOrder)
  mole: stats(420, 3, 2.0, 7, weapon(25, 34, 1.6, 1.3)),
  sorcerer: stats(70, 0, 2.2, 8, weapon(4, 6, 1.5, 5, { hits: AIRBORNE, look: 'bolt' })), // energiaisku, ei kuluta manaa
  decoy: stats(15, 0, 2.2, 3),
  worker: stats(50, 0, 2.2, 6, weapon(3, 5, 1.5, 1.1)), // kirves, vain hyökkäyskäskystä (strikesOnOrder)
  scout: stats(60, 0, 3.8, 9),
  messenger: stats(40, 0, 4.2, 7),
  commander: stats(500, 5, 2.0, 9, weapon(18, 24, 1.4, 1.2)),
  // Ilmajoukot (SAARISTO_JA_ILMASOTA.md, luku 7). Hävittäjä osuu vain lentäviin, pommittaja maahan ja rakennuksiin.
  fighter: stats(220, 0, 4.0, 9, weapon(16, 21, 0.9, 4.5, { hits: ANTI_AIR, look: 'gun', building: 0 })),
  bomber: stats(240, 0, 2.2, 8, weapon(40, 55, 3.5, 1.5, { splash: GROUND_SPLASH.bomber!, outside: SPLASH.outside, hits: EXPLOSIVE, look: 'bomb', fall: Math.round(BOMB_FALL * TPS), building: 2, fells: true })),
  airTransport: stats(100, 0, 2.6, 8), // hauras kuten kuljetuslaiva
  // Laivat (luku 6). Kaikki paitsi sukellusvene ja aseeton miinalaiva osuvat maalle: taistelulaiva 7 ja lippulaiva 16 ruudun päästä, muut vain 3 ruudun päästä.
  transportShip: stats(100, 0, 1.8, 8, null, shoreGun(4, 5)), // hauras: tarvitsee saattajan, sillä ainoa ase on heikko maatykki
  fighterShip: stats(320, 1, 2.55, 9, weapon(14, 18, 1.4, 5, { hits: NAVAL, look: 'cannon', building: 0, vs: { transportShip: 1.75 } }), shoreGun(8, 10)),
  antiAirShip: stats(420, 1, 1.95, 9, weapon(16, 22, 1.5, 7, { hits: FLAK, look: 'cannon', building: 0, vs: AA_VS }), shoreGun(8, 10)),
  battleship: stats(1100, 4, 1.125, 9, weapon(50, 65, 3.5, 7, { splash: GROUND_SPLASH.battleship!, outside: SPLASH.outside, hits: EXPLOSIVE, look: 'cannon', speed: CANNON_SPEED / TPS, building: 2 })),
  // Lippulaivalla on kaksi asetta: tykit laivoihin (6 ruutua) ja nopea kanuuna maalle (16 ruutua, 2 laukausta sekunnissa, kuulat räjähtävät pienellä alueella).
  flagship: stats(1400, 5, 0.675, 10, weapon(30, 40, 2.5, 6, { hits: NAVAL, look: 'cannon', building: 0 }),
    weapon(12, 18, 0.5, 16, { splash: GROUND_SPLASH.flagship!, outside: SPLASH.outside, look: 'cannon', speed: CANNON_SPEED / TPS, building: 1.3 })),
  // Tulilaiva räjähtää kerran (naval.ts). Ase kertoo vain, keihin se tähtää ja kuinka läheltä: itsestään laivoihin, käskystä myös rantaan.
  fireShip: stats(120, 0, 2.7, 7, weapon(FIRE_SHIP.damage, FIRE_SHIP.damage, 1, FIRE_SHIP.reach, { splash: FIRE_SHIP.radius, hits: NAVAL, look: 'fireball', building: 0 }),
    weapon(FIRE_SHIP.damage, FIRE_SHIP.damage, 1, FIRE_SHIP.reach, { splash: FIRE_SHIP.radius, look: 'fireball' })),
  // Sukellusvene ei hyökkää. Se piirtää karttaa kuten scout, ja sen näkemä pinta-ala on kaksinkertainen (9 × √2 ≈ 12,7).
  submarine: stats(120, 0, 1.65, 12.7),
  // Lentävä ja purjehtiva tiedustelija: aseettomia ja hauraita, mutta nopeampia kuin mikään, mikä niitä ampuu. Näkevät hieman kauemmas kuin scout.
  scoutPlane: stats(90, 0, 4.3, 10),
  scoutShip: stats(100, 0, 2.9, 10),
  // Uudet joukot (UUDET_JOUKOT.md, luku 1)
  shieldBearer: stats(160, 3, 2.0, 7, weapon(6, 9, 1.5, 1.1)),
  centaur: stats(80, 0, 3.3, 8, weapon(11, 15, 1.5, 5.5, { hits: AIRBORNE, look: 'arrow' })),
  // Ruutikärry räjähtää kerran kohteensa vieressä. Ase kertoo vain, keihin se tähtää ja kuinka läheltä.
  powderCart: stats(90, 0, 2.6, 6, weapon(POWDER_CART.damage, POWDER_CART.damage, 1, POWDER_CART.reach, { splash: POWDER_CART.radius, hits: EXPLOSIVE, look: 'fireball', forts: POWDER_CART.walls })),
  minelayer: stats(260, 1, 1.8, 9),
  pigeon: stats(15, 0, 7.0, 5),
  griffinRider: stats(340, 0, 3.6, 9, weapon(20, 27, 1.3, 1.2)),
  weatherMage: stats(70, 0, 2.2, 8, weapon(4, 6, 1.5, 5, { hits: AIRBORNE, look: 'bolt' })),
  necromancer: stats(70, 0, 2.2, 8, weapon(4, 6, 1.5, 5, { hits: AIRBORNE, look: 'bolt' })),
  apprentice: stats(50, 0, 2.2, 8),
  // Luurangot: kesto ja vahinko tulevat kaatuneesta joukosta, aseen tyyppi ja nopeus näistä.
  skeleton: stats(48, 0, 2.2, 7, weapon(6, 8, 1.3, 1.1)),
  skeletonArcher: stats(28, 0, 2.3, 8, weapon(6, 8, 1.5, 5.5, { hits: AIRBORNE, look: 'arrow' })),
  skeletonRider: stats(68, 0, 3.9, 8, weapon(8, 11, 1.3, 1.2)),
};

/** Tornien ja castlen aseet. Kantama mitataan rakennuksen keskeltä. */
export const TOWERS: Partial<Record<BuildingKind, Weapon>> = {
  archerTower: weapon(9, 13, 1.2, 7, { hits: AIRBORNE, look: 'arrow' }),
  cannonTower: weapon(30, 40, 2.6, 7, { splash: SPLASH.radius, outside: SPLASH.outside, hits: EXPLOSIVE, look: 'cannon', speed: CANNON_SPEED / TPS, vs: { swordsman: 1.75, catapult: 1.75 }, fells: true }),
  castle: weapon(12, 16, 1.2, 8, { hits: AIRBORNE, look: 'arrow' }),
  rocketTower: weapon(34, 47, 2.2, 9, { splash: 1.8, hits: ANTI_AIR, look: 'rocket', building: 0 }), // ilotulitteet räjähtävät ilmassa
};
/** Sorcererin tulipallo: lentää kohti pistettä ja räjähtää perillä tai ensimmäiseen viholliseen, vahingoittaen kaikkia maajoukkoja ja rakennuksia, myös omia. */
export const FIREBALL_WEAPON: Weapon = weapon(FIREBALL.dmgMin, FIREBALL.dmgMax, 0, SPELLS.fireball.range, {
  splash: FIREBALL.splash, outside: SPLASH.outside, hits: ['ground', 'sea'], look: 'fireball', speed: FIREBALL.speed / TPS,
});
/** Ruumiin räjäytys: sama räjähdys kuin tulipallolla, mutta ruumiin kohdalla. */
export const CORPSE_WEAPON: Weapon = weapon(CORPSE_BLAST.dmgMin, CORPSE_BLAST.dmgMax, 0, SPELLS.corpseBlast.range, {
  splash: SPLASH.radius, outside: SPLASH.outside, hits: ['ground', 'sea'], look: 'fireball',
});
export const LIGHTNING_WEAPON: Weapon = weapon(LIGHTNING.dmgMin, LIGHTNING.dmgMax, 0, SPELLS.lightning.range, {
  hits: ['ground', 'air', 'sea'], look: 'lightning',
});
export const BUILDING_ARMOR = 5;

export const BURROW_TICKS = TPS;           // kaivautuminen ja pintaan nousu kestävät tämän
export const BURROW_SPEED = 1.5 / TPS;
export const EMERGE = { damage: 63, radius: 1.5 };
export const TRAIL_TICKS = 20 * TPS;       // kohouma näkyy näin kauan
export const SPY_NOTICED = 3;              // kuningas ja tornit huomaavat vakoojan näin läheltä
export const SPY_EXPOSED_TICKS = 8 * TPS;

/** Jousella ampuvat, joita sahan jouset ja nuolet parantavat. */
export const usesBow = (k: UnitKind): boolean => k === 'archer' || k === 'centaur' || k === 'skeletonArcher';
/** Yhden kehitystason vaikutus. arrows ja siege lisätään sepän aseiden osuuteen, bows on ruutuja. */
export const UPGRADE_STEP: Record<UpgradeKind, number> = { armor: 1.5, weapons: 0.1, siege: 0.15, bows: 0.5, arrows: 0.1 };

export { isMachine, MACHINES };
export const canHealPassively = (k: UnitKind): boolean => !isMachine(k) && k !== 'decoy' && !isSkeleton(k);
export const isTrainable = (k: string): k is TrainableKind => k in TRAINING;
/** Työläinen ja vakooja lyövät vain hyökkäyskäskystä. Muuten ne ovat aseettomia: ei tulitilaa, ei vastaiskua, eikä niitä lasketa sotilaiksi. */
export const strikesOnOrder = (k: UnitKind): boolean => k === 'worker' || k === 'spy';
/** Aseistettu tottelee hyökkäyskäskyjä ja tulitilaa. Myös kuljetuslaiva, jolla on pelkkä maatykki. */
export const isArmed = (k: UnitKind): boolean => hasMainGun(k) || STATS[k].shore !== null;
/** Tottelee hyökkäyskäskyä: aseistetut sekä työläinen ja vakooja. */
export const canAttack = (k: UnitKind): boolean => isArmed(k) || strikesOnOrder(k);
/** Varsinainen ase. Kuljetuslaivan heikko maatykki ei tee siitä sotalaivaa: se ei houkuttele tulta eikä lähde muiden mukana hyökkäämään. */
export const hasMainGun = (k: UnitKind): boolean => STATS[k].weapon !== null && !strikesOnOrder(k);
/** Ase, jolla joukko ampuu maapisteeseen (G). */
export const groundGun = (k: UnitKind): Weapon | null => STATS[k].shore ?? STATS[k].weapon;
export const canAttackGround = (k: UnitKind): boolean => GROUND_SPLASH[k] !== undefined;
/** Kaatavatko joukon räjähdykset puita: katapultti ja pommittaja (tykkitorni myös, TOWERS). */
export const fellsTrees = (k: UnitKind): boolean => STATS[k].weapon?.fells === true;
/** Ampuu täydellä vauhdilla juostessaan ja väistää itse lähitaistelijoita (combat.ts). */
export const shootsRunning = (k: UnitKind): boolean => k === 'centaur';
/** Kuningas ja minikomentaja: aina yhteydessä, ja lähetit kulkevat heidän luotaan. */
/** Aseistettu laiva, joka väistää lyhyemmän kantaman ampujia latauksen ajan (combat.ts). Tulilaiva ei väistä. */
export const canKite = (k: UnitKind): boolean => isShip(k) && k !== 'fireShip' && STATS[k].weapon !== null;
/** Lippulaiva on kelluva komentaja: sama käskyalue kuin minikomentajalla, ja lähetit kulkevat sen kautta. */
export const isChief = (k: UnitKind): boolean => k === 'commander' || k === 'minicommander' || k === 'flagship';
/** Voiko viestinviejä tuoda joukolle käskyn. Komentajat ovat aina yhteydessä, ja matkalla oleva viestinviejä ei ota käskyjä vastaan. */
export const takesLetter = (k: UnitKind): boolean => !isChief(k) && k !== 'messenger' && k !== 'pigeon';
/** Aseistettu tukijoukko: tottelee hyökkäyskäskyjä ja käytöstilaa, mutta ei ole sotilas. */
export const isSupport = (k: UnitKind): boolean => isCaster(k) && isArmed(k);
/** Kaikki taistelevat joukot paitsi komentajat ja tukijoukot. */
export const isSoldier = (k: UnitKind): boolean => hasMainGun(k) && !isChief(k) && !isSupport(k);
/** Merimiinan räjähdys osuu kaikkeen, mikä on veden pinnalla. */
export const SEA_MINE_WEAPON: Weapon = weapon(SEA_MINE.damage, SEA_MINE.damage, 1, 0, { splash: SEA_MINE.radius, hits: NAVAL, look: 'fireball', building: 0 });

/** Piirtää karttaa ja tuo piirroksen kotiin. */
export const sketches = (k: UnitKind): boolean => isScout(k) || k === 'spy' || k === 'submarine';
export const flies = (k: UnitKind): boolean => AIRCRAFT.has(k);
/** Taistelujoukot, komentajat ja laivat kulkevat käskynsä kartan mukaan ja pysähtyvät, jos kartta oli väärä. Muut kiertävät itse.
 *  Siksi väärennetty saari tai salmi johtaa laivastonkin harhaan. */
export const trustsMap = (k: UnitKind): boolean => (isArmed(k) && !flies(k) && !isSupport(k)) || isShip(k);
export { isShip };

/** Yksikön paikkaan liittyvät tiedot. oars = osaa soutaa (Saariston lähetti ja scout), rowing = soutaa juuri nyt vedessä. wade = reitti vie rantaveteen, wading = seisoo juuri nyt vedessä. landed = griippiratsastaja maassa. */
interface Placed { kind: UnitKind; burrowed: boolean; aboard?: number; oars?: boolean; rowing?: boolean; dived?: boolean; shieldWall?: boolean; landed?: boolean; safe?: boolean; wade?: boolean; wading?: boolean }
export const layerOf = (u: Placed): Layer =>
  (u.aboard ? 'carried' : flies(u.kind) && !u.landed ? 'air' : u.dived ? 'deep' : isShip(u.kind) || u.rowing ? 'sea' : u.burrowed ? 'below' : 'ground');
/** Osuuko ase rakennuksiin. */
export const hitsBuildings = (weapon: Weapon): boolean => weapon.building > 0;
/** Ilmassa, kyydissä tai vedessä: ei kävele maassa, joten ei huku, ei jätä jälkiä eikä hidastu mudassa. */
export const offGround = (u: Placed): boolean => flies(u.kind) || Boolean(u.aboard) || isShip(u.kind) || Boolean(u.rowing);
/** Kulkutapa: lentävä lentää, laiva purjehtii, kaivautunut kaivaa, Saariston lähetti ja scout soutavat tarvittaessa, muut kävelevät. */
const HULL = Object.fromEntries((Object.keys(STATS) as UnitKind[]).map((k) => [k, flies(k) ? 'fly' : isShip(k) ? 'sail' : null])) as Record<UnitKind, 'fly' | 'sail' | null>; // kysytään joka joukolta monta kertaa askeleessa
export const wayOf = (u: Placed): Way => HULL[u.kind] ?? (u.burrowed ? 'dig' : u.oars ? 'row' : u.wade || u.wading ? 'wade' : 'walk');
/** Alussa saapuva oppilas (safe) pysyy scoutin vauhdissa perille asti. */
export const speedOf = (u: Placed): number => (u.burrowed ? BURROW_SPEED : u.rowing ? ROW_SPEED / TPS : STATS[u.safe ? 'scout' : u.kind].speed * (u.shieldWall ? SHIELD_WALL.speed : 1) * (u.wading ? WADING.speed : 1));
/** Lyöntietäisyys kohteen keskipisteeseen: laivaa lyödään sen kyljestä, joka on lähempänä kuin keskipiste. */
const SHIP_HULL = 0.5;
export const SPOT_SLACK = 0.2; // lyöntipaikkaan (path.ts, strikeSpot) ei aina mahdu tarkasti
export const strikeRange = (gun: Weapon, t: { kind: UnitKind }): number => gun.range + (gun.look === 'melee' && isShip(t.kind) ? SHIP_HULL : 0);
/** Kahlaako joukkolaji rantaveteen: kaikki maajoukot paitsi pyörillä kulkevat (käyttäjän päätös 23.12.2026). */
export const canWade = (k: UnitKind): boolean => !flies(k) && !isShip(k) && k !== 'catapult' && k !== 'powderCart';
/** Lyökö joukkolaji laivaa rannasta tai rantavedestä: maassa kulkevat lyövät joukot. Ampujat ampuvat laivaa maalta. */
export const strikesFromShore = (k: UnitKind): boolean => canWade(k) && STATS[k].weapon?.look === 'melee';

/** Panssarin läpi pääsevä osuus vahingosta. */
export const armorFactor = (armor: number): number => 1 - (0.06 * armor) / (1 + 0.06 * armor);

/** Yhden puolen yksiköiden arvot, joihin faction ja kehitys vaikuttavat. */
export interface Power { hp: number; armor: number; damage: number; weapon: Weapon | null } // weapon = STATS-taulun ase, tai siitä kopio, kun kehitys pidentää kantamaa
export type PowerTable = Record<UnitKind, Power>;
export const EVEN: Multipliers = { hp: 1, damage: 1 };
export interface Multipliers { hp: number; damage: number }

export function powerTable(m: Multipliers, levels: Record<UpgradeKind, number>): PowerTable {
  const out = {} as PowerTable;
  for (const kind of Object.keys(STATS) as UnitKind[]) {
    const s = STATS[kind], soldier = hasFactionStats(kind);
    const special = isTrainable(kind) && TRAINING[kind].faction !== undefined;
    const f = soldier && !special ? m : EVEN;
    const own = usesBow(kind) ? levels.arrows * UPGRADE_STEP.arrows : kind === 'catapult' ? levels.siege * UPGRADE_STEP.siege : 0;
    out[kind] = {
      hp: SAME_HP.has(kind) ? s.hp : Math.round(s.hp * f.hp),
      armor: s.armor + (soldier ? levels.armor * UPGRADE_STEP.armor : 0),
      damage: f.damage * (soldier ? 1 + levels.weapons * UPGRADE_STEP.weapons + own : 1),
      weapon: usesBow(kind) && s.weapon && levels.bows > 0 ? { ...s.weapon, range: s.weapon.range + levels.bows * UPGRADE_STEP.bows } : s.weapon,
    };
  }
  return out;
}
export const multipliersOf = (f: Faction): Multipliers => FACTIONS[f];
