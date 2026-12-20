// Lentävät ammukset: kivi, tykinkuula, pommi ja tulipallo ovat maailmassa omina olioinaan. Ne lähtevät ampujasta, etenevät askel
// kerrallaan ja räjähtävät siinä, mihin osuvat. Räjähdyksen vahingon tekee weapons.ts.
import type { HitView, ShotView, Team, Vec } from './types';
import { heightAt, layerOf, type Weapon } from './units';
import { dist, hostile, spared, vec, type Building, type Shot, type Unit, type World } from './world';

const HIT_RADIUS = 0.45;   // näin läheltä joukon keskikohtaa lentävä ammus osuu siihen
const WALL_TRAVEL = 4;     // oma muuri pysäyttää ammuksen vasta näin monen ruudun lennon jälkeen...
const WALL_HEIGHT = 0.5;   // ...ja vain, jos ammus on jo näin matalalla
const BODY_HEIGHT = 1.2;   // ylhäältä putoava pommi osuu matkalla olevaan vasta pudottuaan tälle korkeudelle
const MAX_STEP = 0.5;      // tätä pidempi siirtymä askeleessa ei ole kävelyä, joten sitä ei ennakoida

/** Onko ase sellainen, jonka ammus lentää maailmassa. Muut osuvat heti. */
export const launches = (weapon: Weapon): boolean => weapon.speed > 0 || weapon.fall > 0;

/** Montako askelta ammus lentää. Pommin putoaminen kestää aina yhtä kauan. */
const flightSteps = (weapon: Weapon, length: number): number => Math.max(1, weapon.fall || Math.round(length / weapon.speed));

/** Missä kohde on, kun ammus ehtii perille, jos se jatkaa samaan suuntaan samaa vauhtia. */
export function leadPoint(w: World, from: Vec, weapon: Weapon, t: Unit): Vec {
  if ((t.mx === 0 && t.my === 0) || Math.hypot(t.mx, t.my) > MAX_STEP) return vec(t);
  const edge = w.mapSize - 0.01;
  let at = vec(t);
  for (let i = 0; i < 4; i++) { // lentoaika riippuu paikasta ja paikka lentoajasta
    const n = flightSteps(weapon, dist(from, at));
    at = { x: Math.max(0, Math.min(edge, t.x + t.mx * n)), y: Math.max(0, Math.min(edge, t.y + t.my * n)) };
  }
  return at;
}

/** Ammus lähtee matkaan. Se liikkuu ensimmäisen kerran seuraavalla askeleella. */
export function launch(w: World, shooter: { id: number; team: Team }, from: Vec, weapon: Weapon, damage: number, to: Vec): void {
  const length = dist(from, to), z = heightAt(weapon.look, length, 0);
  w.shots.push({
    id: w.rng.int(1, 2 ** 30), // satunnainen, jottei numerosta voi päätellä muiden laukauksia
    from: vec(from), to: vec(to), x: from.x, y: from.y, px: from.x, py: from.y, z, pz: z,
    length, step: 0, steps: flightSteps(weapon, length), born: w.tick, team: shooter.team, weapon, damage, attacker: shooter.id,
  });
}

/** Missä kohdassa janaa a→b (0..1) ollaan ensi kerran enintään r:n päässä pisteestä c. Infinity = ei missään. */
function enterCircle(a: Vec, b: Vec, c: Vec, r: number): number {
  const dx = b.x - a.x, dy = b.y - a.y, fx = a.x - c.x, fy = a.y - c.y, gap = fx * fx + fy * fy - r * r;
  if (gap <= 0) return 0;
  const len2 = dx * dx + dy * dy, along = fx * dx + fy * dy, disc = along * along - len2 * gap;
  if (len2 === 0 || along >= 0 || disc < 0) return Infinity;
  const t = (-along - Math.sqrt(disc)) / len2;
  return t <= 1 ? t : Infinity;
}

/** Janan a→b osuus (0..1), joka on rakennuksen ruuduissa, tai null. */
function insideRect(a: Vec, b: Vec, r: { x: number; y: number; size: number }): [number, number] | null {
  let t0 = 0, t1 = 1;
  for (const k of ['x', 'y'] as const) {
    const d = b[k] - a[k], lo = r[k], hi = r[k] + r.size;
    if (d === 0) { if (a[k] < lo || a[k] > hi) return null; continue; }
    const u = (lo - a[k]) / d, v = (hi - a[k]) / d;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

const isWall = (b: Building): boolean => b.kind === 'wall' || b.kind === 'gate';

/** Siirtää ammusta askeleen. Palauttaa räjähdyspaikan, jos ammus osui johonkin tai lensi perille. */
export function fly(w: World, s: Shot): Vec | null {
  const a = { x: s.x, y: s.y }, q0 = s.step / s.steps, q1 = ++s.step / s.steps;
  const b = { x: s.from.x + (s.to.x - s.from.x) * q1, y: s.from.y + (s.to.y - s.from.y) * q1 };
  s.px = a.x; s.py = a.y; s.pz = s.z;
  s.x = b.x; s.y = b.y; s.z = heightAt(s.weapon.look, s.length, q1);
  const travelled = (t: number): number => s.length * (q0 + (q1 - q0) * t);
  if (s.weapon.look === 'bomb' && s.z > BODY_HEIGHT) return null;
  let first = Infinity, at: Vec | null = null;
  // Vihollinen pysäyttää ammuksen. Katapultti ei osu aivan viereen, joten sen kivi lentää lähimpien yli.
  for (const u of w.units) {
    if (u.dead || u.safe || !hostile(s.team, u) || spared(s.team, u) || layerOf(u) !== 'ground') continue;
    const t = enterCircle(a, b, u, HIT_RADIUS);
    if (t < first && travelled(t) >= s.weapon.minRange) { first = t; at = vec(u); }
  }
  for (const o of w.buildings) {
    if (o.hp <= 0 || o.id === s.attacker) continue;
    const foe = o.team !== s.team;
    if (!foe && !isWall(o)) continue;
    const span = insideRect(a, b, o);
    if (!span) continue;
    let t = span[0];
    if (foe) { if (travelled(t) < s.weapon.minRange) continue; }
    else {
      // Oman muurin yli lennetään, kunnes ammus on lentänyt tarpeeksi pitkään ja laskeutunut tarpeeksi alas. Laskeva ammus on matalimmillaan muurin takareunalla.
      t = span[1];
      if (travelled(t) < WALL_TRAVEL || heightAt(s.weapon.look, s.length, q0 + (q1 - q0) * t) > WALL_HEIGHT) continue;
    }
    if (t < first) { first = t; at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
  }
  return at ?? (s.step >= s.steps ? vec(s.to) : null);
}

/** Ammus näkymään. from kerrotaan vain sille, joka näkee lähtöpaikan. */
export const shotView = (s: Shot, from: boolean): ShotView => ({
  id: s.id, kind: s.weapon.look as ShotView['kind'], x: s.x, y: s.y, px: s.px, py: s.py, z: s.z, pz: s.pz,
  angle: Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x), from: from ? vec(s.from) : null,
});
export const hitView = ({ kind, from, to, splash, z, blocked, dive }: HitView): HitView => ({ kind, from: vec(from), to: vec(to), splash, ...(z !== undefined ? { z } : {}), ...(blocked ? { blocked } : {}), ...(dive ? { dive } : {}) });
