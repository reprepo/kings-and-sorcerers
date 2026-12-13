// Käytöstilojen ja voimakkuuksien nimet ja selitykset. Samat paneelissa ja käskyn väärentämisessä.
import type { Stance, Strength } from '../sim/types';

export const STANCE_UI: Record<Stance, { label: string; key: string; help: string }> = {
  fireAtWill: { label: 'Fire at will', key: 'V', help: 'Hyökkää jokaisen lähelle tulevan vihollisen kimppuun ja auttaa lähellä olevia omia.' },
  whenAttacked: { label: 'Attack when attacked', key: 'B', help: 'Lyö takaisin vain sitä, joka löi.' },
  dontAttack: { label: 'Don\'t attack', key: 'N', help: 'Ei taistele.' },
};
export const STRENGTH_UI: Record<Strength, { label: string; key: string; help: string }> = {
  1: { label: 'Normaali', key: 'Z', help: 'Käytöstila ja fight pysäyttävät matkalla.' },
  2: { label: 'Voimakas', key: 'X', help: 'Vain fight pysäyttää matkalla, käytöstila ei.' },
  3: { label: 'Ehdoton', key: 'C', help: 'Ei pysähdy matkalla taistelemaan mistään syystä.' },
};
