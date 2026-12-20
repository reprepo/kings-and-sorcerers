// Merimiinat kartalla ja heinäkuormat maassa. Omat ja liittolaisten miinat kelluvat väreissä, kartalle merkityt vihollisen miinat
// ovat punertavia, ja laskettavat miinat ovat haaleita.
import { Container, Sprite } from 'pixi.js';
import type { GameView, RevealView, Vec } from '../sim/types';
import type { Art } from './art';
import { U } from './ground';
import { hash } from './pen';
import { Stamps } from './stamps';
import type { Overlay } from './renderer';

type InView = (x: number, y: number) => boolean;

/** Kelluva miina keinuu hieman. */
const bob = (p: Vec, now: number): number => Math.sin(now / 620 + hash(Math.round(p.x * 4), Math.round(p.y * 4)) * 6.3) * 0.04;

export class MineLayer {
  readonly view = new Container();
  private stamps: Stamps;
  private hay: Sprite[] = [];
  /** live = yksiköiden ja rakennusten kerros: heinäkuorma peittää takanaan olevat. */
  constructor(private art: Art, private live: Container) { this.stamps = new Stamps(art, this.view); }

  reset(): void { this.stamps.begin(); this.stamps.end(); for (const s of this.hay) s.visible = false; }

  /** Ottelun jälkeen kaikkien miinat. Ruutikärryt ovat joukkojen kuvissa, joten heinäkuormia ei ole. */
  reveal(mines: NonNullable<RevealView['seaMines']>, tilePx: number, now: number, inView: InView): void {
    this.reset();
    this.stamps.begin();
    for (const m of mines) if (inView(m.x, m.y)) this.stamps.put(m.team === 0 ? 'seamine.own' : 'seamine.foe', m.x, m.y + bob(m, now), Math.max(1, 15 / tilePx));
    this.stamps.end();
  }

  frame(view: GameView, overlay: Overlay, alpha: number, tilePx: number, now: number, inView: InView): void {
    const st = this.stamps, k = Math.max(1, 15 / tilePx); // kaukaa katsottuna miinat pysyvät näkyvinä
    st.begin();
    for (const p of view.plannedMines ?? []) if (inView(p.x, p.y)) st.put('seamine.own', p.x, p.y, k * 0.85, 0.35);
    for (const m of view.seaMines ?? []) if (inView(m.x, m.y)) st.put('seamine.own', m.x, m.y + bob(m, now), k, 1, 0, m.own ? 0xffffff : 0xbfe8c8);
    for (const m of view.chart.seaMines.values()) if (inView(m.x, m.y)) st.put('seamine.foe', m.x, m.y + bob(m, now), k, 0.95);
    for (const s of overlay.mines ?? []) st.put('seamine.own', s.at.x, s.at.y, k, s.ok ? 0.8 : 0.45, 0, !s.ok ? 0xff8f7a : s.paid ? 0xffffff : 0xffd27a);
    st.end();

    let n = 0;
    const put = (x: number, y: number, see: number): void => {
      if (!inView(x, y)) return;
      let s = this.hay[n];
      if (!s) { s = new Sprite(); this.hay.push(s); this.live.addChild(s); }
      n++;
      const a = this.art.get('hay');
      s.texture = a.texture; s.anchor.set(a.ax, a.ay); s.scale.set((a.w * U) / a.texture.width);
      s.position.set(x * U, (y + 0.3) * U); s.zIndex = y + 0.01; s.alpha = see; s.visible = true;
    };
    for (const h of view.hay ?? []) put(h.x, h.y, 1);
    for (const u of [...view.own, ...view.allyUnits]) if (u.hay) put(u.px + (u.x - u.px) * alpha, u.py + (u.y - u.py) * alpha, 0.72); // oma kärry häämöttää kuorman läpi
    for (let i = n; i < this.hay.length; i++) this.hay[i]!.visible = false;
  }
}
