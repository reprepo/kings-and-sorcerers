// Tekstichat: sama laatikko huoneessa ja ottelussa.
import type { ChatLine } from '../net/client';
import { LIMITS } from '../net/protocol';
import { button, h } from './dom';

export class ChatBox {
  readonly el: HTMLElement;
  private list = h('ol', { role: 'log', 'aria-live': 'polite', tabindex: '0', 'aria-label': 'Viestit' });
  private input = h('input', { type: 'text', maxlength: String(LIMITS.chat), autocomplete: 'off', placeholder: 'Kirjoita viesti', 'aria-label': 'Viesti' });
  private last = 0;

  /** leave = viestin jälkeen näppäimet palaavat pelille. */
  constructor(send: (text: string) => void, leave: boolean) {
    const form = h('form', {}, this.input, h('button', { type: 'submit' }, 'Lähetä'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.input.value.trim();
      if (text) send(text);
      this.input.value = '';
      if (leave) this.input.blur();
    });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.input.blur(); });
    this.el = h('div', { class: 'viestit' }, this.list, form);
  }
  /** Lisää uudet rivit ja palauttaa toisten kirjoittamat. Uusi huone alkaa tyhjästä. */
  update(chat: readonly ChatLine[], you: number): ChatLine[] {
    if (!chat.length) { this.list.replaceChildren(); return []; }
    const fresh = chat.filter((c) => c.id > this.last);
    for (const c of fresh) this.list.append(h('li', { class: c.seat === you ? 'oma' : '' }, h('b', {}, c.name), ` ${c.text}`));
    while (this.list.childElementCount > 100) this.list.firstElementChild!.remove();
    if (fresh.length) { this.last = fresh.at(-1)!.id; this.toEnd(); }
    return fresh.filter((c) => c.seat !== you);
  }
  toEnd(): void { this.list.scrollTop = this.list.scrollHeight; }
  focus(): void { this.input.focus(); }
}

/** Ottelun oikean alakulman välilehdet: tapahtumat ja viestit samassa laatikossa, jottei chat peitä karttaa. */
export class LogTabs {
  readonly el: HTMLElement;
  private logTab: HTMLButtonElement;
  private chatTab: HTMLButtonElement;
  private badge = h('span', { class: 'maara', hidden: true });
  private unread = 0;
  private open = false;

  constructor(private log: HTMLElement, private chat: ChatBox) {
    this.logTab = button('Tapahtumat', () => this.show(false), { cls: 'valinta' });
    this.chatTab = button('Viestit', () => this.show(true), { cls: 'valinta', key: 'Enter' });
    this.chatTab.append(this.badge);
    this.el = h('div', { class: 'ryhma lokivalinta', role: 'group', 'aria-label': 'Tapahtumat ja viestit' }, this.logTab, this.chatTab);
    this.show(false);
  }
  show(chat: boolean): void {
    this.open = chat;
    if (chat) this.unread = 0;
    this.log.hidden = chat;
    this.chat.el.hidden = !chat;
    this.logTab.setAttribute('aria-pressed', String(!chat));
    this.chatTab.setAttribute('aria-pressed', String(chat));
    this.badge.hidden = this.unread === 0;
    if (chat) this.chat.toEnd();
  }
  write(): void { this.show(true); this.chat.focus(); }
  /** Uusia viestejä. Palauttaa, pitääkö niistä kertoa muualla, koska välilehti on kiinni. */
  arrived(n: number): boolean {
    if (this.open || !n) return false;
    this.unread += n;
    this.badge.textContent = String(this.unread);
    this.badge.hidden = false;
    return true;
  }
}
