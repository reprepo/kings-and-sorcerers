// Paneelin huijausosat: mana ja loitsut, hallitut yksiköt ja valejoukkojen ulkoasu.
import { getLang, tr } from '../i18n';
import { FORGE, MANA, SPELLS } from '../sim/data';
import type { Faction, OwnView, SpellKind, TutorialPermissions, UnitKind, Vec } from '../sim/types';
import { addBarIndicator, button, h, setAttr, setButtonLabel, setText, show, SteadyText } from './dom';
import { COMBAT_KEYS, withKey } from './hotkeys';
import { magicPicture, unitPicture } from './icons';
import { canForge, commonLooks, decoyLooks, FORGE_LABEL, secondsLeft, SPELL_HELP, SPELL_KEYS, SPELL_ORDER, spellPrice, thrallHelp } from './magic';
import { cap, KIND_NAMES, SPELL_NAMES } from './names';
import { Palette } from './palette';

export interface MagicActions {
  cast(spell: SpellKind): void;
  release(): void;
  forge(): void;
  looks(kind: UnitKind): void;
}
export interface MagicState { units: readonly OwnView[]; own: readonly OwnView[]; tick: number; casting: SpellKind | null; tutorial?: TutorialPermissions | null }

const MANA_BARS = 4; // enintään näin monen sorcererin mana mahtuu riville

class SpellBox {
  readonly el: HTMLElement;
  private bars = h('div', { class: 'manat' });
  private buttons = new Map<SpellKind, { el: HTMLButtonElement; note: HTMLElement }>();
  private help = new SteadyText(h('p', { class: 'selitys valittu' }));
  private pointed: SpellKind = 'mindControl';

  constructor(act: MagicActions) {
    const fi = getLang() === 'fi';
    const row = h('div', { class: 'loitsut', role: 'group', 'aria-label': tr('Spells', 'Loitsut') });
    for (const s of SPELL_ORDER) {
      const point = (): void => { this.pointed = s; this.help.set(SPELL_HELP[s]); };
      const note = h('small'), pic = magicPicture(s), drop = magicPicture('mana');
      const el = h('button', {
        type: 'button', class: 'loitsu', 'aria-keyshortcuts': SPELL_KEYS[s],
        title: `${tr('Shortcut', 'Pikanäppäin')} ${SPELL_KEYS[s].toUpperCase()}.`,
        onclick: () => act.cast(s), onmouseenter: point, onfocus: point,
      },
      ...(pic ? [pic] : []), h('span', { class: 'nimi' }, withKey(SPELL_NAMES[s], SPELL_KEYS[s])),
      h('span', { class: 'manahinta', 'aria-label': fi ? `${spellPrice(s).replace('/', ' tai ')} manaa` : `${spellPrice(s).replace('/', ' or ')} mana` }, ...(drop ? [drop] : []), spellPrice(s)),
      note);
      addBarIndicator(el);
      this.buttons.set(s, { el, note });
      row.append(el);
    }
    const drop = magicPicture('mana');
    this.el = h('div', { class: 'taika' }, h('div', { class: 'manarivi' }, ...(drop ? [drop] : []), h('h3', {}, 'Mana'), this.bars), row, this.help.el);
    this.help.reserve(SPELL_ORDER.map((s) => ['', SPELL_HELP[s]] as const));
  }

  update(s: MagicState): void {
    const fi = getLang() === 'fi';
    const casters = s.units.filter((u) => u.kind === 'sorcerer');
    show(this.el, casters.length > 0);
    if (!casters.length) return;
    const shown = casters.slice(0, MANA_BARS);
    while (this.bars.childElementCount > shown.length) this.bars.lastElementChild!.remove();
    while (this.bars.childElementCount < shown.length) this.bars.append(h('span', {}, h('i', { class: 'palkki mana' }, h('b')), h('span')));
    shown.forEach((u, i) => {
      const el = this.bars.children[i] as HTMLElement, mana = Math.floor(u.mana ?? 0), rest = casters.length - shown.length;
      setAttr(el.querySelector('b')!, 'style', `width:${(100 * mana) / MANA.max}%`);
      setText(el.lastElementChild!, (casters.length === 1 ? `${mana} / ${MANA.max}` : String(mana)) + (rest && i === shown.length - 1 ? ` (+${rest})` : ''));
      setAttr(el, 'class', u.live ? '' : 'vanha');
      setAttr(el, 'title', u.live
        ? (fi
          ? `Palautuu nopeasti, kun taian pyhäkkö on enintään ${MANA.fountainRadius} ruudun päässä.`
          : `Regenerates quickly within ${MANA.fountainRadius} tiles of a magical sanctum.`)
        : tr('Last known mana. It keeps regenerating.', 'Viimeksi tiedetty mana. Se palautuu koko ajan.'));
    });
    const best = Math.max(...casters.map((u) => (u.live ? u.mana ?? 0 : MANA.max))); // kaukaisen mana on voinut palautua
    for (const [spell, b] of this.buttons) {
      const locked = !!s.tutorial && !s.tutorial.spells.includes(spell);
      const poor = best < Math.min(SPELLS[spell].mana, SPELLS[spell].cheapMana);
      setAttr(b.el, 'aria-pressed', String(s.casting === spell));
      setAttr(b.el, 'aria-disabled', String(locked || poor));
      setText(b.note, locked ? tr('Unlocks later', 'Avautuu myöhemmin') : poor ? tr('Not enough mana', 'Mana ei riitä') : '');
    }
    if (s.casting) this.pointed = s.casting;
    this.help.set(SPELL_HELP[this.pointed]);
    this.el.classList.toggle('lyhyt', s.units.length > casters.length); // sekalaisessa valinnassa tila loppuisi kesken
  }
}

class ThrallBox {
  readonly el: HTMLElement;
  private text = h('p', { class: 'tila' });
  private help = h('p', { class: 'selitys' });
  private forgeBtn: HTMLButtonElement;
  private releaseBtn: HTMLButtonElement;
  constructor(act: MagicActions) {
    this.forgeBtn = button('', () => act.forge(), {
      key: COMBAT_KEYS.forge,
      help: tr(`Sorcerer must be within ${FORGE.radius} tiles.`, `Velhon pitää olla enintään ${FORGE.radius} ruudun päässä.`),
    });
    const quill = magicPicture('quill');
    if (quill) this.forgeBtn.prepend(quill);
    this.releaseBtn = button(tr('Release', 'Vapauta'), () => act.release(), {
      key: COMBAT_KEYS.release,
      help: tr('Ends control immediately. Scouts return home and messengers resume their trip.', 'Hallinta päättyy heti. Tiedustelija palaa kotiinsa ja viestinviejä jatkaa matkaansa.'),
    });
    this.el = h('div', { class: 'hallittu' }, this.text, this.help, h('div', { class: 'kaskyt' }, h('div', {}, this.forgeBtn, this.releaseBtn)));
  }
  update(s: MagicState): void {
    const fi = getLang() === 'fi';
    const all = s.units.filter((u) => u.thrall);
    show(this.el, all.length > 0);
    if (!all.length) return;
    const one = all.length === 1 ? all[0]! : null, left = (u: OwnView): string => `${secondsLeft(u.thrall!.until, s.tick)} s`;
    setText(this.text, one
      ? (fi
        ? `Vihollisen ${KIND_NAMES[one.kind][0]} on hallinnassasi vielä ${left(one).replace(' ', '\u00a0')}.`
        : `Enemy ${KIND_NAMES[one.kind][0]} is under your control for ${left(one).replace(' ', '\u00a0')}.`)
      : (fi
        ? `Hallinnassasi: ${[...all].sort((a, b) => a.thrall!.until - b.thrall!.until).slice(0, 5).map((u) => `${KIND_NAMES[u.kind][0]} ${left(u)}`).join(', ')}${all.length > 5 ? ` ja ${all.length - 5} muuta` : ''}`
        : `Controlled: ${[...all].sort((a, b) => a.thrall!.until - b.thrall!.until).slice(0, 5).map((u) => `${KIND_NAMES[u.kind][0]} ${left(u)}`).join(', ')}${all.length > 5 ? ` and ${all.length - 5} more` : ''}`));
    const target = all.find(canForge);
    const forgeAllowed = !!target && (!s.tutorial || (target.thrall.edit.what === 'sketch' ? s.tutorial.commands.forgeSketch : s.tutorial.commands.forgeLetter));
    setText(this.help, target ? thrallHelp(target, s.own) : one ? thrallHelp(one, s.own) : '');
    // Kun mukana on omia joukkoja, ohje jää pois: painike kertoo saman ja paneeli mahtuu ruudulle.
    show(this.help, this.help.textContent !== '' && s.units.length === all.length);
    show(this.forgeBtn, forgeAllowed);
    show(this.releaseBtn, !s.tutorial || s.tutorial.commands.release);
    if (target) setButtonLabel(this.forgeBtn, FORGE_LABEL[target.thrall.edit.what], COMBAT_KEYS.forge);
    setButtonLabel(this.releaseBtn, one ? tr('Release', 'Vapauta') : tr('Release all', 'Vapauta kaikki'), COMBAT_KEYS.release);
  }
}

class DecoyBox {
  readonly el: HTMLElement;
  private palette: Palette<UnitKind>;
  constructor(faction: Faction, act: MagicActions) {
    this.palette = new Palette(
      tr('Disguise', 'Ulkoasu'),
      decoyLooks(faction).map((k) => ({ key: k, name: cap(KIND_NAMES[k][0]), picture: unitPicture(k, faction) })),
      (k) => act.looks(k),
    );
    this.el = h('div', { class: 'taika' }, h('h3', {}, tr('How the decoy looks to enemies', 'Miltä valejoukko näyttää viholliselle')), this.palette.el);
  }
  update(s: MagicState): void {
    const all = s.units.filter((u) => u.kind === 'decoy');
    this.el.classList.toggle('lyhyt', s.units.length > all.length); // nimi lukee silloin vain vihjeessä
    show(this.el, all.length > 0 && (!s.tutorial || s.tutorial.commands.looks));
    if (all.length) this.palette.set(commonLooks(all), tr('Disguised as different units', 'Näyttävät eri joukoilta'));
  }
}

export class MagicPanel {
  readonly boxes: readonly { el: HTMLElement; update(s: MagicState): void }[];
  constructor(faction: Faction, act: MagicActions) { this.boxes = [new ThrallBox(act), new SpellBox(act), new DecoyBox(faction, act)]; }
  get els(): HTMLElement[] { return this.boxes.map((b) => b.el); }
  update(s: MagicState): void { for (const b of this.boxes) b.update(s); }
}

const LIST_MAX = 6;
/** Hallitut yksiköt oikeassa yläkulmassa: klikkaus valitsee ja näyttää kartalla. */
export class ThrallList {
  readonly el = h('section', { class: 'pergamentti hallitut', 'aria-label': tr('Under your control', 'Hallinnassasi'), hidden: true });
  private list = h('div');
  constructor(private faction: Faction, private show: (id: number, at: Vec) => void) {
    this.el.append(h('h3', {}, tr('Under your control', 'Hallinnassasi')), this.list);
  }
  update(own: readonly OwnView[], tick: number): void {
    const all = own.filter((u) => u.thrall).sort((a, b) => a.thrall!.until - b.thrall!.until || a.id - b.id);
    show(this.el, all.length > 0);
    const key = all.map((u) => u.id).join();
    if (this.list.dataset.key !== key) {
      this.list.dataset.key = key;
      this.list.replaceChildren(...all.slice(0, LIST_MAX).map((u) => {
        const pic = unitPicture(u.kind, this.faction);
        return h('button', { type: 'button', title: tr('Select and center on map', 'Valitse ja näytä kartalla'), onclick: () => this.show(u.id, u) }, ...(pic ? [pic] : []), h('span', { class: 'nimi' }, cap(KIND_NAMES[u.kind][0])), h('b'));
      }), ...(all.length > LIST_MAX ? [h('p', { class: 'selitys' }, tr(`and ${all.length - LIST_MAX} more`, `ja ${all.length - LIST_MAX} muuta`))] : []));
    }
    all.slice(0, LIST_MAX).forEach((u, i) => {
      const b = this.list.children[i]!, s = secondsLeft(u.thrall!.until, tick);
      setText(b.lastElementChild!, `${s} s`);
      b.classList.toggle('loppuu', s <= 10);
    });
  }
}
