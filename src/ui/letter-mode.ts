// Käskyn väärentäminen: hallitun lähetin käsky nuolena kartalla ja sen sisältö paneelissa.
import { getLang, tr } from '../i18n';
import { FORGE } from '../sim/data';
import { MAP_SIZE, mapSizeOf, type ForgeResult, type GameView, type Letter, type LetterView, type OwnView, type Stance, type Strength, type UnitKind, type Vec } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { manaFail } from './draft';
import { Editor, type CursorLine, type EditorHost, type FoeSpot } from './editor';
import { letterFor, letterOf, sameLetter, type LetterDraft } from './letter';
import { clampToMap, pickNearest, STANCES } from './logic';
import { forgeCasterMana } from './magic';
import { cap, KIND_NAMES } from './names';
import { STANCE_UI, STRENGTH_UI } from './panel-text';
import { contactsOf, Recipients } from './recipients';

const KINDS = (): readonly { kind: Letter['kind']; label: string }[] => [
  { kind: 'move', label: tr('Move', 'Liiku') },
  { kind: 'attack', label: tr('Attack', 'Hyökkää') },
  { kind: 'stop', label: tr('Stop', 'Seis') },
];
const STRENGTHS: readonly Strength[] = [1, 2, 3];

/** Nappirivi, jossa yksi on valittuna. */
function choices<K>(label: string, all: readonly { key: K; label: string; help?: string }[], pick: (k: K) => void): { el: HTMLElement; set(k: K): void } {
  const buttons = all.map((c) => ({ key: c.key, b: button(c.label, () => pick(c.key), { cls: 'valinta', ...(c.help ? { help: c.help } : {}) }) }));
  return { el: h('div', { class: 'ryhma tyokalut', role: 'group', 'aria-label': label }, ...buttons.map((x) => x.b)), set: (k) => { for (const x of buttons) setAttr(x.b, 'aria-pressed', String(x.key === k)); } };
}

const NO_ONE = (): string => tr('Choose at least one recipient on the map', 'Valitse kartalta ainakin yksi saaja');

export class LetterMode extends Editor {
  get guide(): string {
    return tr('Editing the enemy order. Drag the arrowhead or click a new spot. Click enemy units to choose who gets it.', 'Muokkaat vihollisen käskyä. Vedä nuolen päätä tai klikkaa uusi paikka. Klikkaa vihollisen joukkoja, niin valitset saajat.');
  }
  private first: LetterDraft;
  private now: LetterDraft;
  private drag: Vec | null = null; // hiiren ja kahvan väli vedon aikana
  private kinds = choices(tr('Command', 'Komento'), KINDS().map((k) => ({ key: k.kind, label: k.label })), (kind) => this.set({ kind }));
  private strengths = choices(tr('Strength', 'Voimakkuus'), STRENGTHS.map((s) => ({ key: s, label: STRENGTH_UI[s].label, help: STRENGTH_UI[s].help })), (strength) => this.set({ strength }));
  private stances = choices<Stance | null>(tr('Stance', 'Käytöstila'), [{ key: null, label: tr('Unchanged', 'Ei muutu'), help: tr('The order does not change unit stance.', 'Käsky ei vaihda joukon käytöstilaa.') }, ...STANCES.map((s) => ({ key: s, label: STANCE_UI[s].label, help: STANCE_UI[s].help }))], (stance) => this.set({ stance }));
  private strengthBox: HTMLElement;
  private to: Recipients;
  private toText = h('p', { class: 'tila' });
  private toRows = h('div', { class: 'saajat' });
  private toKey = '';

  constructor(host: EditorHost, unit: OwnView, view: GameView, private letter: LetterView) {
    super(host, unit, view, tr("Messenger's order", 'Lähetin käsky'));
    this.first = this.now = letterOf(letter);
    this.to = new Recipients(letter);
    this.strengthBox = h('div', { class: 'palettirivi' }, h('h3', {}, tr('Strength', 'Voimakkuus')), this.strengths.el);
    this.el.append(this.toText, this.toRows, h('h3', {}, tr('Command', 'Komento')), this.kinds.el, this.strengthBox, h('h3', {}, tr('Stance', 'Käytöstila')), this.stances.el);
    this.finishPanel(false);
    this.frameArrow();
    this.sync();
  }

  protected get changed(): boolean { return !sameLetter(this.first, this.now) || this.to.changed; }
  private set(o: Partial<LetterDraft>): void { if (this.sending) return; this.now = { ...this.now, ...o }; this.host.sound?.('forgeStroke'); this.sync(); }
  protected refresh(): string | null {
    if (this.gone(this.host.game.openLetter(this.unit.id))) return tr('The order can no longer be edited. No changes were made.', 'Käskyä ei voi enää muuttaa. Muutoksia ei tehty.');
    this.sync();
    return null;
  }
  private mana(): number | null { return forgeCasterMana(this.unit, this.view.own, this.view.tick); }
  private sync(): void {
    const fi = getLang() === 'fi';
    const l = this.now, mana = this.mana(), cost = FORGE.letterMana;
    this.kinds.set(l.kind); this.strengths.set(l.strength); this.stances.set(l.stance);
    show(this.strengthBox, l.kind !== 'stop');
    this.to.update(contactsOf(this.view, this.letter));
    const none = this.to.ids.length === 0;
    setText(this.toText, none ? tr('No recipients.', 'Ei saajia.') : letterFor(this.to.kinds));
    this.drawRows();
    const status = fi
      ? (this.changed
        ? `Valmis korvaa alkuperäisen käskyn (${cost} manaa${mana === null ? '' : `, sinulla on ${Math.floor(mana)}`}).`
        : `Ei vielä muutoksia. Väärennös maksaa ${cost} manaa${mana === null ? '' : ` (nyt ${Math.floor(mana)})`}.`)
      : (this.changed
        ? `Done replaces the original order (${cost} mana${mana === null ? '' : `, you have ${Math.floor(mana)}`}).`
        : `No changes yet. Forging costs ${cost} mana${mana === null ? '' : ` (have ${Math.floor(mana)})`}.`);
    this.setStatus(status, none ? NO_ONE() : manaFail(cost, mana), this.changed);
  }
  /** Saajat, joita ei ole pelaajan kartalla: niitä ei voi klikata, joten ne poistetaan ja palautetaan napeilla. */
  private drawRows(): void {
    const rows = this.to.hidden, key = JSON.stringify(rows);
    if (key === this.toKey) return;
    this.toKey = key;
    const change = (kind: UnitKind, add: boolean) => (): void => { if (this.sending) return; this.to.shift(kind, add); this.host.sound?.('forgeStroke'); this.sync(); };
    this.toRows.replaceChildren(...(rows.length ? [h('h3', {}, tr('Not on your map', 'Ei kartallasi'))] : []), ...rows.map(({ kind, on, all }) => {
      const less = button('−', change(kind, false), { cls: 'valinta', help: tr('Remove recipient', 'Poista saaja') }), more = button('+', change(kind, true), { cls: 'valinta', help: tr('Add recipient', 'Lisää saaja') });
      less.disabled = on === 0; more.disabled = on === all;
      return h('div', { class: 'saajarivi' }, h('span', {}, cap(KIND_NAMES[kind][0])), less, h('b', {}, `${on}/${all}`), more);
    }));
  }
  /** Joukko hiiren kohdalla, jos sille voi antaa käskyn. Nuolen kahva menee edelle. */
  private foeAt(sx: number, sy: number): FoeSpot | null {
    if (this.now.kind !== 'stop' && this.onHandle(sx, sy)) return null;
    const r = this.host.renderer, a = r.tileToScreen({ x: 0, y: 0 }), b = r.tileToScreen({ x: 1, y: 0 }), ids = new Set(this.to.contacts.map((c) => c.id));
    return pickNearest(this.host.foes().filter((f) => ids.has(f.id)), sx, sy, Math.max(14, (b.x - a.x) * 0.75));
  }

  frame(sx: number, sy: number, hover: boolean): CursorLine[] {
    const l = this.now, foe = hover && !this.drag ? this.foeAt(sx, sy) : null;
    this.host.renderer.showLetter({
      from: this.letter.from, to: l.kind === 'stop' ? null : l.at, kind: l.kind, dragging: this.drag !== null,
      marks: this.to.contacts.filter((c) => this.to.has(c.id) || this.to.removed(c.id) || c.id === foe?.id).map((c) => ({ ...c, on: this.to.has(c.id), hover: c.id === foe?.id })),
    });
    if (!hover) return [];
    if (foe) return [{ text: `${this.to.has(foe.id) ? tr('Remove recipient', 'Poista saaja') : tr('Add recipient', 'Lisää saaja')}: ${KIND_NAMES[foe.kind][0]}`, cls: 'loitsu' }];
    if (l.kind === 'stop') return [{ text: tr('Stop does not need a location', 'Seis ei tarvitse paikkaa'), cls: 'loitsu' }];
    return [{
      text: this.drag
        ? tr('Release here', 'Päästä irti tähän')
        : this.onHandle(sx, sy)
          ? tr('Drag arrowhead', 'Vedä nuolen päätä')
          : tr('Click a new spot', 'Klikkaa uusi paikka'),
      cls: 'loitsu',
    }];
  }
  private onHandle(sx: number, sy: number): boolean {
    const p = this.now.at && this.host.renderer.tileToScreen(this.now.at);
    return !!p && Math.hypot(p.x - sx, p.y - sy) < 34;
  }
  down(sx: number, sy: number): void {
    if (this.sending) return;
    const foe = this.foeAt(sx, sy);
    if (foe) { this.to.toggle(foe.id); this.host.sound?.('forgeStroke'); this.sync(); return; }
    if (this.now.kind === 'stop') { this.host.nudge(); return; }
    const p = this.host.renderer.screenToTile(sx, sy), at = this.now.at;
    this.drag = at && this.onHandle(sx, sy) ? { x: at.x - p.x, y: at.y - p.y } : { x: 0, y: 0 };
    this.move(sx, sy);
  }
  move(sx: number, sy: number): void {
    if (!this.drag) return;
    const p = this.host.renderer.screenToTile(sx, sy);
    const n = this.view.mapSize ?? (mapSizeOf(this.view.chart.terrain) || MAP_SIZE);
    this.set({ at: clampToMap({ x: p.x + this.drag.x, y: p.y + this.drag.y }, n) });
  }
  up(): void { this.drag = null; }
  cancelStroke(): boolean { const was = this.drag !== null; this.drag = null; return was; }
  undo(): void { if (this.sending) return; this.drag = null; this.now = this.first; this.to.reset(); this.sync(); }

  protected commit(): ReturnType<Editor['commit']> {
    this.drag = null;
    this.to.update(contactsOf(this.view, this.letter));
    if (!this.changed) return null;
    if (this.now.kind !== 'stop' && !this.now.at) return { bad: tr('the order had no destination', 'käskystä puuttui paikka') };
    return this.to.ids.length ? this.send() : { bad: tr('the order had no recipients', 'käskyllä ei ollut saajia') };
  }
  private send(): ForgeResult {
    const { kind, at, strength, stance } = this.now;
    return this.host.game.forgeLetter(this.unit.id, { kind, at: kind === 'stop' ? null : at, strength, ...(stance ? { stance } : {}), recipients: this.to.ids });
  }
  done(): void {
    this.drag = null;
    if (!this.to.ids.length) { this.host.say(NO_ONE()); return; }
    const bad = manaFail(FORGE.letterMana, this.mana());
    if (bad) { this.host.say(bad); return; }
    const { kind, at } = this.now;
    if (kind !== 'stop' && !at) { this.host.say(tr('Click the map first to set where the unit goes', 'Klikkaa ensin kartalta, minne joukko menee')); return; }
    if (!this.changed) { this.host.say(tr('You have not changed anything yet. Cancel closes the editor.', 'Et ole vielä muuttanut mitään. Peru sulkee tilan.')); return; }
    if (!this.sending) {
      this.finish(
        this.send(),
        tr('Order forged. Press Release so the messenger delivers it.', 'Käsky on väärennetty. Paina Vapauta, niin viestinviejä vie sen perille.'),
      );
    }
  }
  destroy(): void { this.host.renderer.showLetter(null); this.el.remove(); }

  /** Nuoli näkyviin, jos kumpikaan pää ei ole ruudulla. */
  private frameArrow(): void {
    const r = this.host.renderer, { from, at } = this.letter;
    const on = (p: Vec): boolean => { const s = r.tileToScreen(p); return s.x > 400 && s.x < innerWidth - 60 && s.y > 80 && s.y < innerHeight - 60; };
    if (on(from) && (!at || on(at))) return;
    r.centerOn(at ? { x: (from.x + at.x) / 2, y: (from.y + at.y) / 2 } : from);
    for (let i = 0; i < 12 && at && !(on(from) && on(at)); i++) r.zoomAt(innerWidth / 2, innerHeight / 2, 0.88);
  }
}
