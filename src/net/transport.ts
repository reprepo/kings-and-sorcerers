// Valitsee verkkopelin palvelimen. Luoja päättää sen valikossa, ja huoneen koodin ensimmäinen kirjain kertoo sen muille.
import type { SocketFactory, SocketLike, TokenStore } from './client';
import { createHostLink, type HostConfig } from './host-link';
import { newSaveId, type SaveMeta } from './host-save';
import { createRelayTransport } from './relay';
import { isRelayCode } from './relay-codes';
import { ONLINE_SERVERS, type OnlineServer } from './servers';
import { ROOM_KEY, createSupabaseChannels, createSupabaseTransport, defaultStore } from './supabase';

/** Reitittää jokaisen yhteyden sille palvelimelle, jolla huone on. */
export function routeByCode(to: Record<OnlineServer, SocketFactory>, chosen: () => OnlineServer, store: TokenStore | null = defaultStore()): SocketFactory {
  return (first) => {
    if (first.t === 'create') return to[chosen()](first);
    const code = first.t === 'join' ? first.code.toUpperCase() : store?.getItem(ROOM_KEY) ?? '';
    return to[isRelayCode(code) ? 'cloudflare' : 'supabase'](first);
  };
}

/**
 * Luo huoneen ensisijaiselle palvelimelle. Jos se ei saa huonetta auki (palvelin alhaalla tai ilmaiskiintiö täynnä),
 * sama pyyntö menee varapalvelimelle. Auki olevan huoneen katkos ei vaihda palvelinta.
 */
export function withSpare(main: SocketFactory, spare: SocketFactory): SocketFactory {
  return (first) => {
    let inner: SocketLike, opened = false, moved = false, over = false;
    const sent: string[] = [];
    const socket: SocketLike = {
      get readyState() { return over ? 3 : inner.readyState; },
      binaryType: 'arraybuffer',
      onmessage: null,
      onclose: null,
      send(raw) { if (!opened) sent.push(raw); inner.send(raw); },
      close() { over = true; inner.close(); },
    };
    const use = (make: SocketFactory): void => {
      const s = make(first);
      inner = s;
      s.binaryType = 'arraybuffer';
      s.onmessage = (e) => {
        if (over || inner !== s) return;
        const t = opened || typeof e.data !== 'string' ? '' : (JSON.parse(e.data) as { t?: string }).t;
        if (t === 'hello' && moved) for (const raw of sent.splice(0)) s.send(raw); // pelaaja on jo pyytänyt huonetta
        // Luojan palvelimen elonmerkki (ping) tulee jo ennen kuin huone on auki muille, joten se ei kerro huoneen syntyneen.
        else if (t !== 'hello' && t !== 'error' && t !== 'ping') { opened = true; sent.length = 0; }
        socket.onmessage?.(e);
      };
      s.onclose = (e) => {
        if (over || inner !== s) return;
        if (opened || moved) { over = true; socket.onclose?.(e); return; }
        moved = true;
        use(spare);
      };
    };
    use(main);
    return socket;
  };
}

/** Tämän välilehden luoma huone: palvelin, jolla se on, ja ottelun tallennuksen tunnus. */
export interface Hosted { server: OnlineServer; id: string }
/**
 * Luojan oman yhteyden katkettua sivun ollessa auki LobbyClient yrittää palata huoneeseen (rejoin). Luojan huone on vain hänen
 * omassa selaimessaan, joten vieraana sinne ei voi palata: paluu avaa luojan palvelimen uudestaan tallennuksesta (restore).
 * hosted.now asetetaan, kun huone luodaan, ja se unohtuu, kun pelaaja luo uuden huoneen tai liittyy toiseen.
 */
export function returningHost(connect: SocketFactory, hosted: { now: Hosted | null }, restore: (h: Hosted) => SocketLike | null): SocketFactory {
  return (first) => {
    if (first.t !== 'rejoin') { hosted.now = null; return connect(first); }
    return (hosted.now ? restore(hosted.now) : null) ?? connect(first);
  };
}

export interface OnlineConfig { relayUrl?: string; supabaseUrl?: string; supabaseKey?: string }
/**
 * servers = palvelimet, jotka tähän versioon on asetettu. connect puuttuu, kun niitä ei ole (npm run host).
 * restore = luojan yhteys tallennettuun otteluun, johon palataan (host-save.ts). null = sen palvelinta ei ole tässä versiossa.
 */
export interface Online { servers: OnlineServer[]; connect?: SocketFactory; restore?: (saved: SaveMeta) => SocketLike | null }
export function createOnline(c: OnlineConfig, chosen: () => OnlineServer): Online {
  const relay = c.relayUrl?.trim(), url = c.supabaseUrl?.trim(), key = c.supabaseKey?.trim();
  const configs: Partial<Record<OnlineServer, HostConfig>> = {
    ...(relay ? { cloudflare: { kind: 'relay', url: relay } } : {}),
    ...(url && key ? { supabase: { kind: 'supabase', url, key } } : {}),
  };
  // Jokainen uusi huone saa oman tallennuksen, jotta luoja voi palata otteluun, jos sivu sulkeutuu.
  const hosted: { now: Hosted | null } = { now: null };
  const host = (to: OnlineServer) => (): SocketLike => {
    const id = newSaveId();
    hosted.now = { server: to, id };
    return createHostLink({ ...configs[to]!, save: { id, restore: false } });
  };
  const reopen = (h: Hosted): SocketLike | null => (configs[h.server] ? createHostLink({ ...configs[h.server]!, save: { id: h.id, restore: true } }) : null);
  const cloudflare = relay ? createRelayTransport({ url: relay, host: host('cloudflare') }) : null;
  const supabase = url && key ? createSupabaseTransport({ channels: createSupabaseChannels(url, key), host: host('supabase') }) : null;
  const servers = ONLINE_SERVERS.filter((s) => (s === 'cloudflare' ? cloudflare : supabase) !== null);
  const restore = (saved: SaveMeta): SocketLike | null => {
    const config = configs[saved.server];
    return config ? createHostLink({ ...config, save: { id: saved.id, restore: true } }) : null;
  };
  if (cloudflare && supabase) {
    const create = withSpare(cloudflare, supabase);
    return { servers, restore, connect: returningHost(routeByCode({ cloudflare: (first) => (first.t === 'create' ? create : cloudflare)(first), supabase }, chosen), hosted, reopen) };
  }
  const only = cloudflare ?? supabase;
  return only ? { servers, restore, connect: returningHost(only, hosted, reopen) } : { servers };
}
