// Verkkopeli Supabase Realtime Broadcastin yli: huoneen luojan selain ajaa Hub + Runner -palvelinta.
import { createClient } from '@supabase/supabase-js';
import { createAi } from '../ai/index';
import { createMatch } from '../sim/game';
import { Hub, type Conn, type HubOptions } from '../server/hub';
import type { SocketFactory, SocketLike, TokenStore } from './client';
import { FRAME, PROTOCOL_VERSION, type ClientMessage } from './protocol';

const CHANNEL_PREFIX = 'peli-room-';
const ROOM_KEY = 'peli.sb.huone';
const CHUNK_SIZE = 60_000;
const MIN_DELTA_MS = 0;       // oletuksena kaikki askeleet välitetään, jotta RemoteGame interpoloi sulavasti
const PING_MS = 5_000;
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const OPEN_RETRY_MS = 1_200;
const NO_ROOM_TIMEOUT_MS = 4_000;

export interface BroadcastChannelLike {
  onBroadcast(event: string, cb: (payload: Record<string, unknown>) => void): void;
  subscribe(cb: (status: string) => void): void;
  send(event: string, payload: Record<string, unknown>): void;
  close(): void;
}
export type ChannelFactory = (name: string) => BroadcastChannelLike;

export interface SupabaseTransportOptions {
  channels: ChannelFactory;
  hub?: Partial<HubOptions>;
  store?: TokenStore | null;
  pingMs?: number;
  minDeltaMs?: number;
  noRoomTimeoutMs?: number;
  openRetryMs?: number;
  subscribeTimeoutMs?: number;
}

const randomHex = (n: number): string =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

const defaultStore = (): TokenStore | null => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(parts.join(''));
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Luo Supabase Realtime -kanavatehtaan annetulla projektin osoitteella ja julkisella avaimella. */
export function createSupabaseChannels(url: string, anonKey: string): ChannelFactory {
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 80 } },
  });
  return (name: string): BroadcastChannelLike => {
    const ch = client.channel(name, { config: { broadcast: { self: false, ack: false } } });
    return {
      onBroadcast(event, cb) {
        ch.on('broadcast', { event }, ({ payload }) => {
          if (payload && typeof payload === 'object') cb(payload as Record<string, unknown>);
        });
      },
      subscribe(cb) { ch.subscribe((status) => cb(status)); },
      send(event, payload) { void ch.send({ type: 'broadcast', event, payload }); },
      close() { void client.removeChannel(ch); },
    };
  };
}

/** Luo LobbyClientille sopivan SocketFactoryn Supabase Realtime -välityksellä. */
export function createSupabaseTransport(o: SupabaseTransportOptions): SocketFactory {
  const store = o.store === undefined ? defaultStore() : o.store;
  return (first: ClientMessage): SocketLike => {
    if (first.t === 'create') {
      try { store?.removeItem(ROOM_KEY); } catch { /* yksityinen ikkuna */ }
      return createHostSocket(o);
    }
    return createGuestSocket(first, o, store);
  };
}

function defaultHubOptions(override?: Partial<HubOptions>): HubOptions {
  return {
    createMatch,
    modes: ['duel', 'teams', 'ffa'],
    createAi: (game, level, seed) => {
      const ai = createAi({ seed, level });
      return { think: () => ai.step(game) };
    },
    ...override,
  };
}

// ---- Huoneen luoja (isäntäselain) ----

interface RemotePeer {
  link: { message(raw: string): void; closed(): void };
  beat: ReturnType<typeof setInterval>;
  silent: number;
  receivedAny: boolean;
  lastDeltaAt: number;
  closed: boolean;
}

function createHostSocket(o: SupabaseTransportOptions): SocketLike {
  const pingMs = o.pingMs ?? PING_MS;
  const minDeltaMs = o.minDeltaMs ?? MIN_DELTA_MS;
  const subTimeoutMs = o.subscribeTimeoutMs ?? SUBSCRIBE_TIMEOUT_MS;

  const hub = new Hub(defaultHubOptions(o.hub));
  const peers = new Map<string, RemotePeer>();
  let channel: BroadcastChannelLike | null = null;
  let subscribed = false;
  let closed = false;
  let readyState = 0;
  let pending: (string | Uint8Array)[] = [];
  let localLink: { message(raw: string): void; closed(): void } | null = null;
  let localBeat: ReturnType<typeof setInterval> | null = null;
  let subTimer: ReturnType<typeof setTimeout> | null = null;
  let chunkSeq = 1;

  const emitMessage = (data: string | Uint8Array): void => {
    if (closed || !socket.onmessage) return;
    if (typeof data === 'string') {
      socket.onmessage({ data });
    } else {
      const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
      socket.onmessage({ data: buf });
    }
  };

  const cleanupPeers = (broadcastClose: boolean): void => {
    if (broadcastClose && subscribed && channel) {
      channel.send('s2c', { to: '*', kind: 'close', code: 1000 });
    }
    for (const peer of peers.values()) {
      peer.closed = true;
      clearInterval(peer.beat);
    }
    peers.clear();
  };

  const onUnload = (): void => {
    if (!closed && subscribed && channel) {
      channel.send('s2c', { to: '*', kind: 'close', code: 1000 });
    }
  };

  const shutdown = (code?: number): void => {
    if (closed) return;
    closed = true;
    readyState = 3;
    if (subTimer) { clearTimeout(subTimer); subTimer = null; }
    if (localBeat) { clearInterval(localBeat); localBeat = null; }
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onUnload);
    cleanupPeers(true);
    hub.dispose();
    if (channel) { channel.close(); channel = null; }
    pending = [];
    if (code !== undefined) socket.onclose?.({ code });
  };

  const sendToPeer = (peerId: string, data: string | Uint8Array, peer: RemotePeer): void => {
    if (closed || peer.closed || !subscribed || !channel) return;
    if (typeof data === 'string') {
      channel.send('s2c', { to: peerId, kind: 't', data });
      return;
    }
    if (data[0] === FRAME.delta) peer.lastDeltaAt = performance.now();
    const b64 = toBase64(data);
    if (b64.length <= CHUNK_SIZE) {
      channel.send('s2c', { to: peerId, kind: 'b', data: b64 });
      return;
    }
    const id = chunkSeq++;
    const n = Math.ceil(b64.length / CHUNK_SIZE);
    for (let i = 0; i < n; i++) {
      channel.send('s2c', { to: peerId, kind: 'c', id, i, n, data: b64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE) });
    }
  };

  const dropPeer = (peerId: string, notifyHub: boolean, closeCode?: number): void => {
    const peer = peers.get(peerId);
    if (!peer || peer.closed) return;
    peer.closed = true;
    clearInterval(peer.beat);
    peers.delete(peerId);
    if (closeCode !== undefined && subscribed && channel) {
      channel.send('s2c', { to: peerId, kind: 'close', code: closeCode });
    }
    if (notifyHub) peer.link.closed();
  };

  const handleGuest = (payload: Record<string, unknown>): void => {
    if (closed) return;
    const peerId = typeof payload.from === 'string' ? payload.from : '';
    const kind = payload.kind;
    if (!peerId) return;

    if (kind === 'open') {
      const existing = peers.get(peerId);
      if (existing) {
        if (!existing.receivedAny) sendToPeer(peerId, JSON.stringify({ t: 'hello', version: PROTOCOL_VERSION }), existing);
        return;
      }
      const peer: RemotePeer = {
        link: { message: () => {}, closed: () => {} },
        beat: setInterval(() => {
          if (++peer.silent > 3) dropPeer(peerId, true, 1006);
          else sendToPeer(peerId, '{"t":"ping"}', peer);
        }, pingMs),
        silent: 0,
        receivedAny: false,
        lastDeltaAt: 0,
        closed: false,
      };
      const conn: Conn = {
        send: (data) => sendToPeer(peerId, data, peer),
        close: (code) => dropPeer(peerId, false, code),
        get buffered() { return performance.now() - peer.lastDeltaAt < minDeltaMs ? 1_000_000 : 0; },
      };
      peers.set(peerId, peer);
      peer.link = hub.connect(conn);
      return;
    }

    const peer = peers.get(peerId);
    if (!peer) return;

    if (kind === 't' && typeof payload.data === 'string') {
      peer.silent = 0;
      peer.receivedAny = true;
      peer.link.message(payload.data);
    } else if (kind === 'close') {
      dropPeer(peerId, true);
    }
  };

  const openChannel = (code: string): void => {
    if (closed || channel) return;
    const ch = o.channels(`${CHANNEL_PREFIX}${code}`);
    channel = ch;
    ch.onBroadcast('c2s', handleGuest);
    subTimer = setTimeout(() => { if (!subscribed) shutdown(1006); }, subTimeoutMs);
    ch.subscribe((status) => {
      if (closed || channel !== ch) return;
      if (status === 'SUBSCRIBED') {
        subscribed = true;
        if (subTimer) { clearTimeout(subTimer); subTimer = null; }
        if (typeof window !== 'undefined') window.addEventListener('pagehide', onUnload);
        localBeat = setInterval(() => emitMessage('{"t":"ping"}'), pingMs);
        const queued = pending;
        pending = [];
        for (const item of queued) emitMessage(item);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        shutdown(1006);
      }
    });
  };

  let created = false;
  const localConn: Conn = {
    send(data) {
      if (closed) return;
      if (!localLink) { queueMicrotask(() => localConn.send(data)); return; }
      // Ennen kanavan tilaamista vain hello/error lähtee heti, jotta LobbyClient lähettää create-viestin.
      if (!subscribed) {
        if (typeof data === 'string') {
          try {
            const parsed = JSON.parse(data) as { t?: string; room?: { code?: string } };
            if (parsed.t === 'hello' || parsed.t === 'error') { emitMessage(data); return; }
            if (parsed.t === 'room' && parsed.room?.code && !created) {
              created = true;
              pending.push(data);
              openChannel(parsed.room.code);
              return;
            }
          } catch { /* jatketaan */ }
        }
        pending.push(data);
        return;
      }
      emitMessage(data);
    },
    close(code) { shutdown(code); },
    get buffered() { return 0; },
  };

  const socket: SocketLike = {
    get readyState() { return readyState; },
    binaryType: 'arraybuffer',
    onmessage: null,
    onclose: null,
    send(raw) {
      if (closed || readyState !== 1) return;
      localLink?.message(raw);
    },
    close() { shutdown(); },
  };

  queueMicrotask(() => {
    if (closed) return;
    readyState = 1;
    localLink = hub.connect(localConn);
  });

  return socket;
}

// ---- Vieraspelaaja ----

function createGuestSocket(first: ClientMessage, o: SupabaseTransportOptions, store: TokenStore | null): SocketLike {
  const noRoomMs = o.noRoomTimeoutMs ?? NO_ROOM_TIMEOUT_MS;
  const openRetryMs = o.openRetryMs ?? OPEN_RETRY_MS;
  const subTimeoutMs = o.subscribeTimeoutMs ?? SUBSCRIBE_TIMEOUT_MS;

  const code = first.t === 'join'
    ? first.code.toUpperCase()
    : (store?.getItem(ROOM_KEY) ?? '');
  if (first.t === 'join' && code) {
    try { store?.setItem(ROOM_KEY, code); } catch { /* yksityinen ikkuna */ }
  }

  let closed = false;
  let subscribed = false;
  let gotAny = false;
  let readyState = 0;
  let channel: BroadcastChannelLike | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let noRoomTimer: ReturnType<typeof setTimeout> | null = null;
  let subTimer: ReturnType<typeof setTimeout> | null = null;
  const peerId = randomHex(8);
  const chunks = new Map<number, { parts: (string | undefined)[]; got: number }>();

  const clearTimers = (): void => {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (noRoomTimer) { clearTimeout(noRoomTimer); noRoomTimer = null; }
    if (subTimer) { clearTimeout(subTimer); subTimer = null; }
  };

  const onUnload = (): void => {
    if (!closed && subscribed && channel) {
      channel.send('c2s', { from: peerId, kind: 'close' });
    }
  };

  const shutdown = (codeToEmit?: number, sendClose = true): void => {
    if (closed) return;
    closed = true;
    readyState = 3;
    clearTimers();
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onUnload);
    if (sendClose && subscribed && channel) {
      channel.send('c2s', { from: peerId, kind: 'close' });
    }
    if (channel) { channel.close(); channel = null; }
    chunks.clear();
    if (codeToEmit !== undefined) socket.onclose?.({ code: codeToEmit });
  };

  const failSynthetic = (errCode: 'noRoom' | 'gone', text: string): void => {
    if (closed) return;
    if (errCode === 'gone') {
      try { store?.removeItem(ROOM_KEY); } catch { /* yksityinen ikkuna */ }
    }
    socket.onmessage?.({ data: JSON.stringify({ t: 'error', code: errCode, text }) });
    shutdown();
  };

  const socket: SocketLike = {
    get readyState() { return readyState; },
    binaryType: 'arraybuffer',
    onmessage: null,
    onclose: null,
    send(raw) {
      if (closed || !subscribed || !channel) return;
      channel.send('c2s', { from: peerId, kind: 't', data: raw });
    },
    close() { shutdown(undefined, true); },
  };

  if (!code) {
    queueMicrotask(() => failSynthetic('gone', 'Huonetta ei enää ole.'));
    return socket;
  }

  const ch = o.channels(`${CHANNEL_PREFIX}${code}`);
  channel = ch;

  ch.onBroadcast('s2c', (payload) => {
    if (closed) return;
    const to = payload.to;
    if (to !== peerId && to !== '*') return;

    if (!gotAny) {
      gotAny = true;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (noRoomTimer) { clearTimeout(noRoomTimer); noRoomTimer = null; }
    }

    const kind = payload.kind;
    if (kind === 't' && typeof payload.data === 'string') {
      socket.onmessage?.({ data: payload.data });
    } else if (kind === 'b' && typeof payload.data === 'string') {
      const bytes = fromBase64(payload.data);
      socket.onmessage?.({ data: bytes.buffer });
    } else if (kind === 'c' && typeof payload.id === 'number' && typeof payload.i === 'number' && typeof payload.n === 'number' && typeof payload.data === 'string') {
      const { id, i, n, data } = payload as { id: number; i: number; n: number; data: string };
      if (n <= 0 || i < 0 || i >= n) return;
      let entry = chunks.get(id);
      if (!entry) {
        if (chunks.size > 8) chunks.clear();
        entry = { parts: new Array<string | undefined>(n), got: 0 };
        chunks.set(id, entry);
      }
      if (entry.parts[i] === undefined) { entry.parts[i] = data; entry.got++; }
      if (entry.got === n) {
        chunks.delete(id);
        const bytes = fromBase64(entry.parts.join(''));
        socket.onmessage?.({ data: bytes.buffer });
      }
    } else if (kind === 'close') {
      const closeCode = typeof payload.code === 'number' ? payload.code : 1000;
      if (to === '*') {
        failSynthetic('gone', 'Huoneen luoja sulki huoneen.');
      } else {
        shutdown(closeCode, false);
      }
    }
  });

  subTimer = setTimeout(() => { if (!subscribed) shutdown(1006, false); }, subTimeoutMs);
  ch.subscribe((status) => {
    if (closed || channel !== ch) return;
    if (status === 'SUBSCRIBED') {
      subscribed = true;
      readyState = 1;
      if (subTimer) { clearTimeout(subTimer); subTimer = null; }
      if (typeof window !== 'undefined') window.addEventListener('pagehide', onUnload);
      ch.send('c2s', { from: peerId, kind: 'open' });
      retryTimer = setTimeout(() => {
        if (!closed && !gotAny && subscribed) ch.send('c2s', { from: peerId, kind: 'open' });
      }, openRetryMs);
      noRoomTimer = setTimeout(() => {
        if (!closed && !gotAny) {
          if (first.t === 'rejoin') failSynthetic('gone', 'Huonetta ei enää ole.');
          else failSynthetic('noRoom', 'Tällä koodilla ei löydy huonetta. Tarkista koodi.');
        }
      }, noRoomMs);
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      shutdown(1006, false);
    }
  });

  return socket;
}
