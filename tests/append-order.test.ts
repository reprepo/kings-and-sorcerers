// Shift-jonon käskyt lähtevät yhtä aikaa omilla viejillään ja voivat tulla perille missä järjestyksessä tahansa. Joukko tekee ne silti
// siinä järjestyksessä, jossa ne annettiin. Testaajan löytö 24.12.: joutilas joukko aloitti jonon lopusta, ja se hajosi kahdelle saarelle.
import { describe, expect, it } from 'vitest';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { T, TPS, idx, type CommandSpec, type Vec } from '../src/sim/types';
import { parseClientMessage } from '../src/net/protocol';
import { RemoteGame } from '../src/net/remote-game';
import { dist, type Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

const P: Vec[] = [{ x: 30.5, y: 20.5 }, { x: 30.5, y: 32.5 }, { x: 20.5, y: 32.5 }];
/** Ajaa ja kirjaa, monennessako kohdassa käytiin. */
function walk(a: Arena, u: Unit, ps: Vec[], steps: number, out: number[]): void {
  a.run(steps, () => { const n = ps.findIndex((p) => Math.hypot(u.x - p.x, u.y - p.y) < 1); if (n >= 0 && out.at(-1) !== n) out.push(n); });
}

describe('jonoon lisätyt käskyt tulevat perille väärässä järjestyksessä', () => {
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) for (const gap of [1, 2 * TPS]) it(`järjestys ${order.map((n) => n + 1).join(', ')} ja väli ${gap} askelta: kohdat käydään järjestyksessä 1, 2, 3`, () => {
    const a = arena(), u = a.put(0, 'swordsman', 20.5, 20.5); a.run(2);
    const orders = P.map((p) => makeOrder(a.w, 0, { unitIds: [u.id], kind: 'move', append: true, points: [p] }, [u], u.nav));
    const seen: number[] = [];
    for (const n of order) { receiveOrder(a.w, u, orders[n]!); walk(a, u, P, gap, seen); }
    walk(a, u, P, 60 * TPS, seen);
    expect(seen).toEqual([0, 1, 2]);
  });
  it('kesken oleva seuranta ei katoa, kun sitä ennen annettu liike tulee perille myöhemmin', () => {
    const a = arena(), u = a.put(0, 'swordsman', 20.5, 20.5), k = a.put(0, 'swordsman', 40.5, 20.5); a.run(2);
    const move = makeOrder(a.w, 0, { unitIds: [u.id], kind: 'move', append: true, points: [P[2]!] }, [u], u.nav);
    const follow = makeOrder(a.w, 0, { unitIds: [u.id], kind: 'follow', append: true, targetId: k.id, points: [{ x: k.x, y: k.y }] }, [u], u.nav);
    receiveOrder(a.w, u, follow); a.run(TPS); receiveOrder(a.w, u, move);
    a.until(() => Math.hypot(u.x - P[2]!.x, u.y - P[2]!.y) < 1, 60 * TPS);
    a.until(() => Math.hypot(u.x - k.x, u.y - k.y) < 4, 60 * TPS);
  });
});

const B = { x: 70.5, y: 38.5 }, C = { x: 67.5, y: 66.5 }, HOME = { x: 24.5, y: 28.5 };
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const home = x >= 4 && x <= 28 && y >= 4 && y <= 36, b = x >= 60 && x <= 74 && y >= 30 && y <= 40, c = x >= 60 && x <= 74 && y >= 60 && y <= 72;
    t[idx(x, y)] = home || b || c ? T.GRASS : T.WATER;
  }
};
/** Kolme miestä saarella B ja laiva, joihin ei ole yhteyttä. Kuningas ja viejät ovat kotona. */
function afar(dock: Vec): { a: Arena; us: Unit[]; ship: Unit } {
  const a = arena('true', isles, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false }), k = a.me.king;
  k.x = k.post.x = 62.5; k.y = k.post.y = 32.5; a.run(2);
  const us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 62.5 + i, 34.5)), ship = a.put(0, 'transportShip', dock.x, dock.y); a.run(2);
  k.x = k.post.x = 22.5; k.y = k.post.y = 20.5; a.run(2);
  for (let i = 0; i < 7; i++) a.put(0, 'messenger', 21.5, 16.5 + i);
  a.run(2); expect(a.b.ghosts.get(us[0]!.id)!.live).toBe(false);
  return { a, us, ship };
}
/** Verkkopelin tie: selain tiivistää käskyn viestiksi, ja palvelin lukee ja tarkistaa viestin ennen kuin peli saa sen. */
const overNet = (a: Arena): ((spec: CommandSpec) => void) => {
  const g = new RemoteGame(a.view(), 0, 1, (m) => { const got = parseClientMessage(JSON.stringify(m)); if (got?.t !== 'cmd') throw new Error('Palvelin hylkäsi käskyn'); a.command(got.spec); });
  return (spec) => g.command(spec);
};
describe('Shift-jono joukoille, joihin ei ole yhteyttä', () => {
  // Viimeinen luku = montako viejää jono vaatii: kotirannassa laiva saa käskynsä suoraan.
  const docks = [['vieraan saaren rannassa', { x: 58.5, y: 33.5 }, 5], ['kotirannassa', { x: 31.5, y: 18.5 }, 3]] as const;
  // Käskyt samalla askeleella = Shift pohjassa. Eri askeleilla = Shift nousee klikkausten välissä, tai verkko jakaa viestit eri askelille.
  for (const [name, dock] of docks) for (const wait of [0, 1, 3]) for (const net of [false, true]) it(`laiva on ${name}, käskyjen väli ${wait} askelta${net ? ', verkkopeli' : ''}: joukko pysyy koossa ja käy B:n kohdan, saaren C ja kodin järjestyksessä`, () => {
    const { a, us } = afar(dock);
    const send = net ? overNet(a) : (spec: CommandSpec): void => a.command(spec);
    for (const p of [B, C, HOME]) { send({ unitIds: us.map((u) => u.id), kind: 'move', points: [p], append: true, ferry: true }); a.run(wait); }
    const at = (p: Vec, r: number): boolean => us.every((u) => !u.dead && !u.aboard && Math.hypot(u.x - p.x, u.y - p.y) < r);
    a.until(() => at(B, 4), 300 * TPS); a.until(() => at(C, 9), 500 * TPS); a.until(() => at(HOME, 7), 600 * TPS);
  });
  /** Kaikki järjestykset, joissa n viejää voi tulla perille. */
  const orders = (n: number): number[][] => (n === 0 ? [[]] : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, i) => [...o.slice(0, i), n - 1, ...o.slice(i)])));
  // Testaajan löytö 24.12.: laiva joukon rannassa otti miehen kyytiin samalla askeleella, ja aiemmin annettu käsky tuli vasta sitten.
  for (const [name, dock, count] of docks) for (const wait of [1, 10]) it(`laiva on ${name}, viejien väli ${wait} askelta: jono toimii kaikilla saapumisjärjestyksillä`, () => {
    const bad: string[] = [];
    for (const order of orders(count)) {
      const { a, us, ship } = afar(dock);
      for (const p of [B, C, HOME]) a.command({ unitIds: us.map((u) => u.id), points: [p], append: true, ferry: true });
      const couriers = (): Unit[] => a.w.units.filter((u) => !u.dead && u.courier !== null && u.courier.sentAt >= 0 && !u.courier.home);
      a.until(() => couriers().length === count, 20 * TPS);
      const sent = couriers().sort((p, q) => p.courier!.order.seq - q.courier!.order.seq);
      for (const n of order) { // viejä siirretään saajansa luo
        const m = sent[n]!, to = a.w.byId.get(m.courier!.todo[0]!.id)!; m.x = to.x + 0.4; m.y = to.y; m.goal = null; a.run(wait);
      }
      const seen: string[] = us.map(() => '');
      for (let t = 0; t < 400 && seen.some((v) => v !== 'BCK'); t++) a.run(TPS, () => us.forEach((u, i) => {
        const p = u.aboard ? '' : dist(u, B) < 4 ? 'B' : u.y > 58 && u.x > 58 ? 'C' : dist(u, HOME) < 7 ? 'K' : '';
        if (p && !seen[i]!.endsWith(p)) seen[i] += p;
      }));
      if (seen.some((s) => s !== 'BCK')) bad.push(`${order.join('')}: ${seen.join(' ')} laiva ${ship.x.toFixed(0)},${ship.y.toFixed(0)}`);
    }
    expect(bad).toEqual([]);
  }, 300_000);
  /** Lähettää jonon ja palauttaa viejät käskyjen järjestyksessä. */
  const sendAll = (a: Arena, us: Unit[], ps: Vec[], count: number): Unit[] => {
    for (const p of ps) a.command({ unitIds: us.map((u) => u.id), points: [p], append: true, ferry: true });
    const out = (): Unit[] => a.w.units.filter((u) => !u.dead && u.courier !== null && u.courier.sentAt >= 0 && !u.courier.home);
    a.until(() => out().length === count, 20 * TPS);
    return out().sort((p, q) => p.courier!.order.seq - q.courier!.order.seq);
  };
  const place = (u: Unit, p: Vec): void => { u.x = p.x; u.y = p.y; u.goal = null; };
  const forShip = (m: Unit, ship: Unit): boolean => m.courier!.todo[0]!.id === ship.id;
  // Katselmuksen löytö 24.12.: seuraavan matkan käskyn ensin saanut laiva lähti tyhjänä, ja joukko lähti kävelemään kohti toisen saaren rantaa.
  for (const who of ['laivan', 'joukon', 'kummankin'] as const) it(`${who} ensimmäinen viejä on 30 s myöhässä: laiva ja joukko odottavat sitä, ja jono tehdään loppuun`, () => {
    const { a, us, ship } = afar(docks[0][1]), sent = sendAll(a, us, [C, HOME], 4);
    const slow = sent.slice(0, 2).filter((m) => who === 'kummankin' || forShip(m, ship) === (who === 'laivan')), at = slow.map((m) => ({ x: m.x, y: m.y }));
    expect(slow.length).toBe(who === 'kummankin' ? 2 : 1);
    for (let t = 0; t < 30 * TPS; t++) { slow.forEach((m, i) => place(m, at[i]!)); a.run(1); }
    const all = (p: Vec, r: number): boolean => us.every((u) => !u.dead && !u.aboard && dist(u, p) < r);
    a.until(() => all(C, 9), 300 * TPS); a.until(() => all(HOME, 7), 400 * TPS);
  });
  for (const tells of ['viejä palaa', 'viejä kaatuu, ja yhteys palautuu']) it(`laiva on jo merellä, kun ensimmäinen käsky tulee: kohta jää väliin, ja pelaaja kuulee siitä, kun ${tells}`, () => {
    const { a, us, ship } = afar(docks[0][1]), sent = sendAll(a, us, [B, C], 3).filter((m) => !forShip(m, ship)), first = sent[0]!, at = { x: first.x, y: first.y };
    const told = (): number[] => a.b.log.flatMap((l) => (l.msg?.k === 'orderMissed' ? [l.msg.count] : []));
    a.until(() => { place(first, at); return ship.cargo.length === 3 && ship.y > 45; }, 200 * TPS);
    a.until(() => { if (us.some((u) => !u.received.has(first.courier!.order.seq))) place(first, { x: ship.x + 0.5, y: ship.y }); return first.courier!.home; }, 20 * TPS);
    expect(told()).toEqual([]); // tieto on vasta viejällä ja joukolla
    if (tells === 'viejä palaa') { a.until(() => told().length > 0, 200 * TPS); expect(first.courier).toBe(null); }
    else {
      first.hp = 0; first.dead = true;
      a.until(() => us.every((u) => !u.aboard && dist(u, C) < 9), 200 * TPS); expect(told()).toEqual([]);
      const k = a.me.king; k.x = k.post.x = 66.5; k.y = k.post.y = 64.5; a.run(3);
    }
    expect(told()).toEqual([3]);
    a.until(() => us.every((u) => !u.aboard && dist(u, C) < 9), 200 * TPS); a.run(100 * TPS); expect(told()).toEqual([3]);
  });
  // Katselmuksen löydöt 24.12.
  for (const [what, two] of [['joukko kaatuu viejän käynnin jälkeen: viejä kertoo silti, mitä se tietää, eikä sen vaikeneminen paljasta kuolemaa', false], ['kaksi kohtaa jää väliin: kummastakin kerrotaan kerran', true], ['väärennetty käsky: omistaja kuulee sen, mitä hänen oma käskynsä olisi saanut aikaan', false]] as const) it(what, () => {
    const { a, us, ship } = afar(docks[0][1]), ps = two ? [B, { x: 72.5, y: 36.5 }, C] : [B, C];
    const men = sendAll(a, us, ps, ps.length + 1).filter((m) => !forShip(m, ship)), slow = men.slice(0, ps.length - 1), at = slow.map((m) => ({ x: m.x, y: m.y }));
    const told = (): number[] => a.b.log.flatMap((l) => (l.msg?.k === 'orderMissed' ? [l.msg.count] : []));
    const jobs = slow.map((m) => m.courier!);
    a.until(() => { slow.forEach((m, n) => place(m, at[n]!)); return ship.cargo.length === 3 && ship.y > 45; }, 200 * TPS);
    if (what.startsWith('väärennetty')) {
      const c = jobs[0]!;
      c.forged = { ...c.order, append: false, steps: c.order.steps.map((q) => ({ ...q })) };
      a.w.forgeries.push({ thing: c, delivered: false } as never);
    }
    a.until(() => { slow.forEach((m, n) => { if (!jobs[n]!.home) place(m, { x: ship.x + 0.5, y: ship.y }); }); return jobs.every((c) => c.home); }, 20 * TPS);
    expect(jobs.map((c) => c.reports.map((r) => [r.missed, r.queue.some((q) => q.seq === c.order.seq)]))).toEqual(jobs.map(() => us.map(() => [true, false])));
    if (what.startsWith('joukko')) for (const u of us) { u.hp = 0; u.dead = true; }
    a.until(() => slow.every((m) => m.courier === null), 300 * TPS); a.run(5);
    expect(told()).toEqual(jobs.map(() => 3));
    const k = a.me.king; k.x = k.post.x = 66.5; k.y = k.post.y = 64.5; a.run(60 * TPS);
    expect(told()).toEqual(jobs.map(() => 3));
  });
});
