// Peittävät valot: samassa paikassa olevista tai toistensa sisään jäävistä valoista tarvitaan vain ulommainen.
// Laivan matkustajilla on kullakin oma valonsa samassa pisteessä kuin laivalla. Ei riipu Pixistä.
import type { GameView } from '../sim/types';

export interface Disc { x: number; y: number; r: number }

/**
 * Valot kohdassa alpha (väli edellisestä askeleesta nykyiseen) ilman niitä, jotka ovat kokonaan toisen valon sisällä.
 * Valaistu alue ja etäisyys sen reunaan ovat samat kuin kaikilla valoilla, koska sisempi valo ei ole missään pisteessä ulompaa lähempänä.
 */
export function coveringLights(lights: GameView['lights'], alpha = 1): Disc[] {
  const all: Disc[] = [];
  for (const l of lights) all.push({ x: l.px + (l.x - l.px) * alpha, y: l.py + (l.y - l.py) * alpha, r: l.r });
  all.sort((a, b) => b.r - a.r); // valo voi jäädä vain vähintään yhtä suuren sisään
  const out: Disc[] = [];
  next: for (const l of all) {
    for (const o of out) {
      const spare = o.r - l.r, dx = o.x - l.x, dy = o.y - l.y;
      if (dx * dx + dy * dy <= spare * spare) continue next;
    }
    out.push(l);
  }
  return out;
}
