// Pikanäppäinkartan muotoilu, ristiriidattomuus kaikissa konteksteissa ja yhdenmukaisuus i18n-tekstien kanssa.
import { describe, expect, it } from 'vitest';
import { STANCE_LABELS_EN, STANCE_LABELS_FI } from '../src/i18n';
import { BUILDINGS, canAimTower, canRally, spellsOf } from '../src/sim/data';
import type { BuildingKind, Faction, Stance } from '../src/sim/types';
import { STANCES } from '../src/ui/logic';
import { BUILD_GROUPS, productsOf } from '../src/ui/economy';
import {
  AUTOCAST_KEYS, BUILDING_ACTION_KEYS, PROMOTE_KEY, BUILD_KEYS, BUILD_TAB_KEYS, COMBAT_KEYS, CARRIER_KEYS, GLOBAL_KEYS, QUICK_KEYS, SPECIAL_KEYS, SPELL_KEYS, STANCE_KEYS, TOWER_KEYS, UNIT_KEYS, WORKER_KEYS,
  productKey, withKey,
} from '../src/ui/hotkeys';

/** Tarkistaa, että jokainen näppäin on epätyhjä, pienillä kirjaimilla ja täysin yksilöllinen kontekstin sisällä. */
function assertUniqueKeys(context: string, entries: [label: string, key: string | undefined][]): void {
  const seen = new Map<string, string>();
  for (const [label, key] of entries) {
    expect(key, `${context}: ${label} puuttuu pikanäppäin`).toBeTruthy();
    const k = key!.toLowerCase();
    expect(k, `${context}: ${label} pitää olla pienillä kirjaimilla`).toBe(key);
    const prev = seen.get(k);
    expect(prev, `${context}: näppäin "${k}" törmää kohteiden "${prev}" ja "${label}" välillä`).toBeUndefined();
    seen.set(k, label);
  }
}

describe('withKey-muotoilu', () => {
  it('muotoilee pikanäppäimen sulkeisiin pienillä kirjaimilla', () => {
    expect(withKey('Sorcerer', 'o')).toBe('Sorcerer (o)');
    expect(withKey('Farm', 'f')).toBe('Farm (f)');
    expect(withKey('Select similar', 'q')).toBe('Select similar (q)');
    expect(withKey('King', 'f1')).toBe('King (f1)');
    expect(withKey('Pause', 'P')).toBe('Pause (p)');
    expect(withKey('Menu', 'Esc')).toBe('Menu (esc)');
  });

  it('palauttaa nimen sellaisenaan, kun pikanäppäin puuttuu', () => {
    expect(withKey('Quit')).toBe('Quit');
    expect(withKey('Quit', undefined)).toBe('Quit');
    expect(withKey('Quit', null)).toBe('Quit');
    expect(withKey('Quit', '')).toBe('Quit');
  });
});

describe('käyttäjän pyytämät sidonnat', () => {
  it('sisältää oikeat sidonnat pyydetyille toiminnoille', () => {
    expect(productKey('manaFountain', 'sorcerer')).toBe('o');
    expect(BUILD_KEYS.farm).toBe('f');
    expect(UNIT_KEYS.selectSimilar).toBe('q');
    expect(UNIT_KEYS.follow).toBe('o');
    expect(BUILDING_ACTION_KEYS.rally).toBe('r');
    expect(BUILDING_ACTION_KEYS.prodMode).toBe('q');
    expect(SPELL_KEYS.heal).toBe('y');
    expect(SPELL_KEYS.cloak).toBe('v');
    expect(BUILD_TAB_KEYS).toEqual(['z', 'x', 'v']);
    expect(QUICK_KEYS).toEqual({ king: 'f1', commanders: 'f2', soldiers: 'f3', idleWorker: 'f4', idleScout: 'f5' });
  });

  it('A hyökkää kohteeseen tai alueelle, G ampuu maapisteeseen ja väärennys siirtyi G:ltä Z:lle', () => {
    expect(COMBAT_KEYS.attack).toBe('a');
    expect(COMBAT_KEYS.ground).toBe('g');
    expect(COMBAT_KEYS.forge).toBe('z');
    expect(TOWER_KEYS).toEqual({ ground: 'g', stop: 's' });
    // Velhon näkymättömyys on V, joten väärennys ei voi olla V (hallitun voi valita velhon kanssa).
    expect(COMBAT_KEYS.forge).not.toBe(SPELL_KEYS.cloak);
  });

  it('BAR-tyyli: L kiertää tulitilaa, D pitää paikan, P partioi ja tauko on Pause-näppäimessä', () => {
    expect(STANCE_KEYS).toEqual({ cycle: 'l', hold: 'd' });
    expect(UNIT_KEYS.patrol).toBe('p');
    expect(GLOBAL_KEYS.pause).toBe('pause');
    // W ja K eivät enää ole käytöstiloja: W on työläisten puunhaku.
    expect(Object.values(STANCE_KEYS)).not.toContain('w');
    expect(Object.values(STANCE_KEYS)).not.toContain('k');
  });
});

describe('ristiriidattomuus kaikissa konteksteissa', () => {
  const FACTIONS: readonly Faction[] = ['noble', 'brute'];
  const ALL_BUILDINGS = Object.keys(BUILDINGS) as BuildingKind[];

  it('rakennuspaneeli: yksikään tuote-, rally- tai globaali näppäin ei törmää yhdelläkään rakennuksella tai factionilla', () => {
    for (const faction of FACTIONS) {
      for (const b of ALL_BUILDINGS) {
        const entries: [string, string | undefined][] = [
          ['global.pause', GLOBAL_KEYS.pause],
          ['building.cancelBuild', BUILDING_ACTION_KEYS.cancelBuild],
        ];
        if (canAimTower(b)) {
          entries.push(['tower.ground', TOWER_KEYS.ground]);
          entries.push(['tower.stop', TOWER_KEYS.stop]);
        }
        if (canRally(b)) {
          entries.push(['building.rally', BUILDING_ACTION_KEYS.rally]);
          entries.push(['building.clearRally', BUILDING_ACTION_KEYS.clearRally]);
          entries.push(['building.prodMode', BUILDING_ACTION_KEYS.prodMode]);
        }
        if (b === 'manaFountain') entries.push(['building.promote', PROMOTE_KEY]);
        for (const p of productsOf(b, faction)) {
          entries.push([`product.${p}`, productKey(b, p)]);
        }
        assertUniqueKeys(`building(${b}, ${faction})`, entries);
      }
    }
  });

  it('rakentajatila (työläiset): yksikään näppäin ei törmää millään kolmesta rakennusvälilehdestä', () => {
    const base: [string, string][] = [
      ['global.pause', GLOBAL_KEYS.pause],
      ...Object.entries(UNIT_KEYS).map(([k, v]): [string, string] => [`unit.${k}`, v]),
      ...Object.entries(WORKER_KEYS).map(([k, v]): [string, string] => [`worker.${k}`, v]),
      ...BUILD_TAB_KEYS.map((v, i): [string, string] => [`tab.${i}`, v]),
      ['auto.repair', AUTOCAST_KEYS.repair.label.toLowerCase()],
    ];
    BUILD_GROUPS.forEach((group, i) => {
      const entries: [string, string | undefined][] = [
        ...base,
        ...group.kinds.map((k): [string, string | undefined] => [`build.${k}`, BUILD_KEYS[k]]),
      ];
      assertUniqueKeys(`builder(tab ${i})`, entries);
    });
  });

  it('kuningas yksin: rakentamisen ja taistelun näppäimet eivät törmää keskenään', () => {
    const entries: [string, string | undefined][] = [
      ['global.pause', GLOBAL_KEYS.pause],
      ...Object.entries(UNIT_KEYS).map(([k, v]): [string, string] => [`unit.${k}`, v]),
      ['combat.attack', COMBAT_KEYS.attack],
      ['combat.fight', COMBAT_KEYS.fight],
      ...Object.entries(STANCE_KEYS).map(([k, v]): [string, string] => [`stance.${k}`, v]),
      ['worker.assist', WORKER_KEYS.assist],
      ['worker.repair', WORKER_KEYS.repair],
      ['auto.repair', AUTOCAST_KEYS.repair.label.toLowerCase()],
      ['build.main', BUILD_KEYS.main],
    ];
    assertUniqueKeys('king-only', entries);
  });

  it('taistelu- ja sekatila (sotilaat, velho, M.O.L.E, hallitut): kaikki näppäimet ovat keskenään yksilöllisiä', () => {
    // Säävelho on vain Noblella ja manaaja vain Brutella, joten niiden loitsut eivät ole koskaan samassa valinnassa.
    for (const own of ['weatherMage', 'necromancer'] as const) {
      const spells = [...spellsOf('sorcerer'), ...spellsOf(own)];
      const entries: [string, string | undefined][] = [
      ['global.pause', GLOBAL_KEYS.pause],
      ...Object.entries(UNIT_KEYS).map(([k, v]): [string, string] => [`unit.${k}`, v]),
      ...Object.entries(COMBAT_KEYS).map(([k, v]): [string, string] => [`combat.${k}`, v]),
      ...Object.entries(STANCE_KEYS).map(([k, v]): [string, string] => [`stance.${k}`, v]),
      ...spells.map((k): [string, string] => [`spell.${k}`, SPELL_KEYS[k]]),
      ...Object.entries(AUTOCAST_KEYS).filter(([k]) => k !== 'repair').map(([k, v]): [string, string] => [`auto.${k}`, v.label.toLowerCase()]),
      ...(own === 'necromancer' ? [['special.trap', SPECIAL_KEYS.trap] as [string, string]] : []), // ruutikärry on Brutella
      ];
      assertUniqueKeys(`combat-mixed(${own})`, entries);
    }
  });

  it('Shift+C on tarkoituksella yhteinen: manaajan automaattinosto ja työläisen automaattikorjaus kytkeytyvät sekavalinnassa molemmat', () => {
    expect(AUTOCAST_KEYS.repair).toEqual(AUTOCAST_KEYS.raiseDead);
  });

  it('B kaivaa M.O.L.E:n ja laskee griippiratsastajan: yhteinen näppäin on tarkoituksellinen, ja sekavalinnassa se kytkee molemmat', () => {
    expect(COMBAT_KEYS.burrow).toBe('b');
    expect(COMBAT_KEYS).not.toHaveProperty('land'); // oma näppäin olisi törmäys, joten laskeutumiselle ei ole sellaista
  });

  it('laivasto: miinarivi ja kuljetuksen purku eivät törmää laivojen muihin käskyihin', () => {
    assertUniqueKeys('fleet', [UNIT_KEYS, COMBAT_KEYS, STANCE_KEYS, CARRIER_KEYS, { mine: SPECIAL_KEYS.mine }, GLOBAL_KEYS].flatMap((m, i) => Object.entries(m).map(([k, v]): [string, string] => [`${i}.${k}`, v])));
  });
});

describe('i18n-pikanäppäinmerkinnät vastaavat hotkeys.ts-karttaa', () => {
  it('jokaisella tulitilalla on nimi ja selitys molemmilla kielillä', () => {
    for (const s of STANCES as readonly Stance[]) {
      expect(STANCE_LABELS_EN[s].label && STANCE_LABELS_EN[s].help).toBeTruthy();
      expect(STANCE_LABELS_FI[s].label && STANCE_LABELS_FI[s].help).toBeTruthy();
    }
    expect(Object.keys(STANCE_LABELS_EN).sort()).toEqual([...STANCES].sort());
  });
});
