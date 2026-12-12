// Yksi askel totuutta ja sen jälkeen pelaajan tiedon päivitys.
import { hearCourier, observe, say } from './belief';
import { fightStep, soldiersAlive } from './combat';
import { stepPatrols } from './enemy';
import { courierStep } from './messengers';
import { followOrder, holdPost, lookAround, moveAll } from './movement';
import { updateRoutes } from './routes';
import type { Scenario } from './scenario';
import { drawSketch } from './scouts';
import type { GameView } from './types';
import type { Unit } from './world';

const LOOK_EVERY = 4;
const SKETCH_EVERY = 5;

export function stepScenario(s: Scenario): GameView['result'] {
  const w = s.world;
  w.tick++;
  w.hits = [];
  w.fallen = [];
  for (const u of w.units) {
    u.px = u.x; u.py = u.y; u.vx = 0; u.vy = 0;
    if ((w.tick + u.id) % LOOK_EVERY === 0) lookAround(w, u);
  }
  stepPatrols(w, s.patrols);

  const returned: Unit[] = [];
  for (const u of w.units) {
    if (u.dead) continue;
    if (u.courier) { if (courierStep(w, u)) returned.push(u); continue; }
    if (fightStep(w, u) || u.rooted) continue;
    if (u.active) followOrder(w, u); else holdPost(w, u);
  }
  moveAll(w);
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
  updateRoutes(w, s.belief);

  if (w.commanders[1].dead) { say(w, s.belief, 'Vihollisen pääkomentaja on kaatunut. Voitto!', 'good'); return 'won'; }
  if (w.commanders[0].dead) { say(w, s.belief, 'Pääkomentaja on kaatunut. Tappio.', 'bad'); return 'lost'; }
  if (!soldiersAlive(w, 0)) { say(w, s.belief, 'Kaikki taistelujoukot ovat kaatuneet. Tappio.', 'bad'); return 'lost'; }
  return null;
}
