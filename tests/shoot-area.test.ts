// Aluehyökkäys ja Taistele (F) joen taakse: ampuja ampuu omalta rannaltaan niin kauan kuin kantamalla on ammuttavaa ja jatkaa sitten sillan yli.
import { describe, expect, it } from 'vitest';
import { MAP_SIZE, T, TPS, idx, type CommandSpec, type UnitKind, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { drownAt, setTutorialClimate } from '../src/sim/climate';
import { changeTerrain } from '../src/sim/movement';
import { arena, type Arena } from './arena';

const SHORE = 40, ROW = 30.5, FAR = SHORE + 4; // vettä x 40..43, silta 20 ruutua linjan alapuolella
const field = (): Arena => {
  const a = arena('true', (t) => { for (let y = 0; y < MAP_SIZE; y++) for (let x = SHORE; x < FAR; x++) t[idx(x, y)] = Math.abs(y - 50) < 1 ? T.BRIDGE : T.WATER; }, undefined, { seasons: false, dayNight: false });
  const k = a.me.king;
  k.x = k.post.x = 29.5; k.y = k.post.y = 26.5;
  a.run(1);
  return a;
};
const archers = (a: Arena, n: number, x = 28.5, kind: UnitKind = 'archer'): Unit[] => Array.from({ length: n }, (_, i) => a.put(0, kind, x - (i % 2), ROW - 2 + i));
const dummy = (a: Arena, x: number, y: number): Unit => { const t = a.put(1, 'worker', x, y); t.hp = 1e6; t.rooted = true; return t; };
const order = (a: Arena, us: Unit[], kind: 'alue' | 'taistele' | 'taistele-alue', at: Vec): void => {
  const spec: Partial<CommandSpec> = kind === 'alue' ? { kind: 'attack', areaRadius: 6 } : kind === 'taistele' ? { kind: 'move', fight: true } : { kind: 'move', fight: true, areaRadius: 6 };
  a.command({ unitIds: us.map((u) => u.id), points: [at], ...spec });
};
const over = (us: Unit[]): number => us.filter((u) => u.x > FAR).length;

describe('aluekäsky joen yli', () => {
  for (const kind of ['alue', 'taistele', 'taistele-alue'] as const) {
    it(`${kind}: jousimiehet ampuvat omalta rannalta`, () => {
      const a = field(), t = dummy(a, FAR + 0.5, ROW), us = archers(a, 3);
      a.put(0, 'scout', SHORE - 1.5, ROW - 6); a.run(5); // oma puoli näkee alueen
      const hp = t.hp;
      let low = 0;
      order(a, us, kind, { x: FAR + 3.5, y: ROW });
      a.run(40 * TPS, () => { low = Math.max(low, ...us.map((u) => u.y)); });
      expect(t.hp).toBeLessThan(hp);
      expect(over(us)).toBe(0);
      expect(low).toBeLessThan(ROW + 10); // kukaan ei käynyt sillan suunnassa
    });
    it(`${kind}: kun vihollinen menee pois kantamalta, jousimiehet kulkevat sillan yli sen perään`, () => {
      const a = field(), t = dummy(a, FAR + 0.5, ROW), us = archers(a, 3);
      a.put(0, 'scout', SHORE - 1.5, ROW - 6); a.run(5);
      order(a, us, kind, { x: FAR + 3.5, y: ROW });
      a.run(20 * TPS);
      expect(over(us)).toBe(0);
      t.x = t.px = FAR + 7.5; // yhä alueella, mutta rannasta ei yllä
      a.run(70 * TPS);
      expect(over(us)).toBe(3);
    });
    it(`${kind}: tyhjälle alueelle mennään sillan yli`, () => {
      const a = field(), us = archers(a, 3);
      order(a, us, kind, { x: FAR + 5.5, y: ROW });
      a.run(80 * TPS);
      expect(over(us)).toBe(3);
    });
    it(`${kind}: kantaman rajalla liikkuva vihollinen ei juoksuta jousimiehiä edestakaisin`, () => {
      const a = field(), t = dummy(a, FAR + 0.5, ROW), us = archers(a, 3);
      a.put(0, 'scout', SHORE - 1.5, ROW - 6); a.run(5);
      order(a, us, kind, { x: FAR + 3.5, y: ROW });
      a.run(15 * TPS);
      const turns = us.map(() => 0), far = us.map((u) => ({ at: u.y, way: 0 }));
      a.run(80 * TPS, () => {
        t.x = t.px = FAR + 0.5 + (Math.floor(a.w.tick / (3 * TPS)) % 2) * 5; // 3 s kantamalla, 3 s poissa
        us.forEach((u, i) => { const f = far[i]!, d = u.y - f.at; if (Math.abs(d) >= 2) { const way = Math.sign(d); if (f.way && way !== f.way) turns[i]!++; f.way = way; f.at = u.y; } });
      });
      expect(Math.max(...turns)).toBeLessThanOrEqual(1); // sillalle ja sen toisella puolella takaisin linjalle
    });
  }
  it('alueen rakennusta ammutaan omalta rannalta', () => {
    const a = field(), farm = a.raise('farm', FAR, ROW - 1.5, 1), us = archers(a, 3);
    a.run(3);
    const hp = farm.hp;
    order(a, us, 'alue', { x: FAR + 2.5, y: ROW });
    a.run(30 * TPS);
    expect(farm.hp).toBeLessThan(hp);
    expect(over(us)).toBe(0);
  });
  it('taisteleva vetäytyminen kotirannalle ei tee mutkaa rannan kautta', () => {
    const a = field(), k = a.me.king, us = archers(a, 3, FAR + 8);
    k.x = k.post.x = FAR + 10; k.y = k.post.y = ROW; a.run(1); // käsky menee perille heti
    expect(us.every((u) => a.b.ghosts.get(u.id)!.live)).toBe(true);
    order(a, us, 'taistele', { x: 30.5, y: ROW });
    let near = 99;
    a.run(12 * TPS, () => { for (const u of us) if (u.y < ROW + 6) near = Math.min(near, u.x - FAR); });
    expect(near).toBeGreaterThan(2);
    a.run(60 * TPS);
    expect(over(us)).toBe(0);
  });
  it('lyövät joukot kulkevat sillan yli kuten ennen', () => {
    const a = field(), us = archers(a, 3, 28.5, 'swordsman');
    dummy(a, FAR + 0.5, ROW);
    order(a, us, 'alue', { x: FAR + 3.5, y: ROW });
    a.run(60 * TPS);
    expect(us.map((u) => Math.round(u.x)).filter((x) => x < FAR)).toEqual([]);
  });
});

describe('sulava jää', () => {
  const frozen = (): Arena => {
    const a = field();
    setTutorialClimate(a.w, 'winter', false); setTutorialClimate(a.w, 'spring', false, { thawWarning: true }); a.run(1);
    return a;
  };
  const onIce = (a: Arena, u: Unit): boolean => a.w.ground[0]![idx(Math.floor(u.x), Math.floor(u.y))] === T.ICE;
  for (const kind of ['archer', 'sorcerer'] as const) for (const how of ['käsky', 'jouten', 'alue'] as const) it(`${kind} (${how}) menee jäältä rantaan ja ampuu sieltä`, () => {
    const a = frozen(), us = [0, 1].map((i) => a.put(0, kind, SHORE + 0.5, ROW + i)), t = dummy(a, FAR + 0.5, ROW);
    a.run(1);
    if (how === 'käsky') a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [{ x: t.x, y: t.y }], targetId: t.id });
    if (how === 'alue') order(a, us, 'alue', { x: t.x, y: t.y });
    a.run(6 * TPS);
    const hp = t.hp;
    expect(us.some((u) => onIce(a, u))).toBe(false);
    let wet = 0;
    a.run(8 * TPS, () => { if (us.some((u) => onIce(a, u))) wet++; });
    expect(wet).toBe(0); // ei takaisin jäälle
    expect(t.hp).toBeLessThan(hp);
  });
  // Kohde on sulavan jään takana kantaman ulkopuolella: ampuja odottaa reunalla eikä kulje jään ja rannan väliä.
  for (const from of ['ranta', 'jää'] as const) for (const bridge of [true, false]) it(`leveän jään takana oleva klikattu kohde: ampuja odottaa rannalla (lähtö: ${from}, silta ${bridge})`, () => {
    const a = arena('true', (t) => { for (let y = 0; y < MAP_SIZE; y++) for (let x = SHORE; x < SHORE + 8; x++) t[idx(x, y)] = bridge && Math.abs(y - 50) < 1 ? T.BRIDGE : T.WATER; }, undefined, { seasons: false, dayNight: false }), k = a.me.king;
    k.x = k.post.x = 29.5; k.y = k.post.y = 26.5; a.run(1);
    setTutorialClimate(a.w, 'winter', false); setTutorialClimate(a.w, 'spring', false, { thawWarning: true }); a.run(1);
    const us = [0, 1].map((i) => a.put(0, 'archer', from === 'ranta' ? SHORE - 3.5 : SHORE + 1.5, ROW + i)), t = dummy(a, SHORE + 9.5, ROW);
    a.put(0, 'scout', SHORE - 1.5, ROW - 5); a.run(5);
    a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [{ x: t.x, y: t.y }], targetId: t.id });
    let turns = 0; const was = us.map((u) => onIce(a, u)), hp = t.hp;
    a.run(60 * TPS, () => us.forEach((u, i) => { const now = onIce(a, u); if (now !== was[i]) turns++; was[i] = now; }));
    expect(turns).toBeLessThanOrEqual(from === 'ranta' ? 0 : 2); // jäältä kerran rantaan
    expect(us.some((u) => u.dead)).toBe(false);
    if (bridge) expect(t.hp).toBeLessThan(hp); // sulamisen jälkeen sillan kautta
  });
  it('varoitus ja jään pettäminen: ampuja on jo maalla, rantaruudun miekkamies jää kahlaamaan ja kauempana oleva hukkuu', () => {
    const a = frozen(), shooter = a.put(0, 'archer', SHORE + 0.5, ROW), near = a.put(0, 'swordsman', SHORE + 0.5, ROW + 4), far = a.put(0, 'swordsman', SHORE + 1.5, ROW + 8);
    a.run(6 * TPS);
    expect([shooter, near, far].map((u) => onIce(a, u))).toEqual([false, true, true]);
    const ice = Array.from(a.w.ground[0]!.keys()).filter((i) => a.w.ground[0]![i] === T.ICE);
    changeTerrain(a.w, ice, T.WATER, null);
    drownAt(a.w, new Set(ice));
    expect([shooter, near, far].map((u) => u.dead)).toEqual([false, false, true]);
    expect(shooter.x).toBeLessThan(SHORE);
  });
  it('talven jäällä ei väistetä', () => {
    const a = field(); setTutorialClimate(a.w, 'winter', false); a.run(1);
    const u = a.put(0, 'archer', SHORE + 1.5, ROW); dummy(a, FAR + 0.5, ROW);
    a.run(5 * TPS);
    expect(onIce(a, u)).toBe(true);
  });
});
