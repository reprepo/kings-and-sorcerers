// Vaihe 5: 2 vs. 2 ja yhteispeli (docs/VAIHE5.md).
import { afterEach, describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { LobbyClient, type TokenStore } from '../src/net/client';
import { parseClientMessage } from '../src/net/protocol';
import { startHost, type Host } from '../src/server/host';
import { createMatch } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { buildView } from '../src/sim/view';
import { ALLY_LINK_RADIUS, DONATE_AMOUNT, MAP_SIZE, MAP_SIZES, T, TPS, idx, inMap, passable, type MatchSetup, type PlayerId, type Vec } from '../src/sim/types';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { addUnit, dist } from '../src/sim/world';

const teamsSetup = (seed: string): MatchSetup => ({
  seed,
  players: [
    { faction: 'brute', team: 0, control: 'seat' },
    { faction: 'noble', team: 0, control: 'seat' },
    { faction: 'brute', team: 1, control: 'seat' },
    { faction: 'noble', team: 1, control: 'seat' },
  ],
});

describe('2 vs. 2 -kartta', () => {
  const landCompWithoutBridges = (terrain: Uint8Array, sites: { tiles: number[] }[], from: Vec): Set<number> => {
    const dry = terrain.slice();
    for (const s of sites) for (const i of s.tiles) dry[i] = T.WATER;
    const start = idx(Math.floor(from.x), Math.floor(from.y));
    const seen = new Set<number>([start]);
    for (const i of seen) {
      const x = i % MAP_SIZE, y = Math.floor(i / MAP_SIZE);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (inMap(nx, ny) && passable(dry[idx(nx, ny)])) seen.add(idx(nx, ny));
      }
    }
    return seen;
  };

  it('luo neljä aloituspaikkaa ja omat kaivokset sekä tukee sides- ja random-sijoittelua, eivätkä 1 vs. 1 -kartat muutu', () => {
    const duelA = generateMap('duel-vakio');
    const duelB = generateMap('duel-vakio', false);
    expect(duelA.playerBase).toEqual(duelB.playerBase);
    expect(duelA.enemyBase).toEqual(duelB.enemyBase);
    expect(duelA.teamBases).toBeUndefined();

    let checkedSplitSides = 0;
    for (let i = 0; i < 20; i++) {
      const m = generateMap(`tiimi-${i}`, true, MAP_SIZE, 'sides');
      expect(m.teamBases).toHaveLength(4);
      const [b0, b1, b2, b3] = m.teamBases!;
      expect(dist(b0, b1)).toBeGreaterThanOrEqual(20);
      expect(dist(b0, b1)).toBeLessThanOrEqual(96);
      expect(dist(b2, b3)).toBeGreaterThanOrEqual(20);
      expect(dist(b2, b3)).toBeLessThanOrEqual(96);
      // Jokaisella aloituspaikalla on oma kaivos 5-7 ruudun päässä.
      for (let p = 0; p < 4; p++) {
        const mine = m.mines[p];
        const d = dist(m.teamBases![p], { x: mine.x + 1, y: mine.y + 1 });
        expect(d).toBeGreaterThanOrEqual(5);
        expect(d).toBeLessThanOrEqual(7.1);
      }
      expect(m.sites.filter((s) => s.real).length).toBeGreaterThanOrEqual(2);

      // Jakavalla joella sides pitää liittolaiset samalla puolella ja vastustajat vastapuolella.
      const c0 = landCompWithoutBridges(m.terrain, m.sites, b0);
      const t2 = idx(Math.floor(b2.x), Math.floor(b2.y));
      if (!c0.has(t2)) {
        checkedSplitSides++;
        expect(c0.has(idx(Math.floor(b1.x), Math.floor(b1.y)))).toBe(true);
        const c2 = landCompWithoutBridges(m.terrain, m.sites, b2);
        expect(c2.has(idx(Math.floor(b3.x), Math.floor(b3.y)))).toBe(true);
        expect(c0.has(idx(Math.floor(b3.x), Math.floor(b3.y)))).toBe(false);
      }
    }
    expect(checkedSplitSides).toBeGreaterThan(0);

    let splitAlliesInRandom = 0;
    for (let i = 0; i < 30; i++) {
      const m = generateMap(`tiimi-rand-${i}`, true, MAP_SIZE, 'random');
      expect(m.teamBases).toHaveLength(4);
      const bases = m.teamBases!;
      for (let a = 0; a < 4; a++) {
        for (let b = a + 1; b < 4; b++) {
          expect(dist(bases[a], bases[b])).toBeGreaterThanOrEqual(20);
        }
      }
      expect(m.sites.filter((s) => s.real).length).toBeGreaterThanOrEqual(2);
      const c0 = landCompWithoutBridges(m.terrain, m.sites, bases[0]);
      if (!c0.has(idx(Math.floor(bases[1].x), Math.floor(bases[1].y)))) splitAlliesInRandom++;
    }
    expect(splitAlliesInRandom).toBeGreaterThan(0);
  }, 20_000);
});

describe('liittolaisyhteys, karttojen yhdistyminen ja lahjoitukset', () => {
  it('ilman yhteyttä ei jaeta valoja eikä karttaa; yhteydessä valot, joukot, kartat ja väärennökset yhdistyvät', () => {
    const s = createScenario(teamsSetup('yhteys-1'));
    const w = s.world;
    const p0 = w.players[0], p1 = w.players[1];
    // Alussa liittolaiset ovat ~30 ruudun päässä: ei yhteyttä.
    expect(dist(p0.king, p1.king)).toBeGreaterThan(ALLY_LINK_RADIUS);
    expect(buildView(w, p0.belief!).ally).toEqual({ id: 1, faction: 'noble', kingAlive: true, linked: false });
    expect(buildView(w, p0.belief!).allyUnits).toEqual([]);

    // P1:n kartalle merkitään uudempi (väärennetty) silta kauas, jota P0 ei tiedä.
    const fakeTile = idx(48, 48);
    p1.belief!.chart.terrain[fakeTile] = T.BRIDGE;
    p1.belief!.chart.seenAt[fakeTile] = 5;
    p1.belief!.chartVersion++;
    expect(p0.belief!.chart.terrain[fakeTile]).not.toBe(T.BRIDGE);

    // P1:llä on myös joukko kaukana tukikohdastaan; P0 ei näe sitä ilman yhteyttä.
    const allyGuard = addUnit(w, 1, 'swordsman', { x: p1.base.x + 2, y: p1.base.y });
    stepScenario(s);
    expect(buildView(w, p0.belief!).allyUnits.some((u) => u.id === allyGuard.id)).toBe(false);

    // Tuodaan P1:n minikomentaja P0:n kuninkaan lähelle (<= 14 ruutua) -> yhteys aukeaa!
    const mini = addUnit(w, 1, 'minicommander', { x: p0.king.x + 8, y: p0.king.y });
    stepScenario(s);
    const v0 = buildView(w, p0.belief!);
    const v1 = buildView(w, p1.belief!);
    expect(v0.ally?.linked).toBe(true);
    expect(v1.ally?.linked).toBe(true);
    // Yhdistetyissä valoissa P0 näkee myös P1:n kaukaisen tukikohdan joukot ja P1:n väärennetyn ruudun.
    expect(v0.allyUnits.some((u) => u.id === allyGuard.id)).toBe(true);
    expect(v0.allyUnits.some((u) => u.id === p1.king.id)).toBe(true);
    expect(v0.chart.terrain[fakeTile]).toBe(T.BRIDGE);

    // Kun minikomentaja siirtyy pois (> 14 ruutua), yhteys katkeaa, mutta P0:lle jää kopio kartasta.
    mini.x = p1.base.x; mini.y = p1.base.y; mini.px = mini.x; mini.py = mini.y;
    stepScenario(s);
    const v0After = buildView(w, p0.belief!);
    expect(v0After.ally?.linked).toBe(false);
    expect(v0After.allyUnits.some((u) => u.id === allyGuard.id)).toBe(false);
    expect(v0After.chart.terrain[fakeTile]).toBe(T.BRIDGE);
  });

  it('kultaa ja puuta voi lahjoittaa 100 kerrallaan vain yhteydessä', () => {
    const m = createMatch(teamsSetup('lahjoitus-1'));
    const g0 = m.seat(0), g1 = m.seat(1);
    const startGold0 = g0.view().resources.gold;
    const startGold1 = g1.view().resources.gold;
    // Ilman yhteyttä ei voi lahjoittaa.
    expect(g0.donate('gold')).toBe(false);
    expect(g0.view().resources.gold).toBe(startGold0);

    // Kävellään kuninkaalla liittolaisen luo, jotta yhteys aukeaa.
    const allyPos = g1.view().commander;
    g0.command({ unitIds: [g0.view().own[0].id], kind: 'move', points: [allyPos], strength: 3 });
    for (let i = 0; i < 1200 && !g0.view().ally?.linked; i++) m.step();
    expect(g0.view().ally?.linked).toBe(true);

    expect(g0.donate('gold')).toBe(true);
    expect(g0.view().resources.gold).toBe(startGold0 - DONATE_AMOUNT);
    expect(g1.view().resources.gold).toBe(startGold1 + DONATE_AMOUNT);
    expect(g0.donate('wood')).toBe(true);
    expect(g0.donate('wood')).toBe(true);
    expect(g0.donate('wood')).toBe(false); // puu loppui (alku 200)
  });
});

describe('kuninkaan kuolema, periminen ja katsojatila', () => {
  it('kaatuneen joukot, rakennukset, resurssit ja kaukaiset haamut siirtyvät liittolaiselle; ruokaraja voi ylittyä', () => {
    const s = createScenario(teamsSetup('perinto-1'));
    const w = s.world;
    const p0 = w.players[0], p1 = w.players[1];
    p0.gold = 333; p0.wood = 222;
    p1.gold = 100; p1.wood = 50;

    // P0:lla on rakennus ja kaukainen yksikkö pimeässä, jonka paikan P0 luulee vanhaksi.
    const house = addBuilding(w, 0, 'barracks', Math.floor(p0.base.x) + 3, Math.floor(p0.base.y));
    finishBuilding(w, house);
    const farPos: Vec = { x: p0.base.x + 2, y: p0.base.y + 2 };
    const far = addUnit(w, 0, 'swordsman', farPos);
    stepScenario(s);
    // Siirretään yksikkö pimeään ilman että P0 näkee sitä, jotta P0:n haamu jää vanhaan paikkaan.
    far.x = 48.5; far.y = 48.5; far.px = 48.5; far.py = 48.5;
    stepScenario(s);
    const ghostBefore = p0.belief!.ghosts.get(far.id)!;
    expect(ghostBefore.live).toBe(false);
    expect(dist(ghostBefore, farPos)).toBeLessThan(1);

    // Lisätään P0:lle joukkoja niin paljon, että siirto ylittää P1:n ruokarajan (P1:llä 0 maatilaa -> foodCap 0).
    const extras = Array.from({ length: 5 }, (_, i) => addUnit(w, 0, 'swordsman', { x: p0.base.x - 2 + i * 0.6, y: p0.base.y - 2 }));
    stepScenario(s);

    // P0:n kuningas kaatuu!
    p0.king.hp = 0; p0.king.dead = true;
    stepScenario(s);

    expect(p0.heir).toBe(1);
    expect(p1.gold).toBe(433);
    expect(p1.wood).toBe(272);
    expect(house.owner).toBe(1);
    expect(far.owner).toBe(1);
    for (const u of extras) expect(u.owner).toBe(1);

    // P1 saa kaukaisen joukon haamun P0:n luulemaan paikkaan (ei totuuden paikkaan 48.5, 48.5).
    const inherited = p1.belief!.ghosts.get(far.id)!;
    expect(inherited).toBeDefined();
    expect(inherited.live).toBe(false);
    expect(dist(inherited, farPos)).toBeLessThan(1);
    expect(dist(inherited, far)).toBeGreaterThan(10);

    // Ruokaraja on ylittynyt (foodUsed > foodCap), mutta peli toimii.
    const v1 = buildView(w, p1.belief!);
    expect(v1.resources.foodUsed).toBeGreaterThan(v1.resources.foodCap);
    expect(v1.ally?.kingAlive).toBe(false);
    expect(v1.result).toBeNull();
  });

  it('katsoja näkee liittolaisensa näkymän eikä voi käskeä, kouluttaa tai lahjoittaa', () => {
    const m = createMatch(teamsSetup('katsoja-1'));
    const g0 = m.seat(0), g1 = m.seat(1);
    m.resign(0);
    m.step();
    expect(m.over).toBe(false);

    const v0 = g0.view(), v1 = g1.view();
    expect(v0.spectating).toBe(true);
    expect(v1.spectating).toBe(false);
    expect(v0.commander).toEqual(v1.commander);
    expect(v0.resources.gold).toBe(v1.resources.gold);

    const kingBefore = { ...v1.commander };
    g0.command({ unitIds: [v0.own[0].id], kind: 'move', points: [{ x: 50, y: 50 }], strength: 3 });
    expect(g0.donate('gold')).toBe(false);
    m.step();
    expect(g1.view().commander).toEqual(kingBefore);

    // Kun myös P1 luovuttaa, ottelu päättyy.
    m.resign(1);
    m.step();
    expect(m.over).toBe(true);
    expect(g0.view().result).toBe('lost');
    expect(g1.view().result).toBe('lost');
    expect(m.seat(2).view().result).toBe('won');
  });
});

describe('tekoäly 2 vs. 2 ja protokolla', () => {
  it('neljä tekoälyä pelaa 2 vs. 2 -ottelua ja kestää yhden kuninkaan kuoleman', () => {
    const m = createMatch(teamsSetup('ai-tiimi-1'));
    const seats = ([0, 1, 2, 3] as PlayerId[]).map((id) => m.seat(id));
    const ais = seats.map((_, i) => createAi({ seed: `ai-tiimi-1/${i}`, level: 'easy' }));
    for (let t = 0; t < 20 * TPS; t++) {
      for (let i = 0; i < 4; i++) ais[i].step(seats[i]);
      m.step();
    }
    m.resign(0);
    for (let t = 0; t < 5 * TPS; t++) {
      for (let i = 0; i < 4; i++) ais[i].step(seats[i]);
      m.step();
    }
    expect(seats[0].view().spectating).toBe(true);
    expect(m.over).toBe(false);
  });

  it('donate-viesti luetaan oikein verkkoprotokollassa', () => {
    expect(parseClientMessage('{"t":"donate","what":"gold"}')).toEqual({ t: 'donate', what: 'gold' });
    expect(parseClientMessage('{"t":"donate","what":"wood"}')).toEqual({ t: 'donate', what: 'wood' });
    expect(parseClientMessage('{"t":"donate","what":"food"}')).toBeNull();
  });
});

describe('2 vs. 2 verkon yli (yhteispeli)', () => {
  const hosts: Host[] = [], clients: LobbyClient[] = [];
  afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    for (const h of hosts.splice(0)) await h.close();
  });
  const store = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
  async function until(cond: () => unknown, what: string, ms = 5000): Promise<void> {
    const end = performance.now() + ms;
    while (!cond()) {
      if (performance.now() > end) throw new Error(`Ei tapahtunut ajoissa: ${what}`);
      await new Promise((ok) => setTimeout(ok, 10));
    }
  }

  it('kaksi ihmistä pelaa yhdessä kahta tekoälyä vastaan; luovuttanut jää katsojaksi ja voi kirjoittaa chattiin', async () => {
    const h = await startHost({
      port: 0, address: '127.0.0.1', dist: null, createMatch, modes: ['duel', 'teams'],
      createAi: (game, level, seed) => { const ai = createAi({ seed, level }); return { think: () => ai.step(game) }; },
    });
    hosts.push(h);
    const a = new LobbyClient({ url: `ws://127.0.0.1:${h.port}/ws`, store: store() });
    const b = new LobbyClient({ url: `ws://127.0.0.1:${h.port}/ws`, store: store() });
    clients.push(a, b);

    a.create('Aino', 'brute');
    await until(() => a.state.room, 'huone');
    a.setMode('teams');
    await until(() => a.state.room?.mode === 'teams' && a.state.room.seats.length === 4, '2v2-tila');
    b.join(a.state.room!.code, 'Eero', 'noble');
    await until(() => b.state.room && a.state.room!.seats[1]?.kind === 'human', 'liittolainen liittyi');
    a.setAi(2, 'easy', 'brute');
    a.setAi(3, 'easy', 'noble');
    a.setMapSize('large');
    a.setTeamSpawn('random');
    await until(
      () => a.state.room!.seats[2]?.kind === 'ai'
        && a.state.room!.seats[3]?.kind === 'ai'
        && b.state.room!.mapSize === 'large'
        && b.state.room!.teamSpawn === 'random',
      'tekoälyt ja asetukset',
    );

    a.setReady(true);
    b.setReady(true);
    await until(() => a.state.game && b.state.game, 'ottelu alkoi');
    expect(a.state.game!.view().mapSize).toBe(MAP_SIZES.large);
    expect(b.state.game!.view().mapSize).toBe(MAP_SIZES.large);
    expect(a.state.game!.view().ally?.id).toBe(1);
    expect(b.state.game!.view().ally?.id).toBe(0);

    // Aino luovuttaa -> jää katsojaksi, ottelu jatkuu, ja chatti toimii yhä.
    a.resign();
    await until(() => {
      a.state.game!.step(); b.state.game!.step();
      return a.state.game!.view().spectating && b.state.game!.view().ally?.kingAlive === false;
    }, 'katsojatila');
    expect(a.state.end).toBeNull();
    a.say('Onnea taisteluun!');
    await until(() => b.state.chat.some((m) => m.text === 'Onnea taisteluun!'), 'katsojan chat-viesti');
  });
});
