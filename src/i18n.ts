// Kielituki (englanti ja suomi). Ei DOM-riippuvuuksia: toimii selaimessa, palvelimella ja testeissä.
import { T, type BuildingKind, type ClimatePace, type Faction, type MapKind, type MapSizeKey, type ResearchKind, type Season, type SpectatorMode, type SpellKind, type Stance, type TeamSpawnMode, type UnitKind, type UnitState, type UpgradeKind, type Weather } from './sim/types';

export type Lang = 'en' | 'fi';
export const DEFAULT_LANG: Lang = 'en';
export const LANGUAGES: readonly { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'fi', label: 'Suomi' },
];

let currentLang: Lang = DEFAULT_LANG;
const listeners = new Set<(lang: Lang) => void>();

export function getLang(): Lang { return currentLang; }

export function setLang(lang: Lang): void {
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  if (currentLang === lang) return;
  currentLang = lang;
  for (const fn of [...listeners]) fn(lang);
}

export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Valitsee arvon nykyisen (tai annetun) kielen mukaan. */
export const tr = <V>(en: V, fi: V, lang: Lang = currentLang): V => (lang === 'fi' ? fi : en);
/** Suuri luku ryhmiteltynä pelin kielen mukaan: 2 000 tai 2,000. Väli on sitova, jotta luku ei katkea riville. */
export const grouped = (n: number, lang: Lang = currentLang): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fi' ? '\u00a0' : ',');

/** Dynaaminen sanakirja, joka palauttaa nykyisen kielen arvon. Säilyttää yhteensopivuuden suorien vakioiden kanssa. */
export function localizedRecord<K extends string | number, V>(en: Record<K, V>, fi: Record<K, V>): Record<K, V> {
  return new Proxy(en, {
    get(_target, prop, receiver) {
      const src = currentLang === 'fi' ? fi : en;
      return Reflect.get(src, prop, receiver);
    },
    getOwnPropertyDescriptor(_target, prop) {
      const src = currentLang === 'fi' ? fi : en;
      return Reflect.getOwnPropertyDescriptor(src, prop);
    },
    ownKeys() {
      return Reflect.ownKeys(currentLang === 'fi' ? fi : en);
    },
    has(_target, prop) {
      return prop in (currentLang === 'fi' ? fi : en);
    },
  });
}

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Yhteiset pelin nimet ----

export const UNIT_NAMES_EN: Record<UnitKind, [one: string, many: string]> = {
  commander: ['king', 'kings'],
  minicommander: ['commander', 'commanders'],
  worker: ['worker', 'workers'],
  scout: ['scout', 'scouts'],
  messenger: ['messenger', 'messengers'],
  swordsman: ['swordsman', 'swordsmen'],
  spearman: ['spearman', 'spearmen'],
  archer: ['archer', 'archers'],
  cavalry: ['cavalry', 'cavalry'],
  catapult: ['catapult', 'catapults'],
  giant: ['giant', 'giants'],
  flyingWagon: ['flying wagon', 'flying wagons'],
  spy: ['spy', 'spies'],
  mole: ['M.O.L.E', 'M.O.L.E.s'],
  sorcerer: ['sorcerer', 'sorcerers'],
  decoy: ['decoy', 'decoys'],
  fighter: ['fighter', 'fighters'],
  bomber: ['bomber', 'bombers'],
  airTransport: ['air transport', 'air transports'],
  transportShip: ['transport ship', 'transport ships'],
  fighterShip: ['fighter ship', 'fighter ships'],
  antiAirShip: ['anti-air ship', 'anti-air ships'],
  battleship: ['battleship', 'battleships'],
  flagship: ['flagship', 'flagships'],
  fireShip: ['fire ship', 'fire ships'],
  submarine: ['submarine', 'submarines'],
  scoutPlane: ['scout plane', 'scout planes'],
  scoutShip: ['scout ship', 'scout ships'],
  shieldBearer: ['shield bearer', 'shield bearers'],
  centaur: ['centaur', 'centaurs'],
  powderCart: ['powder cart', 'powder carts'],
  minelayer: ['minelayer', 'minelayers'],
  pigeon: ['carrier pigeon', 'carrier pigeons'],
  griffinRider: ['griffin rider', 'griffin riders'],
  weatherMage: ['weather mage', 'weather mages'],
  necromancer: ['necromancer', 'necromancers'],
  apprentice: ["sorcerer's apprentice", "sorcerer's apprentices"],
  skeleton: ['skeleton', 'skeletons'],
  skeletonArcher: ['skeleton archer', 'skeleton archers'],
  skeletonRider: ['skeleton rider', 'skeleton riders'],
};

export const UNIT_NAMES_FI: Record<UnitKind, [one: string, many: string]> = {
  commander: ['kuningas', 'kuningasta'],
  minicommander: ['komentaja', 'komentajaa'],
  worker: ['työläinen', 'työläistä'],
  scout: ['tiedustelija', 'tiedustelijaa'],
  messenger: ['viestinviejä', 'viestinviejää'],
  swordsman: ['miekkamies', 'miekkamiestä'],
  spearman: ['keihäsmies', 'keihäsmiestä'],
  archer: ['jousimies', 'jousimiestä'],
  cavalry: ['ratsumies', 'ratsumiestä'],
  catapult: ['katapultti', 'katapulttia'],
  giant: ['jätti', 'jättiä'],
  flyingWagon: ['lentävä vaunu', 'lentävää vaunua'],
  spy: ['vakooja', 'vakoojaa'],
  mole: ['M.O.L.E', 'M.O.L.E:a'],
  sorcerer: ['velho', 'velhoa'],
  decoy: ['valejoukko', 'valejoukkoa'],
  fighter: ['hävittäjä', 'hävittäjää'],
  bomber: ['pommittaja', 'pommittajaa'],
  airTransport: ['ilmakuljetus', 'ilmakuljetusta'],
  transportShip: ['kuljetuslaiva', 'kuljetuslaivaa'],
  fighterShip: ['hävittäjälaiva', 'hävittäjälaivaa'],
  antiAirShip: ['ilmatorjuntalaiva', 'ilmatorjuntalaivaa'],
  battleship: ['taistelulaiva', 'taistelulaivaa'],
  flagship: ['lippulaiva', 'lippulaivaa'],
  fireShip: ['tulilaiva', 'tulilaivaa'],
  submarine: ['sukellusvene', 'sukellusvenettä'],
  scoutPlane: ['tiedustelukone', 'tiedustelukonetta'],
  scoutShip: ['tiedustelulaiva', 'tiedustelulaivaa'],
  shieldBearer: ['kilpimies', 'kilpimiestä'],
  centaur: ['kentauri', 'kentauria'],
  powderCart: ['ruutikärry', 'ruutikärryä'],
  minelayer: ['miinalaiva', 'miinalaivaa'],
  pigeon: ['viestikyyhky', 'viestikyyhkyä'],
  griffinRider: ['griippiratsastaja', 'griippiratsastajaa'],
  weatherMage: ['säävelho', 'säävelhoa'],
  necromancer: ['manaaja', 'manaajaa'],
  apprentice: ['velhon oppilas', 'velhon oppilasta'],
  skeleton: ['luuranko', 'luurankoa'],
  skeletonArcher: ['luurankojousimies', 'luurankojousimiestä'],
  skeletonRider: ['luurankoratsastaja', 'luurankoratsastajaa'],
};

export const unitName = (k: UnitKind, many = false, lang: Lang = currentLang): string =>
  (lang === 'fi' ? UNIT_NAMES_FI : UNIT_NAMES_EN)[k][many ? 1 : 0];

export const BUILDING_NAMES_EN: Record<BuildingKind, string> = {
  main: 'Town hall',
  fortress: 'Fortress',
  castle: 'Castle',
  barracks: 'Barracks',
  farm: 'Farm',
  lumberMill: 'Lumber mill',
  blacksmith: 'Blacksmith',
  stable: 'Stable',
  workshop: 'Workshop',
  manaFountain: 'Magical sanctum',
  futuristicTech: 'Technologia futuristica',
  scoutTower: 'Scout tower',
  archerTower: 'Archer tower',
  cannonTower: 'Cannon tower',
  wall: 'Wall',
  gate: 'Gate',
  airComplex: 'Air complex',
  rocketTower: 'Rocket tower',
  shipyard: 'Shipyard',
  knowledgeTower: 'The tower of knowledge',
};

export const BUILDING_NAMES_FI: Record<BuildingKind, string> = {
  main: 'Päärakennus',
  fortress: 'Linnoitus',
  castle: 'Linna',
  barracks: 'Parakit',
  farm: 'Maatila',
  lumberMill: 'Saha',
  blacksmith: 'Sepän paja',
  stable: 'Talli',
  workshop: 'Työpaja',
  manaFountain: 'Taian pyhäkkö',
  futuristicTech: 'Technologia futuristica',
  scoutTower: 'Tähystystorni',
  archerTower: 'Jousitorni',
  cannonTower: 'Tykkitorni',
  wall: 'Muuri',
  gate: 'Portti',
  airComplex: 'Ilmakeskus',
  rocketTower: 'Ilotulitustorni',
  shipyard: 'Telakka',
  knowledgeTower: 'Viisaiden torni',
};

export const buildingName = (k: BuildingKind, lang: Lang = currentLang): string =>
  (lang === 'fi' ? BUILDING_NAMES_FI : BUILDING_NAMES_EN)[k];

/** Rakennuksen nimi lauseen keskellä: erisnimi Technologia futuristica säilyttää ison alkukirjaimen, ja englannin The jää pois. */
export const buildingInline = (k: BuildingKind, lang: Lang = currentLang): string => {
  const n = buildingName(k, lang);
  return k === 'futuristicTech' ? n : n.toLowerCase().replace(/^the /, '');
};

const NEEDED_FI: Record<BuildingKind, string> = {
  main: 'päärakennuksen',
  fortress: 'linnoituksen',
  castle: 'linnan',
  barracks: 'parakit',
  farm: 'maatilan',
  lumberMill: 'sahan',
  blacksmith: 'sepän pajan',
  stable: 'tallin',
  workshop: 'työpajan',
  manaFountain: 'taian pyhäkön',
  futuristicTech: 'Technologia futuristican',
  scoutTower: 'tähystystornin',
  archerTower: 'jousitornin',
  cannonTower: 'tykkitornin',
  wall: 'muurin',
  gate: 'portin',
  airComplex: 'ilmakeskuksen',
  rocketTower: 'ilotulitustornin',
  shipyard: 'telakan',
  knowledgeTower: 'viisaiden tornin',
};

export const requiresBuildingText = (b: BuildingKind | readonly BuildingKind[], lang: Lang = currentLang): string => {
  const names = (typeof b === 'string' ? [b] : b).map((k) => (lang === 'fi' ? NEEDED_FI[k] : buildingInline(k, 'en')));
  const list = names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${lang === 'fi' ? 'ja' : 'and'} ${names.at(-1)}`;
  return `${lang === 'fi' ? 'Vaatii' : 'Requires'} ${list}`;
};

const HOUSE_WORDS_FI: Record<BuildingKind, [string, string]> = {
  main: ['päärakennus', 'päärakennusta'],
  fortress: ['linnoitus', 'linnoitusta'],
  castle: ['linna', 'linnaa'],
  barracks: ['parakit', 'parakkia'],
  farm: ['maatila', 'maatilaa'],
  lumberMill: ['saha', 'sahaa'],
  blacksmith: ['sepän paja', 'sepän pajaa'],
  stable: ['talli', 'tallia'],
  workshop: ['työpaja', 'työpajaa'],
  manaFountain: ['taian pyhäkkö', 'taian pyhäkköä'],
  futuristicTech: ['Technologia futuristica', 'Technologia futuristicaa'],
  scoutTower: ['tähystystorni', 'tähystystornia'],
  archerTower: ['jousitorni', 'jousitornia'],
  cannonTower: ['tykkitorni', 'tykkitornia'],
  wall: ['muuri', 'muuria'],
  gate: ['portti', 'porttia'],
  airComplex: ['ilmakeskus', 'ilmakeskusta'],
  rocketTower: ['ilotulitustorni', 'ilotulitustornia'],
  shipyard: ['telakka', 'telakkaa'],
  knowledgeTower: ['viisaiden torni', 'viisaiden tornia'],
};

const HOUSE_WORDS_EN: Record<BuildingKind, [string, string]> = {
  main: ['town hall', 'town halls'],
  fortress: ['fortress', 'fortresses'],
  castle: ['castle', 'castles'],
  barracks: ['barracks', 'barracks'],
  farm: ['farm', 'farms'],
  lumberMill: ['lumber mill', 'lumber mills'],
  blacksmith: ['blacksmith', 'blacksmiths'],
  stable: ['stable', 'stables'],
  workshop: ['workshop', 'workshops'],
  manaFountain: ['magical sanctum', 'magical sanctums'],
  futuristicTech: ['Technologia futuristica', 'Technologia futuristica'],
  scoutTower: ['scout tower', 'scout towers'],
  archerTower: ['archer tower', 'archer towers'],
  cannonTower: ['cannon tower', 'cannon towers'],
  wall: ['wall', 'walls'],
  gate: ['gate', 'gates'],
  airComplex: ['air complex', 'air complexes'],
  rocketTower: ['rocket tower', 'rocket towers'],
  shipyard: ['shipyard', 'shipyards'],
  knowledgeTower: ['tower of knowledge', 'towers of knowledge'],
};

export const SPELL_NAMES_EN: Record<SpellKind, string> = {
  mindControl: 'Mind control',
  cloak: 'Invisibility',
  heal: 'Heal',
  fireball: 'Fireball',
  iceBridge: 'Ice bridge',
  fog: 'Fog',
  mud: 'Mud',
  headwind: 'Headwind',
  lightning: 'Lightning',
  raiseDead: 'Raise dead',
  corpseBlast: 'Corpse blast',
  deadMemory: 'Memory of the dead',
};

export const SPELL_NAMES_FI: Record<SpellKind, string> = {
  mindControl: 'Mielenhallinta',
  cloak: 'Näkymättömyys',
  heal: 'Parannus',
  fireball: 'Tulipallo',
  iceBridge: 'Jääsilta',
  fog: 'Sumu',
  mud: 'Muta',
  headwind: 'Vastatuuli',
  lightning: 'Salama',
  raiseDead: 'Nosta kaatunut',
  corpseBlast: 'Ruumiin räjäytys',
  deadMemory: 'Kuolleen muisti',
};

export const FACTION_NAMES_COMMON: Record<Faction, string> = { brute: 'Brute', noble: 'Noble' };

export const UPGRADE_NAMES_EN: Record<UpgradeKind, string> = { weapons: 'Weapons', armor: 'Armor', siege: 'Catapults', bows: 'Bows', arrows: 'Arrows' };
export const UPGRADE_NAMES_FI: Record<UpgradeKind, string> = { weapons: 'Aseet', armor: 'Haarniskat', siege: 'Katapultit', bows: 'Jouset', arrows: 'Nuolet' };
export const UPGRADE_GENITIVE_FI: Record<UpgradeKind, string> = { weapons: 'Aseiden', armor: 'Haarniskojen', siege: 'Katapulttien', bows: 'Jousien', arrows: 'Nuolten' };
export const RESEARCH_NAMES_EN: Record<ResearchKind, string> = {
  explosives: 'Explosives', beasts: 'Beast taming', forbiddenMagic: 'Forbidden magic', heavyShips: 'Heavy ships', diving: 'Diving',
};
export const RESEARCH_NAMES_FI: Record<ResearchKind, string> = {
  explosives: 'Räjähteet', beasts: 'Petojen kesytys', forbiddenMagic: 'Kielletyt taiat', heavyShips: 'Raskaat laivat', diving: 'Sukellustekniikka',
};
export const researchName = (k: ResearchKind, lang: Lang = currentLang): string => (lang === 'fi' ? RESEARCH_NAMES_FI : RESEARCH_NAMES_EN)[k];
export const requiresResearchText = (k: ResearchKind, lang: Lang = currentLang): string =>
  lang === 'fi' ? `Vaatii kehityksen: ${researchName(k, 'fi')}` : `Requires research: ${researchName(k, 'en')}`;

export const TERRAIN_NAMES_EN: Record<number, string> = {
  [T.GRASS]: 'Grass', [T.FOREST]: 'Forest', [T.MOUNTAIN]: 'Mountain',
  [T.WATER]: 'Water', [T.BRIDGE]: 'Bridge', [T.ICE]: 'Ice', [T.UNKNOWN]: 'Blank',
};
export const TERRAIN_NAMES_FI: Record<number, string> = {
  [T.GRASS]: 'Ruoho', [T.FOREST]: 'Metsä', [T.MOUNTAIN]: 'Vuori',
  [T.WATER]: 'Vesi', [T.BRIDGE]: 'Silta', [T.ICE]: 'Jää', [T.UNKNOWN]: 'Tyhjä',
};

const GROUND_PART_FI: Record<number, string> = {
  [T.GRASS]: 'ruohoa', [T.FOREST]: 'metsää', [T.MOUNTAIN]: 'vuorta',
  [T.WATER]: 'vettä', [T.BRIDGE]: 'siltaa', [T.ICE]: 'jäätä', [T.UNKNOWN]: 'tyhjää',
};
const GROUND_LOWER_EN: Record<number, string> = {
  [T.GRASS]: 'grass', [T.FOREST]: 'forest', [T.MOUNTAIN]: 'mountain',
  [T.WATER]: 'water', [T.BRIDGE]: 'bridge', [T.ICE]: 'ice', [T.UNKNOWN]: 'blank',
};

export const SPEED_LABELS_EN: Record<number, string> = { 0.5: 'Slow', 1: 'Normal', 1.5: 'Fast', 2: 'Very fast' };
export const SPEED_LABELS_FI: Record<number, string> = { 0.5: 'Hidas', 1: 'Normaali', 1.5: 'Nopea', 2: 'Hyvin nopea' };
export const speedLabel = (v: number, lang: Lang = currentLang): string =>
  (lang === 'fi' ? SPEED_LABELS_FI : SPEED_LABELS_EN)[v] ?? `${v}×`;

export const MAP_SIZE_NAMES_EN: Record<MapSizeKey, string> = {
  small: 'Small', medium: 'Medium', large: 'Large', huge: 'Very large', massive: 'Massive',
};
export const MAP_SIZE_NAMES_FI: Record<MapSizeKey, string> = {
  small: 'Pieni', medium: 'Keskikoko', large: 'Suuri', huge: 'Hyvin suuri', massive: 'Massiivinen',
};

export const TEAM_SPAWN_NAMES_EN: Record<TeamSpawnMode, string> = {
  sides: 'Teams on opposite sides', random: 'Random spawns',
};
export const TEAM_SPAWN_NAMES_FI: Record<TeamSpawnMode, string> = {
  sides: 'Tiimit omilla puolillaan', random: 'Satunnaiset paikat',
};

export const SPECTATOR_MODE_NAMES_EN: Record<SpectatorMode, string> = {
  omniscient: 'Full map', own: 'Own map', follow: 'Player view',
};
export const SPECTATOR_MODE_NAMES_FI: Record<SpectatorMode, string> = {
  omniscient: 'Koko kartta', own: 'Oma kartta', follow: 'Pelaajan näkymä',
};

// ---- Vuodenajat ja päivä–yö ----

export const SEASON_NAMES_EN: Record<Season, string> = {
  summer: 'Summer', autumn: 'Autumn', winter: 'Winter', spring: 'Spring',
};
export const SEASON_NAMES_FI: Record<Season, string> = {
  summer: 'Kesä', autumn: 'Syksy', winter: 'Talvi', spring: 'Kevät',
};
export const SEASON_NAMES: Record<Season, string> = localizedRecord(SEASON_NAMES_EN, SEASON_NAMES_FI);
export const seasonName = (s: Season, lang: Lang = currentLang): string =>
  (lang === 'fi' ? SEASON_NAMES_FI : SEASON_NAMES_EN)[s];

export type DayPhaseKey = 'day' | 'night' | 'dawn' | 'dusk';
export const DAY_PHASE_LABELS_EN: Record<DayPhaseKey, string> = {
  day: 'Day', night: 'Night', dawn: 'Dawn', dusk: 'Dusk',
};
export const DAY_PHASE_LABELS_FI: Record<DayPhaseKey, string> = {
  day: 'Päivä', night: 'Yö', dawn: 'Aamunkoitto', dusk: 'Iltahämärä',
};
export const DAY_PHASE_LABELS: Record<DayPhaseKey, string> = localizedRecord(DAY_PHASE_LABELS_EN, DAY_PHASE_LABELS_FI);
export const dayPhaseLabel = (k: DayPhaseKey, lang: Lang = currentLang): string =>
  (lang === 'fi' ? DAY_PHASE_LABELS_FI : DAY_PHASE_LABELS_EN)[k];

export const WEATHER_LABELS_EN: Record<Weather, string> = {
  clear: 'Clear', fog: 'Rain & fog', snow: 'Snowfall',
};
export const WEATHER_LABELS_FI: Record<Weather, string> = {
  clear: 'Selkeä', fog: 'Sade ja sumu', snow: 'Lumisade',
};
export const weatherLabel = (w: Weather, lang: Lang = currentLang): string =>
  (lang === 'fi' ? WEATHER_LABELS_FI : WEATHER_LABELS_EN)[w];

export const thawWarningLabel = (lang: Lang = currentLang): string => tr('Ice thawing!', 'Jää sulaa!', lang);

export const CLIMATE_PACE_NAMES_EN: Record<ClimatePace, string> = {
  short: 'Short', normal: 'Normal', long: 'Long',
};
export const CLIMATE_PACE_NAMES_FI: Record<ClimatePace, string> = {
  short: 'Lyhyt', normal: 'Normaali', long: 'Pitkä',
};
export const CLIMATE_PACE_NAMES: Record<ClimatePace, string> = localizedRecord(CLIMATE_PACE_NAMES_EN, CLIMATE_PACE_NAMES_FI);
export const CLIMATE_LABELS_EN = {
  seasons: 'Seasons', dayNight: 'Day & night', on: 'On', off: 'Off',
  startSeason: 'Starting season', seasonFixed: 'Season',
  startTime: 'Starting time', timeFixed: 'Time of day',
  cycleLength: 'Cycle length',
} as const;
export const CLIMATE_LABELS_FI = {
  seasons: 'Vuodenajat', dayNight: 'Päivä ja yö', on: 'Päällä', off: 'Pois',
  startSeason: 'Aloitusvuodenaika', seasonFixed: 'Vuodenaika',
  startTime: 'Aloitusaika', timeFixed: 'Vuorokaudenaika',
  cycleLength: 'Syklin kesto',
} as const;
export const CLIMATE_LABELS: Record<keyof typeof CLIMATE_LABELS_EN, string> = localizedRecord(CLIMATE_LABELS_EN, CLIMATE_LABELS_FI);
export const onOffLabel = (on: boolean, lang: Lang = currentLang): string =>
  (on ? tr('On', 'Päällä', lang) : tr('Off', 'Pois', lang));

// ---- Karttatyyppi: Manner ja Saaristo ----

export const MAP_KIND_NAMES_EN: Record<MapKind, string> = { classic: 'Continent', archipelago: 'Archipelago' };
export const MAP_KIND_NAMES_FI: Record<MapKind, string> = { classic: 'Manner', archipelago: 'Saaristo' };
export const MAP_KIND_NAMES: Record<MapKind, string> = localizedRecord(MAP_KIND_NAMES_EN, MAP_KIND_NAMES_FI);
export const mapKindName = (k: MapKind, lang: Lang = currentLang): string =>
  (lang === 'fi' ? MAP_KIND_NAMES_FI : MAP_KIND_NAMES_EN)[k];
export const MAP_KIND_TEXTS_EN = {
  map: 'Map',
  classicHelp: 'One landmass with rivers and bridges.',
  archipelagoHelp: 'Open sea and separate islands. Everyone starts on their own island. There are always two more starting islands than players.',
  sizeRule: 'Archipelago requires at least a large map.',
  practiceRule: 'The practice enemy is not available on Archipelago.',
  sizeChanged: 'The map size changed to Large because Archipelago requires at least a large map.',
  opponentChanged: 'The opponent changed to Normal AI because the practice enemy is not available on Archipelago.',
} as const;
export const MAP_KIND_TEXTS_FI = {
  map: 'Kartta',
  classicHelp: 'Yhtenäinen maa, jossa on jokia ja siltoja.',
  archipelagoHelp: 'Avomerta ja erillisiä saaria. Jokainen aloittaa omalta saareltaan. Aloitussaaria on aina kaksi enemmän kuin pelaajia.',
  sizeRule: 'Saaristo vaatii vähintään suuren kartan.',
  practiceRule: 'Harjoitusvihollinen ei ole käytettävissä Saaristossa.',
  sizeChanged: 'Kartan koko vaihtui suureksi, koska Saaristo vaatii vähintään suuren kartan.',
  opponentChanged: 'Vastustajaksi vaihtui tavallinen tekoäly, koska harjoitusvihollinen ei ole käytettävissä Saaristossa.',
} as const;
export const MAP_KIND_TEXTS: Record<keyof typeof MAP_KIND_TEXTS_EN, string> = localizedRecord(MAP_KIND_TEXTS_EN, MAP_KIND_TEXTS_FI);
/** Simulaation virhe Saariston rajoista (createScenario) nykyisellä kielellä. null, jos teksti on jokin muu. */
export function mapKindErrorText(raw: string, lang: Lang = currentLang): string | null {
  const key = (['sizeRule', 'practiceRule'] as const).find((k) => MAP_KIND_TEXTS_FI[k] === raw || MAP_KIND_TEXTS_EN[k] === raw);
  return key ? (lang === 'fi' ? MAP_KIND_TEXTS_FI : MAP_KIND_TEXTS_EN)[key] : null;
}

/** Tulitilat (BAR-tyyli). Yksi nappi ja yksi näppäin kiertää ne, joten tiloilla ei ole omia näppäimiä. */
export const STANCE_LABELS_EN: Record<Stance, { label: string; help: string }> = {
  fireAtWill: { label: 'Fire at will', help: 'Attacks any nearby enemy and helps nearby allies.' },
  whenAttacked: { label: 'Defend', help: 'Fights back when attacked and defends nearby allies and buildings. The king only fights back when hurt.' },
  dontAttack: { label: "Don't attack", help: 'Does not fight.' },
};
export const STANCE_LABELS_FI: Record<Stance, { label: string; help: string }> = {
  fireAtWill: { label: 'Hyökkää vapaasti', help: 'Hyökkää jokaisen lähelle tulevan vihollisen kimppuun ja auttaa lähellä olevia omia.' },
  whenAttacked: { label: 'Puolustaudu', help: 'Lyö takaisin ja puolustaa lähellä olevia omia joukkoja ja rakennuksia. Kuningas lyö takaisin vain, kun häntä itseään vahingoitetaan.' },
  dontAttack: { label: 'Älä hyökkää', help: 'Ei taistele.' },
};

// ---- Verkkovirheet ----

export type NetErrorKey =
  | 'badMessage' | 'noRoom' | 'full' | 'started' | 'gone' | 'tooMany' | 'slow' | 'notAllowed' | 'notReady' | 'failed'
  | 'replaced' | 'flood' | 'noConnect' | 'lost' | 'outdated' | 'hostClosed' | 'hostLost' | 'restoreFailed';

const NET_ERRORS_EN: Record<NetErrorKey, string> = {
  badMessage: 'The server could not understand the message.',
  noRoom: 'No room found with that code. Check the code.',
  full: 'The room is full.',
  started: 'A match is already in progress in this room.',
  gone: 'The room no longer exists.',
  tooMany: 'The server has too many rooms right now. Try again later.',
  slow: 'You are sending commands too fast, so some were skipped.',
  notAllowed: 'That cannot be done right now.',
  notReady: 'Everyone must be ready first. Changing the match settings clears the others\' ready state.',
  failed: 'Could not start the match.',
  replaced: 'The game was opened in another window.',
  flood: 'The server closed the connection due to too many messages.',
  noConnect: 'Could not connect to the server.',
  lost: 'Connection to the server was lost.',
  outdated: 'The game has been updated. Reload the page.',
  hostClosed: 'The host closed the room.',
  hostLost: 'The host did not return, so the match ended.',
  restoreFailed: 'The unfinished match could not be restored.',
};

const NET_ERRORS_FI: Record<NetErrorKey, string> = {
  badMessage: 'Palvelin ei ymmärtänyt viestiä.',
  noRoom: 'Tällä koodilla ei löydy huonetta. Tarkista koodi.',
  full: 'Huone on täynnä.',
  started: 'Huoneessa on jo ottelu käynnissä.',
  gone: 'Huonetta ei enää ole.',
  tooMany: 'Palvelimella on jo liian monta huonetta. Yritä myöhemmin uudestaan.',
  slow: 'Lähetät käskyjä liian nopeasti, joten osa jäi tekemättä.',
  notAllowed: 'Tätä ei voi tehdä nyt.',
  notReady: 'Kaikki eivät ole vielä valmiita. Ottelun asetusten muutos nollaa muiden valmiuden.',
  failed: 'Ottelua ei voitu aloittaa.',
  replaced: 'Peli avattiin toisessa ikkunassa.',
  flood: 'Palvelin katkaisi yhteyden liian monen viestin takia.',
  noConnect: 'Palvelimeen ei saada yhteyttä.',
  lost: 'Yhteys palvelimeen katkesi.',
  outdated: 'Peli on päivittynyt. Lataa sivu uudestaan.',
  hostClosed: 'Huoneen luoja sulki huoneen.',
  hostLost: 'Huoneen luoja ei palannut, joten ottelu päättyi.',
  restoreFailed: 'Kesken jäänyttä ottelua ei voitu palauttaa.',
};

export const netErrorText = (key: NetErrorKey, lang: Lang = currentLang): string =>
  (lang === 'fi' ? NET_ERRORS_FI : NET_ERRORS_EN)[key];

const NET_ERROR_BY_TEXT = new Map<string, NetErrorKey>([
  ...(Object.entries(NET_ERRORS_FI) as [NetErrorKey, string][]).map(([k, v]): [string, NetErrorKey] => [v, k]),
  ...(Object.entries(NET_ERRORS_EN) as [NetErrorKey, string][]).map(([k, v]): [string, NetErrorKey] => [v, k]),
]);

export function translateNetError(raw: string, lang: Lang = currentLang): string {
  const k = NET_ERROR_BY_TEXT.get(raw);
  return k ? netErrorText(k, lang) : raw;
}

// ---- Simulaation lokiviestit ----

export type LogMsg =
  | { k: 'openingScout' }
  | { k: 'playerEliminated'; name: string }
  | { k: 'victory' }
  | { k: 'defeat' }
  | { k: 'courierSent'; query: boolean }
  | { k: 'noFreeMessengers' }
  | { k: 'ferryNoShore' } | { k: 'ferryNoMessenger' } | { k: 'ferryComing' } | { k: 'ferryComingAir' }
  | { k: 'noFreeCarrier' } // autolautta: toiselle saarelle lähteville ei ole vapaata kuljetusta
  | { k: 'ferryLate' } // autolautta ei tullut ajoissa: joukot jatkavat ilman sitä
  | { k: 'orderMissed'; count: number } // jonokäsky tuli perille vasta, kun laiva oli jo vienyt joukon pois
  | { k: 'ferryEmpty' } // autolautta tuli noutorantaan, mutta kukaan ei tullut kyytiin: se palaa lähtöpaikkaansa
  | { k: 'holdLost'; gold: number; wood: number } // kuljetus tuhoutui, ja sen ruumassa olleet työläisten kuormat menetettiin
  | { k: 'kingOnlyMain' }
  | { k: 'needBuilding'; building: BuildingKind }
  | { k: 'cantBuildThere' }
  | { k: 'donated'; what: 'gold' | 'wood'; amount: number; name?: string } // name = vastaanottaja
  | { k: 'receivedDonation'; what: 'gold' | 'wood'; amount: number; name?: string } // name = lahjoittaja
  | { k: 'allyKingFell'; last: boolean } // last = lukijan kuningas on puolensa viimeinen
  | { k: 'kingFellPlayOn' }
  | { k: 'allyLeft' }
  | { k: 'leftSpectateAlly' }
  | { k: 'kingFellEliminated' }
  | { k: 'unitLost'; kind: UnitKind; machine: boolean }
  | { k: 'unitPresumedDead'; kind: UnitKind; machine: boolean }
  | { k: 'pathBlocked'; who: 'commander' | 'minicommander' | 'unit' }
  | { k: 'controlEnded' }
  | { k: 'preyCaught'; kind: UnitKind } // velhon automaattihallinta otti tiedon kantajan
  | { k: 'promoted' }
  | { k: 'promoteLack'; gold: number; wood: number; food: number }
  | { k: 'sketchReturned'; kind: UnitKind; newMarks: number }
  | { k: 'kingAttacked' }
  | { k: 'enemiesNearBase' }
  | { k: 'enemiesNearKing' }
  | { k: 'enemiesNearUnits' }
  | { k: 'enemyKingFell'; name: string }
  | { k: 'wallBreached'; what: BuildingKind }
  | { k: 'researched'; research: UpgradeKind; level: number }
  | { k: 'learned'; research: ResearchKind }
  | { k: 'spyExposed' }
  | { k: 'buildingDone'; what: BuildingKind }
  | { k: 'buildingDestroyed'; what: BuildingKind }
  | { k: 'buildingDismantled'; what: BuildingKind; wood: number }
  | { k: 'buildingAttacked'; what: BuildingKind }
  | { k: 'allyAttacks'; name: string; what?: BuildingKind; unit?: UnitKind } // liittolainen tuhoaa lukijan rakennusta tai joukkoa
  | { k: 'cantRaze' }
  | { k: 'mineDepleted'; big: boolean }
  | { k: 'lackResource'; res: 'gold' | 'wood'; what: BuildingKind; gold: number; wood: number }
  | { k: 'buildingRequires'; what: BuildingKind; need: BuildingKind }
  | { k: 'siteOccupied' }
  | { k: 'siteUnreachable' }
  | { k: 'noShore' }
  | { k: 'repairLack' }
  | { k: 'manaLack' }
  | { k: 'mindControlDecoy' }
  | { k: 'noCorpse' }
  | { k: 'skeletonLimit'; max: number }
  | { k: 'noMemory' }
  | { k: 'emptyMemory' }
  | { k: 'letterRead'; id: number; kind: UnitKind }
  | { k: 'sketchRead'; kind: UnitKind }
  | { k: 'noIceBridge' }
  | { k: 'mineFull'; big: boolean; cap: number }
  | { k: 'mineEmpty'; big: boolean }
  | { k: 'seaMineMax'; max: number }
  | { k: 'seaMineGold'; gold: number }
  | { k: 'seaMineWater' }
  | { k: 'noTrees' }
  | { k: 'courierLate' }
  | { k: 'pigeonSent' }
  | { k: 'pigeonWaits' }
  | { k: 'pigeonLate' }
  | { k: 'pigeonBack'; done: UnitKind[]; missed: UnitKind[] } // vain, menikö käsky perille
  | { k: 'letterFound'; id: number; kinds: UnitKind[]; action: 'move' | 'attack' | 'stop' } // vihollisen kyyhkyn pudottama kirje luettiin
  | { k: 'courierDelivered'; count: number }
  | { k: 'courierReport'; state: UnitState; count: number; left: number }
  | { k: 'courierLostUnits'; count: number }
  | { k: 'seasonSummer' }
  | { k: 'seasonAutumn' }
  | { k: 'seasonWinter' }
  | { k: 'seasonSpring' }
  | { k: 'iceThawWarning' }
  | { k: 'iceThawed' }
  | { k: 'unitDrowned'; kind: UnitKind }
  | { k: 'dawnBroke' }
  | { k: 'nightFell' }
  | { k: 'campRaid'; raid: 'land' | 'air' } // erikoisjoukkotutoriaalin hyökkäykset leiristä ja ilmasta
  | { k: 'seaRaid'; raid: 'ships' | 'air' | 'landing'; gold: boolean }; // saaristotutoriaalin lopputaistelu; gold = maihinnousu kultasaarelle

const COURIER_STATE_FI: Record<UnitState, [string, string]> = {
  blocked: ['joukko oli pysähtynyt, reitti oli poikki', 'joukkoa oli pysähtynyt, reitti oli poikki'],
  fighting: ['joukko oli taistelussa', 'joukkoa oli taistelussa'],
  moving: ['joukko oli matkalla', 'joukkoa oli matkalla'],
  idle: ['joukko oli paikallaan', 'joukkoa oli paikallaan'],
};
const COURIER_STATE_EN: Record<UnitState, [string, string]> = {
  blocked: ['a unit was stopped, path blocked', 'units were stopped, path blocked'],
  fighting: ['a unit was in combat', 'units were in combat'],
  moving: ['a unit was on the move', 'units were on the move'],
  idle: ['a unit was idle', 'units were idle'],
};

const BOT_LEVELS: Record<string, string> = { easy: 'helppo', normal: 'tavallinen', hard: 'vaikea' };
/** Pelaajan nimi näytölle: botin nimen perässä oleva taso (bot-names.ts, botTitle) lukijan kielellä. Muut nimet sellaisenaan. */
export function shownName<S extends string | undefined>(name: S, lang: Lang = currentLang): S {
  if (!name || lang !== 'fi') return name;
  return name.replace(/ \((easy|normal|hard)\)$/, (_all, level: string) => ` (${BOT_LEVELS[level]})`) as S;
}

/** Kuljetuksen ruuman kuormat tekstinä: "40 kultaa, 20 puuta". Nollat jätetään pois. */
export const holdText = (l: { gold: number; wood: number }, lang: Lang = currentLang): string => [
  l.gold > 0 ? (lang === 'fi' ? `${l.gold} kultaa` : `${l.gold} gold`) : '',
  l.wood > 0 ? (lang === 'fi' ? `${l.wood} puuta` : `${l.wood} wood`) : '',
].filter(Boolean).join(', ');

/** sea = Saariston ottelu: jää on saarten ympärillä eikä joessa. */
export function formatLogMsg(msg: LogMsg, lang: Lang = currentLang, sea = false): string {
  const fi = lang === 'fi', m: LogMsg = 'name' in msg && msg.name ? { ...msg, name: shownName(msg.name, lang) } : msg;
  switch (m.k) {
    case 'openingScout':
      return fi
        ? 'Yksi tiedustelija on palaamassa piirroksen kanssa, ja velhon oppilas tulee sen mukana. Ne tulevat perille, kun päärakennus on valmis.'
        : "A scout is returning with a sketch, and a sorcerer's apprentice is coming along. They will arrive once the town hall is built.";
    case 'playerEliminated':
      return fi ? `${m.name} on pudonnut ottelusta.` : `${m.name} has been eliminated.`;
    case 'victory':
      return fi ? 'Vihollisen kuningas on kaatunut. Voitto!' : 'The enemy king has fallen. Victory!';
    case 'defeat':
      return fi ? 'Kuningas on kaatunut. Tappio.' : 'Your king has fallen. Defeat.';
    case 'courierSent':
      return m.query
        ? (fi ? 'Viestinviejä lähti kysymään tilannetta.' : 'A messenger went to check on your units.')
        : (fi ? 'Viestinviejä lähti viemään käskyä.' : 'A messenger set off with your order.');
    case 'noFreeMessengers':
      return fi ? 'Ei vapaita viestinviejiä. Kouluta lisää päärakennuksessa.' : 'No free messengers. Train more at the town hall.';
    case 'noFreeCarrier':
      return fi ? 'Ei vapaata kuljetusalusta: joukot pääsevät vain rantaan asti.' : 'No free transport: the units can only go as far as the shore.';
    case 'ferryNoShore':
      return fi ? 'Kohdesaaren rantaa ei ole kartallasi, joten kuljetusalus ei voi viedä joukkoja sinne.' : "The target island's shore is not on your map, so no transport can take the units there.";
    case 'ferryNoMessenger':
      return fi ? 'Kuljetusalukselle ei ole vapaata viestinviejää, joten se ei tule hakemaan joukkoja. Kouluta lisää päärakennuksessa.' : 'No free messenger for the transport, so it will not come for the units. Train more at the town hall.';
    case 'ferryComing':
      return fi ? 'Kuljetusalus hakee joukot rannasta.' : 'A transport will pick the units up at the shore.';
    case 'ferryComingAir':
      return fi ? 'Ilmakuljetus hakee joukot.' : 'An air transport will pick the units up.';
    case 'ferryLate':
      return fi ? 'Kuljetusalus ei tullut ajoissa: joukot jatkavat ilman sitä.' : 'The transport did not arrive in time: the units carry on without it.';
    case 'ferryEmpty':
      return fi ? 'Lautta saapui, mutta kyytiläiset olivat jo lähteneet; se palaa lähtöpaikkaansa.' : 'The transport arrived, but its passengers had already left; it is returning to where it started.';
    case 'orderMissed':
      return fi
        ? `Käsky tuli perille myöhässä: laiva oli jo lähtenyt, joten ${m.count === 1 ? 'joukko jätti' : `${m.count} joukkoa jätti`} jonosta yhden kohdan väliin.`
        : `The order arrived late: the ship had already left, so ${m.count === 1 ? 'the unit' : `${m.count} units`} skipped one stop in the queue.`;
    case 'holdLost':
      return fi ? `Kuljetus tuhoutui, ja ruuman kuormat menetettiin: ${holdText(m, 'fi')}.` : `A transport was lost with its hold: ${holdText(m, 'en')}.`;
    case 'kingOnlyMain':
      return fi ? 'Kuningas voi aloittaa vain päärakennuksen.' : 'The king can only start a town hall.';
    case 'needBuilding':
      return fi
        ? `Tarvitset ensin rakennuksen: ${buildingName(m.building, 'fi')}.`
        : `You need another building first: ${buildingName(m.building, 'en')}.`;
    case 'cantBuildThere':
      return fi ? 'Siihen ei voi rakentaa.' : 'Cannot build there.';
    case 'donated':
      if (m.name) {
        return fi
          ? `Liittolaisesi ${m.name} sai sinulta ${m.amount} ${m.what === 'gold' ? 'kultaa' : 'puuta'}.`
          : `You sent ${m.amount} ${m.what} to your ally ${m.name}.`;
      }
      return fi
        ? `Lahjoitit liittolaiselle ${m.amount} ${m.what === 'gold' ? 'kultaa' : 'puuta'}.`
        : `You sent ${m.amount} ${m.what} to your ally.`;
    case 'receivedDonation':
      if (m.name) {
        return fi
          ? `Liittolaisesi ${m.name} lahjoitti sinulle ${m.amount} ${m.what === 'gold' ? 'kultaa' : 'puuta'}.`
          : `Your ally ${m.name} sent you ${m.amount} ${m.what}.`;
      }
      return fi
        ? `Liittolainen lahjoitti sinulle ${m.amount} ${m.what === 'gold' ? 'kultaa' : 'puuta'}.`
        : `Your ally sent you ${m.amount} ${m.what}.`;
    case 'allyKingFell':
      if (!m.last) {
        return fi
          ? 'Liittolaisen kuningas kaatui. Liittolainen jatkaa peliä ilman kuningasta.'
          : "An ally's king has fallen. Your ally plays on without a king.";
      }
      return fi
        ? 'Liittolaisen kuningas kaatui. Liittolainen jatkaa peliä, mutta häviätte, jos sinunkin kuninkaasi kaatuu.'
        : "Your ally's king has fallen. Your ally plays on, but if your king falls too, you both lose.";
    case 'kingFellPlayOn':
      return fi
        ? 'Kuninkaasi kaatui. Voit jatkaa peliä niin kauan kuin liittolaisen kuningas elää.'
        : "Your king has fallen. You can play on as long as an ally's king lives.";
    case 'allyLeft':
      return fi
        ? 'Liittolainen lähti ottelusta. Hänen joukkonsa, rakennuksensa ja varansa siirtyivät sinulle.'
        : 'Your ally has left the match. Their units, buildings, and resources are now yours.';
    case 'leftSpectateAlly':
      return fi
        ? 'Lähdit ottelusta. Joukkosi, rakennuksesi ja varasi siirtyivät liittolaiselle.'
        : 'You have left the match. Your units, buildings, and resources now belong to your ally.';
    case 'kingFellEliminated':
      return fi
        ? 'Kuninkaasi on kaatunut. Putosit ottelusta.'
        : 'Your king has fallen. You have been eliminated.';
    case 'unitLost': {
      const name = cap(unitName(m.kind, false, lang));
      return fi
        ? `${name} ${m.machine ? 'tuhoutui' : 'kaatui'}.`
        : `${name} was ${m.machine ? 'destroyed' : 'slain'}.`;
    }
    case 'unitPresumedDead': {
      const name = cap(unitName(m.kind, false, lang));
      return fi
        ? `${name} oletetaan ${m.machine ? 'tuhoutuneeksi' : 'kuolleeksi'}.`
        : `${name} is presumed ${m.machine ? 'destroyed' : 'dead'}.`;
    }
    case 'pathBlocked':
      if (fi) {
        return m.who === 'commander' ? 'Kuningas pysähtyi: reitti on poikki.'
          : m.who === 'minicommander' ? 'Komentaja pysähtyi: reitti on poikki.'
            : 'Joukko pysähtyi: reitti on poikki.';
      }
      return m.who === 'commander' ? 'King stopped: path is blocked.'
        : m.who === 'minicommander' ? 'Commander stopped: path is blocked.'
          : 'Unit stopped: path is blocked.';
    case 'controlEnded':
      return fi ? 'Yksikön hallinta päättyi.' : 'Mind control ended.';
    case 'preyCaught':
      return fi ? `Velho kaappasi vihollisen joukon (${unitName(m.kind, false, lang)}). Väärennä klikkaamalla.`
        : `Your sorcerer captured an enemy ${unitName(m.kind, false, lang)}. Click to forge.`;
    case 'promoted':
      return fi ? 'Velhon oppilas ylennettiin velhoksi.' : "The sorcerer's apprentice is now a sorcerer.";
    case 'promoteLack':
      return fi ? `Varat eivät riitä ylennykseen: ${m.gold} kultaa, ${m.wood} puuta ja ${m.food} ruoka.`
        : `Not enough resources to promote: ${m.gold} gold, ${m.wood} wood and ${m.food} food.`;
    case 'sketchReturned': {
      const who = cap(unitName(m.kind, false, lang));
      if (fi) {
        const seen = m.newMarks === 0 ? '' : m.newMarks === 1 ? ' Siinä on yksi uusi vihollinen.' : ` Siinä on ${m.newMarks} uutta vihollista.`;
        return `${who} palasi ja toi piirroksen.${seen}`;
      }
      const seen = m.newMarks === 0 ? '' : m.newMarks === 1 ? ' It shows 1 new enemy.' : ` It shows ${m.newMarks} new enemies.`;
      return `${who} returned with a sketch.${seen}`;
    }
    case 'kingAttacked':
      return fi ? 'Kuninkaan kimppuun on hyökätty!' : 'Your king is under attack!';
    case 'enemiesNearBase':
      return fi ? 'Tukikohdan lähellä näkyy vihollisia.' : 'Enemies spotted near your base.';
    case 'enemiesNearUnits':
      return fi ? 'Joukkojesi lähellä näkyy vihollisia.' : 'Enemies spotted near your units.';
    case 'enemiesNearKing':
      return fi ? 'Kuninkaan lähellä näkyy vihollisia.' : 'Enemies spotted near your king.';
    case 'enemyKingFell':
      return fi ? `Vihollisen kuningas kaatui: ${m.name}.` : `Enemy king has fallen: ${m.name}.`;
    case 'wallBreached':
      return fi ? `${buildingName(m.what, 'fi')} murtui.` : `${buildingName(m.what, 'en')} breached.`;
    case 'researched':
      return fi
        ? `${UPGRADE_GENITIVE_FI[m.research]} taso ${m.level} valmistui.`
        : `${UPGRADE_NAMES_EN[m.research]} level ${m.level} complete.`;
    case 'learned':
      return fi ? `Kehitys valmistui: ${researchName(m.research, 'fi')}.` : `Research complete: ${researchName(m.research, 'en')}.`;
    case 'spyExposed':
      return fi ? 'Vakooja paljastui!' : 'Spy was exposed!';
    case 'buildingDone':
      return fi
        ? `${buildingName(m.what, 'fi')} ${m.what === 'barracks' ? 'valmistuivat' : 'valmistui'}.`
        : `${buildingName(m.what, 'en')} complete.`;
    case 'buildingDestroyed':
      return fi
        ? `${buildingName(m.what, 'fi')} ${m.what === 'barracks' ? 'tuhoutuivat' : 'tuhoutui'}.`
        : `${buildingName(m.what, 'en')} destroyed.`;
    case 'buildingDismantled':
      return fi
        ? `${buildingName(m.what, 'fi')} purettiin${m.wood > 0 ? `: +${m.wood} puuta` : ''}.`
        : `${buildingName(m.what, 'en')} dismantled${m.wood > 0 ? `: +${m.wood} wood` : ''}.`;
    case 'buildingAttacked':
      return fi
        ? `Vihollinen hyökkää rakennuksen kimppuun: ${buildingInline(m.what, 'fi')}.`
        : `Enemy attacking building: ${buildingInline(m.what, 'en')}.`;
    case 'allyAttacks': {
      const target = m.what ? buildingInline(m.what, lang) : unitName(m.unit!, false, lang);
      return fi
        ? `Liittolaisesi ${m.name} hyökkää kimppuusi: ${target}.`
        : `Your ally ${m.name} is attacking your ${target}.`;
    }
    case 'cantRaze':
      return fi ? 'Kuningasta tai viimeistä päärakennusta ei voi tuhota itse.' : 'You cannot destroy a king or the last main building of your own side.';
    case 'mineDepleted':
      return fi
        ? (m.big ? 'Iso kultakaivos on ehtynyt.' : 'Kultakaivos on ehtynyt.')
        : (m.big ? 'Large gold mine has been depleted.' : 'Gold mine has been depleted.');
    case 'lackResource': {
      const name = buildingName(m.what, lang);
      if (fi) {
        const plural = m.what === 'barracks';
        return `${m.res === 'gold' ? 'Kulta' : 'Puu'} ei riitä. ${name} ${plural ? 'maksavat' : 'maksaa'} ${m.gold} kultaa ja ${m.wood} puuta.`;
      }
      return `Not enough ${m.res}. ${name} costs ${m.gold} gold and ${m.wood} wood.`;
    }
    case 'buildingRequires':
      return fi
        ? `${buildingName(m.what, 'fi')} vaatii ensin toisen rakennuksen: ${buildingName(m.need, 'fi')}.`
        : `${buildingName(m.what, 'en')} requires another building first: ${buildingName(m.need, 'en')}.`;
    case 'siteOccupied':
      return fi ? 'Rakennuspaikka ei ole vapaa.' : 'Building site is not clear.';
    case 'siteUnreachable':
      return fi ? 'Rakentaja ei pääse rakennuspaikalle.' : 'Builder cannot reach the building site.';
    case 'noShore':
      return fi ? 'Kuljetus ei voi purkaa: rantaa ei ole lähellä.' : 'The transport cannot unload: no shore nearby.';
    case 'repairLack':
      return fi ? 'Varat eivät riitä korjaukseen.' : 'Not enough resources to repair.';
    case 'manaLack':
      return fi ? 'Mana ei riitä loitsuun.' : 'Not enough mana to cast.';
    case 'noIceBridge':
      return fi
        ? 'Jääsilta ei onnistunut. Loitsijan pitää seistä maalla, ja silta vaatii avovettä. Se ei saa koskea toiseen jääsiltaan eikä toisen saaren rantaan.'
        : 'The ice bridge failed. The caster must stand on land, and the bridge needs open water. It cannot touch another ice bridge or the shore of another island.';
    case 'mindControlDecoy':
      return fi ? 'Mielenhallinta ei tehonnut: kohde on valejoukko.' : 'Mind control failed: target is a decoy.';
    case 'seaMineMax':
      return fi ? `Miinoja saa olla enintään ${m.max}.` : `You can have at most ${m.max} mines.`;
    case 'seaMineGold':
      return fi ? `Miinaan tarvitaan ${m.gold} kultaa.` : `A mine costs ${m.gold} gold.`;
    case 'seaMineWater':
      return fi ? 'Miinan voi laskea vain veteen.' : 'Mines can only be laid in water.';
    case 'noCorpse':
      return fi ? 'Tässä ei ole kaatunutta.' : 'There is no fallen unit here.';
    case 'skeletonLimit':
      return fi ? `Manaajalla on jo ${m.max} luurankoa.` : `The necromancer already has ${m.max} skeletons.`;
    case 'noMemory':
      return fi ? 'Tässä ei ole kaatunutta viestinviejää tai tiedustelijaa, jolta voisi lukea.' : 'There is no fallen enemy messenger or scout here to read.';
    case 'emptyMemory':
      return fi ? 'Kaatuneella ei ollut käskyä eikä karttaa.' : 'The fallen unit carried no order or map.';
    case 'letterRead':
      return fi ? `Kuolleen muisti: ${unitName(m.kind, false, lang)} kantoi käskyä.` : `Memory of the dead: the ${unitName(m.kind, false, lang)} was carrying an order.`;
    case 'sketchRead':
      return fi ? `Kuolleen muisti: ${unitName(m.kind, false, lang)} oli piirtänyt karttaa. Se on nyt kartallasi.` : `Memory of the dead: the ${unitName(m.kind, false, lang)} had drawn a map. It is now on yours.`;
    case 'mineFull':
      return fi
        ? (m.big ? `Isossa kultakaivoksessa on jo ${m.cap} työläistä.` : `Kultakaivoksessa on jo ${m.cap} työläistä.`)
        : (m.big ? `Large gold mine already has ${m.cap} workers.` : `Gold mine already has ${m.cap} workers.`);
    case 'mineEmpty':
      return fi
        ? (m.big ? 'Iso kultakaivos on tyhjä.' : 'Kultakaivos on tyhjä.')
        : (m.big ? 'Large gold mine is empty.' : 'Gold mine is empty.');
    case 'noTrees':
      return fi ? 'Työläinen ei löydä lisää puita.' : 'Worker cannot find more trees.';
    case 'courierLate':
      return fi ? 'Viestinviejää ei ole kuulunut takaisin.' : 'A messenger has not returned.';
    case 'pigeonSent':
      return fi ? 'Viestikyyhky lähti viemään käskyä.' : 'A carrier pigeon flew off with your order.';
    case 'pigeonWaits':
      return fi ? 'Viestikyyhky ei lennä yöllä. Se lähtee aamulla.' : 'Pigeons do not fly at night. It will leave at dawn.';
    case 'pigeonLate':
      return fi ? 'Viestikyyhkyä ei ole kuulunut takaisin.' : 'A carrier pigeon has not returned.';
    case 'pigeonBack': {
      const words = fi ? UNIT_NAMES_FI : UNIT_NAMES_EN, done = formatCounted(tallied(m.done), words, lang), missed = formatCounted(tallied(m.missed), words, lang);
      if (fi) return `Viestikyyhky palasi. ${m.done.length ? `Perille meni: ${done}.` : ''}${m.done.length && m.missed.length ? ' ' : ''}${m.missed.length ? `Ei löytynyt: ${missed}.` : ''}`;
      return `The pigeon is back. ${m.done.length ? `Delivered: ${done}.` : ''}${m.done.length && m.missed.length ? ' ' : ''}${m.missed.length ? `Not found: ${missed}.` : ''}`;
    }
    case 'letterFound': {
      const who = formatCounted(tallied(m.kinds), fi ? UNIT_NAMES_FI : UNIT_NAMES_EN, lang);
      const what = m.action === 'attack' ? (fi ? 'hyökkää' : 'attack') : m.action === 'stop' ? (fi ? 'seis' : 'stop') : (fi ? 'liiku' : 'move');
      return fi ? `Luit vihollisen kyyhkyn kirjeen: ${what}${who ? ` (${who})` : ''}.` : `You read an enemy pigeon's letter: ${what}${who ? ` (${who})` : ''}.`;
    }
    case 'courierDelivered':
      return fi
        ? (m.count === 1 ? 'Viestinviejä palasi: käsky meni perille.' : `Viestinviejä palasi: käsky meni perille ${m.count} joukolle.`)
        : (m.count === 1 ? 'Messenger returned: order delivered.' : `Messenger returned: order delivered to ${m.count} units.`);
    case 'courierReport': {
      const table = fi ? COURIER_STATE_FI : COURIER_STATE_EN;
      let text = m.count === 1 ? table[m.state][0] : `${m.count} ${table[m.state][1]}`;
      if (m.left > 0) text += fi ? `, perille oli noin ${m.left} ruutua` : `, about ${m.left} tiles left`;
      return fi ? `Viestinviejä kertoo: ${text}.` : `Messenger reports: ${text}.`;
    }
    case 'courierLostUnits':
      return fi
        ? (m.count === 1 ? 'Viestinviejä palasi, mutta ei löytänyt joukkoa.' : `Viestinviejä palasi, mutta ei löytänyt ${m.count} joukkoa.`)
        : (m.count === 1 ? 'Messenger returned, but could not find the unit.' : `Messenger returned, but could not find ${m.count} units.`);
    case 'seasonSummer':
      return fi ? 'Kesä alkoi. Muta-alueet ovat kuivuneet.' : 'Summer has begun. The mud has dried.';
    case 'seasonAutumn':
      return fi ? 'Syksy alkoi. Ruska leviää ja sadekuurot heikentävät näkyvyyttä.' : 'Autumn has begun. The leaves turn, and rain showers reduce visibility.';
    case 'seasonWinter':
      if (sea) {
        return fi
          ? 'Talvi alkoi. Saarten ympärille jäätyi kapea reunus, jolla voi kävellä. Laivat rikkovat jään.'
          : 'Winter has begun. A narrow rim of walkable ice has frozen around the islands. Ships break through it.';
      }
      return fi ? 'Talvi alkoi. Joki on jäätynyt, ja sen yli voi kävellä turvallisesti.' : 'Winter has begun. The river has frozen and can be crossed safely on foot.';
    case 'seasonSpring':
      return fi ? 'Kevät alkoi. Lumi sulaa ja maastoon muodostuu hidastavia muta-alueita.' : 'Spring has begun. Snow melts and slowing muddy areas appear.';
    case 'iceThawWarning':
      return fi ? 'Varoitus: Jää alkaa sulaa! Poistu jäältä nopeasti!' : 'Warning: The ice is beginning to thaw! Get off the ice quickly!';
    case 'iceThawed':
      if (sea) return fi ? 'Jää on sulanut.' : 'The ice has thawed.';
      return fi ? 'Joki on sulanut.' : 'The river has thawed.';
    case 'unitDrowned': {
      const name = cap(unitName(m.kind, false, lang));
      if (sea) return fi ? `Jää petti: ${name.toLowerCase()} hukkui mereen!` : `Ice broke: ${name} drowned in the sea!`;
      return fi ? `Jää petti: ${name.toLowerCase()} hukkui jokeen!` : `Ice broke: ${name} drowned in the river!`;
    }
    case 'dawnBroke':
      return fi ? 'Aamu koitti. Näkyvyys palautuu.' : 'Dawn has broken. Visibility is restored.';
    case 'nightFell':
      return fi ? 'Yö laskeutui. Näkyvyys ja käskyalue pienenevät.' : 'Night has fallen. Visibility and command range are reduced.';
    case 'campRaid':
      if (m.raid === 'air') return fi ? 'Varoitus: vihollisen lentäjät lähtevät matkaan 20 sekunnin päästä!' : 'Warning: enemy flyers set out in 20 seconds!';
      return fi ? 'Varoitus: vihollisen armeija lähtee leiristä 20 sekunnin päästä!' : 'Warning: the enemy army leaves its camp in 20 seconds!';
    case 'seaRaid':
      if (m.raid === 'ships') return fi ? 'Varoitus: vihollisen sotalaivat lähtevät kohti satamaasi!' : 'Warning: enemy warships are setting out for your harbour!';
      if (m.raid === 'air') return fi ? 'Varoitus: vihollisen pommittajat nousevat ilmaan!' : 'Warning: enemy bombers are taking off!';
      if (m.gold) return fi ? 'Varoitus: vihollinen lastaa joukkoja laivoihin. Maihinnousu tulee kultasaarelle!' : 'Warning: the enemy is loading troops onto ships to land on the gold island!';
      return fi ? 'Varoitus: vihollinen lastaa joukkoja laivoihin. Maihinnousu tulee kotisaaresi itärannalle!' : 'Warning: the enemy is loading troops onto ships to land on your eastern shore!';
  }
}

// ---- Väärennösten paljastus ----

export type LieMsg =
  | { k: 'envoyUndelivered' }
  | { k: 'envoyFakeBridge'; undelivered?: true }
  | { k: 'envoyFakeArmy'; count: number; undelivered?: true }
  | { k: 'envoyRemovedMarks'; count: number; undelivered?: true }
  | {
    k: 'forgeryOrder';
    time: string;
    by: 'me' | 'ally' | 'foe';
    owner: 'me' | 'ally' | 'foe';
    kind: UnitKind;
    action: 'stop' | 'attack' | 'move';
    sameSpot: boolean;
    delivered: boolean;
    added?: number;   // saajat, joille käskyä ei ollut tarkoitettu
    dropped?: number; // alkuperäiset saajat, jotka jäivät ilman käskyä
  }
  | {
    k: 'forgerySketch';
    time: string;
    by: 'me' | 'ally' | 'foe';
    owner: 'me' | 'ally' | 'foe';
    kind: UnitKind;
    addedUnits: [UnitKind, number][];
    addedHouses: [BuildingKind, number][];
    goneUnits: [UnitKind, number][];
    goneHouses: [BuildingKind, number][];
    painted: [number, number][];
    addedMines?: number;
    goneMines?: number;
    delivered: boolean;
  };

const GENITIVE_FI: Partial<Record<UnitKind, [string, string]>> = {
  scout: ['tiedustelijan', 'tiedustelijasi'],
  scoutPlane: ['tiedustelukoneen', 'tiedustelukoneesi'],
  scoutShip: ['tiedustelulaivan', 'tiedustelulaivasi'],
  spy: ['vakoojan', 'vakoojasi'],
  messenger: ['viestinviejän', 'viestinviejäsi'],
  pigeon: ['viestikyyhkyn', 'viestikyyhkysi'],
};

const listJoin = (parts: string[], lang: Lang): string =>
  parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${lang === 'fi' ? 'ja' : 'and'} ${parts.at(-1)}` : (parts[0] ?? '');

/** Lajien lukumäärät ensiesiintymisen järjestyksessä. */
function tallied(kinds: readonly UnitKind[]): [UnitKind, number][] {
  const counts = new Map<UnitKind, number>();
  for (const k of kinds) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts];
}

function formatCounted<K extends string>(counts: readonly [K, number][], words: Record<K, [string, string]>, lang: Lang): string {
  const one = (k: K): string => (lang === 'fi' && k === 'barracks' ? 'yhdet' : '1'); // parakit on monikkosana, muut nimet ovat yksikössä
  return listJoin(counts.map(([k, c]) => (c === 1 ? `${one(k)} ${words[k][0]}` : `${c} ${words[k][1]}`)), lang);
}

const mineCount = (n: number, fi: boolean): string => (fi ? `${n} ${n === 1 ? 'miina' : 'miinaa'}` : `${n} ${n === 1 ? 'mine' : 'mines'}`);

export function formatLieMsg(m: LieMsg, lang: Lang = currentLang): string {
  const fi = lang === 'fi';
  const late = 'undelivered' in m ? (fi ? ' Piirros ei ehtinyt perille.' : ' The sketch was not delivered.') : '';
  switch (m.k) {
    case 'envoyUndelivered':
      return fi
        ? 'Palaavan tiedustelijan piirros oli väärennetty, mutta tiedustelija ei ehtinyt tuoda sitä.'
        : "The returning scout's sketch was forged, but the scout did not make it back.";
    case 'envoyFakeBridge':
      return (fi
        ? 'Tiedustelijan piirroksessa oli silta kohdassa, jossa siltaa ei ole.'
        : "The scout's sketch showed a bridge where there is none.") + late;
    case 'envoyFakeArmy':
      return (fi
        ? `Oikean sillan luona ei ollut piirrokseen merkittyä ${m.count} joukon armeijaa.`
        : `The army of ${m.count} units marked by the real bridge was not there.`) + late;
    case 'envoyRemovedMarks':
      return (fi
        ? (m.count === 1
          ? 'Väärän sillan läheltä oli pyyhitty pois yksi oikea vihollinen.'
          : `Väärän sillan läheltä oli pyyhitty pois ${m.count} oikeaa vihollista.`)
        : (m.count === 1
          ? '1 real enemy near the fake bridge had been erased.'
          : `${m.count} real enemies near the fake bridge had been erased.`)) + late;
    case 'forgeryOrder': {
      if (fi) {
        const who = m.by === 'me' ? 'Väärensit' : m.by === 'ally' ? 'Liittolaisesi väärensi' : 'Vihollinen väärensi';
        const [theirs, mine] = GENITIVE_FI[m.kind] ?? ['joukon', 'joukkosi'];
        const whose = m.owner === 'me' ? mine : `${m.owner === 'ally' ? 'liittolaisesi' : 'vihollisen'} ${theirs}`;
        const what = m.action === 'stop'
          ? 'joukko käskettiin pysähtymään'
          : `joukko käskettiin ${m.action === 'attack' ? 'hyökkäämään' : 'liikkumaan'} ${m.sameSpot ? 'samaan' : 'toiseen'} paikkaan`;
        const to = [
          ...(m.added ? [`lisäsi ${m.added} ${m.added === 1 ? 'saajan' : 'saajaa'}`] : []),
          ...(m.dropped ? [`poisti ${m.dropped} ${m.dropped === 1 ? 'saajan' : 'saajaa'}`] : []),
        ].join(' ja ');
        return `${m.time} ${who} ${whose} käskyn: ${what}${m.delivered ? '' : ', mutta käsky ei ehtinyt perille'}.${to ? ` Väärentäjä ${to}.` : ''}`;
      }
      const who = m.by === 'me' ? 'You forged' : m.by === 'ally' ? 'Your ally forged' : 'The enemy forged';
      const unitWord = unitName(m.kind, false, 'en');
      const whose = m.owner === 'me' ? `your ${unitWord}'s` : m.owner === 'ally' ? `your ally's ${unitWord}'s` : `the enemy ${unitWord}'s`;
      const what = m.action === 'stop'
        ? 'ordered the unit to stop'
        : `ordered the unit to ${m.action === 'attack' ? 'attack' : 'move'} to ${m.sameSpot ? 'the same' : 'a different'} place`;
      const to = [
        ...(m.added ? [`added ${m.added} ${m.added === 1 ? 'recipient' : 'recipients'}`] : []),
        ...(m.dropped ? [`removed ${m.dropped} ${m.dropped === 1 ? 'recipient' : 'recipients'}`] : []),
      ].join(' and ');
      return `${m.time} ${who} ${whose} order: ${what}${m.delivered ? '' : ', but the order was not delivered'}.${to ? ` The forger ${to}.` : ''}`;
    }
    case 'forgerySketch': {
      const unitWords = fi ? UNIT_NAMES_FI : UNIT_NAMES_EN;
      const houseWords = fi ? HOUSE_WORDS_FI : HOUSE_WORDS_EN;
      const out: string[] = [];
      const added = [
        ...(m.addedUnits.length ? [formatCounted(m.addedUnits, unitWords, lang)] : []),
        ...(m.addedHouses.length ? [formatCounted(m.addedHouses, houseWords, lang)] : []),
        ...(m.addedMines ? [mineCount(m.addedMines, fi)] : []),
      ];
      const gone = [
        ...(m.goneUnits.length ? [formatCounted(m.goneUnits, unitWords, lang)] : []),
        ...(m.goneHouses.length ? [formatCounted(m.goneHouses, houseWords, lang)] : []),
        ...(m.goneMines ? [mineCount(m.goneMines, fi)] : []),
      ];
      if (fi) {
        if (added.length) out.push(`siihen lisättiin ${listJoin(added, 'fi')}`);
        if (gone.length) out.push(`siitä poistettiin ${listJoin(gone, 'fi')}`);
        if (m.painted.length) {
          out.push(`maastoa muutettiin (${listJoin(m.painted.map(([v, n]) => `${n} ${n === 1 ? 'ruutu' : 'ruutua'} ${GROUND_PART_FI[v]}`), 'fi')})`);
        }
        const who = m.by === 'me' ? 'Väärensit' : m.by === 'ally' ? 'Liittolaisesi väärensi' : 'Vihollinen väärensi';
        const [theirs, mine] = GENITIVE_FI[m.kind] ?? ['joukon', 'joukkosi'];
        const whose = m.owner === 'me' ? mine : `${m.owner === 'ally' ? 'liittolaisesi' : 'vihollisen'} ${theirs}`;
        return `${m.time} ${who} ${whose} piirroksen: ${listJoin(out, 'fi')}${m.delivered ? '' : ', mutta piirros ei ehtinyt perille'}.`;
      }
      if (added.length) out.push(`added ${listJoin(added, 'en')}`);
      if (gone.length) out.push(`removed ${listJoin(gone, 'en')}`);
      if (m.painted.length) {
        out.push(`changed terrain (${listJoin(m.painted.map(([v, n]) => `${n} ${n === 1 ? 'tile' : 'tiles'} of ${GROUND_LOWER_EN[v]}`), 'en')})`);
      }
      const who = m.by === 'me' ? 'You forged' : m.by === 'ally' ? 'Your ally forged' : 'The enemy forged';
      const unitWord = unitName(m.kind, false, 'en');
      const whose = m.owner === 'me' ? `your ${unitWord}'s` : m.owner === 'ally' ? `your ally's ${unitWord}'s` : `the enemy ${unitWord}'s`;
      return `${m.time} ${who} ${whose} sketch: ${listJoin(out, 'en')}${m.delivered ? '' : ', but the sketch was not delivered'}.`;
    }
  }
}

/** Oletusnimen tekoälylle kielen mukaan. */
export const aiLevelLabel = (level: 'easy' | 'normal' | 'hard', lang: Lang = currentLang): string =>
  lang === 'fi'
    ? (level === 'easy' ? 'Helppo tekoäly' : level === 'normal' ? 'Tavallinen tekoäly' : 'Vaikea tekoäly')
    : (level === 'easy' ? 'Easy AI' : level === 'normal' ? 'Normal AI' : 'Hard AI');
