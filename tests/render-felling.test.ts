// Kaatuva puu: puu kaatuu näkyvästi, vaikka sen kuva odotti vielä jonossa (iso paljastuminen tehdään usealla ruudulla).
import { describe, expect, it } from 'vitest';
import { Texture } from 'pixi.js';
import { T } from '../src/sim/types';
import type { Art } from '../src/render/art';
import { FeatureLayer } from '../src/render/features';
import { U } from '../src/render/ground';

const piece = { texture: Texture.WHITE, w: 1, h: 1, ax: 0.5, ay: 1 };
const art = { get: () => piece, aura: () => piece, winter: () => piece, prepareWinter: () => false } as unknown as Art;

/** Kartta, jonka keskellä on n×n metsää. */
function forest(N: number, n: number): Uint8Array {
  const tiles = new Uint8Array(N * N).fill(T.GRASS);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) tiles[(y + 2) * N + x + 2] = T.FOREST;
  return tiles;
}

describe('kaatuva puu', () => {
  for (const [name, N] of [['pieni muutos tehdään heti', 16], ['iso muutos odottaa jonossa', 64]] as const) {
    it(name, () => {
      const layer = new FeatureLayer(art, 'colour', N), tiles = forest(N, 8), i = 5 * N + 5;
      layer.update(tiles, [...tiles.keys()]);
      tiles[i] = T.GRASS;
      const felled = layer.update(tiles, [i]);
      expect(felled).toHaveLength(1);
      expect(Math.floor(felled[0].x / U)).toBe(5);
    });
  }
});
