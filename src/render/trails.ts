// M.O.L.E:n jättämä kohouma: matala maavalli, joka painuu ja haalistuu 20 sekunnissa. Se jää puiden ja vuorien alle,
// mutta sillalla kuljetaan siltaa pitkin, joten siellä kohouma piirretään kannen päälle.
import { Container } from 'pixi.js';
import { TPS, type TrailView } from '../sim/types';
import { TRAILS, type Art } from './art';
import { hash } from './pen';
import { Stamps } from './stamps';

const LIFE = 20 * TPS, JOIN = 2.4, STEP = 0.62; // ruutuina: näin kaukana olevat pisteet kuuluvat yhteen, ja palojen väli

export class TrailLayer {
  readonly view = new Container();
  readonly bridge = new Container();
  /** Onko kohta sillalla. Asetetaan tiedostossa renderer.ts. */
  onBridge: (x: number, y: number) => boolean = () => false;
  private stamps: Stamps;
  private deck: Stamps;
  private last: readonly TrailView[] | null = null;
  constructor(art: Art) { this.stamps = new Stamps(art, this.view); this.deck = new Stamps(art, this.bridge); }
  reset(): void { this.last = null; for (const s of [this.stamps, this.deck]) { s.begin(); s.end(); } }

  frame(trails: readonly TrailView[], tick: number, inView: (x: number, y: number) => boolean): void {
    if (!trails.length && !this.last?.length) return;
    this.last = trails;
    const { stamps, deck } = this;
    stamps.begin(); deck.begin();
    const put = (x: number, y: number, age: number, angle: number): void => {
      const t = age / LIFE;
      if (t >= 1 || !inView(x, y)) return;
      const fresh = Math.min(1, age / 6), h = hash(Math.round(x * 8), Math.round(y * 8));
      (this.onBridge(x, y) ? deck : stamps).put(`trail.${Math.floor(h * TRAILS)}`, x, y, (0.72 + 0.16 * h) * (0.6 + 0.4 * fresh) * (1 - 0.22 * t), Math.min(1, 1.7 * (1 - t)) * 0.95, angle);
    };
    // Saman M.O.L.E:n pisteet ovat peräkkäin ajassa ja lähellä toisiaan.
    const open: { p: TrailView; angle: number }[] = [];
    for (const p of [...trails].sort((a, b) => a.tick - b.tick)) {
      let best = -1, d = JOIN;
      open.forEach((o, i) => { const q = Math.hypot(o.p.x - p.x, o.p.y - p.y); if (o.p.team === p.team && p.tick - o.p.tick < 3 * TPS && p.tick > o.p.tick && q < d) { d = q; best = i; } });
      if (best < 0) { open.push({ p, angle: 0 }); put(p.x, p.y, tick - p.tick, 0); continue; }
      const a = open[best].p, n = Math.max(1, Math.round(d / STEP));
      let angle = d > 0.05 ? Math.atan2(p.y - a.y, p.x - a.x) : open[best].angle;
      if (Math.abs(angle) > Math.PI / 2) angle -= Math.PI * Math.sign(angle); // varjo pysyy alapuolella
      for (let i = 1; i <= n; i++) { const t = i / n; put(a.x + (p.x - a.x) * t, a.y + (p.y - a.y) * t, tick - a.tick - (p.tick - a.tick) * t, angle); }
      open[best] = { p, angle };
    }
    stamps.end(); deck.end();
  }
}
