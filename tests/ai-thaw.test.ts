// Kuningas ja jäiden lähtö (docs/VAIHE6.md, Saariston maihinnousut 2): jäällä seisova kuningas hukkuisi, ja ottelu päättyisi.
import { describe, expect, it } from 'vitest';
import { offIce } from '../src/ai/defence';
import { SKILLS } from '../src/ai/levels';
import { createMind, look } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { T } from '../src/sim/types';
import { N, harbour, stage } from './ai-stage';

describe('jäiden lähtö', () => {
  const thaw = (warning: boolean, x: number, fleeing = false) => {
    const s = stage((v) => {
      harbour(v, 22);
      for (let y = 0; y < N; y++) for (let i = 50; i < 56; i++) v.chart.terrain[y * N + i] = T.ICE;
      v.climate = { ...v.climate!, season: warning ? 'spring' : 'winter', thawWarning: warning };
      Object.assign(v.own.find((u) => u.id === 1)!, { x, y: 60.5 });
    });
    const m = createMind(s.game, SKILLS.normal, new Dice('sula')); look(m); offIce(m, fleeing);
    return { s, m };
  };

  it('kuningas lähtee jäältä sulamisvaroituksen aikana kuivalle maalle', () => {
    const { s, m } = thaw(true, 53.5), out = s.orders.at(-1)!;
    expect(out).toMatchObject({ kind: 'move', unitIds: [1] });
    expect(m.land[Math.floor(out.points[0]!.y) * N + Math.floor(out.points[0]!.x)]).toBe(T.GRASS);
    expect(out.points[0]!.x).toBeGreaterThan(57); // jään reunalta vielä kahden ruudun päähän
  });

  it('laivaa tai ilmakuljetusta rannassa odottava pakeneva kuningas saa seistä jään vieressä, mutta ei jäällä', () => {
    expect(thaw(true, 56.5).s.orders).toHaveLength(1); // tavallisesti jään viereltä lähdetään
    expect(thaw(true, 56.5, true).s.orders).toEqual([]);
    expect(thaw(true, 53.5, true).s.orders.at(-1)).toMatchObject({ kind: 'move', unitIds: [1] });
  });

  it('talvella jäällä saa olla, ja kaukana jäästä ei käsketä', () => {
    expect(thaw(false, 53.5).s.orders).toEqual([]);
    expect(thaw(true, 64.5).s.orders).toEqual([]);
  });
});
