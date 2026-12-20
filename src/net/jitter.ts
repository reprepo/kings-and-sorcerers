// Kuinka paljon näkymiä kannattaa pitää puskurissa: tasaisella yhteydellä vähän (pieni viive), epätasaisella enemmän
// (liike ei nyi). Mitataan siitä, kuinka paljon myöhässä askeleet tulevat toisiinsa verrattuna.
const KEPT = 60;          // näytteitä, normaalinopeudella noin kolme sekuntia
const MARGIN = 0.4;       // varaa askelina mitatun lisäksi
const MIN = 1, MAX = 5;   // askelina
const START = 2;          // ennen kuin mitattua tietoa on
const BREAK_MS = 400;     // näin iso hyppäys on tauko tai katkos, ei epätasaisuutta
const EASE = 0.02;        // puskuri pienenee vähitellen, jottei toisto kiihdy huomattavasti

export class JitterBuffer {
  private late: number[] = [];
  private newest = -1;
  private steps = START;
  constructor(private stepMs: number) {}

  reset(): void { this.late = []; this.newest = -1; }

  /** ticks = puskurissa odottavat askeleet vanhimmasta alkaen. Palauttaa, montako askelta puskurissa pitäisi olla. */
  target(ticks: readonly { tick: number }[], now: number): number {
    let i = ticks.length;
    while (i > 0 && ticks[i - 1]!.tick > this.newest) i--;
    if (i === ticks.length) return this.steps;
    for (; i < ticks.length; i++) {
      const { tick } = ticks[i]!, late = now - tick * this.stepMs, last = this.late.at(-1);
      if (last !== undefined && Math.abs(late - last) > BREAK_MS) this.late = [];
      this.late.push(late);
      this.newest = tick;
    }
    if (this.late.length > KEPT) this.late.splice(0, this.late.length - KEPT);
    if (this.late.length < 10) return this.steps;
    let worst = -Infinity, sum = 0;
    for (const l of this.late) { if (l > worst) worst = l; sum += l; }
    const want = Math.max(MIN, Math.min(MAX, 0.5 + (worst - sum / this.late.length) / this.stepMs + MARGIN));
    return (this.steps = want > this.steps ? want : this.steps + (want - this.steps) * EASE);
  }
}
