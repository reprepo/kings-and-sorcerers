// Annetun linjakäskyn viiva ja pallot näkyvät kartalla, kunnes joukot ovat perillä.
import { describe, expect, it } from 'vitest';
import { TPS, type CommandSpec, type Vec } from '../src/sim/types';
import { LineOrders, type LineKind } from '../src/ui/line-orders';
import { arena, type Arena } from './arena';

const LINE: Vec[] = [{ x: 30, y: 20 }, { x: 30, y: 26 }, { x: 30, y: 32 }], MID = LINE[1]!;
const setup = (kind: LineKind = 'move'): { a: Arena; ids: number[]; lines: LineOrders; spec: CommandSpec; show: (chosen?: number[]) => string[] } => {
  const a = arena(), ids = [0, 1, 2].map((i) => a.put(0, 'swordsman', 20, 17 + i).id), lines = new LineOrders();
  const spec: CommandSpec = { unitIds: ids, kind: kind === 'attack' ? 'attack' : 'move', points: [MID], line: LINE, ...(kind === 'fight' ? { fight: true } : {}) };
  lines.drawn(kind, LINE, LINE, MID);
  return { a, ids, lines, spec, show: (chosen = ids) => lines.visible(a.view().routes, new Set(chosen), [], a.w.tick).map((l) => l.kind) };
};
const give = (s: ReturnType<typeof setup>, spec: CommandSpec): void => { s.lines.sent([spec], s.a.w.tick); s.a.command(spec); s.a.run(2); };

describe('linjakäskyn piirto', () => {
  it.each(['move', 'attack', 'fight'] as const)('%s näkyy omalla värillään matkan ajan ja katoaa perillä', (kind) => {
    const s = setup(kind);
    give(s, s.spec);
    expect(s.show()).toEqual([kind]);
    s.a.run(TPS * 4);
    expect(s.show()).toEqual([kind]);
    s.a.run(TPS * 60);
    expect(s.show()).toEqual([]);
  });

  it('uusi käsky korvaa linjan, jonoon lisätty ei', () => {
    const s = setup();
    give(s, s.spec);
    give(s, { unitIds: s.ids, kind: 'move', points: [{ x: 40, y: 40 }], append: true });
    expect(s.show()).toEqual(['move']);
    give(s, { unitIds: s.ids, kind: 'move', points: [MID] });
    expect(s.show()).toEqual([]);
  });

  it('jonon edelle otettu käsky ei poista linjaa, joka jatkuu sen jälkeen', () => {
    const s = setup();
    give(s, s.spec);
    give(s, { unitIds: s.ids, kind: 'move', points: [{ x: 24, y: 12 }], first: true });
    expect(s.show()).toEqual(['move']);
    s.a.run(TPS * 4);
    expect(s.show()).toEqual(['move']);
  });

  it('jonon myöhempi linja näkyy jo ennen vuoroaan', () => {
    const s = setup('fight');
    give(s, { unitIds: s.ids, kind: 'move', points: [{ x: 24, y: 24 }], then: [{ kind: 'move', fight: true, points: [MID], line: LINE }] });
    expect(s.show()).toEqual(['fight']);
  });

  it('Shift-jonon linja säilyy, vaikka jono tyhjenee näytöltä ennen lähetystä', () => {
    const s = setup('attack');
    expect(s.lines.visible([], new Set(s.ids), [], 0)).toEqual([]);
    give(s, { ...s.spec, append: true });
    expect(s.show()).toEqual(['attack']);
  });

  it('valitsemattomien perille menneen käskyn linjaa ei näytetä, eikä peruttua jonoa', () => {
    const s = setup();
    expect(s.lines.visible([], new Set(s.ids), [LINE], 0).map((l) => l.kind)).toEqual(['move']);
    expect(s.lines.visible([], new Set(s.ids), [], 0)).toEqual([]);
    const t = setup();
    give(t, t.spec);
    expect(t.show([])).toEqual([]);
  });
});
