import { describe, expect, it } from 'vitest';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { createScenario } from '../src/sim/scenario';
import { COMMAND_RADIUS, T, TPS, idx, type Game, type GameView } from '../src/sim/types';
import { arena, gap } from './arena';

const soldiers = (v: GameView): number[] => v.own.filter((o) => o.kind === 'swordsman' || o.kind === 'archer').map((o) => o.id);
const SEEDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const realSite = (seed: string) => generateMap(seed).sites.find((s) => s.real)!;
/** Oikeat sillat: ensin vartioitu, sitten vapaa. */
function bridges(seed: string) {
  const { world, patrols } = createScenario(seed);
  const patrolling = new Set(patrols.flatMap((p) => p.ids));
  const guards = (far: { x: number; y: number }): number => world.units.filter((u) => u.team === 1 && !patrolling.has(u.id) && gap(u, far) < 7).length;
  return generateMap(seed).sites.filter((s) => s.real).sort((a, b) => guards(b.far) - guards(a.far));
}

/** Yksinkertainen pelaaja: kaikki tai osa joukoista oikean sillan yli linnaa kohti. */
function charge(g: Game, parts: number, gapSec: number, site = realSite(g.seed)): GameView['result'] {
  const m = generateMap(g.seed);
  for (let i = 0; i < 100; i++) g.step();
  const all = soldiers(g.view());
  for (let p = 0; p < parts; p++) {
    g.command({ unitIds: all.filter((_, i) => i % parts === p), kind: 'attack', points: [site.near, site.far, m.enemyBase], strength: 1 });
    for (let i = 0; i < gapSec * TPS; i++) g.step();
  }
  while (!g.view().result && g.view().tick < 600 * TPS) g.step();
  return g.view().result;
}

describe('asetelma', () => {
  it('joukot, alkukartta ja palaava scout', () => {
    for (const seed of SEEDS) {
      const v = createGame(seed).view();
      const count = (k: string): number => v.own.filter((o) => o.kind === k).length;
      expect([count('commander'), count('swordsman'), count('archer'), count('scout')]).toEqual([1, 10, 6, 4]);
      expect(v.own.filter((o) => !o.live).map((o) => o.kind)).toEqual(['scout']);
      expect(v.enemies).toEqual([]);
      expect(v.chart.marks.size).toBe(0);
      expect(v.log.map((l) => l.text)).toEqual(['Yksi scout on palaamassa tukikohtaan piirroksen kanssa.']);
      expect(v.own.find((o) => o.kind === 'commander')!.stance).toBe('whenAttacked');
      for (const o of v.own) if (o.kind === 'swordsman' || o.kind === 'archer') expect(o.stance).toBe('fireAtWill');
    }
  });

  it('neljäs scout tuo väärennetyn kartan, jonka muu osa on totta', () => {
    for (const seed of SEEDS) {
      const { terrain, sites } = generateMap(seed);
      const fake = sites.find((s) => !s.real)!;
      const s = createScenario(seed);
      const g = createGame(seed);
      for (let i = 0; i < 200; i++) g.step();
      const v = g.view();
      expect(v.own.filter((o) => o.kind === 'scout' && o.live)).toHaveLength(4);
      for (const t of fake.tiles) expect(v.chart.terrain[t]).toBe(T.BRIDGE);
      expect(v.chart.terrain[idx(Math.floor(fake.far.x), Math.floor(fake.far.y))]).toBe(T.GRASS);
      v.chart.terrain.forEach((t, i) => { if (t !== T.UNKNOWN && !fake.tiles.includes(i)) expect(t).toBe(terrain[i]); });
      expect(s.deception.fakeMarks).toHaveLength(10);
      for (const p of s.deception.fakeMarks) expect([...v.chart.marks.values()].some((m) => gap(m, p) < 0.01)).toBe(true);
      const surveyed = sites.filter((x) => x.real).filter((x) => x.tiles.every((t) => v.chart.terrain[t] === T.BRIDGE));
      expect(surveyed.length).toBeGreaterThan(0);
    }
  });
});

describe('näkymä ei vuoda totuutta', () => {
  it('viholliset ja osumat näkyvät vain valoissa, edellinen paikka pitää paikkansa', () => {
    const g = createGame('vuoto');
    const m = generateMap('vuoto'), site = realSite('vuoto');
    for (let i = 0; i < 100; i++) g.step();
    g.command({ unitIds: soldiers(g.view()).slice(0, 8), kind: 'attack', points: [site.near, m.enemyBase], strength: 1 });
    let prev = g.view();
    for (let i = 0; i < 3000 && !g.view().result; i++) {
      g.step();
      const v = g.view();
      const lit = (p: { x: number; y: number }): boolean => v.lights.some((l) => gap(l, p) <= l.r + 1e-9);
      for (const e of v.enemies) expect(lit(e)).toBe(true);
      for (const h of v.hits) expect(lit(h.from) && lit(h.to)).toBe(true);
      expect(v.lights).toHaveLength(v.own.filter((o) => o.live).length + 1); // + oma linna
      for (const o of v.own) {
        expect(o.live).toBe(gap(o, v.commander) <= COMMAND_RADIUS && o.seenAt === v.tick);
        const was = prev.own.find((p) => p.id === o.id);
        if (o.live && was?.live) expect([o.px, o.py]).toEqual([was.x, was.y]);
        if (!o.live) expect([o.px, o.py]).toEqual([o.x, o.y]);
      }
      prev = v;
    }
  });

  it('versiot kasvavat vain, kun sisältö muuttuu', () => {
    const g = createGame('versio');
    const scout = g.view().own.find((o) => o.kind === 'scout' && o.live)!;
    for (let i = 0; i < 100; i++) g.step();
    const key = (v: GameView): string => v.chart.terrain.join() + JSON.stringify([...v.chart.marks]);
    g.command({ unitIds: [scout.id], kind: 'move', points: [realSite('versio').near], strength: 1 });
    let [content, live, cv, lv] = [key(g.view()), g.view().liveTerrain.slice(), g.view().chartVersion, g.view().liveTerrainVersion];
    for (let i = 0; i < 900; i++) {
      g.step();
      const v = g.view();
      if (v.chartVersion === cv) { if (i % 20 === 0) expect(key(v)).toBe(content); }
      else { expect(key(v)).not.toBe(content); content = key(v); cv = v.chartVersion; }
      const same = v.liveTerrain.every((t, k) => t === live[k]);
      expect(v.liveTerrainVersion === lv).toBe(same);
      live = v.liveTerrain.slice(); lv = v.liveTerrainVersion;
    }
  });
});

describe('ottelun loppu', () => {
  it('voitto, kun vihollisen pääkomentaja kuolee, ja tappio, kun oma kuolee tai joukot loppuvat', () => {
    const win = arena();
    win.w.commanders[1].dead = true;
    win.run(1);
    expect(win.result).toBe('won');
    const lose = arena();
    lose.w.commanders[0].dead = true;
    lose.run(1);
    expect(lose.result).toBe('lost');
    const empty = arena();
    for (const u of empty.w.units) if (u.kind === 'swordsman') u.dead = true;
    empty.put(0, 'scout', 13.5, 14.5);
    empty.run(1);
    expect(empty.result).toBe('lost');
  });

  it('totuuden näkee vasta lopussa, eikä ottelu sen jälkeen enää etene', () => {
    const g = createGame('a');
    expect(() => g.reveal()).toThrow();
    expect(charge(g, 1, 0, bridges('a')[1])).toBe('won');
    const r = g.reveal(), fake = generateMap('a').sites.find((s) => !s.real)!;
    expect(r.fakeBridgeTiles).toEqual(fake.tiles);
    expect(r.fakeMarks).toHaveLength(10);
    expect(r.lies.length).toBeGreaterThanOrEqual(2);
    expect(r.units.some((u) => u.team === 1 && u.kind === 'commander')).toBe(false);
    const tick = g.view().tick;
    g.step();
    g.command({ unitIds: soldiers(g.view()), kind: 'stop', points: [], strength: 1 });
    expect(g.view().tick).toBe(tick);
  });

  it('tasapaino: sillan valinta ratkaisee, ja osissa lähetetty joukko häviää', () => {
    const seeds = Array.from({ length: 20 }, (_, i) => `t${i}`);
    const wins = (parts: number, gapSec: number, bridge: 0 | 1): number =>
      seeds.filter((s) => charge(createGame(s), parts, gapSec, bridges(s)[bridge]) === 'won').length;
    const guarded = wins(1, 0, 0), free = wins(1, 0, 1), halves = wins(2, 40, 0);
    expect(free).toBeGreaterThanOrEqual(15);
    expect(guarded).toBeGreaterThanOrEqual(6);
    expect(guarded).toBeLessThanOrEqual(15);
    expect(free).toBeGreaterThan(guarded);
    expect(halves).toBeLessThanOrEqual(4);
  }, 60_000);
});

it('sama seed ja samat käskyt antavat saman ottelun', () => {
  const [a, b] = [createGame('toisto'), createGame('toisto')];
  const m = generateMap('toisto');
  for (let i = 0; i < 2400; i++) {
    for (const g of [a, b]) {
      if (i === 60) g.command({ unitIds: soldiers(g.view()).slice(0, 10), kind: 'attack', points: [realSite('toisto').near, m.enemyBase], strength: 1 });
      if (i === 300) g.command({ unitIds: g.view().own.map((o) => o.id), kind: 'move', points: [m.sites[0].near], strength: 2, stance: 'whenAttacked' });
      g.step();
    }
    if (i % 10 === 0) expect(a.view()).toEqual(b.view());
  }
});

it('askel on nopea', () => {
  const g = createGame('nopeus'), m = generateMap('nopeus');
  g.command({ unitIds: g.view().own.map((o) => o.id), kind: 'attack', points: [realSite('nopeus').near, m.enemyBase], strength: 1 });
  const t = performance.now();
  for (let i = 0; i < 1200; i++) { g.step(); g.view(); }
  expect((performance.now() - t) / 1200).toBeLessThan(2);
});
