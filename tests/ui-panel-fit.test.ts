// Paneelin leveyden haku (PanelFit) ilman selainta: asettelu on pieni malli, jossa rakennusvalikko mahtuu vain rakentajan asetteluun.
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

it('valinnan poisto ei vaihda työläisten paneelia huonompaan asetteluun', () => {
  const classes = new Set<string>();
  const corner = {
    isConnected: true, offsetHeight: 393, parentElement: null,
    classList: { add: (...c: string[]) => { for (const x of c) classes.add(x); }, remove: (...c: string[]) => { for (const x of c) classes.delete(x); } },
  };
  let hidden = false, text = '5 valittuna';
  const height = (): number => (hidden ? 0 : 331);
  const box = {
    isConnected: true, clientHeight: 388,
    get offsetHeight() { return height(); },
    get scrollHeight() { return hidden ? 0 : classes.has('rakentaja') ? 331 : 566; },
    get textContent() { return text; },
    querySelectorAll: (q: string) => (q === '[hidden]' && hidden ? [1] : []),
    querySelector: (q: string) => (q === '.rakenna' ? { get offsetHeight() { return height(); } } : null),
  };
  const fit = new PanelFit(corner as unknown as HTMLElement), select = (): void => fit.update(box as unknown as HTMLElement, 'worker');
  select();
  expect([...classes]).toEqual(['leveys-3', 'rakentaja']);
  hidden = true; clock += 1000; resized(); // valinta poistuu, ja tarkkailija huomaa koon muutoksen
  expect([...classes]).toEqual(['leveys-3', 'rakentaja']);
  hidden = false; clock += 1000; text = '8 työläistä valittuna'; resized(); select();
  expect([...classes]).toEqual(['leveys-3', 'rakentaja']);
});
