// Yhteinen sopimus väärentämisen muokkaustiloille (kartta ja käsky). Ottelu ohjaa hiiren tilalle, kunnes se sulkeutuu.
import { getLang, tr } from '../i18n';
import type { Renderer } from '../render/renderer';
import type { ForgeResult, Game, GameView, OwnView, ThrallView, UnitKind } from '../sim/types';
import { button, h, setText } from './dom';
import { FORGE_FAIL } from './draft';
import { closeCause, closeReason, interruptText, secondsLeft, type CloseCause } from './magic';

export interface CursorLine { text: string; cls: string }
/** Vihollinen tai vihollismerkintä ruudulla. */
export interface FoeSpot { id: number; kind: UnitKind; sx: number; sy: number; tall: number }
export interface EditorHost {
  game: Game;
  renderer: Renderer;
  close(text: string | null): void; // sulkee tilan ja näyttää viestin
  say(text: string): void;
  nudge(): void;                    // klikkaus ei kelvannut, syy lukee hiiren vieressä
  sound?(name: 'forgeStroke' | 'forgeCommit' | 'uiError'): void;
  foes(): FoeSpot[];
  remote: boolean;                  // vastaukset tulevat palvelimelta viiveellä
}

const PATIENCE_MS = 3000; // näin kauan verkkopelissä odotetaan pohjaa, ennen kuin tila sulkeutuu

/** Muut syyt kuin mana tarkoittavat, että yksikkö kuoli tai ehti jo perille. */
const lateFail = (r: Exclude<ForgeResult, 'ok'>): 'late' | { bad: string } => (r === 'mana' || r === 'limit' ? { bad: FORGE_FAIL[r].replace(/^./, (c) => c.toLowerCase()) } : 'late');

export abstract class Editor {
  readonly el: HTMLElement;
  abstract readonly guide: string;
  protected view: GameView;
  protected edit: NonNullable<ThrallView['edit']>;
  private thrall: ThrallView;
  private timer = h('span', { class: 'merkki kello' });
  private changes = h('p', { class: 'tila' });
  private doneBtn = button(tr('Done', 'Valmis'), () => this.done(), { cls: 'paanappi', help: tr('Sends all changes at once.', 'Lähettää muutokset kerralla.') });
  private undoBtn: HTMLButtonElement | null = null;
  private missingSince: number | null = null;
  private late: { cause: CloseCause; since: number } | null = null; // muokkaus keskeytyi, ja luonnos on matkalla palvelimelle
  private sent: string | null = null; // viesti, joka näytetään, kun palvelin hyväksyy muutoksen

  constructor(protected host: EditorHost, protected unit: OwnView, view: GameView, title: string) {
    this.view = view;
    this.thrall = unit.thrall!;
    this.edit = unit.thrall!.edit!;
    this.el = h('section', { class: 'pergamentti paneeli muokkaus', 'aria-label': title }, h('header', {}, h('h2', {}, title), this.timer));
  }
  /** Paneelin loppuosa: tilanne ja napit. */
  protected finishPanel(undo: boolean): void {
    if (undo) this.undoBtn = button(tr('Undo last', 'Kumoa viimeisin'), () => this.undo(), { key: 'Ctrl + Z' });
    this.el.append(
      this.changes,
      h('div', { class: 'loppunapit' },
        ...(this.undoBtn ? [this.undoBtn] : []),
        button(tr('Cancel', 'Peru'), () => this.cancel(), { key: 'Esc', help: tr('Closes editor. Nothing changes.', 'Sulkee tilan. Mitään ei muutu.') }),
        this.doneBtn),
    );
  }
  protected setStatus(text: string, bad: string | null, changed: boolean): void {
    setText(this.changes, this.sending ? tr('Sending changes…', 'Lähetetään muutoksia…') : bad ?? text);
    this.changes.classList.toggle('virhe', !!bad);
    this.doneBtn.setAttribute('aria-disabled', String(!!bad || !changed || this.sending));
    this.undoBtn?.setAttribute('aria-disabled', String(!changed || this.sending));
  }

  /** Uusi näkymä joka askeleella. Palauttaa syyn, jos tilan pitää sulkeutua. */
  update(view: GameView): string | null {
    this.view = view;
    if (this.late) return performance.now() - this.late.since < PATIENCE_MS ? null : interruptText(this.late.cause, this.unit.kind, 'late');
    const now = view.own.find((u) => u.id === this.unit.id), cause = closeCause(this.thrall, now, view.tick);
    if (cause) return this.interrupt(cause, closeReason(this.unit.kind, this.thrall, now, view.tick)!);
    this.unit = now!; this.thrall = now!.thrall!; this.edit = this.thrall.edit!;
    const s = secondsLeft(this.thrall.until, view.tick);
    setText(this.timer, getLang() === 'fi' ? `Aikaa ${s} s` : `${s} s left`);
    this.timer.classList.toggle('kateissa', s <= 10);
    return this.refresh();
  }
  /** Hallinta tai kantama loppui kesken muokkauksen: luonnos lähtee sellaisenaan. Palauttaa viestin, jos tila sulkeutuu heti. */
  private interrupt(cause: CloseCause, unchanged: string): string | null {
    const { kind } = this.unit, result = this.sending ? 'ok' : this.commit(); // Valmis-painalluksen vastaus on jo tulossa
    if (result === null) return unchanged;
    if (typeof result === 'object') { this.host.sound?.('uiError'); return interruptText(cause, kind, result); }
    if (result !== 'ok') { this.host.sound?.('uiError'); return interruptText(cause, kind, lateFail(result)); }
    if (!this.host.remote) { this.host.sound?.('forgeCommit'); return interruptText(cause, kind, 'ok'); }
    this.late = { cause, since: performance.now() };
    this.sent = interruptText(cause, kind, 'ok');
    this.refresh();
    return null;
  }
  get unitId(): number { return this.unit.id; }
  /** Muutokset ovat matkalla palvelimelle. Luonnosta ei silloin muuteta. */
  get sending(): boolean { return this.sent !== null; }
  /** Onko pohja poissa lopullisesti. Verkkopelissä se voi puuttua hetken katkoksen jälkeen. */
  protected gone(base: unknown): boolean {
    if (base) { this.missingSince = null; return false; }
    const now = performance.now();
    this.missingSince ??= now;
    return now - this.missingSince >= (this.host.remote ? PATIENCE_MS : 0);
  }
  /** Muutos annettiin pelille. Verkkopelissä tila sulkeutuu vasta, kun palvelin vastaa. */
  protected finish(result: ForgeResult, text: string): void {
    if (result !== 'ok') { this.host.sound?.('uiError'); this.host.say(FORGE_FAIL[result]); return; }
    if (!this.host.remote) { this.host.sound?.('forgeCommit'); this.host.close(text); return; }
    this.sent = text;
    this.refresh();
  }
  answer(result: ForgeResult): void {
    const text = this.sent;
    this.sent = null;
    if (result === 'ok') { this.host.sound?.('forgeCommit'); this.host.close(text); return; }
    this.host.sound?.('uiError');
    if (this.late) { this.host.close(interruptText(this.late.cause, this.unit.kind, lateFail(result))); return; }
    this.host.say(FORGE_FAIL[result]);
    this.refresh();
  }
  /** Yhteys katkesi, joten vastausta ei enää tule. */
  unanswered(): void {
    if (!this.sending) return;
    if (this.late) { this.host.close(tr('Connection lost. It is unclear whether the forgery went through.', 'Yhteys katkesi. Ei ole varmaa, menikö väärennös läpi.')); return; }
    this.sent = null;
    this.host.say(tr(
      'Connection lost while sending. Check your changes and press Done again.',
      'Yhteys katkesi lähetyksen aikana. Tarkista muutokset ja paina Valmis uudestaan.',
    ));
    this.refresh();
  }
  cancel(): void {
    this.host.close(
      this.sending
        ? tr('Changes were already sent to the server.', 'Muutokset lähtivät jo palvelimelle.')
        : this.changed ? tr('Cancelled. No changes were made.', 'Peruttu. Muutoksia ei tehty.') : null,
    );
  }

  protected abstract get changed(): boolean;
  /** Luonnos pelille sellaisenaan, kesken oleva veto mukaan luettuna. null = ei muutoksia, bad = luonnoksesta ei saa väärennöstä. */
  protected abstract commit(): ForgeResult | { bad: string } | null;
  /** Lukee pohjan uudestaan ja päivittää paneelin. Palauttaa syyn, jos se ei enää onnistu. */
  protected abstract refresh(): string | null;
  /** Piirtää tilan kartalle ja palauttaa hiiren vieressä olevat tekstit. hover = hiiri kartan päällä. */
  abstract frame(sx: number, sy: number, hover: boolean): CursorLine[];
  abstract down(sx: number, sy: number): void;
  abstract move(sx: number, sy: number): void;
  abstract up(): void;
  /** Peruu kesken olevan vedon. Palauttaa, oliko sellaista. */
  abstract cancelStroke(): boolean;
  abstract undo(): void;
  abstract done(): void;
  abstract destroy(): void;
}
