// Bugijahdin 23.12.2026 löydöt simulaatiosta: ryhmä esteen ympäri, saaren oma varasto ja koti, tornin tuli ja ampuminen joen yli.
import { describe, expect, it } from 'vitest';
import { MAP_SIZE, T, idx } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, river, type Arena } from './arena';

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
