// Supabase Realtime Broadcast -kuljetuskerroksen testit ilman verkkoyhteyttä.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { LobbyClient, type TokenStore } from '../src/net/client';
import {
  createSupabaseTransport, fromBase64, toBase64,
  type BroadcastChannelLike, type ChannelFactory,
} from '../src/net/supabase';

function memoryStore(): TokenStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** Yksi lähetys väylällä: kanava, tapahtuma, sisältö ja montako kuuntelijaa sen sai. */
interface Sent { topic: string; event: string; payload: Record<string, unknown>; delivered: number }

/** In-memory broadcast -väylä, joka jäljittelee Supabase Realtime -kanavia (self: false). */
function createMockBus(log: Sent[] = []): ChannelFactory {
  type Peer = { listeners: Map<string, ((p: Record<string, unknown>) => void)[]>; open: boolean };
  const topics = new Map<string, Set<Peer>>();
  return (name: string): BroadcastChannelLike => {
    const peer: Peer = { listeners: new Map(), open: false };
    return {
      onBroadcast(event, cb) {
        const list = peer.listeners.get(event) ?? [];
        list.push(cb);
        peer.listeners.set(event, list);
      },
      subscribe(cb) {
        queueMicrotask(() => {
          peer.open = true;
          let set = topics.get(name);
          if (!set) { set = new Set(); topics.set(name, set); }
          set.add(peer);
          cb('SUBSCRIBED');
        });
      },
      send(event, payload) {
        if (!peer.open) return;
        const copy = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
        const set = topics.get(name);
        let delivered = 0;
        for (const other of [...(set ?? [])]) {
          if (other === peer || !other.open) continue;
          delivered++; // Supabase laskee viestin jokaiselle kuuntelijalle, kuuntelipa tämä tapahtumaa tai ei
          const handlers = other.listeners.get(event);
          if (handlers) queueMicrotask(() => { if (other.open) for (const fn of handlers) fn(copy); });
        }
        log.push({ topic: name, event, payload: copy, delivered });
      },
      close() {
        peer.open = false;
        topics.get(name)?.delete(peer);
      },
    };
  };
}

async function waitFor(cond: () => boolean, ms = 5000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error('Aikakatkaisu odottaessa tilaa');
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe('Supabase Realtime -moninpeli', () => {
  it('base64-koodaus säilyttää suuretkin tavutaulukot täsmälleen samoina', () => {
    const data = new Uint8Array(75_000);
    for (let i = 0; i < data.length; i++) data[i] = (i * 31 + 7) & 255;
    expect(fromBase64(toBase64(data))).toEqual(data);
  });

  it('luoja ja vieras pelaavat ottelun läpi, viestit ja luovutus toimivat', async () => {
    const channels = createMockBus();
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 10 }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 10 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    expect(code).toMatch(/^[A-Z]{5}$/);

    guest.join(code, 'Eero', 'noble');
    await waitFor(() => guest.state.room?.seats.filter((s) => s.kind === 'human').length === 2);

    guest.say('Terve!');
    await waitFor(() => host.state.chat.some((c) => c.text === 'Terve!' && c.name === 'Eero'));

    host.setSeed('supabase-testi');
    host.setSpeed(2);
    await waitFor(() => guest.state.room?.speed === 2);

    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest.state.game !== null);

    // Peli etenee ja kumpikin saa päivityksiä.
    const startTick = guest.state.game!.view().tick;
    await waitFor(() => { guest.state.game!.step(); return guest.state.game!.view().tick > startTick; });

    // Vieras luovuttaa -> kumpikin saa lopputuloksen ja totuuden paljastuksen.
    guest.resign();
    await waitFor(() => host.state.end !== null && guest.state.end !== null);
    expect(host.state.end!.result).toBe('won');
    expect(guest.state.end!.result).toBe('lost');
    expect(host.state.game!.reveal()).not.toBeNull();
    expect(guest.state.game!.reveal()).not.toBeNull();

    host.leave();
    guest.leave();
  });

  it('vieras voi palata huoneeseen ja otteluun yhteyden sulkemisen jälkeen', async () => {
    const channels = createMockBus();
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 10 }) });
    const guest1 = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 10 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;

    guest1.join(code, 'Eero', 'noble');
    await waitFor(() => guest1.state.room?.code === code);
    guest1.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest1.state.game !== null);

    // Vieras sulkee välilehden ja avaa uuden saman sessionStoragen kanssa.
    guest1.close();
    await waitFor(() => host.state.status?.waiting.length === 1);

    const guest2 = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 10 }) });
    expect(guest2.resume()).toBe(true);
    await waitFor(() => guest2.state.connection === 'online' && guest2.state.game !== null);
    await waitFor(() => host.state.status?.waiting.length === 0);

    host.leave();
    guest2.leave();
  });

  it('olematon huonekoodi antaa selkeän virheen', async () => {
    const channels = createMockBus();
    const store = memoryStore();
    const guest = new LobbyClient({
      store,
      connect: createSupabaseTransport({ channels, store, openRetryMs: 40, noRoomTimeoutMs: 120 }),
    });

    guest.join('XXXXX', 'Eero', 'noble');
    await waitFor(() => guest.state.error !== null);
    expect(guest.state.error).toMatch(/Tällä koodilla ei löydy huonetta/);
  });

  it('kun luoja sulkee huoneen, vieras saa ilmoituksen heti', async () => {
    const channels = createMockBus();
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    guest.join(host.state.room!.code, 'Eero', 'noble');
    await waitFor(() => guest.state.room !== null);

    host.leave();
    await waitFor(() => guest.state.room === null && guest.state.error !== null);
    expect(guest.state.error).toMatch(/luoja sulki huoneen/);
  });

  it('isännän viestit kulkevat vieraan omalla kanavalla eivätkä monistu muille vieraille', async () => {
    const log: Sent[] = [];
    const channels = createMockBus(log);
    const hostStore = memoryStore(), aStore = memoryStore(), bStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 10 }) });
    const a = new LobbyClient({ store: aStore, connect: createSupabaseTransport({ channels, store: aStore, flushMs: 10 }) });
    const b = new LobbyClient({ store: bStore, connect: createSupabaseTransport({ channels, store: bStore, flushMs: 10 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    host.setMode('teams');
    await waitFor(() => host.state.room?.mode === 'teams');

    a.join(code, 'Eero', 'noble');
    await waitFor(() => a.state.room !== null);
    b.join(code, 'Iida', 'noble');
    await waitFor(() => [host, a, b].every((c) => c.state.room?.seats.filter((s) => s.kind === 'human').length === 3));

    a.say('Moi kaikki');
    await waitFor(() => b.state.chat.some((c) => c.text === 'Moi kaikki') && host.state.chat.some((c) => c.text === 'Moi kaikki'));

    const room = `peli-room2-${code}`;
    const fromHost = log.filter((s) => s.event === 's2c');
    expect(fromHost.length).toBeGreaterThan(0);
    for (const s of fromHost) {
      expect(s.topic.startsWith(`${room}-`)).toBe(true);
      expect(s.delivered).toBeLessThanOrEqual(1);
    }
    // Huonekanavalla kulkevat vain ilmoittautumiset.
    for (const s of log.filter((x) => x.topic === room)) expect(s.payload.kind).toBe('open');

    host.leave();
    a.leave();
    b.leave();
  });

  it('isäntä kokoaa vieraan kehykset harvempiin viesteihin', async () => {
    const log: Sent[] = [];
    const channels = createMockBus(log);
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 100 }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 100 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    guest.join(host.state.room!.code, 'Eero', 'noble');
    await waitFor(() => guest.state.room?.seats.filter((s) => s.kind === 'human').length === 2);
    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => guest.state.game !== null);

    const from = log.length;
    await new Promise((r) => setTimeout(r, 1000));
    const sent = log.slice(from).filter((s) => s.event === 's2c');
    const frames = sent.reduce((n, s) => n + (Array.isArray(s.payload.items) ? s.payload.items.length : 1), 0);
    expect(frames).toBeGreaterThanOrEqual(15); // 20 askelta sekunnissa
    expect(sent.length).toBeLessThanOrEqual(Math.ceil(frames / 1.5));

    // Kaikki askeleet tulevat silti perille järjestyksessä.
    const game = guest.state.game!;
    const ticks: number[] = [];
    while (game.buffered > 0) { game.step(); ticks.push(game.view().tick); }
    expect(ticks.length).toBeGreaterThan(10);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i]).toBe(ticks[i - 1] + 1);

    host.leave();
    guest.leave();
  });
});
