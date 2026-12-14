import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { T, idx, passable, type Vec } from '../src/sim/types';
import { arena, FAKE, gap, river, type Arena } from './arena';

const lie = (c: Uint8Array): void => { for (const t of FAKE) c[t] = T.BRIDGE; };
const squad = (a: Arena, n: number) => Array.from({ length: n }, (_, i) => a.put(0, i % 3 === 2 ? 'archer' : 'swordsman', 20.5 + (i % 4), 13.5 + Math.floor(i / 4)));
const ids = (us: { id: number }[]): number[] => us.map((u) => u.id);
const beyond: Vec = { x: 60.5, y: 15.5 };

describe('väärä silta', () => {
  it('taistelujoukko pysähtyy esteelle ja odottaa, ja lähetti kertoo siitä', () => {
    const a = arena('true', river, lie);
    const us = squad(a, 16);
    a.command({ unitIds: ids(us), points: [beyond] });
    a.until(() => us.every((u) => u.blocked), 1200);
    for (const u of us) { expect(u.x).toBeLessThan(40); expect(u.x).toBeGreaterThan(32); }
    const was = us.map((u) => ({ x: u.x, y: u.y }));
    a.run(200);
    us.forEach((u, i) => { expect(u.blocked).toBe(true); expect(gap(u, was[i])).toBeLessThan(1.6); });
    expect(a.own(us[0])).toMatchObject({ live: false, state: 'moving' }); // pelaaja luulee joukon olevan matkalla
    expect(a.texts()).toEqual([]);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.command({ unitIds: [us[0].id], kind: 'none' });
    a.until(() => !a.w.units.some((u) => u.kind === 'messenger' && u.courier !== null));
    expect(a.own(us[0])).toMatchObject({ state: 'blocked', missing: false });
    expect(a.texts().at(-1)).toBe('Viestinviejä kertoo: joukko oli pysähtynyt, reitti oli poikki.');
  });

  it('uusi käsky samalla väärällä kartalla pysäyttää uudestaan, mutta kierto oikean sillan kautta onnistuu', () => {
    const a = arena('true', river, lie);
    const us = squad(a, 6);
    a.command({ unitIds: ids(us), points: [beyond] });
    a.until(() => us.every((u) => u.blocked));
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y);
    a.command({ unitIds: ids(us), points: [beyond] });
    a.until(() => us.every((u) => u.orderSeq === 2));
    a.run(200);
    for (const u of us) { expect(u.blocked).toBe(true); expect(u.x).toBeLessThan(40); }
    a.command({ unitIds: ids(us), points: [{ x: 38.5, y: 40.5 }, { x: 46.5, y: 40.5 }, beyond] });
    a.until(() => us.every((u) => u.orderSeq === 3));
    a.until(() => us.every((u) => !u.active));
    for (const u of us) { expect(u.blocked).toBe(false); expect(gap(u, beyond)).toBeLessThan(3); }
  });

  it('scout kiertää itse, ja sen paluu korjaa kartan', () => {
    const a = arena('true', river, lie);
    const s = a.put(0, 'scout', 13.5, 14.5);
    a.command({ unitIds: [s.id], points: [beyond] });
    let far = 0;
    a.until(() => { far = Math.max(far, s.x); return far > 59; });
    expect(a.view().chart.terrain[FAKE[0]]).toBe(T.BRIDGE); // kartta ei muutu ennen paluuta
    const version = a.view().chartVersion;
    a.until(() => !s.active);
    expect(gap(s, a.me.base)).toBeLessThan(5);
    for (const y of [15, 16]) expect(a.view().chart.terrain[idx(40, y)]).toBe(T.WATER); // sillan pää, jonka scout näki
    expect(a.view().chartVersion).toBeGreaterThan(version);
    // Korjatulla kartalla joukko osaa oikealle sillalle.
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    a.command({ unitIds: [u.id], points: [beyond] });
    a.until(() => !u.active);
    expect(gap(u, beyond)).toBeLessThan(1);
  });
});

describe('liikkuminen', () => {
  it('tyhjällä kartalla joukko etsii tien itse', () => {
    const a = arena('blank', river);
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    a.command({ unitIds: [u.id], points: [beyond] });
    a.until(() => !u.active, 6000);
    expect(u.blocked).toBe(false);
    expect(gap(u, beyond)).toBeLessThan(1);
  });

  it('ryhmä saa omat paikat eikä kukaan käy kielletyssä ruudussa', () => {
    const a = arena('true', river);
    const us = squad(a, 16);
    a.command({ unitIds: ids(us), points: [beyond] });
    a.until(() => {
      for (const u of a.w.units) if (!passable(a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))])) throw new Error('yksikkö esteessä');
      return us.every((u) => !u.active);
    }, 2500);
    a.run(40);
    for (const u of us) {
      expect(gap(u, beyond)).toBeLessThan(4);
      for (const o of us) if (o !== u) expect(gap(u, o)).toBeGreaterThan(0.6);
    }
  });

  it('kaikki reittipisteet kuljetaan, ja scout palaa lopuksi kotiin', () => {
    const a = arena();
    const s = a.put(0, 'scout', 13.5, 14.5);
    const points = [{ x: 40.5, y: 20.5 }, { x: 40.5, y: 50.5 }, { x: 20.5, y: 50.5 }];
    const best = points.map(() => 99);
    a.command({ unitIds: [s.id], points });
    a.until(() => { points.forEach((p, i) => { best[i] = Math.min(best[i], gap(p, s)); }); return !s.active; });
    for (const d of best) expect(d).toBeLessThan(2.1);
    expect(gap(s, a.me.base)).toBeLessThan(5);
    expect(a.own(s)).toMatchObject({ live: true, state: 'idle' });
  });

  it('pysähtynyt ryhmä ei tuki siltaa muilta', () => {
    const a = arena('true', river);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    for (let i = 0; i < 8; i++) a.put(0, 'swordsman', 40.5 + (i % 4), 40.5 + Math.floor(i / 4));
    const u = a.put(0, 'swordsman', 36.5, 40.5);
    a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 40.5 }] });
    a.until(() => u.active !== null);
    a.until(() => !u.active, 900);
    expect(u.x).toBeGreaterThan(48);
  });
});

describe('piirtäminen', () => {
  it('vain scout piirtää, ja merkinnät siirtyvät tukikohdassa', () => {
    const a = arena('blank');
    const foe = a.put(1, 'swordsman', 45.5, 30.5);
    foe.stance = 'dontAttack';
    const s = a.put(0, 'scout', 13.5, 14.5);
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    u.stance = 'dontAttack';
    const before = a.view().chartVersion;
    a.command({ unitIds: [u.id], points: [{ x: 40.5, y: 15.5 }] });
    a.run(300);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.command({ unitIds: [u.id], points: [{ x: 20.5, y: 15.5 }] });
    a.until(() => u.orderSeq === 2 && !u.active);
    expect(a.view().chartVersion).toBe(before);
    expect(a.view().liveTerrain[idx(25, 15)]).toBe(T.GRASS);

    a.command({ unitIds: [s.id], points: [{ x: 40.5, y: 30.5 }] });
    a.until(() => s.sketch!.marks.size > 0);
    expect(a.view().chart.marks.size).toBe(0);
    a.until(() => !s.active);
    expect(a.view().chart.marks.get(foe.id)).toMatchObject({ kind: 'swordsman', x: 45.5, y: 30.5 });
    expect(a.view().chart.terrain[idx(42, 30)]).toBe(T.GRASS);
    expect(a.texts().at(-1)).toBe('Tiedustelija palasi ja toi piirroksen. Siinä on yksi uusi vihollinen.');

    // Vihollinen lähtee, ja seuraava käynti näkee paikan tyhjänä.
    foe.x = foe.post.x = 85.5;
    a.command({ unitIds: [s.id], points: [{ x: 40.5, y: 30.5 }] });
    a.until(() => !s.active);
    expect(a.view().chart.marks.size).toBe(0);
  });

  it('scout ei kerro palanneensa, jos mitään uutta ei ollut', () => {
    const a = arena('true');
    const s = a.put(0, 'scout', 13.5, 14.5);
    a.command({ unitIds: [s.id], points: [{ x: 40.5, y: 30.5 }] });
    a.until(() => !s.active);
    expect(a.texts()).toEqual([]);
  });
});
