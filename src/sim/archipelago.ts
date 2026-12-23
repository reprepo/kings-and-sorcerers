// Saariston synty (SAARISTO_JA_ILMASOTA.md, luku 3): meri ja erilliset saaret seedistä.
// Huom: kuten mapgen.ts:ssä, vain determinististä aritmetiikkaa ja Math.sqrt (ei trigonometriaa tai potensseja),
// jotta sama seed tuottaa täsmälleen saman kartan kaikissa selaimissa.
//
// Kulku: yksi aloitussaari tehdään mallina ja leimataan jokaiselle aloituspaikalle kierrettynä tai peilattuna, joten
// aloitussaaret ovat täsmälleen yhtä hyviä (sama kulta, puu ja rakennustila). Aloitussaaret ovat kehällä kartan
// keskipisteen ympärillä tasavälein. Niitä on kaksi enemmän kuin pelaajia (homeIslesOf), ja pelaajat arvotaan niille: oma paikka
// ei kerro, missä vastustaja on. Tyhjäksi jäänyt aloitussaari on tavallinen vapaa saari. Keskelle tulee keskussaari (hyvin suurella ja massiivisella kaksi), sitten
// jokaiselle pelaajalle samassa asennossa oleva lähisaari ("satelliitti"), jos sellaiset mahtuvat, sitten
// muut saaret satunnaisesti kauemmas ja lopuksi pienet ja keskikokoiset lisäsaaret vapaaseen mereen niin, että jokaisella on
// kodin lähellä suunnilleen yhtä monta vapaata saarta. Jokaisen saaren ympärille varataan STRAIT_MIN ruutua vettä (myös
// vinottain), joten saaret eivät koskaan kosketa toisiaan, eivät edes talven jääreunuksen kautta.
import { BIG_MINE_GOLD, BIG_MINE_SIZE, BIG_MINE_WORKERS, HOME_MINE_GOLD, MINE_SIZE, STRAIT_MIN } from './data';
import { layered, gradientNoise, type Noise } from './mapgen';
import { computeRegions, seaSideOf, type SeaSide } from './regions';
import { Rng } from './rng';
import { MAP_SIZES, T, homeIslesOf, islandAnchors, type MineSpec, type TeamSpawnMode, type Vec } from './types';

/** start = pelaajan aloitussaari, big = iso, small = pieni, rich = rikas pieni (iso kaivos, ei puuta), centre = keskussaari. */
export type IslandKind = 'start' | 'big' | 'small' | 'rich' | 'centre';

/** Telakan (3×3) paikka: vasen yläruutu ja sivu, joka on kokonaan merta vasten. */
export interface HarbourSpot { x: number; y: number; side: SeaSide }

export interface IslandSpec {
  kind: IslandKind;
  /** Saaren keskiruudun keskipiste. Ruutu on aina saaren maata, joten Regions.island[tileOf(at)] on saaren numero. */
  at: Vec;
  r: number;              // tavoitesäde ruutuina (muoto vaihtelee tämän ympärillä)
  tiles: number;          // maaruutujen määrä
  player: number | null;  // aloitussaaren paikka bases-listassa (joukkuepelissä eri kuin pelaajan numero), null = vapaa saari (myös tyhjäksi jäänyt aloitussaari)
  mines: number[];        // saaren kaivokset indekseinä ArchipelagoMap.mines-listaan
  harbour: HarbourSpot;   // yksi kelvollinen telakan paikka (rannassa, saavutettavalla maalla)
}

export interface ArchipelagoMap {
  kind: 'archipelago';
  terrain: Uint8Array;
  /** Kaikkien pelaajien aloituspaikat pelaajajärjestyksessä: 1 vs. 1 [0, 1], 2 vs. 2 [0, 0, 1, 1] puolittain, FFA 0..n-1. */
  bases: Vec[];
  playerBase: Vec;
  enemyBase: Vec;
  teamBases?: [Vec, Vec, Vec, Vec];
  /** Ensin aloitussaarten kaivokset islands-listan järjestyksessä, sitten muiden saarten. */
  mines: MineSpec[];
  /** Aloitussaaret pelaajajärjestyksessä, tyhjäksi jääneet aloitussaaret, sitten keskussaaret ja muut. */
  islands: IslandSpec[];
}

const MAX_ATTEMPTS = 400;   // kahdeksan aloitussaaren kartalla noin joka kymmenes yritys kelpaa: 60 ei aina riittänyt
const STRICT_ATTEMPTS = 6; // näin monta ensimmäistä yritystä vaatii tasauksen tavoitteen, loput vain ehdottoman rajan
const EDGE = 5;             // vähintään näin monta ruutua vettä saaren ja kartan reunan välissä
const FAIRNESS = 1.25;      // matka lähimmälle vapaalle saarelle saa erota pelaajien välillä enintään 25 %
const START_R = 17;
/** Suurelle kartalle mahtuu 7–8 aloitussaaren (5–6 pelaajaa) lisäksi vähintään yksi saari pelaajaa kohti vain, jos saaret ovat pienempiä. */
const CROWDED_START_R: Record<number, number> = { 7: 13, 8: 12 };
const CROWDED_CENTRE_R = [13, 14] as const;
const RADIUS: Record<Exclude<IslandKind, 'start'>, readonly [number, number]> = {
  big: [13, 18], small: [6, 9], rich: [6, 8], centre: [13, 18],
};
/** Muiden kuin aloitussaarten määrä (sis. keskussaaret) ennen lisäsaaria, vähintään yksi pelaajaa kohti. */
const OTHERS: Record<'large' | 'huge' | 'massive', readonly [number, number]> = { large: [5, 8], huge: [7, 11], massive: [14, 22] };
/** Lisäsaaria tulee näin suuri osuus muuten valmiin kartan saarista, sen mukaan mitä mahtuu. */
const EXTRA_SHARE = 0.5;
/** Lisäsaaren säde: ensin arvottu koko, ja ahtaassa paikassa pienempi. Keskikokoinen on kaivoksiltaan kuin pieni saari. */
const EXTRA_MEDIUM_R = [10, 12] as const, EXTRA_MEDIUM_SHARE = 0.4;
/** Kodin lähellä on vapaa saari, jonka lähin ruutu (tai keskipiste) on enintään näin kaukana aloituspaikasta. */
const NEAR_HOME = 45;
/** Lähellä olevien vapaiden saarten määrä saa erota pelaajien välillä näin paljon: tavoite ja ehdoton raja. */
const NEAR_GOAL = 1, NEAR_LIMIT = 2;
const BIG_SHARE = 0.35;     // muista kuin keskussaarista noin näin moni on iso, loput pieniä
const RICH_SHARE = 0.25;    // pienistä saarista noin neljäsosa on rikkaita
const CORE = 0.55;          // tätä lähempänä keskustaa (säteen osuutena) on aina maata
const SHAPE_AMP = 0.28;     // rantaviivan vaihtelu
const BASE_OPEN = 8.5;      // aukea aloituspaikan ympärillä
const MINE_CLEAR = 3.4;     // aukea aloitussaaren kaivoksen ympärillä
const MINE_ROOM = 4.5;      // muiden saarten kaivosten ympärille jää tilaa päärakennukselle
const HOME_MINE = [5, 7] as const; // aloitussaaren kaivosten keskikohtien etäisyys aloituspaikasta
const WOOD_REACH = 15;
/** Kalliota ja metsää saaren sisäosista (rannan ja aukeiden ulkopuolelta). */
const ROCK: Record<IslandKind, number> = { start: 0.1, big: 0.1, centre: 0.08, small: 0, rich: 0 };
const WOOD: Record<IslandKind, number> = { start: 0.5, big: 0.5, centre: 0.45, small: 0.2, rich: 0 };

const dist = (ax: number, ay: number, bx: number, by: number): number => Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));

// 120 suuntaa 3 asteen välein ilman trigonometriaa: kierto toistetaan vakioilla cos 3° ja sin 3°.
const DIRS = 120;
const DIR: readonly Vec[] = (() => {
  const c = 0.9986295347545738, s = 0.05233595624294383;
  const out: Vec[] = [];
  let x = 1, y = 0;
  for (let i = 0; i < DIRS; i++) {
    out.push({ x, y });
    const nx = x * c - y * s, ny = x * s + y * c, l = Math.sqrt(nx * nx + ny * ny);
    x = nx / l; y = ny / l;
  }
  return out;
})();

// Neliön kahdeksan kiertoa ja peilausta. Ne vievät ruudut ruuduiksi, joten kierretty saari on täsmälleen yhtä suuri.
const D4: readonly ((dx: number, dy: number) => [number, number])[] = [
  (dx, dy) => [dx, dy], (dx, dy) => [-dy, dx], (dx, dy) => [-dx, -dy], (dx, dy) => [dy, -dx],
  (dx, dy) => [-dx, dy], (dx, dy) => [dy, dx], (dx, dy) => [dx, -dy], (dx, dy) => [-dy, -dx],
];

function shuffle<X>(rng: Rng, items: readonly X[]): X[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
  }
  return out;
}

const sizeClass = (N: number): 'large' | 'huge' | 'massive' => (N >= MAP_SIZES.massive ? 'massive' : N >= MAP_SIZES.huge ? 'huge' : 'large');

/**
 * Saaristokartta. Parametrit kuten generateMap:ssä: teams = 2 vs. 2, playerCount = FFA:n pelaajamäärä (2–6).
 * Koon pitää olla vähintään suuri kartta (MAP_SIZES.large). sides = epätasaisten puolten koot (esim. 4 ja 2), kun liittolaisten pitää
 * olla vierekkäin: bases-listassa ovat silloin ensin puolen 0 paikat, sitten puolen 1.
 */
export function generateArchipelago(
  seed: string,
  teams = false,
  size: number = MAP_SIZES.large,
  teamSpawn: TeamSpawnMode = 'sides',
  playerCount?: number,
  sides?: readonly [number, number],
): ArchipelagoMap {
  if (size < MAP_SIZES.large) throw new Error('Saaristo vaatii vähintään suuren kartan.');
  const count = playerCount ?? (teams ? 4 : 2), blocks = teams && teamSpawn === 'sides' ? [2, 2] as const : sides;
  if (blocks && blocks[0] + blocks[1] !== count) throw new Error('Puolten koot eivät vastaa pelaajien määrää.');
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = new Rng(attempt === 0 ? `saaristo/${seed}` : `saaristo/${seed}#${attempt}`);
    const map = build(rng, size, teams, blocks, count, attempt < STRICT_ATTEMPTS);
    if (map) return map;
  }
  throw new Error(`Saariston luonti epäonnistui: ${seed}`);
}

// ---- Yksi saari omassa ruudukossaan ----

interface Noises { shape: Noise; wood: Noise; rock: Noise; beach: Noise }

/** Saari omassa neliössään. Keskiruutu on (half, half), ja reunoilla on aina vettä. */
interface Patch {
  kind: IslandKind;
  r: number;
  half: number;
  side: number;
  cells: Uint8Array;            // maasto, WATER = ei saarta
  land: Int16Array;             // maaruutujen paikat keskiruudusta pareittain (dx, dy)
  extent: number;               // suurin |dx| tai |dy|
  mines: MineSpec[];            // paikalliset vasemmat yläruudut
  harbour: HarbourSpot;         // paikallinen
}

function floodLocal(cells: Uint8Array, from: number, ok: (t: number) => boolean, S: number): Uint8Array {
  const seen = new Uint8Array(cells.length);
  if (!ok(cells[from])) return seen;
  const queue = [from];
  seen[from] = 1;
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k], x = i % S;
    const visit = (j: number): void => { if (!seen[j] && ok(cells[j])) { seen[j] = 1; queue.push(j); } };
    if (x > 0) visit(i - 1);
    if (x < S - 1) visit(i + 1);
    if (i >= S) visit(i - S);
    if (i < cells.length - S) visit(i + S);
  }
  return seen;
}

/** Raja-arvo, jonka ylittää annettu osuus luvuista. */
function quantile(values: number[], share: number): number {
  if (values.length === 0 || share <= 0) return Infinity;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.max(0, Math.floor(sorted.length * (1 - share)) - 1)] ?? Infinity;
}

function makePatch(rng: Rng, nz: Noises, kind: IslandKind, r: number, mineCount: number): Patch | null {
  const half = Math.ceil(r * 1.4) + 3, S = 2 * half + 1, S2 = S * S, c = half + 0.5;
  const ox = rng.range(0, 3000), oy = rng.range(0, 3000);
  const cells = new Uint8Array(S2).fill(T.WATER);
  for (let y = 2; y < S - 2; y++) for (let x = 2; x < S - 2; x++) {
    const d = dist(x + 0.5, y + 0.5, c, c) / r;
    if (d <= CORE || d + nz.shape(ox + x, oy + y) * SHAPE_AMP <= 1) cells[y * S + x] = T.GRASS;
  }
  // Yksi yhtenäinen saari ilman sisäjärviä: irralliset palat veteen, umpinaiset lammet maaksi.
  const centre = half * S + half;
  const keep = floodLocal(cells, centre, (t) => t !== T.WATER, S);
  const outside = floodLocal(cells, 0, (t) => t === T.WATER, S);
  for (let i = 0; i < S2; i++) {
    if (cells[i] !== T.WATER && !keep[i]) cells[i] = T.WATER;
    else if (cells[i] === T.WATER && !outside[i]) cells[i] = T.GRASS;
  }
  const outside2 = floodLocal(cells, 0, (t) => t === T.WATER, S);
  for (let i = 0; i < S2; i++) if (cells[i] === T.WATER && !outside2[i]) cells[i] = T.GRASS;

  // Etäisyys vedestä askelina (4-naapurusto), enintään 8.
  const shoreDist = new Uint8Array(S2).fill(255);
  const queue: number[] = [];
  for (let i = 0; i < S2; i++) if (cells[i] === T.WATER) { shoreDist[i] = 0; queue.push(i); }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k], x = i % S, d = shoreDist[i];
    if (d >= 8) continue;
    for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S]) {
      if (j >= 0 && j < S2 && shoreDist[j] === 255) { shoreDist[j] = d + 1; queue.push(j); }
    }
  }

  // Aukeat: ranta (2–3 ruutua), aloituspaikka ja kaivosten ympäristöt.
  const open = new Uint8Array(S2);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    if (cells[i] === T.WATER) continue;
    const beach = nz.beach(ox + x, oy + y) > 0.05 ? 3 : 2;
    if (shoreDist[i] <= beach) open[i] = 1;
    if (kind === 'start' && dist(x + 0.5, y + 0.5, c, c) <= BASE_OPEN) open[i] = 1;
  }

  // Kaivokset.
  const mines: MineSpec[] = [];
  const bigMine = kind === 'rich' || kind === 'centre';
  const ms = bigMine ? BIG_MINE_SIZE : MINE_SIZE;
  const fits = (mx: number, my: number): boolean => {
    for (let dy = -1; dy <= ms; dy++) for (let dx = -1; dx <= ms; dx++) {
      const x = mx + dx, y = my + dy;
      if (x < 0 || y < 0 || x >= S || y >= S) return false;
      const i = y * S + x;
      if (cells[i] !== T.GRASS) return false;
      if (dx >= 0 && dy >= 0 && dx < ms && dy < ms && shoreDist[i] < 3) return false;
    }
    return true;
  };
  const mineCentre = (m: MineSpec): Vec => ({ x: m.x + ms / 2, y: m.y + ms / 2 });
  for (let n = 0; n < mineCount; n++) {
    const options: MineSpec[] = [];
    for (let my = 1; my < S - ms; my++) for (let mx = 1; mx < S - ms; mx++) {
      const mc = { x: mx + ms / 2, y: my + ms / 2 }, d = dist(mc.x, mc.y, c, c);
      if (kind === 'start' ? d < HOME_MINE[0] || d > HOME_MINE[1] : d > (kind === 'big' ? 0.6 * r : 0.3 * r + 1)) continue;
      if (mines.some((o) => { const oc = mineCentre(o); return dist(oc.x, oc.y, mc.x, mc.y) < (kind === 'start' ? 8 : 9); })) continue;
      if (fits(mx, my)) options.push({ x: mx, y: my });
    }
    if (options.length === 0) return null;
    const m = rng.pick(options);
    const spec: MineSpec = bigMine ? { x: m.x, y: m.y, size: BIG_MINE_SIZE, gold: BIG_MINE_GOLD, maxWorkers: BIG_MINE_WORKERS, big: true }
      : { x: m.x, y: m.y, ...(kind === 'start' ? { gold: HOME_MINE_GOLD } : {}) };
    mines.push(spec);
    for (let dy = 0; dy < ms; dy++) for (let dx = 0; dx < ms; dx++) cells[(m.y + dy) * S + m.x + dx] = T.MINE;
    const mc = mineCentre(spec), room = ms / 2 + (kind === 'start' ? MINE_CLEAR : MINE_ROOM);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (cells[y * S + x] !== T.WATER && dist(x + 0.5, y + 0.5, mc.x, mc.y) <= room) open[y * S + x] = 1;
    }
  }

  // Kallio ja metsä sisäosiin.
  const inner: number[] = [];
  for (let i = 0; i < S2; i++) if (cells[i] === T.GRASS && !open[i]) inner.push(i);
  const at = (i: number): [number, number] => [ox + (i % S), oy + Math.floor(i / S)];
  if (ROCK[kind] > 0) {
    const rock = quantile(inner.map((i) => nz.rock(...at(i))), ROCK[kind]);
    for (const i of inner) if (nz.rock(...at(i)) > rock) cells[i] = T.MOUNTAIN;
    // Yksittäiset kalliot metsäksi.
    for (const i of inner) {
      if (cells[i] !== T.MOUNTAIN) continue;
      const x = i % S;
      const n = [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, i - S, i + S].filter((j) => j >= 0 && j < S2 && cells[j] === T.MOUNTAIN).length;
      if (n === 0) cells[i] = T.FOREST;
    }
  }
  if (WOOD[kind] > 0) {
    const rest = inner.filter((i) => cells[i] === T.GRASS);
    const wood = quantile(rest.map((i) => nz.wood(...at(i))), WOOD[kind]);
    for (const i of rest) if (nz.wood(...at(i)) > wood) cells[i] = T.FOREST;
  }

  // Kaikki aukea maa yhteen: umpinaiset aukeat yhdistetään raivaamalla, pienet täytetään metsällä.
  const anchor = kind === 'start' ? centre : (mines[0].y - 1) * S + mines[0].x;
  for (let round = 0; round < 40; round++) {
    const reached = floodLocal(cells, anchor, (t) => t === T.GRASS, S);
    let lost = -1;
    for (let i = 0; i < S2 && lost < 0; i++) if (cells[i] === T.GRASS && !reached[i]) lost = i;
    if (lost < 0) break;
    const part = floodLocal(cells, lost, (t) => t === T.GRASS, S);
    let size = 0, needed = false;
    for (let i = 0; i < S2; i++) if (part[i]) { size++; if (open[i]) needed = true; }
    if (!needed && size < 6) {
      for (let i = 0; i < S2; i++) if (part[i]) cells[i] = T.FOREST;
      continue;
    }
    carve(cells, reached, lost, anchor, S);
  }
  const reached = floodLocal(cells, anchor, (t) => t === T.GRASS, S);
  for (let i = 0; i < S2; i++) if (cells[i] === T.GRASS && !reached[i]) return null;

  // Telakan paikka: 3×3 saavutettavaa nurmea, jonka yksi sivu on kokonaan merta vasten. Lähin keskustaa.
  let harbour: HarbourSpot | null = null, harbourD = Infinity;
  const grass3 = (x: number, y: number): boolean => {
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) if (cells[(y + dy) * S + x + dx] !== T.GRASS) return false;
    return true;
  };
  for (let y = 1; y < S - 3; y++) for (let x = 1; x < S - 3; x++) {
    if (!grass3(x, y)) continue;
    const side = seaSideOf(cells, x, y, 3);
    const d = dist(x + 1.5, y + 1.5, c, c);
    if (side && d < harbourD) { harbour = { x, y, side }; harbourD = d; }
  }
  if (!harbour) return null;

  // Muilla saarilla jokaisen kaivoksen viereen mahtuu päärakennus.
  if (kind !== 'start') {
    for (const m of mines) {
      const mc = mineCentre(m);
      let room = false;
      for (let y = 1; y < S - 3 && !room; y++) for (let x = 1; x < S - 3 && !room; x++) {
        if (dist(x + 1.5, y + 1.5, mc.x, mc.y) <= 8.5 && grass3(x, y)) room = true;
      }
      if (!room) return null;
    }
  } else {
    // Aloitussaarella on puuta lähellä: vähintään 10 saavutettavan nurmen vieressä olevaa metsäruutua.
    let trees = 0;
    for (let i = 0; i < S2; i++) {
      if (cells[i] !== T.FOREST || dist((i % S) + 0.5, Math.floor(i / S) + 0.5, c, c) > WOOD_REACH) continue;
      const x = i % S;
      if ((x > 0 && reached[i - 1]) || (x < S - 1 && reached[i + 1]) || reached[i - S] || reached[i + S]) trees++;
    }
    if (trees < 10) return null;
  }

  const land: number[] = [];
  let extent = 0;
  for (let i = 0; i < S2; i++) {
    if (cells[i] === T.WATER) continue;
    const dx = (i % S) - half, dy = Math.floor(i / S) - half;
    land.push(dx, dy);
    extent = Math.max(extent, Math.abs(dx), Math.abs(dy));
  }
  return { kind, r, half, side: S, cells, land: Int16Array.from(land), extent, mines, harbour };
}

/** Raivaa kahden ruudun levyisen käytävän ruudusta from kohti ankkuria, kunnes se yhtyy saavutettuun alueeseen. */
function carve(cells: Uint8Array, reached: Uint8Array, from: number, to: number, S: number): void {
  const ax = (from % S) + 0.5, ay = Math.floor(from / S) + 0.5, bx = (to % S) + 0.5, by = Math.floor(to / S) + 0.5;
  const steps = Math.ceil(dist(ax, ay, bx, by) * 2) + 1;
  for (let k = 0; k <= steps; k++) {
    const x = Math.floor(ax + ((bx - ax) * k) / steps), y = Math.floor(ay + ((by - ay) * k) / steps);
    let joined = false;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const tx = x + dx, ty = y + dy;
      if (tx < 1 || ty < 1 || tx >= S - 1 || ty >= S - 1) continue;
      const i = ty * S + tx;
      if (cells[i] === T.FOREST || cells[i] === T.MOUNTAIN) cells[i] = T.GRASS;
      if (reached[i]) joined = true;
    }
    if (joined) return;
  }
}

// ---- Kartan kokoaminen ----

interface Placed { patch: Patch; cx: number; cy: number; t: number; player: number | null; tiles: number[] }

/** Saaren maaruudut kartalla, tai null, jos saari ei mahdu reunojen sisään tai osuu varattuun ruutuun (claim). */
function footprint(p: Patch, cx: number, cy: number, t: number, N: number, claim: Uint8Array): number[] | null {
  const f = D4[t], { land } = p, out: number[] = [];
  if (t === 0) { // useimmat kokeillut paikat hylätään: tarkistetaan ne ensin ilman listaa
    for (let k = 0; k < land.length; k += 2) {
      const x = cx + land[k], y = cy + land[k + 1];
      if (x < EDGE || y < EDGE || x >= N - EDGE || y >= N - EDGE || claim[y * N + x] !== 0) return null;
    }
  }
  for (let k = 0; k < land.length; k += 2) {
    const [dx, dy] = f(land[k], land[k + 1]), x = cx + dx, y = cy + dy;
    if (x < EDGE || y < EDGE || x >= N - EDGE || y >= N - EDGE || claim[y * N + x] !== 0) return null;
    out.push(y * N + x);
  }
  return out;
}

/** Varaa saaren ympäriltä STRAIT_MIN ruutua (Chebyshev-etäisyys): seuraavan saaren maa ei saa osua varattuun. */
function claimAround(claim: Uint8Array, tiles: readonly number[], N: number): void {
  const R = STRAIT_MIN;
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (const t of tiles) {
    const x = t % N, y = (t - x) / N;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const ax = Math.max(0, x0 - R), ay = Math.max(0, y0 - R), bx = Math.min(N - 1, x1 + R), by = Math.min(N - 1, y1 + R);
  const W = bx - ax + 1, H = by - ay + 1;
  const src = new Uint8Array(W * H), hor = new Uint8Array(W * H);
  for (const t of tiles) { const x = t % N, y = (t - x) / N; src[(y - ay) * W + x - ax] = 1; }
  const pre = new Int32Array(Math.max(W, H) + 1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) pre[x + 1] = pre[x] + src[y * W + x];
    for (let x = 0; x < W; x++) if (pre[Math.min(W, x + R + 1)] - pre[Math.max(0, x - R)] > 0) hor[y * W + x] = 1;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) pre[y + 1] = pre[y] + hor[y * W + x];
    for (let y = 0; y < H; y++) if (pre[Math.min(H, y + R + 1)] - pre[Math.max(0, y - R)] > 0) claim[(ay + y) * N + ax + x] = 1;
  }
}

const free = (claim: Uint8Array, tiles: readonly number[]): boolean => tiles.every((t) => claim[t] === 0);

/** Lähimmän maaruudun etäisyys pisteestä. */
function nearest(p: Vec, tiles: readonly number[], N: number): number {
  let best = Infinity;
  for (const t of tiles) {
    const x = (t % N) + 0.5, y = Math.floor(t / N) + 0.5, d = (x - p.x) * (x - p.x) + (y - p.y) * (y - p.y);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function build(rng: Rng, N: number, teams: boolean, blocks: readonly [number, number] | undefined, n: number, strict: boolean): ArchipelagoMap | null {
  const nz: Noises = { shape: layered(rng, 7, 2), wood: layered(rng, 6, 2), rock: gradientNoise(rng, 4), beach: gradientNoise(rng, 6) };
  const MID = N / 2, cls = sizeClass(N);
  const claim = new Uint8Array(N * N);
  const placed: Placed[] = [];
  const patchOf = (kind: IslandKind, r: number, mineCount: number): Patch | null => {
    for (let k = 0; k < 6; k++) { const p = makePatch(rng, nz, kind, r, mineCount); if (p) return p; }
    return null;
  };
  const mineCountOf = (kind: IslandKind): number => (kind === 'start' ? 2 : kind === 'big' ? rng.int(2, 3) : 1);

  // Aloitussaaret kehällä. Malli tehdään kerran ja leimataan jokaiselle samana.
  const homes = homeIslesOf(n);
  const template = patchOf('start', cls === 'large' ? CROWDED_START_R[homes] ?? START_R : START_R, 2);
  if (!template) return null;
  const ring = MID - template.extent - EDGE - 1 - rng.int(0, 3), turn = DIR[rng.int(0, DIRS - 1)];
  const anchors = islandAnchors({ x: Math.floor(MID + turn.x * ring) + 0.5, y: Math.floor(MID + turn.y * ring) + 0.5 }, N, n);
  const towards = (p: Vec): Vec => { const l = dist(p.x, p.y, MID, MID); return { x: (p.x - MID) / l, y: (p.y - MID) / l }; };
  const spots = anchors.map(towards);
  // Pelaajat arvotaan paikoille, ja loput jäävät vapaiksi saariksi. order = ensin pelaajien paikat, sitten vapaat.
  // Kahden vapaan välissä ei ole vain yhtä pelaajaa, kun pelaajia on vähintään neljä: hän saisi molemmat ja joku muu ei kumpaakaan.
  const lone = (at: readonly number[]): boolean => at.some((k) => !at.includes((k + 1) % homes) && !at.includes((k + homes - 1) % homes));
  let used: number[];
  do used = shuffle(rng, spots.map((_, k) => k)).slice(0, n); while (n >= 4 && lone(used));
  if (blocks) { // liittolaiset ovat aina kehän vierekkäisillä paikoilla: tyhjät jäävät puolten väliin
    const a = rng.int(0, homes - 1), gap = rng.int(0, homes - n);
    // Yksinäinen vähintään kolmea vastaan ei saa kumpaakin tyhjää viereensä: molemmat ovat silloin samassa välissä.
    const b = a + blocks[0] + (n >= 4 && Math.min(...blocks) === 1 && gap === 1 ? rng.int(0, 1) * 2 : gap);
    used = [...Array.from({ length: blocks[0] }, (_, k) => a + k), ...Array.from({ length: blocks[1] }, (_, k) => b + k)].map((k) => k % homes);
  }
  const order = [...used, ...spots.map((_, k) => k).filter((k) => !used.includes(k))];
  const hx = template.harbour.x + 1 - template.half, hy = template.harbour.y + 1 - template.half;
  const bases: Vec[] = [];
  for (let i = 0; i < homes; i++) {
    const dir = spots[order[i]], player = i < n ? i : null;
    const cx = Math.floor(anchors[order[i]].x), cy = Math.floor(anchors[order[i]].y);
    // Telakan paikka kohti kartan keskustaa.
    let t = 0, best = -Infinity;
    for (let k = 0; k < 8; k++) {
      const [tx, ty] = D4[k](hx, hy), score = -(tx * dir.x + ty * dir.y);
      if (score > best + 1e-9) { best = score; t = k; }
    }
    const tiles = footprint(template, cx, cy, t, N, claim);
    if (!tiles) return null;
    claimAround(claim, tiles, N);
    placed.push({ patch: template, cx, cy, t, player, tiles });
    if (player !== null) bases.push({ x: cx + 0.5, y: cy + 0.5 });
  }

  const [lo, hi] = OTHERS[cls];
  const total = Math.max(rng.int(lo, hi), n);
  const nonCentre = total - (cls === 'large' ? 1 : 2);
  let bigWant = Math.round(nonCentre * BIG_SHARE), smallWant = nonCentre - bigWant;

  // Keskussaaret.
  const centres = cls === 'large' ? 1 : 2;
  {
    const [rlo, rhi] = cls !== 'massive' && homes > 6 ? CROWDED_CENTRE_R : RADIUS.centre;
    const r = rng.int(rlo, rhi);
    const patches = Array.from({ length: centres }, () => patchOf('centre', r, 1));
    if (patches.some((p) => !p)) return null;
    let done = false;
    if (centres === 1) {
      for (let k = 0; k < 12 && !done; k++) {
        const cx = Math.floor(MID) + rng.int(-2, 2), cy = Math.floor(MID) + rng.int(-2, 2);
        const tiles = footprint(patches[0]!, cx, cy, 0, N, claim);
        if (tiles) { claimAround(claim, tiles, N); placed.push({ patch: patches[0]!, cx, cy, t: 0, player: null, tiles }); done = true; }
      }
    } else {
      const axis = DIR[rng.int(0, DIRS / 2 - 1)], [pa, pb] = [patches[0]!, patches[1]!];
      for (let off = Math.max(pa.extent, pb.extent) + 6; off < Math.max(pa.extent, pb.extent) + 30 && !done; off += 2) {
        const ca = { x: Math.floor(MID + axis.x * off), y: Math.floor(MID + axis.y * off) }, cb = { x: Math.floor(MID - axis.x * off), y: Math.floor(MID - axis.y * off) };
        const ta = footprint(pa, ca.x, ca.y, 0, N, claim), tb = footprint(pb, cb.x, cb.y, 0, N, claim);
        if (!ta || !tb) continue;
        const trial = claim.slice();
        claimAround(trial, ta, N);
        if (!free(trial, tb)) continue;
        claimAround(claim, ta, N); claimAround(claim, tb, N);
        placed.push({ patch: pa, cx: ca.x, cy: ca.y, t: 0, player: null, tiles: ta }, { patch: pb, cx: cb.x, cy: cb.y, t: 0, player: null, tiles: tb });
        done = true;
      }
    }
    if (!done) return null;
  }

  // Lähisaaret: jokaiselle pelaajalle samanlainen saari samassa asennossa, jos sellaiset mahtuvat. Koko asetelma on silloin
  // kierrossa symmetrinen, joten jokaisella on yhtä pitkä matka lähimmälle vapaalle saarelle. Ensin kokeillaan paikkoja
  // naapureiden puolivälissä (saari on yhtä lähellä kahta pelaajaa), sitten satunnaisia suuntia.
  let satellites = 0, richWant = Math.floor(smallWant * RICH_SHARE + rng.next());
  if (nonCentre >= n) {
    const satBig = bigWant >= n && rng.next() < 0.35;
    const kind: IslandKind = satBig ? 'big' : rng.next() < RICH_SHARE ? 'rich' : 'small';
    const r = rng.int(RADIUS[kind][0], RADIUS[kind][1]), mines = satBig ? rng.int(2, 3) : 1;
    const patches = Array.from({ length: n }, () => patchOf(kind, r, mines));
    if (patches.every((p) => p)) {
      const ext = Math.max(...patches.map((p) => p!.extent));
      const near = template.extent + ext + STRAIT_MIN + 2;
      for (let k = 0; k < 120 && satellites === 0; k++) {
        const between = k < 40;
        const v = DIR[rng.int(0, DIRS - 1)], L = rng.range(near, near + 22), rho = rng.range(ext + STRAIT_MIN + 12, ring);
        const trial = claim.slice(), found: Placed[] = [];
        for (let player = 0; player < n; player++) {
          const dir = spots[order[player]], b = bases[player];
          const p = anchors[order[player]], q = anchors[(order[player] + 1) % homes], mid = towards({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
          const cx = between ? Math.floor(MID + mid.x * rho) : Math.floor(b.x + (dir.x * v.x - dir.y * v.y) * L);
          const cy = between ? Math.floor(MID + mid.y * rho) : Math.floor(b.y + (dir.y * v.x + dir.x * v.y) * L);
          const tiles = footprint(patches[player]!, cx, cy, 0, N, trial);
          if (!tiles) break;
          claimAround(trial, tiles, N);
          found.push({ patch: patches[player]!, cx, cy, t: 0, player: null, tiles });
        }
        if (found.length < n) continue;
        claim.set(trial);
        placed.push(...found);
        satellites = n;
        if (satBig) bigWant -= n; else smallWant -= n;
        if (kind === 'rich') richWant -= n;
      }
    }
  }
  if (bigWant < 0) { smallWant += bigWant; bigWant = 0; }
  if (smallWant < 0) { bigWant += smallWant; smallWant = 0; }

  // Muut saaret satunnaisesti, mutta eivät kenellekään lähemmäs kuin lähin tähänastinen vapaa saari, jotta reiluus säilyy.
  richWant = Math.max(0, Math.min(smallWant, richWant));
  const kinds: IslandKind[] = [
    ...Array<IslandKind>(bigWant).fill('big'),
    ...shuffle(rng, [...Array<IslandKind>(richWant).fill('rich'), ...Array<IslandKind>(smallWant - richWant).fill('small')]),
  ];
  // Kodin lähellä olevien vapaiden saarten määrä jokaisella pelaajalla.
  let close = [new Array<number>(n).fill(0), new Array<number>(n).fill(0)]; // lähimmän ruudun ja keskipisteen mukaan
  const withIsland = (cx: number, cy: number, tiles: number[]): number[][] => [
    close[0].map((c, i) => c + (nearest(bases[i], tiles, N) <= NEAR_HOME ? 1 : 0)),
    close[1].map((c, i) => c + (dist(bases[i].x, bases[i].y, cx + 0.5, cy + 0.5) <= NEAR_HOME ? 1 : 0)),
  ];
  const spread = (counts: number[][]): number => Math.max(...counts.map((c) => Math.max(...c) - Math.min(...c)));
  /** Montako saarta puuttuu siitä, että kaikilla olisi yhtä monta kuin eniten saaneella. */
  const missing = (counts: number[][]): number => counts.reduce((sum, c) => { const most = Math.max(...c); return c.reduce((q, v) => q + most - v, sum); }, 0);
  for (const p of placed) if (p.player === null) close = withIsland(p.cx, p.cy, p.tiles);
  const nearestFree = (): number[] => bases.map((b) => Math.min(...placed.filter((p) => p.player === null).map((p) => nearest(b, p.tiles, N))));
  let guard = Math.min(...nearestFree());
  for (const kind of kinds) {
    const r = rng.int(RADIUS[kind as Exclude<IslandKind, 'start'>][0], RADIUS[kind as Exclude<IslandKind, 'start'>][1]);
    const patch = patchOf(kind, r, mineCountOf(kind));
    if (!patch) continue;
    const lo2 = EDGE + patch.extent, hi2 = N - 1 - EDGE - patch.extent;
    for (let k = 0; k < 150; k++) {
      const cx = rng.int(lo2, hi2), cy = rng.int(lo2, hi2);
      // Nopeat hylkäykset ennen koko saaren tarkistusta: keskiruutu on aina maata.
      if (claim[cy * N + cx] !== 0 || bases.some((b) => dist(b.x, b.y, cx + 0.5, cy + 0.5) < guard)) continue;
      const tiles = footprint(patch, cx, cy, 0, N, claim);
      if (!tiles) continue;
      if (bases.some((b) => dist(b.x, b.y, cx + 0.5, cy + 0.5) - patch.extent * 1.5 < guard && nearest(b, tiles, N) < guard)) continue;
      const after = withIsland(cx, cy, tiles);
      if (k < 100 && spread(after) > Math.max(NEAR_GOAL, spread(close))) continue; // ensin paikat, jotka eivät riko tasausta
      claimAround(claim, tiles, N);
      placed.push({ patch, cx, cy, t: 0, player: null, tiles });
      close = after;
      break;
    }
  }
  const least = Math.max(n, lo), others = (): number => placed.length - homes; // muita kuin aloitussaaria

  // Reiluus: matka lähimmälle vapaalle saarelle saa erota enintään 25 %.
  const near = nearestFree();
  guard = Math.min(...near);
  if (Math.max(...near) > guard * FAIRNESS) return null;

  // Lisäsaaret vapaaseen mereen. Ne arvotaan viimeisenä, joten muut saaret ovat samat kuin ilman niitä, eikä yksikään tule
  // kenellekään lähemmäs kuin lähin vapaa saari: aloitukset pysyvät yhtä hyvinä. Lisäsaaret myös tasaavat kodin lähellä olevien
  // vapaiden saarten määrän: ensin ne tulevat niille, joilla niitä on vähiten, ja sitten vain paikkoihin, jotka eivät riko tasausta.
  // Ero 2 sallitaan vasta, kun muualle ei enää mahdu.
  // Jos isot saaret eivät mahtuneet, lisäsaaret korvaavat puuttuvat.
  let filling = true; // false = vajaan pelaajan lähelle ei enää mahdu
  for (let left = Math.round(placed.length * EXTRA_SHARE) + Math.max(0, least - others()), misses = 0; left > 0 && misses < 3; ) {
    const uneven = spread(close) > NEAR_GOAL, before = missing(close);
    const medium = rng.next() < EXTRA_MEDIUM_SHARE, kind = !medium && rng.next() < RICH_SHARE ? 'rich' : 'small';
    const [rlo, rhi] = medium ? EXTRA_MEDIUM_R : RADIUS[kind];
    let done = false;
    for (let r = rng.int(rlo, rhi); r >= RADIUS[kind][0] && !done; r -= 2) {
      const patch = patchOf(kind, r, 1);
      if (!patch) continue;
      const room: number[] = [];
      const lo2 = EDGE + patch.extent, hi2 = N - 1 - EDGE - patch.extent;
      for (let y = lo2; y <= hi2; y++) for (let x = lo2; x <= hi2; x++) if (claim[y * N + x] === 0 && bases.every((b) => dist(b.x, b.y, x + 0.5, y + 0.5) >= guard)) room.push(y * N + x);
      for (let k = 0; k < 250 && room.length > 0 && !done; k++) {
        const c = rng.pick(room), cx = c % N, cy = (c - cx) / N, tiles = footprint(patch, cx, cy, 0, N, claim);
        if (!tiles || bases.some((b) => nearest(b, tiles, N) < guard)) continue;
        const after = withIsland(cx, cy, tiles), gain = before - missing(after);
        if (uneven ? gain < (filling ? 1 : 0) : spread(after) > (misses < 2 ? NEAR_GOAL : NEAR_LIMIT)) continue;
        claimAround(claim, tiles, N);
        placed.push({ patch, cx, cy, t: 0, player: null, tiles });
        close = after;
        done = true;
      }
    }
    if (done) left--; else if (uneven && filling) filling = false; else misses++; // kolmas huti: meri on täynnä
  }
  if (others() < least || spread(close) > (strict ? NEAR_GOAL : NEAR_LIMIT)) return null;

  // Kartta.
  const terrain = new Uint8Array(N * N).fill(T.WATER);
  const mines: MineSpec[] = [];
  const islands: IslandSpec[] = [];
  for (const p of placed) {
    const { patch, cx, cy, t } = p, f = D4[t], S = patch.side;
    for (let k = 0; k < patch.land.length; k += 2) {
      const lx = patch.land[k], ly = patch.land[k + 1], [dx, dy] = f(lx, ly);
      terrain[(cy + dy) * N + cx + dx] = patch.cells[(ly + patch.half) * S + lx + patch.half];
    }
    // Kierretyn alueen vasen yläruutu on kulmien pienin x ja y.
    const corner = (x: number, y: number, size: number): Vec => {
      let mx = Infinity, my = Infinity;
      for (const [ax, ay] of [[x, y], [x + size - 1, y], [x, y + size - 1], [x + size - 1, y + size - 1]]) {
        const [dx, dy] = f(ax - patch.half, ay - patch.half);
        mx = Math.min(mx, cx + dx); my = Math.min(my, cy + dy);
      }
      return { x: mx, y: my };
    };
    const ids: number[] = [];
    for (const m of patch.mines) {
      const at = corner(m.x, m.y, m.size ?? MINE_SIZE);
      ids.push(mines.length);
      mines.push({ ...m, x: at.x, y: at.y });
    }
    const h = corner(patch.harbour.x, patch.harbour.y, 3);
    islands.push({
      kind: patch.kind, at: { x: cx + 0.5, y: cy + 0.5 }, r: patch.r, tiles: p.tiles.length, player: p.player, mines: ids,
      harbour: { x: h.x, y: h.y, side: seaSideOf(terrain, h.x, h.y, 3) ?? patch.harbour.side },
    });
  }
  // Varmistus: jokainen saari on oma alueensa, ja kaikki vesi on yhtä merta.
  const regions = computeRegions(terrain);
  if (regions.islandCount !== placed.length || regions.seaCount !== 1) return null;

  const map: ArchipelagoMap = {
    kind: 'archipelago', terrain, bases, playerBase: bases[0], enemyBase: teams ? bases[2] : bases[1], mines, islands,
  };
  if (teams) map.teamBases = [bases[0], bases[1], bases[2], bases[3]];
  return map;
}
