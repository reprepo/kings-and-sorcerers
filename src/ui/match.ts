// Yksi ottelu: pelisilmukka, valinta ja käskyjen antaminen.
import { createGame } from '../sim/game';
import type { Game, GameView, OwnView, Strength, UnitKind, Vec } from '../sim/types';
import type { Overlay, Renderer } from '../render/renderer';
import { h } from './dom';
import { Hud } from './hud';
import { Input } from './input';
import {
  advance, allSoldiers, applySelection, buildCommand, draftIntent, extendDraft, isArmed, isCommandable, nextFight,
  nextIdleScout, noteRequest, pickBox, pickNearest, pruneRequests, recipients, routeMisses, sameSet,
  type Box, type Draft, type Intent, type Requested, type ScreenUnit,
} from './logic';
import { EndScreen, PauseMenu } from './menus';
import { Panel, STRENGTH_UI, type Aim } from './panel';
import { SPEEDS } from './settings';

const FLASH_MS = 1500;
const PICK_PX = 14;        // pienin osumasäde
const CAMERA_PX_S = 1000;  // nuolten ja reunavierityksen nopeus

export interface MatchActions {
  speed(v: number): void;
  restart(seed: string): void;
  fresh(): void;
  quit(): void;
}

export class Match {
  readonly game: Game;
  readonly el = h('div', { class: 'ottelu' });
  private view: GameView;
  private selected = new Set<number>();
  private groups = new Map<number, number[]>();
  private requested = new Map<number, Requested>();
  private strength: Strength = 1;
  private draft: Draft | null = null;
  private overlay: Overlay = { selected: new Set(), dragBox: null, draftPoints: [], hover: null, aim: null, preview: null, flashes: [] };
  private previewKey = '';
  private unreachable = false;
  private acc = 0;
  private last = performance.now();
  private raf = 0;
  private paused = false;
  private menuOpen = false;
  private ended = false;
  private hud: Hud;
  private hudBox: HTMLElement;
  private panel: Panel;
  private pauseMenu: PauseMenu;
  private input: Input;

  constructor(seed: string, private speed: number, private renderer: Renderer, private host: HTMLElement, private act: MatchActions) {
    this.game = createGame(seed);
    this.view = this.game.view();
    this.hud = new Hud(this.game.seed, {
      speed: (v) => act.speed(v), pause: () => this.togglePause(), menu: () => this.openMenu(true), centerOn: (p) => renderer.centerOn(p),
      cancelAim: () => this.cancelAim(),
    });
    this.panel = new Panel({
      order: (i) => this.order(i), aim: (m) => this.setAim(m), strength: (s) => this.setStrength(s),
      toggleFight: () => this.toggleFight(), onlyKind: (k) => this.onlyKind(k),
      commander: () => this.selectCommander(), soldiers: () => this.selectSoldiers(), idleScout: () => this.idleScout(),
    });
    this.pauseMenu = new PauseMenu({
      resume: () => this.openMenu(false), speed: (v) => act.speed(v), restart: () => act.restart(this.game.seed), quit: () => act.quit(),
    });
    this.hudBox = h('div', { class: 'hud' }, this.hud.top, this.panel.el, this.hud.logBox, this.hud.toast, this.hud.signs, this.hud.cursor);
    this.el.append(this.hudBox, this.pauseMenu.el);
    // Hiirellä painettu nappi ei jää kohdistetuksi, jottei välilyönti paina sitä uudestaan.
    this.hudBox.addEventListener('click', (e) => {
      if (e.detail > 0 && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    });
    this.setSpeed(speed);
    renderer.reset();
    renderer.showReveal(null);
    renderer.centerOn(this.view.base);
    this.input = new Input(host, this);
    this.refresh();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.input.destroy();
    this.el.remove();
  }

  // ---- Silmukka ----
  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    if (!this.paused && !this.menuOpen && !this.ended) {
      const a = advance(this.acc, dt, this.speed);
      this.acc = a.acc;
      if (a.steps) {
        // Jos askelia on monta, välivaiheiden lyönnit kootaan mukaan, jottei piirto hukkaa niitä.
        const hits: GameView['hits'] = [];
        for (let i = 0; i < a.steps && !this.view.result; i++) {
          this.game.step();
          this.view = this.game.view();
          hits.push(...this.view.hits);
        }
        if (a.steps > 1) this.view = { ...this.view, hits };
        this.refresh();
        if (this.view.result) this.finish(this.view.result);
      }
    }
    if (!this.menuOpen) {
      const pan = this.input.pan();
      if (pan.x || pan.y) {
        const d = CAMERA_PX_S * Math.min(dt, 0.1);
        this.renderer.panBy(pan.x * d, pan.y * d);
      }
    }
    const t = performance.now();
    this.overlay.flashes = this.overlay.flashes.filter((f) => t - f.born < FLASH_MS);
    this.overlay.hover = this.input.hover ? this.renderer.screenToTile(this.input.x, this.input.y) : null;
    this.updatePreview();
    this.renderer.frame(this.view, this.ended ? 1 : this.acc, this.overlay);
    this.updateCursor();
  };

  /** Näkymä tai valinta muuttui: siivotaan vanhentunut ja päivitetään paneelit. */
  private refresh(): void {
    const ids = new Set(this.view.own.map((u) => u.id));
    for (const id of this.selected) if (!ids.has(id)) this.selected.delete(id);
    pruneRequests(this.requested, this.view.own);
    // Tähtäys raukeaa, jos kukaan valituista ei enää voi totella sitä.
    const units = this.units();
    if (!units.length) this.draft = null;
    if (!units.some((u) => isArmed(u.kind) || this.overlay.aim === 'move')) this.overlay.aim = null;
    this.overlay.selected = this.selected;
    this.overlay.draftPoints = this.draft?.points ?? [];
    this.panel.update(this.ended ? [] : units, this.requested, this.strength, this.overlay.aim, nextIdleScout(this.view.own, this.selected) !== null);
    this.hud.setAim(this.overlay.aim);
    this.hud.update(this.view);
    this.host.classList.toggle('tahtays', this.overlay.aim !== null);
  }

  private finish(result: 'won' | 'lost'): void {
    this.ended = true;
    this.selected.clear();
    this.cancelAim();
    this.draft = null;
    this.overlay.dragBox = null;
    this.refresh();
    const commanderDown = this.view.own.every((u) => u.kind !== 'commander' || u.hp <= 0);
    const end = new EndScreen({
      won: result === 'won',
      reason: result === 'won' ? 'Vihollisen pääkomentaja on kuollut.'
        : commanderDown ? 'Pääkomentajasi on kuollut.' : 'Kaikki taistelujoukkosi ovat kuolleet.',
      tick: this.view.tick, seed: this.game.seed,
      reveal: () => {
        const r = this.game.reveal();
        this.renderer.showReveal(r);
        this.renderer.zoomAt(innerWidth / 2, innerHeight / 2, 0.01); // koko kartta näkyviin
        return r.lies;
      },
      fresh: () => this.act.fresh(), again: () => this.act.restart(this.game.seed), quit: () => this.act.quit(),
    });
    this.el.append(end.el);
    this.el.classList.add('paattynyt');
    end.focus();
  }

  get isOver(): boolean { return this.ended; }
  get isMenuOpen(): boolean { return this.menuOpen; }
  get aim(): Aim { return this.overlay.aim; }

  setSpeed(v: number): void { this.speed = v; this.hud.setSpeed(v); this.pauseMenu.setSpeed(v); }
  stepSpeed(dir: 1 | -1): void {
    const i = SPEEDS.findIndex((s) => s.value === this.speed);
    const next = SPEEDS[i + dir];
    if (next) this.act.speed(next.value);
  }
  togglePause(): void {
    if (this.ended || this.menuOpen) return;
    this.paused = !this.paused;
    this.hud.setPaused(this.paused);
  }
  openMenu(on: boolean): void {
    if (this.ended) return;
    this.menuOpen = on;
    this.hudBox.inert = on;
    this.pauseMenu.open(on);
    if (on) { this.draft = null; this.cancelAim(); this.overlay.dragBox = null; this.refresh(); }
  }
  /** Esc: ensin tähtäys, sitten reitti, viimeiseksi valikko. */
  escape(): void {
    if (this.menuOpen) this.openMenu(false);
    else if (this.overlay.aim) this.cancelAim();
    else if (this.draft) this.cancelDraft();
    else this.openMenu(true);
  }

  // ---- Valinta ----
  private units(): OwnView[] { return this.view.own.filter((u) => this.selected.has(u.id)); }

  private screenUnits(): ScreenUnit[] {
    const a = this.acc;
    return this.view.own.map((u) => {
      const p = this.renderer.tileToScreen(u.live ? { x: u.px + (u.x - u.px) * a, y: u.py + (u.y - u.py) * a } : u);
      return { id: u.id, kind: u.kind, sx: p.x, sy: p.y - this.bodyOffset() };
    });
  }
  /** Hahmo piirretään jalat paikan kohdalla, joten osumakohta on vartalon keskellä sen yläpuolella. */
  private bodyOffset(): number {
    const tile = this.tilePx();
    return 0.45 * Math.max(1.5 * tile, 25) - 0.3 * tile;
  }
  private tilePx(): number {
    const a = this.renderer.tileToScreen({ x: 0, y: 0 }), b = this.renderer.tileToScreen({ x: 1, y: 0 });
    return Math.hypot(b.x - a.x, b.y - a.y);
  }
  private pickRadius(): number { return Math.max(PICK_PX, this.tilePx() * 0.75); }

  /** Vaihtaa valinnan. Kesken oleva käsky koski vanhaa valintaa, joten se peruuntuu. */
  private select(ids: Set<number>): void {
    if (!sameSet(ids, this.selected)) {
      if (this.draft) this.hud.say('Reitti peruttiin, koska valinta vaihtui');
      this.draft = null;
      this.overlay.aim = null;
    }
    this.selected = ids;
    this.refresh();
  }

  clickSelect(sx: number, sy: number, shift: boolean, double: boolean): void {
    const units = this.screenUnits().filter((u) => isCommandable(u.kind));
    const hit = pickNearest(units, sx, sy, this.pickRadius());
    if (!hit) { if (!shift) this.select(new Set()); return; }
    if (double) {
      const same = units.filter((u) => u.kind === hit.kind && u.sx >= 0 && u.sy >= 0 && u.sx <= innerWidth && u.sy <= innerHeight).map((u) => u.id);
      this.select(shift ? new Set([...this.selected, ...same]) : new Set(same));
    } else this.select(applySelection(this.selected, [hit.id], shift));
  }
  setDragBox(box: Box | null): void { this.overlay.dragBox = box; }
  boxSelect(box: Box, shift: boolean): void {
    const ids = pickBox(this.screenUnits(), box);
    if (ids.length || !shift) this.select(applySelection(this.selected, ids, shift));
  }
  onlyKind(kind: UnitKind): void { this.select(new Set(this.units().filter((u) => u.kind === kind).map((u) => u.id))); }

  saveGroup(n: number): void {
    const ids = this.units().map((u) => u.id);
    if (!ids.length) return;
    this.groups.set(n, ids);
    this.hud.say(`Ryhmä ${n} tallennettu`);
  }
  recallGroup(n: number, add: boolean, center: boolean): void {
    const alive = new Set(this.view.own.map((u) => u.id));
    const ids = (this.groups.get(n) ?? []).filter((id) => alive.has(id));
    if (!ids.length) { this.hud.say(`Ryhmä ${n} on tyhjä`); return; }
    this.select(new Set(add ? [...this.selected, ...ids] : ids));
    if (center) this.renderer.centerOn(middle(this.units()));
  }
  /** Valitsee joukot, tai näyttää ne, jos ne olivat jo valittuina. */
  private selectOrShow(ids: number[]): void {
    if (!ids.length) return;
    const next = new Set(ids);
    if (sameSet(next, this.selected)) this.renderer.centerOn(middle(this.units()));
    this.select(next);
  }
  selectCommander(): void { this.selectOrShow(this.view.own.filter((u) => u.kind === 'commander').map((u) => u.id)); }
  selectSoldiers(): void { this.selectOrShow(allSoldiers(this.view.own)); }
  idleScout(): void {
    const s = nextIdleScout(this.view.own, this.selected);
    if (!s) { this.hud.say('Yhtään joutilasta scoutia ei ole yhteydessä'); return; }
    this.select(new Set([s.id]));
    this.renderer.centerOn(s);
  }

  // ---- Käskyt ----
  setStrength(s: Strength): void { this.strength = s; this.refresh(); }

  setAim(mode: 'move' | 'attack' | 'fight'): void {
    if (this.ended) return;
    const units = this.units();
    if (!units.length) { this.hud.say('Valitse ensin joukkoja'); return; }
    if (mode !== 'move' && !units.some((u) => isArmed(u.kind))) { this.hud.say('Valitut joukot eivät osaa taistella'); return; }
    if (this.draft?.type === 'attack') { this.hud.say('Hyökkäys on reitin viimeinen piste'); return; }
    this.overlay.aim = this.overlay.aim === mode ? null : mode;
    this.refresh();
  }
  cancelAim(): void { this.overlay.aim = null; this.refresh(); }

  toggleFight(): void { this.order({ type: 'fightMode', on: nextFight(this.units(), this.requested) }); }

  /** Antaa käskyn valituille. Palauttaa, lähtikö käsky. */
  order(intent: Intent): boolean {
    if (this.ended) return false;
    const units = this.units();
    const spec = buildCommand(units, intent, this.strength);
    if (!spec) {
      if (!units.length) this.hud.say('Valitse ensin joukkoja');
      else if (intent.type === 'query') this.hud.say('Joukot ovat yhteydessä, joten tiedot ovat jo ajan tasalla');
      else this.hud.say('Valitut joukot eivät osaa taistella');
      return false;
    }
    this.game.command(spec);
    noteRequest(this.requested, this.view.own, spec);
    // Näkymä päivittyy heti, myös tauon aikana. Saman askeleen lyöntejä ei toisteta.
    this.view = { ...this.game.view(), hits: [] };
    this.refresh();
    return true;
  }

  private flash(at: Vec, tone: 'move' | 'attack' | 'fight'): void {
    this.overlay.flashes = [...this.overlay.flashes, { at, tone, born: performance.now() }];
  }

  /** Vihollinen tai vihollismerkintä hiiren kohdalla. */
  private foeAt(sx: number, sy: number): { id: number; at: Vec } | null {
    const a = this.acc;
    const visible = new Set(this.view.enemies.map((e) => e.id));
    const foes = [
      ...this.view.enemies.map((e) => ({ id: e.id, at: { x: e.x, y: e.y }, show: { x: e.px + (e.x - e.px) * a, y: e.py + (e.y - e.py) * a } })),
      ...[...this.view.chart.marks.values()].filter((m) => !visible.has(m.id)).map((m) => ({ id: m.id, at: { x: m.x, y: m.y }, show: { x: m.x, y: m.y } })),
    ].map((f) => { const p = this.renderer.tileToScreen(f.show); return { ...f, sx: p.x, sy: p.y - this.bodyOffset() }; });
    const hit = pickNearest(foes, sx, sy, this.pickRadius());
    return hit && { id: hit.id, at: hit.at };
  }

  /** Mitä klikkaus tässä kohdassa tarkoittaisi. 'smart' on tavallinen oikea klikkaus. */
  private targetAt(sx: number, sy: number, mode: 'smart' | 'move' | 'attack' | 'fight'): { type: Draft['type']; at: Vec; foe?: number } {
    const seeksFoe = mode === 'smart' || mode === 'attack';
    const foe = seeksFoe && this.units().some((u) => isArmed(u.kind)) ? this.foeAt(sx, sy) : null;
    const type = mode === 'smart' ? (foe ? 'attack' : 'move') : mode;
    return { type, at: foe?.at ?? this.renderer.screenToTile(sx, sy), foe: foe?.id };
  }

  /** Reitti, joka syntyisi, jos karttaa klikattaisiin nyt. Lasketaan uudestaan vain, kun jokin siihen vaikuttava muuttuu. */
  private updatePreview(): void {
    const { aim } = this.overlay;
    if ((!aim && !this.draft) || !this.input.hover || this.ended || this.menuOpen) {
      this.overlay.preview = null; this.previewKey = ''; this.unreachable = false;
      return;
    }
    const t = this.targetAt(this.input.x, this.input.y, aim ?? 'smart');
    const draft = extendDraft(this.draft, t.type, { x: Math.floor(t.at.x) + 0.5, y: Math.floor(t.at.y) + 0.5 }) ?? this.draft!;
    const to = recipients(this.units(), draft.type);
    const from = middle(to); // joukon oma liike vaihtaa reitin alkua
    const key = [draft.type, this.view.chartVersion, Math.floor(from.x), Math.floor(from.y), to.map((u) => u.id).join(),
      draft.points.map((p) => `${p.x},${p.y}`).join(';')].join('|');
    if (key === this.previewKey) return;
    this.previewKey = key;
    const path = this.game.planRoute(to.map((u) => u.id), draft.points);
    this.unreachable = routeMisses(path, draft.points[draft.points.length - 1]!, draft.type);
    this.overlay.preview = path.length ? { path, kind: draft.type } : null;
  }

  /** Klikkaus kartalla, joka antaa käskyn tai lisää reittipisteen. */
  commandAt(sx: number, sy: number, mode: 'smart' | 'move' | 'attack' | 'fight', shift: boolean): void {
    if (this.ended || !this.selected.size) return;
    const { type, at, foe } = this.targetAt(sx, sy, mode);
    this.overlay.aim = null;
    const next = extendDraft(shift ? this.draft : null, type, at, foe);
    if (!next) { this.hud.say('Hyökkäys on reitin viimeinen piste'); this.refresh(); return; }
    this.flash(next.points[next.points.length - 1]!, type);
    if (shift) { this.draft = next; this.refresh(); return; }
    this.draft = null;
    if (!this.order(draftIntent(next))) this.refresh();
  }

  get hasDraft(): boolean { return this.draft !== null; }
  /** Shift päästettiin: koko reitti lähtee yhtenä käskynä. */
  sendDraft(): void {
    const d = this.draft;
    if (!d) return;
    this.draft = null;
    if (!this.order(draftIntent(d))) this.refresh();
  }
  cancelDraft(): void { this.draft = null; this.refresh(); }

  // ---- Kamera ja hiiren teksti ----
  centerBase(): void { this.renderer.centerOn(this.view.base); }
  panBy(dx: number, dy: number): void { this.renderer.panBy(dx, dy); }
  zoomAt(sx: number, sy: number, f: number): void { this.renderer.zoomAt(sx, sy, f); }

  private updateCursor(): void {
    const lines: { text: string; cls: string }[] = [];
    const armed = recipients(this.units(), 'attack').length > 0;
    if (!this.ended && !this.menuOpen && this.input.hover) {
      const { aim } = this.overlay;
      if (aim) lines.push({ text: { move: 'Liiku', attack: 'Hyökkää alueelle', fight: 'Fight' }[aim], cls: aim });
      if (this.unreachable) lines.push({ text: 'Kartan mukaan tänne ei pääse', cls: '' });
      if (this.draft) {
        const n = this.draft.points.length;
        lines.push({ text: `${n} ${n === 1 ? 'reittipiste' : 'reittipistettä'}. Käsky lähtee, kun päästät Shiftin.`, cls: 'reitti' });
      }
      if (this.strength !== 1 && armed) lines.push({ text: STRENGTH_UI[this.strength].label, cls: `voima${this.strength}` });
    }
    // Ohje väistyy, kun tähdätään sen alle.
    this.hud.signs.classList.toggle('vaisty', this.input.hover && this.input.y < this.hud.signs.getBoundingClientRect().bottom + 30);
    this.hud.setCursor(lines, this.input.x, this.input.y);
  }
}

function middle(units: readonly OwnView[]): Vec {
  const n = Math.max(1, units.length);
  return { x: units.reduce((a, u) => a + u.x, 0) / n, y: units.reduce((a, u) => a + u.y, 0) / n };
}
