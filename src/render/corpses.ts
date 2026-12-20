// Kaatuneet maassa: yksinkertainen makaava hahmo, joka haalistuu lopussa ja peittyy talvella lumeen.
import { Graphics } from 'pixi.js';
import { TPS, type CorpseView, type UnitKind } from '../sim/types';
import { U } from './ground';
import type { LightField } from './light';
import { hash } from './pen';

const FADE = 12 * TPS; // viimeiset askeleet, joiden aikana ruumis haalistuu
const INK = 0x3b2a1a, BOOT = 0x5e4632, SKIN = 0xd9b08c, SNOW = 0xf3f8fc;
const CLOTH = [0x7f93ad, 0xb0776a] as const; // oma, vihollinen: haalistunut sininen ja punainen
const MOUNTED: ReadonlySet<UnitKind> = new Set<UnitKind>(['cavalry', 'centaur', 'minicommander', 'scout', 'griffinRider']);

/** Hahmo ilmestyy vasta, kun kaatuneen joukon oma kuva on ehtinyt häipyä (units.ts), joten kahta ruumista ei näy. */
const APPEAR = Math.round(0.25 * TPS);

export class CorpseLayer {
  readonly view = new Graphics();
  private drawn = false;

  reset(): void { if (this.drawn) this.view.clear(); this.drawn = false; }

  frame(corpses: readonly CorpseView[], tick: number, winter: boolean, light: LightField, inView: (x: number, y: number) => boolean): void {
    if (!corpses.length && !this.drawn) return;
    this.view.clear();
    this.drawn = corpses.length > 0;
    for (const c of corpses) {
      const age = tick - c.tick;
      if (age < APPEAR || !inView(c.x, c.y)) continue;
      const a = Math.min(1, (age - APPEAR) / 5) * Math.min(1, Math.max(0, (c.until - tick) / FADE)) * Math.min(1, Math.max(0, light.at(c.x, c.y)) / 0.45 + 0.2);
      if (a > 0.02) this.body(c, a, winter ? Math.min(1, 0.35 + age / (40 * TPS)) : 0);
    }
  }

  /** Vartalo, pää ja ase kyljellään. dir = kumpaan suuntaan hahmo kaatui. snow = lumipeitteen osuus. */
  private body(c: CorpseView, alpha: number, snow: number): void {
    const g = this.view, dir = hash(c.id, 7) < 0.5 ? -1 : 1, tilt = (hash(c.id, 11) - 0.5) * 0.28, big = c.kind === 'giant' ? 2.1 : 1.35;
    const at = (x: number, y: number): [number, number] => [(c.x + (x * dir) * big) * U, (c.y + (y + x * tilt) * big) * U];
    const oval = (x: number, y: number, rx: number, ry: number, color: number, k = 1, line = 0): void => {
      g.ellipse(...at(x, y), rx * big * U, ry * big * U).fill({ color, alpha: alpha * k });
      if (line) g.ellipse(...at(x, y), rx * big * U, ry * big * U).stroke({ width: line * 0.7, color: INK, alpha: alpha * 0.85 });
    };
    const stick = (x0: number, y0: number, x1: number, y1: number, width: number, color: number): void => {
      g.moveTo(...at(x0, y0)).lineTo(...at(x1, y1)).stroke({ width: width * big, color, alpha, cap: 'round' });
    };
    const cloth = CLOTH[c.team === 0 ? 0 : 1];
    oval(0, 0.07, 0.5, 0.2, 0x1e160a, 0.22);
    if (MOUNTED.has(c.kind)) { // ratsu ratsastajan takana
      oval(0.08, -0.14, 0.42, 0.17, 0x8a6a48, 1, 2.4);
      oval(0.52, -0.2, 0.13, 0.09, 0x8a6a48, 1, 2.2);
      stick(-0.2, 0, -0.34, 0.12, 3, BOOT); stick(0.2, 0, 0.14, 0.14, 3, BOOT);
    }
    stick(-0.18, 0.02, -0.46, -0.03, 4, BOOT); stick(-0.18, 0.08, -0.44, 0.12, 4, BOOT);
    oval(0, 0.04, 0.25, 0.115, cloth, 1, 2.6);
    stick(0.08, 0.1, 0.02, 0.23, 3.2, SKIN);
    oval(0.33, 0.03, 0.095, 0.09, SKIN, 1, 2.4);
    stick(-0.16, 0.26, 0.3, 0.2, 3, 0x6d5a44);
    if (snow > 0) { oval(0.02, -0.01, 0.26 * snow, 0.075, SNOW, 0.92); oval(0.33, -0.025, 0.08 * snow, 0.045, SNOW, 0.9); oval(-0.34, 0.02, 0.12 * snow, 0.05, SNOW, 0.85); }
  }
}
