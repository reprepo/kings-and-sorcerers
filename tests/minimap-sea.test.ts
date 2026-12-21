// Saariston meri piirrossa ja pikkukartalla: syvyys, rantavesi ja avomeri, hiekkaranta ja talven jääreunus.
import { describe, expect, it } from 'vitest';
import { DEPTH_MAX, OPEN_DEPTH, SHELF_DEPTH, seaBand, seaDepth } from '../src/render/sea';
import { generateArchipelago } from '../src/sim/archipelago';
import { ICE_RIM } from '../src/sim/data';
import { createScenario } from '../src/sim/scenario';
import { MAP_SIZES, T, type MapSizeKey } from '../src/sim/types';
import { LEAD_RGB, seaTerrainColor, terrainColor, wetTile, widenLeads } from '../src/ui/minimap';

const G = T.GRASS, W = T.WATER, U = T.UNKNOWN;
const lum = (c: readonly number[]): number => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

describe('meren syvyys', () => {
  it('maalla 0, vedessä etäisyys lähimpään maahan ja enintään DEPTH_MAX', () => {
    const N = 40, t = new Uint8Array(N * N).fill(W);
    t[20 * N + 20] = G;
    const d = seaDepth(t, N);
    expect(d[20 * N + 20]).toBe(0);
    expect(d[20 * N + 23]).toBe(3);
    expect(d[23 * N + 23]).toBeCloseTo(3 * Math.SQRT2, 5);
    expect(d[0]).toBe(DEPTH_MAX); // kauempana kuin 16 ruutua
    for (let i = 0; i < N * N; i++) {
      const x = i % N, y = (i / N) | 0, true_ = Math.hypot(x - 20, y - 20);
      expect(d[i]).toBeGreaterThanOrEqual(Math.min(DEPTH_MAX, true_) - 1e-5);
      expect(d[i]).toBeLessThanOrEqual(Math.min(DEPTH_MAX, true_ * 1.09) + 1e-5); // viistoetäisyyden virhe alle 9 %
    }
  });
  it('tuntematon ei ole maata, eikä kartan reuna tee rantaa', () => {
    const N = 10, t = new Uint8Array(N * N).fill(U);
    expect([...seaDepth(t, N)].every((v) => v === DEPTH_MAX)).toBe(true);
    t[0] = G;
    expect(seaDepth(t, N)[1]).toBe(1);
  });
  it('suorakaiteen muotoinen alue (piirron osapäivitys) antaa saman tuloksen', () => {
    const N = 30, t = new Uint8Array(N * N).fill(W);
    for (const i of [3 * N + 4, 12 * N + 25, 27 * N + 9]) t[i] = G;
    const full = seaDepth(t, N);
    const w = 30, h = 12, part = t.slice(10 * N, 22 * N), d = seaDepth(part, w, h);
    // Alueen keskellä oleva rivi, jonka lähin maa on alueen sisällä, täsmää koko kartan laskuun.
    for (let x = 0; x < N; x++) if (Math.abs(x - 25) <= 4) expect(d[2 * w + x]).toBeCloseTo(full[12 * N + x], 9);
  });
  it('rantavesi, matala ja avomeri', () => {
    expect(seaBand(1)).toBe('coast');
    expect(seaBand(SHELF_DEPTH)).toBe('coast');
    expect(seaBand(SHELF_DEPTH + 0.5)).toBe('shelf');
    expect(seaBand(OPEN_DEPTH + 0.1)).toBe('open');
    expect(seaBand(DEPTH_MAX)).toBe('open');
  });
});

describe('saaristo pikkukartalla kaikilla kolmella koolla', () => {
  for (const key of ['large', 'huge', 'massive'] as MapSizeKey[]) {
    it(`${key}: avomeri on tummempaa kuin rantavesi, ranta on hiekkaa ja meri on enimmäkseen avomerta`, () => {
      const N = MAP_SIZES[key], map = generateArchipelago(`pikku-${key}`, false, N, 'sides');
      const d = seaDepth(map.terrain, N);
      const bands = { coast: 0, shelf: 0, open: 0 };
      let water = 0;
      for (let i = 0; i < N * N; i++) {
        if (map.terrain[i] !== W) continue;
        water++;
        expect(d[i]).toBeGreaterThanOrEqual(1);
        bands[seaBand(d[i])]++;
      }
      expect(water / (N * N)).toBeGreaterThan(0.5);
      expect(bands.open).toBeGreaterThan(bands.coast);
      for (const season of ['summer', 'autumn', 'winter', 'spring'] as const) {
        const coast = seaTerrainColor(W, 'live', season, 1, false), open = seaTerrainColor(W, 'live', season, DEPTH_MAX, false);
        expect(lum(open)).toBeLessThan(lum(coast));
      }
      expect(lum(seaTerrainColor(W, 'ink', 'summer', DEPTH_MAX, false))).toBeLessThan(lum(seaTerrainColor(W, 'ink', 'summer', 1, false)));
    });
  }
  it('hiekkaranta vain elävällä kartalla ja vain ruoholla; muu maasto kuten ennen', () => {
    expect(seaTerrainColor(G, 'live', 'summer', 0, true)).not.toEqual(terrainColor(G, 'live', 'summer'));
    expect(seaTerrainColor(G, 'live', 'summer', 0, false)).toEqual(terrainColor(G, 'live', 'summer'));
    expect(seaTerrainColor(G, 'ink', 'summer', 0, true)).toEqual(terrainColor(G, 'ink'));
    expect(seaTerrainColor(G, 'live', 'spring', 0, true, true)).toEqual(terrainColor(G, 'live', 'spring', true)); // muta voittaa
    expect(seaTerrainColor(T.FOREST, 'live', 'summer', 0, true)).toEqual(terrainColor(T.FOREST, 'live', 'summer'));
    // Klassisen kartan värit eivät muutu.
    expect(terrainColor(W, 'live', 'summer')).toEqual([68, 132, 172]);
  });
  it('talvella jääreunus näkyy saarten ympärillä ja erottuu lumisesta maasta', () => {
    const s = createScenario({
      seed: 'talvi-pikku', mapSize: MAP_SIZES.large, mapKind: 'archipelago', startSeason: 'winter', forgedStart: false,
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
    });
    const N = s.world.mapSize, ground = s.world.ground[0]!, d = seaDepth(ground, N);
    let ice = 0, open = 0;
    for (let i = 0; i < N * N; i++) {
      if (ground[i] === T.ICE) { ice++; expect(d[i]).toBeLessThanOrEqual(ICE_RIM * Math.SQRT2 + 1e-9); }
      if (ground[i] === W) { open++; expect(d[i]).toBeGreaterThan(ICE_RIM - 1); }
    }
    expect(ice).toBeGreaterThan(0);
    expect(open).toBeGreaterThan(ice);
    const iceCol = seaTerrainColor(T.ICE, 'live', 'winter', 1, false), snow = seaTerrainColor(G, 'live', 'winter', 0, false);
    expect(iceCol).not.toEqual(snow);
    expect(iceCol[2] - iceCol[0]).toBeGreaterThan(snow[2] - snow[0]); // jää on sinisempää kuin lumi
  });
});

describe('railot pikkukartalla', () => {
  it('ruudun levyinen railo levenee viereisiin jääruutuihin, maa ja vesi eivät muutu', () => {
    const N = 7, t = new Uint8Array(N * N).fill(T.ICE);
    for (let x = 0; x < N; x++) t[6 * N + x] = T.GRASS;
    const leads = new Uint8Array(N * N);
    for (let y = 0; y < 6; y++) { t[y * N + 3] = T.WATER; leads[y * N + 3] = 1; }
    const wide = widenLeads(leads, t, N);
    for (let y = 0; y < 6; y++) for (const x of [2, 3, 4]) expect(wide[y * N + x], `${x},${y}`).toBe(1);
    expect(wide[2 * N + 1]).toBe(0);
    for (let x = 0; x < N; x++) expect(wide[6 * N + x]).toBe(0);
    expect(seaTerrainColor(T.ICE, 'live', 'winter', 1, false, false, true)).toEqual([...LEAD_RGB.live]);
  });

  it('pikkukartan märkä ruutu on sama kuin syvyyslaskennan, joten syvyyden voi käyttää uudelleen', () => {
    for (let t = 0; t < 256; t++) expect(wetTile(t)).toBe(seaDepth(Uint8Array.of(t), 1)[0]! > 0);
  });
});
