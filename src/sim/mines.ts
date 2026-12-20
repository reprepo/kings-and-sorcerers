// Merimiinat (UUDET_JOUKOT.md, luku 3): laskeminen, laukeaminen, raivaus ja miinat kartalla.
//
// Miinat ovat maailman olioita (World.seaMines), eivät yksiköitä. Vihollisen laiva tai soutuvene laukaisee miinan, oma puoli ei.
// Jään alla oleva miina ei laukea, eikä sukelluksissa oleva sukellusvene kosketa pinnan miinoja.
//
// Vihollinen huomaa miinan vasta läheltä (spotting). Huomattu miina jää pelaajan kartalle (Chart.seaMines) haalistumatta, ja
// laivat kiertävät kartan miinat (Step.mined, Unit.mined). Siksi myös väärennetty miinakenttä ohjaa laivastoa.
// Poistunut miina jää maailmaan haamuna (gone): kun joku katsoo sen paikkaa läheltä, merkintä poistuu kartalta. Väärennetty
// miina on haamu alusta asti.
import { SEA_MINE } from './data';
import { followOrder, halt } from './movement';
import { mapSizeOf, T, TPS, type Chart, type PlayerId, type UnitKind, type Vec } from './types';
import { SEA_MINE_WEAPON, layerOf } from './units';
import { blast } from './weapons';
import { devRule, dist, tileOf, vec, type SeaMine, type Step, type Unit, type World } from './world';

/** Miinan laskeminen kestää näin monta askelta. */
export const LAY_TICKS = TPS;
const SWEEP_EVERY = TPS / 2; // raivaaja kerää miinan näin usein
const ON_SPOT = 1.5;         // näin läheltä miina lasketaan paikalleen, jos paikan vieressä on tungosta

/** Kuinka kaukaa yksikkö huomaa vihollisen miinan. */
export const spotting = (kind: UnitKind): number => (kind === 'submarine' || kind === 'minelayer' ? SEA_MINE.spotted : SEA_MINE.seen);

export const minesOf = (w: World, owner: PlayerId): SeaMine[] => w.seaMines.filter((m) => !m.gone && m.owner === owner);

/** Omistajan miinat hänen oman tietonsa mukaan: myös ne, joiden katoamista hän ei ole nähnyt. Näin raja tai rivin laskeminen ei paljasta räjähdystä. */
const knownMines = (w: World, owner: PlayerId): SeaMine[] => {
  const known = w.players[owner].belief?.ownMines;
  return w.seaMines.filter((m) => m.owner === owner && (!m.gone || known?.has(m.id)));
};

/** Ruudut, jotka laiva kiertää: ne, joissa se voisi laukaista kartalla olevan miinan. null = kartalla ei ole miinoja. */
export function minedTiles(chart: Pick<Chart, 'terrain' | 'seaMines'>): Uint8Array | null {
  if (chart.seaMines.size === 0) return null;
  const N = mapSizeOf(chart.terrain), out = new Uint8Array(N * N), r = SEA_MINE.trigger + 0.1;
  for (const m of chart.seaMines.values()) {
    for (let y = Math.max(0, Math.floor(m.y - r)); y <= Math.min(N - 1, Math.floor(m.y + r)); y++) {
      for (let x = Math.max(0, Math.floor(m.x - r)); x <= Math.min(N - 1, Math.floor(m.x + r)); x++) {
        const dx = Math.max(x - m.x, 0, m.x - (x + 1)), dy = Math.max(y - m.y, 0, m.y - (y + 1));
        if (dx * dx + dy * dy <= r * r) out[y * N + x] = 1;
      }
    }
  }
  return out;
}
/** Omistajan kartan miinat laivalle mukaan. */
export function minedFor(w: World, owner: PlayerId): Uint8Array | null {
  const chart = w.players[owner].belief?.chart;
  return chart ? minedTiles(chart) : null;
}

// ---- Laskeminen ----

/** Seuraava vapaa paikka rivillä. Samaa riviä laskevat laivat ottavat eri paikat. */
function nextSpot(w: World, u: Unit, step: Step): Vec | null {
  const spots = step.tiles ?? [], known = knownMines(w, u.owner);
  const mates = w.units.filter((o) => o !== u && !o.dead && o.current?.kind === 'mine' && o.current.id === step.id && !o.stepDone);
  for (; u.misses < spots.length; u.misses++) {
    const p = spots[u.misses];
    if (w.ground[0][tileOf(p, w.mapSize)] !== T.WATER) continue;
    if (known.some((m) => dist(m, p) < SEA_MINE.gap / 2)) continue;
    if (mates.some((o) => o.misses < spots.length && dist(o.current!.tiles![o.misses], p) < SEA_MINE.gap / 2)) continue;
    return p;
  }
  return null;
}

/** Lähettää miinalaivan rivin seuraavaan paikkaan. false = rivi on valmis. */
export function sailToSpot(w: World, u: Unit, step: Step): boolean {
  const p = nextSpot(w, u, step);
  if (!p) return false;
  halt(u);
  u.worked = 0;
  u.active = {
    seq: step.seq, kind: 'move', points: [vec(p)], leg: 0, center: vec(p), dest: vec(p), home: false, from: step.from, onsite: false, arrivedAt: 0, targetId: 0,
  };
  return true;
}

/** Miinarivin vaihe: aja paikalle, laske miina ja jatka seuraavaan. */
export function layStep(w: World, u: Unit): void {
  const step = u.current!;
  if (u.active) {
    followOrder(w, u);
    if (u.active || u.current !== step) return;
    u.stepDone = false;
  }
  const p = step.tiles![u.misses];
  if (dist(u, p) <= ON_SPOT) {
    if (++u.worked < LAY_TICKS) return;
    if (!lay(w, u, p)) { u.stepDone = true; return; }
  }
  u.misses++;
  if (!sailToSpot(w, u, step)) u.stepDone = true;
}

/** Laskee miinan ja maksaa sen. false = raja tai kulta tuli vastaan. */
function lay(w: World, u: Unit, at: Vec): boolean {
  const p = w.players[u.owner], free = devRule(w, 'free', u.owner);
  const lack = knownMines(w, u.owner).length >= SEA_MINE.max ? 'seaMineMax' : !free && p.gold < SEA_MINE.gold ? 'seaMineGold' : null;
  if (lack) { w.news.push({ kind: lack, owner: u.owner, what: null, at: vec(u), unitId: u.id }); return false; }
  if (w.ground[0][tileOf(at, w.mapSize)] !== T.WATER) return true; // paikka ehti jäätyä
  if (!free) p.gold -= SEA_MINE.gold;
  w.seaMines.push({ id: p.ids.next++, owner: u.owner, team: p.team, x: at.x, y: at.y });
  return true;
}

// ---- Laukeaminen ja raivaus ----

export function stepMines(w: World): void {
  if (w.seaMines.length === 0) return;
  for (const m of w.seaMines) {
    if (m.gone || w.ground[0][tileOf(m, w.mapSize)] === T.ICE) continue;
    if (!w.units.some((u) => !u.dead && u.team !== m.team && u.aboard === 0 && layerOf(u) === 'sea' && dist(u, m) <= SEA_MINE.trigger && !sweeps(u, m))) continue;
    m.gone = true;
    const at = vec(m);
    w.hits.push({ kind: 'fireball', from: at, to: at, splash: SEA_MINE.radius });
    blast(w, m.team, at, SEA_MINE.radius, SEA_MINE_WEAPON, SEA_MINE.damage, 0);
  }
  for (const u of w.units) if ((w.tick + u.id) % SWEEP_EVERY === 0) sweep(w, u);
}

/** Raivaako laiva: miinalaiva raivaa aina, myös omia miinojaan laskiessaan, koska se ei kierrä kartan miinoja (movement.ts, roughFor). */
const sweeping = (u: Unit): boolean => u.kind === 'minelayer' && !u.dead && u.aboard === 0;
const sweeps = (u: Unit, m: SeaMine): boolean => sweeping(u) && u.team !== m.team;

/** Miinalaiva nostaa lähimmän huomaamansa vihollisen miinan. Se ei räjähdä. */
function sweep(w: World, u: Unit): void {
  if (!sweeping(u)) return;
  let best: SeaMine | undefined, bestD: number = SEA_MINE.spotted;
  for (const m of w.seaMines) {
    if (m.gone || m.team === u.team) continue;
    const d = dist(u, m);
    if (d <= bestD) { best = m; bestD = d; }
  }
  if (best) best.gone = true;
}

/** Pelaaja putosi ottelusta: hänen miinansa katoavat, ja liittolaiset tietävät sen heti. */
export function clearMinesOf(w: World, owner: PlayerId): void {
  for (const m of w.seaMines) {
    if (m.owner !== owner) continue;
    m.gone = true;
    for (const p of w.players) p.belief?.ownMines.delete(m.id);
  }
}

// ---- Oman puolen miinat pelaajan muistissa ----

/** Lasketut miinat tulevat muistiin heti. Räjähtänyt tai raivattu poistuu vasta, kun pelaaja näkee sen paikan. */
export function recallMines(w: World, known: Map<number, SeaMine>, team: number, sees: (at: Vec) => boolean): void {
  for (const m of w.seaMines) {
    if (m.team !== team) continue;
    if (!m.gone) known.set(m.id, m);
    else if (known.has(m.id) && sees(m)) known.delete(m.id);
  }
}

/** Yhteydessä olevat liittolaiset kertovat toisilleen, mitkä miinat ovat kadonneet. */
export function shareMines(a: Map<number, SeaMine>, b: Map<number, SeaMine>): void {
  for (const [x, y] of [[a, b], [b, a]]) for (const [id, m] of x) if (m.gone && !y.has(id)) x.delete(id);
}

// ---- Miinat kartalla ----

/**
 * Päivittää kartan yhden katsojan silmin: lähellä olevat vihollisen miinat tulevat kartalle ja kadonneet poistuvat.
 * gone = kadonneiksi nähdyt, jotta vanhempi piirros ei tuo niitä takaisin. Palauttaa, muuttuiko kartta.
 */
export function chartMines(w: World, chart: Chart, gone: Set<number>, eyes: readonly Unit[], team: number): boolean {
  let changed = false;
  for (const m of w.seaMines) {
    if (m.team === team || (m.gone ? gone.has(m.id) : chart.seaMines.has(m.id))) continue;
    if (!eyes.some((u) => dist(u, m) <= spotting(u.kind))) continue;
    if (m.gone) { gone.add(m.id); if (chart.seaMines.delete(m.id)) changed = true; continue; }
    chart.seaMines.set(m.id, { id: m.id, x: m.x, y: m.y });
    changed = true;
  }
  return changed;
}

/** Poistaa kartalta ne miinat, joiden on nähty kadonneen. */
export function dropGone(chart: Chart, gone: ReadonlySet<number>): boolean {
  let changed = false;
  for (const id of chart.seaMines.keys()) if (gone.has(id) && chart.seaMines.delete(id)) changed = true;
  return changed;
}
