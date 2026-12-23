// Yläpalkin sovitus (Hud.fitTopBar) ilman selainta: asettelu on pieni malli, jossa hallittujen lista siirtyy kaksirivisen palkin alle.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Hud, TOP_BAR_LEVELS } from '../src/ui/hud';

beforeAll(() => {
  vi.stubGlobal('innerWidth', 1366);
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '164px' }));
});
afterAll(() => vi.unstubAllGlobals());

/** Palkki, jonka leveys on content ja jota jokainen taso kaventaa 20 px. Viimeinen taso taittaa sen kahdelle riville. */
function layout(): { fit: (content: number) => number } {
  const classes = new Set<string>(), wraps = (): boolean => classes.has(`tiivis-${TOP_BAR_LEVELS}`);
  let content = 0;
  const level = (): number => { let n = 0; while (classes.has(`tiivis-${n + 1}`)) n++; return n; };
  const list = { offsetWidth: 258, getBoundingClientRect: () => ({ top: wraps() ? 106 : 74 }) };
  const game = { style: { setProperty: () => { /* ei mallissa */ } }, getBoundingClientRect: () => ({ top: 0 }) };
  const row = { clientWidth: 1366, style: game.style, parentElement: { querySelector: () => list, parentElement: game } };
  const top = {
    isConnected: true, children: [], parentElement: row,
    get textContent() { return 'x'.repeat(content); },
    get scrollWidth() { return wraps() ? 0 : content - level() * 20; },
    getBoundingClientRect: () => ({ bottom: wraps() ? 107 : 69 }),
    classList: {
      contains: (c: string) => classes.has(c), remove: (c: string) => { classes.delete(c); },
      toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); },
    },
  };
  const hud = { top, kings: { box: { textContent: '' } }, climate: { shape: '' }, allyRows: [], fitKey: '' };
  return { fit: (width) => { content = width; Hud.prototype.fitTopBar.call(hud as unknown as Hud); return level(); } };
}

it('palkki palaa yhdelle riville, kun sisältö taas mahtuu, vaikka hallittujen lista on näkyvissä', () => {
  const bar = layout(), before = bar.fit(1200);
  expect(before).toBeLessThan(TOP_BAR_LEVELS);
  expect(bar.fit(1500)).toBe(TOP_BAR_LEVELS); // ei mahdu mitenkään yhdelle riville
  expect(bar.fit(1199)).toBeLessThanOrEqual(before);
});
