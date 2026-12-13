import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { COMMAND_RADIUS, TPS } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

const couriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger');
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };

describe('käsky lähelle ja kauas', () => {
  it('lähellä oleva joukko tottelee heti ilman lähettiä', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [{ x: 30.5, y: 20.5 }] });
    expect(a.own(u)).toMatchObject({ live: true, state: 'moving', awaiting: false });
    expect(couriers(a)).toHaveLength(0);
    expect(a.view().pending).toHaveLength(0);
    a.run(20);
    expect(u.x).toBeGreaterThan(21.5);
  });

  it('kauas käsky kulkee lähetin mukana, ja tieto tulee vasta lähetin palattua', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 45.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 45.5, y: 40.5 }], stance: 'dontAttack' });
    expect(couriers(a)).toHaveLength(1);
    expect(a.own(u)).toMatchObject({ live: false, awaiting: true });
    expect(a.view().pending[0]).toMatchObject({ kind: 'move', unitIds: [u.id] });
    a.run(20);
    expect(u.active).toBeNull();
    a.until(() => u.active !== null);
    const at = { x: u.x, y: u.y };
    a.run(40);
    expect(gap(u, at)).toBeGreaterThan(3);
    expect(a.own(u)).toMatchObject({ x: 45.5, y: 15.5, awaiting: true, stance: 'fireAtWill' }); // pelaaja ei tiedä vielä
    a.until(() => couriers(a).length === 0);
    const seen = a.own(u)!;
    expect(seen).toMatchObject({ live: false, awaiting: false, missing: false, stance: 'dontAttack', state: 'moving' });
    expect(gap(seen, at)).toBeLessThan(0.5); // paikka on toimitushetkeltä, ei nykyhetkeltä
    expect(seen.seenAt).toBeLessThan(a.w.tick - 40);
    expect(a.view().pending).toHaveLength(0);
    expect(a.texts()).toContain('Lähetti palasi: käsky meni perille.');
  });

  it('yksi lähetti kiertää kaikki käskyn kaukaiset joukot', () => {
    const a = arena();
    const us = [a.put(0, 'swordsman', 40.5, 15.5), a.put(0, 'archer', 45.5, 30.5), a.put(0, 'swordsman', 15.5, 45.5)];
    a.command({ unitIds: us.map((u) => u.id), kind: 'stop', stance: 'whenAttacked' });
    expect(couriers(a)).toHaveLength(1);
    a.until(() => couriers(a).length === 0);
    for (const u of us) expect(u.stance).toBe('whenAttacked');
    expect(a.texts()).toContain('Lähetti palasi: käsky meni perille 3 joukolle.');
  });

  it('kun muu ryhmä on löytynyt, yhtä kuollutta ei etsitä kaukaa, vaan muiden tiedot tuodaan', () => {
    const a = arena();
    const us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 20.5, 15.5 + i));
    a.command({ unitIds: us.map((u) => u.id), points: [{ x: 85.5, y: 15.5 }] });
    a.until(() => us.every((u) => u.x > 35));
    kill(us[1]);
    a.command({ unitIds: us.map((u) => u.id), kind: 'stop' });
    const c = couriers(a)[0];
    let far = 0;
    a.until(() => { far = Math.max(far, c.x); return couriers(a).length === 0; });
    expect(far).toBeLessThan(us[0].x + 17);
    expect(a.own(us[0])).toMatchObject({ missing: false, state: 'idle' });
    expect(a.own(us[1])).toMatchObject({ missing: true });
  });

  it('lähetti tavoittaa matkalla olevan joukon reitin varrelta', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 85.5, y: 15.5 }] });
    a.until(() => gap(u, a.me.king) > COMMAND_RADIUS + 15);
    expect(a.own(u)!.live).toBe(false);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 40.5 }] });
    a.until(() => couriers(a).length === 0);
    expect(u.orderSeq).toBe(2);
    expect(a.own(u)).toMatchObject({ missing: false, awaiting: false });
  });

  it('yhteyteen palaava joukko saa odottavan käskyn suoraan', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 32.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 32.5, y: 60.5 }] });
    kill(couriers(a)[0]);
    u.x = 25.5;
    a.run(1);
    expect(a.own(u)).toMatchObject({ live: true, awaiting: false, state: 'moving' });
  });
});

describe('epävarma tieto', () => {
  it('kaukana kuolleen haamu jää paikalleen eikä mikään näkymässä muutu', () => {
    const [a, c] = [arena(), arena()];
    const ua = a.put(0, 'swordsman', 45.5, 15.5);
    const uc = c.put(0, 'swordsman', 45.5, 15.5);
    for (const x of [a, c]) x.run(10);
    kill(ua);
    expect(uc.dead).toBe(false);
    for (let i = 0; i < 200; i++) { a.run(1); c.run(1); expect(a.view()).toEqual(c.view()); }
    expect(a.own(ua)).toMatchObject({ live: false, x: 45.5, y: 15.5, missing: false });
    expect(a.texts()).toEqual([]);
  });

  it('lähellä kuolleesta kerrotaan ja se poistuu', () => {
    const a = arena();
    const u = a.put(0, 'archer', 20.5, 18.5);
    kill(u);
    a.run(1);
    expect(a.own(u)).toBeUndefined();
    expect(a.texts()).toEqual(['Jousimies kaatui.']);
  });

  it('kuolleesta lähetistä ei kerrota: käsky jää vahvistamatta', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 50.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 30.5 }] });
    const before = a.texts();
    a.until(() => gap(couriers(a)[0], a.me.king) > COMMAND_RADIUS + 3);
    kill(couriers(a)[0]);
    a.run(10 * TPS);
    expect(a.texts()).toEqual(before);
    expect(a.own(u)).toMatchObject({ awaiting: true, missing: false });
    expect(a.view().pending).toHaveLength(1);
  });

  it('löytymätön joukko merkitään kateissa olevaksi', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 45.5, 15.5);
    kill(u);
    a.run(1);
    a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 30.5 }] });
    expect(a.own(u)!.missing).toBe(false);
    a.until(() => couriers(a).length === 0);
    expect(a.own(u)).toMatchObject({ missing: true, awaiting: false, x: 45.5 });
    expect(a.texts().at(-1)).toBe('Lähetti palasi, mutta ei löytänyt joukkoa.');
  });

  it('tilannekysely ei muuta joukon tekemisiä mutta tuo tiedot', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 85.5, y: 15.5 }] });
    a.until(() => u.x > 32);
    a.command({ unitIds: [u.id], kind: 'none' });
    a.until(() => couriers(a).length === 0);
    expect(u.orderSeq).toBe(1);
    expect(a.own(u)!.x).toBeGreaterThan(32);
    expect(a.texts().at(-1)).toMatch(/^Lähetti kertoo: joukko oli matkalla, perille oli noin \d+ ruutua\.$/);
    a.until(() => !u.active);
    expect(u.x).toBeCloseTo(85.5, 0);
  });
});

describe('käskyjen järjestys', () => {
  it('vanhempi käsky ei kumoa uudempaa, ja asetukset seurataan erikseen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 45.5, 45.5);
    const make = (x: number, extra = {}) => makeOrder(a.w, 0, { unitIds: [u.id], kind: 'move', points: [{ x, y: 45.5 }], strength: 1, ...extra }, [u], a.w.ground[0]);
    const first = make(60.5, { stance: 'dontAttack' }), second = make(30.5);
    receiveOrder(a.w, u, second);
    receiveOrder(a.w, u, first);
    expect(u.active!.points[0].x).toBe(30.5);
    expect(u.stance).toBe('dontAttack'); // uudempi käsky ei koskenut käytöstilaan
  });

  it('uusi liikekäsky korvaa vahvistamattoman, pelkkä asetus ei', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 60.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 30.5 }] });
    a.command({ unitIds: [u.id], kind: 'none', fight: true });
    expect(a.view().pending.map((p) => p.seq)).toEqual([1, 2]);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 40.5 }] });
    expect(a.view().pending.map((p) => p.seq)).toEqual([2, 3]);
    a.until(() => couriers(a).length === 0);
    expect(u.fight).toBe(true);
    expect(u.orderSeq).toBe(3);
  });
});
