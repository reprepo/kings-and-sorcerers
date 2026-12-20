// Ruutikärry (UUDET_JOUKOT.md, luku 2): räjähdys, ketjuräjähdys ja ansa.
//
// Kärry räjähtää kerran ja tuhoutuu, kuten tulilaiva. Ammuttu tai lyöty kärry vain hajoaa, mutta mikä tahansa räjähdys sen
// vieressä sytyttää sen. Märkä ruuti (weather.ts) ei räjähdä: kärry odottaa, kunnes se kuivuu.
//
// Ansa on kytkettävä tila (Unit.trap). Paikallaan seisova kärry näyttää silloin puulta (Unit.fakeTree ≠ 0), eikä vihollinen
// huomaa sitä joukoksi (noticeable). Uusi liikekäsky poistaa naamion, mutta saman käskyn mukana annettu ansa jää voimaan ja
// naamio tulee perillä. Vihollinen saa valepuusta vain paikan ja satunnaisen tunnuksen, josta ei näe omistajaa: yksikön
// tunnus kertoisi sen.
import { POWDER_CART, isCarrierOfNews } from './data';
import { halt } from './movement';
import type { Vec } from './types';
import { STATS, type Weapon } from './units';
import { blast, canHit, noticeable } from './weapons';
import { soaked } from './weather';
import { dist, hostile, vec, type Unit, type World } from './world';

/** Räjäyttää kärryn paikallaan: täysi vahinko kaikille säteen sisällä, myös omille. false = ruuti on märkää. */
export function detonate(w: World, u: Unit): boolean {
  if (soaked(w, u)) return false;
  const at = vec(u);
  u.cloakUntil = 0;
  u.foughtAt = w.tick;
  u.hp = 0;
  u.dead = true; // ennen räjähdystä, jottei ketju palaa tähän kärryyn
  w.hits.push({ kind: 'fireball', from: at, to: at, splash: POWDER_CART.radius });
  blast(w, u.team, at, POWDER_CART.radius, STATS.powderCart.weapon!, POWDER_CART.damage, u.id);
  return true;
}

/** Sytyttääkö aseen räjähdys ruudin: kaikki paitsi jätin laaja isku ja ilmatorjunnan raketit. */
export const sparks = (weapon: Weapon): boolean => weapon.look !== 'melee' && weapon.hits.some((l) => l !== 'air');
/** Kärryt, jotka räjähdys tässä kohdassa sytyttää, syntymäjärjestyksessä. Ne eivät ota räjähdyksestä vahinkoa vaan räjähtävät itse. */
export const cartsNear = (w: World, at: Vec): Unit[] =>
  w.units.filter((u) => u.kind === 'powderCart' && !u.dead && !u.safe && u.aboard === 0 && dist(u, at) <= POWDER_CART.radius && !soaked(w, u));
/** Ketjuräjähdys. Jokainen kärry räjähtää enintään kerran, koska se on kuollut ennen omaa räjähdystään. */
export function ignite(w: World, carts: readonly Unit[]): void {
  for (const c of carts) if (!c.dead) detonate(w, c);
}

// ---- Ansa ----

const TREE_IDS = 1_000_000_000; // valepuiden tunnukset ovat kaukana yksiköiden numeroista

/** Seisooko ansaksi kytketty kärry paikallaan, jolloin se näyttää puulta. */
export const hides = (u: Unit): boolean => u.trap && !u.active && !u.current && u.queue.length === 0 && u.followId === 0 && !u.area;

/** Naamioitunut kärry pysyy paikallaan eikä taistele: palauttaa silloin true. */
export function trapStep(w: World, u: Unit): boolean {
  if (u.trap && u.current && u.current.seq > u.trapSeq) u.trap = false;
  if (!hides(u)) { u.fakeTree = 0; return false; }
  if (u.fakeTree === 0) {
    do u.fakeTree = TREE_IDS + w.rng.int(0, TREE_IDS); while (w.units.some((o) => o !== u && o.fakeTree === u.fakeTree));
    u.target = 0; u.siege = 0; u.engageFrom = null;
    halt(u);
    u.post = vec(u);
  }
  return true;
}

/** Ansat laukeavat, kun vihollinen on vieressä. Viestinviejät ja tiedustelijat kelpaavat vain pelaajan luvalla (trapAll). */
export function stepTraps(w: World): void {
  const weapon = STATS.powderCart.weapon!;
  for (const u of w.units) {
    if (u.fakeTree === 0 || u.dead) continue;
    const sprung = w.units.some((o) => !o.dead && dist(o, u) <= POWDER_CART.reach && hostile(u.team, o) && canHit(weapon, o) && !o.burrowed
      && (u.trapAll || !isCarrierOfNews(o.kind)) && noticeable(w, o));
    if (sprung) detonate(w, u);
  }
}

/** Valepuun tunnus käskyssä yksikön numeroksi. 0 = puuta ei enää ole, muut tunnukset menevät läpi sellaisinaan. */
export const fakeTreeUnit = (w: World, id: number): number => (id < TREE_IDS ? id : w.units.find((u) => u.fakeTree === id && !u.dead)?.id ?? 0);
