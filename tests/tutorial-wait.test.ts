import { describe, expect, it } from 'vitest';
import { createTutorial } from '../src/sim/game';
import { seaStep } from '../src/sim/tutorial-sea';
import { DRILL_POST } from '../src/sim/tutorial-sea-map';
import type { OwnView, RouteView } from '../src/sim/types';
import { ordersUnfinished, WAIT_MAX } from '../src/ui/tutorial-wait';

const at = { x: 5, y: 5 };
const unit = (o: Partial<OwnView> = {}): OwnView => ({
  id: 1, kind: 'swordsman', x: 1, y: 1, px: 1, py: 1, hp: 10, maxHp: 10, state: 'idle', stance: 'whenAttacked', hold: false, fight: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null, live: true, seenAt: 0, missing: false, awaiting: false, ...o,
});
const route = (stops: Partial<RouteView['stops'][number]>[]): RouteView => ({ kind: 'move', path: [at, at], unitIds: [1], confirmed: true, stops: stops.map((s) => ({ at, kind: 'move', ...s })) });
const waits = (u: Partial<OwnView>, stops?: Partial<RouteView['stops'][number]>[]): boolean => ordersUnfinished({ own: [unit(u)], routes: stops ? [route(stops)] : [] });

describe('Tutoriaali odottaa käskyjen valmistumista', () => {
  it('joutilas, taisteleva ja estetty joukko eivät pidättele', () => {
    expect(waits({})).toBe(false);
    expect(waits({ state: 'fighting' })).toBe(false);
    expect(waits({ state: 'blocked' }, [{}])).toBe(false);
  });
  it('kesken oleva käsky, jono ja rakentaminen odotetaan', () => {
    expect(waits({ state: 'moving' }, [{}])).toBe(true);
    expect(waits({ queue: [{ kind: 'attack', at }] }, [{}, { kind: 'attack' }])).toBe(true);
    expect(waits({ kind: 'worker', job: 'build' })).toBe(true);
    expect(waits({ kind: 'worker', job: 'repair' })).toBe(true);
  });
  it('partiota, keruuta, seuraamista, toistoa ja maahan ampumista ei odoteta', () => {
    expect(waits({ state: 'moving' }, [{ patrol: true }])).toBe(false);
    expect(waits({ kind: 'worker', job: 'wood', state: 'moving' }, [{ kind: 'gather' }])).toBe(false);
    expect(waits({ followId: 7, state: 'moving' }, [{ kind: 'follow' }])).toBe(false);
    expect(waits({ repeat: true, state: 'moving' }, [{}, {}])).toBe(false);
    expect(waits({ kind: 'catapult' }, [{ kind: 'attack', ground: true }])).toBe(false);
    expect(waits({ state: 'moving' }, [{}, { patrol: true }])).toBe(true); // matka partioon loppuu
  });
  it('yli 10 toiminnon jonoa ei odoteta', () => {
    const steps = (n: number): Partial<RouteView['stops'][number]>[] => Array.from({ length: n }, () => ({}));
    expect(waits({ state: 'moving' }, steps(WAIT_MAX))).toBe(true);
    expect(waits({ state: 'moving' }, steps(WAIT_MAX + 1))).toBe(false);
  });
  it('yhteyden ulkopuolella, kyydissä tai laivan saattajana olevaa ei odoteta', () => {
    expect(waits({ state: 'moving', live: false }, [{}])).toBe(false);
    expect(waits({ state: 'moving', live: false, awaiting: true }, [{}])).toBe(false);
    expect(waits({ aboard: 9 }, [{ kind: 'board' }])).toBe(false);
    expect(waits({ kind: 'fighterShip', followId: 9, state: 'moving' }, [{ kind: 'follow' }])).toBe(false);
    expect(waits({ kind: 'transportShip', state: 'moving' }, [{ kind: 'unload' }])).toBe(true);
  });
  it('viestinviejän toiselle saarelle soutama käsky ei jätä lavavaloa odottamaan', () => {
    const g = createTutorial('noble', 'sea', seaStep('sea_orders'));
    const far = g.view().own.filter((u) => !u.live && u.y < 45 && u.kind !== 'scout'); // sotilaat harjoitussaarella
    expect(far.length).toBeGreaterThanOrEqual(4);
    g.command({ unitIds: far.map((u) => u.id), kind: 'move', points: [{ ...DRILL_POST }] });
    for (let n = 0; n < 2000 && g.view().own.some((u) => u.awaiting); n++) g.step();
    const own = g.view().own.filter((u) => far.some((f) => f.id === u.id));
    expect(own.some((u) => !u.live && u.state === 'moving')).toBe(true); // viimeisin tieto jää tähän
    expect(ordersUnfinished({ own, routes: g.view().routes })).toBe(false);
  });
  it('oikeassa tutoriaalissa odotus päättyy, kun kuningas pääsee perille', () => {
    const g = createTutorial('brute'), king = g.view().own.find((u) => u.kind === 'commander')!;
    expect(ordersUnfinished(g.view())).toBe(false);
    const key = g.tutorialState().spotlight!.key;
    // Vaihe valmistuu jo 2 ruudun jälkeen, joten matka on silloin vielä kesken.
    g.command({ unitIds: [king.id], kind: 'move', points: [{ x: king.x - 7, y: king.y }] });
    let sawWait = false, n = 0;
    for (; n < 2000; n++) {
      g.step();
      const unfinished = ordersUnfinished(g.view());
      if (g.tutorialState().spotlight!.key !== key && unfinished) sawWait = true;
      if (n > 5 && !unfinished) break;
    }
    expect(sawWait).toBe(true);
    expect(n).toBeLessThan(2000);
  });
});
