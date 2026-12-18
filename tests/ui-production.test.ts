// Uudet käyttöliittymän toiminnot: ryhmään lisääminen (Shift + 1–9), yksiköiden käskyjonon toisto,
// BAR-tyylinen kahden palkin tilailmaisin ja tuotantorakennusten Jono/Kiintiö-ohjaus.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { QUEUE_MAX } from '../src/sim/data';
import type { BuildingView, OwnView, UnitKind } from '../src/sim/types';
import { isQuotaMode, productClick, productCounter, queuedOf, SHIFT_STEP, usesQuota } from '../src/ui/economy';
import { mergeIntoGroup, type ControlGroup } from '../src/ui/groups';
import { BUILDING_ACTION_KEYS, REPEAT_KEY, SPELL_KEYS } from '../src/ui/hotkeys';
import { buildCommand, nextRepeat, noteRequest, pruneRequests, recipients, summarize, type Requested } from '../src/ui/logic';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false,
  fight: false, returnHome: false, repeat: false, job: null, carrying: null, followId: null, live: true, seenAt: 0, missing: false, awaiting: false,
  queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});
const barracks = (o: Partial<BuildingView> = {}): BuildingView => ({
  id: 1, kind: 'barracks', x: 10, y: 10, size: 3, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [], ...o,
});

describe('Shift + 1–9 lisää valitut ryhmään', () => {
  it('luo ryhmän, kun se on tyhjä', () => {
    expect(mergeIntoGroup(undefined, [3, 1, 3])).toEqual({ kind: 'units', ids: [3, 1] });
  });
  it('yhdistää olemassa olevaan ryhmään ilman kaksoiskappaleita ja säilyttää järjestyksen', () => {
    const prev: ControlGroup = { kind: 'units', ids: [5, 2] };
    expect(mergeIntoGroup(prev, [2, 7, 8])).toEqual({ kind: 'units', ids: [5, 2, 7, 8] });
    expect(prev).toEqual({ kind: 'units', ids: [5, 2] }); // alkuperäinen ei muutu
  });
  it('rakennusryhmä korvautuu joukoilla', () => {
    expect(mergeIntoGroup({ kind: 'building', id: 9 }, [1])).toEqual({ kind: 'units', ids: [1] });
  });
});

describe('pikanäppäimet', () => {
  it('loitsut: näkymättömyys V, parannus Y, heikkoa näkymättömyyttä ei ole', () => {
    expect(SPELL_KEYS).toEqual({ mindControl: 'i', cloak: 'v', heal: 'y', fireball: 'e' });
    expect('veil' in SPELL_KEYS).toBe(false);
  });
  it('Jono/Kiintiö on Q ja toisto Shift+R', () => {
    expect(BUILDING_ACTION_KEYS.prodMode).toBe('q');
    expect(REPEAT_KEY).toEqual({ key: 'r', shift: true, label: 'Shift+R' });
  });
});

describe('yksiköiden käskyjonon toisto', () => {
  it('lähtee kaikille valituille CommandSpec.repeat-kenttänä', () => {
    const a = unit('swordsman'), w = unit('worker'), s = unit('scout');
    expect(recipients([a, w, s], 'repeat').map((u) => u.id)).toEqual([a.id, w.id, s.id]);
    expect(buildCommand([a, w], { type: 'repeat', on: true })).toEqual({ unitIds: [a.id, w.id], points: [], strength: 1, kind: 'none', repeat: true });
  });
  it('seuraava arvo: pois vain, kun kaikilla on (tai on menossa) päälle', () => {
    const on = unit('archer', { repeat: true }), off = unit('archer');
    expect(nextRepeat([on, off], new Map())).toBe(true);
    expect(nextRepeat([on], new Map())).toBe(false);
    expect(nextRepeat([off], new Map([[off.id, { repeat: true }]]))).toBe(false);
    expect(nextRepeat([unit('archer', { pendingRepeat: true })], new Map())).toBe(false);
  });
  it('yhteenveto näyttää sekatilan ja matkalla olevan muutoksen', () => {
    const on = unit('archer', { repeat: true }), off = unit('archer'), far = unit('archer', { live: false, pendingRepeat: true, awaiting: true });
    const s = summarize([on, off, far]);
    expect(s.repeat).toMatchObject({ count: 1, of: 3, tally: 'some', onWayOn: 1, onWayOff: 0 });
    expect(summarize([on]).repeat.tally).toBe('all');
  });
  it('kaukaisille lähetetty muutos kirjataan ja poistuu vahvistuksen jälkeen', () => {
    const near = unit('archer'), far = unit('archer', { live: false, awaiting: true });
    const req = new Map<number, Requested>();
    noteRequest(req, [near, far], buildCommand([near, far], { type: 'repeat', on: true })!);
    expect(req.get(far.id)).toEqual({ repeat: true });
    expect(req.has(near.id)).toBe(false);
    pruneRequests(req, [near, { ...far, repeat: true }]);
    expect(req.size).toBe(0);
  });
});

describe('Jono/Kiintiö-tuotanto', () => {
  const queued = barracks({ queue: [{ kind: 'archer', progress: 0.3 }, { kind: 'swordsman', progress: 0, unpaid: true }, { kind: 'archer', progress: 0, unpaid: true }] });
  it('jonotila: vasen +1, Shift +5; oikea -1, Shift -5 mutta enintään jonossa olevat', () => {
    expect(isQuotaMode(queued)).toBe(false);
    expect(productClick(queued, 'archer', false, false)).toEqual({ type: 'train', count: 1 });
    expect(productClick(queued, 'archer', false, true)).toEqual({ type: 'train', count: SHIFT_STEP });
    expect(productClick(queued, 'archer', true, false)).toEqual({ type: 'cancel', count: 1 });
    expect(productClick(queued, 'archer', true, true)).toEqual({ type: 'cancel', count: 2 });
    expect(productClick(queued, 'cavalry', true, false)).toBeNull();
  });
  it('kiintiötila: klikkaukset muuttavat tavoitetta välillä 0..QUEUE_MAX', () => {
    const b = barracks({ prodMode: 'quota', quota: { archer: 3 } });
    expect(usesQuota(b, 'archer')).toBe(true);
    expect(productClick(b, 'archer', false, false)).toEqual({ type: 'quota', kind: 'archer', target: 4 });
    expect(productClick(b, 'archer', false, true)).toEqual({ type: 'quota', kind: 'archer', target: 8 });
    expect(productClick(b, 'archer', true, false)).toEqual({ type: 'quota', kind: 'archer', target: 2 });
    expect(productClick(b, 'archer', true, true)).toEqual({ type: 'quota', kind: 'archer', target: 0 });
    expect(productClick(b, 'cavalry', true, false)).toBeNull(); // jo nollassa
    expect(productClick(barracks({ prodMode: 'quota', quota: { archer: QUEUE_MAX } }), 'archer', false, true)).toBeNull();
  });
  it('kehitykset menevät jonoon myös kiintiötilassa', () => {
    const smith = barracks({ kind: 'blacksmith', prodMode: 'quota' });
    expect(usesQuota(smith, 'weapons')).toBe(false);
    expect(productClick(smith, 'weapons', false, false)).toEqual({ type: 'train', count: 1 });
  });
  it('laskuri: jonotilassa jonossa olevat, kiintiötilassa nyt/tavoite', () => {
    expect(queuedOf(queued, 'archer')).toBe(2);
    expect(productCounter(queued, 'archer', 0)).toEqual({ queue: '2', quota: null });
    expect(productCounter(queued, 'cavalry', 0)).toEqual({ queue: '', quota: null });
    const b = barracks({ prodMode: 'quota', quota: { archer: 5, swordsman: 2 } });
    expect(productCounter(b, 'archer', 3)).toEqual({ queue: '', quota: { text: '3/5', active: true, full: false } });
    expect(productCounter(b, 'swordsman', 2)).toEqual({ queue: '', quota: { text: '2/2', active: true, full: true } });
    // Kiintiötilassa määrä näkyy aina, vaikka tavoitetta ei olisi.
    expect(productCounter(b, 'cavalry', 4)).toEqual({ queue: '', quota: { text: '4', active: true, full: false } });
  });
  it('laskuri: jonotilassa voimassa oleva kiintiö näkyy jonolaskurin rinnalla, eikä kiintiön kohta kuulu jonolaskuriin', () => {
    const b = barracks({ quota: { archer: 5 }, queue: [{ kind: 'archer', progress: 0.5, quota: true }, { kind: 'archer', progress: 0, unpaid: true }] });
    expect(productCounter(b, 'archer', 3)).toEqual({ queue: '1', quota: { text: '3/5', active: true, full: false } });
    expect(queuedOf(b, 'archer')).toBe(1);
    expect(productClick(b, 'archer', true, true)).toEqual({ type: 'cancel', count: 1 }); // peruu vain itse jonotetun
    expect(productCounter(b, 'swordsman', 4)).toEqual({ queue: '', quota: null }); // ei tavoitetta → ei kiintiömerkkiä
    const smith = barracks({ kind: 'blacksmith', prodMode: 'quota', queue: [{ kind: 'weapons', progress: 0 }] });
    expect(productCounter(smith, 'weapons', 0)).toEqual({ queue: '1', quota: null }); // kehityksillä ei kiintiötä
  });
});

/** Pienin mahdollinen DOM-korvike, jotta dom.ts:n napit voi testata ilman selainta. */
class FakeEl {
  children: FakeEl[] = [];
  attrs = new Map<string, string>();
  classes = new Set<string>();
  text = '';
  constructor(readonly tagName: string) {}
  classList = {
    add: (c: string) => { this.classes.add(c); },
    contains: (c: string) => this.classes.has(c),
    toggle: (c: string, on?: boolean) => { if (on ?? !this.classes.has(c)) this.classes.add(c); else this.classes.delete(c); },
  };
  setAttribute(k: string, v: string): void { if (k === 'class') v.split(' ').filter(Boolean).forEach((c) => this.classes.add(c)); else this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string): boolean { return this.attrs.has(k); }
  addEventListener(): void { /* ei tarvita */ }
  append(...c: (FakeEl | string)[]): void { for (const x of c) if (typeof x === 'string') this.text += x; else this.children.push(x); }
  querySelector(sel: string): FakeEl | null {
    const cls = /\.([\w-]+)$/.exec(sel)?.[1];
    return this.children.find((c) => cls && c.classes.has(cls)) ?? null;
  }
  set title(v: string) { this.attrs.set('title', v); }
}

describe('BAR-tyylinen kahden palkin tilailmaisin', () => {
  it('toggle-nappi saa kaksi palkkia ja aria-pressed-tilan; tavallinen nappi ei', async () => {
    const g = globalThis as unknown as { document?: unknown };
    g.document = { createElement: (t: string) => new FakeEl(t), documentElement: {} };
    try {
      await checkButtons();
    } finally {
      delete g.document;
    }
  });
  async function checkButtons(): Promise<void> {
    const { addBarIndicator, button } = await import('../src/ui/dom');
    const on = button('Repeat', () => {}, { toggle: true }) as unknown as FakeEl;
    const ind = on.querySelector(':scope > .bar-ind')!;
    expect(ind).not.toBeNull();
    expect(ind.children.map((c) => c.tagName)).toEqual(['i', 'i']);
    expect(ind.getAttribute('aria-hidden')).toBe('true');
    expect(on.classes.has('bar')).toBe(true);
    expect(on.getAttribute('aria-pressed')).toBe('false');
    const plain = button('Rally point', () => {}) as unknown as FakeEl;
    expect(plain.querySelector(':scope > .bar-ind')).toBeNull();
    // Toinen kutsu ei lisää toista ilmaisinta.
    addBarIndicator(on as unknown as HTMLElement);
    expect(on.children.filter((c) => c.classes.has('bar-ind')).length).toBe(1);
  }
  it('tyylit kattavat tilat pois, päällä ja sekatila', () => {
    const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
    expect(css).toMatch(/button\.bar\[aria-pressed='false'\] \.bar-ind i:first-child/);
    expect(css).toMatch(/button\.bar\[aria-pressed='true'\] \.bar-ind i:last-child/);
    expect(css).toMatch(/button\.bar\[aria-pressed='mixed'\] \.bar-ind i/);
  });
  it('kokoontumispisteen nappi jää ilman ilmaisinta, toisto- ja tilanapit saavat sen', () => {
    const src = readFileSync(new URL('../src/ui/building-panel.ts', import.meta.url), 'utf8');
    const rally = /this\.rallyBtn = button\([^]*?\}\);/.exec(src)![0];
    expect(rally).not.toMatch(/toggle: true/);
    expect(/this\.repeatBtn = button\([^]*?\}\);/.exec(src)![0]).toMatch(/toggle: true/);
    expect(/this\.prodModeBtn = button\([^]*?\}\);/.exec(src)![0]).toMatch(/toggle: true/);
    expect(src).not.toMatch(/FACTION_SPECIALS/);
  });
});
