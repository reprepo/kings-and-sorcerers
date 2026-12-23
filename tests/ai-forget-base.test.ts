// Kartalta pyyhitty vihollistukikohta unohtuu tekoälyltä (docs/VAIHE6.md, Pyyhitty tukikohta). Väärennös tehdään oikealla
// simulaatiolla: tekoälyn tiedustelija otetaan hallintaan vihollisen tukikohdassa, sen piirroksesta pyyhitään tukikohta, ja se palaa kotiin.
import { describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { SKILLS } from '../src/ai/levels';
import { createMind, foeBase, foeKing, foeLost, foeSite, knowsFoe, look, type Mind } from '../src/ai/mind';
import { Dice } from '../src/ai/rng';
import { createScouting, newsAge, runScouting } from '../src/ai/scouting';
import { createWar, runWar, type War } from '../src/ai/war';
import { drawDisc } from '../src/sim/chart';
import { forgeSketch, openSketch } from '../src/sim/deceit';
import { createMatch } from '../src/sim/game';
import { release } from '../src/sim/magic';
import { openImage, takeImage } from '../src/sim/image';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { T, TPS, idx, type CommandSpec, type Game, type MapEdit, type MapKind, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { DUEL, arena, gap, type Arena, type Seats } from './arena';

const FOE = DUEL[1]!.base;
/** Kaksi saarta vastakkaisissa kulmissa ja kaksi muissa kulmissa. */
const islands = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if ((x > 40 && x < 55) || (y > 40 && y < 55)) t[idx(x, y)] = T.WATER; };

interface Field { a: Arena; m: Mind; orders: CommandSpec[]; look(seconds?: number): void }
function field(mapKind: MapKind, more: Seats = [], ffa = false): Field {
  const a = arena('blank', mapKind === 'archipelago' ? islands : undefined, undefined, { seats: [...DUEL, ...more], mapKind, seasons: false, dayNight: false }), orders: CommandSpec[] = [];
  if (ffa) (a.w as { colored: boolean }).colored = true;
  a.raise('barracks', 86, 80, 1); a.raise('farm', 80, 86, 1); a.raise('archerTower', 74, 78, 1);
  const game = { seed: 'unohdus', view: () => ({ ...a.view(0), ...(ffa ? { ffa: true } : {}) }), remembered: () => a.b.sighted, command: (o: CommandSpec) => { orders.push(o); }, train: () => 'ok', canTrain: () => 'ok', missingFor: () => null, canPlace: () => 'ok' } as unknown as Game;
  const m = createMind(game, SKILLS.hard, new Dice('unohdus'));
  return { a, m, orders, look: (seconds = 1) => { a.run(Math.round(seconds * TPS)); look(m); } };
}
const goHome = (f: Field, s: Unit): void => { s.x = f.a.me.king.x + 2; s.y = f.a.me.king.y + 2; f.look(2); };
/** Tiedustelija käy vihollisen tukikohdassa. */
const visit = (f: Field, at: Vec = { x: 76.5, y: 76.5 }, kind: 'scout' | 'minicommander' = 'scout'): Unit => {
  const s = f.a.put(0, kind, at.x, at.y);
  for (const [dx, dy] of [[7, 0], [2, 8], [0, 0]]) { f.look(0.5); s.x = at.x + dx!; s.y = at.y + dy!; s.post = { x: s.x, y: s.y }; }
  f.look(0.5);
  return s;
};
/** (a) Tiedustelija tuo aidon piirroksen. */
const byScout = (f: Field): void => { goHome(f, visit(f)); };
/** (b) Minikomentaja joukkoineen näkee tukikohdan itse ja lähtee. */
const byEyes = (f: Field): void => { const u = visit(f, undefined, 'minicommander'); u.x = 20.5; u.y = 15.5; u.post = { x: u.x, y: u.y }; f.look(2); };
/** Muut aloituspaikat nähdään tyhjiksi, joten ne karsiutuvat arvauksista. Saaristossa samalla löytyvät muut saaret. */
const CORNERS: Vec[] = [{ x: 79.5, y: 17.5 }, { x: 17.5, y: 79.5 }];
const seeOthers = (f: Field): void => {
  const { chart } = f.a.b;
  for (const p of CORNERS) drawDisc(chart, f.a.w.ground[0]!, p.x, p.y, 14, f.a.w.tick);
  f.a.b.chartVersion++; f.look();
};
/** Vihollisen velho ottaa tiedustelijan hallintaan. */
function capture(a: Arena, s: Unit): Unit {
  const m = a.put(1, 'sorcerer', s.x + 4, s.y);
  m.mana = 100;
  receiveOrder(a.w, m, makeOrder(a.w, 1, { unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: s.id, points: [{ x: s.x, y: s.y }] }, [m], a.w.ground[1]!.slice()));
  a.run(2);
  expect(s.thrall).not.toBeNull();
  return m;
}
/** Tiedustelija otetaan hallintaan tukikohdassa, tukikohta pyyhitään sen piirroksesta, ja se palaa kotiin. */
function wipe(f: Field, terrain: boolean, at: Vec = FOE, s: Unit = visit(f)): void {
  const { a } = f;
  s.x = 58.5; s.y = 58.5; // kaapataan kotimatkalla: hallittu ei näe hallitsijan tukikohtaa, joten sen vieressä merkinnät katoaisivat jo itsestään
  const m = capture(a, s);
  const sketch = openSketch(a.w, 1, s.id)!, near = (p: Vec): boolean => gap(p, at) < 25;
  const edits: MapEdit[] = [...sketch.marks.values()].filter(near).map((k) => ({ type: 'removeMark', id: k.id }));
  for (const b of sketch.buildings.values()) if (near(b)) edits.push({ type: 'removeBuilding', id: b.id });
  if (terrain) for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if (near({ x: x + 0.5, y: y + 0.5 }) && sketch.terrain[idx(x, y)] !== T.UNKNOWN) edits.push({ type: 'terrain', tile: idx(x, y), value: T.UNKNOWN });
  expect(edits.length).toBeGreaterThan(0);
  expect(forgeSketch(a.w, 1, s.id, edits)).toBe('ok');
  s.x = a.me.king.x + 2; s.y = a.me.king.y + 2; m.x = 88.5; m.y = 88.5;
  release(a.w, s);
  a.until(() => a.w.forgeries[0]!.delivered === true, 60 * TPS);
  s.dead = true; s.hp = 0; // se ei enää piirrä mitään
  f.look(1);
}
const isFoe = (p: Vec): boolean => gap(p, FOE) < 20;

const LEARN = { scoutilla: [byScout], 'omin silmin': [byEyes], molemmilla: [byScout, byEyes] } as const;
const cases = (['classic', 'archipelago'] as const).flatMap((kind) => (Object.keys(LEARN) as (keyof typeof LEARN)[]).flatMap((how) => [false, true].map((terrain) => ({
  kind, how, terrain, name: `${kind === 'classic' ? 'Manner' : 'Saaristo'}, löydetty ${how}, ${terrain ? 'myös maasto pyyhitään' : 'vain merkinnät pyyhitään'}`,
}))));

describe('kartalta pyyhitty vihollistukikohta', () => {
  it.each(cases)('$name: tukikohta unohtuu, ja kaikki aloituspaikat ovat taas arvauksia', ({ kind, how, terrain }) => {
    const f = field(kind);
    seeOthers(f);
    for (const learn of LEARN[how]) { learn(f); f.look(2); }
    expect(f.m.foeBuildings.size).toBe(4);
    expect(isFoe(foeBase(f.m))).toBe(true);
    wipe(f, terrain);
    expect(f.m.foeBuildings.size).toBe(0);
    expect(foeKing(f.m)).toBeNull();
    expect(f.m.foeHomes.length).toBeGreaterThan(1);
    expect(isFoe(foeBase(f.m))).toBe(false); // siellä käytiin viimeksi, joten se ei ole ensimmäinen arvaus
    expect(newsAge(f.m)).toBe(Infinity);
    expect(foeLost(f.m)).toBe(false);        // mitään ei ole nähty tuhottuna
  });

  it.each(['scoutilla', 'omin silmin', 'molemmilla'] as const)('löydetty %s: tukikohdan vieressä kaapattu tiedustelija palaa ilman merkintöjä, vaikka mitään ei pyyhitä käsin', (how) => {
    const f = field('classic'), { a } = f;
    seeOthers(f);
    for (const learn of LEARN[how]) { learn(f); f.look(2); }
    expect(f.m.foeBuildings.size).toBe(4);
    const s = visit(f), m = capture(a, s);
    for (const [dx, dy] of [[7, 0], [2, 8], [0, 0]]) { s.x = 76.5 + dx!; s.y = 76.5 + dy!; a.run(TPS); } // hallittu ei näe isäntänsä rakennuksia
    expect(openSketch(a.w, 1, s.id)!.buildings.size).toBe(0);
    m.x = 88.5; m.y = 88.5; s.x = a.me.king.x + 2; s.y = a.me.king.y + 2;
    release(a.w, s);
    f.look(3);
    expect(f.m.foeBuildings.size).toBe(0);
    expect(f.m.foeHomes.length).toBeGreaterThan(1);
    expect(isFoe(foeBase(f.m))).toBe(false);
    expect(foeLost(f.m)).toBe(false);
  });

  it('omat joukot näkivät koko tukikohdan ja kaapattu tiedustelija piirsi siitä vain osan: osan pyyhkiminen riittää', () => {
    const f = field('classic');
    seeOthers(f); byEyes(f);
    expect(f.m.foeBuildings.size).toBe(4);
    const s = f.a.put(0, 'scout', 68.5, 74.5);
    f.look(1);
    const drawn = s.sketch!.buildings.size;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(4);
    wipe(f, false, FOE, s);
    expect(f.m.foeBuildings.size).toBe(0);
    expect(f.m.foeHomes.length).toBeGreaterThan(1);
    expect(isFoe(foeBase(f.m))).toBe(false);
  });

  it('oma muisti ei näy pelaajan näkymässä, eikä aito tiedustelija muuta sitä', () => {
    const f = field('classic');
    seeOthers(f); byEyes(f);
    const before = [...f.a.b.sighted.keys()];
    expect(before.length).toBe(4);
    goHome(f, visit(f, { x: 50.5, y: 50.5 })); // ei käynyt tukikohdassa: alue on sen piirroksessa tuntematon
    expect([...f.a.b.sighted.keys()]).toEqual(before);
    expect(f.m.foeBuildings.size).toBe(4);
    const seat = createMatch({ seed: 'muisti', players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] }).seat(0);
    expect(seat.remembered!().has(1)).toBe(false);
    expect(Object.keys(seat.view()).filter((k) => /sighted|remembered/.test(k))).toEqual([]);
    expect(f.a.b.chart.buildings.size).toBe(0); // ihmisen kartalle ei tule mitään uutta
  });

  it('ilman väärennöstä tukikohta ei unohdu: tiedustelija näkee siitä vain osan, tai yksi rakennus on oikeasti tuhoutunut', () => {
    for (const learn of [byScout, byEyes]) {
      const f = field('classic');
      seeOthers(f); learn(f);
      goHome(f, visit(f, { x: 66.5, y: 72.5 }));
      expect(f.m.foeBuildings.size).toBe(4);
      const farm = f.a.w.buildings.find((b) => b.owner === 1 && b.kind === 'farm')!;
      f.a.w.buildings = f.a.w.buildings.filter((b) => b !== farm);
      goHome(f, visit(f));
      f.look(2);
      expect([...f.m.foeBuildings.values()].map((b) => b.kind).sort()).toEqual(['archerTower', 'barracks', 'main']);
      expect([f.m.forgotAt, isFoe(foeBase(f.m))]).toEqual([-1, true]);
    }
  });

  it.each([false, true])('muut aloituspaikat nähtiin vasta tukikohdan jälkeen (maasto pyyhitään: %s): pyyhitty paikka on silti arvauksista viimeinen', (terrain) => {
    const f = field('classic');
    byScout(f); f.look(30); seeOthers(f);
    wipe(f, terrain);
    expect(f.m.foeHomes.length).toBe(3);
    expect(f.m.foeHomes.findIndex(isFoe)).toBe(2);
    expect(isFoe(foeBase(f.m))).toBe(false);
  });

  it.each([false, true])('viimeinen näkemätön arvaus osoittautuu tyhjäksi vasta pyyhkimisen jälkeen (maasto pyyhitään: %s): pyyhittyyn paikkaan palataan vasta kauemmin sitten nähdyn jälkeen', (terrain) => {
    const f = field('classic'), { chart } = f.a.b, [early, late] = CORNERS;
    const empty = (p: Vec): void => { drawDisc(chart, f.a.w.ground[0]!, p.x, p.y, 14, f.a.w.tick); f.a.b.chartVersion++; f.look(1); f.look(1); };
    byScout(f); f.look(30); empty(early!); f.look(30);
    wipe(f, terrain);
    expect(f.m.foeHomes.length).toBe(1); // vain näkemätön paikka
    expect(gap(f.m.foeHomes[0]!, late!)).toBeLessThan(6);
    f.look(30); empty(late!);
    expect(f.m.foeHomes.map((p) => (isFoe(p) ? 'pyyhitty' : gap(p, early!) < 6 ? 'aiemmin' : 'juuri'))).toEqual(['aiemmin', 'pyyhitty', 'juuri']);
  });

  it('FFA: kahden viimeisen pelaajan ottelussa pyyhittyä tukikohtaa ei luulla raunioiksi', () => {
    const f = field('classic', [], true);
    seeOthers(f); byScout(f);
    expect(f.m.homeOwners.size).toBe(1);
    wipe(f, false);
    expect([f.m.ruins.size, f.m.homeOwners.size]).toEqual([0, 0]);
    expect(isFoe(foeBase(f.m))).toBe(false);
  });

  it('FFA: toisen vihollisen tukikohta jää muistiin, ja kun sekin on tuhottu, pyyhittyyn ei palata vanhan tiedon varassa', () => {
    const other = { x: 80.5, y: 15.5 }, f = field('classic', [{ team: 2, base: other }], true);
    byScout(f);
    goHome(f, visit(f, { x: 76.5, y: 19.5 }));
    seeOthers(f);
    wipe(f, false);
    expect([...f.m.foeBuildings.values()].map((b) => b.owner)).toEqual([2]);
    expect(gap(foeBase(f.m), other)).toBeLessThan(5);
    for (const b of f.a.w.buildings) if (b.owner === 2) b.hp = 0;
    const u = f.a.put(0, 'minicommander', 76.5, 19.5);
    f.look(1);
    u.x = 20.5; u.y = 15.5; u.post = { x: u.x, y: u.y }; f.look(2);
    expect(f.m.foeBuildings.size).toBe(0);
    expect(f.m.foeHomes.length === 1 && isFoe(f.m.foeHomes[0]!)).toBe(false);
  });

  it('uusi oikea havainto palauttaa tiedon', () => {
    const f = field('classic');
    seeOthers(f); byScout(f); wipe(f, true);
    f.look(30);
    byScout(f);
    expect(f.m.foeBuildings.size).toBe(4);
    expect(isFoe(foeBase(f.m))).toBe(true);
    expect(f.m.foeHomes.length).toBe(1);
    expect(f.m.forgotAt).toBe(-1);
  });

  it('aito tiedustelija, joka ei nähnyt tukikohtaa, ei aiheuta unohtamista', () => {
    for (const learn of [byScout, byEyes]) {
      const f = field('classic');
      seeOthers(f); learn(f);
      goHome(f, visit(f, { x: 50.5, y: 50.5 }));
      expect(f.m.foeBuildings.size).toBe(4);
      expect(isFoe(foeBase(f.m))).toBe(true);
    }
  });

  it('tukikohtaa etsitään tiedustelemalla arvaus kerrallaan, kunnes se löytyy', () => {
    const f = field('classic');
    seeOthers(f); byScout(f); wipe(f, false);
    const sc = createScouting(f.m), went: Vec[] = [];
    for (let i = 0; i < 8 && f.m.foeBuildings.size === 0; i++) {
      const s = f.a.put(0, 'scout', f.a.me.king.x + 2, f.a.me.king.y + 2);
      f.look(1);
      const goal = foeBase(f.m);
      runScouting(f.m, sc);
      expect(sc.tours.at(-1)?.goal).toBe('base');
      went.push(goal);
      for (const [dx, dy] of [[-6, -6], [6, -6], [6, 6], [-6, 6]]) { s.x = goal.x + dx!; s.y = goal.y + dy!; f.a.run(2); }
      goHome(f, s);
      s.dead = true; s.hp = 0; sc.tours.length = 0;
      f.look(1);
    }
    expect(f.m.foeBuildings.size).toBeGreaterThan(0);
    expect(went.filter(isFoe).length).toBe(1);
    expect(isFoe(went.at(-1)!)).toBe(true);
  });

  it('kuvasta jatkettu tekoäly etsii samassa järjestyksessä kuin alkuperäinen', () => {
    const f = field('classic');
    seeOthers(f); byScout(f); wipe(f, false);
    const KEYS = ['foes', 'foeBuildings', 'guesses', 'homeSpots', 'foeHomes', 'foeHomesChecked', 'forgotAt', 'blindSince', 'wiped', 'homesFrom', 'foeGone', 'clearedBuildings', 'landAt', 'foeSeenAt'] as const;
    const stateOf = (m: Mind): Record<string, unknown> => Object.fromEntries(KEYS.map((k) => [k, m[k]]));
    const copy: Record<string, unknown> = {};
    openImage(takeImage([stateOf(f.m)]), [copy]);
    const twin = createMind(f.m.game, SKILLS.hard, new Dice('toinen'));
    Object.assign(twin, copy);
    for (const p of [...f.m.foeHomes]) {
      drawDisc(f.a.b.chart, f.a.w.ground[0]!, p.x, p.y, 9, f.a.w.tick); // osa ympäristöstä: arvaus on tutkittu mutta ei karsittu
      f.a.b.chartVersion++; f.look(1); look(twin);
      expect(stateOf(twin)).toEqual(stateOf(f.m));
      expect(foeBase(twin)).toEqual(foeBase(f.m));
    }
  });

  it('Saaristo: pyyhitty vihollinen löytyy muulta saarelta, ja kun sekin tukikohta tuhotaan, etsintä jatkuu', () => {
    const f = field('archipelago');
    seeOthers(f); byScout(f); wipe(f, false);
    f.a.w.buildings = f.a.w.buildings.filter((b) => b.owner === 0); f.a.foe.king.x = 79.5; f.a.foe.king.y = 14.5;
    f.look(2);
    for (const p of f.m.guesses) drawDisc(f.a.b.chart, f.a.w.ground[0]!, p.x, p.y, 14, f.a.w.tick); // aloituspaikat ovat tyhjiä
    f.a.b.chartVersion++; f.look(1); f.look(1);
    expect([foeLost(f.m), knowsFoe(f.m)]).toEqual([true, false]); // vihollinen on jossain muualla: sitä etsitään koko kartalta
    const main = f.a.raise('main', 78, 16, 1);
    f.a.put(0, 'minicommander', 76.5, 19.5); f.look(2);
    expect([f.m.foeBuildings.size, f.m.forgotAt]).toEqual([1, -1]); // löytyi: tavalliset säännöt palaavat
    f.a.w.buildings = f.a.w.buildings.filter((b) => b !== main);
    f.look(2);
    expect(f.m.foeBuildings.size).toBe(0);
    expect(foeSite(f.m)).toBeNull(); // kuningas näkyy yhä, mutta tukikohtaa ei tiedetä
    expect(f.m.foeHomes.length).toBeGreaterThan(0);
    expect(f.m.guesses).toContain(foeBase(f.m));
  });

  it('kun jokaisen arvauksen vieressä on liittolaisen rakennus, arvauksia jää silti', () => {
    const f = field('classic', [{ team: 0, base: { x: 15.5, y: 80.5 } }]);
    f.look(); byScout(f); wipe(f, false);
    const v = f.m.game.view();
    (f.m as { game: Game }).game = { ...f.m.game, view: () => ({ ...v, tick: f.a.w.tick, allyBuildings: f.m.guesses.map((p, i) => ({ id: 900 + i, kind: 'farm', x: p.x - 1, y: p.y - 1, size: 2, hp: 1, maxHp: 1, progress: 1, faction: 'noble' })) }) };
    f.m.foeBuildings.set(999, { id: 999, kind: 'main', x: FOE.x - 1.5, y: FOE.y - 1.5, size: 3, tick: 0, hp: 1, ready: true, sketch: true, charted: 0 });
    f.look();
    expect(f.m.foeBuildings.size).toBe(0);
    expect(f.m.foeHomes.length).toBeGreaterThan(0);
  });

  it('jos tukikohtaa ei löydy mistään arvauksesta, vihollisen uskotaan siirtyneen, ja sitä etsitään koko kartalta', () => {
    const f = field('classic');
    seeOthers(f); byScout(f); wipe(f, false);
    f.a.w.buildings = f.a.w.buildings.filter((b) => b.owner === 0); f.a.foe.king.x = 48.5; f.a.foe.king.y = 90.5;
    f.look(5);
    for (const p of f.m.homeSpots) drawDisc(f.a.b.chart, f.a.w.ground[0]!, p.x, p.y, 14, f.a.w.tick);
    f.a.b.chartVersion++; f.look(1); f.look(1);
    expect([f.m.foeHomes.length, foeLost(f.m)]).toEqual([1, true]);
  });
});

describe('tieto ja arvaus tukikohdasta', () => {
  const THIRD: Seats = [{ team: 2, base: { x: 80.5, y: 15.5 } }];
  const maps = [['Manner', 'classic', false], ['Saaristo', 'archipelago', false], ['Manner FFA', 'classic', true], ['Saaristo FFA', 'archipelago', true]] as const;

  it.each(maps)('%s: tukikohta on tiedossa vasta löydettynä, ja pyyhittynä se on taas tuntematon', (_name, kind, ffa) => {
    const f = field(kind, ffa ? THIRD : [], ffa);
    expect([foeSite(f.m), knowsFoe(f.m), f.m.blindSince]).toEqual([null, false, 0]);
    expect(f.m.foeHomes).toContain(foeBase(f.m)); // arvaus on silti olemassa: sieltä etsitään
    byScout(f); f.look(1);
    expect(isFoe(foeSite(f.m)!)).toBe(true);
    expect([knowsFoe(f.m), f.m.blindSince]).toEqual([true, -1]);
    wipe(f, false);
    expect([foeSite(f.m), knowsFoe(f.m)]).toEqual([null, false]);
    expect(f.m.blindSince).toBe(f.m.forgotAt);
  });

  it.each(maps)('%s: tukikohdasta nähtiin vain torni. Kun se pyyhitään, tukikohta unohtuu yhtä lailla', (_name, kind, ffa) => {
    const f = field(kind, ffa ? THIRD : [], ffa);
    seeOthers(f);
    const spot = { x: 66.5, y: 78.5 }, first = f.a.put(0, 'scout', spot.x, spot.y);
    f.look(1);
    expect([...first.sketch!.buildings.values()].map((b) => b.kind)).toEqual(['archerTower']);
    goHome(f, first);
    expect([f.m.foeBuildings.size, knowsFoe(f.m)]).toEqual([1, true]);
    const second = f.a.put(0, 'scout', spot.x, spot.y);
    f.look(1);
    wipe(f, false, FOE, second);
    expect([f.m.foeBuildings.size, knowsFoe(f.m)]).toEqual([0, false]);
    expect(f.m.forgotAt).toBeGreaterThan(0);
    expect(isFoe(foeBase(f.m))).toBe(false);
  });

  it.each(['classic', 'archipelago'] as const)('%s: oikean ottelun alussa botti ei kerro devmodelle tukikohtaa vaan paikat, joista sitä etsitään', (mapKind) => {
    const match = createMatch({ seed: 'alku', mapKind, mapSize: mapKind === 'classic' ? undefined : 166, players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] });
    const ai = createAi({ seed: 'alku', level: 'hard' }), seat = match.seat(1);
    for (let i = 0; i < 30 * TPS; i++) { ai.step(seat); match.step(); }
    const t = ai.think()!;
    expect(t.foeBase).toBeNull();
    expect(t.guesses.length).toBeGreaterThan(0);
  });
});

describe('hyökkäys pyyhkimisen jälkeen', () => {
  const army = (f: Field, scouts: number): void => {
    f.a.me.gold = f.a.me.wood = 5000;
    for (let i = 0; i < 110; i++) f.a.put(0, 'swordsman', 18.5 + (i % 10), 20.5 + Math.floor(i / 10));
    f.a.put(0, 'minicommander', 19.5, 19.5);
    for (let i = 0; i < scouts; i++) f.a.put(0, 'scout', 13.5, 20.5 + i);
  };
  /** Kello eteenpäin ilman, että simulaatio ajaa minuutteja. */
  const clock = (f: Field, minutes: number): void => { f.a.w.tick += minutes * 60 * TPS; f.look(1); };
  const launched = (f: Field, w: War): CommandSpec[] => { f.orders.length = 0; runWar(f.m, w, 0); return f.orders.filter((o) => o.kind === 'attack'); };

  it('ennen uutta tiedustelua ei hyökätä, vaikka armeija on täysi, mutta odotus on rajallinen', () => {
    const f = field('classic');
    f.a.w.tick = 20 * 60 * TPS;
    seeOthers(f); byScout(f); army(f, 1); f.look(1);
    const w = createWar(f.m);
    wipe(f, false);
    launched(f, w);
    expect([w.phase, w.launches]).toEqual(['home', 0]);
    clock(f, 6);
    for (let i = 0; i < 5 && w.launches === 0; i++) { launched(f, w); f.look(1); }
    expect(w.launches).toBe(1);
    expect(isFoe(w.path.at(-1)!)).toBe(false);
  });

  it.each([['classic', 0], ['classic', 1], ['archipelago', 1]] as const)('%s, tiedustelijoita %i: löytämätöntä tukikohtaa ei lähdetä hyökkäämään ennen kuin sitä on ehditty etsiä', (kind, scouts) => {
    const f = field(kind);
    f.a.w.tick = 8 * 60 * TPS; // ensimmäinen hyökkäys saisi lähteä viimeistään 7,5 minuutin kohdalla
    army(f, scouts); f.look(1);
    const w = createWar(f.m), crossed: Vec[] = [];
    w.sea = kind === 'classic' ? undefined : { parted: (_m, a, b) => gap(a, b) > 40, cross: (_m, _w, _t, goal) => { crossed.push(goal); return 'wait'; }, strand: () => false, hunt: () => false };
    for (let i = 0; i < 5; i++) { launched(f, w); f.look(1); }
    expect([w.launches, crossed.length]).toEqual([0, 0]);
    clock(f, 5); // scoutit eivät löytäneet mitään: armeija lähtee itse etsimään, jotta ottelu ratkeaa
    for (let i = 0; i < 5 && w.launches + crossed.length === 0; i++) { launched(f, w); f.look(1); }
    expect(w.launches + crossed.length).toBe(1);
  });

  it.each([['arvausta', false], ['tiedettyä tukikohtaa', true]] as const)('kotona on uhka, ja armeija on melkein perillä kohti %s: vain tiedetty tukikohta pitää sen matkalla', (_name, known) => {
    const f = field('classic');
    f.a.w.tick = 20 * 60 * TPS;
    if (known) byScout(f);
    army(f, 0); f.look(1);
    const w = createWar(f.m);
    clock(f, known ? 0 : 13);
    for (let i = 0; i < 5 && w.phase === 'home'; i++) { launched(f, w); f.look(1); }
    expect([w.phase, foeSite(f.m) !== null]).toEqual(['march', known]);
    const goal = foeBase(f.m), at = { x: f.m.home.x + (goal.x - f.m.home.x) * 0.75, y: f.m.home.y + (goal.y - f.m.home.y) * 0.75 };
    let i = 0;
    for (const u of f.a.w.units) if (w.force.has(u.id) || (u.owner === 0 && u.kind === 'minicommander')) { u.x = at.x + (i % 8) * 0.6 - 2; u.y = at.y + Math.floor(i++ / 8) * 0.6 - 2; }
    f.look(1);
    expect(foeSite(f.m) !== null).toBe(known); // matkalla ei nähty mitään uutta
    expect(f.m.soldiers.filter((u) => w.force.has(u.id) && u.live).length).toBeGreaterThan(20); // armeijaan on yhteys, joten se saa käskyn
    runWar(f.m, w, 100);
    expect(w.phase).toBe(known ? 'march' : 'back');
  });

  it('löydettyyn tukikohtaan hyökätään heti', () => {
    const f = field('classic');
    f.a.w.tick = 8 * 60 * TPS;
    byScout(f); army(f, 0); f.look(1);
    const w = createWar(f.m);
    for (let i = 0; i < 5 && w.launches === 0; i++) { launched(f, w); f.look(1); }
    expect(w.launches).toBe(1);
    expect(isFoe(w.path.at(-1)!)).toBe(true);
  });

  it('FFA: matkalla oleva hyökkäys kääntyy, kun juuri sen kohde pyyhitään, vaikka toinen vihollinen tunnetaan yhä', () => {
    const near: Vec = { x: 80.5, y: 15.5 };
    for (const what of ['kohde', 'toinen'] as const) {
      const f = field('classic', [{ team: 2, base: near }], true);
      f.a.raise('barracks', 74, 16, 2); f.a.raise('farm', 80, 21, 2);
      f.a.w.tick = 20 * 60 * TPS;
      byScout(f); goHome(f, visit(f, { x: 76.5, y: 19.5 })); army(f, 0); f.look(1);
      const w = createWar(f.m);
      for (let i = 0; i < 5 && w.phase === 'home'; i++) { launched(f, w); f.look(1); }
      expect(w.phase).toBe('march');
      expect(gap(w.path.at(-1)!, near)).toBeLessThan(16);
      if (what === 'kohde') wipe(f, false, near, visit(f, { x: 76.5, y: 19.5 })); else wipe(f, false);
      expect([...f.m.foeBuildings.values()].map((b) => b.owner).filter((o, i, all) => all.indexOf(o) === i)).toEqual([what === 'kohde' ? 1 : 2]);
      f.look(1); // toisen vihollisen näkeminen ei saa peittää katoamista
      runWar(f.m, w, 0);
      if (what === 'kohde') expect(w.phase).not.toBe('march'); else expect(w.phase).toBe('march');
    }
  });
  it('matkalla oleva hyökkäys kääntyy kotiin, kun sen kohde pyyhitään kartalta', () => {
    const f = field('classic');
    f.a.w.tick = 20 * 60 * TPS;
    seeOthers(f); byScout(f); army(f, 1); f.look(1);
    const w = createWar(f.m);
    for (let i = 0; i < 5 && w.phase === 'home'; i++) { launched(f, w); f.look(1); }
    expect(w.phase).toBe('march');
    expect(isFoe(w.path.at(-1)!)).toBe(true);
    wipe(f, false);
    runWar(f.m, w, 0);
    expect(w.phase).not.toBe('march');
    for (let i = 0; i < 5; i++) { launched(f, w); f.look(1); }
    expect([w.phase, w.launches]).toEqual(['home', 1]); // eikä uutta lähde ennen tiedustelua
  });
});
