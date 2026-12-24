// Kuljetukset: joukkojen lastaus, kyydissä olo, purku ja tuho. Yhteinen kaikille kuljetuksille (ilmakuljetus ja
// kuljetuslaiva). Missä lastata ja purkaa saa, on kuljetuskohtainen sääntö (CarrierPolicy).
//
// Kyydissä oleva joukko (Unit.aboard = kuljetuksen id) pysyy maailmassa ja pelaajan joukoissa, mutta:
// - se ei liiku, taistele, tee töitä eikä loitsi. Sen paikka on aina kuljetuksen paikka.
// - siihen ei osu mikään ase (kerros 'carried'), eikä vihollinen näe sitä (noticeable = false). Näkyvissä on vain kuljetus.
// - se ottaa käskyjä vastaan kuten ennenkin (lähellä komentajaa heti, kaukana lähetin kautta), mutta käsky jää odottamaan
//   ja alkaa vasta purun jälkeen. Kyytiin noustessa nykyinen työ ja käsky päättyvät; Shiftillä jonoon lisätyt vaiheet jäävät.
// - kyydissä oleva kuningas tai komentaja tuo kuljetuksen ympärille saman käskyalueen kuin maalla, koska hän on sen kohdalla.
// - se paranee itsestään kuten muutkin, mutta sitä ei voi korjata, parantaa loitsulla eikä ottaa hallintaan.
// - jos kuljetus tuhoutuu, kaikki kyydissä kuolevat. Kuninkaan kuolema ratkaisee ottelun kuten aina. Poikkeus: maan yllä
//   putoavan ilmakuljetuksen kyydissä olevat menettävät CRASH.damage enimmäiskunnostaan. Henkiin jääneet sirotellaan
//   hylyn ympärille ja ovat tainnutettuina CRASH.stunSeconds.
// - kuljetusta, jossa on joukkoja, ei voi ottaa hallintaan.
// - kyydissä oleva näkee kuljetuksen kohdalta kuten maassa (scoutin piirros jatkuu), ja omistaja näkee sen omissa joukoissaan
//   (OwnView.aboard; kuljetuksella OwnView.cargo). Liittolaiset ja katsojat näkevät vain kuljetuksen.
// - lähetti tuo käskyn kuljetuksen kohdalle; kyydissä oleva komentaja ei kävele lähettiä vastaan vaan odottaa kyydissä.
// - ryhmävalinnat säilyvät. Muodostelma ei säily: purku laskee joukot lähimpiin vapaisiin ruutuihin kuljetuksen ympärille.
// - lähetti ja lentävät eivät nouse kyytiin, eikä hallittu (mind control) joukko nouse tai pura isännälleen.
import { TRANSPORT_SLOTS, canBoard, cargoSize, isCarrier } from './data';
import { iceRisky } from './climate';
import { abandonFerry, ferryCall, ferryLate, ferryPending, ferryWaitsDawn, leaderPlace, waitAshore } from './ferry';
import { follow, halt, lookAround, plan, regionsOf } from './movement';
import { unaware } from './follow';
import { drop, nextStep, receiveOrder } from './orders';
import { slotsAround, walkable } from './path';
import { sameIsland } from './regions';
import { T, TPS, inMap, idx, type UnitKind, type Vec } from './types';
import { stunAtLeast } from './shield';
import { dist, holdOf, maxHpOf, vec, type Step, type Unit, type World } from './world';

/** Näin läheltä joukko nousee kuljetukseen. */
export const BOARD_REACH = 2;
/** Näin kauas kuljetuksesta kyydissä olevat voidaan laskea maahan. */
export const UNLOAD_REACH = 3.5;
const REPLAN_DIST = 2;           // näin paljon siirtynyt kuljetus laskee nousijalle uuden reitin
const REPLAN_EVERY = 6;
const GIVE_UP = 3 * TPS;         // paikallaan olevan kuljetuksen luo päässyt mutta liian kauas jäänyt luovuttaa tämän jälkeen

/** Missä kuljetus saa ottaa joukkoja kyytiin ja laskea niitä maahan. */
export interface CarrierPolicy {
  /** Saako joukko nousta kyytiin nyt, kun se on reach-etäisyydellä kuljetuksesta. */
  canLoad(w: World, carrier: Unit, passenger: Unit): boolean;
  /** Paikat, joihin count kyydissä olevaa lasketaan kuljetuksen nykyisestä paikasta. Tyhjä = tässä ei voi purkaa. */
  dropSpots(w: World, carrier: Unit, count: number): Vec[];
  /** Näin läheltä joukko nousee kyytiin (oletus BOARD_REACH). */
  readonly reach?: number;
}

/** Ilmakuljetus lastaa ja purkaa missä tahansa kuljettavassa maastossa: nousija kävelee sen alle, ja purettavat lasketaan lähimpään kuljettavaan maahan. */
export const AIR_POLICY: CarrierPolicy = {
  canLoad: () => true,
  dropSpots(w, carrier, count) {
    const spots = slotsAround(w.ground[carrier.team], carrier, count, undefined, iceRisky(w));
    return spots.length > 0 && dist(spots[0], carrier) <= UNLOAD_REACH ? spots : [];
  },
};

/** Laivasta noustaan ja lasketaan maihin näin läheltä: laiva on vedessä ja joukot rannassa. */
export const SHIP_REACH = 3;

/** Seisooko joukko maalla, jäällä tai kahlaamassa rannassa (ei soudu). Kyytiin voi nousta myös rantavedestä. */
function onLand(w: World, u: Unit): boolean {
  const N = w.mapSize, tx = Math.floor(u.x), ty = Math.floor(u.y);
  return inMap(tx, ty, N) && w.ground[u.team][idx(tx, ty, N)] !== T.WATER && !u.rowing || u.wading;
}

/**
 * Kuljetuslaiva lastaa ja purkaa vain rannassa: nousija kävelee rantaan laivan kohdalle ja nousee kyytiin, kun laiva on
 * SHIP_REACH-etäisyydellä, ja purettavat lasketaan laivan viereisille maaruuduille. Keskellä merta ei voi purkaa.
 */
export const SHIP_POLICY: CarrierPolicy = {
  reach: SHIP_REACH,
  canLoad: (w, _c, p) => onLand(w, p),
  dropSpots(w, carrier, count) {
    const spots = slotsAround(w.ground[carrier.team], carrier, count, undefined, iceRisky(w));
    return spots.length > 0 && dist(spots[0], carrier) <= SHIP_REACH ? spots : [];
  },
};

/** Kuljetusten säännöt lajeittain. */
export const CARRIERS: Partial<Record<UnitKind, CarrierPolicy>> = { airTransport: AIR_POLICY, transportShip: SHIP_POLICY };

const policyOf = (c: Unit): CarrierPolicy | undefined => CARRIERS[c.kind];
/** Näin läheltä joukko nousee tämän kuljetuksen kyytiin. */
export const boardReach = (c: Unit): number => policyOf(c)?.reach ?? BOARD_REACH;

/** Kyydissä olevien viemät paikat. */
export function usedSlots(w: World, c: Unit): number {
  let used = 0;
  for (const id of c.cargo) { const p = w.byId.get(id); if (p && !p.dead) used += cargoSize(p.kind); }
  return used;
}
export const freeSlots = (w: World, c: Unit): number => (TRANSPORT_SLOTS[c.kind] ?? 0) - usedSlots(w, c);

/** Voiko joukko nousta tämän kuljetuksen kyytiin (paikasta ja tilasta riippumatta): oma kuljetus, kumpikaan ei ole hallinnassa. */
export const canCarry = (c: Unit, u: Unit): boolean =>
  !c.dead && !u.dead && c !== u && isCarrier(c.kind) && policyOf(c) !== undefined && canBoard(u.kind)
  && c.owner === u.owner && c.thrall === null && u.thrall === null && c.aboard === 0 && u.aboard === 0 && !u.rooted;

/** Voiko yksikön ottaa hallintaan kuljetuksen puolesta: kuljetusta, jossa on joukkoja, ei voi. */
export const capturable = (u: Unit): boolean => u.cargo.length === 0 && u.aboard === 0;

/** Nousuvaihe (step.kind === 'board'): kävellään kuljetuksen luo ja noustaan kyytiin, kun ollaan tarpeeksi lähellä. */
export function boardStep(w: World, u: Unit): void {
  const c = w.byId.get(u.current!.targetId);
  const lift = u.current!.ferry;
  // Lautan käsky odottaa kyyhkyn mukana aamua: määräaika ei kulu sinä aikana. Muuten matkustajat luopuisivat yön aikana, ja
  // aamulla käskynsä saanut lautta tulisi tyhjään rantaan.
  if (lift !== undefined && u.current!.ferryBy !== undefined && (w.tick + u.id) % TPS === 0 && ferryWaitsDawn(w, u.owner, lift)) {
    u.current = { ...u.current!, ferryBy: u.current!.ferryBy + TPS }; // vaihe voi olla yhteinen muiden kanssa
  }
  if (lift !== undefined && (w.tick + u.id) % TPS === 0 && rideNeedless(w, u)) { endBoard(u); return; }
  // Lauttaa on odotettu määräaikaan asti, eikä se ole noutorannassa: jatketaan käskyä ilman sitä.
  if (ferryLate(w, u, c)) { abandonFerry(w, u); endBoard(u); return; }
  // Lautan käsky on yhä viejällään: odotetaan sen mukaan, mitä omistaja tietää, ei lautan todellisen tilan.
  if (lift !== undefined && !(c && canCarry(c, u) && c.received.has(lift)) && ferryPending(w, u, u.current!.targetId, lift)) {
    if (u.burrowed) u.wantBurrow = false; else waitAshore(w, u);
    return;
  }
  if (lift === undefined && u.goal && u.aboard === 0 && (!c || c.dead || c.thrall !== null || c.owner !== u.owner) && unaware(w, u, u.current!.targetId, u.goal)) {
    if (follow(w, u)) endBoard(u);
    return;
  }
  if (!c || !canCarry(c, u) || (lift !== undefined && !c.received.has(lift))) { endBoard(u); return; }
  if (u.burrowed) { u.wantBurrow = false; return; } // M.O.L.E nousee ensin pintaan
  if (lift !== undefined) { // autolautta: odotetaan rannassa, kunnes lautta on noutopaikalla, ja jatketaan käskyä ilman sitä, jos se lähti
    const call = ferryCall(c, lift);
    if (call === 'gone') { endBoard(u); return; }
    if (call === 'wait') { waitAshore(w, u); return; }
    if (u.restUntil < 0) { u.restUntil = 0; halt(u); }
  }
  const d = dist(u, c);
  if (d <= boardReach(c) && policyOf(c)!.canLoad(w, c, u)) {
    if (freeSlots(w, c) < cargoSize(u.kind)) { endBoard(u); return; } // täynnä: jäädään odottamaan uutta käskyä
    const ride = u.current!;
    embark(c, u);
    if (lift !== undefined) u.rode = ride;
    return;
  }
  const moving = c.x !== c.px || c.y !== c.py || c.active !== null || c.goal !== null;
  const want = policyOf(c) === SHIP_POLICY ? shoreSpot(w, u, c) ?? vec(c) : vec(c);
  if (!u.goal || (dist(u.goal, want) > REPLAN_DIST && (w.tick + u.id) % REPLAN_EVERY === 0)) plan(w, u, want);
  if (follow(w, u)) {
    halt(u);
    u.post = vec(u);
    if (moving) { u.restUntil = 0; return; }
    // Kuljetuksen luo ei pääse (esimerkiksi se leijuu veden yllä): odotetaan hetki ja luovutaan.
    if (u.restUntil === 0) u.restUntil = w.tick + GIVE_UP;
    else if (w.tick >= u.restUntil) { u.restUntil = 0; endBoard(u); }
  }
}

const REFETCH_REACH = 20; // ruutua: näin läheltä laivaa juuri maihin nousseet matkustajat kuulevat uuden käskyn laivalta

/**
 * Kaukaisen lautan uusi käsky (purku tunnettuun rantaan tai siirto tuntemattomaan paikkaan) tuli perille. Jos matkustajat ehtivät
 * jo nousta maihin, lautta ei lähde tyhjänä: he saavat käskynsä laivalta ja nousevat takaisin kyytiin, ja lautta odottaa heitä
 * kuten noutorannassa (ferryHold). Uudemman käskyn saaneet, kauemmas ehtineet ja jo kohdesaarella olevat jäävät pois. Jos
 * lautta on jo lähtenyt purkupaikasta (Unit.landing), se palaa ensin sinne. Jos ketään ei ole haettavana, purkamaan käsketty
 * lautta jää purkurantaan, jossa se on, tai muualta jatkaa klikattuun paikkaan.
 */
export function refetch(w: World, c: Unit): void {
  const { mates, ...s } = c.current!, mine = mates!.find((m) => m.ship === c.id);
  c.current = s;
  if (!mine) return;
  const { ids, order } = mine;
  const got = ids.flatMap((id) => w.byId.get(id) ?? []).filter((p) => !p.dead && p.owner === c.owner && p.thrall === null && p.aboard === 0
    && p.orderSeq <= order.seq && dist(p, c) <= REFETCH_REACH && sameIsland(w.regions, p, c) && !sameIsland(w.regions, p, s.dest));
  for (const p of got) {
    const board: Step = { ...(order.steps[0] ?? s), id: `${order.seq}.nouto`, kind: 'board', points: [vec(p)], dest: vec(p), slots: new Map([[p.id, vec(p)]]), targetId: c.id, ferry: s.seq };
    for (const k of ['fight', 'patrol', 'ground', 'own', 'spell', 'gather', 'site', 'tiles', 'line', 'area', 'auto', 'over'] as const) delete board[k];
    p.received.delete(order.seq); // oma kirje on voinut jo tulla perille: sama käsky alkaa nyt noususta
    receiveOrder(w, p, { ...order, steps: [board, ...order.steps] });
  }
  if (got.length > 0) { c.current = { ...s, riders: { seq: order.seq, ids: [...ids.filter((id) => c.cargo.includes(id)), ...got.map((p) => p.id)] } }; return; } // osa voi olla jo kyydissä edellisen käskyn jäljiltä
  const { landing } = c, near = !landing || dist(c, landing.at) <= REFETCH_REACH;
  if (landing && !near && !mine.back && ids.some((id) => landing.ids.includes(id) && !c.cargo.includes(id)) && !sameIsland(w.regions, landing.shore, s.dest)) {
    // Lautta ei tiedä, ovatko he yhä siellä. Perillä sama vaihe alkaa uudestaan, ja haku tehdään siellä.
    const trip: Step = { ...s, id: `${s.id}.haku`, kind: 'move', points: [vec(landing.at)], dest: vec(landing.at), slots: new Map([[c.id, vec(landing.at)]]), targetId: 0, ferried: true }; // ferried: ei jää toistuvaan jonoon
    delete trip.escort; delete trip.riders;
    c.queue.unshift(trip, { ...s, mates: [{ ...mine, back: true }] });
    drop(c); halt(c);
    nextStep(w, c);
    return;
  }
  if (c.cargo.length > 0 || s.kind !== 'unload' || mine.back || !near) return; // pelkkä siirtokäsky pätee ilman matkustajiakin
  if (policyOf(c)!.dropSpots(w, c, 1).length === 0) return; // sukkula merellä: se menee klikattuun paikkaan eikä pysähdy keskelle merta
  halt(c);
  c.active = null; c.post = vec(c); c.stepDone = true;
}

/** Lautta on kutsuttu seuraamiskäskylle, eikä sitä enää tarvita: seurattava on tulossa omalle saarelle tai jo siellä, tai sen
 *  tiedetään kaatuneen. */
function rideNeedless(w: World, u: Unit): boolean {
  const next = u.queue[0];
  if (next?.kind !== 'follow') return false;
  const l = w.byId.get(next.targetId);
  if (!l || l.dead || l.team !== u.team) return !unaware(w, u, next.targetId, next.points[0] ?? u);
  const at = leaderPlace(l);
  return !!at && sameIsland(w.regions, u, at);
}

/** Rannan kohta, josta laivaan yltää: oman saaren kuljettava ruutu, jonka sisäosa on lähimpänä laivaa. Pelkkä laivan paikka
 *  veisi lähimmän maaruudun keskelle, josta ei välttämättä yllä, vaikka ruudun reunalta yltäisi. null = rantaa ei ole lähellä. */
export const SHORE_INSET = 0.3; // näin lähelle ruudun reunaa joukko pääsee seisomaan
export function shoreSpot(w: World, u: Unit, c: Unit): Vec | null {
  const N = w.mapSize, r = Math.ceil(SHIP_REACH) + 1, cx = Math.floor(c.x), cy = Math.floor(c.y), regions = regionsOf(w, u);
  const clamp = (v: number, lo: number): number => Math.max(lo + SHORE_INSET, Math.min(lo + 1 - SHORE_INSET, v));
  let best: Vec | null = null, bestCost = Infinity;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (!inMap(x, y, N) || !walkable(u.nav, x, y)) continue;
    const q = { x: clamp(c.x, x), y: clamp(c.y, y) }, d = dist(q, c);
    if (d > SHIP_REACH - 0.05) continue;
    if (regions && w.mapKind === 'archipelago' && !sameIsland(regions, u, q)) continue;
    const cost = d + dist(q, u) * 0.05; // lähin laivaa, jotta perillä yltää varmasti; tasoissa lähin kävellä
    if (cost < bestCost) { best = q; bestCost = cost; }
  }
  return best;
}

function endBoard(u: Unit): void {
  halt(u);
  u.post = vec(u);
  u.restUntil = 0;
  u.stepDone = true;
}

/** Joukko nousee kyytiin. Nykyinen vaihe ja työ päättyvät, jonossa olevat vaiheet jäävät odottamaan purkua. */
export function embark(c: Unit, u: Unit): void {
  drop(u);
  halt(u);
  u.gather = null;
  u.aboard = c.id;
  c.cargo.push(u.id);
  u.x = c.x; u.y = c.y;
  u.post = vec(c);
}

/** Purkuvaihe valmis: kuljetus on perillä ja laskee kaikki kyydissä olevat maahan. Palauttaa maahan lasketut. */
export function unloadAll(w: World, c: Unit): Unit[] {
  const policy = policyOf(c);
  if (!policy || c.cargo.length === 0) return [];
  const riders = c.cargo.map((id) => w.byId.get(id)).filter((p): p is Unit => p !== undefined && !p.dead);
  const spots = policy.dropSpots(w, c, riders.length);
  if (spots.length === 0) {
    w.news.push({ kind: 'noShore', owner: c.owner, what: null, at: vec(c), unitId: c.id });
    return [];
  }
  c.cargo = [];
  riders.forEach((p, i) => disembark(w, p, spots[Math.min(i, spots.length - 1)]));
  c.landing = { ids: riders.map((p) => p.id), at: vec(c), shore: vec(spots[0]) };
  return riders;
}

/** Autolautan kyytiin noussut palaa maihin tekemään aiemmin annetun käskynsä, joka tuli perille vasta nyt. Paikka on laivan vieressä
 *  samalla saarella kuin käskyn kohde. null = laiva on jo merellä tai muun saaren rannassa. */
export function ashoreSpot(w: World, u: Unit, to: Vec): Vec | null {
  const c = w.byId.get(u.aboard), spots = c && !c.dead ? policyOf(c)?.dropSpots(w, c, TRANSPORT_SLOTS[c.kind] ?? 1) ?? [] : [];
  if (!spots[0] || !sameIsland(w.regions, spots[0], to)) return null;
  return spots.find((p) => !w.units.some((o) => !o.dead && o.aboard === 0 && dist(o, p) < 0.5)) ?? spots[0]; // edellinen maihin noussut voi yhä seistä lähimmässä
}
/** Jono on jo järjestetty: ensimmäinen vaihe alkaa maissa. Lautta alkaa odottaa matkustajiaan alusta, vaikka se olisi ollut lähdössä. */
export function stepAshore(w: World, u: Unit, at: Vec): void {
  const c = w.byId.get(u.aboard)!;
  c.cargo = c.cargo.filter((id) => id !== u.id);
  if (c.ferry?.seq === u.rode?.ferry) c.ferry = null;
  disembark(w, u, at);
}

export function disembark(w: World, p: Unit, at: Vec): void {
  p.aboard = 0;
  if (p.rode) p.rode = undefined;
  p.x = p.px = at.x; p.y = p.py = at.y;
  halt(p);
  p.post = vec(at);
  p.navTile = -1;
  lookAround(w, p);
  // Kyydissä saatu käsky tai jonoon jäänyt vaihe alkaa nyt.
  if (!p.active && !p.current && p.queue.length > 0) nextStep(w, p);
}

/** Ilmakuljetus putosi maan päälle: jokainen menettää CRASH.damage enimmäiskunnostaan. Henkiin jääneet sirotellaan hylyn
 *  ympärille vapaisiin ruutuihin ja tainnutetaan (pidempi aiempi tainnutus jää voimaan). Jos maata ei ole lähellä, kaikki kuolevat. */
function crash(w: World, c: Unit, riders: Unit[]): void {
  for (const p of riders) {
    p.hp -= CRASH.damage * maxHpOf(w, p);
    if (p.hp <= 0) { p.hp = 0; p.dead = true; }
  }
  const alive = riders.filter((p) => !p.dead), spots = alive.length > 0 ? AIR_POLICY.dropSpots(w, c, alive.length) : [];
  alive.forEach((p, i) => {
    if (spots.length === 0) { p.hp = 0; p.dead = true; return; }
    disembark(w, p, spots[Math.min(i, spots.length - 1)]); // jonossa ollut käsky alkaa, mutta tainnutettu ei tee mitään ennen kuin se loppuu
    stunAtLeast(w, p, CRASH.stunSeconds);
  });
}

/** Kyydissä olevat kulkevat kuljetuksen mukana. Kutsutaan liikkeen jälkeen. */
export function carryCargo(w: World): void {
  const units = w.units;
  for (let i = 0; i < units.length; i++) {
    const c = units[i];
    if (c.cargo.length === 0) continue;
    for (const id of c.cargo) {
      const p = w.byId.get(id);
      if (p) { p.x = c.x; p.y = c.y; p.px = c.px; p.py = c.py; }
    }
  }
}

/** Maan yllä putoava ilmakuljetus: kyydissä olevat menettävät damage-osuuden enimmäiskunnostaan, ja henkiin jääneet ovat tainnutettuina. */
export const CRASH = { damage: 0.6, stunSeconds: 10 } as const;

/** Tuhoutuneen kuljetuksen kyydissä olevat kuolevat, paitsi maan yllä putoavasta ilmakuljetuksesta voi selvitä (crash).
 *  Kuolleet poistetaan kyydistä. Kutsutaan ennen kaatuneiden keräämistä. */
export function sinkCargo(w: World): void {
  const units = w.units;
  for (let i = 0; i < units.length; i++) {
    const c = units[i];
    if (c.dead && c.loads) { // sukkulan ruumassa olleet kuormat menetetään, ja omistaja kuulee siitä (belief.ts)
      const lost = holdOf(c);
      c.loads = null;
      if (lost) w.news.push({ kind: 'holdLost', owner: c.owner, what: null, at: vec(c), unitId: c.id, ...lost });
    }
    if (c.cargo.length === 0) continue;
    if (c.dead) {
      const riders = c.cargo.map((id) => w.byId.get(id)).filter((p): p is Unit => p !== undefined && !p.dead && p.aboard === c.id);
      c.cargo = [];
      if (policyOf(c) === AIR_POLICY && onLand(w, c)) crash(w, c, riders);
      else for (const p of riders) { p.hp = 0; p.dead = true; }
      continue;
    }
    if (c.cargo.some((id) => { const p = w.byId.get(id); return !p || p.dead || p.aboard !== c.id; })) {
      c.cargo = c.cargo.filter((id) => { const p = w.byId.get(id); return p !== undefined && !p.dead && p.aboard === c.id; });
    }
  }
}
