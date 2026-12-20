// Säävelho (UUDET_JOUKOT.md, luku 5): jääsilta, sumu, muta, vastatuuli ja salama.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { ViewDecoder, ViewEncoder, same } from '../src/net/codec';
import { parseClientMessage } from '../src/net/protocol';
import { buildingLight, effectiveSpeed, unitSight } from '../src/sim/climate';
import { FOG_SIGHT_MUL, MUD_SPEED_MUL, SEASON_TICKS, SPELLS, WEATHER } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import { OPEN } from '../src/sim/path';
import { createScenario } from '../src/sim/scenario';
import { capture } from '../src/sim/snapshot';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZES, T, TPS, idx, type GameView, type SpellKind, type Vec } from '../src/sim/types';
import { FIREBALL_WEAPON, STATS } from '../src/sim/units';
import { buildOmniscientView } from '../src/sim/view';
import { bridgeShape, bridgeTiles, castWeather, isAreaSpell, seenAreas, soaked, weatherWorks } from '../src/sim/weather';
import { launch } from '../src/sim/shots';
import type { Unit } from '../src/sim/world';
import { castGuide, castLines, spellFail } from '../src/ui/magic';
import { judgeCast } from '../src/ui/picking';
import { DUEL, arena, river, type Arena } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

type Opts = Parameters<typeof arena>[3];
/** Kaksi pelaajaa, joiden kaikki joukot ovat yhteydessä: käskyt menevät perille heti. */
function field(shape?: (t: Uint8Array) => void, opts: Opts = {}, chart: 'true' | 'blank' = 'true'): Arena {
  const a = arena(chart, shape, undefined, { seats: DUEL, seasons: false, dayNight: false, ...opts });
  a.raise('futuristicTech', 4, 4, 0);
  a.raise('futuristicTech', 88, 88, 1);
  return a;
}
const mage = (a: Arena, x: number, y: number, owner: 0 | 1 = 0): Unit => { const u = a.put(owner, 'weatherMage', x, y); u.mana = 100; u.stance = 'dontAttack'; return u; };
const still = (a: Arena, owner: 0 | 1, kind: Parameters<Arena['put']>[1], x: number, y: number): Unit => { const u = a.put(owner, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; return u; };
const cast = (a: Arena, u: Unit, spell: SpellKind, x: number, y: number, append = false): void =>
  a.command({ unitIds: [u.id], kind: 'cast', points: [{ x, y }], spell, ...(append ? { append } : {}) }, u.owner);
/** Loitsii ja odottaa, että alue on syntynyt. */
function castNow(a: Arena, u: Unit, spell: SpellKind, x: number, y: number): void {
  const n = a.w.spellAreas.length;
  cast(a, u, spell, x, y);
  a.until(() => a.w.spellAreas.length > n, 200);
}
const ground = (a: Arena, x: number, y: number): number => a.w.ground[0][idx(x, y)];
const iceOf = (a: Arena): number[] => [...a.w.ground[0].keys()].filter((i) => a.w.ground[0][i] === T.ICE);
const SEC = (s: number): number => s * TPS;

describe('jääsilta', () => {
  it('jäädyttää joen yli enintään 5 × 2 ruutua loitsijasta kohteeseen päin, ja vain vesi muuttuu', () => {
    const a = field(river), before = a.w.ground.map((g) => g.slice()), m = mage(a, 37.5, 20.5);
    castNow(a, m, 'iceBridge', 42, 20.7);
    expect(m.mana).toBeLessThan(100 - SPELLS.iceBridge.mana + 2);
    expect(iceOf(a)).toEqual([20, 21].flatMap((y) => [40, 41, 42, 43].map((x) => idx(x, y))).filter((t) => iceOf(a).includes(t)));
    expect(iceOf(a)).toHaveLength(8);
    a.run(SEC(SPELLS.iceBridge.seconds));
    expect(a.w.spellAreas).toHaveLength(0);
    a.w.ground.forEach((g, i) => expect(Buffer.from(g).equals(Buffer.from(before[i]))).toBe(true));
  });

  it('joka suunnassa enintään 10 ruutua, jotka ovat kiinni toisissaan sivuistaan', () => {
    for (let k = 0; k < 72; k++) for (const off of [0.1, 0.5, 0.83]) {
      const w = (k / 72) * Math.PI * 2, at = { x: 30 + off, y: 30.4 }, tiles = bridgeShape(96, { x: at.x - Math.cos(w) * 5, y: at.y - Math.sin(w) * 5 }, at);
      expect(tiles.length).toBeLessThanOrEqual(10);
      expect(tiles.length).toBeGreaterThanOrEqual(7);
      const left = new Set(tiles), stack = [tiles[0]];
      left.delete(tiles[0]);
      while (stack.length > 0) { const t = stack.pop()!; for (const n of [t - 1, t + 1, t - 96, t + 96]) if (left.delete(n)) stack.push(n); }
      expect(left.size).toBe(0);
    }
  });

  it('joukko kävelee näkyvän sillan yli, ja sulamisen jälkeen reitti kiertää sillan eikä jää rikki', () => {
    const a = field(river), m = mage(a, 37.5, 20.5), first = a.put(0, 'swordsman', 38.5, 21.5), late = a.put(0, 'catapult', 12.5, 25.5);
    castNow(a, m, 'iceBridge', 42, 20.7);
    a.run(1);
    a.command({ unitIds: [first.id], points: [{ x: 47.5, y: 20.5 }] });
    a.command({ unitIds: [late.id], points: [{ x: 47.5, y: 28.5 }] });
    a.run(1);
    expect(first.path.some((t) => iceOf(a).includes(t))).toBe(true);
    expect(late.path.some((t) => iceOf(a).includes(t))).toBe(true);
    a.until(() => first.x > 45, 200);
    a.until(() => a.w.spellAreas.length === 0, 400);
    expect(late.x).toBeLessThan(39);
    a.until(() => Math.hypot(late.x - 47.5, late.y - 28.5) < 1.5, 1500); // oikean sillan (y 40–41) kautta
    expect([first.dead, late.dead]).toEqual([false, false]);
  });

  it('halkeilee viimeiset 5 sekuntia ja hukuttaa sitten päällä olevat, omatkin', () => {
    const a = field(river), m = mage(a, 37.5, 20.5);
    castNow(a, m, 'iceBridge', 42, 20.7);
    const own = still(a, 0, 'swordsman', 41.5, 20.5), foe = still(a, 1, 'archer', 42.5, 21.5), land = still(a, 0, 'swordsman', 39.5, 20.5);
    a.run(1);
    expect(a.view().spellAreas![0]).toMatchObject({ kind: 'iceBridge', cracking: false });
    a.run(SEC(SPELLS.iceBridge.seconds - WEATHER.crackSeconds) - 3);
    expect(a.view().spellAreas![0].cracking).toBe(false);
    a.run(4);
    expect(a.view().spellAreas![0].cracking).toBe(true);
    a.until(() => a.w.spellAreas.length === 0, 120);
    expect([own.dead, foe.dead, land.dead]).toEqual([true, true, false]);
    expect(a.view().iceBreaks!.reduce((n, b) => n + b.drowned, 0)).toBe(2);
  });

  it('talven tultua jäätynyt ruutu jää jäähän, ja sen jälkeen sulaa vain keväällä', () => {
    const a = field(river, { seasons: true }), m = mage(a, 37.5, 20.5);
    a.w.tick = SEASON_TICKS * 2 - SEC(5);
    castNow(a, m, 'iceBridge', 42, 20.7);
    a.run(SEC(SPELLS.iceBridge.seconds) + 5);
    expect(a.w.climate.season).toBe('winter');
    expect(a.w.spellAreas).toHaveLength(0);
    for (const x of [40, 41, 42, 43]) expect(ground(a, x, 20)).toBe(T.ICE);
  });

  it('kevään sulaminen ei vie loitsittua jäätä ennen aikojaan', () => {
    const a = field(river, { seasons: true }), m = mage(a, 37.5, 20.5);
    a.w.tick = SEASON_TICKS * 2 - 1; a.run(1);
    a.w.tick = SEASON_TICKS * 3 - 1; a.run(1);
    a.until(() => a.w.climate.thawLeft === SEC(3), 600);
    for (const y of [20, 21]) for (const x of [40, 41, 42, 43]) for (const g of a.w.ground) g[idx(x, y)] = T.WATER; // laivan avaama railo
    castNow(a, m, 'iceBridge', 42, 20.7);
    a.until(() => !a.w.climate.iceActive, 100);
    expect(ground(a, 41, 10)).toBe(T.WATER);
    expect(ground(a, 41, 20)).toBe(T.ICE);
    a.run(SEC(SPELLS.iceBridge.seconds));
    expect(ground(a, 41, 20)).toBe(T.WATER);
  });

  it('ei ketjutu: jäältä ei voi loitsia eikä uusi silta saa koskea loitsittuun jäähän, eikä epäonnistunut loitsu vie manaa', () => {
    const wide = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 40; x < 56; x++) t[idx(x, y)] = T.WATER; };
    const a = field(wide), m = mage(a, 39.5, 20.5);
    castNow(a, m, 'iceBridge', 42.5, 20.5);
    const ice = iceOf(a);
    const other = mage(a, 38.5, 24.5);
    cast(a, other, 'iceBridge', 46, 21);
    a.run(30);
    expect(iceOf(a)).toEqual(ice);
    expect(other.mana).toBe(100);
    expect(a.texts().some((t) => t.startsWith('Jääsilta ei onnistunut'))).toBe(true);
    const onIce = mage(a, 43.5, 20.5);
    cast(a, onIce, 'iceBridge', 49.5, 20.5);
    a.run(30);
    expect(iceOf(a)).toEqual(ice);
    expect(onIce.mana).toBe(100);
  });

  it('laiva jää jumiin 5 sekunniksi ja rikkoo sitten jään', () => {
    const wide = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 40; x < 56; x++) t[idx(x, y)] = T.WATER; };
    const a = field(wide, { mapKind: 'archipelago' }), m = mage(a, 38.5, 20.5), ship = a.put(1, 'fighterShip', 43.5, 20.5);
    ship.stance = 'dontAttack';
    castNow(a, m, 'iceBridge', 43.5, 20.5);
    const t = idx(Math.floor(ship.x), Math.floor(ship.y)), at = { x: ship.x, y: ship.y };
    a.command({ unitIds: [ship.id], points: [{ x: 52.5, y: 20.5 }] }, 1);
    a.run(SEC(WEATHER.stuckSeconds) - 2);
    expect([ship.x, ship.y]).toEqual([at.x, at.y]);
    expect(a.w.ground[0][t]).toBe(T.ICE);
    a.until(() => a.w.ground[0][t] === T.WATER, 10);
    expect(a.w.spellAreas[0].tiles).not.toContain(t);
    a.until(() => ship.x > 50, 400);
  });

  describe('saarelta toiselle ei pääse', () => {
    /** Loitsii jokaisesta rannan maaruudusta jokaiseen kantaman vesiruutuun niin monta siltaa kuin säännöt sallivat, yhtä aikaa voimaan. */
    const fill = (a: { w: Arena['w'] }, casters: Unit[], spots: Vec[]): number => {
      let n = 0;
      for (const at of spots) for (const u of casters) {
        if (Math.hypot(u.x - at.x, u.y - at.y) > SPELLS.iceBridge.range || !weatherWorks(a.w, u, 'iceBridge', at)) continue;
        castWeather(a.w, u, 'iceBridge', at); n++;
      }
      return n;
    };
    const reaches = (g: Uint8Array, N: number, from: number, to: (t: number) => boolean): boolean => {
      const seen = new Set([from]), stack = [from];
      while (stack.length > 0) {
        const t = stack.pop()!;
        if (to(t)) return true;
        for (const n of [t % N ? t - 1 : -1, t % N < N - 1 ? t + 1 : -1, t - N, t + N]) if (n >= 0 && n < g.length && !seen.has(n) && OPEN.walk[g[n]] === 1) { seen.add(n); stack.push(n); }
      }
      return false;
    };
    for (const season of ['summer', 'winter'] as const) it(`kapeimmassakaan salmessa, vaikka kummaltakin rannalta loitsitaan (${season})`, () => {
      const a = arena('true', (t) => { for (let y = 0; y < 96; y++) for (let x = 45; x < 55; x++) t[idx(x, y)] = T.WATER; }, undefined, { mapKind: 'archipelago', seats: DUEL, dayNight: false });
      if (season === 'winter') { a.w.tick = SEASON_TICKS * 2 - 1; a.run(1); }
      expect(ground(a, 46, 20)).toBe(season === 'winter' ? T.ICE : T.WATER);
      const casters = [44.5, 55.5].flatMap((x) => [18.5, 21.5, 24.5].map((y) => a.put(x < 50 ? 0 : 1, 'weatherMage', x, y)));
      const spots = [17, 18.5, 20.1, 21.6, 23, 24.5, 26].flatMap((y) => [49.9, 48.2, 51.8, 47, 53, 46, 54, 50.5].map((x) => ({ x, y })));
      expect(fill(a, casters, spots)).toBeGreaterThan(1);
      expect(reaches(a.w.ground[0], 96, idx(44, 20), (t) => t % 96 >= 55)).toBe(false);
    });

    it('oikealla Saariston kartalla kesällä eikä talvella', () => {
      for (const startSeason of ['summer', 'winter'] as const) {
        const w = createScenario({ seed: 'sillat', mapKind: 'archipelago', mapSize: MAP_SIZES.large, startSeason, players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] }).world;
        const N = w.mapSize, g = w.ground[0], { island, shore } = w.regions, me = w.players[0].king;
        w.units = [];
        let cast = 0;
        for (let t = 0; t < g.length; t += 7) { // joka seitsemäs ruutu loitsijan paikkana, kahdeksan suuntaa
          if (island[t] === 0 || g[t] === T.WATER || g[t] === T.ICE) continue;
          const u = { ...me, x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 } as Unit;
          for (const [dx, dy] of [[8, 0], [-8, 0], [0, 8], [0, -8], [5.6, 5.6], [-5.6, 5.6], [5.6, -5.6], [-5.6, -5.6]]) {
            const at = { x: u.x + dx, y: u.y + dy };
            if (at.x < 1 || at.y < 1 || at.x > N - 1 || at.y > N - 1 || shore[idx(Math.floor(at.x), Math.floor(at.y), N)] === island[t] || !weatherWorks(w, u, 'iceBridge', at)) continue;
            castWeather(w, u, 'iceBridge', at); cast++;
          }
        }
        expect(cast).toBeGreaterThan(5);
        // Jokainen kävellen yhtenäinen alue koskee enintään yhtä saarta.
        const seen = new Uint8Array(g.length);
        for (let s0 = 0; s0 < g.length; s0++) {
          if (seen[s0] || OPEN.walk[g[s0]] !== 1) continue;
          const stack = [s0], found = new Set<number>();
          seen[s0] = 1;
          while (stack.length > 0) {
            const t = stack.pop()!;
            if (island[t] !== 0) found.add(island[t]);
            for (const n of [t % N ? t - 1 : -1, t % N < N - 1 ? t + 1 : -1, t - N, t + N]) if (n >= 0 && n < g.length && !seen[n] && OPEN.walk[g[n]] === 1) { seen[n] = 1; stack.push(n); }
          }
          expect(found.size).toBeLessThanOrEqual(1);
        }
      }
    });
  });

  it('pyörre ei jäädy', () => {
    const t = new Uint8Array(96 * 96).fill(T.WATER), from = { x: 10.5, y: 10.5 }, at = { x: 15.5, y: 10.5 };
    expect(bridgeTiles(t, 96, from, at)).toHaveLength(10);
    expect(bridgeTiles(t, 96, from, at, [{ x: 15.5, y: 10.5, r: 1 } as Arena['w']['whirlpools'][number]]).length).toBeLessThan(10);
  });
});

describe('sumu', () => {
  it('lyhentää sisällä olevien näköä ja valoa puoleen, ja soaked on tosi vain loitsitussa sumussa', () => {
    const a = field(), m = mage(a, 20.5, 25.5), u = still(a, 0, 'archer', 26.5, 25.5);
    expect(unitSight(a.w, 'archer', u)).toBe(STATS.archer.sight);
    castNow(a, m, 'fog', 26.5, 25.5);
    expect(unitSight(a.w, 'archer', u)).toBe(STATS.archer.sight * WEATHER.fogSight);
    expect(unitSight(a.w, 'archer', m)).toBe(STATS.archer.sight);
    expect(buildingLight(a.w, 'main', u)).toBe(buildingLight(a.w, 'main') * WEATHER.fogSight);
    expect([soaked(a.w, u), soaked(a.w, { x: 26.5, y: 29.4 }), soaked(a.w, { x: 26.5, y: 29.6 }), soaked(a.w, m)]).toEqual([true, true, false, false]);
    a.run(SEC(SPELLS.fog.seconds));
    expect(soaked(a.w, u)).toBe(false);
    expect(unitSight(a.w, 'archer', u)).toBe(STATS.archer.sight);
    a.w.climate.weather = 'fog'; a.w.climate.sightMul = FOG_SIGHT_MUL;
    expect(soaked(a.w, u)).toBe(false); // syksyn sumu ei kastele
  });

  it('sisällä olevaa vihollista ei näe eikä ammu kuin läheltä, ja sumun hälvettyä se näkyy taas', () => {
    const a = field(), m = mage(a, 20.5, 25.5), archer = still(a, 0, 'archer', 22.5, 25.5), foe = still(a, 1, 'swordsman', 27.5, 25.5);
    archer.stance = 'fireAtWill'; foe.hp = 1e6;
    const sees = (): boolean => a.view().enemies.some((e) => e.id === foe.id);
    expect(sees()).toBe(true);
    castNow(a, m, 'fog', 29.5, 25.5);
    a.run(SEC(3));
    expect(sees()).toBe(false);
    const hp = foe.hp;
    a.run(SEC(4));
    expect(foe.hp).toBe(hp);
    const close = still(a, 0, 'worker', 25.5, 25.5);
    a.run(1);
    expect(close.dead || sees()).toBe(true);
    a.until(() => a.w.spellAreas.length === 0, 600);
    a.run(SEC(3));
    expect(sees()).toBe(true);
    expect(foe.hp).toBeLessThan(hp);
  });

  it('torni ei ammu sumuun, ellei joku oma näe kohdetta', () => {
    const a = field(), m = mage(a, 20.5, 30.5), foe = still(a, 1, 'giant', 25.5, 25.5);
    foe.hp = 1e6;
    a.raise('archerTower', 20, 25);
    a.run(SEC(3));
    expect(foe.hp).toBeLessThan(1e6);
    castNow(a, m, 'fog', 26.5, 25.5);
    a.run(SEC(1));
    const hp = foe.hp;
    a.run(SEC(4));
    expect(foe.hp).toBe(hp);
    still(a, 0, 'worker', 24, 24.5);
    a.run(SEC(4));
    expect(foe.hp).toBeLessThan(hp);
  });

  it('tulipallo tekee sumussa puolet vahingosta', () => {
    const hit = (foggy: boolean): number => {
      const a = field(), m = mage(a, 20.5, 30.5), foe = still(a, 1, 'swordsman', 26.5, 25.5);
      if (foggy) castNow(a, m, 'fog', 26.5, 25.5);
      foe.hp = 1000;
      launch(a.w, m, { x: 24.5, y: 25.5 }, FIREBALL_WEAPON, 60, foe);
      a.run(10);
      return 1000 - foe.hp;
    };
    expect(hit(false)).toBeGreaterThan(0);
    expect(hit(true)).toBeCloseTo(hit(false) / 2, 5);
  });
});

describe('muta ja vastatuuli', () => {
  it('muta hidastaa 35 % omia ja vihollisia maajoukkoja eikä kasaudu kevään mudan kanssa', () => {
    const a = field(), m = mage(a, 20.5, 25.5), own = still(a, 0, 'cavalry', 26.5, 25.5), foe = still(a, 1, 'giant', 27.5, 26.5), air = still(a, 1, 'fighter', 26.5, 26.5);
    castNow(a, m, 'mud', 26.5, 25.5);
    for (const u of [own, foe]) expect(effectiveSpeed(a.w, u)).toBeCloseTo(STATS[u.kind].speed * MUD_SPEED_MUL, 8);
    expect(effectiveSpeed(a.w, air)).toBe(STATS.fighter.speed);
    a.w.climate.mudActive = true; a.w.climate.mudMask.fill(1);
    expect(effectiveSpeed(a.w, own)).toBeCloseTo(STATS.cavalry.speed * MUD_SPEED_MUL, 8);
    a.w.climate.mudActive = false;
    a.run(SEC(SPELLS.mud.seconds));
    expect(effectiveSpeed(a.w, own)).toBe(STATS.cavalry.speed);
  });

  it('vastatuuli hidastaa laivoja ja lentäviä, ei maajoukkoja', () => {
    const a = field((t) => { for (let y = 20; y < 32; y++) for (let x = 24; x < 34; x++) t[idx(x, y)] = T.WATER; }, { mapKind: 'archipelago' });
    const m = mage(a, 20.5, 25.5), ship = still(a, 0, 'battleship', 26.5, 25.5), air = still(a, 1, 'bomber', 27.5, 25.5), foot = still(a, 0, 'swordsman', 23.5, 25.5);
    castNow(a, m, 'headwind', 26.5, 25.5);
    for (const u of [ship, air]) expect(effectiveSpeed(a.w, u)).toBeCloseTo(STATS[u.kind].speed * WEATHER.headwindSpeed, 8);
    expect(effectiveSpeed(a.w, foot)).toBe(STATS.swordsman.speed);
    a.run(SEC(SPELLS.headwind.seconds));
    expect(effectiveSpeed(a.w, ship)).toBe(STATS.battleship.speed);
  });
});

describe('salama', () => {
  const strike = (a: Arena, m: Unit, t: Unit): void => a.command({ unitIds: [m.id], kind: 'cast', points: [], spell: 'lightning', targetId: t.id }, m.owner);

  it('tekee 70–90 vahinkoa heti yhteen kohteeseen: maahan, ilmaan ja merelle, ja maksaa 60 manaa', () => {
    const a = field((t) => { for (let y = 28; y < 34; y++) for (let x = 24; x < 34; x++) t[idx(x, y)] = T.WATER; }, { mapKind: 'archipelago' });
    const m = mage(a, 21.5, 27.5);
    for (const [kind, x, y] of [['swordsman', 25.5, 25.5], ['bomber', 25.5, 26.5], ['fighterShip', 25.5, 30.5]] as const) {
      const t = still(a, 1, kind, x, y), by = still(a, 1, 'worker', x, 24.5);
      t.hp = 1000;
      m.mana = 100;
      strike(a, m, t);
      a.until(() => a.w.hits.some((h) => h.kind === 'lightning'), 100);
      expect(1000 - t.hp).toBeGreaterThanOrEqual(70);
      expect(1000 - t.hp).toBeLessThanOrEqual(90);
      expect(by.hp).toBe(by.kind === 'worker' ? STATS.worker.hp : 0);
      expect(m.mana).toBeLessThan(41);
      a.run(2 * TPS);
      for (const u of [t, by]) { u.hp = 0; u.dead = true; }
      a.run(1);
    }
  });

  it('ei osu omiin, maan alla olevaan, sukelluksissa olevaan eikä kyydissä olevaan', () => {
    const a = field(), m = mage(a, 21.5, 27.5);
    const own = still(a, 0, 'swordsman', 24.5, 27.5), mole = still(a, 1, 'mole', 25.5, 26.5), sub = still(a, 1, 'swordsman', 25.5, 28.5);
    mole.burrowed = mole.wantBurrow = true; mole.mound = { x: mole.x, y: mole.y, tick: a.w.tick };
    sub.aboard = 999;
    for (const t of [own, mole, sub]) { const hp = t.hp; strike(a, m, t); a.run(20); expect(t.hp).toBe(hp); }
    expect(m.mana).toBe(100);
  });

  it('näkymätöntä ei voi valita, ja loitsu paljastaa näkymättömän loitsijan', () => {
    const a = field(), m = mage(a, 21.5, 27.5), t = still(a, 1, 'swordsman', 25.5, 27.5);
    t.cloakUntil = a.w.tick + 100;
    a.run(1);
    strike(a, m, t); a.run(10);
    expect(t.hp).toBe(STATS.swordsman.hp);
    a.run(100);
    m.cloakUntil = a.w.tick + 500;
    strike(a, m, t);
    a.until(() => t.hp < STATS.swordsman.hp, 60);
    expect(m.cloakUntil).toBe(0);
  });

  it('osuma ei kerro, missä loitsija on', () => {
    const a = field(undefined, {}, 'blank'), m = mage(a, 60.5, 60.5, 1), t = still(a, 0, 'worker', 66.5, 60.5);
    t.hp = 500;
    strike(a, m, t);
    a.until(() => a.w.hits.some((h) => h.kind === 'lightning'), 60);
    const hit = a.view().hits.find((h) => h.kind === 'lightning')!;
    expect(hit.from).toEqual(hit.to);
    expect(Math.hypot(hit.to.x - t.x, hit.to.y - t.y)).toBeLessThan(0.5);
    expect(Math.hypot(hit.to.x - m.x, hit.to.y - m.y)).toBeGreaterThan(4);
  });
});

describe('käsky ja jono', () => {
  it('loitsija kävelee kantamalle, odottaa manaa ja tekee jonossa olevat loitsut järjestyksessä', () => {
    const a = field(), m = mage(a, 20.5, 25.5);
    m.mana = 40;
    cast(a, m, 'fog', 34.5, 25.5);
    cast(a, m, 'mud', 34.5, 30.5, true);
    a.until(() => a.w.spellAreas.length === 1, 400);
    expect(a.w.spellAreas[0]).toMatchObject({ kind: 'fog', x: 34.5, y: 25.5, r: WEATHER.radius.fog });
    expect(Math.hypot(m.x - 34.5, m.y - 25.5)).toBeLessThanOrEqual(SPELLS.fog.range);
    m.mana = 100;
    a.until(() => a.w.spellAreas.length === 2, 400);
    expect(a.w.spellAreas[1].kind).toBe('mud');
  });

  it('vain säävelho osaa loitsut, ja verkkoviesti kulkee läpi', () => {
    const a = field(), s = a.put(0, 'sorcerer', 20.5, 25.5);
    s.mana = 100;
    cast(a, s, 'fog', 24.5, 25.5);
    a.run(40);
    expect(a.w.spellAreas).toHaveLength(0);
    const spec = { unitIds: [1], kind: 'cast', points: [{ x: 3, y: 4 }], spell: 'iceBridge' };
    expect(parseClientMessage(JSON.stringify({ t: 'cmd', spec }))).toEqual({ t: 'cmd', spec });
    expect((Object.keys(SPELLS) as SpellKind[]).filter(isAreaSpell)).toEqual(['iceBridge', 'fog', 'mud', 'headwind']);
  });
});

describe('tietovuodot', () => {
  it('alueen näkee vain, kun paikka näkyy, eikä loitsijasta tai manasta kerrota mitään', () => {
    const a = field(undefined, {}, 'blank'), m = mage(a, 60.5, 60.5, 1);
    castNow(a, m, 'mud', 66.5, 60.5);
    a.run(1);
    expect(a.view(0).spellAreas).toEqual([]);
    expect(a.view(1).spellAreas).toHaveLength(1);
    expect(a.w.ground[0].every((t, i) => t === a.w.ground[1][i] || t === T.BUILDING || a.w.ground[1][i] === T.BUILDING)).toBe(true);
    a.put(0, 'swordsman', 69.5, 60.5);
    a.run(1);
    const seen = a.view(0).spellAreas!;
    expect(seen).toEqual([{ id: a.w.spellAreas[0].id, kind: 'mud', x: 66.5, y: 60.5, r: 3.5, tiles: [], cracking: false }]);
    expect(buildOmniscientView(a.w, 0, 1).spellAreas).toEqual(seen);
    a.w.players[0].belief!.lights = [];
    expect(seenAreas(a.w, [])).toEqual([]);
  });

  it('pimeässä tehty jääsilta ei näy kartalla, ja siitä kerrotaan vain valossa olevat ruudut', () => {
    const a = field(river, {}, 'true'), m = mage(a, 46.5, 60.5, 1);
    castNow(a, m, 'iceBridge', 42, 60.7);
    a.run(1);
    const dark = a.view(0);
    expect([...dark.chart.terrain, ...dark.liveTerrain].includes(T.ICE)).toBe(false);
    expect(dark.spellAreas).toEqual([]);
    // Talven tulo paljastaa vain talven jään: Saaristossa avomeren silta jää salaisuudeksi.
    const sea = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 40; x < 60; x++) t[idx(x, y)] = T.WATER; };
    const b = field(sea, { mapKind: 'archipelago', seasons: true }), far = mage(b, 60.5, 60.5, 1);
    b.w.tick = SEASON_TICKS * 2 - SEC(3);
    castNow(b, far, 'iceBridge', 54.4, 60.6);
    const open = b.w.spellAreas[0].tiles.filter((t) => b.w.regions.shore[t] === 0);
    expect(open.length).toBeGreaterThan(0);
    b.until(() => b.w.climate.season === 'winter', 100);
    for (const t of open) { expect(b.w.ground[0][t]).toBe(T.ICE); expect(b.view(0).chart.terrain[t]).toBe(T.WATER); }
    b.until(() => b.w.spellAreas.length === 0, 600);
    for (const t of open) expect(b.w.ground[0][t]).toBe(T.WATER);
  });
});

describe('determinismi ja verkko', () => {
  const play = (a: Arena): GameView[] => {
    const out: GameView[] = [], m = mage(a, 37.5, 20.5), e = mage(a, 46.5, 24.5, 1), t = a.put(1, 'swordsman', 45.5, 22.5);
    t.stance = 'dontAttack';
    cast(a, m, 'iceBridge', 42, 20.7);
    cast(a, e, 'fog', 42, 22.5);
    a.command({ unitIds: [m.id], kind: 'cast', points: [], spell: 'lightning', targetId: t.id, append: true });
    a.run(SEC(24), () => { if (a.w.tick % 40 === 0) out.push(a.view(0)); });
    return out;
  };
  it('sama kulku joka kerta, ja tallennettu tila jatkuu samalla tavalla', () => {
    const x = field(river), y = field(river);
    expect(same(play(x), play(y))).toBe(true);
    const m = mage(x, 37.5, 60.5);
    castNow(x, m, 'iceBridge', 42, 60.7);
    const back = capture([x.s]), rest = (): unknown => {
      for (let i = 0; i < SEC(22); i++) stepScenario(x.s);
      return structuredClone([x.w.ground, x.w.spellAreas, x.w.units.map((u) => [u.id, u.x, u.y, u.hp, u.mana])]);
    };
    const first = rest();
    back();
    expect(x.w.spellAreas.some((s) => s.kind === 'iceBridge')).toBe(true);
    expect(rest()).toEqual(first);
  });

  it('alueet kulkevat koodekin läpi muutoksina', () => {
    const enc = new ViewEncoder(), dec = new ViewDecoder(), a = field(river);
    let last = 0, seen = 0;
    const m = mage(a, 37.5, 20.5);
    cast(a, m, 'iceBridge', 42, 20.7);
    a.run(SEC(22), () => {
      const v = a.view(0), bytes = enc.encode(v);
      last = bytes.length;
      const back = dec.decode(bytes) as GameView;
      expect(back.spellAreas).toEqual(v.spellAreas);
      if (v.spellAreas!.length > 0) { seen++; }
    });
    expect(seen).toBeGreaterThan(300);
    expect(last).toBeLessThan(2000); // muoto pysyy samana, joten koko näkymää ei lähetetä uudestaan
    expect(Object.keys(a.view(0)).length).toBeLessThanOrEqual(53);
  });

  it('oikeassa ottelussa näkymässä on alueiden lista', () => {
    const match = createMatch({ seed: 'säävelho', players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] });
    match.step();
    expect(match.seat(0).view().spellAreas).toEqual([]);
  });
});

describe('käyttöliittymä', () => {
  const me = { id: 5, kind: 'weatherMage', x: 10.5, y: 10.5, mana: 90, live: true, seenAt: 0 } as unknown as GameView['own'][number];
  const foe = (over = {}) => ({ id: 9, kind: 'bomber' as const, at: { x: 12, y: 10 }, side: 'foe' as const, ...over });

  it('näyttää alueen koon sekä jääsillan ruudut ja kertoo, jos vettä ei ole', () => {
    expect(judgeCast('fog', [], [me], 0, { x: 14, y: 10 }).aim).toMatchObject({ ok: true, area: WEATHER.radius.fog, target: { x: 14, y: 10 } });
    const water = judgeCast('iceBridge', [], [me], 0, { x: 15.5, y: 10.5 }, [], 96, (x) => (x < 15 ? T.GRASS : T.WATER));
    expect(water.aim!.tiles).toHaveLength(10);
    expect(water.aim!.tiles!.filter((t) => t.ice).every((t) => t.x >= 15)).toBe(true);
    expect(water.intent).toMatchObject({ type: 'cast', spell: 'iceBridge', at: { x: 15.5, y: 10.5 } });
    const dry = judgeCast('iceBridge', [], [me], 0, { x: 15.5, y: 10.5 }, [], 96, () => T.GRASS);
    expect([dry.intent, dry.aim!.ok, dry.lines[0].bad]).toEqual([null, false, true]);
  });

  it('salama kelpaa vain viholliseen, ja tekstit puhuvat säävelhosta', () => {
    expect(spellFail('lightning', foe())).toBeNull();
    expect(spellFail('lightning', foe({ side: 'own' }))).toMatch(/oman puolen/);
    expect(spellFail('lightning', foe({ burrowed: true }))).toMatch(/Maan alla/);
    expect(castLines('lightning', null, null)[0].text).toBe('Osoita vihollisen joukkoa');
    expect(castLines('lightning', foe(), null)[0].text).toContain('60 manaa, 70–90 vahinkoa');
    expect(judgeCast('mud', [], [me], 0, { x: 30, y: 10 }).lines.map((l) => l.text)).toContain('Säävelho kävelee ensin lähemmäs');
    for (const s of ['iceBridge', 'fog', 'mud', 'headwind', 'lightning'] as const) expect(castGuide(s)).not.toMatch(/omaa joukkoa/);
  });
});
