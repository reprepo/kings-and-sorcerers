// Portti kesken rakennettavaan muuriin: Matchin käskylogiikka oikeaa simulaatiota vasten. Piirto, ääni ja paneelit ovat tynkiä.
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.stubGlobal('addEventListener', () => {});
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
import { setLang } from '../src/i18n';
import { createLocalMatch } from '../src/sim/game';
import type { CommandSpec, Vec } from '../src/sim/types';
import { LineOrders } from '../src/ui/line-orders';
import { Match } from '../src/ui/match';

beforeAll(() => setLang('fi'));
/** Mikä tahansa kutsu tai kenttä kelpaa, eikä mitään tapahdu. */
const stub = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : stub()), apply: () => undefined });

function start() {
  const l = createLocalMatch({ seed: 'portti', seasons: false, dayNight: false, players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });
  l.dev.setRules({ who: 0, contact: true, free: false, fastBuild: false, fastTrain: false, god: false, mana: false, endless: true, scriptOff: true });
  l.dev.addResources(0, 50000, 50000);
  const seat = l.match.seat(0), base = seat.view().base;
  l.dev.spawnBuilding(0, 'castle', { x: Math.floor(base.x) - 1, y: Math.floor(base.y) - 1 });
  l.dev.spawnUnits(0, 'worker', 1, { x: base.x, y: base.y + 4 });
  l.match.step(); l.match.step();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m: any = Object.create(Match.prototype), input = { shift: false, front: false, alt: false, ctrl: false, hover: true, x: 0, y: 0, useFront: () => {} };
  for (const k of ['refresh', 'screenUnits', 'pickRadius']) Object.defineProperty(m, k, { writable: true, value: null });
  Object.assign(m, {
    game: { ...seat, view: () => seat.view(), command: (c: CommandSpec) => seat.command(c), canPlace: seat.canPlace.bind(seat), missingFor: seat.missingFor.bind(seat) },
    view: seat.view(), local: null, tutorial: null, tutorialState: null, net: null, editor: null, input, selected: new Set<number>(), chosen: [], mine: null, collected: [], requested: new Map(), aimMode: null, area: null, dragArea: null, lastAction: null, dragLine: null,
    lineOrders: new LineOrders(), overlay: { flashes: [], queued: [], queuedBuilds: [] }, previewKey: '', placedKey: '', dragFrom: null, mineFrom: null, dragShift: false, spacing: 0, wallPlan: [], wallGates: [], wallCrew: new Set(), line: null, planned: new Map(),
    menuOpen: false, ended: false, paused: false, ready: false, acc: 0, picking: null, placing: null, opening: null, unreachable: false, knownAt: () => 0,
    hud: stub(), audio: stub(), minimap: stub(), panel: stub(),
    renderer: { screenToTile: (x: number, y: number) => ({ x, y }), tileToScreen: (p: Vec) => p, zoom: 1, bodyOffset: () => 0, bodyReach: () => 0 },
    refresh() { this.view = { ...seat.view(), hits: [] }; }, screenUnits: () => [], pickRadius: () => 0,
  });
  m.selected = new Set(seat.view().own.filter((u) => u.kind === 'worker').map((u) => u.id));
  return {
    m, input,
    step: (n: number): void => { for (let i = 0; i < n; i++) l.match.step(); m.view = seat.view(); },
    /** Veto ruudusta a ruutuun b; sama ruutu on klikkaus. */
    place: (kind: 'wall' | 'gate', a: Vec, b = a): void => {
      m.placing = null; m.startPlacing(kind);
      m.placeDown(a.x + 0.5, a.y + 0.5, false); m.placeUp(b.x + 0.5, b.y + 0.5, false);
    },
    planned: (kind: string, y: number): number[] => (seat.view().plannedBuilds ?? []).filter((p) => p.kind === kind && p.y === y).map((p) => p.x).sort((p, q) => p - q),
    /** Vapaa n x h ruudun alue tukikohdan läheltä. */
    room: (n: number, h: number): Vec => {
      for (let r = 3; r < 30; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = Math.floor(base.x) + dx, y = Math.floor(base.y) + dy;
        if (Array.from({ length: n * h }, (_, i) => seat.canPlace('wall', { x: x + (i % n), y: y + Math.floor(i / n) })).every((p) => p === 'ok')) return { x, y };
      }
      throw new Error('ei tilaa');
    },
  };
}

describe('portti kesken rakennettavaan muuriin', () => {
  it('portti korvaa jonossa olevan muurinpalan, ja muu muuri rakennetaan', () => {
    const g = start(), a = g.room(9, 1);
    g.place('wall', a, { x: a.x + 8, y: a.y });
    g.step(3);
    g.place('gate', { x: a.x + 4, y: a.y });
    g.step(2);
    expect(g.planned('gate', a.y)).toEqual([a.x + 4]);
    expect(g.planned('wall', a.y)).not.toContain(a.x + 4);
    expect(g.planned('wall', a.y).length).toBeGreaterThanOrEqual(7); // yksi pala voi olla jo työn alla
  });

  it('peruttu muuri ei palaa jonoon, kun uusi muuri otetaan jonon edelle ja vanhan kohdalle tehdään portti', () => {
    const g = start(), a = g.room(9, 4);
    g.place('wall', a, { x: a.x + 6, y: a.y });
    g.step(2);
    g.m.order({ type: 'stop' });
    g.step(2);
    expect(g.planned('wall', a.y)).toEqual([]);
    g.input.front = true;
    g.place('wall', { x: a.x, y: a.y + 3 }, { x: a.x + 3, y: a.y + 3 });
    g.input.front = false;
    g.step(2);
    g.place('gate', { x: a.x + 5, y: a.y });
    g.step(2);
    expect(g.planned('gate', a.y)).toEqual([a.x + 5]);
    expect(g.planned('wall', a.y)).toEqual([]);
  });
});

describe('välilyönti ja käsky, joka ei lopu itse', () => {
  it('haku kesken pelkän liikkeen alkaa heti eikä vasta vanhan matkan jälkeen', () => {
    const g = start(), id = [...g.m.selected][0] as number, u = () => g.m.view.own.find((o: { id: number }) => o.id === id);
    g.m.issue({ type: 'move', at: { x: u().x + 14, y: u().y + 2 } }, false);
    g.step(5);
    g.input.front = true;
    g.m.gatherNearest('wood');
    g.input.front = false;
    g.step(5);
    const stops = g.m.view.routes.filter((r: { unitIds: number[] }) => r.unitIds.includes(id)).flatMap((r: { stops: { kind: string }[] }) => r.stops.map((o) => o.kind));
    expect(stops).not.toContain('move');
    expect(u().job).toBe('wood');
  });
});

describe('saman klikkauksen käskyt', () => {
  it('kertovat lautalle toistensa joukot, mutta yksittäinen käsky ja jonoon lisätty eivät; jonoon lisättykin kutsuu lautan', () => {
    const g = start(), sent: CommandSpec[] = [], at = { x: 5, y: 5 };
    g.m.game.command = (c: CommandSpec): void => { sent.push(c); };
    g.m.send([{ unitIds: [1, 2], kind: 'deliver', points: [at] }, { unitIds: [3], kind: 'move', points: [at] }]);
    expect(sent.map((c) => [c.ferry, c.party])).toEqual([[true, [3]], [true, [1, 2]]]);
    sent.length = 0;
    g.m.send([{ unitIds: [1], kind: 'build', building: 'farm', points: [{ x: 60, y: 60 }], then: [{ kind: 'move', points: [at] }] }, { unitIds: [3], kind: 'move', points: [at] }]);
    expect(sent.map((c) => c.party)).toEqual([undefined, undefined]); // jonojen ensimmäiset kohteet ovat eri paikoissa
    sent.length = 0;
    g.m.send([{ unitIds: [1, 2], kind: 'move', points: [at] }]);
    g.m.send([{ unitIds: [1], kind: 'deliver', points: [at], append: true }, { unitIds: [3], kind: 'move', points: [at], append: true }]);
    expect(sent.map((c) => [c.ferry, c.party])).toEqual([[true, undefined], [true, undefined], [true, undefined]]);
  });
});
