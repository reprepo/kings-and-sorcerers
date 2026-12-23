// Mantereen kultainen testi: Saariston lisäys ei saa muuttaa Mantereen karttoja tai ottelun alkua yhtään.
// Tiivisteet laskettiin koodista ennen Saariston lisäämistä. Jos jokin näistä muuttuu, Mantereen kartat ovat muuttuneet.
// Päivitetty, kun hajallaan olevien kaivosten vähimmäismäärä nousi kahdella (mapgen.ts EXTRA_MINES): kaikissa kartoissa vanhat
// kaivokset ovat samat ja samassa järjestyksessä, ja uudet tulevat niiden perään. Ilman nousua tiivisteet olivat ennallaan.
// Päivitetty 23.12.2026, kun joet levennettiin vähintään kolmeen ruutuun (mapgen.ts widenRivers): kodit, sillat ja pyörteet pysyivät
// samoina kaikissa näissä kartoissa.
import { describe, expect, it } from 'vitest';
import { HOME_MINE_GOLD, MINE_GOLD } from '../src/sim/data';
import { generateMap, type GameMap } from '../src/sim/mapgen';
import { createScenario, practice } from '../src/sim/scenario';
import { MAP_SIZES, type MapSizeKey, type MatchSetup, type TeamSpawnMode } from '../src/sim/types';

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Aloituskaivosten kulta nousi myöhemmin 5000:sta 8500:aan ja muiden tavallisten 6500:aan. Tiivisteeseen ne luetaan vanhoina,
 *  joten kaiken muun pitää yhä olla ennallaan. Kartassa tavallisen kaivoksen kulta puuttui (old = undefined), ja ottelussa se oli 5000. */
const OLD_MINE_GOLD = 5000;
const oldGold = (mines: unknown, old?: number): unknown =>
  JSON.parse(JSON.stringify(mines, (k, v: unknown) => ((k === 'gold' || k === 'maxGold') && (v === HOME_MINE_GOLD || v === MINE_GOLD) ? old : v)));

/** Vain ne kentät, jotka kartalla oli ennen Saaristoa, samassa järjestyksessä. */
const mapHash = (m: GameMap): string => fnv(Array.from(m.terrain).join(',') + JSON.stringify({
  terrain: undefined, playerBase: m.playerBase, enemyBase: m.enemyBase,
  ...(m.teamBases ? { teamBases: m.teamBases } : {}), ...(m.bases ? { bases: m.bases } : {}),
  sites: m.sites, mines: oldGold(m.mines), whirlpools: m.whirlpools, riverKind: m.riverKind,
}));

const MODES: Record<string, [boolean, TeamSpawnMode, number | undefined]> = {
  duel: [false, 'sides', undefined], sides: [true, 'sides', undefined], random: [true, 'random', undefined],
  ffa3: [false, 'sides', 3], ffa6: [false, 'sides', 6],
};

const GOLDEN: [MapSizeKey, string, string, string][] = [
  ['small', 'duel', 'kulta', '419492e6'],
  ['small', 'duel', 'saari-7', '795004d6'],
  ['small', 'sides', 'kulta', 'b48976a6'],
  ['small', 'sides', 'saari-7', '26fc8d81'],
  ['small', 'random', 'kulta', '09c43b2e'],
  ['small', 'random', 'saari-7', '786fa04d'],
  ['small', 'ffa3', 'kulta', 'deb6a934'],
  ['small', 'ffa3', 'saari-7', '56b9cfd2'],
  ['medium', 'duel', 'kulta', '1aa6b652'],
  ['medium', 'duel', 'saari-7', '1d055e42'],
  ['medium', 'sides', 'kulta', '27770b52'],
  ['medium', 'sides', 'saari-7', '88e1f43d'],
  ['medium', 'random', 'kulta', '843a4e5a'],
  ['medium', 'random', 'saari-7', 'c99f90dd'],
  ['medium', 'ffa3', 'kulta', 'fb256388'],
  ['medium', 'ffa3', 'saari-7', 'f75e007b'],
  ['large', 'duel', 'kulta', 'da526fbe'],
  ['large', 'duel', 'saari-7', 'a56cce6e'],
  ['large', 'sides', 'kulta', '05c556e9'],
  ['large', 'sides', 'saari-7', '2dfdf6b6'],
  ['large', 'random', 'kulta', 'c610999c'],
  ['large', 'random', 'saari-7', '32a946bf'],
  ['large', 'ffa3', 'kulta', 'd959c8c0'],
  ['large', 'ffa3', 'saari-7', '397d1f53'],
  ['large', 'ffa6', 'kulta', '29bae452'],
  ['large', 'ffa6', 'saari-7', '589c988a'],
  ['huge', 'duel', 'kulta', '7058d8eb'],
  ['huge', 'duel', 'saari-7', '8919cc1a'],
  ['huge', 'sides', 'kulta', '22a2279d'],
  ['huge', 'sides', 'saari-7', '169aabf8'],
  ['huge', 'random', 'kulta', '375b765a'],
  ['huge', 'random', 'saari-7', '3e3c1018'],
  ['huge', 'ffa3', 'kulta', '6f907d49'],
  ['huge', 'ffa3', 'saari-7', '8add842c'],
  ['huge', 'ffa6', 'kulta', '534739d5'],
  ['huge', 'ffa6', 'saari-7', '8325ffa6'],
  ['massive', 'duel', 'kulta', 'f38ba6c8'],
  ['massive', 'duel', 'saari-7', '2401f84b'],
  ['massive', 'sides', 'kulta', '36a4dadb'],
  ['massive', 'sides', 'saari-7', '3d3f5147'],
  ['massive', 'random', 'kulta', 'b53c3218'],
  ['massive', 'random', 'saari-7', '43c8b798'],
  ['massive', 'ffa3', 'kulta', '89d73384'],
  ['massive', 'ffa3', 'saari-7', '0e669241'],
  ['massive', 'ffa6', 'kulta', '8d17ec1f'],
  ['massive', 'ffa6', 'saari-7', '8b532bc6'],
];

const SCENARIOS: Record<string, string> = {
  'practice-medium': 'ecb2c125',
  'duel-large': '678d4e6e',
  'teams-huge': 'acb0375b',
  'ffa4-massive': '49a511f7',
};

const seats = (teams: number[], faction: 'brute' | 'noble'): MatchSetup['players'] =>
  teams.map((t) => ({ faction, team: t as 0, control: 'seat' as const }));
const SETUPS: Record<string, MatchSetup> = {
  'practice-medium': practice('kulta', 'brute', MAP_SIZES.medium),
  'duel-large': { seed: 'saari-7', mapSize: MAP_SIZES.large, players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] },
  'teams-huge': { seed: 'kulta', mapSize: MAP_SIZES.huge, players: seats([0, 0, 1, 1], 'brute') },
  'ffa4-massive': { seed: 'kulta', mapSize: MAP_SIZES.massive, ffa: true, players: seats([0, 1, 2, 3], 'noble') },
};

describe('Manner-kartta ennallaan', () => {
  it('generateMap tuottaa täsmälleen saman kartan kuin ennen Saaristoa', () => {
    for (const [size, mode, seed, hash] of GOLDEN) {
      const [teams, spawn, count] = MODES[mode];
      expect(`${size} ${mode} ${seed} ${mapHash(generateMap(seed, teams, MAP_SIZES[size], spawn, count))}`)
        .toBe(`${size} ${mode} ${seed} ${hash}`);
    }
  }, 60_000);

  it('Manner-ottelun alku on ennallaan, myös kun mapKind on annettu', () => {
    for (const [name, setup] of Object.entries(SETUPS)) {
      for (const s of [setup, { ...setup, mapKind: 'classic' as const }]) {
        const w = createScenario(s).world;
        const h = fnv(Array.from(w.ground[0]).join(',') + JSON.stringify(w.units.map((u) => [u.id, u.owner, u.kind, u.x, u.y]))
          + JSON.stringify(w.buildings.map((b) => [b.id, b.kind, b.x, b.y])) + JSON.stringify(oldGold(w.mines, OLD_MINE_GOLD))
          + JSON.stringify(w.players.map((p) => [p.base, p.gold, p.wood])));
        expect(`${name} ${h}`).toBe(`${name} ${SCENARIOS[name]}`);
      }
    }
  }, 60_000);
});
