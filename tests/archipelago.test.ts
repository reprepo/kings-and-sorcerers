// Saariston ottelu: asetelman tarkistus, ottelun alku saarilla, talven jääreunus ja maakäskyt toiselle saarelle.
import { describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { commandUnits } from '../src/sim/belief';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { drawDisc } from '../src/sim/chart';
import { computeRegions, sameIsland, shoreAt } from '../src/sim/regions';
import { createMatch } from '../src/sim/game';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZES, T, TPS, idx, type MatchSetup, type PlayerId, type Season, type UnitKind, type Vec } from '../src/sim/types';
import { addUnit, tileOf } from '../src/sim/world';

const seat = (team: number, faction: 'brute' | 'noble' = 'brute') => ({ faction, team: team as 0, control: 'seat' as const });
const islands = (seed: string, size: keyof typeof MAP_SIZES = 'large', extra: Partial<MatchSetup> = {}): MatchSetup =>
  ({ seed, mapKind: 'archipelago', mapSize: MAP_SIZES[size], players: [seat(0, 'brute'), seat(1, 'noble')], ...extra });

describe('Saariston asetelma', () => {
  it('pieni ja keskikokoinen kartta sekä harjoitusvihollinen hylätään selkein virhein', () => {
    expect(() => createScenario(islands('pieni', 'small'))).toThrow('Saaristo vaatii vähintään suuren kartan.');
    expect(() => createScenario(islands('keski', 'medium'))).toThrow('Saaristo vaatii vähintään suuren kartan.');
    expect(() => createScenario({ ...practice('harjoitus', 'brute', MAP_SIZES.large), mapKind: 'archipelago' })).toThrow('Harjoitusvihollinen ei ole käytettävissä Saaristossa.');
    expect(() => createScenario({ ...islands('oletus'), mapSize: undefined })).toThrow(/vähintään suuren kartan/);
  });

  it('jokainen aloittaa omalta saareltaan, myös 2 vs. 2 ja kuuden pelaajan FFA, eikä harjoitusvihollisen joukkoja ole', () => {
    const setups: MatchSetup[] = [
      islands('kaksin'),
      islands('tiimit', 'huge', { players: [seat(0), seat(0), seat(1), seat(1)], teamSpawn: 'random' }),
      islands('kuusi', 'large', { ffa: true, players: [0, 1, 2, 3, 4, 5].map((t) => seat(t)) }),
    ];
    for (const setup of setups) {
      const s = createScenario(setup), w = s.world;
      expect(w.mapKind).toBe('archipelago');
      expect(w.whirlpools).toEqual([]);
      expect(s.scripts).toEqual([]);
      expect(s.envoys).toHaveLength(setup.players.length);
      const starts = w.islands.filter((i) => i.kind === 'start'); // kaksi enemmän kuin pelaajia: loput ovat vapaita saaria
      expect(starts).toHaveLength(setup.players.length + 2);
      expect(starts.filter((i) => i.player !== null).map((i) => i.player)).toEqual(w.players.map((p) => p.id));
      const own = w.players.map((p) => w.regions.island[tileOf(p.base, w.mapSize)]);
      expect(new Set(own).size).toBe(setup.players.length);
      for (const p of w.players) {
        expect(w.units.filter((u) => u.owner === p.id).map((u) => u.kind)).toEqual(['commander']);
        expect(w.regions.island[tileOf(p.king, w.mapSize)]).toBe(own[p.id]);
        expect([p.gold, p.wood]).toEqual([550, 200]);
      }
      expect(w.ground[0].includes(T.BRIDGE)).toBe(false);
    }
  });

  it('näkymä ja paljastus kertovat karttatyypin, Mantereella kenttää ei ole', () => {
    const m = createMatch(islands('näkymä'));
    expect(m.seat(0).view().mapKind).toBe('archipelago');
    m.resign(1);
    for (let i = 0; i < 3 && !m.over; i++) m.step();
    expect(m.seat(0).reveal().mapKind).toBe('archipelago');
    const c = createMatch({ seed: 'klassinen', players: [seat(0), seat(1)] });
    expect('mapKind' in c.seat(0).view()).toBe(false);
  });

  it('liittolaiset aloittavat vierekkäin ilman tyhjää saarta välissä kaikilla kokoonpanoilla', () => {
    const line = (a: number, b: number): number[] => Array.from({ length: a + b }, (_, k) => (k < 2 * Math.min(a, b) ? k % 2 : a > b ? 0 : 1)); // puolet vuorotellen
    for (const size of ['large', 'huge', 'massive'] as const) for (const [a, b] of [[1, 2], [2, 1], [2, 2], [3, 1], [1, 3], [3, 2], [2, 3], [4, 1], [1, 4], [3, 3], [4, 2], [2, 4], [5, 1], [1, 5]] as const) for (let k = 0; k < 4; k++) {
      const { world: w } = createScenario(islands(`puolet${k}`, size, { players: line(a, b).map((t) => seat(t)) })), mid = w.mapSize / 2;
      const angle = (p: Vec): number => Math.atan2(p.y - mid, p.x - mid);
      // Kehä järjestyksessä: aloittavan pelaajan puoli tai null = tyhjä.
      const ring = w.islands.filter((i) => i.kind === 'start').sort((p, q) => angle(p.at) - angle(q.at))
        .map((i) => w.players.find((p) => Math.hypot(p.base.x - i.at.x, p.base.y - i.at.y) < 2)?.team ?? null);
      const at = (i: number): number | null => ring[(i + ring.length) % ring.length]!;
      const what = `${size} ${a}v${b} ${k}: ${ring.map((t) => t ?? '.').join('')}`;
      expect(ring.filter((t) => t === null).length, what).toBe(2);
      for (const team of [0, 1]) expect(ring.filter((t, i) => t === team && at(i - 1) !== team).length, what).toBe(1); // yksi yhtenäinen ryhmä
      if (a + b >= 4) expect(ring.some((t, i) => t !== null && at(i - 1) === null && at(i + 1) === null), what).toBe(false);
    }
  }, 120_000);

  it('scout ei tutki aloitussaaria: kohteesta ei voi päätellä, mikä niistä on tyhjä', () => {
    for (const players of [2, 4, 5, 6]) for (let k = 0; k < 4; k++) {
      const { world: w, envoys } = createScenario(islands(`vuoto${k}`, 'large', { ffa: true, players: Array.from({ length: players }, (_, t) => seat(t)) }));
      const starts = new Set(w.islands.filter((i) => i.kind === 'start').map((i) => w.regions.island[tileOf(i.at, w.mapSize)]));
      for (const e of envoys) for (const site of [e.fake, e.real]) {
        const isle = w.regions.island[tileOf(site.far, w.mapSize)];
        expect(isle).not.toBe(0);
        expect(starts.has(isle)).toBe(false);
      }
    }
  });

  it('palaava scout tutkii oman saaren rannan ja näkee lähimmän vapaan saaren rannan salmen yli', () => {
    const s = createScenario(islands('tiedustelu', 'huge')), w = s.world, p = w.players[0], N = w.mapSize;
    const own = w.regions.island[tileOf(p.base, N)], e = s.envoys[0];
    expect(w.regions.island[tileOf(e.fake.near, N)]).toBe(own);
    expect(w.regions.island[tileOf(e.real.near, N)]).toBe(own);
    const far = w.regions.island[tileOf(e.fake.far, N)];
    expect(far).not.toBe(0);
    expect(far).not.toBe(own);
    expect(w.islands.find((i) => w.regions.island[tileOf(i.at, N)] === far)?.player).toBeNull();
    finishBuilding(w, addBuilding(w, 0, 'main', Math.floor(p.base.x) - 1, Math.floor(p.base.y) - 1));
    for (let i = 0; i < 40 && !e.unit; i++) stepScenario(s);
    const scout = e.unit!;
    expect(scout.kind).toBe('scout');
    expect(scout.rowing).toBe(true); // tulee mereltä, oppilas veneessä
    expect(own).not.toBe(0);
    expect(scout.sketch!.terrain[tileOf(e.fake.near, N)]).not.toBe(T.UNKNOWN);
    expect(scout.sketch!.terrain[tileOf(e.fake.far, N)]).not.toBe(T.UNKNOWN);
    expect(e.deception.fakeBridgeTiles).toEqual([]);
    const chart = p.belief!.chart.terrain, far2 = tileOf(e.fake.far, N);
    expect(chart[far2]).toBe(T.UNKNOWN);
    for (let i = 0; i < 60 * TPS && chart[far2] === T.UNKNOWN; i++) stepScenario(s);
    expect(chart[far2]).toBe(w.ground[0][far2]); // piirros on perillä, ja vastaranta näkyy pelaajan kartalla
  });
});

describe('velhon oppilas saapuu scoutin veneessä', () => {
  it.each(['summer', 'winter'] as const)('%s: oppilas istuu kyydissä rantaan asti, nousee maihin ja kävelee kotiin', (startSeason) => {
    const s = createScenario({ ...islands('vene', 'huge'), startSeason }), w = s.world, p = w.players[0], N = w.mapSize, e = s.envoys[0];
    finishBuilding(w, addBuilding(w, 0, 'main', Math.floor(p.base.x) - 1, Math.floor(p.base.y) - 1));
    for (let i = 0; i < 40 && !e.unit; i++) stepScenario(s);
    const scout = e.unit!, pupil = e.pupil!;
    expect([pupil.aboard, scout.cargo]).toEqual([scout.id, [pupil.id]]);
    for (let i = 0; i < 20 * TPS && pupil.aboard; i++) {
      expect(w.ground[0][tileOf(scout, N)] === T.WATER).toBe(scout.rowing);
      stepScenario(s);
    }
    expect([pupil.aboard, scout.cargo]).toEqual([0, []]);
    for (let i = 0; i < 30 * TPS && pupil.safe; i++) {
      expect(w.ground[0][tileOf(pupil, N)]).not.toBe(T.WATER); // ei koskaan vedessä ilman venettä
      stepScenario(s);
    }
    expect(pupil.dead).toBe(false);
    expect(Math.hypot(pupil.x - p.base.x, pupil.y - p.base.y)).toBeLessThan(10);
  });
});

describe('talvi Saaristossa', () => {
  it('vain kolmen ruudun reunus saarten ympärillä jäätyy, avomeri pysyy auki eikä jää yhdistä saaria', () => {
    for (const [seed, size] of [['jää-1', 'large'], ['jää-2', 'huge'], ['jää-3', 'massive']] as const) {
      const summer = createScenario(islands(seed, size)).world;
      const w = createScenario(islands(seed, size, { startSeason: 'winter' as Season })).world, N = w.mapSize;
      expect(w.climate.iceActive).toBe(true);
      let ice = 0, open = 0, wrong = 0;
      for (let i = 0; i < N * N; i++) {
        const was = summer.ground[0][i], now = w.ground[0][i];
        if (was !== T.WATER) { if (now !== was) wrong++; continue; }
        const x = i % N, y = Math.floor(i / N);
        // Jäätyy, jos maata on enintään 3 ruudun päässä (dx² + dy² ≤ 10).
        let rim = false;
        for (let dy = -3; dy <= 3 && !rim; dy++) for (let dx = -3; dx <= 3 && !rim; dx++) {
          const tx = x + dx, ty = y + dy;
          rim = dx * dx + dy * dy <= 10 && tx >= 0 && ty >= 0 && tx < N && ty < N && summer.ground[0][idx(tx, ty, N)] !== T.WATER;
        }
        if (rim !== (now === T.ICE)) wrong++;
        if (now === T.ICE) ice++; else open++;
      }
      expect(wrong).toBe(0);
      expect(ice).toBeGreaterThan(0);
      expect(open).toBeGreaterThan(ice);
      // Jäällä kävellen ei pääse toiselle saarelle: jää maaksi laskettuna saaria on yhtä monta.
      const walk = computeRegions(Uint8Array.from(w.ground[0], (t) => (t === T.ICE ? T.GRASS : t)));
      expect(walk.islandCount).toBe(w.islands.length);
    }
  });

  it('Mantereella joet jäätyvät kokonaan kuten ennenkin', () => {
    const w = createScenario({ seed: 'joki', mapSize: MAP_SIZES.medium, startSeason: 'winter', players: [seat(0), seat(1)] }).world;
    const N = w.mapSize;
    for (let i = 0; i < N * N; i++) {
      if (w.ground[0][i] !== T.WATER) continue;
      const x = i % N + 0.5, y = Math.floor(i / N) + 0.5;
      expect(w.whirlpools.some((p) => Math.hypot(p.x - x, p.y - y) <= p.r + 0.35)).toBe(true);
    }
  });
});

describe('maakäsky toiselle saarelle', () => {
  it('ei kaadu eikä jumita massiivisella kartalla: joukot jäävät omalle saarelle', () => {
    for (const known of [false, true]) {
      const s = createScenario(islands('salmi', 'massive')), w = s.world, p = w.players[0], b = p.belief!;
      if (known) { drawDisc(b.chart, w.ground[0], w.mapSize / 2, w.mapSize / 2, w.mapSize, 0); b.chartVersion++; }
      const kinds: UnitKind[] = ['swordsman', 'archer', 'worker', 'cavalry', 'catapult'];
      const ids = [p.king.id];
      for (let i = 0; i < 60; i++) ids.push(addUnit(w, 0, kinds[i % 5], { x: p.base.x - 3 + (i % 10) * 0.6, y: p.base.y + 2 + Math.floor(i / 10) * 0.6 }, b.chart.terrain.slice()).id);
      const target = w.players[1].base;
      expect(sameIsland(w.regions, p.base, target)).toBe(false);
      const plan = createMatch(islands('salmi', 'massive')).seat(0);
      const t0 = performance.now();
      plan.planRoute([plan.view().own[0].id], [target]);
      commandUnits(w, b, { unitIds: ids, kind: 'move', points: [target] });
      for (let i = 0; i < 40 * TPS; i++) stepScenario(s);
      expect(performance.now() - t0).toBeLessThan(15_000);
      for (const u of w.units) if (u.owner === 0) expect(shoreAt(w.regions, u)).toBe(w.regions.island[tileOf(p.base, w.mapSize)]);
    }
  }, 60_000);

  it('tekoäly pelaa Saaristossa kaatumatta', () => {
    const match = createMatch(islands('tekoäly'));
    const ais = [createAi({ seed: 'a', level: 'normal' }), createAi({ seed: 'b', level: 'hard' })];
    while (match.tick < 3 * 60 * TPS) {
      ais.forEach((ai, i) => ai.step(match.seat(i as PlayerId)));
      match.step();
    }
    expect(match.over).toBe(false);
    expect(match.seat(0).view().buildings.length).toBeGreaterThan(0);
  }, 60_000);
});
