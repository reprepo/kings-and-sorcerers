// Velhon oppilaan ylennys velhoksi magical sanctumissa (UUDET_JOUKOT.md, luku 5). Oppilas kävelee itse sanctumille, maksaa hinnan
// erotuksen ja on ylennyksen ajan sisällä: aboard = sanctumin id, joten kyydissä olevan säännöt pitävät sen näkymättömissä ja turvassa
// (transport.ts). Yksikkö pysyy samana, joten sen tunnus, mana ja ryhmävalinta säilyvät. Vain laji vaihtuu.
import { knownFoodUsed } from './belief';
import { foodCap, refund } from './buildings';
import { PROMOTION } from './data';
import { follow, halt, plan } from './movement';
import { slotsAround } from './path';
import { REACH, centreOf, exitSpot, rectDist, ringSpot, sanctumOf } from './places';
import { TPS } from './types';
import { isArmed, isSupport } from './units';
import { disembark } from './transport';
import { devRule, maxHpOf, vec, type Building, type Unit, type World } from './world';

const MAX_MISSES = 4; // näin monta sanctumin vierusruutua kokeillaan

/** Ylennysvaihe (step.kind === 'promote'): sanctumin viereen ja sisään. Jos varat puuttuvat, oppilas jää oven eteen. */
export function promoteStep(w: World, u: Unit): void {
  const b = sanctumOf(w, u.owner, u.current!.targetId);
  if (!b) { endStep(u); return; }
  if (rectDist(u, b) <= REACH) { enter(w, u, b); return; }
  u.spot ??= ringSpot(w, u, b);
  if (!u.spot) { endStep(u); return; }
  if (u.goal !== u.spot) plan(w, u, u.spot);
  if (!follow(w, u)) return;
  halt(u);
  u.spot = null;
  if (++u.misses > MAX_MISSES) endStep(u);
}

function endStep(u: Unit): void {
  halt(u);
  u.post = vec(u); u.spot = null; u.misses = 0;
  u.stepDone = true;
}

function enter(w: World, u: Unit, b: Building): void {
  const p = w.players[u.owner], { belief } = p, free = devRule(w, 'free', u.owner), { cost, food, seconds } = PROMOTION;
  if (!free && (p.gold < cost.gold || p.wood < cost.wood || (belief && knownFoodUsed(w, belief) + food > foodCap(w, u.owner)))) {
    w.news.push({ kind: 'promoteLack', owner: u.owner, what: null, at: vec(u), unitId: u.id });
    endStep(u);
    return;
  }
  const paid = free ? { gold: 0, wood: 0 } : { ...cost };
  p.gold -= paid.gold; p.wood -= paid.wood;
  halt(u);
  u.current = null; u.spot = null; u.misses = 0;
  u.promotion = { left: seconds * TPS, total: seconds * TPS, cost: paid };
  u.aboard = b.id;
  const at = centreOf(b);
  u.x = u.px = at.x; u.y = u.py = at.y;
}

/** Ylennykset etenevät. Jos sanctum tuhoutuu kesken, oppilas tulee ulos ja jäljellä oleva osuus hinnasta palautetaan. */
export function stepPromotions(w: World): void {
  for (const u of w.units) {
    const rise = u.promotion;
    if (!rise || u.dead) continue;
    const b = w.buildings.find((o) => o.id === u.aboard && o.owner === u.owner && o.hp > 0);
    if (!b) {
      refund(w, u.owner, rise);
      u.promotion = null;
      disembark(w, u, slotsAround(w.ground[u.team], u, 1)[0] ?? vec(u));
      continue;
    }
    if (--rise.left > 0 && !devRule(w, 'fastTrain', u.owner)) continue;
    const health = u.hp / maxHpOf(w, u);
    u.promotion = null;
    u.kind = 'sorcerer';
    u.hp = maxHpOf(w, u) * health;
    u.stance = isArmed(u.kind) ? 'fireAtWill' : 'dontAttack'; u.hold = isSupport(u.kind); // kuten juuri koulutetulla velholla
    disembark(w, u, exitSpot(w, b, u.kind));
    w.news.push({ kind: 'promoted', owner: u.owner, what: null, at: vec(u), unitId: u.id });
  }
}
