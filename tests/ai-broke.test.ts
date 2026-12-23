// Kulta on loppunut kaikilta (src/ai/war.ts consider ja callStrays): viimeinen armeija lähtee hyökkäykseen, ja kauas jääneet kutsutaan
// kyyhkyllä kotiin. Ennen ottelu jäi jumiin (FFA h4-f0, docs/VAIHE6.md): jonossa oli tuote, johon ei koskaan tullut rahaa, joten
// tekoäly luuli tuottavansa joukkoja, eikä kukaan saanut yhteyttä kentälle jääneisiin, kun viestinviejään ei ollut varaa.
import { describe, expect, it } from 'vitest';
import { SKILLS } from '../src/ai/levels';
import { createMind, isGone, look, type Mind } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { createWar, runWar, type War } from '../src/ai/war';
import { TPS, type BuildingView, type CommandSpec, type GameView } from '../src/sim/types';
import { MIN, building, stage, unit, type Stage } from './ai-stage';

const FAR = { x: 48, y: 48 };
interface Set_ { s: Stage; m: Mind; w: War }
/** Rahaton tekoäly 60. minuutilla: ei kaivosta eikä kaivajia, kaksi sotilasta kotona. Vihollisen päärakennus tunnetaan. */
function broke(queue: BuildingView['queue'], change: (v: GameView) => void = () => {}): Set_ {
  const s = stage((v) => {
    v.tick = 60 * MIN;
    v.resources = { gold: 0, wood: 9000, foodUsed: 40, foodCap: 200 };
    const { x, y } = v.base, bx = Math.floor(x) - 1, by = Math.floor(y) - 1;
    v.buildings = [building(50, 'fortress', bx, by), building(51, 'barracks', bx + 5, by, { queue })];
    v.own = [unit(v, 1, 'commander', { x, y: y + 2, hp: 500, maxHp: 500 }), unit(v, 200, 'swordsman', { x: x - 3, y: y - 3 }), unit(v, 201, 'archer', { x: x - 2, y: y - 3 })];
    v.enemies = []; v.enemyBuildings = [{ ...building(900, 'main', x > 48 ? 16 : 77, y > 48 ? 16 : 77), owner: 1 } as never];
    change(v);
  }, 'classic');
  const m = createMind(s.game, SKILLS.hard, new Dice('rahaton'));
  look(m);
  s.view.tick += 2 * MIN; s.view.enemyBuildings = [];
  look(m);
  const w = createWar(m);
  w.launches = 1; // vihollisen kotona on käyty jo aiemmin
  return { s, m, w };
}
const attacks = (o: Set_): CommandSpec[] => o.s.orders.filter((c) => c.kind === 'attack');
const calls = (o: Set_): CommandSpec[] => o.s.orders.filter((c) => c.pigeon === true);

describe('rahaton armeija', () => {
  it('lähtee, vaikka jonossa on tuote, johon ei ole rahaa', () => {
    const o = broke([{ kind: 'swordsman', progress: 0, unpaid: true }]);
    runWar(o.m, o.w, 0);
    expect(attacks(o).flatMap((c) => c.unitIds)).toEqual(expect.arrayContaining([200, 201]));
  });

  it('odottaa joukkoa, joka on jo maksettu ja valmistumassa', () => {
    const o = broke([{ kind: 'swordsman', progress: 0.5 }]);
    runWar(o.m, o.w, 0);
    expect(attacks(o)).toEqual([]);
  });
});

describe('kauas jääneet ilman viestinviejää', () => {
  // Kaksi ryhmää kentällä: 301 ja 302 nähtiin 3 minuuttia sitten, 303 toisaalla 20 minuuttia sitten. Kyyhky on kotona.
  const strays = (v: GameView): void => {
    v.own.push(unit(v, 300, 'pigeon', { x: v.base.x, y: v.base.y, aboard: 50 }));
    for (const [id, dx, ago] of [[301, 0, 3], [302, 2, 3], [303, -25, 20]]) v.own.push(unit(v, id, 'swordsman', { x: FAR.x + dx, y: FAR.y, live: false, state: 'moving', seenAt: v.tick - ago * MIN }));
  };
  it('kyyhky kutsuu viimeksi nähdyn ryhmän kotiin', () => {
    const o = broke([], strays);
    runWar(o.m, o.w, 1); // uhka pitää muun armeijan kotona
    expect(calls(o).map((c) => [c.kind, [...c.unitIds].sort()])).toEqual([['move', [301, 302]]]);
  });

  it('seuraavaksi kutsutaan toinen ryhmä, ja se, joka ei tule, uskotaan kaatuneeksi', () => {
    const o = broke([], strays);
    runWar(o.m, o.w, 1);
    o.s.view.tick += 30 * TPS; look(o.m); runWar(o.m, o.w, 1);
    expect(calls(o).map((c) => [...c.unitIds].sort())).toEqual([[301, 302], [303]]);
    o.s.view.tick += 6 * MIN; look(o.m);
    expect(o.s.view.own.filter((u) => isGone(o.m, u)).map((u) => u.id)).toEqual([301, 302, 303]);
  });

  it('ei kutsuta, kun viestinviejä on olemassa tai siihen on varaa', () => {
    const own = broke([], (v) => { strays(v); v.own.push(unit(v, 310, 'messenger')); }), rich = broke([], (v) => { strays(v); v.resources.gold = 100; });
    for (const o of [own, rich]) { runWar(o.m, o.w, 1); expect(calls(o)).toEqual([]); }
  });
});
