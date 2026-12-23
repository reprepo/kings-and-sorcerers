// Bugijahdin 23.12.2026 löydöt, kierros 3: laivan matkustajat, jään taakse jäävä rakentaja, väärennetyn merkin väri ja kuninkaiden tiedot.
import { describe, expect, it } from 'vitest';
import { setDevClimate } from '../src/sim/climate';
import { forgeSketch } from '../src/sim/deceit';
import { castNow, release } from '../src/sim/magic';
import { T, idx, type PlayerId } from '../src/sim/types';
import { kingSides } from '../src/ui/king-list';
import { DUEL, FOUR, arena, gap, type Arena } from './arena';

const kill = (a: Arena, id: PlayerId): void => { const k = a.w.players[id]!.king; k.hp = 0; k.dead = true; };
const CALM = { dayNight: false, seasons: false };

it('tyhjänä palannut laiva kertoo, minne se laski matkustajat', () => {
  const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 24; x <= 56; x++) t[idx(x, y)] = T.WATER; }, undefined, { ...CALM, mapKind: 'archipelago', seats: DUEL });
  const ship = a.put(0, 'transportShip', 25.5, 18), us = [0, 1, 2].map((i) => a.put(0, 'worker', 21 + i, 18));
  a.run(3);
  a.command({ unitIds: us.map((u) => u.id), kind: 'board', targetId: ship.id, points: [{ x: ship.x, y: ship.y }] });
  a.run(200);
  expect(us.map((u) => u.aboard)).toEqual([ship.id, ship.id, ship.id]);
  a.command({ unitIds: [ship.id], kind: 'unload', points: [{ x: 58, y: 40 }], returnHome: false, then: [{ kind: 'move', points: [{ x: 26, y: 18 }] }] });
  for (let i = 0; i < 3000 && ship.cargo.length > 0; i++) a.run(1);
  const spots = us.map((u) => ({ x: u.x, y: u.y }));
  a.run(1);
  // Laiva ei ole vielä yhteydessä: pelaaja luulee joukkojen olevan yhä kyydissä.
  expect(us.map((u) => a.own(u)!.aboard)).toEqual([ship.id, ship.id, ship.id]);
  for (let i = 0; i < 3000 && !a.own(ship)!.live; i++) a.run(1);
  a.run(2);
  us.forEach((u, i) => {
    const o = a.own(u)!;
    expect(o.aboard ?? 0).toBe(0);
    expect(o.live).toBe(false);
    expect(gap(o, spots[i]!)).toBeLessThan(1);
  });
});

it('rakentaja ei jää rakennuksen taakse, josta pääsee pois vain jäätä pitkin', () => {
  // Kahden ruudun rantakaistale farmin paikan ja meren välissä: etelään pääsee vain paikan läpi, talvella myös jäätä pitkin.
  const a = arena('true', (t) => {
    for (let y = 20; y < 32; y++) for (let x = 24; x < 44; x++) t[idx(x, y)] = y < 29 ? T.WATER : x === 32 || x === 33 ? T.GRASS : T.FOREST;
  }, undefined, { dayNight: false, seasons: true, seats: DUEL });
  a.me.gold = a.me.wood = 5000;
  const k = a.me.king; k.x = k.post.x = 30; k.y = k.post.y = 35;
  setDevClimate(a.w, { season: 'winter' });
  a.run(5);
  expect(a.w.ground[0]![idx(32, 25)]).toBe(T.ICE);
  const u = a.put(0, 'worker', 32.5, 28.5);
  a.run(3);
  a.command({ unitIds: [u.id], kind: 'build', building: 'farm', points: [{ x: 32, y: 30 }] });
  a.run(1500);
  expect(a.w.buildings.some((b) => b.kind === 'farm' && b.done)).toBe(true);
  expect(u.y).toBeGreaterThan(32);
});

describe('neljän pelaajan ottelu', () => {
  const opts = { ...CALM, seats: FOUR };
  it('väärennetyllä joukolla ja rakennuksella on omistaja, väri ja faction niin kuin aidoilla', () => {
    const a = arena('true', undefined, undefined, opts), scout = a.put(0, 'scout', 40, 40), mage = a.put(1, 'sorcerer', 43, 40), real = a.put(1, 'swordsman', 40, 46);
    a.raise('farm', 36, 46, 1);
    real.stance = mage.stance = 'dontAttack'; mage.mana = 999;
    a.run(20);
    castNow(a.w, mage, scout, 'mindControl');
    a.run(1);
    expect(forgeSketch(a.w, 1, scout.id, [{ type: 'addMark', kind: 'commander', x: 30, y: 60 }, { type: 'addBuilding', kind: 'castle', x: 28, y: 62 }])).toBe('ok');
    release(a.w, scout);
    mage.hp = 0; mage.dead = true;
    scout.x = scout.post.x = a.me.king.x + 3; scout.y = scout.post.y = a.me.king.y;
    a.run(60);
    const chart = a.view().chart, foe = a.w.players[1]!, livery = { owner: foe.id, color: foe.color, faction: foe.faction };
    expect([...chart.marks.values()].find((m) => m.kind === 'commander')).toMatchObject(livery);
    expect([...chart.marks.values()].find((m) => m.kind === 'swordsman')).toMatchObject(livery);
    expect([...chart.buildings.values()].find((m) => m.kind === 'castle')).toMatchObject(livery);
  });

  it('kaatuneeksi tiedetyn kuninkaan vanha merkki poistuu kartalta', () => {
    const a = arena('true', undefined, undefined, opts), foe = a.w.players[1]!.king, scout = a.put(0, 'scout', 27, 66), mine = a.me.king;
    const kings = (): number => [...a.view().chart.marks.values()].filter((m) => m.kind === 'commander').length;
    foe.x = foe.post.x = 30; foe.y = foe.post.y = 70; foe.stance = 'dontAttack';
    a.run(40);
    scout.x = scout.post.x = 18; scout.y = scout.post.y = 19;
    a.run(60);
    expect(kings()).toBe(1);
    foe.x = foe.post.x = 36; foe.y = foe.post.y = 40; mine.x = mine.post.x = 32; mine.y = mine.post.y = 40;
    a.run(3);
    kill(a, 1);
    a.run(60);
    expect(a.view().kings!.find((k) => k.player === 1)!.down).toBe(true);
    expect(kings()).toBe(0);
  });
});

it('voiton jälkeen vihollisen kuningasta ei näytetä elossa olevana, vaikka kaatumista ei nähty', () => {
  const a = arena('true', undefined, undefined, { ...CALM, seats: DUEL });
  a.run(1);
  kill(a, 1);
  a.run(3);
  expect(a.view().result).toBe('won');
  expect(kingSides(a.view())!.foesAlive).toBe(0);
});
