// Griippiratsastajan laskeutuminen ja nousu, syöksyisku, putoaminen tainnutettuna ja kohteet, jotka lentäjä nappaa (UUDET_JOUKOT.md, luku 4).
import { GRIFFIN } from './data';
import { follow, halt, plan } from './movement';
import { openTo } from './path';
import { centreOfTile } from './places';
import { TPS, inMap, idx, type Vec } from './types';
import { dist, tileOf, vec, type Building, type Order, type Unit, type World } from './world';

const TURN_TICKS = GRIFFIN.turnSeconds * TPS;

/** Voiko tähän ruutuun laskeutua: avointa maata, jota ei peitä metsä, vuori, vesi eikä mikään rakennus (ei edes oma portti). Jäälle saa laskeutua. */
const landable = (w: World, u: Unit, tile: number): boolean => openTo('walk', w.ground[u.team][tile]) && w.occupied[tile] === 0;
const overLand = (w: World, u: Unit): boolean => landable(w, u, tileOf(u, w.mapSize));
const stunned = (w: World, u: Unit): boolean => u.stunUntil > w.tick;

/** Käskyn vaikutus laskeutumiseen. Pelkkä laskeutumiskäsky keskeyttää matkan, ja liikekäsky nostaa maassa olevan ilmaan,
 *  ellei samassa käskyssä käsketä laskeutua perillä. Uudempi käsky voittaa, vaikka lähetit tulisivat eri järjestyksessä. */
export function landingOrder(u: Unit, order: Order): void {
  if (order.land !== undefined && order.seq > u.landSeq) {
    u.landSeq = order.seq;
    u.wantLand = order.land && (order.steps.length > 0 || order.seq >= u.orderSeq);
    if (u.wantLand && order.steps.length === 0 && order.kind !== 'stop') settle(u);
  } else if (order.steps.length > 0 && order.seq > u.landSeq) u.wantLand = false;
}

/** Lopettaa kesken olevan matkan ja taistelun, jotta laskeutuminen alkaa heti. */
function settle(u: Unit): void {
  halt(u);
  u.queue = []; u.active = null; u.current = null; u.area = null; u.finished = null; u.stepDone = false;
  u.followId = 0; u.followLast = null;
  u.target = 0; u.siege = 0; u.engageFrom = null; u.spot = null;
  u.post = vec(u);
}

/** Tainnutettu putoaa maahan, ja veden päälle sulaneelta jäältä tai uuden rakennuksen alta noustaan heti. Kutsutaan askeleen alussa
 *  erillään joukkojen omista vuoroista, jotta tainnutettunakin vuoronsa menettävä putoaa. Metsän, vuoren tai veden yllä tainnutettu jää ilmaan. */
export function stepGriffins(w: World): void {
  for (const u of w.units) {
    if (u.kind !== 'griffinRider' || u.dead || u.aboard !== 0) continue;
    if (u.landed) {
      if (!overLand(w, u)) { u.landed = false; u.wantLand = false; u.turnUntil = 0; }
    } else if (stunned(w, u) && overLand(w, u)) {
      halt(u);
      u.landed = true; u.turnUntil = 0;
    }
  }
}

/** Vie laskeutumista tai nousua eteenpäin. Palauttaa true, kun se vie koko askeleen. */
export function griffinStep(w: World, u: Unit): boolean {
  if (stunned(w, u)) return true;
  const busy = u.active !== null || u.current !== null || u.followId !== 0;
  const down = u.wantLand && !busy; // laskeutua halunnut lentää ensin käskynsä loppuun
  if (u.turnUntil > 0) {
    if (u.landed === down) u.turnUntil = 0; // mieli muuttui kesken kaiken
    else if (w.tick < u.turnUntil) return true;
    else {
      u.turnUntil = 0;
      if (!down || overLand(w, u)) { u.landed = down; u.post = vec(u); }
    }
  }
  if (u.landed === down) return false;
  if (down && !overLand(w, u)) {
    if (!u.goal || !landable(w, u, tileOf(u.goal, w.mapSize))) {
      const spot = landingSpot(w, u);
      if (!spot) { u.wantLand = false; halt(u); u.post = vec(u); return false; }
      plan(w, u, spot);
    }
    u.target = 0; u.siege = 0; u.engageFrom = null;
    if (follow(w, u)) halt(u);
    return true;
  }
  halt(u);
  u.target = 0; u.siege = 0; u.engageFrom = null;
  u.turnUntil = w.tick + TURN_TICKS;
  return true;
}

/** Lähin ruutu, johon mahtuu laskeutumaan, tai null, jos lähistöllä ei ole sellaista. */
function landingSpot(w: World, u: Unit): Vec | null {
  const N = w.mapSize, r = GRIFFIN.landingReach, cx = Math.floor(u.x), cy = Math.floor(u.y);
  let best: Vec | null = null, bestD = Infinity;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (!inMap(x, y, N) || !landable(w, u, idx(x, y, N))) continue;
    const p = centreOfTile(idx(x, y, N), N), d = dist(p, u);
    if (d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/** Ilmasta griippi yltää maajoukkojen lisäksi soutuveneeseen ja viestikyyhkyyn. Laivoihin ja muihin lentäviin se ei osu. */
export const snatches = (u: Unit, t: Unit): boolean => !u.landed && t.aboard === 0 && (t.kind === 'pigeon' || t.rowing);

/** Onko seuraava isku joukkoon syöksyisku: griippi on ilmassa, ja edellisestä syöksystä on kulunut tarpeeksi. */
export const diveReady = (w: World, u: Unit): boolean => u.kind === 'griffinRider' && !u.landed && w.tick >= u.diveAt;

/** Iskun vahinkokerroin. Syöksy kuluu iskuun. Rakennukseen lyödään aina tavallisesti, jolloin syöksy säästyy joukoille. */
export function diveOf(w: World, u: Unit, t: Unit | Building): number {
  if ('builders' in t || !diveReady(w, u)) return 1;
  u.diveAt = w.tick + GRIFFIN.diveSeconds * TPS;
  return GRIFFIN.dive;
}
