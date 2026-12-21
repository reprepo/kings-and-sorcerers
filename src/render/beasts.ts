// Kentauri, viestikyyhky ja griippiratsastaja. Samat osat ja värit kuin muilla joukoilla. Vain art.ts käyttää näitä (ja units.ts laatikoita).
import type { Faction } from '../sim/types';
import { featherWing, FLAPS } from './aircraft';
import { haloed, head, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { arm, beard, fur, hand, helmet, horn, kit, markTone, plate, rod, type Kit } from './troops';

const live = (k: Kit): boolean => k.look === 'live';
const own = (k: Kit): boolean => k.unitLook === 'own';
const tone = (k: Kit, color: string, map: string): string => (live(k) ? color : map);

/** Kentaurin vakava ilme, piirretään kypärän ja parran päälle. (x, y) = pään keskikohta. Noble keskittynyt (suorat kulmat ja suu), Brute vihainen (jyrkät kulmat, ryppy ja alaspäin kaartuva suu). */
function scowl(p: Pen, k: Kit, x: number, y: number, s: number): void {
  const at = (pts: Pt[]): Pt[] => pts.map(([a, b]) => [x + a * s, y + b * s]), B = k.brute;
  for (const a of [4, 12.5]) p.oval(x + a * s, y + 2.6 * s, 1.9 * s, (B ? 2.2 : 2) * s, k.ink);
  if (B) {
    p.line(at([[-1, -5], [6.5, 0]]), 3.4 * s, k.ink); p.line(at([[16, -4.5], [10.5, 0]]), 3.4 * s, k.ink);
    p.line(at([[8.5, -5], [8.5, -2]]), 1.5 * s, k.ink);
    p.line(at([[3, 10.5], [8.5, 7.4], [13.5, 10]]), 2.7 * s, k.ink);
  } else { p.line(at([[0.5, -1.4], [7, -0.6]]), 3 * s, k.ink); p.line(at([[10.5, -0.6], [15.5, -1.4]]), 3 * s, k.ink); p.line(at([[5.5, 9], [12, 8.8]]), 2.2 * s, k.ink); }
}

// ---- Kentauri ---- (laatikko 200 x 188, jalat kohdassa 86, 148) Juoksee ja ampuu eteenpäin.
function centaur(p: Pen, k: Kit): void {
  const B = k.brute;
  const coat = B ? tone(k, own(k) ? '#6b4a33' : '#4e3a30', k.furDark) : tone(k, own(k) ? '#e9dfcb' : '#c9b9a4', k.horse);
  const shade = B ? tone(k, own(k) ? '#47301f' : '#33251e', k.furDark) : tone(k, own(k) ? '#bfae92' : '#94826f', k.mane), mane = B ? k.mane : tone(k, own(k) ? '#c99a4a' : '#4a3a31', k.mane);
  const leg = (pts: Pt[], color: string): void => {
    const [x, y] = pts[2];
    p.line(pts, 13.5, k.ink); p.line(pts, 8, color);
    if (B) p.shape([[x - 8, y - 9], [x + 7, y - 9], [x + 10, y + 3], [x + 3, y], [x - 2, y + 4], [x - 5, y], [x - 10, y + 3]], k.fur, 2.4, k.ink, 0.1); // vuohiskarvat
    p.oval(x + 1, y + 3, 7, 5, B ? k.ink : k.gold, 2.6);
  };
  // Häntä
  p.shape([[30, 92], [16, 82], [4, 88], [-4, 106], [2, 126], [8, 114], [16, 118], [20, 104], [32, 104]], mane, 3.2, k.ink, 0.7); p.line([[26, 94], [12, 96], [5, 110]], 1.8, k.ink);
  leg([[48, 106], [38, 124], [22, 136]], shade); leg([[112, 104], [130, 114], [128, 134]], shade);
  // Hevosen ruumis, joka nousee edessä ihmisen vyötäröön
  p.within([[24, 98], [34, 80], [60, 76], [88, 80], [100, 66], [124, 64], [132, 82], [132, 102], [118, 118], [92, 120], [60, 120], [34, 120]], coat, 3.8, () => {
    p.oval(76, 124, 56, 12, shade); p.line([[120, 78], [125, 98], [114, 112]], 2.2, k.ink);
    if (B) for (let i = 0; i < 8; i++) { const X = 32 + i * 12; p.line([[X, 88 + (i % 3) * 7], [X - 4, 98 + (i % 3) * 7]], 2.2, shade); }
  }, 0.7, k.ink);
  leg([[40, 106], [46, 126], [32, 144]], coat); leg([[118, 104], [142, 108], [152, 126]], coat);
  // Selän loimi
  if (B) { p.shape([[46, 78], [86, 80], [92, 98], [84, 94], [78, 110], [70, 98], [62, 112], [55, 98], [44, 104]], k.main, 3.2, k.ink, 0.15); p.line([[46, 84], [88, 86]], 4, k.horn); }
  else p.within([[38, 78], [62, 74], [92, 80], [96, 104], [86, 112], [76, 103], [66, 114], [55, 104], [44, 112], [36, 98]], k.main, 3.2, () => {
    for (const x of [54, 74]) p.line([[x, 70], [x - 2, 112]], 2, k.dark);
    p.line([[34, 98], [44, 106], [55, 98], [66, 107], [76, 97], [86, 106], [98, 98]], 3.8, k.gold);
  }, 0.25, k.ink);
  // Viini selässä
  p.shape([[88, 78], [69, 48], [81, 41], [101, 70]], k.leather, 3, k.ink, 0.1);
  for (const q of [68, 74, 80]) { p.line([[q + 2, 48], [q - 6, 31]], B ? 3 : 2.2, k.ink); p.oval(q - 6, 32, B ? 4 : 3.2, 6.5, B ? k.horn : k.plume, 1.8); }
  // Ihmisen ylävartalo: yhtä pitkä kuin jousimiehellä, hartiat vyötäröä leveämmät
  if (B) {
    p.shape([[88, 54], [93, 76], [112, 86], [131, 74], [136, 54], [112, 46]], k.skin, 3.4, k.ink, 0.4);
    p.line([[96, 52], [130, 74]], 7.5, k.ink); p.line([[96, 52], [130, 74]], 4, k.main);
    p.line([[91, 77], [112, 85], [133, 75]], 9, k.ink); p.line([[92, 77], [112, 84], [132, 75]], 5, k.leather); p.oval(114, 84, 5, 4.6, k.steel, 2.2);
    fur(p, k, 112, 53, 26, 11);
  } else {
    p.shape([[89, 57], [92, 78], [112, 87], [132, 76], [135, 57], [126, 49], [98, 49]], k.main, 3.2, k.ink, 0.35); plate(p, k, 112, 92, 0.94);
    p.line([[91, 78], [112, 86], [133, 76]], 7, k.ink); p.line([[92, 78], [112, 85], [132, 76]], 3.4, k.gold);
  }
  // Pää
  if (B) { // hurja harjatukka, sarvet ja parta
    p.shape([[96, 39], [84, 47], [86, 31], [76, 25], [90, 17], [92, 3], [104, 7], [114, -3], [120, 9], [132, 9], [132, 23], [116, 19], [104, 27]], k.mane, 3, k.ink, 0.25);
    p.oval(115, 29, 18.7, 17.6, k.skin, 3.2); beard(p, k, 118.5, 40.5, 1.08); scowl(p, k, 115, 29, 1.1);
    p.shape([[97, 32], [96, 16], [106, 8], [124, 8], [132, 18], [120, 15], [108, 19]], k.mane, 2.8, k.ink, 0.4);
    horn(p, k, 100, 11, -1, 0.8); horn(p, k, 129, 10, 1, 0.8);
    p.line([[98, 20], [114, 13.5], [132, 17.5]], 6, k.ink); p.line([[99, 20], [114, 13.5], [131, 17.5]], 3, k.main);
  } else { p.oval(114, 32, 17.7, 16.6, k.skin, 3.2); helmet(p, k, 114, 29.5, 0.98, true); scowl(p, k, 114, 32, 1.04); }
  // Jousi ammunta-asennossa: Brutella paksu sarvijousi, Noblella hoikka pitkäjousi
  const bow: Pt[] = B ? [[143, 30], [159, 33], [164, 46], [158, 60], [164, 74], [158, 86], [142, 90]] : [[142, 20], [157, 31], [166, 45], [169, 60], [165, 75], [157, 87], [141, 96]];
  p.line(bow, B ? 11 : 7.5, k.ink); p.line(bow, B ? 6 : 3.4, B ? k.horn : k.wood);
  if (!B) for (const q of [bow[0], bow[6]]) p.oval(q[0], q[1], 3, 3, k.gold, 2);
  p.line([bow[0], [128, 60], bow[6]], 1.8, k.ink);
  p.line([[122, 60], [176, 59]], B ? 4 : 3.2, k.ink); p.shape([[172, B ? 51 : 53], [186, 59], [172, B ? 67 : 65]], k.steel, 2.2, k.ink, 0);
  arm(p, k, [[124, 60], [140, 63], [158, 60]], B ? 11 : 9, B ? k.skin : k.main); hand(p, k, B ? 160 : 165, 60, 5.6);
  arm(p, k, [[97, 58], [103, 70], [120, 62]], B ? 11 : 9, B ? k.skin : k.main); hand(p, k, 123, 61, 5.4);
}

// ---- Viestikyyhky ---- (laatikko 128 x 136, alin kohta 60, 108)
function pigeon(p: Pen, k: Kit, flap: number | null): void {
  const B = k.brute, coat = B ? tone(k, own(k) ? '#a9b2bb' : '#8f9299', k.steel) : tone(k, own(k) ? '#fbf8ef' : '#e6ddd2', k.paper);
  const shade = B ? tone(k, '#76818d', k.dark) : tone(k, '#c9ccd2', k.steel), wing: Kit = { ...k, gold: coat };
  featherWing(p, wing, 70, 70, 0.6, shade, flap, 51);
  // Pyrstöviuhka
  p.shape([[34, 80], [4, 74], [1, 82], [8, 84], [2, 91], [12, 92], [9, 99], [36, 90]], coat, 3, k.ink, 0.2); if (B) p.line([[9, 76], [8, 97]], 4, k.mane);
  // Jalka ja siihen sidottu kirjekäärö
  p.line([[62, 92], [60, 104]], 4.6, k.ink); p.line([[62, 92], [60, 103]], 1.8, tone(k, '#e8735a', k.main));
  p.shape([[44, 101], [76, 99], [77, 111], [45, 113]], tone(k, B ? '#dfc18e' : '#fbf3d9', k.paper), 3, k.ink, 0.1); p.oval(76.5, 105, 3.4, 6, tone(k, '#e8d6a6', k.paper), 2.4); p.line([[59, 100], [60, 112]], 6.5, k.ink); p.line([[59, 101], [60, 111]], 3.6, k.main);
  // Ruumis ja pää
  p.within([[28, 86], [40, 72], [62, 68], [78, 62], [84, 48], [96, 42], [108, 48], [110, 60], [104, 72], [98, 86], [82, 96], [58, 97], [38, 94]], coat, 3.6, () => {
    p.oval(66, 100, 40, 10, shade);
    if (B) p.oval(98, 48, 18, 12, tone(k, '#6d7884', k.steel));
  }, 0.75, k.ink);
  p.shape([[107, 52], [122, 57], [108, 62]], tone(k, '#f0a63a', k.gold), 2.6, k.ink, 0.1); p.oval(100, 53, 3, 3.4, k.ink); p.oval(101, 52, 0.9, 1, k.shine);
  // Joukkueen värinen kaulahuivi, päät hulmuavat taakse
  p.shape([[80, 66], [62, 58], [52, 62], [60, 66], [54, 73], [72, 74]], k.main, 2.6, k.ink, 0.4);
  p.line([[81, 63], [92, 72], [107, 71]], 10, k.ink); p.line([[81, 63], [92, 72], [106, 71]], 5.8, k.main);
  featherWing(p, wing, 58, 78, 0.74, coat, flap, 52);
}

// ---- Griippiratsastaja (Noble) ---- (laatikko 222 x 274)
const GRIFFIN: Record<UnitLook, { coat: string; shade: string; plume: string; wing: string; beak: string; mane: string }> = {
  own: { coat: '#dca552', shade: '#b27a35', plume: '#fbf4e2', wing: '#f2e2bd', beak: '#f2b02e', mane: '#8a5a2b' },
  enemy: { coat: '#b98347', shade: '#8b5c30', plume: '#efe3cf', wing: '#e0cba6', beak: '#dc9a2a', mane: '#4a3020' },
  ghost: { coat: '#dfcb98', shade: '#c2aa74', plume: '#f5ecd2', wing: '#eddfb8', beak: '#dcc58c', mane: '#94794f' },
  mark: { coat: '#ebc6a3', shade: '#d99a7f', plume: '#f7ead1', wing: '#f2dfba', beak: '#e4a58a', mane: '#b5503f' },
};
type Hide = (typeof GRIFFIN)[UnitLook];
/** Kotkan pää, jonka keskikohta on (x, y), katse oikealle. */
function eagle(p: Pen, k: Kit, g: Hide, x: number, y: number): void {
  p.shape([[x - 14, y - 8], [x - 30, y - 22], [x - 14, y - 18]], g.plume, 2.8, k.ink, 0.2); p.shape([[x - 6, y - 14], [x - 16, y - 34], [x + 4, y - 18]], g.plume, 2.8, k.ink, 0.2); // korvasulat
  p.oval(x, y, 20, 18, g.plume, 3.4);
  p.shape([[x + 12, y - 11], [x + 28, y - 9], [x + 37, y + 3], [x + 35, y + 17], [x + 28, y + 8], [x + 12, y + 8]], g.beak, 3.2, k.ink, 0.45); p.line([[x + 14, y + 3], [x + 28, y + 4]], 1.8, k.ink);
  p.oval(x + 4, y - 1, 5.4, 5.4, tone(k, '#ffd84a', k.paper), 2.6); p.oval(x + 5.4, y - 0.6, 2.4, 3, k.ink); p.line([[x - 7, y - 11], [x + 13, y - 4]], 4.4, k.ink);
}
/** Ratsastaja satulassa. (x, y) = istuin. */
function rider(p: Pen, k: Kit, x: number, y: number): void {
  const [a, b] = [x + 34, y - 112];
  rod(p, k, [x + 10, y + 8], [a, b], 3.4);
  p.shape([[a - 8, b], [a - 5, b - 12], [a + 4, b - 25], [a + 8, b - 9], [a + 7, b + 4]], k.steel, 2.8, k.ink, 0.1);
  p.shape([[a - 1, b + 8], [a + 26, b + 17], [a + 15, b + 21], [a + 23, b + 30], [a - 6, b + 29]], k.main, 2.6, k.ink, 0.15);
  p.line([[x, y - 4], [x + 13, y + 10], [x + 8, y + 26]], 12.5, k.ink); p.line([[x, y - 4], [x + 13, y + 10], [x + 8, y + 24]], 7, k.steel); p.oval(x + 12, y + 27, 8.5, 4.6, k.steel, 2.4);
  p.shape([[x - 14, y - 42], [x - 19, y - 4], [x, y + 2], [x + 17, y - 4], [x + 12, y - 42]], k.main, 3.2, k.ink, 0.4); plate(p, k, x, y + 6, 1.05);
  head(p, k, x + 2, y - 55, 0.98); helmet(p, k, x + 2, y - 55, 0.94, true);
  arm(p, k, [[x + 8, y - 32], [x + 13, y - 18], [x + 18, y - 32]], 9, k.steel); hand(p, k, x + 18, y - 34, 5);
}
/** Leijonan takajalka ja käpälä. */
function paw(p: Pen, k: Kit, pts: Pt[], color: string, w = 15): void {
  const [x, y] = pts[pts.length - 1];
  p.line(pts, w, k.ink); p.line(pts, w - 6, color); p.oval(x + 3, y + 2, 9, 5.6, color, 3); for (const d of [4, 8]) p.line([[x + d, y], [x + d + 1, y + 5]], 1.7, k.ink);
}
/** Kotkan etujalka: keltaiset kynnet. */
function talon(p: Pen, k: Kit, g: Hide, pts: Pt[]): void {
  const [x, y] = pts[pts.length - 1];
  p.line(pts, 11, k.ink); p.line(pts, 5.8, g.beak);
  for (const [dx, dy] of [[12, 1], [9, 8], [-5, 7]]) { p.line([[x, y], [x + dx, y + dy]], 7.5, k.ink); p.line([[x, y], [x + dx * 0.85, y + dy * 0.85]], 3.4, g.beak); }
}
function tail(p: Pen, k: Kit, g: Hide, pts: Pt[]): void {
  const [x, y] = pts[pts.length - 1];
  p.line(pts, 9.5, k.ink); p.line(pts, 4.6, g.coat);
  p.shape([[x + 5, y + 5], [x - 9, y + 6], [x - 14, y - 6], [x - 6, y - 18], [x + 5, y - 8]], g.mane, 3, k.ink, 0.6);
}
/** Ruumiin sisäpuoli: kotkan rinta edessä ja sulkien reuna leijonan karvaa vasten. */
function hide(p: Pen, k: Kit, g: Hide, seam: Pt[], belly: Pt): void {
  p.oval(belly[0], belly[1], 72, 14, g.shade);
  p.shape([...seam, [240, 190], [240, 30]], g.plume, 2.4, k.ink, 0);
  for (const [x, y] of seam.filter((_, i) => i % 2 === 1)) for (const d of [13, 26]) p.line([[x + d, y - 6], [x + d - 3, y + 3], [x + d + 5, y - 1]], 1.7, k.ink);
}
function cloth(p: Pen, k: Kit, pts: Pt[], trim: Pt[]): void { p.within(pts, k.main, 3.2, () => p.line(trim, 4.4, k.gold), 0.25, k.ink); }

function griffinFlying(p: Pen, k: Kit, flap: number | null): void {
  const g = markTone(GRIFFIN[k.unitLook], k), wing = (x: number, y: number, s: number, fill: string, seed: number): void => featherWing(p, k, x, y, s, fill, flap, seed);
  wing(142, 116, 1.12, tone(k, own(k) ? '#cfae74' : '#b39566', g.shade), 53);
  tail(p, k, g, [[50, 140], [28, 138], [14, 126], [14, 108]]);
  // Takajalat ojentuvat taakse, kynnet eteen
  paw(p, k, [[66, 146], [48, 162], [28, 164]], g.shade); talon(p, k, g, [[160, 136], [178, 146], [192, 142]]);
  p.within([[42, 138], [54, 120], [82, 114], [114, 114], [140, 100], [158, 76], [186, 72], [194, 92], [188, 118], [172, 142], [142, 154], [100, 156], [62, 156]], g.coat, 4, () => hide(p, k, g, [[132, 80], [136, 102], [128, 108], [140, 120], [130, 128], [146, 138], [140, 150], [152, 170]], [96, 160]), 0.7, k.ink);
  paw(p, k, [[72, 146], [60, 166], [40, 176]], g.coat); talon(p, k, g, [[154, 146], [166, 162], [182, 164]]);
  cloth(p, k, [[92, 112], [130, 110], [136, 134], [126, 144], [116, 136], [106, 148], [96, 138], [88, 144]], [[84, 134], [98, 130], [106, 139], [116, 128], [126, 136], [140, 126]]);
  eagle(p, k, g, 178, 74);
  wing(98, 122, 1.34, g.wing, 54);
  rider(p, k, 116, 114);
}
/** Maassa makaava griippi siivet supussa kyljillä. */
function griffinLanded(p: Pen, k: Kit): void {
  const g = markTone(GRIFFIN[k.unitLook], k);
  tail(p, k, g, [[50, 166], [26, 172], [12, 160], [16, 142]]);
  talon(p, k, g, [[158, 160], [182, 174], [200, 176]]);
  p.within([[38, 170], [42, 144], [62, 130], [96, 128], [130, 122], [150, 98], [160, 80], [186, 78], [192, 98], [190, 126], [180, 152], [168, 176], [130, 182], [80, 184], [46, 182]], g.coat, 4, () => hide(p, k, g, [[132, 86], [140, 110], [132, 118], [146, 132], [136, 142], [152, 154], [144, 166], [154, 192]], [86, 188]), 0.7, k.ink);
  // Koukistettu takajalka
  p.oval(64, 160, 23, 20, g.coat, 3.4, k.ink, -0.2); paw(p, k, [[54, 178], [70, 180], [86, 178]], g.coat, 14);
  talon(p, k, g, [[150, 170], [172, 182], [192, 183]]);
  cloth(p, k, [[94, 126], [134, 122], [140, 146], [130, 158], [120, 150], [110, 162], [98, 154]], [[90, 148], [104, 150], [110, 154], [120, 142], [130, 150], [144, 138]]);
  eagle(p, k, g, 176, 76);
  rider(p, k, 116, 126);
  // Supussa oleva siipi: kyynärpää edessä, sulat taakse
  p.within([[138, 138], [122, 126], [98, 126], [68, 128], [36, 120], [6, 100], [12, 118], [2, 122], [18, 134], [12, 142], [34, 148], [34, 158], [62, 158], [98, 162], [128, 156]], g.wing, 3.6, () => {
    for (const [a, b] of [[[96, 133], [18, 134]], [[100, 143], [34, 148]], [[104, 152], [60, 158]]] as [Pt, Pt][]) p.line([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 3], b], 2.2, k.ink);
    for (const x of [108, 121]) p.line([[x, 133], [x - 7, 143], [x, 154]], 2, k.ink);
  }, 0.4, k.ink);
  p.line([[136, 138], [122, 127], [98, 127], [68, 129], [38, 121]], 8, k.ink); p.line([[135, 138], [122, 127], [98, 127], [68, 129], [40, 122]], 3.8, k.gold);
}

export type Beast = 'centaur' | 'pigeon' | 'griffinRider' | 'griffinLanded';
const BEASTS: Record<Beast, (p: Pen, k: Kit, flap: number | null) => void> = { centaur, pigeon, griffinRider: griffinFlying, griffinLanded };
const SKY = { w: 222, h: 274, ax: 118, ay: 197, tiles: 2.6, dx: 6, dy: 30 };
/** Laatikko w x h, alin kohta (ax, ay), leveys ruutuina ja piirroksen siirto oikealle ja alas. Siiville on tilaa alas lyödessä. */
export const BEAST_BOX: Record<Beast, { w: number; h: number; ax: number; ay: number; tiles: number; dx?: number; dy: number }> = {
  centaur: { w: 200, h: 188, ax: 92, ay: 170, tiles: 2.7, dx: 9, dy: 29 }, pigeon: { w: 128, h: 140, ax: 60, ay: 112, tiles: 1.3, dy: 4 },
  griffinRider: SKY, griffinLanded: { ...SKY, ay: 206 },
};
/** flap = siiven iskun asento 0..FLAPS-1, null = siivet ylhäällä paikallaan. */
export function drawBeast(c: Ctx, kind: Beast, faction: Faction, look: UnitLook, flap: number | null = null): void {
  const k = kit(look, faction), { dx = 0, dy } = BEAST_BOX[kind];
  haloed(c, look, (f) => { f.translate(4 + dx, 5 + dy); BEASTS[kind](new Pen(f, 350, k.ink, 0.7), k, flap === null ? null : flap / FLAPS); }, 0.94);
}
