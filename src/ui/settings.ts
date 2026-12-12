// Asetukset, jotka säilyvät selaimessa pelikerrasta toiseen.
import type { Faction } from '../sim/types';

export const SPEEDS = [
  { value: 0.5, label: 'Hidas' },
  { value: 1, label: 'Normaali' },
  { value: 1.5, label: 'Nopea' },
  { value: 2, label: 'Hyvin nopea' },
] as const;

export interface Settings { seed: string; speed: number; faction: Faction }
const KEY = 'peli.asetukset';

/** Tulkitsee tallennetun tekstin. Rikkinäinen tai vieras arvo palautuu oletukseen. */
export function parseSettings(raw: string | null): Settings {
  const out: Settings = { seed: '', speed: 1, faction: 'brute' };
  if (!raw) return out;
  try {
    const o = JSON.parse(raw) as Partial<Settings> | null;
    if (typeof o?.seed === 'string') out.seed = o.seed.slice(0, 40);
    if (SPEEDS.some((s) => s.value === o?.speed)) out.speed = o!.speed!;
    if (o?.faction === 'noble') out.faction = 'noble';
  } catch { /* oletukset */ }
  return out;
}

export function loadSettings(): Settings {
  try { return parseSettings(localStorage.getItem(KEY)); } catch { return parseSettings(null); }
}
export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* yksityinen ikkuna: ei tallenneta */ }
}
