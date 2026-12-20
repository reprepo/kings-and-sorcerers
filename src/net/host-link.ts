// Pääsäikeen pää huoneen luojan palvelimelle, joka pyörii Web Workerissa (host-worker.ts).
import type { SocketLike } from './client';
import type { HostSocket } from './host-socket';
import { createRelayHost } from './relay';
import { createSupabaseChannels, createSupabaseHost } from './supabase';

/** Mitä kautta muut pelaajat tulevat huoneeseen. Kulkee workerille viestinä, joten vain pelkkää dataa. */
export type HostConfig = { kind: 'supabase'; url: string; key: string } | { kind: 'relay'; url: string };
export type HostIn = { t: 'start'; config: HostConfig } | { t: 'send'; raw: string } | { t: 'unload' } | { t: 'close' };
export type HostOut = { t: 'data'; data: string | ArrayBuffer } | { t: 'close'; code: number } | { t: 'done' };

export const createHost = (c: HostConfig): HostSocket =>
  (c.kind === 'relay' ? createRelayHost({ url: c.url }) : createSupabaseHost({ channels: createSupabaseChannels(c.url, c.key) }));

const CLOSING_MS = 2_000; // näin kauan suljettu worker saa lähettää viimeisiä viestejään

export interface WorkerLike {
  postMessage(m: HostIn): void;
  terminate(): void;
  onmessage: ((e: { data: HostOut }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}
const spawn = (): WorkerLike => new Worker(new URL('./host-worker.ts', import.meta.url), { type: 'module', name: 'isanta' }) as unknown as WorkerLike;

/** Luojan yhteys huoneeseen. Jos worker ei käynnisty, sama palvelin ajetaan tässä säikeessä. */
export function createHostLink(config: HostConfig, make: () => WorkerLike = spawn, local: (c: HostConfig) => HostSocket = createHost): SocketLike {
  let worker: WorkerLike | null = null, inner: HostSocket | null = null, alive = false, over = false;
  let readyState = 0;
  const unload = (): void => { if (inner) inner.unload(); else worker?.postMessage({ t: 'unload' }); };
  const stop = (): void => {
    over = true;
    readyState = 3;
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', unload);
  };
  const closed = (code: number): void => { if (over) return; stop(); worker?.terminate(); worker = null; socket.onclose?.({ code }); };
  /** Worker ei käynnistynyt: huonetta ei ole vielä olemassa, joten alusta voi aloittaa täällä. */
  const fallBack = (): void => {
    worker?.terminate();
    worker = null;
    inner = local(config);
    inner.onmessage = (e) => { readyState = 1; socket.onmessage?.(e); };
    inner.onclose = (e) => closed(e.code);
  };
  const socket: SocketLike = {
    get readyState() { return readyState; },
    binaryType: 'arraybuffer',
    onmessage: null,
    onclose: null,
    send(raw) { if (inner) inner.send(raw); else worker?.postMessage({ t: 'send', raw }); },
    close() {
      if (over) return;
      stop();
      inner?.close();
      const w = worker;
      if (!w) return;
      const timer = setTimeout(() => w.terminate(), CLOSING_MS);
      w.onmessage = ({ data }) => { if (data.t === 'done') { clearTimeout(timer); setTimeout(() => w.terminate(), 200); } };
      w.postMessage({ t: 'close' });
    },
  };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', unload);
  try {
    const w = make();
    worker = w;
    w.onmessage = ({ data: m }) => {
      if (over) return;
      alive = true;
      if (m.t === 'data') { readyState = 1; socket.onmessage?.({ data: m.data }); } else if (m.t === 'close') closed(m.code);
    };
    w.onerror = (e) => {
      console.error('Ottelun taustasäie:', e);
      if (over) return;
      if (alive) closed(1006); else fallBack();
    };
    w.postMessage({ t: 'start', config });
  } catch (e) {
    console.error(e);
    fallBack();
  }
  return socket;
}
