// Hiiren ja kosketuslevyn erikoistapaukset, erityisesti Macilla. Pelkkää logiikkaa ilman DOMia: tapahtumat tulevat input.ts:stä.

/** Onko kone Mac: Ctrl+klikkaus on silloin oikea klikkaus ja Cmd käy Ctrl:n paikalle. */
export function isMacPlatform(nav: { platform?: string; userAgent?: string; userAgentData?: { platform?: string } } | undefined): boolean {
  if (!nav) return false;
  const p = nav.userAgentData?.platform || nav.platform || '';
  return /mac/i.test(p) || (!p && /Macintosh/.test(nav.userAgent ?? ''));
}

/**
 * Minkä napin painallus on. Macilla Ctrl+vasen klikkaus on oikea klikkaus (kosketuslevyllä usein ainoa tapa).
 * Alt+Ctrl-vedolla piirretään rakennusten kehä, joten silloin ja rakennusta sijoitettaessa nappi pysyy vasempana.
 */
export const pressButton = (e: { button: number; ctrlKey: boolean; altKey: boolean }, mac: boolean, placing: boolean): number =>
  mac && e.button === 0 && e.ctrlKey && !e.altKey && !placing ? 2 : e.button;

const LOST_MOVES = 3;  // näin monta peräkkäistä liikettä ilman nappia
const LOST_MS = 150;   // ja vähintään näin kauan

/**
 * Jääkö napin nosto kuulematta. Ikkunan ulkopuolella tapahtunut nosto ei tule perille, joten veto perutaan, kun liikkeessä
 * nappi ei enää ole pohjassa. Safari ja kosketuslevy lähettävät kuitenkin joskus juuri ennen nostoa liikkeen, jossa nappi
 * on jo ylhäällä: yksittäinen liike ei saa perua laatikkoa, koska silloin valinta katoaisi kokonaan.
 */
export class ReleaseWatch {
  private since = -Infinity;
  private moves = 0;
  reset(): void { this.moves = 0; }
  /** true = nappi on noussut kuulematta. held = liikkeen mukaan nappi on pohjassa. */
  lost(held: boolean, now: number): boolean {
    if (held) { this.moves = 0; return false; }
    if (this.moves++ === 0) this.since = now;
    return this.moves >= LOST_MOVES && now - this.since >= LOST_MS;
  }
}
