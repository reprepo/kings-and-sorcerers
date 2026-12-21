// Ruokaraja: samalla askeleella valmistunut joukko ei ole enää jonossa eikä vielä joukoissa, joten toinen rakennus maksaa sen ruoan päälle.
import { describe, expect, it } from 'vitest';
import { knownFoodUsed, syncHoldings } from '../src/sim/belief';
import { foodCap, train } from '../src/sim/buildings';
import { arena } from './arena';

describe('ruokaraja, kun yksi rakennus valmistaa ja toinen maksaa samalla askeleella', () => {
  for (const order of ['finisher first', 'waiter first'] as const) it(order === 'finisher first' ? 'valmistaja ensin' : 'odottaja ensin', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    a.me.gold = a.me.wood = 5000;
    const [first, second] = [a.raise('barracks', 20, 10), a.raise('barracks', 25, 10)];
    const [finisher, waiter] = order === 'finisher first' ? [first, second] : [second, first];
    for (let i = 0; i < 4; i++) a.put(0, 'archer', 30.5 + i, 30.5); // 8 ruokaa
    a.run(2);
    expect(foodCap(a.w, 0)).toBe(10);
    expect(knownFoodUsed(a.w, a.b)).toBe(8);
    expect(train(a.w, 0, finisher.id, 'archer', knownFoodUsed(a.w, a.b))).toBe('ok'); // maksettu: 10/10
    syncHoldings(a.w, a.b);
    expect(finisher.queue[0].unpaid).toBeUndefined();
    train(a.w, 0, waiter.id, 'archer', knownFoodUsed(a.w, a.b));
    expect(waiter.queue[0].unpaid).toBe(true); // jonoon odottamaan ruokaa
    let most = 0;
    a.run(30 * 20, () => { most = Math.max(most, knownFoodUsed(a.w, a.b)); });
    expect(most).toBeLessThanOrEqual(foodCap(a.w, 0)); // nyt 12/10, kun valmistuva rakennus on listassa ennen odottavaa
  });
});
