// Shift pohjassa usean klikkauksen ajan: käyttöliittymä lähettää jonon, kun Shift nousee, ja lautta kutsutaan jokaiselle uudelle saarelle.
// Oikea Input ja Match oikeaa simulaatiota vasten; piirto, ääni ja paneelit ovat tynkiä. (Dokumentoijan löytö 24.12.: ennen lautta
// kutsuttiin vain ensimmäiseen kohteeseen, ja joukot jäivät ilmoituksetta matkasta.)
import { beforeAll, describe, expect, it, vi } from 'vitest';
type Handler = (e: unknown) => void;
const on = vi.hoisted(() => {
  const all = new Map<string, ((e: unknown) => void)[]>();
  const add = (k: string, f: (e: unknown) => void): void => { all.set(k, [...(all.get(k) ?? []), f]); };
  Object.assign(globalThis, {
    addEventListener: add, localStorage: { getItem: () => null, setItem: () => {} }, innerWidth: 1366, innerHeight: 768,
    HTMLElement: class {}, HTMLInputElement: class {}, HTMLTextAreaElement: class {}, HTMLSelectElement: class {}, Node: class {},
    document: { activeElement: null, documentElement: { addEventListener: () => {} } },
  });
  return { all, add };
});
import { setLang } from '../src/i18n';
import { planRoute } from '../src/sim/belief';
import { RouteLayer, bySea } from '../src/render/routes';
import { forgetCaches } from '../src/sim/dev';
import { giveUpFerry } from '../src/sim/ferry';
import { openImage, takeImage } from '../src/sim/image';
import { T, idx, type CommandSpec, type GameView, type MineSpec, type OwnView, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { knownTile } from '../src/ui/economy';
import { Input } from '../src/ui/input';
import { LineOrders } from '../src/ui/line-orders';
import { FerryPlanner, ferryParts } from '../src/ui/crossing';
import { Match } from '../src/ui/match';
import type { StepIntent } from '../src/ui/logic';
import { shoreLegs, takesFerry, type Step } from '../src/ui/queue';
import { arena, type Arena } from './arena';

beforeAll(() => setLang('fi'));
const B = { x: 67.5, y: 35.5 }, C = { x: 67.5, y: 66.5 }, FAR = { x: 10.5, y: 32.5 }, NEAR = { x: 24.5, y: 28.5 }, B2 = { x: 71.5, y: 33.5 };
const isles = (t: Uint8Array): void => {
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const home = x >= 4 && x <= 28 && y >= 4 && y <= 36, b = x >= 60 && x <= 74 && y >= 30 && y <= 40, c = x >= 60 && x <= 74 && y >= 60 && y <= 72;
    t[idx(x, y)] = home || b || c ? T.GRASS : T.WATER;
  }
};
/** Mikä tahansa kutsu tai kenttä kelpaa, eikä mitään tapahdu. */
const stub = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : stub()), apply: () => undefined });

function start(kinds: ('swordsman' | 'worker')[] = ['swordsman', 'swordsman', 'swordsman'], ships = 1, mines: MineSpec[] = []) {
  const a = arena('true', isles, undefined, { mines, mapKind: 'archipelago', seasons: false, dayNight: false }), k = a.me.king;
  k.x = k.post.x = 22.5; k.y = k.post.y = 20.5; a.run(2);
  for (let i = 0; i < 4; i++) a.put(0, 'messenger', 21.5, 17.5 + i);
  for (let i = 0; i < ships; i++) a.put(0, 'transportShip', 31.5, 18.5 + 4 * i);
  const us = kinds.map((kind, i) => a.put(0, kind, 24.5, 19.5 + i)); a.run(2);
  const sent: CommandSpec[] = [], view = () => ({ ...a.view(0), hits: [] });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m: any = Object.create(Match.prototype);
  for (const p of ['refresh', 'screenUnits', 'pickRadius']) Object.defineProperty(m, p, { writable: true, value: null });
  Object.assign(m, {
    game: { view, command: (c: CommandSpec) => { sent.push(c); a.command(c); }, canPlace: () => 'ok', missingFor: () => null },
    view: view(), local: null, tutorial: null, tutorialState: null, net: null, editor: null, selected: new Set(us.map((u) => u.id)), chosen: [], mine: null, collected: [], requested: new Map(), aimMode: null, area: null, dragArea: null, lastAction: null, dragLine: null,
    lineOrders: new LineOrders(), overlay: { flashes: [], queued: [], queuedBuilds: [] }, previewKey: '', placedKey: '', dragFrom: null, mineFrom: null, dragShift: false, spacing: 0, wallPlan: [], wallGates: [], wallCrew: new Set(), line: null, planned: new Map(),
    menuOpen: false, ended: false, paused: false, ready: false, acc: 0, picking: null, placing: null, opening: null, unreachable: false, knownAt: (x: number, y: number) => knownTile(m.view, x, y),
    hud: stub(), audio: stub(), minimap: stub(), panel: new Proxy({ currentTab: 0 }, { get: (t, k) => (k in t ? t.currentTab : stub()) }),
    renderer: { screenToTile: (x: number, y: number) => ({ x: x / 10, y: y / 10 }), tileToScreen: (p: Vec) => ({ x: p.x * 10, y: p.y * 10 }), zoom: 1, bodyOffset: () => 0, bodyReach: () => 0 },
    refresh() { this.view = view(); }, screenUnits: () => [], pickRadius: () => 0,
  });
  on.all.clear();
  m.input = new Input({ addEventListener: on.add, contains: () => true } as unknown as HTMLElement, m as Match);
  const fire = (k: string, e: object): void => { for (const f of on.all.get(k) ?? []) (f as Handler)({ preventDefault: () => {}, target: null, altKey: false, ctrlKey: false, metaKey: false, buttons: 0, timeStamp: a.w.tick, ...e }); };
  const key = (type: 'keydown' | 'keyup', shiftKey: boolean): void => fire(type, { key: 'Shift', code: 'ShiftLeft', shiftKey, repeat: false });
  return {
    a, us, sent, m,
    /** Shift alas, oikea klikkaus jokaiseen paikkaan, Shift ylös. */
    hold(...at: Vec[]): void {
      key('keydown', true);
      for (const p of at) for (const type of ['mousedown', 'mouseup']) fire(type, { button: 2, clientX: p.x * 10, clientY: p.y * 10, shiftKey: true, buttons: type === 'mousedown' ? 2 : 0 });
      expect(sent).toEqual([]); // jono odottaa Shiftin nostoa
      key('keyup', false);
    },
  };
}
const said = (a: Arena, k: string): number => a.b.log.filter((l) => l.msg?.k === k).length;
const near = (us: Unit[], p: Vec, r = 9): boolean => us.every((u) => !u.dead && !u.aboard && Math.hypot(u.x - p.x, u.y - p.y) < r);
const visits = (g: ReturnType<typeof start>, ...at: Vec[]): void => { for (const p of at) g.a.until(() => near(g.us, p), 500 * 20); };

describe('Shift pohjassa usean klikkauksen ajan', () => {
  it('kotisaaren kohta ja toinen saari: joukot käyvät ensin kotisaarella, ja lautta vie ne sitten perille', () => {
    const g = start(); g.hold(FAR, B); g.a.run(5);
    expect([said(g.a, 'ferryComing'), said(g.a, 'noFreeCarrier')]).toEqual([1, 0]);
    visits(g, FAR, B);
    expect(said(g.a, 'pathBlocked')).toBe(0);
  });
  it('kolme saarta: sama lautta kiertää ne järjestyksessä', () => {
    const g = start(); g.hold(B, C, NEAR); visits(g, B, C, NEAR);
    expect([said(g.a, 'noFreeCarrier'), said(g.a, 'pathBlocked')]).toEqual([0, 0]);
  });
  it('maa- ja merikohteita sekaisin: monta kohtaa samalla saarella on yksi käsky', () => {
    const g = start(); g.hold(FAR, NEAR, B, B2, C);
    expect(g.sent.map((c) => 1 + (c.then?.length ?? 0))).toEqual([2, 2, 1]);
    visits(g, FAR, NEAR, B, C);
    expect([said(g.a, 'noFreeCarrier'), said(g.a, 'pathBlocked')]).toEqual([0, 0]);
  });
  it('työläinen ja sotilaat yhdessä: kaikki pääsevät samalla lautalla molemmille saarille', () => {
    const g = start(['worker', 'swordsman', 'swordsman']); g.hold(FAR, B, C); visits(g, FAR, B, C);
    expect(said(g.a, 'noFreeCarrier')).toBe(0);
  });
  it('työläinen rakentaa saarelle B ja sotilaat vain siirtyvät: eri käskyt kulkevat samalla lautalla saari kerrallaan', () => {
    const g = start(['worker', 'swordsman', 'swordsman']); g.a.w.players[0]!.gold = g.a.w.players[0]!.wood = 5000;
    g.m.collected = [{ intent: { type: 'move', at: FAR } }, { intent: { type: 'build', building: 'farm', at: { x: 66, y: 34 } }, othersMove: true }, { intent: { type: 'move', at: C } }];
    g.m.sendQueue();
    expect(g.sent.map((c) => c.kind)).toEqual(['move', 'build', 'move', 'move']); // B:llä kaksi käskyä peräkkäin, C vasta niiden jälkeen
    visits(g, FAR, B, C);
    expect(said(g.a, 'noFreeCarrier')).toBe(0);
    expect(g.a.w.buildings.some((b) => b.owner === 0 && b.kind === 'farm' && b.progress === 1)).toBe(true);
  });
  it('kotisaaren kohta ja kaivos saarella B: lautta vie työläiset kaivokselle', () => {
    const g = start(['worker', 'worker'], 1, [{ x: 66, y: 34, size: 2, gold: 5000 }]);
    g.hold(FAR, { x: 67, y: 35 });
    expect(g.sent.map((c) => c.kind)).toEqual(['move', 'gather']);
    visits(g, FAR);
    g.a.until(() => g.us.some((u) => u.carrying === 'gold' && u.x > 55), 500 * 20);
    expect(said(g.a, 'noFreeCarrier')).toBe(0);
  });
  for (const at of [[FAR, B, C], [B, C, NEAR], [FAR, NEAR, B, B2, C]]) it(`laiva on itse mukana valinnassa, ${at.length} kohtaa: se vie joukot jokaiselle saarelle`, () => {
    const g = start(); g.m.selected.add(g.a.w.units.find((u) => u.kind === 'transportShip')!.id);
    g.hold(...at); visits(g, ...at);
    expect([said(g.a, 'noFreeCarrier'), said(g.a, 'pathBlocked')]).toEqual([0, 0]);
  });
  it('vapaata laivaa ei ole: siitä kerrotaan, ja kotisaaren käsky tehdään silti', () => {
    const g = start(undefined, 0); g.hold(FAR, B); g.a.run(5);
    expect(said(g.a, 'noFreeCarrier')).toBe(1);
    visits(g, FAR);
  });
  it('vain yhden saaren kohteet lähtevät yhtenä käskynä kuten ennen', () => {
    const g = start(); g.hold(FAR, NEAR); expect(g.sent.map((c) => c.then?.length)).toEqual([1]);
  });
});

it('tyhjien laivojen ja lentävien jono pysyy yhtenä käskynä, lastissa olevan laivan ei', () => {
  const map = new Uint8Array(96 * 96); isles(map);
  const steps: Step[] = [B, C, NEAR].map((at) => ({ intent: { type: 'move', at } }));
  const legs = (...us: Partial<OwnView>[]): number => shoreLegs(us as OwnView[], steps, map).length;
  expect(legs({ kind: 'transportShip', cargo: [] }, { kind: 'griffinRider' })).toBe(1);
  expect(legs({ kind: 'transportShip', cargo: [7] })).toBe(3);
  expect(legs({ kind: 'swordsman' })).toBe(3);
});

/** Hiiri kohtaan at. queued = Shiftillä jo kerätyt kohteet, aim = Liiku-napin kohdistus. */
function look(g: ReturnType<typeof start>, at: Vec, queued: Vec[], aim: 'move' | 'patrol' | null = null): { path: Vec[]; parts?: { path: Vec[]; sea: boolean }[] } | null {
  g.m.game.planRoute = (ids: number[], points: Vec[], from?: Vec) => planRoute(g.a.b, ids, points, null, false, from);
  g.m.refresh();
  Object.assign(g.m, { aimMode: aim, collected: queued.map((p) => ({ intent: { type: 'move', at: p } })), previewKey: '' });
  Object.assign(g.m.input, { x: at.x * 10, y: at.y * 10, hover: true, shift: queued.length > 0 });
  g.m.updatePreview();
  return g.m.overlay.preview;
}

describe('hiiren vihje "Kartan mukaan tänne ei pääse"', () => {
  /** Näkyykö vihje, kun hiiri on kohdassa at. queued = Shiftillä jo kerätyt kohteet, aim = Liiku-napin kohdistus. */
  const hint = (g: ReturnType<typeof start>, at: Vec, queued: Vec[], aim: 'move' | 'patrol' | null = null): boolean => {
    look(g, at, queued, aim);
    return g.m.unreachable;
  };
  it('toisella saarella vihjettä ei ole, koska käsky kutsuu lautan: Shift pohjassa, Liiku-napilla ja ilman vapaata laivaa', () => {
    for (const ships of [1, 0]) {
      const g = start(undefined, ships);
      expect([hint(g, B, [FAR]), hint(g, B2, [FAR, B]), hint(g, C, [B]), hint(g, NEAR, [B]), hint(g, B, [], 'move')]).toEqual([false, false, false, false, false]);
      expect(g.sent).toEqual([]); // pelkkä vihje ei lähetä mitään
    }
  });
  it('jonoon lisätty kuorman vienti toisen saaren varastoon ei kutsu lauttaa: vihje näkyy, ellei mukana ole muita joukkoja', () => {
    const shows = (kinds: ('swordsman' | 'worker')[], carrying: 'gold' | null): boolean => {
      const g = start(kinds); g.a.raise('main', 66, 34); for (const u of g.us) if (u.kind === 'worker') u.carrying = carrying;
      g.a.run(12); g.m.refresh();
      return hint(g, { x: 67.5, y: 35.5 }, [FAR]);
    };
    expect([shows(['worker'], 'gold'), shows(['worker', 'swordsman'], 'gold'), shows(['worker'], null)]).toEqual([true, false, false]);
  });
  it('vihje jää, kun lautta ei vie perille: keskellä merta ja partioinnissa', () => {
    const g = start();
    expect([hint(g, { x: 45.5, y: 50.5 }, [FAR]), hint(g, B, [], 'patrol'), hint(g, NEAR, [FAR])]).toEqual([true, true, false]);
  });
});

it('takesFerry: vain maajoukot ja vain toiselle tunnetulle saarelle', () => {
  const map = new Uint8Array(96 * 96); isles(map);
  const u = (kind: OwnView['kind'], more: Partial<OwnView> = {}): OwnView => ({ kind, x: 24.5, y: 19.5, thrall: null, ...more }) as OwnView;
  const move = (at: Vec): StepIntent => ({ type: 'move', at });
  expect(takesFerry([u('swordsman')], [], move(B), map)).toBe(true);
  expect(takesFerry([u('swordsman')], [], move(NEAR), map)).toBe(false);
  expect(takesFerry([u('swordsman')], [B], move(NEAR), map)).toBe(true); // paluu toiselta saarelta
  expect(takesFerry([u('transportShip')], [], move(B), map)).toBe(false);
  expect(takesFerry([u('griffinRider')], [], move(B), map)).toBe(false);
  expect(takesFerry([], [], move(B), map)).toBe(false);
  expect(takesFerry([u('worker', { carrying: 'gold' })], [], { type: 'deliver', at: B }, map)).toBe(false);
  expect(takesFerry([u('swordsman')], [], { type: 'follow', targetId: 9, targetKind: 'griffinRider', at: B }, map)).toBe(false);
  expect(takesFerry([u('swordsman')], [], move(B), new Uint8Array(96 * 96).fill(T.UNKNOWN))).toBe(false);
});

describe('esikatselun viiva, kun käsky kutsuu lautan', () => {
  const seas = (p: ReturnType<typeof look>): string => (p?.parts ?? []).map((l) => (l.sea ? 'S' : 'm')).join('');
  const end = (p: ReturnType<typeof look>): Vec => p!.path.at(-1)!;
  const close = (a: Vec, b: Vec, r = 1.5): boolean => Math.hypot(a.x - b.x, a.y - b.y) < r;
  const wet = (p: Vec): boolean => { const t = new Uint8Array(96 * 96); isles(t); return t[idx(Math.floor(p.x), Math.floor(p.y))] === T.WATER; };

  it('viiva jatkuu veden yli kohteeseen, ja lauttamatka on oma osansa: Shift, Liiku-nappi ja monta saarta', () => {
    const g = start();
    for (const [at, queued, aim, want] of [[B, [FAR], null, 'mmSm'], [B, [], 'move', 'mSm'], [C, [FAR, B], null, 'mmSmmSm'], [NEAR, [B], null, 'mSmmSm']] as const) {
      const p = look(g, at, [...queued], aim);
      expect(seas(p)).toBe(want);
      expect(close(end(p), at)).toBe(true);
      const parts = p!.parts!;
      parts.forEach((l, i) => { if (i) expect(close(l.path[0]!, parts[i - 1]!.path.at(-1)!)).toBe(true); }); // viiva ei katkea
      for (const l of parts) if (!l.sea) expect(l.path.some(wet)).toBe(false);
      for (const l of parts) if (l.sea) expect([wet(l.path[0]!), wet(l.path.at(-1)!), l.path.slice(1, -1).every(wet)]).toEqual([false, false, true]);
    }
    expect(g.sent).toEqual([]);
  });
  it('viivan nouto- ja purkurannat ovat ne, joita lautta oikeasti käyttää', () => {
    const g = start(), sea = look(g, B, [], 'move')!.parts!.find((l) => l.sea)!.path;
    g.a.command({ unitIds: g.us.map((u) => u.id), kind: 'move', points: [B], ferry: true });
    const ship = g.a.w.units.find((u) => u.kind === 'transportShip')!, legs = [ship.current!, ...ship.queue];
    expect([sea[1], sea.at(-2)]).toEqual([legs[0]!.dest, legs.at(-1)!.dest]);
  });
  it('rasti jää oman saaren rantaan, kun lauttaa ei tule: ei laivaa, laiva on töissä, partiointi ja tuntematon saari', () => {
    const none = start(undefined, 0);
    expect(seas(look(none, B, [FAR]))).toBe('mm');
    expect(end(look(none, B, [FAR])).x).toBeLessThan(30);
    // Saarten välissä on tutkimatonta: ilman lauttaa viiva ei kulje sen yli.
    const gapped = start(undefined, 0); gapped.a.b.chart.terrain.forEach((_, i, t) => { if (i % 96 > 29 && i % 96 < 59) t[i] = T.UNKNOWN; }); gapped.a.b.planning = null; gapped.m.shores = undefined;
    expect(end(look(gapped, B, [FAR])).x).toBeLessThan(34);
    // Kotisaaren eteläreuna on tutkimatonta, joka jatkuu merelle (testaajan havainto 24.12.): viiva ei mene sen kautta tutkitun meren
    // reunaan, vaan rasti on kohdetta lähimmässä tunnetussa rannassa.
    const dim = start(undefined, 0); dim.a.b.chart.terrain.forEach((_, i, t) => { if (i % 96 < 45 && i >= 34 * 96 && i < 60 * 96) t[i] = T.UNKNOWN; });
    dim.a.b.planning = null; dim.m.shores = undefined;
    const stop = end(look(dim, B, [NEAR]));
    expect([seas(look(dim, B, [NEAR])), close(stop, { x: 28.5, y: 33.5 })]).toEqual(['mm', true]);
    const busy = start(), ship = busy.a.w.units.find((u) => u.kind === 'transportShip')!;
    busy.a.command({ unitIds: [ship.id], kind: 'move', points: [{ x: 45.5, y: 80.5 }] }); busy.a.run(5);
    expect(seas(look(busy, B, [FAR]))).toBe('mm');
    expect(look(start(), B, [], 'patrol')!.parts).toBeUndefined();
    const dark = start(); dark.a.b.chart.terrain.forEach((_, i, t) => { if (i % 96 > 50) t[i] = T.UNKNOWN; }); dark.a.b.planning = null;
    dark.m.shores = undefined;
    expect(look(dark, B, [FAR])!.parts).toBeUndefined();
  });
  it('yhteyden ulkopuolella purjehtiva laiva vapautuu näkymässä samaan aikaan kuin käskyssä, vaikka näkymä muistaa sen matka-ajan', () => {
    const freedAt = (fresh: boolean): number => {
      const { a } = start(), ship = a.w.units.find((u) => u.kind === 'transportShip')!;
      a.command({ unitIds: [ship.id], kind: 'move', points: [{ x: 50.5, y: 50.5 }] });
      a.until(() => !a.b.ghosts.get(ship.id)!.live, 120 * 20);
      for (let i = 0; i < 180 * 20; i++) {
        if (fresh) forgetCaches(); // ilman muistia arvio on joka askeleella sama kuin käskyssä
        const free = a.view(0).own.find((u) => u.id === ship.id)!.lift === 'free';
        if (free) { expect([i > 0, a.b.ghosts.get(ship.id)!.live]).toEqual([true, false]); return a.w.tick; }
        a.run(1);
      }
      return -1;
    };
    const at = freedAt(true);
    expect(at).toBeGreaterThan(0);
    expect(freedAt(false)).toBe(at);
  });
  it('kuvasta jatkettu ottelu antaa saman näkymän, vaikka laivan matka-aika oli muistissa', () => {
    const sail = (): Arena => {
      const { a } = start(), ship = a.w.units.find((u) => u.kind === 'transportShip')!;
      a.command({ unitIds: [ship.id], kind: 'move', points: [{ x: 50.5, y: 50.5 }] });
      a.until(() => !a.b.ghosts.get(ship.id)!.live, 120 * 20);
      return a;
    };
    const first = sail(), other = sail();
    first.run(50, () => first.view(0)); // muistissa on matka-aika
    openImage(takeImage([first.s]), [other.s]); forgetCaches();
    const seen = (a: Arena): string[] => { const out: string[] = []; a.run(60 * 20, () => out.push(JSON.stringify(a.view(0).own))); return out; };
    const kept = seen(first), resumed = seen(other);
    expect(kept.some((v) => v.includes('"lift":"free"'))).toBe(true);
    expect(resumed.findIndex((v, i) => v !== kept[i])).toBe(-1);
  });
  it('viiva vaihtuu rastiin, kun ainoa laiva lähtee muualle hiiren pysyessä paikallaan', () => {
    const g = start(); expect(look(g, B, [FAR])!.parts).toBeDefined();
    const ship = g.a.w.units.find((u) => u.kind === 'transportShip')!;
    g.a.command({ unitIds: [ship.id], kind: 'move', points: [{ x: 45.5, y: 80.5 }] }); g.a.run(2);
    g.m.refresh(); g.m.updatePreview();
    expect(seas(g.m.overlay.preview)).toBe('mm');
  });
  it('lähetetyn käskyn viiva kulkee perille: maalla maata, laiturista maihinnousuun vettä, ja jokainen lauttamatka on omansa', () => {
    for (const [at, trips] of [[[B], 1], [[FAR, B], 1], [[B, C], 2]] as const) {
      const g = start(); g.hold(...at); g.a.run(3);
      const mine = (): GameView['routes'][number] | undefined => g.a.view(0).routes.find((r) => r.unitIds.includes(g.us[0]!.id));
      const r = mine()!, parts = bySea(r.path, r.sea ?? []);
      expect([r.sea?.length, close(r.path.at(-1)!, at.at(-1)!, 2)]).toEqual([trips, true]);
      expect(parts.filter((p) => p.sea)).toHaveLength(trips);
      parts.forEach((p, i) => { if (i) expect(p.path[0]).toEqual(parts[i - 1]!.path.at(-1)); }); // viiva ei katkea
      for (const p of parts) {
        if (!p.sea) expect(p.path.some(wet)).toBe(false);
        else expect([wet(p.path[0]!), wet(p.path.at(-1)!), p.path.slice(1, -1).every(wet)]).toEqual([false, false, true]);
      }
      // Rannassa lauttaa odottavan viiva jatkuu yhä perille, ja maihin päässeen viivassa on vain jäljellä olevat lauttamatkat.
      g.a.until(() => g.us.every((u) => u.aboard), 300 * 20);
      g.a.until(() => g.us.every((u) => !u.aboard), 300 * 20);
      const k = g.a.me.king; k.x = k.post.x = 64.5; k.y = k.post.y = 35.5; g.a.run(25); // yhteys maihin päässeisiin
      expect(mine()?.sea?.length ?? 0).toBe(trips - 1);
    }
  });
  it('jonon jokainen lauttamatka piirretään aaltona, ja sillä on laivan kuva, vaikka viivat liittyvät toisiinsa (testaajan havainto 24.12.)', () => {
    for (const [at, ships] of [[[FAR, B, C, NEAR], 1], [[B, C, NEAR], 1], [[B], 1], [[B, C, NEAR], 2]] as const) {
      const g = start(ships === 2 ? Array<'swordsman'>(12).fill('swordsman') : undefined, ships);
      if (ships === 2) g.us.slice(6).forEach((u, i) => { u.x = u.post.x = 8.5; u.y = u.post.y = 12.5 + i; });
      g.a.run(2); g.hold(...at); g.a.run(3);
      const lines: { path: Vec[]; wave: boolean }[] = [], boats: Vec[] = [], none = (): void => {};
      const layer = Object.assign(Object.create(RouteLayer.prototype) as object, {
        draw: (path: Vec[], st: { wave?: number }) => { lines.push({ path, wave: !!st.wave }); }, commit: none,
        ends: { begin: none, end: none, put: (name: string, x: number, y: number) => { if (name === 'ferry.preview') boats.push({ x, y }); } }, numbers: { begin: none, end: none, put: none },
      }) as unknown as RouteLayer;
      const view = g.a.view(0), crossings = at.filter((p) => p === B || p === C).length + (at.at(-1) === NEAR ? 1 : 0);
      layer.frame(view, 1, { ...g.m.overlay, selected: new Set(g.us.map((u) => u.id)), queued: [], preview: null }, 20, 0);
      // Avomerta ylittävä väli on aaltoa ja maalla kulkeva ei. Rannan ruuduissa laiva ja kulkija ovat vierekkäin, joten niitä ei tarkisteta.
      const open = (p: Vec): boolean => [-2, 0, 2].every((dx) => [-2, 0, 2].every((dy) => wet({ x: p.x + dx, y: p.y + dy })));
      const dry = (p: Vec): boolean => [-2, 0, 2].every((dx) => [-2, 0, 2].every((dy) => !wet({ x: p.x + dx, y: p.y + dy })));
      let sea = 0;
      for (const l of lines) l.path.slice(1).forEach((b, i) => {
        const a = l.path[i]!, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (open(mid)) { sea++; expect(l.wave).toBe(true); } else if (dry(mid)) expect(l.wave).toBe(false);
      });
      expect(sea).toBeGreaterThanOrEqual(crossings);
      expect(boats.length).toBeGreaterThanOrEqual(crossings);
      boats.forEach((p, i) => { expect(open(p)).toBe(true); for (const q of boats.slice(i + 1)) expect(close(p, q, 1)).toBe(false); });
    }
  });
  it('lähetetyn käskyn viiva kulkee veden yli myös, kun joukot ovat yhteyden ulkopuolella, ja päättyy rantaan, kun lautta jää tulematta', () => {
    const g = start(); // joukot ovat saarella C, ja kuningas viestinviejineen kotona
    g.us.forEach((u, i) => { u.x = u.post.x = C.x; u.y = u.post.y = C.y + i; }); g.a.run(5);
    const route = (): GameView['routes'][number] | undefined => g.a.view(0).routes.find((r) => r.unitIds.includes(g.us[0]!.id));
    g.a.command({ unitIds: g.us.map((u) => u.id), points: [B], ferry: true }); g.a.run(3);
    expect(g.a.b.ghosts.get(g.us[0]!.id)!.live).toBe(false);
    expect([route()!.confirmed, route()!.sea?.length, close(route()!.path.at(-1)!, B, 2)]).toEqual([false, 1, true]);
    const h = start(); h.hold(FAR, B); h.a.run(3);
    const ship = h.a.w.units.find((u) => u.kind === 'transportShip')!, seen = (): GameView['routes'][number] | undefined => h.a.view(0).routes.find((r) => r.unitIds.includes(h.us[0]!.id));
    expect(seen()!.sea?.length).toBe(1);
    ship.received.clear(); giveUpFerry(h.a.w, 0, ship.id); h.a.run(25); // lautan käskyn viejä katosi
    expect(seen()?.sea).toBeUndefined();
  });
  it('jo lähetetyn lauttamatkan perään jatkettaessa sama lautta jatkaa, vaikka se ei ole vapaa', () => {
    const g = start(); g.hold(FAR, B); g.a.run(5);
    const p = look(g, C, []);
    expect(p).toBeNull(); // ilman Shiftiä ja kohdistusta viivaa ei ole
    g.m.collected = []; Object.assign(g.m.input, { shift: true }); g.m.aimMode = 'move'; g.m.previewKey = ''; g.m.updatePreview();
    const q = g.m.overlay.preview;
    expect([seas(q), close(end(q), C)]).toEqual(['mSm', true]);
    expect(close(q.path[0], B, 3)).toBe(true);
  });
  it('tyhjänä lähtöpaikkaansa palaava lautta on vapaa, vaikka se liikkuu: viiva jatkuu perille', () => {
    const g = start(); g.a.command({ unitIds: g.us.map((u) => u.id), kind: 'move', points: [B], ferry: true });
    const ship = g.a.w.units.find((u) => u.kind === 'transportShip')!;
    g.a.run(5);
    expect(g.a.own(ship)!.lift).toEqual(g.us.map((u) => u.id));
    g.a.command({ unitIds: g.us.map((u) => u.id), kind: 'move', points: [NEAR] }); // matkustajat luopuvat kyydistä
    g.a.until(() => !!ship.current?.id.endsWith('.back'), 200 * 20);
    expect([g.a.own(ship)!.lift, g.a.own(ship)!.state]).toEqual(['free', 'moving']);
    expect(look(g, B, [FAR])!.parts).toBeDefined();
  });
  it('lastissa olevan lautan voi kääntää toiselle saarelle, ja viiva lähtee laivasta', () => {
    const g = start(); g.a.command({ unitIds: g.us.map((u) => u.id), kind: 'move', points: [B], ferry: true });
    const ship = g.a.w.units.find((u) => u.kind === 'transportShip')!;
    g.a.until(() => ship.cargo.length === 3 && ship.x > 40, 500 * 20);
    g.m.selected = new Set([ship.id]);
    const p = look(g, C, [], 'move');
    expect([seas(p), close(end(p), C)]).toEqual(['Sm', true]);
    expect(g.m.unreachable).toBe(false);
  });
  it('hiiren liikkuessa saarella viivan loppu seuraa hiirtä heti, ja lautta suunnitellaan uudestaan vasta hetken päästä', () => {
    const g = start(), map = new Uint8Array(96 * 96); isles(map);
    let now = 0, cost = 0; // cost = kellon eteneminen jokaisella lukemisella, eli laskennan kesto
    const planner = new FerryPlanner(map, () => (now += cost)), v = g.m.view;
    const line = (at: Vec): { stale: boolean; drop: Vec; end: Vec } => {
      const parts = ferryParts({ own: v.own, routes: [], map, planner, route: (ids, pts, from) => planRoute(g.a.b, ids, pts, null, false, from) }, v.own.filter((u: OwnView) => u.kind === 'swordsman'), null, [{ type: 'move', at }], false)!;
      return { stale: planner.stale, drop: parts.find((p) => p.sea)!.path.at(-2)!, end: parts.at(-1)!.path.at(-1)! };
    };
    const low = { x: 62.5, y: 38.5 }, first = line({ x: 62.5, y: 31.5 }), quick = line(low);
    expect([first.stale, quick.stale, quick.drop]).toEqual([false, true, first.drop]);
    expect(close(quick.end, low)).toBe(true);
    now = 200;
    const calm = line(low);
    expect(calm.stale).toBe(false);
    expect(calm.drop.y).toBeGreaterThan(first.drop.y);
    expect(line(C).stale).toBe(false); // toinen saari suunnitellaan aina heti
    cost = 50; line({ x: 64.5, y: 62.5 }); // kello ei ole vielä edennyt, joten tämä käyttää edellistä
    now = 1000; expect(line({ x: 65.5, y: 62.5 }).stale).toBe(false); // hidas laskenta: 50 ms
    cost = 0; now += 400; expect(line({ x: 66.5, y: 62.5 }).stale).toBe(true);
    now += 200; expect(line({ x: 66.5, y: 62.5 }).stale).toBe(false);
  });
});
