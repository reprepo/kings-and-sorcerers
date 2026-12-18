// Telakan sijoitus (Saaristo). Telakka (3×3) saa ulottua veteen, kunhan
// - jokainen ruutu on ruohoa tai merta (vettä tai jäätä) ja vähintään yksi ruutu on maata (esim. kulma rannassa),
// - jokin sivu on kokonaan merta vasten (laivat lähtevät siltä sivulta, sama järjestys n, e, s, w kuin ennen) ja
// - vedessä olevalle telakalle rakentaja pääsee maalta: jokin telakan vierusruuduista on kuljettavaa maata.
// Sama sääntö pätee simulaatiossa (canPlaceOn), esikatselussa (render/buildings.ts) ja syytekstissä (ui/economy.ts),
// joten tämä tiedosto tuo vain tyypit eikä mitään muuta simulaatiosta.
import { T, type SeaSide } from './types';

export type SideState = 'sea' | 'unknown' | 'land';
export const SEA_SIDES: readonly SeaSide[] = ['n', 'e', 's', 'w'];

/** Meren ruutu telakan alla ja vierellä: vesi tai jää. */
const sea = (t: number): boolean => t === T.WATER || t === T.ICE;
/** Maa, jolla rakentaja voi seistä telakan vieressä. Jää ei käy: rakentaja tulee maalta. */
const shore = (t: number): boolean => t === T.GRASS || t === T.BRIDGE || t === T.GATE;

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

/** known(i) = ruudun maastokoodi (T.UNKNOWN = ei tiedetä). Kartan ulkopuoli on maata. */
export function dockSides(known: (i: number) => number, n: number, x: number, y: number, size = 3): DockSides {
  const sides = {} as Record<SeaSide, SideState>;
  for (const side of SEA_SIDES) {
    let state: SideState = 'sea';
    for (const t of sideTiles(side, x, y, size)) {
      if (t.x < 0 || t.y < 0 || t.x >= n || t.y >= n) { state = 'land'; break; }
      const c = known(t.y * n + t.x);
      if (c === T.UNKNOWN) state = 'unknown';
      else if (!sea(c)) { state = 'land'; break; }
    }
    sides[side] = state;
  }
  return { sides, dock: SEA_SIDES.find((s) => sides[s] === 'sea') ?? null, maybe: SEA_SIDES.find((s) => sides[s] === 'unknown') ?? null };
}

/** Miksi telakka ei käy: ruutu ei ole ruohoa eikä merta, ei yhtään maaruutua, rakentaja ei pääse viereen maalta, ei merenpuoleista sivua. */
export type YardWhy = 'ground' | 'noLand' | 'noShore' | 'noSea';

export interface YardCheck {
  result: 'ok' | 'unknown' | 'blocked';
  /** Ensimmäinen varma este ('blocked'), tai tuntematon kohta ('unknown'), jos estettä ei ole. */
  why: YardWhy | null;
  dock: SeaSide | null;
  maybe: SeaSide | null;
  /** Vedessä olevat ruudut bitteinä: bitti dy * size + dx. */
  wet: number;
}

/** Telakan sääntö yhdessä paikassa. known(i) = ruudun maastokoodi (T.UNKNOWN = ei tiedetä). */
export function checkYard(known: (i: number) => number, n: number, x: number, y: number, size = 3): YardCheck {
  const blocked = (why: YardWhy): YardCheck => ({ result: 'blocked', why, dock: null, maybe: null, wet: 0 });
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + size > n || y + size > n) return blocked('ground');
  let land = 0, unknown = 0, wet = 0;
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
    const c = known((y + dy) * n + x + dx);
    if (c === T.UNKNOWN) unknown++;
    else if (c === T.GRASS) land++;
    else if (sea(c)) wet |= 1 << (dy * size + dx);
    else return blocked('ground');
  }
  if (land === 0 && unknown === 0) return blocked('noLand');
  let unsure: YardWhy | null = land === 0 ? 'noLand' : null;
  if (wet !== 0) {
    let foot: 'yes' | 'maybe' | 'no' = 'no';
    for (let ty = y - 1; ty <= y + size && foot !== 'yes'; ty++) for (let tx = x - 1; tx <= x + size; tx++) {
      if (tx >= x && tx < x + size && ty >= y && ty < y + size) continue;
      if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue;
      const c = known(ty * n + tx);
      if (shore(c)) { foot = 'yes'; break; }
      if (c === T.UNKNOWN) foot = 'maybe';
    }
    if (foot === 'no') return blocked('noShore');
    if (foot === 'maybe') unsure ??= 'noShore';
  }
  const d = dockSides(known, n, x, y, size);
  if (!d.dock && !d.maybe) return blocked('noSea');
  if (!d.dock) unsure ??= 'noSea';
  return { result: unknown > 0 || unsure ? 'unknown' : 'ok', why: unsure, dock: d.dock, maybe: d.maybe, wet };
}

/** Vedessä olevien ruutujen paikat (vasen yläkulma x, y) bittimaskista. */
export function wetTiles(wet: number, x: number, y: number, size = 3): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < size * size; i++) if (wet & (1 << i)) out.push({ x: x + (i % size), y: y + Math.floor(i / size) });
  return out;
}
