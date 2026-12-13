// Lähetin käskyn luonnos. Puhdas logiikka, ei DOMia.
import { getLang } from '../i18n';
import type { Letter, LetterView, Stance, UnitKind, Vec } from '../sim/types';
import { KIND_ORDER } from './logic';
import { KIND_NAMES } from './names';

/** at säilyy, vaikka komento olisi Seis, jotta paluu Liikkuun ei hukkaa paikkaa. stance null = ei muutu. */
export interface LetterDraft { kind: Letter['kind']; at: Vec | null; strength: Letter['strength']; stance: Stance | null }
export const letterOf = (l: LetterView): LetterDraft => ({ kind: l.kind, at: l.at && { ...l.at }, strength: l.strength, stance: l.stance ?? null });

/** Onko käskyn vaikutus sama. Seis ei välitä paikasta eikä voimakkuudesta. */
export function sameLetter(a: LetterDraft, b: LetterDraft): boolean {
  if (a.kind !== b.kind || a.stance !== b.stance) return false;
  return a.kind === 'stop' || (a.strength === b.strength && a.at?.x === b.at?.x && a.at?.y === b.at?.y);
}

/** Joukot, joille käsky on menossa: "Käskyn saa: 3 miekkamiestä ja jousimies." / "Order recipients: 3 swordsmen and 1 archer." */
export function letterFor(kinds: readonly UnitKind[]): string {
  const fi = getLang() === 'fi';
  const parts = KIND_ORDER.flatMap((k) => {
    const n = kinds.filter((x) => x === k).length;
    return n ? [n === 1 ? (fi ? KIND_NAMES[k][0] : `1 ${KIND_NAMES[k][0]}`) : `${n} ${KIND_NAMES[k][1]}`] : [];
  });
  if (!parts.length) return fi ? 'Käskyn saajaa ei tiedetä.' : 'Order recipients unknown.';
  const last = parts.pop()!;
  const join = parts.length ? `${parts.join(', ')} ${fi ? 'ja' : 'and'} ${last}` : last;
  return fi ? `Käskyn saa: ${join}.` : `Order recipients: ${join}.`;
}
