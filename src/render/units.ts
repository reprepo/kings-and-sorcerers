// Omat ja viholliset, haamut ja punaiset merkinnät. Iskut ja räjähdykset piirtää effects.ts.
import { Container, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import { canRow, isMachine, isShip, SPELLS } from '../sim/data';
import { mapSizeOf, MARK_FADE_TICKS, PLAYER_COLORS, T, TPS, type AllyView, type BuildingView, type Faction, type GameView, type HitView, type Job, type OwnView, type RevealView, type ShotView, type ThrallView, type UnitKind, type UnitState, type Vec } from '../sim/types';
import { flapFrame, flapLift, flapPhase, flaps } from './aircraft';
import { flapArt, teamArt, unitArt, type Art, type ArtName } from './art';
import { BODY, Effects } from './effects';
import { U } from './ground';
import type { LightField } from './light';
import { hash, TEXT_FONT } from './pen';
import { CREW_LEVELS, WAKES } from './ships';
import { SWINGS } from './troops';

const MIN_PX = 25;          // yksikön pienin leveys ruudulla, kun kartta on kaukana
const LUNGE_MS = 230;
const TOOLS = { gold: 'pick', wood: 'axe', build: 'hammer', repair: 'hammer', dismantle: 'hammer' } as const;
const SWING_MS = { gold: 980, wood: 1060, build: 640, repair: 640, dismantle: 640 } as const;
const CHIPS = { gold: 'gold', wood: 'wood', build: 'stone', repair: 'stone', dismantle: 'wood' } as const;
/** Lentokorkeus ja hahmon yläreuna ruutuina maasta. */
/** Siipien isku nostaa runkoa näin monta ruutua. */
const FLAP_RISE = 0.05;
const CLIMB = 0.0024; // nousu ja laskeutuminen, ruutua millisekunnissa
const ALTITUDE: Partial<Record<UnitKind, number>> = { flyingWagon: 1.55, fighter: 1.55, bomber: 1.55, airTransport: 1.55, scoutPlane: 1.55, pigeon: 1.4, griffinRider: 1.55 };
const TOP: Record<UnitKind, number> = {
  commander: 2.1, minicommander: 2.5, worker: 1.58, scout: 1.87, messenger: 1.63, swordsman: 1.5, spearman: 1.98, archer: 1.65,
  cavalry: 2.4, catapult: 2.05, giant: 2.95, flyingWagon: 3.4, spy: 1.45, mole: 1.95,
  sorcerer: 2.15, decoy: 1.55,
  fighter: 1.95, bomber: 2.6, airTransport: 3.75,
  transportShip: 2.35,
  fighterShip: 1.62, antiAirShip: 1.8, battleship: 2.6, flagship: 3.0, fireShip: 1.4, submarine: 1.08, scoutPlane: 1.75, scoutShip: 1.75,
  shieldBearer: 1.55, centaur: 2.2, powderCart: 1.85, minelayer: 1.78, pigeon: 0.95, griffinRider: 2.25, weatherMage: 2.1, necromancer: 2.15, apprentice: 1.27,
  skeleton: 1.45, skeletonArcher: 1.5, skeletonRider: 2.2,
};
/** Soutuveneessä istuvan pään yläreuna. */
const ROW_TOP = 1.15;
/** Laivan keinunta: vartalon nousu ja kallistus sekä niiden tahti millisekunteina. */
const SEA = { bob: 0.035, roll: 0.035, ms: 1300 };
/** Uppoaminen ja veteen siirtymisen loiskahdus millisekunteina. */
const SINK_MS = 1700, SPLASH_MS = 520;
/** Bruten katapultti on korkea linko, Noblen matala. */
const isSling = (kind: UnitKind, faction: Faction): boolean => kind === 'catapult' && faction === 'brute';
const topOf = (kind: UnitKind, faction: Faction, rowing = false): number => (rowing ? ROW_TOP : isSling(kind, faction) ? 2.55 : TOP[kind]);
/** Näkymättömän oman joukon peittävyys, reunuksen väri ja vahvuus. */
const CLOAK = { body: 0.4, tint: 0x9fe0ff, edge: 1 } as const;
const ALLY = { alpha: 0.82 } as const; // liittolaisen kummitteleva vartalo; kuva vaalennetaan atlaksessa (Art.pale)
const DARK = 0x35175c; // hallinnan violetti
/** Näkymättömyyden aika: palkki kunnon alla, sama sininen kuin paneelissa (--vesi-sininen), ja sekunnit palkkien päällä, jos ne ovat luettavan kokoisia. */
const CLOAK_TIME = { fill: 0x4f80b4, step: 0.21, text: 0.46, minPx: 9 } as const;
/** Liikkeen tahti millisekunteina, hypyn korkeus ja keinunta. Pyörillä kulkevat vain tärisevät. */
const WALK = { ms: 88, hop: 0.09, sway: 0.065 };
const GAIT: Partial<Record<UnitKind, typeof WALK>> = {
  minicommander: { ms: 68, hop: 0.12, sway: 0.06 }, scout: { ...WALK, ms: 62 }, messenger: { ...WALK, ms: 62 }, cavalry: { ms: 70, hop: 0.12, sway: 0.06 }, giant: { ms: 190, hop: 0.1, sway: 0.05 },
  catapult: { ms: 45, hop: 0.03, sway: 0.012 }, mole: { ms: 34, hop: 0.03, sway: 0.01 }, flyingWagon: { ms: 420, hop: 0.1, sway: 0.03 },
  shieldBearer: { ms: 112, hop: 0.07, sway: 0.055 }, centaur: { ms: 70, hop: 0.12, sway: 0.05 }, powderCart: { ms: 52, hop: 0.03, sway: 0.016 },
  skeleton: { ms: 76, hop: 0.08, sway: 0.09 }, skeletonArcher: { ms: 76, hop: 0.08, sway: 0.09 }, skeletonRider: { ms: 66, hop: 0.12, sway: 0.07 },
  pigeon: { ms: 180, hop: 0.06, sway: 0.05 }, griffinRider: { ms: 300, hop: 0.07, sway: 0.035 },
  scoutPlane: { ms: 420, hop: 0.09, sway: 0.05 },
  fighter: { ms: 240, hop: 0.07, sway: 0.035 }, bomber: { ms: 380, hop: 0.08, sway: 0.025 }, airTransport: { ms: 560, hop: 0.09, sway: 0.015 },
};
/** Hahmon keskikohta ruutuina paikan yläpuolella: tähän hiirellä osutaan. Laivaan osuu myös rungosta. */
export const bodyHeight = (kind: UnitKind, faction: Faction, low = false): number =>
  isShip(kind) ? topOf(kind, faction) * 0.3 : topOf(kind, faction) * 0.5 + (low ? 0 : ALTITUDE[kind] ?? 0) - 0.3; // low = merkintä tai laskeutunut on maassa
/** Paljonko hahmon osuma-alue jatkuu keskikohdasta ylös ja alas ruutuina. Rakennuksen vieressä osumasäde on 0,45 ruutua, ja silläkin osuu päätä myöten. */
export const bodyReach = (kind: UnitKind, faction: Faction): number => (isShip(kind) ? topOf(kind, faction) * 0.32 : Math.max(0, topOf(kind, faction) * 0.5 - 0.45));
/** Kyydissä olevien määrästä laivan kannella näkyvä taso 0..CREW_LEVELS. */
export const crewLevel = (aboard: number): number => (aboard <= 0 ? 0 : Math.min(CREW_LEVELS, 1 + Math.floor((aboard - 1) / 3.4)));

/** Lingon heitto millisekunteina: varsi singahtaa ylös, jää hetkeksi keinumaan ja vinssataan takaisin alas. */
const SWING_UP = 120, SWING_REST = 330, SWING_BACK = 1500, SLING_TIP = 2.75;
/** Näin kauan lyönnin jälkeen työläinen pitää kirvestä kädessä (lyöntien väli on 1,5 s). */
const AXE_MS = 2500;
/** Varren asento, kun laukaisusta on kulunut ms. null = varsi on alhaalla ja kivi lingossa. */
export function swingPose(ms: number): number | null {
  const last = SWINGS - 1;
  if (ms < 0 || ms >= SWING_UP + SWING_REST + SWING_BACK) return null;
  if (ms < SWING_UP) return Math.min(last, 1 + Math.floor((ms / SWING_UP) ** 1.4 * last));
  const rest = ms - SWING_UP;
  if (rest < SWING_REST) return rest > 90 && rest < 200 ? last - 1 : last;
  return Math.max(0, last - 1 - Math.floor(((rest - SWING_REST) / SWING_BACK) * last));
}

// Otteen ja olan paikat ruutuina jaloista, katse oikealle. Samat kohdat kuin piirroksessa.
const HAND = { x: 0.29, y: -0.46 }, KING_HAND = { x: 0.72, y: -0.72 };
const LOAD = { gold: { x: -0.24, y: -0.5 }, wood: { x: -0.2, y: -0.42 } } as const;

function sprite(art: Art, name: ArtName, scale = 1): Sprite {
  const p = art.get(name), s = new Sprite(p.texture);
  s.anchor.set(p.ax, p.ay);
  s.scale.set((p.w * U * scale) / p.texture.width);
  return s;
}

type InView = (x: number, y: number) => boolean;
interface Disc { x: number; y: number; r: number }
interface Box { x0: number; y0: number; x1: number; y1: number }

const SAG = 0.02; // ympyrä piirretään monikulmiona, joten reuna on aavistuksen kaarta sisempänä
const ends = new Float64Array(24); // discsFor: x, y -pareja
/** Ympyrät, joiden yhteinen ala laatikon sisällä on sama kuin kaikkien. null = laatikko on kokonaan jonkin ympyrän sisällä. */
export function discsFor(b: Box, lights: readonly Disc[]): Disc[] | null {
  const near: { l: Disc; depth: number }[] = [], cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  for (const l of lights) {
    const dx = Math.max(l.x - b.x0, b.x1 - l.x), dy = Math.max(l.y - b.y0, b.y1 - l.y), r = l.r - SAG;
    if (r > 0 && dx * dx + dy * dy <= r * r) return null;
    const nx = l.x - Math.max(b.x0, Math.min(b.x1, l.x)), ny = l.y - Math.max(b.y0, Math.min(b.y1, l.y));
    if (nx * nx + ny * ny <= l.r * l.r) near.push({ l, depth: l.r - Math.hypot(l.x - cx, l.y - cy) });
  }
  // Pisimmälle laatikkoon ulottuva ensin: ympyrä, jonka osuus laatikosta jää toisen sisään, ei lisää mitään.
  near.sort((p, q) => q.depth - p.depth);
  const out: Disc[] = [];
  for (const { l } of near) {
    // Osuuden kulmat: laatikon kulmat ympyrän sisällä ja kaaren leikkaukset laatikon sivuihin. Kaukaisin kohta toisesta ympyrästä on
    // jokin niistä tai kaaren vastakkainen puoli.
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const x = i & 1 ? b.x1 : b.x0, y = i & 2 ? b.y1 : b.y0;
      if ((x - l.x) ** 2 + (y - l.y) ** 2 <= l.r * l.r) { ends[n++] = x; ends[n++] = y; }
    }
    for (let i = 0; i < 4; i++) {
      const x = i & 1 ? b.x1 : b.x0, y = i & 1 ? b.y1 : b.y0, side = i & 2 ? 1 : -1;
      const h = l.y + side * Math.sqrt(l.r * l.r - (x - l.x) ** 2), w = l.x + side * Math.sqrt(l.r * l.r - (y - l.y) ** 2); // NaN = ei leikkausta
      if (h >= b.y0 && h <= b.y1) { ends[n++] = x; ends[n++] = h; }
      if (w >= b.x0 && w <= b.x1) { ends[n++] = w; ends[n++] = y; }
    }
    let covered = false;
    for (let k = 0; k < out.length && !covered; k++) {
      const o = out[k], r2 = (o.r - SAG) ** 2;
      let i = 0;
      while (i < n && (ends[i] - o.x) ** 2 + (ends[i + 1] - o.y) ** 2 <= r2) i += 2;
      if (i < n) continue;
      const dx = l.x - o.x, dy = l.y - o.y, d = Math.hypot(dx, dy), q = d > 0 ? l.r / d : 0, fx = l.x + dx * q, fy = l.y + dy * q;
      covered = d + l.r <= o.r - SAG || (d > 0 && (fx < b.x0 || fx > b.x1 || fy < b.y0 || fy > b.y1));
    }
    if (!covered) out.push(l);
  }
  return out;
}

/** Hahmon kuva, jonka syvyys (y ruutuina) viedään Pixin zIndexiin vasta, kun järjestys muuttuu (settleDepths). */
export class Placed extends Container { depth = 0; }

/**
 * Järjestää kerroksen syvyyden mukaan. zIndexin asetus rakennuttaa Pixin koko piirtolistan uudelleen, ja liikkuvan joukon syvyys
 * muuttuu joka kuvassa, joten se asetetaan vain, kun järjestys muuttuu tai kerros järjestetään muutenkin (uusi hahmo tai rakennus).
 */
export function settleDepths(layer: Container): void {
  const all = layer.children;
  let ordered = !layer.sortDirty;
  for (let i = 0, last = -Infinity; ordered && i < all.length; i++) {
    const c = all[i]!, d = c instanceof Placed ? c.depth : c.zIndex;
    if (d < last) ordered = false;
    last = d;
  }
  if (!ordered) for (const c of all) if (c instanceof Placed) c.zIndex = c.depth;
}

export class Figure {
  readonly root = new Placed();
  /** Kuntopalkki ja merkki. Maan alla olevalla ne ovat omassa kerroksessaan puiden päällä (UnitLayer.status). */
  readonly status = new Placed();
  private shadow: Sprite;
  private ring: Sprite;
  private body: Sprite;
  private badge: Sprite;
  private hpBack: Sprite;
  private hpFill: Sprite;
  private tool: Sprite | null = null;   // luodaan vain niille, jotka tarvitsevat
  private chips: Sprite | null = null;
  private load: Sprite | null = null;
  private sign: Sprite | null = null;   // vakoojan naamio
  private aura: Sprite | null = null;   // näkymättömän reunus
  private veil: { back: Sprite; fill: Sprite; text: Text; seconds: number } | null = null; // näkymättömyyden jäljellä oleva aika
  private grip: { ring: Sprite; mark: Sprite; arc: Graphics; key: number } | null = null; // hallittu yksikkö
  private wall: Graphics | null = null;  // kilpimuurin kaari jaloissa
  private daze: Graphics | null = null;  // tainnutetun tähdet pään päällä
  private ripple: Sprite | null = null; // vesirengas laivan ja veneen alla
  private wake: Sprite | null = null;   // vana laivan perässä
  private rowing: boolean | null = null;
  private splash = -1e9;                // hetki, jolloin joukko siirtyi veneeseen tai maihin
  private sinkY: number | null = null;  // vartalon korkeus uppoamisen alkaessa
  private sinkSY: number | null = null; // vartalon pystymittakaava uppoamisen alkaessa
  private rippleX = 0;                  // vesirenkaan leveyskerroin viimeksi
  ship = false;
  kind: UnitKind | null = null;         // viimeksi piirretty laji (laivan tykin tehoste)
  blown = false;                        // tulilaiva räjähti: katoaa heti eikä uppoa
  private dived: boolean | null = null; // sukellusvene sukelluksissa viime kuvassa
  private banner: Sprite | null = null; // kuninkaan viiri kuljetuksen mastossa
  private mimic: { box: Container; pic: Sprite; name: string } | null = null; // miltä valejoukko näyttää
  burrowed = false;
  lift = 0;                             // lentokorkeus ruutuina
  private lifted = NaN;                 // milloin korkeus viimeksi päivitettiin
  sling = false;                        // Bruten linko, jonka varsi heilahtaa laukaisussa
  private badgeName = '';
  private bodyName = '';
  private wading = false;             // vartalon kuva on leikattu vyötäröstä
  private pale = false;               // kuva on liittolaisen vaalennettu
  private face = 1;
  private w = 1;
  private lastSeen = { x: NaN, y: NaN };
  lunge = { born: -1e9, dx: 0, dy: 0 };
  hurt = -1e9;
  pos: Vec = { x: 0, y: 0 };
  stillSince = 0;           // hetki, josta alkaen yksikkö on seissyt
  target: Vec | null = null; // mitä työläinen hakkaa
  targetAt = -1e9;
  gone = 0;                 // hetki, jolloin yksikkö katosi näkyvistä
  hp = 1;                   // viimeksi nähty kuntoprosentti (uppoava laiva)
  sinks = false;            // katoaminen näytetään uppoamisena
  struck = -Infinity;       // milloin laivaan viimeksi osui

  /** Piirroksen leveys ruutuina. */
  get width(): number { return this.w; }
  private clipMask: Graphics | null = null;
  /**
   * Leveä vihollinen (laiva, ilmakuljetus) näkyvyyden reunalla: kuva rajataan valojen ympyröihin, jottei se
   * leviä tutkimattoman pergamentin päälle. lights = näkyvän alueen ympyrät ruutuina, null = ei rajausta.
   * Suuressa taistelussa valoja on satoja, joten ympyröistä piirretään vain ne, jotka vaikuttavat tähän kuvaan.
   */
  clip(lights: readonly Disc[] | null): void {
    const discs = lights?.length ? discsFor(this.extent(), lights) : null;
    if (!discs) {
      if (this.clipMask) { this.root.mask = null; this.clipMask.destroy(); this.clipMask = null; }
      return;
    }
    const g = this.clipMask ??= this.root.addChild(new Graphics());
    g.clear();
    // Maskin piirros on hahmon omissa koordinaateissa: hahmo on siirretty ja kauempaa katsottuna suurennettu.
    const k = this.root.scale.x || 1, ox = this.root.position.x, oy = this.root.position.y;
    for (const l of discs) g.circle((l.x * U - ox) / k, (l.y * U - oy) / k, (l.r * U) / k);
    g.fill(0xffffff);
    this.root.mask = g;
  }
  /** Laatikko (ruutuina), jonka sisään hahmon jokainen näkyvä osa mahtuu missä tahansa asennossa. */
  private extent(): Box {
    const at = this.root.position, k = this.root.scale.x, b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const add = (list: readonly Container[]): void => {
      for (const c of list) {
        if (c === this.status) { add(c.children); continue; }
        if (!c.visible || c === this.clipMask) continue;
        const q = (c as Sprite | Graphics).bounds;
        const r = Math.hypot(Math.max(-q.minX, q.maxX) * c.scale.x, Math.max(-q.minY, q.maxY) * c.scale.y) + 1;
        b.x0 = Math.min(b.x0, c.x - r); b.x1 = Math.max(b.x1, c.x + r); b.y0 = Math.min(b.y0, c.y - r); b.y1 = Math.max(b.y1, c.y + r);
      }
    };
    add(this.root.children);
    return { x0: (at.x + b.x0 * k) / U, y0: (at.y + b.y0 * k) / U, x1: (at.x + b.x1 * k) / U, y1: (at.y + b.y1 * k) / U };
  }

  constructor(private art: Art, readonly id: number) {
    this.shadow = sprite(art, 'shadow');
    this.ring = sprite(art, 'ring');
    this.body = new Sprite();
    this.badge = new Sprite();
    this.hpBack = sprite(art, 'white'); this.hpFill = sprite(art, 'white');
    this.hpBack.tint = 0x2a1a0e;
    this.hpBack.anchor.set(0.5); this.hpFill.anchor.set(0, 0.5);
    this.status.addChild(this.hpBack, this.hpFill, this.badge);
    this.root.addChild(this.shadow, this.ring, this.body, this.status);
  }
  destroy(): void {
    if (this.status.parent !== this.root) this.status.destroy({ children: true });
    this.root.destroy({ children: true });
  }
  /** Siirtää palkit kerrokseen over tai takaisin hahmoon (null). */
  raise(over: Container | null): void {
    const to = over ?? this.root, s = this.status;
    if (s.parent === to) return;
    to.addChild(s);
    if (!over) { s.position.set(0); s.scale.set(1); s.alpha = 1; s.visible = true; }
  }
  /** Omassa kerroksessaan palkit seuraavat hahmoa. */
  private follow(): void {
    const s = this.status, r = this.root;
    if (s.parent === r) return;
    s.position.copyFrom(r.position); s.scale.copyFrom(r.scale);
    s.alpha = r.alpha; s.visible = r.visible; s.depth = r.depth;
  }
  show(on: boolean): void { this.root.visible = on; this.follow(); }
  fade(alpha: number): void { this.root.alpha = alpha; this.follow(); }

  set(o: {
    kind: UnitKind; faction: Faction; burrowed?: boolean; look: 'own' | 'enemy' | 'ghost' | 'mark'; color?: number; x: number; y: number; dx: number; dy: number; alpha: number;
    ally?: boolean;                                    // liittolaisen joukko: vaalea ja läpikuultava (kummitteleva)
    selected?: boolean; hp?: number; badge?: 'question' | 'scroll' | 'stop' | ''; now: number; tilePx: number;
    work?: Job | null; job?: Job | null; carrying?: OwnView['carrying'];
    hidden?: OwnView['hidden']; grip?: number | null; // grip = hallinnan jäljellä oleva osuus 0..1
    cloakTicks?: number | null;                        // näkymättömyyttä jäljellä askelina, null = ei tiedossa olevaa loppua
    rowing?: boolean; crew?: number;                   // soutaa veneessä; laivan kannella näkyvä kuorma 0..CREW_LEVELS
    landed?: boolean;                                  // griippi lepää maassa siivet supussa
    submerged?: boolean; king?: boolean;               // oma tai liittolaisen sukellusvene sukelluksissa; kuningas kyydissä
    wading?: boolean;                                  // kahlaa rantavedessä: näkyy vyötäröstä ylöspäin
    wall?: boolean; stunned?: boolean;                 // kilpimuuri ylhäällä; tainnutettu juuri nyt
  }): void {
    const live = o.look === 'own' || o.look === 'enemy';
    this.kind = o.kind;
    const dived = !!o.submerged && o.kind === 'submarine';
    this.dived = dived;
    const work = o.work ?? null, under = !!o.burrowed, gait = GAIT[o.kind] ?? WALK, ship = isShip(o.kind), rowing = !!o.rowing && canRow(o.kind), wet = ship || rowing;
    this.ship = ship;
    const wading = !!o.wading && !wet && !under && !ALTITUDE[o.kind] && live;
    if (this.rowing !== null && (this.rowing !== rowing || this.wading !== wading)) this.splash = o.now;
    this.rowing = rowing;
    this.burrowed = under;
    const high = o.look === 'mark' || o.landed ? 0 : ALTITUDE[o.kind] ?? 0, climb = (o.now - this.lifted) * CLIMB; // laskeutuminen ja nousu näkyvät liukuna
    this.lift = climb >= 0 ? Math.max(this.lift - climb, Math.min(this.lift + climb, high)) : high;
    this.lifted = o.now;
    this.sling = isSling(o.kind, o.faction);
    const swing = this.sling && live ? swingPose(o.now - this.lunge.born) : null;
    const wing = live && !o.landed && flaps(o.kind, o.faction) ? flapPhase(o.kind, o.now, hash(this.id, 8)) : null;
    const plain: ArtName = swing !== null ? `unit.catapult.brute.swing.${swing}.${o.look === 'enemy' ? 'enemy' : 'own'}`
      : wing !== null && flaps(o.kind, o.faction) ? flapArt(o.kind, o.faction, flapFrame(wing), o.look === 'enemy' ? 'enemy' : 'own') : o.landed && o.kind === 'griffinRider' ? `unit.griffinRider.landed.${o.look}` : under ? `unit.mole.under.${o.look === 'ghost' ? 'ghost' : 'own'}` : work && o.kind === 'worker' ? `unit.worker.${o.faction}.busy${o.look === 'enemy' ? '.enemy' : ''}`
      : o.kind === 'worker' && (o.look === 'own' || o.look === 'enemy') && o.now - this.lunge.born < AXE_MS ? `unit.worker.${o.faction}.wood.${o.look}` // taistelee kirveellä
      : o.kind === 'worker' && o.job && o.job !== 'gold' && o.look !== 'mark' ? `unit.worker.${o.faction}.${o.job === 'wood' ? 'wood' : 'build'}.${o.look}`
      : rowing ? `unit.${o.kind as 'scout' | 'messenger'}.${o.faction}.row${live && Math.abs(o.dx) + Math.abs(o.dy) > 0.004 && Math.floor(o.now / 380 + hash(this.id, 7) * 2) % 2 ? 1 : 0}${o.crew && o.kind === 'scout' ? '.pupil' : ''}.${o.look}` as ArtName
      : dived ? 'unit.submarine.dived'
      : ship && live && o.crew ? `unit.${o.kind as 'transportShip'}.${o.faction}.${o.look === 'enemy' ? 'enemy' : 'own'}.crew${o.crew}` : unitArt(o.kind, o.faction, o.look);
    const name = teamArt(plain, o.color); // omistajan aulaväri; ilman sitä oma sininen ja vihollinen punainen
    const pale = !!o.ally;
    if (name !== this.bodyName || pale !== this.pale || wading !== this.wading) {
      this.bodyName = name; this.pale = pale; this.wading = wading;
      const p = pale ? this.art.pale(name) : this.art.get(name);
      const shown = wading ? waistUp(p) : p;
      this.body.texture = shown.texture; this.body.anchor.set(shown.ax, shown.ay); this.w = p.w;
    }
    // Kaukaa katsottuna pienet suurennetaan luettaviksi, isot vähemmän.
    const k = Math.max(1, (MIN_PX / (o.tilePx * 1.7)) * Math.min(1, 1.9 / this.w) ** 0.5);
    this.pos = { x: o.x, y: o.y };
    this.root.position.set(o.x * U, (o.y + (under ? 0.1 : 0.3)) * U);
    this.root.scale.set(k);
    this.root.alpha = o.alpha;
    this.root.depth = o.y;
    this.follow();

    const moving = live && Math.abs(o.dx) + Math.abs(o.dy) > 0.004;
    if (Math.abs(o.dx) > 0.008) this.face = Math.sign(o.dx);
    if (!Number.isFinite(this.lastSeen.x)) this.face = o.dx < 0 ? -1 : 1;
    this.lastSeen = { x: o.x, y: o.y };

    // Kävelyn keinunta ja iskun nytkähdys
    let bx = 0, by = 0, rot = 0;
    if (wet && live) { // laiva ja vene keinuvat aalloilla, liikkeessä keula nousee hieman
      const t = o.now / SEA.ms + hash(this.id, 3) * 6, k = rowing ? 1.6 : 1;
      by = Math.sin(t * 2.1) * SEA.bob * k; rot = Math.sin(t) * SEA.roll * k - (moving ? 0.02 * this.face : 0);
    } else if (moving) {
      const t = o.now / gait.ms + hash(this.id, 3) * 6, m = under ? 0.35 : 1;
      by = -Math.abs(Math.sin(t)) * gait.hop * m; rot = Math.sin(t) * gait.sway * m;
    } else if (live && !wet) by = Math.sin(o.now / 620 + hash(this.id, 5) * 6) * 0.012;
    if (this.lift) by = -this.lift + Math.sin(o.now / 700 + hash(this.id, 5) * 6) * 0.09 * Math.min(1, this.lift) - (wing === null ? 0 : flapLift(wing) * FLAP_RISE);
    const l = (o.now - this.lunge.born) / LUNGE_MS;
    if (l >= 0 && l < 1) {
      const s = Math.sin(l * Math.PI) * 0.34;
      bx += this.lunge.dx * s; by += this.lunge.dy * s; rot += this.face * Math.sin(l * Math.PI) * (this.sling ? 0.05 : 0.2); // korkea linko ei saa kaatuilla
    }
    if (work) { // kohotus hitaasti, isku nopeasti
      const t = (o.now / SWING_MS[work] + hash(this.id, 6)) % 1;
      const up = t < 0.55 ? 0.5 - 0.5 * Math.cos((t / 0.55) * Math.PI) : t < 0.68 ? 1 - ((t - 0.55) / 0.13) ** 2 : 0;
      if (this.target && Math.abs(this.target.x - o.x) > 0.2) this.face = Math.sign(this.target.x - o.x);
      by = -0.05 * up; bx = this.face * (0.06 - 0.12 * up); rot = this.face * (0.1 - 0.2 * up);
      const king = o.kind === 'commander', hand = king ? KING_HAND : HAND, s = this.tool ??= this.extra();
      const p = this.art.get(`tool.${TOOLS[work]}`), k = ((p.w * U) / p.texture.width) * (king ? 1.15 : 1);
      s.texture = p.texture; s.anchor.set(p.ax, p.ay);
      s.position.set((bx + this.face * hand.x) * U, (by + hand.y) * U);
      s.scale.set(k * this.face, k);
      s.rotation = this.face * (1.35 - (work === 'gold' || work === 'wood' ? 2.15 : 1.6) * up);
      const c = this.chips ??= this.extra(), q = this.art.get(`chips.${CHIPS[work]}`), fly = (t - 0.68) / 0.3;
      c.visible = fly > 0 && fly < 1;
      c.texture = q.texture; c.anchor.set(q.ax, q.ay);
      c.position.set((bx + this.face * (hand.x + 0.55)) * U, (hand.y + 0.1 + 0.22 * fly * fly) * U);
      c.scale.set(((q.w * U) / q.texture.width) * (0.5 + 0.7 * fly)); c.alpha = 1 - fly * fly;
    } else if (this.chips) this.chips.visible = false;
    if (this.tool) this.tool.visible = !!work;
    if (o.carrying) {
      const s = this.load ??= this.extra(), p = this.art.get(`carry.${o.carrying}.${live ? 'own' : 'ghost'}`), at = LOAD[o.carrying], k = (p.w * U) / p.texture.width;
      s.texture = p.texture; s.anchor.set(p.ax, p.ay);
      s.position.set((bx + this.face * at.x) * U, (by + at.y) * U); s.scale.set(k * this.face, k); s.rotation = rot * 1.3;
    }
    if (this.load) this.load.visible = !!o.carrying;

    const scale = (this.w * U) / this.body.texture.width;
    const squash = moving || work || wet ? 0 : live ? Math.sin(o.now / 620 + hash(this.id, 5) * 6) * 0.012 : 0;
    this.body.position.set(bx * U, by * U);
    this.body.rotation = rot;
    this.body.scale.set(scale * this.face, scale * (1 + squash));
    const hit = (o.now - this.hurt) / 160;
    this.body.tint = hit >= 0 && hit < 1 ? 0xff8f78 : 0xffffff;

    const ghost = o.ally ? ALLY.alpha : 1; // kummitteleva liittolainen: vartalo, varjo ja työkalut läpikuultavina, palkit ja kehät ennallaan
    this.body.alpha = (o.hidden ? CLOAK.body : 1) * ghost;
    if (this.tool) this.tool.alpha = ghost;
    if (this.load) this.load.alpha = ghost;
    if (this.chips?.visible) this.chips.alpha *= ghost;
    if (o.hidden) this.edge(name, bx, by, rot, 1 + squash, o.now);
    if (this.aura) this.aura.visible = !!o.hidden;
    if (o.grip != null) this.hold(o.grip, topOf(o.kind, o.faction), o.now);
    if (this.grip) this.grip.ring.visible = this.grip.mark.visible = this.grip.arc.visible = o.grip != null;

    this.water(o.now, live, wet || wading, ship, moving ? Math.hypot(o.dx, o.dy) : 0, dived);
    this.shadow.visible = (live || this.lift > 0) && !under && !wet && !wading;
    this.shadow.scale.set((this.w * 0.72 * U) / 64);
    this.shadow.alpha = (this.lift ? 0.85 : 1) * (o.hidden ? 0.5 : 1) * ghost;
    const teamTint = o.color !== undefined ? PLAYER_COLORS[o.color % PLAYER_COLORS.length] : undefined;
    this.ring.visible = !!o.selected || teamTint !== undefined;
    if (this.ring.visible) {
      const r = this.art.get('ring');
      this.ring.scale.set((r.w * U * Math.max(1, this.w * 0.59)) / r.texture.width);
      this.ring.tint = o.selected ? (live ? 0xfff07a : 0xf4dfa6) : (teamTint ?? 0xfff07a);
      this.ring.alpha = o.selected ? 1 : o.look === 'mark' ? 0.55 : 0.85;
    }

    const top = (under ? -1.05 : dived ? -0.55 : -topOf(o.kind, o.faction, rowing)) - this.lift - 0.06;
    const hp = o.hp ?? 1, bar = hp > 0 && (dived ? !!o.selected : hp < 0.999 || !!o.selected);
    this.flag(!!o.king && ship, top, by, o.now);
    this.shieldArc(!!o.wall && o.look !== 'mark', live);
    this.stars(!!o.stunned && live, top, o.now);
    this.hpBack.visible = this.hpFill.visible = bar && o.look !== 'mark';
    const w = Math.max(0.95, Math.min(2, this.w * 0.64)) * U, h = 0.15 * U;
    const timed = this.cloakTime(o.cloakTicks ?? 0, top * U, w, h, bar ? CLOAK_TIME.step : 0, o.tilePx * k);
    if (bar) {
      const y = (top - (timed ? CLOAK_TIME.step : 0)) * U; // aikapalkki on kunnon alla, joten kunto väistää ylös
      this.hpBack.position.set(0, y); this.hpBack.scale.set((w + 3) / 8, (h + 3) / 8);
      this.hpFill.position.set(-w / 2, y); this.hpFill.scale.set((w * Math.min(1, hp)) / 8, h / 8);
      this.hpFill.tint = !live ? 0xb59c6c : hp > 0.55 ? 0x6cae3e : hp > 0.28 ? 0xe2a52b : 0xd0402a;
    }

    const badge = o.badge ?? '';
    if (badge !== this.badgeName) {
      this.badgeName = badge;
      if (badge) { const p = this.art.get(`badge.${badge}`); this.badge.texture = p.texture; this.badge.anchor.set(0.5); }
    }
    this.badge.visible = !!badge;
    if (badge) {
      this.badge.position.set(Math.min(0.8, this.w * 0.36) * U, (top + 0.2 + Math.sin(o.now / 330) * 0.03) * U);
      this.badge.scale.set((0.66 * U) / this.badge.texture.width);
    }
  }

  /** Kilpimuuri: teräskaari kilpimiehen jaloissa katsesuuntaan. */
  private shieldArc(on: boolean, live: boolean): void {
    if (!on) { if (this.wall) this.wall.visible = false; return; }
    const g = this.wall ??= (() => {
      const a = new Graphics();
      for (const [width, color] of [[0.17, 0x2a1a0e], [0.1, 0xdfe6ee]] as const) {
        a.moveTo(0.12 * U, -0.4 * U).quadraticCurveTo(0.95 * U, 0, 0.12 * U, 0.4 * U).stroke({ width: width * U, color, cap: 'round' });
      }
      this.root.addChildAt(a, this.root.getChildIndex(this.body)); // piirroksen taakse
      return a;
    })();
    g.visible = true;
    g.position.set(this.face * 0.25 * U, -0.05 * U);
    g.scale.x = this.face;
    g.alpha = live ? 0.95 : 0.5;
  }

  /** Tainnutetun pään ympäri kiertää kolme tähteä. */
  private stars(on: boolean, top: number, now: number): void {
    if (!on) { if (this.daze) this.daze.visible = false; return; }
    const g = this.daze ??= this.status.addChild(new Graphics());
    g.visible = true;
    g.clear();
    for (let i = 0; i < 3; i++) {
      const a = now / 260 + (i * Math.PI * 2) / 3, r = (0.13 + 0.03 * Math.sin(a)) * U;
      g.star(Math.cos(a) * 0.42 * U, (top + 0.3 + Math.sin(a) * 0.13) * U, 5, r, r * 0.45, a);
    }
    g.fill(0xffe066).stroke({ width: 0.03 * U, color: 0x5a3a10 });
  }

  /** Kuninkaan viiri laivan yllä: näkyy omistajalle ja liittolaiselle, kun kuningas on kyydissä. */
  private flag(on: boolean, top: number, by: number, now: number): void {
    if (!on) { if (this.banner) this.banner.visible = false; return; }
    const s = this.banner ??= this.root.addChild(sprite(this.art, 'badge.king'));
    s.visible = true;
    s.position.set(-this.face * Math.min(0.5, this.w * 0.14) * U, (top - 0.05 + by) * U);
    s.rotation = Math.sin(now / 520 + this.id) * 0.06;
  }

  /** Vesirengas laivan tai veneen alla, vana liikkuvan laivan perässä ja loiskahdus veteen siirryttäessä. Sukelluksissa vain heikko vana. */
  private water(now: number, live: boolean, wet: boolean, ship: boolean, speed: number, dived = false): void {
    const splash = (now - this.splash) / SPLASH_MS, splashing = splash >= 0 && splash < 1;
    if ((wet && live) || splashing) {
      const r = this.ripple ??= this.under(), p = this.art.get('ripple'), size = ship ? this.w * 0.82 : 1.25;
      r.texture = p.texture; r.anchor.set(p.ax, p.ay); r.visible = true;
      const grow = splashing ? 1 + splash * 0.9 : 1 + 0.04 * Math.sin(now / 500 + this.id);
      r.scale.set((size * U * grow) / p.texture.width, (size * U * grow * (ship ? 0.62 : 0.8)) / p.texture.width);
      this.rippleX = r.scale.x;
      r.position.set(0, -0.02 * U);
      r.alpha = (splashing ? 1 - splash : ship ? 0.85 : 0.7) * (dived ? 0.35 : 1);
    } else if (this.ripple) this.ripple.visible = false;
    const going = ship && live && speed > 0.004;
    if (going) {
      const s = this.wake ??= this.under(), p = this.art.get(`wake.${Math.floor(now / 170 + this.id) % WAKES}`), k = (this.w * 0.7 * U) / p.texture.width;
      s.texture = p.texture; s.anchor.set(p.ax, p.ay); s.visible = true;
      s.position.set(-this.face * this.w * 0.3 * U, 0.02 * U);
      s.scale.set(k * this.face, k * 0.8);
      s.alpha = Math.min(1, speed * 12) * (dived ? 0.4 : 1);
    } else if (this.wake) this.wake.visible = false;
  }

  /** Sukellusveneen tila vaihtui tässä kuvassa: true = sukelsi, false = nousi pintaan, null = ei muutosta. */
  diveChange(submerged: boolean): boolean | null {
    return this.dived === null || this.dived === submerged ? null : submerged;
  }

  /** Laiva uppoaa: kallistuu, painuu veteen ja haalistuu. Palauttaa false, kun se on kadonnut. */
  sink(now: number, since: number): boolean {
    const t = (now - since) / SINK_MS;
    if (t >= 1 || this.blown) return false;
    this.sinkY ??= this.body.position.y;
    // Kolme tapaa upota: perä edellä, keula edellä tai kyljelleen kaatuen.
    const how = Math.floor(hash(this.id, 11) * 3), tip = Math.min(1, t * 1.6);
    this.body.rotation = how === 0 ? -this.face * 0.5 * tip : how === 1 ? this.face * 0.62 * tip : -this.face * 0.18 * tip;
    this.sinkSY ??= this.body.scale.y;
    if (how === 2) this.body.scale.y = this.sinkSY * (1 - 0.35 * tip);
    this.body.position.y = this.sinkY + (how === 1 ? 0.65 : 0.5) * U * t * t;
    this.body.alpha = 1 - t * t;
    for (const s of [this.hpBack, this.hpFill, this.badge, this.ring, this.wake, this.banner, this.veil?.back, this.veil?.fill, this.veil?.text]) if (s) s.visible = false;
    if (this.ripple) {
      this.ripple.visible = true;
      this.ripple.alpha = 1 - t;
      const k = 1 + t * 0.8; this.ripple.scale.set(this.rippleX * k, this.rippleX * k * 0.62);
    }
    return true;
  }

  /** Uusi kuva kaiken muun alle (vesi). */
  private under(): Sprite {
    const s = new Sprite();
    this.root.addChildAt(s, 0);
    return s;
  }

  /** Omistajalle näkyvä merkki: tämä vakooja on naamioitunut. */
  disguise(on: boolean): void {
    if (this.sign) this.sign.visible = on;
    else if (on) {
      const s = this.sign = sprite(this.art, 'badge.mask', 1.1);
      s.position.set(-0.62 * U, -1.12 * U); this.root.addChild(s);
    }
  }

  /** Näkymättömän reunus: sykkivä hohto vartalon takana. */
  private edge(name: ArtName, bx: number, by: number, rot: number, stretch: number, now: number): void {
    if (!this.aura) { this.aura = new Sprite(); this.root.addChildAt(this.aura, this.root.getChildIndex(this.body)); }
    const s = this.aura, p = this.art.aura(name), k = (p.w * U) / p.texture.width;
    s.texture = p.texture; s.anchor.set(p.ax, p.ay); s.tint = CLOAK.tint;
    s.position.set(bx * U, by * U); s.rotation = rot; s.scale.set(k * this.face, k * stretch);
    s.alpha = CLOAK.edge - 0.22 * (1 + Math.sin(now / 340 + this.id));
  }

  /** Vihollisen yksikkö pelaajan hallinnassa: violetti kehä maassa ja merkki, jota kiertävä kaari lyhenee ajan mukana. */
  private hold(part: number, top: number, now: number): void {
    const g = this.grip ??= { ring: this.root.addChildAt(sprite(this.art, 'ring.thrall'), 1), mark: this.root.addChild(sprite(this.art, 'badge.mind', 0.86)), arc: this.root.addChild(new Graphics()), key: -1 };
    const r = this.art.get('ring.thrall'), x = -Math.min(0.85, this.w * 0.4) * U, y = (-top - this.lift + 0.12) * U;
    g.ring.scale.set(((r.w * U * Math.max(1, this.w * 0.56)) / r.texture.width) * (1 + 0.03 * Math.sin(now / 260)));
    g.ring.alpha = 0.86 + 0.14 * Math.sin(now / 260);
    g.mark.position.set(x, y); g.mark.rotation = -now / 900; g.arc.position.set(x, y);
    const key = Math.ceil(Math.max(0, Math.min(1, part)) * 60);
    if (key === g.key) return;
    g.key = key;
    const R = 0.4 * U, a = -Math.PI / 2, b = a + (key / 60) * Math.PI * 2;
    g.arc.clear().circle(0, 0, R).stroke({ width: 5, color: DARK, alpha: 0.85 });
    if (key) g.arc.moveTo(Math.cos(a) * R, Math.sin(a) * R).arc(0, 0, R, a, b).stroke({ width: 2.8, color: key > 12 ? 0xe2c6ff : 0xff9ad0, cap: 'round' });
  }

  /** Näkymättömyyden palkki ja sekunnit. lift = kunnon palkille jäävä väli. Teksti piirretään uudelleen vain sekunnin vaihtuessa. Palauttaa, näkyykö palkki. */
  private cloakTime(ticks: number, y: number, w: number, h: number, lift: number, tilePx: number): boolean {
    if (ticks <= 0) {
      if (this.veil) this.veil.back.visible = this.veil.fill.visible = this.veil.text.visible = false;
      return false;
    }
    const v = this.veil ??= this.makeVeil();
    v.back.visible = v.fill.visible = true;
    v.back.position.set(0, y); v.back.scale.set((w + 3) / 8, (h + 3) / 8);
    v.fill.position.set(-w / 2, y); v.fill.scale.set((w * Math.min(1, ticks / (TPS * SPELLS.cloak.seconds))) / 8, h / 8);
    v.text.visible = CLOAK_TIME.text * tilePx >= CLOAK_TIME.minPx;
    if (!v.text.visible) return true;
    v.text.position.set(0, y - (lift + 0.1) * U);
    const seconds = Math.ceil(ticks / TPS);
    if (seconds !== v.seconds) { v.seconds = seconds; v.text.text = `${seconds} s`; }
    return true;
  }
  private makeVeil(): NonNullable<Figure['veil']> {
    const back = sprite(this.art, 'white'), fill = sprite(this.art, 'white');
    back.tint = 0x2a1a0e; back.anchor.set(0.5); fill.tint = CLOAK_TIME.fill; fill.anchor.set(0, 0.5);
    const size = 44, text = new Text({
      text: '',
      style: { fontFamily: TEXT_FONT, fontSize: size, fontWeight: '600', fill: '#fbf1d8', stroke: { color: '#2a1a0e', width: 9, join: 'round' } },
    });
    text.anchor.set(0.5, 1); text.scale.set((CLOAK_TIME.text * U) / size);
    this.status.addChild(back, fill, text); // maan alla olevan aika näkyy puiden päällä kuten kuntokin
    return { back, fill, text, seconds: -1 };
  }

  /** Oman valejoukon kupla: miltä joukolta se näyttää viholliselle. null = ei kuplaa. */
  pretend(kind: UnitKind | null, faction: Faction, own: UnitKind): void {
    if (this.mimic) this.mimic.box.visible = !!kind;
    if (!kind) return;
    if (!this.mimic) {
      const box = new Container(), pic = new Sprite();
      box.addChild(sprite(this.art, 'badge.looks', 1.22), pic); this.root.addChild(box);
      this.mimic = { box, pic, name: '' };
    }
    const m = this.mimic, name = unitArt(kind, faction, 'own');
    m.box.position.set(-0.78 * U, (-TOP[own] - 0.2) * U);
    if (name === m.name) return;
    m.name = name;
    const p = this.art.get(name), k = (1.02 * U) / Math.max(p.texture.width, p.texture.height);
    m.pic.texture = p.texture; m.pic.anchor.set(0.5, 0.5); m.pic.scale.set(k); m.pic.position.set(0, 0.02 * U);
  }

  /** Uusi kuva heti vartalon päälle, palkkien alle. */
  private extra(): Sprite {
    const s = new Sprite();
    this.root.addChildAt(s, this.root.getChildIndex(this.body) + 1);
    return s;
  }

  faceTo(dx: number): void { if (Math.abs(dx) > 0.05) this.face = Math.sign(dx); }
}

/** Lähin kaivos, puu, työmaa tai korjattava kone työläisen vierellä. */
/** Rakennus työn kohteena: oma, liittolaisen tai vihollisen. */
type Site = Pick<BuildingView, 'x' | 'y' | 'size' | 'progress' | 'hp' | 'maxHp'>;
/** Korjattava kone työn kohteena. */
type Machine = Pick<AllyView, 'kind' | 'x' | 'y' | 'hp' | 'maxHp'> & { burrowed?: boolean };
/** Paikallaan työmaalla seisova työläinen tai kuningas tekee työtään. Palauttaa näytettävän työn, kun kohde löytyy läheltä. */
function labour(f: Figure, u: { kind: UnitKind; x: number; y: number; px: number; py: number; state: UnitState; job?: Job | null; carrying?: OwnView['carrying'] }, live: boolean, now: number, find: (job: Job) => Vec | null): Job | null {
  const still = live && Math.abs(u.x - u.px) + Math.abs(u.y - u.py) < 0.004;
  if (!still) { f.stillSince = 0; f.target = null; f.targetAt = -1e9; } else f.stillSince ||= now;
  const job = u.job ?? null, work = still && now - f.stillSince > 90 && job && u.state !== 'fighting' && u.state !== 'blocked'
    && (u.kind === 'worker' || u.kind === 'commander') && (!u.carrying || job === 'build' || job === 'repair' || job === 'dismantle') ? job : null;
  if (work && now - f.targetAt > 1200) { f.targetAt = now; f.target = find(work); }
  return work && f.target ? work : null;
}
function workTarget(u: Vec, job: Job, tiles: Uint8Array, buildings: readonly Site[], own: readonly OwnView[], allyUnits: readonly Machine[]): Vec | null {
  let best: Vec | null = null, d = 2.4;
  if (job === 'build') {
    for (const b of buildings) {
      if (b.progress >= 1) continue;
      const q = Math.hypot(u.x - Math.max(b.x, Math.min(b.x + b.size, u.x)), u.y - Math.max(b.y, Math.min(b.y + b.size, u.y)));
      if (q < d) { d = q; best = { x: b.x + b.size / 2, y: b.y + b.size / 2 }; }
    }
    return best;
  }
  if (job === 'dismantle') { // purettava on valmis rakennus
    for (const b of buildings) {
      if (b.progress < 1) continue;
      const q = Math.hypot(u.x - Math.max(b.x, Math.min(b.x + b.size, u.x)), u.y - Math.max(b.y, Math.min(b.y + b.size, u.y)));
      if (q < d) { d = q; best = { x: b.x + b.size / 2, y: b.y + b.size / 2 }; }
    }
    return best;
  }
  if (job === 'repair') {
    for (const b of buildings) {
      if (b.progress < 1 || b.hp >= b.maxHp) continue;
      const q = Math.hypot(u.x - Math.max(b.x, Math.min(b.x + b.size, u.x)), u.y - Math.max(b.y, Math.min(b.y + b.size, u.y)));
      if (q < d) { d = q; best = { x: b.x + b.size / 2, y: b.y + b.size / 2 }; }
    }
    for (const o of own) {
      if (o.thrall || !isMachine(o.kind) || o.burrowed || o.hp <= 0 || o.hp >= o.maxHp) continue;
      const q = Math.hypot(o.x - u.x, o.y - u.y);
      if (q < d) { d = q; best = { x: o.x, y: o.y }; }
    }
    for (const a of allyUnits) {
      if (!isMachine(a.kind) || a.burrowed || a.hp <= 0 || a.hp >= a.maxHp) continue;
      const q = Math.hypot(a.x - u.x, a.y - u.y);
      if (q < d) { d = q; best = { x: a.x, y: a.y }; }
    }
    return best;
  }
  const n = mapSizeOf(tiles), code = job === 'gold' ? T.MINE : T.FOREST, cx = Math.floor(u.x), cy = Math.floor(u.y);
  for (let y = Math.max(0, cy - 2); y <= Math.min(n - 1, cy + 2); y++) for (let x = Math.max(0, cx - 2); x <= Math.min(n - 1, cx + 2); x++) {
    const q = Math.hypot(x + 0.5 - u.x, y + 0.5 - u.y);
    if (tiles[y * n + x] === code && q < d) { d = q; best = { x: x + 0.5, y: y + 0.5 }; }
  }
  return best;
}

const WAIST = 0.3, DEPTH = 0.36; // veden alla on näin suuri osa kuvasta, mutta enintään DEPTH ruutua: keihäs tekee kuvasta vartaloa korkeamman
const cuts = new WeakMap<Texture, { texture: Texture; ax: number; ay: number }>();
/** Kuva vyötäröstä ylöspäin: leikkauskohta on joukon paikassa, joten vartalo näyttää seisovan vedessä. */
function waistUp(p: { texture: Texture; ax: number; ay: number; w: number }): { texture: Texture; ax: number; ay: number } {
  let c = cuts.get(p.texture);
  if (!c) {
    const f = p.texture.frame, body = f.height * p.ay, h = Math.max(1, Math.round(body - Math.min(body * WAIST, (DEPTH * f.width) / p.w)));
    c = { texture: new Texture({ source: p.texture.source, frame: new Rectangle(f.x, f.y, f.width, h) }), ax: p.ax, ay: 1 };
    cuts.set(p.texture, c);
  }
  return c;
}

/** Onko kohta avovettä (jäällä kävellään). tiles puuttuu = ei tiedetä. */
function isSeaTile(tiles: Uint8Array | undefined, x: number, y: number): boolean {
  if (!tiles) return false;
  const n = mapSizeOf(tiles), tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= n || ty >= n) return false;
  const t = tiles[ty * n + tx];
  return t === T.WATER;
}

/** Hallinnan jäljellä oleva osuus, 1 = juuri alkanut. */
export const gripLeft = ({ until, total }: ThrallView, tick: number): number => Math.max(0, Math.min(1, (until - tick) / total));

/** Valojen reunan pehmeys ruutuina: maasto häivyttyy pergamenttiin suunnilleen tämän verran ympyrän ulkopuolella. */
const LIGHT_SOFT = 0.3;
/**
 * Valot, joihin leveä hahmo rajataan, kun se on näkyvän alueen reunalla. null = hahmo mahtuu valoon kokonaan
 * (tai on kapea, jolloin se näkyy kokonaan kuten muutkin joukot).
 */
function edgeLights(f: Figure, discs: () => readonly Disc[], light: LightField): Disc[] | null {
  const half = f.width / 2, { x, y } = f.pos;
  if (half < 0.8 || light.at(x, y) >= half + 0.6) return null;
  return discs().filter((l) => (l.x - x) ** 2 + (l.y - y) ** 2 < (l.r + half + 3) ** 2);
}

const STRUCK_MS = 400;     // näin tuore osuma tarkoittaa, että kadonnut laiva upposi
const STRUCK_REACH = 1.5;  // näin läheltä laivan keskipistettä osuma kuuluu laivalle

export class UnitLayer {
  /** Maan alla kulkevat M.O.L.E:t: puiden, vuorien ja rakennusten alla. Sillalla kuljetaan kantta pitkin (live). */
  readonly below = new Container({ sortableChildren: true });
  /** Maan alla kulkevien kuntopalkit ja merkit: puiden päällä, jotta oma M.O.L.E löytyy metsästäkin. */
  readonly status = new Container({ sortableChildren: true });
  readonly marks = new Container({ sortableChildren: true });
  readonly ghosts = new Container({ sortableChildren: true });
  readonly live = new Container({ sortableChildren: true });
  /** Lentävät: kaiken maassa olevan yläpuolella. */
  readonly air = new Container({ sortableChildren: true });
  readonly effects: Effects;
  private figures = new Map<string, Figure>();
  private hitTick = -1;
  /** Kutsutaan, kun kaikki samoihin kerroksiin piirtävät ovat valmiit (rakennukset ja miinatkin ovat kerroksessa live). */
  settle(): void { for (const l of [this.below, this.status, this.marks, this.ghosts, this.live, this.air]) settleDepths(l); }
  /** Tornin huippu, jos laukaus lähti tornista. Asetetaan tiedostossa renderer.ts. */
  towerTop: (from: Vec, to: Vec) => Vec | null = () => null;
  /** Onko kohta sillalla. Asetetaan tiedostossa renderer.ts. */
  onBridge: (x: number, y: number) => boolean = () => false;
  /** strict = osuma on rakennuksen ruuduissa. Palauttaa, osuiko rakennukseen. */
  onBuildingHit: (at: Vec, when: number, strict: boolean) => boolean = () => false;
  /** Kivi ravistaa osumakohdan ympärillä olevia puita. Asetetaan tiedostossa renderer.ts. */
  onTreeHit: (at: Vec, radius: number, when: number) => void = () => {};

  constructor(private art: Art) { this.effects = new Effects(art); }

  reset(): void {
    for (const f of this.figures.values()) f.destroy();
    this.figures.clear(); this.effects.reset(); this.hitTick = -1;
  }

  /** Maassa olevan kerros: maan alla oleva jää puiden alle, paitsi sillalla. */
  private ground(u: { x: number; y: number; burrowed: boolean }, open: Container): Container {
    return u.burrowed && !this.onBridge(u.x, u.y) ? this.below : open;
  }
  private figure(key: string, id: number, layer: Container): Figure {
    let f = this.figures.get(key);
    if (!f) { f = new Figure(this.art, id); this.figures.set(key, f); }
    if (f.root.parent !== layer) layer.addChild(f.root);
    f.raise(layer === this.below ? this.status : null);
    f.gone = 0;
    return f;
  }

  /** Näkymän ulkopuolella oleva hahmo jää piirtämättä. Palauttaa, tarvitseeko se päivittää. */
  private seen(f: Figure, at: Vec, inView: InView): boolean {
    const on = inView(at.x, at.y);
    f.show(on);
    if (!on) f.pos = { x: at.x, y: at.y };
    return on;
  }

  frame(view: GameView, alpha: number, selected: ReadonlySet<number>, light: LightField, tiles: Uint8Array, tilePx: number, now: number, inView: InView): void {
    const keep = new Set<string>();
    this.effects.wet = (x, y) => isSeaTile(tiles, x, y);
    let shone: Disc[] | null = null; // valot tässä kuvassa, lasketaan vasta tarvittaessa
    const discs = (): Disc[] => shone ??= view.lights.map((l) => ({ x: l.px + (l.x - l.px) * alpha, y: l.py + (l.y - l.py) * alpha, r: l.r + LIGHT_SOFT }));
    const kingShip = view.own.find((u) => u.kind === 'commander' && !u.thrall)?.aboard ?? 0;
    let ours: readonly Site[] | null = null; // omat ja liittolaisen rakennukset työn kohteiksi, kootaan vasta tarvittaessa
    const friendly = (): readonly Site[] => ours ??= view.allyBuildings.length ? [...view.buildings, ...view.allyBuildings] : view.buildings;
    for (const u of view.own) {
      if (u.aboard) continue; // kyydissä oleva näkyy kuljetuksen kannella
      const key = `o${u.id}`;
      keep.add(key);
      const known = this.figures.has(key), f = this.figure(key, u.id, u.live && ALTITUDE[u.kind] && !u.landed ? this.air : this.ground(u, u.live ? this.live : this.ghosts));
      if (known && u.live && u.burrowed !== f.burrowed) this.effects.burst({ x: u.x, y: u.y }, 1.2, now);
      if (known && u.live && u.kind === 'submarine') this.diving(f, !!u.submerged, u, now);
      if (!this.seen(f, u, inView)) { f.burrowed = u.burrowed; continue; }
      const age = Math.max(0, view.tick - u.seenAt) / MARK_FADE_TICKS;
      const work = labour(f, u, u.live, now, (job) => workTarget(u, job, tiles, friendly(), view.own, view.allyUnits));
      f.set({
        work, job: u.job, carrying: u.carrying,
        kind: u.kind, faction: u.thrall ? (u.thrall.faction ?? view.enemyFaction) : view.faction, burrowed: u.burrowed, look: !u.live ? 'ghost' : u.thrall ? 'enemy' : 'own', now, tilePx,
        color: u.thrall?.color ?? view.playerColor,
        hidden: u.hidden, cloakTicks: u.hiddenUntil ? u.hiddenUntil - view.tick : null, grip: u.thrall ? gripLeft(u.thrall, view.tick) : null,
        x: u.live ? u.px + (u.x - u.px) * alpha : u.x, y: u.live ? u.py + (u.y - u.py) * alpha : u.y,
        dx: u.live ? u.x - u.px : 0, dy: u.live ? u.y - u.py : 0,
        alpha: u.live ? 1 : 0.97 - 0.27 * Math.min(1, age),
        selected: selected.has(u.id), hp: u.maxHp > 0 ? u.hp / u.maxHp : 1,
        badge: u.missing ? 'question' : u.awaiting ? 'scroll' : u.state === 'blocked' ? 'stop' : '',
        rowing: !!u.rowing, wading: u.live && isSeaTile(tiles, u.x, u.y), crew: crewLevel(u.cargo?.length ?? 0), landed: !!u.landed, submerged: !!u.submerged && u.live, king: kingShip !== 0 && kingShip === u.id,
        wall: !!u.shieldWall, stunned: !!u.stunned,
      });
      f.hp = u.maxHp > 0 ? u.hp / u.maxHp : 1; f.sinks = u.live && f.ship; // oma laiva katoaa vain uppoamalla
      if (u.kind === 'spy') f.disguise(!u.thrall); // hallitulla on samassa kohdassa hallinnan merkki
      if (u.kind === 'decoy') f.pretend(u.thrall ? null : u.looks, view.faction, u.kind);
    }
    for (const a of view.allyUnits) {
      const key = `a${a.id}`;
      keep.add(key);
      const known = this.figures.has(key), f = this.figure(key, a.id, ALTITUDE[a.kind] && !a.landed ? this.air : this.ground(a, this.live));
      if (known && a.kind === 'submarine') this.diving(f, !!a.submerged, a, now);
      if (this.seen(f, a, inView)) f.set({
        work: labour(f, a, true, now, (job) => workTarget(a, job, tiles, friendly(), view.own, view.allyUnits)), job: a.job ?? null, carrying: a.carrying ?? null,
        kind: a.kind, faction: a.faction, burrowed: a.burrowed, look: 'own', ally: true, color: a.color, now, tilePx,
        x: a.px + (a.x - a.px) * alpha, y: a.py + (a.y - a.py) * alpha,
        dx: a.x - a.px, dy: a.y - a.py, alpha: 1, hp: a.maxHp > 0 ? a.hp / a.maxHp : 1, rowing: !!a.rowing, wading: isSeaTile(tiles, a.x, a.y), crew: crewLevel(a.crew ?? 0), landed: !!a.landed, submerged: !!a.submerged, king: !!a.king, wall: !!a.shieldWall, stunned: !!a.stunned,
      });
      f.hp = a.maxHp > 0 ? a.hp / a.maxHp : 1; f.sinks = f.ship && f.hp < 0.5;
    }
    for (const e of view.enemies) {
      const key = `e${e.id}`;
      keep.add(key);
      const f = this.figure(key, e.id, ALTITUDE[e.kind] && !e.landed ? this.air : this.live);
      if (this.seen(f, e, inView)) {
        f.set({
          work: labour(f, e, true, now, (job) => workTarget(e, job, tiles, view.enemyBuildings, [], view.enemies)), job: e.job ?? null, carrying: e.carrying ?? null,
          kind: e.kind, faction: e.faction ?? view.enemyFaction, look: 'enemy', color: e.color, now, tilePx, x: e.px + (e.x - e.px) * alpha, y: e.py + (e.y - e.py) * alpha,
          dx: e.x - e.px, dy: e.y - e.py, alpha: 1, hp: e.maxHp > 0 ? e.hp / e.maxHp : 1, rowing: !!e.rowing, wading: isSeaTile(tiles, e.x, e.y), crew: crewLevel(e.crew ?? 0), wall: !!e.shieldWall, stunned: !!e.stunned, landed: !!e.landed,
        });
        f.clip(edgeLights(f, discs, light));
      }
      f.hp = e.maxHp > 0 ? e.hp / e.maxHp : 1; f.sinks = f.ship && f.hp < 0.5; // uppoaa, jos siihen myös juuri osui: muuten se purjehti tai sukelsi pois näkyvistä
    }
    for (const m of view.chart.marks.values()) {
      // Valossa näkyy todellisuus, joten merkintä väistyy.
      const shown = 1 - Math.max(0, Math.min(1, light.at(m.x, m.y) / 0.5 + 0.5));
      if (shown <= 0) continue;
      const key = `m${m.id}`, age = Math.max(0, view.tick - m.tick) / MARK_FADE_TICKS;
      keep.add(key);
      const f = this.figure(key, m.id, this.marks);
      if (!this.seen(f, m, inView)) continue;
      const wet = canRow(m.kind) && isSeaTile(view.chart.terrain, m.x, m.y); // vedessä nähty lähetti tai scout merkitään veneenä
      f.set({ kind: m.kind, faction: m.faction ?? view.enemyFaction, look: 'mark', color: m.color, now, tilePx, x: m.x, y: m.y, dx: hash(m.id, 8) < 0.5 ? -1 : 1, dy: 0, alpha: (1 - 0.6 * Math.min(1, age)) * shown, rowing: wet });
      f.root.rotation = (hash(m.id, 9) - 0.5) * 0.16; // leimat eivät osu aivan suoraan
    }
    if (view.tick !== this.hitTick) { // ennen poistoja: räjähtänyt tulilaiva ja hukkuneet tunnistetaan osumista
      this.hitTick = view.tick;
      for (const h of view.hits) this.hit(h, now);
      for (const s of view.shots ?? []) if (!this.effects.knows(s.id)) this.fired(s, now);
      for (const b of view.iceBreaks ?? []) if (b.drowned > 0) this.drown(b, keep, now);
    }
    for (const [key, f] of this.figures) {
      if (keep.has(key)) continue;
      if (!f.gone && f.ship && (key[0] === 'e' || key[0] === 'a') && now - f.struck > STRUCK_MS) f.sinks = false;
      f.gone ||= now;
      if (f.sinks && key[0] !== 'm') {
        if (f.root.visible && f.sink(now, f.gone)) continue;
        f.destroy(); this.figures.delete(key); continue;
      }
      const a = key[0] === 'm' ? 0 : 1 - (now - f.gone) / 260;
      if (a <= 0) { f.destroy(); this.figures.delete(key); } else f.fade(a);
    }
    this.effects.fly(view.shots ?? [], alpha);
    this.effects.frame(now, inView);
  }

  /** Ottelun jälkeen: kaikki todelliset yksiköt. */
  reveal(units: RevealView['units'], factions: readonly [Faction, Faction], tilePx: number, now: number, inView: InView, tiles?: Uint8Array): void {
    const keep = new Set<string>();
    units.forEach((u, i) => {
      const key = `r${i}`;
      keep.add(key);
      const f = this.figure(key, i, ALTITUDE[u.kind] && !u.landed ? this.air : this.live);
      if (this.seen(f, u, inView)) f.set({ kind: u.kind, landed: !!u.landed, faction: u.faction ?? factions[u.team === 0 ? 0 : 1], look: u.team === 0 ? 'own' : 'enemy', color: u.color, x: u.x, y: u.y, dx: 0, dy: 0, alpha: 1, now, tilePx, rowing: canRow(u.kind) && isSeaTile(tiles, u.x, u.y) });
    });
    for (const [key, f] of this.figures) if (!keep.has(key)) { f.destroy(); this.figures.delete(key); }
    this.effects.fly([], 1);
    this.effects.frame(now, inView);
  }

  /** Oman tai liittolaisen sukellusveneen sukellus ja pintaan nousu: kuplat ja vaahto. Vihollinen ei näe sukeltanutta lainkaan. */
  private diving(f: Figure, submerged: boolean, at: Vec, now: number): void {
    const change = f.diveChange(submerged);
    if (change !== null && f.root.visible) this.effects.dive({ x: at.x, y: at.y }, !change, now);
  }

  /** Jää petti joukon alta (railo tai kevään sulaminen): kadonnut joukko vajoaa veteen eikä vain häivy. */
  private drown(b: { x: number; y: number }, keep: ReadonlySet<string>, now: number): void {
    for (const [key, f] of this.figures) {
      if (keep.has(key) || key[0] === 'm' || f.ship || Math.hypot(f.pos.x - b.x, f.pos.y - b.y) > 0.9) continue;
      f.sinks = true; f.gone ||= now;
    }
  }

  private nearest(p: Vec): Figure | null {
    let best: Figure | null = null, d = 0.9;
    for (const [key, f] of this.figures) {
      if (key[0] === 'm') continue;
      const q = Math.hypot(f.pos.x - p.x, f.pos.y - p.y);
      if (q < d) { d = q; best = f; }
    }
    return best;
  }

  /** Uusi ammus: jos laukaisu näkyi, ampuja nytkähtää ja ammus lähtee tornin huipulta, sauvasta tai koneesta. */
  private fired(s: ShotView, now: number): void {
    if (!s.from || Math.hypot(s.x - s.from.x, s.y - s.from.y) > 3) { this.effects.track(s, null, now); return; } // ilmestyi valoon kesken lennon
    const dx = Math.cos(s.angle), dy = Math.sin(s.angle);
    const tower = s.kind === 'cannon' ? this.towerTop(s.from, { x: s.from.x + dx, y: s.from.y + dy }) : null, who = tower ? null : this.nearest(s.from);
    const quick = who?.kind === 'flagship'; // nopea kanuuna ei käännä eikä nykäise laivaa: se ampuu ajaessaankin sivulle
    if (who && !quick) {
      const push = s.kind === 'bomb' ? 0 : s.kind === 'fireball' ? 0.35 : -0.3;
      who.faceTo(dx); who.lunge = { born: now, dx: push * dx, dy: push * dy };
    }
    const high = who?.sling ? { x: s.from.x, y: s.from.y - SLING_TIP } : tower; // linko irrottaa kiven varren ollessa pystyssä
    this.effects.track(s, s.kind === 'fireball' ? { x: s.from.x + Math.sign(dx || 1) * 0.4, y: s.from.y - 1.2 } : high ?? { x: s.from.x, y: s.from.y - s.pz }, now, quick ? 0.7 : undefined);
  }

  private hit(h: HitView, now: number): void {
    if (h.kind !== 'heal' && h.kind !== 'magic') for (const f of this.figures.values()) if (f.ship && Math.hypot(f.pos.x - h.to.x, f.pos.y - h.to.y) <= h.splash + STRUCK_REACH) f.struck = now;
    if (h.kind === 'lightning') { // iskee ylhäältä: loitsijaa ei kerrota
      const at = this.nearest(h.to), land = this.effects.add(h, h.to, BODY + (at?.lift ?? 0), now);
      if (at) at.hurt = land;
      return;
    }
    const dx = h.to.x - h.from.x, dy = h.to.y - h.from.y, len = Math.hypot(dx, dy) || 1;
    const cast = h.kind === 'magic' || h.kind === 'heal', flown = h.z !== undefined; // lentäneen ammuksen ampuja nytkähti jo laukaisussa
    const tower = h.kind === 'melee' || h.kind === 'bolt' || cast || flown ? null : this.towerTop(h.from, h.to), who = tower || flown ? null : this.nearest(h.from);
    if (who) {
      const push = h.kind === 'melee' ? 1 : h.kind === 'bomb' ? 0 : cast ? 0.35 : h.kind === 'bolt' ? 0.2 : -0.3; // lyöjä syöksyy, ampuja nytkähtää taakse
      who.faceTo(dx); who.lunge = { born: now, dx: push * dx / len, dy: push * dy / len };
    }
    const staff = { x: h.from.x + Math.sign(dx || 1) * 0.4, y: h.from.y - 1.2 };
    if (cast) { // sauvan päästä kohteeseen, kohde ei vahingoitu
      const at = this.nearest(h.to);
      this.effects.add(h, staff, BODY + (at?.lift ?? 0), now);
      return;
    }
    // Tulilaiva räjähtää paikallaan (from = to): se katoaa räjähdykseen eikä uppoa.
    if (h.kind === 'fireball' && h.from.x === h.to.x && h.from.y === h.to.y) { const ship = this.nearest(h.from); if (ship?.kind === 'fireShip') ship.blown = true; }
    // Rakennuksen ruutuihin osunut isku kuuluu rakennukselle, vaikka vieressä seisoisi joku.
    const near = this.nearest(h.to), whom = near && near !== who ? near : null;
    const from = h.kind === 'bolt' ? staff : tower ?? { x: h.from.x, y: h.from.y - BODY - (who?.lift ?? 0) };
    // Hävittäjän luodit ja ilotulitteet osuvat lentäviin: ne räjähtävät ilmassa kohteen korkeudella, eivät maassa tai rakennuksessa.
    if (h.kind === 'gun' || h.kind === 'rocket') {
      const land = this.effects.add(h, from, BODY * 0.9 + (whom?.lift ?? ALTITUDE.fighter!), now);
      if (whom) whom.hurt = land;
      return;
    }
    const land = this.effects.add(h, from, BODY * 0.9 + (h.splash > 0 ? 0 : whom?.lift ?? 0), now, who?.ship ? who.kind ?? undefined : undefined);
    if (h.kind === 'stone' && h.splash > 0) this.onTreeHit(h.to, h.splash, land);
    if (this.onBuildingHit(h.to, land, true)) return;
    if (whom) { if (!h.blocked) whom.hurt = land; } else this.onBuildingHit(h.to, land, false); // torjuttu isku ei satu
  }
}
