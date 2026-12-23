// Luojan paluu: ottelu rakennetaan uudestaan kirjauksesta (server/journal.ts), ja tuloksen on oltava täsmälleen sama ottelu.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAi } from '../src/ai/index';
import { createSaveJournal, findResumable, memorySaveDb, type SaveDb } from '../src/net/host-save';
import type { ClientMessage, ServerMessage } from '../src/net/protocol';
import { Hub, type Conn } from '../src/server/hub';
import type { SavedImage, SavedMatch } from '../src/server/journal';
import { createMatch } from '../src/sim/game';
import { IMAGE_EVERY } from '../src/server/runner';
import type { MatchHandle, PlayerId } from '../src/sim/types';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** Hub, joka muistaa luomansa ottelut, jotta testi näkee simulaation. */
function makeHub(db: SaveDb, id: string) {
  const matches: MatchHandle[] = [];
  const journal = createSaveJournal(db, id, { server: 'cloudflare', key: () => '0'.repeat(32) });
  const hub = new Hub({
    createMatch: (setup) => { const m = createMatch(setup); matches.push(m); return m; },
    modes: ['duel', 'teams', 'ffa'],
    createAi: (game, level, seed, shift) => { const ai = createAi({ seed, level, shift }); return { think: () => ai.step(game), memory: ai.memory, forget: () => ai.forget() }; },
    journal,
  });
  return { hub, matches, journal };
}

/** Pelaaja ilman verkkoa: viestit suoraan Hubille. */
function player(hub: Hub) {
  const inbox: ServerMessage[] = [];
  let frames = 0;
  const conn: Conn = { send: (d) => { if (typeof d === 'string') inbox.push(JSON.parse(d) as ServerMessage); else frames++; }, close: () => {}, buffered: 0 };
  let link = hub.connect(conn);
  return {
    inbox, get frames() { return frames; },
    send: (m: ClientMessage) => link.message(JSON.stringify(m)),
    drop: () => link.closed(),
    again: () => { link = hub.connect(conn); },
    last: <T extends ServerMessage['t']>(t: T) => [...inbox].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined,
  };
}

/** Kaikkien paikkojen näkymät yhtenä merkkijonona: joukot, rakennukset, varat, kartta ja havainnot. */
function stateOf(m: MatchHandle, seats: number): string {
  const plain = (_k: string, v: unknown): unknown =>
    (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v instanceof Map ? [...v] : v instanceof Set ? [...v] : v);
  return Array.from({ length: seats }, (_, i) => JSON.stringify(m.seat(i as PlayerId).view(), plain)).join('\n');
}
const hashOf = (s: string): string => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16); };

/** Toinen tallennuspaikka samalla sisällöllä, jottei alkuperäisen huoneen sulkeminen poista sitä. */
async function copyOf(db: SaveDb, id: string, image: (im: SavedImage) => SavedImage | null = (im) => im): Promise<SaveDb> {
  const got = (await db.load(id))!, out = memorySaveDb();
  await out.write({ ...got.meta, seq: 1 }, { seq: 0, entries: got.entries }, got.image ? image(got.image) : null);
  return out;
}

const fake = (): void => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] }); };
const STEP_MS = 50; // 20 askelta sekunnissa nopeudella 1

describe('ottelun uudelleentoisto', () => {
  it('kirjauksesta toistettu ottelu on täsmälleen sama: tekoälyt, käskyt, luovutus ja katkokset', async () => {
    fake();
    const db = memorySaveDb(), A = makeHub(db, 'ottelu');
    const host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', players: 4, mapSize: 'small' });
    const code = host.last('room')!.room.code;
    guest.send({ t: 'join', code, name: 'Eero', faction: 'noble' });
    guest.send({ t: 'seat', seat: 2 });
    host.send({ t: 'setSeat', seat: 1, use: 'ai', level: 'normal', faction: 'noble' });
    host.send({ t: 'setSeat', seat: 3, use: 'ai', level: 'hard', faction: 'brute' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    expect(host.last('start')).toBeTruthy();
    const match = A.matches[0]!;
    // Ihmiset käskevät joukkojaan oman näkymänsä perusteella. Paikat: 0 luoja, 1 tekoäly, 2 vieras, 3 tekoäly.
    const act = (who: ReturnType<typeof player>, seat: number, n: number): void => {
      const g = match.seat(seat as PlayerId), v = g.view();
      const main = v.buildings.find((b) => b.kind === 'main' && b.progress === 1);
      const king = v.own.find((u) => u.kind === 'commander'), workers = v.own.filter((u) => u.kind === 'worker');
      if (main && n % 2 === 0) who.send({ t: 'train', buildingId: main.id, kind: 'worker', count: 1 });
      // Kuningas aloittaa päärakennuksen tai maatilan lähimpään sallittuun paikkaan.
      if (king && n % 6 === 0) {
        const kind = main ? 'farm' : 'main';
        for (let r = 3; r < 12; r++) {
          const at = { x: Math.round(v.base.x) + r - 6, y: Math.round(v.base.y) + ((r * 3) % 7) - 3 };
          if (g.canPlace(kind, at) === 'ok') { who.send({ t: 'cmd', spec: { unitIds: [king.id, ...workers.map((u) => u.id)], kind: 'build', points: [at], building: kind } }); break; }
        }
      }
      const unit = v.own[n % Math.max(1, v.own.length)];
      if (unit && n % 6 !== 0) who.send({ t: 'cmd', spec: { unitIds: [unit.id], kind: 'move', points: [{ x: v.base.x + ((n * 7) % 11) - 5, y: v.base.y + ((n * 5) % 9) - 4 }] } });
      // Uudet jonokäskyt: jonon edelle, rakennus pois jonosta ja kuorman palautus.
      if (unit && n % 5 === 2) who.send({ t: 'cmd', spec: { unitIds: [unit.id], kind: 'move', points: [{ x: v.base.x + (n % 5) - 2, y: v.base.y + 4 }], first: true } });
      const plan = v.plannedBuilds?.[0];
      if (plan && n % 7 === 3) who.send({ t: 'cmd', spec: { unitIds: plan.by, kind: 'none', points: [], unqueue: { building: plan.kind, x: plan.x, y: plan.y } } });
      const loaded = workers.filter((u) => u.carrying), digs = v.mines[0];
      if (loaded.length > 0 && n % 3 === 0) who.send({ t: 'cmd', spec: { unitIds: loaded.map((u) => u.id), kind: 'deliver', points: [v.base] } });
      else if (digs && workers.length > 0 && n % 6 === 5) who.send({ t: 'cmd', spec: { unitIds: workers.map((u) => u.id), kind: 'gather', points: [{ x: digs.x + 0.5, y: digs.y + 0.5 }] } });
      if (n % 4 === 1) who.send({ t: 'teamPing', at: { x: v.base.x, y: v.base.y } });
    };
    for (let n = 0; n < 90; n++) {
      await vi.advanceTimersByTimeAsync(20 * STEP_MS);
      act(host, 0, n);
      if (n < 35) act(guest, 2, n + 1);
      if (n === 20) guest.drop(); // katkos pysäyttää ottelun, mutta ei muuta sitä
      if (n === 22) { guest.again(); guest.send({ t: 'rejoin', token: guest.last('joined')!.token }); }
      if (n === 36) guest.send({ t: 'resign' }); // vieras katsoo loppua, tekoäly jatkaa hänen puolellaan
      if (n === 40) host.send({ t: 'pause' });
      if (n === 42) host.send({ t: 'resume' });
    }
    expect(match.tick).toBeGreaterThan(1500);
    expect(match.over).toBe(false);
    A.journal.flush();
    await vi.advanceTimersByTimeAsync(0);
    const tick = match.tick, before = stateOf(match, 4);
    const saved = (await db.load('ottelu'))!;
    expect(saved.meta.tick).toBe(tick);
    expect(saved.entries.some((e) => e[2] === 'resign')).toBe(true);
    expect(saved.entries.filter((e) => e[2].startsWith('{"t":"cmd"')).length).toBeGreaterThan(40);
    expect(saved.meta.token).toBe(host.last('joined')!.token);

    // Luojan sivu sulkeutuu: uusi Hub rakentaa ottelun tallennuksesta.
    const B = makeHub(await copyOf(db, 'ottelu'), 'ottelu');
    A.hub.dispose();
    const loaded = (await B.journal.load())!;
    const warn = vi.spyOn(console, 'warn');
    const t0 = process.hrtime.bigint();
    const done = B.hub.restore(loaded as SavedMatch);
    let ok: boolean | null = null;
    void done.then((v) => { ok = v; });
    while (ok === null) await vi.advanceTimersByTimeAsync(1);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    console.log(`Uudelleentoisto: ${tick} askelta ${ms.toFixed(0)} ms (${(ms / tick).toFixed(2)} ms/askel)`);
    expect(ok).toBe(true);
    const again = B.matches[0]!;
    expect(again.tick).toBe(tick);
    expect(hashOf(stateOf(again, 4))).toBe(hashOf(before));
    expect(stateOf(again, 4) === before).toBe(true);
    expect(warn).not.toHaveBeenCalled();

    // Pelaajat palaavat samoilla tunnuksilla, ja ottelu jatkuu.
    const host2 = player(B.hub), guest2 = player(B.hub);
    host2.send({ t: 'rejoin', token: saved.meta.token });
    guest2.send({ t: 'rejoin', token: guest.last('joined')!.token });
    expect(host2.last('joined')).toBeTruthy();
    expect(host2.last('start')).toMatchObject({ seat: 0, match: 1 });
    expect(guest2.last('eliminated')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(10 * STEP_MS);
    expect(again.tick).toBeGreaterThan(tick);
    expect(host2.frames).toBeGreaterThan(1);
    B.hub.dispose();
  }, 120_000);

  it('palautus alkaa viimeisestä kuvasta, ja sama ottelu syntyy myös alusta toistaen ja rikkinäisen kuvan jälkeen', async () => {
    fake();
    const db = memorySaveDb(), A = makeHub(db, 'kuva'), host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', players: 4, mapSize: 'small' });
    guest.send({ t: 'join', code: host.last('room')!.room.code, name: 'Eero', faction: 'noble' });
    guest.send({ t: 'seat', seat: 2 });
    host.send({ t: 'setSeat', seat: 1, use: 'ai', level: 'hard', faction: 'noble' });
    host.send({ t: 'setSeat', seat: 3, use: 'ai', level: 'hard', faction: 'brute' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    const match = A.matches[0]!, order = (n: number): void => {
      const v = match.seat(0).view(), u = v.own[n % v.own.length]!;
      host.send({ t: 'cmd', spec: { unitIds: [u.id], kind: 'move', points: [{ x: v.base.x + (n % 9) - 4, y: v.base.y + (n % 5) - 2 }] } });
    };
    for (let n = 0; n < 75; n++) { await vi.advanceTimersByTimeAsync(20 * STEP_MS); order(n); if (n === 20) guest.send({ t: 'resign' }); }
    await vi.advanceTimersByTimeAsync(2 * STEP_MS); // viimeinenkin käsky ehtii kirjaukseen
    A.journal.flush();
    await vi.advanceTimersByTimeAsync(0);
    const tick = match.tick, saved = (await db.load('kuva'))!, start = saved.image!.tick;
    expect(start).toBe(Math.floor((tick - 1) / IMAGE_EVERY) * IMAGE_EVERY);
    const damaged = (im: SavedImage): SavedImage => ({ ...im, check: 'väärä' });
    // Kuva avautuu, mutta ottelu kulkee siitä eri tavalla: yksi tekoäly ei enää ajattele.
    const drifted = (im: SavedImage): SavedImage => ({ ...im, seats: im.seats.map((x, i) => (i === 1 ? { ...x, gone: true } : x)) });
    const copies = [await copyOf(db, 'kuva'), await copyOf(db, 'kuva', () => null), await copyOf(db, 'kuva', damaged), await copyOf(db, 'kuva', drifted)];
    for (let n = 0; n < 20; n++) await vi.advanceTimersByTimeAsync(20 * STEP_MS); // alkuperäinen jatkuu ilman käskyjä yli seuraavan kuvan
    const end = match.tick, after = stateOf(match, 4);
    expect(Math.floor(end / IMAGE_EVERY)).toBeGreaterThan(Math.floor(tick / IMAGE_EVERY));
    A.hub.dispose();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), made: number[] = [];
    for (const copy of copies) {
      warn.mockClear();
      const B = makeHub(copy, 'kuva'), back = player(B.hub);
      let ok: boolean | null = null;
      void B.hub.restore((await B.journal.load())!).then((v) => { ok = v; });
      back.send({ t: 'rejoin', token: saved.meta.token }); // odottaja ei jää jälkeen, vaikka palautus aloitettaisiin alusta
      while (ok === null) await vi.advanceTimersByTimeAsync(1);
      expect(ok).toBe(true);
      const again = B.matches.at(-1)!;
      made.push(B.matches.length);
      if (copy === copies[0] || copy === copies[1]) expect(warn).not.toHaveBeenCalled();
      for (let i = 0; again.tick < end && i < 60_000; i++) await vi.advanceTimersByTimeAsync(1);
      expect(back.frames).toBeGreaterThan(1);
      expect(again.tick).toBe(end);
      expect(hashOf(stateOf(again, 4))).toBe(hashOf(after));
      B.hub.dispose();
    }
    expect(made).toEqual([1, 1, 2, 2]); // rikkinäinen kuva: toinen, alusta toistettu ottelu
  }, 120_000);

  it('jos kuva ei mahdu tallennuspaikkaan, kirjaus jatkuu ilman kuvia', async () => {
    fake();
    const db = memorySaveDb(), write = db.write.bind(db);
    let tried = 0;
    db.write = async (meta, chunk, image) => { if (image) { tried++; throw new Error('tila loppui'); } await write(meta, chunk); };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const A = makeHub(db, 'täynnä'), host = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
    host.send({ t: 'setSeat', seat: 1, use: 'ai', level: 'normal', faction: 'noble' });
    host.send({ t: 'begin' });
    await vi.advanceTimersByTimeAsync((2 * IMAGE_EVERY + 40) * STEP_MS);
    const saved = (await db.load('täynnä'))!;
    expect(tried).toBe(1);
    expect(A.journal.live).toBe(true);
    expect(saved.image).toBeUndefined();
    expect(saved.meta.tick).toBeGreaterThan(2 * IMAGE_EVERY);
    A.hub.dispose();
  }, 60_000);

  it('tauolla ollut ottelu palaa tauolle, ja käytetyt tauot pysyvät käytettyinä', async () => {
    fake();
    const db = memorySaveDb(), A = makeHub(db, 'tauko');
    const host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
    guest.send({ t: 'join', code: host.last('room')!.room.code, name: 'Eero', faction: 'noble' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    await vi.advanceTimersByTimeAsync(100 * STEP_MS);
    for (let i = 0; i < 3; i++) { host.send({ t: 'pause' }); await vi.advanceTimersByTimeAsync(100); host.send({ t: 'resume' }); await vi.advanceTimersByTimeAsync(100); }
    guest.send({ t: 'pause' });
    await vi.advanceTimersByTimeAsync(10); // tauko tallentuu heti, ei vasta sekunnin välein
    const tick = A.matches[0]!.tick, tokens = [host, guest].map((p) => p.last('joined')!.token);
    const B = makeHub(await copyOf(db, 'tauko'), 'tauko');
    A.hub.dispose();
    let ok: boolean | null = null;
    void B.hub.restore((await B.journal.load())!).then((v) => { ok = v; });
    while (ok === null) await vi.advanceTimersByTimeAsync(1);
    const h = player(B.hub), g = player(B.hub);
    h.send({ t: 'rejoin', token: tokens[0]! });
    g.send({ t: 'rejoin', token: tokens[1]! });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(B.matches[0]!.tick).toBe(tick);
    g.send({ t: 'resume' });
    await vi.advanceTimersByTimeAsync(1_000);
    const later = B.matches[0]!.tick;
    expect(later).toBeGreaterThan(tick);
    h.send({ t: 'pause' }); // tauot on jo käytetty
    await vi.advanceTimersByTimeAsync(1_000);
    expect(B.matches[0]!.tick).toBeGreaterThan(later);
    B.hub.dispose();
  }, 60_000);

  it('pitkän palautuksen aikana tallennus ei vanhene, eikä poistettu tallennus palaa', async () => {
    fake();
    const db = memorySaveDb(), A = makeHub(db, 'hidas');
    const host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
    guest.send({ t: 'join', code: host.last('room')!.room.code, name: 'Eero', faction: 'noble' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    await vi.advanceTimersByTimeAsync(3_000);
    A.journal.flush();
    await vi.advanceTimersByTimeAsync(0);
    const copy = await copyOf(db, 'hidas'), C = makeHub(copy, 'hidas');
    A.hub.dispose();
    expect(await C.journal.load()).toBeTruthy(); // toisto ei valmistu
    await vi.advanceTimersByTimeAsync(400_000);
    expect(await findResumable(copy, Date.now(), new Set())).toBeTruthy();
    await copy.remove('hidas');
    await vi.advanceTimersByTimeAsync(100_000);
    expect(await copy.list()).toEqual([]);
    C.journal.end();
  }, 60_000);

  it('kaikki kaikkia vastaan: pudonnut pelaaja katsoo, ja toisto on sama', async () => {
    fake();
    const db = memorySaveDb(), A = makeHub(db, 'ffa');
    const host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
    host.send({ t: 'mode', mode: 'ffa' });
    guest.send({ t: 'join', code: host.last('room')!.room.code, name: 'Eero', faction: 'noble' });
    host.send({ t: 'setSeat', seat: 2, use: 'ai', level: 'normal', faction: 'noble' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    const match = A.matches[0]!;
    await vi.advanceTimersByTimeAsync(300 * STEP_MS);
    guest.send({ t: 'resign' });
    await vi.advanceTimersByTimeAsync(20 * STEP_MS);
    guest.send({ t: 'spectate', mode: 'omniscient' });
    await vi.advanceTimersByTimeAsync(300 * STEP_MS);
    A.journal.flush();
    await vi.advanceTimersByTimeAsync(0);
    const tick = match.tick, before = stateOf(match, 3), B = makeHub(await copyOf(db, 'ffa'), 'ffa');
    A.hub.dispose();
    const warn = vi.spyOn(console, 'warn');
    let ok: boolean | null = null;
    void B.hub.restore((await B.journal.load())!).then((v) => { ok = v; });
    while (ok === null) await vi.advanceTimersByTimeAsync(1);
    expect(ok).toBe(true);
    expect(B.matches[0]!.tick).toBe(tick);
    expect(stateOf(B.matches[0]!, 3) === before).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    B.hub.dispose();
  }, 60_000);

  it('jokainen askel tallentuu heti: kaatuessa menetetään enintään viimeinen askel', async () => {
    fake();
    const inner = memorySaveDb();
    let writes = 0;
    const db: SaveDb = { ...inner, write: (m, c) => { writes++; return inner.write(m, c); } };
    const A = makeHub(db, 'heti');
    const host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
    guest.send({ t: 'join', code: host.last('room')!.room.code, name: 'Eero', faction: 'noble' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    const match = A.matches[0]!;
    await vi.advanceTimersByTimeAsync(100 * STEP_MS);
    expect(writes).toBeGreaterThanOrEqual(90); // noin kerran askeleessa, ei sekunnin välein
    const king = match.seat(1 as PlayerId).view().own.find((u) => u.kind === 'commander')!;
    guest.send({ t: 'cmd', spec: { unitIds: [king.id], kind: 'move', points: [{ x: king.x + 2, y: king.y + 1 }] } });
    await vi.advanceTimersByTimeAsync(STEP_MS);
    // Sivu kaatuu tässä: flushia ei kutsuta, silti tallennus on ajan tasalla.
    const saved = (await db.load('heti'))!;
    expect(saved.meta.tick).toBe(match.tick);
    expect(saved.entries.some((e) => e[2].startsWith('{"t":"cmd"'))).toBe(true);
    A.hub.dispose();
  }, 60_000);

  it('hidas tallennus ei kasaa kirjoituksia: kesken olevan aikana kertyneet askeleet tallentuvat yhtenä palana ehjinä', async () => {
    fake();
    const inner = memorySaveDb(), ticks: number[] = [];
    let open: () => void = () => {};
    const gate = new Promise<void>((ok) => { open = ok; });
    const db: SaveDb = { ...inner, write: async (m, c) => { ticks.push(m.tick); await gate; await inner.write(m, c); } };
    const A = makeHub(db, 'hidas2');
    const host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
    guest.send({ t: 'join', code: host.last('room')!.room.code, name: 'Eero', faction: 'noble' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    const match = A.matches[0]!;
    for (let n = 0; n < 40; n++) {
      await vi.advanceTimersByTimeAsync(5 * STEP_MS);
      const v = match.seat(1 as PlayerId).view(), u = v.own[n % v.own.length]!;
      guest.send({ t: 'cmd', spec: { unitIds: [u.id], kind: 'move', points: [{ x: v.base.x + (n % 5) - 2, y: v.base.y + (n % 3) - 1 }] } });
    }
    expect(ticks).toEqual([0]); // ensimmäinen kirjoitus on yhä kesken
    const at = match.tick;
    open();
    await vi.advanceTimersByTimeAsync(0);
    expect(ticks.slice(0, 2)).toEqual([0, at]); // kaikki kertynyt yhdellä kirjoituksella
    await vi.advanceTimersByTimeAsync(20 * STEP_MS);
    const tick = match.tick, before = stateOf(match, 2);
    const saved = (await db.load('hidas2'))!;
    expect(saved.meta.tick).toBe(tick);
    expect(saved.entries.filter((e) => e[2].startsWith('{"t":"cmd"')).length).toBe(40);
    const B = makeHub(await copyOf(db, 'hidas2'), 'hidas2');
    A.hub.dispose();
    let ok: boolean | null = null;
    void B.hub.restore((await B.journal.load())!).then((v) => { ok = v; });
    while (ok === null) await vi.advanceTimersByTimeAsync(1);
    expect(ok).toBe(true);
    expect(stateOf(B.matches[0]!, 2) === before).toBe(true);
    B.hub.dispose();
  }, 60_000);

  it('palaava pelaaja näkee edistymisen, ja toiston aikana tullut luovutus tehdään sen jälkeen', async () => {
    fake();
    const db = memorySaveDb(), A = makeHub(db, 'x');
    const host = player(A.hub), guest = player(A.hub);
    host.send({ t: 'create', name: 'Aino', faction: 'brute', mapSize: 'small' });
    guest.send({ t: 'join', code: host.last('room')!.room.code, name: 'Eero', faction: 'noble' });
    guest.send({ t: 'ready', ready: true });
    host.send({ t: 'begin' });
    await vi.advanceTimersByTimeAsync(400 * STEP_MS);
    A.journal.flush();
    await vi.advanceTimersByTimeAsync(0);
    const B = makeHub(await copyOf(db, 'x'), 'x');
    A.hub.dispose();
    const loaded = (await B.journal.load())!;
    // Toisto etenee pätkissä: kello liikkuu joka askeleella, jotta pätkä loppuu.
    let fakeNow = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (fakeNow += 2));
    let ok: boolean | null = null;
    void B.hub.restore(loaded).then((v) => { ok = v; });
    const guest2 = player(B.hub);
    guest2.send({ t: 'rejoin', token: guest.last('joined')!.token });
    guest2.send({ t: 'resign' }); // tehdään vasta, kun ottelu kulkee
    expect(guest2.last('joined')).toBeTruthy();
    while (ok === null) await vi.advanceTimersByTimeAsync(1);
    vi.mocked(performance.now).mockRestore();
    const progress = guest2.inbox.flatMap((m) => (m.t === 'status' && m.status.restoring !== undefined ? [m.status.restoring] : []));
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.at(-1)).toBeLessThanOrEqual(1);
    // Luoja ei ole vielä palannut, mutta hänen odotusaikansa alkaa vasta, kun ottelu kulkee: siihen asti ei näytetä "0 s".
    const statuses = guest2.inbox.flatMap((m) => (m.t === 'status' ? [m.status] : []));
    expect(statuses.filter((s) => s.restoring !== undefined).flatMap((s) => s.waiting)).toEqual([]);
    expect(guest2.last('over')!.end).toMatchObject({ reason: 'resign', result: 'lost' });
    B.hub.dispose();
  }, 60_000);
});

// Mittaus, ajetaan erikseen (MITTAA_KUVATTA=1 toistaa alusta): MITTAA_TOISTO=12 npx vitest run tests/host-replay.test.ts --maxWorkers=1 --silent=false
// Luoja ja kolme vaikeaa tekoälyä keskikokoisella kartalla annetun määrän minuutteja, sitten sama ottelu toistetaan.
describe.runIf(process.env.MITTAA_TOISTO)('uudelleentoiston nopeus', () => {
  it('pitkä ottelu toistetaan, ja aika kerrotaan', async () => {
    fake();
    const db = memorySaveDb(), A = makeHub(db, 'm'), host = player(A.hub);
    host.send({ t: 'create', name: 'A', faction: 'brute', players: 4, mapSize: 'medium' });
    for (const seat of [1, 2, 3]) host.send({ t: 'setSeat', seat, use: 'ai', level: 'hard', faction: seat % 2 ? 'noble' : 'brute' });
    host.send({ t: 'begin' });
    const minutes = Number(process.env.MITTAA_TOISTO);
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < minutes * 60; i++) await vi.advanceTimersByTimeAsync(1000);
    const live = Number(process.hrtime.bigint() - t0) / 1e6;
    if (!A.journal.live) { console.log(`ottelu päättyi ennen aikaa: askel ${A.matches[0]!.tick}, ohi ${A.matches[0]!.over}`); return; }
    A.journal.flush();
    await vi.advanceTimersByTimeAsync(0);
    const alku = process.env.MITTAA_KUVATTA, tick = A.matches[0]!.tick, B = makeHub(await copyOf(db, 'm', (im) => (alku ? null : im)), 'm');
    A.hub.dispose();
    const saved = (await B.journal.load())!;
    const t1 = process.hrtime.bigint();
    let ok: boolean | null = null;
    void B.hub.restore(saved).then((v) => { ok = v; });
    while (ok === null) await vi.advanceTimersByTimeAsync(1);
    const ms = Number(process.hrtime.bigint() - t1) / 1e6;
    console.log(`${tick} askelta, ${alku ? 'alusta' : `kuvasta ${saved.image?.tick}`}: ottelu ${(live / tick).toFixed(2)} ms/askel, toisto ${ms.toFixed(0)} ms (${(ms / tick).toFixed(2)} ms/askel)`);
    expect(ok).toBe(true);
    expect(B.matches[0]!.tick).toBe(tick);
    B.hub.dispose();
  }, 1_800_000);
});
