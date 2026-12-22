// Sivun avautuessa: palataanko kesken jääneeseen omaan otteluun (host-save.ts).
import type { SaveMeta } from '../net/host-save';

const FIND_MS = 3_000; // tallennuspaikan haku saa kestää enintään näin kauan (aikaa, jonka sivu on vastannut)
const SLICE_MS = 250;  // aikaraja kuluu näin pitkissä paloissa
const CAP = 20;        // ehdoton yläraja kellonaikana: FIND_MS × CAP = minuutti

/**
 * Kesken jäänyt oma ottelu, johon huoneen luoja palaa, tai null. code = osoitteessa oleva huoneen koodi ('' = ei ole).
 * Kaverilta saatu osoite toiseen huoneeseen menee tallennetun ottelun edelle: pelaaja pyysi juuri sitä huonetta.
 * Selaimen tallennuspaikka voi jäädä vastaamatta (toinen välilehti päivittää sitä, yksityinen ikkuna): silloin ei palata,
 * jotta alkuvalikko aukeaa.
 *
 * Aikaraja kuluu vain, kun sivu vastaa: se kulkee lyhyissä paloissa, ja myöhässä lauennut pala ei kuluta sitä. Yksi ajastin
 * laukesi hitaalla koneella heti, kun sivun 30–50 s kestänyt käynnistys päästi pääsäikeen vapaaksi, 0,1–0,2 s ennen
 * tallennuspaikan vastausta: luoja päätyi alkuvalikkoon ehjän tallennuksen kanssa, ja vieraat odottivat turhaan 3 minuuttia.
 */
export async function pickResumable(find: () => Promise<SaveMeta | null>, code: string, ms = FIND_MS, now: () => number = () => performance.now()): Promise<SaveMeta | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const late = new Promise<null>((done) => {
    const slice = Math.max(1, Math.min(SLICE_MS, ms / 4)), start = now();
    let left = ms, from = start;
    const tick = (): void => {
      const at = now(), took = at - from;
      from = at;
      if (took <= slice * 2) left -= slice; // ajallaan lauennut pala: sivu vastasi koko sen ajan
      if (left <= 0 || at - start >= ms * CAP) { done(null); return; }
      timer = setTimeout(tick, slice);
    };
    timer = setTimeout(tick, slice);
  });
  try {
    const saved = await Promise.race([Promise.resolve().then(find).catch(() => null), late]);
    return saved && code && code !== saved.record.room.code ? null : saved;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
