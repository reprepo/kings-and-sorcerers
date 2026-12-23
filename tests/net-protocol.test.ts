// Selaimen viestien tarkistus: oikeat kulkevat läpi, roska hylätään eikä mikään kaadu.
import { describe, expect, it } from 'vitest';
import { LIMITS, parseClientMessage, parseServerMessage, type ClientMessage } from '../src/net/protocol';
import { MAX_MAP_SIZE, T } from '../src/sim/types';

const parse = (m: unknown): ClientMessage | null => parseClientMessage(JSON.stringify(m));
const cmd = (spec: Record<string, unknown>) => ({ t: 'cmd', spec: { unitIds: [1], kind: 'move', points: [{ x: 1.5, y: 2 }], ...spec } });
const point = { x: 1, y: 2 };

const GOOD: ClientMessage[] = [
  { t: 'create', name: 'Aino', faction: 'brute' }, { t: 'create', name: 'Aino', faction: 'brute', mapSize: 'large' },
  { t: 'create', name: 'Aino', faction: 'brute', mapKind: 'archipelago', mapSize: 'huge' }, { t: 'mapKind', mapKind: 'archipelago' }, { t: 'mapKind', mapKind: 'classic' },
  { t: 'join', code: 'ABCDE', name: 'Eero', faction: 'noble' }, { t: 'rejoin', token: 'abc' },
  { t: 'leave' }, { t: 'pause' }, { t: 'resume' }, { t: 'resign' }, { t: 'pong' }, { t: 'ready', ready: true }, { t: 'seat', seat: 5 }, { t: 'mode', mode: 'teams' }, { t: 'mode', mode: 'ffa' },
  { t: 'setSeat', seat: 1, use: 'ai', level: 'hard', faction: 'brute' }, { t: 'speed', speed: 1.5 }, { t: 'mapSize', mapSize: 'huge' }, { t: 'teamSpawn', teamSpawn: 'random' },
  { t: 'spectator', spectator: { omniscient: true, own: false, follow: true } }, { t: 'spectate', mode: 'follow', target: 4 }, { t: 'spectate', mode: 'omniscient' },
  { t: 'seed', seed: '' }, { t: 'chat', text: 'Hei!' },
  { t: 'cmd', spec: { unitIds: [1, 1_000_002], kind: 'attack', points: [point, { x: 3.25, y: 4 }], stance: 'dontAttack', hold: false, fight: true, returnHome: false, append: true, targetId: 1_000_001,
    then: [{ kind: 'build', points: [point], building: 'wall' }, { kind: 'cast', points: [], spell: 'heal', targetId: 4 }, { kind: 'cast', points: [point], spell: 'fireball' }, { kind: 'follow', points: [], targetId: 7 }] } },
  { t: 'cmd', spec: { unitIds: [2], kind: 'follow', points: [], targetId: 5 } },
  { t: 'cmd', spec: { unitIds: [1, 2], kind: 'move', points: [point], line: [point, { x: 8, y: 2 }],
    then: [{ kind: 'attack', points: [{ x: 5, y: 5 }], line: [{ x: 2, y: 5 }, { x: 8, y: 5 }] }] } },
  { t: 'cmd', spec: { unitIds: [], kind: 'none', points: [], burrow: true, looks: 'giant' } },
  { t: 'cmd', spec: { unitIds: [3], kind: 'none', points: [], unqueue: { building: 'farm', x: 4, y: 7 } } }, { t: 'cmd', spec: { unitIds: [3], kind: 'move', points: [point], first: true } },
  { t: 'cmd', spec: { unitIds: [3], kind: 'none', points: [], shieldWall: false } }, { t: 'cmd', spec: { unitIds: [3], kind: 'deliver', points: [point], resource: 'wood', then: [{ kind: 'deliver', points: [], buildingId: 5 }] } },
  { t: 'cmd', spec: { unitIds: [3], kind: 'none', points: [], land: true, pigeon: true } },
  { t: 'train', buildingId: 5, kind: 'cannonTower' }, { t: 'train', buildingId: 5, kind: 'fortress' }, { t: 'train', buildingId: 5, kind: 'castle' }, { t: 'cancelTrain', buildingId: 5, index: 0 }, { t: 'cancelBuild', buildingId: 5 }, { t: 'repeat', buildingId: 5, on: true }, { t: 'repeat', buildingId: 5, on: false }, { t: 'towerAim', buildingId: 5, at: { x: 12.5, y: 7 } }, { t: 'towerAim', buildingId: 5, at: null }, { t: 'release', unitId: 4 }, { t: 'openSketch', unitId: 4 }, { t: 'openLetter', unitId: 4 },
  { t: 'forgeSketch', unitId: 4, edits: [{ type: 'terrain', tile: 136 * 136 - 1, value: T.UNKNOWN }, { type: 'addMark', kind: 'giant', x: 135.9, y: 0 }, { type: 'removeMark', id: 3 },
    { type: 'addBuilding', kind: 'main', x: 4, y: 5 }, { type: 'addBuilding', kind: 'fortress', x: 10, y: 10 }, { type: 'addBuilding', kind: 'castle', x: 15, y: 15 }, { type: 'removeBuilding', id: 8 }] },
  { t: 'forgeLetter', unitId: 4, letter: { kind: 'stop', at: null, stance: 'fireAtWill' } }, { t: 'forgeLetter', unitId: 4, letter: { kind: 'move', at: point } },
  { t: 'forgeLetter', unitId: 4, letter: { kind: 'move', at: point, recipients: [7, 900, 1_000_001] } },
];

describe('selaimen viestit', () => {
  it('oikeat viestit säilyvät muuttumattomina', () => { for (const m of GOOD) expect(parse(m)).toEqual(m); });

  it('tuntemattomat kentät, kuten vanhan version voimakkuus, jäävät pois', () => {
    expect(parse({ t: 'ready', ready: true, admin: true })).toEqual({ t: 'ready', ready: true });
    const m = parseClientMessage('{"t":"cmd","spec":{"unitIds":[1],"kind":"stop","points":[],"strength":1,"__proto__":{"x":1},"gold":999}}');
    expect(m).toEqual({ t: 'cmd', spec: { unitIds: [1], kind: 'stop', points: [] } });
    expect(({} as { x?: number }).x).toBeUndefined();
  });

  it('väärä muoto hylätään', () => {
    const many = (n: number, v: unknown) => Array.from({ length: n }, () => v);
    const edit = (e: unknown) => ({ t: 'forgeSketch', unitId: 1, edits: [e] });
    const bad: unknown[] = [
      null, 1, 'x', [], {}, { t: 'toString' }, { t: '__proto__' }, { t: 'start' }, { t: 'create' }, { t: 'create', name: 'A', faction: 'orc' }, { t: 'create', name: 'A', faction: 'brute', mapSize: 'giant' }, { t: 'create', name: 'x'.repeat(500), faction: 'brute' },
      { t: 'join', code: 5, name: 'A', faction: 'brute' }, { t: 'speed', speed: 100 }, { t: 'speed', speed: '1' }, { t: 'mapSize', mapSize: 'giant' }, { t: 'mapKind', mapKind: 'islands' }, { t: 'mapKind' }, { t: 'create', name: 'A', faction: 'brute', mapKind: 'sea' }, { t: 'teamSpawn', teamSpawn: 'ffa' }, { t: 'seat', seat: 6 }, { t: 'seat', seat: -1 }, { t: 'ready', ready: 1 },
      { t: 'spectator', spectator: { omniscient: 1, own: true, follow: true } }, { t: 'spectate', mode: 'free' }, { t: 'spectate', mode: 'follow', target: 6 },
      { t: 'cmd' }, cmd({ unitIds: 'kaikki' }), cmd({ unitIds: [1.5] }), cmd({ unitIds: [-1] }), cmd({ unitIds: [null] }), cmd({ unitIds: many(LIMITS.units + 1, 1) }), cmd({ kind: 'win' }), cmd({ kind: 'constructor' }),
      cmd({ points: [null] }), cmd({ points: [{ x: 1 }] }), cmd({ points: [{ x: '1', y: 1 }] }), cmd({ points: [{ x: 1e9, y: 1 }] }), cmd({ points: many(LIMITS.places + 1, point) }), cmd({ kind: 'build', building: 'wall', points: many(LIMITS.points + 1, point) }), cmd({ then: [{ kind: 'move', points: many(LIMITS.places + 1, point) }] }), cmd({ points: { length: 1 } }),
      cmd({ stance: 'kiltti' }), cmd({ fight: 'yes' }), cmd({ fight: null }), cmd({ shieldWall: 1 }), cmd({ shieldWall: null }), cmd({ first: 1 }), cmd({ unqueue: { building: 'orc', x: 1, y: 1 } }), cmd({ unqueue: { building: 'farm', x: 1.5, y: 1 } }), cmd({ unqueue: { building: 'farm', x: -1, y: 1 } }), cmd({ building: 'toString' }), cmd({ looks: 'lohikäärme' }), cmd({ spell: 'tuli' }),
      cmd({ then: {} }), cmd({ then: [{ kind: 'stop', points: [] }] }), cmd({ then: [{ kind: 'move', points: [{ x: null, y: 1 }] }] }),
      cmd({ then: many(LIMITS.steps + 1, { kind: 'move', points: [point] }) }),
      cmd({ line: 'viiva' }), cmd({ line: [null] }), cmd({ line: [{ x: 1 }] }), cmd({ line: [{ x: 1e9, y: 1 }] }), cmd({ line: many(LIMITS.points + 1, point) }),
      cmd({ then: [{ kind: 'move', points: [point], line: [{ x: 'bad', y: 1 }] }] }),
      cmd({ then: [{ kind: 'attack', points: [point], line: many(LIMITS.points + 1, point) }] }),
      { t: 'train', buildingId: 1, kind: 'commander' }, { t: 'train', buildingId: '1', kind: 'worker' }, { t: 'cancelTrain', buildingId: 1, index: -1 }, { t: 'cancelBuild', buildingId: -1 }, { t: 'repeat', buildingId: 1, on: 'yes' }, { t: 'repeat', buildingId: 1 }, { t: 'repeat', buildingId: -1, on: true },
      { t: 'towerAim', buildingId: 1 }, { t: 'towerAim', buildingId: 1, at: { x: 1 } }, { t: 'towerAim', buildingId: 1, at: { x: 1e9, y: 1 } }, { t: 'towerAim', buildingId: -1, at: null },
      edit({ type: 'terrain', tile: MAX_MAP_SIZE * MAX_MAP_SIZE, value: 0 }), edit({ type: 'terrain', tile: 1, value: T.MINE }), edit({ type: 'terrain', tile: 1.5, value: 0 }), edit({ type: 'addMark', kind: 'x', x: 1, y: 1 }),
      edit({ type: 'addMark', kind: 'scout', x: MAX_MAP_SIZE, y: 1 }), edit({ type: 'addBuilding', kind: 'scout', x: 1, y: 1 }), edit({ type: 'removeMark' }), edit({ type: 'delete', id: 1 }), edit(null),
      { t: 'forgeSketch', unitId: 1, edits: many(LIMITS.edits + 1, { type: 'removeMark', id: 1 }) },
      { t: 'forgeLetter', unitId: 1, letter: { kind: 'build', at: null } }, { t: 'forgeLetter', unitId: 1, letter: { kind: 'move' } },
      ...[[], [1, 1], [1.5], [-1], ['1'], 'kaikki', null, many(LIMITS.units + 1, 1).map((_, i) => i)].map((recipients) => ({ t: 'forgeLetter', unitId: 1, letter: { kind: 'stop', at: null, recipients } })),
    ];
    for (const m of bad) expect(parse(m), JSON.stringify(m)?.slice(0, 100)).toBeNull();
    for (const raw of ['', '{', 'undefined', '{"t":"cmd","spec":{"unitIds":[1],"kind":"move","points":[{"x":1e999,"y":1}]}}', 'x'.repeat(LIMITS.message + 1)]) expect(parseClientMessage(raw)).toBeNull();
  });

  it('satunnaisesti rikottu viesti ei koskaan heitä virhettä', () => {
    let seed = 7;
    const rnd = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
    const junk = [null, -1, 1e308, '', 'move', [], {}, [[]], true, { x: 1, y: 1 }, { t: 'cmd' }];
    const spoil = (v: unknown): unknown => {
      if (rnd(6) === 0) return junk[rnd(junk.length)];
      if (Array.isArray(v)) return v.map(spoil);
      return typeof v === 'object' && v ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 't' ? x : spoil(x)])) : v;
    };
    for (let i = 0; i < 4000; i++) {
      const raw = JSON.stringify(spoil(GOOD[rnd(GOOD.length)])) ?? '';
      expect(() => parseClientMessage(raw)).not.toThrow();
      expect(() => parseClientMessage(raw.slice(0, rnd(raw.length + 1)))).not.toThrow();
    }
  });

  it('nimi, koodi ja chat siistitään', () => {
    expect(parse({ t: 'name', name: '  A\u0000\n‮ino   K ' })).toEqual({ t: 'name', name: 'A ino K' });
    expect(parse({ t: 'name', name: ' \n ' })).toEqual({ t: 'name', name: 'Pelaaja' });
    expect(parse({ t: 'join', code: ' abc-de ', name: 'x'.repeat(40), faction: 'brute' })).toEqual({ t: 'join', code: 'ABCDE', name: 'x'.repeat(LIMITS.name), faction: 'brute' });
  });

  it('palvelimen tuntematon viesti ohitetaan', () => {
    expect(parseServerMessage('{"t":"ping"}')).toEqual({ t: 'ping' });
    for (const raw of ['', 'null', '[]', '{"t":"valueOf"}', '{"t":3}']) expect(parseServerMessage(raw)).toBeNull();
  });
});

describe('tuotannon ja toiston viestit', () => {
  it('määrä, lajin peruminen, tuotantotila, kiintiö ja yksikön toisto kulkevat läpi', () => {
    const good: ClientMessage[] = [
      { t: 'train', buildingId: 5, kind: 'archer', count: 5 }, { t: 'train', buildingId: 5, kind: 'archer', count: 99 },
      { t: 'cancelTrainKind', buildingId: 5, kind: 'archer' }, { t: 'cancelTrainKind', buildingId: 5, kind: 'weapons', count: 5 },
      { t: 'prodMode', buildingId: 5, mode: 'quota' }, { t: 'prodMode', buildingId: 5, mode: 'queue' },
      { t: 'quota', buildingId: 5, kind: 'swordsman', target: 0 }, { t: 'quota', buildingId: 5, kind: 'swordsman', target: 99 },
      { t: 'cmd', spec: { unitIds: [1], kind: 'none', points: [], repeat: true } },
      { t: 'cmd', spec: { unitIds: [1], kind: 'cast', points: [], spell: 'heal', targetId: 3 } },
    ];
    for (const m of good) expect(parse(m)).toEqual(m);
  });

  it('väärät arvot hylätään', () => {
    const bad: unknown[] = [
      { t: 'train', buildingId: 5, kind: 'archer', count: 0 }, { t: 'train', buildingId: 5, kind: 'archer', count: 100 }, { t: 'train', buildingId: 5, kind: 'archer', count: 1.5 },
      { t: 'cancelTrainKind', buildingId: 5 }, { t: 'cancelTrainKind', buildingId: 5, kind: 'lohikäärme' }, { t: 'cancelTrainKind', buildingId: 5, kind: 'archer', count: -1 },
      { t: 'prodMode', buildingId: 5, mode: 'auto' }, { t: 'prodMode', buildingId: 5 }, { t: 'prodMode', buildingId: -1, mode: 'quota' },
      { t: 'quota', buildingId: 5, kind: 'swordsman', target: 100 }, { t: 'quota', buildingId: 5, kind: 'swordsman', target: -1 }, { t: 'quota', buildingId: 5, kind: 'swordsman', target: 2.5 },
      { t: 'quota', buildingId: 5, kind: 'weapons', target: 1 }, { t: 'quota', buildingId: 5, target: 1 },
      cmd({ repeat: 'yes' }), cmd({ spell: 'veil' }),
    ];
    for (const m of bad) expect(parse(m), JSON.stringify(m)).toBeNull();
  });
});
