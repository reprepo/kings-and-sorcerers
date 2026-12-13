// Vaikeustasot. Kaikki tasot pelaavat samoilla säännöillä: ero on vain ajattelun tiheydessä ja taidoissa.
export type Level = 'easy' | 'normal' | 'hard';

export interface Skill {
  pace: number;        // askelia ajatusten välissä
  workers: number;     // työläisiä enintään
  barracks: number;    // parakkeja enintään
  army: number;        // armeijan ruoka enintään
  projects: number;    // rakennuksia työn alla yhtä aikaa
  towers: number;
  upgrades: number;    // ylin kehitystaso
  scouts: number;
  mains: number;
  margin: number;      // näin monta kertaa vahvempi sen pitää uskoa olevansa ennen hyökkäystä
  firstAttack: number; // minuutti, jota ennen ei hyökätä
  launch: number;      // pienin armeija, joka lähtee (ruokana)
  wave: number;        // ensimmäisen hyökkäysaallon enimmäiskoko (ruokana)
  waveStep: number;    // kuinka paljon aallon enimmäiskoko kasvaa hyökkäystä kohti
  kingBuilds: boolean; // kuningas auttaa rakentamisessa
  counters: boolean;   // joukot valitaan vihollisen joukkojen mukaan
  focus: boolean;      // ohjaa taistelua: kohteet, kuningas, vetäytyminen ajoissa
  doubts: boolean;     // epäilee karttaansa
  tricks: number;      // huijaamisen into 0..1
}

export const SKILLS: Record<Level, Skill> = {
  easy: {
    pace: 60, workers: 6, barracks: 1, army: 28, projects: 1, towers: 1, upgrades: 1, scouts: 1, mains: 1, margin: 1.15, firstAttack: 10.5, launch: 12, wave: 18, waveStep: 6,
    kingBuilds: false, counters: false, focus: false, doubts: false, tricks: 0,
  },
  normal: {
    pace: 34, workers: 10, barracks: 2, army: 54, projects: 1, towers: 2, upgrades: 2, scouts: 1, mains: 1, margin: 1.15, firstAttack: 9.5, launch: 20, wave: 30, waveStep: 12,
    kingBuilds: false, counters: true, focus: true, doubts: false, tricks: 0.4,
  },
  hard: {
    pace: 16, workers: 16, barracks: 3, army: 84, projects: 2, towers: 2, upgrades: 3, scouts: 2, mains: 2, margin: 1.15, firstAttack: 9, launch: 28, wave: 42, waveStep: 20,
    kingBuilds: true, counters: true, focus: true, doubts: true, tricks: 0.85,
  },
};
