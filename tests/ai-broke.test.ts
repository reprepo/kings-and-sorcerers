// Kulta on loppunut (src/ai/defence.ts lastPush, src/ai/war.ts consider): viimeiset voimat hyökkäävät, jotta ottelu ratkeaa.
// FFA-ottelut h4-f0 ja h4-f30 jäivät jumiin, kun kartan kaikki kaivokset olivat tyhjiä: kukaan ei saanut uutta armeijaa eikä
// hyökännyt (docs/VAIHE6.md, Kulta loppui kaikilta).
import { describe, expect, it } from 'vitest';
import { createDefence, lastPush, type Defence } from '../src/ai/defence';
import { SKILLS } from '../src/ai/levels';
import { createMind, look, type Mind } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { createWar, runWar } from '../src/ai/war';
import { type BuildingView, type CommandSpec, type GameView, type MapKind } from '../src/sim/types';
import { MIN, building, stage, unit, type Stage } from './ai-stage';

interface Set_ { s: Stage; m: Mind }
/** Rahaton tekoäly: ei kaivosta eikä kaivajia, kaksi sotilasta kotona. Vihollisen päärakennus tunnetaan. */
function broke(change: (v: GameView) => void = () => {}, queue: BuildingView['queue'] = [], map: Extract<MapKind, 'classic' | 'archipelago'> = 'classic'): Set_ {
  const s = stage((v) => {
    v.tick = 60 * MIN;
    v.resources = { gold: 0, wood: 9000, foodUsed: 40, foodCap: 200 };
    const { x, y } = v.base, bx = Math.floor(x) - 1, by = Math.floor(y) - 1;
    v.buildings = [building(50, 'fortress', bx, by), building(51, 'barracks', bx + 5, by, { queue })];
    v.own = [unit(v, 1, 'commander', { x, y: y + 2, hp: 500, maxHp: 500 }), unit(v, 200, 'swordsman', { x: x - 3, y: y - 3 }), unit(v, 201, 'archer', { x: x - 2, y: y - 3 })];
    v.enemies = []; v.enemyBuildings = [{ ...building(900, 'main', x > 48 ? 16 : 77, y > 48 ? 16 : 77), owner: 1 } as never];
    change(v);
  }, map);
  const m = createMind(s.game, SKILLS.hard, new Dice('rahaton'));
  look(m);
  s.view.enemyBuildings = [];
  return { s, m };
}
const attacks = (o: Set_): CommandSpec[] => o.s.orders.filter((c) => c.kind === 'attack');
/** Minuutti kerrallaan: monennellako minuutilla viimeinen hyökkäys alkaa. null = ei alle 15 minuutissa. */
function startsAt(o: Set_, d: Defence, each: (minute: number) => void = () => {}): number | null {
  for (let i = 0; i <= 15; i++) { each(i); look(o.m); if (lastPush(o.m, d)) return i; o.s.view.tick += MIN; }
  return null;
}

describe('viimeinen hyökkäys, kun kulta on loppu', () => {
  const ffa = (v: GameView): void => { v.ffa = true; };

  it('vapaassa ottelussa kuningas ja loput taistelijat lähtevät 8 minuutin jälkeen, kaksinpelissä 5', () => {
    const o = broke(ffa);
    expect(startsAt(o, createDefence())).toBe(8);
    expect(attacks(o).flatMap((c) => [...c.unitIds]).sort()).toEqual([1, 200, 201]);
    expect(startsAt(broke(), createDefence())).toBe(5);
  });

  it('lisääntyvä kulta siirtää lähtöä, ja kahdeksan sotilaan armeija hoitaa hyökkäyksen itse', () => {
    const o = broke(ffa);
    expect(startsAt(o, createDefence(), (i) => { if (i === 4) o.s.view.resources.gold = 30; })).toBe(12);
    const army = broke((v) => { ffa(v); for (let i = 0; i < 6; i++) v.own.push(unit(v, 210 + i, 'swordsman')); });
    expect(startsAt(army, createDefence())).toBeNull();
  });

  it('Saaristossa kuningas pysyy kotona', () => {
    expect(startsAt(broke(ffa, [], 'archipelago'), createDefence())).toBeNull();
  });
});

describe('rahaton armeija', () => {
  const wave = (progress: number, unpaid?: true): number[] => {
    const o = broke(undefined, [{ kind: 'swordsman', progress, ...(unpaid ? { unpaid } : {}) }]);
    o.s.view.tick += 2 * MIN; look(o.m);
    const w = createWar(o.m);
    w.launches = 1; // vihollisen kotona on käyty jo aiemmin
    runWar(o.m, w, 0);
    return attacks(o).flatMap((c) => [...c.unitIds]).sort();
  };
  it('lähtee, vaikka jonossa on tuote, johon ei ole rahaa', () => expect(wave(0, true)).toEqual([200, 201]));
  it('odottaa joukkoa, joka on jo maksettu ja valmistumassa', () => expect(wave(0.5)).toEqual([]));
});
