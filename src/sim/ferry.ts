// Autolautta: pelaajan käsky toisen saaren kohteeseen (liiku, hyökkää, rakenna, kerää). Vapaa kuljetuslaiva hakee
// maajoukot niiden saaren rannasta, odottaa kaikki kyytiin ja vie ne kohdesaaren rantaan, josta joukot jatkavat käskyä.
// Toimii kuten viestinviejä ja kuningas: lautta ja matkustajat saavat kumpikin oman käskynsä (kaukaisille lähetin kautta).
// - matkustajan käsky: board (Step.ferry = lautan käskyn numero) + alkuperäiset vaiheet. Ennen kuin lautta on noutorannassa,
//   matkustaja kävelee omalle paikalleen rantaan ja odottaa.
// - lautan käsky: move noutorantaan + unload (Step.riders) kohderantaan. Purkumatka alkaa, kun kaikki ovat kyydissä eikä
//   kukaan ole enää tulossa, tai kun viimeisestä noususta (tai saapumisesta) on kulunut FERRY_WAIT. Purun jälkeen lautta jää rantaan.
// - lautan uusi käsky perii lautan: matkustajat jatkavat alkuperäistä käskyään kuten ilman lauttaa (kävelevät rantaan).
//   Matkustajan uusi käsky perii vain sen osuuden: lautta ei odota sitä.
// - saman ryhmän uusi käsky käyttää ryhmän omaa lauttaa: noutoa odottava lautta saa uuden kohteen, ja jo lähtenyt vie
//   kyydissä olevat uuteen kohteeseen (Redirect). Tiedustelija soutaa itse, joten se ei tarvitse lauttaa.
// - vapaa = oma, ei käskyä, ei lastia. Laivat ensin (meri on niiden työtä ja niihin mahtuu yhtä paljon), lähin ensin;
//   ilmakuljetus on varalla, kun sopivaa laivaa ei ole. Ryhmälle, joka ei mahdu yhteen, otetaan useampi.
// - vain pelaajan käsky (CommandSpec.ferry) ja vain Saaristossa. Tekoälyllä on omat kuljetuksensa (ai/naval.ts, ai/air.ts).
// - saaret lasketaan pelaajan kartasta: kaukana tunnetusta maasta oleva tuntematon on vettä (kuten ai/isles.ts).
import { TRANSPORT_SLOTS, canBoard, canRow, cargoSize } from './data';
import { follow, halt, holdPost, plan } from './movement';
import { computeRegions, shoreAt, seaAt, isSea, type Regions } from './regions';
import { T, TPS, idx, inMap, mapSizeOf, type PlayerId, type UnitKind, type Vec } from './types';
import { flies } from './units';
import { dist, vec, type Unit, type World } from './world';

/** Näin kauan lautta odottaa noutorannassa saapumisen tai viimeisen nousun jälkeen. */
export const FERRY_WAIT = 20 * TPS;
const REACH = 3;          // näin kaukana (Chebyshev) tunnetusta maasta oleva tuntematon lasketaan vielä maaksi
const BERTH_GAP = 4;      // saman ryhmän lautat pysähtyvät vähintään näin kauas toisistaan

/** Lautan valinnassa tarvittavat tiedot joukosta (pelaajan tieto, Ghost). */
export interface Rider { id: number; kind: UnitKind; x: number; y: number }
/** Lautaksi kelpaava kuljetus. load = kyydissä jo olevien paikat (vain ryhmän omalla lautalla), own = palvelee jo tätä ryhmää. */
export interface Carrier extends Rider { load?: number; own?: boolean }

/** Yksi lautta: carrier hakee riders noutopaikasta pickup (kuljetuksen paikka) ja purkaa ne drop-kohdassa.
 *  board = mihin matkustajat kävelevät odottamaan, air = ilmakuljetus (matkustajat odottavat paikallaan). */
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

/** Rannan kohta saarella island merialueen sea puolella lähinnä pistettä near: water = laivan paikka, land = sen viereinen maaruutu.
 *  taken = saman ryhmän muiden lauttojen paikat, joista pysytään erossa. null = rantaa ei ole. */
function beach(r: Regions, map: Uint8Array, island: number, sea: number, near: Vec, taken: readonly Vec[]): { water: Vec; land: Vec } | null {
  const N = r.size;
  let best: { water: Vec; land: Vec } | null = null, bestD = Infinity;
  for (let i = 0; i < r.sea.length; i++) {
    if (r.sea[i] !== sea) continue;
    const water = centre(i, N), d = dist(water, near);
    if (d >= bestD || taken.some((t) => dist(t, water) < BERTH_GAP)) continue;
    const x = i % N;
    for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) {
      if (j < 0 || j >= r.island.length || r.island[j] !== island || !standable(map[j])) continue;
      best = { water, land: centre(j, N) }; bestD = d;
      break;
    }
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

// Saman askeleen käskyt käyttävät samaa karttaa (Belief.planning), joten saaret lasketaan sille vain kerran.
const regionsCache = new WeakMap<Uint8Array, Regions>();

const needsFerry = (g: Rider): boolean => canBoard(g.kind) && !flies(g.kind) && !canRow(g.kind);
const regionsOf = (map: Uint8Array): Regions => {
  const r = regionsCache.get(map) ?? chartRegions(map);
  regionsCache.set(map, r);
  return r;
};

/** Uusi purkupaikka kuljetukselle, jonka kyydissä käskyn saajat jo ovat. null = kohteen rantaan ei pääse. */
export function ferryDrop(map: Uint8Array, target: Vec, c: Rider): Vec | null {
  const r = regionsOf(map), to = shoreAt(r, target);
  if (to === 0) return null;
  if (c.kind === 'airTransport') return landing(r, map, to, target);
  const sea = seaAt(r, c);
  return sea ? beach(r, map, to, sea, target, [])?.water ?? null : null;
}

/**
 * Lautat käskylle, jonka kohde on target. group = käskyn saajat, carriers = vapaat kuljetukset (valituksi tulleet ensin,
 * sitten lähin). Lauttaa tarvitsevat ne maajoukot, jotka ovat eri saarella kuin kohde. null = kukaan ei tarvitse lauttaa.
 */
export function planFerry(map: Uint8Array, target: Vec, group: readonly Rider[], carriers: readonly Carrier[]): FerryPlan | null {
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
    const near = (a: Carrier, b: Carrier): number => Number(!!b.own) - Number(!!a.own) || Number(chosen.has(b.id)) - Number(chosen.has(a.id)) || dist(a, mid) - dist(b, mid) || a.id - b.id;
    const ships = carriers.filter((c) => c.kind === 'transportShip').sort(near), planes = carriers.filter((c) => c.kind === 'airTransport').sort(near);
    const berths: Vec[] = [], drops: Vec[] = [];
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
        const board = vec(riders.slice().sort((a, b) => dist(a, here) - dist(b, here) || a.id - b.id)[0]);
        trip = { carrier: c, riders, pickup: board, board, drop, air: true };
      } else {
        const sea = seaAt(r, c), up = sea ? beach(r, map, from, sea, mid, berths) : null, down = up ? beach(r, map, to, sea, target, drops) : null;
        if (up && !down && drops.length === 0) blind = true;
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
const NO_FERRY = -1;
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

/** Lautan tila matkustajan kannalta: wait = lautta ei ole vielä noutorannassa, open = odottaa siellä, gone = lähti tai lautta peruttiin. */
export type FerryCall = 'wait' | 'open' | 'gone';
export function ferryCall(c: Unit, seq: number): FerryCall {
  if (seq === NO_FERRY) return 'gone';
  if (c.current?.seq === seq && c.current.riders) return c.ferry?.seq === seq ? (c.ferry.left ? 'gone' : 'open') : 'wait';
  if (c.queue.some((s) => s.seq === seq) || !c.received.has(seq)) return 'wait'; // matkalla noutorantaan tai käsky on vielä tulossa
  return 'gone';
}

/** Matkustaja odottaa lauttaa omalla paikallaan rannassa (ilmakuljetusta paikallaan). restUntil -1 = perillä. */
export function waitAshore(w: World, u: Unit): void {
  const s = u.current!, slot = s.slots.get(u.id) ?? s.dest;
  if (u.goal) { if (follow(w, u)) { halt(u); u.post = vec(u); u.restUntil = -1; } return; }
  if (u.restUntil !== -1 && dist(u, slot) > 1) { plan(w, u, slot); return; }
  u.restUntil = -1;
  holdPost(w, u);
}

/** Onko matkustaja yhä tulossa tämän lautan kyytiin: käsky on vielä matkalla, tai nousu tähän lauttaan on menossa tai jonossa. */
function coming(p: Unit, c: Unit, seq: number, riderSeq: number): boolean {
  if (!p.received.has(riderSeq)) return true;
  const mine = (s: { kind: string; targetId: number; ferry?: number } | null): boolean => !!s && s.kind === 'board' && s.targetId === c.id && s.ferry === seq;
  return mine(p.current) || p.queue.some(mine);
}

/**
 * Lautta on noutorannassa (nykyinen vaihe on lautan purku). true = vaihe on hoidettu tältä askeleelta: lautta odottaa, tai
 * kukaan ei tullut kyytiin, jolloin purku ohitetaan ja lautta jää paikalleen. false = lähdetään purkamaan.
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
  let aboard = 0, waiting = 0;
  for (const id of f.ids) {
    const p = w.byId.get(id);
    if (!p || p.dead) continue;
    if (p.aboard === c.id) aboard++;
    else if (p.aboard === 0 && coming(p, c, s.seq, f.seq)) waiting++;
  }
  if (aboard > st.aboard) { st.aboard = aboard; st.until = w.tick + FERRY_WAIT; }
  if (waiting > 0 && w.tick < st.until) { holdPost(w, c); return true; }
  st.left = true;
  if (aboard > 0 || c.cargo.length > 0) return false; // kyydissä voi olla myös edellisen käskyn aikana nousseita
  halt(c);
  c.active = null;
  c.stepDone = true;
  return true;
}
