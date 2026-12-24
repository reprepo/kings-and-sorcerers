// Merille (SAARISTO_JA_ILMASOTA.md, vaihe 2): telakka, kuljetuslaiva, purjehdus ja soutu, merikerros ja käskyt merellä.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { ViewDecoder, ViewEncoder } from '../src/net/codec';
import { PROTOCOL_VERSION, parseClientMessage, type ClientMessage } from '../src/net/protocol';
import { addGhost, canPlace, commandUnits, syncHoldings } from '../src/sim/belief';
import { addBuilding, finishBuilding, missingFor, setRally, train } from '../src/sim/buildings';
import type { IslandSpec } from '../src/sim/archipelago';
import { BUILDINGS, FACTIONS, ROW_SPEED, TRAINING, TRANSPORT_SLOTS, buildingAllowed, canBoard, isMachine, isShip, trainInfo } from '../src/sim/data';
import type { Forgery } from '../src/sim/deceit';
import { findPath, searchCost, slotsAround } from '../src/sim/path';
import { isSea, sameIsland } from '../src/sim/regions';
import { checkYard } from '../src/sim/yard';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { capturable, freeSlots } from '../src/sim/transport';
import { MAP_SIZES, T, TPS, idx, type ProductKind, type UnitKind, type Vec } from '../src/sim/types';
import { STATS, layerOf, wayOf } from '../src/sim/units';
import { addUnit, type Building, type Unit } from '../src/sim/world';
import { DUEL, arena, gap, type Arena } from './arena';

beforeAll(() => setLang('en'));
afterAll(() => setLang(DEFAULT_LANG));

/** Salmi x = 45..56 erottaa saaret A (x < 45) ja B (x > 56). Saaren B keskellä on järvi, joka on oma merialueensa. */
const STRAIT = { x0: 45, x1: 56 };
const LAKE = { x0: 70, x1: 80, y0: 56, y1: 66 };
function sea(t: Uint8Array): void {
  for (let y = 0; y < 96; y++) for (let x = STRAIT.x0; x <= STRAIT.x1; x++) t[idx(x, y)] = T.WATER;
  for (let y = LAKE.y0; y <= LAKE.y1; y++) for (let x = LAKE.x0; x <= LAKE.x1; x++) t[idx(x, y)] = T.WATER;
}
const isles = (opts: Parameters<typeof arena>[3] = {}, chart: 'true' | 'blank' = 'true', lie?: (c: Uint8Array) => void): Arena =>
  arena(chart, sea, lie, { mapKind: 'archipelago', seasons: false, dayNight: false, ...opts });
const rich = (a: Arena): void => { a.me.gold = 20000; a.me.wood = 20000; };
const buy = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
const dummy = (a: Arena, kind: UnitKind, x: number, y: number): Unit => { const u = a.put(1, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; u.hp = 1e6; return u; };
const kingAt = (a: Arena, x: number, y: number, id: 0 | 1 = 0): void => {
  const k = a.w.players[id].king;
  Object.assign(k, { x, y, px: x, py: y }); k.post = { x, y }; k.stance = 'dontAttack';
  a.run(1);
};
const board = (a: Arena, us: Unit[], carrier: Unit): void =>
  a.command({ unitIds: us.map((u) => u.id), kind: 'board', targetId: carrier.id, points: [{ x: carrier.x, y: carrier.y }] });
const unload = (a: Arena, carrier: Unit, x: number, y: number): void => a.command({ unitIds: [carrier.id], kind: 'unload', points: [{ x, y }] });
const tileAt = (a: Arena, u: { x: number; y: number }): number => a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))];
const onIsland = (u: { x: number; y: number }): 'A' | 'B' | 'sea' => (u.x < STRAIT.x0 ? 'A' : u.x >= STRAIT.x1 + 1 ? 'B' : 'sea');
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };

describe('telakka', () => {
  it('3×3, 200 kultaa ja 250 puuta, 55 s, 900 hp, vaatii fortressin ja on vain Saaristossa', () => {
    expect(BUILDINGS.shipyard).toMatchObject({ size: 3, cost: { gold: 200, wood: 250 }, seconds: 55, hp: 900, requires: ['fortress'], makes: ['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine', 'minelayer', 'scoutShip'] });
    expect(buildingAllowed('shipyard', 'archipelago')).toBe(true);
    expect(buildingAllowed('shipyard', 'classic')).toBe(false);
    expect(buildingAllowed('barracks', 'classic')).toBe(true);
    const a = isles();
    expect(missingFor(a.w, 0, 'shipyard')).toBe('fortress');
    a.raise('fortress', 26, 14);
    expect(missingFor(a.w, 0, 'shipyard')).toBeNull();
  });

  it('rakennetaan rantaan niin, että yksi sivu on kokonaan merta vasten; Manner hylkää telakan', () => {
    const a = isles();
    expect(canPlace(a.b, 'shipyard', { x: 42, y: 30 })).toBe('ok');   // itäsivu x = 45 on merta
    expect(canPlace(a.b, 'shipyard', { x: 57, y: 30 })).toBe('ok');   // länsisivu x = 56 on merta
    expect(canPlace(a.b, 'shipyard', { x: 40, y: 30 })).toBe('blocked'); // ei rannassa
    expect(canPlace(a.b, 'shipyard', { x: 43, y: 30 })).toBe('ok');   // osa vedessä: telakka saa ulottua veteen
    expect(canPlace(a.b, 'shipyard', { x: 44, y: 30 })).toBe('ok');   // vain yksi sarake maalla
    expect(canPlace(a.b, 'shipyard', { x: 45, y: 30 })).toBe('blocked'); // kokonaan vedessä
    expect(canPlace(a.b, 'shipyard', { x: 72, y: 53 })).toBe('ok');   // järven rantaan (oma merialueensa)
    const blank = isles({}, 'blank');
    expect(canPlace(blank.b, 'shipyard', { x: 42, y: 30 })).toBe('unknown');
    const classic = arena('true', sea, undefined, { seasons: false });
    expect(classic.w.mapKind).toBe('classic');
    expect(canPlace(classic.b, 'shipyard', { x: 42, y: 30 })).toBe('blocked');
    expect(canPlace(classic.b, 'barracks', { x: 30, y: 30 })).toBe('ok');
  });

  it('työläinen rakentaa telakan, laiva lähtee merenpuoleiselta sivulta ja kulkee kokoontumispisteeseen', () => {
    const a = isles();
    rich(a);
    kingAt(a, 38.5, 36.5);
    a.raise('fortress', 26, 14);
    a.raise('farm', 30, 24);
    const wk = a.put(0, 'worker', 40.5, 36.5);
    a.command({ unitIds: [wk.id], kind: 'build', building: 'shipyard', points: [{ x: 42, y: 30 }] });
    const yard = (): Building | undefined => a.w.buildings.find((b) => b.kind === 'shipyard');
    a.until(() => yard()?.done === true, 120 * TPS);
    const y = yard()!;
    expect(y.dock).toBe('e');
    expect(a.view().buildings.find((b) => b.id === y.id)!.dock).toBe('e');
    expect(setRally(a.w, 0, y.id, { kind: 'move', at: { x: 52.5, y: 20.5 } })).toBe(true);
    expect(buy(a, y, 'transportShip')).toBe('ok');
    a.until(() => a.w.units.some((u) => u.kind === 'transportShip'), 30 * TPS);
    const ship = a.w.units.find((u) => u.kind === 'transportShip')!;
    expect(ship.x).toBeGreaterThan(45);
    expect(isSea(tileAt(a, ship))).toBe(true);
    expect(Math.abs(ship.y - 31.5)).toBeLessThan(3);
    a.until(() => gap(ship, { x: 52.5, y: 20.5 }) < 1.5, 20 * TPS);
    expect(isSea(tileAt(a, ship))).toBe(true);
  });
});

/** Salmen lisäksi lahti x = 43..44, y >= 31: telakka (44, 30) on maalla vain yhdellä ruudulla (44, 30). Salmessa luoto (50, 50). */
function bay(t: Uint8Array): void {
  sea(t);
  for (let y = 31; y < 60; y++) for (let x = 43; x <= 44; x++) t[idx(x, y)] = T.WATER;
  t[idx(50, 50)] = T.GRASS;
}
const bayIsles = (opts: Parameters<typeof arena>[3] = {}): Arena => arena('true', bay, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false, ...opts });
const yardTiles = (x: number, y: number): number[] => [0, 1, 2].flatMap((dy) => [0, 1, 2].map((dx) => idx(x + dx, y + dy)));

describe('telakka veteen', () => {
  it('yksi maaruutu riittää; ilman maata, merenpuoleista sivua tai maalta pääsyä ei käy', () => {
    const a = bayIsles(), map = a.w.ground[0], known = (i: number): number => map[i]!;
    expect(canPlace(a.b, 'shipyard', { x: 44, y: 30 })).toBe('ok');
    expect(checkYard(known, 96, 44, 30)).toMatchObject({ result: 'ok', dock: 'e' });
    expect(yardTiles(44, 30).filter((t) => map[t] === T.GRASS)).toEqual([idx(44, 30)]);
    expect(canPlace(a.b, 'shipyard', { x: 43, y: 32 })).toBe('blocked');            // ei yhtään maaruutua
    expect(checkYard(known, 96, 43, 32).why).toBe('noLand');
    expect(canPlace(a.b, 'shipyard', { x: 40, y: 20 })).toBe('blocked');            // ei merta
    expect(checkYard(known, 96, 40, 20).why).toBe('noSea');
    expect(canPlace(a.b, 'shipyard', { x: 50, y: 50 })).toBe('blocked');            // luodolle rakentaja ei pääse maalta
    expect(checkYard(known, 96, 50, 50).why).toBe('noShore');
    // Vesiruudut bitteinä: telakan (44, 30) ruuduista vain vasen yläkulma on maata.
    expect(checkYard(known, 96, 44, 30).wet).toBe(0b111111110);
  });

  it('työläinen rakentaa telakan maalta, vesiruudut estävät laivat ja maajoukot, ja purettaessa vesi palaa', () => {
    const a = bayIsles();
    rich(a);
    kingAt(a, 38.5, 26.5);
    a.raise('fortress', 26, 14);
    a.raise('farm', 30, 24);
    const parked = a.put(0, 'transportShip', 45.5, 31.5); // telakan alla odottava laiva siirtyy pois
    const wk = a.put(0, 'worker', 40.5, 28.5);
    a.command({ unitIds: [wk.id], kind: 'build', building: 'shipyard', points: [{ x: 44, y: 30 }] });
    const yard = (): Building | undefined => a.w.buildings.find((b) => b.kind === 'shipyard');
    a.until(() => yard()?.done === true, 120 * TPS);
    const y = yard()!;
    expect(y.dock).toBe('e');
    expect(y.wet).toBe(0b111111110);
    expect(a.view().buildings.find((b) => b.id === y.id)!.wet).toBe(y.wet);
    expect(a.w.units.find((u) => u.id === wk.id)!.x).toBeLessThan(44.2);   // rakentaja seisoi maalla
    expect(isSea(tileAt(a, parked))).toBe(true);
    expect(parked.x >= 44 && parked.x < 47 && parked.y >= 30 && parked.y < 33).toBe(false);
    for (const t of yardTiles(44, 30)) expect(a.w.ground[0][t]).toBe(T.BUILDING);
    // Laiva ei purjehdi telakan läpi eikä maajoukko kävele sen yli.
    const sail = findPath(a.w.ground[0], { x: 44.5, y: 35.5 }, { x: 45.5, y: 31.5 }, 'sail');
    expect(sail.includes(idx(45, 31))).toBe(false);
    expect(findPath(a.w.ground[0], { x: 42.5, y: 30.5 }, { x: 45.5, y: 30.5 }).includes(idx(45, 30))).toBe(false);
    // Laiva syntyy merelle ja pääsee salmeen.
    expect(setRally(a.w, 0, y.id, { kind: 'move', at: { x: 52.5, y: 20.5 } })).toBe(true);
    expect(buy(a, y, 'transportShip')).toBe('ok');
    a.until(() => a.w.units.filter((u) => u.kind === 'transportShip').length === 2, 30 * TPS);
    const ship = a.w.units.filter((u) => u.kind === 'transportShip').find((u) => u.id !== parked.id)!;
    expect(isSea(tileAt(a, ship))).toBe(true);
    expect(ship.x).toBeGreaterThan(47);
    a.until(() => gap(ship, { x: 52.5, y: 20.5 }) < 1.5, 20 * TPS);
    expect(isSea(tileAt(a, ship))).toBe(true);
    // Tuhottu telakka: vesiruudut palaavat vedeksi ja maaruutu ruohoksi.
    y.hp = 0;
    a.run(2);
    expect(a.w.buildings.some((b) => b.id === y.id)).toBe(false);
    expect(a.w.ground[0][idx(44, 30)]).toBe(T.GRASS);
    for (const t of yardTiles(44, 30).slice(1)) expect(a.w.ground[0][t]).toBe(T.WATER);
  });
});

describe('kuljetuslaiva', () => {
  it('arvot suunnitelman mukaan, faction-kertoimet ja kone: ei parane itsestään', () => {
    expect(TRAINING.transportShip).toMatchObject({ cost: { gold: 120, wood: 140 }, food: 2, seconds: 25 });
    expect(STATS.transportShip).toMatchObject({ hp: 100, armor: 0, speed: 1.8 / TPS, weapon: null });
    expect(TRANSPORT_SLOTS.transportShip).toBe(10);
    expect(isShip('transportShip') && isMachine('transportShip')).toBe(true);
    expect(canBoard('transportShip')).toBe(false);
    const brute = trainInfo('transportShip', 'brute');
    expect(brute.cost.gold).toBe(Math.round(120 * FACTIONS.brute.cost / 5) * 5);
    expect(FACTIONS.brute.cost).toBeGreaterThan(FACTIONS.noble.cost);
    const noble = trainInfo('transportShip', 'noble');
    expect(noble.seconds).toBeLessThan(25);
    const a = isles();
    const s = a.put(0, 'transportShip', 50.5, 20.5);
    s.hp = 100;
    a.run(30 * TPS);
    expect(s.hp).toBe(100);
    expect(layerOf(s)).toBe('sea');
    expect(wayOf(s)).toBe('sail');
  });

  it('lastaa ja purkaa vain rannassa: keskellä merta ei pureta, ja toisen saaren rantaan lasketut ovat maalla', () => {
    const a = isles();
    kingAt(a, 42.5, 31.5);
    const ship = a.put(0, 'transportShip', 46.5, 31.5);
    const us = [a.put(0, 'worker', 40.5, 29.5), a.put(0, 'swordsman', 40.5, 33.5), a.put(0, 'archer', 39.5, 31.5), a.put(0, 'giant', 38.5, 34.5)];
    board(a, us, ship);
    a.until(() => us.every((u) => u.aboard === ship.id), 20 * TPS);
    expect(freeSlots(a.w, ship)).toBe(10 - 5);
    expect(a.own(ship)!.cargo).toHaveLength(4);
    expect(capturable(ship)).toBe(false);

    // Keskellä salmea ei voi purkaa: kaikki jäävät kyytiin, ja pelaaja saa tiedon.
    unload(a, ship, 50.5, 31.5);
    a.until(() => ship.current === null && ship.active === null && gap(ship, { x: 50.5, y: 31.5 }) < 1.5, 15 * TPS);
    a.run(5);
    expect(ship.cargo).toHaveLength(4);
    expect(a.b.log.some((l) => l.msg?.k === 'noShore')).toBe(true);

    // Saaren B rannassa purku onnistuu.
    unload(a, ship, 60.5, 31.5);
    a.until(() => ship.cargo.length === 0, 20 * TPS);
    for (const u of us) {
      expect(u.aboard).toBe(0);
      expect(onIsland(u)).toBe('B');
      expect(tileAt(a, u)).not.toBe(T.WATER);
    }
  });

  it('kaukana rannasta lastaus ei onnistu: nousijat jäävät rantaan', () => {
    const a = isles();
    kingAt(a, 42.5, 31.5);
    const ship = a.put(0, 'transportShip', 51.5, 31.5);
    const sw = a.put(0, 'swordsman', 40.5, 31.5);
    board(a, [sw], ship);
    a.run(10 * TPS);
    expect(sw.aboard).toBe(0);
    expect(onIsland(sw)).toBe('A');
  });

  it('uppoava laiva vie kyydissä olevat mukanaan; jos kyydissä on kuningas, ottelu hävitään', () => {
    const a = isles();
    kingAt(a, 42.5, 31.5);
    const ship = a.put(0, 'transportShip', 46.5, 31.5);
    const sw = a.put(0, 'swordsman', 41.5, 33.5);
    board(a, [sw], ship);
    a.until(() => sw.aboard === ship.id, 10 * TPS);
    kill(ship);
    a.run(2);
    expect(sw.dead).toBe(true);
    expect(a.result).toBeNull();

    const b = isles();
    kingAt(b, 42.5, 31.5);
    const s2 = b.put(0, 'transportShip', 46.5, 31.5);
    board(b, [b.me.king], s2);
    b.until(() => b.me.king.aboard === s2.id, 10 * TPS);
    // Kyydissä oleva kuningas tuo käskyalueen laivan ympärille.
    s2.x = s2.px = 50.5;
    b.run(2);
    const far = b.put(0, 'swordsman', 58.5, 31.5);
    b.command({ unitIds: [far.id], points: [{ x: 60.5, y: 36.5 }] });
    expect(b.own(far)).toMatchObject({ live: true, awaiting: false });
    kill(s2);
    b.run(2);
    expect(b.me.king.dead).toBe(true);
    expect(b.result).toBe('lost');
  });
});

describe('purjehdus ja soutu', () => {
  it('laiva kulkee vain vedessä ja jäässä; mahdoton matka toiselle saarelle tai merelle hylätään heti', () => {
    const a = isles();
    const g = a.w.ground[0], r = a.w.regions;
    const ship = findPath(g, { x: 46.5, y: 5.5 }, { x: 55.5, y: 90.5 }, 'sail', null, 1, r);
    expect(ship.at(-1)).toBe(idx(55, 90));
    expect(ship.every((t) => isSea(g[t]))).toBe(true);

    // Maajoukko toiselle saarelle: haku ei käy koko saarta läpi.
    const land = findPath(g, { x: 20.5, y: 20.5 }, { x: 80.5, y: 20.5 }, 'walk', null, 1, r);
    expect(searchCost()).toBeLessThan(200);
    expect((land.at(-1)! % 96)).toBeLessThan(STRAIT.x0);
    findPath(g, { x: 20.5, y: 20.5 }, { x: 80.5, y: 20.5 }, 'walk');
    expect(searchCost()).toBeGreaterThan(2000); // ilman saaria koko saari käydään läpi

    // Laiva salmesta järveen.
    const lake = findPath(g, { x: 50.5, y: 60.5 }, { x: 75.5, y: 61.5 }, 'sail', null, 1, r);
    expect(searchCost()).toBeLessThan(100);
    expect(lake.every((t) => (t % 96) <= STRAIT.x1)).toBe(true);

    // Soutaja kulkee maalla ja vedessä.
    const row = findPath(g, { x: 20.5, y: 20.5 }, { x: 80.5, y: 20.5 }, 'row');
    expect(row.at(-1)).toBe(idx(80, 20));
    expect(row.some((t) => g[t] === T.WATER)).toBe(true);
  });

  it('maakäsky toiselle saarelle pysähtyy omaan rantaan, laivakäsky järveen pysähtyy salmeen', () => {
    const a = isles();
    kingAt(a, 40.5, 31.5);
    const sw = a.put(0, 'swordsman', 38.5, 31.5);
    const ship = a.put(0, 'transportShip', 48.5, 31.5);
    a.command({ unitIds: [sw.id], points: [{ x: 70.5, y: 31.5 }] });
    a.command({ unitIds: [ship.id], points: [{ x: 75.5, y: 61.5 }] });
    a.run(15 * TPS);
    expect(onIsland(sw)).toBe('A');
    expect(onIsland(ship)).toBe('sea');
  });

  it('Saariston lähetti ja scout soutavat salmen yli, muut eivät; soutava on merellä ja helppo upottaa', () => {
    expect(ROW_SPEED).toBe(1.8);
    const a = isles({ seats: DUEL });
    kingAt(a, 40.5, 70.5);
    kingAt(a, 40.5, 62.5, 1);
    const m = a.put(0, 'messenger', 44.5, 70.5), sc = a.put(0, 'scout', 44.5, 72.5), wk = a.put(0, 'worker', 44.5, 74.5);
    expect([m.oars, sc.oars, wk.oars, a.me.king.oars]).toEqual([true, true, false, false]);
    expect(wayOf(m)).toBe('row');
    const classic = arena('true', sea, undefined, { seasons: false });
    expect(classic.put(0, 'messenger', 20.5, 20.5).oars).toBe(false);

    // Soutava lähetti on vedessä hitaampi ja kerroksessa 'sea'.
    m.x = m.px = 48.5; m.y = m.py = 70.5;
    a.run(1);
    expect(m.rowing).toBe(true);
    expect(layerOf(m)).toBe('sea');
    expect(a.own(m)!.rowing).toBe(true);
    const archer = dummy(a, 'archer', 44.5, 66.5), sword = dummy(a, 'swordsman', 47.5, 69.5);
    archer.rooted = true; sword.rooted = true; archer.stance = 'fireAtWill'; sword.stance = 'fireAtWill';
    expect(a.view(1).enemies.find((e) => e.id === m.id)?.rowing).toBe(true);
    a.until(() => m.dead, 20 * TPS);
    expect(sword.hp).toBe(1e6);
  });

  it('lähetti vie käskyn salmen yli toisen saaren joukolle ja palaa, ja tieto ei myöhästy soudun takia', () => {
    const a = isles();
    const m = a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y);
    const sw = a.put(0, 'swordsman', 64.5, 20.5);
    a.command({ unitIds: [sw.id], points: [{ x: 70.5, y: 26.5 }], stance: 'dontAttack' });
    expect(m.courier).not.toBeNull();
    let rowed = false;
    a.until(() => { rowed ||= m.rowing; return gap(sw, { x: 70.5, y: 26.5 }) < 1.5; }, 90 * TPS);
    expect(rowed).toBe(true);
    a.until(() => m.courier === null, 90 * TPS);
    expect(gap(m, a.me.king)).toBeLessThan(3);
    expect(a.own(sw)).toMatchObject({ missing: false, stance: 'dontAttack' });
    expect(a.texts().some((t) => /late|myöh/i.test(t))).toBe(false);
  });

  it('lähetti soutaa käskyn merellä olevalle laivalle', () => {
    const a = isles();
    const m = a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y);
    const ship = a.put(0, 'transportShip', 50.5, 60.5);
    a.command({ unitIds: [ship.id], points: [{ x: 50.5, y: 80.5 }] });
    expect(m.courier).not.toBeNull();
    a.until(() => ship.active !== null || gap(ship, { x: 50.5, y: 80.5 }) < 2, 90 * TPS);
    a.until(() => gap(ship, { x: 50.5, y: 80.5 }) < 2, 30 * TPS);
    a.until(() => m.courier === null, 90 * TPS);
    expect(m.dead).toBe(false);
  });

  it('scout soutaa toiselle saarelle tutkimaan ja palaa takaisin', () => {
    const a = isles({}, 'blank');
    const sc = a.put(0, 'scout', a.me.king.x + 1, a.me.king.y);
    a.command({ unitIds: [sc.id], points: [{ x: 70.5, y: 20.5 }], returnHome: true });
    let crossed = false, rowed = false;
    a.until(() => { rowed ||= sc.rowing; crossed ||= onIsland(sc) === 'B'; return crossed && a.b.chart.terrain[idx(70, 20)] === T.GRASS; }, 120 * TPS);
    expect(rowed).toBe(true);
    expect(onIsland(sc)).toBe('A');
  });
});

describe('merikerros', () => {
  // Lähitaistelijat lyövät rannassa olevaa laivaa 23.12.2026 alkaen (tests/wading.test.ts).
  it('laivaan osuvat jousimies, katapultti, sorcerer, pommittaja, rannassa lähitaistelijat ja tornit, mutta eivät hävittäjä eikä rocket tower', () => {
    const shooters: [UnitKind, boolean][] = [['archer', true], ['catapult', true], ['sorcerer', true], ['bomber', true], ['swordsman', true], ['spearman', true], ['cavalry', true], ['fighter', false]];
    for (const [kind, hits] of shooters) {
      const a = isles();
      kingAt(a, 38.5, 31.5);
      const ship = dummy(a, 'transportShip', 46.5, 31.5);
      const u = a.put(0, kind, kind === 'catapult' ? 40.5 : 43.5, 31.5);
      u.stance = 'fireAtWill';
      a.run(8 * TPS);
      expect(ship.hp < 1e6, kind).toBe(hits);
    }
    for (const [kind, hits] of [['archerTower', true], ['cannonTower', true], ['rocketTower', false]] as const) {
      const a = isles();
      a.raise(kind, 43, 31);
      const ship = dummy(a, 'transportShip', 47.5, 31.5);
      a.run(6 * TPS);
      expect(ship.hp < 1e6, kind).toBe(hits);
    }
  });

  it('työläinen korjaa laivan rannasta', () => {
    const a = isles();
    rich(a);
    kingAt(a, 40.5, 31.5);
    const ship = a.put(0, 'transportShip', 46.2, 31.5);
    ship.hp = 200;
    const wk = a.put(0, 'worker', 40.5, 33.5);
    a.command({ unitIds: [wk.id], kind: 'repair', targetId: ship.id, points: [{ x: ship.x, y: ship.y }] });
    a.until(() => ship.hp >= STATS.transportShip.hp - 0.5, 60 * TPS);
    expect(onIsland(wk)).toBe('A');
  });
});

describe('kartta ja talvi', () => {
  it('väärennetty salmi johtaa laivan harhaan: se purjehtii väärän salmen suulle ja pysähtyy', () => {
    // Pelaajan kartalla saaren B läpi kulkee salmi riveillä 80..82 itäreunaan, jossa on toinen meri.
    const east = (t: Uint8Array): void => { sea(t); for (let y = 0; y < 96; y++) for (let x = 88; x < 96; x++) t[idx(x, y)] = T.WATER; };
    const forged: number[] = [];
    for (let y = 80; y <= 82; y++) for (let x = 57; x < 88; x++) forged.push(idx(x, y));
    const a = arena('true', east, (c) => { for (const t of forged) c[t] = T.WATER; }, { mapKind: 'archipelago', seasons: false, dayNight: false });
    // Piirros on väärennetty (deceit.ts kirjaa väärennöksen); kartta saa johtaa harhaan.
    a.w.forgeries.push({ tick: 0, by: 1, owner: 0, kind: 'scout', thing: a.b.chart, delivered: true, tiles: new Map(forged.map((t) => [t, { was: T.GRASS, now: T.WATER }])), marks: new Map(), goneMarks: [], houses: new Map(), goneHouses: [], mines: new Map(), goneMines: [] } as Forgery);
    kingAt(a, 42.5, 31.5);
    const ship = a.put(0, 'transportShip', 48.5, 31.5);
    a.command({ unitIds: [ship.id], points: [{ x: 91.5, y: 20.5 }] });
    let deepest = 0, maxX = 0;
    a.run(60 * TPS, () => { deepest = Math.max(deepest, ship.y); maxX = Math.max(maxX, ship.x); });
    expect(deepest).toBeGreaterThan(76); // kartan salmen suulle
    expect(maxX).toBeLessThan(STRAIT.x1 + 1); // ei koskaan maalle
    expect(a.own(ship)!.state).not.toBe('moving'); // pysähtyi ja palasi käskypaikalle
    expect(gap(ship, { x: 48.5, y: 31.5 })).toBeLessThan(6);
  });

  it('talvella laiva kulkee jääreunuksessa puolella nopeudella, soutaja kävelee jäällä, eikä kumpikaan huku sulaessa', () => {
    const a = isles({ seasons: true });
    const jump = (tick: number): void => { a.w.tick = tick - 1; a.run(1); };
    const season = a.w.climate.seasonTicks;
    jump(season * 2);
    expect(a.w.ground[0][idx(46, 31)]).toBe(T.ICE);
    expect(a.w.ground[0][idx(50, 31)]).toBe(T.WATER);
    kingAt(a, 42.5, 31.5);
    const ship = a.put(0, 'transportShip', 46.5, 31.5);
    const m = a.put(0, 'messenger', 46.5, 40.5);
    a.run(1);
    expect(m.rowing).toBe(false);
    a.command({ unitIds: [ship.id], points: [{ x: 46.5, y: 21.5 }] });
    const y0 = ship.y;
    a.run(2 * TPS);
    const iced = y0 - ship.y;
    expect(iced).toBeLessThan(STATS.transportShip.speed * TPS * 2 * 0.6);
    expect(iced).toBeGreaterThan(STATS.transportShip.speed * TPS * 2 * 0.4);
    jump(season * 3 + 1);
    a.run(a.w.climate.thawLeft + 2);
    expect(a.w.ground[0][idx(46, 31)]).toBe(T.WATER);
    expect(ship.dead).toBe(false);
    expect(m.dead).toBe(false);
    expect(m.rowing).toBe(true);
  });
});

describe('verkko ja determinismi', () => {
  it('telakan ja laivan käskyt kulkevat protokollassa, ja näkymän uudet kentät säilyvät koodekissa', () => {
    const parse = (m: unknown): ClientMessage | null => parseClientMessage(JSON.stringify(m));
    const good: ClientMessage[] = [
      { t: 'cmd', spec: { unitIds: [1, 2], kind: 'build', building: 'shipyard', points: [{ x: 42, y: 30 }] } },
      { t: 'train', buildingId: 5, kind: 'transportShip' },
      { t: 'cmd', spec: { unitIds: [9], kind: 'unload', points: [{ x: 60.5, y: 4 }] } },
    ];
    for (const m of good) expect(parse(m)).toEqual(m);

    const a = isles({ seats: DUEL });
    kingAt(a, 40.5, 31.5);
    kingAt(a, 42.5, 37.5, 1);
    const yard = a.raise('shipyard', 42, 30);
    const m = a.put(0, 'messenger', 48.5, 36.5), ship = a.put(0, 'transportShip', 47.5, 33.5);
    a.run(2);
    const v = a.view(), foe = a.view(1);
    expect(v.own.find((o) => o.id === m.id)!.rowing).toBe(true);
    expect(v.buildings.find((o) => o.id === yard.id)!.dock).toBe('e');
    expect(foe.enemies.find((e) => e.id === m.id)!.rowing).toBe(true);
    expect(foe.enemies.some((e) => e.id === ship.id)).toBe(true);
    expect(foe.enemyBuildings.find((o) => o.id === yard.id)!.dock).toBe('e');
    const e = new ViewEncoder(), d = new ViewDecoder();
    expect(d.decode(e.encode(v))).toEqual(v);
    a.run(5);
    const v2 = a.view();
    expect(d.decode(e.encode(v2))).toEqual(v2);
    expect(PROTOCOL_VERSION).toBe(29);
  });

  it('merimatkat ovat deterministisiä', () => {
    const play = (): string => {
      const a = isles({ seats: DUEL });
      kingAt(a, 42.5, 31.5);
      const ship = a.put(0, 'transportShip', 46.5, 31.5);
      const us = Array.from({ length: 6 }, (_, i) => a.put(0, i % 2 ? 'archer' : 'swordsman', 40.5, 27.5 + i));
      const m = a.put(0, 'messenger', 41.5, 34.5);
      a.put(1, 'archer', 60.5, 40.5);
      board(a, us, ship);
      a.run(10 * TPS);
      unload(a, ship, 60.5, 31.5);
      const far = a.put(0, 'scout', 30.5, 60.5);
      a.command({ unitIds: [far.id], points: [{ x: 70.5, y: 70.5 }] });
      a.run(40 * TPS);
      return JSON.stringify(a.w.units.map((u) => [u.id, u.kind, u.x.toFixed(4), u.y.toFixed(4), u.hp.toFixed(3), u.aboard, u.dead, u.rowing])) + m.id;
    };
    expect(play()).toBe(play());
  });
});

describe('kokonainen merimatka', () => {
  it('suuri saaristo: fortress → telakka → kuljetuslaiva, työläiset ja joukot kyytiin, purku vapaalle saarelle ja päärakennus kaivokselle', () => {
    const s = createScenario({ seed: 'merimatka', mapKind: 'archipelago', mapSize: MAP_SIZES.large, players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
    const w = s.world, p = w.players[0], b = p.belief!, N = w.mapSize;
    expect(N).toBe(MAP_SIZES.large);
    p.gold = 5000; p.wood = 5000;
    const home = w.islands.find((i) => i.kind === 'start' && sameIsland(w.regions, i.at, p.base))!;
    const dHome = (i: IslandSpec): number => Math.hypot(i.at.x - home.at.x, i.at.y - home.at.y);
    const free = w.islands.filter((i) => i.kind !== 'start' && i.mines.length > 0).sort((x, y) => dHome(x) - dHome(y))[0]!;
    // Kartta tunnetaan (kuin scout olisi käynyt), jotta käskyt eivät odota tutkimista.
    b.chart.terrain.set(w.ground[0]); b.chartVersion++; b.planning = null;
    for (const u of w.units) if (u.owner === 0) u.nav.set(w.ground[0]);
    const step = (n: number): void => { for (let i = 0; i < n; i++) stepScenario(s); };
    // Valmis fortress aloituspaikalle.
    const fort = addBuilding(w, 0, 'fortress', Math.floor(p.base.x) - 1, Math.floor(p.base.y) - 1);
    finishBuilding(w, fort);
    // Kuningas satamaan, työläiset ja joukot sen viereen.
    const { x: hx, y: hy } = home.harbour;
    expect(canPlace(b, 'shipyard', { x: hx, y: hy })).toBe('ok');
    const spots = slotsAround(w.ground[0], { x: hx + 1.5, y: hy + 1.5 }, 40).filter((q) => Math.hypot(q.x - hx - 1.5, q.y - hy - 1.5) > 3);
    const king = p.king;
    Object.assign(king, { x: spots[0].x, y: spots[0].y, px: spots[0].x, py: spots[0].y }); king.post = { ...spots[0] }; king.stance = 'dontAttack';
    const near = (k: UnitKind, i: number): Unit => { const u = addUnit(w, 0, k, spots[i + 1], w.ground[0].slice()); addGhost(b, u, true, w.tick); return u; };
    const workers = [0, 1, 2].map((i) => near('worker', i));
    const troops = [3, 4].map((i) => near('swordsman', i));
    step(2);
    commandUnits(w, b, { kind: 'build', building: 'shipyard', points: [{ x: hx, y: hy }], unitIds: workers.map((u) => u.id) });
    const yard = (): Building | undefined => w.buildings.find((o) => o.kind === 'shipyard' && o.owner === 0);
    for (let i = 0; i < 120 * TPS && !yard()?.done; i++) step(1);
    expect(yard()?.done).toBe(true);
    expect(yard()!.dock).toBe(home.harbour.side);
    syncHoldings(w, b);
    expect(train(w, 0, yard()!.id, 'transportShip', 0)).toBe('ok');
    let ship: Unit | undefined;
    for (let i = 0; i < 40 * TPS && !ship; i++) { step(1); ship = w.units.find((u) => u.kind === 'transportShip' && u.owner === 0); }
    expect(ship).toBeDefined();
    expect(isSea(w.ground[0][idx(Math.floor(ship!.x), Math.floor(ship!.y), N)])).toBe(true);
    step(TPS);
    const riders = [...workers, ...troops, king];
    commandUnits(w, b, { kind: 'board', targetId: ship!.id, points: [{ x: ship!.x, y: ship!.y }], unitIds: riders.map((u) => u.id) });
    for (let i = 0; i < 30 * TPS && !riders.every((u) => u.aboard === ship!.id); i++) step(1);
    expect(riders.filter((u) => u.aboard !== ship!.id).map((u) => u.kind)).toEqual([]);
    // Purku vapaan saaren satamaan. Kuningas on kyydissä, joten laiva tottelee heti.
    const fx = free.harbour.x + 1.5, fy = free.harbour.y + 1.5;
    commandUnits(w, b, { kind: 'unload', points: [{ x: fx, y: fy }], unitIds: [ship!.id] });
    for (let i = 0; i < 180 * TPS && ship!.cargo.length > 0; i++) step(1);
    expect(ship!.cargo).toHaveLength(0);
    for (const u of riders) expect(sameIsland(w.regions, u, free.at), u.kind).toBe(true);
    // Päärakennus vapaan saaren kaivoksen viereen.
    const mine = free.mines.map((i) => w.mines[i]).filter((m) => m !== undefined).sort((x, y) => Math.hypot(x.x - fx, x.y - fy) - Math.hypot(y.x - fx, y.y - fy))[0]
      ?? w.mines.filter((m) => sameIsland(w.regions, { x: m.x, y: m.y }, free.at))[0]!;
    let site: Vec | null = null;
    for (let r = 4; r < 12 && !site; r++) for (let dy = -r; dy <= r && !site; dy++) for (let dx = -r; dx <= r && !site; dx++) {
      const at = { x: mine.x + dx, y: mine.y + dy };
      if (canPlace(b, 'main', at) === 'ok' && sameIsland(w.regions, at, free.at)) site = at;
    }
    expect(site).not.toBeNull();
    commandUnits(w, b, { kind: 'build', building: 'main', points: [site!], unitIds: workers.map((u) => u.id) });
    const hall = (): Building | undefined => w.buildings.find((o) => o.kind === 'main' && o.owner === 0);
    for (let i = 0; i < 150 * TPS && !hall()?.done; i++) step(1);
    expect(hall()?.done).toBe(true);
    expect(sameIsland(w.regions, hall()!, free.at)).toBe(true);
  }, 120_000);
});
