// Käytöstilojen nimet ja selitykset. Samat paneelissa ja käskyn väärentämisessä.
import { getLang, holdText, localizedRecord, STANCE_LABELS_EN, STANCE_LABELS_FI } from '../i18n';
import type { OwnView, Stance, UnitKind } from '../sim/types';
import type { Load } from './logic';
import { KIND_NAMES } from './names';

export const STANCE_UI: Record<Stance, { label: string; help: string }> = localizedRecord(STANCE_LABELS_EN, STANCE_LABELS_FI);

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

/** Autolauttojen ruumassa olevat työläisten kuormat yhteensä: "Ruumassa: 40 kultaa, 20 puuta", tai null, kun ruumat ovat tyhjiä. */
export function holdLine(units: readonly Pick<OwnView, 'loads'>[]): string | null {
  const sum = { gold: 0, wood: 0 };
  for (const u of units) if (u.loads) { sum.gold += u.loads.gold; sum.wood += u.loads.wood; }
  if (sum.gold + sum.wood === 0) return null;
  return `${getLang() === 'fi' ? 'Ruumassa' : 'In the hold'}: ${holdText(sum)}`;
}
