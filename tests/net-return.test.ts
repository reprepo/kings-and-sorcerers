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
import { returningHost, withSpare, type Hosted } from '../src/net/transport';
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

describe('huoneen luojan oma yhteys katkeaa sivun ollessa auki', () => {
  it('paluu avaa luojan palvelimen tallennuksesta eikä liity omaan huoneeseen vieraana', () => {
    const hosted: { now: Hosted | null } = { now: null }, asGuest: string[] = [], restored: Hosted[] = [];
    const connect = returningHost((first) => {
      asGuest.push(first.t);
      if (first.t === 'create') hosted.now = { server: 'cloudflare', id: 'tallennus' }; // kuten createOnline tekee huonetta luodessaan
      return fakeSocket();
    }, hosted, (h) => { restored.push(h); return fakeSocket(); });

    connect({ t: 'create', name: 'Aino', faction: 'brute' });
    connect({ t: 'rejoin', token: 'paikka' });
    connect({ t: 'rejoin', token: 'paikka' });
    expect(asGuest).toEqual(['create']);
    expect(restored).toEqual([{ server: 'cloudflare', id: 'tallennus' }, { server: 'cloudflare', id: 'tallennus' }]);

    // Toiseen huoneeseen vieraana liittynyt palaa sinne tavallista reittiä.
    connect({ t: 'join', code: 'ABCDE', name: 'Aino', faction: 'brute' });
    connect({ t: 'rejoin', token: 'toinen' });
    expect(asGuest).toEqual(['create', 'join', 'rejoin']);
    expect(restored).toHaveLength(2);
  });

  it('palvelin, jota ei ole tässä versiossa, jättää paluun tavalliselle reitille', () => {
    const hosted: { now: Hosted | null } = { now: { server: 'supabase', id: 'a' } }, asGuest: string[] = [];
    const connect = returningHost((first) => { asGuest.push(first.t); return fakeSocket(); }, hosted, () => null);
    connect({ t: 'rejoin', token: 'paikka' });
    expect(asGuest).toEqual(['rejoin']);
  });
});

describe('varapalvelin, kun ensisijainen ei avaa huonetta', () => {
  it('luojan palvelimen elonmerkki ennen huoneen avautumista ei estä siirtymistä varapalvelimelle', () => {
    const made: SocketLike[] = [], seen: string[] = [];
    const make = (): SocketLike => { const s = fakeSocket(); made.push(s); return s; };
    const socket = withSpare(make, make)({ t: 'create', name: 'Aino', faction: 'brute' });
    socket.onmessage = (e) => seen.push((JSON.parse(e.data as string) as { t: string }).t);
    let closed = 0;
    socket.onclose = () => closed++;
    made[0]!.onmessage?.({ data: '{"t":"hello","version":1}' });
    made[0]!.onmessage?.({ data: '{"t":"ping"}' }); // 5 s: huone ei ole vielä auki
    made[0]!.onclose?.({ code: 1006 });               // 6 s: ensisijainen palvelin ei vastannut
    expect(made).toHaveLength(2);
    expect(closed).toBe(0);
    made[1]!.onmessage?.({ data: '{"t":"hello","version":1}' });
    made[1]!.onmessage?.({ data: '{"t":"joined","token":"t"}' });
    expect(seen).toEqual(['hello', 'ping', 'hello', 'joined']);
    made[1]!.onclose?.({ code: 1006 }); // auki ollut huone ei vaihda palvelinta
    expect([made.length, closed]).toEqual([2, 1]);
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
    const hanging = pickResumable(() => new Promise<SaveMeta | null>(() => {}), '', { ms: 500 });
    vi.advanceTimersByTime(600);
    expect(await hanging).toBeNull();
    expect(await pickResumable(() => Promise.reject(new Error('ei tietokantaa')), '')).toBeNull();
    vi.useRealTimers();
  });

  it('hitaasti käynnistyvä sivu: tukossa ollut pääsäie ei kuluta aikarajaa, ja myöhässä vastaava tallennuspaikka kelpaa', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let clock = 0, answer: (m: SaveMeta | null) => void = () => {}, done: SaveMeta | null | undefined;
    const slow = pickResumable(() => new Promise<SaveMeta | null>((ok) => { answer = ok; }), '', { ms: 3000, now: () => clock });
    void slow.then((m) => { done = m; });
    // Sivu käynnistyy 40 s, ja sen jälkeenkin pääsäie on tukossa sekunnin kerrallaan: ajastin laukeaa aina myöhässä.
    clock += 40_000; await vi.advanceTimersByTimeAsync(250);
    for (let i = 0; i < 15; i++) { clock += 1000; await vi.advanceTimersByTimeAsync(250); }
    expect(done).toBeUndefined();
    answer(saved);
    expect(await slow).toBe(saved);

    // Roikkuva tallennuspaikka tukkoisella sivulla: ehdoton yläraja (minuutti) päästää alkuvalikkoon.
    clock = 0; done = undefined;
    const stuck = pickResumable(() => new Promise<SaveMeta | null>(() => {}), '', { ms: 3000, now: () => clock });
    void stuck.then((m) => { done = m; });
    for (let i = 0; i < 59; i++) { clock += 1000; await vi.advanceTimersByTimeAsync(250); }
    expect(done).toBeUndefined();
    clock += 1000; await vi.advanceTimersByTimeAsync(250);
    expect(await stuck).toBeNull();
    vi.useRealTimers();
  });

  it('aidosti hidas tallennuspaikka: aikarajan jälkeen löytynyt tallennus annetaan myöhässä, jotta luoja palaa alkuvalikosta', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let clock = 0;
    const run = async (code: string, wait: number) => {
      clock = 0;
      const late: SaveMeta[] = [];
      let answer: (m: SaveMeta | null) => void = () => {};
      const first = pickResumable(() => new Promise<SaveMeta | null>((ok) => { answer = ok; }), code, { ms: 3000, now: () => clock, late: (s) => late.push(s) });
      for (let i = 0; i < 12; i++) { clock += 250; await vi.advanceTimersByTimeAsync(250); } // sivu vastaa koko ajan: aikaraja kuluu
      expect(await first).toBeNull();
      clock += wait;
      answer(saved);
      await vi.advanceTimersByTimeAsync(0);
      return late;
    };
    expect(await run('', 300)).toEqual([saved]);
    expect(await run('KAVER', 300)).toEqual([]);  // kaverin kutsu toiseen huoneeseen menee yhä edelle
    expect(await run('', 60_000)).toEqual([]);    // ylärajan jälkeen ei enää: pelaaja on jo muualla
    // Ajoissa löytynyt tallennus palautetaan tavallisesti, ei toista kertaa myöhässä.
    const late: SaveMeta[] = [];
    expect(await pickResumable(async () => saved, '', { late: (s) => late.push(s) })).toBe(saved);
    expect(late).toEqual([]);
    vi.useRealTimers();
  });
});
