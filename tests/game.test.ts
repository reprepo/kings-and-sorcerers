import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { START } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { createScenario, practice, type Scenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { canPlaceOn } from '../src/sim/buildings';
import { commandUnits } from '../src/sim/belief';
import { BASE_RADIUS, COMMAND_RADIUS, T, TPS, idx, type CommandSpec, type Game, type GameView, type Vec } from '../src/sim/types';
import { addUnit, type Unit } from '../src/sim/world';
import { buildView } from '../src/sim/view';
import { centreOf } from '../src/sim/places';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { STATS, speedOf } from '../src/sim/units';
import { arena, gap } from './arena';

const SEEDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const kingOf = (v: GameView): number => v.own.find((o) => o.kind === 'commander')!.id;
const realSite = (seed: string) => generateMap(seed).sites.find((s) => s.real)!;
/** Päärakennuksen paikka aloituspaikan kohdalle tai siitä siirrettynä. */
const mainSpec = (king: number, base: Vec, dx = 0, dy = 0): CommandSpec =>
  ({ unitIds: [king], kind: 'build', building: 'main', points: [{ x: Math.floor(base.x) - 1 + dx, y: Math.floor(base.y) - 1 + dy }] });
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
      expect(v.log.map((l) => l.text)).toEqual(['Yksi tiedustelija on palaamassa piirroksen kanssa, ja velhon oppilas tulee sen mukana. Ne tulevat perille, kun päärakennus on valmis.']);
      expect(v.chart.terrain[idx(m.mines[0].x, m.mines[0].y)]).toBe(T.MINE); // oma kaivos on alkukartalla
      expect(v.chart.terrain.filter((t) => t === T.MINE)).toHaveLength(4);
    }
  });

  it('scout tulee vasta, kun päärakennus on valmis, ja tuo väärennetyn kartan, jonka muu osa on totta', () => {
    for (const [k, seed] of SEEDS.entries()) {
      const s = createScenario(practice(seed)), w = s.world;
      const fake = s.envoys[0].fake;
      const run = (n: number): void => { for (let i = 0; i < n; i++) stepScenario(s); };
      run(k % 2 ? 60 * TPS : 0); // myös silloin, kun aloitus viivästyy
      const base = w.players[0].base;
      const pref = [[0, 0], [4, 0], [0, -4], [-4, 2]][k % 4];
      const spot = [pref, [0, 4], [-4, 0], [0, 0]].find(([dx, dy]) =>
        canPlaceOn(w.ground[0], 'main', { x: Math.floor(base.x) - 1 + dx, y: Math.floor(base.y) - 1 + dy }) === 'ok',
      ) ?? [0, 0];
      commandUnits(w, w.players[0].belief!, mainSpec(w.players[0].king.id, base, spot[0], spot[1]));
      const own = () => w.buildings.find((b) => b.team === 0);
      for (let guard = 0; !own()?.done && guard < 60 * TPS; guard++) { expect(w.units.some((u) => u.kind === 'scout')).toBe(false); run(1); }
      expect(own()?.done).toBe(true);
      const done = w.tick;
      expect(s.envoys[0].unit).not.toBeNull();
      expect(w.players[0].belief!.ghosts.has(s.envoys[0].unit!.id)).toBe(false); // lähtee näkymättömistä
      for (let guard = 0; s.envoys[0].unit!.safe && guard < 30 * TPS; guard++) run(1);
      expect(s.envoys[0].unit!.safe).toBe(false);
      expect(w.tick - done).toBeLessThan(20 * TPS);
      // Velhon oppilas kulkee scoutin rinnalla samaa vauhtia ja jää sitten tavalliseksi oppilaaksi.
      const { unit, pupil } = s.envoys[0];
      expect(gap(unit!, pupil!)).toBeLessThan(3);
      expect(w.units.filter((u) => u.owner === 0 && u.kind === 'apprentice')).toEqual([pupil]);
      for (let guard = 0; pupil!.safe && guard < 3 * TPS; guard++) run(1);
      expect([pupil!.safe, pupil!.dead, speedOf(pupil!)]).toEqual([false, false, STATS.apprentice.speed]);
      const chart = w.players[0].belief!.chart, { deception } = s.envoys[0];
      for (const t of fake.tiles) expect(chart.terrain[t]).toBe(T.BRIDGE);
      expect(chart.terrain[idx(Math.floor(fake.far.x), Math.floor(fake.far.y))]).toBe(T.GRASS);
      chart.terrain.forEach((t, i) => { if (t !== T.UNKNOWN && !fake.tiles.includes(i)) expect(t).toBe(w.ground[0][i]); });
      expect(deception.fakeBridgeTiles).toEqual(fake.tiles);
      expect(deception.fakeMarks).toHaveLength(10);
      for (const p of deception.fakeMarks) expect([...chart.marks.values()].some((m) => gap(m, p) < 0.01)).toBe(true);
      expect(generateMap(seed).sites.some((x) => x.real && x.tiles.every((t) => chart.terrain[t] === T.BRIDGE))).toBe(true);
      expect(w.players[0].belief!.log.some((l) => l.text.startsWith('Tiedustelija palasi ja toi piirroksen.'))).toBe(true);
    }
  });

  it('scout löytää perille, vaikka päärakennus olisi muualla tai tuhoutuisi ennen sen tuloa', () => {
    const s = createScenario(practice('muualla')), w = s.world, king = w.players[0].king;
    const site = generateMap('muualla').sites.find((x) => x.real)!;
    for (const u of w.units) if (u.team === 1) u.stance = 'dontAttack'; // vartijat eivät ole tässä asia
    king.x = king.post.x = site.near.x; king.y = king.post.y = site.near.y;
    for (let i = 0; i < 2; i++) stepScenario(s);
    const raise = (): void => {
      w.players[0].gold = 400; w.players[0].wood = 200;
      for (let r = 0; r < 9 && !s.world.units.some((u) => u.build); r++) for (const [x, y] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r]]) {
        if (!king.build) commandUnits(w, w.players[0].belief!, mainSpec(king.id, site.near, x, y));
      }
      for (let i = 0; i < 60 * TPS && !w.buildings.some((b) => b.team === 0 && b.done); i++) stepScenario(s);
      expect(w.buildings.some((b) => b.team === 0 && b.done)).toBe(true);
    };
    raise();
    w.buildings.find((b) => b.team === 0)!.hp = 0;
    for (let i = 0; i < 30 * TPS; i++) stepScenario(s);
    expect(s.envoys[0].unit!.safe).toBe(true); // piirros on yhä mukana
    expect(s.envoys[0].pupil!.safe).toBe(true);
    raise();
    for (let i = 0; i < 20 * TPS && s.envoys[0].unit!.safe; i++) stepScenario(s);
    expect(s.envoys[0].unit!.safe).toBe(false);
    expect(gap(s.envoys[0].unit!, centreOf(w.buildings.find((b) => b.team === 0)!))).toBeLessThanOrEqual(BASE_RADIUS + 1.5);
    for (let i = 0; i < 3 * TPS && s.envoys[0].pupil!.safe; i++) stepScenario(s);
    expect(s.envoys[0].pupil!.safe).toBe(false);
  });

  it('matkalla olevan oppilaan turva ja vauhti päättyvät, kun pelaaja käskee sitä itse', () => {
    const s = createScenario(practice('oma-käsky')), w = s.world, { king, base } = w.players[0];
    commandUnits(w, w.players[0].belief!, mainSpec(king.id, base, 0, 0));
    for (let i = 0; i < 90 * TPS && !s.envoys[0].pupil; i++) stepScenario(s);
    const pupil = s.envoys[0].pupil!;
    stepScenario(s);
    expect([pupil.safe, speedOf(pupil)]).toEqual([true, STATS.scout.speed]);
    receiveOrder(w, pupil, makeOrder(w, 0, { unitIds: [pupil.id], kind: 'stop', points: [] }, [pupil], pupil.nav.slice()));
    stepScenario(s);
    expect([pupil.safe, speedOf(pupil)]).toEqual([false, STATS.apprentice.speed]);
  });
});

/** Ottelu, jossa pelaajalla on tukikohta ja joukkoja kentällä. Palauttaa tilanteen, joka etenee askeleittain. */
function campaign(seed: string, soldiers = 10): { s: Scenario; us: Unit[] } {
  const s = createScenario(practice(seed)), w = s.world;
  commandUnits(w, w.players[0].belief!, mainSpec(w.players[0].king.id, w.players[0].base));
  const at = w.players[0].base;
  const us = Array.from({ length: soldiers }, (_, i) => addUnit(w, 0, i % 3 === 2 ? 'archer' : 'swordsman', { x: at.x - 2 + (i % 5), y: at.y + 3 + Math.floor(i / 5) }, w.players[0].belief!.chart.terrain.slice()));
  for (let i = 0; i < 45 * TPS; i++) stepScenario(s);
  return { s, us };
}

describe('näkymä ei vuoda totuutta', () => {
  it('viholliset ja osumat näkyvät vain valoissa, omat vain yhteydessä, ja edellinen paikka pitää paikkansa', () => {
    const { s, us } = campaign('vuoto'), w = s.world, m = generateMap('vuoto'), site = realSite('vuoto');
    commandUnits(w, w.players[0].belief!, { unitIds: us.slice(0, 8).map((u) => u.id), kind: 'attack', points: [site.near, m.enemyBase] });
    const look = (): GameView => buildView(w, w.players[0].belief!);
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
        // Valossa seisova elävä oma joukko on aina reaaliajassa, ja yhteys katkeaa vasta vähän reunan ulkopuolella.
        const real = w.byId.get(o.id);
        if (real && !real.dead && lit(real)) expect(o.live).toBe(true);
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
    x.w.ground[0][tree] = T.FOREST;                             // maasto, jota kukaan ei näe
    x.w.units.find((u) => u.kind === 'commander' && u.team === 1)!.hp = 7; // vihollisen tila
    for (let i = 0; i < 300; i++) { x.run(1); y.run(1); expect(x.view()).toEqual(y.view()); }
    expect(x.view().resources.foodUsed).toBe(2); // kaatunut varaa ruokansa, kunnes pelaaja tietää
  });

  it('versiot kasvavat vain, kun sisältö muuttuu', () => {
    const { s } = campaign('versio', 0), w = s.world, b = w.players[0].belief!;
    const scout = s.envoys[0].unit!;
    const key = (): string => b.chart.terrain.join() + JSON.stringify([...b.chart.marks]);
    commandUnits(w, b, { unitIds: [scout.id], kind: 'move', points: [realSite('versio').near] });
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
    win.foe.king.dead = true;
    win.run(1);
    expect(win.result).toBe('won');
    expect(win.texts()).toContain('Vihollisen kuningas on kaatunut. Voitto!');
    const lose = arena();
    lose.me.king.dead = true;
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
    const r = g.reveal();
    const bridge = r.fakes!.find((l) => l.tiles)!.tiles!, army = r.fakes!.find((l) => l.units)!.units!;
    expect(bridge.filter((_, i) => i % 2).every((t) => t === T.BRIDGE)).toBe(true);
    expect(generateMap('a').sites.some((s) => !s.real && JSON.stringify(s.tiles) === JSON.stringify(bridge.filter((_, i) => i % 2 === 0)))).toBe(true);
    expect(army.map((m) => m.kind)).toEqual([...Array(6).fill('swordsman'), ...Array(4).fill('archer')]);
    expect(r.fakes).toHaveLength(r.lies.length);
    expect(r.lies.length).toBeGreaterThanOrEqual(2);
    expect(r.units.some((u) => u.team === 1 && u.kind === 'commander')).toBe(true);
    const tick = g.view().tick;
    g.step();
    g.command({ unitIds: [king], kind: 'stop', points: [] });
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
      if (i === 2500) g.command({ unitIds: v.own.map((o) => o.id), kind: 'gather', points: [treeNear(v)] });
      if (i === 3500) g.command({ unitIds: v.own.map((o) => o.id), kind: 'move', points: [generateMap('toisto').sites[0].near], returnHome: true });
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
