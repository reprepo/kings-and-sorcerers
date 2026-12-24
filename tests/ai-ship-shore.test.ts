// Botin tyhjä kuljetuslaiva kotirannassa oikeassa ottelussa: ihmisen miekkamiehet kahlaavat sen kimppuun. Yksikkötesti
// (ai-fleet, "lyövät joukot rannassa") asetti laivan joutilaaksi ja vihollisen valmiiksi viereen, eikä nähnyt, että pelissä laiva
// ehtii alkaa ampua ennen kuin tekoäly ajattelee. Silloin vanha sääntö ohitti sen, ja laiva upposi noin kuudessa sekunnissa.
import { describe, expect, it } from 'vitest';
import { createAi, type Level } from '../src/ai/index';
import { createLocalMatch } from '../src/sim/game';
import { computeRegions } from '../src/sim/regions';
import { MAP_SIZES, T, TPS, type Vec } from '../src/sim/types';

const N = MAP_SIZES.large;
/** Botti pelaa paikkaa 1, ja sen tyhjä kuljetuslaiva on telakkansa valossa rannassa. Joukot nousevat maihin (land) viiden ruudun päähän laivasta. */
function moored(seed: string, level: Level) {
  const { match, dev } = createLocalMatch({
    seed, mapSize: N, mapKind: 'archipelago', seasons: false, dayNight: false,
    players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
  });
  const game = match.seat(0), bot = match.seat(1), ai = createAi({ seed: `${seed}/1`, level });
  const run = (steps: number): void => { for (let i = 0; i < steps; i++) { ai.step(bot); match.step(); } };
  run(20 * TPS);
  const truth = dev.truth(game.view(), 0), t = truth.chart.terrain, r = computeRegions(t), king = truth.enemies.find((u) => u.kind === 'commander')!;
  const home = r.island[Math.floor(king.y) * N + Math.floor(king.x)];
  // Kuningasta lähin rantavesi, jonka takana on viisi ruutua avointa nurmea.
  let dock: Vec | null = null, land: Vec | null = null, best = Infinity;
  for (let i = 0; i < N * N; i++) {
    const x = i % N, y = Math.floor(i / N), d = Math.hypot(x + 0.5 - king.x, y + 0.5 - king.y);
    if (t[i] !== T.WATER || d >= best) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const lane = [1, 2, 3, 4, 5].flatMap((k) => [-1, 0, 1].map((s) => (y + dy * k + dx * s) * N + x + dx * k + dy * s));
      if (lane.every((q) => t[q] === T.GRASS && r.island[q] === home)) { dock = { x: x + 0.5, y: y + 0.5 }; land = { x: dock.x + dx * 5, y: dock.y + dy * 5 }; best = d; break; }
    }
  }
  dev.setRules({ who: 0, contact: true, free: false, fastBuild: false, fastTrain: false, god: false, mana: false, endless: false, scriptOff: true });
  const spots = Array.from({ length: 19 * 19 }, (_, i) => ({ x: Math.floor(dock!.x) + (i % 19) - 9, y: Math.floor(dock!.y) + Math.floor(i / 19) - 9 }));
  const away = (q: Vec): number => Math.hypot(q.x + 1.5 - dock!.x, q.y + 1.5 - dock!.y);
  const yard = spots.filter((q) => away(q) >= 3).sort((p, q) => away(p) - away(q)).some((q) => dev.spawnBuilding(1, 'shipyard', q) === 'ok');
  const old = new Set(bot.view().own.map((u) => u.id));
  dev.spawnUnits(1, 'transportShip', 1, dock!); run(1);
  const ship = bot.view().own.find((u) => !old.has(u.id) && u.kind === 'transportShip')!.id;
  run(1);
  const strike = (kind: 'swordsman' | 'archer', count: number): number[] => {
    const mine = new Set(game.view().own.map((u) => u.id));
    dev.spawnUnits(0, kind, count, land!); run(1);
    const men = game.view().own.filter((u) => !mine.has(u.id) && u.kind === kind).map((u) => u.id);
    game.command({ unitIds: men, kind: 'attack', points: [dock!] });
    return men;
  };
  const health = (): number => { const t = dev.thing(ship); return t && 'maxHp' in t ? t.hp / t.maxHp! : 0; };
  return { yard, dev, run, strike, health };
}
/** Kolme miekkamiestä lähtee laivan kimppuun. */
function raid(seed: string, level: Level, wait: number) {
  const { yard, run, strike, health } = moored(seed, level);
  run(wait * TPS);
  strike('swordsman', 3);
  run(12 * TPS);
  return { yard, left: health() };
}

describe('botin kuljetuslaiva kotirannassa', () => {
  for (const level of ['easy', 'normal', 'hard'] as Level[]) for (const wait of [0, 15]) {
    it(`${level}, laiva ollut rannassa ${wait} s: miekkamiehet eivät saa sitä kiinni`, () => {
      for (const seed of ['testi0', 'testi1', 'testi2']) {
        const { yard, left } = raid(seed, level, wait);
        expect(yard, seed).toBe(true);
        expect(left, seed).toBe(1);
      }
    }, 60_000);
  }
  // Laiva lähti ulapalle heti, kun kunto ylitti 60 %, eikä työläinen yltänyt enää siihen: korjaus jäi 62–91 prosenttiin.
  for (const level of ['easy', 'normal', 'hard'] as Level[]) it(`${level}: vaurioitunut laiva korjataan täyteen kuntoon`, () => {
    const { yard, dev, run, strike, health } = moored('testi0', level);
    dev.addResources(1, 1500, 1500);
    const men = strike('archer', 6);
    for (let i = 0; i < 60 * TPS && health() > 0.45; i++) run(1);
    dev.remove(men);
    expect(yard && health() > 0 && health() <= 0.45).toBe(true);
    for (let i = 0; i < 240 && health() < 1; i++) run(TPS);
    expect(health()).toBe(1);
  }, 60_000);
});
