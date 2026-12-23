// Huoneet ja ottelu oikean WebSocketin yli: kaksi selainta ja palvelin samassa prosessissa.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LANG, netErrorText, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { WebSocket as Raw } from 'ws';
import { LobbyClient, type TokenStore } from '../src/net/client';
import { ViewDecoder, unpack } from '../src/net/codec';
import { FRAME, LIMITS, type ServerMessage } from '../src/net/protocol';
import { Hub } from '../src/server/hub';
import { startHost, type Host, type HostOptions } from '../src/server/host';
import type { MatchLike } from '../src/server/runner';
import { createMatch } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { MAP_SIZES, type GameView, type MapSizeKey, type MatchSetup, type PlayerId } from '../src/sim/types';

const hosts: Host[] = [], clients: LobbyClient[] = [], raws: Raw[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const r of raws.splice(0)) r.terminate();
  for (const h of hosts.splice(0)) await h.close();
  vi.restoreAllMocks();
});

const host = async (o: Partial<HostOptions> = {}): Promise<Host> => {
  const h = await startHost({ port: 0, address: '127.0.0.1', dist: null, createMatch, ...o });
  hosts.push(h);
  return h;
};
const memory = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
const client = (h: Host, store: TokenStore = memory()): LobbyClient => {
  const c = new LobbyClient({ url: `ws://127.0.0.1:${h.port}/ws`, store });
  clients.push(c);
  return c;
};
async function until(cond: () => unknown, what: string, ms = 5000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`Ei tapahtunut ajoissa: ${what}`);
    await new Promise((ok) => setTimeout(ok, 5));
  }
}
const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
/** Katkaisee yhteyden kuin verkko olisi pudonnut. */
const cut = (c: LobbyClient): void => (c as unknown as { ws: WebSocket }).ws.close();

/** Kaksi pelaajaa samassa huoneessa. */
async function pair(h: Host, mapSize?: MapSizeKey): Promise<[LobbyClient, LobbyClient]> {
  const a = client(h), b = client(h);
  a.create('Aino', 'brute', mapSize);
  await until(() => a.state.room, 'huone');
  b.join(a.state.room!.code.toLowerCase(), 'Eero', 'noble');
  await until(() => a.state.room!.seats.every((s) => s.kind === 'human') && b.state.room, 'toinen pelaaja');
  return [a, b];
}
/** Odotushuoneessa toinen kertoo olevansa valmis ja luoja aloittaa. Ottelun jälkeen uusinta alkaa, kun molemmat pyytävät sitä. */
async function begin(a: LobbyClient, b: LobbyClient): Promise<void> {
  const old = a.state.game;
  if (a.state.room!.phase === 'over') { a.setReady(true); b.setReady(true); }
  else {
    const [lead, other] = a.state.room!.seats[a.state.room!.you]!.host ? [a, b] : [b, a];
    other.setReady(true);
    await until(() => lead.state.room!.seats[other.state.room!.you]?.ready, 'valmis');
    lead.begin();
  }
  await until(() => a.state.game && a.state.game !== old && b.state.game && a.state.status && b.state.status, 'ottelu');
}
const king = (v: GameView) => v.own.find((u) => u.kind === 'commander')!;
const drain = (c: LobbyClient): GameView => { const g = c.state.game!; for (let v; v !== g.view();) { v = g.view(); g.step(); } return g.view(); };

describe('raskaat käskyt', () => {
  it('toistetut suuret käskyt hylätään, mutta yksi pitkä jono ja pitkä muuri menevät läpi', () => {
    const inbox: string[] = [], hub = new Hub({ createMatch });
    const link = hub.connect({ send: (d) => { if (typeof d === 'string') inbox.push(d); }, close: () => {}, buffered: 0 });
    const slow = (): number => inbox.filter((d) => d.includes('"slow"')).length;
    const p = { x: 5, y: 5 }, wall = { unitIds: [1], kind: 'build', building: 'wall', points: Array.from({ length: LIMITS.points }, () => p) };
    const long = { unitIds: [1], kind: 'move', points: [p], then: Array.from({ length: LIMITS.steps }, () => ({ kind: 'move', points: [p] })) };
    link.message(JSON.stringify({ t: 'cmd', spec: wall })); link.message(JSON.stringify({ t: 'cmd', spec: long }));
    expect(slow()).toBe(0);
    for (let i = 0; i < 5; i++) link.message(JSON.stringify({ t: 'cmd', spec: long }));
    expect(slow()).toBe(1); // kerrotaan kerran
    hub.dispose();
  });
});

describe('odotushuone', () => {
  it('kartan koodin vaihto ja heti aloitus: luoja kuulee, että muut eivät ole valmiita', async () => {
    const h = await host(), [a, b] = await pair(h);
    b.setReady(true);
    await until(() => a.state.room!.seats[1]!.ready, 'valmis');
    a.setSeed('uusi'); a.begin();
    await until(() => a.state.error, 'virhe');
    expect(a.state.error).toBe(netErrorText('notReady'));
    expect(a.state.room!.phase).toBe('lobby');
  });

  it('koodilla liitytään, asetukset näkyvät kaikille, ja vain luoja muuttaa niitä', async () => {
    const h = await host(), [a, b] = await pair(h, 'large');
    expect(a.state.room!.code).toMatch(/^[ABCDEFHJKLMNPRTUVWXY]{5}$/);
    expect(a.state.room!.mapSize).toBe('large');
    expect(b.state.room!.mapSize).toBe('large');
    expect(a.state.room!.teamSpawn).toBe('sides');
    expect(a.state.room!.seats.map((s) => [s.team, s.name, s.faction, s.host, s.ready])).toEqual([[0, 'Aino', 'brute', true, true], [1, 'Eero', 'noble', false, false]]);
    expect([a.state.room!.you, b.state.room!.you]).toEqual([0, 1]);
    a.setSpeed(1.5); a.setSeed('salainen'); b.setFaction('brute'); b.setName('Ville');
    await until(() => b.state.room!.seats[1].name === 'Ville' && a.state.room!.seats[1].name === 'Ville', 'nimi');
    expect(b.state.room).toMatchObject({ speed: 1.5, seed: null, customSeed: true });
    expect(a.state.room).toMatchObject({ speed: 1.5, seed: 'salainen' });
    b.setSpeed(2);
    await until(() => b.state.error, 'kielto');
    expect(a.state.room!.speed).toBe(1.5);
    b.clearError();
    b.setMapSize('small');
    await until(() => b.state.error, 'kielto mapSize');
    expect(a.state.room!.mapSize).toBe('large');
    b.clearError();
    b.setTeamSpawn('random');
    await until(() => b.state.error, 'kielto teamSpawn');
    expect(a.state.room!.teamSpawn).toBe('sides');
    b.setReady(true);
    await until(() => a.state.room!.seats[1].ready, 'valmis');
    a.setSpeed(1); // asetelma muuttui, joten valmius raukeaa
    await until(() => !b.state.room!.seats[1].ready, 'valmius raukesi');
    b.setReady(true);
    await until(() => a.state.room!.seats[1].ready, 'valmis 2');
    a.setMapSize('huge');
    await until(() => b.state.room!.mapSize === 'huge' && !b.state.room!.seats[1].ready, 'mapSize ja valmius raukesi');
    expect(a.state.room!.mapSize).toBe('huge');
    b.setReady(true);
    await until(() => a.state.room!.seats[1].ready, 'valmis 3');
    a.setTeamSpawn('random');
    await until(() => b.state.room!.teamSpawn === 'random' && !b.state.room!.seats[1].ready, 'teamSpawn ja valmius raukesi');
    expect(a.state.room!.teamSpawn).toBe('random');
    a.setMode('teams'); a.setAi(1, 'easy', 'brute');
    await until(() => a.state.error, 'ei tuettu');
    expect(a.state.room!.mode).toBe('duel');
  });

  it('vain luoja aloittaa ottelun, ja vasta kun muut ovat valmiita', async () => {
    const h = await host(), [a, b] = await pair(h);
    a.begin();
    await until(() => a.state.error, 'toinen ei ole valmis');
    a.clearError();
    b.setReady(true);
    await until(() => a.state.room!.seats[1].ready, 'valmis');
    await sleep(50);
    expect(a.state.game).toBeNull(); // kaikkien valmius ei yksin aloita ottelua
    b.begin();
    await until(() => b.state.error, 'vain luoja');
    expect(a.state.room!.phase).toBe('lobby');
    a.begin();
    await until(() => a.state.game && b.state.game, 'ottelu');
  });

  it('täysi, väärä koodi, poistuminen ja luojan vaihtuminen', async () => {
    const h = await host(), [a, b] = await pair(h), c = client(h), code = a.state.room!.code;
    c.join(code, 'Kolmas', 'brute');
    await until(() => c.state.error, 'täynnä');
    expect(c.state).toMatchObject({ connection: 'off', room: null, error: 'Huone on täynnä.' });
    c.join('XXXXX', 'Kolmas', 'brute');
    await until(() => c.state.error?.includes('koodilla'), 'väärä koodi');
    a.setSeed('salainen');
    a.leave();
    await until(() => b.state.room!.seats[0].kind === 'open', 'poistuminen');
    expect(b.state.room).toMatchObject({ seed: null, customSeed: true });
    expect(b.state.room!.seats[1].host).toBe(true);
    expect(a.state.room).toBeNull();
    expect(a.canResume).toBe(false);
    b.takeSeat(0);
    await until(() => b.state.room!.you === 0, 'paikan vaihto');
    c.join(code, 'Kolmas', 'brute');
    await until(() => c.state.room, 'vapautunut paikka');
  });

  it('tyhjä huone poistuu, ja huoneiden määrä on rajattu', async () => {
    const h = await host({ emptyRoomMs: 60, maxRooms: 1 }), a = client(h), b = client(h);
    a.create('Aino', 'brute');
    await until(() => a.state.room, 'huone');
    b.create('Eero', 'brute');
    await until(() => b.state.error, 'liikaa huoneita');
    expect(h.hub.roomCount).toBe(1);
    const token = a.canResume;
    a.close();
    expect(token && a.canResume).toBe(true);
    await until(() => h.hub.roomCount === 0, 'siivous');
    a.resume();
    await until(() => a.state.error, 'huone poistunut');
    expect(a.canResume).toBe(false);
  });

  it('neljä paikkaa ja tekoäly toimivat, kun palvelin osaa ne', async () => {
    const setups: MatchSetup[] = [], thoughts = [0, 0];
    const h = await host({
      modes: ['duel', 'teams'], createAi: (_, level) => ({ think: () => { thoughts[level === 'hard' ? 1 : 0]++; } }),
      createMatch: (s) => { setups.push(s); const m = createMatch({ ...s, players: [s.players[0], s.players[2]] }); return { step: () => m.step(), seat: (id) => m.seat((id >> 1) as PlayerId), get tick() { return m.tick; }, get over() { return m.over; } }; },
    });
    const a = client(h);
    a.create('Aino', 'brute');
    await until(() => a.state.room, 'huone');
    a.setMode('teams'); a.setAi(1, 'easy', 'noble'); a.setAi(2, 'hard', 'brute'); a.setAi(3, 'normal', 'brute');
    await until(() => a.state.room!.seats.length === 4 && a.state.room!.seats.every((s) => s.kind !== 'open'), 'paikat');
    a.begin();
    await until(() => a.state.game && thoughts[1] > 2, 'tekoäly pelaa');
    expect(setups[0].players.map((p) => [p.team, p.faction])).toEqual([[0, 'brute'], [0, 'noble'], [1, 'brute'], [1, 'brute']]);
  });
});

/** Ottelu, jossa yksi palvelimen askel on monta pelin askelta, jotta koko peli mahtuu testiin. */
const fast = (n: number) => (s: MatchSetup): MatchLike => {
  const m = createMatch(s);
  return { step: () => { for (let i = 0; i < n; i++) m.step(); }, seat: (id) => m.seat(id), get tick() { return m.tick; }, get over() { return m.over; } };
};

describe('ottelu verkon yli', () => {
  it('koko ottelu: kuninkaat kohtaavat, toinen voittaa, ja totuus paljastuu molemmille', async () => {
    const h = await host({ createMatch: fast(25) }), [a, b] = await pair(h);
    a.setSeed('kaksintaistelu'); a.setSpeed(2);
    await until(() => b.state.room!.customSeed, 'seed');
    await begin(a, b);
    const map = generateMap('kaksintaistelu');
    const va = a.state.game!.view(), vb = b.state.game!.view();
    expect([va.faction, vb.faction, va.enemyFaction]).toEqual(['brute', 'noble', 'noble']);
    expect(king(va).id).not.toBe(king(vb).id);
    expect([a.state.game!.seed, b.state.game!.seed]).toEqual(['', '']);
    a.state.game!.command({ unitIds: [king(va).id], kind: 'attack', points: [map.enemyBase] });
    b.state.game!.command({ unitIds: [king(vb).id, king(va).id], kind: 'stop', points: [], stance: 'fireAtWill' }); // toisen kuningas ei tottele
    await until(() => drain(a).result && drain(b).result, 'loppu', 25_000);
    const results = [drain(a).result, drain(b).result];
    expect(results).toContain('won');
    for (const c of [a, b]) {
      expect(c.state.end).toMatchObject({ reason: 'king', seed: 'kaksintaistelu', by: null, result: c.state.game!.view().result });
      expect(c.state.game!.seed).toBe('kaksintaistelu');
      expect(c.state.game!.reveal().terrain).toHaveLength(9216);
      expect(c.state.room!.phase).toBe('over');
    }
    expect(a.state.room).toMatchObject({ customSeed: false, seed: null });
    await begin(a, b); // uusintaottelu samassa huoneessa
    expect(a.state.end).toBeNull();
    expect(a.state.game!.view().tick).toBeLessThan(2000);
  }, 40_000);

  it('Saaristo: luoja valitsee karttatyypin, muut näkevät sen, koko on vähintään suuri ja ottelu alkaa saaristona', async () => {
    const setups: MatchSetup[] = [];
    const h = await host({ createMatch: (setup) => { setups.push(setup); return createMatch(setup); } });
    const a = client(h), b = client(h);
    a.create('Aino', 'brute', 'medium', undefined, undefined, undefined, undefined, undefined, 'archipelago');
    await until(() => a.state.room, 'huone');
    expect(a.state.room).toMatchObject({ mapKind: 'archipelago', mapSize: 'large' }); // keskikokoinen vaihtui suureksi
    b.join(a.state.room!.code, 'Eero', 'noble');
    await until(() => b.state.room, 'toinen pelaaja');
    expect(b.state.room).toMatchObject({ mapKind: 'archipelago', mapSize: 'large' });
    b.setMapKind('classic');
    await until(() => b.state.error, 'vain luoja');
    expect(a.state.room!.mapKind).toBe('archipelago');
    a.setMapSize('small');
    await until(() => a.state.error, 'liian pieni saaristo');
    expect(a.state.room!.mapSize).toBe('large');
    a.clearError();
    a.setMapKind('classic'); a.setMapSize('small');
    await until(() => b.state.room!.mapKind === 'classic' && b.state.room!.mapSize === 'small', 'pieni Manner');
    a.setMapKind('archipelago');
    await until(() => b.state.room!.mapKind === 'archipelago' && b.state.room!.mapSize === 'large', 'saaristo suurena');
    await begin(a, b);
    expect(setups.at(-1)).toMatchObject({ mapKind: 'archipelago', mapSize: MAP_SIZES.large });
    expect(a.state.game!.view()).toMatchObject({ mapKind: 'archipelago', mapSize: MAP_SIZES.large });
    expect(b.state.game!.view().mapKind).toBe('archipelago');
    b.resign();
    await until(() => drain(a).result && drain(b).result, 'loppu');
    expect(a.state.game!.reveal().mapKind).toBe('archipelago');
  }, 20_000);

  it('Manner-huoneen ottelu ei saa karttatyyppiä asetelmaan', async () => {
    const setups: MatchSetup[] = [];
    const h = await host({ createMatch: (setup) => { setups.push(setup); return createMatch(setup); } });
    const [a, b] = await pair(h);
    expect(a.state.room!.mapKind).toBe('classic');
    await begin(a, b);
    expect('mapKind' in setups[0]).toBe(false);
    expect('mapKind' in a.state.game!.view()).toBe(false);
  });

  it('valittu karttakoko (small ja huge) välittyy otteluun ja paljastukseen', async () => {
    const h = await host();
    for (const key of ['small', 'huge'] as const) {
      const size = MAP_SIZES[key];
      const [a, b] = await pair(h, key);
      expect(b.state.room!.mapSize).toBe(key);
      await begin(a, b);
      expect(a.state.game!.view().mapSize).toBe(size);
      expect(b.state.game!.view().mapSize).toBe(size);
      expect(a.state.game!.view().liveTerrain).toHaveLength(size * size);
      b.resign();
      await until(() => drain(a).result && drain(b).result, `loppu ${key}`);
      expect(a.state.game!.reveal().terrain).toHaveLength(size * size);
      expect(b.state.game!.reveal().terrain).toHaveLength(size * size);
      a.leave(); b.leave();
    }
  }, 20_000);

  it('tieto ei vuoda: ei siementä, toisen yksiköitä eikä toisen varoja ennen loppua', async () => {
    const seen: (string | Uint8Array)[][] = [];
    const Plain = globalThis.WebSocket;
    vi.stubGlobal('WebSocket', class extends Plain {
      constructor(url: string) {
        super(url);
        const log: (string | Uint8Array)[] = [];
        seen.push(log);
        this.addEventListener('message', (e) => log.push(typeof e.data === 'string' ? e.data : new Uint8Array(e.data as ArrayBuffer).slice()));
      }
    });
    try {
      let used = '';
      const h = await host({ createMatch: (s) => { used ||= s.seed; return fast(10)(s); } }), [a, b] = await pair(h);
      a.setSpeed(2);
      await until(() => b.state.room!.speed === 2, 'nopeus');
      await begin(a, b);
      const v = b.state.game!.view(), at = { x: Math.floor(v.base.x) - 1, y: Math.floor(v.base.y) - 1 };
      b.state.game!.command({ unitIds: [king(v).id], kind: 'build', building: 'main', points: [at] });
      await until(() => drain(b).buildings.length && drain(b).tick > 1500, 'rakennus', 15_000);
      const gold = drain(b).resources.gold, mine = drain(a);
      expect(gold).not.toBe(mine.resources.gold);
      a.say('moi'); // käskyjä ja tekstiä molempiin suuntiin
      await until(() => b.state.chat.length, 'chat');
      expect(b.state.chat[0]).toMatchObject({ seat: 0, name: 'Aino', text: 'moi' });

      expect(used).toMatch(/^[0-9a-f]{12}$/);
      const numbers = (v: unknown, out: Set<number>): Set<number> => {
        if (typeof v === 'number') out.add(v);
        else if (v instanceof Map) for (const [k, x] of v) { numbers(k, out); numbers(x, out); }
        else if (typeof v === 'object' && v && !(v instanceof Uint8Array) && !(v instanceof Int32Array)) for (const x of Object.values(v)) numbers(x, out);
        return out;
      };
      for (const log of seen) {
        for (const m of log) {
          const raw = typeof m === 'string' ? m : Buffer.from(m).toString('latin1');
          expect(raw.includes(used)).toBe(false);
          if (typeof m !== 'string') expect([FRAME.full, FRAME.delta]).toContain(m[0]);
          else if ((JSON.parse(m) as ServerMessage).t === 'room') expect((JSON.parse(m) as { room: { seed: unknown } }).room.seed).toBeNull();
        }
      }
      // Pelaajan 0 kaikista näkymistä: ei yhtään pelaajan 1 tunnusta (ne alkavat miljoonasta) eikä hänen kultaansa.
      const d = new ViewDecoder(), views = seen[0].filter((m): m is Uint8Array => typeof m !== 'string').map((m) => d.decode(m.subarray(1)));
      expect(views.length).toBeGreaterThan(100);
      const ids = [...b.state.game!.view().own, ...b.state.game!.view().buildings].map((u) => u.id);
      expect(Math.min(...ids)).toBeGreaterThanOrEqual(1_000_000);
      for (const v of views) {
        const all = numbers(v, new Set());
        for (const id of ids) expect(all.has(id)).toBe(false);
        expect(v.resources.gold).not.toBe(gold);
        expect([v.enemies, v.enemyBuildings]).toEqual([[], []]);
      }
    } finally { vi.unstubAllGlobals(); }
  }, 30_000);

  it('katkos pysäyttää pelin, ja sama pelaaja palaa samaan otteluun', async () => {
    const h = await host(), [a, b] = await pair(h);
    await begin(a, b);
    const game = a.state.game!;
    await until(() => drain(b).tick > 5, 'peli käy');
    cut(a);
    await until(() => b.state.status!.waiting.length === 1, 'katkos huomattiin');
    expect(b.state.status!.waiting[0]).toMatchObject({ seat: 0 });
    expect(b.state.status!.waiting[0].left).toBeGreaterThan(55_000);
    expect(b.state.room!.seats[0].connected).toBe(false);
    await sleep(60);
    const halted = drain(b).tick;
    await sleep(150);
    expect(drain(b).tick).toBe(halted);
    await until(() => a.state.connection === 'online' && b.state.status!.waiting.length === 0, 'paluu');
    expect(a.state.game).toBe(game);
    await until(() => drain(a).tick > halted + 5 && drain(b).tick > halted + 5, 'peli jatkuu');
    const g = a.state.game!, id = king(g.view()).id;
    g.command({ unitIds: [id], kind: 'none', points: [], stance: 'dontAttack' });
    await until(() => king(drain(a)).stance === 'dontAttack', 'käsky menee perille');
  }, 20_000);

  it('sivun lataaminen uudestaan vie takaisin, ja vanha ikkuna suljetaan', async () => {
    const h = await host(), store = memory(), a = client(h, store), b = client(h);
    a.create('Aino', 'brute');
    await until(() => a.state.room, 'huone');
    b.join(a.state.room!.code, 'Eero', 'noble');
    await until(() => b.state.room, 'toinen');
    await begin(a, b);
    const again = client(h, store);
    expect(again.resume()).toBe(true);
    await until(() => again.state.game && again.state.status, 'uusi ikkuna');
    await until(() => a.state.error, 'vanha ikkuna');
    expect(a.state).toMatchObject({ connection: 'off', game: null });
    await until(() => drain(again).tick > 10, 'peli jatkuu');
    expect(b.state.status!.waiting).toEqual([]);
  }, 20_000);

  it('se, joka ei palaa ajoissa, häviää', async () => {
    const h = await host({ timing: { graceMs: 150 } }), [a, b] = await pair(h);
    await begin(a, b);
    a.close();
    await until(() => drain(b).result, 'aika loppui');
    expect(b.state.end).toMatchObject({ result: 'won', reason: 'timeout', by: 0 });
    a.resume();
    await until(() => a.state.end, 'tulos palaajalle');
    expect(a.state.end).toMatchObject({ result: 'lost', reason: 'timeout' });
  });

  it('luovutus ja poistuminen päättävät ottelun', async () => {
    const h = await host(), [a, b] = await pair(h);
    await begin(a, b);
    b.resign();
    await until(() => drain(a).result && drain(b).result, 'luovutus');
    expect([a.state.end, b.state.end]).toMatchObject([{ result: 'won', reason: 'resign', by: 1 }, { result: 'lost', reason: 'resign', by: 1 }]);
    await begin(a, b);
    a.leave();
    await until(() => drain(b).result, 'poistuminen');
    expect(b.state.end).toMatchObject({ result: 'won', reason: 'resign', by: 0 });
  });

  it('kun simi osaa luovutuksen, totuus paljastuu', async () => {
    const h = await host({
      createMatch: (s) => { const m = createMatch(s); let over = false; const seat = (id: PlayerId) => ({ ...m.seat(id), reveal: () => ({ terrain: new Uint8Array(1), units: [], buildings: [], mines: [], fakeBridgeTiles: [], fakeMarks: [], lies: ['valhe'] }) });
        return { step: () => m.step(), seat, get tick() { return m.tick; }, get over() { return over; }, resign: () => { over = true; } }; },
    });
    const [a, b] = await pair(h);
    await begin(a, b);
    a.resign();
    await until(() => drain(a).result && drain(b).result, 'loppu');
    expect(a.state.game!.reveal().lies).toEqual(['valhe']);
    expect(b.state.game!.reveal().lies).toEqual(['valhe']);
  });

  it('taukoja on rajallisesti, ja toinen saa jatkaa vasta hetken päästä', async () => {
    const h = await host({ timing: { resumeLockMs: 250, pauses: 2 } }), [a, b] = await pair(h);
    await begin(a, b);
    expect(a.state.status).toMatchObject({ paused: null, pausesLeft: 2 });
    a.pause();
    await until(() => b.state.status!.paused, 'tauko');
    expect(b.state.status).toMatchObject({ paused: { by: 0 }, pausesLeft: 2 });
    b.unpause();
    await sleep(60);
    expect(b.state.status!.paused).not.toBeNull();
    const tick = drain(a).tick;
    await sleep(220);
    expect(drain(a).tick).toBe(tick);
    b.unpause();
    await until(() => !a.state.status!.paused, 'jatkuu');
    a.pause();
    await until(() => a.state.status!.paused && a.state.status!.pausesLeft === 0, 'toinen tauko');
    a.unpause();
    await until(() => !a.state.status!.paused, 'jatkuu taas');
    a.pause();
    await sleep(80);
    expect(a.state.status!.paused).toBeNull();
  });

  it('simin virhe päättää vain sen ottelun', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = await host({ createMatch: (s) => { const m = createMatch(s); return { step: () => { if (m.tick > 5) throw new Error('rikki'); m.step(); }, seat: (id) => m.seat(id), get tick() { return m.tick; }, get over() { return m.over; } }; } });
    const [a, b] = await pair(h);
    await begin(a, b);
    await until(() => a.state.end && b.state.end, 'keskeytys');
    expect(a.state.end).toMatchObject({ result: null, reason: 'error' });
    expect(a.state.room!.phase).toBe('over');
  });

  it('peli etenee oikeaa vauhtia', async () => {
    const h = await host(), [a, b] = await pair(h);
    a.setSpeed(2);
    await until(() => b.state.room!.speed === 2, 'nopeus');
    await begin(a, b);
    const t0 = performance.now(), first = drain(a).tick;
    await sleep(1500);
    const rate = (drain(a).tick - first) / ((performance.now() - t0) / 1000);
    expect(rate).toBeGreaterThan(33);
    expect(rate).toBeLessThan(44);
  });
});

describe('häiriköinti', () => {
  const raw = async (h: Host, headers: Record<string, string> = {}): Promise<{ ws: Raw; got: ServerMessage[]; send(m: unknown): void }> => {
    const ws = new Raw(`ws://127.0.0.1:${h.port}/ws`, { headers }), got: ServerMessage[] = [];
    raws.push(ws);
    ws.on('message', (d, binary) => { if (!binary) got.push(JSON.parse(d.toString()) as ServerMessage); });
    await new Promise<void>((ok, no) => { ws.on('open', ok); ws.on('error', no); });
    return { ws, got, send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
  };

  it('viestiraja pudottaa liian tiheät viestit ja katkaisee tulvan', async () => {
    const h = await host(), r = await raw(h);
    for (let i = 0; i < 100; i++) r.send({ t: 'ready', ready: true });
    await until(() => r.got.some((m) => m.t === 'error' && m.code === 'slow'), 'raja');
    expect(r.got.filter((m) => m.t === 'error' && m.code === 'notAllowed').length).toBeLessThan(LIMITS.perSecond + 10);
    const closed = new Promise<number>((ok) => r.ws.on('close', ok));
    for (let i = 0; i < 2000; i++) r.send('{}');
    expect(await closed).toBe(4002);
  });

  it('roska, liian suuri viesti ja tavuviesti eivät kaada palvelinta', async () => {
    const h = await host(), [a, b] = await pair(h);
    await begin(a, b);
    const r = await raw(h);
    for (const m of ['', 'null', '{', '[]', '{"t":"cmd"}', { t: 'cmd', spec: { unitIds: [1], kind: 'stop', points: [] } }, { t: 'rejoin', token: 'arvaus' }]) r.send(m);
    r.ws.send(Buffer.from([1, 2, 3]));
    await until(() => r.got.filter((m) => m.t === 'error').length >= 8, 'virheet');
    const closed = new Promise<number>((ok) => r.ws.on('close', ok));
    r.send('x'.repeat(LIMITS.message + 1));
    expect(await closed).toBe(1009);
    const tick = drain(a).tick;
    await until(() => drain(a).tick > tick + 5, 'ottelu jatkuu');
  });

  it('vieras sivusto ei saa yhteyttä', async () => {
    const h = await host();
    await expect(raw(h, { Origin: 'http://paha.example' })).rejects.toThrow();
    await expect(raw(h, { Origin: 'http://127.0.0.1:5173' })).resolves.toBeDefined();
  });
});

describe('tiedostot', () => {
  it('vain dist-kansion tiedostot jaetaan', async () => {
    const root = mkdtempSync(join(tmpdir(), 'peli-')), dist = join(root, 'dist');
    try {
      mkdirSync(join(dist, 'assets'), { recursive: true });
      writeFileSync(join(dist, 'index.html'), '<h1>peli</h1>');
      writeFileSync(join(dist, 'assets', 'a b.js'), 'x');
      writeFileSync(join(root, 'salaisuus.html'), 'salaisuus');
      symlinkSync(join(root, 'salaisuus.html'), join(dist, 'linkki.html'));
      const h = await host({ dist });
      const get = (path: string, method = 'GET'): Promise<{ status: number; body: string; type: string }> => new Promise((ok, no) => {
        const r = request({ host: '127.0.0.1', port: h.port, path, method, agent: false }, (res) => {
          let body = '';
          res.on('data', (d) => { body += d; }).on('end', () => ok({ status: res.statusCode!, body, type: String(res.headers['content-type']) }));
        });
        r.on('error', no).end();
      });
      expect(await get('/')).toEqual({ status: 200, body: '<h1>peli</h1>', type: 'text/html; charset=utf-8' });
      expect(await get('/assets/a%20b.js?v=1')).toMatchObject({ status: 200, body: 'x' });
      for (const p of ['/../salaisuus.html', '/..%2fsalaisuus.html', '/%2e%2e/salaisuus.html', '/assets/../../salaisuus.html', '/..\\salaisuus.html', '//etc/passwd', '/linkki.html', '/assets', '/%', '/%00']) {
        const r = await get(p);
        expect(r.status, p).toBe(404);
        expect(r.body).not.toContain('salaisuus');
      }
      expect((await get('/', 'POST')).status).toBe(405);
      expect((await get('/', 'HEAD')).body).toBe('');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

it('tavuviestit ovat luettavia myös yksittäin', () => { expect(() => unpack(new Uint8Array())).toThrow(); });
