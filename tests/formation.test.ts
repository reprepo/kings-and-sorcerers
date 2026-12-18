// Muodostelmaviiva (BAR-tyylinen veto): sijoittelu, rivit, esteet, komennot, jonotus, lähetit ja paikallinen esikatselu.
import { describe, expect, it } from 'vitest';
import { localRules } from '../src/net/local';
import { planFormation, planningMap } from '../src/sim/belief';
import { formationTargets, simplifyCurve, type FormationUnit } from '../src/sim/formation';
import { createMatch } from '../src/sim/game';
import { openTo } from '../src/sim/path';
import { MAP_SIZE, T, idx, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const couriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger');
const openChart = (): Uint8Array => new Uint8Array(MAP_SIZE * MAP_SIZE); // kaikki T.GRASS (0)
const sortVecs = (vs: readonly Vec[]): Vec[] =>
  vs.slice().sort((a, b) => Math.round(a.x * 100) - Math.round(b.x * 100) || Math.round(a.y * 100) - Math.round(b.y * 100));

describe('suora muodostelmaviiva', () => {
  it('samanlaiset joukot jakautuvat tasaisesti risteämättä ja kävelevät paikoilleen', () => {
    const a = arena();
    // Sekoitettu luontijärjestys, jotta järjestys perustuu sijaintiin eikä id-numeroon.
    const xs = [23.5, 17.5, 25.5, 19.5, 21.5];
    const us = xs.map((x) => a.put(0, 'swordsman', x, 16.5));
    const byX = us.slice().sort((u, v) => u.x - v.x);
    const line = [p(15.5, 24.5), p(27.5, 24.5)];

    a.command({ unitIds: us.map((u) => u.id), kind: 'move', line });

    // Paikat jakautuvat tasaisin 3 ruudun välein vasemmalta oikealle ilman risteämistä.
    const slots = byX.map((u) => u.active!.points[u.active!.points.length - 1]!);
    for (let i = 0; i < slots.length; i++) {
      expect(slots[i]!.x).toBeCloseTo(15.5 + i * 3, 2);
      expect(slots[i]!.y).toBeCloseTo(24.5, 2);
      if (i > 0) expect(slots[i]!.x).toBeGreaterThan(slots[i - 1]!.x);
    }

    // Joukot oikeasti kävelevät linjapaikoilleen.
    a.until(() => us.every((u) => u.active === null));
    for (let i = 0; i < byX.length; i++) {
      expect(gap(byX[i]!, slots[i]!)).toBeLessThan(0.7);
      if (i > 0) expect(byX[i]!.x).toBeGreaterThan(byX[i - 1]!.x);
    }
  });
});

describe('kaareva puolikuu ja viivan tiivistys', () => {
  it('simplifyCurve tiivistää suoran päätepisteisiin ja säilyttää kaaren muodon', () => {
    const straight = Array.from({ length: 30 }, (_, i) => p(10 + i * 0.5, 20 + i * 0.25));
    const simpStraight = simplifyCurve(straight);
    expect(simpStraight).toHaveLength(2);
    expect(simpStraight[0]).toEqual(straight[0]);
    expect(simpStraight[1]).toEqual(straight[straight.length - 1]);

    // Puoliympyräkaari: säilyttää välin pisteet ja pysyy ympyrän kehällä.
    const cx = 40, cy = 40, r = 10;
    const arc = Array.from({ length: 41 }, (_, i) => {
      const ang = Math.PI - (i / 40) * Math.PI;
      return p(cx + r * Math.cos(ang), cy - r * Math.sin(ang));
    });
    const simpArc = simplifyCurve(arc);
    expect(simpArc.length).toBeGreaterThan(5);
    expect(simpArc.length).toBeLessThanOrEqual(48);
    for (const pt of simpArc) expect(Math.hypot(pt.x - cx, pt.y - cy)).toBeCloseTo(r, 1);

    // Hyvin tiheä mutkitteleva käyrä rajataan enimmäispistemäärään.
    const wiggly = Array.from({ length: 120 }, (_, i) => p(10 + i * 0.6, 40 + Math.sin(i * 0.7) * 3));
    expect(simplifyCurve(wiggly).length).toBeLessThanOrEqual(48);
  });

  it('joukot asettuvat kaarelle ja takarivit muodostavat samankeskisen kaaren taakse', () => {
    const chart = openChart();
    const cx = 40, cy = 40, r = 10;
    // Ylöspäin kaartuva puolikuu, jonka kovera puoli osoittaa etelään (kohti joukkojen lähtöpaikkaa y=55).
    const arc = simplifyCurve(Array.from({ length: 33 }, (_, i) => {
      const ang = Math.PI - (i / 32) * Math.PI;
      return p(cx + r * Math.cos(ang), cy - r * Math.sin(ang));
    }));

    const front: FormationUnit[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, kind: 'swordsman', x: 32 + i * 4, y: 54 }));
    const back: FormationUnit[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 10, kind: 'archer', x: 32 + i * 4, y: 56 }));
    const { slots } = formationTargets(arc, [...front, ...back], chart);

    const frontRadii = front.map((u) => gap(slots.get(u.id)!, p(cx, cy)));
    const backRadii = back.map((u) => gap(slots.get(u.id)!, p(cx, cy)));

    // Eturivi pysyy kaarella (säde ≈ 10) eikä ole suora linja.
    for (const d of frontRadii) expect(Math.abs(d - r)).toBeLessThan(0.35);
    const frontYs = front.map((u) => slots.get(u.id)!.y);
    expect(Math.min(...frontYs)).toBeLessThan(cy - r + 1); // kaaren huippu y ≈ 30
    expect(Math.max(...frontYs)).toBeGreaterThan(cy - 1);  // kaaren päät y ≈ 40

    // Takarivi muodostaa samankeskisen kaaren noin ROW_GAP (1.25) sisempänä kohti lähtöpuolta.
    for (const d of backRadii) expect(Math.abs(d - (r - 1.25))).toBeLessThan(0.5);
  });
});

describe('sekalajiset rivit ja suuntaus', () => {
  it('lähitaistelijat menevät etulinjaan ja tuki taakse joukkojen lähtöpuolelle', () => {
    const chart = openChart();
    const line = [p(25.5, 40.5), p(45.5, 40.5)];
    const makeArmy = (y: number): FormationUnit[] => [
      { id: 1, kind: 'swordsman', x: 30, y },
      { id: 2, kind: 'giant', x: 32, y },
      { id: 3, kind: 'spearman', x: 34, y },
      { id: 4, kind: 'cavalry', x: 36, y },
      { id: 5, kind: 'archer', x: 38, y },
      { id: 6, kind: 'archer', x: 40, y },
      { id: 7, kind: 'catapult', x: 42, y },
    ];

    // Lähtö etelästä (y = 55): takarivit tulevat etelään (+y).
    const fromSouth = formationTargets(line, makeArmy(55), chart).slots;
    expect(fromSouth.get(1)!.y).toBeCloseTo(40.5, 2);
    expect(fromSouth.get(2)!.y).toBeCloseTo(40.5, 2);
    expect(fromSouth.get(3)!.y).toBeCloseTo(40.5 + 1.25, 2);
    expect(fromSouth.get(4)!.y).toBeCloseTo(40.5 + 1.25, 2);
    expect(fromSouth.get(5)!.y).toBeCloseTo(40.5 + 2.5, 2);
    expect(fromSouth.get(6)!.y).toBeCloseTo(40.5 + 2.5, 2);
    expect(fromSouth.get(7)!.y).toBeCloseTo(40.5 + 3.75, 2);

    // Sama viiva, mutta lähtö pohjoisesta (y = 25): takarivit kääntyvät pohjoiseen (-y).
    const fromNorth = formationTargets(line, makeArmy(25), chart).slots;
    expect(fromNorth.get(1)!.y).toBeCloseTo(40.5, 2);
    expect(fromNorth.get(2)!.y).toBeCloseTo(40.5, 2);
    expect(fromNorth.get(3)!.y).toBeCloseTo(40.5 - 1.25, 2);
    expect(fromNorth.get(4)!.y).toBeCloseTo(40.5 - 1.25, 2);
    expect(fromNorth.get(5)!.y).toBeCloseTo(40.5 - 2.5, 2);
    expect(fromNorth.get(6)!.y).toBeCloseTo(40.5 - 2.5, 2);
    expect(fromNorth.get(7)!.y).toBeCloseTo(40.5 - 3.75, 2);
  });
});

describe('lyhyen viivan ylivuoto riveihin', () => {
  it('12 miekkamiestä 3 ruudun viivalla jakautuu siisteihin riveihin päällekkäin menemättä', () => {
    const chart = openChart();
    const line = [p(30.5, 30.5), p(33.5, 30.5)]; // pituus 3 -> perRow = floor(3 / 1.05) + 1 = 3
    const group: FormationUnit[] = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1, kind: 'swordsman', x: 30 + (i % 4), y: 40 + Math.floor(i / 4),
    }));

    const { slots } = formationTargets(line, group, chart);
    expect(slots.size).toBe(12);

    const all = [...slots.values()];
    // Neljä erillistä riviä (y ≈ 30.5, 31.75, 33.0, 34.25), 3 yksikköä kussakin.
    const rows = new Map<number, Vec[]>();
    for (const v of all) {
      const key = Math.round(v.y * 4) / 4;
      const list = rows.get(key) ?? [];
      list.push(v);
      rows.set(key, list);
    }
    expect(rows.size).toBe(4);
    for (const r of rows.values()) expect(r).toHaveLength(3);

    // Kukaan ei mene toisen päälle.
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        expect(gap(all[i]!, all[j]!)).toBeGreaterThanOrEqual(0.78 - 1e-6);
      }
    }
  });
});

describe('esteet ja lentävät yksiköt', () => {
  it('maayksiköt väistävät veden, vuoren, metsän ja rakennuksen kasaantumatta, lentävä vaunu pysyy tarkasti viivalla', () => {
    const a = arena('true', (t) => {
      for (let y = 23; y <= 26; y++) {
        for (let x = 18; x <= 20; x++) t[idx(x, y)] = T.WATER;
        for (let x = 22; x <= 23; x++) t[idx(x, y)] = T.MOUNTAIN;
        for (let x = 25; x <= 26; x++) t[idx(x, y)] = T.FOREST;
      }
    });
    // Rakennus suoraan viivan kohdalla (parakit 2x2 ruuduissa 28..29, 24..25).
    a.raise('barracks', 28, 24, 0);

    const chart = planningMap(a.b);
    expect(chart[idx(28, 24)]).toBe(T.BUILDING);

    const walkers: Unit[] = Array.from({ length: 8 }, (_, i) => a.put(0, 'swordsman', 17.5 + i * 1.5, 18.5));
    const line = [p(17.5, 24.5), p(30.5, 24.5)];

    a.command({ unitIds: walkers.map((u) => u.id), kind: 'move', line });
    const groundSlots = walkers.map((u) => u.active!.points[u.active!.points.length - 1]!);

    // Jokainen maayksikkö siirtyy vapaaseen kuljettavaan ruutuun (ei vesi/vuori/metsä/rakennus) eikä yksikään kasaudu toisen päälle.
    for (const s of groundSlots) {
      const tile = chart[idx(Math.floor(s.x), Math.floor(s.y))]!;
      expect(openTo('walk', tile)).toBe(true);
      expect(tile).not.toBe(T.WATER);
      expect(tile).not.toBe(T.MOUNTAIN);
      expect(tile).not.toBe(T.FOREST);
      expect(tile).not.toBe(T.BUILDING);
    }
    for (let i = 0; i < groundSlots.length; i++) {
      for (let j = i + 1; j < groundSlots.length; j++) {
        expect(gap(groundSlots[i]!, groundSlots[j]!)).toBeGreaterThanOrEqual(0.78 - 1e-6);
      }
    }

    // Lentävä vaunu pysyy tarkalleen vedetyllä viivalla vaikka sen paikka on suoraan veden päällä.
    const wagons = [a.put(0, 'flyingWagon', 18.5, 19.5), a.put(0, 'flyingWagon', 20.5, 19.5)];
    const waterLine = [p(18.5, 24.5), p(20.5, 24.5)];
    a.command({ unitIds: wagons.map((u) => u.id), kind: 'move', line: waterLine });

    const w0 = wagons[0]!.active!.points[wagons[0]!.active!.points.length - 1]!;
    const w1 = wagons[1]!.active!.points[wagons[1]!.active!.points.length - 1]!;
    expect(chart[idx(Math.floor(w0.x), Math.floor(w0.y))]).toBe(T.WATER);
    expect(chart[idx(Math.floor(w1.x), Math.floor(w1.y))]).toBe(T.WATER);
    expect(w0.x).toBeCloseTo(18.5, 2);
    expect(w0.y).toBeCloseTo(24.5, 2);
    expect(w1.x).toBeCloseTo(20.5, 2);
    expect(w1.y).toBeCloseTo(24.5, 2);
  });
});

describe('hyökkäys-, fight- ja Shift-jonotettu muodostelma', () => {
  it('leveä hyökkäyslinja asettaa kunkin yksikön active.center-kohdan omaan paikkaansa ja molemmat reunat taistelevat', () => {
    const a = arena();
    // 5 miekkamiestä lähellä kuningasta (17.5, 15.5) -> kaikki saavat käskyn heti.
    const us = Array.from({ length: 5 }, (_, i) => a.put(0, 'swordsman', 15.5 + i * 1.5, 18.5));
    for (const u of us) u.stance = 'dontAttack'; // taistelevat vain koska hyökkäyslinja tuo heidät onsite-tilaan

    // 20 ruutua leveä hyökkäyslinja (puolivälistä reunaan 10 > ATTACK_AREA_RADIUS 6).
    const line = [p(12.5, 26.5), p(32.5, 26.5)];
    const leftFoe = a.put(1, 'worker', 12.5, 28.5);
    const rightFoe = a.put(1, 'worker', 32.5, 28.5);

    a.command({ unitIds: us.map((u) => u.id), kind: 'attack', line });

    // Jokaisen yksikön active.center on sen oma linjapaikka eikä viivan keskipiste.
    for (const u of us) {
      const slot = u.active!.points[u.active!.points.length - 1]!;
      expect(u.active!.kind).toBe('attack');
      expect(u.active!.center.x).toBeCloseTo(slot.x, 3);
      expect(u.active!.center.y).toBeCloseTo(slot.y, 3);
    }
    const centers = us.map((u) => u.active!.center.x).sort((x, y) => x - y);
    expect(centers[0]).toBeCloseTo(12.5, 2);
    expect(centers[centers.length - 1]).toBeCloseTo(32.5, 2);

    // Kummankin reunan yksikkö pääsee onsite-tilaan ja lyö oman reunansa vihollisen.
    const reachedOnsite = new Set<number>();
    a.until(() => {
      for (const u of us) if (u.active?.onsite) reachedOnsite.add(u.id);
      return leftFoe.dead && rightFoe.dead;
    });
    expect(reachedOnsite.has(us[0]!.id)).toBe(true);
    expect(reachedOnsite.has(us[us.length - 1]!.id)).toBe(true);
  });

  it('fight-linja kytkee fightin päälle, taistelee matkalla ja asettuu linjaan', () => {
    const a = arena();
    const us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 18.5 + i * 2, 16.5));
    for (const u of us) u.stance = 'dontAttack';
    const foe = a.put(1, 'worker', 20.5, 21.5);
    const line = [p(16.5, 25.5), p(24.5, 25.5)];

    a.command({ unitIds: us.map((u) => u.id), kind: 'move', fight: true, line });
    for (const u of us) expect(u.fight).toBe(true);

    const slots = us.map((u) => u.active!.points[u.active!.points.length - 1]!);
    a.until(() => foe.dead && us.every((u) => u.active === null));
    for (let i = 0; i < us.length; i++) {
      expect(gap(us[i]!, slots[i]!)).toBeLessThan(0.8);
    }
  });

  it('Shift-jonotettu Liiku -> Linja suuntaa takarivin edellisen välipisteen puolelle ja vastaa planFormation-esikatselua', () => {
    const a = arena();
    // Joukot lähtevät pohjoisesta (y = 14.5).
    const swords = [a.put(0, 'swordsman', 18.5, 14.5), a.put(0, 'swordsman', 20.5, 14.5), a.put(0, 'swordsman', 22.5, 14.5)];
    const archers = [a.put(0, 'archer', 18.5, 13.5), a.put(0, 'archer', 20.5, 13.5), a.put(0, 'archer', 22.5, 13.5)];
    const all = [...swords, ...archers];
    const ids = all.map((u) => u.id);

    // Ensin kävellään etelään (y = 32.5), sitten muodostelmaviivaan kohdalle y = 24.5.
    // Koska edellinen välipiste on viivan eteläpuolella, takarivi (jouset) tulee etelään (y > 24.5), EI pohjoiseen!
    const waypoint = p(20.5, 32.5);
    const line = [p(16.5, 24.5), p(24.5, 24.5)];

    const preview = planFormation(a.b, ids, line, waypoint);
    a.command({
      unitIds: ids, kind: 'move', points: [waypoint],
      then: [{ kind: 'move', points: [p(20.5, 24.5)], strength: 1, line }],
    });

    const queuedStep = swords[0]!.queue[0]!;
    expect(queuedStep.line).toBe(true);

    for (const s of swords) expect(queuedStep.slots.get(s.id)!.y).toBeCloseTo(24.5, 2);
    for (const r of archers) expect(queuedStep.slots.get(r.id)!.y).toBeCloseTo(24.5 + 1.25, 2);

    // planFormation-esikatselun pisteet vastaavat todellisia jonotettuja linjapaikkoja.
    const actualSlots = [...queuedStep.slots.values()];
    expect(preview).toHaveLength(actualSlots.length);
    const sortedPreview = sortVecs(preview);
    const sortedActual = sortVecs(actualSlots);
    for (let i = 0; i < sortedPreview.length; i++) {
      expect(gap(sortedPreview[i]!, sortedActual[i]!)).toBeLessThan(0.05);
    }

    // Välitön esikatselu (ilman edellistä välipistettä) vastaa suoran käskyn paikkoja.
    const directPreview = planFormation(a.b, ids, line);
    a.command({ unitIds: ids, kind: 'move', line });
    const directActual = all.map((u) => u.active!.points[u.active!.points.length - 1]!);
    const sdp = sortVecs(directPreview), sda = sortVecs(directActual);
    for (let i = 0; i < sdp.length; i++) expect(gap(sdp[i]!, sda[i]!)).toBeLessThan(0.05);
  });
});

describe('lähetin toimittama muodostelmakäsky', () => {
  it('kaukaiset joukot saavat linjakäskyn lähetiltä ja järjestyvät linjaan toimituksen jälkeen', () => {
    const a = arena();
    // Kaukana kuninkaasta (17.5, 15.5), reilusti yli COMMAND_RADIUS (11).
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const swords = [a.put(0, 'swordsman', 46.5, 18.5), a.put(0, 'swordsman', 49.5, 18.5), a.put(0, 'swordsman', 52.5, 18.5)];
    const archers = [a.put(0, 'archer', 48.0, 17.5), a.put(0, 'archer', 51.0, 17.5)];
    const all = [...swords, ...archers];
    const line = [p(45.5, 28.5), p(53.5, 28.5)];

    a.command({ unitIds: all.map((u) => u.id), kind: 'move', line });
    expect(couriers(a)).toHaveLength(1);
    for (const u of all) expect(u.active).toBeNull();

    // Odotetaan lähetin saapumista ja että joukot kävelevät linjapaikoilleen.
    a.until(() => all.every((u) => u.orderSeq > 0));
    a.until(() => all.every((u) => u.active === null));

    for (const s of swords) {
      expect(s.y).toBeGreaterThan(27.5);
      expect(s.y).toBeLessThan(29.5);
    }
    // Jousimiehet asettuvat takariviin kohti lähtöpuolta (y < 28.5).
    for (const r of archers) {
      expect(r.y).toBeLessThan(28.0);
      expect(r.y).toBeGreaterThan(26.2);
    }
    // Miekkamiehet ovat jakautuneet viivalle vasemmalta oikealle.
    expect(swords[0]!.x).toBeLessThan(swords[1]!.x - 2);
    expect(swords[1]!.x).toBeLessThan(swords[2]!.x - 2);
  });
});

describe('paikallinen esikatselu (localRules)', () => {
  it('localRules.planFormation palauttaa samat paikat GameView-näkymästä kuin simi', () => {
    const a = arena('true', (t) => {
      for (let y = 24; y <= 26; y++) for (let x = 22; x <= 24; x++) t[idx(x, y)] = T.WATER;
    });
    const us = [
      a.put(0, 'swordsman', 18.5, 16.5),
      a.put(0, 'swordsman', 20.5, 16.5),
      a.put(0, 'archer', 19.5, 15.5),
      a.put(0, 'flyingWagon', 21.5, 16.5),
    ];
    const ids = us.map((u) => u.id);
    const line = [p(18.5, 25.5), p(26.5, 25.5)];
    const from = p(22.5, 34.5);

    const view = a.view();
    const local = localRules(view);
    expect(local.planFormation(ids, line)).toEqual(planFormation(a.b, ids, line));
    expect(local.planFormation(ids, line, from)).toEqual(planFormation(a.b, ids, line, from));
    expect(local.planFormation(ids, [p(20, 20)])).toEqual([]);
    expect(localRules({ ...view, result: 'won' }).planFormation(ids, line)).toEqual([]);

    // Vastaa myös oikean ottelun seat.planFormation-kutsua.
    const match = createMatch({ seed: 'linja', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
    const g = match.seat(0), gv = g.view();
    const ownIds = gv.own.map((u) => u.id);
    const mLine = [p(gv.base.x + 2, gv.base.y + 4), p(gv.base.x + 10, gv.base.y + 4)];
    expect(localRules(gv).planFormation(ownIds, mLine)).toEqual(g.planFormation(ownIds, mLine));
  });
});

describe('laivojen ja lentävien linja', () => {
  /** Vasen puolisko maata, oikea puolisko merta (x >= 40). */
  const coast = (): Uint8Array => {
    const chart = openChart();
    for (let y = 0; y < MAP_SIZE; y++) for (let x = 40; x < MAP_SIZE; x++) chart[idx(x, y)] = T.WATER;
    return chart;
  };
  const isRow = (vs: readonly Vec[], y: number): void => { for (const v of vs) expect(v.y).toBeCloseTo(y, 1); };

  it('eri laivat muodostavat yhden linjan veteen ilman lajin mukaisia rivejä', () => {
    const chart = coast();
    const line = [p(44.5, 30.5), p(60.5, 30.5)];
    const kinds = ['battleship', 'fighterShip', 'transportShip', 'antiAirShip', 'fireShip'] as const;
    const group: FormationUnit[] = kinds.map((kind, i) => ({ id: i + 1, kind, x: 45 + i * 3, y: 40 }));
    const { slots, dest } = formationTargets(line, group, chart);
    const all = [...slots.values()];
    expect(all).toHaveLength(5);
    isRow(all, 30.5); // kaikki samalla viivalla: ei etu- eikä takalinjaa
    for (const v of all) expect(chart[idx(Math.floor(v.x), Math.floor(v.y))]).toBe(T.WATER);
    const xs = all.map((v) => v.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(3); // väli suurimman laivan mukaan
    expect(chart[idx(Math.floor(dest.x), Math.floor(dest.y))]).toBe(T.WATER);
  });

  it('lyhyelle viivalle mahtumattomat laivat menevät uuteen riviin taakse lähtöpaikan puolelle', () => {
    const chart = coast();
    const line = [p(48.5, 30.5), p(54.5, 30.5)];
    const group: FormationUnit[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, kind: 'fighterShip', x: 45 + i * 3, y: 45 }));
    const all = [...formationTargets(line, group, chart).slots.values()];
    const front = all.filter((v) => Math.abs(v.y - 30.5) < 0.1), back = all.filter((v) => v.y > 31);
    expect(front.length).toBeGreaterThan(1);
    expect(front.length + back.length).toBe(6);
    for (const v of back) expect(v.y).toBeGreaterThanOrEqual(30.5 + 1.8 - 1e-6);
  });

  it('eri lentävät muodostavat yhden linjan tarkasti viivalle', () => {
    const chart = openChart();
    const line = [p(20.5, 20.5), p(30.5, 20.5)];
    const kinds = ['bomber', 'fighter', 'airTransport', 'flyingWagon', 'fighter'] as const;
    const group: FormationUnit[] = kinds.map((kind, i) => ({ id: i + 1, kind, x: 22 + i * 2, y: 35 }));
    const all = [...formationTargets(line, group, chart).slots.values()];
    isRow(all, 20.5);
    expect(Math.min(...all.map((v) => v.x))).toBeCloseTo(20.5, 2);
    expect(Math.max(...all.map((v) => v.x))).toBeCloseTo(30.5, 2);
  });

  it('sekavalinnassa maa-, meri- ja ilmajoukot muodostavat kukin oman linjansa samalle viivalle', () => {
    const chart = coast();
    const line = [p(30.5, 30.5), p(50.5, 30.5)];
    const group: FormationUnit[] = [
      ...Array.from({ length: 3 }, (_, i) => ({ id: 1 + i, kind: 'swordsman' as const, x: 31 + i, y: 40 })),
      ...Array.from({ length: 3 }, (_, i) => ({ id: 10 + i, kind: 'archer' as const, x: 31 + i, y: 41 })),
      ...Array.from({ length: 3 }, (_, i) => ({ id: 20 + i, kind: 'fighter' as const, x: 35 + i, y: 41 })),
      ...Array.from({ length: 2 }, (_, i) => ({ id: 30 + i, kind: 'fighterShip' as const, x: 45 + i * 3, y: 41 })),
    ];
    const { slots } = formationTargets(line, group, chart);
    const at = (ids: number[]): Vec[] => ids.map((id) => slots.get(id)!);
    // Lentävät ovat etulinjassa viivalla, eivät maajoukkojen takana.
    isRow(at([20, 21, 22]), 30.5);
    // Laivat ovat yhdessä linjassa vedessä viivan kohdalla.
    const ships = at([30, 31]);
    isRow(ships, 30.5);
    for (const v of ships) expect(v.x).toBeGreaterThanOrEqual(40);
    // Maajoukot pitävät rivinsä maalla: miekkamiehet edessä, jousimiehet takana.
    const swords = at([1, 2, 3]), archers = at([10, 11, 12]);
    for (const v of [...swords, ...archers]) expect(v.x).toBeLessThan(40);
    expect(Math.max(...swords.map((v) => v.y))).toBeLessThan(Math.min(...archers.map((v) => v.y)));
  });

});
