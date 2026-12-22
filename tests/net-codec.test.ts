// Koodekki: purettu on aina täsmälleen alkuperäinen, ja kaista pysyy pienenä.
import { describe, expect, it } from 'vitest';
import { ViewDecoder, ViewEncoder, pack, same, unpack } from '../src/net/codec';
import { createMatch } from '../src/sim/game';
import { TPS, type GameView, type MatchSetup, type OwnView, type Vec } from '../src/sim/types';
import { DUEL, arena } from './arena';
import { SENSIBLE, playMatch } from './bot';

const setup = (seed: string): MatchSetup => ({ seed, players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });

/** Toistettava satunnaisuus. */
function random(seed: number): (n: number) => number {
  return (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
}
function pipe(): (v: GameView) => { back: GameView; size: number } {
  const e = new ViewEncoder(), d = new ViewDecoder();
  return (v) => { const bytes = e.encode(v); return { back: d.decode(bytes), size: bytes.length }; };
}

describe('yksittäinen arvo', () => {
  it('säilyttää kaikki arvot tarkasti', () => {
    const values = {
      ints: [0, 1, -1, 127, 128, 1_000_001, -5_000_000_000, 2 ** 40, 2 ** 53], floats: [0.1, -0.1, 1e-300, 1e300, 5e-324, Number.MAX_VALUE, -0, NaN, Infinity, -Infinity, 0.1 + 0.2],
      texts: ['', 'Lähetti ei löytänyt joukkoa. Äö€😀', 'a', 'a', 'x'.repeat(300)], nested: [[], [[1, 2], [3]], [null, undefined, true, false]], none: undefined,
      map: new Map<number, unknown>([[5, { id: 5, x: 1.5 }], [1_000_002, { id: 1_000_002, x: 2.5, fight: true }]]), empty: new Map(),
      u8: Uint8Array.from({ length: 999 }, (_, i) => (i % 7 ? 255 : i)), i32: Int32Array.from({ length: 500 }, (_, i) => (i < 300 ? -1 : i * 99999)),
    };
    expect(unpack(pack(values))).toEqual(values);
    for (const v of [null, undefined, 3, 'x', [], new Map()]) expect(unpack(pack(v))).toEqual(v);
  });
  it('katkennut tai sotkettu viesti ei jää silmukkaan', () => {
    const bytes = pack({ a: [1, 2, 3], b: 'teksti' });
    for (let n = 0; n < bytes.length; n++) expect(() => unpack(bytes.subarray(0, n))).toThrow();
  });
});

/** Muuttaa näkymästä satunnaisia kohtia samalla tavalla kuin peli, mutta rajummin. */
function mutate(v: GameView, rnd: (n: number) => number): GameView {
  const pos = (): number => rnd(96000) / 1000 + rnd(1000) * 1e-13;
  const unit = (id: number): OwnView => ({
    id, kind: 'archer', x: pos(), y: pos(), px: pos(), py: pos(), hp: rnd(100), maxHp: 100, state: 'idle', stance: 'fireAtWill', hold: false, returnHome: true, repeat: false, job: null, carrying: null, followId: null,
    queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null, live: true, seenAt: v.tick, missing: false, awaiting: false,
  });
  const tick = v.tick + 1 + (rnd(10) === 0 ? rnd(50) : 0);
  let own = v.own.filter(() => rnd(40) > 0).map((u): OwnView => {
    const move = rnd(3), dx = u.x - u.px;
    const next = { ...u, px: u.x, py: u.y, x: move === 0 ? u.x + dx : move === 1 ? u.x : pos(), seenAt: rnd(10) ? tick : u.seenAt, live: rnd(10) > 0 };
    if (rnd(8) === 0) next.queue = Array.from({ length: rnd(4) }, () => ({ kind: 'move', at: { x: pos(), y: pos() }, ...(rnd(2) ? { fight: true } : {}) }));
    if (rnd(20) === 0) { next.mana = pos(); next.thrall = { until: tick + 5, total: 500, edit: rnd(2) ? null : { what: 'sketch' } }; }
    return next;
  });
  if (rnd(3) === 0) own.push(unit(1_000_000 + rnd(1e6)));
  if (rnd(30) === 0) own = own.reverse();
  const chart = { terrain: v.chart.terrain.slice(), seenAt: v.chart.seenAt.slice(), marks: new Map(v.chart.marks), buildings: new Map(v.chart.buildings), mines: v.chart.mines.map((m) => ({ ...m })), seaMines: new Map(v.chart.seaMines) };
  if (rnd(4) === 0) { const id = rnd(12); if (!chart.seaMines.delete(id)) chart.seaMines.set(id, { id, x: pos(), y: pos() }); }
  if (rnd(4) === 0) for (let n = rnd(300), at = rnd(9000); n > 0; n--) { chart.terrain[(at + n * (1 + rnd(2))) % 9216] = rnd(10); chart.seenAt[(at + n) % 9216] = tick - rnd(3); }
  if (rnd(4) === 0) { const id = rnd(30); if (!chart.marks.delete(id)) chart.marks.set(id, { id, kind: 'scout', x: pos(), y: pos(), tick }); }
  const path = (): Vec[] => Array.from({ length: 2 + rnd(6) }, () => ({ x: pos(), y: pos() }));
  const routes = v.routes.filter(() => rnd(12) > 0).map((r) => (rnd(3) ? r : { ...r, path: rnd(2) ? [{ x: pos(), y: pos() }, ...r.path.slice(2)] : path() }));
  if (rnd(5) === 0) routes.push({ kind: 'move', path: path(), unitIds: [tick, 5, 6], stops: [{ at: { x: 1, y: pos() }, kind: 'move' }], confirmed: rnd(2) === 0 });
  return {
    ...v, tick, own, chart, routes, lights: own.map((u) => ({ x: u.x, y: u.y, px: u.px, py: u.py, r: 7 })), hits: rnd(3) ? [] : [{ kind: 'arrow', from: { x: pos(), y: 1 }, to: { x: 2, y: pos() }, splash: 0 }],
    log: rnd(9) ? v.log : [...v.log, { id: tick, tick, text: `Viesti ${rnd(1000)} pitkällä tekstillä varmuuden vuoksi`, tone: 'info' as const }].slice(-50),
    resources: { ...v.resources, gold: rnd(3) ? v.resources.gold : rnd(5000) }, result: rnd(500) ? null : 'won',
  };
}

describe('näkymän muutokset', () => {
  it('autolautan ruuman kuormat (OwnView.loads) tulevat perille, muuttuvat ja katoavat', () => {
    const send = pipe(), v = createMatch(setup('ruuma')).seat(0).view();
    const withLoads = (loads?: { gold: number; wood: number }): GameView => ({ ...v, own: v.own.map((u, i) => {
      const { loads: _old, ...rest } = u;
      return i === 0 && loads ? { ...rest, loads } : rest;
    }) });
    for (const view of [withLoads({ gold: 40, wood: 20 }), withLoads({ gold: 0, wood: 30 }), withLoads(), withLoads({ gold: 10, wood: 0 })]) {
      const { back } = send(view);
      expect(back).toEqual(view);
      expect(back.own[0].loads).toEqual(view.own[0].loads);
    }
  });
  it('satunnaiset muutokset palautuvat täsmälleen, eikä vanha näkymä muutu jälkikäteen', () => {
    for (let round = 0; round < 6; round++) {
      const rnd = random(round + 1), send = pipe();
      let v = createMatch(setup('satunnainen')).seat(0).view();
      let before: { back: GameView; copy: GameView } | null = null;
      for (let i = 0; i < 250; i++) {
        const { back } = send(v);
        if (!same(back, v) || i % 50 === 0) expect(back).toEqual(v);
        if (before && (!same(before.back, before.copy) || i % 50 === 0)) expect(before.back).toEqual(before.copy);
        before = { back, copy: structuredClone(back) };
        v = mutate(v, rnd);
      }
    }
  }, 20_000);

  it('oikea ottelu palautuu joka askeleella, ja muuttumaton reitti on sama olio', () => {
    const match = createMatch(setup('koodekki')), pipes = [pipe(), pipe()], last: (GameView | null)[] = [null, null];
    const total = [0, 0];
    let keptRoutes = 0, steps = 0;
    playMatch(match, 'koodekki', [SENSIBLE, { ...SENSIBLE, faction: 'noble' }], 14, (views) => {
      steps++;
      views.forEach((v, i) => {
        const { back, size } = pipes[i](v);
        if (steps > 1) total[i] += size;
        if (!same(back, v)) expect(back).toEqual(v); // toEqual on hidas, joten sitä käytetään vain eron näyttämiseen
        if (steps % 400 === 0) expect(back).toEqual(v);
        for (const r of back.routes) {
          const old = last[i]?.routes.find((o) => same(o, r));
          if (old) { expect(old).toBe(r); keptRoutes++; }
        }
        last[i] = back;
      });
    });
    expect(keptRoutes).toBeGreaterThan(1000);
    for (const t of total) expect((t / steps) * TPS).toBeLessThan(10_000); // tavuja sekunnissa
  }, 300_000);

  it('sata joukkoa kummallakin taistelussa mahtuu kaistaan', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL }), kinds = ['swordsman', 'archer', 'cavalry', 'spearman'] as const;
    for (const p of [0, 1] as const) for (let i = 0; i < 100; i++) a.put(p, kinds[i % 4], 36 + p * 14 + (i % 10), 40 + Math.floor(i / 10));
    for (const p of [0, 1] as const) for (const y of [41, 48]) a.put(p, 'minicommander', 36 + p * 23, y); // kaikki ovat yhteydessä
    const sends = [pipe(), pipe()], sizes: number[][] = [[], []];
    let ms = 0;
    for (let t = 0; t < 20 * TPS; t++) {
      a.run(1);
      if (t === 10) for (const p of [0, 1] as const) {
        const ids = a.view(p).own.filter((u) => u.kind !== 'commander' && u.kind !== 'minicommander').map((u) => u.id);
        for (let k = 0; k < 10; k++) a.command({ unitIds: ids.slice(k * 10, k * 10 + 10), kind: 'attack', points: [{ x: p === 0 ? 54 : 41, y: 41 + k }] }, p);
      }
      for (const p of [0, 1] as const) {
        const v = a.view(p), t0 = performance.now(), r = sends[p](v);
        ms += performance.now() - t0;
        if (t > 0) sizes[p].push(r.size);
        if (!same(r.back, v)) expect(r.back).toEqual(v);
      }
    }
    const worst = Math.max(...sizes.map((s) => Math.max(...s.map((_, i) => s.slice(i, i + TPS).reduce((x, y) => x + y, 0)))));
    const mean = sizes[0].reduce((x, y) => x + y, 0) / 20;
    console.log(`100 + 100 joukkoa, nopeus 1: keskimäärin ${(mean / 1000).toFixed(1)} kt/s, huippu ${(worst / 1000).toFixed(1)} kt/s, pakkaus ja purku ${(ms / 800).toFixed(2)} ms`);
    expect(worst).toBeLessThan(100_000);
    expect(mean * 2).toBeLessThan(100_000); // suurin nopeus
  }, 300_000);
});
