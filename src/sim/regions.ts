// Saaret ja merialueet: maan ja veden yhtenäiset alueet numeroituina (SAARISTO_JA_ILMASOTA.md, luku 9).
// Numerot lasketaan kerran ottelun alussa oikeasta maastosta. Maan ja veden raja ei muutu ottelun aikana:
// rakennus nousee aina maalle, ja jää on vettä (talven jää, railot ja sulaminen eivät muuta numerointia).
// Siksi numerointi pysyy oikeana koko ottelun ajan ilman päivityksiä.
//
// Käyttö: reitinhaku voi hylätä mahdottoman matkan heti (eri saarella oleva maali ei ole kävellen saavutettavissa,
// eri merialueella oleva ei laivalla), ja tekoäly ja käyttöliittymä voivat kysyä, mille saarelle ruutu kuuluu.
// Funktiot eivät tunne maailmaa, joten niitä voi käyttää myös pelaajan omaan karttaan (Chart.terrain), jos
// tuntemattomat ruudut ensin päätetään joko maaksi tai vedeksi.
import { ICE_RIM_REACH2 } from './data';
import { T, idx, inMap, mapSizeOf, type Vec } from './types';

/** Onko maastokoodi vettä saarten ja merten kannalta (vesi tai jää). Silta ja kaikki muu on maata. */
export const isSea = (t: number): boolean => t === T.WATER || t === T.ICE;

export interface Regions {
  readonly size: number;
  /** Ruudun saari 1..islandCount. Saari on maaruutujen yhtenäinen alue (4-naapurusto, kuten kävely). 0 = vettä. */
  readonly island: Uint16Array;
  /** Ruudun merialue 1..seaCount. Merialue on vesiruutujen yhtenäinen alue (4-naapurusto, kuten laivan kulku). 0 = maata. */
  readonly sea: Uint16Array;
  /**
   * Saari, jonka rannalle ruutu kuuluu: maaruudussa sama kuin island, vesiruudussa lähin saari, jos se on
   * jääreunuksen etäisyydellä (dx² + dy² ≤ ICE_RIM_REACH2), muuten 0 (avomerta). Saaristossa saarten väli on niin
   * leveä, että jokainen ranta kuuluu yhdelle saarelle. Talvella jäällä seisova joukko on siis tämän saaren joukko.
   */
  readonly shore: Uint16Array;
  readonly islandCount: number;
  readonly seaCount: number;
  /** Saaren maaruutujen määrä numeron mukaan. Indeksi 0 on käyttämätön. */
  readonly islandTiles: readonly number[];
  /** Merialueen vesiruutujen määrä numeron mukaan. Indeksi 0 on käyttämätön. */
  readonly seaTiles: readonly number[];
}

/** Numeroi yhtenäiset alueet ruutujärjestyksessä (vasemmalta oikealle, ylhäältä alas), joten sama maasto antaa aina samat numerot. */
function label(terrain: Uint8Array, out: Uint16Array, want: (t: number) => boolean, N: number): number[] {
  const sizes = [0];
  const queue = new Int32Array(N * N);
  for (let s = 0; s < terrain.length; s++) {
    if (out[s] !== 0 || !want(terrain[s])) continue;
    const id = sizes.length;
    let head = 0, tail = 0;
    queue[tail++] = s;
    out[s] = id;
    while (head < tail) {
      const i = queue[head++], x = i % N;
      if (x > 0 && out[i - 1] === 0 && want(terrain[i - 1])) { out[i - 1] = id; queue[tail++] = i - 1; }
      if (x < N - 1 && out[i + 1] === 0 && want(terrain[i + 1])) { out[i + 1] = id; queue[tail++] = i + 1; }
      if (i >= N && out[i - N] === 0 && want(terrain[i - N])) { out[i - N] = id; queue[tail++] = i - N; }
      if (i < terrain.length - N && out[i + N] === 0 && want(terrain[i + N])) { out[i + N] = id; queue[tail++] = i + N; }
    }
    sizes.push(tail);
  }
  return sizes;
}

/** Laskee saaret, merialueet ja rannat maastosta. Tuntematon ruutu (UNKNOWN) lasketaan maaksi. */
export function computeRegions(terrain: Uint8Array): Regions {
  const N = mapSizeOf(terrain), N2 = N * N;
  const island = new Uint16Array(N2), sea = new Uint16Array(N2), shore = new Uint16Array(N2);
  const islandTiles = label(terrain, island, (t) => !isSea(t), N);
  const seaTiles = label(terrain, sea, isSea, N);
  // Ranta: jokaiselle vesiruudulle lähin saari reunuksen etäisyydeltä. Tasatilanteessa pienempi numero.
  const best = new Uint8Array(N2).fill(255);
  const reach = Math.floor(Math.sqrt(ICE_RIM_REACH2));
  for (let i = 0; i < N2; i++) {
    const id = island[i];
    if (id === 0) continue;
    shore[i] = id;
    const x = i % N, y = (i - x) / N;
    // Vain rannan maaruudut ulottuvat veteen.
    if (!((x > 0 && sea[i - 1]) || (x < N - 1 && sea[i + 1]) || (i >= N && sea[i - N]) || (i < N2 - N && sea[i + N])
      || (x > 0 && i >= N && sea[i - N - 1]) || (x < N - 1 && i >= N && sea[i - N + 1])
      || (x > 0 && i < N2 - N && sea[i + N - 1]) || (x < N - 1 && i < N2 - N && sea[i + N + 1]))) continue;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > ICE_RIM_REACH2 || !inMap(x + dx, y + dy, N)) continue;
      const j = (y + dy) * N + x + dx;
      if (sea[j] === 0) continue;
      if (d2 < best[j] || (d2 === best[j] && id < shore[j])) { best[j] = d2; shore[j] = id; }
    }
  }
  return { size: N, island, sea, shore, islandCount: islandTiles.length - 1, seaCount: seaTiles.length - 1, islandTiles, seaTiles };
}

const tileAt = (r: Regions, p: Vec): number => {
  const x = Math.floor(p.x), y = Math.floor(p.y);
  return inMap(x, y, r.size) ? idx(x, y, r.size) : -1;
};

/** Saari, jolla piste on. 0 = vettä tai kartan ulkopuolella. */
export const islandAt = (r: Regions, p: Vec): number => { const t = tileAt(r, p); return t < 0 ? 0 : r.island[t]; };
/** Merialue, jolla piste on. 0 = maata tai kartan ulkopuolella. */
export const seaAt = (r: Regions, p: Vec): number => { const t = tileAt(r, p); return t < 0 ? 0 : r.sea[t]; };
/** Saari, jonka maalla tai rannan vedessä (talven jääreunus) piste on. 0 = avomerta. */
export const shoreAt = (r: Regions, p: Vec): number => { const t = tileAt(r, p); return t < 0 ? 0 : r.shore[t]; };

/**
 * Voiko maata pitkin päästä pisteestä toiseen saarten puolesta. false = ei varmasti (eri saarilla).
 * true ei takaa reittiä: vuoret, metsät ja rakennukset voivat silti olla tiellä.
 * Classicissa talven jää yhdistää joen rannat, joten siellä tätä saa käyttää vain, kun jäätä ei ole.
 * Saaristossa jääreunus ei koskaan yhdistä saaria, joten tulos pätee myös talvella.
 */
export function sameIsland(r: Regions, a: Vec, b: Vec): boolean {
  const ia = shoreAt(r, a), ib = shoreAt(r, b);
  return ia !== 0 && ia === ib;
}

/** Voiko vettä pitkin päästä pisteestä toiseen. false = ei varmasti (eri merialueilla tai toinen pisteistä on maalla). */
export function sameSea(r: Regions, a: Vec, b: Vec): boolean {
  const sa = seaAt(r, a), sb = seaAt(r, b);
  return sa !== 0 && sa === sb;
}

/** Merialueet, joiden vesi koskettaa saaren rantaa (4-naapurusto). Käy koko kartan läpi, joten tulos kannattaa tallettaa. */
export function seasOf(r: Regions, island: number): number[] {
  const N = r.size, out = new Set<number>();
  for (let i = 0; i < r.island.length; i++) {
    if (r.island[i] !== island) continue;
    const x = i % N;
    if (x > 0 && r.sea[i - 1]) out.add(r.sea[i - 1]);
    if (x < N - 1 && r.sea[i + 1]) out.add(r.sea[i + 1]);
    if (i >= N && r.sea[i - N]) out.add(r.sea[i - N]);
    if (i < r.island.length - N && r.sea[i + N]) out.add(r.sea[i + N]);
  }
  return [...out].sort((a, b) => a - b);
}

export type SeaSide = 'n' | 'e' | 's' | 'w';

/**
 * Sivu, jolta size×size-alue (vasen yläruutu x, y) on kokonaan merta vasten: koko sivun ulkopuolinen rivi on vettä
 * tai jäätä. Järjestys n, e, s, w; ensimmäinen sopiva palautetaan. null = ei yhtään. Ei tarkista itse aluetta.
 * Telakka (3×3) rakennetaan niin, että yksi sivu on kokonaan merta vasten, ja laivat lähtevät siltä sivulta.
 */
export function seaSideOf(terrain: Uint8Array, x: number, y: number, size = 3): SeaSide | null {
  const N = mapSizeOf(terrain);
  const row = (x0: number, y0: number, dx: number, dy: number): boolean => {
    for (let k = 0; k < size; k++) {
      const tx = x0 + dx * k, ty = y0 + dy * k;
      if (!inMap(tx, ty, N) || !isSea(terrain[idx(tx, ty, N)])) return false;
    }
    return true;
  };
  if (row(x, y - 1, 1, 0)) return 'n';
  if (row(x + size, y, 0, 1)) return 'e';
  if (row(x, y + size, 1, 0)) return 's';
  if (row(x - 1, y, 0, 1)) return 'w';
  return null;
}
