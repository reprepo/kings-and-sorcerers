// Tutoriaalin opastuskortti: luku, vaihe, tarkistuslista, vinkki ja lavavalopainikkeet.
import { getLang, tr } from '../i18n';
import type { TutorialState } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { inkBox, inkBoxPath, taperedStroke } from './ink';

/** Tarkistuslistan ruutu ja tehdyn kohdan rasti kynällä vedettynä; joka rivillä hieman eri käsiala. */
function checkMark(done: boolean, i: number): HTMLElement {
  const el = h('span', { class: 'rasti', 'aria-hidden': 'true' });
  const k = (i % 3) * 0.5;
  el.innerHTML = '<svg viewBox="0 0 18 18" width="18" height="18">' +
    `<path transform="translate(2 4)" d="${inkBoxPath(12.5, 12.5, 301 + i)}" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" opacity=".85"/>` +
    (done ? `<path class="vahvistus" d="${taperedStroke([4.2, 9 - k], [6.4, 11], [7.8, 14.2], 2.4)}${taperedStroke([7.4, 14.6], [10.5, 7 + k], [17.2, 1.6 + k], 2.6)}"/>` : '') +
    '</svg>';
  return el;
}

/** Hävisikö pelaaja viimeisessä vaiheessa eli lopputaistelussa. */
export const lostFinale = (state: Pick<TutorialState, 'stepIndex' | 'stepCount'> | null, tone: 'voitto' | 'tappio' | 'kesken'): boolean =>
  state !== null && tone === 'tappio' && state.stepIndex === state.stepCount - 1;

/** Loppuruudun nappi, joka aloittaa hävityn vaiheen uudestaan. Null, jos peliä ei hävitty tai vaihetta ei voi yrittää uudestaan. */
export function retryButton(state: Pick<TutorialState, 'stepIndex' | 'stepCount' | 'canRetry'> | null, tone: 'voitto' | 'tappio' | 'kesken', onretry: (stepIndex: number) => void): HTMLButtonElement | null {
  if (!state?.canRetry || tone !== 'tappio') return null;
  const label = lostFinale(state, tone) ? tr('Retry the final battle', 'Yritä lopputaistelua uudestaan') : tr('Retry the attack', 'Yritä hyökkäystä uudestaan');
  return button(label, () => onretry(state.stepIndex), { cls: 'paanappi' });
}

/** Kortin teksti: näppäin samalla tavalla kuin napissa ("Liiku [M]" näkyy muodossa "Liiku (m)"), ja "Väärennä kartta -nappi" ei katkea
 *  yhdysviivan jälkeen (sananliitin U+2060), jottei viiva jää yksin rivin loppuun. */
const cardText = (text: string): string => text
  .replace(/\[([A-Z])\]/g, (_, key: string) => `(${key.toLowerCase()})`)
  .replace(/(?<=\s)-(?=\p{L})/gu, '-\u2060');

export interface TutorialUiActions {
  focusSpot(): void;
  dismissSlowMo(): void;
  continueStep(): void;
  skipStep(): void;
}

const WIDE = 576;  // kahden palstan kortin leveys
const GAP = 200;   // kortin ja joukkopaneelin väliin jää näkyviin kohta, josta vaihe kertoo

export class TutorialPanel {
  readonly el: HTMLElement;
  private chapter = h('span', { class: 'tutoriaali-luku' });
  private counter = h('span', { class: 'tutoriaali-nro' }, h('span'));
  private slowBadge = h('span', { class: 'tutoriaali-hidastus', hidden: true }, h('span'));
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
  private content = h('div', { class: 'tutoriaali-sisus' });
  private pageAt = h('span', { 'aria-live': 'polite' });
  private pageNav: HTMLElement;
  private page = 0;
  private pageStep = '';
  private watching = false;

  constructor(private act: TutorialUiActions) {
    this.focusBtn = button('', () => this.act.focusSpot(), { cls: 'tutoriaali-nappi' });
    this.resumeBtn = button('', () => this.act.dismissSlowMo(), { cls: 'tutoriaali-nappi' });
    this.continueBtn = button('', () => this.act.continueStep(), { cls: 'tutoriaali-nappi paanappi' });
    this.skipBtn = button('', () => this.act.skipStep(), { cls: 'tutoriaali-ohita' });
    show(this.resumeBtn, false);
    show(this.continueBtn, false);

    this.pageNav = h('div', { class: 'tutoriaali-selaus', role: 'group', hidden: true },
      button('‹', () => { this.page--; this.fit(); }), this.pageAt, button('›', () => { this.page++; this.fit(); }));
    this.content.append(this.body, this.checklist, this.tip);

    this.el = h('section', { class: 'pergamentti revittu tutoriaali', 'aria-live': 'polite' },
      h('header', { class: 'tutoriaali-yla' },
        h('div', { class: 'tutoriaali-meta' }, this.chapter, this.counter),
        this.slowBadge,
      ),
      h('i', { class: 'palkki tutoriaali-palkki' }, this.barFill),
      h('div', { class: 'tutoriaali-otsikko' }, this.title, this.pageNav),
      this.content,
      h('footer', { class: 'tutoriaali-ala' },
        this.focusBtn,
        this.resumeBtn,
        this.continueBtn,
        this.skipBtn,
      ),
    );
    inkBox(this.counter, 311);
    inkBox(this.slowBadge, 312);
    inkBox(this.el, 313).lastElementChild!.classList.add('valokehys'); // näkyy, kun lavavalo on päällä
    this.applyStaticTexts();
  }

  private applyStaticTexts(): void {
    setAttr(this.el, 'aria-label', tr('Tutorial', 'Tutoriaali'));
    setText(this.slowBadge.firstElementChild!, tr('Spotlight · Slow motion', 'Lavavalo · Hidastus'));
    setText(this.focusBtn.firstElementChild!, tr('Show spot', 'Näytä kohta'));
    setAttr(this.focusBtn, 'title', tr('Center camera and shine the spotlight on the objective.', 'Keskitä kamera ja näytä kohde lavavalolla.'));
    setText(this.resumeBtn.firstElementChild!, tr('Resume speed', 'Normaalinopeus'));
    setText(this.continueBtn.firstElementChild!, tr('Continue', 'Jatka'));
    setText(this.skipBtn.firstElementChild!, tr('Skip step', 'Ohita vaihe'));
    setAttr(this.pageNav, 'aria-label', tr('Pages', 'Sivut'));
    setAttr(this.pageNav.firstElementChild!, 'title', tr('Previous page', 'Edellinen sivu'));
    setAttr(this.pageNav.lastElementChild!, 'title', tr('Next page', 'Seuraava sivu'));
    setAttr(this.skipBtn, 'title', tr('Skip ahead to the next tutorial step.', 'Siirry suoraan seuraavaan tutoriaalivaiheeseen.'));
  }

  /** Koko sisältö näkyviin vierittämättä: kapea kortti, sitten kaksi palstaa ja viimeisenä sivut. */
  private fit(): void {
    if (!this.el.isConnected) return;
    const corner = this.el.closest('.hud')?.querySelector(':scope > .kulma') ?? null;
    if (!this.watching) { // ikkunan tai joukkopaneelin koko vaihtuu
      this.watching = true;
      const watch = new ResizeObserver(() => { if (this.el.isConnected) this.fit(); else { watch.disconnect(); this.watching = false; } });
      watch.observe(document.documentElement);
      if (corner) watch.observe(corner);
    }
    const parts = [this.body, ...this.checklist.children, this.tip] as HTMLElement[];
    const over = (): boolean => this.content.scrollHeight > this.content.clientHeight || this.content.scrollWidth > this.content.clientWidth + 1;
    const wide = (on: boolean): void => { this.el.classList.toggle('levea', on); };
    this.el.style.setProperty('--levea', `${WIDE}px`);
    for (const p of [...parts, this.checklist]) p.classList.remove('muulla-sivulla');
    this.pageNav.hidden = true;
    wide(false);
    if (!over()) return;
    if (innerWidth - WIDE - GAP - 12 >= (corner?.getBoundingClientRect().right ?? 0)) {
      wide(true);
      if (!over()) return;
      wide(false);
    }
    // Sivuille täytetään kohtia järjestyksessä niin monta kuin mahtuu.
    this.pageNav.hidden = false;
    const shown = parts.filter((p) => !p.hidden), pages: HTMLElement[][] = [[]];
    const only = (list: readonly HTMLElement[]): void => {
      for (const p of shown) p.classList.toggle('muulla-sivulla', !list.includes(p));
      this.checklist.classList.toggle('muulla-sivulla', !list.some((p) => p.parentElement === this.checklist));
    };
    for (const p of shown) {
      const now = pages.at(-1)!;
      only([...now, p]);
      if (now.length && over()) pages.push([p]); else now.push(p);
    }
    this.page = Math.max(0, Math.min(pages.length - 1, this.page));
    only(pages[this.page]!);
    setText(this.pageAt, `${this.page + 1} / ${pages.length}`);
    setAttr(this.pageNav.firstElementChild!, 'aria-disabled', String(this.page === 0));
    setAttr(this.pageNav.lastElementChild!, 'aria-disabled', String(this.page === pages.length - 1));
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
      fi ? state.titleFi : state.titleEn,
      fi ? state.bodyFi : state.bodyEn, // ohje voi vaihtua kesken vaiheen, vaikka tehtävälista ei muutu
      (fi ? state.tipFi : state.tipEn) ?? '',
      state.checklist.map((c) => `${c.id}:${c.done ? 1 : 0}:${fi ? c.labelFi : c.labelEn}`).join('|'),
    ].join('#');
    if (key === this.lastKey) { if (!this.watching) this.fit(); return; }
    this.lastKey = key;

    const chTitle = fi ? state.chapterTitleFi : state.chapterTitleEn;
    setText(this.chapter, fi
      ? `Luku ${state.chapterIndex + 1}/${state.chapterCount} · ${chTitle}`
      : `Chapter ${state.chapterIndex + 1}/${state.chapterCount} · ${chTitle}`);
    setText(this.counter.firstElementChild!, `${state.stepIndex + 1} / ${state.stepCount}`);
    const pct = Math.round(((state.stepIndex + 1) / state.stepCount) * 100);
    setAttr(this.barFill, 'style', `width:${pct}%`);

    show(this.slowBadge, slowMoActive);
    this.el.classList.toggle('lavavalo', slowMoActive);
    setText(this.title, fi ? state.titleFi : state.titleEn);
    const body = cardText(fi ? state.bodyFi : state.bodyEn);
    setText(this.body, body);
    const step = `${fi}${state.stepId}`;
    if (step !== this.pageStep) { this.pageStep = step; this.page = 0; this.content.scrollTop = 0; } // uusi vaihe alkaa tekstin alusta

    this.checklist.replaceChildren(...state.checklist.map((item, i) => h(
      'li',
      { class: item.done ? 'valmis' : '' },
      checkMark(item.done, i),
      // Vapaaehtoisen merkintä on yliviivattavan tekstin ulkopuolella, joten se pysyy luettavana myös tehtynä.
      h('span', {}, h('span', { class: 'kohta' }, cardText(fi ? item.labelFi : item.labelEn)),
        ...(item.optional ? [' ', inkBox(h('span', { class: 'vapaaehtoinen' }, tr('optional', 'vapaaehtoinen')), 321)] : [])),
    )));

    const tipText = fi ? state.tipFi : state.tipEn;
    show(this.tip, !!tipText);
    if (tipText) setText(this.tip, cardText(tipText));

    show(this.focusBtn, state.spotlight !== null);
    show(this.resumeBtn, slowMoActive && !state.canContinue);
    show(this.continueBtn, state.canContinue);
    show(this.skipBtn, state.stepIndex < state.stepCount - 1);
    this.fit();
  }
}
