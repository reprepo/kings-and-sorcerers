// Käsketty kohde on joen takana ampujan näkyvyyden ulkopuolella: ampuja menee ensin oman rantansa ampumapaikalle eikä kierrä sillan kautta.
import { describe, expect, it } from 'vitest';
import { MAP_SIZE, T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import type { Building, Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

const SHORE = 40, ROW = 30.5; // vettä x 40..43
/** Joki, jonka ainoa silta on `aside` ruutua hyökkäyslinjan alapuolella. Ilman lukua siltaa ei ole. */
const field = (aside: number | null, width = 4): Arena => {
  const a = arena('true', (t) => {
    for (let y = 0; y < MAP_SIZE; y++) for (let x = SHORE; x < SHORE + width; x++) t[idx(x, y)] = aside !== null && Math.abs(y - (30 + aside)) < 1 ? T.BRIDGE : T.WATER;
  }, undefined, { seasons: false, dayNight: false });
  const k = a.me.king;
  k.x = k.post.x = 29.5; k.y = k.post.y = 26.5; // käsky menee perille heti
  a.run(1);
  return a;
};
const dummy = (a: Arena, x: number, y: number): Unit => { const t = a.put(1, 'worker', x, y); t.hp = 1e6; return t; };
const send = (a: Arena, us: Unit[], t: Unit | Building, at: Vec): void => a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [at], targetId: t.id });
interface Walk { x: number; y: number; hitAt: number }
const watch = (a: Arena, u: Unit, foe: { hp: number }, secs: number): Walk => {
  const hp = foe.hp, seen: Walk = { x: 0, y: 0, hitAt: -1 };
  for (let i = 0; i < secs * TPS; i++) {
    a.run(1);
    seen.x = Math.max(seen.x, u.x); seen.y = Math.max(seen.y, u.y);
    if (seen.hitAt < 0 && foe.hp < hp) seen.hitAt = i / TPS;
  }
  return seen;
};

describe('käsketty kohde joen takana näkyvyyden ulkopuolella', () => {
  for (const aside of [10, 30, null]) for (const gap of [10, 14, 20]) it(`jousimies ampuu omalta rannaltaan: kohde ${gap} ruudun päässä, silta ${aside ?? 'puuttuu'}`, () => {
    const a = field(aside), u = a.put(0, 'archer', 44.5 - gap, ROW), foe = dummy(a, 44.5, ROW);
    send(a, [u], foe, { x: 44.5, y: ROW });
    const s = watch(a, u, foe, 25);
    expect(s.hitAt).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(SHORE);
    expect(s.y).toBeLessThan(ROW + 6);
  });
  it('ryhmä jakautuu oman rannan ampumapaikoille', () => {
    const a = field(30), foe = dummy(a, 44.5, ROW), us = Array.from({ length: 5 }, (_, i) => a.put(0, 'archer', 30.5, 28.5 + i)); // rannalla on viisi ruutua, joista kantama yltää
    send(a, us, foe, { x: 44.5, y: ROW });
    const shot = new Set<number>();
    let x = 0, y = 0;
    a.run(25 * TPS, () => { for (const u of us) { x = Math.max(x, u.x); y = Math.max(y, u.y); if (u.cool > 0) shot.add(u.id); } });
    expect(shot.size).toBe(5);
    expect(x).toBeLessThan(SHORE);
    expect(y).toBeLessThan(ROW + 9);
  });
  it('rakennukseen ammutaan samoin', () => {
    const a = field(30), u = a.put(0, 'archer', 30.5, ROW), b = a.raise('farm', 44, 29, 1);
    send(a, [u], b, { x: 45.5, y: ROW });
    const s = watch(a, u, b, 25);
    expect(s.hitAt).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(SHORE);
  });
  it('poistunutta kohdetta mennään etsimään siltaa pitkin, eikä sen uutta paikkaa tiedetä ennen kuin se nähdään', () => {
    const a = field(10), u = a.put(0, 'archer', 33.5, ROW), foe = dummy(a, 44.5, ROW);
    send(a, [u], foe, { x: 44.5, y: ROW });
    foe.x = foe.post.x = 70.5; foe.y = foe.post.y = 5.5; // kauas, kukaan ei näe
    const shoreAt = a.until(() => u.x > 38, 10 * TPS);
    expect(shoreAt).toBeLessThan(10 * TPS); // ensin omalle rannalle kohteen entisen paikan kohdalle
    expect(Math.abs(u.y - ROW)).toBeLessThan(3);
    const late = watch(a, u, foe, 30);
    expect(late.y).toBeGreaterThan(39);
    expect(late.x).toBeGreaterThan(43.5);
  });
  it('kun ampumapaikkaa on jo haettu turhaan ja kohde näkyy vasta matkalla, ampuja palaa omalle rannalleen', () => {
    for (const gap of [12, 9]) {
      const a = field(30), u = a.put(0, 'archer', 44.5 - gap, ROW), foe = dummy(a, 44.5, ROW);
      a.raise('farm', 46, 29); // oma rakennus näkee kohteen
      send(a, [u], foe, { x: 44.5, y: ROW });
      a.until(() => u.active !== null, 5 * TPS);
      u.active!.aimed = true; // kuten pimeässä, kun kohdetta ei olisi nähty omalta rannalta
      const s = watch(a, u, foe, 25);
      expect(s.hitAt, `${gap}`).toBeGreaterThan(0);
      expect(s.x, `${gap}`).toBeLessThan(SHORE);
    }
  });
  it('suuri ryhmä mahtuu omalle rannalleen, kun paikkoja on, eikä kukaan lähde sillalle', () => {
    for (const what of ['joukko', 'rakennus']) for (const x of [30.5, 36.5]) {
      const a = field(30, 3), foe = what === 'joukko' ? dummy(a, 43.5, ROW) : a.raise('farm', 43, 29, 1);
      foe.hp = 1e6;
      const us = Array.from({ length: 12 }, (_, i) => a.put(0, 'archer', x + (i % 3) * 0.8, 28.5 + Math.floor(i / 3)));
      send(a, us, foe, { x: 43.5, y: ROW });
      const shot = new Set<number>();
      let y = 0;
      a.run(30 * TPS, () => { for (const u of us) { y = Math.max(y, u.y); if (u.cool > 0) shot.add(u.id); } });
      expect(shot.size, `${what} ${x}`).toBe(12);
      expect(y, `${what} ${x}`).toBeLessThan(ROW + 9);
    }
  });
  it('jokainen ampuu, vaikka paikka on juuri kantaman rajalla', () => {
    for (const kind of ['archer', 'centaur'] as UnitKind[]) for (const n of [1, 2, 3, 4, 5]) for (const top of [27.5, 28.5, 29.5]) {
      const a = field(30), us = Array.from({ length: n }, (_, i) => a.put(0, kind, 38.7, top + i)), foe = dummy(a, 44.5, ROW); // viisi paikkaa, reunimmaiset 5,39 ruudun päässä
      send(a, us, foe, { x: 44.5, y: ROW });
      const shot = new Set<number>();
      let y = 0;
      a.run(15 * TPS, () => { for (const u of us) { y = Math.max(y, u.y); if (u.cool > 0) shot.add(u.id); } });
      expect(shot.size, `${kind} ${n} ${top}`).toBe(n);
      expect(y, `${kind} ${n} ${top}`).toBeLessThan(ROW + 6);
    }
  });
  it('rannan yllä leijuvat omat hävittäjät ja näkymättömät viholliset eivät varaa ampumapaikkoja', () => {
    const a = field(30, 3), u = a.put(0, 'archer', 35.5, ROW), foe = dummy(a, 43.5, ROW);
    for (let i = 0; i < 12; i++) a.put(0, 'fighter', 38.5 + (i % 2), 27.5 + Math.floor(i / 2));
    send(a, [u], foe, { x: 43.5, y: ROW });
    let y = 0, shot = false;
    a.run(12 * TPS, () => { y = Math.max(y, u.y); shot ||= u.cool > 0; });
    expect(shot).toBe(true);
    expect(y).toBeLessThan(ROW + 6);
  });
  it('kohteen kaaduttua ampujat jäävät omalle rannalleen, ja jono jatkuu heti', () => {
    for (const aside of [30, null]) for (const what of ['joukko', 'rakennus']) for (const queued of [false, true]) {
      const name = `${what}, silta ${aside}, jono ${queued}`, a = field(aside, 3), us = [0, 1, 2].map((i) => a.put(0, 'archer', 37.5, 29.5 + i));
      const foe = what === 'joukko' ? dummy(a, 43.5, ROW) : a.raise('farm', 43, 29, 1);
      foe.hp = 30;
      send(a, us, foe, { x: 43.5, y: ROW });
      if (queued) a.command({ unitIds: us.map((u) => u.id), points: [{ x: 30.5, y: 20.5 }], append: true });
      const down = a.until(() => ('dead' in foe && foe.dead) || foe.hp <= 0, 40 * TPS);
      expect(down, name).toBeLessThan(40 * TPS);
      let far = 0;
      a.run(12 * TPS, () => { for (const u of us) far = Math.max(far, u.y); });
      expect(far, name).toBeLessThan(ROW + 5);
      if (queued) for (const u of us) expect(Math.hypot(u.x - 30.5, u.y - 20.5), name).toBeLessThan(4);
    }
  });
  it('lyöjä ja lyhyen reitin ampuja kulkevat sillan kautta kuten ennen', () => {
    for (const [kind, aside] of [['swordsman', 10], ['archer', 0]] as [UnitKind, number][]) {
      const a = field(aside), u = a.put(0, kind, 25.5, ROW), foe = dummy(a, 52.5, ROW);
      send(a, [u], foe, { x: 52.5, y: ROW });
      expect(watch(a, u, foe, 40).x, kind).toBeGreaterThan(42);
    }
  });
});

describe('kantaman rajalla liikkuva kohde', () => {
  for (const [period, away] of [[2, 3], [2, 5], [4, 3], [4, 5]] as const) it(`ei juoksuta jousimiehiä edestakaisin: ${period} s kantamalla, ${period} s ${away} ruutua kauempana`, () => {
    const a = field(20), t = dummy(a, SHORE + 4.5, ROW), us = [0, 1, 2].map((i) => a.put(0, 'archer', 28.5 - (i % 2), ROW - 2 + i));
    t.rooted = true;
    a.put(0, 'scout', SHORE - 1.5, ROW - 6); a.run(5); // oma puoli näkee kohteen koko ajan
    send(a, us, t, t); a.run(12 * TPS);
    const turns = us.map(() => 0), last = us.map((u) => ({ y: u.y, way: 0 }));
    a.run(60 * TPS, () => {
      t.x = t.px = SHORE + 4.5 + (Math.floor(a.w.tick / (period * TPS)) % 2) * away;
      us.forEach((u, i) => { const l = last[i]!, d = u.y - l.y; if (Math.abs(d) < 2) return; if (l.way === -Math.sign(d)) turns[i]!++; l.way = Math.sign(d); l.y = u.y; });
    });
    expect(Math.max(...turns)).toBeLessThanOrEqual(1); // sillalle ja sen toisella puolella takaisin kohteen luo
    expect(us.every((u) => u.x > SHORE + 4)).toBe(true);
  });
});
