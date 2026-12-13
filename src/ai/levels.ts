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
  kingBuilds: boolean; // kuningas auttaa rakentamisessa
  counters: boolean;   // joukot valitaan vihollisen joukkojen mukaan
  focus: boolean;      // ohjaa taistelua: kohteet, kuningas, vetäytyminen ajoissa
  doubts: boolean;     // epäilee karttaansa
  tricks: number;      // huijaamisen into 0..1
}

export const SKILLS: Record<Level, Skill> = {
  easy: {
    pace: 50, workers: 9, barracks: 1, army: 40, projects: 1, towers: 1, upgrades: 1, scouts: 1, mains: 1, margin: 1.15, firstAttack: 11.5, launch: 22,
    kingBuilds: false, counters: false, focus: false, doubts: false, tricks: 0,
  },
  normal: {
    pace: 24, workers: 15, barracks: 3, army: 85, projects: 2, towers: 2, upgrades: 2, scouts: 1, mains: 2, margin: 1.2, firstAttack: 10.5, launch: 36,
    kingBuilds: true, counters: true, focus: true, doubts: false, tricks: 0.5,
  },
  hard: {
    pace: 10, workers: 26, barracks: 5, army: 130, projects: 3, towers: 2, upgrades: 3, scouts: 2, mains: 3, margin: 1.15, firstAttack: 10, launch: 50,
    kingBuilds: true, counters: true, focus: true, doubts: true, tricks: 1,
  },
};
