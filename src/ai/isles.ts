// Saaret tekoälyn omasta kartasta (SAARISTO_JA_ILMASOTA.md, luku 8). Vain Saaristossa: Classicissa Mind.isles on null.
//
// Tekoäly ei tiedä, mitä piirtämättömissä ruuduissa on. Saaristossa suurin osa kartasta on merta, joten tuntematon ruutu
// lasketaan vedeksi, ellei se ole aivan tunnetun maan vieressä (enintään REACH ruutua). Saarten välissä on aina vähintään
// 10 ruutua vettä, joten kaksi oikeaa saarta ei voi yhdistyä tuntemattoman kautta. Väärennetty saari tai salmi sen sijaan
// muuttaa saaria: tekoäly uskoo karttaansa kuten ihminenkin, ja epäily (Mind.doubts) korjaa sen vasta, kun joku käy katsomassa.
import { T, type Vec } from '../sim/types';

export interface Isles {
  /** Maasto kävelijän reittihakuun: kuten Mind.land, mutta kaukana tunnetusta maasta oleva tuntematon on vettä. */
  walk: Uint8Array;
  /** Ruudun saari 1..count (4-naapurusto kuten kävely), 0 = vettä tai jäätä. */
  id: Uint16Array;
  count: number;
  /** Saaren maaruutujen määrä numeron mukaan (indeksi 0 käyttämätön). */
  tiles: number[];
  version: number;      // kasvaa joka laskennalla
  landVersion: number;  // Mind.landVersion, josta laskettiin
  tick: number;
}

/** Näin kaukana (Chebyshev) tunnetusta maasta oleva tuntematon ruutu lasketaan vielä maaksi. 2 × 3 < 10, joten saaret eivät yhdisty. */
const REACH = 3;
const isSea = (t: number): boolean => t === T.WATER || t === T.ICE;
const isLand = (t: number): boolean => t !== T.WATER && t !== T.ICE && t !== T.UNKNOWN;

/** Laskee saaret uudestaan. old = edellinen laskenta, jonka taulukot käytetään uudestaan. */
export function islesOf(land: Uint8Array, N: number, landVersion: number, tick: number, old: Isles | null): Isles {
  const N2 = N * N;
  const walk = old?.walk ?? new Uint8Array(N2), id = old?.id ?? new Uint16Array(N2);
  // Tuntemattoman etäisyys tunnetusta maasta (leveyshaku tunnetusta maasta tuntemattomaan).
  const depth = scratch(N2);
  depth.fill(255);
  let head = 0, tail = 0;
  const queue = queueOf(N2);
  for (let i = 0; i < N2; i++) if (isLand(land[i])) { depth[i] = 0; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++], d = depth[i];
    if (d >= REACH) continue;
    const x = i % N, y = (i - x) / N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const j = ny * N + nx;
      if (depth[j] !== 255 || land[j] !== T.UNKNOWN) continue;
      depth[j] = d + 1; queue[tail++] = j;
    }
  }
  for (let i = 0; i < N2; i++) walk[i] = land[i] === T.UNKNOWN && depth[i] === 255 ? T.WATER : land[i];
  // Saaret: maan (myös lähellä olevan tuntemattoman) yhtenäiset alueet 4-naapurustossa.
  id.fill(0);
  const tiles = [0];
  for (let s = 0; s < N2; s++) {
    if (id[s] !== 0 || isSea(walk[s])) continue;
    const n = tiles.length;
    head = 0; tail = 0;
    queue[tail++] = s; id[s] = n;
    while (head < tail) {
      const i = queue[head++], x = i % N;
      if (x > 0 && id[i - 1] === 0 && !isSea(walk[i - 1])) { id[i - 1] = n; queue[tail++] = i - 1; }
      if (x < N - 1 && id[i + 1] === 0 && !isSea(walk[i + 1])) { id[i + 1] = n; queue[tail++] = i + 1; }
      if (i >= N && id[i - N] === 0 && !isSea(walk[i - N])) { id[i - N] = n; queue[tail++] = i - N; }
      if (i < N2 - N && id[i + N] === 0 && !isSea(walk[i + N])) { id[i + N] = n; queue[tail++] = i + N; }
    }
    tiles.push(tail);
  }
  return { walk, id, count: tiles.length - 1, tiles, version: (old?.version ?? 0) + 1, landVersion, tick };
}

// Väliaikaiset taulukot varataan kerran ja käytetään uudestaan.
let depthBuf = new Uint8Array(0), queueBuf = new Int32Array(0);
const scratch = (n: number): Uint8Array => (depthBuf.length >= n ? depthBuf.subarray(0, n) : (depthBuf = new Uint8Array(n)));
const queueOf = (n: number): Int32Array => (queueBuf.length >= n ? queueBuf : (queueBuf = new Int32Array(n)));

/**
 * Saari, jolla piste on. Vedessä (laiva, jääreunus, soutaja) lähin enintään 4 ruudun päässä oleva saari.
 * 0 = avomerta tai kartan ulkopuolella.
 */
export function isleAt(isles: Isles, p: Vec): number {
  const N = Math.round(Math.sqrt(isles.id.length)), x = Math.floor(p.x), y = Math.floor(p.y);
  if (x < 0 || y < 0 || x >= N || y >= N) return 0;
  const here = isles.id[y * N + x];
  if (here !== 0) return here;
  let best = 0, bestD = Infinity;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const nx = x + dx, ny = y + dy, d = dx * dx + dy * dy;
    if (nx < 0 || ny < 0 || nx >= N || ny >= N || d >= bestD || d > 16) continue;
    const v = isles.id[ny * N + nx];
    if (v !== 0) { best = v; bestD = d; }
  }
  return best;
}

// cos ja sin kulmasta 360° / n ilman trigonometriaa: tulos on sama kaikilla alustoilla.
const TURN: Record<number, readonly [number, number]> = {
  2: [-1, 0], 3: [-0.5, 0.8660254037844386], 4: [0, 1], 5: [0.30901699437494745, 0.9510565162951535], 6: [0.5, 0.8660254037844386],
};

/**
 * Saariston aloitussaaret ovat kartan keskipisteen ympärillä samalla kehällä tasavälein (säännöt kertovat sen kaikille),
 * joten muiden pelaajien aloituspaikat saadaan kiertämällä omaa aloituspaikkaa keskipisteen ympäri.
 */
export function ringHomes(start: Vec, N: number, players: number): Vec[] {
  const turn = TURN[players];
  if (!turn) return [];
  const mid = N / 2, [c, s] = turn, out: Vec[] = [];
  let dx = start.x - mid, dy = start.y - mid;
  for (let k = 1; k < players; k++) {
    const nx = dx * c - dy * s, ny = dx * s + dy * c;
    dx = nx; dy = ny;
    out.push({ x: Math.floor(mid + dx) + 0.5, y: Math.floor(mid + dy) + 0.5 });
  }
  return out;
}
