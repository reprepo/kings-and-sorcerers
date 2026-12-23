// Bugijahdin 23.12.2026 löydöt: kuorman vienti, jonosta poistettu rakennus ja edelle otettujen käskyjen järjestys.
import { describe, expect, it } from 'vitest';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { settleIn } from '../src/sim/pigeons';
import { reachableDrop } from '../src/sim/workers';
import { T, idx, type CommandSpec, type Vec } from '../src/sim/types';
import { arena, DUEL, type Arena } from './arena';

const place = (u: { x: number; y: number; px: number; py: number; post: Vec }, x: number, y: number): void => { u.x = u.px = x; u.y = u.py = y; u.post = { x, y }; };
/** Kuningas kaukana kotoa, jotta työläinen on yhteydessä mutta varasto kaukana. */
function away(shape?: (t: Uint8Array) => void): Arena {
  const a = arena('true', shape, undefined, { seats: DUEL, seasons: false, dayNight: false });
  place(a.me.king, 52, 28); a.me.king.rooted = true;
  a.me.gold = a.me.wood = 2000;
  a.run(2);
  return a;
}
const walls = (a: Arena): number => a.w.buildings.filter((b) => b.kind === 'wall').length;

describe('kuorman vienti työn jälkeen', () => {
  it('väistyy jonoon lisätyn työn tieltä, ja kuorma pysyy mukana', () => {
    const a = away(), u = a.put(0, 'worker', 50, 28);
    u.carrying = 'wood';
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'build', building: 'wall', points: [{ x: 52, y: 32 }] });
    a.until(() => a.w.buildings.some((b) => b.kind === 'wall' && b.done));
    a.run(20);
    expect(u.current?.kind).toBe('deliver');
    a.command({ unitIds: [u.id], kind: 'build', building: 'wall', points: [{ x: 54, y: 32 }], append: true });
    a.until(() => walls(a) === 2, 200);
    expect(u.carrying).toBe('wood');
  });

  it('pelaajan oma vientikäsky ei väisty', () => {
    const a = away(), u = a.put(0, 'worker', 50, 28), main = a.w.buildings.find((b) => b.owner === 0)!;
    u.carrying = 'wood';
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'deliver', buildingId: main.id, points: [{ x: 50, y: 28 }] });
    a.run(5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'wall', points: [{ x: 54, y: 32 }], append: true });
    expect(u.current?.kind).toBe('deliver');
    expect(u.queue).toHaveLength(1);
  });

  it('ei ala, kun mihinkään varastoon ei pääse, ja pelaajan käskemä vienti loppuu ilmoitukseen', () => {
    const a = away((t) => { for (let y = 0; y < 96; y++) for (let x = 38; x < 41; x++) t[idx(x, y)] = T.WATER; }), u = a.put(0, 'worker', 50, 28);
    u.carrying = 'wood';
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'build', building: 'farm', points: [{ x: 52, y: 32 }] });
    a.until(() => a.w.buildings.some((b) => b.kind === 'farm' && b.done));
    a.run(40);
    expect(u.current).toBeNull();
    expect(u.carrying).toBe('wood');
    place(a.me.king, 44, 20); // yhteydessä rantaan
    a.command({ unitIds: [u.id], kind: 'deliver', buildingId: a.w.buildings.find((b) => b.owner === 0)!.id, points: [{ x: 50, y: 28 }] });
    expect(u.current?.kind).toBe('deliver');
    a.until(() => u.current === null, 3000);
    expect(u.carrying).toBe('wood');
    expect(a.b.log.some((l) => l.msg?.k === 'pathBlocked')).toBe(true);
  });

  it('umpeen muuratun varaston sijasta kuorma menee seuraavaan, johon pääsee', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false });
    a.raise('lumberMill', 34, 24);
    for (let y = 22; y <= 28; y++) for (let x = 32; x <= 38; x++) if (x === 32 || x === 38 || y === 22 || y === 28) a.raise('wall', x, y);
    const u = a.put(0, 'worker', 30, 25), before = a.me.wood;
    u.carrying = 'wood';
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'deliver', points: [{ x: 30, y: 25 }], resource: 'wood' });
    a.until(() => a.me.wood > before, 3000);
  });
});

it('kuormaa kantavat työläiset joen väärällä puolella eivät hidasta askelta', () => {
  const a = away((t) => { for (let y = 0; y < 96; y++) for (let x = 38; x < 41; x++) t[idx(x, y)] = T.WATER; });
  for (let i = 0; i < 4; i++) a.raise('lumberMill', 4 + i * 6, 32);
  const us = Array.from({ length: 12 }, (_, i) => { const u = a.put(0, 'worker', 48 + (i % 6), 24 + Math.floor(i / 6)); u.carrying = 'wood'; return u; });
  a.run(1);
  const t0 = performance.now();
  for (const u of us) expect(reachableDrop(a.w, u)).toBeNull();
  expect(performance.now() - t0).toBeLessThan(250); // ennen yli sekunti
});

it('viejä, joka etsii kuollutta työläistä ympyröinä, ei ole myöhässä', () => {
  const isles = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) t[idx(x, y)] = (x >= 4 && x <= 30 && y >= 4 && y <= 40) || (x >= 48 && x <= 58 && y >= 52 && y <= 60) ? T.GRASS : T.WATER; };
  const a = arena('true', isles, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false, seats: DUEL }), us = [[27, 36], [53, 56]].map(([x, y]) => a.put(0, 'worker', x!, y!));
  const m = a.put(0, 'messenger', 19, 19);
  a.run(3);
  for (const u of us) {
    u.hp = 0; u.dead = true; a.w.units.splice(a.w.units.indexOf(u), 1); a.w.byId.delete(u.id);
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: u.x, y: u.y + 3 }] });
    a.until(() => m.courier !== null, 100);
    a.until(() => m.courier === null, 3000);
  }
  expect(a.b.log.filter((l) => l.msg?.k === 'courierLate')).toEqual([]);
}, 60_000);

for (const far of [false, true]) it(`sukkulan palvelema ${far ? 'kaukainen ' : ''}kaivaja vie kuorman sukkulalle, vaikka toinen laiva olisi vapaana`, () => {
  const isles = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) t[idx(x, y)] = y >= 4 && y <= 40 && ((x >= 4 && x <= 30) || (x >= 46 && x <= 70)) ? T.GRASS : T.WATER; };
  const a = arena('true', isles, undefined, { seats: DUEL, seasons: false, dayNight: false, mapKind: 'archipelago', mines: [{ x: 54, y: 20, gold: 5000 } as never] }), k = a.me.king;
  place(k, 48.5, 22.5); k.rooted = true;
  a.run(2);
  for (const y of [18, 23]) a.put(0, 'transportShip', 33, y);
  const us = [0, 1, 2].map((i) => a.put(0, 'worker', 27, 18 + i * 2)), main = a.w.buildings.find((b) => b.owner === 0)!;
  a.run(1);
  k.x = k.px = 27; a.run(3);
  a.command({ unitIds: us.map((u) => u.id), kind: 'gather', resource: 'gold', points: [{ x: 55, y: 21 }], ferry: true });
  a.run(200);
  k.x = k.px = 50;
  a.run(2400);
  if (far) { a.put(0, 'messenger', 26, 20); k.x = k.px = 27; a.run(3); }
  a.until(() => us.every((u) => u.carrying === 'gold'), 1500);
  a.command({ unitIds: us.map((u) => u.id), kind: 'deliver', buildingId: main.id, points: [{ x: 15.5, y: 15.5 }], ferry: true });
  const before = a.me.gold;
  a.until(() => a.me.gold >= before + 90, 4500);
  expect(us.every((u) => u.gather?.kind === 'gold')).toBe(true);
}, 60_000);

it('jonosta poistettu rakennus ei palaa näkymään, kun poiston viejä palaa ennen rakennuskäskyn viejää', () => {
  const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false }), home = a.raise('fortress', 20, 14);
  a.me.gold = a.me.wood = 2000;
  const u = a.put(0, 'worker', 60, 28);
  a.put(0, 'messenger', 19, 19);
  a.run(3);
  a.command({ unitIds: [u.id], kind: 'build', building: 'farm', points: [{ x: 80, y: 30 }], then: [{ kind: 'build', building: 'farm', points: [{ x: 86, y: 30 }] }] });
  a.run(5);
  const p = a.put(0, 'pigeon', 21.5, 15.5);
  settleIn(p, home);
  a.run(1);
  a.command({ unitIds: [u.id], kind: 'none', points: [], unqueue: { building: 'farm', x: 80, y: 30 }, pigeon: true });
  let back = 0;
  for (let i = 0; i < 4000; i++) { a.run(1); if (a.view().plannedBuilds!.some((q) => q.x === 80)) back++; }
  expect(back).toBe(0);
  expect(a.w.buildings.filter((b) => b.kind === 'farm').map((b) => b.x)).toEqual([86]);
}, 60_000);

it('vanhempi edelle otettu käsky ei keskeytä uudempaa, vaikka se saapuisi myöhemmin', () => {
  const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false }), u = a.put(0, 'swordsman', 27, 28);
  a.run(1);
  const order = (at: Vec): ReturnType<typeof makeOrder> => makeOrder(a.w, 0, { unitIds: [u.id], kind: 'move', points: [at], first: true } as CommandSpec, [u] as never, a.b.chart.terrain)!;
  const older = order({ x: 33, y: 28 }), newer = order({ x: 27, y: 33 });
  receiveOrder(a.w, u, newer);
  a.run(5);
  receiveOrder(a.w, u, older);
  expect([u.current?.seq, ...u.queue.map((s) => s.seq)].slice(0, 2)).toEqual([newer.seq, older.seq]);
});

it('jonoon lisätty käsky, joka ehtii perille ennen alkuperäistä, ei syrjäytä sitä', () => {
  const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false }), u = a.put(0, 'swordsman', 27, 28);
  a.run(1);
  const order = (at: Vec, append: boolean): ReturnType<typeof makeOrder> => makeOrder(a.w, 0, { unitIds: [u.id], kind: 'move', points: [at], append } as CommandSpec, [u] as never, a.b.chart.terrain)!;
  const base = order({ x: 40, y: 28 }, false), added = order({ x: 27, y: 40 }, true);
  receiveOrder(a.w, u, added);
  a.run(5);
  receiveOrder(a.w, u, base);
  expect([u.current?.seq, ...u.queue.map((s) => s.seq)]).toEqual([base.seq, added.seq]);
  a.until(() => Math.hypot(u.x - 40, u.y - 28) < 1.5, 1500);
  a.until(() => Math.hypot(u.x - 27, u.y - 40) < 1.5, 1500);
});

for (const kind of ['build', 'move'] as const) it(`jonoon lisätty keruu, joka ehtii perille ennen edeltävää käskyä (${kind}), alkaa vasta sen jälkeen`, () => {
  const a = arena('true', undefined, undefined, { seats: DUEL, seasons: false, dayNight: false, mines: [{ x: 34, y: 26, gold: 5000 } as never] }), u = a.put(0, 'worker', 27, 28);
  a.me.gold = a.me.wood = 2000;
  a.run(1);
  const order = (spec: object): ReturnType<typeof makeOrder> => makeOrder(a.w, 0, { unitIds: [u.id], ...spec } as CommandSpec, [u] as never, a.b.chart.terrain)!;
  const base = order({ kind, ...(kind === 'build' ? { building: 'farm' } : {}), points: [{ x: 27, y: 36 }] }), mine = order({ kind: 'gather', resource: 'gold', points: [{ x: 35, y: 27 }], append: true });
  receiveOrder(a.w, u, mine);
  a.run(5);
  expect(u.current?.kind).toBe('gather');
  receiveOrder(a.w, u, base);
  expect(u.current?.seq).toBe(base.seq);
  const gold = a.me.gold;
  a.until(() => (kind === 'build' ? a.w.buildings.some((b) => b.kind === 'farm' && b.done) : u.y > 34.5), 2000);
  a.until(() => u.carrying === 'gold' || a.me.gold > gold, 2500);
});

for (const how of ['liikekäsky kyyhkyllä', 'sukkulan siirto muualle'] as const) it(`kaukaisia kaivajia ei jätetä odottamaan sukkulaa, jota ei enää ole: ${how}`, () => {
  const isles = (t: Uint8Array): void => { for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) t[idx(x, y)] = y >= 4 && y <= 40 && ((x >= 4 && x <= 30) || (x >= 46 && x <= 70)) ? T.GRASS : T.WATER; };
  const a = arena('true', isles, undefined, { seats: DUEL, seasons: false, dayNight: false, mapKind: 'archipelago', mines: [{ x: 54, y: 20, gold: 5000 } as never] }), k = a.me.king;
  const home = a.raise('fortress', 22, 28), main = a.w.buildings.find((b) => b.owner === 0)!, at = (x: number): void => { place(k, x, 22.5); k.rooted = true; };
  at(48.5); a.run(2);
  const ships = [18, 23].map((y) => a.put(0, 'transportShip', 33, y));
  for (let i = 0; i < 4; i++) a.put(0, 'messenger', 24 + i, 24);
  const us = [0, 1, 2].map((i) => a.put(0, 'worker', 27, 18 + i * 2)), ids = us.map((u) => u.id);
  a.run(1); at(27); a.run(3);
  a.command({ unitIds: ids, kind: 'gather', resource: 'gold', points: [{ x: 55, y: 21 }], ferry: true });
  a.run(200); at(50); a.run(2400);
  a.until(() => us.every((u) => u.carrying === 'gold' && a.own(u)?.live), 3000);
  a.run(1); at(27); a.run(60);
  const bird = how === 'liikekäsky kyyhkyllä';
  if (bird) {
    for (let i = 0; i < 3; i++) settleIn(a.put(0, 'pigeon', 23.5, 29.5), home);
    a.run(2);
    a.command({ unitIds: ids, kind: 'move', points: [{ x: 60, y: 32 }], ferry: true, pigeon: true } as CommandSpec);
    a.run(1400);
  } else {
    const ship = ships.find((c) => c.shuttle)!;
    a.until(() => !!a.own(ship)?.live, 3000);
    a.command({ unitIds: [ship.id], kind: 'move', points: [{ x: 34, y: 30 }] });
    a.run(900);
  }
  const before = a.me.gold, loaded = ids.filter((id) => a.b.ghosts.get(id)?.carrying);
  a.command({ unitIds: loaded, kind: 'deliver', buildingId: main.id, points: [{ x: 15.5, y: 15.5 }], ferry: true, ...(bird ? { pigeon: true } : {}) } as CommandSpec);
  a.until(() => a.me.gold > before, 3600);
}, 60_000);
