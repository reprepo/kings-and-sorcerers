// Cloudflare-välittäjän testit: sama huonekoodi kuin palvelimella (relay/src/room.ts), yhteydet muistissa.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { enterAsGuest, enterAsHost, fromGuest, fromHost, guestLeft, hostLost, type Line, type Owner, type RoomContext } from '../relay/src/room';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { LobbyClient, type SocketLike, type TokenStore } from '../src/net/client';
import { createHostLink, type HostIn, type HostOut, type WorkerLike } from '../src/net/host-link';
import { createHostSocket, defaultHubOptions, type HostBackend, type HostSocket } from '../src/net/host-socket';
import { Hub } from '../src/server/hub';
import { createRelayHost, createRelayTransport, type RelaySocket } from '../src/net/relay';
import { isRelayCode } from '../src/net/relay-codes';
import { HOST_GRACE_MS, REC, RELAY_CLOSE, packRecords, readRecords } from '../src/net/relay-wire';
import { returningHost, routeByCode, withSpare, type Hosted } from '../src/net/transport';
import { createSaveJournal, findResumable, memorySaveDb, type SaveDb } from '../src/net/host-save';
import type { MatchRecord } from '../src/server/journal';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const memoryStore = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
async function waitFor(cond: () => boolean, ms = 5000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) { if (performance.now() > end) throw new Error('Aikakatkaisu odottaessa tilaa'); await new Promise((r) => setTimeout(r, 10)); }
}

/** Välittäjä muistissa. cut() katkaisee luojan yhteyden kuten verkkokatko. */
function fakeRelay() {
  interface End { line: Line; drop(code: number): void }
  interface Place { host: End | null; guests: Map<number, End>; owner?: Owner; ctx: RoomContext }
  const rooms = new Map<string, Place>(), log = { hostMessages: 0 };
  let skew = 0, next = 1, blocked = false;
  const place = (code: string): Place => {
    let p = rooms.get(code);
    if (!p) {
      const q: Place = { host: null, guests: new Map(), ctx: {
        host: () => q.host?.line ?? null, guest: (id) => q.guests.get(id)?.line ?? null, guests: () => [...q.guests.values()].map((g) => g.line),
        owner: async () => q.owner, setOwner: async (o) => { if (o) q.owner = o; else delete q.owner; }, now: () => Date.now() + skew,
      } };
      rooms.set(code, (p = q));
    }
    return p;
  };
  const dial = (url: string): RelaySocket => {
    const u = new URL(url), p = place(u.pathname.split('/').pop()!), key = u.searchParams.get('host');
    let open = true, inbox: (string | ArrayBuffer)[] = [], onServer: ((d: string | ArrayBuffer) => void) | null = null, onGone = (): void => {};
    let state = 0;
    const s: RelaySocket & { readyState: number } = {
      binaryType: '', bufferedAmount: 0, onmessage: null, onclose: null, get readyState() { return state; },
      send(d) { const copy = typeof d === 'string' ? d : d.slice().buffer; if (key !== null) log.hostMessages++; setTimeout(() => { if (onServer) onServer(copy); else inbox.push(copy); }, 0); }, // ennen sulkemista lähetetty menee perille
      close() { if (open) { open = false; state = 3; setTimeout(() => onGone(), 0); } },
    };
    const end: End = {
      line: {
        send: (d) => { const copy = typeof d === 'string' ? d : new Uint8Array(d instanceof Uint8Array ? d : new Uint8Array(d)).slice().buffer; setTimeout(() => s.onmessage?.({ data: copy }), 0); },
        close: (code) => setTimeout(() => end.drop(code), 0),
      },
      drop: (code) => { if (!open) return; open = false; state = 3; onGone(); s.onclose?.({ code }); },
    };
    const listen = (fn: (d: string | ArrayBuffer) => void): void => { onServer = fn; for (const d of inbox) fn(d); inbox = []; };
    setTimeout(() => void (async () => {
      if (blocked) { end.drop(1006); return; }
      state = 1;
      if (key !== null) {
        if (await enterAsHost(p.ctx, key) !== 'ok') { end.drop(RELAY_CLOSE.taken); return; }
        p.host = end;
        onGone = () => { if (p.host === end) { p.host = null; void hostLost(p.ctx); } };
        listen((d) => void fromHost(p.ctx, d));
        end.line.send('ready');
      } else {
        const entry = await enterAsGuest(p.ctx, u.searchParams.has('again'));
        if (!entry.ok) { if (entry.say) end.line.send(entry.say); end.line.close(entry.close, ''); return; }
        const id = next++;
        p.guests.set(id, end);
        onGone = () => { p.guests.delete(id); guestLeft(p.ctx, id); };
        listen((d) => fromGuest(p.ctx, id, d));
        p.ctx.host()?.send(`+${id}`);
      }
    })(), 0);
    return s;
  };
  return { dial, log, cut: (code: string) => rooms.get(code)!.host!.drop(1006), later: (ms: number) => { skew += ms; }, block: (on: boolean) => { blocked = on; } };
}
const client = (dial: (u: string) => RelaySocket): LobbyClient => { const store = memoryStore(); return new LobbyClient({ store, connect: createRelayTransport({ url: 'https://relay.test', dial, store }) }); };

async function startMatch(dial: (u: string) => RelaySocket): Promise<{ host: LobbyClient; guest: LobbyClient; code: string }> {
  const host = client(dial), guest = client(dial);
  host.create('Aino', 'brute');
  await waitFor(() => host.state.room !== null);
  const code = host.state.room!.code;
  guest.join(code, 'Eero', 'noble');
  await waitFor(() => guest.state.room !== null);
  guest.setReady(true);
  await waitFor(() => host.state.room?.seats[1]?.ready === true);
  host.begin();
  await waitFor(() => host.state.game !== null && guest.state.game !== null);
  return { host, guest, code };
}

describe('Cloudflare-välittäjä', () => {
  it('tietueet säilyvät ja katkennut loppu jää pois', () => {
    const list = [{ to: 4_000_000_000, kind: REC.bytes, body: Uint8Array.of(1, 2, 3) }, { to: 7, kind: REC.text, body: new Uint8Array() }, { to: 8, kind: REC.close, body: Uint8Array.of(3, 232) }];
    const data = packRecords(list);
    expect([...readRecords(data.buffer)]).toEqual(list);
    expect([...readRecords(data.slice(0, -1).buffer)]).toEqual(list.slice(0, 2));
  });

  it('ottelu kulkee läpi, ja luoja lähettää enintään yhden viestin askelta kohti', async () => {
    const relay = fakeRelay(), { host, guest, code } = await startMatch(relay.dial);
    expect(isRelayCode(code)).toBe(true);
    const from = relay.log.hostMessages, tick = guest.state.game!.view().tick;
    await waitFor(() => { while (guest.state.game!.buffered > 0) guest.state.game!.step(); return guest.state.game!.view().tick >= tick + 20; });
    expect(relay.log.hostMessages - from).toBeLessThanOrEqual(24);
    guest.resign();
    await waitFor(() => host.state.end !== null && guest.state.end !== null);
    expect([host.state.end!.result, guest.state.end!.result]).toEqual(['won', 'lost']);
    host.leave();
    await waitFor(() => guest.state.room === null);
    expect(guest.state.error).toBe('Huoneen luoja sulki huoneen.');
  });

  it('luojan verkkokatko ei kaada ottelua: kaveri palaa itsestään', async () => {
    const relay = fakeRelay(), { host, guest, code } = await startMatch(relay.dial);
    relay.cut(code);
    await waitFor(() => guest.state.connection === 'retrying');
    await waitFor(() => guest.state.connection === 'online');
    const game = guest.state.game!, tick = game.view().tick;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > tick + 3; });
    expect(host.state.room?.seats.every((s) => s.connected)).toBe(true);
    host.leave(); guest.leave();
  });

  it('väärä koodi, vanhentunut huone ja tavoittamaton palvelin kerrotaan', async () => {
    const relay = fakeRelay(), lone = client(relay.dial);
    lone.join('ABCDE', 'Eero', 'noble');
    await waitFor(() => lone.state.error !== null);
    expect(lone.state.error).toBe('Tällä koodilla ei löydy huonetta. Tarkista koodi.');
    relay.block(true);
    lone.create('Aino', 'brute');
    await waitFor(() => lone.state.connection === 'off' && lone.state.error !== null);
    expect(lone.state.error).toBe('Palvelimeen ei saada yhteyttä.');
  });

  it('koodia ei voi kaapata: toinen luoja pääsee vasta, kun edellinen on ollut poissa minuutin', async () => {
    let owner: Owner | undefined, now = 0;
    const ctx: RoomContext = { host: () => null, guest: () => null, guests: () => [], owner: async () => owner, setOwner: async (o) => { owner = o ?? undefined; }, now: () => now };
    const a = 'a'.repeat(32), b = 'b'.repeat(32);
    expect(await enterAsHost(ctx, 'lyhyt')).toBe('bad');
    expect(await enterAsHost(ctx, a)).toBe('ok');
    expect(await enterAsHost(ctx, b)).toBe('taken');
    await hostLost(ctx);
    expect(await enterAsHost(ctx, b)).toBe('taken');
    expect(await enterAsGuest(ctx, true)).toEqual({ ok: false, say: null, close: RELAY_CLOSE.absent });
    expect(await enterAsHost(ctx, a)).toBe('ok');
    await hostLost(ctx);
    now = HOST_GRACE_MS + 1;
    expect(await enterAsHost(ctx, b)).toBe('ok');
  });
});

describe('luojan palvelin taustasäikeessä', () => {
  const run = (make: () => WorkerLike, dial: (u: string) => RelaySocket): LobbyClient => {
    const store = memoryStore();
    const host = (): SocketLike => createHostLink({ kind: 'relay', url: 'https://relay.test' }, make, (c) => createRelayHost({ url: c.url, dial }));
    return new LobbyClient({ store, connect: createRelayTransport({ url: 'https://relay.test', dial, store, host }) });
  };
  /** Sama viestien vaihto kuin host-worker.ts, ilman säiettä. */
  const fakeWorker = (dial: (u: string) => RelaySocket): WorkerLike => {
    let s: ReturnType<typeof createRelayHost> | null = null;
    const w: WorkerLike = { onmessage: null, onerror: null, terminate() {}, postMessage(m: HostIn) {
      const say = (data: HostOut): void => void setTimeout(() => w.onmessage?.({ data }), 0);
      setTimeout(() => {
        if (m.t === 'start') { s = createRelayHost({ url: m.config.url, dial }); s.onmessage = (e) => say({ t: 'data', data: e.data }); s.onclose = (e) => say({ t: 'close', code: e.code }); }
        else if (m.t === 'send') s?.send(m.raw); else if (m.t === 'close') { s?.close(); say({ t: 'done' }); } else if (m.t === 'flush') s?.flush(); else s?.unload();
      }, 0);
    } };
    return w;
  };
  it('huone toimii workerin kautta', async () => {
    const relay = fakeRelay(), host = run(() => fakeWorker(relay.dial), relay.dial);
    host.create('Aino', 'brute', 'large', true, true, 'summer', false, 'normal', 'classic', 6);
    await waitFor(() => host.state.room !== null);
    expect(host.state.room).toMatchObject({ mode: 'teams', mapSize: 'large' });
    expect(host.state.room!.seats.map((s) => s.team)).toEqual([0, 0, 1, 1, 0, 1]);
    host.leave();
  });
  it('jos worker ei käynnisty, huone ajetaan pääsäikeessä', async () => {
    const relay = fakeRelay(), host = run(() => { throw new Error('ei workeria'); }, relay.dial), old = console.error;
    console.error = () => {};
    host.create('Aino', 'brute', undefined, undefined, undefined, undefined, undefined, undefined, undefined, 3);
    await waitFor(() => host.state.room !== null);
    console.error = old;
    expect(host.state.room!.seats.map((s) => s.kind)).toEqual(['human', 'open', 'open', 'closed']);
    host.leave();
  });
});

it('yhteys menee sille palvelimelle, jonka luoja valitsi tai koodi kertoo', () => {
  const went: string[] = [], to = (name: string) => () => { went.push(name); return {} as SocketLike; };
  const store = memoryStore();
  let chosen: 'cloudflare' | 'supabase' = 'supabase';
  const connect = routeByCode({ cloudflare: to('cf'), supabase: to('sb') }, () => chosen, store);
  connect({ t: 'create', name: 'a', faction: 'brute' });
  chosen = 'cloudflare';
  connect({ t: 'create', name: 'a', faction: 'brute' });
  connect({ t: 'join', code: 'AXXXX', name: 'a', faction: 'brute' });
  connect({ t: 'join', code: 'XAAAA', name: 'a', faction: 'brute' });
  store.setItem('peli.sb.huone', 'BXXXX');
  connect({ t: 'rejoin', token: 't' });
  expect(went).toEqual(['sb', 'cf', 'cf', 'sb', 'cf']);
});

describe('varapalvelin', () => {
  const both = (main: ReturnType<typeof fakeRelay>, spare: ReturnType<typeof fakeRelay>): LobbyClient => {
    const store = memoryStore(), to = (r: ReturnType<typeof fakeRelay>) => createRelayTransport({ url: 'https://relay.test', dial: r.dial, store });
    return new LobbyClient({ store, connect: withSpare(to(main), to(spare)) });
  };
  it('huone syntyy varapalvelimelle, jos ensisijainen ei vastaa', async () => {
    const main = fakeRelay(), spare = fakeRelay(), host = both(main, spare), guest = client(spare.dial);
    main.block(true);
    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    expect(host.state.error).toBeNull();
    guest.join(host.state.room!.code, 'Eero', 'noble');
    await waitFor(() => guest.state.room !== null);
    host.leave(); guest.leave();
  });
  it('jos kumpikaan ei vastaa, virhe kerrotaan. Auki oleva huone ei vaihda palvelinta', async () => {
    const main = fakeRelay(), spare = fakeRelay(), host = both(main, spare);
    main.block(true); spare.block(true);
    host.create('Aino', 'brute');
    await waitFor(() => host.state.error !== null);
    expect(host.state).toMatchObject({ connection: 'off', error: 'Palvelimeen ei saada yhteyttä.' });
    main.block(false);
    host.create('Aino', 'brute');
    await waitFor(() => host.state.room !== null);
    const { code } = host.state.room!;
    main.cut(code);
    await new Promise((r) => setTimeout(r, 600));
    expect(host.state.room?.code).toBe(code);
    host.leave();
  });
});

describe('hiljainen yhteys', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  const quiet = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let closed = 0;
    const s: SocketLike = { readyState: 1, binaryType: '', onmessage: null, onclose: null, send() {}, close() { closed++; } };
    const c = new LobbyClient({ store: memoryStore(), connect: () => s });
    c.create('Aino', 'brute');
    return { s, c, closed: () => closed };
  };
  it('hiljaiseksi jäänyt yhteys on poikki 16 sekunnin päästä', () => {
    const q = quiet();
    vi.advanceTimersByTime(15_900);
    expect(q.closed()).toBe(0);
    vi.advanceTimersByTime(200);
    expect(q.closed()).toBe(1);
  });
  it('palautuvan ottelun luoja ei katkaise omaa yhteyttään, vaikka huone ei ole vielä auki muille', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
    let closed = 0;
    const backend: HostBackend = { open() {}, close() { closed++; }, unload() {} };
    const s = createHostSocket(new Hub(defaultHubOptions()), backend, 5_000, new Promise<void>(() => {})); // toisto kesken
    const c = new LobbyClient({ store: memoryStore(), connect: () => s });
    c.restoreHost('paikka', () => s);
    vi.advanceTimersByTime(60_000);
    expect(closed).toBe(0);
    expect(c.state.connection).toBe('connecting');
    c.leave();
  });
  it('nukkunut laite ei sulje yhteyttä, ennen kuin palvelin on saanut vastata', () => {
    const q = quiet(), now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + 20_000); // kello kulki, ajastimet eivät
    vi.advanceTimersByTime(16_000);
    expect(q.closed()).toBe(0);
    vi.advanceTimersByTime(16_000); // palvelin ei vastannut herättyäkään
    expect(q.closed()).toBe(1);
  });
});

it('sivun ladannut luoja saa heti tiedon, että oma huone loppui', async () => {
  const relay = fakeRelay(), store = memoryStore();
  store.setItem('peli.verkkopaikka', 'vanha');
  const c = new LobbyClient({ store, connect: createRelayTransport({ url: 'https://relay.test', dial: relay.dial, store }) });
  expect(c.resume()).toBe(true);
  await waitFor(() => c.state.error !== null, 500);
  expect(c.state).toMatchObject({ connection: 'off', error: 'Huonetta ei enää ole.' });
});

describe('luojan paluu', () => {
  /** Tallennus, johon kuollut sivu ei enää kirjoita. */
  const frozen = (db: SaveDb, dead: () => boolean): SaveDb => ({
    write: (m, c) => (dead() ? Promise.resolve() : db.write(m, c)), load: (id) => db.load(id), list: () => db.list(), remove: (id) => (dead() ? Promise.resolve() : db.remove(id)),
  });

  it('luojan sivu sulkeutuu kesken ottelun: hän palaa samaan otteluun, ja vieras jatkaa odotettuaan', async () => {
    const relay = fakeRelay(), db = memorySaveDb(), url = 'https://relay.test';
    let dead = false;
    const deadDial = (u: string): RelaySocket => { if (dead) throw new Error('sivu on suljettu'); return relay.dial(u); };
    const first = createRelayHost({ url, dial: deadDial, save: { id: 'tallennus', restore: false, db: frozen(db, () => dead) } });
    const hostStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createRelayTransport({ url, dial: relay.dial, store: hostStore, host: () => first }) });
    const guest = client(relay.dial);
    host.create('Aino', 'brute', 'small');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    guest.join(code, 'Eero', 'noble');
    await waitFor(() => guest.state.room !== null);
    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest.state.game !== null);
    const game = guest.state.game!;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > 30; });
    const king = game.view().own.find((u) => u.kind === 'commander')!;
    game.command({ unitIds: [king.id], kind: 'move', points: [{ x: king.x + 3, y: king.y + 2 }] });
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > 50; });

    // Sivu sulkeutuu: ottelu on tallessa, joten huonetta ei suljeta.
    first.unload();
    await new Promise((r) => setTimeout(r, 20));
    const tick = (await db.load('tallennus'))!.meta.tick;
    dead = true;
    relay.cut(code);
    host.close();
    await waitFor(() => guest.state.hostAway && guest.state.connection === 'retrying');
    expect(guest.state.error).toBeNull();
    expect(guest.state.game).toBe(game);

    // Sivu avataan uudestaan: sama ottelu palaa samalla koodilla.
    const saved = (await findResumable(db, Date.now(), new Set()))!;
    expect(saved).toMatchObject({ id: 'tallennus', server: 'cloudflare' });
    expect(saved.record.room.code).toBe(code);
    const store2 = memoryStore();
    const host2 = new LobbyClient({ store: store2, connect: createRelayTransport({ url, dial: relay.dial, store: store2 }) });
    host2.restoreHost(saved.token, () => createRelayHost({ url, dial: relay.dial, save: { id: saved.id, restore: true, db } }));
    await waitFor(() => host2.state.game !== null, 10_000);
    expect(host2.state.room).toMatchObject({ code, phase: 'match' });
    expect(host2.state.game!.view().tick).toBeGreaterThanOrEqual(tick);
    expect(host2.state.game!.view().own.find((u) => u.kind === 'commander')).toBeTruthy();
    await waitFor(() => guest.state.connection === 'online' && !guest.state.hostAway, 10_000);
    expect(guest.state.game).toBe(game); // sama ottelu jatkuu vieraalla
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > tick + 5; }, 10_000);

    // Tarkoituksella poistuva luoja sulkee huoneen, ja tallennus poistuu.
    host2.leave();
    await waitFor(() => guest.state.room === null);
    expect(guest.state.error).toBe('Huoneen luoja sulki huoneen.');
    await waitFor(() => db.metas.size === 0);
  }, 30_000);

  it('luojan oma yhteys katkeaa sivun ollessa auki: tallennus säilyy, vieraat odottavat, ja luoja palaa samaan otteluun', async () => {
    const relay = fakeRelay(), db = memorySaveDb(), url = 'https://relay.test';
    const first = createRelayHost({ url, dial: relay.dial, save: { id: 'tallennus', restore: false, db } });
    const hostStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: createRelayTransport({ url, dial: relay.dial, store: hostStore, host: () => first }) });
    const guest = client(relay.dial);
    host.create('Aino', 'brute', 'small');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    guest.join(code, 'Eero', 'noble');
    await waitFor(() => guest.state.room !== null);
    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest.state.game !== null);
    const game = guest.state.game!;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > 30; });

    // LobbyClient toteaa luojan yhteyden poikki (kuten hiljaisuusvahti): huonetta ei suljeta eikä tallennusta poisteta.
    first.onclose?.({ code: 1006 });
    await waitFor(() => guest.state.hostAway && guest.state.connection === 'retrying');
    expect(guest.state.error).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(db.metas.size).toBe(1);
    const tick = (await db.load('tallennus'))!.meta.tick;
    expect(tick).toBeGreaterThan(30);

    const saved = (await findResumable(db, Date.now(), new Set()))!;
    expect(saved.record.room.code).toBe(code);
    const store2 = memoryStore();
    const host2 = new LobbyClient({ store: store2, connect: createRelayTransport({ url, dial: relay.dial, store: store2 }) });
    host2.restoreHost(saved.token, () => createRelayHost({ url, dial: relay.dial, save: { id: saved.id, restore: true, db } }));
    await waitFor(() => host2.state.game !== null, 10_000);
    expect(host2.state.game!.view().tick).toBeGreaterThanOrEqual(tick);
    await waitFor(() => guest.state.connection === 'online' && !guest.state.hostAway, 10_000);
    expect(guest.state.game).toBe(game);

    host2.leave();
    await waitFor(() => guest.state.room === null);
    await waitFor(() => db.metas.size === 0);
  }, 30_000);

  it('luojan oma yhteys katkeaa sivun ollessa auki: sama välilehti palaa otteluun itse, ilman sivun latausta', async () => {
    const relay = fakeRelay(), db = memorySaveDb(), url = 'https://relay.test';
    const hosted: { now: Hosted | null } = { now: null }, links: HostSocket[] = [];
    const open = (restore: boolean): HostSocket => { const s = createRelayHost({ url, dial: relay.dial, save: { id: 'tallennus', restore, db } }); links.push(s); return s; };
    const hostStore = memoryStore();
    const host = new LobbyClient({ store: hostStore, connect: returningHost(
      createRelayTransport({ url, dial: relay.dial, store: hostStore, host: () => { hosted.now = { server: 'cloudflare', id: 'tallennus' }; return open(false); } }),
      hosted, () => open(true),
    ) });
    const guest = client(relay.dial);
    host.create('Aino', 'brute', 'small');
    await waitFor(() => host.state.room !== null);
    const code = host.state.room!.code;
    guest.join(code, 'Eero', 'noble');
    await waitFor(() => guest.state.room !== null);
    guest.setReady(true);
    await waitFor(() => host.state.room?.seats[1]?.ready === true);
    host.begin();
    await waitFor(() => host.state.game !== null && guest.state.game !== null);
    const game = guest.state.game!, own = host.state.game!;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > 30; });

    links[0]!.onclose?.({ code: 1006 }); // kuten hiljaisuusvahti tai rikkinäinen näkymä
    await waitFor(() => links.length === 2, 5_000);
    await waitFor(() => host.state.connection === 'online' && host.state.game !== null, 10_000);
    expect(host.state).toMatchObject({ error: null, room: { code, phase: 'match' } });
    expect(host.state.game).toBe(own); // sama ottelu jatkuu luojalla
    await waitFor(() => guest.state.connection === 'online' && !guest.state.hostAway, 10_000);
    expect(guest.state.game).toBe(game);
    const tick = game.view().tick;
    await waitFor(() => { while (game.buffered > 0) game.step(); return game.view().tick > tick + 5; }, 10_000);

    host.leave();
    await waitFor(() => guest.state.room === null);
    await waitFor(() => db.metas.size === 0);
  }, 30_000);

  it('vieras odottaa poissa olevaa luojaa kolme minuuttia ja kertoo sitten, ettei hän palannut', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const store = memoryStore();
      store.setItem('peli.verkkopaikka', 'paikka');
      const c = new LobbyClient({ store, connect: () => {
        const s: SocketLike = { readyState: 0, binaryType: '', onmessage: null, onclose: null, send() {}, close() {} };
        setTimeout(() => s.onclose?.({ code: RELAY_CLOSE.absent }), 10);
        return s;
      } });
      c.resume();
      vi.advanceTimersByTime(100);
      expect(c.state).toMatchObject({ connection: 'retrying', hostAway: true });
      vi.advanceTimersByTime(170_000);
      expect(c.state.connection).toBe('retrying');
      vi.advanceTimersByTime(15_000);
      expect(c.state).toMatchObject({ connection: 'off', error: 'Huoneen luoja ei palannut, joten ottelu päättyi.' });
    } finally { vi.useRealTimers(); }
  });

  it('toisen välilehden pyörittämää tai vanhentunutta ottelua ei palauteta', async () => {
    const db = memorySaveDb(), journal = createSaveJournal(db, 'a', { server: 'cloudflare', key: () => 'k' });
    const record = { room: { seats: [{ kind: 'human', token: 't', name: 'A', faction: 'brute' }], host: 0 } } as unknown as MatchRecord;
    journal.begin(record, () => ({ tick: 5, check: '' }));
    journal.end();
    await waitFor(() => db.metas.size === 0);
    journal.begin(record, () => ({ tick: 5, check: '' }));
    await waitFor(() => db.metas.size === 1);
    expect(await findResumable(db, Date.now(), new Set(['peli-isanta-a']))).toBeNull();
    expect((await findResumable(db, Date.now(), new Set()))?.token).toBe('t');
    expect(await findResumable(db, Date.now() + 10 * 60_000, new Set())).toBeNull();
    await waitFor(() => db.metas.size === 0); // vanhentunut poistettiin
    journal.end();
  });
});
