// Cloudflare-välittäjän (relay/) ja pelin yhteinen kieli. Välittäjä ei tunne pelin viestejä: se vain vie ne perille.
//
// Vieraan yhteys on tavallinen WebSocket, jossa kulkevat samat viestit kuin `npm run host` -palvelimella. Luojalla on yksi
// yhteys kaikille vieraille yhteensä, joten saman askeleen näkymät kulkevat yhtenä viestinä.
//   luoja -> välittäjä, tavuja: peräkkäin [vieras u32][laji u8][pituus u32][sisältö]. Laji: 0 teksti, 1 tavut, 2 sulje (koodi u16)
//   luoja -> välittäjä, tekstiä: 'ping' (vastaus 'pong' ei herätä välittäjää), 'bye' = huone loppui. Jos luojan sivu
//   sulkeutuu kesken ottelun ilman 'bye'-viestiä, huone odottaa häntä HOST_GRACE_MS, ja vieraat yrittävät uudestaan.
//   välittäjä -> luoja, tekstiä: 'ready', 'pong', '+vieras' = tuli, '-vieras' = lähti, 'vieras:viesti'
export const RELAY_PATH = '/v1/';
export const RELAY_CODE = /^[A-Z]{5}$/;
export const RELAY_KEY = /^[0-9a-f]{32}$/;
export const REC = { text: 0, bytes: 1, close: 2 } as const;
export const RELAY_CLOSE = {
  absent: 4010,   // luojan yhteys on hetken poikki: kannattaa yrittää uudestaan
  taken: 4011,    // koodi on jo toisen huoneen käytössä
  replaced: 4012, // sama luoja avasi uuden yhteyden
} as const;
export const MAX_GUESTS = 16;
export const GUEST_MESSAGE = 128 * 1024;   // sama raja kuin pelipalvelimella (LIMITS.message)
export const HOST_GRACE_MS = 200_000;      // näin kauan poissa olevan luojan huone säilyy: vieraat odottavat 3 min (HOST_RETURN_MS), ja luoja ehtii palata

const HEAD = 9;
export interface WireRecord { to: number; kind: number; body: Uint8Array }

export function packRecords(list: readonly WireRecord[]): Uint8Array<ArrayBuffer> {
  let size = 0;
  for (const r of list) size += HEAD + r.body.length;
  const out = new Uint8Array(size), view = new DataView(out.buffer);
  let at = 0;
  for (const r of list) {
    view.setUint32(at, r.to);
    out[at + 4] = r.kind;
    view.setUint32(at + 5, r.body.length);
    out.set(r.body, at + HEAD);
    at += HEAD + r.body.length;
  }
  return out;
}
/** Rikkinäinen loppu jätetään pois. */
export function* readRecords(data: ArrayBuffer): Generator<WireRecord> {
  const view = new DataView(data);
  for (let at = 0; at + HEAD <= data.byteLength;) {
    const size = view.getUint32(at + 5);
    if (at + HEAD + size > data.byteLength) return;
    yield { to: view.getUint32(at), kind: view.getUint8(at + 4), body: new Uint8Array(data, at + HEAD, size) };
    at += HEAD + size;
  }
}
