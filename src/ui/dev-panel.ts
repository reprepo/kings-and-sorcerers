// Devmoden paneeli: siirrettävä ikkuna, jossa on välilehdet. Kaikki devmoden toiminnot ovat täällä.
import { dayPhaseLabel, seasonName, tr, weatherLabel } from '../i18n';
import { devBuildings, devUnits } from '../sim/game';
import type { BuildingKind, DevClimate, GameView, PlayerId, Season, UnitKind, Weather } from '../sim/types';
import { addBarIndicator, button, h, setAttr, setText, show } from './dom';
import { inkMatchButtons } from './ink';
import { DEV_SPEEDS, type DevTab, type DevToggle, type LocalSession } from './local';
import { formatTime } from './logic';
import { BUILDING_NAMES, KIND_NAMES } from './names';

export type DevTool = 'units' | 'building' | 'remove' | 'kill' | 'heal' | 'teleport' | 'give';
export interface DevPanelActions {
  toggle(t: DevToggle): void;
  tool(t: DevTool): void;
  resources(owner: PlayerId, gold: number, wood: number): void;
  climate(change: DevClimate | null): void;
  speed(v: number | null): void;
  pause(): void;
  stepOnce(): void;
  finish(won: boolean): void;
  seat(id: PlayerId): void;
  thoughts(id: PlayerId | null): void;
  save(): void;
  load(id: number): void;
  removeSave(id: number): void;
  close(): void;
}
export interface DevPanelView { view: GameView; tool: DevTool | null; selected: number; paused: boolean; ended: boolean }

const TABS: readonly DevTab[] = ['sight', 'units', 'economy', 'world', 'players', 'saves'];
const SEASONS: readonly Season[] = ['summer', 'autumn', 'winter', 'spring'];
const WEATHERS: readonly Weather[] = ['clear', 'fog', 'snow'];
const tabName = (t: DevTab): string => ({
  sight: tr('Vision', 'Näkyvyys'), units: tr('Units', 'Joukot'), economy: tr('Economy', 'Talous'),
  world: tr('World', 'Maailma'), players: tr('Players', 'Pelaajat'), saves: tr('Saves', 'Tallennukset'),
})[t];

export class DevPanel {
  readonly el: HTMLElement;
  private body = h('div', { class: 'dev-sisus' });
  private tabs = h('div', { class: 'dev-valilehdet', role: 'group' });
  private foldBtn!: HTMLButtonElement;
  private watch: (() => void)[] = []; // päivittävät avoimen välilehden
  private now: DevPanelView;
  private key = '';
  private off = new AbortController();

  constructor(private s: LocalSession, private act: DevPanelActions, first: DevPanelView) {
    this.now = first;
    this.el = h('section', { class: 'pergamentti revittu dev-paneeli' });
    inkMatchButtons(this.el); // napit musteella kuten ottelun muissa paneeleissa, myös välilehden vaihtuessa
    this.build();
    const keep = (): void => this.place();
    addEventListener('resize', keep, { signal: this.off.signal });
  }
  destroy(): void { this.off.abort(); this.el.remove(); }
  retranslate(): void { this.build(); }

  private build(): void {
    const { panel } = this.s;
    setAttr(this.el, 'aria-label', 'Dev panel');
    this.foldBtn = button('', () => { panel.folded = !panel.folded; this.fold(); }, { cls: 'dev-pieni' });
    const head = h('header', { class: 'dev-otsikko' }, h('strong', {}, 'Dev panel'), this.foldBtn,
      button('×', () => this.act.close(), { cls: 'dev-pieni', help: tr('Close', 'Sulje'), key: 'F6' }));
    setText(head.lastElementChild!.firstElementChild!, '×');
    head.addEventListener('pointerdown', (e) => this.drag(e, head));
    this.tabs.replaceChildren(...TABS.map((t) => {
      const b = button(tabName(t), () => { panel.tab = t; this.fill(); }, { cls: 'valinta' });
      b.dataset.tab = t;
      return b;
    }));
    this.el.replaceChildren(head, this.tabs, this.body);
    this.fill();
    this.fold();
    this.place();
  }
  private fold(): void {
    const on = this.s.panel.folded;
    show(this.tabs, !on); show(this.body, !on);
    setText(this.foldBtn.firstElementChild!, on ? '+' : '–');
    setAttr(this.foldBtn, 'title', on ? tr('Expand', 'Avaa') : tr('Collapse', 'Pienennä'));
    setAttr(this.foldBtn, 'aria-expanded', String(!on));
    this.place();
  }
  /** Paneeli pysyy ruudulla, vaikka ikkuna pienenee. */
  private place(): void {
    const { panel } = this.s;
    if (panel.x === null || panel.y === null) return; // oletuspaikka tulee tyyleistä
    this.el.style.maxHeight = `${innerHeight - 16}px`;
    const w = this.el.offsetWidth || 320, x = Math.max(0, Math.min(innerWidth - w, panel.x));
    const y = Math.max(0, Math.min(innerHeight - 8 - (this.el.offsetHeight || 32), panel.y)); // koko sisältö näkyvissä vierittämättä
    this.el.style.left = `${x}px`; this.el.style.top = `${y}px`; this.el.style.right = 'auto';
  }
  private drag(e: PointerEvent, head: HTMLElement): void {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return;
    const r = this.el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, end = new AbortController();
    head.setPointerCapture(e.pointerId);
    e.preventDefault();
    head.addEventListener('pointermove', (m) => { this.s.panel.x = m.clientX - dx; this.s.panel.y = m.clientY - dy; this.place(); }, { signal: end.signal });
    for (const type of ['pointerup', 'pointercancel'] as const) head.addEventListener(type, () => end.abort(), { signal: end.signal });
  }

  update(now: DevPanelView): void {
    this.now = now;
    const key = this.contentKey();
    // Kenttää ei vaihdeta kesken kirjoittamisen tai valinnan.
    const busy = this.body.contains(document.activeElement) && (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement);
    if (key !== this.key && !busy) this.fill();
    else for (const w of this.watch) w();
  }
  /** Muuttuu, kun välilehden osat pitää tehdä uudestaan eikä pelkkä arvojen päivitys riitä. */
  private contentKey(): string {
    const { s } = this;
    return [s.panel.tab, s.seat, s.saves.map((x) => x.id).join(), s.dev.players().map((p) => Number(p.playing)).join(''), this.now.ended].join('|');
  }

  // ---- Osat ----
  private toggle(t: DevToggle, label: string, help: string, key?: string): HTMLButtonElement {
    const b = button(label, () => this.act.toggle(t), { help, cls: 'dev-kytkin', ...(key ? { key } : {}) });
    addBarIndicator(b);
    this.watch.push(() => setAttr(b, 'aria-pressed', String(this.s.toggles[t])));
    return b;
  }
  private choice(label: string, on: () => boolean, click: () => void, help = ''): HTMLButtonElement {
    const b = button(label, click, { cls: 'valinta', help });
    this.watch.push(() => setAttr(b, 'aria-pressed', String(on())));
    return b;
  }
  private group(title: string, ...parts: HTMLElement[]): HTMLElement {
    return h('div', { class: 'dev-ryhma' }, h('span', { class: 'otsake' }, title), h('div', { class: 'dev-rivi' }, ...parts));
  }
  private select<T extends string>(label: string, options: readonly { value: T; text: string }[], value: T, change: (v: T) => void): HTMLElement {
    const el = h('select', { 'aria-label': label }, ...options.map((o) => h('option', { value: o.value }, o.text)));
    el.value = value;
    el.addEventListener('change', () => { change(el.value as T); el.blur(); });
    return h('label', { class: 'dev-kentta' }, h('span', {}, label), el);
  }
  private number(label: string, value: number, change: (v: number) => void, min: number, max: number): HTMLElement {
    const el = h('input', { type: 'number', min: String(min), max: String(max), step: '1', 'aria-label': label });
    el.value = String(value);
    el.addEventListener('input', () => { const v = Math.round(Number(el.value)); if (Number.isFinite(v)) change(Math.max(min, Math.min(max, v))); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') el.blur(); });
    return h('label', { class: 'dev-kentta' }, h('span', {}, label), el);
  }
  private owner(): PlayerId { return this.s.panel.owner ?? this.s.seat; }
  private ownerSelect(label: string): HTMLElement {
    const list = this.s.dev.players().filter((p) => p.playing);
    if (!list.some((p) => p.id === this.owner())) this.s.panel.owner = null;
    return this.select(label, list.map((p) => ({ value: String(p.id), text: this.s.label(p.id) })), String(this.owner()), (v) => { this.s.panel.owner = Number(v) as PlayerId; this.fill(); });
  }
  private toolButton(t: DevTool, label: string, help: string): HTMLButtonElement { return this.choice(label, () => this.now.tool === t, () => this.act.tool(t), help); }

  // ---- Välilehdet ----
  private fill(): void {
    this.watch = [];
    this.key = this.contentKey();
    const { tab } = this.s.panel;
    for (const b of this.tabs.children) setAttr(b, 'aria-pressed', String((b as HTMLElement).dataset.tab === tab));
    this.body.replaceChildren(...(this.now.ended && tab !== 'saves'
      ? [h('p', {}, tr('The match has ended. You can return to a saved state.', 'Ottelu on päättynyt. Voit palata tallennukseen.'))]
      : this[tab]()));
    for (const w of this.watch) w();
    this.place();
  }

  private sight(): HTMLElement[] {
    const { s } = this, bots = s.bots.filter((b) => b.seat !== s.seat);
    return [
      h('div', { class: 'dev-pino' },
        this.toggle('reveal', tr('Whole map visible', 'Koko kartta näkyviin'), tr('Shows the true terrain and all units and buildings live.', 'Näyttää oikean maaston ja kaikki joukot ja rakennukset reaaliajassa.'), 'F7'),
        this.toggle('contact', tr('Orders arrive instantly', 'Käskyt perille heti'), tr('All your units are in contact. No messengers needed.', 'Kaikki omat joukot ovat yhteydessä. Viestinviejiä ei tarvita.')),
        this.toggle('lies', tr('Show errors on my map', 'Näytä oman kartan virheet'), tr('Red = forged, orange = outdated.', 'Punainen = väärennetty, oranssi = vanhentunut.')),
        this.toggle('debug', tr('Debug info', 'Tekniset tiedot'), tr('Frame rate, step time, unit count and the thing under the cursor.', 'Ruutunopeus, askeleen kesto, joukkojen määrä ja hiiren alla oleva kohde.'))),
      ...(bots.length ? [this.group(tr("Bot's thoughts", 'Botin ajatukset'),
        this.choice(tr('Off', 'Ei'), () => s.thoughts === null, () => this.act.thoughts(null)),
        ...bots.map((b) => this.choice(s.label(b.seat), () => s.thoughts === b.seat, () => this.act.thoughts(b.seat))))] : []),
    ];
  }

  private units(): HTMLElement[] {
    const { s } = this, { panel } = s, p = s.player(this.owner()), sea = this.now.view.mapKind === 'archipelago';
    const kinds = devUnits(p.faction, sea), houses = devBuildings(sea);
    if (!kinds.includes(panel.unit as UnitKind)) panel.unit = kinds[0]!;
    if (!houses.includes(panel.building as BuildingKind)) panel.building = houses[0]!;
    const note = h('p', { class: 'dev-ohje' });
    this.watch.push(() => setText(note, panel.target === 'click'
      ? tr('Choose an action, then click a unit or building of any player.', 'Valitse toiminto ja klikkaa kenen tahansa joukkoa tai rakennusta.')
      : tr(`Acts on the selection (${this.now.selected}).`, `Koskee valittuja (${this.now.selected}).`)));
    const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
    return [
      this.ownerSelect(tr('Owner', 'Omistaja')),
      h('div', { class: 'dev-rivi' },
        this.select(tr('Unit', 'Joukko'), kinds.map((k) => ({ value: k, text: cap(KIND_NAMES[k][0]) })), panel.unit as UnitKind, (v) => { panel.unit = v; }),
        this.number(tr('Count', 'Määrä'), panel.count, (v) => { panel.count = v; }, 1, 200),
        this.toolButton('units', tr('Spawn', 'Luo'), tr('Then click the map.', 'Klikkaa sitten karttaa.'))),
      h('div', { class: 'dev-rivi' },
        this.select(tr('Building', 'Rakennus'), houses.map((k) => ({ value: k, text: BUILDING_NAMES[k] })), panel.building as BuildingKind, (v) => { panel.building = v; }),
        this.toolButton('building', tr('Place', 'Rakenna'), tr('Then click the map. The building is finished at once.', 'Klikkaa sitten karttaa. Rakennus on heti valmis.'))),
      this.group(tr('Edit', 'Muokkaa'),
        this.choice(tr('Click on map', 'Klikkaa kartalta'), () => panel.target === 'click', () => { panel.target = 'click'; this.update(this.now); }),
        this.choice(tr('Selection', 'Valitut'), () => panel.target === 'selected', () => { panel.target = 'selected'; this.update(this.now); })),
      h('div', { class: 'dev-rivi' },
        this.toolButton('remove', tr('Delete', 'Poista'), tr('Removes without a death.', 'Katoaa ilman kuolemaa.')),
        this.toolButton('kill', tr('Kill', 'Tapa'), tr('Dies or is destroyed as in battle.', 'Kuolee tai tuhoutuu kuten taistelussa.')),
        this.toolButton('heal', tr('Heal', 'Paranna'), tr('Full hit points.', 'Täydet kestopisteet.')),
        this.toolButton('teleport', tr('Teleport', 'Siirrä'), tr('Moves units at once. Click a unit, then the destination.', 'Siirtää joukot heti. Klikkaa joukkoa ja sitten paikkaa.')),
        this.toolButton('give', tr('Give to owner', 'Anna omistajalle'), tr('Changes the owner to the player chosen above.', 'Vaihtaa omistajaksi yllä valitun pelaajan.'))),
      note,
    ];
  }

  private economy(): HTMLElement[] {
    const { panel } = this.s, give = (sign: number) => () => this.act.resources(this.owner(), sign * panel.gold, sign * panel.wood);
    return [
      this.ownerSelect(tr('Player', 'Pelaaja')),
      h('div', { class: 'dev-rivi' },
        this.number(tr('Gold', 'Kulta'), panel.gold, (v) => { panel.gold = v; }, 0, 1_000_000),
        this.number(tr('Wood', 'Puu'), panel.wood, (v) => { panel.wood = v; }, 0, 1_000_000),
        button(tr('Add', 'Lisää'), give(1)), button(tr('Take', 'Vähennä'), give(-1))),
      h('span', { class: 'otsake' }, tr('Only for you', 'Vain sinulle')),
      h('div', { class: 'dev-pino' },
        this.toggle('free', tr('Everything is free', 'Kaikki on ilmaista'), tr('Building, training and upgrades cost nothing, and the food limit does not stop you.', 'Rakentaminen, koulutus ja päivitykset eivät maksa, eikä ruokaraja estä.')),
        this.toggle('fastBuild', tr('Instant building', 'Välitön rakentaminen'), tr('A site is finished as soon as it is started.', 'Työmaa valmistuu heti, kun se aloitetaan.')),
        this.toggle('fastTrain', tr('Instant training and upgrades', 'Välitön koulutus ja päivitys'), tr('Training and upgrades finish at once.', 'Koulutus ja päivitykset valmistuvat heti.')),
        this.toggle('god', tr('Invulnerable', 'Kuolemattomuus'), tr('Your units and buildings take no damage.', 'Joukot ja rakennukset eivät ota vahinkoa.')),
        this.toggle('mana', tr('Infinite mana', 'Loputon mana'), tr("Your sorcerers' mana is always full.", 'Velhojen mana on aina täynnä.'))),
    ];
  }

  private world(): HTMLElement[] {
    const { s } = this, c = (): GameView['climate'] => this.now.view.climate;
    return [
      this.group(tr('Season', 'Kausi'), ...SEASONS.map((v) => this.choice(seasonName(v), () => c()?.season === v, () => this.act.climate({ season: v })))),
      this.group(tr('Time of day and weather', 'Vuorokausi ja sää'),
        this.choice(dayPhaseLabel('day'), () => c()?.isNight === false, () => this.act.climate({ night: false })),
        this.choice(dayPhaseLabel('night'), () => c()?.isNight === true, () => this.act.climate({ night: true })),
        ...WEATHERS.map((v) => this.choice(weatherLabel(v), () => c()?.weather === v, () => this.act.climate({ weather: v })))),
      h('div', { class: 'dev-rivi' }, button(tr("Return to the match's own clock", 'Palauta ottelun oma kello'), () => this.act.climate(null))),
      this.group(tr('Speed', 'Nopeus'),
        this.choice(tr('Own', 'Oma'), () => s.speed === null, () => this.act.speed(null), tr('The speed chosen in the top bar.', 'Yläpalkista valittu nopeus.')),
        ...DEV_SPEEDS.map((v) => this.choice(`${v}×`, () => s.speed === v, () => this.act.speed(v)))),
      h('div', { class: 'dev-rivi' },
        this.choice(tr('Pause', 'Tauko'), () => this.now.paused, () => this.act.pause()),
        button(tr('One step', 'Yksi askel'), () => this.act.stepOnce(), { key: 'F8', help: tr('Pauses and advances the game by one step.', 'Pysäyttää pelin ja vie sitä yhden askeleen eteenpäin.') })),
      h('div', { class: 'dev-pino' },
        this.toggle('botsOff', tr('Opponents stopped', 'Vastustajat pysäytetty'), tr('Bots and the practice enemy give no orders.', 'Botit ja harjoitusvihollinen eivät anna käskyjä.')),
        this.toggle('endless', tr('Match does not end', 'Ottelu ei pääty'), tr('The match goes on even when kings die.', 'Ottelu jatkuu, vaikka kuninkaat kuolevat.'))),
      h('div', { class: 'dev-rivi' }, button(tr('Win', 'Voita'), () => this.act.finish(true)), button(tr('Lose', 'Häviä'), () => this.act.finish(false))),
    ];
  }

  private players(): HTMLElement[] {
    const { s } = this;
    return [
      h('p', { class: 'dev-ohje' }, tr("Take over a bot's side: you see its map and command its units. The bot waits until you leave.", 'Ota botin puoli: näet sen kartan ja käsket sen joukkoja. Botti odottaa, kunnes poistut.')),
      h('ul', { class: 'dev-lista' }, ...s.dev.players().map((p) => {
        const on = p.id === s.seat;
        const b = button(on ? tr('In control', 'Ohjaat tätä') : tr('Switch', 'Vaihda'), () => this.act.seat(p.id), { cls: 'valinta' });
        b.disabled = on || !p.seat || !p.playing;
        setAttr(b, 'aria-pressed', String(on));
        return h('li', {}, h('span', {}, `${s.label(p.id)}${p.playing ? '' : tr(', out', ', pudonnut')}`), b);
      })),
    ];
  }

  private saves(): HTMLElement[] {
    const { s } = this, add = button(tr('Save state', 'Tallenna tila'), () => this.act.save(), { key: 'F9' });
    add.disabled = this.now.ended;
    return [
      h('div', { class: 'dev-rivi' }, add),
      s.saves.length
        ? h('ul', { class: 'dev-lista' }, ...[...s.saves].reverse().map((x) => h('li', {},
          h('span', {}, `${x.id}. ${formatTime(x.tick)}${x.seat === s.home ? '' : `, ${s.label(x.seat)}`}`),
          button(tr('Restore', 'Palauta'), () => this.act.load(x.id)),
          button('×', () => this.act.removeSave(x.id), { cls: 'dev-pieni', help: tr('Delete save', 'Poista tallennus') }))))
        : h('p', { class: 'dev-ohje' }, tr('No saves yet. Saves last until the match is closed.', 'Ei tallennuksia. Tallennukset säilyvät ottelun ajan.')),
      ...(s.saves.length ? [h('p', { class: 'dev-ohje' }, tr('F10 restores the latest save.', 'F10 palauttaa viimeisimmän.'))] : []),
    ];
  }
}
