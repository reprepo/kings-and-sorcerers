// Käskyn väärentäminen: hallitun lähetin käsky nuolena kartalla ja sen sisältö paneelissa.
import { getLang, tr } from '../i18n';
import { FORGE } from '../sim/data';
import { MAP_SIZE, mapSizeOf, type GameView, type Letter, type LetterView, type OwnView, type Stance, type Strength, type Vec } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { manaFail } from './draft';
import { Editor, type CursorLine, type EditorHost } from './editor';
import { letterFor, letterOf, sameLetter, type LetterDraft } from './letter';
import { clampToMap, STANCES } from './logic';
import { forgeCasterMana } from './magic';
import { STANCE_UI, STRENGTH_UI } from './panel-text';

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

export class LetterMode extends Editor {
  get guide(): string {
    return tr('Editing the enemy order. Drag the arrowhead or click a new spot.', 'Muokkaat vihollisen käskyä. Vedä nuolen päätä tai klikkaa uusi paikka.');
  }
  private first: LetterDraft;
  private now: LetterDraft;
  private drag: Vec | null = null; // hiiren ja kahvan väli vedon aikana
  private kinds = choices(tr('Command', 'Komento'), KINDS().map((k) => ({ key: k.kind, label: k.label })), (kind) => this.set({ kind }));
  private strengths = choices(tr('Strength', 'Voimakkuus'), STRENGTHS.map((s) => ({ key: s, label: STRENGTH_UI[s].label, help: STRENGTH_UI[s].help })), (strength) => this.set({ strength }));
  private stances = choices<Stance | null>(tr('Stance', 'Käytöstila'), [{ key: null, label: tr('Unchanged', 'Ei muutu'), help: tr('The order does not change unit stance.', 'Käsky ei vaihda joukon käytöstilaa.') }, ...STANCES.map((s) => ({ key: s, label: STANCE_UI[s].label, help: STANCE_UI[s].help }))], (stance) => this.set({ stance }));
  private strengthBox: HTMLElement;

  constructor(host: EditorHost, unit: OwnView, view: GameView, private letter: LetterView) {
    super(host, unit, view, tr("Messenger's order", 'Lähetin käsky'));
    this.first = this.now = letterOf(letter);
    this.strengthBox = h('div', { class: 'palettirivi' }, h('h3', {}, tr('Strength', 'Voimakkuus')), this.strengths.el);
    const to = h('p', { class: 'tila' });
    setText(to, letterFor(letter.unitKinds));
    this.el.append(to, h('h3', {}, tr('Command', 'Komento')), this.kinds.el, this.strengthBox, h('h3', {}, tr('Stance', 'Käytöstila')), this.stances.el);
    this.finishPanel(false);
    this.frameArrow();
    this.sync();
  }

  protected get changed(): boolean { return !sameLetter(this.first, this.now); }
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
    const status = fi
      ? (this.changed
        ? `Valmis korvaa alkuperäisen käskyn (${cost} manaa${mana === null ? '' : `, sinulla on ${Math.floor(mana)}`}).`
        : `Ei vielä muutoksia. Väärennös maksaa ${cost} manaa${mana === null ? '' : ` (nyt ${Math.floor(mana)})`}.`)
      : (this.changed
        ? `Done replaces the original order (${cost} mana${mana === null ? '' : `, you have ${Math.floor(mana)}`}).`
        : `No changes yet. Forging costs ${cost} mana${mana === null ? '' : ` (have ${Math.floor(mana)})`}.`);
    this.setStatus(status, manaFail(cost, mana), this.changed);
  }

  frame(sx: number, sy: number, hover: boolean): CursorLine[] {
    const l = this.now;
    this.host.renderer.showLetter({ from: this.letter.from, to: l.kind === 'stop' ? null : l.at, kind: l.kind, dragging: this.drag !== null });
    if (!hover) return [];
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
  undo(): void { if (this.sending) return; this.drag = null; this.now = this.first; this.sync(); }

  done(): void {
    this.drag = null;
    const bad = manaFail(FORGE.letterMana, this.mana());
    if (bad) { this.host.say(bad); return; }
    const { kind, at, strength, stance } = this.now;
    if (kind !== 'stop' && !at) { this.host.say(tr('Click the map first to set where the unit goes', 'Klikkaa ensin kartalta, minne joukko menee')); return; }
    if (!this.changed) { this.host.say(tr('You have not changed anything yet. Cancel closes the editor.', 'Et ole vielä muuttanut mitään. Peru sulkee tilan.')); return; }
    if (!this.sending) {
      this.finish(
        this.host.game.forgeLetter(this.unit.id, { kind, at: kind === 'stop' ? null : at, strength, ...(stance ? { stance } : {}) }),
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
