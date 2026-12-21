// Taustasäie, joka laskee ison alueen rantakentän (shore.ts), jottei laaja paljastuminen pysäytä peliä.
import { shoreField, type Box } from './shore';

self.onmessage = (e: MessageEvent<{ id: number; tiles: Uint8Array; N: number; b: Box }>) => {
  const { id, tiles, N, b } = e.data, part = shoreField(tiles, N, b);
  (self as unknown as Worker).postMessage({ id, part }, [part.half.buffer]);
};
