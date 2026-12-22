// Verkkopelin osat ottelussa: kyltti, joka kertoo, miksi peli seisoo, valikko ja uusintaottelu.
import type { AudioSettings } from '../audio/engine';
import type { MapKind } from '../sim/types';
import { getLang, shownName, tr, type Lang } from '../i18n';
import type { LobbyClient, LobbyState, RemoteGame } from '../net/client';
import { AudioControls } from './audio-controls';
import { button, h, setAttr, setText, show } from './dom';
import { LanguagePicker } from './hud';
import { kingNamesToggle, matchMenuCard, type TogglePicker } from './menus';
import type { Pages } from './pages';
import { fullscreenButton } from './fullscreen';
import { inkPlainButtons } from './ink';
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
      for (const p of s.matchPlayers) this.names[p.seat] = shownName(p.name);
    } else {
      s.room?.seats.forEach((x, i) => { if (x.kind !== 'open') this.names[i] = x.name; });
    }
    const at = performance.now(), online = s.connection === 'online';
    this.now = {
      ...this.now, connection: s.connection, lostAt: online ? null : this.now.lostAt ?? at, hostAway: s.hostAway, hostQuiet: s.hostQuiet,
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
    this.resume = button(tr('Resume match', 'Jatka peliä'), act.resume);
    this.leave = button(tr('Leave match', 'Poistu pelistä'), act.leave, { help: tr('Stops trying to reconnect. You forfeit the match.', 'Lopettaa yrittämisen. Häviät ottelun.') });
    this.el = h('div', { class: 'kyltti verkkokyltti', role: 'status', hidden: true }, h('div', {}, this.title, this.text), this.resume, this.leave);
  }
  retranslate(): void {
    setText(this.resume.firstElementChild!, tr('Resume match', 'Jatka peliä'));
    setText(this.leave.firstElementChild!, tr('Leave match', 'Poistu pelistä'));
    setAttr(this.leave, 'title', tr('Stops trying to reconnect. You forfeit the match.', 'Lopettaa yrittämisen. Häviät ottelun.'));
  }
  /** Pelaaja jatkaa peliä yläpalkin napista. Katsojalla sitä ei ole, joten hänelle nappi on kyltissä. */
  update(n: Notice | null, spectating = false): void {
    show(this.el, n !== null);
    if (!n) return;
    setText(this.title, n.title); setText(this.text, n.text);
    show(this.resume, spectating && n.button === 'resume' && n.enabled); show(this.leave, n.button === 'leave');
  }
}

/** Valikko verkko-ottelussa. Peli jatkuu sen takana. */
export class NetMenu {
  readonly el: HTMLElement = h('div', { class: 'ruutu himmennys', role: 'dialog', 'aria-modal': 'true', hidden: true });
  private first!: HTMLButtonElement;
  private pause!: HTMLButtonElement;
  private pauses!: HTMLElement;
  private resign!: HTMLButtonElement;
  private quitBtn!: HTMLButtonElement;
  private sure!: HTMLElement;
  private audioControls!: AudioControls;
  private languagePicker!: LanguagePicker;
  private kingNamesToggle!: TogglePicker;
  private pages: Pages | null = null;
  private currentAudio: AudioSettings;
  private currentLang: Lang;
  private spectating = false;
  private lastNet: NetState | null = null;

  constructor(
    private opts: { speed: number; ffa?: boolean; team?: boolean; audio: AudioSettings; language: Lang; map?: MapKind; kingNames?: boolean },
    private act: { close(): void; pause(): void; resign(): void; quit(): void; setAudio(p: Partial<AudioSettings>): void; setLanguage(lang: Lang): void; setKingNames(on: boolean): void },
  ) {
    this.currentAudio = { ...opts.audio };
    this.currentLang = opts.language;
    inkPlainButtons(this.el);
    this.build();
  }

  private build(): void {
    const fi = getLang() === 'fi';
    const o = this.opts;
    setAttr(this.el, 'aria-label', tr('Menu', 'Valikko'));
    this.first = button(tr('Back to game', 'Takaisin peliin'), this.act.close, { key: 'Esc', cls: 'paanappi' });
    this.pause = button(tr('Request pause', 'Pyydä taukoa'), () => this.act.pause());
    this.pauses = h('p', { class: 'selitys' });
    this.audioControls = new AudioControls(this.currentAudio, (p) => this.act.setAudio(p));
    this.languagePicker = new LanguagePicker((lang) => {
      this.currentLang = lang;
      this.act.setLanguage(lang);
    });
    this.languagePicker.set(this.currentLang);
    const names = kingNamesToggle(o.kingNames ?? true, (on) => this.act.setKingNames(on));
    this.kingNamesToggle = names.toggle;
    this.resign = button(tr('Resign match', 'Luovuta ottelu'), () => this.ask(true));
    this.quitBtn = button(tr('Quit to main menu', 'Lopeta ja palaa alkuvalikkoon'), this.act.quit, { cls: 'paanappi' });
    show(this.quitBtn, this.spectating);
    this.sure = h('div', { class: 'varmistus', role: 'alert', hidden: true },
      h('p', {}, o.ffa
        ? tr('Resign the match? Your king and units will be destroyed, and others will continue.', 'Luovutetaanko ottelu? Kuninkaasi ja joukkosi tuhoutuvat, ja muut jatkavat ottelua.')
        : o.team ? tr("Resign the match? Your units, buildings and resources go to your ally. If no ally's king is alive, your side loses.", 'Luovutetaanko ottelu? Joukkosi, rakennuksesi ja varasi siirtyvät liittolaiselle. Jos yhdenkään liittolaisen kuningas ei elä, puolesi häviää.')
        : tr('Resign the match? Your opponent will win immediately.', 'Luovutetaanko ottelu? Vastustaja voittaa heti.')),
      h('div', {}, button(tr('Resign', 'Luovuta'), this.act.resign, { cls: 'paanappi' }), button(tr('Cancel', 'Peru'), () => this.ask(false))));
    const speedLine = fi
      ? h('p', {}, 'Nopeus on ', h('strong', {}, speedName(o.speed)), '. Se on kaikilla sama.')
      : h('p', {}, 'Speed is ', h('strong', {}, speedName(o.speed)), '. It is the same for everyone.');
    const menu = h('div', { class: 'palstat' },
      h('div', { class: 'pino' },
        h('span', { class: 'otsake' }, tr('Audio', 'Äänet')), this.audioControls.el,
        h('span', { class: 'otsake' }, tr('Language', 'Kieli')), this.languagePicker.el,
        h('span', { class: 'otsake' }, tr('Display', 'Näyttö')), fullscreenButton(), ...names.parts),
      h('div', { class: 'pino' },
        h('p', {}, tr('The match continues while this menu is open.', 'Peli jatkuu, vaikka valikko on auki.')),
        speedLine,
        this.pause, this.pauses,
        this.resign, this.sure, this.quitBtn));
    const card = matchMenuCard(tr('Menu', 'Valikko'), tr('Match', 'Ottelu'), this.first, menu, o.map ?? 'classic', this.pages?.current ?? 0, true);
    this.pages = card.pages;
    this.el.replaceChildren(card.el);
    this.setSpectating(this.spectating);
    if (this.lastNet) this.update(this.lastNet);
  }

  retranslate(lang: Lang): void {
    const open = !this.el.hidden;
    this.currentLang = lang;
    this.build();
    if (open) this.languagePicker.focus(lang);
  }

  private ask(on: boolean): void { show(this.sure, on); show(this.resign, !on); }
  setAudio(s: AudioSettings): void { this.currentAudio = { ...s }; this.audioControls.sync(s); }
  setKingNames(on: boolean): void { this.opts.kingNames = on; this.kingNamesToggle.set(on); }
  setSpectating(on: boolean): void {
    this.spectating = on;
    show(this.pause, !on);
    show(this.pauses, !on);
    show(this.resign, !on);
    if (on) show(this.sure, false);
    show(this.quitBtn, on);
  }
  update(net: NetState): void {
    this.lastNet = net;
    const left = net.pausesLeft;
    setText(this.pause.firstElementChild!, net.paused ? tr('Resume match', 'Jatka peliä') : tr('Request pause', 'Pyydä taukoa'));
    setAttr(this.pause, 'aria-disabled', String(!net.paused && left === 0));
    setText(this.pauses, pausesText(left));
  }
  open(on: boolean): void { this.el.hidden = !on; this.ask(false); if (on) { this.pages?.show(0); this.first.focus(); } }
}

/** Loppuruudun napit: uusintaottelu, huone ja alkuvalikko. */
export class RematchBox {
  readonly parts: HTMLElement[];
  private again: HTMLButtonElement;
  private text = h('p', { class: 'selitys', role: 'status' });
  private room: HTMLButtonElement;
  private quitBtn: HTMLButtonElement;
  private ready = false;
  constructor(private net: NetLink, quit: () => void) {
    this.again = button(tr('Rematch', 'Uusintaottelu'), () => net.lobby.setReady(!this.ready));
    this.room = button(tr('Back to room', 'Takaisin huoneeseen'), () => net.toRoom());
    this.quitBtn = button(tr('Main menu', 'Alkuvalikkoon'), quit);
    this.parts = [this.again, this.text, this.room, this.quitBtn];
    this.update(net.lobby.state);
  }
  retranslate(): void {
    setText(this.room.firstElementChild!, tr('Back to room', 'Takaisin huoneeseen'));
    setText(this.quitBtn.firstElementChild!, tr('Main menu', 'Alkuvalikkoon'));
    this.update(this.net.lobby.state);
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
