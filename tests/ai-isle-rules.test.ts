// Saariston yksittäiset säännöt rakennetuissa tilanteissa (docs/VAIHE6.md, Saariston sääntöjen osuudet): puun osuus kullan
// kasautuessa, kuljetuslaiva varauksen ohi ja joukkojen nouto vihollisen saarelta. Jokainen testi kaatuu, jos sääntö poistetaan.
import { describe, expect, it } from 'vitest';
import { createEconomy, runEconomy } from '../src/ai/economy';
import { gap } from '../src/ai/geo';
import { SKILLS } from '../src/ai/levels';
import { createMind, look, type Mind } from '../src/ai/mind';
import { createNaval, runNaval, type Naval } from '../src/ai/naval';
import { Dice } from '../src/ai/rng';
import { createTraining, runTraining } from '../src/ai/training';
import { createWar } from '../src/ai/war';
import { TPS } from '../src/sim/types';
import { building, harbour, stage, type Stage } from './ai-stage';

const mind = (s: Stage): Mind => createMind(s.game, SKILLS.normal, new Dice('säännöt'));
const navy = (m: Mind): Naval => createNaval(m, createWar(m));
const FOREST = { x: 88.5, y: 65 }; // kotisaaren metsä (tests/ai-stage.ts)

describe('puuta hakataan enemmän, kun kultaa on kasassa ja puu lopussa', () => {
  /** Kymmenen työläistä, joista viisi hakkaa puuta: se riittää tavalliseen osuuteen. */
  const toForest = (gold: number, wood: number): number => {
    const s = stage((v) => {
      harbour(v, 15);
      v.resources = { ...v.resources, gold, wood };
      v.own.filter((u) => u.kind === 'worker').forEach((u, i) => { u.job = i < 5 ? 'wood' : 'gold'; });
    });
    const m = mind(s);
    s.view.tick += 10 * TPS; look(m); runEconomy(m, createEconomy());
    return s.orders.filter((o) => o.kind === 'gather' && gap(o.points[0]!, FOREST) < 12).length;
  };

  it('kaivaja siirtyy metsään, kun kultaa on yli 1 500 ja puuta alle 500', () => {
    expect(toForest(2000, 400)).toBe(1);
  });

  it('ei siirry, kun puuta on tarpeeksi tai kultaa ei ole kasassa', () => {
    expect(toForest(2000, 600)).toBe(0);
    expect(toForest(1000, 400)).toBe(0);
  });
});

describe('kuljetuslaiva menee uuden päärakennuksen varauksen edelle', () => {
  const ordered = (soldiers: number): number => {
    const s = stage((v) => { harbour(v, 20, { soldiers }); v.resources = { gold: 2000, wood: 300, foodUsed: 130, foodCap: 250 }; });
    const m = mind(s), nav = navy(m);
    look(m); runNaval(m, nav, null);
    m.reserve = { gold: 400, wood: 300 }; // kaikki puu on varattu päärakennukselle
    runTraining(m, createTraining(m));
    return s.trained.filter((t) => t.kind === 'transportShip').length;
  };

  it('kun armeija on suuri ja kultaa kertyy', () => {
    expect(ordered(110)).toBe(1);
  });

  it('ei pienellä armeijalla: silloin varaus pitää', () => {
    expect(ordered(20)).toBe(0);
  });
});

describe('nouto vihollisen saarelta', () => {
  const rescues = (n: number): number => {
    const s = stage((v) => {
      harbour(v, 15, { soldiers: 4 + n });
      v.enemyBuildings = [{ ...building(800, 'main', 8, 88), owner: 1 } as never];
      for (const u of v.own) if (u.id >= 204 && u.id < 300) Object.assign(u, { x: 36.5, y: 56.5 + (u.id - 204) });
    });
    const m = mind(s), nav = navy(m);
    nav.nextSettle = Infinity; // ainoa laiva ei lähde valtaamaan uutta saarta
    for (let i = 0; i < 20; i++) { s.view.tick += TPS; look(m); runNaval(m, nav, null); }
    return nav.stats.rescues;
  };

  it('kolme joukkoa haetaan, kahta ei: laiva maksaa enemmän kuin ne', () => {
    expect(rescues(3)).toBe(1);
    expect(rescues(2)).toBe(0);
  });
});
