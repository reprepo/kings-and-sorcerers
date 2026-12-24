// Tunnetut kultakaivokset omasta kartasta ja näkymän tiedoista. Kaivoksesta on voitu nähdä vain osa: silloin reunaruutu ei ole
// sen kulma, joten paikka ja koko luetaan näkymän tiedoista aina, kun jokin kartan kaivosruutu kuuluu tunnettuun kaivokseen.
import { T, type MineView, type Vec } from '../sim/types';
import { tileAt } from './geo';
import type { Mind } from './mind';

export interface Lode {
  tile: number;             // vasen yläruutu, tai ensimmäinen nähty ruutu, kun tietoja ei ole
  at: Vec;                  // keskipiste: etäisyydet ja rakennuspaikat
  dig: Vec;                 // keräyskäskyn kohde: aina ruudussa, joka on omalla kartalla kaivosta (muualle osuva käsky raukeaa)
  x: number; y: number; size: number;
  info: MineView | undefined; // kulta ja työläiset, undefined = kaivos on vain kartalla
}

/** Kaivokset, joista jokin ruutu on omalla kartalla, ensimmäisen nähdyn ruudun järjestyksessä. */
export function lodes(m: Mind): Lode[] {
  const N = m.mapSize, land = m.land, out: Lode[] = [], used = new Set<number>();
  for (let i = land.indexOf(T.MINE); i >= 0; i = land.indexOf(T.MINE, i + 1)) {
    if (used.has(i)) continue;
    const px = i % N, py = (i - px) / N;
    const info = m.v.mines.find((o) => { const s = o.size ?? 2; return px >= o.x && px < o.x + s && py >= o.y && py < o.y + s; });
    let { x, y, size } = info ? { x: info.x, y: info.y, size: info.size ?? 2 } : { x: px, y: py, size: 2 };
    if (!info) {
      // Vain kartta kertoo kaivoksesta: ruudut, jotka ovat kiinni toisissaan, ovat sama kaivos.
      const mine = [i];
      let x1 = px, y1 = py;
      used.add(i);
      for (const t of mine) {
        const tx = t % N, ty = (t - tx) / N;
        x = Math.min(x, tx); x1 = Math.max(x1, tx); y1 = Math.max(y1, ty);
        for (const [n, ok] of [[t - 1, tx > 0], [t + 1, tx < N - 1], [t - N, ty > 0], [t + N, ty < N - 1]] as const) if (ok && land[n] === T.MINE && !used.has(n)) { used.add(n); mine.push(n); }
      }
      if (x1 - x > 1 || y1 - y > 1) size = 3;
    }
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) if (x + dx < N && y + dy < N) used.add((y + dy) * N + x + dx);
    const at = { x: x + size / 2, y: y + size / 2 };
    out.push({ tile: info?.tile ?? i, at, dig: land[tileAt(at, N)] === T.MINE ? at : { x: px + 0.5, y: py + 0.5 }, x, y, size, info });
  }
  return out;
}
