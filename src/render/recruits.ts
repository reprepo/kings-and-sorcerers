// Kilpimies, ruutikärry, säävelho, manaaja, oppilas ja luurangot. Samat osat ja värit kuin taistelujoukoilla. Vain art.ts käyttää näitä.
import type { Faction } from '../sim/types';
import { haloed, head, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { arm, beard, fur, hand, helmet, horn, kit, rod, torso, type Kit } from './troops';

const live = (k: Kit): boolean => k.look === 'live';
const own = (k: Kit): boolean => k.unitLook === 'own';
/** Väri elävänä ja kartan ulkoasuissa. */
const tone = (k: Kit, color: string, map: string): string => (live(k) ? color : map);

// ---- Kilpimies ----
function shieldBearer(p: Pen, k: Kit): void {
  const x = 46, y = 116;
  if (k.brute) { // piikkinuija koholla ja ihmisen korkuinen lankkukilpi
    rod(p, k, [25, 80], [15, 34], 5);
    for (const a of [0, 1.05, 2.1, 3.15, 4.2, 5.25]) p.shape([[14 + Math.cos(a - 0.35) * 10, 26 + Math.sin(a - 0.35) * 10], [14 + Math.cos(a) * 19, 26 + Math.sin(a) * 19], [14 + Math.cos(a + 0.35) * 10, 26 + Math.sin(a + 0.35) * 10]], k.steel, 2.4, k.ink, 0);
    p.oval(14, 26, 11.5, 11.5, k.wood, 3.2);
    torso(p, k, x, y);
    arm(p, k, [[34, 76], [24, 82], [24, 68]], 11, k.skin); hand(p, k, 24, 66, 6);
    head(p, k, x + 5, 43, 1.08); beard(p, k, x + 10, 53, 0.72); helmet(p, k, x + 5, 42, 1);
    p.c.save(); p.c.translate(7, 0);
    p.within([[60, 54], [70, 46], [82, 52], [94, 44], [105, 50], [116, 46], [119, 113], [106, 119], [94, 114], [82, 120], [70, 115], [59, 118]], k.wood, 4, () => {
      for (const q of [70, 82, 94, 106]) p.line([[q, 40], [q + 1, 124]], 2.8, k.ink);
      p.shape([[50, 76], [124, 74], [124, 101], [50, 103]], k.main, 2.6, k.ink, 0);
      for (const [a, b] of [[64, 68], [100, 67], [76, 110], [112, 109]]) p.line([[a, b - 4], [a + 1, b + 5]], 1.7, k.ink);
    }, 0.12, k.ink);
    for (const q of [61, 110]) { p.line([[56, q], [121, q - 2]], 8, k.ink); p.line([[57, q], [120, q - 2]], 4, k.steel); for (const r of [65, 88, 113]) p.oval(r, q - 1, 1.6, 1.6, k.ink); }
    p.shape([[77, 75], [101, 75], [104, 88], [98, 93], [97, 102], [81, 102], [80, 93], [74, 88]], k.horn, 2.8, k.ink, 0.4); // kallo
    p.oval(84, 86, 3.8, 4.4, k.ink); p.oval(95, 86, 3.8, 4.4, k.ink); for (const q of [85, 89, 93]) p.line([[q, 96], [q, 101]], 1.7, k.ink);
    p.c.restore();
    return;
  }
  // Noble: kullattu heaterkilpi ja sotavasara
  rod(p, k, [24, 82], [15, 28], 3.4);
  p.shape([[2, 24], [22, 18], [32, 20], [32, 31], [22, 34], [4, 33]], k.steel, 3, k.ink, 0.15); p.line([[21, 20], [22, 32]], 3, k.gold);
  torso(p, k, x, y);
  arm(p, k, [[34, 78], [22, 82], [21, 68]]); hand(p, k, 21, 66);
  head(p, k, x + 6, 46, 1.04); helmet(p, k, x + 6, 46, 0.96);
  p.c.save(); p.c.translate(3, 5);
  const shield: Pt[] = [[58, 56], [72, 54], [86, 47], [100, 54], [116, 56], [115, 82], [107, 102], [87, 121], [66, 102], [58, 82]];
  p.within(shield, k.gold, 4, () => {
    p.within([[64, 62], [86, 54], [110, 62], [109, 82], [102, 98], [87, 112], [71, 98], [64, 82]], k.main, 2.2, () => {
      p.shape([[87, 40], [130, 40], [130, 130], [87, 130]], k.dark, 0, k.ink, 0);
      if (live(k)) p.line([[69, 64], [69, 86]], 4, 'rgba(255,255,255,.4)');
    }, 0.3, k.ink);
  }, 0.3, k.ink);
  p.shape([[82, 62], [92, 62], [91, 75], [104, 74], [104, 85], [91, 84], [89, 103], [85, 103], [83, 84], [70, 85], [70, 74], [83, 75]], k.paper, 2.2, k.ink, 0.1); // risti
  p.oval(87, 79.5, 5, 5, k.gold, 2.2);
  p.c.restore();
}

// ---- Ruutikärry (Brute) ---- (laatikko 192 x 168, jalat kohdassa 94, 150)
/** Ruutitynnyri pystyssä: rautavanteet ja kallomerkki. */
function keg(p: Pen, k: Kit, x: number, y: number, s: number, skull: boolean): void {
  p.within([[x - 15 * s, y - 20 * s], [x + 15 * s, y - 20 * s], [x + 19 * s, y], [x + 15 * s, y + 20 * s], [x - 15 * s, y + 20 * s], [x - 19 * s, y]], tone(k, '#a4552c', k.wood), 3.4, () => {
    for (const d of [-7, 4]) p.line([[x + d * s, y - 24 * s], [x + d * 1.3 * s, y], [x + d * s, y + 24 * s]], 1.6, k.ink);
    if (live(k)) p.shape([[x + 8 * s, y - 22 * s], [x + 22 * s, y - 22 * s], [x + 22 * s, y + 22 * s], [x + 8 * s, y + 22 * s]], 'rgba(40,12,4,.28)', 0, k.ink, 0.3);
    for (const d of [-12, 12]) { p.line([[x - 22 * s, y + d * s], [x + 22 * s, y + d * s]], 7 * s, k.ink); p.line([[x - 22 * s, y + d * s], [x + 22 * s, y + d * s]], 3.6 * s, k.steel); }
  }, 0.55, k.ink);
  p.oval(x, y - 20 * s, 14 * s, 4 * s, tone(k, '#3a2a22', k.furDark), 2.6);
  if (!skull) return;
  p.shape([[x - 7 * s, y - 6 * s], [x + 7 * s, y - 6 * s], [x + 8 * s, y + 2 * s], [x + 4 * s, y + 8 * s], [x - 4 * s, y + 8 * s], [x - 8 * s, y + 2 * s]], k.horn, 2, k.ink, 0.4);
  for (const d of [-3, 3]) p.oval(x + d * s, y + 0.5 * s, 1.8 * s, 2.2 * s, k.ink);
}
function powderCart(p: Pen, k: Kit): void {
  const wheel = (x: number, y: number, r: number): void => {
    p.oval(x, y, r, r, k.leather, 4.4); p.oval(x, y, r * 0.66, r * 0.66, k.wood, 2.6);
    for (let a = 0.3; a < 3.2; a += 0.79) p.line([[x - Math.cos(a) * r * 0.9, y - Math.sin(a) * r * 0.9], [x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9]], 2.6, k.ink);
    p.oval(x, y, r * 0.26, r * 0.26, k.steel, 2.6);
  };
  wheel(152, 128, 19);
  // Työntäjä nojaa aisoihin: lyhyt ja tukeva, ruudin nokeama
  p.line([[40, 112], [24, 126], [16, 143]], 13, k.ink); p.line([[40, 112], [24, 126], [17, 141]], 7.5, k.dark); p.oval(17, 146, 8, 5, k.mane, 2.8);
  p.line([[46, 112], [52, 128], [46, 144]], 13, k.ink); p.line([[46, 112], [52, 128], [46, 142]], 7.5, k.dark); p.oval(50, 147, 9, 5, k.mane, 2.8);
  p.shape([[40, 72], [30, 106], [44, 118], [60, 112], [68, 80]], k.main, 3.4, k.ink, 0.35); p.line([[33, 102], [46, 110], [61, 105]], 4.4, k.ink); p.line([[34, 102], [46, 110], [60, 105]], 2, k.leather);
  // Tynnyrit: kaksi alla, yksi päällä
  keg(p, k, 128, 56, 0.92, true);
  keg(p, k, 103, 88, 1, false); keg(p, k, 146, 88, 1, false);
  // Lava ja joukkueen värinen talja
  p.within([[76, 100], [174, 98], [170, 124], [82, 126]], k.wood, 4, () => {
    p.line([[70, 112], [180, 110]], 2.2, k.ink); for (const x of [96, 126, 154]) p.line([[x, 96], [x, 130]], 4.4, k.steel);
  }, 0.05, k.ink);
  p.shape([[104, 98], [150, 97], [151, 121], [143, 115], [136, 128], [127, 118], [119, 130], [112, 117], [104, 121]], k.main, 3, k.ink, 0.15);
  rod(p, k, [52, 96], [88, 112], 4.4);
  p.shape([[170, 100], [186, 106], [171, 114]], k.steel, 2.6, k.ink, 0);
  wheel(96, 130, 21);
  // Sytytyslanka tynnyrin kannesta, kipinä päässä
  const fuse: Pt[] = [[128, 36], [134, 22], [148, 24], [154, 12]];
  p.line(fuse, 5.6, k.ink); p.line(fuse, 2.4, k.paper);
  const spark = (r: number, color: string, w: number): void => p.shape(Array.from({ length: 14 }, (_, i): Pt => { const a = (i / 14) * 6.283, d = i % 2 ? r * 0.48 : r; return [155 + Math.sin(a) * d, 11 - Math.cos(a) * d]; }), color, w, k.ink, 0);
  spark(14, tone(k, '#f4772a', k.main), 2.4); spark(8, tone(k, '#ffe27a', k.paper), 0);
  // Pää, olkapäät ja kädet aisalla
  fur(p, k, 54, 76, 20, 11);
  head(p, k, 62, 56, 1.04);
  p.shape([[52, 62], [64, 66], [78, 62], [76, 76], [66, 84], [56, 76]], k.mane, 2.6, k.ink, 0.5);
  helmet(p, k, 62, 55, 0.98);
  arm(p, k, [[54, 82], [60, 100], [72, 104]], 11, k.skin); hand(p, k, 74, 105, 6);
}

// ---- Kaavut ----
/** Helmaan asti ulottuva kaapu, oikea puoli varjossa. */
function robe(p: Pen, k: Kit, pts: Pt[], color: string, dark: string, inside: () => void, round = 0.45): void {
  p.within(pts, color, 3.6, () => { p.shape([[66, 50], [70, 90], [72, 130], [124, 130], [112, 50]], dark, 0, k.ink, 0.4); inside(); }, round, k.ink);
}
/** Salama kärki alaspäin. (x, y) = yläreuna. */
function zap(p: Pen, k: Kit, x: number, y: number, s: number, w = 2.6): void {
  p.shape([[x - 2 * s, y], [x + 9 * s, y], [x + 4 * s, y + 10 * s], [x + 11 * s, y + 10 * s], [x - 5 * s, y + 29 * s], [x, y + 15 * s], [x - 7 * s, y + 15 * s]], tone(k, '#ffe04a', k.gold), w, k.ink, 0);
}

// ---- Säävelho (Noble) ---- (korkea laatikko: y alkaa kohdasta -44)
function weatherMage(p: Pen, k: Kit): void {
  const silver = tone(k, own(k) ? '#dfe8ee' : '#d4d0cc', k.steel);
  // Tuulessa taakse hulmuava viitta
  p.within([[50, 62], [32, 70], [10, 70], [-2, 84], [12, 88], [2, 104], [20, 106], [36, 114], [56, 110]], silver, 3.4, () => {
    for (const l of [[[44, 72], [22, 78], [6, 80]], [[46, 86], [26, 96], [8, 98]]] as Pt[][]) p.line(l, 2, k.ink);
  }, 0.6, k.ink);
  rod(p, k, [106, 121], [103, 22], 3.6, silver);
  // Ukkospilvi sauvan päässä
  zap(p, k, 118, 4, 1.35, 3); for (const q of [84, 93]) { p.line([[q, 12], [q - 5, 25]], 5, k.ink); p.line([[q, 12], [q - 5, 24]], 2.4, tone(k, '#7cc4f5', k.paper)); }
  p.within([[78, 4], [74, -8], [84, -17], [92, -28], [106, -30], [116, -22], [128, -18], [132, -4], [124, 7], [102, 9]], tone(k, '#f4f8fb', k.paper), 3.4, () => {
    p.oval(106, 8, 34, 9, tone(k, '#9fb4c6', k.steel));
    p.line([[90, -10], [98, -16], [106, -11]], 2.2, k.ink);
  }, 0.95, k.ink);
  robe(p, k, [[45, 66], [36, 92], [24, 114], [42, 121], [64, 122], [86, 121], [100, 114], [88, 92], [77, 66]], k.main, k.dark, () => {
    p.line([[20, 110], [42, 117], [64, 118], [86, 117], [104, 109]], 6, silver);
    // Tuulen kiemurat
    p.line([[34, 102], [48, 98], [58, 102], [54, 108], [48, 105]], 2.8, silver); p.line([[70, 106], [82, 100], [90, 104], [86, 109]], 2.8, silver);
    p.line([[48, 84], [62, 88], [84, 82]], 7, k.ink); p.line([[48, 84], [62, 88], [84, 82]], 3.6, silver);
  });
  p.shape([[68, 70], [82, 72], [102, 68], [106, 80], [98, 95], [85, 90], [70, 88]], k.main, 3, k.ink, 0.4); p.line([[105, 70], [106, 81], [99, 94]], 3.6, silver);
  hand(p, k, 104, 73, 5.6);
  // Huppu, hopeapanta ja tuulen viemä parta
  p.shape([[42, 72], [34, 54], [40, 34], [30, 24], [44, 25], [62, 22], [78, 30], [86, 46], [82, 64], [72, 74]], k.main, 3.4, k.ink, 0.6);
  head(p, k, 65, 53, 0.98);
  p.shape([[50, 56], [60, 63], [70, 62], [83, 59], [80, 70], [66, 80], [48, 84], [30, 92], [38, 78], [44, 68]], tone(k, '#c3ced8', k.paper), 2.8, k.ink, 0.6);
  p.line([[66, 68], [54, 76], [42, 82]], 1.8, k.ink);
  p.shape([[46, 46], [52, 36], [66, 32], [80, 37], [85, 48], [66, 43]], k.dark, 2.8, k.ink, 0.5);
  p.line([[46, 46], [66, 42], [85, 47]], 6.5, k.ink); p.line([[47, 46], [66, 42], [84, 47]], 3.4, silver);
  p.shape([[66, 33], [72, 40], [67, 48], [61, 41]], tone(k, '#8fdcff', k.paper), 2.4, k.ink, 0.1);
}

// ---- Manaaja (Brute) ---- (korkea laatikko: y alkaa kohdasta -44)
const GHOUL = '#63e46a';
function necromancer(p: Pen, k: Kit): void {
  const black = tone(k, own(k) ? '#2f3a35' : '#33302c', k.dark), glow = tone(k, GHOUL, k.paper), bone = k.horn;
  // Sirppisauva ja pääkallo
  p.line([[106, 120], [102, 84], [107, 44], [105, 8]], 9.5, k.ink); p.line([[106, 119], [102, 84], [107, 44], [105, 10]], 5, tone(k, '#5d4a3a', k.wood));
  p.shape([[102, 14], [86, 8], [74, -6], [72, -24], [82, -10], [94, -3], [106, -2]], k.steel, 3, k.ink, 0.6);
  p.line([[79, -10], [90, 1], [102, 5]], 2, k.shine);
  p.shape([[92, -8], [92, -24], [101, -34], [113, -34], [122, -24], [121, -9], [115, -6], [114, 4], [99, 4], [98, -6]], bone, 3.2, k.ink, 0.45);
  for (const d of [101, 113]) { p.oval(d, -16, 4.6, 5.2, k.ink); p.oval(d, -16, 2.6, 3, glow); }
  for (const d of [103, 107, 111]) p.line([[d, -2], [d, 3]], 1.7, k.ink);
  // Musta repaleinen kaapu, joukkueen väri vuorissa ja vyössä
  robe(p, k, [[42, 66], [32, 92], [16, 112], [26, 110], [28, 122], [40, 114], [48, 124], [60, 115], [70, 124], [80, 114], [92, 122], [94, 110], [102, 112], [88, 90], [78, 66]], black, black, () => {
    p.shape([[56, 60], [48, 128], [76, 128], [70, 60]], k.main, 2.6, k.ink, 0.1);
    p.line([[56, 108], [62, 98], [68, 108], [62, 114]], 2.6, glow); // riimu
    p.line([[30, 104], [34, 96]], 2.2, glow); p.line([[86, 104], [83, 96]], 2.2, glow);
  }, 0.12);
  p.line([[38, 90], [62, 95], [86, 89]], 7.5, k.ink); p.line([[38, 90], [62, 95], [86, 89]], 4, k.leather);
  // Leveä hiha
  p.shape([[66, 70], [84, 74], [100, 68], [106, 80], [98, 98], [93, 90], [86, 96], [72, 88]], black, 3, k.ink, 0.25); p.line([[103, 71], [105, 81], [98, 95]], 3, k.main);
  hand(p, k, 102, 74, 5.6); for (const d of [-3, 1]) p.line([[98, 74 + d], [106, 73 + d]], 1.5, k.ink);
  // Huippuhuppu ja luinen kallonaamio
  p.shape([[40, 78], [32, 54], [38, 30], [52, 10], [46, -8], [62, 6], [78, 20], [88, 42], [86, 64], [76, 78], [60, 84]], black, 3.6, k.ink, 0.5);
  p.line([[46, 72], [42, 54], [46, 36], [56, 24], [70, 24], [80, 38], [82, 56]], 4.6, k.main);
  p.shape([[48, 48], [50, 34], [62, 27], [76, 31], [83, 44], [81, 56], [75, 60], [74, 72], [58, 72], [57, 60], [50, 57]], bone, 3, k.ink, 0.45);
  for (const [a, r] of [[61, 5.4], [75, 4.8]] as const) { p.oval(a, 47, r, r + 1, k.ink); p.oval(a + 0.6, 47.5, r * 0.5, r * 0.56, glow); }
  p.shape([[67, 54], [70, 60], [66, 60]], k.ink, 0); for (const d of [61, 65, 69, 73]) p.line([[d, 64], [d, 72]], 1.8, k.ink); p.line([[58, 65], [75, 65]], 1.8, k.ink);
  for (const d of [52, 60, 68]) p.shape([[d - 3, 80], [d + 3, 80], [d, 88]], bone, 1.8, k.ink, 0); // hammaskaulanauha
}

// ---- Velhon oppilas ---- (laatikko 128 x 128) Pieni ja nuori: iso huppu valahtaa silmille ja hihat ovat liian pitkät.
function apprentice(p: Pen, k: Kit): void {
  const lilac = tone(k, '#b17bf2', k.paper), x = 56;
  // Lyhyt sauva: Brutella haarukkainen oksa, Noblella suora keppi ja messinkinuppi
  if (k.brute) { p.line([[99, 118], [97, 92], [100, 70]], 8, k.ink); p.line([[100, 72], [92, 60]], 7, k.ink); p.line([[100, 72], [109, 61]], 7, k.ink); p.line([[99, 117], [97, 92], [100, 70]], 3.8, k.wood); p.line([[100, 72], [92, 61]], 3, k.wood); p.line([[100, 72], [108, 62]], 3, k.wood); }
  else { rod(p, k, [99, 118], [99, 70], 3); p.oval(99, 69, 5, 4, k.gold, 2.4); }
  p.shape([[100, 46], [103, 54], [111, 57], [103, 60], [100, 68], [97, 60], [89, 57], [97, 54]], lilac, 2.2, k.ink, 0); // vaimea kipinä
  // Jalkaterät ja maata laahaava kaapu
  p.oval(48, 115, 8, 4.6, k.mane, 2.6); p.oval(68, 115, 8, 4.6, k.mane, 2.6);
  p.within([[42, 76], [34, 98], [24, 112], [40, 115], [58, 116], [76, 115], [90, 111], [82, 96], [74, 76]], k.main, 3.4, () => {
    p.shape([[62, 60], [66, 120], [100, 120], [90, 60]], k.dark, 0, k.ink, 0.2);
    if (k.brute) { p.line([[20, 108], [58, 112], [94, 106]], 5, k.fur); p.shape([[38, 94], [50, 92], [51, 104], [39, 106]], k.fur, 2.2, k.ink, 0); for (const d of [41, 46]) p.line([[d, 90], [d, 96]], 1.6, k.ink); }
    else { p.line([[20, 107], [58, 111], [94, 105]], 4.4, k.gold); p.shape([[48, 90], [50, 95], [55, 97], [50, 99], [48, 104], [46, 99], [41, 97], [46, 95]], k.gold, 0, k.ink, 0); }
  }, 0.4, k.ink);
  // Ylisuuri hiha peittää käden
  p.shape([[68, 80], [82, 82], [100, 77], [108, 88], [103, 101], [94, 99], [82, 98], [68, 92]], k.main, 3, k.ink, 0.5); p.line([[104, 80], [108, 89], [103, 99]], 3.4, k.trim);
  p.oval(102, 84, 4.4, 4.4, k.skin, 2.4);
  // Kasvot: suuret silmät, pisamat ja hymy
  head(p, k, x + 5, 60, 1.12);
  for (const d of [66, 76]) { p.oval(d, 62, 4.2, 5, tone(k, '#ffffff', k.paper), 2); p.oval(d + 1, 63, 2.2, 3, k.ink); }
  p.line([[64, 71], [70, 73.5], [76, 70]], 2.2, k.ink);
  if (live(k)) { p.oval(60, 69, 3, 2, 'rgba(214,96,70,.5)'); p.oval(80, 68, 2.4, 1.8, 'rgba(214,96,70,.5)'); }
  // Huppu: reuna silmien yllä ja pitkä velttona roikkuva huippu
  const hood = k.brute ? k.furDark : k.main;
  p.shape([[40, 84], [32, 64], [34, 44], [46, 28], [64, 24], [80, 32], [88, 48], [88, 58], [72, 51], [56, 54], [51, 66], [52, 82]], hood, 3.4, k.ink, 0.6);
  p.shape([[48, 27], [32, 18], [14, 24], [6, 42], [9, 54], [18, 44], [26, 38], [37, 42]], hood, 3.2, k.ink, 0.65);
  p.line([[52, 80], [51, 66], [56, 54], [72, 51], [87, 57]], k.brute ? 8.5 : 6.5, k.ink); p.line([[52, 79], [51, 66], [56, 54], [72, 51], [86, 57]], k.brute ? 5 : 3.2, k.brute ? k.main : k.gold);
  if (k.brute) { p.oval(9, 56, 5, 5, k.horn, 2.4); for (const [a, b] of [[44, 42], [54, 34], [40, 58], [70, 34]]) p.line([[a, b], [a - 3, b + 7]], 2, k.fur); }
  else { p.oval(9, 57, 4.6, 4.6, k.gold, 2.2); p.shape([[60, 32], [62, 38], [68, 40], [62, 42], [60, 48], [58, 42], [52, 40], [58, 38]], k.gold, 0, k.ink, 0); }
}

// ---- Luurangot ----
const boneOf = (k: Kit): string => tone(k, own(k) ? '#f1ead6' : '#e6d9bd', k.horn);
/** Luu: valkoinen viiva musteen päällä ja nivelet päissä. */
function bone(p: Pen, k: Kit, pts: Pt[], w = 4.4): void {
  const c = boneOf(k), ends = [pts[0], pts[pts.length - 1]];
  p.line(pts, w + 4.6, k.ink, 0.2); for (const [x, y] of ends) p.oval(x, y, w * 0.72 + 2, w * 0.72 + 2, k.ink);
  p.line(pts, w, c, 0.2); for (const [x, y] of ends) p.oval(x, y, w * 0.72, w * 0.72, c);
}
/** Pääkallo, katse oikealle: tyhjät silmäkuopat ja manaajan vihreä kiilto. */
function skull(p: Pen, k: Kit, x: number, y: number, s: number): void {
  p.shape([[-4, 8], [13, 8], [14, 19], [4, 21], [-4, 18]].map(([a, b]): Pt => [x + a * s, y + b * s]), boneOf(k), 2.8, k.ink, 0.35);
  p.shape([[-17, 0], [-13, -13], [1, -18], [14, -13], [19, 0], [17, 9], [8, 12], [-6, 11], [-14, 9]].map(([a, b]): Pt => [x + a * s, y + b * s]), boneOf(k), 3, k.ink, 0.7);
  for (const [a, r] of [[2, 4.8], [13, 4]] as const) { p.oval(x + a * s, y + 0.5 * s, r * s, (r + 0.8) * s, k.ink); if (live(k)) p.oval(x + (a + 0.4) * s, y + 1 * s, r * 0.46 * s, r * 0.5 * s, GHOUL); }
  p.shape([[x + 8 * s, y + 5 * s], [x + 10.5 * s, y + 9 * s], [x + 6.5 * s, y + 9 * s]], k.ink, 0); for (const d of [1, 5, 9]) p.line([[x + d * s, y + 13 * s], [x + d * s, y + 18 * s]], 1.6, k.ink);
}
/** Rintakehä ja selkäranka. (x, y) = kaulan tyvi. */
function ribs(p: Pen, k: Kit, x: number, y: number, s: number): void {
  const hole = tone(k, '#3b3029', k.mane);
  bone(p, k, [[x, y + 22 * s], [x, y + 34 * s]], 5 * s);
  p.within([[x - 12 * s, y], [x - 16 * s, y + 12 * s], [x - 11 * s, y + 25 * s], [x, y + 28 * s], [x + 12 * s, y + 25 * s], [x + 17 * s, y + 12 * s], [x + 13 * s, y]], hole, 3, () => {
    for (const d of [3, 11.5, 20]) p.line([[x - 19 * s, y + (d - 2) * s], [x - 6 * s, y + (d + 3) * s], [x + 8 * s, y + (d + 3) * s], [x + 20 * s, y + (d - 2) * s]], 4.8 * s, boneOf(k));
    p.line([[x + 3 * s, y - 2 * s], [x + 3 * s, y + 26 * s]], 4.6 * s, boneOf(k));
  }, 0.5, k.ink);
}
/** Ruosteinen kypärä, jonka reunassa on lovi. */
function oldHelm(p: Pen, k: Kit, x: number, y: number, s: number): void {
  const rust = tone(k, k.brute ? '#85796b' : '#b7aea0', k.steel);
  if (k.brute) { // toinen sarvi on katkennut
    horn(p, k, x - 15 * s, y - 10 * s, -1, s); p.shape([[x + 15 * s, y - 16 * s], [x + 25 * s, y - 15 * s], [x + 23 * s, y - 10 * s], [x + 26 * s, y - 6 * s], [x + 15 * s, y - 5 * s]], k.horn, 2.6, k.ink, 0);
  } else p.shape([[x, y - 20 * s], [x - 3 * s, y - 33 * s], [x - 15 * s, y - 37 * s], [x - 26 * s, y - 27 * s], [x - 20 * s, y - 27 * s], [x - 22 * s, y - 19 * s], [x - 13 * s, y - 23 * s]], k.main, 2.6, k.ink, 0.3);
  p.shape([[x - 19 * s, y - 3 * s], [x - 17 * s, y - 17 * s], [x - 5 * s, y - 25 * s], [x + 9 * s, y - 23 * s], [x + 19 * s, y - 12 * s], [x + 20 * s, y - 4 * s], [x + 12 * s, y - 6 * s], [x + 9 * s, y - 12 * s], [x + 5 * s, y - 7 * s], [x - 6 * s, y - 5 * s]], rust, 3, k.ink, 0.3);
  p.line([[x - 18 * s, y - 6 * s], [x - 5 * s, y - 9 * s], [x + 4 * s, y - 10 * s]], 2.6, k.brute ? k.leather : k.gold);
}
/** Jalat, lantio ja joukkueen värinen rääsy. */
function shanks(p: Pen, k: Kit, x: number): void {
  for (const pts of [[[x - 7, 90], [x - 10, 102], [x - 9, 113]], [[x + 7, 90], [x + 11, 102], [x + 10, 113]]] as Pt[][]) bone(p, k, pts, 4.4);
  for (const d of [-6, 13]) p.oval(x + d, 115, 7.5, 3.8, boneOf(k), 2.6);
}
const rag = (p: Pen, k: Kit, x: number, y = 88): void => {
  p.shape([[x - 15, y], [x + 15, y], [x + 18, y + 17], [x + 10, y + 12], [x + 6, y + 23], [x - 2, y + 13], [x - 8, y + 22], [x - 11, y + 12], [x - 18, y + 16]], k.main, 3, k.ink, 0.15);
  p.line([[x - 15, y], [x + 15, y]], 6.5, k.ink); p.line([[x - 14, y], [x + 14, y]], 3, k.leather);
};
/** Murtunut pyörökilpi (Brute) tai lohkeillut heaterkilpi (Noble). */
function oldShield(p: Pen, k: Kit, x: number, y: number): void {
  const pts: Pt[] = k.brute ? [[-18, 0], [-13, -14], [0, -19], [8, -16], [6, -8], [15, -11], [18, 2], [12, 14], [-1, 19], [-14, 13]] : [[-16, -19], [0, -23], [8, -20], [7, -12], [16, -15], [15, 2], [1, 22], [-13, 4]];
  p.within(pts.map(([a, b]): Pt => [x + a, y + b]), k.brute ? k.wood : k.paper, 3.4, () => {
    p.shape([[x, y - 30], [x + 30, y - 30], [x + 30, y], [x, y]], k.main, 0, k.ink, 0); p.shape([[x - 30, y], [x, y], [x, y + 30], [x - 30, y + 30]], k.main, 0, k.ink, 0);
    p.line([[x + 7, y - 14], [x + 2, y - 5], [x + 6, y + 2]], 2, k.ink);
  }, k.brute ? 0.5 : 0.2, k.ink);
  if (k.brute) p.oval(x, y, 5.6, 5.6, k.steel, 2.6);
}
function skeleton(p: Pen, k: Kit): void {
  const x = 58, rust = tone(k, '#a79a8a', k.steel);
  if (k.brute) { rod(p, k, [95, 92], [98, 32], 4); p.shape([[96, 48], [93, 26], [108, 21], [121, 26], [116, 36], [121, 44], [113, 53], [104, 49]], rust, 3.2, k.ink, 0.2); } else {
    p.shape([[92, 70], [94, 40], [90, 36], [95, 30], [98, 16], [104, 30], [105, 70]], rust, 3, k.ink, 0.05); p.line([[85, 70], [112, 70]], 7, k.ink); p.line([[86, 70], [111, 70]], 3, k.gold); rod(p, k, [98, 74], [98, 85], 3);
  }
  shanks(p, k, x); ribs(p, k, x, 63, 1); rag(p, k, x);
  bone(p, k, [[72, 67], [84, 80], [96, 76]], 4.6); hand(p, { ...k, skin: boneOf(k) }, 97, 77, 5);
  skull(p, k, x + 2, 44, 1.08); oldHelm(p, k, x + 2, 43, 1.06);
  oldShield(p, k, 34, 86);
}
function skeletonArcher(p: Pen, k: Kit): void {
  const x = 54, B = k.brute;
  p.shape([[30, 94], [22, 56], [34, 53], [42, 90]], k.leather, 3, k.ink, 0.1);
  for (const q of [23, 29, 34]) { p.line([[q + 1, 58], [q - 2, 40]], 2.4, k.ink); p.oval(q - 2, 41, 3.2, 6, k.main, 1.8); }
  shanks(p, k, x); ribs(p, k, x, 63, 0.98); rag(p, k, x);
  skull(p, k, x + 4, 44, 1.06);
  // Repaleinen huppu: Brutella turkista, Noblella kangasta ja sulka
  p.shape([[34, 72], [30, 54], [34, 34], [48, 22], [64, 22], [78, 33], [80, 42], [68, 37], [54, 39], [45, 48], [47, 60], [41, 60], [42, 70], [37, 66]], B ? k.fur : k.main, 3.2, k.ink, 0.35);
  if (B) { for (const [a, b] of [[42, 38], [52, 28], [38, 52], [64, 27]]) p.line([[a, b], [a - 3, b + 7]], 2.2, k.furDark); p.shape([[40, 28], [32, 16], [46, 22]], k.fur, 2.8, k.ink, 0.2); p.shape([[34, 72], [48, 78], [70, 73], [73, 81], [56, 87], [38, 83]], k.main, 2.8, k.ink, 0.4); }
  else { p.shape([[52, 25], [44, 8], [30, 0], [27, 5], [36, 10], [33, 14], [42, 24]], k.plume, 2.6, k.ink, 0.4); p.line([[46, 47], [55, 39], [68, 37], [79, 41]], 3, k.gold); }
  const bow: Pt[] = [[82, 38], [99, 46], [107, 62], [108, 78], [106, 94], [97, 108], [80, 114]];
  p.line(bow, B ? 10 : 7.5, k.ink); p.line(bow, B ? 5 : 3.4, B ? boneOf(k) : k.wood);
  p.line([bow[0], [82, 78], bow[6]], 1.8, k.ink);
  p.line([[74, 78], [116, 77]], 3.4, k.ink); p.shape([[113, 70], [126, 77], [113, 84]], k.steel, 2.2, k.ink, 0);
  bone(p, k, [[67, 68], [78, 80], [104, 78]], 4.6); hand(p, { ...k, skin: boneOf(k) }, 106, 78, 5);
}
/** Laukkaava hevosen luuranko ja ratsastaja. (laatikko 176 x 160, jalat kohdassa 86, 148) */
function skeletonRider(p: Pen, k: Kit): void {
  const b = boneOf(k), B = k.brute, hole = tone(k, '#3b3029', k.mane);
  // Häntä ja jalat
  for (const l of [[[34, 92], [18, 92], [8, 106], [12, 122]], [[34, 94], [22, 100], [18, 114]]] as Pt[][]) { p.line(l, 6, k.ink); p.line(l, 2.6, k.mane); }
  for (const l of [[[46, 104], [34, 122], [26, 142]], [[112, 104], [128, 118], [124, 138]], [[54, 106], [60, 124], [48, 142]], [[118, 100], [140, 110], [150, 126]]] as Pt[][]) {
    bone(p, k, l, 5); const [x, y] = l[2]; p.oval(x + 1, y + 3, 6.5, 5, k.mane, 2.6);
  }
  // Selkäranka, kylkiluut ja lantio
  bone(p, k, [[38, 92], [64, 88], [92, 88], [118, 84], [132, 64], [140, 48]], 7);
  p.within([[58, 88], [56, 104], [68, 117], [90, 119], [110, 112], [120, 98], [116, 84], [90, 86]], hole, 3.2, () => {
    for (const x of [62, 75, 88, 101, 114]) p.line([[x, 80], [x - 5, 100], [x + 1, 124]], 5.6, b);
  }, 0.6, k.ink);
  p.oval(44, 96, 13, 12, b, 3.2); p.oval(44, 97, 5, 5, hole, 2);
  // Hevosen kallo: pitkä turpa, silmäkuoppa ja hampaat
  p.shape([[128, 52], [128, 36], [138, 26], [150, 32], [170, 54], [170, 64], [160, 67], [146, 58], [138, 60]], b, 3.4, k.ink, 0.45);
  p.oval(144, 42, 4.8, 5.4, k.ink); if (live(k)) p.oval(144.5, 42.5, 2.3, 2.6, GHOUL); p.oval(166, 57, 2.2, 2.6, k.ink); p.line([[148, 58], [158, 61], [166, 64]], 1.8, k.ink);
  if (B) horn(p, k, 134, 30, -1, 0.72);
  else { p.shape([[128, 40], [138, 22], [148, 26], [156, 38], [148, 36], [140, 34], [134, 46]], tone(k, '#b7aea0', k.steel), 2.6, k.ink, 0.3); p.shape([[138, 24], [132, 8], [120, 4], [126, 18]], k.main, 2.4, k.ink, 0.5); }
  for (const [x, y] of [[126, 46], [121, 58], [116, 70]]) { p.line([[x + 4, y], [x - 8, y - 4], [x - 14, y + 6]], 5.4, k.ink); p.line([[x + 4, y], [x - 8, y - 4], [x - 13, y + 5]], 2.2, k.mane); }
  // Repaleinen loimi
  p.within([[60, 82], [104, 80], [108, 100], [100, 98], [96, 112], [86, 102], [78, 115], [70, 102], [60, 110], [56, 96]], k.main, 3.2, () => p.line([[52, 94], [80, 98], [112, 92]], 4, B ? k.paper : k.gold), 0.15, k.ink);
  // Ratsastaja
  p.save(0.94, 22, -26, () => {
    const rust = tone(k, '#a79a8a', k.steel);
    if (B) { rod(p, k, [84, 100], [104, 24], 4.4); p.shape([[101, 44], [97, 20], [111, 14], [128, 18], [122, 30], [131, 40], [121, 52], [112, 44]], rust, 3.2, k.ink, 0.2); }
    bone(p, k, [[60, 108], [76, 116], [72, 134]], 5); p.oval(77, 137, 8, 4, b, 2.6);
    ribs(p, k, 60, 72, 1); rag(p, k, 60, 98);
    skull(p, k, 63, 52, 1.1); oldHelm(p, k, 63, 51, 1.08);
    if (!B) { // katkenneen viirin peitsi
      rod(p, k, [58, 112], [112, 18], 3.2); p.shape([[106, 22], [110, 6], [120, -4], [118, 11], [117, 26]], rust, 2.6, k.ink, 0.1); p.shape([[108, 28], [130, 36], [120, 39], [124, 48], [112, 44], [102, 40]], k.main, 2.4, k.ink, 0.1);
    }
    bone(p, k, [[74, 76], [84, 90], B ? [90, 76] : [80, 76]], 4.8); hand(p, { ...k, skin: b }, B ? 91 : 80, B ? 75 : 74, 5);
  });
}

const RECRUITS = { shieldBearer, powderCart, weatherMage, necromancer, apprentice, skeleton, skeletonArcher, skeletonRider };
export type Recruit = keyof typeof RECRUITS;
/** Laatikko w x h, jalat (ax, ay), leveys ruutuina ja piirroksen siirto oikealle ja alas. */
export const RECRUIT_BOX: Record<Recruit, { w: number; h: number; ax: number; ay: number; tiles: number; dx?: number; dy: number }> = {
  shieldBearer: { w: 142, h: 138, ax: 72, ay: 122, tiles: 1.94, dx: 9, dy: 8 }, powderCart: { w: 192, h: 168, ax: 94, ay: 148, tiles: 2.5, dy: 4 },
  weatherMage: { w: 152, h: 172, ax: 70, ay: 155, tiles: 2.18, dx: 7, dy: 44 }, necromancer: { w: 140, h: 176, ax: 62, ay: 159, tiles: 2.02, dy: 48 },
  apprentice: { w: 124, h: 124, ax: 58, ay: 113, tiles: 1.6, dy: 0 },
  skeleton: { w: 128, h: 128, ax: 62, ay: 114, tiles: 1.7, dy: 0 }, skeletonArcher: { w: 132, h: 128, ax: 60, ay: 114, tiles: 1.78, dy: 0 },
  skeletonRider: { w: 180, h: 204, ax: 86, ay: 184, tiles: 2.45, dy: 46 },
};
/** Loitsijan sauvan hehku taustaan, ei ääriviivaan: paikka piirroksessa, säde ja väri. */
const GLOW: Partial<Record<Recruit, (brute: boolean) => [x: number, y: number, r: number, rgb: string]>> = {
  necromancer: () => [107, -16, 36, '90,230,100'], weatherMage: () => [104, -8, 38, '150,215,255'], apprentice: () => [100, 57, 20, '186,130,250'],
};
export function drawRecruit(c: Ctx, kind: Recruit, faction: Faction, look: UnitLook): void {
  const k = kit(look, faction), { dx = 0, dy } = RECRUIT_BOX[kind], halo = live(k) ? GLOW[kind]?.(k.brute) : undefined;
  if (halo) {
    const x = (halo[0] + 4 + dx) * 0.94, y = (halo[1] + 5 + dy) * 0.94, r = halo[2], g = c.createRadialGradient(x, y, r * 0.2, x, y, r);
    g.addColorStop(0, `rgba(${halo[3]},.95)`); g.addColorStop(0.5, `rgba(${halo[3]},.45)`); g.addColorStop(1, `rgba(${halo[3]},0)`);
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  haloed(c, look, (f) => { f.translate(4 + dx, 5 + dy); RECRUITS[kind](new Pen(f, 360, k.ink, 0.7), k); }, 0.94);
}
