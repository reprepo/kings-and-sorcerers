// Oma kuningas on kuollut, mutta liittolaisen elää: pelaaja jatkaa omillaan (docs/VAIHE5.md).
import { describe, expect, it, vi } from 'vitest';
import { createAi } from '../src/ai/index';
import type { ServerMessage } from '../src/net/protocol';
import { Runner } from '../src/server/runner';
import { donateResources, syncHoldings } from '../src/sim/belief';
import { canTrain, train } from '../src/sim/buildings';
import { createMatch } from '../src/sim/game';
import type { Scenario } from '../src/sim/scenario';
import { COMMAND_RADIUS, DONATE_AMOUNT, MAP_SIZE, T, TPS, idx, type MatchSetup, type PlayerId } from '../src/sim/types';
import { isPlaying, type Unit, type World } from '../src/sim/world';
import { FOUR, arena, gap, type Arena, type Seats } from './arena';

// createMatch ei anna maailmaa ulos: otetaan se talteen, jotta kuninkaan voi kaataa oikeassa ottelussa.
const made = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('../src/sim/scenario', async (original) => {
  const real = await original<typeof import('../src/sim/scenario')>();
  return { ...real, createScenario: (setup: MatchSetup) => (made.last = real.createScenario(setup)) };
});
const matchOf = (setup: MatchSetup): { m: ReturnType<typeof createMatch>; w: World } => {
  const m = createMatch(setup);
  return { m, w: (made.last as Scenario).world };
};
const teams = (seed: string): MatchSetup => ({
  seed, players: ([0, 0, 1, 1] as const).map((team, i) => ({ faction: i % 2 ? 'noble' as const : 'brute' as const, team, control: 'seat' as const })),
});

const kill = (w: World, id: PlayerId): void => { const k = w.players[id].king; k.hp = 0; k.dead = true; };
/** 0 ja 2 ovat liittolaisia, samoin 1 ja 3. */
const four = (seats: Seats = FOUR, shape?: (t: Uint8Array) => void): Arena => {
  const a = arena('true', shape, undefined, { seats, seasons: false, dayNight: false });
  for (const p of a.w.players) p.king.stance = 'dontAttack';
  return a;
};
const kinds = (a: Arena, of: PlayerId): string[] => a.w.players[of].belief!.log.map((l) => l.msg?.k ?? '');
const place = (u: Unit, x: number, y: number): void => { u.x = u.px = u.post.x = x; u.y = u.py = u.post.y = y; };

describe('oma kuningas kuollut, liittolaisen elossa', () => {
  it('joukot, rakennukset, kulta ja puu jäävät itselle, ja koulutus, käskyt ja rakentaminen toimivat', () => {
    const a = four(), [me, , ally] = a.w.players;
    const sword = a.put(0, 'swordsman', 18.5, 18.5), worker = a.put(0, 'worker', 13.5, 18.5);
    me.gold = 5000; me.wood = 5000; ally.gold = 10; ally.wood = 20;
    a.run(2);
    const houses = a.w.buildings.filter((b) => b.owner === 0).length;
    kill(a.w, 0);
    a.run(2);
    expect(me.heir).toBeNull();
    expect([sword.owner, worker.owner]).toEqual([0, 0]);
    expect(a.w.buildings.filter((b) => b.owner === 0)).toHaveLength(houses);
    expect([me.gold, me.wood, ally.gold, ally.wood]).toEqual([5000, 5000, 10, 20]);
    const v = a.view(0);
    expect(v.result).toBeNull();
    expect(v.own.map((u) => u.id).sort()).toEqual([sword.id, worker.id].sort()); // kuningasta ei enää ole
    expect(v.base).toEqual({ x: 15.5, y: 15.5 }); // välilyönti näyttää yhä oman kodin

    const main = v.buildings.find((b) => b.kind === 'main')!;
    expect(canTrain(a.w, 0, main.id, 'worker', v.resources.foodUsed)).toBe('ok');
    expect(train(a.w, 0, main.id, 'worker', v.resources.foodUsed)).toBe('ok');
    a.command({ unitIds: [sword.id], points: [{ x: 20.5, y: 18.5 }] });
    expect(sword.active).not.toBeNull();
    a.command({ unitIds: [worker.id], kind: 'build', building: 'farm', points: [{ x: 10, y: 19 }] });
    a.until(() => a.w.buildings.some((b) => b.owner === 0 && b.kind === 'farm' && b.done), 120 * TPS);
    a.until(() => a.w.units.filter((u) => u.owner === 0 && u.kind === 'worker').length === 2, 60 * TPS);
  });

  it('työläinen saa aloittaa uuden päärakennuksen ilman kuningasta', () => {
    const a = four();
    const worker = a.put(0, 'worker', 18.5, 18.5);
    a.me.gold = a.me.wood = 5000;
    kill(a.w, 0);
    for (const b of a.w.buildings) if (b.owner === 0) b.hp = 0;
    a.run(2);
    expect(a.w.buildings.some((b) => b.owner === 0)).toBe(false);
    place(a.w.players[2].king, 18.5, 24.5);
    a.run(2);
    a.command({ unitIds: [worker.id], kind: 'build', building: 'main', points: [{ x: 20, y: 16 }] });
    a.until(() => a.w.buildings.some((b) => b.owner === 0 && b.kind === 'main' && b.done), 400 * TPS);
  });

  it('kummallekin kerrotaan, mitä tapahtui, ja yhteys, jaettu näkymä ja lahjoitukset toimivat molempiin suuntiin', () => {
    const a = four(), [me, , ally] = a.w.players;
    const mine = a.put(0, 'swordsman', 20.5, 18.5), theirs = a.put(2, 'swordsman', 20.5, 52.5);
    me.gold = ally.gold = 500;
    for (const p of [me, ally]) syncHoldings(a.w, p.belief!);
    kill(a.w, 0);
    a.run(3);
    expect(kinds(a, 0)).toContain('kingFellPlayOn');
    const told = a.w.players[2].belief!.log.filter((l) => l.msg?.k === 'allyKingFell');
    expect(told.map((l) => l.msg)).toEqual([{ k: 'allyKingFell', last: true }]); // kerran, ei joka askeleella

    expect(a.view(0).ally).toMatchObject({ id: 2, kingAlive: true, linked: true });
    expect(a.view(2).ally).toMatchObject({ id: 0, kingAlive: false, linked: true });
    expect(a.view(0).allyUnits.map((u) => u.id)).toContain(theirs.id);
    expect(a.view(2).allyUnits.map((u) => u.id)).toContain(mine.id);
    expect(a.view(0).allyBuildings).toHaveLength(1);
    expect(a.view(2).allyBuildings).toHaveLength(1);

    expect(donateResources(a.w, 0, 'gold')).toBe(true);
    expect([me.gold, ally.gold]).toEqual([500 - DONATE_AMOUNT, 500 + DONATE_AMOUNT]);
    expect(donateResources(a.w, 2, 'gold')).toBe(true);
    expect([me.gold, ally.gold]).toEqual([500, 500]);
  });

  it('kolmen liittolaisen puolella vain viimeisen kuninkaan omistajaa varoitetaan häviöstä', () => {
    const a = four([{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 0, base: { x: 15.5, y: 50.5 } }, { team: 0, base: { x: 15.5, y: 80.5 } }, { team: 1, base: { x: 80.5, y: 45.5 } }]);
    const last = (of: PlayerId): boolean[] => a.w.players[of].belief!.log.flatMap((l) => (l.msg?.k === 'allyKingFell' ? [l.msg.last] : []));
    kill(a.w, 0); a.run(2);
    expect([last(1), last(2)]).toEqual([[false], [false]]);
    kill(a.w, 1); a.run(2);
    expect([last(0), last(2)]).toEqual([[false], [false, true]]);
    expect(a.w.players.map((p) => isPlaying(a.w, p))).toEqual([true, true, true, true]);
    kill(a.w, 2); a.run(1);
    expect([0, 1, 2, 3].map((id) => a.view(id as PlayerId).result)).toEqual(['lost', 'lost', 'lost', 'won']);
  });

  it('kuninkaaton voi lahjoittaa valitsemalleen liittolaiselle, ja kuninkaaton liittolainen voi ottaa vastaan', () => {
    const a = four([{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 0, base: { x: 15.5, y: 50.5 } }, { team: 0, base: { x: 15.5, y: 80.5 } }, { team: 1, base: { x: 80.5, y: 45.5 } }]);
    const [p0, p1, p2, p3] = a.w.players;
    for (const p of a.w.players) { p.gold = 500; syncHoldings(a.w, p.belief!); }
    kill(a.w, 0); kill(a.w, 2); a.run(2);
    expect(a.view(0).allies).toMatchObject([{ id: 1, kingAlive: true, linked: true }, { id: 2, kingAlive: false, linked: true }]);
    expect(donateResources(a.w, 0, 'gold', 2)).toBe(true);
    expect([p0.gold, p1.gold, p2.gold]).toEqual([500 - DONATE_AMOUNT, 500, 500 + DONATE_AMOUNT]);
    expect(donateResources(a.w, 0, 'gold', 1)).toBe(true);
    expect([p0.gold, p1.gold]).toEqual([500 - 2 * DONATE_AMOUNT, 500 + DONATE_AMOUNT]);
    expect(donateResources(a.w, 0, 'gold', 3)).toBe(false); // vihollinen
    expect(donateResources(a.w, 2, 'gold', 2)).toBe(false); // oma itse
    expect(p3.gold).toBe(500);
  });

  it('joukko tottelee heti liittolaisen kuninkaan käskyalueella, joka näkyy omana vasta oman kuninkaan kuoltua', () => {
    const a = four(), king = a.w.players[2].king;
    place(king, 50.5, 50.5);
    const u = a.put(0, 'swordsman', 50.5 + COMMAND_RADIUS - 1, 50.5);
    a.run(2);
    expect(a.view(0).commandAreas).toHaveLength(1);
    kill(a.w, 0);
    a.run(2);
    expect(a.view(0).commandAreas).toEqual([expect.objectContaining({ x: king.x, y: king.y, r: COMMAND_RADIUS })]);
    expect(a.view(2).commandAreas).toHaveLength(1);
    expect(a.own(u)!.live).toBe(true);
    a.command({ unitIds: [u.id], points: [{ x: 54.5, y: 50.5 }] });
    expect(u.active).not.toBeNull();
    expect(a.b.pending).toHaveLength(0);
    // Liittolaisen kuningasta ei voi käskeä.
    a.command({ unitIds: [king.id], points: [{ x: 10.5, y: 10.5 }] });
    expect(king.active).toBeNull();
  });
});

describe('viestinviejä liittolaisen kuninkaalta', () => {
  const setup = (shape?: (t: Uint8Array) => void): { a: Arena; king: Unit; m: Unit; far: Unit } => {
    const a = four(FOUR, shape), king = a.w.players[2].king;
    place(king, 40.5, 50.5);
    const far = a.put(0, 'swordsman', 75.5, 20.5), m = a.put(0, 'messenger', 48.5, 50.5);
    kill(a.w, 0);
    a.run(2);
    expect(a.own(far)!.live).toBe(false);
    expect(a.own(m)!.live).toBe(true);
    return { a, king, m, far };
  };

  it('hakee käskyn kuninkaalta, jonka oma käsky ei keskeydy, vie sen perille ja palaa hänen luokseen', () => {
    const { a, king, m, far } = setup();
    a.command({ unitIds: [king.id], points: [{ x: 40.5, y: 40.5 }] }, 2);
    const walk = king.active;
    expect(walk).not.toBeNull();
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(king.active).toBe(walk);
    expect(king.dispatches).toHaveLength(0);
    expect(a.me.errands).toHaveLength(1);
    expect(a.own(m)!.busy).toBe(true);
    a.until(() => m.courier !== null, 60 * TPS);
    expect(a.me.errands).toHaveLength(0);
    expect(kinds(a, 0)).toContain('courierSent');
    expect(kinds(a, 2)).not.toContain('courierSent');
    a.until(() => far.active !== null, 120 * TPS);
    expect(gap(king, { x: 40.5, y: 40.5 })).toBeLessThan(1);
    a.until(() => m.courier === null, 120 * TPS);
    expect(gap(m, king)).toBeLessThan(3.5);
    expect(a.b.pending).toHaveLength(0);
    expect(a.own(m)!.busy).toBeFalsy(); // vapaa uuteen käskyyn
    expect(kinds(a, 0)).not.toContain('courierLate');
  });

  it('lähtee heti, kun viestinviejä on jo kuninkaan vieressä', () => {
    const { a, king, m, far } = setup();
    place(m, king.x + 1, king.y);
    a.run(1);
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(m.courier).not.toBeNull();
    expect(a.me.errands).toHaveLength(0);
  });

  it('uusi käsky korvaa ojentamattoman, ja viestinviejän kuolema vapauttaa odottavan käskyn', () => {
    const { a, m, far } = setup();
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 30.5 }] });
    expect(a.me.errands).toHaveLength(1);
    expect(a.b.pending).toHaveLength(1);
    expect(a.me.errands[0]!.order.steps[0]!.points[0]!.y).toBeCloseTo(30.5, 0);
    m.hp = 0; m.dead = true;
    a.run(2);
    expect(a.me.errands).toHaveLength(0);
    expect(a.b.pending).toHaveLength(0);
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(kinds(a, 0).at(-1)).toBe('noFreeMessengers');
  });

  it('kuninkaan luo pääsemätön viestinviejä ei jää jumiin', () => {
    // Joki ilman siltaa kuninkaan (x 40) ja viestinviejän (x 48) välissä.
    const { a, king, m, far } = setup((t) => { for (let y = 0; y < MAP_SIZE; y++) t[idx(44, y)] = t[idx(45, y)] = T.WATER; });
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(a.me.errands).toHaveLength(1);
    a.until(() => a.me.errands.length === 0, 40 * TPS);
    expect(m.courier).toBeNull();
    expect(m.meetChiefId).toBe(0);
    expect(a.own(m)!.busy).toBeFalsy();
    expect(a.b.pending).toHaveLength(0);
    expect(king.dead).toBe(false);
  });

  it('kummankin pelaajan noudot samalta kuninkaalta kulkevat rinnakkain', () => {
    const { a, king, far } = setup();
    const far2 = a.put(2, 'swordsman', 75.5, 24.5);
    a.put(2, 'messenger', 46.5, 50.5);
    a.run(1);
    a.command({ unitIds: [far2.id], points: [{ x: 70.5, y: 24.5 }] }, 2);
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(king.dispatches).toHaveLength(1);
    expect(a.me.errands).toHaveLength(1);
    const got = new Set<number>();
    a.until(() => { for (const u of [far, far2]) if (u.orderSeq > 0) got.add(u.id); return got.size === 2; }, 180 * TPS);
  });

  it('matkalla ollut viestinviejä palaa liittolaisen kuninkaan luo, jos oma kuolee sillä välin', () => {
    const a = four(), king = a.w.players[2].king;
    const far = a.put(0, 'swordsman', 60.5, 30.5), m = a.put(0, 'messenger', 18.5, 15.5);
    a.run(2);
    a.command({ unitIds: [far.id], points: [{ x: 56.5, y: 30.5 }] });
    a.until(() => m.courier !== null, 30 * TPS);
    a.run(20);
    kill(a.w, 0);
    a.until(() => m.courier === null, 200 * TPS);
    expect(gap(m, king)).toBeLessThan(3.5);
  });

  it('oman kuninkaan eläessä liittolaisen kuningas ei välitä käskyjä', () => {
    const a = four();
    place(a.w.players[2].king, 40.5, 50.5);
    const far = a.put(0, 'swordsman', 75.5, 20.5), m = a.put(0, 'messenger', 41.5, 50.5);
    a.run(2);
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(m.courier).toBeNull();
    expect(a.me.errands).toHaveLength(0);
    expect(a.me.king.dispatches).toHaveLength(1);
  });

  it('oma komentaja välittää käskyt kuten ennen', () => {
    const { a, m, far } = setup();
    const mini = a.put(0, 'minicommander', 49.5, 50.5);
    a.run(1);
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(m.courier !== null || mini.dispatches.length === 1).toBe(true);
    expect(a.me.errands).toHaveLength(0);
    a.until(() => far.active !== null, 120 * TPS);
  });
});

describe('häviö ja lähteminen', () => {
  it('puoli häviää vasta, kun molemmat kuninkaat ovat kuolleet', () => {
    const a = four();
    kill(a.w, 0);
    a.run(50);
    expect([0, 1, 2, 3].map((id) => a.view(id as PlayerId).result)).toEqual([null, null, null, null]);
    kill(a.w, 2);
    a.run(1);
    expect([0, 1, 2, 3].map((id) => a.view(id as PlayerId).result)).toEqual(['lost', 'won', 'lost', 'won']);
  });

  it('kuninkaansa menettänyt lähtee: kaikki siirtyy liittolaiselle, ja odottava nouto perutaan', () => {
    const a = four(), [me, , ally] = a.w.players;
    place(ally.king, 40.5, 50.5);
    const far = a.put(0, 'swordsman', 75.5, 20.5), m = a.put(0, 'messenger', 48.5, 50.5);
    kill(a.w, 0);
    a.run(2);
    me.gold = 300; me.wood = 200; ally.gold = ally.wood = 0;
    a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 20.5 }] });
    expect(me.errands).toHaveLength(1);
    me.left = true;
    a.run(2);
    expect(me.heir).toBe(2);
    expect(me.errands).toHaveLength(0);
    expect(m.meetChiefId).toBe(0);
    expect(a.w.units.some((u) => u.owner === 0)).toBe(false);
    expect(a.w.buildings.some((b) => b.owner === 0)).toBe(false);
    expect([me.gold, me.wood, ally.gold, ally.wood]).toEqual([0, 0, 300, 200]);
    expect(kinds(a, 2)).toContain('allyLeft');
    expect(kinds(a, 0)).toContain('leftSpectateAlly');
    expect(a.view(2).ally).toMatchObject({ kingAlive: false, linked: false });
    expect(a.result).toBeNull();
    a.run(200);
  });

  it('oikea ottelu ja palvelin: kuninkaaton pelaa, ja luovutus siirtää armeijan eikä jätä orpoja', () => {
    const { m, w } = matchOf(teams('kuninkaaton-palvelin'));
    const sent: (string | Uint8Array)[][] = [[], [], [], []];
    const r = new Runner(m, w.players.map((p) => ({ team: p.team, human: true })), 1, 'x', 1, { send: (s, d) => void sent[s]!.push(d), buffered: () => 0, ended: () => undefined });
    const said = (s: number): ServerMessage[] => sent[s]!.flatMap((d) => (typeof d === 'string' ? [JSON.parse(d) as ServerMessage] : []));
    const step = (n: number): void => { for (let i = 0; i < n; i++) (r as unknown as { step(): void }).step(); };
    try {
      step(5);
      w.players[0].gold = 1234;
      kill(w, 0);
      step(5);
      expect(said(0).some((x) => x.t === 'eliminated')).toBe(false);
      const g = m.seat(0);
      expect(g.view()).toMatchObject({ spectating: false, result: null, resources: { gold: 1234 } });
      expect(g.donate('gold')).toBe(true);
      const before = w.players[1].gold, gold = w.players[0].gold;

      r.giveUp(0, 'resign');
      expect(said(0).some((x) => x.t === 'eliminated' && x.reason === 'resign')).toBe(true);
      expect(said(1).some((x) => x.t === 'over' || x.t === 'eliminated')).toBe(false);
      expect(w.players[0].heir).toBe(1);
      expect(w.players[1].gold).toBe(before + gold);
      expect(w.units.some((u) => u.owner === 0)).toBe(false);
      step(5);
      expect(m.over).toBe(false);

      // Kun puolen viimeinen kuningas lähtee, ottelu päättyy.
      r.giveUp(1, 'timeout');
      expect(said(2).find((x) => x.t === 'over')).toMatchObject({ end: { result: 'won', reason: 'timeout', by: 1 } });
      expect(said(1).find((x) => x.t === 'over')).toMatchObject({ end: { result: 'lost' } });
    } finally { r.stop(); }
  });

  it('FFA ennallaan: kuninkaan kuolema pudottaa pelaajan ja tuhoaa joukot ja rakennukset', () => {
    const a = four(([0, 1, 2] as const).map((team) => ({ team, base: FOUR[team]!.base })));
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    kill(a.w, 0);
    a.run(2);
    expect(a.me.eliminated).toBe(true);
    expect(a.me.heir).toBeNull();
    expect(u.dead).toBe(true);
    expect(a.w.buildings.some((b) => b.owner === 0)).toBe(false);
    expect(a.view(0).result).toBe('lost');
    expect(a.view(1).players!.map((p) => p.alive)).toEqual([false, true, true]);
    expect(kinds(a, 0)).toContain('kingFellEliminated');
    expect(kinds(a, 0)).not.toContain('kingFellPlayOn');
  });
});

describe('tekoäly ilman kuningasta', () => {
  const state = (w: World): string => JSON.stringify([
    w.tick, w.nextSeq, w.players.map((p) => [p.gold, p.wood, p.heir, p.errands.length]),
    w.units.map((u) => [u.id, u.owner, u.kind, u.x, u.y, u.hp, u.active?.seq ?? 0]), w.buildings.map((b) => [b.id, b.owner, b.kind, b.hp, b.progress]),
  ]);
  const play = (seed: string): { w: World; m: ReturnType<typeof createMatch>; troops: number; built: number } => {
    const { m, w } = matchOf(teams(seed));
    const seats = ([0, 1, 2, 3] as PlayerId[]).map((id) => m.seat(id));
    const ais = seats.map((_, i) => createAi({ seed: `${seed}/${i}`, level: i === 0 ? 'hard' : 'easy' }));
    const run = (s: number): void => { for (let t = 0; t < s * TPS && !m.over; t++) { ais.forEach((ai, i) => ai.step(seats[i]!)); m.step(); } };
    run(120);
    const troops = w.units.filter((u) => u.owner === 0 && u.kind !== 'commander').length, built = w.buildings.filter((b) => b.owner === 0).length;
    kill(w, 0);
    run(120);
    return { w, m, troops, built };
  };

  it('jatkaa rakentamista ja koulutusta kuninkaan kuoltua, ja sama ottelu toistuu samana', () => {
    const one = play('ai-kuninkaaton');
    expect(one.m.over).toBe(false);
    expect(one.m.seat(0).view().spectating).toBe(false);
    expect(one.w.players[0].heir).toBeNull();
    expect(one.troops).toBeGreaterThan(0);
    expect(one.w.buildings.filter((b) => b.owner === 0).length).toBeGreaterThan(one.built);
    expect(one.w.units.filter((u) => u.owner === 0).length).toBeGreaterThan(one.troops);
    expect(state(play('ai-kuninkaaton').w)).toBe(state(one.w));
  }, 120_000);

  it('rakentaa työläisillä uuden päärakennuksen, kun vanha tuhoutuu kuninkaan kuoltua', () => {
    const { m, w } = matchOf(teams('ai-uusi-koti'));
    const game = m.seat(0), ai = createAi({ seed: 'ai-uusi-koti', level: 'normal' });
    const run = (s: number): void => { for (let t = 0; t < s * TPS; t++) { ai.step(game); m.step(); } };
    run(90);
    expect(w.units.some((u) => u.owner === 0 && u.kind === 'worker')).toBe(true);
    kill(w, 0);
    for (const b of w.buildings) if (b.owner === 0) b.hp = 0;
    // Liittolaisen kuningas seisoo lähellä, jotta työläisiin on yhteys.
    place(w.players[1].king, w.players[0].base.x + 1, w.players[0].base.y + 1);
    w.players[0].gold = w.players[0].wood = 3000;
    run(90);
    expect(w.buildings.some((b) => b.owner === 0 && b.kind === 'main')).toBe(true);
  }, 60_000);
});
