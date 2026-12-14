// Tutoriaalin opastuskortti: luku, vaihe, tarkistuslista, vinkki ja lavavalopainikkeet.
import { getLang, tr } from '../i18n';
import type { TutorialState } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';

export interface TutorialUiActions {
  focusSpot(): void;
  dismissSlowMo(): void;
  continueStep(): void;
  skipStep(): void;
}

export class TutorialPanel {
  readonly el: HTMLElement;
  private chapter = h('span', { class: 'tutoriaali-luku' });
  private counter = h('span', { class: 'tutoriaali-nro' });
  private slowBadge = h('span', { class: 'tutoriaali-hidastus', hidden: true });
  private barFill = h('b');
  private title = h('h2');
  private body = h('p', { class: 'tutoriaali-teksti' });
  private checklist = h('ul', { class: 'tutoriaali-lista' });
  private tip = h('p', { class: 'tutoriaali-vinkki', hidden: true });
  private focusBtn: HTMLButtonElement;
  private resumeBtn: HTMLButtonElement;
  private continueBtn: HTMLButtonElement;
  private skipBtn: HTMLButtonElement;
  private lastState: TutorialState | null = null;
  private lastSlow = false;
  private lastKey = '';

  constructor(private act: TutorialUiActions) {
    this.focusBtn = button('', () => this.act.focusSpot(), { cls: 'tutoriaali-nappi' });
    this.resumeBtn = button('', () => this.act.dismissSlowMo(), { cls: 'tutoriaali-nappi' });
    this.continueBtn = button('', () => this.act.continueStep(), { cls: 'tutoriaali-nappi paanappi' });
    this.skipBtn = button('', () => this.act.skipStep(), { cls: 'tutoriaali-ohita' });
    show(this.resumeBtn, false);
    show(this.continueBtn, false);

    this.el = h('section', { class: 'pergamentti tutoriaali', 'aria-live': 'polite' },
      h('header', { class: 'tutoriaali-yla' },
        h('div', { class: 'tutoriaali-meta' }, this.chapter, this.counter),
        this.slowBadge,
      ),
      h('i', { class: 'palkki tutoriaali-palkki' }, this.barFill),
      this.title,
      this.body,
      this.checklist,
      this.tip,
      h('footer', { class: 'tutoriaali-ala' },
        this.focusBtn,
        this.resumeBtn,
        this.continueBtn,
        this.skipBtn,
      ),
    );
    this.applyStaticTexts();
  }

  private applyStaticTexts(): void {
    setAttr(this.el, 'aria-label', tr('Tutorial', 'Tutoriaali'));
    setText(this.slowBadge, tr('Spotlight · Slow motion', 'Lavavalo · Hidastus'));
    setText(this.focusBtn.firstElementChild!, tr('Show spot', 'Näytä kohta'));
    setAttr(this.focusBtn, 'title', tr('Center camera and shine the spotlight on the objective.', 'Keskitä kamera ja näytä kohde lavavalolla.'));
    setText(this.resumeBtn.firstElementChild!, tr('Resume speed', 'Normaalinopeus'));
    setText(this.continueBtn.firstElementChild!, tr('Continue', 'Jatka'));
    setText(this.skipBtn.firstElementChild!, tr('Skip step', 'Ohita vaihe'));
    setAttr(this.skipBtn, 'title', tr('Skip ahead to the next tutorial step.', 'Siirry suoraan seuraavaan tutoriaalivaiheeseen.'));
  }

  retranslate(): void {
    this.applyStaticTexts();
    this.lastKey = '';
    if (this.lastState) this.update(this.lastState, this.lastSlow);
  }

  update(state: TutorialState, slowMoActive: boolean): void {
    this.lastState = state;
    this.lastSlow = slowMoActive;
    const fi = getLang() === 'fi';
    const key = [
      fi ? 'fi' : 'en',
      state.stepIndex,
      state.spotlight?.key ?? '',
      state.canContinue ? 1 : 0,
      slowMoActive ? 1 : 0,
      state.checklist.map((c) => `${c.id}:${c.done ? 1 : 0}:${fi ? c.labelFi : c.labelEn}`).join('|'),
    ].join('#');
    if (key === this.lastKey) return;
    this.lastKey = key;

    const chTitle = fi ? state.chapterTitleFi : state.chapterTitleEn;
    setText(this.chapter, fi
      ? `Luku ${state.chapterIndex + 1}/${state.chapterCount} · ${chTitle}`
      : `Chapter ${state.chapterIndex + 1}/${state.chapterCount} · ${chTitle}`);
    setText(this.counter, `${state.stepIndex + 1} / ${state.stepCount}`);
    const pct = Math.round(((state.stepIndex + 1) / state.stepCount) * 100);
    setAttr(this.barFill, 'style', `width:${pct}%`);

    show(this.slowBadge, slowMoActive);
    this.el.classList.toggle('lavavalo', slowMoActive);
    setText(this.title, fi ? state.titleFi : state.titleEn);
    setText(this.body, fi ? state.bodyFi : state.bodyEn);

    this.checklist.replaceChildren(...state.checklist.map((item) => h(
      'li',
      { class: item.done ? 'valmis' : '' },
      h('span', { class: 'rasti', 'aria-hidden': 'true' }, item.done ? '✓' : '○'),
      h('span', {}, fi ? item.labelFi : item.labelEn),
    )));

    const tipText = fi ? state.tipFi : state.tipEn;
    show(this.tip, !!tipText);
    if (tipText) setText(this.tip, tipText);

    show(this.focusBtn, state.spotlight !== null);
    show(this.resumeBtn, slowMoActive && !state.canContinue);
    show(this.continueBtn, state.canContinue);
    show(this.skipBtn, state.stepIndex < state.stepCount - 1);
  }
}
