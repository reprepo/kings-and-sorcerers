// Puskuri mukautuu yhteyteen: tasaisella pieni viive, epätasaisella sulava liike.
import { describe, expect, it } from 'vitest';
import { RemoteGame } from '../src/net/remote-game';
import { createMatch } from '../src/sim/game';
import type { GameView } from '../src/sim/types';

const base = createMatch({ seed: 'puskuri', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] }).seat(0).view();
/** arrive = milloin askel i saapuu. Palauttaa keskimääräisen viiveen (ms) ja pysähtyneet kuvat mittausajalta. */
function play(arrive: (i: number) => number): { delay: number; still: number; frames: number } {
  const g = new RemoteGame({ ...base, tick: 0 }, 0, 1, () => {});
  let pushed = 0, last = 0, still = 0, frames = 0, sum = 0;
  for (let now = 0; now < 30_000; now += 1000 / 60) {
    while (arrive(pushed + 1) <= now) g.push({ ...base, tick: ++pushed } as GameView);
    const f = g.frame(now), head = g.view().tick - 1 + f.alpha;
    if (now > 10_000) { frames++; sum += now - head * 50; if (head <= last) still++; }
    last = head;
  }
  return { delay: sum / frames, still, frames };
}
const noise = (i: number): number => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;

describe('mukautuva puskuri', () => {
  it('tasaisella yhteydellä viive on alle 110 ms eikä liike pysähdy', () => {
    const r = play((i) => i * 50 + 5);
    expect(r.still).toBe(0);
    expect(r.delay).toBeLessThan(110); // aiemmalla kiinteällä puskurilla noin 130 ms
  });
  it('pareittain ja epätasaisesti tulevat näkymät (Supabase) toistuvat sulavasti', () => {
    const at: number[] = [0];
    for (let i = 1; i < 700; i++) at.push(Math.max(at[i - 1]!, Math.ceil(i / 2) * 100 + noise(Math.ceil(i / 2)) * 70));
    const r = play((i) => at[i] ?? Infinity);
    expect(r.still / r.frames).toBeLessThan(0.005);
    expect(r.delay).toBeLessThan(300);
  });
});
