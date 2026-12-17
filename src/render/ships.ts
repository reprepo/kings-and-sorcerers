// Laivat ja soutuveneet sivulta, keula oikealle. Vain art.ts käyttää näitä (ja units.ts laatikoita).
// Noblella kullattu koggi ja raidallinen purje, Brutella matala sotaveneen runko, kalloinen keula ja nahkapurje.
//
// Uuden laivan lisääminen (esim. fighterShip):
//   1. Lisää laji tyyppiin ShipArt ja piirrokset SHIP_DRAW-tauluun: [noble, brute]. Vain toiselle factionille
//      kuuluvan laivan (tulilaiva, sukellusvene) voi piirtää samalla funktiolla molempiin paikkoihin.
//   2. Lisää laatikko SHIP_BOX-tauluun. Ankkuri (ax, ay) on vesirajan keskikohta: siihen laiva kelluu.
//   3. art.ts piirtää kaikki SHIP_KINDS-lajit kaikilla ulkoasuilla. units.ts hoitaa keinunnan, vanan ja uppoamisen.
//   4. Jos laiva on vain toisen factionin, lisää se art.ts:n Special-tyyppiin samalla tavalla kuin muut erikoisyksiköt.
import type { Faction } from '../sim/types';
import { haloed, head, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { beard, helmet, horn, kit, rod, type Kit } from './troops';

/** Laivat, joilla on oma piirros. */
export type ShipArt = 'transportShip';
export const SHIP_KINDS: readonly ShipArt[] = ['transportShip'];
/** Kuorman näkyvät tasot: 1 = muutama pää laidan yllä, 3 = kansi täynnä. */
export const CREW_LEVELS = 3;

/** Laatikko, vesirajan keskikohta (ax, ay), leveys ruutuina ja kannen korkeus (kyydissä olevien päät). */
export interface ShipBox { w: number; h: number; ax: number; ay: number; tiles: number; deck: number; bow: number; stern: number }
export const SHIP_BOX: Record<ShipArt, ShipBox> = {
  transportShip: { w: 320, h: 280, ax: 160, ay: 236, tiles: 3.3, deck: 162, bow: 292, stern: 30 },
};

const FOAM = 'rgba(255,255,255,.9)', DEEP = 'rgba(28,70,92,.38)';

/** Vesiraja: vaahtoa rungon kyljessä ja tumma heijastus alla. Kartan ulkoasuissa vain kaksi musteaaltoa. */
function waterline(p: Pen, k: Kit, x0: number, x1: number, y: number): void {
  if (k.look !== 'live') {
    for (const d of [0, 9]) p.line(Array.from({ length: 9 }, (_, i): Pt => [x0 + 10 + d * 2 + ((x1 - x0 - 20) * i) / 8, y + 3 + d + (i % 2 ? -3 : 2)]), 2, k.ink);
    return;
  }
  p.shape([[x0 + 8, y], [x1 - 6, y], [x1 - 24, y + 14], [x0 + 26, y + 15]], DEEP, 0, k.ink, 0.6);
  const crest = Array.from({ length: 13 }, (_, i): Pt => [x0 + ((x1 - x0) * i) / 12, y - 1 + (i % 2 ? -4 : 2)]);
  p.line(crest, 5, FOAM);
  p.line(crest.map(([x, yy]): Pt => [x + 6, yy + 8]), 2.4, 'rgba(255,255,255,.55)');
}

/** Lankkusaumat rungon kyljessä. */
function strakes(p: Pen, k: Kit, x0: number, x1: number, ys: number[], sag: number): void {
  for (const y of ys) p.line([[x0, y - sag], [(x0 + x1) / 2, y], [x1, y - sag * 1.6]], 1.8, k.look === 'live' ? 'rgba(40,22,10,.6)' : k.ink);
}

/** Kyydissä olevien päät laidan yllä: n paria mastosta poispäin. */
function crew(p: Pen, k: Kit, box: ShipBox, n: number, mast: number): void {
  const spots = [mast - 42, mast + 44, mast - 76, mast + 80, mast - 108, mast + 112].slice(0, n * 2);
  spots.forEach((x, i) => {
    const y = box.deck - 9 - (i % 3) * 1.5;
    head(p, k, x, y, 0.62);
    if (k.brute) { if (i % 2) beard(p, k, x + 4, y + 5, 0.42); helmet(p, k, x, y - 1, 0.62); } else helmet(p, k, x, y - 1, 0.62, i === 0);
  });
}

// ---- Kuljetuslaiva ---- (laatikko 320 x 280, vesiraja y = 236, keula oikealla)
function nobleTransport(p: Pen, k: Kit, load: number): void {
  const live = k.look === 'live', box = SHIP_BOX.transportShip, mast = 158;
  // Takiloinnin köydet mastosta keulaan ja perään
  p.line([[mast, 30], [300, 128]], 1.8, k.ink); p.line([[mast, 30], [44, 104]], 1.8, k.ink);
  for (const x of [mast - 40, mast + 40]) p.line([[mast, 40], [x, 160]], 1.4, k.ink);
  // Masto, märssykori ja viiri
  rod(p, k, [mast, 168], [mast, 22], 6, k.wood);
  p.shape([[mast - 13, 28], [mast + 13, 28], [mast + 10, 40], [mast - 10, 40]], k.wood, 2.6, k.ink, 0.1);
  p.shape([[mast, 22], [mast + 4, 6], [mast + 40, 12], [mast + 22, 16], [mast + 36, 22], [mast + 3, 22]], k.main, 2.4, k.ink, 0.25);
  // Raidallinen raakapurje tuulessa ja kultainen kruunu
  rod(p, k, [mast - 58, 48], [mast + 58, 46], 4.2, k.wood);
  const sail: Pt[] = [[mast - 56, 50], [mast + 56, 48], [mast + 64, 92], [mast + 60, 138], [mast - 62, 140], [mast - 66, 94]];
  p.within(sail, live ? '#f4ead0' : k.paper, 3.4, () => {
    for (let i = 0; i < 5; i += 2) {
      const a = mast - 66 + i * 26.4, b = a + 26.4;
      p.shape([[a, 40], [b, 40], [b + 2, 150], [a + 2, 150]], k.main, 0, k.ink, 0);
    }
    p.shape([[mast - 20, 104], [mast - 22, 80], [mast - 10, 92], [mast, 74], [mast + 10, 92], [mast + 22, 80], [mast + 20, 104]], k.gold, 2.4, k.ink, 0.1);
    if (live) p.shape([[mast + 30, 50], [mast + 66, 50], [mast + 64, 140], [mast + 40, 140]], 'rgba(60,40,20,.16)', 0, k.ink, 0.6);
  }, 0.7, k.ink);
  // Peräkastelli ikkunoineen ja lyhty
  p.within([[18, 98], [84, 104], [84, 168], [28, 168]], k.wood, 3.4, () => {
    p.line([[14, 118], [90, 122]], 4, k.gold);
    for (const x of [34, 56]) p.shape([[x, 152], [x, 134], [x + 12, 135], [x + 12, 153]], live ? '#ffe48c' : k.paper, 2.4, k.ink, 0.1);
  }, 0.06, k.ink);
  for (let x = 20; x <= 84; x += 10) p.line([[x, 98 + (x - 18) * 0.09], [x, 88 + (x - 18) * 0.09]], 2.2, k.ink);
  p.line([[16, 88], [86, 94]], 4.4, k.ink); p.line([[16, 88], [86, 94]], 2, k.gold);
  rod(p, k, [26, 88], [26, 64], 2.6, k.wood); p.oval(26, 60, 6, 7, live ? '#ffd56a' : k.gold, 2.4);
  if (load > 0) crew(p, k, box, load, mast);
  // Runko: lankut, kultaraita, joukkueen raita ja vaakunakilvet laidalla
  const hull: Pt[] = [[16, 150], [60, 164], [160, 168], [250, 160], [306, 128], [298, 160], [278, 206], [248, 236], [72, 236], [40, 214], [24, 184]];
  p.within(hull, k.wood, 4, () => {
    strakes(p, k, 20, 300, [186, 204, 222], 4);
    p.shape([[0, 168], [320, 154], [320, 178], [0, 190]], k.main, 0, k.ink, 0);
    p.line([[10, 166], [160, 172], [310, 150]], 4.4, k.gold);
    if (live) p.shape([[0, 210], [320, 200], [320, 260], [0, 260]], 'rgba(40,20,10,.22)', 0, k.ink, 0);
  }, 0.2, k.ink);
  for (const x of [104, 140, 176, 212]) {
    const y = 162 - (x > 160 ? (x - 160) * 0.08 : 0);
    p.within([[x - 10, y - 8], [x + 10, y - 8], [x + 9, y + 4], [x, y + 11], [x - 9, y + 4]], k.main, 2.4, () => {
      p.line([[x, y - 8], [x, y + 11]], 2.6, k.gold); p.line([[x - 10, y - 1], [x + 10, y - 1]], 2.6, k.gold);
    }, 0.2, k.ink);
  }
  // Keulapuu ja kullattu keulakoriste
  rod(p, k, [292, 134], [318, 112], 3.4, k.wood);
  p.oval(300, 132, 6, 6, k.gold, 2.4);
  waterline(p, k, 56, 276, box.ay);
}

function bruteTransport(p: Pen, k: Kit, load: number): void {
  const live = k.look === 'live', box = SHIP_BOX.transportShip, mast = 150;
  // Köydet ja masto
  p.line([[mast, 26], [276, 120]], 2, k.ink); p.line([[mast, 26], [40, 122]], 2, k.ink);
  rod(p, k, [mast, 170], [mast, 20], 7, k.furDark);
  for (const y of [70, 120]) p.line([[mast - 6, y], [mast + 6, y + 2]], 3.4, k.steel);
  p.shape([[mast - 4, 20], [mast + 2, 2], [mast + 8, 20]], k.horn, 2.4, k.ink, 0.1);
  // Paikattu nahkapurje joukkueen raidoin ja kallomaalaus
  rod(p, k, [mast - 64, 40], [mast + 62, 42], 5, k.furDark);
  const sail: Pt[] = [[mast - 62, 42], [mast + 60, 44], [mast + 66, 88], [mast + 58, 132], [mast + 40, 126], [mast + 26, 136], [mast - 10, 128], [mast - 30, 138], [mast - 58, 130], [mast - 68, 88]];
  p.within(sail, k.fur, 3.6, () => {
    for (const y of [58, 98]) p.shape([[mast - 80, y], [mast + 80, y + 2], [mast + 80, y + 20], [mast - 80, y + 18]], k.main, 0, k.ink, 0);
    p.shape([[mast + 30, 56], [mast + 56, 58], [mast + 54, 80], [mast + 32, 78]], k.furDark, 2.2, k.ink, 0.1);
    for (let i = 0; i < 3; i++) p.line([[mast + 34 + i * 8, 54], [mast + 35 + i * 8, 62]], 1.6, k.ink);
    // Kallo purjeessa
    p.shape([[mast - 18, 84], [mast + 14, 84], [mast + 18, 100], [mast + 8, 114], [mast - 12, 114], [mast - 22, 100]], k.horn, 2.4, k.ink, 0.4);
    for (const d of [-8, 6]) p.oval(mast + d, 98, 4, 4.6, k.ink);
    if (live) p.shape([[mast + 20, 40], [mast + 80, 40], [mast + 80, 140], [mast + 30, 140]], 'rgba(30,16,8,.2)', 0, k.ink, 0.6);
  }, 0.4, k.ink);
  if (load > 0) crew(p, k, box, load, mast);
  // Matala runko, limisaumat ja käyrä perä
  const hull: Pt[] = [[6, 112], [14, 132], [34, 160], [80, 170], [150, 172], [230, 168], [268, 150], [278, 128], [286, 150], [272, 196], [246, 236], [66, 236], [36, 208], [18, 170]];
  p.within(hull, k.wood, 4, () => {
    strakes(p, k, 10, 290, [180, 196, 212, 226], 6);
    p.line([[16, 166], [150, 176], [280, 150]], 5, k.leather);
    if (live) p.shape([[0, 204], [320, 196], [320, 260], [0, 260]], 'rgba(30,14,6,.28)', 0, k.ink, 0);
  }, 0.25, k.ink);
  // Kilpirivi laidalla: joukkueen väri ja rautakupu
  for (const x of [62, 92, 122, 178, 208, 238]) {
    const y = 172 - Math.abs(x - 150) * 0.05;
    p.oval(x, y, 13, 12, k.main, 2.6);
    p.line([[x - 12, y], [x + 12, y]], 2.4, k.ink);
    p.oval(x, y, 4, 4, k.steel, 2);
  }
  // Perän kiharra ja luupiikit
  p.shape([[6, 112], [0, 92], [10, 80], [22, 86], [18, 98], [12, 96]], k.wood, 3, k.ink, 0.6);
  for (const x of [40, 262]) p.shape([[x - 4, 160], [x, 140], [x + 4, 160]], k.horn, 2, k.ink, 0.1);
  // Villisian kallo keulassa sarvineen
  p.shape([[262, 132], [276, 110], [298, 104], [314, 114], [312, 130], [296, 140], [276, 144]], k.horn, 3, k.ink, 0.45);
  p.oval(292, 118, 4, 4.4, k.ink); p.line([[300, 132], [312, 128]], 2, k.ink);
  horn(p, k, 280, 110, -1, 0.85);
  p.shape([[304, 134], [318, 142], [316, 124]], k.horn, 2.2, k.ink, 0.4);
  waterline(p, k, 50, 270, box.ay);
}

// ---- Soutuvene ---- (laatikko 176 x 128, vesiraja y = 104, keula oikealla)
export const ROWBOAT = { w: 176, h: 128, ax: 88, ay: 104, tiles: 1.85 };
export type Rower = 'messenger' | 'scout';

/** Airo: kahva soutajan kädessä, lapa vedessä. stroke 0 = airot edessä, 1 = vedon lopussa. */
function oar(p: Pen, k: Kit, hand: Pt, stroke: 0 | 1, back: boolean): void {
  const blade: Pt = stroke === 0 ? [hand[0] + 52, hand[1] + 40] : [hand[0] - 46, hand[1] + 40];
  const color = back ? k.furDark : k.wood;
  rod(p, k, hand, blade, 3, color);
  const dx = blade[0] - hand[0] > 0 ? 1 : -1;
  p.shape([[blade[0] - 3 * dx, blade[1] - 8], [blade[0] + 9 * dx, blade[1] + 2], [blade[0] + 3 * dx, blade[1] + 9], [blade[0] - 8 * dx, blade[1] - 1]], color, 2.4, k.ink, 0.3);
  if (k.look === 'live' && !back) p.line([[blade[0] - 12, blade[1] + 8], [blade[0] + 12, blade[1] + 6]], 3, FOAM);
}

function rowboat(p: Pen, k: Kit, who: Rower, stroke: 0 | 1): void {
  const live = k.look === 'live', x = 84, lean = stroke === 0 ? 6 : -6, hand: Pt = [x + 14 + lean, 66];
  oar(p, k, [hand[0] - 4, hand[1] - 2], stroke, true);
  // Soutaja: vartalo, pää ja päähine
  p.shape([[x - 16 + lean * 0.4, 40], [x - 20, 80], [x + 16, 80], [x + 14 + lean * 0.4, 40]], k.main, 3, k.ink, 0.4);
  if (who === 'messenger') { // viestilaukku ja kääre
    p.line([[x - 12 + lean * 0.4, 42], [x + 12, 74]], 4.4, k.ink); p.line([[x - 12 + lean * 0.4, 42], [x + 12, 74]], 2.2, k.brute ? k.leather : k.gold);
    p.shape([[x - 34, 58], [x - 10, 54], [x - 8, 72], [x - 32, 76]], live ? (k.brute ? '#dfc18e' : '#fbf3d9') : k.paper, 2.6, k.ink, 0.1);
    p.line([[x - 30, 64], [x - 14, 61]], 1.6, k.ink);
  }
  head(p, k, x + 2 + lean * 0.6, 28, 0.92);
  const hx = x + 2 + lean * 0.6;
  if (who === 'scout') { // huppu ja kaukoputki vyöllä
    p.shape([[hx - 18, 26], [hx - 16, 10], [hx - 4, 3], [hx + 12, 6], [hx + 18, 18], [hx + 6, 16], [hx - 8, 20], [hx - 10, 32]], k.brute ? k.fur : k.main, 3, k.ink, 0.55);
    p.shape([[x - 30, 70], [x - 6, 64], [x - 4, 71], [x - 28, 77]], k.brute ? k.horn : k.gold, 2.4, k.ink, 0);
  } else if (k.brute) {
    beard(p, k, hx + 6, 34, 0.55);
    p.line([[hx - 16, 20], [hx, 16], [hx + 16, 20]], 6.5, k.ink); p.line([[hx - 15, 20], [hx, 16], [hx + 15, 20]], 3.4, k.main);
  } else {
    p.shape([[hx - 20, 18], [hx - 4, 14], [hx + 14, 15], [hx + 26, 20], [hx + 6, 22], [hx - 12, 23]], k.main, 2.8, k.ink, 0.8);
    p.shape([[hx - 8, 14], [hx - 20, -2], [hx - 30, 0], [hx - 20, 12]], k.plume, 2.4, k.ink, 0.7);
  }
  p.oval(hand[0], hand[1], 5, 5, k.skin, 2.4);
  // Vene: Noblella maalattu laita ja kultareuna, Brutella koverrettu tukki ja nahkaside
  const hull: Pt[] = [[10, 70], [40, 82], [130, 82], [168, 64], [158, 88], [140, 104], [36, 104], [18, 90]];
  p.within(hull, k.brute ? k.furDark : k.wood, 3.6, () => {
    if (k.brute) { p.line([[20, 90], [160, 86]], 1.8, k.ink); for (const xx of [52, 120]) p.line([[xx, 78], [xx + 2, 104]], 4.4, k.leather); }
    else { p.shape([[0, 80], [176, 70], [176, 90], [0, 94]], k.main, 0, k.ink, 0); p.line([[12, 80], [86, 86], [166, 68]], 3, k.gold); }
    if (live) p.shape([[0, 96], [176, 92], [176, 120], [0, 120]], 'rgba(40,20,10,.25)', 0, k.ink, 0);
  }, 0.3, k.ink);
  if (k.brute) p.shape([[160, 66], [172, 52], [176, 64], [166, 72]], k.horn, 2.2, k.ink, 0.2);
  oar(p, k, hand, stroke, false);
  waterline(p, k, 26, 150, 104);
}

const SHIP_DRAW: Record<ShipArt, [(p: Pen, k: Kit, load: number) => void, (p: Pen, k: Kit, load: number) => void]> = {
  transportShip: [nobleTransport, bruteTransport],
};

/** Laiva. load = kyydissä olevien taso 0..CREW_LEVELS (näkyy vain omana). */
export function drawShip(c: Ctx, kind: ShipArt, faction: Faction, look: UnitLook, load = 0): void {
  const k = kit(look, faction), draw = SHIP_DRAW[kind][k.brute ? 1 : 0];
  haloed(c, look, (f) => { f.translate(4, 5); draw(new Pen(f, 360, k.ink, 0.7), k, load); }, 0.94);
}

/** Soutava lähetti tai scout. stroke = airojen asento. */
export function drawRowboat(c: Ctx, who: Rower, faction: Faction, look: UnitLook, stroke: 0 | 1): void {
  const k = kit(look, faction);
  haloed(c, look, (f) => { f.translate(4, 4); rowboat(new Pen(f, who === 'scout' ? 371 : 372, k.ink, 0.6), k, who, stroke); }, 0.94);
}

// ---- Vesi laivan ympärillä ----
/** Vana perän takana: kärki oikealla (ankkuri), vaahto levenee vasemmalle. v = vaihe 0..WAKES-1. */
export const WAKES = 3;
export function drawWake(c: Ctx, v: number): void { // 224 x 80, kärki 212, 40
  const p = new Pen(c, 380 + v, '#ffffff', 1.1), off = v * 12;
  for (const side of [-1, 1]) {
    const pts: Pt[] = [];
    for (let i = 0; i <= 10; i++) { const x = 212 - i * 20, s = i / 10; pts.push([x, 40 + side * (4 + s * 30) + Math.sin(i * 1.3 + v) * 2]); }
    p.line(pts, 5, 'rgba(255,255,255,.85)');
    p.line(pts.map(([x, y]): Pt => [x - 6, y - side * 5]), 2.4, 'rgba(255,255,255,.5)');
  }
  for (let i = 0; i < 6; i++) {
    const x = 190 - ((i * 34 + off) % 190), w = 10 + (212 - x) * 0.08, y = 40 + Math.sin(i * 2.1 + v) * (4 + (212 - x) * 0.08);
    p.line([[x - w, y], [x, y - 2], [x + w, y]], 2.6, 'rgba(255,255,255,.6)');
  }
}
/** Rengas tummaa vettä ja vaahtoa laivan alla. */
export function drawRipple(c: Ctx): void { // 192 x 64
  const p = new Pen(c, 390, '#ffffff', 0.8);
  p.oval(96, 32, 88, 24, 'rgba(20,60,80,.22)', 0);
  p.oval(96, 32, 84, 22, null, 3.4, 'rgba(255,255,255,.75)');
  p.oval(96, 33, 70, 16, null, 1.8, 'rgba(255,255,255,.45)');
}
