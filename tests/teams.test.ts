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
import { DONATE_AMOUNT, MAP_SIZE, MAP_SIZES, T, TPS, idx, inMap, passable, type MatchSetup, type PlayerId, type Vec } from '../src/sim/types';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { addUnit, dist } from '../src/sim/world';
import { arena, type Seats } from './arena';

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

  it('luo neljä aloituspaikkaa ja omat kaivokset; sides sijoittaa liittolaiset vierekkäin (16–22 ruutua) ja random satunnaisesti, eivätkä 1 vs. 1 -kartat muutu', () => {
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
      expect(dist(b0, b1)).toBeGreaterThanOrEqual(16);
      expect(dist(b0, b1)).toBeLessThanOrEqual(22);
      expect(dist(b2, b3)).toBeGreaterThanOrEqual(16);
      expect(dist(b2, b3)).toBeLessThanOrEqual(22);
      for (const a of [b0, b1]) for (const e of [b2, b3]) expect(dist(a, e)).toBeGreaterThanOrEqual(26);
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

    // Liittolaiset spawnaavat vierekkäin myös muilla karttakoilla (small, large, huge, massive).
    for (const [label, size] of [['small', MAP_SIZES.small], ['large', MAP_SIZES.large], ['huge', MAP_SIZES.huge], ['massive', MAP_SIZES.massive]] as const) {
      const seeds = size >= MAP_SIZES.huge ? 3 : 6;
      for (let i = 0; i < seeds; i++) {
        const m = generateMap(`tiimi-${label}-${i}`, true, size, 'sides');
        expect(m.teamBases).toHaveLength(4);
        const [b0, b1, b2, b3] = m.teamBases!;
        expect(dist(b0, b1)).toBeGreaterThanOrEqual(16);
        expect(dist(b0, b1)).toBeLessThanOrEqual(22);
        expect(dist(b2, b3)).toBeGreaterThanOrEqual(16);
        expect(dist(b2, b3)).toBeLessThanOrEqual(22);
        for (let p = 0; p < 4; p++) {
          const mine = m.mines[p];
          const d = dist(m.teamBases![p], { x: mine.x + 1, y: mine.y + 1 });
          expect(d).toBeGreaterThanOrEqual(5);
          expect(d).toBeLessThanOrEqual(7.1);
        }
      }
    }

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
  }, 30_000);
});

describe('liittolaisten jatkuva näkyvyys, karttojen yhdistyminen ja lahjoitukset', () => {
  it('liittolaiset näkevät koko ajan toisensa, valaisemansa alueet, kaikki rakennukset ja kartat etäisyydestä riippumatta', () => {
    const s = createScenario({ ...teamsSetup('yhteys-1'), teamSpawn: 'random' });
    const w = s.world;
    const p0 = w.players[0], p1 = w.players[1];
    // Satunnaisessa sijoittelussa liittolaiset voivat olla kaukana toisistaan, mutta näkevät silti toisensa heti alusta.
    expect(dist(p0.king, p1.king)).toBeGreaterThan(25);
    const v0Start = buildView(w, p0.belief!);
    const v1Start = buildView(w, p1.belief!);
    expect(v0Start.ally).toEqual({ id: 1, faction: 'noble', kingAlive: true, linked: true, color: 2, name: 'Pelaaja 2' });
    expect(v1Start.ally).toEqual({ id: 0, faction: 'brute', kingAlive: true, linked: true, color: 0, name: 'Pelaaja 1' });
    expect(v0Start.allies).toEqual([v0Start.ally]);
    expect(v0Start.allyUnits.some((u) => u.id === p1.king.id)).toBe(true);
    expect(v1Start.allyUnits.some((u) => u.id === p0.king.id)).toBe(true);
    // P0 näkee myös P1:n aloituspaikan maaston omassa kartassaan ja liveTerrainissa.
    const p1Tile = idx(Math.floor(p1.base.x), Math.floor(p1.base.y));
    expect(v0Start.liveTerrain[p1Tile]).not.toBe(T.UNKNOWN);
    expect(v0Start.chart.terrain[p1Tile]).not.toBe(T.UNKNOWN);

    // P1:n kartalle merkitään uudempi (väärennetty) silta kauas -> yhdistyy heti myös P0:n kartalle.
    const fakeTile = idx(48, 48);
    p1.belief!.chart.terrain[fakeTile] = T.BRIDGE;
    p1.belief!.chart.seenAt[fakeTile] = 5;
    p1.belief!.chartVersion++;

    // P1:llä on joukko tukikohdassaan sekä valaisematon muuri kaukana pimeässä -> molemmat näkyvät P0:lle.
    const allyGuard = addUnit(w, 1, 'swordsman', { x: p1.base.x + 2, y: p1.base.y });
    const wallX = 48, wallY = 48;
    w.ground[0][idx(wallX, wallY)] = w.ground[1][idx(wallX, wallY)] = T.GRASS;
    const remoteWall = addBuilding(w, 1, 'wall', wallX, wallY);
    finishBuilding(w, remoteWall);
    stepScenario(s);

    const v0 = buildView(w, p0.belief!);
    expect(v0.ally?.linked).toBe(true);
    expect(v0.allyUnits.some((u) => u.id === allyGuard.id)).toBe(true);
    expect(v0.allyBuildings.some((b) => b.id === remoteWall.id)).toBe(true);
    expect(v0.chart.terrain[idx(wallX, wallY)]).toBe(T.BUILDING);

    // Toinen väärennetty silta toisessa ruudussa yhdistyy myös P0:lle.
    const fakeTile2 = idx(44, 44);
    p1.belief!.chart.terrain[fakeTile2] = T.BRIDGE;
    p1.belief!.chart.seenAt[fakeTile2] = 20;
    p1.belief!.chartVersion++;
    stepScenario(s);
    expect(buildView(w, p0.belief!).chart.terrain[fakeTile2]).toBe(T.BRIDGE);
  });

  it('kultaa ja puuta voi lahjoittaa 100 kerrallaan aina elävälle liittolaiselle etäisyydestä riippumatta', () => {
    const m = createMatch({ ...teamsSetup('lahjoitus-1'), teamSpawn: 'random' });
    const g0 = m.seat(0), g1 = m.seat(1);
    const startGold0 = g0.view().resources.gold;
    const startGold1 = g1.view().resources.gold;
    expect(g0.view().ally?.linked).toBe(true);

    expect(g0.donate('gold')).toBe(true);
    expect(g0.view().resources.gold).toBe(startGold0 - DONATE_AMOUNT);
    expect(g1.view().resources.gold).toBe(startGold1 + DONATE_AMOUNT);
    expect(g0.donate('wood')).toBe(true);
    expect(g0.donate('wood')).toBe(true);
    expect(g0.donate('wood')).toBe(false); // puu loppui (alku 200)
  });

  it('3 vs. 3: lahjoituksen vastaanottajan voi valita, eikä vihollinen tai oma itse kelpaa', () => {
    const m = createMatch({
      seed: 'lahjoitus-3v3', mapSize: MAP_SIZES.large,
      players: ([0, 0, 0, 1, 1, 1] as const).map((team, i) => ({ faction: i % 2 ? 'noble' as const : 'brute' as const, team, control: 'seat' as const, name: `P${i}` })),
    });
    const g = ([0, 1, 2, 3] as PlayerId[]).map((id) => m.seat(id));
    const gold = (i: number): number => g[i].view().resources.gold;
    const v0 = g[0].view();
    expect(v0.allies?.map((a) => [a.id, a.name, a.linked])).toEqual([[1, 'P1', true], [2, 'P2', true]]);
    expect(v0.allies?.every((a) => a.color !== undefined)).toBe(true);
    expect(v0.ally?.id).toBe(1);
    expect(g[3].view().allies?.map((a) => a.id)).toEqual([4, 5]);

    const [s0, s1, s2, s3] = [0, 1, 2, 3].map(gold);
    expect(g[0].donate('gold', 2)).toBe(true);
    expect([gold(0), gold(1), gold(2)]).toEqual([s0 - DONATE_AMOUNT, s1, s2 + DONATE_AMOUNT]);
    expect(g[0].view().log.at(-1)?.msg).toEqual({ k: 'donated', what: 'gold', amount: DONATE_AMOUNT, name: 'P2' });
    expect(g[2].view().log.at(-1)?.msg).toEqual({ k: 'receivedDonation', what: 'gold', amount: DONATE_AMOUNT, name: 'P0' });

    expect(g[0].donate('gold', 3)).toBe(false); // vihollinen
    expect(g[0].donate('gold', 0)).toBe(false); // oma itse
    expect(g[0].donate('gold', 7 as PlayerId)).toBe(false); // ei pelaajaa
    expect([gold(0), gold(3)]).toEqual([s0 - DONATE_AMOUNT, s3]);

    // Ilman vastaanottajaa lahja menee ensimmäiselle liittolaiselle kuten ennen.
    expect(g[0].donate('gold')).toBe(true);
    expect([gold(1), gold(2)]).toEqual([s1 + DONATE_AMOUNT, s2 + DONATE_AMOUNT]);

    // Pelistä lähtenyt liittolainen ei voi enää ottaa vastaan, mutta toiselle voi yhä lahjoittaa.
    m.resign(2);
    m.step();
    expect(g[0].view().allies?.find((a) => a.id === 2)?.linked).toBe(false);
    expect(g[0].donate('gold', 2)).toBe(false);
    expect(g[0].donate('gold', 1)).toBe(true);
  });
});

describe('joukkojen käskeminen liittolaisen alueella', () => {
  const allySeats: Seats = [
    { team: 0, base: { x: 15.5, y: 15.5 } },
    { team: 0, base: { x: 15.5, y: 80.5 } },
    { team: 1, base: { x: 85.5, y: 85.5 } },
  ];

  it('oma joukko liittolaisen valmiin rakennuksen valossa on live, tottelee heti ilman lähettiä eikä välky kahdella saman askeleen käskyllä', () => {
    const a = arena('true', undefined, undefined, { seats: allySeats, seasons: false, dayNight: false });
    const messenger = a.put(0, 'messenger', 17.5, 16.5);
    // Liittolaisen (P1) valmis parakki kaukana molemmista tukikohdista ja kuninkaista (keskus 51.5, 41.5, valo 7).
    a.raise('barracks', 50, 40, 1);
    const u = a.put(0, 'swordsman', 55.5, 41.5); // 4 ruutua rakennuksen keskeltä
    a.run(1);

    expect(a.b.ghosts.get(u.id)?.live).toBe(true);
    expect(a.b.ghosts.get(u.id)?.primary).toBe(true);
    expect(a.own(u)?.live).toBe(true);

    // Annetaan kaksi käskyä samalla askeleella ilman stepScenarioa välissä: refresh() ei saa sammuttaa live-tilaa eikä lähettää lähettiä.
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 56.5, y: 41.5 }] });
    expect(u.active).not.toBeNull();
    expect(u.active!.dest.x).toBeCloseTo(56.5, 1);
    expect(a.b.ghosts.get(u.id)?.live).toBe(true);
    expect(a.own(u)?.live).toBe(true);

    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 53.5, y: 41.5 }] });
    expect(u.active).not.toBeNull();
    expect(u.active!.dest.x).toBeCloseTo(53.5, 1);
    expect(a.b.ghosts.get(u.id)?.live).toBe(true);
    expect(a.own(u)?.live).toBe(true);

    expect(a.b.pending).toHaveLength(0);
    expect(a.b.expected).toHaveLength(0);
    expect(messenger.courier).toBeNull();
    expect(messenger.meetChiefId).toBe(0);
    expect(a.me.king.dispatches).toHaveLength(0);
    expect(a.b.log.some((l) => l.msg?.k === 'courierSent' || l.msg?.k === 'noFreeMessengers')).toBe(false);

    const xBefore = u.x;
    a.run(15);
    expect(u.x).toBeLessThan(xBefore);
  });

  it('oma joukko liittolaisen kuninkaan tai minikomentajan käskyalueella (myös näön ulkopuolella) on primary, valaisee ympäristönsä, tottelee heti ja kuolemasta kerrotaan', () => {
    const a = arena('true', undefined, undefined, { seats: allySeats, seasons: false, dayNight: false });
    const messenger = a.put(0, 'messenger', 17.5, 16.5);
    const allyKing = a.w.players[1]!.king;
    // Siirretään liittolaisen kuningas keskelle karttaa, kauas tukikohdista.
    allyKing.x = allyKing.px = allyKing.post.x = 50.5;
    allyKing.y = allyKing.py = allyKing.post.y = 45.5;
    a.run(1);

    // Oma joukko ~10,5 ruutua liittolaisen kuninkaasta: kuninkaan näön (9) ulkopuolella, mutta käskyalueen (11) sisällä.
    const farEnemyTile = idx(66, 45);
    expect(a.b.liveTerrain[farEnemyTile]).toBe(T.UNKNOWN);
    const u = a.put(0, 'swordsman', 61.0, 45.5);
    const foe = a.put(2, 'swordsman', 66.0, 45.5); // 5 ruutua omasta, 15,5 liittolaisen kuninkaasta
    foe.stance = 'dontAttack';
    u.stance = 'dontAttack';
    a.run(1);

    const g = a.b.ghosts.get(u.id)!;
    expect(g.live).toBe(true);
    expect(g.primary).toBe(true);
    expect(a.own(u)?.live).toBe(true);
    // Valaisee oman ympäristönsä: ruutu ja vihollinen oman näön (7) sisällä näkyvät.
    expect(a.b.liveTerrain[farEnemyTile]).not.toBe(T.UNKNOWN);
    expect(a.view(0).enemies.some((e) => e.id === foe.id)).toBe(true);

    // Tottelee käskyä heti ilman lähettiä.
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 60.0, y: 45.5 }] });
    expect(u.active).not.toBeNull();
    expect(a.b.pending).toHaveLength(0);
    expect(a.b.expected).toHaveLength(0);
    expect(messenger.courier).toBeNull();
    expect(a.me.king.dispatches).toHaveLength(0);

    // Kuolemasta liittolaisen käskyalueella ilmoitetaan omistajalle ja haamu poistuu.
    u.hp = 0; u.dead = true;
    a.run(1);
    expect(a.b.ghosts.has(u.id)).toBe(false);
    expect(a.own(u)).toBeUndefined();
    expect(a.b.log.some((l) => l.msg?.k === 'unitLost' && l.msg.kind === 'swordsman')).toBe(true);

    // Sama toimii myös liittolaisen minikomentajan käskyalueella (säde 8), kauas kuninkaista.
    const mini = a.put(1, 'minicommander', 45.5, 25.5);
    mini.stance = 'dontAttack';
    const beyondMiniTile = idx(58, 25); // 12,5 ruutua minikomentajasta (näkö 8), 5 ruutua omasta yksiköstä
    expect(a.b.liveTerrain[beyondMiniTile]).toBe(T.UNKNOWN);
    const uMini = a.put(0, 'swordsman', 53.0, 25.5); // 7,5 ruutua minikomentajasta
    uMini.stance = 'dontAttack';
    a.run(1);

    expect(a.b.ghosts.get(uMini.id)?.live).toBe(true);
    expect(a.b.ghosts.get(uMini.id)?.primary).toBe(true);
    expect(a.b.liveTerrain[beyondMiniTile]).not.toBe(T.UNKNOWN);
    a.command({ unitIds: [uMini.id], kind: 'move', points: [{ x: 52.0, y: 25.5 }] });
    expect(uMini.active).not.toBeNull();
    expect(a.b.pending).toHaveLength(0);
    expect(messenger.courier).toBeNull();
  });

  it('oma joukko liittolaisen tavallisen yksikön näössä on live ja tottelee heti, muttei ketjuta valoa eteenpäin', () => {
    const a = arena('true', undefined, undefined, { seats: allySeats, seasons: false, dayNight: false });
    const messenger = a.put(0, 'messenger', 17.5, 16.5);
    const allyKing = a.w.players[1]!.king;
    // Liittolaisen kuningas pitää liittolaisen scoutin ensisijaisesti valaisevana (etäisyys 10,5 <= 11).
    allyKing.x = allyKing.px = allyKing.post.x = 39.5;
    allyKing.y = allyKing.py = allyKing.post.y = 50.5;
    const allyScout = a.put(1, 'scout', 50.0, 50.5); // näkö 9 -> valaisee x = 59.0 asti
    a.run(1);
    expect(dist(allyKing, allyScout)).toBeLessThanOrEqual(11);

    // Ensimmäinen oma joukko on kaukana kaikista rakennuksista ja komentajista (17,5 ruutua liittolaisen kuninkaasta),
    // mutta liittolaisen scoutin näön (9) sisällä (7 ruutua scoutista).
    const u1 = a.put(0, 'swordsman', 57.0, 50.5);
    // Toinen oma joukko on liittolaisen scoutin näön ulkopuolella (11 ruutua scoutista), mutta vain u1:n näön (7) sisällä (4 ruutua u1:stä).
    const u2 = a.put(0, 'swordsman', 61.0, 50.5);
    a.run(1);

    const g1 = a.b.ghosts.get(u1.id)!;
    const g2 = a.b.ghosts.get(u2.id)!;
    expect(g1.live).toBe(true);
    expect(g1.primary).toBe(false);
    expect(a.own(u1)?.live).toBe(true);

    // Valo ei ketjutu: u2 jää pimeään (live: false) eikä u1 valaise maastoa scoutin näön ulkopuolelle.
    expect(g2.live).toBe(false);
    expect(a.own(u2)?.live).toBe(false);
    expect(a.b.liveTerrain[idx(62, 50)]).toBe(T.UNKNOWN);

    // u1 tottelee käskyjä heti ilman lähettiä, eikä toinen saman askeleen käsky sammuta live-tilaa.
    a.command({ unitIds: [u1.id], kind: 'move', points: [{ x: 56.0, y: 50.5 }] });
    expect(u1.active).not.toBeNull();
    expect(a.b.ghosts.get(u1.id)?.live).toBe(true);
    a.command({ unitIds: [u1.id], kind: 'move', points: [{ x: 55.5, y: 50.5 }] });
    expect(u1.active).not.toBeNull();
    expect(u1.active!.dest.x).toBeCloseTo(55.5, 1);
    expect(a.b.ghosts.get(u1.id)?.live).toBe(true);

    expect(a.b.pending).toHaveLength(0);
    expect(a.b.expected).toHaveLength(0);
    expect(messenger.courier).toBeNull();
    expect(a.me.king.dispatches).toHaveLength(0);
  });
});

describe('lähteneen omaisuus ja katsojatila', () => {
  it('lähteneen joukot, rakennukset, resurssit ja kaukaiset haamut siirtyvät liittolaiselle; ruokaraja voi ylittyä', () => {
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

    // P0 luovuttaa: kuningas kuolee, ja kaikki siirtyy (pelkkä kuninkaan kuolema ei siirrä mitään, ks. kingless.test.ts).
    p0.left = true; p0.king.hp = 0; p0.king.dead = true;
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
    g0.command({ unitIds: [v0.own[0].id], kind: 'move', points: [{ x: 50, y: 50 }] });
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
  it('neljä tekoälyä pelaa 2 vs. 2 -ottelua ja kestää yhden luovutuksen', () => {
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
    expect(parseClientMessage('{"t":"donate","what":"gold","to":2}')).toEqual({ t: 'donate', what: 'gold', to: 2 });
    expect(parseClientMessage('{"t":"donate","what":"wood","to":5}')).toEqual({ t: 'donate', what: 'wood', to: 5 });
    for (const to of ['6', '-1', '1.5', '"1"', 'true', '{}']) expect(parseClientMessage(`{"t":"donate","what":"gold","to":${to}}`)).toBeNull();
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

    b.setReady(true);
    await until(() => a.state.room!.seats[b.state.room!.you]?.ready, 'valmis');
    a.begin();
    await until(() => a.state.game && b.state.game, 'ottelu alkoi');
    expect(a.state.game!.view().mapSize).toBe(MAP_SIZES.large);
    expect(b.state.game!.view().mapSize).toBe(MAP_SIZES.large);
    expect(a.state.game!.view().ally?.id).toBe(1);
    expect(b.state.game!.view().ally?.id).toBe(0);
    expect(a.state.game!.view().allies?.map((x) => x.name)).toEqual(['Eero']); // nimet kulkevat myös joukkueottelussa

    // Lahjoitus valitulle liittolaiselle kulkee verkon yli, ja vastaanottaja näkee lahjoittajan nimen.
    const goldB = b.state.game!.view().resources.gold;
    expect(a.state.game!.donate('gold', 2)).toBe(false); // vihollinen: ei lähetetä lainkaan
    expect(a.state.game!.donate('gold', 1)).toBe(true);
    const got = (): boolean => b.state.game!.view().log.some((l) => l.msg?.k === 'receivedDonation' && l.msg.name === 'Aino');
    await until(() => { b.state.game!.step(); return got(); }, 'lahjoitus perillä');
    expect(b.state.game!.view().resources.gold).toBeGreaterThanOrEqual(goldB + DONATE_AMOUNT);

    // Aino luovuttaa -> jää katsojaksi, ottelu jatkuu, ja chatti toimii yhä.
    a.resign();
    await until(() => {
      a.state.game!.step(); b.state.game!.step();
      return a.state.game!.view().spectating && b.state.game!.view().ally?.kingAlive === false;
    }, 'katsojatila');
    expect(a.state.end).toBeNull();
    // Katsoja näkee vain liittolaisensa näkymän, eikä voi pyytää koko karttaa.
    a.setSpectate('omniscient');
    for (let i = 0, t = b.state.game!.view().tick; i < 500 && a.state.game!.view().tick < t + 5; i++) { await new Promise((r) => setTimeout(r, 10)); a.state.game!.step(); }
    expect(a.state.game!.view().omniscient ?? false).toBe(false);
    expect(a.state.game!.view().enemies).toEqual([]);
    a.say('Onnea taisteluun!');
    await until(() => b.state.chat.some((m) => m.text === 'Onnea taisteluun!'), 'katsojan chat-viesti');
  });
});
