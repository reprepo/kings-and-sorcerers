// Yksinpelin chat ja devmode ottelun päällä: komennot, paneeli, kartan työkalut, pikanäppäimet ja tekniset tiedot.
import { getLang, tr, type Lang } from '../i18n';
import type { Renderer } from '../render/renderer';
import type { BuildingKind, DevClimate, DevLies, DevThing, GameView, PlayerId, UnitKind, Vec } from '../sim/types';
import { ChatBox, type LogTabs } from './chat';
import { Commands } from './commands';
import { DevOverlay } from './dev-overlay';
import { DevPanel, type DevTool } from './dev-panel';
import { h, setText, show } from './dom';
import { PLACE_FAIL, placementTile } from './economy';
import type { Hud } from './hud';
import type { DevToggle, LocalSession } from './local';
import { formatTime } from './logic';
import { BUILDING_NAMES, KIND_NAMES } from './names';

/** Näkymän tila, joka säilyy, kun ottelun näkymä rakennetaan uudestaan. camera null = oman kuninkaan luo. */
export interface Carry { camera: { x: number; y: number; zoom: number } | null; paused: boolean; uiHidden: boolean; chat: boolean }
export interface LocalHost {
  readonly renderer: Renderer;
  readonly hud: Hud;
  readonly speed: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly muted: boolean;
  view(): GameView;
  selection(): number[];
  hover(): Vec | null;
  reload(): void;
  togglePause(): void;
  step(): void;                 // yksi askel heti, myös tauolla
  setSpeed(v: number): void;
  setMuted(on: boolean): void;
  setLanguage(lang: Lang): void;
  centerOn(p: Vec): void;
  clearAim(): void;
  leave(how: 'restart' | 'new' | 'quit'): void;
  reopen(carry: Carry): void;   // paikka tai tila vaihtui: näkymä rakennetaan uudestaan
}

const LIES_EVERY = 10; // askelia kartan virheiden laskujen välissä
const THINK_MS = 250;
const PHASES = (): Record<string, string> => ({
  home: tr('gathering at home', 'kokoaa joukkoja kotona'), march: tr('marching to attack', 'matkalla hyökkäämään'),
  siege: tr('attacking', 'hyökkää'), back: tr('returning home', 'palaa kotiin'),
});

export class LocalControls {
  readonly chat: ChatBox;
  readonly parts: HTMLElement[];      // ottelun päälle lisättävät osat
  private tabs: LogTabs;
  private commands: Commands;
  private panel: DevPanel | null = null;
  private overlay: DevOverlay;
  private slot = h('div', { class: 'dev-paikka' });
  private info = h('div', { class: 'pergamentti revittu dev-tiedot', hidden: true });
  private tool: DevTool | null = null;
  private carried: number[] | null = null; // siirrettävät, joille odotetaan paikkaa
  private lies: { key: string; data: DevLies } | null = null;
  private mind: { at: number; data: { name: string; mind: NonNullable<ReturnType<LocalSession['bots'][number]['ai']['think']>> } | null } | null = null;
  private fps = 60; private stepMs = 0; private infoAt = 0;

  constructor(readonly s: LocalSession, private host: LocalHost) {
    this.overlay = new DevOverlay(host.renderer);
    this.parts = [this.overlay.el, this.info, this.slot];
    this.chat = new ChatBox((t) => { this.commands.run(t); this.flush(); }, true);
    this.tabs = host.hud.goLocal(this.chat);
    this.commands = new Commands({
      seed: s.match.seat(s.home).seed, get over() { return host.ended; }, get speed() { return host.speed; },
      view: () => host.view(), now: () => performance.now(),
      echo: (t) => s.line(t, true), reply: (t) => s.line(t),
      togglePause: () => { if (host.ended) return null; host.togglePause(); return host.paused; },
      setSpeed: (v) => { s.speed = null; host.setSpeed(v); },
      toggleMute: () => { host.setMuted(!host.muted); return host.muted; },
      setLanguage: (l) => host.setLanguage(l),
      copy: (t) => { void navigator.clipboard?.writeText(t).catch(() => { /* koodi lukee silti viestissä */ }); },
      clear: () => { s.chat.length = 0; },
      centerKing: () => { const k = host.view().own.find((u) => u.kind === 'commander'); if (k) host.centerOn(k); return !!k; },
      leave: (how) => {
        if (how !== 'resign') { host.leave(how); return; }
        s.resign();
        if (host.paused) host.togglePause();
        s.line(tr('You gave up the match.', 'Luovutit ottelun.'));
      },
      devmode: () => this.toggleDev(),
    });
    this.chat.update(s.chat, 0);
    requestAnimationFrame(() => this.chat.toEnd()); // korkeus tiedetään vasta, kun laatikko on sivulla
    this.syncDev();
  }
  destroy(): void { this.panel?.destroy(); }

  write(): void { this.tabs.write(); }
  showChat(): void { this.tabs.show(true); }
  retranslate(): void { this.panel?.retranslate(); this.syncTop(); }
  /** Näkymä, jonka pelaaja näkee: oma tieto tai koko totuus. */
  look(view: GameView): GameView { return this.s.toggles.reveal ? this.s.dev.truth(view, this.s.seat) : view; }
  get speed(): number | null { return this.s.speed; }
  /** Pelaaja valitsi tavallisen nopeuden: devmoden nopeus väistyy. */
  normalSpeed(): void { this.s.speed = null; }

  // ---- Chat ----
  private flush(): void {
    if (!this.s.chat.length) this.chat.clear(); else this.chat.update(this.s.chat, 0);
    this.refresh();
  }
  /** Tapahtuma viesteihin ja ruudulle, jos viestit eivät ole näkyvissä. */
  private log(text: string): void {
    this.s.line(text);
    this.chat.update(this.s.chat, 0);
    if (!this.tabs.isOpen || this.host.hud.isUiHidden()) this.host.hud.say(text);
  }

  // ---- Devmode ----
  private toggleDev(): void {
    const was = this.s.seat, on = this.s.toggleDev();
    this.tool = this.carried = null;
    this.s.line(on ? tr('Devmode on.', 'Devmode päällä.') : tr('Devmode off.', 'Devmode pois.'));
    if (this.s.seat !== was) { this.reopen(null); return; }
    this.syncDev();
    this.host.reload();
  }
  private syncTop(): void {
    const { s } = this;
    this.host.hud.setDev(s.on, s.panel.open, () => { s.panel.open = !s.panel.open; this.syncDev(); });
  }
  private syncDev(): void {
    const { s } = this, open = s.on && s.panel.open;
    this.syncTop();
    if (open && !this.panel) {
      this.panel = new DevPanel(s, {
        toggle: (t) => this.toggle(t), tool: (t) => this.useTool(t), climate: (c) => this.climate(c),
        resources: (owner, gold, wood) => {
          s.dev.addResources(owner, gold, wood);
          const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
          this.done(`${s.label(owner)}: ${signed(gold)} ${tr('gold', 'kultaa')}, ${signed(wood)} ${tr('wood', 'puuta')}.`);
        },
        speed: (v) => { s.speed = v; this.refresh(); }, pause: () => { this.host.togglePause(); this.refresh(); }, stepOnce: () => this.stepOnce(),
        finish: (won) => { s.finish(won); this.log(won ? tr('Win chosen.', 'Valittiin voitto.') : tr('Loss chosen.', 'Valittiin häviö.')); this.host.reload(); },
        seat: (id) => this.switchSeat(id),
        thoughts: (id) => { s.thoughts = id; this.mind = null; this.refresh(); },
        save: () => this.save(), load: (id) => this.load(id), removeSave: (id) => { s.removeSave(id); this.refresh(); },
        close: () => { s.panel.open = false; this.syncDev(); },
      }, this.panelView());
      this.slot.append(this.panel.el);
      this.panel.retranslate(); // paikka lasketaan vasta, kun paneeli on sivulla
    } else if (!open && this.panel) { this.panel.destroy(); this.panel = null; this.cancelTool(); }
    this.refresh();
  }
  private panelView() { return { view: this.host.view(), tool: this.tool, selected: this.host.selection().length, paused: this.host.paused, ended: this.host.ended }; }
  refresh(): void { this.panel?.update(this.panelView()); }
  private done(text: string): void { this.log(text); this.host.reload(); }

  private toggle(t: DevToggle): void {
    const { s } = this;
    if (this.host.ended) return;
    s.set(t, !s.toggles[t]);
    this.lies = null;
    this.host.reload();
  }
  private climate(change: DevClimate | null): void { if (!this.host.ended) { this.s.dev.setClimate(change); this.host.reload(); } }
  private stepOnce(): void {
    if (this.host.ended) return;
    if (!this.host.paused) this.host.togglePause();
    this.host.step();
    this.refresh();
  }
  private reopen(camera: Carry['camera']): void { this.host.reopen({ camera, paused: this.host.paused, uiHidden: this.host.hud.isUiHidden(), chat: this.tabs.isOpen }); }
  private camera(): NonNullable<Carry['camera']> { const c = this.host.renderer.camera(); return { x: c.x, y: c.y, zoom: c.zoom }; }
  private switchSeat(id: PlayerId): void {
    if (this.host.ended || !this.s.switchSeat(id)) return;
    this.s.line(tr(`You now control ${this.s.label(id)}.`, `Ohjaat nyt pelaajaa ${this.s.label(id)}.`));
    this.reopen(null);
  }
  private save(): void {
    if (this.host.ended) return;
    const x = this.s.save();
    this.log(tr(`Saved state ${x.id} (${formatTime(x.tick)}).`, `Tallennettiin tila ${x.id} (${formatTime(x.tick)}).`));
    this.refresh();
  }
  private load(id: number): void {
    const x = this.s.load(id);
    if (!x) return;
    this.s.line(tr(`Restored state ${x.id} (${formatTime(x.tick)}).`, `Palattiin tilaan ${x.id} (${formatTime(x.tick)}).`));
    this.reopen(this.camera());
  }

  /** F6–F10. false = näppäin ei kuulu devmodelle. */
  key(key: string): boolean {
    const { s } = this;
    if (!s.on) return false;
    if (key === 'F6') { s.panel.open = !s.panel.open; this.syncDev(); }
    else if (key === 'F7') this.toggle('reveal');
    else if (key === 'F8') this.stepOnce();
    else if (key === 'F9') this.save();
    else if (key === 'F10') { const last = s.saves.at(-1); if (last) this.load(last.id); else this.log(tr('No saves yet.', 'Ei tallennuksia.')); }
    else return false;
    return true;
  }

  // ---- Kartan työkalut ----
  get hasTool(): boolean { return this.tool !== null; }
  cancelTool(): boolean {
    if (!this.tool) return false;
    this.tool = this.carried = null;
    this.guide();
    this.refresh();
    return true;
  }
  private useTool(t: DevTool): void {
    const { s } = this;
    if (this.host.ended) return;
    if (this.tool === t) { this.cancelTool(); return; }
    this.carried = null;
    if (s.panel.target === 'selected' && t !== 'units' && t !== 'building') {
      const ids = this.host.selection();
      if (!ids.length) { this.host.hud.say(tr('Nothing is selected.', 'Mitään ei ole valittu.')); return; }
      if (t !== 'teleport') { this.apply(t, ids); return; }
      this.carried = ids;
    }
    this.host.clearAim();
    this.tool = t;
    this.guide();
    this.refresh();
  }
  /** Ohje yläpalkin alla siitä, mitä seuraava klikkaus tekee. null = ei työkalua. */
  guideText(): string | null {
    const { panel } = this.s;
    switch (this.tool) {
      case null: return null;
      case 'units': return tr(`Click the map: spawn ${panel.count} × ${KIND_NAMES[panel.unit as UnitKind][0]}`, `Klikkaa karttaa: luo ${panel.count} × ${KIND_NAMES[panel.unit as UnitKind][0]}`);
      case 'building': return tr(`Click the map: place ${BUILDING_NAMES[panel.building as BuildingKind]}`, `Klikkaa karttaa: rakenna ${BUILDING_NAMES[panel.building as BuildingKind]}`);
      case 'remove': return tr('Click what to delete.', 'Klikkaa poistettavaa.');
      case 'kill': return tr('Click what to kill or destroy.', 'Klikkaa tapettavaa tai tuhottavaa.');
      case 'heal': return tr('Click what to heal.', 'Klikkaa parannettavaa.');
      case 'give': return tr(`Click what to give to ${this.s.label(panel.owner ?? this.s.seat)}.`, `Klikkaa, mikä annetaan: ${this.s.label(panel.owner ?? this.s.seat)}.`);
      case 'teleport': return this.carried ? tr('Click the destination.', 'Klikkaa, minne joukko siirtyy.') : tr('Click the unit to move.', 'Klikkaa siirrettävää joukkoa.');
    }
  }
  guide(): void { this.host.hud.setGuide(this.guideText(), tr('The tool stays on until Esc or a right-click.', 'Työkalu pysyy päällä, kunnes painat Esc tai oikeaa nappia.')); }

  click(sx: number, sy: number): void {
    const at = this.host.renderer.screenToTile(sx, sy), { s } = this, { panel } = s, owner = panel.owner ?? s.seat, N = this.host.view().mapSize ?? 96;
    if (!this.tool || at.x < 0 || at.y < 0 || at.x >= N || at.y >= N) return;
    if (this.tool === 'units') {
      const kind = panel.unit as UnitKind, n = s.dev.spawnUnits(owner, kind, panel.count, at);
      if (n) this.done(`${tr('Spawned', 'Luotiin')} ${n} ${KIND_NAMES[kind][n === 1 ? 0 : 1]}: ${s.label(owner)}.`);
      else this.host.hud.say(tr('No free ground here for this unit.', 'Tässä ei ole joukolle sopivaa vapaata maastoa.'));
    } else if (this.tool === 'building') {
      const kind = panel.building as BuildingKind, result = s.dev.spawnBuilding(owner, kind, placementTile(kind, at, N));
      if (result === 'ok') this.done(`${tr('Built', 'Rakennettiin')} ${BUILDING_NAMES[kind]}: ${s.label(owner)}.`);
      else this.host.hud.say(PLACE_FAIL[result]);
    } else if (this.tool === 'teleport' && this.carried) {
      const n = s.dev.teleport(this.carried, at);
      this.carried = null;
      if (panel.target === 'selected') this.tool = null;
      this.guide();
      if (n) this.done(tr(`Moved ${n}.`, `Siirrettiin ${n}.`)); else this.host.hud.say(tr('Could not move there.', 'Tähän ei voi siirtää.'));
    } else {
      const hit = s.dev.pick(at);
      if (!hit) { this.host.hud.say(tr('There is nothing here.', 'Tässä ei ole mitään.')); return; }
      if (this.tool === 'teleport') {
        if (hit.type === 'building') { this.host.hud.say(tr('Buildings cannot be moved.', 'Rakennusta ei voi siirtää.')); return; }
        this.carried = [hit.id];
        this.guide();
      } else this.apply(this.tool, [hit.id], hit);
    }
  }
  private apply(t: DevTool, ids: number[], hit: DevThing | null = ids.length === 1 ? this.s.dev.thing(ids[0]!) : null): void {
    const { s } = this, owner = s.panel.owner ?? s.seat;
    const n = t === 'remove' ? s.dev.remove(ids) : t === 'kill' ? s.dev.kill(ids) : t === 'heal' ? s.dev.heal(ids) : s.dev.give(ids, owner);
    const what = hit ? (hit.type === 'unit' ? KIND_NAMES[hit.kind as UnitKind][0] : BUILDING_NAMES[hit.kind as BuildingKind]) : String(n);
    if (!n) {
      this.host.hud.say(t === 'remove' ? tr('A king cannot be deleted.', 'Kuningasta ei voi poistaa.') : t === 'give' ? tr('This cannot be given to that player.', 'Tätä ei voi antaa tälle pelaajalle.') : tr('Nothing changed.', 'Mikään ei muuttunut.'));
      return;
    }
    this.done({
      remove: tr(`Deleted: ${what}.`, `Poistettiin: ${what}.`), kill: tr(`Killed: ${what}.`, `Tapettiin: ${what}.`), heal: tr(`Healed: ${what}.`, `Parannettiin: ${what}.`),
      give: tr(`Given to ${s.label(owner)}: ${what}.`, `Annettiin pelaajalle ${s.label(owner)}: ${what}.`),
    }[t as 'remove' | 'kill' | 'heal' | 'give']);
  }

  // ---- Piirto ----
  noteSteps(ms: number, steps: number): void { if (steps) this.stepMs += (ms / steps - this.stepMs) * 0.1; }
  frame(now: number, dt: number): void {
    const { s } = this;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    if (!s.on || this.host.ended) { this.overlay.draw(null, null, null); show(this.info, false); return; }
    let lies: DevLies | null = null;
    if (s.toggles.lies) {
      const { tick } = s.match, key = `${s.seat}|${Math.floor(tick / LIES_EVERY)}`;
      if (this.lies?.key !== key) this.lies = { key, data: s.dev.lies(s.seat) };
      lies = this.lies.data;
    }
    const bot = s.bots.find((b) => b.seat === s.thoughts);
    if (bot && (!this.mind || now - this.mind.at > THINK_MS)) {
      const mind = bot.ai.think();
      this.mind = { at: now, data: mind && { name: s.label(bot.seat), mind } };
    }
    const mind = bot ? this.mind?.data ?? null : null;
    const held = this.carried?.length === 1 ? s.dev.thing(this.carried[0]!) : null;
    this.overlay.draw(lies, mind, held);
    show(this.info, s.toggles.debug || mind !== null);
    if (!this.info.hidden && now - this.infoAt > 120) { this.infoAt = now; setText(this.info, [...(s.toggles.debug ? this.debugLines() : []), ...(mind ? this.mindLines(mind) : [])].join('\n')); }
  }
  private debugLines(): string[] {
    const { s } = this, n = s.dev.count(), fi = getLang() === 'fi', hover = this.host.hover(), ids = this.host.selection();
    const thing = (t: DevThing): string => `#${t.id} ${t.type === 'unit' ? KIND_NAMES[t.kind as UnitKind][0] : BUILDING_NAMES[t.kind as BuildingKind]} · ${s.label(t.owner)} · ${t.hp}/${t.maxHp}${t.state ? ` · ${t.state}` : ''} · ${t.x.toFixed(1)}, ${t.y.toFixed(1)}`;
    const under = hover && s.dev.pick(hover), chosen = ids.length === 1 ? s.dev.thing(ids[0]!) : null;
    return [
      `${Math.round(this.fps)} FPS · ${fi ? 'askel' : 'step'} ${this.stepMs.toFixed(2)} ms · ${fi ? 'askeleita' : 'tick'} ${s.match.tick}`,
      `${fi ? 'joukkoja' : 'units'} ${n.units} · ${fi ? 'rakennuksia' : 'buildings'} ${n.buildings} · ${fi ? 'koodi' : 'seed'} ${s.match.seat(s.home).seed}`,
      ...(hover ? [`${fi ? 'ruutu' : 'tile'} ${Math.floor(hover.x)}, ${Math.floor(hover.y)}`] : []),
      ...(chosen ? [`${fi ? 'valittu' : 'selected'} ${thing(chosen)}`] : []),
      ...(under && under.id !== chosen?.id ? [`${fi ? 'hiiren alla' : 'under cursor'} ${thing(under)}`] : []),
    ];
  }
  private mindLines({ name, mind: m }: { name: string; mind: NonNullable<ReturnType<LocalSession['bots'][number]['ai']['think']>> }): string[] {
    const fi = getLang() === 'fi', seen = m.foes.filter((f) => f.seen).length;
    return [
      `${name}: ${PHASES()[m.phase] ?? m.phase}${m.force ? ` (${m.force} ${fi ? 'joukkoa' : 'units'})` : ''}`,
      `${fi ? 'hyökkäyksiä' : 'attacks'} ${m.launches} · ${fi ? 'sotilaita' : 'soldiers'} ${m.soldiers} · ${fi ? 'työläisiä' : 'workers'} ${m.workers}`,
      `${fi ? 'säästää' : 'saving'} ${m.saving.gold} ${fi ? 'kultaa' : 'gold'}, ${m.saving.wood} ${fi ? 'puuta' : 'wood'} · ${fi ? 'rakentaa' : 'building'} ${m.building.map((b) => BUILDING_NAMES[b.kind]).join(', ') || '–'}`,
      `${fi ? 'uskoo vihollisia' : 'believes in enemies'} ${m.foes.length} (${fi ? 'näkee nyt' : 'sees now'} ${seen}), ${fi ? 'rakennuksia' : 'buildings'} ${m.foeBuildings.length} · ${fi ? 'epäilee paikkoja' : 'doubts places'} ${m.doubts.length}`,
      ...(m.threatAgo !== null ? [`${fi ? 'uhka kotona' : 'threat at home'} ${formatTime(m.threatAgo)} ${fi ? 'sitten' : 'ago'}`] : []),
      ...(m.beaten ? [fi ? 'uskoo vihollisen tukikohdan tuhoutuneen' : 'believes the enemy base is gone'] : []),
    ];
  }
}
