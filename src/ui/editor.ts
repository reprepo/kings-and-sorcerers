// Yhteinen sopimus väärentämisen muokkaustiloille (kartta ja käsky). Ottelu ohjaa hiiren tilalle, kunnes se sulkeutuu.
import type { Renderer } from '../render/renderer';
import type { Game, GameView, OwnView, ThrallView } from '../sim/types';
import { button, h, setText } from './dom';
import { closeReason, secondsLeft } from './magic';

export interface CursorLine { text: string; cls: string }
export interface EditorHost {
  game: Game;
  renderer: Renderer;
  close(text: string | null): void; // sulkee tilan ja näyttää viestin
  say(text: string): void;
  nudge(): void;                    // klikkaus ei kelvannut, syy lukee hiiren vieressä
}

export abstract class Editor {
  readonly el: HTMLElement;
  abstract readonly guide: string;
  protected view: GameView;
  protected edit: NonNullable<ThrallView['edit']>;
  private thrall: ThrallView;
  private timer = h('span', { class: 'merkki kello' });
  private changes = h('p', { class: 'tila' });
  private doneBtn = button('Valmis', () => this.done(), { cls: 'paanappi', help: 'Lähettää muutokset kerralla.' });
  private undoBtn: HTMLButtonElement | null = null;

  constructor(protected host: EditorHost, protected unit: OwnView, view: GameView, title: string) {
    this.view = view;
    this.thrall = unit.thrall!;
    this.edit = unit.thrall!.edit!;
    this.el = h('section', { class: 'pergamentti paneeli muokkaus', 'aria-label': title }, h('header', {}, h('h2', {}, title), this.timer));
  }
  /** Paneelin loppuosa: tilanne ja napit. */
  protected finishPanel(undo: boolean): void {
    if (undo) this.undoBtn = button('Kumoa viimeisin', () => this.undo(), { key: 'Ctrl + Z' });
    this.el.append(this.changes, h('div', { class: 'loppunapit' }, ...(this.undoBtn ? [this.undoBtn] : []), button('Peru', () => this.cancel(), { key: 'Esc', help: 'Sulkee tilan. Mitään ei muutu.' }), this.doneBtn));
  }
  protected setStatus(text: string, bad: string | null, changed: boolean): void {
    setText(this.changes, bad ?? text);
    this.changes.classList.toggle('virhe', !!bad);
    this.doneBtn.setAttribute('aria-disabled', String(!!bad || !changed));
    this.undoBtn?.setAttribute('aria-disabled', String(!changed));
  }

  /** Uusi näkymä joka askeleella. Palauttaa syyn, jos tilan pitää sulkeutua. */
  update(view: GameView): string | null {
    this.view = view;
    const now = view.own.find((u) => u.id === this.unit.id), reason = closeReason(this.unit.kind, this.thrall, now, view.tick);
    if (reason) return reason;
    this.unit = now!; this.thrall = now!.thrall!; this.edit = this.thrall.edit!;
    const s = secondsLeft(this.thrall.until, view.tick);
    setText(this.timer, `Aikaa ${s} s`);
    this.timer.classList.toggle('kateissa', s <= 10);
    return this.refresh();
  }
  cancel(): void { this.host.close(this.changed ? 'Peruttu. Muutoksia ei tehty.' : null); }

  protected abstract get changed(): boolean;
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
