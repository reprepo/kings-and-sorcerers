// Viestikyyhkyt (UUDET_JOUKOT.md, luku 10): tavallinen lähettää niillä kiireiset käskyt (vetäytyminen ja yhteyden katkeaminen),
// vaikea kaikki kaukokäskyt, mutta ei nähtyjen jousimiesten, ilmatorjunnan tai griippien yli. Muuten käskyn vie viestinviejä.
// Yöllä kyyhky odottaisi aamua, joten silloin sitä ei käytetä. Kyyhky ei kerro joukkojen tilannetta (ks. noteAsked).
import type { CommandSpec, OwnView, Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, gap } from './geo';
import { minute, ready, type Mind } from './mind';
import { AA_TOWER, hitsAir } from './stats';

const FRESH = 90 * SECOND; // näin vanha havainto ampujasta riittää väistämään
const RETURN = 60 * SECOND; // lennossa oleva kyyhky ei näy omissa joukoissa: se lasketaan näin kauan olemassa olevaksi

const nesting = (m: Mind): OwnView[] => m.v.own.filter((u) => u.kind === 'pigeon' && u.live && !!u.aboard && !u.busy && !u.thrall);
const farOf = (m: Mind, ids: ReadonlySet<number>): OwnView[] => m.v.own.filter((u) => ids.has(u.id) && !u.live);

/** Etäisyys pisteestä janaan. */
function offLine(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const k = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return gap(p, { x: a.x + dx * k, y: a.y + dy * k });
}
/** Onko suoralla lentoreitillä nähty ilmaan ampuvia, kyyhkyjä metsästäviä griippejä tai ilmaan ampuvia torneja. */
export function skyWatched(m: Mind, from: Vec, to: Vec): boolean {
  for (const f of m.foes.values()) {
    if (m.tick - f.tick <= FRESH && (hitsAir(f.kind) || f.kind === 'griffinRider') && offLine(f, from, to) < (f.kind === 'griffinRider' || f.kind === 'fighter' ? 9 : 7)) return true;
  }
  for (const b of m.foeBuildings.values()) { const t = AA_TOWER[b.kind]; if (t && b.ready && offLine(centreOf(b), from, to) < t.range + 1) return true; }
  return false;
}

/** Voiko käsky lähteä näille nyt kyyhkyllä. */
export function canFly(m: Mind, us: readonly { id: number }[], urgent: boolean): boolean {
  const { pigeons } = m.skill;
  if (pigeons === 'never' || (pigeons === 'urgent' && !urgent) || m.v.climate?.isNight) return false;
  const home = nesting(m)[m.wings.tick === m.tick ? m.wings.used : 0];
  if (!home) return false;
  const far = farOf(m, new Set(us.map((u) => u.id)));
  return far.length > 0 && (pigeons !== 'wary' || !far.some((u, i) => !far.slice(0, i).some((o) => gap(o, u) < 4) && skyWatched(m, home, u)));
}
/** Merkitsee käskyn lähteväksi kyyhkyllä, jos se voi. Palauttaa, lähteekö se. */
export function byWing(m: Mind, spec: CommandSpec, urgent: boolean): boolean {
  if (!canFly(m, spec.unitIds.map((id) => ({ id })), urgent)) return false;
  spec.pigeon = true;
  if (m.wings.tick !== m.tick) { m.wings.tick = m.tick; m.wings.used = 0; }
  m.wings.used++;
  m.wings.sent.push(m.tick); m.wings.total++;
  return true;
}

/** Fortress tai castle, joka kouluttaa nyt kyyhkyn, tai null. Vasta, kun armeija käy kaukana. */
export function pigeonLoft(m: Mind, army: number): number | null {
  const goal = m.skill.pigeons === 'never' || army < 16 || minute(m) < 8 ? 0 : m.skill.pigeons === 'urgent' ? 1 : 2;
  if (goal === 0) return null;
  m.wings.sent = m.wings.sent.filter((t) => m.tick - t < RETURN);
  const waiting = m.v.buildings.reduce((n, b) => n + b.queue.filter((q) => q.kind === 'pigeon').length, 0);
  if (nesting(m).length + waiting + m.wings.sent.length >= goal) return null;
  return ready(m, 'fortress').find((b) => b.queue.length === 0)?.id ?? null;
}

const LETTER_FRESH = MINUTE;
/** Luettu vihollisen käsky, jonka määränpää on oman rakennuksen lähellä: sinne osataan odottaa. null = ei varoitusta. */
export function warnedOf(m: Mind): Vec | null {
  if (m.skill.pigeons === 'never') return null;
  const letters = m.v.readLetters ?? [];
  for (let i = letters.length - 1; i >= 0; i--) {
    const { tick, letter } = letters[i];
    if (m.tick - tick > LETTER_FRESH) return null;
    if (letter.kind !== 'stop' && letter.at && gap(letter.at, m.home) < 26) return { x: letter.at.x, y: letter.at.y };
  }
  return null;
}
