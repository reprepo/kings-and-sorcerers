// Bugijahdin 23.12.2026 löydöt simulaatiosta: ryhmä esteen ympäri, saaren oma varasto ja koti, tornin tuli ja ampuminen joen yli.
import { describe, expect, it } from 'vitest';
import { MAP_SIZE, T, idx } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { train } from '../src/sim/buildings';
import { RESEARCH } from '../src/sim/data';
import { castNow } from '../src/sim/magic';
import { DUEL, FOUR, arena, gap, river, type Arena } from './arena';

const CALM = { seasons: false, dayNight: false };
/** Kuningas käskyn saajan viereen, jotta käsky menee perille heti eikä viestinviejällä. */
const kingTo = (a: Arena, x: number, y: number): void => { const k = a.me.king; k.x = k.post.x = x; k.y = k.post.y = y; a.run(1); };

describe('ryhmän marssi', () => {
  /** Vuori x 40..41 riveillä 0..to: kierto etelästä, poispäin kohteesta. Palauttaa ajan ja sen, kuinka kauan vähintään puolet seisoi. */
  const march = (to: number, together: boolean): { done: number; frozen: number } => {
    const a = arena('true', (t) => { for (let y = 0; y <= to; y++) for (const x of [40, 41]) t[idx(x, y)] = T.MOUNTAIN; }, undefined, CALM);
    const us = Array.from({ length: 12 }, (_, i) => a.put(0, (['archer', 'swordsman', 'spearman'] as const)[i % 3]!, 18.5 + Math.floor(i / 4), 17.5 + (i % 4)));
    const goal = { x: 60, y: 20 }, there = (u: Unit): boolean => gap(u, goal) <= 6;
    for (const unitIds of together ? [us.map((u) => u.id)] : us.map((u) => [u.id])) a.command({ unitIds, kind: 'move', points: [goal], returnHome: false });
    let at = us.map((u) => ({ x: u.x, y: u.y })), done = 0, frozen = 0;
    while (done < 4000 && !us.every(there)) {
      a.run(100); done += 100;
      if (us.filter((u, i) => !there(u) && gap(u, at[i]!) < 0.5).length >= 6) frozen += 100;
      at = us.map((u) => ({ x: u.x, y: u.y }));
    }
    return { done, frozen };
  };
  it.each([60, 80])('ei jähmety odottamaan pitkän vuoren kiertäjiä (rivit 0..%i)', (to) => {
    const alone = march(to, false), group = march(to, true);
    expect(group.frozen).toBe(0);
    expect(group.done).toBeLessThan(alone.done * 1.25);
  });
});

describe('oma saari', () => {
  /** Vettä x 43..52 ja metsää länsirannalla: koti on lännessä, toinen saari idässä. */
  const strait = (t: Uint8Array): void => {
    for (let y = 0; y < MAP_SIZE; y++) for (let x = 43; x < 53; x++) t[idx(x, y)] = T.WATER;
    for (let y = 13; y < 18; y++) for (let x = 40; x < 43; x++) t[idx(x, y)] = T.FOREST;
  };
  const isles = (other?: 'main' | 'lumberMill'): Arena => {
    const a = arena('true', strait, undefined, { ...CALM, mapKind: 'archipelago', mines: [{ x: 36, y: 22, gold: 5000 }] });
    if (other) a.raise(other, 54, 14);
    return a;
  };
  it.each(['main', 'lumberMill'] as const)('kuorma viedään oman saaren varastoon, vaikka salmen takana on lähempi %s', (other) => {
    const a = isles(other), u = a.put(0, 'worker', 36, 15), wood = a.me.wood;
    kingTo(a, 34.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [{ x: 40.5, y: 15.5 }] });
    a.run(1200);
    expect(a.me.wood - wood).toBeGreaterThan(0);
  });
  it('kotiin palaava kävelee oman saaren päärakennukselle eikä jää rantaan', () => {
    const a = isles('main'), u = a.put(0, 'swordsman', 30, 21);
    kingTo(a, 28.5, 21.5);
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 40, y: 22 }], returnHome: true });
    a.run(1600);
    expect(u.blocked).toBe(false);
    expect(gap(u, { x: 15.5, y: 15.5 })).toBeLessThan(10);
  });
  it('työläinen pakenee oman saaren päärakennukselle päin', () => {
    const a = isles('main'), u = a.put(0, 'worker', 38, 25), foe = a.put(1, 'swordsman', 38, 28);
    foe.rooted = true;
    kingTo(a, 34.5, 25.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [{ x: 37, y: 23 }] });
    a.until(() => u.fleeUntil > a.w.tick && u.goal !== null, 400);
    expect(u.goal!.x).toBeLessThan(25);
  });
});

describe('vihollisen torni', () => {
  /** Kaksi puuta turvassa (x 32), ja metsä jatkuu tornin alle (x 33..38). Toinen metsä on kauempana etelässä. */
  const woods = (t: Uint8Array): void => {
    for (let x = 32; x <= 38; x++) for (const y of [20, 21]) t[idx(x, y)] = T.FOREST;
    for (let x = 22; x <= 26; x++) t[idx(x, 34)] = T.FOREST;
  };
  it('hakkaaja vaihtaa ammuttuna puuhun, johon torni ei yllä, eikä palaa tuleen', () => {
    const a = arena('true', woods, undefined, CALM);
    a.raise('archerTower', 36, 24, 1);
    const u = a.put(0, 'worker', 33.5, 19.5);
    let hits = 0, hp = u.hp;
    kingTo(a, 30.5, 17.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [{ x: 34.5, y: 20.5 }] });
    a.run(20 * 120, () => { if (u.hp < hp - 1) hits++; hp = u.hp; });
    expect(u.dead).toBe(false);
    expect(hits).toBeGreaterThan(0);   // torni todella ampui
    expect(hits).toBeLessThanOrEqual(3); // pakomatkalla voi tulla toinen osuma
    expect(u.gather?.kind).toBe('wood');
  });
});

describe('ampuminen joen yli', () => {
  it.each(['archer', 'farm'] as const)('jousimies ampuu omalta rannalta eikä kierrä sillan kautta (%s)', (what) => {
    const a = arena('true', river, undefined, CALM), u = a.put(0, 'archer', 37.5, 60.5);
    const t = what === 'farm' ? a.raise('farm', 44, 60, 1) : a.put(1, 'archer', 44.7, 60.5);
    if ('rooted' in t) { t.rooted = true; t.stance = 'dontAttack'; }
    kingTo(a, 32.5, 60.5);
    const at = what === 'farm' ? { x: 45, y: 61 } : { x: t.x, y: t.y }, full = t.hp;
    a.command({ unitIds: [u.id], kind: 'attack', points: [at], targetId: t.id });
    let east = 0;
    a.run(120, () => { east = Math.max(east, u.x); });
    expect(t.hp).toBeLessThan(full);
    expect(east).toBeLessThan(40);
    expect(Math.abs(u.y - 60.5)).toBeLessThan(2);
  });
});

describe('lähtijän keskeneräinen kehitys', () => {
  /** 2v2: pelaaja 2 lähtee, kun sen sepällä on asekehitys tekeillä. own = perijän oma sama kehitys on myös tekeillä. */
  const leave = (mine: 0 | 1 | 2 | 3, his: 0 | 1 | 2, own = false): { a: Arena; before: number } => {
    const a = arena('true', undefined, undefined, { ...CALM, seats: FOUR }), heir = a.w.players[0]!, gone = a.w.players[2]!;
    const smiths = ([[22, 14, 0], [22, 50, 2]] as const).map(([x, y, p]) => { a.raise('fortress', x, y + 6, p); return a.raise('blacksmith', x, y, p); });
    for (const p of [heir, gone]) p.gold = p.wood = 5000;
    heir.upgrades.weapons = mine; gone.upgrades.weapons = his;
    expect(train(a.w, 2, smiths[1]!.id, 'weapons', 0)).toBe('ok');
    if (own) expect(train(a.w, 0, smiths[0]!.id, 'weapons', 0)).toBe('ok');
    a.run(5);
    const before = heir.gold + gone.gold;
    gone.left = true; gone.king.hp = 0; gone.king.dead = true;
    a.run(5);
    return { a, before };
  };
  it.each([[3, 0, 3], [2, 0, 2], [1, 1, 2]] as const)('perijän taso %i, lähtijällä kesken tason %i jälkeinen: lopuksi %i', (mine, his, end) => {
    const { a, before } = leave(mine, his), heir = a.w.players[0]!;
    if (end === mine) expect(heir.gold).toBeGreaterThan(before); // turha kehitys palautettiin
    a.run(5000);
    expect(heir.upgrades.weapons).toBe(end);
  });
  it('sama kehitys kummallakin kesken nostaa vain yhden tason', () => {
    const { a } = leave(1, 1, true);
    a.run(5000);
    expect(a.w.players[0]!.upgrades.weapons).toBe(2);
  });
  it('tutkimus, joka perijällä jo on, ei tule listaan toiseen kertaan', () => {
    const a = arena('true', undefined, undefined, { ...CALM, seats: FOUR }), heir = a.w.players[0]!, gone = a.w.players[2]!;
    const smith = a.raise('blacksmith', 22, 50, 2), kind = Object.keys(RESEARCH)[0] as keyof typeof RESEARCH;
    heir.research.push(kind);
    smith.queue.push({ kind, left: 40, total: 40, cost: { gold: 100, wood: 0 } });
    gone.left = true; gone.king.hp = 0; gone.king.dead = true;
    a.run(100);
    expect(heir.research.filter((k) => k === kind)).toHaveLength(1);
  });
});

describe('kuljetukset', () => {
  it('kaapattu sukkula pysähtyy eikä jatka omistajansa kuljetuksia', () => {
    const land = (x: number, y: number): boolean => y >= 4 && y <= 40 && ((x >= 4 && x <= 30) || (x >= 46 && x <= 80));
    const a = arena('true', (t) => {
      for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < MAP_SIZE; x++) t[idx(x, y)] = !land(x, y) ? T.WATER : x >= 60 && x <= 64 && y >= 18 && y <= 23 ? T.FOREST : T.GRASS;
    }, undefined, { ...CALM, mapKind: 'archipelago', seats: DUEL });
    kingTo(a, 26.5, 16.5);
    const ship = a.put(0, 'transportShip', 33.5, 16.5), us = [0, 1, 2].map((i) => a.put(0, 'worker', 22 + i, 18));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [{ x: 62.5, y: 20.5 }], ferry: true });
    a.until(() => !!ship.loads && ship.loads.wood >= 10 && ship.shuttle?.leg === 'dock', 6000);
    const by = a.put(1, 'sorcerer', 47, 24);
    by.mana = 999; by.stance = 'dontAttack';
    castNow(a.w, by, ship, 'mindControl');
    const from = { x: ship.x, y: ship.y };
    let moved = 0, ticks = 0;
    while (ship.thrall && ticks++ < 6000) { a.run(1); if (ship.thrall) moved = Math.max(moved, gap(ship, from)); }
    expect(ticks).toBeGreaterThan(100);
    expect(moved).toBeLessThan(2);
  });
  it('torni ei huomaa vakoojaa, joka on kuljetuksen kyydissä', () => {
    const a = arena('true', undefined, undefined, { ...CALM, faction: 'noble', seats: DUEL });
    a.raise('scoutTower', 50, 30, 1);
    const spy = a.put(0, 'spy', 48, 30), c = a.put(0, 'airTransport', 48, 30);
    spy.aboard = c.id; c.cargo.push(spy.id);
    a.run(40);
    expect(spy.aboard).toBe(c.id);
    expect(spy.exposedUntil).toBeLessThanOrEqual(a.w.tick);
  });
});
