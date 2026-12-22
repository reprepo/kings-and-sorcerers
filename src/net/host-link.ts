// Pääsäikeen pää huoneen luojan palvelimelle, joka pyörii Web Workerissa (host-worker.ts).
import type { SocketLike } from './client';
import type { HostSocket } from './host-socket';
import { holdHostLock, idbSaveDb } from './host-save';
import { createRelayHost } from './relay';
import { createSupabaseChannels, createSupabaseHost, sendWill, type HostWill } from './supabase';

/**
 * Mitä kautta muut pelaajat tulevat huoneeseen. Kulkee workerille viestinä, joten vain pelkkää dataa.
 * save = ottelu tallennetaan selaimeen tällä tunnuksella, jotta luoja voi palata; restore = palataan siihen nyt.
 */
export type HostConfig = ({ kind: 'supabase'; url: string; key: string } | { kind: 'relay'; url: string }) & { save?: { id: string; restore: boolean } };
/** unload: final = sivu ei palaa (ei bfcachea): palvelin suljetaan, mutta kesken oleva ottelu jää talteen. */
export type HostIn = { t: 'start'; config: HostConfig } | { t: 'send'; raw: string } | { t: 'unload'; final?: boolean } | { t: 'flush' } | { t: 'close' };
/** will = mitä pääsäie kertoo vieraille, jos sivu sulkeutuu (supabase.ts sendWill). */
export type HostOut = { t: 'data'; data: string | ArrayBuffer } | { t: 'close'; code: number } | { t: 'done' } | { t: 'will'; will: HostWill };

/** will = Supabase-luoja kertoo tällä vieraiden kanavat sivun sulkeutumisen varalle. */
export const createHost = (c: HostConfig, will?: (w: HostWill) => void): HostSocket => {
  const save = c.save ? { ...c.save, db: idbSaveDb() } : undefined;
  return c.kind === 'relay'
    ? createRelayHost({ url: c.url, ...(save ? { save } : {}) })
    : createSupabaseHost({ channels: createSupabaseChannels(c.url, c.key), ...(save ? { save } : {}), ...(will ? { will } : {}) });
};

const CLOSING_MS = 2_000; // näin kauan suljettu worker saa lähettää viimeisiä viestejään

export interface WorkerLike {
  postMessage(m: HostIn): void;
  terminate(): void;
  onmessage: ((e: { data: HostOut }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}
const spawn = (): WorkerLike => new Worker(new URL('./host-worker.ts', import.meta.url), { type: 'module', name: 'isanta' }) as unknown as WorkerLike;

/** Luojan yhteys huoneeseen. Jos worker ei käynnisty, sama palvelin ajetaan tässä säikeessä. */
export function createHostLink(
  config: HostConfig, make: () => WorkerLike = spawn, local: (c: HostConfig, will?: (w: HostWill) => void) => HostSocket = createHost,
  send: typeof fetch = (...a) => globalThis.fetch(...a),
): SocketLike {
  let worker: WorkerLike | null = null, inner: HostSocket | null = null, alive = false, over = false;
  let readyState = 0;
  let will: HostWill | null = null; // Supabase-vieraiden kanavat
  const remember = (w: HostWill): void => { will = w; };
  // Välilehti pitää lukkoa auki ollessaan, jotta toinen välilehti ei ota tätä ottelua itselleen (host-save.ts).
  const release = config.save ? holdHostLock(config.save.id) : () => {};
  /**
   * Sivu sulkeutuu. Pääsäie kertoo Supabase-vieraille itse ja heti: workerin websocketin viesti ei ehdi perille.
   * Worker voi jäädä vielä hetkeksi käyntiin sivun latautuessa uudestaan, ja se vastaisi vieraille kuin luoja olisi yhä
   * paikalla: vieras liittyisi siihen uudestaan, eikä näkisi luojan olevan poissa. Siksi lopullisesti sulkeutuvan sivun
   * palvelin suljetaan (ottelu jää talteen). bfcacheen jäävä sivu voi palata, joten sen palvelin jää odottamaan.
   */
  const unload = (e?: { persisted?: boolean }): void => {
    if (config.kind === 'supabase' && will) sendWill(config.url, config.key, will, send);
    const final = e?.persisted !== true;
    if (inner) inner.unload(); else worker?.postMessage(final ? { t: 'unload', final } : { t: 'unload' });
  };
  // Taustalle jäänyt välilehti voidaan sulkea varoittamatta (esimerkiksi puhelimessa), joten ottelu talteen heti.
  const hidden = (): void => {
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return;
    if (inner) inner.flush(); else worker?.postMessage({ t: 'flush' });
  };
  const stop = (): void => {
    over = true;
    readyState = 3;
    release();
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', unload);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', hidden);
  };
  const closed = (code: number): void => { if (over) return; stop(); worker?.terminate(); worker = null; socket.onclose?.({ code }); };
  /** Worker ei käynnistynyt: huonetta ei ole vielä olemassa, joten alusta voi aloittaa täällä. */
  const fallBack = (): void => {
    worker?.terminate();
    worker = null;
    inner = local(config, remember);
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
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', hidden);
  try {
    const w = make();
    worker = w;
    w.onmessage = ({ data: m }) => {
      if (over) return;
      alive = true;
      if (m.t === 'data') { readyState = 1; socket.onmessage?.({ data: m.data }); } else if (m.t === 'close') closed(m.code);
      else if (m.t === 'will') remember(m.will);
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
