// Meren syvyys Saariston piirtoon ja pikkukarttaan: kunkin ruudun etäisyys lähimpään tunnettuun maahan ruutuina.
// Lasketaan pelaajan omasta kartasta, joten syvä meri näkyy vain siellä, minne tieto ulottuu. Ei riipu Pixistä.
import { T } from '../sim/types';

/** Syvyys rajataan tähän (ruutua). Tätä kauempana meri on yhtä syvää. */
export const DEPTH_MAX = 16;
const DIAG = Math.SQRT2;

/** Vettä syvyyden kannalta: vesi, jää ja silta. Tuntematon ei ole maata, jottei kartalle synny keksittyä rantaa. */
const wet = (t: number): boolean => t === T.WATER || t === T.ICE || t === T.BRIDGE || t === T.UNKNOWN;

/**
 * Etäisyys lähimpään maaruutuun (0 maalla), enintään DEPTH_MAX. Kahden pyyhkäisyn viistoetäisyys (1 ja √2):
 * virhe on alle 8 %, mikä riittää sävytykseen. Alueen ulkopuoli on avomerta. Ruudukko on N × H (oletus neliö).
 */
export function seaDepth(tiles: Uint8Array, N: number, H = N, out: Float32Array = new Float32Array(N * H)): Float32Array {
  for (let i = 0; i < N * H; i++) out[i] = wet(tiles[i]) ? DEPTH_MAX : 0;
  for (let y = 0; y < H; y++) {
    const row = y * N;
    for (let x = 0; x < N; x++) {
      const i = row + x;
      let d = out[i];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, out[i - 1] + 1);
      if (y > 0) {
        d = Math.min(d, out[i - N] + 1);
        if (x > 0) d = Math.min(d, out[i - N - 1] + DIAG);
        if (x + 1 < N) d = Math.min(d, out[i - N + 1] + DIAG);
      }
      out[i] = d;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    const row = y * N;
    for (let x = N - 1; x >= 0; x--) {
      const i = row + x;
      let d = out[i];
      if (d === 0) continue;
      if (x + 1 < N) d = Math.min(d, out[i + 1] + 1);
      if (y + 1 < H) {
        d = Math.min(d, out[i + N] + 1);
        if (x + 1 < N) d = Math.min(d, out[i + N + 1] + DIAG);
        if (x > 0) d = Math.min(d, out[i + N - 1] + DIAG);
      }
      out[i] = d;
    }
  }
  return out;
}

/** Saaristossa vesi jaetaan pikkukartalla kolmeen: rantavesi, matala ja avomeri. */
export type SeaBand = 'coast' | 'shelf' | 'open';
export const SHELF_DEPTH = 2.5;
export const OPEN_DEPTH = 6;
export const seaBand = (depth: number): SeaBand => (depth <= SHELF_DEPTH ? 'coast' : depth <= OPEN_DEPTH ? 'shelf' : 'open');
