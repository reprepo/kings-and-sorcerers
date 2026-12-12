// Yksi askel totuutta ja sen jälkeen pelaajan tiedon päivitys.
import { hearCourier, observe, planningMap, say, syncHoldings, type Belief } from './belief';
import { removeDestroyed, stepConstruction, stepTraining } from './buildings';
import { emptyChart } from './chart';
import { fightStep, stepTowers } from './combat';
import { stepPatrols, stepWaves } from './enemy';
import { stepEnvoy } from './envoy';
import { courierStep } from './messengers';
import { followOrder, holdPost, lookAround, moveAll, stampBuildings } from './movement';
import { exitSpot } from './places';
import { nextStep } from './orders';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { drawSketch } from './scouts';
import { moleStep, stepSpies, stepTrails } from './special';
import { TPS, type GameView } from './types';
import { STATS, sketches } from './units';
import { stepShots } from './weapons';
import { nearestMine, workStep, type Crews } from './workers';
import { addUnit, type Unit, type World } from './world';

const LOOK_EVERY = 4;
const SKETCH_EVERY = 5;
const KING_REST = 10 * TPS;      // näin kauan viimeisestä osumasta kuningas alkaa parantua
const KING_HEAL = 2 / TPS;       // hp askelta kohti

export function stepScenario(s: Scenario): GameView['result'] {
  const w = s.world;
  w.tick++;
  w.hits = []; w.fallen = []; w.changed = []; w.news = [];
  w.plans = 0;
  for (const u of w.units) {
    u.px = u.x; u.py = u.y; u.vx = 0; u.vy = 0;
    if ((w.tick + u.id) % LOOK_EVERY === 0) lookAround(w, u);
  }
  stepShots(w);
  stepPatrols(w, s.patrols);
  stepWaves(w, s.waves);

  const returned: Unit[] = [];
  const crews: Crews = new Map();
  for (const u of w.units) {
    if (u.dead) continue;
    if (u.courier) { if (courierStep(w, u)) returned.push(u); continue; }
    if (u.kind === 'mole' && moleStep(w, u)) continue;
    if (fightStep(w, u) || u.rooted) continue;
    if (u.active) followOrder(w, u);
    else if (!workStep(w, u, crews)) holdPost(w, u);
    if (u.stepDone) nextStep(w, u);
  }
  stepTowers(w);
  moveAll(w);
  stepTrails(w);
  stepSpies(w);
  stepConstruction(w, crews);
  trainUnits(w, s.belief);
  removeDestroyed(w);
  if (s.envoy) stepEnvoy(w, s.envoy);
  for (const u of w.units) if (u.sketch && !u.dead && (w.tick + u.id) % SKETCH_EVERY === 0) drawSketch(w, u);

  w.fallen = w.units.filter((u) => u.dead);
  const home = returned.filter((u) => !u.dead);
  if (w.fallen.length > 0 || home.length > 0) {
    w.units = w.units.filter((u) => !u.dead && !home.includes(u));
    for (const u of w.fallen) w.byId.delete(u.id);
    for (const u of home) w.byId.delete(u.id);
  }
  observe(w, s.belief);
  for (const u of home) hearCourier(w, s.belief, u);
  if (home.length > 0) syncHoldings(w, s.belief); // kertomus voi vapauttaa ruokaa
  updateRoutes(w, s.belief);

  for (const k of w.commanders) if (!k.dead && w.tick - k.attackedAt > KING_REST) k.hp = Math.min(STATS.commander.hp, k.hp + KING_HEAL);

  if (w.commanders[1].dead) { say(w, s.belief, 'Vihollisen kuningas on kaatunut. Voitto!', 'good'); return 'won'; }
  if (w.commanders[0].dead) { say(w, s.belief, 'Kuningas on kaatunut. Tappio.', 'bad'); return 'lost'; }
  return null;
}

/** Koulutetut joukot tulevat rakennuksen viereen. Ne tuntevat pelaajan kartan. */
function trainUnits(w: World, b: Belief): void {
  for (const { kind, from } of stepTraining(w)) {
    const u = addUnit(w, 0, kind, exitSpot(w, from), planningMap(b).slice());
    stampBuildings(w, u.nav);
    if (sketches(kind)) u.sketch = emptyChart();
    if (kind !== 'worker') continue;
    const mine = nearestMine(w, u);
    if (mine !== null) u.gather = { kind: 'gold', tile: mine };
  }
}
