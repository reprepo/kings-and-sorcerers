// Aluehyökkäys hävittäjällä (ase ei osu rakennuksiin): alueella oleva vihollisen rakennus pitää hävittäjän paikallaan loputtomasti,
// eikä jonossa seuraava käsky ala koskaan.
import { describe, expect, it } from 'vitest';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

function tell(a: Arena, u: Unit, spec: object): void {
  const chief = a.me.king, at = { x: chief.x, y: chief.y };
  chief.x = u.x; chief.y = u.y - 3;
  a.run(1);
  a.command({ unitIds: [u.id], ...spec } as never);
  chief.x = at.x; chief.y = at.y;
}

describe('aluehyökkäys yksiköllä, joka ei pysty rakennuksiin', () => {
  it('hävittäjän aluehyökkäys päättyy, vaikka alueella on vihollisen rakennus, ja jonon siirto alkaa', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const u = a.put(0, 'fighter', 30.5, 40.5);
    const b = a.raise('farm', 50, 40, 1);
    tell(a, u, { kind: 'attack', points: [{ x: 51, y: 41 }], areaRadius: 5, then: [{ kind: 'move', points: [{ x: 30.5, y: 60.5 }] }] });
    let done = false;
    a.run(2500, () => { done ||= gap(u, { x: 30.5, y: 60.5 }) < 1.5; });
    expect(b.hp).toBe(b.maxHp); // hävittäjä ei voi vahingoittaa sitä
    expect({ area: u.area?.kind ?? null, targetId: u.active?.targetId ?? 0 }).toEqual({ area: null, targetId: 0 }); // nyt: { area: 'attack', targetId: farm id }
    expect(done).toBe(true);
  });
});
