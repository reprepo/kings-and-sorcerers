// Viestikyyhky: asuu fortressissa tai castlessa, vie kaukaisille käskyn suoraan lentäen ja palaa kotiin (UUDET_JOUKOT.md, luku 4).
// Käskymatka on sama Courier kuin viestinviejällä (messengers.ts), joten järjestysnumerot, väärennökset ja useat saajat toimivat samoin.
// Kotona odottava on rakennuksen sisällä: Unit.aboard on kotirakennuksen tunnus, joten mikään ei näe sitä eikä osu siihen.
// Omistaja saa palaavalta kyyhkyltä tietää vain, menikö käsky perille (belief.ts, hearPigeon).
import { PIGEON } from './data';
import { searchStep } from './messengers';
import { follow, halt, plan } from './movement';
import { centreOf } from './places';
import { TPS, type BuildingKind, type LetterView, type Vec } from './types';
import { layerOf } from './units';
import { dist, vec, type Building, type Courier, type CourierTarget, type Order, type Unit, type World } from './world';

const HOME_RADIUS = 0.6;

/** Rakennukset, joissa kyyhkyt asuvat. */
export const isLoft = (k: BuildingKind): boolean => k === 'fortress' || k === 'castle';

/** Onko kyyhky kotonaan vapaana. Käskyn saanut voi odottaa kotona aamua. */
export const roosting = (u: Unit): boolean => u.kind === 'pigeon' && u.aboard !== 0;

/** Tuleeko aamu joskus: pysyvä yö pitää kyyhkyt kotona koko ottelun. */
export const dawnComes = (w: World): boolean => !w.climate.isNight || w.climate.dayNight || w.climate.manual;

/** Kyyhky rakennuksen sisään. */
export function settleIn(u: Unit, home: Building): void {
  const at = centreOf(home);
  halt(u);
  u.x = u.px = at.x; u.y = u.py = at.y; u.vx = u.vy = 0;
  u.post = at;
  u.roost = home.id; u.aboard = home.id;
  u.sparedBy = null;
}

/** Kotona olevan kyyhkyn paikka totuusnäkymässä: samassa rakennuksessa asuvat rivissä, jotta ne erottuvat toisistaan. */
export function perchOf(w: World, u: Unit): Vec {
  const mates = w.units.filter((o) => roosting(o) && o.aboard === u.aboard && !o.dead);
  return { x: u.x + (mates.indexOf(u) - (mates.length - 1) / 2) * 0.7, y: u.y };
}

function takeOff(u: Unit): void { u.aboard = 0; halt(u); }

/** Kyyhkyn koti: entinen niin kauan kuin se on pystyssä, muuten lähin oma fortress tai castle. null = kotia ei enää ole. */
function homeOf(w: World, u: Unit): Building | null {
  let best: Building | null = null, bestD = Infinity;
  for (const b of w.buildings) {
    if (b.owner !== u.owner || !b.done || b.hp <= 0 || !isLoft(b.kind)) continue;
    if (b.id === u.roost) return b;
    const d = dist(u, centreOf(b));
    if (d < bestD) { best = b; bestD = d; }
  }
  return best;
}

/** Yksi kyyhkyn askel. Palauttaa käskymatkan, kun se on päättynyt ja kyyhky on taas kotona. Aamua odottavan käskyn sentAt on -1.
 *  onLeave kutsutaan, kun sellainen lähtee: se merkitsee lähtöajan ja palauttaa false, jos kenellekään ei ole enää vietävää.
 *  Kodin tuhouduttua kyyhky lentää lähimpään toiseen fortressiin tai castleen, ja ilman kotia se katoaa vietyään käskynsä. */
export function pigeonStep(w: World, u: Unit, onLeave: (u: Unit, c: Courier) => boolean): Courier | null {
  const home = homeOf(w, u);
  // Viimeisen kotinsa menettänyt ei voi odottaa aamua: se vie käskynsä heti.
  if (u.courier && u.courier.sentAt < 0 && (!w.climate.isNight || !home) && !onLeave(u, u.courier)) u.courier = null;
  const c = u.courier, waiting = c !== null && c.sentAt < 0;
  if (u.aboard !== 0) {
    if (home?.id === u.aboard && (!c || waiting)) return null;
    takeOff(u);
  }
  if (c && !waiting && searchStep(w, u, c)) return null;
  if (!home) { // kodittomalla ei ole paikkaa, johon palata
    u.hp = 0; u.dead = true;
    return null;
  }
  const at = centreOf(home);
  if (dist(u, at) > HOME_RADIUS) {
    if (!u.goal || dist(u.goal, at) > 0.1) plan(w, u, at);
    if (!follow(w, u)) return null;
  }
  settleIn(u, home);
  if (waiting) return null;
  u.courier = null;
  return c;
}

// ---- Pudonnut kirje ----

/** Kirje sellaisena kuin sen voi lukea: käsky, jonka joukot olisivat saaneet. Se ei kerro, onko se väärennetty eikä missä lähettäjän kuningas on. */
function letterOf(u: Unit, c: Courier): LetterView {
  const order: Order = c.forged ?? c.order, last = order.steps.at(-1);
  const at = last?.points.at(-1);
  return {
    kind: order.kind === 'stop' && !last ? 'stop' : last?.kind === 'attack' ? 'attack' : 'move', at: at ? vec(at) : null,
    ...(order.stance ? { stance: order.stance } : {}), unitKinds: c.todo.map((t) => t.kind), from: vec(u), recipients: [],
  };
}

/** Ammuttu kyyhky pudottaa kirjeen, jos käskyä ei ollut vielä viety kaikille. Veteenkin pudonnut kelluu hetken. */
export function dropLetters(w: World): void {
  for (const u of w.fallen) {
    const c = u.courier;
    if (u.kind !== 'pigeon' || !c || c.home || c.todo.length === 0) continue;
    const letter = letterOf(u, c);
    w.letters.push({
      holder: 0, id: u.id, x: u.x, y: u.y, until: w.tick + PIGEON.letterSeconds * TPS, team: w.players[u.owner].team,
      letter: w.colored ? { ...letter, owner: u.owner } : letter,
    });
  }
}

/** Vihollisen joukko poimii kirjeen päästessään sen luo maata tai vettä pitkin. Lähin ehtii ensin, ja kirjeen sisältö kerrotaan vain hänen käskijälleen.
 *  Yhteyden ulkopuolella oleva joukko pitää kirjeen mukanaan ja kertoo siitä vasta yhteyteen tultuaan: onRead palauttaa, saiko käskijä tiedon. */
export function stepLetters(w: World, onRead: (reader: Unit, at: Vec, letter: LetterView) => boolean): void {
  if (w.letters.length === 0) return;
  w.letters = w.letters.filter((l) => {
    const holder = w.byId.get(l.holder);
    if (l.holder !== 0) return !!holder && !holder.dead && !onRead(holder, vec(l), l.letter);
    if (w.tick >= l.until) return false;
    let best: Unit | null = null, bestD: number = PIGEON.letterReach;
    for (const u of w.units) {
      if (u.dead || u.team === l.team || u.safe) continue;
      const layer = layerOf(u);
      if (layer !== 'ground' && layer !== 'sea') continue;
      const d = dist(u, l);
      if (d <= bestD) { best = u; bestD = d; }
    }
    if (!best) return true;
    l.holder = best.id;
    return !onRead(best, vec(l), l.letter);
  });
}

// ---- Etsintä ----

/** Kun tiedetyt paikat on katsottu, kyyhky kiertää ympyröinä viimeisen paikan ympäri: se näkee vain 5 ruutua, mutta etsii yhtä laajalta kuin viestinviejä. */
export function ringLeads(t: CourierTarget, centre: Vec, size: number): Vec[] {
  const out: Vec[] = [], far = PIGEON.searchRadius - 2;
  for (const [r, n] of [[far / 2 + 1, 6], [far, 9]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (t.id % 7);
      const p = { x: centre.x + Math.cos(a) * r, y: centre.y + Math.sin(a) * r };
      if (p.x > 0.5 && p.y > 0.5 && p.x < size - 0.5 && p.y < size - 0.5) out.push(p);
    }
  }
  return out;
}
/** Ympyröiden kiertämiseen kuluva matka ruutuina, matka-arviota varten. */
export const RING_TRIP = 2 * Math.PI * (PIGEON.searchRadius - 2) * 1.6;
