// Piirron nopeutukset eivät saa muuttaa kuvaa: tulosta verrataan hitaaseen, suoraan laskuun.
import { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { Dashes } from '../src/render/dashes';
import { TerrainField } from '../src/render/ground';
import { LightField } from '../src/render/light';
import { coveringLights } from '../src/render/light-cover';
import { DEPTH_MAX, seaDepth } from '../src/render/sea';
import { S, shoreField } from '../src/render/shore';
import { Placed, settleDepths } from '../src/render/units';
import { T, type GameView } from '../src/sim/types';
import { loadOf, loadsOf } from '../src/ui/logic';

type Lights = GameView['lights'];
let seed = 7;
const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

/** Laivoja ja kussakin matkustajia samassa pisteessä, lisäksi yksittäisiä valoja. */
function fleetLights(n: number, size: number): Lights {
  const out: Lights = [];
  for (let i = 0; i < n; i++) {
    const x = rnd() * size, y = rnd() * size, px = x + rnd() - 0.5, py = y + rnd() - 0.5;
    out.push({ x, y, px, py, r: 7 });
    for (let k = 0; k < 6; k++) out.push({ x, y, px, py, r: 2 + rnd() * 5 });
    out.push({ x: x + rnd() * 4, y, px, py, r: rnd() * 3 });
  }
  return out;
}

describe('valokenttä', () => {
  it('sisäkkäisistä valoista jää ulommainen, eikä valaistu alue muutu', () => {
    const lights = fleetLights(12, 60);
    for (const alpha of [0, 0.4, 1]) {
      const discs = coveringLights(lights, alpha);
      expect(discs.length).toBeLessThan(lights.length / 2);
      for (let k = 0; k < 2000; k++) {
        const x = rnd() * 60, y = rnd() * 60;
        const all = Math.max(...lights.map((l) => l.r - Math.hypot(l.px + (l.x - l.px) * alpha - x, l.py + (l.y - l.py) * alpha - y)));
        const few = Math.max(...discs.map((l) => l.r - Math.hypot(l.x - x, l.y - y)));
        expect(few).toBeCloseTo(all, 9);
      }
    }
  });

  it('on sama kuin suoraan valoista laskettu, myös kun alue ja valot vaihtuvat', () => {
    const N = 64, field = new LightField(N);
    const areas = [undefined, { x0: 5, y0: 8, x1: 40, y1: 30 }, { x0: 20, y0: 2, x1: 60, y1: 50 }, { x0: 0, y0: 40, x1: 12, y1: 64 }];
    for (let step = 0; step < 12; step++) {
      const lights = fleetLights(5, N), alpha = rnd(), area = areas[step % 4];
      if (step % 5 === 4) field.update(lights, alpha, true);
      field.update(lights, alpha, false, area);
      const bytes = field.texture.resource as Uint8Array;
      for (let j = 0; j < N * 2; j++) for (let i = 0; i < N * 2; i++) {
        const x = (i + 0.5) / 2, y = (j + 0.5) / 2;
        const inside = !area || (i >= area.x0 * 2 && i <= area.x1 * 2 && j >= area.y0 * 2 && j <= area.y1 * 2);
        const best = Math.max(-2, Math.min(2, Math.max(...lights.map((l) => l.r - Math.hypot(l.px + (l.x - l.px) * alpha - x, l.py + (l.y - l.py) * alpha - y)))));
        if (Math.abs(Math.min(2, field.at(x, y)) - best) > 1e-4) expect.fail(`askel ${step}, ${x},${y}: ${field.at(x, y)} eikä ${best}`);
        if (Math.abs(bytes[j * N * 2 + i]! - (inside ? (best + 2) * 63.75 : 0)) > 1.01) expect.fail(`askel ${step}, kuva ${x},${y}`);
      }
    }
  });
});

describe('rannan ja syvyyden osapäivitys', () => {
  it('paloittain paljastunut saaristo antaa saman rannan ja syvyyden kuin koko kartta kerralla', () => {
    const N = 96, map = new Uint8Array(N * N).fill(T.WATER);
    for (let k = 0; k < 7; k++) {
      const cx = 8 + rnd() * 80, cy = 8 + rnd() * 80, r = 2 + rnd() * 6;
      for (let i = 0; i < map.length; i++) if (Math.hypot(i % N - cx, Math.floor(i / N) - cy) < r) map[i] = T.GRASS;
    }
    const seen = new Uint8Array(N * N).fill(T.UNKNOWN), field = new TerrainField(N);
    field.setSea(true);
    for (let k = 0; k < 40; k++) {
      const cx = rnd() * N, cy = rnd() * N;
      for (let i = 0; i < map.length; i++) if (Math.hypot(i % N - cx, Math.floor(i / N) - cy) < 10) seen[i] = map[i]!;
      field.update(seen);
    }
    const depth = seaDepth(seen, N);
    for (let i = 0; i < seen.length; i++) if (Math.abs(field.depthAt(i) - Math.min(DEPTH_MAX, depth[i]!)) > 1e-5) expect.fail(`syvyys ${i}`);
    const whole = shoreField(seen, N, { x0: 0, y0: 0, x1: N - 1, y1: N - 1 }).half, half = field.shape.resource as Uint16Array;
    expect(whole.length).toBe(N * N * S * S * 2);
    let off = 0;
    for (let i = 0; i < whole.length; i++) if (Math.abs(whole[i]! - half[i]!) > 40) off++;
    expect(off / whole.length).toBeLessThan(0.01); // osapäivitys poikkeaa koko kartan laskusta noin 0,4 %:ssa näytteistä (sama ennen nopeutusta)
  });
});

describe('laivaston kuormat', () => {
  it('kaikki kuljetukset kerralla antavat saman kuin yksitellen, ja joukot käydään läpi vain kerran', () => {
    const own = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, kind: (['swordsman', 'archer', 'giant'] as const)[i % 3]! }));
    const carriers = Array.from({ length: 10 }, (_, i) => ({ kind: 'transportShip' as const, cargo: i === 3 ? [] : [i * 5 + 1, i * 5 + 2, i * 5 + 3, 999] }));
    expect(loadsOf(carriers, own)).toEqual(carriers.map((c) => loadOf(c, own)));
    expect(loadsOf(carriers, own)[0]!.kinds.reduce((n, k) => n + k.count, 0)).toBe(3);
    const walk = vi.spyOn(own, Symbol.iterator as never);
    loadsOf(carriers, own);
    expect(walk).toHaveBeenCalledTimes(1);
  });
});

describe('piirtojärjestys', () => {
  it('on sama kuin jos syvyys asetettaisiin joka kuvassa, mutta järjestetään vain järjestyksen muuttuessa', () => {
    const quick = new Container({ sortableChildren: true }), plain = new Container({ sortableChildren: true });
    const pairs: { a: Placed; b: Container; y: number; v: number }[] = [];
    const add = (): void => { const p = { a: new Placed(), b: new Container(), y: rnd() * 40, v: (rnd() - 0.5) * 0.1 }; pairs.push(p); quick.addChild(p.a); plain.addChild(p.b); };
    const house = (): void => { const y = rnd() * 40, a = new Container(), b = new Container(); a.zIndex = b.zIndex = y; a.label = b.label = `talo ${y}`; quick.addChild(a); plain.addChild(b); };
    for (let i = 0; i < 25; i++) add();
    house();
    let sorts = 0;
    for (let frame = 0; frame < 300; frame++) {
      if (frame % 60 === 10) add();
      if (frame % 90 === 20) house();
      for (const p of pairs) { p.y += p.v * (frame % 3 ? 0.02 : 0.5); p.a.depth = p.y; p.b.zIndex = p.y; }
      settleDepths(quick);
      if (quick.sortDirty) sorts++;
      quick.sortChildren(); plain.sortChildren();
      const name = (c: Container): string => { const i = pairs.findIndex((p) => p.a === c || p.b === c); return i < 0 ? c.label : String(i); };
      expect(quick.children.map(name)).toEqual(plain.children.map(name));
    }
    expect(sorts).toBeLessThan(290);
  });
});

describe('seurantaviivan pätkät', () => {
  it('ovat pyöreäpäisiä viivoja, ja vähenevät pätkät katoavat', () => {
    const d = new Dashes();
    const area = (): number[] => { // jokaisen pätkän pinta-ala kolmioista
      const g = d.view.geometry, p = g.positions, ix = g.indices, out: number[] = [];
      for (let i = 0; i < ix.length; i += 3) {
        const [a, b, c] = [ix[i]! * 2, ix[i + 1]! * 2, ix[i + 2]! * 2], k = Math.floor(i / 3 / 16);
        out[k] = (out[k] ?? 0) + Math.abs((p[b]! - p[a]!) * (p[c + 1]! - p[a + 1]!) - (p[c]! - p[a]!) * (p[b + 1]! - p[a + 1]!)) / 2;
      }
      return out;
    };
    d.begin();
    for (let i = 0; i < 150; i++) d.add(i, 3, i + 6 * Math.cos(i), 3 + 6 * Math.sin(i), 2); // yli kahden kasvatuksen
    d.end(0xff0000, 0.5);
    expect(d.view.visible).toBe(true);
    const full = area();
    for (let i = 0; i < 150; i++) { expect(full[i]).toBeGreaterThan(12 + 3.0); expect(full[i]).toBeLessThan(12 + Math.PI); } // suorakaide 6 × 2 ja kaksi puoliympyrää
    expect(full.slice(150).every((a) => a === 0)).toBe(true);
    d.begin(); d.add(0, 0, 6, 0, 2); d.end(0xff0000, 0.5);
    const few = area();
    expect(few[0]).toBeGreaterThan(15);
    expect(few.slice(1).every((a) => a === 0)).toBe(true);
    d.begin(); d.end(0xff0000, 0.5);
    expect(d.view.visible).toBe(false);
  });
});
