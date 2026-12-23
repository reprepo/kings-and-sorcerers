// Saaristo (SAARISTO_JA_ILMASOTA.md, luku 8): telakka, kuljetuslaivat, uusien saarten valtaus, maihinnousu, paluu vieraalta
// saarelta, kuninkaan pako meritse ja rantojen vartiointi. Toimii vain Saaristossa (m.isles !== null); Mantereella mikään
// täällä ei käske eikä rakenna mitään.
//
// Kaikki perustuu tekoälyn omaan karttaan (m.land → m.isles), joten väärennetty saari tai salmi johtaa sen harhaan: se voi
// lähteä valtaamaan saarta, jota ei ole, tai yrittää purkaa joukot vedelle. Epäonnistunut purku (noShore) kirjataan
// epäilyksi (m.doubts), ja vaikea lähettää scoutin katsomaan.
//
// Matka (Voyage) on kaikkien merimatkojen yhteinen kulku: laivat lastauspaikalle → matkustajat kyytiin → purku kohteen
// rannalle → luovutus (hyökkäys sodalle, uusi päärakennus taloudelle, paluu kotiin). Matkustajat ovat m.held-joukossa,
// joten sota, puolustus ja talous eivät käske niitä matkan aikana.
//
// Rajapinta muille osille ja toiselle vaiheelle (sota-alukset, saattajat, rannan tyhjennys, erikoislaivat):
// - isleOf(m, p), isleNear(m, p), sameIsle(m, a, b), parted(m, a, b): saaret omasta kartasta.
// - survey(m): saarten tiedot (kaivokset, metsä, omat ja vihollisen rakennukset, rantaruudut). beaches(...): rantapaikat.
// - seaHooks(nav): sodan koukut (War.sea): cross = maihinnousu ja apujoukot, strand = paluu, hunt = kuninkaan etsintä.
// - navalWants(m), shipyardSpot(m, failed), shipProduct(m): talous ja koulutus kysyvät näiltä.
// - embark(...): uusi matka. escortFor(m, nav, v): saattajat (fleet.ts): tavallinen saattaa maihinnousun fighter shipeillä,
//   ja vaikean battleshipit tyhjentävät rannan ennen lastausta (shoreGate, Skill.landing).
// - fleeBySea(m, nav, threat): kuninkaan pako, kingAbroad(m): kuningas on toisella saarella kuin koti.
// - runNaval(m, nav, threat): joka taisteluajatuksella.
import { BUILDINGS, FOOD_MAX, cargoSize, canBoard, isMain, isShip, TRANSPORT_SLOTS, type Cost } from '../sim/data';
import { T, type BuildingKind, type OwnView, type QueueStep, type Vec } from '../sim/types';
import { hold, release } from './air';
import { digAhead } from './economy';
import type { Threat } from './defence';
import { anchorage, createFleet, endSweep, escortVoyage, runFleet, shoreGate, sweepGate, type Fleet } from './fleet';
import { MINUTE, SECOND, centreOf, distanceTo, gap, least, middle, openNear, pointOf, reachableNear, reaches, sum, tileAt, toward, trace, explore, type Field } from './geo';
import { isleAt } from './isles';
import { fieldFrom, foeBase, foeKing, foePower, foesNear, isGone, minute, order, ownCount, powerOf, ready, towersNear, unitCount, type Mind } from './mind';
import { SEA_TOWER, SPEED, flies, foodOf, hitsGround, hitsSea, isArmed, isSoldier, valueOf } from './stats';
import { homeTroops, landed, waveCap, type SeaHooks, type War } from './war';

// ---- Saaret ----

/** Saari, jolla piste on (vedessä lähin enintään 4 ruudun päässä). 0 = avomerta tai Manner. */
export const isleOf = (m: Mind, p: Vec): number => (m.isles ? isleAt(m.isles, p) : 0);

/** Saari pisteen kohdalla tai lähin tunnettu saari enintään r ruudun päässä (kohde, jonka paikka on arvaus). */
export function isleNear(m: Mind, p: Vec, r = 12): number {
  if (!m.isles) return 0;
  const here = isleAt(m.isles, p);
  if (here !== 0) return here;
  const N = m.mapSize, x0 = Math.floor(p.x), y0 = Math.floor(p.y);
  let best = 0, bestD = r * r + 1;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = x0 + dx, y = y0 + dy, d = dx * dx + dy * dy;
    if (x < 0 || y < 0 || x >= N || y >= N || d >= bestD) continue;
    const id = m.isles.id[y * N + x];
    if (id !== 0 && m.land[y * N + x] !== T.UNKNOWN) { best = id; bestD = d; }
  }
  return best;
}
/** Ovatko pisteet samalla saarella. Mantereella aina. */
export const sameIsle = (m: Mind, a: Vec, b: Vec): boolean => { if (!m.isles) return true; const ia = isleOf(m, a); return ia !== 0 && ia === isleOf(m, b); };
/** Onko b eri saarella kuin a, tai b:n saari ei ole tiedossa. false, jos a on avomerellä tai ollaan Mantereella. */
export function parted(m: Mind, a: Vec, b: Vec): boolean {
  if (!m.isles) return false;
  const ia = isleOf(m, a);
  return ia !== 0 && ia !== isleNear(m, b);
}

export interface MineSpot { at: Vec; gold: number; big: boolean }
export interface IsleInfo {
  id: number; tiles: number; centre: Vec;
  mines: MineSpot[];      // tunnetut kaivokset, joissa on kultaa (tuntematon määrä = täysi)
  forest: number;
  mains: number;          // omat päärakennukset (myös työmaat)
  readyMains: number;
  foe: number;            // tunnetut vihollisen rakennukset
  foeMain: boolean;
  ally: boolean;          // liittolaisen rakennuksia
  beach: number[];        // rantaruudut: tunnettua ruohoa tunnettua vettä vasten
}

const surveys = new WeakMap<Mind, { version: number; tick: number; list: IsleInfo[] }>();
export const forgetNaval = (m: Mind): void => { surveys.delete(m); };
/** Saarten tiedot. Lasketaan uudestaan, kun saaret ovat muuttuneet, muuten enintään 4 sekunnin välein. */
export function survey(m: Mind): IsleInfo[] {
  const is = m.isles;
  if (!is) return [];
  const old = surveys.get(m);
  if (old && old.version === is.version && m.tick - old.tick < 4 * SECOND) return old.list;
  const N = m.mapSize, list: IsleInfo[] = [], sx = new Float64Array(is.count + 1), sy = new Float64Array(is.count + 1);
  for (let i = 1; i <= is.count; i++) list[i] = { id: i, tiles: is.tiles[i], centre: { x: 0, y: 0 }, mines: [], forest: 0, mains: 0, readyMains: 0, foe: 0, foeMain: false, ally: false, beach: [] };
  const gold = new Map<number, number>();
  for (const o of m.v.mines) gold.set(o.tile, o.gold);
  const sea = (j: number): boolean => is.walk[j] === T.WATER || is.walk[j] === T.ICE;
  for (let t = 0; t < is.id.length; t++) {
    const id = is.id[t];
    if (id === 0) continue;
    const x = t % N, y = (t - x) / N, info = list[id], k = m.land[t];
    sx[id] += x + 0.5; sy[id] += y + 0.5;
    if (k === T.FOREST) info.forest++;
    else if (k === T.MINE) {
      if ((x > 0 && m.land[t - 1] === T.MINE) || (y > 0 && m.land[t - N] === T.MINE)) continue; // vain vasen yläkulma
      const size = x + 2 < N && m.land[t + 2] === T.MINE ? 3 : 2, g = gold.get(t) ?? (size === 3 ? 20000 : 5000);
      if (g > 0) info.mines.push({ at: { x: x + size / 2, y: y + size / 2 }, gold: g, big: size === 3 });
    } else if (k === T.GRASS && ((x > 0 && sea(t - 1)) || (x < N - 1 && sea(t + 1)) || (y > 0 && sea(t - N)) || (y < N - 1 && sea(t + N)))) info.beach.push(t);
  }
  for (let i = 1; i <= is.count; i++) list[i].centre = { x: sx[i] / Math.max(1, is.tiles[i]), y: sy[i] / Math.max(1, is.tiles[i]) };
  for (const b of m.v.buildings) {
    if (!isMain(b.kind)) continue;
    const info = list[isleAt(is, centreOf(b))];
    if (info) { info.mains++; if (b.progress === 1) info.readyMains++; }
  }
  for (const b of m.foeBuildings.values()) {
    const info = list[isleAt(is, centreOf(b))];
    if (info) { info.foe++; if (isMain(b.kind)) info.foeMain = true; }
  }
  for (const b of m.v.allyBuildings) { const info = list[isleAt(is, centreOf(b))]; if (info) info.ally = true; }
  surveys.set(m, { version: is.version, tick: m.tick, list });
  return list;
}

/** Saaret, joilla on oma päärakennus (myös työmaa). */
export function ownIsles(m: Mind): Set<number> {
  const out = new Set<number>();
  if (!m.isles) return out;
  for (const b of m.v.buildings) if (isMain(b.kind)) out.add(isleAt(m.isles, centreOf(b)));
  return out;
}

/**
 * Rantapaikat saarelta: count kappaletta vähintään 4 ruudun välein, halvin ensin. Lastauspaikoissa reach = kenttä,
 * josta matkustajat pääsevät rantaan (null = ei tarkisteta).
 */
export function beaches(m: Mind, isle: number, count: number, cost: (p: Vec) => number, reach: ((p: Vec) => boolean) | null = null): Vec[] {
  const info = survey(m)[isle];
  if (!info || count <= 0) return [];
  const scored = info.beach.map((t) => { const p = pointOf(t, m.mapSize); return { p, c: cost(p) }; }).filter((s) => Number.isFinite(s.c));
  scored.sort((a, b) => a.c - b.c || a.p.y - b.p.y || a.p.x - b.p.x);
  const out: Vec[] = [];
  for (const s of scored) {
    if (out.length >= count) break;
    if (out.some((o) => gap(o, s.p) < 4) || (reach && !reach(s.p))) continue;
    out.push(s.p);
  }
  return out;
}

/**
 * Purkupaikat, joilta pääsee kävellen kohteeseen (saarella voi olla vuoria ja metsää välissä). siege = hyökkäys: jos kohteeseen
 * ei pääse yhdeltäkään rannalta, kelpaa ranta, jolta pääsee sen lähelle (approach). Muille matkoille ei: pakeneva kuningas, uuden
 * saaren työläiset ja kotiin tuotavat joukot jäisivät rannalle, jolta ei pääse perille.
 */
export function landings(m: Mind, isle: number, count: number, goal: Vec, cost: (p: Vec) => number, also: ((p: Vec) => boolean) | null = null, siege = false): Vec[] {
  const field = fieldFrom(m, 'maihin', goal), found = beaches(m, isle, count, cost, (p) => reaches(field, p) && (!also || also(p)));
  if (found.length > 0 || !siege) return found;
  const near = approach(m, isle, goal);
  return near ? beaches(m, isle, count, cost, (p) => reaches(near, p) && (!also || also(p))) : found;
}
/**
 * Kohteeseen ei pääse kartan mukaan yhdeltäkään rannalta: vihollisen päärakennus on sen omien rakennusten, metsän ja kaivoksen
 * välissä umpinaisessa taskussa. Silloin kelpaavat rannat, joilta pääsee kohteen lähelle: piiritys purkaa tien rakennus kerrallaan.
 * Ennen maihinnousu jäi odottamaan ("noDrop") loppuottelun ajaksi täyden ruoan ja 20 000 kullan kanssa (saari3, saari4).
 */
function approach(m: Mind, isle: number, goal: Vec): Field | null {
  const spots = beaches(m, isle, 6, (p) => gap(p, goal));
  for (const p of spots) {
    const field = fieldFrom(m, 'lahelle', p);
    if (reachableNear(field, goal, APPROACH) >= 0) return field;
  }
  return null;
}
const APPROACH = 14;

// ---- Tila ----

export type VoyageKind = 'settle' | 'invade' | 'evacuate' | 'rescue' | 'flee';
export interface Voyage {
  kind: VoyageKind;
  phase: 'board' | 'sail' | 'ashore';
  ships: number[];
  riders: number[];
  seat: Map<number, number>;  // matkustaja → laiva
  plan: Map<number, string>;  // matkustaja → mitä se tekee maihin päästyään (QueueStep[] JSON-muodossa)
  fliers: number[];           // lentävät hyökkääjät, jotka lentävät perille itse
  mini: number;               // maihinnousua johtava minikomentaja, 0 = ei ole (sotilaat hyökkäävät kohteeseen itse)
  pickup: Vec[];              // lastauspaikka (rantaruutu) laivaa kohti
  drop: Vec[];                // purkupaikka (rantaruutu) laivaa kohti
  failed: Vec[];              // purkupaikat, joissa purku ei onnistunut
  isle: number;               // kohdesaari
  goal: Vec;                  // hyökkäyksen kohde, kaivos tai turvapaikka
  site: Vec | null;           // uuden päärakennuksen paikka
  back: Vec;                  // minne laivat palaavat purun jälkeen
  at: number; due: number;    // vaiheen alku ja aikaraja
  idle: Map<number, number>;  // laiva → milloin se pysähtyi lasti kyydissä
  touch: Map<number, number>; // laiva → milloin sen ensimmäinen matkustaja nähtiin rannalla
  tries: number;
}
export interface Naval {
  war: War;
  voyages: Voyage[];
  settler: boolean;              // valtaus odottaa laivaa: hyökkäys jättää yhden
  plan: number;                  // uusia saaria tässä ottelussa enintään
  claimed: Map<number, number>;  // saari → milloin sinne lähdettiin viimeksi
  tries: Map<number, number>;    // yksikkö → monestiko sitä on yritetty hakea kotiin
  failed: Map<number, number>;   // saari → montako valtausta siellä on epäonnistunut (päärakennusta ei syntynyt)
  spots: Map<number, Vec>;       // saari → kaivos, jonka vuoksi se on claimed- tai failed-muistissa (renumber)
  numbered: number;              // Isles.version, jonka saarinumeroita muisti käyttää
  nextSettle: number; nextRescue: number; watchAt: number; repairAt: number; askedAt: number;
  recalled: Map<number, number>; // pimeässä seisova laiva → milloin se kutsuttiin kotiin (recallShips)
  mended: Map<number, { hp: number; tick: number; moved: boolean }>; // laiva → viimeisin korjauskäsky ja laivan kunto silloin (repairShips)
  shipGoal: number;
  saving: boolean;               // uuden saaren päärakennukseen säästetään (vain varat puuttuvat)
  waitFrom: number; waitSeen: number; // milloin valmis hyökkäysaalto alkoi odottaa laivoja ja milloin se viimeksi odotti
  seaFrom: number; seaSeen: number;   // sama meren tyhjennyksen odotukselle (fleet.ts, sweepGate)
  expand: boolean;               // kannattava vapaa saari on tiedossa, eikä yhtään ole vielä vallattu: maihinnousu odottaa
  fleet: Fleet;                  // sota-alukset (fleet.ts)
  // Tilastoja testeille ja mittauksille.
  stats: { settles: number; settled: number; invasions: number; landings: number; evacuations: number; rescues: number; flights: number; noShore: number; waits: Record<string, number>; holds: Record<string, number> };
}

const fleets = new WeakMap<Mind, Naval>();
export function createNaval(m: Mind, war: War): Naval {
  const [lo, hi] = m.skill.isles;
  const nav: Naval = {
    war, voyages: [], plan: lo + (hi > lo ? Math.floor(m.dice.next() * (hi - lo + 1)) : 0), claimed: new Map(), tries: new Map(), failed: new Map(), spots: new Map(), numbered: m.isles?.version ?? 0, recalled: new Map(), mended: new Map(),
    nextSettle: 0, nextRescue: 0, watchAt: -1e9, repairAt: -1e9, askedAt: -1e9, shipGoal: 0, saving: false, waitFrom: 0, waitSeen: -1e9, seaFrom: 0, seaSeen: -1e9, expand: false, settler: false, fleet: createFleet(),
    stats: { settles: 0, settled: 0, invasions: 0, landings: 0, evacuations: 0, rescues: 0, flights: 0, noShore: 0, waits: {}, holds: {} },
  };
  fleets.set(m, nav);
  war.sea = seaHooks(nav);
  return nav;
}
export const navalOf = (m: Mind): Naval | undefined => fleets.get(m);

const SHIP = 'transportShip';
const ships = (m: Mind): OwnView[] => m.v.own.filter((u) => u.kind === SHIP && !u.thrall && !isGone(m, u));
export const busyIds = (nav: Naval): Set<number> => {
  const out = new Set<number>();
  for (const v of nav.voyages) { for (const id of v.ships) out.add(id); for (const id of v.riders) out.add(id); for (const id of v.fliers) out.add(id); }
  return out;
};
/**
 * Vapaat, ehjät ja tyhjät laivat lähimmästä alkaen. Vain yhteydessä olevat (live): pimeässä olevan laivan tieto on vanha (se
 * voi olla upotettu vihollisen rannalla tai vasta paluumatkalla), eikä se tule lastauspaikalle ajoissa. Ennen pimeitä laivoja
 * valittiin maihinnousuun, niiden matkustajat jäivät rantaan, ja maihinnousu lähti kolmanneksella aallosta (docs/VAIHE6.md).
 */
function freeShips(m: Mind, nav: Naval, near: Vec): OwnView[] {
  const busy = busyIds(nav);
  return ships(m).filter((u) => u.live && !busy.has(u.id) && !(u.cargo?.length) && u.hp > u.maxHp * 0.45).sort((a, b) => gap(a, near) - gap(b, near) || a.id - b.id);
}
const slotsOf = (us: readonly { kind: OwnView['kind'] }[]): number => sum(us as OwnView[], (u) => cargoSize(u.kind));
const CAPACITY = TRANSPORT_SLOTS[SHIP] ?? 10;
const SAIL_SPEED = SPEED.transportShip!;

/** Kotisaari: päärakennuksen saari. */
const homeIsle = (m: Mind): number => isleOf(m, m.home);

// ---- Talous ja koulutus ----

/** Rakennukset, joita Saaristo tarvitsee: telakka heti, kun fortress on valmis. */
export function navalWants(m: Mind, count: (k: BuildingKind) => number): BuildingKind[] {
  if (!m.isles || count('shipyard') > 0 || ready(m, 'fortress').length === 0 && ready(m, 'castle').length === 0) return [];
  return ['shipyard'];
}

/** Telakan paikka kotisaaren rannalla: lähellä kotia, yksi sivu kokonaan merta vasten. Telakka saa ulottua veteen
 *  (sim/yard.ts), mutta tekoäly suosii kuivaa paikkaa: jokainen vesiruutu tuntuu YARD_WET ruutua kauemmalta. Veteen ulottuva
 *  telakka valitaan, kun rannalla ei ole lähellä tilaa kokonaan maalle (ahdas tai kallioinen ranta). */
export function shipyardSpot(m: Mind, failed: Map<string, number>): Vec | null {
  if (!m.isles) return null;
  const home = homeIsle(m), N = m.mapSize, r = 24, found: { x: number; y: number; c: number }[] = [];
  for (let y = Math.max(1, Math.floor(m.home.y - r)); y <= Math.min(N - 4, m.home.y + r); y++) {
    for (let x = Math.max(1, Math.floor(m.home.x - r)); x <= Math.min(N - 4, m.home.x + r); x++) {
      if (failed.has(`${x}/${y}`) || !dockSide(m.land, x, y, N)) continue;
      let land = 0, ok = true, isle = 0;
      for (let dy = 0; dy < 3 && ok; dy++) for (let dx = 0; dx < 3 && ok; dx++) {
        const t = m.land[(y + dy) * N + x + dx];
        if (t === T.GRASS) { land++; isle ||= isleAt(m.isles, { x: x + dx + 0.5, y: y + dy + 0.5 }); }
        else if (t !== T.WATER && t !== T.ICE) ok = false;
      }
      const c = { x: x + 1.5, y: y + 1.5 };
      if (!ok || land === 0 || isle !== home) continue;
      // Ei kaivoksen viereen: työläisten tie pysyy auki.
      if (m.mine && gap(c, m.mine) < 5) continue;
      found.push({ x, y, c: gap(c, m.home) + (m.shore ? gap(c, m.shore) * 0.1 : 0) + (9 - land) * YARD_WET });
    }
  }
  found.sort((a, b) => a.c - b.c || a.y - b.y || a.x - b.x);
  for (const s of found) if (m.game.canPlace('shipyard', { x: s.x, y: s.y }) === 'ok') return { x: s.x, y: s.y };
  return null;
}
/**
 * Telakan jokainen vesiruutu tuntuu näin monta ruutua kauemmalta. Mereen työntyvä telakka vie laivoilta vesireittiä
 * (kapea salmi voi tukkeutua) ja siirtää laivojen lähtöpaikan kauemmas kotoa; aiempi suosinta (maaruutu = +0,6) vei
 * telakat lähes kokonaan veteen ja muutti ottelut niin, että tekoäly menetti uudisasukasretkiä (ks. tests/ai-fleet.test.ts).
 */
const YARD_WET = 1.5;
/** Onko 3×3-alueen jokin sivu kokonaan vettä tai jäätä (telakan merisivu). */
function dockSide(land: Uint8Array, x: number, y: number, N: number): boolean {
  const wet = (tx: number, ty: number): boolean => tx >= 0 && ty >= 0 && tx < N && ty < N && (land[ty * N + tx] === T.WATER || land[ty * N + tx] === T.ICE);
  const row = (x0: number, y0: number, dx: number, dy: number): boolean => wet(x0, y0) && wet(x0 + dx, y0 + dy) && wet(x0 + 2 * dx, y0 + 2 * dy);
  return row(x, y - 1, 1, 0) || row(x + 3, y, 0, 1) || row(x, y + 3, 1, 0) || row(x - 1, y, 0, 1);
}

/** Tarvitaanko uusi kuljetuslaiva (telakka kysyy). */
export const shipProduct = (m: Mind): boolean => shipsWanted(m) > 0;
/** Montako kuljetuslaivaa puuttuu tavoitteesta. */
export function shipsWanted(m: Mind): number {
  const nav = fleets.get(m);
  return nav ? Math.max(0, nav.shipGoal - unitCount(m, SHIP) + silentShips(m, nav)) : 0;
}
/**
 * Kuljetuslaivat, joista ei ole kuulunut minuuttiin eikä niiden matkan aikarajaan asti: yleensä upotettu vihollisen rannalla. Tieto
 * uppoamisesta tulee vasta viestinviejän mukana (isGone), ja siihen asti haamut täyttivät laivojen tavoitteen: uusia ei tehty, ja
 * täyden ruoan maihinnousu lähti kahdella laivalla, vaikka kotona oli yli 80 sotilasta (docs/VAIHE6.md, Saariston maihinnousut 2).
 */
// Huom. matkansa päättäneet laivat ovat paluumatkalla pimeässä ja lasketaan sen ajan kadonneiksi, joten telakka tekee niille
// korvaajia ja laivoja kertyy tason rajan (Skill.ships) yli. Korjaus kokeiltiin 22.12.2026 (paluuaika ennen kuin laiva lasketaan
// kadonneeksi), ja ratkenneet ottelut vähenivät 34/36 → 30/36 (docs/VAIHE6.md): ylimääräiset laivat ovat osa säännön hyötyä.
function silentShips(m: Mind, nav: Naval): number {
  const due = new Map<number, number>();
  for (const v of nav.voyages) for (const id of v.ships) due.set(id, v.tries === 0 ? v.due : 0);
  return ships(m).filter((u) => !u.live && m.tick - u.seenAt > MINUTE && m.tick > (due.get(u.id) ?? 0)).length;
}

/**
 * Ruoka on täynnä tai armeija on suuri, ja kultaa kertyy (tavallinen ja vaikea): laivat rajoittavat, joten maihinnousuun lähtee
 * laivojen tilan verran kotijoukkoja, ja laivoja saa olla kaksi tason rajaa enemmän. Ennen aalto oli sodan hyökkäyserän
 * kokoinen (waveCap), ja tavallinen–tavallinen-ottelut jäivät ratkaisematta täyden ruoan ja tuhansien kultien kanssa:
 * pienet maihinnousut hukkuivat kotijoukkojen alle rannalla (docs/VAIHE6.md, Saariston maihinnousut).
 */
export const glutted = (m: Mind): boolean => m.skill.landing !== 'bare' && m.v.resources.gold > 1500
  && (m.v.resources.foodUsed >= FOOD_MAX - 12 || sum(m.soldiers, (u) => foodOf(u.kind)) >= BIG_ARMY);
const BIG_ARMY = 100; // ruokaa sotilaissa: enempää kuin tämä ei mahdu laivoihin kerralla

/** Laivoja yksi valtausta varten, ja hyökkäyksiin niin monta, että aalto mahtuu kyytiin (enintään tason raja). */
function shipGoal(m: Mind, nav: Naval): number {
  if (ownCount(m, 'shipyard') === 0) return 0;
  const army = sum(m.soldiers, (u) => foodOf(u.kind));
  let goal = 1;
  if (army >= 14 || minute(m) >= nav.war.opening + 3) goal = Math.max(goal, Math.min(2, Math.ceil(army / 20)), Math.ceil(waveCap(m, nav.war) / 16));
  // Lisälaivat heti: kahden sota-aluksen odotus piti rikkaan pelaajan neljässä laivassa ja 130 sotilasta kotona (saari3).
  if (glutted(m)) return m.skill.ships + 2;
  if (nav.settler) goal++;
  return Math.min(m.skill.ships, goal);
}

/** Uuden saaren päärakennukseen sidotut varat (talous säästää ne). */
function pledgeOf(nav: Naval, m: Mind): Cost {
  const n = nav.voyages.filter((v) => v.kind === 'settle' && v.site && !m.v.buildings.some((b) => isMain(b.kind) && gap(centreOf(b), v.goal) < 9)).length + (nav.saving ? 1 : 0);
  return { gold: n * BUILDINGS.main.cost.gold, wood: n * BUILDINGS.main.cost.wood };
}

/**
 * Saaret numeroidaan alusta aina, kun kartta muuttuu (isles.ts), joten uuden saaren löytyminen siirtää vanhojen numeroita.
 * Valtausten muisti ja matkojen kohteet haetaan silloin uusille numeroille paikan perusteella. Muuten retki lähti heti
 * uudestaan samaan paikkaan, ja epäonnistuminen kirjattiin väärälle saarelle.
 */
function renumber(m: Mind, nav: Naval): void {
  if (nav.numbered === m.isles!.version) return;
  nav.numbered = m.isles!.version;
  const moved = (memory: Map<number, number>): Map<number, number> => {
    const out = new Map<number, number>();
    for (const [old, value] of memory) {
      const at = nav.spots.get(old), now = at ? isleOf(m, at) : old;
      if (now !== 0) out.set(now, Math.max(out.get(now) ?? -Infinity, value));
    }
    return out;
  };
  nav.claimed = moved(nav.claimed); nav.failed = moved(nav.failed);
  nav.spots = new Map([...nav.spots.values()].map((at) => [isleOf(m, at), at]));
  for (const v of nav.voyages) { const at = v.site ? v.goal : v.drop[0]; if (at) v.isle = isleOf(m, at) || v.isle; }
  const c = nav.fleet.clearing;
  if (c) c.isle = isleOf(m, c.drop) || c.isle;
}

// ---- Joka taisteluajatuksella ----

export function runNaval(m: Mind, nav: Naval, threat: Threat | null): void {
  if (!m.isles) return;
  renumber(m, nav);
  nav.shipGoal = shipGoal(m, nav);
  for (const v of [...nav.voyages]) stepVoyage(m, nav, v);
  if (m.tick >= nav.nextSettle) planSettle(m, nav);
  m.pledge = pledgeOf(nav, m);
  if (m.tick >= nav.nextRescue) planRescue(m, nav);
  if (!nav.voyages.some((v) => v.kind === 'flee')) strandedKing(m, nav);
  watchShores(m, nav, threat);
  repairShips(m, nav);
  recallShips(m, nav);
  pruneHomes(m);
  runFleet(m, nav);
}

const ownMap = (m: Mind): Map<number, OwnView> => {
  const out = new Map<number, OwnView>();
  for (const u of m.v.own) if (!u.thrall && !isGone(m, u)) out.set(u.id, u);
  return out;
};

// ---- Matka ----

/**
 * Uusi matka. riders nousevat laivoihin järjestyksessä (ensimmäiset ensimmäiseen laivaan), steps = mitä kukin tekee
 * maihin päästyään. Laivat lähtevät lastauspaikoille heti. Palauttaa null, jos lastaus- tai purkupaikkaa ei löydy.
 */
export function embark(
  m: Mind, nav: Naval, kind: VoyageKind, riders: OwnView[], fleet: OwnView[], to: { isle: number; goal: Vec; drop: Vec[]; site?: Vec | null },
  steps: (u: OwnView) => QueueStep[], fliers: OwnView[] = [],
): Voyage | null {
  if (riders.length === 0 || fleet.length === 0 || to.drop.length === 0) return null;
  // Paikat: jokainen laiva täytetään vuorollaan.
  const seat = new Map<number, number>(), load = new Map<number, number>(), used: OwnView[] = [], plan = new Map<number, string>();
  for (const u of riders) {
    if (!canBoard(u.kind) || u.aboard) continue;
    const ship = fleet.find((s) => (load.get(s.id) ?? 0) + cargoSize(u.kind) <= CAPACITY);
    if (!ship) continue;
    seat.set(u.id, ship.id); load.set(ship.id, (load.get(ship.id) ?? 0) + cargoSize(u.kind)); used.push(u);
  }
  const loaded = fleet.filter((s) => (load.get(s.id) ?? 0) > 0);
  if (loaded.length === 0) return null;
  const from = isleOf(m, middle(used)), near = middle(used), yard = least(ready(m, 'shipyard'), (b) => gap(centreOf(b), near));
  // Lastaus kotona telakan vierestä (laivat ovat siellä ja tottelevat heti), muualla matkustajien läheltä.
  const anchor = yard && isleAt(m.isles!, centreOf(yard)) === from ? centreOf(yard) : near;
  const field = fieldFrom(m, `ranta${from}`, near);
  const pickup = beaches(m, from, loaded.length, (p) => gap(p, anchor) + gap(p, to.goal) * 0.05, (p) => reaches(field, p));
  if (pickup.length === 0) return null;
  while (pickup.length < loaded.length) pickup.push(pickup[pickup.length - 1]);
  const drop = to.drop.slice(0, loaded.length);
  while (drop.length < loaded.length) drop.push(drop[drop.length - 1]);
  const homeYard = least(ready(m, 'shipyard'), (b) => gap(centreOf(b), m.home));
  const back = homeYard ? anchorage(m) ?? centreOf(homeYard) : pickup[0]; // odotuspaikka, johon rannasta ei ylletä
  loaded.forEach((s, i) => order(m, [s], 'move', [pickup[i]]));
  for (const s of loaded) {
    const group = used.filter((u) => seat.get(u.id) === s.id);
    // Samat jatkokäskyt yhdellä käskyllä.
    const plans = new Map<string, OwnView[]>();
    for (const u of group) { const key = JSON.stringify(steps(u)); plan.set(u.id, key); plans.set(key, [...(plans.get(key) ?? []), u]); }
    for (const [key, us] of plans) boardShip(m, us, s.id, key);
  }
  const length = Math.max(...loaded.map((s, i) => gap(s, pickup[i]))), walk = Math.max(...used.map((u) => gap(u, pickup[0])));
  const v: Voyage = {
    kind, phase: 'board', ships: loaded.map((s) => s.id), riders: used.map((u) => u.id), seat, plan, fliers: fliers.map((u) => u.id), pickup, drop, failed: [],
    mini: kind === 'invade' ? used.find((u) => u.kind === 'minicommander')?.id ?? 0 : 0,
    isle: to.isle, goal: to.goal, site: to.site ?? null, back, at: m.tick, due: m.tick + Math.round((Math.max(length / SAIL_SPEED, walk / 1.5) * 1.5 + 40) * SECOND), idle: new Map(), touch: new Map(), tries: 0,
  };
  hold(m, v.riders.concat(v.fliers));
  nav.voyages.push(v);
  return v;
}

/**
 * Nousu laivaan. Maihin päästyään joukko tekee then-askeleet. returnHome: kun yhteys laivaan katkeaa, joukon odotetaan
 * palaavan; ellei se palaa, se todetaan kadonneeksi (muuten kaatuneet matkustajat varaisivat ruokaa ikuisesti).
 */
function boardShip(m: Mind, us: readonly OwnView[], ship: number, then: string): void {
  m.game.command({ unitIds: us.map((u) => u.id), kind: 'board', targetId: ship, points: [], then: JSON.parse(then) as QueueStep[], returnHome: true });
}

function finishVoyage(m: Mind, nav: Naval, v: Voyage): void {
  release(m, v.riders.concat(v.fliers));
  nav.voyages = nav.voyages.filter((o) => o !== v);
}

/**
 * Maihinnousun minikomentaja ei ole enää mukana (jäi rannalle tai kaatui): sotilaiden käsky oli vain kokoontua rantaan
 * ja odottaa johtoa, joten ilman tätä aalto jäisi seisomaan vihollisen rantaan. Ne hyökkäävät kohteeseen itse, kuten
 * maihinnousussa, jossa minikomentajaa ei ollut alun perinkään.
 */
function leaderless(m: Mind, v: Voyage, own: Map<number, OwnView>): void {
  v.mini = 0;
  const steps: QueueStep[] = [{ kind: 'attack', points: [v.goal] }], key = JSON.stringify(steps);
  const troops = v.riders.map((id) => own.get(id)).filter((u): u is OwnView => u !== undefined && u.kind !== 'minicommander');
  for (const u of troops) v.plan.set(u.id, key);
  // Lastauksen aikana rannalla olevat saavat uuden jatkokäskyn nousunsa mukana, kyydissä olevat käskyn, joka alkaa maissa.
  const now = v.phase === 'board' ? troops.filter((u) => u.aboard) : troops;
  if (now.length > 0) m.game.command({ unitIds: now.map((u) => u.id), kind: 'attack', points: [v.goal] });
  if (v.phase === 'board') for (const u of troops) { const sid = v.seat.get(u.id); if (!u.aboard && sid !== undefined) boardShip(m, [u], sid, key); }
}

function stepVoyage(m: Mind, nav: Naval, v: Voyage): void {
  const own = ownMap(m);
  // Uponneet laivat ja kaatuneet matkustajat pois.
  v.ships = v.ships.filter((id) => own.has(id));
  v.riders = v.riders.filter((id) => own.has(id));
  for (const [id, s] of v.seat) if (!own.has(id) || !own.has(s)) v.seat.delete(id);
  if (v.mini && v.phase !== 'ashore' && !own.has(v.mini) && v.riders.length > 0) leaderless(m, v, own);
  if (v.riders.length === 0 || (v.ships.length === 0 && v.phase !== 'ashore')) { finishVoyage(m, nav, v); return; }
  if (v.phase === 'board') { stepBoard(m, nav, v, own); return; }
  if (v.phase === 'sail') { stepSail(m, nav, v, own); return; }
  stepAshore(m, nav, v, own);
}

function stepBoard(m: Mind, nav: Naval, v: Voyage, own: Map<number, OwnView>): void {
  const aboard = v.riders.filter((id) => own.get(id)?.aboard === v.seat.get(id));
  const late = m.tick > v.due;
  if (aboard.length < v.riders.length && !late) {
    // Nousu katkesi (laiva oli vielä matkalla tai liian kaukana rannasta): uusi yritys.
    if ((m.tick - v.at) % (8 * SECOND) < m.skill.pace) {
      for (const sid of v.ships) {
        const lost = v.riders.filter((id) => v.seat.get(id) === sid && !own.get(id)?.aboard).map((id) => own.get(id)!).filter((u) => u.live && (u.state === 'idle' || u.state === 'blocked') && !u.awaiting);
        for (const u of lost) boardShip(m, [u], sid, v.plan.get(u.id) ?? '[]');
      }
    }
    return;
  }
  // Myöhästyneet jäävät rantaan.
  const left = v.riders.filter((id) => !aboard.includes(id));
  if (left.length > 0) {
    m.game.command({ unitIds: left, kind: 'stop', points: [] });
    release(m, left);
    v.riders = aboard;
    for (const id of left) v.seat.delete(id);
  }
  if (aboard.length === 0 || (v.kind === 'settle' && v.site && !aboard.some((id) => own.get(id)?.kind === 'worker')) || (v.kind === 'flee' && !aboard.some((id) => own.get(id)?.kind === 'commander'))) {
    // Kukaan ei ehtinyt kyytiin: matka perutaan, ja kyytiin ehtineet lasketaan takaisin rantaan.
    for (const sid of v.ships) if (own.get(sid)?.cargo?.length) unload(m, sid, [v.pickup[v.ships.indexOf(sid)] ?? v.back], null);
    finishVoyage(m, nav, v);
    return;
  }
  sail(m, nav, v, own);
}

/** Lastatut laivat lähtevät kohteeseen ja palaavat purun jälkeen telakalle. Tyhjät laivat vapautuvat. */
function sail(m: Mind, nav: Naval, v: Voyage, own: Map<number, OwnView>): void {
  if (v.mini && !v.riders.includes(v.mini)) leaderless(m, v, own); // minikomentaja myöhästyi laivasta
  const loaded: number[] = [], lane = seaLane(m, v.drop[0]);
  let longest = 0;
  v.ships.forEach((sid, i) => {
    if (!v.riders.some((id) => v.seat.get(id) === sid)) return;
    const s = own.get(sid), route = s ? lane(s) : null;
    loaded.push(sid);
    longest = Math.max(longest, route?.length ?? 0);
    unload(m, sid, [v.drop[i] ?? v.drop[0]], v.back, route?.points);
  });
  v.drop = loaded.map((sid) => v.drop[v.ships.indexOf(sid)] ?? v.drop[0]);
  v.pickup = loaded.map((sid) => v.pickup[v.ships.indexOf(sid)] ?? v.pickup[0]);
  v.ships = loaded;
  escortFor(m, nav, v);
  if (v.fliers.length > 0) order(m, v.fliers.map((id) => ({ id })), 'attack', [v.goal], { returnHome: false });
  const far = Math.max(longest, ...v.ships.map((sid, i) => { const s = own.get(sid); return s ? gap(s, v.drop[i]) : 0; }));
  v.phase = 'sail'; v.at = m.tick; v.due = m.tick + Math.round((v.kind !== 'invade' ? far / SAIL_SPEED * 1.8 + 60 : longest > 0 ? far / SAIL_SPEED * 1.15 + 20 : far / SAIL_SPEED * 1.4 + 30) * SECOND); v.idle.clear();
  // Aikaraja on tiukka: ennen se oli 2–4 minuuttia, ja upotettua maihinnousua odotettiin loppuun, ennen kuin seuraava lähti.
  if (v.kind === 'invade') nav.stats.invasions++;
}

const OFF_SHORE = 8;  // näin läheltä vieraan saaren rantaa ei ajeta: jousimies ja torni yltävät laivaan noin 7 ruudun päästä
/**
 * Kuljetusten reitti avomerellä purkupaikalle: vieraiden saarten rannat ja äskettäin nähdyt laivoja ampuvat viholliset kierretään.
 * Suorin reitti kulki saarten rantoja pitkin, ja kaksi jousimiestä välisaaren rannalla upotti saari4:ssä viisi peräkkäistä
 * maihinnousua (docs/VAIHE6.md, Saariston maihinnousut 2). Palauttaa haun, joka antaa laivan välipisteet ja matkan ruutuina.
 */
export function seaLane(m: Mind, drop: Vec): (ship: Vec) => { points: Vec[]; length: number } {
  const N = m.mapSize, is = m.isles!, own = ownIsles(m), sea = new Uint8Array(N * N), extra = new Uint8Array(N * N);
  const depth = new Uint8Array(N * N).fill(255), queue: number[] = [];
  for (let t = 0; t < sea.length; t++) {
    const k = is.walk[t], wet = k === T.WATER || k === T.ICE;
    sea[t] = wet ? T.GRASS : T.MOUNTAIN;
    if (!wet && !own.has(is.id[t])) { depth[t] = 0; queue.push(t); }
  }
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head]!, d = depth[t]!, x = t % N;
    if (d >= OFF_SHORE) continue;
    for (const n of [x > 0 ? t - 1 : -1, x < N - 1 ? t + 1 : -1, t - N, t + N]) if (n >= 0 && n < depth.length && depth[n] === 255) { depth[n] = d + 1; queue.push(n); }
  }
  for (let t = 0; t < sea.length; t++) if (depth[t]! <= OFF_SHORE) extra[t] = 15;
  const danger = (p: Vec, r: number, by: number): void => {
    for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(N - 1, p.y + r); y++) for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(N - 1, p.x + r); x++) {
      if (gap({ x: x + 0.5, y: y + 0.5 }, p) <= r) extra[y * N + x] = Math.min(200, extra[y * N + x]! + by);
    }
  };
  for (const f of m.foes.values()) if (hitsSea(f.kind) && m.tick - f.tick < 4 * MINUTE) danger(f, isShip(f.kind) ? 11 : 8.5, 25);
  for (const b of m.foeBuildings.values()) if (SEA_TOWER[b.kind] !== undefined) danger(centreOf(b), SEA_TOWER[b.kind]! + 2, 40);
  const field = explore(sea, drop, extra);
  return (ship) => {
    const tiles = trace(field, openNear(sea, ship)).reverse(), points: Vec[] = [];
    for (let i = 9; i < tiles.length - 7; i += 9) points.push(pointOf(tiles[i]!, N));
    // Matka ruutuina: vinoaskel on 1,41 ruutua. Arvio 1,15 ruutua askelta kohti alitti vinon väylän pituuden viidenneksellä, ja
    // ajoissa oleva laiva tulkittiin myöhästyneeksi (stepSail). Suoralla väylällä arvio pysyy ennallaan, ettei aikaraja kiristy.
    let real = 0;
    for (let i = 1; i < tiles.length; i++) real += tiles[i]! % N !== tiles[i - 1]! % N && Math.floor(tiles[i]! / N) !== Math.floor(tiles[i - 1]! / N) ? Math.SQRT2 : 1;
    return { points, length: Math.max(tiles.length * 1.15, real) };
  };
}

/** Laiva purkaa kyydissä olevat rantaan ja jatkaa sitten after-pisteeseen. via = välipisteet, joita pitkin se myös palaa. */
function unload(m: Mind, ship: number, drop: Vec[], after: Vec | null, via: Vec[] = []): void {
  const steps: QueueStep[] = [{ kind: 'unload', points: [drop[drop.length - 1]] }];
  if (after) steps.push({ kind: 'move', points: [...[...via].reverse(), after] });
  if (via.length > 0) { m.game.command({ unitIds: [ship], kind: 'move', points: via, then: steps }); return; }
  m.game.command({ unitIds: [ship], kind: 'unload', points: [drop[drop.length - 1]], then: steps.slice(1) });
}

/**
 * Maihinnousun saattajat (Skill.landing: 'bare' = ei saattajia, 'escorted' = hävittäjälaivat, 'cleared' = lisäksi lippulaiva;
 * taistelulaivat ovat jo tyhjentäneet rannan, shoreGate). Myös vaikean kuninkaan pako saatetaan. Ks. fleet.ts.
 */
export function escortFor(m: Mind, nav: Naval, v: Voyage): void { escortVoyage(m, nav, v); }

function stepSail(m: Mind, nav: Naval, v: Voyage, own: Map<number, OwnView>): void {
  let busy = 0;
  v.ships.forEach((sid, i) => {
    const s = own.get(sid);
    if (!s || !(s.cargo?.length)) return;
    // Laiva on pimeässä (vanha tieto), mutta sen matkustajat näkyvät maissa: purku on tehty.
    const seated = v.riders.filter((id) => v.seat.get(id) === sid).map((id) => own.get(id));
    if (!s.live && seated.length > 0 && seated.every((u) => u && u.live && !u.aboard)) return;
    // Joku kyydistä on jo rannalla: muut nousevat perässä sekunneissa. Ennen yksikin pimeään jäänyt matkustaja piti
    // koko joukon rannalla ilman johtoa aikarajaan asti (saari4: 36 sotilasta kaatui minuutin odotuksen aikana).
    if (v.kind === 'invade' && seated.some((u) => u && u.live && !u.aboard)) {
      const since = v.touch.get(sid) ?? m.tick;
      v.touch.set(sid, since);
      if (m.tick - since >= 5 * SECOND) return;
    }
    // Myöhässä oleva laiva pimeässä on voinut upota: maihin päässeitä ei jätetä odottamaan sitä ilman käskyjä.
    if (v.kind === 'invade' && !s.live && m.tick > v.due && v.riders.some((id) => { const u = own.get(id); return !!u && u.live && !u.aboard; })) return;
    busy++;
    // Pimeässä olevasta laivasta ei tiedetä mitään uutta: se on voinut jo purkaa ja olla paluumatkalla (tai upotettu). Ennen
    // purku todettiin aikarajan jälkeen epäonnistuneeksi, ja tyhjä laiva lähetettiin takaisin vihollisen rannalle uuteen
    // purkupaikkaan. Nyt odotetaan vielä 2 minuuttia, että laiva palaa yhteyteen (unheard ei pidätä uusia maihinnousuja).
    if (!s.live && m.tick <= v.due + 2 * MINUTE) return;
    // Laiva on pysähtynyt lasti kyydissä: purku ei onnistunut (ei rantaa, väärä kartta) tai reitti katkesi.
    const still = s.live && s.state !== 'moving' && !s.awaiting; // maatykillään ampuva kuljetus on tilassa 'fighting', mutta se on perillä
    if (!still) { v.idle.delete(sid); if (m.tick <= v.due) return; }
    const since = v.idle.get(sid) ?? m.tick;
    v.idle.set(sid, since);
    if (m.tick - since < 6 * SECOND && m.tick <= v.due) return;
    v.idle.delete(sid);
    nav.stats.noShore++;
    v.failed.push(v.drop[i]);
    doubtAt(m, v.drop[i]);
    v.tries++;
    if (m.tick > v.due) v.due = m.tick + 120 * SECOND;
    const next = v.tries <= 3 && v.kind !== 'evacuate' && v.kind !== 'rescue'
      ? landings(m, v.isle, 1, v.site ? { x: v.site.x + 1.5, y: v.site.y + 1.5 } : v.goal, (p) => gap(p, v.goal) + gap(p, s) * 0.5, (p) => v.failed.every((f) => gap(f, p) > 6), v.kind === 'invade')[0]
      : undefined;
    if (next) { v.drop[i] = next; unload(m, sid, [next], v.back); return; }
    // Kohteeseen ei päästä: joukot tuodaan takaisin lastauspaikalle.
    v.kind = v.kind === 'invade' || v.kind === 'settle' ? 'rescue' : v.kind;
    v.drop[i] = v.pickup[i] ?? v.back;
    v.isle = isleOf(m, v.drop[i]);
    unload(m, sid, [v.drop[i]], null);
  });
  if (busy > 0) return;
  v.phase = 'ashore'; v.at = m.tick; v.tries = 0;
}

/** Paikka, jossa kartta oli väärässä: vaikea lähettää scoutin katsomaan (scouting.ts). */
function doubtAt(m: Mind, at: Vec): void {
  if (!m.doubts.some((d) => gap(d.at, at) < 8)) m.doubts.push({ at: { x: at.x, y: at.y }, tick: m.tick, checked: false });
  if (m.doubts.length > 12) m.doubts.shift();
}

function stepAshore(m: Mind, nav: Naval, v: Voyage, own: Map<number, OwnView>): void {
  // Pimeässä olevista tieto on vanha (kyydissä): jos laiva on tyhjä, ne ovat maissa, muuten ne ovat kadonneen laivan kyydissä.
  const riders = v.riders.map((id) => own.get(id)!).filter((u) => u && !(u.aboard && (u.live || own.get(v.seat.get(u.id) ?? 0)?.cargo?.length)));
  if (v.kind === 'invade') {
    nav.stats.landings++;
    const troops = riders.filter((u) => isSoldier(u.kind)).concat(v.fliers.map((id) => own.get(id)).filter((u): u is OwnView => u !== undefined));
    finishVoyage(m, nav, v);
    landed(m, nav.war, troops, middle(riders.length > 0 ? riders : troops));
    return;
  }
  if (v.kind === 'settle' && v.site) {
    const built = m.v.buildings.some((b) => isMain(b.kind) && gap(centreOf(b), v.goal) < 9);
    if (built) { nav.stats.settled++; finishVoyage(m, nav, v); return; }
    // Saarella on jo vihollisen päärakennus: paikkaa ei saada, joten sinne ei jäädä yrittämään.
    // settleTarget ohittaa kaivoksen samalla ehdolla, kunnes päärakennuksen tiedetään tuhoutuneen.
    if (foeMainBy(m, v.goal)) {
      finishVoyage(m, nav, v); ferryHome(m, nav, riders, v.isle, 'rescue'); return;
    }
    if (m.tick - v.at < 60 * SECOND) return; // kävely rannasta ja kulta rakentamisen alkuun
    // Paikka ei kelvannut (esimerkiksi kartta oli väärässä): uusi paikka saman kaivoksen luota.
    const site = v.tries < 2 ? mainSite(m, v.isle, v.goal) : null;
    const workers = riders.filter((u) => u.kind === 'worker');
    if (site && workers.length > 0) {
      v.tries++; v.at = m.tick; v.site = site;
      m.game.command({ unitIds: workers.map((u) => u.id), kind: 'build', building: 'main', points: [site] });
      return;
    }
    nav.spots.set(v.isle, v.goal);
    nav.failed.set(v.isle, (nav.failed.get(v.isle) ?? 0) + 1); // ensi kerralla muualle
  }
  if (v.kind === 'flee') nav.stats.flights++;
  finishVoyage(m, nav, v);
}

// ---- Uudet saaret ----

/** Päärakennuksen paikka kaivoksen vierestä samalta saarelta. */
export function mainSite(m: Mind, isle: number, mine: Vec): Vec | null {
  const N = m.mapSize, found: { x: number; y: number; c: number }[] = [];
  for (let y = Math.max(1, Math.floor(mine.y - 9)); y <= Math.min(N - 4, mine.y + 9); y++) {
    for (let x = Math.max(1, Math.floor(mine.x - 9)); x <= Math.min(N - 4, mine.x + 9); x++) {
      const c = { x: x + 1.5, y: y + 1.5 };
      let ok = true;
      for (let dy = -1; dy <= 3 && ok; dy++) for (let dx = -1; dx <= 3 && ok; dx++) {
        const t = m.land[(y + dy) * N + x + dx], inside = dx >= 0 && dy >= 0 && dx < 3 && dy < 3;
        if (inside ? t !== T.GRASS : t === T.BUILDING || t === T.MINE && gap(c, mine) < 3.5) ok = false;
      }
      if (!ok || isleAt(m.isles!, c) !== isle) continue;
      found.push({ x, y, c: 2 * Math.abs(gap(c, mine) - 4.8) });
    }
  }
  found.sort((a, b) => a.c - b.c || a.y - b.y || a.x - b.x);
  for (const s of found.slice(0, 24)) if (m.game.canPlace('main', { x: s.x, y: s.y }) === 'ok') return { x: s.x, y: s.y };
  return null;
}

/** Montako uutta saarta on vallattu tai valtaamassa (omat päärakennukset muilla kuin kotisaarella). */
export function settledIsles(m: Mind): number {
  const home = homeIsle(m), own = ownIsles(m);
  own.delete(home); own.delete(0);
  return own.size;
}

/** Tunnettu vihollisen päärakennus niin lähellä kaivosta, ettei sinne saa omaa. */
const foeMainBy = (m: Mind, mine: Vec): boolean => [...m.foeBuildings.values()].some((b) => isMain(b.kind) && gap(centreOf(b), mine) < 14);

/** Kannattava vapaa saari: kultaa, ei tunnettuja vihollisia, ei liittolaista. Vaikea valtaa rikkaat ensin. */
function settleTarget(m: Mind, nav: Naval): { isle: number; mine: MineSpot; site: Vec } | null {
  const home = homeIsle(m), list = survey(m), base = foeBase(m), settled = settledIsles(m);
  let best: { isle: number; mine: MineSpot; site: Vec } | null = null, score = -Infinity;
  for (const info of list) {
    if (!info || info.id === home || info.mains > 0 || info.foe > 0 || info.ally || info.mines.length === 0) continue;
    const failed = nav.failed.get(info.id) ?? 0;
    if (m.tick - (nav.claimed.get(info.id) ?? -1e9) < 4 * MINUTE || failed >= 2) continue;
    for (const mine of info.mines) {
      if (foePower(m, foesNear(m, mine.at, 14, 2 * MINUTE)) > 40 || foeMainBy(m, mine.at)) continue;
      // Saari, joka on yhtä lähellä vihollista kuin kotia, on kiistanalainen: vaikea uskaltaa sinne, muut vasta myöhemmin.
      // Ensimmäinen saari on aina turvallinen: sen menetys pysäyttäisi talouden kotikullan loppuessa.
      const bold = m.skill.richFirst && settled > 0;
      const far = gap(mine.at, m.home), enemy = gap(mine.at, base), contested = enemy < far * 1.15 ? (bold ? 4 : 14) : 0;
      // Molemmat valitsivat ensin saman rikkaan keskussaaren, ja myöhempi seisoi siellä 3–4 minuuttia ilman päärakennusta.
      const wary = settled === 0 && enemy < far * 1.3 ? 40 : 0;
      const s = (m.skill.richFirst ? mine.gold / 400 : mine.gold / 1500) - far * 0.5 - Math.max(0, 40 - enemy) * 1.2 - contested - wary - failed * 45;
      if (s <= score) continue;
      const site = mainSite(m, info.id, mine.at);
      if (!site) continue;
      best = { isle: info.id, mine, site }; score = s;
    }
  }
  return best;
}

/** Seuraavan saaren valtaus on ajankohtainen (tahti täyttyy minuutin sisällä), ja kannattava vapaa saari on tiedossa. */
export function settleNear(m: Mind): boolean {
  const nav = fleets.get(m), settled = m.isles ? settledIsles(m) : 0;
  return !!nav && !!m.isles && settled < nav.plan && (settled === 0 || minute(m) > settleDue(m, settled) - 1) && settleTarget(m, nav) !== null;
}
/** Minuutti, josta alkaen tason tahti sallii toisen ja sitä seuraavien saarten valtauksen. */
const settleDue = (m: Mind, settled: number): number => m.skill.expandAt + 2.5 + settled * m.skill.expandEvery * 0.5;

/** Kotisaarella on äskettäin nähty uhka. Sivusaaren tai rannikon kahakka ei pysäytä uusien saarten valtaamista. */
function homeThreat(m: Mind, home: number): boolean {
  const spots = m.v.buildings.filter((b) => isleOf(m, centreOf(b)) === home).map(centreOf);
  for (const f of m.foes.values()) {
    if (m.tick - f.tick > 20 * SECOND || !isArmed(f.kind) || !hitsGround(f.kind)) continue;
    if (gap(f, m.home) < 17 || spots.some((p) => gap(f, p) < 9)) return true;
  }
  return false;
}

function planSettle(m: Mind, nav: Naval): void {
  nav.nextSettle = m.tick + 5 * SECOND;
  nav.saving = false; nav.settler = false;
  const hold = (why: string): void => { nav.stats.holds[why] = (nav.stats.holds[why] ?? 0) + 1; };
  // Valtausmatka, josta ei kuulu mitään (laiva upotettu), ei pysäytä uusia valtauksia eikä työläisten siirtoja.
  const list = survey(m), home = homeIsle(m), settled = settledIsles(m), twin = m.skill.richFirst && settled > 0;
  const under = nav.voyages.filter((v) => v.kind === 'settle' && !unheard(m, v)).length;
  if (under > (twin ? 1 : 0) || nav.voyages.some((v) => v.kind === 'flee') || !m.main) { hold('underway'); return; }
  const homeGold = (list[home]?.mines.length ?? 0) > 0;
  // Kultaa, jota voi vielä kaivaa (saaret, joilla on valmis päärakennus). Kun se on vähissä, uuteen päärakennukseen
  // säästetään aina: ilman kultaa peli on menetetty.
  const income = sum(list.filter((i) => i && i.readyMains > 0), (i) => sum(i.mines, (o) => o.gold));
  const low = Math.max(2500, digAhead(m));
  if (income < low) nav.saving = true;
  // Kotisaaren kulta on lopussa: työläiset ensin saarelle, jolla kultaa jo kaivetaan.
  if (!homeGold && relocate(m, nav, home)) { hold('relocate'); return; }
  if (m.idleIsles.length > 0 && rehome(m, nav)) { hold('rehome'); return; }
  if (settled >= nav.plan && income >= low) { nav.expand = false; nav.saving = false; hold('plan'); return; }
  if (m.tick - m.alarm < 20 * SECOND && homeThreat(m, home)) { hold('alarm'); return; }
  // Toinen ja myöhemmät saaret vasta, kun edellinen on pystyssä ja talous kestää.
  // Tahti tulee tason laajentumisesta (levels.ts): toinen, kolmas ja neljäs saari: vaikea 9,5 / 11 / 12,5 min, tavallinen 11 / 13 / 15, helppo 12.
  // Vaikea saa ensimmäisen saaren jälkeen olla kahdella valtausmatkalla yhtä aikaa (twin), eikä odota edellistä työmaata.
  if (settled > 0 && income >= low && (minute(m) < settleDue(m, settled) || (!twin && list.some((i) => i && i.id !== home && i.mains > i.readyMains)))) { hold('pace'); return; }
  const target = settleTarget(m, nav);
  nav.expand = target !== null && settled === 0;
  if (!target) { nav.saving = false; hold('noTarget'); return; } // ei tiedossa olevaa saarta: joukot saavat kullan
  const homeWorkers = m.workers.filter((u) => u.live && isleOf(m, u) === home && u.job !== 'build' && u.job !== 'repair');
  const want = m.skill.settlers;
  if (homeWorkers.length < want + (homeGold ? 3 : 0) || ownCount(m, 'shipyard') === 0) { hold('workers'); return; }
  // Päärakennukseen säästetään: koulutus ei käytä näitä varoja.
  const { gold, wood } = m.v.resources, main = BUILDINGS.main.cost;
  nav.settler = gold > main.gold * 0.5;
  // Matkalla olevan retken päärakennusta ei vähennetä: kultaa kertyy purjehduksen aikana. Kummankin hinnan vaatiminen
  // ei auttanut vaikeaa (docs/VAIHE6.md, Laajentuminen Saaristossa).
  if (gold - (m.reserve.gold - m.pledge.gold) < main.gold || wood - (m.reserve.wood - m.pledge.wood) < main.wood) { nav.saving = true; hold('money'); return; }
  const fleet = freeShips(m, nav, m.home);
  if (fleet.length === 0) { nav.saving = true; hold('ship'); return; }
  const workers = homeWorkers.sort((a, b) => Number(!!a.carrying) - Number(!!b.carrying) || gap(a, fleet[0]) - gap(b, fleet[0]) || a.id - b.id).slice(0, want);
  const guards = homeTroops(m, nav.war).filter((u) => canBoard(u.kind) && !flies(u.kind) && isleOf(m, u) === home && u.hp > u.maxHp * 0.6)
    .sort((a, b) => guardRank(a) - guardRank(b) || a.id - b.id).slice(0, m.skill.guards);
  const drop = landings(m, target.isle, 1, { x: target.site.x + 1.5, y: target.site.y + 1.5 }, (p) => gap(p, target.site) + gap(p, m.home) * 0.05);
  // Vartijat jäävät rantaan: työmaalla tai sen poikki kulkeva estäisi rakentamisen.
  const site = target.site;
  const v = embark(m, nav, 'settle', [...workers, ...guards], fleet.slice(0, 1), { isle: target.isle, goal: target.mine.at, drop, site },
    (u) => (u.kind === 'worker' ? [{ kind: 'build', building: 'main', points: [site] }] : []));
  nav.spots.set(target.isle, target.mine.at);
  if (!v) { nav.claimed.set(target.isle, m.tick - 3 * MINUTE); hold('noDrop'); return; }
  nav.claimed.set(target.isle, m.tick);
  nav.stats.settles++;
}
const GUARD_RANK: Partial<Record<string, number>> = { archer: 0, shieldBearer: 1, spearman: 1, swordsman: 2, centaur: 2, cavalry: 3 };
const guardRank = (u: OwnView): number => GUARD_RANK[u.kind] ?? 5;

/** Kotisaaren kaivokset ovat tyhjiä: ylimääräiset työläiset viedään saarelle, jonka kaivoksessa on tilaa. */
function relocate(m: Mind, nav: Naval, home: number): boolean {
  const list = survey(m), own = ownIsles(m);
  const target = least(list.filter((i) => i && i.id !== home && own.has(i.id) && i.readyMains > 0 && i.mines.length > 0 && i.foe === 0), (i) => gap(i.centre, m.home));
  if (!target) return false;
  const there = m.workers.filter((u) => isleOf(m, u) === target.id).length;
  const spare = m.workers.filter((u) => u.live && isleOf(m, u) === home && u.job !== 'build' && u.job !== 'repair' && !u.carrying);
  const move = Math.min(spare.length - 3, 12 - there, CAPACITY);
  if (move < 2) return false;
  const fleet = freeShips(m, nav, m.home);
  if (fleet.length === 0) return true;
  const mine = least(target.mines, (o) => gap(o.at, m.home))!;
  const drop = landings(m, target.id, 1, mine.at, (p) => gap(p, mine.at));
  if (embark(m, nav, 'settle', spare.slice(0, move), fleet.slice(0, 1), { isle: target.id, goal: mine.at, drop }, () => [{ kind: 'gather', points: [mine.at] }])) nav.stats.settles++;
  return true;
}

/**
 * Saarelta, jolla vapaille työläisille ei ole kultaa eikä puuta (kaivos täynnä, rikkaalla saarella ei metsää; economy.ts),
 * jouten olevat viedään omalle saarelle, jonka kaivoksessa on tilaa. Muuten ne seisoivat siellä ottelun loppuun ja veivät
 * ruokaa joukoilta.
 */
function rehome(m: Mind, nav: Naval): boolean {
  const list = survey(m), own = ownIsles(m), busy = busyIds(nav);
  const room = (isle: number): { at: Vec; free: number } | null => {
    let best: { at: Vec; free: number } | null = null;
    for (const o of m.v.mines) {
      const at = { x: o.x + (o.size ?? 2) / 2, y: o.y + (o.size ?? 2) / 2 }, free = o.maxWorkers - o.workers;
      if (o.gold > 0 && free > 0 && isleOf(m, at) === isle && (!best || free > best.free)) best = { at, free };
    }
    return best;
  };
  for (const from of m.idleIsles) {
    const idle = m.workers.filter((u) => u.live && u.job === null && (u.state === 'idle' || u.state === 'blocked') && !u.aboard && !u.carrying && !busy.has(u.id) && isleOf(m, u) === from);
    if (idle.length < 2) continue;
    const at = middle(idle);
    let target: { isle: number; mine: { at: Vec; free: number } } | null = null, cost = Infinity;
    for (const i of list) {
      if (!i || i.id === from || !own.has(i.id) || i.readyMains === 0 || i.foe > 0 || m.idleIsles.includes(i.id)) continue;
      const mine = room(i.id), c = mine ? gap(i.centre, at) : Infinity;
      if (mine && c < cost) { target = { isle: i.id, mine }; cost = c; }
    }
    if (!target) continue;
    const fleet = freeShips(m, nav, at);
    if (fleet.length === 0) return false;
    const mine = target.mine.at, drop = landings(m, target.isle, 1, mine, (p) => gap(p, mine));
    return embark(m, nav, 'settle', idle.slice(0, Math.min(CAPACITY, target.mine.free + 2)), fleet.slice(0, 1), { isle: target.isle, goal: mine, drop }, () => [{ kind: 'gather', points: [mine] }]) !== null;
  }
  return false;
}

// ---- Maihinnousu ja paluu ----

const GROUP = 14; // näin lähellä ensimmäistä laivaa muut purkavat
/**
 * Maihinnousun paikat: kohteen saaren ranta noin 12 ruudun päässä kohteesta, tornien kantaman ja vihollisen telakan ulkopuolella.
 * Kaikki laivat purkavat samaan paikkaan. Ennen paikat hajaantuivat kehäksi kohteen ympärille jopa 30 ruudun päähän toisistaan,
 * ja kymmenen sotilaan ryhmät kaatuivat yksitellen (docs/VAIHE6.md, Saariston maihinnousut 2).
 */
export function landingBeaches(m: Mind, isle: number, goal: Vec, count: number, from: Vec): Vec[] {
  const yards = [...m.foeBuildings.values()].filter((b) => b.kind === 'shipyard').map(centreOf);
  const risk = (p: Vec): number => towersNear(m, p, 10).length * 30 + foePower(m, foesNear(m, p, 9, 2 * MINUTE)) / 15 + (yards.some((c) => gap(c, p) < 12) ? 25 : 0);
  const first = landings(m, isle, 1, goal, (p) => Math.abs(gap(p, goal) - 12) + risk(p) + gap(p, from) * 0.08, null, true)[0];
  if (!first || count <= 1) return first ? [first] : [];
  const field = fieldFrom(m, 'purku', first);
  return landings(m, isle, count, goal, (p) => (gap(p, first) > GROUP ? Infinity : gap(p, first) + risk(p) * 0.3), (p) => distanceTo(field, p) < GROUP * 1.6, true);
}

/**
 * Matka, josta ei kuulu mitään: perillä olon aikaraja on mennyt, eikä yhteyttä ole yhteenkään sen laivaan (yleensä
 * upotettu matkalla). Se ei pidätä seuraavaa maihinnousua eikä valtausta: muuten armeija odotti kotona täyden ruoan kanssa
 * jopa kymmenen minuuttia, kunnes purkuyritykset oli käyty läpi, ja kulta kertyi käyttämättä. Laivat ja matkustajat pysyvät
 * matkalla (eivät mene uuteen).
 */
function unheard(m: Mind, v: Voyage): boolean {
  if (v.phase !== 'sail' || (m.tick <= v.due && v.tries === 0)) return false;
  return v.ships.every((id) => !m.v.own.some((u) => u.id === id && u.live));
}

/** Sodan koukku: joukot (ja minikomentaja) laivoihin ja kohteen saaren rannalle. Odotuksen syyt kirjataan (stats.waits). */
function cross(m: Mind, nav: Naval, troops: OwnView[], goal: Vec): 'took' | 'wait' | 'no' {
  const why: string[] = [];
  const r = crossing(m, nav, troops, goal, why);
  if (r === 'wait') nav.stats.waits[why[0] ?? '?'] = (nav.stats.waits[why[0] ?? '?'] ?? 0) + 1;
  return r;
}
function crossing(m: Mind, nav: Naval, troops: OwnView[], goal: Vec, why: string[]): 'took' | 'wait' | 'no' {
  const w = nav.war;
  const at = middle(troops), from = isleOf(m, at), to = isleNear(m, goal);
  if (from === 0) return 'no';
  if (to === 0) { why.push('unknownIsle'); return 'wait'; } // kohteen saari ei ole tiedossa: odotetaan tiedustelua
  if (to === from) return 'no';
  if (nav.voyages.some((v) => v.kind === 'invade' && !unheard(m, v))) { why.push('sailing'); return 'wait'; } // edellinen maihinnousu on vielä matkalla
  // Ensin uusi saari: kotisaaren kulta loppuu nopeasti.
  if (nav.expand && minute(m) < 16 && w.phase === 'home') { why.push('expand'); return 'wait'; }
  const fleet = freeShips(m, nav, at);
  if (nav.settler && w.phase === 'home') fleet.pop(); // yksi laiva jää uuden saaren valtaukselle
  if (fleet.length === 0) { why.push('noShips'); return 'wait'; }
  let crew = troops;
  if (w.phase === 'home' && glutted(m)) {
    const ids = new Set(troops.map((u) => u.id));
    crew = troops.concat(homeTroops(m, w).filter((u) => !ids.has(u.id) && u.hp > u.maxHp * 0.5));
  }
  const walkers = crew.filter((u) => canBoard(u.kind) && !flies(u.kind) && isleOf(m, u) === from && !u.aboard);
  const fliers = troops.filter((u) => flies(u.kind) && u.live);
  // Minikomentaja ensimmäiseen laivaan: laivat ja maihin nousseet tottelevat silloin heti.
  const mini = least(m.minis.filter((u) => u.live && isleOf(m, u) === from && gap(u, at) < 22 && u.hp > u.maxHp * 0.5), (u) => gap(u, at));
  const room = fleet.length * CAPACITY - (mini ? 1 : 0);
  const picked: OwnView[] = [];
  let slots = 0;
  for (const u of [...walkers].sort((a, b) => valueOf(b.kind, m.v.faction) - valueOf(a.kind, m.v.faction) || a.id - b.id)) {
    if (slots + cargoSize(u.kind) > room) continue;
    picked.push(u); slots += cargoSize(u.kind);
  }
  if (picked.length === 0) { why.push('noRiders'); return fliers.length > 0 ? 'no' : 'wait'; }
  // Vaikea: taistelulaivat tyhjentävät purkupaikan ensin (ja lähtevät jo, kun laivoja vielä odotetaan).
  if (m.skill.landing === 'cleared' && w.phase === 'home') {
    const early = landingBeaches(m, to, goal, 1, at)[0];
    if (early && shoreGate(m, nav, to, early, true) === 'wait') { why.push('clearing'); return 'wait'; }
  }
  // Uusi hyökkäys lähtee vasta, kun laivoja on ainakin kaksi (helpolla yksi) ja ne ovat lähes täynnä: pieni maihinnousu
  // hukkuu tornien ja kotijoukkojen alle, eikä apua tule nopeasti. Apujoukot käynnissä olevaan hyökkäykseen lähtevät heti.
  // Odotus lasketaan siitä, kun valmis aalto alkoi odottaa laivoja, eikä sodan vaiheen alusta: kotona oltiin yleensä jo yli
  // 3 minuuttia, joten jokainen maihinnousu lähti yhdellä vapaalla laivalla ja hukkui, ja armeija jäi kotiin täyden ruoan kanssa.
  const all = slotsOf(walkers), minShips = Math.max(1, Math.min(nav.shipGoal, Math.ceil(all * 0.8 / CAPACITY)));
  const broke = m.v.resources.gold < 100; // kultaa ei ole: odottaminen ei kasvata armeijaa
  if (w.phase === 'home' && !m.beaten && !broke && (fleet.length < minShips || slots < Math.min(all, minShips * CAPACITY) * 0.75)) {
    if (m.tick - nav.waitSeen > 30 * SECOND) nav.waitFrom = m.tick;
    nav.waitSeen = m.tick;
    if (m.tick - nav.waitFrom <= 3 * MINUTE) { why.push('fewShips'); return 'wait'; }
  }
  const need = Math.ceil((slots + (mini ? 1 : 0)) / CAPACITY), fleetUsed = fleet.slice(0, need);
  const drop = landingBeaches(m, to, goal, fleetUsed.length, at);
  if (drop.length === 0) { why.push('noDrop'); return 'wait'; }
  // Reitin varrella on nähty vihollisen sota-aluksia: oma laivasto upottaa ne ensin (fleet.ts, sweepGate), enintään 3 minuuttia.
  if (w.phase === 'home') {
    if (sweepGate(m, nav, at, drop[0]) === 'wait') {
      if (m.tick - nav.seaSeen > 30 * SECOND) nav.seaFrom = m.tick;
      nav.seaSeen = m.tick;
      if (m.tick - nav.seaFrom <= 3 * MINUTE) { why.push('sea'); return 'wait'; }
    }
    endSweep(m, nav);
  }
  const riders = mini ? [mini, ...picked] : picked;
  // Minikomentajan kanssa joukko kokoontuu ensin rantaan, ja sota (landed) johtaa sen kohteeseen yhdessä: suoraan kohteeseen
  // käsketyt jonottivat vihollisen joukkojen eteen yksi kerrallaan.
  const v = embark(m, nav, 'invade', riders, fleetUsed, { isle: to, goal, drop }, (u) => (u.kind === 'minicommander' ? [] : [{ kind: 'attack', points: [mini ? toward(drop[0], goal, 3) : goal] }]), fliers);
  if (!v) { why.push('noEmbark'); return 'wait'; }
  nav.waitSeen = -1e9; nav.seaSeen = -1e9; // seuraava aalto odottaa omat laivansa alusta
  return 'took';
}

/** Sodan koukku: vieraalla saarella oleva joukko palaa kotiin laivalla. */
function strand(m: Mind, nav: Naval, force: OwnView[], at: Vec): boolean {
  const here = isleOf(m, at), home = homeIsle(m);
  if (here === 0 || here === home) return false;
  const minis = m.minis.filter((u) => isleOf(m, u) === here && gap(u, at) < 20);
  ferryHome(m, nav, [...minis, ...force].filter((u) => isleOf(m, u) === here), here, 'evacuate');
  return true;
}

/** Joukot saarelta kotiin. Ilman vapaata laivaa ne kootaan rantaan odottamaan (planRescue hakee ne myöhemmin). */
function ferryHome(m: Mind, nav: Naval, units: OwnView[], isle: number, kind: 'evacuate' | 'rescue'): boolean {
  const walkers = units.filter((u) => canBoard(u.kind) && !flies(u.kind) && !u.aboard);
  if (walkers.length === 0) return false;
  const at = middle(walkers), fleet = freeShips(m, nav, at), home = homeIsle(m);
  const need = Math.ceil(slotsOf(walkers) / CAPACITY);
  const homeYard = least(ready(m, 'shipyard'), (b) => gap(centreOf(b), m.home));
  const anchor = homeYard ? centreOf(homeYard) : m.home;
  const drop = landings(m, home, Math.max(1, Math.min(need, fleet.length)), anchor, (p) => gap(p, anchor));
  if (fleet.length === 0 || drop.length === 0) {
    // Odotetaan rannassa, kauempana vihollisista.
    const spot = beaches(m, isle, 1, (p) => gap(p, at) - Math.min(20, gap(p, foeBase(m))) * 0.3)[0];
    if (spot) order(m, walkers, 'move', [spot], { returnHome: false });
    return false;
  }
  const v = embark(m, nav, kind, walkers, fleet.slice(0, need), { isle: home, goal: anchor, drop }, () => []);
  if (!v) return false;
  if (kind === 'evacuate') nav.stats.evacuations++; else nav.stats.rescues++;
  return true;
}

const SPARE_MIN = 4; // vähemmän ylimääräisiä sotilaita ei haeta omalta sivusaarelta

/** Saarille jääneet (ei tehtävää) haetaan kotiin. Omalle sivusaarelle jätetään työläiset ja vartijat. */
function planRescue(m: Mind, nav: Naval): void {
  nav.nextRescue = m.tick + 15 * SECOND;
  if (nav.voyages.some((v) => v.kind === 'rescue' || v.kind === 'evacuate' || v.kind === 'flee' || (v.kind === 'invade' && v.phase === 'board'))) return;
  const own = ownIsles(m), busy = busyIds(nav), w = nav.war, home = homeIsle(m);
  const groups = new Map<number, OwnView[]>();
  for (const u of m.v.own) {
    if (u.thrall || u.aboard || busy.has(u.id) || m.held.has(u.id) || w.force.has(u.id) || isGone(m, u)) continue;
    if (!(isSoldier(u.kind) || u.kind === 'worker' || u.kind === 'minicommander') || !canBoard(u.kind) || flies(u.kind)) continue;
    if ((u.live && u.state !== 'idle' && u.state !== 'blocked') || (nav.tries.get(u.id) ?? 0) >= 2) continue;
    const isle = isleOf(m, u);
    if (isle === 0 || isle === home || (own.has(isle) && !isSoldier(u.kind))) continue;
    // Vihollisen saarella käynnissä oleva hyökkäys hoitaa omansa.
    if ((w.phase === 'march' || w.phase === 'siege') && w.force.size > 0 && m.minis.some((o) => isleOf(m, o) === isle)) continue;
    groups.set(isle, [...(groups.get(isle) ?? []), u]);
  }
  for (const [isle, us] of groups) {
    if (!own.has(isle)) continue;
    const main = least(m.v.buildings.filter((b) => isMain(b.kind) && isleOf(m, centreOf(b)) === isle), (b) => gap(centreOf(b), us[0]!));
    const at = main ? centreOf(main) : middle(us);
    const spare = [...us].sort((a, b) => gap(a, at) - gap(b, at) || a.id - b.id).slice(m.skill.guards);
    if (spare.length < SPARE_MIN || foesNear(m, at, 14, MINUTE).length > 0) groups.delete(isle);
    else groups.set(isle, spare);
  }
  // Yksittäisiä ei haeta vihollisen saarelta: laiva (120 kultaa, 140 puuta) upotettiin rantaan lähes joka kerta.
  for (const [isle, us] of groups) if (us.length < 3 && (survey(m)[isle]?.foe ?? 0) > 0) groups.delete(isle);
  const best = least([...groups.entries()], ([, us]) => -us.length);
  if (!best) return;
  // Yritys lasketaan vasta, kun laiva löytyi: muuten laivaa odottavat jäisivät saarelle lopullisesti.
  if (ferryHome(m, nav, best[1], best[0], 'rescue')) for (const u of best[1]) nav.tries.set(u.id, (nav.tries.get(u.id) ?? 0) + 1);
  else nav.nextRescue = m.tick + MINUTE;
}

/** Sodan koukku: kuninkaan etsintä toiselta saarelta, kun omalla ei ole enää etsittävää. */
function hunt(m: Mind, nav: Naval, troops: OwnView[]): boolean {
  if (troops.length === 0) return false;
  const at = middle(troops), here = isleOf(m, at), king = foeKing(m);
  let goal: Vec | null = king && isleNear(m, king) !== here ? { x: king.x, y: king.y } : null;
  if (!goal) {
    // Saari, jolla vihollinen on nähty viimeksi tai jota ei ole katsottu pitkään aikaan.
    const own = ownIsles(m), list = survey(m).filter((i) => i && i.id !== here && !own.has(i.id) && !i.ally && i.tiles > 30);
    const stale = (i: IsleInfo): number => {
      const t = tileAt(i.centre, m.mapSize);
      return Math.min(10, (m.tick - Math.max(0, m.landAt[t])) / MINUTE) + (i.foe > 0 ? 8 : 0) - gap(i.centre, at) / 40;
    };
    const target = least(list, (i) => -stale(i));
    if (!target) return false;
    goal = target.centre;
  }
  if (isleNear(m, goal) === here) return false;
  const r = cross(m, nav, troops, goal);
  return r !== 'no';
}

export function seaHooks(nav: Naval): SeaHooks {
  return {
    parted,
    cross: (m, _w, troops, goal) => cross(m, nav, troops, goal),
    strand: (m, _w, force, at) => strand(m, nav, force, at),
    hunt: (m, _w, troops) => hunt(m, nav, troops),
  };
}

// ---- Kuningas ----

/** Kuningas on toisella saarella kuin koti (paennut tai jäänyt): sitä ei käsketä kävellen kotiin. */
export const kingAbroad = (m: Mind): boolean => m.isles !== null && m.king !== null && !m.king.aboard && parted(m, m.king, m.home);

/** Turvasaari: oma valmis päärakennus toisella saarella kaukana uhasta. */
function refuge(m: Mind, from: Vec, danger: Vec | null): Vec | null {
  const here = isleOf(m, from);
  const mains = m.v.buildings.filter((b) => isMain(b.kind) && b.progress === 1).map(centreOf)
    .filter((c) => isleOf(m, c) !== here && foesNear(m, c, 14, MINUTE).length === 0 && (!danger || gap(c, danger) > 22));
  return least(mains, (c) => gap(c, from)) ?? null;
}

/**
 * Kuninkaan pako meritse: tavallinen pakenee yksin, vaikea vain saattajien kanssa (paitsi hätätilassa), helppo ei koskaan.
 * Palauttaa true, kun kuningasta ohjataan täältä (puolustus ei silloin käske sitä).
 */
export function fleeBySea(m: Mind, nav: Naval, threat: Threat | null): boolean {
  if (!m.isles) return false;
  const going = nav.voyages.find((v) => v.kind === 'flee');
  if (going) return going.phase !== 'ashore';
  const k = m.king;
  if (!threat || !k || k.aboard || m.skill.kingFlight === 'never' || threat.air) return false;
  const close = foesNear(m, k, 9, 2 * SECOND);
  if (close.length === 0) return false;
  const health = k.hp / k.maxHp, theirs = foePower(m, close);
  const friends = powerOf(m, m.soldiers.filter((u) => u.live && gap(u, k) < 9)) + valueOf('commander', m.v.faction) * health;
  const doomed = theirs > friends * 1.6 && threat.power > threat.ours * 1.3 && (health < 0.6 || close.some((f) => gap(f, k) < 3));
  if (!doomed) return false;
  return sendKing(m, nav, threat.at, health < 0.35);
}

/** Kuningas on saarella, jolla ei ole omaa päärakennusta, ja toisella on: se viedään sinne. */
function strandedKing(m: Mind, nav: Naval): void {
  const k = m.king;
  if (!k || k.aboard || m.skill.kingFlight === 'never' || m.tick - m.alarm < 8 * SECOND) return;
  const info = survey(m)[isleOf(m, k)];
  if (!info || info.readyMains > 0 || info.mains > 0) return;
  sendKing(m, nav, null, true);
}

function sendKing(m: Mind, nav: Naval, danger: Vec | null, urgent: boolean): boolean {
  const k = m.king!, dest = refuge(m, k, danger);
  if (!dest) return false;
  const here = isleOf(m, k), field = fieldFrom(m, 'king', k);
  const shore = beaches(m, here, 1, (p) => gap(p, k), (p) => reaches(field, p) && gap(p, k) < 16)[0];
  if (!shore) return false;
  const ship = freeShips(m, nav, shore).find((s) => gap(s, shore) < 30);
  if (!ship) return false;
  // Vaikea ottaa saattajat mukaan (tai lähtee yksin vain hätätilassa).
  const escorts = m.skill.kingFlight === 'escorted'
    ? m.soldiers.filter((u) => u.live && canBoard(u.kind) && !flies(u.kind) && gap(u, k) < 10 && u.hp > u.maxHp * 0.4).sort((a, b) => gap(a, k) - gap(b, k) || a.id - b.id).slice(0, 6)
    : [];
  if (m.skill.kingFlight === 'escorted' && escorts.length === 0 && !urgent) return false;
  const drop = landings(m, isleOf(m, dest), 1, dest, (p) => gap(p, dest));
  return embark(m, nav, 'flee', [k, ...escorts], [ship], { isle: isleOf(m, dest), goal: dest, drop }, (u) => (u.kind === 'commander' ? [{ kind: 'move', points: [dest] }] : [{ kind: 'move', points: [dest] }])) !== null;
}

// ---- Puolustus ----

/**
 * Vihollisen kuljetuslaiva oman saaren lähellä: maihinnousua odotetaan lähimmälle rannalle. Kotijoukot siirtyvät sinne,
 * ja talous rakentaa tornit sen puolelle (m.shore). Vain nähdyt laivat lasketaan (myös piirroksista, joten väärennös voi harhauttaa).
 */
function watchShores(m: Mind, nav: Naval, threat: Threat | null): void {
  if (m.tick - nav.watchAt < 5 * SECOND) return;
  nav.watchAt = m.tick;
  const own = ownIsles(m), w = nav.war;
  let best: { at: Vec; isle: number; d: number } | null = null;
  for (const f of m.foes.values()) {
    // Kuljetus (maihinnousu), taistelulaiva tai lippulaiva (rannan pommitus): tornit sille puolelle.
    if ((f.kind !== SHIP && f.kind !== 'battleship' && f.kind !== 'flagship') || m.tick - f.tick > 30 * SECOND) continue;
    for (const isle of own) {
      const spot = beaches(m, isle, 1, (p) => gap(p, f))[0];
      if (!spot) continue;
      const d = gap(spot, f);
      if (d < 22 && (!best || d < best.d)) best = { at: spot, isle, d };
    }
  }
  if (!best) { if (m.shore && m.tick - nav.askedAt > 3 * MINUTE) m.shore = null; return; }
  m.shore = best.at; nav.askedAt = m.tick;
  if (best.d < 14) m.alarm = m.tick;
  if (threat || w.phase !== 'home' || best.isle !== homeIsle(m)) return;
  const troops = homeTroops(m, w).filter((u) => u.state !== 'fighting' && gap(u, best!.at) > 6 && isleOf(m, u) === best!.isle);
  order(m, troops.slice(0, Math.max(4, Math.ceil(troops.length * 0.6))), 'attack', [best.at], { returnHome: true });
}

/**
 * Vapaa kuljetuslaiva, josta ei ole kuulunut 40 sekuntiin (esimerkiksi jäänyt purun jälkeen vieraalle rannalle), kutsutaan
 * kotitelakalle: maihinnousu ja valtaus ottavat vain yhteydessä olevat laivat (freeShips), joten muuten se jäi pois käytöstä
 * loppuottelun ajaksi. Käsky kulkee lähetillä tai kyyhkyllä; upotetusta laivasta saadaan näin tieto (isGone). Samaa laivaa kutsutaan
 * uudestaan aikaisintaan 2 minuutin päästä.
 */
function recallShips(m: Mind, nav: Naval): void {
  const yard = least(ready(m, 'shipyard'), (b) => gap(centreOf(b), m.home));
  if (!yard || m.tick % (10 * SECOND) >= m.skill.pace) return;
  const busy = busyIds(nav), home = anchorage(m) ?? centreOf(yard);
  const lost = ships(m).filter((u) => !u.live && !busy.has(u.id) && !(u.cargo?.length) && m.tick - u.seenAt > 40 * SECOND && gap(u, home) > 12
    && m.tick - (nav.recalled.get(u.id) ?? -1e9) > 2 * MINUTE);
  for (const u of lost) nav.recalled.set(u.id, m.tick);
  if (lost.length > 0) order(m, lost, 'move', [home]);
  bringBack(m, nav, busy, home);
}

/**
 * Lastattu laiva, jolla ei ole enää matkaa: matka peruttiin, kun laiva oli pimeässä eikä sen lastista tiedetty (stepBoard), tai
 * purku jäi kesken. Tyhjiä laivoja etsivät (freeShips, recallShips) ohittivat sen, ja joukot jäivät kyytiin loppuottelun ajaksi
 * (saari4: 25 sotilasta 9 minuuttia). Lasti puretaan kotirantaan.
 */
function bringBack(m: Mind, nav: Naval, busy: ReadonlySet<number>, home: Vec): void {
  const laden = ships(m).filter((u) => !busy.has(u.id) && u.cargo?.length && !u.awaiting && (u.live ? u.state !== 'moving' : m.tick - u.seenAt > 40 * SECOND) && m.tick - (nav.recalled.get(u.id) ?? -1e9) > MINUTE);
  if (laden.length === 0) return;
  const drop = landings(m, homeIsle(m), laden.length, home, (p) => gap(p, home));
  laden.forEach((u, i) => { const at = drop[i] ?? drop[0]; if (at) { nav.recalled.set(u.id, m.tick); unload(m, u.id, [at], home); } });
}

/** Vaurioituneet laivat korjataan telakalla: ne ovat koneita eivätkä parane itsestään. */
function repairShips(m: Mind, nav: Naval): void {
  // Korjaus auttoi: merkintä pois, jotta myöhemmin uudestaan vaurioitunut laiva voidaan taas ajaa rantaan.
  for (const u of nav.mended.size > 0 ? m.v.own : []) { const last = nav.mended.get(u.id); if (last && u.hp > last.hp) nav.mended.delete(u.id); }
  if (m.tick - nav.repairAt < 8 * SECOND || m.tick - m.alarm < 10 * SECOND || m.v.resources.gold < 80 || m.workers.some((u) => u.job === 'repair')) return;
  nav.repairAt = m.tick;
  const busy = busyIds(nav), yard = ready(m, 'shipyard')[0];
  if (!yard) return;
  // Kuljetuslaivat ja sota-alukset (vartiossa tai korjattavana telakan edustalla).
  const hurt = m.v.own.filter((u) => isShip(u.kind) && !u.thrall && u.live && !busy.has(u.id) && u.hp < u.maxHp * 0.6 && gap(u, centreOf(yard)) < 10 && u.state === 'idle');
  // Edellinen korjaus ei auttanut: laiva on liian kaukana rannasta. Se ajetaan kerran rantaan, ja sillä välin korjataan muita.
  const fails = (u: OwnView): boolean => { const last = nav.mended.get(u.id); return !!last && u.hp <= last.hp && m.tick - last.tick < 3 * MINUTE; };
  const adrift = hurt.find((u) => fails(u) && !nav.mended.get(u.id)!.moved);
  if (adrift) {
    const at = landings(m, homeIsle(m), 1, m.home, (p) => gap(p, adrift))[0], last = nav.mended.get(adrift.id)!;
    last.moved = true; // rannassa korjausta yritetään heti uudestaan (tick)
    if (at && gap(at, adrift) > 0.5) { last.tick = -1e9; m.game.command({ unitIds: [adrift.id], kind: 'move', points: [at], returnHome: false }); }
    return;
  }
  const broken = least(hurt.filter((u) => !fails(u)), (u) => u.hp / u.maxHp);
  if (!broken) return;
  const worker = least(m.workers.filter((u) => u.live && (u.job === 'gold' || u.job === 'wood') && !u.carrying && sameIsle(m, u, centreOf(yard))), (u) => gap(u, broken));
  if (!worker || gap(worker, broken) >= 25) return;
  nav.mended.set(broken.id, { hp: broken.hp, tick: m.tick, moved: nav.mended.get(broken.id)?.moved ?? false });
  m.game.command({ unitIds: [worker.id], kind: 'repair', targetId: broken.id, points: [] });
}

/** Liittolaisen saari ei ole vihollisen koti. */
function pruneHomes(m: Mind): void {
  for (let i = m.foeHomes.length - 1; i >= 0 && m.foeHomes.length > 1; i--) {
    if (m.v.allyBuildings.some((b) => gap(centreOf(b), m.foeHomes[i]) < 18)) m.foeHomes.splice(i, 1);
  }
}

/** Montako omaa laivaa on (testeille). */
export const shipCount = (m: Mind): number => ships(m).length;
