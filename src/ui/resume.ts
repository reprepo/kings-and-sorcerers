// Sivun avautuessa: palataanko kesken jääneeseen omaan otteluun (host-save.ts).
import type { SaveMeta } from '../net/host-save';

const FIND_MS = 3_000; // tallennuspaikan haku saa kestää enintään näin kauan

/**
 * Kesken jäänyt oma ottelu, johon huoneen luoja palaa, tai null. code = osoitteessa oleva huoneen koodi ('' = ei ole).
 * Kaverilta saatu osoite toiseen huoneeseen menee tallennetun ottelun edelle: pelaaja pyysi juuri sitä huonetta.
 * Selaimen tallennuspaikka voi jäädä vastaamatta (toinen välilehti päivittää sitä, yksityinen ikkuna): silloin ei palata,
 * jotta alkuvalikko aukeaa.
 */
export async function pickResumable(find: () => Promise<SaveMeta | null>, code: string, ms = FIND_MS): Promise<SaveMeta | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), ms); });
  try {
    const saved = await Promise.race([Promise.resolve().then(find).catch(() => null), late]);
    return saved && code && code !== saved.record.room.code ? null : saved;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
