// Saaristotutoriaalin käsin tehty 100×100-kartta: neljä saarta, joiden välissä on vähintään STRAIT_MIN ruutua vettä.
// Kaikki vaiheiden paikat ovat täällä, jotta luvut (tutorial-sea-ch1..4.ts) käyttävät samoja pisteitä.
import type { IslandSpec } from './archipelago';
import { BIG_MINE_GOLD, HOME_MINE_GOLD, TUTORIAL_MINE_GOLD } from './data';
import { mapBrush } from './tutorial-kit';
import { T, idx, type MineSpec, type Vec } from './types';

export const SEA_MAP_SIZE = 100;

/** home = oma saari, drill = harjoitussaari, gold = kultasaari, foe = vihollisen pääsaari. */
export type SeaIsland = 'home' | 'drill' | 'gold' | 'foe';
export const ISLANDS: Record<SeaIsland, { at: Vec; r: number }> = {
  home: { at: { x: 24.5, y: 74.5 }, r: 17 },
  drill: { at: { x: 22.5, y: 36.5 }, r: 7 },
  gold: { at: { x: 51.5, y: 51.5 }, r: 8 },
  foe: { at: { x: 76.5, y: 24.5 }, r: 16 },
};

export const PLAYER_BASE: Vec = { x: 24.5, y: 76.5 };
export const ENEMY_BASE: Vec = { x: 79.5, y: 23.5 };     // linnoitus saaren keskellä: kuninkaalta on joka rantaan noin 15 ruutua

// Oma saari
export const HARBOUR: Vec = { x: 25.5, y: 58.5 };       // suositeltu telakan paikka pohjoisrannassa
export const HOME_SEA: Vec = { x: 22.5, y: 55.5 };      // vesi telakan edustalla, lastausmatkan päässä rannasta
export const HOME_LANDING: Vec = { x: 29.5, y: 59.5 };  // ranta, johon kotiin palaavat puretaan
export const EAST_SHORE: Vec = { x: 39.5, y: 72.5 };    // itäranta: vihollisen maihinnousu ja viestinviejän kaappaus
export const EAST_SEA: Vec = { x: 45.5, y: 72.5 };
export const AIR_SPOT: Vec = { x: 33.5, y: 72.5 };      // ilmakeskukselle varattu aukea
export const KNOWLEDGE_SPOT: Vec = { x: 24.5, y: 69.5 }; // viisaiden torni
export const MEADOW: Vec = { x: 22.5, y: 85.5 };        // lisämaatilat
export const TOWER_SPOT: Vec = { x: 31.5, y: 66.5 };    // valmis jousitorni
// Harjoitussaari
export const DRILL_LANDING: Vec = { x: 23.5, y: 42.5 }; // etelärannan purkupaikka
export const DRILL_POST: Vec = { x: 23.5, y: 32.5 };    // toinen kohta saarella (käskyt merellä)
// Kultasaari
export const GOLD_MINE: Vec = { x: 54, y: 49 };         // ison kaivoksen vasen yläruutu
export const GOLD_LANDING: Vec = { x: 46.5, y: 56.5 };
export const GOLD_MAIN: Vec = { x: 49.5, y: 51.5 };     // päärakennuksen paikka kaivoksen vieressä
// Vihollisen pääsaari
export const STRONG_BEACH: Vec = { x: 66.5, y: 34.5 };  // lounaisranta, vahvasti puolustettu
export const WEAK_BEACH: Vec = { x: 66.5, y: 13.5 };    // luoteisranta, heikommin puolustettu
export const STRONG_SEA: Vec = { x: 60.5, y: 39.5 };
export const WEAK_SEA: Vec = { x: 60.5, y: 10.5 };
export const COAST_TOWER: Vec = { x: 65, y: 31 };       // rannan tulituksen kohde (vasen yläruutu)
// Luvun 2 tapahtumat merellä
export const AMBUSH_SEA: Vec = { x: 44.5, y: 38.5 };    // saattueen jahtaaja lähtee täältä
export const RAID_SEA: Vec = { x: 78.5, y: 70.5 };      // vihollisen maihinnousulaiva lähtee täältä
export const RAID_TARGET: Vec = { x: 32.5, y: 69.5 };   // tänne maihin nousseet hyökkäävät
export const LOOKOUT: Vec = { x: 38.5, y: 68.5 };       // koillisranta: velho kaappaa viestinviejän tästä
export const WATCH_TOWER: Vec = { x: 37.5, y: 71.5 };  // tähystystorni, joka valaisee itärannan (vaiheesta 6 alkaen)
export const COURIER_SEA: Vec = { x: 56.5, y: 62.5 };   // vihollisen viestinviejä lähtee täältä
/** Viestinviejän reittipisteet. Se kääntyy seuraavaa kohti jo noin 5 ruutua ennen pistettä, joten se ei nouse maihin. */
export const COURIER_PATH: readonly Vec[] = [{ x: 37.5, y: 64.5 }, { x: 42.9, y: 78.5 }];
export const FLEET_SEA: Vec = { x: 58.5, y: 84.5 };     // laivat, joille käskyä viedään
export const ANCHORAGES: readonly Vec[] = [{ x: 41.5, y: 52.5 }, { x: 48.5, y: 80.5 }]; // ankkurissa olevien laivojen paikat (tulilaiva)

export interface SeaMapData { terrain: Uint8Array; mines: MineSpec[]; islands: IslandSpec[] }

/** Rantaviivan muoto: hieman epäsäännöllinen ympyrä, aina sama. */
const coast = (angle: number, seed: number): number => 1 + 0.035 * Math.sin(3 * angle + seed) + 0.025 * Math.sin(5 * angle + seed * 2.3);

export function buildSeaMap(): SeaMapData {
  const N = SEA_MAP_SIZE;
  const terrain = new Uint8Array(N * N).fill(T.WATER);
  const { rect, disc } = mapBrush(terrain, N);

  Object.values(ISLANDS).forEach(({ at, r }, i) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = x + 0.5 - at.x, dy = y + 0.5 - at.y;
      if (Math.hypot(dx, dy) <= r * coast(Math.atan2(dy, dx), i + 1)) terrain[idx(x, y, N)] = T.GRASS;
    }
  });

  // Oma saari: metsät lännessä ja etelässä, aukea tukikohta ja avoimet rannat pohjoisessa ja idässä
  disc(13.5, 66.5, 3.6, T.FOREST);
  disc(13.5, 83.5, 3.4, T.FOREST);
  disc(32.5, 85.5, 2.8, T.FOREST);
  // Harjoitussaari: vähän puita
  disc(18.5, 35.5, 1.8, T.FOREST);
  // Kultasaari: pari puuta pohjoisrannalla
  disc(50.5, 45.5, 1.2, T.FOREST);
  // Vihollisen pääsaari: vuorijono erottaa rannat, joten kummaltakin on oma reittinsä linnoitukselle
  disc(65.5, 23.5, 3.2, T.MOUNTAIN);
  disc(70.5, 22.5, 2.2, T.MOUNTAIN);
  disc(86.5, 31.5, 3.0, T.FOREST);
  disc(76.5, 11.5, 2.2, T.FOREST);

  const mines: MineSpec[] = [
    { x: 12, y: 74, gold: HOME_MINE_GOLD },
    { x: 33, y: 79, gold: HOME_MINE_GOLD },
    { x: GOLD_MINE.x, y: GOLD_MINE.y, gold: BIG_MINE_GOLD, big: true },
    { x: 87, y: 20, gold: TUTORIAL_MINE_GOLD },
    { x: 78, y: 33, gold: TUTORIAL_MINE_GOLD },
  ];
  for (const m of mines) {
    const size = m.big ? 3 : 2;
    rect(m.x, m.y, m.x + size - 1, m.y + size - 1, T.MINE);
  }

  const count = (at: Vec, r: number): number => {
    let n = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (terrain[idx(x, y, N)] !== T.WATER && Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y) <= r * 1.1) n++;
    }
    return n;
  };
  const island = (key: SeaIsland, kind: IslandSpec['kind'], player: number | null, own: number[], harbour: IslandSpec['harbour']): IslandSpec =>
    ({ kind, at: ISLANDS[key].at, r: ISLANDS[key].r, tiles: count(ISLANDS[key].at, ISLANDS[key].r), player, mines: own, harbour });
  return {
    terrain, mines,
    islands: [
      island('home', 'start', 0, [0, 1], { x: 24, y: 58, side: 'n' }),
      island('foe', 'start', 1, [3, 4], { x: 75, y: 37, side: 's' }),
      island('gold', 'rich', null, [2], { x: 50, y: 57, side: 's' }),
      island('drill', 'small', null, [], { x: 21, y: 30, side: 'n' }),
    ],
  };
}
