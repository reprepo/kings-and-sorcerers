// Saariston kartat sadoilla seedeillä kaikilla kolmella koolla ja kaikilla pelaajamäärillä (SAARISTO_JA_ILMASOTA.md, luku 3).
import { describe, expect, it } from 'vitest';
import { generateArchipelago, type ArchipelagoMap } from '../src/sim/archipelago';
import { BIG_MINE_GOLD, BIG_MINE_SIZE, MINE_SIZE, STRAIT_MIN } from '../src/sim/data';
import { computeRegions, seaSideOf, seasOf, type Regions } from '../src/sim/regions';
import { MAP_SIZES, T, homeIslesOf, idx, islandAnchors, type TeamSpawnMode, type Vec } from '../src/sim/types';

type Mode = [name: string, teams: boolean, spawn: TeamSpawnMode, count: number | undefined, players: number];
const MODES: Mode[] = [
  ['duel', false, 'sides', undefined, 2], ['2v2', true, 'sides', undefined, 4], ['2v2-random', true, 'random', undefined, 4],
  ['ffa3', false, 'sides', 3, 3], ['ffa4', false, 'sides', 4, 4], ['ffa5', false, 'sides', 5, 5], ['ffa6', false, 'sides', 6, 6],
];
const SIZES = ['large', 'huge', 'massive'] as const;
const OTHERS = { large: [5, 8], huge: [7, 11], massive: [14, 22] } as const; // ennen lisäsaaria
/** Muita saaria voi olla enintään näin monta: lisäsaaria tulee puolet kaikista muista saarista, aloitussaaret mukaan lukien. */
const most = (size: typeof SIZES[number], players: number): number => { const base = Math.max(players, OTHERS[size][1]); return base + Math.round((base + homeIslesOf(players)) / 2); };
const SEEDS = 14; // 3 kokoa × 7 asetelmaa × 14 seediä = 294 karttaa

const centre = (t: number, N: number): Vec => ({ x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 });
const gap = (a: Vec, b: Vec): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

/** Lähin kahden eri alueen ruudun Chebyshev-etäisyys (vain rantaruudut tarvitsee käydä läpi). */
function closestForeign(label: Uint16Array, N: number, reach: number): number {
  let best = Infinity;
  for (let i = 0; i < label.length; i++) {
    const id = label[i];
    if (id === 0) continue;
    const x = i % N, y = (i - x) / N;
    const coast = (x > 0 && label[i - 1] === 0) || (x < N - 1 && label[i + 1] === 0) || (y > 0 && label[i - N] === 0) || (y < N - 1 && label[i + N] === 0);
    if (!coast) continue;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const tx = x + dx, ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= N || ty >= N) continue;
      const o = label[ty * N + tx];
      if (o !== 0 && o !== id) best = Math.min(best, Math.max(Math.abs(dx), Math.abs(dy)));
    }
  }
  return best;
}

/** Kartan tarkistus. Palauttaa löydetyt virheet lauseina (tyhjä = kunnossa), jotta tuhansia ruutuja ei tarvitse tarkistaa expect-kutsuin. */
function problems(map: ArchipelagoMap, N: number, players: number, size: typeof SIZES[number], teams: boolean, spawn: TeamSpawnMode, stats: { rich: number; small: number; islands: number; maps: number; uneven: number }): string[] {
  const out: string[] = [];
  const fail = (what: string): void => { if (out.length < 20) out.push(what); };
  const { terrain, islands, mines, bases } = map;
  const r: Regions = computeRegions(terrain);
  // Ei jokia, siltoja, pyörteitä, kyliä eikä linnaa.
  const allowed = new Set<number>([T.GRASS, T.FOREST, T.MOUNTAIN, T.WATER, T.MINE]);
  for (let i = 0; i < terrain.length; i++) if (!allowed.has(terrain[i])) { fail(`maasto ${terrain[i]}`); break; }
  // Jokainen saari on oma alueensa, ja kaikki vesi on yhtä merta: jokaiselle saarelle pääsee laivalla.
  if (r.islandCount !== islands.length) fail(`saaria ${r.islandCount}, pitäisi ${islands.length}`);
  if (r.seaCount !== 1) fail(`merialueita ${r.seaCount}`);
  const ids = islands.map((s) => r.island[idx(Math.floor(s.at.x), Math.floor(s.at.y), N)]);
  if (new Set(ids).size !== islands.length || ids.some((id) => id === 0)) fail('saaren keskiruutu väärin');
  for (const id of ids) if (seasOf(r, id).join() !== '1') fail(`saari ${id} ei ole meren rannalla`);
  // Saarten välissä vähintään STRAIT_MIN ruutua vettä, myös vinottain, ja talvella jääreunusten välissä vähintään 4 ruutua avovettä.
  const strait = closestForeign(r.island, N, STRAIT_MIN);
  if (strait <= STRAIT_MIN) fail(`salmi ${strait - 1}`);
  const open = closestForeign(r.shore, N, 5);
  if (open <= 4) fail(`talvella avovettä ${open - 1}`);
  // Saaret eivät ulotu kartan reunaan.
  for (let k = 0; k < N; k++) {
    for (const t of [idx(k, 0, N), idx(k, N - 1, N), idx(0, k, N), idx(N - 1, k, N)]) if (terrain[t] !== T.WATER) { fail('maata reunalla'); k = N; break; }
  }

  // Saarten määrät.
  const starts = islands.filter((s) => s.kind === 'start'), others = islands.filter((s) => s.kind !== 'start');
  // Aloitussaaria on aina enemmän kuin pelaajia: ensin pelaajien saaret, sitten vapaat.
  if (starts.length !== homeIslesOf(players) || starts.some((s, k) => s.player !== (k < players ? k : null))) fail('aloitussaaret');
  // Kaikki aloitussaaret, myös vapaat, saadaan kiertämällä mitä tahansa aloituspaikkaa (tekoälyn tiedustelu käyttää tätä).
  for (const b of bases) {
    const anchors = islandAnchors(b, N, players);
    if (anchors.length !== starts.length || starts.some((s) => !anchors.some((a) => gap(a, s.at) <= 2.5))) fail('aloituspaikat eivät ole kehällä');
  }
  if (others.length < Math.max(players, OTHERS[size][0]) || others.length > most(size, players)) fail(`muita saaria ${others.length}`);
  stats.islands += islands.length; stats.maps++;
  if (islands.filter((s) => s.kind === 'centre').length !== (size === 'large' ? 1 : 2)) fail('keskussaaret');
  if (bases.length !== players) fail('aloituspaikat');

  // Jokaisella saarella on kaivos, joka on saarella ja jonka ympärillä on nurmea. Kaivokset ovat saaren tyypin mukaisia.
  const minesOn = new Map<number, number[]>();
  mines.forEach((m, k) => {
    const s = m.size ?? MINE_SIZE;
    for (let dy = -1; dy <= s; dy++) for (let dx = -1; dx <= s; dx++) {
      const t = idx(m.x + dx, m.y + dy, N), inside = dx >= 0 && dy >= 0 && dx < s && dy < s;
      if (terrain[t] !== (inside ? T.MINE : T.GRASS)) fail(`kaivos ${k} tai sen ympäristö väärin`);
    }
    if (m.big && (m.size !== BIG_MINE_SIZE || m.gold !== BIG_MINE_GOLD)) fail(`iso kaivos ${k}`);
    const id = r.island[idx(m.x, m.y, N)];
    minesOn.set(id, [...(minesOn.get(id) ?? []), k]);
  });
  const expected: Record<string, (kinds: string[]) => boolean> = {
    start: (k) => k.join() === 'normal,normal', small: (k) => k.join() === 'normal', rich: (k) => k.join() === 'big', centre: (k) => k.join() === 'big',
    big: (k) => k.length >= 2 && k.length <= 3 && k.every((x) => x === 'normal'),
  };
  islands.forEach((s, k) => {
    const own = (minesOn.get(ids[k]) ?? []).sort((a, b) => a - b);
    if (own.length === 0) fail(`saarella ${k} ei ole kaivosta`);
    if (own.join() !== [...s.mines].sort((a, b) => a - b).join()) fail(`saaren ${k} kaivoslista`);
    if (!expected[s.kind](own.map((m) => (mines[m].big ? 'big' : 'normal')))) fail(`saaren ${k} (${s.kind}) kaivokset`);
  });

  // Saaren nurmi on yhtä aluetta (ei umpiperiä), rikkailla saarilla ei ole puuta, ja telakan paikka on rannassa.
  const grass = computeRegions(Uint8Array.from(terrain, (t) => (t === T.GRASS ? T.GRASS : T.WATER)));
  const parts = new Map<number, Set<number>>(), counts = new Map<number, number[]>();
  for (let t = 0; t < terrain.length; t++) {
    const id = r.island[t];
    if (!id) continue;
    if (terrain[t] === T.GRASS) { const p = parts.get(id) ?? new Set(); p.add(grass.island[t]); parts.set(id, p); }
    const c = counts.get(id) ?? [0, 0, 0, 0, 0, 0, 0, 0, 0];
    c[terrain[t]]++;
    counts.set(id, c);
  }
  islands.forEach((s, k) => {
    if (parts.get(ids[k])?.size !== 1) fail(`saaren ${k} nurmi on paloina`);
    if (s.kind === 'rich' && counts.get(ids[k])![T.FOREST] > 0) fail(`rikkaalla saarella ${k} on puuta`);
    const { x, y, side } = s.harbour;
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
      const t = idx(x + dx, y + dy, N);
      if (terrain[t] !== T.GRASS || r.island[t] !== ids[k]) fail(`saaren ${k} telakan paikka ei ole saaren nurmella`);
    }
    if (seaSideOf(terrain, x, y, 3) === null || !['n', 'e', 's', 'w'].includes(side)) fail(`saaren ${k} telakka ei ole meren rannalla`);
    // Muilla saarilla kaivoksen viereen mahtuu päärakennus.
    if (s.kind !== 'start') {
      for (const m of s.mines) {
        const ms = mines[m].size ?? MINE_SIZE, mc = { x: mines[m].x + ms / 2, y: mines[m].y + ms / 2 };
        let room = false;
        for (let yy = mines[m].y - 8; yy <= mines[m].y + 8 && !room; yy++) for (let xx = mines[m].x - 8; xx <= mines[m].x + 8 && !room; xx++) {
          if (gap({ x: xx + 1.5, y: yy + 1.5 }, mc) > 8.5) continue;
          let ok = true;
          for (let dy = 0; dy < 3 && ok; dy++) for (let dx = 0; dx < 3 && ok; dx++) ok = terrain[idx(xx + dx, yy + dy, N)] === T.GRASS;
          room = ok;
        }
        if (!room) fail(`kaivoksen ${m} viereen ei mahdu päärakennusta`);
      }
    }
    if (s.kind === 'small') stats.small++;
    if (s.kind === 'rich') { stats.small++; stats.rich++; }
  });

  // Aloitussaaret ovat yhtä hyviä: sama määrä nurmea, metsää, kalliota ja kaivoksia.
  const startCounts = starts.map((s) => counts.get(ids[islands.indexOf(s)])!.join());
  if (new Set(startCounts).size !== 1) fail(`aloitussaaret eroavat: ${startCounts.join(' | ')}`);
  // Jokainen aloittaa omalta saareltaan nurmelta.
  const own = bases.map((b) => r.island[idx(Math.floor(b.x), Math.floor(b.y), N)]);
  bases.forEach((b, i) => {
    if (terrain[idx(Math.floor(b.x), Math.floor(b.y), N)] !== T.GRASS) fail(`aloituspaikka ${i} ei ole nurmella`);
    if (own[i] !== ids[islands.findIndex((s) => s.player === i)]) fail(`aloituspaikka ${i} ei ole omalla saarella`);
  });
  if (new Set(own).size !== players) fail('kaksi pelaajaa samalla saarella');

  // Reiluus: matka lähimmälle vapaalle saarelle eroaa enintään 25 %. Lähin ruutu on aina rantaruutu.
  const vacant = islands.filter((s) => s.player === null); // myös tyhjäksi jääneet aloitussaaret
  const freeIds = new Set(vacant.map((s) => ids[islands.indexOf(s)]));
  const coast: number[] = [];
  for (let t = 0; t < terrain.length; t++) {
    if (!freeIds.has(r.island[t])) continue;
    const x = t % N;
    if (r.island[t - 1] === 0 || r.island[t + 1] === 0 || r.island[t - N] === 0 || r.island[t + N] === 0 || x === 0) coast.push(t);
  }
  const nearestFree = bases.map((b) => Math.min(...coast.map((t) => gap(centre(t, N), b))));
  if (Math.max(...nearestFree) > Math.min(...nearestFree) * 1.25 + 1e-9) fail(`epäreilu: ${nearestFree.map((d) => d.toFixed(1)).join(', ')}`);

  // Tasaus: vapaita saaria on enintään 45 ruudun päässä kodista kaikilla yhtä monta, ero enintään kaksi (käyttäjän valinta 23.12.2026).
  // Etäisyys lasketaan sekä saaren lähimpään ruutuun että sen keskipisteeseen.
  const shoreNear = bases.map((b) => new Set(coast.filter((t) => gap(centre(t, N), b) <= 45).map((t) => r.island[t])).size);
  const middleNear = bases.map((b) => vacant.filter((s) => gap(s.at, b) <= 45).length);
  for (const [how, near] of [['lähin ruutu', shoreNear], ['keskipiste', middleNear]] as const) {
    const diff = Math.max(...near) - Math.min(...near);
    if (diff > 2) fail(`vapaita saaria kodin lähellä (${how}): ${near.join(', ')}`);
    if (diff > 1) stats.uneven++;
  }

  // 2 vs. 2: liittolaiset ovat vierekkäin ("sides"): liittolainen on lähempänä kuin kauimmainen vihollinen eikä kauempana kuin lähin.
  if (teams && spawn === 'sides') {
    for (const [me, ally, foes] of [[0, 1, [2, 3]], [1, 0, [2, 3]], [2, 3, [0, 1]], [3, 2, [0, 1]]] as const) {
      const toAlly = gap(bases[me], bases[ally]), toFoes = foes.map((f) => gap(bases[me], bases[f]));
      if (toAlly >= Math.max(...toFoes) || toAlly > Math.min(...toFoes) + 2) fail(`liittolaiset ${me} ja ${ally} eivät ole vierekkäin`);
    }
  }
  return out;
}

describe('Saariston kartta', () => {
  for (const size of SIZES) {
    it(`${size}: saaret erillään, kaivokset, telakat, reiluus ja tasaiset aloitussaaret kaikilla asetelmilla`, () => {
      const N = MAP_SIZES[size], stats = { rich: 0, small: 0, islands: 0, maps: 0, uneven: 0 };
      for (const [, teams, spawn, count, players] of MODES) {
        for (let i = 0; i < SEEDS; i++) {
          const seed = `saari-${size}-${players}${teams ? spawn : ''}-${i}`;
          expect([seed, ...problems(generateArchipelago(seed, teams, N, spawn, count), N, players, size, teams, spawn, stats)]).toEqual([seed]);
        }
      }
      // Pienistä saarista noin neljäsosa on rikkaita.
      expect(stats.rich / stats.small).toBeGreaterThan(0.12);
      expect(stats.rich / stats.small).toBeLessThan(0.42);
      // Ero 2 on poikkeus: se sallitaan vain, kun muualle ei enää mahdu saaria (lähinnä 5–6 pelaajan kartoilla).
      expect(stats.uneven / (2 * stats.maps)).toBeLessThan(0.25);
      // Ennen lisäsaaria (22.12.2026) saaria oli keskimäärin 10, 12 ja 21: nyt noin puolitoistakertaisesti.
      expect(stats.islands / stats.maps).toBeGreaterThan({ large: 13, huge: 16, massive: 27 }[size]);
    }, 120_000);
  }

  it('pelaajat arvotaan aloituspaikoille: vastustajan paikkaa ei voi päätellä omasta', () => {
    for (const [players, seeds] of [[2, 90], [3, 60]] as const) {
      const homes = homeIslesOf(players), seen = new Array<number>(homes).fill(0);
      for (let i = 0; i < seeds; i++) {
        const { bases } = generateArchipelago(`arvonta-${i}`, false, MAP_SIZES.large, 'sides', players);
        const anchors = islandAnchors(bases[0], MAP_SIZES.large, players);
        seen[anchors.findIndex((a) => gap(a, bases[1]) <= 2.5)]++;
      }
      // Oma paikka on 0. Muut paikat ovat suunnilleen yhtä todennäköisiä.
      expect(seen[0]).toBe(0);
      for (const n of seen.slice(1)) expect(n).toBeGreaterThan((0.5 * seeds) / (homes - 1));
    }
  }, 120_000);

  it('kartta syntyy myös siemenellä, jolla 60 yritystä ei riittänyt', () => {
    const map = generateArchipelago('koe1128', false, MAP_SIZES.large, 'sides', 6);
    expect(problems(map, MAP_SIZES.large, 6, 'large', false, 'sides', { rich: 0, small: 0, islands: 0, maps: 0, uneven: 0 })).toEqual([]);
  });

  it('islandAnchors: pelaajat + 2 paikkaa, oma ensimmäisenä, ja sama joukko mistä tahansa paikasta laskettuna', () => {
    for (let players = 2; players <= 6; players++) {
      const start = { x: 120.5, y: 40.5 }, spots = islandAnchors(start, 192, players);
      expect(spots.length).toBe(players + 2);
      expect(spots[0]).toEqual(start);
      for (const s of spots) for (const o of islandAnchors(s, 192, players)) expect(Math.min(...spots.map((p) => gap(p, o)))).toBeLessThan(2.5);
    }
  });

  it('sama seed tuottaa saman kartan, eri seed eri kartan', () => {
    for (const [size, teams, spawn, count] of [['large', false, 'sides', undefined], ['huge', true, 'random', undefined], ['massive', false, 'sides', 5]] as const) {
      const a = generateArchipelago('toisto', teams, MAP_SIZES[size], spawn, count), b = generateArchipelago('toisto', teams, MAP_SIZES[size], spawn, count);
      expect(b).toEqual(a);
      expect(generateArchipelago('toinen', teams, MAP_SIZES[size], spawn, count).terrain).not.toEqual(a.terrain);
    }
  });

  it('liian pieni kartta hylätään', () => {
    expect(() => generateArchipelago('pieni', false, MAP_SIZES.medium)).toThrow(/vähintään suuren kartan/);
  });
});
