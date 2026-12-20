// Vaikeustasot. Kaikki tasot pelaavat samoilla säännöillä: ero on vain ajattelun tiheydessä ja taidoissa.
import type { AutoSpell } from '../sim/types';

export type Level = 'easy' | 'normal' | 'hard';

export interface Skill {
  pace: number;        // askelia ajatusten välissä
  workers: number;     // työläisiä enintään
  barracks: number;    // parakkeja enintään
  workshops: number;   // työpajoja enintään
  army: number;        // armeijan ruoka enintään
  trainBurst: number;  // sotilaita kerralla yhdessä koulutuserässä ennen taukoa
  trainRest: number;   // koulutustauko sekunteina erän valmistumisen jälkeen
  projects: number;    // rakennuksia työn alla yhtä aikaa
  towers: number;
  upgrades: number;    // ylin kehitystaso
  scouts: number;
  mains: number;       // päärakennuksia enintään (koti ja laajennukset)
  // Laajentuminen (economy.ts): uusi päärakennus kaivoksen luo
  expandAt: number;    // minuutti, josta alkaen ensimmäinen laajennus rakennetaan
  expandEvery: number; // minuuttia laajennusten välissä
  expandArmy: number;  // armeijaa (ruokana) vähintään ennen laajennusta
  perMain: number;     // lisätyöläisiä jokaista kultaa kaivavaa laajennusta kohti
  outTowers: number;   // torneja laajennusta kohti
  outBold: number;     // kiistanalaisen (vihollisen puoleisen) laajennuspaikan sakko: pienempi = rohkeampi
  margin: number;      // näin monta kertaa vahvempi sen pitää uskoa olevansa ennen hyökkäystä
  firstAttack: number; // minuutti, jota ennen ei hyökätä
  launch: number;      // pienin hyökkäyserä, joka lähtee alkupelissä (ruokana)
  wave: number;        // 5 minuutin hyökkäyserän enimmäiskoko (ruokana)
  waveStep: number;    // kuinka paljon aiemmat hyökkäykset kasvattavat erää ajan lisäksi
  waveMax: number;     // 30+ minuutin hyökkäyserän yläraja (ruokana)
  attackRest: number;  // vähimmäistauko hyökkäyserien välissä (sekunteina)
  heavy: boolean;      // panostaa loppupelissä raskaisiin yksiköihin (katapultit, jätit, flying wagonit / M.O.L.E:t)
  kingBuilds: boolean; // kuningas auttaa rakentamisessa
  counters: boolean;   // joukot valitaan vihollisen joukkojen mukaan
  focus: boolean;      // ohjaa taistelua: kohteet, kuningas, vetäytyminen ajoissa
  doubts: boolean;     // epäilee karttaansa
  tricks: number;      // huijaamisen into 0..1
  // Ilmasota (SAARISTO_JA_ILMASOTA.md, luku 8)
  airForce: boolean;   // rakentaa Air complexin, ajaa nähdyt lentävät pois hävittäjillä ja käyttää pommittajia
  airFrom: number;     // minuutti, josta alkaen Air complex rakennetaan, vaikkei vihollisen lentäviä ole nähty
  bombers: number;     // pommittajia enintään loppupelissä
  fighters: number;    // hävittäjiä enintään (vain, kun vihollisen lentäviä on nähty)
  raidRisk: number;    // kuinka paljon ilmatorjuntaa pommittajaa kohti hyväksytään iskun kohteessa ja matkalla
  rockets: number;     // rocket towereita enintään, kun vihollisen lentäviä on nähty
  rocketWatch: number; // minuutti, josta alkaen yksi rocket tower tehdään varmuuden vuoksi (Infinity = vain nähtyihin)
  landings: boolean;   // maihinlasku ilmakuljetuksella
  kingFlight: 'never' | 'flee' | 'escorted'; // kuninkaan kuljettaminen: ei koskaan / vain pakoon / pakoon saattajien kanssa
  // Saaristo (SAARISTO_JA_ILMASOTA.md, luku 8, naval.ts)
  isles: readonly [number, number]; // uusia saaria vähintään ja enintään (ottelu arpoo väliltä)
  richFirst: boolean;  // valtaa rikkaat saaret (iso kaivos) ensin
  ships: number;       // kuljetuslaivoja enintään
  settlers: number;    // työläisiä uuden saaren retkikunnassa
  guards: number;      // sotilaita retkikunnan mukana
  landing: 'bare' | 'escorted' | 'cleared'; // maihinnousu: ilman saattajia / fighter shipien saattamana / battleshipit tyhjentävät rannan ensin
  // Merisota (fleet.ts)
  fleet: 'fixed' | 'react' | 'flagship'; // laivaston koostumus: aina sama / vastaa nähtyihin laivoihin ja lentäviin / vastaa ja käyttää flagshipiä
  fleetFood: number;   // sota-alusten ruoka enintään
  specials: number;    // tulilaivoja (Brute) enintään; 0 = ei erikoislaivoja. Noble tekee sukellusveneen, kun specials > 0.
  seaReach: number;    // kuinka kaukana telakasta nähtyjä vihollislaivoja jahdataan (ruutuja); 0 = ei jahdata
  // Uudet joukot (UUDET_JOUKOT.md, luku 10)
  footmen: 'rare' | 'plain' | 'counter'; // kilpimies ja kentauri: joskus / aina / vastauksena nähtyihin joukkoihin. Helppo ei myöskään käytä kilpimuuria.
  carts: 'never' | 'breach' | 'traps';   // ruutikärry: ei / linnoitteita vastaan / myös ansana (carts.ts)
  mines: 'never' | 'harbour' | 'straits'; // miinalaiva: ei / oman telakan suojaksi / salmiin, ja raivaa vihollisen miinoja (minelayer.ts)
  pigeons: 'never' | 'urgent' | 'wary';  // viestikyyhky: ei / kiireisiin käskyihin / kaikkiin, mutta ei nähtyjen jousimiesten yli (post.ts)
  griffins: 'never' | 'workers' | 'couriers'; // griippiratsastaja: ei / työläisten kimppuun / myös viestintuojien (griffins.ts)
  mages: 'never' | 'basic' | 'all';      // säävelho ja manaaja: ei / peruskyvyt / kaikki (mages.ts)
  autocast: readonly AutoSpell[];        // velhon automaattitila (deceit.ts)
  apprentices: number;                   // velhon oppilaita enintään (deceit.ts)
}

export const SKILLS: Record<Level, Skill> = {
  easy: {
    pace: 50, workers: 8, barracks: 1, workshops: 0, army: 93, trainBurst: 3, trainRest: 26, projects: 1, towers: 1, upgrades: 1, scouts: 1, mains: 3, margin: 1.15, firstAttack: 6, launch: 6, wave: 10, waveStep: 2, waveMax: 42, attackRest: 65,
    expandAt: 7, expandEvery: 5, expandArmy: 8, perMain: 3, outTowers: 1, outBold: 14,
    heavy: false, kingBuilds: false, counters: false, focus: false, doubts: false, tricks: 0,
    airForce: false, airFrom: Infinity, bombers: 0, fighters: 0, raidRisk: 0, rockets: 1, rocketWatch: Infinity, landings: false, kingFlight: 'never',
    isles: [1, 2], richFirst: false, ships: 2, settlers: 3, guards: 1, landing: 'bare',
    fleet: 'fixed', fleetFood: 3, specials: 0, seaReach: 0,
    footmen: 'rare', carts: 'never', mines: 'never', pigeons: 'never', griffins: 'never', mages: 'never', autocast: [], apprentices: 0,
  },
  normal: {
    pace: 26, workers: 14, barracks: 3, workshops: 2, army: 160, trainBurst: 5, trainRest: 12, projects: 2, towers: 2, upgrades: 2, scouts: 1, mains: 4, margin: 1.15, firstAttack: 5.5, launch: 8, wave: 12, waveStep: 4, waveMax: 78, attackRest: 45,
    expandAt: 6.5, expandEvery: 4, expandArmy: 8, perMain: 4, outTowers: 1, outBold: 10,
    heavy: true, kingBuilds: false, counters: true, focus: true, doubts: false, tricks: 0.4,
    airForce: true, airFrom: 13, bombers: 3, fighters: 3, raidRisk: 0.9, rockets: 2, rocketWatch: Infinity, landings: false, kingFlight: 'flee',
    isles: [3, 4], richFirst: false, ships: 4, settlers: 4, guards: 2, landing: 'escorted',
    fleet: 'react', fleetFood: 15, specials: 1, seaReach: 34,
    footmen: 'plain', carts: 'breach', mines: 'harbour', pigeons: 'urgent', griffins: 'workers', mages: 'basic', autocast: ['heal'], apprentices: 1,
  },
  hard: {
    pace: 12, workers: 20, barracks: 4, workshops: 2, army: 217, trainBurst: 8, trainRest: 5, projects: 3, towers: 3, upgrades: 3, scouts: 2, mains: 5, margin: 1.15, firstAttack: 5, launch: 10, wave: 16, waveStep: 6, waveMax: 112, attackRest: 30,
    expandAt: 5.5, expandEvery: 3, expandArmy: 8, perMain: 5, outTowers: 2, outBold: 6,
    heavy: true, kingBuilds: true, counters: true, focus: true, doubts: true, tricks: 0.85,
    airForce: true, airFrom: 11, bombers: 5, fighters: 5, raidRisk: 0.6, rockets: 3, rocketWatch: 17, landings: true, kingFlight: 'escorted',
    isles: [99, 99], richFirst: true, ships: 6, settlers: 5, guards: 3, landing: 'cleared',
    fleet: 'flagship', fleetFood: 30, specials: 3, seaReach: 40,
    footmen: 'counter', carts: 'traps', mines: 'straits', pigeons: 'wary', griffins: 'couriers', mages: 'all', autocast: ['heal', 'mindControl'], apprentices: 3,
  },
};
