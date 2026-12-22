import { describe, expect, it } from 'vitest';
import { freeCenter } from '../src/ui/panel-fit';

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe('kartan keskitys leveän paneelin viereen', () => {
  const map = box(12, 12, 188, 188), bar = box(206, 12, 1247, 60), side = box(930, 357, 1266, 706);
  it('kapea tai puuttuva paneeli ei siirrä keskikohtaa', () => {
    expect(freeCenter(1280, 720, null, map, bar, side)).toBeNull();
    expect(freeCenter(1280, 720, box(12, 200, 384, 708), map, bar, side)).toBeNull();
    expect(freeCenter(1280, 720, box(12, 500, 754, 708), map, bar, side)).toBeNull(); // paneeli jää keskikohdan alle
  });
  it('keskikohdan peittävä paneeli siirtää sen paneelin ja lokin väliin', () => {
    expect(freeCenter(1280, 720, box(12, 307, 754, 708), map, bar, side)).toEqual({ x: 842, y: 360 });
  });
  it('leveä tutoriaalikortti siirtää keskikohdan paneelin ja kortin väliin', () => {
    expect(freeCenter(1366, 650, box(12, 209, 384, 638), map, bar, box(780, 107, 1352, 479))).toEqual({ x: 582, y: 325 });
  });
  it('kapeaan väliin ei mahdu, joten paikka tulee paneelin yläpuolelle', () => {
    const p = freeCenter(1280, 720, box(12, 307, 912, 708), map, bar, side)!;
    expect(p).toEqual({ x: 559, y: 183.5 });
  });
});
