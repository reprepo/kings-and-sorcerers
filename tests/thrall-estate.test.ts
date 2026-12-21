import { describe, expect, it } from 'vitest';
import { arena, FOUR } from './arena';
import { castNow } from '../src/sim/magic';

describe('hallittu yksikkö, kun sen omistaja lähtee', () => {
  it('vapautuessaan yksikkö palaa perijälle eikä lähteneelle pelaajalle', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const w = a.w;
    const victim = a.put(2, 'swordsman', 20, 19); // pelaaja 2 (tiimi 0)
    const sorc = a.put(1, 'sorcerer', 24, 19);    // pelaaja 1 (tiimi 1)
    sorc.mana = 999;
    castNow(w, sorc, victim, 'mindControl');
    expect(victim.master).toBe(1);
    const p2 = w.players[2];
    p2.left = true; p2.king.hp = 0; p2.king.dead = true; // pelaaja 2 lähtee, perillinen 0
    a.run(3);
    expect(victim.owner).toBe(0);
    sorc.hp = 0; sorc.dead = true; // hallinta päättyy
    a.run(3);
    expect(victim.thrall).toBeNull();
    expect(victim.master).toBe(0); // saatu: 2 (lähtenyt pelaaja)
  });
});
