// Telakan merenpuoleinen sivu pelaajan tietämän maaston mukaan. Sama järjestys (n, e, s, w) kuin simulaation seaSideOf,
// joten esikatselu näyttää sen sivun, jolle telakka todella rakentuu. Käytössä sijoituksen esikatselussa ja syytekstissä.
import { mapSizeOf, T, type SeaSide } from '../sim/types';

export type SideState = 'sea' | 'unknown' | 'land';
export const SEA_SIDES: readonly SeaSide[] = ['n', 'e', 's', 'w'];

/** Sivun ulkopuolinen ruuturivi: size ruutua kiinni alueen sivussa. */
export function sideTiles(side: SeaSide, x: number, y: number, size: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < size; k++) {
    out.push(side === 'n' ? { x: x + k, y: y - 1 } : side === 's' ? { x: x + k, y: y + size } : side === 'e' ? { x: x + size, y: y + k } : { x: x - 1, y: y + k });
  }
  return out;
}

export interface DockSides {
  sides: Record<SeaSide, SideState>;
  /** Varma merenpuoleinen sivu, jolle laivat lähtevät. */
  dock: SeaSide | null;
  /** Sivu, joka voi olla merta (osa tuntematonta), jos varmaa ei ole. */
  maybe: SeaSide | null;
}

/** known(i) = ruudun maastokoodi pelaajan tietojen mukaan (T.UNKNOWN = ei tiedetä). */
export function dockSides(known: (i: number) => number, n: number, x: number, y: number, size = 3): DockSides {
  const sides = {} as Record<SeaSide, SideState>;
  for (const side of SEA_SIDES) {
    let state: SideState = 'sea';
    for (const t of sideTiles(side, x, y, size)) {
      if (t.x < 0 || t.y < 0 || t.x >= n || t.y >= n) { state = 'land'; break; }
      const c = known(t.y * n + t.x);
      if (c === T.UNKNOWN) state = 'unknown';
      else if (c !== T.WATER && c !== T.ICE) { state = 'land'; break; }
    }
    sides[side] = state;
  }
  return { sides, dock: SEA_SIDES.find((s) => sides[s] === 'sea') ?? null, maybe: SEA_SIDES.find((s) => sides[s] === 'unknown') ?? null };
}

/** Telakan sivu kartan maastosta (kartan rakennusmerkinnästä puuttuu sivu). */
export function dockFromTerrain(tiles: Uint8Array, x: number, y: number, size = 3): SeaSide | undefined {
  const d = dockSides((i) => tiles[i], mapSizeOf(tiles), x, y, size);
  return d.dock ?? d.maybe ?? undefined;
}
