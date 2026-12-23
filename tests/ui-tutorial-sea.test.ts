// Saaristotutoriaalin käyttöliittymä: valikon valitsin Perusteet / Erikoisjoukot / Saaristo, opastuskortin vapaaehtoinen kohta,
// loppuruudun "Yritä lopputaistelua uudestaan" ja lukitut laiva- ja ilmatuotteet paneeleissa.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { createTutorial } from '../src/sim/game';
import { SEA_FINALE, SEA_STEP_COUNT, seaPermissions, seaStep } from '../src/sim/tutorial-sea';
import type { ClimateView, Faction, TutorialPart, TutorialState } from '../src/sim/types';
import { ClimateWidget } from '../src/ui/climate-hud';
import { productsOf } from '../src/ui/economy';
import { EndScreen, TutorialChooser } from '../src/ui/menus';
import { TutorialPanel, lostFinale } from '../src/ui/tutorial-ui';

/** Pieni DOM-korvike: vain se, mitä valikko, loppuruutu ja opastuskortti tarvitsevat. */
class FakeEl {
  children: (FakeEl | string)[] = [];
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  on = new Map<string, (e: unknown) => void>();
  hidden = false;
  disabled = false;
  title = '';
  innerHTML = '';
  parentElement: FakeEl | null = null;
  constructor(readonly tagName: string) {}
  private set(cls: Iterable<string>): void { this.attrs.set('class', [...new Set(cls)].join(' ')); }
  get classes(): string[] { return (this.attrs.get('class') ?? '').split(' ').filter(Boolean); }
  classList = {
    add: (...c: string[]) => this.set([...this.classes, ...c]),
    contains: (c: string) => this.classes.includes(c),
    toggle: (c: string, yes: boolean) => this.set(yes ? [...this.classes, c] : this.classes.filter((x) => x !== c)),
  };
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  setAttributeNS(_ns: string, k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  addEventListener(name: string, fn: (e: unknown) => void): void { this.on.set(name, fn); }
  append(...c: (FakeEl | string)[]): void { for (const x of c) if (typeof x !== 'string') x.parentElement = this; this.children.push(...c); }
  replaceChildren(...c: (FakeEl | string)[]): void { this.children = []; this.append(...c); }
  querySelector(): null { return null; }
  querySelectorAll(): FakeEl[] { return []; }
  focus(): void { focused = this; }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.children = [v]; }
  get elements(): FakeEl[] { return this.children.filter((c): c is FakeEl => typeof c !== 'string'); }
  get firstElementChild(): FakeEl { return this.elements[0]!; }
  get lastElementChild(): FakeEl { return this.elements.at(-1)!; }
  all(test: (e: FakeEl) => boolean): FakeEl[] { return this.elements.flatMap((e) => [...(test(e) ? [e] : []), ...e.all(test)]); }
  cls(c: string): FakeEl[] { return this.all((e) => e.classes.includes(c)); }
  get buttons(): FakeEl[] { return this.all((e) => e.tagName === 'button'); }
  click(): void { this.on.get('click')?.({}); }
}
let focused: FakeEl | null = null;
const fake = (el: HTMLElement): FakeEl => el as unknown as FakeEl;

beforeAll(() => {
  const make = (t: string): FakeEl => new FakeEl(t);
  vi.stubGlobal('document', { createElement: make, createElementNS: (_: string, t: string) => make(t), documentElement: make('html'), body: make('body'), head: make('head'), getElementById: () => make('div') });
  vi.stubGlobal('HTMLButtonElement', class {});
  vi.stubGlobal('IntersectionObserver', class { observe(): void { /* kuvia ei piirretä testissä */ } disconnect(): void { /* samoin */ } });
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { setLang(DEFAULT_LANG); focused = null; });

describe('tutoriaalin valitsin', () => {
  const make = (): { chooser: TutorialChooser; el: FakeEl; started: [Faction, TutorialPart][]; parts: FakeEl[]; cards: FakeEl[] } => {
    const started: [Faction, TutorialPart][] = [];
    const chooser = new TutorialChooser((f, p) => started.push([f, p])), el = fake(chooser.el);
    return { chooser, el, started, parts: el.cls('valinta'), cards: el.cls('puoli') };
  };
  const pressed = (parts: FakeEl[]): (string | null)[] => parts.map((b) => b.getAttribute('aria-pressed'));

  it('oletus on Perusteet, ja valitsin on nimetty ryhmä', () => {
    setLang('fi');
    const { chooser, el, parts, cards } = make();
    expect(chooser.current).toBe('basics');
    expect(parts.map((b) => b.textContent)).toEqual(['Perusteet', 'Erikoisjoukot', 'Saaristo']);
    expect(pressed(parts)).toEqual(['true', 'false', 'false']);
    const groups = el.all((e) => e.getAttribute('role') === 'group');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Valitse tutoriaali', 'Valitse puolesi']);
    expect(cards.map((c) => c.textContent)).toEqual(['BruteTiedustelija + Velhon oppilas', 'NobleTiedustelija + Velhon oppilas']);
  });
  it('Saaristo vaihtaa kuvauksen ja korttien erikoisjoukot, ja paluu palauttaa ne', () => {
    for (const [lang, sea] of [['fi', ['BruteTulilaiva + Lentävä vaunu', 'NobleSukellusvene']], ['en', ['BruteFire ship + Flying wagon', 'NobleSubmarine']]] as const) {
      setLang(lang);
      const { chooser, el, parts, cards } = make();
      const help = (): string => el.all((e) => e.getAttribute('role') === 'status')[0]!.textContent;
      const basics = { help: help(), cards: cards.map((c) => c.textContent) };
      parts[2]!.click();
      expect(chooser.current).toBe('sea');
      expect(pressed(parts)).toEqual(['false', 'false', 'true']);
      expect(cards.map((c) => c.textContent)).toEqual(sea);
      expect(help()).not.toBe(basics.help);
      parts[0]!.click();
      expect({ help: help(), cards: cards.map((c) => c.textContent) }).toEqual(basics);
    }
  });
  it('puolen klikkaus aloittaa valitun tutoriaalin', () => {
    const { started, parts, cards } = make();
    cards[0]!.click();
    parts[2]!.click();
    cards[0]!.click();
    cards[1]!.click();
    expect(started).toEqual([['brute', 'basics'], ['brute', 'sea'], ['noble', 'sea']]);
  });
  it('kohdistus menee valittuun tutoriaaliin, ja odotuksen ajan vain puolet ovat estettyjä', () => {
    const { chooser, parts, cards } = make();
    chooser.set('sea');
    chooser.focus();
    expect(focused).toBe(parts[2]);
    chooser.disable(true);
    expect([...parts, ...cards].map((b) => b.disabled)).toEqual([false, false, false, true, true]);
  });
});

describe('lopputaistelu uudestaan', () => {
  const at = (stepIndex: number): Pick<TutorialState, 'stepIndex' | 'stepCount'> => ({ stepIndex, stepCount: SEA_STEP_COUNT });
  it('tarjotaan vain, kun viimeinen vaihe hävitään', () => {
    expect(lostFinale(at(SEA_FINALE), 'tappio')).toBe(true);
    expect(lostFinale(at(SEA_FINALE), 'voitto')).toBe(false);
    expect(lostFinale(at(SEA_FINALE - 1), 'tappio')).toBe(false);
    expect(lostFinale(null, 'tappio')).toBe(false);
  });
  it('aloittaa suoraan lopputaistelusta samalla puolella', () => {
    for (const f of ['noble', 'brute'] as const) {
      const g = createTutorial(f, 'sea', SEA_FINALE);
      expect(g.tutorialState()).toMatchObject({ stepIndex: SEA_FINALE, stepCount: SEA_STEP_COUNT, stepId: 'final_battle' });
      expect(g.view()).toMatchObject({ faction: f, mapKind: 'archipelago', mapSize: 100, result: null });
    }
  });
  it('nappi on loppuruudussa ensimmäisenä ja saa kohdistuksen; muuten ensimmäinen on Näytä oikea kartta', () => {
    setLang('fi');
    const btn = (text: string): HTMLButtonElement => { const b = new FakeEl('button'); b.append(text); return b as unknown as HTMLButtonElement; };
    const end = (first: HTMLButtonElement | null): FakeEl => {
      const e = new EndScreen({ title: 'Tappio', tone: 'tappio', reason: '', tick: 0, seed: 'S', faction: 'noble', reveal: () => [], actions: [btn('Pelaa tutoriaali uudestaan'), btn('Alkuvalikkoon')], first });
      e.focus();
      return fake(e.el);
    };
    expect(end(btn('Yritä lopputaistelua uudestaan')).buttons.map((b) => b.textContent))
      .toEqual(['Yritä lopputaistelua uudestaan', 'Näytä oikea kartta', 'Pelaa tutoriaali uudestaan', 'Alkuvalikkoon']);
    expect(focused!.textContent).toBe('Yritä lopputaistelua uudestaan');
    expect(end(null).buttons[0]!.textContent).toBe('Näytä oikea kartta');
    expect(focused!.textContent).toBe('Näytä oikea kartta');
  });
});

describe('yläpalkin vuodenaika', () => {
  it('lumikuvake muuttaa palkin sovituksen avainta, vaikka "Autumn" ja "Winter" ovat yhtä pitkiä', () => {
    const svg = vi.spyOn(FakeEl.prototype, 'firstElementChild', 'get').mockImplementation(() => new FakeEl('svg')); // innerHTML ei luo lapsia
    const widget = new ClimateWidget();
    svg.mockRestore();
    const at = (season: string, weather: string): [string, number] => {
      widget.update({ season, weather, seasons: false, seasonLeft: 0, dayNight: false, isNight: false, thawWarning: false, thawLeft: 0 } as unknown as ClimateView, true);
      return [widget.shape, fake(widget.el).textContent.length];
    };
    const autumn = at('autumn', 'clear'), winter = at('winter', 'snow');
    expect(winter[0]).not.toBe(autumn[0]);
    expect(at('autumn', 'clear')[0]).toBe(autumn[0]);
  });
});

describe('opastuskortin vapaaehtoinen kohta', () => {
  const card = (): { panel: TutorialPanel; rows: () => FakeEl[]; state: TutorialState } => {
    const none = (): void => { /* ei käytössä */ };
    const panel = new TutorialPanel({ focusSpot: none, dismissSlowMo: none, continueStep: none, skipStep: none });
    const state: TutorialState = {
      ...createTutorial('brute', 'sea').tutorialState(),
      checklist: [
        { id: 'a', done: true, labelEn: 'Fighters (3/3)', labelFi: 'Hävittäjät (3/3)' },
        { id: 'b', done: true, labelEn: 'Flying wagon (1/1)', labelFi: 'Lentävä vaunu (1/1)', optional: true },
      ],
    };
    return { panel, state, rows: () => fake(panel.el).cls('tutoriaali-lista')[0]!.elements };
  };
  it('merkitään molemmilla kielillä, ja merkintä on yliviivattavan tekstin ulkopuolella', () => {
    const { panel, rows, state } = card();
    setLang('fi');
    panel.update(state, false);
    expect(rows().map((r) => r.textContent)).toEqual(['Hävittäjät (3/3)', 'Lentävä vaunu (1/1) vapaaehtoinen']);
    expect(rows()[1]!.cls('kohta')[0]!.textContent).toBe('Lentävä vaunu (1/1)');
    expect(rows()[0]!.cls('vapaaehtoinen')).toEqual([]);
    setLang('en');
    panel.retranslate();
    expect(rows()[1]!.textContent).toBe('Flying wagon (1/1) optional');
  });
  it('kortti päivittyy, kun vain ohje tai vinkki vaihtuu kesken vaiheen', () => {
    const { panel, state } = card(), text = (): string => fake(panel.el).textContent ?? '';
    setLang('fi');
    panel.update(state, false);
    panel.update({ ...state, bodyFi: 'Paina Muta [N].' }, false);
    expect(text()).toContain('Paina Muta (n).'); // näppäin samassa muodossa kuin napissa
    panel.update({ ...state, bodyFi: 'Paina Muta [N].', tipFi: 'Uusi vinkki.' }, false);
    expect(text()).toContain('Uusi vinkki.');
    panel.update({ ...state, bodyFi: 'Lisää valejoukkoja ja -rakennuksia.' }, false);
    expect(text()).toContain('ja -\u2060rakennuksia'); // yhdysviiva ei jää yksin rivin loppuun
  });
});

describe('lukitut laivat ja ilmajoukot', () => {
  it('jokainen telakan, ilmakeskuksen ja jousitornin tuote avautuu viimeistään lopputaistelussa', () => {
    for (const f of ['noble', 'brute'] as const) for (const b of ['shipyard', 'airComplex', 'archerTower'] as const) {
      const last = seaPermissions(SEA_FINALE, f).products;
      expect(productsOf(b, f).filter((k) => !last.includes(k))).toEqual([]);
    }
  });
  it('telakka näyttää kuljetuslaivan vaiheessa myös vielä lukitut laivat, eikä niitä voi tehdä', () => {
    const g = createTutorial('noble', 'sea', seaStep('transport')), yard = g.view().buildings.find((b) => b.kind === 'shipyard')!;
    const open = g.tutorialState().permissions.products;
    expect(productsOf('shipyard', 'noble').filter((k) => open.includes(k))).toEqual(['transportShip']);
    expect(g.train(yard.id, 'battleship')).toBe('notPossible');
    expect(g.train(yard.id, 'transportShip')).toBe('ok');
  });
});
