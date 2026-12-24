// Autolautta: pelaajan käsky toisen saaren kohteeseen (liiku, hyökkää, rakenna, kerää). Vapaa kuljetuslaiva hakee
// maajoukot niiden saaren rannasta, odottaa kaikki kyytiin ja vie ne kohdesaaren rantaan, josta joukot jatkavat käskyä.
// Toimii kuten viestinviejä ja kuningas: lautta ja matkustajat saavat kumpikin oman käskynsä (kaukaisille lähetin kautta).
// - matkustajan käsky: board (Step.ferry = lautan käskyn numero) + alkuperäiset vaiheet. Ennen kuin lautta on noutorannassa,
//   matkustaja kävelee omalle paikalleen rantaan ja odottaa.
// - lautan käsky: move noutorantaan + unload (Step.riders) kohderantaan. Purkumatka alkaa, kun kaikki ovat kyydissä eikä
//   kukaan ole enää tulossa, tai kun viimeisestä noususta (tai saapumisesta) on kulunut FERRY_WAIT. Purun jälkeen lautta jää rantaan.
//   Jos kukaan ei tullut kyytiin (matkustajat luopuivat tai saivat muun käskyn), lautta palaa lähtöpaikkaansa (ferryEmpty).
// - lautan uusi käsky perii lautan: matkustajat jatkavat alkuperäistä käskyään kuten ilman lauttaa (kävelevät rantaan), ja
//   kyydissä jo olevat jäävät kyytiin pelaajan purettaviksi. Poikkeus: autolautan oma käsky maalle koskee sen kyydissä olevia,
//   ja lautta purkaa heidät sinne (belief.ts, commandUnits). Jos kaukainen lautta ehti purkaa ennen käskyn tuloa, se hakee
//   matkustajat takaisin kyytiin (transport.ts, refetch). Matkustajan uusi käsky perii vain sen osuuden: lautta ei odota sitä.
// - matkustajien käsky lähtee ennen lautan käskyä. Jos sitä ei voi viedä kenellekään (ei viestinviejää), lauttaa ei kutsuta; jos
//   lautalle ei jää viejää, matkustajat jatkavat ilman sitä. Lautta odottaa vain niitä, joiden käsky on omistajan tiedon mukaan perillä
//   tai matkalla.
// - matkustaja ei odota loputtomiin: jos lautta ei ole noutorannassa määräaikaan (Step.ferryBy: lautan käskyn vienti ja matka väljästi)
//   mennessä, se jatkaa käskyään ilman lauttaa ja pelaaja kuulee siitä (ferryLate).
// - lautta ja matkustajat kulkevat toisiaan vastaan: noutopaikka on se rannan kohta (ilmakuljetuksella maaruutu), josta ollaan
//   aikaisimmin kohderannassa, kun hitaampi ratkaisee lähdön (meetAshore). Laskenta käyttää vain pelaajan karttaa ja tietoja.
// - keruukäsky saarelle, jolla ei ole varastoa: lautta jää työläisten sukkulaksi (ks. Sukkulointi alempana).
// - saman ryhmän uusi käsky käyttää ryhmän omaa lauttaa: noutoa odottava lautta saa uuden kohteen, ja jo lähtenyt vie
//   kyydissä olevat uuteen kohteeseen (Redirect). Tiedustelija soutaa itse, joten se ei tarvitse lauttaa.
// - seuraaminen: kohde on seurattavan paikka. Kyydissä tai omaa lauttaansa odottavan seurattavan luo mennään sinne, minne se on
//   menossa. Jos seurattava vaihtaa saarta matkan aikana, lautta kääntyy sen perään (chaseLeader). Jos se tulee matkustajien omalle
//   saarelle tai sen tiedetään kaatuneen, lauttaa odottavat jatkavat ilman kyytiä (transport.ts, boardStep). Laivaa ja lentävää
//   seurataan rannalta kuten ennen: niillä ei ole saarta, jonne mennä.
// - vapaa = oma, ei käskyä, ei lastia. Klikkauksessa itse valittuna oleva tyhjä laiva kelpaa, vaikka se olisi liikkeellä. Laivat
//   ensin (meri on niiden työtä ja niihin mahtuu yhtä paljon), lähin ensin; ilmakuljetus on varalla, kun sopivaa laivaa ei ole. Ryhmälle, joka ei mahdu yhteen, otetaan useampi.
// - vain pelaajan käsky (CommandSpec.ferry) ja vain Saaristossa. Tekoälyllä on omat kuljetuksensa (ai/naval.ts, ai/air.ts).
// - saaret lasketaan pelaajan kartasta: kaukana tunnetusta maasta oleva tuntematon on vettä (kuten ai/isles.ts).
import { TRANSPORT_SLOTS, canBoard, canRow, cargoSize } from './data';
import { follow, halt, holdPost, plan } from './movement';
import { centreOf, nearestBuilding, nearestDrop, rectDist, takesLoad } from './places';
import { findPath } from './path';
import { computeRegions, sameIsland, shoreAt, seaAt, isSea, type Regions } from './regions';
import { T, TPS, idx, inMap, mapSizeOf, type FerryDuty, type PlayerId, type UnitKind, type Vec } from './types';
import { STATS, flies } from './units';
import { dist, vec, type Building, type Gather, type Step, type Unit, type World } from './world';

/** Näin kauan lautta odottaa noutorannassa saapumisen tai viimeisen nousun jälkeen. */
export const FERRY_WAIT = 20 * TPS;
/** Näin kauan saapumisestaan tyhjä lautta odottaa matkustajia, jotka ovat yhä tulossa: pitkä kävely rantaan tai viivästys matkalla. */
export const EMPTY_WAIT = 60 * TPS;
const REACH = 3;          // näin kaukana (Chebyshev) tunnetusta maasta oleva tuntematon lasketaan vielä maaksi
const DETOUR = 0.2;       // purkurannan lisämatka lähtörannasta painaa näin paljon verrattuna matkaan kohteeseen
const BERTH_GAP = 4;      // saman ryhmän lautat pysähtyvät vähintään näin kauas toisistaan

/** Lautan valinnassa tarvittavat tiedot joukosta (pelaajan tieto, Ghost). */
export interface Rider { id: number; kind: UnitKind; x: number; y: number; delay?: number } // delay = arvio, montako askelta käskyn vienti kestää
/** Lautaksi kelpaava kuljetus. load = kyydissä jo olevien paikat (vain ryhmän omalla lautalla), own = palvelee jo tätä ryhmää,
 *  picked = on itse valittuna samassa klikkauksessa. */
export interface Carrier extends Rider { load?: number; own?: boolean; picked?: boolean }

/** Yksi lautta: carrier hakee riders noutopaikasta pickup (kuljetuksen paikka) ja purkaa ne drop-kohdassa.
 *  board = mihin matkustajat kävelevät sitä vastaan, air = ilmakuljetus. */
export interface Trip { carrier: Rider; riders: Rider[]; pickup: Vec; board: Vec; drop: Vec; air: boolean }
/** stranded = tarvitsisivat lautan, mutta vapaata kuljetusta ei ollut. noShore = laiva olisi ollut, mutta kohdesaaren rantaa ei tunneta. */
export interface FerryPlan { trips: Trip[]; stranded: Rider[]; noShore: boolean }

/** Saaret ja meret pelaajan kartasta. Saarten välissä on aina vähintään 10 ruutua vettä, joten ne eivät yhdisty tuntemattoman kautta. */
export function chartRegions(map: Uint8Array): Regions {
  const N = mapSizeOf(map), N2 = N * N;
  const depth = new Uint8Array(N2).fill(255), queue = new Int32Array(N2);
  let head = 0, tail = 0;
  for (let i = 0; i < N2; i++) if (map[i] !== T.UNKNOWN && !isSea(map[i])) { depth[i] = 0; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++], d = depth[i];
    if (d >= REACH) continue;
    const x = i % N, y = (i - x) / N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!inMap(x + dx, y + dy, N)) continue;
      const j = idx(x + dx, y + dy, N);
      if (depth[j] !== 255 || map[j] !== T.UNKNOWN) continue;
      depth[j] = d + 1; queue[tail++] = j;
    }
  }
  const guess = new Uint8Array(N2);
  for (let i = 0; i < N2; i++) guess[i] = map[i] === T.UNKNOWN && depth[i] === 255 ? T.WATER : map[i];
  return computeRegions(guess);
}

const standable = (t: number): boolean => t === T.GRASS || t === T.BRIDGE;
const centre = (i: number, N: number): Vec => ({ x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 });
const middle = (us: readonly Vec[]): Vec => ({ x: us.reduce((s, u) => s + u.x, 0) / us.length, y: us.reduce((s, u) => s + u.y, 0) / us.length });

/** Ruudun i viereiset saaren island maaruudut, joissa voi seistä. */
function landsBeside(r: Regions, map: Uint8Array, island: number, i: number): number[] {
  const N = r.size, x = i % N;
  return [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N].filter((j) => j >= 0 && j < r.island.length && r.island[j] === island && standable(map[j]));
}

/** Rannan kohta saarella island merialueen sea puolella lähinnä pistettä near: water = laivan paikka, land = sen viereinen maaruutu.
 *  taken = saman ryhmän muiden lauttojen paikat, joista pysytään erossa. from = mistä tullaan: lähes yhtä läheisistä rannoista
 *  valitaan tulosuunnan puoleinen, ettei saarta kierretä turhaan. null = rantaa ei ole. */
function beach(r: Regions, map: Uint8Array, island: number, sea: number, near: Vec, taken: readonly Vec[], from: Vec | null = null): { water: Vec; land: Vec } | null {
  const N = r.size;
  let best: { water: Vec; land: Vec } | null = null, bestD = Infinity;
  for (let i = 0; i < r.sea.length; i++) {
    if (r.sea[i] !== sea) continue;
    const water = centre(i, N), d = dist(water, near) + (from ? dist(water, from) * DETOUR : 0);
    if (d >= bestD || taken.some((t) => dist(t, water) < BERTH_GAP)) continue;
    const [land] = landsBeside(r, map, island, i);
    if (land !== undefined) { best = { water, land: centre(land, N) }; bestD = d; }
  }
  return best;
}

/** Ilmakuljetuksen purkupaikka: kohde itse, jos siinä voi seistä, muuten saaren lähin ruutu, jossa voi. */
function landing(r: Regions, map: Uint8Array, island: number, target: Vec): Vec | null {
  const N = r.size, x = Math.floor(target.x), y = Math.floor(target.y);
  if (inMap(x, y, N) && r.island[idx(x, y, N)] === island && standable(map[idx(x, y, N)])) return vec(target);
  let best: Vec | null = null, bestD = Infinity;
  for (let i = 0; i < r.island.length; i++) {
    if (r.island[i] !== island || !standable(map[i])) continue;
    const p = centre(i, N), d = dist(p, target);
    if (d < bestD) { best = p; bestD = d; }
  }
  return best;
}

// ---- Kohtaamispaikka ----
const STRAIGHT = 5, DIAGONAL = 7;   // ruudun hinta matkakentässä: suoraan ja vinottain (7 / 5 ≈ √2). DIAGONAL on myös lokeroiden maski
const EARLY = 1.01;                 // yhtä nopeista paikoista valitaan se, jossa kohdataan aikaisimmin
const MAX_SPOTS = 3;                // näin monesta lähtöpaikasta kävely lasketaan enintään erikseen
const SAME_SPOT = 3;                // näin lähekkäin seisovien matkustajien matka lasketaan yhteisenä

/** Matka paikasta from jokaiseen ruutuun, johon pääsee avoimia ruutuja (open 1) pitkin. Yksikkö on viidesosaruutu, -1 = ei pääse.
 *  Kulmia ei oiota. Reunaruutuja ei avata, joten naapureita ei tarvitse tarkistaa kartan rajoihin. */
function reachMap(from: Vec, N: number, open: Uint8Array): Int32Array {
  const cost = new Int32Array(N * N).fill(-1), x0 = Math.floor(from.x), y0 = Math.floor(from.y);
  if (x0 < 1 || y0 < 1 || x0 >= N - 1 || y0 >= N - 1) return cost;
  // Ruudut hinnan mukaan: hinta kasvaa kerralla enintään DIAGONALin verran, joten kahdeksan lokeroa riittää (hinta & 7).
  const ring = Array.from({ length: DIAGONAL + 1 }, () => new Int32Array(N * N)), size = new Int32Array(DIAGONAL + 1);
  const start = idx(x0, y0, N);
  cost[start] = 0; ring[0][0] = start; size[0] = 1;
  const put = (j: number, c: number): void => {
    if (cost[j] !== -1 && cost[j] <= c) return;
    cost[j] = c;
    const k = c & DIAGONAL;
    ring[k][size[k]++] = j;
  };
  for (let d = 0, idle = 0; idle <= DIAGONAL; d++) {
    const now = d & DIAGONAL, n = size[now], cells = ring[now];
    if (n === 0) { idle++; continue; }
    idle = 0;
    for (let k = 0; k < n; k++) {
      const i = cells[k];
      if (cost[i] !== d) continue; // löytyi jo lyhyempi matka
      const l = open[i - 1], r = open[i + 1], u = open[i - N], b = open[i + N];
      if (l) put(i - 1, d + STRAIGHT);
      if (r) put(i + 1, d + STRAIGHT);
      if (u) { put(i - N, d + STRAIGHT); if (l && open[i - N - 1]) put(i - N - 1, d + DIAGONAL); if (r && open[i - N + 1]) put(i - N + 1, d + DIAGONAL); }
      if (b) { put(i + N, d + STRAIGHT); if (l && open[i + N - 1]) put(i + N - 1, d + DIAGONAL); if (r && open[i + N + 1]) put(i + N + 1, d + DIAGONAL); }
    }
    size[now] = 0;
  }
  return cost;
}
/** Avoimet ruudut kentän laskentaan. Kartan reuna jää aina kiinni. */
function openTiles(N: number, ok: (i: number) => boolean): Uint8Array {
  const open = new Uint8Array(N * N);
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = idx(x, y, N); if (ok(i)) open[i] = 1; }
  return open;
}
/** Saman kartan matkakentät (reachMap) muistissa esikatselua varten: hiiren liikkuessa vain purkuranta vaihtuu. Kutsuja omistaa muistin ja
 *  vaihtaa sen, kun kartta muuttuu. Simulaatio ei käytä tätä. */
export type Fields = Map<string, Int32Array>;
const MAX_FIELDS = 24;
function fieldFrom(memo: Fields | undefined, name: string, from: Vec, N: number, open: () => Uint8Array): Int32Array {
  const key = `${name}:${Math.floor(from.x)},${Math.floor(from.y)}`, old = memo?.get(key);
  if (old) return old;
  const cost = reachMap(from, N, open());
  if (memo && memo.size >= MAX_FIELDS) memo.clear();
  memo?.set(key, cost);
  return cost;
}
const ticks = (cost: number, kind: UnitKind): number => cost / STRAIGHT / STATS[kind].speed;

/** Milloin viimeinen matkustajista on ruudussa i. Infinity = joku ei pääse sinne. */
function walkers(r: Regions, map: Uint8Array, island: number, riders: readonly Rider[], memo?: Fields): (i: number) => number {
  const N = r.size;
  let tiles: Uint8Array | null = null;
  const open = (): Uint8Array => (tiles ??= openTiles(N, (i) => (r.island[i] === island ? standable(map[i]) || map[i] === T.UNKNOWN || map[i] === T.GATE : map[i] === T.ICE && r.shore[i] === island)));
  // Lähekkäin seisovat lasketaan yhtenä. Hajallaan olevalle ryhmälle etäisyyttä kasvatetaan, kunnes paikkoja on enintään MAX_SPOTS.
  let crowds: Rider[][] = [];
  for (let near = SAME_SPOT; near === SAME_SPOT || crowds.length > MAX_SPOTS; near *= 2) {
    crowds = [];
    for (const g of riders) {
      const mates = crowds.find((o) => dist(o[0], g) <= near && (o[0].delay ?? 0) === (g.delay ?? 0) || near > N);
      if (mates) mates.push(g); else crowds.push([g]);
    }
  }
  const spots = crowds.map((us) => ({ cost: fieldFrom(memo, `land${island}`, us[0], N, open), slow: Math.max(...us.map((g) => ticks(1, g.kind))), delay: Math.max(...us.map((g) => g.delay ?? 0)) })); // slow = hitain: askelta viidesosaruutua kohden
  return (i) => spots.reduce((worst, s) => Math.max(worst, s.cost[i] < 0 ? Infinity : s.cost[i] * s.slow + s.delay), 0);
}

/** Rannan kohta, josta laiva ja matkustajat ovat aikaisimmin purkupaikalla: molemmat lähtevät heti kohti rantaa, ja hitaampi
 *  ratkaisee, milloin sieltä päästään lähtemään. null = yhteistä rantaa ei löydy. */
function meetAshore(r: Regions, map: Uint8Array, island: number, c: Carrier, riders: readonly Rider[], drop: Vec, taken: readonly Vec[], memo?: Fields): { water: Vec; land: Vec } | null {
  const N = r.size, sea = seaAt(r, c);
  let tiles: Uint8Array | null = null;
  const open = (): Uint8Array => (tiles ??= openTiles(N, (i) => r.sea[i] === sea));
  const walk = walkers(r, map, island, riders, memo), sail = fieldFrom(memo, `sea${sea}`, c, N, open), haul = fieldFrom(memo, `sea${sea}`, drop, N, open);
  let best: { water: Vec; land: Vec } | null = null, bestT = Infinity;
  for (let i = 0; i < r.sea.length; i++) {
    if (r.sea[i] !== sea || sail[i] < 0 || haul[i] < 0) continue;
    const there = ticks(sail[i], c.kind) + (c.delay ?? 0), onward = ticks(haul[i], c.kind);
    if (there * EARLY + onward >= bestT) continue;
    const water = centre(i, N);
    for (const j of landsBeside(r, map, island, i)) {
      const t = Math.max(there, walk(j)) * EARLY + onward;
      if (t >= bestT || taken.some((o) => dist(o, water) < BERTH_GAP)) continue;
      best = { water, land: centre(j, N) }; bestT = t;
    }
  }
  return best;
}

/** Ilmakuljetuksen ja matkustajien kohtaamispaikka: maaruutu, josta ollaan aikaisimmin purkupaikalla. */
function meetInland(r: Regions, map: Uint8Array, island: number, c: Carrier, riders: readonly Rider[], drop: Vec, memo?: Fields): Vec | null {
  const N = r.size, walk = walkers(r, map, island, riders, memo), speed = STATS[c.kind].speed;
  let best: Vec | null = null, bestT = Infinity;
  for (let i = 0; i < r.island.length; i++) {
    if (r.island[i] !== island || !standable(map[i])) continue;
    const p = centre(i, N), there = dist(c, p) / speed + (c.delay ?? 0), onward = dist(p, drop) / speed;
    if (there * EARLY + onward >= bestT) continue;
    const t = Math.max(there, walk(i)) * EARLY + onward;
    if (t < bestT) { best = p; bestT = t; }
  }
  return best;
}

// Saman askeleen käskyt käyttävät samaa karttaa (Belief.planning), joten saaret lasketaan sille vain kerran.
const regionsCache = new WeakMap<Uint8Array, Regions>();

const needsFerry = (g: Rider): boolean => canBoard(g.kind) && !flies(g.kind) && !canRow(g.kind);
const regionsOf = (map: Uint8Array): Regions => {
  const r = regionsCache.get(map) ?? chartRegions(map);
  regionsCache.set(map, r);
  return r;
};

/**
 * Paikat, joista laivan merialue luetaan, lähin ensin ja yksi jokaiselta mereltä. Laiva voi olla tutkimattomassa ruudussa lähellä maata,
 * ja saarten laskenta pitää sellaista mahdollisena maana (REACH). Siksi yksi meri voi myös näkyä pelaajan kartalla monena irrallisena
 * vetenä. Laiva on silti vesillä, joten kelpaavat kaikki meret, joille pääsee vettä ja tutkimattomia ruutuja pitkin.
 */
function* watersOf(r: Regions, map: Uint8Array, c: Vec): Generator<Vec> {
  const N = r.size, x0 = Math.floor(c.x), y0 = Math.floor(c.y);
  if (!inMap(x0, y0, N)) return;
  const first = seaAt(r, c), start = idx(x0, y0, N);
  if (first !== 0) yield c; // tavallinen tapaus: loput haetaan vain, jos tältä mereltä ei pääse perille
  else if (map[start] !== T.UNKNOWN) return;
  const queue = new Int32Array(N * N), seen = new Uint8Array(N * N), found = new Set([0, first]);
  queue[0] = start; seen[start] = 1;
  for (let head = 0, tail = 1; head < tail; head++) {
    const i = queue[head], x = i % N, y = (i - x) / N;
    if (!found.has(r.sea[i])) { found.add(r.sea[i]); yield centre(i, N); }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = idx(x + dx, y + dy, N);
      if (!inMap(x + dx, y + dy, N) || seen[j] || (r.sea[j] === 0 && map[j] !== T.UNKNOWN)) continue;
      seen[j] = 1; queue[tail++] = j;
    }
  }
}

// Sama karttojen elinikä kuin saarilla (regionsCache): kaikki saman klikkauksen laivat kysyvät samoja rantoja.
const coastsCache = new WeakMap<Regions, Map<number, ReadonlySet<number>>>();
/** Merialueet, joilta pääsee saaren rantaan. Näin merta ei etsitä turhaan, kun rantaa ei tunneta (watersOf voi käydä läpi koko kartan). */
function coastsOf(r: Regions, map: Uint8Array, island: number): ReadonlySet<number> {
  const known = coastsCache.get(r) ?? new Map<number, ReadonlySet<number>>(), old = known.get(island);
  if (old) return old;
  const N = r.size, out = new Set<number>();
  for (let i = 0; i < r.island.length; i++) {
    if (r.island[i] !== island || !standable(map[i])) continue;
    const x = i % N;
    for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) if (j >= 0 && j < r.sea.length && r.sea[j] !== 0) out.add(r.sea[j]);
  }
  known.set(island, out); coastsCache.set(r, known);
  return out;
}

/** Uusi purkupaikka kuljetukselle, jonka kyydissä käskyn saajat jo ovat. null = kohteen rantaan ei pääse. */
export function ferryDrop(map: Uint8Array, target: Vec, c: Rider): Vec | null {
  const r = regionsOf(map), to = shoreAt(r, target);
  if (to === 0) return null;
  if (c.kind === 'airTransport') return landing(r, map, to, target);
  const coasts = coastsOf(r, map, to);
  if (coasts.size === 0) return null;
  for (const at of watersOf(r, map, c)) {
    if (!coasts.has(seaAt(r, at))) continue;
    const spot = beach(r, map, to, seaAt(r, at), target, []);
    if (spot) return spot.water;
  }
  return null;
}

/**
 * Lautat käskylle, jonka kohde on target. group = käskyn saajat, carriers = vapaat kuljetukset (valituksi tulleet ensin,
 * sitten lähin). Lauttaa tarvitsevat ne maajoukot, jotka ovat eri saarella kuin kohde. null = kukaan ei tarvitse lauttaa.
 */
export function planFerry(map: Uint8Array, target: Vec, group: readonly Rider[], carriers: readonly Carrier[], memo?: Fields): FerryPlan | null {
  if (!group.some(needsFerry)) return null;
  const r = regionsOf(map), to = shoreAt(r, target);
  if (to === 0) return null;
  const want = group.filter((g) => needsFerry(g) && shoreAt(r, g) !== 0 && shoreAt(r, g) !== to);
  if (want.length === 0) return null;
  let noShore = false;
  const trips: Trip[] = [], stranded: Rider[] = [], used = new Set<number>();
  for (const from of [...new Set(want.map((g) => shoreAt(r, g)))]) {
    let left = want.filter((g) => shoreAt(r, g) === from);
    const mid = middle(left), chosen = new Set(group.map((g) => g.id));
    const near = (a: Carrier, b: Carrier): number => Number(!!b.own) - Number(!!a.own) || Number(!!b.picked || chosen.has(b.id)) - Number(!!a.picked || chosen.has(a.id)) || dist(a, mid) - dist(b, mid) || a.id - b.id;
    const ships = carriers.filter((c) => c.kind === 'transportShip').sort(near), planes = carriers.filter((c) => c.kind === 'airTransport').sort(near);
    const berths: Vec[] = [], drops: Vec[] = [];
    const here = coastsOf(r, map, from), there = coastsOf(r, map, to), both = [...here].filter((sea) => there.has(sea));
    let blind = false;
    for (const c of [...ships, ...planes]) {
      if (left.length === 0) break;
      if (used.has(c.id)) continue;
      let room = (TRANSPORT_SLOTS[c.kind] ?? 0) - (c.load ?? 0);
      const riders: Rider[] = [];
      for (const g of left) if (cargoSize(g.kind) <= room) { riders.push(g); room -= cargoSize(g.kind); }
      if (riders.length === 0) continue;
      let trip: Trip;
      if (c.kind === 'airTransport') {
        const here = middle(riders), drop = landing(r, map, to, target);
        if (!drop) continue;
        const board = meetInland(r, map, from, c, riders, drop, memo) ?? vec(riders.slice().sort((a, b) => dist(a, here) - dist(b, here) || a.id - b.id)[0]);
        trip = { carrier: c, riders, pickup: board, board, drop, air: true };
      } else {
        let up: ReturnType<typeof beach> = null, down: ReturnType<typeof beach> = null, reach = false;
        for (const at of here.size > 0 ? watersOf(r, map, c) : []) { // meren pitää koskettaa sekä nouto- että kohderantaa
          const sea = seaAt(r, at);
          if (!here.has(sea)) continue;
          reach = true;
          if (both.length === 0) break;
          const shore = both.includes(sea) ? beach(r, map, from, sea, mid, berths) : null;
          down = shore && beach(r, map, to, sea, target, drops, shore.water);
          if (shore && down) { up = meetAshore(r, map, from, { ...c, x: at.x, y: at.y }, riders, down.water, berths, memo) ?? shore; break; }
        }
        if (reach && !down && drops.length === 0) blind = true; // laiva pääsisi noutoon, mutta kohteen rantaa ei tunneta
        if (!up || !down) continue;
        berths.push(up.water); drops.push(down.water);
        trip = { carrier: c, riders, pickup: up.water, board: up.land, drop: down.water, air: false };
      }
      used.add(c.id);
      left = left.filter((g) => !riders.includes(g));
      trips.push(trip);
    }
    if (left.length > 0 && blind) noShore = true;
    stranded.push(...left);
  }
  return { trips, stranded, noShore };
}

// ---- Simulaatio ----

/** Step.ferry, kun lautta ei tule: sen käsky katosi viejänsä mukana. */
export const NO_FERRY = -1;
/** Lautan käskyn viejä ei palannut ajoissa: matkustajat eivät jää rantaan odottamaan vaan jatkavat käskyään ilman lauttaa. */
export function giveUpFerry(w: World, owner: PlayerId, carrierId: number): void {
  const c = w.byId.get(carrierId);
  const lost = <S extends { kind: string; targetId: number; ferry?: number }>(s: S): S =>
    (s.kind === 'board' && s.targetId === carrierId && s.ferry !== undefined && !c?.received.has(s.ferry) ? { ...s, ferry: NO_FERRY } : s);
  for (const u of w.units) {
    if (u.dead || u.owner !== owner) continue;
    if (u.current) u.current = lost(u.current);
    if (u.queue.length > 0) u.queue = u.queue.map(lost);
  }
}

/** Onko lautan käsky omistajan tiedon mukaan yhä viejällään. Silloin matkustaja odottaa, vaikka kaukainen lautta olisi uponnut tai
 *  otettu hallintaan: muuten joukkojen lähtö rannasta paljastaisi sen omistajalle. */
export const ferryPending = (w: World, u: Unit, carrierId: number, seq: number): boolean =>
  seq !== NO_FERRY && !!w.players[u.owner]?.belief?.pending.some((p) => p.order.seq === seq && p.unitIds.includes(carrierId));

/** Odottaako lautan käsky kotonaan aamua kyyhkyn mukana (pigeons.ts). Omistaja tietää sen: kyyhky on hänen omassa rakennuksessaan. */
export const ferryWaitsDawn = (w: World, owner: PlayerId, seq: number): boolean =>
  w.units.some((p) => p.kind === 'pigeon' && p.owner === owner && !p.dead && p.courier !== null && p.courier.sentAt < 0 && p.courier.order.seq === seq);

/** Lautan tila matkustajan kannalta: wait = lautta ei ole vielä noutorannassa, open = odottaa siellä, gone = lähti tai lautta peruttiin. */
export type FerryCall = 'wait' | 'open' | 'gone';
export function ferryCall(c: Unit, seq: number): FerryCall {
  if (seq === NO_FERRY) return 'gone';
  if (c.current?.seq === seq && c.current.riders) return c.ferry?.seq === seq ? (c.ferry.left ? 'gone' : 'open') : 'wait';
  if (c.queue.some((s) => s.seq === seq) || !c.received.has(seq)) return 'wait'; // matkalla noutorantaan tai käsky on vielä tulossa
  return 'gone';
}

/**
 * Matkustaja on odottanut lauttaa määräaikaan (Step.ferryBy) asti, eikä lautta ole noutorannassa: viejä on voinut kadota, lautta
 * upota tai jäädä matkalle. Määräaika riippuu vain kuluneesta ajasta, joten luopuminen ei paljasta omistajalle kaukaisen lautan kohtaloa.
 */
export function ferryLate(w: World, u: Unit, c: Unit | undefined): boolean {
  const s = u.current!, lift = s.ferry;
  if (lift === undefined || lift === NO_FERRY || s.ferryBy === undefined || w.tick < s.ferryBy) return false;
  return !c || c.dead || c.owner !== u.owner || c.thrall !== null || !c.received.has(lift) || ferryCall(c, lift) === 'wait';
}
/** Matkustaja luopuu lautasta ja jatkaa käskyään ilman sitä. Omistaja kuulee siitä, kun joukko on yhteydessä. */
export function abandonFerry(w: World, u: Unit): void {
  u.current = { ...u.current!, ferry: NO_FERRY }; // vaihe voi olla yhteinen muiden kanssa
  w.news.push({ kind: 'ferryLate', owner: u.owner, what: null, at: vec(u), unitId: u.id });
}

/** Matkustaja kävelee lauttaa vastaan omalle paikalleen kohtaamispaikassa ja odottaa siinä. restUntil -1 = perillä. */
export function waitAshore(w: World, u: Unit): void {
  const s = u.current!, slot = s.slots.get(u.id) ?? s.dest;
  if (u.goal) { if (follow(w, u)) { halt(u); u.post = vec(u); u.restUntil = -1; } return; }
  // Jonon aiemman ylityksen käsky voi olla vielä viejällään: noutoranta on silloin toisella saarella. Joukko jää siihen, mistä viejä löytää sen.
  if (u.restUntil !== -1 && dist(u, slot) > 1 && (w.mapKind !== 'archipelago' || sameIsland(w.regions, u, slot))) { plan(w, u, slot); return; }
  u.restUntil = -1;
  holdPost(w, u);
}

/** Onko matkustaja yhä tulossa tämän lautan kyytiin: käsky on omistajan tiedon mukaan vielä matkalla, tai nousu tähän lauttaan
 *  on menossa tai jonossa. Käsky, jota ei enää viedä (viejä palasi ilman sitä tai se korvattiin), ei tuo ketään. */
function coming(w: World, p: Unit, c: Unit, seq: number, riderSeq: number): boolean {
  if (!p.received.has(riderSeq)) return ferryPending(w, p, p.id, riderSeq);
  const mine = (s: { kind: string; targetId: number; ferry?: number } | null): boolean => !!s && s.kind === 'board' && s.targetId === c.id && s.ferry === seq;
  return mine(p.current) || p.queue.some(mine);
}

/** Lautan matkan (Step.riders) matkustajat: montako on kyydissä ja montako on vielä tulossa. Toisen laivan kyydissä oleva on tulossa,
 *  jos nousu tähän lauttaan on hänen jonossaan: jonon edellinen matka voi olla kesken eri laivalla. */
function crowd(w: World, c: Unit, s: Step): { aboard: number; waiting: number } {
  const f = s.riders!;
  let aboard = 0, waiting = 0;
  for (const id of f.ids) {
    const p = w.byId.get(id);
    if (!p || p.dead) continue;
    if (p.aboard === c.id) aboard++;
    else if (coming(w, p, c, s.seq, f.joined?.find((o) => o.id === id)?.seq ?? f.seq)) waiting++;
  }
  return { aboard, waiting };
}

/** Poistaa tyhjän lautan jonosta ne matkat, joille kukaan ei ole enää tulossa (Shift-jono, jonka joukot saivat muun käskyn). Joukko, jolle
 *  käsky on vasta matkalla, on yhä tulossa: yhteyden ulkopuolinen matka perutaan vasta, kun viejä on tavoittanut sen. */
function dropTrips(w: World, c: Unit): void {
  const gone = new Set(c.queue.filter((s) => { if (!s.riders) return false; const n = crowd(w, c, s); return n.aboard + n.waiting === 0; }).map((s) => s.seq));
  if (gone.size > 0) c.queue = c.queue.filter((s) => !gone.has(s.seq));
}

/**
 * Lautta on noutorannassa (nykyinen vaihe on lautan purku). true = vaihe on hoidettu tältä askeleelta: lautta odottaa, tai
 * kukaan ei tullut kyytiin, jolloin purku ohitetaan. Jos kukaan ei ole enää tulossakaan, omistaja kuulee siitä ja lautta palaa
 * lähtöpaikkaansa (Step.riders.back), ellei sillä ole jonossa muuta. false = lähdetään purkamaan.
 */
export function ferryHold(w: World, c: Unit): boolean {
  const s = c.current!, f = s.riders!;
  let st = c.ferry;
  if (!st || st.seq !== s.seq) {
    st = c.ferry = { seq: s.seq, until: w.tick + FERRY_WAIT, aboard: 0, left: false };
    halt(c);
    c.post = vec(c);
  }
  if (st.left) return false;
  const { aboard, waiting } = crowd(w, c, s);
  if (aboard > st.aboard) { st.aboard = aboard; st.until = w.tick + FERRY_WAIT; }
  // Tyhjä lautta ei lähde FERRY_WAITin jälkeen, jos joku on yhä tulossa: se lähtisi ilman ketään, ja rantaan ehtivät jäisivät
  // ilman kyytiä. st.until on tyhjällä lautalla yhä saapumisesta laskettu, joten yläraja on EMPTY_WAIT saapumisesta.
  const empty = aboard === 0 && c.cargo.length === 0;
  if (waiting > 0 && (w.tick < st.until || w.tick < (f.hold ?? 0) || (empty && w.tick < st.until - FERRY_WAIT + EMPTY_WAIT))) { holdPost(w, c); return true; }
  st.left = true;
  if (!empty) return false; // kyydissä voi olla myös edellisen käskyn aikana nousseita
  halt(c);
  c.active = null;
  c.stepDone = true;
  // Paluu ja uutinen vain, kun kukaan ei ole enää tulossa. Ylärajaan asti odotettu lautta jää rantaan: tulijat ovat yhä matkalla.
  if (c.thrall === null && waiting === 0) {
    w.news.push({ kind: 'ferryEmpty', owner: c.owner, what: null, at: vec(c), unitId: c.id });
    dropTrips(w, c);
    if (f.back && c.queue.length === 0) c.queue.unshift(f.back); // pelaajan uusi käsky korvaa paluun kuten minkä tahansa vaiheen
  }
  return true;
}

/** Minne joukon luo mennään, kun sitä seurataan: sen paikka. Kyydissä tai omaa lauttaansa odottavalla se on sen seuraavan käskyn kohde.
 *  null = se on kyydissä, eikä kohdetta ole. */
export function headingOf(at: Vec, aboard: boolean, legs: readonly (Step | null)[]): Vec | null {
  if (!aboard && !(legs[0]?.kind === 'board' && legs[0].ferry !== undefined)) return at;
  return legs.find((s) => s && s.kind !== 'board')?.dest ?? (aboard ? null : at);
}
export const leaderPlace = (l: Unit): Vec | null => headingOf(l, l.aboard !== 0, [l.current, ...l.queue]);

/** Lautan matkustajat seuraavat joukkoa (Step.escort), ja se on vaihtanut saarta purkupaikan valinnan jälkeen: puretaan sen luona. */
export function chaseLeader(w: World, c: Unit): void {
  const s = c.current!, e = s.escort!;
  if ((w.tick + c.id) % TPS !== 0) return;
  const l = w.byId.get(e.id), at = l && !l.dead && l.team === c.team ? leaderPlace(l) : null, r = w.regions, to = at ? shoreAt(r, at) : 0;
  if (!at || to === 0 || sameIsland(r, at, e.at)) return;
  const sea = seaAt(r, c), drop = c.kind === 'airTransport' ? landing(r, w.ground[c.team], to, at) : sea ? beach(r, w.ground[c.team], to, sea, at, [])?.water : null;
  if (!drop) return;
  c.current = { ...s, points: [drop], dest: drop, slots: new Map([[c.id, drop]]), escort: { id: e.id, at: vec(at) } }; // vaihe voi olla yhteinen muiden kanssa
  if (c.active) { halt(c); c.active = { ...c.active, points: [vec(drop)], leg: 0, center: vec(drop), dest: vec(drop) }; }
}

/** Jonon aiempi matka on vielä viejällään: lautta odottaa paikallaan, josta viejä löytää sen, eikä lähde tyhjänä seuraavan matkan noutorantaan. */
export function awaitsEarlier(w: World, c: Unit): boolean {
  const s = c.current!;
  if (s.after === undefined || c.received.has(s.after) || (s.afterBy !== undefined && w.tick >= s.afterBy)) return false;
  if (s.afterBy === undefined) {
    c.current = { ...s, afterBy: w.tick + EMPTY_WAIT };
    halt(c);
    c.post = vec(c);
  }
  holdPost(w, c);
  return true;
}

/** Lautan oma paluu lähtöpaikkaansa tyhjäksi jäätyään (belief.ts, sendFerry): sen ajan lautta on vapaa uuteen kutsuun. */
export const returning = (s: { kind: string; id: string } | null | undefined): boolean => !!s && s.kind === 'move' && s.id.endsWith('.back');

/** Autolautan tehtävä näkymää varten: odottaa kyytiläisiä noutorannassa tai sukkuloi työläisille. */
export const dutyOf = (u: Unit): FerryDuty | null =>
  (u.current?.riders && u.ferry?.seq === u.current.seq && !u.ferry.left ? 'riders'
    : u.shuttle ? (u.shuttle.leg === 'unload' ? 'unload' : 'shuttle')
    : u.loads?.unload && !u.current && !u.active ? 'unload' : null);

// ---- Sukkulointi ----
// Keräämään toiselle saarelle viedyt työläiset eivät pääse kotisaaren varastoon. Jos saarella ei ole omaa päärakennusta (puulle
// kelpaa myös saha), lautta jää purkurantaan työläisten sukkulaksi: täysi työläinen kävelee rantaan ja luovuttaa kuormansa lautan
// ruumaan (Unit.loads). Kun jokainen on tuonut kuorman tai viimeisestä luovutuksesta on kulunut SHUTTLE_WAIT, lautta vie kuormat
// kotisaaren rantaan lähimmän varaston kohdalle, purkaa ne pelaajalle ja palaa laituriin. Tyhjänä se ei lähde. Työläiset, joiden
// kuorma valmistuu lautan ollessa matkalla, odottavat rannassa.
// Sukkulointi päättyy, kun pelaaja antaa lautalle käskyn (orders.ts), kun kukaan ei enää tarvitse sitä (työläiset saivat muun käskyn,
// kaatuivat tai saarelle valmistui oma varasto) tai kun lautta tuhoutuu. Ruumaan jääneet kuormat puretaan, kun kuljetus seuraavan
// kerran pysähtyy varastosaaren rantaan (unloadHold). Purku vie aikaa: kuormat kirjataan vasta, kun työläinen olisi kävellyt
// rannasta varastoon. Pelaajan käsky keskeyttää purun (orders.ts), ja se alkaa alusta, kun kuljetus taas pysähtyy rantaan.

/** Näin kauan lautta odottaa laiturissa viimeisen luovutuksen jälkeen, ennen kuin se vie vajaan ruuman kotiin. */
export const SHUTTLE_WAIT = 15 * TPS;
const UNLOAD_NEAR = 4;    // näin läheltä varastosaaren maata kuljetus purkaa ruumansa
const CHECK_EVERY = 10;   // näin usein sukkulan työläisten tilanne tarkistetaan
const DOCK_SLIP = 2;      // näin kauas laiturista joutunut sukkula palaa sinne ennen kuin ottaa kuormia vastaan

const takes = (b: Building, what: Gather['kind']): boolean => takesLoad(b, what) && b.hp > 0;

/** Pelaajan lähin kuorman vastaanottava rakennus samalla saarella kuin at. Muualla kuin Saaristossa sama kuin nearestDrop. */
export function islandDrop(w: World, owner: PlayerId, at: Vec, what: Gather['kind']): Building | null {
  if (w.mapKind !== 'archipelago') return nearestDrop(w, owner, at, what);
  return nearestBuilding(w, at, (b) => b.owner === owner && takes(b, what) && sameIsland(w.regions, at, centreOf(b)));
}

/** Ovatko paikat pelaajan kartan mukaan samalla saarella (tai sen rannassa). */
export function sameShore(map: Uint8Array, a: Vec, b: Vec): boolean {
  const r = regionsOf(map), isle = shoreAt(r, a);
  return isle !== 0 && isle === shoreAt(r, b);
}

/** Rannan ruutu, johon lautta laskee joukot paikasta drop: kohdesaaren viereinen ruutu. */
export function landingAt(map: Uint8Array, drop: Vec, to: Vec): Vec {
  const N = mapSizeOf(map), gap = (p: Vec): number => dist(p, to), beside = [[0, -1], [-1, 0], [1, 0], [0, 1]].map(([dx, dy]) => ({ x: drop.x + dx!, y: drop.y + dy! }));
  return beside.filter((p) => p.x > 0 && p.y > 0 && p.x < N && p.y < N && sameShore(map, p, to)).sort((a, b) => gap(a) - gap(b))[0] ?? drop;
}

/** Saako kantava työläinen kuormansa perille omalta saareltaan pelaajan kartan map mukaan: varastoon tai sukkulalle (u = työläinen, jos siihen on yhteys). */
export function dropsHere(w: World, map: Uint8Array, u: Unit | undefined, owner: PlayerId, at: Vec, what: Gather['kind']): boolean {
  const r = regionsOf(map), isle = shoreAt(r, at);
  return w.buildings.some((b) => b.owner === owner && takes(b, what) && shoreAt(r, centreOf(b)) === isle) || (!!u && shuttleOf(w, u) !== null);
}

/** Mitä työläinen kerää tai on menossa keräämään: keruu voi olla vasta jonossa (siirto ensin) tai alue, josta puuta ei ole
 *  vielä valittu. undefined = ei kerää. Tuntematon laji on kultaa: sille kelpaa vain päärakennus. */
function gatherAhead(p: Unit): Gather['kind'] | undefined {
  if (p.gather) return p.carrying ?? p.gather.kind;
  const step = p.current?.kind === 'gather' ? p.current : p.queue.find((s) => s.kind === 'gather');
  if (!step && p.area?.kind !== 'gather') return undefined;
  return p.carrying ?? step?.gather?.kind ?? 'gold';
}

/** Tarvitseeko työläinen sukkulaa: se kerää tai on menossa keräämään saarella, jolla ei ole sen kuormalle varastoa. */
function needsShuttle(w: World, p: Unit): boolean {
  if (w.mapKind !== 'archipelago' || p.kind !== 'worker') return false;
  const what = gatherAhead(p);
  return what !== undefined && !islandDrop(w, p.owner, p, what);
}

/** Lautta, joka sukkuloi tämän työläisen kuormia. null = ei mikään. */
export function shuttleOf(w: World, u: Unit): Unit | null {
  for (const c of w.units) if (c.shuttle && !c.dead && c.owner === u.owner && c.thrall === null && c.shuttle.workers.includes(u.id)) return c;
  return null;
}

/** Autolautta purki keräämään lähteneet työläiset saarelle, jolla ei ole varastoa: lautta jää niiden sukkulaksi. */
export function startShuttle(w: World, c: Unit, landed: readonly Unit[]): void {
  // Pelaajan lautalle jonoon antama käsky menee sukkuloinnin edelle. Lautan oman käskyn toistovaiheet (toisto päällä) eivät:
  // ne veisivät sukkulan takaisin noutorantaan.
  const seq = c.current?.seq;
  if (c.queue.some((s) => s.seq !== seq)) return;
  const workers = landed.filter((p) => !p.dead && p.aboard === 0 && needsShuttle(w, p));
  if (workers.length === 0) return;
  c.queue = [];
  const board = vec(workers.slice().sort((a, b) => dist(a, c) - dist(b, c) || a.id - b.id)[0]);
  c.shuttle = { workers: workers.map((p) => p.id), dock: vec(c), board: c.kind === 'airTransport' ? vec(c) : board, home: null, leg: 'dock', lastAt: w.tick, handed: 0 };
  halt(c);
  c.post = vec(c);
}

/** Kuljetus liikkuu kohti pistettä. true = perillä tai lähemmäs ei pääse. */
function travel(w: World, c: Unit, to: Vec): boolean {
  if (c.goal) {
    if (!follow(w, c)) return false;
    halt(c);
    c.post = vec(c);
    return true;
  }
  if (dist(c, to) <= 1) { c.post = vec(c); return true; }
  plan(w, c, to);
  return false;
}

/** Purkupaikka kotisaarella: lähimmän ruuman kuormat vastaanottavan rakennuksen saaren ranta sen kohdalla. null = ei mitään. */
function homeBerth(w: World, c: Unit): Vec | null {
  const l = c.loads!, what: Gather['kind'] = l.gold > 0 ? 'gold' : 'wood', r = w.regions, map = w.ground[c.team];
  const drops = w.buildings.filter((b) => b.owner === c.owner && takes(b, what))
    .sort((a, b) => dist(c, centreOf(a)) - dist(c, centreOf(b)) || a.id - b.id);
  const sea = seaAt(r, c);
  for (const b of drops) {
    const island = shoreAt(r, centreOf(b));
    if (island === 0) continue;
    const spot = c.kind === 'airTransport' ? landing(r, map, island, centreOf(b)) : sea ? beach(r, map, island, sea, centreOf(b), [])?.water ?? null : null;
    if (spot) return spot;
  }
  return null;
}

/** Kuinka monta tikkiä työläiseltä kuluisi kävelyyn rannasta (kuljetuksen kohdalta) rakennukseen b: maareitin pituus todellisella
 *  maastolla jaettuna työläisen nopeudella. Kävely tapahtuu pelaajan omalla saarella, joten simulaatio saa käyttää oikeaa maastoa. */
function walkTicks(w: World, c: Unit, b: Building): number {
  const N = w.mapSize, path = findPath(w.ground[c.team], c, centreOf(b), 'walk');
  let len = 0, at: Vec = c;
  for (const t of path) { const p = { x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 }; len += dist(at, p); at = p; }
  if (path.length === 0) len = rectDist(c, b); // reittiä ei löytynyt (tai ollaan jo vieressä): suora matka
  return Math.ceil(len / STATS.worker.speed);
}

/** Kuormalajien purkuajat tässä paikassa: tikkiä purun alusta, kunnes laji kirjataan (kävely lähimpään sen vastaanottavaan omaan
 *  rakennukseen enintään UNLOAD_NEAR ruudun päässä olevalla saarella). null = lajia ei voi purkaa tässä. */
function unloadTimes(w: World, c: Unit): Record<Gather['kind'], number | null> {
  const r = w.regions, N = w.mapSize, cx = Math.floor(c.x), cy = Math.floor(c.y), isles = new Set<number>();
  for (let y = cy - UNLOAD_NEAR; y <= cy + UNLOAD_NEAR; y++) for (let x = cx - UNLOAD_NEAR; x <= cx + UNLOAD_NEAR; x++) {
    if (inMap(x, y, N) && r.island[idx(x, y, N)] !== 0) isles.add(r.island[idx(x, y, N)]);
  }
  const l = c.loads!, near = new Map<number, number>(); // rakennus -> kävelyaika, ettei samaa reittiä haeta kahdesti
  const time = (what: Gather['kind']): number | null => {
    if (l[what] <= 0 || isles.size === 0) return null;
    const b = nearestBuilding(w, c, (b) => b.owner === c.owner && takes(b, what) && isles.has(shoreAt(r, centreOf(b))));
    if (!b) return null;
    if (!near.has(b.id)) near.set(b.id, walkTicks(w, c, b));
    return near.get(b.id)!;
  };
  return { gold: time('gold'), wood: time('wood') };
}

/** Kuljetus purkaa ruumansa pelaajalle, jos se on sellaisen saaren rannassa, jolla on kuormat vastaanottava oma rakennus. Purku ei
 *  ole välitön: kukin kuormalaji kirjataan tuloiksi vasta, kun purun alusta on kulunut aika, jonka työläinen tarvitsisi kävelläkseen
 *  rannasta lähimpään sen vastaanottavaan rakennukseen. Näin sukkula ei kuljeta kultaa nopeammin kuin kantava työläinen.
 *  Tilanne arvioidaan uudelleen määräaikana: jos lähin rakennus tuhoutui, määräaika siirtyy seuraavaan (purun alusta laskien), ja
 *  jos sellaista ei enää ole, kuormat jäävät ruumaan. Siirtynyt kuljetus aloittaa purun alusta.
 *  true = purku on kesken (kuljetus odottaa rannassa), false = tässä ei ole (enää) purettavaa. */
export function unloadHold(w: World, c: Unit): boolean {
  const l = c.loads;
  if (!l) return false;
  const u = l.unload;
  if (u && dist(u.at, c) <= 1 && w.tick < u.until) return true;
  if (u && dist(u.at, c) > 1) delete l.unload;
  const times = unloadTimes(w, c);
  if (times.gold === null && times.wood === null) { delete l.unload; return false; }
  const since = l.unload?.since ?? w.tick, p = w.players[c.owner];
  let until = -1;
  for (const what of ['gold', 'wood'] as const) {
    const t = times[what];
    if (t === null) continue;
    if (since + t <= w.tick) { p[what] += l[what]; l[what] = 0; } else until = Math.max(until, since + t);
  }
  if (until >= 0) { l.unload = { since, until, at: vec(c) }; return true; }
  delete l.unload;
  if (l.gold + l.wood === 0) c.loads = null;
  return false;
}

/** Sukkuloivan lautan askel, kun sillä ei ole käskyä. */
export function shuttleStep(w: World, c: Unit): void {
  const s = c.shuttle!;
  if ((w.tick + c.id) % CHECK_EVERY === 0) {
    s.workers = s.workers.filter((id) => {
      const p = w.byId.get(id);
      return !!p && !p.dead && p.owner === c.owner && p.thrall === null && p.aboard === 0 && sameIsland(w.regions, p, s.board) && needsShuttle(w, p);
    });
  }
  const loaded = !!c.loads && c.loads.gold + c.loads.wood > 0;
  if (s.workers.length === 0 && !loaded) { c.shuttle = null; halt(c); c.post = vec(c); return; } // kukaan ei enää tarvitse sitä
  if (s.leg === 'toDock') {
    if (!travel(w, c, s.dock)) return;
    if (dist(c, s.dock) > DOCK_SLIP) s.dock = vec(c); // lähemmäs ei pääse: laituri on tässä
    s.leg = 'dock'; s.lastAt = w.tick;
    return;
  }
  if (s.leg === 'home') {
    if (!travel(w, c, s.home!)) return;
    s.leg = 'unload'; // purku alkaa tällä askeleella (unloadHold)
  }
  if (s.leg === 'unload') {
    holdPost(w, c);
    if (unloadHold(w, c)) return; // kuormat ovat vielä matkalla varastoon
    s.home = null;
    s.leg = 'toDock'; // purettu, tai varasto tuhoutui purun aikana: kuormat jäävät ruumaan, ja ne viedään uuteen varastoon myöhemmin
    if (s.workers.length === 0) { c.shuttle = null; c.post = vec(c); }
    return;
  }
  // Laiturista pois joutunut sukkula (asetuksen muutos, työntö) palaa sinne: muuten työläiset kantaisivat kuormia tyhjään rantaan.
  if (dist(c, s.dock) > DOCK_SLIP) { s.leg = 'toDock'; return; }
  holdPost(w, c);
  if (!loaded || (s.workers.length > 0 && s.handed < s.workers.length && w.tick - s.lastAt < SHUTTLE_WAIT)) return;
  const home = homeBerth(w, c);
  if (!home) { s.lastAt = w.tick; return; } // varastoa ei ole: odotetaan, että sellainen valmistuu
  s.home = home; s.leg = 'home'; s.handed = 0;
  halt(c);
}

/** Paikka, johon sukkulan työläinen kävelee luovuttamaan kuormansa tai odottamaan lauttaa. */
export const shuttleBoard = (c: Unit): Vec => c.shuttle!.board;
/** Onko sukkula laiturissa vastaanottamassa kuormia. */
export const shuttleDocked = (c: Unit): boolean => c.shuttle?.leg === 'dock';
/** Työläinen luovuttaa kuorman sukkulan ruumaan. */
export function handLoad(w: World, c: Unit, what: Gather['kind'], amount: number): void {
  const l = c.loads ??= { gold: 0, wood: 0 };
  l[what] += amount;
  delete l.unload; // laiturissa ei pureta: purku alkaa alusta kotisaaren rannassa
  c.shuttle!.handed++;
  c.shuttle!.lastAt = w.tick;
}
