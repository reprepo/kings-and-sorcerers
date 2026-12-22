// Säästö uuteen päärakennukseen ennen kuin omat kaivokset tyhjenevät (docs/VAIHE6.md, Saariston maihinnousut 2).
import { describe, expect, it } from 'vitest';
import { dwindling } from '../src/ai/economy';
import { SKILLS } from '../src/ai/levels';
import { createMind, type Mind } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { MIN, harbour, stage, type Stage } from './ai-stage';

const mind = (s: Stage): Mind => createMind(s.game, SKILLS.normal, new Dice('säästö'));

describe('säästö uuteen päärakennukseen', () => {
  const mines = (gold: number) => stage((v) => {
    harbour(v, 15, { ship: false, yard: false });
    v.mines = [{ id: 1, x: Math.floor(v.base.x) - 6, y: Math.floor(v.base.y) - 1, size: 2, gold } as never, { id: 2, x: 30, y: 20, size: 2, gold: 6500 } as never];
    for (const u of v.own) if (u.kind === 'worker') u.job = 'gold';
  }, 'classic');

  it('alkaa, kun oman kaivoksen kulta riittää enää noin neljäksi minuutiksi, eikä vasta tyhjällä kaivoksella', () => {
    expect(dwindling(mind(mines(6000)))).toBe(false);
    expect(dwindling(mind(mines(2000)))).toBe(true);
  });

  it('ei alussa: ennen tason laajentumisaikaa ei säästetä', () => {
    const s = mines(2000); s.view.tick = MIN;
    expect(dwindling(mind(s))).toBe(false);
  });
});
