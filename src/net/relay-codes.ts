// Huoneen koodin ensimmäinen kirjain kertoo palvelimen, joten kaveri liittyy pelkällä koodilla.
export const RELAY_FIRST = 'ABCDEFHJKL';
export const SUPABASE_FIRST = 'MNPRTUVWXY';
export const isRelayCode = (code: string): boolean => RELAY_FIRST.includes(code[0] ?? '?');
