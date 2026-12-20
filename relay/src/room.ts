// Yhden huoneen välitys. Ei tunne Cloudflarea: yhteydet ja muisti annetaan, joten sama koodi toimii myös testeissä.
import {
  GUEST_MESSAGE, HOST_GRACE_MS, REC, RELAY_CLOSE, RELAY_KEY, MAX_GUESTS, readRecords,
} from '../../src/net/relay-wire';

export interface Line { send(data: string | ArrayBuffer | Uint8Array): void; close(code: number, reason: string): void }
/** Kenellä huone on. lostAt = milloin luojan yhteys katkesi, null = se on auki. */
export interface Owner { key: string; lostAt: number | null }
export interface RoomContext {
  host(): Line | null;
  guest(id: number): Line | null;
  guests(): Line[];
  owner(): Promise<Owner | undefined>;
  setOwner(o: Owner | null): Promise<void>;
  now(): number;
}

const text = new TextDecoder();
const error = (code: string, words: string): string => JSON.stringify({ t: 'error', code, text: words });
const NO_ROOM = error('noRoom', 'Tällä koodilla ei löydy huonetta. Tarkista koodi.');
const GONE = error('gone', 'Huonetta ei enää ole.');
const FULL = error('full', 'Huone on täynnä.');
const HOST_LEFT = error('gone', 'Huoneen luoja sulki huoneen.');

export type HostEntry = 'ok' | 'taken' | 'bad';
/** say = virheviesti ennen sulkemista, close = sulkemiskoodi. */
export type GuestEntry = { ok: true } | { ok: false; say: string | null; close: number };

const expired = (o: Owner, now: number): boolean => o.lostAt !== null && now - o.lostAt > HOST_GRACE_MS;

/** Saako tämä yhteys olla huoneen luoja. Sama avain saa palata, toinen vasta, kun huone on vapautunut. */
export async function enterAsHost(c: RoomContext, key: string): Promise<HostEntry> {
  if (!RELAY_KEY.test(key)) return 'bad';
  const owner = await c.owner();
  if (owner && owner.key !== key && !expired(owner, c.now())) return 'taken';
  c.host()?.close(RELAY_CLOSE.replaced, 'Uusi yhteys');
  for (const g of c.guests()) g.close(RELAY_CLOSE.absent, 'Luoja yhdistää uudestaan');
  await c.setOwner({ key, lostAt: null });
  return 'ok';
}
export async function enterAsGuest(c: RoomContext, again: boolean): Promise<GuestEntry> {
  const owner = await c.owner();
  if (!owner || expired(owner, c.now())) return { ok: false, say: again ? GONE : NO_ROOM, close: 1000 };
  if (!c.host()) return { ok: false, say: null, close: RELAY_CLOSE.absent };
  if (c.guests().length >= MAX_GUESTS) return { ok: false, say: FULL, close: 1000 };
  return { ok: true };
}

export async function fromHost(c: RoomContext, data: string | ArrayBuffer): Promise<void> {
  if (typeof data === 'string') {
    if (data === 'bye') { await c.setOwner(null); endGuests(c); }
    return;
  }
  for (const { to, kind, body } of readRecords(data)) {
    const g = c.guest(to);
    if (!g) continue;
    if (kind === REC.text) g.send(text.decode(body));
    else if (kind === REC.bytes) g.send(body);
    else if (kind === REC.close && body.length === 2) {
      const code = body[0]! * 256 + body[1]!;
      g.close(code === 1000 || (code >= 3000 && code < 5000) ? code : 1000, '');
    }
  }
}
export function fromGuest(c: RoomContext, id: number, data: string | ArrayBuffer): void {
  if (typeof data !== 'string' || data.length > GUEST_MESSAGE) { c.guest(id)?.close(1009, 'Virheellinen viesti'); return; }
  c.host()?.send(`${id}:${data}`);
}

export async function hostLost(c: RoomContext): Promise<void> {
  const owner = await c.owner();
  if (!owner) return; // huone suljettiin jo
  await c.setOwner({ ...owner, lostAt: c.now() });
  for (const g of c.guests()) g.close(RELAY_CLOSE.absent, 'Luojan yhteys katkesi');
}
export const guestLeft = (c: RoomContext, id: number): void => c.host()?.send(`-${id}`);

function endGuests(c: RoomContext): void {
  for (const g of c.guests()) { g.send(HOST_LEFT); g.close(1000, 'Huone suljettiin'); }
}
