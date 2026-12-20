// Luettu kirje: käsky, jonka oma joukko poimi vihollisen alas ammutulta viestikyyhkyltä tai manaaja luki kuolleelta viestinviejältä. Vain luettavaksi.
import { tr } from '../i18n';
import type { LetterView, ReadLetterView, Vec } from '../sim/types';
import type { LetterSketch } from '../render/letter';
import { button, h, setText, show } from './dom';
import { letterFor } from './letter';
import { KIND_NAMES } from './names';
import { formatTime } from './logic';
import { STANCE_UI } from './panel-text';

/** Mitä kirjeessä käsketään, yhtenä rivinä. Kirjeen käsky voi koskea myös pelkkää käytöstilaa. */
export function letterOrder(l: LetterView): string {
  if (l.kind === 'stop') return tr('Stop', 'Seis');
  if (!l.at) return l.stance ? tr('No new destination', 'Ei uutta määränpäätä') : tr('Other order', 'Muu käsky');
  return l.kind === 'attack' ? tr('Attack', 'Hyökkää') : tr('Move', 'Liiku');
}
/** Nuoli kartalla kirjeen putoamispaikasta määränpäähän. */
export const letterSketch = (l: LetterView): LetterSketch => ({ from: l.from, to: l.at, kind: l.kind, dragging: false, marks: [], fixed: true });

export interface ReadLettersHost { show(sketch: LetterSketch | null): void; centerOn(p: Vec): void }

/** Viimeksi luetut kirjeet: yksi nappi, josta kirje avautuu. */
export class ReadLetters {
  readonly el: HTMLElement;
  private openBtn: HTMLButtonElement;
  private sheet: HTMLElement;
  private when = h('time');
  private order = h('b');
  private to = h('p');
  private stance = h('p');
  private pages = h('span');
  private goal: HTMLButtonElement;
  private older: HTMLButtonElement;
  private newer: HTMLButtonElement;
  private letters: readonly ReadLetterView[] = [];
  private open: number | null = null; // avatun kirjeen tunnus
  private seen: number | null = null; // viimeisin jo nähty: ottelua jatkettaessa vanha ei aukea itsestään
  private carrier = h('p');

  /** old = sama laatikko toisella kielellä: avattu kirje jää auki. */
  constructor(private host: ReadLettersHost, old?: ReadLetters) {
    if (old) { this.open = old.open; this.seen = old.seen; }
    this.openBtn = button(tr('Captured letters', 'Siepatut kirjeet'), () => this.show(this.letters.at(-1)?.id ?? null), { help: tr("Enemy orders picked up from carrier pigeons that were shot down or read from the dead.", 'Vihollisen käskyt, jotka on poimittu alas ammutuilta viestikyyhkyiltä tai luettu kuolleilta.') });
    this.goal = button(tr('Show destination', 'Näytä määränpää'), () => { const l = this.current(); if (l?.letter.at) this.host.centerOn(l.letter.at); });
    this.older = button('‹', () => this.step(-1), { help: tr('Previous letter', 'Edellinen kirje') });
    this.newer = button('›', () => this.step(1), { help: tr('Next letter', 'Seuraava kirje') });
    this.sheet = h('div', { hidden: true },
      h('h3', {}, tr('Captured letter', 'Siepattu kirje'), ' ', this.when),
      h('p', {}, this.order), this.carrier, this.to, this.stance,
      h('small', {}, tr('A sorcerer may have forged the order before its carrier fell.', 'Velho on voinut väärentää käskyn ennen kantajan kaatumista.')),
      h('div', { class: 'kirjenapit' }, this.older, this.pages, this.newer, this.goal, button(tr('Close', 'Sulje'), () => this.show(null))));
    this.el = h('section', { class: 'pergamentti siepatut', 'aria-label': tr('Captured letters', 'Siepatut kirjeet'), hidden: true }, this.openBtn, this.sheet);
  }

  private current(): ReadLetterView | null { return this.letters.find((l) => l.id === this.open) ?? null; }
  private step(by: number): void {
    const at = this.letters.findIndex((l) => l.id === this.open), next = this.letters[at + by];
    if (next) this.show(next.id);
  }

  update(letters: readonly ReadLetterView[]): void {
    this.letters = letters;
    show(this.el, letters.length > 0);
    const last = letters.at(-1), fresh = last && this.seen !== null && last.id > this.seen;
    this.seen = last?.id ?? this.seen ?? 0;
    if (fresh && last.kind !== 'pigeon') this.show(last.id); // pelaaja luki sen itse loitsulla, joten se aukeaa heti
    if (this.open !== null && !this.current()) this.show(null);
    else if (this.open !== null) this.draw();
  }
  /** Avaa kirjeen tai sulkee avatun (null). */
  show(id: number | null): void {
    const was = this.open;
    this.open = this.letters.some((l) => l.id === id) ? id : null;
    const l = this.current();
    if (l || was !== null) this.host.show(l && letterSketch(l.letter));
    this.draw();
  }
  private draw(): void {
    const l = this.current();
    show(this.sheet, !!l); show(this.openBtn, !l);
    if (!l) return;
    const at = this.letters.indexOf(l);
    setText(this.when, formatTime(l.tick));
    setText(this.order, letterOrder(l.letter));
    setText(this.carrier, `${tr('Carried by', 'Kantaja')}: ${KIND_NAMES[l.kind][0]}`);
    setText(this.to, letterFor(l.letter.unitKinds));
    show(this.stance, !!l.letter.stance);
    if (l.letter.stance) setText(this.stance, `${tr('Stance', 'Käytöstila')}: ${STANCE_UI[l.letter.stance].label}`);
    show(this.goal, !!l.letter.at);
    show(this.pages, this.letters.length > 1); show(this.older, this.letters.length > 1); show(this.newer, this.letters.length > 1);
    setText(this.pages, `${at + 1} / ${this.letters.length}`);
    this.older.disabled = at === 0; this.newer.disabled = at === this.letters.length - 1;
  }
}
