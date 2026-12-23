// Merimiinat (UUDET_JOUKOT.md, luku 3): laskeminen, laukeaminen, näkyvyys, raivaus, kartta, kiertäminen ja väärennetty kenttä.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { ViewDecoder, ViewEncoder } from '../src/net/codec';
import { parseClientMessage } from '../src/net/protocol';
import { emptyChart, mergeChart } from '../src/sim/chart';
import { forgeSketch, forgeryLies, openSketch } from '../src/sim/deceit';
import { SEA_MINE, TRAINING } from '../src/sim/data';
import { revealOf } from '../src/sim/game';
import { clearMinesOf, minesOf } from '../src/sim/mines';
import { T, TPS, idx, type MapEdit, type PlayerId, type UnitKind, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { maxHpOf, type SeaMine, type Unit } from '../src/sim/world';
import { DUEL, FOUR, arena, gap, type Arena } from './arena';

beforeAll(() => setLang('en'));
afterAll(() => setLang(DEFAULT_LANG));

/** Salmi x = 45..56. Sen keskellä on saari (x = 49..52, y = 30..50), jonka voi kiertää idästä tai lännestä. */
function sea(t: Uint8Array): void {
  for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER;
}
function split(t: Uint8Array): void {
  sea(t);
  for (let y = 30; y <= 50; y++) for (let x = 49; x <= 52; x++) t[idx(x, y)] = T.GRASS;
}
type Opts = Parameters<typeof arena>[3];
const isles = (opts: Opts = {}, shape = sea, chart: 'true' | 'blank' = 'true'): Arena => {
  const a = arena(chart, shape, undefined, { mapKind: 'archipelago', seats: DUEL, seasons: false, dayNight: false, ...opts });
  for (const p of a.w.players) { p.gold = 1000; a.raise('futuristicTech', p.team === 0 ? 4 : 88, p.id < 2 ? 4 : 30, p.id); }
  return a;
};
const p = (x: number, y: number): Vec => ({ x, y });
const calm = (a: Arena, kind: UnitKind, x: number, y: number, owner: PlayerId = 0): Unit => {
  const u = a.put(owner, kind, x, y);
  u.stance = 'dontAttack';
  return u;
};
const lay = (a: Arena, x: number, y: number, owner: PlayerId = 0): SeaMine => {
  const m: SeaMine = { id: a.w.players[owner].ids.next++, owner, team: a.w.players[owner].team, x, y };
  a.w.seaMines.push(m);
  return m;
};
const row = (n: number, x = 47.5, y = 20.5): Vec[] => Array.from({ length: n }, (_, i) => p(x + (i % 6) * 1.5, y + Math.floor(i / 6) * 1.5));
const marks = (a: Arena, of: PlayerId = 0): number => a.view(of).chart.seaMines.size;
const formatLies = (a: Arena): string => forgeryLies(a.w, 0).join(' ');

describe('laskeminen', () => {
  it('laiva laskee rivin järjestyksessä ja jokainen miina maksaa 15 kultaa laskuhetkellä', () => {
    const a = isles(), ship = calm(a, 'minelayer', 50.5, 30.5), spots = row(4);
    a.command({ unitIds: [ship.id], kind: 'mine', points: spots });
    expect(a.me.gold).toBe(1000);
    expect(a.view().plannedMines).toEqual(spots);
    a.until(() => a.w.seaMines.length === 1, 900);
    expect([a.w.seaMines[0].x, a.w.seaMines[0].y, a.me.gold]).toEqual([spots[0].x, spots[0].y, 1000 - SEA_MINE.gold]);
    a.run(1);
    expect(a.view().plannedMines).toEqual(spots.slice(1));
    a.until(() => a.w.seaMines.length === 4, 900);
    expect(a.w.seaMines.map((m) => p(m.x, m.y))).toEqual(spots);
    expect(a.me.gold).toBe(1000 - 4 * SEA_MINE.gold);
    a.run(TPS);
    expect(a.view().plannedMines).toBeUndefined();
    expect(a.own(ship)!.queue).toEqual([]);
    expect(a.view().seaMines).toHaveLength(4);
  });

  it('miinoja on enintään 12, ja kullan loppuminen pysäyttää rivin: kummastakin kerrotaan', () => {
    const a = isles(), ship = calm(a, 'minelayer', 50.5, 24.5);
    for (let i = 0; i < SEA_MINE.max - 1; i++) lay(a, 46.5, 60.5 + i);
    a.command({ unitIds: [ship.id], kind: 'mine', points: row(3) });
    a.run(20 * TPS);
    expect(minesOf(a.w, 0)).toHaveLength(SEA_MINE.max);
    expect(a.texts().filter((t) => t.includes(`${SEA_MINE.max}`))).toHaveLength(1);

    const b = isles(), poor = calm(b, 'minelayer', 50.5, 24.5);
    b.me.gold = SEA_MINE.gold + 1;
    b.command({ unitIds: [poor.id], kind: 'mine', points: row(3) });
    b.run(20 * TPS);
    expect([minesOf(b.w, 0).length, b.me.gold]).toEqual([1, 1]);
    expect(b.texts().filter((t) => t.includes(`${SEA_MINE.gold}`))).toHaveLength(1);
  });

  it('miinan voi laskea vain veteen, ja vain miinalaiva laskee', () => {
    const a = isles(), ship = calm(a, 'minelayer', 47.5, 24.5), other = calm(a, 'fighterShip', 50.5, 26.5);
    a.command({ unitIds: [ship.id, other.id], kind: 'mine', points: [p(43.5, 20.5), p(46.5, 20.5)] });
    a.run(15 * TPS);
    expect(a.w.seaMines.map((m) => m.x)).toEqual([46.5]);
    expect(other.current).toBeNull();
    a.command({ unitIds: [other.id], kind: 'mine', points: [p(50.5, 20.5)] });
    a.run(15 * TPS);
    expect(a.w.seaMines).toHaveLength(1);
  });

  it('kaksi laivaa jakaa rivin, eikä samaan paikkaan tule kahta miinaa', () => {
    const a = isles(), ships = [calm(a, 'minelayer', 48.5, 24.5), calm(a, 'minelayer', 53.5, 24.5)];
    a.command({ unitIds: ships.map((u) => u.id), kind: 'mine', points: row(6) });
    a.run(30 * TPS);
    const at = minesOf(a.w, 0);
    expect(at).toHaveLength(6);
    for (const m of at) for (const o of at) if (m !== o) expect(gap(m, o)).toBeGreaterThan(SEA_MINE.gap / 2);
    expect(a.me.gold).toBe(1000 - 6 * SEA_MINE.gold);
  });

  it('käsky kulkee jonossa, ja seuraava vaihe alkaa rivin jälkeen', () => {
    const a = isles(), ship = calm(a, 'minelayer', 50.5, 24.5);
    a.command({ unitIds: [ship.id], points: [p(50.5, 22.5)], then: [{ kind: 'mine', points: row(2) }, { kind: 'move', points: [p(50.5, 40.5)] }] });
    a.until(() => minesOf(a.w, 0).length === 2, 900);
    a.until(() => gap(ship, p(50.5, 40.5)) < 1.5, 900);
  });
});

describe('laukeaminen', () => {
  const run = (kind: UnitKind, m: (a: Arena) => SeaMine = (a) => lay(a, 50.5, 30.5, 1)) => {
    const a = isles(), mine = m(a), ship = calm(a, kind, 50.5, 22.5);
    a.command({ unitIds: [ship.id], points: [p(50.5, 40.5)] });
    a.run(25 * TPS);
    return { a, mine, ship };
  };

  it('miina upottaa kuljetuslaivan, mutta hävittäjälaiva kestää yhden', () => {
    expect(SEA_MINE).toMatchObject({ gold: 15, max: 12, damage: 160, radius: 1.5, trigger: 0.8 });
    const t = run('transportShip');
    expect([t.ship.dead, t.mine.gone]).toEqual([true, true]);
    const f = run('fighterShip');
    expect([f.ship.dead, f.mine.gone]).toEqual([false, true]);
    expect(f.ship.hp).toBeGreaterThan(0.4 * STATS.fighterShip.hp);
    expect(gap(f.ship, p(50.5, 40.5))).toBeLessThan(1.5);
  });

  it('laukeaa vasta 0,8 ruudun päästä, kerran, ja räjähdys satuttaa kaikkia säteellä', () => {
    const a = isles(), mine = lay(a, 50.5, 30.5, 1), near = calm(a, 'battleship', 51.5, 30.5), own = calm(a, 'battleship', 49.3, 30.5, 1);
    for (const u of [near, own]) u.rooted = true;
    near.x = 50.5 + SEA_MINE.trigger + 0.05;
    a.run(5);
    expect(mine.gone).toBeUndefined();
    near.x = 50.5 + SEA_MINE.trigger - 0.05;
    a.run(1);
    expect(mine.gone).toBe(true);
    expect(a.w.hits.filter((h) => h.splash === SEA_MINE.radius)).toHaveLength(1);
    expect([near.hp < maxHpOf(a.w, near), own.hp < maxHpOf(a.w, own)]).toEqual([true, true]);
    const hp = near.hp;
    a.run(40);
    expect(near.hp).toBe(hp);
  });

  it('soutava lähetti laukaisee, omat ja liittolaiset eivät', () => {
    const a = isles({ seats: FOUR }), m = lay(a, 50.5, 30.5, 1);
    const boat = calm(a, 'scout', 50.5, 30.5);
    a.run(2);
    expect([boat.dead, m.gone]).toEqual([true, true]);
    const own = lay(a, 50.5, 60.5), mine = calm(a, 'fighterShip', 50.5, 60.5), ally = calm(a, 'transportShip', 50.8, 61, 2);
    a.run(5);
    expect([own.gone, mine.hp, ally.hp]).toEqual([undefined, maxHpOf(a.w, mine), maxHpOf(a.w, ally)]);
  });

  it('sukelluksissa oleva sukellusvene ei laukaise miinaa, pinnalla oleva laukaisee', () => {
    const a = isles(), m = lay(a, 50.5, 30.5, 1), deep = calm(a, 'submarine', 50.5, 30.5);
    a.run(2);
    expect([m.gone, deep.dived]).toEqual([undefined, true]);
    const shore = lay(a, 45.5, 50.5, 1), up = calm(a, 'submarine', 45.5, 50.5);
    a.run(2);
    expect([shore.gone, up.dead]).toEqual([true, true]);
  });

  it('jään alla oleva miina ei räjähdä', () => {
    const a = isles(), m = lay(a, 50.5, 30.5, 1), ship = calm(a, 'fighterShip', 50.5, 30.5);
    a.w.ground[0][idx(50, 30)] = T.ICE;
    ship.rooted = true;
    a.run(1);
    expect(m.gone).toBeUndefined();
    a.w.ground[0][idx(50, 30)] = T.WATER; // jäät lähtivät, miina on tallella
    a.run(1);
    expect(m.gone).toBe(true);
  });
});

describe('näkyvyys ja kartta', () => {
  it('vihollinen huomaa miinan 2 ruudun päästä, sukellusvene ja miinalaiva 4 ruudun päästä', () => {
    for (const [kind, far, near] of [['fighterShip', 2.1, 1.9], ['submarine', 4.1, 3.9], ['minelayer', 4.1, 3.9]] as const) {
      const a = isles(), m = lay(a, 50.5, 30.5, 1), ship = calm(a, kind, 50.5, 30.5 + far);
      ship.rooted = true;
      a.run(1);
      expect([kind, marks(a)]).toEqual([kind, 0]);
      ship.y = 30.5 + near;
      a.run(1);
      if (kind !== 'minelayer' || !m.gone) expect([kind, marks(a)]).toEqual([kind, 1]);
    }
  });

  it('huomaamattomasta miinasta ei kulje mitään viholliselle, liittolainen näkee miinat', () => {
    const a = isles({ seats: FOUR });
    calm(a, 'fighterShip', 50.5, 33.5, 1);
    const bare = JSON.stringify(stable(a, 1));
    lay(a, 50.5, 30.5);
    const view = a.view(1);
    expect(JSON.stringify(stable(a, 1))).toBe(bare);
    expect(view.seaMines).toBeUndefined();
    const coder = new ViewEncoder(), back = new ViewDecoder().decode(coder.encode(view));
    expect(back.chart.seaMines.size).toBe(0);
    a.run(1);
    expect(a.view(2).seaMines).toEqual([expect.objectContaining({ x: 50.5, y: 30.5, own: false })]);
    expect(a.view(0).seaMines).toEqual([expect.objectContaining({ own: true })]);
    expect(Object.keys(a.view(0).seaMines![0]).sort()).toEqual(['id', 'own', 'x', 'y']);
  });

  it('merkintä ei haalistu, mutta poistuu, kun paikka nähdään raivatuksi', () => {
    const a = isles(), m = lay(a, 50.5, 30.5, 1), ship = calm(a, 'fighterShip', 50.5, 32.3);
    a.run(2);
    expect(marks(a)).toBe(1);
    expect(Object.keys([...a.view().chart.seaMines.values()][0]).sort()).toEqual(['id', 'x', 'y']);
    a.command({ unitIds: [ship.id], points: [p(50.5, 50.5)] });
    a.run(10 * TPS);
    expect(marks(a)).toBe(1);
    m.gone = true;
    a.run(5);
    expect(marks(a)).toBe(1); // kukaan ei ole katsonut
    a.command({ unitIds: [ship.id], points: [p(50.5, 31.5)] });
    a.until(() => marks(a) === 0, 600);
  });

  it('sukellusvene piirtää miinan omaan piirrokseensa ja karttojen yhdistäminen tuo sen kartalle', () => {
    const a = isles({ faction: 'noble' }), m = lay(a, 50.5, 30.5, 1), sub = calm(a, 'submarine', 50.5, 33.5);
    a.run(10);
    expect([...sub.sketch!.seaMines.keys()]).toEqual([m.id]);
    const c = emptyChart();
    mergeChart(c, sub.sketch!);
    expect([...c.seaMines.values()]).toEqual([{ id: m.id, x: m.x, y: m.y }]);
  });

  it('pudonneen pelaajan miinat katoavat', () => {
    const a = isles({ seats: FOUR }), gone = lay(a, 50.5, 30.5, 1), stay = lay(a, 50.5, 34.5, 3);
    clearMinesOf(a.w, 1);
    expect([gone.gone, stay.gone]).toEqual([true, undefined]);
  });
});
/** Näkymän osat, joista miinan voisi päätellä. */
const stable = (a: Arena, of: 0 | 1): unknown => { const v = a.view(of); return { ...v, chart: { ...v.chart, terrain: 0, seenAt: 0, marks: [...v.chart.marks], buildings: [...v.chart.buildings], seaMines: [...v.chart.seaMines] }, liveTerrain: 0 }; };

describe('oma miina omistajan kartalla', () => {
  const ids = (a: Arena, of: PlayerId = 0): number[] => (a.view(of).seaMines ?? []).map((m) => m.id);

  it('pimeässä räjähtänyt jää kartalle ja rajaan, kunnes omistaja näkee paikan', () => {
    const a = isles(), m = lay(a, 50.5, 60.5), foe = calm(a, 'transportShip', 50.5, 63.5, 1);
    a.run(2);
    expect(ids(a)).toEqual([m.id]);
    const before = a.texts().length;
    a.command({ unitIds: [foe.id], points: [p(50.5, 55.5)] }, 1);
    a.until(() => !!m.gone, 300);
    a.run(5 * TPS);
    expect([ids(a), a.texts().length]).toEqual([[m.id], before]);
    // Raja lasketaan omistajan tiedosta: muuten kahdestoista laskettu kertoisi räjähdyksestä.
    for (let i = 0; i < SEA_MINE.max - 1; i++) lay(a, 46.5, 70.5 + i);
    const ship = calm(a, 'minelayer', 50.5, 24.5);
    a.command({ unitIds: [ship.id], kind: 'mine', points: [p(50.5, 22.5)] });
    a.run(10 * TPS);
    expect(minesOf(a.w, 0)).toHaveLength(SEA_MINE.max - 1);
    calm(a, 'fighterShip', 50.5, 56.5);
    a.run(2);
    expect(ids(a)).not.toContain(m.id);
    expect(ids(a)).toHaveLength(SEA_MINE.max - 1);
  });

  it('nähty räjähdys poistaa miinan heti, ja vihollisen pimeässä raivaama jää kartalle', () => {
    const a = isles(), seen = lay(a, 50.5, 30.5), far = lay(a, 50.5, 70.5);
    calm(a, 'fighterShip', 50.5, 26.5);
    const foe = calm(a, 'transportShip', 50.5, 33.5, 1);
    calm(a, 'minelayer', 50.5, 72.5, 1);
    a.command({ unitIds: [foe.id], points: [p(50.5, 28.5)] }, 1);
    a.until(() => !!seen.gone, 300);
    a.run(1);
    expect(ids(a)).not.toContain(seen.id);
    a.run(2 * TPS);
    expect([far.gone, ids(a)]).toEqual([true, [far.id]]);
  });

  it('liittolainen kertoo näkemästään yhteydessä, ja pudonneen liittolaisen miinat poistuvat heti', () => {
    const a = isles({ seats: FOUR }), m = lay(a, 50.5, 60.5), theirs = lay(a, 50.5, 80.5, 2);
    a.run(2);
    expect([a.w.players[2].team, ids(a, 0), ids(a, 2)]).toEqual([a.w.players[0].team, [m.id, theirs.id], [m.id, theirs.id]]);
    m.gone = true;
    a.run(2);
    expect([ids(a, 0), ids(a, 2)]).toEqual([[m.id, theirs.id], [m.id, theirs.id]]);
    calm(a, 'fighterShip', 50.5, 57.5, 2);
    a.run(3);
    expect([ids(a, 0), ids(a, 2)]).toEqual([[theirs.id], [theirs.id]]);
    clearMinesOf(a.w, 2);
    a.run(1);
    expect(ids(a, 0)).toEqual([]);
  });
});

describe('raivaus', () => {
  it('jouten oleva miinalaiva kerää 4 ruudun päässä olevat miinat turvallisesti, yhden kerrallaan', () => {
    const a = isles(), ms = [lay(a, 50.5, 31.5, 1), lay(a, 51.5, 33.5, 1), lay(a, 50.5, 36.5, 1)], own = lay(a, 49.5, 31.5), ship = calm(a, 'minelayer', 50.5, 30.5);
    a.run(5);
    expect(ms.filter((m) => m.gone).length).toBeLessThanOrEqual(1);
    a.run(3 * TPS);
    expect(ms.map((m) => !!m.gone)).toEqual([true, true, false]);
    expect([own.gone, ship.hp]).toEqual([undefined, maxHpOf(a.w, ship)]);
    expect(a.w.hits).toEqual([]);
    expect(marks(a)).toBe(0);
  });

  it('miinalaiva ajaa kartan miinakentän läpi sitä raivaten', () => {
    const a = isles(), ship = calm(a, 'minelayer', 50.5, 22.5);
    const ms = row(8, 45.5, 30.5).map((q) => lay(a, q.x, q.y, 1));
    for (const m of ms) a.b.chart.seaMines.set(m.id, { id: m.id, x: m.x, y: m.y });
    a.command({ unitIds: [ship.id], points: [p(50.5, 40.5)] });
    a.until(() => gap(ship, p(50.5, 40.5)) < 1.5, 900);
    expect(ship.hp).toBe(maxHpOf(a.w, ship));
    expect(ms.filter((m) => m.gone).length).toBeGreaterThan(4);
  });

  it('myös miinoja laskeva laiva raivaa tieltään vihollisen miinat', () => {
    const a = isles(), ship = calm(a, 'minelayer', 50.5, 22.5), ms = [lay(a, 50.5, 28.5, 1), lay(a, 50.5, 34.5, 1)];
    for (const m of ms) a.b.chart.seaMines.set(m.id, { id: m.id, x: m.x, y: m.y });
    a.me.gold = 500;
    a.command({ unitIds: [ship.id], kind: 'mine', points: [p(50.5, 40.5)] });
    a.until(() => minesOf(a.w, 0).length === 1, 900);
    expect([ship.hp, ms.map((m) => !!m.gone)]).toEqual([maxHpOf(a.w, ship), [true, true]]);
  });
});

describe('kiertäminen', () => {
  const field = (a: Arena, real: boolean, x0: number): void => {
    for (let x = x0; x < x0 + 4; x += 1.5) {
      const m = lay(a, x, 40.5, 1);
      if (!real) m.gone = true;
      a.b.chart.seaMines.set(m.id, { id: m.id, x: m.x, y: m.y });
    }
  };
  const sail = (a: Arena, x: number): { side: 'länsi' | 'itä'; ship: Unit } => {
    const ship = calm(a, 'fighterShip', x, 22.5);
    let side: 'länsi' | 'itä' = 'länsi';
    a.command({ unitIds: [ship.id], points: [p(x, 60.5)] });
    a.run(45 * TPS, () => { if (Math.abs(ship.y - 40.5) < 1) side = ship.x < 50 ? 'länsi' : 'itä'; });
    expect(gap(ship, p(x, 60.5))).toBeLessThan(2);
    return { side, ship };
  };

  it('laiva kiertää kartalla olevat miinat toista reittiä ja väärennetty kenttä ohjaa sitä samalla tavalla', () => {
    expect(sail(isles({}, split), 47.5).side).toBe('länsi');
    for (const real of [true, false]) {
      const a = isles({}, split);
      field(a, real, 45.5);
      const { side, ship } = sail(a, 47.5);
      expect([real, side, ship.hp]).toEqual([real, 'itä', maxHpOf(a.w, ship)]);
    }
  });

  it('jos muuta reittiä ei ole, laiva menee miinakentän läpi', () => {
    const a = isles({}, split);
    field(a, false, 45.5); field(a, false, 53.5);
    sail(a, 47.5);
  });

  it('kartalle merkitsemätön miina ei vaikuta reittiin, eikä se näy esikatselussa', () => {
    const a = isles({}, split);
    const ship = calm(a, 'fighterShip', 47.5, 22.5), free = a.preview([ship], p(47.5, 60.5));
    for (const x of [45.5, 47, 48.5]) lay(a, x, 40.5, 1);
    expect(a.preview([ship], p(47.5, 60.5))).toEqual(free);
    field(a, false, 45.5);
    expect(a.preview([ship], p(47.5, 60.5))).not.toEqual(free);
  });
});

describe('väärennetty kenttä', () => {
  const ready = () => {
    const a = isles({ faction: 'brute' }, split), scout = calm(a, 'scout', 44.5, 40.5), mage = calm(a, 'sorcerer', 42.5, 40.5, 1);
    scout.stance = mage.stance = 'dontAttack';
    mage.mana = 100; mage.cloakUntil = 1e6;
    a.command({ unitIds: [mage.id], kind: 'cast', spell: 'mindControl', targetId: scout.id }, 1);
    a.until(() => scout.thrall !== null, 400);
    mage.mana = 100;
    return { a, scout };
  };

  it('velho piirtää olemattomia miinoja ja poistaa oikeita, ja ottelun jälkeen väärennös paljastuu', () => {
    const { a, scout } = ready(), real = lay(a, 47.5, 45.5, 1);
    scout.sketch!.seaMines.set(real.id, { id: real.id, x: real.x, y: real.y });
    const edits: MapEdit[] = [{ type: 'addMine', x: 46.5, y: 35.5 }, { type: 'addMine', x: 48, y: 35.5 }, { type: 'removeMine', id: real.id }];
    expect(forgeSketch(a.w, 1, scout.id, [{ type: 'addMine', x: 30.5, y: 35.5 }])).toBe('notPossible'); // maalla
    expect(forgeSketch(a.w, 1, scout.id, [{ type: 'addMine', x: 200, y: 35.5 }])).toBe('notPossible');
    expect(forgeSketch(a.w, 1, scout.id, Array.from({ length: 5 * SEA_MINE.max + 1 }, () => ({ type: 'addMine' as const, x: 46.5, y: 36.5 })))).toBe('notPossible'); // liikaa kerralla
    expect(forgeSketch(a.w, 1, scout.id, edits)).toBe('ok');
    const c = openSketch(a.w, 1, scout.id)!;
    expect([...c.seaMines.values()].map((m) => [m.x, m.y])).toEqual([[46.5, 35.5], [48, 35.5]]);
    expect([...c.seaMines.values()].every((m) => Object.keys(m).sort().join() === 'id,x,y')).toBe(true);
    expect(minesOf(a.w, 1)).toEqual([real]); // olematon miina ei vie paikkaa eikä räjähdä
    expect(formatLies(a)).toMatch(/added 2 mines/);
    expect(formatLies(a)).toMatch(/removed 1 mine\b/);
    expect(revealOf(a.s, 0).fakes).toEqual([{ by: 1, delivered: false, mines: [p(46.5, 35.5), p(48, 35.5)], goneMines: [p(47.5, 45.5)] }]);
  });

  it('olematon miina ei räjähdä ja katoaa kartalta, kun laiva käy katsomassa', () => {
    const { a, scout } = ready();
    expect(forgeSketch(a.w, 1, scout.id, [{ type: 'addMine', x: 46.5, y: 36.5 }])).toBe('ok');
    for (const m of scout.sketch!.seaMines.values()) a.b.chart.seaMines.set(m.id, { ...m });
    expect(marks(a)).toBe(1);
    const ship = calm(a, 'transportShip', 46.5, 37.5);
    a.run(3);
    expect([marks(a), ship.hp]).toEqual([0, maxHpOf(a.w, ship)]);
  });
});

describe('verkko', () => {
  const read = (m: unknown): unknown => parseClientMessage(JSON.stringify(m));
  it('miinakäsky ja kartan miinamuutokset kelpaavat, väärät arvot torjutaan', () => {
    const spec = { unitIds: [1], kind: 'mine', points: [{ x: 1, y: 2 }, { x: 2.5, y: 2 }] };
    expect(read({ t: 'cmd', spec })).toEqual({ t: 'cmd', spec });
    const queued = { unitIds: [1], kind: 'move', points: [{ x: 1, y: 2 }], then: [{ kind: 'mine', points: spec.points }] };
    expect(read({ t: 'cmd', spec: queued })).toEqual({ t: 'cmd', spec: queued });
    expect(read({ t: 'cmd', spec: { ...spec, kind: 'minefield' } })).toBeNull();
    expect(read({ t: 'cmd', spec: { ...spec, points: [{ x: 'a', y: 2 }] } })).toBeNull();
    const edits = (e: unknown): unknown => read({ t: 'forgeSketch', unitId: 4, edits: [e] });
    expect(edits({ type: 'addMine', x: 3.5, y: 4, extra: 1 })).toEqual({ t: 'forgeSketch', unitId: 4, edits: [{ type: 'addMine', x: 3.5, y: 4 }] });
    expect(edits({ type: 'removeMine', id: 9 })).not.toBeNull();
    for (const e of [{ type: 'addMine', x: 3.5 }, { type: 'addMine', x: -3, y: 4 }, { type: 'removeMine' }, { type: 'removeMine', id: 'x' }]) expect(edits(e), JSON.stringify(e)).toBeNull();
  });
  it('kartan miinat kulkevat näkymän mukana ja muutokset erikseen', () => {
    const a = isles(), m = lay(a, 50.5, 30.5, 1), out = new ViewEncoder(), back = new ViewDecoder();
    back.decode(out.encode(a.view()));
    calm(a, 'fighterShip', 50.5, 32.3);
    a.run(2);
    expect([...back.decode(out.encode(a.view())).chart.seaMines]).toEqual([[m.id, { id: m.id, x: 50.5, y: 30.5 }]]);
    m.gone = true;
    a.run(2);
    expect(back.decode(out.encode(a.view())).chart.seaMines.size).toBe(0);
  });
});

it('miinalaiva on saariston laiva, jota ei voi ampua aseella', () => {
  expect([STATS.minelayer.weapon, TRAINING.minelayer.food > 0]).toEqual([null, true]);
});
