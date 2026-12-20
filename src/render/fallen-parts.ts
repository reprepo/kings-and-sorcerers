// Kaatuneiden yhteiset osat (fallen-foot.ts ja fallen-mounted.ts).
import type { Pen, Pt } from './pen';
import { fur, hand, plate, type Kit } from './troops';

/** Tumma läikkä hahmon alla: ruumis makaa maassa eikä leiju. */
export const ground = (p: Pen, x: number, y: number, rx: number, ry: number): void => {
  p.oval(x, y, rx, ry, 'rgba(32,22,10,.2)'); p.oval(x + 2, y + 1, rx * 0.8, ry * 0.72, 'rgba(32,22,10,.16)');
};
/** Pystyssä piirretty osa maahan kaatuneena: piirroksen (0, 0) tulee kohtaan (x, y) ja sen yläsuunta osoittaa oikealle. tilt = lisäkierto. */
export function laid(p: Pen, x: number, y: number, tilt: number, draw: () => void, s = 1): void {
  p.c.save(); p.c.translate(x, y); p.c.rotate(Math.PI / 2 + tilt); p.c.scale(s, s); draw(); p.c.restore();
}
/** Veltto raaja: pts olalta tai lonkalta alkaen. */
export const limb = (p: Pen, k: Kit, pts: Pt[], w: number, color: string): void => { p.line(pts, w + 5, k.ink, 0.6); p.line(pts, w, color, 0.6); };
/** Jalka ja saapas, jonka kärki osoittaa suuntaan (dx, dy). */
export function legs(p: Pen, k: Kit, pts: Pt[], color: string, toe: 1 | -1 = -1, boot = k.mane, w = 7): void {
  limb(p, k, pts, w, color);
  const [x, y] = pts[pts.length - 1]!;
  p.oval(x - 2, y + toe * 3, 5.4, 8.4, boot, 2.6, k.ink, 0.15 * toe);
}
/** Käsivarsi ja avonainen kämmen maassa. */
export function limpArm(p: Pen, k: Kit, pts: Pt[], color: string, w = 6.5): void {
  limb(p, k, pts, w, color);
  const [x, y] = pts[pts.length - 1]!; hand(p, k, x, y, 5);
}
/** Vartalo selällään: helma kohdassa x, hartiat kohdassa x + 44, keskiviiva y. Brutella turkis hartioilla, Noblella panssari, jos armor. */
export function trunk(p: Pen, k: Kit, x: number, y: number, armor = true, color = k.main, s = 1): void {
  laid(p, x, y, 0, () => {
    p.within([[-13, -45], [-21, -7], [-9, -2], [0, -5], [10, -1], [21, -8], [13, -45]], color, 3.4, () => {
      p.shape([[6, -50], [5, 2], [30, 2], [24, -50]], color === k.main ? k.dark : 'rgba(40,28,14,.22)', 0, k.ink, 0.1);
      p.line([[-22, -19], [0, -16], [22, -20]], 5.5, k.leather);
    }, 0.35, k.ink);
    if (!armor) return;
    if (k.brute) fur(p, k, 0, -41, 21, 12); else plate(p, k, 0, 0, 0.96);
  }, s);
}
