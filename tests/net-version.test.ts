// Eri versiot eivät pääse samaan huoneeseen: selain vertaa palvelimen tai isännän versiota ennen kuin se lähettää mitään.
import { afterEach, describe, expect, it } from 'vitest';
import { netErrorText } from '../src/i18n';
import { LobbyClient, type SocketLike, type TokenStore } from '../src/net/client';
import { PROTOCOL_VERSION } from '../src/net/protocol';
import { createSupabaseTransport, type BroadcastChannelLike, type ChannelFactory } from '../src/net/supabase';
import { Hub } from '../src/server/hub';
import { createMatch } from '../src/sim/game';

const clients: LobbyClient[] = [], hubs: Hub[] = [];
afterEach(() => { for (const c of clients.splice(0)) c.leave(); for (const h of hubs.splice(0)) h.dispose(); });

async function until(cond: () => unknown): Promise<void> {
  for (const end = performance.now() + 8000; !cond();) {
    if (performance.now() > end) throw new Error('Ei tapahtunut ajoissa');
    await new Promise((ok) => setTimeout(ok, 5));
  }
}
const memory = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
const client = (o: ConstructorParameters<typeof LobbyClient>[0]): LobbyClient => { const c = new LobbyClient({ store: memory(), ...o }); clients.push(c); return c; };

describe('palvelimen huone', () => {
  const hub = (): Hub => { const h = new Hub({ createMatch, modes: ['duel'] }); hubs.push(h); return h; };
  /** Yhteys, jonka toisessa päässä oleva palvelin kertoo versiokseen version. */
  const connect = (h: Hub, version: number, sent: string[]) => (): SocketLike => {
    const s: SocketLike = { readyState: 1, binaryType: '', onmessage: null, onclose: null, send: (d) => { sent.push(d); link.message(d); }, close: () => link.closed() };
    const early: (string | Uint8Array)[] = [];
    const give = (d: string | Uint8Array): void => s.onmessage?.({ data: typeof d !== 'string' ? d.slice().buffer as ArrayBuffer : d.includes('"hello"') ? JSON.stringify({ t: 'hello', version }) : d });
    const link = h.connect({ send: (d) => { if (s.onmessage) give(d); else early.push(d); }, close: () => {}, buffered: 0 });
    queueMicrotask(() => early.forEach(give));
    return s;
  };
  it.each([PROTOCOL_VERSION - 1, PROTOCOL_VERSION + 1])('versio %i ei luo huonetta eikä liity siihen', async (version) => {
    const h = hub(), host = client({ connect: connect(h, PROTOCOL_VERSION, []) });
    host.create('Aino', 'brute');
    await until(() => host.state.room);
    const sent: string[] = [], other = client({ connect: connect(h, version, sent) });
    for (const enter of [() => other.join(host.state.room!.code, 'Eero', 'noble'), () => other.create('Eero', 'noble')]) {
      enter();
      await until(() => other.state.error);
      expect(other.state).toMatchObject({ connection: 'off', room: null, error: netErrorText('outdated') });
    }
    expect(sent).toEqual([]);
    expect(host.state.room!.seats.filter((s) => s.name === 'Eero')).toEqual([]);
  });
});

describe('Supabase-huone', () => {
  it.each([[PROTOCOL_VERSION, true], [PROTOCOL_VERSION - 1, false], [PROTOCOL_VERSION + 1, false]])('isännän versio %i: pääseekö vieras huoneeseen = %s', async (version, ok) => {
    const topics = new Map<string, Set<{ on: Map<string, (p: Record<string, unknown>) => void> }>>();
    const channels: ChannelFactory = (name): BroadcastChannelLike => {
      const me = { on: new Map<string, (p: Record<string, unknown>) => void>() }, set = topics.get(name) ?? topics.set(name, new Set()).get(name)!;
      return {
        onBroadcast: (e, cb) => void me.on.set(e, cb),
        subscribe: (cb) => queueMicrotask(() => { set.add(me); cb('SUBSCRIBED'); }),
        send: (e, p) => {
          const copy = JSON.parse(JSON.stringify(p).replaceAll(`\\"version\\":${PROTOCOL_VERSION}`, `\\"version\\":${version}`)) as Record<string, unknown>;
          for (const o of set) if (o !== me) queueMicrotask(() => o.on.get(e)?.(copy));
        },
        close: () => void set.delete(me),
      };
    };
    const make = (): LobbyClient => { const store = memory(); return client({ store, connect: createSupabaseTransport({ channels, store, flushMs: 5 }) }); };
    const host = make(), guest = make();
    host.create('Aino', 'brute');
    await until(() => host.state.room);
    guest.join(host.state.room!.code, 'Eero', 'noble');
    await until(() => guest.state.room ?? guest.state.error);
    if (ok) await until(() => host.state.room!.seats.some((s) => s.name === 'Eero'));
    else {
      expect(guest.state).toMatchObject({ room: null, error: netErrorText('outdated') });
      expect(host.state.room!.seats.some((s) => s.name === 'Eero')).toBe(false);
    }
  });
});
