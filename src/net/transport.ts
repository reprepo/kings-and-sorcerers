// Valitsee verkkopelin palvelimen. Luoja päättää sen valikossa, ja huoneen koodin ensimmäinen kirjain kertoo sen muille.
import type { SocketFactory, TokenStore } from './client';
import { createHostLink } from './host-link';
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

export interface OnlineConfig { relayUrl?: string; supabaseUrl?: string; supabaseKey?: string }
/** servers = palvelimet, jotka tähän versioon on asetettu. connect puuttuu, kun niitä ei ole (npm run host). */
export function createOnline(c: OnlineConfig, chosen: () => OnlineServer): { servers: OnlineServer[]; connect?: SocketFactory } {
  const relay = c.relayUrl?.trim(), url = c.supabaseUrl?.trim(), key = c.supabaseKey?.trim();
  const cloudflare = relay ? createRelayTransport({ url: relay, host: () => createHostLink({ kind: 'relay', url: relay }) }) : null;
  const supabase = url && key ? createSupabaseTransport({ channels: createSupabaseChannels(url, key), host: () => createHostLink({ kind: 'supabase', url, key }) }) : null;
  const servers = ONLINE_SERVERS.filter((s) => (s === 'cloudflare' ? cloudflare : supabase) !== null);
  if (cloudflare && supabase) return { servers, connect: routeByCode({ cloudflare, supabase }, chosen) };
  const only = cloudflare ?? supabase;
  return only ? { servers, connect: only } : { servers };
}
