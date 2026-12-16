import { describe, expect, it } from 'vitest';
import type { CameraView } from '../src/audio/spatial';
import { MAP_SIZES, T, type Season } from '../src/sim/types';
import { isLeader, isLitAt, isMainBuilding, minimapTileAt, minimapViewportRect, terrainColor } from '../src/ui/minimap';

describe('minimapTileAt', () => {
  it('muuntaa kulmat ja keskikohdan oikeisiin ruutukoordinaatteihin', () => {
    expect(minimapTileAt(0, 0, 200, 200, 96)).toEqual({ x: 0, y: 0 });
    expect(minimapTileAt(200, 0, 200, 200, 96)).toEqual({ x: 96, y: 0 });
    expect(minimapTileAt(0, 200, 200, 200, 96)).toEqual({ x: 0, y: 96 });
    expect(minimapTileAt(200, 200, 200, 200, 96)).toEqual({ x: 96, y: 96 });
    expect(minimapTileAt(100, 100, 200, 200, 96)).toEqual({ x: 48, y: 48 });
  });

  it('rajaa kartan ulkopuolelle menevät koordinaatit välille [0, mapSize]', () => {
    expect(minimapTileAt(-25, -10, 200, 200, 96)).toEqual({ x: 0, y: 0 });
    expect(minimapTileAt(250, 310, 200, 200, 96)).toEqual({ x: 96, y: 96 });
    expect(minimapTileAt(-5, 100, 200, 200, 96)).toEqual({ x: 0, y: 48 });
  });

  it('toimii eri karttakoilla (72, 96, 288)', () => {
    for (const size of [MAP_SIZES.small, MAP_SIZES.medium, MAP_SIZES.massive]) {
      const quarter = minimapTileAt(50, 150, 200, 200, size);
      expect(quarter.x).toBeCloseTo(size * 0.25, 6);
      expect(quarter.y).toBeCloseTo(size * 0.75, 6);

      const corner = minimapTileAt(200, 200, 200, 200, size);
      expect(corner).toEqual({ x: size, y: size });
    }
  });

  it('käsittelee nollakokoisen tai negatiivisen piirtoalueen turvallisesti', () => {
    expect(minimapTileAt(50, 50, 0, 0, 96)).toEqual({ x: 0, y: 0 });
    expect(minimapTileAt(50, 50, 0, 200, 96)).toEqual({ x: 0, y: 24 });
    expect(minimapTileAt(50, 50, 200, 0, 96)).toEqual({ x: 24, y: 0 });
    expect(minimapTileAt(50, 50, -10, -10, 96)).toEqual({ x: 0, y: 0 });
    expect(minimapTileAt(50, 50, 200, 200, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('minimapViewportRect', () => {
  it('projisoi keskellä olevan kameran oikein', () => {
    const cam: CameraView = { x: 48, y: 48, halfW: 12, halfH: 8, zoom: 32 };
    const rect = minimapViewportRect(cam, 96, 192, 192);
    expect(rect).toEqual({ x: 72, y: 80, w: 48, h: 32 });
  });

  it('pienenee lähennettäessä ja kasvaa loitonnettaessa', () => {
    const zoomedIn: CameraView = { x: 48, y: 48, halfW: 6, halfH: 4, zoom: 60 };
    const zoomedOut: CameraView = { x: 48, y: 48, halfW: 36, halfH: 24, zoom: 10 };
    const rIn = minimapViewportRect(zoomedIn, 96, 192, 192);
    const rOut = minimapViewportRect(zoomedOut, 96, 192, 192);

    expect(rIn.w).toBeLessThan(rOut.w);
    expect(rIn.h).toBeLessThan(rOut.h);
    expect(rIn.w).toBeCloseTo(24, 6);
    expect(rOut.w).toBeCloseTo(144, 6);
    // Molempien keskipiste pysyy pikkukartan keskellä
    expect(rIn.x + rIn.w / 2).toBeCloseTo(96, 6);
    expect(rOut.x + rOut.w / 2).toBeCloseTo(96, 6);
  });

  it('siirtyy kameran keskipisteen mukana eri karttakoilla', () => {
    const cam: CameraView = { x: 72, y: 216, halfW: 18, halfH: 9, zoom: 24 };
    const rect = minimapViewportRect(cam, 288, 288, 288);
    expect(rect).toEqual({ x: 54, y: 207, w: 36, h: 18 });
  });

  it('palauttaa nollasuorakulmion nollakokoisilla syötteillä', () => {
    const cam: CameraView = { x: 48, y: 48, halfW: 12, halfH: 8, zoom: 32 };
    expect(minimapViewportRect(cam, 0, 200, 200)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    expect(minimapViewportRect(cam, 96, 0, 200)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    expect(minimapViewportRect(cam, 96, 200, 0)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });
});

describe('terrainColor', () => {
  it('palauttaa lämpimän pergamentin tuntemattomille ruuduille molemmissa tiloissa', () => {
    const expected: [number, number, number] = [225, 208, 168];
    expect(terrainColor(T.UNKNOWN, 'ink')).toEqual(expected);
    expect(terrainColor(T.UNKNOWN, 'live', 'summer')).toEqual(expected);
    expect(terrainColor(T.UNKNOWN, 'live', 'winter')).toEqual(expected);
    expect(terrainColor(T.UNKNOWN, 'live', 'spring', true)).toEqual(expected);
  });

  it('erottaa tutkitun mustekartan tuntemattomasta pergamentista ja elävästä värikartasta', () => {
    const unknown = terrainColor(T.UNKNOWN, 'ink');
    const inkGrass = terrainColor(T.GRASS, 'ink');
    const liveGrass = terrainColor(T.GRASS, 'live', 'summer');
    const inkForest = terrainColor(T.FOREST, 'ink');
    const liveForest = terrainColor(T.FOREST, 'live', 'summer');
    const inkWater = terrainColor(T.WATER, 'ink');
    const liveWater = terrainColor(T.WATER, 'live', 'summer');

    expect(inkGrass).not.toEqual(unknown);
    expect(inkGrass).not.toEqual(liveGrass);
    expect(inkForest).not.toEqual(liveForest);
    expect(inkWater).not.toEqual(liveWater);

    // Elävä kesänurmi on selvästi vihreämpää kuin seepiasävyinen mustekartta
    expect(liveGrass[1]).toBeGreaterThan(liveGrass[0]);
    expect(inkGrass[0]).toBeGreaterThan(inkGrass[1]);
    // Elävä vesi on sinisempää kuin harmahtava mustevesi
    expect(liveWater[2]).toBeGreaterThan(liveWater[0] + 60);
  });

  it('muuttaa elävän maaston värejä vuodenaikojen mukaan (kesä vs. talvi, syksy, kevät)', () => {
    const summerGrass = terrainColor(T.GRASS, 'live', 'summer');
    const autumnGrass = terrainColor(T.GRASS, 'live', 'autumn');
    const winterGrass = terrainColor(T.GRASS, 'live', 'winter');
    const springGrass = terrainColor(T.GRASS, 'live', 'spring');

    expect(winterGrass).not.toEqual(summerGrass);
    expect(autumnGrass).not.toEqual(summerGrass);
    expect(winterGrass).not.toEqual(springGrass);

    // Talven lumi on kirkasta ja kylmäsävyistä (sininen > punainen), kesä vihreää
    expect(winterGrass[2]).toBeGreaterThan(220);
    expect(winterGrass[2]).toBeGreaterThan(winterGrass[0]);
    expect(summerGrass[1]).toBeGreaterThan(summerGrass[2]);
    // Syksyn nurmi on lämmintä kellanruskeaa
    expect(autumnGrass[0]).toBeGreaterThan(autumnGrass[2] + 50);

    // Myös metsä ja vesi muuttuvat kesän ja talven välillä
    expect(terrainColor(T.FOREST, 'live', 'winter')).not.toEqual(terrainColor(T.FOREST, 'live', 'summer'));
    expect(terrainColor(T.WATER, 'live', 'winter')).not.toEqual(terrainColor(T.WATER, 'live', 'summer'));
  });

  it('värjää kevään mutaruudut elävässä näkymässä mutta ei mustekartalla eikä vedessä', () => {
    const mudGrass = terrainColor(T.GRASS, 'live', 'spring', true);
    const dryGrass = terrainColor(T.GRASS, 'live', 'spring', false);
    expect(mudGrass).toEqual([105, 80, 54]);
    expect(mudGrass).not.toEqual(dryGrass);

    // Mustekartta ei muutu mudan vuoksi
    expect(terrainColor(T.GRASS, 'ink', 'spring', true)).toEqual(terrainColor(T.GRASS, 'ink', 'spring', false));
    // Vesi ja vuori eivät muutu mudaksi
    expect(terrainColor(T.WATER, 'live', 'spring', true)).toEqual(terrainColor(T.WATER, 'live', 'spring', false));
    expect(terrainColor(T.MOUNTAIN, 'live', 'spring', true)).toEqual(terrainColor(T.MOUNTAIN, 'live', 'spring', false));
  });

  it('palauttaa kelvolliset RGB-arvot kaikille maastotyypeille ja vuodenajoille', () => {
    const tiles = [
      T.GRASS, T.FOREST, T.MOUNTAIN, T.WATER, T.BRIDGE,
      T.VILLAGE, T.KEEP, T.BUILDING, T.MINE, T.GATE, T.ICE, T.UNKNOWN,
    ];
    const seasons: Season[] = ['summer', 'autumn', 'winter', 'spring'];
    for (const tile of tiles) {
      for (const mode of ['ink', 'live'] as const) {
        for (const season of seasons) {
          const [r, g, b] = terrainColor(tile, mode, season);
          expect(r).toBeGreaterThanOrEqual(0);
          expect(r).toBeLessThanOrEqual(255);
          expect(g).toBeGreaterThanOrEqual(0);
          expect(g).toBeLessThanOrEqual(255);
          expect(b).toBeGreaterThanOrEqual(0);
          expect(b).toBeLessThanOrEqual(255);
        }
      }
    }
  });
});

describe('isLitAt', () => {
  const lights = [
    { x: 10, y: 10, r: 5 },
    { x: 40, y: 20, r: 8 },
  ];

  it('tunnistaa valoympyrän sisällä ja reunalla olevat pisteet', () => {
    expect(isLitAt(10, 10, lights)).toBe(true);
    expect(isLitAt(13, 14, lights)).toBe(true); // 3^2 + 4^2 = 25 = 5^2 (täsmälleen reunalla)
    expect(isLitAt(44, 24, lights)).toBe(true); // toisen valon sisällä
  });

  it('palauttaa false valoympyröiden ulkopuolella', () => {
    expect(isLitAt(16, 10, lights)).toBe(false);
    expect(isLitAt(25, 15, lights)).toBe(false);
    expect(isLitAt(0, 0, lights)).toBe(false);
  });

  it('palauttaa false tyhjällä valolistalla ja nollasäteisillä valoilla', () => {
    expect(isLitAt(10, 10, [])).toBe(false);
    expect(isLitAt(10, 10, [{ x: 10, y: 10, r: 0 }])).toBe(false);
    expect(isLitAt(10, 10, [{ x: 10, y: 10, r: -3 }])).toBe(false);
  });
});

describe('pikkukartan suodatus', () => {
  it('näyttää yksiköistä vain kuninkaan ja minikomentajat', () => {
    expect(isLeader('commander')).toBe(true);
    expect(isLeader('minicommander')).toBe(true);
    for (const k of ['worker', 'scout', 'messenger', 'swordsman', 'archer', 'cavalry', 'catapult', 'sorcerer', 'decoy'] as const) {
      expect(isLeader(k)).toBe(false);
    }
  });

  it('tunnistaa päärakennukset (main, fortress, castle)', () => {
    expect(isMainBuilding('main')).toBe(true);
    expect(isMainBuilding('fortress')).toBe(true);
    expect(isMainBuilding('castle')).toBe(true);
    for (const k of ['barracks', 'farm', 'archerTower', 'wall', 'gate'] as const) {
      expect(isMainBuilding(k)).toBe(false);
    }
  });
});
