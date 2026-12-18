// Testisivun näkymä fleet: kaikki seitsemän laivaa riveittäin (oma, vihollinen, haamu, merkintä) ja oma sukellusvene sukelluksissa.
// Oman puolen faction tulee osoitteesta (&faction=noble|brute), vihollisrivillä on molemmat factionit vuorotellen.
import { MAP_SIZE, T, type UnitKind } from '../src/sim/types';
import type { Extra, Kit } from './render-2b';

const N = MAP_SIZE;
const FLEET: UnitKind[] = ['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine'];

export function fleetScene(k: Kit): Extra {
  const { view, truth, own, foe, movers, boss } = k;
  view.mapKind = 'archipelago';
  for (let y = 52; y < 96; y++) for (let x = 40; x < N; x++) { const i = y * N + x; truth[i] = y < 56 ? T.GRASS : T.WATER; view.chart.terrain[i] = truth[i]; }
  boss.x = boss.px = 60; boss.y = boss.py = 54;
  const col = (i: number): number => 46 + i * 6.6;
  FLEET.forEach((kind, i) => {
    const x = col(i);
    own(kind, x, 60, { hp: 120 });
    const e = foe(kind, x, 66.5, i % 2 ? 1 : 0.5);
    if (i % 2) e.faction = view.enemyFaction === 'brute' ? 'noble' : 'brute'; // molemmat factionit vihollisrivillä
    own(kind, x, 73, { live: false });
    k.mark(kind, x, 79, 0.2);
  });
  // Sukelluksissa oleva oma sukellusvene ja liikkuvat laivat (vana)
  own('submarine', 52, 86, { submerged: true, state: 'moving' });
  const runner = own('fighterShip', 64, 86, { state: 'moving' }), heavy = own('battleship', 80, 87, { state: 'moving' });
  movers.push({ u: runner, path: (t) => ({ x: 62 + ((t * 2) % 14), y: 86 }) });
  movers.push({ u: heavy, path: (t) => ({ x: 82 - ((t * 0.8) % 10), y: 87.5 }) });
  return { after: null, hits: null };
}
