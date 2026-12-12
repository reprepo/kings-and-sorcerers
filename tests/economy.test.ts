import { describe, expect, it } from 'vitest';
import { BUILDINGS, QUEUE_MAX, TRAINING } from '../src/sim/data';
import { syncHoldings } from '../src/sim/belief';
import { cancelTrain, train } from '../src/sim/buildings';
import { TREE_WOOD } from '../src/sim/workers';
import { createGame } from '../src/sim/game';
import { T, TPS, idx, passable, type CommandSpec, type ProductKind, type Vec } from '../src/sim/types';
import type { Building, Unit } from '../src/sim/world';
import { arena, gap, river, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const MINE = { x: 20, y: 15 };
const withMine = (): Arena => arena('true', undefined, undefined, { mines: [MINE] });
const build = (building: 'main' | 'barracks' | 'farm', x: number, y: number): Partial<CommandSpec> => ({ kind: 'build', building, points: [p(x, y)] });
const rich = (a: Arena): void => { a.w.gold = 5000; a.w.wood = 5000; };
const order = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
const standsOk = (a: Arena): void => { for (const u of a.w.units) if (!passable(a.w.terrain[idx(Math.floor(u.x), Math.floor(u.y))])) throw new Error(`${u.kind} esteessä`); };

describe('kulta ja puu', () => {
  it('työläinen kiertää itse kaivoksen ja päärakennuksen väliä', () => {
    const a = withMine();
    const u = a.put(0, 'worker', 18.5, 19.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(a.own(u)).toMatchObject({ job: 'gold', state: 'moving', carrying: null });
    const reached = a.until(() => !u.active);
    const worked = a.until(() => u.carrying === 'gold');
    expect(worked).toBeGreaterThanOrEqual(4 * TPS - 1);
    expect(a.w.gold).toBe(0);
    expect(reached).toBeGreaterThan(10);
    a.until(() => a.w.gold === 10);
    expect(a.own(u)!.carrying).toBeNull();
    a.run(60 * TPS);
    expect(a.w.gold).toBeGreaterThan(80);
    expect(a.view().resources.gold).toBe(a.w.gold);
  });

  it('kymmenen työläistä ei jumitu eikä seiso samassa paikassa', () => {
    const a = withMine();
    const us = Array.from({ length: 10 }, (_, i) => a.put(0, 'worker', 18.5, 11.5 + i));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [p(20.5, 15.5)] });
    let spread = 0;
    a.run(60 * TPS, () => { spread = Math.max(spread, new Set(us.filter((u) => u.worked > 0).map((u) => `${Math.floor(u.x)},${Math.floor(u.y)}`)).size); standsOk(a); });
    expect(a.w.gold).toBeGreaterThan(10 * 70);
    expect(spread).toBeGreaterThanOrEqual(6);
  });

  it('puu loppuu sadan jälkeen, ruudusta tulee ruohoa ja työ jatkuu seuraavassa', () => {
    const a = arena('true', (t) => { for (let y = 12; y < 20; y++) t[idx(21, y)] = T.FOREST; });
    const us = [0, 1].map((i) => a.put(0, 'worker', 18.5, 18.5 + i));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [p(21.5, 15.5)] });
    expect(us[0].gather!.tile).not.toBe(us[1].gather!.tile); // kumpikin oman puunsa luo
    const first = us[0].gather!.tile;
    const version = a.view().liveTerrainVersion;
    a.until(() => a.w.terrain[first] === T.GRASS, 10000);
    expect(a.view().liveTerrain[first]).toBe(T.GRASS);
    expect(a.view().liveTerrainVersion).toBeGreaterThan(version);
    expect(a.view().chart.terrain[first]).toBe(T.FOREST);
    a.until(() => us[0].gather!.tile !== first && us[0].worked > 0);
    expect(a.w.wood).toBeGreaterThanOrEqual(90);
    expect(a.w.wood % 10).toBe(0);
  });

  it('kun puut loppuvat, työläinen kertoo siitä ja jää jouten', () => {
    const a = arena('true', (t) => { t[idx(21, 15)] = T.FOREST; });
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.w.chopped.set(idx(21, 15), TREE_WOOD - 10);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(21.5, 15.5)] });
    a.until(() => a.w.wood === 10);
    a.run(5);
    expect(a.own(u)!.job).toBeNull();
    expect(a.texts()).toContain('Työläinen ei löydä lisää puita.');
  });

  it('kierros jatkuu näkymättömissä, ja ilman päärakennusta kuorma odottaa', () => {
    const a = arena('true', undefined, undefined, { mines: [{ x: 45, y: 15 }] });
    const main = a.w.buildings[0];
    const u = a.put(0, 'worker', 20.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(45.5, 15.5)] });
    a.until(() => !a.own(u)!.live);
    a.until(() => a.w.gold === 20);
    main.hp = 0;
    a.until(() => u.carrying === 'gold' && !u.goal);
    a.run(200);
    expect([a.w.gold, u.carrying]).toEqual([20, 'gold']);
    a.raise('main', 50, 20);
    a.until(() => a.w.gold === 30, 400);
  });

  it('kaukaiselle työläiselle työkäsky kulkee lähetin mukana', () => {
    const a = withMine();
    rich(a);
    const u = a.put(0, 'worker', 45.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(a.view().pending[0]).toMatchObject({ kind: 'gather', points: [p(21, 16)] });
    expect(u.gather).toBeNull();
    expect(a.view().routes[0]).toMatchObject({ confirmed: false, stops: [{ kind: 'gather', at: p(21, 16) }] });
    a.until(() => u.gather !== null);
    expect(gap(u, a.w.commanders[0])).toBeGreaterThan(20);
    const v = a.put(0, 'worker', 55.5, 40.5);
    a.command({ unitIds: [v.id], ...build('farm', 50, 40) });
    expect(a.view().pending.at(-1)).toMatchObject({ kind: 'build', points: [p(50, 40)] });
    a.until(() => a.w.buildings.length === 2);
    expect(a.view().buildings[1]).toMatchObject({ kind: 'farm', x: 50, y: 40 }); // työmaa näkyy aina
  });
});

describe('rakentaminen', () => {
  it('maksaa, kun työ alkaa paikalla, ja nopeudet lasketaan yhteen', () => {
    const seconds = (workers: number, king: boolean): number => {
      const a = arena('true', undefined, undefined, { main: false });
      rich(a);
      const us = Array.from({ length: workers }, (_, i) => a.put(0, 'worker', 22.5, 13.5 + i));
      const ids = [...us.map((u) => u.id), ...(king ? [a.w.commanders[0].id] : [])];
      a.command({ unitIds: ids, ...build('main', 18, 14) });
      expect(a.w.gold).toBe(5000);
      a.until(() => a.w.buildings.length === 1);
      expect([a.w.gold, a.w.wood]).toEqual([4600, 4800]);
      const b = a.w.buildings[0];
      a.until(() => b.builders === ids.length);
      const [t, from] = [a.w.tick, b.progress];
      a.until(() => b.done);
      expect(b.hp).toBeCloseTo(1500, 6);
      expect(b.hp).toBeLessThanOrEqual(1500);
      expect(a.texts()).toContain('Päärakennus valmistui.');
      return (a.w.tick - t) / TPS / (1 - from);
    };
    expect(seconds(1, false)).toBeCloseTo(90, 0);
    expect(seconds(3, false)).toBeCloseTo(90 / 2.2, 0);
    expect(seconds(0, true)).toBeCloseTo(30, 0);
    expect(seconds(2, true)).toBeCloseTo(90 / 4.6, 0);
  });

  it('valmiin rakennuksen pisteet eivät ylitä täyttä', () => {
    for (const kind of ['farm', 'barracks', 'main'] as const) for (const n of [1, 2, 3]) {
      const a = arena('true', undefined, undefined, { main: false });
      rich(a);
      const us = Array.from({ length: n }, (_, i) => a.put(0, 'worker', 22.5, 13.5 + i));
      a.command({ unitIds: us.map((u) => u.id), ...build(kind, 18, 14) });
      a.until(() => {
        const b = a.view().buildings[0];
        if (b) expect(b.hp).toBeLessThanOrEqual(b.maxHp);
        return b?.progress === 1;
      });
      expect(a.view().buildings[0].hp).toBe(BUILDINGS[kind].hp);
    }
  });

  it('työmaa estää kulun heti, sen alla seisovat väistyvät, ja keskeneräistä voi jatkaa', () => {
    const a = arena();
    rich(a);
    const u = a.put(0, 'worker', 18.5, 18.5);
    const idle = [0, 1, 2].map((i) => a.put(0, 'swordsman', 20.5 + i, 20.5));
    a.command({ unitIds: [u.id], ...build('barracks', 20, 19) });
    a.until(() => a.w.buildings.length === 2, 400);
    for (const s of idle) expect(a.w.terrain[idx(Math.floor(s.x), Math.floor(s.y))]).toBe(T.GRASS);
    const b = a.w.buildings[1];
    a.until(() => b.progress > 0.3);
    expect(b.hp).toBeCloseTo(800 * (0.1 + 0.9 * b.progress), 3);
    a.command({ unitIds: [u.id], kind: 'stop' });
    a.run(20);
    const was = b.progress;
    a.run(60);
    expect(b.progress).toBe(was);
    expect(a.view().buildings[1]).toMatchObject({ builders: 0 });
    const king = a.w.commanders[0];
    a.command({ unitIds: [king.id], kind: 'assist', buildingId: b.id }); // kuningas auttaa myös parakeissa
    a.until(() => b.done);
    a.run(1);
    expect(king.build).toBeNull();
  });

  it('kuningas aloittaa vain päärakennuksen', () => {
    const a = arena();
    rich(a);
    const king = a.w.commanders[0];
    a.command({ unitIds: [king.id], ...build('farm', 20, 20) });
    expect(king.build).toBeNull();
    expect(a.texts()).toEqual(['Kuningas voi aloittaa vain päärakennuksen.']);
    const u = a.put(0, 'worker', 25.5, 18.5);
    a.command({ unitIds: [king.id, u.id], ...build('farm', 20, 20) }); // työläinen aloittaa, kuningas auttaa
    a.until(() => a.w.buildings[1]?.builders === 2);
  });

  it('rahan puute ja varattu paikka estävät aloituksen, ja loki kertoo syyn vain, jos rakentaja näkyy', () => {
    const a = arena();
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.command({ unitIds: [u.id], ...build('farm', 20, 20) });
    a.until(() => !u.current);
    expect(a.texts()).toEqual(['Kulta ei riitä. Maatila maksaa 60 kultaa ja 60 puuta.']);
    a.w.gold = 60;
    a.command({ unitIds: [u.id], ...build('farm', 20, 20) });
    a.until(() => !u.current);
    expect(a.texts().at(-1)).toBe('Puu ei riitä. Maatila maksaa 60 kultaa ja 60 puuta.');
    rich(a);
    const v = a.put(0, 'worker', 25.5, 25.5);
    a.command({ unitIds: [u.id], ...build('farm', 20, 20) });
    a.command({ unitIds: [v.id], ...build('farm', 21, 21) }); // pelaaja tilasi päällekkäin
    a.until(() => !v.current && a.w.buildings.length === 2);
    a.until(() => !u.current && !v.current);
    expect(a.w.buildings).toHaveLength(2);
    expect(a.texts()).toContain('Rakennuspaikka ei ole vapaa.');
    const far = a.put(0, 'worker', 60.5, 60.5);
    a.w.gold = 0;
    const said = a.texts().filter((t) => t.startsWith('Kulta')).length;
    a.command({ unitIds: [far.id], ...build('farm', 64, 60) });
    a.until(() => far.received.size > 0 && !far.current);
    expect(a.texts().filter((t) => t.startsWith('Kulta'))).toHaveLength(said);
  });

  it('canPlace tuntee esteet ja tuntemattoman alueen pelaajan kartalta', () => {
    const g = createGame('paikka');
    const b = g.view().base, at = { x: Math.floor(b.x) - 1, y: Math.floor(b.y) - 1 };
    expect(g.canPlace('main', at)).toBe('ok');
    expect(g.canPlace('main', { x: at.x + 0.5, y: at.y })).toBe('blocked');
    expect(g.canPlace('farm', { x: 95, y: 40 })).toBe('blocked');
    expect(g.canPlace('farm', { x: 48, y: 48 })).toBe('unknown');
    const mine = g.view().chart.terrain.indexOf(T.MINE);
    expect(g.canPlace('farm', { x: mine % 96, y: Math.floor(mine / 96) })).toBe('blocked');
  });

  it('joukko kiertää matkalleen nousseen rakennuksen eikä pysähdy siihen', () => {
    const a = arena('true', river);
    const us = [0, 1, 2].map((i) => a.put(0, i === 1 ? 'archer' : 'swordsman', 20.5, 38.5 + i));
    const chief = a.w.commanders[0];
    chief.x = chief.post.x = 20.5; chief.y = chief.post.y = 36.5;
    a.run(1);
    a.command({ unitIds: us.map((u) => u.id), points: [p(36.5, 39.5)] });
    a.run(20);
    a.raise('barracks', 27, 38);
    a.until(() => { standsOk(a); return us.every((u) => !u.active); });
    for (const u of us) { expect(u.blocked).toBe(false); expect(gap(u, p(36.5, 39.5))).toBeLessThan(2); }
  });
});

describe('kouluttaminen', () => {
  it('hinta ja ruoka varataan jonoon laitettaessa, jono on viiden mittainen ja peruminen palauttaa hinnan', () => {
    const a = arena();
    a.w.gold = 1000;
    const main = a.w.buildings[0];
    expect(order(a, main, 'swordsman')).toBe('notPossible');
    for (let i = 0; i < QUEUE_MAX; i++) expect(order(a, main, 'worker')).toBe('ok');
    expect(a.w.gold).toBe(750);
    expect(a.view().resources).toMatchObject({ foodUsed: 5, foodCap: 10 });
    expect(order(a, main, 'worker')).toBe('queueFull');
    a.run(60);
    expect(a.view().buildings[0].queue[0].progress).toBeCloseTo(0.25, 2);
    cancelTrain(a.w, main.id, 0);
    cancelTrain(a.w, main.id, 9);
    syncHoldings(a.w, a.b);
    expect(a.w.gold).toBe(800);
    expect(a.view().resources.foodUsed).toBe(4);
    expect(a.view().buildings[0].queue[0].progress).toBe(0);
  });

  it('kulta, puu ja ruoka rajoittavat, ja maatila antaa lisää ruokaa', () => {
    const a = arena();
    const br = a.raise('barracks', 20, 20);
    expect(order(a, br, 'swordsman')).toBe('gold');
    a.w.gold = 5000;
    expect(order(a, br, 'archer')).toBe('wood');
    a.w.wood = 500;
    for (let i = 0; i < 5; i++) expect(order(a, br, 'archer')).toBe('ok');
    const br2 = a.raise('barracks', 24, 20);
    expect(order(a, br2, 'scout')).toBe('food');
    a.raise('farm', 10, 20);
    expect(order(a, br2, 'scout')).toBe('ok');
    expect(a.view().resources).toMatchObject({ foodUsed: 11, foodCap: 18 });
  });

  it('valmiit joukot tulevat vapaalle paikalle, ovat heti käskettävissä, ja työläinen alkaa hakea kultaa', () => {
    const a = withMine();
    rich(a);
    const br = a.raise('barracks', 10, 20), king = a.w.commanders[0];
    a.raise('farm', 8, 8); a.raise('farm', 8, 11);
    king.x = king.post.x = 70.5; // kouluttaminen toimii, vaikka kuningas on kaukana
    a.run(1);
    for (const k of ['swordsman', 'archer', 'scout', 'swordsman', 'archer'] as const) expect(order(a, br, k)).toBe('ok');
    for (let i = 0; i < 2; i++) expect(order(a, a.w.buildings[0], 'worker')).toBe('ok');
    a.run(TRAINING.worker.seconds * TPS);
    const w = a.w.units.find((u) => u.kind === 'worker')!;
    expect(a.own(w)).toMatchObject({ live: true, job: 'gold' });
    a.run(80 * TPS, () => standsOk(a));
    const troop = a.w.units.filter((u) => u.team === 0 && u.kind !== 'worker' && u !== king);
    expect(troop.map((u) => u.kind)).toEqual(['swordsman', 'archer', 'scout', 'swordsman', 'archer']);
    for (const u of troop) {
      expect(a.own(u)).toMatchObject({ live: true, returnHome: u.kind === 'scout' });
      for (const o of troop) if (o !== u) expect(gap(u, o)).toBeGreaterThan(0.7);
    }
    a.command({ unitIds: troop.map((u) => u.id), points: [p(25.5, 25.5)] });
    for (const u of troop) expect(u.active).not.toBeNull();
    expect(a.w.gold).toBeGreaterThan(4500);
  });

  it('ruoka vapautuu, kun lähetti ei löydä kaatunutta, ei aiemmin', () => {
    const a = arena();
    const u: Unit = a.put(0, 'swordsman', 50.5, 15.5);
    a.run(1);
    u.hp = 0; u.dead = true;
    a.run(50);
    expect(a.view().resources.foodUsed).toBe(2);
    a.command({ unitIds: [u.id], kind: 'none' });
    a.until(() => !a.w.units.some((m) => m.kind === 'messenger'));
    expect(a.own(u)!.missing).toBe(true);
    expect(a.view().resources.foodUsed).toBe(0);
  });
});

it('ruoka vapautuu myös, kun lähettiä ei kuulu takaisin, eikä näkymä erota kuollutta elävästä', () => {
  const [x, y] = [arena(), arena()];
  const us = [x, y].map((a) => {
    const u = a.put(0, 'swordsman', 50.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'none' });
    a.run(60);
    const m = a.w.units.find((o) => o.kind === 'messenger')!;
    m.hp = 0; m.dead = true;
    return u;
  });
  us[0].hp = 0; us[0].dead = true;
  let freed = 0;
  for (let i = 0; i < 1500; i++) {
    x.run(1); y.run(1);
    expect(x.view()).toEqual(y.view());
    if (x.view().resources.foodUsed === 0) { freed ||= x.w.tick; expect(x.texts()).toContain('Lähettiä ei ole kuulunut takaisin.'); }
  }
  expect(freed).toBeGreaterThan(0);
  y.w.commanders[0].x = y.w.commanders[0].post.x = 45.5; // se olikin elossa
  y.run(1);
  expect(y.view().resources.foodUsed).toBe(2);
});

describe('palaa kotiin, kun valmis', () => {
  const HOME = 6;
  it('joukko kävelee käskyn jälkeen lähimmälle päärakennukselle, ja reitti näkyy', () => {
    const a = arena();
    const near = a.raise('main', 50, 14);
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    a.command({ unitIds: [u.id], points: [p(38.5, 15.5)], returnHome: true });
    expect(a.own(u)!.returnHome).toBe(true);
    expect(a.view().routes[0].path.at(-1)).toEqual(p(38.5, 15.5));
    a.until(() => u.active?.home === true);
    a.run(1);
    a.until(() => a.own(u)!.live);
    expect(gap(a.view().routes[0].path.at(-1)!, p(51.5, 15.5))).toBeLessThan(HOME);
    a.until(() => !u.active);
    expect(gap(u, { x: near.x + 1.5, y: near.y + 1.5 })).toBeLessThan(HOME);
    a.run(1);
    expect(a.own(u)).toMatchObject({ state: 'idle', returnHome: true });
  });

  it('toimii hyökkäyksen jälkeen mutta ei seis-käskyn jälkeen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    const foe = a.put(1, 'worker', 35.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(35.5, 15.5)], returnHome: true });
    a.until(() => foe.dead && !u.active);
    expect(gap(u, a.w.bases[0])).toBeLessThan(HOME);
    a.command({ unitIds: [u.id], points: [p(25.5, 15.5)] });
    a.run(60);
    a.command({ unitIds: [u.id], kind: 'stop' });
    const x = u.x;
    a.run(100);
    expect(u.x).toBeCloseTo(x, 1);
  });

  it('ilman päärakennusta palataan sinne, missä kuningas oli käskyn lähtiessä', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.w.commanders[0];
    const u = a.put(0, 'scout', 20.5, 18.5);
    a.command({ unitIds: [u.id], points: [p(50.5, 15.5)] });
    const from = { x: king.x, y: king.y };
    a.command({ unitIds: [king.id], points: [p(17.5, 50.5)] });
    a.until(() => !u.active);
    expect(gap(u, from)).toBeLessThan(3.5);
  });

  it('asetuksen muutos vaikuttaa heti joukkoon, joka on jo täyttänyt käskynsä', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    a.command({ unitIds: [u.id], points: [p(25.5, 22.5)] });
    a.until(() => !u.current);
    a.command({ unitIds: [u.id], kind: 'none', returnHome: true });
    expect(u.active!.home).toBe(true);
    a.run(10);
    a.command({ unitIds: [u.id], kind: 'none', returnHome: false });
    expect(u.active).toBeNull();
    expect(a.own(u)).toMatchObject({ returnHome: false, state: 'idle' });
  });
});
