// Suorituskykytestit. Ajetaan muiden testien jälkeen yksin (vite.config.ts: projekti 'nopeus'),
// jotta rinnakkaisten testitiedostojen kuorma ei vääristä mittauksia.
import { appendFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LightField } from '../src/render/light';
import { addBuilding, canPlaceOn, finishBuilding } from '../src/sim/buildings';
import { commandUnits, observe } from '../src/sim/belief';
import { drawDisc, emptyChart } from '../src/sim/chart';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { createScenario, practice } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { MAP_SIZES, idx, type BuildingKind, type CommandSpec, type Faction, type MatchSetup, type Team, type UnitKind } from '../src/sim/types';
import { slotsAround } from '../src/sim/path';
import { isShip } from '../src/sim/data';
import { sameIsland } from '../src/sim/regions';
import { buildView } from '../src/sim/view';
import { addUnit } from '../src/sim/world';
import { loadsOf } from '../src/ui/logic';

const other = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');
const duel = (seed: string, faction: Faction = 'brute', first: Team = 0): MatchSetup =>
  ({ seed, players: [{ faction, team: first, control: 'seat' }, { faction: other(faction), team: first === 0 ? 1 : 0, control: 'seat' }] });

describe('kaksi pelaajaa', () => {
  it('kaksi pelaajaa, kummallakin 100 joukkoa: askel ja molempien näkymät keskimäärin alle 3 ms', () => {
    const measure = (): number => {
      const s = createScenario(duel('nopeus')), w = s.world, m = generateMap('nopeus');
      const kinds: UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'worker', 'worker', 'swordsman', 'scout', 'archer'];
      const armies = w.players.map((p) => {
        const chart = emptyChart();
        drawDisc(chart, w.ground[p.team], p.base.x, p.base.y, 60, 0);
        return Array.from({ length: 100 }, (_, i) => {
          const u = addUnit(w, p.id, kinds[i % 10], { x: p.base.x - 3 + (i % 10) * 0.7, y: p.base.y + 2 + Math.floor(i / 10) * 0.5 }, chart.terrain.slice());
          if (u.kind === 'scout') u.sketch = emptyChart();
          return u;
        });
      });
      for (const p of w.players) observe(w, p.belief!);
      const site = m.sites.find((x) => x.real)!;
      for (const p of w.players) for (const u of armies[p.id]) {
        if (u.kind === 'worker') { u.gather = { kind: 'gold', tile: idx(m.mines[p.team].x, m.mines[p.team].y) }; continue; }
        const at = p.team === 0 ? site.far : site.near;
        u.active = { seq: 1, kind: 'attack', points: [at], leg: 0, center: at, dest: at, home: false, from: p.base, onsite: false, arrivedAt: 0, targetId: 0 };
      }
      const go = (): void => { stepScenario(s); for (const p of w.players) buildView(w, p.belief!); };
      for (let i = 0; i < 100; i++) go();
      const t = performance.now();
      for (let i = 0; i < 300; i++) go();
      expect(w.units.length).toBeGreaterThan(180); // armeijat ovat yhä lähes täydet
      return (performance.now() - t) / 300;
    };
    let best = measure();
    for (let k = 0; k < 2 && best > 3; k++) best = Math.min(best, measure());
    expect(best).toBeLessThan(3);
  }, 60_000);
});

// Vakiotyö, johon askelta verrataan: hakuja, etäisyyksiä ja ruudukon lukua kuten simulaatiossa. Koneen muu kuorma hidastaa sekä askelta
// että tätä, jopa suoritinaikana mitattuna moninkertaisesti (jaettu välimuisti ja ytimet), mutta hidastunut pelikoodi vain askelta.
// Älä muuta tätä sovittamatta rajoja uudelleen: ne ovat suhteita tähän.
const things = Array.from({ length: 4000 }, (_, i) => ({ id: i, x: (i * 37) % 96, y: (i * 53) % 96, next: (i * 7919) % 4000, seen: 0 }));
const byId = new Map(things.map((t) => [t.id, t])), grid = new Uint8Array(8 * 96 * 96);
let turn = 0;
function referenceWork(): void {
  turn++;
  for (let i = 0; i < 2500; i++) {
    const a = byId.get((i * 1597 + turn * 31) % 4000)!, b = things[a.next]!, d = Math.hypot(a.x - b.x, a.y - b.y);
    const at = (turn % 8) * 9216 + a.y * 96 + b.x;
    if (d < 40 && grid[at]! < 200) { grid[at]!++; a.seen = turn; } else grid[at] = b.seen & 7;
  }
}

describe('yksi pelaaja ja muurit', () => {
  /** Yksi ajo: keskimääräinen ja kymmenenneksi pahin askel suhteessa vakiotyöhön, joka ajetaan jokaisen askeleen jälkeen. */
  function measure(faction: Faction): { average: number; peak: number } {
    const s = createScenario(practice('nopeus', faction)), w = s.world, m = generateMap('nopeus'), at = w.players[0].base;
    const raise = (kind: BuildingKind, x: number, y: number): void => finishBuilding(w, addBuilding(w, 0, kind, x, y));
    raise('main', Math.floor(at.x) - 1, Math.floor(at.y) - 1);
    let walls = 0;
    const sx = at.x < 48 ? 1 : -1, sy = at.y < 48 ? 1 : -1;
    for (const off of [-10, -11, -8]) {
      for (let k = 0; k < 80 && walls < 60; k++) for (const [dx, dy] of [[(-12 + k) * sx, off * sy], [off * sx, (-12 + k) * sy]]) {
        const q = { x: Math.floor(at.x) + dx, y: Math.floor(at.y) + dy };
        if (walls < 60 && k % 9 !== 4 && canPlaceOn(w.ground[0], 'wall', q) === 'ok') { raise('wall', q.x, q.y); walls++; }
      }
    }
    expect(walls).toBe(60);
    const chart = emptyChart();
    drawDisc(chart, w.ground[0], at.x, at.y, 30, 0);
    const kinds: UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'worker', 'worker', faction === 'brute' ? 'giant' : 'mole', 'scout', 'archer'];
    const us = Array.from({ length: 200 }, (_, i) => {
      const u = addUnit(w, 0, kinds[i % 10], { x: at.x + 2.5 + (i % 8) * 0.8, y: at.y + 2.5 + Math.floor(i / 8) * 0.3 }, chart.terrain.slice());
      if (u.kind === 'scout') u.sketch = emptyChart();
      return u;
    });
    observe(w, w.players[0].belief!);
    const order = (spec: Partial<CommandSpec>, worker: boolean): void =>
      commandUnits(w, w.players[0].belief!, { unitIds: us.filter((u) => (u.kind === 'worker') === worker).map((u) => u.id), kind: 'move', points: [], ...spec });
    const run = (): void => { stepScenario(s); buildView(w, w.players[0].belief!); };
    for (let i = 0; i < 100; i++) run();
    const times: number[] = [];
    let reference = 0;
    for (let i = 0; i < 2000; i++) {
      const t = performance.now();
      if (i === 0) {
        const ws = us.filter((u) => u.kind === 'worker');
        commandUnits(w, w.players[0].belief!, { unitIds: ws.slice(0, 5).map((u) => u.id), kind: 'gather', points: [{ x: m.mines[0].x + 0.5, y: m.mines[0].y + 0.5 }] });
        let tree = { x: at.x, y: at.y }, best = Infinity;
        for (let k = 0; k < w.ground[0].length; k++) if (w.ground[0][k] === 1) {
          const p = { x: (k % 96) + 0.5, y: Math.floor(k / 96) + 0.5 }, d = Math.hypot(p.x - at.x, p.y - at.y);
          if (d < best) { best = d; tree = p; }
        }
        commandUnits(w, w.players[0].belief!, { unitIds: ws.slice(5).map((u) => u.id), kind: 'gather', points: [tree] });
      }
      if (i === 100) {
        const nearSites = m.sites.slice().sort((a, b) => Math.hypot(a.near.x - at.x, a.near.y - at.y) - Math.hypot(b.near.x - at.x, b.near.y - at.y));
        order({ kind: 'attack', points: [nearSites[0].near], then: [{ kind: 'move', points: [nearSites[1].near] }, { kind: 'attack', points: [m.enemyBase] }] }, false);
      }
      run();
      const done = performance.now();
      times.push(done - t);
      referenceWork();
      reference += performance.now() - done;
    }
    times.sort((a, b) => b - a);
    const unit = reference / times.length, average = times.reduce((a, b) => a + b, 0) / times.length;
    if (process.env.NOPEUS_MUURIT) appendFileSync(process.env.NOPEUS_MUURIT, `${faction} ${(average / unit).toFixed(2)} ${(times[9]! / unit).toFixed(1)} askel ${average.toFixed(2)} ms\n`);
    return { average: average / unit, peak: times[9]! / unit };
  }

  it.each(['brute', 'noble'] as const)('%s: 200 joukkoa ja 60 muuria, askel ja näkymä alle 5,5 kertaa vakiotyö', (faction) => {
    // Mitattu kuormitetulla koneella: yksittäisen ajon suhde on 4,0–5,6 ja 50 % hidastetulla askeleella 5,9–8,5.
    // Paras kuudesta: hetkellinen kuorma ei ratkaise.
    let best = measure(faction);
    for (let k = 0; k < 5 && (best.average > 5.5 || best.peak > 55); k++) { const next = measure(faction); if (next.average < best.average) best = next; }
    expect(best.average).toBeLessThan(5.5);
    expect(best.peak).toBeLessThan(55);
  }, 240_000);
});

describe('reitin esikatselu', () => {
  it('on nopea', () => {
    const g = createGame('nopeus');
    for (let i = 0; i < 100; i++) g.step();
    const units = g.view().own.filter((o) => o.live).map((o) => o.id);
    const t = performance.now();
    for (let i = 0; i < 500; i++) g.planRoute(units, [{ x: 3 + (i * 7) % 90, y: 3 + (i * 13) % 90 }]);
    expect((performance.now() - t) / 500).toBeLessThan(2); // tavallisesti alle 0,5 ms, vara hitaalle koneelle
  });
});

describe('Saaristo ja laivastot', () => {
  it('massiivinen saaristo, kummallakin 40 laivaa ja 80 maajoukkoa matkalla vastustajan saarelle: askel ja näkymät keskimäärin alle 6 ms', () => {
    const measure = (): number => {
      const s = createScenario({ seed: 'merinopeus', mapKind: 'archipelago', mapSize: MAP_SIZES.massive, players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
      const w = s.world, N = w.mapSize;
      const harbours = w.players.map((p) => w.islands.find((i) => i.kind === 'start' && sameIsland(w.regions, i.at, p.base))!.harbour);
      const armies = w.players.map((p) => {
        const chart = emptyChart(N);
        drawDisc(chart, w.ground[p.team], p.base.x, p.base.y, 2 * N, 0);
        const h = harbours[p.id];
        const water = slotsAround(w.ground[p.team], { x: h.x + 1.5, y: h.y + 1.5 }, 40, undefined, false, 'sail');
        const land = slotsAround(w.ground[p.team], p.base, 80);
        return [
          ...water.map((at) => addUnit(w, p.id, 'transportShip', at, chart.terrain.slice())),
          ...land.map((at, i) => addUnit(w, p.id, (['swordsman', 'archer', 'spearman', 'worker'] as const)[i % 4], at, chart.terrain.slice())),
        ];
      });
      for (const p of w.players) observe(w, p.belief!);
      for (const p of w.players) for (const u of armies[p.id]) {
        const foe = w.players[1 - p.id], h = harbours[foe.id];
        const at = u.kind === 'transportShip' ? { x: h.x + 1.5, y: h.y + 1.5 } : { x: foe.base.x, y: foe.base.y };
        u.stance = 'dontAttack';
        u.active = { seq: 1, kind: 'move', points: [at], leg: 0, center: at, dest: at, home: false, from: p.base, onsite: false, arrivedAt: 0, targetId: 0 };
      }
      const go = (): void => { stepScenario(s); for (const p of w.players) buildView(w, p.belief!); };
      for (let i = 0; i < 60; i++) go();
      const t = performance.now();
      for (let i = 0; i < 200; i++) go();
      expect(w.units.filter((u) => u.kind === 'transportShip').length).toBe(80);
      expect(w.units.filter((u) => u.kind !== 'transportShip' && u.kind !== 'commander').every((u) => sameIsland(w.regions, u, w.players[u.owner].base))).toBe(true);
      expect(w.units.filter((u) => u.kind === 'transportShip' && (u.x !== u.px || u.y !== u.py)).length).toBeGreaterThan(60); // laivastot ovat liikkeellä
      return (performance.now() - t) / 200;
    };
    let best = measure();
    for (let k = 0; k < 2 && best > 6; k++) best = Math.min(best, measure());
    expect(best).toBeLessThan(6);
  }, 120_000);
  it('massiivinen saaristo talvella, kummallakin 40 laivan sekalaivasto ja 80 maajoukkoa, laivastot taistelevat: askel ja näkymät keskimäärin alle 8 ms', () => {
    const measure = (): number => {
      const s = createScenario({ seed: 'merisota', mapKind: 'archipelago', mapSize: MAP_SIZES.massive, startSeason: 'winter', players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
      const w = s.world, N = w.mapSize;
      const harbours = w.players.map((p) => w.islands.find((i) => i.kind === 'start' && sameIsland(w.regions, i.at, p.base))!.harbour);
      const fleets: UnitKind[][] = [
        ['fighterShip', 'fighterShip', 'antiAirShip', 'battleship', 'fireShip', 'transportShip', 'fighterShip', 'antiAirShip'],
        ['fighterShip', 'fighterShip', 'antiAirShip', 'battleship', 'submarine', 'transportShip', 'fighterShip', 'antiAirShip'],
      ];
      const h0 = harbours[0], sea = slotsAround(w.ground[0], { x: h0.x + 1.5, y: h0.y + 1.5 }, 80, undefined, false, 'sail');
      const armies = w.players.map((p) => {
        const chart = emptyChart(N);
        drawDisc(chart, w.ground[p.team], p.base.x, p.base.y, 2 * N, 0);
        // Laivastot aloittavat vierekkäin pelaajan 0 sataman edessä, joten ne taistelevat heti.
        const water = sea.slice(p.id * 40, p.id * 40 + 40);
        const land = slotsAround(w.ground[p.team], p.base, 80);
        return [
          ...water.map((at, i) => addUnit(w, p.id, i === 0 ? 'flagship' : fleets[p.id][i % 8], at, chart.terrain.slice())),
          ...land.map((at, i) => addUnit(w, p.id, (['swordsman', 'archer', 'spearman', 'worker'] as const)[i % 4], at, chart.terrain.slice())),
        ];
      });
      for (const p of w.players) observe(w, p.belief!);
      // Laivastot purjehtivat toistensa satamiin ja taistelevat matkalla; maajoukot pysyvät saarillaan.
      for (const p of w.players) for (const u of armies[p.id]) {
        const foe = w.players[1 - p.id], h = harbours[foe.id];
        const ship = isShip(u.kind);
        const at = ship ? { x: h.x + 1.5, y: h.y + 1.5 } : { x: foe.base.x, y: foe.base.y };
        u.stance = ship ? 'fireAtWill' : 'dontAttack';
        u.active = { seq: 1, kind: ship ? 'attack' : 'move', points: [at], leg: 0, center: at, dest: at, home: false, from: p.base, onsite: false, arrivedAt: 0, targetId: 0 };
      }
      const go = (): void => { stepScenario(s); for (const p of w.players) buildView(w, p.belief!); };
      for (let i = 0; i < 60; i++) go();
      const t = performance.now();
      for (let i = 0; i < 200; i++) go();
      expect(w.climate.iceActive).toBe(true);
      const afloat = w.units.filter((u) => isShip(u.kind)).length;
      expect(afloat).toBeLessThan(80); // taistelu on käynnissä
      expect(afloat).toBeGreaterThan(20);
      return (performance.now() - t) / 200;
    };
    let best = measure();
    for (let k = 0; k < 2 && best > 8; k++) best = Math.min(best, measure());
    expect(best).toBeLessThan(8);
  }, 180_000);
  it('80 laivaa ja kuljetuksissa 200 matkustajaa: askel ja näkymä keskimäärin alle 5 ms, valokenttä ja paneelin kuormat alle 1,5 ms', () => {
    // Kuva hidastui isolla laivastolla, koska matkustajien valot ja kuormat laskettiin kuvassa moneen kertaan.
    const measure = (): { step: number; draw: number } => {
      const s = createScenario({ seed: 'laivasto', mapKind: 'archipelago', mapSize: MAP_SIZES.large, players: [{ faction: 'noble', team: 0, control: 'seat' }, { faction: 'brute', team: 1, control: 'seat' }] });
      const w = s.world, N = w.mapSize, me = w.players[0], b = me.belief!;
      const [from, to] = w.players.map((p) => { const h = w.islands.find((i) => i.kind === 'start' && sameIsland(w.regions, i.at, p.base))!.harbour; return { x: h.x + 1.5, y: h.y + 1.5 }; });
      const chart = emptyChart(N);
      drawDisc(chart, w.ground[0], me.base.x, me.base.y, 2 * N, 0);
      const kinds: UnitKind[] = ['fighterShip', 'antiAirShip', 'battleship', 'transportShip', 'fighterShip', 'transportShip'];
      const ships = slotsAround(w.ground[0], from!, 80, undefined, false, 'sail').map((at, i) => addUnit(w, 0, i === 0 ? 'flagship' : kinds[i % 6]!, at, chart.terrain.slice()));
      for (const ship of ships) if (ship.kind === 'transportShip') for (let k = 0; k < 8; k++) {
        const u = addUnit(w, 0, k % 2 ? 'archer' : 'swordsman', { x: ship.x, y: ship.y }, chart.terrain.slice());
        u.aboard = ship.id; ship.cargo!.push(u.id);
      }
      observe(w, b);
      for (const u of ships) u.active = { seq: 1, kind: 'move', points: [to!], leg: 0, center: to!, dest: to!, home: false, from: me.base, onsite: false, arrivedAt: 0, targetId: 0 };
      const light = new LightField(N), out = { step: 0, draw: 0 };
      for (let i = -40; i < 200; i++) {
        if (i === 0) out.step = out.draw = 0;
        const t0 = performance.now();
        stepScenario(s);
        const v = buildView(w, b), t1 = performance.now();
        light.update(v.lights, 0.5, false);
        const loads = loadsOf(v.own.filter((u) => u.kind === 'transportShip'), v.own);
        out.step += t1 - t0; out.draw += performance.now() - t1;
        if (i === 0) { expect(loads.reduce((n, l) => n + l.used, 0)).toBeGreaterThanOrEqual(200); expect(v.lights.length).toBeGreaterThan(80); }
      }
      expect(ships.filter((u) => u.x !== u.px || u.y !== u.py).length).toBeGreaterThan(40); // laivasto on liikkeellä
      return { step: out.step / 200, draw: out.draw / 200 };
    };
    const best = measure();
    for (let k = 0; k < 2 && (best.step > 5 || best.draw > 1.5); k++) { const next = measure(); best.step = Math.min(best.step, next.step); best.draw = Math.min(best.draw, next.draw); }
    if (process.env.NOPEUS_OUT) writeFileSync(process.env.NOPEUS_OUT, JSON.stringify(best));
    expect(best.step).toBeLessThan(5);
    expect(best.draw).toBeLessThan(1.5);
  }, 60_000);
});
