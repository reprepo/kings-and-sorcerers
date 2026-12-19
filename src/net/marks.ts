// Pingien ja piirrosten lähetysrajat. Sama laskuri selaimessa ja palvelimella: selaimen raja on tiukempi,
// joten palvelin hylkää vain muokatun selaimen viestejä eikä pelaaja piirrä viivaa, jota liittolainen ei näe.
import type { MarkMessage } from './protocol';

/** burst = montako heti peräkkäin, perSecond = montako sekunnissa pitkällä aikavälillä. */
export interface MarkRate { burst: number; perSecond: number }
type Rates = Record<MarkMessage['t'], MarkRate>;
export const SERVER_MARKS: Rates = { teamPing: { burst: 6, perSecond: 1.2 }, teamDraw: { burst: 14, perSecond: 7 } };
export const CLIENT_MARKS: Rates = { teamPing: { burst: 4, perSecond: 1 }, teamDraw: { burst: 8, perSecond: 6 } };

export class MarkBudget {
  private left: number;
  private at: number;
  constructor(private rate: MarkRate, private now: () => number = () => performance.now()) {
    this.left = rate.burst;
    this.at = now();
  }
  take(): boolean {
    const t = this.now();
    this.left = Math.min(this.rate.burst, this.left + (Math.max(0, t - this.at) / 1000) * this.rate.perSecond);
    this.at = t;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
}
