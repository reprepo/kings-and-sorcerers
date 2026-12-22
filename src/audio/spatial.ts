// Karttaäänien spatiaalinen vaimennus, stereo-panorointi ja päällekkäisyyksien rajoitus.
import type { Vec } from '../sim/types';

/** Kameran näkymä kartan ruutuina. */
export interface CameraView {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  zoom: number;
}

export interface SpatialMix {
  gain: number; // 0..1, 0 = liian kaukana soitettavaksi
  pan: number;  // -0.85..0.85 (vasen..oikea)
}

/** alert = varoitus: soi aina, vaikka taistelu täyttäisi äänten enimmäismäärän. */
export type SoundPriority = 'low' | 'normal' | 'high' | 'alert';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Laskee karttapisteen äänenvoimakkuuden ja stereo-panoroinnin kameran perusteella.
 * Näytön sisällä ääni kuuluu selkeästi, ja ruudun ulkopuolella se vaimenee pehmeästi nollaan.
 */
export function spatialize(pos: Vec, cam: CameraView): SpatialMix {
  const dx = pos.x - cam.x;
  const dy = pos.y - cam.y;
  const halfW = Math.max(6, cam.halfW);
  const halfH = Math.max(4, cam.halfH);

  // Kuinka monta ruutua näytön reunan ulkopuolella ääni on.
  const outX = Math.max(0, Math.abs(dx) - halfW);
  const outY = Math.max(0, Math.abs(dy) - halfH);
  const outside = Math.hypot(outX, outY);
  const fadeMargin = Math.max(8, Math.min(18, Math.hypot(halfW, halfH) * 0.45));

  if (outside >= fadeMargin) return { gain: 0, pan: 0 };

  let gain: number;
  if (outside > 0) {
    // Pehmeä vaimennus ruudun reunalta eteenpäin.
    const t = outside / fadeMargin;
    gain = 0.78 * Math.pow(1 - t, 1.6);
  } else {
    // Ruudun sisällä lähes täysi kuuluvuus.
    const norm = Math.hypot(dx / halfW, dy / halfH) / Math.SQRT2;
    gain = 1 - 0.18 * clamp(norm, 0, 1);
  }

  // Koko kartan zoomilla yksittäiset tapahtumat soivat hieman hillitymmin.
  const zoomFactor = clamp(0.8 + (cam.zoom / 40) * 0.2, 0.78, 1);
  gain *= zoomFactor;

  if (gain < 0.03) return { gain: 0, pan: 0 };

  const pan = clamp(dx / (halfW * 1.15), -0.85, 0.85);
  return { gain, pan };
}

/** Näkyykö piste kameran ruudulla. */
export const onScreen = (p: Vec, cam: CameraView): boolean => Math.abs(p.x - cam.x) <= cam.halfW && Math.abs(p.y - cam.y) <= cam.halfH;
/** Varoituksen suunta: ruudun ulkopuolelta tuleva kuuluu selvästi omalta puoleltaan, vaikka se olisi kartan toisella laidalla. */
export const panTo = (p: Vec, cam: CameraView): number => clamp((p.x - cam.x) / (Math.max(6, cam.halfW) * 1.6), -0.7, 0.7);

/** Rajoittaa saman äänilajin tiheyttä ja kokonaisäänimäärää, jottei taistelu puuroudu. */
export class SoundLimiter {
  private lastByKey = new Map<string, number>();
  private recent: number[] = [];

  constructor(
    private readonly windowMs = 250,
    private readonly maxInWindow = 14,
  ) {}

  /** Palauttaa true, jos ääni saa soida nyt, ja kirjaa sen soitetuksi. */
  allow(key: string, nowMs: number, cooldownMs: number, priority: SoundPriority = 'normal'): boolean {
    const prev = this.lastByKey.get(key);
    if (prev !== undefined && nowMs - prev < cooldownMs) return false;

    if (priority === 'alert') { this.lastByKey.set(key, nowMs); return true; }

    const cutoff = nowMs - this.windowMs;
    while (this.recent.length > 0 && this.recent[0]! < cutoff) this.recent.shift();

    // Korkea prioriteetti (fanfaarit, UI, rakennuksen valmistuminen) pääsee lähes aina läpi.
    const cap = priority === 'high' ? this.maxInWindow + 6 : priority === 'low' ? Math.max(4, Math.floor(this.maxInWindow * 0.55)) : this.maxInWindow;
    if (this.recent.length >= cap) return false;

    this.lastByKey.set(key, nowMs);
    this.recent.push(nowMs);
    return true;
  }

  reset(): void {
    this.lastByKey.clear();
    this.recent = [];
  }
}
