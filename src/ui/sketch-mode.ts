// Kartan väärentäminen: hallitun scoutin piirros pelin kartalla ja työkalut paneelissa.
import { getLang, tr } from '../i18n';
import type { SketchHover } from '../render/renderer';
import { forgeReaches } from '../sim/data';
import { idx, inMap, MAP_SIZE, mapSizeOf, T } from '../sim/types';
import type { BuildingKind, Chart, ForgeResult, GameView, MapEdit, Mark, OwnView, UnitKind, Vec } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import {
  applyDraft, brushTiles, editCount, eraseAction, houseKinds, houseSpot, markKinds, landed, mineFail, paintable, reachFail, strokeTiles, TERRAINS, toEdits,
  type Action, type Tool,
} from './draft';
import { Editor, type CursorLine, type EditorHost } from './editor';
import { buildingPicture, terrainPicture, unitPicture } from './icons';
import { clampToMap, pickNearest } from './logic';
import { buildingInline, BUILDING_NAMES, cap, KIND_NAMES } from './names';
import { Palette } from './palette';

function tools(sea: boolean): readonly { tool: Tool; label: string; help: string }[] {
  return [
    { tool: 'mark', label: tr('Unit', 'Joukko'), help: tr('Click the map to place a fake unit there.', 'Klikkaa karttaa, niin joukko ilmestyy siihen.') },
    { tool: 'building', label: tr('Building', 'Rakennus'), help: tr('Click the map to place a fake building there.', 'Klikkaa karttaa, niin rakennus ilmestyy siihen.') },
    { tool: 'terrain', label: tr('Terrain', 'Maasto'), help: tr('Hold and drag to paint terrain. Blank erases explored map.', 'Paina hiiri pohjaan ja maalaa vetämällä. Tyhjä pyyhkii kartan paljaaksi.') },
    ...(sea ? [{ tool: 'mine' as const, label: tr('Mine', 'Miina'), help: tr('Click water to place a fake sea mine. Ships steer around the mines on their map.', 'Klikkaa vettä, niin siihen ilmestyy olematon merimiina. Laivat kiertävät karttansa miinat.') }] : []),
    { tool: 'erase', label: tr('Eraser', 'Pyyhekumi'), help: sea ? tr('Click a unit, building or mine to erase it from the map.', 'Klikkaa joukkoa, rakennusta tai miinaa, niin se katoaa kartasta.') : tr('Click a unit or building to erase it from the map.', 'Klikkaa joukkoa tai rakennusta, niin se katoaa kartasta.') },
  ];
}

export class SketchMode extends Editor {
  get guide(): string {
    return tr('Editing the enemy map. It shows your own units.', 'Muokkaat vihollisen karttaa. Siinä näkyvät sinun joukkosi.')
      + (this.limit ? tr(' You can change it inside the green line.', ' Voit muuttaa sitä vihreän rajan sisällä.') : ''); // etäisyydet kertoo paneeli ennen avaamista
  }
  /** Kaappauspaikka, kun hallitsija on oppilas: muutokset vain sen ympärille. */
  private get limit(): Vec | undefined { return this.unit.thrall?.limit; }
  private base: Chart;
  private chart: Chart;       // pohja ja luonnos yhdessä
  get currentChart(): Chart { return this.chart; }
  private actions: Action[] = [];
  private edits: MapEdit[] = [];
  private posted: { base: Chart; edits: MapEdit[]; text: string } | null = null; // viimeksi lähetetty: katkoksen jälkeen pohjasta näkee, menikö se läpi
  private over: string | null = null; // muutoksia on enemmän kuin verkkopelissä voi lähettää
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
    super(host, unit, view, unit.kind === 'spy' ? tr("Spy's map", 'Vakoojan kartta') : tr("Scout's map", 'Tiedustelijan kartta'));
    this.base = this.chart = sketch;
    const f = view.faction, row = h('div', { class: 'ryhma tyokalut', role: 'group', 'aria-label': tr('Tool', 'Työkalu') });
    for (const t of tools(this.sea)) {
      const b = button(t.label, () => this.setTool(t.tool), { cls: 'valinta', help: t.help });
      this.tabs.set(t.tool, b);
      row.append(b);
    }
    this.marks = new Palette(tr('Unit', 'Joukko'), markKinds(f, this.sea).map((k) => ({ key: k, name: cap(KIND_NAMES[k][0]), picture: unitPicture(k, f) })), (k) => { this.kind = k; this.sync(); });
    this.houses = new Palette(tr('Building', 'Rakennus'), houseKinds(this.sea).map((k) => ({ key: k, name: BUILDING_NAMES[k], picture: buildingPicture(k, f) })), (k) => { this.house = k; this.sync(); });
    this.grounds = new Palette(tr('Terrain', 'Maasto'), TERRAINS.map((t) => ({ key: t.value, name: t.name, picture: terrainPicture(t.value) })), (k) => { this.ground = k; this.sync(); }, { labels: true });
    const sizes = h('div', { class: 'ryhma', role: 'group', 'aria-label': tr('Brush size', 'Siveltimen koko') });
    for (const n of [1, 3] as const) {
      const b = button(`${n} × ${n}`, () => { this.size = n; this.sync(); }, { cls: 'valinta', help: n === 1 ? tr('One tile at a time.', 'Yksi ruutu kerrallaan.') : tr('Nine tiles at a time.', 'Yhdeksän ruutua kerrallaan.') });
      this.sizes.set(n, b);
      sizes.append(b);
    }
    this.groundBox = h('div', { class: 'palettirivi' }, this.grounds.el, h('div', { class: 'otsikkorivi' }, h('h3', {}, tr('Brush size', 'Siveltimen koko')), sizes));
    this.el.append(row, this.help, this.marks.el, this.houses.el, this.groundBox);
    this.finishPanel(true);
    this.show(sketch);
    this.sync();
  }

  protected get changed(): boolean { return this.edits.length > 0 || this.actions.length > 0; }
  private setTool(t: Tool): void { this.tool = t; this.stroke = null; this.sync(); }

  override answer(result: ForgeResult): void {
    this.posted = null; // vastaus tuli: hylätty lähetys ei saa myöhemmin näyttää menneen läpi
    super.answer(result);
  }
  protected refresh(): string | null {
    const sketch = this.host.game.openSketch(this.unit.id);
    if (this.gone(sketch)) return tr('The map can no longer be edited. No changes were made.', 'Karttaa ei voi enää muuttaa. Muutoksia ei tehty.');
    if (sketch) this.base = sketch;
    if (this.posted && !this.sending && landed(this.posted.base, this.base, this.posted.edits)) return this.posted.text;
    this.sync();
    return null;
  }

  /** Laskee luonnoksen uudestaan ja päivittää paneelin. */
  private sync(): void {
    const fi = getLang() === 'fi';
    const live: Action[] = this.stroke?.tiles.size ? [...this.actions, { type: 'paint', value: this.ground, tiles: [...this.stroke.tiles] }] : this.actions;
    this.chart = applyDraft(this.base, live, this.view.tick);
    this.edits = toEdits(this.base, live);
    for (const [t, b] of this.tabs) setAttr(b, 'aria-pressed', String(t === this.tool));
    setText(this.help, tools(this.sea).find((t) => t.tool === this.tool)!.help);
    show(this.marks.el, this.tool === 'mark'); show(this.houses.el, this.tool === 'building'); show(this.groundBox, this.tool === 'terrain');
    this.marks.set(this.kind); this.houses.set(this.house); this.grounds.set(this.ground);
    for (const [n, b] of this.sizes) setAttr(b, 'aria-pressed', String(n === this.size));
    const n = this.actions.length, sum = this.host.remote && this.edits.length ? editCount(this.edits.length) : null; // raja on vain verkkopelissä
    this.over = sum?.over ? sum.text : null;
    const status = fi
      ? (n ? `${n} ${n === 1 ? 'muutos' : 'muutosta'} odottaa.` : 'Ei vielä muutoksia. Väärennös ei maksa lisää manaa.')
      : (n ? `${n} ${n === 1 ? 'change' : 'changes'} pending.` : 'No changes yet. Forging costs no extra mana.');
    this.setStatus(sum?.text ?? status, this.over, this.changed);
  }

  private markAt(sx: number, sy: number): Mark | null {
    const r = this.host.renderer, a = r.tileToScreen({ x: 0, y: 0 }), b = r.tileToScreen({ x: 1, y: 0 });
    return pickNearest([...this.chart.marks.values()].map((m) => {
      const p = r.tileToScreen(m), f = m.faction ?? this.view.enemyFaction;
      return { ...m, sx: p.x, sy: p.y - r.bodyOffset(m.kind, f, true), tall: r.bodyReach(m.kind, f) };
    }), sx, sy, Math.max(14, (b.x - a.x) * 0.75));
  }
  private get sea(): boolean { return this.view.mapKind === 'archipelago'; }
  private mapSize(): number { return mapSizeOf(this.chart.terrain) || MAP_SIZE; }
  /** Mitä klikkaus tässä tekisi ja miksi ei. */
  private plan(sx: number, sy: number): { hover: SketchHover | null; action: Action | null; fail: string | null; text: string } {
    const n = this.mapSize(), p = this.host.renderer.screenToTile(sx, sy), out = !inMap(Math.floor(p.x), Math.floor(p.y), n);
    const no = (text: string, fail: string | null): ReturnType<SketchMode['plan']> => ({ hover: null, action: null, fail, text });
    if (out) return no('', tr('Outside the map', 'Tämä on kartan ulkopuolella'));
    switch (this.tool) {
      case 'mark': {
        const at = clampToMap(p, n), text = `${tr('Add', 'Lisää')} ${KIND_NAMES[this.kind][0]}`, far = reachFail(this.limit, { type: 'addMark', kind: this.kind, ...at }, n);
        if (far) return no(text, far);
        return { hover: { mark: this.kind, ...at }, action: { type: 'addMark', id: this.nextId, kind: this.kind, ...at }, fail: null, text };
      }
      case 'building': {
        const { at, fail: taken } = houseSpot(this.chart, this.house, p), fail = taken ?? reachFail(this.limit, { type: 'addBuilding', kind: this.house, ...at }, n), text = `${tr('Add', 'Lisää')} ${buildingInline(this.house)}`;
        return fail ? no(text, fail) : { hover: { building: this.house, ...at }, action: { type: 'addBuilding', id: this.nextId, kind: this.house, ...at }, fail: null, text };
      }
      case 'terrain': {
        const tile = idx(Math.floor(p.x), Math.floor(p.y), n), text = TERRAINS.find((t) => t.value === this.ground)!.name;
        const far = brushTiles(p, this.size, n).some((t) => forgeReaches(this.limit, { type: 'terrain', tile: t, value: this.ground }, n)) ? null : reachFail(this.limit, { type: 'terrain', tile, value: this.ground }, n);
        return far ? no(text, far) : { hover: { tile, value: this.ground, size: this.size }, action: null, fail: null, text };
      }
      case 'mine': {
        const at = clampToMap(p, n), fail = mineFail(this.chart, at) ?? reachFail(this.limit, { type: 'addMine', ...at }, n), text = tr('Add a mine', 'Lisää miina');
        return fail ? no(text, fail) : { hover: { mine: true, ...at }, action: { type: 'addMine', id: this.nextId, ...at }, fail: null, text };
      }
      case 'erase': {
        const m = this.markAt(sx, sy), action = eraseAction(this.chart, m, p);
        if (!action) return no(tr('Eraser', 'Pyyhekumi'), null);
        if (action.type === 'removeMine') return { hover: null, action, fail: null, text: tr('Erase the mine', 'Pyyhi miina') };
        if (action.type === 'removeBuilding') return { hover: null, action, fail: null, text: `${tr('Erase', 'Pyyhi')} ${buildingInline(this.chart.buildings.get(action.id)!.kind)}` };
        return { hover: null, action, fail: null, text: `${tr('Erase', 'Pyyhi')} ${KIND_NAMES[m!.kind][0]}` };
      }
    }
  }

  frame(sx: number, sy: number, hover: boolean): CursorLine[] {
    const plan = hover ? this.plan(sx, sy) : null;
    this.host.renderer.showSketch(this.chart, plan?.hover ?? null, this.limit);
    if (!plan) return [];
    return [...(plan.text ? [{ text: plan.text, cls: 'loitsu' }] : []), ...(plan.fail ? [{ text: plan.fail, cls: 'attack' }] : []), ...(this.over ? [{ text: tr('Too many changes', 'Liikaa muutoksia'), cls: 'attack' }] : [])];
  }
  down(sx: number, sy: number): void {
    if (this.sending) return;
    if (this.tool === 'terrain') {
      if (this.plan(sx, sy).fail) this.host.nudge(); // veto voi silti jatkua sallitulle alueelle
      const p = this.host.renderer.screenToTile(sx, sy);
      this.stroke = { tiles: new Set(), last: p };
      this.paint(brushTiles(p, this.size, this.mapSize()));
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
    const n = this.mapSize(), near = tiles.filter((tile) => forgeReaches(this.limit, { type: 'terrain', tile, value: this.ground }, n));
    for (const i of paintable(this.chart, near, this.ground)) this.stroke!.tiles.add(i);
    if (this.stroke!.tiles.size > before) this.host.sound?.('forgeStroke');
    this.sync();
  }
  move(sx: number, sy: number): void {
    if (!this.stroke) return;
    const p = this.host.renderer.screenToTile(sx, sy), from = this.stroke.last;
    this.stroke.last = p;
    this.paint(strokeTiles(from, p, this.size, this.mapSize()));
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

  protected commit(): ReturnType<Editor['commit']> {
    this.up();
    return this.edits.length ? this.host.game.forgeSketch(this.unit.id, this.edits) : null;
  }
  done(): void {
    this.up();
    if (!this.edits.length) { this.host.say(tr('You have not changed anything yet. Cancel closes the editor.', 'Et ole vielä muuttanut mitään. Peru sulkee tilan.')); return; }
    if (!this.sending) {
      const msg = getLang() === 'fi'
        ? `Kartta on väärennetty. Paina Vapauta, niin ${KIND_NAMES[this.unit.kind][0]} vie sen kotiin.`
        : `Map forged. Press Release so the ${KIND_NAMES[this.unit.kind][0]} carries it home.`;
      this.posted = { base: this.base, edits: this.edits, text: msg };
      this.finish(this.host.game.forgeSketch(this.unit.id, this.edits), msg);
    }
  }
  destroy(): void { this.host.renderer.showSketch(null); this.el.remove(); }

  /** Siirtää kameran piirroksen kohdalle, jos siitä ei näy mitään. */
  private show(c: Chart): void {
    const r = this.host.renderer, a = r.screenToTile(0, 0), b = r.screenToTile(innerWidth, innerHeight);
    const size = mapSizeOf(c.terrain) || MAP_SIZE;
    let n = 0, x = 0, y = 0, seen = 0;
    for (let i = 0; i < c.terrain.length; i++) {
      if (c.terrain[i] === T.UNKNOWN) continue;
      const tx = i % size, ty = Math.floor(i / size);
      n++; x += tx; y += ty;
      if (tx >= a.x && tx < b.x && ty >= a.y && ty < b.y) seen++;
    }
    if (n && seen < 40) r.centerOn({ x: x / n, y: y / n });
  }
}
