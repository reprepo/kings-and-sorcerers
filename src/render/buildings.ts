// Omat ja vihollisen rakennukset työmaavaiheineen, kultakaivokset, kaatuvat puut ja sijoitettavan rakennuksen esikatselu.
// Rakennukset ovat samassa kerroksessa yksiköiden kanssa, joten joukko voi kulkea niiden edestä ja takaa.
import { tr } from '../i18n';
import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { MAP_SIZE, mapSizeOf, PLAYER_COLORS, T, type BuildingKind, type BuildingView, type Faction, type GameView, type MineView, type RevealView, type SeaSide, type Vec } from '../sim/types';
import { BUILDINGS, isBuildingUpgrade } from '../sim/data';
import { buildingArt, type Art, type ArtName, type Stage } from './art';
import { drawLife, hasLife, LIFE_MIN_TILE, type Living } from './building-life';
import { dockSides, sideTiles } from './dock';
import { mineBlocks } from './features';
import { U } from './ground';
import type { LightField } from './light';
import { dashedCircle } from './orders';
import { hash, TEXT_FONT } from './pen';
import type { Overlay } from './renderer';
import { Stamps } from './stamps';

const stageOf = (progress: number): Stage => (progress >= 1 ? 'done' : progress >= 0.62 ? 'almost' : progress >= 0.22 ? 'frame' : 'site');

/** Kuvan yläreuna vaiheittain (tontti, runko, kesken, valmis) ja liekkien paikat. Ruutuina keskikohdasta. */
interface Shape { top: [number, number, number, number]; fires: [number, number, number][] }
const TOWER_FIRES: Shape['fires'] = [[0.1, -1.3, 1], [-0.4, -0.5, 0.9], [0.45, 0.1, 0.9], [-0.1, 0.5, 0.8], [0.35, -0.9, 0.8]];
const BLOCK: Shape = { top: [-0.7, -0.75, -0.75, -1.2], fires: [[0.05, -0.2, 0.6], [-0.15, 0.15, 0.5], [0.2, 0, 0.5], [0, -0.4, 0.5], [0, 0.2, 0.5]] };
const MAIN_FIRES: Shape['fires'] = [[-1.1, -0.05, 1], [0.35, -1.15, 1.25], [1.2, -0.55, 0.9], [-0.35, 0.75, 1.1], [-1.0, -1.3, 0.8]];
const SHAPE: Record<BuildingKind, Shape> = {
  main: { top: [-1.75, -1.6, -2.0, -2.35], fires: MAIN_FIRES },
  fortress: { top: [-1.75, -1.6, -2.1, -2.55], fires: MAIN_FIRES },
  castle: { top: [-1.75, -1.6, -2.2, -2.85], fires: MAIN_FIRES },
  barracks: { top: [-1.75, -1.85, -1.85, -2.35], fires: [[0.5, -0.75, 1.2], [-0.55, -0.9, 1], [1.1, 0.35, 0.9], [-0.2, -0.3, 1.1], [0.1, 0.6, 0.9]] },
  stable: { top: [-1.75, -1.4, -1.4, -1.95], fires: [[0.5, -0.6, 1.2], [-0.9, -0.3, 1], [1.05, 0.05, 0.9], [-0.2, -0.8, 1], [0.3, 0.5, 0.9]] },
  workshop: { top: [-1.75, -1.5, -1.5, -2.15], fires: [[0.4, -0.7, 1.2], [-0.9, -0.4, 1], [1, 0, 0.9], [-0.3, -0.9, 1], [0.2, 0.5, 0.9]] },
  farm: { top: [-1.35, -1.3, -1.5, -1.5], fires: [[-0.1, -0.5, 1], [0.35, -0.25, 0.8], [-0.75, 0.5, 0.8], [0.5, 0.7, 0.8], [-0.5, -0.6, 0.8]] },
  lumberMill: { top: [-1.35, -1.05, -1.1, -1.5], fires: [[0.1, -0.5, 1], [0.55, -0.2, 0.8], [-0.7, 0.6, 0.8], [-0.5, -0.3, 0.8], [0.4, 0.5, 0.8]] },
  blacksmith: { top: [-1.35, -1.05, -1.05, -1.6], fires: [[0.1, -0.5, 1], [-0.6, -0.2, 0.9], [0.6, 0.1, 0.8], [0, 0.4, 0.8], [0.4, -0.6, 0.8]] },
  manaFountain: { top: [-1.35, -0.95, -1.1, -1.55], fires: [[0.05, -0.55, 0.9], [-0.7, 0.35, 0.8], [0.65, 0.45, 0.8], [-0.2, 0.7, 0.8], [0.3, -0.1, 0.7]] },
  futuristicTech: { top: [-1.75, -1.7, -2.2, -3.1], fires: [[-0.9, -0.2, 1], [0.5, -1.1, 1.1], [1.1, -0.3, 0.9], [-0.2, 0.7, 1], [0.1, -1.7, 0.9]] },
  scoutTower: { top: [-0.75, -0.9, -1.9, -2.6], fires: [[0, -1.6, 0.7], [0.1, -0.6, 0.7], [-0.15, 0.1, 0.7], [0.2, -1.1, 0.6], [-0.2, -1.8, 0.6]] },
  archerTower: { top: [-1.35, -1, -1.9, -2.7], fires: TOWER_FIRES }, cannonTower: { top: [-1.35, -1, -1.9, -2.15], fires: TOWER_FIRES },
  rocketTower: { top: [-1.35, -1, -1.9, -2.3], fires: TOWER_FIRES },
  knowledgeTower: { top: [-1.35, -1, -1.9, -2.6], fires: TOWER_FIRES },
  airComplex: { top: [-1.75, -1.3, -1.45, -2.25], fires: [[-0.85, -0.55, 1.2], [0.4, -0.75, 1], [1.1, -0.2, 0.9], [-0.3, 0.35, 1], [0.55, 0.5, 0.9]] },
  shipyard: { top: [-1.75, -1.7, -2.2, -2.25], fires: [[-0.9, -0.5, 1.1], [0.6, -0.4, 1], [1.2, 0.3, 0.9], [-0.3, 0.4, 1], [0.1, -1.1, 0.9]] },
  wall: BLOCK, gate: BLOCK,
};
const topOf = (kind: BuildingKind, stage: Stage): number => SHAPE[kind].top[(['site', 'frame', 'almost', 'done'] as const).indexOf(stage)];
const CHIMNEY: Partial<Record<BuildingKind, Vec>> = { farm: { x: 0.2, y: -1.42 }, blacksmith: { x: 0.64, y: -1.6 } };
/** Koulutuksen merkit: valo ovessa ja savu hormista tai tornista. */
const BUSY: Partial<Record<BuildingKind, { door: Vec; smoke: Vec }>> = {
  main: { door: { x: 0, y: 0.65 }, smoke: { x: 0.55, y: -1.6 } },
  fortress: { door: { x: 0, y: 0.65 }, smoke: { x: 0.25, y: -1.65 } },
  castle: { door: { x: 0, y: 0.62 }, smoke: { x: 0.2, y: -1.85 } },
  barracks: { door: { x: -0.94, y: 0.32 }, smoke: { x: 0.56, y: -1.83 } },
  stable: { door: { x: -0.88, y: 0.4 }, smoke: { x: 0.3, y: -1.35 } },
  knowledgeTower: { door: { x: 0, y: 0.5 }, smoke: { x: -0.1, y: -2.45 } },
  workshop: { door: { x: -0.88, y: 0.4 }, smoke: { x: 0.3, y: -1.45 } }, airComplex: { door: { x: -0.9, y: 0.45 }, smoke: { x: -0.85, y: -1.15 } }, blacksmith: { door: { x: 0.55, y: 0.25 }, smoke: { x: 0.64, y: -1.6 } },
};
/** Kohta, josta torni tai linna ampuu oikealle: jousi aukossa, tykin suu tai linnan kulmatorni. */
const MUZZLE: Partial<Record<BuildingKind, Vec>> = { archerTower: { x: 0.45, y: -1.5 }, cannonTower: { x: 0.78, y: -1.62 }, rocketTower: { x: 0.5, y: -1.95 }, castle: { x: 0.95, y: -1.35 } };
/** Kehät sijoitettaessa: scout tower näkee kauas, archer tower ampuu 7 ruutua ja rocket tower 9. Muilla torneilla ei ole ampumakehää. */
const SHOOTS: Partial<Record<BuildingKind, number>> = { archerTower: 7, cannonTower: 7, rocketTower: 9, castle: 8 };
const LINKS: ReadonlySet<BuildingKind> = new Set<BuildingKind>(['wall', 'gate', 'scoutTower', 'archerTower', 'cannonTower', 'rocketTower']);
const isBlock = (k: BuildingKind): boolean => k === 'wall' || k === 'gate';

/** Ruudut, joihin muuri liittyy. */
export type Links = Set<number>;
export interface Plot { kind: BuildingKind; x: number; y: number; size: number }
export function addLinks(set: Links, list: Iterable<Plot>, mapSize = MAP_SIZE): Links {
  for (const b of list) if (LINKS.has(b.kind)) for (let j = 0; j < b.size; j++) for (let i = 0; i < b.size; i++) set.add((b.y + j) * mapSize + b.x + i);
  return set;
}
/** Muurin naapurit bitteinä: pohjoinen 1, itä 2, etelä 4, länsi 8. */
export const maskAt = (s: Links, x: number, y: number, mapSize = MAP_SIZE): number =>
  (y > 0 && s.has((y - 1) * mapSize + x) ? 1 : 0)
  | (x + 1 < mapSize && s.has(y * mapSize + x + 1) ? 2 : 0)
  | (y + 1 < mapSize && s.has((y + 1) * mapSize + x) ? 4 : 0)
  | (x > 0 && s.has(y * mapSize + x - 1) ? 8 : 0);

/** Kahden ruudun tornin neljännekset, joiden vieressä on muuri lännessä tai idässä: vasen ylä 1, oikea ylä 2, vasen ala 4, oikea ala 8. */
export function sides(s: Links, b: Plot, mapSize = MAP_SIZE): number {
  let m = 0;
  if (b.size === 2 && LINKS.has(b.kind)) for (let j = 0; j < 2; j++) {
    const row = (b.y + j) * mapSize + b.x;
    m |= (b.x > 0 && s.has(row - 1) ? 1 : 0) << (j * 2) | (b.x + 2 < mapSize && s.has(row + 2) ? 2 : 0) << (j * 2);
  }
  return m;
}

/** Missä tiedossa rakennus on: oma, liittolaisen, näkyvä vihollinen, vihollisen rakennus kartalla tai lopun totuus. */
type Mode = 'own' | 'ally' | 'enemy' | 'chart' | 'truth';
export interface Entry { key: string; b: BuildingView; mode: Mode; enemy: boolean; faction: Faction; mask: number; color?: number; dock?: SeaSide }
type InView = (x: number, y: number) => boolean;

const DUST_MS = 800, FALL_MS = 1500;
const SNOW_SPLIT = 4; // talven tullessa lumiset kuvat vaihdetaan näin monessa ruudussa
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
/** Sama raja kuin kartan kuvilla: 0 = muste, 1 = väri. */
const lit = (light: LightField, p: Vec): number => clamp(light.at(p.x, p.y) / 0.45 + 0.35);

/** Liittolaisen rakennus kummittelee: väreissä vaalennettu kuva, ja koko kuva on läpikuultava. */
const ALLY_ALPHA = 0.82;

function dress(s: Sprite, art: Art, name: ArtName, width?: number, winter = false, pale = false): void {
  const p = pale ? art.pale(name, winter) : winter ? art.winter(name) : art.get(name);
  s.texture = p.texture; s.anchor.set(p.ax, p.ay);
  s.scale.set(((width ?? p.w) * U) / p.texture.width);
}

export class House {
  readonly root = new Container();
  private body = new Sprite();          // väreissä
  private ink = new Sprite();           // musteella
  // Nämä luodaan vasta tarvittaessa: muureja voi olla satoja.
  private ring: Sprite | null = null;
  private bars: Sprite[] | null = null;
  private lit = 0;                      // tässä kuvassa näkyvät palkit: kunto 1, työ 2
  private icon: Sprite | null = null;
  private fx: Stamps | null = null;
  private stage: Stage | null = null;
  private pictures = '';
  winter = false;                       // talvi viimeisimmässä set-kutsussa
  private stageBorn = -1e9;
  private top = -2;
  private base = 1;                     // kuvan mittakaava
  private face = 1;
  private stubs: Sprite[] = [];         // muurin jatkeet tornin taakse
  private piers: [Graphics, Graphics] | null = null; // veteen ulottuvan telakan laituri paaluineen: väreissä ja musteella
  private pierKey = -1;
  private shade = 1;                    // liveosuus viimeksi
  hurt = -1e9;
  gone = 0;
  c: Vec = { x: 0, y: 0 };

  constructor(private art: Art, public e: Entry) {
    const b = e.b;
    this.root.addChild(this.ink, this.body);
    this.c = { x: b.x + b.size / 2, y: b.y + b.size / 2 };
    this.root.position.set(this.c.x * U, this.c.y * U);
    this.root.zIndex = b.y + b.size * 0.78;
  }

  get kind(): BuildingKind { return this.e.b.kind; }
  contains(p: Vec, margin: number): boolean {
    const b = this.e.b;
    return p.x > b.x - margin && p.y > b.y - margin && p.x < b.x + b.size + margin && p.y < b.y + b.size + margin;
  }

  private bar(i: number, y: number, part: number, tint: number, tilePx: number): void {
    const bars = this.bars ??= [0x2a1a0e, 0xffffff, 0x2a1a0e, 0xe9b13a].map((t, k) => {
      const s = new Sprite(this.art.get('white').texture);
      s.tint = t; s.anchor.set(k % 2 ? 0 : 0.5, 0.5); this.root.addChild(s);
      return s;
    });
    const k = Math.max(1, 15 / tilePx), w = this.e.b.size * 0.8 * U, h = (this.e.b.size > 1 ? 0.19 : 0.14) * U * k, [back, fill] = [bars[i], bars[i + 1]];
    this.lit |= i ? 2 : 1;
    back.position.set(0, y * U); back.scale.set((w + 4 * k) / 8, (h + 4 * k) / 8);
    fill.position.set(-w / 2, y * U); fill.scale.set((w * clamp(part)) / 8, h / 8);
    fill.tint = tint;
  }

  /** Torni kääntyy kohti kohdettaan; linna ampuu kohteen puoleisesta tornista kääntymättä. Palauttaa piipun suun. */
  aim(to: Vec): Vec | null {
    const m = MUZZLE[this.kind];
    if (!m) return null;
    const side = to.x < this.c.x ? -1 : 1;
    if (this.kind !== 'castle') this.face = side;
    return { x: this.c.x + side * m.x, y: this.c.y + m.y };
  }

  /** share = kuinka suuri osa väreissä (0..1), loput musteella. */
  set(e: Entry, share: number, selected: boolean, tilePx: number, now: number, winter = false): void {
    const prevKind = this.e.b.kind;
    this.e = e; this.winter = winter;
    const b = e.b, stage = stageOf(b.progress), small = isBlock(b.kind), snowy = winter && stage === 'done' && e.mode !== 'chart'; // kartan merkintä näkyy vain musteella
    const pictures = `${b.kind}${stage}${e.mask}${e.faction}${snowy ? 'W' : ''}${e.dock ?? ''}c${e.color ?? ''}`;
    if (pictures !== this.pictures) {
      if (this.stage && (this.stage !== stage || prevKind !== b.kind)) this.stageBorn = now; // ensimmäisellä kerralla ei tupruta
      this.stage = stage; this.pictures = pictures;
      dress(this.body, this.art, buildingArt(b.kind, stage, 'colour', e.enemy, e.faction, e.mask, e.dock, e.color), undefined, snowy, e.mode === 'ally');
      dress(this.ink, this.art, buildingArt(b.kind, stage, 'ink', e.enemy, e.faction, e.mask, e.dock, e.color));
      if (b.kind === 'shipyard') this.face = e.dock === 'w' ? -1 : 1; // länsi on itä peilattuna
      this.base = this.ink.scale.y;
      this.join(snowy);
    }
    if ((b.wet ?? 0) !== this.pierKey) this.pier(b.wet ?? 0);
    this.top = topOf(b.kind, stage);
    this.shade = share;
    const ghost = e.mode === 'ally' ? ALLY_ALPHA : 1;
    this.body.alpha = share * ghost; this.body.visible = share > 0 && e.mode !== 'chart';
    // Näkyvän vihollisen mustekuva on kartan oma merkintä. Omat ja liittolaisen rakennukset näkyvät myös pimeässä musteena.
    this.ink.alpha = (1 - share) * ghost; this.ink.visible = share < 1 && e.mode !== 'enemy';
    for (const s of this.stubs) { const own = s.label === 'ink' ? this.ink : this.body; s.alpha = own.alpha; s.visible = own.visible; }
    if (this.piers) for (const [k, g] of this.piers.entries()) { const own = k ? this.ink : this.body; g.alpha = own.alpha; g.visible = own.visible && this.pierKey !== 0; }
    const base = this.base, pop = (now - this.stageBorn) / 320, hit = (now - this.hurt) / 170;
    const grow = pop < 1 ? 1 - 0.16 * (1 - pop) * Math.cos(pop * 7) : 1;
    this.body.scale.set(base * this.face, base * grow); this.ink.scale.set(base * this.face, base * grow);
    this.body.tint = hit >= 0 && hit < 1 ? 0xffb09c : 0xffffff;
    this.body.x = hit >= 0 && hit < 1 ? Math.sin(hit * 12) * 0.03 * U : 0;

    const colorRing = e.color !== undefined && e.mode !== 'chart' && b.kind !== 'wall';
    const showRing = selected || colorRing;
    if (this.ring) this.ring.visible = showRing;
    else if (showRing) {
      this.ring = new Sprite(); dress(this.ring, this.art, 'ring.building', b.size * 1.66);
      this.root.addChildAt(this.ring, 0);
    }
    if (this.ring && showRing) {
      this.ring.tint = selected ? 0xfff07a : PLAYER_COLORS[e.color! % PLAYER_COLORS.length];
      this.ring.alpha = selected ? 1 : 0.78;
    }
    // Näkyvyys vaihdetaan vasta lopuksi: turha piilotus ja palautus saisi PixiJS:n kokoamaan koko näkymän piirtokäskyt joka kuvassa uudelleen.
    this.lit = 0;
    const icon = e.mode !== 'chart' && this.marks(b, small, selected, tilePx, now); // kartan merkinnästä ei tiedetä kuntoa
    if (this.bars) for (const [i, s] of this.bars.entries()) s.visible = (this.lit & (i < 2 ? 1 : 2)) !== 0;
    if (this.icon) this.icon.visible = icon;
    if (e.mode === 'chart') return;
    const health = this.health;
    const quiet = health >= 0.66 && now - this.stageBorn > DUST_MS && !(stage === 'done' && (CHIMNEY[b.kind] || b.kind === 'manaFountain' || b.kind === 'futuristicTech' || b.queue.length || this.alive(tilePx)));
    if (quiet || share <= 0) { this.fx?.begin(); this.fx?.end(); } else this.effects(stage, health, now, tilePx);
  }

  private health = 1;                   // kunto siihen nähden, mitä rakennusvaiheessa voi olla
  /** Kunto- ja työpalkit sekä vasara. Palauttaa, näkyykö vasara. */
  private marks(b: BuildingView, small: boolean, selected: boolean, tilePx: number, now: number): boolean {
    let hammer = false;
    // Keskeneräisen kestopisteet kasvavat työn mukana, joten vaurio on vajaus siihen nähden.
    const hp = b.maxHp > 0 ? b.hp / b.maxHp : 1, health = this.health = b.progress < 1 ? Math.min(1, hp / (0.1 + 0.9 * b.progress)) : hp;
    const upgrade = b.queue[0] && isBuildingUpgrade(b.queue[0].kind) ? b.queue[0].progress : null, work = b.progress < 1 ? b.progress : upgrade;
    let y = this.top - 0.18;
    if (work !== null && this.e.mode !== 'truth' && (!small || b.builders > 0)) {
      this.bar(2, y, work, 0xf0bb3f, tilePx);
      const icon = this.icon ??= this.hammer();
      hammer = !small;
      icon.position.set((-b.size * 0.4 - 0.22) * U, (y + 0.02) * U);
      icon.rotation = b.builders > 0 || upgrade !== null ? 0.35 + 0.45 * Math.sin(now / 130) : 0.6;
      y -= 0.36 * Math.max(1, 15 / tilePx);
    }
    if (b.progress >= 1 && b.builders > 0 && health < 1 && !small) { // korjataan
      const icon = this.icon ??= this.hammer();
      hammer = true; icon.position.set((-b.size * 0.4 - 0.22) * U, (y + 0.02) * U); icon.rotation = 0.35 + 0.45 * Math.sin(now / 130);
    }
    if (health < 0.985 || (selected && b.progress >= 1)) this.bar(0, y, hp, health > 0.55 ? 0x6cae3e : health > 0.28 ? 0xe2a52b : 0xd0402a, tilePx);
    return hammer;
  }

  /** Torni on ruutujaan kapeampi, joten viereinen muuri jatkuu sen taakse. */
  private join(snowy = false): void {
    for (const s of this.stubs) s.destroy();
    this.stubs = [];
    const { b, enemy, faction, mask, mode, color } = this.e;
    if (isBlock(b.kind) || b.kind === 'shipyard') return;
    const single = b.size === 1; // vartiotorni seisoo muurin päällä
    for (let i = 0; i < (single ? 1 : 4); i++) if (single ? mask : mask & (1 << i)) for (const look of ['ink', 'colour'] as const) {
      if (look === (mode === 'enemy' || mode === 'truth' ? 'ink' : mode === 'chart' ? 'colour' : '')) continue;
      const s = new Sprite();
      dress(s, this.art, buildingArt('wall', 'done', look, enemy, faction, single ? mask : 10, undefined, color), undefined, snowy && look === 'colour', mode === 'ally' && look === 'colour');
      if (!single) s.position.set(((i % 2) - 0.5) * U, ((i >> 1) - 0.5) * U);
      s.label = look;
      this.root.addChildAt(s, i >> 1 ? this.stubs.length : 0); this.stubs.push(s);
    }
  }
  /** Telakan vesiruutujen alle lankkulaituri paaluineen (Building.wet). Piirretään kuvan taakse, joten vain reunat näkyvät. */
  private pier(wet: number): void {
    this.pierKey = wet;
    if (!wet) { if (this.piers) for (const g of this.piers) g.visible = false; return; }
    const piers = this.piers ??= [new Graphics(), new Graphics()];
    for (const g of piers) { g.clear(); if (!g.parent) this.root.addChildAt(g, 0); }
    const [colour, ink] = piers, n = this.e.b.size, h = n / 2, k = U;
    const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < n && y < n && (wet & (1 << (y * n + x))) !== 0;
    for (let i = 0; i < n * n; i++) {
      if (!(wet & (1 << i))) continue;
      const tx = i % n, ty = Math.floor(i / n), x = (tx - h) * k, y = (ty - h) * k;
      // Paalut kannen alla: etelän reunalla näkyvät pystyssä vaahtorenkaineen, muualla kulmissa paalujen päät.
      if (!inside(tx, ty + 1)) for (const f of [0.14, 0.5, 0.86]) {
        const px = x + f * k, top = y + 0.9 * k, foot = y + 1.16 * k;
        colour.rect(px - 0.05 * k, top, 0.1 * k, foot - top).fill({ color: 0x4a2f1a }).stroke({ width: 0.025 * k, color: 0x24160b });
        colour.ellipse(px, foot, 0.13 * k, 0.045 * k).stroke({ width: 0.03 * k, color: 0xffffff, alpha: 0.8 });
        ink.moveTo(px, top).lineTo(px, foot).stroke({ width: 0.05 * k, color: 0x2b1d12 });
        ink.moveTo(px - 0.12 * k, foot + 0.02 * k).quadraticCurveTo(px, foot - 0.04 * k, px + 0.12 * k, foot + 0.02 * k).stroke({ width: 0.025 * k, color: 0x2b1d12 });
      }
      colour.rect(x + 0.02 * k, y + 0.02 * k, 0.96 * k, 0.96 * k).fill({ color: 0x9a6a3c }).stroke({ width: 0.035 * k, color: 0x3a2414 });
      for (let j = 1; j < 4; j++) colour.moveTo(x + 0.04 * k, y + (j / 4) * k).lineTo(x + 0.96 * k, y + (j / 4) * k).stroke({ width: 0.02 * k, color: 0x5e3b1e, alpha: 0.7 });
      for (const [cx, cy] of [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) colour.circle(x + cx * k, y + cy * k, 0.055 * k).fill({ color: 0x5a3820 });
      ink.rect(x + 0.04 * k, y + 0.04 * k, 0.92 * k, 0.92 * k).fill({ color: 0xf3e6c8, alpha: 0.55 }).stroke({ width: 0.035 * k, color: 0x2b1d12 });
      for (let j = 1; j < 4; j++) ink.moveTo(x + 0.08 * k, y + (j / 4) * k).lineTo(x + 0.92 * k, y + (j / 4) * k).stroke({ width: 0.015 * k, color: 0x2b1d12, alpha: 0.6 });
    }
  }
  private hammer(): Sprite {
    const s = new Sprite();
    dress(s, this.art, 'tool.hammer', 0.55); s.anchor.set(0.5);
    this.root.addChild(s);
    return s;
  }
  private smoke(): Stamps {
    if (this.fx) return this.fx;
    const layer = new Container();
    this.root.addChildAt(layer, this.root.getChildIndex(this.body) + 1);
    return this.fx = new Stamps(this.art, layer);
  }

  /** Näkyvätkö liikkuvat osat: valmis rakennus väreissä ja riittävän läheltä katsottuna. */
  private alive(tilePx: number): boolean { return tilePx >= LIFE_MIN_TILE && hasLife(this.kind) && this.body.visible; }
  private life: Living | null = null;
  private living(): Living {
    const { b, faction, enemy, color, mask, dock, mode } = this.e, l = this.life ??= {} as Living;
    l.id = b.id; l.kind = b.kind; l.faction = faction; l.enemy = enemy; l.color = color; l.mask = mask; l.dock = dock; l.gear = b.gear ?? 0; l.winter = this.winter;
    l.face = this.face; l.alpha = this.body.alpha * (mode === 'ally' ? 0.9 : 1); l.pale = mode === 'ally';
    return l;
  }

  private effects(stage: Stage, health: number, now: number, tilePx: number): void {
    const b = this.e.b, fx = this.smoke(), R = b.size / 2;
    fx.begin();
    const puffs = (name: 'smoke' | 'dust', at: Vec, n: number, size: number, rise: number, ms: number, alpha: number): void => {
      for (let i = 0; i < n; i++) {
        const t = (now / ms + i / n + hash(b.id, 4)) % 1;
        fx.put(name, at.x + (0.5 * t + 0.1 * Math.sin(t * 7 + i * 2)) * size, at.y - rise * t, size * (0.35 + 0.75 * t), alpha * Math.min(1, t * 6) * (1 - t), t * 1.5 + i);
      }
    };
    if (stage === 'done' && this.alive(tilePx)) drawLife(fx, this.living(), buildingArt(b.kind, 'done', 'colour', this.e.enemy, this.e.faction, this.e.mask, this.e.dock), now);
    if (stage === 'done' && CHIMNEY[b.kind] && health > 0.5 && this.shade > 0.5) puffs('dust', CHIMNEY[b.kind]!, 3, 0.5, 1.1, 4200, 0.55);
    if (b.kind === 'manaFountain' && stage === 'done' && this.body.visible) { // hohto sykkii ja tuikkeet nousevat altaasta, koulutettaessa vilkkaammin
      const busy = b.queue.length > 0, n = busy ? 6 : 3;
      fx.put('glow.white', 0, -1, 1.25 + 0.12 * Math.sin(now / 420), (busy ? 0.6 : 0.36) * this.shade, 0, 0x7fd4ff);
      for (let i = 0; i < n; i++) {
        const t = (now / (busy ? 1500 : 2600) + i / n) % 1, x = Math.sin(i * 2.4 + b.id) * 0.62;
        fx.put('spark', x + 0.08 * Math.sin(t * 6 + i), 0.25 - 1.15 * t, 0.62 * Math.sin(Math.PI * t), 0.95 * this.shade, 0, 0xbfeaff);
      }
    }
    if (b.kind === 'futuristicTech' && stage === 'done' && this.body.visible) {
      fx.put('glow.white', 0, -2.0, 1.1 + 0.25 * Math.sin(now / 320), 0.55 * this.shade, 0, 0x38e8ff);
      for (let i = 0; i < 4; i++) {
        const t = (now / 1600 + i / 4) % 1;
        fx.put('spark', Math.sin(i * 1.7 + t * 5) * 0.45, -2.0 - 0.55 * t, 0.55 * Math.sin(Math.PI * t), 0.9 * this.shade, 0, 0xc8fbff);
      }
    }
    const busy = stage === 'done' && b.queue.length > 0 && this.body.visible ? BUSY[b.kind] : undefined;
    if (busy) {
      fx.put('glow', busy.door.x, busy.door.y, 1.0 + 0.08 * Math.sin(now / 90) + 0.06 * Math.sin(now / 53), 0.8);
      if (health > 0.5) puffs('dust', busy.smoke, 4, 0.6, 1.3, 3400, 0.8);
    }
    if (health < 0.66) { // mitä huonompi kunto, sitä useampi palo
      const low = stage === 'site' ? 0.45 : stage === 'frame' ? 0.75 : 1;
      const n = isBlock(b.kind) ? 1 : health < 0.2 ? 5 : health < 0.33 ? 4 : health < 0.5 ? 2 : 1;
      for (let i = n - 1; i >= 0; i--) {
        const [fx0, fy, s] = SHAPE[b.kind].fires[i], at = { x: fx0, y: fy * low };
        puffs('smoke', { x: at.x, y: at.y - 0.35 }, isBlock(b.kind) ? 2 : 4, s * (b.size > 2 ? 1 : 0.75), isBlock(b.kind) ? 1 : 1.9, 2300 + i * 170, 0.85);
        if (health < 0.5) fx.put(`flame.${Math.floor(now / 115 + i * 1.7) % 3}`, at.x, at.y + 0.1, s * (1 + 0.12 * Math.sin(now / 70 + i * 2)), 1);
      }
    }
    const d = (now - this.stageBorn) / DUST_MS;
    if (d < 1) for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, r = R * (0.75 + 0.55 * d);
      fx.put('dust', Math.cos(a) * r, Math.sin(a) * r * 0.72 + 0.35 * R - 0.3 * d, 0.75 + 0.8 * d, 0.95 * (1 - d) ** 1.2, i + d);
    }
    fx.end();
  }

  /** Romahdus. Palauttaa false, kun jäljellä ei ole enää mitään. */
  collapse(now: number): boolean {
    this.gone ||= now;
    const t = (now - this.gone) / 1300, R = this.e.b.size / 2, fx = this.smoke();
    if (t >= 1) return false;
    for (const s of [this.ring, this.icon, ...(this.bars ?? [])]) if (s) s.visible = false;
    const s = Math.abs(this.body.scale.x), n = this.e.b.size > 1 ? 16 : 7;
    for (const pic of [this.body, this.ink]) {
      pic.scale.y = s * Math.max(0.08, 1 - 1.25 * Math.min(1, t * 1.6) ** 2);
      pic.x = Math.sin(now / 22) * 0.05 * U * (1 - t);
    }
    if (t > 0.5) this.body.alpha = this.ink.alpha = Math.min(this.ink.alpha || 1, 1 - (t - 0.5) * 2);
    fx.begin();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, r = R * (0.5 + 0.8 * t) * (i % 2 ? 1 : 0.6);
      fx.put(i % 3 ? 'dust' : 'smoke', Math.cos(a) * r, Math.sin(a) * r * 0.7 - 0.6 * t, (1 + 1.3 * t) * (n > 7 ? 1 : 0.6), 0.95 * Math.min(1, t * 8) * (1 - t), i + t);
    }
    fx.end();
    return true;
  }
}

/** Puu, joka hakattiin loppuun. */
interface Falling { s: Sprite; born: number; side: number; at: Vec }
interface Mine {
  id: number; size: number; c: Vec; root: Container; body: Sprite; empty: boolean; winter: boolean;
  hud: Container; barBack: Sprite; barFill: Sprite; pill: Graphics; label: Text; labelKey: string;
}

const fmtGold = (n: number): string => (n >= 1000 ? `${Math.floor(n / 1000)}\u00a0${String(n % 1000).padStart(3, '0')}` : String(n));

export class BuildingLayer {
  readonly plan = new Container();
  /** Vihollisen rakennukset pelaajan kartalla, musteella. */
  readonly chart = new Container({ sortableChildren: true });
  private range = new Graphics();
  private rangeKey = '';
  private tiles = new Graphics();
  private ghosts: Stamps;
  private houses = new Map<string, House>();
  private links = { own: new Set<number>(), enemy: new Set<number>() };
  private linked: unknown = null;
  faction: Faction = 'noble';
  color: number | undefined = undefined; // oma aulaväri sijoitettavan rakennuksen esikatseluun
  mapSize = MAP_SIZE;
  private mines: Mine[] = [];
  private mineRing: Sprite | null = null;
  private falling: Falling[] = [];
  private winter = false;
  private snowLeft = 0;                 // tässä ruudussa vielä vaihdettavat lumiset kuvat

  constructor(private art: Art, private layer: Container) {
    const ghosts = new Container();
    this.ghosts = new Stamps(art, ghosts);
    this.plan.addChild(this.range, this.tiles, ghosts);
  }

  reset(): void {
    for (const h of this.houses.values()) h.root.destroy({ children: true });
    for (const m of this.mines) m.root.destroy({ children: true });
    if (this.mineRing) { this.mineRing.destroy(); this.mineRing = null; }
    for (const f of this.falling) f.s.destroy();
    this.houses.clear(); this.mines = []; this.falling = []; this.linked = null; this.rangeKey = ''; this.winter = false; this.snowAt = 0;
    this.range.clear(); this.tiles.clear(); this.ghosts.begin(); this.ghosts.end();
  }

  /** Elävä maasto muuttui: kaivokset etsitään uudelleen. */
  terrain(tiles: Uint8Array, knownMines?: readonly { x: number; y: number; size?: number }[]): void {
    const n = mapSizeOf(tiles);
    const found = mineBlocks(tiles, n, knownMines).map((m) => ({
      id: m.y * n + m.x,
      size: m.size,
      c: { x: m.x + m.size / 2, y: m.y + m.size / 2 },
    }));
    if (found.length === this.mines.length && found.every((f, i) => f.id === this.mines[i].id && f.size === this.mines[i].size)) return;
    // Ennestään tunnetut kaivokset pidetään: tekstin luonti on hidas, ja laaja paljastuminen toisi niitä kerralla monta.
    const old = new Map(this.mines.map((m) => [`${m.id}:${m.size}`, m]));
    const baseW = this.art.get('mine.colour').w;
    this.mines = found.map(({ id, size, c }) => {
      const had = old.get(`${id}:${size}`);
      if (had) { old.delete(`${id}:${size}`); this.layer.addChild(had.root); return had; } // siirtyy loppuun kuten uusi
      const root = new Container();
      root.position.set(c.x * U, c.y * U); root.zIndex = c.y + 0.6;
      const body = new Sprite();
      dress(body, this.art, 'mine.colour', baseW * (size / 2), this.winter);
      const hud = new Container();
      const barBack = new Sprite(this.art.get('white').texture);
      barBack.tint = 0x2a1a0e; barBack.anchor.set(0.5, 0.5);
      const barFill = new Sprite(this.art.get('white').texture);
      barFill.tint = 0xe9b13a; barFill.anchor.set(0, 0.5);
      const pill = new Graphics();
      const label = new Text({
        text: '',
        style: { fontFamily: TEXT_FONT, fontSize: 22, fontWeight: '600', fill: '#fbf1d8' },
      });
      label.anchor.set(0.5, 0.5);
      hud.addChild(barBack, barFill, pill, label);
      hud.visible = false;
      root.addChild(body, hud);
      this.layer.addChild(root);
      return { id, size, c, root, body, empty: false, winter: this.winter, hud, barBack, barFill, pill, label, labelKey: '' };
    });
    for (const m of old.values()) m.root.destroy({ children: true });
    this.layer.sortDirty = true; // siirretyt järjestetään kuten uudet
  }

  /** Kaataa puun, jonka kuva oli tässä kohdassa. */
  fell(tree: { texture: Texture; x: number; y: number; anchorX: number; anchorY: number; scaleX: number }, now: number): void {
    if (this.falling.length > 12) return;
    const s = new Sprite(tree.texture);
    s.anchor.set(tree.anchorX, tree.anchorY); s.position.set(tree.x, tree.y); s.scale.set(tree.scaleX);
    s.zIndex = tree.y / U;
    this.layer.addChild(s);
    this.falling.push({ s, born: now, side: hash(Math.round(tree.x), Math.round(tree.y), 5) < 0.5 ? -1 : 1, at: { x: tree.x / U, y: tree.y / U } });
  }

  private snowAt = 0;
  /** Talvi lähestyy: lumiset kuvat tehdään yksi kerrallaan etukäteen. Kaikki kerralla kauden vaihtuessa pysäyttäisi pelin jopa 0,2 sekunniksi. */
  prepareWinter(now: number): void {
    if (now < this.snowAt) return;
    this.snowAt = now + 200;
    const todo = (name: ArtName): boolean => this.art.prepareWinter(name);
    for (const { e } of this.houses.values()) {
      const { b, enemy, faction, mask, dock, color } = e;
      if (e.mode === 'chart') continue;
      if (b.progress >= 1 && todo(buildingArt(b.kind, 'done', 'colour', enemy, faction, mask, dock, color))) return;
      if (b.progress >= 1 && mask && !isBlock(b.kind) && b.kind !== 'shipyard' && todo(buildingArt('wall', 'done', 'colour', enemy, faction, b.size === 1 ? mask : 10, undefined, color))) return;
    }
    for (const m of this.mines) if (todo(m.empty ? 'mineEmpty.colour' : 'mine.colour')) return;
  }

  /** Osuma rakennukseen. strict = kohta on rakennuksen ruuduissa. */
  hit(at: Vec, when: number, strict: boolean): boolean {
    for (const h of this.houses.values()) if (!h.gone && h.e.mode !== 'chart' && h.contains(at, strict ? 0.02 : 0.7)) { h.hurt = when; return true; }
    return false;
  }
  /** Tornin huippu, jos laukaus lähti tornin ruuduista. */
  towerTop(from: Vec, to: Vec): Vec | null {
    for (const h of this.houses.values()) if (!h.gone && h.e.mode !== 'chart' && MUZZLE[h.kind] && h.contains(from, 0.02)) return h.aim(to);
    return null;
  }

  frame(view: GameView, truth: RevealView | null, light: LightField, selected: readonly number[], selectedMine: number | null, tilePx: number, now: number, inView: InView, winter = false): void {
    // Kaikki lumiset kuvat samassa ruudussa nykäisisi: vaihdetaan osa kerrallaan alkaen vuodenajan vaihtumista seuraavasta ruudusta.
    this.snowLeft = winter !== this.winter ? 0 : Math.ceil((this.houses.size + this.mines.length) / SNOW_SPLIT);
    this.winter = winter;
    const snow = (was: boolean): boolean => (was === winter || this.snowLeft-- > 0 ? winter : was);
    const source = truth ?? view, n = this.mapSize;
    if (this.linked !== source) { // muurien liitokset lasketaan kerran askeleessa
      this.linked = source;
      const side = (team: number): BuildingView[] => truth!.buildings.filter((b) => b.team === team);
      this.links = truth ? { own: addLinks(new Set(), side(0), n), enemy: addLinks(new Set(), side(1), n) }
        : { own: addLinks(addLinks(new Set(), view.buildings, n), view.allyBuildings, n), enemy: addLinks(addLinks(new Set(), view.enemyBuildings, n), view.chart.buildings.values(), n) };
    }
    const keep = new Set<string>();
    const middle = (b: { x: number; y: number; size: number }): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });
    const show = (key: string, b: BuildingView, mode: Mode, enemy: boolean, shareOf: () => number, faction?: Faction, color?: number): void => {
      keep.add(key);
      const links = enemy ? this.links.enemy : this.links.own;
      const e: Entry = { key, b, mode, enemy, faction: faction ?? (enemy ? view.enemyFaction : view.faction), mask: b.size === 1 ? maskAt(links, b.x, b.y, n) : sides(links, b, n), color, dock: b.kind === 'shipyard' ? this.dockOf(b) : undefined };
      let h = this.houses.get(key);
      if (!h) { h = new House(this.art, e); h.winter = winter; this.houses.set(key, h); (mode === 'chart' ? this.chart : this.layer).addChild(h.root); }
      const near = inView(h.c.x, h.c.y), share = near ? shareOf() : 0; // näkymän ulkopuolella valoa ei tarvitse laskea
      h.root.visible = near && !(mode === 'chart' && share >= 1);
      if (h.root.visible) h.set(e, share, mode === 'own' && selected.includes(b.id), tilePx, now, snow(h.winter)); else h.e = e;
    };
    if (truth) for (const b of truth.buildings) show(`t${b.team}.${b.id}`, b, 'truth', b.team === 1, () => 1, b.faction, b.color);
    else {
      const ownColor = view.playerColor;
      for (const b of view.buildings) show(`o${b.id}`, b, 'own', false, () => lit(light, middle(b)), view.faction, ownColor);
      for (const b of view.allyBuildings) show(`a${b.id}`, { ...b, builders: 0, queue: [] }, 'ally', false, () => lit(light, middle(b)), b.faction, b.color);
      const seen = new Map<number, number>();
      for (const b of view.enemyBuildings) {
        show(`e${b.id}`, { ...b, builders: 0, queue: [] }, 'enemy', true, () => {
          // Riittää, että jokin kulma on valossa.
          const lo = 0.2, hi = b.size - 0.2;
          let share = 0;
          for (const [dx, dy] of [[b.size / 2, b.size / 2], [lo, lo], [hi, lo], [lo, hi], [hi, hi]]) share = Math.max(share, lit(light, { x: b.x + dx, y: b.y + dy }));
          if (!view.chart.buildings.has(b.id)) share = 1; // kartalla ei ole vielä mustekuvaa
          seen.set(b.id, share);
          return share;
        }, b.faction, b.color);
      }
      for (const b of view.chart.buildings.values()) {
        show(`c${b.id}`, { ...b, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [] }, 'chart', true, () => seen.get(b.id) ?? lit(light, middle(b)), b.faction, b.color);
      }
    }
    for (const [key, h] of this.houses) {
      if (keep.has(key)) continue;
      // Kartan merkintä ja näkyvistä jäänyt vihollisen rakennus katoavat ilman romahdusta.
      const fell = h.e.mode === 'own' || h.e.mode === 'ally' || (h.e.mode === 'enemy' && lit(light, h.c) > 0.9);
      if (!fell || !h.root.visible || !h.collapse(now)) { h.root.destroy({ children: true }); this.houses.delete(key); }
    }
    const mineMap = new Map<number, MineView>(view.mines.map((m) => [m.tile, m]));
    const truthMines = truth ? new Map(truth.mines.map((m) => [m.y * n + m.x, m.gold])) : null;
    const baseMineW = this.art.get('mine.colour').w;
    for (const m of this.mines) {
      const info = mineMap.get(m.id);
      const gold = truthMines ? (truthMines.get(m.id) ?? 1) : (info?.gold ?? 1);
      const empty = gold <= 0;
      const w = snow(m.winter);
      if (empty !== m.empty || w !== m.winter) { m.empty = empty; m.winter = w; dress(m.body, this.art, empty ? 'mineEmpty.colour' : 'mine.colour', baseMineW * (m.size / 2), w); }
      const l = lit(light, m.c);
      m.body.alpha = l; m.body.visible = l > 0;
      const showHud = !truth && !!info && info.live && l > 0.35 && inView(m.c.x, m.c.y);
      m.hud.visible = showHud;
      if (showHud && info) this.updateMineHud(m, info, tilePx);
    }
    const chosenMine = !truth && selectedMine !== null ? mineMap.get(selectedMine) : undefined;
    if (chosenMine) {
      const s = chosenMine.size ?? 2;
      if (!this.mineRing) {
        this.mineRing = new Sprite();
        this.mineRing.tint = 0xfff07a;
        this.chart.addChild(this.mineRing);
      }
      dress(this.mineRing, this.art, 'ring.building', s * 1.66);
      this.mineRing.visible = true;
      this.mineRing.position.set((chosenMine.x + s / 2) * U, (chosenMine.y + s / 2) * U);
      this.mineRing.zIndex = chosenMine.y + s * 0.25;
    } else if (this.mineRing) this.mineRing.visible = false;
    this.falling = this.falling.filter((f) => {
      const t = (now - f.born) / FALL_MS;
      if (t >= 1) { f.s.destroy(); return false; }
      const a = Math.min(1, t / 0.5) ** 2.6, shake = t < 0.12 ? Math.sin(now / 18) * 0.03 : 0, bounce = t > 0.5 && t < 0.66 ? Math.sin(((t - 0.5) / 0.16) * Math.PI) * 0.07 : 0;
      f.s.rotation = f.side * (a * 1.5 - bounce) + shake;
      f.s.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      return true;
    });
  }

  private updateMineHud(m: Mine, info: MineView, tilePx: number): void {
    const empty = info.gold <= 0, full = !empty && info.workers >= info.maxWorkers;
    const k = Math.max(1, 15 / tilePx);
    const ms = m.size / 2;
    const barY = -1.32 * ms * U;
    m.barBack.visible = m.barFill.visible = !empty;
    if (!empty) {
      const w = 1.6 * ms * U, h = 0.16 * U * k, part = clamp(info.gold / info.maxGold);
      m.barBack.position.set(0, barY); m.barBack.scale.set((w + 4 * k) / 8, (h + 4 * k) / 8);
      m.barFill.position.set(-w / 2, barY); m.barFill.scale.set((w * part) / 8, h / 8);
      m.barFill.tint = part <= 0.2 ? 0xd96b27 : 0xe9b13a;
    }
    const showText = tilePx >= 12;
    m.pill.visible = m.label.visible = showText;
    if (!showText) return;
    const text = empty ? tr('Empty', 'Tyhjä') : `${info.workers}/${info.maxWorkers} · ${fmtGold(info.gold)}`;
    const key = `${text}|${full ? 1 : 0}|${empty ? 1 : 0}`;
    if (key !== m.labelKey) {
      m.labelKey = key;
      m.label.text = text;
      m.label.style.fill = empty ? '#cfc2ab' : full ? '#ffcf70' : '#fbf1d8';
      const pw = m.label.width + 18, ph = m.label.height + 6;
      m.pill.clear()
        .roundRect(-pw / 2, -ph / 2, pw, ph, 6)
        .fill({ color: 0x2a1a0e, alpha: 0.86 })
        .stroke({ color: full ? 0xe9b13a : empty ? 0x7c6a56 : 0x5c432b, width: 2, alpha: 0.95 });
    }
    const scale = Math.max(0.6, Math.min(1.5, 22 / tilePx)) * (U / 32) * 0.52;
    const labelY = empty ? -1.36 * ms * U : barY - (0.28 + 0.12 * k) * U;
    m.pill.position.set(0, labelY); m.pill.scale.set(scale);
    m.label.position.set(0, labelY); m.label.scale.set(scale);
  }

  /** Ruudun maasto pelaajan tietojen mukaan. Asetetaan tiedostossa renderer.ts. */
  known: (i: number) => number = () => T.UNKNOWN;
  private docks = new Map<string, SeaSide | undefined>();
  /** Telakan sivu: näkymästä, ja kartan merkinnälle tunnetusta maastosta (sivu ei muutu, joten se muistetaan). */
  private dockOf(b: { x: number; y: number; size: number; dock?: SeaSide }): SeaSide | undefined {
    if (b.dock) return b.dock;
    const key = `${b.x},${b.y}`;
    let d = this.docks.get(key);
    if (d === undefined) {
      const s = dockSides(this.known, this.mapSize, b.x, b.y, b.size);
      d = s.dock ?? s.maybe ?? undefined;
      if (s.dock) this.docks.set(key, d);
    }
    return d;
  }

  /** Sijoitettava rakennus, rakennusveto sekä jonossa olevat haamurakennukset. known antaa ruudun maaston pelaajan tietojen mukaan. */
  place(o: Overlay | null, buildings: readonly BuildingView[], known: (i: number) => number, tilePx: number, now: number): void {
    const p = o?.placing ?? null, queued = o?.queuedBuilds ?? [], g = this.tiles, st = this.ghosts;
    this.circles(o, buildings, tilePx);
    g.clear(); st.begin();
    if (!p && !queued.length) { st.end(); return; }
    const n = this.mapSize, px = U / tilePx;
    const hasBlock = (p !== null && isBlock(p.kind)) || queued.some((q) => isBlock(q.kind));
    let joined: Links | null = null;
    if (hasBlock) {
      joined = new Set(this.links.own);
      for (const q of queued) if (isBlock(q.kind)) addLinks(joined, [{ kind: q.kind, x: q.x, y: q.y, size: BUILDINGS[q.kind].size }], n);
      if (p && isBlock(p.kind)) {
        const size = BUILDINGS[p.kind].size;
        addLinks(joined, p.tiles.map((t) => ({ kind: p.kind, x: t.at.x, y: t.at.y, size })), n);
      }
    }
    if (queued.length) {
      const sortedQueued = [...queued].sort((a, b) => (a.y + BUILDINGS[a.kind].size * 0.78) - (b.y + BUILDINGS[b.kind].size * 0.78));
      for (const q of sortedQueued) {
        const size = BUILDINGS[q.kind].size;
        g.roundRect(q.x * U + 2, q.y * U + 2, size * U - 4, size * U - 4, 5)
          .fill({ color: q.affordable ? 0xfbf1d2 : 0xc8321f, alpha: q.affordable ? 0.14 : 0.22 })
          .stroke({ width: Math.max(1.5, 1.4 * px), color: q.affordable ? 0x3f9a35 : 0xc8321f, alpha: q.affordable ? 0.55 : 0.75 });
        const c = { x: q.x + size / 2, y: q.y + size / 2 };
        const dock = q.kind === 'shipyard' ? this.dockOf({ x: q.x, y: q.y, size }) : undefined;
        const name = buildingArt(q.kind, 'done', 'colour', false, this.faction, isBlock(q.kind) && joined ? maskAt(joined, q.x, q.y, n) : 0, dock, this.color);
        st.put(name, c.x, c.y, 1, q.affordable ? 0.56 : 0.6, 0, q.affordable ? 0xffffff : 0xff6b5b, 'normal', dock === 'w');
      }
    }
    if (p) {
      const size = BUILDINGS[p.kind].size;
      const sortedTiles = [...p.tiles].sort((a, b) => (a.at.y + size * 0.78) - (b.at.y + size * 0.78));
      for (const { at, result, affordable } of sortedTiles) {
        const bad: boolean[] = [], unknown = result === 'unknown', ok = result === 'ok', yard = p.kind === 'shipyard';
        for (let i = 0; i < size * size; i++) {
          const x = at.x + (i % size), y = at.y + ((i / size) | 0), c = x < 0 || y < 0 || x >= n || y >= n ? -1 : known(y * n + x);
          // Telakka saa ulottua veteen (sim/yard.ts): vesi- ja jääruudut eivät ole sen esteitä.
          bad.push(c < 0 || (c !== T.GRASS && !(yard && (c === T.WATER || c === T.ICE)))
            || buildings.some((b) => x >= b.x && y >= b.y && x < b.x + b.size && y < b.y + b.size));
        }
        const all = unknown || !bad.includes(true); // jos syy ei ole maastossa, koko ala on punainen
        for (let i = 0; i < size * size; i++) {
          const x = (at.x + (i % size)) * U, y = (at.y + ((i / size) | 0)) * U, red = !ok && (all || bad[i]);
          if (unknown) g.rect(x, y, U, U).fill({ color: 0xf0dfae, alpha: 0.62 });
          g.roundRect(x + 1.5, y + 1.5, U - 3, U - 3, 4).fill({ color: red ? 0xc8321f : 0x3f9a35, alpha: unknown ? 0.34 : 0.42 })
            .stroke({ width: Math.max(1.6, 1.5 * px), color: red ? 0x8e1a0e : 0x1f5f20, alpha: 0.85 });
        }
        const c = { x: at.x + size / 2, y: at.y + size / 2 };
        const dock = p.kind === 'shipyard' && !bad.includes(true) ? this.dockPreview(at, size, known, ok, px) : undefined;
        const name = buildingArt(p.kind, 'done', unknown ? 'ink' : 'colour', false, this.faction, isBlock(p.kind) && joined ? maskAt(joined, at.x, at.y, n) : 0, dock, this.color);
        const tint = ok ? (affordable === false ? 0xff6b5b : 0xe4ffd8) : unknown ? 0xffc9ae : 0xff9f8c;
        st.put(name, c.x, c.y, 1, (unknown ? 0.6 : 0.68) + 0.06 * Math.sin(now / 260), 0, tint, 'normal', dock === 'w');
        if (unknown) st.put('badge.question', c.x, c.y, Math.max(size > 1 ? 0.9 : 0.6, 26 * px / U) / 0.55);
      }
    }
    st.end();
  }

  /** Telakan esikatselu: merenpuoleinen sivu sinisenä nuolen kera; jos sitä ei ole, sivujen maaruudut punaisina. Palauttaa kuvan suunnan. */
  private dockPreview(at: Vec, size: number, known: (i: number) => number, ok: boolean, px: number): SeaSide | undefined {
    const g = this.tiles, n = this.mapSize, d = dockSides(known, n, at.x, at.y, size), side = d.dock ?? d.maybe;
    const strip = (s: SeaSide, color: number, alpha: number): void => {
      for (const t of sideTiles(s, at.x, at.y, size)) {
        if (t.x < 0 || t.y < 0 || t.x >= n || t.y >= n) continue;
        g.roundRect(t.x * U + 3, t.y * U + 3, U - 6, U - 6, 5).fill({ color, alpha }).stroke({ width: Math.max(1.4, 1.3 * px), color, alpha: Math.min(1, alpha * 2.2) });
      }
    };
    if (side) {
      strip(side, d.dock ? 0x2f7fc0 : 0xd8b25a, 0.5);
      // Nuoli rakennuksen keskeltä merelle: laivat lähtevät tästä
      const v = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }[side], cx = (at.x + size / 2) * U, cy = (at.y + size / 2) * U;
      const tip = { x: cx + v[0] * (size / 2 + 2.3) * U, y: cy + v[1] * (size / 2 + 2.3) * U }, back = { x: cx + v[0] * (size / 2 + 1.35) * U, y: cy + v[1] * (size / 2 + 1.35) * U };
      const w = 0.42 * U, k = { x: -v[1], y: v[0] };
      g.poly([tip.x, tip.y, back.x + k.x * w, back.y + k.y * w, back.x - k.x * w, back.y - k.y * w]).fill({ color: ok ? 0x2f7fc0 : 0xd8b25a, alpha: 0.85 }).stroke({ width: Math.max(1.5, 1.4 * px), color: 0x14324e, alpha: 0.9 });
      return side;
    }
    // Ei merenpuoleista sivua: näytetään, mitkä sivujen ruudut ovat maata
    for (const s of ['n', 'e', 's', 'w'] as const) for (const t of sideTiles(s, at.x, at.y, size)) {
      if (t.x < 0 || t.y < 0 || t.x >= n || t.y >= n) continue;
      const c = known(t.y * n + t.x), sea = c === T.WATER || c === T.ICE;
      g.roundRect(t.x * U + 4, t.y * U + 4, U - 8, U - 8, 5).fill({ color: sea ? 0x2f7fc0 : 0xc8321f, alpha: sea ? 0.3 : 0.18 });
    }
    return undefined;
  }

  /** Näkö- ja ampumakehä sijoitettavalle ja valituille torneille. */
  private circles(o: Overlay | null, buildings: readonly BuildingView[], tilePx: number): void {
    const p = o?.lightPreview === false ? null : o?.placing, own = buildings.filter((b) => o?.selectedBuildings.includes(b.id));
    const spots: { c: Vec; r: number; light: boolean }[] = [];
    const add = (kind: BuildingKind, at: Vec, sight: boolean): void => {
      const c = { x: at.x + BUILDINGS[kind].size / 2, y: at.y + BUILDINGS[kind].size / 2 }, shoots = SHOOTS[kind];
      if (shoots) spots.push({ c, r: shoots, light: false }); else if (kind === 'scoutTower' && sight) spots.push({ c, r: BUILDINGS[kind].light, light: true });
    };
    if (p) for (const t of p.tiles) add(p.kind, t.at, true); else for (const b of own) add(b.kind, b, false);
    const key = spots.map((s) => `${s.c.x},${s.c.y},${s.r}`).join() + Math.round(Math.log2(tilePx) * 4);
    if (key === this.rangeKey) return;
    this.rangeKey = key;
    const g = this.range, px = U / tilePx;
    g.clear();
    for (const { c, r, light } of spots) {
      g.circle(c.x * U, c.y * U, r * U).fill({ color: light ? 0xffe9a0 : 0xa82a1a, alpha: light ? 0.16 : 0.09 });
      dashedCircle(g, c, r, 0xfbf1d2, Math.max(4.4, 4 * px), 0.65);
      dashedCircle(g, c, r, light ? 0xb07a14 : 0xa82a1a, Math.max(2.6, 2.2 * px), 0.95);
    }
  }
}
