// Yläpalkki, tapahtumaloki, hiiren vieressä kulkeva teksti ja lyhyet ilmoitukset.
import type { AudioSettings } from '../audio/engine';
import { formatLogMsg, getLang, grouped, LANGUAGES, shownName, tr, type Lang } from '../i18n';
import { SPECTATOR_MODES } from '../net/protocol';
import { DONATE_AMOUNT, PLAYER_COLOR_HEX, type AllyInfo, type Faction, type GameView, type LogEntry, type PlayerId, type SpectatorMode, type SpectatorSettings, type Vec } from '../sim/types';
import { HudAudioControl } from './audio-controls';
import { LogTabs, type ChatBox } from './chat';
import { ClimateWidget } from './climate-hud';
import { button, followEnd, h, setAttr, setText, show } from './dom';
import type { Lack } from './economy';
import { GOAL_COUNT, goalIndex, goalText } from './goals';
import { GLOBAL_KEYS, withKey } from './hotkeys';
import { icon, unitPicture } from './icons';
import { KingList } from './king-list';
import { formatTime } from './logic';
import { FACTION_HELP, FACTION_NAMES, FACTION_TRAITS } from './names';
import { SPECTATOR_MODE_NAMES } from './online';
import { SPEEDS } from './settings';

/** Yläpalkin napin nimi: pikanäppäin omassa osassaan, jotta kapea palkki voi piilottaa sen. */
function setTopLabel(btn: HTMLButtonElement, label: string, key: string): void {
  const el = btn.querySelector('.nimi');
  if (!el || el.textContent === withKey(label, key)) return;
  el.replaceChildren(label, h('span', { class: 'nappain' }, ` (${key.toLowerCase()})`));
}

/** Yläpalkin tiivistysasteet: kukin aste lisää edellisten päälle, kunnes palkki mahtuu pikkukartan ja reunan väliin. */
export const TOP_BAR_LEVELS = 9;

/** Nopeuden valinta. Sama palikka alkuvalikossa, yläpalkissa ja taukovalikossa. */
export class SpeedPicker {
  readonly el = h('div', { class: 'ryhma nopeus', role: 'group', 'aria-label': tr('Game speed', 'Pelin nopeus') });
  private buttons = new Map<number, HTMLButtonElement>();
  constructor(onpick: (v: number) => void) {
    for (const s of SPEEDS) {
      const b = button(s.label, () => onpick(s.value), { cls: 'valinta' });
      b.append(h('span', { class: 'lyhyt', 'aria-hidden': 'true' }, `${s.value}×`)); // kapeassa yläpalkissa nimen tilalla
      this.buttons.set(s.value, b);
      this.el.append(b);
    }
  }
  set(v: number): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
  /** Lukittuna valinta näkyy haaleana eikä sitä voi muuttaa (verkkohuoneessa muut kuin luoja). */
  lock(on: boolean): void {
    this.el.classList.toggle('lukittu', on);
    for (const b of this.buttons.values()) b.disabled = on;
  }
  retranslate(): void {
    setAttr(this.el, 'aria-label', tr('Game speed', 'Pelin nopeus'));
    for (const s of SPEEDS) {
      const b = this.buttons.get(s.value);
      if (b) setText(b.firstElementChild!, s.label);
      if (b) setAttr(b, 'title', s.label);
    }
  }
}

/** Kielen valinta (English / Suomi). Sama palikka asetuksissa ja taukovalikossa. */
export class LanguagePicker {
  readonly el = h('div', { class: 'ryhma kieli', role: 'group', 'aria-label': tr('Language', 'Kieli') });
  private buttons = new Map<Lang, HTMLButtonElement>();
  constructor(onpick: (lang: Lang) => void) {
    for (const l of LANGUAGES) {
      const b = button(l.label, () => onpick(l.value), { cls: 'valinta' });
      this.buttons.set(l.value, b);
      this.el.append(b);
    }
    this.set(getLang());
  }
  set(v: Lang): void { for (const [k, b] of this.buttons) setAttr(b, 'aria-pressed', String(k === v)); }
  focus(v: Lang): void { this.buttons.get(v)?.focus(); }
}

/** Yläpalkin vasemman reunan puolipainike: oman kuninkaan kuvake, nimi sekä hoverilla/klikillä avautuva kuvaus. */
export class HudFactionControl {
  readonly el: HTMLElement;
  private btn: HTMLButtonElement;
  private popover: HTMLElement;
  private heading = h('span', { class: 'otsake' });
  private desc = h('p');
  private pinned = false;
  private hovered = false;
  private off = new AbortController();

  constructor(private faction: Faction) {
    const pic = unitPicture('commander', faction);
    this.btn = h('button', {
      type: 'button',
      class: 'puolinappi',
      'aria-expanded': 'false',
      onclick: () => {
        if (this.pinned) { this.pinned = false; this.hovered = false; }
        else this.pinned = true;
        this.sync();
      },
    }, ...(pic ? [pic] : []), h('span', { class: 'puolinimi' }, FACTION_NAMES[faction]));
    this.popover = h('div', { class: 'pergamentti puolikuvaus', role: 'note', hidden: true },
      h('div', { class: 'puolikuvaus-otsikko' }, h('strong', {}, FACTION_NAMES[faction]), this.heading),
      this.desc,
    );
    this.el = h('div', { class: 'hud-puoli' }, this.btn, this.popover);

    const o = { signal: this.off.signal };
    this.el.addEventListener('mouseenter', () => { this.hovered = true; this.sync(); }, o);
    this.el.addEventListener('mouseleave', () => { this.hovered = false; this.sync(); }, o);
    addEventListener('pointerdown', (e) => {
      if ((this.pinned || this.hovered) && e.target instanceof Node && !this.el.contains(e.target)) {
        this.pinned = false;
        this.hovered = false;
        this.sync();
      }
    }, o);
    addEventListener('keydown', (e) => {
      if ((this.pinned || this.hovered) && e.key === 'Escape') {
        this.pinned = false;
        this.hovered = false;
        this.sync();
      }
    }, o);
    this.retranslate();
  }

  private sync(): void {
    const open = this.pinned || this.hovered;
    show(this.popover, open);
    setAttr(this.btn, 'aria-expanded', String(open));
  }

  retranslate(): void {
    const name = FACTION_NAMES[this.faction];
    setAttr(this.btn, 'aria-label', getLang() === 'fi' ? `Puolesi: ${name}` : `Your faction: ${name}`);
    setText(this.heading, tr('Your faction', 'Puolesi'));
    setText(this.desc, `${FACTION_HELP[this.faction]} ${FACTION_TRAITS[this.faction]}`);
  }

  destroy(): void {
    this.off.abort();
  }
}

export interface HudActions {
  faction: Faction;
  speed(v: number): void;
  pause(): void;
  menu(): void;
  cancelAim(): void;
  /** Kumi: tyhjentää §-piirrokset omalta ruudulta. */
  erase(): void;
  centerOn(p: Vec): void;
  /** Ilmoitus hallitusta: valitaan se ja avataan väärentäminen. */
  openPrey(unitId: number, at: Vec): void;
  /** Avaa vihollisen kyyhkyltä poimitun kirjeen. */
  openLetter?(id: number): void;
  /** Hyökkäys omaa kuningasta tai rakennusta vastaan: paikka näytetään pikkukartalla. */
  alarm?(at: Vec): void;
  home(): void;
  quit(): void;
  spectate?: (mode: SpectatorMode, target?: number) => void;
  /** to = vastaanottaja. Puuttuu = ensimmäinen liittolainen. */
  donate?: (what: 'gold' | 'wood', to?: PlayerId) => void;
  audio: AudioSettings;
  setAudio(patch: Partial<AudioSettings>): void;
  onUiHidden?: (hidden: boolean) => void;
}

interface AllyRow { id: PlayerId; name: string; el: HTMLElement; text: HTMLElement; gold: HTMLButtonElement; wood: HTMLButtonElement }

export class Hud {
  readonly top: HTMLElement;
  readonly logBox: HTMLElement;
  readonly cursor = h('div', { class: 'osoitin', hidden: true });
  readonly toast = h('div', { class: 'ilmoitus', role: 'status', hidden: true });
  readonly centerNotice = h('div', { class: 'keski-ilmoitus', role: 'alert', hidden: true });
  /** Viestit yläpalkin alla: tauko ja se, mitä kartalta pitää nyt klikata. */
  readonly signs: HTMLElement;
  private pausedSign: HTMLElement;
  private pausedTitle = h('strong');
  private spectatorSign: HTMLElement;
  private spectatorTitle = h('strong');
  private spectatorText = h('small');
  private spectatorControls = h('div', { class: 'katsoja-napit', hidden: true });
  private spectatorKey = '';
  private spectatorAllowed: SpectatorSettings | null = null;
  private aimSign: HTMLElement;
  private aimCancelBtn: HTMLButtonElement;
  private allyBox: HTMLElement;
  private kings = new KingList();
  /** Rivi kullekin liittolaiselle: nimi ja lahjoitusnapit. Rivit tehdään uudelleen vain, kun liittolaiset vaihtuvat. */
  private allyRows: AllyRow[] = [];
  private allyKey = '';
  private aimText = h('span');
  private aimNote = h('small');
  private time = h('span', { class: 'kello' }, '0:00');
  private climate = new ClimateWidget();
  private pauseBtn: HTMLButtonElement;
  private netPause = false;
  private homeBtn: HTMLButtonElement;
  private menuBtn: HTMLButtonElement;
  private quitBtn: HTMLButtonElement;
  private hideUiBtn: HTMLButtonElement;
  private eraseBtn: HTMLButtonElement;
  private uiHidden = false;
  private speed: SpeedPicker;
  private factionControl: HudFactionControl;
  private audioControl: HudAudioControl;
  private lastAudio: AudioSettings;
  private varatBox: HTMLElement;
  private stockEls: Record<Lack, HTMLElement>;
  private goalBox: HTMLElement;
  private goalNo = h('span', { class: 'numero' });
  private goalTitle = h('strong');
  private goalHow = h('p');
  private goal = 0;
  private skip: HTMLButtonElement;
  private hideGoalsBtn: HTMLButtonElement;
  private lastView: GameView | null = null;
  private sea = false; // Saariston ottelu: talven tekstit puhuvat jääreunuksesta eikä joesta
  private isPaused = false;
  private onlineTabs: LogTabs | null = null;
  private stocks: Record<Lack, HTMLElement> = { gold: h('b'), wood: h('b'), food: h('b') };
  private list = h('ol', { role: 'log', 'aria-live': 'polite', tabindex: '0' });
  private lastLog = -1;
  private logEntries: LogEntry[] = [];
  private logTitle = h('h2');
  private logPanel: HTMLElement;
  private devBox: HTMLElement | null = null;
  private devToggle: (() => void) | null = null;
  private toastUntil = 0;
  private centerNoticeUntil = 0;

  constructor(private act: HudActions) {
    this.lastAudio = { ...act.audio };
    this.pauseBtn = button('', () => act.pause(), { key: GLOBAL_KEYS.pause });
    this.quitBtn = button('', () => act.quit(), { cls: 'lopeta-nappi' });
    show(this.quitBtn, false);
    this.pausedSign = h('div', { class: 'kyltti tauko', role: 'status', hidden: true }, this.pausedTitle); // peliä jatketaan yläpalkin napista
    this.spectatorSign = h('div', { class: 'kyltti katsoja', role: 'status', hidden: true },
      h('div', {}, this.spectatorTitle, this.spectatorText), this.spectatorControls);
    this.aimCancelBtn = button('', () => act.cancelAim());
    this.aimSign = h('div', { class: 'kyltti ohje', role: 'status', hidden: true },
      h('div', {}, this.aimText, this.aimNote), this.aimCancelBtn);
    this.signs = h('div', { class: 'kyltit' }, this.pausedSign, this.spectatorSign, this.aimSign);
    this.allyBox = h('div', { class: 'liittolainen', hidden: true });
    this.speed = new SpeedPicker((v) => act.speed(v));
    this.factionControl = new HudFactionControl(act.faction);
    this.audioControl = new HudAudioControl(this.lastAudio, (p) => act.setAudio(p));
    const stock = (k: Lack): HTMLElement => h('span', { class: 'vara' }, icon(k), this.stocks[k]);
    this.stockEls = { gold: stock('gold'), wood: stock('wood'), food: stock('food') };
    this.varatBox = h('div', { class: 'varat', role: 'group' }, this.stockEls.gold, this.stockEls.wood, this.stockEls.food);
    this.homeBtn = button('', () => act.home(), { key: GLOBAL_KEYS.home, cls: 'piilotettava koti-nappi' });
    this.menuBtn = button('', () => act.menu(), { key: GLOBAL_KEYS.menu });
    this.top = h('header', { class: 'pergamentti revittu ylapalkki' },
      this.factionControl.el, this.varatBox, this.kings.el, this.allyBox, this.climate.el, this.time, this.speed.el, this.pauseBtn, this.audioControl.el,
      this.homeBtn, this.menuBtn, this.quitBtn,
    );
    this.hideUiBtn = button('', () => this.setUiHidden(!this.uiHidden), { cls: 'pergamentti revittu piilota-ui-nappi' });
    this.eraseBtn = button('', () => act.erase(), { cls: 'pergamentti revittu piilota-ui-nappi kumi-nappi' });
    this.eraseBtn.replaceChildren(icon('eraser'));
    this.eraseBtn.disabled = true;
    this.skip = button('', () => { this.goal++; if (this.lastView) this.updateGoal(this.lastView); });
    this.hideGoalsBtn = button('', () => show(this.goalBox, false));
    this.goalBox = h('section', { class: 'pergamentti revittu tavoite', hidden: true },
      h('header', {}, this.goalNo, this.skip, this.hideGoalsBtn),
      this.goalTitle, this.goalHow);
    this.followLog = followEnd(this.list);
    this.logPanel = h('section', { class: 'pergamentti revittu loki' }, this.logTitle, this.list);
    this.logBox = h('div', { class: 'oikea' }, h('div', { class: 'oikea-napit' }, this.eraseBtn, this.hideUiBtn), this.goalBox, this.logPanel);
    this.applyStaticTexts();
    addEventListener('resize', () => this.fitTopBar(), { signal: this.off.signal });
  }

  private applyStaticTexts(): void {
    setTopLabel(this.pauseBtn, this.isPaused ? tr('Resume', 'Jatka') : tr('Pause', 'Tauko'), GLOBAL_KEYS.pause);
    setAttr(this.pauseBtn, 'title', `${tr('Shortcut', 'Pikanäppäin')} ${GLOBAL_KEYS.pause.toUpperCase()}.`);
    setText(this.quitBtn.firstElementChild!, tr('Quit', 'Lopeta'));
    setAttr(this.quitBtn, 'title', tr('Return to the main menu.', 'Palaa alkuvalikkoon.'));
    setText(this.pausedTitle, tr('Paused', 'Tauko'));
    setText(this.spectatorTitle, tr('Spectator mode', 'Katsojatila'));
    setText(this.aimCancelBtn.firstElementChild!, tr('Cancel', 'Peru'));
    for (const row of this.allyRows) this.labelAllyRow(row);
    setAttr(this.time, 'title', tr('Match duration', 'Ottelun kesto'));
    setAttr(this.varatBox, 'aria-label', tr('Resources', 'Varat'));
    setAttr(this.stockEls.gold, 'title', tr('Gold', 'Kulta'));
    setAttr(this.stockEls.wood, 'title', tr('Wood', 'Puu'));
    setAttr(this.stockEls.food, 'title', tr('Food: used and maximum. Farms and main buildings add more.', 'Ruoka: käytössä ja enimmäismäärä. Maatila ja päärakennus tuovat lisää.'));
    setTopLabel(this.homeBtn, tr('Home', 'Koti'), GLOBAL_KEYS.home);
    const spaceKey = tr('Space', 'Välilyönti');
    setAttr(this.homeBtn, 'aria-keyshortcuts', GLOBAL_KEYS.home);
    setAttr(this.homeBtn, 'title', `${tr('Centers on your main building.', 'Näyttää päärakennuksen kartalla.')} ${tr('Shortcut', 'Pikanäppäin')} ${spaceKey}.`);
    setTopLabel(this.menuBtn, tr('Menu', 'Valikko'), GLOBAL_KEYS.menu);
    setAttr(this.menuBtn, 'title', `${tr('Shortcut', 'Pikanäppäin')} Esc.`);
    setText(this.skip.firstElementChild!, tr('Skip', 'Ohita'));
    setAttr(this.skip, 'title', tr('Shows the next goal.', 'Näyttää seuraavan tavoitteen.'));
    setText(this.hideGoalsBtn.firstElementChild!, tr('Hide', 'Piilota'));
    setAttr(this.hideGoalsBtn, 'title', tr('Hides goals for this match.', 'Piilottaa tavoitteet tämän ottelun ajaksi.'));
    setAttr(this.goalBox, 'aria-label', tr('Goal', 'Tavoite'));
    setText(this.logTitle, tr('Events', 'Tapahtumat'));
    setAttr(this.list, 'aria-label', tr('Events', 'Tapahtumat'));
    setAttr(this.logPanel, 'aria-label', tr('Event log', 'Tapahtumaloki'));
    setAttr(this.eraseBtn, 'aria-label', tr('Erase drawings', 'Kumita piirrokset'));
    setAttr(this.eraseBtn, 'title', tr('Erases all drawings (§) from your screen. Your ally still sees them.', 'Kumittaa kaikki piirrokset (§) omalta ruudultasi. Liittolainen näkee ne yhä.'));
    this.updateHideUiButton();
    this.speed.retranslate();
  }

  /** Kumi on himmeä, kun kartalla ei ole piirroksia. */
  setErasable(on: boolean): void { if (this.eraseBtn.disabled === on) this.eraseBtn.disabled = !on; }

  private updateHideUiButton(): void {
    setAttr(this.hideUiBtn, 'aria-pressed', String(this.uiHidden));
    setText(this.hideUiBtn.firstElementChild!, this.uiHidden ? tr('Show UI', 'Näytä UI') : tr('Hide UI', 'Piilota UI'));
    setAttr(this.hideUiBtn, 'title', this.uiHidden
      ? tr('Show hidden HUD elements.', 'Näytä piilotetut käyttöliittymän osat.')
      : tr('Hide non-essential HUD elements.', 'Piilota ei-välttämättömät käyttöliittymän osat.'));
  }

  addTutorialPanel(el: HTMLElement): void {
    this.goalBox.before(el);
    this.kings.hidden = true;
  }

  isUiHidden(): boolean { return this.uiHidden; }

  setUiHidden(on: boolean): void {
    this.uiHidden = on;
    this.updateHideUiButton();
    if (on) this.audioControl.close();
    this.act.onUiHidden?.(on);
  }

  retranslate(): void {
    this.applyStaticTexts();
    const oldAudio = this.audioControl;
    this.audioControl = new HudAudioControl(this.lastAudio, (p) => this.act.setAudio(p));
    oldAudio.el.replaceWith(this.audioControl.el);
    oldAudio.destroy();
    this.onlineTabs?.retranslate();
    this.factionControl.retranslate();
    this.climate.retranslate();
    this.spectatorKey = '';
    this.list.replaceChildren(...this.logEntries.map((e) => this.entry(e)));
    this.followLog();
    if (this.lastView) this.update(this.lastView);
  }

  update(view: GameView): void {
    this.sea = view.mapKind === 'archipelago';
    setText(this.time, formatTime(view.tick));
    this.climate.update(view.climate, this.sea);
    const r = view.resources;
    setText(this.stocks.gold, grouped(Math.floor(r.gold)));
    setText(this.stocks.wood, grouped(Math.floor(r.wood)));
    setText(this.stocks.food, `${r.foodUsed} / ${r.foodCap}`);
    this.stocks.food.parentElement!.classList.toggle('taynna', r.foodCap > 0 && r.foodUsed >= r.foodCap);
    const specLive = view.spectating && (view.result === null || !!view.eliminated);
    show(this.spectatorSign, specLive);
    show(this.pauseBtn, !(this.netPause && view.spectating)); // verkossa katsoja ei voi pysäyttää ottelua
    if (specLive) this.updateSpectatorBar(view);
    show(this.allyBox, view.ally !== null && !view.spectating);
    if (view.ally && !view.spectating) this.updateAllies(view.allies?.length ? view.allies : [view.ally], r);
    this.kings.update(view);
    this.updateGoal(view);
    show(this.factionControl.el, !view.spectating); // katsoja näkee toisen pelaajan varat, joten oma puoli niiden vieressä johtaisi harhaan
    if (view.spectating) show(this.goalBox, false); // katsojalla ei ole omia tavoitteita
    this.fitTopBar();
    const fresh = view.log.filter((e) => e.id > this.lastLog && !(view.spectating && e.msg?.k === 'allyLeft')); // lähtenyt katsoo liittolaisen näkymää, mutta tämä rivi on liittolaiselle
    if (!fresh.length) return;
    // Seurataan uusinta, ellei pelaaja ole itse vierittänyt ylöspäin.
    for (const e of fresh) {
      this.logEntries.push(e);
      this.list.append(this.entry(e));
      this.lastLog = e.id;
      if (e.msg?.k === 'kingFellPlayOn' || e.msg?.k === 'allyKingFell' || e.msg?.k === 'enemyKingFell') this.sayCenter(formatLogMsg(e.msg), 6000); // pelin jatkuminen pitää huomata
      if (e.msg?.k === 'kingAttacked') this.sayCenter(formatLogMsg(e.msg), 4000); // kuninkaan kuolema ratkaisee ottelun
      if ((e.msg?.k === 'kingAttacked' || e.msg?.k === 'buildingAttacked') && e.at) this.act.alarm?.(e.at);
      if (e.tone === 'bad') this.onlineTabs?.warned();
      if (e.msg?.k === 'seaRaid' || e.msg?.k === 'campRaid') this.sayCenter(formatLogMsg(e.msg), 5000); // hyökkäykseen pitää ehtiä varautua
      if (e.msg && e.unitId !== undefined && e.at) this.offer(formatLogMsg(e.msg), e.unitId, e.at);
      if (e.msg?.k === 'noFreeMessengers' || e.msg?.k === 'noFreeCarrier' || e.msg?.k === 'ferryNoShore' || e.msg?.k === 'ferryNoMessenger' || e.msg?.k === 'noShore') this.sayCenter(formatLogMsg(e.msg, undefined, this.sea)); // pelaajan oma käsky ei onnistunut
    }
    while (this.logEntries.length > 50) this.logEntries.shift();
    while (this.list.childElementCount > 50) this.list.firstElementChild!.remove();
    this.followLog();
  }

  private updateGoal(view: GameView): void {
    this.lastView = view;
    this.goal = goalIndex(view, this.goal);
    const g = goalText(view, this.goal);
    setText(this.goalNo, getLang() === 'fi'
      ? `Tavoite ${this.goal + 1} / ${GOAL_COUNT}${g.optional ? ', vapaaehtoinen' : ''}`
      : `Goal ${this.goal + 1} / ${GOAL_COUNT}${g.optional ? ', optional' : ''}`);
    show(this.skip, !!g.optional);
    setText(this.goalTitle, g.title);
    setText(this.goalHow, g.how);
  }
  setQuitVisible(on: boolean): void { show(this.quitBtn, on); }
  setSpectatorAllowed(allowed: SpectatorSettings | null): void {
    this.spectatorAllowed = allowed;
    if (this.lastView) this.updateSpectatorBar(this.lastView);
  }
  private updateSpectatorBar(view: GameView): void {
    const fi = getLang() === 'fi';
    if (!view.ffa) {
      setText(this.spectatorText, tr(
        'You have left the match and are now spectating. You can still use chat.',
        'Lähdit ottelusta ja olet nyt katsojana. Voit yhä kirjoittaa keskusteluun.',
      ));
      show(this.spectatorControls, false);
      return;
    }
    const mode = view.spectateMode ?? 'own';
    const alive = (view.players ?? []).filter((p) => p.alive);
    const targetPlayer = mode === 'follow' ? alive.find((p) => p.id === view.spectateTarget) ?? alive[0] : null;
    const playerFallback = (id: number): string => (fi ? `Pelaaja ${id + 1}` : `Player ${id + 1}`);
    const desc = mode === 'omniscient'
      ? tr('You see the entire map in real time.', 'Näet koko kartan reaaliajassa.')
      : mode === 'follow' && targetPlayer
        ? (fi ? `Seuraat pelaajaa ${shownName(targetPlayer.name) ?? playerFallback(targetPlayer.id)}.` : `Following ${shownName(targetPlayer.name) ?? playerFallback(targetPlayer.id)}.`)
        : tr('You only see your own last map.', 'Näet vain oman viimeisen karttasi.');
    setText(this.spectatorText, desc);
    const allowed = this.spectatorAllowed;
    const modes = allowed ? SPECTATOR_MODES.filter((m) => allowed[m]) : [];
    const showControls = modes.length > 0 && (modes.length > 1 || mode === 'follow');
    show(this.spectatorControls, showControls);
    if (!showControls) return;
    const key = JSON.stringify([getLang(), modes, mode, view.spectateTarget ?? null, alive.map((p) => [p.id, p.name, p.color])]);
    if (key === this.spectatorKey) return;
    this.spectatorKey = key;
    const parts: HTMLElement[] = [];
    if (modes.length > 1) {
      parts.push(h('div', { class: 'ryhma', role: 'group', 'aria-label': tr('Spectator view', 'Katsojatilan näkymä') }, ...modes.map((m) => {
        const b = button(SPECTATOR_MODE_NAMES[m], () => this.act.spectate?.(m, m === 'follow' ? (targetPlayer?.id ?? alive[0]?.id) : undefined), { cls: 'valinta' });
        setAttr(b, 'aria-pressed', String(m === mode));
        return b;
      })));
    }
    if (mode === 'follow' && alive.length > 0) {
      parts.push(h('div', { class: 'katsoja-pelaajat', role: 'group', 'aria-label': tr('Followed player', 'Seurattava pelaaja') }, ...alive.map((p) => {
        const dot = h('span', { class: 'varipiste', style: `background:${PLAYER_COLOR_HEX[p.color % PLAYER_COLOR_HEX.length]}`, 'aria-hidden': 'true' });
        const b = h('button', { type: 'button', onclick: () => this.act.spectate?.('follow', p.id) }, dot, h('span', {}, shownName(p.name) ?? playerFallback(p.id)));
        setAttr(b, 'aria-pressed', String(p.id === targetPlayer?.id));
        return b;
      })));
    }
    this.spectatorControls.replaceChildren(...parts);
  }
  showGoals(on: boolean): void { show(this.goalBox, on); }

  /** Välähdys puuttuvien varojen kohdalla. */
  lacking(what: readonly Lack[]): void {
    for (const k of what) {
      const el = this.stocks[k].parentElement!;
      el.classList.remove('puuttuu');
      void el.offsetWidth; // käynnistää animaation alusta
      el.classList.add('puuttuu');
    }
  }

  private entry(e: LogEntry): HTMLElement {
    const text = e.msg ? formatLogMsg(e.msg, undefined, this.sea) : e.text;
    const inner = [h('time', {}, formatTime(e.tick)), h('span', {}, text)];
    const at = e.at, prey = e.unitId;
    if (at && prey !== undefined) return h('li', { class: e.tone }, h('button', { type: 'button', title: tr('Select and forge', 'Valitse ja väärennä'), onclick: () => this.act.openPrey(prey, at) }, ...inner));
    return h('li', { class: e.tone }, at
      ? h('button', { type: 'button', title: tr('Show location on map', 'Näytä paikka kartalla'), onclick: () => { this.act.centerOn(at); if (e.msg?.k === 'letterFound' || e.msg?.k === 'letterRead') this.act.openLetter?.(e.msg.id); } }, ...inner)
      : h('div', {}, ...inner));
  }

  /** Verkko-ottelu: nopeutta ei voi vaihtaa, ja viestit saavat välilehden tapahtumien viereen. */
  goOnline(chat: ChatBox, sign: HTMLElement): LogTabs {
    const tabs = new LogTabs(this.list, chat);
    this.onlineTabs = tabs;
    this.speed.el.remove();
    this.pausedSign.remove();
    this.signs.prepend(sign);
    this.logTitle.replaceWith(tabs.el);
    this.logPanel.append(chat.el);
    return tabs;
  }
  /** Yksinpelin chat samaan laatikkoon. Nopeus ja tauko jäävät, toisin kuin verkko-ottelussa. */
  goLocal(chat: ChatBox): LogTabs {
    const tabs = new LogTabs(this.list, chat);
    this.onlineTabs = tabs;
    this.logTitle.replaceWith(tabs.el);
    this.logPanel.append(chat.el);
    chat.el.classList.add('yksin');
    return tabs;
  }
  /** Devmoden merkki ja paneelin nappi yläpalkissa. */
  setDev(on: boolean, open: boolean, toggle: () => void): void {
    if (!on) { this.devBox?.remove(); this.devBox = null; this.fitTopBar(); return; }
    if (!this.devBox) {
      const btn = button('dev panel', () => this.devToggle?.(), { cls: 'dev-nappi' });
      this.devBox = h('span', { class: 'dev-ylapalkki' }, h('b', { class: 'dev-merkki' }, 'DEV'), btn);
      this.top.append(this.devBox);
    }
    this.devToggle = toggle;
    const btn = this.devBox.querySelector('button')!;
    setAttr(btn, 'aria-pressed', String(open));
    setAttr(btn, 'title', `${tr('Shortcut', 'Pikanäppäin')} F6.`);
    this.fitTopBar();
  }
  /** Tauko verkko-ottelussa: jäljellä olevat pyynnöt näkyvät napissa. */
  setPauseButton(label: string, enabled: boolean, paused: boolean): void {
    this.netPause = true;
    setTopLabel(this.pauseBtn, label, GLOBAL_KEYS.pause);
    setAttr(this.pauseBtn, 'aria-disabled', String(!enabled));
    setAttr(this.pauseBtn, 'aria-pressed', String(paused)); // korostus kuten yksinpelissä
    this.fitTopBar();
  }
  setSpeed(v: number): void { this.speed.set(v); }

  /** Liittolaisrivit: yhdellä liittolaisella rivi näyttää tilan kuten ennen, useammalla kunkin nimen omalla värillään. */
  private updateAllies(allies: readonly AllyInfo[], r: GameView['resources']): void {
    const key = allies.map((a) => a.id).join(',');
    if (key !== this.allyKey) {
      this.allyKey = key;
      this.allyRows = allies.map((a) => {
        const text = h('span', { class: 'liittolainen-tila' });
        const [gold, wood] = (['gold', 'wood'] as const).map((what) => {
          const b = button('', () => this.act.donate?.(what, a.id));
          b.firstElementChild!.append(h('span', { class: 'maara' }, `+${DONATE_AMOUNT}`), icon(what)); // kuvake sanan sijaan: palkki pysyy yhdellä rivillä
          return b;
        }) as [HTMLButtonElement, HTMLButtonElement];
        return { id: a.id, name: '', el: h('div', { class: 'liittolainen-rivi' }, text, gold, wood), text, gold, wood };
      });
      for (const row of this.allyRows) this.labelAllyRow(row);
      this.allyBox.replaceChildren(...this.allyRows.map((row) => row.el));
      this.allyBox.classList.toggle('monta', allies.length > 1);
    }
    const many = allies.length > 1;
    allies.forEach((a, i) => {
      const row = this.allyRows[i]!;
      const state = a.kingAlive ? tr('Ally', 'Liittolainen')
        : a.linked ? tr('Ally (king dead)', 'Liittolainen (kuningas kuollut)')
          : tr('Ally is out', 'Liittolainen on poissa');
      if (row.name !== (shownName(a.name) ?? '')) { row.name = shownName(a.name) ?? ''; this.labelAllyRow(row); }
      setText(row.text, many && a.name ? shownName(a.name) : state);
      setAttr(row.text, 'title', a.name ? `${state}: ${shownName(a.name)}` : state);
      if (a.color !== undefined) row.text.style.setProperty('--liittolaisvari', PLAYER_COLOR_HEX[a.color % PLAYER_COLOR_HEX.length]!);
      row.el.classList.toggle('yhteys', a.linked);
      show(row.gold, a.linked);
      show(row.wood, a.linked);
      setAttr(row.gold, 'aria-disabled', String(r.gold < DONATE_AMOUNT));
      setAttr(row.wood, 'aria-disabled', String(r.wood < DONATE_AMOUNT));
    });
  }
  private labelAllyRow(row: AllyRow): void {
    const to = row.name;
    for (const [btn, en, fi] of [[row.gold, 'gold', 'kultaa'], [row.wood, 'wood', 'puuta']] as const) {
      const text = tr(`Send ${DONATE_AMOUNT} ${en} to your ally${to ? ` ${to}` : ''}.`, `Lahjoita ${DONATE_AMOUNT} ${fi} liittolaiselle${to ? ` (${to})` : ''}.`);
      setAttr(btn, 'title', text); setAttr(btn, 'aria-label', text);
    }
  }

  /**
   * Yläpalkki mahtuu pikkukartan ja oikean reunan väliin: tiivistetään askel kerrallaan
   * (välit ja pikanäppäimet, nimet kuvakkeiksi, lyhyet nopeudet, Koti-nappi pois, liittolaisten nimet lyhyemmiksi ja
   * äänisäätimet vain valikkoon, lahjoitusnapit kuvakkeiksi, nimet väritäpliksi, sulamisvaroituksesta vain sekunnit, lopulta kahdelle riville).
   * Mitataan vain, kun leveys, kieli tai palkin sisältö muuttuu.
   */
  fitTopBar(force = false): void {
    const row = this.top.parentElement;
    if (!row || !this.top.isConnected) return;
    const thralls = row.parentElement?.querySelector<HTMLElement>('.hallitut:not([hidden])') ?? null;
    let mask = 0;
    for (let i = 0; i < this.top.children.length; i++) if (!(this.top.children[i] as HTMLElement).hidden) mask |= 1 << i;
    const key = `${innerWidth}|${getLang()}|${(this.top.textContent?.length ?? 0) - (this.kings.box.textContent?.length ?? 0)}|${mask}|${this.climate.shape}|${this.allyRows.map((row) => (row.gold.hidden ? 0 : 1)).join('')}|${thralls ? thralls.offsetWidth : 0}`;
    if (!force && key === this.fitKey) return;
    this.fitKey = key;
    // Oikeaan reunaan jää tilaa hallittujen joukkojen listalle, jos se on yläpalkin korkeudella. Mitataan yhden rivin asettelusta:
    // kaksirivinen palkki siirtää listan juuri alleen, ja siitä mitattu varaus pitäisi palkin kahdella rivillä, vaikka se mahtuisi yhdelle.
    this.top.classList.remove(`tiivis-${TOP_BAR_LEVELS}`);
    const right = thralls && thralls.getBoundingClientRect().top < this.top.getBoundingClientRect().bottom ? thralls.offsetWidth + 22 : 10;
    row.style.setProperty('--oikea-vara', `${right}px`);
    const pk = parseFloat(getComputedStyle(row).getPropertyValue('--pk')) || 192;
    const left = parseFloat(getComputedStyle(row).getPropertyValue('--vasen-vara')) || pk + 40;
    const room = row.clientWidth - left - right;
    // Haetaan väljin taso, jolla palkki mahtuu. Jokainen taso vain kaventaa palkkia, joten haku alkaa nykyisestä tasosta:
    // yleensä riittää yksi tai kaksi mittausta. Jokainen mittaus laskee asettelun uudestaan.
    const set = (level: number): void => { for (let i = 1; i <= TOP_BAR_LEVELS; i++) this.top.classList.toggle(`tiivis-${i}`, i <= level); };
    const fits = (level: number): boolean => { set(level); return this.top.scrollWidth <= room; };
    let level = 0;
    while (level < TOP_BAR_LEVELS && this.top.classList.contains(`tiivis-${level + 1}`)) level++;
    if (level === TOP_BAR_LEVELS || fits(level)) { while (level > 0 && fits(level - 1)) level--; }
    else { do level++; while (level < TOP_BAR_LEVELS && !fits(level)); }
    set(level);
    // Kahdelle riville taittunut palkki työntää kyltit ja dev-paneelin alemmas.
    const game = row.parentElement?.parentElement;
    game?.style.setProperty('--ylapalkin-ala', `${Math.ceil(this.top.getBoundingClientRect().bottom - game.getBoundingClientRect().top)}px`);
  }
  private followLog: () => void;
  private fitKey = '';
  private off = new AbortController();
  setAudio(s: AudioSettings): void { this.lastAudio = { ...s }; this.audioControl.sync(s); }
  destroy(): void { this.factionControl.destroy(); this.audioControl.destroy(); this.kings.destroy(); this.off.abort(); }
  setPaused(on: boolean): void {
    this.isPaused = on;
    setAttr(this.pauseBtn, 'aria-pressed', String(on));
    setTopLabel(this.pauseBtn, on ? tr('Resume', 'Jatka') : tr('Pause', 'Tauko'), GLOBAL_KEYS.pause);
    show(this.pausedSign, on);
    this.fitTopBar();
  }
  /** Ohje siitä, mitä kartalta klikataan. null piilottaa sen. */
  setGuide(text: string | null, note = tr('Hold Shift to queue the order, Space to do it first.', 'Shift pohjassa käsky menee jonoon, välilyönti pohjassa jonon edelle.')): void {
    show(this.aimSign, text !== null);
    setText(this.aimNote, note);
    if (text) setText(this.aimText, text);
  }
  say(text: string): void {
    setText(this.toast, text); show(this.toast, true);
    this.toastUntil = performance.now() + Math.max(2600, text.length * 65);
  }
  /** Klikattava ilmoitus automaattihallinnan saaliista. */
  private offer(text: string, unitId: number, at: Vec): void {
    this.toast.replaceChildren(h('button', { type: 'button', onclick: () => { show(this.toast, false); this.toastUntil = 0; this.act.openPrey(unitId, at); } }, text));
    show(this.toast, true);
    this.toastUntil = performance.now() + 9000;
  }
  sayCenter(text: string, ms = 2600): void {
    setText(this.centerNotice, text); show(this.centerNotice, true);
    this.centerNoticeUntil = performance.now() + ms;
    // Paneelin ja oikean laidan ikkunoiden väliin, jos ilmoitus muuten peittäisi niitä.
    const n = this.centerNotice, panel = n.parentElement?.querySelector('.kulma')?.getBoundingClientRect(), side = this.logBox.getBoundingClientRect();
    n.style.left = n.style.maxWidth = '';
    const at = n.getBoundingClientRect(), from = panel && panel.width > 0 && panel.top < at.bottom ? panel.right : 0, end = side.width > 0 && side.top < at.bottom ? side.left : innerWidth;
    if ((at.left < from + 8 || at.right > end - 8) && end - from >= 260) { n.style.left = `${(from + end) / 2}px`; n.style.maxWidth = `${Math.min(680, end - from - 24)}px`; }
  }
  /** Hiiren vieressä oleva teksti nykäisee, kun klikkaus ei kelpaa. */
  nudge(): void {
    this.cursor.classList.remove('nykays');
    void this.cursor.offsetWidth;
    this.cursor.classList.add('nykays');
  }
  /** Teksti hiiren vieressä. Tyhjä lista piilottaa sen. */
  setCursor(lines: readonly { text: string; cls: string }[], sx: number, sy: number): void {
    show(this.cursor, lines.length > 0);
    const now = performance.now();
    if (this.toastUntil && now > this.toastUntil) { show(this.toast, false); this.toastUntil = 0; }
    if (this.centerNoticeUntil && now > this.centerNoticeUntil) { show(this.centerNotice, false); this.centerNoticeUntil = 0; }
    if (!lines.length) return;
    const key = lines.map((l) => l.cls + l.text).join('|');
    if (this.cursor.dataset.key !== key) {
      this.cursor.dataset.key = key;
      this.cursor.replaceChildren(...lines.map((l) => h('span', { class: l.cls }, l.text)));
    }
    const w = this.cursor.offsetWidth, hgt = this.cursor.offsetHeight;
    const x = sx + 18 + w > innerWidth ? sx - w - 12 : sx + 18;
    const y = sy + 20 + hgt > innerHeight ? sy - hgt - 10 : sy + 20;
    this.cursor.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}
