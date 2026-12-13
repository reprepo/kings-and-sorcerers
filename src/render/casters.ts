// Aseettomat huijaajat: loitsija, kirjuri ja valejoukko. Samat osat ja värit kuin taistelujoukoilla. Vain art.ts käyttää näitä.
import type { Faction } from '../sim/types';
import { haloed, head, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { arm, beard, fur, hand, horn, kit, rod, type Kit } from './troops';

const live = (k: Kit): boolean => k.look === 'live';
const star = (p: Pen, x: number, y: number, r: number, color: string, w = 1.6): void => {
  const pts: Pt[] = [];
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, d = i % 2 ? r * 0.42 : r; pts.push([x + Math.sin(a) * d, y - Math.cos(a) * d]); }
  p.shape(pts, color, w, p.ink, 0);
};
/** Sauvan päässä hehkuva pallo. */
function orb(p: Pen, k: Kit, x: number, y: number, r: number): void {
  p.oval(x, y, r, r, live(k) ? '#a66bf0' : k.main, 3);
  if (live(k)) { p.oval(x + r * 0.1, y + r * 0.1, r * 0.62, r * 0.62, '#cfa4ff'); p.oval(x - r * 0.25, y - r * 0.3, r * 0.36, r * 0.32, '#fff7ff'); } else p.oval(x - r * 0.2, y - r * 0.25, r * 0.35, r * 0.3, k.paper);
}
/** Maahan asti ulottuva kaapu, oikea puoli varjossa. */
function robe(p: Pen, k: Kit, pts: Pt[], color: string, dark: string, inside: () => void, round = 0.45): void {
  p.within(pts, color, 3.6, () => { p.shape([[66, 50], [70, 90], [72, 130], [120, 130], [110, 50]], dark, 0, k.ink, 0.4); inside(); }, round, k.ink);
}

// ---- Loitsija ---- (korkea laatikko: y alkaa kohdasta -44)
function sorcerer(p: Pen, k: Kit): void {
  if (k.brute) { // šamaani: hirvensarvet, luinen naamio otsalla ja oksainen sauva
    p.line([[108, 120], [103, 84], [110, 44], [110, 10]], 9.5, k.ink); p.line([[108, 119], [103, 84], [110, 44], [110, 12]], 5, k.wood);
    for (const pts of [[[110, 12], [97, 2], [95, -16], [102, -28]], [[111, 12], [125, 2], [128, -15], [121, -27]]] as Pt[][]) { p.line(pts, 8.5, k.ink); p.line(pts, 4.2, k.wood); }
    orb(p, k, 111, -10, 12);
    p.line([[111, 26], [121, 38], [119, 50]], 2, k.ink); p.shape([[119, 46], [113, 60], [120, 66], [126, 58]], k.main, 2.2, k.ink, 0.5);
    robe(p, k, [[42, 66], [30, 92], [18, 114], [28, 112], [32, 121], [42, 115], [52, 123], [62, 116], [73, 123], [82, 115], [94, 120], [96, 110], [88, 90], [78, 66]], k.main, k.dark, () => {
      p.line([[14, 104], [34, 106], [62, 110], [100, 102]], 5, k.horn);
      for (const x of [30, 44, 58, 72, 86]) p.shape([[x - 4, 103], [x, 96], [x + 4, 103]], k.horn, 0);
    }, 0.12);
    fur(p, k, 60, 74, 27, 15);
    for (const [x, y] of [[48, 88], [55, 92], [62, 93], [69, 91]]) p.shape([[x - 2.6, y - 3], [x + 2.6, y - 3], [x, y + 7]], k.horn, 1.6, k.ink, 0);
    arm(p, k, [[74, 80], [90, 86], [103, 78]], 11, k.skin); hand(p, k, 104, 77, 6);
    // Sarvet hupun takaa
    for (const d of [-1, 1] as const) {
      const x = d < 0 ? 58 : 61, pts: Pt[][] = [[[x + d * 12, 32], [x + d * 21, 18], [x + d * 22, -2], [x + d * 17, -19]], [[x + d * 20, 16], [x + d * 30, 8], [x + d * 33, -6]], [[x + d * 21, 3], [x + d * 10, -6]]];
      for (const l of pts) p.line(l, 8, k.ink); for (const l of pts) p.line(l, 3.8, k.horn);
    }
    head(p, k, 62, 54, 1.04);
    beard(p, k, 68, 63, 1.1);
    p.shape([[38, 74], [35, 50], [42, 33], [60, 25], [78, 32], [86, 46], [72, 45], [56, 49], [50, 62], [48, 76]], k.fur, 3.4, k.ink, 0.5);
    p.shape([[50, 43], [50, 29], [60, 21], [74, 23], [83, 34], [88, 45], [78, 47], [66, 43]], k.horn, 3, k.ink, 0.5); // kallo
    p.oval(64, 33, 3.4, 4, k.ink); p.oval(75, 34, 3, 3.6, k.ink);
    return;
  }
  // Noble: suippohattu, pitkä valkoinen parta ja kultainen sirppisauva
  rod(p, k, [103, 121], [99, 10], 3.6);
  p.shape([[99, 12], [84, 4], [80, -13], [89, -27], [88, -11], [99, -1], [110, -11], [110, -27], [119, -13], [114, 4]], k.gold, 2.8, k.ink, 0.5);
  orb(p, k, 99, -15, 11);
  robe(p, k, [[45, 66], [34, 92], [20, 115], [40, 121], [62, 122], [84, 121], [100, 115], [88, 92], [77, 66]], k.main, k.dark, () => {
    p.shape([[56, 60], [48, 126], [74, 126], [70, 60]], k.paper, 2.4, k.ink, 0.1);
    p.line([[18, 111], [40, 117], [62, 118], [84, 117], [104, 110]], 5.5, k.gold);
    star(p, 35, 102, 6, k.gold, 0); star(p, 87, 100, 5.5, k.gold, 0);
  });
  // Leveä hiha
  p.shape([[68, 70], [82, 72], [100, 68], [103, 80], [96, 96], [84, 90], [70, 88]], k.main, 3, k.ink, 0.4); p.line([[102, 70], [103, 81], [96, 95]], 3.4, k.gold);
  hand(p, k, 101, 73, 5.6);
  head(p, k, 62, 53, 1.06);
  p.shape([[44, 57], [54, 63], [66, 62], [81, 60], [79, 74], [70, 88], [63, 99], [55, 85], [46, 70]], live(k) ? '#f3efe6' : k.paper, 2.8, k.ink, 0.55);
  p.line([[58, 68], [61, 84]], 1.7, k.ink); p.line([[69, 67], [66, 82]], 1.7, k.ink);
  p.c.save(); p.c.translate(-1, -7);
  p.shape([[42, 42], [48, 18], [47, -6], [34, -20], [22, -19], [33, -32], [52, -29], [66, -8], [76, 18], [84, 41], [62, 46]], k.main, 3.4, k.ink, 0.6);
  star(p, 62, 14, 7, k.gold); star(p, 51, -16, 4.6, k.gold, 1.2);
  p.line([[43, 37], [62, 41], [82, 36]], 7.5, k.ink); p.line([[43, 37], [62, 41], [82, 36]], 4, k.gold);
  p.shape([[25, 47], [42, 38], [62, 42], [84, 37], [101, 43], [84, 50], [62, 52], [42, 51]], k.main, 3.2, k.ink, 0.8);
  p.c.restore();
}

// ---- Kirjuri ----
/** Iso sulka terästä a kärkeen b, kaartuu oikealle. */
function quill(p: Pen, k: Kit, a: Pt, b: Pt, color: string, tip: string): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], at = (t: number, off: number): Pt => [a[0] + dx * t - dy * (off + 0.1 * Math.sin(t * 3.1)), a[1] + dy * t + dx * (off + 0.1 * Math.sin(t * 3.1))];
  p.within([at(0.26, 0), at(0.38, 0.15), at(0.62, 0.2), at(0.86, 0.15), at(1.04, -0.02), at(0.86, -0.12), at(0.6, -0.13), at(0.38, -0.09)], color, 3, () => p.shape([at(0.74, 0.4), at(0.7, -0.4), at(1.2, -0.4), at(1.2, 0.4)], tip, 0, k.ink, 0), 0.7, k.ink);
  p.line([at(0, 0), at(0.3, 0), at(0.62, 0.01), at(0.92, 0)], 2.8, k.ink);
  for (const t of [0.46, 0.6]) p.line([at(t, 0.01), at(t + 0.07, 0.13)], 1.6, k.ink);
}
/** Auki rullattu kirjoitus: vasen yläkulma x, y. */
function page(p: Pen, k: Kit, x: number, y: number, w: number, h: number, hide: boolean): void {
  const paper = live(k) ? (hide ? '#e6c894' : '#fdf6de') : k.paper;
  p.within(hide ? [[x, y], [x + w * 0.5, y - 3], [x + w, y - 1], [x + w + 3, y + h * 0.4], [x + w, y + h], [x + w * 0.6, y + h - 5], [x + w * 0.3, y + h + 3], [x - 2, y + h - 3], [x + 3, y + h * 0.5]]
    : [[x, y], [x + w, y - 3], [x + w + 2, y + h * 0.5], [x + w - 1, y + h], [x + 1, y + h + 3], [x - 2, y + h * 0.5]], paper, 3.2, () => {
    for (let i = 0; i < 5; i++) p.line([[x + 7, y + 12 + i * 8], [x + w * 0.5, y + 10.5 + i * 8], [x + w - (i === 4 ? 18 : 6), y + 10.5 + i * 8]], 2.6, hide ? k.mane : k.ink);
  }, 0.12, k.ink);
  p.oval(x + w / 2, y - 2, w / 2 + 5, 5, hide ? k.leather : k.gold, 2.8, k.ink, -0.05);
}
function writer(p: Pen, k: Kit): void {
  if (k.brute) { // riimumestari: kalju, letitetty parta, korpinsulka ja nahkakäärö
    p.oval(44, 117, 9, 5, k.mane, 2.6); p.oval(66, 117, 9, 5, k.mane, 2.6);
    robe(p, k, [[36, 68], [26, 96], [20, 112], [34, 116], [54, 118], [76, 116], [84, 110], [78, 92], [70, 68]], k.main, k.dark, () => p.line([[16, 98], [52, 103], [90, 97]], 6, k.leather), 0.3);
    fur(p, k, 53, 73, 25, 13);
    head(p, k, 56, 50, 1.16);
    beard(p, k, 62, 61, 1.25); p.oval(64, 85, 4, 3.4, k.gold, 2);
    p.shape([[40, 38], [42, 22], [34, 8], [46, 12], [52, 4], [56, 16], [60, 34]], k.mane, 2.8, k.ink, 0.4); p.line([[34, 22], [60, 18]], 5.5, k.ink); p.line([[35, 22], [59, 18]], 2.4, k.horn); // hiuspiikki
    p.line([[48, 38], [54, 33]], 2.6, k.main); p.line([[60, 33], [66, 38]], 2.6, k.main); // tatuoinnit
    page(p, k, 74, 66, 40, 46, true);
    arm(p, k, [[38, 78], [52, 94], [74, 96]], 10, k.skin); hand(p, k, 77, 95, 5.6);
    quill(p, k, [90, 84], [121, -8], live(k) ? '#39404e' : k.furDark, k.main);
    arm(p, k, [[66, 76], [78, 70], [92, 66]], 10, k.skin); hand(p, k, 97, 64, 5.6);
    horn(p, k, 26, 100, -1, 0.7); // mustesarvi vyöllä
    return;
  }
  // Noble: samettilakki, silmälasit, valkoinen sulka ja kaulus
  p.oval(46, 117, 8, 4.5, k.mane, 2.6); p.oval(66, 117, 8, 4.5, k.mane, 2.6);
  robe(p, k, [[40, 68], [31, 94], [26, 113], [42, 117], [56, 118], [74, 116], [82, 111], [76, 92], [68, 68]], k.main, k.dark, () => { p.line([[54, 66], [55, 122]], 3, k.gold); p.line([[20, 110], [54, 114], [90, 108]], 3.6, k.gold); });
  p.shape([[36, 74], [44, 64], [66, 64], [74, 73], [62, 79], [54, 74], [46, 80]], live(k) ? '#fffaf0' : k.paper, 2.6, k.ink, 0.3);
  head(p, k, 56, 50, 1.1);
  for (const x of [60.5, 71.5]) p.oval(x, 51, 5.6, 5.6, live(k) ? '#fffdf2' : k.paper, 2.4); p.oval(62, 51, 1.7, 2.2, k.ink); p.oval(72.5, 51, 1.7, 2.2, k.ink); p.line([[40, 49], [55, 50]], 2, k.ink);
  p.shape([[36, 56], [35, 42], [42, 36], [47, 42], [44, 56]], k.mane, 2.6, k.ink, 0.5); // hiukset
  p.shape([[27, 36], [31, 25], [46, 18], [66, 19], [79, 27], [80, 37], [60, 34], [42, 38]], k.main, 3.2, k.ink, 0.7); p.line([[38, 38], [58, 34], [79, 37]], 4, k.gold);
  p.line([[54, 19], [38, 12], [24, 22], [23, 32]], 2.4, k.ink); p.oval(23, 35, 3.6, 5, k.gold, 2.2); // tupsu
  page(p, k, 74, 66, 38, 47, false);
  arm(p, k, [[42, 80], [54, 94], [74, 96]], 9); hand(p, k, 76, 95, 5);
  quill(p, k, [89, 84], [120, -10], live(k) ? '#f8f0da' : k.plume, live(k) ? k.main : k.plume);
  arm(p, k, [[66, 76], [78, 70], [91, 66]], 9); hand(p, k, 96, 64, 5);
}

// ---- Valejoukko ----
/** Oljet törröttävät kohdasta x, y suuntaan (dx, dy). */
function straw(p: Pen, k: Kit, x: number, y: number, dx: number, dy: number, w = 7): void {
  for (let i = -2; i <= 2; i++) p.line([[x - dy * i * 0.12, y + dx * i * 0.12], [x + dx - dy * i * 0.3, y + dy + dx * i * 0.3]], w - 2.4, k.ink);
  for (let i = -2; i <= 2; i++) p.line([[x - dy * i * 0.12, y + dx * i * 0.12], [x + dx - dy * i * 0.3, y + dy + dx * i * 0.3]], w - 4.8, k.gold);
}
function decoy(p: Pen, k: Kit): void {
  const hay = live(k) ? '#e4bd5e' : k.gold, wood = live(k) ? '#d3a05c' : k.wood;
  const wheel = (x: number, y: number): void => { p.oval(x, y, 10.5, 10.5, k.wood, 3.4); p.line([[x - 8, y - 2], [x + 8, y + 2]], 2, k.ink); p.line([[x + 2, y - 8], [x - 2, y + 8]], 2, k.ink); p.oval(x, y, 3, 3, k.steel, 1.8); };
  if (k.brute) { // variksenpelätin: olkitukko seipäässä, säkkipää ja nurin painettu ämpärikypärä
    rod(p, k, [62, 120], [62, 60], 5); p.shape([[44, 121], [50, 110], [62, 106], [76, 111], [82, 121]], live(k) ? '#8a6a44' : k.leather, 3, k.ink, 0.5);
    rod(p, k, [26, 68], [100, 74], 4.6); straw(p, k, 98, 74, 12, 3); straw(p, k, 30, 68, -12, -1);
    p.shape([[92, 66], [90, 22], [96, 10], [103, 22], [104, 66]], wood, 3, k.ink, 0.1); p.line([[84, 64], [112, 66]], 7, k.ink); p.line([[85, 64], [111, 66]], 3, k.wood); p.line([[97, 22], [98, 58]], 1.7, k.ink); // puumiekka
    straw(p, k, 62, 98, -9, 15, 8); straw(p, k, 66, 98, 10, 14, 8);
    p.within([[46, 62], [40, 84], [44, 102], [64, 106], [82, 101], [86, 82], [78, 62]], hay, 3.4, () => { for (let i = 0; i < 9; i++) { const x = 42 + i * 5.4; p.line([[x, 62 + (i % 3) * 5], [x - 1, 80 + (i % 2) * 8]], 1.9, k.leather); } }, 0.5, k.ink);
    p.line([[42, 88], [64, 93], [85, 87]], 7, k.ink); p.line([[42, 88], [64, 93], [85, 87]], 3.4, k.main);
    p.shape([[46, 60], [43, 42], [54, 30], [72, 30], [83, 42], [80, 58], [70, 64], [55, 64]], live(k) ? '#dcc294' : k.skin, 3.2, k.ink, 0.6);
    for (const x of [63, 76]) { p.line([[x - 3.6, 42], [x + 3.6, 49]], 2.8, k.ink); p.line([[x + 3.6, 42], [x - 3.6, 49]], 2.8, k.ink); }
    p.line([[58, 56], [69, 58], [79, 55]], 2.2, k.ink); for (const x of [62, 68, 74]) p.line([[x, 54], [x, 60]], 1.7, k.ink);
    p.c.save(); p.c.translate(62, 30); p.c.rotate(-0.16);
    horn(p, k, -20, 0, -1, 0.9); horn(p, k, 20, 0, 1, 0.9);
    p.shape([[-22, 10], [-18, -18], [17, -18], [22, 10]], k.steel, 3.2, k.ink, 0.1); p.line([[-21, 5], [21, 5]], 2.4, k.ink); p.line([[-16, -14], [-19, 2]], 3, k.shine);
    p.c.restore();
    p.within([[14, 90], [19, 74], [34, 67], [49, 74], [54, 90], [49, 106], [34, 112], [19, 105]], k.wood, 3.6, () => {
      p.shape([[34, 62], [60, 62], [60, 90], [34, 90]], k.main, 0, k.ink, 0); p.shape([[8, 90], [34, 90], [34, 116], [8, 116]], k.main, 0, k.ink, 0);
      p.line([[34, 64], [34, 114]], 2.2, k.ink); p.line([[12, 90], [56, 90]], 2.2, k.ink);
    }, 0.9, k.ink);
    p.oval(34, 90, 6, 6, k.steel, 2.6);
    return;
  }
  // Noble: sorvattu puunukke pyöräalustalla
  wheel(44, 108); wheel(92, 108);
  rod(p, k, [62, 104], [62, 84], 5);
  p.shape([[92, 70], [94, 24], [98, 12], [103, 24], [105, 70]], wood, 3, k.ink, 0.1); p.line([[98.5, 26], [98.5, 64]], 1.6, k.ink); p.line([[86, 70], [111, 70]], 6.5, k.ink); p.line([[87, 70], [110, 70]], 2.8, k.wood);
  p.within([[49, 64], [46, 78], [53, 92], [72, 92], [78, 78], [76, 64]], wood, 3.4, () => { p.line([[58, 60], [58, 96]], 1.8, k.ink); p.line([[68, 60], [68, 96]], 1.8, k.ink); p.line([[44, 73], [80, 69]], 6, k.main); }, 0.35, k.ink);
  p.line([[76, 70], [86, 77]], 8.5, k.ink); p.line([[76, 70], [86, 77]], 4.4, wood); p.line([[86, 77], [98, 76]], 8.5, k.ink); p.line([[86, 77], [98, 76]], 4.4, wood); p.oval(86, 77, 4.4, 4.4, k.gold, 2.4); p.oval(99, 76, 4.8, 4.8, wood, 2.4);
  p.oval(62, 61, 8, 4, k.gold, 2.4);
  p.oval(63, 44, 18, 17.5, wood, 3.2); p.line([[49, 38], [51, 52]], 1.6, k.ink);
  p.oval(68, 43, 2.4, 3.4, k.ink); p.oval(77, 43, 2, 3.2, k.ink); p.line([[64, 51], [71, 54], [78, 50]], 2.2, k.ink); if (live(k)) p.oval(61, 50, 3.6, 2.6, '#d9705a');
  // Paperikypärä ja pahvitöyhtö
  p.shape([[38, 36], [48, 18], [63, 8], [78, 19], [86, 35], [63, 31]], live(k) ? '#f4ecd4' : k.paper, 3, k.ink, 0.08); p.line([[63, 10], [63, 30]], 1.8, k.ink);
  p.shape([[63, 11], [52, 2], [40, 4], [36, 16], [48, 13]], k.main, 2.6, k.ink, 0.4);
  // Alusta ja iso kilpi edessä
  p.shape([[26, 97], [108, 96], [109, 106], [25, 107]], k.wood, 3.2, k.ink, 0.03); p.line([[32, 102], [102, 101]], 1.6, k.ink); p.line([[108, 101], [121, 110]], 3.2, k.ink); p.oval(121, 111, 3, 3, k.gold, 2);
  wheel(36, 110); wheel(84, 110);
  p.within([[20, 66], [37, 60], [55, 66], [53, 87], [38, 105], [23, 88]], k.paper, 3.6, () => {
    p.shape([[38, 54], [60, 54], [60, 83], [38, 83]], k.main, 0, k.ink, 0); p.shape([[14, 83], [38, 83], [38, 110], [14, 110]], k.main, 0, k.ink, 0);
  }, 0.4, k.ink);
}

const FOLK = { sorcerer, writer, decoy };
export type Folk = keyof typeof FOLK;
export function drawFolk(c: Ctx, kind: Folk, faction: Faction, look: UnitLook, dy = 0): void {
  const k = kit(look, faction);
  if (kind === 'sorcerer' && live(k)) { // pallon hohto taustaan, ei ääriviivaan
    const x = (faction === 'brute' ? 115 : 103) * 0.94, y = ((faction === 'brute' ? -10 : -15) + 5 + dy) * 0.94, g = c.createRadialGradient(x, y, 8, x, y, 34);
    g.addColorStop(0, 'rgba(196,140,255,.95)'); g.addColorStop(0.5, 'rgba(170,105,245,.45)'); g.addColorStop(1, 'rgba(160,90,240,0)');
    c.fillStyle = g; c.fillRect(x - 34, y - 34, 68, 68);
  }
  haloed(c, look, (f) => { f.translate(4, 5 + dy); FOLK[kind](new Pen(f, 340, k.ink, 0.7), k); }, 0.94);
}
