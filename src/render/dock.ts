// Telakan merenpuoleinen sivu pelaajan tietämän maaston mukaan. Sama sääntö (sim/yard.ts) kuin simulaation canPlaceOn,
// joten esikatselu näyttää sen sivun, jolle telakka todella rakentuu. Käytössä sijoituksen esikatselussa ja syytekstissä.
import { mapSizeOf, type SeaSide } from '../sim/types';
import { dockSides } from '../sim/yard';

export { checkYard, dockSides, SEA_SIDES, sideTiles, wetTiles, type DockSides, type SideState, type YardCheck, type YardWhy } from '../sim/yard';

/** Telakan sivu kartan maastosta (kartan rakennusmerkinnästä puuttuu sivu). */
export function dockFromTerrain(tiles: Uint8Array, x: number, y: number, size = 3): SeaSide | undefined {
  const d = dockSides((i) => tiles[i], mapSizeOf(tiles), x, y, size);
  return d.dock ?? d.maybe ?? undefined;
}
