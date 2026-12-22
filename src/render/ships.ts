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
export type ShipArt = 'transportShip' | 'fighterShip' | 'antiAirShip' | 'battleship' | 'flagship' | 'fireShip' | 'submarine' | 'minelayer' | 'scoutShip';
export const SHIP_KINDS: readonly ShipArt[] = ['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine', 'minelayer', 'scoutShip'];
/** Laivat, joiden kannella näkyy kuorma (kyydissä olevat). */
export type CargoShip = 'transportShip';
export const CARGO_SHIPS: readonly CargoShip[] = ['transportShip'];
/** Kuorman näkyvät tasot: 1 = muutama pää laidan yllä, 3 = kansi täynnä. */
export const CREW_LEVELS = 3;

/** Laatikko, vesirajan keskikohta (ax, ay), leveys ruutuina ja kannen korkeus (kyydissä olevien päät). */
export interface ShipBox { w: number; h: number; ax: number; ay: number; tiles: number; deck: number; bow: number; stern: number }
export const SHIP_BOX: Record<ShipArt, ShipBox> = {
  transportShip: { w: 320, h: 280, ax: 160, ay: 236, tiles: 3.3, deck: 162, bow: 292, stern: 30 },
  fighterShip: { w: 240, h: 220, ax: 120, ay: 186, tiles: 2.45, deck: 148, bow: 232, stern: 10 },
  antiAirShip: { w: 280, h: 250, ax: 140, ay: 210, tiles: 2.85, deck: 160, bow: 272, stern: 12 },
  battleship: { w: 410, h: 340, ax: 205, ay: 290, tiles: 4.2, deck: 216, bow: 400, stern: 12 },
  flagship: { w: 430, h: 380, ax: 215, ay: 326, tiles: 4.4, deck: 256, bow: 420, stern: 10 },
  fireShip: { w: 212, h: 210, ax: 106, ay: 178, tiles: 2.2, deck: 146, bow: 204, stern: 8 },
  submarine: { w: 252, h: 150, ax: 126, ay: 116, tiles: 2.6, deck: 88, bow: 246, stern: 4 },
  minelayer: { w: 276, h: 232, ax: 138, ay: 192, tiles: 2.8, deck: 144, bow: 266, stern: 6 },
  scoutShip: { w: 208, h: 210, ax: 104, ay: 178, tiles: 2.1, deck: 146, bow: 202, stern: 6 },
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

/** Matkustaja veneen perässä: velhon oppilas ylisuuressa hupussaan. */
function pupilAboard(p: Pen, k: Kit): void {
  const x = 40, hood = k.brute ? k.furDark : k.main;
  p.shape([[x - 13, 50], [x - 19, 82], [x + 17, 82], [x + 12, 50]], k.main, 3, k.ink, 0.4);
  p.line([[x - 17, 74], [x, 77], [x + 15, 74]], 3.4, k.brute ? k.fur : k.gold);
  head(p, k, x + 3, 40, 0.78);
  p.shape([[x - 14, 54], [x - 18, 40], [x - 12, 26], [x + 2, 21], [x + 14, 26], [x + 19, 38], [x + 8, 34], [x - 3, 37], [x - 6, 54]], hood, 3, k.ink, 0.6);
  p.shape([[x - 10, 28], [x - 22, 22], [x - 28, 32], [x - 20, 32], [x - 14, 38]], hood, 2.6, k.ink, 0.6);
}

function rowboat(p: Pen, k: Kit, who: Rower, stroke: 0 | 1, pupil: boolean): void {
  const live = k.look === 'live', x = 84, lean = stroke === 0 ? 6 : -6, hand: Pt = [x + 14 + lean, 66];
  oar(p, k, [hand[0] - 4, hand[1] - 2], stroke, true);
  if (pupil) pupilAboard(p, k);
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

// ---- Sotalaivojen yhteiset osat ----

/** Valurauta elävänä, kartalla teräksen paperisävy. */
const iron = (k: Kit): string => (k.look === 'live' ? (k.unitLook === 'own' ? '#4d4a48' : '#3b3634') : k.steel);
/** Tervan ja savun tumma sävy. */
const tar = (k: Kit): string => (k.look === 'live' ? '#2e221a' : k.furDark);
const FLAME = ['#f4772a', '#ffc94a', '#fff3b0'] as const;

/** Tykinputki pisteestä (x, y) kulmaan a (0 = keulaan päin), suulla rengas. */
function cannon(p: Pen, k: Kit, x: number, y: number, len: number, a: number, w = 7): void {
  const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
  p.line([[x, y], [ex, ey]], w + 4.4, k.ink, 0);
  p.line([[x, y], [ex, ey]], w, k.brute ? iron(k) : k.gold, 0);
  p.oval(ex, ey, w * 0.62, w * 0.62, iron(k), 2.2);
  if (k.look === 'live') p.oval(ex, ey, w * 0.3, w * 0.3, '#160e08');
}

/** Tykkiluukku kyljessä ja siitä työntyvä putki. */
function gunPort(p: Pen, k: Kit, x: number, y: number, s = 1): void {
  p.shape([[x - 9 * s, y - 8 * s], [x + 9 * s, y - 8 * s], [x + 9 * s, y + 8 * s], [x - 9 * s, y + 8 * s]], k.look === 'live' ? '#1d130b' : k.ink, 2, k.ink, 0);
  p.line([[x - 9 * s, y - 11 * s], [x + 9 * s, y - 11 * s]], 3 * s, k.brute ? k.leather : k.gold);
  p.line([[x - 2 * s, y + 1 * s], [x + 14 * s, y + 2 * s]], 7 * s + 3, k.ink, 0);
  p.line([[x - 2 * s, y + 1 * s], [x + 14 * s, y + 2 * s]], 7 * s, iron(k), 0);
}

/** Viiri mastonhuipussa, hulmuaa taakse (vasemmalle). */
function pennant(p: Pen, k: Kit, x: number, y: number, len: number, color: string, wide = 12): void {
  p.shape([[x, y], [x - len * 0.35, y + 4], [x - len * 0.7, y - 1], [x - len, y + 3], [x - len * 0.72, y + wide * 0.55], [x - len * 0.95, y + wide],
    [x - len * 0.5, y + wide * 0.8], [x, y + wide]], color, 2.2, k.ink, 0.4);
}

/** Lippunauha: köysi pisteiden välillä ja siinä pienet kolmioliput vuorotellen joukkueen värillä ja kullalla. */
function bunting(p: Pen, k: Kit, pts: readonly Pt[]): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]], n = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 22));
    const sag = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + Math.sin(Math.PI * t) * 16];
    p.line(Array.from({ length: 9 }, (_, j) => sag(j / 8)), 1.4, k.ink);
    for (let j = 1; j < n; j++) {
      const [x, y] = sag(j / n);
      p.shape([[x - 6, y], [x + 6, y], [x, y + 13]], j % 2 ? k.main : k.brute ? k.horn : k.gold, 1.6, k.ink, 0);
    }
  }
}

/** Lyhty varressa. */
function lantern(p: Pen, k: Kit, x: number, y: number, s = 1): void {
  rod(p, k, [x, y + 24 * s], [x, y + 6 * s], 2.4, k.wood);
  p.shape([[x - 6 * s, y - 8 * s], [x + 6 * s, y - 8 * s], [x + 7 * s, y + 6 * s], [x - 7 * s, y + 6 * s]], k.look === 'live' ? '#ffd56a' : k.gold, 2.2, k.ink, 0.2);
  p.shape([[x - 7 * s, y - 8 * s], [x, y - 15 * s], [x + 7 * s, y - 8 * s]], k.brute ? k.furDark : k.gold, 2, k.ink, 0.1);
}

/** Raakapurje raakapuineen: laidat mastosta half, ylä top, ala bottom. Sisältö (raidat, tunnus) piirretään inside-funktiossa. */
function squareSail(p: Pen, k: Kit, mast: number, top: number, bottom: number, half: number, fill: string, inside: () => void): void {
  rod(p, k, [mast - half - 4, top - 2], [mast + half + 4, top - 4], 4.2, k.brute ? k.furDark : k.wood);
  const belly = (bottom - top) * 0.1;
  const pts: Pt[] = [[mast - half, top], [mast + half, top - 2], [mast + half + belly, (top + bottom) / 2], [mast + half - 2, bottom], [mast - half - 2, bottom + 2], [mast - half - belly * 0.6, (top + bottom) / 2]];
  p.within(pts, fill, 3.2, () => {
    inside();
    if (k.look === 'live') p.shape([[mast + half * 0.45, top - 6], [mast + half + 20, top - 6], [mast + half + 20, bottom + 6], [mast + half * 0.6, bottom + 6]], 'rgba(60,40,20,.15)', 0, k.ink, 0);
  }, 0.6, k.ink);
}

/** Pystyraidat (Noble) tai vaakaraidat (Brute) purjeessa joukkueen värillä. */
function sailStripes(p: Pen, k: Kit, mast: number, top: number, bottom: number, half: number): void {
  if (k.brute) for (const f of [0.22, 0.62]) { const y = top + (bottom - top) * f; p.shape([[mast - half - 20, y], [mast + half + 20, y + 2], [mast + half + 20, y + 14], [mast - half - 20, y + 12]], k.main, 0, k.ink, 0); }
  else { const n = 5, step = (half * 2 + 12) / n; for (let i = 0; i < n; i += 2) { const a = mast - half - 6 + i * step; p.shape([[a, top - 10], [a + step, top - 10], [a + step + 2, bottom + 10], [a + 2, bottom + 10]], k.main, 0, k.ink, 0); } }
}

/** Kultainen kruunu tai Bruten kallo purjeen keskellä. */
function emblem(p: Pen, k: Kit, x: number, y: number, s: number): void {
  if (k.brute) {
    p.shape([[x - 16 * s, y - 12 * s], [x + 14 * s, y - 12 * s], [x + 18 * s, y + 3 * s], [x + 8 * s, y + 16 * s], [x - 10 * s, y + 16 * s], [x - 20 * s, y + 3 * s]], k.horn, 2.4, k.ink, 0.4);
    for (const d of [-7, 6]) p.oval(x + d * s, y + 1 * s, 4 * s, 4.6 * s, k.ink);
    p.line([[x - 6 * s, y + 11 * s], [x + 5 * s, y + 11 * s]], 1.8, k.ink);
  } else p.shape([[x - 18 * s, y + 13 * s], [x - 20 * s, y - 9 * s], [x - 9 * s, y + 2 * s], [x, y - 15 * s], [x + 9 * s, y + 2 * s], [x + 20 * s, y - 9 * s], [x + 18 * s, y + 13 * s]], k.gold, 2.4, k.ink, 0.1);
}

/** Taistelulaivan purjeessa vain yksi joukkueen värinen vyö: purjeet ovat pienet ja tykit pääosassa. */
function warBand(p: Pen, k: Kit, mast: number, top: number, bottom: number, half: number): void {
  const y = (top + bottom) / 2;
  p.shape([[mast - half - 20, y - 10], [mast + half + 20, y - 12], [mast + half + 20, y + 8], [mast - half - 20, y + 10]], k.main, 0, k.ink, 0);
}

/** Raskas kansitykki lavetilla, putki keulaan ja hieman ylös. */
function heavyGun(p: Pen, k: Kit, x: number, y: number): void {
  p.shape([[x - 20, y + 10], [x - 16, y - 6], [x + 14, y - 6], [x + 18, y + 10]], k.brute ? k.furDark : k.wood, 2.6, k.ink, 0.1);
  for (const d of [-10, 10]) p.oval(x + d, y + 10, 6, 6, k.brute ? k.steel : k.gold, 2.2);
  p.oval(x - 8, y - 8, 11, 10, iron(k), 2.6);
  cannon(p, k, x - 6, y - 9, 40, -0.22, 11);
}

/** Bruten kilpi laidalla. */
function shield(p: Pen, k: Kit, x: number, y: number, r = 12): void {
  p.oval(x, y, r, r * 0.92, k.main, 2.6); p.line([[x - r + 1, y], [x + r - 1, y]], 2.2, k.ink); p.oval(x, y, r * 0.32, r * 0.32, k.steel, 2);
}

/** Niittirivi rautalevyssä. */
function rivets(p: Pen, k: Kit, x0: number, x1: number, y: number, step = 14): void {
  for (let x = x0; x <= x1; x += step) p.oval(x, y, 2, 2, k.look === 'live' ? '#b7b2a8' : k.ink);
}

/** Liekinkieli pohjasta (x, y) ylös, korkeus h. */
function flame(p: Pen, k: Kit, x: number, y: number, h: number, lean = 0): void {
  const live = k.look === 'live';
  p.shape([[x - h * 0.32, y], [x - h * 0.3 + lean * 0.3, y - h * 0.45], [x - h * 0.08 + lean * 0.6, y - h * 0.7], [x + lean, y - h], [x + h * 0.12 + lean * 0.5, y - h * 0.62], [x + h * 0.3 + lean * 0.2, y - h * 0.4], [x + h * 0.32, y]],
    live ? FLAME[0] : k.paper, 2.2, live ? '#9a3412' : k.ink, 0.7);
  if (live) p.shape([[x - h * 0.16, y], [x - h * 0.1 + lean * 0.4, y - h * 0.4], [x + lean * 0.7, y - h * 0.62], [x + h * 0.12 + lean * 0.3, y - h * 0.3], [x + h * 0.16, y]], FLAME[1], 0, k.ink, 0.7);
}

/** Savupöllähdys. */
function smoke(p: Pen, k: Kit, x: number, y: number, s: number): void {
  const c = k.look === 'live' ? 'rgba(70,62,56,.55)' : 'rgba(60,40,20,.18)';
  for (const [dx, dy, r] of [[0, 0, 12], [10, -12, 10], [-2, -26, 9], [12, -36, 7]] as const) p.oval(x + dx * s, y + dy * s, r * s, r * s * 0.85, c, k.look === 'live' ? 0 : 1.6, k.ink);
}

// ---- Hävittäjälaiva ---- (laatikko 240 x 220, vesiraja y = 186) Pieni ja nopea: matala runko, latinalaispurje ja keulatykki.
function nobleFighter(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.fighterShip.ay, mast = 112;
  p.line([[mast + 4, 18], [216, 132]], 1.6, k.ink); p.line([[mast, 30], [30, 128]], 1.6, k.ink);
  rod(p, k, [mast, 146], [mast + 6, 22], 5, k.wood);
  pennant(p, k, mast + 6, 20, 54, k.main, 11);
  // Latinalaispurje vinossa raa'assa
  rod(p, k, [44, 136], [196, 18], 3.6, k.wood);
  const sail: Pt[] = [[50, 132], [190, 24], [182, 74], [168, 132]];
  p.within(sail, live ? '#f4ead0' : k.paper, 3.2, () => {
    p.shape([[120, 0], [240, 0], [240, 220], [150, 220]], k.main, 0, k.ink, 0);
    p.line([[60, 128], [184, 36]], 5, k.gold);
    if (live) p.shape([[150, 20], [240, 20], [240, 140], [160, 140]], 'rgba(60,40,20,.14)', 0, k.ink, 0);
  }, 0.5, k.ink);
  // Keulatykki
  cannon(p, k, 186, 138, 30, -0.12, 6.5);
  // Runko: matala ja pitkä, terävä keula
  const hull: Pt[] = [[10, 136], [44, 148], [130, 150], [196, 144], [234, 124], [222, 150], [204, 172], [184, ay], [44, ay], [22, 166]];
  p.within(hull, k.wood, 3.6, () => {
    strakes(p, k, 14, 230, [160, 174], 3);
    p.shape([[0, 150], [240, 138], [240, 154], [0, 166]], k.main, 0, k.ink, 0);
    p.line([[8, 148], [120, 154], [228, 132]], 3.6, k.gold);
    if (live) p.shape([[0, 172], [240, 164], [240, 200], [0, 200]], 'rgba(40,20,10,.22)', 0, k.ink, 0);
  }, 0.2, k.ink);
  p.oval(220, 132, 5, 5, k.gold, 2.2);
  waterline(p, k, 36, 206, ay);
}

function bruteFighter(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.fighterShip.ay, mast = 108;
  p.line([[mast, 24], [214, 136]], 1.8, k.ink); p.line([[mast, 24], [26, 132]], 1.8, k.ink);
  rod(p, k, [mast, 148], [mast + 4, 18], 6, k.furDark);
  p.shape([[mast + 1, 18], [mast + 4, 2], [mast + 9, 18]], k.horn, 2.2, k.ink, 0.1);
  rod(p, k, [40, 134], [194, 20], 4, k.furDark);
  const sail: Pt[] = [[46, 130], [188, 26], [178, 70], [184, 100], [164, 132], [120, 126]];
  p.within(sail, k.fur, 3.4, () => {
    p.shape([[90, 0], [140, 0], [130, 220], [80, 220]], k.main, 0, k.ink, 0);
    for (let i = 0; i < 3; i++) p.line([[150 + i * 8, 70], [138 + i * 8, 104]], 2.2, k.ink); // kynnenjäljet
    if (live) p.shape([[150, 20], [240, 20], [240, 140], [150, 140]], 'rgba(30,16,8,.2)', 0, k.ink, 0);
  }, 0.4, k.ink);
  cannon(p, k, 184, 140, 28, -0.1, 7);
  // Luinen puskin vesirajassa
  p.shape([[200, 170], [236, 176], [224, 184], [198, 184]], k.horn, 2.6, k.ink, 0.3);
  const hull: Pt[] = [[8, 128], [18, 146], [60, 154], [140, 154], [200, 146], [222, 124], [230, 136], [216, 168], [192, ay], [46, ay], [24, 166]];
  p.within(hull, k.wood, 3.8, () => {
    strakes(p, k, 10, 230, [164, 176], 4);
    p.line([[12, 150], [120, 158], [222, 136]], 4.4, k.leather);
    if (live) p.shape([[0, 170], [240, 164], [240, 200], [0, 200]], 'rgba(30,14,6,.28)', 0, k.ink, 0);
  }, 0.25, k.ink);
  for (const x of [56, 86, 140]) shield(p, k, x, 154 - Math.abs(x - 110) * 0.03, 11);
  p.shape([[8, 128], [2, 108], [12, 98], [22, 106], [16, 116]], k.wood, 2.8, k.ink, 0.6);
  p.shape([[214, 130], [228, 112], [240, 120], [232, 134]], k.horn, 2.4, k.ink, 0.4);
  waterline(p, k, 40, 204, ay);
}

// ---- Ilmatorjuntalaiva ---- (laatikko 280 x 250, vesiraja y = 210) Kannella taivaalle osoittavat raketit tai harppuunat, pieni purje.
/** Rakettiteline: kehikko ja kolme rakettia kulmassa ylös keulaan päin. */
function rocketRack(p: Pen, k: Kit, x: number, y: number): void {
  const live = k.look === 'live', a = -1.05, dx = Math.cos(a), dy = Math.sin(a);
  rod(p, k, [x - 18, y], [x + 22, y], 4, k.wood);
  rod(p, k, [x - 12, y], [x - 12 + dx * 46, y + dy * 46], 3.2, k.gold);
  rod(p, k, [x + 16, y], [x - 12 + dx * 46 + 4, y + dy * 46 + 10], 2.6, k.wood);
  for (let i = 0; i < 3; i++) {
    const bx = x - 16 + i * 11, by = y - 6 - i * 3, ex = bx + dx * 52, ey = by + dy * 52;
    p.line([[bx, by], [ex, ey]], 9.5, k.ink, 0); p.line([[bx, by], [ex, ey]], 6, i === 1 ? k.main : live ? '#d23b2a' : k.paper, 0);
    p.line([[bx + dx * 18, by + dy * 18], [bx + dx * 24, by + dy * 24]], 6, k.gold, 0);
    p.shape([[ex - dy * 5, ey + dx * 5], [ex + dx * 12, ey + dy * 12], [ex + dy * 5, ey - dx * 5]], k.gold, 2, k.ink, 0); // kärki
    p.line([[bx, by], [bx - dx * 10, by - dy * 10]], 1.6, k.ink); // sytytyslanka
  }
}

/** Harppuunaballista: kaari ja ylös osoittava väkäkärkinen harppuuna, jalustassa kallo. */
function skyBallista(p: Pen, k: Kit, x: number, y: number): void {
  const a = -1.15, dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
  rod(p, k, [x - 14, y], [x + 14, y], 5, k.furDark);
  rod(p, k, [x, y], [x + dx * 14, y + dy * 14], 5, k.furDark);
  const cx = x + dx * 20, cy = y + dy * 20;
  // Kaari ja jänne
  p.line([[cx + nx * 26 - dx * 6, cy + ny * 26 - dy * 6], [cx + dx * 6, cy + dy * 6], [cx - nx * 26 - dx * 6, cy - ny * 26 - dy * 6]], 5.4, k.ink);
  p.line([[cx + nx * 26 - dx * 6, cy + ny * 26 - dy * 6], [cx + dx * 6, cy + dy * 6], [cx - nx * 26 - dx * 6, cy - ny * 26 - dy * 6]], 3, k.horn);
  p.line([[cx + nx * 26 - dx * 6, cy + ny * 26 - dy * 6], [cx - dx * 8, cy - dy * 8], [cx - nx * 26 - dx * 6, cy - ny * 26 - dy * 6]], 1.4, k.ink);
  // Harppuuna
  const tx = cx + dx * 48, ty = cy + dy * 48;
  rod(p, k, [cx - dx * 10, cy - dy * 10], [tx, ty], 2.8, k.wood);
  p.shape([[tx + nx * 7, ty + ny * 7], [tx + dx * 16, ty + dy * 16], [tx - nx * 7, ty - ny * 7], [tx + dx * 4, ty + dy * 4]], k.steel, 2, k.ink, 0);
  // Kallo jalustassa
  p.shape([[x - 9, y - 2], [x + 9, y - 2], [x + 10, y + 8], [x + 4, y + 14], [x - 4, y + 14], [x - 10, y + 8]], k.horn, 2.2, k.ink, 0.4);
  for (const d of [-4, 4]) p.oval(x + d, y + 5, 2.4, 2.6, k.ink);
}

function nobleAntiAir(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.antiAirShip.ay, mast = 82;
  p.line([[mast, 34], [24, 140]], 1.6, k.ink); p.line([[mast, 34], [150, 150]], 1.6, k.ink);
  rod(p, k, [mast, 162], [mast, 28], 5.4, k.wood);
  pennant(p, k, mast, 28, 40, k.main, 10);
  squareSail(p, k, mast, 52, 116, 36, live ? '#f4ead0' : k.paper, () => { sailStripes(p, k, mast, 52, 116, 36); emblem(p, k, mast, 86, 0.62); });
  // Kaksi rakettitelinettä kannella
  rocketRack(p, k, 150, 158); rocketRack(p, k, 214, 152);
  const hull: Pt[] = [[12, 142], [50, 156], [140, 162], [220, 156], [268, 132], [262, 160], [240, 190], [216, ay], [56, ay], [30, 188], [18, 166]];
  p.within(hull, k.wood, 3.8, () => {
    strakes(p, k, 16, 262, [176, 192], 4);
    p.shape([[0, 160], [280, 148], [280, 168], [0, 180]], k.main, 0, k.ink, 0);
    p.line([[10, 158], [140, 166], [270, 144]], 4, k.gold);
    if (live) p.shape([[0, 188], [280, 180], [280, 226], [0, 226]], 'rgba(40,20,10,.22)', 0, k.ink, 0);
  }, 0.2, k.ink);
  // Ilotulitetähdet laidassa: rakettilaiva erottuu kaukaa
  for (const x of [100, 172]) { p.oval(x, 158 - (x - 100) * 0.02, 9, 9, k.gold, 2.2); p.oval(x, 158 - (x - 100) * 0.02, 3.4, 3.4, k.main); }
  rod(p, k, [262, 136], [280, 118], 3, k.wood);
  waterline(p, k, 46, 236, ay);
}

function bruteAntiAir(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.antiAirShip.ay, mast = 78;
  p.line([[mast, 30], [22, 140]], 1.8, k.ink); p.line([[mast, 30], [150, 152]], 1.8, k.ink);
  rod(p, k, [mast, 162], [mast, 24], 6.4, k.furDark);
  p.shape([[mast - 4, 24], [mast + 2, 8], [mast + 8, 24]], k.horn, 2.2, k.ink, 0.1);
  squareSail(p, k, mast, 46, 114, 38, k.fur, () => { sailStripes(p, k, mast, 46, 114, 38); });
  p.save(1.3, 152 - 152 * 1.3, 158 - 158 * 1.3, () => skyBallista(p, k, 152, 158)); p.save(1.3, 218 - 218 * 1.3, 152 - 152 * 1.3, () => skyBallista(p, k, 218, 152));
  const hull: Pt[] = [[8, 130], [18, 150], [60, 162], [150, 166], [230, 158], [262, 130], [272, 144], [254, 186], [230, ay], [56, ay], [30, 186], [16, 160]];
  p.within(hull, k.wood, 4, () => {
    strakes(p, k, 10, 270, [178, 192, 204], 5);
    p.line([[12, 160], [140, 170], [266, 140]], 4.6, k.leather);
    if (live) p.shape([[0, 186], [280, 180], [280, 226], [0, 226]], 'rgba(30,14,6,.28)', 0, k.ink, 0);
  }, 0.25, k.ink);
  for (const x of [46, 76, 112]) shield(p, k, x, 164, 12);
  p.shape([[8, 130], [0, 110], [10, 98], [22, 104], [16, 116]], k.wood, 2.8, k.ink, 0.6);
  p.shape([[254, 136], [266, 116], [280, 118], [276, 138]], k.horn, 2.4, k.ink, 0.4);
  horn(p, k, 262, 120, 1, 0.7);
  waterline(p, k, 44, 246, ay);
}

// ---- Taistelulaiva ---- (laatikko 410 x 340, vesiraja y = 290) Isoin ja raskain: kaksi mastoa, kaksi tykkiriviä ja korkeat kastellit.
function nobleBattleship(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.battleship.ay, m1 = 168, m2 = 286;
  for (const m of [m1, m2]) { p.line([[m, 30], [m - 70, 200]], 1.6, k.ink); p.line([[m, 30], [m + 70, 200]], 1.6, k.ink); }
  p.line([[m2, 30], [398, 176]], 1.8, k.ink);
  rod(p, k, [m1, 212], [m1, 22], 7, k.wood); rod(p, k, [m2, 210], [m2, 40], 6.4, k.wood);
  for (const [m, t] of [[m1, 34], [m2, 52]] as const) p.shape([[m - 13, t], [m + 13, t], [m + 10, t + 12], [m - 10, t + 12]], k.wood, 2.6, k.ink, 0.1);
  pennant(p, k, m1, 22, 46, k.main, 11); pennant(p, k, m2, 40, 36, k.gold, 9);
  // Reivatut purjeet: sotalaiva kulkee tykit edellä, ei purjeet
  squareSail(p, k, m1, 72, 150, 52, live ? '#e9dfc6' : k.paper, () => warBand(p, k, m1, 72, 150, 52));
  squareSail(p, k, m2, 86, 150, 42, live ? '#e9dfc6' : k.paper, () => warBand(p, k, m2, 86, 150, 42));
  for (const m of [m1, m2]) for (const y of [m === m1 ? 162 : 160]) p.line([[m - 40, y], [m + 40, y - 2]], 7, k.ink); // kääritty purje raa'assa
  // Korkea peräkastelli ja keulakastelli
  p.within([[14, 120], [104, 128], [104, 216], [24, 216]], k.wood, 3.6, () => {
    p.line([[10, 146], [110, 152]], 4.4, k.gold);
    for (const x of [30, 56, 80]) p.shape([[x, 186], [x, 164], [x + 14, 165], [x + 14, 187]], live ? '#ffe48c' : k.paper, 2.2, k.ink, 0.1);
  }, 0.06, k.ink);
  for (let x = 16; x <= 104; x += 11) p.line([[x, 120 + (x - 14) * 0.09], [x, 108 + (x - 14) * 0.09]], 2.2, k.ink);
  p.line([[12, 108], [106, 116]], 4.4, k.ink); p.line([[12, 108], [106, 116]], 2, k.gold);
  p.within([[318, 164], [380, 150], [384, 200], [322, 206]], k.wood, 3.4, () => p.line([[314, 176], [388, 164]], 3.6, k.gold), 0.1, k.ink);
  // Runko: kaksi tykkiriviä
  const hull: Pt[] = [[12, 196], [70, 212], [210, 218], [330, 206], [396, 166], [388, 206], [362, 254], [330, ay], [80, ay], [40, 262], [22, 230]];
  p.within(hull, k.wood, 4.4, () => {
    strakes(p, k, 16, 390, [262, 278], 4);
    p.shape([[0, 214], [410, 196], [410, 222], [0, 240]], k.main, 0, k.ink, 0);
    p.line([[10, 212], [210, 222], [400, 186]], 4.6, k.gold);
    p.line([[16, 246], [210, 254], [390, 224]], 3.4, k.gold);
    if (live) p.shape([[0, 262], [410, 252], [410, 310], [0, 310]], 'rgba(40,20,10,.22)', 0, k.ink, 0);
  }, 0.2, k.ink);
  // Panssarivyö ja kaksi tykkiriviä
  p.within([[40, 222], [370, 204], [366, 248], [44, 262]], iron(k), 2.4, () => { for (let x = 90; x < 370; x += 46) { p.line([[x, 200], [x, 266]], 1.8, k.ink); rivets(p, k, x - 40, x - 8, 250 - (x - 40) * 0.055, 10); } }, 0.1, k.ink);
  for (const x of [120, 166, 212, 258, 304]) gunPort(p, k, x, 238 - Math.max(0, x - 210) * 0.12, 1);
  for (const x of [100, 146, 192, 238, 284, 330]) gunPort(p, k, x, 272 - Math.max(0, x - 210) * 0.12, 0.85);
  heavyGun(p, k, 236, 200); heavyGun(p, k, 340, 186);
  rod(p, k, [390, 172], [410, 146], 3.6, k.wood);
  p.oval(394, 172, 7, 7, k.gold, 2.4);
  waterline(p, k, 70, 350, ay);
}

function bruteBattleship(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.battleship.ay, m1 = 160, m2 = 280;
  for (const m of [m1, m2]) { p.line([[m, 28], [m - 74, 196]], 2, k.ink); p.line([[m, 28], [m + 74, 196]], 2, k.ink); }
  rod(p, k, [m1, 214], [m1, 20], 8, k.furDark); rod(p, k, [m2, 212], [m2, 40], 7, k.furDark);
  for (const m of [m1, m2]) for (const y of [90, 150]) p.line([[m - 6, y], [m + 6, y + 2]], 3.4, k.steel);
  p.shape([[m1 - 5, 20], [m1 + 2, 0], [m1 + 9, 20]], k.horn, 2.4, k.ink, 0.1);
  squareSail(p, k, m1, 68, 150, 54, k.fur, () => { warBand(p, k, m1, 68, 150, 54); emblem(p, k, m1, 104, 0.8); });
  squareSail(p, k, m2, 84, 150, 42, k.fur, () => warBand(p, k, m2, 84, 150, 42));
  for (const m of [m1, m2]) p.line([[m - 40, 162], [m + 40, 160]], 7, k.ink);
  // Hirsilinna perässä ja piikit
  p.within([[16, 118], [100, 124], [104, 214], [22, 214]], k.furDark, 3.6, () => {
    for (const y of [140, 164, 188]) p.line([[10, y], [110, y + 4]], 2, k.ink);
    p.shape([[40, 176], [40, 156], [62, 157], [62, 177]], live ? '#ffb35a' : k.paper, 2.2, k.ink, 0.1);
  }, 0.1, k.ink);
  for (let x = 20; x <= 100; x += 16) p.shape([[x - 4, 120 + (x - 16) * 0.07], [x, 102 + (x - 16) * 0.07], [x + 4, 120 + (x - 16) * 0.07]], k.horn, 2, k.ink, 0.1);
  // Rautapanssaroitu runko
  const hull: Pt[] = [[10, 184], [24, 204], [80, 216], [210, 220], [320, 210], [372, 176], [388, 190], [368, 246], [334, ay], [80, ay], [42, 262], [22, 228]];
  p.within(hull, k.wood, 4.4, () => {
    strakes(p, k, 14, 384, [258, 274], 5);
    for (const [x0, x1] of [[40, 130], [130, 220], [220, 310], [310, 380]] as const) {
      p.shape([[x0, 212], [x1, 210], [x1, 248], [x0, 250]], iron(k), 2.4, k.ink, 0);
      rivets(p, k, x0 + 7, x1 - 4, 216); rivets(p, k, x0 + 7, x1 - 4, 244);
    }
    if (live) p.shape([[0, 256], [410, 248], [410, 310], [0, 310]], 'rgba(30,14,6,.3)', 0, k.ink, 0);
  }, 0.2, k.ink);
  for (const x of [106, 152, 198, 244, 290]) gunPort(p, k, x, 230, 1);
  for (const x of [130, 220, 310]) gunPort(p, k, x, 266, 0.8);
  p.line([[14, 206], [200, 214], [376, 188]], 5, k.leather);
  heavyGun(p, k, 226, 202); heavyGun(p, k, 330, 192);
  // Rautainen puskin ja sarvet keulassa
  p.shape([[352, 248], [408, 262], [390, 274], [350, 270]], k.steel, 2.8, k.ink, 0.2);
  p.shape([[362, 182], [384, 160], [404, 166], [400, 186], [380, 196]], k.horn, 2.8, k.ink, 0.4);
  p.oval(390, 174, 4, 4.4, k.ink);
  horn(p, k, 372, 168, 1, 1.05);
  waterline(p, k, 70, 356, ay);
}

// ---- Lippulaiva ---- (laatikko 430 x 380, vesiraja y = 326) Komentajan laiva: kolme mastoa, isoin purje, paljon viirejä ja suuri lippu.
/** Suuri lippu tangossa: kuninkaallinen kruunulippu tai Bruten sotalippu. */
function standard(p: Pen, k: Kit, x: number, y: number): void {
  const live = k.look === 'live';
  rod(p, k, [x, y + 120], [x, y - 6], 4, k.brute ? k.furDark : k.gold);
  if (k.brute) {
    p.oval(x, y - 10, 7, 7, k.horn, 2.2);
    const cloth: Pt[] = [[x, y], [x - 74, y + 6], [x - 82, y + 30], [x - 70, y + 52], [x - 54, y + 44], [x - 40, y + 58], [x - 20, y + 48], [x, y + 56]];
    p.within(cloth, k.main, 3, () => {
      p.shape([[x - 90, y + 22], [x + 4, y + 18], [x + 4, y + 30], [x - 90, y + 34]], live ? '#2a1a10' : k.ink, 0, k.ink, 0);
    }, 0.4, k.ink);
    emblem(p, k, x - 40, y + 26, 0.75);
    horn(p, k, x - 56, y + 14, -1, 0.7); horn(p, k, x - 24, y + 14, 1, 0.7);
  } else {
    p.shape([[x - 8, y - 6], [x, y - 20], [x + 8, y - 6]], k.gold, 2, k.ink, 0.1);
    const cloth: Pt[] = [[x, y], [x - 40, y + 6], [x - 84, y], [x - 78, y + 26], [x - 86, y + 54], [x - 42, y + 50], [x, y + 56]];
    p.within(cloth, k.main, 3, () => {
      p.line([[x - 90, y + 4], [x + 4, y + 2]], 4, k.gold); p.line([[x - 90, y + 52], [x + 4, y + 52]], 4, k.gold);
    }, 0.4, k.ink);
    emblem(p, k, x - 42, y + 28, 0.9);
  }
}

function nobleFlagship(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.flagship.ay, masts = [128, 226, 318] as const, tops = [62, 14, 52] as const;
  p.line([[masts[1], 14], [420, 210]], 1.8, k.ink); p.line([[masts[0], 62], [20, 190]], 1.6, k.ink);
  for (const [i, m] of masts.entries()) { p.line([[m, tops[i] + 10], [m - 60, 236]], 1.4, k.ink); p.line([[m, tops[i] + 10], [m + 60, 236]], 1.4, k.ink); }
  for (const [i, m] of masts.entries()) rod(p, k, [m, 246], [m, tops[i]], i === 1 ? 8 : 6, k.wood);
  for (const [i, m] of masts.entries()) p.shape([[m - 13, tops[i] + 14], [m + 13, tops[i] + 14], [m + 10, tops[i] + 26], [m - 10, tops[i] + 26]], k.gold, 2.4, k.ink, 0.1);
  // Viirit jokaisessa mastossa
  pennant(p, k, masts[0], tops[0], 44, k.gold, 10); pennant(p, k, masts[1], tops[1], 70, k.main, 14); pennant(p, k, masts[2], tops[2], 44, k.gold, 10);
  const paper = live ? '#f6ecd2' : k.paper;
  squareSail(p, k, masts[0], 92, 196, 42, paper, () => sailStripes(p, k, masts[0], 92, 196, 42));
  squareSail(p, k, masts[1], 46, 214, 66, paper, () => { sailStripes(p, k, masts[1], 46, 214, 66); emblem(p, k, masts[1], 128, 1.25); });
  squareSail(p, k, masts[2], 84, 198, 44, paper, () => sailStripes(p, k, masts[2], 84, 198, 44));
  // Kultainen peräkastelli, ikkunat ja kolme lyhtyä
  p.within([[10, 130], [96, 140], [98, 256], [20, 256]], k.wood, 3.6, () => {
    p.shape([[0, 150], [110, 158], [110, 174], [0, 166]], k.main, 0, k.ink, 0);
    p.line([[6, 150], [104, 160]], 4, k.gold); p.line([[6, 176], [104, 182]], 4, k.gold);
    for (const x of [24, 46, 68]) p.shape([[x, 222], [x, 196], [x + 14, 197], [x + 14, 223]], live ? '#ffe48c' : k.paper, 2.2, k.ink, 0.1);
  }, 0.06, k.ink);
  for (let x = 12; x <= 96; x += 10) p.line([[x, 132 + (x - 10) * 0.1], [x, 120 + (x - 10) * 0.1]], 2.2, k.ink);
  p.line([[8, 120], [98, 130]], 4.6, k.ink); p.line([[8, 120], [98, 130]], 2.2, k.gold);
  for (const x of [14, 54]) lantern(p, k, x, 98 + x * 0.1, 1);
  standard(p, k, 100, 22);
  bunting(p, k, [[masts[0], tops[0] + 4], [masts[1], tops[1] + 4], [masts[2], tops[2] + 4], [420, 196]]);
  // Runko: kultaraidat, yksi tykkirivi ja vaakunakilvet
  const hull: Pt[] = [[12, 236], [70, 252], [220, 258], [340, 248], [412, 206], [404, 250], [378, 296], [344, ay], [80, ay], [40, 298], [22, 266]];
  p.within(hull, k.wood, 4.4, () => {
    strakes(p, k, 16, 404, [296, 312], 4);
    p.shape([[0, 254], [430, 234], [430, 262], [0, 282]], k.main, 0, k.ink, 0);
    p.line([[10, 252], [220, 262], [414, 226]], 5, k.gold);
    p.line([[14, 284], [220, 292], [400, 262]], 3.6, k.gold);
    if (live) p.shape([[0, 298], [430, 290], [430, 350], [0, 350]], 'rgba(40,20,10,.2)', 0, k.ink, 0);
  }, 0.2, k.ink);
  for (const x of [126, 186, 246, 306]) gunPort(p, k, x, 272 - Math.max(0, x - 220) * 0.12, 0.9);
  for (const x of [156, 216, 276]) {
    const y = 250 - Math.max(0, x - 220) * 0.1;
    p.within([[x - 11, y - 9], [x + 11, y - 9], [x + 10, y + 4], [x, y + 12], [x - 10, y + 4]], k.main, 2.4, () => {
      p.line([[x, y - 9], [x, y + 12]], 2.6, k.gold); p.line([[x - 11, y - 1], [x + 11, y - 1]], 2.6, k.gold);
    }, 0.2, k.ink);
  }
  // Keulapuu ja kultainen keulakuva
  rod(p, k, [404, 212], [430, 186], 3.6, k.wood);
  p.shape([[396, 214], [410, 200], [422, 206], [416, 222], [404, 228]], k.gold, 2.6, k.ink, 0.5);
  waterline(p, k, 70, 370, ay);
}

function bruteFlagship(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.flagship.ay, masts = [128, 226, 318] as const, tops = [62, 12, 52] as const;
  for (const [i, m] of masts.entries()) { p.line([[m, tops[i] + 8], [m - 64, 232]], 2, k.ink); p.line([[m, tops[i] + 8], [m + 64, 232]], 2, k.ink); }
  for (const [i, m] of masts.entries()) rod(p, k, [m, 246], [m, tops[i]], i === 1 ? 9 : 7, k.furDark);
  for (const [i, m] of masts.entries()) { p.shape([[m - 5, tops[i]], [m + 2, tops[i] - 18], [m + 9, tops[i]]], k.horn, 2.4, k.ink, 0.1); for (const y of [tops[i] + 60, tops[i] + 120]) p.line([[m - 7, y], [m + 7, y + 2]], 3.4, k.steel); }
  pennant(p, k, masts[0], tops[0] + 6, 42, k.main, 10); pennant(p, k, masts[1], tops[1] + 6, 66, k.main, 14); pennant(p, k, masts[2], tops[2] + 6, 42, k.main, 10);
  squareSail(p, k, masts[0], 92, 196, 42, k.fur, () => sailStripes(p, k, masts[0], 92, 196, 42));
  squareSail(p, k, masts[1], 44, 214, 68, k.fur, () => { sailStripes(p, k, masts[1], 44, 214, 68); emblem(p, k, masts[1], 130, 1.4); horn(p, k, masts[1] - 28, 112, -1, 1.1); horn(p, k, masts[1] + 26, 112, 1, 1.1); });
  squareSail(p, k, masts[2], 82, 198, 44, k.fur, () => sailStripes(p, k, masts[2], 82, 198, 44));
  // Hirsilinna, soihdut ja sotalippu
  p.within([[12, 128], [98, 136], [100, 256], [20, 256]], k.furDark, 3.6, () => {
    for (const y of [152, 178, 204, 230]) p.line([[8, y], [106, y + 4]], 2, k.ink);
    p.shape([[34, 216], [34, 194], [60, 195], [60, 217]], live ? '#ffb35a' : k.paper, 2.2, k.ink, 0.1);
  }, 0.1, k.ink);
  for (let x = 16; x <= 96; x += 16) p.shape([[x - 4, 130 + (x - 12) * 0.08], [x, 110 + (x - 12) * 0.08], [x + 4, 130 + (x - 12) * 0.08]], k.horn, 2, k.ink, 0.1);
  for (const x of [20, 60]) { rod(p, k, [x, 128], [x, 96], 3, k.furDark); flame(p, k, x, 98, 22); }
  standard(p, k, 100, 18);
  bunting(p, k, [[masts[0], tops[0] + 4], [masts[1], tops[1] + 4], [masts[2], tops[2] + 4], [420, 196]]);
  const hull: Pt[] = [[10, 224], [24, 244], [80, 256], [220, 260], [340, 250], [394, 214], [410, 228], [388, 286], [350, ay], [80, ay], [42, 300], [22, 266]];
  p.within(hull, k.wood, 4.4, () => {
    strakes(p, k, 14, 404, [294, 310], 5);
    p.line([[14, 250], [200, 262], [400, 228]], 5.4, k.leather);
    p.line([[16, 280], [210, 290], [394, 260]], 3.4, k.leather);
    if (live) p.shape([[0, 292], [430, 286], [430, 350], [0, 350]], 'rgba(30,14,6,.28)', 0, k.ink, 0);
  }, 0.2, k.ink);
  for (const x of [130, 190, 250, 310]) gunPort(p, k, x, 274 - Math.max(0, x - 220) * 0.1, 0.9);
  for (const x of [62, 100, 156, 216, 276, 336]) shield(p, k, x, 254 - Math.max(0, x - 220) * 0.08, 13);
  // Keulan villisianpää sarvineen ja rautapuskin
  p.shape([[370, 286], [426, 300], [410, 312], [368, 306]], k.steel, 2.8, k.ink, 0.2);
  p.shape([[380, 220], [398, 194], [424, 188], [430, 206], [420, 222], [400, 230]], k.horn, 3, k.ink, 0.45);
  p.oval(412, 202, 4.4, 4.8, k.ink);
  horn(p, k, 396, 196, 1, 1.15);
  p.shape([[420, 222], [430, 234], [430, 216]], k.horn, 2.2, k.ink, 0.4);
  waterline(p, k, 70, 376, ay);
}

// ---- Tulilaiva (Brute) ---- (laatikko 212 x 210, vesiraja y = 178) Vanha paikattu runko täynnä tervatynnyreitä ja risuja, soihtu keulassa.
function fireShip(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.fireShip.ay, mast = 86;
  if (live) { smoke(p, k, 70, 74, 1.1); smoke(p, k, 128, 82, 0.8); }
  // Lyhyt masto ja repaleinen purje
  rod(p, k, [mast, 140], [mast, 40], 5, k.furDark);
  const sail: Pt[] = [[mast - 34, 52], [mast + 32, 50], [mast + 36, 80], [mast + 26, 96], [mast + 12, 88], [mast - 4, 100], [mast - 22, 90], [mast - 36, 98]];
  p.within(sail, k.fur, 3, () => {
    p.shape([[mast - 50, 62], [mast + 50, 64], [mast + 50, 76], [mast - 50, 74]], k.main, 0, k.ink, 0);
    p.oval(mast + 14, 84, 6, 5, live ? 'rgba(30,20,10,.55)' : k.paper, 1.6); // palanut reikä
  }, 0.4, k.ink);
  rod(p, k, [mast - 38, 52], [mast + 36, 50], 3.6, k.furDark);
  // Risukimput ja tervatynnyrit kannella
  for (const [x, y] of [[32, 132], [140, 130]] as const) {
    for (let i = -3; i <= 3; i++) p.line([[x - 22, y + i * 3], [x + 22, y + i * 3 - 6]], 2.2, live ? '#8a6a3c' : k.ink);
    p.line([[x - 4, y - 12], [x - 2, y + 12]], 3.4, k.leather);
  }
  for (const [x, y, s] of [[66, 130, 1], [110, 128, 1.1], [88, 118, 0.85]] as const) {
    p.within([[x - 14 * s, y - 16 * s], [x + 14 * s, y - 16 * s], [x + 16 * s, y], [x + 14 * s, y + 16 * s], [x - 14 * s, y + 16 * s], [x - 16 * s, y]], tar(k), 2.6, () => {
      for (const d of [-8, 8]) p.line([[x - 20 * s, y + d * s], [x + 20 * s, y + d * s]], 3, k.steel);
    }, 0.6, k.ink);
    p.oval(x, y - 16 * s, 12 * s, 3.4 * s, tar(k), 2, k.ink);
  }
  if (live) for (const [x, y, h, l] of [[40, 124, 26, -4], [110, 112, 30, 3], [148, 122, 20, -2]] as const) flame(p, k, x, y, h, l);
  else for (const [x, y] of [[40, 124], [110, 112]] as const) flame(p, k, x, y, 22);
  // Paikattu runko ja tervavanat
  const hull: Pt[] = [[8, 120], [16, 140], [60, 148], [140, 148], [182, 138], [196, 116], [204, 130], [190, 160], [170, ay], [40, ay], [20, 160]];
  p.within(hull, k.wood, 3.8, () => {
    strakes(p, k, 10, 200, [156, 168], 4);
    p.shape([[52, 146], [82, 146], [80, 170], [54, 172]], k.furDark, 2, k.ink, 0.1); // paikka
    for (const x of [100, 132, 160]) p.line([[x, 144], [x - 2, 162], [x + 1, 176]], 4, tar(k));
    if (live) p.shape([[0, 162], [212, 156], [212, 200], [0, 200]], 'rgba(30,14,6,.3)', 0, k.ink, 0);
  }, 0.3, k.ink);
  p.shape([[8, 120], [0, 102], [10, 92], [20, 100], [14, 110]], k.wood, 2.6, k.ink, 0.6);
  // Soihtu keulassa
  rod(p, k, [186, 140], [204, 84], 3.4, k.wood);
  p.shape([[198, 92], [210, 88], [210, 98], [200, 100]], k.leather, 2, k.ink, 0.2);
  flame(p, k, 205, 90, 30, 2);
  waterline(p, k, 34, 186, ay);
}

// ---- Sukellusvene (Noble) ---- (laatikko 252 x 150, vesiraja y = 116) Matala niitattu messinkirunko, torni, periskooppi ja potkuri.
function submarine(p: Pen, k: Kit): void {
  const live = k.look === 'live', ay = SHIP_BOX.submarine.ay;
  const brass = k.gold, plate = live ? (k.unitLook === 'own' ? '#5f7c8c' : '#6e5f58') : k.paper;
  // Periskooppi ja torni
  periscope(p, k, 150, 46, 8);
  p.within([[110, 90], [116, 52], [134, 42], [164, 42], [176, 54], [178, 90]], plate, 3.2, () => {
    p.line([[108, 60], [180, 60]], 3.6, brass);
    p.shape([[100, 66], [190, 66], [190, 76], [100, 76]], k.main, 0, k.ink, 0);
    rivets(p, k, 120, 172, 84, 10);
  }, 0.4, k.ink);
  p.oval(146, 70, 7, 7, brass, 2.4); p.oval(146, 70, 3.6, 3.6, live ? '#9ad8ff' : k.paper, 1.4);
  pennant(p, k, 134, 26, 28, k.main, 8); rod(p, k, [134, 44], [134, 24], 2, k.wood);
  // Sikarirunko: puolet vedenpinnan alla
  const hull: Pt[] = [[14, 104], [30, 92], [80, 84], [180, 84], [226, 92], [246, 104], [236, 118], [200, 126], [60, 126], [24, 118]];
  p.within(hull, plate, 3.6, () => {
    for (const x of [62, 104, 196]) p.line([[x, 80], [x - 2, 130]], 2, k.ink);
    p.line([[12, 96], [120, 90], [250, 98]], 3, brass);
    rivets(p, k, 30, 230, 104, 12);
    p.shape([[0, 112], [252, 108], [252, 140], [0, 140]], live ? 'rgba(20,50,70,.35)' : 'rgba(60,40,20,.08)', 0, k.ink, 0);
  }, 0.5, k.ink);
  // Keulan ja perän evät, potkuri
  p.shape([[218, 96], [240, 86], [236, 98]], brass, 2, k.ink, 0.2);
  p.shape([[30, 96], [14, 84], [20, 100]], brass, 2, k.ink, 0.2);
  rod(p, k, [16, 108], [4, 108], 2.6, k.steel);
  p.oval(4, 102, 3, 7, brass, 2, k.ink, 0.3); p.oval(4, 114, 3, 7, brass, 2, k.ink, -0.3);
  waterline(p, k, 26, 230, ay);
}

/** Periskooppi: putki pohjasta (x, y) ylös kohtaan top ja keulaan päin kääntyvä pää linsseineen. */
function periscope(p: Pen, k: Kit, x: number, y: number, top: number): void {
  const live = k.look === 'live', steel = live ? '#8f9aa0' : k.steel;
  p.line([[x, y], [x, top]], 7.4, k.ink, 0); p.line([[x, y], [x, top]], 3.6, steel, 0);
  p.line([[x - 2, top], [x + 13, top]], 8.4, k.ink, 0); p.line([[x - 2, top], [x + 13, top]], 4.6, steel, 0);
  p.line([[x, top + 10], [x, top + 14]], 5, k.gold, 0);
  p.oval(x + 15, top, 2.6, 3.6, live ? '#9ad8ff' : k.paper, 1.6);
}

/** Sukelluksissa oleva oma sukellusvene: tumma läpikuultava varjo pinnan alla, pinnalla vain periskooppi ja sen vana. */
function submarineDived(c: Ctx, look: UnitLook): void { // 252 x 110, periskooppi kohdassa 150, 58
  const k = kit(look, 'noble'), p = new Pen(c, 377, k.ink, 0.6), live = look === 'own' || look === 'enemy';
  c.save();
  c.globalAlpha = live ? 0.6 : 0.4;
  const hull: Pt[] = [[12, 72], [30, 62], [90, 58], [180, 58], [226, 63], [248, 72], [228, 82], [180, 87], [70, 87], [28, 82]];
  const deep = live ? '#14374c' : 'rgba(60,40,20,.5)';
  p.shape(hull, deep, 0, k.ink, 0.6);
  p.shape([[118, 60], [126, 44], [164, 44], [172, 60]], deep, 0, k.ink, 0.6);
  p.shape([[226, 66], [242, 58], [240, 70]], deep, 0, k.ink, 0.2); p.shape([[30, 66], [14, 58], [18, 70]], deep, 0, k.ink, 0.2);
  c.globalAlpha = live ? 0.35 : 0.3; // valo kimaltaa selässä
  p.line([[40, 64], [120, 60], [210, 63]], 4, live ? '#9fd4e8' : k.paper);
  c.globalAlpha = live ? 0.55 : 0.5;
  p.shape(hull, null, 2.2, live ? '#0e2433' : k.ink, 0.6);
  p.line([[118, 60], [126, 44], [164, 44], [172, 60]], 2, live ? '#0e2433' : k.ink);
  c.restore();
  // Pinnan väreily rungon yllä
  const foam = live ? 'rgba(255,255,255,.7)' : k.ink;
  for (const [x0, x1, y] of [[30, 110, 50], [176, 232, 54], [60, 200, 94]] as const) {
    p.line(Array.from({ length: 7 }, (_, i): Pt => [x0 + ((x1 - x0) * i) / 6, y + (i % 2 ? -2 : 2)]), 2, foam);
  }
  // Periskooppi ja sen vana
  periscope(p, k, 150, 58, 18);
  p.oval(150, 60, 14, 4.5, null, 2.4, foam);
  for (const s of [-1, 1]) p.line([[142, 60], [118, 60 + s * 9], [96, 60 + s * 15]], 2.2, foam);
}

// ---- Miinalaiva ---- (laatikko 276 x 232, vesiraja y = 192) Aseeton: rivi sarvimiinoja kannella ja ramppi, jota pitkin ne vierivät perästä veteen.
/** Sarvimiina: musta rautapallo, jonka pinnassa on sytytinsarvia ja joukkueen värinen vyö. */
function seaMine(p: Pen, k: Kit, x: number, y: number, r: number): void {
  for (const a of [-2.95, -2.2, -1.45, -0.7, 0.05]) {
    const c = Math.cos(a), s = Math.sin(a);
    p.line([[x + c * r * 0.8, y + s * r * 0.8], [x + c * r * 1.36, y + s * r * 1.36]], r * 0.2 + 4, k.ink, 0);
    p.line([[x + c * r * 0.8, y + s * r * 0.8], [x + c * r * 1.33, y + s * r * 1.33]], r * 0.2, k.steel, 0);
  }
  p.within(Array.from({ length: 10 }, (_, i): Pt => [x + Math.cos(i * 0.6283) * r, y + Math.sin(i * 0.6283) * r]), iron(k), 3, () => {
    p.line([[x - r * 1.2, y + r * 0.1], [x, y + r * 0.34], [x + r * 1.2, y + r * 0.1]], r * 0.42, k.main);
    if (k.look === 'live') p.oval(x - r * 0.35, y - r * 0.42, r * 0.26, r * 0.18, 'rgba(255,255,255,.75)');
  }, 1, k.ink);
}
function minelayer(p: Pen, k: Kit): void {
  const live = k.look === 'live', B = k.brute, ay = SHIP_BOX.minelayer.ay, mast = 190, spar = B ? k.furDark : k.wood;
  p.line([[mast, 30], [258, 136]], 1.8, k.ink); p.line([[mast, 30], [112, 144]], 1.8, k.ink);
  rod(p, k, [mast, 156], [mast, 24], 5.6, spar);
  if (B) p.shape([[mast - 4, 24], [mast + 2, 8], [mast + 8, 24]], k.horn, 2.2, k.ink, 0.1);
  pennant(p, k, mast, B ? 28 : 24, 44, k.main, 11);
  squareSail(p, k, mast, 50, 112, 36, B ? k.fur : live ? '#f4ead0' : k.paper, () => {
    sailStripes(p, k, mast, 50, 112, 36);
    // Tunnuksena sarvimiina
    for (let i = 0; i < 8; i++) { const a = i * 0.785; p.line([[mast + Math.cos(a) * 9, 82 + Math.sin(a) * 9], [mast + Math.cos(a) * 19, 82 + Math.sin(a) * 19]], 4, k.ink, 0); }
    p.oval(mast, 82, 12, 12, k.ink, 0); p.oval(mast - 4, 78, 3, 2.4, B ? k.horn : k.paper);
  });
  // Nostopuomi ja ketjussa roikkuva miina
  rod(p, k, [140, 152], [108, 78], 4.4, spar); p.line([[108, 78], [mast - 2, 58]], 1.8, k.ink);
  p.line([[108, 78], [108, 92]], 2.6, k.ink); seaMine(p, k, 108, 106, 12);
  // Kannen miinat kaiteen takana
  for (const x of [74, 136, 164]) seaMine(p, k, x, 139, 12.5);
  const hull: Pt[] = B ? [[34, 146], [70, 154], [150, 158], [222, 150], [252, 124], [264, 138], [246, 172], [222, ay], [62, ay], [40, 174]]
    : [[34, 146], [70, 154], [150, 158], [222, 150], [266, 128], [256, 154], [236, 176], [214, ay], [62, ay], [40, 174]];
  p.within(hull, k.wood, 3.8, () => {
    strakes(p, k, 30, 258, [172, 184], 3);
    if (B) p.line([[34, 154], [150, 162], [256, 138]], 5, k.leather);
    else { p.shape([[0, 154], [280, 142], [280, 160], [0, 172]], k.main, 0, k.ink, 0); p.line([[30, 152], [150, 162], [264, 138]], 4, k.gold); }
    if (live) p.shape([[0, 178], [280, 172], [280, 210], [0, 210]], 'rgba(40,20,10,.24)', 0, k.ink, 0);
  }, 0.2, k.ink);
  if (B) { for (const x of [112, 146, 180]) shield(p, k, x, 161, 11); p.shape([[240, 128], [252, 108], [270, 110], [266, 130], [254, 138]], k.horn, 2.6, k.ink, 0.4); p.oval(258, 119, 3, 3.4, k.ink); horn(p, k, 246, 112, -1, 0.62); }
  else { rod(p, k, [256, 134], [274, 116], 3, k.wood); p.oval(258, 133, 5.4, 5.4, k.gold, 2.4); }
  // Perän ramppi: kiskot veteen, ja niillä vierii kaksi miinaa
  for (const x of [26, 48]) p.line([[x, 160 + (48 - x) * 0.5], [x + 14, 182]], 4.4, k.ink);
  p.shape([[74, 138], [80, 146], [12, 186], [4, 180]], spar, 3.2, k.ink, 0);
  p.line([[72, 141], [8, 180]], 2, B ? k.horn : k.gold, 0);
  seaMine(p, k, 48, 142, 12.5); seaMine(p, k, 23, 158, 12.5);
  waterline(p, k, 46, 232, ay);
  if (live) p.line([[6, 190], [14, 185], [22, 190], [30, 185], [38, 190]], 4, FOAM);
}

// ---- Tiedustelulaiva ---- (laatikko 208 x 210, vesiraja y = 178) Aseeton ja siro: korkea masto, jonka korissa tähystäjä katsoo kaukoputkeen.
/** Tähystäjä märssykorissa kohdassa (x, y) = korin yläreuna. */
function lookout(p: Pen, k: Kit, x: number, y: number): void {
  head(p, k, x, y - 9, 0.6); if (k.brute) beard(p, k, x + 4, y - 4, 0.4); helmet(p, k, x, y - 10, 0.6);
  rod(p, k, [x + 9, y - 9], [x + 24, y - 13], 4, k.brute ? k.horn : k.gold); rod(p, k, [x + 23, y - 12.6], [x + 36, y - 16], 6, k.brute ? k.leather : k.main);
  p.oval(x + 37, y - 16.2, 2.6, 4.8, k.look === 'live' ? '#bfe3ee' : k.paper, 2);
  p.shape([[x - 16, y - 2], [x + 16, y - 2], [x + 12, y + 14], [x - 12, y + 14]], k.brute ? k.furDark : k.wood, 2.8, k.ink, 0.1);
  p.line([[x - 16, y - 1], [x + 16, y - 1]], 4, k.brute ? k.leather : k.gold);
}
function scoutShip(p: Pen, k: Kit): void {
  const live = k.look === 'live', B = k.brute, ay = SHIP_BOX.scoutShip.ay, mast = 96, spar = B ? k.furDark : k.wood;
  p.line([[mast, 44], [192, 124]], 1.8, k.ink); p.line([[mast, 44], [20, 128]], 1.8, k.ink);
  rod(p, k, [mast, 150], [mast, 40], 5.4, spar);
  // Vino latinalaispurje: Noblella raidat, Brutella paikattu nahka
  const sail: Pt[] = [[mast + 6, 62], [mast + 84, 124], [mast + 52, 136], [mast + 4, 138]];
  p.within(sail, B ? k.fur : live ? '#f4ead0' : k.paper, 3.2, () => {
    if (B) { p.shape([[80, 98], [200, 100], [200, 116], [80, 114]], k.main, 0, k.ink, 0); p.shape([[108, 118], [126, 118], [126, 132], [110, 132]], k.furDark, 2, k.ink, 0.1); }
    else for (const x of [mast + 4, mast + 40]) p.shape([[x, 50], [x + 17, 50], [x + 19, 150], [x + 2, 150]], k.main, 0, k.ink, 0);
    if (live) p.shape([[mast, 128], [200, 118], [200, 150], [mast, 150]], 'rgba(60,40,20,.16)', 0, k.ink, 0);
  }, 0.35, k.ink);
  p.within([[mast - 6, 74], [mast - 8, 136], [mast - 62, 138], [mast - 44, 112]], B ? k.fur : k.main, 3, () => {
    if (!B) p.line([[mast - 66, 130], [mast, 122]], 4, k.gold);
  }, 0.35, k.ink);
  lookout(p, k, mast, 42);
  // Matala, terävä runko
  const hull: Pt[] = B ? [[10, 116], [20, 138], [48, 150], [110, 153], [164, 146], [190, 122], [196, 138], [178, 164], [160, ay], [46, ay], [24, 162]]
    : [[14, 134], [48, 148], [110, 152], [164, 144], [202, 122], [192, 146], [172, 166], [154, ay], [48, ay], [24, 160]];
  p.within(hull, k.wood, 3.8, () => {
    strakes(p, k, 14, 194, [162, 171], 3);
    if (B) p.line([[14, 146], [110, 157], [190, 136]], 4.6, k.leather);
    else { p.shape([[0, 144], [208, 134], [208, 149], [0, 160]], k.main, 0, k.ink, 0); p.line([[12, 142], [110, 155], [200, 132]], 3.6, k.gold); }
    if (live) p.shape([[0, 168], [208, 162], [208, 200], [0, 200]], 'rgba(40,20,10,.24)', 0, k.ink, 0);
  }, 0.2, k.ink);
  if (B) {
    for (const x of [58, 90, 122]) shield(p, k, x, 155, 9.5);
    p.shape([[178, 124], [190, 104], [206, 106], [203, 124], [191, 132]], k.horn, 2.6, k.ink, 0.4); p.oval(195, 115, 2.8, 3.2, k.ink); horn(p, k, 184, 108, -1, 0.55);
    p.shape([[10, 116], [4, 100], [14, 92], [22, 100], [16, 106]], k.wood, 2.8, k.ink, 0.6);
  } else { lantern(p, k, 24, 114, 0.8); p.oval(196, 127, 5, 5, k.gold, 2.4); }
  waterline(p, k, 34, 174, ay);
}

const SHIP_DRAW: Record<ShipArt, [(p: Pen, k: Kit, load: number) => void, (p: Pen, k: Kit, load: number) => void]> = {
  transportShip: [nobleTransport, bruteTransport],
  fighterShip: [nobleFighter, bruteFighter],
  antiAirShip: [nobleAntiAir, bruteAntiAir],
  battleship: [nobleBattleship, bruteBattleship],
  flagship: [nobleFlagship, bruteFlagship],
  fireShip: [fireShip, fireShip],
  submarine: [submarine, submarine],
  minelayer: [minelayer, minelayer],
  scoutShip: [scoutShip, scoutShip],
};

/** Sukelluksissa oleva sukellusvene omistajalle ja liittolaiselle (vihollinen ei näe sitä lainkaan). */
export const DIVED_BOX = { w: 252, h: 110, ax: 130, ay: 76, tiles: 2.6 };
export function drawSubmarineDived(c: Ctx, look: UnitLook = 'own'): void { c.save(); c.translate(0, 4); submarineDived(c, look); c.restore(); }

/** Laiva. load = kyydissä olevien taso 0..CREW_LEVELS. */
export function drawShip(c: Ctx, kind: ShipArt, faction: Faction, look: UnitLook, load = 0): void {
  const k = kit(look, faction), draw = SHIP_DRAW[kind][k.brute ? 1 : 0];
  haloed(c, look, (f) => { f.translate(4, 5); draw(new Pen(f, 360, k.ink, 0.7), k, load); }, 0.94);
}

/** Soutava lähetti tai scout. stroke = airojen asento, pupil = velhon oppilas kyydissä. */
export function drawRowboat(c: Ctx, who: Rower, faction: Faction, look: UnitLook, stroke: 0 | 1, pupil = false): void {
  const k = kit(look, faction);
  haloed(c, look, (f) => { f.translate(4, 4); rowboat(new Pen(f, who === 'scout' ? 371 : 372, k.ink, 0.6), k, who, stroke, pupil); }, 0.94);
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
