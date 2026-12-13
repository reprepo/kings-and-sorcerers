// Valitun kultakaivoksen paneeli: jäljellä oleva kulta, työläiset (enintään 5) ja tiedon tuoreus.
import type { MineView } from '../sim/types';
import { h, setAttr, setText, show } from './dom';
import { percent } from './names';

const fmtGold = (n: number): string => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

export class MinePanel {
  readonly el: HTMLElement;
  private title = h('h2');
  private badge = h('span', { class: 'merkki' });
  private goldText = h('span', { class: 'arvo' });
  private goldBar = h('b');
  private workerText = h('span', { class: 'arvo' });
  private slots = h('span', { class: 'kaivos-paikat', 'aria-hidden': 'true' });
  private note = h('p', { class: 'selitys' });

  constructor() {
    this.el = h('section', { class: 'pergamentti paneeli kaivos', 'aria-label': 'Valittu kultakaivos', hidden: true },
      h('header', {}, this.title, this.badge),
      h('div', { class: 'kaivos-rivi' }, h('span', {}, 'Kultaa jäljellä'), this.goldText),
      h('i', { class: 'palkki kulta' }, this.goldBar),
      h('div', { class: 'kaivos-rivi' }, h('span', {}, 'Työläisiä'), this.slots, this.workerText),
      this.note,
    );
  }

  update(m: MineView | null): void {
    show(this.el, m !== null);
    if (!m) return;
    const empty = m.gold <= 0, full = !empty && m.workers >= m.maxWorkers;
    const big = Boolean(m.big || (m.size ?? 2) >= 3);
    setText(this.title, empty ? (big ? 'Tyhjä iso kultakaivos' : 'Tyhjä kultakaivos') : (big ? 'Iso kultakaivos' : 'Kultakaivos'));
    setAttr(this.badge, 'class', `merkki ${m.live ? 'yhteys' : 'vanha'}`);
    setText(this.badge, m.live ? 'Näkyvissä' : 'Viimeisin tieto');
    setAttr(this.badge, 'title', m.live ? 'Kaivos on valossa: tiedot näkyvät reaaliajassa.' : 'Kaivos ei ole nyt näkyvissä: tiedot ovat viimeisimmästä havainnosta.');

    setText(this.goldText, `${fmtGold(m.gold)} / ${fmtGold(m.maxGold)}`);
    setAttr(this.goldBar, 'style', `width:${percent(m.gold, m.maxGold)}%`);
    this.el.classList.toggle('heikko', m.gold / m.maxGold <= 0.2);
    this.el.classList.toggle('taynna', full);

    setText(this.workerText, empty ? '0 / ' + m.maxWorkers : `${m.workers} / ${m.maxWorkers}${full ? ' (täynnä)' : ''}`);
    while (this.slots.childElementCount > m.maxWorkers) this.slots.lastElementChild!.remove();
    while (this.slots.childElementCount < m.maxWorkers) this.slots.append(h('i'));
    for (let i = 0; i < m.maxWorkers; i++) {
      const pip = this.slots.children[i] as HTMLElement;
      pip.classList.toggle('varattu', !empty && i < m.workers);
    }

    const note = empty
      ? 'Kaivos on ehtynyt eikä siitä saa enää kultaa. Laajenna uudelle kultakaivokselle.'
      : !m.live
        ? 'Kaivos ei ole nyt näkyvissä. Tiedot päivittyvät, kun joukkosi tai scout näkee sen.'
        : full
          ? `Kaivoksessa on jo enimmäismäärä työläisiä (${m.maxWorkers}). Lähetä lisätyöläiset toiselle kaivokselle.`
          : `Yhdessä kultakaivoksessa voi työskennellä enintään ${m.maxWorkers} työläistä samaan aikaan.`;
    setText(this.note, note);
  }
}
