// Uusien joukkojen yhteispeli: säännöt, jotka syntyvät vasta kahden erikoisjoukon kohdatessa (UUDET_JOUKOT.md).
import { describe, expect, it } from 'vitest';
import { GRIFFIN, PARRY, POWDER_CART } from '../src/sim/data';
import { pack, unpack } from '../src/net/codec';
import { createDevHandle } from '../src/sim/dev';
import { revealOf } from '../src/sim/game';
import { diveReady } from '../src/sim/griffins';
import { castNow, release } from '../src/sim/magic';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { settleIn } from '../src/sim/pigeons';
import { detonate } from '../src/sim/powder';
import { stunned } from '../src/sim/shield';
import { TPS, type CommandSpec, type RevealView, type UnitKind } from '../src/sim/types';
import { armorFactor, layerOf } from '../src/sim/units';
import { castWeather } from '../src/sim/weather';
import type { Unit } from '../src/sim/world';
import { DUEL, arena, type Arena } from './arena';

const field = (): Arena => arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false });
const quiet = (a: Arena, owner: 0 | 1, kind: UnitKind, x: number, y: number): Unit => { const u = a.put(owner, kind, x, y); u.stance = 'dontAttack'; return u; };
/** Käsky suoraan joukolle, vaikka se on kaukana kuninkaasta. */
const tell = (a: Arena, u: Unit, spec: Partial<CommandSpec>): void => {
  const full = { unitIds: [u.id], kind: 'none', points: [], ...spec } as CommandSpec;
  receiveOrder(a.w, u, makeOrder(a.w, u.master, full, [u], a.w.ground[u.team].slice()));
};

describe('kilpimies ja griippi', () => {
  it('torjuttu syöksy ei vahingoita, pudottaa griipin maahan tainnutuksen ajaksi, ja syöksy on kulunut', () => {
    const a = field(), shield = quiet(a, 0, 'shieldBearer', 45.5, 45.5), g = a.put(1, 'griffinRider', 48.5, 45.5), hp = shield.hp;
    expect(diveReady(a.w, g)).toBe(true);
    a.until(() => stunned(a.w, g), 200);
    expect(a.w.hits).toContainEqual(expect.objectContaining({ kind: 'melee', blocked: true, dive: true }));
    expect(shield.hp).toBe(hp);
    expect(g.diveAt).toBe(a.w.tick + GRIFFIN.diveSeconds * TPS);
    const until = g.stunUntil, at = { x: g.x, y: g.y };
    expect(until - a.w.tick).toBe(PARRY.stun * TPS);
    a.run(1);
    for (; a.w.tick < until - 1; a.run(1)) {
      expect(g.landed).toBe(true);
      expect(layerOf(g)).toBe('ground');
      expect({ x: g.x, y: g.y }).toEqual(at);
    }
    expect(shield.hp).toBe(hp);
    expect(diveReady(a.w, g)).toBe(false);
    // Tainnutuksen jälkeen griippi nousee itse ilmaan ja jatkaa tavallisin iskuin, kunnes uusi syöksy on ladattu.
    a.until(() => !g.landed, 2 * TPS);
    expect(diveReady(a.w, g)).toBe(false);
  });

  it('maahan pudonneeseen griippiin osuu lähitaistelija', () => {
    const a = field();
    quiet(a, 0, 'shieldBearer', 45.5, 45.5);
    const sword = a.put(0, 'swordsman', 45.5, 46.6), g = a.put(1, 'griffinRider', 48.5, 45.5);
    a.until(() => g.landed, 200);
    const hp = g.hp;
    a.run(2 * TPS);
    expect(sword.dead).toBe(false);
    expect(g.hp).toBeLessThan(hp);
  });
});

describe('kilpimies ja ruutikärry', () => {
  it('kilpimuuri ei torju räjähdystä eikä suojaa siltä, eikä torjunta kulu', () => {
    const a = field(), shield = quiet(a, 0, 'shieldBearer', 45.5, 45.5), behind = quiet(a, 0, 'giant', 45.0, 45.5), cart = quiet(a, 1, 'powderCart', 46.3, 45.5);
    shield.shieldWall = true;
    shield.hp = behind.hp = 1e6;
    expect(detonate(a.w, cart)).toBe(true);
    const full = (u: Unit): number => POWDER_CART.damage * armorFactor(a.w.players[0].power[u.kind].armor);
    expect(1e6 - shield.hp).toBeCloseTo(full(shield), 5);
    expect(1e6 - behind.hp).toBeCloseTo(full(behind), 5);
    expect(shield.parryAt).toBe(0);
    expect(a.w.hits.some((h) => h.blocked)).toBe(false);
  });
});

describe('totuusnäkymä', () => {
  it('devmode ja ottelun loppu näyttävät vihollisen miinat, ansat, kyyhkyt, ruumiit ja loitsut, tavallinen näkymä ei', () => {
    const a = field(), home = a.raise('fortress', 70, 70, 1), birds = [0, 1].map(() => { const p = a.put(1, 'pigeon', 71.5, 71.5); settleIn(p, home); return p; });
    const cart = quiet(a, 1, 'powderCart', 60.5, 60.5), dead = quiet(a, 1, 'swordsman', 62.5, 60.5), g = quiet(a, 1, 'griffinRider', 64.5, 60.5);
    tell(a, cart, { trap: true }); tell(a, g, { land: true });
    a.w.seaMines.push({ id: 900, owner: 1, team: 1, x: 50.5, y: 60.5 }, { id: 901, owner: 0, team: 0, x: 52.5, y: 60.5 }, { id: 902, owner: 1, team: 1, x: 54.5, y: 60.5, gone: true });
    a.b.chart.seaMines.set(77, { id: 77, x: 30.5, y: 60.5 }); // väärennetty merkintä
    castWeather(a.w, quiet(a, 1, 'sorcerer', 66.5, 66.5), 'fog', { x: 60.5, y: 66.5 });
    dead.hp = 0; dead.dead = true;
    a.until(() => g.landed, 100);

    const plain = a.view(0), before = JSON.stringify([plain.enemies, plain.fakeTrees, [...plain.chart.seaMines.keys()], plain.seaMines, plain.corpses, plain.spellAreas]);
    expect(before).toBe(JSON.stringify([[], undefined, [77], [{ id: 901, x: 52.5, y: 60.5, own: true }], [], []]));

    const dev = createDevHandle(a.s, { dirty: () => {}, over: () => false, setOver: () => {} }), v = dev.truth(a.view(0), 0);
    expect([...v.chart.seaMines.keys()]).toEqual([900]);
    expect(v.seaMines).toHaveLength(1);
    expect(v.enemies.find((e) => e.id === cart.id)).toMatchObject({ kind: 'powderCart', x: cart.x });
    expect(v.fakeTrees ?? []).toEqual([]);
    const perched = v.enemies.filter((e) => e.kind === 'pigeon');
    expect(perched.map((e) => e.id)).toEqual(birds.map((p) => p.id));
    expect(perched[0].x).not.toBe(perched[1].x); // eivät ole päällekkäin
    expect([v.corpses!.length, v.spellAreas!.map((s) => s.kind)]).toEqual([1, ['fog']]);

    const r = unpack(pack(revealOf(a.s, 0))) as RevealView;
    expect(r.seaMines!.map((m) => [m.id, m.team])).toEqual([[900, 1], [901, 0]]);
    expect(r.units.filter((u) => u.kind === 'pigeon')).toHaveLength(2);
    expect(r.units).toContainEqual(expect.objectContaining({ kind: 'powderCart', team: 1 }));
    expect(r.units.find((u) => u.kind === 'griffinRider')!.landed).toBe(true);
    expect([r.corpses!.length, r.spellAreas!.length]).toEqual([1, 1]);

    const after = a.view(0); // totuuden katsominen ei muuta pelaajan omaa tietoa
    expect(JSON.stringify([after.enemies, after.fakeTrees, [...after.chart.seaMines.keys()], after.seaMines, after.corpses, after.spellAreas])).toBe(before);
  });

  it('kuljetuksen kyydissä olevat eivät tule näkyviin kyyhkyjen mukana', () => {
    const a = field(), sword = quiet(a, 1, 'swordsman', 60.5, 60.5), plane = quiet(a, 1, 'airTransport', 60.5, 60.5);
    sword.aboard = plane.id; plane.cargo.push(sword.id);
    expect(revealOf(a.s, 0).units.some((u) => u.kind === 'swordsman')).toBe(false);
  });
});

describe('hallinta ja asetukset', () => {
  it('hallittu ruutikärry palaa omistajansa ansaksi, vaikka isäntä vaihtoi asetuksia', () => {
    const a = field(), mage = quiet(a, 0, 'sorcerer', 22.5, 18.5), cart = quiet(a, 1, 'powderCart', 26.5, 18.5);
    tell(a, cart, { trap: true, trapAll: true });
    a.run(2);
    expect(cart.fakeTree).not.toBe(0);
    mage.mana = 100;
    castNow(a.w, mage, cart, 'mindControl');
    expect(cart).toMatchObject({ master: 0, trap: false, fakeTree: 0 });
    tell(a, cart, { trap: true, trapAll: false });
    a.run(2);
    expect(cart).toMatchObject({ trap: true, trapAll: false });
    tell(a, cart, { trap: false });
    release(a.w, cart);
    expect(cart).toMatchObject({ master: 1, team: 1, trap: true, trapAll: true, stance: 'dontAttack' });
    a.run(2);
    expect(cart.fakeTree).not.toBe(0);
    expect(a.view(0).fakeTrees).toHaveLength(1); // ja näyttää entiselle isännälle taas pelkältä puulta
    expect(a.view(0).enemies.some((e) => e.id === cart.id)).toBe(false);
  });

  it('hallittu kilpimies ja griippi palaavat omistajansa asetuksiin', () => {
    const a = field(), mage = quiet(a, 0, 'sorcerer', 45.5, 45.5), shield = quiet(a, 1, 'shieldBearer', 48.5, 45.5), g = quiet(a, 1, 'griffinRider', 48.5, 47.5);
    tell(a, shield, { shieldWall: true });
    tell(a, g, { land: true });
    a.until(() => g.landed, 100);
    for (const [u, spec] of [[shield, { shieldWall: false }], [g, { land: false }]] as const) {
      mage.mana = 100;
      castNow(a.w, mage, u, 'mindControl');
      expect(u.master).toBe(0);
      tell(a, u, spec);
    }
    a.until(() => !g.landed && !shield.shieldWall, 100);
    release(a.w, shield); release(a.w, g);
    expect(shield.shieldWall).toBe(true);
    a.until(() => g.landed, 100); // omistaja käski levätä maassa, ja käsky on yhä voimassa
  });
});

describe('devmoden tallennus', () => {
  it('uusien joukkojen tila palautuu, ja peli jatkuu täsmälleen samoin', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL }), dev = createDevHandle(a.s, { dirty: () => {}, over: () => false, setOver: () => {} });
    const home = a.raise('fortress', 18, 18), bird = a.put(0, 'pigeon', 19.5, 19.5);
    settleIn(bird, home);
    const far = quiet(a, 0, 'swordsman', 60.5, 20.5), cart = quiet(a, 0, 'powderCart', 50.5, 30.5), wall = quiet(a, 0, 'shieldBearer', 50.5, 33.5), prey = quiet(a, 1, 'griffinRider', 30.5, 30.5);
    const dead = quiet(a, 1, 'swordsman', 40.5, 30.5), mage = quiet(a, 0, 'sorcerer', 34.5, 30.5);
    tell(a, cart, { trap: true }); tell(a, wall, { shieldWall: true });
    castNow(a.w, mage, prey, 'mindControl');
    castWeather(a.w, mage, 'fog', { x: 40.5, y: 34.5 });
    a.w.seaMines.push({ id: 900, owner: 1, team: 1, x: 70.5, y: 60.5 });
    wall.stunUntil = a.w.tick + 30;
    dead.hp = 0; dead.dead = true;
    a.command({ unitIds: [far.id], points: [{ x: 60.5, y: 40.5 }], pigeon: true });
    a.run(2);
    const print = (): string => JSON.stringify([0, 1].map((id) => { const { chart: _c, terrain: _t, ...v } = a.view(id as 0 | 1) as unknown as Record<string, unknown>; return v; }));
    expect(prey.thrall).not.toBeNull();
    expect([a.w.corpses.length, a.w.spellAreas.length]).toEqual([1, 1]);
    const save = dev.save([]), then = print();
    a.run(30 * TPS);
    const later = print();
    expect(later).not.toBe(then);
    for (let i = 0; i < 2; i++) {
      save.restore();
      expect(print()).toBe(then);
      a.run(30 * TPS);
      expect(print()).toBe(later);
    }
  });
});
