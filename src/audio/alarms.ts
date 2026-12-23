// Hyökkäysvaroitukset: mitä kohtaan hyökätään, missä ja milloin siitä soitetaan. Sama taistelu ei hälytä yhä uudelleen,
// mutta uusi paikka tai tärkeämpi kohde hälyttää heti.
import { TPS, type Vec } from '../sim/types';
import type { PlayOptions } from './sfx';
import { onScreen, panTo, type CameraView } from './spatial';

export type Alarm = 'kingAttacked' | 'baseAttacked' | 'underAttack';
/** Hyökkäyksen kohde tällä askeleella. at puuttuu vain, jos paikkaa ei tiedetä. */
export interface Threat { alarm: Alarm; at?: Vec }

const RANK: Record<Alarm, number> = { underAttack: 0, baseAttacked: 1, kingAttacked: 2 };
/** Sama paikka hälyttää uudestaan aikaisintaan tämän ajan päästä (askelina). */
export const ALARM_AGAIN: Record<Alarm, number> = { underAttack: 30 * TPS, baseAttacked: 20 * TPS, kingAttacked: 12 * TPS };
/** Kahden varoituksen väli eri paikoissakin. Tärkeämpi kohde ohittaa tämän. */
export const ALARM_GAP = 5 * TPS;
/** Näin lähellä oleva hyökkäys on samaa taistelua (ruutuina). */
export const ALARM_NEAR = 14;
/** Ruudulla näkyvä taistelu tarvitsee vain hillityn kellon. Kuningas soi aina täytenä, samoin joukkojen matala torvi, joka peittyisi muuten taisteluun. */
const SEEN_GAIN: Record<Alarm, number> = { underAttack: 1, baseAttacked: 0.75, kingAttacked: 1 };

/** Samaa taistelua, myös silloin, kun jommankumman paikkaa ei tiedetä. */
const samePlace = (a: Vec | undefined, b: Vec | undefined): boolean => !a || !b || Math.hypot(a.x - b.x, a.y - b.y) <= ALARM_NEAR;

export class Alarms {
  private rung: { alarm: Alarm; at: Vec | undefined; tick: number }[] = [];

  reset(): void { this.rung = []; }

  /** Soiko samasta paikasta varoitus viimeisen välin aikana: silloin vähäisemmät ilmoitukset samasta asiasta jätetään pois. */
  recent(tick: number, at?: Vec): boolean { return this.rung.some((r) => tick - r.tick < ALARM_GAP && samePlace(at, r.at)); }

  /** Tärkein nyt soitettava varoitus, tai null. Ruudun ulkopuolinen kohde menee samanarvoisen näkyvän edelle. */
  pick(threats: readonly Threat[], tick: number, cam: CameraView): { alarm: Alarm; opts: PlayOptions } | null {
    this.rung = this.rung.filter((r) => tick - r.tick < ALARM_AGAIN[r.alarm]);
    let best: Threat | null = null, score = -1;
    for (const t of threats) {
      if (this.quiet(t, tick)) continue;
      const s = RANK[t.alarm] * 2 + (t.at && onScreen(t.at, cam) ? 0 : 1);
      if (s > score) { best = t; score = s; }
    }
    if (!best) return null;
    const { alarm, at } = best;
    this.rung.push({ alarm, at, tick });
    return { alarm, opts: at ? { gain: onScreen(at, cam) ? SEEN_GAIN[alarm] : 1, pan: panTo(at, cam) } : {} };
  }

  private quiet({ alarm, at }: Threat, tick: number): boolean {
    return this.rung.some((r) => RANK[r.alarm] >= RANK[alarm] && (tick - r.tick < ALARM_GAP || samePlace(at, r.at)));
  }
}
