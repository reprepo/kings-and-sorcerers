// Kuvasta avatut oliot pysyvät V8:n nopeassa muodossa (src/sim/image.ts, blank). Ennen kentät lisättiin tyhjään olioon laskettuina
// avaimina, jolloin V8 teki noin 12 kentän jälkeen oliosta hitaan hajautustaulun: luojan paluun jälkeen jokainen joukko (128 kenttää)
// oli hidas, ja askel hidastui. Muoto tarkistetaan V8:lta itseltään (%HasFastProperties), joten testi ei riipu koneen kuormasta.
import { setFlagsFromString } from 'node:v8';
import { expect, it } from 'vitest';
import { openImage, takeImage } from '../src/sim/image';

setFlagsFromString('--allow-natives-syntax');
const fast = new Function('o', 'return %HasFastProperties(o)') as (o: object) => boolean;
const bag = (n: number, tag: string): Record<string, unknown> => {
  const o: Record<string, unknown> = {};
  for (let i = 0; i < n; i++) o[`${tag}${i}`] = i % 3 === 0 ? `s${i}` : i % 3 === 1 ? i * 0.5 : { i };
  return o;
};

it('kuvasta avatut suuret oliot ovat nopeassa muodossa, ja kenttien järjestys ja arvot säilyvät', () => {
  const from = { list: [bag(8, 'a'), bag(40, 'b'), bag(128, 'c'), bag(140, 'd')] };
  const to: { list: Record<string, unknown>[] } = { list: [] };
  openImage(takeImage([from]), [to]);
  expect(to.list).toHaveLength(4);
  to.list.forEach((o, i) => {
    expect(fast(o)).toBe(true);
    expect(Object.keys(o)).toEqual(Object.keys(from.list[i]!));
    expect(o).toEqual(from.list[i]);
    expect(o).not.toBe(from.list[i]);
  });
});
