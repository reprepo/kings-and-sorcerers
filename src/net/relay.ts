// Verkkopeli Cloudflare-välittäjän yli (relay/). Huoneen luojan selain ajaa huoneen, ja välittäjä vie viestit perille.
import { Hub, type Conn, type HubOptions } from '../server/hub';
import type { SocketFactory, SocketLike, TokenStore } from './client';
import { createHostSocket, defaultHubOptions, type HostBackend, type HostSocket } from './host-socket';
import { createSaveJournal, type HostSave } from './host-save';
import { RELAY_FIRST } from './relay-codes';
import { HOST_GRACE_MS, REC, RELAY_CLOSE, RELAY_PATH, packRecords, type WireRecord } from './relay-wire';
import { ROOM_KEY, defaultStore } from './supabase';

const PING_MS = 5_000;
const OPEN_TIMEOUT_MS = 6_000;
const SILENCE_MS = 16_000;
const RETRY_MS = [250, 500, 1_000, 2_000, 4_000];
const GIVE_UP_MS = HOST_GRACE_MS - 10_000; // välittäjä pitää huonetta tämän verran

/** Se osa WebSocketista, jota käytetään. */
export interface RelaySocket {
  binaryType: string;
  readonly bufferedAmount: number;
  onmessage: ((e: { data: string | ArrayBuffer }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(code?: number): void;
}
type Dial = (url: string) => RelaySocket;
const dialWebSocket: Dial = (url) => new WebSocket(url) as unknown as RelaySocket;

/** save = ottelu tallennetaan, jotta luoja voi palata (host-save.ts). */
export interface RelayOptions { url: string; hub?: Partial<HubOptions>; dial?: Dial; pingMs?: number; save?: HostSave }

const roomUrl = (base: string, code: string, query = ''): string => `${base.replace(/\/+$/, '').replace(/^http/, 'ws')}${RELAY_PATH}${code}${query}`;
const randomKey = (): string => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
const utf8 = new TextEncoder();

interface Peer { link: { message(raw: string): void; closed(): void }; beat: ReturnType<typeof setInterval>; silent: number }

/** Huoneen luojan yhteys: ajaa huoneen ja välittää sen muille. */
export function createRelayHost(o: RelayOptions): HostSocket {
  const pingMs = o.pingMs ?? PING_MS, dial = o.dial ?? dialWebSocket, save = o.save;
  let key = randomKey();
  const journal = save ? createSaveJournal(save.db, save.id, { server: 'cloudflare', key: () => key }) : null;
  const hub = new Hub(defaultHubOptions({ codeFirst: RELAY_FIRST, ...(journal ? { journal } : {}), ...o.hub }));
  // Palaava luoja saa saman koodin samalla avaimella. Vieraat odottavat sillä välin, ja ottelu toistetaan kirjauksesta.
  const prepare = save?.restore && journal ? journal.load().then((saved) => {
    if (!saved || saved.meta.server !== 'cloudflare') throw new Error('Tallennettua ottelua ei löytynyt.');
    key = saved.meta.key;
    void hub.restore(saved);
    if (hub.roomCount === 0) throw new Error('Tallennettua ottelua ei voitu rakentaa.');
  }).catch((e: unknown) => { void save.db.remove(save.id).catch(() => {}); throw e; }) : undefined;
  const peers = new Map<number, Peer>();
  let code = '', ws: RelaySocket | null = null, up = false, closed = false;
  let out: WireRecord[] = [];
  let ready: (() => void) | null = null, fail: () => void = () => {};
  let timer: ReturnType<typeof setTimeout> | null = null, beat: ReturnType<typeof setInterval> | null = null;
  let heardAt = 0, lostAt = 0, tries = 0;

  const flush = (): void => {
    const list = out;
    out = [];
    if (list.length > 0 && up && ws) ws.send(packRecords(list));
  };
  /** Saman askeleen viestit kaikille vieraille lähtevät yhdessä heti, kun askel on laskettu. */
  const queue = (to: number, kind: number, body: Uint8Array): void => {
    if (!up) return;
    if (out.length === 0) queueMicrotask(flush);
    out.push({ to, kind, body });
  };
  const forget = (id: number): Peer | undefined => {
    const p = peers.get(id);
    if (p) { clearInterval(p.beat); peers.delete(id); }
    return p;
  };
  const drop = (id: number, closeCode: number): void => {
    queue(id, REC.close, Uint8Array.of(closeCode >> 8, closeCode & 255));
    forget(id);
  };
  const join = (id: number): void => {
    const conn: Conn = {
      send: (data) => { if (peers.has(id)) queue(id, typeof data === 'string' ? REC.text : REC.bytes, typeof data === 'string' ? utf8.encode(data) : data); },
      close: (c) => drop(id, c),
      get buffered() { return ws?.bufferedAmount ?? 0; },
    };
    const peer: Peer = {
      link: { message: () => {}, closed: () => {} }, silent: 0,
      beat: setInterval(() => {
        if (++peer.silent > 3) { const { link } = peer; drop(id, 1001); link.closed(); } else conn.send('{"t":"ping"}');
      }, pingMs),
    };
    peers.set(id, peer);
    peer.link = hub.connect(conn);
  };
  const hear = (text: string): void => {
    if (text === 'ready') {
      up = true;
      tries = 0;
      if (timer) { clearTimeout(timer); timer = null; }
      ready?.();
      ready = null;
    } else if (text[0] === '+') join(Number(text.slice(1)));
    else if (text[0] === '-') forget(Number(text.slice(1)))?.link.closed();
    else {
      const at = text.indexOf(':'), p = at > 0 ? peers.get(Number(text.slice(0, at))) : undefined;
      if (p) { p.silent = 0; p.link.message(text.slice(at + 1)); }
    }
  };

  const hangUp = (): void => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (beat) { clearInterval(beat); beat = null; }
    const s = ws;
    ws = null;
    up = false;
    out = [];
    if (s) { s.onmessage = s.onclose = null; try { s.close(1000); } catch { /* ei ehtinyt aueta */ } }
  };
  /** Yhteys välittäjään katkesi. Vieraat liittyvät uudestaan, kun se palaa, ja ottelu odottaa heitä kuten muissakin katkoksissa. */
  const lost = (code_: number): void => {
    const was = up;
    hangUp();
    if (closed) return;
    if (was) lostAt = performance.now();
    for (const id of [...peers.keys()]) forget(id)?.link.closed();
    if (ready || code_ === RELAY_CLOSE.taken || performance.now() - lostAt > GIVE_UP_MS) { fail(); return; }
    timer = setTimeout(connect, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
  };
  const connect = (): void => {
    let s: RelaySocket;
    try { s = dial(roomUrl(o.url, code, `?host=${key}`)); } catch { lost(1006); return; }
    ws = s;
    s.binaryType = 'arraybuffer';
    heardAt = performance.now();
    s.onmessage = ({ data }) => { heardAt = performance.now(); if (typeof data === 'string') hear(data); };
    s.onclose = (e) => { if (ws === s) lost(e.code); };
    timer = setTimeout(() => { if (ws === s && !up) lost(1006); }, OPEN_TIMEOUT_MS);
    beat = setInterval(() => {
      if (performance.now() - heardAt > Math.max(SILENCE_MS, 3 * pingMs)) lost(1006); else if (up) s.send('ping');
    }, pingMs);
  };

  const backend: HostBackend = {
    open(c, onReady, onFail) { code = c; ready = onReady; fail = onFail; connect(); },
    close(keep) {
      if (closed) return;
      flush();
      if (up && !keep) ws?.send('bye'); // ilman sitä välittäjä pitää huonetta, ja vieraat odottavat luojaa
      closed = true;
      for (const id of [...peers.keys()]) forget(id);
      hangUp();
    },
    unload(keep) { if (up) { flush(); if (!keep) ws?.send('bye'); } },
  };
  return createHostSocket(hub, backend, pingMs, prepare);
}

/** Yhteys huoneeseen, jota ei enää ole. */
function goneSocket(): SocketLike {
  const s: SocketLike = { readyState: 0, binaryType: 'arraybuffer', onmessage: null, onclose: null, send() {}, close() {} };
  queueMicrotask(() => s.onmessage?.({ data: JSON.stringify({ t: 'error', code: 'gone', text: 'Huonetta ei enää ole.' }) }));
  return s;
}

/** Yhteydet LobbyClientille: luoja ajaa huoneen itse, vieras saa suoran WebSocketin välittäjään. */
export function createRelayTransport(o: RelayOptions & { store?: TokenStore | null; host?: () => SocketLike }): SocketFactory {
  const store = o.store === undefined ? defaultStore() : o.store, dial = o.dial ?? dialWebSocket;
  return (first) => {
    if (first.t === 'create') {
      try { store?.removeItem(ROOM_KEY); } catch { /* yksityinen ikkuna */ }
      return o.host?.() ?? createRelayHost(o);
    }
    const code = first.t === 'join' ? first.code.toUpperCase() : store?.getItem(ROOM_KEY) ?? '';
    if (first.t === 'join') try { store?.setItem(ROOM_KEY, code); } catch { /* yksityinen ikkuna */ }
    if (!code) return goneSocket(); // oma huone loppui sivun latautuessa
    return dial(roomUrl(o.url, encodeURIComponent(code), first.t === 'rejoin' ? '?again=1' : '')) as unknown as SocketLike;
  };
}
