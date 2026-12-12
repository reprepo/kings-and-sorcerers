// Valittujen joukkojen paneeli vasemmassa alakulmassa.
import type { OwnView, Stance, Strength, UnitKind, UnitState } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { STANCES, summarize, type Intent, type Requested } from './logic';

const KIND_NAMES: Record<UnitKind, [one: string, many: string]> = {
  commander: ['pääkomentaja', 'pääkomentajaa'],
  swordsman: ['miekkamies', 'miekkamiestä'],
  archer: ['jousimies', 'jousimiestä'],
  scout: ['scout', 'scoutia'],
  messenger: ['lähetti', 'lähettiä'],
};
const STATE_NAMES: Record<UnitState, string> = {
  idle: 'paikallaan', moving: 'liikkuu', fighting: 'taistelee', blocked: 'este edessä, odottaa käskyä',
};
const STANCE_UI: Record<Stance, { label: string; key: string; help: string }> = {
  fireAtWill: { label: 'Fire at will', key: 'V', help: 'Hyökkää jokaisen lähelle tulevan vihollisen kimppuun ja auttaa lähellä olevia omia.' },
  whenAttacked: { label: 'Attack when attacked', key: 'B', help: 'Lyö takaisin vain sitä, joka löi.' },
  dontAttack: { label: 'Don\'t attack', key: 'N', help: 'Ei taistele.' },
};
export const STRENGTH_UI: Record<Strength, { label: string; key: string; help: string }> = {
  1: { label: 'Normaali', key: 'Z', help: 'Käytöstila ja fight pysäyttävät matkalla.' },
  2: { label: 'Voimakas', key: 'X', help: 'Vain fight pysäyttää matkalla, käytöstila ei.' },
  3: { label: 'Ehdoton', key: 'C', help: 'Ei pysähdy matkalla taistelemaan mistään syystä.' },
};
const STRENGTHS: readonly Strength[] = [1, 2, 3];
const KINDS: readonly UnitKind[] = ['commander', 'swordsman', 'archer', 'scout'];

export type Aim = null | 'move' | 'attack' | 'fight';

export interface PanelActions {
  order(intent: Intent): void;
  aim(mode: 'move' | 'attack' | 'fight'): void;
  strength(s: Strength): void;
  toggleFight(): void;
  onlyKind(kind: UnitKind): void;
  commander(): void;
  soldiers(): void;
  idleScout(): void;
}

export class Panel {
  readonly el: HTMLElement;
  private box: HTMLElement;
  private title = h('h2');
  private rows = new Map<UnitKind, { row: HTMLElement; name: HTMLElement; cells: HTMLElement; hp: HTMLElement }>();
  private live = h('span', { class: 'merkki yhteys' });
  private known = h('span', { class: 'merkki vanha', title: 'Joukko on kaukana. Näet vain paikan ja kunnon, jotka viimeksi tiedettiin.' });
  private missing = h('span', { class: 'merkki kateissa', title: 'Lähetti ei löytänyt joukkoa.' });
  private state = h('p', { class: 'tila' });
  private awaiting = h('p', { class: 'matkalla' });
  private combat = h('div', { class: 'taistelu' });
  private stance = new Map<Stance, { el: HTMLButtonElement; note: HTMLElement }>();
  private fight: HTMLButtonElement;
  private fightState = h('span', { class: 'arvo' });
  private strength = new Map<Strength, HTMLButtonElement>();
  private strengthHelp = h('p', { class: 'selitys' });
  private aims: Record<'move' | 'attack' | 'fight', HTMLButtonElement>;
  private queryBtn: HTMLButtonElement;
  private note = h('p', { class: 'selitys' });
  private scoutBtn: HTMLButtonElement;

  constructor(act: PanelActions) {
    this.aims = {
      move: button('Liiku', () => act.aim('move'), { key: 'M', help: 'Klikkaa sitten kartalta määränpää. Oikea klikkaus kartalle tekee saman suoraan.' }),
      attack: button('Hyökkää alueelle', () => act.aim('attack'), { key: 'A', help: 'Klikkaa sitten kartalta alue. Joukko hyökkää siellä kaikkien kimppuun.' }),
      fight: button('Fight', () => act.aim('fight'), { key: 'F', help: 'Klikkaa sitten kartalta määränpää. Joukko liikkuu sinne, ja sen fight-tila menee päälle.' }),
    };
    const stop = button('Seis', () => act.order({ type: 'stop' }), { key: 'S', help: 'Joukko pysähtyy.' });
    this.queryBtn = button('Kysy tilanne', () => act.order({ type: 'query' }), { key: 'Q' });
    const commands = h('div', { class: 'kaskyt', role: 'group', 'aria-label': 'Käskyt' }, 
      h('div', {}, ...Object.values(this.aims)), h('div', {}, stop, this.queryBtn));

    const kinds = h('div', { class: 'lajit' });
    for (const k of KINDS) {
      const name = button('', () => act.onlyKind(k), { cls: 'laji', help: 'Valitse vain nämä.' });
      const cells = h('span', { class: 'solut', 'aria-hidden': 'true' });
      const hp = h('span', { class: 'kunto' });
      const row = h('div', { class: 'lajirivi' }, name, cells, hp);
      this.rows.set(k, { row, name: name.firstElementChild as HTMLElement, cells, hp });
      kinds.append(row);
    }

    const stances = h('div', { class: 'ryhma', role: 'group', 'aria-label': 'Käytöstila' });
    for (const s of STANCES) {
      const note = h('small');
      const el = button(STANCE_UI[s].label, () => act.order({ type: 'stance', stance: s }), { ...STANCE_UI[s], cls: 'valinta' });
      el.append(note);
      this.stance.set(s, { el, note });
      stances.append(el);
    }
    this.fight = button('Fight-tila', () => act.toggleFight(), {
      key: 'G', cls: 'valinta fight', help: 'Kun fight-tila on päällä, joukko pysähtyy taistelemaan aina, käytöstilasta riippumatta.',
    });
    this.fight.append(this.fightState);

    const strengths = h('div', { class: 'ryhma', role: 'group', 'aria-label': 'Seuraavan käskyn voimakkuus' });
    for (const s of STRENGTHS) {
      const el = button(STRENGTH_UI[s].label, () => act.strength(s), { ...STRENGTH_UI[s], cls: 'valinta' });
      this.strength.set(s, el);
      strengths.append(el);
    }
    this.combat.append(
      h('div', { class: 'otsikkorivi' }, h('h3', {}, 'Käytöstila'), this.fight), stances,
      h('h3', {}, 'Seuraavan käskyn voimakkuus'), strengths, this.strengthHelp,
    );

    this.box = h('section', { class: 'pergamentti paneeli', 'aria-label': 'Valitut joukot', hidden: true },
      h('header', {}, this.title, h('span', { class: 'yhteydet' }, this.live, this.known, this.missing)),
      commands, kinds, this.state, this.awaiting, this.combat, this.note,
    );

    // Pikavalinnat pysyvät nurkassa paikallaan, vaikka paneelin korkeus vaihtuu.
    this.scoutBtn = button('Vapaa scout', () => act.idleScout(), { key: 'E', help: 'Valitsee vuorotellen scoutit, joilla ei ole tehtävää.' });
    this.el = h('div', { class: 'kulma' }, this.box,
      h('div', { class: 'pergamentti pikavalinnat', role: 'group', 'aria-label': 'Valitse joukot' },
        button('Pääkomentaja', () => act.commander(), { key: 'W', help: 'Valitsee pääkomentajan. Toinen klikkaus näyttää hänet kartalla.' }),
        button('Kaikki sotilaat', () => act.soldiers(), { help: 'Valitsee kaikki miekkamiehet ja jousimiehet, myös kaukaiset.' }),
        this.scoutBtn));
  }

  update(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>, strength: Strength, aim: Aim, scoutFree: boolean): void {
    // Ei disabled-tilaa: sellainen nappi nielisi hiiren noston, jos valintalaatikko päättyy sen päälle.
    setAttr(this.scoutBtn, 'aria-disabled', String(!scoutFree));
    show(this.box, units.length > 0);
    if (!units.length) return;
    const s = summarize(units, requested);

    setText(this.title, s.total === 1 ? cap(KIND_NAMES[units[0]!.kind][0]) : `${s.total} valittuna`);
    for (const [kind, r] of this.rows) {
      const k = s.kinds.find((x) => x.kind === kind);
      show(r.row, !!k);
      if (!k) continue;
      const n = k.units.length;
      setText(r.name, `${n} ${KIND_NAMES[kind][n === 1 ? 0 : 1]}`);
      const hp = k.units.reduce((a, u) => a + u.hp, 0), max = k.units.reduce((a, u) => a + u.maxHp, 0);
      setText(r.hp, n === 1 ? `${Math.ceil(hp)} / ${max}` : `${percent(hp, max)} %`);
      while (r.cells.childElementCount > n) r.cells.lastElementChild!.remove();
      while (r.cells.childElementCount < n) r.cells.append(h('i', {}, h('b')));
      k.units.forEach((u, i) => {
        const cell = r.cells.children[i] as HTMLElement;
        const part = percent(u.hp, u.maxHp);
        setAttr(cell, 'class', `${u.live ? '' : 'vanha'} ${part <= 35 ? 'heikko' : ''}`.trim());
        setAttr(cell.firstElementChild!, 'style', n === 1 ? `width:${part}%` : `height:${part}%`);
      });
      r.cells.classList.toggle('yksi', n === 1);
    }

    const only = (n: number): string => (n === s.total ? '' : ` ${n}`);
    show(this.live, s.live > 0); setText(this.live, `Yhteydessä${only(s.live)}`);
    show(this.known, s.known > 0); setText(this.known, `Viimeisin tieto${only(s.known)}`);
    show(this.missing, s.missing > 0); setText(this.missing, `Kateissa${only(s.missing)}`);
    setText(this.state, 'Tila: ' + s.states.map((x) => (x.count === s.total ? '' : `${x.count} `) + STATE_NAMES[x.state]).join(', '));
    this.awaiting.classList.toggle('tyhja', s.awaiting === 0); // rivi varaa tilansa aina, jotta napit eivät hypi
    setText(this.awaiting, s.awaiting === s.total
      ? 'Käsky matkalla, ei vielä vahvistettu'
      : `Käsky matkalla ${s.awaiting} joukolle`);

    show(this.combat, s.armed > 0);
    const boss = units.every((u) => u.kind === 'commander');
    show(this.note, s.armed === 0 || boss);
    setText(this.note, boss ? 'Käskyt lähtevät sieltä, missä hän on. Jos hän kuolee, häviät.'
      : 'Scout ei taistele. Reitin lopuksi se palaa tukikohtaan ja tuo piirroksensa.');
    for (const [k, b] of Object.entries(this.aims)) {
      show(b, k === 'move' || s.armed > 0);
      setAttr(b, 'aria-pressed', String(aim === k));
    }
    const inTouch = units.every((u) => u.live);
    setAttr(this.queryBtn, 'aria-disabled', String(inTouch));
    setAttr(this.queryBtn, 'title', inTouch
      ? 'Joukot ovat yhteydessä, joten tiedot ovat jo ajan tasalla.'
      : 'Lähetti käy kaukaisten joukkojen luona ja kertoo palattuaan niiden paikan ja kunnon. Pikanäppäin Q.');
    if (!s.armed) return;

    for (const [st, b] of this.stance) {
      const v = s.stance[st];
      setAttr(b.el, 'aria-pressed', v.tally === 'all' ? 'true' : v.tally === 'some' ? 'mixed' : 'false');
      b.el.classList.toggle('tulossa', v.onWay > 0);
      const parts = [];
      if (v.tally === 'some') parts.push(`${v.count} / ${s.armed}`);
      if (v.onWay) parts.push('matkalla');
      setText(b.note, parts.join(', '));
    }
    const f = s.fight;
    setAttr(this.fight, 'aria-pressed', f.tally === 'all' ? 'true' : f.tally === 'some' ? 'mixed' : 'false');
    this.fight.classList.toggle('tulossa', f.onWayOn + f.onWayOff > 0);
    setText(this.fightState,
      (f.tally === 'all' ? 'päällä' : f.tally === 'some' ? `päällä ${f.count} / ${s.armed}` : 'pois')
      + (f.onWayOn ? ', päälle matkalla' : '') + (f.onWayOff ? ', pois matkalla' : ''));

    for (const [st, el] of this.strength) {
      setAttr(el, 'aria-pressed', String(st === strength));
      setAttr(el, 'data-voima', String(st));
    }
    setText(this.strengthHelp, STRENGTH_UI[strength].help);
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const percent = (a: number, b: number): number => (b > 0 ? Math.max(a > 0 ? 1 : 0, Math.round((100 * a) / b)) : 0);
