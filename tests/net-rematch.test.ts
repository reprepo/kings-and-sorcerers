// Uusintaottelu alkaa, kun viimeinen, joka ei halunnut sitä, lähtee huoneesta tai hänen paikkansa vapautuu.
import { afterEach, expect, it, vi } from 'vitest';
import type { ClientMessage, ServerMessage } from '../src/net/protocol';
import { Hub, type Conn } from '../src/server/hub';
import { createMatch } from '../src/sim/game';

afterEach(() => { vi.useRealTimers(); });

function player(hub: Hub) {
  const inbox: ServerMessage[] = [];
  const conn: Conn = { send: (d) => { if (typeof d === 'string') inbox.push(JSON.parse(d) as ServerMessage); }, close: () => {}, buffered: 0 };
  const link = hub.connect(conn);
  return {
    send: (m: ClientMessage) => link.message(JSON.stringify(m)),
    drop: () => link.closed(),
    code: () => ([...inbox].reverse().find((m) => m.t === 'room') as Extract<ServerMessage, { t: 'room' }>).room.code,
    starts: () => inbox.filter((m) => m.t === 'start').length,
  };
}

it.each(['lähtee', 'yhteys katkeaa'])('viimeinen epäröijä %s: uusinta alkaa muiden kesken', async (how) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  const hub = new Hub({ createMatch, modes: ['duel', 'teams', 'ffa'] });
  const a = player(hub), b = player(hub), c = player(hub);
  a.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
  a.send({ t: 'mode', mode: 'ffa' });
  for (const [p, name] of [[b, 'Eero'], [c, 'Kaisa']] as const) { p.send({ t: 'join', code: a.code(), name, faction: 'noble' }); p.send({ t: 'ready', ready: true }); }
  a.send({ t: 'begin' });
  expect(a.starts()).toBe(1);
  await vi.advanceTimersByTimeAsync(1000);
  b.send({ t: 'resign' });
  c.send({ t: 'resign' });
  await vi.advanceTimersByTimeAsync(1000);
  a.send({ t: 'ready', ready: true });
  b.send({ t: 'ready', ready: true });
  expect(a.starts()).toBe(1); // Kaisa ei ole vastannut
  if (how === 'lähtee') c.send({ t: 'leave' }); else c.drop();
  await vi.advanceTimersByTimeAsync(65_000);
  expect(a.starts()).toBe(2);
  expect(b.starts()).toBe(2);
  hub.dispose();
}, 60_000);
