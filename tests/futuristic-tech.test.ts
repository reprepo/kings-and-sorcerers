// Futuristic tech (radiokeskus): 8 000 kultaa, 3 500 puuta -> kaikki omat joukot reaaliajassa ja käskyt heti perille ilman lähettejä.
import { describe, expect, it } from 'vitest';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { BUILDINGS } from '../src/sim/data';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { commandUnits } from '../src/sim/belief';
import { buildView } from '../src/sim/view';
import { addUnit } from '../src/sim/world';
import { canStart } from '../src/ui/economy';

describe('Futuristic tech (radiokeskus)', () => {
  it('maksaa täsmälleen 8 000 kultaa ja 3 500 puuta ja vaatii työläisen', () => {
    expect(BUILDINGS.futuristicTech.cost).toEqual({ gold: 8_000, wood: 3_500 });
    expect(BUILDINGS.futuristicTech.requires).toEqual(['workshop']);
    expect(canStart('worker', 'futuristicTech')).toBe(true);
    expect(canStart('commander', 'futuristicTech')).toBe(false);
  });

  it('valmistuessaan näyttää kaikki omat joukot reaaliajassa ja vie käskyt perille heti ilman lähettejä, ja tuhoutuessaan palauttaa lähetit', () => {
    const s = createScenario(practice('radio-1', 'brute'));
    const w = s.world, p0 = w.players[0], b0 = p0.belief!;
    const farPos = { x: 48.5, y: 48.5 };
    const far = addUnit(w, 0, 'swordsman', farPos);
    const foe = addUnit(w, 1, 'swordsman', { x: farPos.x + 3, y: farPos.y });
    // Merkitään haamu ensin näkyväksi, sitten kauas pimeään.
    b0.ghosts.set(far.id, {
      id: far.id, kind: 'swordsman', x: farPos.x, y: farPos.y, px: farPos.x, py: farPos.y, hp: far.hp,
      state: 'idle', stance: 'fireAtWill', hold: false, returnHome: false, repeat: false, autocast: { mindControl: false, heal: false, raiseDead: false, repair: false }, burrowed: false, shieldWall: false, landed: false, trap: false, trapAll: false, fakeTree: false, job: null, carrying: null, followId: 0,
      mana: 0, cloakUntil: 0, looks: null, thrall: false, busy: false, aboard: 0, cargo: [], oars: false, rowing: false, live: false, seenAt: 0, missing: false,
      missingAt: 0, returnDueAt: 0, primary: false, lost: false, route: [], trip: null, queue: [], litX: -99, litY: -99,
    });
    stepScenario(s);

    // Ennen radiokeskusta kaukainen joukko ei ole yhteydessä eikä valaise vihollista.
    const before = buildView(w, b0);
    expect(before.own.find((u) => u.id === far.id)?.live).toBe(false);
    expect(before.enemies.some((e) => e.id === foe.id)).toBe(false);

    // Rakennetaan keskeneräinen Futuristic tech: vielä ei vaikutusta!
    const bx = Math.floor(p0.base.x) + 3, by = Math.floor(p0.base.y);
    const radio = addBuilding(w, 0, 'futuristicTech', bx, by);
    stepScenario(s);
    expect(buildView(w, b0).own.find((u) => u.id === far.id)?.live).toBe(false);

    // Valmistuu -> kaukainen joukko on heti reaaliajassa, valaisee vihollisen ja tottelee käskyä ilman lähettiä!
    finishBuilding(w, radio);
    stepScenario(s);
    const after = buildView(w, b0);
    expect(after.own.find((u) => u.id === far.id)?.live).toBe(true);
    expect(after.enemies.some((e) => e.id === foe.id)).toBe(true);

    const dest = { x: farPos.x - 4, y: farPos.y - 4 };
    commandUnits(w, b0, { unitIds: [far.id], kind: 'move', points: [dest] });
    expect(w.units.some((u) => u.kind === 'messenger' && u.owner === 0)).toBe(false);
    expect(far.active).not.toBeNull();
    expect(b0.pending).toHaveLength(0);

    // Jos radiokeskus tuhoutuu, kaukainen joukko putoaa takaisin pimeään ja seuraava käsky vaatii viestinviejän.
    radio.hp = 0;
    const msg = addUnit(w, 0, 'messenger', { x: p0.king.x + 1, y: p0.king.y });
    stepScenario(s);
    expect(buildView(w, b0).own.find((u) => u.id === far.id)?.live).toBe(false);
    commandUnits(w, b0, { unitIds: [far.id], kind: 'move', points: [farPos] });
    expect(msg.courier).not.toBeNull();
  });
});
