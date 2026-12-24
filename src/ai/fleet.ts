// Merisota (SAARISTO_JA_ILMASOTA.md, luku 8, toinen vaihe): sota-alukset. Laivaston koostumus, maihinnousun saattajat,
// rannan tyhjennys taistelulaivoilla, erikoislaivat (tulilaiva, sukellusvene), meren hallinta (kuljetusten ja veneiden jahti,
// maihinnousujen torjunta, telakan ja rantojen puolustus) sekä vaurioituneiden laivojen korjaus. Vain Saaristossa.
//
// Kaikki perustuu siihen, mitä tekoäly on itse nähnyt tai saanut piirroksista (m.foes, f.seen): sukelluksissa olevaa
// sukellusvenettä se ei näe, eikä näkemättömästä laivastosta tiedä. Väärennetty piirros laivoista vaikuttaa siihen kuten
// ihmiseen: se voi rakentaa ilmatorjuntaa tai hävittäjälaivoja turhaan.
//
// Tasot (Skill.fleet, Skill.landing, Skill.specials):
// - Helppo: aina sama pieni laivasto (1 hävittäjälaiva minuutista 15), joka vartioi telakan edustaa jahtaamatta mitään.
//   Maihinnousu ilman saattajia, ei erikoislaivoja.
// - Tavallinen: vastaa nähtyihin laivoihin (lisää hävittäjälaivoja, taistelulaiva nähtyjä taistelulaivoja vastaan) ja
//   lentäviin (ilmatorjuntalaivat). Hävittäjälaivat saattavat maihinnousun. Erikoislaivoja joskus: tulilaiva vain, kun
//   vihollisen laivoja on nähty useita, sukellusvene vain, kun tieto vihollisen saaresta on vanhaa.
// - Vaikea: kuten tavallinen, mutta taistelulaivat tyhjentävät rannan ennen maihinnousua ja suojaavat sitä, lippulaiva kulkee
//   laivaston mukana kelluvana komentajana (käskyt perille heti, +10 % vahinko), tulilaivat ja sukellusvene aina. Tulilaiva
//   lähtee myös kauas vihollisen laivarykelmään (harbourRaid).
//
// Laivojen tehtävät (Fleet.duty): guard = telakan edustalla (port) ja kotivesien puolustus, escort = saattaa kuljetusta,
// clear = rannan tyhjennys ja peite, fire = tulilaiva matkalla kohteeseen, scout = sukellusvene kierroksella, repair = korjattavana,
// sweep = reitin vihollislaivojen upotus ennen maihinnousua (sweepGate).
// Sota-alukset eivät ole m.soldiers-listassa, joten sota ja puolustus eivät käske niitä.
import { isShip, missingResearch } from '../sim/data';
import { T, type OwnView, type UnitKind, type Vec } from '../sim/types';
import { foeAir } from './air';
import { MINUTE, SECOND, centreOf, gap, least, sum } from './geo';
import { foeBase, isGone, minute, order, ready, unitCount, type Foe, type Mind } from './mind';
import { busyIds, isleNear, isleOf, navalOf, survey, type Naval, type Voyage } from './naval';
import { newsAge } from './scouting';
import { SEA_TOWER, SPEED, flies, foodOf, hitsGround, isRaider, seaValueOf, wadesToShips } from './stats';

export type WarKind = 'fighterShip' | 'antiAirShip' | 'battleship' | 'flagship' | 'fireShip' | 'submarine';
const WAR_KINDS: readonly WarKind[] = ['fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine'];
const WAR_SET: ReadonlySet<UnitKind> = new Set<UnitKind>(WAR_KINDS);
/** Sota-alus: kaikki telakan laivat paitsi kuljetuslaiva. */
export const isWarship = (k: UnitKind): boolean => WAR_SET.has(k);

export type Duty = 'guard' | 'repair' | 'escort' | 'clear' | 'fire' | 'scout' | 'sweep';
/** Vaikean rannan tyhjennys: taistelulaivat (ja lippulaiva) ampuvat purkupaikan tornit ja puolustajat ennen maihinnousua. */
export interface Clearing { isle: number; drop: Vec; ships: number[]; at: number; due: number; done: number; looked: boolean; sail: number } // sail = matka-aika askelina
/** Saattue: saattajat seuraavat matkan ensimmäistä laivaa. */
interface Convoy { voyage: Voyage; ids: number[]; lead: number; cover?: Vec; late: number } // cover = suojapaikka purkupaikan edustalla (ei seurata)
export interface FleetStats {
  built: Record<string, number>; // sota-aluksia valmistunut lajeittain
  escorts: number; kingEscorts: number; sweeps: number; clearings: number; cleared: number; hunts: number; battles: number; fires: number; dives: number; retreats: number;
}
export interface Fleet {
  seen: Map<number, { kind: UnitKind; tick: number }>; // nähdyt vihollisen laivat (myös piirroksista), muistetaan 8 minuuttia
  duty: Map<number, Duty>;
  told: Map<number, { at: number; key: string }>;      // laiva → viimeisin käsky (samaa ei toisteta turhaan)
  convoys: Convoy[];
  clearing: Clearing | null;
  known: Set<number>; stanced: Set<number>; struck: Set<number>;
  thinkAt: number; scoutAt: number; scoutFrom: number; sweepAt: number;
  stats: FleetStats;
}
export const createFleet = (): Fleet => ({
  seen: new Map(), duty: new Map(), told: new Map(), convoys: [], clearing: null, known: new Set(), stanced: new Set(), struck: new Set(), thinkAt: -1e9, scoutAt: -1e9, scoutFrom: 0, sweepAt: -1e9,
  stats: { built: {}, escorts: 0, kingEscorts: 0, sweeps: 0, clearings: 0, cleared: 0, hunts: 0, battles: 0, fires: 0, dives: 0, retreats: 0 },
});

const MEMORY = 8 * MINUTE;
const dutyOf = (f: Fleet, u: { id: number }): Duty => f.duty.get(u.id) ?? 'guard';
/** Omat sota-alukset (myös pimeässä olevat, joiden tieto on vanha). */
export const warships = (m: Mind): OwnView[] => m.v.own.filter((u) => WAR_SET.has(u.kind) && !u.thrall && !isGone(m, u));
const hard = (m: Mind): boolean => m.skill.fleet === 'flagship';

/** Käsky laivoille, ellei sama käsky (key) ole mennyt niille äskettäin. Kaukana olevat saavat käskyn lähetin kautta. */
function tell(m: Mind, f: Fleet, us: readonly OwnView[], key: string, again: number, send: (us: OwnView[]) => void): void {
  const due = us.filter((u) => { const t = f.told.get(u.id); return !t || t.key !== key || m.tick - t.at >= again * SECOND; });
  if (due.length === 0) return;
  for (const u of due) f.told.set(u.id, { at: m.tick, key });
  send(due);
}
const follow = (m: Mind, us: readonly OwnView[], leader: number): void => {
  if (us.length > 0) m.game.command({ unitIds: us.map((u) => u.id), kind: 'follow', targetId: leader, points: [] });
};

/** Käsky laivastolle. Lippulaiva saa omansa, koska samalla käskyllä lähtevät laivat odottaisivat sitä: saattajat myöhästyisivät
 *  maihinnoususta, ja pakeneva laivasto jäisi vihollisen eteen. */
function sail(m: Mind, us: readonly OwnView[], ...rest: Tail<typeof order>): void {
  const flag = us.filter((u) => u.kind === 'flagship');
  if (flag.length < us.length) order(m, us.filter((u) => u.kind !== 'flagship'), ...rest);
  if (flag.length > 0) order(m, flag, ...rest);
}
type Tail<F> = F extends (m: Mind, us: readonly { id: number }[], ...rest: infer R) => unknown ? R : never;

// ---- Mitä vihollisen laivastosta tiedetään ----

function noteShips(m: Mind, f: Fleet): void {
  for (const o of m.foes.values()) {
    if (!isShip(o.kind)) continue;
    const old = f.seen.get(o.id);
    if (!old || o.tick > old.tick) f.seen.set(o.id, { kind: o.kind, tick: o.tick });
  }
  for (const [id, s] of f.seen) if (m.tick - s.tick > MEMORY) f.seen.delete(id);
}
/** Nähtyjen vihollislaivojen määrät lajeittain (8 minuutin muisti). */
export function seenShips(f: Fleet): Record<string, number> {
  const out: Record<string, number> = { transportShip: 0, fighterShip: 0, antiAirShip: 0, battleship: 0, flagship: 0, fireShip: 0, submarine: 0 };
  for (const s of f.seen.values()) out[s.kind] = (out[s.kind] ?? 0) + 1;
  return out;
}
/** Vihollisen lentäviä on nähty viime aikoina (ilmatorjuntalaivat). */
const airSeen = (m: Mind): boolean => { const a = foeAir(m); return a.lastAt >= 0 && m.tick - a.lastAt < 6 * MINUTE && a.strikers + a.carriers + a.fighters > 0; };
/** Aseettomat laivat eivät uhkaa ketään: maihinnousu ei odota niiden upottamista, eikä valtausmatka tarvitse niiden takia saattajia. */
const HARMLESS: ReadonlySet<UnitKind> = new Set<UnitKind>(['transportShip', 'minelayer', 'scoutShip', 'submarine']);
/** Vihollisen aseistettuja laivoja on nähty viime aikoina. */
const foeNavy = (f: Fleet): boolean => [...f.seen.values()].some((s) => !HARMLESS.has(s.kind));

// ---- Laivaston koostumus (telakka kysyy) ----

/**
 * Tavoiteltu laivasto tärkeysjärjestyksessä: [laji, montako]. Kuljetuslaivat (naval.ts) menevät aina näiden edelle, eikä
 * sota-aluksiin käytetä enempää ruokaa kuin Skill.fleetFood (ja alle 45 %, vaikealla 60 % maajoukkojen ruoasta): maihinnousut voittavat ottelun.
 */
export function fleetGoal(m: Mind, nav: Naval): [WarKind, number][] {
  const s = m.skill;
  if (ready(m, 'shipyard').length === 0) return [];
  const army = sum(m.soldiers, (u) => foodOf(u.kind));
  if (army < 12 || minute(m) < (s.fleet === 'fixed' ? 15 : 9)) return [];
  // Helppo: yksi fighter ship. Kahdella helppo–helppo-ottelut jäivät useammin ratkaisematta (docs/VAIHE6.md, Merisota).
  if (s.fleet === 'fixed') return [['fighterShip', 1]];
  const seen = seenShips(nav.fleet), a = foeAir(m), big = seen.battleship + seen.flagship, armed = seen.fighterShip + seen.antiAirShip + seen.fireShip;
  const out: [WarKind, number][] = [['fighterShip', 2]];
  // Erikoislaivat: vaikea heti hävittäjälaivojen jälkeen (halpoja), tavallinen viimeisenä.
  const specials: [WarKind, number][] = [];
  if (s.specials > 0) {
    if (m.v.faction === 'brute') {
      const foes = seen.transportShip + armed + big;
      if (foes >= (hard(m) ? 2 : 3)) specials.push(['fireShip', Math.min(s.specials, Math.ceil(foes / 2))]);
    } else if (hard(m) || newsAge(m) > 4 * MINUTE) specials.push(['submarine', 1]);
  }
  // Vaikea: yksi erikoislaiva heti (halpa), loput taistelulaivan ja lippulaivan jälkeen.
  if (hard(m) && specials.length > 0) out.push([specials[0][0], 1]);
  if (airSeen(m)) out.push(['antiAirShip', Math.min(hard(m) ? 2 : 1, 1 + Math.floor((a.strikers + a.carriers) / 3))]);
  if (hard(m)) out.push(['battleship', 1], ['flagship', 1], ['battleship', 2]); // lippulaiva vaatii castlen, muuten ohitetaan (warshipProduct)
  else if (big > 0) out.push(['battleship', 1]);
  out.push(['fighterShip', Math.min(hard(m) ? 4 : 3, 2 + Math.floor(seen.transportShip / 3 + armed * 0.5))]);
  out.push(...specials);
  if (hard(m) && big > 0) out.push(['battleship', 3]);
  return out;
}

/**
 * Seuraava sota-alus telakalle, tai null. Kuljetuslaivoja ei saa puuttua (tason rajaan asti: täyden ruoan lisälaivat eivät
 * pidätä sota-aluksia, naval.ts glutted), eikä uuteen saareen säästetä juuri nyt.
 */
export function warshipProduct(m: Mind): WarKind | null {
  const nav = navalOf(m);
  if (!nav || nav.saving || unitCount(m, 'transportShip') < Math.min(nav.shipGoal, m.skill.ships)) return null;
  let used = 0;
  for (const k of WAR_KINDS) used += unitCount(m, k) * foodOf(k);
  // Sota-alusten ruoka enintään 45 % (vaikea 60 %, jotta lippulaivakin mahtuu) maajoukkojen ruoasta: maihinnousut ensin.
  const cap = Math.min(m.skill.fleetFood, Math.max(6, sum(m.soldiers, (u) => foodOf(u.kind)) * (hard(m) ? 0.6 : 0.45)));
  for (const [kind, n] of fleetGoal(m, nav)) {
    if (unitCount(m, kind) >= n || missingResearch(m.v.research, kind) || (kind === 'flagship' && ready(m, 'castle').length === 0)) continue;
    return used + foodOf(kind) <= cap ? kind : null;
  }
  return null;
}

/**
 * Vaikean ensimmäinen sota-alus. Se ostetaan heti, kun kahden kuljetuksen jälkeen varat riittävät: ennen kolmatta kuljetusta sekä
 * varausten ja FLEET_CUSHIONin ohi, mutta ei matkalla olevan retken päärakennuksen rahoilla (pledge). Siihen ei säästetä. Tavallinen ostoehto (warshipProduct) ei täyttynyt osalla boteista koko
 * ottelussa: kasarmit käyttivät varausten yli jäävän kullan, ja telakka teki kuljetuksia tai niiden korvaajia (docs/VAIHE6.md).
 */
export function firstWarship(m: Mind): WarKind | null {
  const nav = navalOf(m);
  if (!nav || !hard(m) || nav.saving || minute(m) < FIRST_WARSHIP || unitCount(m, 'transportShip') < 2) return null;
  if (Object.keys(nav.fleet.stats.built).length > 0 || WAR_KINDS.some((k) => unitCount(m, k) > 0)) return null;
  return fleetGoal(m, nav)[0]?.[0] ?? null;
}
const FIRST_WARSHIP = 11; // minuuttia: ensimmäinen uusi saari on yleensä vallattu

// ---- Telakan edusta ----

const SIDES: Record<string, Vec> = { n: { x: 0, y: -1 }, e: { x: 1, y: 0 }, s: { x: 0, y: 1 }, w: { x: -1, y: 0 } };
const ports = new WeakMap<Mind, { id: number; version: number; at: Vec | null }>();
export const forgetFleet = (m: Mind): void => { ports.delete(m); };
/** Laivaston paikka kotitelakan edustalla: vettä noin 5,5 ruudun päässä telakan keskeltä merisivulla, telakan valossa
 *  (siellä laivat tottelevat heti), mieluiten niin ulkona, etteivät rannasta kahlaavat yllä laivaan. Talvella mieluiten avovettä kuin jäätä. null = valmista telakkaa ei ole. */
export function anchorage(m: Mind): Vec | null {
  const yard = least(ready(m, 'shipyard'), (b) => gap(centreOf(b), m.home));
  if (!yard) return null;
  const old = ports.get(m);
  if (old && old.id === yard.id && old.version === m.landVersion) return old.at;
  const c = centreOf(yard), side = SIDES[yard.dock ?? 'n'], N = m.mapSize;
  let best: Vec | null = null, score = Infinity;
  for (let y = Math.max(0, Math.floor(c.y - 7)); y <= Math.min(N - 1, c.y + 7); y++) {
    for (let x = Math.max(0, Math.floor(c.x - 7)); x <= Math.min(N - 1, c.x + 7); x++) {
      const k = m.land[y * N + x];
      if (k !== T.WATER && k !== T.ICE) continue;
      const p = { x: x + 0.5, y: y + 0.5 }, d = gap(p, c);
      if (d > 6.6) continue;
      const s = Math.abs(d - 5.5) + (k === T.ICE ? 2 : 0) + (deep(m, p) ? 0 : 6) - ((p.x - c.x) * side.x + (p.y - c.y) * side.y) * 0.3;
      if (s < score) { best = p; score = s; }
    }
  }
  ports.set(m, { id: yard.id, version: m.landVersion, at: best });
  return best;
}

// ---- Joka taisteluajatuksella ----

export function runFleet(m: Mind, nav: Naval): void {
  const f = nav.fleet;
  noteShips(m, f);
  const port = anchorage(m);
  if (port) for (const b of ready(m, 'shipyard')) { // uudet laivat menevät suoraan odotuspaikkaan, myös pimeässä
    if (b.id === ports.get(m)!.id && (!b.rally || gap(b.rally.at, port) > 1)) m.game.setRally(b.id, { kind: 'move', at: port });
  }
  offShore(m, nav, f, port); // joka ajatuksella: miekkamies kävelee näköpiiristä laivan viereen parissa sekunnissa
  if (m.tick - f.thinkAt < 2 * SECOND) return;
  f.thinkAt = m.tick;
  const all = warships(m), alive = new Set(all.map((u) => u.id));
  for (const u of all) if (!f.known.has(u.id)) { f.known.add(u.id); f.stats.built[u.kind] = (f.stats.built[u.kind] ?? 0) + 1; }
  for (const id of [...f.duty.keys()]) if (!alive.has(id)) f.duty.delete(id);
  for (const id of [...f.told.keys()]) if (!alive.has(id) && !m.v.own.some((u) => u.id === id)) f.told.delete(id);
  // Lippulaiva taistelee (pelaajan lippulaiva odottaa oletuksena, kunnes sitä ammutaan); tulilaiva ei räjähdä telakan edustalla.
  for (const u of all) {
    if (!u.live || f.stanced.has(u.id)) continue;
    if (u.kind === 'flagship' && u.stance !== 'fireAtWill') m.game.command({ unitIds: [u.id], kind: 'none', points: [], stance: 'fireAtWill' });
    if (u.kind === 'fireShip' && u.stance !== 'dontAttack') m.game.command({ unitIds: [u.id], kind: 'none', points: [], stance: 'dontAttack' });
    f.stanced.add(u.id);
  }
  retreat(m, f, all, port);
  if (m.tick - f.sweepAt > 30 * SECOND) endSweep(m, nav); // maihinnousu ei enää kysy
  stepConvoys(m, nav, f, all, port);
  stepClearing(m, nav, f, all, port);
  for (const u of all) if (u.kind === 'fireShip') fireShip(m, f, u, all, port); else if (u.kind === 'submarine') submarine(m, f, u, port);
  control(m, nav, f, all, port);
}

/** Pahasti vaurioitunut laiva palaa telakalle korjattavaksi (laivat ovat koneita: työläinen korjaa ne rannasta). */
function retreat(m: Mind, f: Fleet, all: readonly OwnView[], port: Vec | null): void {
  if (!port) return;
  for (const u of all) {
    if (u.kind === 'fireShip') continue;
    if (dutyOf(f, u) === 'repair') {
      if (u.hp >= u.maxHp * 0.85) f.duty.set(u.id, 'guard');
      else if (u.live && u.state === 'idle' && gap(u, port) > 8) tell(m, f, [u], 'port', 20, (us) => order(m, us, 'move', [port]));
      continue;
    }
    if (u.hp >= u.maxHp * (u.kind === 'flagship' ? 0.55 : 0.4)) continue;
    leave(f, u.id);
    f.duty.set(u.id, 'repair');
    f.stats.retreats++;
    if (gap(u, port) > 6) tell(m, f, [u], 'port', 0, (us) => order(m, us, 'move', [port]));
  }
}
/** Rannan lyövät joukot huomataan tämän matkan päästä: ne ehtivät laivan viereen noin kolmessa sekunnissa. */
const STRIKER_NEAR = 8;
/** Näin kaukana kuljettavasta maasta laivaan ei ylletä: kahlaaja pääsee vain rannan viereiseen ruutuun, ja lyönti yltää siitä vajaat kaksi ruutua. */
const DEEP = 3.6, BERTH_SEARCH = 9;
const MENDER_NEAR = 4; // näin lähellä oleva työläinen korjaa juuri tätä laivaa (sim/workers.ts, SHIP_REPAIR_REACH)
/**
 * Joutilas laiva ei jää rantaan, josta lyövät joukot kahlaavat sen kimppuun: se siirtyy lähimpään veteen, johon ne eivät yllä. Laiva
 * on joutilas myös, kun se ampuu itsestään (tila fighting): käskyn saaneet laivat ovat matkoilla, saattueissa tai rannan tyhjennyksessä,
 * eikä niihin kosketa. Tyhjä kuljetuslaiva odottaa ulompana jo valmiiksi, koska pimeässä olevaa laivaa ei ehdi varoittaa. Vaurioitunut
 * jää rantaan, kunnes työläinen on korjannut sen valmiiksi (repairShips): ulapalle työläinen ei yllä.
 */
function offShore(m: Mind, nav: Naval, f: Fleet, port: Vec | null): void {
  const near = [...m.foes.values()].filter((o) => o.seen && m.tick - o.tick <= 3 * SECOND && wadesToShips(o.kind)), busy = busyIds(nav);
  for (const u of m.v.own) {
    if (!isShip(u.kind) || u.thrall || !u.live || (u.state !== 'idle' && u.state !== 'fighting') || busy.has(u.id) || (u.cargo?.length ?? 0) > 0) continue;
    const duty = f.duty.get(u.id);
    if (duty && duty !== 'guard' && duty !== 'repair') continue;
    const danger = near.some((o) => gap(o, u) < STRIKER_NEAR), mending = u.hp < u.maxHp && m.workers.some((o) => o.job === 'repair' && gap(o, u) < MENDER_NEAR);
    const waits = u.kind === 'transportShip' && u.state === 'idle' && u.hp >= u.maxHp * 0.6 && !mending;
    if ((!danger && !waits) || deep(m, u)) continue;
    const to = port && !danger && gap(u, port) < BERTH_SEARCH + 4 ? port : berth(m, u, near);
    if (to) tell(m, f, [u], 'offshore', danger ? 2 : 20, (us) => order(m, us, 'move', [to]));
  }
}
/** Onko paikka niin kaukana maasta (tai jäästä), ettei rannasta yllä siihen. */
function deep(m: Mind, p: Vec): boolean {
  const N = m.mapSize, r = Math.ceil(DEEP);
  for (let y = Math.max(0, Math.floor(p.y) - r); y <= Math.min(N - 1, Math.floor(p.y) + r); y++) for (let x = Math.max(0, Math.floor(p.x) - r); x <= Math.min(N - 1, Math.floor(p.x) + r); x++) {
    const k = m.land[y * N + x];
    if (k !== T.WATER && k !== T.UNKNOWN && gap({ x: x + 0.5, y: y + 0.5 }, p) < DEEP) return false;
  }
  return true;
}
/** Lähin tunnettu vesi, johon rannasta ei yllä. Jos sellaista ei ole lähellä, vesi mahdollisimman kaukana lyövistä joukoista. */
function berth(m: Mind, u: OwnView, foes: readonly Vec[]): Vec | null {
  const N = m.mapSize, close = foes.filter((o) => gap(o, u) < STRIKER_NEAR + BERTH_SEARCH), spots: { p: Vec; d: number }[] = [];
  for (let y = Math.max(0, Math.floor(u.y) - BERTH_SEARCH); y <= Math.min(N - 1, Math.floor(u.y) + BERTH_SEARCH); y++) {
    for (let x = Math.max(0, Math.floor(u.x) - BERTH_SEARCH); x <= Math.min(N - 1, Math.floor(u.x) + BERTH_SEARCH); x++) {
      const p = { x: x + 0.5, y: y + 0.5 }, d = gap(p, u);
      if (m.land[y * N + x] === T.WATER && d <= BERTH_SEARCH) spots.push({ p, d });
    }
  }
  spots.sort((a, b) => a.d - b.d);
  const safe = spots.find((s) => deep(m, s.p));
  if (safe || close.length === 0) return safe?.p ?? null;
  return least(spots, (s) => -Math.min(...close.map((o) => gap(o, s.p))) + s.d * 0.2)?.p ?? null;
}
/** Laiva pois saattueesta ja rannan tyhjennyksestä. */
function leave(f: Fleet, id: number): void {
  for (const c of f.convoys) c.ids = c.ids.filter((o) => o !== id);
  if (f.clearing) f.clearing.ships = f.clearing.ships.filter((o) => o !== id);
}
/** Laivat takaisin telakan edustalle vartioon. */
function sendHome(m: Mind, f: Fleet, us: readonly OwnView[], port: Vec | null): void {
  for (const u of us) f.duty.set(u.id, 'guard');
  if (port) tell(m, f, us.filter((u) => gap(u, port) > 8), 'port', 0, (go) => sail(m, go, 'move', [port]));
}

// ---- Saattajat ----

const ESCORT_RANK: Partial<Record<UnitKind, number>> = { fighterShip: 0, flagship: 1, antiAirShip: 2 };

/**
 * Saattajat matkalle, kun lastatut laivat lähtevät (naval.ts, sail): tavallinen ja vaikea saattavat maihinnousun hävittäjälaivoilla
 * (ja ilmatorjuntalaivoilla, kun vihollisen lentäviä on nähty), vaikea myös lippulaivalla. Valtausmatka saatetaan, kun vihollisen
 * sota-aluksia on nähty. Vaikean kuninkaan pako saatetaan aina, kun laivoja on. Helppo ei saata koskaan.
 */
export function escortVoyage(m: Mind, nav: Naval, v: Voyage): void {
  const f = nav.fleet, s = m.skill;
  if (s.landing === 'bare' || v.ships.length === 0) return;
  const flee = v.kind === 'flee';
  if (!(v.kind === 'invade' || (flee && s.kingFlight === 'escorted') || (v.kind === 'settle' && foeNavy(f)))) return;
  const at = v.pickup[0] ?? m.home, air = airSeen(m);
  const pool = warships(m).filter((u) => u.live && dutyOf(f, u) === 'guard' && u.hp > u.maxHp * 0.6 && gap(u, at) < 30
    && (u.kind === 'fighterShip' || (u.kind === 'flagship' && hard(m)) || (u.kind === 'antiAirShip' && air)));
  pool.sort((a, b) => (ESCORT_RANK[a.kind] ?? 9) - (ESCORT_RANK[b.kind] ?? 9) || gap(a, at) - gap(b, at) || a.id - b.id);
  const picked = pool.slice(0, flee ? 4 : hard(m) ? 6 : 3);
  if (picked.length === 0) return;
  for (const u of picked) { f.duty.set(u.id, 'escort'); f.told.delete(u.id); }
  // Kuninkaan laivaa seurataan. Maihinnousun ja valtauksen saattajat ajavat omaa reittiään suojapaikkaan purkupaikan
  // edustalle (hyökkäysliike, voima 1: ne ampuvat matkalla ja perillä uhkaa): kuljetusten perässä ne tukkivat sataman ja
  // purkupaikan, ja isoilla kartoilla maihinnousut jäivät puolitiehen (docs/VAIHE6.md, Merisota).
  const cover = flee ? null : coverPoint(m, v);
  if (cover) sail(m, picked, 'attack', [cover]);
  else follow(m, picked, v.ships[0]);
  f.convoys.push({ voyage: v, ids: picked.map((u) => u.id), lead: v.ships[0], cover: cover ?? undefined,
    late: cover ? m.tick + Math.round((gap(at, cover) / SPEED.flagship! * 1.3 + 60) * SECOND) : 0 });
  f.stats.escorts++;
  if (flee) f.stats.kingEscorts++;
}

/** Suojapaikka: vesiruutu 5–9 ruudun päässä purkupaikasta, lähimpänä tulosuuntaa (lastauspaikkaa). null = ei vettä. */
function coverPoint(m: Mind, v: Voyage): Vec | null {
  const drop = v.drop[0], from = v.pickup[0] ?? m.home, N = m.mapSize;
  if (!drop) return null;
  let best: Vec | null = null, score = Infinity;
  for (let y = Math.max(1, Math.floor(drop.y - 9)); y <= Math.min(N - 2, drop.y + 9); y++) {
    for (let x = Math.max(1, Math.floor(drop.x - 9)); x <= Math.min(N - 2, drop.x + 9); x++) {
      const k = m.walk[y * N + x];
      if (k !== T.WATER && k !== T.ICE) continue;
      const p = { x: x + 0.5, y: y + 0.5 }, d = gap(p, drop);
      if (d < 5 || d > 9) continue;
      const sc = gap(p, from) + Math.abs(d - 7) * 2 + (k === T.ICE ? 3 : 0);
      if (sc < score) { best = p; score = sc; }
    }
  }
  return best;
}

function stepConvoys(m: Mind, nav: Naval, f: Fleet, all: readonly OwnView[], port: Vec | null): void {
  const own = new Map(all.map((u) => [u.id, u]));
  for (const c of [...f.convoys]) {
    c.ids = c.ids.filter((id) => own.has(id) && f.duty.get(id) === 'escort');
    const going = nav.voyages.includes(c.voyage) && c.voyage.phase !== 'ashore';
    const ships = c.ids.map((id) => own.get(id)!);
    if (going && c.ids.length > 0) {
      // Johtaja upposi: seurataan matkan seuraavaa laivaa (kuninkaan pako). Suojapaikkaan ajavat jatkavat matkaansa.
      const lead = c.voyage.ships.find((id) => m.v.own.some((u) => u.id === id && !isGone(m, u)));
      if (lead !== undefined && !c.cover && lead !== c.lead) { c.lead = lead; follow(m, ships, lead); }
      if (lead !== undefined) continue;
    }
    // Perillä (tai matka päättyi): saattajat palaavat vartioon. Kuljetuksia hitaampi lippulaiva ajaa silti perille ja tukee maihin nousseita.
    const flag = ships.filter((u) => u.kind === 'flagship' && c.cover !== undefined && m.tick < c.late);
    sendHome(m, f, ships.filter((u) => !flag.includes(u)), port);
    if (flag.length > 0) { c.ids = flag.map((u) => u.id); continue; }
    f.convoys = f.convoys.filter((o) => o !== c);
  }
}

// ---- Meri vapaaksi maihinnousulle ----

/** Vihollisen aseistetut laivat, jotka on nähty viimeisen 3 minuutin aikana. */
const armedFoes = (m: Mind): Foe[] => [...m.foes.values()].filter((o) => isShip(o.kind) && !HARMLESS.has(o.kind) && m.tick - o.tick < 3 * MINUTE);
const foeSeaPower = (m: Mind, foes: readonly Foe[]): number => sum(foes as Foe[], (o) => seaValueOf(o.kind, m.v.enemyFaction) * (0.35 + 0.65 * o.health));
const seaPower = (m: Mind, us: readonly OwnView[]): number => sum(us as OwnView[], (u) => seaValueOf(u.kind, m.v.faction) * (0.35 + 0.65 * u.hp / u.maxHp));
/** Pisteen etäisyys janasta a–b. */
function offRoute(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return gap(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/**
 * Maihinnousu kysyy ennen lähtöä (naval.ts, cross): reitin varrella (18 ruudun sisällä) tai purkupaikan lähellä nähdyt
 * vihollisen sota-alukset upotetaan ensin koko vartiolaivastolla, kun se on 1,2 kertaa vahvempi (duty 'sweep'). Heikompi odottaa
 * vahvistuksia telakan suojassa. 'go' = reitti on vapaa. Helppo ei kysy. Kokeiltiin myös saattuetta (maihinnousu odottaa, kunnes
 * kotona on saattajia 80 % nähdyn laivaston voimasta), mutta se jätti kaikki kuusi tavallinen–tavallinen-ottelua ratkaisematta ja
 * kasvatti kultavarastoja (docs/VAIHE6.md, Saariston maihinnousut).
 */
export function sweepGate(m: Mind, nav: Naval, from: Vec, drop: Vec): 'go' | 'wait' {
  const f = nav.fleet;
  f.sweepAt = m.tick;
  const sweepers = warships(m).filter((u) => dutyOf(f, u) === 'sweep');
  if (m.skill.landing === 'bare') return 'go';
  const foes = armedFoes(m).filter((o) => offRoute(o, from, drop) < 18 || gap(o, drop) < 25);
  if (foes.length === 0) { for (const u of sweepers) f.duty.set(u.id, 'guard'); return 'go'; }
  const fit = warships(m).filter((u) => u.live && u.hp > u.maxHp * 0.5 && u.kind !== 'fireShip' && u.kind !== 'submarine' && (dutyOf(f, u) === 'guard' || dutyOf(f, u) === 'sweep'));
  if (seaPower(m, fit) < foeSeaPower(m, foes) * 1.2) {
    // Heikompi: vahvistuksia odotetaan telakan suojassa.
    for (const u of sweepers) f.duty.set(u.id, 'guard');
    return 'wait';
  }
  const t = least(foes, (o) => gap(o, from))!;
  for (const u of fit) { if (dutyOf(f, u) !== 'sweep') f.stats.sweeps++; f.duty.set(u.id, 'sweep'); }
  tell(m, f, fit, `sweep${t.id}`, 8, (us) => sail(m, us, 'attack', [{ x: t.x, y: t.y }], { targetId: t.id }));
  return 'wait';
}
/** Lakaisijat, joilla ei ole enää tehtävää (maihinnousu lähti tai odotus päättyi), palaavat vartioon. */
export function endSweep(m: Mind, nav: Naval): void {
  for (const u of warships(m)) if (dutyOf(nav.fleet, u) === 'sweep') nav.fleet.duty.set(u.id, 'guard');
}

// ---- Rannan tyhjennys (vaikea) ----

/** Kuinka kaukaa laiva tulittaa rantaa. Lippulaivan maatykki yltää 16 ruutua, mutta sen oma näkö on 10: se ampuu tornien ja katapulttien ulottumattomista. */
const shellReach = (k: UnitKind): number => (k === 'flagship' ? 9.5 : 6.2);
const FLAG_WAIT = 45;    // sekunteja: näin kauan maihinnousu voi odottaa lippulaivaa, kun taistelulaivoja ei ole
/** Rantaa tulittavat laivat: taistelulaivat, tai lippulaiva yksin, jos taistelulaivoja ei ole. */
const shellers = (us: readonly OwnView[]): OwnView[] => {
  const bigs = us.filter((u) => u.kind === 'battleship');
  return bigs.length > 0 ? bigs : us.filter((u) => u.kind === 'flagship');
};

interface ShoreTarget { at: Vec; id: number; rank: number }

/** Purkupaikkaa uhkaavat: laivoihin ampuvat tornit 11 ruudun sisällä ja äskettäin nähdyt maajoukot 9 ruudun sisällä. */
function shoreTargets(m: Mind, drop: Vec): ShoreTarget[] {
  const out: ShoreTarget[] = [];
  for (const b of m.foeBuildings.values()) if (b.ready && SEA_TOWER[b.kind] !== undefined && gap(centreOf(b), drop) < 11) out.push({ at: centreOf(b), id: b.id, rank: 0 });
  for (const o of m.foes.values()) {
    if (m.tick - o.tick <= 30 * SECOND && hitsGround(o.kind) && !flies(o.kind) && gap(o, drop) < 9) out.push({ at: { x: o.x, y: o.y }, id: o.id, rank: o.kind === 'catapult' ? 1 : 3 });
  }
  return out;
}

/** Rannikon rakennukset kohdesaarella, joihin taistelulaiva yltää vedestä (telakka ja tornit ensin). */
function coastTargets(m: Mind, isle: number, drop: Vec): ShoreTarget[] {
  const out: ShoreTarget[] = [];
  for (const b of m.foeBuildings.values()) {
    const c = centreOf(b);
    if (gap(c, drop) > 30 || isleOf(m, c) !== isle || b.kind === 'wall' || b.kind === 'gate' || !fireSpot(m, c, 6.2, b.id)) continue;
    out.push({ at: c, id: b.id, rank: SEA_TOWER[b.kind] !== undefined ? 2 : b.kind === 'shipyard' ? 3 : 6 });
  }
  return out;
}

/**
 * Ampumapaikka vedestä kohteen lähellä (enintään r ruutua): mieluiten nähtyjen katapulttien kantaman ulkopuolelta
 * (katapultti yltää 8,5, taistelulaiva 7) ja muiden tornien ulottumattomista. null = vettä ei ole tarpeeksi lähellä.
 */
function fireSpot(m: Mind, at: Vec, r: number, own = -1): Vec | null {
  const N = m.mapSize, cats: Vec[] = [], towers: { at: Vec; r: number }[] = [];
  for (const o of m.foes.values()) if (o.kind === 'catapult' && m.tick - o.tick < 2 * MINUTE) cats.push(o);
  for (const b of m.foeBuildings.values()) { const t = SEA_TOWER[b.kind]; if (t !== undefined && b.ready && b.id !== own && gap(centreOf(b), at) < r + t + 2) towers.push({ at: centreOf(b), r: t }); }
  let best: Vec | null = null, score = Infinity;
  for (let y = Math.max(0, Math.floor(at.y - r)); y <= Math.min(N - 1, at.y + r); y++) {
    for (let x = Math.max(0, Math.floor(at.x - r)); x <= Math.min(N - 1, at.x + r); x++) {
      const k = m.land[y * N + x];
      if (k !== T.WATER && k !== T.ICE) continue;
      const p = { x: x + 0.5, y: y + 0.5 }, d = gap(p, at);
      if (d > r || d < 2.5) continue;
      let s = -d * 0.3 + (k === T.ICE ? 1 : 0);
      for (const c of cats) if (gap(c, p) < 9.8) s += 40;
      for (const t of towers) if (gap(t.at, p) < t.r + 1) s += 15;
      if (s < score) { best = p; score = s; }
    }
  }
  return best;
}

/**
 * Sodan maihinnousu kysyy ennen lähtöä (naval.ts, cross): 'wait' = taistelulaivat tyhjentävät rannan ensin, 'go' = maihin.
 * Vain vaikea. Taistelulaivat lähtevät aina maihinnousun mukaan suojaksi; jos rannalla on tornin tai puolustajia, kuljetukset
 * odottavat kotona, kunnes ne on ammuttu (tai aika loppuu). fresh = uusi hyökkäys (apujoukot eivät odota).
 */
export function shoreGate(m: Mind, nav: Naval, isle: number, drop: Vec, fresh: boolean): 'go' | 'wait' {
  if (m.skill.landing !== 'cleared') return 'go';
  const f = nav.fleet, c = f.clearing;
  if (c && c.isle === isle) return c.done >= 0 ? 'go' : 'wait';
  if (!fresh) return 'go';
  const fleet = warships(m).filter((u) => u.live && u.hp > u.maxHp * 0.6 && dutyOf(f, u) === 'guard');
  const bigs = shellers(fleet);
  if (bigs.length === 0) return 'go';
  if (c) { sendHome(m, f, c.ships.map((id) => m.v.own.find((u) => u.id === id)).filter((u): u is OwnView => u !== undefined), anchorage(m)); f.clearing = null; }
  const flag = fleet.find((u) => u.kind === 'flagship');
  const group = flag && !bigs.includes(flag) ? [...bigs, flag] : bigs;
  const sail = Math.max(...bigs.map((u) => gap(u, drop) / SPEED[u.kind]!)); // sekunteja: lippulaiva on paljon taistelulaivaa hitaampi
  // Lippulaiva yksin on niin hidas, ettei maihinnousu odota sitä kaukaa: se lähtee ja ampuu rantaa, kun ehtii.
  const needed = shoreTargets(m, drop).length > 0 && (bigs[0].kind !== 'flagship' || sail <= FLAG_WAIT);
  f.clearing = { isle, drop: { x: drop.x, y: drop.y }, ships: group.map((u) => u.id), at: m.tick, due: m.tick + Math.round((sail * 1.4 + 100) * SECOND), done: needed ? -1 : m.tick, looked: false, sail: Math.round(sail * SECOND) };
  for (const u of group) { f.duty.set(u.id, 'clear'); f.told.delete(u.id); }
  f.stats.clearings++;
  return needed ? 'wait' : 'go';
}

function stepClearing(m: Mind, nav: Naval, f: Fleet, all: readonly OwnView[], port: Vec | null): void {
  const c = f.clearing;
  if (!c) return;
  const own = new Map(all.map((u) => [u.id, u]));
  c.ships = c.ships.filter((id) => own.has(id) && f.duty.get(id) === 'clear');
  const group = c.ships.map((id) => own.get(id)!), bigs = shellers(group);
  const end = (): void => { sendHome(m, f, group, port); f.clearing = null; };
  if (bigs.length === 0) { if (c.done < 0) c.done = m.tick; end(); return; }
  if (bigs.some((u) => u.live && gap(u, c.drop) < 11)) c.looked = true;
  const targets = shoreTargets(m, c.drop);
  if (c.done < 0 && ((c.looked && targets.length === 0) || m.tick > c.due)) {
    c.done = m.tick;
    if (targets.length === 0) f.stats.cleared++;
  }
  // Peite jatkuu, kunnes maihinnousu on tehty ja maihin nousseet ovat edenneet (tai saarella ei ole enää mitään ammuttavaa).
  const landing = nav.voyages.some((v) => v.kind === 'invade' && v.isle === c.isle);
  const list = targets.length > 0 ? targets : coastTargets(m, c.isle, c.drop);
  const spent = m.tick - c.done - (c.looked ? 0 : c.sail); // matkalla oleva lippulaiva ehtii perille ennen kuin se kutsutaan kotiin
  if (c.done >= 0 && !landing && ((spent > 90 * SECOND && list.length === 0) || spent > 5 * MINUTE)) { end(); return; }
  const flag = group.find((u) => u.kind === 'flagship');
  if (flag && !bigs.includes(flag)) tell(m, f, [flag], `follow${bigs[0].id}`, 40, (us) => follow(m, us, bigs[0].id));
  for (const u of bigs) {
    const t = least(list, (o) => o.rank * 4 + gap(o.at, u) * 0.2 + gap(o.at, c.drop) * 0.4);
    const spot = t ? fireSpot(m, t.at, shellReach(u.kind), t.id) : null;
    if (!t || !spot) {
      // Ei mitään ammuttavaa: odotetaan purkupaikan edustalla ja ammutaan, mitä rantaan tulee.
      const wait = fireSpot(m, c.drop, 6) ?? c.drop;
      tell(m, f, [u], `wait${c.isle}`, 40, (us) => order(m, us, 'attack', [wait]));
      continue;
    }
    tell(m, f, [u], `shell${t.id}`, 30, (us) => m.game.command({
      unitIds: us.map((o) => o.id), kind: 'move', points: [spot], then: [{ kind: 'attack', points: [t.at], targetId: t.id }],
    }));
  }
}

// ---- Erikoislaivat ----

/** Tulilaiva (Brute) räjähtää vihollislaivojen keskellä: kohteena arvokkain ryhmä, jonka lähellä ei ole omia laivoja. */
function fireShip(m: Mind, f: Fleet, u: OwnView, all: readonly OwnView[], port: Vec | null): void {
  if (!port) return;
  if (dutyOf(f, u) === 'fire') {
    if (u.live && u.state === 'idle') { f.duty.set(u.id, 'guard'); tell(m, f, [u], 'port', 0, (us) => order(m, us, 'move', [port], { stance: 'dontAttack' })); }
    return;
  }
  if (!u.live) return;
  const F = m.v.enemyFaction, reach = hard(m) ? 30 : 22, least_ = hard(m) ? 38 : 70;
  const mine = all.filter((o) => o.kind !== 'fireShip' && o.live).concat(m.v.own.filter((o) => o.kind === 'transportShip' && o.live && !o.thrall));
  const prey = [...m.foes.values()].filter((o) => o.seen && isShip(o.kind) && gap(o, u) < reach && !guarded(m, o));
  let best: Foe | null = null, score = least_;
  for (const o of prey) {
    if (mine.some((s) => gap(s, o) < 3.8)) continue; // räjähdys satuttaisi omia
    const worth = sum(prey.filter((p) => gap(p, o) <= 2.2), (p) => seaValueOf(p.kind, F) + (p.kind === 'transportShip' ? 45 : p.kind === 'submarine' ? 20 : 0));
    if (worth > score) { best = o; score = worth; }
  }
  if (best) {
    f.duty.set(u.id, 'fire');
    f.stats.fires++;
    tell(m, f, [u], `fire${best.id}`, 0, (us) => order(m, us, 'attack', [{ x: best!.x, y: best!.y }], { targetId: best!.id, stance: 'fireAtWill' }));
    return;
  }
  // Vaikea lähettää tulilaivan myös kauemmas: vihollisen laivarykelmään, joka on nähty äskettäin (esimerkiksi sen telakan
  // edustalla) ilman tornien suojaa. Perillä se iskee ensimmäiseen näkemäänsä vihollislaivaan.
  const raid = hard(m) && u.state === 'idle' && gap(u, port) < 10 ? harbourRaid(m, u, mine) : null;
  if (raid) {
    f.duty.set(u.id, 'fire');
    f.stats.fires++;
    tell(m, f, [u], 'raid', 0, (us) => order(m, us, 'attack', [raid], { stance: 'fireAtWill' }));
  } else if (u.state === 'idle' && gap(u, port) > 8) tell(m, f, [u], 'port', 20, (us) => order(m, us, 'move', [port]));
}

/** Kaukainen tulilaivan kohde: vähintään kaksi vihollislaivaa 3 ruudun sisällä (nähty enintään 90 s sitten), ei tornien suojassa. */
function harbourRaid(m: Mind, u: OwnView, mine: readonly OwnView[]): Vec | null {
  const F = m.v.enemyFaction, ships = [...m.foes.values()].filter((o) => isShip(o.kind) && o.kind !== 'submarine' && m.tick - o.tick < 90 * SECOND && gap(o, u) < 75);
  let best: Vec | null = null, score = 70;
  for (const o of ships) {
    if (guarded(m, o) || mine.some((s) => gap(s, o) < 6)) continue;
    const group = ships.filter((p) => gap(p, o) < 3);
    if (group.length < 2) continue;
    const worth = sum(group, (p) => seaValueOf(p.kind, F) + (p.kind === 'transportShip' ? 45 : 0)) - gap(o, u) * 0.2;
    if (worth > score) { best = { x: o.x, y: o.y }; score = worth; }
  }
  return best;
}

/** Onko vihollisen laiva laivoihin ampuvan tornin suojassa. */
const guarded = (m: Mind, p: Vec): boolean => [...m.foeBuildings.values()].some((b) => b.ready && SEA_TOWER[b.kind] !== undefined && gap(centreOf(b), p) < SEA_TOWER[b.kind]! + 1.5);

// Trigonometrian tulos saa vaihdella alustoittain, joten suunnat ovat taulukossa.
const DIRS: readonly [number, number][] = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];

/**
 * Sukellusvene (Noble) kiertää vihollisen saaret noin 5 ruudun päässä rannasta (sukelluksissa, näkymättömissä) ja palaa
 * telakalle, jossa piirros siirtyy karttaan. Vaikea lähettää sen 3 minuutin välein, tavallinen vain, kun tieto on vanhaa.
 */
function submarine(m: Mind, f: Fleet, u: OwnView, port: Vec | null): void {
  if (!port) return;
  const d = dutyOf(f, u);
  if (d === 'scout') {
    const yard = ready(m, 'shipyard').some((b) => gap(centreOf(b), u) < 8);
    if (u.live && u.state === 'idle' && (yard || m.tick - f.scoutFrom > 8 * MINUTE)) {
      f.duty.set(u.id, 'guard'); f.scoutAt = m.tick;
      if (!yard) tell(m, f, [u], 'port', 0, (us) => order(m, us, 'move', [port], { returnHome: true }));
    }
    return;
  }
  if (d !== 'guard' || !u.live || u.state !== 'idle' || u.hp < u.maxHp * 0.6) return;
  if (m.tick - f.scoutAt < (hard(m) ? 3 : 5) * MINUTE || (!hard(m) && newsAge(m) < 4 * MINUTE)) return;
  const route = diveRoute(m, u);
  if (route.length === 0) return;
  m.game.command({ unitIds: [u.id], kind: 'move', points: route, returnHome: true });
  f.duty.set(u.id, 'scout'); f.scoutFrom = m.tick; f.stats.dives++;
}

/** Kierros vihollisen kotisaaren (ja vaikealla toisen vihollisen saaren) ympäri vedessä, lähimmästä pisteestä alkaen. */
function diveRoute(m: Mind, from: Vec): Vec[] {
  const list = survey(m), base = foeBase(m), N = m.mapSize, out: Vec[] = [];
  const goals: { at: Vec; r: number; isle: number }[] = [];
  const main = list[isleNear(m, base, 16)];
  const radius = (tiles: number): number => Math.min(22, Math.sqrt(tiles / Math.PI) + 5);
  goals.push(main ? { at: main.centre, r: radius(main.tiles), isle: main.id } : { at: base, r: 14, isle: 0 });
  if (hard(m)) {
    const other = least(list.filter((i) => i && i.foe > 0 && i !== main), (i) => gap(i.centre, from));
    if (other) goals.push({ at: other.centre, r: radius(other.tiles), isle: other.id });
  }
  for (const g of goals) {
    const ring: Vec[] = [];
    for (const [dx, dy] of DIRS) {
      const p = { x: g.at.x + dx * g.r, y: g.at.y + dy * g.r };
      if (p.x < 2 || p.y < 2 || p.x > N - 2 || p.y > N - 2) continue;
      const k = m.walk[Math.floor(p.y) * N + Math.floor(p.x)], near = isleNear(m, p, 6);
      // Vettä, eikä toisen saaren rannassa (siellä sukellusvene näkyisi).
      if ((k === T.WATER || k === T.ICE) && (near === 0 || near === g.isle || g.isle === 0)) ring.push(p);
    }
    if (ring.length === 0) continue;
    const start = ring.indexOf(least(ring, (p) => gap(p, out[out.length - 1] ?? from))!);
    out.push(...ring.slice(start), ...ring.slice(0, start));
  }
  return out;
}

// ---- Meren hallinta ----

/**
 * Vartiossa olevat sota-alukset: kotivesiin (telakan edusta ja omien rakennusten rannat, Skill.seaReach) tulevat vihollisen
 * kuljetukset ja veneet jahdataan, aseistettua laivastoa vastaan lähdetään vain koottuna ja vahvempana (laivoja ei syötetä
 * yksitellen), muuten pysytään telakan edustalla tornien ja telakan suojassa. Ilmatorjuntalaivat ampuvat kotiin tulevia lentäviä.
 * Rannalla olevat katapultit ampuvat taistelulaivoja (ne yltävät kauemmas).
 */
function control(m: Mind, nav: Naval, f: Fleet, all: readonly OwnView[], port: Vec | null): void {
  shoreGuns(m, nav, f);
  if (!port) return;
  const guards = all.filter((u) => dutyOf(f, u) === 'guard' && u.kind !== 'fireShip' && u.kind !== 'submarine');
  if (guards.length === 0) return;
  const F = m.v.enemyFaction, mine = m.v.buildings.map(centreOf), reach = m.skill.seaReach;
  // Helppo ei jahtaa: sen laivat vartioivat telakan edustaa ja ampuvat vain kantamalleen tulevia. Jahdattuina helppojen
  // saattajattomat maihinnousut upposivat, ja helppo–helppo-ottelut jäivät ratkaisematta (docs/VAIHE6.md, Merisota).
  const shore = reach > 0 ? 16 : 0;
  const homeWater = (p: Vec): boolean => gap(p, port) < reach || mine.some((c) => gap(c, p) < shore);
  const rowing = new Set(m.v.enemies.filter((e) => e.rowing).map((e) => e.id));
  const fresh = [...m.foes.values()].filter((o) => m.tick - o.tick <= 12 * SECOND && (isShip(o.kind) || rowing.has(o.id)));
  const fit = guards.filter((u) => u.live && u.hp > u.maxHp * 0.45);
  // Ilmatorjuntalaivat: kotiin tulevat lentävät ensin.
  const aa = fit.filter((u) => u.kind === 'antiAirShip');
  const flier = least([...m.foes.values()].filter((o) => isRaider(o.kind) && m.tick - o.tick <= 4 * SECOND && (gap(o, port) < 16 || aa.some((u) => gap(u, o) < 9))), (o) => gap(o, port));
  if (flier) tell(m, f, aa, `air${flier.id}`, 6, (us) => order(m, us, 'attack', [{ x: flier.x, y: flier.y }], { targetId: flier.id }));
  const sea = flier ? fit.filter((u) => u.kind !== 'antiAirShip') : fit;
  const targets = fresh.filter((o) => homeWater(o) && !guarded(m, o));
  if (targets.length === 0) {
    tell(m, f, guards.filter((u) => u.live && u.state === 'idle' && gap(u, port) > 10), 'port', 15, (us) => sail(m, us, 'move', [port]));
    return;
  }
  const t = least(targets, (o) => gap(o, port) - (o.kind === 'transportShip' ? 12 : o.kind === 'minelayer' ? 6 : 0) - (mine.some((c) => gap(c, o) < 14) ? 10 : 0))!;
  const armed = (p: Vec): number => sum([...m.foes.values()].filter((o) => m.tick - o.tick <= 30 * SECOND && gap(o, p) < 9), (o) => seaValueOf(o.kind, F) * (0.35 + 0.65 * o.health));
  const power = (us: readonly OwnView[]): number => sum(us as OwnView[], (u) => seaValueOf(u.kind, m.v.faction) * (0.35 + 0.65 * u.hp / u.maxHp)) * (us.some((u) => u.kind === 'flagship') ? 1.1 : 1);
  const theirs = armed(t), force = sea.filter((u) => gap(u, port) < 14 || gap(u, t) < 14);
  if (theirs > 0 && power(force) < theirs * (m.skill.fleet === 'fixed' ? 1 : 1.2)) {
    // Heikompi: laivoja ei syötetä yksitellen vahvempaan laivastoon. Kauempana olevat palaavat telakan suojaan.
    tell(m, f, guards.filter((u) => u.live && gap(u, port) > 8), 'port', 10, (us) => sail(m, us, 'move', [port]));
    return;
  }
  // Aseeton kohde (kuljetus, vene, pinnalla oleva sukellusvene): hävittäjälaivat riittävät. Laivastoa vastaan lähtevät kaikki.
  const hunters = force.filter((u) => u.kind === 'fighterShip');
  const send = theirs > 0 ? force : (hunters.length > 0 ? hunters : force).slice(0, 3);
  if (send.length === 0) return;
  if (!f.struck.has(t.id)) { f.struck.add(t.id); if (theirs > 0) f.stats.battles++; else f.stats.hunts++; }
  const flag = send.find((u) => u.kind === 'flagship'), rest = send.filter((u) => u !== flag);
  const lead = least(rest, (u) => -seaValueOf(u.kind, m.v.faction) * 10 + gap(u, t));
  if (flag && lead) tell(m, f, [flag], `follow${lead.id}`, 20, (us) => follow(m, us, lead.id)); // lippulaiva pysyy aura-etäisyydellä, ei kärjessä
  tell(m, f, rest, `hit${t.id}`, 8, (us) => order(m, us, 'attack', [{ x: t.x, y: t.y }], { targetId: t.id }));
}

/** Kotisaaren katapultit ampuvat rannan lähelle tulleita taistelulaivoja: katapultti yltää kauemmas (8,5 vs. 7). */
function shoreGuns(m: Mind, nav: Naval, f: Fleet): void {
  const big = least([...m.foes.values()].filter((o) => o.kind === 'battleship' && m.tick - o.tick <= 5 * SECOND && m.v.buildings.some((b) => gap(centreOf(b), o) < 14)), (o) => gap(o, m.home));
  if (!big) return;
  const isle = isleNear(m, big, 10);
  const cats = m.soldiers.filter((u) => u.kind === 'catapult' && u.live && !nav.war.force.has(u.id) && gap(u, big) < 26 && isleOf(m, u) === isle);
  tell(m, f, cats, `gun${big.id}`, 8, (us) => order(m, us, 'attack', [{ x: big.x, y: big.y }], { targetId: big.id, returnHome: true }));
}
