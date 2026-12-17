// Verkkopeli Supabase Realtime Broadcastin yli: huoneen luojan selain ajaa Hub + Runner -palvelinta.
//
// Supabase laskee jokaisen broadcast-viestin lähettäjälle ja jokaiselle kanavan kuuntelijalle. Siksi:
// - Huonekanavalla (peli-room2-KOODI) kulkee vain vieraan avausviesti. Varsinainen liikenne kulkee
//   vieraan omalla kanavalla (peli-room2-KOODI-vierastunnus), jolla on vain isäntä ja tämä vieras.
// - Isäntä kerää vieraalle menevät kehykset hetken ajan ja lähettää ne yhtenä viestinä.
import { createClient } from '@supabase/supabase-js';
import { createAi } from '../ai/index';
import { createMatch } from '../sim/game';
import { Hub, type Conn, type HubOptions } from '../server/hub';
import type { SocketFactory, SocketLike, TokenStore } from './client';
import { PROTOCOL_VERSION, type ClientMessage } from './protocol';

const CHANNEL_PREFIX = 'peli-room2-'; // vaihdettiin, kun liikenne siirtyi vieraskohtaisille kanaville
const ROOM_KEY = 'peli.sb.huone';
const CHUNK_SIZE = 60_000;     // yhden viestin enimmäiskoko merkkeinä (Supabasen raja on 256 kt)
const FLUSH_MS = 100;          // isäntä kerää vieraan kehykset näin pitkältä ajalta yhteen viestiin
const PING_MS = 5_000;
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const OPEN_RETRY_MS = 1_200;
const NO_ROOM_TIMEOUT_MS = 4_000;
const MAX_PEERS = 16;          // yhtä aikaa avoimia vieraskanavia
const PEER_ID = /^[0-9a-f]{16}$/;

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
  flushMs?: number;
  noRoomTimeoutMs?: number;
  openRetryMs?: number;
  subscribeTimeoutMs?: number;
}

/** Yksi kehys koottua viestiä varten: t = teksti, b = base64-koodatut tavut. */
interface Item { k: 't' | 'b'; d: string }

const randomHex = (n: number): string =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

const defaultStore = (): TokenStore | null => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };

const roomTopic = (code: string): string => `${CHANNEL_PREFIX}${code}`;
const peerTopic = (code: string, peerId: string): string => `${CHANNEL_PREFIX}${code}-${peerId}`;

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
  channel: BroadcastChannelLike;
  ready: boolean;                 // vieraskanava on tilattu
  link: { message(raw: string): void; closed(): void };
  beat: ReturnType<typeof setInterval>;
  subTimer: ReturnType<typeof setTimeout> | null;
  flushTimer: ReturnType<typeof setTimeout> | null;
  batch: Item[];
  batchLen: number;               // koottujen kehysten koko merkkeinä
  silent: number;
  receivedAny: boolean;
  closed: boolean;
}

function createHostSocket(o: SupabaseTransportOptions): SocketLike {
  const pingMs = o.pingMs ?? PING_MS;
  const flushMs = o.flushMs ?? FLUSH_MS;
  const subTimeoutMs = o.subscribeTimeoutMs ?? SUBSCRIBE_TIMEOUT_MS;

  const hub = new Hub(defaultHubOptions(o.hub));
  const peers = new Map<string, RemotePeer>();
  let roomCode = '';
  let channel: BroadcastChannelLike | null = null; // huonekanava, jolla vieraat ilmoittautuvat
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

  /** Lähettää vieraalle kootut kehykset järjestyksessä: pienet yhtenä viestinä, suuret paloina. */
  const flushPeer = (peer: RemotePeer): void => {
    if (peer.flushTimer) { clearTimeout(peer.flushTimer); peer.flushTimer = null; }
    if (peer.closed || !peer.ready || peer.batch.length === 0) return;
    const items = peer.batch;
    peer.batch = [];
    peer.batchLen = 0;
    let group: Item[] = [];
    let groupLen = 0;
    const sendGroup = (): void => {
      if (group.length > 0) peer.channel.send('s2c', { kind: 'm', items: group });
      group = [];
      groupLen = 0;
    };
    for (const item of items) {
      if (item.d.length > CHUNK_SIZE) {
        sendGroup();
        const id = chunkSeq++;
        const n = Math.ceil(item.d.length / CHUNK_SIZE);
        for (let i = 0; i < n; i++) {
          peer.channel.send('s2c', { kind: 'c', id, i, n, data: item.d.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE) });
        }
        continue;
      }
      if (groupLen + item.d.length > CHUNK_SIZE) sendGroup();
      group.push(item);
      groupLen += item.d.length;
    }
    sendGroup();
  };

  const sendToPeer = (peer: RemotePeer, data: string | Uint8Array): void => {
    if (closed || peer.closed) return;
    const item: Item = typeof data === 'string' ? { k: 't', d: data } : { k: 'b', d: toBase64(data) };
    peer.batch.push(item);
    peer.batchLen += item.d.length;
    if (!peer.ready) return; // lähtee, kun kanava on tilattu
    if (peer.batchLen >= CHUNK_SIZE || flushMs <= 0) flushPeer(peer);
    else peer.flushTimer ??= setTimeout(() => { peer.flushTimer = null; flushPeer(peer); }, flushMs);
  };

  const dropPeer = (peerId: string, notifyHub: boolean, closeCode?: number): void => {
    const peer = peers.get(peerId);
    if (!peer || peer.closed) return;
    clearInterval(peer.beat);
    if (peer.subTimer) { clearTimeout(peer.subTimer); peer.subTimer = null; }
    flushPeer(peer); // esimerkiksi virheilmoitus ennen sulkemista
    if (closeCode !== undefined && peer.ready) peer.channel.send('s2c', { kind: 'close', code: closeCode });
    peer.closed = true;
    peer.batch = [];
    peer.channel.close();
    peers.delete(peerId);
    if (notifyHub) peer.link.closed();
  };

  /** Viesti vieraan omalla kanavalla. */
  const handlePeer = (peerId: string, peer: RemotePeer, payload: Record<string, unknown>): void => {
    if (closed || peer.closed) return;
    if (payload.kind === 't' && typeof payload.data === 'string') {
      peer.silent = 0;
      peer.receivedAny = true;
      peer.link.message(payload.data);
    } else if (payload.kind === 'close') {
      dropPeer(peerId, true);
    }
  };

  const openPeer = (peerId: string): void => {
    const ch = o.channels(peerTopic(roomCode, peerId));
    const peer: RemotePeer = {
      channel: ch,
      ready: false,
      link: { message: () => {}, closed: () => {} },
      beat: setInterval(() => {
        if (++peer.silent > 3) dropPeer(peerId, true, 1006);
        else sendToPeer(peer, '{"t":"ping"}');
      }, pingMs),
      subTimer: null,
      flushTimer: null,
      batch: [],
      batchLen: 0,
      silent: 0,
      receivedAny: false,
      closed: false,
    };
    peers.set(peerId, peer);
    ch.onBroadcast('c2s', (payload) => handlePeer(peerId, peer, payload));
    peer.subTimer = setTimeout(() => { if (!peer.ready) dropPeer(peerId, true); }, subTimeoutMs);
    ch.subscribe((status) => {
      if (closed || peer.closed) return;
      if (status === 'SUBSCRIBED') {
        peer.ready = true;
        if (peer.subTimer) { clearTimeout(peer.subTimer); peer.subTimer = null; }
        flushPeer(peer);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        dropPeer(peerId, true);
      }
    });
    const conn: Conn = {
      send: (data) => sendToPeer(peer, data),
      close: (code) => dropPeer(peerId, false, code),
      get buffered() { return peer.batchLen; },
    };
    peer.link = hub.connect(conn);
  };

  /** Viesti huonekanavalla: vain vieraan ilmoittautuminen. */
  const handleRoom = (payload: Record<string, unknown>): void => {
    if (closed || payload.kind !== 'open') return;
    const peerId = typeof payload.from === 'string' ? payload.from : '';
    if (!PEER_ID.test(peerId)) return;
    const existing = peers.get(peerId);
    if (existing) {
      // Vieras ei ole vielä vastannut: ehkä ensimmäinen tervehdys ei ehtinyt perille.
      if (!existing.receivedAny && existing.ready) sendToPeer(existing, JSON.stringify({ t: 'hello', version: PROTOCOL_VERSION }));
      return;
    }
    if (peers.size >= MAX_PEERS) return;
    openPeer(peerId);
  };

  const closeAllPeers = (): void => {
    for (const [peerId, peer] of [...peers]) {
      clearInterval(peer.beat);
      if (peer.subTimer) clearTimeout(peer.subTimer);
      flushPeer(peer);
      if (peer.ready) peer.channel.send('s2c', { kind: 'close', code: 1000, gone: true });
      peer.closed = true;
      peer.batch = [];
      peer.channel.close();
      peers.delete(peerId);
    }
  };

  const onUnload = (): void => {
    if (closed) return;
    for (const peer of peers.values()) {
      if (peer.ready && !peer.closed) peer.channel.send('s2c', { kind: 'close', code: 1000, gone: true });
    }
  };

  const shutdown = (code?: number): void => {
    if (closed) return;
    closeAllPeers();
    closed = true;
    readyState = 3;
    if (subTimer) { clearTimeout(subTimer); subTimer = null; }
    if (localBeat) { clearInterval(localBeat); localBeat = null; }
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onUnload);
    hub.dispose();
    if (channel) { channel.close(); channel = null; }
    pending = [];
    if (code !== undefined) socket.onclose?.({ code });
  };

  const openChannel = (code: string): void => {
    if (closed || channel) return;
    roomCode = code;
    const ch = o.channels(roomTopic(code));
    channel = ch;
    ch.onBroadcast('c2s', handleRoom);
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
  let subscribed = false;          // kumpikin kanava on tilattu
  let gotAny = false;
  let readyState = 0;
  let room: BroadcastChannelLike | null = null; // suljetaan, kun isäntä on vastannut
  let own: BroadcastChannelLike | null = null;
  let roomReady = false, ownReady = false;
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

  const closeRoom = (): void => {
    if (room) { const ch = room; room = null; ch.close(); }
  };

  const onUnload = (): void => {
    if (!closed && subscribed && own) own.send('c2s', { kind: 'close' });
  };

  const shutdown = (codeToEmit?: number, sendClose = true): void => {
    if (closed) return;
    closed = true;
    readyState = 3;
    clearTimers();
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onUnload);
    if (sendClose && subscribed && own) own.send('c2s', { kind: 'close' });
    closeRoom();
    if (own) { const ch = own; own = null; ch.close(); }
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

  const deliver = (item: unknown): void => {
    if (closed || !item || typeof item !== 'object') return;
    const { k, d } = item as { k?: unknown; d?: unknown };
    if (typeof d !== 'string') return;
    if (k === 't') socket.onmessage?.({ data: d });
    else if (k === 'b') socket.onmessage?.({ data: fromBase64(d).buffer });
  };

  const socket: SocketLike = {
    get readyState() { return readyState; },
    binaryType: 'arraybuffer',
    onmessage: null,
    onclose: null,
    send(raw) {
      if (closed || !subscribed || !own) return;
      own.send('c2s', { kind: 't', data: raw });
    },
    close() { shutdown(undefined, true); },
  };

  if (!code) {
    queueMicrotask(() => failSynthetic('gone', 'Huonetta ei enää ole.'));
    return socket;
  }

  const onHost = (payload: Record<string, unknown>): void => {
    if (closed) return;
    if (!gotAny) {
      gotAny = true;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (noRoomTimer) { clearTimeout(noRoomTimer); noRoomTimer = null; }
      closeRoom(); // isäntä vastasi: muiden vieraiden ilmoittautumisia ei tarvitse kuulla
    }

    const kind = payload.kind;
    if (kind === 'm' && Array.isArray(payload.items)) {
      for (const item of payload.items) deliver(item);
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
        deliver({ k: 'b', d: entry.parts.join('') });
      }
    } else if (kind === 'close') {
      if (payload.gone === true) failSynthetic('gone', 'Huoneen luoja sulki huoneen.');
      else shutdown(typeof payload.code === 'number' ? payload.code : 1000, false);
    }
  };

  const bothReady = (): void => {
    if (closed || subscribed || !roomReady || !ownReady || !room) return;
    subscribed = true;
    readyState = 1;
    if (subTimer) { clearTimeout(subTimer); subTimer = null; }
    if (typeof window !== 'undefined') window.addEventListener('pagehide', onUnload);
    const sendOpen = (): void => { room?.send('c2s', { from: peerId, kind: 'open' }); };
    sendOpen();
    retryTimer = setTimeout(() => { if (!closed && !gotAny) sendOpen(); }, openRetryMs);
    noRoomTimer = setTimeout(() => {
      if (!closed && !gotAny) {
        if (first.t === 'rejoin') failSynthetic('gone', 'Huonetta ei enää ole.');
        else failSynthetic('noRoom', 'Tällä koodilla ei löydy huonetta. Tarkista koodi.');
      }
    }, noRoomMs);
  };

  // Oma kanava tilataan ennen ilmoittautumista, jotta isännän ensimmäinen vastaus ei mene ohi.
  const ownCh = o.channels(peerTopic(code, peerId));
  own = ownCh;
  ownCh.onBroadcast('s2c', onHost);
  const roomCh = o.channels(roomTopic(code));
  room = roomCh;

  subTimer = setTimeout(() => { if (!subscribed) shutdown(1006, false); }, subTimeoutMs);
  ownCh.subscribe((status) => {
    if (closed || own !== ownCh) return;
    if (status === 'SUBSCRIBED') { ownReady = true; bothReady(); }
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') shutdown(1006, false);
  });
  roomCh.subscribe((status) => {
    if (closed || room !== roomCh) return; // suljettu tarkoituksella isännän vastattua
    if (status === 'SUBSCRIBED') { roomReady = true; bothReady(); }
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') shutdown(1006, false);
  });

  return socket;
}
