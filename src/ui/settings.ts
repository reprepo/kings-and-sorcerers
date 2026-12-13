// Asetukset, jotka säilyvät selaimessa pelikerrasta toiseen.
import type { Faction, MapSizeKey } from '../sim/types';

export const SPEEDS = [
  { value: 0.5, label: 'Hidas' },
  { value: 1, label: 'Normaali' },
  { value: 1.5, label: 'Nopea' },
  { value: 2, label: 'Hyvin nopea' },
] as const;

export const OPPONENTS = [
  { value: 'practice', label: 'Harjoitus' },
  { value: 'easy', label: 'Helppo tekoäly' },
  { value: 'normal', label: 'Tavallinen tekoäly' },
  { value: 'hard', label: 'Vaikea tekoäly' },
] as const;
export type Opponent = (typeof OPPONENTS)[number]['value'];

export const MAP_SIZE_CHOICES = [
  { value: 'small', label: 'Pieni' },
  { value: 'medium', label: 'Keskikoko' },
  { value: 'large', label: 'Suuri' },
  { value: 'huge', label: 'Hyvin suuri' },
  { value: 'massive', label: 'Massiivinen' },
] as const satisfies readonly { value: MapSizeKey; label: string }[];

export const NAME_MAX = 20;
export const DEFAULT_MUSIC_VOLUME = 0.4;
export const DEFAULT_SFX_VOLUME = 0.9;
/** name = oma nimi verkkopelissä, opponent = yksinpelin vastustaja */
export interface Settings {
  seed: string;
  speed: number;
  faction: Faction;
  opponent: Opponent;
  mapSize: MapSizeKey;
  name: string;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}
const KEY = 'peli.asetukset';

const unitRange = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;

/** Tulkitsee tallennetun tekstin. Rikkinäinen tai vieras arvo palautuu oletukseen. */
export function parseSettings(raw: string | null): Settings {
  const out: Settings = {
    seed: '', speed: 1, faction: 'brute', opponent: 'normal', mapSize: 'medium', name: '',
    musicVolume: DEFAULT_MUSIC_VOLUME, sfxVolume: DEFAULT_SFX_VOLUME, muted: false,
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
  } catch { /* oletukset */ }
  return out;
}

export function loadSettings(): Settings {
  try { return parseSettings(localStorage.getItem(KEY)); } catch { return parseSettings(null); }
}
export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* yksityinen ikkuna: ei tallenneta */ }
}
