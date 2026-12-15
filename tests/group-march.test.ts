import { describe, expect, it } from 'vitest';
import { T, idx, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { arena, gap } from './arena';

describe('ryhmämarssi', () => {
  it('sekalajinen ryhmä (cavalry + swordsman + catapult) etenee hitaimman tahdissa ja saapuu yhdessä', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const cav = a.put(0, 'cavalry', 18.5, 16.5);
    const sword = a.put(0, 'swordsman', 18.5, 18.5);
    const cat = a.put(0, 'catapult', 18.5, 20.5);
    const group = [cav, sword, cat];
    const dest: Vec = { x: 58.5, y: 18.5 };

    a.command({ unitIds: group.map((u) => u.id), points: [dest] });

    const arrivedTick = new Map<number, number>();
    let maxSpread = 0;
    a.until(() => {
      for (const u of group) {
        if (!u.active && !arrivedTick.has(u.id)) arrivedTick.set(u.id, a.w.tick);
      }
      if (group.every((u) => u.active !== null)) {
        maxSpread = Math.max(maxSpread, gap(cav, cat), gap(sword, cat));
      }
      return group.every((u) => u.active === null);
    }, 1500);

    // Ilman tahdin sovitusta ratsuväki olisi 40 ruudun matkalla yli 25 ruutua edellä katapulttia.
    expect(maxSpread).toBeLessThan(6.5);
    // Kaikki saapuvat lähes samanaikaisesti (katapultin ja ratsuväen saapumisero pieni).
    const tCav = arrivedTick.get(cav.id)!;
    const tSword = arrivedTick.get(sword.id)!;
    const tCat = arrivedTick.get(cat.id)!;
    expect(Math.abs(tCav - tCat)).toBeLessThan(60);
    expect(Math.abs(tSword - tCat)).toBeLessThan(60);
    // Koko matkan kesto vastaa katapultin vauhtia (ei ratsuväen 3x nopeutta).
    const soloCavTicks = 40 / STATS.cavalry.speed;
    expect(tCav).toBeGreaterThan(soloCavTicks * 2);
  });

  it('edelle päässyt nopea yksikkö hidastaa ja odottaa, kun hitaampi kulkee mudassa tai jää jälkeen', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const cav = a.put(0, 'cavalry', 18.5, 16.5);
    const sword = a.put(0, 'swordsman', 18.5, 18.5);
    const dest: Vec = { x: 58.5, y: 18.5 };

    // Asetetaan mutapaakku miekkamiehen reitille, ei ratsuväelle.
    const mud = { x: 26.5, y: 18.5, r: 1.4 };
    a.w.climate.mudPatches = [mud];
    for (let y = 16; y <= 21; y++) {
      for (let x = 24; x <= 29; x++) {
        a.w.climate.mudMask[idx(x, y)] = 1;
      }
    }

    a.command({ unitIds: [cav.id, sword.id], points: [dest] });
    a.run(40);

    // Siirretään ratsuväkeä selvästi etumatkalle (5 ruutua edelle), jolloin sen täytyy pysähtyä odottamaan.
    cav.x += 5;
    const cavXBeforeWait = cav.x;
    const swordXBeforeWait = sword.x;

    a.run(25);
    // Ratsuväki pysyi paikallaan odottamassa, kun miekkamies kuroi välimatkaa kiinni.
    expect(cav.x - cavXBeforeWait).toBeLessThan(0.3);
    expect(sword.x - swordXBeforeWait).toBeGreaterThan(1.2);

    // Kun miekkamies ottaa kiinni, molemmat jatkavat perille asti.
    a.until(() => !cav.active && !sword.active, 1200);
    expect(gap(cav, dest)).toBeLessThan(3);
    expect(gap(sword, dest)).toBeLessThan(3);
  });

  it('kun hitain yksikkö kaatuu tai saa eri käskyn, nopeammat jatkavat heti omalla nopeudellaan', () => {
    // 1. Hitain kaatuu
    const a1 = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const cav1 = a1.put(0, 'cavalry', 18.5, 17.5);
    const cat1 = a1.put(0, 'catapult', 18.5, 19.5);
    a1.command({ unitIds: [cav1.id, cat1.id], points: [{ x: 65.5, y: 18.5 }] });
    a1.run(40);
    const xBeforeKill = cav1.x;
    a1.run(20);
    const pacedDist = cav1.x - xBeforeKill; // 20 askelta katapultin vauhdilla

    cat1.hp = 0;
    cat1.dead = true;
    a1.run(2);
    const xAfterKill = cav1.x;
    a1.run(20);
    const freeDist = cav1.x - xAfterKill; // 20 askelta ratsuväen omalla vauhdilla

    expect(pacedDist).toBeLessThan(20 * STATS.catapult.speed * 1.25);
    expect(freeDist).toBeGreaterThan(20 * STATS.cavalry.speed * 0.8);
    expect(freeDist).toBeGreaterThan(pacedDist * 2);

    // 2. Hitain saa erillisen käskyn
    const a2 = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const cav2 = a2.put(0, 'cavalry', 18.5, 17.5);
    const cat2 = a2.put(0, 'catapult', 18.5, 19.5);
    a2.command({ unitIds: [cav2.id, cat2.id], points: [{ x: 65.5, y: 18.5 }] });
    a2.run(40);
    const xBeforeSplit = cav2.x;
    a2.run(20);
    const pacedDist2 = cav2.x - xBeforeSplit;

    a2.command({ unitIds: [cat2.id], points: [{ x: 18.5, y: 30.5 }] });
    a2.run(2);
    const xAfterSplit = cav2.x;
    a2.run(20);
    const freeDist2 = cav2.x - xAfterSplit;

    expect(freeDist2).toBeGreaterThan(20 * STATS.cavalry.speed * 0.8);
    expect(freeDist2).toBeGreaterThan(pacedDist2 * 2);
  });

  it('esteen taakse jumiutunut hidas yksikkö ei lukitse muuta ryhmää', () => {
    const a = arena(
      'true',
      (t) => {
        // Suljettu vuorikehä ruudun (18, 22) ympärillä: sisällä oleva katapultti ei pääse ulos.
        for (let y = 21; y <= 23; y++) {
          for (let x = 17; x <= 19; x++) {
            if (x === 18 && y === 22) continue;
            t[idx(x, y)] = T.MOUNTAIN;
          }
        }
      },
      undefined,
      { seasons: false, dayNight: false },
    );
    const cav = a.put(0, 'cavalry', 18.5, 17.5);
    const sword = a.put(0, 'swordsman', 18.5, 19.5);
    const trapped = a.put(0, 'catapult', 18.5, 22.5);
    const dest: Vec = { x: 55.5, y: 18.5 };

    a.command({ unitIds: [cav.id, sword.id, trapped.id], points: [dest] });

    // Muu ryhmä pääsee normaalisti perille eikä jää ikuisesti odottamaan jumissa olevaa katapulttia.
    a.until(() => !cav.active && !sword.active, 1000);
    expect(gap(cav, dest)).toBeLessThan(3);
    expect(gap(sword, dest)).toBeLessThan(3);
  });
});
