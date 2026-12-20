// Viestikyyhkyjen paikat fortressin ja castlen paneelissa: kukin rakennus näyttää omat kyyhkynsä, ja tyhjän paikan klikkaus kouluttaa uuden.
import { tr } from '../i18n';
import { UNIT_LIMITS } from '../sim/data';
import type { Faction, PigeonView } from '../sim/types';
import { h, setAttr, setText, show } from './dom';
import type { Shortage } from './economy';
import { productPicture } from './icons';

const PLACES = UNIT_LIMITS.pigeon!;
const HELP: Record<PigeonView['state'], () => string> = {
  home: () => tr('Pigeon at home. It carries your next order to distant units.', 'Kyyhky on kotona. Se vie seuraavan käskysi kaukaisille joukoille.'),
  dawn: () => tr('Pigeon is waiting for dawn with an order.', 'Kyyhky odottaa aamua käskyn kanssa.'),
  away: () => tr('Pigeon is out delivering an order.', 'Kyyhky on viemässä käskyä.'),
};

export class PigeonBox {
  private title = h('h3');
  private places: HTMLButtonElement[] = [];
  private more = h('span', { class: 'lisaa' });
  readonly el: HTMLElement;

  constructor(faction: Faction, train: () => void) {
    const row = h('div', { class: 'jono lakka', role: 'group', 'aria-label': tr('Carrier pigeons', 'Viestikyyhkyt') });
    for (let i = 0; i < PLACES; i++) {
      const picture = productPicture('pigeon', faction);
      const el = h('button', { type: 'button', onclick: () => { if (el.dataset.state === 'empty') train(); } },
        h('span', { class: 'nimi' }, ...(picture ? [picture] : [])), h('span', { class: 'kuu', 'aria-hidden': 'true' }, '☾'));
      this.places.push(el);
      row.append(el);
    }
    row.append(this.more);
    this.el = h('div', { class: 'kyyhkyt', hidden: true }, this.title, row);
  }

  /** birds = rakennuksen kyyhkyt tai null, kun siinä ei asu kyyhkyjä. problem = miksi uutta ei voi kouluttaa. */
  update(birds: readonly PigeonView[] | null, problem: Shortage | null): void {
    show(this.el, birds !== null);
    if (!birds) return;
    setText(this.title, `${tr('Pigeons', 'Kyyhkyt')} ${birds.length}/${PLACES}`);
    this.places.forEach((el, i) => {
      const bird = birds[i], state = bird?.state ?? 'empty';
      const help = bird ? HELP[bird.state]()
        : tr('Empty place. Click to train a pigeon.', 'Tyhjä paikka. Klikkaus kouluttaa kyyhkyn.') + (problem ? ` ${problem.text}.` : '');
      setAttr(el, 'data-state', state);
      el.classList.toggle('tyhja', !bird);
      setAttr(el, 'aria-disabled', String(!bird && problem !== null));
      setAttr(el, 'title', help); setAttr(el, 'aria-label', help);
    });
    // Kotinsa menettäneet kyyhkyt voivat muuttaa tänne yli paikkojen määrän.
    show(this.more, birds.length > PLACES);
    setText(this.more, birds.length > PLACES ? `+${birds.length - PLACES}` : '');
  }
}
