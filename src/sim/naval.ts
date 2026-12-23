// Merisota (SAARISTO_JA_ILMASOTA.md, luvut 5 ja 6): lippulaivan aura, tulilaivan räjähdys, sukellusveneen sukellus
// sekä laivojen jäänmurto talvella.
//
// Jäänmurto. Talvella saarten ympärille jäätyy kapea reunus (climate.ts). Pinnalla kulkeva laiva (kaikki paitsi sukellusvene)
// rikkoo jään: ruutu, johon laivan keskikohta tulee, muuttuu avovedeksi (railo). Railo pysyy auki kevääseen, koska jää jäätyy
// vain talven alussa; seuraavana talvena se jäätyy uudestaan muun reunuksen mukana. Jään rikkominen hidastaa laivan
// puoleen nopeuteen (Unit.iceSlow): yhden ruudun rikkominen kestää yhtä kauan kuin ruudun ylitys puolella nopeudella.
// Sukellusvene sukeltaa jään alta täydellä nopeudella eikä riko sitä. Soutuveneet eivät riko jäätä: soutaja kävelee jäällä.
//
// Hukkuminen ja väistäminen. Jos jää rikkoutuu maajoukon alta, se hukkuu kuten keväällä jään sulaessa (Saariston lähetti ja
// scout alkavat soutaa). Laiva kuitenkin väistää jäällä seisovia joukkoja itse:
//  1. Reitti suunnitellaan niin, että jääruudut, joilla laiva näkee joukon seisovan (oma puoli aina, vihollinen vain, jos sen voi
//     huomata), ovat esteitä. Jos kiertotietä ei ole (reitti ei silloin pääse samaan paikkaan), laiva menee suoraan.
//  2. Juuri ennen kuin laivan keskikohta siirtyy uuteen jääruutuun, jolla seisoo joukko, laiva pysähtyy tämän askeleen ajaksi ja
//     laskee reitin uudestaan kohdan 1 mukaan. Jos kiertotietä ei vieläkään ole, laiva jatkaa ja rikkoo jään (Unit.icePlow).
// Joukko hukkuu siis vain, kun väistäminen on mahdotonta tai kun se astuu ruutuun samalla askeleella, jolla laiva tulee siihen.
import { FIRE_SHIP, FLAGSHIP, SHIP_ICE_SPEED, SUB_SHORE, isShip } from './data';
import { postsAshore, rescued, staysAfloat, unitSight } from './climate';
import { changeTerrain } from './movement';
import { isSea } from './regions';
import { T, idx, inMap, type Team, type Vec } from './types';
import { STATS, layerOf, offGround, type Weapon } from './units';
import { blast, noticeable } from './weapons';
import { anyIce, iceBroken } from './weather';
import { dist, tileOf, vec, type Unit, type World } from './world';

/** Unohtaa askelkohtaiset välimuistit, kun maailmaa on muutettu askelten välissä (dev.ts). */
export function forgetNavalCaches(): void { auraWorld = iceWorld = null; }

// ---- Lippulaiva ----

let auraWorld: World | null = null;
let auraTick = -1;
const flagships: Unit[] = [];

/** Vahinkokerroin, jonka oma lippulaiva antaa laivalle. Lippulaiva itse ja muut kuin laivat saavat kertoimen 1. */
export function auraOf(w: World, u: Unit): number {
  if (!isShip(u.kind) || u.kind === 'flagship') return 1;
  if (auraWorld !== w || auraTick !== w.tick) {
    auraWorld = w; auraTick = w.tick;
    flagships.length = 0;
    for (const o of w.units) if (o.kind === 'flagship' && !o.dead) flagships.push(o);
  }
  for (const f of flagships) {
    if (!f.dead && f.master === u.master && f.aboard === 0 && dist(f, u) <= FLAGSHIP.aura) return FLAGSHIP.damage;
  }
  return 1;
}

// ---- Tulilaiva ----

/** Räjähdys rannassa osuu maahan, mereen ja rakennuksiin. */
const ASHORE: Weapon = { ...STATS.fireShip.shore!, hits: ['ground', 'sea'] };

/** Tulilaiva räjähtää paikallaan: vahinko kaikille merellä oleville säteen sisällä, myös omille. Maakohteeseen käsketty (ashore)
 *  vahingoittaa myös rannan joukkoja ja rakennuksia. Tulilaiva tuhoutuu. */
export function explode(w: World, u: Unit, ashore = false): void {
  const at = vec(u);
  u.cloakUntil = 0;
  u.foughtAt = w.tick;
  w.hits.push({ kind: 'fireball', from: at, to: at, splash: FIRE_SHIP.radius });
  blast(w, u.team, at, FIRE_SHIP.radius, ashore ? ASHORE : STATS.fireShip.weapon!, FIRE_SHIP.damage, u.id);
  u.hp = 0;
  u.dead = true;
}

// ---- Sukellusvene ----

/** Onko piste enintään r ruudun päässä maasta (oikean maaston mukaan). Maan ja veden raja ei muutu ottelun aikana. */
export function nearLand(w: World, p: Vec, r = SUB_SHORE): boolean {
  const N = w.mapSize, g = w.ground[0];
  const x0 = Math.floor(p.x - r), x1 = Math.floor(p.x + r), y0 = Math.floor(p.y - r), y1 = Math.floor(p.y + r);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!inMap(tx, ty, N) || isSea(g[idx(tx, ty, N)])) continue;
      const dx = Math.max(tx - p.x, 0, p.x - (tx + 1)), dy = Math.max(ty - p.y, 0, p.y - (ty + 1));
      if (dx * dx + dy * dy <= r * r) return true;
    }
  }
  return false;
}

/** Sukellusvene on sukelluksissa (kerros 'deep'), kun se on yli SUB_SHORE ruudun päässä maasta. Päivitetään liikkeen jälkeen. */
export function updateDiving(w: World): void {
  const units = w.units;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.kind !== 'submarine') continue;
    u.dived = !u.dead && u.aboard === 0 && !nearLand(w, u);
  }
}

// ---- Jäänmurto ----

/** Rikkooko laiva jäätä: kaikki pinnalla kulkevat laivat paitsi sukellusvene. */
export const breaksIce = (u: Unit): boolean => isShip(u.kind) && u.kind !== 'submarine' && u.aboard === 0;

/** Montako askelta yhden jääruudun rikkominen hidastaa laivaa: ruudun ylitys puolella nopeudella. STATS.speed on ruutuja askeleessa. */
const slowTicks = (u: Unit): number => Math.ceil(1 / (STATS[u.kind].speed * SHIP_ICE_SPEED));

/** Seisooko ruudussa maajoukko, joka hukkuisi jään rikkoutuessa. Soutaja ei huku vaan alkaa soutaa. */
const sinks = (o: Unit): boolean => !o.dead && !offGround(o) && !o.burrowed && !o.oars && layerOf(o) === 'ground';

let iceWorld: World | null = null;
let iceTick = -1;
const iceStands = new Map<number, Unit[]>();

/** Jääruudut, joilla seisoo hukkuvia maajoukkoja tällä askeleella, oikeiden paikkojen mukaan. */
function standsOnIce(w: World): Map<number, Unit[]> {
  if (iceWorld === w && iceTick === w.tick) return iceStands;
  iceWorld = w; iceTick = w.tick;
  iceStands.clear();
  if (!anyIce(w)) return iceStands;
  const N = w.mapSize, g = w.ground[0];
  for (const o of w.units) {
    if (!sinks(o)) continue;
    const t = tileOf(o, N);
    if (g[t] !== T.ICE) continue;
    const list = iceStands.get(t);
    if (list) list.push(o); else iceStands.set(t, [o]);
  }
  return iceStands;
}

/** Näkeekö laiva (tai telakka) jääruudulla seisovan joukon: oman puolen joukot aina, vihollisen vain, jos sen voi huomata. */
const seenOn = (w: World, ship: { team: Team }, list: readonly Unit[]): boolean =>
  list.some((o) => o.team === ship.team || noticeable(w, o));

/** Onko ruutu jäätä, jolla laiva näkee joukon seisovan. Telakka kysyy samaa laivan lähtöpaikasta (places.ts). */
export function occupiedIce(w: World, ship: { team: Team }, tile: number): boolean {
  if (!anyIce(w) || w.ground[0][tile] !== T.ICE) return false;
  const list = standsOnIce(w).get(tile);
  return list !== undefined && seenOn(w, ship, list);
}

/**
 * Jääruudut, joita laiva väistää reittiä suunnitellessaan: ne, joilla se näkee joukon seisovan näköetäisyytensä sisällä.
 * Tyhjä, jos laiva ei riko jäätä tai jäätä ei ole.
 */
export function iceToAvoid(w: World, ship: Unit): number[] {
  if (!breaksIce(ship) || !anyIce(w)) return [];
  const stands = standsOnIce(w);
  if (stands.size === 0) return [];
  const out: number[] = [];
  const N = w.mapSize, sight = unitSight(w, ship.kind, ship);
  for (const [t, list] of stands) {
    const c = { x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 };
    if (dist(c, ship) <= sight && seenOn(w, ship, list)) out.push(t);
  }
  return out.sort((a, b) => a - b);
}

/** Pinnalla kulkevat laivat rikkovat jään allaan. Kutsutaan liikkeen jälkeen. Alle jääneet maajoukot hukkuvat. */
export function breakIce(w: World): void {
  const c = w.climate;
  if (!anyIce(w)) return;
  const N = w.mapSize, g = w.ground[0];
  const broken: number[] = [];
  const units = w.units;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.dead || !breaksIce(u) || u.iceStuck > w.tick) continue; // jääsiltaan jäätynyt laiva on ensin jumissa
    const t = tileOf(u, N);
    if (u.icePlow === t) u.icePlow = -1;
    if (g[t] !== T.ICE) continue;
    if (!broken.includes(t)) broken.push(t);
    u.iceSlow = w.tick + slowTicks(u);
  }
  if (broken.length === 0) return;
  changeTerrain(w, broken, T.WATER, null);
  iceBroken(w, broken);
  postsAshore(w, new Set(broken));
  // Hukkuvat lasketaan liikkeen jälkeisistä paikoista. Väistötieto (standsOnIce) on voitu laskea tällä askeleella ennen
  // liikettä, joten siitä puuttuisi joukko, joka astui ruutuun samalla askeleella kuin laiva.
  const drowned = new Map<number, number>();
  for (let i = 0; i < units.length; i++) {
    const o = units[i];
    if (!sinks(o)) continue;
    const t = tileOf(o, N);
    if (!broken.includes(t) || staysAfloat(w, o, t) || rescued(w, o)) continue;
    o.hp = 0;
    o.dead = true;
    c.drownedIds.add(o.id);
    drowned.set(t, (drowned.get(t) ?? 0) + 1);
  }
  for (const t of broken) c.iceBreaks.push({ tile: t, x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5, drowned: drowned.get(t) ?? 0, lead: true });
  // Rikkoutuneelle jäälle jääneet tiedot pois, jotta väistäminen ei näe enää olemattomia.
  iceTick = -1;
}
