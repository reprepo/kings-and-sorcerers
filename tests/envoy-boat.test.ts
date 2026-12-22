// Saariston alku: velhon oppilas istuu scoutin veneessä. Oppilas ei saa jäädä kyytiin, vaikka scoutin kotimatka keskeytyy.
import { describe, expect, it } from 'vitest';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { sameIsland } from '../src/sim/regions';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZES, T, TPS, type MatchSetup } from '../src/sim/types';
import { tileOf } from '../src/sim/world';

const seat = (team: number, faction: 'brute' | 'noble' = 'brute') => ({ faction, team: team as 0, control: 'seat' as const });
const islands = (seed: string): MatchSetup =>
  ({ seed, mapKind: 'archipelago', mapSize: MAP_SIZES.huge, players: [seat(0, 'brute'), seat(1, 'noble')] });

function afloat() {
  const s = createScenario(islands('vene')), w = s.world, p = w.players[0], e = s.envoys[0];
  finishBuilding(w, addBuilding(w, 0, 'main', Math.floor(p.base.x) - 1, Math.floor(p.base.y) - 1));
  for (let i = 0; i < 40 && !e.unit; i++) stepScenario(s);
  const scout = e.unit!, pupil = e.pupil!;
  expect([pupil.aboard, scout.rowing]).toEqual([scout.id, true]);
  return { s, w, p, scout, pupil };
}

describe('velhon oppilas scoutin veneessä, kun kotimatka keskeytyy', () => {
  it('merelle pysäytetty scout jatkaa kotiin ja tuo oppilaan rantaan', () => {
    const { s, w, p, scout, pupil } = afloat();
    for (let i = 0; i < 2 * TPS; i++) stepScenario(s);
    expect(scout.rowing).toBe(true);
    // Pelaajan oma käsky katkaisee kotimatkan keskelle merta.
    receiveOrder(w, scout, makeOrder(w, 0, { unitIds: [scout.id], kind: 'stop', points: [] }, [scout], scout.nav.slice()));
    for (let i = 0; i < 40 * TPS && pupil.aboard; i++) stepScenario(s);
    expect([pupil.aboard, scout.cargo, pupil.dead]).toEqual([0, [], false]);
    expect(w.ground[0][tileOf(pupil, w.mapSize)]).not.toBe(T.WATER);
    expect(sameIsland(w.regions, pupil, p.base)).toBe(true);
    for (let i = 0; i < 40 * TPS && pupil.safe; i++) stepScenario(s);
    expect(Math.hypot(pupil.x - p.base.x, pupil.y - p.base.y)).toBeLessThan(10);
  });

  it('kyydissä istuva oppilas pysyy turvassa rantaan asti', () => {
    const { s, scout, pupil } = afloat();
    for (let i = 0; i < 20 * TPS && pupil.aboard; i++) {
      expect(pupil.safe).toBe(true);
      expect(scout.safe).toBe(true);
      stepScenario(s);
    }
    expect(pupil.aboard).toBe(0);
  });
});
