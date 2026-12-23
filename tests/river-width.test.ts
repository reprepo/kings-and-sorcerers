// Joet ovat vähintään 3 ruutua leveitä, eikä niiden yli pääse kahlaamalla (käyttäjän päätös 23.12.2026).
// Kahlata voi vedessä, joka on kiinni maassa. Tässä testataan vain kartat: kahlaaminen on oma sääntönsä.
import { describe, expect, it } from 'vitest';
import { generateArchipelago } from '../src/sim/archipelago';
import { generateMap, narrowSpots, type GameMap } from '../src/sim/mapgen';
import { buildSeaMap } from '../src/sim/tutorial-sea-map';
import { buildSpecialMap } from '../src/sim/tutorial-special-map';
import { createTutorialDirector } from '../src/sim/tutorial';
import { MAP_SIZES, T, idx, mapSizeOf, type MapSizeKey, type TeamSpawnMode, type Vec } from '../src/sim/types';

const MODES: [string, boolean, TeamSpawnMode, number | undefined][] = [
  ['duel', false, 'sides', undefined], ['2v2', true, 'sides', undefined], ['2v2-random', true, 'random', undefined], ['ffa3', false, 'sides', 3], ['ffa6', false, 'sides', 6],
];
const wet = (v: number): boolean => v === T.WATER || v === T.BRIDGE;

/** Alueiden numerot (0 = ei kuulu) pelin liikkumissäännöllä: vinottain vain, kun molemmat kulmat ovat auki. */
function regions(open: Uint8Array, N: number): Int32Array {
  const id = new Int32Array(N * N), queue: number[] = [];
  let next = 0;
  for (let s = 0; s < open.length; s++) {
    if (!open[s] || id[s]) continue;
    id[s] = ++next;
    queue.length = 0; queue.push(s);
    for (let q = 0; q < queue.length; q++) {
      const x = queue[q]! % N, y = Math.floor(queue[q]! / N);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const i = idx(nx, ny, N);
        if (!open[i] || id[i] || (dx && dy && (!open[idx(nx, y, N)] || !open[idx(x, ny, N)]))) continue;
        id[i] = next;
        queue.push(i);
      }
    }
  }
  return id;
}
const dry = (t: Uint8Array): Uint8Array => Uint8Array.from(t, (v) => (wet(v) ? 0 : 1));
/** Maa ja kahlattava rantavesi. Sillat luetaan vedeksi. */
function wading(t: Uint8Array, N: number): Uint8Array {
  const land = dry(t), out = land.slice();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if ((x > 0 && land[idx(x - 1, y, N)]) || (x < N - 1 && land[idx(x + 1, y, N)]) || (y > 0 && land[idx(x, y - 1, N)]) || (y < N - 1 && land[idx(x, y + 1, N)])) out[idx(x, y, N)] = 1;
  }
  return out;
}
const tile = (p: Vec, N: number): number => idx(Math.floor(p.x), Math.floor(p.y), N);
/** Vesialueet, joiden yli menee siltapaikka tai joissa on pyörre: joet ilman lampia. */
function riverOf(m: GameMap, N: number): (i: number) => boolean {
  const id = regions(Uint8Array.from(m.terrain, (v) => (wet(v) ? 1 : 0)), N);
  const rivers = new Set([...m.sites.flatMap((s) => s.tiles.map((i) => id[i]!)), ...m.whirlpools.map((w) => id[tile(w, N)]!)]);
  return (i) => rivers.has(id[i]!);
}

describe('jokien leveys', () => {
  for (const size of Object.keys(MAP_SIZES) as MapSizeKey[]) {
    it(`${size}: eri rantojen kahlausvedet eivät kosketa toisiaan, eikä kahlaamalla pääse mihinkään, minne ei pääse kuivin jaloin`, () => {
      const N = MAP_SIZES[size];
      for (const [name, teams, spawn, count] of MODES) for (let i = 0; i < (N > 200 ? 4 : 12); i++) {
        if (count === 6 && N < 128) continue;
        const seed = `leveys-${size}-${name}-${i}`, m = generateMap(seed, teams, N, spawn, count), river = riverOf(m, N);
        expect([seed, narrowSpots((t) => wet(m.terrain[t]!), N).filter((land) => land.some((t) => [t - 1, t + 1, t - N, t + N].some((w) => river(w)))).length]).toEqual([seed, 0]);
        // Reitinhaku ilman siltoja: kodit ja siltojen päät ovat samoilla alueilla kuin ennen kahlaamista.
        const land = regions(dry(m.terrain), N), shore = regions(wading(m.terrain, N), N);
        const places = [...(m.bases ?? m.teamBases ?? [m.playerBase, m.enemyBase]), ...m.sites.flatMap((s) => [s.near, s.far])].map((p) => tile(p, N));
        for (const a of places) for (const b of places) if (shore[a] === shore[b] && land[a] !== land[b]) expect(`${seed}: ${a} -> ${b}`).toBe('ei yhteyttä');
      }
    }, 120_000);
  }

  it('Saaristossa kahlaamalla ei pääse saarelta toiselle', () => {
    for (const size of ['large', 'huge', 'massive'] as const) for (const [, teams, spawn, count] of MODES) for (let i = 0; i < 4; i++) {
      const N = MAP_SIZES[size], m = generateArchipelago(`leveys-${i}`, teams, N, spawn, count), id = regions(wading(m.terrain, N), N);
      expect(new Set(m.islands.map((s) => id[tile(s.at, N)])).size).toBe(m.islands.length);
      expect(narrowSpots((t) => wet(m.terrain[t]!), N)).toEqual([]);
    }
  }, 120_000);
});

describe('opetuskartat', () => {
  it('joet ja salmet ovat yhtä leveitä kuin muilla kartoilla', () => {
    for (const [name, t] of [['perusteet', createTutorialDirector('brute').scenario.world.ground[0]!], ['erikoisjoukot', buildSpecialMap().terrain], ['saaristo', buildSeaMap().terrain]] as const) {
      expect([name, narrowSpots((i) => wet(t[i]!), mapSizeOf(t))]).toEqual([name, []]);
    }
  });
});

describe('narrowSpots', () => {
  /** '~' = vettä, muu maata. */
  const spots = (...rows: string[]): number => {
    const N = 16, t = new Uint8Array(N * N);
    rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '~') t[idx(x, y, N)] = T.WATER; }));
    return narrowSpots((i) => t[i] === T.WATER, N).length;
  };
  const river = (width: number, shift = 0): string[] => Array.from({ length: 16 }, (_, y) => '.'.repeat(2 + shift * Math.floor(y / 2)) + '~'.repeat(width));

  it('kaksi ruutua on liian kapea ja kolme riittää suoralla joella', () => {
    expect(spots(...river(1))).toBeGreaterThan(0);
    expect(spots(...river(2))).toBeGreaterThan(0);
    expect(spots(...river(3))).toBe(0);
  });
  it('vinossa joessa rantavedet eivät saa koskettaa edes kulmastaan', () => {
    expect(spots(...river(3, 1))).toBeGreaterThan(0);
    expect(spots(...river(4, 1))).toBe(0);
  });
  it('luoto keskellä jokea on oma rantansa', () => {
    const wide = river(7);
    wide[8] = '..~~~.~~~';
    expect(spots(...wide)).toBe(0);
    const tight = river(5);
    tight[8] = '..~~.~~';
    expect(spots(...tight)).toBeGreaterThan(0);
  });
  it('lahti ja niemi eivät ole kapeita kohtia', () => {
    expect(spots('......', '..~~......', '..~~......', '......')).toBe(0);
  });
});
