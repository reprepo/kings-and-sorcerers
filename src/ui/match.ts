// Yksi ottelu: pelisilmukka, valinta ja käskyjen antaminen.
import { createGame } from '../sim/game';
import type { TrainableKind } from '../sim/data';
import type { BuildingKind, BuildingView, CommandSpec, Game, GameView, OwnView, PlaceResult, RouteView, Strength, UnitKind, Vec } from '../sim/types';
import type { Overlay, Renderer } from '../render/renderer';
import { h } from './dom';
import {
  buildingAt, buildOptions, buildShortage, footprintCenter, isBuilder, nearestResource, nearestSite, PLACE_FAIL, placementTile,
  resourceAt, resourceCenter, TRAIN_FAIL, trainProblem, type Resource, type Shortage,
} from './economy';
import { Hud } from './hud';
import { Input } from './input';
import {
  advance, allSoldiers, applySelection, buildCommand, idleUnits, isArmed, isCommandable, nextFight,
  nextIdle, nextReturnHome, noteRequest, pickBox, pickNearest, pruneRequests, recipients, routeMisses, sameSet,
  type Box, type Intent, type Requested, type ScreenUnit, type StepIntent,
} from './logic';
import { EndScreen, PauseMenu } from './menus';
import { BUILDING_NAMES } from './names';
import { Panel, STRENGTH_UI, type Aim } from './panel';
import { buildSpecs, isEndless, knownQueue, overlapsQueued, pathFrom, stepLabel, stepPlace, unreserved, type Step } from './queue';
import { SPEEDS } from './settings';

const FLASH_MS = 1500;
const PICK_PX = 14;        // pienin osumasäde
const CAMERA_PX_S = 1000;  // nuolten ja reunavierityksen nopeus

const AIM_TEXT: Record<Exclude<Aim, null>, string> = {
  move: 'Klikkaa karttaa: minne joukko liikkuu?',
  attack: 'Klikkaa karttaa: mille alueelle joukko hyökkää?',
  fight: 'Klikkaa karttaa: minne joukko etenee fight päällä?',
};
const CANNOT: Partial<Record<Intent['type'] | StepIntent['type'], string>> = {
  query: 'Joukot ovat yhteydessä, joten tiedot ovat jo ajan tasalla',
  gather: 'Vain työläiset hakevat kultaa ja puuta',
  build: 'Tätä rakentavat vain työläiset',
  assist: 'Vain työläiset ja kuningas rakentavat',
};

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
  private building: number | null = null;       // valittu rakennus, poissulkee joukot
  private placing: BuildingKind | null = null;  // rakennus, jolle etsitään paikkaa
  private groups = new Map<number, number[]>();
  private requested = new Map<number, Requested>();
  private strength: Strength = 1;
  private collected: Step[] = []; // Shift pohjassa annetut käskyt, lähtevät yhdessä
  private overlay: Overlay = { selected: new Set(), dragBox: null, queued: [], hover: null, aim: null, preview: null, flashes: [], selectedBuilding: null, placing: null };
  private previewKey = '';
  private placedTick = -1;
  private planned = new Map<string, BuildingKind>(); // käsketyt rakennukset keskikohdan mukaan, paneelin nimiä varten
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
    this.hud = new Hud({
      speed: (v) => act.speed(v), pause: () => this.togglePause(), menu: () => this.openMenu(true), centerOn: (p) => renderer.centerOn(p),
      cancelAim: () => this.cancelAim(), home: () => this.centerBase(),
    });
    this.panel = new Panel({
      order: (i) => this.order(i), aim: (m) => this.setAim(m), strength: (s) => this.setStrength(s),
      toggleFight: () => this.toggleFight(), onlyKind: (k) => this.onlyKind(k),
      commander: () => this.selectCommander(), soldiers: () => this.selectSoldiers(), idleScout: () => this.idleScout(),
      idleWorker: () => this.idleWorker(), toggleReturn: () => this.toggleReturn(),
      gather: (what) => this.gatherNearest(what), assist: () => this.assistNearest(), build: (k) => this.startPlacing(k),
      train: (id, k) => this.train(id, k), cancelTrain: (id, i) => this.cancelTrain(id, i),
    });
    this.pauseMenu = new PauseMenu(this.game.seed, {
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
    renderer.centerOn(this.view.commander);
    this.revealMine();
    this.input = new Input(host, this);
    this.hud.showGoals(true);
    this.selectCommander(); // alussa on vain kuningas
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
    this.updatePlacing();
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
    if (!units.length) this.collected = [];
    if (!units.some((u) => isArmed(u.kind) || this.overlay.aim === 'move')) this.overlay.aim = null;
    if (this.placing && !buildOptions(units).includes(this.placing)) this.placing = null;
    if (!this.view.buildings.some((b) => b.id === this.building)) this.building = null;
    this.overlay.selected = this.selected;
    this.overlay.selectedBuilding = this.building;
    const queued: RouteView['stops'] = this.collected.map(({ intent: i }) =>
      (i.type === 'fight' ? { at: stepPlace(i), kind: 'move', fight: true } : { at: stepPlace(i), kind: i.type }));
    this.overlay.queued = queued;
    const { own, buildings, resources } = this.view;
    this.panel.update({
      units: this.ended ? [] : units, building: this.ended ? null : this.selectedBuilding(), requested: this.requested,
      strength: this.strength, aim: this.overlay.aim, placing: this.placing,
      resources: unreserved(resources, this.collected), collected: this.collected.map((c) => stepLabel(c.intent)),
      queue: knownQueue(units, this.view.routes, { resource: (p) => resourceAt(this.view, p), building: (p) => this.planned.get(`${p.x},${p.y}`) ?? null }),
      hasSite: buildings.some((b) => b.progress < 1), soldiers: allSoldiers(own).length,
      idleScouts: idleUnits(own, 'scout').length, idleWorkers: idleUnits(own, 'worker').length,
    });
    this.hud.setGuide(this.placing ? `Klikkaa karttaa: minne ${BUILDING_NAMES[this.placing].toLowerCase()} rakennetaan?`
      : this.overlay.aim && AIM_TEXT[this.overlay.aim]);
    this.hud.update(this.view);
    this.host.classList.toggle('tahtays', this.overlay.aim !== null || this.placing !== null);
  }

  private finish(result: 'won' | 'lost'): void {
    this.ended = true;
    this.selected.clear();
    this.building = null;
    this.hud.showGoals(false);
    this.cancelAim();
    this.overlay.dragBox = null;
    this.refresh();
    const end = new EndScreen({
      won: result === 'won',
      reason: result === 'won' ? 'Vihollisen kuningas on kuollut.' : 'Kuninkaasi on kuollut.',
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
  get isPlacing(): boolean { return this.placing !== null; }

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
    if (on) { this.cancelAim(); this.overlay.dragBox = null; this.refresh(); }
  }
  /** Esc: ensin tähtäys ja kerätty jono, sitten valikko. */
  escape(): void {
    if (this.menuOpen) this.openMenu(false);
    else if (this.overlay.aim || this.placing || this.collected.length) this.cancelAim();
    else this.openMenu(true);
  }

  // ---- Valinta ----
  private units(): OwnView[] { return this.view.own.filter((u) => this.selected.has(u.id)); }
  private selectedBuilding(): BuildingView | null { return this.view.buildings.find((b) => b.id === this.building) ?? null; }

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

  /** Vaihtaa valinnan. Kerätyt käskyt koskivat vanhaa valintaa, joten ne lähtevät sille nyt. Tähtäys peruuntuu. */
  private select(ids: Set<number>): void {
    if (!sameSet(ids, this.selected)) {
      this.sendQueue();
      this.overlay.aim = null;
      this.placing = null;
    }
    this.selected = ids;
    this.building = null;
    this.refresh();
  }
  private selectBuilding(b: BuildingView): void {
    this.select(new Set());
    this.building = b.id;
    this.refresh();
  }

  clickSelect(sx: number, sy: number, shift: boolean, double: boolean): void {
    const units = this.screenUnits().filter((u) => isCommandable(u.kind));
    // Rakennuksen päällä joukkoon pitää osua tarkemmin, koska työläiset parveilevat sen ympärillä.
    const b = buildingAt(this.view.buildings, this.renderer.screenToTile(sx, sy));
    const hit = pickNearest(units, sx, sy, this.pickRadius() * (b ? 0.6 : 1));
    if (!hit && b) { if (!shift) this.selectBuilding(b); return; }
    if (!hit) { if (!shift) this.select(new Set()); return; }
    if (double) {
      const same = units.filter((u) => u.kind === hit.kind && u.sx >= 0 && u.sy >= 0 && u.sx <= innerWidth && u.sy <= innerHeight).map((u) => u.id);
      this.select(shift ? new Set([...this.selected, ...same]) : new Set(same));
    } else this.select(applySelection(this.selected, [hit.id], shift));
  }
  setDragBox(box: Box | null): void { this.overlay.dragBox = box; }
  boxSelect(box: Box, shift: boolean): void {
    const ids = pickBox(this.screenUnits(), box);
    if (!ids.length && !shift) {
      const b = pickNearest(this.view.buildings.map((b) => {
        const p = this.renderer.tileToScreen(footprintCenter(b));
        return { b, sx: p.x, sy: p.y };
      }).filter((c) => c.sx >= Math.min(box.x0, box.x1) && c.sx <= Math.max(box.x0, box.x1) && c.sy >= Math.min(box.y0, box.y1) && c.sy <= Math.max(box.y0, box.y1)),
      (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, Infinity);
      if (b) { this.selectBuilding(b.b); return; }
    }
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
  selectSoldiers(): void {
    const ids = allSoldiers(this.view.own);
    if (!ids.length) this.hud.say('Sinulla ei ole sotilaita. Kouluta niitä parakeissa.');
    this.selectOrShow(ids);
  }
  idleScout(): void { this.selectIdle('scout', 'Yhtään vapaata scoutia ei ole yhteydessä'); }
  idleWorker(): void { this.selectIdle('worker', 'Yhtään vapaata työläistä ei ole'); }
  private selectIdle(kind: 'scout' | 'worker', none: string): void {
    if (this.ended) return;
    const s = nextIdle(this.view.own, kind, this.selected);
    if (!s) { this.hud.say(none); return; }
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
    this.placing = null;
    this.overlay.aim = this.overlay.aim === mode ? null : mode;
    this.refresh();
  }
  /** Peruu tähtäyksen ja sen, mitä Shift pohjassa on kerätty. */
  cancelAim(): void { this.overlay.aim = null; this.placing = null; this.collected = []; this.refresh(); }

  toggleFight(): void { this.order({ type: 'fightMode', on: nextFight(this.units(), this.requested) }); }

  toggleReturn(): void { this.order({ type: 'returnHome', on: nextReturnHome(this.units(), this.requested) }); }

  // ---- Työt ja rakentaminen ----
  /** Työläiset lähimpään tunnettuun kaivokseen tai metsään. Jonossa lähin lasketaan edellisen vaiheen paikasta. */
  gatherNearest(what: Resource): void {
    const workers = recipients(this.units(), 'gather');
    if (!workers.length) { this.hud.say(this.selected.size ? CANNOT.gather! : 'Valitse ensin joukkoja'); return; }
    const at = nearestResource(this.view, (this.input.shift && this.lastStop()) || central(workers), what);
    if (!at) { this.hud.say(what === 'gold' ? 'Kartallasi ei ole kultakaivosta, johon pääsee' : 'Kartallasi ei ole metsää, johon pääsee'); return; }
    this.issue({ type: 'gather', at, what }, this.input.shift);
  }
  assistNearest(): void {
    const builders = recipients(this.units(), 'assist');
    const site = builders.length ? nearestSite(this.view.buildings, middle(builders)) : null;
    if (site) this.issue({ type: 'assist', buildingId: site.id, at: footprintCenter(site) }, this.input.shift);
    else this.hud.say('Yhtään rakennusta ei ole kesken');
  }

  startPlacing(kind: BuildingKind): void {
    if (this.ended) return;
    if (this.placing === kind) { this.cancelAim(); return; }
    const lack = buildShortage(unreserved(this.view.resources, this.collected), kind);
    if (lack) { this.tellShortage(lack); return; }
    this.overlay.aim = null;
    this.placing = kind;
    this.refresh();
  }
  private tellShortage(s: Shortage): void {
    this.hud.say(s.text + (s.lacks.includes('food') ? '. Rakenna maatila.' : ''));
    this.hud.lacking(s.lacks);
  }
  /** Aavemainen rakennus seuraa hiirtä. */
  private updatePlacing(): void {
    if (!this.placing || !this.input.hover || this.menuOpen) { this.overlay.placing = null; return; }
    const at = placementTile(this.placing, this.renderer.screenToTile(this.input.x, this.input.y));
    const old = this.overlay.placing;
    if (old?.kind === this.placing && old.at.x === at.x && old.at.y === at.y && this.placedTick === this.view.tick) return;
    this.placedTick = this.view.tick;
    this.overlay.placing = { kind: this.placing, at, result: this.placeResult(this.placing, at) };
  }
  private placeResult(kind: BuildingKind, at: Vec): PlaceResult {
    return overlapsQueued(this.collected, kind, at, this.game.canPlace(kind, at));
  }
  placeAt(sx: number, sy: number, shift: boolean): void {
    const kind = this.placing;
    if (!kind || this.ended) return;
    const at = placementTile(kind, this.renderer.screenToTile(sx, sy));
    if (this.placeResult(kind, at) !== 'ok') { this.hud.nudge(); return; } // syy lukee jo hiiren vieressä
    const lack = buildShortage(unreserved(this.view.resources, this.collected), kind);
    if (lack) { this.tellShortage(lack); return; }
    if (!shift) this.placing = null;
    this.placedTick = -1; // jonoon kerätty rakennus varaa paikkansa heti
    this.issue({ type: 'build', building: kind, at }, shift);
  }

  train(buildingId: number, kind: TrainableKind): void {
    const b = this.view.buildings.find((x) => x.id === buildingId);
    if (this.ended || !b) return;
    const problem = trainProblem(this.view.resources, b, kind);
    if (problem) { this.tellShortage(problem); return; }
    const result = this.game.train(buildingId, kind);
    if (result !== 'ok') this.hud.say(TRAIN_FAIL[result]);
    this.reload();
  }
  cancelTrain(buildingId: number, index: number): void {
    const b = this.view.buildings.find((x) => x.id === buildingId);
    if (this.ended || !b?.queue[index]) return;
    this.game.cancelTrain(buildingId, index);
    this.reload();
  }
  /** Näkymä päivittyy heti, myös tauon aikana. Saman askeleen lyöntejä ei toisteta. */
  private reload(): void {
    this.view = { ...this.game.view(), hits: [] };
    this.refresh();
  }

  /** Antaa käskyn, jolla on paikka. Shiftin kanssa se jää odottamaan Shiftin nostoa. */
  private issue(intent: StepIntent, shift: boolean, othersMove = false): void {
    if (this.ended) return;
    const step: Step = { intent, strength: this.strength, ...(othersMove ? { othersMove } : {}) };
    if (shift && isEndless(this.collected)) { this.hud.say('Haku ei lopu itse, joten se on aina jonon viimeinen'); return; }
    const specs = buildSpecs(this.units(), [step], false);
    if (!specs.length) { this.hud.say(this.selected.size ? CANNOT[intent.type] ?? 'Valitut joukot eivät osaa taistella' : 'Valitse ensin joukkoja'); return; }
    if (intent.type === 'build') { const c = stepPlace(intent); this.planned.set(`${c.x},${c.y}`, intent.building); }
    const tone = intent.type === 'assist' ? 'build' : intent.type;
    this.flash(intent.type === 'gather' ? resourceCenter(this.view, intent.at) : stepPlace(intent), tone);
    if (shift) { this.collected = [...this.collected, step]; this.refresh(); return; }
    this.overlay.aim = null; this.placing = null; this.collected = [];
    this.send(specs);
  }
  private send(specs: readonly CommandSpec[]): void {
    for (const spec of specs) {
      this.game.command(spec);
      if (!spec.append) noteRequest(this.requested, this.view.own, spec);
    }
    this.reload();
  }
  /** Shift päästettiin: kerätyt käskyt lähtevät yhdessä joukon nykyisten käskyjen perään. */
  sendQueue(): void {
    if (!this.collected.length) return;
    const steps = this.collected;
    this.cancelAim();
    this.send(buildSpecs(this.units(), steps, true));
  }
  clearQueue(): void { if (this.collected.length) this.cancelAim(); }

  /** Valittujen tiedetyt pysähdyspaikat nykyisestä käskystä alkaen. */
  private stops(): Vec[] {
    const lead = this.units()[0];
    return (lead && this.view.routes.find((r) => r.unitIds.includes(lead.id))?.stops.map((s) => s.at)) ?? [];
  }
  /** Paikka, josta jonoon lisättävä käsky alkaisi. */
  private lastStop(): Vec | null {
    const last = this.collected[this.collected.length - 1];
    return last ? stepPlace(last.intent) : this.stops().pop() ?? null;
  }

  /** Antaa heti vaikuttavan käskyn valituille. */
  order(intent: Intent): void {
    if (this.ended) return;
    const units = this.units();
    const spec = buildCommand(units, intent);
    if (!spec) {
      if (!units.length) this.hud.say('Valitse ensin joukkoja');
      else this.hud.say(CANNOT[intent.type] ?? 'Valitut joukot eivät osaa taistella');
      return;
    }
    if (intent.type === 'stop') this.collected = [];
    this.send([spec]);
  }

  private flash(at: Vec, tone: Overlay['flashes'][number]['tone']): void {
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
  private targetAt(sx: number, sy: number, mode: 'smart' | 'move' | 'attack' | 'fight'): { type: 'move' | 'attack' | 'fight'; at: Vec; foe?: number } {
    const seeksFoe = mode === 'smart' || mode === 'attack';
    const foe = seeksFoe && this.units().some((u) => isArmed(u.kind)) ? this.foeAt(sx, sy) : null;
    const type = mode === 'smart' ? (foe ? 'attack' : 'move') : mode;
    return { type, at: foe?.at ?? this.renderer.screenToTile(sx, sy), foe: foe?.id };
  }

  /** Reitti, joka syntyisi, jos karttaa klikattaisiin nyt. Lasketaan uudestaan vain, kun jokin siihen vaikuttava muuttuu. */
  private updatePreview(): void {
    const { aim } = this.overlay, { shift } = this.input;
    if ((!aim && !this.collected.length) || !this.input.hover || this.ended || this.menuOpen) {
      this.overlay.preview = null; this.previewKey = ''; this.unreachable = false;
      return;
    }
    let intent: StepIntent | null;
    if (this.placing) intent = this.overlay.placing && { type: 'build', building: this.placing, at: this.overlay.placing.at };
    else {
      const t = this.targetAt(this.input.x, this.input.y, aim ?? 'smart');
      intent = { type: t.type, at: { x: Math.floor(t.at.x) + 0.5, y: Math.floor(t.at.y) + 0.5 } };
    }
    const steps = [...this.collected.map((c) => c.intent), ...(intent && !isEndless(this.collected) ? [intent] : [])];
    const last = steps[steps.length - 1]!;
    const before = shift ? this.stops() : []; // jono alkaa siitä, mihin nykyiset käskyt päättyvät
    const points = [...before, ...steps.map(stepPlace)];
    const to = recipients(this.units(), last.type, last.type === 'build' ? last.building : undefined);
    const from = middle(to); // joukon oma liike vaihtaa reitin alkua
    const key = [last.type, this.view.chartVersion, Math.floor(from.x), Math.floor(from.y), to.map((u) => u.id).join(), before.length,
      points.map((p) => `${p.x},${p.y}`).join(';')].join('|');
    if (key === this.previewKey) return;
    this.previewKey = key;
    const whole = this.game.planRoute(to.map((u) => u.id), points);
    this.unreachable = routeMisses(whole, points[points.length - 1]!, last.type);
    const path = before.length ? pathFrom(whole, before[before.length - 1]!) : whole;
    this.overlay.preview = path.length ? { path, kind: last.type === 'attack' || last.type === 'fight' ? last.type : 'move' } : null;
  }

  /** Työ, jonka oikea klikkaus tässä antaisi valituille rakentajille. */
  private jobAt(p: Vec): { site: BuildingView } | { what: Resource } | null {
    const units = this.units();
    const b = buildingAt(this.view.buildings, p);
    if (b) return b.progress < 1 && units.some((u) => isBuilder(u.kind)) ? { site: b } : null;
    const what = units.some((u) => u.kind === 'worker') ? resourceAt(this.view, p) : null;
    return what && { what };
  }

  /** Klikkaus kartalla, joka antaa käskyn tai lisää sen jonoon. */
  commandAt(sx: number, sy: number, mode: 'smart' | 'move' | 'attack' | 'fight', shift: boolean): void {
    if (this.ended || !this.selected.size) return;
    const { type, at, foe } = this.targetAt(sx, sy, mode);
    if (mode === 'smart') { this.overlay.aim = null; this.placing = null; }
    const job = mode === 'smart' && foe === undefined ? this.jobAt(at) : null;
    if (!job) this.issue(type === 'attack' ? { type, at, ...(foe === undefined ? {} : { targetId: foe }) } : { type, at }, shift);
    else if ('site' in job) this.issue({ type: 'assist', buildingId: job.site.id, at: footprintCenter(job.site) }, shift, true);
    else this.issue({ type: 'gather', what: job.what, at: { x: Math.floor(at.x) + 0.5, y: Math.floor(at.y) + 0.5 } }, shift, true);
  }

  // ---- Kamera ja hiiren teksti ----
  /** Siirtää alkunäkymää sen verran, ettei aloituskaivos jää paneelien alle. */
  private revealMine(): void {
    const at = nearestResource(this.view, this.view.commander, 'gold');
    if (!at) return;
    const p = this.renderer.tileToScreen(resourceCenter(this.view, at)), left = 470, right = innerWidth - 440, top = 130, bottom = innerHeight - 90;
    const over = (v: number, lo: number, hi: number): number => (v < lo ? v - lo : v > hi ? v - hi : 0);
    this.renderer.panBy(over(p.x, left, right), over(p.y, top, bottom));
  }
  centerBase(): void { this.renderer.centerOn(this.view.base); }
  panBy(dx: number, dy: number): void { this.renderer.panBy(dx, dy); }
  zoomAt(sx: number, sy: number, f: number): void { this.renderer.zoomAt(sx, sy, f); }

  private updateCursor(): void {
    const lines: { text: string; cls: string }[] = [];
    const armed = recipients(this.units(), 'attack').length > 0;
    if (!this.ended && !this.menuOpen && this.input.hover) {
      const { aim } = this.overlay;
      if (aim) lines.push({ text: { move: 'Liiku', attack: 'Hyökkää alueelle', fight: 'Fight' }[aim], cls: aim });
      if (this.placing) lines.push({ text: BUILDING_NAMES[this.placing], cls: 'rakennus' });
      const bad = this.overlay.placing?.result;
      if (bad && bad !== 'ok') lines.push({ text: PLACE_FAIL[bad], cls: 'attack' });
      if (!aim && !this.placing && this.selected.size) {
        // Metsää on kaikkialla, joten siitä ei muistuteta.
        const job = this.jobAt(this.renderer.screenToTile(this.input.x, this.input.y));
        const idle = this.units().some((u) => isBuilder(u.kind) && u.job !== 'build');
        const hint = !job ? '' : 'site' in job ? (idle ? 'auta rakentamaan' : '') : job.what === 'gold' ? 'hae kultaa' : '';
        if (hint) lines.push({ text: `Oikea klikkaus: ${hint}`, cls: '' });
      }
      if (this.unreachable) lines.push({ text: 'Kartan mukaan tänne ei pääse', cls: '' });
      const n = this.collected.length;
      if (n) lines.push({ text: `${n} ${n === 1 ? 'käsky' : 'käskyä'} jonoon. Lähtee, kun päästät Shiftin.`, cls: 'reitti' });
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

/** Joukon keskikohtaa lähin joukko. Keskikohta itse voi osua veteen tai metsään. */
function central(units: readonly OwnView[]): Vec {
  const m = middle(units), d = (u: OwnView): number => Math.hypot(u.x - m.x, u.y - m.y);
  return units.reduce((a, b) => (d(b) < d(a) ? b : a));
}
