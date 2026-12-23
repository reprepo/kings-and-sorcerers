// Rakennusten ulkoasussa näkyvät kehitykset ja liikkuvat osat.
import { describe, expect, it } from 'vitest';
import { drawLife, type Living } from '../src/render/building-life';
import { artNames, buildingArt, defOf, PATCHES, type ArtName } from '../src/render/art';
import type { Stamps } from '../src/render/stamps';
import { paleTint } from '../src/render/tint';
import { BUILDINGS, GEAR_RESEARCH, gearOf, NO_UPGRADES } from '../src/sim/data';
import type { BuildingKind, Faction } from '../src/sim/types';
import { pack, unpack } from '../src/net/codec';
import { arena, FOUR } from './arena';

const names = new Set<ArtName>(artNames());
/** Kerää piirretyt kuvat. */
function drawn(kind: BuildingKind, faction: Faction, over: Partial<Living> = {}, now = 1234): { name: ArtName; x: number; y: number; scale: number; tint: number; pale: boolean }[] {
  const out: { name: ArtName; x: number; y: number; scale: number; tint: number; pale: boolean }[] = [];
  const fx = { pale: false, put: (name: ArtName, x: number, y: number, scale = 1, _a = 1, _r = 0, tint = 0xffffff) => out.push({ name, x, y, scale, tint, pale: fx.pale }) } as unknown as Stamps;
  const b: Living = { id: 5, kind, faction, enemy: false, mask: 0, gear: 0, winter: false, face: 1, alpha: 1, pale: false, ...over };
  drawLife(fx, b, buildingArt(kind, 'done', 'colour', b.enemy, faction, b.mask, b.dock), now);
  return out;
}
const kinds = Object.keys(BUILDINGS) as BuildingKind[], every = { ...NO_UPGRADES, weapons: 3, armor: 2, siege: 1, bows: 2, arrows: 3 };

describe('rakennusten elämä', () => {
  it.each(['noble', 'brute'] as const)('%s: jokaisella rakennuksella muuria lukuun ottamatta on liikkuvia osia, ja kaikki kuvat ovat olemassa', (faction) => {
    for (const kind of kinds) for (const dock of kind === 'shipyard' ? (['e', 's', 'n', 'w'] as const) : [undefined]) {
      const gear = gearOf(kind, every, GEAR_RESEARCH), seen = [0, 700, 2900, 5100].flatMap((now) => drawn(kind, faction, { gear, dock }, now));
      if (kind === 'wall') expect(seen).toHaveLength(0); else expect(seen.length, kind).toBeGreaterThan(0);
      for (const s of seen) { expect(names.has(s.name), `${kind}: ${s.name}`).toBe(true); expect(Number.isFinite(s.x + s.y + s.scale)).toBe(true); }
      const at = (now: number): string => JSON.stringify(drawn(kind, faction, { gear, dock }, now));
      if (kind !== 'wall') expect(new Set([0, 130, 410, 777].map(at)).size, `${kind} liikkuu`).toBeGreaterThan(1);
    }
  });
  it('leikattu kohta osuu täsmälleen samaan paikkaan ja mittakaavaan kuin rakennuksen kuva', () => {
    for (const [name, p] of Object.entries(PATCHES)) {
      const house = defOf(buildingArt(p.kind, 'done', 'colour', false, p.faction))!, s = drawn(p.kind, p.faction).find((q) => q.name.startsWith(`life.${name}.`))!;
      expect(s.scale).toBeCloseTo(1); expect(s.x).toBeCloseTo(((p.at[0] - house.ax * house.w) * house.tiles) / house.w); expect(s.y).toBeCloseTo(((p.at[1] - house.ay * house.h) * house.tiles) / house.w);
    }
  });
  it('lippu on omistajan värissä, ja talvella pelto ei huoju', () => {
    const flag = (over: Partial<Living>): number => drawn('barracks', 'noble', over).find((s) => s.name.startsWith('life.flag.'))!.tint;
    expect(flag({})).toBe(0x3465a8); expect(flag({ enemy: true })).toBe(0xb23a2c); expect(flag({ color: 3 })).not.toBe(0x3465a8);
    expect(drawn('farm', 'noble').some((s) => s.name.startsWith('life.field.'))).toBe(true);
    expect(drawn('farm', 'noble', { winter: true }).some((s) => s.name.startsWith('life.field.'))).toBe(false);
  });
  it('liittolaisen rakennuksen liikkuvat osat ja lippu ovat yhtä vaaleat kuin rakennuksen kuva', () => {
    const all = (['stable', 'blacksmith', 'lumberMill', 'workshop', 'farm'] as const).flatMap((kind) => drawn(kind, 'noble', { pale: true, gear: gearOf(kind, every) }));
    const parts = all.filter((s) => s.name.startsWith('life.')), light = all.filter((s) => !s.name.startsWith('life.'));
    expect(parts.length).toBeGreaterThan(8); expect(parts.every((s) => s.pale)).toBe(true); expect(light.some((s) => s.pale)).toBe(false); // valo ja kipinät ennallaan
    expect(parts.find((s) => s.name.startsWith('life.flag.'))!.tint).toBe(paleTint(0x3465a8));
    expect(drawn('stable', 'noble').some((s) => s.pale)).toBe(false);
  });
  it('jokainen kehitys tuo pihalle oman lisänsä tason mukaan', () => {
    const extra = (kind: BuildingKind, gear: number): string[] => drawn(kind, 'noble', { gear }).map((s) => s.name).filter((n) => /^life\.(gear|lore)/.test(n));
    expect(extra('blacksmith', 0)).toEqual([]);
    expect(extra('blacksmith', gearOf('blacksmith', every))).toEqual(['life.gear.weapons.3', 'life.gear.armor.2', 'life.gear.siege.1']);
    expect(extra('lumberMill', gearOf('lumberMill', every))).toEqual(['life.gear.bows.2', 'life.gear.arrows.3']);
    expect(extra('knowledgeTower', gearOf('knowledgeTower', every, ['beasts']))).toEqual(['life.lore.beasts']);
    expect(gearOf('barracks', every, GEAR_RESEARCH)).toBe(0);
  });
  it('kehitystieto säilyy verkon yli', () => { expect(unpack(pack({ id: 1, gear: 57 }))).toEqual({ id: 1, gear: 57 }); });
});

describe('kehitykset näkymässä', () => {
  it('vihollisen kehitys näkyy vain näkökentässä olevasta valmiista rakennuksesta, eikä kartan merkintä kerro sitä', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR.slice(0, 2) });
    const near = a.raise('blacksmith', 22, 18, 1);
    a.raise('blacksmith', 60, 60, 1);
    a.put(0, 'swordsman', 20, 19);
    a.foe.upgrades.weapons = 2;
    a.run(10);
    const seen = a.view().enemyBuildings;
    expect(seen.map((b) => [b.id, b.gear])).toEqual([[near.id, 2]]);
    for (const m of a.view().chart.buildings.values()) expect(m).not.toHaveProperty('gear');
    near.progress = 0.8;
    a.run(10);
    expect(a.view().enemyBuildings[0]).not.toHaveProperty('gear');
  });
  it('oma ja liittolaisen rakennus kertovat omistajansa kehitykset', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const mine = a.raise('lumberMill', 22, 18), theirs = a.raise('knowledgeTower', 22, 50, 2);
    a.me.upgrades.arrows = 1; a.w.players[2]!.research.push('beasts');
    a.run(10);
    expect(a.view().buildings.find((b) => b.id === mine.id)!.gear).toBe(gearOf('lumberMill', a.me.upgrades));
    expect(a.view().allyBuildings.find((b) => b.id === theirs.id)!.gear).toBe(2);
    expect(a.view().buildings.find((b) => b.kind === 'main')).not.toHaveProperty('gear');
  });
});
