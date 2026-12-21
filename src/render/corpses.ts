// Kaatuneet maassa: joukon oma kaatunut hahmo (fallen.ts), joka haalistuu lopussa ja peittyy talvella lumeen.
import { Container } from 'pixi.js';
import { TPS, type CorpseView, type Faction } from '../sim/types';
import { fallenArt, teamArt, type Art } from './art';
import { fallenFaction } from './fallen';
import type { LightField } from './light';
import { hash } from './pen';
import { Stamps } from './stamps';

const FADE = 12 * TPS; // viimeiset askeleet, joiden aikana ruumis haalistuu
/** Hahmo ilmestyy vasta, kun kaatuneen joukon oma kuva on ehtinyt häipyä (units.ts), joten kahta ruumista ei näy. */
const APPEAR = Math.round(0.25 * TPS);

export class CorpseLayer {
  readonly view = new Container();
  private stamps: Stamps;
  private drawn = false;

  constructor(art: Art) { this.stamps = new Stamps(art, this.view); }

  private clear(): void { if (this.drawn) { this.stamps.begin(); this.stamps.end(); } this.drawn = false; }
  reset(): void { this.clear(); }

  /** factions = oma ja vihollisen puoli, jos ruumis ei kerro omaansa. */
  frame(corpses: readonly CorpseView[], factions: readonly [Faction, Faction], tick: number, winter: boolean, light: LightField, inView: (x: number, y: number) => boolean): void {
    const seen = corpses.filter((c) => tick - c.tick >= APPEAR && inView(c.x, c.y));
    if (!seen.length) { this.clear(); return; }
    this.drawn = true;
    this.stamps.begin();
    for (const c of seen.sort((a, b) => a.y - b.y || a.id - b.id)) { // alempana makaava peittää ylemmän
      const age = tick - c.tick, name = [c.kind, fallenFaction(c.kind, c.faction ?? factions[c.team === 0 ? 0 : 1])] as const;
      const a = Math.min(1, (age - APPEAR) / 5) * Math.min(1, Math.max(0, (c.until - tick) / FADE)) * Math.min(1, Math.max(0, light.at(c.x, c.y)) / 0.45 + 0.2);
      if (a <= 0.02) continue;
      const mirror = hash(c.id, 7) < 0.5, tilt = (hash(c.id, 11) - 0.5) * 0.5;
      this.stamps.put(teamArt(fallenArt(...name, c.team === 0 ? 'own' : 'enemy'), c.color), c.x, c.y, 1, a, tilt, 0xffffff, 'normal', mirror);
      if (winter) this.stamps.put(fallenArt(...name, 'snow'), c.x, c.y, 1, a * Math.min(1, 0.35 + age / (40 * TPS)), tilt, 0xffffff, 'normal', mirror);
    }
    this.stamps.end();
  }
}
