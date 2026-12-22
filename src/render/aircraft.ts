// Ilmajoukkojen piirrokset: hävittäjä, pommittaja ja ilmakuljetus kummallekin factionille. Vain art.ts käyttää näitä.
// Noblella kullatut siipikoneet ja sininen ilmalaiva, Brutella nahkasiivet, hirsirungot ja paikattu nahkapallo.
import type { Faction, UnitKind } from '../sim/types';
import { haloed, head, type UnitLook } from './drawings';
import { Pen, type Ctx, type Pt } from './pen';
import { arm, beard, fur, hand, helmet, kit, rod, type Kit } from './troops';

export type Aircraft = 'fighter' | 'bomber' | 'airTransport' | 'scoutPlane';

/** Siiven iskun asennot, iskun kesto ja alaspäin iskun osuus kierroksesta. Isku alas on nopea, nousu verkkainen. */
export const FLAPS = 12;
const FLAP_MS: Partial<Record<UnitKind, number>> = { fighter: 1000, bomber: 1500, pigeon: 460, griffinRider: 1250 };
const DOWN = 0.4;
/** Siipi kääntyy rungon pituusakselin ympäri: 0 = ylhäällä kuten piirroksessa, WING_DOWN = alhaalla rungon alla. */
const WING_DOWN = 2.5, SPAN = 82, TIP_LAG = 0.12;
/** Siivillään räpyttävät lajit. */
export type Flapper = 'fighter' | 'bomber' | 'pigeon' | 'griffinRider';
/** Räpyttääkö lentävä siivillään: sulkasiipinen hävittäjä, nahkasiipiset hävittäjä ja pommittaja, kyyhky ja griippi. */
export const flaps = (kind: UnitKind, faction: Faction): kind is Flapper => kind === 'fighter' || kind === 'pigeon' || kind === 'griffinRider' || (kind === 'bomber' && faction === 'brute');
/** Siiven asento 0 (ylhäällä) .. 1 (alhaalla) kierroksen kohdassa t. */
function stroke(t: number): number {
  const u = ((t % 1) + 1) % 1, ease = (v: number): number => (1 - Math.cos(Math.PI * v)) / 2;
  return u < DOWN ? ease(u / DOWN) : 1 - ease((u - DOWN) / (1 - DOWN));
}
/** Kierroksen kohta 0..1 hetkellä ms. Jokaisella koneella oma vaihe, ettei parvi räpyttele tahdissa. */
export const flapPhase = (kind: UnitKind, ms: number, offset: number): number => (ms / (FLAP_MS[kind] ?? 1000) + offset) % 1;
/** Piirrettävä asento kierroksen kohdasta. */
export const flapFrame = (phase: number): number => Math.floor(phase * FLAPS) % FLAPS;
/** Rungon nousu 0..1: alaspäin isku kantaa, joten runko on ylimmillään iskun lopussa. */
export const flapLift = (phase: number): number => stroke(phase - 0.1);

/** Siiven pisteet juuresta (x, y). Isku painaa siiven rungon alle; kärki tulee perässä, joten siipi taipuu. */
function wingAt(x: number, y: number, s: number, phase: number | null): (a: number, b: number) => Pt {
  if (phase === null) return (a, b) => [x + a * s, y + b * s];
  return (a, b) => {
    const u = Math.min(1, Math.max(0, -b / SPAN));
    return [x + a * s, y + b * Math.cos(WING_DOWN * stroke(phase - TIP_LAG * u * u)) * s];
  };
}
/** Siivellä on oma kynänsä, ettei sen muoto muuta muun koneen huojuntaa asennosta toiseen. */
const wingPen = (p: Pen, seed: number): Pen => new Pen(p.c, seed, p.ink, p.wobble);

/** Sulkasiipi, joka nousee juuresta (x, y) taakse ylös. phase = iskun kohta, null = paikallaan. */
export function featherWing(p0: Pen, k: Kit, x: number, y: number, s: number, fill: string, phase: number | null, seed: number): void {
  const p = wingPen(p0, seed), at = wingAt(x, y, s, phase);
  const edge = [at(0, 0), at(-4, -34), at(-22, -62), at(-52, -80), at(-70, -82)];
  const notch = [[-64, -70], [-60, -54], [-54, -38], [-42, -22], [-26, -8]] as const;
  const notches = notch.map(([a, b]) => at(a, b));
  const tips = [at(-74, -62), at(-70, -44), at(-60, -26), at(-44, -8)];
  const pts: Pt[] = [...edge];
  for (let i = 0; i < notches.length; i++) { pts.push(notches[i]); if (tips[i]) pts.push(tips[i]); }
  pts.push(at(-22, 4));
  p.within(pts, fill, 3.4, () => {
    for (const [a, b] of notch) p.line([at(a, b), at(a + 22, b - 10)], 2, k.ink);
    if (k.look === 'live') p.line([at(-10, -30), at(-28, -56), at(-50, -70)], 6 * s, 'rgba(255,255,255,.4)');
  }, 0.5, k.ink);
  p.line(edge.slice(0, 4), 8 * s, k.ink); p.line(edge.slice(0, 4), 4 * s, k.gold);
}

/** Lepakon nahkasiipi luisilla sormilla juuresta (x, y) taakse ylös. */
function batWing(p0: Pen, k: Kit, x: number, y: number, s: number, fill: string, patch: boolean, phase: number | null, seed: number): void {
  const p = wingPen(p0, seed), at = wingAt(x, y, s, phase);
  const elbow = at(-26, -58), tips = [at(-72, -80), at(-82, -46), at(-62, -14)];
  p.within([at(0, 0), at(-4, -30), elbow, tips[0], at(-58, -56), tips[1], at(-60, -30), tips[2], at(-34, -6), at(-12, 2)], fill, 3.4, () => {
    if (patch) { p.shape([at(-40, -40), at(-24, -44), at(-22, -28), at(-38, -24)], k.main, 2.4, k.ink, 0.1); for (const d of [-36, -30]) p.line([at(d, -46), at(d + 1, -40)], 1.8, k.ink); }
    if (k.look === 'live') p.shape([at(-6, -8), at(-50, -40), at(-60, -24), at(-20, 0)], 'rgba(40,20,10,.22)');
  }, 0.3, k.ink);
  for (const t of tips) { p.line([elbow, t], 5.2 * s, k.ink); p.line([elbow, t], 2.4 * s, k.horn); }
  p.line([at(0, 0), at(-4, -30), elbow], 7 * s, k.ink); p.line([at(0, 0), at(-4, -30), elbow], 3.4 * s, k.horn);
  p.shape([at(-29, -56), at(-24, -70), at(-21, -57)], k.horn, 2.2, k.ink, 0);
}

/** Kahva- tai pommivyön tynnyri: puu ja rautavanteet. */
function keg(p: Pen, k: Kit, x: number, y: number, r: number, mark = false): void {
  p.within([[x - r * 0.8, y - r], [x + r * 0.8, y - r], [x + r, y], [x + r * 0.8, y + r], [x - r * 0.8, y + r], [x - r, y]], k.look === 'live' ? '#8a5a32' : k.wood, 2.8, () => {
    for (const d of [-0.55, 0.55]) p.line([[x - r * 1.1, y + d * r], [x + r * 1.1, y + d * r]], 3, k.look === 'live' ? '#4b4d52' : k.ink);
    if (mark) { p.oval(x, y - 1, r * 0.36, r * 0.32, k.paper, 1.6); p.line([[x - r * 0.2, y + r * 0.3], [x + r * 0.2, y + r * 0.3]], 1.6, k.paper); }
  }, 0.5, k.ink);
}
/** Riippuva pommi ja palava sytytyslanka. */
function bomb(p: Pen, k: Kit, x: number, y: number, r: number, spikes: boolean): void {
  if (spikes) for (const a of [0.3, 1.5, 2.7, 3.9, 5.1]) p.shape([[x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8], [x + Math.cos(a + 0.15) * r * 1.45, y + Math.sin(a + 0.15) * r * 1.45], [x + Math.cos(a + 0.4) * r * 0.8, y + Math.sin(a + 0.4) * r * 0.8]], k.steel, 1.8, k.ink, 0);
  p.oval(x, y, r, r, k.look === 'live' ? '#3d3a3c' : k.mane, 3);
  p.oval(x - r * 0.3, y - r * 0.35, r * 0.25, r * 0.2, k.shine);
}
/** Potkuri sivulta: kaksi lapaa ja pyörimisen haamu. */
function propeller(p: Pen, k: Kit, x: number, y: number, r: number): void {
  if (k.look === 'live') p.oval(x, y, r * 0.22, r, 'rgba(255,255,255,.28)', 1.4, 'rgba(60,40,20,.35)');
  p.oval(x, y - r * 0.55, 5, r * 0.5, k.wood, 2.6, k.ink); p.oval(x, y + r * 0.55, 5, r * 0.5, k.wood, 2.6, k.ink);
  p.oval(x - 2, y, 7, 7, k.trim, 2.6);
}

// ---- Hävittäjä ---- (laatikko 212 x 160, rungon pohja kohdassa 98, 146)
function nobleFighter(p: Pen, k: Kit, flap: number | null): void {
  const live = k.look === 'live';
  featherWing(p, k, 124, 112, 0.92, live ? '#d9cba6' : k.paper, flap, 41);
  // Pyrstöviuhka ja joukkueen nauha
  p.shape([[28, 118], [6, 108], [14, 118], [2, 128], [28, 126]], k.main, 2.4, k.ink, 0.2);
  for (const [y, r] of [[112, -0.6], [121, -0.1], [130, 0.4]]) p.oval(30, y, 20, 7, k.paper, 2.6, k.ink, r);
  // Kullattu runko
  p.within([[24, 114], [52, 118], [100, 116], [150, 112], [180, 116], [196, 124], [182, 134], [140, 142], [78, 142], [40, 132]], k.main, 3.8, () => {
    p.shape([[0, 132], [210, 126], [210, 170], [0, 170]], k.dark, 0, k.ink, 0);
    p.line([[30, 124], [100, 128], [196, 125]], 5.5, k.ink); p.line([[30, 124], [100, 128], [196, 125]], 2.8, k.gold);
    if (live) p.line([[56, 119], [146, 115]], 3, 'rgba(255,255,255,.4)');
  }, 0.5, k.ink);
  p.oval(194, 125, 6, 6, k.gold, 2.4);
  featherWing(p, k, 98, 118, 1.1, k.paper, flap, 42);
  // Lentäjä
  p.shape([[108, 118], [110, 100], [134, 100], [138, 118]], k.main, 2.8, k.ink, 0.4);
  head(p, k, 122, 88, 0.7); helmet(p, k, 122, 87, 0.7);
  // Ampuja ja kaksipiippuinen messinkitykki keulassa
  p.shape([[146, 116], [148, 102], [168, 102], [170, 114]], k.dark, 2.6, k.ink, 0.4);
  head(p, k, 158, 92, 0.62); p.shape([[147, 88], [150, 78], [160, 74], [170, 80], [170, 88]], k.leather, 2.4, k.ink, 0.5);
  p.oval(164, 88, 4, 3.6, k.paper, 2); p.oval(165, 88, 1.4, 1.6, k.ink);
  p.line([[180, 118], [178, 104]], 6, k.ink); p.line([[180, 118], [178, 104]], 2.6, k.gold);
  rod(p, k, [170, 101], [202, 95], 3.4, k.steel); rod(p, k, [170, 107], [202, 102], 3.4, k.steel);
  p.oval(200, 98.5, 3, 7, k.gold, 2);
  arm(p, k, [[156, 106], [166, 108]], 8, k.dark); hand(p, k, 169, 106, 4.4);
}

function bruteFighter(p: Pen, k: Kit, flap: number | null): void {
  const live = k.look === 'live';
  batWing(p, k, 126, 108, 0.9, k.furDark, false, flap, 43);
  // Repaleinen nahkapyrstö joukkueen värissä
  p.shape([[40, 116], [10, 94], [18, 112], [4, 120], [18, 128], [6, 142], [40, 130]], k.main, 2.8, k.ink, 0.15);
  // Hirsirunko, rautavanteet ja selkäpiikit
  for (const x of [62, 80, 98, 116]) p.shape([[x - 6, 110], [x - 1, 92], [x + 7, 109]], k.horn, 2.4, k.ink, 0.1);
  p.within([[30, 114], [60, 108], [120, 106], [160, 108], [178, 116], [172, 130], [140, 138], [70, 140], [36, 130]], k.wood, 3.8, () => {
    p.line([[20, 120], [182, 116]], 2.4, k.ink); p.line([[20, 130], [182, 127]], 2.4, k.ink);
    for (const x of [70, 132]) { p.line([[x, 100], [x + 2, 144]], 8, k.ink); p.line([[x, 100], [x + 2, 144]], 4, k.steel); }
    if (live) p.shape([[20, 130], [190, 124], [190, 150], [20, 150]], 'rgba(40,20,10,.25)');
  }, 0.3, k.ink);
  // Karkea rautaputki kallon alla
  rod(p, k, [146, 134], [198, 138], 7, k.steel);
  for (const x of [160, 180]) p.line([[x, 131], [x, 143]], 3, k.ink);
  p.oval(198, 138, 3, 6, k.ink);
  // Villisian kallo keulassa
  p.shape([[164, 104], [188, 104], [200, 116], [194, 130], [170, 130], [160, 118]], k.horn, 3, k.ink, 0.4);
  p.oval(181, 113, 3.4, 4, k.ink); p.line([[190, 122], [198, 122]], 2, k.ink);
  p.shape([[186, 126], [200, 128], [206, 114], [198, 120], [188, 120]], k.horn, 2.4, k.ink, 0.5);
  batWing(p, k, 100, 114, 1.08, k.fur, true, flap, 44);
  // Ratsastaja
  p.shape([[112, 112], [114, 96], [138, 96], [140, 112]], k.main, 2.8, k.ink, 0.4);
  fur(p, k, 126, 98, 15, 8);
  head(p, k, 126, 82, 0.72); beard(p, k, 131, 88, 0.6); helmet(p, k, 126, 81, 0.72);
}

// ---- Pommittaja ---- (laatikko 256 x 232, kölin alla roikkuva pommi kohdassa 122, 214)
function nobleBomber(p: Pen, k: Kit): void {
  const live = k.look === 'live', m2 = (u: Pt, v: Pt): Pt => [u[0] * 0.25 + v[0] * 0.75, u[1] * 0.25 + v[1] * 0.75];
  /** Kangassiipi sivusta: raidat ja kultareuna. */
  const slab = (pts: Pt[]): void => {
    const [a, b, c, d] = pts;
    p.within(pts, k.paper, 3.4, () => {
      for (let i = 0; i < 8; i += 2) {
        const t0 = i / 8, t1 = (i + 1) / 8, m = (u: Pt, v: Pt, t: number): Pt => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
        p.shape([m(a, b, t0), m(a, b, t1), m(d, c, t1), m(d, c, t0)], k.main, 0, k.ink, 0);
      }
      if (live) p.line([m2(a, d), m2(b, c)], 4, 'rgba(40,30,60,.22)');
    }, 0.05, k.ink);
    p.line([a, b], 6, k.ink); p.line([a, b], 2.6, k.gold);
  };
  slab([[48, 74], [200, 66], [206, 82], [54, 90]]);
  // Kultaiset tuet ja vaijerit
  for (const x of [80, 124, 168]) { p.line([[x, 86], [x + 2, 150]], 7, k.ink); p.line([[x, 86], [x + 2, 150]], 3, k.gold); }
  p.line([[80, 90], [124, 146]], 1.6, k.ink); p.line([[124, 90], [80, 146]], 1.6, k.ink); p.line([[124, 90], [168, 146]], 1.6, k.ink); p.line([[168, 88], [124, 146]], 1.6, k.ink);
  // Pyrstö ja potkuri perässä
  p.shape([[44, 130], [30, 96], [50, 100], [64, 126]], k.main, 3, k.ink, 0.3); p.line([[32, 98], [48, 101]], 3, k.gold);
  propeller(p, k, 22, 138, 34);
  // Runko
  p.within([[26, 130], [70, 122], [160, 118], [208, 122], [236, 136], [222, 154], [160, 166], [70, 166], [38, 154]], k.main, 4.2, () => {
    p.shape([[0, 152], [250, 144], [250, 190], [0, 190]], k.dark, 0, k.ink, 0);
    p.line([[30, 140], [130, 144], [236, 138]], 6, k.ink); p.line([[30, 140], [130, 144], [236, 138]], 3, k.gold);
    if (live) p.line([[70, 126], [200, 122]], 3.4, 'rgba(255,255,255,.4)');
  }, 0.5, k.ink);
  p.oval(234, 138, 7, 9, k.gold, 2.6);
  // Lentäjä keulassa
  p.shape([[186, 122], [188, 106], [208, 106], [210, 122]], k.main, 2.8, k.ink, 0.4);
  head(p, k, 199, 96, 0.72); helmet(p, k, 199, 95, 0.72, true);
  slab([[52, 152], [198, 146], [204, 160], [58, 166]]);
  // Ruutitynnyrit telineessä ja riippuva pommi
  p.line([[84, 170], [168, 168]], 7, k.ink); p.line([[84, 170], [168, 168]], 3.4, k.wood);
  for (const x of [96, 156]) p.line([[x, 164], [x, 176]], 2.4, k.ink);
  keg(p, k, 98, 186, 13); keg(p, k, 126, 190, 14, true); keg(p, k, 154, 186, 13);
  p.line([[126, 204], [126, 212]], 3, k.ink); bomb(p, k, 126, 220, 9, false);
}

function bruteBomber(p: Pen, k: Kit, flap: number | null): void {
  const live = k.look === 'live';
  batWing(p, k, 148, 118, 1.15, k.furDark, false, flap, 45);
  p.shape([[42, 132], [8, 104], [18, 128], [2, 140], [18, 150], [8, 170], [42, 152]], k.main, 3, k.ink, 0.15);
  for (const x of [84, 106, 128, 150, 172]) p.shape([[x - 7, 122], [x - 1, 100], [x + 8, 121]], k.horn, 2.4, k.ink, 0.1);
  // Paksu hirsirunko
  p.within([[30, 132], [70, 120], [170, 118], [212, 124], [226, 138], [210, 152], [160, 160], [70, 162], [38, 150]], k.wood, 4.2, () => {
    for (const y of [130, 142, 152]) p.line([[20, y], [232, y - 4]], 2.4, k.ink);
    for (const x of [76, 140, 196]) { p.line([[x, 110], [x + 2, 170]], 9, k.ink); p.line([[x, 110], [x + 2, 170]], 4.4, k.steel); }
    if (live) p.shape([[20, 146], [240, 138], [240, 170], [20, 170]], 'rgba(40,20,10,.25)');
  }, 0.3, k.ink);
  // Villisian kallo ja syöksyhampaat
  p.shape([[210, 122], [236, 124], [248, 138], [240, 154], [216, 154], [206, 140]], k.horn, 3.2, k.ink, 0.4);
  p.oval(228, 133, 3.6, 4.4, k.ink); p.line([[238, 146], [246, 146]], 2, k.ink);
  p.shape([[232, 150], [248, 152], [252, 134], [244, 142], [234, 144]], k.horn, 2.4, k.ink, 0.5);
  // Ratsastaja
  p.shape([[176, 122], [178, 104], [202, 104], [204, 122]], k.main, 2.8, k.ink, 0.4);
  fur(p, k, 190, 106, 16, 8);
  head(p, k, 190, 90, 0.76); beard(p, k, 195, 96, 0.64); helmet(p, k, 190, 89, 0.76);
  batWing(p, k, 116, 126, 1.25, k.fur, true, flap, 46);
  // Köysillä vatsaan sidotut ruutitynnyrit ja piikkipommi
  for (const x of [88, 166]) p.line([[x, 156], [x + 4, 196]], 3, k.ink);
  keg(p, k, 98, 180, 14); keg(p, k, 156, 180, 14); keg(p, k, 127, 186, 16, true);
  p.line([[84, 176], [170, 176]], 4, k.ink); p.line([[84, 176], [170, 176]], 2, k.leather);
  p.line([[127, 202], [127, 210]], 3, k.ink); bomb(p, k, 127, 220, 9, true);
}

// ---- Ilmakuljetus ---- (laatikko 300 x 300, köysitikkaiden pää kohdassa 154, 282)
/** Köysitikkaat kohdasta (x, y0) alas kohtaan y1. */
function ladder(p: Pen, k: Kit, x: number, y0: number, y1: number): void {
  for (const d of [-7, 7]) p.line([[x + d, y0], [x + d + 3, y1]], 2.6, k.ink);
  for (let y = y0 + 8; y < y1; y += 9) p.line([[x - 7 + (y - y0) * 0.06, y], [x + 7 + (y - y0) * 0.06, y]], 3, k.leather);
}
function nobleTransport(p: Pen, k: Kit): void {
  const live = k.look === 'live', cx = 160, cy = 92, rx = 142, ry = 56;
  // Peräsimet
  p.shape([[46, 62], [14, 22], [4, 30], [18, 70]], k.paper, 3, k.ink, 0.2); p.line([[14, 24], [44, 62]], 3, k.gold);
  p.shape([[46, 122], [14, 162], [4, 154], [18, 114]], k.paper, 3, k.ink, 0.2); p.line([[14, 160], [44, 122]], 3, k.gold);
  // Kuori: joukkueen sininen, kultavanteet
  const hull: Pt[] = Array.from({ length: 24 }, (_, i): Pt => { const a = (i / 24) * Math.PI * 2; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry * (Math.cos(a) > 0 ? 1 : 0.92)]; });
  p.within(hull, k.main, 5, () => {
    p.shape([[0, cy + 22], [320, cy + 18], [320, 170], [0, 170]], k.dark, 0, k.ink, 0);
    for (const dx of [-96, -40, 16, 72]) {
      const h = ry * Math.sqrt(1 - (dx / rx) ** 2) + 4, x = cx + dx;
      p.line([[x + 10, cy - h], [x, cy], [x + 10, cy + h]], 9, k.ink); p.line([[x + 10, cy - h], [x, cy], [x + 10, cy + h]], 4.4, k.gold);
    }
    p.line([[cx - rx, cy + 4], [cx + rx, cy]], 3, k.paper);
    if (live) p.shape([[60, 56], [130, 40], [220, 42], [220, 50], [132, 48], [68, 64]], 'rgba(255,255,255,.42)');
  }, 1, k.ink);
  p.oval(cx + rx - 4, cy, 9, 20, k.gold, 3);
  // Viiri kuoren harjalla
  p.line([[200, 38], [202, 10]], 3.4, k.ink);
  p.shape([[202, 10], [162, 6], [172, 14], [158, 22], [202, 20]], k.paper, 2.6, k.ink, 0.1); p.line([[200, 15], [168, 14]], 3, k.main);
  // Köydet gondoliin
  for (const [a, b] of [[94, 102], [138, 140], [184, 182], [228, 224]]) p.line([[a, 144], [b, 198]], 2.2, k.ink);
  propeller(p, k, 70, 214, 26);
  // Kapteeni kurkkii laidan yli
  head(p, k, 236, 184, 0.7); helmet(p, k, 236, 183, 0.7, true);
  // Gondoli: puuta, kultareunus ja valaistut ikkunat
  p.within([[82, 196], [250, 192], [266, 200], [252, 238], [102, 242], [76, 222]], k.wood, 4.2, () => {
    p.line([[70, 206], [270, 202]], 7, k.ink); p.line([[70, 206], [270, 202]], 3.4, k.gold);
    p.shape([[60, 232], [280, 226], [280, 260], [60, 260]], k.main, 0, k.ink, 0);
    for (const x of [116, 146, 176, 206, 236]) p.oval(x, 219, 6, 6.5, live ? '#ffe48c' : k.paper, 2.4);
  }, 0.4, k.ink);
  ladder(p, k, 168, 240, 292);
}

function bruteTransport(p: Pen, k: Kit): void {
  const live = k.look === 'live', cx = 160, cy = 86;
  // Nahkaperäsin
  p.shape([[92, 212], [60, 196], [68, 214], [50, 224], [68, 234], [56, 252], [92, 240]], k.main, 3, k.ink, 0.15);
  // Paikattu nahkapallo köysiverkossa
  const lumps = [1, 1.05, 0.96, 1.04, 0.98, 1.06, 0.95, 1.03, 1, 1.05, 0.97, 1.04, 0.96, 1.03];
  const hull: Pt[] = lumps.map((f, i): Pt => { const a = (i / lumps.length) * Math.PI * 2; return [cx + Math.cos(a) * 136 * f, cy + Math.sin(a) * 66 * f]; });
  p.within(hull, k.fur, 5, () => {
    p.shape([[136, 0], [176, 0], [176, 170], [136, 170]], k.main, 2.6, k.ink, 0.1);
    for (const [x, y, w, h] of [[66, 52, 34, 26], [214, 60, 30, 30], [100, 104, 30, 22], [240, 108, 22, 18]]) {
      p.shape([[x, y], [x + w, y + 3], [x + w - 2, y + h], [x + 2, y + h - 2]], k.furDark, 2.6, k.ink, 0.1);
      for (let i = 0; i < 3; i++) p.line([[x + 6 + i * (w - 10) / 2, y - 4], [x + 7 + i * (w - 10) / 2, y + 5]], 1.8, k.ink);
    }
    for (let i = -6; i < 12; i++) { p.line([[i * 28, 0], [i * 28 + 170, 170]], 1.8, 'rgba(40,24,12,.55)'); p.line([[i * 28 + 170, 0], [i * 28, 170]], 1.8, 'rgba(40,24,12,.55)'); }
    p.shape([[0, cy + 30], [320, cy + 26], [320, 170], [0, 170]], 'rgba(40,20,10,.28)', 0, k.ink, 0);
    if (live) p.shape([[70, 46], [130, 26], [200, 28], [196, 36], [130, 36], [78, 54]], 'rgba(255,255,255,.3)');
  }, 0.8, k.ink);
  for (const [x, d] of [[22, -1], [298, 1]] as const) p.shape([[x, cy - 8], [x + d * 14, cy], [x, cy + 8]], k.steel, 3, k.ink, 0);
  // Köydet ja tulipata
  for (const [a, b] of [[90, 100], [130, 132], [190, 188], [230, 220]]) p.line([[a, 146], [b, 204]], 2.4, k.ink);
  p.shape([[148, 190], [150, 172], [170, 172], [172, 190]], k.steel, 2.6, k.ink, 0.1);
  if (live) { p.shape([[150, 174], [156, 152], [160, 164], [166, 148], [170, 174]], '#ff9b2e', 0, k.ink, 0.5); p.shape([[154, 174], [160, 160], [166, 174]], '#ffe08a', 0, k.ink, 0.5); }
  // Miehistö laidan takana
  head(p, k, 204, 192, 0.74); beard(p, k, 209, 198, 0.62); helmet(p, k, 204, 191, 0.74);
  // Iso punottu kori ja hirsinurkat
  p.within([[86, 204], [234, 204], [224, 262], [96, 262]], k.wood, 4, () => {
    for (let y = 212, j = 0; y < 264; y += 9, j++) {
      p.line([[80, y], [240, y]], 1.8, k.ink);
      for (let x = 92 + (j % 2) * 8; x < 232; x += 16) p.line([[x, y - 3], [x + 1, y + 5]], 2.2, k.furDark);
    }
    if (live) p.shape([[180, 200], [240, 200], [240, 270], [170, 270]], 'rgba(40,20,10,.22)');
  }, 0.1, k.ink);
  for (const [a, b] of [[88, 96], [232, 222]]) { p.line([[a, 196], [b, 268]], 9, k.ink); p.line([[a, 196], [b, 268]], 4.6, k.leather); }
  p.line([[80, 204], [240, 204]], 10, k.ink); p.line([[80, 204], [240, 204]], 5, k.leather);
  // Kallo korin kyljessä
  p.shape([[150, 222], [170, 222], [174, 236], [166, 250], [154, 250], [146, 236]], k.horn, 2.8, k.ink, 0.4);
  for (const d of [-5, 5]) p.oval(160 + d, 234, 2.6, 3.2, k.ink);
  p.shape([[148, 244], [136, 240], [132, 226], [142, 234]], k.horn, 2.2, k.ink, 0.4); p.shape([[172, 244], [184, 240], [188, 226], [178, 234]], k.horn, 2.2, k.ink, 0.4);
  // Kivisäkit ja köysitikkaat
  for (const x of [104, 216]) { p.line([[x, 262], [x, 274]], 2.4, k.ink); p.oval(x, 282, 10, 9, k.furDark, 2.8); p.line([[x - 8, 278], [x + 8, 280]], 1.8, k.ink); }
  ladder(p, k, 160, 262, 292);
}

// ---- Tiedustelukone ---- (laatikko 212 x 176, rungon pohja kohdassa 104, 160) Aseeton liidin: kaukoputki ja karttakäärö kertovat tehtävän.
/** Kaukoputki lentäjän silmästä keulaan päin. */
function spyglass(p: Pen, k: Kit, x: number, y: number, s = 1): void {
  rod(p, k, [x, y], [x + 16 * s, y - 3 * s], 5 * s, k.brute ? k.horn : k.gold); rod(p, k, [x + 14 * s, y - 2.6 * s], [x + 30 * s, y - 5.6 * s], 7.5 * s, k.brute ? k.leather : k.main);
  p.oval(x + 31 * s, y - 5.8 * s, 3 * s, 5.4 * s, k.look === 'live' ? '#bfe3ee' : k.paper, 2.2);
}
/** Karttakäärö hihnassa rungon kyljessä. */
function mapRoll(p: Pen, k: Kit, x: number, y: number): void {
  p.shape([[x - 17, y - 6], [x + 17, y - 7], [x + 17, y + 6], [x - 17, y + 7]], k.paper, 2.6, k.ink, 0.1);
  p.oval(x + 17, y, 3.6, 6.6, k.paper, 2.2); p.line([[x - 6, y - 7], [x - 6, y + 7]], 3.4, k.main);
}
function noblePlane(p: Pen, k: Kit): void {
  const live = k.look === 'live';
  // Pyrstö: pystyvakain ja kultareuna
  p.shape([[40, 132], [8, 96], [26, 92], [58, 122]], k.main, 3, k.ink, 0.25); p.line([[10, 97], [26, 93]], 3, k.gold);
  p.shape([[44, 132], [4, 134], [0, 142], [44, 142]], k.paper, 2.6, k.ink, 0.2);
  // Siro runko, joka kapenee pyrstöön
  p.within([[30, 128], [70, 126], [130, 122], [168, 122], [186, 132], [170, 146], [120, 158], [88, 156], [50, 142]], k.main, 3.8, () => {
    p.shape([[0, 146], [212, 136], [212, 176], [0, 176]], k.dark, 0, k.ink, 0);
    p.line([[36, 134], [110, 140], [186, 132]], 5.5, k.ink); p.line([[36, 134], [110, 140], [186, 132]], 2.8, k.gold);
    if (live) p.line([[70, 129], [150, 125]], 3, 'rgba(255,255,255,.4)');
  }, 0.5, k.ink);
  p.oval(184, 132, 6, 7, k.gold, 2.4);
  mapRoll(p, k, 84, 150);
  // Lentäjä kurkistaa kaukoputkeen
  p.shape([[112, 126], [114, 106], [138, 106], [142, 124]], k.main, 2.8, k.ink, 0.4);
  head(p, k, 126, 92, 0.72); helmet(p, k, 126, 91, 0.72);
  arm(p, k, [[132, 112], [146, 106], [148, 96]], 8, k.dark); spyglass(p, k, 138, 93); hand(p, k, 150, 93, 4.6);
  // Yksi pitkä siipi lentäjän yllä: kangasta, raidat ja tuet
  for (const x of [92, 156]) { p.line([[x, 56], [x + 4, 128]], 6, k.ink); p.line([[x, 56], [x + 4, 128]], 2.6, k.gold); }
  p.within([[18, 42], [60, 34], [180, 32], [206, 44], [182, 56], [60, 60], [24, 56]], k.paper, 3.6, () => {
    for (const x of [44, 104, 164]) p.shape([[x, 20], [x + 24, 20], [x + 26, 70], [x + 2, 70]], k.main, 0, k.ink, 0);
    if (live) p.shape([[0, 50], [212, 48], [212, 70], [0, 70]], 'rgba(40,30,60,.2)', 0, k.ink, 0);
  }, 0.5, k.ink);
  p.line([[20, 42], [60, 34], [180, 32], [204, 43]], 6, k.ink); p.line([[20, 42], [60, 34], [180, 32], [204, 43]], 2.6, k.gold);
}
function brutePlane(p: Pen, k: Kit): void {
  const live = k.look === 'live';
  // Ohjain: luukolmio, josta tähystäjä riippuu
  p.line([[100, 56], [84, 132]], 7, k.ink); p.line([[100, 56], [84, 132]], 3.2, k.horn);
  p.line([[104, 56], [138, 128]], 7, k.ink); p.line([[104, 56], [138, 128]], 3.2, k.horn);
  // Tähystäjä makaa nahkavaljaissa: jalat taakse, turkki hartioilla
  p.line([[96, 52], [76, 136]], 2.2, k.ink); p.line([[106, 52], [118, 128]], 2.2, k.ink);
  p.shape([[22, 138], [18, 128], [54, 128], [60, 146], [26, 148]], k.leather, 3, k.ink, 0.4);
  p.within([[48, 128], [92, 122], [126, 122], [134, 138], [118, 154], [70, 154], [48, 146]], k.main, 3.6, () => {
    p.line([[72, 116], [78, 160]], 6, k.ink); p.line([[72, 116], [78, 160]], 3, k.leather);
    if (live) p.shape([[40, 144], [140, 140], [140, 162], [40, 162]], 'rgba(20,10,10,.25)', 0, k.ink, 0);
  }, 0.5, k.ink);
  mapRoll(p, k, 88, 156);
  fur(p, k, 122, 124, 16, 9);
  head(p, k, 142, 112, 0.74); beard(p, k, 148, 119, 0.6); helmet(p, k, 142, 111, 0.74);
  arm(p, k, [[126, 134], [146, 134], [160, 120]], 9, k.main); spyglass(p, k, 156, 114); hand(p, k, 166, 114, 5);
  // Nahkasiipi: paikat, luukaaret ja repaleinen jättöreuna
  p.within([[200, 40], [150, 24], [100, 18], [46, 26], [6, 48], [24, 52], [34, 66], [58, 56], [80, 70], [104, 58], [130, 70], [152, 54], [176, 60]], k.fur, 3.8, () => {
    p.shape([[70, 10], [122, 10], [122, 80], [76, 80]], k.main, 0, k.ink, 0);
    p.shape([[140, 32], [164, 36], [160, 50], [138, 48]], k.furDark, 2.4, k.ink, 0.1);
    p.shape([[36, 36], [56, 32], [58, 46], [40, 50]], k.furDark, 2.4, k.ink, 0.1);
    if (live) p.shape([[0, 50], [212, 46], [212, 80], [0, 80]], 'rgba(40,20,10,.25)', 0, k.ink, 0);
  }, 0.3, k.ink);
  for (const [x, y] of [[34, 64], [80, 68], [130, 68], [176, 58]]) { p.line([[102, 20], [x, y]], 5.4, k.ink); p.line([[102, 20], [x, y]], 2.4, k.horn); }
  p.line([[200, 40], [150, 24], [100, 18], [46, 26], [6, 48]], 7, k.ink); p.line([[200, 40], [150, 24], [100, 18], [46, 26], [6, 48]], 3.2, k.horn);
  p.shape([[94, 22], [102, 2], [110, 22]], k.horn, 2.4, k.ink, 0.1);
}

type Draw = (p: Pen, k: Kit, flap: number | null) => void;
const AIRCRAFT: Record<Aircraft, [Draw, Draw]> = {
  fighter: [nobleFighter, bruteFighter], bomber: [nobleBomber, bruteBomber], airTransport: [nobleTransport, bruteTransport], scoutPlane: [noblePlane, brutePlane],
};
/** Laatikot: leveys, korkeus, ankkuri ja leveys ruutuina. Ankkuri on koneen pohjassa. Hävittäjän laatikossa on tilaa alas lyödyille siiville. */
export const AIR_BOX: Record<Aircraft, { w: number; h: number; ax: number; ay: number; tiles: number }> = {
  fighter: { w: 212, h: 196, ax: 98, ay: 146, tiles: 2.5 },
  bomber: { w: 256, h: 232, ax: 122, ay: 214, tiles: 3.45 },
  airTransport: { w: 300, h: 300, ax: 154, ay: 282, tiles: 4.3 },
  scoutPlane: { w: 218, h: 176, ax: 104, ay: 162, tiles: 2.3 },
};

/** Kone. flap = siiven iskun asento 0..FLAPS-1, null = siivet ylhäällä paikallaan. */
export function drawAircraft(c: Ctx, kind: Aircraft, faction: Faction, look: UnitLook, flap: number | null = null): void {
  const k = kit(look, faction), draw = AIRCRAFT[kind][k.brute ? 1 : 0], phase = flap === null ? null : flap / FLAPS;
  haloed(c, look, (f) => { f.translate(4, 5); draw(new Pen(f, 340, k.ink, 0.7), k, phase); }, 0.94);
}
