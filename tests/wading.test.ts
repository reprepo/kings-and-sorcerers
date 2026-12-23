// Kahlaaminen ja lyönnit laivoihin (käyttäjän pyyntö ja valinnat 23.12.2026): lyövät maajoukot osuvat rannassa olevaan laivaan
// maalta tai yhden ruudun päästä rantavedestä, puolella nopeudella ja 25 % haavoittuvampina. Käskystä kahlaavat kaikki maajoukot
// paitsi katapultti ja ruutikärry.
import { describe, expect, it } from 'vitest';
import { WADING } from '../src/sim/data';
import { findPath, shallow } from '../src/sim/path';
import { MAP_SIZE, T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import { STATS, armorFactor, canWade } from '../src/sim/units';
import { strikeUnit } from '../src/sim/weapons';
import { arena, gap, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
/** Meri sarakkeissa 40..60, maata molemmin puolin. Rantavesi on sarakkeissa 40 ja 60. */
const strait = (t: Uint8Array): void => { for (let y = 0; y < MAP_SIZE; y++) for (let x = 40; x <= 60; x++) t[idx(x, y)] = T.WATER; };
/** Kenttä, jossa käskyt menevät perille heti ja kuninkaat ovat kaukana. */
const beach = (shape: (t: Uint8Array) => void = strait, lie?: (chart: Uint8Array) => void): Arena => {
  const a = arena('true', shape, lie, { mapKind: 'archipelago', seasons: false, dayNight: false });
  a.raise('futuristicTech', 4, 4);
  return a;
};
const wet = (a: Arena, u: Vec): boolean => a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))] === T.WATER;
/** Vihollisen laiva, joka ei liiku, ammu eikä uppoa. */
const target = (a: Arena, x: number, y: number, kind: UnitKind = 'transportShip'): ReturnType<Arena['put']> => {
  const s = a.put(1, kind, x, y);
  s.hp = 1e6; s.rooted = true; s.stance = 'dontAttack';
  return s;
};

describe('rantavesi', () => {
  const N = MAP_SIZE, sea = (): Uint8Array => { const t = new Uint8Array(N * N); strait(t); return t; };
  it('on vesiruutu, jonka jokin sivu koskettaa avointa maata', () => {
    const t = sea();
    expect(shallow(t, idx(40, 30), N)).toBe(true);
    expect(shallow(t, idx(41, 30), N)).toBe(false);
    expect(shallow(t, idx(39, 30), N)).toBe(false);
    for (const kind of [T.FOREST, T.MOUNTAIN, T.BUILDING, T.BRIDGE, T.ICE, T.UNKNOWN]) { t[idx(39, 30)] = kind; expect(shallow(t, idx(40, 30), N)).toBe(false); }
  });
  it('ei auta rantaan asti ulottuvan muurin ohi eikä kolmen ruudun joen yli', () => {
    const t = sea();
    for (let x = 0; x < 40; x++) t[idx(x, 30)] = T.BUILDING;
    const past = findPath(t, p(38.5, 33.5), p(40.5, 25.5), 'wade');
    expect(past.every((i) => Math.floor(i / N) > 30)).toBe(true);
    const river = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 40; x < 43; x++) river[idx(x, y)] = T.WATER;
    const over = findPath(river, p(35.5, 30.5), p(42.5, 30.5), 'wade');
    expect(over.every((i) => i % N <= 40)).toBe(true);
  });
});

describe('lyönti laivaan', () => {
  const STRIKERS: UnitKind[] = ['swordsman', 'spearman', 'cavalry', 'giant', 'mole', 'shieldBearer', 'minicommander', 'commander', 'skeleton', 'skeletonRider', 'griffinRider', 'worker', 'spy'];
  it('kaikki lyövät joukot osuvat käskystä laivaan, joka on toisessa vesiruudussa', () => {
    for (const kind of STRIKERS) {
      const a = beach(), ship = target(a, 41.5, 30.5), u = a.put(0, kind, 36.5, 30.5);
      a.command({ unitIds: [u.id], kind: 'attack', points: [p(41.5, 30.5)], targetId: ship.id });
      a.run(12 * TPS);
      expect(ship.hp, kind).toBeLessThan(1e6);
      if (kind !== 'griffinRider') expect(canWade(kind), kind).toBe(true);
    }
  });
  it('ulapalla olevaan ei yltä kukaan maalta, eikä joukko mene syvään veteen', () => {
    const a = beach(), ship = target(a, 45.5, 30.5), us = [a.put(0, 'swordsman', 37.5, 30.5), a.put(0, 'giant', 37.5, 32.5)];
    a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [p(45.5, 30.5)], targetId: ship.id });
    a.run(20 * TPS, () => { for (const u of us) expect(u.x).toBeLessThan(41); });
    expect(ship.hp).toBe(1e6);
  });
  it('vahinko on täysi: aseen vahinko laivan panssarin läpi', () => {
    const a = beach(), ship = target(a, 40.6, 30.5, 'battleship'), u = a.put(0, 'swordsman', 39.7, 30.5), w = STATS.swordsman.weapon!;
    a.until(() => ship.hp < 1e6, 10 * TPS);
    const dealt = 1e6 - ship.hp, k = armorFactor(STATS.battleship.armor);
    expect(dealt).toBeGreaterThanOrEqual(w.dmgMin * k - 1e-6);
    expect(dealt).toBeLessThanOrEqual(w.dmgMax * k + 1e-6);
    expect(wet(a, u)).toBe(false); // maalta yltää: veteen ei mennä turhaan
  });
  it('soutava scout rannassa saa osuman, sukelluksissa oleva sukellusvene ei', () => {
    const a = beach(), rower = a.put(1, 'scout', 40.6, 30.5), sub = a.put(1, 'submarine', 50.5, 40.5);
    rower.hp = 1e6; rower.rooted = true;
    a.put(0, 'swordsman', 39.5, 30.5);
    a.run(6 * TPS);
    expect(rower.hp).toBeLessThan(1e6);
    expect(sub.dived).toBe(true);
  });
});

describe('itsestään', () => {
  it('lyö lähellä olevaa laivaa ja kahlaa sen luo, mutta ei huomaa kauempana olevaa', () => {
    const a = beach(), ship = target(a, 42, 30.5), near = a.put(0, 'swordsman', 39.2, 30.5), far = a.put(0, 'swordsman', 36.5, 50.5);
    target(a, 42, 50.5);
    a.run(8 * TPS);
    expect(ship.hp).toBeLessThan(1e6);
    expect(wet(a, near)).toBe(true);
    expect(near.wading).toBe(true);
    expect(gap(far, p(36.5, 50.5))).toBeLessThan(0.5);
  });
  it('maalla oleva vihollinen menee edelle', () => {
    const a = beach(), ship = target(a, 40.6, 30.5), foe = a.put(1, 'swordsman', 36.5, 30.5), u = a.put(0, 'swordsman', 39.5, 30.5);
    foe.hp = 1e6; foe.rooted = true; u.hp = 1e6;
    a.run(5 * TPS);
    expect(foe.hp).toBeLessThan(1e6);
    expect(ship.hp).toBe(1e6);
  });
  it('ei lähde laivan perään rantaa pitkin ja nousee vedestä takaisin paikalleen', () => {
    const a = beach(), ship = target(a, 42, 30.5), u = a.put(0, 'swordsman', 39.2, 30.5);
    a.until(() => u.wading, 10 * TPS);
    ship.rooted = false;
    a.run(30 * TPS, () => { ship.y = ship.py = Math.min(60, ship.y + 0.06); ship.post = p(ship.x, ship.y); expect(u.y).toBeLessThan(36); });
    expect(wet(a, u)).toBe(false);
    expect(gap(u, p(39.2, 30.5))).toBeLessThan(2);
  });
  it('työläinen ja vakooja eivät lyö laivaa ilman käskyä', () => {
    const a = beach(), ship = target(a, 40.6, 30.5);
    a.put(0, 'worker', 39.6, 30.5); a.put(0, 'spy', 39.6, 31.4);
    a.run(6 * TPS);
    expect(ship.hp).toBe(1e6);
  });
});

describe('vedessä', () => {
  it('nopeus on puolet ja vahinko 25 % suurempi', () => {
    const a = beach(), u = a.put(0, 'swordsman', 38.5, 20.5);
    a.command({ unitIds: [u.id], points: [p(40.5, 20.5)] });
    a.until(() => u.wading && gap(u, p(40.5, 20.5)) > 0.2, 5 * TPS);
    const from = vec2(u);
    a.run(1);
    if (gap(from, u) > 0) expect(gap(from, u)).toBeLessThanOrEqual((STATS.swordsman.speed * WADING.speed) + 1e-9);
    const foe = a.put(1, 'archer', 30.5, 80.5), hurt = (wading: boolean): number => { u.wading = wading; const hp = u.hp; strikeUnit(a.w, u, STATS.archer.weapon!, 10, foe.id); return hp - u.hp; };
    expect(hurt(true) / hurt(false)).toBeCloseTo(WADING.hurt, 6);
  });
  // Käyttäjä: "Kaikki, paitsi katapultit ja kärryt".
  it('kaikki maajoukot kahlaavat käsketystä rantaveteen ja jäävät sinne, katapultti ja ruutikärry eivät', () => {
    const kinds: UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'giant', 'shieldBearer', 'centaur', 'sorcerer', 'apprentice', 'necromancer', 'worker', 'spy', 'decoy', 'minicommander', 'catapult', 'powderCart'];
    const a = beach(), us = kinds.map((kind, i) => a.put(0, kind, 37.5, 12.5 + i * 4));
    us.forEach((u) => a.command({ unitIds: [u.id], points: [p(40.5, u.y)], returnHome: false }));
    a.run(12 * TPS);
    us.forEach((u, i) => expect(wet(a, u), kinds[i]).toBe(kinds[i] !== 'catapult' && kinds[i] !== 'powderCart'));
  });
  it('sekaryhmästä katapultti jää rannalle, eikä kukaan mene syvään', () => {
    const a = beach(), us = (['swordsman', 'archer', 'worker', 'catapult'] as UnitKind[]).map((kind, i) => a.put(0, kind, 36.5, 30.5 + i)), deep = a.put(0, 'swordsman', 36.5, 50.5);
    a.command({ unitIds: us.map((u) => u.id), points: [p(40.5, 31.5)] });
    a.command({ unitIds: [deep.id], points: [p(44.5, 50.5)] });
    a.run(12 * TPS, () => { for (const u of us) if (wet(a, u)) expect(Math.floor(u.x)).toBe(40); });
    expect(us.slice(0, 2).map((u) => wet(a, u))).toEqual([true, true]); // työläisen paikka on ryhmän reunalla rannassa
    expect(wet(a, us[3]!)).toBe(false);
    expect(wet(a, deep)).toBe(false);
  });
  it('jousimies ampuu laivaa maalta: hyökkäyskäsky ei vie sitä veteen', () => {
    const a = beach(), bow = a.put(0, 'archer', 34.5, 30.5), ship = target(a, 40.6, 30.5);
    a.command({ unitIds: [bow.id], kind: 'attack', points: [vec2(ship)], targetId: ship.id });
    a.run(8 * TPS, () => expect(wet(a, bow)).toBe(false));
    expect(ship.hp).toBeLessThan(1e6);
  });
  it('työläinen korjaa rannassa olevaa omaa laivaa maalta', () => {
    const a = beach(), man = a.put(0, 'worker', 36.5, 30.5), ship = a.put(0, 'transportShip', 40.6, 30.5);
    ship.hp = 50; ship.rooted = true;
    a.me.gold = a.me.wood = 5000;
    a.run(2);
    a.command({ unitIds: [man.id], kind: 'repair', points: [vec2(ship)], targetId: ship.id });
    a.run(10 * TPS, () => expect(wet(a, man)).toBe(false));
    expect(ship.hp).toBeGreaterThan(50);
  });
  it('rannalle käsketty joukko asettuu maalle, ja lahden yli ei oiota', () => {
    const bay = (t: Uint8Array): void => { strait(t); for (let y = 28; y <= 29; y++) for (let x = 34; x < 40; x++) t[idx(x, y)] = T.WATER; };
    const a = beach(bay), us = Array.from({ length: 12 }, (_, i) => a.put(0, 'swordsman', 36.5 + (i % 3), 33.5 + Math.floor(i / 3)));
    a.command({ unitIds: us.map((u) => u.id), points: [p(38.5, 25.5)] });
    a.run(20 * TPS, () => { for (const u of us) expect(wet(a, u)).toBe(false); });
    for (const u of us) expect(gap(u, p(38.5, 25.5))).toBeLessThan(5);
  });
  it('kahlaava joukko nousee rannassa olevaan omaan kuljetuslaivaan', () => {
    const a = beach(), ship = a.put(0, 'transportShip', 42.2, 30.5), u = a.put(0, 'swordsman', 39.5, 30.5);
    a.command({ unitIds: [u.id], points: [p(40.5, 30.5)] });
    a.run(4 * TPS);
    expect(u.wading).toBe(true);
    a.command({ unitIds: [u.id], kind: 'board', points: [vec2(ship)], targetId: ship.id });
    a.run(4 * TPS);
    expect(u.aboard).toBe(ship.id);
    expect(u.wading).toBe(false);
  });
  it('M.O.L.E ei kaivaudu vedessä vaan vasta maalla', () => {
    const a = beach(), u = a.put(0, 'mole', 39.5, 30.5);
    a.command({ unitIds: [u.id], points: [p(40.5, 30.5)] });
    a.run(4 * TPS);
    expect(u.wading).toBe(true);
    a.command({ unitIds: [u.id], burrow: true });
    a.run(4 * TPS);
    expect(u.burrowed).toBe(false);
  });
});
const vec2 = (v: Vec): Vec => ({ x: v.x, y: v.y });

describe('rakennus kahlaajan edessä', () => {
  it('joukko pääsee pois vedestä, vaikka rantaan rakennetaan leveä rakennus tai pitkä muuri sen eteen', () => {
    for (const what of ['barracks', 'wall'] as const) {
      const a = beach(), u = a.put(0, 'swordsman', 38.5, 30.5);
      a.command({ unitIds: [u.id], points: [p(40.5, 30.5)], returnHome: false });
      a.run(5 * TPS);
      expect(wet(a, u)).toBe(true);
      if (what === 'barracks') a.raise(what, 37, 29); else for (let y = 24; y <= 36; y++) a.raise(what, 39, y);
      expect(shallow(a.w.ground[0], idx(40, 30), MAP_SIZE)).toBe(false);
      a.command({ unitIds: [u.id], points: [p(30.5, 45.5)], returnHome: false });
      a.run(30 * TPS, () => { if (wet(a, u)) expect(Math.floor(u.x)).toBe(40); }); // ei syvään veteen
      expect(gap(u, p(30.5, 45.5)), what).toBeLessThan(1.5);
    }
  });
  it('valmiin muurin eteen ei kahlata sen ohi', () => {
    const a = beach(), u = a.put(0, 'swordsman', 38.5, 20.5);
    for (let y = 24; y <= 36; y++) a.raise('wall', 39, y);
    a.command({ unitIds: [u.id], points: [p(40.5, 22.5)], returnHome: false });
    a.run(5 * TPS);
    expect(wet(a, u)).toBe(true);
    a.command({ unitIds: [u.id], points: [p(40.5, 30.5)], returnHome: false });
    a.run(15 * TPS, () => { if (wet(a, u)) expect(u.y).toBeLessThan(24); });
  });
});

describe('jää', () => {
  it('rannassa kiinni oleva ruutu sulaa: joukko jää kahlaamaan ja nousee maalle, kauempana oleva hukkuu', async () => {
    const { drownAt } = await import('../src/sim/climate');
    const { changeTerrain } = await import('../src/sim/movement');
    const a = beach((t) => { strait(t); for (let x = 40; x < 46; x++) t[idx(x, 30)] = T.ICE; });
    const near = a.put(0, 'archer', 40.5, 30.5), far = a.put(0, 'swordsman', 42.5, 30.5), tiles = [40, 41, 42, 43, 44, 45].map((x) => idx(x, 30));
    changeTerrain(a.w, tiles, T.WATER, null);
    drownAt(a.w, new Set(tiles));
    expect(near.dead).toBe(false);
    expect(far.dead).toBe(true);
    a.run(4 * TPS); // joutilas nousee itse, vaikka sen paikka oli jäällä
    expect(wet(a, near)).toBe(false);
    a.command({ unitIds: [near.id], points: [p(36.5, 30.5)] });
    a.run(8 * TPS);
    expect(gap(near, p(36.5, 30.5))).toBeLessThan(1);
    expect(near.wading).toBe(false);
  });
  it('kun laiva särkee jään, sillä ollut paikka siirtyy maalle eikä joukko jää veteen', () => {
    const a = beach((t) => { strait(t); t[idx(40, 30)] = T.ICE; }), u = a.put(0, 'swordsman', 36.5, 30.5);
    u.post = p(40.5, 30.5);
    a.w.climate.iceActive = true;
    const ship = a.put(0, 'battleship', 40.5, 30.5);
    a.run(1);
    expect(a.w.ground[0][idx(40, 30)]).toBe(T.WATER);
    ship.hp = 0; ship.dead = true;
    a.run(8 * TPS);
    expect(wet(a, u)).toBe(false);
  });
  it('kun jää sulaa, sinne ei kahlata: joukon paikka tai käskyn maali oli jäällä, mutta joukko itse muualla', async () => {
    const { drownAt, forgetIce } = await import('../src/sim/climate');
    const { changeTerrain } = await import('../src/sim/movement');
    const a = beach((t) => { strait(t); for (const y of [30, 40]) t[idx(40, y)] = T.ICE; });
    const away = a.put(0, 'swordsman', 37.5, 30.5), going = a.put(0, 'archer', 25.5, 40.5), tiles = [idx(40, 30), idx(40, 40)];
    away.post = p(40.5, 30.5);
    a.command({ unitIds: [going.id], points: [p(40.5, 40.5)], returnHome: false });
    a.run(2 * TPS);
    expect(going.x).toBeLessThan(39);
    changeTerrain(a.w, tiles, T.WATER, null);
    drownAt(a.w, new Set(tiles));
    forgetIce(a.w, tiles, new Set(tiles));
    a.run(12 * TPS);
    for (const u of [away, going]) { expect(u.dead).toBe(false); expect(wet(a, u)).toBe(false); }
  });
});

describe('joki, laiva joessa ja vihollinen vastarannalla', () => {
  /** Joki sarakkeissa 40..43, ainoa silta kaukana rivillä 60. */
  const river = (t: Uint8Array): void => { for (let y = 0; y < MAP_SIZE; y++) for (let x = 40; x <= 43; x++) t[idx(x, y)] = y === 60 ? T.BRIDGE : T.WATER; };
  /** Hyökkää kohteen kimppuun. Kertoo, kävikö joukko vedessä ja kuinka pitkällä idässä. */
  const attack = (kind: UnitKind, what: 'laiva' | 'vastaranta'): { hit: boolean; wet: boolean; x: number; y: number } => {
    const a = beach(river), u = a.put(0, kind, 37.5, 30.5); // vastaranta on näkyvissä
    const foe = what === 'laiva' ? target(a, 41.5, 30.5) : target(a, 44.5, 30.5, 'giant'), hp = foe.hp;
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(foe.x, foe.y)], targetId: foe.id });
    const seen = { hit: false, wet: false, x: 0, y: 0 };
    for (let i = 0; i < 15 * TPS && !seen.hit; i++) {
      a.run(1);
      seen.wet ||= wet(a, u); seen.x = Math.max(seen.x, u.x); seen.y = Math.max(seen.y, u.y); seen.hit = foe.hp < hp;
    }
    return seen;
  };
  it('jousimies ampuu laivaa ja joen yli omalta rannaltaan eikä kastele jalkojaan', () => {
    for (const what of ['laiva', 'vastaranta'] as const) {
      const s = attack('archer', what);
      expect(s.hit, what).toBe(true);
      expect(s.wet, what).toBe(false);
      expect(s.x, what).toBeLessThan(40);
      expect(s.y, what).toBeLessThan(40); // ei lähtenyt sillalle
    }
  });
  it('lyöjä kahlaa laivan kimppuun, mutta vastarannalle se lähtee sillan kautta', () => {
    const ship = attack('swordsman', 'laiva'), across = attack('swordsman', 'vastaranta');
    expect(ship.hit).toBe(true);
    expect(ship.y).toBeLessThan(40);
    expect(across.wet).toBe(false);
    expect(across.y).toBeGreaterThan(40);
  });
  it('sekaryhmä samalla käskyllä: jousimies jää maalle ja miekkamies kahlaa', () => {
    const a = beach(river), ship = target(a, 41.5, 30.5), bow = a.put(0, 'archer', 36.5, 30.5), sword = a.put(0, 'swordsman', 36.5, 31.5);
    a.command({ unitIds: [bow.id, sword.id], kind: 'attack', points: [p(41.5, 30.5)], targetId: ship.id });
    let bowWet = false, swordWet = false;
    for (let i = 0; i < 12 * TPS; i++) { a.run(1); bowWet ||= wet(a, bow); swordWet ||= wet(a, sword); }
    expect(bowWet).toBe(false);
    expect(swordWet).toBe(true);
    expect(ship.hp).toBeLessThan(1e6);
  });
});

describe('hyökkääjän reittiviiva', () => {
  const lineLength = (path: Vec[]): number => path.slice(1).reduce((n, q, i) => n + gap(q, path[i]), 0);
  /** Hyökkäyskäsky kohteeseen. Joka askeleelta: viivan pituus, suora matka kohteeseen, ja kuinka pitkän matkan joukko oikeasti kulki. */
  const follow = (a: Arena, u: ReturnType<Arena['put']>, foe: ReturnType<Arena['put']>): { detour: number; ends: number; walked: number; lines: number } => {
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(foe.x, foe.y)], targetId: foe.id });
    const seen = { detour: 0, ends: 0, walked: 0, lines: 0 }, hp = foe.hp;
    for (let i = 0; i < 12 * TPS; i++) {
      const before = p(u.x, u.y);
      a.run(1);
      seen.walked += gap(before, u);
      const path = a.view().routes.find((r) => r.unitIds.includes(u.id))?.path;
      if (foe.hp === hp || !path) continue; // vasta kun kohdetta lyödään
      seen.lines++;
      seen.detour = Math.max(seen.detour, lineLength(path) - gap(u, foe));
      seen.ends = Math.max(seen.ends, gap(path.at(-1)!, foe));
    }
    return seen;
  };
  it('laivaa lyövän viiva menee suoraan laivaan eikä kierrä tuntemattoman meren kautta', () => {
    for (const kind of ['spearman', 'swordsman', 'cavalry'] as const) for (const x of [40.5, 41.5]) {
      // Pelaajan kartalla meri on tuntematonta kauempana rannasta, joten kävelyreitin haku luulee pääsevänsä sen yli.
      const a = beach(strait, (c) => { for (let y = 0; y < MAP_SIZE; y++) for (let sx = 42; sx <= 60; sx++) c[idx(sx, y)] = T.UNKNOWN; });
      const u = a.put(0, kind, 36.5, 30.5), r = follow(a, u, target(a, x, 30.5));
      expect(r.lines, `${kind} ${x}`).toBeGreaterThan(TPS);
      expect(r.detour, `${kind} ${x}`).toBeLessThan(0.5);
      expect(r.ends, `${kind} ${x}`).toBeLessThan(0.5);
      expect(r.walked, `${kind} ${x}`).toBeLessThan(8); // joukko itse ei kierrä
    }
  });
  it('joen yli ampuvan viiva menee suoraan kohteeseen eikä sillan kautta', () => {
    const a = beach((t) => { for (let y = 0; y < MAP_SIZE; y++) for (let x = 40; x <= 43; x++) t[idx(x, y)] = y === 60 ? T.BRIDGE : T.WATER; });
    const r = follow(a, a.put(0, 'archer', 37.5, 30.5), target(a, 44.5, 30.5, 'giant'));
    expect(r.lines).toBeGreaterThan(TPS);
    expect(r.detour).toBeLessThan(0.5);
    expect(r.ends).toBeLessThan(0.5);
  });
  it('jonossa oleva seuraava käsky näkyy viivassa kohteen jälkeen', () => {
    const a = beach(), ship = target(a, 41.5, 30.5), u = a.put(0, 'swordsman', 37.5, 30.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(41.5, 30.5)], targetId: ship.id });
    a.command({ unitIds: [u.id], points: [p(30.5, 36.5)], append: true });
    a.run(6 * TPS);
    expect(ship.hp).toBeLessThan(1e6);
    const path = a.view().routes.find((r) => r.unitIds.includes(u.id))!.path;
    expect(gap(path[1]!, ship)).toBeLessThan(0.5);
    expect(gap(path.at(-1)!, p(30.5, 36.5))).toBeLessThan(1);
  });
});

