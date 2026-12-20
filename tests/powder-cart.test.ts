// Ruutikärry (UUDET_JOUKOT.md, luku 2): räjähdys, muurit, ketju, märkä ruuti ja ansa.
import { describe, expect, it } from 'vitest';
import { ViewDecoder, ViewEncoder } from '../src/net/codec';
import { parseClientMessage } from '../src/net/protocol';
import { redated } from '../src/sim/deceit';
import { POWDER_CART } from '../src/sim/data';
import { castNow } from '../src/sim/magic';
import type { BuildingKind, UnitKind, Vec } from '../src/sim/types';
import { STATS, armorFactor } from '../src/sim/units';
import { buildSpectatorView } from '../src/sim/view';
import { blast, noticeable } from '../src/sim/weapons';
import type { Unit } from '../src/sim/world';
import { DUEL, arena, gap, type Arena } from './arena';

/** Säävelhon sumu, joka kestää, kunnes testi poistaa sen. */
const fogAt = (a: Arena, x: number, y: number, r: number): void => { a.w.spellAreas.push({ id: 1, kind: 'fog', x, y, r, tiles: [], laid: [], born: a.w.tick, until: Infinity }); };

const field = (): Arena => arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false });
const radio = (a: Arena): void => { a.raise('futuristicTech', 4, 4); a.raise('futuristicTech', 88, 88, 1); a.run(1); };
/** Elävä maalitaulu, joka ei liiku eikä lyö. */
const dummy = (a: Arena, kind: UnitKind, x: number, y: number, owner: 0 | 1 = 1): Unit => {
  const u = a.put(owner, kind, x, y);
  u.stance = 'dontAttack'; u.rooted = true; u.hp = 1e6;
  return u;
};
const cart = (a: Arena, x: number, y: number, owner: 0 | 1 = 0): Unit => {
  const u = a.put(owner, 'powderCart', x, y);
  u.stance = 'dontAttack';
  return u;
};
/** Naamioitunut kärry paikallaan. */
const trapped = (a: Arena, x: number, y: number, owner: 0 | 1 = 0): Unit => {
  const u = cart(a, x, y, owner);
  u.trap = true; u.trapSeq = a.w.nextSeq++;
  a.run(2);
  expect(u.fakeTree).toBeGreaterThan(0);
  return u;
};
const lost = (u: Unit): number => 1e6 - u.hp;

describe('räjähdys', () => {
  it('kärry ajaa kohteen luo, räjähtää kerran ja satuttaa myös omia', () => {
    const a = field(); radio(a);
    const c = cart(a, 30.5, 40.5), foe = dummy(a, 'swordsman', 40.5, 40.5), own = dummy(a, 'swordsman', 40, 41, 0), far = dummy(a, 'swordsman', 40.5, 43.5);
    a.command({ unitIds: [c.id], kind: 'attack', points: [{ x: 40.5, y: 40.5 }], targetId: foe.id });
    a.until(() => c.dead, 600);
    expect(lost(foe)).toBeCloseTo(POWDER_CART.damage * armorFactor(a.foe.power.swordsman.armor), 5);
    expect(lost(own)).toBeGreaterThan(150);
    expect(lost(far)).toBe(0);
    const hp = foe.hp;
    a.run(60);
    expect(foe.hp).toBe(hp);
    expect(a.w.byId.has(c.id)).toBe(false);
  });

  it('yksi kärry rikkoo ehjän muurin ja portin, mutta ei tavallista rakennusta kolminkertaisesti', () => {
    for (const kind of ['wall', 'gate'] as BuildingKind[]) {
      const a = field(); radio(a);
      const b = a.raise(kind, 40, 40, 1), c = cart(a, 34.5, 40.5);
      a.command({ unitIds: [c.id], kind: 'attack', points: [{ x: 40.5, y: 40.5 }], targetId: b.id });
      a.until(() => c.dead, 600);
      a.run(1);
      expect(a.w.buildings.includes(b), kind).toBe(false);
    }
    const a = field(); radio(a);
    const tower = a.raise('archerTower', 40, 40, 1), farm = a.raise('farm', 40, 46, 1);
    const hit = (b: typeof tower, y: number): number => {
      const before = b.hp, c = cart(a, 39.2, y);
      a.command({ unitIds: [c.id], kind: 'attack', points: [{ x: b.x + 0.5, y }], targetId: b.id });
      c.hp = 1e6;
      a.until(() => c.dead, 400);
      return before - b.hp;
    };
    expect(hit(tower, 40.5) / hit(farm, 46.5)).toBeCloseTo(POWDER_CART.walls, 5);
  });

  it('ammuttu kärry ei räjähdä', () => {
    const a = field();
    const c = cart(a, 40.5, 40.5), by = dummy(a, 'worker', 40.5, 41, 0), archer = a.put(1, 'archer', 44.5, 40.5);
    c.hp = 1;
    a.until(() => c.dead, 400);
    expect(archer.dead).toBe(false);
    expect(lost(by)).toBe(0);
  });

  it('räjähdys sytyttää vieressä olevat kärryt ketjuna, jokaisen kerran', () => {
    const a = field();
    const gap = POWDER_CART.radius - 0.1, end = 40.5 + 3 * gap; // ketju ylettyy juuri seuraavaan, mutta ei viimeisen ohi
    const row = [0, 1, 2, 3].map((i) => cart(a, 40.5 + i * gap, 40.5)), off = cart(a, end + gap + 0.2, 40.5), foe = dummy(a, 'swordsman', end + 0.8, 40.5);
    const stone = STATS.catapult.weapon!;
    blast(a.w, 1, { x: 39.5, y: 40.5 }, stone.splash, stone, 1, 0);
    expect(row.every((c) => c.dead)).toBe(true);
    expect(off.dead).toBe(false);
    expect(a.w.hits.filter((h) => h.kind === 'fireball')).toHaveLength(4);
    expect(lost(foe)).toBeCloseTo(POWDER_CART.damage * armorFactor(a.foe.power.swordsman.armor), 5); // vain viimeinen yltää
    // Jätin isku ja ilmatorjunta eivät sytytä ruutia.
    const b = field(), alone = cart(b, 40.5, 40.5);
    blast(b.w, 1, vecOf(alone), 1.5, STATS.giant.weapon!, 1, 0);
    expect(alone.dead).toBe(false);
  });

  it('tulipallo sytyttää kärryn', () => {
    const a = field(); radio(a);
    const c = cart(a, 40.5, 40.5), mage = a.put(1, 'sorcerer', 45.5, 40.5);
    mage.mana = 100;
    a.command({ unitIds: [mage.id], kind: 'cast', spell: 'fireball', points: [{ x: 41.2, y: 40.5 }] }, 1);
    a.until(() => c.dead, 400);
    expect(a.w.hits.filter((h) => h.kind === 'fireball')).toHaveLength(2);
  });

  it('märkä ruuti ei räjähdä käskystä, ketjuna eikä ansana, vaan odottaa kuivumista', () => {
    const a = field(); radio(a);
    const b = a.raise('wall', 40, 40, 1), c = cart(a, 36.5, 40.5), t = trapped(a, 40.5, 50.5), foe = dummy(a, 'swordsman', 41.2, 50.5);
    fogAt(a, 40.5, 45.5, 8);
    a.command({ unitIds: [c.id], kind: 'attack', points: [{ x: 40.5, y: 40.5 }], targetId: b.id });
    a.run(300);
    expect([c.dead, t.dead]).toEqual([false, false]);
    expect(b.hp).toBe(b.maxHp);
    blast(a.w, 1, vecOf(t), 1, STATS.catapult.weapon!, 1, 0);
    expect(t.dead).toBe(false);
    a.w.spellAreas = [];
    a.run(2);
    expect([c.dead, t.dead]).toEqual([true, true]);
    expect(lost(foe)).toBeGreaterThan(100);
  });
});
const vecOf = (u: Vec): Vec => ({ x: u.x, y: u.y });

describe('ansa', () => {
  it('naamioitunut kärry räjähtää, kun vihollinen tulee viereen', () => {
    const a = field(); radio(a);
    const c = trapped(a, 40.5, 40.5), foe = a.put(1, 'swordsman', 46.5, 40.5);
    foe.stance = 'dontAttack'; foe.hp = 1e6;
    a.command({ unitIds: [foe.id], kind: 'move', points: [{ x: 34.5, y: 40.5 }] }, 1);
    let close = 99;
    a.until(() => { if (!c.dead) close = gap(foe, c); return c.dead; }, 400);
    expect(close).toBeLessThan(POWDER_CART.reach + 0.2);
    expect(lost(foe)).toBeGreaterThan(100);
  });

  it('viestinviejät ja tiedustelijat laukaisevat ansan vain pelaajan luvalla', () => {
    for (const kind of ['scout', 'messenger'] as UnitKind[]) {
      const a = field(); radio(a);
      const c = trapped(a, 40.5, 40.5);
      dummy(a, kind, 41, 40.5);
      a.run(40);
      expect(c.dead, kind).toBe(false);
      a.command({ unitIds: [c.id], kind: 'none', trapAll: true });
      a.run(2);
      expect(c.dead, kind).toBe(true);
    }
  });

  it('omat, liittolaiset ja näkymättömät eivät laukaise ansaa', () => {
    const a = field();
    const c = trapped(a, 40.5, 40.5);
    dummy(a, 'swordsman', 41, 40.5, 0);
    dummy(a, 'swordsman', 40, 40.5).cloakUntil = 1e9;
    a.run(40);
    expect(c.dead).toBe(false);
  });

  it('vihollisen joukot ja tornit eivät valitse valepuuta kohteeksi', () => {
    const a = field();
    const c = trapped(a, 40.5, 40.5);
    const archer = a.put(1, 'archer', 44.5, 40.5), cat = a.put(1, 'catapult', 40.5, 46.5);
    a.raise('archerTower', 44, 44, 1);
    a.run(200);
    expect(c.hp).toBe(STATS.powderCart.hp);
    expect([archer.target, cat.target]).toEqual([0, 0]);
    expect(noticeable(a.w, c)).toBe(false);
  });

  it('pelaaja voi käskeä ampumaan valepuuta, ja se hajoaa räjähtämättä', () => {
    const a = field(); radio(a);
    const c = trapped(a, 40.5, 40.5), by = dummy(a, 'worker', 40.5, 41, 0), archer = a.put(1, 'archer', 47.5, 40.5);
    a.run(2);
    const [fakeTree] = a.view(1).fakeTrees!;
    a.command({ unitIds: [archer.id], kind: 'attack', points: [{ x: fakeTree!.x, y: fakeTree!.y }], targetId: fakeTree!.id }, 1);
    a.until(() => c.dead, 1200);
    expect(lost(by)).toBe(0);
    expect(archer.dead).toBe(false);
  });

  it('kaukainen joukko saa valepuun tunnuksen viestinviejän mukana, eikä kadonnut puu kerro mitään', () => {
    const a = field(); radio(a);
    const c = trapped(a, 40.5, 40.5), archer = a.put(1, 'archer', 47.5, 40.5);
    a.run(2);
    const id = a.view(1).fakeTrees![0]!.id;
    a.command({ unitIds: [c.id], kind: 'move', points: [{ x: 20.5, y: 40.5 }] });
    a.run(40);
    a.command({ unitIds: [archer.id], kind: 'attack', points: [{ x: 40.5, y: 40.5 }], targetId: id }, 1);
    expect(archer.active?.targetId).toBe(0);
    expect(archer.active?.fakeTree).toBe(true);
  });

  it('vihollisen näkymä ja verkkoviesti eivät kerro, että valepuu on kärry', () => {
    const a = field(); radio(a);
    const c = trapped(a, 40.5, 40.5);
    dummy(a, 'swordsman', 43.5, 40.5);
    const scout = a.put(1, 'scout', 44.5, 40.5);
    a.run(12);
    const v = a.view(1);
    expect(v.fakeTrees).toEqual([{ id: c.fakeTree, x: c.x, y: c.y }]);
    expect(Object.keys(v.fakeTrees![0]!).sort()).toEqual(['id', 'x', 'y']);
    expect(v.enemies.some((e) => e.id === c.id || e.kind === 'powderCart')).toBe(false);
    expect(scout.sketch!.marks.has(c.id)).toBe(false);
    const { fakeTrees: _trees, ...rest } = v;
    const text = JSON.stringify(rest, (_k, o) => (o instanceof Map ? [...o] : o));
    expect(text).not.toContain('powderCart');
    const got = new ViewDecoder().decode(new ViewEncoder().encode(v));
    expect(got.fakeTrees).toEqual(v.fakeTrees);
    expect(got.enemies.some((e) => e.kind === 'powderCart')).toBe(false);
    // Omistaja näkee oman ansansa.
    expect(a.own(c)).toMatchObject({ kind: 'powderCart', trap: true, fakeTree: true });
    expect(a.view(0).fakeTrees).toBeUndefined();
    // Puun tunnus ei kerro omistajaa: se ei ole yksikön numero.
    expect(c.fakeTree).toBeGreaterThan(1e9 - 1);
  });

  it('uusi liikekäsky poistaa naamion, mutta saman käskyn mukana annettu ansa tulee voimaan perillä', () => {
    const a = field(); radio(a);
    const c = trapped(a, 30.5, 40.5);
    a.command({ unitIds: [c.id], kind: 'move', points: [{ x: 34.5, y: 40.5 }] });
    a.run(2);
    expect([c.trap, c.fakeTree]).toEqual([false, 0]);
    a.until(() => !c.active, 400);
    a.run(5);
    expect(c.fakeTree).toBe(0);
    a.command({ unitIds: [c.id], kind: 'move', points: [{ x: 38.5, y: 40.5 }], trap: true });
    a.run(2);
    expect([c.trap, c.fakeTree]).toEqual([true, 0]);
    a.until(() => c.fakeTree !== 0, 400);
    expect(gap(c, { x: 38.5, y: 40.5 })).toBeLessThan(1);
  });

  it('ansan kytkeminen pysäyttää seuraavan ja partioivan kärryn, ja naamio tulee heti', () => {
    for (const how of ['follow', 'patrol'] as const) {
      const a = field(); radio(a);
      const c = cart(a, 40.5, 40.5), lead = dummy(a, 'swordsman', 43.5, 40.5, 0);
      dummy(a, 'archer', 46.5, 40.5);
      a.command(how === 'follow' ? { unitIds: [c.id], kind: 'follow', points: [{ x: 43.5, y: 40.5 }], targetId: lead.id } : { unitIds: [c.id], kind: 'move', patrol: true, points: [{ x: 42.5, y: 40.5 }] });
      a.run(10);
      expect(a.view(1).enemies.some((e) => e.kind === 'powderCart')).toBe(true);
      a.command({ unitIds: [c.id], kind: 'none', trap: true });
      a.run(3);
      expect([c.trap, c.fakeTree !== 0, c.followId, c.queue.length]).toEqual([true, true, 0, 0]);
      expect(a.view(1).enemies.some((e) => e.kind === 'powderCart')).toBe(false);
      expect(a.view(1).fakeTrees).toHaveLength(1);
      const at = { x: c.x, y: c.y };
      a.run(100);
      expect(gap(c, at)).toBeLessThan(0.01);
    }
  });

  it('katsojan koko kartta kertoo naamiosta, vihollisen oma näkymä ei', () => {
    const a = field();
    const c = trapped(a, 40.5, 40.5);
    dummy(a, 'swordsman', 43.5, 40.5);
    a.run(2);
    const seen = buildSpectatorView(a.w, 1, 'omniscient', undefined, 1);
    expect(seen.enemies.find((e) => e.id === c.id)).toMatchObject({ kind: 'powderCart', fakeTree: true });
    expect(a.view(1).enemies.some((e) => e.fakeTree)).toBe(false);
  });

  it('kaukainen kärry saa ansa-asetuksen vasta viestinviejältä', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false });
    const c = cart(a, 45.5, 15.5);
    a.put(0, 'messenger', 18.5, 15.5);
    a.b.ghosts.get(c.id)!.live = false;
    a.run(1);
    a.command({ unitIds: [c.id], kind: 'none', trap: true });
    a.run(3);
    expect(c.trap).toBe(false);
    expect(a.own(c)).toMatchObject({ awaiting: true });
    expect(a.own(c)!.trap).toBeUndefined();
    a.until(() => c.trap, 1500);
    expect(a.own(c)!.trap).toBeUndefined(); // kuittaus on vielä matkalla
    a.until(() => a.own(c)!.trap === true, 1500);
    expect(a.own(c)).toMatchObject({ awaiting: false, fakeTree: true });
  });

  it('omistaja ei huomaa ansansa kaappausta valepuusta, eikä kaappaajan kytkemää ansaa', () => {
    const a = field(); radio(a);
    const c = trapped(a, 45.5, 45.5), other = cart(a, 55.5, 45.5), wizard = a.put(1, 'sorcerer', 50.5, 48.5);
    wizard.stance = 'dontAttack';
    a.run(5);
    for (const u of [c, other]) castNow(a.w, wizard, u, 'mindControl');
    a.run(2);
    expect([c.thrall !== null, c.fakeTree, other.thrall !== null]).toEqual([true, 0, true]);
    expect(a.own(c)).toMatchObject({ trap: true, fakeTree: true });
    a.command({ unitIds: [other.id], kind: 'none', trap: true }, 1);
    a.run(5);
    expect(other.fakeTree).not.toBe(0);
    expect([a.own(other)!.trap, a.own(other)!.fakeTree]).toEqual([undefined, undefined]);
  });

  it('asetukset kulkevat protokollassa, väärä arvo hylätään ja väärennetty käsky on niitä uudempi', () => {
    const msg = (extra: object): string => JSON.stringify({ t: 'cmd', spec: { unitIds: [1], kind: 'none', points: [], ...extra } });
    expect(parseClientMessage(msg({ trap: true, trapAll: false }))).toEqual({ t: 'cmd', spec: { unitIds: [1], kind: 'none', points: [], trap: true, trapAll: false } });
    expect(parseClientMessage(msg({ trap: 1 }))).toBeNull();
    expect(parseClientMessage(msg({ trapAll: 'true' }))).toBeNull();
    const a = field(), c = trapped(a, 40.5, 40.5);
    expect(redated({ seq: 1, by: 0, kind: 'none', append: false, steps: [], trap: false, chart: c.nav, from: vecOf(c) }, c).seq).toBeGreaterThan(c.trapSeq);
  });
});
