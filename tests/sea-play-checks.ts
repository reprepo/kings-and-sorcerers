// Koko Saaristotutoriaali yhtenä pelinä: tarkistukset, jotka ajetaan kummallakin puolella omassa tiedostossaan (rinnakkain).
import { expect, it } from 'vitest';
import { createTutorial } from '../src/sim/game';
import { ISLANDS } from '../src/sim/tutorial-sea-map';
import type { SeaStepId } from '../src/sim/tutorial-sea-kit';
import type { Faction } from '../src/sim/types';
import { playSea, SeaPlayer } from './sea-player';

/** delay = askeleita ennen pelaajan ensimmäistä käskyä: lopputaistelun kulku riippuu hetkestä, jona se alkaa. */
export function testWholeGame(faction: Faction, delay = 0): void {
  it(`${faction}: vaiheet 1–16 pelataan peräkkäin ilman ohituksia, ja vihollisen kuningas kaatuu`, () => {
    const g = createTutorial(faction, 'sea');
    for (let i = 0; i < delay; i++) g.step();
    const p = new SeaPlayer(g, faction);
    const atHome = (): number => p.on('home', 'swordsman', 'spearman', 'archer').length;
    const at: Partial<Record<SeaStepId, () => void>> = {
      convoy: () => expect(p.on('drill', 'swordsman', 'spearman', 'archer')).toHaveLength(4),
      enemy_landing: () => { expect(atHome()).toBe(6); expect(p.own('transportShip')).toHaveLength(1); expect(p.own('fighterShip')).toHaveLength(2); },
      special_ship: () => expect(p.own('transportShip', 'fighterShip').every((u) => u.hp === u.maxHp)).toBe(true),
      winter_ice: () => { expect(p.view.climate!.season).toBe('winter'); expect(p.view.buildings.filter((b) => b.kind === 'main')).toHaveLength(1); },
      bombardment: () => { expect(p.view.climate!.season).toBe('summer'); expect(p.house('castle')).toBeDefined(); },
      final_battle: () => {
        // Rantatornin tuhonnut laiva ei jää yllättäen nousevan puolustuksen eteen.
        const gun = p.own('battleship', 'flagship')[0]!;
        expect(gun.hp).toBeGreaterThan(gun.maxHp * 0.5);
        expect(Math.hypot(gun.x - ISLANDS.foe.at.x, gun.y - ISLANDS.foe.at.y)).toBeGreaterThan(30);
      },
    };
    const seconds = playSea(p, (step, mark) => {
      expect(p.view.result).toBeNull();
      if (mark === '') at[step]?.();
      // Päärakennus on valmis, mutta kotoa tuotu kultakuorma ei vielä riitä.
      if (step === 'island_capture' && mark === 'paarakennus') expect(p.step).toBe('island_capture');
      if (step === 'final_battle' && mark === 'armeija') expect(p.own('flagship')).toHaveLength(1);
    });
    expect(p.view.result).toBe('won');
    for (const [step, s] of seconds) if (step !== 'final_battle') expect(s, step).toBeLessThan(step === 'bombardment' ? 150 : 120); // kehitys ja lippulaiva peräkkäin
  }, 600_000);
}
