// Huijaaminen (docs/VAIHE3.md): loitsut, hallinta, näkymättömyys ja väärentäminen, ja ennen kaikkea se, ettei uhri saa tietää.
// Pelaaja 0 on uhri ja pelaaja 1 huijari, ellei testi sano muuta.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { pack, unpack } from '../src/net/codec';
import { createMatch, revealOf } from '../src/sim/game';
import { openImage, takeImage } from '../src/sim/image';
import type { Scenario } from '../src/sim/scenario';
import type { MatchSetup } from '../src/sim/types';
import { editionOf, forgeLetter, forgeSketch, forgeryLies, openLetter, openSketch } from '../src/sim/deceit';
import { refresh } from '../src/sim/belief';
import { train } from '../src/sim/buildings';
import { release } from '../src/sim/magic';
import { DECOY_MAX, FIREBALL, FORGE, MANA, SPELLS } from '../src/sim/data';
import { T, TPS, idx, type Chart, type GameView, type Letter, type MapEdit, type PlayerId, type RevealView, type SpellKind, type UnitKind, type Vec } from '../src/sim/types';
import { emptyChart } from '../src/sim/chart';
import { tilesOf } from '../src/sim/places';
import { drawSketch } from '../src/sim/scouts';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { STATS } from '../src/sim/units';
import { blast } from '../src/sim/weapons';
import { addUnit, type Unit } from '../src/sim/world';
import { DUEL, FOUR, arena, gap, river, type Arena } from './arena';

// createMatch ei anna maailmaa ulos, joten se otetaan talteen.
const made = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('../src/sim/scenario', async (original) => {
  const real = await original<typeof import('../src/sim/scenario')>();
  return { ...real, createScenario: (setup: MatchSetup) => (made.last = real.createScenario(setup)) };
});

const duel = (chart: 'true' | 'blank' = 'true', shape?: (t: Uint8Array) => void): Arena => arena(chart, shape, undefined, { seats: DUEL });
const mage = (a: Arena, x: number, y: number, mana = 100, by: PlayerId = 1): Unit => { const u = a.put(by, 'sorcerer', x, y); u.mana = mana; return u; };
const cast = (a: Arena, u: Unit, spell: SpellKind, t: { id: number }): void => a.command({ unitIds: [u.id], kind: 'cast', spell, targetId: t.id }, u.owner);
/** Sama loitsu suoraan sorcererille, vaikka hän on kaukana kuninkaastaan. */
const zap = (a: Arena, u: Unit, spell: SpellKind, t: Unit): void =>
  receiveOrder(a.w, u, makeOrder(a.w, u.owner, { unitIds: [u.id], kind: 'cast', spell, targetId: t.id, points: [{ x: t.x, y: t.y }] }, [u], a.w.ground[u.team].slice()));
const letGo = (a: Arena, u: Unit): void => { const by = u.master; release(a.w, u); refresh(a.w, a.w.players[by].belief!); };
/** Ottaa yksikön hallintaan vierestä. */
function control(a: Arena, u: Unit, at: Vec = { x: u.x + 4, y: u.y }): Unit {
  const m = mage(a, at.x, at.y, 100, u.owner === 0 ? 1 : 0);
  a.run(1);
  zap(a, m, 'mindControl', u);
  a.run(1);
  expect(u.thrall).not.toBeNull();
  return m;
}
/** Loki ilman tavallisia hälytyksiä, joita kentälle suoraan pantu huijari aiheuttaa. */
const said = (a: Arena, id: PlayerId = 0): string[] => a.texts(id).filter((t) => !t.includes('näkyy vihollisia'));
const thrallOf = (a: Arena, u: Unit) => a.view(u.master).own.find((o) => o.id === u.id);
const mark = (kind: UnitKind, x: number, y: number): MapEdit => ({ type: 'addMark', kind, x, y });
const sketchOf = (a: Arena, u: Unit): Chart => openSketch(a.w, u.master, u.id)!;
const move = (x: number, y: number): Letter => ({ kind: 'move', at: { x, y } });
const GRACE = FORGE.graceSeconds * TPS;

describe('mana ja mana fountain', () => {
  it('palautuu hitaasti, oman valmiin lähteen lähellä nopeasti, eikä ylitä sataa', () => {
    const a = duel(), far = mage(a, 50.5, 60.5, 10), near = mage(a, 70.5, 60.5, 10), foreign = mage(a, 35.5, 10.5, 10);
    a.raise('manaFountain', 64, 60, 1);
    a.raise('manaFountain', 34, 5, 0);
    expect(a.put(1, 'sorcerer', 90.5, 60.5).mana).toBe(MANA.start);
    a.run(10 * TPS);
    expect(far.mana).toBeCloseTo(15, 5);
    expect(near.mana).toBeCloseTo(40, 5);
    expect(foreign.mana).toBeCloseTo(15, 5);
    a.run(60 * TPS);
    expect(near.mana).toBe(100);
    expect(a.own(near)!.mana).toBe(100);
    expect(a.own(a.foe.king)!.mana).toBeNull();
  });

  it('kaukaisen manasta tiedetään vain viimeksi tiedetty', () => {
    const a = duel('blank'), u = mage(a, 60.5, 80.5, 20);
    u.mana = 90;
    a.run(20);
    expect([a.own(u)!.live, a.own(u)!.mana]).toEqual([false, MANA.start]); // put antoi tiedon ennen manan asettamista
  });
});

describe('loitsu käskynä', () => {
  it('sorcerer kävelee kantamalle ja loitsii, ja mana kuluu', () => {
    const a = duel(), t = a.put(0, 'swordsman', 50.5, 50.5), m = mage(a, 61.5, 50.5, 90);
    t.stance = 'dontAttack';
    a.put(1, 'archer', 54.5, 56.5).stance = 'dontAttack';
    a.w.players[1].belief!.chart.marks.set(t.id, { id: t.id, kind: t.kind, x: 50.5, y: 50.5, tick: 0 });
    Object.assign(a.foe.king, { x: 66.5, y: 50.5 }); a.foe.king.post = { x: 66.5, y: 50.5 };
    a.run(1);
    cast(a, m, 'mindControl', t);
    expect(a.own(m)!.state).toBe('moving');
    a.until(() => t.thrall !== null, 400);
    expect(gap(m, t)).toBeLessThanOrEqual(SPELLS.mindControl.range);
    expect(gap(m, t)).toBeGreaterThan(SPELLS.mindControl.range - 0.3);
    expect(SPELLS.mindControl.range).toBeCloseTo(8.7, 5);
    expect(m.mana).toBeLessThan(90 - 75 + 3);
    expect(t.thrall!.until - a.w.tick).toBe(25 * TPS);
    a.run(1);
    expect([m.current, m.active]).toEqual([null, null]);
  });

  it('scout ja lähetti maksavat vähemmän ja pysyvät hallinnassa pidempään', () => {
    const a = duel(), s = a.put(0, 'scout', 50.5, 50.5);
    const m = control(a, s);
    expect(m.mana).toBeCloseTo(75, 0);
    expect(s.thrall!.until - a.w.tick).toBe(60 * TPS);
  });

  it('loitsut tulevat jonosta järjestyksessä, vähintään sekunnin välein', () => {
    const a = duel(), m = mage(a, 70.5, 80.5), us = [0, 1, 2].map((i) => a.put(1, 'archer', 72.5, 78.5 + i));
    for (const u of us) u.hp = 5;
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'heal', targetId: us[0].id, then: us.slice(1).map((u) => ({ kind: 'cast' as const, points: [], spell: 'heal' as const, targetId: u.id })) }, 1);
    expect(a.own(m)!.queue.map((q) => q.kind)).toEqual(['cast', 'cast']);
    const at: number[] = [];
    a.run(4 * TPS, () => { us.forEach((u, i) => { if (u.hp > 30) at[i] ??= a.w.tick; }); });
    expect(at).toHaveLength(3);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(TPS);
    expect(at[2] - at[1]).toBeGreaterThanOrEqual(TPS);
    expect(m.mana).toBeCloseTo(100 - 90 + 2, 0);
  });

  it('kaukainen sorcerer saa käskyn viestinviejältä', () => {
    const a = duel('blank'), m = mage(a, 50.5, 80.5), u = a.put(1, 'archer', 52.5, 80.5);
    a.put(1, 'messenger', a.w.players[1].king.x, a.w.players[1].king.y);
    cast(a, m, 'cloak', u);
    expect(m.current).toBeNull();
    expect(a.own(m)!.awaiting).toBe(true);
    a.until(() => u.cloakUntil > 0, 1200);
    expect(a.own(u)!.hidden).toBeNull(); // tieto ei ole vielä palannut
  });

  it('näkymättömyyden loppuaika kulkee omistajan näkymässä, myös verkon yli, mutta ei viholliselle', () => {
    const a = duel(), m = mage(a, 70.5, 80.5), u = a.put(1, 'archer', 72.5, 80.5);
    expect('hiddenUntil' in a.own(u)!).toBe(false);
    cast(a, m, 'cloak', u);
    a.until(() => u.cloakUntil > a.w.tick, 400);
    const until = u.cloakUntil;
    a.run(1);
    expect([a.own(u)!.hidden, a.own(u)!.hiddenUntil]).toEqual(['cloak', until]);
    const net = unpack(pack(a.view(1))) as GameView;
    expect(net.own.find((o) => o.id === u.id)!.hiddenUntil).toBe(until);
    expect(a.view(1).own.filter((o) => 'hiddenUntil' in o).map((o) => o.id)).toEqual([u.id]);
    expect(JSON.stringify([a.view(0).enemies, a.view(0).own])).not.toContain('hiddenUntil');
    a.until(() => a.w.tick >= until, 30 * TPS);
    a.run(1);
    expect([a.own(u)!.hidden, 'hiddenUntil' in a.own(u)!]).toEqual([null, false]);
  });

  it('puuttuvaa manaa odotetaan kohteen lähellä enintään 30 sekuntia', () => {
    const a = duel(), u = a.put(1, 'archer', 72.5, 80.5), [short, empty] = [mage(a, 70.5, 80.5, 25), mage(a, 70.5, 83.5, 5)];
    u.hp = 5;
    cast(a, short, 'heal', u);
    a.until(() => u.hp > 30, 15 * TPS);
    expect(said(a, 1)).toEqual([]);
    cast(a, empty, 'cloak', u);
    a.run(29 * TPS);
    expect(empty.current).not.toBeNull();
    a.run(2 * TPS);
    expect([empty.current, u.cloakUntil]).toEqual([null, 0]);
    expect(said(a, 1)).toEqual(['Mana ei riitä loitsuun.']);
  });

  it('vanhan tai väärennetyn merkinnän luota ei löydy ketään: käsky päättyy ilman vihjettä eikä manaa kulu', () => {
    const a = duel(), m = mage(a, 70.5, 80.5, 100), { marks } = a.w.players[1].belief!.chart;
    marks.set(999, { id: 999, kind: 'swordsman', x: 70.5, y: 70.5, tick: 0 });
    cast(a, m, 'mindControl', { id: 999 });
    expect(a.view(1).pending).toEqual([]);
    expect(a.own(m)!.state).toBe('moving');
    a.until(() => m.current === null, 400);
    expect(gap(m, { x: 70.5, y: 70.5 })).toBeLessThan(1);
    expect(m.mana).toBe(100);
    expect(said(a, 1)).toEqual([]);
  });

  it('väärä kohde ja keksitty tunnus ovat sama asia: mitään ei tapahdu', () => {
    const a = duel(), m = mage(a, 70.5, 80.5), unseen = a.put(0, 'swordsman', 40.5, 40.5), own = a.put(1, 'archer', 72.5, 80.5);
    const kinds: UnitKind[] = ['minicommander', 'flyingWagon'];
    const seen = kinds.map((k, i) => { const u = a.put(0, k, 74.5 + 2 * i, 74.5); u.stance = 'dontAttack'; return u; });
    own.stance = 'dontAttack'; a.foe.king.stance = 'dontAttack';
    a.run(1);
    expect(a.view(1).enemies.map((e) => e.kind)).toEqual(kinds);
    const before = JSON.stringify(a.view(1).own);
    for (const targetId of [unseen.id, 123456789, -5, NaN, Infinity, own.id, a.me.king.id, ...seen.map((u) => u.id)]) {
      a.command({ unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId }, 1);
    }
    for (const targetId of [unseen.id, 123456789, seen[0].id, NaN]) for (const spell of ['heal', 'cloak', 'toString', undefined]) {
      a.command({ unitIds: [m.id], kind: 'cast', spell: spell as SpellKind, targetId }, 1);
    }
    a.command({ unitIds: [own.id], kind: 'cast', spell: 'heal', targetId: own.id }, 1); // vain sorcerer loitsii
    expect(JSON.stringify(a.view(1).own)).toBe(before);
    expect([m.current, said(a, 1)]).toEqual([null, []]);
  });

  it('välähdys näkyy vain sille, joka näkee sekä loitsijan että kohteen', () => {
    const flashes = (x: number, spell: SpellKind, ready?: (m: Unit, t: Unit) => void): [number, number] => {
      const a = duel(), t = a.put(spell === 'mindControl' ? 0 : 1, 'archer', x, 16.5), m = mage(a, x + 4, 16.5);
      for (const u of [t, a.me.king]) u.stance = 'dontAttack';
      ready?.(m, t);
      a.run(1);
      zap(a, m, spell, t);
      const seen: [number, number] = [0, 0];
      a.run(5, () => ([0, 1] as const).forEach((id) => { seen[id] += a.view(id).hits.filter((h) => h.kind === 'magic').length; }));
      if (spell === 'mindControl') expect(seen[1]).toBe(1);
      return seen;
    };
    expect(flashes(20.5, 'mindControl')[0]).toBe(1);
    expect(flashes(20.5, 'cloak')[0]).toBe(1); // katoaminen itsessään näkyy
    expect(flashes(50.5, 'mindControl')[0]).toBe(0);
    expect(flashes(20.5, 'mindControl', (m) => { m.cloakUntil = 1e6; })[0]).toBe(0);
  });
});

describe('tulipallo', () => {
  const fireball = (a: Arena, u: Unit, at: Vec): void =>
    a.command({ unitIds: [u.id], kind: 'cast', spell: 'fireball', points: [at] }, u.owner);

  it('sorcerer kävelee 7 ruudun kantamalle, ampuu tulipallon ja mana kuluu', () => {
    const a = duel(), m = mage(a, 62.5, 50.5, 90), target = { x: 50.5, y: 50.5 };
    Object.assign(a.foe.king, { x: 66.5, y: 50.5 }); a.foe.king.post = { x: 66.5, y: 50.5 };
    a.run(1);
    fireball(a, m, target);
    expect(a.own(m)!.state).toBe('moving');
    let launched = false;
    a.until(() => {
      if (a.w.shots.some((s) => s.weapon.look === 'fireball')) launched = true;
      return launched;
    }, 400);
    expect(gap(m, target)).toBeLessThanOrEqual(SPELLS.fireball.range);
    expect(gap(m, target)).toBeGreaterThan(SPELLS.fireball.range - 0.3);
    expect(m.mana).toBeLessThan(90 - SPELLS.fireball.mana + 3);
    expect(a.w.shots).toHaveLength(1);
    expect(a.view(1).shots).toMatchObject([{ kind: 'fireball', from: { x: m.x, y: m.y } }]);
    expect(a.view(1).hits).toEqual([]);
    a.run(1);
    expect([m.current, m.active]).toEqual([null, null]);
    a.until(() => a.w.hits.some((h) => h.kind === 'fireball' && h.splash === FIREBALL.splash), 20);
    expect(a.w.shots).toHaveLength(0);
  });

  it('räjähdys vahingoittaa sekä vihollisen että omia maajoukkoja ja rakennuksia, mutta ei lentäviä, maan alla olevia tai ulkopuolisia', () => {
    const a = duel(), at = { x: 70.5, y: 74.5 };
    const m = mage(a, 70.5, 80.5, 100);
    m.cloakUntil = 1e6;
    const foeSword = a.put(0, 'swordsman', 70.5, 74.5);
    const foeArcher = a.put(0, 'archer', 70.5, 73.6);
    const ownSword = a.put(1, 'swordsman', 69.5, 74.5);
    const farFoe = a.put(0, 'archer', 70.5, 71.5); // 3 ruutua (> 1,25)
    const wagon = a.put(0, 'flyingWagon', 70.5, 74.5);
    const mole = a.put(0, 'mole', 70.5, 74.5);
    mole.burrowed = true; mole.wantBurrow = true;
    for (const u of [foeSword, foeArcher, ownSword, farFoe, wagon, mole, a.foe.king]) u.stance = 'dontAttack';
    const foeHouse = a.raise('farm', 68, 73, 0);
    const ownHouse = a.raise('farm', 70, 75, 1);
    const before = { foeSword: foeSword.hp, ownSword: ownSword.hp, foeHouse: foeHouse.hp, ownHouse: ownHouse.hp, wagon: wagon.hp, mole: mole.hp, far: farFoe.hp };

    fireball(a, m, at);
    a.run(1);
    expect(m.cloakUntil).toBe(0); // tulipallo paljastaa loitsijan
    expect(foeSword.hp).toBe(before.foeSword); // tulipallo lentää vielä ilmassa
    a.run(Math.ceil((gap(m, at) / FIREBALL.speed) * TPS) + 2);

    expect(foeSword.hp).toBeLessThan(before.foeSword);
    expect(ownSword.hp).toBeLessThan(before.ownSword);
    expect(foeHouse.hp).toBeLessThan(before.foeHouse);
    expect(ownHouse.hp).toBeLessThan(before.ownHouse);
    expect(foeArcher.hp).toBeLessThan(STATS.archer.hp);
    expect(farFoe.hp).toBe(before.far);
    expect(wagon.hp).toBe(before.wagon);
    expect(mole.hp).toBe(before.mole);
  });

  it('nopea yksikkö voi väistää lentävän tulipallon liikkumalla pois räjähdysalueelta ennen osumaa', () => {
    const a = duel(), at = { x: 70.5, y: 74.5 }, m = mage(a, 70.5, 81.0, 100);
    const runner = a.put(0, 'cavalry', at.x - 1.2, at.y); // räjähdyssäteen (1,25) sisällä
    runner.stance = 'dontAttack'; a.foe.king.stance = 'dontAttack';
    const hp0 = runner.hp;
    fireball(a, m, at);
    a.run(1);
    // Ratsumies juoksee pois heti laukaisun jälkeen ennen nopean panoksen osumaa
    receiveOrder(a.w, runner, makeOrder(a.w, 0, { unitIds: [runner.id], kind: 'move', points: [{ x: 60.5, y: 74.5 }] }, [runner], a.w.ground[0].slice()));
    a.run(2 * TPS);
    expect(runner.hp).toBe(hp0);
  });

  it('kelvoton kohdepiste ohitetaan ja hallittu sorcerer syyllistyy vain osuessaan alkuperäisen omistajansa puoleen', () => {
    const a = duel(), m = mage(a, 70.5, 80.5, 100);
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'fireball', points: [] }, 1);
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'fireball', points: [{ x: NaN, y: 10 }] }, 1);
    expect(m.current).toBeNull();

    // Hallittu pelaajan 0 sorcerer osuu vain hallitsijan (pelaaja 1) omaan yksikköön -> struck pysyy false
    const captive = mage(a, 50.5, 50.5, 100, 0);
    control(a, captive, { x: 54.5, y: 50.5 });
    const masterUnit = a.put(1, 'swordsman', 46.5, 50.5);
    masterUnit.stance = 'dontAttack';
    receiveOrder(a.w, captive, makeOrder(a.w, 1, { unitIds: [captive.id], kind: 'cast', spell: 'fireball', points: [{ x: 46.5, y: 50.5 }] }, [captive], a.w.ground[1].slice()));
    a.run(2 * TPS);
    expect(masterUnit.hp).toBeLessThan(STATS.swordsman.hp);
    expect(captive.thrall!.struck).toBe(false);
  });
});

describe('hallinta', () => {
  it('hallittu tottelee hallitsijaa heti, valaisee hänelle ja näkyy hänen omiensa joukossa', () => {
    const a = duel('blank'), u = a.put(0, 'swordsman', 50.5, 50.5);
    const m = control(a, u);
    const v = thrallOf(a, u)!;
    expect([v.live, v.thrall, v.stance, v.maxHp]).toEqual([true, { until: u.thrall!.until, total: u.thrall!.total, edit: null }, 'whenAttacked', 120]);
    expect(a.view(1).lights.some((l) => l.x === u.x && l.y === u.y && l.r === STATS.swordsman.sight)).toBe(true);
    expect(a.view(1).enemies).toEqual([]);
    a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 60.5 }] }, 1);
    expect(a.view(1).pending).toEqual([]);
    a.until(() => gap(u, { x: 50.5, y: 60.5 }) < 1, 400);
    expect(thrallOf(a, u)!.live).toBe(true);
    expect(gap(m, u)).toBeGreaterThan(8);
  });

  it('ruoka kuuluu omistajalle eikä hallitsijalle, eikä hallittu tee työtä hallitsijalle', () => {
    const a = duel(), u = a.put(0, 'worker', 20.5, 20.5);
    const food = [0, 1].map((id) => a.view(id as PlayerId).resources.foodUsed);
    control(a, u);
    expect([0, 1].map((id) => a.view(id as PlayerId).resources.foodUsed)).toEqual([food[0], food[1] + 2]); // sorcerer itse
    for (const p of a.w.players) p.gold = p.wood = 1000;
    a.command({ unitIds: [u.id], kind: 'build', building: 'farm', points: [{ x: 22, y: 22 }] }, 1);
    expect([u.current, u.build, u.active]).toEqual([null, null, null]);
    a.command({ unitIds: [u.id], points: [{ x: 25.5, y: 25.5 }] }, 1);
    expect(u.active).not.toBeNull();
  });

  it('päättyy ajallaan, vapauttamalla tai loitsijan kuolemaan, ja muu joukko jää jouten', () => {
    for (const how of ['aika', 'vapautus', 'kuolema'] as const) {
      const a = duel(), u = a.put(0, 'swordsman', 50.5, 50.5);
      u.stance = 'dontAttack';
      const m = control(a, u);
      a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 90.5 }] }, 1);
      a.run(40);
      if (how === 'aika') { a.run(25 * TPS - 42); expect(u.thrall).not.toBeNull(); a.run(2); }
      if (how === 'vapautus') letGo(a, u);
      if (how === 'kuolema') { m.hp = 0; m.dead = true; a.run(1); }
      expect([u.thrall, u.master, u.team, u.active, u.stance]).toEqual([null, 0, 0, null, 'dontAttack']);
      expect(thrallOf(a, u)).toBeDefined();
      expect(a.view(1).own.some((o) => o.id === u.id)).toBe(false);
      expect(said(a, 1)).toEqual(['Yksikön hallinta päättyi.']);
      const at = { x: u.x, y: u.y };
      a.run(20);
      expect(gap(u, at)).toBeLessThan(0.5);
    }
  });

  it('ei tehoa maan alla olevaan, ja vanha vihollismerkintä poistuu hallitsijan kartalta', () => {
    const a = duel(), mole = a.put(0, 'mole', 50.5, 50.5), s = a.put(0, 'worker', 50.5, 56.5), chart = a.w.players[1].belief!.chart;
    mole.burrowed = mole.wantBurrow = true;
    const m = mage(a, 54.5, 50.5);
    chart.marks.set(mole.id, { id: mole.id, kind: 'mole', x: 50.5, y: 50.5, tick: 0 });
    chart.marks.set(s.id, { id: s.id, kind: 'worker', x: 50.5, y: 56.5, tick: 0 });
    a.run(1);
    zap(a, m, 'mindControl', mole);
    a.run(10);
    expect([mole.thrall, m.mana, m.current]).toEqual([null, 100, null]);
    control(a, s);
    expect(a.view(1).chart.marks.has(s.id)).toBe(false);
  });

  it('omistajan joukot ja tornit eivät koske hallittuun ennen kuin se lyö, hallitsijan eivät ollenkaan', () => {
    const a = duel(), u = a.put(0, 'swordsman', 50.5, 50.5), guard = a.put(0, 'archer', 48.5, 48.5), theirs = a.put(1, 'archer', 52.5, 53.5);
    theirs.stance = guard.stance = 'dontAttack';
    a.raise('archerTower', 52, 46, 0);
    const m = mage(a, 55.5, 52.5);
    m.cloakUntil = 1e6; theirs.cloakUntil = 1e6; // vain hallittu on kohteena
    a.run(1);
    zap(a, m, 'mindControl', u);
    a.until(() => u.thrall !== null, 10);
    guard.stance = 'fireAtWill'; theirs.stance = 'fireAtWill';
    guard.hp = 1000;
    blast(a.w, 0, u, 2, STATS.catapult.weapon!, 50, 0);
    const afterBlast = u.hp;
    expect(afterBlast).toBeLessThan(120); // splash osuu friendly firena myös omiin
    a.run(3 * TPS);
    expect([u.hp, guard.hp]).toEqual([afterBlast, 1000 - (1000 - guard.hp)]);
    expect(theirs.target).not.toBe(u.id);
    expect(guard.target).not.toBe(u.id);
    const before = guard.hp;
    a.command({ unitIds: [u.id], kind: 'attack', points: [{ x: 48.5, y: 48.5 }] }, 1);
    a.until(() => u.thrall!.struck, 200);
    expect(guard.hp).toBeLessThan(before);
    a.until(() => u.hp < afterBlast, 100);
    // Vapautettuun ei enää koske oma puoli.
    letGo(a, u);
    const hp = u.hp;
    theirs.stance = 'dontAttack'; theirs.target = 0;
    a.run(2 * TPS);
    expect(u.hp).toBe(hp);
    expect([guard.target, u.target]).not.toContain(u.id);
  });

  it('hallitun scoutin (ja vakoojan) säästävät hallitsijan ja liittolaisen joukot, tornit ja räjähdykset, kunnes piirros on perillä', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const s = a.put(0, 'scout', 48.5, 48.5);
    const spy = a.put(0, 'spy', 50.5, 48.5);
    spy.exposedUntil = 1e6;
    const ownArcher = a.put(1, 'archer', 46.5, 48.5);
    const allyArcher = a.put(3, 'archer', 49.5, 45.5);
    const mole = a.put(1, 'mole', 48.5, 50.5);
    mole.burrowed = mole.wantBurrow = true;
    const ownTower = a.raise('archerTower', 45, 50, 1);
    const allyTower = a.raise('cannonTower', 52, 50, 3);
    ownArcher.stance = allyArcher.stance = 'dontAttack';
    ownTower.cool = allyTower.cool = 20 * TPS;
    a.run(1);

    // Molemmat otetaan hallintaan ja vapautetaan heti hallitsijan ja liittolaisen tulilinjalta.
    const m = control(a, s, { x: 48.5, y: 52.5 });
    m.mana = 100; m.stance = 'dontAttack'; // ei ammu vakoojaa ennen sen kaappaamista
    a.run(TPS);
    zap(a, m, 'mindControl', spy);
    a.until(() => spy.thrall !== null, 20);
    // Myös hallinnan aikana oman puolen räjähdys säästää scoutin.
    blast(a.w, 1, s, 2, STATS.catapult.weapon!, 50, 0);
    expect(s.hp).toBe(STATS.scout.hp);

    letGo(a, s);
    letGo(a, spy);
    ownArcher.stance = allyArcher.stance = 'fireAtWill';
    ownTower.cool = allyTower.cool = 0;
    // Suora hyökkäyskäsky ja räjähdys hallitsijan puolelta eivät vahingoita niitä kotimatkalla.
    a.command({ unitIds: [ownArcher.id], kind: 'attack', points: [{ x: s.x, y: s.y }], targetId: s.id }, 1);
    a.command({ unitIds: [mole.id], kind: 'attack', points: [{ x: s.x, y: s.y }], targetId: s.id }, 1);
    a.run(2 * TPS);
    blast(a.w, 1, s, 2, STATS.catapult.weapon!, 50, 0);
    blast(a.w, 1, spy, 2, STATS.catapult.weapon!, 50, 0);
    expect([s.hp, spy.hp]).toEqual([STATS.scout.hp, STATS.spy.hp]);
    expect([ownArcher.target, allyArcher.target, ownTower.target, allyTower.target]).not.toContain(s.id);
    expect([ownArcher.target, allyArcher.target, ownTower.target, allyTower.target]).not.toContain(spy.id);
    expect(mole.burrowed).toBe(true);

    // Kun piirrokset on viety perille päärakennukselle, suoja päättyy ja omat sekä liittolaisen joukot vahingoittavat niitä taas.
    a.until(() => s.sparedBy === null && spy.sparedBy === null, 1200);
    expect([s.hp, spy.hp]).toEqual([STATS.scout.hp, STATS.spy.hp]);
    Object.assign(a.me.king, { x: 5.5, y: 5.5 }); a.me.king.post = { x: 5.5, y: 5.5 };
    const watcher = a.put(3, 'archer', s.x + 2, s.y);
    spy.exposedUntil = a.w.tick + 10 * TPS;
    const spyWatcher = a.put(1, 'archer', spy.x + 2, spy.y);
    a.until(() => s.hp < STATS.scout.hp && spy.hp < STATS.spy.hp, 200);
    expect(watcher.target === s.id || s.hp < STATS.scout.hp).toBe(true);
    expect(spyWatcher.target === spy.id || spy.hp < STATS.spy.hp).toBe(true);
  });

  it('hallitun viestinviejän säästävät hallitsijan ja liittolaisen joukot, tornit ja räjähdykset, kunnes käsky on viety perille', () => {
    const a = arena('blank', undefined, undefined, { seats: FOUR });
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const squad = a.put(0, 'swordsman', 60.5, 16.5);
    squad.stance = 'dontAttack';
    a.command({ unitIds: [squad.id], points: [{ x: 60.5, y: 26.5 }] }, 0);
    const c = a.w.units.find((x) => x.kind === 'messenger' && x.courier !== null)!;
    const m = mage(a, 34.5, 20.5);
    const ownArcher = a.put(1, 'archer', 36.5, 17.5);
    const allyArcher = a.put(3, 'archer', 40.5, 17.5);
    const ownTower = a.raise('archerTower', 37, 20, 1);
    const allyTower = a.raise('cannonTower', 42, 20, 3);
    ownArcher.stance = allyArcher.stance = 'dontAttack';
    ownTower.cool = allyTower.cool = 20 * TPS;

    a.until(() => gap(c, m) < 5.5, 400);
    zap(a, m, 'mindControl', c);
    a.until(() => c.thrall !== null, 20);
    expect(forgeLetter(a.w, 1, c.id, move(50.5, 35.5))).toBe('ok');
    letGo(a, c);
    ownArcher.stance = allyArcher.stance = 'fireAtWill';
    ownTower.cool = allyTower.cool = 0;

    // Hallitsijan ja liittolaisen joukot, tornit ja räjähdykset eivät vahingoita viestinviejää matkalla eikä palatessa.
    a.run(2 * TPS);
    blast(a.w, 1, c, 2, STATS.catapult.weapon!, 50, 0);
    expect(c.hp).toBe(STATS.messenger.hp);
    expect([ownArcher.target, allyArcher.target, ownTower.target, allyTower.target]).not.toContain(c.id);
    a.until(() => said(a, 0).includes('Viestinviejä palasi: käsky meni perille.'), 1500);
    expect(c.dead).toBe(false);
    expect(c.hp).toBe(STATS.messenger.hp);
    expect(a.w.forgeries[0].delivered).toBe(true);
  });

  it('jo palaavaa viestinviejää tai tavallista joukkoa ei säästetä hallinnan jälkeen', () => {
    const a = duel('blank'), squad = a.put(0, 'swordsman', 45.5, 16.5), worker = a.put(0, 'worker', 50.5, 50.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    squad.stance = 'dontAttack';
    a.command({ unitIds: [squad.id], points: [{ x: 45.5, y: 24.5 }] }, 0);
    const c = a.w.units.find((x) => x.kind === 'messenger' && x.courier !== null)!;
    a.until(() => c.courier!.home, 600);
    a.run(2 * TPS); // kauemmas miekkamiehestä, jotta jousimies tähtää lähettiin
    const m = control(a, c, { x: c.x + 3, y: c.y });
    letGo(a, c);
    const shooter = a.put(1, 'archer', c.x - 2, c.y);
    a.until(() => c.hp < STATS.messenger.hp, 100);
    expect(c.sparedBy).toBeNull();
    expect(shooter.target).toBe(c.id);

    m.mana = 100;
    control(a, worker, { x: 53.5, y: 50.5 });
    letGo(a, worker);
    a.put(1, 'archer', 52.5, 50.5);
    a.until(() => worker.hp < STATS.worker.hp, 100);
    expect(worker.sparedBy).toBeNull();
  });

  it('portit: hallittu kulkee hallitsijan portista ja pysähtyy omistajan porttiin', () => {
    const wall = (owner: PlayerId): number => {
      const a = duel('true', (t) => { for (let y = 0; y < 96; y++) if (y !== 50) t[idx(50, y)] = T.MOUNTAIN; });
      a.raise('gate', 50, 50, owner);
      const u = a.put(0, 'worker', 46.5, 50.5);
      control(a, u, { x: 46.5, y: 54.5 });
      a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 50.5 }] }, 1);
      a.run(10 * TPS);
      return u.x;
    };
    expect(wall(1)).toBeGreaterThan(54);
    expect(wall(0)).toBeLessThan(50);
  });

  it('script-vihollisen joukko tottelee hallitsijaa ja palaa scriptille', () => {
    const a = arena('true'), u = a.put(1, 'swordsman', 50.5, 50.5), ground = a.w.ground[1].slice();
    u.stance = 'dontAttack';
    control(a, u);
    a.command({ unitIds: [u.id], points: [{ x: 40.5, y: 60.5 }] });
    a.run(100);
    expect(a.w.ground[1]).toEqual(ground); // scriptin yksikkö lukee suoraan totuutta, jota hallinta ei saa sotkea
    expect(gap(u, { x: 50.5, y: 50.5 })).toBeGreaterThan(5);
    letGo(a, u);
    expect([u.team, u.nav === a.w.ground[1]]).toEqual([1, true]);
  });
});

/** Uhrin koko näkymä vertailtavaksi osa kerrallaan. */
const all = (v: GameView): Record<string, string> => Object.fromEntries(Object.entries({ ...v, chart: { t: v.chart.terrain.join(''), s: v.chart.seenAt.join(), m: [...v.chart.marks.values()], b: [...v.chart.buildings.values()] }, liveTerrain: v.liveTerrain.join('') }).map(([k, x]) => [k, JSON.stringify(x)]));
/** Ensimmäinen ero kahden ottelun näkymissä, tai null. */
function difference(a: Record<string, string>[], b: Record<string, string>[]): string | null {
  for (let i = 0; i < Math.max(a.length, b.length); i++) for (const k of Object.keys(a[i] ?? b[i])) {
    if (a[i]?.[k] !== b[i]?.[k]) return `${i} ${k}: ${a[i]?.[k]?.slice(0, 400)} / ${b[i]?.[k]?.slice(0, 400)}`;
  }
  return null;
}

describe('uhri ei saa tietää', () => {
  it('kaukaisen joukon hallinta ei näy omistajalle mitenkään, ei myöskään hänen omissa käskyissään', () => {
    const views = [false, true].map((busy) => {
      const a = duel('blank'), u = a.put(0, 'swordsman', 50.5, 40.5), m = mage(a, 54.5, 40.5);
      u.stance = 'dontAttack';
      a.run(1);
      if (busy) zap(a, m, 'mindControl', u);
      const out: Record<string, string>[] = [];
      for (let i = 0; i < 15 * TPS; i++) {
        if (busy && i === 10) a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 70.5 }] }, 1);
        if (i === 30) a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 45.5 }] }, 0);
        a.run(1);
        out.push(all(a.view(0)));
      }
      if (busy) expect(gap(u, { x: 50.5, y: 40.5 })).toBeGreaterThan(15);
      return out;
    });
    // Lähetti ei ehdi takaisin tässä ajassa. Siihen asti kaikki on samaa.
    expect(difference(views[0], views[1])).toBeNull();
  });

  it('yhteydessä oleva näkyy liikkuvan muualle, mutta käskyt, asetukset, jono ja loki ovat kuin se tottelisi', () => {
    const run = (busy: boolean) => {
      const a = duel(), u = a.put(0, 'swordsman', 20.5, 20.5), m = mage(a, 25.5, 21.5);
      u.stance = 'dontAttack'; a.me.king.stance = 'dontAttack';
      m.cloakUntil = 1e6;
      a.command({ unitIds: [u.id], points: [{ x: 14.5, y: 22.5 }], then: [{ kind: 'move', points: [{ x: 12.5, y: 20.5 }] }] }, 0);
      if (busy) { a.run(1); zap(a, m, 'mindControl', u); a.run(1); } else a.run(2);
      if (busy) a.command({ unitIds: [u.id], points: [{ x: 17.5, y: 12.5 }], fight: true }, 1);
      const seen = (): unknown => {
        const v = a.view(0), o = v.own.find((x) => x.id === u.id)!;
        return [o.stance, o.returnHome, o.queue, o.job, o.awaiting, o.live, o.missing, o.thrall, o.hidden, v.pending, v.log, v.resources, v.enemies, v.hits, v.routes.map((r) => [r.kind, r.unitIds, r.stops, r.confirmed])];
      };
      const out = [seen()];
      a.run(5);
      out.push(seen());
      a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 20.5, y: 12.5 }], stance: 'whenAttacked', returnHome: true, then: [{ kind: 'attack', points: [{ x: 22.5, y: 22.5 }] }] }, 0);
      out.push(seen());
      a.run(5);
      out.push(seen());
      if (busy) {
        expect(u.active!.points.at(-1)).toEqual({ x: 17.5, y: 12.5 });
        // Vapautettu ei palaa vanhoihin asetuksiin: omistajan valitsema käytöstila on se, minkä hän näkee.
        letGo(a, u);
        a.run(1);
        expect([u.stance, u.returnHome, u.active, u.queue]).toEqual(['whenAttacked', true, null, []]);
      }
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });

  it('hallitun oma reitti, jono ja pysähtyminen eivät kerro omistajalle hallitsijan käskyistä', () => {
    const a = duel(), u = a.put(0, 'swordsman', 20.5, 20.5);
    u.stance = 'dontAttack';
    control(a, u);
    a.command({ unitIds: [u.id], points: [{ x: 15.5, y: 22.5 }], then: [{ kind: 'attack', points: [{ x: 60.5, y: 60.5 }] }] }, 1);
    a.run(3);
    const v = a.view(0), o = v.own.find((x) => x.id === u.id)!;
    expect([o.live, o.state, o.queue, v.routes]).toEqual([true, 'moving', [], []]);
    expect(a.view(1).routes).toHaveLength(1);
    u.active = null; u.current = null; u.queue = []; u.blocked = true; u.blockedAt = 'x';
    a.run(1);
    expect(a.own(u)!.state).toBe('idle');
    expect(said(a, 0)).toEqual([]);
  });

  it('kuollut hallittu kaatuu omistajalle kuin mikä tahansa joukko', () => {
    const a = duel(), u = a.put(0, 'worker', 20.5, 20.5);
    control(a, u);
    u.hp = 0; u.dead = true;
    a.run(1);
    expect(said(a, 0)).toEqual(['Työläinen kaatui.']);
    expect(said(a, 1)).toEqual(['Työläinen kaatui.']);
  });

  it('hallittu scout ei piirrä hallitsijan joukkoja eikä rakennuksia, ja palaa kotiin kuin mitään ei olisi tapahtunut', () => {
    const a = duel('blank'), s = a.put(0, 'scout', 48.5, 40.5), m = mage(a, 52.5, 40.5), hut = a.raise('farm', 46, 44, 1);
    a.run(6);
    expect([...s.sketch!.marks.keys()]).toEqual([m.id]); // näki tulijan ennen hallintaa
    expect(s.sketch!.buildings.has(hut.id)).toBe(true);
    zap(a, m, 'mindControl', s);
    a.run(10);
    expect([s.sketch!.marks.size, s.sketch!.buildings.size]).toEqual([0, 0]);
    expect(s.sketch!.terrain[idx(46, 44)]).toBe(T.GRASS);
    expect(s.sketch!.terrain.includes(T.BUILDING)).toBe(false);
    a.put(1, 'archer', 48.5, 43.5);
    a.command({ unitIds: [s.id], points: [{ x: 48.5, y: 30.5 }] }, 1);
    a.run(60);
    expect(s.sketch!.marks.size).toBe(0);
    expect(a.view(1).chart.terrain[idx(48, 25)]).toBe(T.UNKNOWN); // piirros ei tule hallitsijan kartalle itsestään
    letGo(a, s);
    expect(s.active!.home).toBe(true);
    a.until(() => said(a, 0).length > 0, 600);
    expect(said(a, 0)).toEqual(['Tiedustelija palasi ja toi piirroksen.']);
    expect([...a.view(0).chart.marks.values()]).toEqual([]);
    expect(a.view(0).chart.terrain[idx(46, 44)]).toBe(T.GRASS);
  });

  it('vapautettu scout ei piirrä kaappauspaikan lähellä hallitsijan eikä tämän liittolaisen tukikohtaa, mutta paikka näkyy käytynä', () => {
    const MINE = { x: 83, y: 73 };
    const a = arena('blank', undefined, undefined, { seats: FOUR, mines: [MINE] });
    const s = a.put(0, 'scout', 75.5, 72.5), m = mage(a, 79.5, 72.5);
    const main = (id: PlayerId) => a.w.buildings.find((b) => b.owner === id && b.kind === 'main')!;
    const hut = a.raise('farm', 70, 76, 1), far = a.raise('farm', 20, 38, 3); // far on yli BLIND_RADIUS päässä kaappauspaikasta
    const digger = a.put(1, 'worker', 84.5, 75.5), helper = a.put(3, 'worker', 82.5, 49.5), guard = a.put(1, 'archer', 22.5, 41.5);
    digger.gather = { kind: 'gold', tile: idx(MINE.x, MINE.y), held: true };
    for (const u of [digger, helper, guard]) u.stance = 'dontAttack';
    zap(a, m, 'mindControl', s);
    a.run(2);
    expect(s.blind).toEqual([{ x: expect.closeTo(75.5, 0), y: expect.closeTo(72.5, 0), team: 1 }]);
    letGo(a, s);
    const at = (x: number, y: number): void => { s.x = s.px = x; s.y = s.py = y; drawSketch(a.w, s); };
    at(77.5, 77.5); // hallitsijan päärakennus, maatila, kaivos ja kuningas
    at(80.5, 49.5); // liittolaisen päärakennus ja työläinen
    const sk = s.sketch!, hidden = [main(1), main(3), hut];
    expect(hidden.filter((b) => sk.buildings.has(b.id))).toEqual([]);
    for (const b of hidden) for (const t of tilesOf(b, a.w.mapSize)) { expect(sk.terrain[t]).toBe(T.GRASS); expect(sk.seenAt[t]).toBe(a.w.tick); }
    expect(sk.terrain.includes(T.BUILDING)).toBe(false);
    expect([...sk.marks.keys()].filter((id) => [digger.id, helper.id, a.w.players[1].king.id, a.w.players[3].king.id].includes(id))).toEqual([]);
    expect(sk.mines.find((o) => o.tile === idx(MINE.x, MINE.y))).toMatchObject({ workers: 0 });
    // Kauempana piirretään kaikki tavalliseen tapaan.
    at(22.5, 39.5);
    expect(sk.buildings.has(far.id)).toBe(true);
    expect(sk.terrain[idx(20, 38)]).toBe(T.BUILDING);
    expect(sk.marks.has(guard.id)).toBe(true);
    // Piirros perille: käynti näkyy kartalla, tukikohta ei.
    s.x = s.px = 15.5; s.y = s.py = 18.5;
    a.until(() => s.blind.length === 0, 50);
    const chart = a.view(0).chart;
    expect(chart.seenAt[idx(80, 80)]).toBeGreaterThanOrEqual(0);
    expect(chart.terrain[idx(80, 80)]).toBe(T.GRASS);
    expect(hidden.filter((b) => chart.buildings.has(b.id))).toEqual([]);
    expect(chart.buildings.has(far.id)).toBe(true);
    // Seuraava retki piirtää taas kaiken.
    at(77.5, 77.5);
    expect(s.sketch!.buildings.has(main(1).id)).toBe(true);
    expect(s.sketch!.mines.find((o) => o.tile === idx(MINE.x, MINE.y))).toMatchObject({ workers: 1 });
  });

  it('oma scout ei merkitse omaa hallittua joukkoa viholliseksi, eikä se näy vihollisena kummallekaan', () => {
    const a = duel(), u = a.put(0, 'swordsman', 20.5, 20.5), s = a.put(0, 'scout', 19.5, 22.5);
    control(a, u, { x: 26, y: 20.5 });
    a.run(10);
    expect(s.sketch!.marks.has(u.id)).toBe(false);
    for (const id of [0, 1] as const) expect(a.view(id).enemies.some((e) => e.id === u.id)).toBe(false);
  });

  it('hallittu vakooja ei paljastu omalle kuninkaalleen', () => {
    const a = duel(), u = a.put(0, 'spy', 19.5, 17.5);
    u.exposedUntil = a.w.tick + 3;
    control(a, u, { x: 24.5, y: 17.5 });
    a.run(20);
    expect(said(a, 0)).toEqual([]);
  });

  it('hallitun M.O.L.E:n kohouma näyttää omalta kummallekin', () => {
    const a = duel(), u = a.put(0, 'mole', 20.5, 20.5);
    u.stance = 'dontAttack';
    control(a, u);
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 26.5, y: 20.5 }], burrow: true }, 1);
    a.run(3 * TPS);
    for (const id of [0, 1] as const) { expect(a.view(id).trails.length).toBeGreaterThan(0); expect(a.view(id).trails.every((t) => t.team === 0)).toBe(true); }
  });

  it('liittolaisellekaan hallittu ei näytä viholliselta', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR }), u = a.put(0, 'swordsman', 20.5, 48.5);
    u.stance = 'dontAttack';
    control(a, u);
    expect(a.view(2).enemies.map((e) => e.kind)).toEqual(['sorcerer']);
    expect(a.view(3).own.some((o) => o.id === u.id)).toBe(false);
  });
});

describe('näkymättömyys', () => {
  it('vahva: vihollinen ei näe, ei ota kohteeksi eikä törmää, mutta räjähdys osuu ja lyönti paljastaa', () => {
    const a = duel(), u = a.put(1, 'swordsman', 20.5, 20.5), m = mage(a, 24.5, 22.5), s = a.put(0, 'scout', 22.5, 24.5);
    u.stance = 'dontAttack'; a.me.king.stance = 'dontAttack';
    a.raise('archerTower', 18, 23, 0);
    u.hp = 500;
    a.run(1);
    expect(a.view(0).enemies.map((e) => e.id)).toContain(u.id);
    zap(a, m, 'cloak', u);
    a.run(2);
    const hp = u.hp;
    expect(u.cloakUntil).toBeGreaterThan(a.w.tick);
    expect(a.view(0).enemies.map((e) => e.id)).not.toContain(u.id);
    m.cloakUntil = 1e6;
    s.sketch!.marks.clear();
    const w = a.put(0, 'worker', 20.5, 20.6); // seisoo samassa kohdassa
    a.run(3 * TPS);
    expect(u.hp).toBe(hp);
    expect(gap(w, { x: 20.5, y: 20.6 })).toBeLessThan(0.01);
    expect(s.sketch!.marks.has(u.id)).toBe(false);
    blast(a.w, 0, u, 1, STATS.catapult.weapon!, 20, 0);
    expect(u.hp).toBeLessThan(hp);
    u.stance = 'fireAtWill';
    a.until(() => u.cloakUntil === 0, 60);
    a.run(1);
    expect(a.view(0).enemies.map((e) => e.id)).toContain(u.id);
  });

  it('loppuu ajallaan, ja oma loitsu paljastaa loitsijan, mind control ei', () => {
    const a = duel(), m = mage(a, 70.5, 80.5), u = a.put(1, 'archer', 72.5, 80.5), t = a.put(0, 'worker', 70.5, 76.5);
    zap(a, m, 'cloak', m);
    a.run(1);
    m.mana = 100;
    const end = m.cloakUntil;
    expect(end - a.w.tick).toBe(20 * TPS);
    zap(a, m, 'mindControl', t);
    a.until(() => t.thrall !== null, 30);
    expect(m.cloakUntil).toBe(end);
    u.hp = 5;
    m.mana = 100; // mind control vei 75, parannus maksaa 30
    zap(a, m, 'heal', u);
    a.until(() => u.hp > 5, 30);
    expect(m.cloakUntil).toBe(0);
    expect([a.own(u)!.hidden, a.own(m)!.hidden]).toEqual([null, null]);
    a.run(25 * TPS);
    expect(a.own(m)!.hidden).toBeNull();
  });

  it('näkymätön ei paljastu siitä, että paikalle rakennetaan', () => {
    const a = duel(), b = a.put(0, 'worker', 20.5, 20.5), u = a.put(1, 'archer', 23.9, 23.9);
    u.stance = 'dontAttack'; u.cloakUntil = 1e6;
    a.me.gold = a.me.wood = 1000;
    a.command({ unitIds: [b.id], kind: 'build', building: 'farm', points: [{ x: 23, y: 23 }] });
    a.until(() => a.w.buildings.some((o) => o.kind === 'farm'), 400);
    expect([said(a), a.view().enemies]).toEqual([[], []]);
  });

  it('uhri ei näe näkymättömän kulkua mistään: näkymä on sama kuin ilman kulkijaa', () => {
    const views = [false, true].map((busy) => {
      const a = duel(), us = [a.put(0, 'swordsman', 20.5, 20.5), a.put(0, 'archer', 21.5, 22.5), a.put(0, 'scout', 24.5, 20.5)];
      const u = a.put(1, 'swordsman', 60.5, 21.5);
      u.stance = 'dontAttack'; u.cloakUntil = 1e6;
      if (busy) { u.x = 30.5; u.post.x = 30.5; }
      if (busy) u.active = { seq: 1, kind: 'move', points: [{ x: 12.5, y: 21.5 }], leg: 0, center: u, dest: { x: 12.5, y: 21.5 }, home: false, from: u, onsite: false, arrivedAt: 0, targetId: 0 };
      a.command({ unitIds: us.map((x) => x.id), points: [{ x: 25.5, y: 21.5 }] });
      const out: Record<string, string>[] = [];
      a.run(12 * TPS, () => out.push(all(a.view(0))));
      if (busy) expect(u.x).toBeLessThan(16);
      return out;
    });
    expect(difference(views[0], views[1])).toBeNull();
  });
});

describe('piirroksen väärentäminen', () => {
  /** Hallittu scout, jonka piirroksessa on joki ja oikea silta, sekä sorcerer kantamalla. */
  const ready = (near = true) => {
    const a = duel('blank', river), s = a.put(0, 'scout', 36.5, 41.5);
    a.run(6);
    const m = control(a, s, { x: 32.5, y: 41.5 });
    if (!near) { m.x = 20.5; m.post.x = 20.5; a.run(GRACE); }
    a.run(6);
    return { a, s, m };
  };

  it('vain kantamalla oleva sorcerer voi väärentää piirroksen', () => {
    const { a, s, m } = ready(false);
    expect([thrallOf(a, s)!.thrall!.edit, openSketch(a.w, 1, s.id), forgeSketch(a.w, 1, s.id, [])]).toEqual([null, null, 'far']);
    m.x = 36.5; m.y = 41.5 + FORGE.radius - 0.1; m.post = { x: m.x, y: m.y };
    a.run(1);
    expect(thrallOf(a, s)!.thrall!.edit).toEqual({ what: 'sketch' });
    m.x += 9; m.post.x += 9;
    expect(editionOf(a.w, s)).toBeNull();
  });

  it('keksityt, vieraat ja omat tunnukset saavat kaikki saman vastauksen', () => {
    const { a, s } = ready(), unseen = a.put(0, 'scout', 70.5, 20.5), mine = a.put(1, 'scout', 80.5, 70.5);
    for (const id of [unseen.id, mine.id, a.me.king.id, 987654321, -1, NaN, Infinity]) {
      expect([openSketch(a.w, 1, id), forgeSketch(a.w, 1, id, [mark('archer', 30, 30)]), openLetter(a.w, 1, id), forgeLetter(a.w, 1, id, move(3, 3))]).toEqual([null, 'notPossible', null, 'notPossible']);
    }
    expect([openSketch(a.w, 0, s.id), forgeSketch(a.w, 0, s.id, [])]).toEqual([null, 'notPossible']); // omistaja ei voi kysyä tällä, onko scout hallinnassa
    expect([openLetter(a.w, 1, s.id), forgeLetter(a.w, 1, s.id, move(3, 3))]).toEqual([null, 'notPossible']);
    expect(a.w.forgeries).toEqual([]);
  });

  it('avattu piirros on kopio', () => {
    const { a, s } = ready();
    const c = sketchOf(a, s);
    c.terrain.fill(T.WATER); c.marks.set(5, { id: 5, kind: 'archer', x: 1, y: 1, tick: 1 });
    expect(s.sketch!.terrain.includes(T.GRASS)).toBe(true);
    expect(s.sketch!.marks.size).toBe(0);
  });

  it('sorcerer muuttaa kaikkea ilman rajaa, ja väärennetty näyttää aidolta', () => {
    const { a, s } = ready(), bridge = [12, 13].flatMap((y) => [40, 41, 42, 43].map((x) => idx(x, y)));
    const real = [40, 41].flatMap((y) => [40, 41, 42, 43].map((x) => idx(x, y)));
    const ids = a.foe.ids.next, before = sketchOf(a, s);
    const edits: MapEdit[] = [
      ...real.map((tile): MapEdit => ({ type: 'terrain', tile, value: T.WATER })), ...bridge.map((tile): MapEdit => ({ type: 'terrain', tile, value: T.BRIDGE })),
      mark('archer', 34.5, 36.5), mark('giant', 60.2, 60.7), { type: 'addBuilding', kind: 'barracks', x: 31, y: 37 },
    ];
    expect(forgeSketch(a.w, 1, s.id, edits)).toBe('ok');
    const c = sketchOf(a, s), [near, far] = [...c.marks.values()], house = [...c.buildings.values()][0], latest = Math.max(...before.seenAt);
    expect(real.every((t) => c.terrain[t] === T.WATER && c.seenAt[t] === before.seenAt[t])).toBe(true);
    expect(bridge.every((t) => c.terrain[t] === T.BRIDGE && c.seenAt[t] === latest)).toBe(true);
    expect([near.tick, far.tick]).toEqual([before.seenAt[idx(34, 36)], latest]);
    expect([near.id, far.id, house.id]).toEqual([ids, ids + 1, ids + 2]); // samasta sarjasta kuin isännän oikeat joukot
    expect(a.put(1, 'archer', 70.5, 70.5).id).toBe(ids + 3);
    expect(Object.keys(near).sort()).toEqual(['id', 'kind', 'tick', 'x', 'y']);
    for (let y = 37; y < 40; y++) for (let x = 31; x < 34; x++) expect([c.terrain[idx(x, y)], c.seenAt[idx(x, y)]]).toEqual([T.BUILDING, house.tick]);

    // Hallinnan aikana väärennetty pysyy, vaikka scout katsoo sitä, ja sen aika kulkee ympäristön mukana.
    a.run(20);
    const d = sketchOf(a, s);
    expect(real.every((t) => d.terrain[t] === T.WATER)).toBe(true);
    expect(d.marks.get(near.id)!.tick).toBe(d.seenAt[idx(34, 36)]);
    expect(d.marks.get(near.id)!.tick).toBeGreaterThan(near.tick);

    // Poistaminen ja tyhjäksi pyyhkiminen.
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeBuilding', id: house.id }, { type: 'removeMark', id: near.id }, { type: 'terrain', tile: idx(36, 41), value: T.UNKNOWN }])).toBe('ok');
    a.run(10);
    const e = sketchOf(a, s);
    expect([e.buildings.size, e.marks.size, e.terrain[idx(32, 38)], e.terrain[idx(36, 41)], e.seenAt[idx(36, 41)]]).toEqual([0, 1, T.GRASS, T.UNKNOWN, -1]);
  });

  it('joko kaikki muutokset tehdään tai ei yhtäkään, ja mahdottomat arvot torjutaan', () => {
    const { a, s } = ready(), next = a.foe.ids.next, fine = mark('archer', 34.5, 36.5);
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'addBuilding', kind: 'farm', x: 30, y: 30 }])).toBe('ok');
    const before = JSON.stringify([...sketchOf(a, s).marks]), ground = sketchOf(a, s).terrain;
    const bad = [
      mark('archer', NaN, 3), mark('archer', -1, 3), mark('archer', 96, 3), mark('toString' as UnitKind, 3, 3), mark('dragon' as UnitKind, 3, 3),
      { type: 'terrain', tile: -1, value: T.GRASS }, { type: 'terrain', tile: 9216, value: T.GRASS }, { type: 'terrain', tile: 1.5, value: T.GRASS }, { type: 'terrain', tile: 4, value: T.KEEP },
      { type: 'terrain', tile: 4, value: NaN }, { type: 'terrain', tile: idx(31, 31), value: T.WATER }, // rakennuksen alla
      { type: 'addBuilding', kind: 'main', x: 94, y: 4 }, { type: 'addBuilding', kind: 'farm', x: 4.5, y: 4 }, { type: 'addBuilding', kind: 'farm', x: 31, y: 31 }, { type: 'addBuilding', kind: 'x', x: 4, y: 4 },
      { type: 'nonsense' },
    ] as MapEdit[];
    for (const e of bad) expect(forgeSketch(a.w, 1, s.id, [fine, { type: 'terrain', tile: 5, value: T.WATER }, e]), JSON.stringify(e)).toBe('notPossible');
    expect(JSON.stringify([...sketchOf(a, s).marks])).toBe(before);
    expect(sketchOf(a, s).terrain).toEqual(ground);
    expect(a.foe.ids.next).toBe(next + 1);
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeMark', id: 4242 }, { type: 'removeBuilding', id: NaN }])).toBe('ok'); // ehti kadota: ei mitään tehtävää
  });

  it('kartan väärentäminen ei maksa manaa, eikä kappalerajaa ole', () => {
    const { a, s, m } = ready();
    const some = (n: number): MapEdit[] => Array.from({ length: n }, (_, i) => mark('archer', 30.5 + i, 60.5));
    m.mana = 0;
    expect(forgeSketch(a.w, 1, s.id, [])).toBe('ok');
    expect(forgeSketch(a.w, 1, s.id, [...some(6), { type: 'terrain', tile: 5, value: T.WATER }, { type: 'addBuilding', kind: 'farm', x: 5, y: 5 }])).toBe('ok');
    expect(m.mana).toBe(0);
    expect([sketchOf(a, s).marks.size, sketchOf(a, s).buildings.size, sketchOf(a, s).terrain[5]]).toEqual([6, 1, T.WATER]);
  });

  it('pyyhitty joukko ja rakennus katoavat vastaanottajan kartalta kokonaan, myös vanha merkintä muualla', () => {
    const { a, s } = ready(), chart = a.w.players[0].belief!.chart;
    const old = (id: number, x: number): void => { chart.marks.set(id, { id, kind: 'commander', x, y: 70.5, tick: 1 }); };
    for (const [id, x] of [[7001, 60.5], [7002, 62.5], [7003, 64.5], [7004, 66.5]] as const) old(id, x); // paikat, joissa tiedustelija ei käynyt
    chart.buildings.set(7005, { id: 7005, kind: 'farm', x: 60, y: 74, size: 2, tick: 1 });
    for (const id of [7001, 7003]) s.sketch!.marks.set(id, { id, kind: 'commander', x: 38.5, y: 41.5, tick: a.w.tick });
    s.sketch!.buildings.set(7005, { id: 7005, kind: 'farm', x: 38, y: 44, size: 2, tick: a.w.tick });
    s.sketch!.terrain[idx(66, 70)] = T.GRASS; s.sketch!.seenAt[idx(66, 70)] = 1;
    expect(forgeSketch(a.w, 1, s.id, [
      { type: 'removeMark', id: 7001 }, { type: 'removeMark', id: 7003 }, { type: 'removeBuilding', id: 7005 },
      { type: 'terrain', tile: idx(66, 70), value: T.UNKNOWN }, // 7004 on tyhjäksi pyyhityssä ruudussa
    ])).toBe('ok');
    s.thrall!.until = a.w.tick + 1;
    a.run(2);
    s.sketch!.marks.set(7003, { id: 7003, kind: 'commander', x: 30.5, y: 30.5, tick: a.w.tick }); // nähty uudestaan vapautumisen jälkeen
    s.x = a.me.king.x + 2; s.y = a.me.king.y + 2;
    a.until(() => a.w.forgeries[0].delivered, 60 * TPS);
    expect([7001, 7002, 7003, 7004].map((id) => chart.marks.get(id)?.x)).toEqual([undefined, 62.5, 30.5, undefined]); // 7002:ta ei pyyhitty: se jää
    expect(chart.buildings.has(7005)).toBe(false);
  });

  it('pyyhkiminen ei vie havaintoa, joka on tehty vasta väärennöksen jälkeen', () => {
    const { a, s } = ready(), chart = a.w.players[0].belief!.chart;
    for (const id of [7001, 7002]) s.sketch!.marks.set(id, { id, kind: 'commander', x: 38.5, y: 41.5, tick: a.w.tick });
    for (const id of [7005, 7006]) s.sketch!.buildings.set(id, { id, kind: 'farm', x: 38, y: id === 7005 ? 44 : 47, size: 2, tick: a.w.tick });
    s.sketch!.terrain[idx(66, 70)] = T.GRASS; s.sketch!.seenAt[idx(66, 70)] = 1;
    expect(forgeSketch(a.w, 1, s.id, [
      { type: 'removeMark', id: 7001 }, { type: 'removeMark', id: 7002 }, { type: 'removeBuilding', id: 7005 }, { type: 'removeBuilding', id: 7006 },
      { type: 'terrain', tile: idx(66, 70), value: T.UNKNOWN },
    ])).toBe('ok');
    const forged = a.w.tick;
    s.thrall!.until = a.w.tick + 1;
    a.run(5);
    // Toinen tiedustelija ehti kotiin ensin: 7001, 7003 ja 7005 se näki väärennöksen jälkeen, 7002, 7004 ja 7006 ennen sitä.
    const seen = (id: number, x: number, tick: number): void => { chart.marks.set(id, { id, kind: 'commander', x, y: 70.5, tick }); };
    seen(7001, 60.5, forged + 3); seen(7002, 62.5, forged - 1); seen(7003, 66.5, forged + 3); seen(7004, 66.5, forged - 1);
    for (const [id, tick] of [[7005, forged + 3], [7006, forged - 1]] as const) chart.buildings.set(id, { id, kind: 'farm', x: id === 7005 ? 60 : 64, y: 74, size: 2, tick });
    s.x = a.me.king.x + 2; s.y = a.me.king.y + 2;
    a.until(() => a.w.forgeries[0].delivered, 60 * TPS);
    expect([7001, 7002, 7003, 7004].map((id) => chart.marks.has(id))).toEqual([true, false, true, false]);
    expect([7005, 7006].map((id) => chart.buildings.has(id))).toEqual([true, false]);
  });

  it('pyyhitty joukko katoaa myös liittolaisen kartalta eikä palaa sieltä', () => {
    const a = arena('blank', undefined, undefined, { seats: FOUR }), s = a.put(0, 'scout', 36.5, 41.5), charts = [0, 2].map((i) => a.w.players[i].belief!.chart);
    a.run(6);
    control(a, s, { x: 32.5, y: 41.5 });
    for (const c of charts) c.marks.set(7001, { id: 7001, kind: 'commander', x: 60.5, y: 70.5, tick: 1 });
    s.sketch!.marks.set(7001, { id: 7001, kind: 'commander', x: 38.5, y: 41.5, tick: a.w.tick });
    expect(forgeSketch(a.w, 1, s.id, [{ type: 'removeMark', id: 7001 }])).toBe('ok');
    s.thrall!.until = a.w.tick + 1;
    a.run(2);
    s.x = a.me.king.x + 2; s.y = a.me.king.y + 2;
    a.until(() => a.w.forgeries[0].delivered, 60 * TPS);
    a.run(5);
    expect(charts.map((c) => c.marks.has(7001))).toEqual([false, false]);
  });

  it('väärennös tulee uhrin kartalle tavallisena piirroksena, eikä omien rakennusten päälle voi valehdella', () => {
    const run = (fake: boolean): GameView => {
      const { a, s } = ready();
      a.raise('farm', 24, 30, 0);
      a.run(1);
      a.b.log = [];
      if (fake) expect(forgeSketch(a.w, 1, s.id, [mark('archer', 70.5, 30.5), mark('archer', 71.5, 30.5), { type: 'terrain', tile: idx(24, 30), value: T.WATER }])).toBe('ok');
      letGo(a, s);
      a.until(() => said(a, 0).length > 0, 800);
      return a.view(0);
    };
    const [plain, fake] = [run(false), run(true)];
    // Vapautettu ei piirrä kaappauspaikan lähellä hallitsijan sorcereria, joten uusia ovat vain väärennetyt.
    expect(fake.log.at(-1)!.text).toBe('Tiedustelija palasi ja toi piirroksen. Siinä on 2 uutta vihollista.');
    expect(plain.log.at(-1)!.text).toBe('Tiedustelija palasi ja toi piirroksen.');
    expect(fake.chart.terrain[idx(24, 30)]).toBe(T.BUILDING);
    expect(fake.tick).toBe(plain.tick);
  });
});

describe('käskyn väärentäminen', () => {
  /** Uhrin viestinviejä vie käskyä kaukaiselle miekkamiehelle, ja sorcerer odottaa matkan varrella. */
  const post = (spec: Parameters<Arena['command']>[0] extends infer S ? Partial<S> : never = {}) => {
    const a = duel('blank'), u = a.put(0, 'swordsman', 55.5, 16.5), m = mage(a, 34.5, 20.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    u.stance = 'dontAttack';
    a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 26.5 }], ...spec }, 0);
    const c = a.w.units.find((x) => x.kind === 'messenger' && x.courier !== null)!;
    const grab = (): void => {
      a.until(() => gap(c, m) < 5.5, 400);
      zap(a, m, 'mindControl', c);
      a.until(() => c.thrall !== null, 20);
      a.command({ unitIds: [c.id], points: [{ x: 35.5, y: 18.5 }] }, 1);
      a.until(() => gap(c, { x: 35.5, y: 18.5 }) < 1.5, 100);
    };
    return { a, u, m, c, grab };
  };

  it('hallittu lähetti tottelee hallitsijaa, ja vapautettuna se jatkaa matkaansa', () => {
    const { a, u, c, grab } = post();
    grab();
    expect(thrallOf(a, c)!.thrall!.edit).toEqual({ what: 'order' });
    a.run(100);
    expect(gap(c, { x: 35.5, y: 18.5 })).toBeLessThan(1.5);
    letGo(a, c);
    a.until(() => said(a, 0).includes('Viestinviejä palasi: käsky meni perille.'), 1200);
    expect(gap(u, { x: 55.5, y: 26.5 })).toBeLessThan(1.5);
  });

  it('paljastuksessa väärennetyllä käskyllä on lähtöpaikka, väärä ja alkuperäinen kohde', () => {
    const { a, c, grab } = post();
    grab();
    expect(forgeLetter(a.w, 1, c.id, move(50.5, 35.5))).toBe('ok');
    expect(revealOf(a.s, 0).fakes![0]).toMatchObject({ by: 1, delivered: false, order: { kind: 'move', to: { x: 50.5, y: 35.5 }, was: { x: 55.5, y: 26.5 } } });
  });

  it('käsky avautuu yhtenä vaiheena, ja vain kantamalla oleva sorcerer osaa muuttaa sen manalla', () => {
    const { a, u, c, m, grab } = post({ stance: 'whenAttacked', then: [{ kind: 'attack', points: [{ x: 60.5, y: 30.5 }] }] });
    grab();
    a.run(20);
    expect(openLetter(a.w, 1, c.id)).toEqual({ kind: 'attack', at: { x: 60.5, y: 30.5 }, stance: 'whenAttacked', unitKinds: ['swordsman'], from: { x: 17.5, y: 15.5 }, recipients: [{ id: u.id, kind: 'swordsman', on: true }] });
    expect(openSketch(a.w, 1, c.id)).toBeNull();
    m.mana = FORGE.letterMana - 1;
    expect(forgeLetter(a.w, 1, c.id, move(1, 1))).toBe('mana');
    expect([m.mana, c.courier!.forged]).toEqual([FORGE.letterMana - 1, null]);
    m.mana = 40;
    expect(forgeLetter(a.w, 1, c.id, move(1, 1))).toBe('ok');
    expect(m.mana).toBe(40 - FORGE.letterMana);
    // Kuningas tai minikomentaja ei voi muuttaa käskyä ilman sorcereria kantamalla.
    m.x += 20; m.post.x += 20;
    a.put(1, 'minicommander', c.x, c.y + 1);
    expect([openLetter(a.w, 1, c.id), forgeLetter(a.w, 1, c.id, move(2, 2)), editionOf(a.w, c)]).toEqual([null, 'far', null]);
  });

  it('asetuskäskyssä ei ole paikkaa, ja seis on seis', () => {
    const none = post({ kind: 'none', points: [], returnHome: true });
    none.grab();
    expect(openLetter(none.a.w, 1, none.c.id)).toMatchObject({ kind: 'move', at: null });
    const stop = post({ kind: 'stop', points: [] });
    stop.grab();
    expect(openLetter(stop.a.w, 1, stop.c.id)).toMatchObject({ kind: 'stop', at: null });
  });

  it('mahdottomat arvot torjutaan, ja kartan ulkopuolinen paikka siirretään reunalle', () => {
    const { a, c, grab } = post();
    grab();
    const bad = [{ ...move(1, 1), kind: 'cast' }, { ...move(1, 1), stance: 'toString' }, move(NaN, 1), { ...move(1, 1), at: null }] as unknown as Letter[];
    for (const l of bad) expect(forgeLetter(a.w, 1, c.id, l)).toBe('notPossible');
    expect(c.courier!.forged).toBeNull();
    expect(forgeLetter(a.w, 1, c.id, move(-50, 500))).toBe('ok');
    expect(openLetter(a.w, 1, c.id)).toMatchObject({ kind: 'move', at: { x: 0.5, y: 95.5 } });
  });

  it.each([
    ['liikkuu toisaalle', move(40.5, 60.5)], ['hyökkää', { ...move(60.5, 5.5), kind: 'attack', stance: 'fireAtWill' }], ['pysähtyy', { kind: 'stop', at: null }],
  ] as [string, Letter][])('joukko %s, mutta omistaja kuulee alkuperäisen kertomuksen', (_, letter) => {
    const run = (fake: boolean) => {
      const { a, u, c, grab } = post({ stance: 'whenAttacked', returnHome: true, then: [{ kind: 'attack', points: [{ x: 60.5, y: 30.5 }] }] });
      grab();
      if (fake) expect(forgeLetter(a.w, 1, c.id, letter)).toBe('ok');
      letGo(a, c);
      const seen: Record<string, string>[] = [];
      a.until(() => { seen.push(all(a.view(0))); return a.view(0).pending.length === 0; }, 1500);
      const v = a.view(0);
      return { a, u, seen, v };
    };
    const plain = run(false), fake = run(true);
    expect(difference(plain.seen, fake.seen)).toBeNull(); // joka askel, myös kertomuksen jälkeen: reitti, jono, loki ja asetukset
    expect(fake.v.log.map((l) => l.text).filter((t) => !t.includes('näkyy vihollisia'))).toEqual(['Viestinviejä lähti viemään käskyä.', 'Viestinviejä palasi: käsky meni perille.']);
    expect(gap(fake.u, plain.u)).toBeGreaterThan(5);
    expect(fake.u.returnHome).toBe(true);
    expect(fake.a.w.forgeries[0].delivered).toBe(true);
  });

  it('palaavan lähetin käskyä ei voi muuttaa', () => {
    const { a, c } = post();
    a.until(() => c.courier!.home, 800);
    a.command({ unitIds: [] }, 1);
    const m = mage(a, c.x - 4, c.y + 2);
    a.run(1);
    zap(a, m, 'mindControl', c);
    a.until(() => c.thrall !== null, 20);
    expect(gap(m, c)).toBeLessThan(FORGE.radius);
    expect([openLetter(a.w, 1, c.id), forgeLetter(a.w, 1, c.id, move(4, 4)), editionOf(a.w, c)]).toEqual([null, 'notPossible', null]);
  });

  // ---- Saajat ----
  /** Uhrin käsky joukoille u ja v. Hallitsijan kartalla on merkintä joukosta w, joka ei kuulu käskyyn. */
  const crowd = (spec: Partial<Parameters<Arena['command']>[0]> = {}) => {
    const a = duel('blank'), u = a.put(0, 'swordsman', 55.5, 16.5), v = a.put(0, 'archer', 55.5, 22.5), x = a.put(0, 'spearman', 34.5, 44.5), m = mage(a, 34.5, 20.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    for (const s of [u, v, x]) a.b.ghosts.get(s.id)!.stance = s.stance = 'dontAttack';
    const { marks } = a.foe.belief!.chart;
    marks.set(x.id, { id: x.id, kind: 'spearman', x: 34.5, y: 44.5, tick: 0 });
    a.command({ unitIds: [u.id, v.id], points: [{ x: 60.5, y: 30.5 }], ...spec }, 0);
    const c = a.w.units.find((q) => q.kind === 'messenger' && q.courier !== null)!;
    a.until(() => gap(c, m) < 5.5, 400);
    zap(a, m, 'mindControl', c);
    a.until(() => c.thrall !== null, 20);
    a.command({ unitIds: [c.id], points: [{ x: 35.5, y: 18.5 }] }, 1);
    a.until(() => gap(c, { x: 35.5, y: 18.5 }) < 1.5, 100);
    const back = (): void => { letGo(a, c); a.until(() => a.view(0).pending.length === 0, 3000); };
    return { a, u, v, x, m, c, marks, back };
  };

  it('lisätty joukko saa käskyn, poistettu ei, ja omistaja luulee alkuperäisen käskyn menneen perille', () => {
    const { a, u, v, x, c, back } = crowd();
    const before = { ...a.own(x)! };
    expect(forgeLetter(a.w, 1, c.id, { ...move(20.5, 60.5), recipients: [u.id, x.id] })).toBe('ok');
    expect(openLetter(a.w, 1, c.id)).toMatchObject({ unitKinds: ['swordsman', 'spearman'], recipients: [{ id: u.id, kind: 'swordsman', on: true }, { id: x.id, kind: 'spearman', on: true, added: true }, { id: v.id, kind: 'archer', on: false }] });
    back();
    a.run(60 * TPS);
    expect(gap(u, { x: 20.5, y: 60.5 })).toBeLessThan(3);
    expect(gap(x, { x: 20.5, y: 60.5 })).toBeLessThan(3);
    expect(gap(v, { x: 55.5, y: 22.5 })).toBeLessThan(1);
    // Omistaja kuulee molemmista alkuperäisistä ja näkee jousimiehen reitin alkuperäiseen paikkaan, vaikka se seisoo.
    expect(said(a, 0)).toContain('Viestinviejä palasi: käsky meni perille 2 joukolle.');
    expect(a.view(0).routes.some((r) => gap(r.stops.at(-1)!.at, { x: 60.5, y: 30.5 }) < 3)).toBe(true);
    expect(a.own(v)!.awaiting).toBe(false);
    // Lisätystä joukosta omistaja ei kuule mitään: hänen tietonsa ei muuttunut.
    expect(a.own(x)).toMatchObject({ x: before.x, y: before.y, seenAt: before.seenAt, state: before.state, missing: false, queue: [] });
    expect(a.w.forgeries[0].delivered).toBe(true);
    expect(forgeryLies(a.w, 1).join()).toMatch(/lisäsi 1 saajan ja poisti 1 saajan/);
  });

  it('väite poistetusta saajasta on sama, elipä joukko missä tahansa kunnossa', () => {
    const run = (harm: (a: Arena, v: Unit) => void) => {
      const { a, u, v, c, back } = crowd();
      forgeLetter(a.w, 1, c.id, { ...move(60.5, 30.5), recipients: [u.id] });
      harm(a, v);
      back();
      const { routes } = a.view(0), g = a.own(v)!;
      return { g: { ...g, hp: g.hp }, routes: routes.length, log: said(a, 0) };
    };
    const plain = run(() => {});
    expect(run((_, v) => { v.hp = 3; v.x += 6; v.post.x += 6; })).toEqual(plain);
    expect(plain.g.hp).toBe(STATS.archer.hp);
    expect(plain.log).toContain('Viestinviejä palasi: käsky meni perille 2 joukolle.');
  });

  it.each([
    ['liiku', {}], ['jono', { stance: 'whenAttacked', then: [{ kind: 'attack', points: [{ x: 70.5, y: 40.5 }] }] }], ['seis', { kind: 'stop', points: [] }],
    ['asetus', { kind: 'none', points: [], stance: 'fireAtWill' }], ['kotiin', { returnHome: true }],
  ] as [string, Partial<Parameters<Arena['command']>[0]>][])('omistajan tieto poistetusta saajasta on sama kuin oikean toimituksen jälkeen: %s', (_, spec) => {
    const run = (fake: boolean) => {
      const { a, u, v, c, back } = crowd(spec);
      if (fake) expect(forgeLetter(a.w, 1, c.id, { kind: 'stop', at: null, recipients: [u.id] })).toBe('ok');
      back();
      const { stance, returnHome, hold, awaiting, missing, hp, kind } = a.own(v)!, early = { stance, returnHome, hold, awaiting, missing, hp, kind };
      const path = a.view(0).routes.filter((q) => q.unitIds.includes(v.id)).map((q) => q.stops.at(-1)!.at);
      a.run(90 * TPS);
      return { early, path, end: a.own(v)!, log: said(a, 0) };
    };
    const real = run(false), claim = run(true);
    expect(claim.early).toEqual(real.early);
    expect(claim.log).toEqual(real.log);
    expect(claim.path.length).toBe(real.path.length);
    claim.path.forEach((q, i) => expect(gap(q, real.path[i])).toBeLessThan(1));
    if (spec.returnHome) return; // kotona omistaja näkee itse, ettei joukko tullutkaan
    expect(gap(claim.end, real.end)).toBeLessThan(2.5);
    expect([claim.end.state, claim.end.queue.length]).toEqual([real.end.state, real.end.queue.length]);
  });

  it('jos kaikki alkuperäiset poistetaan, lähetti väittää silti vieneensä käskyn', () => {
    const { a, u, v, x, c, back } = crowd(), at = { ux: u.x, uy: u.y, vx: v.x, vy: v.y };
    expect(forgeLetter(a.w, 1, c.id, { ...move(20.5, 60.5), recipients: [x.id] })).toBe('ok');
    back();
    expect({ ux: u.x, uy: u.y, vx: v.x, vy: v.y }).toEqual(at);
    expect(said(a, 0)).toContain('Viestinviejä palasi: käsky meni perille 2 joukolle.');
    expect([a.own(u)!.missing, a.own(v)!.missing, a.own(u)!.awaiting]).toEqual([false, false, false]);
  });

  it('lähetin väite poistetusta saajasta ei pyyhi sen ruuman kuormia omistajan tiedosta', () => {
    const { a, u, x, c, back } = crowd();
    a.b.ghosts.get(u.id)!.loads = { gold: 40, wood: 20 }; // viimeksi tiedetty ruuma (autolautta, ferry.ts)
    expect(forgeLetter(a.w, 1, c.id, { ...move(20.5, 60.5), recipients: [x.id] })).toBe('ok');
    back();
    expect(a.b.ghosts.get(u.id)!.loads).toEqual({ gold: 40, wood: 20 }); // lähetti ei käynyt luona: mitään uutta ei opittu
  });

  it('vanhentunut merkintä: lähetti etsii merkinnän luota eikä omistaja kuule mitään', () => {
    const { a, u, v, x, c, marks } = crowd();
    x.x = 10.5; x.y = 88.5; x.post = { x: 10.5, y: 88.5 }; // oikea paikka on aivan muualla
    marks.set(x.id, { id: x.id, kind: 'spearman', x: 34.5, y: 44.5, tick: 0 });
    expect(forgeLetter(a.w, 1, c.id, { ...move(20.5, 60.5), recipients: [u.id, v.id, x.id] })).toBe('ok');
    expect(c.courier!.todo.at(-1)!.at).toEqual({ x: 34.5, y: 44.5 });
    let near = Infinity;
    letGo(a, c);
    a.until(() => { near = Math.min(near, gap(c, { x: 34.5, y: 44.5 })); return a.view(0).pending.length === 0; }, 3000);
    expect(near).toBeLessThan(10);
    expect(gap(x, { x: 10.5, y: 88.5 })).toBeLessThan(1);
    expect(said(a, 0).filter((t) => t.startsWith('Viestinviejä palasi'))).toEqual(['Viestinviejä palasi: käsky meni perille 2 joukolle.']);
  });

  it('keksitty, näkymätön ja sopimaton saaja saavat saman vastauksen, eikä mana kulu', () => {
    const { a, u, v, m, c, marks } = crowd(), hidden = a.put(0, 'archer', 12.5, 85.5), king = a.me.king, own = a.put(1, 'archer', 80.5, 75.5), mana = m.mana;
    marks.set(king.id, { id: king.id, kind: 'commander', x: 15, y: 15, tick: 0 });
    marks.set(7777, { id: 7777, kind: 'messenger', x: 15, y: 15, tick: 0 });
    for (const id of [hidden.id, 987654, own.id, king.id, 7777, c.id]) {
      expect(forgeLetter(a.w, 1, c.id, { ...move(9, 9), recipients: [id] })).toBe('notPossible');
    }
    expect([m.mana, c.courier!.forged]).toEqual([mana, null]);
    expect(forgeLetter(a.w, 1, c.id, { ...move(9, 9), recipients: [u.id, hidden.id, 987654] })).toBe('ok');
    expect(c.courier!.todo.map((t) => t.id)).toEqual([u.id]);
    m.mana = 100;
    expect(forgeLetter(a.w, 1, c.id, move(9, 9))).toBe('ok'); // ilman listaa: alkuperäiset
    expect([c.courier!.todo.map((t) => t.id).sort(), c.courier!.dropped]).toEqual([[u.id, v.id].sort(), []]);
  });

  it('lisätty joukko tottelee väärennöstä, vaikka se sai uudemman käskyn, ja sen jälkeen omistajan seuraavaa', () => {
    const { a, u, x, c, back } = crowd();
    const direct = (px: number, py: number): void => receiveOrder(a.w, x, makeOrder(a.w, 0, { unitIds: [x.id], kind: 'move', points: [{ x: px, y: py }] }, [x], a.w.ground[0].slice()));
    direct(34.5, 45.5);
    forgeLetter(a.w, 1, c.id, { ...move(20.5, 60.5), recipients: [u.id, x.id] });
    back();
    a.run(20 * TPS);
    expect(gap(x, { x: 20.5, y: 60.5 })).toBeLessThan(3);
    direct(30.5, 50.5);
    a.run(20 * TPS);
    expect(gap(x, { x: 30.5, y: 50.5 })).toBeLessThan(3);
  });

  it('hallitulle joukolle tuotu käsky ei vaikuta, mutta lähetti kertoo sen menneen perille', () => {
    const { a, u } = post();
    control(a, u);
    a.until(() => a.view(0).pending.length === 0, 1500);
    expect(said(a, 0)).toEqual(['Viestinviejä lähti viemään käskyä.', 'Viestinviejä palasi: käsky meni perille.']);
    expect(gap(u, { x: 55.5, y: 16.5 })).toBeLessThan(1.5);
    expect(a.view(0).routes[0].stops.at(-1)!.at).toEqual({ x: 55.5, y: 26.5 });
  });
});

describe('keskeytynyt väärennös', () => {
  /** Hallittu yksikkö ja sorcerer kantamalla. far = sorcerer siirtyy pois, time = aika loppuu, dead = sorcerer kuolee. */
  const CAUSES = ['time', 'far', 'dead'] as const;
  type Cause = (typeof CAUSES)[number];
  const scout = () => { const a = duel(), s = a.put(0, 'scout', 50.5, 50.5), m = control(a, s); a.run(2); return { a, s, m }; };
  const cut = (a: Arena, s: Unit, m: Unit, cause: Cause): void => {
    if (cause === 'time') s.thrall!.until = a.w.tick + 1;
    else if (cause === 'far') { m.x += 20; m.post.x += 20; } else { m.hp = 0; m.dead = true; }
    a.run(2);
    expect(editionOf(a.w, s)).toBeNull();
    expect(s.thrall !== null).toBe(cause === 'far');
  };
  const EDIT = [mark('archer', 30, 30)];

  it.each(CAUSES)('%s: muutokset menevät läpi kerran, eivätkä ne maksa manaa', (cause) => {
    const { a, s, m } = scout();
    m.mana = 70;
    cut(a, s, m, cause);
    a.run(10);
    const mana = m.mana;
    expect(forgeSketch(a.w, 1, s.id, EDIT)).toBe('ok');
    expect(m.mana).toBe(mana);
    expect([...s.sketch!.marks.values()].some((k) => k.kind === 'archer' && k.x === 30)).toBe(true);
    expect(forgeSketch(a.w, 1, s.id, EDIT)).toBe(cause === 'far' ? 'far' : 'notPossible');
    expect(a.w.forgeries).toMatchObject([{ by: 1, owner: 0 }]);
    expect(forgeryLies(a.w, 1)).toHaveLength(1);
  });

  it.each(CAUSES)('%s: liian myöhään ei enää käy', (cause) => {
    const { a, s, m } = scout();
    cut(a, s, m, cause);
    a.run(GRACE);
    expect(forgeSketch(a.w, 1, s.id, EDIT)).toBe(cause === 'far' ? 'far' : 'notPossible');
    expect(a.w.forgeries).toEqual([]);
  });

  it('toinen pelaaja, koskaan hallitsematon, itse vapautettu ja kuollut yksikkö eivät käy', () => {
    const { a, s, m } = scout(), free = a.put(0, 'scout', 48.5, 50.5);
    cut(a, s, m, 'time');
    expect([forgeSketch(a.w, 0, s.id, EDIT), forgeSketch(a.w, 1, free.id, EDIT), forgeSketch(a.w, 1, 98765, EDIT), forgeLetter(a.w, 1, s.id, move(3, 3))]).toEqual(Array(4).fill('notPossible'));
    s.dead = true;
    expect(forgeSketch(a.w, 1, s.id, EDIT)).toBe('notPossible');
  });

  it('kotiin luovutettu piirros ei enää muutu', () => {
    const a = duel('blank'), s = a.put(0, 'scout', a.me.king.x + 5, a.me.king.y + 5), m = control(a, s);
    a.run(2);
    cut(a, s, m, 'time');
    if (s.pen) a.until(() => s.pen === null, GRACE - 4);
    expect(forgeSketch(a.w, 1, s.id, EDIT)).toBe('notPossible');
  });

  it.each(CAUSES)('%s: kesken jäänyt käsky muuttuu ja menee perille', (cause) => {
    const a = duel('blank'), u = a.put(0, 'swordsman', 55.5, 16.5), m = mage(a, 34.5, 20.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    u.stance = 'dontAttack';
    a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 26.5 }] }, 0);
    const c = a.w.units.find((x) => x.courier !== null)!;
    a.until(() => gap(c, m) < 5.5, 400);
    zap(a, m, 'mindControl', c);
    a.until(() => c.thrall !== null, 20);
    a.run(1);
    m.mana = 50;
    cut(a, c, m, cause);
    a.run(5);
    expect(forgeLetter(a.w, 1, c.id, move(40.5, 60.5))).toBe('ok');
    expect(forgeLetter(a.w, 1, c.id, move(3.5, 3.5))).toBe(cause === 'far' ? 'far' : 'notPossible');
    if (c.thrall) letGo(a, c);
    a.run(90 * TPS);
    expect(gap(u, { x: 40.5, y: 60.5 })).toBeLessThan(2);
    expect(a.w.forgeries[0].delivered).toBe(true);
  });

  it('jo toimitettua käskyä ei voi muuttaa', () => {
    const a = duel('blank'), u = a.put(0, 'swordsman', 45.5, 16.5), m = mage(a, 42.5, 20.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    u.stance = 'dontAttack';
    a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 26.5 }] }, 0);
    const c = a.w.units.find((x) => x.courier !== null)!;
    a.until(() => gap(c, u) < 4, 600);
    zap(a, m, 'mindControl', c);
    a.until(() => c.thrall !== null, 20);
    a.run(1);
    c.thrall!.until = a.w.tick + 1;
    a.until(() => c.courier!.home, GRACE);
    expect(forgeLetter(a.w, 1, c.id, move(3, 3))).toBe('notPossible');
  });

  it('itse vapautettu ei ole keskeytys', () => {
    const match = createMatch({ seed: 'vapautus', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] }), { world: w } = made.last as Scenario, g = match.seat(1);
    const { king } = w.players[1], s = addUnit(w, 0, 'scout', { x: king.x + 1, y: king.y }), m = addUnit(w, 1, 'sorcerer', { x: king.x, y: king.y + 1 });
    m.mana = 100;
    s.sketch = emptyChart(w.mapSize);
    receiveOrder(w, m, makeOrder(w, 1, { unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: s.id, points: [{ x: s.x, y: s.y }] }, [m], w.ground[1].slice()));
    for (let i = 0; i < 40 && !s.pen; i++) match.step();
    expect(s.pen).not.toBeNull();
    g.release(s.id);
    expect([s.thrall, g.forgeSketch(s.id, EDIT)]).toEqual([null, 'notPossible']);
  });
});

describe('valejoukot', () => {
  it('näyttää valitulta joukolta, kunnes vihollinen on kolmen ruudun päässä', () => {
    const a = duel(), d = a.put(1, 'decoy', 25.5, 15.5);
    a.me.king.stance = 'dontAttack';
    a.run(1);
    const seen = () => a.view(0).enemies.find((e) => e.id === d.id)!;
    expect(seen()).toMatchObject({ kind: 'swordsman', hp: 120, maxHp: 120 });
    d.hp = 7.5;
    Object.assign(a.foe.king, { x: 30.5, y: 15.5 }); a.foe.king.stance = 'dontAttack'; a.foe.king.post = { x: 30.5, y: 15.5 };
    a.run(1);
    a.command({ unitIds: [d.id], kind: 'none', looks: 'catapult' }, 1);
    a.run(1);
    expect(seen()).toMatchObject({ kind: 'catapult', hp: 65, maxHp: 130 });
    expect(a.own(d)).toMatchObject({ kind: 'decoy', looks: 'catapult', hp: 8, maxHp: 15 });
    a.put(0, 'worker', 25.5, 18.4);
    a.run(1);
    expect(seen()).toMatchObject({ kind: 'decoy', hp: 8, maxHp: 15 });
  });

  it('ulkoasuksi kelpaa vain oma taistelujoukko, ja kaukaiselle ei lähde lähettiä', () => {
    const a = duel('blank'), d = a.put(1, 'decoy', 78.5, 70.5), far = a.put(1, 'decoy', 30.5, 70.5), u = a.put(1, 'archer', 79.5, 70.5);
    a.run(1);
    for (const looks of ['commander', 'worker', 'giant', 'toString', 'minicommander'] as UnitKind[]) a.command({ unitIds: [d.id, far.id, u.id], kind: 'none', looks }, 1); // pelaaja 1 on Noble
    expect([d.looks, far.looks, u.looks]).toEqual(['swordsman', 'swordsman', null]);
    a.command({ unitIds: [d.id, far.id, u.id], kind: 'none', looks: 'mole' }, 1);
    expect([d.looks, far.looks, u.looks]).toEqual(['mole', 'swordsman', null]);
    expect([a.view(1).pending, said(a, 1)]).toEqual([[], []]);
  });

  it('scout piirtää sen oikein vain läheltä, ja kerran tunnistettu pysyy tunnistettuna', () => {
    const a = duel('blank'), d = a.put(1, 'decoy', 50.5, 50.5), s = a.put(0, 'scout', 45.5, 50.5);
    a.run(6);
    expect(s.sketch!.marks.get(d.id)!.kind).toBe('swordsman');
    Object.assign(s, { x: 48.5 }); a.run(6);
    expect(s.sketch!.marks.get(d.id)!.kind).toBe('decoy');
    Object.assign(s, { x: 44.5 }); s.post = { x: 44.5, y: 50.5 }; a.run(6);
    expect(s.sketch!.marks.get(d.id)!.kind).toBe('decoy');
  });

  it('kelpaa kohteeksi kuin aseistettu, mutta tunnistettuna vasta aseistettujen jälkeen', () => {
    const run = (close: boolean): number => {
      const a = duel(), d = a.put(1, 'decoy', 50.5, 50.5), real = a.put(1, 'swordsman', 49.5, 46), archer = a.put(0, 'archer', 45.5, 49.5);
      d.hp = 1e6; real.hp = 1e6; real.stance = 'dontAttack'; real.rooted = true;
      if (close) a.put(0, 'worker', 52.5, 51.5).rooted = true;
      a.run(2);
      a.until(() => archer.target !== 0, 40);
      return archer.target === d.id ? 1 : 0;
    };
    expect([run(false), run(true)]).toEqual([1, 0]);
  });

  it('mind control menee hukkaan, ja vain loitsija saa tietää miksi', () => {
    const a = duel(), d = a.put(0, 'decoy', 50.5, 50.5), m = mage(a, 60.5, 50.5);
    Object.assign(a.foe.king, { x: 58.5, y: 52.5 }); a.foe.king.post = { x: 58.5, y: 52.5 }; a.foe.king.stance = 'dontAttack';
    a.run(1);
    expect(a.view(1).enemies.map((e) => e.kind)).toEqual(['swordsman']);
    zap(a, m, 'mindControl', d);
    a.until(() => m.current === null, 200);
    a.run(1);
    expect([d.thrall, m.mana < 30]).toEqual([null, true]);
    expect([said(a, 1), said(a, 0)]).toEqual([['Mielenhallinta ei tehonnut: kohde on valejoukko.'], []]);
  });

  it('enintään 12 pelaajaa kohti, ja raja lasketaan siitä, mitä pelaaja tietää', () => {
    const a = duel('blank'), shop = a.raise('workshop', 24, 14, 0);
    a.me.gold = a.me.wood = 5000;
    const far = Array.from({ length: DECOY_MAX - 1 }, (_, i) => a.put(0, 'decoy', 50.5 + i, 70.5));
    expect(train(a.w, 0, shop.id, 'decoy', 0)).toBe('ok');
    expect(train(a.w, 0, shop.id, 'decoy', 0)).toBe('limit');
    for (const u of far) { u.hp = 0; u.dead = true; }
    a.run(2);
    expect(train(a.w, 0, shop.id, 'decoy', 0)).toBe('limit'); // kaukaisen kuolema ei näy tästäkään
  });
});

describe('paljastus', () => {
  it('kertoo kaikkien väärennökset lauseina katsojan kannalta, saman piirroksen muutokset yhtenä', () => {
    const a = duel('blank', river), s = a.put(0, 'scout', 36.5, 41.5);
    a.run(6);
    const m = control(a, s, { x: 32.5, y: 41.5 });
    const real = a.put(0, 'scout', 60.5, 20.5);
    expect(real.thrall).toBeNull();
    a.run(1);
    const old = { id: 1234, kind: 'cavalry', x: 70.5, y: 10.5, tick: 1 } as const;
    s.sketch!.marks.set(old.id, { ...old });
    forgeSketch(a.w, 1, s.id, [mark('archer', 60.5, 60.5), mark('archer', 61.5, 60.5), mark('swordsman', 62.5, 60.5)]);
    a.run(10);
    const ids = [...sketchOf(a, s).marks.keys()];
    forgeSketch(a.w, 1, s.id, [{ type: 'removeMark', id: ids.at(-1)! }, { type: 'removeMark', id: old.id }, { type: 'terrain', tile: idx(40, 10), value: T.BRIDGE }, { type: 'terrain', tile: idx(41, 10), value: T.BRIDGE }, { type: 'addBuilding', kind: 'main', x: 60, y: 50 }]);
    const what = 'siihen lisättiin 2 jousimiestä ja 1 päärakennus, siitä poistettiin 1 ratsumies ja maastoa muutettiin (2 ruutua siltaa), mutta piirros ei ehtinyt perille.';
    expect(forgeryLies(a.w, 0)).toEqual([`0:00 Vihollinen väärensi tiedustelijasi piirroksen: ${what}`]);
    expect(forgeryLies(a.w, 1)).toEqual([`0:00 Väärensit vihollisen tiedustelijan piirroksen: ${what}`]);
    letGo(a, s);
    a.until(() => said(a, 0).length > 0, 900);
    expect(forgeryLies(a.w, 0)[0]).toMatch(/\(2 ruutua siltaa\)\.$/);
    // Kokonaan kumottu väärennös ei ole väärennös.
    m.mana = 100;
    control(a, s);
    forgeSketch(a.w, 1, s.id, [mark('archer', 60.5, 60.5)]);
    forgeSketch(a.w, 1, s.id, [{ type: 'removeMark', id: [...sketchOf(a, s).marks.values()].find((x) => x.x === 60.5)!.id }]);
    expect(forgeryLies(a.w, 0)).toHaveLength(1);
  });

  it('kartalla näkyvät lisätyt ja kumitetut oikealla lajilla, maasto ja rakennukset, myös verkon yli ja tallennetusta kuvasta', () => {
    const a = duel('blank', river), s = a.put(0, 'scout', 36.5, 41.5);
    a.run(6);
    control(a, s, { x: 32.5, y: 41.5 });
    s.sketch!.marks.set(1234, { id: 1234, kind: 'cavalry', x: 70.5, y: 10.5, tick: 1 });
    s.sketch!.buildings.set(1235, { id: 1235, kind: 'farm', x: 72, y: 20, size: 2, tick: 1 });
    expect(forgeSketch(a.w, 1, s.id, [
      mark('archer', 60.5, 60.5), { type: 'removeMark', id: 1234 }, { type: 'removeBuilding', id: 1235 },
      { type: 'terrain', tile: idx(40, 10), value: T.FOREST }, { type: 'addBuilding', kind: 'main', x: 60, y: 50 },
    ])).toBe('ok');
    const { faction } = a.w.players[1], seen = unpack(pack(revealOf(a.s, 0))) as RevealView;
    expect(seen.fakes).toEqual([{
      by: 1, delivered: false, tiles: [idx(40, 10), T.FOREST],
      units: [{ kind: 'archer', x: 60.5, y: 60.5, faction }], goneUnits: [{ kind: 'cavalry', x: 70.5, y: 10.5, faction }],
      houses: [expect.objectContaining({ kind: 'main', x: 60, y: 50, faction })], goneHouses: [{ kind: 'farm', x: 72, y: 20, size: 2, faction }],
    }]);
    expect(seen.fakes).toHaveLength(seen.lies.length);
    expect(revealOf(a.s, 1).fakes![0]!.by).toBe(0); // omassa näkymässä tekijä on oma puoli
    const copy: { list: typeof a.w.forgeries } = { list: [] };
    openImage(takeImage([{ list: a.w.forgeries }]), [copy]);
    expect(copy.list).toEqual(a.w.forgeries);
    letGo(a, s);
    a.until(() => said(a, 0).length > 0, 900);
    expect(revealOf(a.s, 0).fakes![0]!.delivered).toBe(true);
  });

  it('kuuluu ottelun totuuteen, ja luovuttaminen päättää ottelun tavallisesti', () => {
    const m = createMatch({ seed: 'luovutus', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
    for (let i = 0; i < 20; i++) m.step();
    m.resign(1);
    expect([m.over, m.seat(0).view().result]).toEqual([false, null]);
    m.step();
    expect([m.over, m.seat(0).view().result, m.seat(1).view().result]).toEqual([true, 'won', 'lost']);
    expect(m.seat(0).reveal().lies).toEqual([]);
    expect([m.seat(0).openSketch(1), m.seat(0).forgeSketch(1, []), m.seat(0).openLetter(1), m.seat(0).forgeLetter(1, move(1, 1))]).toEqual([null, 'notPossible', null, 'notPossible']);
    m.resign(0);
    expect(m.seat(0).view().result).toBe('won');
  });
});
