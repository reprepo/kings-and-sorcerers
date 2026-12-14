// Vaikeustasot. Kaikki tasot pelaavat samoilla säännöillä: ero on vain ajattelun tiheydessä ja taidoissa.
export type Level = 'easy' | 'normal' | 'hard';

export interface Skill {
  pace: number;        // askelia ajatusten välissä
  workers: number;     // työläisiä enintään
  barracks: number;    // parakkeja enintään
  army: number;        // armeijan ruoka enintään
  trainBurst: number;  // sotilaita kerralla yhdessä koulutuserässä ennen taukoa
  trainRest: number;   // koulutustauko sekunteina erän valmistumisen jälkeen
  projects: number;    // rakennuksia työn alla yhtä aikaa
  towers: number;
  upgrades: number;    // ylin kehitystaso
  scouts: number;
  mains: number;
  margin: number;      // näin monta kertaa vahvempi sen pitää uskoa olevansa ennen hyökkäystä
  firstAttack: number; // minuutti, jota ennen ei hyökätä
  launch: number;      // pienin hyökkäyserä, joka lähtee (ruokana)
  wave: number;        // ensimmäisen hyökkäyserän enimmäiskoko (ruokana)
  waveStep: number;    // kuinka paljon hyökkäyserä kasvaa hyökkäystä kohti
  waveMax: number;     // yksittäisen hyökkäyserän ehdoton yläraja (ruokana)
  attackRest: number;  // vähimmäistauko hyökkäyserien välissä (sekunteina)
  kingBuilds: boolean; // kuningas auttaa rakentamisessa
  counters: boolean;   // joukot valitaan vihollisen joukkojen mukaan
  focus: boolean;      // ohjaa taistelua: kohteet, kuningas, vetäytyminen ajoissa
  doubts: boolean;     // epäilee karttaansa
  tricks: number;      // huijaamisen into 0..1
}

export const SKILLS: Record<Level, Skill> = {
  easy: {
    pace: 60, workers: 6, barracks: 1, army: 24, trainBurst: 2, trainRest: 40, projects: 1, towers: 1, upgrades: 1, scouts: 1, mains: 1, margin: 1.15, firstAttack: 6.5, launch: 6, wave: 10, waveStep: 2, waveMax: 16, attackRest: 75,
    kingBuilds: false, counters: false, focus: false, doubts: false, tricks: 0,
  },
  normal: {
    pace: 34, workers: 10, barracks: 2, army: 42, trainBurst: 3, trainRest: 24, projects: 1, towers: 1, upgrades: 2, scouts: 1, mains: 2, margin: 1.15, firstAttack: 6, launch: 8, wave: 12, waveStep: 3, waveMax: 24, attackRest: 55,
    kingBuilds: false, counters: true, focus: true, doubts: false, tricks: 0.4,
  },
  hard: {
    pace: 16, workers: 16, barracks: 3, army: 64, trainBurst: 4, trainRest: 14, projects: 2, towers: 2, upgrades: 3, scouts: 2, mains: 2, margin: 1.15, firstAttack: 5.5, launch: 12, wave: 16, waveStep: 4, waveMax: 32, attackRest: 40,
    kingBuilds: true, counters: true, focus: true, doubts: true, tricks: 0.85,
  },
};
