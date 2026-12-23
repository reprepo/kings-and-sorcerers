// FFA:n rauniot (src/ai/mind.ts noteHome ja seeFoes, src/ai/scouting.ts send): mikä päärakennus on vihollisen kotipesä, milloin
// rauniot siirtyvät ja miten tiedustelija käy arvaukset läpi, kun viimeinen vihollinen on paennut (docs/VAIHE6.md).
import { describe, expect, it } from 'vitest';
import { gap } from '../src/ai/geo';
import { SKILLS } from '../src/ai/levels';
import { combThrough, createMind, fledFrom, foeBase, look, type Mind } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { createScouting, newsAge, runScouting } from '../src/ai/scouting';
import { createWar, runWar } from '../src/ai/war';
import { T, TPS, type Vec } from '../src/sim/types';
import { MIN, N, building, harbour, stage, unit, type Stage } from './ai-stage';

/** Kahden pelaajan FFA-näkymä avoimella kartalla: vihollinen on pelaaja 1. */
function ffa(unseen: Vec[] = []): { s: Stage; m: Mind; spots: Vec[] } {
  const s = stage((v) => {
    v.ffa = true; v.tick = 10 * MIN;
    v.buildings = [building(50, 'fortress', Math.floor(v.base.x) - 1, Math.floor(v.base.y) - 1)];
    for (const p of unseen) for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) v.chart.seenAt[(Math.floor(p.y) + dy) * N + Math.floor(p.x) + dx] = -1;
  }, 'classic');
  const m = createMind(s.game, SKILLS.hard, new Dice('rauniot'));
  return { s, m, spots: [...m.homeSpots].sort((a, b) => gap(b, m.home) - gap(a, m.home)) }; // kaukaisin ensin
}
const main = (id: number, at: Vec): never => ({ ...building(id, 'main', at.x - 1.5, at.y - 1.5), owner: 1 }) as never;
/** Tekoäly näkee nämä vihollisen rakennukset; hetkeä myöhemmin. */
const see = (s: Stage, m: Mind, seen: never[], seconds = 5): void => { s.view.tick += seconds * TPS; s.view.enemyBuildings = seen; look(m); };
/** Paikka nähdään omin silmin tyhjänä: siinä ollut rakennus on tuhottu. Pelkkä kartan tyhjä paikka voi olla pyyhitty (tests/ai-forget-base.test.ts). */
const gone = (s: Stage, m: Mind, at: Vec, still: never[] = []): void => {
  s.view.tick += 5 * TPS; s.view.enemyBuildings = still;
  s.view.chart.seenAt[Math.floor(at.y) * N + Math.floor(at.x)] = s.view.tick;
  s.view.lights = [...s.view.lights, { x: at.x, y: at.y, px: at.x, py: at.y, r: 3 }];
  look(m);
  s.view.lights = s.view.lights.slice(0, -1);
};
const CENTRE = { x: 48.5, y: 48.5 };

describe('vihollisen kotipesä', () => {
  it('laajennus, joka nähdään ennen oikeaa kotia, ei jää kodiksi: koti on vanhin päärakennus', () => {
    const { s, m, spots: [home, other] } = ffa();
    see(s, m, [main(900, other)]); // laajennus käyttämättömällä aloituspaikalla
    see(s, m, [main(40, home)]);   // oikea koti: pelaajan ensimmäinen päärakennus
    expect([...m.homeOwners.keys()].map((i) => m.homeSpots[i])).toEqual([home]);
    gone(s, m, home, [main(900, other)]);
    expect(m.ruins.get(1)).toEqual(home);
  });

  it('laajennuksen tuhosta kirjatut rauniot poistuvat, kun oikea koti nähdään pystyssä', () => {
    const { s, m, spots: [home, other] } = ffa();
    see(s, m, [main(900, other)]);
    gone(s, m, other);
    expect(m.ruins.get(1)).toEqual(other);
    see(s, m, [main(40, home)]);
    expect(m.ruins.has(1)).toBe(false);
    gone(s, m, other); // sama paikka nähdään uudestaan tyhjänä: ei raunioita
    expect(m.ruins.has(1)).toBe(false);
  });

  it('myöhemmin nähty laajennus ei vie kotia', () => {
    const { s, m, spots: [home, other] } = ffa();
    see(s, m, [main(40, home)]);
    see(s, m, [main(40, home), main(900, other)]);
    expect([...m.homeOwners.keys()].map((i) => m.homeSpots[i])).toEqual([home]);
  });
});

describe('raunioiden siirtyminen', () => {
  it('ennen kotia viimeksi nähty päärakennus ei siirrä raunioita, sen jälkeen pystyssä nähty siirtää', () => {
    const { s, m, spots: [home, other] } = ffa();
    see(s, m, [main(40, home), main(900, other)]);
    see(s, m, [main(40, home)], 60); // laajennusta ei ole nähty minuuttiin: se on voinut kaatua jo
    gone(s, m, home);
    expect(m.ruins.get(1)).toEqual(home);
    gone(s, m, other);               // laajennuksen katoaminen huomataan vasta nyt
    expect(m.ruins.get(1)).toEqual(home);
    see(s, m, [main(950, CENTRE)]);  // uusi tukikohta nähdään pystyssä kodin tuhon jälkeen
    gone(s, m, CENTRE);
    expect(m.ruins.get(1)).toEqual(CENTRE);
  });
});

describe('tiedustelija ja arvaukset paenneen vihollisen jälkeen', () => {
  it('arvaukseen, jonka reissulta scout ei palannut, palataan vielä kerran muiden jälkeen', () => {
    // Kaksi muuta aloituspaikkaa ovat näkemättä, joten ne eivät karsiudu arvauksista.
    const { s, m, spots: [home] } = ffa([{ x: 79.5, y: 17.5 }, { x: 17.5, y: 79.5 }]);
    expect(m.foeHomes.length).toBe(2);
    see(s, m, [main(40, home)]);
    gone(s, m, home);
    expect(fledFrom(m)).toEqual(home);
    const sc = createScouting(m);
    const scout = (id: number): void => { s.view.own.push(unit(s.view, id, 'scout', { x: m.home.x - 2, y: m.home.y })); };
    /** Aika kuluu, tekoäly katsoo ja ohjaa tiedustelijansa. Palauttaa arvauksen, jonka laidalle scout juuri lähetettiin. */
    const run = (seconds: number): Vec | undefined => {
      const before = s.orders.length;
      s.view.tick += seconds * TPS; look(m); runScouting(m, sc);
      const to = s.orders[before]?.points?.[0], tour = sc.tours[sc.tours.length - 1];
      return to && tour?.goal === 'base' ? m.foeHomes.find((p) => gap(p, to) < 16) : undefined; // karttakierros (land) ei ole arvaus
    };
    scout(500);
    const first = run(1);
    expect(first).toBeDefined();
    s.view.own = s.view.own.filter((u) => u.id !== 500); // scout katoaa matkalle
    expect(run(20 * 60)).toBeUndefined();
    scout(501);
    const second = run(1);
    expect(second).toBeDefined();
    expect(second).not.toBe(first);        // ensin se arvaus, jossa ei ole vielä käyty
    expect(run(60)).toBe(first);           // scout palasi: nyt uusi yritys sinne, minne edellinen katosi
    expect(run(60)).toBeUndefined();       // kaikki käyty: tutkitaan karttaa
  });
});

describe('hyökkäys paenneen vihollisen perään', () => {
  // 30 sotilasta kotona: vajaa aalto, joka lähtee vain, jos tieto vihollisesta on tuoretta tai sitä ei kannata odottaa.
  const launch = (): { orders: number; m: Mind } => {
    const s = stage((v) => {
      harbour(v, 30, { ship: false, yard: false, soldiers: 30 });
      v.ffa = true;
      for (const p of [{ x: 79.5, y: 17.5 }, { x: 17.5, y: 79.5 }]) for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) v.chart.seenAt[(Math.floor(p.y) + dy) * N + Math.floor(p.x) + dx] = -1;
      for (const u of v.own) if (u.id >= 200 && u.id < 300) { u.x = v.base.x - 6 + (u.id % 5); u.y = v.base.y - 6 + (Math.floor((u.id - 200) / 5) % 6); }
      v.own.push(unit(v, 500, 'scout', { x: v.base.x - 2, y: v.base.y }));
    }, 'classic');
    const m = createMind(s.game, SKILLS.normal, new Dice('rauniot')), home = { x: 17.5, y: 17.5 };
    see(s, m, [main(40, home)]);
    gone(s, m, home);
    const w = createWar(m);
    s.view.tick += 6 * MIN; look(m); // raunioilla ei ole käyty kuuteen minuuttiin
    const before = s.orders.length;
    runWar(m, w, 0);
    return { orders: s.orders.length - before, m };
  };

  it('vajaa aalto ei jää odottamaan tuoretta tietoa raunioilta, joilla tiedustelija ei enää käy', () => {
    const { orders, m } = launch();
    expect(fledFrom(m)).not.toBeNull();
    expect(newsAge(m)).toBeGreaterThan(4 * MIN);
    expect(orders).toBeGreaterThan(0);
  });
});

describe('raunioilta ei löytynyt kuningasta', () => {
  /** Vihollisen laajennus oli tyhjän aloituspaikan (spots[0]) vieressä, ja se on tuhottu. Muita aloituspaikkoja ei ole nähty. */
  const lost = (): { s: Stage; m: Mind; ruin: Vec; near: Vec; far: Vec } => {
    const probe = ffa().spots, { s, m, spots } = ffa(probe.slice(1)), ruin = spots[0];
    see(s, m, [main(900, ruin)]);
    gone(s, m, ruin);
    const [near, far] = m.foeHomes.filter((p) => gap(p, ruin) > 16).sort((a, b) => gap(a, ruin) - gap(b, ruin));
    return { s, m, ruin, near, far };
  };

  it('ensin tutkitaan rauniot, sitten tutkimattomat aloituspaikat raunioita lähin ensin, ja vasta sen jälkeen haravoidaan', () => {
    const { m, ruin, near, far } = lost();
    expect(foeBase(m)).toEqual(ruin);
    expect(combThrough(m)).toBe(true);
    expect(foeBase(m)).toEqual(near);
    expect(combThrough(m)).toBe(true);
    expect(foeBase(m)).toEqual(far);
    expect(combThrough(m)).toBe(false);
    expect(foeBase(m)).toEqual(ruin);
  });

  it('vuorten sulkemaa aloituspaikkaa ei yritetä', () => {
    const { s, m, near, far } = lost();
    const { chart } = s.view;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) >= 2) {
      const i = (Math.floor(near.y) + dy) * N + Math.floor(near.x) + dx;
      chart.terrain[i] = T.MOUNTAIN; chart.seenAt[i] = s.view.tick;
    }
    s.view.chartVersion++;
    s.view.tick += MIN; look(m);
    expect(m.foeHomes).toContainEqual(near); // yhä karsimaton arvaus
    expect(combThrough(m)).toBe(true);
    expect(foeBase(m)).toEqual(far);
  });

  it('kun vihollisen päärakennus tuhotaan muualla, etsintä alkaa uusilta raunioilta', () => {
    const { s, m, near } = lost();
    combThrough(m);
    expect(foeBase(m)).toEqual(near);
    see(s, m, [main(950, CENTRE)], 30);
    gone(s, m, CENTRE);
    expect(foeBase(m)).toEqual(CENTRE);
  });

  it('armeija jatkaa raunioilta koossa seuraavaan paikkaan eikä hajaannu haravoimaan', () => {
    const { s, m, ruin, near } = lost();
    const { view: v } = s;
    for (let i = 0; i < 20; i++) v.own.push(unit(v, 700 + i, 'swordsman', { x: ruin.x + (i % 5) - 2, y: ruin.y + Math.floor(i / 5) - 2 }));
    v.lights = [...v.lights, { x: ruin.x, y: ruin.y, px: ruin.x, py: ruin.y, r: 20 }];
    s.view.tick += TPS; look(m);
    const w = createWar(m);
    w.phase = 'siege'; w.phaseAt = v.tick; w.launches = 1; w.force = new Set(Array.from({ length: 20 }, (_, i) => 700 + i));
    for (let i = 0; i < 4; i++) { v.tick += 2 * TPS; look(m); runWar(m, w, 0); }
    expect(m.beaten).toBe(false);
    expect([w.phase, w.force.size]).toEqual(['march', 20]);
    expect(gap(w.path[w.path.length - 1], near)).toBeLessThan(12);
  });
});
