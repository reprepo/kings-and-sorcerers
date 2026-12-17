// Asetukset, jotka säilyvät selaimessa pelikerrasta toiseen.
import { CLIMATE_PACE_NAMES_EN, CLIMATE_PACE_NAMES_FI, DEFAULT_LANG, MAP_KIND_NAMES_EN, MAP_KIND_NAMES_FI, MAP_SIZE_NAMES_EN, MAP_SIZE_NAMES_FI, SEASON_NAMES_EN, SEASON_NAMES_FI, SPEED_LABELS_EN, SPEED_LABELS_FI, getLang, tr, type Lang } from '../i18n';
import { MAP_KINDS, MAP_SIZES, mapKindFits, type ClimatePace, type Faction, type MapKind, type MapSizeKey, type Season } from '../sim/types';

export const SPEED_LIST = [0.5, 1, 1.5, 2] as const;
export const SPEEDS: readonly { value: number; readonly label: string }[] = SPEED_LIST.map((value) => ({
  value,
  get label(): string { return (getLang() === 'fi' ? SPEED_LABELS_FI : SPEED_LABELS_EN)[value]!; },
}));

export const OPPONENT_LIST = ['practice', 'easy', 'normal', 'hard'] as const;
export type Opponent = (typeof OPPONENT_LIST)[number];
const OPPONENT_LABELS_EN: Record<Opponent, string> = {
  practice: 'Practice', easy: 'Easy AI', normal: 'Normal AI', hard: 'Hard AI',
};
const OPPONENT_LABELS_FI: Record<Opponent, string> = {
  practice: 'Harjoitus', easy: 'Helppo tekoäly', normal: 'Tavallinen tekoäly', hard: 'Vaikea tekoäly',
};
export const OPPONENTS: readonly { value: Opponent; readonly label: string }[] = OPPONENT_LIST.map((value) => ({
  value,
  get label(): string { return tr(OPPONENT_LABELS_EN[value], OPPONENT_LABELS_FI[value]); },
}));

export const MAP_SIZE_LIST: readonly MapSizeKey[] = ['small', 'medium', 'large', 'huge', 'massive'];
export const MAP_SIZE_CHOICES: readonly { value: MapSizeKey; readonly label: string }[] = MAP_SIZE_LIST.map((value) => ({
  value,
  get label(): string { return (getLang() === 'fi' ? MAP_SIZE_NAMES_FI : MAP_SIZE_NAMES_EN)[value]; },
}));

export const MAP_KIND_CHOICES: readonly { value: MapKind; readonly label: string }[] = MAP_KINDS.map((value) => ({
  value,
  get label(): string { return (getLang() === 'fi' ? MAP_KIND_NAMES_FI : MAP_KIND_NAMES_EN)[value]; },
}));
/** Sallitaanko koko tällä karttatyypillä: Saaristo vaatii vähintään suuren kartan. */
export const sizeAllowed = (kind: MapKind, size: MapSizeKey): boolean => mapKindFits(kind, MAP_SIZES[size]);
/** Sallitaanko vastustaja: harjoitusvihollinen ei osaa Saaristoa, joten siellä vastustaja on aina tekoäly. */
export const opponentAllowed = (kind: MapKind, opponent: Opponent): boolean => kind !== 'archipelago' || opponent !== 'practice';
export const DEFAULT_AI_OPPONENT: Opponent = 'normal';

/** Mitä karttatyypin sääntö muutti: koko suureksi ja/tai harjoitusvihollinen tavalliseksi tekoälyksi. */
export interface MapKindFix { settings: Settings; sizeChanged: boolean; opponentChanged: boolean }
/** Asettaa karttatyypin ja korjaa koon ja vastustajan sen mukaan, jottei simulaatiolle päädy mahdotonta yhdistelmää. */
export function withMapKind(s: Settings, mapKind: MapKind): MapKindFix {
  const sizeChanged = !sizeAllowed(mapKind, s.mapSize), opponentChanged = !opponentAllowed(mapKind, s.opponent);
  return {
    settings: { ...s, mapKind, ...(sizeChanged ? { mapSize: 'large' as const } : {}), ...(opponentChanged ? { opponent: DEFAULT_AI_OPPONENT } : {}) },
    sizeChanged, opponentChanged,
  };
}

export const SEASON_LIST: readonly Season[] = ['summer', 'autumn', 'winter', 'spring'];
export const SEASON_CHOICES: readonly { value: Season; readonly label: string }[] = SEASON_LIST.map((value) => ({
  value,
  get label(): string { return (getLang() === 'fi' ? SEASON_NAMES_FI : SEASON_NAMES_EN)[value]; },
}));

export const CLIMATE_PACE_LIST: readonly ClimatePace[] = ['short', 'normal', 'long'];
export const CLIMATE_PACE_CHOICES: readonly { value: ClimatePace; readonly label: string }[] = CLIMATE_PACE_LIST.map((value) => ({
  value,
  get label(): string { return (getLang() === 'fi' ? CLIMATE_PACE_NAMES_FI : CLIMATE_PACE_NAMES_EN)[value]; },
}));

export const NAME_MAX = 20;
export const DEFAULT_MUSIC_VOLUME = 0.4;
export const DEFAULT_SFX_VOLUME = 0.9;
/** name = oma nimi verkkopelissä, opponent = yksinpelin vastustaja */
export interface Settings {
  seed: string;
  speed: number;
  faction: Faction;
  opponent: Opponent;
  /** Karttatyyppi. Saaristossa koko on vähintään suuri eikä vastustaja ole harjoitusvihollinen (withMapKind). */
  mapKind: MapKind;
  mapSize: MapSizeKey;
  name: string;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
  language: Lang;
  seasons: boolean;
  dayNight: boolean;
  startSeason: Season;
  startNight: boolean;
  climatePace: ClimatePace;
  /** Siirrytäänkö koko näyttöön, kun ottelu alkaa. */
  autoFullscreen: boolean;
}
const KEY = 'peli.asetukset';

const unitRange = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;

/** Tulkitsee tallennetun tekstin. Rikkinäinen tai vieras arvo palautuu oletukseen. */
export function parseSettings(raw: string | null): Settings {
  const out: Settings = {
    seed: '', speed: 1, faction: 'brute', opponent: 'normal', mapKind: 'classic', mapSize: 'medium', name: '',
    musicVolume: DEFAULT_MUSIC_VOLUME, sfxVolume: DEFAULT_SFX_VOLUME, muted: false,
    language: DEFAULT_LANG, seasons: true, dayNight: true,
    startSeason: 'summer', startNight: false, climatePace: 'normal', autoFullscreen: true,
  };
  if (!raw) return out;
  try {
    const o = JSON.parse(raw) as Partial<Settings> | null;
    if (typeof o?.seed === 'string') out.seed = o.seed.slice(0, 40);
    if (SPEEDS.some((s) => s.value === o?.speed)) out.speed = o!.speed!;
    if (o?.faction === 'noble') out.faction = 'noble';
    if (OPPONENTS.some((x) => x.value === o?.opponent)) out.opponent = o!.opponent!;
    if (MAP_SIZE_CHOICES.some((x) => x.value === o?.mapSize)) out.mapSize = o!.mapSize!;
    if (typeof o?.name === 'string') out.name = o.name.slice(0, NAME_MAX);
    out.musicVolume = unitRange(o?.musicVolume, DEFAULT_MUSIC_VOLUME);
    out.sfxVolume = unitRange(o?.sfxVolume, DEFAULT_SFX_VOLUME);
    if (typeof o?.muted === 'boolean') out.muted = o.muted;
    if (o?.language === 'fi' || o?.language === 'en') out.language = o.language;
    if (typeof o?.seasons === 'boolean') out.seasons = o.seasons;
    if (typeof o?.dayNight === 'boolean') out.dayNight = o.dayNight;
    if (SEASON_LIST.includes(o?.startSeason as Season)) out.startSeason = o!.startSeason!;
    if (typeof o?.startNight === 'boolean') out.startNight = o.startNight;
    if (CLIMATE_PACE_LIST.includes(o?.climatePace as ClimatePace)) out.climatePace = o!.climatePace!;
    if (typeof o?.autoFullscreen === 'boolean') out.autoFullscreen = o.autoFullscreen;
    if (MAP_KINDS.includes(o?.mapKind as MapKind)) return withMapKind(out, o!.mapKind!).settings;
  } catch { /* oletukset */ }
  return out;
}

export function loadSettings(): Settings {
  try { return parseSettings(localStorage.getItem(KEY)); } catch { return parseSettings(null); }
}
export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* yksityinen ikkuna: ei tallenneta */ }
}
