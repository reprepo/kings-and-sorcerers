// Verkkopelin osat ottelussa: kyltti, joka kertoo, miksi peli seisoo, valikko ja uusintaottelu.
import type { AudioSettings } from '../audio/engine';
import type { LobbyClient, LobbyState, RemoteGame } from '../net/client';
import type { Faction } from '../sim/types';
import { AudioControls } from './audio-controls';
import { button, h, setAttr, setText, show } from './dom';
import { helpSection, shortcuts } from './menus';
import { FACTION_NAMES } from './names';
import { matchNotice, pausesText, rematch, speedName, type NetNow, type Notice } from './online';

/** Verkko-ottelun yhteys. Paikallisessa ottelussa tätä ei ole. */
export interface NetLink {
  lobby: LobbyClient;
  game: RemoteGame;
  toRoom(): void; // ottelun jälkeen takaisin huoneeseen
}

/** Viimeisin yhteyden tila ja nimet, jotka säilyvät, vaikka pelaaja poistuisi huoneesta. */
export class NetState {
  private now: NetNow;
  private names: string[] = [];
  constructor(you: number) { this.now = { connection: 'online', status: null, at: 0, lostAt: null, names: this.names, you }; }
  update(s: LobbyState): void {
    if (s.matchPlayers?.length) {
      for (const p of s.matchPlayers) this.names[p.seat] = p.name;
    } else {
      s.room?.seats.forEach((x, i) => { if (x.kind !== 'open') this.names[i] = x.name; });
    }
    const at = performance.now(), online = s.connection === 'online';
    this.now = {
      ...this.now, connection: s.connection, lostAt: online ? null : this.now.lostAt ?? at,
      ...(s.status !== this.now.status ? { status: s.status, at } : {}),
    };
  }
  get nameList(): readonly string[] { return this.names; }
  get online(): boolean { return this.now.connection === 'online'; }
  get paused(): boolean { return !!this.now.status?.paused; }
  get pausesLeft(): number { return this.now.status?.pausesLeft ?? 0; }
  notice(): Notice | null { return matchNotice(this.now, performance.now()); }
}

export class NetSign {
  readonly el: HTMLElement;
  private title = h('strong');
  private text = h('span');
  private resume: HTMLButtonElement;
  private leave: HTMLButtonElement;
  constructor(act: { resume(): void; leave(): void }) {
    this.resume = button('Jatka peliä', act.resume);
    this.leave = button('Poistu pelistä', act.leave, { help: 'Lopettaa yrittämisen. Häviät ottelun.' });
    this.el = h('div', { class: 'kyltti verkkokyltti', role: 'status', hidden: true }, h('div', {}, this.title, this.text), this.resume, this.leave);
  }
  update(n: Notice | null): void {
    show(this.el, n !== null);
    if (!n) return;
    setText(this.title, n.title); setText(this.text, n.text);
    show(this.resume, n.button === 'resume' && n.enabled); show(this.leave, n.button === 'leave');
  }
}

/** Valikko verkko-ottelussa. Peli jatkuu sen takana. */
export class NetMenu {
  readonly el: HTMLElement;
  private first: HTMLButtonElement;
  private pause: HTMLButtonElement;
  private pauses = h('p', { class: 'selitys' });
  private resign: HTMLButtonElement;
  private quitBtn: HTMLButtonElement;
  private sure: HTMLElement;
  private audioControls: AudioControls;

  constructor(o: { faction: Faction; enemy: Faction; speed: number; ffa?: boolean; audio: AudioSettings }, act: { close(): void; pause(): void; resign(): void; quit(): void; setAudio(p: Partial<AudioSettings>): void }) {
    this.first = button('Takaisin peliin', act.close, { key: 'Esc', cls: 'paanappi' });
    this.pause = button('Pyydä taukoa', () => act.pause());
    this.audioControls = new AudioControls(o.audio, (p) => act.setAudio(p));
    this.resign = button('Luovuta ottelu', () => this.ask(true));
    this.quitBtn = button('Lopeta ja palaa alkuvalikkoon', act.quit, { cls: 'paanappi' });
    show(this.quitBtn, false);
    this.sure = h('div', { class: 'varmistus', role: 'alert', hidden: true },
      h('p', {}, o.ffa ? 'Luovutetaanko ottelu? Kuninkaasi ja joukkosi tuhoutuvat, ja muut jatkavat ottelua.' : 'Luovutetaanko ottelu? Vastustaja voittaa heti.'),
      h('div', {}, button('Luovuta', act.resign, { cls: 'paanappi' }), button('Peru', () => this.ask(false))));
    const sideText = o.ffa
      ? h('p', {}, 'Puolesi on ', h('strong', {}, FACTION_NAMES[o.faction]), ' (FFA).')
      : h('p', {}, 'Puolesi on ', h('strong', {}, FACTION_NAMES[o.faction]), ', vihollisen ', h('strong', {}, FACTION_NAMES[o.enemy]));
    this.el = h('div', { class: 'ruutu himmennys', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Valikko', hidden: true },
      h('div', { class: 'pergamentti kortti' },
        h('h1', {}, 'Valikko'),
        h('div', { class: 'palstat' },
          h('div', { class: 'pino' }, h('p', {}, 'Peli jatkuu, vaikka valikko on auki.'), this.first, this.pause, this.pauses,
            h('span', { class: 'otsake' }, 'Äänet'), this.audioControls.el,
            sideText,
            h('p', {}, 'Nopeus on ', h('strong', {}, speedName(o.speed)), '. Se on kaikilla sama.'),
            this.resign, this.sure, this.quitBtn, shortcuts()),
          helpSection())));
  }
  private ask(on: boolean): void { show(this.sure, on); show(this.resign, !on); }
  setAudio(s: AudioSettings): void { this.audioControls.sync(s); }
  setSpectating(on: boolean): void {
    show(this.pause, !on);
    show(this.pauses, !on);
    show(this.resign, !on);
    if (on) show(this.sure, false);
    show(this.quitBtn, on);
  }
  update(net: NetState): void {
    const left = net.pausesLeft;
    setText(this.pause.firstElementChild!, net.paused ? 'Jatka peliä' : 'Pyydä taukoa');
    setAttr(this.pause, 'aria-disabled', String(!net.paused && left === 0));
    setText(this.pauses, pausesText(left));
  }
  open(on: boolean): void { this.el.hidden = !on; this.ask(false); if (on) this.first.focus(); }
}

/** Loppuruudun napit: uusintaottelu, huone ja alkuvalikko. */
export class RematchBox {
  readonly parts: HTMLElement[];
  private again: HTMLButtonElement;
  private text = h('p', { class: 'selitys', role: 'status' });
  private room: HTMLButtonElement;
  private ready = false;
  constructor(net: NetLink, quit: () => void) {
    this.again = button('Uusintaottelu', () => net.lobby.setReady(!this.ready));
    this.room = button('Takaisin huoneeseen', () => net.toRoom());
    this.parts = [this.again, this.text, this.room, button('Alkuvalikkoon', quit)];
    this.update(net.lobby.state);
  }
  update(s: LobbyState): void {
    const r = rematch(s);
    this.ready = r.ready;
    setText(this.again.firstElementChild!, r.label);
    this.again.disabled = !r.enabled;
    setText(this.text, r.text);
    show(this.room, r.room);
  }
}
