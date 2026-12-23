// Kaukainen lautta oikealla Saariston kartalla, kun pelaaja klikkaa laivan ensin saarelle C ja hetken päästä kotiin. Ensimmäinen viesti
// tavoittaa laivan vasta, kun se on jo purkanut joukot saarelle B. Viimeinen klikkaus pätee: laiva hakee joukot ja tuo ne kotiin.
// Testaaja löysi tapauksen selaimessa: tiedustelija seisoi klikatussa pisteessä C, joten klikkaus oli seuraamiskäsky eikä liikekäsky.
import { describe, expect, it } from 'vitest';
import { createLocalMatch } from '../src/sim/game';
import { computeRegions } from '../src/sim/regions';
import { T, TPS, type CommandSpec, type Vec } from '../src/sim/types';

const N = 166;
/** Neljä miekkamiestä laivassa matkalla saarelle B, yhteys juuri poikki ja kuusi viestinviejää kuninkaan luona. */
function voyage(seed: string) {
  const { match, dev } = createLocalMatch({
    seed, mapSize: N, mapKind: 'archipelago', forgedStart: false, seasons: false, dayNight: false,
    players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
  });
  const game = match.seat(0), run = (steps: number): void => { for (let i = 0; i < steps; i++) match.step(); };
  const contact = (on: boolean): void => dev.setRules({ who: 0, contact: on, free: false, fastBuild: false, fastTrain: false, god: false, mana: false, endless: false, scriptOff: true });
  contact(true); run(3);
  const v = game.view(), truth = dev.truth(v, 0), t = truth.chart.terrain, r = computeRegions(t), king = { x: v.commander!.x, y: v.commander!.y };
  const isle = (p: Vec): number => r.island[Math.floor(p.y) * N + Math.floor(p.x)]!, foes = new Set(truth.enemies.filter((u) => u.kind === 'commander').map(isle));
  /** Lähin ruutu pisteestä from, joka täyttää ehdon. */
  const nearest = (from: Vec, ok: (i: number, p: Vec, d: number) => boolean): Vec => {
    let best: Vec | null = null, bestD = Infinity;
    for (let i = 3 * N; i < N * N - 3 * N; i++) {
      const p = { x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 }, d = Math.hypot(p.x - from.x, p.y - from.y);
      if (d < bestD && ok(i, p, d)) { best = p; bestD = d; }
    }
    return best!;
  };
  const flat = (i: number): boolean => [0, 1, -1, 2, -2, N, -N, 2 * N, -2 * N].every((q) => t[i + q] === T.GRASS), home = isle(king);
  const B = nearest(king, (i, p) => flat(i) && isle(p) !== home && !foes.has(isle(p)) && r.islandTiles[isle(p)]! > 150);
  const C = nearest(B, (i, p) => flat(i) && isle(p) !== home && isle(p) !== isle(B) && r.islandTiles[isle(p)]! >= 60);
  const shore = nearest(king, (i, p, d) => flat(i) && isle(p) === home && d > 9), dock = nearest(king, (i) => t[i] === T.WATER && r.shore[i] === home);
  // Päärakennus lähimpään vapaaseen paikkaan: sen mukana pelaaja tuntee kotirantansa.
  const places = Array.from({ length: 51 * 51 }, (_, i) => ({ x: (i % 51) - 25, y: Math.floor(i / 51) - 25 })).sort((p, q) => Math.max(Math.abs(p.x), Math.abs(p.y)) - Math.max(Math.abs(q.x), Math.abs(q.y)));
  places.some((p) => dev.spawnBuilding(0, 'main', { x: Math.round(king.x) + p.x, y: Math.round(king.y) + p.y }) === 'ok');
  const old = new Set(v.own.map((u) => u.id));
  dev.spawnUnits(0, 'transportShip', 1, dock); dev.spawnUnits(0, 'swordsman', 4, { x: king.x + 1, y: king.y + 3 }); dev.spawnUnits(0, 'scout', 1, B); run(40);
  dev.spawnUnits(0, 'scout', 1, C); run(40);
  const mine = game.view().own.filter((u) => !old.has(u.id)), ship = mine.find((u) => u.kind === 'transportShip')!.id, us = mine.filter((u) => u.kind === 'swordsman').map((u) => u.id);
  const scout = mine.filter((u) => u.kind === 'scout').at(-1)!;
  // Todellinen paikka: omistajan näkymästä joukko puuttuu, jos hän luulee sen kadonneen. Kyydissä oleva on aina laivan kohdalla.
  const real = (id: number): Vec => dev.thing(id)!, aboard = (id: number): boolean => { const u = real(id), s = real(ship); return u.x === s.x && u.y === s.y; };
  const send = (spec: Partial<CommandSpec>): void => game.command({ unitIds: [ship], kind: 'move', points: [], ferry: true, ...spec });
  send({ unitIds: us, points: [B] });
  for (let i = 0; i < 1800 && !us.every(aboard); i++) run(1);
  contact(false);
  for (let i = 0; i < 200 && game.view().own.find((u) => u.id === ship)!.live; i++) run(1);
  dev.spawnUnits(0, 'messenger', 6, { x: king.x + 2, y: king.y + 2 }); run(2);
  const where = (): string[] => us.map((id) => { const u = real(id); return aboard(id) ? 'laivassa' : isle(u) === home ? 'koti' : isle(u) === isle(B) ? 'B' : isle(u) === isle(C) ? 'C' : 'muu'; });
  const log = (): string[] => game.view().log.map((l) => l.msg?.k ?? '');
  return { run, send, where, log, C, shore, scout };
}

const FIRST = {
  seuraa: (o: ReturnType<typeof voyage>): Partial<CommandSpec> => ({ kind: 'follow', targetId: o.scout.id }),
  liiku: (o: ReturnType<typeof voyage>): Partial<CommandSpec> => ({ points: [o.C] }),
  pura: (o: ReturnType<typeof voyage>): Partial<CommandSpec> => ({ kind: 'unload', points: [o.C] }),
};
describe('kaukainen lautta: klikkaus C ja sitten koti', () => {
  // Siemenillä testi16, testi33 ja testi36 laiva on käskyn hetkellä pelaajalle tutkimattomassa ruudussa lähellä maata. Se sai ennen kotiin
  // pelkän siirtokäskyn, koska sen merta ei tunnistettu: joukot jäivät kotirannassa kyytiin (ferry.ts, afloat).
  // Pitkä väli vain kahdella siemenellä: muilla toinen viejä ei aina löydä tiedustelijaa seurannutta laivaa tuntemattomalta mereltä
  // (pelaaja saa siitä ilmoituksen).
  for (const [seed, waits] of [['testi0', [1, 3, 20]], ['testi1', [1, 3, 20]], ['testi2', [1, 3]], ['testi3', [1, 3]], ['testi16', [3]], ['testi33', [3]], ['testi36', [3]]] as const) for (const first of ['seuraa', 'liiku', 'pura'] as const) for (const wait of waits) it(`${seed}, ensin ${first}, väli ${wait} s: joukot ovat kotona`, () => {
    const o = voyage(seed);
    expect(o.where()).toEqual(Array(4).fill('laivassa'));
    o.send(FIRST[first](o)); o.run(wait * TPS);
    o.send({ points: [o.shore] });
    for (let i = 0; i < 200 && !o.where().every((w) => w === 'koti'); i++) o.run(TPS);
    expect(o.where()).toEqual(Array(4).fill('koti'));
    // Joukkojen oma viejä ei löydä heitä maista, mutta he ovat laivassa, jonka viejä tavoitti: heitä ei väitetä kadonneiksi eikä kuolleiksi.
    expect(o.log().filter((k) => k === 'courierLostUnits' || k === 'unitPresumedDead')).toEqual([]);
  });
});
