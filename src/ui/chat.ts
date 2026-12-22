// Tekstichat: sama laatikko huoneessa ja ottelussa.
import { tr } from '../i18n';
import type { ChatLine } from '../net/client';
import { LIMITS } from '../net/protocol';
import { button, followEnd, h, setAttr, setText } from './dom';

export class ChatBox {
  readonly el: HTMLElement;
  private list = h('ol', { role: 'log', 'aria-live': 'polite', tabindex: '0', 'aria-label': tr('Messages', 'Viestit') });
  private input = h('input', { type: 'text', maxlength: String(LIMITS.chat), autocomplete: 'off', placeholder: tr('Write a message', 'Kirjoita viesti'), 'aria-label': tr('Message', 'Viesti') });
  private sendBtn: HTMLButtonElement;
  private last = 0;

  /** leave = viestin jälkeen näppäimet palaavat pelille. */
  constructor(send: (text: string) => void, leave: boolean) {
    this.sendBtn = h('button', { type: 'submit' }, tr('Send', 'Lähetä'));
    const form = h('form', {}, this.input, this.sendBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.input.value.trim();
      if (text) send(text);
      this.input.value = '';
      if (leave) this.input.blur();
    });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.input.blur(); });
    followEnd(this.list, () => this.toEnd());
    this.el = h('div', { class: 'viestit' }, this.list, form);
  }
  retranslate(): void {
    setAttr(this.list, 'aria-label', tr('Messages', 'Viestit'));
    setAttr(this.input, 'placeholder', tr('Write a message', 'Kirjoita viesti'));
    setAttr(this.input, 'aria-label', tr('Message', 'Viesti'));
    setText(this.sendBtn, tr('Send', 'Lähetä'));
  }
  /** Lisää uudet rivit ja palauttaa toisten kirjoittamat. Uusi huone alkaa tyhjästä. */
  update(chat: readonly ChatLine[], you: number): ChatLine[] {
    if (!chat.length) { this.list.replaceChildren(); return []; }
    const fresh = chat.filter((c) => c.id > this.last);
    // Nimetön rivi on pelin oma viesti (yksinpelin komennot).
    for (const c of fresh) this.list.append(c.name ? h('li', { class: c.seat === you ? 'oma' : '' }, h('b', {}, c.name), ` ${c.text}`) : h('li', { class: 'peli' }, c.text));
    while (this.list.childElementCount > 100) this.list.firstElementChild!.remove();
    if (fresh.length) { this.last = fresh.at(-1)!.id; this.toEnd(); }
    return fresh.filter((c) => c.seat !== you);
  }
  clear(): void { this.list.replaceChildren(); }
  /** Loppuun, mutta laatikkoa pidempi viesti alusta asti. */
  toEnd(): void {
    const last = this.list.lastElementChild as HTMLElement | null;
    this.list.scrollTop = last && last.offsetHeight > this.list.clientHeight ? last.offsetTop - this.list.offsetTop : this.list.scrollHeight;
  }
  focus(): void { this.input.focus(); }
}

/** Ottelun oikean alakulman välilehdet: tapahtumat ja viestit samassa laatikossa, jottei chat peitä karttaa. */
export class LogTabs {
  readonly el: HTMLElement;
  private logTab: HTMLButtonElement;
  private chatTab: HTMLButtonElement;
  private badge = h('span', { class: 'maara', hidden: true });
  private warning = h('span', { class: 'maara', hidden: true }, '!');
  private unread = 0;
  private open = false;

  constructor(private log: HTMLElement, private chat: ChatBox) {
    this.logTab = button(tr('Events', 'Tapahtumat'), () => this.show(false), { cls: 'valinta' });
    this.chatTab = button(tr('Messages', 'Viestit'), () => this.show(true), { cls: 'valinta', key: 'Enter' });
    this.chatTab.append(this.badge);
    this.logTab.append(this.warning);
    this.el = h('div', { class: 'ryhma lokivalinta', role: 'group', 'aria-label': tr('Events and messages', 'Tapahtumat ja viestit') }, this.logTab, this.chatTab);
    this.show(false);
  }
  retranslate(): void {
    setText(this.logTab.firstElementChild!, tr('Events', 'Tapahtumat'));
    setText(this.chatTab.firstElementChild!, tr('Messages', 'Viestit'));
    setAttr(this.chatTab, 'title', `${tr('Shortcut', 'Pikanäppäin')} Enter.`);
    setAttr(this.el, 'aria-label', tr('Events and messages', 'Tapahtumat ja viestit'));
    this.chat.retranslate();
  }
  show(chat: boolean): void {
    this.open = chat;
    if (chat) this.unread = 0; else this.warning.hidden = true;
    this.log.hidden = chat;
    this.chat.el.hidden = !chat;
    this.logTab.setAttribute('aria-pressed', String(!chat));
    this.chatTab.setAttribute('aria-pressed', String(chat));
    this.badge.hidden = this.unread === 0;
    if (chat) this.chat.toEnd();
  }
  get isOpen(): boolean { return this.open; }
  write(): void { this.show(true); this.chat.focus(); }
  /** Varoitus tapahtumissa, kun viestit ovat niiden päällä. */
  warned(): void { if (this.open) this.warning.hidden = false; }
  /** Uusia viestejä. Palauttaa, pitääkö niistä kertoa muualla, koska välilehti on kiinni. */
  arrived(n: number): boolean {
    if (this.open || !n) return false;
    this.unread += n;
    this.badge.textContent = String(this.unread);
    this.badge.hidden = false;
    return true;
  }
}
