// Tekoäly ei rakenna omia joukkojaan umpeen: hf-4:ssä farmit sulkivat tallin edustan metsää ja merta vasten, ja 63 sotilasta 76:sta jäi jumiin.
import { expect, it } from 'vitest';
import { shutsIn } from '../src/ai/economy';
import type { Mind } from '../src/ai/mind';
import { T, idx } from '../src/sim/types';

const N = 64;
/** '#' = metsä, 'S' = talli (3 x 3), '.' = ruoho. Kuvan vasen ylänurkka on kohdassa (20, 20), muu kartta on ruohoa. */
function scene(rows: string[]): Pick<Mind, 'mapSize' | 'land' | 'v'> {
  const land = new Uint8Array(N * N).fill(T.GRASS), at: { x: number; y: number }[] = [];
  rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (c === '#') land[idx(20 + x, 20 + y, N)] = T.FOREST;
    if (c === 'S') { land[idx(20 + x, 20 + y, N)] = T.BUILDING; at.push({ x: 20 + x, y: 20 + y }); }
  }));
  const buildings = at.length ? [{ kind: 'stable', x: at[0]!.x, y: at[0]!.y, size: 3 }] : [];
  return { mapSize: N, land, v: { buildings } } as unknown as Pick<Mind, 'mapSize' | 'land' | 'v'>;
}
const YARD = ['#######', '##SSS##', '##SSS##', '##SSS##', '#.....#', '#.....#', '###..##', '###..##'];

it('tallin edustan viimeistä aukkoa ei rakenneta umpeen', () => {
  expect(shutsIn(scene(YARD), 'farm', 23, 26, 2)).toBe(true);
});
it('avoimella paikalla ja aukon ulkopuolella saa rakentaa', () => {
  expect(shutsIn(scene(YARD), 'farm', 40, 40, 2)).toBe(false);
  expect(shutsIn(scene(YARD), 'farm', 23, 30, 2)).toBe(false);
});
it('pieni tasku ilman kouluttavaa rakennusta ei haittaa, mutta kasarmia ei rakenneta omaan taskuunsa', () => {
  const nook = ['#####', '#...#', '#...#', '#...#', '#...#'];
  expect(shutsIn(scene(nook), 'farm', 21, 23, 3)).toBe(false);
  expect(shutsIn(scene(nook), 'barracks', 21, 23, 3)).toBe(true);
});
