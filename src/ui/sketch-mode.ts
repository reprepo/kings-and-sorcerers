// Kartan väärentäminen: hallitun scoutin piirros pelin kartalla ja työkalut paneelissa.
import type { SketchHover } from '../render/renderer';
import { FORGE } from '../sim/data';
import { idx, inMap, MAP_SIZE, T } from '../sim/types';
import type { BuildingKind, Chart, GameView, MapEdit, Mark, OwnView, UnitKind, Vec } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import {
  applyDraft, brushTiles, budget, eraseAction, HOUSE_KINDS, houseSpot, limitFail, markKinds, paintable, sendFail, strokeTiles, TERRAINS, toEdits,
  type Action, type Budget, type Tool,
} from './draft';
import { Editor, type CursorLine, type EditorHost } from './editor';
import { buildingPicture, terrainPicture, unitPicture } from './icons';
import { clampToMap, pickNearest } from './logic';
import { manaNow } from './magic';
import { BUILDING_NAMES, cap, KIND_NAMES } from './names';
import { Palette } from './palette';

const TOOLS: readonly { tool: Tool; label: string; help: string }[] = [
  { tool: 'mark', label: 'Joukko', help: 'Klikkaa karttaa, niin joukko ilmestyy siihen.' },
  { tool: 'building', label: 'Rakennus', help: 'Klikkaa karttaa, niin rakennus ilmestyy siihen.' },
  { tool: 'terrain', label: 'Maasto', help: 'Paina hiiri pohjaan ja maalaa vetämällä. Tyhjä pyyhkii kartan paljaaksi.' },
  { tool: 'erase', label: 'Pyyhekumi', help: 'Klikkaa joukkoa tai rakennusta, niin se katoaa kartasta.' },
];

export class SketchMode extends Editor {
  readonly guide = 'Muokkaat vihollisen karttaa. Siinä näkyvät sinun joukkosi.';
  private base: Chart;
  private chart: Chart;       // pohja ja luonnos yhdessä
  private actions: Action[] = [];
  private edits: MapEdit[] = [];
  private spent: Budget;
  private nextId = -1;
  private tool: Tool = 'mark';
  private kind: UnitKind = 'swordsman';
  private house: BuildingKind = 'barracks';
  private ground: number = T.FOREST;
  private size: 1 | 3 = 3;
  private stroke: { tiles: Set<number>; last: Vec } | null = null;
  private tabs = new Map<Tool, HTMLButtonElement>();
  private help = h('p', { class: 'selitys' });
  private marks: Palette<UnitKind>;
  private houses: Palette<BuildingKind>;
  private grounds: Palette<number>;
  private sizes = new Map<1 | 3, HTMLButtonElement>();
  private groundBox: HTMLElement;

  constructor(host: EditorHost, unit: OwnView, view: GameView, sketch: Chart) {
    super(host, unit, view, unit.kind === 'spy' ? 'Vakoojan kartta' : 'Scoutin kartta');
    this.base = this.chart = sketch;
    this.spent = budget(this.edit, []);
    const f = view.faction, row = h('div', { class: 'ryhma tyokalut', role: 'group', 'aria-label': 'Työkalu' });
    for (const t of TOOLS) {
      const b = button(t.label, () => this.setTool(t.tool), { cls: 'valinta', help: t.help });
      this.tabs.set(t.tool, b);
      row.append(b);
    }
    this.marks = new Palette('Joukko', markKinds(f).map((k) => ({ key: k, name: cap(KIND_NAMES[k][0]), picture: unitPicture(k, f) })), (k) => { this.kind = k; this.sync(); });
    this.houses = new Palette('Rakennus', HOUSE_KINDS.map((k) => ({ key: k, name: BUILDING_NAMES[k], picture: buildingPicture(k, f) })), (k) => { this.house = k; this.sync(); });
    this.grounds = new Palette('Maasto', TERRAINS.map((t) => ({ key: t.value, name: t.name, picture: terrainPicture(t.value) })), (k) => { this.ground = k; this.sync(); }, { labels: true });
    const sizes = h('div', { class: 'ryhma', role: 'group', 'aria-label': 'Siveltimen koko' });
    for (const n of [1, 3] as const) {
      const b = button(`${n} × ${n}`, () => { this.size = n; this.sync(); }, { cls: 'valinta', help: n === 1 ? 'Yksi ruutu kerrallaan.' : 'Yhdeksän ruutua kerrallaan.' });
      this.sizes.set(n, b);
      sizes.append(b);
    }
    this.groundBox = h('div', { class: 'palettirivi' }, this.grounds.el, h('div', { class: 'otsikkorivi' }, h('h3', {}, 'Siveltimen koko'), sizes));
    this.el.append(row, this.help, this.marks.el, this.houses.el, this.groundBox);
    this.finishPanel(true);
    this.show(sketch);
    this.sync();
  }

  protected get changed(): boolean { return this.edits.length > 0 || this.actions.length > 0; }
  private setTool(t: Tool): void {
    if (this.edit.by === 'sorcerer' && (t === 'building' || t === 'terrain')) { this.host.say('Sorcerer voi muuttaa vain joukkoja. Muuhun tarvitset writerin.'); return; }
    this.tool = t; this.stroke = null; this.sync();
  }

  protected refresh(): string | null {
    const sketch = this.host.game.openSketch(this.unit.id);
    if (this.gone(sketch)) return 'Karttaa ei voi enää muuttaa. Muutoksia ei tehty.';
    if (sketch) this.base = sketch;
    if (this.edit.by === 'sorcerer' && (this.tool === 'building' || this.tool === 'terrain')) { this.tool = 'mark'; this.stroke = null; }
    this.sync();
    return null;
  }

  /** Laskee luonnoksen uudestaan ja päivittää paneelin. */
  private sync(): void {
    const live: Action[] = this.stroke?.tiles.size ? [...this.actions, { type: 'paint', value: this.ground, tiles: [...this.stroke.tiles] }] : this.actions;
    this.chart = applyDraft(this.base, live, this.view.tick);
    this.edits = toEdits(this.base, live);
    this.spent = budget(this.edit, this.edits);
    const limited = this.edit.by === 'sorcerer';
    for (const [t, b] of this.tabs) {
      setAttr(b, 'aria-pressed', String(t === this.tool));
      setAttr(b, 'aria-disabled', String(limited && (t === 'building' || t === 'terrain')));
    }
    setText(this.help, TOOLS.find((t) => t.tool === this.tool)!.help);
    show(this.marks.el, this.tool === 'mark'); show(this.houses.el, this.tool === 'building'); show(this.groundBox, this.tool === 'terrain');
    this.marks.set(this.kind); this.houses.set(this.house); this.grounds.set(this.ground);
    for (const [n, b] of this.sizes) setAttr(b, 'aria-pressed', String(n === this.size));
    const { left, max, cost } = this.spent, mana = this.mana(), n = this.actions.length;
    const status = left !== null ? `Voit muuttaa vielä ${left} / ${max} joukkoa. Hinta nyt ${cost} manaa${mana === null ? '' : `, sinulla on ${Math.floor(mana)}`}.`
      : n ? `${n} ${n === 1 ? 'muutos' : 'muutosta'} odottaa. Valmis tekee ne kerralla.` : 'Ei vielä muutoksia.';
    this.setStatus(status, sendFail(this.edit, this.edits), this.changed);
  }
  /** Vieressä olevan sorcererin mana: se, jolla on eniten. */
  private mana(): number | null {
    const all = this.view.own.filter((u) => u.kind === 'sorcerer' && !u.thrall && u.live && Math.hypot(u.x - this.unit.x, u.y - this.unit.y) <= FORGE.radius).map((u) => manaNow(u, this.view.tick));
    return all.length ? Math.max(...all) : null;
  }

  private markAt(sx: number, sy: number): Mark | null {
    const r = this.host.renderer, a = r.tileToScreen({ x: 0, y: 0 }), b = r.tileToScreen({ x: 1, y: 0 });
    return pickNearest([...this.chart.marks.values()].map((m) => {
      const p = r.tileToScreen(m);
      return { ...m, sx: p.x, sy: p.y - r.bodyOffset(m.kind, true), tall: r.bodyReach(m.kind) };
    }), sx, sy, Math.max(14, (b.x - a.x) * 0.75));
  }
  /** Mitä klikkaus tässä tekisi ja miksi ei. */
  private plan(sx: number, sy: number): { hover: SketchHover | null; action: Action | null; fail: string | null; text: string } {
    const p = this.host.renderer.screenToTile(sx, sy), out = !inMap(Math.floor(p.x), Math.floor(p.y));
    const no = (text: string, fail: string | null): ReturnType<SketchMode['plan']> => ({ hover: null, action: null, fail, text });
    if (out) return no('', 'Tämä on kartan ulkopuolella');
    switch (this.tool) {
      case 'mark': {
        const at = clampToMap(p), text = `Lisää ${KIND_NAMES[this.kind][0]}`, fail = limitFail(this.spent, this.mana());
        return fail ? no(text, fail) : { hover: { mark: this.kind, ...at }, action: { type: 'addMark', id: this.nextId, kind: this.kind, ...at }, fail: null, text };
      }
      case 'building': {
        const { at, fail } = houseSpot(this.chart, this.house, p), text = `Lisää ${BUILDING_NAMES[this.house].toLowerCase()}`;
        return fail ? no(text, fail) : { hover: { building: this.house, ...at }, action: { type: 'addBuilding', id: this.nextId, kind: this.house, ...at }, fail: null, text };
      }
      case 'terrain':
        return { hover: { tile: idx(Math.floor(p.x), Math.floor(p.y)), value: this.ground, size: this.size }, action: null, fail: null, text: TERRAINS.find((t) => t.value === this.ground)!.name };
      case 'erase': {
        const m = this.markAt(sx, sy), action = eraseAction(this.chart, m, p);
        if (!action) return no('Pyyhekumi', null);
        if (action.type === 'removeBuilding') return this.edit.by === 'sorcerer' ? no('Pyyhekumi', 'Sorcerer voi pyyhkiä vain joukkoja') : { hover: null, action, fail: null, text: `Pyyhi ${BUILDING_NAMES[this.chart.buildings.get(action.id)!.kind].toLowerCase()}` };
        // Luonnoksessa lisätyn poistaminen vain vapauttaa muutoksen.
        const fail = m!.id < 0 ? null : limitFail(this.spent, this.mana());
        return fail ? no('Pyyhekumi', fail) : { hover: null, action, fail: null, text: `Pyyhi ${KIND_NAMES[m!.kind][0]}` };
      }
    }
  }

  frame(sx: number, sy: number, hover: boolean): CursorLine[] {
    const plan = hover ? this.plan(sx, sy) : null;
    this.host.renderer.showSketch(this.chart, plan?.hover ?? null);
    if (!plan) return [];
    return [...(plan.text ? [{ text: plan.text, cls: 'loitsu' }] : []), ...(plan.fail ? [{ text: plan.fail, cls: 'attack' }] : [])];
  }
  down(sx: number, sy: number): void {
    if (this.sending) return;
    if (this.tool === 'terrain') {
      const p = this.host.renderer.screenToTile(sx, sy);
      this.stroke = { tiles: new Set(), last: p };
      this.paint(brushTiles(p, this.size));
      return;
    }
    const { action, fail } = this.plan(sx, sy);
    if (!action) { if (fail) this.host.nudge(); return; }
    this.actions = [...this.actions, action];
    this.nextId--;
    this.host.sound?.('forgeStroke');
    this.sync();
  }
  private paint(tiles: readonly number[]): void {
    const before = this.stroke!.tiles.size;
    for (const i of paintable(this.chart, tiles, this.ground)) this.stroke!.tiles.add(i);
    if (this.stroke!.tiles.size > before) this.host.sound?.('forgeStroke');
    this.sync();
  }
  move(sx: number, sy: number): void {
    if (!this.stroke) return;
    const p = this.host.renderer.screenToTile(sx, sy), from = this.stroke.last;
    this.stroke.last = p;
    this.paint(strokeTiles(from, p, this.size));
  }
  up(): void {
    const s = this.stroke;
    this.stroke = null;
    if (s?.tiles.size) this.actions = [...this.actions, { type: 'paint', value: this.ground, tiles: [...s.tiles] }];
    if (s) this.sync();
  }
  cancelStroke(): boolean {
    if (!this.stroke) return false;
    this.stroke = null; this.sync();
    return true;
  }
  undo(): void { if (this.sending) return; this.stroke = null; this.actions = this.actions.slice(0, -1); this.sync(); }

  done(): void {
    this.up();
    const bad = sendFail(this.edit, this.edits);
    if (bad) { this.host.say(bad); return; }
    if (!this.edits.length) { this.host.say('Et ole vielä muuttanut mitään. Peru sulkee tilan.'); return; }
    if (!this.sending) this.finish(this.host.game.forgeSketch(this.unit.id, this.edits), `Kartta on väärennetty. Paina Vapauta, niin ${KIND_NAMES[this.unit.kind][0]} vie sen kotiin.`);
  }
  destroy(): void { this.host.renderer.showSketch(null); this.el.remove(); }

  /** Siirtää kameran piirroksen kohdalle, jos siitä ei näy mitään. */
  private show(c: Chart): void {
    const r = this.host.renderer, a = r.screenToTile(0, 0), b = r.screenToTile(innerWidth, innerHeight);
    let n = 0, x = 0, y = 0, seen = 0;
    for (let i = 0; i < c.terrain.length; i++) {
      if (c.terrain[i] === T.UNKNOWN) continue;
      const tx = i % MAP_SIZE, ty = Math.floor(i / MAP_SIZE);
      n++; x += tx; y += ty;
      if (tx >= a.x && tx < b.x && ty >= a.y && ty < b.y) seen++;
    }
    if (n && seen < 40) r.centerOn({ x: x / n, y: y / n });
  }
}
