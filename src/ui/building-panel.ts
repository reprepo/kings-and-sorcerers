// Valitun rakennuksen paneeli: kunto, rakentaminen, koulutus ja jono.
import { BUILDINGS, QUEUE_MAX, TRAINING, type TrainableKind } from '../sim/data';
import type { BuildingView, Resources, UnitKind } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { trainProblem } from './economy';
import { price, setProblem } from './icons';
import { BUILDING_NAMES, cap, KIND_NAMES, percent } from './names';

export interface BuildingActions {
  train(buildingId: number, kind: TrainableKind): void;
  cancelTrain(buildingId: number, index: number): void;
}

const TRAIN_HELP: Record<TrainableKind, string> = {
  worker: 'Hakee kultaa ja puuta ja rakentaa. Ei taistele.',
  swordsman: 'Taistelee läheltä. Kestää paljon.',
  archer: 'Ampuu kaukaa. Kestää vähän.',
  scout: 'Nopea ratsastaja, joka piirtää karttaa. Ei taistele.',
};
const NOTES = {
  main: 'Tuo 10 ruokaa. Työläiset tuovat kullan ja puun tänne.',
  farm: 'Tuo 8 ruokaa. Yksi maatila riittää neljälle sotilaalle.',
  barracks: '',
};

export class BuildingPanel {
  readonly el: HTMLElement;
  private id = -1;
  private title = h('h2');
  private hp = h('span', { class: 'kunto' });
  private hpBar = h('b');
  private site = h('div', { class: 'tyomaa' });
  private siteText = h('p', { class: 'tila' });
  private siteHelp = h('p', { class: 'selitys' });
  private siteBar = h('b');
  private training = h('div', { class: 'koulutus' });
  private options = new Map<TrainableKind, { el: HTMLButtonElement; note: HTMLElement }>();
  private queueTitle = h('h3');
  private slots: { el: HTMLButtonElement; name: HTMLElement; bar: HTMLElement }[] = [];
  private note = h('p', { class: 'selitys' });

  constructor(act: BuildingActions) {
    const row = h('div', { class: 'ostot' });
    for (const kind of [...new Set(Object.values(BUILDINGS).flatMap((b) => b.trains))]) {
      const t = TRAINING[kind], note = h('small');
      const el = button(cap(KIND_NAMES[kind][0]), () => act.train(this.id, kind), { cls: 'osto', help: `${TRAIN_HELP[kind]} Valmistuu ${t.seconds} sekunnissa.` });
      el.append(price({ ...t.cost, food: t.food }), note);
      this.options.set(kind, { el, note });
      row.append(el);
    }
    const queue = h('div', { class: 'jono', role: 'group', 'aria-label': 'Koulutusjono' });
    for (let i = 0; i < QUEUE_MAX; i++) {
      const bar = h('b');
      const el = button('', () => act.cancelTrain(this.id, i), {});
      el.append(h('i', {}, bar));
      this.slots.push({ el, name: el.firstElementChild as HTMLElement, bar });
      queue.append(el);
    }
    this.training.append(h('h3', {}, 'Kouluta'), row, this.queueTitle, queue);
    this.site.append(this.siteText, h('i', { class: 'palkki' }, this.siteBar), this.siteHelp);
    this.el = h('section', { class: 'pergamentti paneeli rakennus', 'aria-label': 'Valittu rakennus', hidden: true },
      h('header', {}, this.title, h('i', { class: 'palkki vihrea' }, this.hpBar), this.hp),
      this.site, this.training, this.note);
  }

  update(b: BuildingView | null, r: Resources): void {
    show(this.el, b !== null);
    if (!b) return;
    this.id = b.id;
    setText(this.title, BUILDING_NAMES[b.kind]);
    setText(this.hp, `${Math.min(b.maxHp, Math.ceil(b.hp))} / ${b.maxHp}`);
    setAttr(this.hpBar, 'style', `width:${percent(b.hp, b.maxHp)}%`);
    this.el.classList.toggle('heikko', b.hp / b.maxHp <= 0.35);

    const ready = b.progress >= 1;
    show(this.site, !ready);
    const part = Math.floor(b.progress * 100);
    setText(this.siteText, `Rakennettu ${part} %. ` + (b.builders ? `${b.builders} ${b.builders === 1 ? 'rakentaja' : 'rakentajaa'} työssä.` : 'Kukaan ei rakenna nyt.'));
    setAttr(this.siteBar, 'style', `width:${part}%`);
    show(this.siteHelp, !b.builders);
    setText(this.siteHelp, 'Valitse työläinen tai kuningas ja paina Auta rakentamaan. Voit myös klikata työmaata hiiren oikealla.');

    const trains = BUILDINGS[b.kind].trains;
    show(this.training, ready && trains.length > 0);
    show(this.note, ready && NOTES[b.kind] !== '');
    setText(this.note, NOTES[b.kind]);
    for (const [kind, o] of this.options) {
      show(o.el, trains.includes(kind));
      setProblem(o.el, o.note, trainProblem(r, b, kind));
    }
    setText(this.queueTitle, b.queue.length ? 'Jono. Klikkaus peruu ja palauttaa hinnan.' : 'Jono on tyhjä');
    this.slots.forEach((s, i) => {
      const q = b.queue[i];
      // Ei disabled-tilaa, katso panel.ts.
      setAttr(s.el, 'aria-disabled', String(!q));
      s.el.classList.toggle('tyhja', !q);
      setText(s.name, q ? cap(name(q.kind)) : '');
      setAttr(s.el, 'title', q ? `Peru ${name(q.kind)}. Hinta palautetaan.` : '');
      show(s.bar.parentElement!, !!q && i === 0);
      setAttr(s.bar, 'style', `width:${q ? Math.round(q.progress * 100) : 0}%`);
    });
  }
}
const name = (k: UnitKind): string => KIND_NAMES[k][0];
