// Käytöstilojen ja voimakkuuksien nimet ja selitykset. Samat paneelissa ja käskyn väärentämisessä.
import { getLang, localizedRecord, STANCE_LABELS_EN, STANCE_LABELS_FI, STRENGTH_LABELS_EN, STRENGTH_LABELS_FI } from '../i18n';
import type { Stance, Strength, UnitKind } from '../sim/types';
import type { Load } from './logic';
import { KIND_NAMES } from './names';

export const STANCE_UI: Record<Stance, { label: string; key: string; help: string }> = localizedRecord(STANCE_LABELS_EN, STANCE_LABELS_FI);
export const STRENGTH_UI: Record<Strength, { label: string; key: string; help: string }> = localizedRecord(STRENGTH_LABELS_EN, STRENGTH_LABELS_FI);

/** Kuljetusten kuorma tekstinä: "Kyydissä 7/10: 5 miekkamiestä, 1 jätti". Monella kuljetuksella paikat lasketaan yhteen. */
export function cargoText(loads: readonly Load[], carriers = loads.length): string {
  const fi = getLang() === 'fi';
  const used = loads.reduce((n, l) => n + l.used, 0), slots = loads.reduce((n, l) => n + l.slots, 0);
  const kinds = new Map<UnitKind, number>();
  for (const l of loads) for (const k of l.kinds) kinds.set(k.kind, (kinds.get(k.kind) ?? 0) + k.count);
  const list = [...kinds].map(([k, n]) => `${n} ${KIND_NAMES[k][n === 1 ? 0 : 1]}`).join(', ');
  const head = `${fi ? 'Kyydissä' : 'Aboard'} ${used}/${slots}${carriers > 1 ? (fi ? ` (${carriers} kuljetusta)` : ` (${carriers} transports)`) : ''}`;
  return used ? `${head}: ${list}` : `${head}${fi ? ', tyhjä' : ', empty'}`;
}
