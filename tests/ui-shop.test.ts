// Ostonapit: tuotantorakennuksessa napissa on aina valmistusaika ja selitys näkyy vain osoittaessa; rakennusvalikossa selitys säilyy.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { IMAGES } from '../src/render/art';
import { BUILD_GROUPS } from '../src/ui/economy';
import { buildHelp, BUILDING_NAMES } from '../src/ui/names';
import { Shop, breakable, type Offer, type Ware } from '../src/ui/shop';

/** Pieni DOM-korvike: vain se, mitä Shop ja kuvakkeet tarvitsevat. */
class FakeEl {
  children: (FakeEl | string)[] = [];
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  on = new Map<string, (e: unknown) => void>();
  hidden = false;
  innerHTML = '';
  constructor(readonly tagName: string) {}
  classList = { add: (c: string) => { this.cls.add(c); }, toggle: (c: string, yes: boolean) => { if (yes) this.cls.add(c); else this.cls.delete(c); } };
  private cls = new Set<string>();
  get classes(): string[] { return [...(this.attrs.get('class') ?? '').split(' '), ...this.cls]; }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  addEventListener(name: string, fn: (e: unknown) => void): void { this.on.set(name, fn); }
  append(...c: (FakeEl | string)[]): void { this.children.push(...c); }
  replaceChildren(...c: (FakeEl | string)[]): void { this.children = c; }
  remove(): void { this.removed = true; }
  removed = false;
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.children = [v]; }
  get firstElementChild(): FakeEl { return this.children.find((c) => typeof c !== 'string') as FakeEl; }
  get lastElementChild(): FakeEl { return this.children.filter((c) => typeof c !== 'string').at(-1) as FakeEl; }
  find(cls: string): FakeEl | null {
    for (const c of this.children) if (typeof c !== 'string') { const hit = c.classes.includes(cls) ? c : c.find(cls); if (hit) return hit; }
    return null;
  }
}
const g = globalThis as unknown as { document?: unknown };
beforeAll(() => {
  setLang('fi');
  g.document = { createElement: (t: string) => new FakeEl(t), documentElement: {} };
  IMAGES['icon.clock'] = 'kello.png'; // valmis kuva: testissä ei ole piirtoalustaa
});
afterAll(() => { setLang(DEFAULT_LANG); delete g.document; delete IMAGES['icon.clock']; });

const wares = new Map<string, Ware>([['archer', { name: 'Jousimies', picture: null, help: 'Ampuu kaukaa.', key: 'a' }]]);
const offer = (o: Partial<Offer> = {}): Map<string, Offer> => new Map([['archer', { cost: { gold: 50, wood: 30 }, food: 2, problem: null, key: 'a', seconds: 24.6, timeLabel: 'Koulutusaika', ...o }]]);
const make = (making: boolean) => {
  const picks: unknown[] = [], shop = new Shop(wares, (k, how) => picks.push([k, how]), making);
  shop.update(offer());
  return { shop, picks, button: shop.el.children[0] as unknown as FakeEl };
};

describe('tuotantorakennuksen napit', () => {
  it('aika on aina napissa hinnan jälkeen: sekunnit ja niiden oikealla puolella kello', () => {
    const { button, shop } = make(true), price = button.find('ostohinta')!, time = button.find('kesto')!;
    expect(price.children.at(-1)).toBe(time);
    expect(time.children[0]).toBe('25');
    expect((time.children[1] as FakeEl).attrs.get('src')).toBe('kello.png');
    expect(time.attrs.get('aria-label')).toBe('Koulutusaika 25 sekuntia');
    shop.update(offer({ seconds: 8 }));
    expect(button.find('kesto')!.children[0]).toBe('8');
  });
  it('selitys näkyy vain, kun nappia osoitetaan, ja rivin tila on varattu', () => {
    const { button, shop } = make(true), detail = shop.detail as unknown as FakeEl;
    const text = (): string => detail.firstElementChild.textContent.trim();
    expect([detail.hidden, text(), detail.find('varaus')!.textContent]).toEqual([false, '', 'Jousimies. Ampuu kaukaa.']);
    for (const [on, off] of [['mouseenter', 'mouseleave'], ['focus', 'blur']] as const) {
      button.on.get(on)!({});
      expect(text()).toBe('Jousimies. Ampuu kaukaa.');
      shop.update(offer());
      expect(text()).toBe('Jousimies. Ampuu kaukaa.');
      button.on.get(off)!({});
      expect(text()).toBe('');
    }
    button.on.get('mouseenter')!({});
    shop.update(new Map());
    expect([detail.hidden, text()]).toEqual([true, '']);
    shop.update(offer());
    expect(text()).toBe('');
  });
  it('nimi ja pikanäppäin säilyvät', () => {
    const { button } = make(true);
    expect(button.attrs.has('title')).toBe(false);
    expect(button.attrs.get('aria-keyshortcuts')).toBe('a');
    expect(button.find('nimi')!.textContent).toContain('Jousimies');
  });
  it('oikea klikkaus välitetään', () => {
    const { button, picks } = make(true);
    button.on.get('contextmenu')!({ preventDefault: () => {}, shiftKey: true });
    expect(picks).toEqual([['archer', { right: true, shift: true }]]);
  });
});

describe('rakennusvalikon napit', () => {
  it('selitys ja vihje säilyvät, aikaa ei näytetä', () => {
    const { button, shop } = make(false);
    expect(button.attrs.get('title')).toBe('Pikanäppäin A.');
    expect(button.on.has('mouseenter')).toBe(true);
    expect((shop.detail as unknown as FakeEl).textContent).toContain('Ampuu kaukaa.');
    expect(button.find('kesto')).toBeNull();
  });
  it('vajaat varat korostetaan hinnassa eikä niistä tule uutta riviä, puuttuva vaatimus saa rivin', () => {
    const { button, shop } = make(false), note = button.children.find((c) => typeof c !== 'string' && c.tagName === 'small') as FakeEl;
    expect(button.find('vajaa')).toBeNull();
    shop.update(offer({ problem: { lacks: ['wood'], missing: { wood: 5 }, text: 'Puuttuu 5 puuta' } }));
    expect(button.find('vajaa')!.attrs.get('data-laji')).toBe('wood');
    expect(note.classes).toContain('varat'); // näkyy vain ruudunlukijalle
    const detail = (): string => (shop.detail as unknown as FakeEl).firstElementChild.textContent.trim();
    expect(detail()).toBe('Jousimies. Ampuu kaukaa.');
    shop.update(offer({ problem: { lacks: [], missing: {}, text: 'Vaatii linnoituksen' } }));
    expect([button.find('vajaa'), note.classes.includes('varat'), note.textContent]).toEqual([null, false, 'Vaatii linnoituksen']);
    expect(detail()).toBe('Jousimies. Ampuu kaukaa. Hinta 5030'); // hinta on kuvina: 50 kultaa ja 30 puuta
    expect(button.attrs.get('title')).toBe('Vaatii linnoituksen. Pikanäppäin A.');
  });
});

it('pitkä rakennuksen nimi tavuttuu yhdyssanan rajalta eikä katkea keskeltä sanaa', () => {
  expect(breakable('Ilmakeskus')).toBe('Ilma\u00adkeskus');
  expect(breakable('Tiedustelukone')).toBe('Tiedustelu\u00adkone');
  expect(breakable('Keskus')).toBe('Keskus');
});

it('jokainen rakennusvalikon selitys mahtuu kahdelle riville kummallakin kielellä', () => {
  // Matalan ikkunan rivillä on tilaa noin 62 merkille ja lukitun rakennuksen hinta vie noin 16. Mitattu selaimessa: tätä pidempi voi viedä kolmannen rivin.
  const long: string[] = [];
  for (const lang of ['fi', 'en'] as const) {
    setLang(lang);
    for (const k of BUILD_GROUPS.flatMap((g) => g.kinds)) {
      const text = `${BUILDING_NAMES[k]}. ${buildHelp(k)}`;
      if (text.length > (k === 'main' ? 112 : 98)) long.push(`${lang} ${text.length}: ${text}`); // päärakennus ei ole koskaan lukittu
    }
  }
  setLang('fi');
  expect(long).toEqual([]);
});
