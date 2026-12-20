// Meren syvyys Saariston piirtoon ja pikkukarttaan: kunkin ruudun etäisyys lähimpään tunnettuun maahan ruutuina.
// Lasketaan pelaajan omasta kartasta, joten syvä meri näkyy vain siellä, minne tieto ulottuu. Ei riipu Pixistä.
import { ICE_RIM } from '../sim/data';
import { T, type ClimateView } from '../sim/types';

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

// ---- Railot ----
/** Railo on vesiruutu jääreunuksen leveydellä rannasta, kun kartalla on jäätä: koko reunus jäätyy talvella (climate.ts), joten
 *  avovesi sen sisällä on laivan rikkomaa. Kahden pyyhkäisyn etäisyys yliarvioi viistoja hieman, joten raja on ICE_RIM + 0,5
 *  (vastaa simulaation reunusta, d² ≤ ICE_RIM² + 1). */
export const LEAD_DEPTH = ICE_RIM + 0.5;
export const hasIce = (tiles: Uint8Array): boolean => tiles.includes(T.ICE);
/** Onko rannoilla talven jäätä. Säävelhon jääsilta tekee jääruutuja myös kesällä, mutta sen ympärillä on tavallista vettä eikä railoja. */
export const winterIce = (climate: Pick<ClimateView, 'season' | 'thawWarning'> | null | undefined): boolean => climate?.season === 'winter' || climate?.thawWarning === true;

/** Railot ruuduittain (1 = railo). depth = valmiiksi laskettu seaDepth, jos sellainen on. Ilman jäätä kaikki nollia. */
export function leadMask(tiles: Uint8Array, N: number, depth?: Float32Array, H = N): Uint8Array {
  const out = new Uint8Array(N * H);
  if (!hasIce(tiles)) return out;
  const d = depth ?? seaDepth(tiles, N, H);
  for (let i = 0; i < N * H; i++) if (tiles[i] === T.WATER && d[i] > 0 && d[i] <= LEAD_DEPTH) out[i] = 1;
  return out;
}
