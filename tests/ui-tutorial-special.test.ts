// Erikoisjoukkotutoriaalin käyttöliittymä: valikon kortit, loppuruudun uusintanappi ja se, että erikoisjoukkojen
// pikanäppäimet ja loitsut ovat kiinni ilman vaiheen lupaa ja toimivat luvan kanssa.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { makePermissions } from '../src/sim/tutorial-kit';
import { T, type CommandSpec, type Faction, type OwnView, type SpellKind, type TutorialCommandKey, type TutorialPart, type TutorialPermissions, type TutorialState, type UnitKind } from '../src/sim/types';
import { TutorialChooser } from '../src/ui/menus';
import { retryButton } from '../src/ui/tutorial-ui';

// Kuvia ei piirretä testissä: kuvan osoitteena on joukon nimi.
vi.mock('../src/render/icons', async (real) => ({ ...await real<typeof import('../src/render/icons')>(), unitIcon: (k: UnitKind) => k }));

/** Pieni DOM-korvike: vain se, mitä valikko ja nappi tarvitsevat. */
class FakeEl {
  children: (FakeEl | string)[] = [];
  attrs = new Map<string, string>();
  on = new Map<string, (e: unknown) => void>();
  disabled = false;
  innerHTML = '';
  constructor(readonly tagName: string) {}
  get classes(): string[] { return (this.attrs.get('class') ?? '').split(' ').filter(Boolean); }
  classList = { add: (...c: string[]) => { this.attrs.set('class', [...this.classes, ...c].join(' ')); } };
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  addEventListener(name: string, fn: (e: unknown) => void): void { this.on.set(name, fn); }
  append(...c: (FakeEl | string)[]): void { this.children.push(...c); }
  replaceChildren(...c: (FakeEl | string)[]): void { this.children = c; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.children = [v]; }
  get elements(): FakeEl[] { return this.children.filter((c): c is FakeEl => typeof c !== 'string'); }
  all(test: (e: FakeEl) => boolean): FakeEl[] { return this.elements.flatMap((e) => [...(test(e) ? [e] : []), ...e.all(test)]); }
  cls(c: string): FakeEl[] { return this.all((e) => e.classes.includes(c)); }
  click(): void { this.on.get('click')?.({}); }
}
const fake = (el: HTMLElement): FakeEl => el as unknown as FakeEl;
let appear: (() => void)[] = []; // kuvarivit, jotka odottavat näkyviin tuloa

beforeAll(() => {
  const make = (t: string): FakeEl => new FakeEl(t);
  vi.stubGlobal('document', { createElement: make, createElementNS: (_: string, t: string) => make(t), documentElement: make('html'), body: make('body'), head: make('head'), getElementById: () => make('div') });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private seen: (entries: { isIntersecting: boolean }[], watcher: unknown) => void) {}
    observe(): void { appear.push(() => this.seen([{ isIntersecting: true }], this)); }
    disconnect(): void { /* ei tarvita */ }
  });
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { setLang(DEFAULT_LANG); appear = []; });

describe('tutoriaalin valitsin: Erikoisjoukot', () => {
  const make = (): { chooser: TutorialChooser; started: [Faction, TutorialPart][]; parts: FakeEl[]; cards: FakeEl[]; help: () => string } => {
    const started: [Faction, TutorialPart][] = [];
    const chooser = new TutorialChooser((f, p) => started.push([f, p])), el = fake(chooser.el);
    return { chooser, started, parts: el.cls('valinta'), cards: el.cls('puoli'), help: () => el.all((e) => e.getAttribute('role') === 'status')[0]!.textContent };
  };
  it('korteissa on kummankin puolen neljä omaa joukkoa, ja ohje neuvoo pelaamaan ensin perusteet', () => {
    const want = {
      fi: { name: 'Erikoisjoukot', first: /ensin perusteet/, shared: /kyyhkyn, kentaurin ja kilpimiehen/, cards: ['BruteJätti + Ruutikärry + Manaaja + Lentävä vaunu', 'NobleVakooja + M.O.L.E + Säävelho + Griippiratsastaja'] },
      en: { name: 'Special units', first: /basics first/, shared: /pigeon, centaur and shield bearer/, cards: ['BruteGiant + Powder cart + Necromancer + Flying wagon', 'NobleSpy + M.O.L.E + Weather mage + Griffin rider'] },
    } as const;
    for (const lang of ['fi', 'en'] as const) {
      setLang(lang);
      const { chooser, parts, cards, help } = make();
      parts[1]!.click();
      expect(chooser.current).toBe('special');
      expect(parts.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
      expect(parts[1]!.textContent).toBe(want[lang].name);
      expect(cards.map((c) => c.textContent)).toEqual(want[lang].cards);
      expect(help()).toMatch(want[lang].first);
      expect(help()).toMatch(want[lang].shared);
    }
  });
  it('jokaisesta kortin joukosta on kuva', () => {
    const { parts, cards } = make();
    const pictures = (): (string | null)[][] => { appear.forEach((f) => f()); appear = []; return cards.map((c) => c.cls('kuva').map((k) => k.getAttribute('src'))); };
    expect(pictures()).toEqual([['scout', 'apprentice'], ['scout', 'apprentice']]);
    parts[1]!.click();
    expect(pictures()).toEqual([['giant', 'powderCart', 'necromancer', 'flyingWagon'], ['spy', 'mole', 'weatherMage', 'griffinRider']]);
  });
  it('perusteet ei lupaa erikoisjoukkoja, ja puolen klikkaus aloittaa Erikoisjoukot', () => {
    setLang('fi');
    const { started, parts, cards, help } = make();
    expect(help()).not.toMatch(/erikoisjou/i);
    parts[1]!.click();
    for (const c of cards) c.click();
    expect(started).toEqual([['brute', 'special'], ['noble', 'special']]);
  });
});

describe('hävityn vaiheen uusinta', () => {
  const at = (stepIndex: number, canRetry?: boolean): Pick<TutorialState, 'stepIndex' | 'stepCount' | 'canRetry'> => ({ stepIndex, stepCount: 12, ...(canRetry === undefined ? {} : { canRetry }) });
  const none = (): void => { /* ei käytössä */ };
  it('nappi aloittaa hävitystä vaiheesta, ja teksti kertoo, onko se hyökkäys vai lopputaistelu', () => {
    for (const [lang, attack, finale] of [['fi', 'Yritä hyökkäystä uudestaan', 'Yritä lopputaistelua uudestaan'], ['en', 'Retry the attack', 'Retry the final battle']] as const) {
      setLang(lang);
      const started: number[] = [];
      const buttons = [8, 11].map((step) => fake(retryButton(at(step, true), 'tappio', (s) => started.push(s))!));
      expect(buttons.map((b) => b.textContent)).toEqual([attack, finale]);
      for (const b of buttons) b.click();
      expect(started).toEqual([8, 11]);
    }
  });
  it('nappia ei ole voiton jälkeen, muissa vaiheissa eikä tavallisessa ottelussa', () => {
    expect(retryButton(at(8, true), 'voitto', none)).toBeNull();
    expect(retryButton(at(8, true), 'kesken', none)).toBeNull();
    expect(retryButton(at(8, false), 'tappio', none)).toBeNull();
    expect(retryButton(at(11), 'tappio', none)).toBeNull();
    expect(retryButton(null, 'tappio', none)).toBeNull();
  });
});

describe('erikoisjoukkojen näppäimet noudattavat vaiheen lupia', () => {
  let id = 0;
  const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
    id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false, job: null, carrying: null, followId: null,
    queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: 100, hidden: null, looks: null, thrall: null, ...o,
  });
  interface Bench { key(k: string, shift?: boolean): boolean; sent: CommandSpec[]; said: string[]; picking(): SpellKind | null; aim(): string | null }
  /** Ottelun käskyosa ilman piirtoa: vain ne kentät, joita näppäimet käyttävät. */
  async function bench(units: OwnView[], permissions: TutorialPermissions): Promise<Bench> {
    const { Match } = await import('../src/ui/match');
    const { LineOrders } = await import('../src/ui/line-orders');
    const sent: CommandSpec[] = [], said: string[] = [];
    const none = (): void => { /* ei käytössä */ };
    const m = Object.assign(Object.create(Match.prototype) as object, {
      view: { own: units, buildings: [], spectating: false, climate: undefined, mapKind: 'classic' }, selected: new Set(units.map((u) => u.id)), chosen: [], collected: [], requested: new Map(), wallCrew: new Set(),
      ended: false, menuOpen: false, editor: null, aimMode: null, area: null, placing: null, picking: null, lastAction: null, input: { shift: false }, overlay: {}, lineOrders: new LineOrders(),
      tutorialState: { permissions }, tutorial: null, knownAt: () => T.GRASS,
      game: { command: (s: CommandSpec) => sent.push(s) }, audio: { play: none }, hud: { say: (t: string) => said.push(t) }, refresh: none, reload: none,
    }) as unknown as { handleKey(k: string, shift: boolean): boolean; picking: { type: string; spell?: SpellKind } | null; aimMode: string | null };
    return { sent, said, key: (k, shift = false) => m.handleKey(k, shift), picking: () => m.picking?.spell ?? null, aim: () => m.aimMode };
  }
  const LOCKED = 'Avautuu myöhemmin tutoriaalissa';
  const allow = (cmds: TutorialCommandKey[], spells: SpellKind[] = []): TutorialPermissions => makePermissions([], [], spells, ['move', ...cmds]);

  const orders: [name: string, kind: UnitKind, key: string, shift: boolean, command: TutorialCommandKey, spec: Partial<CommandSpec>][] = [
    ['kilpimuuri', 'shieldBearer', 'x', false, 'shieldWall', { shieldWall: true }],
    ['ansa', 'powderCart', 'k', false, 'trap', { trap: true }],
    ['ansan laukaisijat', 'powderCart', 'k', true, 'trap', { trapAll: true }],
    ['kaivautuminen', 'mole', 'b', false, 'burrow', { burrow: true }],
    ['laskeutuminen', 'griffinRider', 'b', false, 'land', { land: true }],
    ['paikan pitäminen', 'centaur', 'd', false, 'stance', { hold: true }],
  ];
  it.each(orders)('%s', async (_name, kind, key, shift, command, spec) => {
    setLang('fi');
    const shut = await bench([unit(kind)], allow([]));
    expect(shut.key(key, shift)).toBe(true);
    expect([shut.sent, shut.said]).toEqual([[], [LOCKED]]);
    const open = await bench([unit(kind)], allow([command]));
    open.key(key, shift);
    expect(open.said).toEqual([]);
    expect(open.sent).toEqual([expect.objectContaining(spec)]);
  });
  it('M.O.L.E ja griippiratsastaja yhdessä: yksi käsky molemmille, kun kummallakin on lupa', async () => {
    const open = await bench([unit('mole'), unit('griffinRider')], allow(['burrow', 'land']));
    open.key('b');
    expect(open.sent).toEqual([expect.objectContaining({ burrow: true, land: true })]);
  });
  it('lentävä vaunu ampuu kohtaan (G), kun hyökkääminen on auki', async () => {
    setLang('fi');
    const shut = await bench([unit('flyingWagon')], allow([])), open = await bench([unit('flyingWagon')], allow(['attack']));
    shut.key('g'); open.key('g');
    expect([shut.aim(), shut.said]).toEqual([null, [LOCKED]]);
    expect([open.aim(), open.said]).toEqual(['ground', []]);
  });

  const spells: [UnitKind, string, SpellKind][] = [
    ['weatherMage', 'j', 'iceBridge'], ['weatherMage', 'u', 'fog'], ['weatherMage', 'n', 'mud'], ['weatherMage', 'w', 'headwind'], ['weatherMage', 'k', 'lightning'],
    ['necromancer', 'j', 'raiseDead'], ['necromancer', 'u', 'corpseBlast'], ['necromancer', 'n', 'deadMemory'],
  ];
  it.each(spells)('%s, näppäin %s: %s', async (kind, key, spell) => {
    setLang('fi');
    const others = spells.map(([, , s]) => s).filter((s) => s !== spell);
    const shut = await bench([unit(kind)], allow([], others)), open = await bench([unit(kind)], allow([], [spell]));
    shut.key(key); open.key(key);
    expect([shut.picking(), shut.said]).toEqual([null, [LOCKED]]);
    expect([open.picking(), open.said]).toEqual([spell, []]);
  });
  it('automaattinosto (Shift+C) avautuu nostoloitsun kanssa', async () => {
    setLang('fi');
    const shut = await bench([unit('necromancer')], allow([], ['corpseBlast'])), open = await bench([unit('necromancer')], allow([], ['raiseDead']));
    shut.key('c', true); open.key('c', true);
    expect([shut.sent, shut.said]).toEqual([[], [LOCKED]]);
    expect(open.sent).toEqual([expect.objectContaining({ autocast: { spell: 'raiseDead', on: true } })]);
  });
  it('kaukainen käsky pyytää kyyhkyä vain, kun kyyhkyt on avattu; tilannekysely ei koskaan', async () => {
    const order = async (cmds: TutorialCommandKey[], key: string): Promise<CommandSpec> => {
      const b = await bench([unit('archer', { live: false })], allow(cmds));
      b.key(key);
      return b.sent[0]!;
    };
    expect((await order(['stop'], 's')).pigeon).toBeUndefined();
    expect((await order(['stop', 'pigeon'], 's')).pigeon).toBe(true);
    expect((await order(['query', 'pigeon'], 'c')).pigeon).toBeUndefined();
  });
});
