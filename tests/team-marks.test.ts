// Pingit ja piirrokset omalle puolelle: viestien tarkistus, välitys vain samalle puolelle, lähetysrajat ja §-eleet.
import { afterEach, describe, expect, it } from 'vitest';
import { LobbyClient, type SocketLike, type TokenStore } from '../src/net/client';
import { CLIENT_MARKS, MarkBudget, SERVER_MARKS } from '../src/net/marks';
import { LIMITS, parseClientMessage, parseServerMessage, type MarkMessage, type ServerMessage, type TeamMark } from '../src/net/protocol';
import { createSupabaseTransport, type BroadcastChannelLike, type ChannelFactory } from '../src/net/supabase';
import { Hub } from '../src/server/hub';
import { Runner, type RunnerSeat } from '../src/server/runner';
import { createMatch } from '../src/sim/game';
import { MAP_SIZES, MAX_MAP_SIZE, sideColors, type Team, type Vec } from '../src/sim/types';
import { isMarkKey, MarkGesture } from '../src/ui/mark-gesture';
import { edgePoint, MarkStore, PING_MS, STROKE_MS, strokeAlpha, TEXT_PING_MS } from '../src/ui/team-marks';

const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));
const at: Vec = { x: 10.5, y: 20.25 };
const line = (n: number): Vec[] => Array.from({ length: n }, (_, i) => ({ x: i / 10, y: 1 }));

describe('viestien tarkistus', () => {
  it('oikeat merkit kulkevat läpi ja teksti siistitään', () => {
    for (const m of [{ t: 'teamPing', at }, { t: 'teamPing', at, text: 'Apua!' }, { t: 'teamPing', at: { x: 0, y: MAX_MAP_SIZE } }, { t: 'teamDraw', points: line(2) }, { t: 'teamDraw', points: line(LIMITS.strokePoints) }]) {
      expect(parse(m)).toEqual(m);
    }
    expect(parse({ t: 'teamPing', at: { ...at, z: 1 }, text: '  tule\u0000\n‮ tänne ', seat: 3 })).toEqual({ t: 'teamPing', at, text: 'tule tänne' });
    expect(parse({ t: 'teamPing', at, text: ' \n ' })).toEqual({ t: 'teamPing', at });
    expect((parse({ t: 'teamPing', at, text: 'x'.repeat(LIMITS.pingText + 5) }) as { text: string }).text).toHaveLength(LIMITS.pingText);
  });
  it('väärät koordinaatit, pistemäärät ja tekstit hylätään', () => {
    const bad: unknown[] = [
      { t: 'teamPing' }, { t: 'teamPing', at: null }, { t: 'teamPing', at: { x: 1 } }, { t: 'teamPing', at: { x: -0.1, y: 1 } }, { t: 'teamPing', at: { x: MAX_MAP_SIZE + 1, y: 1 } }, { t: 'teamPing', at: { x: '1', y: 1 } },
      { t: 'teamPing', at, text: 5 }, { t: 'teamPing', at, text: null }, { t: 'teamPing', at, text: 'x'.repeat(4 * LIMITS.pingText + 1) },
      { t: 'teamDraw' }, { t: 'teamDraw', points: [] }, { t: 'teamDraw', points: [at] }, { t: 'teamDraw', points: line(LIMITS.strokePoints + 1) }, { t: 'teamDraw', points: [at, null] }, { t: 'teamDraw', points: [at, { x: 1, y: -1 }] }, { t: 'teamDraw', points: { length: 2 } },
    ];
    for (const m of bad) expect(parse(m), JSON.stringify(m)?.slice(0, 80)).toBeNull();
    expect(parseClientMessage('{"t":"teamPing","at":{"x":1e999,"y":1}}')).toBeNull();
  });
  it('myös palvelimelta tullut merkki tarkistetaan', () => {
    const ok = { t: 'teamPing', at, seat: 1, name: 'Eero', color: 1 };
    expect(parseServerMessage(JSON.stringify(ok))).toEqual(ok);
    for (const patch of [{ at: { x: null, y: 1 } }, { seat: 9 }, { color: -1 }, { color: 'red' }, { name: 5 }]) expect(parseServerMessage(JSON.stringify({ ...ok, ...patch }))).toBeNull();
  });
});

describe('lähetysraja', () => {
  it('ryöppy kuluu loppuun ja palautuu ajan myötä, muttei kasva yli', () => {
    let now = 0;
    const b = new MarkBudget({ burst: 3, perSecond: 2 }, () => now);
    expect([1, 2, 3, 4].map(() => b.take())).toEqual([true, true, true, false]);
    now = 500;
    expect([b.take(), b.take()]).toEqual([true, false]);
    now = 1e6;
    expect([1, 2, 3, 4].map(() => b.take())).toEqual([true, true, true, false]);
  });
  it('selaimen raja on palvelimen rajaa tiukempi', () => {
    for (const k of ['teamPing', 'teamDraw'] as const) {
      expect(CLIENT_MARKS[k].burst).toBeLessThan(SERVER_MARKS[k].burst);
      expect(CLIENT_MARKS[k].perSecond).toBeLessThan(SERVER_MARKS[k].perSecond);
    }
  });
});

const runners: Runner[] = [], hubs: Hub[] = [], clients: LobbyClient[] = [];
afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  for (const r of runners.splice(0)) r.stop();
  for (const h of hubs.splice(0)) h.dispose();
});
/** Palvelimen ottelu ilman verkkoa: kenelle mikäkin merkki lähti. */
function runner(teams: Team[], ffa = false): { r: Runner; got: () => [number, TeamMark][] } {
  const match = createMatch({ seed: 'pingi', ffa, ...(teams.length > 4 ? { mapSize: MAP_SIZES.large } : {}), players: teams.map((team, i) => ({ team, faction: 'brute', control: 'seat', ...(ffa ? { color: 5 - i } : {}) })) });
  const seats: RunnerSeat[] = teams.map((team, i) => ({ team, human: true, name: `P${i}`, color: i }));
  const sent: [number, ServerMessage][] = [];
  const r = new Runner(match, seats, 1, 's', 1, { send: (i, d) => { if (typeof d === 'string') sent.push([i, JSON.parse(d) as ServerMessage]); }, buffered: () => 0, ended: () => {} }, undefined, { ffa });
  runners.push(r);
  return { r, got: () => sent.filter((x): x is [number, TeamMark] => x[1].t === 'teamPing' || x[1].t === 'teamDraw') };
}

describe('välitys palvelimella', () => {
  it('vain saman puolen muut pelaajat saavat merkin, nimen ja värin kanssa', () => {
    const { r, got } = runner([0, 0, 0, 1, 1, 1]);
    r.mark(0, { t: 'teamPing', at, text: 'tänne' });
    r.mark(4, { t: 'teamDraw', points: line(3) });
    expect(got()).toEqual([
      [1, { t: 'teamPing', at, text: 'tänne', seat: 0, name: 'P0', color: 0 }], [2, expect.objectContaining({ seat: 0 })],
      [3, { t: 'teamDraw', points: line(3), seat: 4, name: 'P4', color: sideColors([0, 0, 0, 1, 1, 1])[4] }], [5, expect.objectContaining({ seat: 4 })],
    ]);
  });
  it('kaksintaistelussa ja kaikki kaikkia vastaan -ottelussa kukaan muu ei saa merkkiä', () => {
    for (const m of [runner([0, 1]), runner([0, 1, 2], true)]) {
      m.r.mark(0, { t: 'teamPing', at });
      expect(m.got()).toEqual([]);
    }
  });
  it('ottelun kartan ulkopuolinen piste hylätään', () => {
    const { r, got } = runner([0, 0, 1, 1]);
    r.mark(0, { t: 'teamPing', at: { x: MAX_MAP_SIZE, y: 1 } });
    r.mark(0, { t: 'teamDraw', points: [at, { x: 1, y: MAX_MAP_SIZE }] });
    expect(got()).toEqual([]);
  });
  it('merkki menee perille tauolla, mutta luovuttanut ei lähetä eikä saa niitä', () => {
    const { r, got } = runner([0, 0, 0, 1, 1]);
    r.pause(3);
    r.mark(0, { t: 'teamPing', at });
    expect(got().map((x) => x[0])).toEqual([1, 2]);
    r.giveUp(1, 'resign');
    r.mark(1, { t: 'teamPing', at });
    r.mark(0, { t: 'teamPing', at });
    expect(got().map((x) => x[0])).toEqual([1, 2, 2]);
  });
  it('pelaajakohtainen raja hylkää tulvan, säilyy katkoksen yli eikä vaikuta muihin', () => {
    const { r, got } = runner([0, 0, 1, 1]);
    for (let i = 0; i < 50; i++) r.mark(0, { t: 'teamPing', at });
    expect(got()).toHaveLength(SERVER_MARKS.teamPing.burst);
    r.disconnect(0); r.reconnect(0);
    r.mark(0, { t: 'teamPing', at });
    expect(got()).toHaveLength(SERVER_MARKS.teamPing.burst);
    for (let i = 0; i < 50; i++) r.mark(0, { t: 'teamDraw', points: line(2) });
    expect(got()).toHaveLength(SERVER_MARKS.teamPing.burst + SERVER_MARKS.teamDraw.burst);
    r.mark(1, { t: 'teamPing', at });
    expect(got().at(-1)![0]).toBe(0);
  });
});

async function until(cond: () => unknown, ms = 8000): Promise<void> {
  for (const end = performance.now() + ms; !cond();) {
    if (performance.now() > end) throw new Error('Ei tapahtunut ajoissa');
    await new Promise((ok) => setTimeout(ok, 5));
  }
}
const memory = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
/** Neljä ihmistä 2 vs. 2 -ottelussa; palauttaa kunkin saamat merkit. */
async function four(make: (i: number) => LobbyClient): Promise<{ all: LobbyClient[]; got: TeamMark[][] }> {
  const all = [0, 1, 2, 3].map(make);
  clients.push(...all);
  all[0]!.create('A', 'brute');
  await until(() => all[0]!.state.room);
  all[0]!.setMode('teams');
  await until(() => all[0]!.state.room!.mode === 'teams');
  for (const i of [1, 2, 3]) { all[i]!.join(all[0]!.state.room!.code, 'ABCD'[i]!, 'noble'); await until(() => all[i]!.state.room); }
  for (const i of [1, 2, 3]) all[i]!.setReady(true);
  await until(() => all[0]!.state.room!.seats.every((s) => s.ready));
  all[0]!.begin();
  await until(() => all.every((c) => c.state.game));
  const got = all.map((c): TeamMark[] => { const list: TeamMark[] = []; c.state.game!.onMark = (m) => list.push(m); return list; });
  return { all, got };
}
async function checkDelivery({ all, got }: { all: LobbyClient[]; got: TeamMark[][] }): Promise<void> {
  const teams = all.map((c) => c.state.room!.seats[c.state.room!.you]!.team), friend = teams.indexOf(teams[0]!, 1);
  const marks: MarkMessage[] = [{ t: 'teamPing', at, text: '<b>hei</b>' }, { t: 'teamDraw', points: line(5) }];
  for (const m of marks) all[0]!.mark(m);
  await until(() => got[friend]!.length === 2);
  expect(got[friend]).toEqual(marks.map((m) => ({ ...m, seat: all[0]!.state.game!.seat, name: 'A', color: expect.any(Number) as number })));
  all[friend]!.say('loppu'); // järjestyksen takia viholliset olisivat saaneet merkit ennen tätä
  await until(() => all.every((c) => c.state.chat.length === 1));
  got.forEach((list, i) => { if (i !== friend) expect(list).toEqual([]); });
}

describe('merkit verkon yli', () => {
  it('palvelimen huoneessa vain liittolainen saa ne', async () => {
    const hub = new Hub({ createMatch, modes: ['duel', 'teams'] });
    hubs.push(hub);
    const connect = (): SocketLike => {
      const s: SocketLike = { readyState: 1, binaryType: '', onmessage: null, onclose: null, send: (d) => link.message(d), close: () => link.closed() };
      const early: (string | Uint8Array)[] = [];
      const give = (d: string | Uint8Array): void => s.onmessage?.({ data: typeof d === 'string' ? d : d.slice().buffer as ArrayBuffer });
      const link = hub.connect({ send: (d) => { if (s.onmessage) give(d); else early.push(d); }, close: () => {}, buffered: 0 });
      queueMicrotask(() => early.forEach(give));
      return s;
    };
    await checkDelivery(await four(() => new LobbyClient({ store: memory(), connect })));
  }, 20_000);

  it('Supabase-huoneessa vain liittolainen saa ne', async () => {
    const topics = new Map<string, Set<{ on: Map<string, (p: Record<string, unknown>) => void> }>>();
    const channels: ChannelFactory = (name): BroadcastChannelLike => {
      const me = { on: new Map<string, (p: Record<string, unknown>) => void>() };
      const set = topics.get(name) ?? topics.set(name, new Set()).get(name)!;
      return {
        onBroadcast: (e, cb) => void me.on.set(e, cb),
        subscribe: (cb) => queueMicrotask(() => { set.add(me); cb('SUBSCRIBED'); }),
        send: (e, p) => { const copy = JSON.parse(JSON.stringify(p)) as Record<string, unknown>; for (const o of set) if (o !== me) queueMicrotask(() => o.on.get(e)?.(copy)); },
        close: () => void set.delete(me),
      };
    };
    await checkDelivery(await four(() => { const store = memory(); return new LobbyClient({ store, connect: createSupabaseTransport({ channels, store, flushMs: 5 }) }); }));
  }, 20_000);
});

describe('§-eleet', () => {
  it('näppäin tunnistetaan suomalaisesta ja amerikkalaisesta asettelusta, muttei numerorivistä', () => {
    for (const e of [{ key: '§', code: 'Backquote' }, { key: '½', code: 'Backquote' }, { key: '`', code: 'Backquote' }, { key: '§', code: 'IntlBackslash' }]) expect(isMarkKey(e)).toBe(true);
    for (const e of [{ key: '§', code: 'Digit3' }, { key: '1', code: 'Digit1' }, { key: '<', code: 'IntlBackslash' }]) expect(isMarkKey(e)).toBe(false);
  });
  it('kaksi nopeaa painallusta pingaa kerran, hidas tai toistuva ei', () => {
    const g = new MarkGesture(), tap = (t: number): boolean => { const p = g.keyDown(t); g.keyUp(); return p; };
    expect([tap(0), tap(200), tap(400), tap(1000), tap(1200)]).toEqual([false, true, false, false, true]);
    g.keyDown(5000);
    expect([5030, 5060, 5090].map((t) => g.keyDown(t, true))).toEqual([false, false, false]);
  });
  it('ilman §:ää hiiri kuuluu pelille', () => {
    const g = new MarkGesture();
    expect(g.mouseDown(5, 5)).toBe(false);
    expect(g.mouseMove(50, 5)).toBe(false);
    expect(g.mouseUp()).toBeNull();
    g.keyDown(0); g.keyUp();
    expect(g.mouseDown(5, 5)).toBe(false);
  });
  it('pohjassa vetäminen on viiva painalluskohdasta alkaen', () => {
    const g = new MarkGesture();
    g.keyDown(0);
    expect(g.mouseDown(100, 100)).toBe(true);
    expect(g.mouseMove(102, 101)).toBe(false);
    expect(g.mouseMove(110, 100)).toEqual({ x: 100, y: 100 });
    expect(g.mouseMove(120, 100)).toBe(true);
    expect(g.mouseUp()).toBe('stroke');
    g.keyUp();
    expect(g.keyDown(200)).toBe(false); // piirtämisen jälkeinen painallus ei ole toinen napautus
  });
  it('§:n nosto tai keskeytys päättää viivan, mutta hiiren nappi ei siirry pelille', () => {
    const g = new MarkGesture();
    g.keyDown(0); g.mouseDown(0, 0); g.mouseMove(50, 0);
    expect(g.keyUp()).toBe(true);
    expect(g.pressed).toBe(true);
    expect(g.mouseMove(80, 0)).toBe(false);
    expect(g.mouseUp()).toBe('click');
    expect(g.mouseDown(0, 0)).toBe(false);
  });
  it('§ pohjassa klikkaaminen ei tee mitään, ei kahdestikaan', () => {
    const g = new MarkGesture();
    g.keyDown(0);
    for (let i = 0; i < 2; i++) { expect(g.mouseDown(10, 10)).toBe(true); expect(g.mouseUp()).toBe('click'); }
  });
  it('kohdistuksen menetys nollaa kaiken', () => {
    const g = new MarkGesture();
    g.keyDown(0); g.mouseDown(0, 0); g.mouseMove(50, 0);
    expect(g.reset()).toBe(true);
    expect([g.held, g.pressed]).toEqual([false, false]);
    expect(g.keyDown(100)).toBe(false);
  });
});

describe('näkyvät merkit', () => {
  it('kumi poistaa omat ja liittolaisen viivat mutta ei pingejä', () => {
    const s = new MarkStore();
    s.ping(at, 'apua', 'A', 0, 0); s.stroke(line(2), 0, 0); s.stroke(line(3), 1, 0);
    const v = s.version;
    s.clearStrokes();
    expect([s.strokes.length, s.pings.length, s.version]).toEqual([0, 1, v + 1]);
    s.clearStrokes();
    expect(s.version).toBe(v + 1); // tyhjää ei piirretä uudestaan
  });
  it('pingi, tekstipingi ja viiva vanhenevat omaan tahtiinsa', () => {
    const s = new MarkStore();
    s.ping(at, '', 'A', 0, 0); s.ping(at, 'apua', 'A', 0, 0); s.stroke(line(2), 1, 0);
    s.prune(PING_MS - 1); expect([s.pings.length, s.strokes.length]).toEqual([2, 1]);
    s.prune(PING_MS); expect(s.pings.map((p) => p.text)).toEqual(['apua']);
    s.prune(TEXT_PING_MS); expect(s.pings).toEqual([]);
    expect([strokeAlpha(s.strokes[0]!, 0), strokeAlpha(s.strokes[0]!, STROKE_MS - 5000), strokeAlpha(s.strokes[0]!, STROKE_MS)]).toEqual([1, 0.5, 0]);
    const v = s.version;
    s.prune(STROKE_MS); expect(s.strokes).toEqual([]);
    expect(s.version).toBeGreaterThan(v);
  });
  it('merkkien määrä on rajattu', () => {
    const s = new MarkStore();
    for (let i = 0; i < 2000; i++) { s.ping(at, '', 'A', 0, 0); s.stroke(line(2), 0, 0); }
    expect(s.pings.length).toBeLessThanOrEqual(12);
    expect(s.strokes.length).toBeLessThanOrEqual(600);
  });
  it('reunanuoli osoittaa ruudun ulkopuolelle', () => {
    expect(edgePoint({ x: 500, y: 300 }, 1000, 600)).toBeNull();
    expect(edgePoint({ x: 5000, y: 300 }, 1000, 600, 50)).toEqual({ x: 950, y: 300, angle: 0 });
    const up = edgePoint({ x: 500, y: -900 }, 1000, 600, 50)!;
    expect([up.x, up.y, up.angle]).toEqual([500, 50, -Math.PI / 2]);
  });
});
