// Valmiiden rakennusten elämä: liehuvat liput, pyörivät osat, tulet ja kehityksistä kertovat lisät. Piirretään rungon kuvan päälle.
// Paikat annetaan rakennuksen piirroksen koordinaatteina (art.ts:n laatikko), joten ne on helppo lukea piirroksesta.
import type { BuildingKind, Faction, SeaSide } from '../sim/types';
import { GEAR_RESEARCH, GEAR_UPGRADES } from '../sim/data';
import { defOf, PATCHES, type ArtName, type Def, type PatchName } from './art';
import { WAVES_OF_CLOTH, type GearArt } from './life-art';
import { hash } from './pen';
import type { Stamps } from './stamps';
import { colorIndex, paleTint, shiftShade } from './tint';

export interface Living {
  id: number; kind: BuildingKind; faction: Faction; enemy: boolean;
  color?: number; mask: number; dock?: SeaSide;
  gear: number;           // näkyvät kehitykset (data.ts, gearOf)
  winter: boolean;
  face: number;           // -1 = kuva on peilattu
  alpha: number;
  pale: boolean;          // liittolaisen rakennus on vaalennettu, joten osatkin ovat
}
/** Tätä pienempinä (pikseliä ruutua kohti) liikettä ei erota, joten sitä ei piirretä. */
export const LIFE_MIN_TILE = 14;

type Draw = (l: Life) => void;
type Both = Record<Faction, Draw> | Draw;

/** Yhden rakennuksen piirtäjä: muuttaa piirroksen koordinaatit ruuduiksi. */
class Life {
  now = 0; b!: Living; private fx!: Stamps; private f!: Def; private k = 1; private cloth = 0xffffff;
  open(fx: Stamps, b: Living, f: Def, now: number): void {
    this.fx = fx; this.b = b; this.f = f; this.k = f.tiles / f.w; this.now = now + hash(b.id, 7) * 9000;
    const side = b.enemy ? 'enemy' : 'own', css = b.enemy ? '#b23a2c' : '#3465a8';
    const cloth = parseInt((b.color === undefined ? css : shiftShade(css, side, colorIndex(b.color))).slice(1), 16);
    this.cloth = b.pale ? paleTint(cloth) : cloth;
  }
  /** Vaihe 0..1, joka toistuu ms:n välein. */
  phase(ms: number, lag = 0): number { return (this.now / ms + lag) % 1; }
  /** Kuva piirroksen kohtaan. s = 1: elämäkuva samassa mittakaavassa kuin rakennuksen piirros. */
  put(name: ArtName, x: number, y: number, s = 1, alpha = 1, rot = 0, tint = 0xffffff, add = false): void {
    const { f, b } = this, face = b.face, own = defOf(name)!;
    this.fx.pale = b.pale && name.startsWith('life.'); // tuli, savu ja kipinät ovat jo valoa
    this.fx.put(name, (x - f.ax * f.w) * this.k * face, (y - f.ay * f.h) * this.k, (s * this.k * own.w) / own.tiles, alpha * b.alpha, rot * face, tint, add ? 'add' : 'normal', face < 0);
  }
  /** Rakennuksen kuvasta leikattu kohta, jossa osa on asennossaan. */
  patch(name: PatchName, ms: number): void {
    const p = PATCHES[name];
    this.put(`life.${name}.${Math.floor(this.phase(ms) * p.frames)}`, p.at[0], p.at[1]);
  }
  /** Lippu: (x, y) = kankaan yläreuna tangossa. */
  flag(x: number, y: number, s: number, lag = 0): void {
    this.put(`life.${this.b.faction === 'brute' ? 'rag' : 'flag'}.${Math.floor(this.phase(900, lag) * WAVES_OF_CLOTH)}`, x, y, s, 1, 0, this.cloth);
  }
  /** Lisätty tanko lippuineen: (x, y) = tangon tyvi. */
  mast(x: number, y: number, s: number): void { this.put('life.pole', x, y, s); this.flag(x + s, y - 36 * s, s * 0.7); }
  flame(x: number, y: number, s: number, lag = 0): void {
    const t = this.now / 115 + lag * 3;
    this.put('glow', x, y - 16 * s, 1.9 * s, 0.42 + 0.1 * Math.sin(this.now / 90 + lag), 0, 0xffffff, true);
    this.put(`flame.${Math.floor(t) % 3}`, x, y, s * (1 + 0.1 * Math.sin(this.now / 70 + lag * 5)));
  }
  torch(x: number, y: number, s = 0.5, lag = 0): void { this.put('life.bracket', x, y, s); this.flame(x, y, s * 0.55, lag); }
  camp(x: number, y: number, s: number): void { this.put('life.camp', x, y, s); this.flame(x, y, s * 0.62); this.puffs(x, y - 40 * s, 0.35, 0.4, 34); }
  puffs(x: number, y: number, s: number, alpha: number, rise: number, n = 3, tint = 0xffffff): void {
    for (let i = 0; i < n; i++) { const t = this.phase(3800, i / n); this.put('dust', x + 14 * t + 3 * Math.sin(t * 7 + i), y - rise * t, s * (0.4 + 0.8 * t), alpha * Math.min(1, t * 6) * (1 - t), t + i, tint); }
  }
  /** Kipinäsuihku, joka toistuu ms:n välein: lyönti alasimeen tai hiova terä. */
  sparks(x: number, y: number, ms: number, n: number, spread: number, tint = 0xffd070): void {
    const t = this.phase(ms) * 3;
    if (t >= 1) return;
    for (let i = 0; i < n; i++) { const a = -Math.PI * (0.12 + (0.76 * (i + 0.5)) / n); this.put('spark', x + Math.cos(a) * spread * t, y + Math.sin(a) * spread * t + 14 * t * t, 0.34 * (1 - t), 1 - t, i, tint); }
  }
  spin(name: ArtName, x: number, y: number, s: number, ms: number): void { this.put(name, x, y, s, 1, this.phase(Math.abs(ms)) * Math.PI * 2 * Math.sign(ms)); }
  signal(x: number, y: number): void { for (let i = 0; i < 3; i++) { const t = this.phase(2400, i / 3); this.put('life.signal', x, y, 0.35 + 1.1 * t, 0.85 * Math.min(1, t * 5) * (1 - t), 0, 0x7ff0ff); } }
  ripple(x: number, y: number, s: number, lag = 0): void { const t = this.phase(1700, lag); this.put('foam', x, y, s * (0.35 + 0.75 * t), 0.8 * (1 - t)); }
}

const towerFlag: Record<Faction, Draw> = { noble: (l) => l.flag(66, 56, 0.9), brute: (l) => l.flag(64, 62, 0.92) };
const upright = (mask: number): boolean => (mask & 5) !== 0 && (mask & 10) === 0;
const CRANES = { e: [300, 300], s: [312, 274], n: [306, 324] } as const;

const LIFE: Record<BuildingKind, Both> = {
  main: {
    noble: (l) => { l.puffs(214, 74, 0.5, 0.5, 60); l.flag(161, 15, 0.73); },
    brute: (l) => { l.puffs(214, 74, 0.6, 0.6, 60); l.flag(160, 34, 0.95); l.torch(116, 236, 0.6, 1); l.torch(204, 236, 0.6, 2); },
  },
  fortress: {
    noble: (l) => { l.flag(161, 19, 0.83); l.torch(134, 234, 0.55, 1); l.torch(186, 234, 0.55, 2); },
    brute: (l) => { l.flag(160, 22, 0.95); l.torch(128, 238, 0.6, 1); l.torch(192, 238, 0.6, 2); },
  },
  castle: {
    noble: (l) => { l.flag(161, 14, 0.9); l.flag(69, 19, 0.48, 0.3); l.flag(253, 19, 0.48, 0.6); l.torch(134, 238, 0.55, 1); l.torch(186, 238, 0.55, 2); },
    brute: (l) => { l.flag(160, 26, 0.92); l.flame(66, 78, 0.56, 1); l.flame(254, 78, 0.56, 2); l.torch(128, 238, 0.6, 3); l.torch(192, 238, 0.6, 4); },
  },
  barracks: {
    noble: (l) => { // harjoitusnuoli lentää maalitauluun
      l.puffs(205, 50, 0.45, 0.45, 55); l.flag(247, 25, 1);
      const t = l.phase(3600), u = Math.min(1, t / 0.12);
      if (t < 0.82) l.put('arrow', 118 + 112 * u, 284 - 22 * u - 16 * Math.sin(Math.PI * u), 0.3, t > 0.7 ? (0.82 - t) / 0.12 : 1, -0.35 + 0.5 * u);
    },
    brute: (l) => { l.puffs(208, 52, 0.5, 0.5, 55); l.flag(248, 32, 0.95); l.camp(112, 282, 0.75); },
  },
  stable: { noble: (l) => { l.patch('stable.noble', 5200); l.flag(236, 46, 0.95); }, brute: (l) => { l.patch('stable.brute', 5200); l.flag(236, 54, 0.95); } },
  workshop: {
    noble: (l) => { l.patch('gears.noble', 900); l.sparks(92, 232, 2100, 5, 34); l.flag(236, 36, 0.95); },
    brute: (l) => { l.patch('gears.brute', 900); l.sparks(92, 232, 2100, 5, 34); l.flag(238, 36, 0.95); },
  },
  farm: {
    noble: (l) => { if (!l.b.winter) l.patch('field', 3200); if (l.b.enemy) l.flag(146, 16, 0.62); },
    brute: (l) => { if (!l.b.winter) l.patch('boars', 4200); if (l.b.enemy) l.flag(152, 24, 0.65); },
  },
  lumberMill: {
    noble: (l) => {
      l.patch('saw.noble', 520);
      for (let i = 0; i < 3; i++) { const t = l.phase(700, i / 3); l.put('chips.wood', 128 - 26 * t, 150 - 16 * t + 34 * t * t, 0.3, 0.9 * (1 - t), i + t * 3); } // sahanpuru
      l.flag(186, 22, 0.7);
    },
    brute: (l) => { l.patch('saw.brute', 850); const t = l.phase(650); l.put('chips.wood', 172 - 16 * t, 175 + 12 * t * t, 0.32, 0.85 * (1 - t), t); l.flag(186, 26, 0.72); },
  },
  blacksmith: {
    noble: (l) => { l.patch('forge.noble', 950); l.put('glow', 177, 178, 1.15 + 0.14 * Math.sin(l.now / 130) + 0.08 * Math.sin(l.now / 57), 0.5, 0, 0xffb060, true); l.sparks(130, 188, 1250, 6, 34); },
    brute: (l) => { l.patch('forge.brute', 950); l.put('glow', 178, 178, 1.3 + 0.16 * Math.sin(l.now / 130) + 0.08 * Math.sin(l.now / 57), 0.55, 0, 0xff8a40, true); l.sparks(146, 180, 1500, 7, 38); },
  },
  manaFountain: (l) => { l.ripple(80, 188, 0.7); l.ripple(177, 188, 0.7, 0.5); },
  futuristicTech: { noble: (l) => { l.signal(160, 44); l.flag(78, 140, 0.72); }, brute: (l) => { l.signal(160, 44); l.flag(74, 148, 0.76); } },
  scoutTower: {
    noble: (l) => { l.put('glow', 54, 54, 0.9 + 0.12 * Math.sin(l.now / 240), 0.6, 0, 0xffffff, true); l.mast(64, 6, 0.6); },
    brute: (l) => l.flame(49, 54, 0.26),
  },
  archerTower: { noble: (l) => l.mast(128, 10, 0.95), brute: (l) => l.flag(64, 24, 0.8) },
  cannonTower: { noble: (l) => { l.puffs(196, 90, 0.3, 0.5, 26); towerFlag.noble(l); }, brute: (l) => { l.puffs(198, 90, 0.36, 0.55, 28); towerFlag.brute(l); } },
  rocketTower: {
    noble: (l) => { l.spin('life.star.noble', 52, 188, 0.68, 2600); l.spin('life.star.noble', 204, 188, 0.68, -2600); l.sparks(52, 188, 1900, 5, 30, 0xffe27a); towerFlag.noble(l); },
    brute: (l) => { l.spin('life.star.brute', 50, 192, 0.86, 3400); l.spin('life.star.brute', 206, 192, 0.86, -3400); l.sparks(206, 192, 1900, 5, 32, 0xffa050); towerFlag.brute(l); },
  },
  knowledgeTower: {
    noble: (l) => { // tähdet kiertävät kupua
      for (let i = 0; i < 3; i++) { const a = l.phase(9000, i / 3) * Math.PI * 2, near = Math.sin(a) > 0; l.put('life.starlet', 128 + Math.cos(a) * 74, 40 + Math.sin(a) * 18, near ? 0.62 : 0.42, near ? 1 : 0.45); }
      l.put('glow', 130, 184, 0.7, 0.35 + 0.12 * Math.sin(l.now / 310), 0, 0xffffff, true);
    },
    brute: (l) => {
      for (let i = 0; i < 3; i++) { const a = l.phase(6000, i / 3) * Math.PI * 2; l.put('spark', 130 + Math.cos(a) * 27, 23 + Math.sin(a) * 12, 0.5, 0.95, a, 0xffe27a); }
      l.puffs(198, 282, 0.32, 0.75, 40, 3, 0xa6e08f); l.flag(56, 195, 0.7);
    },
  },
  airComplex: {
    noble: (l) => { l.put(`life.sock.${Math.floor(l.phase(1000) * WAVES_OF_CLOTH)}`, 14, 178, 0.95); l.flag(90, 92, 0.6); l.spin('life.prop', 124, 260, 0.62, 620); },
    brute: (l) => { l.spin('life.winch', 170, 290, 0.42, 3000); l.flag(250, 131, 0.8); l.spin('life.prop', 112, 262, 0.6, 620); },
  },
  shipyard: (l) => {
    const dock = l.b.dock === 's' || l.b.dock === 'n' ? l.b.dock : 'e', [x, y] = CRANES[dock];
    if (l.b.faction === 'noble') { l.spin('life.tread', x - 26, y - 34, 0.95, 5200); if (dock === 'e') l.flag(150, 304, 0.7); else if (dock === 's') l.flag(340, 276, 0.7); else l.flag(360, 310, 0.7); }
    else if (dock === 'e') l.flag(84, 196, 0.6); else if (dock === 's') l.flag(96, 162, 0.6); else l.flag(80, 236, 0.6);
  },
  gate: (l) => { const y = l.b.faction === 'brute' ? 32 : 36; if (upright(l.b.mask)) l.flag(53, y - 25, 0.4); else { l.flag(25, y, 0.36); l.flag(80, y, 0.36, 0.4); } },
  wall: () => undefined, // muureja voi olla satoja, joten ne pysyvät paikallaan
};

/** Kehitysten lisät: missä kohdassa rakennuksen pihaa kukin seisoo. */
const GEAR_AT: Partial<Record<BuildingKind, readonly (readonly [number, number])[]>> = { blacksmith: [[232, 226], [22, 236], [172, 252]], lumberMill: [[232, 236], [112, 250]] };
const LORE_AT = [[24, 322], [232, 322], [0, 0], [212, 262], [78, 330]] as const;

function gear(l: Life): void {
  const { kind, gear: bits } = l.b;
  if (kind === 'knowledgeTower') {
    GEAR_RESEARCH.forEach((r, i) => {
      if (!(bits & (1 << i))) return;
      const [x, y] = LORE_AT[i]!;
      if (r === 'forbiddenMagic') { // pallo kiertää tornin ympäri
        const a = l.phase(8000) * Math.PI * 2;
        l.put('life.lore.forbiddenMagic', 128 + Math.cos(a) * 82, 150 + Math.sin(a) * 12 + 4 * Math.sin(l.now / 500), 0.85, Math.sin(a) > -0.3 ? 1 : 0.55);
        return;
      }
      l.put(`life.lore.${r}`, x, y, 0.9);
      if (r === 'explosives') l.put('spark', x + 14, y - 40, 0.34 + 0.12 * Math.sin(l.now / 60), 1, l.now / 90, 0xffc060);
      else if (r === 'beasts') { if (l.phase(4200) > 0.12) for (const d of [-5, 5]) l.put('spark', x + 3 + d, y - 18, 0.17, 1, 0, 0xffd23d); }
      else if (r === 'diving') for (let k = 0; k < 3; k++) { const t = l.phase(2200, k / 3); l.put('glow.white', x + 20 + 4 * Math.sin(t * 9 + k), y - 40 - 30 * t, 0.14 + 0.06 * k, 0.9 * (1 - t), 0, 0xbfeaff); }
    });
    return;
  }
  const spots = GEAR_AT[kind];
  if (spots) GEAR_UPGRADES[kind]!.forEach((u, i) => {
    const tier = (bits >> (i * 2)) & 3, [x, y] = spots[i]!;
    if (tier) l.put(`life.gear.${u as GearArt}.${tier}`, x, y, 0.88);
  });
}

const life = new Life();
/** Piirtää valmiin rakennuksen elämän ja kehityslisät. art = rakennuksen oma kuva, jonka koordinaatteja paikat ovat. */
export function drawLife(fx: Stamps, b: Living, art: ArtName, now: number): void {
  const f = defOf(art), draw = LIFE[b.kind];
  if (!f) return;
  life.open(fx, b, f, now);
  (typeof draw === 'function' ? draw : draw[b.faction])(life);
  if (b.gear) gear(life);
  fx.pale = false;
}
export const hasLife = (kind: BuildingKind): boolean => kind !== 'wall';
