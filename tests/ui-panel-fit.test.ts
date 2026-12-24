// Paneelin asettelun haku (PanelFit) ilman selainta: asettelu on pieni malli, jossa sisällön korkeus riippuu nurkan luokista.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { PanelFit } from '../src/ui/panel-fit';

let clock = 1000; // sama valinta mitataan enintään 250 ms:n välein
let resized: () => void = () => { /* asetetaan, kun PanelFit luo tarkkailijan */ };
beforeAll(() => {
  vi.stubGlobal('innerWidth', 1366);
  vi.stubGlobal('innerHeight', 650);
  vi.stubGlobal('document', { documentElement: {}, fonts: { ready: new Promise(() => { /* fontit eivät vaihdu */ }) } });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('performance', { now: () => clock });
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resized = cb; } observe(): void { /* ei mallissa */ } disconnect(): void { /* ei mallissa */ } });
});
afterAll(() => vi.unstubAllGlobals());

/** Paneeli, johon mahtuu 388 pikseliä. need = sisällön korkeus nurkan luokilla, fixed = rakentajan paneelin vakiokorkeus niillä. */
function model(builder: boolean, need: (classes: Set<string>) => number, fixed: (classes: Set<string>) => number = () => 0) {
  const classes = new Set<string>(), state = { hidden: false, text: '5 valittuna', builder };
  const corner = {
    isConnected: true, offsetHeight: 393, clientHeight: 393, parentElement: null,
    get scrollHeight() { return Math.max(393, fixed(classes) + 5); },
    classList: { add: (...c: string[]) => { for (const x of c) classes.add(x); }, remove: (...c: string[]) => { for (const x of c) classes.delete(x); }, contains: (c: string) => classes.has(c) },
  };
  const box = {
    isConnected: true, clientHeight: 388,
    get offsetHeight() { return state.hidden ? 0 : 331; },
    get scrollHeight() { return state.hidden ? 0 : need(classes); },
    get textContent() { return state.text; },
    querySelectorAll: (q: string) => (q === '[hidden]' && state.hidden ? [1] : []),
    querySelector: (q: string) => (q.startsWith('.rakenna') && state.builder ? {} : null),
  };
  const fit = new PanelFit(corner as unknown as HTMLElement);
  return { classes, state, select: (): void => { clock += 1000; fit.update(box as unknown as HTMLElement, 'valinta'); } };
}

it('rakentajan paneeli ei levene sivulle, vaikka mikään asettelu ei mahtuisi', () => {
  const p = model(true, () => 9999);
  p.select();
  expect([...p.classes]).toEqual(['rakentaja', 'tiivein-1', 'tiivein-2']);
});

it('rakentajan paneeli tiivistyy vain sen verran kuin on pakko', () => {
  for (const [need, want] of [[300, ['rakentaja']], [500, ['rakentaja', 'tiivein-1']]] as const) {
    const p = model(true, (c) => (c.has('tiivein-1') ? 380 : need));
    p.select();
    expect([...p.classes]).toEqual(want);
  }
});

it('kuninkaan lyhyt sisältö tiivistyy yhtä paljon kuin työläisten pitkä, kun vakiokorkeus ei mahdu ikkunaan', () => {
  const p = model(true, () => 300, (c) => (c.has('tiivein-1') ? 380 : 720));
  p.select();
  expect([...p.classes]).toEqual(['rakentaja', 'tiivein-1']);
});

it('sotilaiden paneeli levenee yhä, ja asettelu vaihtuu, kun rakennusvalikko katoaa samasta valinnasta', () => {
  const p = model(true, (c) => (c.has('leveys-2') ? 331 : 566));
  p.select();
  expect(p.classes.has('leveys-2')).toBe(false);
  p.state.builder = false;
  p.select();
  expect([...p.classes]).toEqual(['leveys-2', 'kapeat']);
});

it('valinnan poisto ei vaihda työläisten paneelia huonompaan asetteluun', () => {
  const p = model(true, (c) => (c.has('tiivein-1') ? 331 : 566));
  p.select();
  expect([...p.classes]).toEqual(['rakentaja', 'tiivein-1']);
  p.state.hidden = true; clock += 1000; resized(); // valinta poistuu, ja tarkkailija huomaa koon muutoksen
  expect([...p.classes]).toEqual(['rakentaja', 'tiivein-1']);
  p.state.hidden = false; clock += 1000; p.state.text = '8 työläistä valittuna'; resized(); p.select();
  expect([...p.classes]).toEqual(['rakentaja', 'tiivein-1']);
});
