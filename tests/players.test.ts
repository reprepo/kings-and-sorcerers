// Kaikki pelaajat ovat samanlaisia (docs/PELAAJAT.md): samat säännöt, oma tieto ja oma tulos jokaisella paikalla.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { observe, syncHoldings } from '../src/sim/belief';
import { train } from '../src/sim/buildings';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { START } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { COMMAND_RADIUS, T, TPS, idx, type Faction, type GameView, type MatchHandle, type MatchSetup, type PlayerId, type Team, type UnitKind, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { buildView } from '../src/sim/view';
import { blast } from '../src/sim/weapons';
import { addUnit, type Unit } from '../src/sim/world';
import { DUEL, FOUR, arena, gap, river, type Arena } from './arena';
import { SENSIBLE, playMatch } from './bot';

const other = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');
const duel = (seed: string, faction: Faction = 'brute', first: Team = 0): MatchSetup =>
  ({ seed, players: [{ faction, team: first, control: 'seat' }, { faction: other(faction), team: first === 0 ? 1 : 0, control: 'seat' }] });
const PAIR = [0, 1] as const;
const kingOf = (v: GameView) => v.own.find((u) => u.kind === 'commander')!;
/** Käskee kuninkaan rakentaa päärakennuksen aloituspaikalleen. */
const settle = (m: MatchHandle, id: PlayerId): void => {
  const g = m.seat(id), v = g.view();
  g.command({ unitIds: [kingOf(v).id], kind: 'build', building: 'main', points: [{ x: Math.floor(v.base.x) - 1, y: Math.floor(v.base.y) - 1 }], strength: 1 });
};
const run = (m: MatchHandle, n: number, each?: (tick: number) => void): void => { for (let i = 0; i < n; i++) { m.step(); each?.(m.tick); } };

/** Kentän piste pelaajan omasta kulmasta katsottuna: pelaajalle 1 kaikki on käännetty puoli kierrosta. */
const spot = (id: PlayerId, x: number, y: number): Vec => (id === 0 ? { x, y } : { x: 96 - x, y: 96 - y });
/** Sama rakennuksen vasemmalle yläruudulle. */
const corner = (id: PlayerId, x: number, y: number, size: number): Vec => (id === 0 ? { x, y } : { x: 96 - x - size, y: 96 - y - size });
const rich = (a: Arena): void => { for (const p of a.w.players) p.gold = p.wood = 20000; };
const put = (a: Arena, id: PlayerId, kind: UnitKind, x: number, y: number): Unit => { const p = spot(id, x, y); return a.put(id, kind, p.x, p.y); };

describe('ottelu kahdella paikalla', () => {
  it('kumpikin alkaa samasta: kuningas, varat ja oma alkukartta, eikä mitään muuta ole', () => {
    for (const first of PAIR) {
      const setup = duel('asetelma', 'noble', first), m = createMatch(setup), map = generateMap('asetelma');
      const w = createScenario(setup).world;
      expect(w.units.map((u) => [u.owner, u.kind, u.rooted])).toEqual([[0, 'commander', false], [1, 'commander', false]]);
      expect(w.buildings).toEqual([]);
      const views = PAIR.map((id) => m.seat(id).view());
      for (const id of PAIR) {
        const v = views[id], side = setup.players[id].team;
        expect(v.own.map((o) => [o.kind, o.live, o.stance])).toEqual([['commander', true, 'whenAttacked']]);
        expect(v.resources).toEqual({ ...START, foodUsed: 0, foodCap: 0 });
        expect([v.faction, v.enemyFaction]).toEqual([setup.players[id].faction, setup.players[1 - id].faction]);
        expect(v.base).toEqual(side === 0 ? map.playerBase : map.enemyBase);
        expect([v.enemies, v.enemyBuildings, v.buildings, v.trails, v.hits]).toEqual([[], [], [], [], []]);
        expect(v.chart.terrain.filter((t) => t === T.MINE)).toHaveLength(4); // lähikaivos on kummankin alkukartalla
        expect(v.chart.terrain.includes(T.KEEP)).toBe(false);
      }
      expect(views[0].log).toEqual(views[1].log);
    }
  });

  it('kaikki askeltavat samaa ottelua, eikä yksi paikka voi askeltaa sitä', () => {
    const m = createMatch(duel('askel'));
    expect(() => m.seat(0).step()).toThrow();
    expect(() => m.seat(2)).toThrow();
    expect(() => createMatch(practice('askel')).seat(1)).toThrow(); // scriptillä ei ole paikkaa
    run(m, 5);
    expect([m.tick, m.seat(0).view().tick, m.seat(1).view().tick, m.over]).toEqual([5, 5, 5, false]);
    expect(m.seat(0)).toBe(m.seat(0));
  });

  it('kummankin scout palaa, kun oma päärakennus on valmis, ja sen piirros on tosi', () => {
    for (const seed of ['tosi1', 'tosi2', 'tosi3']) {
      const s = createScenario(duel(seed)), w = s.world, fake = generateMap(seed).sites.find((x) => !x.real)!;
      for (const p of w.players) {
        const at = { x: Math.floor(p.base.x) - 1, y: Math.floor(p.base.y) - 1 };
        expect(s.envoys[p.id].owner).toBe(p.id);
        p.king.build = { id: 0, kind: 'main', ...at, since: 0, tiles: null, dodged: false };
      }
      for (let i = 0; i < 60 * TPS; i++) stepScenario(s);
      for (const p of w.players) {
        const chart = p.belief!.chart, ground = w.ground[p.team];
        expect(p.belief!.log.some((l) => l.text.startsWith('Tiedustelija palasi ja toi piirroksen.')), `${seed} ${p.id}`).toBe(true);
        for (const t of fake.tiles) expect(chart.terrain[t]).toBe(T.WATER);
        chart.terrain.forEach((t, i) => { if (t !== T.UNKNOWN) expect(t).toBe(ground[i]); });
        for (const mark of chart.marks.values()) expect(w.byId.has(mark.id)).toBe(true);
        expect(generateMap(seed).sites.some((x) => x.real && x.tiles.some((t) => chart.terrain[t] === T.BRIDGE))).toBe(true);
      }
    }
  });

  it('kuninkaan kaatuminen päättää ottelun, ja kumpikin näkee oman tuloksensa ja totuuden omalta kannaltaan', () => {
    for (const loser of PAIR) {
      // Häviäjä kävelee yksin toisen kuninkaan ja tukikohdan luo.
      const m = createMatch(duel('loppu')), winner = (1 - loser) as 0 | 1, map = generateMap('loppu'), site = map.sites.find((s) => s.real)!;
      settle(m, winner);
      const g = m.seat(loser), w = m.seat(winner);
      const way = loser === 0 ? [site.near, site.far] : [site.far, site.near];
      g.command({ unitIds: [kingOf(g.view()).id], kind: 'move', points: [...way, w.view().base], strength: 3, stance: 'dontAttack' });
      expect(() => g.reveal()).toThrow();
      for (let i = 0; i < 12 * 60 * TPS && !m.over; i++) {
        m.step();
        const v = w.view(), foe = v.enemies[0];
        if (v.resources.gold >= 95 && v.buildings.length && m.tick % 100 === 0) w.train(v.buildings[0].id, 'worker');
        if (foe && m.tick % 10 === 0) w.command({ unitIds: [kingOf(v).id], kind: 'attack', points: [foe], strength: 1, targetId: foe.id });
      }
      expect([m.over, g.view().result, w.view().result]).toEqual([true, 'lost', 'won']);
      expect(g.view().log.at(-1)!.text).toBe('Kuningas on kaatunut. Tappio.');
      expect(w.view().log.at(-1)!.text).toBe('Vihollisen kuningas on kaatunut. Voitto!');
      const [mine, theirs] = [w.reveal(), g.reveal()];
      expect(mine.units.filter((u) => u.kind === 'commander').map((u) => u.team)).toEqual([0]); // team 0 on aina katsojan puoli
      expect(theirs.units.filter((u) => u.kind === 'commander').map((u) => u.team)).toEqual([1]);
      expect(mine.buildings.map((b) => b.team)).toEqual(theirs.buildings.map((b) => 1 - b.team));
      expect([mine.lies, mine.fakeMarks, mine.fakeBridgeTiles]).toEqual([[], [], []]);
      const tick = m.tick;
      m.step();
      expect([m.tick, w.train(w.view().buildings[0].id, 'worker')]).toEqual([tick, 'notPossible']);
    }
  }, 30_000);

  it('samat käskyt samoilla askelilla antavat saman ottelun', () => {
    const matches = [createMatch(duel('toisto2')), createMatch(duel('toisto2'))];
    const logs = matches.map((m) => {
      const seen: string[] = [];
      playMatch(m, 'toisto2', [{ ...SENSIBLE, army: 20 }, { ...SENSIBLE, faction: 'noble', army: 20 }], 11, (views) => {
        if (m.tick % 200 === 0) seen.push(JSON.stringify(views.map((v) => [v.resources, v.own, v.enemies, v.enemyBuildings, v.log, v.routes, [...v.chart.marks.values()]])));
      });
      return seen;
    });
    expect(logs[0].length).toBeGreaterThan(40);
    expect(logs[0]).toEqual(logs[1]);
    for (const id of PAIR) expect(matches[0].seat(id).view()).toEqual(matches[1].seat(id).view());
  }, 60_000);
});

describe('samat säännöt molemmille', () => {
  it('kumpikin hakee kultaa ja puuta, rakentaa, kouluttaa ja kehittää, ja vain omat varat muuttuvat', () => {
    for (const id of PAIR) {
      const foe = (1 - id) as 0 | 1;
      const mine = corner(id, 22, 14, 2), trees = [10, 11, 12, 13].map((x) => corner(id, x, 24, 1));
      const a = arena('true', (t) => { for (const p of trees) t[idx(p.x, p.y)] = T.FOREST; }, undefined, { seats: DUEL, mines: [mine] });
      const me = a.w.players[id], rival = a.w.players[foe];
      const [g, w, b] = [put(a, id, 'worker', 19.5, 15.5), put(a, id, 'worker', 14.5, 19.5), put(a, id, 'worker', 18.5, 19.5)];
      a.command({ unitIds: [g.id], kind: 'gather', points: [{ x: mine.x + 0.5, y: mine.y + 0.5 }] }, id);
      a.command({ unitIds: [w.id], kind: 'gather', points: [{ x: trees[2].x + 0.5, y: trees[2].y + 0.5 }] }, id);
      a.until(() => me.gold >= 20 && me.wood >= 20);
      expect([rival.gold, rival.wood]).toEqual([0, 0]);

      rich(a);
      const before = rival.gold;
      a.command({ unitIds: [b.id, me.king.id], kind: 'build', building: 'barracks', points: [corner(id, 20, 20, 3)] }, id);
      a.until(() => a.w.buildings.some((o) => o.kind === 'barracks' && o.done), 2000);
      const barracks = a.w.buildings.find((o) => o.kind === 'barracks')!;
      expect([barracks.owner, barracks.team]).toEqual([id, me.team]);
      expect(a.texts(id)).toContain('Parakit valmistuivat.');
      expect(train(a.w, foe, barracks.id, 'swordsman', 0)).toBe('notPossible'); // toisen rakennukseen ei voi koskea
      expect(train(a.w, id, barracks.id, 'swordsman', 0)).toBe('ok');
      a.until(() => a.w.units.some((u) => u.kind === 'swordsman'), 1000);
      expect(a.w.units.find((u) => u.kind === 'swordsman')!.owner).toBe(id);
      const { x, y } = corner(id, 26, 20, 2), smith = a.raise('blacksmith', x, y, id);
      expect(train(a.w, id, smith.id, 'weapons', 0)).toBe('ok');
      a.until(() => me.upgrades.weapons === 1, 1000);
      expect([me.power.swordsman.damage, rival.power.swordsman.damage, rival.upgrades.weapons]).toEqual([1.1, 1, 0]);
      expect([a.view(id).upgrades.weapons, a.view(foe).upgrades.weapons]).toEqual([1, 0]);
      expect(rival.gold).toBe(before);
      expect(a.texts(foe)).toEqual([]);
      expect(a.view(foe).own.map((u) => u.kind)).toEqual(['commander']);
    }
  });

  it('kummankin viestinviejä vie käskyn kauas, scout tuo piirroksen ja komentaja pitää yhteyttä', () => {
    for (const id of PAIR) {
      const a = arena('blank', undefined, undefined, { seats: DUEL }), me = a.w.players[id], foe = (1 - id) as 0 | 1;
      a.put(id, 'messenger', me.king.x, me.king.y);
      const far = put(a, id, 'swordsman', 45.5, 15.5), scout = put(a, id, 'scout', 18.5, 18.5);
      const to = spot(id, 45.5, 20.5), hidden = put(a, foe, 'archer', 40.5, 50.5); // toisen joukko keskellä kenttää
      hidden.stance = 'dontAttack';
      a.command({ unitIds: [far.id], points: [to] }, id);
      const courier = a.w.units.find((u) => u.kind === 'messenger' && u.courier !== null)!;
      expect(courier.owner).toBe(id);
      expect(a.view(id).pending).toHaveLength(1);
      a.until(() => a.view(id).pending.length === 0, 2000);
      expect(a.texts(id)).toContain('Viestinviejä palasi: käsky meni perille.');
      expect(gap(far, to)).toBeLessThan(1);

      const p = spot(id, 49.5, 46.5);
      a.command({ unitIds: [scout.id], points: [p] }, id);
      a.until(() => a.view(id).chart.marks.size > 0, 2500);
      expect([...a.view(id).chart.marks.keys()]).toEqual([hidden.id]);
      expect(a.texts(id)).toContain('Tiedustelija palasi ja toi piirroksen. Siinä on yksi uusi vihollinen.');
      expect(a.view(foe).chart.marks.size).toBe(0);

      expect(a.own(far)!.live).toBe(false);
      const mini = put(a, id, 'minicommander', 40.5, 18.5);
      a.run(1);
      expect([a.own(far)!.live, a.own(mini)!.live]).toEqual([true, true]);
      expect(a.view(id).commandAreas).toHaveLength(2);
      expect(a.view(id).commandAreas[0]).toMatchObject({ x: me.king.x, r: COMMAND_RADIUS });
      expect(a.view(foe).commandAreas).toHaveLength(1);
    }
  });

  it('peilatut armeijat tuhoavat toisen tukikohdan kumpaankin suuntaan, ja kumpikin kuulee omansa', () => {
    const times = PAIR.map((id) => {
      const a = arena('true', river, undefined, { seats: DUEL }), foe = (1 - id) as 0 | 1, rival = a.w.players[foe];
      Object.assign(rival.king, spot(foe, 50, 8.5)); rival.king.post = spot(foe, 50, 8.5); // pois tieltä
      rival.king.stance = 'dontAttack';
      const us = Array.from({ length: 8 }, (_, i) => put(a, id, i % 4 === 3 ? 'catapult' : 'swordsman', 14.5 + i, 19.5));
      const at = rival.base, main = a.w.buildings.find((b) => b.owner === foe)!;
      a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [at], strength: 1, targetId: main.id }, id);
      const steps = a.until(() => !a.w.buildings.includes(main), 8000);
      a.run(1);
      expect(a.texts(foe)).toContain('Päärakennus tuhoutui.');
      expect(a.texts(foe).some((t) => t.startsWith('Vihollinen hyökkää rakennuksen kimppuun'))).toBe(true);
      expect(a.texts(id).filter((t) => t.includes('tuhoutui'))).toEqual([]); // kukaan ei ollut yhteydessä kertomassa
      expect([a.view(foe).buildings, a.view(id).buildings.length]).toEqual([[], 1]);
      expect(a.w.ground[0][idx(Math.floor(at.x), Math.floor(at.y))]).toBe(T.GRASS);
      return steps;
    });
    expect(Math.abs(times[0] - times[1])).toBeLessThan(0.15 * times[0]);
  }, 30_000);

  it('valmis portti on auki vain omistajan puolelle, muuri ei kenellekään', () => {
    for (const id of PAIR) {
      const a = arena('true', (t) => { for (let y = 0; y < 96; y++) t[idx(48, y)] = y === 48 ? T.GRASS : T.WATER; }, undefined, { seats: DUEL });
      const foe = (1 - id) as 0 | 1;
      for (const p of a.w.players) p.king.stance = 'dontAttack';
      a.raise('gate', 48, 48, id);
      const t = idx(48, 48), mine = a.w.players[id].team;
      expect([a.w.ground[mine][t], a.w.ground[1 - mine][t]]).toEqual([T.GATE, T.BUILDING]);
      expect(a.view(id).liveTerrain[t]).toBe(T.GATE);
      const [own, guest] = [a.put(id, 'scout', 45.5, 48.5), a.put(foe, 'scout', 45.5, 47.5)];
      a.put(id, 'messenger', a.w.players[id].king.x, a.w.players[id].king.y);
      a.put(foe, 'messenger', a.w.players[foe].king.x, a.w.players[foe].king.y);
      a.command({ unitIds: [own.id], points: [{ x: 52.5, y: 48.5 }], returnHome: false }, id);
      a.command({ unitIds: [guest.id], points: [{ x: 52.5, y: 48.5 }], returnHome: false }, foe);
      a.run(30 * TPS);
      expect(own.x).toBeGreaterThan(50);
      expect(guest.x).toBeLessThan(48);
    }
  });

  it('torni ampuu vain vastapuolta, ja vakooja paljastuu vain vastapuolen kuninkaalle', () => {
    for (const id of PAIR) {
      const a = arena('true', undefined, undefined, { seats: DUEL }), foe = (1 - id) as 0 | 1;
      a.raise('archerTower', 48, 48, id);
      const [friend, enemy] = [a.put(id, 'worker', 51.5, 49.5), a.put(foe, 'worker', 46.5, 49.5)];
      a.run(5 * TPS);
      expect([friend.hp, enemy.hp < 50]).toEqual([50, true]);
      const near = (owner: PlayerId): Unit => { const k = a.w.players[id].king; return a.put(owner, 'spy', k.x, k.y + 2); };
      const [own, guest] = [near(id), near(foe)];
      a.run(2);
      expect([own.exposedUntil, guest.exposedUntil > a.w.tick]).toEqual([0, true]);
      expect(a.view(id).enemies.map((e) => e.kind)).toContain('spy');
    }
  });
});

/** Kaikki tunnukset näkymästä: id-kentät, unitIds-listat ja Map-avaimet, missä tahansa rakenteessa ne ovatkin. */
function idsIn(x: unknown, key = '', out = new Set<number>()): Set<number> {
  if (typeof x === 'number') { if (/^(id|unitIds|targetId|key)$/.test(key)) out.add(x); }
  else if (x instanceof Map) for (const [k, v] of x) { idsIn(k, 'key', out); idsIn(v, '', out); }
  else if (Array.isArray(x)) for (const v of x) idsIn(v, key, out);
  else if (x && typeof x === 'object' && !ArrayBuffer.isView(x)) for (const [k, v] of Object.entries(x)) if (k !== 'log') idsIn(v, k, out); // lokin rivit numeroidaan pelaajittain
  return out;
}
/** Kaikki luvut JSON-muodossa, kuten ne verkossa kulkisivat. */
const numbersIn = (v: GameView): Set<number> => new Set(JSON.stringify({ ...v, chart: [[...v.chart.marks], [...v.chart.buildings]], liveTerrain: 0 }).match(/-?\d+(\.\d+)?/g)!.map(Number));

describe('näkymä ei kerro toisesta mitään ennen näkemistä', () => {
  it('toisen talous, rakennukset, joukot ja käskyt eivät muuta mitään pelaajan näkymässä', () => {
    for (const me of PAIR) {
      const foe = (1 - me) as 0 | 1, [quiet, busy] = [createMatch(duel('hiljaa')), createMatch(duel('hiljaa'))];
      for (const m of [quiet, busy]) settle(m, me);
      settle(busy, foe);
      let trained = 0;
      for (let i = 0; i < 4 * 60 * TPS; i++) {
        for (const m of [quiet, busy]) {
          m.step();
          const g = m.seat(me), v = g.view();
          if (i > 900 && i % 300 === 0 && v.buildings[0]) g.train(v.buildings[0].id, 'worker');
          if (i === 2000) g.command({ unitIds: [kingOf(v).id], kind: 'build', building: 'main', points: [{ x: Math.floor(v.base.x) + 3, y: Math.floor(v.base.y) - 1 }], strength: 1 });
        }
        const g = busy.seat(foe), v = g.view();
        if (v.buildings[0] && !v.buildings[0].rally && v.mines.length > 0) { // uudet työläiset lähtevät kaivokselle vain kokoontumispisteen kautta
          const mine = v.mines.reduce((m, o) => (Math.hypot(o.x - v.base.x, o.y - v.base.y) < Math.hypot(m.x - v.base.x, m.y - v.base.y) ? o : m));
          g.setRally(v.buildings[0].id, { kind: 'gather', at: { x: mine.x + 0.5, y: mine.y + 0.5 }, resource: 'gold' });
        }
        if (i % 200 === 0 && v.buildings[0] && g.train(v.buildings[0].id, 'worker') === 'ok') trained++;
        const worker = v.own.find((u) => u.kind === 'worker');
        if (i === 1800) g.command({ unitIds: [worker!.id], kind: 'build', building: 'barracks', points: [{ x: Math.floor(v.base.x) + 3, y: Math.floor(v.base.y) + 3 }], strength: 1 });
        if (i % 500 === 0) g.command({ unitIds: v.own.map((u) => u.id), kind: 'none', points: [], strength: 1, fight: true });
        if (i % 20 === 0) expect(busy.seat(me).view()).toEqual(quiet.seat(me).view());
      }
      expect(trained).toBeGreaterThan(3);
    }
  }, 60_000);

  it('toisen tunnukset tulevat näkymään vasta, kun jotain on nähty', () => {
    const s = createScenario(duel('tunnus')), w = s.world;
    const ids = [new Set<number>(), new Set<number>()], known = [new Set<number>(), new Set<number>()];
    const m = w.players.map((p) => p.belief!);
    let seen = 0;
    // Kummankin minikomentaja kävelee joukkoineen joen toiselle puolelle samaa siltaa pitkin.
    const site = generateMap('tunnus').sites.find((x) => x.real)!;
    for (const p of w.players) for (let i = 0; i < 4; i++) {
      const u = addUnit(w, p.id, i === 0 ? 'minicommander' : 'swordsman', { x: p.base.x - 1 + i, y: p.base.y + 2 });
      const there = p.team === 0 ? site.far : site.near;
      u.active = { seq: 0, kind: 'move', points: [there], leg: 0, strength: 1, center: there, dest: there, home: false, from: p.base, onsite: false, arrivedAt: 0, targetId: 0 };
    }
    for (let i = 0; i < 2500 && !stepScenario(s); i++) {
      for (const u of w.units) ids[u.owner].add(u.id);
      for (const me of PAIR) {
        const v = buildView(w, m[me]);
        for (const e of v.enemies) {
          expect(v.lights.some((l) => gap(l, e) <= l.r + 1e-9)).toBe(true);
          known[me].add(e.id);
        }
        for (const e of [...v.chart.marks.keys()]) known[me].add(e);
        seen += v.enemies.length;
        for (const id of idsIn(v)) expect(ids[me].has(id) || known[me].has(id)).toBe(true);
        if (i % 50 === 0 && me === 0) for (const n of numbersIn(v)) expect(ids[1].has(n) && !known[0].has(n)).toBe(false);
      }
    }
    expect(seen).toBeGreaterThan(0);
  }, 30_000);

  it('kaukainen taistelu toisen tukikohtaa vastaan ei näy käskijälle ennen kuin siitä kuullaan', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL });
    const us = [a.put(0, 'swordsman', 60.5, 78.5), a.put(0, 'swordsman', 60.5, 79.5)];
    a.run(1);
    const before = us.map((u) => a.own(u));
    for (const u of us) u.active = { seq: 0, kind: 'attack', points: [{ x: 76.5, y: 80.5 }], leg: 0, strength: 1, center: { x: 80.5, y: 80.5 }, dest: { x: 80.5, y: 80.5 }, home: false, from: a.me.base, onsite: false, arrivedAt: 0, targetId: 0 };
    a.until(() => a.view(1).hits.length > 0);
    a.run(40);
    const v = a.view(0);
    expect([v.enemies, v.hits, v.log, us.map((u) => a.own(u))]).toEqual([[], [], [], before]);
    expect(a.view(1).enemies.length).toBeGreaterThan(0);
  });

  it('huomaamaton vakooja työmaan alla ei estä rakentamista eikä paljastu', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL });
    rich(a);
    const u = a.put(0, 'worker', 20.5, 20.5), spy = a.put(1, 'spy', 23.5, 23.5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'farm', points: [{ x: 23, y: 23 }] });
    a.until(() => a.w.buildings.some((b) => b.kind === 'farm'), 600);
    expect(a.texts()).toEqual([]);
    expect(a.view().enemies).toEqual([]);
    expect(a.w.ground[1][idx(Math.floor(spy.x), Math.floor(spy.y))]).toBe(T.GRASS);
  });

  it('toinen voi rakentaa paikkaan, jossa oma rakennus ennen oli, eikä siitä kuulu mitään', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL });
    const old = a.raise('farm', 48, 48, 0), t = idx(48, 48);
    const far = a.put(0, 'swordsman', 20.5, 70.5);
    old.hp = 0;
    a.run(2);
    a.raise('farm', 48, 48, 1);
    a.run(1);
    expect([a.w.ground[0][t], a.view(0).chart.terrain[t], far.nav[t], a.view(1).chart.terrain[t]]).toEqual([T.BUILDING, T.GRASS, T.GRASS, T.BUILDING]);
    a.command({ unitIds: [a.me.king.id], points: [{ x: 18.5, y: 18.5 }] });
    expect(a.me.king.nav[t]).toBe(T.GRASS); // käskyn karttaan ei leimata sitä, mitä toinen rakensi
    expect(a.view(0).enemyBuildings).toEqual([]);
  });
});

describe('kaksi pelaajaa puolella', () => {
  const four = (): Arena => arena('true', undefined, undefined, { seats: FOUR });

  it('liittolaiset eivät taistele keskenään ja portti on auki molemmille, mutta räjähdys osuu myös liittolaiseen', () => {
    const a = four();
    const [own, ally, foe] = [a.put(0, 'swordsman', 40.5, 30.5), a.put(2, 'swordsman', 41.5, 30.5), a.put(1, 'sorcerer', 42.5, 33.5)];
    a.run(3 * TPS);
    expect([own.hp, ally.hp, foe.hp < 70]).toEqual([own.hp, 120, true]);
    expect(own.hp).toBe(120);
    const e = a.put(3, 'swordsman', own.x, own.y + 1);
    blast(a.w, 0, own, 5, STATS.catapult.weapon!, 20, own.id);
    expect([own.hp, ally.hp < 120, e.hp < 120]).toEqual([120, true, true]);
    a.raise('gate', 48, 48, 2);
    const t = idx(48, 48);
    expect([a.w.ground[0][t], a.w.ground[1][t]]).toEqual([T.GATE, T.BUILDING]);
  });

  it('liittolaisella on oma tieto, omat varat ja omat käskyt', () => {
    const a = four();
    const ally = a.put(2, 'swordsman', 30.5, 30.5);
    a.w.players[2].gold = 777;
    syncHoldings(a.w, a.w.players[2].belief!);
    a.run(2);
    expect(a.view(2).resources.gold).toBe(777);
    expect(a.view(0).resources.gold).toBe(0);
    expect(a.view(0).own.map((u) => u.id)).not.toContain(ally.id);
    expect(a.view(0).enemies).toEqual([]); // liittolainen ei ole vihollinen, ja se näytetään vasta vaiheessa 5
    expect(a.view(0).buildings).toHaveLength(1);
    a.command({ unitIds: [ally.id], points: [{ x: 35.5, y: 30.5 }] }, 0);
    expect(ally.active).toBeNull();
    a.put(2, 'messenger', a.w.players[2].king.x, a.w.players[2].king.y);
    a.command({ unitIds: [ally.id], points: [{ x: 35.5, y: 30.5 }] }, 2);
    expect(a.w.units.some((u) => u.kind === 'messenger' && u.owner === 2 && u.courier !== null)).toBe(true);
  });

  it('puoli häviää vasta, kun sen kaikki kuninkaat ovat kaatuneet, ja maailma kestää pitkän taistelun', () => {
    const a = four();
    rich(a);
    const kinds: UnitKind[] = ['swordsman', 'archer', 'spearman', 'cavalry', 'catapult', 'giant', 'mole', 'scout', 'worker', 'flyingWagon'];
    for (const p of a.w.players) kinds.forEach((k, i) => a.put(p.id, k, p.base.x - 4 + (i % 5) * 2, p.base.y + 4 + Math.floor(i / 5)));
    for (const p of a.w.players) {
      const ids = a.w.units.filter((u) => u.owner === p.id && u !== p.king).map((u) => u.id);
      a.command({ unitIds: ids, kind: 'attack', points: [{ x: 48.5, y: 48.5 }], strength: 1 }, p.id);
    }
    a.run(1500, () => { for (const p of a.w.players) if (a.w.tick % 50 === 0) a.view(p.id); });
    expect(a.w.players.every((p) => !p.king.dead)).toBe(true);
    a.w.players[1].king.hp = 0; a.w.players[1].king.dead = true;
    a.run(500);
    expect([a.result, a.view(1).result, a.view(3).result]).toEqual([null, null, null]);
    // Kuninkaansa menettäneen omaisuus on siirtynyt liittolaiselle, ja hän jää katsojaksi.
    expect(a.w.players[1].heir).toBe(3);
    expect(a.view(3).ally?.kingAlive).toBe(false);
    a.run(500);
    a.w.players[3].king.hp = 0; a.w.players[3].king.dead = true;
    a.run(1);
    expect([0, 1, 2, 3].map((id) => a.view(id as PlayerId).result)).toEqual(['won', 'lost', 'won', 'lost']);
  }, 30_000);

  it('ottelu vaatii 1 vs. 1 tai 2 vs. 2 asetelman', () => {
    const seat = { faction: 'brute', control: 'seat' } as const;
    expect(() => createMatch({ seed: 'x', players: [{ ...seat, team: 0 }, { ...seat, team: 0 }] })).toThrow();
    expect(() => createMatch({ seed: 'x', players: [0, 0, 1].map((team) => ({ ...seat, team: team as Team })) })).toThrow();
    const m = createMatch({ seed: 'x', players: [0, 0, 1, 1].map((team) => ({ ...seat, team: team as Team })) });
    expect(m.seat(0).view().ally?.id).toBe(1);
    expect(m.seat(2).view().ally?.id).toBe(3);
  });
});

describe('nopeus', () => {
  it('kaksi pelaajaa, kummallakin 100 joukkoa: askel ja molempien näkymät keskimäärin alle 3 ms', () => {
    const measure = (): number => {
      const s = createScenario(duel('nopeus')), w = s.world, m = generateMap('nopeus');
      const kinds: UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'worker', 'worker', 'swordsman', 'scout', 'archer'];
      const armies = w.players.map((p) => {
        const chart = emptyChart();
        drawDisc(chart, w.ground[p.team], p.base.x, p.base.y, 60, 0);
        return Array.from({ length: 100 }, (_, i) => {
          const u = addUnit(w, p.id, kinds[i % 10], { x: p.base.x - 3 + (i % 10) * 0.7, y: p.base.y + 2 + Math.floor(i / 10) * 0.5 }, chart.terrain.slice());
          if (u.kind === 'scout') u.sketch = emptyChart();
          return u;
        });
      });
      for (const p of w.players) observe(w, p.belief!);
      const site = m.sites.find((x) => x.real)!;
      for (const p of w.players) for (const u of armies[p.id]) {
        if (u.kind === 'worker') { u.gather = { kind: 'gold', tile: idx(m.mines[p.team].x, m.mines[p.team].y) }; continue; }
        const at = p.team === 0 ? site.far : site.near;
        u.active = { seq: 1, kind: 'attack', points: [at], leg: 0, strength: 1, center: at, dest: at, home: false, from: p.base, onsite: false, arrivedAt: 0, targetId: 0 };
      }
      const go = (): void => { stepScenario(s); for (const p of w.players) buildView(w, p.belief!); };
      for (let i = 0; i < 100; i++) go();
      const t = performance.now();
      for (let i = 0; i < 300; i++) go();
      expect(w.units.length).toBeGreaterThan(180); // armeijat ovat yhä lähes täydet
      return (performance.now() - t) / 300;
    };
    let best = measure();
    for (let k = 0; k < 2 && best > 3; k++) best = Math.min(best, measure());
    expect(best).toBeLessThan(3);
  }, 60_000);
});

describe('botti bottia vastaan', () => {
  it.each(['brute', 'noble'] as const)('%s paikalla 0: kumpikin rakentaa tukikohdan ja armeijan, ja armeijat kohtaavat', (faction) => {
    const seed = `kaksintaistelu-${faction}`, m = createMatch(duel(seed, faction));
    const met = [0, 0], most = [0, 0];
    const r = playMatch(m, seed, [{ ...SENSIBLE, faction }, { ...SENSIBLE, faction: other(faction) }], 30, (views) => views.forEach((v, i) => {
      most[i] = Math.max(most[i], v.own.filter((u) => STATS[u.kind].weapon && u.kind !== 'commander').length);
      if (!met[i] && v.enemies.filter((e) => STATS[e.kind].weapon && e.kind !== 'commander').length >= 5) met[i] = m.tick / TPS / 60;
    }));
    for (const o of r) expect(o.firstSoldier).toBeLessThan(290);
    for (const n of most) expect(n).toBeGreaterThan(15);
    expect(Math.max(...met)).toBeGreaterThan(5);
    expect(Math.max(...r.map((o) => o.attacks))).toBeGreaterThan(0);
    if (m.over) expect(r.map((o) => o.result).sort()).toEqual(['lost', 'won']);
  }, 60_000);
});
