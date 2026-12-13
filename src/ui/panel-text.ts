// Käytöstilojen ja voimakkuuksien nimet ja selitykset. Samat paneelissa ja käskyn väärentämisessä.
import { localizedRecord, STANCE_LABELS_EN, STANCE_LABELS_FI, STRENGTH_LABELS_EN, STRENGTH_LABELS_FI } from '../i18n';
import type { Stance, Strength } from '../sim/types';

export const STANCE_UI: Record<Stance, { label: string; key: string; help: string }> = localizedRecord(STANCE_LABELS_EN, STANCE_LABELS_FI);
export const STRENGTH_UI: Record<Strength, { label: string; key: string; help: string }> = localizedRecord(STRENGTH_LABELS_EN, STRENGTH_LABELS_FI);
