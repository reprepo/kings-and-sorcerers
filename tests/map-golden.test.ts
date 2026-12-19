// Klassisen kartan kultainen testi: Saariston lisäys ei saa muuttaa Classicin karttoja tai ottelun alkua yhtään.
// Tiivisteet laskettiin koodista ennen Saariston lisäämistä. Jos jokin näistä muuttuu, Classicin kartat ovat muuttuneet.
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

/** Aloituskaivosten kulta nousi myöhemmin 5000:sta 8500:aan. Tiivisteeseen se luetaan vanhana, joten kaiken muun pitää yhä
 *  olla ennallaan. Kartassa tavallisen kaivoksen kulta puuttui (old = undefined), ja ottelussa se oli MINE_GOLD. */
const oldGold = (mines: unknown, old?: number): unknown => JSON.parse(JSON.stringify(mines, (_, v: unknown) => (v === HOME_MINE_GOLD ? old : v)));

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
  ['small', 'duel', 'kulta', '0d23461e'],
  ['small', 'duel', 'saari-7', 'f9681f43'],
  ['small', 'sides', 'kulta', '7dbc8884'],
  ['small', 'sides', 'saari-7', '0f58f902'],
  ['small', 'random', 'kulta', 'bfeda44f'],
  ['small', 'random', 'saari-7', 'ef6739fd'],
  ['small', 'ffa3', 'kulta', '1428d61c'],
  ['small', 'ffa3', 'saari-7', '7960293d'],
  ['medium', 'duel', 'kulta', '8af8c2ba'],
  ['medium', 'duel', 'saari-7', 'b19ee2d1'],
  ['medium', 'sides', 'kulta', '69022fa0'],
  ['medium', 'sides', 'saari-7', '3c4abbca'],
  ['medium', 'random', 'kulta', 'e2b44716'],
  ['medium', 'random', 'saari-7', '43a1d898'],
  ['medium', 'ffa3', 'kulta', '366c30f9'],
  ['medium', 'ffa3', 'saari-7', 'bdade449'],
  ['large', 'duel', 'kulta', '24512084'],
  ['large', 'duel', 'saari-7', 'd9773cf9'],
  ['large', 'sides', 'kulta', '05c556e9'],
  ['large', 'sides', 'saari-7', '6791ef26'],
  ['large', 'random', 'kulta', '689f02a9'],
  ['large', 'random', 'saari-7', '0396f5a6'],
  ['large', 'ffa3', 'kulta', '2d86340c'],
  ['large', 'ffa3', 'saari-7', '8adf7dc8'],
  ['large', 'ffa6', 'kulta', '282cca86'],
  ['large', 'ffa6', 'saari-7', 'b3649da9'],
  ['huge', 'duel', 'kulta', '5edf32a7'],
  ['huge', 'duel', 'saari-7', 'b1cc6def'],
  ['huge', 'sides', 'kulta', '26ddf198'],
  ['huge', 'sides', 'saari-7', '69d51278'],
  ['huge', 'random', 'kulta', 'fe5ddf85'],
  ['huge', 'random', 'saari-7', '859a89c3'],
  ['huge', 'ffa3', 'kulta', '9c4634fd'],
  ['huge', 'ffa3', 'saari-7', '25b09df6'],
  ['huge', 'ffa6', 'kulta', '0ac710b0'],
  ['huge', 'ffa6', 'saari-7', '952f5c96'],
  ['massive', 'duel', 'kulta', 'ce1ca951'],
  ['massive', 'duel', 'saari-7', '9ebb7fd6'],
  ['massive', 'sides', 'kulta', '721433c5'],
  ['massive', 'sides', 'saari-7', 'cd7cb2fe'],
  ['massive', 'random', 'kulta', '7ef2a6fc'],
  ['massive', 'random', 'saari-7', '3d70b000'],
  ['massive', 'ffa3', 'kulta', '125527ac'],
  ['massive', 'ffa3', 'saari-7', 'd5b7b6a8'],
  ['massive', 'ffa6', 'kulta', 'f656ca82'],
  ['massive', 'ffa6', 'saari-7', 'd55d8cd7'],
];

const SCENARIOS: Record<string, string> = {
  'practice-medium': 'd19124f4',
  'duel-large': 'c112cbef',
  'teams-huge': '40c97677',
  'ffa4-massive': 'f8857237',
};

const seats = (teams: number[], faction: 'brute' | 'noble'): MatchSetup['players'] =>
  teams.map((t) => ({ faction, team: t as 0, control: 'seat' as const }));
const SETUPS: Record<string, MatchSetup> = {
  'practice-medium': practice('kulta', 'brute', MAP_SIZES.medium),
  'duel-large': { seed: 'saari-7', mapSize: MAP_SIZES.large, players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] },
  'teams-huge': { seed: 'kulta', mapSize: MAP_SIZES.huge, players: seats([0, 0, 1, 1], 'brute') },
  'ffa4-massive': { seed: 'kulta', mapSize: MAP_SIZES.massive, ffa: true, players: seats([0, 1, 2, 3], 'noble') },
};

describe('Classic-kartta ennallaan', () => {
  it('generateMap tuottaa täsmälleen saman kartan kuin ennen Saaristoa', () => {
    for (const [size, mode, seed, hash] of GOLDEN) {
      const [teams, spawn, count] = MODES[mode];
      expect(`${size} ${mode} ${seed} ${mapHash(generateMap(seed, teams, MAP_SIZES[size], spawn, count))}`)
        .toBe(`${size} ${mode} ${seed} ${hash}`);
    }
  }, 60_000);

  it('Classic-ottelun alku on ennallaan, myös kun mapKind on annettu', () => {
    for (const [name, setup] of Object.entries(SETUPS)) {
      for (const s of [setup, { ...setup, mapKind: 'classic' as const }]) {
        const w = createScenario(s).world;
        const h = fnv(Array.from(w.ground[0]).join(',') + JSON.stringify(w.units.map((u) => [u.id, u.owner, u.kind, u.x, u.y]))
          + JSON.stringify(w.buildings.map((b) => [b.id, b.kind, b.x, b.y])) + JSON.stringify(oldGold(w.mines, MINE_GOLD))
          + JSON.stringify(w.players.map((p) => [p.base, p.gold, p.wood])));
        expect(`${name} ${h}`).toBe(`${name} ${SCENARIOS[name]}`);
      }
    }
  }, 60_000);
});
