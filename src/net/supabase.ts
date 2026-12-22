// Verkkopeli Supabase Realtime Broadcastin yli: huoneen luojan selain ajaa Hub + Runner -palvelinta.
//
// Supabase laskee jokaisen broadcast-viestin lähettäjälle ja jokaiselle kanavan kuuntelijalle. Siksi:
// - Huonekanavalla (peli-room2-KOODI) kulkee vain vieraan avausviesti. Varsinainen liikenne kulkee
//   vieraan omalla kanavalla (peli-room2-KOODI-vierastunnus), jolla on vain isäntä ja tämä vieras.
// - Isäntä kerää vieraalle menevät kehykset hetken ajan ja lähettää ne yhtenä viestinä.
import { createClient } from '@supabase/supabase-js';
import { Hub, type Conn, type HubOptions } from '../server/hub';
import type { SocketFactory, SocketLike, TokenStore } from './client';
import { createHostSocket, defaultHubOptions, type HostBackend, type HostSocket } from './host-socket';
import { createSaveJournal, type HostSave } from './host-save';
import { SUPABASE_FIRST } from './relay-codes';
import { CLOSE, HOST_RETURN_MS, PROTOCOL_VERSION, type ClientMessage } from './protocol';

const CHANNEL_PREFIX = 'peli-room2-'; // vaihdettiin, kun liikenne siirtyi vieraskohtaisille kanaville
export const ROOM_KEY = 'peli.sb.huone';
export const HEARD_KEY = 'peli.sb.kuultu'; // Date.now(), kun vieras viimeksi kuuli huoneen luojasta
const HEARD_EVERY_MS = 5_000;  // kuulemisen aika kirjataan enintään näin usein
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
  /** Huoneen luojan yhteys, jos se ajetaan muualla (Web Worker, host-link.ts). Oletus: tässä säikeessä. */
  host?: () => SocketLike;
  /** Ottelu tallennetaan, jotta luoja voi palata (host-save.ts). */
  save?: HostSave;
  /** Luojalle: kutsutaan, kun sivun sulkeutuessa vieraille lähtevä tieto muuttuu (sendWill). */
  will?: (w: HostWill) => void;
}

/** Mitä luojan sivu kertoo vieraille sulkeutuessaan: vieraiden kanavat ja jäävätkö he odottamaan luojan paluuta. */
export interface HostWill { topics: string[]; keep: boolean }

/** Yksi kehys koottua viestiä varten: t = teksti, b = base64-koodatut tavut. */
interface Item { k: 't' | 'b'; d: string }

const randomHex = (n: number): string =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

export const defaultStore = (): TokenStore | null => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };

const roomTopic = (code: string): string => `${CHANNEL_PREFIX}${code}`;
const peerTopic = (code: string, peerId: string): string => `${CHANNEL_PREFIX}${code}-${peerId}`;

/** Luojan viimeinen viesti vieraalle. keep = ottelu on tallessa: vieraat odottavat luojan paluuta. Muuten huone loppui. */
const farewell = (keep: boolean): Record<string, unknown> => (keep ? { kind: 'close', code: CLOSE.hostAway } : { kind: 'close', code: 1000, gone: true });

/**
 * Sulkeutuvan sivun viesti vieraille Supabasen REST-rajapinnan kautta. Workerin websocketin viesti ei lähde luotettavasti,
 * kun sivu sulkeutuu tai latautuu uudestaan, mutta pääsäikeen keepalive-pyyntö lähtee loppuun asti sivun sulkeuduttuakin
 * (selaimessa mitattuna vieras sai sen 0,1–0,2 s:ssa). Kaikki vieraat saavat tiedon yhdellä pyynnöllä.
 */
export function willRequest(url: string, key: string, will: HostWill): { url: string; init: RequestInit } {
  const payload = farewell(will.keep);
  return {
    url: `${url.replace(/\/+$/, '')}/realtime/v1/api/broadcast`,
    init: {
      method: 'POST',
      keepalive: true,
      headers: { apikey: key, 'Content-Type': 'application/json' }, // julkinen avain riittää julkiselle kanavalle
      body: JSON.stringify({ messages: will.topics.map((topic) => ({ topic, event: 's2c', payload, private: false })) }),
    },
  };
}

/** Lähettää willRequestin. Epäonnistuminen ei haittaa: vieras huomaa luojan poissaolon silloinkin hiljaisuudesta. */
export function sendWill(url: string, key: string, will: HostWill, send: typeof fetch = globalThis.fetch): void {
  if (will.topics.length === 0 || typeof send !== 'function') return;
  const r = willRequest(url, key, will);
  try { void send(r.url, r.init).catch(() => {}); } catch { /* sivu sulkeutuu jo */ }
}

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
      return o.host?.() ?? createSupabaseHost(o);
    }
    return createGuestSocket(first, o, store);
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

/** Huoneen luojan yhteys: ajaa huoneen ja välittää sen muille Supabasen kanavilla. */
export function createSupabaseHost(o: SupabaseTransportOptions): HostSocket {
  const pingMs = o.pingMs ?? PING_MS;
  const flushMs = o.flushMs ?? FLUSH_MS;
  const subTimeoutMs = o.subscribeTimeoutMs ?? SUBSCRIBE_TIMEOUT_MS;

  const save = o.save, journal = save ? createSaveJournal(save.db, save.id, { server: 'supabase', key: () => '' }) : null;
  const hub = new Hub(defaultHubOptions({ codeFirst: SUPABASE_FIRST, ...(journal ? { journal } : {}), ...o.hub }));
  // Palaava luoja kuuntelee saman koodin kanavaa. Vieraat yrittävät sillä välin uudestaan, ja ottelu toistetaan kirjauksesta.
  const prepare = save?.restore && journal ? journal.load().then((saved) => {
    if (!saved || saved.meta.server !== 'supabase') throw new Error('Tallennettua ottelua ei löytynyt.');
    void hub.restore(saved);
    if (hub.roomCount === 0) throw new Error('Tallennettua ottelua ei voitu rakentaa.');
  }).catch((e: unknown) => { void save.db.remove(save.id).catch(() => {}); throw e; }) : undefined;
  const peers = new Map<string, RemotePeer>();
  let roomCode = '';
  let channel: BroadcastChannelLike | null = null; // huonekanava, jolla vieraat ilmoittautuvat
  let subscribed = false;
  let closed = false;
  let subTimer: ReturnType<typeof setTimeout> | null = null;
  let chunkSeq = 1;
  let willKeep: boolean | null = null, willDirty = true; // viimeksi kerrottu sendWill-tieto

  /** Kertoo o.willille vieraiden kanavat ja ottelun tallessa olon, kun jompikumpi muuttuu. Halpa: kutsutaan joka lähetyksellä. */
  const noteWill = (): void => {
    if (!o.will || closed) return;
    const keep = hub.resumable;
    if (!willDirty && keep === willKeep) return;
    willDirty = false;
    willKeep = keep;
    const topics = [...peers].filter(([, p]) => p.ready && !p.closed).map(([id]) => peerTopic(roomCode, id));
    o.will({ topics, keep });
  };

  /** Lähettää vieraalle kootut kehykset järjestyksessä: pienet yhtenä viestinä, suuret paloina. */
  const flushPeer = (peer: RemotePeer): void => {
    if (peer.flushTimer) { clearTimeout(peer.flushTimer); peer.flushTimer = null; }
    if (peer.closed || !peer.ready || peer.batch.length === 0) return;
    noteWill();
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
    willDirty = true;
    noteWill();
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
        willDirty = true;
        if (peer.subTimer) { clearTimeout(peer.subTimer); peer.subTimer = null; }
        flushPeer(peer);
        noteWill();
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

  /** keep = ottelu on tallessa: vieraat odottavat luojan paluuta (kuten unload). */
  const closeAllPeers = (keep = false): void => {
    for (const [peerId, peer] of [...peers]) {
      clearInterval(peer.beat);
      if (peer.subTimer) clearTimeout(peer.subTimer);
      flushPeer(peer);
      if (peer.ready) peer.channel.send('s2c', farewell(keep));
      peer.closed = true;
      peer.batch = [];
      peer.channel.close();
      peers.delete(peerId);
    }
  };

  const backend: HostBackend = {
    open(code, ready, fail) {
      roomCode = code;
      const ch = o.channels(roomTopic(code));
      channel = ch;
      ch.onBroadcast('c2s', handleRoom);
      subTimer = setTimeout(() => { if (!subscribed) fail(); }, subTimeoutMs);
      ch.subscribe((status) => {
        if (closed || channel !== ch) return;
        if (status === 'SUBSCRIBED') {
          subscribed = true;
          if (subTimer) { clearTimeout(subTimer); subTimer = null; }
          ready();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') fail();
      });
    },
    close(keep) {
      closeAllPeers(keep);
      closed = true;
      if (subTimer) { clearTimeout(subTimer); subTimer = null; }
      if (channel) { const ch = channel; channel = null; ch.close(); }
    },
    unload(keep) {
      for (const peer of peers.values()) {
        if (!peer.ready || peer.closed) continue;
        flushPeer(peer);
        // Ottelu on tallessa: vieraat odottavat luojan paluuta. Muuten huone loppuu heti.
        peer.channel.send('s2c', farewell(keep));
      }
    },
  };
  return createHostSocket(hub, backend, pingMs, prepare);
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

  let heardSaved = 0;
  const heard = (): void => {
    const now = Date.now();
    if (now - heardSaved < HEARD_EVERY_MS) return;
    heardSaved = now;
    try { store?.setItem(HEARD_KEY, String(now)); } catch { /* yksityinen ikkuna */ }
  };
  /** Onko luojasta kuultu niin äskettäin, että hän voi vielä palata. Palvelinta ei ole, joten muuta tietoa huoneesta ei saa. */
  const hostMayReturn = (): boolean => {
    let at = 0;
    try { at = Number(store?.getItem(HEARD_KEY) ?? 0); } catch { /* yksityinen ikkuna */ }
    return Date.now() - at < HOST_RETURN_MS;
  };

  const onHost = (payload: Record<string, unknown>): void => {
    if (closed) return;
    heard();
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
        // Paluu huoneeseen, joka ei vastaa: luoja voi olla poissa hetken ja palata, joten yritetään uudestaan. Luojaa odotetaan
        // HOST_RETURN_MS siitä, kun hänestä viimeksi kuultiin: sitä kauemmin hiljaa ollut huone on poissa (vieraan välilehti
        // oli kiinni tai laite nukkui, kun huone suljettiin), eikä sitä jäädä odottamaan.
        if (first.t === 'rejoin' && hostMayReturn()) shutdown(CLOSE.hostAway, false);
        else if (first.t === 'rejoin') failSynthetic('gone', 'Huonetta ei enää ole.');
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
