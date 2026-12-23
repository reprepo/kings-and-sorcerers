// Käskyt ja hiiren palaute: käskyalue, tähtäys ja valintalaatikko.
import { getLang } from '../i18n';
import { Container, Graphics, Sprite } from 'pixi.js';
import { canAimTower, canRally, FLAGSHIP, isShip, WEATHER } from '../sim/data';
import { STATS, TOWERS } from '../sim/units';
import { ATTACK_AREA_RADIUS, MAP_SIZE, PLAYER_COLORS, type Faction, type GameView, type OwnView, type RallyPoint, type RevealView, type Vec } from '../sim/types';
import { unitArt, type Art } from './art';
import { Dashes } from './dashes';
import { spans } from './features';
import { U } from './ground';
import type { Overlay } from './renderer';
import { RouteLayer } from './routes';
import { Stamps } from './stamps';

const INK = 0x33200f, CREAM = 0xfbf1d2, RED = 0xa82a1a, BLUE = 0x2b5796, GOLD = 0xc98a1c;
const DEFAULT_OWN_COLOR = 0x3f74bd;
const PATROL = 0xb03a7a; // partio: ruusunpunainen, erottuu muista käskyväreistä
const TONES = { move: BLUE, attack: RED, fight: GOLD, patrol: PATROL, gather: 0x4d7a2a, build: 0x9a6427, cast: 0x7a3fc4, follow: 0x227894 } as const;
const AREA_TONES = {
  repair: 0x2e8a64,
  assist: 0x9a6427,
  gatherWood: 0x4d7a2a,
  gatherGold: 0xc98a1c,
  attack: RED,
  fight: GOLD,
} as const;

function areaColorOf(kind: string, resource?: 'gold' | 'wood', fight?: boolean): number {
  if (kind === 'repair') return AREA_TONES.repair;
  if (kind === 'assist') return AREA_TONES.assist;
  if (kind === 'gather') return resource === 'gold' ? AREA_TONES.gatherGold : AREA_TONES.gatherWood;
  if (kind === 'attack') return AREA_TONES.attack;
  if (kind === 'fight' || (kind === 'move' && fight)) return AREA_TONES.fight;
  return BLUE;
}

function rallyColor(rally: RallyPoint, ownColor: number): number {
  switch (rally.kind) {
    case 'attack':
    case 'fight':
      return 0xc4402f;
    case 'follow':
      return 0x3d9970;
    case 'gather':
      return rally.resource === 'wood' ? 0x4e8c44 : 0xd4a438;
    case 'assist':
    case 'repair':
      return 0xc88a32;
    case 'move':
    default:
      return ownColor;
  }
}

/** Omat laivat, jotka saavat lippulaivan vahvistuksen: sama sääntö kuin simulaatiossa (naval.ts auraOf), mutta pelaajan tiedoista.
 *  Lippulaiva itse ja kyydissä olevat eivät saa vahvistusta. */
export function auraTargets(own: readonly Pick<OwnView, 'id' | 'kind' | 'x' | 'y' | 'aboard' | 'thrall' | 'live'>[], flags: readonly Pick<OwnView, 'x' | 'y'>[]): Set<number> {
  const out = new Set<number>();
  for (const s of own) {
    if (!isShip(s.kind) || s.kind === 'flagship' || s.aboard || s.thrall || !s.live) continue;
    if (flags.some((f) => Math.hypot(f.x - s.x, f.y - s.y) <= FLAGSHIP.aura)) out.add(s.id);
  }
  return out;
}

/** Loitsun tähtäys: loitsijan paikka ja kantama, osoitettu kohde ja kelpaako se. splash = alueloitsun räjähdyssäde,
 *  area = säävelhon alueen säde, tiles = jääsillan ala (ice = ruutu jäätyy). */
export interface SpellAim { from: Vec; range: number; target: Vec | null; ok: boolean; splash?: number; spots?: Vec[]; area?: number; tiles?: { x: number; y: number; ice: boolean }[] } // spots = kaikki kohteet, joihin loitsu kelpaa

export function dashedCircle(g: Graphics, c: Vec, r: number, color: number, width: number, alpha: number, turn = 0, gap = 0.45): void {
  const n = Math.max(12, Math.round(r * 5)), step = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    const a = turn + i * step, b = a + step * (1 - gap);
    g.moveTo((c.x + Math.cos(a) * r) * U, (c.y + Math.sin(a) * r) * U).arc(c.x * U, c.y * U, r * U, a, b);
  }
  g.stroke({ width, color, alpha, cap: 'round' });
}

export interface SpotlightScreen { x: number; y: number; r: number; w: number; h: number; intensity: number }

export class OrderLayer {
  readonly below = new Container();  // yksiköiden alla
  readonly above = new Container();  // yksiköiden päällä
  readonly screen = new Graphics();  // ruudun pikseleissä
  private areas: { g: Graphics; key: string }[] = []; // yksi kehä komentajaa kohti
  private areaLayer = new Container();
  private routes: RouteLayer;
  private areaOrders = new Graphics();
  private followLines = new Graphics();  // nuolenkärjet ja kohteen renkaat
  private followHalo = new Dashes();
  private followDash = new Dashes();
  private patrolLines = new Graphics();
  private lineOrders = new Graphics(); // annettujen linjakäskyjen viivat ja paikat, joukkojen alla
  private rallyLine = new Graphics();
  private rallyCloth = new Sprite();
  private rallyPole = new Sprite();
  private rallyFaction: Faction | '' = '';
  private live = new Graphics();
  private aimLayer = new Container();
  private aim: Stamps;
  private lies = new Container();
  private lieLines = new Graphics();
  private lieStamps: Stamps;
  private lieKey: RevealView | null = null;
  private lieZoom = 0;
  private mapSize = MAP_SIZE;
  private auraRing = new Graphics();  // valitun lippulaivan vahvistusalue
  private auraKey = '';
  private reachRing = new Graphics(); // maatykin kantama, kun valitulla lippulaivalla tähdätään hyökkäystä tai maapistettä
  private auraMarks: Stamps;          // vahvistusta saavien laivojen merkit

  constructor(private art: Art) {
    this.routes = new RouteLayer(art);
    this.below.addChild(this.areaLayer, this.areaOrders, this.routes.view, this.followHalo.view, this.followDash.view, this.followLines, this.patrolLines, this.lineOrders);
    const lieImages = new Container();
    this.lies.addChild(lieImages, this.lieLines);
    this.rallyCloth.visible = this.rallyPole.visible = false;
    this.above.addChild(this.routes.top, this.lies, this.rallyLine, this.live, this.aimLayer, this.rallyCloth, this.rallyPole);
    this.aim = new Stamps(art, this.aimLayer);
    this.lieStamps = new Stamps(art, lieImages);
    this.areaLayer.addChild(this.auraRing, this.reachRing);
    const marks = new Container();
    this.above.addChild(marks);
    this.auraMarks = new Stamps(art, marks);
  }

  setMapSize(n: number): void {
    this.mapSize = n;
    this.routes.setMapSize(n);
  }

  spell: SpellAim | null = null;

  /** Valitun lippulaivan vahvistusalue (kultainen katkoviiva) ja merkki niiden omien laivojen yllä, jotka saavat vahvistuksen nyt.
   *  Käskyalue (MINI_RADIUS) näkyy jo muiden komentajien tapaan commandAreas-kehänä. */
  private drawFlagshipAura(view: GameView, alpha: number, o: Overlay, px: number, zoom: number, now: number, revealed: boolean): void {
    const at = (u: { x: number; y: number; px: number; py: number }): Vec => ({ x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha });
    const flags = revealed ? [] : view.own.filter((u) => u.kind === 'flagship' && u.live && !u.thrall && !u.aboard && o.selected.has(u.id));
    this.auraMarks.begin();
    const key = `${zoom}`;
    if (this.auraKey !== key) {
      this.auraKey = key;
      this.auraRing.clear();
      dashedCircle(this.auraRing, { x: 0, y: 0 }, FLAGSHIP.aura, CREAM, Math.max(2.4, 3 * px), 0.3, 0, 0.55);
      dashedCircle(this.auraRing, { x: 0, y: 0 }, FLAGSHIP.aura, GOLD, Math.max(1.6, 1.8 * px), 0.75, 0, 0.55);
      const reach = STATS.flagship.shore!.range;
      this.reachRing.clear();
      dashedCircle(this.reachRing, { x: 0, y: 0 }, reach, CREAM, Math.max(4, 3.8 * px), 0.5);
      dashedCircle(this.reachRing, { x: 0, y: 0 }, reach, RED, Math.max(2.4, 2 * px), 0.85);
    }
    this.auraRing.visible = flags.length > 0;
    this.reachRing.visible = flags.length > 0 && o.aim === 'attack';
    if (flags.length) {
      const c = at(flags[0]!);
      this.auraRing.position.set(c.x * U, c.y * U);
      this.reachRing.position.set(c.x * U, c.y * U);
      this.auraRing.rotation = now / 9000;
      const boosted = auraTargets(view.own, flags);
      for (const s of view.own) {
        if (!boosted.has(s.id)) continue;
        const p = at(s);
        this.auraMarks.put('aura.mark', p.x, p.y + 0.55 + Math.sin(now / 300 + s.id) * 0.04, 1.15, 0.95); // vesirajan alla: purjeet eivät peitä
      }
    }
    this.auraMarks.end();
  }

  reset(): void {
    this.lieKey = null;
    this.spell = null;
    this.rallyLine.clear();
    this.rallyCloth.visible = this.rallyPole.visible = false;
  }

  frame(view: GameView, alpha: number, o: Overlay, tilePx: number, now: number, revealed: boolean, spotlightScreen: SpotlightScreen | null = null): void {
    const px = U / tilePx, zoom = Math.round(Math.log2(tilePx) * 4), big = Math.max(1, 20 / tilePx / 0.8);
    this.below.visible = this.routes.top.visible = !revealed;

    // Käskyalueet kulkevat kuninkaan ja minikomentajien mukana.
    view.commandAreas.forEach((c, i) => {
      const a = this.areas[i] ??= { g: this.areaLayer.addChild(new Graphics()), key: '' }, key = `${zoom},${c.r}`;
      if (a.key !== key) {
        a.key = key;
        a.g.clear();
        dashedCircle(a.g, { x: 0, y: 0 }, c.r, CREAM, Math.max(2.6, 3.4 * px), 0.28);
        dashedCircle(a.g, { x: 0, y: 0 }, c.r, INK, Math.max(1.5, 1.5 * px), 0.5);
      }
      a.g.position.set((c.px + (c.x - c.px) * alpha) * U, (c.py + (c.y - c.py) * alpha) * U);
    });
    this.areas.forEach((a, i) => { a.g.visible = i < view.commandAreas.length; });
    this.drawFlagshipAura(view, alpha, o, px, zoom, now, revealed);

    if (!revealed) this.routes.frame(view, alpha, o, tilePx, now);
    this.drawActiveAreas(view, o, tilePx, now, revealed);
    this.drawFollowLines(view, alpha, o, tilePx, now, revealed);
    this.drawPatrols(view, o, tilePx, now, revealed);
    this.drawRally(view, alpha, o, tilePx, now, revealed);
    this.lineOrders.clear();
    if (!revealed) for (const l of o.lines ?? []) this.drawFormation(this.lineOrders, l, tilePx, l.faint ? 0.6 : 1);

    // Painallusten palaute ja tähtäys
    const g = this.live;
    g.clear();
    this.aim.begin();
    for (const f of o.flashes) {
      const t = (now - f.born) / 620;
      if (t < 0 || t >= 1) continue;
      const e = 1 - (1 - t) ** 3, c = TONES[f.tone], r = Math.max(0.75 * U, 17 * px), w = Math.max(0.1 * U, 2.6 * px);
      g.ellipse(f.at.x * U, f.at.y * U, r * (1.25 - 0.95 * e), r * 0.72 * (1.25 - 0.95 * e)).stroke({ width: w * 2, color: CREAM, alpha: (1 - t) * 0.7 });
      g.ellipse(f.at.x * U, f.at.y * U, r * (1.25 - 0.95 * e), r * 0.72 * (1.25 - 0.95 * e)).stroke({ width: w, color: c, alpha: 1 - t * t });
      for (let i = 0; i < 4; i++) { // nuolenkärjet osoittavat kohtaan
        const a = i * Math.PI / 2 + Math.PI / 4, d = r * (1.7 - 1.0 * e), co = Math.cos(a), si = Math.sin(a) * 0.72, s = r * 0.26;
        const x = f.at.x * U + co * d, y = f.at.y * U + si * d;
        g.poly([x - co * s, y - si * s, x + co * s - si * s, y + si * s + co * s, x + co * s + si * s, y + si * s - co * s]).fill({ color: c, alpha: 1 - t * t });
      }
    }
    if (o.areaDrag && !revealed) this.drawAreaDrag(g, o.areaDrag, tilePx, now);
    else if (o.areaAim && o.hover && !revealed) this.drawAreaAim(g, o.areaAim, o.hover, tilePx, now);
    if (o.formation && !revealed) this.drawFormation(g, o.formation, tilePx);
    if (o.aim && o.hover && !o.formation && !o.areaDrag && !revealed) {
      const turn = now / 5200;
      if (o.aim === 'attack') {
        if (o.raze) { // rengas kohteen ympärillä eikä alue: klikkaus koskee vain tätä omaa
          const { at, r } = o.raze;
          g.circle(at.x * U, at.y * U, r * U).fill({ color: RED, alpha: 0.28 });
          dashedCircle(g, at, r, CREAM, Math.max(6, 5.2 * px), 0.7, turn * 3, 0.4);
          dashedCircle(g, at, r, RED, Math.max(3.6, 3 * px), 1, turn * 3, 0.4);
        } else if (o.aimSplash && o.aimSplash > 0) {
          const r = o.aimSplash, c = Math.max(0.28 * U, 7 * px);
          g.circle(o.hover.x * U, o.hover.y * U, r * U).fill({ color: RED, alpha: 0.14 });
          dashedCircle(g, o.hover, r, CREAM, Math.max(5, 4.4 * px), 0.6, turn);
          dashedCircle(g, o.hover, r, RED, Math.max(3, 2.4 * px), 0.95, turn);
          const x = o.hover.x * U, y = o.hover.y * U;
          g.moveTo(x - c, y).lineTo(x + c, y).moveTo(x, y - c).lineTo(x, y + c).stroke({ width: Math.max(5.5, 4.8 * px), color: CREAM, alpha: 0.75, cap: 'round' });
          g.moveTo(x - c, y).lineTo(x + c, y).moveTo(x, y - c).lineTo(x, y + c).stroke({ width: Math.max(2.8, 2.4 * px), color: RED, alpha: 0.95, cap: 'round' });
        } else {
          g.circle(o.hover.x * U, o.hover.y * U, ATTACK_AREA_RADIUS * U).fill({ color: RED, alpha: 0.1 });
          dashedCircle(g, o.hover, ATTACK_AREA_RADIUS, CREAM, Math.max(5, 4.4 * px), 0.6, turn);
          dashedCircle(g, o.hover, ATTACK_AREA_RADIUS, RED, Math.max(3, 2.4 * px), 0.95, turn);
          if (!o.preview) this.aim.put('goal.attack', o.hover.x, o.hover.y, big, 0.95);
        }
      } else {
        const r = Math.max(0.9, 18 / tilePx);
        dashedCircle(g, o.hover, r, CREAM, Math.max(4.5, 4 * px), 0.6, turn * 3, 0.4);
        dashedCircle(g, o.hover, r, TONES[o.aim], Math.max(2.8, 2.2 * px), 1, turn * 3, 0.4);
      }
    }
    if (this.spell && !revealed) this.castAim(g, this.spell, tilePx, now);
    if (o.spotlight && !revealed) this.drawSpotlightBeacon(g, o.spotlight.at, o.spotlight.radius, o.spotlight.intensity, tilePx, now);
    this.aim.end();

    this.screen.clear();
    if (spotlightScreen && !revealed && spotlightScreen.intensity > 0.01) {
      this.drawStageSpotlight(this.screen, spotlightScreen, now);
    }
    const b = o.dragBox;
    if (b && !revealed) {
      const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
      this.screen.rect(x, y, w, h).fill({ color: CREAM, alpha: 0.16 }).stroke({ width: 3.5, color: INK, alpha: 0.55 });
      this.screen.rect(x, y, w, h).stroke({ width: 1.5, color: 0xfff3c4, alpha: 1 });
    }
  }

  /** Valittujen yksiköiden aktiiviset ja jonossa olevat BAR-alueympyrät. */
  private drawActiveAreas(view: GameView, o: Overlay, tilePx: number, now: number, revealed: boolean): void {
    const g = this.areaOrders;
    g.clear();
    if (revealed || (o.selected.size === 0 && o.queued.length === 0)) return;
    const px = U / tilePx, turn = now / 7200;
    const seen = new Set<string>();
    const ring = (at: Vec, radius: number, color: number, active: boolean): void => {
      const key = `${color}:${active ? 1 : 0}:${Math.round(at.x * 2)},${Math.round(at.y * 2)},${Math.round(radius * 2)}`;
      if (seen.has(key)) return;
      seen.add(key);
      g.circle(at.x * U, at.y * U, radius * U).fill({ color, alpha: active ? 0.075 : 0.045 });
      dashedCircle(g, at, radius, CREAM, Math.max(3.6, 3.6 * px), active ? 0.55 : 0.38, active ? turn : -turn * 0.7, 0.42);
      dashedCircle(g, at, radius, color, Math.max(2.1, 2.0 * px), active ? 0.82 : 0.58, active ? turn : -turn * 0.7, 0.42);
    };
    for (const u of view.own) {
      if (!o.selected.has(u.id)) continue;
      if (u.area) ring(u.area.at, u.area.radius, areaColorOf(u.area.kind, u.area.resource), true);
      for (const q of u.queue) {
        if (q.areaRadius) ring(q.at, q.areaRadius, areaColorOf(q.kind, q.resource, q.fight), false);
      }
    }
    for (const q of o.queued) {
      if (q.areaRadius) ring(q.at, q.areaRadius, areaColorOf(q.kind, q.resource, q.fight), false);
    }
  }

  /** Aluetilan tähtäysmerkki hiiren kohdalla ennen ympyrän vetoa. */
  private drawAreaAim(g: Graphics, action: NonNullable<Overlay['areaAim']>, hover: Vec, tilePx: number, now: number): void {
    const px = U / tilePx, color = AREA_TONES[action], turn = now / 3600;
    const pulse = 1 + 0.08 * Math.sin(now / 260);
    const r = Math.max(1.25, 24 / tilePx) * pulse;
    const c = Math.max(0.24 * U, 5.5 * px);
    g.circle(hover.x * U, hover.y * U, r * U).fill({ color, alpha: 0.09 });
    dashedCircle(g, hover, r, CREAM, Math.max(4.6, 4.2 * px), 0.65, turn, 0.38);
    dashedCircle(g, hover, r, color, Math.max(2.6, 2.3 * px), 0.95, turn, 0.38);
    const x = hover.x * U, y = hover.y * U;
    g.moveTo(x - c, y).lineTo(x + c, y).moveTo(x, y - c).lineTo(x, y + c).stroke({ width: Math.max(4.4, 4 * px), color: CREAM, alpha: 0.75, cap: 'round' });
    g.moveTo(x - c, y).lineTo(x + c, y).moveTo(x, y - c).lineTo(x, y + c).stroke({ width: Math.max(2.2, 2 * px), color, alpha: 0.95, cap: 'round' });
  }

  /** BAR-tyylinen vedettävä ympyräalue: kehä, keskipiste, sädeviiva ja alueen kohteiden korostukset. */
  private drawAreaDrag(g: Graphics, d: NonNullable<Overlay['areaDrag']>, tilePx: number, now: number): void {
    const px = U / tilePx, color = AREA_TONES[d.action], turn = now / 4800;
    const cx = d.center.x * U, cy = d.center.y * U;
    g.circle(cx, cy, d.radius * U).fill({ color, alpha: 0.12 });
    dashedCircle(g, d.center, d.radius, CREAM, Math.max(5.2, 4.6 * px), 0.72, turn, 0.36);
    dashedCircle(g, d.center, d.radius, color, Math.max(3.0, 2.5 * px), 0.96, turn, 0.36);

    // Sädeviiva keskipisteestä kursoriin
    const dx = d.cursor.x - d.center.x, dy = d.cursor.y - d.center.y, len = Math.hypot(dx, dy);
    if (len > 0.25) {
      const ux = dx / len, uy = dy / len;
      const ex = (d.center.x + ux * d.radius) * U, ey = (d.center.y + uy * d.radius) * U;
      g.moveTo(cx, cy).lineTo(ex, ey).stroke({ width: Math.max(3.6, 3.4 * px), color: CREAM, alpha: 0.65, cap: 'round' });
      g.moveTo(cx, cy).lineTo(ex, ey).stroke({ width: Math.max(1.8, 1.7 * px), color, alpha: 0.88, cap: 'round' });
    }
    const dotR = Math.max(0.18 * U, 4.2 * px);
    g.circle(cx, cy, dotR).fill({ color, alpha: 0.95 }).stroke({ width: Math.max(1.8, 2 * px), color: CREAM, alpha: 0.92 });

    // Alueen sisällä olevien kohteiden korostus
    const hiHalo = Math.max(4.0, 3.8 * px), hiStroke = Math.max(2.2, 2.0 * px);
    for (const h of d.highlights) {
      const hx = h.at.x * U, hy = h.at.y * U, hr = h.r * U;
      g.circle(hx, hy, hr).fill({ color, alpha: 0.18 }).stroke({ width: hiHalo, color: CREAM, alpha: 0.78 });
      g.circle(hx, hy, hr).stroke({ width: hiStroke, color, alpha: 0.96 });
    }
  }

  /** Vedetty tai jo käsketty muodostelma: piirretty viiva ja jokaisen yksikön kohdepiste käskyn värillä. */
  private drawFormation(g: Graphics, f: Pick<NonNullable<Overlay['lines']>[number], 'kind' | 'curve' | 'slots'>, tilePx: number, a = 1): void {
    const px = U / tilePx, tone = TONES[f.kind];
    if (f.curve.length >= 2) {
      const haloW = Math.max(0.15 * U, 4.5 * px), lineW = Math.max(0.08 * U, 2.2 * px);
      const trace = (): void => {
        g.moveTo(f.curve[0].x * U, f.curve[0].y * U);
        for (let i = 1; i < f.curve.length; i++) g.lineTo(f.curve[i].x * U, f.curve[i].y * U);
      };
      trace();
      g.stroke({ width: haloW, color: CREAM, alpha: 0.72 * a, join: 'round', cap: 'round' });
      trace();
      g.stroke({ width: lineW, color: tone, alpha: 0.9 * a, join: 'round', cap: 'round' });
    }
    const r = Math.max(0.24 * U, 5.5 * px);
    const creamW = Math.max(0.09 * U, 2.4 * px);
    const inkW = Math.max(0.05 * U, 1.3 * px);
    for (const s of f.slots) {
      const x = s.x * U, y = s.y * U;
      g.circle(x, y, r + creamW * 0.5).stroke({ width: inkW, color: INK, alpha: 0.55 * a });
      g.circle(x, y, r).fill({ color: tone, alpha: 0.95 * a }).stroke({ width: creamW, color: CREAM, alpha: 0.92 * a });
      g.circle(x, y, r * 0.28).fill({ color: CREAM, alpha: 0.72 * a });
    }
  }

  /** Maailmankoordinaattien kultainen kohdemerkki, joka säilyy näkyvissä lavavalon himmennyttyäkin. */
  private drawSpotlightBeacon(g: Graphics, at: Vec, radius: number, intensity: number, tilePx: number, now: number): void {
    const px = U / tilePx;
    const pulse = 0.5 + 0.5 * Math.sin(now / 380);
    const turn = now / 4500;
    const r = radius * (0.94 + 0.06 * pulse);
    const alpha = 0.45 + 0.45 * Math.max(intensity, pulse * 0.6);
    g.circle(at.x * U, at.y * U, r * U).fill({ color: 0xffe494, alpha: 0.06 + 0.06 * intensity });
    dashedCircle(g, at, r, CREAM, Math.max(4.5, 4.2 * px), alpha * 0.7, turn, 0.38);
    dashedCircle(g, at, r, GOLD, Math.max(2.6, 2.4 * px), alpha, turn, 0.38);
    // Neljä pientä sisäänpäin osoittavaa kultakärkeä
    const distR = (r + 0.45 + 0.25 * pulse) * U;
    const s = Math.max(0.28 * U, 7 * px);
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + Math.PI / 4;
      const co = Math.cos(a), si = Math.sin(a);
      const x = at.x * U + co * distR, y = at.y * U + si * distR;
      g.poly([
        x - co * s, y - si * s,
        x + co * s - si * s * 0.65, y + si * s + co * s * 0.65,
        x + co * s + si * s * 0.65, y + si * s - co * s * 0.65,
      ]).fill({ color: GOLD, alpha: Math.min(1, alpha + 0.1) });
    }
  }

  /** Teatraalinen lavavalo ruutukoordinaateissa: pehmeäreunainen himmennys, lämmin ylävalo ja kultainen kehä. */
  private drawStageSpotlight(g: Graphics, sp: SpotlightScreen, now: number): void {
    const { x: sx, y: sy, r, w, h, intensity } = sp;
    const pulse = 1 + 0.025 * Math.sin(now / 340);
    const sr = r * pulse;
    const outerR = sr * 1.24;
    const pad = outerR + Math.max(w, h) + 64;
    const rx0 = Math.min(0, sx - pad);
    const ry0 = Math.min(0, sy - pad);
    const rx1 = Math.max(w, sx + pad);
    const ry1 = Math.max(h, sy + pad);

    // Pääverho: tumma lämmin varjo kaiken ulkopuolelle
    g.rect(rx0, ry0, rx1 - rx0, ry1 - ry0)
      .fill({ color: 0x130b04, alpha: 0.52 * intensity })
      .circle(sx, sy, outerR)
      .cut();

    // Pehmeä reuna (3 samankeskistä rengasta)
    const rings: [number, number, number][] = [
      [sr * 1.24, sr * 1.09, 0.28],
      [sr * 1.09, sr * 0.96, 0.14],
      [sr * 0.96, sr * 0.85, 0.06],
    ];
    for (const [rOut, rIn, a] of rings) {
      g.circle(sx, sy, rOut)
        .fill({ color: 0x130b04, alpha: a * intensity })
        .circle(sx, sy, rIn)
        .cut();
    }

    // Ylhäältä laskeutuva lämmin lavavalokeila
    if (sy > -sr) {
      const topHalf = Math.max(22, sr * 0.36);
      const botHalf = sr * 0.92;
      g.poly([
        sx - topHalf, -20,
        sx + topHalf, -20,
        sx + botHalf, sy,
        sx - botHalf, sy,
      ]).fill({ color: 0xffe494, alpha: 0.09 * intensity });
    }

    // Lämmin sisähehku ja hieno kultareunus
    g.circle(sx, sy, sr * 0.92).fill({ color: 0xffebb0, alpha: 0.08 * intensity });
    g.circle(sx, sy, sr).stroke({ width: 2.5, color: 0xffe6a1, alpha: 0.65 * intensity });
  }

  /** Valittujen partioreitit: suljettu, liikkuva katkoviiva partiopisteiden kautta ja merkki jokaisessa pisteessä (BAR Patrol). */
  private drawPatrols(view: GameView, o: Overlay, tilePx: number, now: number, revealed: boolean): void {
    const g = this.patrolLines;
    g.clear();
    if (revealed || o.selected.size === 0) return;
    const px = U / tilePx, haloW = Math.max(0.14 * U, 4 * px), lineW = Math.max(0.07 * U, 2 * px);
    const dash = Math.max(0.4, 8 / tilePx), gap = Math.max(0.3, 6 / tilePx), period = dash + gap, shift = ((now / 900) % 1) * period;
    const seen = new Set<string>();
    for (const r of view.routes) {
      if (!r.unitIds.some((id) => o.selected.has(id))) continue;
      const loop = r.stops.filter((s) => s.patrol).map((s) => s.at);
      if (loop.length < 2) continue;
      const key = loop.map((p) => `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`).join(';');
      if (seen.has(key)) continue;
      seen.add(key);
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i]!, b = loop[(i + 1) % loop.length]!, dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
        if (len < 0.2) continue;
        const ux = dx / len, uy = dy / len;
        for (let d = -period + shift; d < len; d += period) {
          const d0 = Math.max(0, d), d1 = Math.min(len, d + dash);
          if (d1 - d0 < 0.06) continue;
          const x0 = (a.x + ux * d0) * U, y0 = (a.y + uy * d0) * U, x1 = (a.x + ux * d1) * U, y1 = (a.y + uy * d1) * U;
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: haloW, color: CREAM, alpha: 0.6, cap: 'round' });
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: lineW, color: TONES.patrol, alpha: 0.9, cap: 'round' });
        }
      }
      const rr = Math.max(0.3, 7 / tilePx);
      for (const p of loop) { // vinoneliö jokaisessa partiopisteessä
        g.poly([p.x * U, (p.y - rr) * U, (p.x + rr) * U, p.y * U, p.x * U, (p.y + rr) * U, (p.x - rr) * U, p.y * U])
          .fill({ color: TONES.patrol, alpha: 0.9 }).stroke({ width: Math.max(1.2, 1.4 * px), color: CREAM, alpha: 0.85 });
      }
    }
  }

  /** Valittujen seuraajien yhteys seurattavaan yksikköön (BAR-tyylinen seurantalinja). */
  private drawFollowLines(view: GameView, alpha: number, o: Overlay, tilePx: number, now: number, revealed: boolean): void {
    const g = this.followLines, halo = this.followHalo, line = this.followDash;
    g.clear();
    const followers = revealed || o.selected.size === 0 ? [] : view.own.filter((u) => u.followId && o.selected.has(u.id));
    halo.begin(); line.begin();
    if (followers.length) this.followShapes(g, halo, line, view, alpha, followers, tilePx, now);
    halo.end(CREAM, 0.72); line.end(TONES.follow, 0.92);
  }

  private followShapes(g: Graphics, halo: Dashes, line: Dashes, view: GameView, alpha: number, followers: GameView['own'], tilePx: number, now: number): void {
    const needed = new Set<number>(followers.flatMap((u) => [u.id, u.followId!])), pos = new Map<number, Vec>();
    for (const u of view.own) if (needed.has(u.id)) pos.set(u.id, u.live ? { x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha } : { x: u.x, y: u.y });
    for (const a of view.allyUnits) if (needed.has(a.id)) pos.set(a.id, { x: a.px + (a.x - a.px) * alpha, y: a.py + (a.y - a.py) * alpha });

    const px = U / tilePx, haloW = Math.max(0.16 * U, 4.4 * px), lineW = Math.max(0.09 * U, 2.3 * px);
    const ringR = Math.max(0.72, 13 / tilePx), dash = Math.max(0.45, 9 / tilePx), gap = Math.max(0.32, 6.5 / tilePx), period = dash + gap;
    const shift = ((now / 750) % 1) * period;
    const targets = new Map<number, Vec>();
    const heads: number[][] = [];

    for (const u of followers) {
      const from = pos.get(u.id), to = pos.get(u.followId!);
      if (!from || !to) continue;
      targets.set(u.followId!, to);
      const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy);
      if (len < ringR + 0.45) continue;
      const ux = dx / len, uy = dy / len, start = 0.35, end = len - ringR - 0.15;
      for (let d = start - period + shift; d < end; d += period) {
        const d0 = Math.max(start, d), d1 = Math.min(end, d + dash);
        if (d1 - d0 < 0.08) continue;
        const x0 = (from.x + ux * d0) * U, y0 = (from.y + uy * d0) * U;
        const x1 = (from.x + ux * d1) * U, y1 = (from.y + uy * d1) * U;
        halo.add(x0, y0, x1, y1, haloW);
        line.add(x0, y0, x1, y1, lineW);
      }
      // Nuolenkärki osoittaa seurattavaan
      const tipX = (from.x + ux * end) * U, tipY = (from.y + uy * end) * U, ah = Math.max(0.28 * U, 6.5 * px), aw = ah * 0.6;
      const bx = tipX - ux * ah, by = tipY - uy * ah;
      heads.push([tipX, tipY, bx - uy * aw, by + ux * aw, bx + uy * aw, by - ux * aw]);
    }
    if (heads.length) {
      // Reunat ensin ja täytöt päälle: samaan kohteeseen osoittavien nuolten reunat peittäisivät muuten toistensa kärjet.
      for (const h of heads) g.poly(h);
      g.stroke({ width: Math.max(1.2, 1.4 * px), color: CREAM, alpha: 0.8 });
      for (const h of heads) g.poly(h);
      g.fill({ color: TONES.follow, alpha: 0.95 });
    }
    for (const c of targets.values()) {
      g.ellipse(c.x * U, (c.y + 0.12) * U, ringR * U, ringR * 0.6 * U).stroke({ width: haloW, color: CREAM, alpha: 0.75 });
      g.ellipse(c.x * U, (c.y + 0.12) * U, ringR * U, ringR * 0.6 * U).stroke({ width: lineW, color: TONES.follow, alpha: 0.95 });
    }
  }

  /** Valitun tykkitornin kantama tähdätessä ja käsketty maapiste (G) punaisena hiusristikkona. */
  private drawTowerAim(g: Graphics, b: GameView['buildings'][number], o: Overlay, tilePx: number, now: number): void {
    const px = U / tilePx, range = TOWERS[b.kind]?.range ?? 0, centre = { x: b.x + b.size / 2, y: b.y + b.size / 2 };
    if (o.aim === 'attack' && range > 0) {
      dashedCircle(g, centre, range, CREAM, Math.max(4, 3.6 * px), 0.5, now / 9000);
      dashedCircle(g, centre, range, RED, Math.max(2.2, 1.8 * px), 0.8, now / 9000);
    }
    const at = b.aim;
    if (!at) return;
    const r = Math.max(0.45, 9.5 / tilePx) * U, c = r * 1.5, x = at.x * U, y = at.y * U;
    g.moveTo(centre.x * U, centre.y * U).lineTo(x, y).stroke({ width: Math.max(1.5, 1.6 * px), color: RED, alpha: 0.45 });
    g.circle(x, y, r).stroke({ width: Math.max(4.5, 4 * px), color: CREAM, alpha: 0.7 });
    g.circle(x, y, r).stroke({ width: Math.max(2.2, 2 * px), color: RED, alpha: 0.95 });
    g.moveTo(x - c, y).lineTo(x + c, y).moveTo(x, y - c).lineTo(x, y + c).stroke({ width: Math.max(2.2, 2 * px), color: RED, alpha: 0.95, cap: 'round' });
  }

  /** Valittujen kouluttavien rakennusten kokoontumispisteet: katkoviiva jokaisesta ja faction-kohtainen lippu ensimmäisenä valitun pisteessä. */
  private drawRally(view: GameView, alpha: number, o: Overlay, tilePx: number, now: number, revealed: boolean): void {
    const g = this.rallyLine;
    g.clear();
    const chosen = revealed ? [] : o.selectedBuildings.flatMap((id) => view.buildings.find((x) => x.id === id) ?? []);
    for (const b of chosen) if (canAimTower(b.kind)) this.drawTowerAim(g, b, o, tilePx, now);
    const rallying = chosen.filter((b) => canRally(b.kind));
    if (!rallying.length) {
      this.rallyCloth.visible = this.rallyPole.visible = false;
      return;
    }
    // Ensimmäisenä valittu piirretään viimeisenä, jotta sen viiva on päällimmäisenä ja lippu tulee sen pisteeseen.
    let flag: Vec = { x: 0, y: 0 };
    for (const b of rallying.reverse()) flag = this.drawRallyLine(g, view, alpha, b, tilePx, now);
    this.drawRallyFlag(view, flag, tilePx, now);
  }

  /** Yhden rakennuksen viiva ja kehä. Palauttaa lipun paikan. */
  private drawRallyLine(g: Graphics, view: GameView, alpha: number, b: GameView['buildings'][number], tilePx: number, now: number): Vec {

    const ownColor = view.playerColor !== undefined
      ? PLAYER_COLORS[view.playerColor % PLAYER_COLORS.length]
      : DEFAULT_OWN_COLOR;
    const mapSize = view.mapSize ?? this.mapSize;
    const px = U / tilePx;
    const haloW = Math.max(0.15 * U, 4.2 * px);
    const lineW = Math.max(0.085 * U, 2.2 * px);
    const rally = b.rally ?? null;

    let fx: number;
    let fy: number;
    if (!rally) {
      fx = Math.min(mapSize - 0.5, b.x + b.size + 0.42);
      fy = Math.min(mapSize - 0.5, b.y + b.size - 0.25);
      // Hienovarainen maakiekko oletuslipun tyvessä (ei katkoviivaa)
      const r = Math.max(0.32, 6.5 / tilePx);
      g.ellipse(fx * U, fy * U, r * U, r * 0.52 * U).stroke({ width: haloW * 0.8, color: CREAM, alpha: 0.48 });
      g.ellipse(fx * U, fy * U, r * U, r * 0.52 * U).stroke({ width: lineW * 0.8, color: ownColor, alpha: 0.72 });
    } else {
      const target = this.resolveRallyPos(view, alpha, rally);
      fx = target.x;
      fy = target.y;
      const color = rallyColor(rally, ownColor);
      const from = { x: b.x + b.size / 2, y: b.y + b.size / 2 };
      const dx = fx - from.x, dy = fy - from.y, len = Math.hypot(dx, dy);
      const ringR = Math.max(0.45, 9.5 / tilePx);
      const dash = Math.max(0.45, 9 / tilePx), gap = Math.max(0.32, 6.5 / tilePx), period = dash + gap;
      const shift = ((now / 750) % 1) * period;

      if (len >= ringR + 0.45) {
        const ux = dx / len, uy = dy / len;
        const start = 0.35, end = len - ringR - 0.14;
        for (let d = start - period + shift; d < end; d += period) {
          const d0 = Math.max(start, d), d1 = Math.min(end, d + dash);
          if (d1 - d0 < 0.08) continue;
          const x0 = (from.x + ux * d0) * U, y0 = (from.y + uy * d0) * U;
          const x1 = (from.x + ux * d1) * U, y1 = (from.y + uy * d1) * U;
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: haloW, color: CREAM, alpha: 0.72, cap: 'round' });
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: lineW, color, alpha: 0.92, cap: 'round' });
        }
        // Suuntanuoli lipun suuntaan
        const tipX = (from.x + ux * end) * U, tipY = (from.y + uy * end) * U;
        const ah = Math.max(0.28 * U, 6.5 * px), aw = ah * 0.6;
        const bx = tipX - ux * ah, by = tipY - uy * ah;
        g.poly([tipX, tipY, bx - uy * aw, by + ux * aw, bx + uy * aw, by - ux * aw])
          .fill({ color, alpha: 0.95 })
          .stroke({ width: Math.max(1.2, 1.4 * px), color: CREAM, alpha: 0.82 });
      }
      // Kohdekehä lipun tyvessä
      g.ellipse(fx * U, fy * U, ringR * U, ringR * 0.56 * U).stroke({ width: haloW, color: CREAM, alpha: 0.75 });
      g.ellipse(fx * U, fy * U, ringR * U, ringR * 0.56 * U).stroke({ width: lineW, color, alpha: 0.95 });
    }
    return { x: fx, y: fy };
  }

  private drawRallyFlag(view: GameView, at: Vec, tilePx: number, now: number): void {
    if (this.rallyFaction !== view.faction) {
      this.rallyFaction = view.faction;
      const pPole = this.art.get(`flag.rally.${view.faction}.pole`);
      const pCloth = this.art.get(`flag.rally.${view.faction}.cloth`);
      this.rallyPole.texture = pPole.texture;
      this.rallyPole.anchor.set(pPole.ax, pPole.ay);
      this.rallyCloth.texture = pCloth.texture;
      this.rallyCloth.anchor.set(pCloth.ax, pCloth.ay);
    }

    const pPole = this.art.get(`flag.rally.${view.faction}.pole`);
    const flagScale = Math.max(1, Math.min(2.1, 20 / tilePx));
    const baseScale = (pPole.w * U * flagScale) / pPole.texture.width;
    const wave = Math.sin(now * 0.005);
    const wave2 = Math.sin(now * 0.005 * 1.37 - 0.8);

    this.rallyPole.position.set(at.x * U, at.y * U);
    this.rallyPole.scale.set(baseScale);
    this.rallyPole.visible = true;

    this.rallyCloth.position.set(at.x * U, at.y * U);
    this.rallyCloth.scale.set(baseScale * (1 + 0.055 * wave), baseScale);
    this.rallyCloth.skew.set(0, 0.048 * wave2);
    this.rallyCloth.rotation = 0;
    this.rallyCloth.tint = view.playerColor !== undefined ? PLAYER_COLORS[view.playerColor % PLAYER_COLORS.length]! : DEFAULT_OWN_COLOR;
    this.rallyCloth.visible = true;
  }

  private resolveRallyPos(view: GameView, alpha: number, rally: RallyPoint): Vec {
    if ((rally.kind === 'follow' || rally.kind === 'repair') && rally.targetId !== undefined) {
      const own = view.own.find((u) => u.id === rally.targetId);
      if (own) return own.live ? { x: own.px + (own.x - own.px) * alpha, y: own.py + (own.y - own.py) * alpha } : { x: own.x, y: own.y };
      const ally = view.allyUnits.find((a) => a.id === rally.targetId);
      if (ally) return { x: ally.px + (ally.x - ally.px) * alpha, y: ally.py + (ally.y - ally.py) * alpha };
      return rally.at;
    }
    if (rally.kind === 'attack') {
      if (rally.targetId !== undefined) {
        const enemy = view.enemies.find((e) => e.id === rally.targetId);
        if (enemy) return { x: enemy.px + (enemy.x - enemy.px) * alpha, y: enemy.py + (enemy.y - enemy.py) * alpha };
      }
      if (rally.buildingId !== undefined) {
        const eb = view.enemyBuildings.find((x) => x.id === rally.buildingId);
        if (eb) return { x: eb.x + eb.size / 2, y: eb.y + eb.size / 2 };
      }
      return rally.at;
    }
    if ((rally.kind === 'assist' || rally.kind === 'repair') && rally.buildingId !== undefined) {
      const tb = view.buildings.find((x) => x.id === rally.buildingId);
      if (tb) return { x: tb.x + tb.size / 2, y: tb.y + tb.size / 2 };
    }
    return rally.at;
  }

  /** Kantaman ympyrä ja kohteen korostus. Liian kaukainen kohde kelpaa, loitsija kävelee silloin lähemmäs. */
  private castAim(g: Graphics, s: SpellAim, tilePx: number, now: number): void {
    const px = U / tilePx, turn = now / 5200, color = s.ok ? TONES.cast : 0x8a7f74;
    g.circle(s.from.x * U, s.from.y * U, s.range * U).fill({ color: TONES.cast, alpha: 0.08 });
    dashedCircle(g, s.from, s.range, CREAM, Math.max(5, 4.4 * px), 0.6, turn);
    dashedCircle(g, s.from, s.range, TONES.cast, Math.max(3, 2.4 * px), 0.95, turn);
    for (const c of s.spots ?? []) {
      const r = Math.max(0.55, 11 / tilePx), k = 1 + 0.06 * Math.sin(now / 260);
      g.ellipse(c.x * U, c.y * U, r * k * U, r * k * 0.62 * U).fill({ color: TONES.cast, alpha: 0.16 }).stroke({ width: Math.max(4.5, 4 * px), color: CREAM, alpha: 0.7 });
      g.ellipse(c.x * U, c.y * U, r * k * U, r * k * 0.62 * U).stroke({ width: Math.max(2.4, 2 * px), color: TONES.cast, alpha: 0.95 });
    }
    if (!s.target) return;
    const t = s.target, dx = t.x - s.from.x, dy = t.y - s.from.y, len = Math.hypot(dx, dy);
    if (s.tiles) {
      const ice = s.ok ? 0x4aa8d8 : RED, width = Math.max(1.6, 1.5 * px), back = WEATHER.bridgeLength / 2, dirX = len > 0 ? dx / len : 1, dirY = len > 0 ? dy / len : 0;
      for (const q of s.tiles) {
        g.rect(q.x * U, q.y * U, U, U).fill({ color: q.ice ? 0xdff4ff : 0x8a7f74, alpha: q.ice ? 0.55 : 0.12 });
        if (q.ice) g.rect(q.x * U, q.y * U, U, U).stroke({ width, color: ice, alpha: 0.95 });
      }
      // Pituusakselin nuoli: silta osoittaa loitsijasta poispäin.
      const tip = { x: (t.x + dirX * back) * U, y: (t.y + dirY * back) * U }, w = 0.42 * U;
      for (const [k, c] of [[Math.max(7, 6 * px), CREAM], [Math.max(3.5, 3 * px), ice]]) {
        g.moveTo((t.x - dirX * back) * U, (t.y - dirY * back) * U).lineTo(tip.x, tip.y)
          .moveTo(tip.x - (dirX + dirY) * w, tip.y - (dirY - dirX) * w).lineTo(tip.x, tip.y).lineTo(tip.x - (dirX - dirY) * w, tip.y - (dirY + dirX) * w)
          .stroke({ width: k, color: c, alpha: 0.9, cap: 'round', join: 'round' });
      }
      return;
    }
    if (s.splash || s.area) {
      const fire = !s.ok ? 0x8a7f74 : s.area ? TONES.cast : 0xd4471a, r = (s.splash ?? s.area)!;
      if (s.ok) for (let d = 0.9 + (now / 900) % 0.55; d < len - r; d += 0.55) g.circle((s.from.x + (dx / len) * d) * U, (s.from.y + (dy / len) * d) * U, Math.max(2.2, 2.2 * px)).fill({ color: fire, alpha: 0.85 }).stroke({ width: Math.max(1.2, 1.2 * px), color: CREAM, alpha: 0.8 });
      g.circle(t.x * U, t.y * U, r * U).fill({ color: fire, alpha: s.ok ? 0.16 : 0.1 });
      dashedCircle(g, t, r, CREAM, Math.max(5, 4.4 * px), 0.65, -turn * 1.6);
      dashedCircle(g, t, r, fire, Math.max(3, 2.4 * px), 0.95, -turn * 1.6);
      if (!s.ok) {
        const w = 0.45 * U;
        for (const [width, c] of [[Math.max(8, 7 * px), CREAM], [Math.max(4.5, 4 * px), RED]]) g.moveTo(t.x * U - w, t.y * U - w).lineTo(t.x * U + w, t.y * U + w).moveTo(t.x * U + w, t.y * U - w).lineTo(t.x * U - w, t.y * U + w).stroke({ width, color: c, cap: 'round' });
      }
      return;
    }
    const r = Math.max(0.95, 17 / tilePx);
    // Helmiketju loitsijasta kohteeseen
    if (s.ok) for (let d = 0.9 + (now / 900) % 0.55; d < len - r; d += 0.55) g.circle((s.from.x + (dx / len) * d) * U, (s.from.y + (dy / len) * d) * U, Math.max(2.2, 2.2 * px)).fill({ color: TONES.cast, alpha: 0.85 }).stroke({ width: Math.max(1.2, 1.2 * px), color: CREAM, alpha: 0.8 });
    g.ellipse(t.x * U, (t.y + 0.3) * U, r * U, r * 0.58 * U).fill({ color, alpha: s.ok ? 0.28 : 0.16 }).stroke({ width: Math.max(5.5, 5 * px), color: CREAM, alpha: 0.75 });
    g.ellipse(t.x * U, (t.y + 0.3) * U, r * U, r * 0.58 * U).stroke({ width: Math.max(3, 2.6 * px), color });
    if (!s.ok) { // ei kelpaa: risti
      const w = r * 0.42 * U;
      for (const [width, c] of [[Math.max(8, 7 * px), CREAM], [Math.max(4.5, 4 * px), RED]]) g.moveTo(t.x * U - w, (t.y - 0.1) * U - w).lineTo(t.x * U + w, (t.y - 0.1) * U + w).moveTo(t.x * U + w, (t.y - 0.1) * U - w).lineTo(t.x * U - w, (t.y - 0.1) * U + w).stroke({ width, color: c, cap: 'round' });
      return;
    }
    for (let i = 0; i < 4; i++) { const a = turn * 5 + (i * Math.PI) / 2; this.aim.put('spark', t.x + Math.cos(a) * r, t.y + 0.3 + Math.sin(a) * r * 0.58, Math.max(1, 20 / tilePx), 1, 0, 0xc793ff); }
  }

  /** Loppunäkymä: väärennetty silta ja valejoukot merkitään selvästi valheiksi. */
  reveal(r: RevealView | null, view: GameView, tilePx: number, now: number): void {
    this.lies.visible = !!r;
    if (!r) return;
    const zoom = Math.round(Math.log2(tilePx) * 4);
    this.lies.children[0].alpha = 0.86 + 0.14 * Math.sin(now / 380);
    if (this.lieKey === r && this.lieZoom === zoom) return;
    this.lieKey = r; this.lieZoom = zoom;
    const g = this.lieLines, px = U / tilePx, st = this.lieStamps;
    const label = Math.max(0.75, 118 / tilePx / 5), unit = Math.max(1, 25 / (tilePx * 1.7));
    g.clear(); st.begin();
    const ring = (c: Vec, rad: number): void => {
      dashedCircle(g, c, rad, CREAM, Math.max(7, 6 * px), 0.8, 0, 0.35);
      dashedCircle(g, c, rad, RED, Math.max(4, 3.2 * px), 1, 0, 0.35);
    };
    const tags: { c: Vec; rad: number }[] = [];
    for (const b of spans(r.terrain, r.fakeBridgeTiles)) {
      const p = this.art.get('bridge.ink');
      st.put('bridge.ink', b.c.x, b.c.y, b.length / p.w, 1, b.angle);
      st.put('goal.lie', b.c.x, b.c.y, (b.width * 0.62) / 0.8, 1);
      tags.push({ c: b.c, rad: Math.max(b.length, b.width) / 2 + 1 });
    }
    // Lähekkäiset valejoukot saavat yhteisen kehän ja leiman.
    const left = [...r.fakeMarks];
    while (left.length) {
      const group = [left.pop()!];
      for (let i = 0; i < group.length; i++) for (let j = left.length - 1; j >= 0; j--) {
        if (Math.hypot(left[j].x - group[i].x, left[j].y - group[i].y) < 5) group.push(...left.splice(j, 1));
      }
      group.sort((a, b) => a.y - b.y);
      const c = { x: 0, y: 0 };
      for (const m of group) { c.x += m.x / group.length; c.y += m.y / group.length; }
      let rad = 0;
      for (const m of group) {
        rad = Math.max(rad, Math.hypot(m.x - c.x, m.y - c.y));
        const mark = [...view.chart.marks.values()].find((k) => Math.hypot(k.x - m.x, k.y - m.y) < 0.3);
        st.put(unitArt(mark?.kind ?? 'swordsman', view.enemyFaction, 'mark'), m.x, m.y + 0.3, unit, 1);
      }
      for (const m of group) st.put('goal.lie', m.x, m.y - 0.35 * unit, unit * 0.95, 0.95);
      tags.push({ c, rad: rad + 1.5 * unit });
    }
    for (const t of tags) {
      ring(t.c, t.rad);
      const h = 5 * label * 0.35;
      const above = t.c.y - t.rad - h * 0.75;
      st.put(getLang() === 'fi' ? 'stamp.lie' : 'stamp.lie.en', Math.max(2.5 * label, Math.min(this.mapSize - 2.5 * label, t.c.x)), above < 0.5 ? t.c.y + t.rad + h * 0.75 : above, label);
    }
    st.end();
  }
}
