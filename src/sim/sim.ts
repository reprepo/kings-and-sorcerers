// Yksi askel totuutta ja sen jälkeen jokaisen pelaajan tiedon päivitys.
import { freezeBelief, hearCourier, linkAllies, noteCourierDeparted, observeOwn, planningMap, say, seeWorld, syncHoldings, transferEstate } from './belief';
import { removeDestroyed, stepConstruction, stepTraining } from './buildings';
import { emptyChart } from './chart';
import { recordFallenSnowMarks, stepClimate, stepIceAndMarks } from './climate';
import { fightStep, stepTowers } from './combat';
import { stepScript } from './enemy';
import { stepEnvoy } from './envoy';
import { followUnitStep } from './follow';
import { castStep, release, stepMagic } from './magic';
import { cancelAllDispatches, chiefDispatchStep, courierStep, messengerMeetStep } from './messengers';
import { followOrder, halt, holdPost, lookAround, moveAll, stampBuildings } from './movement';
import { exitSpot } from './places';
import { nextStep } from './orders';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { drawSketch } from './scouts';
import { moleStep, stepSpies, stepTrails } from './special';
import { TPS } from './types';
import { STATS, sketches } from './units';
import { stepShots } from './weapons';
import { fleeStep, nearestMine, workStep, type Crews } from './workers';
import { addUnit, alliesOf, matchOver, resultFor, vec, type Courier, type Player, type Unit, type World } from './world';

const LOOK_EVERY = 4;
const SKETCH_EVERY = 5;
const KING_REST = 10 * TPS;      // näin kauan viimeisestä osumasta kuningas alkaa parantua
const KING_HEAL = 2 / TPS;       // hp askelta kohti

/** Palauttaa true, kun ottelu on ratkennut. Tuloksen kertoo resultFor. */
export function stepScenario(s: Scenario): boolean {
  const w = s.world;
  w.tick++;
  w.hits = []; w.fallen = []; w.changed = []; w.news = [];
  w.plans = 0;
  stepClimate(w);
  for (const u of w.units) {
    u.px = u.x; u.py = u.y; u.vx = 0; u.vy = 0;
    if ((w.tick + u.id) % LOOK_EVERY === 0) lookAround(w, u);
  }
  stepShots(w);
  for (const one of s.scripts) stepScript(w, one);

  const returned: { unit: Unit; courier: Courier }[] = [];
  const crews: Crews = new Map();
  for (const u of w.units) {
    if (u.dead) continue;
    if (u.courier && !u.thrall) {
      if (courierStep(w, u)) {
        returned.push({ unit: u, courier: u.courier });
        u.courier = null;
        u.sparedBy = null;
        halt(u);
        u.post = vec(u);
      }
      continue;
    }
    if (u.meetChiefId !== 0 && !u.thrall && messengerMeetStep(w, u)) continue;
    if (u.kind === 'mole' && moleStep(w, u)) continue;
    if (u.kind === 'worker' && !u.thrall && fleeStep(w, u)) continue;
    if (u.dispatches.length > 0 && !u.thrall) {
      if (chiefDispatchStep(w, u, (courier, d) => {
        const b = w.players[u.owner].belief;
        if (b) noteCourierDeparted(w, b, courier, d.order, d.targets);
      })) continue;
    }
    if (fightStep(w, u) || u.rooted) continue;
    if (u.current?.kind === 'cast') castStep(w, u);
    else if (u.active) followOrder(w, u);
    else if (u.followId) followUnitStep(w, u, crews);
    else if (!workStep(w, u, crews)) holdPost(w, u);
    if (u.stepDone) nextStep(w, u);
  }
  stepTowers(w);
  moveAll(w);
  stepIceAndMarks(w);
  stepTrails(w);
  stepSpies(w);
  stepConstruction(w, crews);
  trainUnits(w);
  removeDestroyed(w);
  for (const e of s.envoys) stepEnvoy(w, e);
  stepMagic(w);
  for (const u of w.units) if (u.sketch && !u.dead && (w.tick + u.id) % SKETCH_EVERY === 0) drawSketch(w, u);

  w.fallen = w.units.filter((u) => u.dead);
  recordFallenSnowMarks(w);
  const home = returned.filter((r) => !r.unit.dead);
  if (w.fallen.length > 0) {
    for (const u of w.fallen) cancelAllDispatches(w, u);
    w.units = w.units.filter((u) => !u.dead);
    for (const u of w.fallen) w.byId.delete(u.id);
  }
  // Jos toinen kuningas kaatui, omaisuus siirtyy elävälle liittolaiselle. FFA:ssa putoajan joukot ja rakennukset tuhoutuvat.
  const over = matchOver(w);
  for (const p of w.players) {
    if (!p.king.dead || p.heir !== null || p.eliminated) continue;
    const heir = alliesOf(w, p.id).find((a) => !a.king.dead);
    if (heir) {
      transferEstate(w, p, heir);
    } else if (!over) {
      eliminatePlayer(w, p);
    }
  }
  for (const p of w.players) if (p.belief && p.heir === null && !p.eliminated) observeOwn(w, p.belief);
  linkAllies(w);
  for (const p of w.players) if (p.belief && p.heir === null && !p.eliminated) inform(w, p, home.filter((r) => r.unit.owner === p.id), over);

  for (const { king: k } of w.players) if (!k.dead && w.tick - k.attackedAt > KING_REST) k.hp = Math.min(STATS.commander.hp, k.hp + KING_HEAL);
  return over;
}

/** Pelaaja putoaa kesken FFA-ottelun: kaikki hänen joukkonsa ja rakennuksensa tuhoutuvat. */
function eliminatePlayer(w: World, fallen: Player): void {
  fallen.eliminated = true;
  fallen.gold = 0;
  fallen.wood = 0;
  for (const u of w.units) {
    if (!u.dead && u.thrall && u.master === fallen.id) release(w, u);
  }
  let killed = false;
  for (const u of w.units) {
    if (!u.dead && u.owner === fallen.id) {
      u.hp = 0;
      u.dead = true;
      w.fallen.push(u);
      w.byId.delete(u.id);
      killed = true;
    }
  }
  if (killed) w.units = w.units.filter((u) => !u.dead);
  let razed = false;
  for (const b of w.buildings) {
    if (b.owner === fallen.id && b.hp > 0) { b.hp = 0; razed = true; }
  }
  if (razed) removeDestroyed(w);
  fallen.ours.clear();
  freezeBelief(w, fallen);
  for (const other of w.players) {
    if (other.id !== fallen.id && !other.eliminated && other.belief) {
      say(w, other.belief, { k: 'playerEliminated', name: fallen.name }, 'info');
    }
  }
}

/** Pelaajan tieto tämän askeleen jälkeen. home = hänen juuri palanneet viestinviejänsä. */
function inform(w: World, p: Player, home: { unit: Unit; courier: Courier }[], over: boolean): void {
  const b = p.belief;
  if (!b) return;
  seeWorld(w, b);
  for (const r of home) hearCourier(w, b, r.unit, r.courier);
  if (home.length > 0) syncHoldings(w, b); // kertomus voi vapauttaa ruokaa
  updateRoutes(w, b);
  if (!over) return;
  const result = resultFor(w, p.team);
  if (result === 'won') say(w, b, { k: 'victory' }, 'good');
  if (result === 'lost') say(w, b, { k: 'defeat' }, 'bad');
}

/** Koulutetut joukot tulevat rakennuksen viereen. Ne tuntevat omistajansa kartan. */
function trainUnits(w: World): void {
  for (const { kind, from } of stepTraining(w)) {
    const b = w.players[from.owner].belief;
    const u = addUnit(w, from.owner, kind, exitSpot(w, from), b ? planningMap(b).slice() : undefined);
    stampBuildings(w, u);
    if (sketches(kind)) u.sketch = emptyChart(w.mapSize);
    if (kind !== 'worker') continue;
    const mine = nearestMine(w, u);
    if (mine !== null) u.gather = { kind: 'gold', tile: mine };
  }
}
