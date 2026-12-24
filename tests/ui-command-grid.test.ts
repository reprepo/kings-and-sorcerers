// Kuninkaan ja työläisten käskynapit ja Rakenna-kohta eivät siirry (src/ui/command-grid.ts, style.css).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { COLUMNS, commandCells, gridArea, type Cell, type Command } from '../src/ui/command-grid';
import { Panel } from '../src/ui/panel';

const cells = (workers: boolean): [Command, Cell][] => Object.entries(commandCells(workers)).filter(([, c]) => c) as [Command, Cell][];

it('jokaisella käskyllä on oma paikkansa, ja rivit täyttyvät reunasta reunaan', () => {
  for (const workers of [true, false]) {
    const all = cells(workers).map(([, c]) => c);
    expect(all).toHaveLength(workers ? 11 : 9);
    for (const row of [1, 2, 3, 4]) {
      const line = all.filter((c) => c.row === row).sort((a, b) => a.from - b.from);
      let next = 1;
      for (const c of line) { expect(c.from).toBe(next); next += c.width; }
      expect(next - 1).toBe(COLUMNS);
    }
  }
});

it('sama käsky alkaa samasta kohdasta kuninkaalla ja työläisillä', () => {
  const workers = commandCells(true), at = (c: Cell | undefined): string => `${c?.row}/${c?.from}`;
  const shared = cells(false).filter(([k]) => workers[k]);
  expect(shared.map(([k]) => k)).toEqual(['move', 'attack', 'patrol', 'stop', 'repeat', 'assist', 'repair', 'home']);
  for (const [k, c] of shared) expect(at(c), k).toBe(at(workers[k]));
});

it('pisin teksti mahtuu nappiin suomeksi ja englanniksi, joten nappi ei levene', () => {
  // Selaimessa mitatut leveydet pikseleinä (13 px, lihavoitu), pidempi kielistä. Palauta kulta ja Return wood ovat kuorman kanssa.
  const text: Partial<Record<Command, number>> = { move: 70, attack: 151, fight: 80, gold: 124, patrol: 76, stop: 58, wood: 121, assist: 157, repair: 73, dismantle: 134 };
  for (const workers of [true, false]) for (const [k, c] of cells(workers)) {
    if (text[k]) expect(c.width * 2 - 4 - 4 - 4, k).toBeGreaterThanOrEqual(text[k]); // välit, reunaviivat ja täyte
  }
});

/** Paneelin nappien sijoittelu ilman selainta. */
function placer() {
  const keys: Command[] = ['move', 'attack', 'fight', 'gold', 'patrol', 'stop', 'repeat', 'wood', 'assist', 'repair', 'dismantle', 'home'];
  const buttons = Object.fromEntries(keys.map((k) => [k, { style: { gridArea: '' } }])) as Record<Command, { style: { gridArea: string } }>;
  let fixed = false;
  const panel = Object.assign(Object.create(Panel.prototype) as object, { layout: '', cells: buttons, commands: { classList: { toggle: (_: string, on: boolean) => { fixed = on; } } } });
  const place = (panel as unknown as { placeCommands(fixed: boolean, workers: boolean): void }).placeCommands.bind(panel);
  return { buttons, place, fixed: () => fixed };
}

it('valinnan vaihto rakentajista sotilaisiin ja takaisin palauttaa napit samoille paikoille', () => {
  const p = placer();
  p.place(true, true);
  const before = p.buttons.assist.style.gridArea;
  expect(before).toBe(gridArea(commandCells(true).assist!));
  expect(p.fixed()).toBe(true);
  p.place(false, false);
  expect(p.fixed()).toBe(false);
  expect(Object.values(p.buttons).every((b) => b.style.gridArea === '')).toBe(true);
  p.place(true, false);
  expect(p.buttons.gold.style.gridArea).toBe('');
  expect(p.buttons.assist.style.gridArea).toBe(before);
  p.place(true, true);
  expect(p.buttons.assist.style.gridArea).toBe(before);
});

it('käytöstila ja käskyt ovat paneelin alareunassa, ja rivien korkeudet ovat vakioita', () => {
  const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.kulma\.rakentaja \.vieritys \{ flex: 1 1 auto; \}/); // tyhjä tila jää rakennusten alle
  expect(css).toMatch(/\.kulma\.rakentaja \.taistelu \{ margin-top: auto; \}/);
  expect(css).toMatch(/\.kulma\.rakentaja \.tiedot \{ height: var\(--tiedot\)/); // tietorivien määrä ei siirrä Rakenna-kohtaa
  expect(css).toContain(`grid-template: var(--kasky) var(--kasky-2) var(--kasky) var(--kasky) / repeat(${COLUMNS}, minmax(0, 1fr))`);
});
