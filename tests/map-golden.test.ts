// Klassisen kartan kultainen testi: Saariston lisäys ei saa muuttaa Classicin karttoja tai ottelun alkua yhtään.
// Tiivisteet laskettiin koodista ennen Saariston lisäämistä. Jos jokin näistä muuttuu, Classicin kartat ovat muuttuneet.
// Päivitetty, kun hajallaan olevien kaivosten vähimmäismäärä nousi kahdella (mapgen.ts EXTRA_MINES): kaikissa kartoissa vanhat
// kaivokset ovat samat ja samassa järjestyksessä, ja uudet tulevat niiden perään. Ilman nousua tiivisteet olivat ennallaan.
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
  ['small', 'duel', 'kulta', 'c8bb700e'],
  ['small', 'duel', 'saari-7', '795004d6'],
  ['small', 'sides', 'kulta', 'a7222ede'],
  ['small', 'sides', 'saari-7', '26fc8d81'],
  ['small', 'random', 'kulta', 'b56ffd06'],
  ['small', 'random', 'saari-7', '786fa04d'],
  ['small', 'ffa3', 'kulta', '525eb1fc'],
  ['small', 'ffa3', 'saari-7', '56b9cfd2'],
  ['medium', 'duel', 'kulta', '12618bb3'],
  ['medium', 'duel', 'saari-7', '1d055e42'],
  ['medium', 'sides', 'kulta', '3c43ead1'],
  ['medium', 'sides', 'saari-7', '88e1f43d'],
  ['medium', 'random', 'kulta', '9a8d319c'],
  ['medium', 'random', 'saari-7', 'c99f90dd'],
  ['medium', 'ffa3', 'kulta', '000fdb63'],
  ['medium', 'ffa3', 'saari-7', 'f75e007b'],
  ['large', 'duel', 'kulta', 'da526fbe'],
  ['large', 'duel', 'saari-7', 'd9773cf9'],
  ['large', 'sides', 'kulta', '05c556e9'],
  ['large', 'sides', 'saari-7', '6791ef26'],
  ['large', 'random', 'kulta', 'c610999c'],
  ['large', 'random', 'saari-7', '4641192e'],
  ['large', 'ffa3', 'kulta', 'd959c8c0'],
  ['large', 'ffa3', 'saari-7', 'fce30fa4'],
  ['large', 'ffa6', 'kulta', '29bae452'],
  ['large', 'ffa6', 'saari-7', '00f03a59'],
  ['huge', 'duel', 'kulta', '590bab86'],
  ['huge', 'duel', 'saari-7', 'b1cc6def'],
  ['huge', 'sides', 'kulta', 'e54e3c40'],
  ['huge', 'sides', 'saari-7', '69d51278'],
  ['huge', 'random', 'kulta', '518fba91'],
  ['huge', 'random', 'saari-7', '830e7f1d'],
  ['huge', 'ffa3', 'kulta', 'fa95e70c'],
  ['huge', 'ffa3', 'saari-7', '01fb1c5f'],
  ['huge', 'ffa6', 'kulta', '0ac710b0'],
  ['huge', 'ffa6', 'saari-7', '952f5c96'],
  ['massive', 'duel', 'kulta', '2d249d6d'],
  ['massive', 'duel', 'saari-7', 'a27825f3'],
  ['massive', 'sides', 'kulta', '721433c5'],
  ['massive', 'sides', 'saari-7', '86642e1e'],
  ['massive', 'random', 'kulta', '2f5b20d8'],
  ['massive', 'random', 'saari-7', 'd20116b6'],
  ['massive', 'ffa3', 'kulta', '125527ac'],
  ['massive', 'ffa3', 'saari-7', 'b460a260'],
  ['massive', 'ffa6', 'kulta', '3b3b175a'],
  ['massive', 'ffa6', 'saari-7', '2f5f3489'],
];

const SCENARIOS: Record<string, string> = {
  'practice-medium': '896cf4e2',
  'duel-large': 'c112cbef',
  'teams-huge': 'd6be9124',
  'ffa4-massive': 'f226aba6',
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
          + JSON.stringify(w.buildings.map((b) => [b.id, b.kind, b.x, b.y])) + JSON.stringify(oldGold(w.mines, OLD_MINE_GOLD))
          + JSON.stringify(w.players.map((p) => [p.base, p.gold, p.wood])));
        expect(`${name} ${h}`).toBe(`${name} ${SCENARIOS[name]}`);
      }
    }
  }, 60_000);
});
