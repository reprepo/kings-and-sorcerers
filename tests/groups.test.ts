import { describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import type { BuildingKind, BuildingView, OwnView, UnitKind } from '../src/sim/types';
import {
  groupTooltip, isGroupSelected, leadUnitKind, pruneGroups, resolveGroups,
  type ControlGroup,
} from '../src/ui/groups';

const unit = (id: number, kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false,
  returnHome: false, repeat: false, job: null, carrying: null, followId: null, live: true, seenAt: 0,
  missing: false, awaiting: false, queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null,
  ...o,
});

const building = (id: number, kind: BuildingKind, o: Partial<BuildingView> = {}): BuildingView => ({
  id, kind, x: 12, y: 12, size: 2, hp: 400, maxHp: 400, progress: 1, builders: 0, queue: [],
  ...o,
});

describe('leadUnitKind', () => {
  it('returns null for empty list', () => {
    expect(leadUnitKind([])).toBeNull();
  });

  it('prioritizes commander over minicommander and larger squads', () => {
    const units = [
      unit(1, 'archer'), unit(2, 'archer'), unit(3, 'archer'),
      unit(4, 'minicommander'), unit(5, 'commander'),
    ];
    expect(leadUnitKind(units)).toBe('commander');
  });

  it('prioritizes minicommander when commander is absent', () => {
    const units = [
      unit(1, 'swordsman'), unit(2, 'swordsman'), unit(3, 'swordsman'),
      unit(4, 'minicommander'),
    ];
    expect(leadUnitKind(units)).toBe('minicommander');
  });

  it('chooses the most numerous unit kind', () => {
    const units = [
      unit(1, 'swordsman'), unit(2, 'archer'), unit(3, 'archer'), unit(4, 'archer'), unit(5, 'worker'),
    ];
    expect(leadUnitKind(units)).toBe('archer');
  });

  it('breaks ties deterministically using KIND_ORDER', () => {
    const units = [unit(1, 'worker'), unit(2, 'archer'), unit(3, 'swordsman')];
    expect(leadUnitKind(units)).toBe('swordsman');
  });
});

describe('pruneGroups', () => {
  it('prunes dead units, keeps distant alive units, and deletes emptied groups', () => {
    const own = [unit(1, 'swordsman'), unit(3, 'archer', { live: false })];
    const groups = new Map<number, ControlGroup>([
      [1, { kind: 'units', ids: [1, 2, 3, 1] }],
      [2, { kind: 'units', ids: [99, 100] }],
    ]);

    expect(pruneGroups(groups, own, [])).toBe(true);
    expect(groups.get(1)).toEqual({ kind: 'units', ids: [1, 3] });
    expect(groups.has(2)).toBe(false);
    expect(pruneGroups(groups, own, [])).toBe(false);
  });

  it('deletes destroyed building groups and preserves upgraded buildings by ID', () => {
    const groups = new Map<number, ControlGroup>([
      [4, { kind: 'building', ids: [10] }],
      [5, { kind: 'building', ids: [11] }],
    ]);

    // Building 10 upgraded from main -> fortress (same ID), building 11 destroyed
    const buildings = [building(10, 'fortress')];
    expect(pruneGroups(groups, [], buildings)).toBe(true);
    expect(groups.get(4)).toEqual({ kind: 'building', ids: [10] });
    expect(groups.has(5)).toBe(false);
    expect(pruneGroups(groups, [], buildings)).toBe(false);
  });
});

describe('isGroupSelected', () => {
  it('highlights unit groups when all live units are selected (including combined shift selections)', () => {
    const g: ControlGroup = { kind: 'units', ids: [1, 2] };
    expect(isGroupSelected(g, [1, 2], new Set([1, 2]), [])).toBe(true);
    expect(isGroupSelected(g, [1, 2], new Set([1, 2, 3]), [])).toBe(true);
    expect(isGroupSelected(g, [1, 2], new Set([1]), [])).toBe(false);
    expect(isGroupSelected(g, [], new Set([1, 2]), [])).toBe(false);
    expect(isGroupSelected(g, [1, 2], new Set([1, 2]), [50])).toBe(false);
  });

  it('highlights building groups only when its buildings are selected', () => {
    const g: ControlGroup = { kind: 'building', ids: [50] };
    expect(isGroupSelected(g, [50], new Set(), [50])).toBe(true);
    expect(isGroupSelected(g, [50], new Set(), [51])).toBe(false);
    expect(isGroupSelected(g, [50], new Set([1]), [])).toBe(false);
  });
});

describe('resolveGroups', () => {
  it('returns only active groups 1..9 in ascending numeric order with live state', () => {
    const own = [
      unit(1, 'commander'),
      unit(2, 'swordsman'),
      unit(3, 'archer'),
      unit(4, 'archer'),
    ];
    const buildings = [
      building(10, 'barracks', { queue: [{ kind: 'swordsman', progress: 0.45 }, { kind: 'archer', progress: 0 }] }),
      building(11, 'castle', { progress: 1 }),
      building(12, 'workshop', { progress: 0.6 }),
    ];
    const groups = new Map<number, ControlGroup>([
      [9, { kind: 'building', ids: [12] }],
      [5, { kind: 'building', ids: [10] }],
      [2, { kind: 'units', ids: [3, 4, 999] }],
      [1, { kind: 'units', ids: [1, 2] }],
      [7, { kind: 'building', ids: [404] }], // destroyed
      [3, { kind: 'units', ids: [888] }], // all dead
    ]);

    const resolved = resolveGroups(groups, own, buildings, new Set([3, 4]), []);
    expect(resolved.map((g) => g.key)).toEqual([1, 2, 5, 9]);

    expect(resolved[0]).toEqual({
      key: 1, kind: 'units', ids: [1, 2], count: 2, leadKind: 'commander', mixed: true, selected: false,
    });
    expect(resolved[1]).toEqual({
      key: 2, kind: 'units', ids: [3, 4], count: 2, leadKind: 'archer', mixed: false, selected: true,
    });
    expect(resolved[2]).toEqual({
      key: 5, kind: 'building', ids: [10], buildingKind: 'barracks', progress: 1, queueLength: 2, queueProgress: 0.45, selected: false,
    });
    expect(resolved[3]).toEqual({
      key: 9, kind: 'building', ids: [12], buildingKind: 'workshop', progress: 0.6, queueLength: 0, queueProgress: 0, selected: false,
    });
  });

  it('tracks building kind changes across upgrades when ID is preserved', () => {
    const groups = new Map<number, ControlGroup>([[4, { kind: 'building', ids: [10] }]]);

    const before = resolveGroups(groups, [], [building(10, 'main')], new Set(), [10]);
    expect(before[0]).toMatchObject({ key: 4, kind: 'building', ids: [10], buildingKind: 'main', selected: true });

    const afterFortress = resolveGroups(groups, [], [building(10, 'fortress')], new Set(), [10]);
    expect(afterFortress[0]).toMatchObject({ key: 4, kind: 'building', ids: [10], buildingKind: 'fortress', selected: true });

    const afterCastle = resolveGroups(groups, [], [building(10, 'castle')], new Set(), []);
    expect(afterCastle[0]).toMatchObject({ key: 4, kind: 'building', ids: [10], buildingKind: 'castle', selected: false });
  });
});

describe('groupTooltip', () => {
  it('formats English and Finnish tooltips for units and buildings', () => {
    const [uGroup, bGroup] = resolveGroups(
      new Map<number, ControlGroup>([
        [1, { kind: 'units', ids: [1, 2] }],
        [4, { kind: 'building', ids: [10] }],
      ]),
      [unit(1, 'archer'), unit(2, 'archer')],
      [building(10, 'barracks', { queue: [{ kind: 'swordsman', progress: 0.5 }] })],
      new Set(),
      [],
    );

    setLang('en');
    expect(groupTooltip(uGroup!)).toContain('Group 1: 2 archers');
    expect(groupTooltip(uGroup!)).toContain('Click: select · Double-click: center · Right-click: clear');
    expect(groupTooltip(bGroup!)).toContain('Group 4: Barracks (1 in queue)');

    setLang('fi');
    expect(groupTooltip(uGroup!)).toContain('Ryhmä 1: 2 jousimiestä');
    expect(groupTooltip(uGroup!)).toContain('Klikkaa: valitse · Kaksoisklikkaa: keskitä · Oikea klikkaus: tyhjennä');
    expect(groupTooltip(bGroup!)).toContain('Ryhmä 4: Parakit (1 jonossa)');

    setLang(DEFAULT_LANG);
  });
});
