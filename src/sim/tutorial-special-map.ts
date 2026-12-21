// Erikoisjoukkotutoriaalin käsin tehty 88×88-kartta: oma tukikohta lännessä, joki ja yksi silta keskellä, vihollisen linnoitus muurin
// takana idässä. Kaikki vaiheiden paikat ovat täällä, jotta luvut (tutorial-special-ch1..4.ts) ja vihollinen (-foe.ts) käyttävät samoja pisteitä.
import { HOME_MINE_GOLD, TUTORIAL_MINE_GOLD } from './data';
import { mapBrush } from './tutorial-kit';
import { T, type MineSpec, type Vec } from './types';

export const SPECIAL_MAP_SIZE = 88;

export const PLAYER_BASE: Vec = { x: 18.5, y: 48.5 };
export const ENEMY_BASE: Vec = { x: 78.5, y: 47.5 };

// ---- Oma puoli ----
export const FORT_SPOT: Vec = { x: 14, y: 45 };         // valmiin linnoituksen vasen yläruutu
export const YARD: Vec = { x: 25.5, y: 47.5 };          // aukea tukikohdan edessä: uudet joukot ja ryhmitys
export const MEADOW: Vec = { x: 13.5, y: 57.5 };        // lisämaatilat
export const TECH_SPOT: Vec = { x: 20.5, y: 41.5 };     // sepän paja ja talli
export const KNOWLEDGE_SPOT: Vec = { x: 17.5, y: 41.5 }; // viisaiden torni
export const SANCTUM_SPOT: Vec = { x: 24.5, y: 54.5 };  // taian pyhäkkö
export const WORKSHOP_SPOT: Vec = { x: 20.5, y: 54.5 };
export const AIR_SPOT: Vec = { x: 26.5, y: 41.5 };      // ilmakeskus
export const PIGEON_PATH: readonly Vec[] = [{ x: 46.5, y: 41.5 }, { x: 27.5, y: 37.5 }, { x: 29.5, y: 57.5 }]; // vihollisen kyyhky lentää tukikohdan ohi
// ---- Etuvartio joen länsipuolella (vaihe 4) ----
export const OUTPOST: Vec = { x: 32.5, y: 29.5 };
// ---- Joki ----
export const BRIDGE_WEST: Vec = { x: 37.5, y: 47.5 };
export const BRIDGE_MID: Vec = { x: 43.5, y: 47.5 };
export const BRIDGE_EAST: Vec = { x: 49.5, y: 47.5 };
export const TRAP_SPOT: Vec = { x: 36.5, y: 47.5 };     // tie sillalta tukikohtaan: ruutikärryn ansa
export const NARROWS: Vec = { x: 43.5, y: 14.5 };       // joki on tässä 3 ruutua leveä: jääsilta
export const NARROWS_WEST: Vec = { x: 39.5, y: 14.5 };
export const NARROWS_EAST: Vec = { x: 48.5, y: 14.5 };
// ---- Joen itäpuoli ----
export const VANGUARD: Vec = { x: 55.5, y: 72.5 };      // oma etujoukko saarroksissa
export const VANGUARD_SAFE: Vec = { x: 49.5, y: 62.5 }; // tänne etujoukko käsketään
export const DEPOT: Vec = { x: 57.5, y: 26.5 };         // vartioleiri: torni ja varastoja (vaihe 6)
export const CAMP: Vec = { x: 62.5, y: 47.5 };          // kokoontumisleiri muurin edessä
// ---- Vihollisen linnoitus ----
export const WALL_X = 71;                               // muuri on yksi pystysuora rivi vuorten välissä
export const WALL_Y: readonly [number, number] = [33, 61];
export const GATES: readonly number[] = [47, 48];       // porttien y-ruudut
export const BREACH: Vec = { x: 70.5, y: 40.5 };        // suositeltu murtokohta, kaukana portin vartijoista
export const COURTYARD: Vec = { x: 75.5, y: 47.5 };
export const FOE_FORT_SPOT: Vec = { x: 79, y: 45 };     // linnoituksen vasen yläruutu
export const FOE_KING: Vec = { x: 77.5, y: 46.5 };

/** Kotikaivokset ovat kolme kertaa tavallista suuremmat: lopputaistelun aallot eivät lopu, joten hitaankaan pelaajan kulta ei saa loppua. */
const HOME_GOLD = HOME_MINE_GOLD * 3;

export interface SpecialMapData { terrain: Uint8Array; mines: MineSpec[] }

export function buildSpecialMap(): SpecialMapData {
  const N = SPECIAL_MAP_SIZE;
  const terrain = new Uint8Array(N * N).fill(T.GRASS);
  const { set, rect, disc } = mapBrush(terrain, N);

  // Vuoret reunoilla
  rect(0, 0, N - 1, 2, T.MOUNTAIN);
  rect(0, N - 3, N - 1, N - 1, T.MOUNTAIN);
  rect(0, 0, 2, N - 1, T.MOUNTAIN);
  rect(N - 3, 0, N - 1, N - 1, T.MOUNTAIN);

  // Joki: 6 ruutua leveä, pohjoisen kapeikossa 3. Se mutkittelee vain kapeikon ja sillan ulkopuolella.
  for (let y = 0; y < N; y++) {
    const straight = y <= 22 || (y >= 40 && y <= 55);
    const bend = straight ? 0 : Math.round(Math.sin((y < 40 ? y - 22 : y - 55) * 0.18) * 1.6);
    const narrow = y >= 11 && y <= 18;
    for (let x = narrow ? 42 : 41; x <= (narrow ? 44 : 46); x++) set(x + bend, y, T.WATER);
  }
  rect(40, 46, 47, 48, T.BRIDGE);

  // Metsät: kaksi oman tukikohdan vieressä (saha on pohjoisemman reunassa), loput maisemaksi ja suojaksi
  disc(11.5, 33.5, 5.0, T.FOREST);
  disc(26.5, 66.5, 5.0, T.FOREST);
  disc(9.5, 70.5, 4.0, T.FOREST);
  disc(22.5, 15.5, 5.0, T.FOREST);
  disc(36.5, 72.5, 3.2, T.FOREST);
  disc(55.5, 13.5, 2.6, T.FOREST);
  disc(62.5, 62.5, 2.6, T.FOREST);
  disc(64.5, 76.5, 3.6, T.FOREST);
  // Oman puolen vuoret: etuvartio on solassa
  disc(25.5, 27.5, 2.6, T.MOUNTAIN);
  disc(37.5, 35.5, 2.0, T.MOUNTAIN);

  // Linnoitusta suojaavat vuoret muurin pohjois- ja eteläpuolella
  rect(WALL_X - 2, 0, WALL_X + 2, WALL_Y[0] - 1, T.MOUNTAIN);
  rect(WALL_X - 2, WALL_Y[1] + 1, WALL_X + 2, N - 1, T.MOUNTAIN);
  rect(WALL_X, 0, N - 1, WALL_Y[0] - 7, T.MOUNTAIN);
  rect(WALL_X, WALL_Y[1] + 7, N - 1, N - 1, T.MOUNTAIN);

  const mines: MineSpec[] = [
    { x: 7, y: 43, gold: HOME_GOLD },
    { x: 7, y: 52, gold: HOME_GOLD },
    { x: 81, y: 36, gold: TUTORIAL_MINE_GOLD },
  ];
  for (const m of mines) rect(m.x, m.y, m.x + 1, m.y + 1, T.MINE);
  return { terrain, mines };
}
