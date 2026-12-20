// Asetukset, jotka säilyvät selaimessa pelikerrasta toiseen.
import { CLIMATE_PACE_NAMES_EN, CLIMATE_PACE_NAMES_FI, DEFAULT_LANG, MAP_KIND_NAMES_EN, MAP_KIND_NAMES_FI, MAP_SIZE_NAMES_EN, MAP_SIZE_NAMES_FI, SEASON_NAMES_EN, SEASON_NAMES_FI, SPEED_LABELS_EN, SPEED_LABELS_FI, getLang, tr, type Lang } from '../i18n';
import { ONLINE_SERVERS, type OnlineServer } from '../net/servers';
import { LARGE_SPAWN_MIN, MAP_KINDS, MAP_SIZES, MAX_PLAYERS, mapKindFits, type ClimatePace, type Faction, type MapKind, type MapSizeKey, type Season, type Team, type TeamSpawnMode } from '../sim/types';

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
/** Sallitaanko koko tällä karttatyypillä ja pelaajamäärällä: Saaristo ja 5–6 pelaajaa vaativat vähintään suuren kartan. */
export const sizeAllowed = (kind: MapKind, size: MapSizeKey, players = 2): boolean =>
  mapKindFits(kind, MAP_SIZES[size]) && (players <= 4 || MAP_SIZES[size] >= LARGE_SPAWN_MIN);
/** Sallitaanko vastustaja: harjoitusvihollinen ei osaa Saaristoa, joten siellä vastustaja on aina tekoäly. */
export const opponentAllowed = (kind: MapKind, opponent: Opponent): boolean => kind !== 'archipelago' || opponent !== 'practice';
export const DEFAULT_AI_OPPONENT: Opponent = 'normal';

// ---- Yksinpelin kokoonpano: sinä ja botit ----
/** teams = kaksi puolta (oma puoli ja vastustajat), ffa = kaikki kaikkia vastaan. */
export const PLAY_MODES = ['teams', 'ffa'] as const;
export type PlayMode = (typeof PLAY_MODES)[number];
/** Botti: puoli (faction) ja taso. Harjoitusvihollinen ('practice') käy vain 1 vs. 1 -otteluun klassisella kartalla. */
export interface Bot { faction: Faction; level: Opponent }
export const MAX_BOTS = MAX_PLAYERS - 1;
export const otherFaction = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');
/** Pelaajia ottelussa sinä mukaan lukien. */
export const playerCount = (s: Pick<Settings, 'playMode' | 'allies' | 'enemies' | 'rivals'>): number =>
  1 + (s.playMode === 'ffa' ? s.rivals.length : s.allies.length + s.enemies.length);
/** Harjoitusvihollinen käy vain, kun vastassa on yksi vastustaja ilman liittolaisia klassisella kartalla. */
export const practiceAllowed = (s: Pick<Settings, 'playMode' | 'allies' | 'enemies' | 'mapKind'>): boolean =>
  s.mapKind === 'classic' && s.playMode === 'teams' && s.allies.length === 0 && s.enemies.length === 1;
/** Voiko botin lisätä: yhteensä enintään 6 pelaajaa. */
export const canAddBot = (s: Pick<Settings, 'playMode' | 'allies' | 'enemies' | 'rivals'>): boolean => playerCount(s) < MAX_PLAYERS;

/** Mitä sääntö muutti: koko suureksi ja/tai harjoitusvihollinen tavalliseksi tekoälyksi. */
export interface MapKindFix { settings: Settings; sizeChanged: boolean; opponentChanged: boolean }
/** Korjaa koon ja bottien tasot karttatyypin ja pelaajamäärän mukaan, jottei simulaatiolle päädy mahdotonta yhdistelmää. */
export function fixLineup(s: Settings): MapKindFix {
  const trim = (bots: readonly Bot[], min: number, max: number): Bot[] => {
    const out = bots.slice(0, max);
    while (out.length < min) out.push({ faction: otherFaction(s.faction), level: DEFAULT_AI_OPPONENT });
    return out;
  };
  const rivals = trim(s.rivals, 1, MAX_BOTS), allies = trim(s.allies, 0, MAX_BOTS - 1);
  const enemies = trim(s.enemies, 1, MAX_BOTS - allies.length);
  // Harjoitusvihollinen vain yksinään vastassa; liittolaisena ja FFA:ssa se ei käy lainkaan.
  const practice = practiceAllowed({ ...s, allies, enemies });
  const levels = (list: Bot[], ok: boolean): { list: Bot[]; changed: boolean } => ({
    list: ok ? list : list.map((b) => (b.level === 'practice' ? { ...b, level: DEFAULT_AI_OPPONENT } : b)),
    changed: !ok && list.some((b) => b.level === 'practice'),
  });
  const a = levels(allies, false), e = levels(enemies, practice), r = levels(rivals, false);
  const next: Settings = { ...s, allies: a.list, enemies: e.list, rivals: r.list };
  // Kerrotaan vain näkyvän muodon muutoksesta.
  const opponentChanged = s.playMode === 'ffa' ? r.changed : a.changed || e.changed;
  const sizeChanged = !sizeAllowed(next.mapKind, next.mapSize, playerCount(next));
  if (sizeChanged) next.mapSize = 'large';
  return { settings: next, sizeChanged, opponentChanged };
}
/** Asettaa karttatyypin ja korjaa koon ja vastustajan sen mukaan. */
export const withMapKind = (s: Settings, mapKind: MapKind): MapKindFix => fixLineup({ ...s, mapKind });

/** Ottelun pelaajat järjestyksessä: sinä ensin, sitten liittolaiset ja vastustajat (FFA:ssa jokainen omalla puolellaan). */
export interface LineupPlayer { faction: Faction; team: Team; bot: Opponent | null }
export function lineupOf(s: Pick<Settings, 'faction' | 'playMode' | 'allies' | 'enemies' | 'rivals'>): LineupPlayer[] {
  const me: LineupPlayer = { faction: s.faction, team: 0, bot: null };
  if (s.playMode === 'ffa') return [me, ...s.rivals.map((b, i) => ({ faction: b.faction, team: (i + 1) as Team, bot: b.level }))];
  return [me, ...s.allies.map((b) => ({ faction: b.faction, team: 0 as Team, bot: b.level })), ...s.enemies.map((b) => ({ faction: b.faction, team: 1 as Team, bot: b.level }))];
}

/** Bottien nimet kokoonpanon järjestyksessä (null = ihminen). Saman tason botit numeroidaan: Vaikea tekoäly 1, Vaikea tekoäly 2. */
export function botNames(levels: readonly (Opponent | null)[]): (string | null)[] {
  const label = (l: Opponent): string => tr(OPPONENT_LABELS_EN[l], OPPONENT_LABELS_FI[l]);
  const total = new Map<Opponent, number>(), seen = new Map<Opponent, number>();
  for (const l of levels) if (l) total.set(l, (total.get(l) ?? 0) + 1);
  return levels.map((l) => {
    if (!l) return null;
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    return total.get(l)! > 1 ? `${label(l)} ${n}` : label(l);
  });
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
/** name = oma nimi verkkopelissä. playMode, allies, enemies ja rivals = yksinpelin kokoonpano. */
export interface Settings {
  seed: string;
  speed: number;
  faction: Faction;
  /** Yksinpelin muoto: kaksi puolta tai kaikki kaikkia vastaan. */
  playMode: PlayMode;
  /** Kahden puolen ottelussa omalla puolella olevat botit. */
  allies: Bot[];
  /** Kahden puolen ottelun vastustajat (vähintään yksi). */
  enemies: Bot[];
  /** FFA-ottelun botit (vähintään yksi). */
  rivals: Bot[];
  /** Kahden puolen ottelun sijoittelu, kun pelaajia on yli kaksi. */
  teamSpawn: TeamSpawnMode;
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
  /** Verkkopelin huoneen luonti: pelaajamäärä ja palvelin. */
  onlinePlayers: number;
  onlineServer: OnlineServer;
}
const KEY = 'peli.asetukset';

// ---- Verkkopelin huoneen luonti ----
export const ONLINE_PLAYERS: readonly number[] = Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => i + 2);
/** Näin monella pelaajalla Supabasen viestiraja (100 viestiä sekunnissa) on lähellä, joten suositellaan Cloudflarea. */
export const cloudflareRecommended = (players: number): boolean => players > 4;
/** Pelaajamäärän valinta vaihtaa isolle huoneelle palvelimeksi Cloudflaren. Luoja voi silti valita toisin. */
export const withOnlinePlayers = (s: Settings, onlinePlayers: number): Settings =>
  ({ ...s, onlinePlayers, ...(cloudflareRecommended(onlinePlayers) ? { onlineServer: 'cloudflare' as const } : {}) });

const unitRange = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;

/** Tulkitsee tallennetun tekstin. Rikkinäinen tai vieras arvo palautuu oletukseen. */
export function parseSettings(raw: string | null): Settings {
  const out: Settings = {
    seed: '', speed: 1, faction: 'brute', playMode: 'teams', allies: [], enemies: [{ faction: 'noble', level: 'normal' }],
    rivals: [{ faction: 'noble', level: 'normal' }], teamSpawn: 'sides', mapKind: 'classic', mapSize: 'medium', name: '',
    musicVolume: DEFAULT_MUSIC_VOLUME, sfxVolume: DEFAULT_SFX_VOLUME, muted: false,
    language: DEFAULT_LANG, seasons: true, dayNight: true,
    startSeason: 'summer', startNight: false, climatePace: 'normal', autoFullscreen: true, onlinePlayers: 2, onlineServer: 'cloudflare',
  };
  if (!raw) return out;
  try {
    const o = JSON.parse(raw) as (Partial<Settings> & { opponent?: unknown }) | null;
    if (typeof o?.seed === 'string') out.seed = o.seed.slice(0, 40);
    if (SPEEDS.some((s) => s.value === o?.speed)) out.speed = o!.speed!;
    if (o?.faction === 'noble') { out.faction = 'noble'; out.enemies = [{ faction: 'brute', level: 'normal' }]; out.rivals = [{ faction: 'brute', level: 'normal' }]; }
    // Vanha asetus: yksi vastustaja, aina vastakkainen puoli.
    if (OPPONENT_LIST.includes(o?.opponent as Opponent)) out.enemies = [{ faction: otherFaction(out.faction), level: o!.opponent as Opponent }];
    if (PLAY_MODES.includes(o?.playMode as PlayMode)) out.playMode = o!.playMode!;
    const allies = bots(o?.allies), enemies = bots(o?.enemies), rivals = bots(o?.rivals);
    if (allies) out.allies = allies;
    if (enemies?.length) out.enemies = enemies;
    if (rivals?.length) out.rivals = rivals;
    if (o?.teamSpawn === 'sides' || o?.teamSpawn === 'random') out.teamSpawn = o.teamSpawn;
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
    if (ONLINE_PLAYERS.includes(o?.onlinePlayers as number)) out.onlinePlayers = o!.onlinePlayers!;
    if (ONLINE_SERVERS.includes(o?.onlineServer as OnlineServer)) out.onlineServer = o!.onlineServer!;
    if (MAP_KINDS.includes(o?.mapKind as MapKind)) out.mapKind = o!.mapKind!;
  } catch { /* oletukset */ }
  return fixLineup(out).settings;
}
/** Tallennettu bottilista. null, jos se puuttuu tai on rikki. */
function bots(v: unknown): Bot[] | null {
  if (!Array.isArray(v)) return null;
  return v.slice(0, MAX_BOTS).flatMap((b: unknown): Bot[] => {
    const o = b as Partial<Bot> | null;
    return (o?.faction === 'brute' || o?.faction === 'noble') && OPPONENT_LIST.includes(o.level as Opponent) ? [{ faction: o.faction, level: o.level! }] : [];
  });
}

export function loadSettings(): Settings {
  try { return parseSettings(localStorage.getItem(KEY)); } catch { return parseSettings(null); }
}
export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* yksityinen ikkuna: ei tallenneta */ }
}
