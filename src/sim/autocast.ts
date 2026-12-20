// Automaattiloitsut (UUDET_JOUKOT.md, luku 6): velhon hallinta tiedon kantajiin ja parannus pahimmin haavoittuneelle, manaajan nosto (corpses.ts).
// Loitsija loitsii vain siitä, missä se on, eikä koske pelaajan käskyihin. Sama näkyvyys ja samat kohdesäännöt kuin itse loitsitulla.
import { raiseNearby } from './corpses';
import { HEAL_AMOUNT, FORGE, isCarrierOfNews, spellInfo } from './data';
import { CAST_GAP, castNow, seesTarget, suits } from './magic';
import { slotsAround } from './path';
import { TPS } from './types';
import { flies } from './units';
import { noticeable } from './weapons';
import { cloaked, dist, maxHpOf, vec, type Unit, type World } from './world';

const RESERVE = 30;             // automaattihallinta jättää aina näin paljon manaa
const RECATCH = 30 * TPS;       // omasta hallinnasta vapautunutta ei kaapata itse heti uudestaan, jotta se pääsee jatkamaan matkaansa
const WAIT_NEAR = FORGE.radius - 2; // saalis pidetään näin lähellä velhoa, jotta väärentäminen onnistuu
const WAIT_GAP = 1.5;

/** Joka askel: automaattiloitsut ja velhon luona odottavat saaliit. */
export function stepAutocast(w: World): void {
  for (const u of w.units) {
    if (u.dead) continue;
    if (u.thrall) { if (u.thrall.wait !== undefined) waitNear(w, u); continue; }
    if (!(u.autocast.mindControl || u.autocast.heal || u.autocast.raiseDead) || !mayCast(w, u)) continue;
    if (u.autocast.raiseDead) { raiseNearby(w, u); continue; }
    const prey = u.autocast.mindControl ? preyFor(w, u) : null;
    if (prey) {
      castNow(w, u, prey, 'mindControl');
      if (!prey.thrall) continue;
      prey.thrall.wait = prey.orderSeq;
      w.news.push({ kind: 'caught', owner: u.owner, what: null, unit: prey.kind, at: vec(prey), unitId: prey.id });
      waitNear(w, prey);
      continue;
    }
    const hurt = u.autocast.heal ? patientFor(w, u) : null;
    if (hurt) castNow(w, u, hurt, 'heal');
  }
}

/** Pelaajan oma loitsu menee edelle: sen mana ja loitsuväli jätetään rauhaan. */
const mayCast = (w: World, u: Unit): boolean =>
  u.aboard === 0 && w.tick >= u.stunUntil && w.tick >= u.castAt + CAST_GAP && u.current?.kind !== 'cast' && !u.queue.some((s) => s.kind === 'cast');

/** Lähin tiedon kantaja, jonka velho näkee kantamalla. */
function preyFor(w: World, u: Unit): Unit | null {
  const { cheapMana, range } = spellInfo(u.kind, 'mindControl');
  if (u.mana < cheapMana + RESERVE) return null;
  let best: Unit | null = null, bestD = Infinity;
  for (const t of w.units) {
    if (!isCarrierOfNews(t.kind) || t.dead || t.team === u.team) continue;
    const d = dist(u, t);
    if (d > range || d > bestD || (d === bestD && best && t.id > best.id)) continue;
    if (t.sparedBy === u.team || (t.letGo?.team === u.team && w.tick - t.letGo.at < RECATCH)) continue;
    if (!noticeable(w, t) || !seesTarget(w, u, t) || !suits(u, t, 'mindControl')) continue;
    best = t; bestD = d;
  }
  return best;
}

/** Pahimmin haavoittunut oma tai liittolaisen joukko kantamalla. Alle loitsun tehon vaurio parannetaan vain, kun kestosta on alle puolet jäljellä. */
function patientFor(w: World, u: Unit): Unit | null {
  const { mana, range } = spellInfo(u.kind, 'heal');
  if (u.mana < mana || cloaked(w, u)) return null; // parannus paljastaisi näkymättömän velhon
  let best: Unit | null = null, bestShare = Infinity;
  for (const t of w.units) {
    if (t.team !== u.team || t.dead) continue;
    const max = maxHpOf(w, t), share = t.hp / max;
    if (t.hp >= max || (max - t.hp < HEAL_AMOUNT && share >= 0.5)) continue;
    if (share > bestShare || (share === bestShare && best && t.id > best.id)) continue;
    if (dist(u, t) > range || !suits(u, t, 'heal') || !seesTarget(w, u, t)) continue;
    best = t; bestShare = share;
  }
  return best;
}

/** Saalis pysyy velhon luona, kunnes isäntä käskee sitä. holdPost vie sen paikalleen. */
function waitNear(w: World, t: Unit): void {
  const by = w.byId.get(t.thrall!.by);
  if (t.orderSeq !== t.thrall!.wait || t.active || t.current || t.followId !== 0 || t.queue.length > 0) { delete t.thrall!.wait; return; }
  if (!by || dist(t.post, by) <= WAIT_NEAR) return;
  const d = Math.max(dist(t, by), 0.01), k = Math.min(1, WAIT_GAP / d);
  const at = { x: by.x + (t.x - by.x) * k, y: by.y + (t.y - by.y) * k };
  t.post = flies(t.kind) ? at : slotsAround(t.nav, at, 1, t)[0] ?? at;
}
