// Bugijahdin 23.12.2026 löydöt verkkopelistä: tauko ilman pelaavia ihmisiä, nimet ja viestit, kun huoneessa on aukkoja, ja suuret käskyt.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { createAi } from '../src/ai/index';
import { LobbyClient, type TokenStore } from '../src/net/client';
import { parseClientMessage } from '../src/net/protocol';
import { startHost, type Host } from '../src/server/host';
import { UPGRADES } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import type { GameView, OwnView, Vec } from '../src/sim/types';
import { shortage, waitingInfo } from '../src/ui/economy';
import { NetState } from '../src/ui/net-hud';
import { chatSeat } from '../src/ui/online';
import { buildSpecs, gateFirstSteps, type Step } from '../src/ui/queue';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
const hosts: Host[] = [], clients: LobbyClient[] = [];
afterEach(async () => { for (const c of clients.splice(0)) c.close(); for (const h of hosts.splice(0)) await h.close(); });
const host = async (): Promise<Host> => {
  const h = await startHost({ port: 0, address: '127.0.0.1', dist: null, createMatch, modes: ['duel', 'teams', 'ffa'],
    createAi: (game, level, seed, shift) => { const ai = createAi({ seed, level, shift }); return { think: () => ai.step(game) }; } });
  hosts.push(h);
  return h;
};
const memory = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
const client = (h: Host): LobbyClient => { const c = new LobbyClient({ url: `ws://127.0.0.1:${h.port}/ws`, store: memory() }); clients.push(c); return c; };
async function until(cond: () => unknown, what: string, ms = 15_000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) { if (performance.now() > end) throw new Error(`Ei tapahtunut ajoissa: ${what}`); await new Promise((ok) => setTimeout(ok, 5)); }
}
const drain = (c: LobbyClient): GameView => { const g = c.state.game!; for (let v; v !== g.view();) { v = g.view(); g.step(); } return g.view(); };
const inMatch = (c: LobbyClient): boolean => !!c.state.game && !!c.state.status;

describe('tauko, kun pelaavia ihmisiä ei enää ole', () => {
  it.each(['ffa', 'teams'] as const)('pyytäjän luovutus tauolla: ottelu jatkuu boteilla (%s)', async (mode) => {
    const a = client(await host());
    a.create('Aino', 'brute'); await until(() => a.state.room, 'huone');
    a.setMode(mode); for (const i of mode === 'ffa' ? [1, 2] : [1, 2, 3]) a.setAi(i, 'easy', 'brute');
    await until(() => a.state.room!.seats.filter((s) => s.kind === 'ai').length === (mode === 'ffa' ? 2 : 3), 'botit');
    a.begin(); await until(() => inMatch(a), 'ottelu');
    a.pause(); await until(() => a.state.status!.paused, 'tauko');
    a.resign(); await until(() => a.state.eliminated, 'putosi');
    const from = drain(a).tick;
    await until(() => drain(a).tick > from + 5, 'ottelu kulkee');
    expect(a.state.status!.paused).toBeNull();
  }, 40_000);
  it('tauko jää voimaan, kun pyytäjä lähtee mutta toinen ihminen pelaa yhä', async () => {
    const h = await host(), a = client(h), b = client(h);
    a.create('Aino', 'brute'); await until(() => a.state.room, 'huone');
    a.setMode('ffa'); await until(() => a.state.room!.mode === 'ffa', 'tila');
    b.join(a.state.room!.code, 'Bertta', 'noble'); a.setAi(2, 'easy', 'brute');
    await until(() => b.state.room?.seats[2]?.kind === 'ai', 'paikat');
    b.setReady(true); await until(() => a.state.room!.seats[1]!.ready, 'valmis');
    a.begin(); await until(() => inMatch(a) && inMatch(b), 'ottelu');
    a.pause(); await until(() => b.state.status!.paused, 'tauko');
    a.resign(); await until(() => a.state.eliminated, 'putosi');
    expect(b.state.status!.paused).not.toBeNull();
    b.unpause(); await until(() => !b.state.status!.paused, 'jatkui');
  }, 40_000);
});

describe('huoneessa on suljettu paikka välissä', () => {
  it('kyltin nimi ja viestin lähettäjä ovat oikeat', async () => {
    const h = await host(), a = client(h), b = client(h), c = client(h);
    a.create('Aino', 'brute'); await until(() => a.state.room, 'huone');
    a.setMode('teams'); a.closeSeat(1); await until(() => a.state.room!.seats[1]?.kind === 'closed', 'suljettu');
    b.join(a.state.room!.code, 'Bertta', 'noble'); await until(() => b.state.room, 'b');
    c.join(a.state.room!.code, 'Cecilia', 'noble'); await until(() => c.state.room, 'c');
    b.setReady(true); c.setReady(true);
    await until(() => a.state.room!.seats.filter((s) => s.kind === 'human' && s.ready).length === 3, 'valmiit');
    a.begin(); await until(() => inMatch(a) && inMatch(b) && inMatch(c), 'ottelu');
    c.pause(); await until(() => b.state.status!.paused, 'tauko');
    const net = new NetState(b.state.game!.seat);
    net.update(b.state);
    expect(net.notice()!.text).toContain('Cecilia');
    b.say('hei'); await until(() => b.state.chat.length && c.state.chat.length, 'viesti');
    expect(b.state.game!.seat).not.toBe(b.state.room!.you); // paikat todella eroavat
    const by = b.state.chat[0]!.seat;
    expect(chatSeat(b.state, b.state.game!.seat)).toBe(by);
    expect(chatSeat(c.state, c.state.game!.seat)).not.toBe(by);
  }, 40_000);
});

describe('suuret käskyt menevät perille myös verkossa', () => {
  const worker = { id: 1, kind: 'worker', live: true, x: 5, y: 5, hp: 1, maxHp: 1, team: 0, state: 'idle' } as unknown as OwnView;
  const tiles = (n: number): Vec[] => Array.from({ length: n }, (_, i) => ({ x: 10 + (i % 80), y: 10 + Math.floor(i / 80) * 4 }));
  const passes = (steps: Step[]): boolean => buildSpecs([worker], steps, false, 160).every((spec) => parseClientMessage(JSON.stringify({ t: 'cmd', spec })) !== null);
  it('portti 240 ruudun keskeneräiseen muuriin', () => expect(passes(gateFirstSteps({ intent: { type: 'build', building: 'gate', at: { x: 10, y: 10 } } }, [], [], tiles(240)))).toBe(true));
  it('Shift-jonossa 200 käskyä', () => expect(passes(tiles(200).map((at): Step => ({ intent: { type: 'move', at } })))).toBe(true));
});

describe('varoja odottava kehitys', () => {
  it.each([1, 2, 3] as const)('puute lasketaan odottavan tason %i hinnasta', (level) => {
    const info = waitingInfo({ faction: 'noble', upgrades: { weapons: 0, armor: 0, siege: 0, bows: level - 1, arrows: 0 } } as never, 'bows')!, { cost } = UPGRADES.bows[level - 1]!;
    expect(info.cost).toEqual(cost);
    expect(shortage({ gold: 0, wood: 0, foodUsed: 0, foodCap: 10 } as never, { ...info.cost, food: info.food })!.text).toContain(String(cost.gold));
  });
});
