import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { MISSING_EXPIRE_TICKS } from '../src/sim/belief';
import { TRAINING } from '../src/sim/data';
import { T, TPS, idx, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { TREE_WOOD } from '../src/sim/workers';
import { pruneGroups, type ControlGroup } from '../src/ui/groups';
import { arena, gap, type Arena } from './arena';

const put = (u: Unit, x: number, y = u.y): void => { u.x = u.px = u.post.x = x; u.y = u.py = u.post.y = y; };
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };
const lit = (a: Arena, p: Vec): boolean => a.view().lights.some((l) => gap(l, p) <= l.r);
const activeCouriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger' && u.courier !== null);
const quietArena = (): Arena => arena('true', undefined, undefined, { seasons: false, dayNight: false });

describe('valossa seisova oma joukko on aina oikea', () => {
  it('kuninkaan joukon valossa oleva näkyy ja tottelee heti, mutta ei itse valaise', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    const near = a.put(0, 'swordsman', king.x + 10, 15.5);   // yhteydessä kuninkaaseen, näkö 7
    const second = a.put(0, 'worker', king.x + 16, 15.5);    // edellisen valossa
    const third = a.put(0, 'worker', king.x + 21, 15.5);     // vain toisen valossa, jota ei ole
    a.run(1);
    expect([near, second, third].map((u) => a.own(u)!.live)).toEqual([true, true, false]);
    expect(a.view().lights).toHaveLength(2); // kuningas ja ensimmäinen
    expect(a.view().lights.some((l) => l.x === second.x)).toBe(false);
    a.command({ unitIds: [second.id], points: [{ x: second.x, y: 18.5 }] });
    expect(second.active).not.toBeNull();
    expect(a.w.units.some((u) => u.kind === 'messenger')).toBe(false);
  });

  it('ei välky valon reunalla', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    a.put(0, 'swordsman', king.x + 10, 15.5);
    const edge = king.x + 17;
    const u = a.put(0, 'worker', edge + 0.2, 15.5);
    const at = (x: number): boolean => { put(u, x); a.run(1); return a.own(u)!.live; };
    expect(at(edge + 0.2)).toBe(false);
    expect(at(edge - 0.1)).toBe(true);
    expect(at(edge + 0.4)).toBe(true);
    expect(at(edge + 0.6)).toBe(false);
    expect(at(edge + 0.2)).toBe(false);
  });

  it('tyhjänä näkyvä haamun paikka ei merkitse joukkoa kateissa olevaksi, ja varattu ruoka säilyy', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    const u = a.put(0, 'swordsman', 60.5, 15.5);
    a.run(1);
    put(u, 60.5, 60.5); // lähti jonnekin
    a.run(1);
    expect(a.own(u)).toMatchObject({ live: false, missing: false });
    put(king, 50.5); // näkö 9: paikka jää vielä pimeään
    a.run(1);
    expect(a.own(u)!.missing).toBe(false);
    put(king, 53.5);
    a.run(1);
    expect(lit(a, { ...u, x: 60.5, y: 15.5 })).toBe(true);
    expect(a.own(u)).toMatchObject({ live: false, missing: false, x: 60.5 });
    expect(a.view().resources.foodUsed).toBe(2);
    put(king, 55.5, 55.5);
    a.run(1);
    expect(a.own(u)).toMatchObject({ live: true, missing: false });
  });

  it('valossa kaatuneesta kuullaan heti, vaikka se ei ollut kuninkaan lähellä', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    a.put(0, 'swordsman', king.x + 10, 15.5);
    const u = a.put(0, 'archer', king.x + 16, 15.5);
    a.run(1);
    u.hp = 0; u.dead = true;
    a.run(1);
    expect(a.own(u)).toBeUndefined();
    expect(a.texts()).toContain('Jousimies kaatui.');
  });
});

describe('maaston muutokset', () => {
  it('pimeässä kaatunut puu näkyy liveTerrainissa vasta, kun paikka valaistaan, ja kartta korjaantuu vain piirroksella', () => {
    const tree = { x: 60, y: 15 };
    const a = arena('true', (t) => { for (let y = 13; y < 18; y++) t[idx(60, y)] = T.FOREST; });
    const king = a.me.king;
    const at = king.x;
    put(king, 55.5); a.run(1);
    expect(a.view().liveTerrain[idx(tree.x, tree.y)]).toBe(T.FOREST);
    put(king, at); a.run(1);
    const u = a.put(0, 'worker', 58.5, 15.5);
    u.gather = { kind: 'wood', tile: idx(tree.x, tree.y) };
    a.w.chopped.set(idx(tree.x, tree.y), TREE_WOOD - 10);
    const [live, chart] = [a.view().liveTerrainVersion, a.view().chartVersion];
    a.until(() => a.w.ground[0][idx(tree.x, tree.y)] === T.GRASS);
    a.run(5);
    expect(a.view().liveTerrain[idx(tree.x, tree.y)]).toBe(T.FOREST);
    expect([a.view().liveTerrainVersion, a.view().chartVersion]).toEqual([live, chart]);
    put(king, 55.5); a.run(1);
    expect(a.view().liveTerrain[idx(tree.x, tree.y)]).toBe(T.GRASS);
    expect(a.view().chart.terrain[idx(tree.x, tree.y)]).toBe(T.FOREST); // vain scout korjaa kartan
  });

  it('oma rakennus on heti kartalla, reaaliaikaisessa maastossa ja jokaisen oman tiedoissa, ja sen katoaminen samoin', () => {
    const a = arena();
    const far = a.put(0, 'swordsman', 60.5, 60.5), foe = a.put(1, 'swordsman', 85.5, 60.5);
    const o = a.raise('farm', 40, 60);
    const t = idx(41, 61);
    const look = (): number[] => [a.w.ground[0][t], a.view().chart.terrain[t], a.view().liveTerrain[t], far.nav[t]];
    expect(look()).toEqual([T.BUILDING, T.BUILDING, T.BUILDING, T.BUILDING]);
    expect(a.view().buildings.map((b) => b.id)).toContain(o.id);
    const v = a.view().chartVersion;
    o.hp = 0;
    a.run(1);
    expect(look()).toEqual([T.GRASS, T.GRASS, T.GRASS, T.GRASS]);
    expect(a.view().chartVersion).toBeGreaterThan(v);
    expect(foe.nav).toBe(a.w.ground[1]);
    expect(a.w.ground[1][t]).toBe(T.GRASS);
    expect(a.texts().at(-1)).toBe('Maatila tuhoutui.');
  });
});

describe('arvioitu matka-aika ja oletettu kuolema', () => {
  it('kotiin palaava joukko merkitään kateissa olevaksi vasta matka-ajan jälkeen ja katoaa minuutissa (kaikki yksikkölajit)', () => {
    const cases = [
      { kind: 'scout' as const, log: 'Tiedustelija oletetaan kuolleeksi.' },
      { kind: 'swordsman' as const, log: 'Miekkamies oletetaan kuolleeksi.' },
      { kind: 'catapult' as const, log: 'Katapultti oletetaan tuhoutuneeksi.' },
    ];
    for (const { kind, log } of cases) {
      const a = quietArena();
      const king = a.me.king;
      const kingStart = { x: king.x, y: king.y };
      const u = a.put(0, kind, 22.5, 15.5);
      a.put(0, 'messenger', king.x + 0.5, king.y);
      a.command({ unitIds: [u.id], points: [{ x: 42.5, y: 15.5 }], returnHome: true });
      a.until(() => !a.own(u)!.live);

      const g = a.b.ghosts.get(u.id)!;
      const due = g.returnDueAt;
      expect(due).toBeGreaterThan(a.w.tick);

      // Joukko jatkaa pimeään ja kaatuu siellä (kaukana viimeksi tiedetystä paikasta).
      a.until(() => u.x >= 40);
      kill(u);
      a.run(1);
      expect(a.w.tick).toBeLessThan(due);

      // Ennen arvioitua paluuaikaa joukko ei ole kateissa, vaikka kuningas valaisisi sen viimeisen paikan.
      put(king, g.x - 2, g.y);
      a.run(1);
      expect(lit(a, g)).toBe(true);
      expect(a.own(u)).toMatchObject({ live: false, missing: false });
      put(king, kingStart.x, kingStart.y);

      // Juuri ennen returnDueAt: vielä ei kateissa.
      a.run(due - a.w.tick - 1);
      expect(a.own(u)).toMatchObject({ live: false, missing: false });

      // returnDueAt täyttyy -> missing: true.
      a.run(1);
      expect(a.own(u)).toMatchObject({ live: false, missing: true });
      expect(a.view().resources.foodUsed).toBe(TRAINING[kind].food);

      // Säilyy näkymässä kateissa olevana täyteen minuuttiin (MISSING_EXPIRE_TICKS) asti.
      a.run(MISSING_EXPIRE_TICKS - 5);
      expect(a.own(u)).toMatchObject({ live: false, missing: true });

      // Lähetetään käsky juuri ennen vanhenemista, jotta nähdään odottavien käskyjen siivoutuvan.
      a.command({ unitIds: [u.id], points: [{ x: 70.5, y: 15.5 }] });
      expect(a.view().pending.some((p) => p.unitIds.includes(u.id))).toBe(true);

      a.run(5); // täsmälleen MISSING_EXPIRE_TICKS: vielä näkymässä
      expect(a.own(u)).toMatchObject({ live: false, missing: true });

      // Yli minuutti (MISSING_EXPIRE_TICKS + 1) -> katoaa näkymästä, ruoka vapautuu, odottavat käskyt poistetaan ja lokiin tulee merkintä.
      a.run(1);
      expect(a.own(u)).toBeUndefined();
      expect(a.view().resources.foodUsed).toBe(0);
      expect(a.view().pending.some((p) => p.unitIds.includes(u.id))).toBe(false);
      expect(a.texts()).toContain(log);
    }
  });

  it('ilman kotiinpaluuta pimeään lähetetty joukko ei katoa eikä tule kateissa olevaksi edes usean minuutin jälkeen', () => {
    const a = quietArena();
    const dead = a.put(0, 'swordsman', 22.5, 14.5);
    const alive = a.put(0, 'swordsman', 22.5, 16.5);
    a.command({ unitIds: [dead.id, alive.id], points: [{ x: 45.5, y: 15.5 }], returnHome: false });
    a.until(() => !a.own(dead)!.live && !a.own(alive)!.live);
    kill(dead);

    a.run(4 * 60 * TPS);
    expect(a.own(dead)).toMatchObject({ live: false, missing: false });
    expect(a.own(alive)).toMatchObject({ live: false, missing: false });
    expect(a.view().resources.foodUsed).toBe(2 * TRAINING.swordsman.food);
    expect(a.texts()).not.toContain('Miekkamies oletetaan kuolleeksi.');
  });

  it('elossa oleva joukko, joka palaa alle minuutissa katoamismerkinnästä, nollaa tilan eikä vanhene', () => {
    const a = quietArena();
    const u = a.put(0, 'swordsman', 22.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 35.5, y: 15.5 }], returnHome: true });
    a.until(() => !a.own(u)!.live);
    u.rooted = true;

    a.until(() => a.own(u)?.missing === true);
    a.run(30 * TPS);
    expect(a.own(u)).toMatchObject({ live: false, missing: true });

    // Vapautetaan joukko kävelemään takaisin yhteyteen ennen minuutin täyttymistä.
    u.rooted = false;
    a.until(() => a.own(u)?.live === true);
    expect(a.own(u)).toMatchObject({ live: true, missing: false });
    expect(a.b.ghosts.get(u.id)!.missingAt).toBe(0);

    // Jos joukko jää vielä pimeään ilman paluukäskyä, vanha missingAt ei saa vanhentaa sitä.
    a.command({ unitIds: [u.id], kind: 'stop', returnHome: false });
    put(u, 60.5, 15.5);
    a.run(70 * TPS);
    expect(a.own(u)).toMatchObject({ live: false, missing: false });
    expect(a.texts()).not.toContain('Miekkamies oletetaan kuolleeksi.');
  });

  it('oletetusti kuollut elävä joukko palaa näkymään ja ruokalaskentaan astuessaan kuninkaan valoon', () => {
    const a = quietArena();
    const u = a.put(0, 'swordsman', 22.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 35.5, y: 15.5 }], returnHome: true });
    a.until(() => !a.own(u)!.live);
    u.rooted = true;

    a.until(() => a.own(u)?.missing === true);
    a.run(MISSING_EXPIRE_TICKS + 1);
    expect(a.own(u)).toBeUndefined();
    expect(a.view().resources.foodUsed).toBe(0);
    expect(a.texts()).toContain('Miekkamies oletetaan kuolleeksi.');

    // Joukko pääsee taas liikkeelle ja kävelee takaisin kuninkaan valoon.
    u.rooted = false;
    a.until(() => a.own(u)?.live === true);
    expect(a.own(u)).toMatchObject({ live: true, missing: false });
    expect(a.view().resources.foodUsed).toBe(TRAINING.swordsman.food);
  });

  it('viestinviejän kadottamaksi toteama joukko vanhenee minuutissa', () => {
    const a = quietArena();
    const u = a.put(0, 'swordsman', 45.5, 15.5);
    a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y);
    kill(u);

    a.command({ unitIds: [u.id], kind: 'stop' });
    a.until(() => activeCouriers(a).length === 0);
    expect(a.own(u)).toMatchObject({ live: false, missing: true });
    expect(a.texts()).toContain('Viestinviejä palasi, mutta ei löytänyt joukkoa.');

    a.run(MISSING_EXPIRE_TICKS);
    expect(a.own(u)).toMatchObject({ live: false, missing: true });

    a.run(1);
    expect(a.own(u)).toBeUndefined();
    expect(a.texts()).toContain('Miekkamies oletetaan kuolleeksi.');
  });

  it('viestinviejä palauttaa elossa olevan joukon näkymään, vaikka haamu olisi jo vanhentunut matkan aikana', () => {
    const a = quietArena();
    const u = a.put(0, 'swordsman', 22.5, 15.5);
    a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y);
    a.command({ unitIds: [u.id], points: [{ x: 75.5, y: 15.5 }], returnHome: true });
    a.until(() => !a.own(u)!.live);
    put(u, 75.5, 15.5);
    u.rooted = true;

    a.until(() => a.own(u)?.missing === true);
    a.run(52 * TPS);
    expect(a.own(u)).toMatchObject({ live: false, missing: true });

    // Lähetetään viestinviejä myöhään (~52 s kohdalla), joten haamu vanhenee viestinviejän ollessa vielä matkalla.
    a.command({ unitIds: [u.id], kind: 'none' });
    expect(activeCouriers(a)).toHaveLength(1);

    a.until(() => a.own(u) === undefined);
    expect(activeCouriers(a)).toHaveLength(1);
    expect(a.view().resources.foodUsed).toBe(0);
    expect(a.texts()).toContain('Miekkamies oletetaan kuolleeksi.');

    // Viestinviejä löytää joukon ja palaa -> joukko palautuu näkymään.
    a.until(() => activeCouriers(a).length === 0);
    expect(a.own(u)).toMatchObject({ live: false, missing: false });
    expect(a.view().resources.foodUsed).toBe(TRAINING.swordsman.food);
  });

  it('pimeässä kuolleen ja pimeässä jumissa olevan elävän joukon näkymät ovat identtiset katoamisen ja vanhenemisen yli', () => {
    const [dead, alive] = [quietArena(), quietArena()];
    const ud = dead.put(0, 'swordsman', 22.5, 15.5);
    const ua = alive.put(0, 'swordsman', 22.5, 15.5);
    for (const [a, u] of [[dead, ud], [alive, ua]] as const) {
      a.command({ unitIds: [u.id], points: [{ x: 40.5, y: 15.5 }], returnHome: true });
      a.until(() => !a.own(u)!.live);
    }
    kill(ud);
    ua.rooted = true;

    let sawMissing = false;
    let sawExpired = false;
    for (let i = 0; i < 4000; i++) {
      dead.run(1);
      alive.run(1);
      const dm = dead.own(ud)?.missing;
      const de = dead.own(ud) === undefined;
      const transition = (!sawMissing && dm === true) || (sawMissing && de);
      if (transition || i % 20 === 0) expect(dead.view()).toEqual(alive.view());
      if (dm) sawMissing = true;
      if (sawMissing && de) { sawExpired = true; break; }
    }
    expect(sawMissing).toBe(true);
    expect(sawExpired).toBe(true);
    // Vielä hetki vanhenemisen jälkeenkin näkymät pysyvät täysin samoina.
    dead.run(60);
    alive.run(60);
    expect(dead.view()).toEqual(alive.view());
  });

  it('pikanäppäinryhmä säilyttää kadonneen joukon minuutin ajan ja poistaa sen vasta vanhenemisen jälkeen', () => {
    const a = quietArena();
    const u = a.put(0, 'swordsman', 22.5, 15.5);
    const keep = a.put(0, 'swordsman', 19.5, 15.5);
    const groups = new Map<number, ControlGroup>([
      [1, { kind: 'units', ids: [u.id] }],
      [2, { kind: 'units', ids: [u.id, keep.id] }],
    ]);

    a.command({ unitIds: [u.id], points: [{ x: 40.5, y: 15.5 }], returnHome: true });
    a.until(() => !a.own(u)!.live);
    kill(u);

    a.until(() => a.own(u)?.missing === true);
    let v = a.view();
    expect(pruneGroups(groups, v.own, v.buildings)).toBe(false);
    expect(groups.get(1)).toEqual({ kind: 'units', ids: [u.id] });
    expect(groups.get(2)).toEqual({ kind: 'units', ids: [u.id, keep.id] });

    a.run(MISSING_EXPIRE_TICKS);
    v = a.view();
    expect(pruneGroups(groups, v.own, v.buildings)).toBe(false);
    expect(groups.has(1)).toBe(true);

    a.run(1);
    v = a.view();
    expect(a.own(u)).toBeUndefined();
    expect(pruneGroups(groups, v.own, v.buildings)).toBe(true);
    expect(groups.has(1)).toBe(false);
    expect(groups.get(2)).toEqual({ kind: 'units', ids: [keep.id] });
  });
});
