// Pingit ja piirrokset omalle puolelle: kartan päällä oleva kerros, reunanuolet ja tekstipingin kenttä.
// Merkit eivät kuulu simulaatioon. Oma merkki näkyy heti, ja liittolaisen merkit tulevat palvelimen välittäminä.
import type { SfxName } from '../audio/sfx';
import { tr } from '../i18n';
import { CLIENT_MARKS, MarkBudget } from '../net/marks';
import { LIMITS, type MarkMessage, type TeamMark } from '../net/protocol';
import { PLAYER_COLOR_HEX, type GameView, type Vec } from '../sim/types';
import { h, show } from './dom';
import { isMarkKey } from './mark-gesture';

export const PING_MS = 8000, TEXT_PING_MS = 15_000, STROKE_MS = 60_000;
const STROKE_FADE_MS = 10_000;  // viivan elinajan lopussa
const PINGS_KEPT = 12, STROKES_KEPT = 600;
const CHUNK_MS = 250;           // kesken oleva viiva lähtee liittolaiselle näin usein
const POINT_PX = 4;             // viivan pisteiden väli ruudulla
const EDGE_PX = 46;             // reunanuolen etäisyys ruudun reunasta
const EDGE_TOP_PX = 88;         // ylhäällä nuoli jää yläpalkin alle näkyviin
const QUIET_MS = 1500;          // näin pitkän tauon jälkeen liittolaisen piirto kuuluu taas

/** Tunnusväri ottelun pelaajaväristä. me = oma paikka: simulaatiossa väri on pelaajan numero, ellei sitä ole annettu. */
export const ownMarkColor = (v: Pick<GameView, 'playerColor'>, me: number): number => v.playerColor ?? me;
const hex = (color: number): string => PLAYER_COLOR_HEX[color % PLAYER_COLOR_HEX.length]!;

export interface PingMark { id: number; at: Vec; text: string; name: string; color: string; born: number; life: number }
export interface StrokeMark { points: Vec[]; color: string; born: number }

/** Näkyvissä olevat merkit. version kasvaa, kun jokin muuttuu. */
export class MarkStore {
  pings: PingMark[] = [];
  strokes: StrokeMark[] = [];
  version = 0;
  private next = 1;

  ping(at: Vec, text: string, name: string, color: number, now: number): void {
    this.pings.push({ id: this.next++, at, text, name, color: hex(color), born: now, life: text ? TEXT_PING_MS : PING_MS });
    if (this.pings.length > PINGS_KEPT) this.pings.shift();
    this.version++;
  }
  stroke(points: Vec[], color: number, now: number): StrokeMark {
    const s = { points, color: hex(color), born: now };
    this.strokes.push(s);
    if (this.strokes.length > STROKES_KEPT) this.strokes.shift();
    this.version++;
    return s;
  }
  /** Kumi: kaikki viivat pois, myös liittolaisen piirtämät. */
  clearStrokes(): void {
    if (!this.strokes.length) return;
    this.strokes = [];
    this.version++;
  }
  prune(now: number): void {
    const n = this.pings.length + this.strokes.length;
    if (!n) return;
    this.pings = this.pings.filter((p) => now - p.born < p.life);
    this.strokes = this.strokes.filter((s) => now - s.born < STROKE_MS);
    if (this.pings.length + this.strokes.length !== n) this.version++;
  }
}
/** Viivan peittävyys: täysi, kunnes se haihtuu elinaikansa lopussa. */
export const strokeAlpha = (s: StrokeMark, now: number): number => Math.max(0, Math.min(1, (STROKE_MS - (now - s.born)) / STROKE_FADE_MS));

/** Ruudun ulkopuolisen pisteen nuoli: kohta reunalla ja suunta (rad). null = piste on ruudulla. */
export function edgePoint(p: Vec, w: number, hgt: number, inset = EDGE_PX, top = inset): { x: number; y: number; angle: number } | null {
  if (p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= hgt) return null;
  const dx = p.x - w / 2, dy = p.y - hgt / 2;
  const k = Math.min(dx ? Math.max(1, w / 2 - inset) / Math.abs(dx) : Infinity, dy ? Math.max(1, hgt / 2 - (dy < 0 ? top : inset)) / Math.abs(dy) : Infinity);
  return { x: w / 2 + dx * k, y: hgt / 2 + dy * k, angle: Math.atan2(dy, dx) };
}

function svg(cls: string, box: string, ...paths: string[]): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', el = document.createElementNS(ns, 'svg');
  el.setAttribute('class', cls);
  el.setAttribute('viewBox', box);
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    el.append(p);
  }
  return el;
}

export interface MarkHost {
  toScreen(tile: Vec): Vec;
  /** Ruudun piste kartan ruutuina, kartan reunojen sisällä. */
  toTile(sx: number, sy: number): Vec;
  color(): number;
  /** Lähetys omalle puolelle, null = ei verkkopeliä. */
  send: ((m: MarkMessage) => void) | null;
  play(name: SfxName, gain?: number): void;
  say(text: string): void;
}

const tidy = (p: Vec): Vec => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });

export class TeamMarks {
  readonly store = new MarkStore();
  /** Viivat ja pingit paneelien alla. */
  readonly under: HTMLElement;
  /** Reunanuolet ja tekstikenttä paneelien päällä. */
  readonly over = h('div', { class: 'merkit paalla' });
  private canvas = h('canvas', { hidden: true });
  private nodes = new Map<number, { pin: HTMLElement; arrow: HTMLElement; head: SVGSVGElement }>();
  private drawnKey = '';
  private budgets = { teamPing: new MarkBudget(CLIENT_MARKS.teamPing), teamDraw: new MarkBudget(CLIENT_MARKS.teamDraw) };
  private outbox: Vec[][] = [];   // valmiit viivan palat, jotka odottavat lähetysvuoroa
  private live: { mark: StrokeMark; since: number; sx: number; sy: number } | null = null;
  private asking: HTMLFormElement | null = null;
  private heard = -Infinity;

  constructor(private host: MarkHost) {
    this.under = h('div', { class: 'merkit', 'aria-live': 'polite' }, this.canvas);
  }
  destroy(): void { this.closeText(); this.under.remove(); this.over.remove(); }

  // ---- Omat merkit ----
  ping(at: Vec, text = ''): void {
    if (!this.budgets.teamPing.take()) { this.host.say(tr('You are pinging too fast', 'Pingaat liian tiheään')); return; }
    const p = tidy(at);
    this.store.ping(p, text, tr('You', 'Sinä'), this.host.color(), performance.now());
    this.host.play('teamPing');
    this.host.send?.({ t: 'teamPing', at: p, ...(text ? { text } : {}) });
  }
  drawStart(sx: number, sy: number): void {
    this.drawEnd();
    this.begin(tidy(this.host.toTile(sx, sy)), sx, sy);
  }
  private begin(at: Vec, sx: number, sy: number): void {
    const now = performance.now();
    this.live = { mark: this.store.stroke([at], this.host.color(), now), since: now, sx, sy };
  }
  drawMove(sx: number, sy: number): void {
    const l = this.live;
    if (!l || Math.hypot(sx - l.sx, sy - l.sy) < POINT_PX) return;
    l.mark.points.push(tidy(this.host.toTile(sx, sy)));
    l.sx = sx; l.sy = sy;
    this.store.version++;
    if (l.mark.points.length >= LIMITS.strokePoints) this.cut();
  }
  drawEnd(): void {
    const l = this.live;
    this.live = null;
    if (l && l.mark.points.length > 1 && this.host.send) this.outbox.push(l.mark.points);
  }
  /** Valmis pala lähtee, ja viiva jatkuu sen viimeisestä pisteestä. */
  private cut(): void {
    const l = this.live!;
    this.drawEnd();
    this.begin(l.mark.points.at(-1)!, l.sx, l.sy);
  }

  /** Tyhjentää viivat vain omalta ruudulta: liittolaiselle ne jäävät, ja jonossa odottavat palatkin lähtevät vielä. */
  erase(): void {
    this.drawEnd();
    this.store.clearStrokes();
  }

  // ---- Liittolaisen merkit ----
  receive(m: TeamMark): void {
    const now = performance.now();
    if (m.t === 'teamPing') {
      this.store.ping(m.at, m.text ?? '', m.name, m.color, now);
      this.host.play('teamPing');
      return;
    }
    this.store.stroke(m.points, m.color, now);
    if (now - this.heard > QUIET_MS) this.host.play('forgeStroke');
    this.heard = now;
  }

  // ---- Pingin teksti ----
  /** Kenttä ruudun keskellä, hieman ylhäällä. Enter pingaa kohtaan at, tyhjänäkin, ja Esc tai klikkaus muualle peruu. */
  askText(at: Vec): void {
    this.closeText();
    const input = h('input', {
      type: 'text', maxlength: String(LIMITS.pingText), autocomplete: 'off', placeholder: tr('Ping text (optional), Enter sends', 'Pingin teksti (vapaaehtoinen), Enter lähettää'), 'aria-label': tr('Ping text', 'Pingin teksti'),
    });
    const el = h('form', { class: 'pingi-kentta' }, input);
    this.asking = el;
    const close = (): void => { if (this.asking === el) this.closeText(); };
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      const words = input.value.trim();
      close();
      this.ping(at, words);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (isMarkKey(e)) e.preventDefault(); // § on vielä pohjassa, eikä sen toisto saa kirjoittaa kenttään
    });
    input.addEventListener('blur', close);
    el.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); }); // kentän reuna ei vie kohdistusta
    this.over.append(el);
    input.focus();
  }
  closeText(): void {
    const el = this.asking;
    this.asking = null;
    el?.remove();
  }

  // ---- Piirto ----
  /** Kutsutaan joka kuvassa. ready = yhteys on kunnossa, joten valmiit viivat voi lähettää. */
  frame(ready: boolean): void {
    const now = performance.now();
    if (this.live) {
      this.live.mark.born = now;
      if (now - this.live.since >= CHUNK_MS) { if (this.live.mark.points.length > 1) this.cut(); else this.live.since = now; }
    }
    while (ready && this.outbox.length && this.budgets.teamDraw.take()) this.host.send?.({ t: 'teamDraw', points: this.outbox.shift()! });
    this.store.prune(now);
    this.drawStrokes(now);
    this.placePings();
  }

  private drawStrokes(now: number): void {
    const { strokes } = this.store, c = this.canvas;
    show(c, strokes.length > 0);
    if (!strokes.length) { this.drawnKey = ''; return; }
    const dpr = devicePixelRatio || 1, w = Math.round(innerWidth * dpr), hgt = Math.round(innerHeight * dpr);
    const a = this.host.toScreen({ x: 0, y: 0 }), b = this.host.toScreen({ x: 1, y: 0 });
    // Viivat piirretään uudestaan vain, kun kamera tai viivat muuttuvat tai jokin haihtuu.
    const fading = strokes.some((s) => strokeAlpha(s, now) < 1) ? Math.floor(now / 60) : 0;
    const key = `${this.store.version}|${a.x},${a.y},${b.x}|${w}x${hgt}|${fading}`;
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    if (c.width !== w || c.height !== hgt) { c.width = w; c.height = hgt; }
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.lineCap = g.lineJoin = 'round';
    const zoom = b.x - a.x;
    for (const s of strokes) {
      const path = new Path2D();
      s.points.forEach((p, i) => { const x = a.x + p.x * zoom, y = a.y + p.y * zoom; if (i) path.lineTo(x, y); else path.moveTo(x, y); });
      const alpha = strokeAlpha(s, now);
      g.globalAlpha = 0.55 * alpha; g.strokeStyle = '#fff8e4'; g.lineWidth = 7; g.stroke(path);
      g.globalAlpha = alpha; g.strokeStyle = s.color; g.lineWidth = 4; g.stroke(path);
    }
    g.globalAlpha = 1;
  }

  private placePings(): void {
    const alive = new Set<number>();
    for (const p of this.store.pings) {
      alive.add(p.id);
      let n = this.nodes.get(p.id);
      if (!n) this.nodes.set(p.id, (n = this.build(p)));
      const at = this.host.toScreen(p.at), edge = edgePoint(at, innerWidth, innerHeight, EDGE_PX, EDGE_TOP_PX);
      show(n.pin, !edge); show(n.arrow, !!edge);
      if (!edge) { n.pin.style.transform = `translate(${at.x}px, ${at.y}px)`; continue; }
      n.arrow.style.transform = `translate(${edge.x}px, ${edge.y}px)`;
      n.head.style.transform = `rotate(${edge.angle}rad)`;
      n.arrow.dataset.reuna = `${edge.x < innerWidth / 4 ? 'vasen' : edge.x > innerWidth * 0.75 ? 'oikea' : 'keski'} ${edge.y > innerHeight / 2 ? 'ala' : 'yla'}`;
    }
    for (const [id, n] of this.nodes) if (!alive.has(id)) { n.pin.remove(); n.arrow.remove(); this.nodes.delete(id); }
  }
  /** Nimi ja teksti ovat pelaajien kirjoittamia, joten ne menevät sivulle vain tekstinä. */
  private build(p: PingMark): { pin: HTMLElement; arrow: HTMLElement; head: SVGSVGElement } {
    const label = (): HTMLElement => h('span', { class: 'pingi-lappu' }, h('b', {}, p.name), ...(p.text ? [h('span', {}, p.text)] : []));
    const square = (): SVGSVGElement => svg('pingi-nelio', '-11 -11 22 22', 'M-10 -10H10V10H-10Z', 'M-2.1 -7.2L-1.4 2.2H1.4L2.1 -7.2ZM-1.8 4V7.4H1.8V4Z');
    const head = svg('pingi-karki', '-32 -32 64 64', 'M31 0L20 -8V8Z');
    const pin = h('div', { class: 'pingi' }, h('i'), h('i'), square(), label());
    const arrow = h('div', { class: 'pingi-nuoli', 'aria-hidden': 'true' }, square(), head, label());
    for (const el of [pin, arrow]) el.style.setProperty('--pingi', p.color);
    this.under.append(pin);
    this.over.prepend(arrow);
    return { pin, arrow, head };
  }
}
