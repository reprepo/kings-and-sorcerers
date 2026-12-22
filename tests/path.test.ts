import { describe, expect, it } from 'vitest';
import { SHORE_ONLY, UNKNOWN_COST, findPath, lineClear, slotsAround, walkable } from '../src/sim/path';
import { Rng } from '../src/sim/rng';
import { MAP_SIZE, T, idx, inMap, type Vec } from '../src/sim/types';

const N = MAP_SIZE;
const grass = (): Uint8Array => new Uint8Array(N * N);
const at = (x: number, y: number): Vec => ({ x: x + 0.5, y: y + 0.5 });
const wall = (nav: Uint8Array, x: number, y0: number, y1: number, kind: number = T.MOUNTAIN): void => {
  for (let y = y0; y <= y1; y++) nav[idx(x, y)] = kind;
};
const randomNav = (rng: Rng, density: number): Uint8Array =>
  grass().map(() => (rng.next() < density ? T.FOREST : rng.next() < 0.3 ? T.UNKNOWN : T.GRASS));

function costOf(nav: Uint8Array, from: number, path: number[]): number {
  let sum = 0, prev = from;
  for (const i of path) {
    const dx = (i % N) - (prev % N), dy = Math.floor(i / N) - Math.floor(prev / N);
    expect(Math.max(Math.abs(dx), Math.abs(dy))).toBe(1);
    expect(walkable(nav, i % N, Math.floor(i / N))).toBe(true);
    if (dx !== 0 && dy !== 0) {
      expect(walkable(nav, (prev % N) + dx, Math.floor(prev / N))).toBe(true);
      expect(walkable(nav, prev % N, Math.floor(prev / N) + dy)).toBe(true);
    }
    sum += (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1) * (nav[i] === T.UNKNOWN ? UNKNOWN_COST : 1);
    prev = i;
  }
  return sum;
}

/** Hidas mutta yksinkertainen vertailu: hinnat kaikkiin ruutuihin. */
function allCosts(nav: Uint8Array, start: number): Float64Array {
  const d = new Float64Array(N * N).fill(Infinity);
  d[start] = 0;
  const queue = [start];
  const queued = new Uint8Array(N * N);
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k], x = i % N, y = Math.floor(i / N);
    queued[i] = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!walkable(nav, x + dx, y + dy)) continue;
      if (dx !== 0 && dy !== 0 && !(walkable(nav, x + dx, y) && walkable(nav, x, y + dy))) continue;
      const j = idx(x + dx, y + dy);
      const c = d[i] + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1) * (nav[j] === T.UNKNOWN ? UNKNOWN_COST : 1);
      if (c >= d[j] - 1e-9) continue;
      d[j] = c;
      if (!queued[j]) { queued[j] = 1; queue.push(j); }
    }
  }
  return d;
}

describe('findPath', () => {
  it('kulkee suoraan aukealla', () => {
    expect(findPath(grass(), at(5, 5), at(9, 5))).toEqual([6, 7, 8, 9].map((x) => idx(x, 5)));
    expect(findPath(grass(), at(5, 5), at(8, 8))).toEqual([6, 7, 8].map((x) => idx(x, x)));
    expect(findPath(grass(), at(5, 5), { x: 5.9, y: 5.1 })).toEqual([]);
  });

  it('ei oikaise kulmasta', () => {
    const nav = grass();
    nav[idx(6, 5)] = T.WATER;
    const path = findPath(nav, at(5, 5), at(6, 6));
    expect(path).toEqual([idx(5, 6), idx(6, 6)]);
  });

  it('kiertää tuntemattoman, jos kierto on halvempi, ja muuten oikaisee siitä', () => {
    const nav = grass();
    wall(nav, 10, 0, 50, T.UNKNOWN);
    expect(findPath(nav, at(8, 5), at(12, 5))).toContain(idx(10, 5));
    const strip = grass();
    for (let x = 6; x < 30; x++) strip[idx(x, 5)] = T.UNKNOWN;
    expect(findPath(strip, at(5, 5), at(30, 5)).some((i) => strip[i] === T.UNKNOWN)).toBe(false);
  });

  it('ei tee suurta kiertotietä tuntemattoman maaston kiertämiseksi', () => {
    const nav = grass().fill(T.UNKNOWN);
    // Kapea tutkittu käytävä tekee 20 % pidemmän kaarroksen pohjoisen kautta.
    for (let x = 10; x <= 50; x++) {
      nav[idx(x, 40)] = T.UNKNOWN;
      nav[idx(x, 30)] = T.GRASS;
    }
    for (let y = 30; y <= 40; y++) {
      nav[idx(10, y)] = T.GRASS;
      nav[idx(50, y)] = T.GRASS;
    }
    const path = findPath(nav, at(10, 40), at(50, 40));
    const straight = 40;
    let geomLen = 0;
    let prev = idx(10, 40);
    for (const tile of path) {
      const dx = (tile % N) - (prev % N), dy = Math.floor(tile / N) - Math.floor(prev / N);
      geomLen += dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
      prev = tile;
    }
    expect(geomLen).toBeLessThanOrEqual(straight * 1.1);
  });

  it('vie lähimpään saavutettavaan ruutuun, kun maali on esteessä tai saarella', () => {
    const nav = grass();
    for (let y = 18; y <= 22; y++) wall(nav, y, 18, 22);
    expect(findPath(nav, at(5, 20), at(19, 20)).at(-1)).toBe(idx(17, 20));
    const island = grass();
    wall(island, 40, 0, N - 1, T.WATER);
    wall(island, 41, 0, N - 1, T.WATER);
    expect(findPath(island, at(5, 20), at(60, 20)).at(-1)).toBe(idx(39, 20));
    expect(findPath(island, at(39, 20), at(60, 20))).toEqual([]);
  });

  it('pääsee liikkeelle esteruudusta ja kestää kartan ulkopuolen', () => {
    const nav = grass();
    nav[idx(5, 5)] = T.MOUNTAIN;
    expect(findPath(nav, at(5, 5), at(7, 5))).toEqual([idx(6, 5), idx(7, 5)]);
    expect(findPath(nav, at(5, 5), at(5, 5))).toEqual([]);
    expect(findPath(nav, at(2, 2), { x: -50, y: 2.5 }).at(-1)).toBe(idx(0, 2));
    expect(findPath(grass().fill(T.WATER), at(5, 5), at(9, 9))).toEqual([]);
  });

  it('löytää aina halvimman reitin tai lähimmän ruudun', () => {
    const rng = new Rng('reitit');
    for (let k = 0; k < 40; k++) {
      const nav = randomNav(rng, 0.2 + 0.25 * rng.next());
      const from = at(rng.int(0, N - 1), rng.int(0, N - 1)), to = at(rng.int(0, N - 1), rng.int(0, N - 1));
      const start = idx(Math.floor(from.x), Math.floor(from.y)), goal = idx(Math.floor(to.x), Math.floor(to.y));
      const costs = allCosts(nav, start);
      const path = findPath(nav, from, to);
      const end = path.at(-1) ?? start;
      const away = (i: number): number => ((i % N) + 0.5 - to.x) ** 2 + (Math.floor(i / N) + 0.5 - to.y) ** 2;
      let nearest = Infinity;
      costs.forEach((c, i) => { if (c < Infinity) nearest = Math.min(nearest, away(i)); });
      expect(away(end)).toBe(nearest);
      if (costs[goal] < Infinity) expect(end).toBe(goal);
      expect(costOf(nav, start, path)).toBeCloseTo(costs[end], 6);
    }
  });

  it('kiertää muta-alueen kun lyhyt kiertotie löytyy, mutta oikaisee suuren mudan läpi ja antaa lentäjien/kaivajien ohittaa sen', () => {
    const nav = grass();
    // Pieni 6×4 muta-alue suoran reitin tiellä: kiertotie ylä- tai alapuolelta on selvästi nopeampi kuin 1.6× muta
    const smallMud = new Uint8Array(N * N);
    for (let y = 19; y <= 22; y++) for (let x = 20; x <= 26; x++) smallMud[idx(x, y)] = 1;
    const around = findPath(nav, at(16, 20), at(30, 20), 'walk', smallMud);
    expect(around.some((t) => smallMud[t] !== 0)).toBe(false);

    // Valtava koko korkeuden levyinen mutavyöhyke: kiertäminen on liian pitkä -> kuljetaan läpi
    const wideMud = new Uint8Array(N * N);
    for (let y = 2; y <= 40; y++) for (let x = 22; x <= 26; x++) wideMud[idx(x, y)] = 1;
    const through = findPath(nav, at(18, 20), at(30, 20), 'walk', wideMud);
    expect(through.some((t) => wideMud[t] !== 0)).toBe(true);

    // Kaivautuja ja lentäjä eivät välitä mudasta
    const dig = findPath(nav, at(16, 20), at(30, 20), 'dig', smallMud);
    expect(dig.some((t) => smallMud[t] !== 0)).toBe(true);

    // lineClear kunnioittaa avoidMud-maskia
    expect(lineClear(nav, at(16, 20), at(30, 20), 'walk', false, smallMud)).toBe(false);
    expect(lineClear(nav, at(16, 20), at(30, 20), 'walk', false, null)).toBe(true);
    expect(lineClear(nav, at(16, 17), at(30, 17), 'walk', false, smallMud)).toBe(true);
  });
});

describe('lineClear', () => {
  it('ottaa huomioon joukon leveyden', () => {
    const nav = grass();
    nav[idx(10, 10)] = T.MOUNTAIN;
    expect(lineClear(nav, at(5, 10), at(15, 10))).toBe(false);
    expect(lineClear(nav, at(5, 11), at(15, 11))).toBe(true);
    expect(lineClear(nav, { x: 5, y: 11.2 }, { x: 15, y: 11.2 })).toBe(false);
    expect(lineClear(nav, { x: 5, y: 11.31 }, { x: 15, y: 11.31 })).toBe(true);
    expect(lineClear(nav, at(9, 10), at(10, 11))).toBe(false); // kulman ohi vinottain
    expect(lineClear(nav, at(10, 5), at(10, 9))).toBe(true);
    expect(lineClear(nav, at(1, 1), { x: -1, y: 1.5 })).toBe(false);
    nav[idx(10, 10)] = T.UNKNOWN;
    expect(lineClear(nav, at(5, 10), at(15, 10))).toBe(true);
  });

  it('vastaa tiheää näytteenottoa', () => {
    const rng = new Rng('viivat');
    const nav = randomNav(rng, 0.06);
    for (let k = 0; k < 3000; k++) {
      const a = { x: rng.range(1, 90), y: rng.range(1, 90) };
      const b = { x: a.x + rng.range(-6, 6), y: a.y + rng.range(-6, 6) };
      let clear = true, deep = true; // deep: osuma myös hieman kapeammalla joukolla
      for (let i = 0; i <= 400; i++) {
        const x = a.x + (b.x - a.x) * i / 400, y = a.y + (b.y - a.y) * i / 400;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
          if (!walkable(nav, Math.floor(x + sx * 0.3), Math.floor(y + sy * 0.3))) clear = false;
          if (!walkable(nav, Math.floor(x + sx * 0.33), Math.floor(y + sy * 0.33))) deep = false;
        }
      }
      if (!clear) expect(lineClear(nav, a, b)).toBe(false);
      if (deep) expect(lineClear(nav, a, b)).toBe(true);
    }
  });
});

describe('slotsAround', () => {
  it('antaa eri ruutuja tiiviinä ryhmänä', () => {
    const slots = slotsAround(grass(), at(30, 30), 21);
    expect(slots[0]).toEqual(at(30, 30));
    expect(new Set(slots.map((s) => `${s.x},${s.y}`)).size).toBe(21);
    expect(slots.every((s) => (s.x - 30.5) ** 2 + (s.y - 30.5) ** 2 <= 9)).toBe(true);
  });

  it('ei vie ketään joen väärälle puolelle', () => {
    const nav = grass();
    wall(nav, 31, 0, N - 1, T.WATER);
    expect(slotsAround(nav, at(30, 30), 40).every((s) => s.x < 31)).toBe(true);
    // Keskikohta vedessä: lähin kuljettava ruutu on uusi keskikohta.
    for (const s of slotsAround(nav, at(31, 30), 10)) expect(walkable(nav, Math.floor(s.x), Math.floor(s.y))).toBe(true);
  });

  it('tarttuu esteen lähempään reunaan from-suunnasta katsottuna', () => {
    const nav = grass();
    wall(nav, 40, 0, N - 1, T.WATER);
    // Idästä klikattaessa veteen paikat pysyvät itärannalla (x > 40), lännestä länsirannalla (x < 40).
    const fromEast = slotsAround(nav, at(40, 30), 6, at(55, 30));
    expect(fromEast.every((s) => s.x > 41)).toBe(true);
    const fromWest = slotsAround(nav, at(40, 30), 6, at(25, 30));
    expect(fromWest.every((s) => s.x < 40)).toBe(true);

    // Vaakasuora vuoriseinä: etelästä klikattaessa jäädään eteläpuolelle (y > 40).
    const hnav = grass();
    for (let x = 0; x < N; x++) hnav[idx(x, 40)] = T.MOUNTAIN;
    const fromSouth = slotsAround(hnav, at(30, 40), 6, at(30, 55));
    expect(fromSouth.every((s) => s.y > 41)).toBe(true);
    const fromNorth = slotsAround(hnav, at(30, 40), 6, at(30, 25));
    expect(fromNorth.every((s) => s.y < 40)).toBe(true);
  });

  it('antaa aina pyydetyn määrän', () => {
    const nav = grass().fill(T.WATER);
    expect(slotsAround(nav, at(3, 3), 4).length).toBe(4);
    nav[idx(50, 50)] = nav[idx(51, 50)] = T.GRASS;
    expect(slotsAround(nav, at(3, 3), 3)).toEqual([at(50, 50), at(51, 50), at(50, 50)]);
    expect(slotsAround(nav, at(3, 3), 0)).toEqual([]);
    const corner = slotsAround(grass(), at(0, 0), 60);
    expect(corner.every((s) => inMap(Math.floor(s.x), Math.floor(s.y)))).toBe(true);
  });
});

// Alun kotimatkan scout (envoy.ts): reitti ja oikaisu eivät saa vaihtaa hetkeksi venettä ja ratsua (findPath strictShore, SHORE_ONLY).
describe('soutajan tiukka rantareitti', () => {
  const sea = (): Uint8Array => grass().fill(T.WATER);
  const strict = (nav: Uint8Array, from: Vec, to: Vec): number[] => findPath(nav, from, to, 'row', null, 1, null, true);
  const swaps = (nav: Uint8Array, from: Vec, path: number[]): number => {
    let n = 0, wet = nav[idx(Math.floor(from.x), Math.floor(from.y))] === T.WATER;
    for (const t of path) { const w = nav[t] === T.WATER; if (w !== wet) n++; wet = w; }
    return n;
  };

  it('vain kulmastaan koskettavat vesiruudut: reitti kulkee kulman kautta eikä maaruudun yli', () => {
    const nav = grass().fill(T.MOUNTAIN);
    for (const [x, y] of [[9, 9], [10, 9], [9, 10], [10, 10], [11, 11], [12, 11], [11, 12], [12, 12]]) nav[idx(x, y)] = T.WATER;
    nav[idx(11, 10)] = T.GRASS; nav[idx(10, 11)] = T.GRASS;
    const path = strict(nav, at(9, 9), at(12, 12));
    expect(path.at(-1)).toBe(idx(12, 12));
    expect(swaps(nav, at(9, 9), path)).toBe(0);
  });

  it('yhden vesiruudun lovi rannassa kierretään maata pitkin, ja leveä lahti soudetaan yli', () => {
    const nav = grass();
    nav[idx(20, 20)] = T.WATER; nav[idx(21, 20)] = T.WATER; // lovi idästä polun kohdalle
    for (let x = 21; x < 40; x++) for (let y = 10; y < 31; y++) nav[idx(x, y)] = T.WATER;
    const round = strict(nav, at(20, 17), at(20, 23));
    expect(round.at(-1)).toBe(idx(20, 23));
    expect(swaps(nav, at(20, 17), round)).toBe(0);
    // Leveän veden yli soudetaan yhä: yksi vaihto veneeseen ja yksi takaisin.
    const bay = grass();
    for (let y = 0; y < N; y++) for (let x = 30; x < 36; x++) bay[idx(x, y)] = T.WATER;
    expect(swaps(bay, at(20, 20), strict(bay, at(20, 20), at(45, 20)))).toBe(2);
  });

  it('tuntemattoman vieressä ei oikaista kulmaa: maasto voi paljastua vedeksi tai maaksi', () => {
    const nav = grass();
    for (let y = 20; y <= 30; y++) for (let x = 20; x <= 30; x++) nav[idx(x, y)] = T.UNKNOWN;
    let prev = idx(18, 18);
    for (const t of strict(nav, at(18, 18), at(32, 32))) {
      const dx = (t % N) - (prev % N), dy = Math.floor(t / N) - Math.floor(prev / N);
      if (dx !== 0 && dy !== 0) for (const c of [t, prev, idx(prev % N + dx, Math.floor(prev / N)), idx(prev % N, Math.floor(prev / N) + dy)]) expect(nav[c]).not.toBe(T.UNKNOWN);
      prev = t;
    }
    expect(prev).toBe(idx(32, 32));
  });

  it('oikaisu merellä ei kulje jään eikä tuntemattoman yli, eikä maalla veden tai tuntemattoman yli', () => {
    const nav = sea();
    nav[idx(25, 20)] = T.ICE;
    expect(lineClear(nav, at(20, 20), at(30, 20), 'sail')).toBe(true); // laivalle jää on vettä
    expect(lineClear(nav, at(20, 20), at(30, 20), 'sail', false, null, SHORE_ONLY.wet)).toBe(false);
    expect(lineClear(nav, at(20, 22), at(30, 22), 'sail', false, null, SHORE_ONLY.wet)).toBe(true);
    nav[idx(25, 22)] = T.UNKNOWN;
    expect(lineClear(nav, at(20, 22), at(30, 22), 'sail', false, null, SHORE_ONLY.wet)).toBe(false);
    const land = grass();
    expect(lineClear(land, at(20, 20), at(30, 20), 'walk', false, null, SHORE_ONLY.dry)).toBe(true);
    land[idx(25, 20)] = T.UNKNOWN;
    expect(lineClear(land, at(20, 20), at(30, 20), 'walk')).toBe(true); // kävelijä uskaltaa tuntemattomaan
    expect(lineClear(land, at(20, 20), at(30, 20), 'walk', false, null, SHORE_ONLY.dry)).toBe(false);
    land[idx(25, 20)] = T.ICE;
    expect(lineClear(land, at(20, 20), at(30, 20), 'walk', false, null, SHORE_ONLY.dry)).toBe(true); // jää on scoutille maata
  });
});
