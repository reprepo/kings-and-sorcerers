// Tekoäly ei rakenna omia joukkojaan umpeen: hf-4:ssä farmit sulkivat tallin edustan metsää ja merta vasten, ja 63 sotilasta 76:sta jäi jumiin.
import { expect, it } from 'vitest';
import { shutsIn } from '../src/ai/economy';
import type { Mind } from '../src/ai/mind';
import { T, idx } from '../src/sim/types';

const N = 64;
/** '#' = metsä, 'S' = talli (3 x 3), '.' = ruoho. Kuvan vasen ylänurkka on kohdassa (20, 20), muu kartta on ruohoa. */
function scene(rows: string[], own: { kind: string; x: number; y: number; aboard?: number }[] = []): Pick<Mind, 'mapSize' | 'land' | 'v'> {
  const land = new Uint8Array(N * N).fill(T.GRASS), at: { x: number; y: number }[] = [];
  rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (c === '#') land[idx(20 + x, 20 + y, N)] = T.FOREST;
    if (c === 'S') { land[idx(20 + x, 20 + y, N)] = T.BUILDING; at.push({ x: 20 + x, y: 20 + y }); }
  }));
  const buildings = at.length ? [{ kind: 'stable', x: at[0]!.x, y: at[0]!.y, size: 3 }] : [];
  return { mapSize: N, land, v: { buildings, own } } as unknown as Pick<Mind, 'mapSize' | 'land' | 'v'>;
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
it('iso irti jäävä alue huomataan, ja saaren muu osa on koti', () => {
  // Metsä jakaa kartan rivillä 30, ja ainoa aukko on kahden ruudun levyinen.
  const s = scene([]), land = s.land;
  for (let x = 0; x < N; x++) if (x !== 30 && x !== 31) land[idx(x, 30, N)] = T.FOREST;
  expect(shutsIn(s, 'farm', 30, 29, 2)).toBe(true);
  expect(shutsIn(s, 'farm', 30, 26, 2)).toBe(false);
});
it('ilmatukikohta ei saa sulkea edes pientä taskua viereensä', () => {
  const nook = ['#####', '#...#', '#...#', '#...#', '#...#'];
  expect(shutsIn(scene(nook), 'airComplex', 21, 23, 3)).toBe(true);
});
it('omaa työläistä ei suljeta pieneenkään taskuun (ha24-massa-1: viisaiden torni jätti työläisen rantakaistaleelle)', () => {
  const nook = ['#####', '#...#', '#...#', '#...#', '#...#'], at = { x: 22.5, y: 21.5 };
  expect(shutsIn(scene(nook, [{ kind: 'worker', ...at }]), 'farm', 21, 23, 3)).toBe(true);
  // Taskun ulkopuolella, kyydissä tai ilmassa oleva ei haittaa.
  expect(shutsIn(scene(nook, [{ kind: 'worker', x: 40.5, y: 40.5 }]), 'farm', 21, 23, 3)).toBe(false);
  expect(shutsIn(scene(nook, [{ kind: 'worker', ...at, aboard: 9 }]), 'farm', 21, 23, 3)).toBe(false);
  expect(shutsIn(scene(nook, [{ kind: 'griffinRider', ...at }]), 'farm', 21, 23, 3)).toBe(false);
});
