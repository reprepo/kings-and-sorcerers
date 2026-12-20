// Kaatuneiden kuvat: jokaisella ruumiin jättävällä joukolla on oma kaatunut hahmonsa kummallakin puolella ja lumipeite talveksi.
import { describe, expect, it } from 'vitest';
import { artNames, FALLEN_KINDS, fallenArt, type ArtName } from '../src/render/art';
import { corpseView, leavesCorpse } from '../src/sim/corpses';
import { TPS, type Faction, type PlayerId, type Team, type UnitKind } from '../src/sim/types';
import { TRAINING } from '../src/sim/data';
import { STATS } from '../src/sim/units';
import type { World } from '../src/sim/world';

describe('kaatuneiden kuvat', () => {
  it('jokaisella ruumiin jättävällä joukolla on kuva puolella, jolla se voi olla', () => {
    const names = new Set<ArtName>(artNames()), kinds = (Object.keys(STATS) as UnitKind[]).filter(leavesCorpse);
    expect([...FALLEN_KINDS].sort()).toEqual(kinds.sort());
    const missing: string[] = [];
    for (const kind of kinds) for (const f of ['brute', 'noble'] as Faction[]) {
      const only = (TRAINING as Partial<Record<UnitKind, { faction?: Faction }>>)[kind]?.faction;
      if (only && only !== f) continue;
      for (const side of ['own', 'enemy', 'snow'] as const) if (!names.has(fallenArt(kind, f, side))) missing.push(fallenArt(kind, f, side));
    }
    expect(missing).toEqual([]);
  });

  it('ruumis kertoo puolensa vain, kun pelaajia on yli kaksi', () => {
    const view = (teams: Team[], factions: Faction[], owner: number) => {
      const w = { players: teams.map((team, i) => ({ team, faction: factions[i] })), colored: teams.length > 2 } as unknown as World;
      return corpseView(w, 0, { id: 1, kind: 'swordsman', owner: owner as PlayerId, x: 5, y: 5, tick: 0, until: 60 * TPS, courier: null, sketch: null });
    };
    expect([view([0, 1], ['brute', 'noble'], 1).team, view([0, 1], ['brute', 'noble'], 1).faction]).toEqual([1, undefined]);
    expect(view([0, 0, 1, 1], ['brute', 'noble', 'brute', 'noble'], 1)).toMatchObject({ team: 0, faction: 'noble' });
    expect(view([0, 0, 1, 1], ['brute', 'noble', 'brute', 'noble'], 2)).toMatchObject({ team: 1, faction: 'brute' });
  });
});
