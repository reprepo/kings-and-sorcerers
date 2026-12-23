// Sorcererin loitsut, vihollisen yksikön hallinta, näkymättömyys ja valejoukot (docs/VAIHE3.md).
// Uhrille näytettävä tieto tulee aina varjosta (Thrall.shadow), joten hallinta ei näy hänelle missään.
import { planningMap } from './belief';
import { buildingLight, lightTo } from './climate';
import { canSee, invalidateCombatTeams } from './combat';
import { corpseCastStep } from './corpses';
import { HEAL_AMOUNT, MANA, isCarrierOfNews, isCaster, isPointSpell, manaMaxOf, spellInfo } from './data';
import { notePen } from './deceit';
import { commandPost } from './messengers';
import { followOrder, goHome, halt, lookAround, stampBuildings } from './movement';
import { drop } from './orders';
import { centreOf, rectDist } from './places';
import { TPS, type EnemyView, type SpellKind, type Team, type UnitState, type Vec } from './types';
import { launch } from './shots';
import { FIREBALL_WEAPON, canHealPassively, flies, isArmed, isChief } from './units';
import { capturable } from './transport';
import { noticeable } from './weapons';
import { castLightning, castWeather, isAreaSpell, lightningHits, weatherWorks } from './weather';
import { NO_AUTOCAST, asOwned, devRule, dist, hostile, knowsGround, maxHpOf, stateOf, vec, type News, type Unit, type World } from './world';

export const CAST_GAP = TPS;      // loitsujen väli
const UNMASK = 3;          // näin läheltä valejoukon tunnistaa
const CHASE = 1;           // loitsija kääntyy, kun kohde on siirtynyt näin kauas
export const MANA_WAIT = 30 * TPS; // näin kauan puuttuvaa manaa odotetaan kohteen lähellä

// ---- Loitsiminen ----

const friendly = (u: Unit, t: Unit): boolean => t.owner === u.master || t.master === u.master;
/** Parannettavissa: oma (myös itse ja hallittu) tai liittolaisen elävä joukko maan päällä. */
export const healable = (u: Pick<Unit, 'team'>, t: Pick<Unit, 'team' | 'kind' | 'burrowed' | 'dead'>): boolean =>
  !t.dead && !t.burrowed && t.team === u.team && canHealPassively(t.kind);
/** Näkeekö puoli yksikön, jos se on valossa. Omistaja näkee omansa myös hallinnan aikana. */
export const shows = (w: World, team: Team, u: Unit): boolean => u.team === team || asOwned(u).team === team || noticeable(w, u);

/** Näkeekö loitsija kohteen itse, läheisen oman joukon tai oman valaisevan rakennuksen kautta. */
export const seesTarget = (w: World, u: Unit, t: Unit): boolean =>
  canSee(w, u, t) || w.buildings.some((b) => {
    const light = buildingLight(w, b.kind, centreOf(b));
    return b.team === u.team && b.done && light > 0 && dist(centreOf(b), t) <= lightTo(w, b.kind, centreOf(b), t) && dist(centreOf(b), u) <= Math.max(10, light);
  });

/** Tehoaako loitsu siihen, miltä kohde loitsijasta näyttää. Tunnistamaton valejoukko kelpaa, mutta loitsu menee hukkaan. */
export function suits(u: Unit, t: Unit, spell: SpellKind): boolean {
  if (t.burrowed || t.aboard !== 0) return false; // kyydissä olevaan ei voi loitsia erikseen
  if (spell === 'heal') return healable(u, t);
  if (spell === 'lightning') return lightningHits(u.team, t);
  if (spell !== 'mindControl') return friendly(u, t);
  if (isCarrierOfNews(t.kind)) return t.team !== u.team && !t.thrall; // myös kyyhky ja tiedustelukone, ainoina lentävinä
  if (u.kind === 'apprentice') return false;
  return t.team !== u.team && !t.thrall && !t.raised && !isChief(t.kind) && !flies(t.kind) && capturable(t) && !(t.looks && (dist(u, t) <= UNMASK || flies(t.looks)));
}

/** Loitsuvaihe: lähemmäs kohdetta ja loitsu, kun mana riittää ja edellisestä on kulunut sekunti.
 *  Jos kohdetta ei löydy, vaihe päättyy ilman selitystä: pelaajan merkintä on voinut olla vanha tai väärennetty. */
export function castStep(w: World, u: Unit): void {
  const step = u.current!, { spell, targetId } = step, info = spellInfo(u.kind, spell!);
  if (u.kind === 'necromancer') { corpseCastStep(w, u); return; } // kohteena on ruumis pisteen lähellä
  if (isPointSpell(spell!)) {
    const at = step.dest;
    if (dist(u, at) <= info.range) {
      if (u.goal) halt(u);
      if (w.tick < u.castAt + CAST_GAP) return;
      if (u.mana < info.mana) {
        if (u.castWait === 0) u.castWait = w.tick;
        if (w.tick - u.castWait >= MANA_WAIT) endCast(w, u, 'mana');
        return;
      }
      if (isAreaSpell(spell!) && !weatherWorks(w, u, spell, at)) { endCast(w, u, 'noBridge'); return; } // manaa ei kulu
      u.mana -= info.mana;
      u.castAt = w.tick;
      u.cloakUntil = 0; // loitsu paljastaa loitsijan
      castPoint(w, u, spell!, at);
      endCast(w, u, null);
      return;
    }
    if (u.active) followOrder(w, u);
    if (!u.active) endCast(w, u, null);
    return;
  }
  const t = w.byId.get(targetId);
  if (t && !t.dead && (friendly(u, t) || (spell === 'heal' && t.team === u.team) || noticeable(w, t)) && seesTarget(w, u, t)) {
    // Oppilaan loitsu ei tehoaisi oikeaankaan joukkoon, joten siitä ei saa päätellä valejoukkoa.
    if (!suits(u, t, spell!)) { endCast(w, u, spell === 'mindControl' && t.looks && u.kind !== 'apprentice' ? 'wasted' : null); return; }
    if (dist(u, t) <= info.range) {
      if (u.goal) halt(u);
      if (w.tick < u.castAt + CAST_GAP) return;
      if (spell === 'heal' && t.hp >= maxHpOf(w, t)) { endCast(w, u, null); return; } // jo täysissä voimissa: manaa ei kulu
      const cost = costOf(u, t, spell!);
      if (u.mana < cost) {
        if (u.castWait === 0) u.castWait = w.tick;
        if (w.tick - u.castWait >= MANA_WAIT) endCast(w, u, 'mana');
        return;
      }
      castNow(w, u, t, spell!);
      endCast(w, u, spell === 'mindControl' && t.looks ? 'wasted' : null);
      return;
    }
    const a = u.active;
    if (a && dist(a.center, t) > CHASE) { a.points = [vec(t)]; a.leg = 0; a.center = vec(t); a.dest = vec(t); }
  }
  if (u.active) followOrder(w, u);
  if (!u.active) endCast(w, u, null);
}

/** Pisteeseen osuva loitsu, kun mana on jo maksettu. */
function castPoint(w: World, u: Unit, spell: SpellKind, at: Vec): void {
  if (isAreaSpell(spell)) { castWeather(w, u, spell, at); return; }
  u.foughtAt = w.tick;
  launch(w, u, u, FIREBALL_WEAPON, w.rng.int(FIREBALL_WEAPON.dmgMin, FIREBALL_WEAPON.dmgMax), at);
}

export function endCast(w: World, u: Unit, fail: News['kind'] | null): void {
  if (fail) w.news.push({ kind: fail, owner: u.master, what: null, at: vec(u), unitId: u.id });
  u.active = null; u.castWait = 0;
  u.post = vec(u);
  halt(u);
  u.stepDone = true;
}

const costOf = (u: Unit, t: Unit, spell: SpellKind): number => spellInfo(u.kind, spell)[isCarrierOfNews(t.kind) ? 'cheapMana' : 'mana'];

/** Loitsu vaikuttaa heti. Kutsuja on tarkistanut kohteen, kantaman, manan ja loitsuvälin. */
export function castNow(w: World, u: Unit, t: Unit, spell: SpellKind): void {
  u.mana -= costOf(u, t, spell);
  u.castAt = w.tick;
  cast(w, u, t, spell, w.tick + spellInfo(u.kind, spell)[isCarrierOfNews(t.kind) ? 'cheapSeconds' : 'seconds'] * TPS);
}

function cast(w: World, u: Unit, t: Unit, spell: SpellKind, until: number): void {
  if (spell === 'lightning') { u.cloakUntil = 0; castLightning(w, u, t); return; }
  // Välähdyksen näkevät ne, jotka näkivät kummankin ennen loitsun vaikutusta.
  const sees = (team: Team): boolean => shows(w, team, u) && shows(w, team, t);
  if (spell === 'heal') {
    // Parannus paljastaa loitsijan, mutta ei keskeytä sen omaa passiivista parantumista.
    u.cloakUntil = 0;
    t.hp = Math.min(maxHpOf(w, t), t.hp + HEAL_AMOUNT);
    w.hits.push({ kind: 'heal', from: vec(u), to: vec(t), splash: 0, seenBy: w.ground.map((_, team) => sees(team as Team)) });
    return;
  }
  w.hits.push({ kind: 'magic', from: vec(u), to: vec(t), splash: 0, seenBy: w.ground.map((_, team) => sees(team as Team)) });
  if (spell === 'mindControl') { u.foughtAt = w.tick; if (!t.looks) capture(w, u, t, until); return; }
  u.cloakUntil = 0; // muu kuin mind control paljastaa loitsijan
  // Omistajan loitsu hallitulle jää varjoon, jotta ero ei näy hänelle. Se alkaa vaikuttaa, kun hallinta päättyy.
  const on = t.master === u.master ? t : asOwned(t);
  on.cloakUntil = until;
}

// ---- Hallinta ----

/** Yksikön jäljennös, joka ei ole pelissä mukana. Sille voi antaa käskyn ja katsoa, mitä yksikkö silloin tekisi. */
export function shadowOf(w: World, u: Unit): Unit {
  const nav = knowsGround(w, u) ? u.nav : u.nav.slice();
  return {
    ...u, nav, claimed: u.claimed === u.nav ? nav : u.claimed, received: new Set(u.received), rejected: new Map(),
    repairOwed: new Map([...u.repairOwed.entries()].map(([k, v]) => [k, { ...v }])), queue: u.queue.slice(), post: vec(u.post),
    active: u.active && { ...u.active, points: u.active.points.slice() }, gather: u.gather && { ...u.gather }, build: u.build && { ...u.build },
    goal: null, path: [], pathI: 0, aim: null, cut: false, partial: false,
  };
}

/** Lopettaa kaiken, mitä yksikkö oli tekemässä, ja vaihtaa sen puolta. */
function turnTo(w: World, u: Unit, to: Pick<Unit, 'master' | 'team' | 'nav' | 'claimed'>): void {
  drop(u);
  halt(u);
  u.queue = []; u.gather = null; u.shuttle = null; // kaapattu lautta ei jatka omistajan sukkulointia
  u.wantBurrow = u.burrowed; u.wantLand = u.landed; u.autoDig = false; u.turnUntil = 0;
  u.trap = false; u.fakeTree = 0;
  u.master = to.master; u.team = to.team; u.nav = to.nav; u.claimed = to.claimed;
  invalidateCombatTeams();
  if (!knowsGround(w, u)) stampBuildings(w, u);
  u.navTile = -1;
  lookAround(w, u);
}

function capture(w: World, by: Unit, u: Unit, until: number): void {
  const shadow = shadowOf(w, u), { belief } = w.players[by.master];
  const nav = belief ? planningMap(belief).slice() : w.ground[by.team];
  u.thrall = { until, total: until - w.tick, by: by.id, struck: false, shadow, ...(by.kind === 'apprentice' && u.sketch !== null ? { limit: vec(u) } : {}) };
  if (u.sketch !== null || (u.courier !== null && !u.courier.home && u.courier.todo.length > 0)) u.sparedBy = by.team;
  // Vapautettu scout piirtää kotimatkallaan maaston täältä, mutta ei hallitsijan eikä tämän liittolaisten tukikohtaa.
  if (u.sketch !== null) u.blind.push({ x: u.x, y: u.y, team: by.team });
  turnTo(w, u, { master: by.master, team: by.team, nav, claimed: nav });
  u.cloakUntil = 0;
  u.returnHome = false; u.repeat = false; u.autocast = NO_AUTOCAST;
  if (isArmed(u.kind)) u.stance = 'whenAttacked'; // ei paljasta itseään lyömällä ennen käskyä
}

/** Hallinta päättyy. Omistajan asetukset ja hänen käskyjensä järjestys palaavat sellaisina kuin hän ne tuntee. */
export function release(w: World, u: Unit): void {
  const s = u.thrall!.shadow;
  u.letGo = { team: u.team, at: w.tick };
  u.thrall = null;
  turnTo(w, u, s);
  for (const k of ['stance', 'hold', 'returnHome', 'repeat', 'orderSeq', 'stanceSeq', 'holdSeq', 'homeSeq', 'repeatSeq', 'burrowSeq', 'autocast', 'autocastSeq', 'shieldWall', 'shieldSeq', 'landSeq', 'wantLand', 'trap', 'trapAll', 'trapSeq', 'trapAllSeq', 'received', 'cloakUntil'] as const) copy(u, s, k);
  if (!u.sketch) return;
  // Scout vie piirroksensa kotiin, vaikka "Palaa kotiin" olisi pois päältä.
  const { returnHome } = u;
  u.returnHome = true;
  u.finished = { seq: u.orderSeq, from: commandPost(w, u.owner) };
  goHome(w, u);
  u.returnHome = returnHome;
}
const copy = <K extends keyof Unit>(to: Unit, from: Unit, k: K): void => { to[k] = from[k]; };

/** Mitä omistaja näkee yksikön tekevän. Hallitusta vain sen, minkä näkee silmillä: syy pysähtymiseen jää kertomatta. */
export function stateSeen(u: Unit): UnitState {
  const s = stateOf(u);
  return u.thrall && s === 'blocked' ? 'idle' : s;
}

// ---- Valejoukot ----

/** Miltä vihollinen näyttää. Valejoukon kunto näyttää yhtä täydeltä kuin jäljitellyn joukon kunto olisi. */
export function guiseOf(w: World, u: Unit): Pick<EnemyView, 'kind' | 'hp' | 'maxHp'> {
  const max = maxHpOf(w, u);
  if (!u.looks || u.unmasked) return { kind: u.kind, hp: Math.ceil(u.hp), maxHp: max };
  const maxHp = maxHpOf(w, { owner: u.owner, kind: u.looks });
  return { kind: u.looks, hp: Math.ceil((u.hp / max) * maxHp), maxHp };
}
/** Minä scout piirtää yksikön: oikein vain läheltä. Kerran tunnistettu pysyy piirroksessa valejoukkona. */
export const drawnAs = (by: Unit, u: Unit, before: Unit['kind'] | undefined): Unit['kind'] =>
  (u.looks && dist(by, u) > UNMASK && before !== 'decoy' ? u.looks : u.kind);

// ---- Joka askel ----

/** Mana, hallinnan loppuminen ja valejoukkojen tunnistaminen. Tämän jälkeen päivitetään pelaajien tieto. */
export function stepMagic(w: World): void {
  for (const u of w.units) {
    if (u.dead) continue;
    if (isCaster(u.kind)) {
      const near = w.buildings.some((b) => b.owner === u.master && b.kind === 'manaFountain' && b.done && b.hp > 0 && rectDist(u, b) <= MANA.fountainRadius);
      u.mana = Math.min(manaMaxOf(u.kind), u.mana + (MANA.perSecond + (near ? MANA.fountain : 0)) / TPS);
      if (devRule(w, 'mana', u.master)) u.mana = manaMaxOf(u.kind);
    }
    if (u.looks) u.unmasked = w.units.some((o) => hostile(u.team, o) && !o.dead && !o.safe && !o.dived && dist(o, u) <= UNMASK); // sukelluksissa oleva ei paljastu tästäkään
    if (!u.thrall) continue;
    const by = w.byId.get(u.thrall.by);
    if (w.tick >= u.thrall.until || !by || by.dead) { release(w, u); continue; }
    const s = u.thrall.shadow;
    s.px = u.px; s.py = u.py; s.x = u.x; s.y = u.y;
    s.hp = u.hp; s.burrowed = u.burrowed; s.carrying = u.carrying; s.mana = u.mana;
    lookAround(w, s);
    notePen(w, u);
  }
}
