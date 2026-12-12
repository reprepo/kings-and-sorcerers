import { describe, expect, it } from 'vitest';
import { START } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { createScenario, type Scenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { commandUnits } from '../src/sim/belief';
import { BASE_RADIUS, COMMAND_RADIUS, T, TPS, idx, type CommandSpec, type Game, type GameView, type Vec } from '../src/sim/types';
import { addUnit, type Unit } from '../src/sim/world';
import { buildView } from '../src/sim/view';
import { centreOf } from '../src/sim/places';
import { arena, gap } from './arena';

const SEEDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const kingOf = (v: GameView): number => v.own.find((o) => o.kind === 'commander')!.id;
const realSite = (seed: string) => generateMap(seed).sites.find((s) => s.real)!;
/** Päärakennuksen paikka aloituspaikan kohdalle tai siitä siirrettynä. */
const mainSpec = (king: number, base: Vec, dx = 0, dy = 0): CommandSpec =>
  ({ unitIds: [king], kind: 'build', building: 'main', points: [{ x: Math.floor(base.x) - 1 + dx, y: Math.floor(base.y) - 1 + dy }], strength: 1 });
const steps = (g: Game, n: number): void => { for (let i = 0; i < n; i++) g.step(); };

describe('asetelma', () => {
  it('pelaajalla on vain kuningas ja varat, ja näkymässä ei ole muuta', () => {
    for (const seed of SEEDS) {
      const v = createGame(seed).view(), m = generateMap(seed);
      expect(v.own.map((o) => [o.kind, o.live, o.stance])).toEqual([['commander', true, 'whenAttacked']]);
      expect(v.resources).toEqual({ ...START, foodUsed: 0, foodCap: 0 });
      expect(v.buildings).toEqual([]);
      expect(v.enemies).toEqual([]);
      expect(v.chart.marks.size).toBe(0);
      expect(v.base).toEqual(m.playerBase);
      expect(v.log.map((l) => l.text)).toEqual(['Yksi scout on palaamassa piirroksen kanssa. Se tulee perille, kun päärakennus on valmis.']);
      expect(v.chart.terrain[idx(m.mines[0].x, m.mines[0].y)]).toBe(T.MINE); // oma kaivos on alkukartalla
      expect(v.chart.terrain.filter((t) => t === T.MINE)).toHaveLength(4);
    }
  });

  it('scout tulee vasta, kun päärakennus on valmis, ja tuo väärennetyn kartan, jonka muu osa on totta', () => {
    for (const [k, seed] of SEEDS.entries()) {
      const s = createScenario(seed), w = s.world;
      const fake = generateMap(seed).sites.find((x) => !x.real)!;
      const run = (n: number): void => { for (let i = 0; i < n; i++) stepScenario(s); };
      run(k % 2 ? 60 * TPS : 0); // myös silloin, kun aloitus viivästyy
      const spot = [[0, 0], [4, 0], [0, -4], [-4, 2]][k % 4];
      commandUnits(w, s.belief, mainSpec(w.commanders[0].id, w.bases[0], spot[0], spot[1]));
      const own = () => w.buildings.find((b) => b.team === 0);
      while (!own()?.done) { expect(w.units.some((u) => u.kind === 'scout')).toBe(false); run(1); }
      const done = w.tick;
      expect(s.envoy!.unit).not.toBeNull();
      expect(s.belief.ghosts.has(s.envoy!.unit!.id)).toBe(false); // lähtee näkymättömistä
      while (s.envoy!.unit!.safe) run(1);
      expect(w.tick - done).toBeLessThan(20 * TPS);
      const chart = s.belief.chart, { deception } = s.envoy!;
      for (const t of fake.tiles) expect(chart.terrain[t]).toBe(T.BRIDGE);
      expect(chart.terrain[idx(Math.floor(fake.far.x), Math.floor(fake.far.y))]).toBe(T.GRASS);
      chart.terrain.forEach((t, i) => { if (t !== T.UNKNOWN && !fake.tiles.includes(i)) expect(t).toBe(w.terrain[i]); });
      expect(deception.fakeBridgeTiles).toEqual(fake.tiles);
      expect(deception.fakeMarks).toHaveLength(10);
      for (const p of deception.fakeMarks) expect([...chart.marks.values()].some((m) => gap(m, p) < 0.01)).toBe(true);
      expect(generateMap(seed).sites.some((x) => x.real && x.tiles.every((t) => chart.terrain[t] === T.BRIDGE))).toBe(true);
      expect(s.belief.log.some((l) => l.text.startsWith('Scout palasi ja toi piirroksen.'))).toBe(true);
    }
  });

  it('scout löytää perille, vaikka päärakennus olisi muualla tai tuhoutuisi ennen sen tuloa', () => {
    const s = createScenario('muualla'), w = s.world, king = w.commanders[0];
    const site = generateMap('muualla').sites.find((x) => x.real)!;
    for (const u of w.units) if (u.team === 1) u.stance = 'dontAttack'; // vartijat eivät ole tässä asia
    king.x = king.post.x = site.near.x; king.y = king.post.y = site.near.y;
    for (let i = 0; i < 2; i++) stepScenario(s);
    const raise = (): void => {
      w.gold = 400; w.wood = 200;
      for (let r = 0; r < 9 && !s.world.units.some((u) => u.build); r++) for (const [x, y] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r]]) {
        if (!king.build) commandUnits(w, s.belief, mainSpec(king.id, site.near, x, y));
      }
      for (let i = 0; i < 60 * TPS && !w.buildings.some((b) => b.team === 0 && b.done); i++) stepScenario(s);
      expect(w.buildings.some((b) => b.team === 0 && b.done)).toBe(true);
    };
    raise();
    w.buildings.find((b) => b.team === 0)!.hp = 0;
    for (let i = 0; i < 30 * TPS; i++) stepScenario(s);
    expect(s.envoy!.unit!.safe).toBe(true); // piirros on yhä mukana
    raise();
    for (let i = 0; i < 20 * TPS && s.envoy!.unit!.safe; i++) stepScenario(s);
    expect(s.envoy!.unit!.safe).toBe(false);
    expect(gap(s.envoy!.unit!, centreOf(w.buildings.find((b) => b.team === 0)!))).toBeLessThanOrEqual(BASE_RADIUS + 1.5);
  });
});

/** Ottelu, jossa pelaajalla on tukikohta ja joukkoja kentällä. Palauttaa tilanteen, joka etenee askeleittain. */
function campaign(seed: string, soldiers = 10): { s: Scenario; us: Unit[] } {
  const s = createScenario(seed), w = s.world;
  commandUnits(w, s.belief, mainSpec(w.commanders[0].id, w.bases[0]));
  const at = w.bases[0];
  const us = Array.from({ length: soldiers }, (_, i) => addUnit(w, 0, i % 3 === 2 ? 'archer' : 'swordsman', { x: at.x - 2 + (i % 5), y: at.y + 3 + Math.floor(i / 5) }, s.belief.chart.terrain.slice()));
  for (let i = 0; i < 45 * TPS; i++) stepScenario(s);
  return { s, us };
}

describe('näkymä ei vuoda totuutta', () => {
  it('viholliset ja osumat näkyvät vain valoissa, omat vain yhteydessä, ja edellinen paikka pitää paikkansa', () => {
    const { s, us } = campaign('vuoto'), w = s.world, m = generateMap('vuoto'), site = realSite('vuoto');
    commandUnits(w, s.belief, { unitIds: us.slice(0, 8).map((u) => u.id), kind: 'attack', points: [site.near, m.enemyBase], strength: 1 });
    const look = (): GameView => buildView(w, s.belief, null);
    let prev = look(), seen = 0;
    for (let i = 0; i < 3000 && !stepScenario(s); i++) {
      const v = look();
      const lit = (p: Vec): boolean => v.lights.some((l) => gap(l, p) <= l.r + 1e-9);
      seen += v.enemies.length;
      for (const e of v.enemies) expect(lit(e)).toBe(true);
      for (const h of v.hits) expect(lit(h.from) && lit(h.to)).toBe(true);
      expect(v.lights.length).toBeLessThanOrEqual(v.own.filter((o) => o.live).length + v.buildings.filter((b) => b.progress === 1).length);
      for (const o of v.own) {
        const home = (slack: number): boolean => v.buildings.some((b) => b.progress === 1 && gap(o, { x: b.x + 1.5, y: b.y + 1.5 }) <= 11 + slack);
        // Valossa seisova on aina oikea joukko, ja yhteys katkeaa vasta vähän reunan ulkopuolella.
        if (lit(o) && !o.missing) expect(o.live).toBe(true);
        if (o.live) expect(gap(o, v.commander) <= COMMAND_RADIUS + 0.5 || home(0.5) || v.lights.some((l) => gap(l, o) <= l.r + 0.5)).toBe(true);
        expect(o.live).toBe(o.seenAt === v.tick);
        const was = prev.own.find((p) => p.id === o.id);
        if (o.live && was?.live) expect([o.px, o.py]).toEqual([was.x, was.y]);
        if (!o.live) expect([o.px, o.py]).toEqual([o.x, o.y]);
      }
      prev = v;
    }
    expect(prev.own.some((o) => !o.live)).toBe(true);
  });

  it('hyökkäyksestä tai kaukaisesta kuolemasta ei näy mitään missään näkymän osassa', () => {
    const [x, y] = [arena(), arena()];
    const far = [x, y].map((a) => a.put(0, 'swordsman', 60.5, 15.5));
    const tree = idx(60, 60);
    for (const a of [x, y]) a.run(5);
    far[0].hp = 0; far[0].dead = true;                        // kuolema
    x.w.terrain[tree] = T.FOREST;                             // maasto, jota kukaan ei näe
    x.w.units.find((u) => u.kind === 'commander' && u.team === 1)!.hp = 7; // vihollisen tila
    for (let i = 0; i < 300; i++) { x.run(1); y.run(1); expect(x.view()).toEqual(y.view()); }
    expect(x.view().resources.foodUsed).toBe(2); // kaatunut varaa ruokansa, kunnes pelaaja tietää
  });

  it('versiot kasvavat vain, kun sisältö muuttuu', () => {
    const { s } = campaign('versio', 0), w = s.world, b = s.belief;
    const scout = s.envoy!.unit!;
    const key = (): string => b.chart.terrain.join() + JSON.stringify([...b.chart.marks]);
    commandUnits(w, b, { unitIds: [scout.id], kind: 'move', points: [realSite('versio').near], strength: 1 });
    let [content, live, cv, lv] = [key(), b.liveTerrain.slice(), b.chartVersion, b.liveTerrainVersion];
    for (let i = 0; i < 900; i++) {
      stepScenario(s);
      if (b.chartVersion === cv) { if (i % 20 === 0) expect(key()).toBe(content); }
      else { expect(key()).not.toBe(content); content = key(); cv = b.chartVersion; }
      const same = b.liveTerrain.every((t, k) => t === live[k]);
      expect(b.liveTerrainVersion === lv).toBe(same);
      live = b.liveTerrain.slice(); lv = b.liveTerrainVersion;
    }
  });
});

describe('ottelun loppu', () => {
  it('voitto, kun vihollisen kuningas kuolee, ja tappio vain, kun oma kuolee', () => {
    const win = arena();
    win.w.commanders[1].dead = true;
    win.run(1);
    expect(win.result).toBe('won');
    expect(win.texts()).toContain('Vihollisen kuningas on kaatunut. Voitto!');
    const lose = arena();
    lose.w.commanders[0].dead = true;
    lose.run(1);
    expect(lose.result).toBe('lost');
    expect(lose.texts()).toContain('Kuningas on kaatunut. Tappio.');
    const empty = arena(); // ei joukkoja, ja ainoa rakennus tuhoutuu
    empty.w.buildings[0].hp = 0;
    empty.run(50);
    expect(empty.view().buildings).toEqual([]);
    expect(empty.result).toBeNull();
  });

  it('totuuden näkee vasta lopussa, eikä ottelu sen jälkeen enää etene', () => {
    const g = createGame('a');
    expect(() => g.reveal()).toThrow();
    const king = kingOf(g.view());
    g.command(mainSpec(king, g.view().base));
    steps(g, 45 * TPS);
    while (!g.view().result) g.step(); // mitään tekemättömän kuningas kaatuu hyökkäyksiin
    expect(g.view().result).toBe('lost');
    const r = g.reveal(), fake = generateMap('a').sites.find((s) => !s.real)!;
    expect(r.fakeBridgeTiles).toEqual(fake.tiles);
    expect(r.fakeMarks).toHaveLength(10);
    expect(r.lies.length).toBeGreaterThanOrEqual(2);
    expect(r.units.some((u) => u.team === 1 && u.kind === 'commander')).toBe(true);
    const tick = g.view().tick;
    g.step();
    g.command({ unitIds: [king], kind: 'stop', points: [], strength: 1 });
    expect(g.train(g.view().buildings[0]?.id ?? 0, 'worker')).toBe('notPossible');
    expect(g.view().tick).toBe(tick);
  }, 30_000);
});

it('sama seed ja samat käskyt antavat saman ottelun', () => {
  const [a, b] = [createGame('toisto'), createGame('toisto')];
  for (let i = 0; i < 8000; i++) {
    for (const g of [a, b]) {
      const v = g.view();
      if (i === 60) g.command(mainSpec(kingOf(v), v.base));
      if (i > 700 && i % 100 === 0 && v.buildings[0]) g.train(v.buildings[0].id, 'worker');
      if (i === 2500) g.command({ unitIds: v.own.map((o) => o.id), kind: 'gather', points: [treeNear(v)], strength: 1 });
      if (i === 3500) g.command({ unitIds: v.own.map((o) => o.id), kind: 'move', points: [generateMap('toisto').sites[0].near], strength: 2, returnHome: true });
      g.step();
    }
    if (i % 25 === 0) expect(a.view()).toEqual(b.view());
  }
}, 30_000);

function treeNear(v: GameView): Vec {
  let best = { x: 0, y: 0 }, bestD = Infinity;
  v.chart.terrain.forEach((t, i) => {
    const p = { x: (i % 96) + 0.5, y: Math.floor(i / 96) + 0.5 };
    if (t === T.FOREST && gap(p, v.base) < bestD) { best = p; bestD = gap(p, v.base); }
  });
  return best;
}
