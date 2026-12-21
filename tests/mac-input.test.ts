import { describe, expect, it } from 'vitest';
import { bodyHeight, bodyReach } from '../src/render/units';
import type { UnitKind } from '../src/sim/types';
import { isSmallBox, pickNearest, resolveBox, type ScreenUnit } from '../src/ui/logic';
import { isMacPlatform, pressButton, ReleaseWatch } from '../src/ui/pointer';

// Hahmon yläreuna ruutuina maasta (units.ts TOP). Jalat piirretään 0,3 ruutua paikan alapuolelle.
const SPRITE_TOP: Partial<Record<UnitKind, number>> = { swordsman: 1.5, worker: 1.58, spearman: 1.98, commander: 2.1, cavalry: 2.4, minicommander: 2.5 };
const FEET = 0.3;

describe('Macin valintaongelma', () => {
  // Sama kuin Match.bodyAt: osumakohta on vartalon keskellä ja ulottuu tall pikseliä ylös ja alas.
  const zoom = 60, foot = 500;
  const body = (kind: UnitKind) => ({ id: 1, kind, sx: 300, sy: foot - bodyHeight(kind, 'noble') * zoom, tall: bodyReach(kind, 'noble') * zoom, fy: foot });

  it('hahmoon osuu päätä ja jalkoja myöten myös suurella zoomilla ja rakennuksen vieressä', () => {
    for (const [kind, top] of Object.entries(SPRITE_TOP) as [UnitKind, number][]) {
      const head = foot + (FEET - top + 0.12) * zoom, feet = foot + (FEET - 0.05) * zoom;
      for (const radius of [0.75 * zoom, 0.45 * zoom]) { // tavallinen ja rakennuksen päällä pienennetty säde
        expect(pickNearest([body(kind)], 300, head, radius)?.kind, `${kind} pää, säde ${radius}`).toBe(kind);
        expect(pickNearest([body(kind)], 300, feet, radius)?.kind, `${kind} jalat, säde ${radius}`).toBe(kind);
      }
      // Selvästi pään yläpuolelta ei osu.
      expect(pickNearest([body(kind)], 300, foot + (FEET - top - 0.4) * zoom, 0.45 * zoom)).toBeNull();
    }
  });

  it('osumakohta on piirretyn hahmon keskellä, jotta laatikko valitsee näkyvän hahmon', () => {
    for (const [kind, top] of Object.entries(SPRITE_TOP) as [UnitKind, number][]) {
      expect(bodyHeight(kind, 'noble')).toBeCloseTo(top / 2 - FEET, 5);
    }
  });

  const at = (id: number, kind: UnitKind, sx: number, sy: number): ScreenUnit => ({ id, kind, sx, sy });
  const house = { sx: 50, sy: 50, name: 'barracks' };

  it('laatikko valitsee joukot eikä rakennusta, vaikka rakennus on laatikossa', () => {
    const units = [at(1, 'swordsman', 40, 60), at(2, 'archer', 70, 45)];
    expect(resolveBox(units, [house], { x0: 0, y0: 0, x1: 100, y1: 100 })).toEqual({ units: [1, 2] });
    // Ilman joukkoja valitaan rakennus.
    expect(resolveBox([], [house], { x0: 0, y0: 0, x1: 100, y1: 100 })).toEqual({ building: house });
    expect(resolveBox([], [], { x0: 0, y0: 0, x1: 100, y1: 100 })).toEqual({ units: [] });
  });

  it('pieni veto, joka ei osu joukkoihin, valitsee kuten klikkaus painalluskohdassa', () => {
    const units = [at(1, 'swordsman', 40, 60)];
    expect(isSmallBox({ x0: 40, y0: 40, x1: 49, y1: 46 })).toBe(true);
    expect(isSmallBox({ x0: 40, y0: 40, x1: 70, y1: 46 })).toBe(false);
    expect(resolveBox(units, [house], { x0: 40, y0: 40, x1: 49, y1: 46 })).toEqual({ click: { x: 40, y: 40 } });
    // Pienikin laatikko valitsee suoraan, jos joukon keskikohta on sen sisällä.
    expect(resolveBox(units, [house], { x0: 36, y0: 56, x1: 44, y1: 64 })).toEqual({ units: [1] });
  });

  it('yksi liike ilman nappia juuri ennen nostoa ei peru vetoa, mutta pitkään ylhäällä ollut nappi perutaan', () => {
    const w = new ReleaseWatch();
    expect(w.lost(true, 0)).toBe(false);
    expect(w.lost(false, 10)).toBe(false); // Safari: nosto näkyy jo liikkeessä ennen mouseupia
    expect(w.lost(true, 20)).toBe(false);
    expect(w.lost(false, 30)).toBe(false);
    expect(w.lost(false, 40)).toBe(false);
    expect(w.lost(false, 100)).toBe(false); // kolme liikettä, mutta liian lyhyessä ajassa
    expect(w.lost(false, 200)).toBe(true);  // nosto tapahtui ikkunan ulkopuolella
    w.reset();
    expect(w.lost(false, 300)).toBe(false);
  });

  it('Macilla Ctrl+klikkaus on oikea klikkaus, paitsi rakennusta sijoitettaessa ja Alt+Ctrl-vedossa', () => {
    const e = (button: number, ctrlKey = false, altKey = false) => ({ button, ctrlKey, altKey });
    expect(pressButton(e(0, true), true, false)).toBe(2);
    expect(pressButton(e(0, true), false, false)).toBe(0);
    expect(pressButton(e(0, true), true, true)).toBe(0);
    expect(pressButton(e(0, true, true), true, false)).toBe(0);
    expect(pressButton(e(0), true, false)).toBe(0);
    expect(pressButton(e(2, true), true, false)).toBe(2);
  });

  it('Mac tunnistetaan alustasta', () => {
    expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
    expect(isMacPlatform({ userAgentData: { platform: 'macOS' } })).toBe(true);
    expect(isMacPlatform({ platform: 'Win32' })).toBe(false);
    expect(isMacPlatform({ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe(false);
    expect(isMacPlatform({ platform: '', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })).toBe(true);
    expect(isMacPlatform(undefined)).toBe(false);
  });
});
