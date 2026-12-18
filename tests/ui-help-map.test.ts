// Ohjetekstit karttatyypin mukaan: Classicissa ei puhuta laivoista, ja pitkät suomenkieliset nimet rivittyvät napeissa.
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import type { UnitKind } from '../src/sim/types';
import { helpSteps } from '../src/ui/menus';
import { isChief } from '../src/sim/units';
import { SPELL_HELP, spellFail } from '../src/ui/magic';
import { BUILDING_HELP, FACTION_HELP, UNIT_HELP, setHelpMap } from '../src/ui/names';
import { cannotHitReason } from '../src/ui/sea';
import { breakable } from '../src/ui/shop';

afterEach(() => { setLang(DEFAULT_LANG); setHelpMap('classic'); });

const AIR: readonly UnitKind[] = ['fighter', 'bomber', 'airTransport', 'flyingWagon'];

describe('ohjeet karttatyypin mukaan', () => {
  for (const lang of ['en', 'fi'] as const) {
    it(`ilmajoukkojen ohjeet mainitsevat ilmatorjuntalaivat vain Saaristossa (${lang})`, () => {
      setLang(lang);
      const ship = lang === 'fi' ? /laiv/ : /ship/;
      setHelpMap('classic');
      for (const k of AIR) expect(UNIT_HELP[k], k).not.toMatch(ship);
      for (const k of AIR) expect(UNIT_HELP[k], k).toMatch(lang === 'fi' ? /linna/ : /castle/);
      expect(BUILDING_HELP.fortress).not.toMatch(lang === 'fi' ? /telak/ : /shipyard/);
      setHelpMap('archipelago');
      for (const k of AIR) expect(UNIT_HELP[k], k).toMatch(ship);
      expect(BUILDING_HELP.fortress).toMatch(lang === 'fi' ? /telak/ : /shipyard/);
      expect(Object.keys(UNIT_HELP)).toContain('battleship');
    });

    it(`pelin ohjeessa meriosiot vain Saaristossa (${lang})`, () => {
      setLang(lang);
      const sea = lang === 'fi' ? ['Merille', 'Merisota', 'Talven jää'] : ['Go to sea', 'Naval war', 'Winter ice'];
      const titles = (m?: 'classic' | 'archipelago'): string[] => helpSteps(m).map(([t]) => t);
      for (const t of sea) {
        expect(titles('classic')).not.toContain(t);
        expect(titles('archipelago')).toContain(t);
      }
      expect(titles('classic')).toContain(lang === 'fi' ? 'Lennä' : 'Take to the air');
      for (const [, how] of helpSteps('classic')) expect(how).not.toMatch(lang === 'fi' ? /laiva|saari/i : /\bship|island/i);
    });
  }
});

describe('pitkät nimet napeissa', () => {
  it('suomen yhdyssanat saavat tavutuskohdan, englanti ei muutu', () => {
    expect(breakable('Ilmatorjuntalaiva')).toBe('Ilma\u00adtorjunta\u00adlaiva');
    expect(breakable('Kuljetuslaiva')).toBe('Kuljetus\u00adlaiva');
    expect(breakable('Ilmakuljetus')).toBe('Ilma\u00adkuljetus');
    expect(breakable('Ilotulitustorni')).toBe('Ilotulitus\u00adtorni');
    expect(breakable('Laiva')).toBe('Laiva');
    expect(breakable('Anti-air ship')).toBe('Anti-air ship');
    expect(breakable('Transport ship')).toBe('Transport ship');
  });
});

describe('tekstit vastaavat simulaatiota', () => {
  for (const lang of ['en', 'fi'] as const) {
    it(`laivoja koskevat lisäykset näkyvät vain Saaristossa (${lang})`, () => {
      setLang(lang);
      const ship = lang === 'fi' ? /laiv|sukellusvene/ : /ship|submarine/;
      setHelpMap('classic');
      expect(UNIT_HELP.bomber).not.toMatch(ship);
      expect(SPELL_HELP.fireball).not.toMatch(ship);
      for (const f of ['brute', 'noble'] as const) expect(FACTION_HELP[f]).not.toMatch(ship);
      expect(cannotHitReason(['swordsman'], { unit: 'fighter' })).not.toMatch(ship);
      setHelpMap('archipelago');
      expect(UNIT_HELP.bomber).toMatch(ship);
      expect(SPELL_HELP.fireball).toMatch(ship);
      expect(FACTION_HELP.brute).toMatch(lang === 'fi' ? /tulilaiva/ : /fire ship/);
      expect(FACTION_HELP.noble).toMatch(lang === 'fi' ? /sukellusvene/ : /submarine/);
      expect(cannotHitReason(['swordsman'], { unit: 'fighter' })).toMatch(ship);
    });
    it(`tykkitorni vaatii linnan ja sepän pajan (${lang})`, () => {
      setLang(lang);
      expect(BUILDING_HELP.archerTower).toMatch(lang === 'fi' ? /linna ja sepän paja/ : /castle and blacksmith/);
    });
  }
  it('lippulaivaa ei tarjota hallintaan, kuten simulaatio (isChief)', () => {
    expect(isChief('flagship')).toBe(true);
    expect(spellFail('mindControl', { id: 1, kind: 'flagship', at: { x: 0, y: 0 }, side: 'foe' })).not.toBeNull();
    expect(spellFail('mindControl', { id: 1, kind: 'fighterShip', at: { x: 0, y: 0 }, side: 'foe' })).toBeNull();
  });
});
