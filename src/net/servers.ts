// Verkkopelin palvelimet, joista huoneen luoja valitsee.
export const ONLINE_SERVERS = ['cloudflare', 'supabase'] as const;
export type OnlineServer = (typeof ONLINE_SERVERS)[number];
