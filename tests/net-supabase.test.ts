// Supabase Realtime Broadcast -kuljetuskerroksen testit ilman verkkoyhteyttä.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { LobbyClient, type TokenStore } from '../src/net/client';
import {
  createSupabaseHost, createSupabaseTransport, fromBase64, sendWill, toBase64, willRequest,
  type BroadcastChannelLike, type ChannelFactory, type HostWill,
} from '../src/net/supabase';
import { createHostLink, type HostIn, type HostOut, type WorkerLike } from '../src/net/host-link';
import { CLOSE } from '../src/net/protocol';
import { findResumable, memorySaveDb, type SaveDb } from '../src/net/host-save';

function memoryStore(): TokenStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** Yksi lähetys väylällä: kanava, tapahtuma, sisältö ja montako kuuntelijaa sen sai. */
interface Sent { topic: string; event: string; payload: Record<string, unknown>; delivered: number }

/** In-memory broadcast -väylä, joka jäljittelee Supabase Realtime -kanavia (self: false). */
function createMockBus(log: Sent[] = []): ChannelFactory {
  type Peer = { listeners: Map<string, ((p: Record<string, unknown>) => void)[]>; open: boolean };
  const topics = new Map<string, Set<Peer>>();
  return (name: string): BroadcastChannelLike => {
    const peer: Peer = { listeners: new Map(), open: false };
    return {
      onBroadcast(event, cb) {
        const list = peer.listeners.get(event) ?? [];
        list.push(cb);
        peer.listeners.set(event, list);
      },
      subscribe(cb) {
        queueMicrotask(() => {
          peer.open = true;
          let set = topics.get(name);
          if (!set) { set = new Set(); topics.set(name, set); }
          set.add(peer);
          cb('SUBSCRIBED');
        });
      },
      send(event, payload) {
        if (!peer.open) return;
        const copy = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
        const set = topics.get(name);
        let delivered = 0;
        for (const other of [...(set ?? [])]) {
          if (other === peer || !other.open) continue;
          delivered++; // Supabase laskee viestin jokaiselle kuuntelijalle, kuuntelipa tämä tapahtumaa tai ei
          const handlers = other.listeners.get(event);
          if (handlers) queueMicrotask(() => { if (other.open) for (const fn of handlers) fn(copy); });
        }
        log.push({ topic: name, event, payload: copy, delivered });
      },
      close() {
        peer.open = false;
        topics.get(name)?.delete(peer);
      },
    };
  };
}

async function waitFor(cond: () => boolean, ms = 5000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error('Aikakatkaisu odottaessa tilaa');
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe('Supabase Realtime -moninpeli', () => {
  it('base64-koodaus säilyttää suuretkin tavutaulukot täsmälleen samoina', () => {
    const data = new Uint8Array(75_000);
    for (let i = 0; i < data.length; i++) data[i] = (i * 31 + 7) & 255;
    expect(fromBase64(toBase64(data))).toEqual(data);
  });

  it('luoja ja vieras pelaavat ottelun läpi, viestit ja luovutus toimivat', async () => {
    const channels = createMockBus();
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 10 }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 10 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    expect(code).toMatch(/^[A-Z]{5}$/);

    guest.join(code, 'Eero', 'noble');
    await waitFor(() => guest.state.room?.seats.filter((s) => s.kind === 'human').length === 2);

    guest.say('Terve!');
    await waitFor(() => host.state.chat.some((c) => c.text === 'Terve!' && c.name === 'Eero'));

    host.setSeed('supabase-testi');
    host.setSpeed(2);
    await waitFor(() => guest.state.room?.speed === 2);

    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest.state.game !== null);

    // Peli etenee ja kumpikin saa päivityksiä.
    const startTick = guest.state.game!.view().tick;
    await waitFor(() => { guest.state.game!.step(); return guest.state.game!.view().tick > startTick; });

    // Vieras luovuttaa -> kumpikin saa lopputuloksen ja totuuden paljastuksen.
    guest.resign();
    await waitFor(() => host.state.end !== null && guest.state.end !== null);
    expect(host.state.end!.result).toBe('won');
    expect(guest.state.end!.result).toBe('lost');
    expect(host.state.game!.reveal()).not.toBeNull();
    expect(guest.state.game!.reveal()).not.toBeNull();

    host.leave();
    guest.leave();
  });

  it('vieras voi palata huoneeseen ja otteluun yhteyden sulkemisen jälkeen', async () => {
    const channels = createMockBus();
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 10 }) });
    const guest1 = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 10 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;

    guest1.join(code, 'Eero', 'noble');
    await waitFor(() => guest1.state.room?.code === code);
    guest1.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest1.state.game !== null);

    // Vieras sulkee välilehden ja avaa uuden saman sessionStoragen kanssa.
    guest1.close();
    await waitFor(() => host.state.status?.waiting.length === 1);

    const guest2 = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 10 }) });
    expect(guest2.resume()).toBe(true);
    await waitFor(() => guest2.state.connection === 'online' && guest2.state.game !== null);
    await waitFor(() => host.state.status?.waiting.length === 0);

    host.leave();
    guest2.leave();
  });

  it('olematon huonekoodi antaa selkeän virheen', async () => {
    const channels = createMockBus();
    const store = memoryStore();
    const guest = new LobbyClient({
      store,
      connect: createSupabaseTransport({ channels, store, openRetryMs: 40, noRoomTimeoutMs: 120 }),
    });

    guest.join('XXXXX', 'Eero', 'noble');
    await waitFor(() => guest.state.error !== null);
    expect(guest.state.error).toMatch(/Tällä koodilla ei löydy huonetta/);
  });

  it('kun luoja sulkee huoneen, vieras saa ilmoituksen heti', async () => {
    const channels = createMockBus();
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    guest.join(host.state.room!.code, 'Eero', 'noble');
    await waitFor(() => guest.state.room !== null);

    host.leave();
    await waitFor(() => guest.state.room === null && guest.state.error !== null);
    expect(guest.state.error).toMatch(/luoja sulki huoneen/);
  });

  it('isännän viestit kulkevat vieraan omalla kanavalla eivätkä monistu muille vieraille', async () => {
    const log: Sent[] = [];
    const channels = createMockBus(log);
    const hostStore = memoryStore(), aStore = memoryStore(), bStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 10 }) });
    const a = new LobbyClient({ store: aStore, connect: createSupabaseTransport({ channels, store: aStore, flushMs: 10 }) });
    const b = new LobbyClient({ store: bStore, connect: createSupabaseTransport({ channels, store: bStore, flushMs: 10 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    host.setMode('teams');
    await waitFor(() => host.state.room?.mode === 'teams');

    a.join(code, 'Eero', 'noble');
    await waitFor(() => a.state.room !== null);
    b.join(code, 'Iida', 'noble');
    await waitFor(() => [host, a, b].every((c) => c.state.room?.seats.filter((s) => s.kind === 'human').length === 3));

    a.say('Moi kaikki');
    await waitFor(() => b.state.chat.some((c) => c.text === 'Moi kaikki') && host.state.chat.some((c) => c.text === 'Moi kaikki'));

    const room = `peli-room2-${code}`;
    const fromHost = log.filter((s) => s.event === 's2c');
    expect(fromHost.length).toBeGreaterThan(0);
    for (const s of fromHost) {
      expect(s.topic.startsWith(`${room}-`)).toBe(true);
      expect(s.delivered).toBeLessThanOrEqual(1);
    }
    // Huonekanavalla kulkevat vain ilmoittautumiset.
    for (const s of log.filter((x) => x.topic === room)) expect(s.payload.kind).toBe('open');

    host.leave();
    a.leave();
    b.leave();
  });

  it('isäntä kokoaa vieraan kehykset harvempiin viesteihin', async () => {
    const log: Sent[] = [];
    const channels = createMockBus(log);
    const hostStore = memoryStore(), guestStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels, store: hostStore, flushMs: 100 }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels, store: guestStore, flushMs: 100 }) });

    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    guest.join(host.state.room!.code, 'Eero', 'noble');
    await waitFor(() => guest.state.room?.seats.filter((s) => s.kind === 'human').length === 2);
    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => guest.state.game !== null);

    const from = log.length;
    await new Promise((r) => setTimeout(r, 1000));
    const sent = log.slice(from).filter((s) => s.event === 's2c');
    const frames = sent.reduce((n, s) => n + (Array.isArray(s.payload.items) ? s.payload.items.length : 1), 0);
    expect(frames).toBeGreaterThanOrEqual(15); // 20 askelta sekunnissa
    expect(sent.length).toBeLessThanOrEqual(Math.ceil(frames / 1.5));

    // Kaikki askeleet tulevat silti perille järjestyksessä.
    const game = guest.state.game!;
    const ticks: number[] = [];
    while (game.buffered > 0) { game.step(); ticks.push(game.view().tick); }
    expect(ticks.length).toBeGreaterThan(10);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i]).toBe(ticks[i - 1] + 1);

    host.leave();
    guest.leave();
  });
});

describe('luojan paluu Supabasen kautta', () => {
  /** Kanavat, jotka sulkeutuvat kerralla kuin välilehti olisi suljettu. */
  const killable = (bus: ChannelFactory) => {
    const made: BroadcastChannelLike[] = [];
    let dead = false;
    const channels: ChannelFactory = (name) => {
      const ch = bus(name);
      made.push(ch);
      return {
        onBroadcast: (e, cb) => ch.onBroadcast(e, (p) => { if (!dead) cb(p); }),
        subscribe: (cb) => ch.subscribe((st) => { if (!dead) cb(st); }),
        send: (e, p) => { if (!dead) ch.send(e, p); },
        close: () => ch.close(),
      };
    };
    return { channels, kill: () => { dead = true; for (const c of made) c.close(); }, dead: () => dead };
  };
  const frozen = (db: SaveDb, dead: () => boolean): SaveDb => ({
    write: (m, c) => (dead() ? Promise.resolve() : db.write(m, c)), load: (id) => db.load(id), list: () => db.list(), remove: (id) => (dead() ? Promise.resolve() : db.remove(id)),
  });

  it('vieras odottaa, ja palaava luoja jatkaa samaa ottelua samalla koodilla', async () => {
    const bus = createMockBus(), db = memorySaveDb(), old = killable(bus);
    const hostStore = memoryStore(), guestStore = memoryStore();
    const first = createSupabaseHost({ channels: old.channels, flushMs: 10, save: { id: 'sb', restore: false, db: frozen(db, old.dead) } });
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels: bus, store: hostStore, flushMs: 10, host: () => first }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels: bus, store: guestStore, flushMs: 10, noRoomTimeoutMs: 150, openRetryMs: 60 }) });
    host.create('Aino', 'brute', 'small');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    guest.join(code, 'Eero', 'noble');
    await waitFor(() => guest.state.room?.code === code);
    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest.state.game !== null);
    const game = guest.state.game!;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > 30; });

    // Sivu sulkeutuu: vieras saa tiedon, että luoja on poissa, eikä huone lopu.
    first.unload();
    await new Promise((r) => setTimeout(r, 30));
    old.kill();
    host.close();
    await waitFor(() => guest.state.hostAway && guest.state.connection === 'retrying');
    await new Promise((r) => setTimeout(r, 400)); // vieras yrittää turhaan, kun luojaa ei ole
    expect(guest.state).toMatchObject({ error: null, hostAway: true });

    const saved = (await findResumable(db, Date.now(), new Set()))!;
    expect(saved.server).toBe('supabase');
    const store2 = memoryStore();
    const host2 = new LobbyClient({ store: store2, connect: createSupabaseTransport({ channels: bus, store: store2, flushMs: 10 }) });
    host2.restoreHost(saved.token, () => createSupabaseHost({ channels: bus, flushMs: 10, save: { id: saved.id, restore: true, db } }));
    await waitFor(() => host2.state.game !== null, 10_000);
    expect(host2.state.room).toMatchObject({ code, phase: 'match' });
    await waitFor(() => guest.state.connection === 'online' && !guest.state.hostAway, 10_000);
    const tick = game.view().tick;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > tick + 5; }, 10_000);
    expect(guest.state.game).toBe(game);

    host2.leave();
    await waitFor(() => guest.state.room === null);
    expect(guest.state.error).toMatch(/luoja sulki huoneen/);
  }, 30_000);

  /** Luoja ja vieras kesken ottelun. will = luojan sendWill-tiedot järjestyksessä. */
  const inMatch = async () => {
    const bus = createMockBus(), db = memorySaveDb(), old = killable(bus), wills: HostWill[] = [];
    const hostStore = memoryStore(), guestStore = memoryStore();
    const first = createSupabaseHost({ channels: old.channels, flushMs: 10, save: { id: 'sb', restore: false, db: frozen(db, old.dead) }, will: (w) => wills.push(w) });
    const host = new LobbyClient({ store: hostStore, connect: createSupabaseTransport({ channels: bus, store: hostStore, flushMs: 10, host: () => first }) });
    const guest = new LobbyClient({ store: guestStore, connect: createSupabaseTransport({ channels: bus, store: guestStore, flushMs: 10, noRoomTimeoutMs: 150, openRetryMs: 60 }) });
    host.create('Aino', 'brute', 'small');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    guest.join(code, 'Eero', 'noble');
    await waitFor(() => guest.state.room?.code === code);
    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest.state.game !== null);
    const game = guest.state.game!;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > 10; });
    return { bus, db, old, wills, first, host, guest, code };
  };

  it('luoja kertoo vieraiden kanavat ja ottelun tallessa olon sivun sulkeutumisen varalle', async () => {
    const { wills, host, guest, code } = await inMatch();
    const topic = expect.stringMatching(new RegExp(`^peli-room2-${code}-[0-9a-f]{16}$`));
    expect(wills).toContainEqual({ topics: [topic], keep: false }); // huoneessa: huone loppuu luojan mukana
    expect(wills.at(-1)).toEqual({ topics: [topic], keep: true }); // ottelu kesken ja tallessa: vieraat odottavat
    const n = wills.length;
    await new Promise((r) => setTimeout(r, 100));
    expect(wills.length).toBe(n); // ei kerrota uudestaan joka lähetyksellä
    host.leave();
    await waitFor(() => guest.state.room === null);
  });

  it('sulkeutuvan sivun REST-viesti kertoo vieraalle heti, että luoja on poissa', async () => {
    const { bus, old, wills, host, guest } = await inMatch();
    // Sivu sulkeutuu: luojan websocket ja worker eivät ehdi lähettää mitään. Vain pääsäikeen keepalive-pyyntö menee perille.
    old.kill();
    host.close();
    const will = wills.at(-1)!;
    const sent: { url: string; init: RequestInit }[] = [];
    sendWill('https://x.supabase.co/', 'avain', will, ((url: string, init: RequestInit) => { sent.push({ url, init }); return Promise.resolve(new Response(null, { status: 202 })); }) as typeof fetch);
    expect(sent).toHaveLength(1);
    const body = JSON.parse(String(sent[0]!.init.body)) as { messages: { topic: string; event: string; payload: Record<string, unknown> }[] };
    // Supabase välittää viestin kanavan kuuntelijoille kuten websocketin kautta lähetetyn.
    const rest = bus(body.messages[0]!.topic);
    rest.subscribe(() => { for (const m of body.messages) rest.send(m.event, m.payload); });
    const t0 = performance.now();
    await waitFor(() => guest.state.hostAway && guest.state.connection === 'retrying', 2_000);
    expect(performance.now() - t0).toBeLessThan(1_000); // ei hiljaisuusvahdin 16 s
    expect(guest.state.error).toBeNull();
    rest.close();
    guest.leave();
  });

  it('lopullisesti suljettu luojan palvelin ei jää vastaamaan: vieraat odottavat, ja ottelu jää talteen', async () => {
    const { db, first, host, guest } = await inMatch();
    first.close(); // worker: unload final
    await waitFor(() => guest.state.hostAway && guest.state.connection === 'retrying');
    await new Promise((r) => setTimeout(r, 400)); // vieras yrittää uudestaan, eikä suljettu palvelin vastaa
    expect(guest.state).toMatchObject({ connection: 'retrying', hostAway: true, error: null });
    expect((await findResumable(db, Date.now(), new Set()))?.server).toBe('supabase');
    host.close();
    guest.leave();
  });

  // Hiljaiseksi jäänyt luoja
  it('vieras näkee jo muutamassa sekunnissa, että luojaa odotetaan, vaikka yhteys on vielä auki', async () => {
    const { old, host, guest } = await inMatch();
    await new Promise((r) => setTimeout(r, 3_500)); // tavallinen peli: ei turhaa kylttiä
    expect(guest.state.hostQuiet).toBe(false);
    expect(host.state.hostQuiet).toBe(false);
    old.kill(); // luojan sivu katosi sanomatta mitään (kaatui, verkko katkesi, viesti ei mennyt perille)
    const t0 = performance.now();
    await waitFor(() => guest.state.hostQuiet, 5_000);
    expect(performance.now() - t0).toBeLessThan(4_500);
    expect(guest.state).toMatchObject({ connection: 'online', hostAway: false });
    host.close();
    guest.leave();
  }, 20_000);

  it('tauolla luoja ei lähetä näkymiä, joten hiljaisuus ei ole merkki poissaolosta', async () => {
    const { host, guest } = await inMatch();
    guest.pause();
    await waitFor(() => !!guest.state.status?.paused);
    await new Promise((r) => setTimeout(r, 3_500));
    expect(guest.state.hostQuiet).toBe(false);
    host.leave();
    await waitFor(() => guest.state.room === null);
  }, 20_000);
});

describe('sulkeutuvan sivun viesti Supabasen REST-rajapinnan kautta', () => {
  it('willRequest: yksi keepalive-pyyntö kaikille vieraille, luoja poissa tai huone loppui', () => {
    const away = willRequest('https://abc.supabase.co/', 'julkinen', { topics: ['peli-room2-ABCDE-0123456789abcdef', 'peli-room2-ABCDE-fedcba9876543210'], keep: true });
    expect(away.url).toBe('https://abc.supabase.co/realtime/v1/api/broadcast');
    expect(away.init).toMatchObject({ method: 'POST', keepalive: true, headers: { apikey: 'julkinen', 'Content-Type': 'application/json' } });
    expect(away.init.headers).not.toHaveProperty('Authorization'); // julkaistava avain ei kelpaa Bearer-tunnisteeksi
    expect(JSON.parse(String(away.init.body))).toEqual({ messages: [
      { topic: 'peli-room2-ABCDE-0123456789abcdef', event: 's2c', payload: { kind: 'close', code: CLOSE.hostAway }, private: false },
      { topic: 'peli-room2-ABCDE-fedcba9876543210', event: 's2c', payload: { kind: 'close', code: CLOSE.hostAway }, private: false },
    ] });
    const gone = willRequest('https://abc.supabase.co', 'k', { topics: ['t'], keep: false });
    expect(JSON.parse(String(gone.init.body)).messages[0].payload).toEqual({ kind: 'close', code: 1000, gone: true });
  });

  it('sendWill ei lähetä ilman vieraita eikä kaadu, jos pyyntö epäonnistuu', async () => {
    let calls = 0;
    const fail = (() => { calls++; return Promise.reject(new Error('verkko')); }) as typeof fetch;
    sendWill('https://a.supabase.co', 'k', { topics: [], keep: true }, fail);
    expect(calls).toBe(0);
    sendWill('https://a.supabase.co', 'k', { topics: ['t'], keep: true }, fail);
    expect(calls).toBe(1);
    sendWill('https://a.supabase.co', 'k', { topics: ['t'], keep: true }, (() => { throw new Error('sivu sulkeutuu'); }) as typeof fetch);
    await new Promise((r) => setTimeout(r, 0)); // hylätty lupaus ei jää käsittelemättä
  });

  it('pagehide: pääsäie lähettää viestin itse ja sulkee workerin palvelimen, ellei sivu jää bfcacheen', () => {
    const win = new EventTarget(), g = globalThis as { window?: unknown };
    const had = 'window' in g, before = g.window;
    g.window = win;
    try {
      const posted: HostIn[] = [], sent: string[] = [];
      const worker: WorkerLike = { onmessage: null, onerror: null, terminate() {}, postMessage: (m) => void posted.push(m) };
      const link = createHostLink({ kind: 'supabase', url: 'https://a.supabase.co', key: 'k' }, () => worker, () => { throw new Error('ei käytetä'); },
        ((url: string, init: RequestInit) => { sent.push(`${url} ${String(init.body)}`); return Promise.resolve(new Response(null)); }) as typeof fetch);
      const hide = (persisted: boolean): void => void win.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }));
      hide(false);
      expect(sent).toEqual([]); // vieraita ei vielä ole
      const out: HostOut = { t: 'will', will: { topics: ['peli-room2-ABCDE-0123456789abcdef'], keep: true } };
      worker.onmessage!({ data: out });
      hide(true);
      expect(posted.at(-1)).toEqual({ t: 'unload' }); // sivu voi palata bfcachesta: palvelin jää
      hide(false);
      expect(posted.at(-1)).toEqual({ t: 'unload', final: true });
      expect(sent).toHaveLength(2);
      expect(sent[1]).toContain('"code":4010');
      link.close();
    } finally {
      if (had) g.window = before; else delete g.window;
    }
  });
});
