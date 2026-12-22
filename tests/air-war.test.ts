// Ilmasota (SAARISTO_JA_ILMASOTA.md, vaihe 4): Air complex, hävittäjä, pommittaja, ilmakuljetus, rocket tower ja kuljetukset.
import { describe, expect, it } from 'vitest';
import { parseClientMessage, type ClientMessage } from '../src/net/protocol';
import { syncHoldings } from '../src/sim/belief';
import { canTrain, missingFor, train } from '../src/sim/buildings';
import { BUILDINGS, FACTIONS, ROCKET_UPGRADE, TRAINING, TRANSPORT_SLOTS, canBoard, cargoSize, trainInfo } from '../src/sim/data';
import { BOARD_REACH, capturable, freeSlots } from '../src/sim/transport';
import { T, TPS, idx, type ProductKind, type UnitKind } from '../src/sim/types';
import { STATS, TOWERS, layerOf } from '../src/sim/units';
import type { Building, Unit } from '../src/sim/world';
import { DUEL, FOUR, arena, gap, river, type Arena, type Seats } from './arena';

const rich = (a: Arena): void => { a.me.gold = 20000; a.me.wood = 20000; };
const buy = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
/** Vihollinen, joka ei taistele, liiku eikä kuole. */
const dummy = (a: Arena, kind: UnitKind, x: number, y: number): Unit => { const u = a.put(1, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; u.hp = 1e6; return u; };
/** Siirtää kuninkaan paikalleen, jotta lähellä olevat tottelevat heti. */
const kingAt = (a: Arena, x: number, y: number, id: 0 | 1 = 0): void => {
  const k = a.w.players[id].king;
  Object.assign(k, { x, y, px: x, py: y }); k.post = { x, y }; k.stance = 'dontAttack';
  a.run(1);
};
/** Kenttä, jonka kuningas seisoo kohdassa (32.5, 31.5). */
const field = (...args: Parameters<typeof arena>): Arena => { const a = arena(...args); kingAt(a, 32.5, 31.5); return a; };
const board = (a: Arena, us: Unit[], carrier: Unit, append = false): void =>
  a.command({ unitIds: us.map((u) => u.id), kind: 'board', targetId: carrier.id, points: [{ x: carrier.x, y: carrier.y }], ...(append ? { append } : {}) });
const unload = (a: Arena, carrier: Unit, x: number, y: number, append = false): void =>
  a.command({ unitIds: [carrier.id], kind: 'unload', points: [{ x, y }], ...(append ? { append } : {}) });

describe('Air complex ja ilmajoukot', () => {
  it('Air complex vaatii fortressin, sahan ja sepän, ja sen tuotteet ovat suunnitelman mukaiset', () => {
    expect(BUILDINGS.airComplex).toMatchObject({ size: 3, cost: { gold: 300, wood: 250 }, seconds: 60, hp: 900, requires: ['fortress', 'lumberMill', 'blacksmith'] });
    expect(BUILDINGS.airComplex.makes).toEqual(['fighter', 'bomber', 'airTransport', 'flyingWagon', 'griffinRider', 'scoutPlane']);
    expect(BUILDINGS.workshop.makes).not.toContain('flyingWagon');
    expect(TRAINING.fighter).toMatchObject({ cost: { gold: 150, wood: 80 }, food: 3, seconds: 24 });
    expect(TRAINING.bomber).toMatchObject({ cost: { gold: 260, wood: 180 }, food: 4, seconds: 40 });
    expect(TRAINING.airTransport).toMatchObject({ cost: { gold: 180, wood: 120 }, food: 2, seconds: 30 });
    expect(TRAINING.flyingWagon).toMatchObject({ cost: { gold: 350, wood: 250 }, food: 6, faction: 'brute' });
    expect(STATS.fighter).toMatchObject({ hp: 220, speed: 4.0 / TPS });
    expect(STATS.fighter.weapon).toMatchObject({ dmgMin: 16, dmgMax: 21, range: 4.5, hits: ['air'], building: 0 });
    expect(STATS.bomber).toMatchObject({ hp: 240, speed: 2.2 / TPS });
    expect(STATS.bomber.weapon).toMatchObject({ dmgMin: 40, dmgMax: 55, range: 1.5, splash: 1.25, outside: 0.5, building: 2 });
    expect(STATS.bomber.weapon!.hits).not.toContain('air');
    expect(STATS.airTransport).toMatchObject({ hp: 100, speed: 2.6 / TPS, weapon: null });

    const a = arena();
    rich(a);
    expect(missingFor(a.w, 0, 'airComplex')).toBe('fortress');
    a.raise('fortress', 26, 14);
    expect(missingFor(a.w, 0, 'airComplex')).toBe('lumberMill');
    a.raise('lumberMill', 26, 20);
    expect(missingFor(a.w, 0, 'airComplex')).toBe('blacksmith');
    a.raise('barracks', 30, 20);
    a.raise('blacksmith', 34, 20);
    expect(missingFor(a.w, 0, 'airComplex')).toBeNull();
  });

  it('ilmakuljetuksella on tasan 100 hp kummallakin puolella, muihin lentokoneisiin puolen kerroin vaikuttaa', () => {
    for (const faction of ['brute', 'noble'] as const) {
      const a = arena('true', undefined, undefined, { faction });
      expect(a.me.power.airTransport.hp, faction).toBe(100);
      expect(a.me.power.bomber.hp, faction).toBe(Math.round(STATS.bomber.hp * FACTIONS[faction].hp));
    }
  });

  it('molemmat puolet tekevät hävittäjiä, pommittajia ja kuljetuksia, lentävän vaunun vain Brute ja ilman sahavaatimusta', () => {
    for (const faction of ['brute', 'noble'] as const) {
      const a = arena('true', undefined, undefined, { faction });
      rich(a);
      a.me.research.push('explosives');
      a.raise('farm', 30, 30); a.raise('farm', 33, 30); a.raise('farm', 36, 30);
      const air = a.raise('airComplex', 24, 24), ws = a.raise('workshop', 30, 24);
      for (const k of ['fighter', 'bomber', 'airTransport'] as const) expect(canTrain(a.w, 0, air.id, k, 0), `${faction} ${k}`).toBe('ok');
      expect(canTrain(a.w, 0, air.id, 'flyingWagon', 0)).toBe(faction === 'brute' ? 'ok' : 'notPossible');
      expect(canTrain(a.w, 0, ws.id, 'flyingWagon', 0)).toBe('notPossible');
      expect(trainInfo('flyingWagon', faction).requires ?? []).not.toContain('lumberMill');
    }
    const a = arena();
    rich(a);
    a.raise('farm', 30, 30); a.raise('farm', 33, 30);
    const air = a.raise('airComplex', 24, 24);
    expect(buy(a, air, 'fighter')).toBe('ok');
    a.until(() => a.w.units.some((u) => u.owner === 0 && u.kind === 'fighter'), 40 * TPS);
  });

  it('kaikki ilmajoukot leijuvat rajatta: ne eivät putoa eivätkä kulu', () => {
    const a = field();
    const us = (['fighter', 'bomber', 'airTransport', 'flyingWagon'] as const).map((k, i) => a.put(0, k, 30.5 + i * 3, 30.5));
    a.run(60 * TPS);
    for (const u of us) { expect(u.dead).toBe(false); expect(u.hp).toBe(STATS[u.kind].hp); expect(layerOf(u)).toBe('air'); }
  });
});

describe('maalikerrokset', () => {
  it('hävittäjä ampuu vain lentäviä: ei maajoukkoja eikä rakennuksia', () => {
    const a = field();
    const f = a.put(0, 'fighter', 30.5, 30.5);
    const sw = dummy(a, 'swordsman', 33.5, 30.5), farm = a.raise('farm', 30, 26, 1), farmHp = farm.hp;
    a.run(5 * TPS);
    expect(sw.hp).toBe(1e6);
    a.command({ unitIds: [f.id], kind: 'attack', points: [{ x: 31, y: 27 }], targetId: farm.id });
    a.run(5 * TPS);
    expect(farm.hp).toBe(farmHp);
    const wagon = dummy(a, 'bomber', 31.5, 32.5);
    a.run(3 * TPS);
    expect(wagon.hp).toBeLessThan(1e6);
  });

  it('maajoukoista hävittäjään osuu jousimies muttei miekkamies', () => {
    const a = field();
    a.put(0, 'swordsman', 30.5, 30.5);
    const f1 = dummy(a, 'fighter', 31.5, 30.5);
    a.run(4 * TPS);
    expect(f1.hp).toBe(1e6);
    a.put(0, 'archer', 30.5, 34.5);
    const f2 = dummy(a, 'fighter', 33.5, 34.5);
    a.run(4 * TPS);
    expect(f2.hp).toBeLessThan(1e6);
  });

  it('pommittaja osuu maajoukkoihin ja kaksinkertaisesti rakennuksiin, mutta ei lentäviin', () => {
    const a = field();
    const bmb = a.put(0, 'bomber', 26.5, 26.5);
    const flier = dummy(a, 'fighter', 27.0, 26.5);
    a.run(6 * TPS);
    expect(flier.hp).toBe(1e6);
    const sw = dummy(a, 'archer', 27.0, 26.5);
    a.until(() => sw.hp < 1e6, 10 * TPS);
    expect(flier.hp).toBe(1e6);
    // Rakennusvahinko on aseen kerroin kertaa isku.
    sw.dead = true; sw.hp = 0;
    const farm = a.raise('farm', 34, 24, 1), hp = farm.hp;
    a.command({ unitIds: [bmb.id], kind: 'attack', points: [{ x: 35, y: 25 }], targetId: farm.id });
    a.until(() => farm.hp < hp, 20 * TPS);
    const lost = hp - farm.hp, w = STATS.bomber.weapon!;
    expect(lost).toBeGreaterThanOrEqual(w.dmgMin * 2 * 0.5);
    expect(lost).toBeLessThanOrEqual(w.dmgMax * 2 + 1);
  });

  it('rocket tower on archer towerin vaihtoehtoinen päivitys fortressista: se ampuu vain lentäviä', () => {
    const a = field();
    rich(a);
    const tower = a.raise('archerTower', 40, 40);
    expect(BUILDINGS.archerTower.makes).toEqual(['cannonTower', 'rocketTower']);
    expect(buy(a, tower, 'rocketTower')).toBe('requires');
    a.raise('fortress', 26, 14);
    expect(missingFor(a.w, 0, 'rocketTower')).toBeNull();
    expect(missingFor(a.w, 0, 'cannonTower')).not.toBeNull(); // tykkitorni vaatii yhä castlen
    expect(buy(a, tower, 'rocketTower')).toBe('ok');
    expect(buy(a, tower, 'cannonTower')).toBe('limit'); // vain toinen
    expect(a.me.gold).toBe(20000 - ROCKET_UPGRADE.cost.gold);
    a.run(ROCKET_UPGRADE.seconds * TPS + 1);
    expect(tower.kind).toBe('rocketTower');
    expect(tower.maxHp).toBe(700);
    expect(TOWERS.rocketTower).toMatchObject({ dmgMin: 34, dmgMax: 47, range: 9, splash: 1.8, hits: ['air'] });
    expect(canTrain(a.w, 0, tower.id, 'cannonTower', 0)).toBe('notPossible');

    const ground = dummy(a, 'swordsman', 45.5, 41.0);
    a.run(5 * TPS);
    expect(ground.hp).toBe(1e6);
    const flier = dummy(a, 'airTransport', 45.5, 41.0);
    a.run(5 * TPS);
    expect(flier.hp).toBeLessThan(1e6);
    expect(ground.hp).toBe(1e6); // räjähdys ei osu maassa oleviin
  });
});

describe('kuljetukset', () => {
  it('kyytiin nousu ja purku: matkustajat kulkevat mukana, eivät näy vihollisille eikä niihin osu', () => {
    const a = field('true', undefined, undefined, { seats: DUEL });
    kingAt(a, 50.5, 37.5, 1);
    const c = a.put(0, 'airTransport', 30.5, 30.5);
    const us = [a.put(0, 'swordsman', 26.5, 30.5), a.put(0, 'worker', 26.5, 32.5), a.put(0, 'archer', 27.5, 28.5)];
    board(a, us, c);
    a.until(() => us.every((u) => u.aboard === c.id), 20 * TPS);
    expect(c.cargo.sort()).toEqual(us.map((u) => u.id).sort());
    expect(freeSlots(a.w, c)).toBe(TRANSPORT_SLOTS.airTransport! - 3);
    expect(a.own(us[0])!.aboard).toBe(c.id);
    expect(a.own(c)!.cargo).toHaveLength(3);

    // Lento: matkustajat ovat kuljetuksen kohdalla, eikä vihollinen näe niitä eikä osu niihin.
    unload(a, c, 60.5, 30.5);
    const foeArcher = a.put(1, 'archer', 47.5, 33.5);
    foeArcher.rooted = true;
    a.until(() => gap(c, { x: 46, y: 31 }) < 2, 20 * TPS);
    for (const u of us) { expect(u.x).toBe(c.x); expect(u.y).toBe(c.y); expect(layerOf(u)).toBe('carried'); }
    const seen = a.view(1).enemies.map((e) => e.id);
    expect(seen).toContain(c.id);
    for (const u of us) expect(seen).not.toContain(u.id);
    a.until(() => c.cargo.length === 0, 30 * TPS);
    for (const u of us) {
      expect(u.aboard).toBe(0);
      expect(u.hp).toBe(STATS[u.kind].hp);
      expect(gap(u, { x: 60.5, y: 30.5 })).toBeLessThan(4);
      expect(a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))]).not.toBe(T.WATER);
    }
  });

  it('kymmenen paikkaa, jättiläinen vie kaksi: täyteen ei mahdu, lähetti ja lentävät eivät nouse', () => {
    expect([cargoSize('giant'), cargoSize('swordsman')]).toEqual([2, 1]);
    expect([canBoard('messenger'), canBoard('fighter'), canBoard('airTransport'), canBoard('commander'), canBoard('spy'), canBoard('worker')]).toEqual([false, false, false, true, true, true]);
    const a = field();
    const c = a.put(0, 'airTransport', 30.5, 30.5);
    const giants = Array.from({ length: 4 }, (_, i) => a.put(0, 'giant', 25.5, 26.5 + i * 2));
    const sw = Array.from({ length: 3 }, (_, i) => a.put(0, 'swordsman', 35.5, 27.5 + i * 2));
    board(a, [...giants, ...sw], c);
    a.run(20 * TPS);
    const aboard = [...giants, ...sw].filter((u) => u.aboard === c.id);
    expect(aboard.reduce((n, u) => n + cargoSize(u.kind), 0)).toBeLessThanOrEqual(10);
    const left = [...giants, ...sw].filter((u) => u.aboard === 0);
    expect(left.length).toBeGreaterThan(0);
    for (const u of left) { expect(cargoSize(u.kind)).toBeGreaterThan(freeSlots(a.w, c)); expect(u.current).toBeNull(); expect(u.dead).toBe(false); }

    const m = a.put(0, 'messenger', 30.5, 33.5);
    board(a, [m], c);
    a.run(3 * TPS);
    expect(m.aboard).toBe(0);
  });

  it('jonoon lisätty nousu ja purku (Shift): jonon loput jatkuvat purun jälkeen', () => {
    const a = field();
    const c = a.put(0, 'airTransport', 40.5, 30.5);
    const sw = a.put(0, 'swordsman', 26.5, 30.5);
    // Ensin kävely, sitten kyytiin, sitten jonoon jäävä liike perillä.
    a.command({ unitIds: [sw.id], kind: 'move', points: [{ x: 30.5, y: 34.5 }] });
    board(a, [sw], c, true);
    a.command({ unitIds: [sw.id], kind: 'move', points: [{ x: 70.5, y: 40.5 }], append: true });
    // Kuljetus odottaa, lentää ja purkaa.
    a.until(() => sw.aboard === c.id, 30 * TPS);
    expect(sw.queue.map((s) => s.kind)).toEqual(['move']);
    a.command({ unitIds: [c.id], kind: 'move', points: [{ x: 50.5, y: 36.5 }] });
    unload(a, c, 66.5, 40.5, true);
    a.until(() => sw.aboard === 0, 40 * TPS);
    expect(gap(c, { x: 66.5, y: 40.5 })).toBeLessThan(1.5);
    a.until(() => gap(sw, { x: 70.5, y: 40.5 }) < 1, 20 * TPS);
  });

  it('kyydissä saatu käsky odottaa ja alkaa purun jälkeen', () => {
    const a = field();
    const c = a.put(0, 'airTransport', 30.5, 30.5);
    const king = a.me.king, sw = a.put(0, 'swordsman', 29.5, 30.5);
    board(a, [sw], c);
    a.until(() => sw.aboard === c.id, 10 * TPS);
    a.command({ unitIds: [sw.id], kind: 'move', points: [{ x: 20.5, y: 40.5 }] });
    a.run(2 * TPS);
    expect(sw.x).toBe(c.x);
    expect(sw.queue.length + (sw.current ? 1 : 0)).toBeGreaterThan(0);
    expect(gap(king, c)).toBeLessThan(20);
    unload(a, c, 34.5, 34.5);
    a.until(() => sw.aboard === 0, 20 * TPS);
    a.until(() => gap(sw, { x: 20.5, y: 40.5 }) < 1, 20 * TPS);
  });

  it('veden yllä tuhoutuvan kuljetuksen matkustajat kuolevat, ja kyydissä oleva kuningas häviää ottelun', () => {
    const a = field('true', river);
    const c = a.put(0, 'airTransport', 30.5, 30.5);
    const sw = a.put(0, 'swordsman', 29.5, 33.5), king = a.me.king;
    board(a, [sw, king], c);
    a.until(() => sw.aboard === c.id && king.aboard === c.id, 20 * TPS);
    a.run(5);
    expect(a.result).toBeNull();
    Object.assign(c, { x: 41.5, px: 41.5, y: 30.5, py: 30.5, goal: null }); // joen yllä
    a.run(1);
    c.hp = 0; c.dead = true;
    a.run(2);
    expect(sw.dead).toBe(true);
    expect(king.dead).toBe(true);
    expect(c.cargo).toEqual([]);
    expect(a.result).toBe('lost');
  });

  it('maan yllä putoavan ilmakuljetuksen matkustajat menettävät 60 % enimmäiskunnostaan, henkiin jääneet sirotellaan ja tainnutetaan 10 s', () => {
    const a = field();
    const c = a.put(0, 'airTransport', 30.5, 30.5);
    const sw = a.put(0, 'swordsman', 29.5, 31.5), arch = a.put(0, 'archer', 30.5, 32.5), wk = a.put(0, 'worker', 31.5, 31.5);
    board(a, [sw, arch, wk], c);
    a.until(() => [sw, arch, wk].every((u) => u.aboard === c.id), 20 * TPS);
    a.command({ unitIds: [sw.id], kind: 'move', points: [{ x: 22.5, y: 30.5 }] }); // odottaa kyydissä
    a.run(2);
    const max = (u: Unit): number => a.me.power[u.kind].hp;
    wk.hp = max(wk) * 0.55;                     // alle 60 %: kuolee
    arch.stunUntil = a.w.tick + 30 * TPS;       // pidempi tainnutus jää voimaan
    sw.stunUntil = a.w.tick + 2 * TPS;          // lyhyempi pitenee
    const lostBefore = a.b.log.filter((l) => l.msg?.k === 'unitLost').length;
    c.hp = 0; c.dead = true;
    a.run(1);
    const at = a.w.tick;
    expect(wk.dead).toBe(true);
    for (const u of [sw, arch]) {
      expect(u.dead).toBe(false);
      expect(u.aboard).toBe(0);
      expect(u.hp).toBeCloseTo(max(u) * 0.4, 0); // askeleen passiivinen paraneminen mukana
      expect(gap(u, c)).toBeLessThan(4);
      expect(a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))]).not.toBe(T.WATER);
      expect(a.w.byId.get(u.id)).toBe(u);
    }
    expect(Math.floor(sw.x) !== Math.floor(arch.x) || Math.floor(sw.y) !== Math.floor(arch.y)).toBe(true); // eri ruuduissa
    expect(sw.stunUntil).toBe(at + 10 * TPS);
    expect(arch.stunUntil).toBe(at - 1 + 30 * TPS);
    expect(a.own(sw)?.aboard).toBeFalsy();
    expect(a.own(sw)?.stunned).toBe(true);
    // Vain kuollut kerrotaan menetettynä.
    expect(a.b.log.filter((l) => l.msg?.k === 'unitLost').map((l) => (l.msg as { kind: UnitKind }).kind).slice(lostBefore).sort()).toEqual(['airTransport', 'worker']);
    // Tainnutettu ei liiku, vaikka kyydissä saatu käsky odottaa. Sen jälkeen käsky jatkuu.
    const still = { x: sw.x, y: sw.y };
    a.run(10 * TPS - 3);
    expect(gap(sw, still)).toBe(0);
    a.until(() => gap(sw, { x: 22.5, y: 30.5 }) < 1, 20 * TPS);
  });

  it('kyydissä oleva kuningas tuo käskyalueen kuljetuksen ympärille', () => {
    const a = field();
    const c = a.put(0, 'airTransport', 30.5, 30.5), king = a.me.king;
    const far = a.put(0, 'swordsman', 60.5, 60.5);
    a.run(TPS);
    expect(a.own(far)!.live).toBe(false);
    board(a, [king], c);
    a.until(() => king.aboard === c.id, 20 * TPS);
    a.command({ unitIds: [c.id], kind: 'move', points: [{ x: 57.5, y: 58.5 }] });
    a.until(() => gap(c, { x: 57.5, y: 58.5 }) < 1, 40 * TPS);
    a.run(2);
    expect(king.x).toBe(c.x);
    expect(a.own(far)!.live).toBe(true);
    // Käsky menee perille heti ilman lähettiä.
    a.command({ unitIds: [far.id], kind: 'move', points: [{ x: 64.5, y: 60.5 }] });
    a.run(1);
    expect(far.current).not.toBeNull();
  });

  it('kuljetusta, jossa on joukkoja, ei voi ottaa hallintaan, eikä kyydissä olevaan voi loitsia', () => {
    const a = field('true', undefined, undefined, { seats: DUEL });
    kingAt(a, 36.5, 34.5, 1);
    const c = a.put(0, 'airTransport', 30.5, 30.5), sw = a.put(0, 'swordsman', 29.5, 30.5);
    expect(capturable(c)).toBe(true);
    board(a, [sw], c);
    a.until(() => sw.aboard === c.id, 10 * TPS);
    expect(capturable(c)).toBe(false);
    const m = a.put(1, 'sorcerer', 34.5, 30.5);
    m.mana = 100;
    a.run(1);
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: c.id }, 1);
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: sw.id, append: true }, 1);
    a.run(5 * TPS);
    expect(c.thrall).toBeNull();
    expect(sw.thrall).toBeNull();
    expect(m.mana).toBeGreaterThanOrEqual(100);
  });

  it('kuljetus ei voi purkaa veden yllä: matkustajat jäävät kyytiin', () => {
    const water = (t: Uint8Array): void => { for (let y = 40; y < 60; y++) for (let x = 40; x < 60; x++) t[idx(x, y)] = T.WATER; };
    const a = field('true', water);
    const c = a.put(0, 'airTransport', 30.5, 30.5), sw = a.put(0, 'swordsman', 29.5, 30.5);
    board(a, [sw], c);
    a.until(() => sw.aboard === c.id, 10 * TPS);
    unload(a, c, 50.5, 50.5);
    unload(a, c, 38.5, 50.5, true);
    a.until(() => gap(c, { x: 50.5, y: 50.5 }) < 1.5, 40 * TPS);
    expect(sw.aboard).toBe(c.id);
    a.until(() => sw.aboard === 0, 20 * TPS);
    expect(gap(c, { x: 38.5, y: 50.5 })).toBeLessThan(1.5);
    expect(a.w.ground[0][idx(Math.floor(sw.x), Math.floor(sw.y))]).not.toBe(T.WATER);
  });

  it('nousija kävelee liikkuvan kuljetuksen perään', () => {
    const a = field();
    const c = a.put(0, 'airTransport', 30.5, 30.5), sw = a.put(0, 'swordsman', 24.5, 30.5);
    a.command({ unitIds: [c.id], kind: 'move', points: [{ x: 40.5, y: 36.5 }] });
    board(a, [sw], c);
    a.until(() => sw.aboard === c.id, 30 * TPS);
    expect(gap(c, { x: 40.5, y: 36.5 })).toBeLessThan(BOARD_REACH + 8);
  });

  it('jo kyydissä oleva ei nouse takaisin purun jälkeen, kun ryhmä käsketään samaan kuljetukseen; jonossa myöhempi nousu säilyy', () => {
    const a = field();
    const c = a.put(0, 'airTransport', 30.5, 30.5);
    const first = a.put(0, 'swordsman', 28.5, 30.5), second = a.put(0, 'swordsman', 28.5, 32.5);
    board(a, [first], c);
    a.until(() => first.aboard === c.id, 20 * TPS);
    // Ryhmävalinta säilyy: sama valinta käsketään kyytiin, kun toinen on vielä maassa.
    board(a, [first, second], c);
    a.until(() => second.aboard === c.id, 20 * TPS);
    expect(first.queue).toEqual([]);
    unload(a, c, 40.5, 30.5);
    a.until(() => c.cargo.length === 0, 30 * TPS);
    a.run(5 * TPS);
    expect(first.aboard).toBe(0);
    expect(second.aboard).toBe(0);
    expect(c.cargo).toEqual([]);

    // Kyydissä jonoon lisätty kävely ja sen jälkeinen nousu ovat oikea suunnitelma: ne tehdään purun jälkeen.
    board(a, [first], c);
    a.until(() => first.aboard === c.id, 20 * TPS);
    a.command({ unitIds: [first.id], kind: 'move', points: [{ x: 44.5, y: 34.5 }], append: true });
    board(a, [first], c, true);
    expect(first.queue.map((s) => s.kind)).toEqual(['move', 'board']);
    unload(a, c, 36.5, 30.5);
    a.until(() => first.aboard === 0, 30 * TPS);
    a.until(() => first.aboard === c.id, 30 * TPS);
  });

  it('2 vs. 2: kyydissä kaatunut kuningas ei päätä ottelua, ja omaisuus jää pelaajalle', () => {
    const a = field('true', undefined, undefined, { seats: FOUR });
    const c = a.put(0, 'airTransport', 30.5, 30.5), king = a.me.king;
    board(a, [king], c);
    a.until(() => king.aboard === c.id, 20 * TPS);
    king.hp = a.me.power.commander.hp * 0.5; // maan yllä alle 60 %:n kunnolla putoamista ei kestä
    c.hp = 0; c.dead = true;
    a.run(2);
    expect(king.dead).toBe(true);
    expect(a.me.heir).toBeNull();
    expect(a.w.buildings.some((b) => b.owner === 0)).toBe(true);
    expect(a.result).toBeNull();
  });

  it('FFA: kyydissä kaatunut kuningas pudottaa pelaajan, ja muut jatkavat', () => {
    const THREE: Seats = [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }, { team: 2, base: { x: 80.5, y: 15.5 } }];
    const a = field('true', undefined, undefined, { seats: THREE });
    const c = a.put(0, 'airTransport', 30.5, 30.5), king = a.me.king, sw = a.put(0, 'swordsman', 29.5, 32.5);
    board(a, [king, sw], c);
    a.until(() => king.aboard === c.id && sw.aboard === c.id, 20 * TPS);
    king.hp = a.me.power.commander.hp * 0.5; // maan yllä alle 60 %:n kunnolla putoamista ei kestä
    c.hp = 0; c.dead = true;
    a.run(2);
    expect(king.dead).toBe(true);
    expect(a.me.eliminated).toBe(true);
    expect(a.w.units.some((u) => u.owner === 0)).toBe(false);
    expect(a.result).toBe('lost');
    expect(a.w.players.filter((p) => !p.king.dead)).toHaveLength(2);
  });
});

describe('protokolla ja determinismi', () => {
  it('board- ja unload-käskyt kulkevat verkon yli muuttumattomina, ja väärä laji hylätään', () => {
    const parse = (m: unknown): ClientMessage | null => parseClientMessage(JSON.stringify(m));
    const good: ClientMessage[] = [
      { t: 'cmd', spec: { unitIds: [1, 2], kind: 'board', points: [{ x: 3, y: 4 }], targetId: 9 } },
      { t: 'cmd', spec: { unitIds: [9], kind: 'unload', points: [{ x: 30.5, y: 4 }], append: true } },
      { t: 'cmd', spec: { unitIds: [1], kind: 'move', points: [{ x: 3, y: 4 }], then: [{ kind: 'board', points: [], targetId: 9 }] } },
      { t: 'cmd', spec: { unitIds: [9], kind: 'move', points: [{ x: 3, y: 4 }], then: [{ kind: 'unload', points: [{ x: 5, y: 6 }] }] } },
      { t: 'train', buildingId: 5, kind: 'rocketTower' }, { t: 'train', buildingId: 5, kind: 'fighter' }, { t: 'train', buildingId: 5, kind: 'bomber' }, { t: 'train', buildingId: 5, kind: 'airTransport' },
    ];
    for (const m of good) expect(parse(m)).toEqual(m);
    expect(parse({ t: 'cmd', spec: { unitIds: [1], kind: 'embark', points: [] } })).toBeNull();
  });

  it('kuljetukset ja ilmataistelu ovat deterministisiä', () => {
    const play = (): string => {
      const a = field();
      const c = a.put(0, 'airTransport', 30.5, 30.5);
      const us = Array.from({ length: 6 }, (_, i) => a.put(0, i % 2 ? 'archer' : 'swordsman', 26.5, 26.5 + i));
      a.put(0, 'fighter', 32.5, 36.5); a.put(0, 'bomber', 33.5, 36.5);
      a.put(1, 'fighter', 48.5, 40.5); a.put(1, 'archer', 50.5, 42.5); a.raise('rocketTower', 52, 36, 1);
      board(a, us, c);
      a.run(10 * TPS);
      unload(a, c, 44.5, 34.5);
      a.run(30 * TPS);
      return JSON.stringify(a.w.units.map((u) => [u.id, u.kind, u.x.toFixed(4), u.y.toFixed(4), u.hp.toFixed(3), u.aboard, u.dead]));
    };
    expect(play()).toBe(play());
  });
});
