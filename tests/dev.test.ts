// Yksinpelin devmode: säännöt, maailman muokkaus, totuuden näyttäminen ja tilan tallennus.
import { describe, expect, it } from 'vitest';
import { createAi, type Ai } from '../src/ai/index';
import { createLocalMatch, createMatch, practice } from '../src/sim/game';
import { T, TPS, type DevHandle, type DevRules, type GameView, type MatchHandle, type MatchSetup, type PlayerId, type Vec } from '../src/sim/types';

const DUEL = (seed: string): MatchSetup => ({ seed, forgedStart: false, players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
const RULES: DevRules = { who: 0, contact: false, free: false, fastBuild: false, fastTrain: false, god: false, mana: false, endless: false, scriptOff: false };
const run = (m: MatchHandle, n: number): void => { for (let i = 0; i < n; i++) m.step(); };
const kingOf = (v: GameView) => v.own.find((u) => u.kind === 'commander')!;
const near = (v: GameView, dx: number, dy = 0): Vec => ({ x: v.base.x + dx, y: v.base.y + dy });
/** Vapaa paikka rakennukselle kuninkaan läheltä. */
function buildSomewhere(dev: DevHandle, v: GameView, kind: Parameters<DevHandle['spawnBuilding']>[1], owner: PlayerId = 0): void {
  for (let r = 2; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (dev.spawnBuilding(owner, kind, { x: Math.floor(v.base.x) + dx, y: Math.floor(v.base.y) + dy }) === 'ok') return;
  }
  throw new Error('paikkaa ei löytynyt');
}
/** Pelaajien näkymät tekstinä: kaksi ottelua ovat samat, jos nämä ovat samat. */
const print = (m: MatchHandle): string => JSON.stringify([0, 1].map((id) => {
  const v = m.seat(id as PlayerId).view();
  return [v.tick, v.own, v.enemies, v.buildings, v.enemyBuildings, v.resources, v.climate, v.routes, v.pending, v.mines, v.log.map((l) => l.text)];
}));

describe('devmode pois päältä', () => {
  it('yksinpelin ottelu etenee täsmälleen samoin kuin tavallinen ottelu', () => {
    const a = createMatch(DUEL('sama')), { match: b } = createLocalMatch(DUEL('sama'));
    const play = (m: MatchHandle): void => {
      const ais = [0, 1].map((id) => createAi({ seed: `x${id}`, level: 'normal' }));
      for (let i = 0; i < 60 * TPS; i++) { ais.forEach((ai, id) => ai.step(m.seat(id as PlayerId))); m.step(); }
    };
    play(a); play(b);
    expect(print(b)).toBe(print(a));
  });
});

describe('joukkojen ja rakennusten muokkaus', () => {
  it('luotu joukko tottelee omistajaansa heti, myös pysähtyneenä', () => {
    const { match, dev } = createLocalMatch(DUEL('luonti')), g = match.seat(0);
    expect(dev.spawnUnits(0, 'swordsman', 10, near(g.view(), 3))).toBe(10);
    const made = g.view().own.filter((u) => u.kind === 'swordsman');
    expect(made).toHaveLength(10);
    expect(new Set(made.map((u) => `${u.x},${u.y}`)).size).toBe(10);
    const from = made.map((u) => ({ x: u.x, y: u.y }));
    g.command({ unitIds: made.map((u) => u.id), kind: 'move', points: [near(g.view(), -6)] });
    run(match, 3 * TPS);
    expect(g.view().own.filter((u) => u.kind === 'swordsman').every((u, i) => Math.hypot(u.x - from[i]!.x, u.y - from[i]!.y) > 1)).toBe(true);
  });
  it('kaukana luotu joukko näkyy omistajalle mutta ei vastustajalle', () => {
    const { match, dev } = createLocalMatch(DUEL('kaukana')), foe = match.seat(1).view();
    expect(dev.spawnUnits(0, 'archer', 3, near(foe, 0, 20))).toBeGreaterThan(0);
    expect(match.seat(0).view().own.some((u) => u.kind === 'archer')).toBe(true);
    expect(match.seat(1).view().enemies).toHaveLength(0);
  });
  it('ei luo toisen puolen erikoisjoukkoja, laivoja jokikartalle eikä kuninkaita', () => {
    const { match, dev } = createLocalMatch(DUEL('rajat')), at = near(match.seat(0).view(), 3);
    for (const kind of ['spy', 'submarine', 'battleship', 'commander'] as const) expect(dev.spawnUnits(0, kind, 1, at)).toBe(0);
  });
  it('rakennus on heti valmis ja menee vain vapaalle ruoholle', () => {
    const { match, dev } = createLocalMatch(DUEL('talo')), g = match.seat(0);
    buildSomewhere(dev, g.view(), 'main');
    const [b] = g.view().buildings;
    expect([b!.kind, b!.progress]).toEqual(['main', 1]);
    expect(dev.spawnBuilding(0, 'farm', { x: b!.x, y: b!.y })).toBe('blocked');
    dev.remove([b!.id]);
    expect(g.view().buildings).toHaveLength(0);
    expect(dev.spawnBuilding(0, 'farm', { x: b!.x, y: b!.y })).toBe('ok');
  });
  it('poisto, tappo, parannus ja siirto', () => {
    const { match, dev } = createLocalMatch(DUEL('muokkaus')), g = match.seat(0);
    dev.spawnUnits(0, 'swordsman', 4, near(g.view(), 3));
    const ids = (): number[] => g.view().own.filter((u) => u.kind === 'swordsman').map((u) => u.id);
    const [a, b, c] = ids();
    expect(dev.remove([a!])).toBe(1);
    expect(ids()).toHaveLength(3);
    dev.kill([b!]);
    run(match, 2);
    expect(ids()).toHaveLength(2);
    expect(g.view().log.some((l) => l.msg?.k === 'unitLost')).toBe(true);
    const to = near(g.view(), -5);
    expect(dev.teleport([c!], to)).toBe(1);
    const moved = g.view().own.find((u) => u.id === c)!;
    expect(Math.hypot(moved.x - to.x, moved.y - to.y)).toBeLessThan(3);
    expect(dev.remove([kingOf(g.view()).id])).toBe(0);
    expect(dev.heal([c!])).toBe(1);
  });
  it('joukko ja rakennus vaihtavat omistajaa, ja uusi omistaja voi käskeä niitä', () => {
    const { match, dev } = createLocalMatch(DUEL('lahja')), mine = match.seat(0), foe = match.seat(1);
    dev.spawnUnits(0, 'swordsman', 2, near(mine.view(), 3));
    buildSomewhere(dev, mine.view(), 'barracks');
    const ids = [...mine.view().own.filter((u) => u.kind === 'swordsman').map((u) => u.id), mine.view().buildings[0]!.id];
    expect(dev.give(ids, 1)).toBe(3);
    expect(mine.view().buildings).toHaveLength(0);
    expect(mine.view().own.some((u) => u.kind === 'swordsman')).toBe(false);
    expect(foe.view().own.filter((u) => u.kind === 'swordsman')).toHaveLength(2);
    expect(foe.view().buildings.map((b) => b.kind)).toEqual(['barracks']);
    run(match, 2);
    expect(mine.view().enemyBuildings.map((b) => b.kind)).toEqual(['barracks']);
    const unit = foe.view().own.find((u) => u.kind === 'swordsman')!;
    expect(dev.give([unit.id], 0)).toBe(1);
  });
});

describe('säännöt', () => {
  it('ilmainen ja välitön tuotanto koskee vain valittua pelaajaa', () => {
    const { match, dev } = createLocalMatch(DUEL('ilmainen')), g = match.seat(0), foe = match.seat(1);
    buildSomewhere(dev, g.view(), 'main'); buildSomewhere(dev, foe.view(), 'main', 1);
    dev.addResources(0, -1e6, -1e6); dev.addResources(1, -1e6, -1e6);
    expect(g.view().resources).toMatchObject({ gold: 0, wood: 0 });
    dev.setRules({ ...RULES, free: true, fastTrain: true });
    expect(g.view().resources.free).toBe(true);
    const main = g.view().buildings[0]!.id;
    expect(g.canTrain(main, 'worker')).toBe('ok');
    g.train(main, 'worker', 5);
    foe.train(foe.view().buildings[0]!.id, 'worker', 5);
    run(match, 8);
    expect(g.view().own.filter((u) => u.kind === 'worker')).toHaveLength(5);
    expect(foe.view().own.filter((u) => u.kind === 'worker')).toHaveLength(0);
    expect(g.view().resources).toMatchObject({ gold: 0, wood: 0 });
  });
  it('välitön rakentaminen valmistaa aloitetun työmaan heti', () => {
    const { match, dev } = createLocalMatch(DUEL('pika')), g = match.seat(0), v = g.view();
    dev.setRules({ ...RULES, free: true, fastBuild: true });
    g.command({ unitIds: [kingOf(v).id], kind: 'build', building: 'main', points: [{ x: Math.floor(v.base.x) - 1, y: Math.floor(v.base.y) - 1 }] });
    for (let i = 0; i < 10 * TPS && g.view().buildings.length === 0; i++) match.step();
    run(match, 1);
    expect(g.view().buildings[0]?.progress).toBe(1);
    expect(g.view().resources.gold).toBe(v.resources.gold);
  });
  it('kuolemattomat eivät ota vahinkoa', () => {
    /** Montako kestopistettä kuningas ja talo menettävät, kun viereen ilmestyy kuusi vihollista. */
    const lost = (god: boolean): number => {
      const { match, dev } = createLocalMatch(DUEL('jumala')), g = match.seat(0);
      dev.setRules({ ...RULES, god });
      buildSomewhere(dev, g.view(), 'farm');
      dev.spawnUnits(1, 'swordsman', 6, near(g.view(), 3));
      run(match, 5 * TPS);
      const v = g.view(), king = v.own.find((u) => u.kind === 'commander');
      return (king ? king.maxHp - king.hp : 1000) + v.buildings.reduce((n, b) => n + b.maxHp - b.hp, 0);
    };
    expect(lost(true)).toBe(0);
    expect(lost(false)).toBeGreaterThan(0);
  });
  it('jää sulaa alta: kuolemattomat siirtyvät maalle, muut hukkuvat', () => {
    const left = (god: boolean): number => {
      const { match, dev } = createLocalMatch(DUEL('jaa')), g = match.seat(0);
      dev.setClimate({ season: 'winter' });
      run(match, 2);
      const ground = dev.truth(g.view(), 0).liveTerrain, N = g.view().mapSize ?? 96;
      // Ruutu, jonka ympärillä on vain jäätä, jotta luotu joukko seisoo varmasti jäällä.
      const at = ground.findIndex((t, i) => t === T.ICE && [1, -1, N, -N].every((d) => ground[i + d] === T.ICE));
      dev.spawnUnits(0, 'archer', 1, { x: (at % N) + 0.5, y: Math.floor(at / N) + 0.5 });
      dev.setRules({ ...RULES, god });
      dev.setClimate({ season: 'summer' });
      run(match, 3);
      return dev.truth(g.view(), 0).own.filter((u) => u.kind === 'archer').length;
    };
    expect([left(true), left(false)]).toEqual([1, 0]);
  });
  it('yhteys kaikkiin: kaukainen joukko tottelee heti ilman viestinviejää', () => {
    const { match, dev } = createLocalMatch(DUEL('yhteys')), g = match.seat(0);
    dev.spawnUnits(0, 'cavalry', 1, near(match.seat(1).view(), 0, 20));
    const id = g.view().own.find((u) => u.kind === 'cavalry')!.id;
    expect(g.view().own.find((u) => u.id === id)!.live).toBe(false);
    dev.setRules({ ...RULES, contact: true });
    const u = g.view().own.find((o) => o.id === id)!;
    expect(u.live).toBe(true);
    g.command({ unitIds: [id], kind: 'move', points: [near(g.view(), 0)] });
    expect(g.view().pending).toHaveLength(0);
    run(match, 2 * TPS);
    const now = g.view().own.find((o) => o.id === id)!;
    expect(Math.hypot(now.x - u.x, now.y - u.y)).toBeGreaterThan(1);
    dev.setRules(null);
    run(match, 1);
    expect(g.view().own.find((o) => o.id === id)!.live).toBe(false);
  });
  it('mana on aina täynnä', () => {
    const { match, dev } = createLocalMatch(DUEL('mana')), g = match.seat(0);
    dev.spawnUnits(0, 'sorcerer', 1, near(g.view(), 3));
    expect(g.view().own.find((u) => u.kind === 'sorcerer')!.mana).toBeLessThan(100);
    dev.setRules({ ...RULES, mana: true });
    expect(g.view().own.find((u) => u.kind === 'sorcerer')!.mana).toBe(100);
  });
  it('harjoitusvihollinen pysähtyy', () => {
    const still = (off: boolean): number => {
      const { match, dev } = createLocalMatch(practice('seis'));
      dev.setRules({ ...RULES, scriptOff: off });
      const before = dev.truth(match.seat(0).view(), 0).enemies;
      run(match, 70 * TPS);
      const after = new Map(dev.truth(match.seat(0).view(), 0).enemies.map((u) => [u.id, u]));
      return before.filter((u) => { const n = after.get(u.id); return !n || Math.hypot(n.x - u.x, n.y - u.y) > 3; }).length;
    };
    expect(still(true)).toBe(0);
    expect(still(false)).toBeGreaterThan(0);
  });
});

describe('ottelun loppu', () => {
  it('voitto ja häviö', () => {
    for (const won of [true, false]) {
      const { match, dev } = createLocalMatch(DUEL('loppu'));
      dev.finish(0, won);
      match.step();
      expect(match.over).toBe(true);
      expect(match.seat(0).view().result).toBe(won ? 'won' : 'lost');
    }
  });
  it('päättymätön ottelu jatkuu kuninkaan kuoltua, ja joukot tottelevat yhä', () => {
    const { match, dev } = createLocalMatch(DUEL('jatkuu')), g = match.seat(0);
    buildSomewhere(dev, g.view(), 'main');
    dev.spawnUnits(0, 'swordsman', 1, near(g.view(), 2));
    dev.setRules({ ...RULES, endless: true });
    dev.kill([kingOf(g.view()).id, kingOf(match.seat(1).view()).id]);
    run(match, 2 * TPS);
    expect([match.over, g.view().result, g.view().spectating]).toEqual([false, null, false]);
    const u = g.view().own.find((o) => o.kind === 'swordsman')!;
    expect(u.live).toBe(true);
    g.command({ unitIds: [u.id], kind: 'move', points: [{ x: u.x - 3, y: u.y }] });
    run(match, 2 * TPS);
    const now = g.view().own.find((o) => o.id === u.id)!;
    expect(Math.hypot(now.x - u.x, now.y - u.y)).toBeGreaterThan(0.5);
    dev.setRules(null);
    match.step();
    expect(match.over).toBe(true);
  });
});

describe('totuus ja ilmasto', () => {
  it('koko kartta näyttää vihollisen eikä muuta pelaajan omaa tietoa', () => {
    const { match, dev } = createLocalMatch(DUEL('totuus')), g = match.seat(0);
    run(match, 5);
    const plain = JSON.stringify(g.view().own), v = dev.truth(g.view(), 0);
    expect(v.enemies.map((u) => u.kind)).toEqual(['commander']);
    expect(v.liveTerrain.includes(T.UNKNOWN)).toBe(false);
    expect(g.view().enemies).toHaveLength(0);
    expect(g.view().chart.terrain.includes(T.UNKNOWN)).toBe(true);
    expect(JSON.stringify(g.view().own)).toBe(plain);
  });
  it('väärennetty silta löytyy kartan ja totuuden eroista', () => {
    const { match, dev } = createLocalMatch(practice('vale')), g = match.seat(0);
    expect(dev.lies(0).tiles).toHaveLength(0);
    buildSomewhere(dev, g.view(), 'main');
    for (let i = 0; i < 180 * TPS && dev.lies(0).tiles.length === 0; i++) match.step();
    const lies = dev.lies(0);
    expect(lies.tiles.some((t) => t.forged && t.believed === T.BRIDGE)).toBe(true);
    expect(lies.marks.some((m) => m.forged && m.now === null)).toBe(true);
  });
  it('kausi ja yö vaihtuvat heti, ja oma kello palaa', () => {
    const { match, dev } = createLocalMatch(DUEL('talvi')), g = match.seat(0);
    dev.setClimate({ season: 'winter', night: true });
    expect(g.view().climate).toMatchObject({ season: 'winter', isNight: true, weather: 'snow' });
    run(match, 5 * TPS);
    expect(dev.truth(g.view(), 0).liveTerrain.includes(T.ICE)).toBe(true);
    dev.setClimate({ weather: 'fog', season: 'autumn' });
    expect(g.view().climate).toMatchObject({ season: 'autumn', weather: 'fog' });
    dev.setClimate(null);
    run(match, 2);
    expect(g.view().climate).toMatchObject({ season: 'summer', isNight: false });
    expect(dev.truth(g.view(), 0).liveTerrain.includes(T.ICE)).toBe(false);
  });
});

describe('tallennus', () => {
  const world = (seed: string) => {
    const { match, dev } = createLocalMatch(DUEL(seed));
    const ais: Ai[] = [0, 1].map((id) => createAi({ seed: `${seed}${id}`, level: 'hard' }));
    const step = (n: number): void => { for (let i = 0; i < n; i++) { ais.forEach((ai, id) => ai.step(match.seat(id as PlayerId))); match.step(); } };
    const forget = (): void => ais.forEach((ai) => ai.forget());
    const save = () => { forget(); return dev.save(ais.map((ai) => ai.memory)); };
    return { match, dev, step, save, load: (s: { restore(): void }) => { s.restore(); forget(); } };
  };
  it('palautetusta tilasta peli jatkuu täsmälleen samoin, monta kertaa', () => {
    const { match, step, save, load } = world('muisti');
    step(150 * TPS);
    const s = save(), then = print(match);
    step(60 * TPS);
    const later = print(match);
    expect(later).not.toBe(then);
    for (let i = 0; i < 2; i++) {
      load(s);
      expect(print(match)).toBe(then);
      step(60 * TPS);
      expect(print(match)).toBe(later);
    }
  }, 60_000);
  it('ratkenneesta ottelusta voi palata, ja kytkimet pysyvät', () => {
    const { match, dev, step, save, load } = world('paluu');
    step(20);
    const s = save();
    dev.setRules({ ...RULES, god: true });
    dev.finish(0, false);
    match.step();
    expect(match.over).toBe(true);
    load(s);
    expect([match.over, match.tick, dev.rules?.god]).toEqual([false, 20, true]);
    step(20);
    expect(match.seat(0).view().result).toBeNull();
  });
});
