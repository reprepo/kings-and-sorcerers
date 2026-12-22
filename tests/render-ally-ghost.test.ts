// Liittolainen kummittelee: joukon ja rakennuksen kuva on vaalennettu ja läpikuultava, palkit ja kehät ennallaan.
import { describe, expect, it } from 'vitest';
import { Texture, type Sprite } from 'pixi.js';
import type { Art } from '../src/render/atlas';
import { House, type Entry } from '../src/render/buildings';
import { Figure } from '../src/render/units';

const plain = { texture: new Texture(), w: 1, h: 1, ax: 0.5, ay: 1 }, pale = { texture: new Texture(), w: 1, h: 1, ax: 0.5, ay: 1 };
const art = { get: () => plain, aura: () => plain, winter: () => plain, pale: () => pale, prepareWinter: () => false } as unknown as Art;
const parts = (o: object): { body: Sprite; shadow: Sprite; ink: Sprite } => o as unknown as { body: Sprite; shadow: Sprite; ink: Sprite };

describe('kummitteleva liittolainen', () => {
  it('joukko: vaalea kuva ja läpikuultava vartalo, oma ennallaan', () => {
    const at = { kind: 'swordsman', faction: 'noble', look: 'own', color: 2, x: 5, y: 5, dx: 0, dy: 0, alpha: 1, now: 1000, tilePx: 32, hp: 0.5 } as const;
    const mate = new Figure(art, 1), own = new Figure(art, 2);
    mate.set({ ...at, ally: true });
    own.set(at);
    expect(parts(mate).body.texture).toBe(pale.texture);
    expect(parts(mate).body.alpha).toBeCloseTo(0.82);
    expect(parts(mate).shadow.alpha).toBeCloseTo(0.82);
    expect(mate.root.alpha).toBe(1); // kunto- ja nimipalkit eivät himmene
    expect(parts(own).body.texture).toBe(plain.texture);
    expect(parts(own).body.alpha).toBe(1);
  });
  it('rakennus: väreissä vaalea ja läpikuultava, oma ennallaan', () => {
    const b = { id: 1, kind: 'barracks', x: 4, y: 4, size: 2, hp: 100, maxHp: 100, progress: 1, builders: 0, queue: [] } as const;
    const entry = (mode: Entry['mode']): Entry => ({ key: `${mode}1`, b: { ...b, queue: [] }, mode, enemy: false, faction: 'brute', mask: 0, color: 3 });
    const mate = new House(art, entry('ally')), own = new House(art, entry('own'));
    mate.set(entry('ally'), 1, false, 32, 1000);
    own.set(entry('own'), 1, false, 32, 1000);
    expect(parts(mate).body.texture).toBe(pale.texture);
    expect(parts(mate).body.alpha).toBeCloseTo(0.82);
    expect(parts(own).body.texture).toBe(plain.texture);
    expect(parts(own).body.alpha).toBe(1);
  });
});
