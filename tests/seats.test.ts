// Suljetut ja lisätyt paikat verkkopelissä sekä yksinpelin bottikokoonpano.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { createAi } from '../src/ai/index';
import { LobbyClient, type TokenStore } from '../src/net/client';
import { parseClientMessage, type RoomView } from '../src/net/protocol';
import { startHost, type Host } from '../src/server/host';
import { createMatch } from '../src/sim/game';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZES, type MatchSetup } from '../src/sim/types';
import { canAddSeat, canBegin, canCloseSeat, isLargeMapRequired, seatGroups, waitingFor } from '../src/ui/online';
import { botNames, canAddBot, fixLineup, lineupOf, parseSettings, playerCount, practiceAllowed, sizeAllowed, type Settings } from '../src/ui/settings';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const hosts: Host[] = [], clients: LobbyClient[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const h of hosts.splice(0)) await h.close();
});
const host = async (): Promise<Host> => {
  const h = await startHost({
    port: 0, address: '127.0.0.1', dist: null, createMatch, modes: ['duel', 'teams', 'ffa'],
    createAi: (game, level, seed) => { const ai = createAi({ seed, level }); return { think: () => ai.step(game) }; },
  });
  hosts.push(h);
  return h;
};
const memory = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
const client = (h: Host): LobbyClient => {
  const c = new LobbyClient({ url: `ws://127.0.0.1:${h.port}/ws`, store: memory() });
  clients.push(c);
  return c;
};
async function until(cond: () => unknown, what: string, ms = 6000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`Ei tapahtunut ajoissa: ${what}`);
    await new Promise((ok) => setTimeout(ok, 5));
  }
}
const kinds = (r: RoomView | null): string => (r ? r.seats.map((s) => `${s.team}${s.kind[0]}`).join(' ') : '');

describe('protokolla', () => {
  it('setSeat hyväksyy suljetun paikan ja addSeat puolen 0 tai 1', () => {
    expect(parseClientMessage('{"t":"setSeat","seat":2,"use":"closed","level":"normal","faction":"brute"}')).toMatchObject({ t: 'setSeat', use: 'closed' });
    expect(parseClientMessage('{"t":"addSeat","team":1}')).toEqual({ t: 'addSeat', team: 1 });
    expect(parseClientMessage('{"t":"addSeat","team":2}')).toBeNull();
  });
});

describe('verkkopelin paikat', () => {
  it('FFA: luoja sulkee paikan, siihen ei voi siirtyä, ja avaa sen uudestaan', async () => {
    const h = await host();
    const a = client(h), b = client(h);
    a.create('Aino', 'brute', 'medium');
    await until(() => a.state.room, 'huone');
    a.setMode('ffa');
    await until(() => a.state.room?.mode === 'ffa', 'ffa');
    a.closeSeat(5);
    await until(() => a.state.room!.seats[5]!.kind === 'closed', 'paikka 5 suljettu');
    b.join(a.state.room!.code, 'Eero', 'noble');
    await until(() => b.state.room, 'Eero liittyi');
    expect(b.state.room!.you).toBe(1);
    b.takeSeat(5);
    await until(() => b.state.error, 'suljettuun ei voi siirtyä');
    expect(a.state.room!.seats[5]!.kind).toBe('closed');
    // Muut kuin luoja eivät voi sulkea paikkoja.
    b.clearError();
    b.closeSeat(4);
    await until(() => b.state.error, 'vain luoja sulkee');
    a.clearSeat(5);
    await until(() => a.state.room!.seats[5]!.kind === 'open', 'paikka 5 auki');
  });

  it('joukkueet: suljettu paikka jää pois, puolelle voi lisätä paikkoja, ja 2 vs. 1 alkaa', async () => {
    const h = await host();
    const a = client(h);
    a.create('Aino', 'brute', 'medium');
    await until(() => a.state.room, 'huone');
    a.setMode('teams');
    await until(() => a.state.room?.mode === 'teams', 'joukkueet');
    expect(kinds(a.state.room)).toBe('0h 0o 1o 1o');
    // 1 vs. 4: oma toinen paikka kiinni, vastustajille kaksi lisää.
    a.closeSeat(1);
    a.addSeat(1);
    a.addSeat(1);
    await until(() => kinds(a.state.room) === '0h 0c 1o 1o 1o 1o', '1 vs. 4 -paikat');
    // Kuudes paikka ei mahdu: suljettu paikka väistyy, kun lisätään vielä yksi.
    expect(canAddSeat(a.state.room!, 1)).toBe(true);
    a.addSeat(1);
    await until(() => kinds(a.state.room) === '0h 1o 1o 1o 1o 1o', '1 vs. 5 -paikat');
    expect(a.state.room!.mapSize).toBe('large'); // 6 pelaajaa vaatii suuren kartan
    expect(canAddSeat(a.state.room!, 0)).toBe(false);
    expect(canCloseSeat(a.state.room!, 0)).toBe(false); // oma puoli ei saa jäädä tyhjäksi
    // Takaisin 2 vs. 1: suljetaan neljä vastustajan paikkaa ja lisätään oma paikka.
    for (const i of [2, 3, 4, 5]) a.closeSeat(i);
    await until(() => a.state.room!.seats.filter((s) => s.kind === 'closed').length === 4, 'neljä suljettu');
    a.addSeat(0);
    await until(() => kinds(a.state.room) === '0h 1o 1c 1c 1c 0o', '2 vs. 1 -paikat'); // paikkoja enintään 6: suljettu väistyi
    // Ei voi aloittaa ennen kuin vapaat paikat on täytetty.
    expect(canBegin(a.state.room!)).toBe(false);
    expect(waitingFor(a.state.room!)).toMatch(/täytetty tai suljettu/);
    a.setAi(1, 'easy', 'noble');
    a.setAi(5, 'easy', 'noble');
    await until(() => a.state.room && canBegin(a.state.room), 'voi aloittaa');
    const groups = seatGroups(a.state.room!);
    expect(groups.map((g) => g.rows.length)).toEqual([2, 4]);
    expect(groups[1]!.rows.filter((r) => r.state === 'closed').every((r) => r.canOpen && !r.canTake)).toBe(true);
    a.begin();
    await until(() => a.state.game, 'ottelu alkoi', 25_000);
    expect(a.state.game!.view().ally).not.toBeNull(); // liittolainen on tekoäly paikalla 5
  }, 30_000);

  it('kaksintaistelussa paikkoja ei voi sulkea eikä lisätä, ja tilan vaihto avaa suljetut', async () => {
    const h = await host();
    const a = client(h);
    a.create('Aino', 'brute', 'medium');
    await until(() => a.state.room, 'huone');
    expect(canCloseSeat(a.state.room!, 1)).toBe(false);
    expect(seatGroups(a.state.room!).some((g) => g.canAdd)).toBe(false);
    a.closeSeat(1);
    await until(() => a.state.error, 'kaksintaistelussa ei suljeta');
    a.clearError();
    a.setMode('ffa');
    await until(() => a.state.room?.mode === 'ffa', 'ffa');
    a.closeSeat(3);
    await until(() => a.state.room!.seats[3]!.kind === 'closed', 'suljettu');
    a.setMode('teams');
    await until(() => a.state.room?.mode === 'teams', 'joukkueet');
    expect(a.state.room!.seats.every((s) => s.kind !== 'closed')).toBe(true);
  });

  it('suuren kartan vaatimus laskee joukkueissa sulkemattomat paikat', () => {
    const seat = (team: 0 | 1, kind: 'open' | 'closed' | 'human' | 'ai') => ({ team, kind, name: '', faction: 'brute' as const, level: null, ready: false, connected: true, host: false });
    const r = (seats: ReturnType<typeof seat>[]): RoomView => ({
      code: 'ABCDE', phase: 'lobby', mode: 'teams', modes: ['duel', 'teams', 'ffa'], ai: true, speed: 1, mapSize: 'large', teamSpawn: 'sides',
      seasons: true, dayNight: true, you: 0, customSeed: false, seed: null, seats,
    });
    expect(isLargeMapRequired(r([seat(0, 'human'), seat(0, 'open'), seat(1, 'open'), seat(1, 'open'), seat(1, 'open')]))).toBe(true);
    expect(isLargeMapRequired(r([seat(0, 'human'), seat(0, 'closed'), seat(1, 'open'), seat(1, 'open'), seat(1, 'open')]))).toBe(false);
  });
});

describe('yksinpelin kokoonpano', () => {
  const base = (o: Partial<Settings> = {}): Settings => ({ ...parseSettings(null), ...o });
  const bot = (level: Settings['enemies'][number]['level'] = 'normal') => ({ faction: 'noble' as const, level });

  it('pelaajamäärä, lisäysraja ja järjestys: sinä, liittolaiset, vastustajat', () => {
    const s = base({ allies: [bot()], enemies: [bot('easy'), bot('hard'), bot()] });
    expect(playerCount(s)).toBe(5);
    expect(canAddBot(s)).toBe(true);
    expect(canAddBot({ ...s, enemies: [...s.enemies, bot()] })).toBe(false);
    expect(lineupOf(s).map((p) => `${p.team}:${p.bot ?? 'ihminen'}`)).toEqual(['0:ihminen', '0:normal', '1:easy', '1:hard', '1:normal']);
    const ffa = base({ playMode: 'ffa', rivals: [bot(), bot('hard')] });
    expect(lineupOf(ffa).map((p) => p.team)).toEqual([0, 1, 2]);
  });

  it('korjaus: 5–6 pelaajaa vaihtaa kartan suureksi, harjoitusvihollinen vain yksin klassisella kartalla, rajat pitävät', () => {
    const five = fixLineup(base({ mapSize: 'medium', enemies: [bot(), bot(), bot(), bot()] }));
    expect(five).toMatchObject({ sizeChanged: true, opponentChanged: false });
    expect(five.settings.mapSize).toBe('large');
    expect(sizeAllowed('classic', 'medium', 5)).toBe(false);
    expect(sizeAllowed('classic', 'medium', 4)).toBe(true);
    expect(practiceAllowed(base({ enemies: [bot('practice')] }))).toBe(true);
    const crowd = fixLineup(base({ enemies: [bot('practice'), bot()] }));
    expect(crowd.opponentChanged).toBe(true);
    expect(crowd.settings.enemies.map((b) => b.level)).toEqual(['normal', 'normal']);
    const tooMany = fixLineup(base({ allies: Array(5).fill(bot()), enemies: Array(5).fill(bot()) })).settings;
    expect(playerCount(tooMany)).toBe(6);
    expect(tooMany.enemies.length).toBeGreaterThanOrEqual(1);
    expect(fixLineup(base({ enemies: [], rivals: [] })).settings).toMatchObject({ enemies: [bot()], rivals: [bot()] });
  });

  it('kokoonpano säilyy tallennuksen yli, ja bottien nimet numeroidaan saman tason sisällä', () => {
    const s = fixLineup(base({ playMode: 'ffa', allies: [bot('easy')], enemies: [bot('hard')], rivals: [bot(), bot('hard'), bot()], teamSpawn: 'random' })).settings;
    expect(parseSettings(JSON.stringify(s))).toEqual(s);
    expect(botNames([null, 'normal', 'hard', 'normal'])).toEqual([null, 'Tavallinen tekoäly 1', 'Vaikea tekoäly', 'Tavallinen tekoäly 2']);
  });
});

describe('kolme liittolaista', () => {
  it('jokainen näkee kaikkien liittolaistensa valot', () => {
    const setup: MatchSetup = {
      seed: 'kolme-liittolaista', mapSize: MAP_SIZES.large,
      players: [0, 0, 0, 1].map((team) => ({ faction: 'brute' as const, team: team as 0 | 1, control: 'seat' as const })),
    };
    const s = createScenario(setup), w = s.world;
    for (let i = 0; i < 3; i++) stepScenario(s);
    const near = (p: number, q: number): boolean => w.players[p]!.belief!.lights.some((l) => Math.hypot(l.x - w.players[q]!.base.x, l.y - w.players[q]!.base.y) < 4);
    for (const p of [0, 1, 2]) for (const q of [0, 1, 2]) expect(near(p, q)).toBe(true);
    expect(near(0, 3)).toBe(false);
  });
});
