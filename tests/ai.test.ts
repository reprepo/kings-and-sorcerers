// Tekoälyvastustaja (docs/VAIHE6.md): säännöt, joita se noudattaa, ja toipuminen huijauksista ja tappioista.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createAi, type Level } from '../src/ai/index';
import { SKILLS } from '../src/ai/levels';
import { createMind, foeBase, look } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { createWar, guessFoe, pickWave, waveCap } from '../src/ai/war';
import { createMatch } from '../src/sim/game';
import { T, TPS, idx, type CommandSpec, type Game, type GameView, type Mark, type OwnView, type UnitKind } from '../src/sim/types';
import { playAis } from './ai-match';

const files = readdirSync('src/ai').map((name) => ({ name, text: readFileSync(`src/ai/${name}`, 'utf8') }));

/** Oikean ottelun alkunäkymä, jota testi muokkaa, ja paikka, joka vain kirjaa käskyt. */
function stage(change: (v: GameView) => void): { game: Game; view: GameView; orders: CommandSpec[] } {
  const seat = createMatch({ seed: 'näyttämö', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] }).seat(0);
  const view = structuredClone(seat.view()), orders: CommandSpec[] = [];
  change(view);
  return { view, orders, game: { ...seat, seed: 'näyttämö', view: () => view, command: (o) => { orders.push(o); }, train: () => 'ok', canTrain: () => 'ok' } };
}
const unit = (v: GameView, id: number, kind: UnitKind, more: Partial<OwnView> = {}): OwnView => ({ ...v.own[0], id, kind, ...more });
const marks = (n: number, x: number, y: number, tick: number): [number, Mark][] => Array.from({ length: n }, (_, i) => [900 + i, { id: 900 + i, kind: 'swordsman', x: x + (i % 5), y: y + Math.floor(i / 5), tick }]);

describe('rajat', () => {
  it('tuo simistä vain tyypit, luvut ja rajapinnan, eikä käytä kelloa, satunnaisuutta tai paljastusta', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const { name, text } of files) {
      for (const [, from] of text.matchAll(/from '([^']+)'/g)) expect(from, name).toMatch(/^(\.\/[\w-]+|\.\.\/sim\/(types|data|game))$/);
      expect(text, name).not.toMatch(/Math\.random|Date\b|performance|reveal|setTimeout|Math\.(sin|cos|pow|hypot)/);
    }
  });

  it('sama siemen antaa saman ottelun, ja ajattelu on nopeaa', () => {
    const play = () => {
      const trace: string[] = [];
      const r = playAis('toisto', [{ faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'normal' }], 12, {
        each: (views) => trace.push(views.map((v) => `${v.resources.gold}/${v.resources.wood}/${v.own.map((u) => `${u.id}:${u.x.toFixed(3)},${u.y.toFixed(3)}`).join(' ')}`).join('|')),
      });
      return { trace: trace.join('\n'), ms: r.msPerStep };
    };
    const a = play(), b = play();
    expect(a.trace === b.trace).toBe(true);
    expect(Math.min(a.ms, b.ms)).toBeLessThan(1);
  }, 60_000);
});

describe('oudot näkymät', () => {
  const tryAll = (change: (v: GameView) => void): CommandSpec[] => (['easy', 'normal', 'hard'] as Level[]).flatMap((level) => {
    const s = stage(change), ai = createAi({ seed: 'outo', level });
    for (let i = 0; i < 1200; i++) { s.view.tick++; ai.step(s.game); }
    return s.orders;
  });

  it('tappio, tyhjä näkymä, kuningas yksin ja työläiset poissa eivät kaada sitä', () => {
    expect(tryAll((v) => { v.result = 'lost'; v.own = []; })).toEqual([]);
    tryAll((v) => { v.own = []; v.buildings = []; });
    tryAll((v) => { v.tick = 30_000; v.chart.terrain.fill(T.UNKNOWN); });
    tryAll((v) => { v.tick = 30_000; v.chart.terrain.fill(T.WATER); v.resources = { gold: 5000, wood: 5000, foodUsed: 0, foodCap: 0 }; });
    tryAll((v) => {
      v.tick = 30_000;
      v.buildings = [{ id: 50, kind: 'main', x: 10, y: 10, size: 3, hp: 1500, maxHp: 1500, progress: 1, builders: 0, queue: [] }];
      v.own.push(unit(v, 60, 'swordsman'), unit(v, 61, 'sorcerer', { mana: 100 }), unit(v, 62, 'scout', { live: false, seenAt: 100 }));
    });
  });

  it('kaiken menettänyt kuningas ei jää seisomaan', () => {
    const orders = tryAll((v) => { v.tick = 30_000; v.buildings = []; v.resources = { gold: 10, wood: 0, foodUsed: 0, foodCap: 0 }; });
    expect(orders.some((o) => o.kind === 'attack')).toBe(true);
  });
});

describe('huijatuksi tuleminen', () => {
  it('kartalle piirretty armeija pelottaa, kunnes paikka nähdään tyhjänä', () => {
    const s = stage((v) => { v.tick = 12 * 60 * TPS; }), m = createMind(s.game, SKILLS.hard, new Dice('x')), base = foeBase(m);
    s.view.chart.seenAt[idx(Math.floor(base.x), Math.floor(base.y))] = s.view.tick - 100;
    look(m);
    const calm = guessFoe(m);
    for (const [id, k] of marks(25, base.x - 4, base.y - 4, s.view.tick - 100)) s.view.chart.marks.set(id, k);
    look(m);
    const scared = guessFoe(m);
    expect(scared).toBeGreaterThan(calm + 400);
    // Uusi scout näkee paikan tyhjänä: merkinnät katoavat kartalta.
    s.view.chart.marks.clear(); s.view.chart.seenAt.fill(s.view.tick); s.view.tick += 40;
    look(m);
    expect(guessFoe(m)).toBeLessThan(calm + 100);
  });

  it('omat silmät voittavat väärennetyn sillan, ja paikka jää epäilyttäväksi', () => {
    const tile = idx(40, 40), s = stage((v) => { v.chart.terrain[tile] = T.BRIDGE; v.chart.seenAt[tile] = 5; }), m = createMind(s.game, SKILLS.hard, new Dice('x'));
    expect(m.land[tile]).toBe(T.BRIDGE);
    s.view.lights.push({ x: 40.5, y: 40.5, px: 40.5, py: 40.5, r: 7 });
    s.view.liveTerrain[tile] = T.WATER; s.view.tick += 20;
    look(m);
    expect(m.land[tile]).toBe(T.WATER);
    expect(m.doubts.some((d) => Math.abs(d.at.x - 40.5) < 2 && !d.checked)).toBe(true);
    // Valo sammuu, ja sama valhe tulee uudestaan: siihen ei enää uskota.
    s.view.lights.pop(); s.view.tick += 20; s.view.chart.seenAt[tile] = s.view.tick; s.view.chartVersion++;
    look(m);
    expect(m.land[tile]).toBe(T.WATER);
  });

  it('ottelut ratkeavat, vaikka kummankin ensimmäinen piirros on väärennetty', () => {
    for (const seed of ['valhe1', 'valhe2', 'valhe3']) {
      const r = playAis(seed, [{ faction: 'brute', level: 'normal' }, { faction: 'brute', level: 'normal' }], 35, { forgedStart: true });
      expect(r.winner, seed).not.toBeNull();
    }
  }, 60_000);
});

describe('hyökkäysaallot ja vaikeustasot', () => {
  it('vaikeustasot kasvavat järjestyksessä ja aaltoraja rajoittaa ensimmäisen hyökkäyksen koon', () => {
    expect(SKILLS.easy.workers).toBeLessThan(SKILLS.normal.workers);
    expect(SKILLS.normal.workers).toBeLessThan(SKILLS.hard.workers);
    expect(SKILLS.easy.army).toBeLessThan(SKILLS.normal.army);
    expect(SKILLS.normal.army).toBeLessThan(SKILLS.hard.army);
    expect(SKILLS.easy.wave).toBeLessThan(SKILLS.normal.wave);
    expect(SKILLS.normal.wave).toBeLessThan(SKILLS.hard.wave);

    const s = stage(() => {}), m = createMind(s.game, SKILLS.normal, new Dice('aalto')), w = createWar(m);
    expect(waveCap(m, w)).toBe(SKILLS.normal.wave);
    expect(waveCap(m, w, 1)).toBe(SKILLS.normal.wave + SKILLS.normal.waveStep);
    expect(waveCap(m, w, 10)).toBe(SKILLS.normal.army);

    const many = [
      ...Array.from({ length: 15 }, (_, i) => unit(s.view, 100 + i, 'swordsman')),
      ...Array.from({ length: 10 }, (_, i) => unit(s.view, 200 + i, 'archer')),
      ...Array.from({ length: 10 }, (_, i) => unit(s.view, 300 + i, 'spearman')),
    ];
    const picked = pickWave(many, 20);
    const food = picked.reduce((a, u) => a + (u.kind === 'spearman' ? 1 : 2), 0);
    expect(food).toBeLessThanOrEqual(20);
    expect(food).toBeGreaterThanOrEqual(18);
    // Tasapainoinen kokoonpano: mukana kaikkia lajeja.
    expect(new Set(picked.map((u) => u.kind))).toEqual(new Set(['swordsman', 'archer', 'spearman']));
  });
});
