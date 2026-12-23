// Bugijahdin 23.12.2026 löydöt verkkopelistä: tauko ilman pelaavia ihmisiä, nimet ja viestit, kun huoneessa on aukkoja, ja suuret käskyt.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { createAi } from '../src/ai/index';
import { LobbyClient, type TokenStore } from '../src/net/client';
import { startHost, type Host } from '../src/server/host';
import { createMatch } from '../src/sim/game';
import type { GameView } from '../src/sim/types';
import { shortage, waitingInfo } from '../src/ui/economy';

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
