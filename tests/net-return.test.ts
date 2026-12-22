// Paluu huoneeseen, kun vastapuoli ei vastaa: luojan oma uusintayritys, kadonnut huone ja kesken jääneen ottelun valinta.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { LobbyClient, type SocketLike, type TokenStore } from '../src/net/client';
import { RESTORE_FAILED } from '../src/net/host-socket';
import type { SaveMeta } from '../src/net/host-save';
import { HOST_RETURN_MS, type ClientMessage } from '../src/net/protocol';
import { HEARD_KEY, ROOM_KEY, createSupabaseTransport, type BroadcastChannelLike, type ChannelFactory } from '../src/net/supabase';
import { pickResumable } from '../src/ui/resume';

function memoryStore(): TokenStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}
const fakeSocket = (): SocketLike => ({ readyState: 0, binaryType: '', onmessage: null, onclose: null, send() {}, close() {} });
/** Väylä, jolla kukaan ei vastaa: kanavat aukeavat, mutta huoneen luojaa ei ole. */
const silentBus: ChannelFactory = (): BroadcastChannelLike => ({
  onBroadcast() {}, subscribe(cb) { queueMicrotask(() => cb('SUBSCRIBED')); }, send() {}, close() {},
});
async function waitFor(cond: () => boolean, ms = 3000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error('Aikakatkaisu odottaessa tilaa');
    await new Promise((r) => setTimeout(r, 10));
  }
}

afterEach(() => vi.useRealTimers());

describe('palaavan luojan yhteys katkeaa kesken palautuksen', () => {
  it('uusintayritys avaa luojan oman yhteyden uudestaan eikä liity omaan huoneeseen vieraana', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const asGuest: ClientMessage[] = [], links: SocketLike[] = [];
    const c = new LobbyClient({ store: memoryStore(), connect: (first) => { asGuest.push(first); return fakeSocket(); } });
    c.restoreHost('paikka', () => { const s = fakeSocket(); links.push(s); return s; });
    expect(links).toHaveLength(1);
    links[0]!.onclose?.({ code: 1006 });
    expect(c.state.connection).toBe('retrying');
    vi.advanceTimersByTime(400);
    expect(links).toHaveLength(2);
    expect(asGuest).toEqual([]);

    // Tallennusta ei enää ole: luoja saa selkeän virheen heti eikä jää odottamaan itseään.
    links[1]!.onmessage?.({ data: JSON.stringify({ t: 'error', code: 'gone', text: RESTORE_FAILED }) });
    expect(c.state).toMatchObject({ connection: 'off', error: 'Kesken jäänyttä ottelua ei voitu palauttaa.', hostAway: false });
    vi.advanceTimersByTime(10_000);
    expect(links).toHaveLength(2);
    expect(asGuest).toEqual([]);
  });

  it('huoneesta poistumisen jälkeen uusi huone avataan tavallista reittiä', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const asGuest: ClientMessage[] = [], links: SocketLike[] = [];
    const c = new LobbyClient({ store: memoryStore(), connect: (first) => { asGuest.push(first); return fakeSocket(); } });
    c.restoreHost('paikka', () => { const s = fakeSocket(); links.push(s); return s; });
    c.leave();
    c.join('ABCDE', 'Eero', 'noble');
    expect(asGuest.map((m) => m.t)).toEqual(['join']);
    expect(links).toHaveLength(1);
  });
});

describe('vieras palaa Supabase-huoneeseen, joka ei vastaa', () => {
  const guestOf = (store: TokenStore): LobbyClient =>
    new LobbyClient({ store, connect: createSupabaseTransport({ channels: silentBus, store, openRetryMs: 20, noRoomTimeoutMs: 60 }) });
  const seated = (heardAgo: number | null): TokenStore => {
    const store = memoryStore();
    store.setItem('peli.verkkopaikka', 'paikka');
    store.setItem(ROOM_KEY, 'ABCDE');
    if (heardAgo !== null) store.setItem(HEARD_KEY, String(Date.now() - heardAgo));
    return store;
  };

  it('kauan sitten kuultu huone on poissa: virhe tulee heti ensimmäisen yrityksen jälkeen', async () => {
    for (const heardAgo of [HOST_RETURN_MS + 5_000, null]) {
      const store = seated(heardAgo), guest = guestOf(store);
      expect(guest.resume()).toBe(true);
      await waitFor(() => guest.state.connection === 'off');
      expect(guest.state).toMatchObject({ error: 'Huonetta ei enää ole.', hostAway: false, room: null });
      expect(guest.canResume).toBe(false);
      expect(store.getItem(ROOM_KEY)).toBeNull();
    }
  });

  it('juuri kuultua luojaa odotetaan, kunnes paluuaika on kulunut viimeisestä viestistä', async () => {
    const store = seated(2_000), guest = guestOf(store);
    expect(guest.resume()).toBe(true);
    await waitFor(() => guest.state.hostAway && guest.state.connection === 'retrying');
    expect(guest.state.error).toBeNull();
    // Paluuaika kuluu umpeen: seuraava hiljainen yritys päättää odotuksen.
    store.setItem(HEARD_KEY, String(Date.now() - HOST_RETURN_MS - 1_000));
    await waitFor(() => guest.state.connection === 'off');
    expect(guest.state.error).toBe('Huoneen luoja ei palannut, joten ottelu päättyi.');
  });
});

describe('kesken jäänyt oma ottelu sivun avautuessa', () => {
  const saved = { id: 'a', token: 't', record: { room: { code: 'OMAHU' } } } as unknown as SaveMeta;

  it('tallennus palautetaan, kun osoitteessa ei ole koodia tai siinä on oman huoneen koodi', async () => {
    expect(await pickResumable(async () => saved, '')).toBe(saved);
    expect(await pickResumable(async () => saved, 'OMAHU')).toBe(saved);
    expect(await pickResumable(async () => null, '')).toBeNull();
  });

  it('kaverin kutsu toiseen huoneeseen menee tallennetun ottelun edelle', async () => {
    expect(await pickResumable(async () => saved, 'KAVER')).toBeNull();
  });

  it('roikkumaan jäävä tai kaatuva tallennuspaikka ei estä alkuvalikkoa', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const hanging = pickResumable(() => new Promise<SaveMeta | null>(() => {}), '', 500);
    vi.advanceTimersByTime(600);
    expect(await hanging).toBeNull();
    expect(await pickResumable(() => Promise.reject(new Error('ei tietokantaa')), '')).toBeNull();
  });
});
