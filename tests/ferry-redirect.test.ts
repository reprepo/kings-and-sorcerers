// Pelaaja muuttaa mielensä, kun lautta on jo matkalla: viimeisin klikkaus pätee, eikä kukaan jää väärälle saarelle tai laiva merelle.
import { describe, expect, it } from 'vitest';
import { T, TPS, idx, type UnitKind, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';
import { settleIn } from '../src/sim/pigeons';

const trees = { x0: 66, x1: 70, y0: 72, y1: 76 };
/** Koti A lännessä, B idässä ja C etelässä. */
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const a = x >= 4 && x <= 30 && y >= 4 && y <= 40, b = x >= 46 && x <= 80 && y >= 4 && y <= 40, c = x >= 60 && x <= 92 && y >= 60 && y <= 92;
    t[idx(x, y)] = a || b || c ? (x >= trees.x0 && x <= trees.x1 && y >= trees.y0 && y <= trees.y1 ? T.FOREST : T.GRASS) : T.WATER;
  }
};
const ON = { A: { x: 20.5, y: 30.5 }, B: { x: 56.5, y: 20.5 }, C: { x: 74.5, y: 68.5 } };
type Isle = keyof typeof ON;
const isleOf = (u: Unit): Isle | 'meri' => (u.aboard ? 'meri' : u.x < 32 ? 'A' : u.x > 45 && u.y < 42 ? 'B' : u.x > 58 && u.y > 58 ? 'C' : 'meri');
const ids = (us: Unit[]): number[] => us.map((u) => u.id);
/** Laiva, jolla on kolme joukkoa kyydissä matkalla saarelle `to`. */
function sailing(to: Isle, kind: UnitKind = 'swordsman', radio = false, fog?: (chart: Uint8Array) => void): { a: Arena; s: Unit; us: Unit[] } {
  const a = arena('true', isles, fog, { mapKind: 'archipelago', seasons: false, dayNight: false }), k = a.me.king;
  k.x = 26.5; k.y = 16.5; k.post = { x: k.x, y: k.y };
  if (radio) a.raise('futuristicTech', 4, 4); // käskyt perille heti
  a.run(2);
  const s = a.put(0, 'transportShip', 33.5, 16.5), us = [0, 1, 2].map((i) => a.put(0, kind, 22.5 + i, 18.5));
  if (kind === 'worker') a.command({ unitIds: ids(us), kind: 'gather', points: [{ x: 68.5, y: 73.5 }], ferry: true });
  else a.command({ unitIds: ids(us), points: [ON[to]], ferry: true });
  a.until(() => s.cargo.length === 3, 90 * TPS);
  return { a, s, us };
}
const couriers = (a: Arena, n: number): void => { for (let i = 0; i < n; i++) a.put(0, 'messenger', 27.5, 15.5 + i); };
const click = (a: Arena, who: Unit[], at: Vec): void => a.command({ unitIds: ids(who), points: [at], ferry: true });

describe('lautan uusi kohde matkan aikana', () => {
  for (const who of ['laiva', 'joukot', 'molemmat'] as const) for (const last of ['A', 'B'] as const) it(`yhteydessä oleva lautta tottelee myös toista muutosta (${who}): B, C, ${last}`, () => {
    const { a, s, us } = sailing('B', 'swordsman', true), picked = who === 'laiva' ? [s] : who === 'joukot' ? us : [s, ...us];
    a.run(3 * TPS);
    click(a, picked, ON.C); a.run(2 * TPS);
    click(a, picked, ON[last]);
    a.run(120 * TPS);
    expect(us.map(isleOf)).toEqual([last, last, last]);
  });
  it('sama seuraamiskäskyn jälkeen', () => {
    const { a, s, us } = sailing('B', 'swordsman', true), leader = a.put(0, 'swordsman', ON.C.x, ON.C.y);
    a.run(3 * TPS);
    a.command({ unitIds: [s.id], kind: 'follow', targetId: leader.id, points: [ON.C], ferry: true }); a.run(TPS);
    click(a, [s], ON.A);
    a.run(100 * TPS);
    expect(us.map(isleOf)).toEqual(['A', 'A', 'A']);
  });
  for (const who of ['laiva', 'joukot'] as const) for (const [wait, last] of [[0.5, 'B'], [3, 'B'], [3, 'A']] as const) it(`kaukainen lautta (${who}): toinen klikkaus ${last} ${wait} s ensimmäisen (B) jälkeen, kun kirje on vielä matkalla`, () => {
    const { a, s, us } = sailing('C'), picked = who === 'laiva' ? [s] : us;
    a.until(() => gap(s, ON.C) < 14, 90 * TPS);
    couriers(a, 4);
    click(a, picked, ON.B); a.run(Math.round(wait * TPS));
    click(a, picked, ON[last]);
    a.run(220 * TPS);
    expect(us.map(isleOf)).toEqual([last, last, last]);
  });
  /** Saari B on omistajalle sumua: sen rantaa ei tunneta. */
  const fog = (chart: Uint8Array): void => { for (let y = 0; y < 50; y++) for (let x = 40; x < 96; x++) chart[idx(x, y)] = T.UNKNOWN; };
  const reveal = (a: Arena): void => { for (let y = 0; y < 50; y++) for (let x = 40; x < 96; x++) a.b.chart.terrain[idx(x, y)] = a.w.ground[0]![idx(x, y)]!; a.b.chartVersion++; a.run(1); };
  for (const radio of [true, false]) for (const [wait, last] of [...(radio ? [[4, 'C']] as const : []), [90, 'C'], [90, 'B']] as const) it(`tuntematonta rantaa kohti käynyt ${radio ? 'yhteydessä oleva' : 'kaukainen'} lautta purkaa joukot, kun se klikataan tunnetulle rannalle ${last} (${wait} s)`, () => {
    const { a, s, us } = sailing('C', 'swordsman', radio, fog);
    if (!radio) { a.until(() => !a.b.ghosts.get(s.id)!.live, 60 * TPS); couriers(a, 8); }
    click(a, [s], ON.B);
    a.until(() => s.current?.kind === 'move', 90 * TPS); a.run(wait * TPS);
    expect(s.cargo.length).toBe(3); // sumuun ei pureta
    if (last === 'B') reveal(a);
    click(a, [s], ON[last]);
    a.run(240 * TPS);
    expect(us.map(isleOf)).toEqual([last, last, last]);
  });
  it('kaukaiselle lautalle, joka on yhä menossa tuntematonta rantaa kohti, lähtee purkukäsky eikä pelkkää siirtoa', () => {
    // Viejä ei välttämättä löydä laivaa tuntemattomalta mereltä, joten tässä katsotaan vain lähtevä käsky.
    const { a, s } = sailing('C', 'swordsman', false, fog);
    a.until(() => !a.b.ghosts.get(s.id)!.live, 60 * TPS); couriers(a, 8);
    click(a, [s], ON.B);
    a.until(() => s.current?.kind === 'move', 90 * TPS); a.run(4 * TPS);
    click(a, [s], ON.C);
    expect(a.b.pending.filter((p) => p.unitIds.includes(s.id)).at(-1)!.order.steps.map((o) => o.kind)).toEqual(['unload']);
  });
  for (const radio of [true, false]) for (const between of [{}, { stance: 'dontAttack' as const }]) it(`tilannekysely tai käytöksen vaihto välissä ei jätä joukkoja ruumaan (yhteys ${radio}, ${JSON.stringify(between)})`, () => {
    const { a, s } = sailing('C', 'swordsman', radio, fog);
    if (!radio) { a.until(() => !a.b.ghosts.get(s.id)!.live, 60 * TPS); couriers(a, 8); }
    click(a, [s], ON.B);
    a.until(() => s.current?.kind === 'move', 90 * TPS); a.run(4 * TPS);
    a.command({ unitIds: [s.id], kind: 'none', points: [], ...between });
    click(a, [s], ON.C);
    const steps = radio ? [s.current!] : a.b.pending.filter((p) => p.unitIds.includes(s.id)).at(-1)!.order.steps;
    expect(steps.map((o) => o.kind)).toEqual(['unload']);
  });
  it('tyhjennetty laiva on taas tavallinen kuljetus: käsin lastattu laiva ei pura itse', () => {
    const { a, s } = sailing('C', 'swordsman', true, fog);
    click(a, [s], ON.B); a.run(3 * TPS); reveal(a);
    a.until(() => !s.current && !s.active, 200 * TPS);
    expect(a.b.ghosts.get(s.id)!.detour).toBe(true);
    a.command({ unitIds: [s.id], kind: 'unload', points: [ON.C], append: true }); // jonoon, joten laivan matka ei vaihdu
    a.until(() => s.cargo.length === 0, 240 * TPS); a.run(5 * TPS);
    expect(a.b.ghosts.get(s.id)!.detour).toBeUndefined();
    const more = [0, 1].map((i) => a.put(0, 'swordsman', s.x + i, 62.5)); a.run(2);
    a.command({ unitIds: ids(more), kind: 'board', targetId: s.id, points: [{ x: s.x, y: s.y }] });
    a.until(() => s.cargo.length === 2, 60 * TPS); a.run(2 * TPS);
    click(a, [s], ON.A); a.run(120 * TPS);
    expect(s.cargo.length).toBe(2);
  });
  it('merelle lähetetty lautta ei ole enää joukkojen lautta: tuntemattomassa käynti ei muuta sitä', () => {
    const { a, s } = sailing('C', 'swordsman', true, fog);
    click(a, [s], ON.B); a.run(3 * TPS);
    click(a, [s], { x: 38.5, y: 60.5 }); a.until(() => gap(s, { x: 38.5, y: 60.5 }) < 2, 90 * TPS);
    click(a, [s], ON.C); a.run(60 * TPS);
    expect(s.cargo.length).toBe(3);
  });
  /** Lautta on vienyt joukot C:lle ja lähtenyt jonossa olleella käskyllä merelle. Omistaja ei ole kuullut purusta laivalta. */
  const gone = (unknown: boolean): { a: Arena; s: Unit; us: Unit[] } => {
    const r = sailing('C', 'swordsman', false, unknown ? fog : undefined), { a, s } = r;
    a.command({ unitIds: [s.id], points: [{ x: 38.5, y: 88.5 }], append: true });
    a.until(() => s.cargo.length === 0, 200 * TPS); a.until(() => gap(s, ON.C) > 30, 120 * TPS);
    return r;
  };
  for (const unknown of [false, true]) for (const how of ['ei tiedä', 'tietää', 'tietää ja käski'] as const) it(`merelle jatkanut lautta klikataan ${unknown ? 'tuntemattomaan' : 'tunnettuun'} B:hen, kun omistaja ${how}${how === 'ei tiedä' ? ' joukkojen nousseen maihin: ne haetaan' : ': maissa tiedetyt jäävät C:lle'}`, () => {
    const { a, s, us } = gone(unknown), k = a.me.king;
    if (how === 'ei tiedä') couriers(a, 4);
    else {
      k.x = 78.5; k.y = 70.5; k.post = { x: k.x, y: k.y }; a.run(5); // kuningas joukkojen vieressä
      for (let i = 0; i < 4; i++) a.put(0, 'messenger', 77.5, 71.5 + i);
      expect(us.every((u) => a.b.ghosts.get(u.id)!.live)).toBe(true);
    }
    if (how === 'tietää ja käski') { click(a, us, { x: 84.5, y: 84.5 }); a.run(12 * TPS); }
    click(a, [s], ON.B); a.run(2);
    if (how !== 'ei tiedä') expect(us.map((u) => u.current)).toEqual([null, null, null]); // ei turhaa käskyä
    let fetched = false;
    a.run(240 * TPS, () => { fetched ||= us.some((u) => u.aboard !== 0); });
    expect(fetched).toBe(how === 'ei tiedä');
    if (how !== 'ei tiedä') expect(us.map(isleOf)).toEqual(['C', 'C', 'C']);
  });
  for (const unknown of [false, true]) for (const n of [1, 2]) it(`omistaja tietää ${n}/3 joukosta olevan maissa ja klikkaa laivan ${unknown ? 'tuntemattomaan' : 'tunnettuun'} B:hen: laiva hakee vain muut`, () => {
    const { a, s, us } = gone(unknown), k = a.me.king, known = us.slice(0, n), rest = us.slice(n);
    known.forEach((u, i) => { u.x = 88.5 - i; u.y = 88.5; u.post = { x: u.x, y: u.y }; });
    k.x = 87.5; k.y = 87.5; k.post = { x: k.x, y: k.y }; a.run(5);
    for (let i = 0; i < 4; i++) a.put(0, 'messenger', 86.5, 86.5 + i);
    expect(us.map((u) => a.b.ghosts.get(u.id)!.live)).toEqual(us.map((_, i) => i < n));
    click(a, [s], ON.B);
    expect(a.b.pending.some((p) => p.unitIds.includes(s.id))).toBe(true);
    let taken = false;
    a.run(240 * TPS, () => { taken ||= known.some((u) => u.aboard !== 0); });
    expect(taken).toBe(false);
    expect(rest.every((u) => (unknown ? u.aboard === s.id : isleOf(u) === 'B'))).toBe(true); // tuntemattomaan rantaan ei pureta
  });
  // Laivan klikkauksesta lähtee viejä myös matkustajille. Se ei löydä heitä maista, mutta vasta laiva kertoo, ovatko he sen mukana.
  const notices = (a: Arena): number[] => a.b.log.flatMap((l) => (l.msg?.k === 'courierLostUnits' ? [l.msg.count] : []));
  const died = (a: Arena): number => a.b.log.filter((l) => l.msg?.k === 'unitPresumedDead').length;
  for (const fate of ['elossa', 'kaatuneet', 'laiva upposi'] as const) it(`matkustajien viejä ei löydä heitä, ja he ovat ${fate}: ilmoitus vastaa totuutta`, () => {
    const { a, s, us } = gone(false);
    if (fate !== 'elossa') for (const u of us) { u.hp = 0; u.dead = true; }
    if (fate === 'laiva upposi') { s.hp = 0; s.dead = true; }
    couriers(a, 4); click(a, [s], ON.B);
    let early = 0;
    a.run(100 * TPS, () => { if (us.some((u) => a.b.ghosts.get(u.id)?.missing)) early++; });
    a.run(140 * TPS);
    if (fate === 'kaatuneet') {
      // Laiva jäi purkurantaan etsimään heitä. Kun sen olisi pitänyt jo ehtiä perille, etsinnän tulos kerrotaan, mutta kuolemasta ei vielä tiedetä.
      expect([notices(a), died(a)]).toEqual([[3], 0]);
      expect(us.every((u) => { const g = a.b.ghosts.get(u.id)!; return g.lost && !g.missing; })).toBe(true);
      couriers(a, 4); click(a, [s], ON.A); // tyhjän laivan seuraava kertomus ratkaisee
    }
    a.run(300 * TPS);
    if (fate === 'elossa') {
      expect(us.map(isleOf)).toEqual(['B', 'B', 'B']);
      expect([early, notices(a), died(a)]).toEqual([0, [], 0]);
    } else {
      expect(notices(a).reduce((n, k) => n + k, 0)).toBeGreaterThanOrEqual(3);
      expect(died(a)).toBe(fate === 'kaatuneet' ? 3 : 4);
      expect(us.some((u) => a.b.ghosts.has(u.id))).toBe(false);
    }
  });
  /** Laiva haki joukot jo takaisin ruumaan omistajan tietämättä. */
  const reboard = (s: Unit, us: Unit[]): void => { for (const u of us) { u.aboard = s.id; u.x = s.x; u.y = s.y; s.cargo.push(u.id); } };
  const kill = (us: Unit[]): void => { for (const u of us) { u.hp = 0; u.dead = true; } };
  const ghosts = (a: Arena, us: Unit[]) => us.map((u) => a.b.ghosts.get(u.id));
  it('laivan kertomus lastista löytää matkustajat, joita heidän oma viejänsä ei tavannut', () => {
    const { a, s, us } = gone(false); reboard(s, us); couriers(a, 6);
    a.command({ unitIds: ids(us), kind: 'none', points: [], stance: 'dontAttack' }); a.run(2);
    a.command({ unitIds: [s.id], kind: 'none', points: [] });
    a.until(() => ghosts(a, us).every((g) => g!.missing), 200 * TPS);
    a.run(300 * TPS);
    expect(ghosts(a, us).map((g) => g && [g.missing, g.lost, g.aboard])).toEqual(us.map(() => [false, false, s.id]));
    expect(died(a)).toBe(0);
  });
  for (const alive of [true, false]) it(`laivan viejä kaatuu matkalla: matkustajia ei julisteta kuolleiksi ennen kuin laivasta kuullaan (elossa ${alive})`, () => {
    const { a, s, us } = gone(false); couriers(a, 4);
    if (alive) reboard(s, us); else kill(us);
    click(a, [s], ON.B); a.run(8 * TPS);
    const e = a.b.expected.find((x) => x.unitIds.includes(s.id))!;
    kill(a.w.units.filter((u) => u.id === e.courierId));
    a.until(() => a.b.log.some((l) => l.msg?.k === 'courierLate'), 400 * TPS); a.run(150 * TPS);
    expect(died(a)).toBe(0);
    expect(ghosts(a, us).map((g) => g && [g.missing, g.lost])).toEqual(us.map(() => [false, true]));
    couriers(a, 4); a.command({ unitIds: [s.id], kind: 'none', points: [] }); a.run(500 * TPS);
    expect(died(a)).toBe(alive ? 0 : 3);
    expect(ghosts(a, us).every((g) => (alive ? g && !g.missing && !g.lost : !g))).toBe(true);
  });
  // Kyyhky kertoo vain, että laiva sai käskyn. Joukkojen oma viejä palaa myöhemmin tyhjin käsin.
  for (const alive of [true, false]) it(`kyyhky laivalle ja viejä matkustajille: heitä ei julisteta kuolleiksi ennen kuin laivasta kuullaan (elossa ${alive})`, () => {
    const { a, s, us } = gone(false);
    if (alive) reboard(s, us); else kill(us);
    const loft = a.raise('fortress', 10, 10); settleIn(a.put(0, 'pigeon', 11.5, 13.5), loft); couriers(a, 4); a.run(2);
    a.command({ unitIds: [s.id], points: [ON.B], ferry: true, pigeon: true });
    expect(a.b.expected.filter((e) => e.pigeon).map((e) => e.unitIds)).toEqual([[s.id]]);
    expect(a.b.expected.some((e) => !e.pigeon && us.every((u) => e.unitIds.includes(u.id)))).toBe(true);
    a.run(400 * TPS);
    expect([notices(a), died(a)]).toEqual([[3], 0]); // sama tieto kummassakin: viejä ei löytänyt heitä
    expect(ghosts(a, us).map((g) => g && [g.missing, g.lost])).toEqual(us.map(() => [false, true]));
    if (alive) expect(us.map(isleOf)).toEqual(['B', 'B', 'B']);
  });
  it('maissa tiedetyt joukot haetaan, kun pelaaja käskee niitä itseään toiselle saarelle', () => {
    const { a, us } = gone(false), k = a.me.king;
    k.x = 78.5; k.y = 70.5; k.post = { x: k.x, y: k.y }; a.run(5);
    for (let i = 0; i < 4; i++) a.put(0, 'messenger', 77.5, 71.5 + i);
    click(a, us, ON.B); a.run(240 * TPS);
    expect(us.map(isleOf)).toEqual(['B', 'B', 'B']);
    expect(a.b.log.some((l) => l.msg?.k === 'noFreeCarrier')).toBe(false); // lautta hakee heidät
  });
  it('purkupaikasta jo lähtenyt kaukainen lautta palaa hakemaan matkustajat ja vie heidät klikattuun paikkaan', () => {
    const { a, s, us } = sailing('C', 'worker');
    a.until(() => s.cargo.length === 0, 90 * TPS);
    couriers(a, 4);
    a.until(() => s.shuttle?.leg === 'home' && !!s.goal && gap(s, ON.C) > 30, 300 * TPS); // vie kuormia kotiin, omistaja luulee työläisten olevan kyydissä
    expect(a.b.ghosts.get(s.id)!.cargo.length).toBe(3);
    click(a, [s], ON.B);
    a.until(() => us.every((u) => isleOf(u) === 'B'), 300 * TPS);
    expect(us.map(isleOf)).toEqual(['B', 'B', 'B']);
  });
  for (const leg of ['dock', 'home'] as const) it(`sukkulaksi jäänyt kaukainen lautta ei pysähdy keskelle merta (${leg})`, () => {
    const { a, s } = sailing('C', 'worker');
    a.until(() => s.cargo.length === 0, 90 * TPS);
    couriers(a, 4);
    a.until(() => s.shuttle?.leg === leg && (leg === 'dock' || !!s.goal), 200 * TPS); a.run(leg === 'dock' ? 5 : 60);
    click(a, [s], ON.B);
    a.until(() => s.shuttle === null, 100 * TPS);
    a.run(200 * TPS);
    expect(Math.min(gap(s, { x: 45.5, y: 20.5 }), gap(s, { x: 68, y: 58.5 }))).toBeLessThan(6); // B:n tai C:n rannassa, ei merellä
  });
});
