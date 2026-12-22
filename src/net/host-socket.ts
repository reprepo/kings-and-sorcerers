// Huoneen luojan selain ajaa itse Hub + Runner -palvelinta. Tämä tiedosto on luojan oma yhteys siihen. Se, miten muut
// pelaajat tulevat mukaan (Supabase tai Cloudflare-välittäjä), on HostBackendin asia.
import { createAi } from '../ai/index';
import { Hub, type Conn, type HubOptions } from '../server/hub';
import { createMatch } from '../sim/game';
import type { SocketLike } from './client';

/** Luojan yhteys. unload = sivu sulkeutuu: muille ehtii vielä kertoa, että huone loppui. flush = sivu jäi taustalle: ottelu talteen heti. */
export interface HostSocket extends SocketLike { unload(): void; flush(): void }
/** Muiden pelaajien reitti huoneeseen. */
export interface HostBackend {
  /** Avaa huoneen muille. ready = koodilla voi liittyä, fail = yhteyttä ei saatu tai se katkesi lopullisesti. */
  open(code: string, ready: () => void, fail: () => void): void;
  /** keep = ottelu jää talteen, ja luoja voi palata: vieraille ei kerrota huoneen loppuneen, vaan he odottavat luojaa. */
  close(keep?: boolean): void;
  /** Sivu sulkeutuu. keep = ottelu on tallessa ja luoja voi palata, joten huonetta ei suljeta: vieraat odottavat. */
  unload(keep: boolean): void;
}
const PING_MS = 5_000;

export function defaultHubOptions(override?: Partial<HubOptions>): HubOptions {
  return {
    createMatch,
    modes: ['duel', 'teams', 'ffa'],
    createAi: (game, level, seed, shift) => {
      const ai = createAi({ seed, level, shift });
      return { think: () => ai.step(game), memory: ai.memory, forget: () => ai.forget() };
    },
    ...override,
  };
}

/** Virhe, jonka luoja saa, kun tallennettua ottelua ei saatu palautettua. */
export const RESTORE_FAILED = 'Kesken jäänyttä ottelua ei voitu palauttaa.';

/** prepare = luojan yhteys avataan vasta, kun tämä on valmis (tallennetun ottelun palautus). */
export function createHostSocket(hub: Hub, backend: HostBackend, pingMs = PING_MS, prepare?: Promise<void>): HostSocket {
  let open = false;            // koodilla voi liittyä
  let closed = false;
  let created = false;
  let readyState = 0;
  let pending: (string | Uint8Array)[] = [];
  let link: { message(raw: string): void; closed(): void } | null = null;
  let beat: ReturnType<typeof setInterval> | null = null;

  const emit = (data: string | Uint8Array): void => {
    if (closed || !socket.onmessage) return;
    if (typeof data === 'string') socket.onmessage({ data });
    else socket.onmessage({ data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer });
  };
  /**
   * Luojan yhteys suljetaan. Tarkoituksella poistuva luoja on jo lopettanut tallennuksen (hub: 'leave'), joten jos kesken
   * oleva ottelu on yhä tallessa, yhteys katkesi muusta syystä (hiljaisuus, verkko): ottelu jää talteen, ja vieraat odottavat.
   */
  const shutdown = (code?: number): void => {
    if (closed) return;
    const keep = hub.resumable;
    if (keep) hub.options.journal?.flush();
    backend.close(keep);
    closed = true;
    readyState = 3;
    if (beat) { clearInterval(beat); beat = null; }
    hub.dispose(keep);
    pending = [];
    if (code !== undefined) socket.onclose?.({ code });
  };
  const ready = (): void => {
    if (closed || open) return;
    open = true;
    const queued = pending;
    pending = [];
    for (const item of queued) emit(item);
  };

  const conn: Conn = {
    send(data) {
      if (closed) return;
      if (!link) { queueMicrotask(() => conn.send(data)); return; }
      // Ennen huoneen avautumista vain hello/error lähtee heti, jotta LobbyClient lähettää create-viestin.
      if (!open && typeof data === 'string') {
        try {
          const m = JSON.parse(data) as { t?: string; room?: { code?: string } };
          if (m.t === 'hello' || m.t === 'error') { emit(data); return; }
          if (m.t === 'room' && m.room?.code && !created) {
            created = true;
            pending.push(data);
            backend.open(m.room.code, ready, () => shutdown(1006));
            return;
          }
        } catch { /* jatketaan */ }
      }
      if (open) emit(data); else pending.push(data);
    },
    close(code) { shutdown(code); },
    get buffered() { return 0; },
  };

  const socket: HostSocket = {
    get readyState() { return readyState; },
    binaryType: 'arraybuffer',
    onmessage: null,
    onclose: null,
    send(raw) { if (!closed && readyState === 1) link?.message(raw); },
    close() { shutdown(); },
    flush() { if (!closed && hub.resumable) hub.options.journal?.flush(); },
    unload() {
      if (closed) return;
      const keep = hub.resumable;
      if (keep) hub.options.journal?.flush();
      backend.unload(keep);
    },
  };
  const begin = (): void => {
    if (closed) return;
    readyState = 1;
    link = hub.connect(conn);
  };
  // Merkki elämästä alusta asti: palautuksen aikana LobbyClientin hiljaisuusvahti ei saa sulkea yhteyttä, vaikka huone ei
  // ole vielä auki muille. Ennen yhteyden avautumista vastaus jää lähettämättä, ja palvelin ohittaa pongin.
  beat = setInterval(() => emit('{"t":"ping"}'), pingMs);
  if (!prepare) queueMicrotask(begin);
  else {
    prepare.then(begin, (e: unknown) => {
      console.error('Ottelun palautus epäonnistui:', e);
      if (closed) return;
      emit(JSON.stringify({ t: 'error', code: 'gone', text: RESTORE_FAILED }));
      hub.options.journal?.end();
      shutdown(1000);
    });
  }
  return socket;
}
